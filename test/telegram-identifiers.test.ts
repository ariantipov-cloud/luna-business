import assert from "node:assert/strict";
import test from "node:test";
import { parseTelegramBusinessChatEvent } from "../src/business-chat.ts";
import {
  isValidTelegramBusinessConnectionId,
  TELEGRAM_BUSINESS_CONNECTION_ID_MAX_LENGTH
} from "../src/telegram-identifiers.ts";

test("Telegram Business connection IDs are bounded opaque strings", () => {
  assert.equal(isValidTelegramBusinessConnectionId("synthetic:business/connection+001=雪"), true);
  assert.equal(isValidTelegramBusinessConnectionId("a".repeat(TELEGRAM_BUSINESS_CONNECTION_ID_MAX_LENGTH)), true);
  assert.equal(isValidTelegramBusinessConnectionId(""), false);
  assert.equal(isValidTelegramBusinessConnectionId("a".repeat(TELEGRAM_BUSINESS_CONNECTION_ID_MAX_LENGTH + 1)), false);
  assert.equal(isValidTelegramBusinessConnectionId("synthetic\nconnection"), false);
  assert.equal(isValidTelegramBusinessConnectionId(`synthetic${String.fromCharCode(0x85)}connection`), false);
  assert.equal(isValidTelegramBusinessConnectionId(123), false);

  const opaqueConnectionEvent = parseTelegramBusinessChatEvent({
    deleted_business_messages: {
      business_connection_id: "synthetic:business/connection+001=雪",
      chat: { id: 900_000_001, type: "private" },
      message_ids: [1]
    }
  });
  assert.equal(opaqueConnectionEvent?.connectionId, "synthetic:business/connection+001=雪");
  assert.equal(parseTelegramBusinessChatEvent({
    deleted_business_messages: {
      business_connection_id: "synthetic\nconnection",
      chat: { id: 900_000_001, type: "private" },
      message_ids: [1]
    }
  }), undefined);
});
