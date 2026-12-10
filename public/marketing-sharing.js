export async function shareMarketingContent(navigatorObject, { title, text, files = [] } = {}) {
  if (!navigatorObject || typeof navigatorObject.share !== "function" || typeof text !== "string" || !text.trim()) {
    return "unavailable";
  }

  const payload = { title, text };
  let result = "shared_text";
  if (Array.isArray(files) && files.length > 0 && typeof navigatorObject.canShare === "function") {
    try {
      if (navigatorObject.canShare.call(navigatorObject, { files })) {
        payload.files = files;
        result = "shared_file";
      }
    } catch {
      // Some browsers expose canShare but reject particular file types.
      // Keep the text-sharing path available in that case.
    }
  }

  try {
    await navigatorObject.share.call(navigatorObject, payload);
    return result;
  } catch (error) {
    return error && typeof error === "object" && "name" in error && error.name === "AbortError"
      ? "cancelled"
      : "failed";
  }
}
