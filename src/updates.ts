import type { TelegramEventType, TenantRepository } from "./repository.ts";
import { isValidTelegramBusinessConnectionId } from "./telegram-identifiers.ts";
import {
  businessChatAiConsentExpiry,
  fingerprintBusinessChatAiMessage,
  hashBusinessChatId,
  parseBusinessChatAiConsentCommand,
  parseTelegramBusinessChatEvent,
  type BusinessChatAiProvider
} from "./business-chat.ts";

type JsonRecord = Record<string, unknown>;

export type UpdateOutcome =
  | {
      status: "accepted";
      eventType: string;
      tenantId: string;
      updateId: number;
      connectionDiagnostic?: TelegramBusinessConnectionDiagnostic;
      businessMessageDiagnostic?: TelegramBusinessMessageDiagnostic;
      aiMessage?: {
        connectionId: string;
        chatHash: string;
        suggestionId: string;
        sourceMessageId: number;
        provider: BusinessChatAiProvider;
        messageText: string;
      };
    }
  | { status: "duplicate"; updateId: number; businessMessageDiagnostic?: TelegramBusinessMessageDiagnostic }
  | {
      status: "ignored";
      connectionDiagnostic?: TelegramBusinessConnectionDiagnostic;
      businessMessageDiagnostic?: TelegramBusinessMessageDiagnostic;
    }
  | { status: "invalid" };

export type TelegramBusinessConnectionDiagnostic = {
  result: "enabled" | "disabled" | "unmapped" | "stale";
};

export type TelegramBusinessMessageDiagnostic = {
  result: "received" | "unmapped_or_disabled" | "duplicate" | "consent_required" |
    "provider_unavailable" | "suggestion_ready" | "suggestion_unavailable";
};

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

interface EventDetails {
  eventType: TelegramEventType;
  connectionId: string;
  connectionUpdate?: { ownerId: string; enabled: boolean };
}

export interface TelegramUpdateProcessingOptions {
  nowSeconds: number;
  chatHashSecret: string;
  aiReadyProviders: readonly BusinessChatAiProvider[];
}

function getEventDetails(update: JsonRecord): EventDetails | "ignored" | "invalid" {
  if (isRecord(update.business_connection)) {
    const connection = update.business_connection;
    if (!isValidTelegramBusinessConnectionId(connection.id) || !isRecord(connection.user) ||
        typeof connection.user.id !== "number" || !Number.isSafeInteger(connection.user.id) || connection.user.id < 1 ||
        typeof connection.is_enabled !== "boolean") {
      return "invalid";
    }
    return {
      eventType: "business_connection",
      connectionId: connection.id,
      connectionUpdate: { ownerId: String(connection.user.id), enabled: connection.is_enabled }
    };
  }

  for (const eventType of ["business_message", "edited_business_message"] as const) {
    if (update[eventType] !== undefined) {
      if (!isRecord(update[eventType]) ||
          !isValidTelegramBusinessConnectionId(update[eventType].business_connection_id)) {
        return "invalid";
      }
      return { eventType, connectionId: update[eventType].business_connection_id };
    }
  }

  if (update.deleted_business_messages !== undefined) {
    if (!isRecord(update.deleted_business_messages) ||
        !isValidTelegramBusinessConnectionId(update.deleted_business_messages.business_connection_id)) {
      return "invalid";
    }
    return {
      eventType: "deleted_business_messages",
      connectionId: update.deleted_business_messages.business_connection_id
    };
  }

  return "ignored";
}

