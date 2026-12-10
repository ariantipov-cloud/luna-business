import {
  createLedgerActions,
  createLedgerEntryCard,
  formatMinorCurrency,
  isBoundedLedgerPeriod,
  minorUnitsToDecimalText
} from "./ledger-dashboard.js";
import { createMarketingCardModel, drawMarketingCard } from "./marketing-visuals.js";
import { shareMarketingContent } from "./marketing-sharing.js";
import { createAssistantDashboard, handleClientListLoadFailure } from "./assistant-dashboard.js";
import {
  createAiIdempotencyManager,
  fetchAiRequestWithIdempotency,
  isAiRequestPath
} from "./ai-idempotency.js";
import {
  ApiError,
  aiFailureMessage,
  apiErrorFromResponse,
  telegramWebhookFailureMessage
} from "./api-errors.js";
import { confirmProviderReview } from "./ai-provider-review.js";
import { chooseAiProviderAfterStatus } from "./ai-provider-selection.js";
import { formatAiUsageSummary } from "./ai-usage-summary.js";
import { formatTelegramBusinessConnectionDiagnostic, formatTelegramRefreshResult } from "./telegram-status.js";

const launchPanel = document.getElementById("launch-panel");
const launchMessage = document.getElementById("launch-message");
const dashboard = document.getElementById("dashboard");
const notice = document.getElementById("notice");
const ownerAttentionStatus = document.getElementById("owner-attention-status");
const ownerAttentionList = document.getElementById("owner-attention-list");
const ownerAttentionRefreshButton = document.getElementById("owner-attention-refresh");
const aiUsageStatus = document.getElementById("ai-usage-status");
const aiUsageRefreshButton = document.getElementById("ai-usage-refresh");
const logoutButton = document.getElementById("logout-button");
const serviceList = document.getElementById("service-list");
const publicBookingLinkPanel = document.getElementById("public-booking-link-panel");
const publicBookingLink = document.getElementById("public-booking-link");
const copyPublicBookingLinkButton = document.getElementById("copy-public-booking-link");
const publicBookingLinkStatus = document.getElementById("public-booking-link-status");
const requestList = document.getElementById("request-list");
const clientList = document.getElementById("client-list");
const clientCreateForm = document.getElementById("client-create-form");
const clientVoiceStatus = document.getElementById("client-voice-status");
const clientFormStatus = document.getElementById("client-form-status");
const clientLoadMoreButton = document.getElementById("client-load-more");
const availabilityList = document.getElementById("availability-list");
const appointmentList = document.getElementById("appointment-list");
const followUpContactList = document.getElementById("follow-up-contact-list");
const businessChatAiStatusLabel = document.getElementById("business-chat-ai-status");
const telegramWebhookStatusLabel = document.getElementById("telegram-webhook-status");
const telegramBusinessMappingStatusLabel = document.getElementById("telegram-business-mapping-status");
const telegramBusinessConnectionDiagnosticLabel = document.getElementById("telegram-business-connection-diagnostic");
const telegramWebhookCheckButton = document.getElementById("telegram-webhook-check");
const telegramStatusRefreshResult = document.getElementById("telegram-status-refresh-result");
const telegramWebhookConnectButton = document.getElementById("telegram-webhook-connect");
const telegramWebhookDisconnectButton = document.getElementById("telegram-webhook-disconnect");
const businessChatAiProviderSelect = document.getElementById("business-chat-ai-provider");
const businessChatAiLanguageSelect = document.getElementById("business-chat-ai-language");
const businessChatAiPrepareConsentButton = document.getElementById("business-chat-ai-prepare-consent");
const businessChatAiConsentStatus = document.getElementById("business-chat-ai-consent-status");
const businessChatAiConsentPreview = document.getElementById("business-chat-ai-consent-preview");
const businessChatAiConsentText = document.getElementById("business-chat-ai-consent-text");
const businessChatAiCopyConsentButton = document.getElementById("business-chat-ai-copy-consent");
const businessChatAiSuggestionsList = document.getElementById("business-chat-ai-suggestions");
const serviceCreateForm = document.getElementById("service-create-form");
const availabilityForm = document.getElementById("availability-form");
const assistantAvailabilityForm = document.getElementById("assistant-availability-form");
const assistantLedgerEntryForm = document.getElementById("assistant-ledger-entry-form");
const assistantMessageForm = document.getElementById("assistant-message-form");
const ledgerPeriodForm = document.getElementById("ledger-period-form");
const ledgerEntryForm = document.getElementById("ledger-entry-form");
const ledgerSummaryList = document.getElementById("ledger-summary-list");
const ledgerEntryList = document.getElementById("ledger-entry-list");
const ledgerFormSummary = document.getElementById("ledger-form-summary");
const ledgerCancelEditButton = document.getElementById("ledger-cancel-edit");
const marketingForm = document.getElementById("marketing-form");
const marketingProfileForm = document.getElementById("marketing-profile-form");
const marketingServiceOptions = document.getElementById("marketing-service-options");
const marketingAvailabilityOptions = document.getElementById("marketing-availability-options");
const marketingProviderStatus = document.getElementById("marketing-provider-status");
const marketingProviderHint = document.getElementById("marketing-provider-hint");
const marketingIdeasButton = document.getElementById("marketing-ideas-button");
const marketingIdeasPanel = document.getElementById("marketing-ideas-panel");
const marketingIdeasStatus = document.getElementById("marketing-ideas-status");
const marketingIdeasList = document.getElementById("marketing-ideas-list");
const marketingResult = document.getElementById("marketing-result");
const marketingDraft = document.getElementById("marketing-draft");
const marketingSaveButton = document.getElementById("marketing-save");
const marketingCopyButton = document.getElementById("marketing-copy");
const marketingShareButton = document.getElementById("marketing-share");
const marketingVisualOpenButton = document.getElementById("marketing-visual-open");
const marketingVisualPanel = document.getElementById("marketing-visual-panel");
const marketingVisualService = document.getElementById("marketing-visual-service");
const marketingVisualPalette = document.getElementById("marketing-visual-palette");
const marketingVisualCanvas = document.getElementById("marketing-visual-canvas");
const marketingVisualSummary = document.getElementById("marketing-visual-summary");
const marketingVisualDownloadButton = document.getElementById("marketing-visual-download");
const marketingVisualShareButton = document.getElementById("marketing-visual-share");
const marketingCampaignList = document.getElementById("marketing-campaign-list");
const marketingHistoryMoreButton = document.getElementById("marketing-history-more");
const marketingExampleStatus = document.getElementById("marketing-example-status");

let authenticated = false;
let sessionExpired = false;
let services = [];
let requests = [];
let clients = [];
let clientsNextOffset = null;
const clientNotesById = new Map();
const pendingClientNoteDrafts = new Map();
let availabilityWindows = [];
let appointments = [];
let followUpContacts = [];
let businessChatAiStatus = null;
let telegramWebhookStatus = null;
let telegramBusinessConnectionDiagnostic = null;
let telegramStatusRefreshInProgress = false;
let telegramWebhookFailureCode = null;
let businessChatAiSuggestions = [];
let marketingStatus = null;
let marketingProfile = null;
let marketingCampaigns = [];
let marketingCampaignsHaveMore = false;
let currentMarketingCampaign = null;
let currentMarketingVisualBrief = null;
let currentMarketingVisualCaption = "";
const selectedMarketingExampleIds = new Set();
const selectedMarketingAvailabilityIds = new Set();
const dirtyForms = new Set();
const aiIdempotency = createAiIdempotencyManager();
const ownerAssistant = createAssistantDashboard({
  requestJson,
  requireActiveSession,
  onAvailabilityCreated: async () => {
    clearDirty(assistantAvailabilityForm);
    await loadAvailability();
  },
  onLedgerEntryCreated: async () => {
    clearDirty(assistantLedgerEntryForm);
    await loadLedger();
  }
});

function setNotice(message, kind = "info") {
  notice.textContent = message;
  notice.dataset.kind = kind;
  notice.hidden = false;
}

function clearNotice() {
  notice.textContent = "";
  notice.hidden = true;
}

function showLaunch(message) {
  launchMessage.textContent = message;
  launchPanel.hidden = false;
  dashboard.hidden = true;
  logoutButton.hidden = true;
}

function showDashboard() {
  launchPanel.hidden = true;
  dashboard.hidden = false;
  logoutButton.hidden = false;
}

function wireVoiceInputButton(button, input, status, label) {
  button.dataset.lunaVoiceButton = "true";
  button.setAttribute("aria-label", `Dictate ${label}`);
  button.addEventListener("click", () => {
    void ownerAssistant.startVoiceInput({ button, input, status, label, kind: "field" });
  });
}

function markSessionExpired() {
  if (!authenticated || sessionExpired) return;
  sessionExpired = true;
  ownerAssistant.stopVoiceInput("Dictation stopped because your owner session expired. Text in visible fields is unchanged.");
  pendingClientNoteDrafts.clear();
  setNotice("Your owner session has expired. Dictation stopped. Text still visible in open fields is unchanged; any note draft held temporarily while cards refreshed was cleared for privacy. Reopen this page from your Telegram Mini App.", "error");
}

function requireActiveSession() {
  if (authenticated && !sessionExpired) return true;
  const message = sessionExpired
    ? "Your owner session has expired. Reopen this page from your Telegram Mini App. Current form entries are still on this page; no changes were sent."
    : "Open this dashboard from your Telegram Mini App before making changes.";
  setNotice(message, "error");
  return false;
}

async function api(path, options = {}) {
  const target = new URL(path, window.location.href);
  if (target.origin !== window.location.origin || !target.pathname.startsWith("/api/")) {
    throw new Error("Only same-origin API requests are allowed.");
  }

  const headers = new Headers(options.headers || {});
  if (options.body !== undefined) headers.set("content-type", "application/json");
  const method = (options.method ?? "GET").toUpperCase();
  const generatedAiKey = method === "POST" && isAiRequestPath(target.pathname) &&
    !headers.has("idempotency-key");
  const requestInput = `${target.pathname}${target.search}`;
  const requestInit = {
    ...options,
    headers,
    credentials: "same-origin",
    cache: "no-store"
  };
  let response;
  try {
    response = generatedAiKey
      ? await fetchAiRequestWithIdempotency({
        manager: aiIdempotency,
        fetcher: fetch,
        input: requestInput,
        init: requestInit,
        pathname: target.pathname,
        body: String(options.body ?? "")
      })
      : await fetch(requestInput, requestInit);
  } catch (error) {
    throw error;
  }
  if (response.status === 401) markSessionExpired();
  if (!response.ok) throw await apiErrorFromResponse(response);
  return response;
}

function isOwnerAiRequest(path, options) {
  const method = (options?.method ?? "GET").toUpperCase();
  if (method !== "POST") return false;
  return isAiRequestPath(new URL(path, window.location.href).pathname);
}

async function requestJson(path, options) {
  const refreshAiUsage = isOwnerAiRequest(path, options);
  try {
    const response = await api(path, options);
    return await response.json();
  } finally {
    if (refreshAiUsage) await loadAiUsageSummary();
  }
}

function showApiFailure(action, error) {
  if (error instanceof ApiError && error.status === 401) {
    markSessionExpired();
    return;
  }
  const aiMessage = error instanceof ApiError ? aiFailureMessage(error.code) : undefined;
  if (aiMessage !== undefined) {
    setNotice(aiMessage, "error");
    return;
  }
  const telegramMessage = error instanceof ApiError ? telegramWebhookFailureMessage(error.code) : undefined;
  if (telegramMessage !== undefined) {
    setNotice(telegramMessage, "error");
    return;
  }
  const detail = error instanceof ApiError ? ` (HTTP ${error.status})` : "";
  setNotice(`${action} failed${detail}. Your current form entries are still on this page. Try again when the service is available.`, "error");
}

function markDirty(form) {
  if (!(form instanceof HTMLFormElement)) return;
  form.dataset.dirty = "true";
  dirtyForms.add(form);
}

function clearDirty(form) {
  if (!(form instanceof HTMLFormElement)) return;
  delete form.dataset.dirty;
  dirtyForms.delete(form);
}

function hasDirtyForms() {
  if (currentMarketingCampaign !== null) return true;
  if (pendingClientNoteDrafts.size > 0) return true;
  for (const form of dirtyForms) {
    if (form.isConnected && form.dataset.dirty === "true") return true;
    dirtyForms.delete(form);
  }
  return false;
}

function watchForm(form) {
  form.addEventListener("input", () => markDirty(form));
  form.addEventListener("change", () => markDirty(form));
}

function setBusy(form, busy) {
  const submit = form.querySelector("button[type='submit']");
  if (submit instanceof HTMLButtonElement) submit.disabled = busy;
}

function formValue(form, name) {
  const value = new FormData(form).get(name);
  return typeof value === "string" ? value : "";
}

function textElement(tagName, value, className = "") {
  const element = document.createElement(tagName);
  element.textContent = value;
  if (className) element.className = className;
  return element;
}

const OWNER_ATTENTION_COPY = {
  booking_requests: {
    title: "Booking requests to review",
    description: "Requests stay unconfirmed until you choose an appointment time.",
    action: "Review requests",
    href: "#requests-title"
  },
  upcoming_appointments: {
    title: "Confirmed appointments in the next 24 hours",
    description: "Check the appointments coming up in your calendar.",
    action: "Open calendar",
    href: "#calendar-title"
  },
  ai_suggestions: {
    title: "AI suggestions to review",
    description: "LUNA prepares suggestions for you; it does not send replies.",
    action: "Review suggestions",
    href: "#business-chat-ai-suggestions-title"
  },
  follow_up_contacts: {
    title: "Clients who opted in to follow-up",
    description: "Review these contacts and decide yourself whether to reach out.",
    action: "Open contacts",
    href: "#follow-up-contacts-title"
  }
};

