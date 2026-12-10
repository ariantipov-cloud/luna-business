import assert from "node:assert/strict";
import test from "node:test";
import { createVoiceInputController } from "../public/assistant-dashboard.js";

function deferred() {
  let resolve;
  const promise = new Promise((resolvePromise) => { resolve = resolvePromise; });
  return { promise, resolve };
}

class VisibilityTarget {
  visibilityState = "visible";
  #listeners = new Set();

  addEventListener(type, listener) {
    if (type === "visibilitychange") this.#listeners.add(listener);
  }

  setVisibility(visibilityState) {
    this.visibilityState = visibilityState;
    for (const listener of this.#listeners) listener();
  }
}

class SyntheticRecognition {
  static instances = [];
  static available = async () => "available";
  static install = async () => true;
  processLocally = false;
  aborted = false;
  started = false;
  #listeners = new Map();

  constructor() {
    SyntheticRecognition.instances.push(this);
  }

  addEventListener(type, listener) {
    this.#listeners.set(type, listener);
  }

  abort() {
    this.aborted = true;
  }

  start() {
    this.started = true;
  }

  emit(type, event = {}) {
    this.#listeners.get(type)?.(event);
  }
}

function createHarness(Recognition) {
  const visibility = new VisibilityTarget();
  const language = { value: "en-US", disabled: false };
  const input = {
    value: "",
    events: 0,
    focused: false,
    dispatchEvent() { this.events += 1; },
    focus() { this.focused = true; }
  };
  const controls = {
    button: { disabled: false },
    status: { textContent: "" },
    input,
    label: "question",
    kind: "question"
  };
  const controller = createVoiceInputController({
    language,
    getRecognition: () => Recognition,
    isPageVisible: () => visibility.visibilityState !== "hidden",
    visibilityTarget: visibility
  });
  return { controller, controls, input, language, visibility };
}

test("hiding during recognition aborts it, preserves text, and does not resume on return", async () => {
  SyntheticRecognition.instances = [];
  SyntheticRecognition.available = async () => "available";
  const { controller, controls, input, visibility } = createHarness(SyntheticRecognition);
  input.value = "typed draft";

  assert.equal(await controller.start(controls), true);
  const recognition = SyntheticRecognition.instances[0];
  assert.ok(recognition?.started);

  visibility.setVisibility("hidden");
  assert.equal(recognition?.aborted, true);
  assert.equal(controller.inProgress(), false);
  assert.equal(input.value, "typed draft");
  recognition?.emit("result", { results: [{ isFinal: true, 0: { transcript: "late speech" } }] });
  recognition?.emit("end");
  assert.equal(input.value, "typed draft");
  assert.equal(controller.inProgress(), false);
  assert.equal(SyntheticRecognition.instances.length, 1);

  visibility.setVisibility("visible");
  input.value = "manual text after return";
  assert.equal(SyntheticRecognition.instances.length, 1);
  assert.equal(input.value, "manual text after return");
  assert.match(controls.status.textContent, /page was hidden/);
});

test("hiding during asynchronous availability checking cancels pending microphone startup", async () => {
  SyntheticRecognition.instances = [];
  const firstAvailability = deferred();
  let availabilityChecks = 0;
  SyntheticRecognition.available = () => {
    availabilityChecks += 1;
    return availabilityChecks === 1 ? firstAvailability.promise : Promise.resolve("available");
  };
  let installationCalls = 0;
  SyntheticRecognition.install = async () => {
    installationCalls += 1;
    return true;
  };
  const { controller, controls, input, visibility } = createHarness(SyntheticRecognition);
  input.value = "keep my typed words";

  const cancelledStart = controller.start(controls);
  visibility.setVisibility("hidden");
  assert.equal(controller.inProgress(), false);
  assert.equal(SyntheticRecognition.instances.length, 0);
  visibility.setVisibility("visible");

  const resumedByOwner = await controller.start(controls);
  assert.equal(resumedByOwner, true);
  assert.equal(SyntheticRecognition.instances.length, 1);
  firstAvailability.resolve("available");

  assert.equal(await cancelledStart, false);
  assert.equal(SyntheticRecognition.instances.length, 1);
  assert.equal(installationCalls, 0);
  assert.equal(controller.inProgress(), true);
  assert.equal(input.value, "keep my typed words");
  assert.match(controls.status.textContent, /^Listening/);
  visibility.setVisibility("hidden");
});

test("hiding during language-pack installation prevents recognition after it resolves", async () => {
  SyntheticRecognition.instances = [];
  SyntheticRecognition.available = async () => "downloadable";
  const installationStarted = deferred();
  const installation = deferred();
  SyntheticRecognition.install = () => {
    installationStarted.resolve();
    return installation.promise;
  };
  const { controller, controls, input, visibility } = createHarness(SyntheticRecognition);
  input.value = "text survives installation";

  const start = controller.start(controls);
  await installationStarted.promise;
  visibility.setVisibility("hidden");
  visibility.setVisibility("visible");
  installation.resolve(true);

  assert.equal(await start, false);
  assert.equal(SyntheticRecognition.instances.length, 0);
  assert.equal(controller.inProgress(), false);
  assert.equal(input.value, "text survives installation");
});

test("ordinary typed text still combines with a live transcript for owner review", async () => {
  SyntheticRecognition.instances = [];
  SyntheticRecognition.available = async () => "available";
  const { controller, controls, input, visibility } = createHarness(SyntheticRecognition);
  input.value = "typed first";

  assert.equal(await controller.start(controls), true);
  SyntheticRecognition.instances[0]?.emit("result", {
    results: [{ isFinal: true, 0: { transcript: "then dictated" } }]
  });

  assert.equal(input.value, "typed first then dictated");
  assert.equal(input.events, 1);
  assert.equal(input.focused, true);
  assert.match(controls.status.textContent, /Review and edit/);

  visibility.setVisibility("hidden");
  assert.equal(input.value, "typed first then dictated");
});

test("client fields and private notes use their own text limits", async () => {
  SyntheticRecognition.instances = [];
  SyntheticRecognition.available = async () => "available";
  const client = createHarness(SyntheticRecognition);
  client.controls.kind = "field";
  client.controls.label = "client name";
  client.input.maxLength = 120;
  client.input.value = "a".repeat(110);

  assert.equal(await client.controller.start(client.controls), true);
  SyntheticRecognition.instances[0]?.emit("result", {
    results: [{ isFinal: true, 0: { transcript: "b".repeat(11) } }]
  });
  assert.equal(client.input.value, "a".repeat(110));
  assert.match(client.controls.status.textContent, /too long/);
  client.visibility.setVisibility("hidden");

  SyntheticRecognition.instances = [];
  const note = createHarness(SyntheticRecognition);
  note.controls.kind = "field";
  note.controls.label = "private note";
  note.input.maxLength = 3_000;
  note.input.value = "typed detail ".repeat(45);

  assert.equal(await note.controller.start(note.controls), true);
  SyntheticRecognition.instances[0]?.emit("result", {
    results: [{ isFinal: true, 0: { transcript: "dictated detail" } }]
  });
  assert.equal(note.input.value, `${"typed detail ".repeat(45)}dictated detail`);
  assert.match(note.controls.status.textContent, /Review and edit it before saving/);
  note.visibility.setVisibility("hidden");
});

test("refreshing a client card stops its note dictation and rejects late callbacks", async () => {
  SyntheticRecognition.instances = [];
  SyntheticRecognition.available = async () => "available";
  const note = createHarness(SyntheticRecognition);
  note.controls.kind = "field";
  note.controls.label = "private note";
  note.input.value = "typed note draft";
  const card = { contains: (input) => input === note.input };

  assert.equal(await note.controller.start(note.controls), true);
  const recognition = SyntheticRecognition.instances[0];
  assert.equal(note.controller.controlsWithin(card), note.controls);
  const preservedText = note.controller.controlsWithin(card)?.input.value;
  assert.equal(note.controller.stopIfTargetWithin({ contains: () => false }, "unrelated"), false);
  assert.equal(note.controller.inProgress(), true);

  assert.equal(note.controller.stopIfTargetWithin(card, "Dictation stopped during refresh; text restored for review."), true);
  assert.equal(recognition?.aborted, true);
  assert.equal(note.controller.inProgress(), false);
  assert.equal(note.controller.controlsWithin(card), null);
  recognition?.emit("result", { results: [{ isFinal: true, 0: { transcript: "late speech" } }] });
  recognition?.emit("end");
  assert.equal(note.input.value, "typed note draft");

  const recreatedInput = { value: preservedText, events: 0, dispatchEvent() { this.events += 1; } };
  recreatedInput.dispatchEvent(new Event("input", { bubbles: true }));
  assert.equal(recreatedInput.value, "typed note draft");
  assert.equal(recreatedInput.events, 1);
  assert.equal(SyntheticRecognition.instances.length, 1);
  assert.match(note.controls.status.textContent, /stopped during refresh/);
});

test("session loss can stop any active dictation and reject its late result", async () => {
  SyntheticRecognition.instances = [];
  SyntheticRecognition.available = async () => "available";
  const { controller, controls, input } = createHarness(SyntheticRecognition);
  input.value = "private draft";

  assert.equal(await controller.start(controls), true);
  const recognition = SyntheticRecognition.instances[0];
  controller.stop("Session expired. Visible text stays unchanged.");
  recognition?.emit("result", { results: [{ isFinal: true, 0: { transcript: "late result" } }] });
  recognition?.emit("end");

  assert.equal(recognition?.aborted, true);
  assert.equal(input.value, "private draft");
  assert.equal(controller.inProgress(), false);
  assert.match(controls.status.textContent, /Session expired/);
});
