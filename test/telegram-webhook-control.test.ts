import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { createAppServer } from "../src/app.ts";
import { MemoryTenantRepository } from "../src/memory-repository.ts";
import {
  createTelegramWebhookController,
  TelegramWebhookConflictError,
  TELEGRAM_BUSINESS_WEBHOOK_UPDATES
} from "../src/telegram/webhook-control.ts";

const OWNER_ID = "7001001";
const WORKSPACE_ID = "synthetic-telegram-workspace";
const SESSION_TOKEN = "w".repeat(43);
const BOT_TOKEN = "synthetic-bot-token";
const WEBHOOK_SECRET = "synthetic_webhook_secret-1234567890";
const WEBHOOK_URL = "https://luna-development.example/telegram/webhook";

function telegramResponse(result: unknown): Response {
  return new Response(JSON.stringify({ ok: true, result }), {
    status: 200,
    headers: { "content-type": "application/json" }
  });
}

test("webhook controller registers only a free LUNA endpoint and preserves queued updates", async () => {
  let currentUrl = "";
  let currentAllowedUpdates: string[] = [];
  let setWebhookCalls = 0;
  let setWebhookBody: Record<string, unknown> | undefined;
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith("/getWebhookInfo")) {
      return telegramResponse({
        url: currentUrl,
        pending_update_count: 3,
        allowed_updates: currentAllowedUpdates
      });
    }
    if (url.endsWith("/setWebhook")) {
      setWebhookCalls += 1;
      setWebhookBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      currentUrl = String(setWebhookBody.url);
      currentAllowedUpdates = setWebhookBody.allowed_updates as string[];
      return telegramResponse(true);
    }
    throw new Error("Unexpected synthetic Telegram API endpoint");
  };
  const controller = createTelegramWebhookController({
    botToken: BOT_TOKEN,
    webhookSecret: WEBHOOK_SECRET,
    webhookUrl: WEBHOOK_URL,
    fetcher
  });

  const status = await controller.register();

  assert.equal(setWebhookCalls, 1);
  assert.equal(status.registered, true);
  assert.equal(status.businessUpdatesEnabled, true);
  assert.deepEqual(setWebhookBody?.allowed_updates, TELEGRAM_BUSINESS_WEBHOOK_UPDATES);
  assert.equal(setWebhookBody?.secret_token, WEBHOOK_SECRET);
  assert.equal(setWebhookBody?.drop_pending_updates, false);
});

test("webhook controller refuses to overwrite a different registered destination", async () => {
  let setWebhookCalls = 0;
  const fetcher: typeof fetch = async (input) => {
    if (String(input).endsWith("/getWebhookInfo")) {
      return telegramResponse({ url: "https://another-service.example/webhook", pending_update_count: 0 });
    }
    setWebhookCalls += 1;
    return telegramResponse(true);
  };
  const controller = createTelegramWebhookController({
    botToken: BOT_TOKEN,
    webhookSecret: WEBHOOK_SECRET,
    webhookUrl: WEBHOOK_URL,
    fetcher
  });

  await assert.rejects(controller.register(), TelegramWebhookConflictError);
  assert.equal(setWebhookCalls, 0);
});

test("webhook controller can disconnect its own destination without dropping pending updates or requiring a secret", async () => {
  let currentUrl = WEBHOOK_URL;
  let deleteBody: Record<string, unknown> | undefined;
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith("/getWebhookInfo")) return telegramResponse({ url: currentUrl, pending_update_count: 2 });
    if (url.endsWith("/deleteWebhook")) {
      deleteBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      currentUrl = "";
      return telegramResponse(true);
    }
    throw new Error("Unexpected synthetic Telegram API endpoint");
  };
  const controller = createTelegramWebhookController({
    botToken: BOT_TOKEN,
    webhookUrl: WEBHOOK_URL,
    fetcher
  });

  const status = await controller.unregister();

  assert.equal(status.registered, false);
  assert.equal(status.pendingUpdateCount, 2);
  assert.deepEqual(deleteBody, { drop_pending_updates: false });
});

