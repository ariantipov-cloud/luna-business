"use strict";

const MAX_AMOUNT_MINOR = 2_147_483_647n;
const CURRENCY_CODES = typeof Intl.supportedValuesOf === "function"
  ? new Set(Intl.supportedValuesOf("currency"))
  : undefined;

export class LedgerInputError extends Error {}

function currencyFractionDigits(currency) {
  const normalized = String(currency).trim().toUpperCase();
  if (!CURRENCY_CODES || !/^[A-Z]{3}$/.test(normalized) || !CURRENCY_CODES.has(normalized)) {
    throw new LedgerInputError("Enter a supported three-letter currency code.");
  }
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency: normalized })
      .resolvedOptions().maximumFractionDigits;
  } catch {
    throw new LedgerInputError("Enter a supported three-letter currency code.");
  }
}

export function decimalToMinorUnits(amountText, currency) {
  const digits = currencyFractionDigits(currency);
  const value = String(amountText).trim();
  const localeDecimal = new Intl.NumberFormat().formatToParts(1.1).find((part) => part.type === "decimal")?.value;
  const decimalSeparators = new Set([".", ",", ...(localeDecimal ? [localeDecimal] : [])]);
  const foundSeparators = [...value].filter((character) => decimalSeparators.has(character));
  if (value.length > 32 || foundSeparators.length > 1) {
    throw new LedgerInputError("Enter a positive decimal amount with one decimal separator.");
  }
  const separator = foundSeparators[0];
  const pieces = separator === undefined ? [value] : value.split(separator);
  const wholeText = pieces[0];
  const fractionText = pieces[1] ?? "";
  if (wholeText === undefined || !/^\d+$/.test(wholeText) ||
      (separator !== undefined && !/^\d+$/.test(fractionText))) {
    throw new LedgerInputError("Enter a positive decimal amount using digits and one decimal separator.");
  }
  if (fractionText.length > digits) {
    throw new LedgerInputError(`This currency supports up to ${digits} fractional digit${digits === 1 ? "" : "s"}.`);
  }
  const scale = 10n ** BigInt(digits);
  const whole = BigInt(wholeText);
  const fraction = fractionText.length === 0 ? 0n : BigInt(fractionText.padEnd(digits, "0"));
  const amountMinor = whole * scale + fraction;
  if (amountMinor <= 0n) throw new LedgerInputError("Enter an amount greater than zero.");
  if (amountMinor > MAX_AMOUNT_MINOR) {
    throw new LedgerInputError("The amount exceeds the maximum the ledger can store.");
  }
  return Number(amountMinor);
}

export function minorUnitsToDecimalText(amountMinor, currency) {
  const digits = currencyFractionDigits(currency);
  const amount = BigInt(String(amountMinor));
  if (amount < 0n) throw new LedgerInputError("Ledger amounts must be positive.");
  const scale = 10n ** BigInt(digits);
  const whole = amount / scale;
  if (digits === 0) return whole.toString();
  const fraction = (amount % scale).toString().padStart(digits, "0");
  return `${whole}.${fraction}`;
}

export function formatMinorCurrency(amountMinor, currency) {
  try {
    const code = String(currency).trim().toUpperCase();
    const digits = currencyFractionDigits(code);
    const amount = BigInt(String(amountMinor));
    if (amount < 0n) throw new LedgerInputError("Ledger amounts must be positive.");
    const scale = 10n ** BigInt(digits);
    const whole = amount / scale;
    const fraction = (amount % scale).toString().padStart(digits, "0");
    const formatter = new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: code,
      minimumFractionDigits: 0,
      maximumFractionDigits: 0
    });
    const parts = formatter.formatToParts(whole);
    if (digits === 0) return parts.map((part) => part.value).join("");

    const decimal = new Intl.NumberFormat(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
      .formatToParts(1.1).find((part) => part.type === "decimal")?.value ?? ".";
    const digitFormatter = new Intl.NumberFormat(undefined, { useGrouping: false, maximumFractionDigits: 0 });
    const localizedDigits = Array.from({ length: 10 }, (_, digit) => digitFormatter.format(digit));
    const localizedFraction = [...fraction].map((digit) => localizedDigits[Number(digit)]).join("");
    let lastIntegerIndex = -1;
    for (let index = parts.length - 1; index >= 0; index -= 1) {
      if (parts[index]?.type === "integer") {
        lastIntegerIndex = index;
        break;
      }
    }
    if (lastIntegerIndex < 0) return `${amount.toString()} ${code}`;
    parts.splice(lastIntegerIndex + 1, 0,
      { type: "decimal", value: decimal },
      { type: "fraction", value: localizedFraction });
    return parts.map((part) => part.value).join("");
  } catch {
    return `${String(amountMinor)} ${String(currency).toUpperCase()} minor units`;
  }
}

function isoDateMilliseconds(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return undefined;
  const milliseconds = Date.parse(`${value}T00:00:00.000Z`);
  return Number.isFinite(milliseconds) && new Date(milliseconds).toISOString().slice(0, 10) === value
    ? milliseconds
    : undefined;
}

