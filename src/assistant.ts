import { createHash } from "node:crypto";
import {
  parseAvailabilityWindowInput,
  type AppointmentCalendarPeriod,
  type AppointmentDailySummaryRecord,
  type AvailabilityWindowInput
} from "./appointments.ts";
import type { ServiceRecord } from "./catalog.ts";
import {
  isIsoBusinessDate,
  parseLedgerDecimalAmount,
  parseLedgerEntryInput,
  type LedgerEntryInput,
  type LedgerSummaryRecord
} from "./ledger.ts";
import type { MarketingProvider } from "./marketing.ts";

export type OwnerAssistantIntent = "services" | "ledger_summary" | "calendar_summary";
export type OwnerAssistantLanguage = "ru" | "en";

export interface OwnerAssistantRequest {
  provider: MarketingProvider;
  question: string;
  intent: OwnerAssistantIntent;
  language: OwnerAssistantLanguage;
  period?: AppointmentCalendarPeriod;
  approvedFactsHash?: string;
  approvedUsageQuoteHash?: string;
}

export interface OwnerAssistantFacts {
  intent: OwnerAssistantIntent;
  period?: AppointmentCalendarPeriod;
  totalActiveServices?: number;
  includedServices?: number;
  serviceListTruncated?: boolean;
  services?: Array<{
    title: string;
    description: string;
    descriptionTruncated: boolean;
    durationMinutes: number;
    price: string;
  }>;
  summaries?: Array<{
    currency: string;
    kind: "income" | "expense";
    entryCount: number;
    amount: string;
  }>;
  appointmentCounts?: {
    confirmed: number;
    completed: number;
    cancelled: number;
    byLocalDate: AppointmentDailySummaryRecord[];
  };
}

export interface OwnerAssistantProviderInput {
  language: OwnerAssistantLanguage;
  task: "describe_services" | "summarize_ledger" | "summarize_calendar";
  facts: OwnerAssistantFacts;
}

const REQUEST_FIELDS = new Set(["provider", "question", "fromDate", "toDate", "approvedFactsHash", "approvedUsageQuoteHash"]);
const MAX_QUESTION_LENGTH = 500;
const MAX_LEDGER_PERIOD_DAYS = 366;
const MAX_INCLUDED_SERVICES = 20;
const MAX_SERVICE_DESCRIPTION_LENGTH = 300;
const OWNER_AVAILABILITY_COMMAND_FIELDS = new Set(["provider", "command", "approvedCommandHash", "approvedUsageQuoteHash"]);
const OWNER_AVAILABILITY_CONFIRM_FIELDS = new Set(["window", "approvedWindowHash"]);
const MAX_OWNER_AVAILABILITY_COMMAND_LENGTH = 500;
const OWNER_LEDGER_COMMAND_FIELDS = new Set(["provider", "command", "approvedCommandHash", "approvedUsageQuoteHash"]);
const OWNER_LEDGER_CONFIRM_FIELDS = new Set(["entry", "approvedEntryHash"]);
const MAX_OWNER_LEDGER_COMMAND_LENGTH = 500;
const OWNER_CUSTOMER_MESSAGE_FIELDS = new Set([
  "provider", "purpose", "tone", "language", "serviceId", "approvedFactsHash", "approvedUsageQuoteHash"
]);
const OWNER_CUSTOMER_MESSAGE_PURPOSES = new Set([
  "service_reply", "booking_invitation", "thank_you", "return_visit"
]);
const OWNER_CUSTOMER_MESSAGE_TONES = new Set(["warm", "professional", "concise"]);
const MAX_OWNER_CUSTOMER_MESSAGE_LENGTH = 800;

export interface OwnerAvailabilityCommandRequest {
  provider: MarketingProvider;
  command: string;
  language: OwnerAssistantLanguage;
  approvedCommandHash?: string;
  approvedUsageQuoteHash?: string;
}

export interface OwnerAvailabilityProviderInput {
  task: "prepare_one_time_availability_window";
  language: OwnerAssistantLanguage;
  command: string;
}

export interface OwnerAvailabilityWindowDraft {
  startsAt: string;
  endsAt: string;
}

export interface OwnerAvailabilityConfirmationRequest {
  window: AvailabilityWindowInput;
  approvedWindowHash: string;
}

export interface OwnerLedgerEntryCommandRequest {
  provider: MarketingProvider;
  command: string;
  language: OwnerAssistantLanguage;
  approvedCommandHash?: string;
  approvedUsageQuoteHash?: string;
}

