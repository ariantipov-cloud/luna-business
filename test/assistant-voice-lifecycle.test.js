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
