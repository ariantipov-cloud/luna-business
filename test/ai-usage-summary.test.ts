import assert from "node:assert/strict";
import test from "node:test";
import { formatAiUsageSummary } from "../public/ai-usage-summary.js";

test("AI usage summary shows the shared workspace total and clarifies that invoices may differ", () => {
  const message = formatAiUsageSummary({
    configured: true,
    spentUsd: "0.024555",
    reservedUsd: "0.000870",
    monthlyLimitUsd: "5.000000"
  });

  assert.match(message, /workspace this month: \$0\.024555/);
  assert.match(message, /\$0\.000870 is reserved/);
  assert.match(message, /\$5\.000000 monthly workspace limit/);
  assert.match(message, /Provider invoices may differ/);
});

test("AI usage summary fails closed when accounting is unavailable", () => {
  const message = formatAiUsageSummary({ configured: false, unavailable: true });

  assert.match(message, /paid AI requests are blocked/);
  assert.doesNotMatch(message, /\$[0-9]/);
});

test("AI usage summary does not render malformed or incomplete money values", () => {
  const message = formatAiUsageSummary({
    configured: true,
    spentUsd: "not-a-number",
    reservedUsd: "0.000000",
    monthlyLimitUsd: "5.000000"
  });

  assert.match(message, /not configured/);
  assert.doesNotMatch(message, /not-a-number/);
});
