import type { PublicService, ServiceInput, ServicePatch, ServiceRecord } from "./catalog.ts";
import type { ClientInput, ClientListOptions, ClientRecord } from "./clients.ts";
import type { ClientNoteInput, ClientNoteListOptions, ClientNoteRecord } from "./client-notes.ts";
import type { AiUsageRepository } from "./ai-usage.ts";
import type { OwnerAttentionSummary } from "./owner-attention.ts";
import type {
  BusinessChatAiConsentRecord,
  BusinessChatAiSuggestionInput,
  BusinessChatAiSuggestionRecord
} from "./business-chat.ts";
import type { BusinessChatAiSuggestion } from "./assistant.ts";
import type { BookingRequestInput, BookingRequestOwnerRecord, FollowUpContactRecord } from "./booking-requests.ts";
import type {
  AppointmentCalendarPeriod,
  AppointmentCalendarRecord,
  AppointmentConfirmationResult,
  AppointmentCompletionResult,
  AppointmentDailySummaryRecord,
  ConfirmedAppointmentInterval,
  AppointmentStartInput,
  AvailabilityWindowInput,
  AvailabilityWindowRecord
} from "./appointments.ts";
import type {
  MarketingBrandProfile,
  MarketingBrandProfileInput,
  MarketingCampaignFeedback,
  MarketingCampaignFeedbackInput,
  MarketingCampaignInput,
  MarketingCampaignListOptions,
  MarketingCampaignRecord
} from "./marketing.ts";
import type {
  LedgerEntryInput,
  LedgerEntryListOptions,
  LedgerEntryPatch,
  LedgerEntryRecord,
  LedgerPeriod,
  LedgerSummaryRecord
} from "./ledger.ts";

export type TelegramEventType =
  | "business_connection"
  | "business_message"
  | "edited_business_message"
  | "deleted_business_messages";

export type WorkspaceEventType =
  | "booking_request.created"
  | "appointment.confirmed"
  | "appointment.cancelled"
  | "appointment.completed";

export interface WorkspaceEventInput {
  workspaceId: string;
  eventType: WorkspaceEventType;
  aggregateId: string;
}

export interface WorkspaceEventRecord extends WorkspaceEventInput {
  eventId: string;
  attempts: number;
}

export type WorkspaceEventProcessResult = "completed" | "stale";

export type WorkspaceEventRetryResult = "retry_scheduled" | "dead" | "not_found";

export type WorkspaceEventFailureCode = "handler_failed" | "unsupported_event";

export interface WorkspaceEventEnqueueRepository {
  enqueueWorkspaceEvent(input: WorkspaceEventInput): Promise<boolean>;
}

export interface OwnerAttentionSnapshotRepository {
  getOwnerAttentionSnapshot(workspaceId: string): Promise<OwnerAttentionSummary | undefined>;
  saveOwnerAttentionSnapshot(workspaceId: string, summary: OwnerAttentionSummary): Promise<void>;
}

export interface WorkspaceRepository {
  createWorkspace(workspaceId: string, publicSlug?: string): Promise<boolean>;
  workspaceExists(workspaceId: string): Promise<boolean>;
  publicSlugForWorkspace(workspaceId: string): Promise<string | undefined>;
}

export interface ServiceCatalogRepository {
  createService(workspaceId: string, input: ServiceInput): Promise<ServiceRecord | undefined>;
  updateService(workspaceId: string, serviceId: string, patch: ServicePatch): Promise<ServiceRecord | undefined>;
  listServices(workspaceId: string): Promise<ServiceRecord[]>;
  publicServicesForSlug(publicSlug: string): Promise<PublicService[] | undefined>;
}

export interface ClientRepository {
  createClient(workspaceId: string, input: ClientInput): Promise<ClientRecord | undefined>;
  listClients(workspaceId: string, options: ClientListOptions): Promise<ClientRecord[]>;
}

export interface ClientNoteRepository {
  createClientNote(workspaceId: string, clientId: string, input: ClientNoteInput): Promise<ClientNoteRecord | undefined>;
  listClientNotes(
    workspaceId: string,
    clientId: string,
    options: ClientNoteListOptions
  ): Promise<ClientNoteRecord[] | undefined>;
}

