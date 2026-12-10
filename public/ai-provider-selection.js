const LIVE_PROVIDERS = new Set(["openai", "xai"]);

export function chooseAiProviderAfterStatus(selectedProvider, selectionTouched, readyProviders) {
  if (selectionTouched) {
    if (selectedProvider === "mock" ||
        (LIVE_PROVIDERS.has(selectedProvider) && readyProviders[selectedProvider] === true)) {
      return selectedProvider;
    }
    return "mock";
  }

  return readyProviders.openai === true ? "openai" : "mock";
}