test("webhook controller refuses to disconnect a different destination", async () => {
  let deleteWebhookCalls = 0;
  const fetcher: typeof fetch = async (input) => {
    if (String(input).endsWith("/getWebhookInfo")) {
      return telegramResponse({ url: "https://another-service.example/webhook", pending_update_count: 0 });
    }
    deleteWebhookCalls += 1;
    return telegramResponse(true);
  };
  const controller = createTelegramWebhookController({
    botToken: BOT_TOKEN,
    webhookUrl: WEBHOOK_URL,
    fetcher
  });

  await assert.rejects(controller.unregister(), TelegramWebhookConflictError);
  assert.equal(deleteWebhookCalls, 0);
});

test("webhook status can inspect Telegram without a secret, but registration requires one", async () => {
  const fetcher: typeof fetch = async () => telegramResponse({ url: "", pending_update_count: 0 });
  const controller = createTelegramWebhookController({
    botToken: BOT_TOKEN,
    webhookUrl: WEBHOOK_URL,
    fetcher
  });

  const status = await controller.status();
  assert.equal(status.botTokenConfigured, true);
  assert.equal(status.urlConfigured, true);
  assert.equal(status.secretConfigured, false);
  assert.equal(status.configured, false);
  await assert.rejects(controller.register());
});

test("getBusinessConnection verifies the saved ID, owner, enabled state and read/reply rights without a webhook URL", async () => {
  let requestedConnectionId: unknown;
  const controller = createTelegramWebhookController({
    botToken: BOT_TOKEN,
    fetcher: async (input, init) => {
      assert.match(String(input), /\/getBusinessConnection$/u);
      requestedConnectionId = (JSON.parse(String(init?.body)) as Record<string, unknown>).business_connection_id;
      return telegramResponse({
        id: "synthetic:business/connection-001",
        user: { id: Number(OWNER_ID) },
        is_enabled: true,
        rights: { can_read_messages: true, can_reply: false }
      });
    }
  });

  const result = await controller.businessConnection("synthetic:business/connection-001", OWNER_ID);

  assert.equal(requestedConnectionId, "synthetic:business/connection-001");
  assert.deepEqual(result, {
    connectionMatches: true,
    remoteOwnerMatchesSession: true,
    enabled: true,
    canReadMessages: true,
    canReply: false
  });

  const otherOwnerController = createTelegramWebhookController({
    botToken: BOT_TOKEN,
    fetcher: async () => telegramResponse({
      id: "synthetic:business/connection-004",
      user: { id: Number(OWNER_ID) + 1 },
      is_enabled: false,
      rights: { can_read_messages: false, can_reply: true }
    })
  });
  assert.deepEqual(
    await otherOwnerController.businessConnection("synthetic:business/connection-004", OWNER_ID),
    {
      connectionMatches: true,
      remoteOwnerMatchesSession: false,
      enabled: false,
      canReadMessages: false,
      canReply: true
    }
  );

  const mismatchedIdController = createTelegramWebhookController({
    botToken: BOT_TOKEN,
    fetcher: async () => telegramResponse({
      id: "synthetic:business/another-id",
      user: { id: Number(OWNER_ID) },
      is_enabled: true,
      rights: { can_read_messages: true, can_reply: false }
    })
  });
  await assert.rejects(mismatchedIdController.businessConnection("synthetic:business/requested-id", OWNER_ID));
});

