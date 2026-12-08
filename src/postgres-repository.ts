import { randomBytes } from "node:crypto";
import type { PublicService, ServiceInput, ServicePatch, ServiceRecord } from "./catalog.ts";
import type { OwnerSession, TelegramEventType, TenantRepository, TenantRepositorySession } from "./repository.ts";

export interface SqlQueryResult<Row extends Record<string, unknown> = Record<string, unknown>> {
  rows: Row[];
  rowCount: number | null;
}

export interface SqlQueryable {
  query<Row extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    parameters?: readonly unknown[]
  ): Promise<SqlQueryResult<Row>>;
}

export interface SqlClient extends SqlQueryable {
  release(error?: Error | boolean): void;
}

export interface SqlPool extends SqlQueryable {
  connect(): Promise<SqlClient>;
  end(): Promise<void>;
}

const IDENTIFIER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const TELEGRAM_ID_PATTERN = /^[1-9][0-9]{0,15}$/;
const TOKEN_HASH_PATTERN = /^[a-f0-9]{64}$/;
const PUBLIC_SLUG_PATTERN = /^ws-[a-f0-9]{32}$/;
const SERVICE_ID_PATTERN = /^[1-9][0-9]{0,18}$/;

function publicSlug(): string {
  return `ws-${randomBytes(16).toString("hex")}`;
}

function serviceFromRow(row: {
  service_id: string;
  title: string;
  description: string;
  duration_minutes: number;
  price_minor: number;
  currency: string;
  is_active: boolean;
}): ServiceRecord {
  return {
    serviceId: row.service_id,
    title: row.title,
    description: row.description,
    durationMinutes: Number(row.duration_minutes),
    priceMinor: Number(row.price_minor),
    currency: row.currency,
    isActive: row.is_active
  };
}

function firstValue<Row extends Record<string, unknown>>(result: SqlQueryResult<Row>, key: keyof Row): unknown {
  return result.rows[0]?.[key];
}

/** PostgreSQL repository. All values are passed separately from SQL text. */
export class PostgresTenantRepository implements TenantRepository {
  private readonly queryable: SqlQueryable;
  private readonly pool: SqlPool | undefined;

  constructor(queryable: SqlQueryable, pool?: SqlPool) {
    this.queryable = queryable;
    this.pool = pool;
  }

  async createWorkspace(workspaceId: string, slug = publicSlug()): Promise<boolean> {
    if (!IDENTIFIER_PATTERN.test(workspaceId) || !PUBLIC_SLUG_PATTERN.test(slug)) return false;
    const result = await this.queryable.query<{ workspace_id: string }>(
      "INSERT INTO workspaces (workspace_id, public_slug) VALUES ($1, $2) ON CONFLICT (workspace_id) DO NOTHING RETURNING workspace_id",
      [workspaceId, slug]
    );
    return result.rows.length === 1;
  }

  async workspaceExists(workspaceId: string): Promise<boolean> {
    const result = await this.queryable.query<{ present: boolean }>(
      "SELECT EXISTS (SELECT 1 FROM workspaces WHERE workspace_id = $1) AS present",
      [workspaceId]
    );
    return firstValue(result, "present") === true;
  }

  async publicSlugForWorkspace(workspaceId: string): Promise<string | undefined> {
    const result = await this.queryable.query<{ public_slug: string }>(
      "SELECT public_slug FROM workspaces WHERE workspace_id = $1",
      [workspaceId]
    );
    return firstValue(result, "public_slug") as string | undefined;
  }

  async createService(workspaceId: string, input: ServiceInput): Promise<ServiceRecord | undefined> {
    const result = await this.queryable.query<{
      service_id: string;
      title: string;
      description: string;
      duration_minutes: number;
      price_minor: number;
      currency: string;
      is_active: boolean;
    }>(
      `INSERT INTO services (workspace_id, title, description, duration_minutes, price_minor, currency)
       SELECT $1, $2, $3, $4, $5, $6
       WHERE EXISTS (SELECT 1 FROM workspaces WHERE workspace_id = $1)
       RETURNING service_id::text AS service_id, title, description, duration_minutes, price_minor, currency, is_active`,
      [workspaceId, input.title, input.description, input.durationMinutes, input.priceMinor, input.currency]
    );
    const row = result.rows[0];
    return row === undefined ? undefined : serviceFromRow(row);
  }

