import { timingSafeEqual } from "node:crypto";

export function isValidWebhookSecret(
  received: string | string[] | undefined,
  expected: string
): boolean {
  if (expected.length === 0 || typeof received !== "string") {
    return false;
  }

  const receivedBytes = Buffer.from(received, "utf8");
  const expectedBytes = Buffer.from(expected, "utf8");
  return receivedBytes.length === expectedBytes.length && timingSafeEqual(receivedBytes, expectedBytes);
}
