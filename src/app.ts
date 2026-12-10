import { createServer, type IncomingMessage, type Server } from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { parseBookingDeepLink } from "./booking-links.ts";
import { parseClientInput, parseClientListOffset } from "./clients.ts";
import { parseClientNoteInput } from "./client-notes.ts";
import {
  parseAppointmentStartInput,
  parseAvailabilityWindowInput,
  validAppointmentId,
  validAvailabilityWindowId
} from "./appointments.ts";
import {
  BOOKING_CONSENT_NOTICE,
  BOOKING_FOLLOW_UP_CONSENT_NOTICE,
  hashRevocationToken,
  newBookingRequestId,
  newRevocationToken,
  parseBookingRequestInput,
  validBookingRequestId
} from "./booking-requests.ts";
import { parseServiceInput, parseServicePatch } from "./catalog.ts";
import {
  createOwnerAvailabilityProviderInput,
  createMockOwnerAssistantAnswer,
  createOwnerCustomerMessageProviderInput,
  createOwnerAssistantProviderInput,
  createBusinessChatAiProviderInput,
  createOwnerLedgerEntryProviderInput,
  hashOwnerAvailabilityProviderInput,
  hashOwnerAvailabilityWindow,
  hashOwnerAssistantProviderInput,
  hashOwnerCustomerMessageProviderInput,
  hashOwnerLedgerEntry,
  hashOwnerLedgerEntryProviderInput,
  parseMockOwnerAvailabilityWindow,
  parseMockOwnerLedgerEntry,
  parseOwnerAvailabilityCommandRequest,
  parseOwnerAvailabilityConfirmation,
  parseOwnerAvailabilityWindowDraft,
  parseOwnerLedgerEntryCommandRequest,
  parseOwnerLedgerEntryConfirmation,
  parseOwnerLedgerEntryDraft,
  parseOwnerAssistantRequest,
  parseOwnerCustomerMessageRequest
} from "./assistant.ts";
import { selectOwnerAssistantContext } from "./owner-context.ts";
import {
  parseLedgerEntryInput,
  parseLedgerEntryListQuery,
  parseLedgerEntryPatch,
  parseLedgerSummaryPeriod,
  validLedgerEntryId
} from "./ledger.ts";
import {
  MarketingCampaignGenerator,
  type MarketingAiCallContext,
  MarketingProviderError,
  calculateDiscountedPriceMinor,
  parseMarketingBrandProfile,
  parseMarketingCampaignFeedbackInput,
  parseMarketingCampaignInput,
  parseMarketingGenerationRequest,
  parseMarketingStrategyRequest
} from "./marketing.ts";
import {
  businessChatAiConsentNotice,
  businessChatAiIdempotencyKey,
  type BusinessChatAiProvider
} from "./business-chat.ts";
import { calculateOpenMarketingWindows, type MarketingOpenWindowFact } from "./marketing-availability.ts";
import { validateTelegramInitData } from "./telegram/init-data.ts";
import { isValidWebhookSecret } from "./telegram/webhook.ts";
import {
  createTelegramWebhookController,
  TelegramWebhookConfigurationError,
  TelegramWebhookConflictError,
  TelegramWebhookApiError
} from "./telegram/webhook-control.ts";
import { MemoryTenantRepository } from "./memory-repository.ts";
import type { OwnerSession, TenantRepository } from "./repository.ts";
import {
  processTelegramUpdate,
  type TelegramBusinessConnectionDiagnostic,
  type TelegramBusinessMessageDiagnostic
} from "./updates.ts";
import { buildOwnerAttentionSummary } from "./owner-attention.ts";

const MAX_BODY_BYTES = 64 * 1024;
const SESSION_COOKIE_NAME = "luna_session";
export const OWNER_SESSION_LIFETIME_SECONDS = 7 * 24 * 60 * 60;
const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self' https://telegram.org",
  "style-src 'self'",
  "connect-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "base-uri 'none'",
  "form-action 'self'",
  "object-src 'none'",
  "frame-ancestors https://web.telegram.org https://webk.telegram.org"
].join("; ");
const SECURITY_HEADERS = {
  "content-security-policy": CONTENT_SECURITY_POLICY,
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer"
};
const STATIC_ASSETS = new Map<string, { file: URL; contentType: string }>([
  ["/", { file: new URL("../public/owner-dashboard.html", import.meta.url), contentType: "text/html; charset=utf-8" }],
  ["/owner", { file: new URL("../public/owner-dashboard.html", import.meta.url), contentType: "text/html; charset=utf-8" }],
  ["/booking", { file: new URL("../public/booking.html", import.meta.url), contentType: "text/html; charset=utf-8" }],
  ["/booking/revoke", { file: new URL("../public/booking-revoke.html", import.meta.url), contentType: "text/html; charset=utf-8" }],
  ["/booking/follow-up-opt-out", { file: new URL("../public/booking-follow-up-opt-out.html", import.meta.url), contentType: "text/html; charset=utf-8" }],
  ["/booking.css", { file: new URL("../public/booking.css", import.meta.url), contentType: "text/css; charset=utf-8" }],
  ["/booking.js", { file: new URL("../public/booking.js", import.meta.url), contentType: "text/javascript; charset=utf-8" }],
  ["/booking-revoke.js", { file: new URL("../public/booking-revoke.js", import.meta.url), contentType: "text/javascript; charset=utf-8" }],
  ["/booking-follow-up-opt-out.js", { file: new URL("../public/booking-follow-up-opt-out.js", import.meta.url), contentType: "text/javascript; charset=utf-8" }],
  ["/owner-dashboard.css", { file: new URL("../public/owner-dashboard.css", import.meta.url), contentType: "text/css; charset=utf-8" }],
  ["/owner-dashboard.js", { file: new URL("../public/owner-dashboard.js", import.meta.url), contentType: "text/javascript; charset=utf-8" }],
  ["/telegram-status.js", { file: new URL("../public/telegram-status.js", import.meta.url), contentType: "text/javascript; charset=utf-8" }],
  ["/ai-provider-selection.js", { file: new URL("../public/ai-provider-selection.js", import.meta.url), contentType: "text/javascript; charset=utf-8" }],
  ["/ai-provider-review.js", { file: new URL("../public/ai-provider-review.js", import.meta.url), contentType: "text/javascript; charset=utf-8" }],
  ["/ai-usage-summary.js", { file: new URL("../public/ai-usage-summary.js", import.meta.url), contentType: "text/javascript; charset=utf-8" }],
  ["/ai-idempotency.js", { file: new URL("../public/ai-idempotency.js", import.meta.url), contentType: "text/javascript; charset=utf-8" }],
  ["/api-errors.js", { file: new URL("../public/api-errors.js", import.meta.url), contentType: "text/javascript; charset=utf-8" }],
  ["/assistant-dashboard.js", { file: new URL("../public/assistant-dashboard.js", import.meta.url), contentType: "text/javascript; charset=utf-8" }],
  ["/marketing-visuals.js", { file: new URL("../public/marketing-visuals.js", import.meta.url), contentType: "text/javascript; charset=utf-8" }],
  ["/marketing-sharing.js", { file: new URL("../public/marketing-sharing.js", import.meta.url), contentType: "text/javascript; charset=utf-8" }],
  ["/ledger-dashboard.js", { file: new URL("../public/ledger-dashboard.js", import.meta.url), contentType: "text/javascript; charset=utf-8" }]
]);

class OwnerBindingRace extends Error {}