test("getBusinessConnection treats omitted optional BusinessBotRights fields as disabled", async () => {
  const readOnlyController = createTelegramWebhookController({
    botToken: BOT_TOKEN,
    fetcher: async () => telegramResponse({
      id: "synthetic:business/read-only-connection",
      user: { id: Number(OWNER_ID) },
      is_enabled: true,
      rights: { can_read_messages: true }
    })
  });

  assert.deepEqual(
    await readOnlyController.businessConnection("synthetic:business/read-only-connection", OWNER_ID),
    {
      connectionMatches: true,
      remoteOwnerMatchesSession: true,
      enabled: true,
      canReadMessages: true,
      canReply: false
    }
  );

  const omittedRightsController = createTelegramWebhookController({
    botToken: BOT_TOKEN,
    fetcher: async () => telegramResponse({
      id: "synthetic:business-no-rights-connection",
      user: { id: Number(OWNER_ID) },
      is_enabled: true
    })
  });

  assert.deepEqual(
    await omittedRightsController.businessConnection("synthetic:business-no-rights-connection", OWNER_ID),
    {
      connectionMatches: true,
      remoteOwnerMatchesSession: true,
      enabled: true,
      canReadMessages: false,
      canReply: false
    }
  );

  const malformedRightsController = createTelegramWebhookController({
    botToken: BOT_TOKEN,
    fetcher: async () => telegramResponse({
      id: "synthetic:business/malformed-rights-connection",
      user: { id: Number(OWNER_ID) },
      is_enabled: true,
      rights: { can_read_messages: "true" }
    })
  });
  await assert.rejects(
    malformedRightsController.businessConnection("synthetic:business/malformed-rights-connection", OWNER_ID)
  );
});

