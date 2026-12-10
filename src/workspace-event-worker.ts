import { buildOwnerAttentionSummary } from "./owner-attention.ts";
import type { TenantRepository, WorkspaceEventRecord } from "./repository.ts";

const EVENT_BATCH_LIMIT = 20;
const EVENT_LEASE_SECONDS = 60;
const EVENT_POLL_INTERVAL_MILLISECONDS = 5_000;

async function refreshOwnerAttentionSnapshot(
  repository: TenantRepository,
  workspaceId: string,
  nowSeconds: number
): Promise<void> {
  const [bookingRequests, appointments, aiSuggestions, followUpContacts] = await Promise.all([
    repository.listPendingBookingRequests(workspaceId),
    repository.listAppointments(workspaceId),
    repository.listBusinessChatAiSuggestions(workspaceId, nowSeconds),
    repository.listFollowUpContacts(workspaceId, nowSeconds)
  ]);
  const summary = buildOwnerAttentionSummary({
    bookingRequests,
    appointments,
    aiSuggestions,
    followUpContacts,
    nowSeconds
  });
  await repository.saveOwnerAttentionSnapshot(workspaceId, summary);
}

/** Processes durable domain events into a count-only workspace snapshot. Reprocessing is safe. */
export async function processWorkspaceEventBatch(
  repository: TenantRepository,
  nowSeconds = Math.floor(Date.now() / 1_000),
  limit = EVENT_BATCH_LIMIT
): Promise<{ claimed: number; completed: number; retried: number; dead: number }> {
  const events = await repository.claimWorkspaceEvents(nowSeconds, limit, EVENT_LEASE_SECONDS);
  let completed = 0;
  let retried = 0;
  let dead = 0;
  for (const event of events) {
    if (await processWorkspaceEvent(repository, event, nowSeconds)) completed += 1;
    else {
      const outcome = await repository.retryWorkspaceEvent(
        event.workspaceId, event.eventId, nowSeconds, "handler_failed"
      );
      if (outcome === "dead") dead += 1;
      else if (outcome === "retry_scheduled") retried += 1;
    }
  }
  return { claimed: events.length, completed, retried, dead };
}

async function processWorkspaceEvent(
  repository: TenantRepository,
  event: WorkspaceEventRecord,
  nowSeconds: number
): Promise<boolean> {
  try {
    switch (event.eventType) {
      case "booking_request.created":
      case "appointment.confirmed":
      case "appointment.cancelled":
      case "appointment.completed":
        await refreshOwnerAttentionSnapshot(repository, event.workspaceId, nowSeconds);
        break;
      default:
        return false;
    }
    return await repository.completeWorkspaceEvent(event.workspaceId, event.eventId, nowSeconds);
  } catch {
    return false;
  }
}

/** Starts the recoverable in-process worker; callers should stop it on server close. */
export function startWorkspaceEventWorker(repository: TenantRepository): () => void {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      await processWorkspaceEventBatch(repository);
    } catch {
      process.stderr.write("LUNA workspace event worker failed\n");
    } finally {
      running = false;
    }
  };
  void run();
  const timer = setInterval(() => { void run(); }, EVENT_POLL_INTERVAL_MILLISECONDS);
  timer.unref();
  return () => clearInterval(timer);
}
