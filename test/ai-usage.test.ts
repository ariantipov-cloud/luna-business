import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createPostgresTenantRepository } from "../src/database.ts";
import {
  AiUsageBudgetGuard,
  AiUsageError,
  LEGACY_AI_IDEMPOTENCY_COMPATIBILITY_SECONDS,
  MAX_STANDARD_TIER_INPUT_TOKENS
} from "../src/ai-usage.ts";
import { runMigrations } from "../src/migrations.ts";
import type { SqlClient, SqlPool, SqlQueryResult } from "../src/postgres-repository.ts";

const MODELS = { openai: "synthetic-openai-model", xai: "synthetic-xai-model" };
const LIMITS = {
  AI_GLOBAL_MONTHLY_BUDGET_USD: "0.010000",
  AI_WORKSPACE_MONTHLY_BUDGET_USD: "0.010000",
  AI_OPENAI_PRICING_MODEL: MODELS.openai,
  AI_OPENAI_INPUT_USD_PER_MILLION_TOKENS: "10",
  AI_OPENAI_OUTPUT_USD_PER_MILLION_TOKENS: "10",
  AI_OPENAI_FIXED_FEE_USD_PER_REQUEST: "0",
  AI_XAI_PRICING_MODEL: MODELS.xai,
  AI_XAI_INPUT_USD_PER_MILLION_TOKENS: "10",
  AI_XAI_OUTPUT_USD_PER_MILLION_TOKENS: "10",
  AI_XAI_FIXED_FEE_USD_PER_REQUEST: "0",
  AI_XAI_POLICY_VIOLATION_FEE_USD_PER_REQUEST: "0.05"
};
const FIXED_TIME = new Date("2026-12-09T10:00:00.000Z");

function createPostgresHarness(): { database: PGlite; pool: SqlPool } {
  const database = new PGlite();
  const query = async <Row extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    parameters?: readonly unknown[]
  ): Promise<SqlQueryResult<Row>> => {
    const result = await database.query<Row>(sql, parameters === undefined ? undefined : [...parameters] as never[]);
    return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length };
  };
  const client: SqlClient = { query, release: () => undefined };
  const pool: SqlPool = { query, connect: async () => client, end: () => database.close() };
  return { database, pool };
}

function request(workspaceId: string, idempotencyKey: string) {
  return {
    workspaceId,
    idempotencyKey,
    feature: "marketing_campaign" as const,
    provider: "openai" as const,
    model: MODELS.openai,
    requestBody: "synthetic body",
    maxOutputTokens: 100
  };
}

test("AI preflight estimate matches the exact amount reserved without writing usage", async () => {
  const { pool } = createPostgresHarness();
  try {
    await runMigrations(pool, "up");
    const repository = createPostgresTenantRepository(pool);
    await repository.createWorkspace("tenant_ai_quote");
    const guard = new AiUsageBudgetGuard(repository, LIMITS, MODELS);
    const call = request("tenant_ai_quote", "request-idempotency-quote-0001");
    const quote = guard.estimate(call);

    assert.equal(quote.provider, "openai");
    assert.equal(quote.model, MODELS.openai);
    assert.equal(quote.estimatedInputTokens, Buffer.byteLength(call.requestBody, "utf8") + 512);
    assert.equal(quote.maxOutputTokens, call.maxOutputTokens);
    assert.equal(quote.reservedMicroUsd, "6260");
    assert.match(quote.quoteHash, /^[a-f0-9]{64}$/);
    assert.equal(guard.estimate(call).quoteHash, quote.quoteHash);
    assert.notEqual(guard.estimate({ ...call, requestBody: "different synthetic body" }).quoteHash, quote.quoteHash);
    assert.deepEqual(await guard.workspaceSummary(call.workspaceId, FIXED_TIME), {
      configured: true,
      periodStart: "2026-12-01",
      monthlyLimitUsd: "0.010000",
      spentUsd: "0.000000",
      reservedUsd: "0.000000",
      requestCount: 0
    });

    const reservation = await guard.reserve(call, FIXED_TIME);
    assert.equal(reservation.reservedMicroUsd.toString(), quote.reservedMicroUsd);
  } finally {
    await pool.end();
  }
});

