import assert from "node:assert/strict";
import test from "node:test";
import { buildOwnerAttentionSummary } from "../src/owner-attention.ts";
import type { AppointmentCalendarRecord } from "../src/appointments.ts";
import type { BookingRequestOwnerRecord, FollowUpContactRecord } from "../src/booking-requests.ts";
import type { BusinessChatAiSuggestionRecord } from "../src/business-chat.ts";

const NOW_SECONDS = 1_800_000_000;
const NOW = NOW_SECONDS * 1_000;

function appointment(appointmentId: string, startAt: string, status: AppointmentCalendarRecord["status"] = "confirmed"):
  AppointmentCalendarRecord {
  const startMilliseconds = Date.parse(startAt);
  return {
    appointmentId,
    serviceTitle: "Synthetic consultation",
    clientName: "Synthetic client name must not leave the summary",
    startAt,
    endAt: Number.isFinite(startMilliseconds)
      ? new Date(startMilliseconds + 45 * 60_000).toISOString()
      : "invalid-date",
    utcOffsetMinutes: 0,
    status
  };
}

function bookingRequest(): BookingRequestOwnerRecord {
  return {
    requestId: "br-" + "a".repeat(32),
    publicServiceId: "ps-" + "b".repeat(32),
    serviceTitle: "Synthetic consultation",
    preferredAt: new Date(NOW + 60 * 60_000).toISOString(),
    timezoneOffsetMinutes: 0,
    clientName: "Synthetic private client",
    contactMethod: "email",
    contactValue: "synthetic@example.test",
    consentVersion: "booking-request-v3",
    consentedAt: new Date(NOW).toISOString(),
    createdAt: new Date(NOW).toISOString(),
    status: "pending",
    followUpConsentStatus: "not_given"
  };
}

function aiSuggestion(status: BusinessChatAiSuggestionRecord["status"], suggestionId: string): BusinessChatAiSuggestionRecord {
  return {
    suggestionId,
    connectionId: "synthetic-connection",
    chatHash: "a".repeat(64),
    sourceFingerprint: null,
    sourceState: "current",
    clientLabel: "Synthetic client",
    provider: "openai",
    sourceMessageId: 1,
    createdAtSeconds: NOW_SECONDS,
    expiresAt: new Date(NOW + 60 * 60_000).toISOString(),
    status,
    serviceRequest: "Synthetic bicycle repair request",
    agreedPrice: null,
    bookingStatus: null,
    createdAt: new Date(NOW).toISOString()
  };
}

function followUpContact(): FollowUpContactRecord {
  return {
    requestId: "br-" + "c".repeat(32),
    appointmentId: "ap-" + "d".repeat(32),
    serviceId: "1",
    clientName: "Synthetic follow-up client",
    contactMethod: "email",
    contactValue: "followup@example.test",
    serviceTitle: "Synthetic consultation",
    completedAt: new Date(NOW - 24 * 60 * 60_000).toISOString(),
    expiresAt: new Date(NOW + 365 * 24 * 60 * 60_000).toISOString()
  };
}

test("builds a current, owner-reviewed summary from deterministic workspace facts", () => {
  const summary = buildOwnerAttentionSummary({
    bookingRequests: [bookingRequest()],
    appointments: [
      appointment("inside-window", new Date(NOW + 60 * 60_000).toISOString()),
      appointment("at-window-end", new Date(NOW + 24 * 60 * 60_000).toISOString()),
      appointment("past", new Date(NOW - 1).toISOString()),
      appointment("cancelled", new Date(NOW + 60 * 60_000).toISOString(), "cancelled"),
      appointment("completed", new Date(NOW + 60 * 60_000).toISOString(), "completed"),
      appointment("invalid", "not-a-date")
    ],
    aiSuggestions: [
      aiSuggestion("pending", "pending"),
      aiSuggestion("ready", "ready"),
      aiSuggestion("unavailable", "unavailable")
    ],
    followUpContacts: [followUpContact()],
    nowSeconds: NOW_SECONDS
  });

  assert.equal(summary.generatedAt, new Date(NOW).toISOString());
  assert.equal(summary.appointmentWindowEndsAt, new Date(NOW + 24 * 60 * 60_000).toISOString());
  assert.deepEqual(summary.items, [
    { category: "booking_requests", count: 1 },
    { category: "upcoming_appointments", count: 1 },
    { category: "ai_suggestions", count: 1 },
    { category: "follow_up_contacts", count: 1 }
  ]);
  assert.equal(JSON.stringify(summary).includes("Synthetic private client"), false);
  assert.equal(JSON.stringify(summary).includes("synthetic@example.test"), false);
}); 

test("summary is empty when no current owner action is pending", () => {
  assert.deepEqual(buildOwnerAttentionSummary({
    bookingRequests: [],
    appointments: [appointment("old", new Date(NOW - 1).toISOString())],
    aiSuggestions: [aiSuggestion("unavailable", "unavailable")],
    followUpContacts: [],
    nowSeconds: NOW_SECONDS
  }), {
    generatedAt: new Date(NOW).toISOString(),
    appointmentWindowEndsAt: new Date(NOW + 24 * 60 * 60_000).toISOString(),
    items: []
  });
});

test("rejects invalid summary clocks instead of emitting ambiguous dates", () => {
  assert.throws(() => buildOwnerAttentionSummary({
    bookingRequests: [], appointments: [], aiSuggestions: [], followUpContacts: [], nowSeconds: -1
  }), /non-negative safe integer/);
  assert.throws(() => buildOwnerAttentionSummary({
    bookingRequests: [], appointments: [], aiSuggestions: [], followUpContacts: [], nowSeconds: Number.MAX_SAFE_INTEGER
  }), /non-negative safe integer/);
});
