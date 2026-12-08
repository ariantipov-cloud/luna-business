import assert from "node:assert/strict";
import test from "node:test";
import { validateTelegramInitData } from "../src/telegram/init-data.ts";
import { buildSignedInitData, SYNTHETIC_BOT_TOKEN, SYNTHETIC_OWNER_ID } from "../synthetic-fixtures.ts";

const NOW = 1_800_000_000;

test("validates a fresh, correctly signed Mini App initData payload", () => {
  const raw = buildSignedInitData(SYNTHETIC_BOT_TOKEN, NOW, Number(SYNTHETIC_OWNER_ID));
  assert.deepEqual(validateTelegramInitData(raw, SYNTHETIC_BOT_TOKEN, { nowSeconds: NOW }), {
    valid: true,
    telegramUserId: SYNTHETIC_OWNER_ID,
    authDate: NOW
  });
});

test("rejects a changed field after signature generation", () => {
  const raw = buildSignedInitData(SYNTHETIC_BOT_TOKEN, NOW).replace("auth_date=1800000000", "auth_date=1800000001");
  const result = validateTelegramInitData(raw, SYNTHETIC_BOT_TOKEN, { nowSeconds: NOW });
  assert.equal(result.valid, false);
});

test("rejects missing signatures, missing user data, and duplicate fields", () => {
  const valid = buildSignedInitData(SYNTHETIC_BOT_TOKEN, NOW);
  assert.equal(validateTelegramInitData(valid.replace(/&hash=[^&]+/, ""), SYNTHETIC_BOT_TOKEN, { nowSeconds: NOW }).valid, false);
  assert.equal(validateTelegramInitData("auth_date=1800000000&hash=" + "0".repeat(64), SYNTHETIC_BOT_TOKEN, { nowSeconds: NOW }).valid, false);
  assert.equal(validateTelegramInitData(valid + "&auth_date=1800000000", SYNTHETIC_BOT_TOKEN, { nowSeconds: NOW }).valid, false);
});

test("rejects stale and future-dated signed data", () => {
  const stale = buildSignedInitData(SYNTHETIC_BOT_TOKEN, NOW - 301);
  const future = buildSignedInitData(SYNTHETIC_BOT_TOKEN, NOW + 31);
  assert.equal(validateTelegramInitData(stale, SYNTHETIC_BOT_TOKEN, { nowSeconds: NOW }).valid, false);
  assert.equal(validateTelegramInitData(future, SYNTHETIC_BOT_TOKEN, { nowSeconds: NOW }).valid, false);
});

test("rejects signatures generated for another bot token", () => {
  const raw = buildSignedInitData(SYNTHETIC_BOT_TOKEN, NOW);
  assert.equal(validateTelegramInitData(raw, "another-synthetic-token", { nowSeconds: NOW }).valid, false);
});
