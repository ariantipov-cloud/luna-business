import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { createAppServer, OWNER_SESSION_LIFETIME_SECONDS } from "../src/app.ts";
import { createPostgresTenantRepository } from "../src/database.ts";
import { runMigrations } from "../src/migrations.ts";
import { PostgresTenantRepository, type SqlClient, type SqlPool, type SqlQueryResult } from "../src/postgres-repository.ts";
import { processTelegramUpdate } from "../src/updates.ts";
import {
  SYNTHETIC_CONNECTION_ID,
  buildSignedInitData,
  SYNTHETIC_BOT_TOKEN,
  SYNTHETIC_OWNER_ID,
  SYNTHETIC_TENANT_ID,
  syntheticBusinessMessageUpdate,
  syntheticConnectionUpdate
} from "../synthetic-fixtures.ts";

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

test("PostgreSQL migration tests verify owner and connection tenant constraints", async () => {
  const { pool } = createPostgresHarness();
  try {
    assert.deepEqual(await runMigrations(pool, "up"), [
      "0001_tenant_persistence",
      "0002_owner_sessions",
      "0003_service_catalog",
      "0004_booking_requests",
      "0005_appointments",
      "0006_confirmed_revocation",
      "0007_manual_ledger",
      "0008_marketing_workspace",
      "0009_booking_follow_up_consent",
      "0010_business_chat_ai",
      "0011_ai_usage_budget",
      "0012_business_chat_update_order",
      "0013_business_chat_consent_v3",
      "0014_business_connection_update_order", "0015_opaque_business_connection_ids", "0016_workspace_event_outbox", "0017_business_chat_recommendation_freshness", "0018_client_records", "0019_client_notes", "0020_business_chat_source_order"
    ]);
    assert.deepEqual(await runMigrations(pool, "up"), []);
    const repository = createPostgresTenantRepository(pool);

    assert.equal(await repository.createWorkspace(SYNTHETIC_TENANT_ID), true);
    assert.equal(await repository.createWorkspace("tenant_demo_002"), true);
    assert.equal(await repository.bindOwner(SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID), true);
    assert.equal(await repository.bindOwner(SYNTHETIC_OWNER_ID, "tenant_demo_002"), false);
    assert.equal(await repository.bindOwner("700000002", "tenant_demo_002"), true);

    assert.equal((await processTelegramUpdate(syntheticConnectionUpdate, repository)).status, "accepted");
    assert.equal(await repository.hasEnabledConnectionForWorkspace(SYNTHETIC_TENANT_ID), true);
    assert.equal(await repository.hasEnabledConnectionForWorkspace("tenant_demo_002"), false);
    const crossTenantAttempt = structuredClone(syntheticConnectionUpdate);
    crossTenantAttempt.update_id = 100_040;
    crossTenantAttempt.business_connection.user.id = 700_000_002;
    assert.deepEqual(await processTelegramUpdate(crossTenantAttempt, repository), {
      status: "ignored",
      connectionDiagnostic: { result: "unmapped" }
    });
    assert.equal(await repository.tenantForEnabledConnection(SYNTHETIC_CONNECTION_ID), SYNTHETIC_TENANT_ID);
    await assert.rejects(pool.query(
      `INSERT INTO business_connections (connection_id, telegram_user_id, workspace_id, is_enabled)
       VALUES ($1, $2, $3, TRUE)`,
      [SYNTHETIC_CONNECTION_ID, "700000002", "tenant_demo_002"]
    ), /duplicate key value violates unique constraint/);

    const expectedColumns = new Map([
      ["workspaces", ["created_at", "public_slug", "workspace_id"]],
      ["telegram_owner_bindings", ["created_at", "telegram_user_id", "workspace_id"]],
      ["business_connections", ["connection_id", "is_enabled", "last_update_id", "telegram_user_id", "updated_at", "workspace_id"]],
      ["processed_updates", ["connection_id", "event_type", "processed_at", "update_id"]],
      ["owner_sessions", ["created_at", "expires_at", "revoked_at", "telegram_user_id", "token_hash", "workspace_id"]],
      ["services", ["created_at", "currency", "description", "duration_minutes", "is_active", "price_minor", "public_service_id", "service_id", "title", "updated_at", "workspace_id"]],
      ["booking_requests", ["client_name", "consent_version", "consented_at", "contact_method", "contact_value", "created_at", "follow_up_consent_status", "follow_up_consent_version", "follow_up_consented_at", "follow_up_expires_at", "follow_up_revoked_at", "preferred_at", "preferred_offset_minutes", "request_id", "revocation_token_hash", "revoked_at", "service_id", "status", "workspace_id"]],
      ["availability_windows", ["created_at", "ends_at", "starts_at", "window_id", "workspace_id"]],
      ["appointments", ["appointment_id", "cancelled_at", "completed_at", "created_at", "end_at", "request_id", "service_id", "start_at", "status", "utc_offset_minutes", "workspace_id"]],
      ["ledger_entries", ["amount_minor", "business_date", "category", "created_at", "currency", "description", "entry_id", "kind", "updated_at", "workspace_id"]],
      ["marketing_brand_profiles", ["brand_voice", "business_name", "business_summary", "constraints_text", "default_audience", "updated_at", "workspace_id"]],
      ["marketing_campaigns", ["brief", "campaign_id", "created_at", "draft", "feedback_note", "feedback_rating", "feedback_updated_at", "provider", "workspace_id"]],
      ["business_chat_ai_consents", ["chat_hash", "client_label", "connection_id", "consent_version", "expires_at", "granted_at", "granted_message_id", "provider", "workspace_id"]],
      ["business_chat_ai_consent_commands", ["chat_hash", "connection_id", "expires_at", "last_message_id", "workspace_id"]],
      ["business_chat_ai_suggestions", ["agreed_price", "booking_status", "chat_hash", "client_label", "connection_id", "created_at", "expires_at", "provider", "service_request", "source_fingerprint", "source_message_id", "source_state", "status", "suggestion_id", "workspace_id"]],
      ["ai_usage_global_months", ["monthly_limit_micro_usd", "period_start", "policy_hash", "request_count", "reserved_micro_usd", "spent_micro_usd"]],
      ["ai_usage_workspace_months", ["monthly_limit_micro_usd", "period_start", "policy_hash", "request_count", "reserved_micro_usd", "spent_micro_usd", "workspace_id"]],
      ["ai_usage_events", ["actual_micro_usd", "created_at", "estimated_input_tokens", "feature", "finalized_at", "idempotency_key_hash", "input_tokens", "max_output_tokens", "model", "output_tokens", "period_start", "provider", "request_id", "reserved_micro_usd", "status", "workspace_id"]]
    ]);
    for (const [tableName, expected] of expectedColumns) {
      const columns = await pool.query<{ column_name: string }>(
        "SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 ORDER BY column_name",
        [tableName]
      );
      assert.deepEqual(columns.rows.map((row) => row.column_name), expected);
    }
  } finally {
    await pool.end();
  }
});

