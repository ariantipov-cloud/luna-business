import assert from "node:assert/strict";
import test from "node:test";
import { chooseAiProviderAfterStatus } from "../public/ai-provider-selection.js";

test("OpenAI is the default only when its live and cost gates are ready", () => {
  assert.equal(chooseAiProviderAfterStatus("mock", false, { openai: true, xai: true }), "openai");
  assert.equal(chooseAiProviderAfterStatus("mock", false, { openai: false, xai: true }), "mock");
  assert.equal(chooseAiProviderAfterStatus("mock", false, { openai: false, xai: false }), "mock");
});

test("keeps an owner's explicit provider choice while that provider is ready", () => {
  assert.equal(chooseAiProviderAfterStatus("xai", true, { openai: true, xai: true }), "xai");
  assert.equal(chooseAiProviderAfterStatus("openai", true, { openai: true, xai: true }), "openai");
  assert.equal(chooseAiProviderAfterStatus("mock", true, { openai: true, xai: true }), "mock");
});

test("falls back to free preview when an explicitly selected provider is no longer ready", () => {
  assert.equal(chooseAiProviderAfterStatus("openai", true, { openai: false, xai: true }), "mock");
  assert.equal(chooseAiProviderAfterStatus("xai", true, { openai: true, xai: false }), "mock");
  assert.equal(chooseAiProviderAfterStatus("unexpected", true, { openai: true, xai: true }), "mock");
});
