import { isValidTelegramBusinessConnectionId } from "../telegram-identifiers.ts";

export const TELEGRAM_BUSINESS_WEBHOOK_UPDATES = [
  "business_connection",
  "business_message",
  "edited_business_message",
  "deleted_business_messages"
] as const;

type TelegramApiEnvelope<T> = {
  ok?: unknown;
  result?: T;
};

type TelegramWebhookInfo = {
  url?: unknown;
  pending_update_count?: unknown;
  last_error_date?: unknown;
  allowed_updates?: unknown;
};

type TelegramBusinessConnection = {
  id?: unknown;
  user?: unknown;
  is_enabled?: unknown;
  rights?: unknown;
};

export type TelegramBusinessConnectionStatus = {
  connectionMatches: boolean;
  remoteOwnerMatchesSession: boolean;
  enabled: boolean;
  canReadMessages: boolean;
  canReply: boolean;
};

export type TelegramWebhookStatus = {
  configured: boolean;
  botTokenConfigured: boolean;
  secretConfigured: boolean;
  urlConfigured: boolean;
  registered: boolean;
  conflict: boolean;
  pendingUpdateCount: number;
  hasDeliveryError: boolean;
  businessUpdatesEnabled: boolean;
};

export class TelegramWebhookConflictError extends Error {
  constructor() {
    super("Telegram webhook is already registered to a different URL");
  }
}

export class TelegramWebhookConfigurationError extends Error {
  constructor() {
    super("Telegram webhook configuration is incomplete");
  }
}

export class TelegramWebhookApiError extends Error {
  readonly code: TelegramWebhookApiErrorCode;

  constructor(code: TelegramWebhookApiErrorCode) {
    super("Telegram webhook API request failed");
    this.code = code;
  }
}

export type TelegramWebhookApiErrorCode =
  | "telegram_credentials_rejected"
  | "telegram_api_unavailable"
  | "telegram_api_unreachable"
  | "telegram_api_rejected"
  | "telegram_api_invalid_response"
  | "telegram_webhook_state_mismatch"
  | "telegram_business_connection_invalid";

function telegramFailureCode(status: number): TelegramWebhookApiErrorCode {
  if (status === 401 || status === 404) return "telegram_credentials_rejected";
  if (status >= 500) return "telegram_api_unavailable";
  return "telegram_api_rejected";
}

export type TelegramWebhookControllerOptions = {
  botToken?: string;
  webhookSecret?: string;
  webhookUrl?: string;
  fetcher?: typeof fetch;
};

function validSecret(secret: string | undefined): secret is string {
  return typeof secret === "string" && secret.length >= 1 && secret.length <= 256 &&
    /^[A-Za-z0-9_-]+$/u.test(secret);
}

function validWebhookUrl(value: string | undefined): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.username === "" && url.password === "" &&
      url.search === "" && url.hash === "";
  } catch {
    return false;
  }
}

