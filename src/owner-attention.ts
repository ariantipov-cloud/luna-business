import type { AppointmentCalendarRecord } from "./appointments.ts";
import type { BookingRequestOwnerRecord, FollowUpContactRecord } from "./booking-requests.ts";
import type { BusinessChatAiSuggestionRecord } from "./business-chat.ts";

export type OwnerAttentionCategory =
  | "booking_requests"
  | "upcoming_appointments"
  | "ai_suggestions"
  | "follow_up_contacts";

export interface OwnerAttentionSummary {
  generatedAt: string;
  appointmentWindowEndsAt: string;
  items: Array<{ category: OwnerAttentionCategory; count: number }>;
}

export interface OwnerAttentionInput {
  bookingRequests: readonly BookingRequestOwnerRecord[];
  appointments: readonly AppointmentCalendarRecord[];
  aiSuggestions: readonly BusinessChatAiSuggestionRecord[];
  followUpContacts: readonly FollowUpContactRecord[];
  nowSeconds: number;
}

const APPOINTMENT_WINDOW_SECONDS = 24 * 60 * 60;

/** Builds an owner-only summary from current workspace records; no record details leave this function. */
export function buildOwnerAttentionSummary(input: OwnerAttentionInput): OwnerAttentionSummary {
  if (!Number.isSafeInteger(input.nowSeconds) || input.nowSeconds < 0 ||
      input.nowSeconds > 8_640_000_000_000 - APPOINTMENT_WINDOW_SECONDS) {
    throw new RangeError("nowSeconds must be a non-negative safe integer");
  }

  const nowMilliseconds = input.nowSeconds * 1_000;
  const appointmentWindowEndsAtMilliseconds =
    (input.nowSeconds + APPOINTMENT_WINDOW_SECONDS) * 1_000;
  const upcomingAppointments = input.appointments.filter((appointment) => {
    if (appointment.status !== "confirmed") return false;
    const startMilliseconds = Date.parse(appointment.startAt);
    return Number.isFinite(startMilliseconds) &&
      startMilliseconds >= nowMilliseconds &&
      startMilliseconds < appointmentWindowEndsAtMilliseconds;
  }).length;
  const reviewableAiSuggestions = input.aiSuggestions.filter((suggestion) =>
    suggestion.status === "ready"
  ).length;

  const counts: Array<{ category: OwnerAttentionCategory; count: number }> = [
    { category: "booking_requests", count: input.bookingRequests.length },
    { category: "upcoming_appointments", count: upcomingAppointments },
    { category: "ai_suggestions", count: reviewableAiSuggestions },
    { category: "follow_up_contacts", count: input.followUpContacts.length }
  ];

  return {
    generatedAt: new Date(nowMilliseconds).toISOString(),
    appointmentWindowEndsAt: new Date(appointmentWindowEndsAtMilliseconds).toISOString(),
    items: counts.filter(({ count }) => count > 0)
  };
}