export interface OwnerLedgerEntryProviderInput {
  task: "prepare_manual_ledger_entry";
  language: OwnerAssistantLanguage;
  command: string;
}

export interface OwnerLedgerEntryConfirmationRequest {
  entry: LedgerEntryInput;
  approvedEntryHash: string;
}

export type OwnerCustomerMessagePurpose = "service_reply" | "booking_invitation" | "thank_you" | "return_visit";
export type OwnerCustomerMessageTone = "warm" | "professional" | "concise";

export interface OwnerCustomerMessageRequest {
  provider: MarketingProvider;
  purpose: OwnerCustomerMessagePurpose;
  tone: OwnerCustomerMessageTone;
  language: OwnerAssistantLanguage;
  serviceId: string;
  approvedFactsHash?: string;
  approvedUsageQuoteHash?: string;
}

export interface OwnerCustomerMessageProviderInput {
  task: "draft_customer_message";
  purpose: OwnerCustomerMessagePurpose;
  tone: OwnerCustomerMessageTone;
  language: OwnerAssistantLanguage;
  service: { title: string; description: string; descriptionTruncated: boolean };
}

export interface BusinessChatAiProviderInput {
  task: "extract_booking_facts_from_one_new_message";
  messageText: string;
}

export type BusinessChatBookingStatus =
  | "inquiry"
  | "price_agreed"
  | "booking_requested"
  | "booking_confirmed"
  | "cancellation_requested"
  | "unclear";