export interface AppOptions {
  webhookSecret: string;
  botToken?: string;
  botUsername: string;
  publicBaseUrl?: string;
  telegramApiFetch?: typeof fetch;
  repository?: TenantRepository;
  marketingGenerator?: MarketingCampaignGenerator;
  onTelegramBusinessConnectionDiagnostic?: (diagnostic: TelegramBusinessConnectionDiagnostic) => void;
  onTelegramBusinessMessageDiagnostic?: (diagnostic: TelegramBusinessMessageDiagnostic) => void;
  businessChatAiLiveRequestsEnabled?: boolean;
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

function aiCallContext(
  request: IncomingMessage,
  workspaceId: string,
  feature: MarketingAiCallContext["feature"],
  approvedUsageQuoteHash?: string
): MarketingAiCallContext | undefined {
  const idempotencyKey = request.headers["idempotency-key"];
  if (typeof idempotencyKey !== "string") return undefined;
  return {
    workspaceId,
    idempotencyKey,
    feature,
    ...(approvedUsageQuoteHash === undefined ? {} : { approvedUsageQuoteHash })
  };
}

function marketingProviderFailure(error: MarketingProviderError): { statusCode: number; errorCode: string } {
  switch (error.code) {
    case "live_disabled": return { statusCode: 409, errorCode: "live_generation_disabled" };
    case "provider_not_configured": return { statusCode: 503, errorCode: "ai_provider_not_configured" };
    case "cost_guard_not_configured": return { statusCode: 503, errorCode: "ai_spend_limits_not_configured" };
    case "budget_exceeded": return { statusCode: 429, errorCode: "ai_budget_limit_reached" };
    case "input_too_large": return { statusCode: 413, errorCode: "ai_request_too_large" };
    case "duplicate_request": return { statusCode: 409, errorCode: "ai_request_already_processed" };
    case "idempotency_key_required": return { statusCode: 400, errorCode: "ai_request_id_required" };
    case "usage_unavailable": return { statusCode: 503, errorCode: "ai_usage_accounting_unavailable" };
    case "provider_failed": return { statusCode: 502, errorCode: "ai_provider_failed" };
    case "unsupported_numeric_claim": return { statusCode: 502, errorCode: "ai_campaign_numeric_claim_rejected" };
    case "cost_estimate_changed": return { statusCode: 409, errorCode: "ai_cost_estimate_changed" };
    case "consent_revoked": return { statusCode: 409, errorCode: "ai_consent_revoked" };
    case "consent_unavailable": return { statusCode: 503, errorCode: "ai_consent_unavailable" };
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
    ...SECURITY_HEADERS,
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

function hasTenantSelectorQuery(requestUrl: URL): boolean {
  const tenantSelectors = new Set(["workspaceid", "workspace_id", "tenantid", "tenant_id"]);
  return [...requestUrl.searchParams.keys()].some((key) => tenantSelectors.has(key.toLowerCase()));
}

function hasRequestBody(request: IncomingMessage): boolean {
  const contentLength = request.headers["content-length"];
  const transferEncoding = request.headers["transfer-encoding"];
  return (contentLength !== undefined && contentLength !== "0") || transferEncoding !== undefined;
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
  const marketingGenerator = options.marketingGenerator ?? new MarketingCampaignGenerator({ liveRequestsEnabled: false });
  let webhookUrl: string | undefined;
  try {
    if (options.publicBaseUrl !== undefined) {
      webhookUrl = new URL("/telegram/webhook", options.publicBaseUrl).toString();
    }
  } catch {
    webhookUrl = undefined;
  }
  const telegramWebhook = createTelegramWebhookController({
    ...(options.botToken === undefined ? {} : { botToken: options.botToken }),
    webhookSecret: options.webhookSecret,
    ...(webhookUrl === undefined ? {} : { webhookUrl }),
    ...(options.telegramApiFetch === undefined ? {} : { fetcher: options.telegramApiFetch })
  });
  const businessChatAiStatus = () => {
    const providerStatus = marketingGenerator.status();
    const enabled = options.businessChatAiLiveRequestsEnabled === true &&
      options.repository !== undefined && providerStatus.liveRequestsEnabled && providerStatus.costGuardConfigured;
    return {
      enabled,
      costGuardConfigured: providerStatus.costGuardConfigured,
      telegramWebhookSecretConfigured: options.webhookSecret.length > 0,
      providers: {
        openai: {
          configured: providerStatus.providers.openai.configured,
          costGuardConfigured: providerStatus.providers.openai.costGuardConfigured,
          enabled: enabled && providerStatus.providers.openai.configured
        },
        xai: {
          configured: providerStatus.providers.xai.configured,
          costGuardConfigured: providerStatus.providers.xai.costGuardConfigured,
          enabled: enabled && providerStatus.providers.xai.configured
        }
      }
    };
  };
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

  function isSameOriginOwnerRequest(request: IncomingMessage): boolean {
    const originHeader = request.headers.origin;
    if (typeof originHeader !== "string") return false;
    try {
      const origin = new URL(originHeader);
      let expectedOrigin: string;
      if (options.publicBaseUrl !== undefined) {
        expectedOrigin = new URL(options.publicBaseUrl).origin;
      } else {
        const host = request.headers.host;
        if (typeof host !== "string") return false;
        const forwardedProto = request.headers["x-forwarded-proto"];
        const protocol = forwardedProto === "https" ? "https:" : "http:";
        expectedOrigin = new URL(`${protocol}//${host}`).origin;
      }
      return origin.origin === expectedOrigin;
    } catch {
      return false;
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

    const staticAsset = STATIC_ASSETS.get(pathname);
    if ((request.method === "GET" || request.method === "HEAD") && staticAsset !== undefined) {
      try {
        const contents = await readFile(staticAsset.file);
        response.writeHead(200, {
          ...SECURITY_HEADERS,
          "content-type": staticAsset.contentType,
          "cache-control": ["/", "/owner", "/booking", "/booking/revoke", "/booking/follow-up-opt-out"].includes(pathname)
            ? "no-cache" : "public, max-age=300"
        });
        response.end(request.method === "HEAD" ? undefined : contents);
      } catch {
        sendJson(response, 503, { error: "static_asset_unavailable" });
      }
      return;
    }

    if (request.method === "GET" && pathname === "/health") {
      sendJson(response, 200, { status: "ok" });
      return;
    }

    if (request.method === "GET" && pathname === "/api/public/booking-consent") {
      sendJson(response, 200, BOOKING_CONSENT_NOTICE);
      return;
    }

    if (request.method === "GET" && pathname === "/api/public/booking-follow-up-consent") {
      sendJson(response, 200, BOOKING_FOLLOW_UP_CONSENT_NOTICE);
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

    if (request.method === "POST" && pathname === "/api/owner/assistant/query") {
      if (requestUrl.search.length > 0) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request" });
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
        const input = parseOwnerAssistantRequest(await readJson(request));
        if (input === undefined) {
          sendJson(response, 400, { error: "unsupported_owner_assistant_query" });
          return;
        }
        const facts = await selectOwnerAssistantContext(repository, access.session, input.intent, input.period);
        const providerInput = createOwnerAssistantProviderInput(input.language, facts);
        const factsHash = hashOwnerAssistantProviderInput(input.provider, providerInput);

        if (input.provider === "mock") {
          sendJson(response, 200, {
            provider: "mock",
            answer: createMockOwnerAssistantAnswer(facts, input.language),
            facts,
            factsHash
          });
          return;
        }
        if (input.approvedFactsHash === undefined) {
          const usageQuote = marketingGenerator.estimateOwnerAssistantRequest(input.provider, providerInput);
          sendJson(response, 200, { previewOnly: true, provider: input.provider, providerInput, factsHash, usageQuote });
          return;
        }
        if (input.approvedFactsHash !== factsHash) {
          sendJson(response, 409, { error: "owner_assistant_facts_changed" });
          return;
        }
        const answer = await marketingGenerator.answerOwnerAssistant(
          input.provider, providerInput,
          aiCallContext(request, access.session.workspaceId, "owner_assistant", input.approvedUsageQuoteHash)
        );
        sendJson(response, 200, { provider: input.provider, answer, facts, factsHash });
      } catch (error) {
        if (error instanceof MarketingProviderError) {
          const failure = marketingProviderFailure(error);
          sendJson(response, failure.statusCode, { error: failure.errorCode });
          return;
        }
        const statusCode = error instanceof RequestBodyError ? error.statusCode : 503;
        sendJson(response, statusCode, {
          error: statusCode === 413 ? "payload_too_large"
            : statusCode === 503 ? "owner_assistant_unavailable" : "invalid_request"
        });
      }
      return;
    }

    if (request.method === "POST" && pathname === "/api/owner/assistant/message-draft") {
      if (requestUrl.search.length > 0) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request" });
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
        const input = parseOwnerCustomerMessageRequest(await readJson(request));
        if (input === undefined) {
          sendJson(response, 400, { error: "invalid_owner_message_draft_request" });
          return;
        }
        const services = await repository.listServices(access.session.workspaceId);
        const service = services.find((item) => item.serviceId === input.serviceId && item.isActive);
        if (service === undefined) {
          sendJson(response, 404, { error: "active_service_not_found" });
          return;
        }
        const providerInput = createOwnerCustomerMessageProviderInput(input, service);
        const factsHash = hashOwnerCustomerMessageProviderInput(
          access.session.workspaceId,
          input.provider,
          providerInput
        );
        if (input.approvedFactsHash === undefined) {
          const usageQuote = input.provider === "mock" ? undefined
            : marketingGenerator.estimateOwnerCustomerMessageRequest(input.provider, providerInput);
          sendJson(response, 200, {
            previewOnly: true, provider: input.provider, providerInput, factsHash,
            ...(usageQuote === undefined ? {} : { usageQuote })
          });
          return;
        }
        if (input.approvedFactsHash !== factsHash) {
          sendJson(response, 409, { error: "owner_message_draft_facts_changed" });
          return;
        }
        const draft = await marketingGenerator.draftOwnerCustomerMessage(
          input.provider, providerInput,
          aiCallContext(request, access.session.workspaceId, "customer_message_draft", input.approvedUsageQuoteHash)
        );
        sendJson(response, 200, { provider: input.provider, draft, factsHash });
      } catch (error) {
        if (error instanceof MarketingProviderError) {
          const failure = marketingProviderFailure(error);
          sendJson(response, failure.statusCode, { error: failure.errorCode });
          return;
        }
        const statusCode = error instanceof RequestBodyError ? error.statusCode : 503;
        sendJson(response, statusCode, {
          error: statusCode === 413 ? "payload_too_large"
            : statusCode === 503 ? "owner_message_draft_unavailable" : "invalid_request"
        });
      }
      return;
    }

    if (request.method === "POST" && pathname === "/api/owner/assistant/availability") {
      if (requestUrl.search.length > 0) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request" });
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
        const input = parseOwnerAvailabilityCommandRequest(await readJson(request));
        if (input === undefined) {
          sendJson(response, 400, { error: "invalid_owner_availability_command" });
          return;
        }
        if (input.provider === "mock") {
          const draft = parseMockOwnerAvailabilityWindow(input.command);
          const window = draft === undefined ? undefined : parseAvailabilityWindowInput(draft);
          if (draft === undefined || window === undefined) {
            sendJson(response, 400, { error: "mock_requires_explicit_availability_schedule" });
            return;
          }
          sendJson(response, 200, {
            provider: "mock",
            draft,
            approvedWindowHash: hashOwnerAvailabilityWindow(access.session.workspaceId, window)
          });
          return;
        }

        const providerInput = createOwnerAvailabilityProviderInput(input.language, input.command);
        const commandHash = hashOwnerAvailabilityProviderInput(input.provider, providerInput);
        if (input.approvedCommandHash === undefined) {
          const usageQuote = marketingGenerator.estimateOwnerAvailabilityRequest(input.provider, providerInput);
          sendJson(response, 200, { previewOnly: true, provider: input.provider, providerInput, commandHash, usageQuote });
          return;
        }
        if (input.approvedCommandHash !== commandHash) {
          sendJson(response, 409, { error: "owner_availability_command_changed" });
          return;
        }

        const result = parseOwnerAvailabilityWindowDraft(
          await marketingGenerator.proposeOwnerAvailabilityWindow(
            input.provider, providerInput,
            aiCallContext(request, access.session.workspaceId, "owner_availability", input.approvedUsageQuoteHash)
          )
        );
        if (result === undefined) throw new MarketingProviderError("provider_failed");
        if (result.status === "needs_details") {
          sendJson(response, 200, { provider: input.provider, needsDetails: true });
          return;
        }
        const window = parseAvailabilityWindowInput(result.window);
        if (window === undefined) throw new MarketingProviderError("provider_failed");
        sendJson(response, 200, {
          provider: input.provider,
          draft: result.window,
          approvedWindowHash: hashOwnerAvailabilityWindow(access.session.workspaceId, window)
        });
      } catch (error) {
        if (error instanceof MarketingProviderError) {
          const failure = marketingProviderFailure(error);
          sendJson(response, failure.statusCode, { error: failure.errorCode });
          return;
        }
        const statusCode = error instanceof RequestBodyError ? error.statusCode : 503;
        sendJson(response, statusCode, {
          error: statusCode === 413 ? "payload_too_large"
            : statusCode === 503 ? "owner_availability_unavailable" : "invalid_request"
        });
      }
      return;
    }

    if (request.method === "POST" && pathname === "/api/owner/assistant/availability/confirm") {
      if (requestUrl.search.length > 0) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request" });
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
        const input = parseOwnerAvailabilityConfirmation(await readJson(request));
        if (input === undefined) {
          sendJson(response, 400, { error: "invalid_availability_confirmation" });
          return;
        }
        if (input.approvedWindowHash !== hashOwnerAvailabilityWindow(access.session.workspaceId, input.window)) {
          sendJson(response, 409, { error: "owner_availability_window_changed" });
          return;
        }
        const window = await repository.transaction((transaction) =>
          transaction.createAvailabilityWindow(access.session.workspaceId, input.window));
        if (window === undefined) {
          sendJson(response, 503, { error: "availability_unavailable" });
          return;
        }
        sendJson(response, 201, { window });
      } catch (error) {
        const statusCode = error instanceof RequestBodyError ? error.statusCode : 503;
        sendJson(response, statusCode, {
          error: statusCode === 413 ? "payload_too_large"
            : statusCode === 503 ? "availability_unavailable" : "invalid_request"
        });
      }
      return;
    }

    if (request.method === "POST" && pathname === "/api/owner/assistant/ledger-entry") {
      if (requestUrl.search.length > 0) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request" });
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
        const input = parseOwnerLedgerEntryCommandRequest(await readJson(request));
        if (input === undefined) {
          sendJson(response, 400, { error: "invalid_owner_ledger_entry_command" });
          return;
        }
        if (input.provider === "mock") {
          const entry = parseMockOwnerLedgerEntry(input.command);
          if (entry === undefined) {
            sendJson(response, 400, { error: "mock_requires_explicit_ledger_entry" });
            return;
          }
          sendJson(response, 200, {
            provider: "mock",
            entry,
            approvedEntryHash: hashOwnerLedgerEntry(access.session.workspaceId, entry)
          });
          return;
        }

        const providerInput = createOwnerLedgerEntryProviderInput(input.language, input.command);
        const commandHash = hashOwnerLedgerEntryProviderInput(input.provider, providerInput);
        if (input.approvedCommandHash === undefined) {
          const usageQuote = marketingGenerator.estimateOwnerLedgerEntryRequest(input.provider, providerInput);
          sendJson(response, 200, { previewOnly: true, provider: input.provider, providerInput, commandHash, usageQuote });
          return;
        }
        if (input.approvedCommandHash !== commandHash) {
          sendJson(response, 409, { error: "owner_ledger_entry_command_changed" });
          return;
        }
        const result = parseOwnerLedgerEntryDraft(
          await marketingGenerator.proposeOwnerLedgerEntry(
            input.provider, providerInput,
            aiCallContext(request, access.session.workspaceId, "owner_ledger_entry", input.approvedUsageQuoteHash)
          )
        );
        if (result === undefined) throw new MarketingProviderError("provider_failed");
        if (result.status === "needs_details") {
          sendJson(response, 200, { provider: input.provider, needsDetails: true });
          return;
        }
        sendJson(response, 200, {
          provider: input.provider,
          entry: result.entry,
          approvedEntryHash: hashOwnerLedgerEntry(access.session.workspaceId, result.entry)
        });
      } catch (error) {
        if (error instanceof MarketingProviderError) {
          const failure = marketingProviderFailure(error);
          sendJson(response, failure.statusCode, { error: failure.errorCode });
          return;
        }
        const statusCode = error instanceof RequestBodyError ? error.statusCode : 503;
        sendJson(response, statusCode, {
          error: statusCode === 413 ? "payload_too_large"
            : statusCode === 503 ? "owner_ledger_entry_unavailable" : "invalid_request"
        });
      }
      return;
    }

    if (request.method === "POST" && pathname === "/api/owner/assistant/ledger-entry/confirm") {
      if (requestUrl.search.length > 0) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request" });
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
        const input = parseOwnerLedgerEntryConfirmation(await readJson(request));
        if (input === undefined) {
          sendJson(response, 400, { error: "invalid_ledger_entry_confirmation" });
          return;
        }
        if (input.approvedEntryHash !== hashOwnerLedgerEntry(access.session.workspaceId, input.entry)) {
          sendJson(response, 409, { error: "owner_ledger_entry_changed" });
          return;
        }
        const entry = await repository.transaction((transaction) =>
          transaction.createLedgerEntry(access.session.workspaceId, input.entry));
        if (entry === undefined) {
          sendJson(response, 503, { error: "ledger_entry_unavailable" });
          return;
        }
        sendJson(response, 201, { entry });
      } catch (error) {
        const statusCode = error instanceof RequestBodyError ? error.statusCode : 503;
        sendJson(response, statusCode, {
          error: statusCode === 413 ? "payload_too_large"
            : statusCode === 503 ? "ledger_entry_unavailable" : "invalid_request"
        });
      }
      return;
    }

