import { createHash } from "node:crypto";
import type { ServiceRecord } from "./catalog.ts";
import { isIsoBusinessDate, type LedgerPeriod, type LedgerSummaryRecord } from "./ledger.ts";
import type { MarketingProvider } from "./marketing.ts";

export type OwnerAssistantIntent = "services" | "ledger_summary";
export type OwnerAssistantLanguage = "ru" | "en";

export interface OwnerAssistantRequest {
  provider: MarketingProvider;
  question: string;
  intent: OwnerAssistantIntent;
  language: OwnerAssistantLanguage;
  period?: LedgerPeriod;
  approvedFactsHash?: string;
}

export interface OwnerAssistantFacts {
  intent: OwnerAssistantIntent;
  period?: LedgerPeriod;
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
}

export interface OwnerAssistantProviderInput {
  language: OwnerAssistantLanguage;
  task: "describe_services" | "summarize_ledger";
  facts: OwnerAssistantFacts;
}

const REQUEST_FIELDS = new Set(["provider", "question", "fromDate", "toDate", "approvedFactsHash"]);
const MAX_QUESTION_LENGTH = 500;
const MAX_LEDGER_PERIOD_DAYS = 366;
const MAX_INCLUDED_SERVICES = 20;
const MAX_SERVICE_DESCRIPTION_LENGTH = 300;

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
  if (asksAboutServices === asksAboutLedger) return undefined;
  return asksAboutServices ? "services" : "ledger_summary";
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

  let period: LedgerPeriod | undefined;
  const hasFromDate = Object.hasOwn(value, "fromDate");
  const hasToDate = Object.hasOwn(value, "toDate");
  if (hasFromDate !== hasToDate) return undefined;
  if (hasFromDate && hasToDate) {
    if (!validPeriod(value.fromDate, value.toDate)) return undefined;
    period = { fromDate: value.fromDate, toDate: value.toDate as string };
  }
  if (intent === "ledger_summary" && period === undefined) return undefined;

  if (value.provider === "mock") {
    if (value.approvedFactsHash !== undefined) return undefined;
  } else if (value.approvedFactsHash !== undefined &&
      (typeof value.approvedFactsHash !== "string" || !/^[a-f0-9]{64}$/.test(value.approvedFactsHash))) {
    return undefined;
  }

  return {
    provider: value.provider,
    question,
    intent,
    language: /[\u0400-\u04FF]/u.test(question) ? "ru" : "en",
    ...(period === undefined ? {} : { period }),
    ...(typeof value.approvedFactsHash === "string" ? { approvedFactsHash: value.approvedFactsHash } : {})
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
  period?: LedgerPeriod,
  summaries: readonly LedgerSummaryRecord[] = []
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
    task: facts.intent === "services" ? "describe_services" : "summarize_ledger",
    facts
  };
}

export function hashOwnerAssistantProviderInput(
  provider: MarketingProvider,
  input: OwnerAssistantProviderInput
): string {
  return createHash("sha256").update(JSON.stringify({ provider, input })).digest("hex");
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
  const summaries = facts.summaries ?? [];
  if (summaries.length === 0) return language === "ru"
    ? "За выбранный период в журнале нет записей."
    : "There are no ledger entries for the selected period.";
  return language === "ru"
      ? `За период ${facts.period?.fromDate} — ${facts.period?.toDate} найдено ${summaries.reduce((sum, item) => sum + item.entryCount, 0)} записей. Итоги разделены по валютам и типам; смотрите данные журнала ниже.`
    : `For ${facts.period?.fromDate} through ${facts.period?.toDate}, ${summaries.reduce((sum, item) => sum + item.entryCount, 0)} ledger entries were found. Totals stay separated by currency and kind; see the ledger data below.`;
}