function renderOwnerAttention(summary) {
  ownerAttentionList.replaceChildren();
  if (!Array.isArray(summary.items) || summary.items.length === 0) {
    ownerAttentionList.append(emptyState("You're all caught up. No pending requests, near-term appointments, AI suggestions, or follow-up contacts need review."));
    return;
  }

  for (const item of summary.items) {
    const copy = OWNER_ATTENTION_COPY[item.category];
    if (copy === undefined || !Number.isSafeInteger(item.count) || item.count < 1) continue;
    const card = document.createElement("article");
    card.className = "owner-attention-item";
    card.append(textElement("span", String(item.count), "owner-attention-count"));
    const content = document.createElement("div");
    content.append(textElement("h3", copy.title));
    content.append(textElement("p", copy.description));
    card.append(content);
    const link = document.createElement("a");
    link.href = copy.href;
    link.textContent = copy.action;
    card.append(link);
    ownerAttentionList.append(card);
  }

  if (ownerAttentionList.childElementCount === 0) {
    ownerAttentionList.append(emptyState("Your current workspace data could not be summarized."));
  }
}

async function loadOwnerAttention() {
  ownerAttentionRefreshButton.disabled = true;
  ownerAttentionStatus.textContent = "Checking your current workspace…";
  try {
    const summary = await requestJson("/api/owner/attention");
    renderOwnerAttention(summary);
    const generatedAt = new Date(summary.generatedAt);
    ownerAttentionStatus.textContent = Number.isFinite(generatedAt.getTime())
      ? "Updated " + generatedAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) +
        ". These counts use current LUNA records."
      : "Updated from your current LUNA records.";
  } catch {
    ownerAttentionStatus.textContent = "Your summary could not be refreshed.";
    renderLoadError(ownerAttentionList, "Current workspace activity is unavailable.", loadOwnerAttention);
  } finally {
    ownerAttentionRefreshButton.disabled = false;
  }
}

function emptyState(message) {
  return textElement("p", message, "empty-state");
}

function renderLoadError(container, message, retry) {
  const state = document.createElement("div");
  state.className = "load-error";
  state.append(textElement("p", message));
  state.append(makeButton("Retry loading", "button button-quiet button-small", () => {
    if (hasDirtyForms() && !window.confirm("Reloading this section may replace unsaved form entries. Continue?")) return;
    void retry();
  }));
  container.replaceChildren(state);
}

function makeButton(label, className, onClick) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.textContent = label;
  button.addEventListener("click", onClick);
  return button;
}

function formatOffset(offsetMinutes) {
  const offset = Number(offsetMinutes);
  const sign = offset < 0 ? "-" : "+";
  const magnitude = Math.abs(offset);
  const hours = String(Math.floor(magnitude / 60)).padStart(2, "0");
  const minutes = String(magnitude % 60).padStart(2, "0");
  return `${sign}${hours}:${minutes}`;
}

function offsetLabel(offsetMinutes) {
  const offset = Number(offsetMinutes);
  return offset === 0 ? "UTC" : `UTC${formatOffset(offset)}`;
}

function setOffsetOptions(select, selectedOffset) {
  select.replaceChildren();
  for (let offset = -720; offset <= 840; offset += 15) {
    const option = document.createElement("option");
    option.value = String(offset);
    option.textContent = offsetLabel(offset);
    option.selected = offset === Number(selectedOffset);
    select.append(option);
  }
}

function initializeOffsetSelects() {
  const localOffset = -new Date().getTimezoneOffset();
  for (const select of document.querySelectorAll("select.offset-select")) {
    setOffsetOptions(select, localOffset);
  }
}

function localDateTimeWithOffset(instant, offsetMinutes) {
  const date = new Date(Date.parse(instant) + Number(offsetMinutes) * 60_000);
  if (!Number.isFinite(date.getTime())) return "";
  return date.toISOString().slice(0, 16);
}

function offsetDateTimeInput(localDateTime, offsetMinutes) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(localDateTime)) return "";
  return `${localDateTime}:00${formatOffset(offsetMinutes)}`;
}

function formatAtOffset(instant, offsetMinutes) {
  const date = new Date(Date.parse(instant) + Number(offsetMinutes) * 60_000);
  if (!Number.isFinite(date.getTime())) return "Time unavailable";
  return `${date.toISOString().slice(0, 16).replace("T", " ")} ${offsetLabel(offsetMinutes)}`;
}

function formatUtc(instant) {
  const date = new Date(instant);
  if (!Number.isFinite(date.getTime())) return "Time unavailable";
  return `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function formatPrice(service) {
  try {
    const fractionDigits = new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: service.currency
    }).resolvedOptions().maximumFractionDigits;
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: service.currency
    }).format(service.priceMinor / (10 ** fractionDigits));
  } catch {
    return `${service.priceMinor} ${service.currency} minor units`;
  }
}

function serviceEditor(service, card) {
  const form = document.createElement("form");
  form.className = "form-stack edit-form";
  const titleLabel = textElement("label", "Service name");
  const titleInput = document.createElement("input");
  titleInput.name = "title";
  titleInput.type = "text";
  titleInput.maxLength = 120;
  titleInput.required = true;
  titleInput.value = service.title;
  titleLabel.append(titleInput);

  const descriptionLabel = textElement("label", "Description");
  const descriptionInput = document.createElement("textarea");
  descriptionInput.name = "description";
  descriptionInput.rows = 3;
  descriptionInput.maxLength = 2000;
  descriptionInput.value = service.description;
  descriptionLabel.append(descriptionInput);

  const durationLabel = textElement("label", "Duration in minutes");
  const durationInput = document.createElement("input");
  durationInput.name = "durationMinutes";
  durationInput.type = "number";
  durationInput.min = "1";
  durationInput.max = "1440";
  durationInput.step = "1";
  durationInput.required = true;
  durationInput.value = String(service.durationMinutes);
  durationLabel.append(durationInput);

  const priceLabel = textElement("label", "Price in minor units");
  const priceInput = document.createElement("input");
  priceInput.name = "priceMinor";
  priceInput.type = "number";
  priceInput.min = "0";
  priceInput.max = "2147483647";
  priceInput.step = "1";
  priceInput.required = true;
  priceInput.value = String(service.priceMinor);
  priceLabel.append(priceInput);

  const currencyLabel = textElement("label", "Currency code");
  const currencyInput = document.createElement("input");
  currencyInput.name = "currency";
  currencyInput.type = "text";
  currencyInput.minLength = 3;
  currencyInput.maxLength = 3;
  currencyInput.pattern = "[A-Za-z]{3}";
  currencyInput.required = true;
  currencyInput.value = service.currency;
  currencyLabel.append(currencyInput);

  const activeLabel = document.createElement("label");
  activeLabel.className = "checkbox-label";
  const activeInput = document.createElement("input");
  activeInput.name = "isActive";
  activeInput.type = "checkbox";
  activeInput.checked = service.isActive;
  activeLabel.append(activeInput, document.createTextNode(" Available for new requests"));

  const actions = document.createElement("div");
  actions.className = "card-actions";
  const save = document.createElement("button");
  save.type = "submit";
  save.className = "button button-primary button-small";
  save.textContent = "Save changes";
  const cancel = makeButton("Discard edits", "button button-quiet button-small", () => {
    if (form.dataset.dirty === "true" && !window.confirm("Discard these unsaved service edits?")) return;
    clearDirty(form);
    card.replaceWith(serviceCard(service));
  });
  actions.append(save, cancel);
  form.append(titleLabel, descriptionLabel, durationLabel, priceLabel, currencyLabel, activeLabel, actions);
  watchForm(form);

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void updateService(form, service, card);
  });
  return form;
}

function serviceCard(service) {
  const card = document.createElement("article");
  card.className = "item-card";
  const title = textElement("h3", service.title);
  card.append(title);
  if (service.description) card.append(textElement("p", service.description));
  card.append(textElement("p", `${service.durationMinutes} minutes · ${formatPrice(service)}`));
  const meta = document.createElement("div");
  meta.className = "item-meta";
  meta.append(textElement("span", service.isActive ? "Active" : "Inactive", "pill"));
  card.append(meta);

  const actions = document.createElement("div");
  actions.className = "card-actions";
  const editPanel = document.createElement("div");
  editPanel.hidden = true;
  const editor = serviceEditor(service, card);
  const editButton = makeButton("Edit service", "button button-quiet button-small", () => {
    editPanel.hidden = !editPanel.hidden;
    if (!editPanel.hidden) editor.querySelector("input[name='title']").focus();
  });
  actions.append(editButton);
  card.append(actions, editPanel);
  editPanel.append(editor);
  return card;
}

function renderServices() {
  serviceList.replaceChildren();
  if (services.length === 0) {
    serviceList.append(emptyState("No services yet. Add the first one below."));
    return;
  }
  for (const service of services) serviceList.append(serviceCard(service));
}

async function updateService(form, service, card) {
  if (!requireActiveSession()) return;
  setBusy(form, true);
  const body = {
    title: formValue(form, "title"),
    description: formValue(form, "description"),
    durationMinutes: Number(formValue(form, "durationMinutes")),
    priceMinor: Number(formValue(form, "priceMinor")),
    currency: formValue(form, "currency").toUpperCase(),
    isActive: new FormData(form).get("isActive") === "on"
  };
  try {
    const result = await requestJson(`/api/owner/services/${encodeURIComponent(service.serviceId)}`, {
      method: "PATCH",
      body: JSON.stringify(body)
    });
    clearDirty(form);
    const updated = result.service;
    services = services.map((item) => item.serviceId === updated.serviceId ? updated : item);
    card.replaceWith(serviceCard(updated));
    renderMarketingServices();
    setNotice("Service updated.", "success");
  } catch (error) {
    showApiFailure("Saving the service", error);
  } finally {
    setBusy(form, false);
  }
}

async function loadServices() {
  try {
    const result = await requestJson("/api/owner/services");
    services = result.services;
    if (typeof result.publicSlug === "string" && /^ws-[a-f0-9]{32}$/.test(result.publicSlug)) {
      publicBookingLink.href = `${window.location.origin}/booking?workspace=${encodeURIComponent(result.publicSlug)}`;
      publicBookingLink.textContent = publicBookingLink.href;
      publicBookingLinkPanel.hidden = false;
    } else {
      publicBookingLinkPanel.hidden = true;
    }
    renderServices();
    renderMarketingServices();
  } catch (error) {
    renderLoadError(serviceList, "Could not load services.", loadServices);
    publicBookingLinkPanel.hidden = true;
    marketingServiceOptions.replaceChildren(emptyState("Could not load services for the campaign."));
    showApiFailure("Loading services", error);
  }
}

copyPublicBookingLinkButton.addEventListener("click", async () => {
  if (!publicBookingLink.href || publicBookingLinkPanel.hidden) return;
  try {
    await navigator.clipboard.writeText(publicBookingLink.href);
    publicBookingLinkStatus.textContent = "Booking link copied.";
  } catch {
    publicBookingLinkStatus.textContent = "Could not copy automatically. Select the link and copy it manually.";
  }
});

function renderMarketingServices() {
  marketingServiceOptions.replaceChildren();
  const activeServices = services.filter((service) => service.isActive);
  if (activeServices.length === 0) {
    marketingServiceOptions.append(emptyState("Add or activate a service before creating a campaign."));
    return;
  }
  for (const service of activeServices) {
    const label = document.createElement("label");
    label.className = "checkbox-label marketing-service-option";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.name = "serviceIds";
    checkbox.value = String(service.serviceId);
    checkbox.addEventListener("change", updateMarketingServiceSelectionLimit);
    const detail = document.createElement("span");
    detail.append(textElement("span", service.title));
    detail.append(textElement("span", formatMinorCurrency(service.priceMinor, service.currency), "muted"));
    label.append(checkbox, detail);
    marketingServiceOptions.append(label);
  }
  updateMarketingServiceSelectionLimit();
}

function updateMarketingServiceSelectionLimit() {
  const checkboxes = [...marketingServiceOptions.querySelectorAll("input[name='serviceIds']")];
  const selectedCount = checkboxes.filter((checkbox) => checkbox.checked).length;
  for (const checkbox of checkboxes) checkbox.disabled = !checkbox.checked && selectedCount >= 5;
}

function renderMarketingAvailability() {
  marketingAvailabilityOptions.replaceChildren();
  const now = Date.now();
  const horizon = now + 60 * 24 * 60 * 60 * 1000;
  const upcomingWindows = availabilityWindows.filter((windowRecord) => {
    const start = Date.parse(windowRecord.startsAt);
    const end = Date.parse(windowRecord.endsAt);
    return Number.isFinite(start) && Number.isFinite(end) && end > now && start < horizon;
  });
  const validIds = new Set(upcomingWindows.map((windowRecord) => String(windowRecord.windowId)));
  for (const id of selectedMarketingAvailabilityIds) {
    if (!validIds.has(id)) selectedMarketingAvailabilityIds.delete(id);
  }
  if (upcomingWindows.length === 0) {
    marketingAvailabilityOptions.append(emptyState("No upcoming owner-created calendar periods in the next 60 days."));
    return;
  }
  for (const windowRecord of upcomingWindows) {
    const label = document.createElement("label");
    label.className = "checkbox-label marketing-service-option";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.name = "availabilityWindowIds";
    checkbox.value = String(windowRecord.windowId);
    checkbox.checked = selectedMarketingAvailabilityIds.has(checkbox.value);
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) selectedMarketingAvailabilityIds.add(checkbox.value);
      else selectedMarketingAvailabilityIds.delete(checkbox.value);
      updateMarketingAvailabilitySelectionLimit();
    });
    const detail = document.createElement("span");
    detail.append(textElement("span", `${formatUtc(windowRecord.startsAt)} — ${formatUtc(windowRecord.endsAt)}`));
    label.append(checkbox, detail);
    marketingAvailabilityOptions.append(label);
  }
  updateMarketingAvailabilitySelectionLimit();
}

function updateMarketingAvailabilitySelectionLimit() {
  const checkboxes = [...marketingAvailabilityOptions.querySelectorAll("input[name='availabilityWindowIds']")];
  const selectedCount = checkboxes.filter((checkbox) => checkbox.checked).length;
  for (const checkbox of checkboxes) checkbox.disabled = !checkbox.checked && selectedCount >= 3;
}

function renderMarketingProviderStatus() {
  const providerSelect = marketingForm.elements.namedItem("provider");
  if (!(providerSelect instanceof HTMLSelectElement) || marketingStatus === null) return;
  const openai = providerSelect.querySelector("option[value='openai']");
  const xai = providerSelect.querySelector("option[value='xai']");
  openai.disabled = !marketingStatus.liveRequestsEnabled || !marketingStatus.costGuardConfigured ||
    !marketingStatus.providers.openai.configured || !marketingStatus.providers.openai.costGuardConfigured;
  xai.disabled = !marketingStatus.liveRequestsEnabled || !marketingStatus.costGuardConfigured ||
    !marketingStatus.providers.xai.configured || !marketingStatus.providers.xai.costGuardConfigured;
  providerSelect.value = chooseAiProviderAfterStatus(
    providerSelect.value,
    providerSelect.dataset.userSelected === "true",
    { openai: !openai.disabled, xai: !xai.disabled }
  );

  if (!marketingStatus.liveRequestsEnabled) {
    marketingProviderStatus.textContent = "Preview mode is active. Live AI requests are disabled; no provider credits can be spent.";
  } else if (!marketingStatus.costGuardConfigured) {
    marketingProviderStatus.textContent = "Live AI is blocked until monthly spend limits and prices for both selected models are configured.";
  } else {
    const available = [
      marketingStatus.providers.openai.configured && marketingStatus.providers.openai.costGuardConfigured ? "OpenAI" : "",
      marketingStatus.providers.xai.configured && marketingStatus.providers.xai.costGuardConfigured ? "Grok" : ""
    ].filter(Boolean);
    marketingProviderStatus.textContent = available.length > 0
      ? `Live generation is enabled for ${available.join(" and ")}. A selected request uses that provider's API credits.`
      : "Live generation is enabled, but no provider API keys are configured.";
  }
  updateMarketingProviderHint();
}

