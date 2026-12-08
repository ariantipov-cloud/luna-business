import { createServer, type IncomingMessage, type Server } from "node:http";
import { parseBookingDeepLink } from "./booking-links.ts";
import { validateTelegramInitData } from "./telegram/init-data.ts";
import { isValidWebhookSecret } from "./telegram/webhook.ts";
import { MemoryTenantRepository } from "./memory-repository.ts";
import type { TenantRepository } from "./repository.ts";
import { processTelegramUpdate } from "./updates.ts";

const MAX_BODY_BYTES = 64 * 1024;

export interface AppOptions {
  webhookSecret: string;
  botToken?: string;
  botUsername: string;
  repository?: TenantRepository;
  nowSeconds?: () => number;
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

function sendJson(response: import("node:http").ServerResponse, statusCode: number, body: object): void {
  response.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff"
  });
  response.end(JSON.stringify(body));
}

export function createAppServer(options: AppOptions): Server {
  const repository = options.repository ?? new MemoryTenantRepository();
  const nowSeconds = options.nowSeconds ?? (() => Math.floor(Date.now() / 1000));

  return createServer(async (request, response) => {
    let pathname: string;
    try {
      pathname = new URL(request.url ?? "/", "http://localhost").pathname;
    } catch {
      sendJson(response, 400, { error: "invalid_request" });
      return;
    }

    if (request.method === "GET" && pathname === "/health") {
      sendJson(response, 200, { status: "ok", mode: "synthetic-foundation" });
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
