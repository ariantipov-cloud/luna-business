import assert from "node:assert/strict";
import test from "node:test";
import { findSecretCategories } from "../scripts/check-secrets.ts";

test("secret scanner identifies provider, Telegram, and assigned credentials without echoing values", () => {
  const fakeOpenAiKey = ["sk", "A".repeat(32)].join("-");
  const fakeXaiKey = ["xai", "B".repeat(32)].join("-");
  const fakeTelegramToken = ["123456789", ":", "C".repeat(36)].join("");
  const assignedSecret = [["OPENAI_API_KEY", " = "].join(""), "D".repeat(32)].join("");
  const assignedCodeSecret = ["const ACCESS_TOKEN = \"", "E".repeat(32), "\";"].join("");

  assert.deepEqual(findSecretCategories([
    fakeOpenAiKey, fakeXaiKey, fakeTelegramToken, assignedSecret, assignedCodeSecret
  ].join("\n")), [
    "OpenAI-style API key",
    "xAI API key",
    "Telegram bot token",
    "credential-like value assigned to a secret variable"
  ]);
});

test("secret scanner ignores documented placeholders and ordinary examples", () => {
  assert.deepEqual(findSecretCategories([
    'TELEGRAM_BOT_TOKEN="replace-with-a-private-bot-token"',
    'OPENAI_API_KEY="synthetic-openai-key"',
    "This example describes where a key goes without including its value."
  ].join("\n")), []);
});

test("secret scanner ignores synthetic provider-key shapes but still finds a later real-looking key", () => {
  const syntheticOpenAi = ["sk", "synthetic", "example", "openai-key"].join("-");
  const syntheticXai = ["xai", "placeholder", "example", "xai-provider-key-0001"].join("-");
  const realLookingOpenAi = ["sk", "R".repeat(32)].join("-");
  const placeholderAssignment = ["OPENAI_API_KEY=\"", syntheticOpenAi, "\""].join("");

  assert.deepEqual(findSecretCategories([syntheticOpenAi, syntheticXai, placeholderAssignment].join("\n")), []);
  assert.deepEqual(findSecretCategories([syntheticOpenAi, syntheticXai, realLookingOpenAi].join("\n")), [
    "OpenAI-style API key"
  ]);
});
