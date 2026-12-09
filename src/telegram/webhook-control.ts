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
  constructor() {
    super("Telegram webhook API request failed");
  }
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

  async function call<T>(method: "getWebhookInfo" | "setWebhook" | "deleteWebhook", parameters?: object): Promise<T> {
    if (!inspectable || options.botToken === undefined || (method === "setWebhook" && !configured)) {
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
      throw new TelegramWebhookApiError();
    }

    let text: string;
    try {
      text = await response.text();
    } catch {
      throw new TelegramWebhookApiError();
    }
    if (!response.ok || text.length > 32_768) throw new TelegramWebhookApiError();

    let envelope: TelegramApiEnvelope<T>;
    try {
      envelope = JSON.parse(text) as TelegramApiEnvelope<T>;
    } catch {
      throw new TelegramWebhookApiError();
    }
    if (typeof envelope !== "object" || envelope === null || envelope.ok !== true || !("result" in envelope)) {
      throw new TelegramWebhookApiError();
    }
    return envelope.result as T;
  }

  async function inspectRemote(): Promise<{ url: string; info: TelegramWebhookInfo }> {
    if (!inspectable || options.webhookUrl === undefined) throw new TelegramWebhookConfigurationError();
    const info = await call<TelegramWebhookInfo>("getWebhookInfo");
    if (!isWebhookInfo(info) || typeof info.url !== "string") throw new TelegramWebhookApiError();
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
    if (!result.registered || !result.businessUpdatesEnabled) throw new TelegramWebhookApiError();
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
      if (removed !== true) throw new TelegramWebhookApiError();
    }
    const result = await status();
    if (result.registered) throw new TelegramWebhookApiError();
    if (result.conflict) throw new TelegramWebhookConflictError();
    return result;
  }

  return { configured, status, register, unregister };
}
