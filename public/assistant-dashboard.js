import { minorUnitsToDecimalText } from "./ledger-dashboard.js";

const PROVIDER_NAMES = { openai: "OpenAI", xai: "Grok" };

function localIsoDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function appendFact(target, title, lines) {
  const card = document.createElement("article");
  card.className = "assistant-fact";
  const heading = document.createElement("h4");
  heading.textContent = title;
  card.append(heading);
  for (const line of lines) {
    if (!line) continue;
    const paragraph = document.createElement("p");
    paragraph.textContent = line;
    card.append(paragraph);
  }
  target.append(card);
}

function renderFacts(target, facts) {
  target.replaceChildren();
  if (facts.intent === "services") {
    const services = facts.services ?? [];
    if (services.length === 0) {
      appendFact(target, "Service catalog", ["No active services."]);
      return;
    }
    for (const service of services) {
      appendFact(target, service.title, [
        service.description,
        service.descriptionTruncated ? "Description shortened to 300 characters." : "",
        `${service.durationMinutes} minutes · ${service.price}`
      ]);
    }
    if (facts.serviceListTruncated) {
      appendFact(target, "Catalog limit", [
        `Showing ${facts.includedServices} of ${facts.totalActiveServices} active services to keep provider input bounded.`
      ]);
    }
    return;
  }

  appendFact(target, "Selected period", [`${facts.period.fromDate} — ${facts.period.toDate}`]);
  const summaries = facts.summaries ?? [];
  if (summaries.length === 0) {
    appendFact(target, "Ledger", ["No recorded income or expenses for this period."]);
    return;
  }
  for (const summary of summaries) {
    const kind = summary.kind === "income" ? "Income" : "Expense";
    appendFact(target, `${kind} · ${summary.currency}`, [
      summary.amount,
      `${summary.entryCount} records`
    ]);
  }
}

