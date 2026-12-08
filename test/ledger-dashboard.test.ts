import assert from "node:assert/strict";
import test from "node:test";
import {
  createLedgerActions,
  createLedgerEntryCard,
  decimalToMinorUnits,
  formatMinorCurrency,
  isBoundedLedgerPeriod,
  minorUnitsToDecimalText
} from "../public/ledger-dashboard.js";
import type { LedgerEntryRecord, LedgerState } from "../public/ledger-dashboard.js";

const entry: LedgerEntryRecord = {
  entryId: `le-${"a".repeat(32)}`,
  amountMinor: 1_234,
  currency: "USD",
  kind: "income",
  category: "Synthetic service",
  description: "Synthetic note",
  businessDate: "2027-03-15"
};

test("ledger decimal conversion uses currency precision and exact integer minor units", () => {
  assert.equal(decimalToMinorUnits("12.3", "USD"), 1_230);
  assert.equal(decimalToMinorUnits("12,34", "USD"), 1_234);
  assert.equal(decimalToMinorUnits("1.234", "KWD"), 1_234);
  assert.equal(decimalToMinorUnits("135", "JPY"), 135);
  assert.equal(decimalToMinorUnits("21474836.47", "USD"), 2_147_483_647);
  assert.equal(minorUnitsToDecimalText(1_234, "USD"), "12.34");
  assert.equal(minorUnitsToDecimalText(135, "JPY"), "135");
  assert.throws(() => decimalToMinorUnits("1.001", "USD"), /fractional digit/);
  assert.throws(() => decimalToMinorUnits("1.1", "JPY"), /fractional digit/);
  assert.throws(() => decimalToMinorUnits("21474836.48", "USD"), /maximum/);
  assert.throws(() => decimalToMinorUnits("1e2", "USD"), /decimal amount/);
  assert.throws(() => decimalToMinorUnits("0", "USD"), /greater than zero/);
  assert.throws(() => decimalToMinorUnits("1", "ZZZ"), /currency code/);
});

test("ledger periods use real calendar dates and remain within the API's 366-date bound", () => {
  assert.equal(isBoundedLedgerPeriod("2024-01-01", "2024-12-31"), true);
  assert.equal(isBoundedLedgerPeriod("2024-01-01", "2025-01-01"), false);
  assert.equal(isBoundedLedgerPeriod("2027-02-29", "2027-03-01"), false);
  assert.equal(isBoundedLedgerPeriod("2027-03-02", "2027-03-01"), false);
});

test("ledger actions load bounded pages and keep summaries grouped by currency and kind", async () => {
  const requests: Array<{ path: string; method?: string }> = [];
  const states: LedgerState[] = [];
  const errors: unknown[] = [];
  let listPage = 0;
  const actions = createLedgerActions({
    requestJson: async (path, options) => {
      requests.push({ path, ...(options?.method === undefined ? {} : { method: options.method }) });
      if (path.startsWith("/api/owner/ledger-entries?")) {
        listPage += 1;
        return {
          entries: listPage === 1 ? [entry] : [{ ...entry, entryId: `le-${"b".repeat(32)}` }],
          page: listPage,
          pageSize: 100,
          hasMore: listPage === 1
        };
      }
      return {
        summaries: [
          { currency: "EUR", kind: "income", entryCount: 1, amountMinor: "725" },
          { currency: "USD", kind: "expense", entryCount: 2, amountMinor: "500" }
        ]
      };
    },
    api: async () => ({}),
    confirm: () => true,
    onState: (state) => states.push(state),
    onError: (_action, error) => errors.push(error),
    onInputError: (message) => errors.push(message)
  });

  assert.equal(await actions.load("2027-03-01", "2027-03-31"), true);
  assert.equal(await actions.load("2027-03-01", "2027-03-31", { append: true }), true);
  assert.equal(states.length, 2);
  assert.equal(states[1]?.entries.length, 2);
  assert.deepEqual(states[1]?.summaries.map(({ currency, kind }) => `${currency}:${kind}`), ["EUR:income", "USD:expense"]);
  assert.match(requests[0]?.path ?? "", /^\/api\/owner\/ledger-entries\?from=2027-03-01&to=2027-03-31&page=1&pageSize=100$/);
  assert.match(requests[1]?.path ?? "", /^\/api\/owner\/ledger-summary\?from=2027-03-01&to=2027-03-31$/);
  assert.doesNotMatch(requests.map(({ path }) => path).join(" "), /workspace|token|description|category/);
  assert.equal(await actions.load("2027-03-01", "2028-03-01"), false);
  assert.equal(errors.length, 1);
});

