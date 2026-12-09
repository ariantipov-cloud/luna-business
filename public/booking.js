const WORKSPACE_SLUG_PATTERN = /^ws-[a-f0-9]{32}$/;
const PUBLIC_SERVICE_ID_PATTERN = /^ps-[a-f0-9]{32}$/;
const workspaceSlug = new URLSearchParams(window.location.search).get("workspace") ?? "";

const form = document.getElementById("booking-form");
const status = document.getElementById("booking-status");
const serviceSelect = document.getElementById("booking-service");
const serviceSummary = document.getElementById("booking-service-summary");
const dateInput = document.getElementById("booking-date");
const timeInput = document.getElementById("booking-time");
const contactMethod = document.getElementById("booking-contact-method");
const contactLabel = document.getElementById("booking-contact-label");
const contactValue = document.getElementById("booking-contact-value");
const consentPurpose = document.getElementById("booking-consent-purpose");
const consentFields = document.getElementById("booking-consent-fields");
const consentRevocation = document.getElementById("booking-consent-revocation");
const followUpPurpose = document.getElementById("booking-follow-up-purpose");
const followUpRetention = document.getElementById("booking-follow-up-retention");
const followUpRevocation = document.getElementById("booking-follow-up-revocation");
const followUpConsent = document.getElementById("booking-follow-up-consent");
const successPanel = document.getElementById("booking-success");
const tokenOutput = document.getElementById("booking-revocation-token");
const submitButton = document.getElementById("booking-submit");
const copyTokenButton = document.getElementById("copy-booking-token");
let services = [];
let consentNotice = null;
let followUpConsentNotice = null;

function setStatus(message, kind = "info") {
  status.textContent = message;
  status.dataset.kind = kind;
  status.hidden = false;
}

async function getJson(url) {
  const response = await fetch(url, { headers: { accept: "application/json" } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error ?? "request_failed");
  return data;
}

function formatPrice(service) {
  const digits = new Intl.NumberFormat("en", {
    style: "currency",
    currency: service.currency
  }).resolvedOptions().maximumFractionDigits;
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: service.currency
  }).format(service.priceMinor / (10 ** digits));
}

function refreshServiceSummary() {
  const selected = services.find((service) => service.publicServiceId === serviceSelect.value);
  serviceSummary.textContent = selected === undefined
    ? ""
    : `${selected.description || selected.title} · ${selected.durationMinutes} minutes · ${formatPrice(selected)}`;
}

function localDateTimeWithOffset(dateValue, timeValue) {
  const localDate = new Date(`${dateValue}T${timeValue}:00`);
  if (!Number.isFinite(localDate.getTime()) ||
      localDate.getFullYear() !== Number(dateValue.slice(0, 4)) ||
      localDate.getMonth() + 1 !== Number(dateValue.slice(5, 7)) ||
      localDate.getDate() !== Number(dateValue.slice(8, 10)) ||
      localDate.getHours() !== Number(timeValue.slice(0, 2)) ||
      localDate.getMinutes() !== Number(timeValue.slice(3, 5))) return undefined;
  const offset = -localDate.getTimezoneOffset();
  const sign = offset >= 0 ? "+" : "-";
  const magnitude = Math.abs(offset);
  const hours = String(Math.floor(magnitude / 60)).padStart(2, "0");
  const minutes = String(magnitude % 60).padStart(2, "0");
  return `${dateValue}T${timeValue}:00${sign}${hours}:${minutes}`;
}

function renderConsent() {
  consentPurpose.textContent = consentNotice.purpose;
  consentFields.replaceChildren();
  for (const field of consentNotice.fieldsStored) {
    const item = document.createElement("li");
    item.textContent = field;
    consentFields.append(item);
  }
  consentRevocation.textContent = consentNotice.howToRevoke;
  followUpPurpose.textContent = followUpConsentNotice.purpose;
  followUpRetention.textContent = followUpConsentNotice.retention;
  followUpRevocation.textContent = followUpConsentNotice.howToRevoke;
}

