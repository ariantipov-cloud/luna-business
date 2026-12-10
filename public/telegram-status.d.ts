interface TelegramWebhookRefreshStatus {
  registered?: boolean;
  businessUpdatesEnabled?: boolean;
  conflict?: boolean;
}

interface BusinessChatAiRefreshStatus {
  businessConnectionMapped?: boolean;
}

interface TelegramBusinessConnectionDiagnostic {
  mappingPersisted?: boolean;
  storedOwnerMatchesSession?: boolean;
  storedEnabled?: boolean;
  remoteChecked?: boolean;
  connectionMatches?: boolean;
  remoteOwnerMatchesSession?: boolean;
  enabled?: boolean;
  canReadMessages?: boolean;
  canReply?: boolean;
}

interface TelegramRefreshResultInput {
  webhookChecked: boolean;
  businessAccountChecked: boolean;
  connectionDiagnosticChecked: boolean;
  suggestionsRefreshed: boolean;
  webhookStatus: TelegramWebhookRefreshStatus | null;
  businessChatAiStatus: BusinessChatAiRefreshStatus | null;
  connectionDiagnostic: TelegramBusinessConnectionDiagnostic | null;
}

export function formatTelegramBusinessConnectionDiagnostic(
  diagnostic: TelegramBusinessConnectionDiagnostic | null
): string;
export function formatTelegramRefreshResult(input: TelegramRefreshResultInput): string;
