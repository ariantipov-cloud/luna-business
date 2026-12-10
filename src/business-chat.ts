import { createHmac } from "node:crypto";
import type { BusinessChatBookingStatus } from "./assistant.ts";
import { isValidTelegramBusinessConnectionId } from "./telegram-identifiers.ts";

export const BUSINESS_CHAT_AI_CONSENT_VERSION = "telegram-chat-ai-v3";
export type BusinessChatAiProvider = "openai" | "xai";
export type BusinessChatAiConsentCommand =
  | { type: "opt_in"; provider: BusinessChatAiProvider }
  | { type: "opt_out" };

export interface BusinessChatAiConsentRecord {
  connectionId: string;
  chatHash: string;
  clientLabel: string;
  provider: BusinessChatAiProvider;
  grantedAt: string;
  grantedMessageId: number;
  expiresAt: string;
}

export interface BusinessChatAiSuggestionInput {
  connectionId: string;
  chatHash: string;
  sourceFingerprint: string;
  clientLabel: string;
  provider: BusinessChatAiProvider;
  sourceMessageId: number;
  createdAtSeconds: number;
  expiresAt: string;
}

export interface BusinessChatAiSuggestionRecord extends Omit<BusinessChatAiSuggestionInput, "sourceFingerprint"> {
  suggestionId: string;
  sourceFingerprint: string | null;
  sourceState: "current" | "stale";
  status: "pending" | "ready" | "unavailable";
  serviceRequest: string | null;
  agreedPrice: string | null;
  bookingStatus: BusinessChatBookingStatus | null;
  createdAt: string;
}

export interface TelegramBusinessMessageEvent {
  type: "new" | "edited";
  connectionId: string;
  chatId: number;
  messageId: number;
  senderId?: number;
  senderIsBot: boolean;
  clientLabel: string;
  text?: string;
}

export interface TelegramBusinessDeletedMessagesEvent {
  type: "deleted";
  connectionId: string;
  chatId: number;
  messageIds: number[];
}

export type TelegramBusinessChatEvent = TelegramBusinessMessageEvent | TelegramBusinessDeletedMessagesEvent;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function positiveSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function cleanLabel(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]/gu, " ").replace(/\s+/gu, " ").trim().slice(0, 100);
}

function readMessage(value: unknown, type: "new" | "edited"): TelegramBusinessMessageEvent | undefined {
  if (!isRecord(value) || !isValidTelegramBusinessConnectionId(value.business_connection_id) ||
      !isRecord(value.chat) || value.chat.type !== "private" || !positiveSafeInteger(value.chat.id) ||
      !positiveSafeInteger(value.message_id)) return undefined;
  const sender = isRecord(value.from) ? value.from : undefined;
  const senderId = positiveSafeInteger(sender?.id) ? sender.id : undefined;
  const senderIsBot = sender?.is_bot === true;
  const clientLabel = cleanLabel([
    typeof sender?.first_name === "string" ? sender.first_name : "",
    typeof sender?.last_name === "string" ? sender.last_name : ""
  ].filter(Boolean).join(" ")) || "Telegram client";
  const text = typeof value.text === "string" && value.text.length <= 4_000 ? value.text : undefined;
  return {
    type,
    connectionId: value.business_connection_id,
    chatId: value.chat.id,
    messageId: value.message_id,
    ...(senderId === undefined ? {} : { senderId }),
    senderIsBot,
    clientLabel,
    ...(type === "new" && text !== undefined ? { text } : {})
  };
}

export function parseTelegramBusinessChatEvent(update: unknown): TelegramBusinessChatEvent | undefined {
  if (!isRecord(update)) return undefined;
  if (update.business_message !== undefined) return readMessage(update.business_message, "new");
  if (update.edited_business_message !== undefined) return readMessage(update.edited_business_message, "edited");
  const deleted = update.deleted_business_messages;
  if (!isRecord(deleted) || !isValidTelegramBusinessConnectionId(deleted.business_connection_id) ||
      !isRecord(deleted.chat) || deleted.chat.type !== "private" || !positiveSafeInteger(deleted.chat.id) ||
      !Array.isArray(deleted.message_ids) || deleted.message_ids.length === 0 ||
      deleted.message_ids.length > 100 || !deleted.message_ids.every(positiveSafeInteger)) return undefined;
  return {
    type: "deleted",
    connectionId: deleted.business_connection_id,
    chatId: deleted.chat.id,
    messageIds: deleted.message_ids
  };
}

export function parseBusinessChatAiConsentCommand(text: string): BusinessChatAiConsentCommand | undefined {
  const command = text.normalize("NFKC").trim().toLocaleUpperCase("en-US");
  if (command === "#LUNA_AI_YES_OPENAI") return { type: "opt_in", provider: "openai" };
  if (command === "#LUNA_AI_YES_GROK") return { type: "opt_in", provider: "xai" };
  if (command === "#LUNA_AI_STOP") return { type: "opt_out" };
  return undefined;
}

export function hashBusinessChatId(
  workspaceId: string,
  connectionId: string,
  chatId: number,
  hashSecret: string
): string {
  return createHmac("sha256", hashSecret)
    .update(JSON.stringify({ workspaceId, connectionId, chatId }))
    .digest("hex");
}