async function loadAiUsageSummary() {
  aiUsageRefreshButton.disabled = true;
  aiUsageStatus.textContent = "Loading AI usage…";
  try {
    const result = await requestJson("/api/owner/ai-usage/status");
    aiUsageStatus.textContent = formatAiUsageSummary(result.usage);
  } catch {
    aiUsageStatus.textContent =
      "AI usage totals could not be loaded. LUNA blocks paid requests when budget accounting cannot be verified.";
  } finally {
    aiUsageRefreshButton.disabled = false;
  }
}

async function loadMarketingStatus() {
  try {
    marketingStatus = await requestJson("/api/owner/marketing/status");
    renderMarketingProviderStatus();
  } catch {
    marketingProviderStatus.textContent = "AI setup status is unavailable. Preview mode remains available.";
  }
}

function setFormFieldValue(form, name, value) {
  const field = form.elements.namedItem(name);
  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) field.value = value;
}

function applyMarketingProfileDefaults(profile) {
  if (marketingForm.dataset.dirty === "true") return;
  if (!formValue(marketingForm, "audience")) {
    setFormFieldValue(marketingForm, "audience", profile.defaultAudience);
  }
  if (!formValue(marketingForm, "brandVoice")) {
    setFormFieldValue(marketingForm, "brandVoice", profile.brandVoice);
  }
}

async function loadMarketingProfile() {
  try {
    const result = await requestJson("/api/owner/marketing/profile");
    marketingProfile = result.profile;
    if (marketingProfileForm.dataset.dirty !== "true") {
      setFormFieldValue(marketingProfileForm, "businessName", marketingProfile.businessName);
      setFormFieldValue(marketingProfileForm, "businessSummary", marketingProfile.businessSummary);
      setFormFieldValue(marketingProfileForm, "defaultAudience", marketingProfile.defaultAudience);
      setFormFieldValue(marketingProfileForm, "brandVoice", marketingProfile.brandVoice);
      setFormFieldValue(marketingProfileForm, "constraints", marketingProfile.constraints);
    }
    applyMarketingProfileDefaults(marketingProfile);
  } catch (error) {
    showApiFailure("Loading the business profile", error);
  }
}

async function saveMarketingProfile(event) {
  event.preventDefault();
  if (!requireActiveSession()) return;
  const form = marketingProfileForm;
  setBusy(form, true);
  try {
    const result = await requestJson("/api/owner/marketing/profile", {
      method: "PUT",
      body: JSON.stringify({
        businessName: formValue(form, "businessName"),
        businessSummary: formValue(form, "businessSummary"),
        defaultAudience: formValue(form, "defaultAudience"),
        brandVoice: formValue(form, "brandVoice"),
        constraints: formValue(form, "constraints")
      })
    });
    marketingProfile = result.profile;
    clearDirty(form);
    clearMarketingIdeas();
    applyMarketingProfileDefaults(marketingProfile);
    setNotice("Business marketing profile saved in this workspace.", "success");
  } catch (error) {
    showApiFailure("Saving the business profile", error);
  } finally {
    setBusy(form, false);
  }
}

function marketingCampaignCard(campaign) {
  const card = document.createElement("article");
  card.className = "item-card marketing-campaign-card";
  const savedAt = new Date(campaign.createdAt);
  const savedLabel = Number.isNaN(savedAt.getTime()) ? "Saved campaign" : savedAt.toLocaleString();
  const providerLabel = campaign.provider === "openai" ? "OpenAI" : campaign.provider === "xai" ? "Grok" : "Preview";
  card.append(textElement("h4", campaign.brief.businessName || "Campaign draft"));
  card.append(textElement("p", providerLabel + " · " + savedLabel, "muted"));
  card.append(textElement("p", "Goal: " + campaign.brief.goal));
  card.append(textElement("p", "Audience: " + campaign.brief.audience));
  const draft = textElement("pre", campaign.draft, "marketing-draft");
  card.append(draft);

  if (campaign.feedback?.rating === "helpful") {
    const exampleLabel = document.createElement("label");
    exampleLabel.className = "checkbox-label";
    const exampleCheckbox = document.createElement("input");
    exampleCheckbox.type = "checkbox";
    exampleCheckbox.name = "marketingCampaignExample";
    exampleCheckbox.value = campaign.campaignId;
    exampleCheckbox.checked = selectedMarketingExampleIds.has(campaign.campaignId);
    exampleCheckbox.addEventListener("change", () => {
      if (exampleCheckbox.checked) selectedMarketingExampleIds.add(campaign.campaignId);
      else selectedMarketingExampleIds.delete(campaign.campaignId);
      updateMarketingExampleSelection();
    });
    exampleLabel.append(exampleCheckbox, textElement("span", "Use as a tone and structure example for the next live campaign"));
    card.append(exampleLabel);
  }

  const noteLabel = textElement("label", "Optional improvement note (no customer information)");
  const note = document.createElement("textarea");
  note.rows = 2;
  note.maxLength = 500;
  note.placeholder = "What should change in future drafts?";
  note.value = campaign.feedback?.note || "";
  noteLabel.append(note);
  card.append(noteLabel);

  const feedbackStatus = textElement(
    "p",
    campaign.feedback
      ? "Feedback saved. It is not sent to an AI provider."
      : "Feedback stays in this workspace and is not sent to an AI provider.",
    "field-hint"
  );
  card.append(feedbackStatus);

  const actions = document.createElement("div");
  actions.className = "button-row";
  const useful = makeButton(
    campaign.feedback?.rating === "helpful" ? "Marked useful" : "Useful",
    "button button-quiet button-small",
    () => { void saveMarketingCampaignFeedback(campaign, "helpful", note.value); }
  );
  const needsChanges = makeButton(
    campaign.feedback?.rating === "needs_changes" ? "Changes needed" : "Needs changes",
    "button button-quiet button-small",
    () => { void saveMarketingCampaignFeedback(campaign, "needs_changes", note.value); }
  );
  const copy = makeButton("Copy", "button button-quiet button-small", () => { void copySavedMarketingCampaign(campaign); });
  const share = makeButton("Share", "button button-quiet button-small", () => { void shareMarketingDraft(campaign.draft); });
  const createCard = makeButton("Create image card", "button button-quiet button-small", () => openMarketingVisuals(campaign.brief, campaign.draft));
  const remove = makeButton("Delete", "button button-danger button-small", () => { void deleteMarketingCampaign(campaign); });
  actions.append(useful, needsChanges, copy, share, createCard, remove);
  card.append(actions);
  updateMarketingExampleSelection();
  return card;
}

function renderMarketingVisualCard() {
  const model = createMarketingCardModel(
    currentMarketingVisualBrief,
    Number(marketingVisualService.value),
    marketingVisualPalette.value
  );
  const context = marketingVisualCanvas.getContext("2d");
  if (!model || !context || !drawMarketingCard(context, model)) {
    marketingVisualSummary.textContent = "Select a service with a name and price to create the card.";
    marketingVisualDownloadButton.disabled = true;
    marketingVisualShareButton.disabled = true;
    return;
  }
  marketingVisualSummary.textContent = model.discountPercent && model.discountedPrice
    ? `${model.businessName} · ${model.serviceTitle} · ${model.price} → ${model.discountedPrice} (${model.discountPercent}% off)`
    : `${model.businessName} · ${model.serviceTitle} · ${model.price}`;
  marketingVisualCanvas.setAttribute("aria-label", `Campaign image preview: ${marketingVisualSummary.textContent}`);
  marketingVisualDownloadButton.disabled = false;
  marketingVisualShareButton.disabled = false;
}