  async updateService(
    workspaceId: string,
    serviceId: string,
    patch: ServicePatch
  ): Promise<ServiceRecord | undefined> {
    if (!SERVICE_ID_PATTERN.test(serviceId)) return undefined;
    try {
      if (BigInt(serviceId) > 9_223_372_036_854_775_807n) return undefined;
    } catch {
      return undefined;
    }
    const result = await this.queryable.query<{
      service_id: string;
      title: string;
      description: string;
      duration_minutes: number;
      price_minor: number;
      currency: string;
      is_active: boolean;
    }>(
      `UPDATE services
       SET title = COALESCE($3, title),
           description = COALESCE($4, description),
           duration_minutes = COALESCE($5, duration_minutes),
           price_minor = COALESCE($6, price_minor),
           currency = COALESCE($7, currency),
           is_active = COALESCE($8, is_active),
           updated_at = CURRENT_TIMESTAMP
       WHERE workspace_id = $1 AND service_id = $2
       RETURNING service_id::text AS service_id, title, description, duration_minutes, price_minor, currency, is_active`,
      [workspaceId, serviceId, patch.title ?? null, patch.description ?? null,
        patch.durationMinutes ?? null, patch.priceMinor ?? null, patch.currency ?? null, patch.isActive ?? null]
    );
    const row = result.rows[0];
    return row === undefined ? undefined : serviceFromRow(row);
  }

  async listServices(workspaceId: string): Promise<ServiceRecord[]> {
    const result = await this.queryable.query<{
      service_id: string;
      title: string;
      description: string;
      duration_minutes: number;
      price_minor: number;
      currency: string;
      is_active: boolean;
    }>(
      `SELECT service_id::text AS service_id, title, description, duration_minutes, price_minor, currency, is_active
       FROM services WHERE workspace_id = $1 ORDER BY service_id`,
      [workspaceId]
    );
    return result.rows.map(serviceFromRow);
  }

  async publicServicesForSlug(publicSlug: string): Promise<PublicService[] | undefined> {
    if (!PUBLIC_SLUG_PATTERN.test(publicSlug)) return undefined;
    const result = await this.queryable.query<{
      title: string | null;
      description: string | null;
      duration_minutes: number | null;
      price_minor: number | null;
      currency: string | null;
    }>(
      `SELECT service.title, service.description, service.duration_minutes,
              service.price_minor, service.currency
       FROM workspaces AS workspace
       LEFT JOIN services AS service
         ON service.workspace_id = workspace.workspace_id AND service.is_active = TRUE
       WHERE workspace.public_slug = $1
       ORDER BY service.service_id`,
      [publicSlug]
    );
    if (result.rows.length === 0) return undefined;
    return result.rows.flatMap((row) => row.title === null || row.description === null ||
        row.duration_minutes === null || row.price_minor === null || row.currency === null
      ? []
      : [{
          title: row.title,
          description: row.description,
          durationMinutes: Number(row.duration_minutes),
          priceMinor: Number(row.price_minor),
          currency: row.currency
        }]);
  }

  async bindOwner(telegramUserId: string, workspaceId: string): Promise<boolean> {
    if (!TELEGRAM_ID_PATTERN.test(telegramUserId) || !IDENTIFIER_PATTERN.test(workspaceId)) return false;
    const result = await this.queryable.query<{ workspace_id: string }>(
      `INSERT INTO telegram_owner_bindings (telegram_user_id, workspace_id)
       SELECT $1, $2 WHERE EXISTS (SELECT 1 FROM workspaces WHERE workspace_id = $2)
       ON CONFLICT (telegram_user_id) DO UPDATE
         SET workspace_id = EXCLUDED.workspace_id
         WHERE telegram_owner_bindings.workspace_id = EXCLUDED.workspace_id
       RETURNING workspace_id`,
      [telegramUserId, workspaceId]
    );
    return result.rows.length === 1;
  }

  async workspaceForOwner(telegramUserId: string): Promise<string | undefined> {
    const result = await this.queryable.query<{ workspace_id: string }>(
      "SELECT workspace_id FROM telegram_owner_bindings WHERE telegram_user_id = $1",
      [telegramUserId]
    );
    return firstValue(result, "workspace_id") as string | undefined;
  }

  async enableConnection(connectionId: string, telegramUserId: string): Promise<string | undefined> {
    if (!IDENTIFIER_PATTERN.test(connectionId) || !TELEGRAM_ID_PATTERN.test(telegramUserId)) return undefined;
    const result = await this.queryable.query<{ workspace_id: string }>(
      `INSERT INTO business_connections (connection_id, telegram_user_id, workspace_id, is_enabled)
       SELECT $1, owner.telegram_user_id, owner.workspace_id, TRUE
       FROM telegram_owner_bindings AS owner
       WHERE owner.telegram_user_id = $2
       ON CONFLICT (connection_id) DO UPDATE
         SET is_enabled = TRUE, updated_at = CURRENT_TIMESTAMP
         WHERE business_connections.telegram_user_id = EXCLUDED.telegram_user_id
           AND business_connections.workspace_id = EXCLUDED.workspace_id
       RETURNING workspace_id`,
      [connectionId, telegramUserId]
    );
    return firstValue(result, "workspace_id") as string | undefined;
  }

