export interface LedgerEntryRecord {
  entryId: string;
  amountMinor: number;
  currency: string;
  kind: "income" | "expense";
  category: string;
  description?: string;
  businessDate: string;
}

export interface LedgerSummaryRecord {
  currency: string;
  kind: "income" | "expense";
  entryCount: number;
  amountMinor: string;
}

export interface LedgerState {
  entries: LedgerEntryRecord[];
  summaries: LedgerSummaryRecord[];
  page: number;
  hasMore: boolean;
  from: string;
  to: string;
}

export interface LedgerDraft {
  entryId?: string;
  amountText: string;
  currency: string;
  kind: "income" | "expense";
  category: string;
  description?: string;
  businessDate: string;
}

export function decimalToMinorUnits(amountText: string, currency: string): number;
export function minorUnitsToDecimalText(amountMinor: number | string, currency: string): string;
export function formatMinorCurrency(amountMinor: number | string, currency: string): string;
export function isBoundedLedgerPeriod(from: string, to: string): boolean;
export function createLedgerActions(options: {
  requestJson: (path: string, options?: { method?: string; body?: string }) => Promise<unknown>;
  api: (path: string, options?: { method?: string }) => Promise<unknown>;
  confirm: (message: string) => boolean;
  onState: (state: LedgerState) => void;
  onError: (action: string, error: unknown) => void;
  onInputError: (message: string) => void;
}): {
  load: (from: string, to: string, options?: { append?: boolean }) => Promise<boolean>;
  save: (input: LedgerDraft) => Promise<boolean>;
  remove: (entry: LedgerEntryRecord) => Promise<boolean>;
  getState: () => LedgerState;
};

export function createLedgerEntryCard(
  documentObject: Pick<Document, "createElement">,
  entry: LedgerEntryRecord,
  callbacks: { onEdit: (entry: LedgerEntryRecord) => void; onDelete: (entry: LedgerEntryRecord) => void }
): HTMLElement;
