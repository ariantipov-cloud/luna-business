interface TelegramWebhookRefreshStatus {
  registered?: boolean;
  businessUpdatesEnabled?: boolean;
  conflict?: boolean;
}

interface BusinessChatAiRefreshStatus {
  businessConnectionMapped?: boolean;
}

interface TelegramRefreshResultInput {
  webhookChecked: boolean;
  businessAccountChecked: boolean;
  suggestionsRefreshed: boolean;
  webhookStatus: TelegramWebhookRefreshStatus | null;
  businessChatAiStatus: BusinessChatAiRefreshStatus | null;
}

export function formatTelegramRefreshResult(input: TelegramRefreshResultInput): string;
