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

export function createAssistantDashboard({ requestJson, requireActiveSession }) {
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
  const questionInput = form.elements.namedItem("question");
  const fromInput = form.elements.namedItem("fromDate");
  const toInput = form.elements.namedItem("toDate");
  const providerInput = form.elements.namedItem("provider");
  let pendingReview = null;

  function setBusy(busy) {
    for (const button of form.querySelectorAll("button")) button.disabled = busy;
    confirmButton.disabled = busy || !reviewConfirm.checked;
    cancelButton.disabled = busy;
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
    if (!requireActiveSession()) return;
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
        reviewSummary.textContent = `This will send the displayed ${data.providerInput.task === "describe_services" ? "service catalog fields" : "aggregated ledger totals"} and reply language (${data.providerInput.language}) to ${PROVIDER_NAMES[data.provider]}. Your typed question and customer, chat, booking, and appointment records are not included. Check service titles and descriptions for private details before approving.`;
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
    if (!requireActiveSession() || pendingReview === null || !reviewConfirm.checked) return;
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
      form.addEventListener("submit", (event) => { void preview(event); });
      for (const field of [questionInput, fromInput, toInput, providerInput]) {
        field.addEventListener("input", () => { clearReview(); clearResult(); });
        field.addEventListener("change", () => { clearReview(); clearResult(); });
      }
      reviewConfirm.addEventListener("change", () => {
        confirmButton.disabled = !reviewConfirm.checked;
      });
      confirmButton.addEventListener("click", () => { void confirmReviewedFacts(); });
      cancelButton.addEventListener("click", clearReview);
    },
    async loadStatus() {
      try {
        const data = await requestJson("/api/owner/marketing/status");
        for (const provider of ["openai", "xai"]) {
          const option = providerInput.querySelector(`option[value="${provider}"]`);
          const ready = data.liveRequestsEnabled === true && data.providers?.[provider]?.configured === true;
          option.disabled = !ready;
          if (!ready && providerInput.value === provider) providerInput.value = "mock";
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
      form.reset();
      const today = new Date();
      fromInput.value = localIsoDate(new Date(today.getFullYear(), today.getMonth(), 1));
      toInput.value = localIsoDate(today);
      clearReview();
      clearResult();
      status.textContent = "Checking AI setup…";
    }
  };
}