export interface BusinessChatAiSuggestion {
  serviceRequest: string | null;
  agreedPrice: string | null;
  bookingStatus: BusinessChatBookingStatus;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyFields(value: Record<string, unknown>, fields: Set<string>): boolean {
  return Object.keys(value).every((field) => fields.has(field));
}

function resolveIntent(question: string): OwnerAssistantIntent | undefined {
  const normalized = question.normalize("NFKC").toLocaleLowerCase("ru");
  const asksAboutServices = /(?:услуг|прайс|каталог|\bservices?\b|\bwhat do i offer\b)/u.test(normalized);
  const asksAboutLedger = /(?:доход|расход|выручк|прибыл|финанс|\bledger\b|\bincome\b|\bexpenses?\b|\brevenue\b)/u.test(normalized);
  const asksAboutCalendar = /(?:запис|календар|расписан|\bschedule\b|\bcalendar\b|\bappointments?\b|\bbookings?\b)/u.test(normalized);
  const matchedIntents = Number(asksAboutServices) + Number(asksAboutLedger) + Number(asksAboutCalendar);
  if (matchedIntents !== 1) return undefined;
  if (asksAboutServices) return "services";
  if (asksAboutLedger) return "ledger_summary";
  return "calendar_summary";
}

function validPeriod(fromDate: unknown, toDate: unknown): fromDate is string {
  if (!isIsoBusinessDate(fromDate) || !isIsoBusinessDate(toDate)) return false;
  const days = (Date.parse(`${toDate}T00:00:00.000Z`) - Date.parse(`${fromDate}T00:00:00.000Z`)) / 86_400_000;
  return days >= 0 && days < MAX_LEDGER_PERIOD_DAYS;
}

export function parseOwnerAssistantRequest(value: unknown): OwnerAssistantRequest | undefined {
  if (!isRecord(value) || !hasOnlyFields(value, REQUEST_FIELDS) ||
      (value.provider !== "mock" && value.provider !== "openai" && value.provider !== "xai") ||
      typeof value.question !== "string") return undefined;

  const question = value.question.trim();
  if (question.length === 0 || question.length > MAX_QUESTION_LENGTH) return undefined;
  const intent = resolveIntent(question);
  if (intent === undefined) return undefined;

  let period: AppointmentCalendarPeriod | undefined;
  const hasFromDate = Object.hasOwn(value, "fromDate");
  const hasToDate = Object.hasOwn(value, "toDate");
  if (hasFromDate !== hasToDate) return undefined;
  if (hasFromDate && hasToDate) {
    if (!validPeriod(value.fromDate, value.toDate)) return undefined;
    period = { fromDate: value.fromDate, toDate: value.toDate as string };
  }
  if ((intent === "ledger_summary" || intent === "calendar_summary") && period === undefined) return undefined;

  const approvedFactsHash = value.approvedFactsHash;
  const approvedUsageQuoteHash = value.approvedUsageQuoteHash;
  if (value.provider === "mock") {
    if (approvedFactsHash !== undefined || approvedUsageQuoteHash !== undefined) return undefined;
  } else if ((approvedFactsHash === undefined) !== (approvedUsageQuoteHash === undefined) ||
      (approvedFactsHash !== undefined && (typeof approvedFactsHash !== "string" || !/^[a-f0-9]{64}$/.test(approvedFactsHash))) ||
      (approvedUsageQuoteHash !== undefined && (typeof approvedUsageQuoteHash !== "string" || !/^[a-f0-9]{64}$/.test(approvedUsageQuoteHash)))) {
    return undefined;
  }

  return {
    provider: value.provider,
    question,
    intent,
    language: /[\u0400-\u04FF]/u.test(question) ? "ru" : "en",
    ...(period === undefined ? {} : { period }),
    ...(typeof approvedFactsHash === "string" ? { approvedFactsHash } : {}),
    ...(typeof approvedUsageQuoteHash === "string" ? { approvedUsageQuoteHash } : {})
  };
}

function fractionDigits(currency: string): number {
  return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 0;
}

function formatMinorAmount(amountMinor: string | number, currency: string): string {
  const amount = BigInt(amountMinor);
  const digits = fractionDigits(currency);
  const scale = 10n ** BigInt(digits);
  const major = amount / scale;
  if (digits === 0) return `${currency} ${major.toLocaleString("en")}`;
  const fraction = (amount % scale).toString().padStart(digits, "0");
  return `${currency} ${major.toLocaleString("en")}.${fraction}`;
}

export function createOwnerAssistantFacts(
  intent: OwnerAssistantIntent,
  services: readonly ServiceRecord[],
  period?: AppointmentCalendarPeriod,
  summaries: readonly LedgerSummaryRecord[] = [],
  appointmentSummaries: readonly AppointmentDailySummaryRecord[] = []
): OwnerAssistantFacts {
  if (intent === "services") {
    const activeServices = services.filter((service) => service.isActive);
    const included = activeServices.slice(0, MAX_INCLUDED_SERVICES);
    return {
      intent,
      totalActiveServices: activeServices.length,
      includedServices: included.length,
      serviceListTruncated: activeServices.length > included.length,
      services: included.map((service) => ({
        title: service.title,
        description: service.description.slice(0, MAX_SERVICE_DESCRIPTION_LENGTH),
        descriptionTruncated: service.description.length > MAX_SERVICE_DESCRIPTION_LENGTH,
        durationMinutes: service.durationMinutes,
        price: formatMinorAmount(service.priceMinor, service.currency)
      }))
    };
  }
  if (intent === "calendar_summary") {
    if (period === undefined) throw new Error("calendar_period_required");
    const byLocalDate = appointmentSummaries
      .filter((summary) => isIsoBusinessDate(summary.localDate) &&
        summary.localDate >= period.fromDate && summary.localDate <= period.toDate)
      .map((summary) => ({
        localDate: summary.localDate,
        confirmedCount: Number.isSafeInteger(summary.confirmedCount) && summary.confirmedCount >= 0
          ? summary.confirmedCount : 0,
        completedCount: Number.isSafeInteger(summary.completedCount) && summary.completedCount >= 0
          ? summary.completedCount : 0,
        cancelledCount: Number.isSafeInteger(summary.cancelledCount) && summary.cancelledCount >= 0
          ? summary.cancelledCount : 0
      }))
      .sort((left, right) => left.localDate.localeCompare(right.localDate));
    return {
      intent,
      period,
      appointmentCounts: {
        confirmed: byLocalDate.reduce((sum, item) => sum + item.confirmedCount, 0),
        completed: byLocalDate.reduce((sum, item) => sum + item.completedCount, 0),
        cancelled: byLocalDate.reduce((sum, item) => sum + item.cancelledCount, 0),
        byLocalDate
      }
    };
  }
  if (period === undefined) throw new Error("ledger_period_required");
  return {
    intent,
    period,
    summaries: summaries.slice(0, 100).map((summary) => ({
      currency: summary.currency,
      kind: summary.kind,
      entryCount: summary.entryCount,
      amount: formatMinorAmount(summary.amountMinor, summary.currency)
    }))
  };
}

export function createOwnerAssistantProviderInput(
  language: OwnerAssistantLanguage,
  facts: OwnerAssistantFacts
): OwnerAssistantProviderInput {
  return {
    language,
    task: facts.intent === "services" ? "describe_services"
      : facts.intent === "ledger_summary" ? "summarize_ledger" : "summarize_calendar",
    facts
  };
}

export function hashOwnerAssistantProviderInput(
  provider: MarketingProvider,
  input: OwnerAssistantProviderInput
): string {
  return createHash("sha256").update(JSON.stringify({ provider, input })).digest("hex");
}

function containsClientOrContactData(command: string): boolean {
  return /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/iu.test(command) ||
    /(?:\+|00)\s*\d{1,3}(?:[\s().-]*\d){7,14}\b/u.test(command) ||
    /\b\d{10,15}\b/u.test(command) ||
    /@[A-Z0-9_]{5,32}\b/iu.test(command) ||
    /\b(?:client|customer|patient|клиент(?:а|у|ом|е|ов)?|заказчик(?:а|у)?|пациент(?:а|у)?)\b/iu.test(command);
}

export function parseOwnerLedgerEntryCommandRequest(value: unknown): OwnerLedgerEntryCommandRequest | undefined {
  if (!isRecord(value) || !hasOnlyFields(value, OWNER_LEDGER_COMMAND_FIELDS) ||
      (value.provider !== "mock" && value.provider !== "openai" && value.provider !== "xai") ||
      typeof value.command !== "string") return undefined;
  const command = value.command.trim();
  if (command.length === 0 || command.length > MAX_OWNER_LEDGER_COMMAND_LENGTH ||
      containsClientOrContactData(command)) return undefined;
  const approvedCommandHash = value.approvedCommandHash;
  const approvedUsageQuoteHash = value.approvedUsageQuoteHash;
  if (value.provider === "mock") {
    if (approvedCommandHash !== undefined || approvedUsageQuoteHash !== undefined) return undefined;
  } else if ((approvedCommandHash === undefined) !== (approvedUsageQuoteHash === undefined) ||
      (approvedCommandHash !== undefined && (typeof approvedCommandHash !== "string" || !/^[a-f0-9]{64}$/.test(approvedCommandHash))) ||
      (approvedUsageQuoteHash !== undefined && (typeof approvedUsageQuoteHash !== "string" || !/^[a-f0-9]{64}$/.test(approvedUsageQuoteHash)))) {
    return undefined;
  }
  return {
    provider: value.provider,
    command,
    language: /[\u0400-\u04FF]/u.test(command) ? "ru" : "en",
    ...(typeof approvedCommandHash === "string" ? { approvedCommandHash } : {}),
    ...(typeof approvedUsageQuoteHash === "string" ? { approvedUsageQuoteHash } : {})
  };
}

export function createOwnerLedgerEntryProviderInput(
  language: OwnerAssistantLanguage,
  command: string
): OwnerLedgerEntryProviderInput {
  return { task: "prepare_manual_ledger_entry", language, command };
}

export function hashOwnerLedgerEntryProviderInput(
  provider: Exclude<MarketingProvider, "mock">,
  input: OwnerLedgerEntryProviderInput
): string {
  return createHash("sha256").update(JSON.stringify({ provider, input })).digest("hex");
}

export function parseMockOwnerLedgerEntry(command: string): LedgerEntryInput | undefined {
  const match = /^\s*(income|expense|доход|расход)\s+([0-9]+(?:\.[0-9]+)?)\s+([A-Z]{3})\s+(?:on|за)\s+(\d{4}-\d{2}-\d{2})\s+category:([^\r\n;]{1,80}?)(?:\s+description:([\s\S]{1,500}))?\s*$/iu.exec(command);
  if (match === null) return undefined;
  const kind = match[1]?.toLowerCase();
  const amountText = match[2];
  const currency = match[3];
  const businessDate = match[4];
  const category = match[5]?.trim();
  const description = match[6]?.trim();
  if ((kind !== "income" && kind !== "expense" && kind !== "доход" && kind !== "расход") ||
      amountText === undefined || currency === undefined || businessDate === undefined ||
      category === undefined || containsClientOrContactData(`${category} ${description ?? ""}`)) return undefined;
  const normalizedKind = kind === "income" || kind === "доход" ? "income" : "expense";
  const amountMinor = parseLedgerDecimalAmount(amountText, currency);
  if (amountMinor === undefined) return undefined;
  return parseLedgerEntryInput({
    amountMinor,
    currency,
    kind: normalizedKind,
    category,
    ...(description ? { description } : {}),
    businessDate
  });
}

export function parseOwnerLedgerEntryDraft(value: unknown):
  { status: "ready"; entry: LedgerEntryInput } | { status: "needs_details" } | undefined {
  if (typeof value !== "string" || value.length > 1_200) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(value) as unknown;
  } catch {
    return undefined;
  }
  if (!isRecord(parsed) || typeof parsed.status !== "string") return undefined;
  if (parsed.status === "needs_details") {
    return hasOnlyFields(parsed, new Set(["status"])) ? { status: "needs_details" } : undefined;
  }
  const fields = new Set(["status", "kind", "amount", "currency", "category", "description", "businessDate"]);
  if (parsed.status !== "ready" || !hasOnlyFields(parsed, fields) ||
      typeof parsed.amount !== "string" || typeof parsed.currency !== "string" ||
      typeof parsed.category !== "string" || typeof parsed.businessDate !== "string" ||
      (parsed.description !== undefined && typeof parsed.description !== "string")) return undefined;
  const amountMinor = parseLedgerDecimalAmount(parsed.amount, parsed.currency);
  if (amountMinor === undefined || containsClientOrContactData(`${parsed.category} ${String(parsed.description ?? "")}`)) {
    return undefined;
  }
  const entry = parseLedgerEntryInput({
    amountMinor,
    currency: parsed.currency,
    kind: parsed.kind,
    category: parsed.category,
    ...(typeof parsed.description === "string" ? { description: parsed.description } : {}),
    businessDate: parsed.businessDate
  });
  return entry === undefined ? undefined : { status: "ready", entry };
}

