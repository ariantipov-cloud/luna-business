import type { OwnerSession, TelegramEventType, TenantRepository, TenantRepositorySession } from "./repository.ts";

const TELEGRAM_ID_PATTERN = /^[1-9][0-9]{0,15}$/;
const IDENTIFIER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const TOKEN_HASH_PATTERN = /^[a-f0-9]{64}$/;

interface ConnectionRecord {
  telegramUserId: string;
  workspaceId: string;
  enabled: boolean;
}

interface MemoryState {
  workspaces: Set<string>;
  workspaceByOwner: Map<string, string>;
  connectionById: Map<string, ConnectionRecord>;
  processedUpdates: Map<number, { eventType: TelegramEventType; connectionId: string }>;
  ownerSessions: Map<string, OwnerSession & { revokedAtSeconds?: number }>;
}

function emptyState(): MemoryState {
  return {
    workspaces: new Set(),
    workspaceByOwner: new Map(),
    connectionById: new Map(),
    processedUpdates: new Map(),
    ownerSessions: new Map()
  };
}

function cloneState(state: MemoryState): MemoryState {
  return {
    workspaces: new Set(state.workspaces),
    workspaceByOwner: new Map(state.workspaceByOwner),
    connectionById: new Map([...state.connectionById].map(([id, record]) => [id, { ...record }])),
    processedUpdates: new Map([...state.processedUpdates].map(([id, record]) => [id, { ...record }])),
    ownerSessions: new Map([...state.ownerSessions].map(([id, record]) => [id, { ...record }]))
  };
}

/** Fast in-memory repository for tests and explicitly synthetic local runs. */
export class MemoryTenantRepository implements TenantRepository {
  private state = emptyState();
  private transactionTail: Promise<void> = Promise.resolve();

  async createWorkspace(workspaceId: string): Promise<boolean> {
    if (!IDENTIFIER_PATTERN.test(workspaceId)) return false;
    if (this.state.workspaces.has(workspaceId)) return false;
    this.state.workspaces.add(workspaceId);
    return true;
  }

  async workspaceExists(workspaceId: string): Promise<boolean> {
    return this.state.workspaces.has(workspaceId);
  }

  async bindOwner(telegramUserId: string, workspaceId: string): Promise<boolean> {
    if (!TELEGRAM_ID_PATTERN.test(telegramUserId) || !this.state.workspaces.has(workspaceId)) return false;
    const current = this.state.workspaceByOwner.get(telegramUserId);
    if (current !== undefined && current !== workspaceId) return false;
    this.state.workspaceByOwner.set(telegramUserId, workspaceId);
    return true;
  }

  async workspaceForOwner(telegramUserId: string): Promise<string | undefined> {
    return this.state.workspaceByOwner.get(telegramUserId);
  }

  async enableConnection(connectionId: string, telegramUserId: string): Promise<string | undefined> {
    if (!IDENTIFIER_PATTERN.test(connectionId)) return undefined;
    const workspaceId = this.state.workspaceByOwner.get(telegramUserId);
    if (workspaceId === undefined) return undefined;

    const current = this.state.connectionById.get(connectionId);
    if (current !== undefined &&
        (current.telegramUserId !== telegramUserId || current.workspaceId !== workspaceId)) return undefined;

    this.state.connectionById.set(connectionId, { telegramUserId, workspaceId, enabled: true });
    return workspaceId;
  }

  async disableConnection(connectionId: string, telegramUserId: string): Promise<string | undefined> {
    const current = this.state.connectionById.get(connectionId);
    if (current === undefined || current.telegramUserId !== telegramUserId || !current.enabled) return undefined;
    current.enabled = false;
    return current.workspaceId;
  }

  async tenantForEnabledConnection(connectionId: string): Promise<string | undefined> {
    const current = this.state.connectionById.get(connectionId);
    return current?.enabled === true ? current.workspaceId : undefined;
  }

  async claimProcessedUpdate(
    updateId: number,
    eventType: TelegramEventType,
    connectionId: string
  ): Promise<boolean> {
    if (!Number.isSafeInteger(updateId) || updateId < 0 || this.state.processedUpdates.has(updateId)) return false;
    this.state.processedUpdates.set(updateId, { eventType, connectionId });
    return true;
  }

  async forgetProcessedUpdate(updateId: number): Promise<void> {
    this.state.processedUpdates.delete(updateId);
  }

  async issueSession(
    tokenHash: string,
    telegramUserId: string,
    workspaceId: string,
    expiresAtSeconds: number
  ): Promise<boolean> {
    if (!TOKEN_HASH_PATTERN.test(tokenHash) || !Number.isSafeInteger(expiresAtSeconds) ||
        this.state.ownerSessions.has(tokenHash) || this.state.workspaceByOwner.get(telegramUserId) !== workspaceId) {
      return false;
    }
    this.state.ownerSessions.set(tokenHash, { telegramUserId, workspaceId, expiresAtSeconds });
    return true;
  }

  async sessionForTokenHash(tokenHash: string, nowSeconds: number): Promise<OwnerSession | undefined> {
    if (!TOKEN_HASH_PATTERN.test(tokenHash)) return undefined;
    const session = this.state.ownerSessions.get(tokenHash);
    if (session === undefined || session.revokedAtSeconds !== undefined || session.expiresAtSeconds <= nowSeconds) {
      return undefined;
    }
    return {
      telegramUserId: session.telegramUserId,
      workspaceId: session.workspaceId,
      expiresAtSeconds: session.expiresAtSeconds
    };
  }

  async revokeSession(tokenHash: string, revokedAtSeconds: number): Promise<boolean> {
    if (!TOKEN_HASH_PATTERN.test(tokenHash)) return false;
    const session = this.state.ownerSessions.get(tokenHash);
    if (session === undefined || session.revokedAtSeconds !== undefined) return false;
    session.revokedAtSeconds = revokedAtSeconds;
    return true;
  }

  /** Serializes local transactions and restores all maps when storage work fails. */
  async transaction<T>(operation: (session: TenantRepositorySession) => Promise<T>): Promise<T> {
    let release!: () => void;
    const previous = this.transactionTail;
    this.transactionTail = new Promise<void>((resolve) => { release = resolve; });
    await previous;
    const snapshot = cloneState(this.state);
    try {
      return await operation(this);
    } catch (error) {
      this.state = snapshot;
      throw error;
    } finally {
      release();
    }
  }
}
