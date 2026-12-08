export interface ParsedBookingLink {
  botUsername: string;
  appShortName?: string;
  bookingId: string;
}

const USERNAME_PATTERN = /^[A-Za-z0-9_]{5,32}$/;
const APP_NAME_PATTERN = /^[A-Za-z0-9_]{1,64}$/;
const BOOKING_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/;

/** Parses Telegram Mini App booking links without treating them as authorization. */
export function parseBookingDeepLink(input: unknown, expectedBotUsername: string): ParsedBookingLink | null {
  if (typeof input !== "string" || input.length === 0 || input.length > 2_048) {
    return null;
  }
  if (!USERNAME_PATTERN.test(expectedBotUsername)) {
    return null;
  }

  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return null;
  }

  if (url.protocol !== "https:" || url.hostname.toLowerCase() !== "t.me" || url.port !== "" ||
      url.username !== "" || url.password !== "" || url.hash !== "") {
    return null;
  }

  const pathParts = url.pathname.split("/").filter(Boolean);
  if (pathParts.length < 1 || pathParts.length > 2 || pathParts[0]?.toLowerCase() !== expectedBotUsername.toLowerCase()) {
    return null;
  }
  const appShortName = pathParts[1];
  if (appShortName !== undefined && !APP_NAME_PATTERN.test(appShortName)) {
    return null;
  }

  const queryEntries = [...url.searchParams.entries()];
  if (queryEntries.some(([key]) => key !== "startapp") || url.searchParams.getAll("startapp").length !== 1) {
    return null;
  }
  const startParam = url.searchParams.get("startapp");
  if (startParam === null || !startParam.startsWith("booking_")) {
    return null;
  }
  const bookingId = startParam.slice("booking_".length);
  if (!BOOKING_ID_PATTERN.test(bookingId)) {
    return null;
  }

  return appShortName === undefined
    ? { botUsername: expectedBotUsername, bookingId }
    : { botUsername: expectedBotUsername, appShortName, bookingId };
}