export function parseOwnerLedgerEntryConfirmation(value: unknown): OwnerLedgerEntryConfirmationRequest | undefined {
  if (!isRecord(value) || !hasOnlyFields(value, OWNER_LEDGER_CONFIRM_FIELDS) ||
      typeof value.approvedEntryHash !== "string" || !/^[a-f0-9]{64}$/.test(value.approvedEntryHash)) return undefined;
  const entry = parseLedgerEntryInput(value.entry);
  if (entry === undefined || containsClientOrContactData(`${entry.category} ${entry.description ?? ""}`)) return undefined;
  return { entry, approvedEntryHash: value.approvedEntryHash };
}

export function hashOwnerLedgerEntry(workspaceId: string, entry: LedgerEntryInput): string {
  return createHash("sha256").update(JSON.stringify({
    task: "create_manual_ledger_entry",
    workspaceId,
    entry
  })).digest("hex");
}

export function parseOwnerCustomerMessageRequest(value: unknown): OwnerCustomerMessageRequest | undefined {
  if (!isRecord(value) || !hasOnlyFields(value, OWNER_CUSTOMER_MESSAGE_FIELDS) ||
      (value.provider !== "mock" && value.provider !== "openai" && value.provider !== "xai") ||
      typeof value.purpose !== "string" || !OWNER_CUSTOMER_MESSAGE_PURPOSES.has(value.purpose) ||
      typeof value.tone !== "string" || !OWNER_CUSTOMER_MESSAGE_TONES.has(value.tone) ||
      (value.language !== "ru" && value.language !== "en") ||
      typeof value.serviceId !== "string" || !/^[1-9][0-9]{0,18}$/.test(value.serviceId)) return undefined;
  const approvedFactsHash = value.approvedFactsHash;
  const approvedUsageQuoteHash = value.approvedUsageQuoteHash;
  if (value.provider === "mock") {
    if (approvedUsageQuoteHash !== undefined ||
        (approvedFactsHash !== undefined &&
          (typeof approvedFactsHash !== "string" || !/^[a-f0-9]{64}$/.test(approvedFactsHash)))) return undefined;
  } else if ((approvedFactsHash === undefined) !== (approvedUsageQuoteHash === undefined) ||
      (approvedFactsHash !== undefined && (typeof approvedFactsHash !== "string" || !/^[a-f0-9]{64}$/.test(approvedFactsHash))) ||
      (approvedUsageQuoteHash !== undefined && (typeof approvedUsageQuoteHash !== "string" || !/^[a-f0-9]{64}$/.test(approvedUsageQuoteHash)))) {
    return undefined;
  }
  return {
    provider: value.provider,
    purpose: value.purpose as OwnerCustomerMessagePurpose,
    tone: value.tone as OwnerCustomerMessageTone,
    language: value.language,
    serviceId: value.serviceId,
    ...(typeof approvedFactsHash === "string" ? { approvedFactsHash } : {}),
    ...(typeof approvedUsageQuoteHash === "string" ? { approvedUsageQuoteHash } : {})
  };
}

