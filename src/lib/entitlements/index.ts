/**
 * Re-export of the canonical entitlements module so app code imports from
 * '@/lib/entitlements'. The implementation lives in
 * supabase/functions/_shared/entitlements.ts — one file shared verbatim with
 * Edge Functions. Do not add plan logic here.
 */
export * from '../../../supabase/functions/_shared/entitlements.ts';