/** Keeps message text transient; only an opted-in live AI request may consume it. */
export async function processTelegramUpdate(
  rawUpdate: unknown,
  repository: TenantRepository,
  options: TelegramUpdateProcessingOptions = {
    nowSeconds: Math.floor(Date.now() / 1_000),
    chatHashSecret: "",
    aiReadyProviders: []
  }
): Promise<UpdateOutcome> {
  if (!isRecord(rawUpdate) || typeof rawUpdate.update_id !== "number" ||
      !Number.isSafeInteger(rawUpdate.update_id) || rawUpdate.update_id < 0) {
    return { status: "invalid" };
  }

  const details = getEventDetails(rawUpdate);
  if (details === "invalid") return { status: "invalid" };
  if (details === "ignored") return { status: "ignored" };

  const updateId = rawUpdate.update_id;
  const chatEvent = parseTelegramBusinessChatEvent(rawUpdate);
  return repository.transaction(async (transaction) => {
    if (!await transaction.claimProcessedUpdate(updateId, details.eventType, details.connectionId)) {
      return {
        status: "duplicate",
        updateId,
        ...(details.eventType === "business_message" ? { businessMessageDiagnostic: { result: "duplicate" } } : {})
      };
    }

    let tenantId: string | undefined;
    let connectionDiagnostic: TelegramBusinessConnectionDiagnostic | undefined;
    if (details.connectionUpdate !== undefined) {
      const connectionUpdate = await transaction.applyBusinessConnectionUpdate(
        details.connectionId,
        details.connectionUpdate.ownerId,
        details.connectionUpdate.enabled,
        updateId,
        options.nowSeconds
      );
      if (connectionUpdate !== undefined && !connectionUpdate.applied) {
        return { status: "ignored", connectionDiagnostic: { result: "stale" } };
      }
      tenantId = connectionUpdate?.workspaceId;
      connectionDiagnostic = connectionUpdate === undefined
        ? { result: "unmapped" }
        : { result: details.connectionUpdate.enabled ? "enabled" : "disabled" };
    } else {
      tenantId = await transaction.tenantForEnabledConnection(details.connectionId);
    }

    if (tenantId === undefined) {
      await transaction.forgetProcessedUpdate(updateId);
      const businessMessageDiagnostic = details.eventType === "business_message" &&
          chatEvent?.type === "new" && chatEvent.senderId !== undefined && !chatEvent.senderIsBot &&
          chatEvent.text !== undefined
        ? { result: "unmapped_or_disabled" as const }
        : undefined;
      return {
        status: "ignored",
        ...(connectionDiagnostic === undefined ? {} : { connectionDiagnostic }),
        ...(businessMessageDiagnostic === undefined ? {} : { businessMessageDiagnostic })
      };
    }

    let businessMessageDiagnostic: TelegramBusinessMessageDiagnostic | undefined;
    if (chatEvent !== undefined && chatEvent.connectionId === details.connectionId) {
      const chatHash = options.chatHashSecret.length === 0 ? undefined
        : hashBusinessChatId(tenantId, details.connectionId, chatEvent.chatId, options.chatHashSecret);
      if (chatHash !== undefined && chatEvent.type === "new" && details.eventType === "business_message" &&
          chatEvent.senderId !== undefined && !chatEvent.senderIsBot &&
          chatEvent.text !== undefined && chatEvent.text.length <= 4_000) {
        const ownerId = await transaction.ownerForEnabledConnection(details.connectionId);
        if (ownerId !== undefined && String(chatEvent.senderId) !== ownerId) {
          businessMessageDiagnostic = { result: "received" };
          const command = parseBusinessChatAiConsentCommand(chatEvent.text);
          if (command?.type === "opt_in") {
            const expiresAt = businessChatAiConsentExpiry(options.nowSeconds);
            const isCurrentCommand = await transaction.claimBusinessChatAiConsentCommand(
              tenantId, details.connectionId, chatHash, chatEvent.messageId, options.nowSeconds
            );
            if (expiresAt !== undefined && isCurrentCommand) {
              await transaction.grantBusinessChatAiConsent(tenantId, {
                connectionId: details.connectionId,
                chatHash,
                clientLabel: chatEvent.clientLabel,
                provider: command.provider,
                grantedAt: new Date(options.nowSeconds * 1_000).toISOString(),
                grantedMessageId: chatEvent.messageId,
                expiresAt
              });
            }
          } else if (command?.type === "opt_out") {
            const isCurrentCommand = await transaction.claimBusinessChatAiConsentCommand(
              tenantId, details.connectionId, chatHash, chatEvent.messageId, options.nowSeconds
            );
            if (isCurrentCommand) {
              await transaction.revokeBusinessChatAiConsent(tenantId, details.connectionId, chatHash);
            }
          } else if (options.aiReadyProviders.length === 0) {
            businessMessageDiagnostic = { result: "provider_unavailable" };
          } else {
            const consent = await transaction.activeBusinessChatAiConsent(
              tenantId, details.connectionId, chatHash, options.nowSeconds
            );
            if (consent === undefined) {
              businessMessageDiagnostic = { result: "consent_required" };
            } else if (!options.aiReadyProviders.includes(consent.provider)) {
              businessMessageDiagnostic = { result: "provider_unavailable" };
            } else if (chatEvent.messageId > consent.grantedMessageId) {
              const sourceCurrent = await transaction.claimBusinessChatAiMessage(
                tenantId, details.connectionId, chatHash, chatEvent.messageId, options.nowSeconds
              );
              if (!sourceCurrent) return { status: "accepted", eventType: details.eventType, tenantId, updateId };
              const sourceFingerprint = fingerprintBusinessChatAiMessage(
                tenantId, details.connectionId, chatHash, chatEvent.messageId, chatEvent.text,
                options.chatHashSecret
              );
              if (sourceFingerprint === undefined) {
                businessMessageDiagnostic = { result: "suggestion_unavailable" };
                return {
                  status: "accepted",
                  eventType: details.eventType,
                  tenantId,
                  updateId,
                  businessMessageDiagnostic
                };
              }
              const suggestionId = await transaction.createPendingBusinessChatAiSuggestion(tenantId, {
                connectionId: details.connectionId,
                chatHash,
                sourceFingerprint,
                clientLabel: chatEvent.clientLabel,
                provider: consent.provider,
                sourceMessageId: chatEvent.messageId,
                createdAtSeconds: options.nowSeconds,
                expiresAt: consent.expiresAt
              });
              if (suggestionId !== undefined) {
                return {
                  status: "accepted",
                  eventType: details.eventType,
                  tenantId,
                  updateId,
                  businessMessageDiagnostic,
                  aiMessage: {
                    connectionId: details.connectionId,
                    chatHash,
                    suggestionId,
                    sourceMessageId: chatEvent.messageId,
                    provider: consent.provider,
                    messageText: chatEvent.text
                  }
                };
              }
            }
          }
        }
      } else if (chatHash !== undefined && chatEvent.type === "edited") {
        await transaction.markBusinessChatAiSuggestionsStaleByMessages(
          tenantId, details.connectionId, chatHash, [chatEvent.messageId], options.nowSeconds
        );
      } else if (chatHash !== undefined && chatEvent.type === "deleted") {
        await transaction.markBusinessChatAiSuggestionsStaleByMessages(
          tenantId, details.connectionId, chatHash, chatEvent.messageIds, options.nowSeconds
        );
      }
    }

    return {
      status: "accepted",
      eventType: details.eventType,
      tenantId,
      updateId,
      ...(connectionDiagnostic === undefined ? {} : { connectionDiagnostic }),
      ...(businessMessageDiagnostic === undefined ? {} : { businessMessageDiagnostic })
    };
  });
}
