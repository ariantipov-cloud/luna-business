import assert from "node:assert/strict";
import test from "node:test";
import { createAppServer } from "../src/app.ts";
import {
  createMockOwnerCustomerMessageDraft,
  createOwnerCustomerMessageProviderInput,
  createOwnerAssistantFacts,
  createOwnerAssistantProviderInput,
  hashOwnerCustomerMessageProviderInput,
  hashOwnerAvailabilityWindow,
  parseMockOwnerAvailabilityWindow,
  parseOwnerAvailabilityCommandRequest,
  parseOwnerAvailabilityConfirmation,
  parseOwnerAvailabilityWindowDraft,
  hashOwnerLedgerEntry,
  parseMockOwnerLedgerEntry,
  parseOwnerLedgerEntryCommandRequest,
  parseOwnerLedgerEntryConfirmation,
  parseOwnerLedgerEntryDraft,
  parseOwnerAssistantRequest,
  parseBusinessChatAiSuggestion,
  parseOwnerCustomerMessageDraft,
  parseOwnerCustomerMessageRequest
} from "../src/assistant.ts";
import { MemoryTenantRepository } from "../src/memory-repository.ts";
import { MarketingCampaignGenerator } from "../src/marketing.ts";
import { BOOKING_CONSENT_NOTICE } from "../src/booking-requests.ts";
import { syntheticAiCallContext, syntheticAiUsageController } from "./ai-usage-fixtures.ts";
import {
  buildSignedInitData,
  SYNTHETIC_BOT_TOKEN,
  SYNTHETIC_OWNER_ID,
  SYNTHETIC_TENANT_ID
} from "../synthetic-fixtures.ts";

const NOW_SECONDS = 1_800_000_000;
const OTHER_WORKSPACE = "tenant_assistant_other";

test("business-chat suggestions reject phone-like digits in service summaries", () => {
  const suggestion = {
    serviceRequest: "Synthetic consultation",
    agreedPrice: "USD 80",
    bookingStatus: "inquiry"
  } as const;
  assert.deepEqual(parseBusinessChatAiSuggestion(suggestion), suggestion);
  for (const serviceRequest of [
    "Synthetic consultation; call +1 (202) 555-0101",
    "Synthetic consultation; call 202-555-0101",
    "Synthetic consultation; call 2025550101",
    "Synthetic consultation; call 555-0101"
  ]) {
    assert.equal(parseBusinessChatAiSuggestion({ ...suggestion, serviceRequest }), undefined, serviceRequest);
  }
});

test("customer message assistant accepts only fixed purpose, tone, language and service choices", () => {
  const request = parseOwnerCustomerMessageRequest({
    provider: "mock",
    purpose: "booking_invitation",
    tone: "warm",
    language: "en",
    serviceId: "17"
  });
  assert.deepEqual(request, {
    provider: "mock",
    purpose: "booking_invitation",
    tone: "warm",
    language: "en",
    serviceId: "17"
  });
  for (const value of [
    { provider: "mock", purpose: "free_text", tone: "warm", language: "en", serviceId: "17" },
    { provider: "mock", purpose: "thank_you", tone: "invented", language: "en", serviceId: "17" },
    { provider: "mock", purpose: "thank_you", tone: "warm", language: "fr", serviceId: "17" },
    { provider: "mock", purpose: "thank_you", tone: "warm", language: "en", serviceId: "017" },
    { provider: "mock", purpose: "thank_you", tone: "warm", language: "en", serviceId: "17", workspaceId: OTHER_WORKSPACE }
  ]) assert.equal(parseOwnerCustomerMessageRequest(value), undefined);
  assert.equal(parseOwnerCustomerMessageRequest({
    provider: "openai",
    purpose: "booking_invitation",
    tone: "warm",
    language: "en",
    serviceId: "17",
    approvedFactsHash: "a".repeat(64)
  }), undefined, "live approval must include the reviewed reservation estimate");

  const service = {
    serviceId: "17",
    title: "Synthetic Consultation",
    description: "D".repeat(350),
    durationMinutes: 60,
    priceMinor: 12_500,
    currency: "USD",
    isActive: true
  };
  const providerInput = createOwnerCustomerMessageProviderInput(request!, service);
  assert.equal(providerInput.task, "draft_customer_message");
  assert.equal(providerInput.service.description.length, 300);
  assert.equal(providerInput.service.descriptionTruncated, true);
  assert.equal("priceMinor" in providerInput.service, false);
  const hash = hashOwnerCustomerMessageProviderInput(SYNTHETIC_TENANT_ID, "mock", providerInput);
  assert.notEqual(hash, hashOwnerCustomerMessageProviderInput(OTHER_WORKSPACE, "mock", providerInput));
  assert.notEqual(hash, hashOwnerCustomerMessageProviderInput(SYNTHETIC_TENANT_ID, "openai", providerInput));

  assert.equal(parseOwnerCustomerMessageDraft(JSON.stringify({ draft: "Hello! I would be happy to help." })),
    "Hello! I would be happy to help.");
  for (const output of [
    "Here is your draft: hello",
    JSON.stringify({ draft: "The price is 25 USD." }),
    JSON.stringify({ draft: "Write to me at owner@example.test." }),
    JSON.stringify({ draft: "Book here https://example.test." }),
    JSON.stringify({ draft: "Hello", send: true })
  ]) assert.equal(parseOwnerCustomerMessageDraft(output), undefined);

  assert.match(createMockOwnerCustomerMessageDraft(providerInput), /Synthetic Consultation/);
});

test("availability assistant accepts only bounded commands and strict explicit windows", () => {
  assert.deepEqual(parseOwnerAvailabilityCommandRequest({
    provider: "mock",
    command: "2027-02-18 10:00 to 12:00 UTC+08:00"
  }), {
    provider: "mock",
    command: "2027-02-18 10:00 to 12:00 UTC+08:00",
    language: "en"
  });
  assert.ok(parseOwnerAvailabilityCommandRequest({
    provider: "openai",
    command: "Add availability tomorrow morning"
  }), "a live model may report that details are missing, but the local mock will not guess");
  assert.equal(parseOwnerAvailabilityCommandRequest({
    provider: "openai",
    command: "Add availability tomorrow morning",
    approvedCommandHash: "a".repeat(64)
  }), undefined, "live approval must include the reviewed reservation estimate");
  assert.equal(parseMockOwnerAvailabilityWindow("Add availability tomorrow morning"), undefined);
  for (const command of [
    "2027-02-18 10:00 to 12:00 UTC+08:00 for client Alice",
    "2027-02-18 10:00 to 12:00 UTC+08:00 alice@example.test",
    "2027-02-18 10:00 to 12:00 UTC+08:00 +1 202 555 0123",
    "2027-02-18 10:00 to 12:00 UTC+08:00 @alice_owner"
  ]) assert.equal(parseOwnerAvailabilityCommandRequest({ provider: "openai", command }), undefined);

  assert.deepEqual(parseMockOwnerAvailabilityWindow("2027-02-18 10:00 to 12:00 UTC+08:00"), {
    startsAt: "2027-02-18T10:00:00+08:00",
    endsAt: "2027-02-18T12:00:00+08:00"
  });
  for (const command of [
    "2027-02-30 10:00 to 12:00 UTC+08:00",
    "2027-02-18 12:00 to 10:00 UTC+08:00",
    "2027-02-18 10:00 to 12:00"
  ]) assert.equal(parseMockOwnerAvailabilityWindow(command), undefined);

  assert.deepEqual(parseOwnerAvailabilityWindowDraft(JSON.stringify({
    status: "ready",
    startsAt: "2027-02-18T10:00:00+08:00",
    endsAt: "2027-02-18T12:00:00+08:00"
  })), {
    status: "ready",
    window: {
      startsAt: "2027-02-18T10:00:00+08:00",
      endsAt: "2027-02-18T12:00:00+08:00"
    }
  });
  for (const output of [
    "Here is the window: {\"status\":\"ready\"}",
    JSON.stringify({ status: "ready", startsAt: "2027-02-18T10:00:00+08:00", endsAt: "2027-02-18T12:00:00+08:00", client: "Alice" }),
    JSON.stringify({ status: "needs_details", startsAt: "2027-02-18T10:00:00+08:00" })
  ]) assert.equal(parseOwnerAvailabilityWindowDraft(output), undefined);

  const window = { startsAt: "2027-02-18T02:00:00+00:00", endsAt: "2027-02-18T04:00:00+00:00" };
  const normalizedWindow = { startsAt: "2027-02-18T02:00:00.000Z", endsAt: "2027-02-18T04:00:00.000Z" };
  const hash = hashOwnerAvailabilityWindow(SYNTHETIC_TENANT_ID, normalizedWindow);
  assert.notEqual(hash, hashOwnerAvailabilityWindow(OTHER_WORKSPACE, normalizedWindow));
  assert.equal(parseOwnerAvailabilityConfirmation({ window, approvedWindowHash: hash })?.approvedWindowHash, hash);
  assert.equal(parseOwnerAvailabilityConfirmation({
    window,
    approvedWindowHash: hash,
    workspaceId: OTHER_WORKSPACE
  }), undefined);
});

