import { createHash, randomBytes } from "node:crypto";

export const BOOKING_CONSENT_NOTICE = {
  version: "booking-request-v3",
  purpose: "To let the service owner review and respond to this booking request using the contact method you choose.",
  fieldsStored: [
    "The selected active service, referenced internally by its database ID and publicly by an opaque service ID.",
    "Your preferred date and time, including the UTC offset you submitted.",
    "Your name.",
    "One contact method (email or phone) and its value.",
    "This consent notice version and the server-recorded time of consent.",
    "Operational metadata: an opaque request ID, workspace reference, request status, creation and revocation timestamps, and a SHA-256 hash of your private code while the booking can still be withdrawn.",
    "If the owner confirms your request, the appointment service and calendar interval may remain after revocation so the owner can keep an anonymous operational calendar record."
  ],
  howToRevoke: "Save the private code shown once after submission. Use it at /booking/revoke to withdraw the request and remove your name and contact details. If you separately opted into follow-up, the same code can stop those reminders at /booking/follow-up-opt-out without cancelling the booking. The code is stored only as a SHA-256 hash and remains usable for full withdrawal until you withdraw the booking. If the appointment was already confirmed, its service and calendar interval may remain as non-identifying operational metadata. LUNA Business never sends the code through another channel."
} as const;

export const BOOKING_FOLLOW_UP_CONSENT_NOTICE = {
  version: "booking-follow-up-v1",
  purpose: "Allow the service owner to keep your name and chosen contact method after a completed visit so they can prepare a return-visit reminder for their own review. LUNA does not send messages automatically and does not send your name or contact details to an AI provider.",
  retention: "If you opt in, your name and contact details for this booking are kept until 12 months after this appointment's scheduled end. If you book again, you can give separate consent for that new request; it does not extend this booking's retention period. Cancelling or withdrawing the booking removes the follow-up consent.",
  howToRevoke: "Use the private code shown after submission on /booking/follow-up-opt-out to stop reminders without cancelling the booking. You can use the same code on /booking/revoke to withdraw the booking and remove your name and contact details entirely."
} as const;

export type FollowUpConsentStatus = "not_given" | "active" | "revoked" | "expired";

export interface FollowUpContactRecord {
  requestId: string;
  appointmentId: string;
  serviceId: string;
  clientName: string;
  contactMethod: BookingContactMethod;
  contactValue: string;
  serviceTitle: string;
  completedAt: string;
  expiresAt: string;
}

export function followUpExpiryAfterVisit(visitEndAt: string): string | undefined {
  const milliseconds = Date.parse(visitEndAt);
  if (!Number.isFinite(milliseconds)) return undefined;
  const expiresAt = new Date(milliseconds);
  const targetYear = expiresAt.getUTCFullYear() + 1;
  const month = expiresAt.getUTCMonth();
  const day = expiresAt.getUTCDate();
  const daysInTargetMonth = new Date(Date.UTC(targetYear, month + 1, 0)).getUTCDate();
  expiresAt.setUTCFullYear(targetYear, month, Math.min(day, daysInTargetMonth));
  return expiresAt.toISOString();
}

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
  followUpConsentVersion?: string;
  followUpConsentedAtSeconds?: number;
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
  followUpConsentStatus: FollowUpConsentStatus;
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
  "consentVersion",
  "followUpConsent",
  "followUpConsentVersion"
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
      (value.followUpConsent !== undefined && typeof value.followUpConsent !== "boolean") ||
      typeof value.publicServiceId !== "string" || !PUBLIC_SERVICE_ID_PATTERN.test(value.publicServiceId) ||
      !validDateTime(value.preferredAt)) return undefined;
  const followUpConsent = value.followUpConsent === true;
  if (followUpConsent
    ? value.followUpConsentVersion !== BOOKING_FOLLOW_UP_CONSENT_NOTICE.version
    : value.followUpConsentVersion !== undefined) return undefined;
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
    consentVersion: BOOKING_CONSENT_NOTICE.version,
    ...(followUpConsent ? { followUpConsentVersion: BOOKING_FOLLOW_UP_CONSENT_NOTICE.version } : {})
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
