import assert from "node:assert/strict";
import test from "node:test";
import { createAppServer } from "../src/app.ts";
import {
  MarketingCampaignGenerator,
  MarketingProviderError,
  calculateDiscountedPriceMinor,
  createMarketingCampaignGeneratorFromEnvironment,
  parseMarketingBrandProfile,
  parseMarketingCampaignFeedbackInput,
  parseMarketingCampaignInput,
  parseMarketingGenerationRequest
} from "../src/marketing.ts";
import { MemoryTenantRepository } from "../src/memory-repository.ts";
import {
  buildSignedInitData,
  SYNTHETIC_BOT_TOKEN,
  SYNTHETIC_OWNER_ID,
  SYNTHETIC_TENANT_ID
} from "../synthetic-fixtures.ts";

const NOW_SECONDS = 1_800_000_000;

const brief = {
  businessName: "",
  businessSummary: "",
  goal: "Introduce a new service",
  audience: "Independent professionals",
  brandVoice: "Warm and clear",
  constraints: "Do not promise a specific result",
  services: [{ title: "Synthetic consultation", description: "Synthetic fixture", price: "$45.00" }]
};

test("marketing request parser accepts a bounded brief and rejects unsafe shapes", () => {
  assert.deepEqual(parseMarketingGenerationRequest({
    provider: "mock",
    goal: "  Introduce a service  ",
    audience: "Independent professionals",
    serviceIds: ["1"]
  }), {
    provider: "mock",
    goal: "Introduce a service",
    audience: "Independent professionals",
    brandVoice: "",
    constraints: "",
    serviceIds: ["1"],
    campaignExampleIds: []
  });
  assert.equal(parseMarketingGenerationRequest({
    provider: "mock",
    goal: "Promote a service",
    audience: "Synthetic audience",
    serviceIds: ["1"],
    discountPercent: 15
  })?.discountPercent, 15);
  for (const discountPercent of [0, 100, 15.5, "15"]) {
    assert.equal(parseMarketingGenerationRequest({
      provider: "mock",
      goal: "Promote a service",
      audience: "Synthetic audience",
      serviceIds: ["1"],
      discountPercent
    }), undefined);
  }
  assert.equal(parseMarketingGenerationRequest({
    provider: "openai",
    goal: "x".repeat(501),
    audience: "Audience",
    serviceIds: ["1"]
  }), undefined);
  assert.equal(parseMarketingGenerationRequest({
    provider: "xai",
    goal: "Goal",
    audience: "Audience",
    serviceIds: ["1", "1"]
  }), undefined);
  assert.equal(parseMarketingGenerationRequest({
    provider: "mock",
    goal: "Goal",
    audience: "Audience",
    serviceIds: ["1", "2", "3", "4", "5", "6"]
  }), undefined);
  assert.equal(parseMarketingGenerationRequest({
    provider: "mock",
    goal: "Goal",
    audience: "Audience",
    serviceIds: ["1"],
    telegramMessages: ["must not be accepted"]
  }), undefined);
  assert.deepEqual(parseMarketingGenerationRequest({
    provider: "openai",
    goal: "Goal",
    audience: "Audience",
    serviceIds: ["1"],
    campaignExampleIds: ["mc-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "mc-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"]
  })?.campaignExampleIds, ["mc-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "mc-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"]);
  assert.equal(parseMarketingGenerationRequest({
    provider: "openai",
    goal: "Goal",
    audience: "Audience",
    serviceIds: ["1"],
    campaignExampleIds: [
      "mc-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "mc-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      "mc-cccccccccccccccccccccccccccccccc"
    ]
  }), undefined);
  assert.equal(parseMarketingGenerationRequest({
    provider: "xai",
    goal: "Goal",
    audience: "Audience",
    serviceIds: ["1"],
    campaignExampleIds: ["mc-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "mc-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"]
  }), undefined);
  assert.equal(parseMarketingGenerationRequest({
    provider: "xai",
    goal: "Goal",
    audience: "Audience",
    serviceIds: ["1"],
    campaignExampleIds: ["tenant_other_002"]
  }), undefined);
});

test("marketing profile, campaign and feedback parsers accept bounded owner data only", () => {
  assert.deepEqual(parseMarketingBrandProfile({
    businessName: "  Synthetic Studio  ",
    businessSummary: " Synthetic facts ",
    defaultAudience: "Synthetic audience",
    brandVoice: "Warm",
    constraints: "No guarantees"
  }), {
    businessName: "Synthetic Studio",
    businessSummary: "Synthetic facts",
    defaultAudience: "Synthetic audience",
    brandVoice: "Warm",
    constraints: "No guarantees"
  });
  assert.equal(parseMarketingBrandProfile({ businessName: "Studio", workspaceId: "tenant_other" }), undefined);
  assert.equal(parseMarketingBrandProfile({ businessSummary: "x".repeat(1_001) }), undefined);

  const campaign = { provider: "mock", brief, draft: "Synthetic saved draft" };
  assert.deepEqual(parseMarketingCampaignInput(campaign), campaign);
  const promotionalCampaign = {
    ...campaign,
    brief: {
      ...brief,
      services: [{
        title: "Synthetic consultation",
        description: "Synthetic fixture",
        price: "$45.00",
        discountPercent: 15,
        discountedPrice: "$38.25"
      }]
    }
  };
  assert.deepEqual(parseMarketingCampaignInput(promotionalCampaign), promotionalCampaign);
  assert.equal(parseMarketingCampaignInput({
    ...promotionalCampaign,
    brief: {
      ...promotionalCampaign.brief,
      services: [{
        title: "Synthetic consultation",
        description: "Synthetic fixture",
        price: "$45.00",
        discountPercent: 15
      }]
    }
  }), undefined);
  assert.equal(parseMarketingCampaignInput({ ...campaign, telegramMessages: ["private chat"] }), undefined);
  assert.deepEqual(parseMarketingCampaignFeedbackInput({ rating: "helpful", note: "Use a shorter opening" }), {
    rating: "helpful",
    note: "Use a shorter opening"
  });
  assert.equal(parseMarketingCampaignFeedbackInput({ rating: "helpful", workspaceId: "tenant_other" }), undefined);
  assert.equal(parseMarketingCampaignFeedbackInput({ rating: "needs_changes", note: "x".repeat(501) }), undefined);
});

test("promotion price calculation rounds exact minor units and rejects invalid inputs", () => {
  assert.equal(calculateDiscountedPriceMinor(45_000, 15), 38_250);
  assert.equal(calculateDiscountedPriceMinor(1_001, 15), 851);
  assert.equal(calculateDiscountedPriceMinor(0, 15), 0);
  assert.equal(calculateDiscountedPriceMinor(45_000, 0), undefined);
  assert.equal(calculateDiscountedPriceMinor(45_000, 100), undefined);
  assert.equal(calculateDiscountedPriceMinor(Number.MAX_SAFE_INTEGER + 1, 15), undefined);
});

test("mock marketing draft never calls a provider", async () => {
  let calls = 0;
  const generator = new MarketingCampaignGenerator({
    liveRequestsEnabled: false,
    openAiApiKey: "unused-openai-test-key",
    xaiApiKey: "unused-xai-test-key",
    fetcher: async () => {
      calls += 1;
      throw new Error("Unexpected provider request");
    }
  });

  const draft = await generator.generate("mock", brief, [{ draft: "Synthetic style example" }]);
  assert.match(draft, /Preview draft — no AI provider was called/);
  assert.match(draft, /Synthetic consultation/);
  assert.equal(calls, 0);
  assert.deepEqual(generator.status(), {
    liveRequestsEnabled: false,
    providers: {
      openai: { configured: true, model: "gpt-6-luna" },
      xai: { configured: true, model: "grok-4.7" }
    }
  });
  assert.doesNotMatch(JSON.stringify(generator.status()), /unused-.*test-key/);
});

test("each live provider uses its own Responses endpoint with storage disabled", async () => {
  const requests: Array<{ url: string; init: RequestInit }> = [];
  const generator = new MarketingCampaignGenerator({
    liveRequestsEnabled: true,
    openAiApiKey: "synthetic-openai-key",
    xaiApiKey: "synthetic-xai-key",
    fetcher: async (input, init = {}) => {
      requests.push({ url: String(input), init });
      return new Response(JSON.stringify({
        output: [{ content: [{ type: "output_text", text: "Synthetic campaign draft" }] }]
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
  });

  assert.equal(await generator.generate("openai", brief), "Synthetic campaign draft");
  const longStyleExample = "Synthetic approved style example".padEnd(4_000, "x");
  assert.equal(await generator.generate("openai", brief, [{ draft: longStyleExample }]), "Synthetic campaign draft");
  assert.equal(await generator.generate("xai", brief), "Synthetic campaign draft");
  assert.equal(await generator.generate("xai", brief, [{ draft: longStyleExample }]), "Synthetic campaign draft");
  assert.equal(requests.length, 4);
  assert.equal(requests[0]?.url, "https://api.openai.com/v1/responses");
  assert.equal(requests[1]?.url, "https://api.openai.com/v1/responses");
  assert.equal(requests[2]?.url, "https://api.x.ai/v1/responses");
  assert.equal(requests[3]?.url, "https://api.x.ai/v1/responses");
  const openAiBody = JSON.parse(String(requests[0]?.init.body)) as Record<string, unknown>;
  const openAiExampleBody = JSON.parse(String(requests[1]?.init.body)) as Record<string, unknown>;
  const xaiBody = JSON.parse(String(requests[2]?.init.body)) as Record<string, unknown>;
  const xaiExampleBody = JSON.parse(String(requests[3]?.init.body)) as Record<string, unknown>;
  assert.equal(openAiBody.store, false);
  assert.equal(xaiBody.store, false);
  assert.equal(xaiExampleBody.store, false);
  assert.equal(openAiBody.max_output_tokens, 1_200);
  assert.equal(xaiBody.max_output_tokens, 1_200);
  assert.equal(new Headers(requests[0]?.init.headers).get("authorization"), "Bearer synthetic-openai-key");
  assert.equal(new Headers(requests[1]?.init.headers).get("authorization"), "Bearer synthetic-openai-key");
  assert.equal(new Headers(requests[2]?.init.headers).get("authorization"), "Bearer synthetic-xai-key");
  assert.equal(new Headers(requests[3]?.init.headers).get("authorization"), "Bearer synthetic-xai-key");
  const openAiInput = openAiBody.input as Array<{ content: string }>;
  const xaiExampleInput = xaiExampleBody.input as Array<{ content: string }>;
  const openAiExampleInput = openAiExampleBody.input as Array<{ content: string }>;
  assert.deepEqual(JSON.parse(openAiInput[1]?.content ?? "{}").styleExamples, []);
  assert.deepEqual(
    JSON.parse(xaiExampleInput[1]?.content ?? "{}").styleExamples,
    [longStyleExample.slice(0, 3_000)]
  );
  const userPayload = JSON.parse(openAiExampleInput[1]?.content ?? "{}") as {
    brief: unknown;
    styleExamples: string[];
  };
  assert.deepEqual(userPayload.brief, brief);
  assert.deepEqual(userPayload.styleExamples, [longStyleExample.slice(0, 3_000)]);
});

test("live generation is blocked without explicit enablement or a provider key", async () => {
  let calls = 0;
  const disabled = new MarketingCampaignGenerator({
    liveRequestsEnabled: false,
    openAiApiKey: "synthetic-key",
    fetcher: async () => {
      calls += 1;
      return new Response("{}", { status: 200 });
    }
  });
  await assert.rejects(disabled.generate("openai", brief), (error: unknown) =>
    error instanceof MarketingProviderError && error.code === "live_disabled");
  assert.equal(calls, 0);

  const environmentConfigured = createMarketingCampaignGeneratorFromEnvironment({
    OPENAI_API_KEY: "synthetic-openai-key",
    XAI_API_KEY: "synthetic-xai-key"
  });
  assert.equal(environmentConfigured.status().liveRequestsEnabled, false);
  assert.equal(environmentConfigured.status().providers.openai.configured, true);
  assert.equal(environmentConfigured.status().providers.xai.configured, true);
  await assert.rejects(environmentConfigured.generate("openai", brief), (error: unknown) =>
    error instanceof MarketingProviderError && error.code === "live_disabled");

  const missingKey = new MarketingCampaignGenerator({ liveRequestsEnabled: true });
  await assert.rejects(missingKey.generate("xai", brief), (error: unknown) =>
    error instanceof MarketingProviderError && error.code === "provider_not_configured");
  assert.equal(calls, 0);
});

test("marketing API requires the owner session and only sends that tenant's selected services", async () => {
  const repository = new MemoryTenantRepository();
  const otherWorkspaceId = "tenant_other_002";
  assert.equal(await repository.createWorkspace(SYNTHETIC_TENANT_ID), true);
  assert.equal(await repository.createWorkspace(otherWorkspaceId), true);
  assert.equal(await repository.bindOwner(SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID), true);
  const ownerService = await repository.createService(SYNTHETIC_TENANT_ID, {
    title: "Synthetic consultation",
    description: "Only this owner-selected service may be sent",
    durationMinutes: 45,
    priceMinor: 4_500,
    currency: "USD"
  });
  const otherService = await repository.createService(otherWorkspaceId, {
    title: "Other tenant private offer",
    description: "Must never appear in this draft",
    durationMinutes: 30,
    priceMinor: 2_500,
    currency: "USD"
  });
  assert.ok(ownerService);
  assert.ok(otherService);
  const generator = new MarketingCampaignGenerator({ liveRequestsEnabled: false });
  const server = createAppServer({
    webhookSecret: "synthetic-marketing-test-only",
    botToken: SYNTHETIC_BOT_TOKEN,
    botUsername: "synthetic_marketing_bot",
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
    const unauthorized = await fetch(`${origin}/api/owner/marketing/status`);
    assert.equal(unauthorized.status, 401);
    const unauthorizedProfile = await fetch(origin + "/api/owner/marketing/profile");
    assert.equal(unauthorizedProfile.status, 401);
    const unauthorizedHistory = await fetch(origin + "/api/owner/marketing/campaigns");
    assert.equal(unauthorizedHistory.status, 401);

    const login = await fetch(`${origin}/api/mini-app/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ initData: buildSignedInitData(SYNTHETIC_BOT_TOKEN, NOW_SECONDS) })
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.get("set-cookie")?.split(";", 1)[0];
    assert.ok(cookie);

    const status = await fetch(`${origin}/api/owner/marketing/status`, { headers: { cookie } });
    assert.equal(status.status, 200);
    assert.deepEqual(await status.json(), generator.status());

    const profileResponse = await fetch(origin + "/api/owner/marketing/profile", { headers: { cookie } });
    assert.equal(profileResponse.status, 200);
    assert.deepEqual((await profileResponse.json() as { profile: unknown }).profile, {
      businessName: "",
      businessSummary: "",
      defaultAudience: "",
      brandVoice: "",
      constraints: "",
      updatedAt: null
    });
    const profileSave = await fetch(origin + "/api/owner/marketing/profile", {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        businessName: "Synthetic Studio",
        businessSummary: "A fictional independent service business",
        defaultAudience: "Synthetic independent professionals",
        brandVoice: "Warm and clear",
        constraints: "Do not promise results"
      })
    });
    assert.equal(profileSave.status, 200);
    const savedProfile = await profileSave.json() as { profile: { businessName: string; updatedAt: string | null } };
    assert.equal(savedProfile.profile.businessName, "Synthetic Studio");
    assert.ok(savedProfile.profile.updatedAt);

    const response = await fetch(`${origin}/api/owner/marketing/generate`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        provider: "mock",
        goal: "Introduce a synthetic service",
        audience: "Synthetic independent professionals",
        discountPercent: 15,
        serviceIds: [ownerService?.serviceId]
      })
    });
    assert.equal(response.status, 200);
    const result = await response.json() as {
      provider: string;
      draft: string;
      brief: {
        businessName: string;
        businessSummary: string;
        brandVoice: string;
        constraints: string;
        services: Array<{ title: string; description: string; price: string; discountPercent?: number; discountedPrice?: string }>;
      };
    };
    assert.equal(result.provider, "mock");
    assert.match(result.draft, /Synthetic consultation/);
    assert.doesNotMatch(result.draft, /Other tenant private offer/);
    assert.equal(result.brief.businessName, "Synthetic Studio");
    assert.equal(result.brief.businessSummary, "A fictional independent service business");
    assert.equal(result.brief.brandVoice, "Warm and clear");
    assert.match(result.brief.constraints, /Do not promise results/);
    assert.deepEqual(result.brief.services[0], {
      title: "Synthetic consultation",
      description: "Only this owner-selected service may be sent",
      price: "$45.00",
      discountPercent: 15,
      discountedPrice: "$38.25"
    });
    assert.match(result.draft, /Synthetic consultation: \$45\.00 → \$38\.25 \(15% off\)/);

    const saveCampaign = await fetch(origin + "/api/owner/marketing/campaigns", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ provider: result.provider, brief: result.brief, draft: result.draft })
    });
    assert.equal(saveCampaign.status, 201);
    const savedCampaign = await saveCampaign.json() as {
      campaign: { campaignId: string; draft: string; feedback: unknown };
    };
    assert.match(savedCampaign.campaign.campaignId, /^mc-[a-f0-9]{32}$/);
    assert.equal(savedCampaign.campaign.draft, result.draft);
    assert.equal(savedCampaign.campaign.feedback, null);

    const history = await fetch(origin + "/api/owner/marketing/campaigns", { headers: { cookie } });
    assert.equal(history.status, 200);
    const historyBody = await history.json() as { campaigns: Array<{ campaignId: string }>; hasMore: boolean };
    assert.equal(historyBody.campaigns[0]?.campaignId, savedCampaign.campaign.campaignId);
    assert.equal(historyBody.hasMore, false);

    const feedbackResponse = await fetch(
      origin + "/api/owner/marketing/campaigns/" + savedCampaign.campaign.campaignId + "/feedback",
      {
        method: "PATCH",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ rating: "helpful", note: "Keep the concise opening" })
      }
    );
    assert.equal(feedbackResponse.status, 200);
    const feedbackBody = await feedbackResponse.json() as { feedback: { rating: string; note: string; updatedAt: string } };
    assert.equal(feedbackBody.feedback.rating, "helpful");
    assert.equal(feedbackBody.feedback.note, "Keep the concise opening");
    assert.ok(feedbackBody.feedback.updatedAt);

    const helpfulExamples = await repository.getHelpfulMarketingCampaignExamples(
      SYNTHETIC_TENANT_ID, [savedCampaign.campaign.campaignId]
    );
    assert.deepEqual(helpfulExamples.map((campaign) => campaign.campaignId), [savedCampaign.campaign.campaignId]);

    const crossTenant = await fetch(`${origin}/api/owner/marketing/generate`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        provider: "mock",
        goal: "Introduce a synthetic service",
        audience: "Synthetic independent professionals",
        serviceIds: [otherService?.serviceId]
      })
    });
    assert.equal(crossTenant.status, 400);
    assert.deepEqual(await crossTenant.json(), { error: "invalid_service_selection" });

    const otherCampaign = await repository.createMarketingCampaign(otherWorkspaceId, {
      provider: "mock",
      brief,
      draft: "Other tenant saved draft"
    });
    assert.ok(otherCampaign);
    await repository.updateMarketingCampaignFeedback(otherWorkspaceId, otherCampaign.campaignId, { rating: "helpful" });
    assert.deepEqual(await repository.getHelpfulMarketingCampaignExamples(
      SYNTHETIC_TENANT_ID, [otherCampaign.campaignId]
    ), []);
    assert.deepEqual((await repository.getHelpfulMarketingCampaignExamples(
      otherWorkspaceId, [otherCampaign.campaignId]
    )).map((campaign) => campaign.campaignId), [otherCampaign.campaignId]);
    const crossTenantDelete = await fetch(
      origin + "/api/owner/marketing/campaigns/" + otherCampaign.campaignId,
      { method: "DELETE", headers: { cookie } }
    );
    assert.equal(crossTenantDelete.status, 404);
    assert.equal((await repository.listMarketingCampaigns(otherWorkspaceId, { limit: 25, offset: 0 })).length, 1);

    const paidDisabled = await fetch(`${origin}/api/owner/marketing/generate`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        provider: "openai",
        goal: "Introduce a synthetic service",
        audience: "Synthetic independent professionals",
        serviceIds: [ownerService?.serviceId]
      })
    });
    assert.equal(paidDisabled.status, 409);
    assert.deepEqual(await paidDisabled.json(), { error: "live_generation_disabled" });

    const providerBodies: Array<Record<string, unknown>> = [];
    const liveServer = createAppServer({
      webhookSecret: "synthetic-marketing-test-only",
      botToken: SYNTHETIC_BOT_TOKEN,
      botUsername: "synthetic_marketing_bot",
      repository,
      marketingGenerator: new MarketingCampaignGenerator({
        liveRequestsEnabled: true,
        openAiApiKey: "synthetic-openai-key",
        fetcher: async (_url, init = {}) => {
          providerBodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
          return new Response(JSON.stringify({ output_text: "Synthetic live campaign" }), { status: 200 });
        }
      }),
      nowSeconds: () => NOW_SECONDS,
      secureCookies: false,
      sessionPersistenceAvailable: true
    });
    await new Promise<void>((resolve) => liveServer.listen(0, "127.0.0.1", resolve));
    const liveAddress = liveServer.address();
    assert.ok(liveAddress !== null && typeof liveAddress !== "string");
    if (liveAddress === null || typeof liveAddress === "string") throw new Error("Expected a live test listener");
    const liveOrigin = `http://127.0.0.1:${liveAddress.port}`;
    try {
      const liveResponse = await fetch(`${liveOrigin}/api/owner/marketing/generate`, {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({
          provider: "openai",
          goal: "Introduce a synthetic service",
          audience: "Synthetic independent professionals",
          serviceIds: [ownerService?.serviceId],
          campaignExampleIds: [savedCampaign.campaign.campaignId]
        })
      });
      assert.equal(liveResponse.status, 200);
      assert.equal((await liveResponse.json() as { exampleCount: number }).exampleCount, 1);
      const providerInput = providerBodies[0]?.input as Array<{ content: string }>;
      const providerPayload = JSON.parse(providerInput[1]?.content ?? "{}") as {
        brief: unknown;
        styleExamples: string[];
      };
      assert.deepEqual(providerPayload.styleExamples, [result.draft]);
      assert.doesNotMatch(JSON.stringify(providerPayload), /Other tenant saved draft/);

      const withoutExamples = await fetch(`${liveOrigin}/api/owner/marketing/generate`, {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({
          provider: "openai",
          goal: "Introduce a synthetic service",
          audience: "Synthetic independent professionals",
          serviceIds: [ownerService?.serviceId]
        })
      });
      assert.equal(withoutExamples.status, 200);
      const secondProviderInput = providerBodies[1]?.input as Array<{ content: string }>;
      assert.deepEqual(JSON.parse(secondProviderInput[1]?.content ?? "{}").styleExamples, []);

      const crossTenantExample = await fetch(`${liveOrigin}/api/owner/marketing/generate`, {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({
          provider: "openai",
          goal: "Introduce a synthetic service",
          audience: "Synthetic independent professionals",
          serviceIds: [ownerService?.serviceId],
          campaignExampleIds: [otherCampaign.campaignId]
        })
      });
      assert.equal(crossTenantExample.status, 400);
      assert.deepEqual(await crossTenantExample.json(), { error: "invalid_marketing_examples" });
      assert.equal(providerBodies.length, 2);
    } finally {
      await new Promise<void>((resolve, reject) => liveServer.close((error) => error ? reject(error) : resolve()));
    }

    const invalidOffset = await fetch(origin + "/api/owner/marketing/campaigns?offset=-1", { headers: { cookie } });
    assert.equal(invalidOffset.status, 400);
    const deletedCampaign = await fetch(
      origin + "/api/owner/marketing/campaigns/" + savedCampaign.campaign.campaignId,
      { method: "DELETE", headers: { cookie } }
    );
    assert.equal(deletedCampaign.status, 200);
    const emptyHistory = await fetch(origin + "/api/owner/marketing/campaigns", { headers: { cookie } });
    assert.deepEqual(await emptyHistory.json(), { campaigns: [], hasMore: false, offset: 0 });
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