export function createOwnerCustomerMessageProviderInput(
  request: Pick<OwnerCustomerMessageRequest, "purpose" | "tone" | "language">,
  service: ServiceRecord
): OwnerCustomerMessageProviderInput {
  const description = service.description.slice(0, 300);
  return {
    task: "draft_customer_message",
    purpose: request.purpose,
    tone: request.tone,
    language: request.language,
    service: {
      title: service.title,
      description,
      descriptionTruncated: service.description.length > description.length
    }
  };
}

export function createBusinessChatAiProviderInput(messageText: unknown): BusinessChatAiProviderInput | undefined {
  if (typeof messageText !== "string") return undefined;
  const normalized = messageText.trim();
  if (normalized.length === 0 || normalized.length > 4_000) return undefined;
  return { task: "extract_booking_facts_from_one_new_message", messageText: normalized };
}

const BUSINESS_CHAT_PHONE_PATTERN = /(?<!\d)(?:\d[\s().-]*){6,14}\d(?!\d)/u;

export function parseBusinessChatAiSuggestion(value: unknown): BusinessChatAiSuggestion | undefined {
  let parsed = value;
  if (typeof value === "string") {
    if (value.length > 1_200) return undefined;
    try {
      parsed = JSON.parse(value) as unknown;
    } catch {
      return undefined;
    }
  }
  if (!isRecord(parsed) ||
      !hasOnlyFields(parsed, new Set(["serviceRequest", "agreedPrice", "bookingStatus"])) ||
      !(parsed.serviceRequest === null || typeof parsed.serviceRequest === "string") ||
      !(parsed.agreedPrice === null || typeof parsed.agreedPrice === "string") ||
      !["inquiry", "price_agreed", "booking_requested", "booking_confirmed", "cancellation_requested", "unclear"]
        .includes(String(parsed.bookingStatus))) return undefined;

  const serviceRequest = typeof parsed.serviceRequest === "string" ? parsed.serviceRequest.trim() : null;
  const agreedPrice = typeof parsed.agreedPrice === "string" ? parsed.agreedPrice.trim() : null;
  if ((serviceRequest !== null && (serviceRequest.length === 0 || serviceRequest.length > 400 ||
       /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/iu.test(serviceRequest) ||
       BUSINESS_CHAT_PHONE_PATTERN.test(serviceRequest) ||
       /\b(?:https?:\/\/|www\.)\S+/iu.test(serviceRequest) ||
       /@[A-Z0-9_]{5,32}\b/iu.test(serviceRequest))) ||
      (agreedPrice !== null && (agreedPrice.length === 0 || agreedPrice.length > 40 ||
       !/^(?:[A-Z]{3}\s*)?\d{1,8}(?:[.,]\d{1,2})?(?:\s*(?:[A-Z]{3}|руб(?:лей|ля|\.)?|[$€£¥₹₽]))?$/iu.test(agreedPrice)))) {
    return undefined;
  }
  return {
    serviceRequest,
    agreedPrice,
    bookingStatus: parsed.bookingStatus as BusinessChatBookingStatus
  };
}