async function createOwnerServer(fetcher: typeof fetch, initialSecret = WEBHOOK_SECRET) {
  const repository = new MemoryTenantRepository();
  assert.equal(await repository.createWorkspace(WORKSPACE_ID), true);
  assert.equal(await repository.bindOwner(OWNER_ID, WORKSPACE_ID), true);
  assert.equal(await repository.issueSession(
    createHash("sha256").update(SESSION_TOKEN).digest("hex"),
    OWNER_ID,
    WORKSPACE_ID,
    Math.floor(Date.now() / 1_000) + 60_000
  ), true);

  const server = createAppServer({
    webhookSecret: initialSecret,
    botToken: BOT_TOKEN,
    botUsername: "synthetic_luna_bot",
    publicBaseUrl: "https://luna-development.example",
    telegramApiFetch: fetcher,
    repository
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address !== null && typeof address !== "string");
  if (address === null || typeof address === "string") throw new Error("Expected local test server address");
  return {
    origin: `http://127.0.0.1:${address.port}`,
    ownerHeaders: { cookie: `luna_session=${SESSION_TOKEN}` },
    repository,
    close: () => new Promise<void>((resolve, reject) => {
      server.close((error) => error === undefined ? resolve() : reject(error));
    })
  };
}

test("owner Telegram Business diagnostic checks the stored mapping and queries Telegram only for its saved ID", async (t) => {
  await t.test("does not call Telegram when no Business connection is stored", async () => {
    let telegramCalls = 0;
    const app = await createOwnerServer(async () => {
      telegramCalls += 1;
      throw new Error("Unexpected Telegram request");
    });
    try {
      const unauthorized = await fetch(`${app.origin}/api/owner/telegram/business-connection`);
      assert.equal(unauthorized.status, 401);
      assert.equal(telegramCalls, 0);

      const response = await fetch(`${app.origin}/api/owner/telegram/business-connection`, {
        headers: app.ownerHeaders
      });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), {
        mappingPersisted: false,
        storedOwnerMatchesSession: false,
        storedEnabled: false,
        remoteChecked: false,
        connectionMatches: false,
        remoteOwnerMatchesSession: false,
        enabled: false,
        canReadMessages: false,
        canReply: false
      });
      assert.equal(telegramCalls, 0);
    } finally {
      await app.close();
    }
  });

  await t.test("checks the exact stored connection and returns only safe status fields", async () => {
    let requestedConnectionId: unknown;
    const connectionId = "synthetic:business/connection-002";
    const app = await createOwnerServer(async (input, init) => {
      assert.match(String(input), /\/getBusinessConnection$/u);
      requestedConnectionId = (JSON.parse(String(init?.body)) as Record<string, unknown>).business_connection_id;
      return telegramResponse({
        id: connectionId,
        user: { id: Number(OWNER_ID) },
        is_enabled: true,
        rights: { can_read_messages: true, can_reply: false }
      });
    });
    try {
      await app.repository.applyBusinessConnectionUpdate(
        connectionId, OWNER_ID, true, 800_001, Math.floor(Date.now() / 1_000)
      );
      const response = await fetch(`${app.origin}/api/owner/telegram/business-connection`, {
        headers: app.ownerHeaders
      });
      assert.equal(response.status, 200);
      const body = await response.json() as Record<string, unknown>;
      assert.deepEqual(body, {
        mappingPersisted: true,
        storedOwnerMatchesSession: true,
        storedEnabled: true,
        remoteChecked: true,
        connectionMatches: true,
        remoteOwnerMatchesSession: true,
        enabled: true,
        canReadMessages: true,
        canReply: false
      });
      assert.equal(requestedConnectionId, connectionId);
      assert.equal(JSON.stringify(body).includes(connectionId), false);
      assert.equal(JSON.stringify(body).includes(OWNER_ID), false);
    } finally {
      await app.close();
    }
  });

  await t.test("skips Telegram lookup when the stored owner differs from the current LUNA session", async () => {
    let telegramCalls = 0;
    const connectionId = "synthetic:business/connection-005";
    const app = await createOwnerServer(async () => {
      telegramCalls += 1;
      throw new Error("Unexpected Telegram request");
    });
    try {
      await app.repository.applyBusinessConnectionUpdate(
        connectionId, OWNER_ID, true, 800_003, Math.floor(Date.now() / 1_000)
      );
      app.repository.latestBusinessConnectionForWorkspace = async () => ({
        connectionId,
        telegramUserId: "7001002",
        enabled: true
      });

      const response = await fetch(`${app.origin}/api/owner/telegram/business-connection`, {
        headers: app.ownerHeaders
      });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), {
        mappingPersisted: true,
        storedOwnerMatchesSession: false,
        storedEnabled: true,
        remoteChecked: false,
        connectionMatches: false,
        remoteOwnerMatchesSession: false,
        enabled: false,
        canReadMessages: false,
        canReply: false
      });
      assert.equal(telegramCalls, 0);
    } finally {
      await app.close();
    }
  });

  await t.test("sanitizes Telegram errors for a saved Business connection", async () => {
    const app = await createOwnerServer(async () => new Response(JSON.stringify({
      ok: false,
      error_code: 401,
      description: `Unauthorized token ${BOT_TOKEN} synthetic connection detail`
    }), { status: 401, headers: { "content-type": "application/json" } }));
    try {
      await app.repository.applyBusinessConnectionUpdate(
        "synthetic:business/connection-003", OWNER_ID, true, 800_002, Math.floor(Date.now() / 1_000)
      );
      const response = await fetch(`${app.origin}/api/owner/telegram/business-connection`, {
        headers: app.ownerHeaders
      });
      assert.equal(response.status, 502);
      const body = await response.json() as { error: string };
      assert.deepEqual(body, { error: "telegram_credentials_rejected" });
      assert.equal(JSON.stringify(body).includes(BOT_TOKEN), false);
      assert.equal(JSON.stringify(body).includes("synthetic connection detail"), false);
    } finally {
      await app.close();
    }
  });
});

