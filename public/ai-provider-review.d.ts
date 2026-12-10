export interface ProviderReviewSection {
  title: string;
  content: string;
}

export interface ProviderReviewUsageQuote {
  provider: "openai" | "xai";
  model: string;
  maximumReservationUsd: string;
  quoteHash: string;
}

export interface ProviderReviewOptions {
  provider: "openai" | "xai";
  sections: ProviderReviewSection[];
  usageQuote: ProviderReviewUsageQuote;
  documentRef?: Document;
}

export function confirmProviderReview(options: ProviderReviewOptions): Promise<boolean>;