export function hashOwnerCustomerMessageProviderInput(
  workspaceId: string,
  provider: MarketingProvider,
  input: OwnerCustomerMessageProviderInput
): string {
  return createHash("sha256").update(JSON.stringify({
    task: "prepare_customer_message_draft",
    workspaceId,
    provider,
    input
  })).digest("hex");
}

export function createMockOwnerCustomerMessageDraft(input: OwnerCustomerMessageProviderInput): string {
  const service = `“${input.service.title}”`;
  const messages = input.language === "ru" ? {
    service_reply: `Здравствуйте! С удовольствием расскажу подробнее об услуге ${service}. Напишите, если хотите узнать детали.`,
    booking_invitation: `Здравствуйте! Если вам подходит услуга ${service}, напишите мне — помогу с записью.`,
    thank_you: `Спасибо, что выбрали услугу ${service}. Обращайтесь снова, когда понадобится.`,
    return_visit: `Если захотите снова воспользоваться услугой ${service}, напишите мне — помогу подобрать время.`
  } : {
    service_reply: `Hello! I’d be happy to tell you more about ${service}. Let me know what you’d like to know.`,
    booking_invitation: `Hello! If ${service} sounds right for you, send me a message and I’ll help you book.`,
    thank_you: `Thank you for choosing ${service}. Feel free to reach out whenever you need it again.`,
    return_visit: `If you’d like ${service} again, send me a message and I’ll help you find a suitable time.`
  };
  return messages[input.purpose];
}

