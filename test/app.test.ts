import assert from "node:assert/strict";
import test from "node:test";
import { createAppServer } from "../src/app.ts";
import { MemoryTenantRepository } from "../src/memory-repository.ts";
import {
  buildSignedInitData,
  SYNTHETIC_BOT_TOKEN,
  SYNTHETIC_OWNER_ID,
  SYNTHETIC_TENANT_ID,
  SYNTHETIC_WEBHOOK_SECRET,
  syntheticBusinessMessageUpdate,
  syntheticConnectionUpdate
} from "../synthetic-fixtures.ts";

test("serves health and validates webhook, initData, and booking routes locally", async () => {
  const repository = new MemoryTenantRepository();
  await repository.createWorkspace(SYNTHETIC_TENANT_ID);
  await repository.bindOwner(SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID);
  const server = createAppServer({
    webhookSecret: SYNTHETIC_WEBHOOK_SECRET,
    botToken: SYNTHETIC_BOT_TOKEN,
    botUsername: "example_business_bot",
    repository,
    onTelegramBusinessMessageDiagnostic: () => { throw new Error("synthetic diagnostic failure"); },
    nowSeconds: () => 1_800_000_000
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.notEqual(address, null);
  if (address === null || typeof address === "string") {
    throw new Error("Expected a TCP listener");
  }
  const origin = `http://127.0.0.1:${address.port}`;

  try {
    const health = await fetch(`${origin}/health`);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { status: "ok" });

    const unauthorized = await fetch(`${origin}/telegram/webhook`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(syntheticConnectionUpdate)
    });
    assert.equal(unauthorized.status, 401);

    const wrongSecret = await fetch(`${origin}/telegram/webhook`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-telegram-bot-api-secret-token": "wrong-synthetic-secret"
      },
      body: JSON.stringify(syntheticConnectionUpdate)
    });
    assert.equal(wrongSecret.status, 401);

    const connection = await fetch(`${origin}/telegram/webhook`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-telegram-bot-api-secret-token": SYNTHETIC_WEBHOOK_SECRET
      },
      body: JSON.stringify(syntheticConnectionUpdate)
    });
    assert.equal(connection.status, 200);
    assert.deepEqual(await connection.json(), { ok: true });

    const message = await fetch(`${origin}/telegram/webhook`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-telegram-bot-api-secret-token": SYNTHETIC_WEBHOOK_SECRET
      },
      body: JSON.stringify(syntheticBusinessMessageUpdate)
    });
    assert.equal(message.status, 200);
    const messageResponse = await message.text();
    assert.equal(messageResponse.includes("SYNTHETIC FIXTURE ONLY"), false);
    assert.equal(messageResponse.includes(SYNTHETIC_TENANT_ID), false);

    const initData = buildSignedInitData(SYNTHETIC_BOT_TOKEN, 1_800_000_000);
    const validAuth = await fetch(`${origin}/api/mini-app/validate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ initData })
    });
    assert.equal(validAuth.status, 200);
    assert.deepEqual(await validAuth.json(), { ok: true });

    const invalidAuth = await fetch(`${origin}/api/mini-app/validate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ initData: `${initData}&auth_date=1` })
    });
    assert.equal(invalidAuth.status, 401);

    const booking = await fetch(`${origin}/api/booking/parse`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: "https://t.me/example_business_bot?startapp=booking_demo-123" })
    });
    assert.equal(booking.status, 200);
    assert.deepEqual(await booking.json(), { bookingId: "demo-123" });
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("returns safe configuration errors when security values are missing", async () => {
  const server = createAppServer({ webhookSecret: "", botUsername: "example_business_bot" });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.notEqual(address, null);
  if (address === null || typeof address === "string") {
    throw new Error("Expected a TCP listener");
  }

  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/telegram/webhook`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(syntheticConnectionUpdate)
    });
    assert.equal(response.status, 503);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