export function createAssistantDashboard({
  requestJson,
  requireActiveSession,
  onAvailabilityCreated = async () => {},
  onLedgerEntryCreated = async () => {}
}) {
  const form = document.getElementById("assistant-form");
  if (!(form instanceof HTMLFormElement)) return { initialize() {}, loadStatus: async () => {}, reset() {} };

  const status = document.getElementById("assistant-provider-status");
  const review = document.getElementById("assistant-review");
  const reviewSummary = document.getElementById("assistant-review-summary");
  const reviewFacts = document.getElementById("assistant-review-facts");
  const reviewConfirm = document.getElementById("assistant-review-confirm");
  const confirmButton = document.getElementById("assistant-confirm");
  const cancelButton = document.getElementById("assistant-cancel");
  const result = document.getElementById("assistant-result");
  const answer = document.getElementById("assistant-answer");
  const resultFacts = document.getElementById("assistant-result-facts");
  const voiceButton = document.getElementById("assistant-voice-button");
  const voiceLanguage = document.getElementById("assistant-voice-language");
  const voiceStatus = document.getElementById("assistant-voice-status");
  const availabilityVoiceButton = document.getElementById("assistant-availability-voice-button");
  const availabilityVoiceStatus = document.getElementById("assistant-availability-voice-status");
  const ledgerEntryVoiceButton = document.getElementById("assistant-ledger-entry-voice-button");
  const ledgerEntryVoiceStatus = document.getElementById("assistant-ledger-entry-voice-status");
  const availabilityForm = document.getElementById("assistant-availability-form");
  const availabilityProviderReview = document.getElementById("assistant-action-provider-review");
  const availabilityProviderSummary = document.getElementById("assistant-action-provider-summary");
  const availabilityProviderCommand = document.getElementById("assistant-action-provider-command");
  const availabilityProviderConfirm = document.getElementById("assistant-action-provider-confirm");
  const availabilityProviderSend = document.getElementById("assistant-action-provider-send");
  const availabilityProviderCancel = document.getElementById("assistant-action-provider-cancel");
  const availabilityFormStatus = document.getElementById("assistant-action-form-status");
  const availabilityResult = document.getElementById("assistant-action-result");
  const availabilityStatus = document.getElementById("assistant-action-status");
  const availabilityStart = document.getElementById("assistant-action-start");
  const availabilityEnd = document.getElementById("assistant-action-end");
  const availabilitySaveConfirm = document.getElementById("assistant-action-save-confirm");
  const availabilitySaveButton = document.getElementById("assistant-action-save");
  const availabilityCancelButton = document.getElementById("assistant-action-cancel");
  const ledgerEntryForm = document.getElementById("assistant-ledger-entry-form");
  const ledgerEntryFormStatus = document.getElementById("assistant-ledger-entry-form-status");
  const ledgerEntryCommandInput = ledgerEntryForm.elements.namedItem("command");
  const ledgerEntryProviderInput = ledgerEntryForm.elements.namedItem("provider");
  const ledgerEntryProviderReview = document.getElementById("assistant-ledger-entry-provider-review");
  const ledgerEntryProviderSummary = document.getElementById("assistant-ledger-entry-provider-summary");
  const ledgerEntryProviderCommand = document.getElementById("assistant-ledger-entry-provider-command");
  const ledgerEntryProviderConfirm = document.getElementById("assistant-ledger-entry-provider-confirm");
  const ledgerEntryProviderSend = document.getElementById("assistant-ledger-entry-provider-send");
  const ledgerEntryProviderCancel = document.getElementById("assistant-ledger-entry-provider-cancel");
  const ledgerEntryResult = document.getElementById("assistant-ledger-entry-result");
  const ledgerEntryStatus = document.getElementById("assistant-ledger-entry-status");
  const ledgerEntryKind = document.getElementById("assistant-ledger-entry-kind");
  const ledgerEntryAmount = document.getElementById("assistant-ledger-entry-amount");
  const ledgerEntryCategory = document.getElementById("assistant-ledger-entry-category");
  const ledgerEntryDate = document.getElementById("assistant-ledger-entry-date");
  const ledgerEntryDescription = document.getElementById("assistant-ledger-entry-description");
  const ledgerEntrySaveConfirm = document.getElementById("assistant-ledger-entry-save-confirm");
  const ledgerEntrySave = document.getElementById("assistant-ledger-entry-save");
  const ledgerEntryCancel = document.getElementById("assistant-ledger-entry-cancel");
  const questionInput = form.elements.namedItem("question");
  const fromInput = form.elements.namedItem("fromDate");
  const toInput = form.elements.namedItem("toDate");
  const providerInput = form.elements.namedItem("provider");
  const availabilityCommandInput = availabilityForm.elements.namedItem("command");
  const availabilityProviderInput = availabilityForm.elements.namedItem("provider");
  const voiceControls = [
    { button: voiceButton, status: voiceStatus, input: questionInput, label: "question", kind: "question" },
    { button: availabilityVoiceButton, status: availabilityVoiceStatus, input: availabilityCommandInput, label: "schedule command", kind: "schedule" },
    { button: ledgerEntryVoiceButton, status: ledgerEntryVoiceStatus, input: ledgerEntryCommandInput, label: "ledger command", kind: "ledger" }
  ];
  let pendingReview = null;
  let pendingAvailabilityProviderReview = null;
  let pendingAvailabilityWindow = null;
  let availabilityBusy = false;
  let pendingLedgerProviderReview = null;
  let pendingLedgerEntry = null;
  let ledgerEntryBusy = false;
  let activeRecognition = null;
  let voiceStarting = false;
  let voiceError = false;
  let assistantBusy = false;

  function onDeviceRecognitionConstructor() {
    const constructor = window.SpeechRecognition;
    if (!window.isSecureContext || typeof constructor !== "function" ||
        typeof constructor.available !== "function" ||
        !("processLocally" in constructor.prototype)) return undefined;
    return constructor;
  }

  function voiceInProgress() {
    return voiceStarting || activeRecognition !== null;
  }

  function updateVoiceButtons() {
    const unavailable = onDeviceRecognitionConstructor() === undefined;
    const busy = voiceInProgress() || assistantBusy || availabilityBusy || ledgerEntryBusy;
    for (const controls of voiceControls) controls.button.disabled = unavailable || busy;
    voiceLanguage.disabled = busy;
    confirmButton.disabled = busy || !reviewConfirm.checked;
    updateAvailabilityActionButtons();
    updateLedgerEntryButtons();
  }

  function stopVoiceInput() {
    const recognition = activeRecognition;
    activeRecognition = null;
    voiceStarting = false;
    voiceLanguage.disabled = false;
    if (recognition !== null) {
      try {
        recognition.abort();
      } catch {
        // The recognition service may already have stopped.
      }
    }
    updateVoiceButtons();
  }

  function finishVoiceSetup() {
    voiceStarting = false;
    voiceLanguage.disabled = false;
    updateVoiceButtons();
  }

  async function startVoiceInput(controls, beforeStart = () => {}) {
    if (!requireActiveSession() || voiceInProgress() || assistantBusy || availabilityBusy || ledgerEntryBusy) return;
    const Recognition = onDeviceRecognitionConstructor();
    if (Recognition === undefined) {
      controls.status.textContent = `This browser does not support on-device dictation. Type your ${controls.label} instead.`;
      controls.button.disabled = true;
      return;
    }

    beforeStart();
    voiceStarting = true;
    updateVoiceButtons();
    voiceLanguage.disabled = true;
    controls.status.textContent = "Checking on-device speech recognition for this language…";
    const language = voiceLanguage.value;
    try {
      const availability = await Recognition.available({ langs: [language], processLocally: true });
      if (!voiceStarting) return;
      if (availability === "downloadable") {
        if (typeof Recognition.install !== "function") {
          controls.status.textContent = `The on-device language pack is not installed, and this browser cannot install it. Type your ${controls.label} instead.`;
          finishVoiceSetup();
          return;
        }
        controls.status.textContent = "Downloading the on-device language pack. Try dictation again when it is ready.";
        const installed = await Recognition.install({ langs: [language], processLocally: true });
        if (!voiceStarting) return;
        if (installed) {
          controls.status.textContent = "The language pack is ready on this device. Tap the dictation button again.";
        } else {
          controls.status.textContent = `The on-device language pack could not be installed. Type your ${controls.label} instead.`;
        }
        finishVoiceSetup();
        return;
      }
      if (availability === "downloading") {
        controls.status.textContent = "The on-device language pack is still downloading. Try again when it is ready.";
        finishVoiceSetup();
        return;
      }
      if (availability !== "available") {
        controls.status.textContent = "On-device dictation is not available for this language on this device.";
        finishVoiceSetup();
        return;
      }

      const recognition = new Recognition();
      if (!("processLocally" in recognition)) {
        controls.status.textContent = `This browser cannot guarantee on-device dictation. Type your ${controls.label} instead.`;
        finishVoiceSetup();
        return;
      }
      recognition.processLocally = true;
      if (recognition.processLocally !== true) {
        controls.status.textContent = `This browser cannot guarantee on-device dictation. Type your ${controls.label} instead.`;
        finishVoiceSetup();
        return;
      }
      recognition.lang = language;
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      voiceError = false;
      activeRecognition = recognition;
      recognition.addEventListener("result", (event) => {
        const transcript = Array.from(event.results ?? [])
          .filter((item) => item.isFinal)
          .map((item) => item[0]?.transcript ?? "")
          .join(" ")
          .trim();
        if (transcript.length === 0) {
          controls.status.textContent = `No speech was recognized. Try again or type your ${controls.label}.`;
          return;
        }
        const existing = controls.input.value.trim();
        const combined = [existing, transcript].filter(Boolean).join(" ");
        if (combined.length > 500) {
          controls.status.textContent = `The recognized text is too long for one ${controls.label}. Shorten it or type a shorter command.`;
          return;
        }
        controls.input.value = combined;
        controls.input.dispatchEvent(new Event("input", { bubbles: true }));
        controls.input.focus();
        controls.status.textContent = controls.kind === "question"
          ? "Dictation added to the question. Review and edit it before choosing Preview answer."
          : controls.kind === "schedule"
            ? "Dictation added to the schedule command. Review and edit it before choosing Review schedule command."
            : "Dictation added to the ledger command. Review and edit it before choosing Review ledger command.";
      });
      recognition.addEventListener("error", (event) => {
        voiceError = true;
        if (activeRecognition === recognition) activeRecognition = null;
        voiceStarting = false;
        voiceLanguage.disabled = false;
        updateVoiceButtons();
        controls.status.textContent = event.error === "not-allowed"
          ? `Microphone permission was not granted. You can type your ${controls.label} instead.`
          : "On-device dictation stopped. Check microphone permission or language availability, then try again.";
      });
      recognition.addEventListener("end", () => {
        if (activeRecognition === recognition) activeRecognition = null;
        voiceStarting = false;
        voiceLanguage.disabled = false;
        updateVoiceButtons();
        if (!voiceError && controls.status.textContent.startsWith("Listening")) {
          controls.status.textContent = `Dictation ended. Review the ${controls.label} before continuing.`;
        }
      });
      voiceStarting = false;
      updateVoiceButtons();
      controls.status.textContent = `Listening on this device. Say the ${controls.label}, then review the transcript.`;
      recognition.start();
    } catch {
      activeRecognition = null;
      voiceStarting = false;
      voiceLanguage.disabled = false;
      updateVoiceButtons();
      controls.status.textContent = "On-device dictation could not start. Check microphone permission and try again.";
    }
  }

  function setBusy(busy) {
    assistantBusy = busy;
    for (const button of form.querySelectorAll("button")) button.disabled = busy;
    confirmButton.disabled = busy || !reviewConfirm.checked;
    cancelButton.disabled = busy;
    updateVoiceButtons();
  }

  function clearReview() {
    pendingReview = null;
    review.hidden = true;
    reviewSummary.textContent = "";
    reviewFacts.replaceChildren();
    reviewConfirm.checked = false;
    confirmButton.disabled = true;
  }

  function clearResult() {
    answer.textContent = "";
    resultFacts.replaceChildren();
    result.hidden = true;
  }

  function updateAvailabilityActionButtons() {
    availabilityProviderSend.disabled = availabilityBusy || voiceInProgress() || pendingAvailabilityProviderReview === null ||
      !availabilityProviderConfirm.checked;
    availabilitySaveButton.disabled = availabilityBusy || voiceInProgress() || pendingAvailabilityWindow === null ||
      !availabilitySaveConfirm.checked;
    availabilityProviderCancel.disabled = availabilityBusy;
    availabilityCancelButton.disabled = availabilityBusy;
  }

  function setAvailabilityBusy(busy) {
    availabilityBusy = busy;
    for (const button of availabilityForm.querySelectorAll("button")) button.disabled = busy;
    availabilityCommandInput.disabled = busy;
    availabilityProviderInput.disabled = busy;
    updateAvailabilityActionButtons();
    updateVoiceButtons();
  }

  function clearAvailabilityDrafts() {
    pendingAvailabilityProviderReview = null;
    availabilityProviderReview.hidden = true;
    availabilityProviderSummary.textContent = "";
    availabilityProviderCommand.textContent = "";
    availabilityProviderConfirm.checked = false;
    pendingAvailabilityWindow = null;
    availabilityResult.hidden = true;
    availabilityStatus.textContent = "";
    availabilityStart.textContent = "";
    availabilityEnd.textContent = "";
    availabilitySaveConfirm.checked = false;
    updateAvailabilityActionButtons();
  }

  function showAvailabilityFailure(error) {
    if (error?.status === 400) {
      availabilityFormStatus.textContent = "Use an explicit, valid date, start time, end time, and UTC offset. Client or contact details are not accepted.";
    } else if (error?.status === 409) {
      clearAvailabilityDrafts();
      availabilityFormStatus.textContent = "The reviewed command changed or live AI is disabled. Review the command again; no calendar change was made.";
    } else if (error?.status === 503) {
      availabilityFormStatus.textContent = "The availability service or selected provider is unavailable. No calendar change was made.";
    } else if (error?.status === 502) {
      availabilityFormStatus.textContent = "The selected AI provider could not complete this request. No calendar change was made.";
    } else {
      availabilityFormStatus.textContent = "The availability request failed. Check the command and try again; no calendar change was made.";
    }
  }

  function displayAvailabilityWindow(data) {
    if (data?.needsDetails === true) {
      clearAvailabilityDrafts();
      availabilityFormStatus.textContent = "The command does not specify one complete window. Add the date, start time, end time, and UTC offset, then review again.";
      return;
    }
    const draft = data?.draft;
    if (typeof draft?.startsAt !== "string" || typeof draft?.endsAt !== "string" ||
        typeof data.approvedWindowHash !== "string" || !/^[a-f0-9]{64}$/.test(data.approvedWindowHash)) {
      clearAvailabilityDrafts();
      availabilityFormStatus.textContent = "The proposed window could not be verified. No calendar change was made.";
      return;
    }
    pendingAvailabilityWindow = { window: draft, approvedWindowHash: data.approvedWindowHash };
    availabilityStart.textContent = draft.startsAt.replace("T", " ");
    availabilityEnd.textContent = draft.endsAt.replace("T", " ");
    availabilitySaveConfirm.checked = false;
    availabilityResult.hidden = false;
    availabilityStatus.textContent = data.provider === "mock"
      ? "Parsed locally from the explicit command; no AI provider was called."
      : `Prepared by ${PROVIDER_NAMES[data.provider]}; LUNA has not saved this window.`;
    availabilityFormStatus.textContent = data.provider === "mock"
      ? "Local preview ready. No provider request was made. Review the exact window before adding it."
      : `Window prepared by ${PROVIDER_NAMES[data.provider]}. Review the exact values before saving; only the approved window will be added.`;
    updateAvailabilityActionButtons();
  }

  async function previewAvailability(event) {
    event.preventDefault();
    if (voiceInProgress()) {
      availabilityFormStatus.textContent = "Wait for dictation to finish, then review the command.";
      return;
    }
    if (!requireActiveSession()) return;
    clearAvailabilityDrafts();
    const body = {
      command: availabilityCommandInput.value.trim(),
      provider: availabilityProviderInput.value
    };
    availabilityFormStatus.textContent = "";
    setAvailabilityBusy(true);
    try {
      const data = await requestJson("/api/owner/assistant/availability", {
        method: "POST",
        body: JSON.stringify(body)
      });
      if (data.previewOnly === true && data.providerInput?.command === body.command &&
          typeof data.commandHash === "string" && /^[a-f0-9]{64}$/.test(data.commandHash)) {
        pendingAvailabilityProviderReview = { ...body, commandHash: data.commandHash };
        availabilityProviderSummary.textContent = `The exact command below will be sent to ${PROVIDER_NAMES[data.provider]}. No client, chat, booking, or appointment records are included. Nothing has been sent yet.`;
        availabilityProviderCommand.textContent = data.providerInput.command;
        availabilityProviderReview.hidden = false;
        availabilityFormStatus.textContent = "Review the exact command. The provider is not called until you approve it.";
      } else {
        displayAvailabilityWindow(data);
      }
    } catch (error) {
      showAvailabilityFailure(error);
    } finally {
      setAvailabilityBusy(false);
    }
  }

  async function prepareReviewedAvailability() {
    if (voiceInProgress() || !requireActiveSession() || pendingAvailabilityProviderReview === null ||
        !availabilityProviderConfirm.checked) return;
    const currentCommand = availabilityCommandInput.value.trim();
    const currentProvider = availabilityProviderInput.value;
    if (currentCommand !== pendingAvailabilityProviderReview.command ||
        currentProvider !== pendingAvailabilityProviderReview.provider) {
      clearAvailabilityDrafts();
      availabilityFormStatus.textContent = "The command or provider changed. Review it again before sending.";
      return;
    }
    setAvailabilityBusy(true);
    try {
      const data = await requestJson("/api/owner/assistant/availability", {
        method: "POST",
        body: JSON.stringify({
          command: pendingAvailabilityProviderReview.command,
          provider: pendingAvailabilityProviderReview.provider,
          approvedCommandHash: pendingAvailabilityProviderReview.commandHash
        })
      });
      pendingAvailabilityProviderReview = null;
      availabilityProviderReview.hidden = true;
      displayAvailabilityWindow(data);
    } catch (error) {
      showAvailabilityFailure(error);
    } finally {
      setAvailabilityBusy(false);
    }
  }

  async function saveAvailabilityWindow() {
    if (voiceInProgress() || !requireActiveSession() || pendingAvailabilityWindow === null || !availabilitySaveConfirm.checked) return;
    setAvailabilityBusy(true);
    try {
      await requestJson("/api/owner/assistant/availability/confirm", {
        method: "POST",
        body: JSON.stringify(pendingAvailabilityWindow)
      });
      clearAvailabilityDrafts();
      availabilityForm.reset();
      availabilityFormStatus.textContent = "Availability window added to this workspace calendar.";
      await onAvailabilityCreated();
    } catch (error) {
      showAvailabilityFailure(error);
    } finally {
      setAvailabilityBusy(false);
    }
  }

  function updateLedgerEntryButtons() {
    ledgerEntryProviderSend.disabled = ledgerEntryBusy || voiceInProgress() || pendingLedgerProviderReview === null ||
      !ledgerEntryProviderConfirm.checked;
    ledgerEntrySave.disabled = ledgerEntryBusy || voiceInProgress() || pendingLedgerEntry === null || !ledgerEntrySaveConfirm.checked;
    ledgerEntryProviderCancel.disabled = ledgerEntryBusy;
    ledgerEntryCancel.disabled = ledgerEntryBusy;
  }

  function setLedgerEntryBusy(busy) {
    ledgerEntryBusy = busy;
    for (const button of ledgerEntryForm.querySelectorAll("button")) button.disabled = busy;
    ledgerEntryCommandInput.disabled = busy;
    ledgerEntryProviderInput.disabled = busy;
    updateLedgerEntryButtons();
    updateVoiceButtons();
  }

  function clearLedgerEntryDrafts() {
    pendingLedgerProviderReview = null;
    ledgerEntryProviderReview.hidden = true;
    ledgerEntryProviderSummary.textContent = "";
    ledgerEntryProviderCommand.textContent = "";
    ledgerEntryProviderConfirm.checked = false;
    pendingLedgerEntry = null;
    ledgerEntryResult.hidden = true;
    ledgerEntryStatus.textContent = "";
    ledgerEntryKind.textContent = "";
    ledgerEntryAmount.textContent = "";
    ledgerEntryCategory.textContent = "";
    ledgerEntryDate.textContent = "";
    ledgerEntryDescription.textContent = "";
    ledgerEntrySaveConfirm.checked = false;
    updateLedgerEntryButtons();
  }

  function showLedgerEntryFailure(error) {
    if (error?.status === 400) {
      ledgerEntryFormStatus.textContent = "Check that the command has an exact amount, currency, kind, category, and calendar date. Customer details are not accepted.";
    } else if (error?.status === 409) {
      clearLedgerEntryDrafts();
      ledgerEntryFormStatus.textContent = "The reviewed command or entry changed, or live AI is disabled. Review again; no ledger entry was saved.";
    } else if (error?.status === 503) {
      ledgerEntryFormStatus.textContent = "The ledger service or selected provider is unavailable. No entry was saved.";
    } else if (error?.status === 502) {
      ledgerEntryFormStatus.textContent = "The selected AI provider could not prepare a valid entry. No ledger entry was saved.";
    } else {
      ledgerEntryFormStatus.textContent = "The ledger request failed. Check the command and try again; no entry was saved.";
    }
  }

  function displayLedgerEntryDraft(data) {
    if (data?.needsDetails === true) {
      clearLedgerEntryDrafts();
      ledgerEntryFormStatus.textContent = "The command is missing a clear amount, currency, kind, category, or exact date. Add those details and review again.";
      return;
    }
    const entry = data?.entry;
    if (!entry || !Number.isSafeInteger(entry.amountMinor) || entry.amountMinor <= 0 ||
        !/^[A-Z]{3}$/.test(entry.currency) || (entry.kind !== "income" && entry.kind !== "expense") ||
        typeof entry.category !== "string" || typeof entry.businessDate !== "string" ||
        typeof data.approvedEntryHash !== "string" || !/^[a-f0-9]{64}$/.test(data.approvedEntryHash)) {
      clearLedgerEntryDrafts();
      ledgerEntryFormStatus.textContent = "The proposed ledger entry could not be verified. No entry was saved.";
      return;
    }
    pendingLedgerEntry = { entry, approvedEntryHash: data.approvedEntryHash };
    ledgerEntryKind.textContent = entry.kind === "income" ? "Manual income" : "Manual expense";
    try {
      ledgerEntryAmount.textContent = `${minorUnitsToDecimalText(entry.amountMinor, entry.currency)} ${entry.currency}`;
    } catch {
      clearLedgerEntryDrafts();
      ledgerEntryFormStatus.textContent = "The proposed currency or amount could not be verified. No entry was saved.";
      return;
    }
    ledgerEntryCategory.textContent = `Category: ${entry.category}`;
    ledgerEntryDate.textContent = `Business date: ${entry.businessDate}`;
    ledgerEntryDescription.textContent = entry.description ? `Description: ${entry.description}` : "No description";
    ledgerEntrySaveConfirm.checked = false;
    ledgerEntryResult.hidden = false;
    ledgerEntryStatus.textContent = data.provider === "mock"
      ? "Prepared locally. No AI provider was called; nothing has been saved."
      : `Prepared by ${PROVIDER_NAMES[data.provider]}; nothing has been saved yet.`;
    updateLedgerEntryButtons();
  }

  async function previewLedgerEntry(event) {
    event.preventDefault();
    if (voiceInProgress()) {
      ledgerEntryFormStatus.textContent = "Wait for dictation to finish, then review the command.";
      return;
    }
    if (!requireActiveSession()) return;
    clearLedgerEntryDrafts();
    const body = { command: ledgerEntryCommandInput.value.trim(), provider: ledgerEntryProviderInput.value };
    ledgerEntryFormStatus.textContent = "";
    setLedgerEntryBusy(true);
    try {
      const data = await requestJson("/api/owner/assistant/ledger-entry", {
        method: "POST",
        body: JSON.stringify(body)
      });
      if (data.previewOnly === true && data.providerInput?.command === body.command &&
          typeof data.commandHash === "string" && /^[a-f0-9]{64}$/.test(data.commandHash)) {
        pendingLedgerProviderReview = { ...body, commandHash: data.commandHash };
        ledgerEntryProviderSummary.textContent = `The exact command below will be sent to ${PROVIDER_NAMES[data.provider]}. No client, chat, booking, or appointment records are included. Nothing has been sent yet.`;
        ledgerEntryProviderCommand.textContent = data.providerInput.command;
        ledgerEntryProviderReview.hidden = false;
        ledgerEntryFormStatus.textContent = "Review the exact command. The provider is not called until you approve it.";
      } else {
        displayLedgerEntryDraft(data);
      }
    } catch (error) {
      showLedgerEntryFailure(error);
    } finally {
      setLedgerEntryBusy(false);
    }
  }

  async function prepareReviewedLedgerEntry() {
    if (voiceInProgress() || !requireActiveSession() || pendingLedgerProviderReview === null || !ledgerEntryProviderConfirm.checked) return;
    if (ledgerEntryCommandInput.value.trim() !== pendingLedgerProviderReview.command ||
        ledgerEntryProviderInput.value !== pendingLedgerProviderReview.provider) {
      clearLedgerEntryDrafts();
      ledgerEntryFormStatus.textContent = "The command or provider changed. Review it again before sending.";
      return;
    }
    setLedgerEntryBusy(true);
    try {
      const data = await requestJson("/api/owner/assistant/ledger-entry", {
        method: "POST",
        body: JSON.stringify({
          command: pendingLedgerProviderReview.command,
          provider: pendingLedgerProviderReview.provider,
          approvedCommandHash: pendingLedgerProviderReview.commandHash
        })
      });
      pendingLedgerProviderReview = null;
      ledgerEntryProviderReview.hidden = true;
      displayLedgerEntryDraft(data);
    } catch (error) {
      showLedgerEntryFailure(error);
    } finally {
      setLedgerEntryBusy(false);
    }
  }

  async function saveLedgerEntryDraft() {
    if (voiceInProgress() || !requireActiveSession() || pendingLedgerEntry === null || !ledgerEntrySaveConfirm.checked) return;
    setLedgerEntryBusy(true);
    try {
      await requestJson("/api/owner/assistant/ledger-entry/confirm", {
        method: "POST",
        body: JSON.stringify(pendingLedgerEntry)
      });
      clearLedgerEntryDrafts();
      ledgerEntryForm.reset();
      ledgerEntryFormStatus.textContent = "Manual ledger entry saved.";
      await onLedgerEntryCreated();
    } catch (error) {
      showLedgerEntryFailure(error);
    } finally {
      setLedgerEntryBusy(false);
    }
  }

  function displayAnswer(data) {
    clearReview();
    answer.textContent = data.answer;
    renderFacts(resultFacts, data.facts);
    result.hidden = false;
  }

  function currentBody() {
    return {
      question: questionInput.value.trim(),
      fromDate: fromInput.value,
      toDate: toInput.value,
      provider: providerInput.value
    };
  }

  function sameRequest(first, second) {
    return first.question === second.question && first.fromDate === second.fromDate &&
      first.toDate === second.toDate && first.provider === second.provider;
  }

  function showFailure(error) {
    clearReview();
    if (error?.status === 400) {
      status.textContent = "I can answer questions about your services or your ledger totals. Choose a valid date period for ledger questions.";
    } else if (error?.status === 409) {
      status.textContent = "The reviewed facts changed or live AI requests are disabled. Preview again or choose local preview.";
    } else if (error?.status === 503) {
      status.textContent = "The assistant or selected provider is unavailable. Your question has not been sent to an AI provider.";
    } else if (error?.status === 502) {
      status.textContent = "The AI provider could not complete this request. Try again later.";
    } else {
      status.textContent = "The assistant could not complete this request. Your entered text is still on this page.";
    }
  }

  async function preview(event) {
    event.preventDefault();
    if (voiceInProgress()) {
      voiceStatus.textContent = "Wait for dictation to finish, then review the question.";
      return;
    }
    if (!requireActiveSession()) return;
    stopVoiceInput();
    clearReview();
    clearResult();
    const body = currentBody();
    setBusy(true);
    try {
      const data = await requestJson("/api/owner/assistant/query", {
        method: "POST",
        body: JSON.stringify(body)
      });
      if (data.previewOnly === true) {
        pendingReview = { body, factsHash: data.factsHash };
        reviewSummary.textContent = `This will send the displayed ${data.providerInput.task === "describe_services" ? "service catalog fields" : "aggregated ledger totals"} and reply language (${data.providerInput.language}) to ${PROVIDER_NAMES[data.provider]}. Your typed or dictated question and customer, chat, booking, and appointment records are not included. Check service titles and descriptions for private details before approving.`;
        renderFacts(reviewFacts, data.providerInput.facts);
        review.hidden = false;
        status.textContent = "Review the exact business facts below. Nothing has been sent yet.";
        return;
      }
      displayAnswer(data);
      status.textContent = data.provider === "mock"
        ? "Local preview ready. No provider request was made."
        : `Answer ready from ${PROVIDER_NAMES[data.provider]}.`;
    } catch (error) {
      showFailure(error);
    } finally {
      setBusy(false);
    }
  }

  async function confirmReviewedFacts() {
    if (voiceInProgress() || !requireActiveSession() || pendingReview === null || !reviewConfirm.checked) return;
    if (!sameRequest(pendingReview.body, currentBody())) {
      clearReview();
      status.textContent = "The question or selected period changed. Preview it again before sending.";
      return;
    }
    const body = { ...pendingReview.body, approvedFactsHash: pendingReview.factsHash };
    setBusy(true);
    try {
      const data = await requestJson("/api/owner/assistant/query", {
        method: "POST",
        body: JSON.stringify(body)
      });
      displayAnswer(data);
      status.textContent = `Answer ready from ${PROVIDER_NAMES[data.provider]}.`;
    } catch (error) {
      showFailure(error);
    } finally {
      setBusy(false);
    }
  }

  return {
    initialize() {
      const today = new Date();
      fromInput.value = localIsoDate(new Date(today.getFullYear(), today.getMonth(), 1));
      toInput.value = localIsoDate(today);
      const Recognition = onDeviceRecognitionConstructor();
      updateVoiceButtons();
      if (Recognition === undefined) {
        for (const controls of voiceControls) {
          controls.status.textContent = `This browser does not support on-device dictation. Type your ${controls.label} instead.`;
        }
      }
      voiceButton.addEventListener("click", () => { void startVoiceInput(voiceControls[0]); });
      availabilityVoiceButton.addEventListener("click", () => {
        void startVoiceInput(voiceControls[1], () => clearAvailabilityDrafts());
      });
      ledgerEntryVoiceButton.addEventListener("click", () => {
        void startVoiceInput(voiceControls[2], () => clearLedgerEntryDrafts());
      });
      form.addEventListener("submit", (event) => { void preview(event); });
      for (const field of [questionInput, fromInput, toInput, providerInput]) {
        field.addEventListener("input", () => { clearReview(); clearResult(); });
        field.addEventListener("change", () => { clearReview(); clearResult(); });
      }
      reviewConfirm.addEventListener("change", () => {
        confirmButton.disabled = voiceInProgress() || assistantBusy || !reviewConfirm.checked;
      });
      confirmButton.addEventListener("click", () => { void confirmReviewedFacts(); });
      cancelButton.addEventListener("click", clearReview);
      availabilityForm.addEventListener("submit", (event) => { void previewAvailability(event); });
      for (const field of [availabilityCommandInput, availabilityProviderInput]) {
        field.addEventListener("input", () => {
          const hadDraft = pendingAvailabilityProviderReview !== null || pendingAvailabilityWindow !== null;
          clearAvailabilityDrafts();
          if (hadDraft) availabilityFormStatus.textContent = "The command or provider changed. Review again; nothing was sent or saved.";
        });
        field.addEventListener("change", () => {
          const hadDraft = pendingAvailabilityProviderReview !== null || pendingAvailabilityWindow !== null;
          clearAvailabilityDrafts();
          if (hadDraft) availabilityFormStatus.textContent = "The command or provider changed. Review again; nothing was sent or saved.";
        });
      }
      availabilityProviderConfirm.addEventListener("change", updateAvailabilityActionButtons);
      availabilitySaveConfirm.addEventListener("change", updateAvailabilityActionButtons);
      availabilityProviderSend.addEventListener("click", () => { void prepareReviewedAvailability(); });
      availabilityProviderCancel.addEventListener("click", () => {
        clearAvailabilityDrafts();
        availabilityFormStatus.textContent = "Provider review cancelled. Nothing was sent.";
      });
      availabilitySaveButton.addEventListener("click", () => { void saveAvailabilityWindow(); });
      availabilityCancelButton.addEventListener("click", () => {
        clearAvailabilityDrafts();
        availabilityFormStatus.textContent = "Calendar change cancelled. Nothing was saved.";
      });
      ledgerEntryForm.addEventListener("submit", (event) => { void previewLedgerEntry(event); });
      for (const field of [ledgerEntryCommandInput, ledgerEntryProviderInput]) {
        field.addEventListener("input", () => {
          const hadDraft = pendingLedgerProviderReview !== null || pendingLedgerEntry !== null;
          clearLedgerEntryDrafts();
          if (hadDraft) ledgerEntryFormStatus.textContent = "The command or provider changed. Review again; nothing was sent or saved.";
        });
        field.addEventListener("change", () => {
          const hadDraft = pendingLedgerProviderReview !== null || pendingLedgerEntry !== null;
          clearLedgerEntryDrafts();
          if (hadDraft) ledgerEntryFormStatus.textContent = "The command or provider changed. Review again; nothing was sent or saved.";
        });
      }
      ledgerEntryProviderConfirm.addEventListener("change", updateLedgerEntryButtons);
      ledgerEntrySaveConfirm.addEventListener("change", updateLedgerEntryButtons);
      ledgerEntryProviderSend.addEventListener("click", () => { void prepareReviewedLedgerEntry(); });
      ledgerEntryProviderCancel.addEventListener("click", () => {
        clearLedgerEntryDrafts();
        ledgerEntryFormStatus.textContent = "Provider review cancelled. Nothing was sent.";
      });
      ledgerEntrySave.addEventListener("click", () => { void saveLedgerEntryDraft(); });
      ledgerEntryCancel.addEventListener("click", () => {
        clearLedgerEntryDrafts();
        ledgerEntryFormStatus.textContent = "Ledger change cancelled. Nothing was saved.";
      });
    },
    async loadStatus() {
      try {
        const data = await requestJson("/api/owner/marketing/status");
        for (const provider of ["openai", "xai"]) {
          const option = providerInput.querySelector(`option[value="${provider}"]`);
          const ready = data.liveRequestsEnabled === true && data.providers?.[provider]?.configured === true;
          option.disabled = !ready;
          if (!ready && providerInput.value === provider) providerInput.value = "mock";
          const availabilityOption = availabilityProviderInput.querySelector(`option[value="${provider}"]`);
          availabilityOption.disabled = !ready;
          if (!ready && availabilityProviderInput.value === provider) availabilityProviderInput.value = "mock";
          const ledgerEntryOption = ledgerEntryProviderInput.querySelector(`option[value="${provider}"]`);
          ledgerEntryOption.disabled = !ready;
          if (!ready && ledgerEntryProviderInput.value === provider) ledgerEntryProviderInput.value = "mock";
        }
        if (!data.liveRequestsEnabled) {
          status.textContent = "Live AI requests are disabled. You can use the local preview without spending provider credits.";
        } else {
          status.textContent = "Live AI requests are available only after reviewing and approving the exact facts for each request.";
        }
      } catch {
        status.textContent = "AI setup status could not be checked. Local preview remains available.";
      }
    },
    reset() {
      stopVoiceInput();
      form.reset();
      const today = new Date();
      fromInput.value = localIsoDate(new Date(today.getFullYear(), today.getMonth(), 1));
      toInput.value = localIsoDate(today);
      clearReview();
      clearResult();
      availabilityForm.reset();
      clearAvailabilityDrafts();
      availabilityFormStatus.textContent = "";
      ledgerEntryForm.reset();
      clearLedgerEntryDrafts();
      ledgerEntryFormStatus.textContent = "";
      status.textContent = "Checking AI setup…";
    }
  };
}