export function parseOwnerCustomerMessageDraft(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 1_200) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(value) as unknown;
  } catch {
    return undefined;
  }
  if (!isRecord(parsed) || !hasOnlyFields(parsed, new Set(["draft"])) || typeof parsed.draft !== "string") {
    return undefined;
  }
  const draft = parsed.draft.trim();
  if (draft.length === 0 || draft.length > MAX_OWNER_CUSTOMER_MESSAGE_LENGTH ||
      /[0-9$€£¥₹₽%]/u.test(draft) ||
      /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/iu.test(draft) ||
      /(?:\+|00)\s*\d{1,3}(?:[\s().-]*\d){7,14}\b/u.test(draft) ||
      /\b\d{10,15}\b/u.test(draft) || /@[A-Z0-9_]{5,32}\b/iu.test(draft) ||
      /\b(?:https?:\/\/|www\.)\S+/iu.test(draft)) return undefined;
  return draft;
}

export function parseOwnerAvailabilityCommandRequest(value: unknown): OwnerAvailabilityCommandRequest | undefined {
  if (!isRecord(value) || !hasOnlyFields(value, OWNER_AVAILABILITY_COMMAND_FIELDS) ||
      (value.provider !== "mock" && value.provider !== "openai" && value.provider !== "xai") ||
      typeof value.command !== "string") return undefined;

  const command = value.command.trim();
  if (command.length === 0 || command.length > MAX_OWNER_AVAILABILITY_COMMAND_LENGTH ||
      containsClientOrContactData(command)) return undefined;
  const approvedCommandHash = value.approvedCommandHash;
  const approvedUsageQuoteHash = value.approvedUsageQuoteHash;
  if (value.provider === "mock") {
    if (approvedCommandHash !== undefined || approvedUsageQuoteHash !== undefined) return undefined;
  } else if ((approvedCommandHash === undefined) !== (approvedUsageQuoteHash === undefined) ||
      (approvedCommandHash !== undefined && (typeof approvedCommandHash !== "string" || !/^[a-f0-9]{64}$/.test(approvedCommandHash))) ||
      (approvedUsageQuoteHash !== undefined && (typeof approvedUsageQuoteHash !== "string" || !/^[a-f0-9]{64}$/.test(approvedUsageQuoteHash)))) {
    return undefined;
  }

  return {
    provider: value.provider,
    command,
    language: /[\u0400-\u04FF]/u.test(command) ? "ru" : "en",
    ...(typeof approvedCommandHash === "string" ? { approvedCommandHash } : {}),
    ...(typeof approvedUsageQuoteHash === "string" ? { approvedUsageQuoteHash } : {})
  };
}

export function createOwnerAvailabilityProviderInput(
  language: OwnerAssistantLanguage,
  command: string
): OwnerAvailabilityProviderInput {
  return { task: "prepare_one_time_availability_window", language, command };
}

export function hashOwnerAvailabilityProviderInput(
  provider: Exclude<MarketingProvider, "mock">,
  input: OwnerAvailabilityProviderInput
): string {
  return createHash("sha256").update(JSON.stringify({ provider, input })).digest("hex");
}

export function parseMockOwnerAvailabilityWindow(command: string): OwnerAvailabilityWindowDraft | undefined {
  const match = /^\s*(?:(?:add\s+(?:a\s+)?availability(?:\s+window)?|добавь\s+(?:окно\s+)?доступности)\s*:?[\s]*)?(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})\s+(?:to|до|[-–])\s+(\d{2}:\d{2})\s+UTC([+-]\d{2}:\d{2})\s*$/iu.exec(command);
  if (match === null) return undefined;
  const date = match[1];
  const startTime = match[2];
  const endTime = match[3];
  const offset = match[4];
  if (date === undefined || startTime === undefined || endTime === undefined || offset === undefined) return undefined;
  const window = {
    startsAt: `${date}T${startTime}:00${offset}`,
    endsAt: `${date}T${endTime}:00${offset}`
  };
  return parseAvailabilityWindowInput(window) === undefined ? undefined : window;
}