test("owner webhook controls authenticate and enforce same-origin confirmation", async (t) => {
  await t.test("status reveals no token or secret and reports missing secret", async () => {
    const fetcher: typeof fetch = async () => telegramResponse({ url: "", pending_update_count: 0 });
    const app = await createOwnerServer(fetcher, "");
    try {
      const unauthenticated = await fetch(`${app.origin}/api/owner/telegram/webhook`);
      assert.equal(unauthenticated.status, 401);

      const response = await fetch(`${app.origin}/api/owner/telegram/webhook`, { headers: app.ownerHeaders });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), {
        configured: false,
        botTokenConfigured: true,
        secretConfigured: false,
        urlConfigured: true,
        registered: false,
        conflict: false,
        pendingUpdateCount: 0,
        hasDeliveryError: false,
        businessUpdatesEnabled: false
      });

      const badOrigin = await fetch(`${app.origin}/api/owner/telegram/webhook/register`, {
        method: "POST",
        headers: app.ownerHeaders
      });
      assert.equal(badOrigin.status, 403);
    } finally {
      await app.close();
    }
  });

  await t.test("registration requires an owner session and an explicit same-origin POST", async () => {
    let currentUrl = "";
    let currentAllowedUpdates: string[] = [];
    let setWebhookCalls = 0;
    const fetcher: typeof fetch = async (input, init) => {
      if (String(input).endsWith("/getWebhookInfo")) {
        return telegramResponse({ url: currentUrl, pending_update_count: 0, allowed_updates: currentAllowedUpdates });
      }
      if (String(input).endsWith("/setWebhook")) {
        setWebhookCalls += 1;
        const payload = JSON.parse(String(init?.body)) as Record<string, unknown>;
        currentUrl = String(payload.url);
        currentAllowedUpdates = payload.allowed_updates as string[];
        return telegramResponse(true);
      }
      throw new Error("Unexpected synthetic Telegram API endpoint");
    };
    const app = await createOwnerServer(fetcher);
    try {
      const unauthorized = await fetch(`${app.origin}/api/owner/telegram/webhook/register`, {
        method: "POST",
        headers: { origin: "https://luna-development.example" }
      });
      assert.equal(unauthorized.status, 401);
      assert.equal(setWebhookCalls, 0);

      const crossOrigin = await fetch(`${app.origin}/api/owner/telegram/webhook/register`, {
        method: "POST",
        headers: { ...app.ownerHeaders, origin: "https://attacker.example" }
      });
      assert.equal(crossOrigin.status, 403);
      assert.equal(setWebhookCalls, 0);

      const response = await fetch(`${app.origin}/api/owner/telegram/webhook/register`, {
        method: "POST",
        headers: { ...app.ownerHeaders, origin: "https://luna-development.example" }
      });
      assert.equal(response.status, 200);
      assert.equal(setWebhookCalls, 1);
      assert.deepEqual(await response.json(), {
        configured: true,
        botTokenConfigured: true,
        secretConfigured: true,
        urlConfigured: true,
        registered: true,
        conflict: false,
        pendingUpdateCount: 0,
        hasDeliveryError: false,
        businessUpdatesEnabled: true
      });
    } finally {
      await app.close();
    }
  });

  await t.test("server-side registration refuses a destination conflict", async () => {
    let setWebhookCalls = 0;
    const fetcher: typeof fetch = async (input) => {
      if (String(input).endsWith("/getWebhookInfo")) {
        return telegramResponse({ url: "https://existing.example/hook", pending_update_count: 0 });
      }
      setWebhookCalls += 1;
      return telegramResponse(true);
    };
    const app = await createOwnerServer(fetcher);
    try {
      const response = await fetch(`${app.origin}/api/owner/telegram/webhook/register`, {
        method: "POST",
        headers: { ...app.ownerHeaders, origin: "https://luna-development.example" }
      });
      assert.equal(response.status, 409);
      assert.deepEqual(await response.json(), { error: "telegram_webhook_conflict" });
      assert.equal(setWebhookCalls, 0);
    } finally {
      await app.close();
    }
  });

  await t.test("owner can disconnect only the LUNA webhook and preserve pending updates", async () => {
    let currentUrl = WEBHOOK_URL;
    let deleteBody: Record<string, unknown> | undefined;
    const fetcher: typeof fetch = async (input, init) => {
      if (String(input).endsWith("/getWebhookInfo")) {
        return telegramResponse({ url: currentUrl, pending_update_count: 2 });
      }
      if (String(input).endsWith("/deleteWebhook")) {
        deleteBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        currentUrl = "";
        return telegramResponse(true);
      }
      throw new Error("Unexpected synthetic Telegram API endpoint");
    };
    const app = await createOwnerServer(fetcher, "");
    try {
      const unauthorized = await fetch(`${app.origin}/api/owner/telegram/webhook`, {
        method: "DELETE",
        headers: { origin: "https://luna-development.example" }
      });
      assert.equal(unauthorized.status, 401);

      const crossOrigin = await fetch(`${app.origin}/api/owner/telegram/webhook`, {
        method: "DELETE",
        headers: { ...app.ownerHeaders, origin: "https://attacker.example" }
      });
      assert.equal(crossOrigin.status, 403);

      const response = await fetch(`${app.origin}/api/owner/telegram/webhook`, {
        method: "DELETE",
        headers: { ...app.ownerHeaders, origin: "https://luna-development.example" }
      });
      assert.equal(response.status, 200);
      const body = await response.json() as { registered: boolean; pendingUpdateCount: number };
      assert.equal(body.registered, false);
      assert.equal(body.pendingUpdateCount, 2);
      assert.deepEqual(deleteBody, { drop_pending_updates: false });
    } finally {
      await app.close();
    }
  });
});

