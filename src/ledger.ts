import { randomBytes } from "node:crypto";

const CURRENCY_CODES = new Set(Intl.supportedValuesOf("currency"));
const ENTRY_FIELDS = new Set(["amountMinor", "currency", "kind", "category", "description", "businessDate"]);
const PATCH_FIELDS = ENTRY_FIELDS;
const LIST_QUERY_FIELDS = new Set(["from", "to", "page", "pageSize"]);
const SUMMARY_QUERY_FIELDS = new Set(["from", "to"]);
const MAX_AMOUNT_MINOR = 2_147_483_647;
const MAX_CATEGORY_LENGTH = 80;
const MAX_DESCRIPTION_LENGTH = 500;
const MAX_PERIOD_DAYS = 366;
const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 100;
const MAX_PAGE = 10_000;

export type LedgerKind = "income" | "expense";

export interface LedgerEntryInput {
  amountMinor: number;
  currency: string;
  kind: LedgerKind;
  category: string;
  description?: string;
  businessDate: string;
}

export interface LedgerEntryPatch {
  amountMinor?: number;
  currency?: string;
  kind?: LedgerKind;
  category?: string;
  description?: string | null;
  businessDate?: string;
}

export interface LedgerEntryRecord extends LedgerEntryInput {
  entryId: string;
}

export interface LedgerEntryListOptions {
  fromDate?: string;
  toDate?: string;
  limit: number;
  offset: number;
}

export interface LedgerSummaryRecord {
  currency: string;
  kind: LedgerKind;
  entryCount: number;
  amountMinor: string;
}

