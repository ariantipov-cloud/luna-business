import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createAppServer } from "../src/app.ts";
import { MemoryTenantRepository } from "../src/memory-repository.ts";
import { BOOKING_CONSENT_NOTICE } from "../src/booking-requests.ts";
import {
  buildSignedInitData,
  SYNTHETIC_BOT_TOKEN,
  SYNTHETIC_OWNER_ID,
  SYNTHETIC_TENANT_ID
} from "../synthetic-fixtures.ts";

const NOW_SECONDS = 1_800_000_000;
const SECURITY_POLICY_PREFIX = "default-src 'none'; script-src 'self' https://telegram.org";

async function startServer(repository = new MemoryTenantRepository()) {
  const server = createAppServer({
    webhookSecret: "synthetic-dashboard-test-only",
    botToken: SYNTHETIC_BOT_TOKEN,
    botUsername: "synthetic_dashboard_bot",
    repository,
    nowSeconds: () => NOW_SECONDS,
    secureCookies: false,
    sessionPersistenceAvailable: true
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address !== null && typeof address !== "string");
  if (address === null || typeof address === "string") throw new Error("Expected a local listener");
  return { server, origin: `http://127.0.0.1:${address.port}` };
}

async function closeServer(server: ReturnType<typeof createAppServer>): Promise<void> {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}

test("serves dashboard assets locally with restrictive security headers", async () => {
  const { server, origin } = await startServer();
  try {
    const html = await fetch(origin);
    assert.equal(html.status, 200);
    assert.match(html.headers.get("content-type") ?? "", /^text\/html; charset=utf-8$/);
    assert.match(html.headers.get("content-security-policy") ?? "", /default-src 'none'/);
    assert.match(html.headers.get("content-security-policy") ?? "", /script-src 'self' https:\/\/telegram\.org/);
    assert.match(html.headers.get("content-security-policy") ?? "", /connect-src 'self'/);
    assert.equal(html.headers.get("x-content-type-options"), "nosniff");
    assert.equal(html.headers.get("referrer-policy"), "no-referrer");
    const htmlText = await html.text();
    assert.match(htmlText, /https:\/\/telegram\.org\/js\/telegram-web-app\.js\?65/);
    assert.match(htmlText, /type="module" src="\/owner-dashboard\.js"/);
    assert.match(htmlText, /href="\/owner-dashboard\.css"/);
    assert.match(htmlText, /id="finance-title">Manual ledger/);
    assert.match(htmlText, /id="owner-attention-title">What needs your attention/);
    assert.match(htmlText, /id="owner-attention-refresh"/);
    assert.match(htmlText, /id="owner-attention-list"/);
    assert.match(htmlText, /do not mean a payment was processed/);
    assert.match(htmlText, /id="marketing-form"/);
    assert.match(htmlText, /shows the exact profile, brief, service facts, availability periods, and campaign examples/);
    assert.match(htmlText, /id="marketing-profile-form"/);
    assert.match(htmlText, /Suggest three campaign ideas/);
    assert.match(htmlText, /id="marketing-ideas-panel"/);
    assert.match(htmlText, /id="marketing-save"/);
    assert.match(htmlText, /id="marketing-share"/);
    assert.match(htmlText, /AI drafts can contain mistakes/);
    assert.match(htmlText, /id="marketing-visual-panel"/);
    assert.match(htmlText, /id="marketing-visual-canvas"/);
    assert.match(htmlText, /id="marketing-visual-share"/);
    assert.match(htmlText, /passed to the app you choose/);
    assert.match(htmlText, /id="marketing-campaign-list"/);
    assert.match(htmlText, /id="marketing-example-status"/);
    assert.match(htmlText, /id="assistant-form"/);
    assert.match(htmlText, /id="assistant-review"/);
    assert.match(htmlText, /id="assistant-message-form"/);
    assert.match(htmlText, /id="follow-up-contact-list"/);
    assert.match(htmlText, /id="client-create-form"/);
    assert.match(htmlText, /id="client-list"/);
    assert.match(htmlText, /Telegram, Instagram, and VK are labels only/);
    assert.match(htmlText, /name="profileUrl"/);
    assert.match(htmlText, /id="telegram-setup-steps"/);
    assert.match(htmlText, /Secretary Mode/);
    assert.match(htmlText, /Only Selected Chats/);
    assert.match(htmlText, /optional Read Messages right only lets the bot mark messages as read/);
    assert.match(htmlText, /leave “Reply to Messages” off/);
    assert.match(htmlText, /Do not disconnect the LUNA webhook here or repeat a reconnect that has already succeeded/);
    assert.match(htmlText, /press “Refresh status”/);
    assert.match(htmlText, /use the diagnostic below before changing Telegram settings again/);
    assert.match(htmlText, /Do not disconnect the LUNA webhook here/);
    assert.match(htmlText, /id="telegram-business-connection-diagnostic"/);
    assert.match(htmlText, /id="telegram-status-refresh-result"[^>]*role="status"[^>]*aria-live="polite"/);
    assert.match(htmlText, /First open this LUNA workspace in Telegram with the account that owns the Business chats, and wait for the owner dashboard to load/);
    assert.match(htmlText, /connect this bot from that same account/);
    assert.match(htmlText, /id="telegram-webhook-check"[^>]*>Refresh status/);
    assert.match(htmlText, /id="telegram-webhook-check"[^>]*disabled/);
    assert.match(htmlText, /does not enable AI analysis or automatic replies/);
    assert.match(htmlText, /id="assistant-message-review"/);
    assert.match(htmlText, /id="assistant-message-review-confirm"/);
    assert.match(htmlText, /id="assistant-message-draft"/);
    assert.match(htmlText, /Service prices and customer requests, names, chats, bookings, or appointments are not included/);
    assert.match(htmlText, /you decide whether to copy and send it yourself/);
    assert.match(htmlText, /id="assistant-voice-button"/);
    assert.match(htmlText, /id="assistant-voice-language"/);
    assert.match(htmlText, /id="client-name-voice" data-luna-voice-button/);
    assert.match(htmlText, /id="client-source-detail-voice" data-luna-voice-button/);
    assert.match(htmlText, /id="client-contact-label-voice" data-luna-voice-button/);
    assert.match(htmlText, /id="client-contact-value-voice" data-luna-voice-button/);
    assert.match(htmlText, /id="client-voice-status"[^>]*role="status"[^>]*aria-live="polite"/);
    assert.match(htmlText, /id="assistant-availability-form"/);
    assert.match(htmlText, /id="assistant-availability-voice-button"/);
    assert.match(htmlText, /id="assistant-availability-voice-status"/);
    assert.match(htmlText, /id="assistant-action-provider-review"/);
    assert.match(htmlText, /id="assistant-action-save-confirm"/);
    assert.match(htmlText, /id="assistant-ledger-entry-form"/);
    assert.match(htmlText, /id="assistant-ledger-entry-voice-button"/);
    assert.match(htmlText, /id="assistant-ledger-entry-voice-status"/);
    assert.match(htmlText, /id="assistant-ledger-entry-provider-review"/);
    assert.match(htmlText, /id="assistant-ledger-entry-save-confirm"/);
    assert.match(htmlText, /on-device speech recognition/);
    assert.match(htmlText, /question is used only to choose a supported read-only tool and is never sent to an AI provider/);
    assert.match(htmlText, /Only drafts marked Useful can be selected/);
    assert.match(htmlText, /the first 3,000 characters of each selected draft are sent/);
    assert.match(htmlText, /History and feedback stay in this workspace/);
    assert.match(htmlText, /Preview — no API call/);
    assert.match(htmlText, /Nothing is posted or sent/);
    assert.match(htmlText, /id="public-booking-link-panel"/);
    assert.match(htmlText, /Share this link so clients can send a booking request/);
    assert.doesNotMatch(htmlText, /<script(?:\s[^>]*?)?>\s*[^<]/i);
    assert.doesNotMatch(htmlText, /\son[a-z]+\s*=/i);

    const script = await fetch(`${origin}/owner-dashboard.js`);
    assert.equal(script.status, 200);
    assert.match(script.headers.get("content-type") ?? "", /^text\/javascript/);
    assert.equal(script.headers.get("content-security-policy"), html.headers.get("content-security-policy"));
    const telegramStatusModule = await fetch(`${origin}/telegram-status.js`);
    assert.equal(telegramStatusModule.status, 200);
    assert.match(telegramStatusModule.headers.get("content-type") ?? "", /^text\/javascript/);
    const scriptText = await script.text();
    assert.doesNotMatch(scriptText, /\b(?:localStorage|sessionStorage)\b/);
    assert.doesNotMatch(scriptText, /\.innerHTML\b/);
    assert.match(scriptText, /confirms update delivery only; the selected Business account must also be linked below/);
    assert.match(scriptText, /This link is saved only after LUNA receives Telegram’s Business connection update/);
    assert.match(scriptText, /Press “Refresh status” below to recheck it/);
    assert.match(scriptText, /same Telegram account that opened this workspace/);
    assert.match(scriptText, /Read messages.*will not create the workspace link/);
    assert.doesNotMatch(scriptText, /disconnect and reconnect LUNA Business/);
    assert.match(scriptText, /credentials:\s*"same-origin"/);
    assert.match(scriptText, /marketingProviderStatus/);
    assert.match(scriptText, /marketingDraft\.textContent = result\.draft/);
    assert.match(scriptText, /title: "Business profile sent"/);
    assert.match(scriptText, /title: "Campaign brief sent"/);
    assert.match(scriptText, /title: "Selected active services sent"/);
    assert.match(scriptText, /title: "Selected free calendar periods sent/);
    assert.match(scriptText, /title: "Selected campaign examples sent"/);
    assert.match(scriptText, /confirmProviderReview/);
    assert.match(scriptText, /campaign\.draft\.slice\(0, 3_000\)/);
    assert.match(scriptText, /JSON\.stringify\(exampleText\)/);
    assert.match(scriptText, /marketingCampaignCard/);
    assert.match(scriptText, /clientCard/);
    assert.match(scriptText, /loadClientNotes/);
    assert.match(scriptText, /Private note saved/);
    assert.match(scriptText, /These notes stay in this workspace and are not sent to AI/);
    assert.match(scriptText, /link\.rel = "noopener noreferrer"/);
    assert.match(scriptText, /publicBookingLink\.href/);
    assert.match(scriptText, /navigator\.clipboard\.writeText\(publicBookingLink\.href\)/);
    assert.match(scriptText, /marketingProfileForm/);
    assert.match(scriptText, /selectedMarketingExampleIds/);
    assert.match(scriptText, /campaignExampleIds: exampleIds/);
    assert.match(scriptText, /tone and structure only/);
    assert.match(scriptText, /\/api\/owner\/marketing\/ideas/);
    assert.match(scriptText, /applyMarketingIdea/);

    const providerReviewScript = await fetch(`${origin}/ai-provider-review.js`);
    assert.equal(providerReviewScript.status, 200);
    assert.match(providerReviewScript.headers.get("content-type") ?? "", /^text\/javascript/);
    assert.equal(providerReviewScript.headers.get("content-security-policy"), html.headers.get("content-security-policy"));
    const providerReviewText = await providerReviewScript.text();
    assert.match(providerReviewText, /Review what will be sent/);
    assert.match(providerReviewText, /Cancel — send nothing/);
    assert.match(providerReviewText, /No client names, contact details, bookings, appointment information, or chat messages are included/);
    assert.doesNotMatch(providerReviewText, /\.innerHTML\b/);
    assert.match(scriptText, /approvedFactsHash/);
    assert.match(scriptText, /title: "Business profile", content: profileDetails/);
    assert.match(scriptText, /title: "Selected services", content: serviceDetails/);
    assert.match(scriptText, /openMarketingVisuals/);
    assert.match(scriptText, /createMarketingCardModel/);
    assert.match(scriptText, /watchForm\(assistantMessageForm\)/);

    const idempotencyScript = await fetch(`${origin}/ai-idempotency.js`);
    assert.equal(idempotencyScript.status, 200);
    assert.equal(idempotencyScript.headers.get("content-security-policy"), html.headers.get("content-security-policy"));
    const idempotencyScriptText = await idempotencyScript.text();
    assert.match(idempotencyScriptText, /sessionStorage/);
    assert.match(idempotencyScriptText, /luna\.ai-request\./);
    assert.doesNotMatch(idempotencyScriptText, /localStorage/);
    assert.doesNotMatch(idempotencyScriptText, /setItem\([^,]+,\s*(?:body|token|cookie|prompt)/i);
    const apiErrorsScript = await fetch(`${origin}/api-errors.js`);
    assert.equal(apiErrorsScript.status, 200);
    assert.equal(apiErrorsScript.headers.get("content-security-policy"), html.headers.get("content-security-policy"));
    assert.match(await apiErrorsScript.text(), /ai_spend_limits_not_configured/);

    const assistantScript = await fetch(`${origin}/assistant-dashboard.js`);
    assert.equal(assistantScript.status, 200);
    assert.match(assistantScript.headers.get("content-type") ?? "", /^text\/javascript/);
    assert.equal(assistantScript.headers.get("content-security-policy"), html.headers.get("content-security-policy"));
    const assistantScriptText = await assistantScript.text();
    assert.doesNotMatch(assistantScriptText, /\.innerHTML\b/);
    assert.match(assistantScriptText, /approvedFactsHash/);
    assert.match(assistantScriptText, /approvedUsageQuoteHash/);
    assert.match(assistantScriptText, /Maximum LUNA reservation estimate/);
    assert.match(assistantScriptText, /\/api\/owner\/assistant\/message-draft/);
    assert.match(assistantScriptText, /navigator\.clipboard\.writeText/);
    assert.match(assistantScriptText, /openReturnVisitDraft\(serviceId\)/);
    assert.match(assistantScriptText, /This client's name and contact details stay in LUNA/);
    assert.match(assistantScriptText, /LUNA will not send it/);
    assert.doesNotMatch(assistantScriptText, /\/api\/owner\/assistant\/message-draft\/send/);
    assert.match(assistantScriptText, /aggregated appointment counts by saved local date and status/);
    assert.match(assistantScriptText, /client names, contact details, chat messages, and individual booking details are not included/);
    assert.match(assistantScriptText, /processLocally = true/);
    assert.match(assistantScriptText, /Recognition\.available/);
    assert.match(assistantScriptText, /Recognition\.install/);
    assert.match(assistantScriptText, /export function handleClientListLoadFailure/);
    const ownerDashboardScript = await fetch(`${origin}/owner-dashboard.js`);
    assert.equal(ownerDashboardScript.status, 200);
    const ownerDashboardScriptText = await ownerDashboardScript.text();
    assert.match(ownerDashboardScriptText, /from \"\.\/ai-provider-selection\.js\"/);
    assert.match(ownerDashboardScriptText, /from "\.\/ai-usage-summary\.js"/);
    assert.match(ownerDashboardScriptText, /from "\.\/assistant-dashboard\.js"/);
    assert.match(ownerDashboardScriptText, /loadAiUsageSummary\(\)/);
    assert.match(ownerDashboardScriptText, /requestJson\(\"\/api\/owner\/attention\"\)/);
    assert.match(ownerDashboardScriptText, /Confirmed appointments in the next 24 hours/);
    assert.match(ownerDashboardScriptText, /Review suggestions/);
    assert.match(ownerDashboardScriptText, /visibilitychange/);
    assert.match(ownerDashboardScriptText, /ownerAssistant\.startVoiceInput/);
    assert.match(ownerDashboardScriptText, /wireVoiceInputButton\(noteVoiceButton/);
    assert.match(ownerDashboardScriptText, /ownerAssistant\.refreshVoiceButtons\(\)/);
    assert.match(ownerDashboardScriptText, /ownerAssistant\.voiceInputInProgress\(\)/);
    assert.match(ownerDashboardScriptText, /function preserveClientNoteDraftsAndStopVoice\(\)/);
    assert.match(ownerDashboardScriptText, /handleClientListLoadFailure\(\{\s*sessionActive: authenticated && !sessionExpired/);
    assert.match(ownerDashboardScriptText, /ownerAssistant\.voiceInputControlsWithin\(clientList\)/);
    assert.match(ownerDashboardScriptText, /ownerAssistant\.stopVoiceInputForTarget\(\s*clientList/);
    assert.match(ownerDashboardScriptText, /pendingClientNoteDrafts\.set\(clientId, noteInput\.value\)/);
    const sessionExpiredHandler = ownerDashboardScriptText.match(/function markSessionExpired\(\) \{[\s\S]*?\n\}/)?.[0] ?? "";
    assert.match(sessionExpiredHandler, /ownerAssistant\.stopVoiceInput\(/);
    assert.match(sessionExpiredHandler, /pendingClientNoteDrafts\.clear\(\)/);
    assert.match(ownerDashboardScriptText, /noteInput\.dispatchEvent\(new Event\("input", \{ bubbles: true \}\)\)/);
    assert.match(ownerDashboardScriptText, /card\.dataset\.clientId = client\.clientId/);
    assert.match(ownerDashboardScriptText, /noteVoiceStatus\.textContent = "Unsaved note text was restored after the client list refreshed/);
    assert.match(ownerDashboardScriptText, /function renderClients\(\) \{\s*preserveClientNoteDraftsAndStopVoice\(\);\s*clientList\.replaceChildren\(\)/);
    const loadClientsHandler = ownerDashboardScriptText.match(/async function loadClients\(append = false\) \{[\s\S]*?\n\}/)?.[0] ?? "";
    assert.match(loadClientsHandler, /handleClientListLoadFailure/);
    assert.match(loadClientsHandler, /sessionActive: authenticated && !sessionExpired/);
    assert.match(loadClientsHandler, /if \(!showLoadError\) return/);
    assert.match(ownerDashboardScriptText, /data-client-note-form/);
    assert.match(ownerDashboardScriptText, /if \(pendingClientNoteDrafts\.size > 0\) return true/);
    const voiceButtonBinding = ownerDashboardScriptText.match(/function wireVoiceInputButton\([\s\S]*?\n\}/)?.[0] ?? "";
    assert.match(voiceButtonBinding, /ownerAssistant\.startVoiceInput/);
    assert.doesNotMatch(voiceButtonBinding, /requestJson|createClient|createClientNote|\.submit\(/);
    assert.doesNotMatch(ownerDashboardScriptText, /usage\.spentUsd\} charged/);
    const aiUsageScript = await fetch(origin + "/ai-usage-summary.js");
    assert.equal(aiUsageScript.status, 200);
    assert.match(aiUsageScript.headers.get("content-type") ?? "", /^text\/javascript/);
    assert.equal(aiUsageScript.headers.get("content-security-policy"), html.headers.get("content-security-policy"));
    const aiUsageSummaryText = await aiUsageScript.text();
    assert.match(aiUsageSummaryText, /LUNA-tracked AI cost for this workspace this month/);
    assert.match(aiUsageSummaryText, /Provider invoices may differ/);
    const providerSelectionScript = await fetch(`${origin}/ai-provider-selection.js`);
    assert.equal(providerSelectionScript.status, 200);
    assert.match(providerSelectionScript.headers.get("content-type") ?? "", /^text\/javascript/);
    assert.equal(providerSelectionScript.headers.get("content-security-policy"), html.headers.get("content-security-policy"));
    const providerSelectionText = await providerSelectionScript.text();
    assert.match(providerSelectionText, /readyProviders\.openai === true \? \"openai\" : \"mock\"/);
    assert.match(ownerDashboardScriptText, /Prepare AI return-visit draft/);
    assert.match(ownerDashboardScriptText, /openReturnVisitDraft\(contact\.serviceId\)/);
    assert.match(assistantScriptText, /Dictation added to the question/);
    assert.match(assistantScriptText, /Dictation added to the schedule command/);
    assert.match(assistantScriptText, /Dictation added to the ledger command/);
    assert.match(assistantScriptText, /startVoiceInput\(voiceControls\[1\]/);
    assert.match(assistantScriptText, /startVoiceInput\(voiceControls\[2\]/);
    assert.match(assistantScriptText, /controls\.input\.value = combined/);
    assert.match(assistantScriptText, /if \(voiceInProgress\(\)\)/);
    assert.match(assistantScriptText, /visibilityTarget: document/);
    assert.match(assistantScriptText, /document\.visibilityState !== "hidden"/);
    assert.match(assistantScriptText, /approvedCommandHash/);
    assert.match(assistantScriptText, /availability\/confirm/);
    assert.match(assistantScriptText, /ledger-entry\/confirm/);
    assert.match(assistantScriptText, /approvedEntryHash/);
    assert.match(assistantScriptText, /ledgerEntryAmount\.textContent/);
    assert.doesNotMatch(assistantScriptText, /\.innerHTML\b/);
    assert.doesNotMatch(assistantScriptText, /webkitSpeechRecognition/);
    assert.doesNotMatch(assistantScriptText, /\b(?:form|availabilityForm|ledgerEntryForm)\.submit\(/);

    const marketingVisualsScript = await fetch(`${origin}/marketing-visuals.js`);
    assert.equal(marketingVisualsScript.status, 200);
    assert.match(marketingVisualsScript.headers.get("content-type") ?? "", /^text\/javascript/);
    assert.equal(marketingVisualsScript.headers.get("content-security-policy"), html.headers.get("content-security-policy"));
    assert.match(await marketingVisualsScript.text(), /export function drawMarketingCard/);

    const marketingSharingScript = await fetch(`${origin}/marketing-sharing.js`);
    assert.equal(marketingSharingScript.status, 200);
    assert.match(marketingSharingScript.headers.get("content-type") ?? "", /^text\/javascript/);
    assert.equal(marketingSharingScript.headers.get("content-security-policy"), html.headers.get("content-security-policy"));
    assert.match(await marketingSharingScript.text(), /export async function shareMarketingContent/);

    const ledgerScript = await fetch(`${origin}/ledger-dashboard.js`);
    assert.equal(ledgerScript.status, 200);
    assert.match(ledgerScript.headers.get("content-type") ?? "", /^text\/javascript/);
    assert.equal(ledgerScript.headers.get("content-security-policy"), html.headers.get("content-security-policy"));
    const ledgerScriptText = await ledgerScript.text();
    assert.doesNotMatch(ledgerScriptText, /\b(?:localStorage|sessionStorage)\b/);
    assert.doesNotMatch(ledgerScriptText, /\.innerHTML\b/);
    assert.match(ledgerScriptText, /element\.textContent = String\(value\)/);

    const stylesheet = await fetch(`${origin}/owner-dashboard.css`);
    assert.equal(stylesheet.status, 200);
    assert.match(stylesheet.headers.get("content-type") ?? "", /^text\/css/);
    const stylesheetText = await stylesheet.text();
    assert.match(stylesheetText, /\.marketing-visual-panel\[hidden\]\s*\{\s*display:\s*none;/);
    assert.match(stylesheetText, /\.assistant-review\[hidden\]/);
    assert.match(stylesheetText, /\.owner-attention-panel/);
    assert.match(stylesheetText, /\.owner-attention-item/);
    assert.match(stylesheetText, /@media \(max-width: 760px\)/);

    const bookingPage = await fetch(`${origin}/booking?workspace=ws-${"a".repeat(32)}`);
    assert.equal(bookingPage.status, 200);
    assert.match(bookingPage.headers.get("content-type") ?? "", /^text\/html; charset=utf-8$/);
    assert.equal(bookingPage.headers.get("content-security-policy"), html.headers.get("content-security-policy"));
    const bookingPageText = await bookingPage.text();
    assert.match(bookingPageText, /id="booking-form"/);
    assert.match(bookingPageText, /not confirmed until the service owner approves it/);
    assert.match(bookingPageText, /does not send your details to OpenAI, Grok, or another AI provider/);

    const bookingScript = await fetch(`${origin}/booking.js`);
    assert.equal(bookingScript.status, 200);
    assert.match(bookingScript.headers.get("content-type") ?? "", /^text\/javascript/);
    const bookingScriptText = await bookingScript.text();
    assert.match(bookingScriptText, /api\/public\/booking-consent/);
    assert.match(bookingScriptText, /api\/public\/booking-follow-up-consent/);
    assert.match(bookingScriptText, /api\/public\/workspaces\/\$\{encodeURIComponent\(workspaceSlug\)\}\/booking-requests/);
    assert.doesNotMatch(bookingScriptText, /\.innerHTML\b/);
    assert.doesNotMatch(bookingScriptText, /\b(?:localStorage|sessionStorage)\b/);

    const revokePage = await fetch(`${origin}/booking/revoke`);
    assert.equal(revokePage.status, 200);
    assert.match(await revokePage.text(), /Withdraw a booking request/);
    const revokeScript = await fetch(`${origin}/booking-revoke.js`);
    assert.equal(revokeScript.status, 200);
    assert.match(await revokeScript.text(), /api\/public\/booking-requests\/revoke/);

    const followUpOptOutPage = await fetch(`${origin}/booking/follow-up-opt-out`);
    assert.equal(followUpOptOutPage.status, 200);
    assert.match(await followUpOptOutPage.text(), /Stop follow-up reminders/);
    const followUpOptOutScript = await fetch(`${origin}/booking-follow-up-opt-out.js`);
    assert.equal(followUpOptOutScript.status, 200);
    assert.match(await followUpOptOutScript.text(), /api\/public\/booking-requests\/follow-up-opt-out/);

    const bookingStylesheet = await fetch(`${origin}/booking.css`);
    assert.equal(bookingStylesheet.status, 200);
    assert.match(bookingStylesheet.headers.get("content-type") ?? "", /^text\/css/);

    const health = await fetch(`${origin}/health`);
    assert.equal(health.headers.get("content-security-policy")?.startsWith(SECURITY_POLICY_PREFIX), true);
  } finally {
    await closeServer(server);
  }
});

test("serves the owner dashboard only with an authenticated session for owner APIs", async () => {
  const repository = new MemoryTenantRepository();
  assert.equal(await repository.createWorkspace(SYNTHETIC_TENANT_ID), true);
  assert.equal(await repository.bindOwner(SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID), true);
  await repository.createService(SYNTHETIC_TENANT_ID, {
    title: "Synthetic consultation",
    description: "Synthetic dashboard fixture",
    durationMinutes: 45,
    priceMinor: 4_500,
    currency: "USD"
  });

  const { server, origin } = await startServer(repository);
  try {
    const anonymous = await fetch(`${origin}/api/owner/services`);
    assert.equal(anonymous.status, 401);

    const login = await fetch(`${origin}/api/mini-app/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ initData: buildSignedInitData(SYNTHETIC_BOT_TOKEN, NOW_SECONDS) })
    });
    assert.equal(login.status, 200);
    assert.deepEqual(await login.json(), { ok: true });
    const setCookie = login.headers.get("set-cookie");
    assert.ok(setCookie !== null);
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Strict/);
    const cookie = setCookie.split(";", 1)[0];
    assert.ok(cookie !== undefined);

    const listed = await fetch(`${origin}/api/owner/services`, { headers: { cookie } });
    assert.equal(listed.status, 200);
    const listedBody = await listed.json() as { services: Array<{ title: string }> };
    assert.deepEqual(listedBody.services.map(({ title }) => title), ["Synthetic consultation"]);

    const created = await fetch(`${origin}/api/owner/services`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        title: "Synthetic follow-up",
        description: "Second synthetic fixture",
        durationMinutes: 30,
        priceMinor: 2_500,
        currency: "USD"
      })
    });
    assert.equal(created.status, 201);
    const createdBody = await created.json() as { service: { title: string } };
    assert.equal(createdBody.service.title, "Synthetic follow-up");
  } finally {
    await closeServer(server);
  }
});

test("owner attention is workspace-scoped and returns counts without client identity", async () => {
  const repository = new MemoryTenantRepository();
  const ownerA = SYNTHETIC_OWNER_ID;
  const ownerB = "700000002";
  const workspaceA = "synthetic_attention_workspace_a";
  const workspaceB = "synthetic_attention_workspace_b";
  assert.equal(await repository.createWorkspace(workspaceA, "ws-" + "a".repeat(32)), true);
  assert.equal(await repository.createWorkspace(workspaceB, "ws-" + "b".repeat(32)), true);
  assert.equal(await repository.bindOwner(ownerA, workspaceA), true);
  assert.equal(await repository.bindOwner(ownerB, workspaceB), true);

  await repository.createService(workspaceA, {
    title: "Synthetic attention service",
    description: "Synthetic only",
    durationMinutes: 45,
    priceMinor: 4_500,
    currency: "USD"
  });
  const publicService = (await repository.publicServicesForSlug("ws-" + "a".repeat(32)))?.[0];
  assert.ok(publicService);
  if (publicService === undefined) throw new Error("Expected a synthetic public service");
  const requestCreated = await repository.createBookingRequest("ws-" + "a".repeat(32), {
    requestId: "br-" + "a".repeat(32),
    publicServiceId: publicService.publicServiceId,
    preferredAt: new Date((NOW_SECONDS + 3_600) * 1_000).toISOString(),
    timezoneOffsetMinutes: 0,
    clientName: "Synthetic private booking name",
    contactMethod: "email",
    contactValue: "private-booking@example.test",
    consentVersion: BOOKING_CONSENT_NOTICE.version,
    consentedAtSeconds: NOW_SECONDS,
    revocationTokenHash: "b".repeat(64)
  });
  assert.equal(requestCreated, true);

  const { server, origin } = await startServer(repository);
  try {
    const anonymous = await fetch(origin + "/api/owner/attention");
    assert.equal(anonymous.status, 401);

    async function loginCookie(userId: number): Promise<string> {
      const login = await fetch(origin + "/api/mini-app/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ initData: buildSignedInitData(SYNTHETIC_BOT_TOKEN, NOW_SECONDS, userId) })
      });
      assert.equal(login.status, 200);
      const setCookie = login.headers.get("set-cookie");
      assert.ok(setCookie !== null);
      if (setCookie === null) throw new Error("Expected an owner session cookie");
      const cookie = setCookie.split(";", 1)[0];
      assert.ok(cookie !== undefined);
      if (cookie === undefined) throw new Error("Expected a cookie value");
      return cookie;
    }

    const cookieA = await loginCookie(Number(ownerA));
    const ownerAResponse = await fetch(origin + "/api/owner/attention", { headers: { cookie: cookieA } });
    assert.equal(ownerAResponse.status, 200);
    const ownerASummary = await ownerAResponse.json() as {
      items: Array<{ category: string; count: number }>;
    };
    assert.deepEqual(ownerASummary.items, [{ category: "booking_requests", count: 1 }]);
    const serializedSummary = JSON.stringify(ownerASummary);
    assert.equal(serializedSummary.includes("Synthetic private booking name"), false);
    assert.equal(serializedSummary.includes("private-booking@example.test"), false);
    assert.equal(serializedSummary.includes(workspaceA), false);

    const tenantSelected = await fetch(
      origin + "/api/owner/attention?workspaceId=" + encodeURIComponent(workspaceA),
      { headers: { cookie: cookieA } }
    );
    assert.equal(tenantSelected.status, 400);

    const cookieB = await loginCookie(Number(ownerB));
    const ownerBResponse = await fetch(origin + "/api/owner/attention", { headers: { cookie: cookieB } });
    assert.equal(ownerBResponse.status, 200);
    const ownerBSummary = await ownerBResponse.json() as { items: unknown[] };
    assert.deepEqual(ownerBSummary.items, []);
  } finally {
    await closeServer(server);
  }
});

test("browser dashboard script is a local static asset", async () => {
  const script = await readFile(new URL("../public/owner-dashboard.js", import.meta.url), "utf8");
  assert.match(script, /async function initialize\(\)/);
  assert.match(script, /window\.confirm\("Cancel this appointment\?/);
  assert.match(script, /Press “Refresh status” below to recheck it/);
  assert.match(script, /Read messages.*will not create the workspace link/);
  assert.doesNotMatch(script, /disconnect and reconnect LUNA Business/);
  assert.match(script, /loadBusinessChatAiStatus\(\),\s*loadBusinessChatAiSuggestions\(\)/);
  assert.match(script, /async function refreshTelegramStatus\(\)/);
  assert.match(script, /telegramWebhookCheckButton\.disabled = true/);
});
