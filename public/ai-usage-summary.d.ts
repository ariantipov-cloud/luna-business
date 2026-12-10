export interface AiUsageSummaryInput {
  configured?: boolean;
  unavailable?: boolean;
  spentUsd?: string | null;
  reservedUsd?: string | null;
  monthlyLimitUsd?: string | null;
}

export function formatAiUsageSummary(usage: AiUsageSummaryInput | null | undefined): string;
