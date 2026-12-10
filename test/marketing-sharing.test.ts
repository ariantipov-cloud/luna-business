import assert from "node:assert/strict";
import test from "node:test";
import { shareMarketingContent } from "../public/marketing-sharing.js";

test("shares the explicitly selected campaign text through the device share sheet", async () => {
  const calls: unknown[] = [];
  const platform = {
    share(payload: unknown) { calls.push(payload); }
  };

  assert.equal(await shareMarketingContent(platform, { title: "Campaign", text: "Synthetic campaign draft" }), "shared_text");
  assert.deepEqual(calls, [{ title: "Campaign", text: "Synthetic campaign draft" }]);
});

test("attaches the image only when the browser confirms file sharing support", async () => {
  const file = { name: "synthetic-campaign.png" };
  const calls: unknown[] = [];
  const platform = {
    canShare(data: { files: unknown[] }) { return data.files[0] === file; },
    share(payload: unknown) { calls.push(payload); }
  };

  assert.equal(await shareMarketingContent(platform, {
    title: "Campaign image",
    text: "Synthetic caption",
    files: [file]
  }), "shared_file");
  assert.deepEqual(calls, [{ title: "Campaign image", text: "Synthetic caption", files: [file] }]);
});

test("falls back to sharing text when the browser cannot share the image", async () => {
  const calls: unknown[] = [];
  const platform = {
    canShare() { return false; },
    share(payload: unknown) { calls.push(payload); }
  };

  assert.equal(await shareMarketingContent(platform, {
    title: "Campaign image",
    text: "Synthetic caption",
    files: [{ name: "synthetic-campaign.png" }]
  }), "shared_text");
  assert.deepEqual(calls, [{ title: "Campaign image", text: "Synthetic caption" }]);
});

test("does not report a user-cancelled share as a failure", async () => {
  const platform = { share() { throw new DOMException("Cancelled", "AbortError"); } };
  assert.equal(await shareMarketingContent(platform, { title: "Campaign", text: "Synthetic draft" }), "cancelled");
});

test("reports unavailable or failed sharing without changing the selected content", async () => {
  assert.equal(await shareMarketingContent({}, { title: "Campaign", text: "Synthetic draft" }), "unavailable");
  assert.equal(await shareMarketingContent({ share() { throw new Error("synthetic failure"); } }, {
    title: "Campaign",
    text: "Synthetic draft"
  }), "failed");
  assert.equal(await shareMarketingContent({ share() {} }, { title: "Campaign", text: "  " }), "unavailable");
});
