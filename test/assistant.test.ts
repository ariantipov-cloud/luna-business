import assert from "node:assert/strict";
import test from "node:test";
import { createAppServer } from "../src/app.ts";
import {
  createOwnerAssistantFacts,
  parseOwnerAssistantRequest
} from "../src/assistant.ts";
import { MemoryTenantRepository } from "../src/memory-repository.ts";
import { MarketingCampaignGenerator } from "../src/marketing.ts";
import {
  buildSignedInitData,
  SYNTHETIC_BOT_TOKEN,
  SYNTHETIC_OWNER_ID,
  SYNTHETIC_TENANT_ID
} from "../synthetic-fixtures.ts";

const NOW_SECONDS = 1_800_000_000;
const OTHER_WORKSPACE = "tenant_assistant_other";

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
    approvedFactsHash: "a".repeat(64)
  })?.period, { fromDate: "2026-01-01", toDate: "2026-12-31" });
  for (const request of [
    { provider: "mock", question: "Tell me a joke" },
    { provider: "mock", question: "List my services and summarize the ledger" },
    { provider: "mock", question: "What were my expenses?" },
    { provider: "mock", question: "Show my services", workspaceId: OTHER_WORKSPACE },
    { provider: "openai", question: "Summarize my income", fromDate: "2026-01-01", toDate: "2027-01-02" },
    { provider: "openai", question: "Summarize my income", fromDate: "2026-02-30", toDate: "2026-03-01" },
    { provider: "mock", question: "Show my services", approvedFactsHash: "a".repeat(64) }
  ]) assert.equal(parseOwnerAssistantRequest(request), undefined);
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
  const generator = new MarketingCampaignGenerator({
    liveRequestsEnabled: true,
    openAiApiKey: "synthetic-openai-key",
    xaiApiKey: "synthetic-xai-key",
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
    };
    assert.equal(preview.previewOnly, true);
    assert.equal(preview.provider, "xai");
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
      body: JSON.stringify({ provider: "openai", question, approvedFactsHash: preview.factsHash })
    });
    assert.equal(wrongProvider.status, 409, "review approval must be bound to the provider");
    assert.equal(providerCalls, 0);

    await repository.updateService(SYNTHETIC_TENANT_ID, ownerService.serviceId, {
      title: "Updated synthetic owner consultation"
    });

    const stale = await fetch(`${origin}/api/owner/assistant/query`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ provider: "xai", question, approvedFactsHash: preview.factsHash })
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
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ provider: "xai", question, approvedFactsHash: refreshedPreview.factsHash })
    });
    assert.equal(answerResponse.status, 200);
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

    const openAiPreviewResponse = await fetch(`${origin}/api/owner/assistant/query`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ provider: "openai", question })
    });
    const openAiPreview = await openAiPreviewResponse.json() as typeof preview;
    const openAiAnswer = await fetch(`${origin}/api/owner/assistant/query`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ provider: "openai", question, approvedFactsHash: openAiPreview.factsHash })
    });
    assert.equal(openAiAnswer.status, 200);
    assert.equal(providerCalls, 2);
    assert.equal(providerUrl, "https://api.openai.com/v1/responses");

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
  await assert.rejects(
    () => generator.answerOwnerAssistant("openai", { task: "describe_services", language: "en", facts: {} }),
    (error: unknown) => error instanceof Error && "code" in error && error.code === "live_disabled"
  );
  assert.equal(calls, 0);
});

test("owner assistant rejects AI commentary containing unverified numeric claims", async () => {
  const generator = new MarketingCampaignGenerator({
    liveRequestsEnabled: true,
    openAiApiKey: "synthetic-key",
    fetcher: async () => new Response(JSON.stringify({ output_text: "Your revenue is 900 USD." }), {
      status: 200,
      headers: { "content-type": "application/json" }
    })
  });
  await assert.rejects(
    () => generator.answerOwnerAssistant("openai", { task: "summarize_ledger", language: "en", facts: {} }),
    (error: unknown) => error instanceof Error && "code" in error && error.code === "provider_failed"
  );
});