export interface LedgerPeriod {
  fromDate: string;
  toDate: string;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyFields(value: Record<string, unknown>, fields: Set<string>): boolean {
  return Object.keys(value).every((field) => fields.has(field));
}

function validAmountMinor(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= MAX_AMOUNT_MINOR;
}

function normalizedCurrency(value: unknown): string | undefined {
  if (typeof value !== "string" || !/^[A-Za-z]{3}$/.test(value)) return undefined;
  const currency = value.toUpperCase();
  return CURRENCY_CODES.has(currency) ? currency : undefined;
}

function validKind(value: unknown): value is LedgerKind {
  return value === "income" || value === "expense";
}

function normalizedCategory(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const category = value.trim();
  return category.length > 0 && category.length <= MAX_CATEGORY_LENGTH ? category : undefined;
}

function normalizedDescription(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const description = value.trim();
  return description.length > 0 && description.length <= MAX_DESCRIPTION_LENGTH ? description : undefined;
}

export function isIsoBusinessDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validPeriod(fromDate: unknown, toDate: unknown): boolean {
  if (!isIsoBusinessDate(fromDate) || !isIsoBusinessDate(toDate)) return false;
  const days = (Date.parse(`${toDate}T00:00:00.000Z`) - Date.parse(`${fromDate}T00:00:00.000Z`)) / 86_400_000;
  return days >= 0 && days < MAX_PERIOD_DAYS;
}

export function parseLedgerEntryInput(value: unknown): LedgerEntryInput | undefined {
  if (!isObject(value) || !hasOnlyFields(value, ENTRY_FIELDS)) return undefined;
  const currency = normalizedCurrency(value.currency);
  const category = normalizedCategory(value.category);
  const description = value.description === undefined ? undefined : normalizedDescription(value.description);
  if (!validAmountMinor(value.amountMinor) || currency === undefined || !validKind(value.kind) || category === undefined ||
      (value.description !== undefined && description === undefined) || !isIsoBusinessDate(value.businessDate)) return undefined;
  return {
    amountMinor: value.amountMinor,
    currency,
    kind: value.kind,
    category,
    ...(description === undefined ? {} : { description }),
    businessDate: value.businessDate
  };
}

export function parseLedgerDecimalAmount(amountText: unknown, currencyValue: unknown): number | undefined {
  const currency = normalizedCurrency(currencyValue);
  if (currency === undefined || typeof amountText !== "string" || amountText.length > 32) return undefined;
  const match = /^(0|[1-9][0-9]*)(?:\.([0-9]+))?$/.exec(amountText.trim());
  if (match === null) return undefined;
  const wholeText = match[1];
  const fractionText = match[2] ?? "";
  if (wholeText === undefined) return undefined;
  const fractionDigits = new Intl.NumberFormat("en", { style: "currency", currency })
    .resolvedOptions().maximumFractionDigits ?? 0;
  if (fractionText.length > fractionDigits) return undefined;
  const scale = 10n ** BigInt(fractionDigits);
  const amountMinor = BigInt(wholeText) * scale + BigInt(fractionText.padEnd(fractionDigits, "0") || "0");
  if (amountMinor <= 0n || amountMinor > BigInt(MAX_AMOUNT_MINOR)) return undefined;
  return Number(amountMinor);
}

export function parseLedgerEntryPatch(value: unknown): LedgerEntryPatch | undefined {
  if (!isObject(value) || Object.keys(value).length === 0 || !hasOnlyFields(value, PATCH_FIELDS)) return undefined;
  const patch: LedgerEntryPatch = {};
  if (Object.hasOwn(value, "amountMinor")) {
    if (!validAmountMinor(value.amountMinor)) return undefined;
    patch.amountMinor = value.amountMinor;
  }
  if (Object.hasOwn(value, "currency")) {
    const currency = normalizedCurrency(value.currency);
    if (currency === undefined) return undefined;
    patch.currency = currency;
  }
  if (Object.hasOwn(value, "kind")) {
    if (!validKind(value.kind)) return undefined;
    patch.kind = value.kind;
  }
  if (Object.hasOwn(value, "category")) {
    const category = normalizedCategory(value.category);
    if (category === undefined) return undefined;
    patch.category = category;
  }
  if (Object.hasOwn(value, "description")) {
    if (value.description === null) {
      patch.description = null;
    } else {
      const description = normalizedDescription(value.description);
      if (description === undefined) return undefined;
      patch.description = description;
    }
  }
  if (Object.hasOwn(value, "businessDate")) {
    if (!isIsoBusinessDate(value.businessDate)) return undefined;
    patch.businessDate = value.businessDate;
  }
  return patch;
}

function queryValuesAreUniqueAndKnown(params: URLSearchParams, fields: Set<string>): boolean {
  const seen = new Set<string>();
  for (const [key] of params) {
    if (!fields.has(key) || seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}

function parsePeriod(params: URLSearchParams, required: boolean): LedgerPeriod | undefined | null {
  const fromValues = params.getAll("from");
  const toValues = params.getAll("to");
  if (fromValues.length > 1 || toValues.length > 1) return null;
  if (fromValues.length === 0 && toValues.length === 0) return required ? null : undefined;
  const fromDate = fromValues[0];
  const toDate = toValues[0];
  if (typeof fromDate !== "string" || typeof toDate !== "string" || !validPeriod(fromDate, toDate)) return null;
  return { fromDate, toDate };
}

function parsePositiveInteger(value: string | undefined, fallback: number, max: number): number | undefined {
  if (value === undefined) return fallback;
  if (!/^[1-9][0-9]*$/.test(value)) return undefined;
  const number = Number(value);
  return Number.isSafeInteger(number) && number <= max ? number : undefined;
}

export function parseLedgerEntryListQuery(params: URLSearchParams):
  (LedgerEntryListOptions & { page: number; pageSize: number }) | undefined {
  if (!queryValuesAreUniqueAndKnown(params, LIST_QUERY_FIELDS)) return undefined;
  const period = parsePeriod(params, false);
  if (period === null) return undefined;
  const page = parsePositiveInteger(params.get("page") ?? undefined, 1, MAX_PAGE);
  const pageSize = parsePositiveInteger(params.get("pageSize") ?? undefined, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
  if (page === undefined || pageSize === undefined) return undefined;
  return {
    ...(period === undefined ? {} : period),
    limit: pageSize + 1,
    offset: (page - 1) * pageSize,
    page,
    pageSize
  };
}

export function parseLedgerSummaryPeriod(params: URLSearchParams): LedgerPeriod | undefined {
  if (!queryValuesAreUniqueAndKnown(params, SUMMARY_QUERY_FIELDS)) return undefined;
  const period = parsePeriod(params, true);
  return period ?? undefined;
}

export function validLedgerEntryId(entryId: string): boolean {
  return /^le-[a-f0-9]{32}$/.test(entryId);
}

export function newLedgerEntryId(): string {
  return `le-${randomBytes(16).toString("hex")}`;
}