test("PostgreSQL stores bounded opaque Telegram Business connection IDs safely", async () => {
  const { pool } = createPostgresHarness();
  try {
    await runMigrations(pool, "up");
    const repository = createPostgresTenantRepository(pool);
    const connectionId = "synthetic:business/connection+001=雪";
    assert.equal(await repository.createWorkspace(SYNTHETIC_TENANT_ID), true);
    assert.equal(await repository.bindOwner(SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID), true);
    assert.deepEqual(await repository.applyBusinessConnectionUpdate(
      connectionId, SYNTHETIC_OWNER_ID, true, 990_000_001, 1_800_000_000
    ), { workspaceId: SYNTHETIC_TENANT_ID, applied: true });
    const maxLengthId = "x".repeat(256);
    assert.deepEqual(await repository.applyBusinessConnectionUpdate(
      maxLengthId, SYNTHETIC_OWNER_ID, true, 990_000_003, 1_800_000_001
    ), { workspaceId: SYNTHETIC_TENANT_ID, applied: true });
    assert.equal(await repository.tenantForEnabledConnection(connectionId), SYNTHETIC_TENANT_ID);
    assert.equal(await repository.tenantForEnabledConnection(maxLengthId), SYNTHETIC_TENANT_ID);
    assert.equal(await repository.claimProcessedUpdate(990_000_002, "business_message", connectionId), true);

    for (const invalidId of ["x".repeat(257), "synthetic\nconnection"]) {
      await assert.rejects(pool.query(
        `INSERT INTO business_connections (connection_id, telegram_user_id, workspace_id, is_enabled)
         VALUES ($1, $2, $3, TRUE)`,
        [invalidId, SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID]
      ), /check constraint|violates check/i);
    }

    assert.deepEqual(await runMigrations(pool, "down"), ["0020_business_chat_source_order"]);


    assert.deepEqual(await runMigrations(pool, "down"), ["0019_client_notes"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0018_client_records"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0017_business_chat_recommendation_freshness"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0016_workspace_event_outbox"]);
    await assert.rejects(runMigrations(pool, "down"), /check constraint|violates check/i,
      "rollback must not reintroduce the old ID format while opaque IDs are stored");
    assert.equal(await repository.tenantForEnabledConnection(connectionId), SYNTHETIC_TENANT_ID);
    assert.deepEqual(await runMigrations(pool, "up"), ["0016_workspace_event_outbox", "0017_business_chat_recommendation_freshness", "0018_client_records", "0019_client_notes", "0020_business_chat_source_order"]);
  } finally {
    await pool.end();
  }
});

test("PostgreSQL ignores stale Business connection changes and accepts Telegram sequence resets", async () => {
  const { pool } = createPostgresHarness();
  try {
    await runMigrations(pool, "up");
    const repository = createPostgresTenantRepository(pool);
    assert.equal(await repository.createWorkspace(SYNTHETIC_TENANT_ID), true);
    assert.equal(await repository.bindOwner(SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID), true);

    const nowSeconds = Math.floor(Date.now() / 1_000);
    const processAt = (update: unknown, time: number) => processTelegramUpdate(update, repository, {
      nowSeconds: time,
      chatHashSecret: "",
      aiReadyProviders: []
    });
    const disabled = {
      update_id: 100_020,
      business_connection: { ...syntheticConnectionUpdate.business_connection, is_enabled: false }
    };
    const staleEnable = structuredClone(syntheticConnectionUpdate);
    staleEnable.update_id = 100_010;

    assert.equal((await processAt(disabled, nowSeconds)).status, "accepted");
    assert.equal(await repository.tenantForEnabledConnection(SYNTHETIC_CONNECTION_ID), undefined);
    assert.deepEqual(await processAt(staleEnable, nowSeconds + 1), {
      status: "ignored",
      connectionDiagnostic: { result: "stale" }
    });
    assert.equal(await repository.tenantForEnabledConnection(SYNTHETIC_CONNECTION_ID), undefined);

    await pool.query(
      "UPDATE business_connections SET updated_at = to_timestamp($2) WHERE connection_id = $1",
      [SYNTHETIC_CONNECTION_ID, nowSeconds - 8 * 24 * 60 * 60]
    );
    const resetEnable = structuredClone(syntheticConnectionUpdate);
    resetEnable.update_id = 10;
    assert.equal((await processAt(resetEnable, nowSeconds + 2)).status, "accepted");
    assert.equal(await repository.tenantForEnabledConnection(SYNTHETIC_CONNECTION_ID), SYNTHETIC_TENANT_ID);
    const watermark = await pool.query<{ last_update_id: string; is_enabled: boolean }>(
      "SELECT last_update_id::text, is_enabled FROM business_connections WHERE connection_id = $1",
      [SYNTHETIC_CONNECTION_ID]
    );
    assert.deepEqual(watermark.rows[0], { last_update_id: "10", is_enabled: true });
  } finally {
    await pool.end();
  }
});

test("marketing profiles, campaign history and feedback persist within their workspace", async () => {
  const { pool } = createPostgresHarness();
  try {
    await runMigrations(pool, "up");
    const repository = createPostgresTenantRepository(pool);
    const workspaceA = "tenant_marketing_a";
    const workspaceB = "tenant_marketing_b";
    assert.equal(await repository.createWorkspace(workspaceA), true);
    assert.equal(await repository.createWorkspace(workspaceB), true);
    assert.deepEqual(await repository.getMarketingBrandProfile(workspaceA), {
      businessName: "",
      businessSummary: "",
      defaultAudience: "",
      brandVoice: "",
      constraints: "",
      updatedAt: null
    });
    const profileInput = {
      businessName: "Synthetic Studio",
      businessSummary: "Synthetic service facts",
      defaultAudience: "Synthetic audience",
      brandVoice: "Warm and direct",
      constraints: "No guaranteed outcomes"
    };
    const savedProfile = await repository.saveMarketingBrandProfile(workspaceA, profileInput);
    assert.deepEqual(savedProfile, {
      ...profileInput,
      updatedAt: savedProfile?.updatedAt
    });
    assert.ok(savedProfile?.updatedAt);
    assert.equal((await repository.getMarketingBrandProfile(workspaceB))?.businessName, "");
    assert.equal(await repository.saveMarketingBrandProfile("missing_workspace", profileInput), undefined);

    const input = {
      provider: "mock" as const,
      brief: {
        businessName: profileInput.businessName,
        businessSummary: profileInput.businessSummary,
        goal: "Introduce a synthetic service",
        audience: "Synthetic audience",
        brandVoice: profileInput.brandVoice,
        constraints: profileInput.constraints,
        services: [{ title: "Synthetic service", description: "Synthetic facts", price: "$25.00" }]
      },
      draft: "Synthetic campaign draft"
    };
    const campaignA = await repository.createMarketingCampaign(workspaceA, input);
    const campaignB = await repository.createMarketingCampaign(workspaceB, {
      ...input,
      draft: "Private workspace B draft"
    });
    assert.ok(campaignA !== undefined && campaignB !== undefined);
    assert.deepEqual(await repository.listMarketingCampaigns(workspaceA, { limit: 25, offset: 0 }), [campaignA]);
    assert.equal((await repository.listMarketingCampaigns(workspaceB, { limit: 25, offset: 0 }))[0]?.draft,
      "Private workspace B draft");

    const feedback = await repository.updateMarketingCampaignFeedback(workspaceA, campaignA.campaignId, {
      rating: "helpful",
      note: "Keep the concise opening"
    });
    assert.equal(feedback?.rating, "helpful");
    assert.equal(feedback?.note, "Keep the concise opening");
    assert.ok(feedback?.updatedAt);
    assert.deepEqual(
      (await repository.getHelpfulMarketingCampaignExamples(workspaceA, [campaignA.campaignId, campaignB.campaignId]))
        .map((campaign) => campaign.campaignId),
      [campaignA.campaignId]
    );
    await repository.updateMarketingCampaignFeedback(workspaceB, campaignB.campaignId, { rating: "helpful" });
    assert.deepEqual(
      (await repository.getHelpfulMarketingCampaignExamples(workspaceA, [campaignA.campaignId, campaignB.campaignId]))
        .map((campaign) => campaign.campaignId),
      [campaignA.campaignId]
    );
    assert.deepEqual(
      (await repository.getHelpfulMarketingCampaignExamples(workspaceB, [campaignA.campaignId, campaignB.campaignId]))
        .map((campaign) => campaign.campaignId),
      [campaignB.campaignId]
    );
    assert.equal(await repository.updateMarketingCampaignFeedback(workspaceA, campaignB.campaignId, {
      rating: "needs_changes"
    }), undefined);
    assert.equal(await repository.removeMarketingCampaign(workspaceA, campaignB.campaignId), false);
    assert.equal(await repository.removeMarketingCampaign(workspaceA, campaignA.campaignId), true);
    assert.deepEqual(await repository.listMarketingCampaigns(workspaceA, { limit: 25, offset: 0 }), []);
    assert.deepEqual(await runMigrations(pool, "down"), ["0020_business_chat_source_order"]);

    assert.deepEqual(await runMigrations(pool, "down"), ["0019_client_notes"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0018_client_records"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0017_business_chat_recommendation_freshness"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0016_workspace_event_outbox"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0015_opaque_business_connection_ids"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0014_business_connection_update_order"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0013_business_chat_consent_v3"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0012_business_chat_update_order"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0011_ai_usage_budget"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0010_business_chat_ai"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0009_booking_follow_up_consent"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0008_marketing_workspace"]);
    assert.equal((await pool.query<{ table_name: string | null }>(
      "SELECT to_regclass('public.marketing_campaigns') AS table_name"
    )).rows[0]?.table_name, null);
    assert.equal((await pool.query<{ table_name: string | null }>(
      "SELECT to_regclass('public.marketing_brand_profiles') AS table_name"
    )).rows[0]?.table_name, null);
    assert.equal(await repository.workspaceExists(workspaceA), true);
    assert.deepEqual(await runMigrations(pool, "up"), ["0008_marketing_workspace", "0009_booking_follow_up_consent", "0010_business_chat_ai", "0011_ai_usage_budget", "0012_business_chat_update_order", "0013_business_chat_consent_v3", "0014_business_connection_update_order", "0015_opaque_business_connection_ids", "0016_workspace_event_outbox", "0017_business_chat_recommendation_freshness", "0018_client_records", "0019_client_notes", "0020_business_chat_source_order"]);
    assert.equal((await repository.getMarketingBrandProfile(workspaceA))?.businessName, "");
  } finally {
    await pool.end();
  }
});

test("migration 0006 preserves v1 pending and confirmed requests created under the prior schema", async () => {
  const { pool } = createPostgresHarness();
  const workspaceId = "legacy_consent_workspace";
  const publicSlug = `ws-${"e".repeat(32)}`;
  try {
    await runMigrations(pool, "up");
    assert.deepEqual(await runMigrations(pool, "down"), ["0020_business_chat_source_order"]);

    assert.deepEqual(await runMigrations(pool, "down"), ["0019_client_notes"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0018_client_records"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0017_business_chat_recommendation_freshness"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0016_workspace_event_outbox"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0015_opaque_business_connection_ids"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0014_business_connection_update_order"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0013_business_chat_consent_v3"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0012_business_chat_update_order"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0011_ai_usage_budget"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0010_business_chat_ai"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0009_booking_follow_up_consent"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0008_marketing_workspace"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0007_manual_ledger"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0006_confirmed_revocation"]);
    const repository = createPostgresTenantRepository(pool);
    assert.equal(await repository.createWorkspace(workspaceId, publicSlug), true);
    assert.equal(await repository.createWorkspace("legacy_other_workspace", `ws-${"d".repeat(32)}`), true);
    const service = await repository.createService(workspaceId, {
      title: "Synthetic legacy consultation", description: "Synthetic", durationMinutes: 30,
      priceMinor: 1_000, currency: "USD"
    });
    assert.ok(service !== undefined);
    const makeLegacyRequest = (id: string) => ({
      requestId: `br-${id.repeat(32)}`,
      preferredAt: "2027-03-15T02:30:00.000Z",
      timezoneOffsetMinutes: 480,
      clientName: "Synthetic Legacy Client",
      contactMethod: "email" as const,
      contactValue: "legacy@example.test",
      consentVersion: "booking-request-v1",
      consentedAtSeconds: 1_800_000_000,
      revocationTokenHash: createHash("sha256").update(`synthetic-${id}`).digest("hex")
    });
    const pending = makeLegacyRequest("1");
    const confirmed = makeLegacyRequest("2");
    for (const legacyRequest of [pending, confirmed]) {
      await pool.query(
        `INSERT INTO booking_requests (
           request_id, workspace_id, service_id, preferred_at, preferred_offset_minutes,
           client_name, contact_method, contact_value, consent_version, consented_at, revocation_token_hash
         ) VALUES ($1, $2, $3, $4::timestamptz, $5, $6, $7, $8, $9, to_timestamp($10), $11)`,
        [legacyRequest.requestId, workspaceId, service.serviceId, legacyRequest.preferredAt,
          legacyRequest.timezoneOffsetMinutes, legacyRequest.clientName, legacyRequest.contactMethod,
          legacyRequest.contactValue, legacyRequest.consentVersion, legacyRequest.consentedAtSeconds,
          legacyRequest.revocationTokenHash]
      );
    }
    await pool.query(
      "UPDATE booking_requests SET status = 'confirmed', revocation_token_hash = NULL WHERE request_id = $1",
      [confirmed.requestId]
    );
    await pool.query(
      `INSERT INTO appointments (appointment_id, workspace_id, request_id, service_id, start_at, end_at, utc_offset_minutes)
       VALUES ($1, $2, $3, $4, $5::timestamptz, $6::timestamptz, $7)`,
      [`ap-${"f".repeat(32)}`, workspaceId, confirmed.requestId, service.serviceId,
        "2027-03-15T02:30:00Z", "2027-03-15T03:00:00Z", 480]
    );

    assert.deepEqual(await runMigrations(pool, "up"), [
      "0006_confirmed_revocation", "0007_manual_ledger", "0008_marketing_workspace", "0009_booking_follow_up_consent", "0010_business_chat_ai", "0011_ai_usage_budget", "0012_business_chat_update_order", "0013_business_chat_consent_v3", "0014_business_connection_update_order", "0015_opaque_business_connection_ids", "0016_workspace_event_outbox", "0017_business_chat_recommendation_freshness", "0018_client_records", "0019_client_notes", "0020_business_chat_source_order"
    ]);
    const pendingRequest = (await repository.listPendingBookingRequests(workspaceId))[0];
    assert.equal(pendingRequest?.requestId, pending.requestId);
    assert.equal(pendingRequest?.consentVersion, "booking-request-v1");
    const confirmedRow = await pool.query<{ status: string; consent_version: string; revocation_token_hash: string | null }>(
      "SELECT status, consent_version, revocation_token_hash FROM booking_requests WHERE request_id = $1",
      [confirmed.requestId]
    );
    assert.deepEqual(confirmedRow.rows[0], {
      status: "confirmed", consent_version: "booking-request-v1", revocation_token_hash: null
    });
    assert.equal((await repository.listAppointments(workspaceId))[0]?.clientName, "Synthetic Legacy Client");
    assert.deepEqual(await repository.summarizeAppointments(workspaceId, {
      fromDate: "2027-03-15",
      toDate: "2027-03-15"
    }), [{
      localDate: "2027-03-15",
      confirmedCount: 1,
      completedCount: 0,
      cancelledCount: 0
    }]);
    assert.deepEqual(await repository.summarizeAppointments("legacy_other_workspace", {
      fromDate: "2027-03-15",
      toDate: "2027-03-15"
    }), []);
    assert.deepEqual(await repository.listConfirmedAppointmentIntervals(workspaceId), [{
      startAt: "2027-03-15T02:30:00.000Z",
      endAt: "2027-03-15T03:00:00.000Z"
    }]);
  } finally {
    await pool.end();
  }
});

test("service catalog repositories scope CRUD and public reads by tenant slug", async () => {
  const { pool } = createPostgresHarness();
  try {
    await runMigrations(pool, "up");
    const repository = createPostgresTenantRepository(pool);
    const workspaceA = "tenant_catalog_a";
    const workspaceB = "tenant_catalog_b";
    const slugA = `ws-${"a".repeat(32)}`;
    const slugB = `ws-${"b".repeat(32)}`;
    assert.equal(await repository.createWorkspace(workspaceA, slugA), true);
    assert.equal(await repository.createWorkspace(workspaceB, slugB), true);

    const serviceA = await repository.createService(workspaceA, {
      title: "Synthetic haircut",
      description: "Synthetic service A",
      durationMinutes: 45,
      priceMinor: 4_500,
      currency: "USD"
    });
    const serviceASecond = await repository.createService(workspaceA, {
      title: "Synthetic styling",
      description: "",
      durationMinutes: 30,
      priceMinor: 3_000,
      currency: "USD"
    });
    const serviceB = await repository.createService(workspaceB, {
      title: "Synthetic massage",
      description: "Synthetic service B",
      durationMinutes: 60,
      priceMinor: 7_000,
      currency: "EUR"
    });
    assert.ok(serviceA !== undefined && serviceASecond !== undefined && serviceB !== undefined);
    if (serviceA === undefined || serviceASecond === undefined || serviceB === undefined) {
      throw new Error("Expected synthetic services to be created");
    }
    const publicServiceAId = (await repository.publicServicesForSlug(slugA))?.[0]?.publicServiceId;
    const publicServiceBId = (await repository.publicServicesForSlug(slugB))?.[0]?.publicServiceId;
    assert.match(publicServiceAId ?? "", /^ps-[a-f0-9]{32}$/);
    assert.match(publicServiceBId ?? "", /^ps-[a-f0-9]{32}$/);
    assert.notEqual(publicServiceAId, serviceA.serviceId);
    assert.notEqual(publicServiceBId, serviceB.serviceId);

    assert.deepEqual((await repository.listServices(workspaceA)).map(({ title }) => title), [
      "Synthetic haircut",
      "Synthetic styling"
    ]);
    assert.deepEqual((await repository.listServices(workspaceB)).map(({ title }) => title), ["Synthetic massage"]);
    assert.equal(await repository.updateService(workspaceA, serviceB.serviceId, { title: "Cross-tenant edit" }), undefined);
    assert.equal((await repository.listServices(workspaceB))[0]?.title, "Synthetic massage");

    const edited = await repository.updateService(workspaceA, serviceA.serviceId, {
      title: "Synthetic haircut updated",
      priceMinor: 5_000
    });
    assert.equal(edited?.title, "Synthetic haircut updated");
    assert.equal(edited?.priceMinor, 5_000);
    assert.equal((await repository.updateService(workspaceA, serviceASecond.serviceId, { isActive: false }))?.isActive, false);

    assert.deepEqual(await repository.publicServicesForSlug(slugA), [{
      publicServiceId: publicServiceAId,
      title: "Synthetic haircut updated",
      description: "Synthetic service A",
      durationMinutes: 45,
      priceMinor: 5_000,
      currency: "USD"
    }]);
    assert.deepEqual(await repository.publicServicesForSlug(slugB), [{
      publicServiceId: publicServiceBId,
      title: "Synthetic massage",
      description: "Synthetic service B",
      durationMinutes: 60,
      priceMinor: 7_000,
      currency: "EUR"
    }]);
    assert.equal(await repository.publicServicesForSlug(`ws-${"c".repeat(32)}`), undefined);
    assert.equal((await repository.updateService(workspaceA, serviceASecond.serviceId, { isActive: true }))?.isActive, true);
    assert.equal((await repository.publicServicesForSlug(slugA))?.length, 2);
  } finally {
    await pool.end();
  }
});

test("catalog migration backfills distinct stable slugs for existing workspaces", async () => {
  const { pool } = createPostgresHarness();
  try {
    await runMigrations(pool, "up");
    assert.deepEqual(await runMigrations(pool, "down"), ["0020_business_chat_source_order"]);

    assert.deepEqual(await runMigrations(pool, "down"), ["0019_client_notes"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0018_client_records"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0017_business_chat_recommendation_freshness"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0016_workspace_event_outbox"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0015_opaque_business_connection_ids"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0014_business_connection_update_order"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0013_business_chat_consent_v3"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0012_business_chat_update_order"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0011_ai_usage_budget"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0010_business_chat_ai"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0009_booking_follow_up_consent"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0008_marketing_workspace"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0007_manual_ledger"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0006_confirmed_revocation"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0005_appointments"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0004_booking_requests"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0003_service_catalog"]);
    await pool.query("INSERT INTO workspaces (workspace_id) VALUES ($1), ($2)", ["legacy_workspace_a", "legacy_workspace_b"]);
    assert.deepEqual(await runMigrations(pool, "up"), [
      "0003_service_catalog", "0004_booking_requests", "0005_appointments", "0006_confirmed_revocation",
      "0007_manual_ledger", "0008_marketing_workspace", "0009_booking_follow_up_consent", "0010_business_chat_ai", "0011_ai_usage_budget", "0012_business_chat_update_order", "0013_business_chat_consent_v3", "0014_business_connection_update_order", "0015_opaque_business_connection_ids", "0016_workspace_event_outbox", "0017_business_chat_recommendation_freshness", "0018_client_records", "0019_client_notes", "0020_business_chat_source_order"
    ]);
    const rows = await pool.query<{ workspace_id: string; public_slug: string }>(
      "SELECT workspace_id, public_slug FROM workspaces ORDER BY workspace_id"
    );
    assert.equal(rows.rows.length, 2);
    assert.match(rows.rows[0]?.public_slug ?? "", /^ws-[a-f0-9]{32}$/);
    assert.match(rows.rows[1]?.public_slug ?? "", /^ws-[a-f0-9]{32}$/);
    assert.notEqual(rows.rows[0]?.public_slug, rows.rows[1]?.public_slug);
    assert.notEqual(rows.rows[0]?.workspace_id, rows.rows[0]?.public_slug);
    assert.equal(await createPostgresTenantRepository(pool).publicSlugForWorkspace("legacy_workspace_a"), rows.rows[0]?.public_slug);
  } finally {
    await pool.end();
  }
});

test("processed updates survive repository recreation and disabled connections stop routing", async () => {
  const { pool } = createPostgresHarness();
  try {
    await runMigrations(pool, "up");
    const firstRepository = createPostgresTenantRepository(pool);
    await firstRepository.createWorkspace(SYNTHETIC_TENANT_ID);
    await firstRepository.bindOwner(SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID);
    assert.equal((await processTelegramUpdate(syntheticConnectionUpdate, firstRepository)).status, "accepted");

    const restartedRepository = new PostgresTenantRepository(pool, pool);
    assert.deepEqual(await processTelegramUpdate(syntheticConnectionUpdate, restartedRepository), {
      status: "duplicate",
      updateId: syntheticConnectionUpdate.update_id
    });
    assert.equal((await processTelegramUpdate(syntheticBusinessMessageUpdate, restartedRepository)).status, "accepted");

    const disabled = {
      update_id: 100_041,
      business_connection: { ...syntheticConnectionUpdate.business_connection, is_enabled: false }
    };
    assert.equal((await processTelegramUpdate(disabled, restartedRepository)).status, "accepted");
    assert.equal(await restartedRepository.tenantForEnabledConnection(SYNTHETIC_CONNECTION_ID), undefined);
    assert.equal((await processTelegramUpdate({ ...syntheticBusinessMessageUpdate, update_id: 100_042 }, restartedRepository)).status, "ignored");
  } finally {
    await pool.end();
  }
});

test("storage errors roll back both the update claim and connection mutation", async () => {
  const { database, pool } = createPostgresHarness();
  try {
    await runMigrations(pool, "up");
    const repository = createPostgresTenantRepository(pool);
    await repository.createWorkspace(SYNTHETIC_TENANT_ID);
    await repository.bindOwner(SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID);
    await database.exec(`
      CREATE FUNCTION reject_synthetic_connection_write() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic storage failure'; END; $$;
      CREATE TRIGGER reject_synthetic_connection_write
      BEFORE INSERT OR UPDATE ON business_connections
      FOR EACH ROW EXECUTE FUNCTION reject_synthetic_connection_write();
    `);

    await assert.rejects(processTelegramUpdate(syntheticConnectionUpdate, repository), /synthetic storage failure/);
    assert.equal(await repository.tenantForEnabledConnection(SYNTHETIC_CONNECTION_ID), undefined);

    await database.exec(`
      DROP TRIGGER reject_synthetic_connection_write ON business_connections;
      DROP FUNCTION reject_synthetic_connection_write();
    `);
    assert.equal((await processTelegramUpdate(syntheticConnectionUpdate, repository)).status, "accepted");
  } finally {
    await pool.end();
  }
});

test("migration rollback removes only the latest migration and supports reapply", async () => {
  const { pool } = createPostgresHarness();
  try {
    await runMigrations(pool, "up");
    const repository = createPostgresTenantRepository(pool);
    assert.equal(await repository.createWorkspace("tenant_rollback"), true);
    assert.ok(await repository.createService("tenant_rollback", {
      title: "Synthetic rollback service",
      description: "",
      durationMinutes: 30,
      priceMinor: 2_500,
      currency: "USD"
    }));
    assert.deepEqual(await runMigrations(pool, "down"), ["0020_business_chat_source_order"]);

    assert.deepEqual(await runMigrations(pool, "down"), ["0019_client_notes"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0018_client_records"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0017_business_chat_recommendation_freshness"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0016_workspace_event_outbox"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0015_opaque_business_connection_ids"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0014_business_connection_update_order"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0013_business_chat_consent_v3"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0012_business_chat_update_order"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0011_ai_usage_budget"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0010_business_chat_ai"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0009_booking_follow_up_consent"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0008_marketing_workspace"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0007_manual_ledger"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0006_confirmed_revocation"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0005_appointments"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0004_booking_requests"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0003_service_catalog"]);
    const serviceTable = await pool.query<{ table_name: string | null }>(
      "SELECT to_regclass('public.services') AS table_name"
    );
    assert.equal(serviceTable.rows[0]?.table_name, null);
    const workspaceSlug = await pool.query<{ column_name: string | null }>(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'workspaces' AND column_name = 'public_slug'`
    );
    assert.equal(workspaceSlug.rows.length, 0);
    assert.equal((await pool.query<{ count: string }>("SELECT COUNT(*)::text AS count FROM workspaces")).rows[0]?.count, "1");
    assert.deepEqual(await runMigrations(pool, "up"), [
      "0003_service_catalog", "0004_booking_requests", "0005_appointments", "0006_confirmed_revocation",
      "0007_manual_ledger", "0008_marketing_workspace", "0009_booking_follow_up_consent", "0010_business_chat_ai", "0011_ai_usage_budget", "0012_business_chat_update_order", "0013_business_chat_consent_v3", "0014_business_connection_update_order", "0015_opaque_business_connection_ids", "0016_workspace_event_outbox", "0017_business_chat_recommendation_freshness", "0018_client_records", "0019_client_notes", "0020_business_chat_source_order"
    ]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0020_business_chat_source_order"]);

    assert.deepEqual(await runMigrations(pool, "down"), ["0019_client_notes"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0018_client_records"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0017_business_chat_recommendation_freshness"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0016_workspace_event_outbox"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0015_opaque_business_connection_ids"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0014_business_connection_update_order"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0013_business_chat_consent_v3"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0012_business_chat_update_order"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0011_ai_usage_budget"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0010_business_chat_ai"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0009_booking_follow_up_consent"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0008_marketing_workspace"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0007_manual_ledger"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0006_confirmed_revocation"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0005_appointments"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0004_booking_requests"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0003_service_catalog"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0002_owner_sessions"]);
    const tables = await pool.query<{ table_name: string | null }>(
      "SELECT to_regclass('public.workspaces') AS table_name"
    );
    assert.notEqual(tables.rows[0]?.table_name, null);
    assert.deepEqual(await runMigrations(pool, "up"), [
      "0002_owner_sessions", "0003_service_catalog", "0004_booking_requests", "0005_appointments",
      "0006_confirmed_revocation", "0007_manual_ledger", "0008_marketing_workspace", "0009_booking_follow_up_consent", "0010_business_chat_ai", "0011_ai_usage_budget", "0012_business_chat_update_order", "0013_business_chat_consent_v3", "0014_business_connection_update_order", "0015_opaque_business_connection_ids", "0016_workspace_event_outbox", "0017_business_chat_recommendation_freshness", "0018_client_records", "0019_client_notes", "0020_business_chat_source_order"
    ]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0020_business_chat_source_order"]);

    assert.deepEqual(await runMigrations(pool, "down"), ["0019_client_notes"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0018_client_records"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0017_business_chat_recommendation_freshness"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0016_workspace_event_outbox"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0015_opaque_business_connection_ids"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0014_business_connection_update_order"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0013_business_chat_consent_v3"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0012_business_chat_update_order"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0011_ai_usage_budget"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0010_business_chat_ai"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0009_booking_follow_up_consent"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0008_marketing_workspace"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0007_manual_ledger"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0006_confirmed_revocation"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0005_appointments"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0004_booking_requests"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0003_service_catalog"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0002_owner_sessions"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0001_tenant_persistence"]);
    assert.equal((await pool.query<{ table_name: string | null }>(
      "SELECT to_regclass('public.workspaces') AS table_name"
    )).rows[0]?.table_name, null);
    assert.deepEqual(await runMigrations(pool, "up"), [
      "0001_tenant_persistence",
      "0002_owner_sessions",
      "0003_service_catalog",
      "0004_booking_requests",
      "0005_appointments",
      "0006_confirmed_revocation",
      "0007_manual_ledger",
      "0008_marketing_workspace",
      "0009_booking_follow_up_consent",
      "0010_business_chat_ai",
      "0011_ai_usage_budget", "0012_business_chat_update_order", "0013_business_chat_consent_v3", "0014_business_connection_update_order", "0015_opaque_business_connection_ids", "0016_workspace_event_outbox", "0017_business_chat_recommendation_freshness", "0018_client_records", "0019_client_notes", "0020_business_chat_source_order"
    ]);
  } finally {
    await pool.end();
  }
});

test("Mini App login bootstraps isolated owner sessions with hashed tokens and revocation", async () => {
  const { database, pool } = createPostgresHarness();
  const now = { seconds: 1_800_000_000 };
  try {
    await runMigrations(pool, "up");
    const repository = createPostgresTenantRepository(pool);
    const server = createAppServer({
      webhookSecret: "synthetic-webhook-secret-only",
      botToken: SYNTHETIC_BOT_TOKEN,
      botUsername: "example_business_bot",
      repository,
      nowSeconds: () => now.seconds,
      secureCookies: true,
      sessionPersistenceAvailable: true
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    assert.notEqual(address, null);
    if (address === null || typeof address === "string") throw new Error("Expected a TCP listener");
    const origin = `http://127.0.0.1:${address.port}`;
    const login = async (initData: string, extra: Record<string, unknown> = {}) => fetch(`${origin}/api/mini-app/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ initData, ...extra })
    });
    const cookieFrom = (response: Response): { header: string; token: string } => {
      const header = response.headers.get("set-cookie");
      assert.notEqual(header, null);
      const match = /^luna_session=([A-Za-z0-9_-]{43});/.exec(header ?? "");
      assert.notEqual(match, null);
      return { header: header ?? "", token: match?.[1] ?? "" };
    };
    const sessionRequest = (cookie: string) => fetch(`${origin}/api/mini-app/session`, {
      headers: { cookie }
    });

    try {
      await database.exec(`
        CREATE FUNCTION reject_synthetic_owner_session() RETURNS trigger
        LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic session storage failure'; END; $$;
        CREATE TRIGGER reject_synthetic_owner_session
        BEFORE INSERT ON owner_sessions
        FOR EACH ROW EXECUTE FUNCTION reject_synthetic_owner_session();
      `);
      assert.equal((await login(buildSignedInitData(SYNTHETIC_BOT_TOKEN, now.seconds, 700000003))).status, 503);
      assert.equal(await repository.workspaceForOwner("700000003"), undefined);
      assert.equal((await pool.query<{ count: string }>("SELECT COUNT(*)::text AS count FROM workspaces")).rows[0]?.count, "0");
      await database.exec(`
        DROP TRIGGER reject_synthetic_owner_session ON owner_sessions;
        DROP FUNCTION reject_synthetic_owner_session();
      `);

      const signed = buildSignedInitData(SYNTHETIC_BOT_TOKEN, now.seconds);
      const unsigned = signed.replace(/&hash=[^&]+/, "");
      const tampered = `${signed}&extra=changed`;
      const stale = buildSignedInitData(SYNTHETIC_BOT_TOKEN, now.seconds - 301);
      for (const invalid of [unsigned, tampered, stale]) {
        assert.equal((await login(invalid)).status, 401);
      }
      assert.equal((await pool.query<{ count: string }>("SELECT COUNT(*)::text AS count FROM workspaces")).rows[0]?.count, "0");

      const firstLogin = await login(signed);
      assert.equal(firstLogin.status, 200);
      const firstLoginBody = await firstLogin.json();
      assert.deepEqual(firstLoginBody, { ok: true });
      const firstCookie = cookieFrom(firstLogin);
      assert.match(firstCookie.header, /; Path=\//);
      assert.match(firstCookie.header, /; HttpOnly/);
      assert.match(firstCookie.header, /; SameSite=Strict/);
      assert.match(firstCookie.header, /; Secure/);
      assert.match(firstCookie.header, new RegExp(`; Max-Age=${OWNER_SESSION_LIFETIME_SECONDS}(?:;|$)`));
      assert.doesNotMatch(firstCookie.header, /; Domain=/i);
      const workspaceA = await repository.workspaceForOwner(SYNTHETIC_OWNER_ID);
      assert.ok(workspaceA !== undefined);
      assert.match(workspaceA, /^[A-Za-z0-9_-]{43}$/);
      assert.equal(JSON.stringify(firstLoginBody).includes(workspaceA), false);
      assert.equal(JSON.stringify(firstLoginBody).includes(firstCookie.token), false);
      const firstSession = await sessionRequest(`luna_session=${firstCookie.token}`);
      assert.equal(firstSession.status, 200);
      assert.deepEqual(await firstSession.json(), { authenticated: true });

      const storedFirst = await pool.query<{ token_hash: string; workspace_id: string }>(
        "SELECT token_hash, workspace_id FROM owner_sessions"
      );
      assert.equal(storedFirst.rows.length, 1);
      assert.equal(storedFirst.rows[0]?.token_hash, createHash("sha256").update(firstCookie.token).digest("hex"));
      assert.equal(storedFirst.rows[0]?.workspace_id, workspaceA);
      assert.equal(storedFirst.rows[0]?.token_hash.includes(firstCookie.token), false);

      const repeatLogin = await login(signed);
      assert.equal(repeatLogin.status, 200);
      const repeatCookie = cookieFrom(repeatLogin);
      assert.notEqual(repeatCookie.token, firstCookie.token);
      assert.equal(await repository.workspaceForOwner(SYNTHETIC_OWNER_ID), workspaceA);
      assert.equal((await pool.query("SELECT token_hash FROM owner_sessions")).rows.length, 2);

      const logout = await fetch(`${origin}/api/mini-app/logout`, {
        method: "POST",
        headers: { cookie: `luna_session=${firstCookie.token}` }
      });
      assert.equal(logout.status, 200);
      assert.match(logout.headers.get("set-cookie") ?? "", /luna_session=; Path=\/; HttpOnly; SameSite=Strict; Max-Age=0; Secure/);
      assert.equal((await sessionRequest(`luna_session=${firstCookie.token}`)).status, 401);
      assert.equal((await sessionRequest(`luna_session=${repeatCookie.token}`)).status, 200);
      const revoked = await pool.query<{ revoked_at: Date | null }>(
        "SELECT revoked_at FROM owner_sessions WHERE token_hash = $1",
        [createHash("sha256").update(firstCookie.token).digest("hex")]
      );
      assert.ok(revoked.rows[0]?.revoked_at instanceof Date);

      const ownerBId = "700000002";
      const ownerBInitData = buildSignedInitData(SYNTHETIC_BOT_TOKEN, now.seconds, Number(ownerBId));
      const ownerBLogin = await login(ownerBInitData, { workspaceId: workspaceA, tenantId: workspaceA });
      assert.equal(ownerBLogin.status, 200);
      const ownerBWorkspace = await repository.workspaceForOwner(ownerBId);
      assert.ok(ownerBWorkspace !== undefined);
      assert.notEqual(ownerBWorkspace, workspaceA);
      assert.equal(await repository.bindOwner(SYNTHETIC_OWNER_ID, ownerBWorkspace), false);

      const ownerACookie = `luna_session=${repeatCookie.token}`;
      const ownerBCookie = cookieFrom(ownerBLogin);
      const postService = (cookie: string, body: unknown) => fetch(`${origin}/api/owner/services`, {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify(body)
      });
      const patchService = (cookie: string, serviceId: string, body: unknown) => fetch(
        `${origin}/api/owner/services/${serviceId}`,
        { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body) }
      );
      const syntheticServiceA = {
        title: "Synthetic catalog service A",
        description: "Synthetic description A",
        durationMinutes: 45,
        priceMinor: 4_500,
        currency: "USD"
      };
      const invalidServiceInputs = [
        { ...syntheticServiceA, title: " " },
        { ...syntheticServiceA, description: "x".repeat(2_001) },
        { ...syntheticServiceA, durationMinutes: 0 },
        { ...syntheticServiceA, priceMinor: 1.5 },
        { ...syntheticServiceA, currency: "ZZZ" }
      ];
      for (const invalidInput of invalidServiceInputs) {
        assert.equal((await postService(ownerACookie, invalidInput)).status, 400);
      }
      assert.equal((await postService(ownerACookie, { ...syntheticServiceA, workspaceId: ownerBWorkspace })).status, 400);
      assert.equal((await postService("", syntheticServiceA)).status, 401);

      const createA = await postService(ownerACookie, syntheticServiceA);
      const createB = await postService(ownerBCookie.header, {
        title: "Synthetic catalog service B",
        description: "Synthetic description B",
        durationMinutes: 60,
        priceMinor: 7_000,
        currency: "EUR"
      });
      assert.equal(createA.status, 201);
      assert.equal(createB.status, 201);
      const createdA = (await createA.json() as { service: { serviceId: string } }).service;
      const createdB = (await createB.json() as { service: { serviceId: string } }).service;

      assert.equal((await patchService(ownerACookie, createdB.serviceId, { title: "Cross-tenant edit" })).status, 404);
      assert.equal((await patchService(ownerACookie, createdA.serviceId, { workspaceId: ownerBWorkspace, isActive: false })).status, 400);
      assert.equal((await fetch(`${origin}/api/owner/services?workspaceId=${ownerBWorkspace}`, {
        headers: { cookie: ownerACookie }
      })).status, 400);

      const ownerAList = await fetch(`${origin}/api/owner/services`, { headers: { cookie: ownerACookie } });
      const ownerBList = await fetch(`${origin}/api/owner/services`, { headers: { cookie: ownerBCookie.header } });
      assert.equal(ownerAList.status, 200);
      assert.equal(ownerBList.status, 200);
      const ownerAData = await ownerAList.json() as { publicSlug: string; services: Array<{ serviceId: string }> };
      const ownerBListData = await ownerBList.json() as { publicSlug: string; services: Array<{ serviceId: string }> };
      assert.equal(ownerAData.services.length, 1);
      assert.equal(ownerAData.services[0]?.serviceId, createdA.serviceId);
      assert.equal(ownerBListData.services.length, 1);
      assert.equal(ownerBListData.services[0]?.serviceId, createdB.serviceId);
      assert.notEqual(ownerAData.publicSlug, ownerBListData.publicSlug);

      assert.equal((await patchService(ownerACookie, createdA.serviceId, { isActive: false })).status, 200);
      const publicAInactive = await fetch(`${origin}/api/public/workspaces/${ownerAData.publicSlug}/services`);
      const publicB = await fetch(`${origin}/api/public/workspaces/${ownerBListData.publicSlug}/services`);
      assert.equal(publicAInactive.status, 200);
      assert.deepEqual(await publicAInactive.json(), { services: [] });
      const publicBData = await publicB.json() as { services: Array<Record<string, unknown>> };
      assert.equal(publicBData.services.length, 1);
      assert.deepEqual(Object.keys(publicBData.services[0] ?? {}).sort(), [
        "currency",
        "description",
        "durationMinutes",
        "priceMinor",
        "publicServiceId",
        "title"
      ]);
      assert.equal(JSON.stringify(publicBData).includes(ownerBId), false);
      assert.equal(JSON.stringify(publicBData).includes(ownerBWorkspace), false);
      assert.equal(JSON.stringify(publicBData).includes(ownerBCookie.token), false);
      assert.equal((await fetch(`${origin}/api/public/workspaces/ws-${"c".repeat(32)}/services`)).status, 404);

      assert.equal((await patchService(ownerACookie, createdA.serviceId, { isActive: true })).status, 200);
      const publicAActive = await fetch(`${origin}/api/public/workspaces/${ownerAData.publicSlug}/services`);
      const publicAData = await publicAActive.json() as { services: Array<{ title: string }> };
      assert.equal(publicAData.services.length, 1);
      assert.equal(publicAData.services[0]?.title, syntheticServiceA.title);

      now.seconds += OWNER_SESSION_LIFETIME_SECONDS;
      assert.equal((await sessionRequest(`luna_session=${repeatCookie.token}`)).status, 401);
      assert.equal((await sessionRequest(`luna_session=${ownerBCookie.token}`)).status, 401);
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  } finally {
    await pool.end();
  }
});
