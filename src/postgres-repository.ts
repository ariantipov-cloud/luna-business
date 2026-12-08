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

  async createWorkspace(workspaceId: string): Promise<boolean> {
    if (!IDENTIFIER_PATTERN.test(workspaceId)) return false;
    const result = await this.queryable.query<{ workspace_id: string }>(
      "INSERT INTO workspaces (workspace_id) VALUES ($1) ON CONFLICT (workspace_id) DO NOTHING RETURNING workspace_id",
      [workspaceId]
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
