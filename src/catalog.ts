export interface ServiceInput {
  title: string;
  description: string;
  durationMinutes: number;
  priceMinor: number;
  currency: string;
}

export interface ServicePatch {
  title?: string;
  description?: string;
  durationMinutes?: number;
  priceMinor?: number;
  currency?: string;
  isActive?: boolean;
}

export interface ServiceRecord extends ServiceInput {
  serviceId: string;
  isActive: boolean;
}

export interface PublicService {
  publicServiceId: string;
  title: string;
  description: string;
  durationMinutes: number;
  priceMinor: number;
  currency: string;
}

const CURRENCY_CODES = new Set(Intl.supportedValuesOf("currency"));
const CREATE_FIELDS = new Set([
  "title",
  "description",
  "durationMinutes",
  "priceMinor",
  "currency"
]);
const PATCH_FIELDS = new Set([...CREATE_FIELDS, "isActive"]);
const MAX_TITLE_LENGTH = 120;
const MAX_DESCRIPTION_LENGTH = 2_000;
const MAX_DURATION_MINUTES = 1_440;
const MAX_PRICE_MINOR = 2_147_483_647;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyFields(value: Record<string, unknown>, allowedFields: Set<string>): boolean {
  return Object.keys(value).every((field) => allowedFields.has(field));
}

function normalizedTitle(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const title = value.trim();
  return title.length > 0 && title.length <= MAX_TITLE_LENGTH ? title : undefined;
}

function normalizedDescription(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const description = value.trim();
  return description.length <= MAX_DESCRIPTION_LENGTH ? description : undefined;
}

function validDuration(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= MAX_DURATION_MINUTES;
}

function validPrice(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= MAX_PRICE_MINOR;
}

function normalizedCurrency(value: unknown): string | undefined {
  if (typeof value !== "string" || !/^[A-Za-z]{3}$/.test(value)) return undefined;
  const currency = value.toUpperCase();
  return CURRENCY_CODES.has(currency) ? currency : undefined;
}

export function parseServiceInput(value: unknown): ServiceInput | undefined {
  if (!isObject(value) || !hasOnlyFields(value, CREATE_FIELDS)) return undefined;
  const title = normalizedTitle(value.title);
  const description = value.description === undefined ? "" : normalizedDescription(value.description);
  const currency = normalizedCurrency(value.currency);
  if (title === undefined || description === undefined || !validDuration(value.durationMinutes) ||
      !validPrice(value.priceMinor) || currency === undefined) return undefined;
  return {
    title,
    description,
    durationMinutes: value.durationMinutes,
    priceMinor: value.priceMinor,
    currency
  };
}

export function parseServicePatch(value: unknown): ServicePatch | undefined {
  if (!isObject(value) || Object.keys(value).length === 0 || !hasOnlyFields(value, PATCH_FIELDS)) {
    return undefined;
  }

  const patch: ServicePatch = {};
  if (Object.hasOwn(value, "title")) {
    const title = normalizedTitle(value.title);
    if (title === undefined) return undefined;
    patch.title = title;
  }
  if (Object.hasOwn(value, "description")) {
    const description = normalizedDescription(value.description);
    if (description === undefined) return undefined;
    patch.description = description;
  }
  if (Object.hasOwn(value, "durationMinutes")) {
    if (!validDuration(value.durationMinutes)) return undefined;
    patch.durationMinutes = value.durationMinutes;
  }
  if (Object.hasOwn(value, "priceMinor")) {
    if (!validPrice(value.priceMinor)) return undefined;
    patch.priceMinor = value.priceMinor;
  }
  if (Object.hasOwn(value, "currency")) {
    const currency = normalizedCurrency(value.currency);
    if (currency === undefined) return undefined;
    patch.currency = currency;
  }
  if (Object.hasOwn(value, "isActive")) {
    if (typeof value.isActive !== "boolean") return undefined;
    patch.isActive = value.isActive;
  }
  return patch;
}
