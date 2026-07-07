interface PostHogClient {
  identify: (distinctId: string, properties?: Record<string, unknown>) => void;
  reset: () => void;
  group: (groupType: string, groupKey: string, properties?: Record<string, unknown>) => void;
}

declare global {
  interface Window {
    posthog?: PostHogClient;
  }
}

export {};