test("AI usage accounting enforces the global limit and isolates monthly totals", async () => {
  const { pool } = createPostgresHarness();
  try {
    await runMigrations(pool, "up");
    const repository = createPostgresTenantRepository(pool);
    await repository.createWorkspace("tenant_ai_a");
    await repository.createWorkspace("tenant_ai_b");
    const guard = new AiUsageBudgetGuard(repository, LIMITS, MODELS);

    const reservation = await guard.reserve(
      request("tenant_ai_a", "request-idempotency-a-0001"), FIXED_TIME
    );
    const changedPriceGuard = new AiUsageBudgetGuard(repository, {
      ...LIMITS,
      AI_OPENAI_INPUT_USD_PER_MILLION_TOKENS: "11"
    }, MODELS);
    await assert.rejects(
      changedPriceGuard.reserve(request("tenant_ai_a", "request-idempotency-a-0002"), FIXED_TIME),
      (error: unknown) => error instanceof AiUsageError && error.code === "policy_changed"
    );
    await assert.rejects(
      guard.reserve(request("tenant_ai_b", "request-idempotency-b-0001"), FIXED_TIME),
      (error: unknown) => error instanceof AiUsageError && error.code === "budget_exceeded"
    );

    await guard.complete(reservation, { inputTokens: 20, outputTokens: 10 }, FIXED_TIME);
    assert.deepEqual(await guard.workspaceSummary("tenant_ai_a", FIXED_TIME), {
      configured: true,
      periodStart: "2026-12-01",
      monthlyLimitUsd: "0.010000",
      spentUsd: "0.000300",
      reservedUsd: "0.000000",
      requestCount: 1
    });
    assert.deepEqual(await guard.workspaceSummary("tenant_ai_b", FIXED_TIME), {
      configured: true,
      periodStart: "2026-12-01",
      monthlyLimitUsd: "0.010000",
      spentUsd: "0.000000",
      reservedUsd: "0.000000",
      requestCount: 0
    });

    await assert.rejects(
      guard.reserve(request("tenant_ai_a", "request-idempotency-a-0001"), FIXED_TIME),
      (error: unknown) => error instanceof AiUsageError && error.code === "duplicate_request"
    );
  } finally {
    await pool.end();
  }
});

test("legacy request keys fail closed through the inclusive compatibility cutoff only", async () => {
  const { pool } = createPostgresHarness();
  try {
    await runMigrations(pool, "up");
    const repository = createPostgresTenantRepository(pool);
    await repository.createWorkspace("tenant_ai_legacy_window");
    const guard = new AiUsageBudgetGuard(repository, LIMITS, MODELS);
    const currentTime = FIXED_TIME;
    const reserveLegacyEvent = async (idempotencyKey: string, createdAt: Date) => {
      const reservation = await guard.reserve({
        ...request("tenant_ai_legacy_window", idempotencyKey),
        requestBody: "synthetic historical Telegram request"
      }, createdAt);
      await guard.complete(reservation, { inputTokens: 1, outputTokens: 1 }, createdAt);
    };
    const reserveNewEventWithLegacyAlias = (legacyIdempotencyKey: string) => guard.reserve({
      ...request("tenant_ai_legacy_window", `telegram:business-chat:v1:${"a".repeat(64)}`),
      legacyIdempotencyKey
    }, currentTime);

    await reserveLegacyEvent("telegram:123456", new Date(
      currentTime.getTime() - 3 * 24 * 60 * 60 * 1_000
    ));
    await assert.rejects(
      reserveNewEventWithLegacyAlias("telegram:123456"),
      (error: unknown) => error instanceof AiUsageError && error.code === "duplicate_request"
    );

    await reserveLegacyEvent("telegram:234567", new Date(
      currentTime.getTime() - LEGACY_AI_IDEMPOTENCY_COMPATIBILITY_SECONDS * 1_000
    ));
    await assert.rejects(
      reserveNewEventWithLegacyAlias("telegram:234567"),
      (error: unknown) => error instanceof AiUsageError && error.code === "duplicate_request"
    );

    await reserveLegacyEvent("telegram:345678", new Date(
      currentTime.getTime() - (LEGACY_AI_IDEMPOTENCY_COMPATIBILITY_SECONDS + 1) * 1_000
    ));
    const outsideWindow = await reserveNewEventWithLegacyAlias("telegram:345678");
    await guard.cancel(outsideWindow, currentTime);
  } finally {
    await pool.end();
  }
});

