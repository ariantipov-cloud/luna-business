import { createHash, randomBytes } from "node:crypto";

export const BOOKING_CONSENT_NOTICE = {
  version: "booking-request-v2",
  purpose: "To let the service owner review and respond to this booking request using the contact method you choose.",
  fieldsStored: [
    "The selected active service, referenced internally by its database ID and publicly by an opaque service ID.",
    "Your preferred date and time, including the UTC offset you submitted.",
    "Your name.",
    "One contact method (email or phone) and its value.",
    "This consent notice version and the server-recorded time of consent.",
    "Operational metadata: an opaque request ID, workspace reference, request status, creation and revocation timestamps, and a SHA-256 hash of your one-time revocation token while it remains usable.",
    "If the owner confirms your request, the appointment service and calendar interval may remain after revocation so the owner can keep an anonymous operational calendar record."
  ],
  howToRevoke: "Keep the one-time revocation token shown after submission. Submit it to POST /api/public/booking-requests/revoke. Revocation removes your name and contact method/value. It also removes the selected service and preferred date/time from a pending request, which disappears from the owner's pending list. If the owner already confirmed an appointment, its service and calendar interval may remain on the owner's calendar as non-identifying operational metadata, without your name or contact. The request ID, workspace reference, status, consent version/time, and creation/revocation timestamps remain as non-identifying operational metadata. The one-time token is stored only as a SHA-256 hash, shown only once, and invalid after use. Luna Business never sends it through another channel."
} as const;

export type BookingContactMethod = "email" | "phone";

export interface BookingRequestInput {
  requestId: string;
  publicServiceId: string;
  preferredAt: string;
  timezoneOffsetMinutes: number;
  clientName: string;
  contactMethod: BookingContactMethod;
  contactValue: string;
  consentVersion: string;
  consentedAtSeconds: number;
  revocationTokenHash: string;
}

export interface BookingRequestOwnerRecord {
  requestId: string;
  publicServiceId: string;
  serviceTitle: string;
  preferredAt: string;
  timezoneOffsetMinutes: number;
  clientName: string;
  contactMethod: BookingContactMethod;
  contactValue: string;
  consentVersion: string;
  consentedAt: string;
  createdAt: string;
  status: "pending";
}

const REQUEST_ID_PATTERN = /^br-[a-f0-9]{32}$/;
const PUBLIC_SERVICE_ID_PATTERN = /^ps-[a-f0-9]{32}$/;
const REVOCATION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const REQUEST_FIELDS = new Set([
  "publicServiceId",
  "preferredAt",
  "clientName",
  "contactMethod",
  "contactValue",
  "consent",
  "consentVersion"
]);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyFields(value: Record<string, unknown>): boolean {
  return Object.keys(value).every((field) => REQUEST_FIELDS.has(field));
}

function validDateTime(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 35) return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|([+-])(\d{2}):(\d{2}))$/.exec(value);
  if (match === null) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const daysInMonth = [31, ((year % 4 === 0 && year % 100 !== 0) || year % 400 === 0) ? 29 : 28,
    31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  if (daysInMonth === undefined || day < 1 || day > daysInMonth || hour > 23 || minute > 59 || second > 59) {
    return false;
  }
  if (match[8] !== "Z" && (Number(match[10]) > 23 || Number(match[11]) > 59)) return false;
  return Number.isFinite(Date.parse(value));
}

function timezoneOffsetMinutes(value: string): number {
  const suffix = /(Z|([+-])(\d{2}):(\d{2}))$/.exec(value);
  if (suffix === null || suffix[1] === "Z") return 0;
  const magnitude = Number(suffix[3]) * 60 + Number(suffix[4]);
  return suffix[2] === "+" ? magnitude : -magnitude;
}

function normalizedName(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const name = value.trim();
  if (name.length < 1 || name.length > 100 || /[\u0000-\u001f\u007f]/.test(name)) return undefined;
  return name;
}

function normalizedContact(method: unknown, value: unknown): { method: BookingContactMethod; value: string } | undefined {
  if (typeof value !== "string") return undefined;
  const contact = value.trim();
  if (contact.length === 0 || contact.length > 254 || /[\u0000-\u001f\u007f]/.test(contact)) return undefined;
  if (method === "email" && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contact)) {
    return { method, value: contact };
  }
  if (method === "phone") {
    const digits = contact.replace(/\D/g, "");
    if (/^\+?[0-9][0-9 ()-]*$/.test(contact) && digits.length >= 7 && digits.length <= 15) {
      return { method, value: contact };
    }
  }
  return undefined;
}

export function parseBookingRequestInput(value: unknown): Omit<BookingRequestInput,
  "requestId" | "consentedAtSeconds" | "revocationTokenHash"> | undefined {
  if (!isObject(value) || !hasOnlyFields(value) || value.consent !== true ||
      value.consentVersion !== BOOKING_CONSENT_NOTICE.version ||
      typeof value.publicServiceId !== "string" || !PUBLIC_SERVICE_ID_PATTERN.test(value.publicServiceId) ||
      !validDateTime(value.preferredAt)) return undefined;
  const clientName = normalizedName(value.clientName);
  const contact = normalizedContact(value.contactMethod, value.contactValue);
  if (clientName === undefined || contact === undefined) return undefined;
  return {
    publicServiceId: value.publicServiceId,
    preferredAt: new Date(Date.parse(value.preferredAt)).toISOString(),
    timezoneOffsetMinutes: timezoneOffsetMinutes(value.preferredAt),
    clientName,
    contactMethod: contact.method,
    contactValue: contact.value,
    consentVersion: BOOKING_CONSENT_NOTICE.version
  };
}

export function newBookingRequestId(): string {
  return `br-${randomBytes(16).toString("hex")}`;
}

export function newRevocationToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashRevocationToken(token: string): string | undefined {
  if (!REVOCATION_TOKEN_PATTERN.test(token)) return undefined;
  return createHash("sha256").update(token).digest("hex");
}

export function validBookingRequestId(requestId: string): boolean {
  return REQUEST_ID_PATTERN.test(requestId);
}
