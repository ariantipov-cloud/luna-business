import assert from "node:assert/strict";
import test from "node:test";
import { handleClientListLoadFailure } from "../public/assistant-dashboard.js";

test("a 401 after session expiry does not repopulate detached note drafts", () => {
  const pendingDrafts = new Map([["synthetic-client", "private synthetic draft"]]);
  let stopCalls = 0;
  let preserveCalls = 0;
  let renderErrorCalls = 0;

  const showLoadError = handleClientListLoadFailure({
    sessionActive: false,
    clearPendingDrafts: () => pendingDrafts.clear(),
    stopVoiceInput: () => { stopCalls += 1; },
    preserveDrafts: () => {
      preserveCalls += 1;
      pendingDrafts.set("synthetic-client", "would be repopulated from the visible textarea");
    },
    renderError: () => { renderErrorCalls += 1; }
  });

  assert.equal(showLoadError, false);
  assert.equal(pendingDrafts.size, 0);
  assert.equal(stopCalls, 1);
  assert.equal(preserveCalls, 0);
  assert.equal(renderErrorCalls, 0);
});

test("an active session preserves drafts and renders a recoverable list error", () => {
  const calls = [];
  const showLoadError = handleClientListLoadFailure({
    sessionActive: true,
    clearPendingDrafts: () => calls.push("clear"),
    stopVoiceInput: () => calls.push("stop"),
    preserveDrafts: () => calls.push("preserve"),
    renderError: () => calls.push("render")
  });

  assert.equal(showLoadError, true);
  assert.deepEqual(calls, ["preserve", "render"]);
});