test("the global monthly cap combines providers and workspaces before provider dispatch", async () => {
  const { pool } = createPostgresHarness();
  try {
    await runMigrations(pool, "up");
    const repository = createPostgresTenantRepository(pool);
    await repository.createWorkspace("tenant_ai_global_openai");
    await repository.createWorkspace("tenant_ai_global_xai");
    const guard = new AiUsageBudgetGuard(repository, {
      ...LIMITS,
      AI_GLOBAL_MONTHLY_BUDGET_USD: "0.06",
      AI_WORKSPACE_MONTHLY_BUDGET_USD: "1.00"
    }, MODELS);

    const openaiReservation = await guard.reserve(
      request("tenant_ai_global_openai", "shared-global-openai-request-01"), FIXED_TIME
    );
    assert.equal(openaiReservation.reservedMicroUsd, 6_260n);

    const xaiRequest = {
      ...request("tenant_ai_global_xai", "shared-global-xai-request-001"),
      provider: "xai" as const,
      model: MODELS.xai
    };
    await assert.rejects(
      guard.reserve(xaiRequest, FIXED_TIME),
      (error: unknown) => error instanceof AiUsageError && error.code === "budget_exceeded"
    );

    assert.deepEqual(await guard.workspaceSummary("tenant_ai_global_openai", FIXED_TIME), {
      configured: true,
      periodStart: "2026-12-01",
      monthlyLimitUsd: "1.000000",
      spentUsd: "0.000000",
      reservedUsd: "0.006260",
      requestCount: 1
    });
    assert.deepEqual(await guard.workspaceSummary("tenant_ai_global_xai", FIXED_TIME), {
      configured: true,
      periodStart: "2026-12-01",
      monthlyLimitUsd: "1.000000",
      spentUsd: "0.000000",
      reservedUsd: "0.000000",
      requestCount: 0
    });
  } finally {
    await pool.end();
  }
});

test("a provider request cancelled by a failed pre-send consent check releases its reservation", async () => {
  const { pool } = createPostgresHarness();
  try {
    await runMigrations(pool, "up");
    const repository = createPostgresTenantRepository(pool);
    await repository.createWorkspace("tenant_ai_cancel");
    const guard = new AiUsageBudgetGuard(repository, LIMITS, MODELS);
    const reservation = await guard.reserve(request("tenant_ai_cancel", "consent-cancel-reservation-001"), FIXED_TIME);
    assert.ok(reservation.reservedMicroUsd > 0n);

    await guard.cancel(reservation, FIXED_TIME);

    assert.deepEqual(await guard.workspaceSummary("tenant_ai_cancel", FIXED_TIME), {
      configured: true,
      periodStart: "2026-12-01",
      monthlyLimitUsd: "0.010000",
      spentUsd: "0.000000",
      reservedUsd: "0.000000",
      requestCount: 0
    });
    await assert.rejects(
      guard.reserve(request("tenant_ai_cancel", "consent-cancel-reservation-001"), FIXED_TIME),
      (error: unknown) => error instanceof AiUsageError && error.code === "duplicate_request"
    );
  } finally {
    await pool.end();
  }
});

