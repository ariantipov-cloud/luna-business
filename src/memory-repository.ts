import type { TelegramEventType, TenantRepository, TenantRepositorySession } from "./repository.ts";

const TELEGRAM_ID_PATTERN = /^[1-9][0-9]{0,15}$/;
const IDENTIFIER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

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
}

function emptyState(): MemoryState {
  return {
    workspaces: new Set(),
    workspaceByOwner: new Map(),
    connectionById: new Map(),
    processedUpdates: new Map()
  };
}

function cloneState(state: MemoryState): MemoryState {
  return {
    workspaces: new Set(state.workspaces),
    workspaceByOwner: new Map(state.workspaceByOwner),
    connectionById: new Map([...state.connectionById].map(([id, record]) => [id, { ...record }])),
    processedUpdates: new Map([...state.processedUpdates].map(([id, record]) => [id, { ...record }]))
  };
}

/** Fast in-memory repository for tests and explicitly synthetic local runs. */
export class MemoryTenantRepository implements TenantRepository {
  private state = emptyState();
  private transactionTail: Promise<void> = Promise.resolve();

  async createWorkspace(workspaceId: string): Promise<boolean> {
    if (!IDENTIFIER_PATTERN.test(workspaceId)) return false;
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
