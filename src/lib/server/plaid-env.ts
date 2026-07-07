import type { SyncEnv } from '../../../supabase/functions/_shared/plaid-sync.ts';

/** Server-side env bundle for the shared Plaid/Heron sync module. */
export function getSyncEnv(): SyncEnv {
  const required = {
    plaidClientId: process.env.PLAID_CLIENT_ID,
    plaidSecret: process.env.PLAID_SECRET,
    credentialsKey: process.env.CREDENTIALS_ENCRYPTION_KEY,
  };
  for (const [k, v] of Object.entries(required)) {
    if (!v) throw new Error(`${k} is not configured`);
  }
  return {
    plaidClientId: required.plaidClientId!,
    plaidSecret: required.plaidSecret!,
    plaidEnv: process.env.PLAID_ENV ?? 'sandbox',
    heronApiKey: process.env.HERON_API_KEY || undefined,
    credentialsKey: required.credentialsKey!,
  };
}
