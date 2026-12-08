export interface MarketingCardModel {
  businessName: string;
  serviceTitle: string;
  price: string;
  discountPercent?: number;
  discountedPrice?: string;
  palette: "warm" | "minimal" | "bold";
}

export interface MarketingCardContext {
  fillStyle: string | object;
  font: string;
  clearRect(x: number, y: number, width: number, height: number): void;
  fillRect(x: number, y: number, width: number, height: number): void;
  beginPath(): void;
  arc(x: number, y: number, radius: number, startAngle: number, endAngle: number): void;
  fill(): void;
  fillText(text: string, x: number, y: number, maxWidth?: number): void;
  measureText(text: string): { width: number };
}

export function createMarketingCardModel(
  brief: unknown,
  serviceIndex?: number,
  palette?: string
): MarketingCardModel | undefined;
export function drawMarketingCard(context: MarketingCardContext | undefined, model: MarketingCardModel | undefined): boolean;
export const MARKETING_CARD_PALETTES: ReadonlyArray<{ value: string; label: string }>;