function openMarketingVisuals(brief, caption = "") {
  if (!brief || !Array.isArray(brief.services) || brief.services.length === 0) {
    setNotice("This campaign has no service facts for an image card.", "error");
    return;
  }
  currentMarketingVisualBrief = brief;
  currentMarketingVisualCaption = caption;
  marketingVisualService.replaceChildren();
  brief.services.forEach((service, index) => {
    const option = document.createElement("option");
    option.value = String(index);
    option.textContent = `${service.title || "Service"} · ${service.price || "Price unavailable"}`;
    marketingVisualService.append(option);
  });
  marketingVisualPanel.hidden = false;
  renderMarketingVisualCard();
  marketingVisualPanel.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

function downloadMarketingVisualCard() {
  const model = createMarketingCardModel(
    currentMarketingVisualBrief,
    Number(marketingVisualService.value),
    marketingVisualPalette.value
  );
  if (!model || marketingVisualDownloadButton.disabled) return;
  marketingVisualCanvas.toBlob((blob) => {
    if (!blob) {
      setNotice("The image could not be created. Please try again.", "error");
      return;
    }
    const slug = `${model.businessName}-${model.serviceTitle}`
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/gi, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 72)
      .toLowerCase() || "luna-campaign";
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${slug}-campaign.png`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice("Campaign image downloaded as a PNG.", "success");
  }, "image/png");
}

async function shareMarketingDraft(text) {
  const result = await shareMarketingContent(navigator, {
    title: "LUNA campaign draft",
    text
  });
  showMarketingShareResult(result, "Campaign draft");
}

function showMarketingShareResult(result, sharedItem) {
  if (result === "cancelled") return;
  if (result === "unavailable") {
    setNotice("Sharing is not available here. Use Copy draft or Download PNG instead.", "error");
  } else if (result === "failed") {
    setNotice("The share sheet could not be opened. Copy the draft or download the image instead.", "error");
  } else if (result === "shared_file") {
    setNotice(`${sharedItem} image and text shared.`, "success");
  } else if (result === "shared_text") {
    setNotice(sharedItem === "Campaign image"
      ? "This device cannot share images here. Campaign text was shared; download the PNG to attach it manually."
      : "Campaign draft shared.", "success");
  }
}

function marketingVisualPngFile(model) {
  if (typeof File !== "function") return undefined;
  try {
    const dataUrl = marketingVisualCanvas.toDataURL("image/png");
    if (!dataUrl.startsWith("data:image/png;base64,")) return undefined;
    const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    const slug = `${model.businessName}-${model.serviceTitle}`
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/gi, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 72)
      .toLowerCase() || "luna-campaign";
    return new File([bytes], `${slug}-campaign.png`, { type: "image/png" });
  } catch {
    return undefined;
  }
}

async function shareMarketingVisualCard() {
  const model = createMarketingCardModel(
    currentMarketingVisualBrief,
    Number(marketingVisualService.value),
    marketingVisualPalette.value
  );
  if (!model || marketingVisualShareButton.disabled) return;
  const file = marketingVisualPngFile(model);
  const result = await shareMarketingContent(navigator, {
    title: "LUNA campaign image",
    text: currentMarketingVisualCaption || marketingVisualSummary.textContent,
    ...(file ? { files: [file] } : {})
  });
  showMarketingShareResult(result, "Campaign image");
}

function updateMarketingExampleSelection() {
  const checkboxes = [...marketingCampaignList.querySelectorAll("input[name='marketingCampaignExample']")];
  for (const checkbox of checkboxes) {
    checkbox.disabled = !checkbox.checked && selectedMarketingExampleIds.size >= 2;
  }
  if (marketingExampleStatus) {
    const count = selectedMarketingExampleIds.size;
    marketingExampleStatus.textContent = count === 0
      ? "Only drafts marked Useful can be selected. Choose up to 2. For a confirmed live request, the first 3,000 characters of each selected draft are sent to the chosen provider for tone and structure only. Preview ignores these examples."
      : `${count} example${count === 1 ? "" : "s"} selected for one live request. Preview ignores them; a live request will ask you to confirm before sending them.`;
  }
}

function renderMarketingCampaigns() {
  marketingCampaignList.replaceChildren();
  if (marketingCampaigns.length === 0) {
    marketingCampaignList.append(emptyState("No campaign drafts saved yet."));
  } else {
    for (const campaign of marketingCampaigns) {
      marketingCampaignList.append(marketingCampaignCard(campaign));
    }
  }
  marketingHistoryMoreButton.hidden = !marketingCampaignsHaveMore;
  updateMarketingExampleSelection();
}

async function loadMarketingCampaigns(append = false) {
  const offset = append ? marketingCampaigns.length : 0;
  try {
    const result = await requestJson("/api/owner/marketing/campaigns?offset=" + String(offset));
    marketingCampaigns = append ? marketingCampaigns.concat(result.campaigns) : result.campaigns;
    marketingCampaignsHaveMore = result.hasMore === true;
    renderMarketingCampaigns();
  } catch (error) {
    if (!append) renderLoadError(marketingCampaignList, "Could not load saved campaigns.", () => {
      void loadMarketingCampaigns(false);
    });
    showApiFailure("Loading saved campaigns", error);
  }
}

async function saveMarketingCampaign() {
  if (!requireActiveSession() || currentMarketingCampaign === null) return;
  marketingSaveButton.disabled = true;
  try {
    const result = await requestJson("/api/owner/marketing/campaigns", {
      method: "POST",
      body: JSON.stringify(currentMarketingCampaign)
    });
    currentMarketingCampaign = null;
    marketingSaveButton.textContent = "Saved to history";
    marketingCampaigns = [result.campaign, ...marketingCampaigns].slice(0, 25);
    marketingCampaignsHaveMore = marketingCampaignsHaveMore || marketingCampaigns.length === 25;
    renderMarketingCampaigns();
    setNotice("Campaign draft saved in this workspace.", "success");
  } catch (error) {
    marketingSaveButton.disabled = false;
    showApiFailure("Saving the campaign draft", error);
  }
}

async function saveMarketingCampaignFeedback(campaign, rating, noteText) {
  if (!requireActiveSession()) return;
  const note = noteText.trim();
  if (note.length > 500) {
    setNotice("Keep the feedback note under 500 characters.", "error");
    return;
  }
  try {
    const result = await requestJson(
      "/api/owner/marketing/campaigns/" + encodeURIComponent(campaign.campaignId) + "/feedback",
      { method: "PATCH", body: JSON.stringify({ rating, note }) }
    );
    marketingCampaigns = marketingCampaigns.map((item) =>
      item.campaignId === campaign.campaignId ? { ...item, feedback: result.feedback } : item
    );
    if (result.feedback.rating !== "helpful") selectedMarketingExampleIds.delete(campaign.campaignId);
    renderMarketingCampaigns();
    setNotice("Campaign feedback saved in this workspace.", "success");
  } catch (error) {
    showApiFailure("Saving campaign feedback", error);
  }
}

async function deleteMarketingCampaign(campaign) {
  if (!requireActiveSession() || !window.confirm("Delete this saved campaign draft and its feedback?")) return;
  try {
    await requestJson("/api/owner/marketing/campaigns/" + encodeURIComponent(campaign.campaignId), {
      method: "DELETE"
    });
    selectedMarketingExampleIds.delete(campaign.campaignId);
    await loadMarketingCampaigns(false);
    setNotice("Saved campaign draft deleted.", "success");
  } catch (error) {
    showApiFailure("Deleting the saved campaign", error);
  }
}

async function copySavedMarketingCampaign(campaign) {
  try {
    await navigator.clipboard.writeText(campaign.draft);
    setNotice("Saved campaign draft copied.", "success");
  } catch {
    setNotice("Could not copy the draft. Select its text and copy it manually.", "error");
  }
}

function updateMarketingProviderHint() {
  const provider = formValue(marketingForm, "provider");
  marketingProviderHint.textContent = provider === "mock"
    ? "Preview mode does not use OpenAI, Grok, or API credits."
    : "This sends your saved marketing profile, selected service details, and campaign brief to the chosen provider, using its API credits. The feature does not read Telegram chats or client booking records.";
}

function renderMarketingIdeas(ideas) {
  marketingIdeasList.replaceChildren();
  for (const idea of ideas) {
    const card = document.createElement("article");
    card.className = "marketing-idea-card";
    card.append(textElement("h4", idea.title));
    card.append(textElement("p", "Goal: " + idea.goal));
    card.append(textElement("p", "Audience: " + idea.audience));
    card.append(makeButton("Use this idea", "button button-quiet button-small", () => applyMarketingIdea(idea)));
    marketingIdeasList.append(card);
  }
  marketingIdeasPanel.hidden = false;
}

function clearMarketingIdeas() {
  marketingIdeasList.replaceChildren();
  marketingIdeasStatus.textContent = "";
  marketingIdeasPanel.hidden = true;
}

function applyMarketingIdea(idea) {
  const currentGoal = formValue(marketingForm, "goal");
  const currentAudience = formValue(marketingForm, "audience");
  if ((currentGoal || currentAudience) && !window.confirm("Replace the current campaign goal and audience with this idea?")) return;
  setFormFieldValue(marketingForm, "goal", idea.goal);
  setFormFieldValue(marketingForm, "audience", idea.audience);
  for (const name of ["goal", "audience"]) {
    marketingForm.elements.namedItem(name).dispatchEvent(new Event("input", { bubbles: true }));
  }
  setNotice("Campaign goal and audience filled from the selected idea. Review them before creating the draft.", "success");
}

async function suggestMarketingIdeas() {
  if (!requireActiveSession()) return;
  const provider = formValue(marketingForm, "provider");
  const serviceIds = [...marketingServiceOptions.querySelectorAll("input[name='serviceIds']:checked")]
    .map((checkbox) => checkbox.value);
  if (serviceIds.length === 0) {
    setNotice("Select at least one active service to get campaign ideas.", "error");
    return;
  }

  marketingIdeasButton.disabled = true;
  marketingIdeasList.replaceChildren();
  marketingIdeasStatus.textContent = "Preparing campaign ideas…";
  marketingIdeasPanel.hidden = false;
  try {
    let approvedFactsHash;
    if (provider !== "mock") {
      const preview = await requestJson("/api/owner/marketing/ideas", {
        method: "POST",
        body: JSON.stringify({ provider: "mock", serviceIds, estimateProvider: provider })
      });
      if (typeof preview.factsHash !== "string" || !/^[a-f0-9]{64}$/.test(preview.factsHash)) {
        throw new Error("Campaign facts could not be confirmed.");
      }
      if (preview.usageQuote?.provider !== provider || typeof preview.usageQuote.quoteHash !== "string") {
        throw new Error("The request cost could not be estimated. No provider request was sent.");
      }
      approvedFactsHash = preview.factsHash;
      const profileDetails = [
        preview.facts.businessName && `Business name: ${JSON.stringify(preview.facts.businessName)}`,
        preview.facts.businessSummary && `Business facts: ${JSON.stringify(preview.facts.businessSummary)}`,
        preview.facts.defaultAudience && `Typical audience: ${JSON.stringify(preview.facts.defaultAudience)}`,
        preview.facts.brandVoice && `Brand voice: ${JSON.stringify(preview.facts.brandVoice)}`,
        preview.facts.constraints && `Marketing restrictions: ${JSON.stringify(preview.facts.constraints)}`
      ].filter(Boolean).join("\n");
      const serviceDetails = preview.facts.services
        .map((service) => `${JSON.stringify(service.title)}${service.description ? ` — ${JSON.stringify(service.description)}` : ""}`)
        .join("\n");
      if (!await confirmProviderReview({
        provider,
        usageQuote: preview.usageQuote,
        sections: [
          { title: "Business profile", content: profileDetails || "(none provided)" },
          { title: "Selected services", content: serviceDetails || "(none selected)" }
        ]
      })) {
        marketingIdeasStatus.textContent = "No provider request was sent.";
        return;
      }
    }

    const result = await requestJson("/api/owner/marketing/ideas", {
      method: "POST",
      body: JSON.stringify(provider === "mock"
        ? { provider, serviceIds }
        : {
          provider,
          serviceIds,
          approvedFactsHash,
          approvedUsageQuoteHash: preview.usageQuote.quoteHash
        })
    });
    renderMarketingIdeas(result.ideas);
    marketingIdeasStatus.textContent = result.provider === "mock"
      ? "Preview ideas created without an AI API call. No provider credits were used."
      : `Ideas created by ${result.provider === "openai" ? "OpenAI" : "Grok"}. Review before applying.`;
    setNotice(result.provider === "mock" ? "Campaign ideas are ready to review." : "AI campaign ideas are ready to review.", "success");
  } catch (error) {
    if (error instanceof ApiError && error.code === "marketing_facts_changed") {
      marketingIdeasStatus.textContent = "The profile or selected services changed after review. Try again.";
      setNotice("Campaign facts changed after review. Check the profile and try again.", "error");
    } else if (error instanceof ApiError && error.code === "ai_cost_estimate_changed") {
      marketingIdeasStatus.textContent = "The provider cost estimate changed. Review the updated estimate before sending.";
      setNotice("The provider cost estimate changed. Start again to review the new estimate; no request was sent.", "error");
    } else {
      marketingIdeasStatus.textContent = "Campaign ideas could not be prepared.";
      showApiFailure("Suggesting campaign ideas", error);
    }
  } finally {
    marketingIdeasButton.disabled = false;
  }
}

async function createMarketingDraft(event) {
  event.preventDefault();
  if (!requireActiveSession()) return;
  const form = marketingForm;
  const provider = formValue(form, "provider");
  const serviceIds = [...marketingServiceOptions.querySelectorAll("input[name='serviceIds']:checked")]
    .map((checkbox) => checkbox.value);
  if (serviceIds.length === 0) {
    setNotice("Select at least one active service for this campaign.", "error");
    return;
  }
  const exampleIds = provider === "mock" ? [] : [...selectedMarketingExampleIds];
  const discountText = formValue(form, "discountPercent");
  const availabilityWindowIds = [...selectedMarketingAvailabilityIds];
  const requestBody = {
    provider,
    serviceIds,
    ...(discountText === "" ? {} : { discountPercent: Number(discountText) }),
    availabilityWindowIds,
    goal: formValue(form, "goal"),
    audience: formValue(form, "audience"),
    brandVoice: formValue(form, "brandVoice"),
    constraints: formValue(form, "constraints"),
    campaignExampleIds: exampleIds
  };
  setBusy(form, true);
  let approvedBriefHash;
  let approvedUsageQuoteHash;
  try {
    if (provider !== "mock") {
      const preview = await requestJson("/api/owner/marketing/generate", {
        method: "POST",
        body: JSON.stringify({
          ...requestBody,
          provider: "mock",
          estimateProvider: provider,
          campaignExampleIds: exampleIds
        })
      });
      if (typeof preview.briefHash !== "string" || !/^[a-f0-9]{64}$/.test(preview.briefHash)) {
        throw new Error("Campaign preview could not be confirmed.");
      }
      if (preview.usageQuote?.provider !== provider || typeof preview.usageQuote.quoteHash !== "string") {
        throw new Error("The request cost could not be estimated. No provider request was sent.");
      }
      approvedBriefHash = preview.briefHash;
      approvedUsageQuoteHash = preview.usageQuote.quoteHash;
      const reviewedExamples = exampleIds.map((id) => marketingCampaigns.find((campaign) =>
        campaign.campaignId === id && campaign.feedback?.rating === "helpful"));
      if (reviewedExamples.some((campaign) => campaign === undefined)) {
        setNotice("A selected style example is no longer available in saved history. Reload history and review your selection.", "error");
        return;
      }
      const brief = preview.brief;
      const profileDetails = [
        `Business name: ${JSON.stringify(brief.businessName)}`,
        `Business facts: ${JSON.stringify(brief.businessSummary)}`
      ].join("\n");
      const serviceDetails = brief.services.map((service) => [
        `Service: ${JSON.stringify(service.title)}`,
        `Description: ${JSON.stringify(service.description)}`,
        `Price: ${service.price}`,
        ...(service.discountPercent === undefined ? [] : [
          `Owner-set discount: ${service.discountPercent}%`,
          `Calculated promotional price: ${service.discountedPrice}`
        ])
      ].join("\n")).join("\n\n");
      const campaignDetails = [
        `Goal: ${JSON.stringify(brief.goal)}`,
        `Audience: ${JSON.stringify(brief.audience)}`,
        `Brand voice: ${JSON.stringify(brief.brandVoice)}`,
        `Restrictions: ${JSON.stringify(brief.constraints)}`
      ].join("\n");
      const openings = brief.availabilityWindows || [];
      const openingDetails = openings.length === 0
        ? "(none selected)"
        : openings.map((opening) => `${opening.startsAt} — ${opening.endsAt} UTC`).join("\n");
      const exampleDetails = reviewedExamples.length === 0
        ? "(none selected)"
        : reviewedExamples.map((campaign, index) => {
          const exampleText = campaign.draft.slice(0, 3_000);
          const excerpt = campaign.draft.length > 3_000 ? "first 3,000 characters" : "full draft";
          return `Example ${index + 1} (${excerpt}, tone and structure only):\n${JSON.stringify(exampleText)}`;
        }).join("\n\n");
      if (!await confirmProviderReview({
        provider,
        usageQuote: preview.usageQuote,
        sections: [
          { title: "Business profile sent", content: profileDetails },
          { title: "Campaign brief sent", content: campaignDetails },
          { title: "Selected active services sent", content: serviceDetails },
          { title: "Selected free calendar periods sent (availability may change)", content: openingDetails },
          { title: "Selected campaign examples sent", content: exampleDetails }
        ]
      })) {
        setNotice("No provider request was sent.", "info");
        return;
      }
      selectedMarketingExampleIds.clear();
      renderMarketingCampaigns();
    }
    const result = await requestJson("/api/owner/marketing/generate", {
      method: "POST",
      body: JSON.stringify(provider === "mock" ? requestBody : {
        ...requestBody,
        approvedBriefHash,
        approvedUsageQuoteHash
      })
    });
    marketingDraft.textContent = result.draft;
    marketingResult.hidden = false;
    marketingDraft.dataset.provider = result.provider;
    currentMarketingCampaign = { provider: result.provider, brief: result.brief, draft: result.draft };
    currentMarketingVisualBrief = null;
    currentMarketingVisualCaption = "";
    marketingVisualPanel.hidden = true;
    marketingVisualShareButton.disabled = true;
    marketingSaveButton.disabled = false;
    marketingSaveButton.textContent = "Save to history";
    setNotice(result.provider === "mock"
      ? "Preview draft created without an AI API call. Saved examples were not used."
      : result.exampleCount > 0
        ? `Campaign draft created using ${result.exampleCount} selected style example${result.exampleCount === 1 ? "" : "s"}.`
        : "Campaign draft created.", "success");
  } catch (error) {
    if (error instanceof ApiError && error.code === "marketing_facts_changed") {
      setNotice("The selected prices or calendar periods changed after review. Check the current campaign details and confirm again.", "error");
    } else if (error instanceof ApiError && error.code === "ai_cost_estimate_changed") {
      setNotice("The provider cost estimate changed. Review the updated estimate before sending; no request was sent.", "error");
    } else {
      showApiFailure("Creating the campaign draft", error);
    }
  } finally {
    setBusy(form, false);
  }
}

async function copyMarketingDraft() {
  const text = marketingDraft.textContent;
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    setNotice("Campaign draft copied.", "success");
  } catch {
    setNotice("Could not copy the draft. Select its text and copy it manually.", "error");
  }
}

function requestCard(request) {
  const card = document.createElement("article");
  card.className = "item-card";
  card.append(textElement("h3", request.clientName));
  card.append(textElement("p", request.serviceTitle));
  card.append(textElement("p", `${request.contactMethod === "phone" ? "Phone" : "Email"}: ${request.contactValue}`));
  card.append(textElement("p", `Requested time: ${formatAtOffset(request.preferredAt, request.timezoneOffsetMinutes)}`));
  card.append(textElement("p", request.followUpConsentStatus === "active"
    ? "Optional follow-up consent: given" : "Optional follow-up consent: not given", "field-hint"));

  const form = document.createElement("form");
  form.className = "form-stack confirm-form";
  const timeLabel = textElement("label", "Appointment start time");
  const timeInput = document.createElement("input");
  timeInput.name = "startAt";
  timeInput.type = "datetime-local";
  timeInput.required = true;
  timeInput.value = localDateTimeWithOffset(request.preferredAt, request.timezoneOffsetMinutes);
  timeLabel.append(timeInput);
  const offsetLabel = textElement("label", "UTC offset for selected time");
  const offsetSelect = document.createElement("select");
  offsetSelect.name = "utcOffset";
  offsetSelect.required = true;
  setOffsetOptions(offsetSelect, request.timezoneOffsetMinutes);
  offsetLabel.append(offsetSelect);
  form.append(timeLabel, offsetLabel);
  form.append(textElement("p", "Confirming checks this time against your saved availability and other appointments.", "field-hint"));
  const confirmButton = document.createElement("button");
  confirmButton.type = "submit";
  confirmButton.className = "button button-primary button-small";
  confirmButton.textContent = "Confirm appointment";
  form.append(confirmButton);
  watchForm(form);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void confirmRequest(form, request, card);
  });
  card.append(form);
  return card;
}

function renderRequests() {
  requestList.replaceChildren();
  if (requests.length === 0) {
    requestList.append(emptyState("No pending requests."));
    return;
  }
  for (const request of requests) requestList.append(requestCard(request));
}

function clientCard(client) {
  const card = document.createElement("article");
  card.className = "item-card";
  card.dataset.clientId = client.clientId;
  card.append(textElement("h3", client.name));
  card.append(textElement("p", client.sourceDetail ? `${client.source} · ${client.sourceDetail}` : client.source, "field-hint"));
  if (client.contactLabel && client.contactValue) {
    card.append(textElement("p", `${client.contactLabel}: ${client.contactValue}`));
  }
  if (client.profileUrl) {
    const link = document.createElement("a");
    link.href = client.profileUrl;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Open profile or conversation";
    card.append(link);
  }
  const notes = document.createElement("details");
  notes.className = "form-disclosure client-notes-disclosure";
  notes.addEventListener("toggle", () => {
    if (notes.open && notes.dataset.loaded !== "true") void loadClientNotes(client, notesList, loadOlderButton);
  });
  const summary = document.createElement("summary");
  summary.textContent = "Private notes";
  notes.append(summary);
  notes.append(textElement("p", "These notes stay in this workspace and are not sent to AI.", "field-hint"));

  const noteForm = document.createElement("form");
  noteForm.className = "form-stack";
  const noteLabel = document.createElement("label");
  noteLabel.textContent = "Add a note";
  const noteInput = document.createElement("textarea");
  noteInput.name = "body";
  noteInput.rows = 3;
  noteInput.maxLength = 3_000;
  noteInput.required = true;
  noteInput.autocomplete = "off";
  noteForm.dataset.clientNoteForm = "true";
  noteLabel.append(noteInput);
  const noteVoiceGroup = document.createElement("div");
  noteVoiceGroup.className = "voice-input-group";
  const noteVoiceButton = document.createElement("button");
  noteVoiceButton.type = "button";
  noteVoiceButton.className = "button button-quiet button-small";
  noteVoiceButton.textContent = "Dictate";
  const noteVoiceStatus = textElement("p", "Uses the language selected in Business Assistant. Review and edit before saving; typing remains available.", "field-hint");
  noteVoiceStatus.setAttribute("role", "status");
  noteVoiceStatus.setAttribute("aria-live", "polite");
  wireVoiceInputButton(noteVoiceButton, noteInput, noteVoiceStatus, "private note");
  noteVoiceGroup.append(noteLabel, noteVoiceButton);
  noteForm.append(noteVoiceGroup, noteVoiceStatus);
  const submitButton = document.createElement("button");
  submitButton.type = "submit";
  submitButton.className = "button button-primary";
  submitButton.textContent = "Save note";
  noteForm.append(submitButton);
  const noteStatus = textElement("p", "", "field-hint");
  noteStatus.setAttribute("role", "status");
  noteStatus.setAttribute("aria-live", "polite");
  noteForm.append(noteStatus);
  const preservedNoteDraft = pendingClientNoteDrafts.get(client.clientId);
  if (typeof preservedNoteDraft === "string") {
    noteInput.value = preservedNoteDraft;
    pendingClientNoteDrafts.delete(client.clientId);
    noteVoiceStatus.textContent = "Unsaved note text was restored after the client list refreshed. Review it before saving.";
  }
  const notesList = document.createElement("div");
  notesList.className = "stack-list client-note-list";
  notesList.append(emptyState("Open this section to load notes."));
  const loadOlderButton = makeButton("Load older notes", "button button-quiet button-small", () => {
    void loadClientNotes(client, notesList, loadOlderButton, true);
  });
  loadOlderButton.hidden = true;
  watchForm(noteForm);
  if (typeof preservedNoteDraft === "string") {
    noteInput.dispatchEvent(new Event("input", { bubbles: true }));
  }
  noteForm.addEventListener("submit", (event) => {
    void createClientNote(event, client, noteForm, notesList, loadOlderButton, noteStatus, noteVoiceStatus);
  });
  notes.append(noteForm, notesList, loadOlderButton);
  card.append(notes);
  return card;
}

function renderClientNotes(clientId, notesList, loadOlderButton) {
  const state = clientNotesById.get(clientId);
  notesList.replaceChildren();
  if (!state || state.notes.length === 0) {
    notesList.append(emptyState("No notes for this client yet."));
  } else {
    for (const note of state.notes) {
      const noteCard = document.createElement("article");
      noteCard.className = "item-card client-note-card";
      const date = new Date(note.createdAt);
      noteCard.append(textElement("p", Number.isFinite(date.getTime()) ? date.toLocaleString() : "Saved note", "field-hint"));
      const body = textElement("p", note.body, "client-note-body");
      noteCard.append(body);
      notesList.append(noteCard);
    }
  }
  loadOlderButton.hidden = !state || state.nextOffset === null;
}

async function loadClientNotes(client, notesList, loadOlderButton, append = false) {
  const current = clientNotesById.get(client.clientId);
  const offset = append && current && Number.isSafeInteger(current.nextOffset) ? current.nextOffset : 0;
  if (!append) notesList.replaceChildren(textElement("p", "Loading private notes…", "muted"));
  loadOlderButton.disabled = true;
  try {
    const result = await requestJson(`/api/owner/clients/${encodeURIComponent(client.clientId)}/notes?offset=${offset}`);
    const notes = append && current ? current.notes.concat(result.notes) : result.notes;
    clientNotesById.set(client.clientId, {
      notes,
      nextOffset: result.hasMore === true && Number.isSafeInteger(result.nextOffset) ? result.nextOffset : null
    });
    const details = notesList.closest("details");
    if (details instanceof HTMLDetailsElement) details.dataset.loaded = "true";
    renderClientNotes(client.clientId, notesList, loadOlderButton);
  } catch (error) {
    renderLoadError(notesList, "Could not load private notes.", () => {
      void loadClientNotes(client, notesList, loadOlderButton, append);
    });
    showApiFailure("Loading private notes", error);
  } finally {
    loadOlderButton.disabled = false;
  }
}

async function createClientNote(event, client, form, notesList, loadOlderButton, noteStatus, noteVoiceStatus) {
  event.preventDefault();
  if (ownerAssistant.voiceInputInProgress()) {
    noteVoiceStatus.textContent = "Dictation is still active. Wait for it to finish, review the note, then save.";
    return;
  }
  if (!requireActiveSession()) return;
  setBusy(form, true);
  noteStatus.textContent = "";
  try {
    const result = await requestJson(`/api/owner/clients/${encodeURIComponent(client.clientId)}/notes`, {
      method: "POST",
      body: JSON.stringify({ body: formValue(form, "body") })
    });
    clearDirty(form);
    form.reset();
    const current = clientNotesById.get(client.clientId) ?? { notes: [], nextOffset: null };
    current.notes = [result.note, ...current.notes].slice(0, 50);
    clientNotesById.set(client.clientId, current);
    noteVoiceStatus.textContent = "Uses the language selected in Business Assistant. Review and edit before saving; typing remains available.";
    noteStatus.textContent = "Private note saved.";
    renderClientNotes(client.clientId, notesList, loadOlderButton);
    const details = notesList.closest("details");
    if (details instanceof HTMLDetailsElement) details.dataset.loaded = "true";
  } catch (error) {
    showApiFailure("Saving the private note", error);
  } finally {
    setBusy(form, false);
  }
}

function preserveClientNoteDraftsAndStopVoice() {
  const activeControls = ownerAssistant.voiceInputControlsWithin(clientList);
  if (activeControls !== null && activeControls.input instanceof HTMLTextAreaElement) {
    const activeCard = activeControls.input.closest("[data-client-id]");
    const activeClientId = activeCard?.dataset.clientId;
    if (activeClientId && activeControls.input.value !== "") {
      pendingClientNoteDrafts.set(activeClientId, activeControls.input.value);
    }
  }
  for (const card of clientList.querySelectorAll("[data-client-id]")) {
    const clientId = card.dataset.clientId;
    const noteForm = card.querySelector("form[data-client-note-form]");
    const noteInput = noteForm?.querySelector("textarea[name='body']");
    if (clientId && noteInput instanceof HTMLTextAreaElement && noteInput.value !== "") {
      pendingClientNoteDrafts.set(clientId, noteInput.value);
    }
  }
  ownerAssistant.stopVoiceInputForTarget(
    clientList,
    "Dictation stopped because the client list refreshed."
  );
}

function renderClients() {
  preserveClientNoteDraftsAndStopVoice();
  clientList.replaceChildren();
  if (clients.length === 0) {
    clientList.append(emptyState("No clients yet. Add your first client above."));
  } else {
    for (const client of clients) clientList.append(clientCard(client));
  }
  ownerAssistant.refreshVoiceButtons();
  clientLoadMoreButton.hidden = clientsNextOffset === null;
}

async function loadClients(append = false) {
  const offset = append && Number.isSafeInteger(clientsNextOffset) ? clientsNextOffset : 0;
  try {
    const result = await requestJson(`/api/owner/clients?offset=${offset}`);
    clients = append ? clients.concat(result.clients) : result.clients;
    clientsNextOffset = result.hasMore === true && Number.isSafeInteger(result.nextOffset)
      ? result.nextOffset : null;
    renderClients();
  } catch (error) {
    const showLoadError = handleClientListLoadFailure({
      sessionActive: authenticated && !sessionExpired,
      clearPendingDrafts: () => pendingClientNoteDrafts.clear(),
      stopVoiceInput: () => ownerAssistant.stopVoiceInput("Dictation stopped because the owner session is no longer active."),
      preserveDrafts: preserveClientNoteDraftsAndStopVoice,
      renderError: () => renderLoadError(clientList, "Could not load client cards.", () => loadClients(false))
    });
    if (!showLoadError) return;
    showApiFailure("Loading clients", error);
  }
}

async function createClient(event) {
  event.preventDefault();
  if (ownerAssistant.voiceInputInProgress()) {
    clientVoiceStatus.textContent = "Dictation is still active. Wait for it to finish, review the text, then save the client.";
    return;
  }
  if (!requireActiveSession()) return;
  setBusy(clientCreateForm, true);
  clientFormStatus.textContent = "";
  const body = {
    name: formValue(clientCreateForm, "name"),
    source: formValue(clientCreateForm, "source"),
    sourceDetail: formValue(clientCreateForm, "sourceDetail"),
    contactLabel: formValue(clientCreateForm, "contactLabel"),
    contactValue: formValue(clientCreateForm, "contactValue"),
    profileUrl: formValue(clientCreateForm, "profileUrl")
  };
  try {
    const result = await requestJson("/api/owner/clients", { method: "POST", body: JSON.stringify(body) });
    clearDirty(clientCreateForm);
    clientCreateForm.reset();
    clientVoiceStatus.textContent = "Uses the language selected in Business Assistant. Review dictated text and save manually. Typing remains available if dictation is unavailable.";
    clients.unshift(result.client);
    clients = clients.slice(0, 50);
    if (clientsNextOffset !== null) clientsNextOffset = 50;
    clientFormStatus.textContent = "Client saved.";
    renderClients();
  } catch (error) {
    showApiFailure("Saving the client", error);
  } finally {
    setBusy(clientCreateForm, false);
  }
}

async function loadRequests() {
  try {
    const result = await requestJson("/api/owner/booking-requests");
    requests = result.requests;
    renderRequests();
  } catch (error) {
    renderLoadError(requestList, "Could not load pending requests.", loadRequests);
    showApiFailure("Loading requests", error);
  }
}

async function confirmRequest(form, request, card) {
  if (!requireActiveSession()) return;
  const startAt = offsetDateTimeInput(formValue(form, "startAt"), Number(formValue(form, "utcOffset")));
  if (!startAt) {
    setNotice("Choose a valid appointment time and UTC offset.", "error");
    return;
  }
  setBusy(form, true);
  try {
    await requestJson(`/api/owner/booking-requests/${encodeURIComponent(request.requestId)}/confirm`, {
      method: "POST",
      body: JSON.stringify({ startAt })
    });
    clearDirty(form);
    requests = requests.filter((item) => item.requestId !== request.requestId);
    card.remove();
    if (requests.length === 0) requestList.replaceChildren(emptyState("No pending requests."));
    setNotice("Appointment confirmed.", "success");
    await Promise.all([loadAppointments(), loadOwnerAttention()]);
  } catch (error) {
    showApiFailure("Confirming the appointment", error);
  } finally {
    setBusy(form, false);
  }
}

function availabilityCard(windowRecord) {
  const card = document.createElement("article");
  card.className = "item-card";
  card.append(textElement("h3", "One-time availability"));
  card.append(textElement("p", `${formatUtc(windowRecord.startsAt)} — ${formatUtc(windowRecord.endsAt)}`));
  card.append(makeButton("Remove window", "button button-danger button-small", () => {
    if (!window.confirm("Remove this availability window? Existing appointments will remain on the calendar.")) return;
    void removeAvailabilityWindow(windowRecord, card);
  }));
  return card;
}

function renderAvailability() {
  availabilityList.replaceChildren();
  if (availabilityWindows.length === 0) {
    availabilityList.append(emptyState("No availability windows added yet."));
    return;
  }
  for (const windowRecord of availabilityWindows) availabilityList.append(availabilityCard(windowRecord));
}

async function loadAvailability() {
  try {
    const result = await requestJson("/api/owner/availability-windows");
    availabilityWindows = result.windows;
    renderAvailability();
    renderMarketingAvailability();
  } catch (error) {
    renderLoadError(availabilityList, "Could not load availability windows.", loadAvailability);
    showApiFailure("Loading availability", error);
  }
}

async function removeAvailabilityWindow(windowRecord, card) {
  if (!requireActiveSession()) return;
  try {
    await api(`/api/owner/availability-windows/${encodeURIComponent(windowRecord.windowId)}`, { method: "DELETE" });
    availabilityWindows = availabilityWindows.filter((item) => item.windowId !== windowRecord.windowId);
    selectedMarketingAvailabilityIds.delete(String(windowRecord.windowId));
    card.remove();
    renderMarketingAvailability();
    if (availabilityWindows.length === 0) availabilityList.replaceChildren(emptyState("No availability windows added yet."));
    setNotice("Availability window removed.", "success");
  } catch (error) {
    showApiFailure("Removing the availability window", error);
  }
}

function appointmentCard(appointment) {
  const card = document.createElement("article");
  card.className = "item-card";
  const title = textElement("h4", appointment.serviceTitle);
  const statusLabel = appointment.status === "completed" ? "Completed"
    : appointment.status === "cancelled" ? "Cancelled" : "Confirmed";
  const status = textElement("span", statusLabel,
    appointment.status === "cancelled" ? "pill pill-cancelled" : "pill");
  card.append(title, status);
  if (appointment.clientName) card.append(textElement("p", `Client: ${appointment.clientName}`));
  card.append(textElement("p", `${formatAtOffset(appointment.startAt, appointment.utcOffsetMinutes)} — ${formatAtOffset(appointment.endAt, appointment.utcOffsetMinutes)}`));
  if (appointment.status === "confirmed") {
    card.append(makeButton("Cancel appointment", "button button-danger button-small", () => {
      if (!window.confirm("Cancel this appointment? The appointment will remain in the calendar as cancelled.")) return;
      void cancelAppointment(appointment, card, status);
    }));
    if (Date.parse(appointment.endAt) <= Date.now()) {
      card.append(makeButton("Mark visit complete", "button button-primary button-small", () => {
        if (!window.confirm("Mark this visit complete? Contact details will be kept only if the client opted in.")) return;
        void completeAppointment(appointment);
      }));
    }
  }
  return card;
}

function renderAppointments() {
  appointmentList.replaceChildren();
  if (appointments.length === 0) {
    appointmentList.append(emptyState("No appointments yet."));
    return;
  }
  const byDay = new Map();
  for (const appointment of appointments) {
    const localStart = new Date(Date.parse(appointment.startAt) + Number(appointment.utcOffsetMinutes) * 60_000);
    const day = Number.isFinite(localStart.getTime()) ? localStart.toISOString().slice(0, 10) : "unknown-date";
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(appointment);
  }
  for (const [day, dayAppointments] of [...byDay.entries()].sort(([left], [right]) => left.localeCompare(right))) {
    const group = document.createElement("section");
    group.className = "calendar-day";
    group.append(textElement("h3", formatCalendarDate(day), "calendar-date"));
    for (const appointment of dayAppointments) group.append(appointmentCard(appointment));
    appointmentList.append(group);
  }
}

function formatCalendarDate(day) {
  if (day === "unknown-date") return "Date unavailable";
  const date = new Date(`${day}T00:00:00.000Z`);
  return Number.isFinite(date.getTime())
    ? date.toLocaleDateString(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric", timeZone: "UTC" })
    : "Date unavailable";
}

async function loadAppointments() {
  try {
    const result = await requestJson("/api/owner/appointments");
    appointments = result.appointments;
    renderAppointments();
    renderMarketingAvailability();
    await loadFollowUpContacts();
  } catch (error) {
    renderLoadError(appointmentList, "Could not load appointments.", loadAppointments);
    showApiFailure("Loading appointments", error);
  }
}

function renderFollowUpContacts() {
  followUpContactList.replaceChildren();
  if (followUpContacts.length === 0) {
    followUpContactList.append(emptyState("No completed visits with active follow-up consent."));
    return;
  }
  for (const contact of followUpContacts) {
    const card = document.createElement("article");
    card.className = "item-card";
    card.append(textElement("h3", contact.clientName));
    card.append(textElement("p", contact.serviceTitle));
    card.append(textElement("p", `${contact.contactMethod === "phone" ? "Phone" : "Email"}: ${contact.contactValue}`));
    card.append(textElement("p", `Visit completed: ${formatUtc(contact.completedAt)}`));
    card.append(textElement("p", `Contact details are removed after: ${formatUtc(contact.expiresAt)}`, "field-hint"));
    card.append(makeButton("Prepare AI return-visit draft", "button button-quiet", () => {
      ownerAssistant.openReturnVisitDraft(contact.serviceId);
    }));
    followUpContactList.append(card);
  }
}

async function loadFollowUpContacts() {
  try {
    const result = await requestJson("/api/owner/follow-up-contacts");
    followUpContacts = result.contacts;
    renderFollowUpContacts();
  } catch (error) {
    renderLoadError(followUpContactList, "Could not load follow-up contacts.", loadFollowUpContacts);
    showApiFailure("Loading follow-up contacts", error);
  }
}

function selectedBusinessChatAiProviderReady() {
  const provider = businessChatAiProviderSelect.value;
  return businessChatAiStatus?.enabled === true &&
    businessChatAiStatus.providers?.[provider]?.enabled === true;
}

function renderBusinessChatAiStatus() {
  const providers = businessChatAiStatus?.providers ?? {};
  telegramBusinessMappingStatusLabel.textContent = businessChatAiStatus?.businessConnectionMapped === true
    ? "The Telegram Business account is linked to this LUNA workspace. Each chat still needs its own client opt-in before AI analysis."
    : "The Telegram Business account is not linked to this workspace yet. This link is saved only after LUNA receives Telegram’s Business connection update for the same Telegram account that opened this workspace. Press “Refresh status” below to recheck it. “Read messages” only controls marking messages as read and will not create the workspace link. Do not reconnect again unless the diagnostic confirms the account link is missing.";
  const enabledNames = [
    providers.openai?.enabled ? "OpenAI" : "",
    providers.xai?.enabled ? "xAI (Grok)" : ""
  ].filter(Boolean);
  const configuredNames = [
    providers.openai?.configured ? "OpenAI" : "",
    providers.xai?.configured ? "xAI (Grok)" : ""
  ].filter(Boolean);
  businessChatAiStatusLabel.textContent = businessChatAiStatus?.telegramWebhookSecretConfigured !== true
    ? "Telegram webhook security is not configured, so chat consent cannot be received. No client messages will be sent to an AI provider."
    : businessChatAiStatus?.costGuardConfigured !== true
    ? "AI chat analysis is blocked until monthly spend limits and prices for both selected models are configured. No client messages will be sent to an AI provider."
    : enabledNames.length > 0
    ? `AI chat analysis is enabled for: ${enabledNames.join(", ")}. A client opt-in is still required for each chat.`
    : configuredNames.length > 0
      ? "AI chat analysis is currently switched off. No client messages will be sent to an AI provider."
      : "AI chat analysis is not configured. No client messages will be sent to an AI provider.";
  for (const option of businessChatAiProviderSelect.options) {
    option.disabled = providers[option.value]?.enabled !== true;
  }
  if (!selectedBusinessChatAiProviderReady()) {
    const available = [...businessChatAiProviderSelect.options].find((option) => !option.disabled);
    if (available) businessChatAiProviderSelect.value = available.value;
  }
  businessChatAiPrepareConsentButton.disabled = !selectedBusinessChatAiProviderReady();
}

async function loadBusinessChatAiStatus() {
  try {
    businessChatAiStatus = await requestJson("/api/owner/business-chat-ai/status");
    renderBusinessChatAiStatus();
    return true;
  } catch (error) {
    businessChatAiStatus = null;
    businessChatAiStatusLabel.textContent = "Could not verify AI chat settings. Chat analysis remains unavailable.";
    telegramBusinessMappingStatusLabel.textContent = "Could not verify the Telegram Business account link. No changes were made.";
    businessChatAiPrepareConsentButton.disabled = true;
    showApiFailure("Checking AI chat settings", error);
    return false;
  }
}

function renderTelegramWebhookStatus() {
  if (telegramWebhookStatus === null) {
    telegramWebhookStatusLabel.textContent = telegramWebhookFailureMessage(telegramWebhookFailureCode) ??
      "Telegram connection could not be checked. No changes were made.";
    telegramWebhookConnectButton.disabled = true;
    telegramWebhookDisconnectButton.disabled = true;
    return;
  }
  if (!telegramWebhookStatus.botTokenConfigured || !telegramWebhookStatus.urlConfigured) {
    telegramWebhookStatusLabel.textContent = "Telegram bot connection is not fully configured on the server.";
  } else if (telegramWebhookStatus.conflict) {
    telegramWebhookStatusLabel.textContent = "This bot already sends updates to another address. LUNA left that connection unchanged.";
  } else if (!telegramWebhookStatus.secretConfigured) {
    telegramWebhookStatusLabel.textContent = "The protected webhook setting is missing on the server. Connection is not ready.";
  } else if (telegramWebhookStatus.registered && telegramWebhookStatus.businessUpdatesEnabled) {
    telegramWebhookStatusLabel.textContent = "The server webhook is connected for Telegram Business updates. This confirms update delivery only; the selected Business account must also be linked below.";
  } else if (telegramWebhookStatus.registered) {
    telegramWebhookStatusLabel.textContent = "LUNA is connected, but Telegram Business update types need to be enabled.";
  } else {
    telegramWebhookStatusLabel.textContent = "Telegram is not connected to LUNA yet.";
  }
  telegramWebhookConnectButton.disabled = !telegramWebhookStatus.configured ||
    telegramWebhookStatus.conflict ||
    (telegramWebhookStatus.registered && telegramWebhookStatus.businessUpdatesEnabled);
  telegramWebhookConnectButton.textContent = telegramWebhookStatus.registered
    ? "Update LUNA connection" : "Connect for test";
  telegramWebhookDisconnectButton.disabled = !telegramWebhookStatus.registered || telegramWebhookStatus.conflict;
}

async function loadTelegramWebhookStatus() {
  try {
    telegramWebhookStatus = await requestJson("/api/owner/telegram/webhook");
    telegramWebhookFailureCode = null;
    return true;
  } catch (error) {
    telegramWebhookStatus = null;
    telegramWebhookFailureCode = error instanceof ApiError ? error.code ?? null : null;
    showApiFailure("Checking Telegram connection", error);
    return false;
  } finally {
    renderTelegramWebhookStatus();
  }
}

async function loadTelegramBusinessConnectionDiagnostic() {
  try {
    telegramBusinessConnectionDiagnostic = await requestJson("/api/owner/telegram/business-connection");
    telegramBusinessConnectionDiagnosticLabel.textContent =
      formatTelegramBusinessConnectionDiagnostic(telegramBusinessConnectionDiagnostic);
    return true;
  } catch {
    telegramBusinessConnectionDiagnostic = null;
    telegramBusinessConnectionDiagnosticLabel.textContent =
      "The saved Telegram Business connection and its permissions could not be verified.";
    return false;
  }
}

async function refreshTelegramStatus() {
  if (telegramStatusRefreshInProgress) return;
  telegramStatusRefreshInProgress = true;
  telegramWebhookCheckButton.disabled = true;
  telegramWebhookCheckButton.textContent = "Checking…";
  telegramStatusRefreshResult.textContent = "Checking Telegram connection and account link…";
  telegramWebhookStatusLabel.textContent = "Checking Telegram connection…";
  telegramBusinessMappingStatusLabel.textContent = "Checking Telegram Business account link…";
  telegramBusinessConnectionDiagnosticLabel.textContent = "Checking the saved connection with Telegram…";
  try {
    const [webhookChecked, businessAccountChecked, connectionDiagnosticChecked, suggestionsRefreshed] = await Promise.all([
      loadTelegramWebhookStatus(),
      loadBusinessChatAiStatus(),
      loadTelegramBusinessConnectionDiagnostic(),
      loadBusinessChatAiSuggestions()
    ]);
    telegramStatusRefreshResult.textContent = formatTelegramRefreshResult({
      webhookChecked,
      businessAccountChecked,
      connectionDiagnosticChecked,
      suggestionsRefreshed,
      webhookStatus: telegramWebhookStatus,
      businessChatAiStatus,
      connectionDiagnostic: telegramBusinessConnectionDiagnostic
    });
  } catch {
    telegramStatusRefreshResult.textContent = "The check could not be completed. No settings were changed. Try again.";
  } finally {
    telegramWebhookCheckButton.disabled = false;
    telegramWebhookCheckButton.textContent = "Refresh status";
    telegramStatusRefreshInProgress = false;
  }
}

async function connectTelegramWebhook() {
  if (!requireActiveSession() || telegramWebhookStatus === null ||
      !telegramWebhookStatus.configured || telegramWebhookStatus.conflict) return;
  const confirmed = window.confirm(
    "Telegram will send new Business updates to this LUNA server. Continue only if this bot is dedicated to LUNA and you are ready to test with synthetic messages. AI analysis stays off and LUNA will not send replies."
  );
  if (!confirmed) return;

  telegramWebhookConnectButton.disabled = true;
  try {
    telegramWebhookStatus = await requestJson("/api/owner/telegram/webhook/register", { method: "POST" });
    setNotice("Telegram Business connection updated.", "success");
  } catch (error) {
    showApiFailure("Connecting Telegram", error);
    await loadTelegramWebhookStatus();
  } finally {
    renderTelegramWebhookStatus();
  }
}

async function disconnectTelegramWebhook() {
  if (!requireActiveSession() || telegramWebhookStatus === null ||
      !telegramWebhookStatus.registered || telegramWebhookStatus.conflict) return;
  const confirmed = window.confirm(
    "Telegram will stop sending new updates to LUNA. Pending updates will be preserved. This does not send messages or change AI settings. Continue?"
  );
  if (!confirmed) return;

  telegramWebhookDisconnectButton.disabled = true;
  try {
    telegramWebhookStatus = await requestJson("/api/owner/telegram/webhook", { method: "DELETE" });
    setNotice("Telegram webhook disconnected. Pending updates were preserved.", "success");
  } catch (error) {
    showApiFailure("Disconnecting Telegram", error);
    await loadTelegramWebhookStatus();
  } finally {
    renderTelegramWebhookStatus();
  }
}

function renderBusinessChatAiSuggestions() {
  businessChatAiSuggestionsList.replaceChildren();
  if (businessChatAiSuggestions.length === 0) {
    businessChatAiSuggestionsList.append(emptyState("No AI suggestions are available."));
    return;
  }
  for (const suggestion of businessChatAiSuggestions) {
    const card = document.createElement("article");
    card.className = "item-card";
    card.append(textElement("h4", suggestion.clientLabel));
    card.append(textElement("p", `${suggestion.provider === "openai" ? "OpenAI" : "xAI (Grok)"} · ${formatUtc(suggestion.createdAt)}`, "field-hint"));
    if (suggestion.sourceState === "stale") {
      card.append(textElement("p", "The source message changed or was deleted. This suggestion was withdrawn."));
    } else if (suggestion.status === "pending") {
      card.append(textElement("p", "Processing one new message…"));
    } else if (suggestion.status === "unavailable") {
      card.append(textElement("p", "The message could not be analyzed. It was not retried automatically."));
    } else {
      card.append(textElement("p", `Booking status: ${suggestion.bookingStatus ?? "unclear"}`));
      if (suggestion.serviceRequest) card.append(textElement("p", `Service request: ${suggestion.serviceRequest}`));
      if (suggestion.agreedPrice) card.append(textElement("p", `Agreed price: ${suggestion.agreedPrice}`));
      if (!suggestion.serviceRequest && !suggestion.agreedPrice) {
        card.append(textElement("p", "No explicit service request or agreed price was found."));
      }
    }
    card.append(textElement("p", `Suggestion is removed after: ${formatUtc(suggestion.expiresAt)}`, "field-hint"));
    card.append(makeButton("Delete suggestion", "button button-quiet button-small", () => {
      void deleteBusinessChatAiSuggestion(suggestion);
    }));
    businessChatAiSuggestionsList.append(card);
  }
}

async function loadBusinessChatAiSuggestions() {
  try {
    const result = await requestJson("/api/owner/business-chat-ai/suggestions");
    businessChatAiSuggestions = result.suggestions;
    renderBusinessChatAiSuggestions();
    return true;
  } catch (error) {
    renderLoadError(businessChatAiSuggestionsList, "Could not load AI suggestions.", loadBusinessChatAiSuggestions);
    showApiFailure("Loading AI chat suggestions", error);
    return false;
  }
}

async function prepareBusinessChatAiConsent() {
  if (!requireActiveSession() || !selectedBusinessChatAiProviderReady()) return;
  businessChatAiPrepareConsentButton.disabled = true;
  businessChatAiConsentStatus.textContent = "Preparing the consent text…";
  try {
    const result = await requestJson("/api/owner/business-chat-ai/consent-notice", {
      method: "POST",
      body: JSON.stringify({ provider: businessChatAiProviderSelect.value, language: businessChatAiLanguageSelect.value })
    });
    businessChatAiConsentText.textContent = result.notice.text;
    businessChatAiConsentPreview.hidden = false;
    businessChatAiConsentStatus.textContent = "Review the notice, then copy and send it yourself to one Telegram chat.";
  } catch (error) {
    showApiFailure("Preparing the client consent text", error);
    businessChatAiConsentStatus.textContent = "Could not prepare the consent text.";
  } finally {
    businessChatAiPrepareConsentButton.disabled = !selectedBusinessChatAiProviderReady();
  }
}

async function copyBusinessChatAiConsent() {
  const text = businessChatAiConsentText.textContent;
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    businessChatAiConsentStatus.textContent = "Consent text copied. Send it yourself in the selected Telegram chat.";
  } catch {
    businessChatAiConsentStatus.textContent = "Could not copy the text. Select it and copy manually.";
  }
}

async function deleteBusinessChatAiSuggestion(suggestion) {
  if (!requireActiveSession() || !window.confirm("Delete this AI suggestion?")) return;
  try {
    await api(`/api/owner/business-chat-ai/suggestions/${encodeURIComponent(suggestion.suggestionId)}`, { method: "DELETE" });
    businessChatAiSuggestions = businessChatAiSuggestions.filter((item) => item.suggestionId !== suggestion.suggestionId);
    renderBusinessChatAiSuggestions();
    await loadOwnerAttention();
  } catch (error) {
    showApiFailure("Deleting the AI suggestion", error);
  }
}

async function completeAppointment(appointment) {
  if (!requireActiveSession()) return;
  try {
    const result = await api(`/api/owner/appointments/${encodeURIComponent(appointment.appointmentId)}/complete`, { method: "POST" });
    appointments = appointments.map((item) => item.appointmentId === appointment.appointmentId
      ? result.appointment : item);
    renderAppointments();
    await loadFollowUpContacts();
    await loadOwnerAttention();
    setNotice("Visit marked complete.", "success");
  } catch (error) {
    showApiFailure("Marking the visit complete", error);
  }
}

async function cancelAppointment(appointment, card, status) {
  if (!requireActiveSession()) return;
  try {
    await api(`/api/owner/appointments/${encodeURIComponent(appointment.appointmentId)}`, { method: "DELETE" });
    appointment.status = "cancelled";
    appointments = appointments.map((item) => item.appointmentId === appointment.appointmentId ? appointment : item);
    status.textContent = "Cancelled";
    status.className = "pill pill-cancelled";
    const cancelButton = [...card.querySelectorAll("button")].find((button) => button.textContent === "Cancel appointment");
    cancelButton?.remove();
    renderMarketingAvailability();
    await loadOwnerAttention();
    setNotice("Appointment cancelled.", "success");
  } catch (error) {
    showApiFailure("Cancelling the appointment", error);
  }
}

function localIsoDate(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function initializeLedgerDates() {
  const today = new Date();
  const firstDay = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-01`;
  ledgerPeriodForm.elements.namedItem("from").value = firstDay;
  ledgerPeriodForm.elements.namedItem("to").value = localIsoDate(today);
  ledgerEntryForm.elements.namedItem("businessDate").value = localIsoDate(today);
}

function renderLedger(state) {
  ledgerSummaryList.replaceChildren();
  if (state.summaries.length === 0) {
    ledgerSummaryList.append(emptyState("No manual income or expense records for this period."));
  } else {
    for (const summary of state.summaries) {
      const item = document.createElement("article");
      item.className = "ledger-summary-card";
      const kind = summary.kind === "income" ? "Income" : "Expense";
      item.append(textElement("h4", `${kind} · ${summary.currency}`, "ledger-summary-label"));
      item.append(textElement("p", formatMinorCurrency(summary.amountMinor, summary.currency), "ledger-summary-amount"));
      item.append(textElement("p", `${summary.entryCount} manual ${summary.entryCount === 1 ? "entry" : "entries"}`, "ledger-summary-count"));
      ledgerSummaryList.append(item);
    }
  }

  ledgerEntryList.replaceChildren();
  if (state.entries.length === 0) {
    ledgerEntryList.append(emptyState("No manual entries for this period."));
  } else {
    for (const entry of state.entries) {
      ledgerEntryList.append(createLedgerEntryCard(document, entry, {
        onEdit: beginLedgerEdit,
        onDelete: (selectedEntry) => { void deleteLedgerEntry(selectedEntry); }
      }));
    }
  }
  if (state.hasMore) {
    ledgerEntryList.append(makeButton("Load more entries", "button button-quiet", () => { void loadLedger(true); }));
  }
}

const ledgerActions = createLedgerActions({
  requestJson,
  api,
  confirm: (message) => window.confirm(message),
  onState: renderLedger,
  onError: showApiFailure,
  onInputError: (message) => setNotice(message, "error")
});

async function loadLedger(append = false) {
  const from = formValue(ledgerPeriodForm, "from");
  const to = formValue(ledgerPeriodForm, "to");
  if (!isBoundedLedgerPeriod(from, to)) {
    setNotice("Choose a real date range of no more than 366 calendar dates.", "error");
    return false;
  }
  return ledgerActions.load(from, to, { append });
}

function beginLedgerEdit(entry) {
  if (ledgerEntryForm.dataset.dirty === "true" &&
      !window.confirm("Discard the unsaved ledger form values and edit this entry?")) return;
  clearDirty(ledgerEntryForm);
  try {
    ledgerEntryForm.elements.namedItem("entryId").value = entry.entryId;
    ledgerEntryForm.elements.namedItem("amountText").value = minorUnitsToDecimalText(entry.amountMinor, entry.currency);
    ledgerEntryForm.elements.namedItem("currency").value = entry.currency;
    ledgerEntryForm.elements.namedItem("kind").value = entry.kind;
    ledgerEntryForm.elements.namedItem("category").value = entry.category;
    ledgerEntryForm.elements.namedItem("description").value = entry.description ?? "";
    ledgerEntryForm.elements.namedItem("businessDate").value = entry.businessDate;
    ledgerFormSummary.textContent = "Edit a manual entry";
    ledgerEntryForm.querySelector("button[type='submit']").textContent = "Save changes";
    ledgerCancelEditButton.hidden = false;
    ledgerEntryForm.closest("details").open = true;
    markDirty(ledgerEntryForm);
    ledgerEntryForm.elements.namedItem("amountText").focus();
  } catch {
    setNotice("This ledger entry could not be opened for editing.", "error");
  }
}

function clearLedgerEntryForm() {
  ledgerEntryForm.reset();
  ledgerEntryForm.elements.namedItem("entryId").value = "";
  ledgerEntryForm.elements.namedItem("businessDate").value = localIsoDate();
  ledgerFormSummary.textContent = "Add a manual entry";
  ledgerEntryForm.querySelector("button[type='submit']").textContent = "Save manual entry";
  ledgerCancelEditButton.hidden = true;
}

function cancelLedgerEdit() {
  if (ledgerEntryForm.elements.namedItem("entryId").value &&
      !window.confirm("Discard the current ledger entry changes?")) return;
  clearDirty(ledgerEntryForm);
  clearLedgerEntryForm();
}

async function saveLedgerEntry(event) {
  event.preventDefault();
  if (!requireActiveSession()) return;
  const form = ledgerEntryForm;
  const input = {
    entryId: formValue(form, "entryId"),
    amountText: formValue(form, "amountText"),
    currency: formValue(form, "currency"),
    kind: formValue(form, "kind"),
    category: formValue(form, "category"),
    description: formValue(form, "description"),
    businessDate: formValue(form, "businessDate")
  };
  setBusy(form, true);
  try {
    const saved = await ledgerActions.save(input);
    if (!saved) return;
    clearDirty(form);
    clearLedgerEntryForm();
    setNotice(input.entryId ? "Manual ledger entry updated." : "Manual ledger entry saved.", "success");
    await loadLedger();
  } finally {
    setBusy(form, false);
  }
}

async function deleteLedgerEntry(entry) {
  if (!requireActiveSession()) return;
  const removed = await ledgerActions.remove(entry);
  if (!removed) return;
  setNotice("Manual ledger entry deleted.", "success");
  await loadLedger();
}

async function loadDashboard() {
  await Promise.all([
    loadOwnerAttention(), loadServices(), loadRequests(), loadClients(), loadAvailability(), loadAppointments(), loadLedger(),
    loadMarketingStatus(), loadAiUsageSummary(), loadMarketingProfile(), loadMarketingCampaigns(false), ownerAssistant.loadStatus(),
    loadBusinessChatAiStatus(), loadBusinessChatAiSuggestions(), loadTelegramWebhookStatus()
  ]);
  telegramWebhookCheckButton.disabled = false;
}

async function createService(event) {
  event.preventDefault();
  if (!requireActiveSession()) return;
  const form = serviceCreateForm;
  setBusy(form, true);
  const body = {
    title: formValue(form, "title"),
    description: formValue(form, "description"),
    durationMinutes: Number(formValue(form, "durationMinutes")),
    priceMinor: Number(formValue(form, "priceMinor")),
    currency: formValue(form, "currency").toUpperCase()
  };
  try {
    const result = await requestJson("/api/owner/services", { method: "POST", body: JSON.stringify(body) });
    clearDirty(form);
    form.reset();
    services.push(result.service);
    if (services.length === 1) serviceList.replaceChildren();
    serviceList.append(serviceCard(result.service));
    renderMarketingServices();
    setNotice("Service created.", "success");
  } catch (error) {
    showApiFailure("Creating the service", error);
  } finally {
    setBusy(form, false);
  }
}

function formTimeWithSelectedOffset(form, fieldName) {
  return offsetDateTimeInput(formValue(form, fieldName), Number(formValue(form, "utcOffset")));
}

async function createAvailability(event) {
  event.preventDefault();
  if (!requireActiveSession()) return;
  const form = availabilityForm;
  const startsAt = formTimeWithSelectedOffset(form, "startsAt");
  const endsAt = formTimeWithSelectedOffset(form, "endsAt");
  if (!startsAt || !endsAt) {
    setNotice("Choose valid start and end times with an explicit UTC offset.", "error");
    return;
  }
  setBusy(form, true);
  try {
    const result = await requestJson("/api/owner/availability-windows", {
      method: "POST",
      body: JSON.stringify({ startsAt, endsAt })
    });
    clearDirty(form);
    form.reset();
    setOffsetOptions(form.querySelector("select[name='utcOffset']"), -new Date().getTimezoneOffset());
    availabilityWindows.push(result.window);
    renderMarketingAvailability();
    if (availabilityWindows.length === 1) availabilityList.replaceChildren();
    availabilityList.append(availabilityCard(result.window));
    setNotice("Availability window added.", "success");
  } catch (error) {
    showApiFailure("Adding the availability window", error);
  } finally {
    setBusy(form, false);
  }
}

async function logout() {
  if (hasDirtyForms() && !window.confirm("You have unsaved form entries. Log out and discard them?")) return;
  ownerAssistant.stopVoiceInput("Dictation stopped because you are logging out. Text in visible fields is unchanged.");
  try {
    await api("/api/mini-app/logout", { method: "POST" });
    pendingClientNoteDrafts.clear();
    clearDirty(serviceCreateForm);
    clearDirty(availabilityForm);
    clearDirty(assistantAvailabilityForm);
    clearDirty(assistantLedgerEntryForm);
    clearDirty(assistantMessageForm);
    clearDirty(ledgerEntryForm);
    clearDirty(marketingProfileForm);
    clearDirty(marketingForm);
    clearLedgerEntryForm();
    marketingProfileForm.reset();
    marketingForm.reset();
    delete marketingForm.elements.namedItem("provider").dataset.userSelected;
    marketingProfile = null;
    marketingCampaigns = [];
    marketingCampaignsHaveMore = false;
    selectedMarketingExampleIds.clear();
    clearMarketingIdeas();
    currentMarketingCampaign = null;
    currentMarketingVisualBrief = null;
    currentMarketingVisualCaption = "";
    marketingVisualPanel.hidden = true;
    marketingVisualCanvas.getContext("2d")?.clearRect(0, 0, marketingVisualCanvas.width, marketingVisualCanvas.height);
    marketingVisualService.replaceChildren();
    marketingVisualSummary.textContent = "";
    marketingVisualDownloadButton.disabled = true;
    marketingVisualShareButton.disabled = true;
    marketingDraft.textContent = "";
    marketingResult.hidden = true;
    marketingSaveButton.disabled = true;
    marketingSaveButton.textContent = "Save to history";
    ownerAssistant.reset();
    renderMarketingCampaigns();
    authenticated = false;
    sessionExpired = false;
    clearNotice();
    showLaunch("You have logged out. Open this dashboard from your Telegram Mini App to sign in again.");
  } catch (error) {
    showApiFailure("Logging out", error);
  }
}

async function initialize() {
  initializeLedgerDates();
  initializeOffsetSelects();
  ownerAssistant.initialize();
  wireVoiceInputButton(
    document.getElementById("client-name-voice"),
    clientCreateForm.elements.namedItem("name"),
    clientVoiceStatus,
    "client name"
  );
  wireVoiceInputButton(
    document.getElementById("client-source-detail-voice"),
    clientCreateForm.elements.namedItem("sourceDetail"),
    clientVoiceStatus,
    "client source details"
  );
  wireVoiceInputButton(
    document.getElementById("client-contact-label-voice"),
    clientCreateForm.elements.namedItem("contactLabel"),
    clientVoiceStatus,
    "client contact type"
  );
  wireVoiceInputButton(
    document.getElementById("client-contact-value-voice"),
    clientCreateForm.elements.namedItem("contactValue"),
    clientVoiceStatus,
    "client contact detail"
  );
  watchForm(serviceCreateForm);
  watchForm(clientCreateForm);
  watchForm(availabilityForm);
  watchForm(assistantAvailabilityForm);
  watchForm(assistantLedgerEntryForm);
  watchForm(assistantMessageForm);
  watchForm(ledgerEntryForm);
  watchForm(marketingForm);
  watchForm(marketingProfileForm);
  marketingForm.addEventListener("change", updateMarketingProviderHint);
  marketingServiceOptions.addEventListener("change", clearMarketingIdeas);
  serviceCreateForm.addEventListener("submit", (event) => { void createService(event); });
  clientCreateForm.addEventListener("submit", (event) => { void createClient(event); });
  clientLoadMoreButton.addEventListener("click", () => { void loadClients(true); });
  availabilityForm.addEventListener("submit", (event) => { void createAvailability(event); });
  ledgerPeriodForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void loadLedger();
  });
  ledgerEntryForm.addEventListener("submit", (event) => { void saveLedgerEntry(event); });
  marketingForm.addEventListener("submit", (event) => { void createMarketingDraft(event); });
  marketingForm.elements.namedItem("provider").addEventListener("change", (event) => {
    event.currentTarget.dataset.userSelected = "true";
  });
  marketingIdeasButton.addEventListener("click", () => { void suggestMarketingIdeas(); });
  marketingProfileForm.addEventListener("submit", (event) => { void saveMarketingProfile(event); });
  marketingSaveButton.addEventListener("click", () => { void saveMarketingCampaign(); });
  marketingCopyButton.addEventListener("click", () => { void copyMarketingDraft(); });
  marketingShareButton.addEventListener("click", () => { void shareMarketingDraft(currentMarketingCampaign?.draft || marketingDraft.textContent); });
  marketingVisualOpenButton.addEventListener("click", () => openMarketingVisuals(currentMarketingCampaign?.brief, currentMarketingCampaign?.draft));
  marketingVisualService.addEventListener("change", renderMarketingVisualCard);
  marketingVisualPalette.addEventListener("change", renderMarketingVisualCard);
  marketingVisualDownloadButton.addEventListener("click", downloadMarketingVisualCard);
  marketingVisualShareButton.addEventListener("click", () => { void shareMarketingVisualCard(); });
  marketingHistoryMoreButton.addEventListener("click", () => { void loadMarketingCampaigns(true); });
  ownerAttentionRefreshButton.addEventListener("click", () => { void loadOwnerAttention(); });
  aiUsageRefreshButton.addEventListener("click", () => { void loadAiUsageSummary(); });
  businessChatAiProviderSelect.addEventListener("change", () => {
    businessChatAiConsentPreview.hidden = true;
    businessChatAiConsentStatus.textContent = "";
    renderBusinessChatAiStatus();
  });
  businessChatAiPrepareConsentButton.addEventListener("click", () => { void prepareBusinessChatAiConsent(); });
  businessChatAiCopyConsentButton.addEventListener("click", () => { void copyBusinessChatAiConsent(); });
  telegramWebhookCheckButton.addEventListener("click", () => { void refreshTelegramStatus(); });
  telegramWebhookConnectButton.addEventListener("click", () => { void connectTelegramWebhook(); });
  telegramWebhookDisconnectButton.addEventListener("click", () => { void disconnectTelegramWebhook(); });
  ledgerCancelEditButton.addEventListener("click", cancelLedgerEdit);
  logoutButton.addEventListener("click", () => { void logout(); });
  window.addEventListener("focus", () => {
    if (authenticated && !sessionExpired && !document.hidden) void loadOwnerAttention();
  });
  document.addEventListener("visibilitychange", () => {
    if (authenticated && !sessionExpired && !document.hidden) void loadOwnerAttention();
  });
  window.addEventListener("beforeunload", (event) => {
    if (!hasDirtyForms()) return;
    event.preventDefault();
    event.returnValue = "";
  });

  const telegram = window.Telegram?.WebApp;
  if (typeof telegram?.ready === "function") telegram.ready();

  try {
    const session = await requestJson("/api/mini-app/session");
    if (session.authenticated === true) {
      authenticated = true;
      showDashboard();
      await loadDashboard();
      return;
    }
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) {
      showLaunch("The owner session could not be checked. If you do not have a valid session, open this dashboard from your Telegram Mini App, then try again.");
      return;
    }
  }

  const initData = telegram?.initData;
  if (typeof initData !== "string" || initData.length === 0) {
    showLaunch("This dashboard needs your owner session. Open it from your Telegram Mini App to continue.");
    return;
  }

  try {
    await requestJson("/api/mini-app/login", { method: "POST", body: JSON.stringify({ initData }) });
    sessionExpired = false;
    authenticated = true;
    showDashboard();
    await loadDashboard();
  } catch (error) {
    const detail = error instanceof ApiError ? ` (HTTP ${error.status})` : "";
    showLaunch(`Could not start your owner session${detail}. Reopen the dashboard from Telegram and try again.`);
  }
}

void initialize();
