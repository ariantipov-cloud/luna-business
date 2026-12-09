const STORAGE_PREFIX = "luna.ai-request.";
const REQUEST_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const AI_REQUEST_PATHS = new Set([
  "/api/owner/assistant/query",
  "/api/owner/assistant/message-draft",
  "/api/owner/assistant/availability",
  "/api/owner/assistant/ledger-entry",
  "/api/owner/marketing/ideas",
  "/api/owner/marketing/generate"
]);

export function isAiRequestPath(pathname) {
  return AI_REQUEST_PATHS.has(pathname);
}

function browserSessionStorage() {
  try {
    return globalThis.sessionStorage;
  } catch {
    return undefined;
  }
}

export function createAiIdempotencyManager({
  storage = browserSessionStorage(),
  createRequestId = () => globalThis.crypto.randomUUID()
} = {}) {
  const memory = new Map();

  async function fingerprint(pathname, body) {
    const bytes = new TextEncoder().encode(`${pathname}\u0000${body}`);
    const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  return {
    async requestKey(pathname, body) {
      const hash = await fingerprint(pathname, body);
      const storageKey = STORAGE_PREFIX + hash;
      let requestId = memory.get(hash);
      if (requestId === undefined) {
        try {
          const storedRequestId = storage?.getItem(storageKey);
          if (typeof storedRequestId === "string" && REQUEST_ID_PATTERN.test(storedRequestId)) {
            requestId = storedRequestId;
          }
        } catch {
          // Use in-memory de-duplication when session storage is unavailable.
        }
      }
      if (requestId === undefined) {
        requestId = createRequestId();
        try {
          storage?.setItem(storageKey, requestId);
        } catch {
          // Keep the request ID in memory so retries in this page still match.
        }
      }
      memory.set(hash, requestId);
      return requestId;
    },

    async complete(pathname, body) {
      const hash = await fingerprint(pathname, body);
      memory.delete(hash);
      try {
        storage?.removeItem(STORAGE_PREFIX + hash);
      } catch {
        // The stored ID expires with the browser tab if it cannot be removed.
      }
    }
  };
}

export async function fetchAiRequestWithIdempotency({
  manager,
  fetcher,
  input,
  init,
  pathname,
  body
}) {
  if (!isAiRequestPath(pathname)) throw new TypeError("Unsupported AI request path.");
  const headers = new Headers(init.headers || {});
  const generatedKey = !headers.has("idempotency-key");
  if (generatedKey) headers.set("idempotency-key", await manager.requestKey(pathname, body));
  const response = await fetcher(input, { ...init, headers });
  // A received HTTP response ends this attempt. A later owner retry is a new
  // billable operation and must reserve again; a network failure keeps the key.
  if (generatedKey) await manager.complete(pathname, body);
  return response;
}
