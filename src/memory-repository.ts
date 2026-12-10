import { randomBytes } from "node:crypto";
import type {
  AiUsageReservationInput,
  AiUsageReservationResult,
  AiUsageWorkspacePeriod
} from "./ai-usage.ts";
import type { PublicService, ServiceInput, ServicePatch, ServiceRecord } from "./catalog.ts";
import { newClientId, type ClientInput, type ClientListOptions, type ClientRecord } from "./clients.ts";
import { newClientNoteId, type ClientNoteInput, type ClientNoteListOptions, type ClientNoteRecord } from "./client-notes.ts";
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
  BOOKING_CONSENT_NOTICE,
  BOOKING_FOLLOW_UP_CONSENT_NOTICE,
  followUpExpiryAfterVisit,
  type BookingRequestInput,
  type BookingRequestOwnerRecord,
  type FollowUpContactRecord,
  type FollowUpConsentStatus
} from "./booking-requests.ts";
import type {
  BusinessChatAiConsentRecord,
  BusinessChatAiSuggestionInput,
  BusinessChatAiSuggestionRecord
} from "./business-chat.ts";
import type { BusinessChatAiSuggestion } from "./assistant.ts";
import type { OwnerAttentionCategory, OwnerAttentionSummary } from "./owner-attention.ts";
import {
  newLedgerEntryId,
  type LedgerEntryInput,
  type LedgerEntryListOptions,
  type LedgerEntryPatch,
  type LedgerEntryRecord,
  type LedgerPeriod,
  type LedgerSummaryRecord
} from "./ledger.ts";
import {
  newMarketingCampaignId,
  validMarketingCampaignId,
  type MarketingBrandProfile,
  type MarketingBrandProfileInput,
  type MarketingCampaignFeedback,
  type MarketingCampaignFeedbackInput,
  type MarketingCampaignInput,
  type MarketingCampaignListOptions,
  type MarketingCampaignRecord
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
import { isValidTelegramBusinessConnectionId } from "./telegram-identifiers.ts";

const TELEGRAM_ID_PATTERN = /^[1-9][0-9]{0,15}$/;
const WORKSPACE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const TOKEN_HASH_PATTERN = /^[a-f0-9]{64}$/;
const PUBLIC_SLUG_PATTERN = /^ws-[a-f0-9]{32}$/;
const PUBLIC_SERVICE_ID_PATTERN = /^ps-[a-f0-9]{32}$/;
const REQUEST_ID_PATTERN = /^br-[a-f0-9]{32}$/;
const APPOINTMENT_ID_PATTERN = /^ap-[a-f0-9]{32}$/;
const BUSINESS_CHAT_HASH_PATTERN = /^[a-f0-9]{64}$/;
const BUSINESS_CHAT_AI_PROVIDER_SET = new Set(["openai", "xai"]);
const BUSINESS_CHAT_AI_COMMAND_TTL_SECONDS = 48 * 60 * 60;
const PROCESSED_UPDATE_TTL_MILLISECONDS = BUSINESS_CHAT_AI_COMMAND_TTL_SECONDS * 1_000;
const WORKSPACE_EVENT_ATTEMPT_LIMIT = 5;

function businessChatAiConsentKey(workspaceId: string, connectionId: string, chatHash: string): string {
  return JSON.stringify([workspaceId, connectionId, chatHash]);
}

interface StoredBookingRequest {
  requestId: string;
  workspaceId: string;
  serviceId: string | null;
  publicServiceId: string | null;
  serviceTitle: string | null;
  preferredAt: string | null;
  timezoneOffsetMinutes: number | null;
  clientName: string | null;
  contactMethod: "email" | "phone" | null;
  contactValue: string | null;
  consentVersion: string;
  consentedAt: string;
  followUpConsentStatus: FollowUpConsentStatus;
  followUpConsentVersion: string | null;
  followUpConsentedAt: string | null;
  followUpRevokedAt: string | null;
  followUpExpiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  status: "pending" | "revoked" | "confirmed";
  revocationTokenHash: string | null;
}

interface StoredAppointment extends AppointmentCalendarRecord {
  workspaceId: string;
  requestId: string;
  cancelledAt: string | null;
  completedAt: string | null;
}

interface StoredLedgerEntry extends LedgerEntryRecord {
  workspaceId: string;
  createdAt: string;
}

interface StoredMarketingCampaign extends MarketingCampaignRecord {
  workspaceId: string;
}

interface ConnectionRecord {
  telegramUserId: string;
  workspaceId: string;
  enabled: boolean;
  lastUpdateId: number;
  updatedAtMilliseconds: number;
}

interface MemoryAiUsagePeriod {
  policyHash: string;
  monthlyLimitMicroUsd: string;
  spentMicroUsd: string;
  reservedMicroUsd: string;
  requestCount: number;
}

interface MemoryAiUsageEvent {
  workspaceId: string;
  periodStart: string;
  idempotencyKeyHash: string;
  reservedMicroUsd: string;
  status: "reserved" | "completed" | "uncertain";
}

interface StoredWorkspaceEvent extends WorkspaceEventRecord {
  status: "pending" | "processing" | "completed" | "dead";
  availableAtSeconds: number;
  leaseUntilSeconds: number | null;
  completedAtSeconds: number | null;
  lastErrorCode: WorkspaceEventFailureCode | null;
  createdAtSeconds: number;
}

interface MemoryState {
  workspaces: Set<string>;
  publicSlugByWorkspace: Map<string, string>;
  workspaceByPublicSlug: Map<string, string>;
  services: Map<string, ServiceRecord & { workspaceId: string; publicServiceId: string }>;
  clients: Map<string, ClientRecord & { workspaceId: string }>;
  clientNotes: Map<string, ClientNoteRecord & { workspaceId: string }>;
  nextServiceId: number;
  workspaceByOwner: Map<string, string>;
  connectionById: Map<string, ConnectionRecord>;
  processedUpdates: Map<number, { eventType: TelegramEventType; connectionId: string; processedAtMilliseconds: number }>;
  ownerSessions: Map<string, OwnerSession & { revokedAtSeconds?: number }>;
  bookingRequests: Map<string, StoredBookingRequest>;
  availabilityWindows: Map<string, AvailabilityWindowRecord & { workspaceId: string }>;
  appointments: Map<string, StoredAppointment>;
  ledgerEntries: Map<string, StoredLedgerEntry>;
  marketingBrandProfiles: Map<string, MarketingBrandProfile>;
  marketingCampaigns: Map<string, StoredMarketingCampaign>;
  businessChatAiConsents: Map<string, BusinessChatAiConsentRecord>;
  businessChatAiConsentCommands: Map<string, { connectionId: string; lastMessageId: number; expiresAtSeconds: number }>;
  businessChatAiSuggestions: Map<string, BusinessChatAiSuggestionRecord>;
  nextBusinessChatAiSuggestionId: number;
  aiUsageGlobalMonths: Map<string, MemoryAiUsagePeriod>;
  aiUsageWorkspaceMonths: Map<string, MemoryAiUsagePeriod>;
  aiUsageEvents: Map<string, MemoryAiUsageEvent>;
  workspaceEvents: Map<string, StoredWorkspaceEvent>;
  ownerAttentionSnapshots: Map<string, OwnerAttentionSummary>;
}

function serviceRecord(service: ServiceRecord & { workspaceId: string }): ServiceRecord {
  return {
    serviceId: service.serviceId,
    title: service.title,
    description: service.description,
    durationMinutes: service.durationMinutes,
    priceMinor: service.priceMinor,
    currency: service.currency,
    isActive: service.isActive
  };
}

function publicLedgerEntry(entry: StoredLedgerEntry): LedgerEntryRecord {
  return {
    entryId: entry.entryId,
    amountMinor: entry.amountMinor,
    currency: entry.currency,
    kind: entry.kind,
    category: entry.category,
    ...(entry.description === undefined ? {} : { description: entry.description }),
    businessDate: entry.businessDate
  };
}

function emptyState(): MemoryState {
  return {
    workspaces: new Set(),
    publicSlugByWorkspace: new Map(),
    workspaceByPublicSlug: new Map(),
    services: new Map(),
    clients: new Map(),
    clientNotes: new Map(),
    nextServiceId: 1,
    workspaceByOwner: new Map(),
    connectionById: new Map(),
    processedUpdates: new Map(),
    ownerSessions: new Map(),
    bookingRequests: new Map(),
    availabilityWindows: new Map(),
    appointments: new Map(),
    ledgerEntries: new Map(),
    marketingBrandProfiles: new Map(),
    marketingCampaigns: new Map(),
    businessChatAiConsents: new Map(),
    businessChatAiConsentCommands: new Map(),
    businessChatAiSuggestions: new Map(),
    nextBusinessChatAiSuggestionId: 1,
    aiUsageGlobalMonths: new Map(),
    aiUsageWorkspaceMonths: new Map(),
    aiUsageEvents: new Map(),
    workspaceEvents: new Map(),
    ownerAttentionSnapshots: new Map()
  };
}

function cloneState(state: MemoryState): MemoryState {
  return {
    workspaces: new Set(state.workspaces),
    publicSlugByWorkspace: new Map(state.publicSlugByWorkspace),
    workspaceByPublicSlug: new Map(state.workspaceByPublicSlug),
    services: new Map([...state.services].map(([id, record]) => [id, { ...record }])),
    clients: new Map([...state.clients].map(([id, record]) => [id, { ...record }])),
    clientNotes: new Map([...state.clientNotes].map(([id, record]) => [id, { ...record }])),
    nextServiceId: state.nextServiceId,
    workspaceByOwner: new Map(state.workspaceByOwner),
    connectionById: new Map([...state.connectionById].map(([id, record]) => [id, { ...record }])),
    processedUpdates: new Map([...state.processedUpdates].map(([id, record]) => [id, { ...record }])),
    ownerSessions: new Map([...state.ownerSessions].map(([id, record]) => [id, { ...record }])),
    bookingRequests: new Map([...state.bookingRequests].map(([id, record]) => [id, { ...record }])),
    availabilityWindows: new Map([...state.availabilityWindows].map(([id, record]) => [id, { ...record }])),
    appointments: new Map([...state.appointments].map(([id, record]) => [id, { ...record }])),
    ledgerEntries: new Map([...state.ledgerEntries].map(([id, record]) => [id, { ...record }])),
    marketingBrandProfiles: new Map([...state.marketingBrandProfiles].map(([id, record]) => [id, { ...record }])),
    marketingCampaigns: new Map([...state.marketingCampaigns].map(([id, record]) => [id, {
      ...record,
      brief: { ...record.brief, services: record.brief.services.map((service) => ({ ...service })) },
      feedback: record.feedback === null ? null : { ...record.feedback }
    }])),
    businessChatAiConsents: new Map([...state.businessChatAiConsents].map(([key, record]) => [key, { ...record }])),
    businessChatAiConsentCommands: new Map([...state.businessChatAiConsentCommands].map(([key, record]) => [key, { ...record }])),
    businessChatAiSuggestions: new Map([...state.businessChatAiSuggestions].map(([key, record]) => [key, { ...record }])),
    nextBusinessChatAiSuggestionId: state.nextBusinessChatAiSuggestionId,
    aiUsageGlobalMonths: new Map([...state.aiUsageGlobalMonths].map(([key, period]) => [key, { ...period }])),
    aiUsageWorkspaceMonths: new Map([...state.aiUsageWorkspaceMonths].map(([key, period]) => [key, { ...period }])),
    aiUsageEvents: new Map([...state.aiUsageEvents].map(([key, event]) => [key, { ...event }])),
    workspaceEvents: new Map([...state.workspaceEvents].map(([key, event]) => [key, { ...event }])),
    ownerAttentionSnapshots: new Map([...state.ownerAttentionSnapshots].map(([key, summary]) => [key, {
      ...summary,
      items: summary.items.map((item) => ({ ...item }))
    }]))
  };
}

/** Fast in-memory repository for tests and explicitly synthetic local runs. */
export class MemoryTenantRepository implements TenantRepository {
  private state = emptyState();
  private transactionTail: Promise<void> = Promise.resolve();
  private readonly workspaceEventLockTails = new Map<string, Promise<void>>();

  private async withWorkspaceEventLock<T>(workspaceId: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.workspaceEventLockTails.get(workspaceId) ?? Promise.resolve();
    let release!: () => void;
    const tail = new Promise<void>((resolve) => { release = resolve; });
    this.workspaceEventLockTails.set(workspaceId, tail);
    await previous;
    try {
      return await operation();
    } finally {
      release();
      if (this.workspaceEventLockTails.get(workspaceId) === tail) this.workspaceEventLockTails.delete(workspaceId);
    }
  }

  async createWorkspace(workspaceId: string, publicSlug = `ws-${randomBytes(16).toString("hex")}`): Promise<boolean> {
    if (!WORKSPACE_ID_PATTERN.test(workspaceId) || !PUBLIC_SLUG_PATTERN.test(publicSlug) ||
        this.state.workspaces.has(workspaceId) || this.state.workspaceByPublicSlug.has(publicSlug)) return false;
    this.state.workspaces.add(workspaceId);
    this.state.publicSlugByWorkspace.set(workspaceId, publicSlug);
    this.state.workspaceByPublicSlug.set(publicSlug, workspaceId);
    return true;
  }

  async workspaceExists(workspaceId: string): Promise<boolean> {
    return this.state.workspaces.has(workspaceId);
  }

  async getMarketingBrandProfile(workspaceId: string): Promise<MarketingBrandProfile | undefined> {
    if (!this.state.workspaces.has(workspaceId)) return undefined;
    return this.state.marketingBrandProfiles.get(workspaceId) ?? {
      businessName: "",
      businessSummary: "",
      defaultAudience: "",
      brandVoice: "",
      constraints: "",
      updatedAt: null
    };
  }

  async saveMarketingBrandProfile(
    workspaceId: string,
    input: MarketingBrandProfileInput
  ): Promise<MarketingBrandProfile | undefined> {
    if (!this.state.workspaces.has(workspaceId)) return undefined;
    const profile: MarketingBrandProfile = { ...input, updatedAt: new Date().toISOString() };
    this.state.marketingBrandProfiles.set(workspaceId, profile);
    return { ...profile };
  }

  async createMarketingCampaign(
    workspaceId: string,
    input: MarketingCampaignInput
  ): Promise<MarketingCampaignRecord | undefined> {
    if (!this.state.workspaces.has(workspaceId)) return undefined;
    const campaign: StoredMarketingCampaign = {
      campaignId: newMarketingCampaignId(),
      workspaceId,
      provider: input.provider,
      brief: { ...input.brief, services: input.brief.services.map((service) => ({ ...service })) },
      draft: input.draft,
      createdAt: new Date().toISOString(),
      feedback: null
    };
    this.state.marketingCampaigns.set(campaign.campaignId, campaign);
    return this.publicMarketingCampaign(campaign);
  }

  async listMarketingCampaigns(
    workspaceId: string,
    options: MarketingCampaignListOptions
  ): Promise<MarketingCampaignRecord[]> {
    return [...this.state.marketingCampaigns.values()]
      .filter((campaign) => campaign.workspaceId === workspaceId)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt) ||
        right.campaignId.localeCompare(left.campaignId))
      .slice(options.offset, options.offset + options.limit)
      .map((campaign) => this.publicMarketingCampaign(campaign));
  }

  async getHelpfulMarketingCampaignExamples(
    workspaceId: string,
    campaignIds: string[]
  ): Promise<MarketingCampaignRecord[]> {
    return campaignIds.flatMap((campaignId) => {
      const campaign = this.state.marketingCampaigns.get(campaignId);
      return campaign?.workspaceId === workspaceId && campaign.feedback?.rating === "helpful"
        ? [this.publicMarketingCampaign(campaign)]
        : [];
    });
  }

  async updateMarketingCampaignFeedback(
    workspaceId: string,
    campaignId: string,
    input: MarketingCampaignFeedbackInput
  ): Promise<MarketingCampaignFeedback | undefined> {
    if (!validMarketingCampaignId(campaignId)) return undefined;
    const campaign = this.state.marketingCampaigns.get(campaignId);
    if (campaign === undefined || campaign.workspaceId !== workspaceId) return undefined;
    const feedback: MarketingCampaignFeedback = {
      ...input,
      updatedAt: new Date().toISOString()
    };
    campaign.feedback = feedback;
    return { ...feedback };
  }

  async removeMarketingCampaign(workspaceId: string, campaignId: string): Promise<boolean> {
    if (!validMarketingCampaignId(campaignId)) return false;
    const campaign = this.state.marketingCampaigns.get(campaignId);
    if (campaign === undefined || campaign.workspaceId !== workspaceId) return false;
    return this.state.marketingCampaigns.delete(campaignId);
  }

  private publicMarketingCampaign(campaign: StoredMarketingCampaign): MarketingCampaignRecord {
    return {
      campaignId: campaign.campaignId,
      provider: campaign.provider,
      brief: { ...campaign.brief, services: campaign.brief.services.map((service) => ({ ...service })) },
      draft: campaign.draft,
      createdAt: campaign.createdAt,
      feedback: campaign.feedback === null ? null : { ...campaign.feedback }
    };
  }

  async publicSlugForWorkspace(workspaceId: string): Promise<string | undefined> {
    return this.state.publicSlugByWorkspace.get(workspaceId);
  }

  async createLedgerEntry(workspaceId: string, input: LedgerEntryInput): Promise<LedgerEntryRecord | undefined> {
    if (!this.state.workspaces.has(workspaceId)) return undefined;
    const entry: StoredLedgerEntry = { entryId: newLedgerEntryId(), ...input, workspaceId, createdAt: new Date().toISOString() };
    this.state.ledgerEntries.set(entry.entryId, entry);
    return publicLedgerEntry(entry);
  }

  async listLedgerEntries(workspaceId: string, options: LedgerEntryListOptions): Promise<LedgerEntryRecord[]> {
    return [...this.state.ledgerEntries.values()]
      .filter((entry) => entry.workspaceId === workspaceId &&
        (options.fromDate === undefined || entry.businessDate >= options.fromDate) &&
        (options.toDate === undefined || entry.businessDate <= options.toDate))
      .sort((left, right) => right.businessDate.localeCompare(left.businessDate) ||
        right.createdAt.localeCompare(left.createdAt) || right.entryId.localeCompare(left.entryId))
      .slice(options.offset, options.offset + options.limit)
      .map(publicLedgerEntry);
  }

  async updateLedgerEntry(
    workspaceId: string,
    entryId: string,
    patch: LedgerEntryPatch
  ): Promise<LedgerEntryRecord | undefined> {
    const entry = this.state.ledgerEntries.get(entryId);
    if (entry === undefined || entry.workspaceId !== workspaceId) return undefined;
    const { description, ...fields } = patch;
    Object.assign(entry, fields);
    if (Object.hasOwn(patch, "description")) {
      if (description === null) delete entry.description;
      else if (description !== undefined) entry.description = description;
    }
    return publicLedgerEntry(entry);
  }

  async removeLedgerEntry(workspaceId: string, entryId: string): Promise<boolean> {
    const entry = this.state.ledgerEntries.get(entryId);
    if (entry === undefined || entry.workspaceId !== workspaceId) return false;
    return this.state.ledgerEntries.delete(entryId);
  }

  async summarizeLedgerEntries(workspaceId: string, period: LedgerPeriod): Promise<LedgerSummaryRecord[]> {
    const summary = new Map<string, { currency: string; kind: "income" | "expense"; entryCount: number; amountMinor: bigint }>();
    for (const entry of this.state.ledgerEntries.values()) {
      if (entry.workspaceId !== workspaceId || entry.businessDate < period.fromDate || entry.businessDate > period.toDate) continue;
      const key = `${entry.currency}:${entry.kind}`;
      const current = summary.get(key) ?? { currency: entry.currency, kind: entry.kind, entryCount: 0, amountMinor: 0n };
      current.entryCount += 1;
      current.amountMinor += BigInt(entry.amountMinor);
      summary.set(key, current);
    }
    return [...summary.values()]
      .sort((left, right) => left.currency.localeCompare(right.currency) || left.kind.localeCompare(right.kind))
      .map((row) => ({ ...row, amountMinor: row.amountMinor.toString() }));
  }

  async createService(workspaceId: string, input: ServiceInput): Promise<ServiceRecord | undefined> {
    if (!this.state.workspaces.has(workspaceId)) return undefined;
    const serviceId = String(this.state.nextServiceId++);
    const service = {
      serviceId,
      ...input,
      isActive: true,
      workspaceId,
      publicServiceId: `ps-${randomBytes(16).toString("hex")}`
    };
    this.state.services.set(serviceId, service);
    return { serviceId, ...input, isActive: true };
  }

  async updateService(
    workspaceId: string,
    serviceId: string,
    patch: ServicePatch
  ): Promise<ServiceRecord | undefined> {
    const service = this.state.services.get(serviceId);
    if (service === undefined || service.workspaceId !== workspaceId) return undefined;
    Object.assign(service, patch);
    return serviceRecord(service);
  }

  async listServices(workspaceId: string): Promise<ServiceRecord[]> {
    return [...this.state.services.values()]
      .filter((service) => service.workspaceId === workspaceId)
      .sort((left, right) => Number(left.serviceId) - Number(right.serviceId))
      .map(serviceRecord);
  }

  async createClient(workspaceId: string, input: ClientInput): Promise<ClientRecord | undefined> {
    if (!this.state.workspaces.has(workspaceId)) return undefined;
    const client: ClientRecord = {
      clientId: newClientId(),
      ...input,
      createdAt: new Date().toISOString()
    };
    this.state.clients.set(client.clientId, { ...client, workspaceId });
    return { ...client };
  }

  async listClients(workspaceId: string, options: ClientListOptions): Promise<ClientRecord[]> {
    if (!this.state.workspaces.has(workspaceId) || !Number.isSafeInteger(options.offset) ||
        options.offset < 0 || !Number.isSafeInteger(options.limit) || options.limit < 1 || options.limit > 100) {
      return [];
    }
    return [...this.state.clients.values()]
      .filter((client) => client.workspaceId === workspaceId)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.clientId.localeCompare(left.clientId))
      .slice(options.offset, options.offset + options.limit)
      .map(({ workspaceId: _workspaceId, ...client }) => ({ ...client }));
  }

  async createClientNote(
    workspaceId: string,
    clientId: string,
    input: ClientNoteInput
  ): Promise<ClientNoteRecord | undefined> {
    const client = this.state.clients.get(clientId);
    if (client === undefined || client.workspaceId !== workspaceId) return undefined;
    const note: ClientNoteRecord = {
      noteId: newClientNoteId(),
      clientId,
      body: input.body,
      createdAt: new Date().toISOString()
    };
    this.state.clientNotes.set(note.noteId, { ...note, workspaceId });
    return note;
  }

  async listClientNotes(
    workspaceId: string,
    clientId: string,
    options: ClientNoteListOptions
  ): Promise<ClientNoteRecord[] | undefined> {
    const client = this.state.clients.get(clientId);
    if (client === undefined || client.workspaceId !== workspaceId) return undefined;
    if (!Number.isSafeInteger(options.offset) || options.offset < 0 ||
        !Number.isSafeInteger(options.limit) || options.limit < 1 || options.limit > 100) return [];
    return [...this.state.clientNotes.values()]
      .filter((note) => note.workspaceId === workspaceId && note.clientId === clientId)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.noteId.localeCompare(left.noteId))
      .slice(options.offset, options.offset + options.limit)
      .map(({ workspaceId: _workspaceId, ...note }) => ({ ...note }));
  }

  async publicServicesForSlug(publicSlug: string): Promise<PublicService[] | undefined> {
    const workspaceId = this.state.workspaceByPublicSlug.get(publicSlug);
    if (workspaceId === undefined) return undefined;
    return [...this.state.services.values()]
      .filter((service) => service.workspaceId === workspaceId && service.isActive)
      .sort((left, right) => Number(left.serviceId) - Number(right.serviceId))
      .map(({ publicServiceId, title, description, durationMinutes, priceMinor, currency }) => ({
        publicServiceId,
        title,
        description,
        durationMinutes,
        priceMinor,
        currency
      }));
  }

  async enqueueWorkspaceEvent(input: WorkspaceEventInput): Promise<boolean> {
    const isBookingEvent = input.eventType === "booking_request.created";
    const isAppointmentEvent = input.eventType === "appointment.confirmed" ||
      input.eventType === "appointment.cancelled" || input.eventType === "appointment.completed";
    const validAggregateId = isBookingEvent
      ? REQUEST_ID_PATTERN.test(input.aggregateId)
      : APPOINTMENT_ID_PATTERN.test(input.aggregateId);
    if (!this.state.workspaces.has(input.workspaceId) || (!isBookingEvent && !isAppointmentEvent) || !validAggregateId) {
      return false;
    }
    const aggregateType = isBookingEvent ? "booking_request" : "appointment";
    if ([...this.state.workspaceEvents.values()].some((event) => event.workspaceId === input.workspaceId &&
        event.eventType === input.eventType &&
        (event.eventType === "booking_request.created" ? "booking_request" : "appointment") === aggregateType &&
        event.aggregateId === input.aggregateId)) return false;
    const eventId = `evt-${randomBytes(16).toString("hex")}`;
    this.state.workspaceEvents.set(eventId, {
      eventId,
      workspaceId: input.workspaceId,
      eventType: input.eventType,
      aggregateId: input.aggregateId,
      attempts: 0,
      status: "pending",
      availableAtSeconds: Math.floor(Date.now() / 1_000),
      leaseUntilSeconds: null,
      completedAtSeconds: null,
      lastErrorCode: null,
      createdAtSeconds: Math.floor(Date.now() / 1_000)
    });
    return true;
  }

  async getOwnerAttentionSnapshot(workspaceId: string): Promise<OwnerAttentionSummary | undefined> {
    const summary = this.state.ownerAttentionSnapshots.get(workspaceId);
    return summary === undefined ? undefined : {
      ...summary,
      items: summary.items.map((item) => ({ ...item }))
    };
  }

  async saveOwnerAttentionSnapshot(workspaceId: string, summary: OwnerAttentionSummary): Promise<void> {
    if (!this.state.workspaces.has(workspaceId) || !Number.isFinite(Date.parse(summary.generatedAt)) ||
        !Number.isFinite(Date.parse(summary.appointmentWindowEndsAt)) ||
        Date.parse(summary.appointmentWindowEndsAt) <= Date.parse(summary.generatedAt)) {
      throw new Error("Invalid owner attention snapshot");
    }
    const allowed = new Set<OwnerAttentionCategory>([
      "booking_requests", "upcoming_appointments", "ai_suggestions", "follow_up_contacts"
    ]);
    const seen = new Set<OwnerAttentionCategory>();
    for (const item of summary.items) {
      if (!allowed.has(item.category) || !Number.isSafeInteger(item.count) || item.count < 0 || seen.has(item.category)) {
        throw new Error("Invalid owner attention snapshot");
      }
      seen.add(item.category);
    }
    this.state.ownerAttentionSnapshots.set(workspaceId, {
      ...summary,
      items: summary.items.map((item) => ({ ...item }))
    });
  }

  async createBookingRequest(publicSlug: string, input: BookingRequestInput): Promise<boolean> {
    const workspaceId = this.state.workspaceByPublicSlug.get(publicSlug);
    const service = [...this.state.services.values()].find((candidate) =>
      candidate.workspaceId === workspaceId && candidate.publicServiceId === input.publicServiceId && candidate.isActive);
    if (workspaceId === undefined || service === undefined || !REQUEST_ID_PATTERN.test(input.requestId) ||
        !PUBLIC_SERVICE_ID_PATTERN.test(input.publicServiceId) || !/^[a-f0-9]{64}$/.test(input.revocationTokenHash) ||
        input.consentVersion !== BOOKING_CONSENT_NOTICE.version ||
        (input.followUpConsentVersion !== undefined &&
          (input.followUpConsentVersion !== BOOKING_FOLLOW_UP_CONSENT_NOTICE.version ||
            !Number.isSafeInteger(input.followUpConsentedAtSeconds))) ||
        (input.followUpConsentVersion === undefined && input.followUpConsentedAtSeconds !== undefined) ||
        this.state.bookingRequests.has(input.requestId)) return false;
    const createdAt = new Date(input.consentedAtSeconds * 1_000).toISOString();
    this.state.bookingRequests.set(input.requestId, {
      requestId: input.requestId,
      workspaceId,
      serviceId: service.serviceId,
      publicServiceId: service.publicServiceId,
      serviceTitle: service.title,
      preferredAt: input.preferredAt,
      timezoneOffsetMinutes: input.timezoneOffsetMinutes,
      clientName: input.clientName,
      contactMethod: input.contactMethod,
      contactValue: input.contactValue,
      consentVersion: input.consentVersion,
      consentedAt: createdAt,
      followUpConsentStatus: input.followUpConsentVersion === undefined ? "not_given" : "active",
      followUpConsentVersion: input.followUpConsentVersion ?? null,
      followUpConsentedAt: input.followUpConsentedAtSeconds === undefined
        ? null : new Date(input.followUpConsentedAtSeconds * 1_000).toISOString(),
      followUpRevokedAt: null,
      followUpExpiresAt: null,
      revokedAt: null,
      createdAt,
      status: "pending",
      revocationTokenHash: input.revocationTokenHash
    });
    await this.enqueueWorkspaceEvent({
      workspaceId,
      eventType: "booking_request.created",
      aggregateId: input.requestId
    });
    return true;
  }

  async listPendingBookingRequests(workspaceId: string): Promise<BookingRequestOwnerRecord[]> {
    return [...this.state.bookingRequests.values()]
      .filter((request) => request.workspaceId === workspaceId && request.status === "pending")
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || left.requestId.localeCompare(right.requestId))
      .flatMap((request) => request.publicServiceId === null || request.serviceTitle === null ||
          request.preferredAt === null || request.timezoneOffsetMinutes === null || request.clientName === null ||
          request.contactMethod === null || request.contactValue === null
        ? []
        : [{
            requestId: request.requestId,
            publicServiceId: request.publicServiceId,
            serviceTitle: request.serviceTitle,
            preferredAt: request.preferredAt,
            timezoneOffsetMinutes: request.timezoneOffsetMinutes,
            clientName: request.clientName,
            contactMethod: request.contactMethod,
            contactValue: request.contactValue,
            consentVersion: request.consentVersion,
            consentedAt: request.consentedAt,
            createdAt: request.createdAt,
            status: "pending",
            followUpConsentStatus: request.followUpConsentStatus
          }]);
  }

  async listFollowUpContacts(workspaceId: string, nowSeconds: number): Promise<FollowUpContactRecord[]> {
    if (!Number.isSafeInteger(nowSeconds)) return [];
    const now = nowSeconds * 1_000;
    return [...this.state.bookingRequests.values()].flatMap((request) => {
      if (request.workspaceId !== workspaceId || request.followUpConsentStatus !== "active" ||
          request.serviceId === null ||
          request.clientName === null || request.contactMethod === null || request.contactValue === null ||
          request.followUpExpiresAt === null || Date.parse(request.followUpExpiresAt) <= now) return [];
      const appointment = [...this.state.appointments.values()].find((candidate) =>
        candidate.requestId === request.requestId && candidate.workspaceId === workspaceId && candidate.status === "completed");
      if (appointment?.completedAt === null || appointment === undefined || request.serviceTitle === null) return [];
      return [{
        requestId: request.requestId,
        appointmentId: appointment.appointmentId,
        serviceId: request.serviceId,
        clientName: request.clientName,
        contactMethod: request.contactMethod,
        contactValue: request.contactValue,
        serviceTitle: request.serviceTitle,
        completedAt: appointment.completedAt,
        expiresAt: request.followUpExpiresAt
      }];
    }).sort((left, right) => left.expiresAt.localeCompare(right.expiresAt) || left.requestId.localeCompare(right.requestId));
  }

  async removePendingBookingRequest(workspaceId: string, requestId: string): Promise<boolean> {
    const request = this.state.bookingRequests.get(requestId);
    if (request === undefined || request.workspaceId !== workspaceId || request.status !== "pending") return false;
    this.state.bookingRequests.delete(requestId);
    return true;
  }

  async createAvailabilityWindow(
    workspaceId: string,
    input: AvailabilityWindowInput
  ): Promise<AvailabilityWindowRecord | undefined> {
    if (!this.state.workspaces.has(workspaceId) || !Number.isFinite(Date.parse(input.startsAt)) ||
        !Number.isFinite(Date.parse(input.endsAt)) || Date.parse(input.startsAt) >= Date.parse(input.endsAt)) return undefined;
    const window = {
      windowId: `av-${randomBytes(16).toString("hex")}`,
      workspaceId,
      startsAt: new Date(input.startsAt).toISOString(),
      endsAt: new Date(input.endsAt).toISOString()
    };
    this.state.availabilityWindows.set(window.windowId, window);
    return { windowId: window.windowId, startsAt: window.startsAt, endsAt: window.endsAt };
  }

  async listAvailabilityWindows(workspaceId: string): Promise<AvailabilityWindowRecord[]> {
    return [...this.state.availabilityWindows.values()]
      .filter((window) => window.workspaceId === workspaceId)
      .sort((left, right) => left.startsAt.localeCompare(right.startsAt) || left.windowId.localeCompare(right.windowId))
      .map(({ windowId, startsAt, endsAt }) => ({ windowId, startsAt, endsAt }));
  }

  async removeAvailabilityWindow(workspaceId: string, windowId: string): Promise<boolean> {
    const window = this.state.availabilityWindows.get(windowId);
    if (window === undefined || window.workspaceId !== workspaceId) return false;
    return this.state.availabilityWindows.delete(windowId);
  }

  async listAppointments(workspaceId: string): Promise<AppointmentCalendarRecord[]> {
    return [...this.state.appointments.values()]
      .filter((appointment) => appointment.workspaceId === workspaceId)
      .sort((left, right) => left.startAt.localeCompare(right.startAt) || left.appointmentId.localeCompare(right.appointmentId))
      .map((appointment) => {
        const request = this.state.bookingRequests.get(appointment.requestId);
        const canShowCompletedContact = appointment.status !== "completed" ||
          (request?.followUpConsentStatus === "active" && request.followUpExpiresAt !== null &&
            Date.parse(request.followUpExpiresAt) > Date.now());
        return {
          appointmentId: appointment.appointmentId,
          serviceTitle: appointment.serviceTitle,
          ...(!canShowCompletedContact || appointment.clientName === undefined
            ? {} : { clientName: appointment.clientName }),
          startAt: appointment.startAt,
          endAt: appointment.endAt,
          utcOffsetMinutes: appointment.utcOffsetMinutes,
          status: appointment.status
        };
      });
  }

  async summarizeAppointments(
    workspaceId: string,
    period: AppointmentCalendarPeriod
  ): Promise<AppointmentDailySummaryRecord[]> {
    if (!this.state.workspaces.has(workspaceId)) return [];
    const counts = new Map<string, AppointmentDailySummaryRecord>();
    for (const appointment of this.state.appointments.values()) {
      if (appointment.workspaceId !== workspaceId) continue;
      const instant = Date.parse(appointment.startAt);
      if (!Number.isFinite(instant) || !Number.isInteger(appointment.utcOffsetMinutes)) continue;
      const localDate = new Date(instant + appointment.utcOffsetMinutes * 60_000).toISOString().slice(0, 10);
      if (localDate < period.fromDate || localDate > period.toDate) continue;
      const row = counts.get(localDate) ?? {
        localDate,
        confirmedCount: 0,
        completedCount: 0,
        cancelledCount: 0
      };
      if (appointment.status === "confirmed") row.confirmedCount += 1;
      else if (appointment.status === "completed") row.completedCount += 1;
      else row.cancelledCount += 1;
      counts.set(localDate, row);
    }
    return [...counts.values()].sort((left, right) => left.localDate.localeCompare(right.localDate));
  }

  async listConfirmedAppointmentIntervals(workspaceId: string): Promise<ConfirmedAppointmentInterval[]> {
    return [...this.state.appointments.values()]
      .filter((appointment) => appointment.workspaceId === workspaceId && appointment.status === "confirmed")
      .sort((left, right) => left.startAt.localeCompare(right.startAt) || left.appointmentId.localeCompare(right.appointmentId))
      .map(({ startAt, endAt }) => ({ startAt, endAt }));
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
    return this.transaction(async () => this.confirmBookingRequestInTransaction(workspaceId, requestId, input));
  }

  private async confirmBookingRequestInTransaction(
    workspaceId: string,
    requestId: string,
    input: AppointmentStartInput
  ): Promise<AppointmentConfirmationResult> {
    const request = this.state.bookingRequests.get(requestId);
    if (request === undefined || request.workspaceId !== workspaceId || request.status !== "pending") {
      return { status: "not_found" };
    }
    const service = request.serviceId === null ? undefined : this.state.services.get(request.serviceId);
    if (service === undefined || service.workspaceId !== workspaceId || !service.isActive ||
        request.serviceTitle === null || request.clientName === null) return { status: "unavailable" };

    const startMs = Date.parse(input.startAt);
    const endAt = new Date(startMs + service.durationMinutes * 60_000).toISOString();
    const endMs = Date.parse(endAt);
    const contained = [...this.state.availabilityWindows.values()].some((window) =>
      window.workspaceId === workspaceId && Date.parse(window.startsAt) <= startMs && Date.parse(window.endsAt) >= endMs);
    if (!contained) return { status: "unavailable" };
    const overlap = [...this.state.appointments.values()].some((appointment) =>
      appointment.workspaceId === workspaceId && appointment.status === "confirmed" &&
      Date.parse(appointment.startAt) < endMs && Date.parse(appointment.endAt) > startMs);
    if (overlap || [...this.state.appointments.values()].some((appointment) => appointment.requestId === requestId)) {
      return { status: "unavailable" };
    }

    const appointment: StoredAppointment = {
      appointmentId: `ap-${randomBytes(16).toString("hex")}`,
      workspaceId,
      requestId,
      serviceTitle: service.title,
      clientName: request.clientName,
      startAt: new Date(startMs).toISOString(),
      endAt,
      utcOffsetMinutes: input.utcOffsetMinutes,
      status: "confirmed",
      cancelledAt: null,
      completedAt: null
    };
    this.state.appointments.set(appointment.appointmentId, appointment);
    request.status = "confirmed";
    await this.enqueueWorkspaceEvent({
      workspaceId,
      eventType: "appointment.confirmed",
      aggregateId: appointment.appointmentId
    });
    return {
      status: "confirmed",
      appointment: {
        appointmentId: appointment.appointmentId,
        serviceTitle: appointment.serviceTitle,
        clientName: request.clientName,
        startAt: appointment.startAt,
        endAt: appointment.endAt,
        utcOffsetMinutes: appointment.utcOffsetMinutes,
        status: appointment.status
      }
    };
  }

  async cancelAppointment(workspaceId: string, appointmentId: string, cancelledAt: string): Promise<boolean> {
    if (!APPOINTMENT_ID_PATTERN.test(appointmentId) || !Number.isFinite(Date.parse(cancelledAt))) return false;
    return this.transaction(async () => {
      const appointment = this.state.appointments.get(appointmentId);
      if (appointment === undefined || appointment.workspaceId !== workspaceId || appointment.status !== "confirmed") {
        return false;
      }
      appointment.status = "cancelled";
      appointment.cancelledAt = new Date(cancelledAt).toISOString();
      delete appointment.clientName;
      const request = this.state.bookingRequests.get(appointment.requestId);
      if (request !== undefined) {
        this.clearBookingIdentity(request);
        if (request.followUpConsentStatus === "active") {
          request.followUpConsentStatus = "revoked";
          request.followUpRevokedAt = appointment.cancelledAt;
          request.followUpExpiresAt = null;
        }
      }
      await this.enqueueWorkspaceEvent({
        workspaceId,
        eventType: "appointment.cancelled",
        aggregateId: appointmentId
      });
      return true;
    });
  }

  async completeAppointment(
    workspaceId: string,
    appointmentId: string,
    completedAt: string
  ): Promise<AppointmentCompletionResult> {
    if (!APPOINTMENT_ID_PATTERN.test(appointmentId) || !Number.isFinite(Date.parse(completedAt))) {
      return { status: "not_found" };
    }
    return this.transaction(async () => {
      const appointment = this.state.appointments.get(appointmentId);
      if (appointment === undefined || appointment.workspaceId !== workspaceId || appointment.status !== "confirmed") {
        return { status: "not_found" };
      }
      const completedAtIso = new Date(completedAt).toISOString();
      if (Date.parse(appointment.endAt) > Date.parse(completedAtIso)) return { status: "not_ended" };
      appointment.status = "completed";
      appointment.completedAt = completedAtIso;
      const request = this.state.bookingRequests.get(appointment.requestId);
      if (request !== undefined && request.followUpConsentStatus === "active" &&
          request.clientName !== null && request.contactValue !== null) {
        const expiresAt = followUpExpiryAfterVisit(appointment.endAt);
        if (expiresAt === undefined || Date.parse(expiresAt) <= Date.parse(completedAtIso)) {
          request.followUpConsentStatus = "expired";
          request.followUpExpiresAt = expiresAt ?? completedAtIso;
          this.clearBookingIdentity(request);
          delete appointment.clientName;
        } else {
          request.followUpExpiresAt = expiresAt;
        }
      } else if (request !== undefined) {
        this.clearBookingIdentity(request);
        delete appointment.clientName;
      }
      await this.enqueueWorkspaceEvent({
        workspaceId,
        eventType: "appointment.completed",
        aggregateId: appointmentId
      });
      return {
        status: "completed",
        appointment: {
          appointmentId: appointment.appointmentId,
          serviceTitle: appointment.serviceTitle,
          ...(appointment.clientName === undefined ? {} : { clientName: appointment.clientName }),
          startAt: appointment.startAt,
          endAt: appointment.endAt,
          utcOffsetMinutes: appointment.utcOffsetMinutes,
          status: appointment.status
        }
      };
    });
  }

  async revokeBookingFollowUpConsent(tokenHash: string, revokedAtSeconds: number): Promise<boolean> {
    if (!/^[a-f0-9]{64}$/.test(tokenHash) || !Number.isSafeInteger(revokedAtSeconds)) return false;
    const request = [...this.state.bookingRequests.values()].find((candidate) =>
      candidate.revocationTokenHash === tokenHash &&
      (candidate.status === "pending" || candidate.status === "confirmed"));
    if (request === undefined || request.followUpConsentStatus !== "active") return false;
    request.followUpConsentStatus = "revoked";
    request.followUpRevokedAt = new Date(revokedAtSeconds * 1_000).toISOString();
    request.followUpExpiresAt = null;
    const appointment = [...this.state.appointments.values()].find((candidate) => candidate.requestId === request.requestId);
    if (appointment?.status === "completed") {
      this.clearBookingIdentity(request);
      delete appointment.clientName;
    }
    return true;
  }

  async expireFollowUpContactData(nowSeconds: number): Promise<number> {
    if (!Number.isSafeInteger(nowSeconds)) return 0;
    const cutoff = nowSeconds * 1_000;
    let expired = 0;
    for (const request of this.state.bookingRequests.values()) {
      if (request.followUpConsentStatus !== "active" || request.followUpExpiresAt === null ||
          Date.parse(request.followUpExpiresAt) > cutoff) continue;
      request.followUpConsentStatus = "expired";
      this.clearBookingIdentity(request);
      for (const appointment of this.state.appointments.values()) {
        if (appointment.requestId === request.requestId) delete appointment.clientName;
      }
      expired += 1;
    }
    return expired;
  }

  private clearBookingIdentity(request: StoredBookingRequest): void {
    request.clientName = null;
    request.contactMethod = null;
    request.contactValue = null;
  }

  async revokeBookingRequest(tokenHash: string, revokedAtSeconds: number): Promise<boolean> {
    if (!/^[a-f0-9]{64}$/.test(tokenHash) || !Number.isSafeInteger(revokedAtSeconds)) return false;
    const request = [...this.state.bookingRequests.values()].find((candidate) =>
      candidate.revocationTokenHash === tokenHash &&
      (candidate.status === "pending" || candidate.status === "confirmed"));
    if (request === undefined) return false;
    request.serviceId = null;
    request.publicServiceId = null;
    request.serviceTitle = null;
    request.preferredAt = null;
    request.timezoneOffsetMinutes = null;
    request.clientName = null;
    request.contactMethod = null;
    request.contactValue = null;
    request.revocationTokenHash = null;
    request.status = "revoked";
    request.revokedAt = new Date(revokedAtSeconds * 1_000).toISOString();
    if (request.followUpConsentStatus === "active") {
      request.followUpConsentStatus = "revoked";
      request.followUpRevokedAt = request.revokedAt;
      request.followUpExpiresAt = null;
    }
    for (const appointment of this.state.appointments.values()) {
      if (appointment.requestId === request.requestId) delete appointment.clientName;
    }
    return true;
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

  async applyBusinessConnectionUpdate(
    connectionId: string,
    telegramUserId: string,
    enabled: boolean,
    updateId: number,
    receivedAtSeconds: number
  ): Promise<{ workspaceId: string; applied: boolean } | undefined> {
    if (!isValidTelegramBusinessConnectionId(connectionId)) return undefined;
    const workspaceId = this.state.workspaceByOwner.get(telegramUserId);
    if (workspaceId === undefined) return undefined;

    const current = this.state.connectionById.get(connectionId);
    if (current !== undefined &&
        (current.telegramUserId !== telegramUserId || current.workspaceId !== workspaceId)) return undefined;

    const receivedAtMilliseconds = receivedAtSeconds * 1_000;
    const canApply = current === undefined || updateId > current.lastUpdateId ||
      receivedAtMilliseconds - current.updatedAtMilliseconds >= 7 * 24 * 60 * 60 * 1_000;
    if (!canApply) return { workspaceId, applied: false };

    this.state.connectionById.set(connectionId, {
      telegramUserId,
      workspaceId,
      enabled,
      lastUpdateId: updateId,
      updatedAtMilliseconds: receivedAtMilliseconds
    });
    if (!enabled) {
      for (const [key, consent] of this.state.businessChatAiConsents) {
        if (consent.connectionId !== connectionId) continue;
        this.state.businessChatAiConsents.delete(key);
        for (const [suggestionId, suggestion] of this.state.businessChatAiSuggestions) {
          if (suggestion.connectionId === connectionId && suggestion.chatHash === consent.chatHash) {
            this.state.businessChatAiSuggestions.delete(suggestionId);
          }
        }
      }
      for (const [key, command] of this.state.businessChatAiConsentCommands) {
        if (command.connectionId === connectionId) this.state.businessChatAiConsentCommands.delete(key);
      }
    }
    return { workspaceId, applied: true };
  }

  async tenantForEnabledConnection(connectionId: string): Promise<string | undefined> {
    const current = this.state.connectionById.get(connectionId);
    return current?.enabled === true ? current.workspaceId : undefined;
  }

  async ownerForEnabledConnection(connectionId: string): Promise<string | undefined> {
    const current = this.state.connectionById.get(connectionId);
    return current?.enabled === true ? current.telegramUserId : undefined;
  }

  async hasEnabledConnectionForWorkspace(workspaceId: string): Promise<boolean> {
    return [...this.state.connectionById.values()].some((connection) =>
      connection.enabled && connection.workspaceId === workspaceId
    );
  }

  async latestBusinessConnectionForWorkspace(workspaceId: string): Promise<{
    connectionId: string;
    telegramUserId: string;
    enabled: boolean;
  } | undefined> {
    let latest: { connectionId: string; record: ConnectionRecord } | undefined;
    for (const [connectionId, record] of this.state.connectionById) {
      if (record.workspaceId !== workspaceId) continue;
      if (latest === undefined || record.updatedAtMilliseconds > latest.record.updatedAtMilliseconds) {
        latest = { connectionId, record };
      }
    }
    if (latest === undefined) return undefined;
    return {
      connectionId: latest.connectionId,
      telegramUserId: latest.record.telegramUserId,
      enabled: latest.record.enabled
    };
  }

  async claimProcessedUpdate(
    updateId: number,
    eventType: TelegramEventType,
    connectionId: string
  ): Promise<boolean> {
    if (!Number.isSafeInteger(updateId) || updateId < 0) return false;
    const now = Date.now();
    for (const [processedId, record] of this.state.processedUpdates) {
      if (record.processedAtMilliseconds <= now - PROCESSED_UPDATE_TTL_MILLISECONDS) {
        this.state.processedUpdates.delete(processedId);
      }
    }
    if (this.state.processedUpdates.has(updateId)) return false;
    this.state.processedUpdates.set(updateId, { eventType, connectionId, processedAtMilliseconds: now });
    return true;
  }

  async forgetProcessedUpdate(updateId: number): Promise<void> {
    this.state.processedUpdates.delete(updateId);
  }

  async claimBusinessChatAiConsentCommand(
    workspaceId: string,
    connectionId: string,
    chatHash: string,
    messageId: number,
    nowSeconds: number
  ): Promise<boolean> {
    if (!Number.isSafeInteger(messageId) || messageId < 1 || !Number.isSafeInteger(nowSeconds) || nowSeconds < 0 ||
        !BUSINESS_CHAT_HASH_PATTERN.test(chatHash)) return false;
    const connection = this.state.connectionById.get(connectionId);
    if (connection?.enabled !== true || connection.workspaceId !== workspaceId) return false;
    const key = businessChatAiConsentKey(workspaceId, connectionId, chatHash);
    const current = this.state.businessChatAiConsentCommands.get(key);
    if (current !== undefined && current.expiresAtSeconds > nowSeconds && messageId <= current.lastMessageId) return false;
    this.state.businessChatAiConsentCommands.set(key, {
      connectionId,
      lastMessageId: messageId,
      expiresAtSeconds: nowSeconds + BUSINESS_CHAT_AI_COMMAND_TTL_SECONDS
    });
    return true;
  }

  async grantBusinessChatAiConsent(workspaceId: string, record: BusinessChatAiConsentRecord): Promise<void> {
    const connection = this.state.connectionById.get(record.connectionId);
    if (!this.state.workspaces.has(workspaceId) || connection?.enabled !== true ||
        connection.workspaceId !== workspaceId || !BUSINESS_CHAT_HASH_PATTERN.test(record.chatHash) ||
        !BUSINESS_CHAT_AI_PROVIDER_SET.has(record.provider) || record.clientLabel.length > 100 ||
        !Number.isSafeInteger(record.grantedMessageId) || record.grantedMessageId < 1 ||
        !Number.isFinite(Date.parse(record.grantedAt)) || !Number.isFinite(Date.parse(record.expiresAt)) ||
        Date.parse(record.expiresAt) <= Date.parse(record.grantedAt)) return;
    const key = businessChatAiConsentKey(workspaceId, record.connectionId, record.chatHash);
    const current = this.state.businessChatAiConsents.get(key);
    if (current !== undefined && current.grantedMessageId >= record.grantedMessageId) return;
    this.state.businessChatAiConsents.set(key, { ...record });
  }

  async activeBusinessChatAiConsent(
    workspaceId: string,
    connectionId: string,
    chatHash: string,
    nowSeconds: number
  ): Promise<BusinessChatAiConsentRecord | undefined> {
    if (!Number.isSafeInteger(nowSeconds) || !BUSINESS_CHAT_HASH_PATTERN.test(chatHash)) return undefined;
    const connection = this.state.connectionById.get(connectionId);
    if (connection?.enabled !== true || connection.workspaceId !== workspaceId) return undefined;
    const key = businessChatAiConsentKey(workspaceId, connectionId, chatHash);
    const record = this.state.businessChatAiConsents.get(key);
    if (record === undefined || Date.parse(record.expiresAt) <= nowSeconds * 1_000) return undefined;
    return { ...record };
  }

  async revokeBusinessChatAiConsent(workspaceId: string, connectionId: string, chatHash: string): Promise<boolean> {
    if (!BUSINESS_CHAT_HASH_PATTERN.test(chatHash)) return false;
    if (this.state.connectionById.get(connectionId)?.workspaceId !== workspaceId) return false;
    const key = businessChatAiConsentKey(workspaceId, connectionId, chatHash);
    const removed = this.state.businessChatAiConsents.delete(key);
    for (const [suggestionId, suggestion] of this.state.businessChatAiSuggestions) {
      if (suggestion.connectionId === connectionId && suggestion.chatHash === chatHash) {
        this.state.businessChatAiSuggestions.delete(suggestionId);
      }
    }
    return removed;
  }

  async createPendingBusinessChatAiSuggestion(
    workspaceId: string,
    input: BusinessChatAiSuggestionInput
  ): Promise<string | undefined> {
    if (!this.state.workspaces.has(workspaceId) || !BUSINESS_CHAT_HASH_PATTERN.test(input.chatHash) ||
        !BUSINESS_CHAT_HASH_PATTERN.test(input.sourceFingerprint) ||
        !BUSINESS_CHAT_AI_PROVIDER_SET.has(input.provider) || !Number.isSafeInteger(input.sourceMessageId) ||
        input.sourceMessageId < 1 ||
        !Number.isSafeInteger(input.createdAtSeconds) ||
        !Number.isFinite(Date.parse(input.expiresAt))) return undefined;
    const connection = this.state.connectionById.get(input.connectionId);
    if (connection?.enabled !== true || connection.workspaceId !== workspaceId) return undefined;
    const consent = this.state.businessChatAiConsents.get(
      businessChatAiConsentKey(workspaceId, input.connectionId, input.chatHash)
    );
    const createdAtMilliseconds = input.createdAtSeconds * 1_000;
    if (consent === undefined || consent.provider !== input.provider || input.sourceMessageId <= consent.grantedMessageId ||
        Date.parse(consent.expiresAt) <= createdAtMilliseconds ||
        Date.parse(input.expiresAt) > Date.parse(consent.expiresAt)) return undefined;
    const duplicate = [...this.state.businessChatAiSuggestions.values()].some((suggestion) =>
      suggestion.connectionId === input.connectionId && suggestion.chatHash === input.chatHash &&
      suggestion.sourceMessageId === input.sourceMessageId);
    if (duplicate) return undefined;
    const suggestionId = String(this.state.nextBusinessChatAiSuggestionId);
    this.state.nextBusinessChatAiSuggestionId += 1;
    this.state.businessChatAiSuggestions.set(suggestionId, {
      ...input,
      suggestionId,
      sourceState: "current",
      status: "pending",
      serviceRequest: null,
      agreedPrice: null,
      bookingStatus: null,
      createdAt: new Date(createdAtMilliseconds).toISOString()
    });
    return suggestionId;
  }

  async completeBusinessChatAiSuggestion(
    workspaceId: string,
    suggestionId: string,
    nowSeconds: number,
    result: BusinessChatAiSuggestion
  ): Promise<boolean> {
    if (!Number.isSafeInteger(nowSeconds)) return false;
    const current = this.state.businessChatAiSuggestions.get(suggestionId);
    if (current === undefined || current.status !== "pending" || current.sourceState !== "current" ||
        this.state.connectionById.get(current.connectionId)?.workspaceId !== workspaceId ||
        Date.parse(current.expiresAt) <= nowSeconds * 1_000) return false;
    const consent = await this.activeBusinessChatAiConsent(
      workspaceId, current.connectionId, current.chatHash, nowSeconds
    );
    if (consent === undefined || consent.provider !== current.provider ||
        current.sourceMessageId <= consent.grantedMessageId) return false;
    Object.assign(current, result, { status: "ready" });
    return true;
  }

  async markBusinessChatAiSuggestionUnavailable(workspaceId: string, suggestionId: string): Promise<boolean> {
    const current = this.state.businessChatAiSuggestions.get(suggestionId);
    if (current === undefined || current.status !== "pending" || current.sourceState !== "current" ||
        this.state.connectionById.get(current.connectionId)?.workspaceId !== workspaceId) return false;
    const consent = this.state.businessChatAiConsents.get(
      businessChatAiConsentKey(workspaceId, current.connectionId, current.chatHash)
    );
    if (consent === undefined || consent.provider !== current.provider ||
        current.sourceMessageId <= consent.grantedMessageId) return false;
    current.status = "unavailable";
    return true;
  }

  async listBusinessChatAiSuggestions(
    workspaceId: string,
    nowSeconds: number
  ): Promise<BusinessChatAiSuggestionRecord[]> {
    if (!Number.isSafeInteger(nowSeconds)) return [];
    return [...this.state.businessChatAiSuggestions.values()]
      .filter((suggestion) => {
        const connection = this.state.connectionById.get(suggestion.connectionId);
        return connection?.enabled === true && connection.workspaceId === workspaceId &&
          Date.parse(suggestion.expiresAt) > nowSeconds * 1_000;
      })
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt) ||
        right.suggestionId.localeCompare(left.suggestionId))
      .map((suggestion) => ({ ...suggestion }));
  }

  async removeBusinessChatAiSuggestion(workspaceId: string, suggestionId: string): Promise<boolean> {
    const current = this.state.businessChatAiSuggestions.get(suggestionId);
    if (current === undefined || this.state.connectionById.get(current.connectionId)?.workspaceId !== workspaceId) {
      return false;
    }
    return this.state.businessChatAiSuggestions.delete(suggestionId);
  }

  async markBusinessChatAiSuggestionsStaleByMessages(
    workspaceId: string,
    connectionId: string,
    chatHash: string,
    messageIds: number[]
  ): Promise<number> {
    const connection = this.state.connectionById.get(connectionId);
    if (connection?.workspaceId !== workspaceId || !BUSINESS_CHAT_HASH_PATTERN.test(chatHash)) return 0;
    const ids = new Set(messageIds);
    let marked = 0;
    for (const suggestion of this.state.businessChatAiSuggestions.values()) {
      if (suggestion.connectionId === connectionId && suggestion.chatHash === chatHash &&
          ids.has(suggestion.sourceMessageId) && suggestion.sourceState === "current") {
        suggestion.sourceState = "stale";
        suggestion.sourceFingerprint = null;
        suggestion.clientLabel = "Telegram client";
        suggestion.status = "unavailable";
        suggestion.serviceRequest = null;
        suggestion.agreedPrice = null;
        suggestion.bookingStatus = null;
        marked += 1;
      }
    }
    return marked;
  }

  async expireBusinessChatAiData(nowSeconds: number): Promise<number> {
    if (!Number.isSafeInteger(nowSeconds)) return 0;
    const cutoff = nowSeconds * 1_000;
    let removed = 0;
    for (const [key, command] of this.state.businessChatAiConsentCommands) {
      if (command.expiresAtSeconds <= nowSeconds) {
        this.state.businessChatAiConsentCommands.delete(key);
        removed += 1;
      }
    }
    for (const [key, consent] of this.state.businessChatAiConsents) {
      if (Date.parse(consent.expiresAt) > cutoff) continue;
      this.state.businessChatAiConsents.delete(key);
      for (const [suggestionId, suggestion] of this.state.businessChatAiSuggestions) {
        if (suggestion.connectionId === consent.connectionId && suggestion.chatHash === consent.chatHash) {
          this.state.businessChatAiSuggestions.delete(suggestionId);
          removed += 1;
        }
      }
    }
    for (const [suggestionId, suggestion] of this.state.businessChatAiSuggestions) {
      if (Date.parse(suggestion.expiresAt) <= cutoff) {
        this.state.businessChatAiSuggestions.delete(suggestionId);
        removed += 1;
      } else if (suggestion.status === "pending" && Date.parse(suggestion.createdAt) + 5 * 60 * 1_000 <= cutoff) {
        suggestion.status = "unavailable";
      }
    }
    return removed;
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

  async claimWorkspaceEvents(
    nowSeconds: number,
    limit: number,
    leaseSeconds: number
  ): Promise<WorkspaceEventRecord[]> {
    if (!Number.isSafeInteger(nowSeconds) || nowSeconds < 0 || !Number.isInteger(limit) || limit < 1 || limit > 100 ||
        !Number.isInteger(leaseSeconds) || leaseSeconds < 10 || leaseSeconds > 300) return [];
    for (const event of this.state.workspaceEvents.values()) {
      if (event.status === "processing" && event.leaseUntilSeconds !== null &&
          event.leaseUntilSeconds <= nowSeconds && event.attempts >= WORKSPACE_EVENT_ATTEMPT_LIMIT) {
        event.status = "dead";
        event.leaseUntilSeconds = null;
        event.lastErrorCode = "handler_failed";
      }
    }
    const candidates = [...this.state.workspaceEvents.values()]
      .filter((event) => (event.status === "pending" && event.availableAtSeconds <= nowSeconds) ||
        (event.status === "processing" && event.leaseUntilSeconds !== null &&
          event.leaseUntilSeconds <= nowSeconds && event.attempts < WORKSPACE_EVENT_ATTEMPT_LIMIT))
      .sort((left, right) => left.availableAtSeconds - right.availableAtSeconds ||
        left.createdAtSeconds - right.createdAtSeconds || left.eventId.localeCompare(right.eventId))
      .slice(0, limit);
    return candidates.map((event) => {
      event.status = "processing";
      event.attempts += 1;
      event.leaseUntilSeconds = nowSeconds + leaseSeconds;
      event.lastErrorCode = null;
      return {
        eventId: event.eventId,
        workspaceId: event.workspaceId,
        eventType: event.eventType,
        aggregateId: event.aggregateId,
        attempts: event.attempts
      };
    });
  }

  async processClaimedWorkspaceEvent(
    event: WorkspaceEventRecord,
    leaseSeconds: number,
    clockSeconds: () => number,
    operation: (session: TenantRepositorySession, nowSeconds: number) => Promise<void>
  ): Promise<WorkspaceEventProcessResult> {
    if (!WORKSPACE_ID_PATTERN.test(event.workspaceId) || !/^evt-[a-f0-9]{32}$/.test(event.eventId) ||
        !Number.isInteger(event.attempts) || event.attempts < 1 || event.attempts > WORKSPACE_EVENT_ATTEMPT_LIMIT ||
        !Number.isInteger(leaseSeconds) || leaseSeconds < 10 || leaseSeconds > 300) {
      throw new Error("Invalid claimed workspace event");
    }
    return this.withWorkspaceEventLock(event.workspaceId, async () => {
      const current = this.state.workspaceEvents.get(event.eventId);
      if (current === undefined || current.workspaceId !== event.workspaceId || current.status !== "processing" ||
          current.attempts !== event.attempts) return "stale";

      const startedAt = clockSeconds();
      if (!Number.isSafeInteger(startedAt) || startedAt < 0) throw new Error("Invalid workspace event clock");
      const previousLeaseUntil = current.leaseUntilSeconds;
      const previousSnapshot = this.state.ownerAttentionSnapshots.get(event.workspaceId);
      const restoreSnapshot = () => {
        if (previousSnapshot === undefined) this.state.ownerAttentionSnapshots.delete(event.workspaceId);
        else this.state.ownerAttentionSnapshots.set(event.workspaceId, {
          ...previousSnapshot,
          items: previousSnapshot.items.map((item) => ({ ...item }))
        });
      };
      current.leaseUntilSeconds = startedAt + leaseSeconds;
      try {
        await operation(this, startedAt);
        const latest = this.state.workspaceEvents.get(event.eventId);
        if (latest === undefined || latest.workspaceId !== event.workspaceId || latest.status !== "processing" ||
            latest.attempts !== event.attempts) {
          restoreSnapshot();
          return "stale";
        }
        const completedAt = clockSeconds();
        if (!Number.isSafeInteger(completedAt) || completedAt < 0) throw new Error("Invalid workspace event clock");
        latest.status = "completed";
        latest.leaseUntilSeconds = null;
        latest.completedAtSeconds = completedAt;
        latest.lastErrorCode = null;
        return "completed";
      } catch (error) {
        const latest = this.state.workspaceEvents.get(event.eventId);
        if (latest !== undefined && latest.attempts === event.attempts && latest.status === "processing") {
          latest.leaseUntilSeconds = previousLeaseUntil;
        }
        restoreSnapshot();
        throw error;
      }
    });
  }

  async completeWorkspaceEvent(
    workspaceId: string,
    eventId: string,
    attempts: number,
    nowSeconds: number
  ): Promise<boolean> {
    if (!WORKSPACE_ID_PATTERN.test(workspaceId) || !/^evt-[a-f0-9]{32}$/.test(eventId) ||
        !Number.isInteger(attempts) || attempts < 1 || attempts > WORKSPACE_EVENT_ATTEMPT_LIMIT ||
        !Number.isSafeInteger(nowSeconds) || nowSeconds < 0) return false;
    const event = this.state.workspaceEvents.get(eventId);
    if (event === undefined || event.workspaceId !== workspaceId || event.status !== "processing" ||
        event.attempts !== attempts) return false;
    event.status = "completed";
    event.leaseUntilSeconds = null;
    event.completedAtSeconds = nowSeconds;
    event.lastErrorCode = null;
    return true;
  }

  async retryWorkspaceEvent(
    workspaceId: string,
    eventId: string,
    attempts: number,
    nowSeconds: number,
    failureCode: WorkspaceEventFailureCode
  ): Promise<WorkspaceEventRetryResult> {
    if (!WORKSPACE_ID_PATTERN.test(workspaceId) || !/^evt-[a-f0-9]{32}$/.test(eventId) ||
        !Number.isInteger(attempts) || attempts < 1 || attempts > WORKSPACE_EVENT_ATTEMPT_LIMIT ||
        !Number.isSafeInteger(nowSeconds) || nowSeconds < 0 ||
        !["handler_failed", "unsupported_event"].includes(failureCode)) return "not_found";
    const event = this.state.workspaceEvents.get(eventId);
    if (event === undefined || event.workspaceId !== workspaceId || event.status !== "processing" ||
        event.attempts !== attempts) return "not_found";
    event.lastErrorCode = failureCode;
    event.leaseUntilSeconds = null;
    if (event.attempts >= WORKSPACE_EVENT_ATTEMPT_LIMIT) {
      event.status = "dead";
      return "dead";
    }
    event.status = "pending";
    event.availableAtSeconds = nowSeconds + Math.min(3_600, 15 * (2 ** Math.max(0, event.attempts - 1)));
    return "retry_scheduled";
  }

  async reserveAiUsage(input: AiUsageReservationInput): Promise<AiUsageReservationResult> {
    if (!this.state.workspaces.has(input.workspaceId)) throw new Error("AI usage workspace is missing");
    if ([...this.state.aiUsageEvents.values()].some((event) =>
      event.workspaceId === input.workspaceId && event.idempotencyKeyHash === input.idempotencyKeyHash
    )) return "duplicate";

    let global = this.state.aiUsageGlobalMonths.get(input.periodStart);
    if (global === undefined) {
      global = {
        policyHash: input.policyHash,
        monthlyLimitMicroUsd: input.globalMonthlyLimitMicroUsd,
        spentMicroUsd: "0",
        reservedMicroUsd: "0",
        requestCount: 0
      };
      this.state.aiUsageGlobalMonths.set(input.periodStart, global);
    }
    if (global.policyHash !== input.policyHash || global.monthlyLimitMicroUsd !== input.globalMonthlyLimitMicroUsd) {
      return "policy_changed";
    }

    const workspaceKey = `${input.workspaceId}\n${input.periodStart}`;
    let workspace = this.state.aiUsageWorkspaceMonths.get(workspaceKey);
    if (workspace === undefined) {
      workspace = {
        policyHash: input.policyHash,
        monthlyLimitMicroUsd: input.workspaceMonthlyLimitMicroUsd,
        spentMicroUsd: "0",
        reservedMicroUsd: "0",
        requestCount: 0
      };
      this.state.aiUsageWorkspaceMonths.set(workspaceKey, workspace);
    }
    if (workspace.policyHash !== input.policyHash ||
        workspace.monthlyLimitMicroUsd !== input.workspaceMonthlyLimitMicroUsd) return "policy_changed";

    const reserved = BigInt(input.reservedMicroUsd);
    if (BigInt(global.spentMicroUsd) + BigInt(global.reservedMicroUsd) + reserved >
        BigInt(input.globalMonthlyLimitMicroUsd) ||
        BigInt(workspace.spentMicroUsd) + BigInt(workspace.reservedMicroUsd) + reserved >
        BigInt(input.workspaceMonthlyLimitMicroUsd)) return "budget_exceeded";

    this.state.aiUsageEvents.set(input.requestId, {
      workspaceId: input.workspaceId,
      periodStart: input.periodStart,
      idempotencyKeyHash: input.idempotencyKeyHash,
      reservedMicroUsd: input.reservedMicroUsd,
      status: "reserved"
    });
    global.reservedMicroUsd = (BigInt(global.reservedMicroUsd) + reserved).toString();
    global.requestCount += 1;
    workspace.reservedMicroUsd = (BigInt(workspace.reservedMicroUsd) + reserved).toString();
    workspace.requestCount += 1;
    return "reserved";
  }

  async settleAiUsage(input: {
    requestId: string;
    actualMicroUsd: string;
    inputTokens: number;
    outputTokens: number;
    finalizedAt: string;
  }): Promise<void> {
    const event = this.state.aiUsageEvents.get(input.requestId);
    if (event === undefined) throw new Error("AI usage reservation is missing");
    if (event.status !== "reserved") return;
    const global = this.state.aiUsageGlobalMonths.get(event.periodStart);
    const workspace = this.state.aiUsageWorkspaceMonths.get(`${event.workspaceId}\n${event.periodStart}`);
    if (global === undefined || workspace === undefined) throw new Error("AI usage counters are missing");
    global.reservedMicroUsd = (BigInt(global.reservedMicroUsd) - BigInt(event.reservedMicroUsd)).toString();
    global.spentMicroUsd = (BigInt(global.spentMicroUsd) + BigInt(input.actualMicroUsd)).toString();
    workspace.reservedMicroUsd = (BigInt(workspace.reservedMicroUsd) - BigInt(event.reservedMicroUsd)).toString();
    workspace.spentMicroUsd = (BigInt(workspace.spentMicroUsd) + BigInt(input.actualMicroUsd)).toString();
    event.status = "completed";
  }

  async cancelAiUsageReservation(requestId: string, _finalizedAt: string): Promise<void> {
    const event = this.state.aiUsageEvents.get(requestId);
    if (event === undefined) throw new Error("AI usage reservation is missing");
    if (event.status !== "reserved") return;
    const global = this.state.aiUsageGlobalMonths.get(event.periodStart);
    const workspace = this.state.aiUsageWorkspaceMonths.get(`${event.workspaceId}\n${event.periodStart}`);
    if (global === undefined || workspace === undefined) throw new Error("AI usage counters are missing");
    global.reservedMicroUsd = (BigInt(global.reservedMicroUsd) - BigInt(event.reservedMicroUsd)).toString();
    global.requestCount -= 1;
    workspace.reservedMicroUsd = (BigInt(workspace.reservedMicroUsd) - BigInt(event.reservedMicroUsd)).toString();
    workspace.requestCount -= 1;
    event.status = "completed";
  }

  async markAiUsageUncertain(requestId: string, _finalizedAt: string): Promise<void> {
    const event = this.state.aiUsageEvents.get(requestId);
    if (event === undefined) throw new Error("AI usage reservation is missing");
    if (event.status !== "reserved") return;
    const global = this.state.aiUsageGlobalMonths.get(event.periodStart);
    const workspace = this.state.aiUsageWorkspaceMonths.get(`${event.workspaceId}\n${event.periodStart}`);
    if (global === undefined || workspace === undefined) throw new Error("AI usage counters are missing");
    global.reservedMicroUsd = (BigInt(global.reservedMicroUsd) - BigInt(event.reservedMicroUsd)).toString();
    global.spentMicroUsd = (BigInt(global.spentMicroUsd) + BigInt(event.reservedMicroUsd)).toString();
    workspace.reservedMicroUsd = (BigInt(workspace.reservedMicroUsd) - BigInt(event.reservedMicroUsd)).toString();
    workspace.spentMicroUsd = (BigInt(workspace.spentMicroUsd) + BigInt(event.reservedMicroUsd)).toString();
    event.status = "uncertain";
  }

  async workspaceAiUsageForPeriod(workspaceId: string, periodStart: string): Promise<AiUsageWorkspacePeriod> {
    if (!this.state.workspaces.has(workspaceId)) throw new Error("AI usage workspace is missing");
    const period = this.state.aiUsageWorkspaceMonths.get(`${workspaceId}\n${periodStart}`);
    return period === undefined
      ? { periodStart, spentMicroUsd: "0", reservedMicroUsd: "0", requestCount: 0 }
      : {
        periodStart,
        spentMicroUsd: period.spentMicroUsd,
        reservedMicroUsd: period.reservedMicroUsd,
        requestCount: period.requestCount
      };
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