/** Creates a private, stable identity for one Telegram Business message. */
export function businessChatAiIdempotencyKey(
  chatHash: string,
  messageId: number,
  hashSecret: string
): string | undefined {
  if (!/^[a-f0-9]{64}$/.test(chatHash) || !Number.isSafeInteger(messageId) || messageId < 1 ||
      hashSecret.length === 0) return undefined;
  const messageIdentity = createHmac("sha256", hashSecret)
    .update(JSON.stringify({ purpose: "telegram-business-chat-ai-idempotency-v1", chatHash, messageId }))
    .digest("hex");
  return `telegram:business-chat:v1:${messageIdentity}`;
}

/** Stores a keyed fingerprint of an opted-in source message, never its text. */
export function fingerprintBusinessChatAiMessage(
  workspaceId: string,
  connectionId: string,
  chatHash: string,
  messageId: number,
  text: string,
  hashSecret: string
): string | undefined {
  if (workspaceId.length === 0 || !isValidTelegramBusinessConnectionId(connectionId) ||
      !/^[a-f0-9]{64}$/.test(chatHash) || !Number.isSafeInteger(messageId) || messageId < 1 ||
      text.length === 0 || text.length > 4_000 || hashSecret.length === 0) return undefined;
  return createHmac("sha256", hashSecret)
    .update(JSON.stringify({ workspaceId, connectionId, chatHash, messageId, text }))
    .digest("hex");
}

export function businessChatAiConsentExpiry(nowSeconds: number): string | undefined {
  if (!Number.isSafeInteger(nowSeconds) || nowSeconds < 0) return undefined;
  const date = new Date(nowSeconds * 1_000);
  if (!Number.isFinite(date.getTime())) return undefined;
  const year = date.getUTCFullYear() + 1;
  const month = date.getUTCMonth();
  const day = date.getUTCDate();
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  date.setUTCFullYear(year, month, Math.min(day, lastDay));
  return date.toISOString();
}

export function businessChatAiConsentNotice(
  provider: BusinessChatAiProvider,
  language: "ru" | "en"
): { version: string; provider: BusinessChatAiProvider; text: string } {
  const providerName = provider === "openai" ? "OpenAI" : "xAI (Grok)";
  const command = provider === "openai" ? "#LUNA_AI_YES_OPENAI" : "#LUNA_AI_YES_GROK";
  const providerDataNotice = language === "ru"
    ? provider === "openai"
      ? "LUNA передаёт запрос OpenAI с настройкой store:false, чтобы не сохранять ответ для повторного получения через API. При стандартных настройках журналы безопасности OpenAI могут включать запрос и ответ и хранить их до 30 дней; отдельно одобренные OpenAI настройки хранения могут это изменить. Подробнее: https://developers.openai.com/api/docs/guides/your-data."
      : "LUNA передаёт запрос xAI с настройкой store:false, чтобы отключить сохранение запроса и ответа для повторного получения через API. Документация xAI указывает хранение Responses до 30 дней как значение по умолчанию; store:false отключает это сохранение, но не гарантирует отсутствие иной обработки или журналов по правилам провайдера. Подробнее: https://docs.x.ai/developers/rest-api-reference/inference/responses."
    : provider === "openai"
      ? "LUNA sends the OpenAI request with store:false to disable saving the response for later API retrieval. Under standard OpenAI settings, abuse-monitoring logs may include prompts and responses and retain them for up to 30 days; separately approved OpenAI retention controls may change this. Details: https://developers.openai.com/api/docs/guides/your-data."
      : "LUNA sends the xAI request with store:false to disable saving the input and response for later API retrieval. xAI documents 30-day Responses storage as the default; store:false disables that storage, but does not guarantee there is no other processing or logging under provider policies. Details: https://docs.x.ai/developers/rest-api-reference/inference/responses.";
  const text = language === "ru"
    ? `Если вы согласны: после вашей команды opt-in только новые текстовые сообщения будут передаваться только выбранному AI-провайдеру (${providerName}), чтобы выделить запрос на услугу, явно согласованную цену и статус записи. Старые сообщения не анализируются, даже если Telegram доставит их позже или не по порядку. Передавайте только то, что готовы сообщить этому провайдеру. ${providerDataNotice} Исходный текст LUNA не сохраняет; LUNA хранит отображаемое имя Telegram и краткую AI-подсказку для владельца до 12 месяцев. Подсказку проверяет владелец вручную: LUNA не отвечает и не меняет запись автоматически. Чтобы согласиться, отправьте в этот чат ровно ${command}. Согласие действует до 12 месяцев; отозвать его можно в любое время сообщением #LUNA_AI_STOP.`
    : `If you agree: after your opt-in command, only new text messages will be shared only with the selected AI provider (${providerName}) to identify a service request, an explicitly agreed price, and booking status. Older messages will not be analyzed, even if Telegram delivers them later or out of order. Only share information you are comfortable sending to this provider. ${providerDataNotice} LUNA does not store the original message text; it stores your Telegram display name and a short AI suggestion for the owner for up to 12 months. The owner reviews every suggestion manually. LUNA does not reply or change bookings automatically. To opt in, send exactly ${command} in this chat. Consent lasts for up to 12 months and can be withdrawn any time by sending #LUNA_AI_STOP.`;
  return { version: BUSINESS_CHAT_AI_CONSENT_VERSION, provider, text };
}
