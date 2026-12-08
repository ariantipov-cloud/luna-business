import { Pool } from "pg";
import { PostgresTenantRepository, type SqlPool } from "./postgres-repository.ts";

export function createSqlPool(connectionString: string): SqlPool {
  if (connectionString.trim().length === 0) throw new Error("DATABASE_URL is required");
  return new Pool({ connectionString, max: 10 }) as unknown as SqlPool;
}

export function databaseUrlFromEnvironment(environment: NodeJS.ProcessEnv = process.env): string | undefined {
  const connectionString = environment.DATABASE_URL;
  return connectionString === undefined || connectionString.trim().length === 0
    ? undefined
    : connectionString;
}

export function createPostgresTenantRepository(pool: SqlPool): PostgresTenantRepository {
  return new PostgresTenantRepository(pool, pool);
}