export function isBoundedLedgerPeriod(from, to) {
  const fromMilliseconds = isoDateMilliseconds(from);
  const toMilliseconds = isoDateMilliseconds(to);
  if (fromMilliseconds === undefined || toMilliseconds === undefined || toMilliseconds < fromMilliseconds) return false;
  return (toMilliseconds - fromMilliseconds) / 86_400_000 < 366;
}

export function createLedgerActions({ requestJson, api, confirm, onState, onError, onInputError }) {
  let page = 1;
  let hasMore = false;
  let loadGeneration = 0;
  let state = { entries: [], summaries: [], page, hasMore, from: "", to: "" };

  async function load(from, to, { append = false } = {}) {
    if (!isBoundedLedgerPeriod(from, to)) {
      onInputError("Choose a real date range of no more than 366 calendar dates.");
      return false;
    }
    if (append && !hasMore) return false;
    if (append && (state.from !== from || state.to !== to)) return false;

    const generation = append ? loadGeneration : ++loadGeneration;
    const nextPage = append ? page + 1 : 1;
    const listParams = new URLSearchParams({ from, to, page: String(nextPage), pageSize: "100" });
    const summaryParams = new URLSearchParams({ from, to });
    try {
      const [listResult, summaryResult] = await Promise.all([
        requestJson(`/api/owner/ledger-entries?${listParams}`),
        requestJson(`/api/owner/ledger-summary?${summaryParams}`)
      ]);
      if (generation !== loadGeneration || (append && (state.from !== from || state.to !== to))) return false;
      page = listResult.page;
      hasMore = listResult.hasMore;
      state = {
        entries: append ? [...state.entries, ...listResult.entries] : listResult.entries,
        summaries: summaryResult.summaries,
        page,
        hasMore,
        from,
        to
      };
      onState(state);
      return true;
    } catch (error) {
      onError("Loading the ledger", error);
      return false;
    }
  }

  async function save(input) {
    let amountMinor;
    const currency = String(input.currency).trim().toUpperCase();
    try {
      amountMinor = decimalToMinorUnits(input.amountText, currency);
    } catch (error) {
      onInputError(error instanceof Error ? error.message : "Enter a valid amount and currency.");
      return false;
    }

    const description = String(input.description ?? "").trim();
    const body = {
      amountMinor,
      currency,
      kind: input.kind,
      category: String(input.category).trim(),
      businessDate: input.businessDate,
      ...(description ? { description } : (input.entryId ? { description: null } : {}))
    };
    const editing = typeof input.entryId === "string" && input.entryId.length > 0;
    const path = editing
      ? `/api/owner/ledger-entries/${encodeURIComponent(input.entryId)}`
      : "/api/owner/ledger-entries";
    try {
      await requestJson(path, { method: editing ? "PATCH" : "POST", body: JSON.stringify(body) });
      return true;
    } catch (error) {
      onError(editing ? "Updating the ledger entry" : "Creating the ledger entry", error);
      return false;
    }
  }

  async function remove(entry) {
    if (!confirm(`Delete the manual ${entry.kind} entry “${entry.category}”? This cannot be undone.`)) return false;
    try {
      await api(`/api/owner/ledger-entries/${encodeURIComponent(entry.entryId)}`, { method: "DELETE" });
      return true;
    } catch (error) {
      onError("Deleting the ledger entry", error);
      return false;
    }
  }

  return { load, save, remove, getState: () => state };
}

function textElement(documentObject, tagName, value, className = "") {
  const element = documentObject.createElement(tagName);
  element.textContent = String(value);
  if (className) element.className = className;
  return element;
}

export function createLedgerEntryCard(documentObject, entry, { onEdit, onDelete }) {
  const card = documentObject.createElement("article");
  card.className = "item-card ledger-entry";
  card.append(textElement(documentObject, "h3", entry.category));
  card.append(textElement(documentObject, "span", entry.kind === "income" ? "Manual income" : "Manual expense", "pill"));
  card.append(textElement(documentObject, "p", formatMinorCurrency(entry.amountMinor, entry.currency), "ledger-amount"));
  card.append(textElement(documentObject, "p", entry.businessDate, "ledger-date"));
  if (entry.description) card.append(textElement(documentObject, "p", entry.description));

  const actions = documentObject.createElement("div");
  actions.className = "card-actions";
  for (const [label, className, callback] of [
    ["Edit", "button button-quiet button-small", () => onEdit(entry)],
    ["Delete", "button button-danger button-small", () => onDelete(entry)]
  ]) {
    const button = documentObject.createElement("button");
    button.type = "button";
    button.className = className;
    button.textContent = label;
    button.setAttribute("aria-label", `${label} manual ${entry.kind} entry: ${entry.category}`);
    button.addEventListener("click", callback);
    actions.append(button);
  }
  card.append(actions);
  return card;
}
