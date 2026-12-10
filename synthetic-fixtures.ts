import { createHmac } from "node:crypto";

export const SYNTHETIC_BOT_TOKEN = "123456:synthetic-only-not-a-credential";
export const SYNTHETIC_WEBHOOK_SECRET = "synthetic-webhook-secret-only";
export const SYNTHETIC_OWNER_ID = "700000001";
export const SYNTHETIC_TENANT_ID = "tenant_demo_001";
export const SYNTHETIC_CONNECTION_ID = "business_connection_demo_001";

export const syntheticConnectionUpdate = {
  update_id: 100_001,
  business_connection: {
    id: SYNTHETIC_CONNECTION_ID,
    user: { id: Number(SYNTHETIC_OWNER_ID), is_bot: false, first_name: "Synthetic Owner" },
    user_chat_id: Number(SYNTHETIC_OWNER_ID),
    date: 1_700_000_000,
    rights: { can_reply: true },
    is_enabled: true
  }
};

export const syntheticBusinessMessageUpdate = {
  update_id: 100_002,
  business_message: {
    message_id: 23,
    date: 1_700_000_001,
    business_connection_id: SYNTHETIC_CONNECTION_ID,
    chat: { id: 900_000_001, type: "private" },
    from: { id: 900_000_002, is_bot: false, first_name: "Synthetic Client" },
    text: "SYNTHETIC FIXTURE ONLY: booking inquiry"
  }
};

export function buildSignedInitData(botToken: string, authDate: number, userId = 700_000_001): string {
  const fields = new Map<string, string>([
    ["auth_date", String(authDate)],
    ["user", JSON.stringify({ id: userId, first_name: "Synthetic Owner" })]
  ]);
  const dataCheckString = [...fields.entries()]
    .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
  const secretKey = createHmac("sha256", "WebAppData").update(botToken).digest();
  const hash = createHmac("sha256", secretKey).update(dataCheckString).digest("hex");
  fields.set("hash", hash);
  return [...fields.entries()].map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join("&");
}
