export function formatTelegramRefreshResult({
  webhookChecked,
  businessAccountChecked,
  suggestionsRefreshed,
  webhookStatus,
  businessChatAiStatus
}) {
  const details = [];

  if (!webhookChecked) {
    details.push("The server connection could not be verified.");
  } else if (webhookStatus?.conflict) {
    details.push("A different webhook is configured; LUNA did not change it.");
  } else if (webhookStatus?.registered && webhookStatus?.businessUpdatesEnabled) {
    details.push("Telegram Business updates are connected to LUNA.");
  } else if (webhookStatus?.registered) {
    details.push("LUNA is connected, but Telegram Business updates are not fully enabled.");
  } else {
    details.push("Telegram Business updates are not connected to LUNA.");
  }

  if (!businessAccountChecked) {
    details.push("The Business account link could not be verified.");
  } else if (businessChatAiStatus?.businessConnectionMapped === true) {
    details.push("The Business account is linked to this workspace.");
  } else {
    details.push("The Business account is not linked to this workspace yet.");
  }

  if (!suggestionsRefreshed) details.push("AI suggestions could not be refreshed.");

  const complete = webhookChecked && businessAccountChecked && suggestionsRefreshed;
  const outcome = complete ? "Check complete." : "Check finished.";
  return `${outcome} ${details.join(" ")} No settings were changed.`;
}