test("xAI policy violation fees are reserved before calls and released for successful token usage", async () => {
  const { pool } = createPostgresHarness();
  try {
    await runMigrations(pool, "up");
    const repository = createPostgresTenantRepository(pool);
    await repository.createWorkspace("tenant_ai_xai_fee");
    const guard = new AiUsageBudgetGuard(repository, {
      ...LIMITS,
      AI_GLOBAL_MONTHLY_BUDGET_USD: "1",
      AI_WORKSPACE_MONTHLY_BUDGET_USD: "1"
    }, MODELS);
    const xaiRequest = {
      ...request("tenant_ai_xai_fee", "xai-policy-fee-success-001"),
      provider: "xai" as const,
      model: MODELS.xai
    };

    const reservation = await guard.reserve(xaiRequest, FIXED_TIME);
    assert.equal(reservation.price.possiblePolicyViolationFeeMicroUsd, 50_000n);
    assert.equal(reservation.reservedMicroUsd, 56_260n);
    await guard.complete(reservation, { inputTokens: 20, outputTokens: 10 }, FIXED_TIME);
    assert.deepEqual(await guard.workspaceSummary("tenant_ai_xai_fee", FIXED_TIME), {
      configured: true,
      periodStart: "2026-12-01",
      monthlyLimitUsd: "1.000000",
      spentUsd: "0.000300",
      reservedUsd: "0.000000",
      requestCount: 1
    });

    const uncertainReservation = await guard.reserve({
      ...xaiRequest,
      idempotencyKey: "xai-policy-fee-uncertain-001"
    }, FIXED_TIME);
    await guard.markUncertain(uncertainReservation, FIXED_TIME);
    const uncertainSummary = await guard.workspaceSummary("tenant_ai_xai_fee", FIXED_TIME);
    assert.equal(uncertainSummary.spentUsd, "0.056560");
    assert.equal(uncertainSummary.reservedUsd, "0.000000");
    assert.equal(uncertainSummary.requestCount, 2);
  } finally {
    await pool.end();
  }
});

test("xAI spend accounting remains disabled when its possible policy fee is under-reserved", async () => {
  const { pool } = createPostgresHarness();
  try {
    const repository = createPostgresTenantRepository(pool);
    const guard = new AiUsageBudgetGuard(repository, {
      ...LIMITS,
      AI_XAI_POLICY_VIOLATION_FEE_USD_PER_REQUEST: "0.049999"
    }, MODELS);
    assert.equal(guard.configuredFor("openai", MODELS.openai), false);
    assert.equal(guard.configuredFor("xai", MODELS.xai), false);
  } finally {
    await pool.end();
  }
});

test("AI usage enforces each workspace's monthly cap independently of the global cap", async () => {
  const { pool } = createPostgresHarness();
  try {
    await runMigrations(pool, "up");
    const repository = createPostgresTenantRepository(pool);
    await repository.createWorkspace("tenant_ai_cap_a");
    await repository.createWorkspace("tenant_ai_cap_b");
    const guard = new AiUsageBudgetGuard(repository, {
      ...LIMITS,
      AI_GLOBAL_MONTHLY_BUDGET_USD: "1.00"
    }, MODELS);

    await guard.reserve(request("tenant_ai_cap_a", "workspace-cap-request-a-0001"), FIXED_TIME);
    await assert.rejects(
      guard.reserve(request("tenant_ai_cap_a", "workspace-cap-request-a-0002"), FIXED_TIME),
      (error: unknown) => error instanceof AiUsageError && error.code === "budget_exceeded"
    );
    const otherWorkspaceReservation = await guard.reserve(
      request("tenant_ai_cap_b", "workspace-cap-request-b-0001"), FIXED_TIME
    );
    assert.ok(otherWorkspaceReservation.reservedMicroUsd > 0n);
  } finally {
    await pool.end();
  }
});

