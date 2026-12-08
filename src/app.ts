import { createServer, type IncomingMessage, type Server } from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { parseBookingDeepLink } from "./booking-links.ts";
import { parseServiceInput, parseServicePatch } from "./catalog.ts";
import { validateTelegramInitData } from "./telegram/init-data.ts";
import { isValidWebhookSecret } from "./telegram/webhook.ts";
import { MemoryTenantRepository } from "./memory-repository.ts";
import type { OwnerSession, TenantRepository } from "./repository.ts";
import { processTelegramUpdate } from "./updates.ts";

const MAX_BODY_BYTES = 64 * 1024;
const SESSION_COOKIE_NAME = "luna_session";
export const OWNER_SESSION_LIFETIME_SECONDS = 7 * 24 * 60 * 60;

class OwnerBindingRace extends Error {}

export interface AppOptions {
  webhookSecret: string;
  botToken?: string;
  botUsername: string;
  repository?: TenantRepository;
  nowSeconds?: () => number;
  secureCookies?: boolean;
  sessionPersistenceAvailable?: boolean;
}

class RequestBodyError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number) {
    super("Invalid request body");
    this.statusCode = statusCode;
  }
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const contentType = request.headers["content-type"];
  if (typeof contentType !== "string" || !contentType.toLowerCase().startsWith("application/json")) {
    throw new RequestBodyError(415);
  }

  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_BODY_BYTES) {
      throw new RequestBodyError(413);
    }
    chunks.push(buffer);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch {
    throw new RequestBodyError(400);
  }
}

function sendJson(
  response: import("node:http").ServerResponse,
  statusCode: number,
  body: object,
  headers: Record<string, string> = {}
): void {
  response.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...headers
  });
  response.end(JSON.stringify(body));
}

function cookieHeader(token: string, maxAgeSeconds: number, secure: boolean): string {
  return `${SESSION_COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}${secure ? "; Secure" : ""}`;
}

function sessionTokenFromRequest(request: IncomingMessage): string | undefined {
  const cookieHeaderValue = request.headers.cookie;
  if (typeof cookieHeaderValue !== "string") return undefined;
  let token: string | undefined;
  for (const part of cookieHeaderValue.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0 || part.slice(0, separator).trim() !== SESSION_COOKIE_NAME) continue;
    if (token !== undefined) return undefined;
    const value = part.slice(separator + 1).trim();
    if (!/^[A-Za-z0-9_-]{43}$/.test(value)) return undefined;
    token = value;
  }
  return token;
}

function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Creates a workspace, binds its verified owner, and stores a session atomically. */
async function createOwnerSession(
  repository: TenantRepository,
  telegramUserId: string,
  tokenHash: string,
  expiresAtSeconds: number
): Promise<void> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await repository.transaction(async (transaction) => {
        let workspaceId = await transaction.workspaceForOwner(telegramUserId);
        if (workspaceId === undefined) {
          let candidate: string | undefined;
          for (let collisionAttempt = 0; collisionAttempt < 3; collisionAttempt += 1) {
            const generatedId = randomBytes(32).toString("base64url");
            if (await transaction.createWorkspace(generatedId)) {
              candidate = generatedId;
              break;
            }
          }
          if (candidate === undefined) throw new Error("Unable to allocate workspace");
          if (!await transaction.bindOwner(telegramUserId, candidate)) throw new OwnerBindingRace();
          workspaceId = candidate;
        }

        if (!await transaction.issueSession(tokenHash, telegramUserId, workspaceId, expiresAtSeconds)) {
          throw new Error("Unable to issue owner session");
        }
      });
      return;
    } catch (error) {
      if (error instanceof OwnerBindingRace && attempt === 0) continue;
      throw error;
    }
  }
  throw new Error("Unable to bind verified owner");
}

