export interface ProviderReviewSection {
  title: string;
  content: string;
}

export interface ProviderReviewOptions {
  provider: "openai" | "xai";
  sections: ProviderReviewSection[];
  documentRef?: Document;
}

export function confirmProviderReview(options: ProviderReviewOptions): Promise<boolean>;
