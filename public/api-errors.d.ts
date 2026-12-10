export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  constructor(status: number, code?: string);
}

export function apiErrorFromResponse(response: Response): Promise<ApiError>;

export function aiFailureMessage(code: unknown): string | undefined;

export function telegramWebhookFailureMessage(code: unknown): string | undefined;