async function loadBookingForm() {
  if (!WORKSPACE_SLUG_PATTERN.test(workspaceSlug)) {
    setStatus("This booking link is incomplete or invalid.", "error");
    return;
  }
  try {
    const [serviceData, noticeData, followUpNoticeData] = await Promise.all([
      getJson(`/api/public/workspaces/${encodeURIComponent(workspaceSlug)}/services`),
      getJson("/api/public/booking-consent"),
      getJson("/api/public/booking-follow-up-consent")
    ]);
    services = Array.isArray(serviceData.services)
      ? serviceData.services.filter((service) => PUBLIC_SERVICE_ID_PATTERN.test(service.publicServiceId))
      : [];
    consentNotice = noticeData;
    followUpConsentNotice = followUpNoticeData;
    if (services.length === 0) {
      setStatus("This business has no services available for online requests.", "error");
      return;
    }
    renderConsent();
    serviceSelect.replaceChildren();
    for (const service of services) {
      const option = document.createElement("option");
      option.value = service.publicServiceId;
      option.textContent = `${service.title} — ${formatPrice(service)}`;
      serviceSelect.append(option);
    }
    const now = new Date();
    dateInput.min = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"),
      String(now.getDate()).padStart(2, "0")].join("-");
    refreshServiceSummary();
    form.hidden = false;
    status.hidden = true;
  } catch {
    setStatus("Could not load this booking page. Please try again later.", "error");
  }
}

function updateContactInput() {
  const email = contactMethod.value === "email";
  contactLabel.firstChild.textContent = email ? "Email address" : "Phone number";
  contactValue.type = email ? "email" : "tel";
  contactValue.autocomplete = email ? "email" : "tel";
  contactValue.inputMode = email ? "email" : "tel";
}

serviceSelect.addEventListener("change", refreshServiceSummary);
contactMethod.addEventListener("change", updateContactInput);

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!form.reportValidity() || consentNotice === null) return;
  if (!PUBLIC_SERVICE_ID_PATTERN.test(serviceSelect.value)) {
    setStatus("Choose one of the listed services.", "error");
    return;
  }
  const preferredAt = localDateTimeWithOffset(dateInput.value, timeInput.value);
  if (preferredAt === undefined || Date.parse(preferredAt) <= Date.now()) {
    setStatus("Choose a future date and time.", "error");
    return;
  }
  submitButton.disabled = true;
  setStatus("Sending your request…");
  try {
    const response = await fetch(`/api/public/workspaces/${encodeURIComponent(workspaceSlug)}/booking-requests`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        publicServiceId: serviceSelect.value,
        preferredAt,
        clientName: new FormData(form).get("clientName"),
        contactMethod: contactMethod.value,
        contactValue: contactValue.value,
        consent: true,
        consentVersion: consentNotice.version,
        ...(followUpConsent.checked ? {
          followUpConsent: true,
          followUpConsentVersion: followUpConsentNotice.version
        } : {})
      })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || typeof data.revocationToken !== "string") {
      setStatus(response.status === 404
        ? "This service is no longer available. Ask the owner for an updated link."
        : "Could not send your request. Check the details and try again.", "error");
      return;
    }
    tokenOutput.textContent = data.revocationToken;
    form.hidden = true;
    successPanel.hidden = false;
    status.hidden = true;
    successPanel.focus?.();
  } catch {
    setStatus("Could not send your request. Please check your connection and try again.", "error");
  } finally {
    submitButton.disabled = false;
  }
});

copyTokenButton.addEventListener("click", async () => {
  const token = tokenOutput.textContent ?? "";
  if (!token) return;
  try {
    await navigator.clipboard.writeText(token);
    copyTokenButton.textContent = "Copied";
  } catch {
    copyTokenButton.textContent = "Select and copy the code";
  }
});

updateContactInput();
void loadBookingForm();
