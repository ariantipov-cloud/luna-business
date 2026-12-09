export interface MarketingSharePayload {
  title?: string;
  text: string;
  files?: unknown[];
}

export interface MarketingSharePlatform {
  share?(payload: MarketingSharePayload): Promise<void> | void;
  canShare?(payload: { files: unknown[] }): boolean;
}

export type MarketingShareResult = "unavailable" | "shared_text" | "shared_file" | "cancelled" | "failed";

export function shareMarketingContent(
  navigatorObject: MarketingSharePlatform | undefined,
  payload: MarketingSharePayload
): Promise<MarketingShareResult>;