    if (pathname === "/api/owner/marketing/profile" && request.method === "GET") {
      if (hasRequestBody(request) || requestUrl.search.length > 0) {
        request.resume();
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
        const profile = await repository.getMarketingBrandProfile(access.session.workspaceId);
        if (profile === undefined) {
          sendJson(response, 503, { error: "marketing_unavailable" });
          return;
        }
        sendJson(response, 200, { profile });
      } catch {
        sendJson(response, 503, { error: "marketing_unavailable" });
      }
      return;
    }

    if (pathname === "/api/owner/marketing/profile" && request.method === "PUT") {
      if (requestUrl.search.length > 0) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request" });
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
        const input = parseMarketingBrandProfile(await readJson(request));
        if (input === undefined) {
          sendJson(response, 400, { error: "invalid_marketing_profile" });
          return;
        }
        const profile = await repository.saveMarketingBrandProfile(access.session.workspaceId, input);
        if (profile === undefined) {
          sendJson(response, 503, { error: "marketing_unavailable" });
          return;
        }
        sendJson(response, 200, { profile });
      } catch (error) {
        const statusCode = error instanceof RequestBodyError ? error.statusCode : 503;
        sendJson(response, statusCode, {
          error: statusCode === 413 ? "payload_too_large"
            : statusCode === 503 ? "marketing_unavailable" : "invalid_request"
        });
      }
      return;
    }

    if (pathname === "/api/owner/marketing/campaigns" && request.method === "GET") {
      const offsetValues = requestUrl.searchParams.getAll("offset");
      const offsetText = offsetValues[0];
      const offset = offsetText === undefined ? 0 : Number(offsetText);
      const invalidQuery = [...requestUrl.searchParams.keys()].some((key) => key !== "offset") ||
        offsetValues.length > 1 || !Number.isSafeInteger(offset) || offset < 0 || offset > 100_000 ||
        (offsetText !== undefined && !/^(0|[1-9][0-9]{0,5})$/.test(offsetText));
      if (hasRequestBody(request) || invalidQuery) {
        request.resume();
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
        const page = await repository.listMarketingCampaigns(access.session.workspaceId, { limit: 26, offset });
        sendJson(response, 200, { campaigns: page.slice(0, 25), hasMore: page.length > 25, offset });
      } catch {
        sendJson(response, 503, { error: "marketing_unavailable" });
      }
      return;
    }

    if (pathname === "/api/owner/marketing/campaigns" && request.method === "POST") {
      if (requestUrl.search.length > 0) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request" });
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
        const input = parseMarketingCampaignInput(await readJson(request));
        if (input === undefined) {
          sendJson(response, 400, { error: "invalid_marketing_campaign" });
          return;
        }
        const campaign = await repository.createMarketingCampaign(access.session.workspaceId, input);
        if (campaign === undefined) {
          sendJson(response, 503, { error: "marketing_unavailable" });
          return;
        }
        sendJson(response, 201, { campaign });
      } catch (error) {
        const statusCode = error instanceof RequestBodyError ? error.statusCode : 503;
        sendJson(response, statusCode, {
          error: statusCode === 413 ? "payload_too_large"
            : statusCode === 503 ? "marketing_unavailable" : "invalid_request"
        });
      }
      return;
    }

    const campaignFeedbackMatch = request.method === "PATCH"
      ? /^\/api\/owner\/marketing\/campaigns\/([^/]+)\/feedback$/.exec(pathname)
      : null;
    if (campaignFeedbackMatch !== null) {
      if (requestUrl.search.length > 0) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request" });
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
        const input = parseMarketingCampaignFeedbackInput(await readJson(request));
        if (input === undefined) {
          sendJson(response, 400, { error: "invalid_marketing_feedback" });
          return;
        }
        const feedback = await repository.updateMarketingCampaignFeedback(
          access.session.workspaceId, campaignFeedbackMatch[1] ?? "", input
        );
        if (feedback === undefined) {
          sendJson(response, 404, { error: "marketing_campaign_not_found" });
          return;
        }
        sendJson(response, 200, { feedback });
      } catch (error) {
        const statusCode = error instanceof RequestBodyError ? error.statusCode : 503;
        sendJson(response, statusCode, {
          error: statusCode === 413 ? "payload_too_large"
            : statusCode === 503 ? "marketing_unavailable" : "invalid_request"
        });
      }
      return;
    }

    const campaignDeleteMatch = request.method === "DELETE"
      ? /^\/api\/owner\/marketing\/campaigns\/([^/]+)$/.exec(pathname)
      : null;
    if (campaignDeleteMatch !== null) {
      if (hasRequestBody(request) || requestUrl.search.length > 0) {
        request.resume();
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
        const removed = await repository.removeMarketingCampaign(
          access.session.workspaceId, campaignDeleteMatch[1] ?? ""
        );
        if (!removed) {
          sendJson(response, 404, { error: "marketing_campaign_not_found" });
          return;
        }
        sendJson(response, 200, { removed: true });
      } catch {
        sendJson(response, 503, { error: "marketing_unavailable" });
      }
      return;
    }

    if (request.method === "GET" && pathname === "/api/owner/telegram/webhook") {
      if (hasRequestBody(request) || requestUrl.search.length > 0) {
        request.resume();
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
        sendJson(response, 200, await telegramWebhook.status());
      } catch (error) {
        sendJson(response, 502, {
          error: error instanceof TelegramWebhookApiError ? error.code : "telegram_webhook_check_failed"
        });
      }
      return;
    }

    if (request.method === "GET" && pathname === "/api/owner/telegram/business-connection") {
      if (hasRequestBody(request) || requestUrl.search.length > 0) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request" });
        return;
      }
      const access = await ownerSession(request);
      if (access.status !== "ok") {
        sendJson(response, access.status === "unauthorized" ? 401 : 503,
          { error: access.status === "unauthorized" ? "unauthorized" : "session_unavailable" });
        return;
      }
      const latest = await repository.latestBusinessConnectionForWorkspace(access.session.workspaceId);
      if (latest === undefined) {
        sendJson(response, 200, {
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
        return;
      }
      if (latest.telegramUserId !== access.session.telegramUserId) {
        sendJson(response, 200, {
          mappingPersisted: true,
          storedOwnerMatchesSession: false,
          storedEnabled: latest.enabled,
          remoteChecked: false,
          connectionMatches: false,
          remoteOwnerMatchesSession: false,
          enabled: false,
          canReadMessages: false,
          canReply: false
        });
        return;
      }
      try {
        const remote = await telegramWebhook.businessConnection(latest.connectionId, access.session.telegramUserId);
        sendJson(response, 200, {
          mappingPersisted: true,
          storedOwnerMatchesSession: true,
          storedEnabled: latest.enabled,
          remoteChecked: true,
          ...remote
        });
      } catch (error) {
        const code = error instanceof TelegramWebhookApiError
          ? error.code
          : error instanceof TelegramWebhookConfigurationError
            ? "telegram_bot_not_configured"
            : "telegram_business_connection_check_failed";
        sendJson(response, 502, { error: code });
      }
      return;
    }

    if (request.method === "POST" && pathname === "/api/owner/telegram/webhook/register") {
      if (hasRequestBody(request) || requestUrl.search.length > 0) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request" });
        return;
      }
      const access = await ownerSession(request);
      if (access.status !== "ok") {
        sendJson(response, access.status === "unauthorized" ? 401 : 503,
          { error: access.status === "unauthorized" ? "unauthorized" : "session_unavailable" });
        return;
      }
      if (!isSameOriginOwnerRequest(request)) {
        sendJson(response, 403, { error: "same_origin_required" });
        return;
      }
      try {
        sendJson(response, 200, await telegramWebhook.register());
      } catch (error) {
        if (error instanceof TelegramWebhookConflictError) {
          sendJson(response, 409, { error: "telegram_webhook_conflict" });
        } else if (error instanceof TelegramWebhookConfigurationError) {
          sendJson(response, 503, { error: "telegram_webhook_not_configured" });
        } else {
          sendJson(response, 502, {
            error: error instanceof TelegramWebhookApiError ? error.code : "telegram_webhook_registration_failed"
          });
        }
      }
      return;
    }

    if (request.method === "DELETE" && pathname === "/api/owner/telegram/webhook") {
      if (hasRequestBody(request) || requestUrl.search.length > 0) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request" });
        return;
      }
      const access = await ownerSession(request);
      if (access.status !== "ok") {
        sendJson(response, access.status === "unauthorized" ? 401 : 503,
          { error: access.status === "unauthorized" ? "unauthorized" : "session_unavailable" });
        return;
      }
      if (!isSameOriginOwnerRequest(request)) {
        sendJson(response, 403, { error: "same_origin_required" });
        return;
      }
      try {
        sendJson(response, 200, await telegramWebhook.unregister());
      } catch (error) {
        if (error instanceof TelegramWebhookConflictError) {
          sendJson(response, 409, { error: "telegram_webhook_conflict" });
        } else if (error instanceof TelegramWebhookConfigurationError) {
          sendJson(response, 503, { error: "telegram_webhook_not_configured" });
        } else {
          sendJson(response, 502, {
            error: error instanceof TelegramWebhookApiError ? error.code : "telegram_webhook_removal_failed"
          });
        }
      }
      return;
    }

    if (request.method === "GET" && pathname === "/api/owner/business-chat-ai/status") {
      if (hasRequestBody(request) || requestUrl.search.length > 0) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request" });
        return;
      }
      const access = await ownerSession(request);
      if (access.status !== "ok") {
        sendJson(response, access.status === "unauthorized" ? 401 : 503,
          { error: access.status === "unauthorized" ? "unauthorized" : "session_unavailable" });
        return;
      }
      const repository = options.repository;
      sendJson(response, 200, {
        ...businessChatAiStatus(),
        businessConnectionMapped: repository === undefined
          ? false
          : await repository.hasEnabledConnectionForWorkspace(access.session.workspaceId)
      });
      return;
    }

    if (request.method === "GET" && pathname === "/api/owner/business-chat-ai/suggestions") {
      if (hasRequestBody(request) || requestUrl.search.length > 0) {
        request.resume();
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
        const suggestions = await repository.listBusinessChatAiSuggestions(access.session.workspaceId, nowSeconds());
        sendJson(response, 200, {
          suggestions: suggestions.map(({ suggestionId, clientLabel, provider, status, sourceState,
            serviceRequest, agreedPrice, bookingStatus, createdAt, expiresAt }) => ({
            suggestionId, clientLabel, provider, status, sourceState,
            serviceRequest, agreedPrice, bookingStatus, createdAt, expiresAt
          }))
        });
      } catch {
        sendJson(response, 503, { error: "business_chat_ai_unavailable" });
      }
      return;
    }

    if (request.method === "GET" && pathname === "/api/owner/ai-usage/status") {
      if (hasRequestBody(request) || hasTenantSelectorQuery(requestUrl)) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request" });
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
        sendJson(response, 200, {
          usage: await marketingGenerator.usageSummary(access.session.workspaceId)
        });
      } catch {
        sendJson(response, 503, { error: "ai_usage_accounting_unavailable" });
      }
      return;
    }

    if (request.method === "GET" && pathname === "/api/owner/marketing/status") {
      if (hasRequestBody(request) || hasTenantSelectorQuery(requestUrl)) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request" });
        return;
      }
      const access = await ownerSession(request);
      if (access.status !== "ok") {
        sendJson(response, access.status === "unauthorized" ? 401 : 503,
          { error: access.status === "unauthorized" ? "unauthorized" : "session_unavailable" });
        return;
      }
      sendJson(response, 200, marketingGenerator.status());
      return;
    }

    if (request.method === "POST" && pathname === "/api/owner/marketing/ideas") {
      if (requestUrl.search.length > 0) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request" });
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
        const input = parseMarketingStrategyRequest(await readJson(request));
        if (input === undefined) {
          sendJson(response, 400, { error: "invalid_marketing_idea_request" });
          return;
        }
        const ownerServices = await repository.listServices(access.session.workspaceId);
        const serviceById = new Map(ownerServices.map((service) => [service.serviceId, service]));
        const selectedServices = input.serviceIds.map((serviceId) => serviceById.get(serviceId));
        if (selectedServices.some((service) => service === undefined || !service.isActive)) {
          sendJson(response, 400, { error: "invalid_service_selection" });
          return;
        }
        const profile = await repository.getMarketingBrandProfile(access.session.workspaceId);
        if (profile === undefined) {
          sendJson(response, 503, { error: "marketing_unavailable" });
          return;
        }
        const facts = {
          businessName: profile.businessName,
          businessSummary: profile.businessSummary,
          defaultAudience: profile.defaultAudience,
          brandVoice: profile.brandVoice,
          constraints: profile.constraints,
          services: selectedServices.map((service) => {
            if (service === undefined || !service.isActive) throw new Error("invalid_service_selection");
            return { title: service.title, description: service.description };
          })
        };
        const factsHash = createHash("sha256").update(JSON.stringify(facts)).digest("hex");
        if (input.provider !== "mock" && input.approvedFactsHash !== factsHash) {
          sendJson(response, 409, { error: "marketing_facts_changed" });
          return;
        }
        const usageQuote = input.provider === "mock" && input.estimateProvider !== undefined
          ? marketingGenerator.estimateIdeasRequest(input.estimateProvider, facts)
          : undefined;
        const ideas = await marketingGenerator.suggestIdeas(
          input.provider, facts,
          aiCallContext(request, access.session.workspaceId, "marketing_ideas", input.approvedUsageQuoteHash)
        );
        sendJson(response, 200, {
          provider: input.provider, ideas, facts, factsHash,
          ...(usageQuote === undefined ? {} : { usageQuote })
        });
      } catch (error) {
        if (error instanceof MarketingProviderError) {
          const failure = marketingProviderFailure(error);
          sendJson(response, failure.statusCode, { error: failure.errorCode });
          return;
        }
        const statusCode = error instanceof RequestBodyError ? error.statusCode : 503;
        sendJson(response, statusCode, {
          error: statusCode === 413 ? "payload_too_large"
            : statusCode === 503 ? "marketing_unavailable" : "invalid_request"
        });
      }
      return;
    }

    if (request.method === "POST" && pathname === "/api/owner/marketing/generate") {
      if (requestUrl.search.length > 0) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request" });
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
        const input = parseMarketingGenerationRequest(await readJson(request));
        if (input === undefined) {
          sendJson(response, 400, { error: "invalid_marketing_request" });
          return;
        }
        const ownerServices = await repository.listServices(access.session.workspaceId);
        const serviceById = new Map(ownerServices.map((service) => [service.serviceId, service]));
        const selectedServices = input.serviceIds.map((serviceId) => serviceById.get(serviceId));
        if (selectedServices.some((service) => service === undefined || !service.isActive)) {
          sendJson(response, 400, { error: "invalid_service_selection" });
          return;
        }
        let selectedOpenWindows: MarketingOpenWindowFact[] | undefined;
        if (input.availabilityWindowIds.length > 0) {
          const [ownerWindows, ownerAppointments] = await Promise.all([
            repository.listAvailabilityWindows(access.session.workspaceId),
            repository.listConfirmedAppointmentIntervals(access.session.workspaceId)
          ]);
          const minimumDurationMinutes = Math.max(
            ...selectedServices.map((service) => service?.durationMinutes ?? 0)
          );
          const openWindows = calculateOpenMarketingWindows(
            input.availabilityWindowIds,
            ownerWindows,
            ownerAppointments,
            minimumDurationMinutes,
            nowSeconds() * 1_000
          );
          if (openWindows === undefined || openWindows.length === 0) {
            sendJson(response, 400, { error: "invalid_marketing_availability_selection" });
            return;
          }
          selectedOpenWindows = openWindows;
        }
        const services = selectedServices.map((service) => {
          if (service === undefined || !service.isActive) throw new Error("invalid_service_selection");
          const formatter = new Intl.NumberFormat("en", { style: "currency", currency: service.currency });
          const fractionDigits = formatter.resolvedOptions().maximumFractionDigits ?? 0;
          const discountFacts = input.discountPercent === undefined ? {} : (() => {
            const discountedPriceMinor = calculateDiscountedPriceMinor(service.priceMinor, input.discountPercent);
            if (discountedPriceMinor === undefined) throw new Error("discounted_price_unavailable");
            return {
              discountPercent: input.discountPercent,
              discountedPrice: formatter.format(discountedPriceMinor / 10 ** fractionDigits)
            };
          })();
          return {
            title: service.title,
            description: service.description,
            price: formatter.format(service.priceMinor / 10 ** fractionDigits),
            ...discountFacts
          };
        });
        const profile = await repository.getMarketingBrandProfile(access.session.workspaceId);
        if (profile === undefined) {
          sendJson(response, 503, { error: "marketing_unavailable" });
          return;
        }
        const brief = {
          businessName: profile.businessName,
          businessSummary: profile.businessSummary,
          goal: input.goal,
          audience: input.audience,
          brandVoice: input.brandVoice || profile.brandVoice,
          constraints: [profile.constraints, input.constraints].filter(Boolean).join("\n"),
          services,
          ...(selectedOpenWindows === undefined ? {} : { availabilityWindows: selectedOpenWindows })
        };
        const normalizedBrief = {
          ...brief,
          audience: input.audience || profile.defaultAudience
        };
        const briefHash = createHash("sha256").update(JSON.stringify(normalizedBrief)).digest("hex");
        if (input.provider !== "mock" && input.approvedBriefHash !== briefHash) {
          sendJson(response, 409, { error: "marketing_facts_changed" });
          return;
        }
        const usesExamples = input.provider !== "mock" || input.estimateProvider !== undefined;
        const selectedExamples = !usesExamples || input.campaignExampleIds.length === 0
          ? []
          : await repository.getHelpfulMarketingCampaignExamples(
            access.session.workspaceId, input.campaignExampleIds
          );
        if (selectedExamples.length !== (usesExamples ? input.campaignExampleIds.length : 0)) {
          sendJson(response, 400, { error: "invalid_marketing_examples" });
          return;
        }
        const usageQuote = input.provider === "mock" && input.estimateProvider !== undefined
          ? marketingGenerator.estimateCampaignRequest(
            input.estimateProvider,
            normalizedBrief,
            selectedExamples.map((campaign) => ({ draft: campaign.draft }))
          )
          : undefined;
        const draft = await marketingGenerator.generate(
          input.provider,
          normalizedBrief,
          selectedExamples.map((campaign) => ({ draft: campaign.draft })),
          aiCallContext(request, access.session.workspaceId, "marketing_campaign", input.approvedUsageQuoteHash)
        );
        sendJson(response, 200, {
          provider: input.provider,
          draft,
          brief: normalizedBrief,
          briefHash,
          exampleCount: selectedExamples.length,
          ...(usageQuote === undefined ? {} : { usageQuote })
        });
      } catch (error) {
        if (error instanceof MarketingProviderError) {
          const failure = marketingProviderFailure(error);
          sendJson(response, failure.statusCode, { error: failure.errorCode });
          return;
        }
        const statusCode = error instanceof RequestBodyError ? error.statusCode : 503;
        sendJson(response, statusCode, {
          error: statusCode === 413 ? "payload_too_large"
            : statusCode === 503 ? "marketing_unavailable" : "invalid_request"
        });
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

    const publicBookingRequestMatch = request.method === "POST"
      ? /^\/api\/public\/workspaces\/(ws-[a-f0-9]{32})\/booking-requests$/.exec(pathname)
      : null;
    if (publicBookingRequestMatch !== null) {
      try {
        const body = await readJson(request);
        const consentRecord = typeof body === "object" && body !== null && !Array.isArray(body)
          ? body as Record<string, unknown>
          : undefined;
        const input = parseBookingRequestInput(body);
        if (input === undefined || Date.parse(input.preferredAt) <= nowSeconds() * 1_000) {
          const consentMissing = consentRecord?.consent !== true ||
            consentRecord?.consentVersion !== BOOKING_CONSENT_NOTICE.version;
          sendJson(response, 400, { error: consentMissing ? "consent_required" : "invalid_booking_request" });
          return;
        }
        const revocationToken = newRevocationToken();
        const revocationTokenHash = hashRevocationToken(revocationToken);
        if (revocationTokenHash === undefined) {
          sendJson(response, 503, { error: "booking_request_unavailable" });
          return;
        }
        const created = await repository.transaction((transaction) => transaction.createBookingRequest(
          publicBookingRequestMatch[1] ?? "",
          {
            ...input,
            requestId: newBookingRequestId(),
            consentedAtSeconds: nowSeconds(),
            revocationTokenHash,
            ...(input.followUpConsentVersion === undefined ? {} : { followUpConsentedAtSeconds: nowSeconds() })
          }
        ));
        if (!created) {
          sendJson(response, 404, { error: "active_service_not_found" });
          return;
        }
        sendJson(response, 201, { status: "pending", revocationToken });
      } catch (error) {
        const statusCode = error instanceof RequestBodyError ? error.statusCode : 503;
        sendJson(response, statusCode, {
          error: statusCode === 413 ? "payload_too_large"
            : statusCode === 503 ? "booking_request_unavailable" : "invalid_request"
        });
      }
      return;
    }

    if (request.method === "POST" && pathname === "/api/public/booking-requests/revoke") {
      try {
        const body = await readJson(request);
        if (typeof body !== "object" || body === null || Array.isArray(body) ||
            Object.keys(body).length !== 1 || !Object.hasOwn(body, "revocationToken")) {
          sendJson(response, 400, { error: "invalid_revocation_request" });
          return;
        }
        const tokenValue = (body as Record<string, unknown>).revocationToken;
        if (typeof tokenValue !== "string") {
          sendJson(response, 400, { error: "invalid_revocation_token" });
          return;
        }
        const revocationTokenHash = hashRevocationToken(tokenValue);
        if (revocationTokenHash === undefined) {
          sendJson(response, 400, { error: "invalid_revocation_token" });
          return;
        }
        const revoked = await repository.transaction((transaction) =>
          transaction.revokeBookingRequest(revocationTokenHash, nowSeconds()));
        if (!revoked) {
          sendJson(response, 404, { error: "booking_request_not_found" });
          return;
        }
        sendJson(response, 200, { revoked: true });
      } catch (error) {
        const statusCode = error instanceof RequestBodyError ? error.statusCode : 503;
        sendJson(response, statusCode, {
          error: statusCode === 413 ? "payload_too_large"
            : statusCode === 503 ? "booking_request_unavailable" : "invalid_request"
        });
      }
      return;
    }

    if (request.method === "POST" && pathname === "/api/public/booking-requests/follow-up-opt-out") {
      try {
        const body = await readJson(request);
        if (typeof body !== "object" || body === null || Array.isArray(body) ||
            Object.keys(body).length !== 1 || !Object.hasOwn(body, "revocationToken")) {
          sendJson(response, 400, { error: "invalid_opt_out_request" });
          return;
        }
        const tokenValue = (body as Record<string, unknown>).revocationToken;
        if (typeof tokenValue !== "string") {
          sendJson(response, 400, { error: "invalid_revocation_token" });
          return;
        }
        const tokenHash = hashRevocationToken(tokenValue);
        if (tokenHash === undefined) {
          sendJson(response, 400, { error: "invalid_revocation_token" });
          return;
        }
        const revoked = await repository.transaction((transaction) =>
          transaction.revokeBookingFollowUpConsent(tokenHash, nowSeconds()));
        if (!revoked) {
          sendJson(response, 404, { error: "follow_up_consent_not_found" });
          return;
        }
        sendJson(response, 200, { optedOut: true });
      } catch (error) {
        const statusCode = error instanceof RequestBodyError ? error.statusCode : 503;
        sendJson(response, statusCode, {
          error: statusCode === 413 ? "payload_too_large"
            : statusCode === 503 ? "booking_request_unavailable" : "invalid_request"
        });
      }
      return;
    }

    if (request.method === "GET" && pathname === "/api/owner/ledger-entries") {
      if (hasRequestBody(request)) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request" });
        return;
      }
      const query = parseLedgerEntryListQuery(requestUrl.searchParams);
      if (query === undefined) {
        sendJson(response, 400, { error: "invalid_ledger_query" });
        return;
      }
      const access = await ownerSession(request);
      if (access.status !== "ok") {
        sendJson(response, access.status === "unauthorized" ? 401 : 503,
          { error: access.status === "unauthorized" ? "unauthorized" : "session_unavailable" });
        return;
      }
      try {
        const result = await repository.listLedgerEntries(access.session.workspaceId, query);
        const hasMore = result.length > query.pageSize;
        sendJson(response, 200, {
          entries: hasMore ? result.slice(0, query.pageSize) : result,
          page: query.page,
          pageSize: query.pageSize,
          hasMore
        });
      } catch {
        sendJson(response, 503, { error: "ledger_unavailable" });
      }
      return;
    }

    if (request.method === "GET" && pathname === "/api/owner/ledger-summary") {
      if (hasRequestBody(request)) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request" });
        return;
      }
      const period = parseLedgerSummaryPeriod(requestUrl.searchParams);
      if (period === undefined) {
        sendJson(response, 400, { error: "invalid_ledger_period" });
        return;
      }
      const access = await ownerSession(request);
      if (access.status !== "ok") {
        sendJson(response, access.status === "unauthorized" ? 401 : 503,
          { error: access.status === "unauthorized" ? "unauthorized" : "session_unavailable" });
        return;
      }
      try {
        sendJson(response, 200, {
          fromDate: period.fromDate,
          toDate: period.toDate,
          summaries: await repository.summarizeLedgerEntries(access.session.workspaceId, period)
        });
      } catch {
        sendJson(response, 503, { error: "ledger_unavailable" });
      }
      return;
    }

    if (request.method === "POST" && pathname === "/api/owner/ledger-entries") {
      if (requestUrl.search.length > 0) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request" });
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
        const input = parseLedgerEntryInput(await readJson(request));
        if (input === undefined) {
          sendJson(response, 400, { error: "invalid_ledger_entry" });
          return;
        }
        const entry = await repository.createLedgerEntry(access.session.workspaceId, input);
        if (entry === undefined) {
          sendJson(response, 503, { error: "ledger_unavailable" });
          return;
        }
        sendJson(response, 201, { entry });
      } catch (error) {
        const statusCode = error instanceof RequestBodyError ? error.statusCode : 503;
        sendJson(response, statusCode, {
          error: statusCode === 413 ? "payload_too_large"
            : statusCode === 503 ? "ledger_unavailable" : "invalid_request"
        });
      }
      return;
    }

    const ownerLedgerEntryPatchMatch = request.method === "PATCH"
      ? /^\/api\/owner\/ledger-entries\/([^/]+)$/.exec(pathname)
      : null;
    if (ownerLedgerEntryPatchMatch !== null) {
      if (requestUrl.search.length > 0) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request" });
        return;
      }
      const entryId = ownerLedgerEntryPatchMatch[1] ?? "";
      if (!validLedgerEntryId(entryId)) {
        request.resume();
        sendJson(response, 400, { error: "invalid_ledger_entry_id" });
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
        const patch = parseLedgerEntryPatch(await readJson(request));
        if (patch === undefined) {
          sendJson(response, 400, { error: "invalid_ledger_entry" });
          return;
        }
        const entry = await repository.updateLedgerEntry(access.session.workspaceId, entryId, patch);
        if (entry === undefined) {
          sendJson(response, 404, { error: "ledger_entry_not_found" });
          return;
        }
        sendJson(response, 200, { entry });
      } catch (error) {
        const statusCode = error instanceof RequestBodyError ? error.statusCode : 503;
        sendJson(response, statusCode, {
          error: statusCode === 413 ? "payload_too_large"
            : statusCode === 503 ? "ledger_unavailable" : "invalid_request"
        });
      }
      return;
    }

    const ownerLedgerEntryDeleteMatch = request.method === "DELETE"
      ? /^\/api\/owner\/ledger-entries\/([^/]+)$/.exec(pathname)
      : null;
    if (ownerLedgerEntryDeleteMatch !== null) {
      if (requestUrl.search.length > 0 || hasRequestBody(request)) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request" });
        return;
      }
      const entryId = ownerLedgerEntryDeleteMatch[1] ?? "";
      if (!validLedgerEntryId(entryId)) {
        sendJson(response, 400, { error: "invalid_ledger_entry_id" });
        return;
      }
      const access = await ownerSession(request);
      if (access.status !== "ok") {
        sendJson(response, access.status === "unauthorized" ? 401 : 503,
          { error: access.status === "unauthorized" ? "unauthorized" : "session_unavailable" });
        return;
      }
      try {
        const removed = await repository.removeLedgerEntry(access.session.workspaceId, entryId);
        if (!removed) {
          sendJson(response, 404, { error: "ledger_entry_not_found" });
          return;
        }
        sendJson(response, 200, { removed: true });
      } catch {
        sendJson(response, 503, { error: "ledger_unavailable" });
      }
      return;
    }

    const businessChatAiSuggestionDeleteMatch = request.method === "DELETE"
      ? /^\/api\/owner\/business-chat-ai\/suggestions\/([1-9][0-9]{0,18})$/.exec(pathname)
      : null;
    if (businessChatAiSuggestionDeleteMatch !== null) {
      if (requestUrl.search.length > 0 || hasRequestBody(request)) {
        request.resume();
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
        const removed = await repository.removeBusinessChatAiSuggestion(
          access.session.workspaceId, businessChatAiSuggestionDeleteMatch[1] ?? ""
        );
        if (!removed) {
          sendJson(response, 404, { error: "business_chat_ai_suggestion_not_found" });
          return;
        }
        sendJson(response, 200, { removed: true });
      } catch {
        sendJson(response, 503, { error: "business_chat_ai_unavailable" });
      }
      return;
    }

    if (request.method === "GET" && pathname === "/api/owner/attention") {
      if (hasTenantSelectorQuery(requestUrl) || hasRequestBody(request)) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request" });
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
        const workspaceId = access.session.workspaceId;
        const now = nowSeconds();
        const [bookingRequests, appointments, aiSuggestions, followUpContacts] = await Promise.all([
          repository.listPendingBookingRequests(workspaceId),
          repository.listAppointments(workspaceId),
          repository.listBusinessChatAiSuggestions(workspaceId, now),
          repository.listFollowUpContacts(workspaceId, now)
        ]);
        sendJson(response, 200, buildOwnerAttentionSummary({
          bookingRequests,
          appointments,
          aiSuggestions,
          followUpContacts,
          nowSeconds: now
        }));
      } catch {
        sendJson(response, 503, { error: "owner_attention_unavailable" });
      }
      return;
    }

    if (request.method === "GET" && pathname === "/api/owner/services") {
      if (hasTenantSelectorQuery(requestUrl)) {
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

    if (request.method === "GET" && pathname === "/api/owner/booking-requests") {
      if (hasTenantSelectorQuery(requestUrl) || hasRequestBody(request)) {
        request.resume();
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
        const requests = await repository.listPendingBookingRequests(access.session.workspaceId);
        sendJson(response, 200, { requests });
      } catch {
        sendJson(response, 503, { error: "booking_requests_unavailable" });
      }
      return;
    }

    const ownerBookingConfirmationMatch = request.method === "POST"
      ? /^\/api\/owner\/booking-requests\/(br-[a-f0-9]{32})\/confirm$/.exec(pathname)
      : null;
    if (ownerBookingConfirmationMatch !== null) {
      if (hasTenantSelectorQuery(requestUrl)) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request" });
        return;
      }
      const requestId = ownerBookingConfirmationMatch[1] ?? "";
      if (!validBookingRequestId(requestId)) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request_id" });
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
        const input = parseAppointmentStartInput(await readJson(request));
        if (input === undefined) {
          sendJson(response, 400, { error: "invalid_appointment_start" });
          return;
        }
        const result = await repository.confirmBookingRequest(access.session.workspaceId, requestId, input);
        if (result.status === "not_found") {
          sendJson(response, 404, { error: "booking_request_not_found" });
          return;
        }
        if (result.status === "unavailable") {
          sendJson(response, 409, { error: "appointment_unavailable" });
          return;
        }
        sendJson(response, 201, { appointment: result.appointment });
      } catch (error) {
        const statusCode = error instanceof RequestBodyError ? error.statusCode : 503;
        sendJson(response, statusCode, {
          error: statusCode === 413 ? "payload_too_large"
            : statusCode === 503 ? "appointment_unavailable" : "invalid_request"
        });
      }
      return;
    }

    if (pathname === "/api/owner/availability-windows" && (request.method === "GET" || request.method === "POST")) {
      if (hasTenantSelectorQuery(requestUrl) || (request.method === "GET" && hasRequestBody(request))) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request" });
        return;
      }
      const access = await ownerSession(request);
      if (access.status !== "ok") {
        request.resume();
        sendJson(response, access.status === "unauthorized" ? 401 : 503,
          { error: access.status === "unauthorized" ? "unauthorized" : "session_unavailable" });
        return;
      }
      if (request.method === "GET") {
        try {
          sendJson(response, 200, { windows: await repository.listAvailabilityWindows(access.session.workspaceId) });
        } catch {
          sendJson(response, 503, { error: "availability_unavailable" });
        }
        return;
      }
      try {
        const input = parseAvailabilityWindowInput(await readJson(request));
        if (input === undefined) {
          sendJson(response, 400, { error: "invalid_availability_window" });
          return;
        }
        const window = await repository.transaction((transaction) =>
          transaction.createAvailabilityWindow(access.session.workspaceId, input));
        if (window === undefined) {
          sendJson(response, 503, { error: "availability_unavailable" });
          return;
        }
        sendJson(response, 201, { window });
      } catch (error) {
        const statusCode = error instanceof RequestBodyError ? error.statusCode : 503;
        sendJson(response, statusCode, {
          error: statusCode === 413 ? "payload_too_large"
            : statusCode === 503 ? "availability_unavailable" : "invalid_request"
        });
      }
      return;
    }

    const ownerAvailabilityWindowMatch = request.method === "DELETE"
      ? /^\/api\/owner\/availability-windows\/(av-[a-f0-9]{32})$/.exec(pathname)
      : null;
    if (ownerAvailabilityWindowMatch !== null) {
      if (hasTenantSelectorQuery(requestUrl) || hasRequestBody(request)) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request" });
        return;
      }
      const windowId = ownerAvailabilityWindowMatch[1] ?? "";
      if (!validAvailabilityWindowId(windowId)) {
        sendJson(response, 400, { error: "invalid_availability_window_id" });
        return;
      }
      const access = await ownerSession(request);
      if (access.status !== "ok") {
        sendJson(response, access.status === "unauthorized" ? 401 : 503,
          { error: access.status === "unauthorized" ? "unauthorized" : "session_unavailable" });
        return;
      }
      try {
        const removed = await repository.transaction((transaction) =>
          transaction.removeAvailabilityWindow(access.session.workspaceId, windowId));
        if (!removed) {
          sendJson(response, 404, { error: "availability_window_not_found" });
          return;
        }
        sendJson(response, 200, { removed: true });
      } catch {
        sendJson(response, 503, { error: "availability_unavailable" });
      }
      return;
    }

    if (request.method === "GET" && pathname === "/api/owner/appointments") {
      if (hasTenantSelectorQuery(requestUrl) || hasRequestBody(request)) {
        request.resume();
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
        sendJson(response, 200, { appointments: await repository.listAppointments(access.session.workspaceId) });
      } catch {
        sendJson(response, 503, { error: "appointments_unavailable" });
      }
      return;
    }

    if (request.method === "GET" && pathname === "/api/owner/clients") {
      if (requestUrl.searchParams.getAll("offset").length > 1 ||
          [...requestUrl.searchParams.keys()].some((key) => key !== "offset") || hasRequestBody(request)) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request" });
        return;
      }
      const offset = parseClientListOffset(requestUrl.searchParams.get("offset"));
      if (offset === undefined) {
        request.resume();
        sendJson(response, 400, { error: "invalid_client_offset" });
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
        const rows = await repository.listClients(access.session.workspaceId, { limit: 51, offset });
        const hasMore = rows.length > 50;
        sendJson(response, 200, {
          clients: rows.slice(0, 50),
          hasMore,
          nextOffset: hasMore ? offset + 50 : null
        });
      } catch {
        sendJson(response, 503, { error: "clients_unavailable" });
      }
      return;
    }

    if (request.method === "POST" && pathname === "/api/owner/clients") {
      if ([...requestUrl.searchParams.keys()].length > 0) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request" });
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
        const input = parseClientInput(await readJson(request));
        if (input === undefined) {
          sendJson(response, 400, { error: "invalid_client" });
          return;
        }
        const client = await repository.createClient(access.session.workspaceId, input);
        if (client === undefined) {
          sendJson(response, 503, { error: "clients_unavailable" });
          return;
        }
        sendJson(response, 201, { client });
      } catch (error) {
        const statusCode = error instanceof RequestBodyError ? error.statusCode : 503;
        sendJson(response, statusCode, {
          error: statusCode === 413 ? "payload_too_large"
            : statusCode === 503 ? "clients_unavailable" : "invalid_request"
        });
      }
      return;
    }

    const clientNotesMatch = /^\/api\/owner\/clients\/(cl-[a-f0-9]{32})\/notes$/u.exec(pathname);
    if (request.method === "GET" && clientNotesMatch !== null) {
      if (requestUrl.searchParams.getAll("offset").length > 1 ||
          [...requestUrl.searchParams.keys()].some((key) => key !== "offset") || hasRequestBody(request)) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request" });
        return;
      }
      const offset = parseClientListOffset(requestUrl.searchParams.get("offset"));
      if (offset === undefined) {
        request.resume();
        sendJson(response, 400, { error: "invalid_client_note_offset" });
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
        const rows = await repository.listClientNotes(access.session.workspaceId, clientNotesMatch[1]!, {
          limit: 51,
          offset
        });
        if (rows === undefined) {
          sendJson(response, 404, { error: "client_not_found" });
          return;
        }
        const hasMore = rows.length > 50;
        sendJson(response, 200, {
          notes: rows.slice(0, 50),
          hasMore,
          nextOffset: hasMore ? offset + 50 : null
        });
      } catch {
        sendJson(response, 503, { error: "client_notes_unavailable" });
      }
      return;
    }

    if (request.method === "POST" && clientNotesMatch !== null) {
      if ([...requestUrl.searchParams.keys()].length > 0) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request" });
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
        const input = parseClientNoteInput(await readJson(request));
        if (input === undefined) {
          sendJson(response, 400, { error: "invalid_client_note" });
          return;
        }
        const note = await repository.createClientNote(access.session.workspaceId, clientNotesMatch[1]!, input);
        if (note === undefined) {
          sendJson(response, 404, { error: "client_not_found" });
          return;
        }
        sendJson(response, 201, { note });
      } catch (error) {
        const statusCode = error instanceof RequestBodyError ? error.statusCode : 503;
        sendJson(response, statusCode, {
          error: statusCode === 413 ? "payload_too_large"
            : statusCode === 503 ? "client_notes_unavailable" : "invalid_request"
        });
      }
      return;
    }

    if (request.method === "GET" && pathname === "/api/owner/follow-up-contacts") {
      if (hasTenantSelectorQuery(requestUrl) || hasRequestBody(request)) {
        request.resume();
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
        const contacts = await repository.listFollowUpContacts(access.session.workspaceId, nowSeconds());
        sendJson(response, 200, { contacts });
      } catch {
        sendJson(response, 503, { error: "follow_up_contacts_unavailable" });
      }
      return;
    }

    const ownerAppointmentMatch = request.method === "DELETE"
      ? /^\/api\/owner\/appointments\/(ap-[a-f0-9]{32})$/.exec(pathname)
      : null;
    if (ownerAppointmentMatch !== null) {
      if (hasTenantSelectorQuery(requestUrl) || hasRequestBody(request)) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request" });
        return;
      }
      const appointmentId = ownerAppointmentMatch[1] ?? "";
      if (!validAppointmentId(appointmentId)) {
        sendJson(response, 400, { error: "invalid_appointment_id" });
        return;
      }
      const access = await ownerSession(request);
      if (access.status !== "ok") {
        sendJson(response, access.status === "unauthorized" ? 401 : 503,
          { error: access.status === "unauthorized" ? "unauthorized" : "session_unavailable" });
        return;
      }
      try {
        const cancelledAt = new Date(Math.floor(nowSeconds()) * 1_000).toISOString();
        const cancelled = await repository.cancelAppointment(access.session.workspaceId, appointmentId, cancelledAt);
        if (!cancelled) {
          sendJson(response, 404, { error: "appointment_not_found" });
          return;
        }
        sendJson(response, 200, { cancelled: true });
      } catch {
        sendJson(response, 503, { error: "appointments_unavailable" });
      }
      return;
    }

    const ownerAppointmentCompletionMatch = request.method === "POST"
      ? /^\/api\/owner\/appointments\/(ap-[a-f0-9]{32})\/complete$/.exec(pathname)
      : null;
    if (ownerAppointmentCompletionMatch !== null) {
      if (hasTenantSelectorQuery(requestUrl) || hasRequestBody(request)) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request" });
        return;
      }
      const appointmentId = ownerAppointmentCompletionMatch[1] ?? "";
      if (!validAppointmentId(appointmentId)) {
        sendJson(response, 400, { error: "invalid_appointment_id" });
        return;
      }
      const access = await ownerSession(request);
      if (access.status !== "ok") {
        sendJson(response, access.status === "unauthorized" ? 401 : 503,
          { error: access.status === "unauthorized" ? "unauthorized" : "session_unavailable" });
        return;
      }
      try {
        const completedAt = new Date(Math.floor(nowSeconds()) * 1_000).toISOString();
        const result = await repository.completeAppointment(access.session.workspaceId, appointmentId, completedAt);
        if (result.status === "not_found") {
          sendJson(response, 404, { error: "appointment_not_found" });
          return;
        }
        if (result.status === "not_ended") {
          sendJson(response, 409, { error: "appointment_not_ended" });
          return;
        }
        sendJson(response, 200, { appointment: result.appointment });
      } catch {
        sendJson(response, 503, { error: "appointments_unavailable" });
      }
      return;
    }

    const ownerBookingRequestMatch = request.method === "DELETE"
      ? /^\/api\/owner\/booking-requests\/(br-[a-f0-9]{32})$/.exec(pathname)
      : null;
    if (ownerBookingRequestMatch !== null) {
      if (hasTenantSelectorQuery(requestUrl) || hasRequestBody(request)) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request" });
        return;
      }
      const requestId = ownerBookingRequestMatch[1] ?? "";
      if (!validBookingRequestId(requestId)) {
        sendJson(response, 400, { error: "invalid_request_id" });
        return;
      }
      const access = await ownerSession(request);
      if (access.status !== "ok") {
        sendJson(response, access.status === "unauthorized" ? 401 : 503,
          { error: access.status === "unauthorized" ? "unauthorized" : "session_unavailable" });
        return;
      }
      try {
        const removed = await repository.transaction((transaction) =>
          transaction.removePendingBookingRequest(access.session.workspaceId, requestId));
        if (!removed) {
          sendJson(response, 404, { error: "booking_request_not_found" });
          return;
        }
        sendJson(response, 200, { removed: true });
      } catch {
        sendJson(response, 503, { error: "booking_requests_unavailable" });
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

    if (pathname === "/api/owner/business-chat-ai/consent-notice") {
      if (requestUrl.search.length > 0) {
        request.resume();
        sendJson(response, 400, { error: "invalid_request" });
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
        const body = await readJson(request);
        if (typeof body !== "object" || body === null || Array.isArray(body) ||
            Object.keys(body).some((key) => key !== "provider" && key !== "language") ||
            !((body as { provider?: unknown }).provider === "openai" ||
              (body as { provider?: unknown }).provider === "xai") ||
            !((body as { language?: unknown }).language === "ru" ||
              (body as { language?: unknown }).language === "en")) {
          sendJson(response, 400, { error: "invalid_consent_notice_request" });
          return;
        }
        const provider = (body as { provider: BusinessChatAiProvider }).provider;
        const language = (body as { language: "ru" | "en" }).language;
        const status = businessChatAiStatus();
        if (!status.providers[provider].enabled) {
          sendJson(response, 409, { error: "business_chat_ai_disabled" });
          return;
        }
        sendJson(response, 200, { notice: businessChatAiConsentNotice(provider, language) });
      } catch (error) {
        const statusCode = error instanceof RequestBodyError ? error.statusCode : 503;
        sendJson(response, statusCode, {
          error: statusCode === 413 ? "payload_too_large"
            : statusCode === 503 ? "business_chat_ai_unavailable" : "invalid_request"
        });
      }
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
        const status = businessChatAiStatus();
        const aiReadyProviders = (Object.entries(status.providers) as [BusinessChatAiProvider, { enabled: boolean }][])
          .filter(([, provider]) => provider.enabled)
          .map(([provider]) => provider);
        const outcome = await processTelegramUpdate(update, repository, {
          nowSeconds: nowSeconds(),
          chatHashSecret: options.webhookSecret,
          aiReadyProviders
        });
        if ("connectionDiagnostic" in outcome && outcome.connectionDiagnostic !== undefined) {
          try {
            options.onTelegramBusinessConnectionDiagnostic?.(outcome.connectionDiagnostic);
          } catch {
            // Diagnostic logging must not change Telegram update acknowledgement.
          }
        }
        if (outcome.status === "invalid") {
          sendJson(response, 400, { error: "invalid_update" });
          return;
        }
        if (outcome.status === "accepted" && outcome.aiMessage !== undefined) {
          let businessMessageDiagnostic = outcome.businessMessageDiagnostic;
          const { connectionId, chatHash, suggestionId, sourceMessageId, provider, messageText } = outcome.aiMessage;
          const idempotencyKey = businessChatAiIdempotencyKey(chatHash, sourceMessageId, options.webhookSecret);
          const legacyIdempotencyKey = `telegram:${outcome.updateId}`;
          try {
            const currentConsent = await repository.activeBusinessChatAiConsent(
              outcome.tenantId, connectionId, chatHash, nowSeconds()
            );
            const input = createBusinessChatAiProviderInput(messageText);
            if (currentConsent?.provider !== provider || currentConsent === undefined ||
                sourceMessageId <= currentConsent.grantedMessageId || input === undefined ||
                idempotencyKey === undefined || !businessChatAiStatus().providers[provider].enabled) {
              await repository.markBusinessChatAiSuggestionUnavailable(outcome.tenantId, suggestionId);
              businessMessageDiagnostic = { result: "suggestion_unavailable" };
            } else {
              const result = await marketingGenerator.extractBusinessChatFacts(provider, input, {
                workspaceId: outcome.tenantId,
                idempotencyKey,
                ...(legacyIdempotencyKey.length >= 12 ? { legacyIdempotencyKey } : {}),
                feature: "business_chat_extraction",
                beforeProviderRequest: async () => {
                  const latestConsent = await repository.activeBusinessChatAiConsent(
                    outcome.tenantId, connectionId, chatHash, nowSeconds()
                  );
                  return latestConsent?.provider === provider &&
                    sourceMessageId > latestConsent.grantedMessageId &&
                    businessChatAiStatus().providers[provider].enabled;
                }
              });
              const completed = await repository.completeBusinessChatAiSuggestion(
                outcome.tenantId, suggestionId, nowSeconds(), result
              );
              businessMessageDiagnostic = {
                result: completed ? "suggestion_ready" : "suggestion_unavailable"
              };
              if (!completed) {
                await repository.markBusinessChatAiSuggestionUnavailable(outcome.tenantId, suggestionId);
              }
            }
          } catch {
            try {
              await repository.markBusinessChatAiSuggestionUnavailable(outcome.tenantId, suggestionId);
            } catch {
              // The stale pending record is marked unavailable by the privacy cleanup job.
            }
            businessMessageDiagnostic = { result: "suggestion_unavailable" };
          }
          if (businessMessageDiagnostic !== undefined) {
            try {
              options.onTelegramBusinessMessageDiagnostic?.(businessMessageDiagnostic);
            } catch {
              // Diagnostic logging must not change Telegram update acknowledgement.
            }
          }
        } else if ("businessMessageDiagnostic" in outcome && outcome.businessMessageDiagnostic !== undefined) {
          try {
            options.onTelegramBusinessMessageDiagnostic?.(outcome.businessMessageDiagnostic);
          } catch {
            // Diagnostic logging must not change Telegram update acknowledgement.
          }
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
