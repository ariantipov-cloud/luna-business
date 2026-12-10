export type AiProviderChoice = "mock" | "openai" | "xai";

export type AiProviderReadiness = Partial<Record<"openai" | "xai", boolean>>;

export declare function chooseAiProviderAfterStatus(
  selectedProvider: string,
  selectionTouched: boolean,
  readyProviders: AiProviderReadiness
): AiProviderChoice;
