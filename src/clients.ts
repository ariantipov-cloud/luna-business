import { randomBytes } from "node:crypto";

const CLIENT_ID_PATTERN = /^cl-[a-f0-9]{32}$/;
const CONTACT_LABEL_PATTERN = /^[^\u0000-\u001f\u007f]{1,40}$/u;
const SOURCE_PATTERN = /^[^\u0000-\u001f\u007f]{1,64}$/u;
const NAME_PATTERN = /^[^\u0000-\u001f\u007f]{1,120}$/u;
const SOURCE_DETAIL_PATTERN = /^[^\u0000-\u001f\u007f]{1,64}$/u;
const CONTACT_VALUE_PATTERN = /^[^\u0000-\u001f\u007f]{1,160}$/u;
const CLIENT_FIELDS = new Set([
  "name", "source", "sourceDetail", "contactLabel", "contactValue", "profileUrl"
]);

export interface ClientInput {
  name: string;
  source: string;
  sourceDetail?: string;
  contactLabel?: string;
  contactValue?: string;
  profileUrl?: string;
}

export interface ClientRecord extends ClientInput {
  clientId: string;
  createdAt: string;
}

export interface ClientListOptions {
  limit: number;
  offset: number;
}

export function newClientId(): string {
  return `cl-${randomBytes(16).toString("hex")}`;
}

export function validClientId(value: string): boolean {
  return CLIENT_ID_PATTERN.test(value);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalLabel(value: unknown, pattern: RegExp): string | undefined | null {
  if (value === undefined || value === "") return undefined;
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  return pattern.test(normalized) ? normalized : null;
}

function profileUrl(value: unknown): string | undefined | null {
  if (value === undefined || value === "") return undefined;
  if (typeof value !== "string" || value.length > 2_048) return null;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || parsed.hostname.length === 0 ||
      parsed.username.length > 0 || parsed.password.length > 0) return null;
  return parsed.toString();
}

export function parseClientInput(value: unknown): ClientInput | undefined {
  if (!isObject(value) || Object.keys(value).some((key) => !CLIENT_FIELDS.has(key))) return undefined;
  const name = optionalLabel(value.name, NAME_PATTERN);
  const source = optionalLabel(value.source, SOURCE_PATTERN);
  const sourceDetail = optionalLabel(value.sourceDetail, SOURCE_DETAIL_PATTERN);
  const contactLabel = optionalLabel(value.contactLabel, CONTACT_LABEL_PATTERN);
  const contactValue = optionalLabel(value.contactValue, CONTACT_VALUE_PATTERN);
  const url = profileUrl(value.profileUrl);
  if (name === null || source === null || sourceDetail === null || contactLabel === null ||
      contactValue === null || url === null || name === undefined || source === undefined ||
      ((contactLabel === undefined) !== (contactValue === undefined))) return undefined;
  return {
    name,
    source,
    ...(sourceDetail === undefined ? {} : { sourceDetail }),
    ...(contactLabel === undefined ? {} : { contactLabel, contactValue: contactValue as string }),
    ...(url === undefined ? {} : { profileUrl: url })
  };
}

export function parseClientListOffset(value: string | null): number | undefined {
  if (value === null) return 0;
  if (!/^(0|[1-9][0-9]{0,4})$/u.test(value)) return undefined;
  const offset = Number(value);
  return offset <= 10_000 && Number.isSafeInteger(offset) ? offset : undefined;
}
