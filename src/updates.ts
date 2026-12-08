import { TenantRegistry } from "./tenant-registry.ts";

type JsonRecord = Record<string, unknown>;

export type UpdateOutcome =
  | { status: "accepted"; eventType: string; tenantId: string; updateId: number }
  | { status: "duplicate"; updateId: number }
  | { status: "ignored" }
  | { status: "invalid" };

export class MemoryUpdateDeduplicator {
  private readonly seen = new Set<number>();
  private readonly order: number[] = [];
  private readonly capacity: number;

  constructor(capacity = 10_000) {
    if (!Number.isInteger(capacity) || capacity < 1) {
      throw new Error("Deduplicator capacity must be a positive integer");
    }
    this.capacity = capacity;
  }

  mark(updateId: number): boolean {
    if (this.seen.has(updateId)) {
      return false;
    }

    this.seen.add(updateId);
    this.order.push(updateId);
    if (this.order.length > this.capacity) {
      const oldest = this.order.shift();
      if (oldest !== undefined) {
        this.seen.delete(oldest);
      }
    }
    return true;
  }
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 128;
}

interface EventDetails {
  eventType: string;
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
export function processTelegramUpdate(
  rawUpdate: unknown,
  tenants: TenantRegistry,
  deduplicator: MemoryUpdateDeduplicator
): UpdateOutcome {
  if (!isRecord(rawUpdate) || typeof rawUpdate.update_id !== "number" ||
      !Number.isSafeInteger(rawUpdate.update_id) || rawUpdate.update_id < 0) {
    return { status: "invalid" };
  }

  const details = getEventDetails(rawUpdate);
  if (details === "invalid") {
    return { status: "invalid" };
  }
  if (details === "ignored") {
    return { status: "ignored" };
  }

  const updateId = Number(rawUpdate.update_id);
  if (!deduplicator.mark(updateId)) {
    return { status: "duplicate", updateId };
  }

  let tenantId = tenants.tenantForConnection(details.connectionId);
  if (details.connectionUpdate !== undefined) {
    const mapped = details.connectionUpdate.enabled
      ? tenants.connect(details.connectionId, details.connectionUpdate.ownerId)
      : tenants.disconnect(details.connectionId, details.connectionUpdate.ownerId);
    if (!mapped) {
      return { status: "ignored" };
    }
    if (details.connectionUpdate.enabled) {
      tenantId = tenants.tenantForConnection(details.connectionId);
    }
  }

  if (tenantId === undefined) {
    return { status: "ignored" };
  }

  return { status: "accepted", eventType: details.eventType, tenantId, updateId };
}
