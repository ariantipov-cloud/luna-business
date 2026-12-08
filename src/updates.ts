import type { TelegramEventType, TenantRepository } from "./repository.ts";

type JsonRecord = Record<string, unknown>;

export type UpdateOutcome =
  | { status: "accepted"; eventType: string; tenantId: string; updateId: number }
  | { status: "duplicate"; updateId: number }
  | { status: "ignored" }
  | { status: "invalid" };

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 128;
}

interface EventDetails {
  eventType: TelegramEventType;
  connectionId: string;
  connectionUpdate?: { ownerId: string; enabled: boolean };
}

function getEventDetails(update: JsonRecord): EventDetails | "ignored" | "invalid" {
  if (isRecord(update.business_connection)) {
    const connection = update.business_connection;
    if (!nonEmptyString(connection.id) || !isRecord(connection.user) ||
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
      if (!isRecord(update[eventType]) || !nonEmptyString(update[eventType].business_connection_id)) {
        return "invalid";
      }
      return { eventType, connectionId: update[eventType].business_connection_id };
    }
  }

  if (update.deleted_business_messages !== undefined) {
    if (!isRecord(update.deleted_business_messages) ||
        !nonEmptyString(update.deleted_business_messages.business_connection_id)) {
      return "invalid";
    }
    return {
      eventType: "deleted_business_messages",
      connectionId: update.deleted_business_messages.business_connection_id
    };
  }

  return "ignored";
}

/** Routes only event metadata; message text and media are never retained. */
export async function processTelegramUpdate(
  rawUpdate: unknown,
  repository: TenantRepository
): Promise<UpdateOutcome> {
  if (!isRecord(rawUpdate) || typeof rawUpdate.update_id !== "number" ||
      !Number.isSafeInteger(rawUpdate.update_id) || rawUpdate.update_id < 0) {
    return { status: "invalid" };
  }

  const details = getEventDetails(rawUpdate);
  if (details === "invalid") return { status: "invalid" };
  if (details === "ignored") return { status: "ignored" };

  const updateId = rawUpdate.update_id;
  return repository.transaction(async (transaction) => {
    if (!await transaction.claimProcessedUpdate(updateId, details.eventType, details.connectionId)) {
      return { status: "duplicate", updateId };
    }

    let tenantId: string | undefined;
    if (details.connectionUpdate !== undefined) {
      tenantId = details.connectionUpdate.enabled
        ? await transaction.enableConnection(details.connectionId, details.connectionUpdate.ownerId)
        : await transaction.disableConnection(details.connectionId, details.connectionUpdate.ownerId);
    } else {
      tenantId = await transaction.tenantForEnabledConnection(details.connectionId);
    }

    if (tenantId === undefined) {
      await transaction.forgetProcessedUpdate(updateId);
      return { status: "ignored" };
    }

    return { status: "accepted", eventType: details.eventType, tenantId, updateId };
  });
}
