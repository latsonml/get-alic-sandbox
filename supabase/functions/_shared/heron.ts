/**
 * Fetch-based Heron Data client (Node + Deno). Heron is the enrichment and
 * revenue authority: its category/merchant answers overwrite the provisional
 * rule-based ones, and reconciliation revenue is always Heron-derived.
 *
 * Enrichment is asynchronous on Heron's side: we push transactions, then pull
 * enriched results (immediately with a short delay, and again when the Heron
 * webhook signals processing is complete).
 */

export interface HeronConfig {
  apiKey: string;
}

export interface HeronEnrichedTransaction {
  reference_id: string | null;
  description_clean?: string | null;
  merchant?: { name?: string | null } | null;
  categories?: { label?: string | null; confidence?: number | null }[] | null;
  is_recurring?: boolean | null;
  recurrence_group_id?: string | null;
}

export function createHeronClient(config: HeronConfig) {
  const base = 'https://app.herondata.io/api';

  async function request<T>(
    method: 'GET' | 'POST' | 'PUT',
    path: string,
    body?: unknown,
  ): Promise<{ ok: boolean; status: number; data: T | null }> {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        Authorization: `Basic ${btoa(`:${config.apiKey}`)}`,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    let data: T | null = null;
    try {
      data = (await res.json()) as T;
    } catch {
      data = null;
    }
    return { ok: res.ok, status: res.status, data };
  }

  return {
    /**
     * Idempotent — Heron end users are keyed by our org id. A 409 means the
     * end user already exists (Heron also auto-creates on transaction push),
     * which is success for our purposes.
     */
    ensureEndUser: async (orgId: string, name: string) => {
      const res = await request('POST', '/end_users', {
        end_user: { end_user_id: orgId, name },
      });
      return { ...res, ok: res.ok || res.status === 409 };
    },

    /**
     * Push a batch for enrichment. Amounts in dollars, Heron convention:
     * negative = outflow. account_id and currency are required fields.
     */
    pushTransactions: (
      orgId: string,
      txns: {
        reference_id: string;
        account_id: string;
        amount: number;
        currency: string;
        description: string;
        date: string;
      }[],
    ) =>
      request('POST', '/transactions', {
        transactions: txns.map((t) => ({ ...t, end_user_id: orgId })),
      }),

    /** Pull enriched results back by end user. */
    getEnrichedTransactions: (orgId: string, limit = 500) =>
      request<{ transactions: HeronEnrichedTransaction[] }>(
        'GET',
        `/transactions?end_user_id=${encodeURIComponent(orgId)}&limit=${limit}`,
      ),
  };
}

export type HeronClient = ReturnType<typeof createHeronClient>;
