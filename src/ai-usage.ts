import { createHash, randomUUID } from "node:crypto";

export type AiUsageProvider = "openai" | "xai";
export type AiUsageFeature =
  | "marketing_campaign"
  | "marketing_ideas"
  | "owner_assistant"
  | "owner_availability"
  | "owner_ledger_entry"
  | "customer_message_draft"
  | "business_chat_extraction";

export interface AiProviderPrice {
  model: string;
  inputMicroUsdPerMillionTokens: bigint;
  outputMicroUsdPerMillionTokens: bigint;
  fixedMicroUsdPerRequest: bigint;
  possiblePolicyViolationFeeMicroUsd: bigint;
}

export interface AiUsagePolicy {
  globalMonthlyLimitMicroUsd: bigint;
  workspaceMonthlyLimitMicroUsd: bigint;
  providers: Record<AiUsageProvider, AiProviderPrice>;
  policyHash: string;
}

export interface AiUsageReservationInput {
  requestId: string;
  workspaceId: string;
  periodStart: string;
  idempotencyKeyHash: string;
  legacyIdempotencyKeyHash?: string;
  legacyIdempotencyValidAfter?: string;
  feature: AiUsageFeature;
  provider: AiUsageProvider;
  model: string;
  policyHash: string;
  globalMonthlyLimitMicroUsd: string;
  workspaceMonthlyLimitMicroUsd: string;
  reservedMicroUsd: string;
  estimatedInputTokens: number;
  maxOutputTokens: number;
  createdAt: string;
}

export type AiUsageReservationResult = "reserved" | "duplicate" | "budget_exceeded" | "policy_changed";

export interface AiUsageWorkspacePeriod {
  periodStart: string;
  spentMicroUsd: string;
  reservedMicroUsd: string;
  requestCount: number;
}

export interface AiUsageWorkspaceSummary {
  configured: boolean;
  periodStart: string;
  monthlyLimitUsd: string | null;
  spentUsd: string | null;
  reservedUsd: string | null;
  requestCount: number;
  unavailable?: boolean;
}

export interface AiUsageRepository {
  reserveAiUsage(input: AiUsageReservationInput): Promise<AiUsageReservationResult>;
  settleAiUsage(input: {
    requestId: string;
    actualMicroUsd: string;
    inputTokens: number;
    outputTokens: number;
    finalizedAt: string;
  }): Promise<void>;
  cancelAiUsageReservation(requestId: string, finalizedAt: string): Promise<void>;
  markAiUsageUncertain(requestId: string, finalizedAt: string): Promise<void>;
  workspaceAiUsageForPeriod(workspaceId: string, periodStart: string): Promise<AiUsageWorkspacePeriod>;
}

export interface AiUsageCall {
  workspaceId: string;
  idempotencyKey: string;
  legacyIdempotencyKey?: string;
  feature: AiUsageFeature;
  provider: AiUsageProvider;
  model: string;
  requestBody: string;
  maxOutputTokens: number;
}

export interface AiUsageEstimateInput {
  provider: AiUsageProvider;
  model: string;
  requestBody: string;
  maxOutputTokens: number;
}

export interface AiUsageEstimate {
  provider: AiUsageProvider;
  model: string;
  estimatedInputTokens: number;
  maxOutputTokens: number;
  reservedMicroUsd: string;
  quoteHash: string;
}

export interface AiUsageReservation {
  requestId: string;
  periodStart: string;
  reservedMicroUsd: bigint;
  price: AiProviderPrice;
}

export interface AiUsageBudgetController {
  configuredFor(provider: AiUsageProvider, model: string): boolean;
  estimate(input: AiUsageEstimateInput): AiUsageEstimate;
  reserve(call: AiUsageCall, now?: Date): Promise<AiUsageReservation>;
  complete(
    reservation: AiUsageReservation,
    usage: { inputTokens: number; outputTokens: number },
    now?: Date
  ): Promise<void>;
  cancel(reservation: AiUsageReservation, now?: Date): Promise<void>;
  markUncertain(reservation: AiUsageReservation, now?: Date): Promise<void>;
  workspaceSummary(workspaceId: string, now?: Date): Promise<AiUsageWorkspaceSummary>;
}

export type AiUsageErrorCode =
  | "not_configured"
  | "budget_exceeded"
  | "duplicate_request"
  | "policy_changed"
  | "usage_unavailable"
  | "input_too_large"
  | "invalid_idempotency_key";

export class AiUsageError extends Error {
  readonly code: AiUsageErrorCode;

  constructor(code: AiUsageErrorCode) {
    super(code);
    this.code = code;
    this.name = "AiUsageError";
  }
}