test("ledger create, edit, delete confirmation, and API failures preserve caller form values", async () => {
  const requests: Array<{ path: string; method?: string; body?: string }> = [];
  const apiCalls: Array<{ path: string; method?: string }> = [];
  const errors: Array<{ action: string; error: unknown }> = [];
  let allowDelete = false;
  let failNextRequest = false;
  const actions = createLedgerActions({
    requestJson: async (path, options) => {
      requests.push({
        path,
        ...(options?.method === undefined ? {} : { method: options.method }),
        ...(options?.body === undefined ? {} : { body: options.body })
      });
      if (failNextRequest) throw new Error("synthetic network failure");
      return {};
    },
    api: async (path, options) => {
      apiCalls.push({ path, ...(options?.method === undefined ? {} : { method: options.method }) });
      return {};
    },
    confirm: () => allowDelete,
    onState: () => undefined,
    onError: (action, error) => errors.push({ action, error }),
    onInputError: (message) => errors.push({ action: "validation", error: message })
  });

  const createInput = {
    amountText: "12.34", currency: "usd", kind: "income" as const,
    category: "Synthetic service", description: "  synthetic note  ", businessDate: "2027-03-15"
  };
  assert.equal(await actions.save(createInput), true);
  assert.deepEqual(JSON.parse(requests[0]?.body ?? "{}"), {
    amountMinor: 1_234, currency: "USD", kind: "income", category: "Synthetic service",
    businessDate: "2027-03-15", description: "synthetic note"
  });

  assert.equal(await actions.save({ ...createInput, entryId: entry.entryId, amountText: "5.00", description: "" }), true);
  assert.equal(requests[1]?.method, "PATCH");
  assert.equal(requests[1]?.path, `/api/owner/ledger-entries/${entry.entryId}`);
  assert.deepEqual(JSON.parse(requests[1]?.body ?? "{}"), {
    amountMinor: 500, currency: "USD", kind: "income", category: "Synthetic service",
    businessDate: "2027-03-15", description: null
  });

  assert.equal(await actions.remove(entry), false);
  assert.equal(apiCalls.length, 0);
  allowDelete = true;
  assert.equal(await actions.remove(entry), true);
  assert.deepEqual(apiCalls, [{ path: `/api/owner/ledger-entries/${entry.entryId}`, method: "DELETE" }]);

  const failedInput = { ...createInput, amountText: "9.00" };
  failNextRequest = true;
  assert.equal(await actions.save(failedInput), false);
  assert.equal(failedInput.amountText, "9.00");
  assert.equal(errors.at(-1)?.action, "Creating the ledger entry");
  assert.match(String(errors.at(-1)?.error), /synthetic network failure/);
});

test("ledger entry rendering puts untrusted values in text nodes", () => {
  class FakeElement {
    children: FakeElement[] = [];
    listeners = new Map<string, () => void>();
    className = "";
    textContent = "";
    type = "";
    attributes = new Map<string, string>();
    readonly tagName: string;
    constructor(tagName: string) { this.tagName = tagName; }
    append(child: FakeElement): void { this.children.push(child); }
    addEventListener(type: string, callback: () => void): void { this.listeners.set(type, callback); }
    setAttribute(name: string, value: string): void { this.attributes.set(name, value); }
  }
  const documentObject = { createElement: (tagName: string) => new FakeElement(tagName) } as unknown as Pick<Document, "createElement">;
  const maliciousEntry = { ...entry, category: "<img src=x onerror=alert(1)>", description: "<script>unsafe</script>" };
  let edited = false;
  let deleted = false;
  const card = createLedgerEntryCard(documentObject, maliciousEntry, {
    onEdit: (selected) => { edited = selected.entryId === entry.entryId; },
    onDelete: (selected) => { deleted = selected.entryId === entry.entryId; }
  }) as unknown as FakeElement;
  assert.equal(card.children[0]?.textContent, maliciousEntry.category);
  assert.equal(card.children[3]?.textContent, entry.businessDate);
  assert.equal(card.children[4]?.textContent, maliciousEntry.description);
  assert.equal(card.children.at(-1)?.children[0]?.textContent, "Edit");
  assert.equal(card.children.at(-1)?.children[1]?.textContent, "Delete");
  card.children.at(-1)?.children[0]?.listeners.get("click")?.();
  card.children.at(-1)?.children[1]?.listeners.get("click")?.();
  assert.equal(edited, true);
  assert.equal(deleted, true);
  assert.match(formatMinorCurrency("900719925474099312345", "USD"), /USD|\$/);
});