export function createAppServer(options: AppOptions): Server {
  const repository = options.repository ?? new MemoryTenantRepository();
  const nowSeconds = options.nowSeconds ?? (() => Math.floor(Date.now() / 1000));
  const secureCookies = options.secureCookies ?? process.env.NODE_ENV === "production";
  const sessionPersistenceAvailable = options.sessionPersistenceAvailable ?? options.repository !== undefined;

  async function ownerSession(request: IncomingMessage): Promise<
    { status: "ok"; session: OwnerSession } | { status: "unauthorized" | "unavailable" }
  > {
    if (!sessionPersistenceAvailable) return { status: "unavailable" };
    const token = sessionTokenFromRequest(request);
    if (token === undefined) return { status: "unauthorized" };
    try {
      const session = await repository.sessionForTokenHash(hashSessionToken(token), nowSeconds());
      return session === undefined ? { status: "unauthorized" } : { status: "ok", session };
    } catch {
      return { status: "unavailable" };
    }
  }

  return createServer(async (request, response) => {
    let pathname: string;
    let requestUrl: URL;
    try {
      requestUrl = new URL(request.url ?? "/", "http://localhost");
      pathname = requestUrl.pathname;
    } catch {
      sendJson(response, 400, { error: "invalid_request" });
      return;
    }

    if (request.method === "GET" && pathname === "/health") {
      sendJson(response, 200, { status: "ok", mode: "synthetic-foundation" });
      return;
    }

    if (request.method === "GET" && pathname === "/api/mini-app/session") {
      if (!sessionPersistenceAvailable) {
        sendJson(response, 503, { error: "session_unavailable" });
        return;
      }
      const token = sessionTokenFromRequest(request);
      if (token === undefined) {
        sendJson(response, 401, { error: "unauthorized" });
        return;
      }
      try {
        const session = await repository.sessionForTokenHash(hashSessionToken(token), nowSeconds());
        sendJson(response, session === undefined ? 401 : 200,
          session === undefined ? { error: "unauthorized" } : { authenticated: true });
      } catch {
        sendJson(response, 503, { error: "session_unavailable" });
      }
      return;
    }

    const publicServicesMatch = request.method === "GET"
      ? /^\/api\/public\/workspaces\/(ws-[a-f0-9]{32})\/services$/.exec(pathname)
      : null;
    if (publicServicesMatch !== null) {
      try {
        const services = await repository.publicServicesForSlug(publicServicesMatch[1] ?? "");
        if (services === undefined) {
          sendJson(response, 404, { error: "workspace_not_found" });
          return;
        }
        sendJson(response, 200, { services });
      } catch {
        sendJson(response, 503, { error: "catalog_unavailable" });
      }
      return;
    }

    if (request.method === "GET" && pathname === "/api/owner/services") {
      if (["workspaceId", "workspace_id", "tenantId", "tenant_id"]
        .some((key) => requestUrl.searchParams.has(key))) {
        sendJson(response, 400, { error: "invalid_request" });
        return;
      }
      const access = await ownerSession(request);
      if (access.status !== "ok") {
        sendJson(response, access.status === "unauthorized" ? 401 : 503,
          { error: access.status === "unauthorized" ? "unauthorized" : "session_unavailable" });
        return;
      }
      try {
        const [publicSlug, services] = await Promise.all([
          repository.publicSlugForWorkspace(access.session.workspaceId),
          repository.listServices(access.session.workspaceId)
        ]);
        if (publicSlug === undefined) {
          sendJson(response, 503, { error: "catalog_unavailable" });
          return;
        }
        sendJson(response, 200, { publicSlug, services });
      } catch {
        sendJson(response, 503, { error: "catalog_unavailable" });
      }
      return;
    }

    if (request.method === "POST" && pathname === "/api/owner/services") {
      const access = await ownerSession(request);
      if (access.status !== "ok") {
        request.resume();
        sendJson(response, access.status === "unauthorized" ? 401 : 503,
          { error: access.status === "unauthorized" ? "unauthorized" : "session_unavailable" });
        return;
      }
      try {
        const input = parseServiceInput(await readJson(request));
        if (input === undefined) {
          sendJson(response, 400, { error: "invalid_service" });
          return;
        }
        const service = await repository.createService(access.session.workspaceId, input);
        if (service === undefined) {
          sendJson(response, 503, { error: "catalog_unavailable" });
          return;
        }
        sendJson(response, 201, { service });
      } catch (error) {
        const statusCode = error instanceof RequestBodyError ? error.statusCode : 503;
        sendJson(response, statusCode, {
          error: statusCode === 413 ? "payload_too_large"
            : statusCode === 503 ? "catalog_unavailable" : "invalid_request"
        });
      }
      return;
    }

    const ownerServiceMatch = request.method === "PATCH"
      ? /^\/api\/owner\/services\/([^/]+)$/.exec(pathname)
      : null;
    if (ownerServiceMatch !== null) {
      const serviceId = ownerServiceMatch[1] ?? "";
      if (!/^[1-9][0-9]{0,18}$/.test(serviceId)) {
        request.resume();
        sendJson(response, 400, { error: "invalid_service_id" });
        return;
      }
      const access = await ownerSession(request);
      if (access.status !== "ok") {
        request.resume();
        sendJson(response, access.status === "unauthorized" ? 401 : 503,
          { error: access.status === "unauthorized" ? "unauthorized" : "session_unavailable" });
        return;
      }
      try {
        const patch = parseServicePatch(await readJson(request));
        if (patch === undefined) {
          sendJson(response, 400, { error: "invalid_service" });
          return;
        }
        const service = await repository.updateService(access.session.workspaceId, serviceId, patch);
        if (service === undefined) {
          sendJson(response, 404, { error: "service_not_found" });
          return;
        }
        sendJson(response, 200, { service });
      } catch (error) {
        const statusCode = error instanceof RequestBodyError ? error.statusCode : 503;
        sendJson(response, statusCode, {
          error: statusCode === 413 ? "payload_too_large"
            : statusCode === 503 ? "catalog_unavailable" : "invalid_request"
        });
      }
      return;
    }

    if (request.method === "POST" && pathname === "/api/mini-app/logout") {
      const token = sessionTokenFromRequest(request);
      if (token !== undefined && !sessionPersistenceAvailable) {
        sendJson(response, 503, { error: "session_unavailable" }, {
          "set-cookie": cookieHeader("", 0, secureCookies)
        });
        return;
      }
      if (token !== undefined && sessionPersistenceAvailable) {
        try {
          await repository.revokeSession(hashSessionToken(token), nowSeconds());
        } catch {
          sendJson(response, 503, { error: "session_unavailable" });
          return;
        }
      }
      sendJson(response, 200, { ok: true }, {
        "set-cookie": cookieHeader("", 0, secureCookies)
      });
      return;
    }

    if (request.method !== "POST") {
      sendJson(response, 404, { error: "not_found" });
      return;
    }

    if (pathname === "/telegram/webhook") {
      if (options.webhookSecret.length === 0) {
        request.resume();
        sendJson(response, 503, { error: "webhook_not_configured" });
        return;
      }
      if (!isValidWebhookSecret(request.headers["x-telegram-bot-api-secret-token"], options.webhookSecret)) {
        request.resume();
        sendJson(response, 401, { error: "unauthorized" });
        return;
      }

      try {
        const update = await readJson(request);
        const outcome = await processTelegramUpdate(update, repository);
        if (outcome.status === "invalid") {
          sendJson(response, 400, { error: "invalid_update" });
          return;
        }
        sendJson(response, 200, { ok: true });
      } catch (error) {
        const statusCode = error instanceof RequestBodyError ? error.statusCode : 500;
        const errorCode = statusCode === 413 ? "payload_too_large"
          : statusCode === 500 ? "storage_unavailable"
            : "invalid_request";
        sendJson(response, statusCode, { error: errorCode });
      }
      return;
    }

    if (pathname === "/api/mini-app/login") {
      if (options.botToken === undefined || options.botToken.length === 0 || !sessionPersistenceAvailable) {
        request.resume();
        sendJson(response, 503, { error: "mini_app_auth_not_configured" });
        return;
      }
      try {
        const body = await readJson(request);
        const initData = typeof body === "object" && body !== null && "initData" in body
          ? body.initData
          : undefined;
        const result = validateTelegramInitData(initData, options.botToken, { nowSeconds: nowSeconds() });
        if (!result.valid) {
          sendJson(response, 401, { error: "invalid_init_data" });
          return;
        }

        const token = randomBytes(32).toString("base64url");
        const expiresAtSeconds = nowSeconds() + OWNER_SESSION_LIFETIME_SECONDS;
        await createOwnerSession(repository, result.telegramUserId, hashSessionToken(token), expiresAtSeconds);
        sendJson(response, 200, { ok: true }, {
          "set-cookie": cookieHeader(token, OWNER_SESSION_LIFETIME_SECONDS, secureCookies)
        });
      } catch (error) {
        const statusCode = error instanceof RequestBodyError ? error.statusCode : 503;
        sendJson(response, statusCode, {
          error: statusCode === 413 ? "payload_too_large"
            : statusCode === 503 ? "session_unavailable" : "invalid_request"
        });
      }
      return;
    }

    if (pathname === "/api/mini-app/validate") {
      if (options.botToken === undefined || options.botToken.length === 0) {
        request.resume();
        sendJson(response, 503, { error: "mini_app_auth_not_configured" });
        return;
      }
      try {
        const body = await readJson(request);
        const initData = typeof body === "object" && body !== null && "initData" in body
          ? body.initData
          : undefined;
        const result = validateTelegramInitData(initData, options.botToken, { nowSeconds: nowSeconds() });
        sendJson(response, result.valid ? 200 : 401, result.valid ? { ok: true } : { error: "invalid_init_data" });
      } catch (error) {
        const statusCode = error instanceof RequestBodyError ? error.statusCode : 400;
        sendJson(response, statusCode, { error: statusCode === 413 ? "payload_too_large" : "invalid_request" });
      }
      return;
    }

    if (pathname === "/api/booking/parse") {
      try {
        const body = await readJson(request);
        const input = typeof body === "object" && body !== null && "url" in body ? body.url : undefined;
        const parsed = parseBookingDeepLink(input, options.botUsername);
        if (parsed === null) {
          sendJson(response, 400, { error: "invalid_booking_link" });
          return;
        }
        sendJson(response, 200, { bookingId: parsed.bookingId });
      } catch (error) {
        const statusCode = error instanceof RequestBodyError ? error.statusCode : 400;
        sendJson(response, statusCode, { error: statusCode === 413 ? "payload_too_large" : "invalid_request" });
      }
      return;
    }

    sendJson(response, 404, { error: "not_found" });
  });
}