  async disableConnection(connectionId: string, telegramUserId: string): Promise<string | undefined> {
    const result = await this.queryable.query<{ workspace_id: string }>(
      `UPDATE business_connections SET is_enabled = FALSE, updated_at = CURRENT_TIMESTAMP
       WHERE connection_id = $1 AND telegram_user_id = $2
       RETURNING workspace_id`,
      [connectionId, telegramUserId]
    );
    return firstValue(result, "workspace_id") as string | undefined;
  }

  async tenantForEnabledConnection(connectionId: string): Promise<string | undefined> {
    const result = await this.queryable.query<{ workspace_id: string }>(
      "SELECT workspace_id FROM business_connections WHERE connection_id = $1 AND is_enabled = TRUE",
      [connectionId]
    );
    return firstValue(result, "workspace_id") as string | undefined;
  }

  async claimProcessedUpdate(
    updateId: number,
    eventType: TelegramEventType,
    connectionId: string
  ): Promise<boolean> {
    const result = await this.queryable.query<{ update_id: string }>(
      `INSERT INTO processed_updates (update_id, event_type, connection_id)
       VALUES ($1, $2, $3) ON CONFLICT (update_id) DO NOTHING
       RETURNING update_id`,
      [updateId, eventType, connectionId]
    );
    return result.rows.length === 1;
  }

  async forgetProcessedUpdate(updateId: number): Promise<void> {
    await this.queryable.query("DELETE FROM processed_updates WHERE update_id = $1", [updateId]);
  }

  async issueSession(
    tokenHash: string,
    telegramUserId: string,
    workspaceId: string,
    expiresAtSeconds: number
  ): Promise<boolean> {
    if (!TOKEN_HASH_PATTERN.test(tokenHash) || !TELEGRAM_ID_PATTERN.test(telegramUserId) ||
        !IDENTIFIER_PATTERN.test(workspaceId) || !Number.isSafeInteger(expiresAtSeconds)) return false;
    const result = await this.queryable.query<{ token_hash: string }>(
      `INSERT INTO owner_sessions (token_hash, telegram_user_id, workspace_id, expires_at)
       SELECT $1, owner.telegram_user_id, owner.workspace_id, to_timestamp($4)
       FROM telegram_owner_bindings AS owner
       WHERE owner.telegram_user_id = $2 AND owner.workspace_id = $3
       ON CONFLICT (token_hash) DO NOTHING
       RETURNING token_hash`,
      [tokenHash, telegramUserId, workspaceId, expiresAtSeconds]
    );
    return result.rows.length === 1;
  }

  async sessionForTokenHash(tokenHash: string, nowSeconds: number): Promise<OwnerSession | undefined> {
    if (!TOKEN_HASH_PATTERN.test(tokenHash) || !Number.isFinite(nowSeconds)) return undefined;
    const result = await this.queryable.query<{
      telegram_user_id: string;
      workspace_id: string;
      expires_at_seconds: number;
    }>(
      `SELECT telegram_user_id, workspace_id,
              EXTRACT(EPOCH FROM expires_at)::double precision AS expires_at_seconds
       FROM owner_sessions
       WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > to_timestamp($2)`,
      [tokenHash, nowSeconds]
    );
    const row = result.rows[0];
    if (row === undefined) return undefined;
    return {
      telegramUserId: row.telegram_user_id,
      workspaceId: row.workspace_id,
      expiresAtSeconds: Number(row.expires_at_seconds)
    };
  }

  async revokeSession(tokenHash: string, revokedAtSeconds: number): Promise<boolean> {
    if (!TOKEN_HASH_PATTERN.test(tokenHash) || !Number.isFinite(revokedAtSeconds)) return false;
    const result = await this.queryable.query<{ token_hash: string }>(
      `UPDATE owner_sessions SET revoked_at = to_timestamp($2)
       WHERE token_hash = $1 AND revoked_at IS NULL
       RETURNING token_hash`,
      [tokenHash, revokedAtSeconds]
    );
    return result.rows.length === 1;
  }

  async transaction<T>(operation: (session: TenantRepositorySession) => Promise<T>): Promise<T> {
    if (this.pool === undefined) throw new Error("Transactions require a PostgreSQL pool");
    const client = await this.pool.connect();
    let releaseError: Error | undefined;
    try {
      await client.query("BEGIN");
      const session = new PostgresTenantRepository(client);
      const result = await operation(session);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        releaseError = rollbackError instanceof Error ? rollbackError : new Error("Database rollback failed");
      }
      throw error;
    } finally {
      client.release(releaseError);
    }
  }
}
