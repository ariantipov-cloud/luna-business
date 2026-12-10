const MONEY_PATTERN = /^(?:0|[1-9][0-9]{0,8})\.[0-9]{6}$/;

export function formatAiUsageSummary(usage) {
  if (usage?.unavailable === true) {
    return "LUNA cannot verify AI usage right now, so paid AI requests are blocked. Try refreshing later.";
  }

  if (usage?.configured !== true ||
      typeof usage.spentUsd !== "string" || !MONEY_PATTERN.test(usage.spentUsd) ||
      typeof usage.reservedUsd !== "string" || !MONEY_PATTERN.test(usage.reservedUsd) ||
      typeof usage.monthlyLimitUsd !== "string" || !MONEY_PATTERN.test(usage.monthlyLimitUsd)) {
    return "Monthly AI usage is not configured. Preview mode remains available; paid AI stays unavailable until pricing and limits are set.";
  }

  return "LUNA-tracked AI cost for this workspace this month: $" + usage.spentUsd +
    "; $" + usage.reservedUsd + " is reserved from the $" + usage.monthlyLimitUsd +
    " monthly workspace limit. Provider invoices may differ.";
}