const USD_MICRO_SCALE = 1_000_000n;
const TOKEN_RATE_SCALE = 1_000_000n;
const XAI_POLICY_VIOLATION_FEE_MICRO_USD = 50_000n;
export const MAX_STANDARD_TIER_INPUT_TOKENS = 180_000;
const INPUT_FRAMING_TOKEN_RESERVE = 512;
const MAX_USD_WHOLE_DIGITS = 9;
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._:-]{12,128}$/;
export const LEGACY_AI_IDEMPOTENCY_COMPATIBILITY_SECONDS = 6 * 24 * 60 * 60;
const FEATURE_SET = new Set<AiUsageFeature>([
  "marketing_campaign",
  "marketing_ideas",
  "owner_assistant",
  "owner_availability",
  "owner_ledger_entry",
  "customer_message_draft",
  "business_chat_extraction"
]);

function parseUsdMicro(value: string | undefined, allowZero: boolean): bigint | undefined {
  if (value === undefined || value.length === 0) return undefined;
  const match = new RegExp(`^(0|[1-9][0-9]{0,${MAX_USD_WHOLE_DIGITS - 1}})(?:\\.([0-9]{1,6}))?$`).exec(value);
  if (match === null) return undefined;
  const whole = BigInt(match[1] ?? "0");
  const fraction = BigInt((match[2] ?? "").padEnd(6, "0") || "0");
  const result = whole * USD_MICRO_SCALE + fraction;
  return !allowZero && result === 0n ? undefined : result;
}