test("AI spend guard rejects inputs that could enter a higher provider pricing tier", async () => {
  const { pool } = createPostgresHarness();
  try {
    await runMigrations(pool, "up");
    const repository = createPostgresTenantRepository(pool);
    await repository.createWorkspace("tenant_ai_input_bound");
    const guard = new AiUsageBudgetGuard(repository, {
      ...LIMITS,
      AI_GLOBAL_MONTHLY_BUDGET_USD: "100",
      AI_WORKSPACE_MONTHLY_BUDGET_USD: "100"
    }, MODELS);

    const framingReservation = await guard.reserve({
      ...request("tenant_ai_input_bound", "safe-size-boundary-0001"),
      requestBody: "a".repeat(MAX_STANDARD_TIER_INPUT_TOKENS - 512)
    }, FIXED_TIME);
    await guard.cancel(framingReservation, FIXED_TIME);

    for (const oversizedBody of [
      "a".repeat(MAX_STANDARD_TIER_INPUT_TOKENS - 512 + 1),
      "Ж".repeat(MAX_STANDARD_TIER_INPUT_TOKENS / 2)
    ]) {
      await assert.rejects(
        guard.reserve({
          ...request("tenant_ai_input_bound", "oversize-input-request-0001"),
          requestBody: oversizedBody
        }, FIXED_TIME),
        (error: unknown) => error instanceof AiUsageError && error.code === "input_too_large"
      );
    }

    assert.deepEqual(await guard.workspaceSummary("tenant_ai_input_bound", FIXED_TIME), {
      configured: true,
      periodStart: "2026-12-01",
      monthlyLimitUsd: "100.000000",
      spentUsd: "0.000000",
      reservedUsd: "0.000000",
      requestCount: 0
    });
  } finally {
    await pool.end();
  }
});

test("AI usage remains fail-closed without model-matched caps or prices and keeps uncertain reservations charged", async () => {
  const { pool } = createPostgresHarness();
  try {
    await runMigrations(pool, "up");
    const repository = createPostgresTenantRepository(pool);
    await repository.createWorkspace("tenant_ai_uncertain");
    const missingPrice = { ...LIMITS, AI_OPENAI_PRICING_MODEL: "another-model" };
    const disabledGuard = new AiUsageBudgetGuard(repository, missingPrice, MODELS);
    assert.equal(disabledGuard.configuredFor("openai", MODELS.openai), false);
    await assert.rejects(
      disabledGuard.reserve(request("tenant_ai_uncertain", "request-idempotency-c-0001"), FIXED_TIME),
      (error: unknown) => error instanceof AiUsageError && error.code === "not_configured"
    );

    const guard = new AiUsageBudgetGuard(repository, LIMITS, MODELS);
    const reservation = await guard.reserve(request("tenant_ai_uncertain", "request-idempotency-c-0002"), FIXED_TIME);
    await guard.markUncertain(reservation, FIXED_TIME);
    const summary = await guard.workspaceSummary("tenant_ai_uncertain", FIXED_TIME);
    assert.equal(summary.spentUsd, "0.006260");
    assert.equal(summary.reservedUsd, "0.000000");
    assert.equal(summary.requestCount, 1);
    assert.deepEqual(await runMigrations(pool, "down"), ["0019_client_notes"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0018_client_records"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0017_business_chat_recommendation_freshness"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0016_workspace_event_outbox"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0015_opaque_business_connection_ids"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0014_business_connection_update_order"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0013_business_chat_consent_v3"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0012_business_chat_update_order"]);
    await assert.rejects(runMigrations(pool, "down"), /check constraint|violates check/i);
    const usageTable = await pool.query<{ table_name: string | null }>(
      "SELECT to_regclass('public.ai_usage_events') AS table_name"
    );
    assert.equal(usageTable.rows[0]?.table_name, "ai_usage_events");
  } finally {
    await pool.end();
  }
});
