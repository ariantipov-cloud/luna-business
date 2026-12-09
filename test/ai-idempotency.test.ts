import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import {
  createAiIdempotencyManager,
  fetchAiRequestWithIdempotency,
  isAiRequestPath
} from "../public/ai-idempotency.js";

test("the AI retry allowlist matches every owner-facing AI endpoint", () => {
  for (const pathname of [
    "/api/owner/assistant/query",
    "/api/owner/assistant/message-draft",
    "/api/owner/assistant/availability",
    "/api/owner/assistant/ledger-entry",
    "/api/owner/marketing/ideas",
    "/api/owner/marketing/generate"
  ]) {
    assert.equal(isAiRequestPath(pathname), true, pathname);
  }
  assert.equal(isAiRequestPath("/api/owner/assistant/availability/confirm"), false);
  assert.equal(isAiRequestPath("/api/owner/assistant/ledger-entry/confirm"), false);
  assert.equal(isAiRequestPath("/api/owner/assistant"), false);
});

test("AI idempotency survives page reload using only a body hash and opaque request ID", async () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); }
  };
  const body = JSON.stringify({ prompt: "Synthetic owner request with private-looking content" });
  const path = "/api/owner/assistant/query";
  const expectedHash = createHash("sha256").update(`${path}\u0000${body}`).digest("hex");
  const issuedIds = [
    "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    "dddddddd-dddd-4ddd-8ddd-dddddddddddd"
  ];
  const firstPage = createAiIdempotencyManager({ storage, createRequestId: () => issuedIds.shift() ?? "" });

  const originalKey = await firstPage.requestKey(path, body);
  assert.equal(values.get(`luna.ai-request.${expectedHash}`), originalKey);
  assert.doesNotMatch([...values.entries()].flat().join("\n"), /Synthetic owner request|private-looking content/);
  assert.deepEqual([...values.keys()], [`luna.ai-request.${expectedHash}`]);

  const refreshedPage = createAiIdempotencyManager({ storage, createRequestId: () => issuedIds.shift() ?? "" });
  assert.equal(await refreshedPage.requestKey(path, body), originalKey);
  assert.notEqual(await refreshedPage.requestKey(path, `${body} `), originalKey);

  await refreshedPage.complete(path, body);
  assert.equal(values.has(`luna.ai-request.${expectedHash}`), false);
  const nextAttempt = createAiIdempotencyManager({ storage, createRequestId: () => issuedIds.shift() ?? "" });
  assert.equal(await nextAttempt.requestKey(path, body), "dddddddd-dddd-4ddd-8ddd-dddddddddddd");
});

test("AI idempotency falls back to page memory when session storage is unavailable", async () => {
  const unavailableStorage = {
    getItem: () => { throw new Error("storage unavailable"); },
    setItem: () => { throw new Error("storage unavailable"); },
    removeItem: () => { throw new Error("storage unavailable"); }
  };
  const manager = createAiIdempotencyManager({
    storage: unavailableStorage,
    createRequestId: () => "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
  });
  const key = await manager.requestKey("/api/owner/marketing/generate", "synthetic body");
  assert.equal(await manager.requestKey("/api/owner/marketing/generate", "synthetic body"), key);
  await manager.complete("/api/owner/marketing/generate", "synthetic body");
});

test("HTTP responses end one attempt while network failures retain its retry key", async () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); }
  };
  const issuedIds = [
    "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
    "ffffffff-ffff-4fff-8fff-ffffffffffff",
    "11111111-1111-4111-8111-111111111111"
  ];
  const manager = createAiIdempotencyManager({ storage, createRequestId: () => issuedIds.shift() ?? "" });
  const pathname = "/api/owner/marketing/generate";
  const body = JSON.stringify({ prompt: "Synthetic retry case" });
  const observedKeys: string[] = [];
  const deniedResponse = async (_input: RequestInfo | URL, init?: RequestInit) => {
    observedKeys.push(new Headers(init?.headers).get("idempotency-key") ?? "");
    return new Response("{}", { status: 503 });
  };
  const request = {
    manager,
    fetcher: deniedResponse,
    input: pathname,
    init: { method: "POST", headers: new Headers() },
    pathname,
    body
  };

  assert.equal((await fetchAiRequestWithIdempotency(request)).status, 503);
  assert.equal(values.size, 0);
  assert.equal((await fetchAiRequestWithIdempotency(request)).status, 503);
  assert.notEqual(observedKeys[0], observedKeys[1], "an explicit retry after an HTTP result is a new attempt");

  const networkValues = new Map<string, string>();
  const networkManager = createAiIdempotencyManager({
    storage: {
      getItem: (key) => networkValues.get(key) ?? null,
      setItem: (key, value) => { networkValues.set(key, value); },
      removeItem: (key) => { networkValues.delete(key); }
    },
    createRequestId: () => "22222222-2222-4222-8222-222222222222"
  });
  let networkAttempt = 0;
  const interrupted = { ...request, manager: networkManager, fetcher: async () => {
    networkAttempt += 1;
    if (networkAttempt === 1) throw new Error("synthetic network interruption");
    return new Response("{}", { status: 503 });
  } };
  await assert.rejects(fetchAiRequestWithIdempotency(interrupted), /synthetic network interruption/);
  assert.equal(networkValues.size, 1, "a lost response keeps the original key");
  await fetchAiRequestWithIdempotency(interrupted);
  assert.equal(networkValues.size, 0);
});
