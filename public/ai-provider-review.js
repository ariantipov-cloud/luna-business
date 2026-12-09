let dialogSequence = 0;

function element(documentRef, tagName, className, text) {
  const node = documentRef.createElement(tagName);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function confirmProviderReview({ provider, sections, usageQuote, documentRef = globalThis.document }) {
  const providerName = provider === "openai" ? "OpenAI" : provider === "xai" ? "Grok" : undefined;
  if (providerName === undefined) throw new TypeError("Unsupported AI provider review.");
  if (usageQuote?.provider !== provider || typeof usageQuote.model !== "string" ||
      usageQuote.model.length < 1 || usageQuote.model.length > 100 ||
      typeof usageQuote.maximumReservationUsd !== "string" ||
      !/^(0|[1-9][0-9]{0,8})\.[0-9]{6}$/.test(usageQuote.maximumReservationUsd) ||
      typeof usageQuote.quoteHash !== "string" || !/^[a-f0-9]{64}$/.test(usageQuote.quoteHash)) {
    throw new TypeError("A valid provider cost estimate is required before approval.");
  }
  if (!Array.isArray(sections) || sections.some((section) =>
    typeof section?.title !== "string" || typeof section?.content !== "string")) {
    throw new TypeError("Provider review sections must contain text titles and content.");
  }
  if (typeof documentRef?.createElement !== "function" || !documentRef.body) {
    return Promise.resolve(false);
  }

  const dialog = element(documentRef, "dialog", "provider-review-dialog");
  if (typeof dialog.showModal !== "function") return Promise.resolve(false);

  const titleId = `provider-review-title-${++dialogSequence}`;
  const introductionId = `${titleId}-intro`;
  dialog.setAttribute("aria-labelledby", titleId);
  dialog.setAttribute("aria-describedby", introductionId);

  const shell = element(documentRef, "div", "provider-review-shell");
  const header = element(documentRef, "header", "provider-review-header");
  const title = element(documentRef, "h2", "", "Review what will be sent");
  title.id = titleId;
  const introduction = element(documentRef, "p", "provider-review-intro",
    `This sends the exact information below to ${providerName} and uses paid API credits. ` +
    "No client names, contact details, bookings, appointment information, or chat messages are included.");
  introduction.id = introductionId;
  const costEstimate = element(documentRef, "p", "provider-review-cost",
    `Maximum LUNA reservation estimate for ${usageQuote.model}: $${usageQuote.maximumReservationUsd}. ` +
    "LUNA reserves up to this amount from its shared monthly AI budget before sending; final usage may be lower. " +
    "Provider invoices may differ.");
  header.append(title, introduction, costEstimate);

  const content = element(documentRef, "div", "provider-review-content");
  for (const sectionData of sections) {
    const section = element(documentRef, "section", "provider-review-section");
    section.append(element(documentRef, "h3", "", sectionData.title));
    section.append(element(documentRef, "pre", "provider-review-copy", sectionData.content || "(none selected)"));
    content.append(section);
  }

  const actions = element(documentRef, "footer", "provider-review-actions");
  const cancel = element(documentRef, "button", "button button-quiet", "Cancel — send nothing");
  cancel.type = "button";
  const confirm = element(documentRef, "button", "button button-primary", `Send to ${providerName}`);
  confirm.type = "button";
  actions.append(cancel, confirm);

  shell.append(header, content, actions);
  dialog.append(shell);

  return new Promise((resolve) => {
    let settled = false;
    const finish = (approved) => {
      if (settled) return;
      settled = true;
      if (dialog.open) dialog.close();
      dialog.remove();
      resolve(approved);
    };

    cancel.addEventListener("click", () => finish(false));
    confirm.addEventListener("click", () => finish(true));
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      finish(false);
    });
    dialog.addEventListener("close", () => finish(false));
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) finish(false);
    });

    documentRef.body.append(dialog);
    dialog.showModal();
    cancel.focus({ preventScroll: true });
  });
}
