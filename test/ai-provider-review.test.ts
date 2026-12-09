import assert from "node:assert/strict";
import test from "node:test";
import { confirmProviderReview } from "../public/ai-provider-review.js";

type Listener = (event: { target?: FakeElement; preventDefault(): void }) => void;

class FakeElement {
  readonly children: FakeElement[] = [];
  readonly listeners = new Map<string, Listener[]>();
  readonly attributes = new Map<string, string>();
  className = "";
  id = "";
  type = "";
  textContent = "";
  open = false;
  removed = false;
  focused = false;
  innerHTML: string | undefined;
  readonly tagName: string;

  constructor(tagName: string) {
    this.tagName = tagName;
  }

  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  append(...children: FakeElement[]) { this.children.push(...children); }
  addEventListener(type: string, listener: Listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  dispatch(type: string, target: FakeElement = this) {
    for (const listener of this.listeners.get(type) ?? []) {
      listener({ target, preventDefault() {} });
    }
  }
  showModal: (() => void) | undefined = () => { this.open = true; };
  close() { this.open = false; this.dispatch("close"); }
  remove() { this.removed = true; }
  focus() { this.focused = true; }
  click() { this.dispatch("click"); }
}

class FakeDocument {
  readonly body = new FakeElement("body");
  readonly elements: FakeElement[] = [];
  readonly supportsDialog: boolean;

  constructor(supportsDialog = true) { this.supportsDialog = supportsDialog; }

  createElement(tagName: string) {
    const created = new FakeElement(tagName);
    if (tagName === "dialog" && !this.supportsDialog) created.showModal = undefined;
    this.elements.push(created);
    return created;
  }
}

function reviewElements(documentRef: FakeDocument) {
  return {
    dialog: documentRef.elements.find((node) => node.tagName === "dialog"),
    buttons: documentRef.elements.filter((node) => node.tagName === "button"),
    copies: documentRef.elements.filter((node) => node.className === "provider-review-copy")
  };
}

function syntheticQuote(provider: "openai" | "xai") {
  return {
    provider,
    model: "synthetic-model",
    maximumReservationUsd: "0.100000",
    quoteHash: "a".repeat(64)
  };
}

test("provider review keeps paid request buttons visible in a modal and inserts data as text", async () => {
  const documentRef = new FakeDocument();
  const promise = confirmProviderReview({
    provider: "openai",
    usageQuote: syntheticQuote("openai"),
    sections: [{ title: "Business facts", content: "<img src=x onerror=alert(1)>\nSynthetic offer" }],
    documentRef: documentRef as unknown as Document
  });
  const { dialog, buttons, copies } = reviewElements(documentRef);
  assert.ok(dialog?.open);
  assert.equal(dialog?.attributes.get("aria-labelledby"), documentRef.elements.find((node) => node.tagName === "h2")?.id);
  assert.deepEqual(buttons.map((button) => button.textContent), ["Cancel — send nothing", "Send to OpenAI"]);
  assert.equal(buttons[0]?.focused, true);
  assert.equal(copies[0]?.textContent, "<img src=x onerror=alert(1)>\nSynthetic offer");
  assert.match(documentRef.elements.find((node) => node.className === "provider-review-cost")?.textContent ?? "",
    /maximum luna reservation estimate.*\$0\.100000/iu);
  assert.equal(copies[0]?.innerHTML, undefined);
  assert.equal(documentRef.elements.some((node) => node.tagName === "img"), false);

  buttons[1]?.click();
  assert.equal(await promise, true);
  assert.equal(dialog?.removed, true);
});

test("cancel, Escape, and unsupported dialog APIs never approve a provider request", async () => {
  const cancelledDocument = new FakeDocument();
  const cancelled = confirmProviderReview({
    provider: "xai",
    usageQuote: syntheticQuote("xai"),
    sections: [{ title: "Campaign brief", content: "Synthetic only" }],
    documentRef: cancelledDocument as unknown as Document
  });
  const { dialog, buttons } = reviewElements(cancelledDocument);
  buttons[0]?.click();
  assert.equal(await cancelled, false);
  assert.equal(dialog?.removed, true);

  const escapedDocument = new FakeDocument();
  const escaped = confirmProviderReview({
    provider: "openai",
    usageQuote: syntheticQuote("openai"),
    sections: [],
    documentRef: escapedDocument as unknown as Document
  });
  const escapedDialog = reviewElements(escapedDocument).dialog;
  escapedDialog?.dispatch("cancel");
  assert.equal(await escaped, false);

  const unsupportedDocument = new FakeDocument(false);
  const unsupportedPromise = confirmProviderReview({
    provider: "openai",
    usageQuote: syntheticQuote("openai"),
    sections: [],
    documentRef: unsupportedDocument as unknown as Document
  });
  assert.equal(await unsupportedPromise, false);
});

test("provider review fails closed without a valid matching estimate", async () => {
  const documentRef = new FakeDocument();
  assert.throws(() => confirmProviderReview({
    provider: "openai",
    usageQuote: syntheticQuote("xai"),
    sections: [],
    documentRef: documentRef as unknown as Document
  }), /cost estimate/u);
  assert.equal(documentRef.body.children.length, 0);
});
