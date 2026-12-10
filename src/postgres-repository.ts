import { randomBytes } from "node:crypto";
import type {
  AiUsageReservationInput,
  AiUsageReservationResult,
  AiUsageWorkspacePeriod
} from "./ai-usage.ts";
import { BUSINESS_CHAT_AI_CONSENT_VERSION } from "./business-chat.ts";
import type { PublicService, ServiceInput, ServicePatch, ServiceRecord } from "./catalog.ts";
import { newClientId, type ClientInput, type ClientListOptions, type ClientRecord } from "./clients.ts";
import { newClientNoteId, type ClientNoteInput, type ClientNoteListOptions, type ClientNoteRecord } from "./client-notes.ts";
import type {
  BusinessChatAiConsentRecord,
  BusinessChatAiSuggestionInput,
  BusinessChatAiSuggestionRecord
} from "./business-chat.ts";
import type { BusinessChatAiSuggestion } from "./assistant.ts";
import {
  BOOKING_FOLLOW_UP_CONSENT_NOTICE,
  type BookingRequestInput,
  type BookingRequestOwnerRecord,
  type FollowUpContactRecord
} from "./booking-requests.ts";
import type {
  AppointmentCalendarPeriod,
  AppointmentCalendarRecord,
  AppointmentConfirmationResult,
  AppointmentCompletionResult,
  ConfirmedAppointmentInterval,
  AppointmentDailySummaryRecord,
  AppointmentStartInput,
  AvailabilityWindowInput,
  AvailabilityWindowRecord
} from "./appointments.ts";
import {
  newLedgerEntryId,
  validLedgerEntryId,
  type LedgerEntryInput,
  type LedgerEntryListOptions,
  type LedgerEntryPatch,
  type LedgerEntryRecord,
  type LedgerPeriod,
  type LedgerSummaryRecord
} from "./ledger.ts";
import {
  newMarketingCampaignId,
  parseMarketingBrief,
  validMarketingCampaignId,
  type MarketingBrandProfile,
  type MarketingBrandProfileInput,
  type MarketingCampaignFeedback,
  type MarketingCampaignFeedbackInput,
  type MarketingCampaignInput,
  type MarketingCampaignListOptions,
  type MarketingCampaignRecord,
  type MarketingProvider
} from "./marketing.ts";
import type {
  OwnerSession,
  TelegramEventType,
  TenantRepository,
  TenantRepositorySession,
  WorkspaceEventFailureCode,
  WorkspaceEventInput,
  WorkspaceEventProcessResult,
  WorkspaceEventRecord,
  WorkspaceEventRetryResult
} from "./repository.ts";
import type { OwnerAttentionCategory, OwnerAttentionSummary } from "./owner-attention.ts";
import { isValidTelegramBusinessConnectionId } from "./telegram-identifiers.ts";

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

const WORKSPACE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const TELEGRAM_ID_PATTERN = /^[1-9][0-9]{0,15}$/;
const TOKEN_HASH_PATTERN = /^[a-f0-9]{64}$/;
const PUBLIC_SLUG_PATTERN = /^ws-[a-f0-9]{32}$/;
const SERVICE_ID_PATTERN = /^[1-9][0-9]{0,18}$/;
const PUBLIC_SERVICE_ID_PATTERN = /^ps-[a-f0-9]{32}$/;
const REQUEST_ID_PATTERN = /^br-[a-f0-9]{32}$/;
const AVAILABILITY_WINDOW_ID_PATTERN = /^av-[a-f0-9]{32}$/;
const APPOINTMENT_ID_PATTERN = /^ap-[a-f0-9]{32}$/;
const WORKSPACE_EVENT_ID_PATTERN = /^evt-[a-f0-9]{32}$/;
const WORKSPACE_EVENT_ATTEMPT_LIMIT = 5;
const WORKSPACE_EVENT_LOCK_WAIT_MILLISECONDS = 30_000;
const WORKSPACE_EVENT_FAILURE_CODES = new Set<WorkspaceEventFailureCode>(["handler_failed", "unsupported_event"]);

function publicSlug(): string {
  return `ws-${randomBytes(16).toString("hex")}`;
}

function publicServiceId(): string {
  return `ps-${randomBytes(16).toString("hex")}`;
}

function availabilityWindowId(): string {
  return `av-${randomBytes(16).toString("hex")}`;
}

function appointmentId(): string {
  return `ap-${randomBytes(16).toString("hex")}`;
}

function ledgerEntryFromRow(row: {
  entry_id: string;
  amount_minor: number | string;
  currency: string;
  kind: "income" | "expense";
  category: string;
  description: string | null;
  business_date: string;
}): LedgerEntryRecord {
  return {
    entryId: row.entry_id,
    amountMinor: Number(row.amount_minor),
    currency: row.currency,
    kind: row.kind,
    category: row.category,
    ...(row.description === null ? {} : { description: row.description }),
    businessDate: row.business_date
  };
}

const LEDGER_ENTRY_SELECT = `entry_id, amount_minor, currency, kind, category, description, business_date::text AS business_date`;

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

function timestampText(value: string | Date): string {
  return new Date(value).toISOString();
}

function marketingBrandProfileFromRow(row: {
  business_name: string;
  business_summary: string;
  default_audience: string;
  brand_voice: string;
  constraints_text: string;
  updated_at: string | Date | null;
}): MarketingBrandProfile {
  return {
    businessName: row.business_name,
    businessSummary: row.business_summary,
    defaultAudience: row.default_audience,
    brandVoice: row.brand_voice,
    constraints: row.constraints_text,
    updatedAt: row.updated_at === null ? null : timestampText(row.updated_at)
  };
}

function marketingCampaignFromRow(row: {
  campaign_id: string;
  provider: MarketingProvider;
  brief: unknown;
  draft: string;
  feedback_rating: "helpful" | "needs_changes" | null;
  feedback_note: string | null;
  feedback_updated_at: string | Date | null;
  created_at: string | Date;
}): MarketingCampaignRecord {
  const brief = parseMarketingBrief(row.brief);
  if (brief === undefined) throw new Error("Stored marketing campaign brief is invalid");
  const feedback: MarketingCampaignFeedback | null = row.feedback_rating === null ||
      row.feedback_updated_at === null
    ? null
    : {
        rating: row.feedback_rating,
        ...(row.feedback_note === null ? {} : { note: row.feedback_note }),
        updatedAt: timestampText(row.feedback_updated_at)
      };
  return {
    campaignId: row.campaign_id,
    provider: row.provider,
    brief,
    draft: row.draft,
    feedback,
    createdAt: timestampText(row.created_at)
  };
}

const MARKETING_CAMPAIGN_SELECT =
  "campaign_id, provider, brief, draft, feedback_rating, feedback_note, feedback_updated_at, created_at";

/** PostgreSQL repository. All values are passed separately from SQL text. */
export class PostgresTenantRepository implements TenantRepository {
  private readonly queryable: SqlQueryable;
  private readonly pool: SqlPool | undefined;

  constructor(queryable: SqlQueryable, pool?: SqlPool) {
    this.queryable = queryable;
    this.pool = pool;
  }