function isWebhookInfo(value: unknown): value is TelegramWebhookInfo {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function createTelegramWebhookController(options: TelegramWebhookControllerOptions) {
  const fetcher = options.fetcher ?? globalThis.fetch;
  const inspectable = typeof options.botToken === "string" && options.botToken.length > 0 &&
    validWebhookUrl(options.webhookUrl);
  const configured = inspectable && validSecret(options.webhookSecret);

  async function call<T>(
    method: "getWebhookInfo" | "setWebhook" | "deleteWebhook" | "getBusinessConnection",
    parameters?: object
  ): Promise<T> {
    if (typeof options.botToken !== "string" || options.botToken.length === 0 ||
        (method === "setWebhook" && !configured)) {
      throw new TelegramWebhookConfigurationError();
    }

    let response: Response;
    try {
      response = await fetcher(`https://api.telegram.org/bot${options.botToken}/${method}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        ...(parameters === undefined ? {} : { body: JSON.stringify(parameters) }),
        signal: AbortSignal.timeout(5_000)
      });
    } catch {
      throw new TelegramWebhookApiError("telegram_api_unreachable");
    }

    if (!response.ok) throw new TelegramWebhookApiError(telegramFailureCode(response.status));

    let text: string;
    try {
      text = await response.text();
    } catch {
      throw new TelegramWebhookApiError("telegram_api_invalid_response");
    }
    if (text.length > 32_768) throw new TelegramWebhookApiError("telegram_api_invalid_response");

    let envelope: TelegramApiEnvelope<T>;
    try {
      envelope = JSON.parse(text) as TelegramApiEnvelope<T>;
    } catch {
      throw new TelegramWebhookApiError("telegram_api_invalid_response");
    }
    if (typeof envelope !== "object" || envelope === null) {
      throw new TelegramWebhookApiError("telegram_api_invalid_response");
    }
    if (envelope.ok !== true) {
      const apiErrorCode = "error_code" in envelope && typeof envelope.error_code === "number"
        ? envelope.error_code : response.status;
      throw new TelegramWebhookApiError(telegramFailureCode(apiErrorCode));
    }
    if (!("result" in envelope)) {
      throw new TelegramWebhookApiError("telegram_api_invalid_response");
    }
    return envelope.result as T;
  }

  async function inspectRemote(): Promise<{ url: string; info: TelegramWebhookInfo }> {
    if (!inspectable || options.webhookUrl === undefined) throw new TelegramWebhookConfigurationError();
    const info = await call<TelegramWebhookInfo>("getWebhookInfo");
    if (!isWebhookInfo(info) || typeof info.url !== "string") {
      throw new TelegramWebhookApiError("telegram_api_invalid_response");
    }
    return { url: info.url, info };
  }

  async function status(): Promise<TelegramWebhookStatus> {
    const configuration = {
      configured,
      botTokenConfigured: typeof options.botToken === "string" && options.botToken.length > 0,
      secretConfigured: validSecret(options.webhookSecret),
      urlConfigured: validWebhookUrl(options.webhookUrl)
    };
    if (!inspectable || options.webhookUrl === undefined) {
      return {
        ...configuration,
        registered: false,
        conflict: false,
        pendingUpdateCount: 0,
        hasDeliveryError: false,
        businessUpdatesEnabled: false
      };
    }

    const { url, info } = await inspectRemote();
    const allowed = Array.isArray(info.allowed_updates) && info.allowed_updates.every((item) => typeof item === "string")
      ? info.allowed_updates
      : [];
    return {
      ...configuration,
      registered: url === options.webhookUrl,
      conflict: url.length > 0 && url !== options.webhookUrl,
      pendingUpdateCount: typeof info.pending_update_count === "number" && Number.isSafeInteger(info.pending_update_count)
        ? Math.max(0, info.pending_update_count) : 0,
      hasDeliveryError: typeof info.last_error_date === "number",
      businessUpdatesEnabled: TELEGRAM_BUSINESS_WEBHOOK_UPDATES.every((update) => allowed.includes(update))
    };
  }

  async function businessConnection(
    connectionId: string,
    expectedTelegramUserId: string
  ): Promise<TelegramBusinessConnectionStatus> {
    if (!isValidTelegramBusinessConnectionId(connectionId) || !/^\d{1,20}$/u.test(expectedTelegramUserId)) {
      throw new TelegramWebhookApiError("telegram_business_connection_invalid");
    }
    const connection = await call<TelegramBusinessConnection>("getBusinessConnection", {
      business_connection_id: connectionId
    });
    if (typeof connection !== "object" || connection === null || Array.isArray(connection) ||
        connection.id !== connectionId || typeof connection.is_enabled !== "boolean" ||
        typeof connection.user !== "object" || connection.user === null || Array.isArray(connection.user) ||
        typeof (connection.user as Record<string, unknown>).id !== "number" ||
        !Number.isSafeInteger((connection.user as Record<string, unknown>).id) ||
        (connection.rights !== undefined &&
          (typeof connection.rights !== "object" || connection.rights === null || Array.isArray(connection.rights)))) {
      throw new TelegramWebhookApiError("telegram_api_invalid_response");
    }
    const userId = (connection.user as Record<string, unknown>).id as number;
    const rights = connection.rights as Record<string, unknown> | undefined;
    const canReadMessages = rights?.can_read_messages;
    const canReply = rights?.can_reply;
    if ((canReadMessages !== undefined && typeof canReadMessages !== "boolean") ||
        (canReply !== undefined && typeof canReply !== "boolean")) {
      throw new TelegramWebhookApiError("telegram_api_invalid_response");
    }
    return {
      connectionMatches: true,
      remoteOwnerMatchesSession: String(userId) === expectedTelegramUserId,
      enabled: connection.is_enabled,
      // Bot API fields in BusinessBotRights are optional and only true values
      // may be present. An omitted field therefore means the permission is off.
      canReadMessages: canReadMessages === true,
      canReply: canReply === true
    };
  }

  async function register(): Promise<TelegramWebhookStatus> {
    if (!configured || options.webhookUrl === undefined || options.webhookSecret === undefined) {
      throw new TelegramWebhookConfigurationError();
    }
    const current = await inspectRemote();
    if (current.url.length > 0 && current.url !== options.webhookUrl) {
      throw new TelegramWebhookConflictError();
    }

    await call<boolean>("setWebhook", {
      url: options.webhookUrl,
      secret_token: options.webhookSecret,
      allowed_updates: TELEGRAM_BUSINESS_WEBHOOK_UPDATES,
      drop_pending_updates: false
    });
    const result = await status();
    if (!result.registered || !result.businessUpdatesEnabled) {
      throw new TelegramWebhookApiError("telegram_webhook_state_mismatch");
    }
    return result;
  }

  async function unregister(): Promise<TelegramWebhookStatus> {
    if (!inspectable || options.webhookUrl === undefined) throw new TelegramWebhookConfigurationError();
    const current = await inspectRemote();
    if (current.url.length > 0 && current.url !== options.webhookUrl) {
      throw new TelegramWebhookConflictError();
    }
    if (current.url === options.webhookUrl) {
      const removed = await call<boolean>("deleteWebhook", { drop_pending_updates: false });
      if (removed !== true) throw new TelegramWebhookApiError("telegram_webhook_state_mismatch");
    }
    const result = await status();
    if (result.registered) throw new TelegramWebhookApiError("telegram_webhook_state_mismatch");
    if (result.conflict) throw new TelegramWebhookConflictError();
    return result;
  }

  return { configured, status, businessConnection, register, unregister };
}