test("owner webhook status reports safe Telegram failure categories without returning API details", async (t) => {
  const cases: Array<{
    name: string;
    fetcher: typeof fetch;
    expectedCode: string;
  }> = [
    {
      name: "rejected bot credentials",
      fetcher: async () => new Response(JSON.stringify({
        ok: false,
        error_code: 401,
        description: `Unauthorized token ${BOT_TOKEN}`
      }), { status: 401, headers: { "content-type": "application/json" } }),
      expectedCode: "telegram_credentials_rejected"
    },
    {
      name: "Telegram service failure",
      fetcher: async () => new Response(JSON.stringify({
        ok: false,
        error_code: 503,
        description: "Synthetic upstream detail"
      }), { status: 503, headers: { "content-type": "application/json" } }),
      expectedCode: "telegram_api_unavailable"
    },
    {
      name: "gateway failure with non-JSON body",
      fetcher: async () => new Response(`<html>Gateway detail ${BOT_TOKEN}</html>`, {
        status: 502,
        headers: { "content-type": "text/html" }
      }),
      expectedCode: "telegram_api_unavailable"
    },
    {
      name: "network failure",
      fetcher: async () => { throw new Error(`Synthetic transport failure for ${BOT_TOKEN}`); },
      expectedCode: "telegram_api_unreachable"
    },
    {
      name: "invalid Telegram response",
      fetcher: async () => new Response(`Invalid ${BOT_TOKEN}`, { status: 200 }),
      expectedCode: "telegram_api_invalid_response"
    }
  ];

  for (const scenario of cases) {
    await t.test(scenario.name, async () => {
      const app = await createOwnerServer(scenario.fetcher);
      try {
        const response = await fetch(`${app.origin}/api/owner/telegram/webhook`, {
          headers: app.ownerHeaders
        });
        assert.equal(response.status, 502);
        const body = await response.json() as { error: string };
        assert.deepEqual(body, { error: scenario.expectedCode });
        assert.equal(JSON.stringify(body).includes(BOT_TOKEN), false);
        assert.equal(JSON.stringify(body).includes("Synthetic upstream detail"), false);
        assert.equal(JSON.stringify(body).includes("Gateway detail"), false);
      } finally {
        await app.close();
      }
    });
  }
});

test("webhook register and disconnect keep Telegram failure details private", async (t) => {
  const fetcher: typeof fetch = async () => new Response(JSON.stringify({
    ok: false,
    error_code: 401,
    description: `Unauthorized token ${BOT_TOKEN}`
  }), { status: 401, headers: { "content-type": "application/json" } });
  const app = await createOwnerServer(fetcher);
  try {
    for (const action of [
      { name: "register", method: "POST", path: "/api/owner/telegram/webhook/register" },
      { name: "disconnect", method: "DELETE", path: "/api/owner/telegram/webhook" }
    ]) {
      await t.test(action.name, async () => {
        const response = await fetch(`${app.origin}${action.path}`, {
          method: action.method,
          headers: { ...app.ownerHeaders, origin: "https://luna-development.example" }
        });
        assert.equal(response.status, 502);
        const body = await response.json() as { error: string };
        assert.deepEqual(body, { error: "telegram_credentials_rejected" });
        assert.equal(JSON.stringify(body).includes(BOT_TOKEN), false);
      });
    }
  } finally {
    await app.close();
  }
});