export interface BookingRequestRepository {
  createBookingRequest(publicSlug: string, input: BookingRequestInput): Promise<boolean>;
  listPendingBookingRequests(workspaceId: string): Promise<BookingRequestOwnerRecord[]>;
  listFollowUpContacts(workspaceId: string, nowSeconds: number): Promise<FollowUpContactRecord[]>;
  removePendingBookingRequest(workspaceId: string, requestId: string): Promise<boolean>;
  revokeBookingRequest(tokenHash: string, revokedAtSeconds: number): Promise<boolean>;
  revokeBookingFollowUpConsent(tokenHash: string, revokedAtSeconds: number): Promise<boolean>;
}

export interface AvailabilityRepository {
  createAvailabilityWindow(workspaceId: string, input: AvailabilityWindowInput): Promise<AvailabilityWindowRecord | undefined>;
  listAvailabilityWindows(workspaceId: string): Promise<AvailabilityWindowRecord[]>;
  removeAvailabilityWindow(workspaceId: string, windowId: string): Promise<boolean>;
  listAppointments(workspaceId: string): Promise<AppointmentCalendarRecord[]>;
  summarizeAppointments(workspaceId: string, period: AppointmentCalendarPeriod): Promise<AppointmentDailySummaryRecord[]>;
  listConfirmedAppointmentIntervals(workspaceId: string): Promise<ConfirmedAppointmentInterval[]>;
}

export interface LedgerRepository {
  createLedgerEntry(workspaceId: string, input: LedgerEntryInput): Promise<LedgerEntryRecord | undefined>;
  listLedgerEntries(workspaceId: string, options: LedgerEntryListOptions): Promise<LedgerEntryRecord[]>;
  updateLedgerEntry(workspaceId: string, entryId: string, patch: LedgerEntryPatch): Promise<LedgerEntryRecord | undefined>;
  removeLedgerEntry(workspaceId: string, entryId: string): Promise<boolean>;
  summarizeLedgerEntries(workspaceId: string, period: LedgerPeriod): Promise<LedgerSummaryRecord[]>;
}

export interface MarketingRepository {
  getMarketingBrandProfile(workspaceId: string): Promise<MarketingBrandProfile | undefined>;
  saveMarketingBrandProfile(
    workspaceId: string,
    input: MarketingBrandProfileInput
  ): Promise<MarketingBrandProfile | undefined>;
  createMarketingCampaign(workspaceId: string, input: MarketingCampaignInput): Promise<MarketingCampaignRecord | undefined>;
  listMarketingCampaigns(workspaceId: string, options: MarketingCampaignListOptions): Promise<MarketingCampaignRecord[]>;
  getHelpfulMarketingCampaignExamples(
    workspaceId: string,
    campaignIds: string[]
  ): Promise<MarketingCampaignRecord[]>;
  updateMarketingCampaignFeedback(
    workspaceId: string,
    campaignId: string,
    input: MarketingCampaignFeedbackInput
  ): Promise<MarketingCampaignFeedback | undefined>;
  removeMarketingCampaign(workspaceId: string, campaignId: string): Promise<boolean>;
}

export interface TelegramOwnerBindingRepository {
  bindOwner(telegramUserId: string, workspaceId: string): Promise<boolean>;
  workspaceForOwner(telegramUserId: string): Promise<string | undefined>;
}

export interface BusinessConnectionUpdateResult {
  workspaceId: string;
  applied: boolean;
}

export interface BusinessConnectionMappingRecord {
  connectionId: string;
  telegramUserId: string;
  enabled: boolean;
}

export interface BusinessConnectionMappingRepository {
  applyBusinessConnectionUpdate(
    connectionId: string,
    telegramUserId: string,
    enabled: boolean,
    updateId: number,
    receivedAtSeconds: number
  ): Promise<BusinessConnectionUpdateResult | undefined>;
  tenantForEnabledConnection(connectionId: string): Promise<string | undefined>;
  ownerForEnabledConnection(connectionId: string): Promise<string | undefined>;
  hasEnabledConnectionForWorkspace(workspaceId: string): Promise<boolean>;
  latestBusinessConnectionForWorkspace(
    workspaceId: string
  ): Promise<BusinessConnectionMappingRecord | undefined>;
}

