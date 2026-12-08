import { createHmac, timingSafeEqual } from "node:crypto";

export type InitDataValidation =
  | { valid: true; telegramUserId: string; authDate: number }
  | { valid: false; reason: string };

export interface InitDataValidationOptions {
  nowSeconds?: number;
  maxAgeSeconds?: number;
  futureSkewSeconds?: number;
}

const MAX_INIT_DATA_LENGTH = 16_384;
const DEFAULT_MAX_AGE_SECONDS = 300;
const DEFAULT_FUTURE_SKEW_SECONDS = 30;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function reject(reason: string): InitDataValidation {
  return { valid: false, reason };
}

/** Validates Telegram.WebApp.initData using Telegram's bot-token HMAC scheme. */
export function validateTelegramInitData(
  rawInitData: unknown,
  botToken: string,
  options: InitDataValidationOptions = {}
): InitDataValidation {
  if (typeof rawInitData !== "string" || rawInitData.length === 0 || rawInitData.length > MAX_INIT_DATA_LENGTH) {
    return reject("invalid_input");
  }
  if (botToken.length === 0) {
    return reject("missing_bot_token");
  }

  const params = new URLSearchParams(rawInitData);
  const fields = new Map<string, string>();
  for (const [key, value] of params) {
    if (fields.has(key)) {
      return reject("duplicate_field");
    }
    fields.set(key, value);
  }

  const suppliedHash = fields.get("hash");
  const authDateValue = fields.get("auth_date");
  const userValue = fields.get("user");
  if (suppliedHash === undefined || !/^[a-fA-F0-9]{64}$/.test(suppliedHash)) {
    return reject("invalid_hash");
  }
  if (authDateValue === undefined || !/^[0-9]+$/.test(authDateValue)) {
    return reject("invalid_auth_date");
  }

  const authDate = Number(authDateValue);
  const nowSeconds = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const maxAgeSeconds = options.maxAgeSeconds ?? DEFAULT_MAX_AGE_SECONDS;
  const futureSkewSeconds = options.futureSkewSeconds ?? DEFAULT_FUTURE_SKEW_SECONDS;
  if (!Number.isSafeInteger(authDate) || !Number.isFinite(nowSeconds) || !Number.isFinite(maxAgeSeconds) || maxAgeSeconds < 0) {
    return reject("invalid_auth_date");
  }
  if (authDate > nowSeconds + futureSkewSeconds || nowSeconds - authDate > maxAgeSeconds) {
    return reject("expired_auth_data");
  }

  if (userValue === undefined) {
    return reject("missing_user");
  }

  let parsedUser: unknown;
  try {
    parsedUser = JSON.parse(userValue) as unknown;
  } catch {
    return reject("invalid_user");
  }
  if (!isRecord(parsedUser) || typeof parsedUser.id !== "number" ||
      !Number.isSafeInteger(parsedUser.id) || parsedUser.id < 1) {
    return reject("invalid_user");
  }

  const dataCheckString = [...fields.entries()]
    .filter(([key]) => key !== "hash")
    .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
  const secretKey = createHmac("sha256", "WebAppData").update(botToken).digest();
  const expectedHash = createHmac("sha256", secretKey).update(dataCheckString).digest();
  const actualHash = Buffer.from(suppliedHash, "hex");
  if (actualHash.length !== expectedHash.length || !timingSafeEqual(actualHash, expectedHash)) {
    return reject("invalid_signature");
  }

  return { valid: true, telegramUserId: String(parsedUser.id), authDate };
}
