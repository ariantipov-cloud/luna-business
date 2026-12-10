import type { AppointmentCalendarPeriod } from "./appointments.ts";
import {
  createOwnerAssistantFacts,
  type OwnerAssistantFacts,
  type OwnerAssistantIntent
} from "./assistant.ts";
import type { OwnerSession, TenantRepository } from "./repository.ts";

export type OwnerAssistantContextRepository = Pick<
  TenantRepository,
  "listServices" | "summarizeAppointments" | "summarizeLedgerEntries"
>;

/**
 * Selects the smallest approved context for one owner question.
 * The workspace comes only from the server-authenticated owner session.
 * Extend the allowlist here when a new domain is approved for AI context.
 */
export async function selectOwnerAssistantContext(
  repository: OwnerAssistantContextRepository,
  session: OwnerSession,
  intent: OwnerAssistantIntent,
  period?: AppointmentCalendarPeriod
): Promise<OwnerAssistantFacts> {
  if (intent === "services") {
    return createOwnerAssistantFacts("services", await repository.listServices(session.workspaceId));
  }
  if (period === undefined) throw new Error("owner_assistant_context_period_required");
  if (intent === "ledger_summary") {
    const summaries = await repository.summarizeLedgerEntries(session.workspaceId, period);
    return createOwnerAssistantFacts("ledger_summary", [], period, summaries);
  }
  const summaries = await repository.summarizeAppointments(session.workspaceId, period);
  return createOwnerAssistantFacts("calendar_summary", [], period, [], summaries);
}