function hashPolicy(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function parseProviderPrice(
  environment: Record<string, string | undefined>,
  provider: AiUsageProvider,
  expectedModel: string
): AiProviderPrice | undefined {
  const prefix = provider === "openai" ? "AI_OPENAI" : "AI_XAI";
  const model = environment[`${prefix}_PRICING_MODEL`];
  const inputMicroUsdPerMillionTokens = parseUsdMicro(
    environment[`${prefix}_INPUT_USD_PER_MILLION_TOKENS`], false
  );
  const outputMicroUsdPerMillionTokens = parseUsdMicro(
    environment[`${prefix}_OUTPUT_USD_PER_MILLION_TOKENS`], false
  );
  const fixedMicroUsdPerRequest = parseUsdMicro(
    environment[`${prefix}_FIXED_FEE_USD_PER_REQUEST`], true
  );
  const possiblePolicyViolationFeeMicroUsd = provider === "xai"
    ? parseUsdMicro(environment.AI_XAI_POLICY_VIOLATION_FEE_USD_PER_REQUEST, true)
    : 0n;
  if (model === undefined || model.trim() !== expectedModel ||
      inputMicroUsdPerMillionTokens === undefined || outputMicroUsdPerMillionTokens === undefined ||
      fixedMicroUsdPerRequest === undefined || possiblePolicyViolationFeeMicroUsd === undefined ||
      (provider === "xai" && possiblePolicyViolationFeeMicroUsd < XAI_POLICY_VIOLATION_FEE_MICRO_USD)) return undefined;
  return {
    model,
    inputMicroUsdPerMillionTokens,
    outputMicroUsdPerMillionTokens,
    fixedMicroUsdPerRequest,
    possiblePolicyViolationFeeMicroUsd
  };
}

function policyFromEnvironment(
  environment: Record<string, string | undefined>,
  models: Record<AiUsageProvider, string>
): AiUsagePolicy | undefined {
  const globalMonthlyLimitMicroUsd = parseUsdMicro(environment.AI_GLOBAL_MONTHLY_BUDGET_USD, true);
  const workspaceMonthlyLimitMicroUsd = parseUsdMicro(environment.AI_WORKSPACE_MONTHLY_BUDGET_USD, true);
  const openai = parseProviderPrice(environment, "openai", models.openai);
  const xai = parseProviderPrice(environment, "xai", models.xai);
  if (globalMonthlyLimitMicroUsd === undefined || workspaceMonthlyLimitMicroUsd === undefined ||
      openai === undefined || xai === undefined) return undefined;
  const policy = {
    globalMonthlyLimitMicroUsd,
    workspaceMonthlyLimitMicroUsd,
    providers: { openai, xai }
  };
  return { ...policy, policyHash: hashPolicy({
    globalMonthlyLimitMicroUsd: globalMonthlyLimitMicroUsd.toString(),
    workspaceMonthlyLimitMicroUsd: workspaceMonthlyLimitMicroUsd.toString(),
    providers: Object.fromEntries(Object.entries(policy.providers).map(([provider, price]) => [provider, {
      model: price.model,
      inputMicroUsdPerMillionTokens: price.inputMicroUsdPerMillionTokens.toString(),
      outputMicroUsdPerMillionTokens: price.outputMicroUsdPerMillionTokens.toString(),
      fixedMicroUsdPerRequest: price.fixedMicroUsdPerRequest.toString(),
      possiblePolicyViolationFeeMicroUsd: price.possiblePolicyViolationFeeMicroUsd.toString()
    }]))
  }) };
}

function estimateTokenCost(tokens: number, microUsdPerMillionTokens: bigint): bigint {
  const numerator = BigInt(tokens) * microUsdPerMillionTokens;
  return (numerator + TOKEN_RATE_SCALE - 1n) / TOKEN_RATE_SCALE;
}

function monthStartUtc(date: Date): string {
  return `${date.getUTCFullYear().toString().padStart(4, "0")}-${(date.getUTCMonth() + 1)
    .toString().padStart(2, "0")}-01`;
}

function validFeature(value: AiUsageFeature): boolean {
  return FEATURE_SET.has(value);
}

export class AiUsageBudgetGuard implements AiUsageBudgetController {
  private readonly repository: AiUsageRepository;
  private readonly policy: AiUsagePolicy | undefined;

  constructor(
    repository: AiUsageRepository,
    environment: Record<string, string | undefined>,
    models: Record<AiUsageProvider, string>
  ) {
    this.repository = repository;
    this.policy = policyFromEnvironment(environment, models);
  }

  configuredFor(provider: AiUsageProvider, model: string): boolean {
    return this.policy !== undefined && this.policy.providers[provider].model === model;
  }

  estimate(input: AiUsageEstimateInput): AiUsageEstimate {
    if (this.policy === undefined || !this.configuredFor(input.provider, input.model)) {
      throw new AiUsageError("not_configured");
    }
    if (!Number.isSafeInteger(input.maxOutputTokens) || input.maxOutputTokens < 1 ||
        input.maxOutputTokens > 16_000 || typeof input.requestBody !== "string") {
      throw new AiUsageError("invalid_idempotency_key");
    }

    // Match the reservation calculation exactly so the owner can review the same
    // conservative amount that will be held against the shared monthly limits.
    const estimatedInputTokens = Buffer.byteLength(input.requestBody, "utf8") + INPUT_FRAMING_TOKEN_RESERVE;
    if (estimatedInputTokens > MAX_STANDARD_TIER_INPUT_TOKENS) {
      throw new AiUsageError("input_too_large");
    }
    const price = this.policy.providers[input.provider];
    const reservedMicroUsd = estimateTokenCost(estimatedInputTokens, price.inputMicroUsdPerMillionTokens) +
      estimateTokenCost(input.maxOutputTokens, price.outputMicroUsdPerMillionTokens) +
      price.fixedMicroUsdPerRequest + price.possiblePolicyViolationFeeMicroUsd;
    if (reservedMicroUsd <= 0n) throw new AiUsageError("not_configured");

    const requestBodyHash = createHash("sha256").update(input.requestBody).digest("hex");
    const quoteHash = createHash("sha256").update(JSON.stringify({
      version: 1,
      policyHash: this.policy.policyHash,
      provider: input.provider,
      model: input.model,
      requestBodyHash,
      estimatedInputTokens,
      maxOutputTokens: input.maxOutputTokens,
      reservedMicroUsd: reservedMicroUsd.toString()
    })).digest("hex");
    return {
      provider: input.provider,
      model: input.model,
      estimatedInputTokens,
      maxOutputTokens: input.maxOutputTokens,
      reservedMicroUsd: reservedMicroUsd.toString(),
      quoteHash
    };
  }

  async reserve(call: AiUsageCall, now = new Date()): Promise<AiUsageReservation> {
    if (this.policy === undefined || !this.configuredFor(call.provider, call.model)) {
      throw new AiUsageError("not_configured");
    }
    if (!IDEMPOTENCY_KEY_PATTERN.test(call.idempotencyKey) ||
        (call.legacyIdempotencyKey !== undefined &&
          !IDEMPOTENCY_KEY_PATTERN.test(call.legacyIdempotencyKey)) ||
        !validFeature(call.feature) || call.workspaceId.length < 1 || call.workspaceId.length > 128 ||
        !Number.isSafeInteger(call.maxOutputTokens) || call.maxOutputTokens < 1 ||
        call.maxOutputTokens > 16_000) {
      throw new AiUsageError("invalid_idempotency_key");
    }

    const estimate = this.estimate(call);
    const periodStart = monthStartUtc(now);
    const price = this.policy.providers[call.provider];
    const estimatedInputTokens = estimate.estimatedInputTokens;
    const reservedMicroUsd = BigInt(estimate.reservedMicroUsd);
    if (reservedMicroUsd <= 0n) throw new AiUsageError("not_configured");

    const requestId = randomUUID();
    const idempotencyKeyHash = createHash("sha256").update(call.idempotencyKey).digest("hex");
    const legacyIdempotencyKeyHash = call.legacyIdempotencyKey === undefined
      ? undefined : createHash("sha256").update(call.legacyIdempotencyKey).digest("hex");
    const legacyIdempotencyValidAfter = legacyIdempotencyKeyHash === undefined
      ? undefined
      : new Date(now.getTime() - LEGACY_AI_IDEMPOTENCY_COMPATIBILITY_SECONDS * 1_000).toISOString();
    let result: AiUsageReservationResult;
    try {
      result = await this.repository.reserveAiUsage({
        requestId,
        workspaceId: call.workspaceId,
        periodStart,
        idempotencyKeyHash,
        ...(legacyIdempotencyKeyHash === undefined ? {} : { legacyIdempotencyKeyHash }),
        ...(legacyIdempotencyValidAfter === undefined ? {} : { legacyIdempotencyValidAfter }),
        feature: call.feature,
        provider: call.provider,
        model: call.model,
        policyHash: this.policy.policyHash,
        globalMonthlyLimitMicroUsd: this.policy.globalMonthlyLimitMicroUsd.toString(),
        workspaceMonthlyLimitMicroUsd: this.policy.workspaceMonthlyLimitMicroUsd.toString(),
        reservedMicroUsd: reservedMicroUsd.toString(),
        estimatedInputTokens,
        maxOutputTokens: call.maxOutputTokens,
        createdAt: now.toISOString()
      });
    } catch {
      throw new AiUsageError("usage_unavailable");
    }
    if (result === "duplicate") throw new AiUsageError("duplicate_request");
    if (result === "budget_exceeded") throw new AiUsageError("budget_exceeded");
    if (result === "policy_changed") throw new AiUsageError("policy_changed");
    return { requestId, periodStart, reservedMicroUsd, price };
  }

  async complete(
    reservation: AiUsageReservation,
    usage: { inputTokens: number; outputTokens: number },
    now = new Date()
  ): Promise<void> {
    if (!Number.isSafeInteger(usage.inputTokens) || usage.inputTokens < 0 ||
        !Number.isSafeInteger(usage.outputTokens) || usage.outputTokens < 0) {
      await this.markUncertain(reservation, now);
      return;
    }
    const actualMicroUsd = estimateTokenCost(usage.inputTokens, reservation.price.inputMicroUsdPerMillionTokens) +
      estimateTokenCost(usage.outputTokens, reservation.price.outputMicroUsdPerMillionTokens) +
      reservation.price.fixedMicroUsdPerRequest;
    try {
      await this.repository.settleAiUsage({
        requestId: reservation.requestId,
        actualMicroUsd: actualMicroUsd.toString(),
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        finalizedAt: now.toISOString()
      });
    } catch {
      // The durable reservation remains counted if settlement cannot be saved.
      throw new AiUsageError("usage_unavailable");
    }
  }

  async markUncertain(reservation: AiUsageReservation, now = new Date()): Promise<void> {
    try {
      await this.repository.markAiUsageUncertain(reservation.requestId, now.toISOString());
    } catch {
      // Leaving the durable reservation open still blocks later spending.
      throw new AiUsageError("usage_unavailable");
    }
  }

  async cancel(reservation: AiUsageReservation, now = new Date()): Promise<void> {
    try {
      await this.repository.cancelAiUsageReservation(reservation.requestId, now.toISOString());
    } catch {
      // If cancellation cannot be recorded, the durable reservation remains counted.
      throw new AiUsageError("usage_unavailable");
    }
  }

  async workspaceSummary(workspaceId: string, now = new Date()): Promise<AiUsageWorkspaceSummary> {
    const periodStart = monthStartUtc(now);
    if (this.policy === undefined) {
      return {
        configured: false, periodStart, monthlyLimitUsd: null, spentUsd: null, reservedUsd: null, requestCount: 0
      };
    }
    try {
      const usage = await this.repository.workspaceAiUsageForPeriod(workspaceId, periodStart);
      return {
        configured: true,
        periodStart,
        monthlyLimitUsd: microUsdToUsd(this.policy.workspaceMonthlyLimitMicroUsd),
        spentUsd: microUsdToUsd(BigInt(usage.spentMicroUsd)),
        reservedUsd: microUsdToUsd(BigInt(usage.reservedMicroUsd)),
        requestCount: usage.requestCount
      };
    } catch {
      return {
        configured: true,
        periodStart,
        monthlyLimitUsd: microUsdToUsd(this.policy.workspaceMonthlyLimitMicroUsd),
        spentUsd: null,
        reservedUsd: null,
        requestCount: 0,
        unavailable: true
      };
    }
  }
}

export function microUsdToUsd(value: bigint): string {
  const whole = value / USD_MICRO_SCALE;
  const fractional = (value % USD_MICRO_SCALE).toString().padStart(6, "0");
  return `${whole}.${fractional}`;
}