export interface BusinessChatAiRepository {
  claimBusinessChatAiConsentCommand(
    workspaceId: string,
    connectionId: string,
    chatHash: string,
    messageId: number,
    nowSeconds: number
  ): Promise<boolean>;
  grantBusinessChatAiConsent(workspaceId: string, record: BusinessChatAiConsentRecord): Promise<void>;
  activeBusinessChatAiConsent(
    workspaceId: string,
    connectionId: string,
    chatHash: string,
    nowSeconds: number
  ): Promise<BusinessChatAiConsentRecord | undefined>;
  revokeBusinessChatAiConsent(workspaceId: string, connectionId: string, chatHash: string): Promise<boolean>;
  createPendingBusinessChatAiSuggestion(
    workspaceId: string,
    input: BusinessChatAiSuggestionInput
  ): Promise<string | undefined>;
  completeBusinessChatAiSuggestion(
    workspaceId: string,
    suggestionId: string,
    nowSeconds: number,
    suggestion: BusinessChatAiSuggestion
  ): Promise<boolean>;
  markBusinessChatAiSuggestionUnavailable(workspaceId: string, suggestionId: string): Promise<boolean>;
  listBusinessChatAiSuggestions(workspaceId: string, nowSeconds: number): Promise<BusinessChatAiSuggestionRecord[]>;
  removeBusinessChatAiSuggestion(workspaceId: string, suggestionId: string): Promise<boolean>;
  markBusinessChatAiSuggestionsStaleByMessages(
    workspaceId: string,
    connectionId: string,
    chatHash: string,
    messageIds: number[]
  ): Promise<number>;
  expireBusinessChatAiData(nowSeconds: number): Promise<number>;
}

export interface ProcessedUpdateRepository {
  claimProcessedUpdate(updateId: number, eventType: TelegramEventType, connectionId: string): Promise<boolean>;
  forgetProcessedUpdate(updateId: number): Promise<void>;
}

export interface OwnerSession {
  telegramUserId: string;
  workspaceId: string;
  expiresAtSeconds: number;
}

export interface OwnerSessionRepository {
  issueSession(
    tokenHash: string,
    telegramUserId: string,
    workspaceId: string,
    expiresAtSeconds: number
  ): Promise<boolean>;
  sessionForTokenHash(tokenHash: string, nowSeconds: number): Promise<OwnerSession | undefined>;
  revokeSession(tokenHash: string, revokedAtSeconds: number): Promise<boolean>;
}

export interface TenantRepositorySession extends
  WorkspaceRepository,
  ServiceCatalogRepository,
  ClientRepository,
  ClientNoteRepository,
  BookingRequestRepository,
  AvailabilityRepository,
  LedgerRepository,
  MarketingRepository,
  TelegramOwnerBindingRepository,
  BusinessConnectionMappingRepository,
  BusinessChatAiRepository,
  ProcessedUpdateRepository,
  OwnerSessionRepository,
  WorkspaceEventEnqueueRepository,
  OwnerAttentionSnapshotRepository {}

export interface TenantRepository extends TenantRepositorySession, AiUsageRepository {
  transaction<T>(operation: (session: TenantRepositorySession) => Promise<T>): Promise<T>;
  confirmBookingRequest(
    workspaceId: string,
    requestId: string,
    input: AppointmentStartInput
  ): Promise<AppointmentConfirmationResult>;
  cancelAppointment(workspaceId: string, appointmentId: string, cancelledAt: string): Promise<boolean>;
  completeAppointment(
    workspaceId: string,
    appointmentId: string,
    completedAt: string
  ): Promise<AppointmentCompletionResult>;
  expireFollowUpContactData(nowSeconds: number): Promise<number>;
  claimWorkspaceEvents(nowSeconds: number, limit: number, leaseSeconds: number): Promise<WorkspaceEventRecord[]>;
  processClaimedWorkspaceEvent(
    event: WorkspaceEventRecord,
    leaseSeconds: number,
    clockSeconds: () => number,
    operation: (session: TenantRepositorySession, nowSeconds: number) => Promise<void>
  ): Promise<WorkspaceEventProcessResult>;
  completeWorkspaceEvent(
    workspaceId: string,
    eventId: string,
    attempts: number,
    nowSeconds: number
  ): Promise<boolean>;
  retryWorkspaceEvent(
    workspaceId: string,
    eventId: string,
    attempts: number,
    nowSeconds: number,
    failureCode: WorkspaceEventFailureCode
  ): Promise<WorkspaceEventRetryResult>;
}