  async createWorkspace(workspaceId: string, slug = publicSlug()): Promise<boolean> {
    if (!WORKSPACE_ID_PATTERN.test(workspaceId) || !PUBLIC_SLUG_PATTERN.test(slug)) return false;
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

  async getMarketingBrandProfile(workspaceId: string): Promise<MarketingBrandProfile | undefined> {
    const result = await this.queryable.query<{
      business_name: string;
      business_summary: string;
      default_audience: string;
      brand_voice: string;
      constraints_text: string;
      updated_at: string | Date | null;
    }>(
      [
        "SELECT COALESCE(profile.business_name, '') AS business_name,",
        "COALESCE(profile.business_summary, '') AS business_summary,",
        "COALESCE(profile.default_audience, '') AS default_audience,",
        "COALESCE(profile.brand_voice, '') AS brand_voice,",
        "COALESCE(profile.constraints_text, '') AS constraints_text, profile.updated_at",
        "FROM workspaces AS workspace",
        "LEFT JOIN marketing_brand_profiles AS profile USING (workspace_id)",
        "WHERE workspace.workspace_id = $1"
      ].join(" "),
      [workspaceId]
    );
    const row = result.rows[0];
    return row === undefined ? undefined : marketingBrandProfileFromRow(row);
  }

  async saveMarketingBrandProfile(
    workspaceId: string,
    input: MarketingBrandProfileInput
  ): Promise<MarketingBrandProfile | undefined> {
    const result = await this.queryable.query<{
      business_name: string;
      business_summary: string;
      default_audience: string;
      brand_voice: string;
      constraints_text: string;
      updated_at: string | Date;
    }>(
      [
        "INSERT INTO marketing_brand_profiles",
        "(workspace_id, business_name, business_summary, default_audience, brand_voice, constraints_text)",
        "SELECT $1, $2, $3, $4, $5, $6",
        "WHERE EXISTS (SELECT 1 FROM workspaces WHERE workspace_id = $1)",
        "ON CONFLICT (workspace_id) DO UPDATE SET",
        "business_name = EXCLUDED.business_name,",
        "business_summary = EXCLUDED.business_summary,",
        "default_audience = EXCLUDED.default_audience,",
        "brand_voice = EXCLUDED.brand_voice,",
        "constraints_text = EXCLUDED.constraints_text,",
        "updated_at = CURRENT_TIMESTAMP",
        "RETURNING business_name, business_summary, default_audience, brand_voice, constraints_text, updated_at"
      ].join(" "),
      [workspaceId, input.businessName, input.businessSummary, input.defaultAudience, input.brandVoice, input.constraints]
    );
    const row = result.rows[0];
    return row === undefined ? undefined : marketingBrandProfileFromRow(row);
  }

  async createMarketingCampaign(
    workspaceId: string,
    input: MarketingCampaignInput
  ): Promise<MarketingCampaignRecord | undefined> {
    const result = await this.queryable.query<{
      campaign_id: string;
      provider: MarketingProvider;
      brief: unknown;
      draft: string;
      feedback_rating: "helpful" | "needs_changes" | null;
      feedback_note: string | null;
      feedback_updated_at: string | Date | null;
      created_at: string | Date;
    }>(
      [
        "INSERT INTO marketing_campaigns (campaign_id, workspace_id, provider, brief, draft)",
        "SELECT $1, $2, $3, $4::jsonb, $5",
        "WHERE EXISTS (SELECT 1 FROM workspaces WHERE workspace_id = $2)",
        "RETURNING " + MARKETING_CAMPAIGN_SELECT
      ].join(" "),
      [newMarketingCampaignId(), workspaceId, input.provider, JSON.stringify(input.brief), input.draft]
    );
    const row = result.rows[0];
    return row === undefined ? undefined : marketingCampaignFromRow(row);
  }

  async listMarketingCampaigns(
    workspaceId: string,
    options: MarketingCampaignListOptions
  ): Promise<MarketingCampaignRecord[]> {
    const result = await this.queryable.query<{
      campaign_id: string;
      provider: MarketingProvider;
      brief: unknown;
      draft: string;
      feedback_rating: "helpful" | "needs_changes" | null;
      feedback_note: string | null;
      feedback_updated_at: string | Date | null;
      created_at: string | Date;
    }>(
      "SELECT " + MARKETING_CAMPAIGN_SELECT +
        " FROM marketing_campaigns WHERE workspace_id = $1 ORDER BY created_at DESC, campaign_id DESC LIMIT $2 OFFSET $3",
      [workspaceId, options.limit, options.offset]
    );
    return result.rows.map(marketingCampaignFromRow);
  }

  async getHelpfulMarketingCampaignExamples(
    workspaceId: string,
    campaignIds: string[]
  ): Promise<MarketingCampaignRecord[]> {
    if (campaignIds.length === 0) return [];
    const result = await this.queryable.query<{
      campaign_id: string;
      provider: MarketingProvider;
      brief: unknown;
      draft: string;
      feedback_rating: "helpful" | "needs_changes" | null;
      feedback_note: string | null;
      feedback_updated_at: string | Date | null;
      created_at: string | Date;
    }>(
      "SELECT " + MARKETING_CAMPAIGN_SELECT +
        " FROM marketing_campaigns WHERE workspace_id = $1 AND campaign_id = ANY($2::text[]) AND feedback_rating = 'helpful' ORDER BY array_position($2::text[], campaign_id)",
      [workspaceId, campaignIds]
    );
    return result.rows.map(marketingCampaignFromRow);
  }

  async updateMarketingCampaignFeedback(
    workspaceId: string,
    campaignId: string,
    input: MarketingCampaignFeedbackInput
  ): Promise<MarketingCampaignFeedback | undefined> {
    if (!validMarketingCampaignId(campaignId)) return undefined;
    const result = await this.queryable.query<{
      feedback_rating: "helpful" | "needs_changes";
      feedback_note: string | null;
      feedback_updated_at: string | Date;
    }>(
      [
        "UPDATE marketing_campaigns",
        "SET feedback_rating = $3, feedback_note = $4, feedback_updated_at = CURRENT_TIMESTAMP",
        "WHERE workspace_id = $1 AND campaign_id = $2",
        "RETURNING feedback_rating, feedback_note, feedback_updated_at"
      ].join(" "),
      [workspaceId, campaignId, input.rating, input.note ?? null]
    );
    const row = result.rows[0];
    return row === undefined ? undefined : {
      rating: row.feedback_rating,
      ...(row.feedback_note === null ? {} : { note: row.feedback_note }),
      updatedAt: timestampText(row.feedback_updated_at)
    };
  }

  async removeMarketingCampaign(workspaceId: string, campaignId: string): Promise<boolean> {
    if (!validMarketingCampaignId(campaignId)) return false;
    const result = await this.queryable.query<{ campaign_id: string }>(
      "DELETE FROM marketing_campaigns WHERE workspace_id = $1 AND campaign_id = $2 RETURNING campaign_id",
      [workspaceId, campaignId]
    );
    return result.rows.length === 1;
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
      `INSERT INTO services (workspace_id, public_service_id, title, description, duration_minutes, price_minor, currency)
       SELECT $1, $2, $3, $4, $5, $6, $7
       WHERE EXISTS (SELECT 1 FROM workspaces WHERE workspace_id = $1)
       RETURNING service_id::text AS service_id, title, description, duration_minutes, price_minor, currency, is_active`,
      [workspaceId, publicServiceId(), input.title, input.description, input.durationMinutes, input.priceMinor, input.currency]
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

  async createLedgerEntry(workspaceId: string, input: LedgerEntryInput): Promise<LedgerEntryRecord | undefined> {
    const result = await this.queryable.query<{
      entry_id: string;
      amount_minor: number;
      currency: string;
      kind: "income" | "expense";
      category: string;
      description: string | null;
      business_date: string;
    }>(
      `INSERT INTO ledger_entries (entry_id, workspace_id, amount_minor, currency, kind, category, description, business_date)
       SELECT $1, $2, $3, $4, $5, $6, $7, $8::date
       WHERE EXISTS (SELECT 1 FROM workspaces WHERE workspace_id = $2)
       RETURNING ${LEDGER_ENTRY_SELECT}`,
      [newLedgerEntryId(), workspaceId, input.amountMinor, input.currency, input.kind, input.category,
        input.description ?? null, input.businessDate]
    );
    const row = result.rows[0];
    return row === undefined ? undefined : ledgerEntryFromRow(row);
  }

  async listLedgerEntries(workspaceId: string, options: LedgerEntryListOptions): Promise<LedgerEntryRecord[]> {
    const result = await this.queryable.query<{
      entry_id: string;
      amount_minor: number;
      currency: string;
      kind: "income" | "expense";
      category: string;
      description: string | null;
      business_date: string;
    }>(
      `SELECT ${LEDGER_ENTRY_SELECT}
       FROM ledger_entries
       WHERE workspace_id = $1
         AND ($2::date IS NULL OR business_date >= $2::date)
         AND ($3::date IS NULL OR business_date <= $3::date)
       ORDER BY business_date DESC, created_at DESC, entry_id DESC
       LIMIT $4 OFFSET $5`,
      [workspaceId, options.fromDate ?? null, options.toDate ?? null, options.limit, options.offset]
    );
    return result.rows.map(ledgerEntryFromRow);
  }

  async updateLedgerEntry(
    workspaceId: string,
    entryId: string,
    patch: LedgerEntryPatch
  ): Promise<LedgerEntryRecord | undefined> {
    if (!validLedgerEntryId(entryId)) return undefined;
    const result = await this.queryable.query<{
      entry_id: string;
      amount_minor: number;
      currency: string;
      kind: "income" | "expense";
      category: string;
      description: string | null;
      business_date: string;
    }>(
      `UPDATE ledger_entries
       SET amount_minor = CASE WHEN $3::boolean THEN $4::integer ELSE amount_minor END,
           currency = CASE WHEN $5::boolean THEN $6::text ELSE currency END,
           kind = CASE WHEN $7::boolean THEN $8::text ELSE kind END,
           category = CASE WHEN $9::boolean THEN $10::text ELSE category END,
           description = CASE WHEN $11::boolean THEN $12::text ELSE description END,
           business_date = CASE WHEN $13::boolean THEN $14::date ELSE business_date END,
           updated_at = CURRENT_TIMESTAMP
       WHERE workspace_id = $1 AND entry_id = $2
       RETURNING ${LEDGER_ENTRY_SELECT}`,
      [workspaceId, entryId,
        Object.hasOwn(patch, "amountMinor"), patch.amountMinor ?? null,
        Object.hasOwn(patch, "currency"), patch.currency ?? null,
        Object.hasOwn(patch, "kind"), patch.kind ?? null,
        Object.hasOwn(patch, "category"), patch.category ?? null,
        Object.hasOwn(patch, "description"), patch.description ?? null,
        Object.hasOwn(patch, "businessDate"), patch.businessDate ?? null]
    );
    const row = result.rows[0];
    return row === undefined ? undefined : ledgerEntryFromRow(row);
  }

  async removeLedgerEntry(workspaceId: string, entryId: string): Promise<boolean> {
    if (!validLedgerEntryId(entryId)) return false;
    const result = await this.queryable.query<{ entry_id: string }>(
      "DELETE FROM ledger_entries WHERE workspace_id = $1 AND entry_id = $2 RETURNING entry_id",
      [workspaceId, entryId]
    );
    return result.rows.length === 1;
  }

  async summarizeLedgerEntries(workspaceId: string, period: LedgerPeriod): Promise<LedgerSummaryRecord[]> {
    const result = await this.queryable.query<{
      currency: string;
      kind: "income" | "expense";
      entry_count: string;
      amount_minor: string;
    }>(
      `SELECT currency, kind, COUNT(*)::text AS entry_count, SUM(amount_minor::numeric)::text AS amount_minor
       FROM ledger_entries
       WHERE workspace_id = $1 AND business_date >= $2::date AND business_date <= $3::date
       GROUP BY currency, kind
       ORDER BY currency, kind`,
      [workspaceId, period.fromDate, period.toDate]
    );
    return result.rows.map((row) => ({
      currency: row.currency,
      kind: row.kind,
      entryCount: Number(row.entry_count),
      amountMinor: row.amount_minor
    }));
  }

  async createClient(workspaceId: string, input: ClientInput): Promise<ClientRecord | undefined> {
    const clientId = newClientId();
    const result = await this.queryable.query<{
      client_id: string;
      name: string;
      source: string;
      source_detail: string | null;
      contact_label: string | null;
      contact_value: string | null;
      profile_url: string | null;
      created_at: string;
    }>(
      `INSERT INTO client_records
         (client_id, workspace_id, name, source, source_detail, contact_label, contact_value, profile_url)
       SELECT $1, workspace.workspace_id, $3, $4, $5, $6, $7, $8
       FROM workspaces AS workspace WHERE workspace.workspace_id = $2
       RETURNING client_id, name, source, source_detail, contact_label, contact_value, profile_url,
                 created_at::text AS created_at`,
      [clientId, workspaceId, input.name, input.source, input.sourceDetail ?? null,
        input.contactLabel ?? null, input.contactValue ?? null, input.profileUrl ?? null]
    );
    const row = result.rows[0];
    if (row === undefined) return undefined;
    return {
      clientId: row.client_id,
      name: row.name,
      source: row.source,
      ...(row.source_detail === null ? {} : { sourceDetail: row.source_detail }),
      ...(row.contact_label === null ? {} : { contactLabel: row.contact_label, contactValue: row.contact_value as string }),
      ...(row.profile_url === null ? {} : { profileUrl: row.profile_url }),
      createdAt: row.created_at
    };
  }

  async listClients(workspaceId: string, options: ClientListOptions): Promise<ClientRecord[]> {
    if (!Number.isSafeInteger(options.offset) || options.offset < 0 ||
        !Number.isSafeInteger(options.limit) || options.limit < 1 || options.limit > 100) return [];
    const result = await this.queryable.query<{
      client_id: string;
      name: string;
      source: string;
      source_detail: string | null;
      contact_label: string | null;
      contact_value: string | null;
      profile_url: string | null;
      created_at: string;
    }>(
      `SELECT client_id, name, source, source_detail, contact_label, contact_value, profile_url,
              created_at::text AS created_at
       FROM client_records WHERE workspace_id = $1
       ORDER BY created_at DESC, client_id DESC LIMIT $2 OFFSET $3`,
      [workspaceId, options.limit, options.offset]
    );
    return result.rows.map((row) => ({
      clientId: row.client_id,
      name: row.name,
      source: row.source,
      ...(row.source_detail === null ? {} : { sourceDetail: row.source_detail }),
      ...(row.contact_label === null ? {} : { contactLabel: row.contact_label, contactValue: row.contact_value as string }),
      ...(row.profile_url === null ? {} : { profileUrl: row.profile_url }),
      createdAt: row.created_at
    }));
  }

  async createClientNote(
    workspaceId: string,
    clientId: string,
    input: ClientNoteInput
  ): Promise<ClientNoteRecord | undefined> {
    const result = await this.queryable.query<{
      note_id: string;
      client_id: string;
      body: string;
      created_at: string;
    }>(
      `INSERT INTO client_notes (note_id, workspace_id, client_id, body)
       SELECT $1, client.workspace_id, client.client_id, $4
       FROM client_records AS client
       WHERE client.workspace_id = $2 AND client.client_id = $3
       RETURNING note_id, client_id, body, created_at::text AS created_at`,
      [newClientNoteId(), workspaceId, clientId, input.body]
    );
    const row = result.rows[0];
    return row === undefined ? undefined : {
      noteId: row.note_id,
      clientId: row.client_id,
      body: row.body,
      createdAt: row.created_at
    };
  }

  async listClientNotes(
    workspaceId: string,
    clientId: string,
    options: ClientNoteListOptions
  ): Promise<ClientNoteRecord[] | undefined> {
    if (!Number.isSafeInteger(options.offset) || options.offset < 0 ||
        !Number.isSafeInteger(options.limit) || options.limit < 1 || options.limit > 100) return [];
    const client = await this.queryable.query<{ client_exists: boolean }>(
      "SELECT EXISTS (SELECT 1 FROM client_records WHERE workspace_id = $1 AND client_id = $2) AS client_exists",
      [workspaceId, clientId]
    );
    if (client.rows[0]?.client_exists !== true) return undefined;
    const result = await this.queryable.query<{
      note_id: string;
      client_id: string;
      body: string;
      created_at: string;
    }>(
      `SELECT note_id, client_id, body, created_at::text AS created_at
       FROM client_notes WHERE workspace_id = $1 AND client_id = $2
       ORDER BY created_at DESC, note_id DESC LIMIT $3 OFFSET $4`,
      [workspaceId, clientId, options.limit, options.offset]
    );
    return result.rows.map((row) => ({
      noteId: row.note_id,
      clientId: row.client_id,
      body: row.body,
      createdAt: row.created_at
    }));
  }

  async publicServicesForSlug(publicSlug: string): Promise<PublicService[] | undefined> {
    if (!PUBLIC_SLUG_PATTERN.test(publicSlug)) return undefined;
    const result = await this.queryable.query<{
      public_service_id: string | null;
      title: string | null;
      description: string | null;
      duration_minutes: number | null;
      price_minor: number | null;
      currency: string | null;
    }>(
      `SELECT service.public_service_id, service.title, service.description, service.duration_minutes,
              service.price_minor, service.currency
       FROM workspaces AS workspace
       LEFT JOIN services AS service
         ON service.workspace_id = workspace.workspace_id AND service.is_active = TRUE
       WHERE workspace.public_slug = $1
       ORDER BY service.service_id`,
      [publicSlug]
    );
    if (result.rows.length === 0) return undefined;
    return result.rows.flatMap((row) => row.public_service_id === null || row.title === null || row.description === null ||
        row.duration_minutes === null || row.price_minor === null || row.currency === null
      ? []
      : [{
          publicServiceId: row.public_service_id,
          title: row.title,
          description: row.description,
          durationMinutes: Number(row.duration_minutes),
          priceMinor: Number(row.price_minor),
          currency: row.currency
        }]);
  }

  async getOwnerAttentionSnapshot(workspaceId: string): Promise<OwnerAttentionSummary | undefined> {
    const result = await this.queryable.query<{
      booking_requests_count: number;
      upcoming_appointments_count: number;
      ai_suggestions_count: number;
      follow_up_contacts_count: number;
      generated_at: string | Date;
      appointment_window_ends_at: string | Date;
    }>(
      `SELECT booking_requests_count, upcoming_appointments_count, ai_suggestions_count,
              follow_up_contacts_count, generated_at, appointment_window_ends_at
       FROM owner_attention_snapshots WHERE workspace_id = $1`,
      [workspaceId]
    );
    const row = result.rows[0];
    if (row === undefined) return undefined;
    const counts: Array<[OwnerAttentionCategory, number]> = [
      ["booking_requests", Number(row.booking_requests_count)],
      ["upcoming_appointments", Number(row.upcoming_appointments_count)],
      ["ai_suggestions", Number(row.ai_suggestions_count)],
      ["follow_up_contacts", Number(row.follow_up_contacts_count)]
    ];
    return {
      generatedAt: timestampText(row.generated_at),
      appointmentWindowEndsAt: timestampText(row.appointment_window_ends_at),
      items: counts.filter(([, count]) => count > 0).map(([category, count]) => ({ category, count }))
    };
  }

  async saveOwnerAttentionSnapshot(workspaceId: string, summary: OwnerAttentionSummary): Promise<void> {
    if (!WORKSPACE_ID_PATTERN.test(workspaceId) || !Number.isFinite(Date.parse(summary.generatedAt)) ||
        !Number.isFinite(Date.parse(summary.appointmentWindowEndsAt)) ||
        Date.parse(summary.appointmentWindowEndsAt) <= Date.parse(summary.generatedAt)) {
      throw new Error("Invalid owner attention snapshot");
    }
    const counts: Record<OwnerAttentionCategory, number> = {
      booking_requests: 0,
      upcoming_appointments: 0,
      ai_suggestions: 0,
      follow_up_contacts: 0
    };
    const seen = new Set<OwnerAttentionCategory>();
    for (const item of summary.items) {
      if (!(item.category in counts) || !Number.isSafeInteger(item.count) || item.count < 0 ||
          seen.has(item.category)) throw new Error("Invalid owner attention snapshot");
      seen.add(item.category);
      counts[item.category] = item.count;
    }
    await this.queryable.query(
      `INSERT INTO owner_attention_snapshots (
         workspace_id, booking_requests_count, upcoming_appointments_count, ai_suggestions_count,
         follow_up_contacts_count, generated_at, appointment_window_ends_at
       ) VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7::timestamptz)
       ON CONFLICT (workspace_id) DO UPDATE SET
         booking_requests_count = EXCLUDED.booking_requests_count,
         upcoming_appointments_count = EXCLUDED.upcoming_appointments_count,
         ai_suggestions_count = EXCLUDED.ai_suggestions_count,
         follow_up_contacts_count = EXCLUDED.follow_up_contacts_count,
         generated_at = EXCLUDED.generated_at,
         appointment_window_ends_at = EXCLUDED.appointment_window_ends_at`,
      [workspaceId, counts.booking_requests, counts.upcoming_appointments, counts.ai_suggestions,
        counts.follow_up_contacts, summary.generatedAt, summary.appointmentWindowEndsAt]
    );
  }

  async enqueueWorkspaceEvent(input: WorkspaceEventInput): Promise<boolean> {
    const validAggregate = input.eventType === "booking_request.created"
      ? REQUEST_ID_PATTERN.test(input.aggregateId)
      : APPOINTMENT_ID_PATTERN.test(input.aggregateId);
    if (!WORKSPACE_ID_PATTERN.test(input.workspaceId) || !validAggregate) return false;
    const result = await this.queryable.query(
      `INSERT INTO workspace_event_outbox
         (event_id, workspace_id, event_type, aggregate_type, aggregate_id)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (workspace_id, event_type, aggregate_type, aggregate_id) DO NOTHING
       RETURNING event_id`,
      [`evt-${randomBytes(16).toString("hex")}`, input.workspaceId, input.eventType,
        input.eventType === "booking_request.created" ? "booking_request" : "appointment", input.aggregateId]
    );
    return result.rows.length === 1;
  }

  async claimWorkspaceEvents(
    nowSeconds: number,
    limit: number,
    leaseSeconds: number
  ): Promise<WorkspaceEventRecord[]> {
    if (!Number.isSafeInteger(nowSeconds) || nowSeconds < 0 || !Number.isInteger(limit) || limit < 1 || limit > 100 ||
        !Number.isInteger(leaseSeconds) || leaseSeconds < 10 || leaseSeconds > 300) return [];
    const result = await this.queryable.query<{
      event_id: string;
      workspace_id: string;
      event_type: WorkspaceEventRecord["eventType"];
      aggregate_id: string;
      attempts: number;
    }>(
      `WITH exhausted AS (
         UPDATE workspace_event_outbox
         SET status = 'dead', lease_until = NULL, last_error_code = 'handler_failed'
         WHERE status = 'processing' AND lease_until <= to_timestamp($1) AND attempts >= $4
         RETURNING event_id
       ), candidates AS (
         SELECT event_id FROM workspace_event_outbox
         WHERE ((status = 'pending' AND available_at <= to_timestamp($1))
             OR (status = 'processing' AND lease_until <= to_timestamp($1)))
           AND attempts < $4
         ORDER BY available_at, created_at, event_id
         FOR UPDATE SKIP LOCKED
         LIMIT $2
       )
       UPDATE workspace_event_outbox AS event
       SET status = 'processing', attempts = event.attempts + 1,
           lease_until = to_timestamp($1 + $3), last_error_code = NULL
       FROM candidates
       WHERE event.event_id = candidates.event_id
       RETURNING event.event_id, event.workspace_id, event.event_type, event.aggregate_id, event.attempts`,
      [nowSeconds, limit, leaseSeconds, WORKSPACE_EVENT_ATTEMPT_LIMIT]
    );
    return result.rows.map((row) => ({
      eventId: row.event_id,
      workspaceId: row.workspace_id,
      eventType: row.event_type,
      aggregateId: row.aggregate_id,
      attempts: Number(row.attempts)
    }));
  }

  async processClaimedWorkspaceEvent(
    event: WorkspaceEventRecord,
    leaseSeconds: number,
    clockSeconds: () => number,
    operation: (session: TenantRepositorySession, nowSeconds: number) => Promise<void>
  ): Promise<WorkspaceEventProcessResult> {
    if (this.pool === undefined) throw new Error("Workspace event processing requires a PostgreSQL pool");
    if (!WORKSPACE_ID_PATTERN.test(event.workspaceId) || !WORKSPACE_EVENT_ID_PATTERN.test(event.eventId) ||
        !Number.isInteger(event.attempts) || event.attempts < 1 || event.attempts > WORKSPACE_EVENT_ATTEMPT_LIMIT ||
        !Number.isInteger(leaseSeconds) || leaseSeconds < 10 || leaseSeconds > 300) {
      throw new Error("Invalid claimed workspace event");
    }

    const lockKey = `luna.owner-attention:${event.workspaceId}`;
    let client: SqlClient | undefined;
    let advisoryLockAcquired = false;
    let transactionOpen = false;
    let releaseError: Error | undefined;
    try {
      // Try the session lock before BEGIN so the repeatable-read snapshot starts after any
      // earlier refresh has committed. Release pool connections between failed attempts.
      const lockWaitDeadline = Date.now() + WORKSPACE_EVENT_LOCK_WAIT_MILLISECONDS;
      let lockRetryDelay = 25;
      while (!advisoryLockAcquired) {
        client = await this.pool.connect();
        try {
          const lock = await client.query<{ acquired: boolean }>(
            "SELECT pg_try_advisory_lock(hashtextextended($1, 0::bigint)) AS acquired",
            [lockKey]
          );
          advisoryLockAcquired = lock.rows[0]?.acquired === true;
        } catch (error) {
          client.release(error instanceof Error ? error : new Error("Workspace event lock query failed"));
          client = undefined;
          throw error;
        }
        if (!advisoryLockAcquired) {
          client.release();
          client = undefined;
          if (Date.now() >= lockWaitDeadline) throw new Error("Timed out waiting for workspace event lock");
          await new Promise<void>((resolve) => setTimeout(resolve, lockRetryDelay));
          lockRetryDelay = Math.min(lockRetryDelay * 2, 500);
        }
      }

      if (client === undefined) throw new Error("Workspace event lock connection is unavailable");
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
      transactionOpen = true;

      const claim = await client.query<{ attempts: number | string }>(
        `SELECT attempts FROM workspace_event_outbox
         WHERE workspace_id = $1 AND event_id = $2 AND status = 'processing'
         FOR UPDATE`,
        [event.workspaceId, event.eventId]
      );
      if (Number(claim.rows[0]?.attempts) !== event.attempts) {
        await client.query("ROLLBACK");
        transactionOpen = false;
        return "stale";
      }

      const startedAt = clockSeconds();
      if (!Number.isSafeInteger(startedAt) || startedAt < 0) throw new Error("Invalid workspace event clock");
      const renewed = await client.query(
        `UPDATE workspace_event_outbox
         SET lease_until = to_timestamp($4::double precision + $5::double precision)
         WHERE workspace_id = $1 AND event_id = $2 AND attempts = $3 AND status = 'processing'
         RETURNING event_id`,
        [event.workspaceId, event.eventId, event.attempts, startedAt, leaseSeconds]
      );
      if (renewed.rows.length !== 1) throw new Error("Workspace event claim changed during processing");

      const session = new PostgresTenantRepository(client);
      await operation(session, startedAt);

      const completedAt = clockSeconds();
      if (!Number.isSafeInteger(completedAt) || completedAt < 0) throw new Error("Invalid workspace event clock");
      const completed = await client.query(
        `UPDATE workspace_event_outbox
         SET status = 'completed', lease_until = NULL, completed_at = to_timestamp($4), last_error_code = NULL
         WHERE workspace_id = $1 AND event_id = $2 AND attempts = $3 AND status = 'processing'
         RETURNING event_id`,
        [event.workspaceId, event.eventId, event.attempts, completedAt]
      );
      if (completed.rows.length !== 1) throw new Error("Workspace event claim changed before completion");

      await client.query("COMMIT");
      transactionOpen = false;
      return "completed";
    } catch (error) {
      if (transactionOpen && client !== undefined) {
        try {
          await client.query("ROLLBACK");
        } catch (rollbackError) {
          releaseError = rollbackError instanceof Error ? rollbackError : new Error("Workspace event rollback failed");
        }
      }
      throw error;
    } finally {
      if (advisoryLockAcquired && client !== undefined) {
        try {
          await client.query("SELECT pg_advisory_unlock(hashtextextended($1, 0::bigint))", [lockKey]);
        } catch (unlockError) {
          releaseError = unlockError instanceof Error ? unlockError : new Error("Workspace event lock release failed");
        }
      }
      client?.release(releaseError);
    }
  }

  async completeWorkspaceEvent(
    workspaceId: string,
    eventId: string,
    attempts: number,
    nowSeconds: number
  ): Promise<boolean> {
    if (!WORKSPACE_ID_PATTERN.test(workspaceId) || !WORKSPACE_EVENT_ID_PATTERN.test(eventId) ||
        !Number.isInteger(attempts) || attempts < 1 || attempts > WORKSPACE_EVENT_ATTEMPT_LIMIT ||
        !Number.isSafeInteger(nowSeconds) || nowSeconds < 0) return false;
    const result = await this.queryable.query(
      `UPDATE workspace_event_outbox
       SET status = 'completed', lease_until = NULL, completed_at = to_timestamp($4), last_error_code = NULL
       WHERE workspace_id = $1 AND event_id = $2 AND attempts = $3 AND status = 'processing'
       RETURNING event_id`,
      [workspaceId, eventId, attempts, nowSeconds]
    );
    return result.rows.length === 1;
  }

  async retryWorkspaceEvent(
    workspaceId: string,
    eventId: string,
    attempts: number,
    nowSeconds: number,
    failureCode: WorkspaceEventFailureCode
  ): Promise<WorkspaceEventRetryResult> {
    if (!WORKSPACE_ID_PATTERN.test(workspaceId) || !WORKSPACE_EVENT_ID_PATTERN.test(eventId) ||
        !Number.isInteger(attempts) || attempts < 1 || attempts > WORKSPACE_EVENT_ATTEMPT_LIMIT ||
        !Number.isSafeInteger(nowSeconds) || nowSeconds < 0 || !WORKSPACE_EVENT_FAILURE_CODES.has(failureCode)) {
      return "not_found";
    }
    const result = await this.queryable.query<{ status: "pending" | "dead" }>(
      `UPDATE workspace_event_outbox
       SET status = CASE WHEN attempts >= $4 THEN 'dead' ELSE 'pending' END,
           available_at = CASE WHEN attempts >= $4 THEN available_at
             ELSE to_timestamp($2 + LEAST(3600, 15 * power(2, GREATEST(attempts - 1, 0)))) END,
           lease_until = NULL, last_error_code = $3
       WHERE workspace_id = $1 AND event_id = $5 AND attempts = $6 AND status = 'processing'
       RETURNING status`,
      [workspaceId, nowSeconds, failureCode, WORKSPACE_EVENT_ATTEMPT_LIMIT, eventId, attempts]
    );
    const status = result.rows[0]?.status;
    if (status === undefined) return "not_found";
    return status === "dead" ? "dead" : "retry_scheduled";
  }

  async createBookingRequest(publicSlug: string, input: BookingRequestInput): Promise<boolean> {
    if (!/^ws-[a-f0-9]{32}$/.test(publicSlug) || !REQUEST_ID_PATTERN.test(input.requestId) ||
        !PUBLIC_SERVICE_ID_PATTERN.test(input.publicServiceId) || !TOKEN_HASH_PATTERN.test(input.revocationTokenHash) ||
        (input.followUpConsentVersion !== undefined &&
          (input.followUpConsentVersion !== BOOKING_FOLLOW_UP_CONSENT_NOTICE.version ||
            !Number.isSafeInteger(input.followUpConsentedAtSeconds))) ||
        (input.followUpConsentVersion === undefined && input.followUpConsentedAtSeconds !== undefined)) {
      return false;
    }
    if (this.pool !== undefined) {
      return this.transaction((transaction) => transaction.createBookingRequest(publicSlug, input));
    }
    const result = await this.queryable.query<{ request_id: string; workspace_id: string }>(
      `WITH selected_service AS (
         SELECT workspace.workspace_id, service.service_id
         FROM workspaces AS workspace
         JOIN services AS service ON service.workspace_id = workspace.workspace_id
         WHERE workspace.public_slug = $2 AND service.public_service_id = $3 AND service.is_active = TRUE
         FOR SHARE OF service
       )
       INSERT INTO booking_requests (
         request_id, workspace_id, service_id, preferred_at, preferred_offset_minutes,
         client_name, contact_method, contact_value, consent_version, consented_at, revocation_token_hash,
         follow_up_consent_status, follow_up_consent_version, follow_up_consented_at
       )
       SELECT $1, selected_service.workspace_id, selected_service.service_id, $4::timestamptz, $5,
              $6, $7, $8, $9, to_timestamp($10), $11,
              CASE WHEN $12::text IS NULL THEN 'not_given' ELSE 'active' END, $12, to_timestamp($13)
       FROM selected_service
       RETURNING request_id, workspace_id`,
      [input.requestId, publicSlug, input.publicServiceId, input.preferredAt, input.timezoneOffsetMinutes,
        input.clientName, input.contactMethod, input.contactValue, input.consentVersion,
        input.consentedAtSeconds, input.revocationTokenHash, input.followUpConsentVersion ?? null,
        input.followUpConsentedAtSeconds ?? null]
    );
    const created = result.rows[0];
    if (created === undefined) return false;
    await this.enqueueWorkspaceEvent({
      workspaceId: created.workspace_id,
      eventType: "booking_request.created",
      aggregateId: created.request_id
    });
    return true;
  }

  async listPendingBookingRequests(workspaceId: string): Promise<BookingRequestOwnerRecord[]> {
    const result = await this.queryable.query<{
      request_id: string;
      public_service_id: string;
      service_title: string;
      preferred_at: string;
      preferred_offset_minutes: number;
      client_name: string;
      contact_method: "email" | "phone";
      contact_value: string;
      consent_version: string;
      consented_at: string;
      created_at: string;
      follow_up_consent_status: BookingRequestOwnerRecord["followUpConsentStatus"];
    }>(
      `SELECT request.request_id, service.public_service_id, service.title AS service_title,
              request.preferred_at::text AS preferred_at,
              request.preferred_offset_minutes, request.client_name, request.contact_method,
              request.contact_value, request.consent_version,
              request.consented_at::text AS consented_at, request.created_at::text AS created_at,
              request.follow_up_consent_status
       FROM booking_requests AS request
       JOIN services AS service
         ON service.workspace_id = request.workspace_id AND service.service_id = request.service_id
       WHERE request.workspace_id = $1 AND request.status = 'pending'
       ORDER BY request.created_at DESC, request.request_id`,
      [workspaceId]
    );
    return result.rows.map((row) => ({
      requestId: row.request_id,
      publicServiceId: row.public_service_id,
      serviceTitle: row.service_title,
      preferredAt: new Date(row.preferred_at).toISOString(),
      timezoneOffsetMinutes: Number(row.preferred_offset_minutes),
      clientName: row.client_name,
      contactMethod: row.contact_method,
      contactValue: row.contact_value,
      consentVersion: row.consent_version,
      consentedAt: new Date(row.consented_at).toISOString(),
      createdAt: new Date(row.created_at).toISOString(),
      status: "pending",
      followUpConsentStatus: row.follow_up_consent_status
    }));
  }

  async listFollowUpContacts(workspaceId: string, nowSeconds: number): Promise<FollowUpContactRecord[]> {
    if (!Number.isSafeInteger(nowSeconds)) return [];
    const result = await this.queryable.query<{
      request_id: string;
      appointment_id: string;
      service_id: string;
      client_name: string;
      contact_method: "email" | "phone";
      contact_value: string;
      service_title: string;
      completed_at: string;
      expires_at: string;
    }>(
      `SELECT request.request_id, appointment.appointment_id, request.service_id, request.client_name,
              request.contact_method, request.contact_value, service.title AS service_title,
              appointment.completed_at::text AS completed_at,
              request.follow_up_expires_at::text AS expires_at
       FROM booking_requests AS request
       JOIN appointments AS appointment
         ON appointment.workspace_id = request.workspace_id AND appointment.request_id = request.request_id
       JOIN services AS service
         ON service.workspace_id = request.workspace_id AND service.service_id = request.service_id
       WHERE request.workspace_id = $1 AND request.follow_up_consent_status = 'active'
         AND request.status = 'confirmed' AND request.follow_up_expires_at > to_timestamp($2)
         AND request.client_name IS NOT NULL AND request.contact_method IS NOT NULL
         AND request.contact_value IS NOT NULL AND appointment.status = 'completed'
       ORDER BY request.follow_up_expires_at, request.request_id`,
      [workspaceId, nowSeconds]
    );
    return result.rows.map((row) => ({
      requestId: row.request_id,
      appointmentId: row.appointment_id,
      serviceId: String(row.service_id),
      clientName: row.client_name,
      contactMethod: row.contact_method,
      contactValue: row.contact_value,
      serviceTitle: row.service_title,
      completedAt: new Date(row.completed_at).toISOString(),
      expiresAt: new Date(row.expires_at).toISOString()
    }));
  }

  async removePendingBookingRequest(workspaceId: string, requestId: string): Promise<boolean> {
    if (!REQUEST_ID_PATTERN.test(requestId)) return false;
    const result = await this.queryable.query<{ request_id: string }>(
      `DELETE FROM booking_requests
       WHERE workspace_id = $1 AND request_id = $2 AND status = 'pending'
       RETURNING request_id`,
      [workspaceId, requestId]
    );
    return result.rows.length === 1;
  }

  async createAvailabilityWindow(
    workspaceId: string,
    input: AvailabilityWindowInput
  ): Promise<AvailabilityWindowRecord | undefined> {
    if (!Number.isFinite(Date.parse(input.startsAt)) || !Number.isFinite(Date.parse(input.endsAt)) ||
        Date.parse(input.startsAt) >= Date.parse(input.endsAt)) return undefined;
    const workspace = await this.queryable.query<{ workspace_id: string }>(
      "SELECT workspace_id FROM workspaces WHERE workspace_id = $1 FOR UPDATE",
      [workspaceId]
    );
    if (workspace.rows.length === 0) return undefined;
    const result = await this.queryable.query<{
      window_id: string;
      starts_at: string;
      ends_at: string;
    }>(
      `INSERT INTO availability_windows (window_id, workspace_id, starts_at, ends_at)
       SELECT $1, workspace_id, $2::timestamptz, $3::timestamptz
       FROM workspaces WHERE workspace_id = $4
       RETURNING window_id, starts_at::text AS starts_at, ends_at::text AS ends_at`,
      [availabilityWindowId(), input.startsAt, input.endsAt, workspaceId]
    );
    const row = result.rows[0];
    return row === undefined ? undefined : {
      windowId: row.window_id,
      startsAt: new Date(row.starts_at).toISOString(),
      endsAt: new Date(row.ends_at).toISOString()
    };
  }

  async listAvailabilityWindows(workspaceId: string): Promise<AvailabilityWindowRecord[]> {
    const result = await this.queryable.query<{
      window_id: string;
      starts_at: string;
      ends_at: string;
    }>(
      `SELECT window_id, starts_at::text AS starts_at, ends_at::text AS ends_at
       FROM availability_windows WHERE workspace_id = $1 ORDER BY starts_at, window_id`,
      [workspaceId]
    );
    return result.rows.map((row) => ({
      windowId: row.window_id,
      startsAt: new Date(row.starts_at).toISOString(),
      endsAt: new Date(row.ends_at).toISOString()
    }));
  }

  async removeAvailabilityWindow(workspaceId: string, windowId: string): Promise<boolean> {
    if (!AVAILABILITY_WINDOW_ID_PATTERN.test(windowId)) return false;
    const workspace = await this.queryable.query<{ workspace_id: string }>(
      "SELECT workspace_id FROM workspaces WHERE workspace_id = $1 FOR UPDATE",
      [workspaceId]
    );
    if (workspace.rows.length === 0) return false;
    const result = await this.queryable.query<{ window_id: string }>(
      `DELETE FROM availability_windows WHERE workspace_id = $1 AND window_id = $2 RETURNING window_id`,
      [workspaceId, windowId]
    );
    return result.rows.length === 1;
  }

  async listAppointments(workspaceId: string): Promise<AppointmentCalendarRecord[]> {
    const result = await this.queryable.query<{
      appointment_id: string;
      service_title: string;
      client_name: string | null;
      start_at: string;
      end_at: string;
      utc_offset_minutes: number;
      status: "confirmed" | "cancelled" | "completed";
    }>(
      `SELECT appointment.appointment_id, service.title AS service_title,
              CASE WHEN appointment.status = 'completed'
                     AND (request.follow_up_consent_status <> 'active'
                       OR request.follow_up_expires_at <= CURRENT_TIMESTAMP)
                   THEN NULL ELSE request.client_name END AS client_name,
              appointment.start_at::text AS start_at, appointment.end_at::text AS end_at,
              appointment.utc_offset_minutes, appointment.status
       FROM appointments AS appointment
       LEFT JOIN booking_requests AS request
         ON request.workspace_id = appointment.workspace_id AND request.request_id = appointment.request_id
       JOIN services AS service
         ON service.workspace_id = appointment.workspace_id AND service.service_id = appointment.service_id
       WHERE appointment.workspace_id = $1
       ORDER BY appointment.start_at, appointment.appointment_id`,
      [workspaceId]
    );
    return result.rows.map((row) => ({
      appointmentId: row.appointment_id,
      serviceTitle: row.service_title,
      ...(row.client_name === null ? {} : { clientName: row.client_name }),
      startAt: new Date(row.start_at).toISOString(),
      endAt: new Date(row.end_at).toISOString(),
      utcOffsetMinutes: Number(row.utc_offset_minutes),
      status: row.status
    }));
  }

  async summarizeAppointments(
    workspaceId: string,
    period: AppointmentCalendarPeriod
  ): Promise<AppointmentDailySummaryRecord[]> {
    const result = await this.queryable.query<{
      local_date: string;
      confirmed_count: number;
      completed_count: number;
      cancelled_count: number;
    }>(
      `SELECT local_date::text AS local_date,
              COUNT(*) FILTER (WHERE status = 'confirmed')::int AS confirmed_count,
              COUNT(*) FILTER (WHERE status = 'completed')::int AS completed_count,
              COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled_count
       FROM (
         SELECT ((start_at AT TIME ZONE 'UTC') + (utc_offset_minutes * INTERVAL '1 minute'))::date AS local_date,
                status
         FROM appointments
         WHERE workspace_id = $1
       ) AS scoped_appointments
       WHERE local_date BETWEEN $2::date AND $3::date
       GROUP BY local_date
       ORDER BY local_date`,
      [workspaceId, period.fromDate, period.toDate]
    );
    return result.rows.map((row) => ({
      localDate: row.local_date,
      confirmedCount: Number(row.confirmed_count),
      completedCount: Number(row.completed_count),
      cancelledCount: Number(row.cancelled_count)
    }));
  }

  async listConfirmedAppointmentIntervals(workspaceId: string): Promise<ConfirmedAppointmentInterval[]> {
    const result = await this.queryable.query<{
      start_at: string;
      end_at: string;
    }>(
      `SELECT start_at::text AS start_at, end_at::text AS end_at
       FROM appointments
       WHERE workspace_id = $1 AND status = 'confirmed'
       ORDER BY start_at, appointment_id`,
      [workspaceId]
    );
    return result.rows.map((row) => ({
      startAt: new Date(row.start_at).toISOString(),
      endAt: new Date(row.end_at).toISOString()
    }));
  }

  async confirmBookingRequest(
    workspaceId: string,
    requestId: string,
    input: AppointmentStartInput
  ): Promise<AppointmentConfirmationResult> {
    if (!REQUEST_ID_PATTERN.test(requestId) || !Number.isFinite(Date.parse(input.startAt)) ||
        !Number.isInteger(input.utcOffsetMinutes) || input.utcOffsetMinutes < -1439 || input.utcOffsetMinutes > 1439) {
      return { status: "not_found" };
    }
    return this.transaction(async (transaction) => {
      if (!(transaction instanceof PostgresTenantRepository)) throw new Error("Invalid PostgreSQL transaction session");
      return transaction.confirmBookingRequestInTransaction(workspaceId, requestId, input);
    });
  }

  private async confirmBookingRequestInTransaction(
    workspaceId: string,
    requestId: string,
    input: AppointmentStartInput
  ): Promise<AppointmentConfirmationResult> {
    const workspace = await this.queryable.query<{ workspace_id: string }>(
      "SELECT workspace_id FROM workspaces WHERE workspace_id = $1 FOR UPDATE",
      [workspaceId]
    );
    if (workspace.rows.length === 0) return { status: "not_found" };

    const selected = await this.queryable.query<{
      request_id: string;
      duration_minutes: number;
      service_title: string;
      is_active: boolean;
      client_name: string;
    }>(
      `SELECT request.request_id, service.duration_minutes, service.title AS service_title,
              service.is_active, request.client_name
       FROM booking_requests AS request
       JOIN services AS service
         ON service.workspace_id = request.workspace_id AND service.service_id = request.service_id
       WHERE request.workspace_id = $1 AND request.request_id = $2 AND request.status = 'pending'
       FOR UPDATE OF request, service`,
      [workspaceId, requestId]
    );
    const request = selected.rows[0];
    if (request === undefined) return { status: "not_found" };
    if (!request.is_active) return { status: "unavailable" };

    const available = await this.queryable.query<{ present: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM availability_windows
         WHERE workspace_id = $1 AND starts_at <= $2::timestamptz
           AND ends_at >= $2::timestamptz + ($3::integer * INTERVAL '1 minute')
       ) AS present`,
      [workspaceId, input.startAt, Number(request.duration_minutes)]
    );
    if (firstValue(available, "present") !== true) return { status: "unavailable" };

    const overlap = await this.queryable.query<{ present: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM appointments
         WHERE workspace_id = $1 AND status = 'confirmed'
           AND start_at < $2::timestamptz + ($3::integer * INTERVAL '1 minute')
           AND end_at > $2::timestamptz
       ) AS present`,
      [workspaceId, input.startAt, Number(request.duration_minutes)]
    );
    if (firstValue(overlap, "present") === true) return { status: "unavailable" };

    const inserted = await this.queryable.query<{ appointment_id: string; end_at: string }>(
      `INSERT INTO appointments (
         appointment_id, workspace_id, request_id, service_id, start_at, end_at, utc_offset_minutes
       )
       SELECT $1, request.workspace_id, request.request_id, request.service_id, $3::timestamptz,
              $3::timestamptz + (service.duration_minutes * INTERVAL '1 minute'), $4
       FROM booking_requests AS request
       JOIN services AS service
         ON service.workspace_id = request.workspace_id AND service.service_id = request.service_id
       WHERE request.workspace_id = $2 AND request.request_id = $5 AND request.status = 'pending'
         AND service.is_active = TRUE
       RETURNING appointment_id, end_at::text AS end_at`,
      [appointmentId(), workspaceId, input.startAt, input.utcOffsetMinutes, requestId]
    );
    const appointment = inserted.rows[0];
    if (appointment === undefined) return { status: "not_found" };

    const changed = await this.queryable.query<{ request_id: string }>(
      `UPDATE booking_requests SET status = 'confirmed'
       WHERE workspace_id = $1 AND request_id = $2 AND status = 'pending'
       RETURNING request_id`,
      [workspaceId, requestId]
    );
    if (changed.rows.length !== 1) throw new Error("Booking request state changed during confirmation");
    await this.enqueueWorkspaceEvent({
      workspaceId,
      eventType: "appointment.confirmed",
      aggregateId: appointment.appointment_id
    });

    return {
      status: "confirmed",
      appointment: {
        appointmentId: appointment.appointment_id,
        serviceTitle: request.service_title,
        clientName: request.client_name,
        startAt: new Date(input.startAt).toISOString(),
        endAt: new Date(appointment.end_at).toISOString(),
        utcOffsetMinutes: input.utcOffsetMinutes,
        status: "confirmed"
      }
    };
  }

  async cancelAppointment(workspaceId: string, appointmentIdValue: string, cancelledAt: string): Promise<boolean> {
    if (!APPOINTMENT_ID_PATTERN.test(appointmentIdValue) || !Number.isFinite(Date.parse(cancelledAt))) return false;
    return this.transaction(async (transaction) => {
      if (!(transaction instanceof PostgresTenantRepository)) throw new Error("Invalid PostgreSQL transaction session");
      const workspace = await transaction.queryable.query<{ workspace_id: string }>(
        "SELECT workspace_id FROM workspaces WHERE workspace_id = $1 FOR UPDATE",
        [workspaceId]
      );
      if (workspace.rows.length === 0) return false;
      const result = await transaction.queryable.query<{ appointment_id: string }>(
        `UPDATE appointments SET status = 'cancelled', cancelled_at = $3::timestamptz
         WHERE workspace_id = $1 AND appointment_id = $2 AND status = 'confirmed'
         RETURNING appointment_id`,
        [workspaceId, appointmentIdValue, cancelledAt]
      );
      if (result.rows.length === 0) return false;
      await transaction.enqueueWorkspaceEvent({
        workspaceId,
        eventType: "appointment.cancelled",
        aggregateId: appointmentIdValue
      });
      await transaction.queryable.query(
        `UPDATE booking_requests AS request
         SET client_name = NULL, contact_method = NULL, contact_value = NULL,
             follow_up_consent_status = CASE WHEN follow_up_consent_status = 'active' THEN 'revoked'
               ELSE follow_up_consent_status END,
             follow_up_revoked_at = CASE WHEN follow_up_consent_status = 'active' THEN $3::timestamptz
               ELSE follow_up_revoked_at END,
             follow_up_expires_at = NULL
         WHERE request.workspace_id = $1 AND request.request_id = (
           SELECT appointment.request_id FROM appointments AS appointment
           WHERE appointment.workspace_id = $1 AND appointment.appointment_id = $2
         )`,
        [workspaceId, appointmentIdValue, cancelledAt]
      );
      return result.rows.length === 1;
    });
  }

  async completeAppointment(
    workspaceId: string,
    appointmentIdValue: string,
    completedAt: string
  ): Promise<AppointmentCompletionResult> {
    if (!APPOINTMENT_ID_PATTERN.test(appointmentIdValue) || !Number.isFinite(Date.parse(completedAt))) {
      return { status: "not_found" };
    }
    return this.transaction(async (transaction) => {
      if (!(transaction instanceof PostgresTenantRepository)) throw new Error("Invalid PostgreSQL transaction session");
      const workspace = await transaction.queryable.query<{ workspace_id: string }>(
        "SELECT workspace_id FROM workspaces WHERE workspace_id = $1 FOR UPDATE",
        [workspaceId]
      );
      if (workspace.rows.length === 0) return { status: "not_found" };
      const selected = await transaction.queryable.query<{ end_at: string; request_id: string }>(
        `SELECT appointment.end_at::text AS end_at, appointment.request_id
         FROM appointments AS appointment
         WHERE appointment.workspace_id = $1 AND appointment.appointment_id = $2
           AND appointment.status = 'confirmed'
         FOR UPDATE`,
        [workspaceId, appointmentIdValue]
      );
      const appointment = selected.rows[0];
      if (appointment === undefined) return { status: "not_found" };
      const completedAtIso = new Date(completedAt).toISOString();
      if (Date.parse(appointment.end_at) > Date.parse(completedAtIso)) return { status: "not_ended" };
      const updated = await transaction.queryable.query<{
        appointment_id: string;
        service_title: string;
        client_name: string | null;
        start_at: string;
        end_at: string;
        utc_offset_minutes: number;
        status: "completed";
      }>(
        `UPDATE appointments AS appointment
         SET status = 'completed', completed_at = $3::timestamptz
         FROM services AS service, booking_requests AS request
         WHERE appointment.workspace_id = $1 AND appointment.appointment_id = $2
           AND appointment.status = 'confirmed'
           AND service.workspace_id = appointment.workspace_id AND service.service_id = appointment.service_id
           AND request.workspace_id = appointment.workspace_id AND request.request_id = appointment.request_id
         RETURNING appointment.appointment_id, service.title AS service_title, request.client_name,
                   appointment.start_at::text AS start_at, appointment.end_at::text AS end_at,
                   appointment.utc_offset_minutes, appointment.status`,
        [workspaceId, appointmentIdValue, completedAtIso]
      );
      const record = updated.rows[0];
      if (record === undefined) return { status: "not_found" };
      await transaction.queryable.query(
        `UPDATE booking_requests AS request
         SET follow_up_consent_status = CASE WHEN ((appointment.end_at AT TIME ZONE 'UTC') + INTERVAL '12 months') AT TIME ZONE 'UTC' <= $3::timestamptz
               THEN 'expired' ELSE 'active' END,
             follow_up_expires_at = ((appointment.end_at AT TIME ZONE 'UTC') + INTERVAL '12 months') AT TIME ZONE 'UTC',
             client_name = CASE WHEN ((appointment.end_at AT TIME ZONE 'UTC') + INTERVAL '12 months') AT TIME ZONE 'UTC' <= $3::timestamptz
               THEN NULL ELSE request.client_name END,
             contact_method = CASE WHEN ((appointment.end_at AT TIME ZONE 'UTC') + INTERVAL '12 months') AT TIME ZONE 'UTC' <= $3::timestamptz
               THEN NULL ELSE request.contact_method END,
             contact_value = CASE WHEN ((appointment.end_at AT TIME ZONE 'UTC') + INTERVAL '12 months') AT TIME ZONE 'UTC' <= $3::timestamptz
               THEN NULL ELSE request.contact_value END
         FROM appointments AS appointment
         WHERE request.workspace_id = $1 AND request.request_id = $2
           AND request.follow_up_consent_status = 'active'
           AND request.client_name IS NOT NULL AND request.contact_value IS NOT NULL
           AND appointment.workspace_id = request.workspace_id AND appointment.request_id = request.request_id
           AND appointment.status = 'completed'`,
        [workspaceId, appointment.request_id, completedAtIso]
      );
      const retained = await transaction.queryable.query<{ follow_up_consent_status: string }>(
        `SELECT follow_up_consent_status FROM booking_requests
         WHERE workspace_id = $1 AND request_id = $2`,
        [workspaceId, appointment.request_id]
      );
      if (retained.rows[0]?.follow_up_consent_status !== "active") {
        await transaction.queryable.query(
          `UPDATE booking_requests SET client_name = NULL, contact_method = NULL,
                 contact_value = NULL
           WHERE workspace_id = $1 AND request_id = $2`,
          [workspaceId, appointment.request_id]
        );
        record.client_name = null;
      }
      await transaction.enqueueWorkspaceEvent({
        workspaceId,
        eventType: "appointment.completed",
        aggregateId: record.appointment_id
      });
      return {
        status: "completed",
        appointment: {
          appointmentId: record.appointment_id,
          serviceTitle: record.service_title,
          ...(record.client_name === null ? {} : { clientName: record.client_name }),
          startAt: new Date(record.start_at).toISOString(),
          endAt: new Date(record.end_at).toISOString(),
          utcOffsetMinutes: Number(record.utc_offset_minutes),
          status: record.status
        }
      };
    });
  }

  async revokeBookingFollowUpConsent(tokenHash: string, revokedAtSeconds: number): Promise<boolean> {
    if (!TOKEN_HASH_PATTERN.test(tokenHash) || !Number.isSafeInteger(revokedAtSeconds)) return false;
    const tokenOwner = await this.queryable.query<{ workspace_id: string }>(
      `SELECT workspace_id FROM booking_requests
       WHERE revocation_token_hash = $1 AND status IN ('pending', 'confirmed')`,
      [tokenHash]
    );
    const workspaceId = tokenOwner.rows[0]?.workspace_id;
    if (workspaceId === undefined) return false;
    const workspace = await this.queryable.query<{ workspace_id: string }>(
      "SELECT workspace_id FROM workspaces WHERE workspace_id = $1 FOR UPDATE",
      [workspaceId]
    );
    if (workspace.rows.length === 0) return false;
    const result = await this.queryable.query<{ request_id: string }>(
      `UPDATE booking_requests AS request
       SET follow_up_consent_status = 'revoked', follow_up_revoked_at = to_timestamp($2),
           follow_up_expires_at = NULL,
           client_name = CASE WHEN EXISTS (
             SELECT 1 FROM appointments AS appointment
             WHERE appointment.workspace_id = request.workspace_id
               AND appointment.request_id = request.request_id AND appointment.status = 'completed'
           ) THEN NULL ELSE request.client_name END,
           contact_method = CASE WHEN EXISTS (
             SELECT 1 FROM appointments AS appointment
             WHERE appointment.workspace_id = request.workspace_id
               AND appointment.request_id = request.request_id AND appointment.status = 'completed'
           ) THEN NULL ELSE request.contact_method END,
           contact_value = CASE WHEN EXISTS (
             SELECT 1 FROM appointments AS appointment
             WHERE appointment.workspace_id = request.workspace_id
               AND appointment.request_id = request.request_id AND appointment.status = 'completed'
           ) THEN NULL ELSE request.contact_value END
       WHERE request.workspace_id = $1 AND request.revocation_token_hash = $3
         AND request.follow_up_consent_status = 'active' AND request.status IN ('pending', 'confirmed')
       RETURNING request.request_id`,
      [workspaceId, revokedAtSeconds, tokenHash]
    );
    return result.rows.length === 1;
  }

  async expireFollowUpContactData(nowSeconds: number): Promise<number> {
    if (!Number.isSafeInteger(nowSeconds)) return 0;
    const result = await this.queryable.query<{ request_id: string }>(
      `UPDATE booking_requests
       SET follow_up_consent_status = 'expired', client_name = NULL,
           contact_method = NULL, contact_value = NULL
       WHERE follow_up_consent_status = 'active' AND follow_up_expires_at <= to_timestamp($1)
       RETURNING request_id`,
      [nowSeconds]
    );
    return result.rows.length;
  }

  async revokeBookingRequest(tokenHash: string, revokedAtSeconds: number): Promise<boolean> {
    if (!TOKEN_HASH_PATTERN.test(tokenHash) || !Number.isSafeInteger(revokedAtSeconds)) return false;
    const tokenOwner = await this.queryable.query<{ workspace_id: string }>(
      `SELECT workspace_id FROM booking_requests
       WHERE revocation_token_hash = $1 AND status IN ('pending', 'confirmed')`,
      [tokenHash]
    );
    const workspaceId = tokenOwner.rows[0]?.workspace_id;
    if (workspaceId === undefined) return false;
    const workspace = await this.queryable.query<{ workspace_id: string }>(
      "SELECT workspace_id FROM workspaces WHERE workspace_id = $1 FOR UPDATE",
      [workspaceId]
    );
    if (workspace.rows.length === 0) return false;
    const result = await this.queryable.query<{ request_id: string }>(
      `UPDATE booking_requests
       SET service_id = NULL, preferred_at = NULL, preferred_offset_minutes = NULL,
           client_name = NULL, contact_method = NULL, contact_value = NULL,
           revocation_token_hash = NULL, status = 'revoked', revoked_at = to_timestamp($3),
           follow_up_consent_status = CASE WHEN follow_up_consent_status = 'active' THEN 'revoked'
             ELSE follow_up_consent_status END,
           follow_up_revoked_at = CASE WHEN follow_up_consent_status = 'active' THEN to_timestamp($3)
             ELSE follow_up_revoked_at END,
           follow_up_expires_at = NULL
       WHERE workspace_id = $2 AND revocation_token_hash = $1 AND status IN ('pending', 'confirmed')
       RETURNING request_id`,
      [tokenHash, workspaceId, revokedAtSeconds]
    );
    return result.rows.length === 1;
  }

  async bindOwner(telegramUserId: string, workspaceId: string): Promise<boolean> {
    if (!TELEGRAM_ID_PATTERN.test(telegramUserId) || !WORKSPACE_ID_PATTERN.test(workspaceId)) return false;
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

  async applyBusinessConnectionUpdate(
    connectionId: string,
    telegramUserId: string,
    enabled: boolean,
    updateId: number,
    receivedAtSeconds: number
  ): Promise<{ workspaceId: string; applied: boolean } | undefined> {
    if (!isValidTelegramBusinessConnectionId(connectionId) || !TELEGRAM_ID_PATTERN.test(telegramUserId) ||
        !Number.isSafeInteger(updateId) || updateId < 0 || !Number.isSafeInteger(receivedAtSeconds)) return undefined;
    const applied = await this.queryable.query<{ workspace_id: string }>(
      `INSERT INTO business_connections
         (connection_id, telegram_user_id, workspace_id, is_enabled, updated_at, last_update_id)
       SELECT $1, owner.telegram_user_id, owner.workspace_id, $3, to_timestamp($5), $4
       FROM telegram_owner_bindings AS owner
       WHERE owner.telegram_user_id = $2
       ON CONFLICT (connection_id) DO UPDATE
         SET is_enabled = EXCLUDED.is_enabled,
             updated_at = EXCLUDED.updated_at,
             last_update_id = EXCLUDED.last_update_id
         WHERE business_connections.telegram_user_id = EXCLUDED.telegram_user_id
           AND business_connections.workspace_id = EXCLUDED.workspace_id
           AND (business_connections.last_update_id IS NULL
             OR EXCLUDED.last_update_id > business_connections.last_update_id
             OR business_connections.updated_at <= EXCLUDED.updated_at - INTERVAL '7 days')
       RETURNING workspace_id`,
      [connectionId, telegramUserId, enabled, updateId, receivedAtSeconds]
    );
    const workspaceId = firstValue(applied, "workspace_id") as string | undefined;
    if (workspaceId !== undefined) {
      if (!enabled) await this.removeBusinessConnectionAiConsent(workspaceId, connectionId);
      return { workspaceId, applied: true };
    }

    const current = await this.queryable.query<{ workspace_id: string }>(
      `SELECT connection.workspace_id
       FROM business_connections AS connection
       JOIN telegram_owner_bindings AS owner
         ON owner.telegram_user_id = connection.telegram_user_id
        AND owner.workspace_id = connection.workspace_id
       WHERE connection.connection_id = $1 AND connection.telegram_user_id = $2`,
      [connectionId, telegramUserId]
    );
    const currentWorkspaceId = firstValue(current, "workspace_id") as string | undefined;
    return currentWorkspaceId === undefined ? undefined : { workspaceId: currentWorkspaceId, applied: false };
  }

  private async removeBusinessConnectionAiConsent(workspaceId: string, connectionId: string): Promise<void> {
    await this.queryable.query(
      "DELETE FROM business_chat_ai_consents WHERE workspace_id = $1 AND connection_id = $2",
      [workspaceId, connectionId]
    );
    await this.queryable.query(
      "DELETE FROM business_chat_ai_consent_commands WHERE workspace_id = $1 AND connection_id = $2",
      [workspaceId, connectionId]
    );
  }

  async tenantForEnabledConnection(connectionId: string): Promise<string | undefined> {
    const result = await this.queryable.query<{ workspace_id: string }>(
      "SELECT workspace_id FROM business_connections WHERE connection_id = $1 AND is_enabled = TRUE",
      [connectionId]
    );
    return firstValue(result, "workspace_id") as string | undefined;
  }

  async ownerForEnabledConnection(connectionId: string): Promise<string | undefined> {
    const result = await this.queryable.query<{ telegram_user_id: string }>(
      "SELECT telegram_user_id FROM business_connections WHERE connection_id = $1 AND is_enabled = TRUE",
      [connectionId]
    );
    return firstValue(result, "telegram_user_id") as string | undefined;
  }

  async hasEnabledConnectionForWorkspace(workspaceId: string): Promise<boolean> {
    const result = await this.queryable.query<{ enabled: boolean }>(
      "SELECT EXISTS (SELECT 1 FROM business_connections WHERE workspace_id = $1 AND is_enabled = TRUE) AS enabled",
      [workspaceId]
    );
    return firstValue(result, "enabled") === true;
  }

  async latestBusinessConnectionForWorkspace(workspaceId: string): Promise<{
    connectionId: string;
    telegramUserId: string;
    enabled: boolean;
  } | undefined> {
    const result = await this.queryable.query<{
      connection_id: string;
      telegram_user_id: string;
      is_enabled: boolean;
    }>(
      `SELECT connection_id, telegram_user_id, is_enabled
       FROM business_connections
       WHERE workspace_id = $1
       ORDER BY updated_at DESC, connection_id DESC
       LIMIT 1`,
      [workspaceId]
    );
    const row = result.rows[0];
    return row === undefined ? undefined : {
      connectionId: row.connection_id,
      telegramUserId: row.telegram_user_id,
      enabled: row.is_enabled
    };
  }

  async claimBusinessChatAiConsentCommand(
    workspaceId: string,
    connectionId: string,
    chatHash: string,
    messageId: number,
    nowSeconds: number
  ): Promise<boolean> {
    if (!isValidTelegramBusinessConnectionId(connectionId) || !/^[a-f0-9]{64}$/.test(chatHash) ||
        !Number.isSafeInteger(messageId) || messageId < 1 || !Number.isSafeInteger(nowSeconds) || nowSeconds < 0) {
      return false;
    }
    const result = await this.queryable.query<{ last_message_id: string }>(
      `INSERT INTO business_chat_ai_consent_commands
         (workspace_id, connection_id, chat_hash, last_message_id, expires_at)
       SELECT $1, $2, $3, $4, to_timestamp($5 + 172800)
       FROM business_connections
       WHERE workspace_id = $1 AND connection_id = $2 AND is_enabled = TRUE
       ON CONFLICT (workspace_id, connection_id, chat_hash) DO UPDATE
         SET last_message_id = EXCLUDED.last_message_id, expires_at = EXCLUDED.expires_at
         WHERE business_chat_ai_consent_commands.expires_at <= to_timestamp($5)
            OR business_chat_ai_consent_commands.last_message_id < EXCLUDED.last_message_id
       RETURNING last_message_id`,
      [workspaceId, connectionId, chatHash, messageId, nowSeconds]
    );
    return result.rows.length === 1;
  }

  async grantBusinessChatAiConsent(workspaceId: string, record: BusinessChatAiConsentRecord): Promise<void> {
    if (!isValidTelegramBusinessConnectionId(record.connectionId) || !/^[a-f0-9]{64}$/.test(record.chatHash) ||
        !["openai", "xai"].includes(record.provider) || record.clientLabel.length > 100 ||
        !Number.isSafeInteger(record.grantedMessageId) || record.grantedMessageId < 1 ||
        !Number.isFinite(Date.parse(record.grantedAt)) || !Number.isFinite(Date.parse(record.expiresAt)) ||
        Date.parse(record.expiresAt) <= Date.parse(record.grantedAt)) return;
    await this.queryable.query(
      `INSERT INTO business_chat_ai_consents
         (workspace_id, connection_id, chat_hash, client_label, provider, consent_version, granted_at, expires_at,
          granted_message_id)
       SELECT $1, $2, $3, $4, $5, $9, to_timestamp($6), to_timestamp($7), $8
       FROM business_connections
       WHERE workspace_id = $1 AND connection_id = $2 AND is_enabled = TRUE
       ON CONFLICT (workspace_id, connection_id, chat_hash) DO UPDATE
         SET client_label = EXCLUDED.client_label, provider = EXCLUDED.provider,
             consent_version = EXCLUDED.consent_version, granted_at = EXCLUDED.granted_at,
             expires_at = EXCLUDED.expires_at, granted_message_id = EXCLUDED.granted_message_id
       WHERE business_chat_ai_consents.granted_message_id IS NULL
          OR business_chat_ai_consents.granted_message_id < EXCLUDED.granted_message_id`,
      [workspaceId, record.connectionId, record.chatHash, record.clientLabel, record.provider,
        Math.floor(Date.parse(record.grantedAt) / 1_000), Math.floor(Date.parse(record.expiresAt) / 1_000),
        record.grantedMessageId, BUSINESS_CHAT_AI_CONSENT_VERSION]
    );
  }

  async activeBusinessChatAiConsent(
    workspaceId: string,
    connectionId: string,
    chatHash: string,
    nowSeconds: number
  ): Promise<BusinessChatAiConsentRecord | undefined> {
    if (!isValidTelegramBusinessConnectionId(connectionId) || !/^[a-f0-9]{64}$/.test(chatHash) ||
        !Number.isSafeInteger(nowSeconds)) return undefined;
    const result = await this.queryable.query<{
      connection_id: string;
      chat_hash: string;
      client_label: string;
      provider: "openai" | "xai";
      granted_at: string;
      granted_message_id: string | number | null;
      expires_at: string;
    }>(
      `SELECT connection_id, chat_hash, client_label, provider, granted_message_id,
              granted_at::text AS granted_at, expires_at::text AS expires_at
       FROM business_chat_ai_consents
       WHERE workspace_id = $1 AND connection_id = $2 AND chat_hash = $3
         AND consent_version = $5 AND granted_message_id IS NOT NULL
         AND expires_at > to_timestamp($4)`,
      [workspaceId, connectionId, chatHash, nowSeconds, BUSINESS_CHAT_AI_CONSENT_VERSION]
    );
    const row = result.rows[0];
    return row === undefined ? undefined : {
      connectionId: row.connection_id,
      chatHash: row.chat_hash,
      clientLabel: row.client_label,
      provider: row.provider,
      grantedAt: new Date(row.granted_at).toISOString(),
      grantedMessageId: Number(row.granted_message_id),
      expiresAt: new Date(row.expires_at).toISOString()
    };
  }

  async revokeBusinessChatAiConsent(workspaceId: string, connectionId: string, chatHash: string): Promise<boolean> {
    if (!isValidTelegramBusinessConnectionId(connectionId) || !/^[a-f0-9]{64}$/.test(chatHash)) return false;
    const result = await this.queryable.query(
      `DELETE FROM business_chat_ai_consents
       WHERE workspace_id = $1 AND connection_id = $2 AND chat_hash = $3
       RETURNING chat_hash`,
      [workspaceId, connectionId, chatHash]
    );
    return result.rows.length === 1;
  }

  async createPendingBusinessChatAiSuggestion(
    workspaceId: string,
    input: BusinessChatAiSuggestionInput
  ): Promise<string | undefined> {
    if (!isValidTelegramBusinessConnectionId(input.connectionId) || !/^[a-f0-9]{64}$/.test(input.chatHash) ||
        !/^[a-f0-9]{64}$/.test(input.sourceFingerprint) ||
        !["openai", "xai"].includes(input.provider) || !Number.isSafeInteger(input.sourceMessageId) ||
        input.sourceMessageId < 1 ||
        !Number.isSafeInteger(input.createdAtSeconds)) return undefined;
    const result = await this.queryable.query<{ suggestion_id: string | number }>(
      `INSERT INTO business_chat_ai_suggestions
         (workspace_id, connection_id, chat_hash, source_fingerprint, source_state,
          client_label, provider, source_message_id, status, service_request, agreed_price, booking_status,
          created_at, expires_at)
       SELECT $1, consent.connection_id, consent.chat_hash, $8, 'current',
              consent.client_label, consent.provider, $5, 'pending', NULL, NULL, NULL,
              to_timestamp($6), consent.expires_at
       FROM business_chat_ai_consents AS consent
       JOIN business_connections AS connection
         ON connection.workspace_id = consent.workspace_id AND connection.connection_id = consent.connection_id
       WHERE consent.workspace_id = $1 AND consent.connection_id = $2 AND consent.chat_hash = $3
         AND consent.provider = $4 AND consent.expires_at > to_timestamp($6)
         AND consent.consent_version = $7
         AND consent.granted_message_id IS NOT NULL AND consent.granted_message_id < $5
         AND connection.is_enabled = TRUE
       ON CONFLICT (workspace_id, connection_id, chat_hash, source_message_id) DO NOTHING
       RETURNING suggestion_id`,
      [workspaceId, input.connectionId, input.chatHash, input.provider, input.sourceMessageId, input.createdAtSeconds,
        BUSINESS_CHAT_AI_CONSENT_VERSION, input.sourceFingerprint]
    );
    const id = result.rows[0]?.suggestion_id;
    return id === undefined ? undefined : String(id);
  }

  async completeBusinessChatAiSuggestion(
    workspaceId: string,
    suggestionId: string,
    nowSeconds: number,
    suggestion: BusinessChatAiSuggestion
  ): Promise<boolean> {
    if (!/^[1-9][0-9]{0,18}$/.test(suggestionId) || !Number.isSafeInteger(nowSeconds)) return false;
    const result = await this.queryable.query(
      `UPDATE business_chat_ai_suggestions AS suggestion
       SET status = 'ready', service_request = $3, agreed_price = $4, booking_status = $5
       WHERE suggestion.workspace_id = $1 AND suggestion.suggestion_id = $2 AND suggestion.status = 'pending'
         AND suggestion.source_state = 'current'
         AND suggestion.expires_at > to_timestamp($6)
         AND EXISTS (
           SELECT 1 FROM business_chat_ai_consents AS consent
           WHERE consent.workspace_id = suggestion.workspace_id
             AND consent.connection_id = suggestion.connection_id AND consent.chat_hash = suggestion.chat_hash
             AND consent.provider = suggestion.provider AND consent.expires_at > to_timestamp($6)
             AND consent.consent_version = $7
             AND consent.granted_message_id IS NOT NULL
             AND suggestion.source_message_id > consent.granted_message_id
         )
       RETURNING suggestion.suggestion_id`,
      [workspaceId, suggestionId, suggestion.serviceRequest, suggestion.agreedPrice, suggestion.bookingStatus,
        nowSeconds, BUSINESS_CHAT_AI_CONSENT_VERSION]
    );
    return result.rows.length === 1;
  }

  async markBusinessChatAiSuggestionUnavailable(workspaceId: string, suggestionId: string): Promise<boolean> {
    if (!/^[1-9][0-9]{0,18}$/.test(suggestionId)) return false;
    const result = await this.queryable.query(
      `UPDATE business_chat_ai_suggestions AS suggestion
       SET status = 'unavailable'
       WHERE suggestion.workspace_id = $1 AND suggestion.suggestion_id = $2 AND suggestion.status = 'pending'
         AND suggestion.source_state = 'current'
         AND EXISTS (
           SELECT 1 FROM business_chat_ai_consents AS consent
           WHERE consent.workspace_id = suggestion.workspace_id
             AND consent.connection_id = suggestion.connection_id AND consent.chat_hash = suggestion.chat_hash
             AND consent.provider = suggestion.provider AND consent.consent_version = $3
             AND consent.granted_message_id IS NOT NULL
             AND suggestion.source_message_id > consent.granted_message_id
         )
       RETURNING suggestion.suggestion_id`,
      [workspaceId, suggestionId, BUSINESS_CHAT_AI_CONSENT_VERSION]
    );
    return result.rows.length === 1;
  }

  async listBusinessChatAiSuggestions(
    workspaceId: string,
    nowSeconds: number
  ): Promise<BusinessChatAiSuggestionRecord[]> {
    if (!Number.isSafeInteger(nowSeconds)) return [];
    const result = await this.queryable.query<{
      suggestion_id: string | number;
      connection_id: string;
      chat_hash: string;
      source_fingerprint: string | null;
      source_state: "current" | "stale";
      client_label: string;
      provider: "openai" | "xai";
      source_message_id: string | number;
      status: "pending" | "ready" | "unavailable";
      service_request: string | null;
      agreed_price: string | null;
      booking_status: BusinessChatAiSuggestionRecord["bookingStatus"];
      created_at: string;
      expires_at: string;
    }>(
      `SELECT suggestion.suggestion_id, suggestion.connection_id, suggestion.chat_hash,
              suggestion.source_fingerprint, suggestion.source_state,
              suggestion.client_label, suggestion.provider, suggestion.source_message_id,
              suggestion.status, suggestion.service_request, suggestion.agreed_price,
              suggestion.booking_status, suggestion.created_at::text AS created_at,
              suggestion.expires_at::text AS expires_at
       FROM business_chat_ai_suggestions AS suggestion
       JOIN business_connections AS connection
         ON connection.workspace_id = suggestion.workspace_id AND connection.connection_id = suggestion.connection_id
       WHERE suggestion.workspace_id = $1 AND suggestion.expires_at > to_timestamp($2)
         AND connection.is_enabled = TRUE
       ORDER BY suggestion.created_at DESC, suggestion.suggestion_id DESC
       LIMIT 100`,
      [workspaceId, nowSeconds]
    );
    return result.rows.map((row) => ({
      suggestionId: String(row.suggestion_id),
      connectionId: row.connection_id,
      chatHash: row.chat_hash,
      sourceFingerprint: row.source_fingerprint,
      sourceState: row.source_state,
      clientLabel: row.client_label,
      provider: row.provider,
      sourceMessageId: Number(row.source_message_id),
      status: row.status,
      serviceRequest: row.service_request,
      agreedPrice: row.agreed_price,
      bookingStatus: row.booking_status,
      createdAtSeconds: Math.floor(Date.parse(row.created_at) / 1_000),
      expiresAt: new Date(row.expires_at).toISOString(),
      createdAt: new Date(row.created_at).toISOString()
    }));
  }

  async removeBusinessChatAiSuggestion(workspaceId: string, suggestionId: string): Promise<boolean> {
    if (!/^[1-9][0-9]{0,18}$/.test(suggestionId)) return false;
    const result = await this.queryable.query(
      `DELETE FROM business_chat_ai_suggestions
       WHERE workspace_id = $1 AND suggestion_id = $2
       RETURNING suggestion_id`,
      [workspaceId, suggestionId]
    );
    return result.rows.length === 1;
  }

  async markBusinessChatAiSuggestionsStaleByMessages(
    workspaceId: string,
    connectionId: string,
    chatHash: string,
    messageIds: number[]
  ): Promise<number> {
    if (!isValidTelegramBusinessConnectionId(connectionId) || !/^[a-f0-9]{64}$/.test(chatHash) ||
        messageIds.length === 0 || !messageIds.every((id) => Number.isSafeInteger(id) && id > 0)) return 0;
    const result = await this.queryable.query(
      `UPDATE business_chat_ai_suggestions
       SET source_state = 'stale', source_fingerprint = NULL, client_label = 'Telegram client',
           status = 'unavailable', service_request = NULL, agreed_price = NULL, booking_status = NULL
       WHERE workspace_id = $1 AND connection_id = $2 AND chat_hash = $3
         AND source_message_id = ANY($4::bigint[])
         AND source_state = 'current'
       RETURNING suggestion_id`,
      [workspaceId, connectionId, chatHash, messageIds]
    );
    return result.rows.length;
  }

  async expireBusinessChatAiData(nowSeconds: number): Promise<number> {
    if (!Number.isSafeInteger(nowSeconds)) return 0;
    const unavailable = await this.queryable.query(
      `UPDATE business_chat_ai_suggestions SET status = 'unavailable'
       WHERE status = 'pending' AND created_at <= to_timestamp($1 - 300)
         AND expires_at > to_timestamp($1)
       RETURNING suggestion_id`,
      [nowSeconds]
    );
    const expired = await this.queryable.query(
      `DELETE FROM business_chat_ai_suggestions
       WHERE expires_at <= to_timestamp($1)
       RETURNING suggestion_id`,
      [nowSeconds]
    );
    const consents = await this.queryable.query(
      `DELETE FROM business_chat_ai_consents
       WHERE expires_at <= to_timestamp($1)
       RETURNING chat_hash`,
      [nowSeconds]
    );
    const commands = await this.queryable.query(
      `DELETE FROM business_chat_ai_consent_commands
       WHERE expires_at <= to_timestamp($1)
       RETURNING chat_hash`,
      [nowSeconds]
    );
    return (unavailable.rowCount ?? unavailable.rows.length) +
      (expired.rowCount ?? expired.rows.length) + (consents.rowCount ?? consents.rows.length) +
      (commands.rowCount ?? commands.rows.length);
  }

  async claimProcessedUpdate(
    updateId: number,
    eventType: TelegramEventType,
    connectionId: string
  ): Promise<boolean> {
    await this.queryable.query(
      "DELETE FROM processed_updates WHERE processed_at <= CURRENT_TIMESTAMP - INTERVAL '48 hours'"
    );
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
        !WORKSPACE_ID_PATTERN.test(workspaceId) || !Number.isSafeInteger(expiresAtSeconds)) return false;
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

  async reserveAiUsage(input: AiUsageReservationInput): Promise<AiUsageReservationResult> {
    if (this.pool === undefined) throw new Error("AI usage accounting requires a PostgreSQL pool");
    const client = await this.pool.connect();
    let releaseError: Error | undefined;
    try {
      await client.query("BEGIN");
      await client.query(
        `INSERT INTO ai_usage_global_months
           (period_start, policy_hash, monthly_limit_micro_usd)
         VALUES ($1::date, $2, $3::bigint)
         ON CONFLICT (period_start) DO NOTHING`,
        [input.periodStart, input.policyHash, input.globalMonthlyLimitMicroUsd]
      );
      const globalResult = await client.query<{
        policy_hash: string;
        monthly_limit_micro_usd: string;
        spent_micro_usd: string;
        reserved_micro_usd: string;
      }>(
        `SELECT policy_hash, monthly_limit_micro_usd::text, spent_micro_usd::text, reserved_micro_usd::text
         FROM ai_usage_global_months WHERE period_start = $1::date FOR UPDATE`,
        [input.periodStart]
      );
      const global = globalResult.rows[0];
      if (global === undefined) throw new Error("AI global usage period is missing");
      if (global.policy_hash !== input.policyHash ||
          global.monthly_limit_micro_usd !== input.globalMonthlyLimitMicroUsd) {
        await client.query("COMMIT");
        return "policy_changed";
      }

      const duplicate = await client.query<{ present: boolean }>(
        `SELECT EXISTS (
           SELECT 1 FROM ai_usage_events
           WHERE workspace_id = $1 AND idempotency_key_hash = $2
         ) AS present`,
        [input.workspaceId, input.idempotencyKeyHash]
      );
      if (firstValue(duplicate, "present") === true) {
        await client.query("COMMIT");
        return "duplicate";
      }

      await client.query(
        `INSERT INTO ai_usage_workspace_months
           (workspace_id, period_start, policy_hash, monthly_limit_micro_usd)
         VALUES ($1, $2::date, $3, $4::bigint)
         ON CONFLICT (workspace_id, period_start) DO NOTHING`,
        [input.workspaceId, input.periodStart, input.policyHash, input.workspaceMonthlyLimitMicroUsd]
      );
      const workspaceResult = await client.query<{
        policy_hash: string;
        monthly_limit_micro_usd: string;
        spent_micro_usd: string;
        reserved_micro_usd: string;
      }>(
        `SELECT policy_hash, monthly_limit_micro_usd::text, spent_micro_usd::text, reserved_micro_usd::text
         FROM ai_usage_workspace_months
         WHERE workspace_id = $1 AND period_start = $2::date FOR UPDATE`,
        [input.workspaceId, input.periodStart]
      );
      const workspace = workspaceResult.rows[0];
      if (workspace === undefined) throw new Error("AI workspace usage period is missing");
      if (workspace.policy_hash !== input.policyHash ||
          workspace.monthly_limit_micro_usd !== input.workspaceMonthlyLimitMicroUsd) {
        await client.query("COMMIT");
        return "policy_changed";
      }

      const reservedMicroUsd = BigInt(input.reservedMicroUsd);
      const globalCommitted = BigInt(global.spent_micro_usd) + BigInt(global.reserved_micro_usd);
      const workspaceCommitted = BigInt(workspace.spent_micro_usd) + BigInt(workspace.reserved_micro_usd);
      if (globalCommitted + reservedMicroUsd > BigInt(input.globalMonthlyLimitMicroUsd) ||
          workspaceCommitted + reservedMicroUsd > BigInt(input.workspaceMonthlyLimitMicroUsd)) {
        await client.query("COMMIT");
        return "budget_exceeded";
      }

      await client.query(
        `INSERT INTO ai_usage_events (
           request_id, workspace_id, period_start, idempotency_key_hash, feature, provider, model,
           estimated_input_tokens, max_output_tokens, reserved_micro_usd, status, created_at
         ) VALUES ($1::uuid, $2, $3::date, $4, $5, $6, $7, $8, $9, $10::bigint, 'reserved', $11::timestamptz)`,
        [input.requestId, input.workspaceId, input.periodStart, input.idempotencyKeyHash,
          input.feature, input.provider, input.model, input.estimatedInputTokens,
          input.maxOutputTokens, input.reservedMicroUsd, input.createdAt]
      );
      await client.query(
        `UPDATE ai_usage_global_months
         SET reserved_micro_usd = reserved_micro_usd + $2::bigint,
             request_count = request_count + 1
         WHERE period_start = $1::date`,
        [input.periodStart, input.reservedMicroUsd]
      );
      await client.query(
        `UPDATE ai_usage_workspace_months
         SET reserved_micro_usd = reserved_micro_usd + $3::bigint,
             request_count = request_count + 1
         WHERE workspace_id = $1 AND period_start = $2::date`,
        [input.workspaceId, input.periodStart, input.reservedMicroUsd]
      );
      await client.query("COMMIT");
      return "reserved";
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        releaseError = rollbackError instanceof Error ? rollbackError : new Error("AI usage rollback failed");
      }
      throw error;
    } finally {
      client.release(releaseError);
    }
  }

  async settleAiUsage(input: {
    requestId: string;
    actualMicroUsd: string;
    inputTokens: number;
    outputTokens: number;
    finalizedAt: string;
  }): Promise<void> {
    if (this.pool === undefined) throw new Error("AI usage accounting requires a PostgreSQL pool");
    await this.finalizeAiUsage(input.requestId, "completed", input.finalizedAt, {
      actualMicroUsd: input.actualMicroUsd,
      inputTokens: input.inputTokens,
      outputTokens: input.outputTokens
    });
  }

  async cancelAiUsageReservation(requestId: string, finalizedAt: string): Promise<void> {
    if (this.pool === undefined) throw new Error("AI usage accounting requires a PostgreSQL pool");
    await this.finalizeAiUsage(requestId, "completed", finalizedAt, {
      actualMicroUsd: "0",
      inputTokens: 0,
      outputTokens: 0
    }, true);
  }

  async markAiUsageUncertain(requestId: string, finalizedAt: string): Promise<void> {
    if (this.pool === undefined) throw new Error("AI usage accounting requires a PostgreSQL pool");
    await this.finalizeAiUsage(requestId, "uncertain", finalizedAt);
  }

  async workspaceAiUsageForPeriod(workspaceId: string, periodStart: string): Promise<AiUsageWorkspacePeriod> {
    const result = await this.queryable.query<{
      spent_micro_usd: string;
      reserved_micro_usd: string;
      request_count: number | string;
    }>(
      `SELECT spent_micro_usd::text, reserved_micro_usd::text, request_count
       FROM ai_usage_workspace_months WHERE workspace_id = $1 AND period_start = $2::date`,
      [workspaceId, periodStart]
    );
    const row = result.rows[0];
    return row === undefined
      ? { periodStart, spentMicroUsd: "0", reservedMicroUsd: "0", requestCount: 0 }
      : {
        periodStart,
        spentMicroUsd: row.spent_micro_usd,
        reservedMicroUsd: row.reserved_micro_usd,
        requestCount: Number(row.request_count)
      };
  }

  private async finalizeAiUsage(
    requestId: string,
    finalStatus: "completed" | "uncertain",
    finalizedAt: string,
    usage?: { actualMicroUsd: string; inputTokens: number; outputTokens: number },
    releaseRequestCount = false
  ): Promise<void> {
    if (this.pool === undefined) throw new Error("AI usage accounting requires a PostgreSQL pool");
    const client = await this.pool.connect();
    let releaseError: Error | undefined;
    try {
      await client.query("BEGIN");
      const eventResult = await client.query<{
        workspace_id: string;
        period_start: string;
        reserved_micro_usd: string;
        status: string;
      }>(
        `SELECT workspace_id, period_start::text, reserved_micro_usd::text, status
         FROM ai_usage_events WHERE request_id = $1::uuid`,
        [requestId]
      );
      const event = eventResult.rows[0];
      if (event === undefined) throw new Error("AI usage reservation is missing");
      await client.query(
        "SELECT period_start FROM ai_usage_global_months WHERE period_start = $1::date FOR UPDATE",
        [event.period_start]
      );
      await client.query(
        `SELECT workspace_id FROM ai_usage_workspace_months
         WHERE workspace_id = $1 AND period_start = $2::date FOR UPDATE`,
        [event.workspace_id, event.period_start]
      );
      const lockedEvent = await client.query<{ status: string }>(
        "SELECT status FROM ai_usage_events WHERE request_id = $1::uuid FOR UPDATE",
        [requestId]
      );
      if (lockedEvent.rows[0]?.status !== "reserved") {
        await client.query("COMMIT");
        return;
      }

      const actualMicroUsd = finalStatus === "completed" && usage !== undefined
        ? usage.actualMicroUsd
        : event.reserved_micro_usd;
      const requestCountDelta = releaseRequestCount ? 1 : 0;
      if (finalStatus === "completed" && usage !== undefined) {
        await client.query(
          `UPDATE ai_usage_events
           SET status = 'completed', actual_micro_usd = $2::bigint,
               input_tokens = $3, output_tokens = $4, finalized_at = $5::timestamptz
           WHERE request_id = $1::uuid`,
          [requestId, actualMicroUsd, usage.inputTokens, usage.outputTokens, finalizedAt]
        );
      } else {
        await client.query(
          `UPDATE ai_usage_events SET status = 'uncertain', finalized_at = $2::timestamptz
           WHERE request_id = $1::uuid`,
          [requestId, finalizedAt]
        );
      }
      await client.query(
        `UPDATE ai_usage_global_months
         SET reserved_micro_usd = reserved_micro_usd - $2::bigint,
             spent_micro_usd = spent_micro_usd + $3::bigint,
             request_count = request_count - $4::integer
         WHERE period_start = $1::date`,
        [event.period_start, event.reserved_micro_usd, actualMicroUsd, requestCountDelta]
      );
      await client.query(
        `UPDATE ai_usage_workspace_months
         SET reserved_micro_usd = reserved_micro_usd - $3::bigint,
             spent_micro_usd = spent_micro_usd + $4::bigint,
             request_count = request_count - $5::integer
         WHERE workspace_id = $1 AND period_start = $2::date`,
        [event.workspace_id, event.period_start, event.reserved_micro_usd, actualMicroUsd, requestCountDelta]
      );
      await client.query("COMMIT");
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        releaseError = rollbackError instanceof Error ? rollbackError : new Error("AI usage finalization rollback failed");
      }
      throw error;
    } finally {
      client.release(releaseError);
    }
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
