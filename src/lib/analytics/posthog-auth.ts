import type { User } from '@supabase/supabase-js';

function getPosthog(): Window['posthog'] {
  if (typeof window === 'undefined') {
    return undefined;
  }

  return window.posthog;
}

/** Link the Supabase user to a PostHog person profile (identified_only mode). */
export function identifyPosthogUser(user: User): void {
  const posthog = getPosthog();
  if (!posthog) {
    return;
  }

  const fullName = user.user_metadata?.full_name;
  const properties: Record<string, unknown> = {};

  if (user.email) {
    properties.email = user.email;
  }

  if (typeof fullName === 'string' && fullName.length > 0) {
    properties.name = fullName;
  }

  posthog.identify(user.id, properties);
}

/** Clear the PostHog identity after sign-out. */
export function resetPosthogUser(): void {
  getPosthog()?.reset();
}

/** Associate the active session with an organization group in PostHog. */
export function identifyPosthogOrganization(
  organizationId: string,
  organizationName: string | null,
): void {
  const posthog = getPosthog();
  if (!posthog) {
    return;
  }

  posthog.group('organization', organizationId, {
    ...(organizationName ? { name: organizationName } : {}),
  });
}
