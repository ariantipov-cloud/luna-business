export interface AiIdempotencyStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface AiIdempotencyManagerOptions {
  storage?: AiIdempotencyStorage;
  createRequestId?: () => string;
}

export interface AiIdempotencyManager {
  requestKey(pathname: string, body: string): Promise<string>;
  complete(pathname: string, body: string): Promise<void>;
}

export interface FetchAiRequestWithIdempotencyOptions {
  manager: AiIdempotencyManager;
  fetcher: typeof fetch;
  input: RequestInfo | URL;
  init: RequestInit;
  pathname: string;
  body: string;
}

export function isAiRequestPath(pathname: string): boolean;

export function createAiIdempotencyManager(
  options?: AiIdempotencyManagerOptions
): AiIdempotencyManager;

export function fetchAiRequestWithIdempotency(
  options: FetchAiRequestWithIdempotencyOptions
): Promise<Response>;
