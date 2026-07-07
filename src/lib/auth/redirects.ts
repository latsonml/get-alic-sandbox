/** Build the PKCE callback URL Supabase redirects to after email links. */
export function authCallbackUrl(nextPath: string, origin?: string): string {
  const base = origin ?? (typeof window !== 'undefined' ? window.location.origin : process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000');
  return `${base}/auth/callback?next=${encodeURIComponent(nextPath)}`;
}
