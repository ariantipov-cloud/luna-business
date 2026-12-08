import assert from "node:assert/strict";
import test from "node:test";
import { parseBookingDeepLink } from "../src/booking-links.ts";

const BOT_USERNAME = "example_business_bot";

test("parses a supported main Mini App booking deep link", () => {
  assert.deepEqual(
    parseBookingDeepLink(`https://t.me/${BOT_USERNAME}?startapp=booking_demo-123`, BOT_USERNAME),
    { botUsername: BOT_USERNAME, bookingId: "demo-123" }
  );
});

test("parses a supported named Mini App booking deep link", () => {
  assert.deepEqual(
    parseBookingDeepLink(`https://t.me/${BOT_USERNAME}/booking?startapp=booking_demo_456`, BOT_USERNAME),
    { botUsername: BOT_USERNAME, appShortName: "booking", bookingId: "demo_456" }
  );
});

test("rejects unsafe URLs, identifiers, and ambiguous query parameters", () => {
  const invalidLinks = [
    `http://t.me/${BOT_USERNAME}?startapp=booking_demo`,
    `https://evil.example/${BOT_USERNAME}?startapp=booking_demo`,
    `https://t.me/${BOT_USERNAME}/extra/path?startapp=booking_demo`,
    `https://t.me/${BOT_USERNAME}?startapp=booking_demo&next=https://evil.example`,
    `https://t.me/${BOT_USERNAME}?startapp=booking_demo&startapp=booking_other`,
    `https://t.me/${BOT_USERNAME}?startapp=booking_%2Fadmin`,
    `https://t.me/${BOT_USERNAME}?startapp=other_demo`,
    `https://user@t.me/${BOT_USERNAME}?startapp=booking_demo`,
    `https://t.me/${BOT_USERNAME}#fragment?startapp=booking_demo`
  ];

  for (const link of invalidLinks) {
    assert.equal(parseBookingDeepLink(link, BOT_USERNAME), null, link);
  }
});

test("rejects values outside the accepted identifier and bot-name sizes", () => {
  assert.equal(parseBookingDeepLink("not a URL", BOT_USERNAME), null);
  assert.equal(parseBookingDeepLink(`https://t.me/${BOT_USERNAME}?startapp=booking_${"x".repeat(49)}`, BOT_USERNAME), null);
  assert.equal(parseBookingDeepLink(`https://t.me/${BOT_USERNAME}?startapp=booking_demo`, "bad"), null);
});
