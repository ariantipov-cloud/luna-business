import { createHash } from "node:crypto";
import type {
  AiUsageEstimate,
  AiUsageEstimateInput,
  AiUsageBudgetController,
  AiUsageCall,
  AiUsageReservation
} from "../src/ai-usage.ts";

export interface FakeAiUsageBudgetController extends AiUsageBudgetController {
  reservations: AiUsageCall[];
  completed: Array<{ requestId: string; inputTokens: number; outputTokens: number }>;
  cancelled: string[];
  uncertain: string[];
}

export function syntheticAiUsageController(): FakeAiUsageBudgetController {
  const estimate = (input: AiUsageEstimateInput): AiUsageEstimate => {
    const reservedMicroUsd = String(100_000 + Buffer.byteLength(input.requestBody, "utf8") * 2);
    const quoteHash = createHash("sha256").update(JSON.stringify({
      provider: input.provider,
      model: input.model,
      requestBodyHash: createHash("sha256").update(input.requestBody).digest("hex"),
      maxOutputTokens: input.maxOutputTokens
    })).digest("hex");
    return {
      provider: input.provider,
      model: input.model,
      estimatedInputTokens: Buffer.byteLength(input.requestBody, "utf8") + 512,
      maxOutputTokens: input.maxOutputTokens,
      reservedMicroUsd,
      quoteHash
    };
  };
  const controller: FakeAiUsageBudgetController = {
    reservations: [],
    completed: [],
    cancelled: [],
    uncertain: [],
    configuredFor: () => true,
    estimate,
    reserve: async (call) => {
      controller.reservations.push(call);
      const price = {
        model: call.model,
        inputMicroUsdPerMillionTokens: 2_000_000n,
        outputMicroUsdPerMillionTokens: 8_000_000n,
        fixedMicroUsdPerRequest: 0n,
        possiblePolicyViolationFeeMicroUsd: call.provider === "xai" ? 50_000n : 0n
      };
      return {
        requestId: `synthetic-${controller.reservations.length}`,
        periodStart: "2026-12-01",
        reservedMicroUsd: BigInt(estimate(call).reservedMicroUsd),
        price
      } satisfies AiUsageReservation;
    },
    complete: async (reservation, usage) => {
      controller.completed.push({ requestId: reservation.requestId, ...usage });
    },
    cancel: async (reservation) => {
      controller.cancelled.push(reservation.requestId);
    },
    markUncertain: async (reservation) => {
      controller.uncertain.push(reservation.requestId);
    },
    workspaceSummary: async () => ({
      configured: true,
      periodStart: "2026-12-01",
      monthlyLimitUsd: "10.000000",
      spentUsd: "0.000000",
      reservedUsd: "0.000000",
      requestCount: 0
    })
  };
  return controller;
}

export function syntheticAiCallContext(
  feature: AiUsageCall["feature"],
  idempotencyKey: string,
  workspaceId = "tenant_synthetic_ai"
): { workspaceId: string; idempotencyKey: string; feature: AiUsageCall["feature"] } {
  return { workspaceId, idempotencyKey, feature };
}
