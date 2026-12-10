import { buildOwnerAttentionSummary } from "./owner-attention.ts";
import type { TenantRepository, TenantRepositorySession, WorkspaceEventRecord } from "./repository.ts";

const EVENT_BATCH_LIMIT = 20;
const EVENT_LEASE_SECONDS = 60;
const EVENT_POLL_INTERVAL_MILLISECONDS = 5_000;
// The production pool has 10 connections; this worker limits itself to four concurrent groups.
const EVENT_WORKSPACE_CONCURRENCY = 4;

async function refreshOwnerAttentionSnapshot(
  repository: TenantRepositorySession,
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
  limit = EVENT_BATCH_LIMIT,
  clockSeconds: () => number = () => Math.floor(Date.now() / 1_000)
): Promise<{ claimed: number; completed: number; retried: number; dead: number }> {
  const events = await repository.claimWorkspaceEvents(nowSeconds, limit, EVENT_LEASE_SECONDS);
  const eventsByWorkspace = new Map<string, WorkspaceEventRecord[]>();
  for (const event of events) {
    const workspaceEvents = eventsByWorkspace.get(event.workspaceId) ?? [];
    workspaceEvents.push(event);
    eventsByWorkspace.set(event.workspaceId, workspaceEvents);
  }

  const workspaceGroups = [...eventsByWorkspace.values()];
  const outcomes: Array<"completed" | "stale" | "retried" | "dead"> = [];
  let nextGroup = 0;
  const workers = Array.from(
    { length: Math.min(EVENT_WORKSPACE_CONCURRENCY, workspaceGroups.length) },
    async () => {
      while (nextGroup < workspaceGroups.length) {
        const group = workspaceGroups[nextGroup++];
        if (group === undefined) return;
        for (const event of group) {
          outcomes.push(await processWorkspaceEvent(repository, event, clockSeconds));
        }
      }
    }
  );
  await Promise.all(workers);
  return {
    claimed: events.length,
    completed: outcomes.filter((outcome) => outcome === "completed").length,
    retried: outcomes.filter((outcome) => outcome === "retried").length,
    dead: outcomes.filter((outcome) => outcome === "dead").length
  };
}

async function processWorkspaceEvent(
  repository: TenantRepository,
  event: WorkspaceEventRecord,
  clockSeconds: () => number
): Promise<"completed" | "stale" | "retried" | "dead"> {
  try {
    return await repository.processClaimedWorkspaceEvent(event, EVENT_LEASE_SECONDS, clockSeconds,
      async (session, nowSeconds) => {
        switch (event.eventType) {
          case "booking_request.created":
          case "appointment.confirmed":
          case "appointment.cancelled":
          case "appointment.completed":
            await refreshOwnerAttentionSnapshot(session, event.workspaceId, nowSeconds);
            break;
          default:
            throw new Error("Unsupported workspace event");
        }
      });
  } catch {
    const outcome = await repository.retryWorkspaceEvent(
      event.workspaceId, event.eventId, event.attempts, clockSeconds(), "handler_failed"
    );
    if (outcome === "dead") return "dead";
    if (outcome === "retry_scheduled") return "retried";
    return "stale";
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