test("assistant availability stays mock-first, provider-reviewed, and separately tenant-confirmed", async () => {
  const repository = new MemoryTenantRepository();
  assert.equal(await repository.createWorkspace(SYNTHETIC_TENANT_ID), true);
  assert.equal(await repository.createWorkspace(OTHER_WORKSPACE), true);
  assert.equal(await repository.bindOwner(SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID), true);
  assert.equal(await repository.bindOwner("700000002", OTHER_WORKSPACE), true);

  const calls: Array<{ url: string; content: string; store?: boolean; max_output_tokens?: number }> = [];
  const generator = new MarketingCampaignGenerator({
    liveRequestsEnabled: true,
    openAiApiKey: "synthetic-openai-key",
    xaiApiKey: "synthetic-xai-key",
    usageBudgetGuard: syntheticAiUsageController(),
    fetcher: async (input, init) => {
      const payload = JSON.parse(String(init?.body)) as {
        input: Array<{ content?: string }>;
        store?: boolean;
        max_output_tokens?: number;
      };
      calls.push({
        url: String(input),
        content: payload.input[1]?.content ?? "",
        ...(payload.store === undefined ? {} : { store: payload.store }),
        ...(payload.max_output_tokens === undefined ? {} : { max_output_tokens: payload.max_output_tokens })
      });
      return new Response(JSON.stringify({ output_text: JSON.stringify({
        status: "ready",
        startsAt: "2027-02-19T14:00:00+08:00",
        endsAt: "2027-02-19T16:00:00+08:00"
      }) }), { status: 200, headers: { "content-type": "application/json" } });
    }
  });
  const server = createAppServer({
    webhookSecret: "synthetic-availability-test-only",
    botToken: SYNTHETIC_BOT_TOKEN,
    botUsername: "synthetic_availability_bot",
    repository,
    marketingGenerator: generator,
    nowSeconds: () => NOW_SECONDS,
    secureCookies: false,
    sessionPersistenceAvailable: true
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address !== null && typeof address !== "string");
  if (address === null || typeof address === "string") throw new Error("Expected a local listener");
  const origin = `http://127.0.0.1:${address.port}`;
  try {
    const ownerCookies = new Map<string, string>();
    for (const ownerId of [700_000_001, 700_000_002]) {
      const login = await fetch(`${origin}/api/mini-app/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ initData: buildSignedInitData(SYNTHETIC_BOT_TOKEN, NOW_SECONDS, ownerId) })
      });
      assert.equal(login.status, 200);
      const cookie = login.headers.get("set-cookie")?.split(";", 1)[0];
      assert.ok(cookie);
      ownerCookies.set(String(ownerId), cookie);
    }
    const ownerCookie = ownerCookies.get("700000001");
    const otherCookie = ownerCookies.get("700000002");
    assert.ok(ownerCookie && otherCookie);

    const unauthorized = await fetch(`${origin}/api/owner/assistant/availability`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider: "mock", command: "2027-02-18 10:00 to 12:00 UTC+08:00" })
    });
    assert.equal(unauthorized.status, 401);

    const invalidCommand = await fetch(`${origin}/api/owner/assistant/availability`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify({ provider: "openai", command: "2027-02-18 10:00 to 12:00 UTC+08:00, client Alice" })
    });
    assert.equal(invalidCommand.status, 400);
    assert.equal(calls.length, 0);

    const ambiguousMockCommand = await fetch(`${origin}/api/owner/assistant/availability`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify({ provider: "mock", command: "Add availability tomorrow morning" })
    });
    assert.equal(ambiguousMockCommand.status, 400);
    assert.equal(calls.length, 0);

    const mockDraftResponse = await fetch(`${origin}/api/owner/assistant/availability`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify({ provider: "mock", command: "2027-02-18 10:00 to 12:00 UTC+08:00" })
    });
    assert.equal(mockDraftResponse.status, 200);
    const mockDraft = await mockDraftResponse.json() as {
      provider: string;
      draft: { startsAt: string; endsAt: string };
      approvedWindowHash: string;
    };
    assert.equal(mockDraft.provider, "mock");
    assert.deepEqual(mockDraft.draft, {
      startsAt: "2027-02-18T10:00:00+08:00",
      endsAt: "2027-02-18T12:00:00+08:00"
    });
    assert.equal((await repository.listAvailabilityWindows(SYNTHETIC_TENANT_ID)).length, 0,
      "a local preview must not write the calendar");
    assert.equal(calls.length, 0, "mock preview must not call a provider");

    const wrongTenantConfirmation = await fetch(`${origin}/api/owner/assistant/availability/confirm`, {
      method: "POST",
      headers: { cookie: otherCookie, "content-type": "application/json" },
      body: JSON.stringify({ window: mockDraft.draft, approvedWindowHash: mockDraft.approvedWindowHash })
    });
    assert.equal(wrongTenantConfirmation.status, 409);
    assert.equal((await repository.listAvailabilityWindows(OTHER_WORKSPACE)).length, 0);

    const tamperedConfirmation = await fetch(`${origin}/api/owner/assistant/availability/confirm`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify({
        window: { ...mockDraft.draft, endsAt: "2027-02-18T13:00:00+08:00" },
        approvedWindowHash: mockDraft.approvedWindowHash
      })
    });
    assert.equal(tamperedConfirmation.status, 409);
    assert.equal((await repository.listAvailabilityWindows(SYNTHETIC_TENANT_ID)).length, 0);

    const savedMockWindow = await fetch(`${origin}/api/owner/assistant/availability/confirm`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify({ window: mockDraft.draft, approvedWindowHash: mockDraft.approvedWindowHash })
    });
    assert.equal(savedMockWindow.status, 201);
    assert.equal((await repository.listAvailabilityWindows(SYNTHETIC_TENANT_ID)).length, 1);
    assert.equal((await repository.listAvailabilityWindows(OTHER_WORKSPACE)).length, 0);

    const command = "Add availability 2027-02-19 14:00 to 16:00 UTC+08:00";
    const openAiPreviewResponse = await fetch(`${origin}/api/owner/assistant/availability`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify({ provider: "openai", command })
    });
    assert.equal(openAiPreviewResponse.status, 200);
    const openAiPreview = await openAiPreviewResponse.json() as {
      previewOnly: boolean;
      providerInput: { command: string };
      commandHash: string;
      usageQuote: { provider: string; model: string; maximumReservationUsd: string; quoteHash: string };
    };
    assert.equal(openAiPreview.previewOnly, true);
    assert.equal(openAiPreview.providerInput.command, command);
    assert.equal(openAiPreview.usageQuote.provider, "openai");
    assert.match(openAiPreview.usageQuote.maximumReservationUsd, /^(0|[1-9][0-9]*)\.[0-9]{6}$/u);
    assert.match(openAiPreview.usageQuote.quoteHash, /^[a-f0-9]{64}$/u);
    assert.doesNotMatch(JSON.stringify(openAiPreview), /workspaceId|client|appointment|booking/i);
    assert.equal(calls.length, 0, "provider review must not call the provider");

    const wrongProvider = await fetch(`${origin}/api/owner/assistant/availability`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify({ provider: "xai", command, approvedCommandHash: openAiPreview.commandHash,
        approvedUsageQuoteHash: openAiPreview.usageQuote.quoteHash })
    });
    assert.equal(wrongProvider.status, 409);
    assert.equal(calls.length, 0);

    const changedCommand = await fetch(`${origin}/api/owner/assistant/availability`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify({
        provider: "openai",
        command: `${command} extra`,
        approvedCommandHash: openAiPreview.commandHash,
        approvedUsageQuoteHash: openAiPreview.usageQuote.quoteHash
      })
    });
    assert.equal(changedCommand.status, 409);
    assert.equal(calls.length, 0);

    const preparedResponse = await fetch(`${origin}/api/owner/assistant/availability`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json", "idempotency-key": "availability-openai-owner-001" },
      body: JSON.stringify({ provider: "openai", command, approvedCommandHash: openAiPreview.commandHash,
        approvedUsageQuoteHash: openAiPreview.usageQuote.quoteHash })
    });
    assert.equal(preparedResponse.status, 200);
    const prepared = await preparedResponse.json() as {
      provider: string;
      draft: { startsAt: string; endsAt: string };
      approvedWindowHash: string;
    };
    assert.equal(prepared.provider, "openai");
    assert.deepEqual(prepared.draft, {
      startsAt: "2027-02-19T14:00:00+08:00",
      endsAt: "2027-02-19T16:00:00+08:00"
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.url, "https://api.openai.com/v1/responses");
    assert.equal(calls[0]?.store, false);
    assert.equal(calls[0]?.max_output_tokens, 400);
    assert.match(calls[0]?.content ?? "", /2027-02-19 14:00 to 16:00 UTC\+08:00/);
    assert.doesNotMatch(calls[0]?.content ?? "", /workspaceId|client|appointment|booking/i);
    assert.equal((await repository.listAvailabilityWindows(SYNTHETIC_TENANT_ID)).length, 1,
      "a provider response must not write the calendar before owner confirmation");

    const savedLiveWindow = await fetch(`${origin}/api/owner/assistant/availability/confirm`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify({ window: prepared.draft, approvedWindowHash: prepared.approvedWindowHash })
    });
    assert.equal(savedLiveWindow.status, 201);
    assert.equal((await repository.listAvailabilityWindows(SYNTHETIC_TENANT_ID)).length, 2);
    assert.equal((await repository.listAvailabilityWindows(OTHER_WORKSPACE)).length, 0);

    const xaiPreviewResponse = await fetch(`${origin}/api/owner/assistant/availability`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify({ provider: "xai", command })
    });
    const xaiPreview = await xaiPreviewResponse.json() as {
      commandHash: string;
      usageQuote: { provider: string; quoteHash: string };
    };
    const xaiPrepared = await fetch(`${origin}/api/owner/assistant/availability`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json", "idempotency-key": "availability-xai-owner-001" },
      body: JSON.stringify({ provider: "xai", command, approvedCommandHash: xaiPreview.commandHash,
        approvedUsageQuoteHash: xaiPreview.usageQuote.quoteHash })
    });
    assert.equal(xaiPrepared.status, 200);
    assert.equal(calls.length, 2, "each selected provider request is sent only once");
    assert.equal(calls[1]?.url, "https://api.x.ai/v1/responses");
    assert.equal((await repository.listAvailabilityWindows(SYNTHETIC_TENANT_ID)).length, 2,
      "even a second provider proposal does not write before confirmation");
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("ledger assistant prepares strict manual entries without guessing or passing client details", () => {
  assert.deepEqual(parseOwnerLedgerEntryCommandRequest({
    provider: "mock",
    command: "income 125.50 USD on 2027-02-18 category:Consultation description:Synthetic service"
  }), {
    provider: "mock",
    command: "income 125.50 USD on 2027-02-18 category:Consultation description:Synthetic service",
    language: "en"
  });
  assert.equal(parseOwnerLedgerEntryCommandRequest({
    provider: "openai",
    command: "income 125.50 USD on 2027-02-18 category:Consultation",
    approvedCommandHash: "a".repeat(64)
  }), undefined, "live approval must include the reviewed reservation estimate");
  for (const command of [
    "income 125.50 USD on 2027-02-18 category:Consultation description:customer Alice paid",
    "income 125.50 USD on 2027-02-18 category:Consultation alice@example.test",
    "income 125.50 USD on 2027-02-18 category:Consultation +1 202 555 0123",
    "income 125.50 USD on 2027-02-18 category:Consultation @alice_owner"
  ]) assert.equal(parseOwnerLedgerEntryCommandRequest({ provider: "openai", command }), undefined);

  assert.deepEqual(parseMockOwnerLedgerEntry(
    "income 125.50 USD on 2027-02-18 category:Consultation description:Synthetic service"
  ), {
    kind: "income",
    amountMinor: 12_550,
    currency: "USD",
    category: "Consultation",
    description: "Synthetic service",
    businessDate: "2027-02-18"
  });
  assert.deepEqual(parseMockOwnerLedgerEntry(
    "расход 125 JPY за 2027-02-18 category:Supplies"
  ), {
    kind: "expense",
    amountMinor: 125,
    currency: "JPY",
    category: "Supplies",
    businessDate: "2027-02-18"
  });
  for (const command of [
    "income 0 USD on 2027-02-18 category:Consultation",
    "income 125.500 USD on 2027-02-18 category:Consultation",
    "income 125.50 USD on 2027-02-30 category:Consultation",
    "income 125.50 USD on 2027-02-18 category:Consultation description:customer Alice"
  ]) assert.equal(parseMockOwnerLedgerEntry(command), undefined);

  assert.deepEqual(parseOwnerLedgerEntryDraft(JSON.stringify({
    status: "ready",
    kind: "expense",
    amount: "42.75",
    currency: "usd",
    category: "Supplies",
    description: "Synthetic restock",
    businessDate: "2027-02-20"
  })), {
    status: "ready",
    entry: {
      kind: "expense",
      amountMinor: 4_275,
      currency: "USD",
      category: "Supplies",
      description: "Synthetic restock",
      businessDate: "2027-02-20"
    }
  });
  assert.deepEqual(parseOwnerLedgerEntryDraft('{"status":"needs_details"}'), { status: "needs_details" });
  for (const output of [
    "JSON: {\"status\":\"needs_details\"}",
    JSON.stringify({ status: "ready", kind: "income", amount: "12.00", currency: "USD", category: "Client Alice", businessDate: "2027-02-20" }),
    JSON.stringify({ status: "ready", kind: "income", amount: "12.00", currency: "USD", category: "Consultation", businessDate: "2027-02-30" }),
    JSON.stringify({ status: "ready", kind: "income", amount: "12.00", currency: "USD", category: "Consultation", businessDate: "2027-02-20", workspaceId: OTHER_WORKSPACE })
  ]) assert.equal(parseOwnerLedgerEntryDraft(output), undefined);

  const entry = {
    kind: "income" as const,
    amountMinor: 12_550,
    currency: "USD",
    category: "Consultation",
    businessDate: "2027-02-18"
  };
  const hash = hashOwnerLedgerEntry(SYNTHETIC_TENANT_ID, entry);
  assert.notEqual(hash, hashOwnerLedgerEntry(OTHER_WORKSPACE, entry));
  assert.equal(parseOwnerLedgerEntryConfirmation({ entry, approvedEntryHash: hash })?.approvedEntryHash, hash);
  assert.equal(parseOwnerLedgerEntryConfirmation({
    entry,
    approvedEntryHash: hash,
    workspaceId: OTHER_WORKSPACE
  }), undefined);
});

test("ledger assistant requires exact provider review and separate owner confirmation", async () => {
  const repository = new MemoryTenantRepository();
  assert.equal(await repository.createWorkspace(SYNTHETIC_TENANT_ID), true);
  assert.equal(await repository.createWorkspace(OTHER_WORKSPACE), true);
  assert.equal(await repository.bindOwner(SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID), true);
  assert.equal(await repository.bindOwner("700000002", OTHER_WORKSPACE), true);
  const calls: Array<{ url: string; content: string; store?: boolean; max_output_tokens?: number }> = [];
  const generator = new MarketingCampaignGenerator({
    liveRequestsEnabled: true,
    openAiApiKey: "synthetic-openai-key",
    xaiApiKey: "synthetic-xai-key",
    usageBudgetGuard: syntheticAiUsageController(),
    fetcher: async (input, init) => {
      const payload = JSON.parse(String(init?.body)) as {
        input: Array<{ content?: string }>;
        store?: boolean;
        max_output_tokens?: number;
      };
      calls.push({
        url: String(input),
        content: payload.input[1]?.content ?? "",
        ...(payload.store === undefined ? {} : { store: payload.store }),
        ...(payload.max_output_tokens === undefined ? {} : { max_output_tokens: payload.max_output_tokens })
      });
      return new Response(JSON.stringify({ output_text: JSON.stringify({
        status: "ready",
        kind: "expense",
        amount: "42.75",
        currency: "USD",
        category: "Supplies",
        description: "Synthetic restock",
        businessDate: "2027-02-20"
      }) }), { status: 200, headers: { "content-type": "application/json" } });
    }
  });
  const server = createAppServer({
    webhookSecret: "synthetic-ledger-assistant-test-only",
    botToken: SYNTHETIC_BOT_TOKEN,
    botUsername: "synthetic_ledger_assistant_bot",
    repository,
    marketingGenerator: generator,
    nowSeconds: () => NOW_SECONDS,
    secureCookies: false,
    sessionPersistenceAvailable: true
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address !== null && typeof address !== "string");
  if (address === null || typeof address === "string") throw new Error("Expected a local listener");
  const origin = `http://127.0.0.1:${address.port}`;
  const ownerEntries = () => repository.listLedgerEntries(SYNTHETIC_TENANT_ID, { limit: 100, offset: 0 });
  const otherEntries = () => repository.listLedgerEntries(OTHER_WORKSPACE, { limit: 100, offset: 0 });
  try {
    const ownerCookies = new Map<string, string>();
    for (const ownerId of [700_000_001, 700_000_002]) {
      const login = await fetch(`${origin}/api/mini-app/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ initData: buildSignedInitData(SYNTHETIC_BOT_TOKEN, NOW_SECONDS, ownerId) })
      });
      assert.equal(login.status, 200);
      const cookie = login.headers.get("set-cookie")?.split(";", 1)[0];
      assert.ok(cookie);
      ownerCookies.set(String(ownerId), cookie);
    }
    const ownerCookie = ownerCookies.get("700000001");
    const otherCookie = ownerCookies.get("700000002");
    assert.ok(ownerCookie && otherCookie);

    const unauthorized = await fetch(`${origin}/api/owner/assistant/ledger-entry`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider: "mock", command: "income 125.50 USD on 2027-02-18 category:Consultation" })
    });
    assert.equal(unauthorized.status, 401);

    const unsafe = await fetch(`${origin}/api/owner/assistant/ledger-entry`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify({ provider: "openai", command: "income 125.50 USD on 2027-02-18 category:Consultation description:client Alice" })
    });
    assert.equal(unsafe.status, 400);
    assert.equal(calls.length, 0);

    const incompleteMock = await fetch(`${origin}/api/owner/assistant/ledger-entry`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify({ provider: "mock", command: "income 125.50 USD category:Consultation" })
    });
    assert.equal(incompleteMock.status, 400, "mock mode requires the exact non-AI command syntax");

    const mockCommand = "income 125.50 USD on 2027-02-18 category:Consultation description:Synthetic service";
    const mockDraftResponse = await fetch(`${origin}/api/owner/assistant/ledger-entry`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify({ provider: "mock", command: mockCommand })
    });
    assert.equal(mockDraftResponse.status, 200);
    const mockDraft = await mockDraftResponse.json() as {
      provider: string;
      entry: { kind: string; amountMinor: number; currency: string; category: string; description?: string; businessDate: string };
      approvedEntryHash: string;
    };
    assert.equal(mockDraft.provider, "mock");
    assert.deepEqual(mockDraft.entry, {
      kind: "income",
      amountMinor: 12_550,
      currency: "USD",
      category: "Consultation",
      description: "Synthetic service",
      businessDate: "2027-02-18"
    });
    assert.equal((await ownerEntries()).length, 0);
    assert.equal(calls.length, 0, "mock mode must not call a provider");

    const wrongTenantConfirm = await fetch(`${origin}/api/owner/assistant/ledger-entry/confirm`, {
      method: "POST",
      headers: { cookie: otherCookie, "content-type": "application/json" },
      body: JSON.stringify({ entry: mockDraft.entry, approvedEntryHash: mockDraft.approvedEntryHash })
    });
    assert.equal(wrongTenantConfirm.status, 409);
    assert.equal((await otherEntries()).length, 0);

    const tamperedConfirm = await fetch(`${origin}/api/owner/assistant/ledger-entry/confirm`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify({
        entry: { ...mockDraft.entry, amountMinor: 1 },
        approvedEntryHash: mockDraft.approvedEntryHash
      })
    });
    assert.equal(tamperedConfirm.status, 409);
    assert.equal((await ownerEntries()).length, 0);

    const savedMock = await fetch(`${origin}/api/owner/assistant/ledger-entry/confirm`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify({ entry: mockDraft.entry, approvedEntryHash: mockDraft.approvedEntryHash })
    });
    assert.equal(savedMock.status, 201);
    assert.equal((await ownerEntries()).length, 1);
    assert.equal((await otherEntries()).length, 0);

    const command = "expense 42.75 USD on 2027-02-20 category:Supplies description:Synthetic restock";
    const previewResponse = await fetch(`${origin}/api/owner/assistant/ledger-entry`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify({ provider: "openai", command })
    });
    assert.equal(previewResponse.status, 200);
    const preview = await previewResponse.json() as {
      previewOnly: boolean;
      providerInput: { command: string };
      commandHash: string;
      usageQuote: { provider: string; model: string; maximumReservationUsd: string; quoteHash: string };
    };
    assert.equal(preview.previewOnly, true);
    assert.equal(preview.providerInput.command, command);
    assert.equal(preview.usageQuote.provider, "openai");
    assert.match(preview.usageQuote.maximumReservationUsd, /^(0|[1-9][0-9]*)\.[0-9]{6}$/u);
    assert.match(preview.usageQuote.quoteHash, /^[a-f0-9]{64}$/u);
    assert.doesNotMatch(JSON.stringify(preview), /workspaceId|client|appointment|booking/i);
    assert.equal(calls.length, 0, "the provider must not receive the command before owner review");

    const wrongProvider = await fetch(`${origin}/api/owner/assistant/ledger-entry`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify({ provider: "xai", command, approvedCommandHash: preview.commandHash,
        approvedUsageQuoteHash: preview.usageQuote.quoteHash })
    });
    assert.equal(wrongProvider.status, 409);
    assert.equal(calls.length, 0);

    const preparedResponse = await fetch(`${origin}/api/owner/assistant/ledger-entry`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json", "idempotency-key": "ledger-openai-owner-001" },
      body: JSON.stringify({ provider: "openai", command, approvedCommandHash: preview.commandHash,
        approvedUsageQuoteHash: preview.usageQuote.quoteHash })
    });
    assert.equal(preparedResponse.status, 200);
    const prepared = await preparedResponse.json() as {
      provider: string;
      entry: { kind: string; amountMinor: number; currency: string; category: string; description?: string; businessDate: string };
      approvedEntryHash: string;
    };
    assert.equal(prepared.provider, "openai");
    assert.deepEqual(prepared.entry, {
      kind: "expense",
      amountMinor: 4_275,
      currency: "USD",
      category: "Supplies",
      description: "Synthetic restock",
      businessDate: "2027-02-20"
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.url, "https://api.openai.com/v1/responses");
    assert.equal(calls[0]?.store, false);
    assert.equal(calls[0]?.max_output_tokens, 400);
    assert.match(calls[0]?.content ?? "", /expense 42\.75 USD on 2027-02-20/);
    assert.doesNotMatch(calls[0]?.content ?? "", /workspaceId|client|appointment|booking/i);
    assert.equal((await ownerEntries()).length, 1, "preparing an entry must not write the ledger");

    const savedLive = await fetch(`${origin}/api/owner/assistant/ledger-entry/confirm`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify({ entry: prepared.entry, approvedEntryHash: prepared.approvedEntryHash })
    });
    assert.equal(savedLive.status, 201);
    assert.equal((await ownerEntries()).length, 2);
    assert.equal((await otherEntries()).length, 0);

    const xaiPreviewResponse = await fetch(`${origin}/api/owner/assistant/ledger-entry`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify({ provider: "xai", command })
    });
    const xaiPreview = await xaiPreviewResponse.json() as {
      commandHash: string;
      usageQuote: { provider: string; quoteHash: string };
    };
    const xaiPrepared = await fetch(`${origin}/api/owner/assistant/ledger-entry`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json", "idempotency-key": "ledger-xai-owner-001" },
      body: JSON.stringify({ provider: "xai", command, approvedCommandHash: xaiPreview.commandHash,
        approvedUsageQuoteHash: xaiPreview.usageQuote.quoteHash })
    });
    assert.equal(xaiPrepared.status, 200);
    assert.equal(calls.length, 2);
    assert.equal(calls[1]?.url, "https://api.x.ai/v1/responses");
    assert.equal((await ownerEntries()).length, 2, "a Grok suggestion is not saved without final confirmation");
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("owner assistant request parser allows only supported read-only questions and bounded ledger periods", () => {
  assert.equal(parseOwnerAssistantRequest({
    provider: "mock",
    question: "Какие услуги есть?"
  })?.intent, "services");
  assert.deepEqual(parseOwnerAssistantRequest({
    provider: "openai",
    question: "Summarize my income and expenses",
    fromDate: "2026-01-01",
    toDate: "2026-12-31",
    approvedFactsHash: "a".repeat(64),
    approvedUsageQuoteHash: "b".repeat(64)
  })?.period, { fromDate: "2026-01-01", toDate: "2026-12-31" });
  const calendar = parseOwnerAssistantRequest({
    provider: "mock",
    question: "Покажи расписание записей",
    fromDate: "2026-04-01",
    toDate: "2026-04-30"
  });
  assert.equal(calendar?.intent, "calendar_summary");
  assert.deepEqual(calendar?.period, { fromDate: "2026-04-01", toDate: "2026-04-30" });
  for (const request of [
    { provider: "mock", question: "Tell me a joke" },
    { provider: "mock", question: "List my services and summarize the ledger" },
    { provider: "mock", question: "What were my expenses?" },
    { provider: "mock", question: "Show my appointment schedule" },
    { provider: "mock", question: "Show my services and appointment schedule", fromDate: "2026-01-01", toDate: "2026-01-31" },
    { provider: "mock", question: "Show my services", workspaceId: OTHER_WORKSPACE },
    { provider: "openai", question: "Summarize my income", fromDate: "2026-01-01", toDate: "2027-01-02" },
    { provider: "openai", question: "Summarize my income", fromDate: "2026-02-30", toDate: "2026-03-01" },
    { provider: "mock", question: "Show my services", approvedFactsHash: "a".repeat(64) },
    { provider: "openai", question: "Show my services", approvedFactsHash: "a".repeat(64) }
  ]) assert.equal(parseOwnerAssistantRequest(request), undefined);
});

test("calendar assistant facts contain only daily status counts from the saved local date", () => {
  const facts = createOwnerAssistantFacts("calendar_summary", [], {
    fromDate: "2026-04-01",
    toDate: "2026-04-30"
  }, [], [
    { localDate: "2026-04-14", confirmedCount: 2, completedCount: 1, cancelledCount: 0 },
    { localDate: "2026-04-09", confirmedCount: 1, completedCount: 0, cancelledCount: 1 },
    { localDate: "2026-05-01", confirmedCount: 5, completedCount: 0, cancelledCount: 0 },
    { localDate: "not-a-date", confirmedCount: 99, completedCount: 99, cancelledCount: 99 }
  ]);
  assert.deepEqual(facts.appointmentCounts, {
    confirmed: 3,
    completed: 1,
    cancelled: 1,
    byLocalDate: [
      { localDate: "2026-04-09", confirmedCount: 1, completedCount: 0, cancelledCount: 1 },
      { localDate: "2026-04-14", confirmedCount: 2, completedCount: 1, cancelledCount: 0 }
    ]
  });
  assert.deepEqual(createOwnerAssistantProviderInput("ru", facts), {
    language: "ru",
    task: "summarize_calendar",
    facts
  });
});

test("memory calendar summaries use each appointment's saved local date and stay workspace-scoped", async () => {
  const repository = new MemoryTenantRepository();
  assert.equal(await repository.createWorkspace(SYNTHETIC_TENANT_ID), true);
  assert.equal(await repository.createWorkspace(OTHER_WORKSPACE), true);
  const service = await repository.createService(SYNTHETIC_TENANT_ID, {
    title: "Synthetic schedule service",
    description: "Synthetic only",
    durationMinutes: 30,
    priceMinor: 1000,
    currency: "USD"
  });
  assert.ok(service);
  const publicSlug = await repository.publicSlugForWorkspace(SYNTHETIC_TENANT_ID);
  assert.ok(publicSlug);
  const publicService = (await repository.publicServicesForSlug(publicSlug))?.[0];
  assert.ok(publicService);
  const requestId = `br-${"a".repeat(32)}`;
  assert.equal(await repository.createBookingRequest(publicSlug, {
    requestId,
    publicServiceId: publicService.publicServiceId,
    preferredAt: "2027-03-15T02:30:00.000Z",
    timezoneOffsetMinutes: 480,
    clientName: "Synthetic Calendar Client",
    contactMethod: "email",
    contactValue: "calendar@example.test",
    consentVersion: BOOKING_CONSENT_NOTICE.version,
    consentedAtSeconds: NOW_SECONDS,
    revocationTokenHash: "a".repeat(64)
  }), true);
  assert.ok(await repository.createAvailabilityWindow(SYNTHETIC_TENANT_ID, {
    startsAt: "2027-03-15T02:00:00.000Z",
    endsAt: "2027-03-15T04:00:00.000Z"
  }));
  assert.equal((await repository.confirmBookingRequest(SYNTHETIC_TENANT_ID, requestId, {
    startAt: "2027-03-15T02:30:00.000Z",
    utcOffsetMinutes: 480
  })).status, "confirmed");
  assert.deepEqual(await repository.summarizeAppointments(SYNTHETIC_TENANT_ID, {
    fromDate: "2027-03-15",
    toDate: "2027-03-15"
  }), [{ localDate: "2027-03-15", confirmedCount: 1, completedCount: 0, cancelledCount: 0 }]);
  assert.deepEqual(await repository.summarizeAppointments(OTHER_WORKSPACE, {
    fromDate: "2027-03-15",
    toDate: "2027-03-15"
  }), []);
});

test("assistant facts show exact currency values without exposing ledger notes", () => {
  const facts = createOwnerAssistantFacts("ledger_summary", [], {
    fromDate: "2026-01-01",
    toDate: "2026-01-31"
  }, [
    { currency: "USD", kind: "income", entryCount: 2, amountMinor: "12050" },
    { currency: "JPY", kind: "expense", entryCount: 1, amountMinor: "3000" }
  ]);
  assert.deepEqual(facts.summaries, [
    { currency: "USD", kind: "income", entryCount: 2, amount: "USD 120.50" },
    { currency: "JPY", kind: "expense", entryCount: 1, amount: "JPY 3,000" }
  ]);
});

test("assistant service input is bounded and marks partial descriptions and catalogs", () => {
  const services = Array.from({ length: 21 }, (_, index) => ({
    serviceId: String(index + 1),
    title: `Synthetic service ${index + 1}`,
    description: "D".repeat(350),
    durationMinutes: 45,
    priceMinor: 1000,
    currency: "USD",
    isActive: true
  }));
  const facts = createOwnerAssistantFacts("services", services);
  assert.equal(facts.totalActiveServices, 21);
  assert.equal(facts.includedServices, 20);
  assert.equal(facts.serviceListTruncated, true);
  assert.equal(facts.services?.length, 20);
  assert.equal(facts.services?.[0]?.description.length, 300);
  assert.equal(facts.services?.[0]?.descriptionTruncated, true);
});

test("owner assistant previews exact tenant facts, confirms one provider call, and never sends the raw question", async () => {
  const repository = new MemoryTenantRepository();
  assert.equal(await repository.createWorkspace(SYNTHETIC_TENANT_ID), true);
  assert.equal(await repository.createWorkspace(OTHER_WORKSPACE), true);
  assert.equal(await repository.bindOwner(SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID), true);
  let summarizedWorkspace = "";
  let summarizedRange = "";
  repository.summarizeAppointments = async (workspaceId, period) => {
    summarizedWorkspace = workspaceId;
    summarizedRange = `${period.fromDate}/${period.toDate}`;
    return [{ localDate: "2026-04-14", confirmedCount: 2, completedCount: 1, cancelledCount: 0 }];
  };
  const ownerService = await repository.createService(SYNTHETIC_TENANT_ID, {
    title: "Synthetic owner consultation",
    description: "Fictional owner service description",
    durationMinutes: 60,
    priceMinor: 12_500,
    currency: "USD"
  });
  assert.ok(ownerService);
  await repository.createService(OTHER_WORKSPACE, {
    title: "Other tenant private service",
    description: "Other tenant only",
    durationMinutes: 30,
    priceMinor: 75_000,
    currency: "USD"
  });
  await repository.createLedgerEntry(SYNTHETIC_TENANT_ID, {
    amountMinor: 12_500,
    currency: "USD",
    kind: "income",
    category: "Synthetic private category",
    description: "Synthetic private client note",
    businessDate: "2026-04-09"
  });
  await repository.createLedgerEntry(SYNTHETIC_TENANT_ID, {
    amountMinor: 4_000,
    currency: "EUR",
    kind: "expense",
    category: "Synthetic private expense category",
    description: "Synthetic private expense note",
    businessDate: "2026-04-10"
  });

  let providerCalls = 0;
  let providerUrl = "";
  let providerPayload: { input?: Array<{ content?: string }>; store?: boolean; max_output_tokens?: number } | undefined;
  const usageBudget = syntheticAiUsageController();
  const generator = new MarketingCampaignGenerator({
    liveRequestsEnabled: true,
    openAiApiKey: "synthetic-openai-key",
    xaiApiKey: "synthetic-xai-key",
    usageBudgetGuard: usageBudget,
    fetcher: async (input, init) => {
      providerCalls += 1;
      providerUrl = String(input);
      providerPayload = JSON.parse(String(init?.body)) as {
        input?: Array<{ content?: string }>;
        store?: boolean;
        max_output_tokens?: number;
      };
      return new Response(JSON.stringify({ output_text: "Verified fictional service facts are ready." }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }
  });
  const server = createAppServer({
    webhookSecret: "synthetic-assistant-test-only",
    botToken: SYNTHETIC_BOT_TOKEN,
    botUsername: "synthetic_assistant_bot",
    repository,
    marketingGenerator: generator,
    nowSeconds: () => NOW_SECONDS,
    secureCookies: false,
    sessionPersistenceAvailable: true
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address !== null && typeof address !== "string");
  if (address === null || typeof address === "string") throw new Error("Expected a local listener");
  const origin = `http://127.0.0.1:${address.port}`;
  try {
    const unauthorized = await fetch(`${origin}/api/owner/assistant/query`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider: "mock", question: "Show my services" })
    });
    assert.equal(unauthorized.status, 401);

    const login = await fetch(`${origin}/api/mini-app/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ initData: buildSignedInitData(SYNTHETIC_BOT_TOKEN, NOW_SECONDS) })
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.get("set-cookie")?.split(";", 1)[0];
    assert.ok(cookie);

    const question = "What services can Synthetic Client Alice choose?";
    const previewResponse = await fetch(`${origin}/api/owner/assistant/query`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ provider: "xai", question })
    });
    assert.equal(previewResponse.status, 200);
    const preview = await previewResponse.json() as {
      previewOnly: boolean;
      provider: string;
      providerInput: { task: string; facts: { services: Array<{ title: string; price: string }> } };
      factsHash: string;
      usageQuote: { provider: string; model: string; maximumReservationUsd: string; quoteHash: string };
    };
    assert.equal(preview.previewOnly, true);
    assert.equal(preview.provider, "xai");
    assert.equal(preview.usageQuote.provider, "xai");
    assert.match(preview.usageQuote.maximumReservationUsd, /^(0|[1-9][0-9]*)\.[0-9]{6}$/u);
    assert.match(preview.usageQuote.quoteHash, /^[a-f0-9]{64}$/u);
    assert.equal(usageBudget.reservations.length, 0, "cost preview must not reserve budget");
    assert.deepEqual(preview.providerInput.facts.services, [{
      title: "Synthetic owner consultation",
      description: "Fictional owner service description",
      descriptionTruncated: false,
      durationMinutes: 60,
      price: "USD 125.00"
    }]);
    assert.doesNotMatch(JSON.stringify(preview), /Synthetic Client Alice|Other tenant|tenant_assistant_other|workspaceId/);
    assert.equal(providerCalls, 0, "preview must not call a provider");

    const wrongProvider = await fetch(`${origin}/api/owner/assistant/query`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ provider: "openai", question, approvedFactsHash: preview.factsHash,
        approvedUsageQuoteHash: preview.usageQuote.quoteHash })
    });
    assert.equal(wrongProvider.status, 409, "review approval must be bound to the provider");
    assert.equal(providerCalls, 0);
    assert.equal(usageBudget.reservations.length, 0);

    const changedQuote = await fetch(`${origin}/api/owner/assistant/query`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json", "idempotency-key": "assistant-stale-quote-001" },
      body: JSON.stringify({
        provider: "xai",
        question,
        approvedFactsHash: preview.factsHash,
        approvedUsageQuoteHash: "f".repeat(64)
      })
    });
    assert.equal(changedQuote.status, 409);
    assert.deepEqual(await changedQuote.json(), { error: "ai_cost_estimate_changed" });
    assert.equal(providerCalls, 0, "a stale estimate must not call a provider");
    assert.equal(usageBudget.reservations.length, 0, "a stale estimate must fail before reservation");

    await repository.updateService(SYNTHETIC_TENANT_ID, ownerService.serviceId, {
      title: "Updated synthetic owner consultation"
    });

    const stale = await fetch(`${origin}/api/owner/assistant/query`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ provider: "xai", question, approvedFactsHash: preview.factsHash,
        approvedUsageQuoteHash: preview.usageQuote.quoteHash })
    });
    assert.equal(stale.status, 409);
    assert.deepEqual(await stale.json(), { error: "owner_assistant_facts_changed" });
    assert.equal(providerCalls, 0, "stale facts must not call a provider");

    const refreshedPreviewResponse = await fetch(`${origin}/api/owner/assistant/query`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ provider: "xai", question })
    });
    const refreshedPreview = await refreshedPreviewResponse.json() as typeof preview;
    const answerResponse = await fetch(`${origin}/api/owner/assistant/query`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json", "idempotency-key": "assistant-openai-owner-001" },
      body: JSON.stringify({ provider: "xai", question, approvedFactsHash: refreshedPreview.factsHash,
        approvedUsageQuoteHash: refreshedPreview.usageQuote.quoteHash })
    });
    assert.equal(answerResponse.status, 200);
    assert.equal(usageBudget.reservations.length, 1, "only the reviewed request may reserve budget");
    const answer = await answerResponse.json() as { answer: string; provider: string };
    assert.equal(answer.provider, "xai");
    assert.equal(answer.answer, "Verified fictional service facts are ready.");
    assert.equal(providerCalls, 1);
    assert.equal(providerUrl, "https://api.x.ai/v1/responses");
    assert.equal(providerPayload?.store, false);
    assert.equal(providerPayload?.max_output_tokens, 700);
    const sentContent = providerPayload?.input?.[1]?.content;
    assert.equal(typeof sentContent, "string");
    assert.match(sentContent ?? "", /Updated synthetic owner consultation/);
    assert.doesNotMatch(sentContent ?? "", /Synthetic Client Alice|Other tenant|tenant_assistant_other|workspaceId|question/);
    assert.doesNotMatch(sentContent ?? "", /private client note|private expense note|private category/);

    const mockLedger = await fetch(`${origin}/api/owner/assistant/query`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        provider: "mock",
        question: "Summarize my income and expenses",
        fromDate: "2026-04-01",
        toDate: "2026-04-30"
      })
    });
    assert.equal(mockLedger.status, 200);
    const ledger = await mockLedger.json() as {
      answer: string;
      facts: { summaries: Array<{ currency: string; kind: string; amount: string }> };
    };
    assert.match(ledger.answer, /totals stay separated|итоги разделены/iu);
    assert.deepEqual(ledger.facts.summaries, [
      { currency: "EUR", kind: "expense", entryCount: 1, amount: "EUR 40.00" },
      { currency: "USD", kind: "income", entryCount: 1, amount: "USD 125.00" }
    ]);
    assert.equal(providerCalls, 1, "mock mode must not call a provider");

    const mockCalendarResponse = await fetch(`${origin}/api/owner/assistant/query`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        provider: "mock",
        question: "Show my appointment schedule",
        fromDate: "2026-04-01",
        toDate: "2026-04-30"
      })
    });
    assert.equal(mockCalendarResponse.status, 200);
    const calendar = await mockCalendarResponse.json() as {
      answer: string;
      facts: { intent: string; appointmentCounts: unknown };
    };
    assert.equal(calendar.facts.intent, "calendar_summary");
    assert.deepEqual(calendar.facts.appointmentCounts, {
      confirmed: 2,
      completed: 1,
      cancelled: 0,
      byLocalDate: [{ localDate: "2026-04-14", confirmedCount: 2, completedCount: 1, cancelledCount: 0 }]
    });
    assert.match(calendar.answer, /3 calendar entries/u);
    assert.equal(summarizedWorkspace, SYNTHETIC_TENANT_ID);
    assert.equal(summarizedRange, "2026-04-01/2026-04-30");
    assert.doesNotMatch(JSON.stringify(calendar), /Synthetic Client Alice|appointmentId|clientName/);
    assert.equal(providerCalls, 1, "calendar mock must not call a provider");

    const openAiPreviewResponse = await fetch(`${origin}/api/owner/assistant/query`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ provider: "openai", question })
    });
    const openAiPreview = await openAiPreviewResponse.json() as typeof preview;
    const openAiAnswer = await fetch(`${origin}/api/owner/assistant/query`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json", "idempotency-key": "assistant-openai-owner-002" },
      body: JSON.stringify({ provider: "openai", question, approvedFactsHash: openAiPreview.factsHash,
        approvedUsageQuoteHash: openAiPreview.usageQuote.quoteHash })
    });
    assert.equal(openAiAnswer.status, 200);
    assert.equal(providerCalls, 2);
    assert.equal(providerUrl, "https://api.openai.com/v1/responses");

    const calendarQuestion = "What does my appointment schedule look like?";
    const calendarPreviewResponse = await fetch(`${origin}/api/owner/assistant/query`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        provider: "xai",
        question: calendarQuestion,
        fromDate: "2026-04-01",
        toDate: "2026-04-30"
      })
    });
    assert.equal(calendarPreviewResponse.status, 200);
    const calendarPreview = await calendarPreviewResponse.json() as {
      providerInput: { task: string; facts: unknown };
      factsHash: string;
      usageQuote: { provider: string; quoteHash: string };
    };
    assert.equal(calendarPreview.providerInput.task, "summarize_calendar");
    assert.doesNotMatch(JSON.stringify(calendarPreview.providerInput), /Synthetic Client Alice|appointmentId|clientName|contactValue/);
    const calendarAnswerResponse = await fetch(`${origin}/api/owner/assistant/query`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json", "idempotency-key": "assistant-calendar-xai-001" },
      body: JSON.stringify({
        provider: "xai",
        question: calendarQuestion,
        fromDate: "2026-04-01",
        toDate: "2026-04-30",
        approvedFactsHash: calendarPreview.factsHash,
        approvedUsageQuoteHash: calendarPreview.usageQuote.quoteHash
      })
    });
    assert.equal(calendarAnswerResponse.status, 200);
    assert.equal(providerCalls, 3);
    assert.equal(providerUrl, "https://api.x.ai/v1/responses");
    const calendarProviderContent = providerPayload?.input?.[1]?.content;
    assert.match(calendarProviderContent ?? "", /summarize_calendar/u);
    assert.match(calendarProviderContent ?? "", /2026-04-14/u);
    assert.doesNotMatch(calendarProviderContent ?? "", /Synthetic Client Alice|appointmentId|clientName|contactValue|contactMethod/u);

    const invalidTenantSelector = await fetch(`${origin}/api/owner/assistant/query`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ provider: "mock", question: "Show my services", workspaceId: OTHER_WORKSPACE })
    });
    assert.equal(invalidTenantSelector.status, 400);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("owner assistant live requests stay behind the shared disabled flag", async () => {
  let calls = 0;
  const generator = new MarketingCampaignGenerator({
    liveRequestsEnabled: false,
    openAiApiKey: "synthetic-key",
    fetcher: async () => {
      calls += 1;
      throw new Error("Disabled assistant call must not reach the provider");
    }
  });
  const providerInput = createOwnerAssistantProviderInput("en", createOwnerAssistantFacts("services", []));
  await assert.rejects(
    () => generator.answerOwnerAssistant("openai", providerInput,
      syntheticAiCallContext("owner_assistant", "assistant-invalid-answer-0001")),
    (error: unknown) => error instanceof Error && "code" in error && error.code === "live_disabled"
  );
  assert.equal(calls, 0);
});

test("owner assistant rejects AI commentary containing unverified numeric claims", async () => {
  const generator = new MarketingCampaignGenerator({
    liveRequestsEnabled: true,
    openAiApiKey: "synthetic-key",
    usageBudgetGuard: syntheticAiUsageController(),
    fetcher: async () => new Response(JSON.stringify({ output_text: "Your revenue is 900 USD." }), {
      status: 200,
      headers: { "content-type": "application/json" }
    })
  });
  const providerInput = createOwnerAssistantProviderInput("en", createOwnerAssistantFacts("services", []));
  await assert.rejects(
    () => generator.answerOwnerAssistant("openai", providerInput,
      syntheticAiCallContext("owner_assistant", "assistant-invalid-answer-0002")),
    (error: unknown) => error instanceof Error && "code" in error && error.code === "provider_failed"
  );
});

test("customer message draft requires exact owner review, stays tenant-scoped, and never sends", async () => {
  const repository = new MemoryTenantRepository();
  assert.equal(await repository.createWorkspace(SYNTHETIC_TENANT_ID), true);
  assert.equal(await repository.createWorkspace(OTHER_WORKSPACE), true);
  assert.equal(await repository.bindOwner(SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID), true);
  assert.equal(await repository.bindOwner("700000002", OTHER_WORKSPACE), true);
  const service = await repository.createService(SYNTHETIC_TENANT_ID, {
    title: "Synthetic Consultation",
    description: "A fictional service description for the owner workspace.",
    durationMinutes: 45,
    priceMinor: 12_500,
    currency: "USD"
  });
  const otherService = await repository.createService(OTHER_WORKSPACE, {
    title: "Other Tenant Private Service",
    description: "Must never appear in the signed-in owner's provider input.",
    durationMinutes: 30,
    priceMinor: 45_000,
    currency: "EUR"
  });
  assert.ok(service && otherService);

  const calls: Array<{ url: string; input: string; store?: boolean; maxOutputTokens?: number }> = [];
  const generator = new MarketingCampaignGenerator({
    liveRequestsEnabled: true,
    openAiApiKey: "synthetic-openai-key",
    xaiApiKey: "synthetic-xai-key",
    usageBudgetGuard: syntheticAiUsageController(),
    fetcher: async (url, init) => {
      const payload = JSON.parse(String(init?.body)) as {
        input: Array<{ content?: string }>;
        store?: boolean;
        max_output_tokens?: number;
      };
      calls.push({
        url: String(url),
        input: payload.input[1]?.content ?? "",
        ...(payload.store === undefined ? {} : { store: payload.store }),
        ...(payload.max_output_tokens === undefined ? {} : { maxOutputTokens: payload.max_output_tokens })
      });
      return new Response(JSON.stringify({ output_text: JSON.stringify({
        draft: "Hello! I would be happy to tell you more about this service."
      }) }), { status: 200, headers: { "content-type": "application/json" } });
    }
  });
  const server = createAppServer({
    webhookSecret: "synthetic-customer-message-test-only",
    botToken: SYNTHETIC_BOT_TOKEN,
    botUsername: "synthetic_customer_message_bot",
    repository,
    marketingGenerator: generator,
    nowSeconds: () => NOW_SECONDS,
    secureCookies: false,
    sessionPersistenceAvailable: true
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address !== null && typeof address !== "string");
  if (address === null || typeof address === "string") throw new Error("Expected a local listener");
  const origin = `http://127.0.0.1:${address.port}`;
  try {
    const cookies = new Map<string, string>();
    for (const ownerId of [700_000_001, 700_000_002]) {
      const login = await fetch(`${origin}/api/mini-app/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ initData: buildSignedInitData(SYNTHETIC_BOT_TOKEN, NOW_SECONDS, ownerId) })
      });
      assert.equal(login.status, 200);
      const cookie = login.headers.get("set-cookie")?.split(";", 1)[0];
      assert.ok(cookie);
      cookies.set(String(ownerId), cookie);
    }
    const ownerCookie = cookies.get("700000001");
    assert.ok(ownerCookie);

    const baseRequest = {
      provider: "openai",
      purpose: "service_reply",
      tone: "warm",
      language: "en",
      serviceId: service.serviceId
    };
    const unauthorized = await fetch(`${origin}/api/owner/assistant/message-draft`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(baseRequest)
    });
    assert.equal(unauthorized.status, 401);

    const previewResponse = await fetch(`${origin}/api/owner/assistant/message-draft`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify(baseRequest)
    });
    assert.equal(previewResponse.status, 200);
    const preview = await previewResponse.json() as {
      previewOnly: boolean;
      provider: string;
      providerInput: { task: string; service: { title: string; description: string }; purpose: string };
      factsHash: string;
      usageQuote: { provider: string; model: string; maximumReservationUsd: string; quoteHash: string };
    };
    assert.equal(preview.previewOnly, true);
    assert.equal(preview.provider, "openai");
    assert.equal(preview.usageQuote.provider, "openai");
    assert.match(preview.usageQuote.maximumReservationUsd, /^(0|[1-9][0-9]*)\.[0-9]{6}$/u);
    assert.match(preview.usageQuote.quoteHash, /^[a-f0-9]{64}$/u);
    assert.equal(preview.providerInput.task, "draft_customer_message");
    assert.equal(preview.providerInput.service.title, "Synthetic Consultation");
    assert.equal(preview.providerInput.service.description, "A fictional service description for the owner workspace.");
    assert.equal(preview.providerInput.purpose, "service_reply");
    assert.doesNotMatch(JSON.stringify(preview.providerInput), /Other Tenant Private Service|Must never appear|12_500|workspaceId/);
    assert.equal(calls.length, 0, "review must not call a provider");

    const wrongProvider = await fetch(`${origin}/api/owner/assistant/message-draft`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify({ ...baseRequest, provider: "xai", approvedFactsHash: preview.factsHash,
        approvedUsageQuoteHash: preview.usageQuote.quoteHash })
    });
    assert.equal(wrongProvider.status, 409);
    const crossWorkspaceService = await fetch(`${origin}/api/owner/assistant/message-draft`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify({ ...baseRequest, serviceId: otherService.serviceId })
    });
    assert.equal(crossWorkspaceService.status, 404);
    assert.equal(calls.length, 0);

    await repository.updateService(SYNTHETIC_TENANT_ID, service.serviceId, { title: "Changed Consultation" });
    const staleReview = await fetch(`${origin}/api/owner/assistant/message-draft`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify({ ...baseRequest, approvedFactsHash: preview.factsHash,
        approvedUsageQuoteHash: preview.usageQuote.quoteHash })
    });
    assert.equal(staleReview.status, 409);
    assert.equal(calls.length, 0, "changed service facts must not reach a provider");

    const refreshed = await fetch(`${origin}/api/owner/assistant/message-draft`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify(baseRequest)
    });
    const refreshedPreview = await refreshed.json() as typeof preview;
    const prepared = await fetch(`${origin}/api/owner/assistant/message-draft`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json", "idempotency-key": "message-openai-owner-001" },
      body: JSON.stringify({ ...baseRequest, approvedFactsHash: refreshedPreview.factsHash,
        approvedUsageQuoteHash: refreshedPreview.usageQuote.quoteHash })
    });
    assert.equal(prepared.status, 200);
    const result = await prepared.json() as { provider: string; draft: string };
    assert.equal(result.provider, "openai");
    assert.equal(result.draft, "Hello! I would be happy to tell you more about this service.");
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.url, "https://api.openai.com/v1/responses");
    assert.equal(calls[0]?.store, false);
    assert.equal(calls[0]?.maxOutputTokens, 450);
    assert.match(calls[0]?.input ?? "", /Changed Consultation/);
    assert.doesNotMatch(calls[0]?.input ?? "", /Other Tenant Private Service|Must never appear|workspaceId|booking|appointment|chat/iu);

    const mockPreviewResponse = await fetch(`${origin}/api/owner/assistant/message-draft`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify({ ...baseRequest, provider: "mock" })
    });
    const mockPreview = await mockPreviewResponse.json() as typeof preview;
    const mockPrepared = await fetch(`${origin}/api/owner/assistant/message-draft`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify({ ...baseRequest, provider: "mock", approvedFactsHash: mockPreview.factsHash })
    });
    assert.equal(mockPrepared.status, 200);
    assert.match((await mockPrepared.json() as { draft: string }).draft, /Changed Consultation/);
    assert.equal(calls.length, 1, "mock message drafting must not call a provider");

    const xaiRequest = { ...baseRequest, provider: "xai" };
    const xaiPreviewResponse = await fetch(`${origin}/api/owner/assistant/message-draft`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify(xaiRequest)
    });
    const xaiPreview = await xaiPreviewResponse.json() as typeof preview;
    const xaiPrepared = await fetch(`${origin}/api/owner/assistant/message-draft`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json", "idempotency-key": "message-xai-owner-001" },
      body: JSON.stringify({ ...xaiRequest, approvedFactsHash: xaiPreview.factsHash,
        approvedUsageQuoteHash: xaiPreview.usageQuote.quoteHash })
    });
    assert.equal(xaiPrepared.status, 200);
    assert.equal(calls.length, 2);
    assert.equal(calls[1]?.url, "https://api.x.ai/v1/responses");
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("customer message drafts obey the shared live-request cost gate", async () => {
  const request = parseOwnerCustomerMessageRequest({
    provider: "openai",
    purpose: "service_reply",
    tone: "warm",
    language: "en",
    serviceId: "1"
  });
  assert.ok(request);
  const service = {
    serviceId: "1",
    title: "Synthetic Consultation",
    description: "Synthetic description",
    durationMinutes: 30,
    priceMinor: 1_000,
    currency: "USD",
    isActive: true
  };
  const providerInput = createOwnerCustomerMessageProviderInput(request, service);
  let calls = 0;
  const generator = new MarketingCampaignGenerator({
    liveRequestsEnabled: false,
    openAiApiKey: "synthetic-openai-key",
    fetcher: async () => {
      calls += 1;
      throw new Error("The shared disabled gate must prevent a fetch");
    }
  });
  await assert.rejects(
    () => generator.draftOwnerCustomerMessage("openai", providerInput),
    (error: unknown) => error instanceof Error && "code" in error && error.code === "live_disabled"
  );
  assert.equal(calls, 0);
});
