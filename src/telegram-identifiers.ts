/** Telegram documents Business connection IDs as opaque strings. Keep them
 * bounded for storage, while avoiding assumptions about their character set. */
export const TELEGRAM_BUSINESS_CONNECTION_ID_MAX_LENGTH = 256;

export function isValidTelegramBusinessConnectionId(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (value.length > TELEGRAM_BUSINESS_CONNECTION_ID_MAX_LENGTH * 2) return false;
  let length = 0;
  for (const character of value) {
    if (/[\p{Cc}\p{Cs}]/u.test(character)) return false;
    length += 1;
    if (length > TELEGRAM_BUSINESS_CONNECTION_ID_MAX_LENGTH) return false;
  }
  return length > 0;
}