export function parseOwnerAvailabilityWindowDraft(value: unknown):
  { status: "ready"; window: OwnerAvailabilityWindowDraft } | { status: "needs_details" } | undefined {
  if (typeof value !== "string" || value.length > 1_000) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(value) as unknown;
  } catch {
    return undefined;
  }
  if (!isRecord(parsed) || typeof parsed.status !== "string") return undefined;
  if (parsed.status === "needs_details") {
    return hasOnlyFields(parsed, new Set(["status"])) ? { status: "needs_details" } : undefined;
  }
  if (parsed.status !== "ready" || !hasOnlyFields(parsed, new Set(["status", "startsAt", "endsAt"])) ||
      typeof parsed.startsAt !== "string" || typeof parsed.endsAt !== "string") return undefined;
  const window = { startsAt: parsed.startsAt, endsAt: parsed.endsAt };
  return parseAvailabilityWindowInput(window) === undefined ? undefined : { status: "ready", window };
}

export function parseOwnerAvailabilityConfirmation(value: unknown):
  OwnerAvailabilityConfirmationRequest | undefined {
  if (!isRecord(value) || !hasOnlyFields(value, OWNER_AVAILABILITY_CONFIRM_FIELDS) ||
      typeof value.approvedWindowHash !== "string" || !/^[a-f0-9]{64}$/.test(value.approvedWindowHash)) return undefined;
  const window = parseAvailabilityWindowInput(value.window);
  if (window === undefined) return undefined;
  return { window, approvedWindowHash: value.approvedWindowHash };
}

export function hashOwnerAvailabilityWindow(workspaceId: string, window: AvailabilityWindowInput): string {
  return createHash("sha256").update(JSON.stringify({
    task: "create_one_time_availability_window",
    workspaceId,
    startsAt: window.startsAt,
    endsAt: window.endsAt
  })).digest("hex");
}

export function createMockOwnerAssistantAnswer(facts: OwnerAssistantFacts, language: OwnerAssistantLanguage): string {
  if (facts.intent === "services") {
    const services = facts.services ?? [];
    if (services.length === 0) return language === "ru"
      ? "В каталоге пока нет активных услуг."
      : "There are no active services in the catalog yet.";
    const names = services.map((service) => service.title).join(", ");
    const total = facts.totalActiveServices ?? services.length;
    const includedNote = facts.serviceListTruncated
      ? language === "ru" ? ` В этот запрос включены первые ${services.length}.` : ` The first ${services.length} are included in this request.`
      : "";
    return language === "ru"
      ? `В каталоге ${total} активных услуг: ${names}.${includedNote} Цены и длительность показаны в данных каталога ниже.`
      : `Your catalog has ${total} active services: ${names}.${includedNote} The catalog data below shows each price and duration.`;
  }
  if (facts.intent === "calendar_summary") {
    const counts = facts.appointmentCounts ?? { confirmed: 0, completed: 0, cancelled: 0, byLocalDate: [] };
    const total = counts.confirmed + counts.completed + counts.cancelled;
    return language === "ru"
      ? total === 0
        ? "За выбранный период в календаре нет записей."
        : `За выбранный период в календаре ${total} записей. Точные количества по датам и статусам показаны в данных ниже.`
      : total === 0
        ? "There are no calendar entries for the selected period."
        : `There are ${total} calendar entries across ${counts.byLocalDate.length} days in the selected period. Exact counts by date and status are shown below.`;
  }
  const summaries = facts.summaries ?? [];
  if (summaries.length === 0) return language === "ru"
    ? "За выбранный период в журнале нет записей."
    : "There are no ledger entries for the selected period.";
  return language === "ru"
      ? `За период ${facts.period?.fromDate} — ${facts.period?.toDate} найдено ${summaries.reduce((sum, item) => sum + item.entryCount, 0)} записей. Итоги разделены по валютам и типам; смотрите данные журнала ниже.`
    : `For ${facts.period?.fromDate} through ${facts.period?.toDate}, ${summaries.reduce((sum, item) => sum + item.entryCount, 0)} ledger entries were found. Totals stay separated by currency and kind; see the ledger data below.`;
}
