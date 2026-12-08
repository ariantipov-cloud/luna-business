import type { AvailabilityWindowRecord, ConfirmedAppointmentInterval } from "./appointments.ts";

export interface MarketingOpenWindowFact {
  startsAt: string;
  endsAt: string;
}

const MAX_SELECTED_WINDOWS = 3;
const MAX_OPEN_WINDOWS = 30;
const MARKETING_HORIZON_MS = 60 * 24 * 60 * 60 * 1_000;
const AVAILABILITY_WINDOW_ID_PATTERN = /^av-[a-f0-9]{32}$/;

export function calculateOpenMarketingWindows(
  selectedWindowIds: readonly string[],
  ownerWindows: readonly AvailabilityWindowRecord[],
  appointments: readonly ConfirmedAppointmentInterval[],
  minimumDurationMinutes: number,
  nowMilliseconds: number
): MarketingOpenWindowFact[] | undefined {
  if (selectedWindowIds.length > MAX_SELECTED_WINDOWS || new Set(selectedWindowIds).size !== selectedWindowIds.length ||
      selectedWindowIds.some((id) => !AVAILABILITY_WINDOW_ID_PATTERN.test(id)) ||
      !Number.isSafeInteger(minimumDurationMinutes) || minimumDurationMinutes < 1 || minimumDurationMinutes > 1_440 ||
      !Number.isSafeInteger(nowMilliseconds) || nowMilliseconds < 0) return undefined;
  if (selectedWindowIds.length === 0) return [];

  const windowsById = new Map(ownerWindows.map((window) => [window.windowId, window]));
  const selectedWindows = selectedWindowIds.map((id) => windowsById.get(id));
  if (selectedWindows.some((window) => window === undefined)) return undefined;

  const minimumDurationMs = minimumDurationMinutes * 60_000;
  const horizonEnd = nowMilliseconds + MARKETING_HORIZON_MS;
  if (!Number.isSafeInteger(horizonEnd)) return undefined;
  const occupied: Array<{ start: number; end: number }> = [];
  for (const appointment of appointments) {
    const start = Date.parse(appointment.startAt);
    const end = Date.parse(appointment.endAt);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return undefined;
    occupied.push({ start, end });
  }
  occupied.sort((left, right) => left.start - right.start || left.end - right.end);

  const candidates: Array<{ start: number; end: number }> = [];
  for (const window of selectedWindows) {
    if (window === undefined) return undefined;
    const windowStart = Date.parse(window.startsAt);
    const windowEnd = Date.parse(window.endsAt);
    if (!Number.isFinite(windowStart) || !Number.isFinite(windowEnd) || windowEnd <= windowStart ||
        windowEnd <= nowMilliseconds || windowStart >= horizonEnd) return undefined;

    const start = Math.max(windowStart, nowMilliseconds);
    const end = Math.min(windowEnd, horizonEnd);
    let cursor = start;
    for (const appointment of occupied) {
      if (appointment.end <= cursor || appointment.start >= end) continue;
      if (appointment.start > cursor) {
        candidates.push({ start: cursor, end: Math.min(appointment.start, end) });
      }
      cursor = Math.max(cursor, appointment.end);
      if (cursor >= end) break;
    }
    if (end > cursor) candidates.push({ start: cursor, end });
  }

  candidates.sort((left, right) => left.start - right.start || left.end - right.end);
  const merged: Array<{ start: number; end: number }> = [];
  for (const candidate of candidates) {
    const previous = merged.at(-1);
    if (previous !== undefined && candidate.start <= previous.end) {
      previous.end = Math.max(previous.end, candidate.end);
    } else {
      merged.push({ ...candidate });
    }
  }

  const result = merged.filter((window) => window.end - window.start >= minimumDurationMs);
  if (result.length > MAX_OPEN_WINDOWS) return undefined;
  return result.map((window) => ({
    startsAt: new Date(window.start).toISOString(),
    endsAt: new Date(window.end).toISOString()
  }));
}
