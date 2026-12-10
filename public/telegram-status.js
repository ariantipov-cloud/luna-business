export function formatTelegramBusinessConnectionDiagnostic(diagnostic) {
  if (!diagnostic?.mappingPersisted) {
    return "No Telegram Business connection ID is saved for this workspace, so getBusinessConnection was not called.";
  }
  if (!diagnostic.storedOwnerMatchesSession) {
    return "The saved connection owner does not match the Telegram account signed in to LUNA; Telegram lookup was skipped.";
  }
  if (!diagnostic.remoteChecked) {
    return "Telegram did not return the saved Business connection details.";
  }
  if (!diagnostic.connectionMatches) {
    return "Telegram returned a different Business connection than the one saved by LUNA.";
  }
  if (!diagnostic.remoteOwnerMatchesSession) {
    return "Telegram reports that the saved Business connection belongs to a different Telegram account.";
  }
  if (diagnostic.storedEnabled !== diagnostic.enabled) {
    return "Telegram and LUNA disagree about whether the saved Business connection is enabled.";
  }
  if (!diagnostic.enabled) {
    return "Telegram confirms the saved Business connection is disabled.";
  }
  const permissions = `Read messages: ${diagnostic.canReadMessages ? "allowed" : "not allowed"}. Reply to messages: ${diagnostic.canReply ? "allowed" : "not allowed"}.`;
  if (!diagnostic.canReadMessages || diagnostic.canReply) {
    const actions = [];
    if (!diagnostic.canReadMessages) {
      actions.push('enable only “Read Messages” for the selected synthetic chat');
    }
    if (diagnostic.canReply) {
      actions.push('turn off “Reply to Messages”');
    }
    return `Telegram confirms the saved connection belongs to this owner and is active. ${permissions} For the synthetic AI-suggestions test, ${actions.join(" and ")} in Telegram Settings → Telegram Business → Chatbots; keep all other permissions off, then refresh status.`;
  }
  return `Telegram confirms the saved connection belongs to this owner and is active. ${permissions}`;
}

export function formatTelegramRefreshResult({
  webhookChecked,
  businessAccountChecked,
  connectionDiagnosticChecked,
  suggestionsRefreshed,
  webhookStatus,
  businessChatAiStatus,
  connectionDiagnostic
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

  if (!connectionDiagnosticChecked) {
    details.push("The saved Business connection and Telegram permissions could not be checked.");
  } else {
    details.push(formatTelegramBusinessConnectionDiagnostic(connectionDiagnostic));
  }

  if (!suggestionsRefreshed) details.push("AI suggestions could not be refreshed.");

  const complete = webhookChecked && businessAccountChecked && connectionDiagnosticChecked && suggestionsRefreshed;
  const outcome = complete ? "Check complete." : "Check finished.";
  return `${outcome} ${details.join(" ")} No settings were changed.`;
}
