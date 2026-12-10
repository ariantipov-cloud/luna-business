export interface AvailabilityWindowInput {
  startsAt: string;
  endsAt: string;
}

export interface AvailabilityWindowRecord extends AvailabilityWindowInput {
  windowId: string;
}

export interface AppointmentCalendarRecord {
  appointmentId: string;
  serviceTitle: string;
  clientName?: string;
  startAt: string;
  endAt: string;
  utcOffsetMinutes: number;
  status: "confirmed" | "cancelled" | "completed";
}

export interface AppointmentCalendarPeriod {
  fromDate: string;
  toDate: string;
}

export interface AppointmentDailySummaryRecord {
  localDate: string;
  confirmedCount: number;
  completedCount: number;
  cancelledCount: number;
}

export interface ConfirmedAppointmentInterval {
  startAt: string;
  endAt: string;
}

export interface AppointmentStartInput {
  startAt: string;
  utcOffsetMinutes: number;
}

export type AppointmentConfirmationResult =
  | { status: "confirmed"; appointment: AppointmentCalendarRecord }
  | { status: "not_found" }
  | { status: "unavailable" };

export type AppointmentCompletionResult =
  | { status: "completed"; appointment: AppointmentCalendarRecord }
  | { status: "not_found" }
  | { status: "not_ended" };

const OFFSET_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?([+-])(\d{2}):(\d{2})$/;
const WINDOW_FIELDS = new Set(["startsAt", "endsAt"]);
const CONFIRM_FIELDS = new Set(["startAt"]);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyFields(value: Record<string, unknown>, fields: Set<string>): boolean {
  return Object.keys(value).every((field) => fields.has(field));
}

function parseOffsetDateTime(value: unknown): { instant: string; offsetMinutes: number } | undefined {
  if (typeof value !== "string" || value.length > 35) return undefined;
  const match = OFFSET_DATE_TIME.exec(value);
  if (match === null) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const daysInMonth = [31, ((year % 4 === 0 && year % 100 !== 0) || year % 400 === 0) ? 29 : 28,
    31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  const offsetHours = Number(match[9]);
  const offsetRemainder = Number(match[10]);
  if (daysInMonth === undefined || day < 1 || day > daysInMonth || hour > 23 || minute > 59 || second > 59 ||
      offsetHours > 23 || offsetRemainder > 59 || !Number.isFinite(Date.parse(value))) return undefined;
  const magnitude = offsetHours * 60 + offsetRemainder;
  return {
    instant: new Date(Date.parse(value)).toISOString(),
    offsetMinutes: match[8] === "+" ? magnitude : -magnitude
  };
}

export function parseAvailabilityWindowInput(value: unknown): AvailabilityWindowInput | undefined {
  if (!isObject(value) || !hasOnlyFields(value, WINDOW_FIELDS)) return undefined;
  const startsAt = parseOffsetDateTime(value.startsAt);
  const endsAt = parseOffsetDateTime(value.endsAt);
  if (startsAt === undefined || endsAt === undefined || Date.parse(startsAt.instant) >= Date.parse(endsAt.instant)) {
    return undefined;
  }
  return { startsAt: startsAt.instant, endsAt: endsAt.instant };
}

export function parseAppointmentStartInput(value: unknown): AppointmentStartInput | undefined {
  if (!isObject(value) || !hasOnlyFields(value, CONFIRM_FIELDS)) return undefined;
  const start = parseOffsetDateTime(value.startAt);
  return start === undefined ? undefined : { startAt: start.instant, utcOffsetMinutes: start.offsetMinutes };
}

export function validAvailabilityWindowId(windowId: string): boolean {
  return /^av-[a-f0-9]{32}$/.test(windowId);
}

export function validAppointmentId(appointmentId: string): boolean {
  return /^ap-[a-f0-9]{32}$/.test(appointmentId);
}
