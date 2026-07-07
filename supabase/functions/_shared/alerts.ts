/**
 * Alert IO: evaluate the current forecast against org thresholds, fire
 * alerts (dedup-aware), resolve cleared ones, deliver notifications + email,
 * and surface financing offers when there's lead time to act.
 */

import {
  evaluateAlertConditions,
  financingOffersForShortfall,
  type AlertFinding,
} from './alerts-engine.ts';
import { daysBetween } from './forecast-engine.ts';
import { createResendProvider, senderFor } from './email.ts';
import { toEmailHtml } from './email-templates.ts';

// deno-lint-ignore-file no-explicit-any
type SupabaseAdmin = any;

export interface AlertsEnv {
  resendApiKey?: string;
  fallbackFrom: string;
  appUrl: string;
}

const MIN_LEAD_TIME_FOR_FINANCING_DAYS = 7;

export async function runAlertsForOrg(
  admin: SupabaseAdmin,
  env: AlertsEnv,
  orgId: string,
  today = new Date().toISOString().slice(0, 10),
): Promise<{ fired: number; resolved: number }> {
  const [{ data: settings }, { data: forecast }, { data: openAlerts }] = await Promise.all([
    admin
      .from('alert_settings')
      .select('min_balance_cents, min_runway_days, advance_warning_days, channels, enabled')
      .eq('organization_id', orgId)
      .maybeSingle(),
    admin
      .from('forecasts')
      .select('id, forecast_lines(line_date, projected_balance_cents)')
      .eq('organization_id', orgId)
      .eq('is_current', true)
      .order('generated_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    admin.from('alerts').select('id, alert_type, projected_date').eq('organization_id', orgId).is('resolved_at', null),
  ]);
  if (!settings || !forecast) return { fired: 0, resolved: 0 };

  const days = (forecast.forecast_lines ?? [])
    .slice()
    .sort((a: { line_date: string }, b: { line_date: string }) => a.line_date.localeCompare(b.line_date))
    .map((l: { line_date: string; projected_balance_cents: number | null }) => ({
      date: l.line_date,
      netCents: 0,
      projectedBalanceCents: l.projected_balance_cents ?? 0,
    }));

  const findings = evaluateAlertConditions(
    days,
    {
      minBalanceCents: settings.min_balance_cents,
      minRunwayDays: settings.min_runway_days,
      advanceWarningDays: settings.advance_warning_days,
      enabled: settings.enabled,
    },
    today,
  );

  // resolve open alerts whose condition no longer holds
  let resolved = 0;
  for (const open of openAlerts ?? []) {
    const still = findings.some((f) => f.type === open.alert_type);
    if (!still) {
      await admin
        .from('alerts')
        .update({ resolved_at: new Date().toISOString() })
        .eq('id', open.id);
      resolved++;
    }
  }

  // fire new findings that aren't already open (±3 day tolerance on the date)
  let fired = 0;
  for (const finding of findings) {
    const duplicate = (openAlerts ?? []).some(
      (open: { alert_type: string; projected_date: string | null }) =>
        open.alert_type === finding.type &&
        open.projected_date &&
        Math.abs(daysBetween(open.projected_date, finding.projectedDate)) <= 3,
    );
    if (duplicate) continue;

    const { data: alert } = await admin
      .from('alerts')
      .insert({
        organization_id: orgId,
        alert_type: finding.type,
        message: finding.message,
        projected_date: finding.projectedDate,
        projected_balance_cents: finding.projectedBalanceCents,
        forecast_id: forecast.id,
      })
      .select('id')
      .single();
    fired++;

    const channels = (settings.channels ?? {}) as { email?: boolean; in_app?: boolean };
    if (channels.in_app !== false) {
      await admin.from('notifications').insert({
        organization_id: orgId,
        notif_type: 'alert',
        title: 'Cash flow alert',
        body: finding.message,
        link: '/forecast',
      });
    }
    if (channels.email !== false && env.resendApiKey) {
      await sendAlertEmail(admin, env, orgId, finding);
    }

    // financing module: only when there's lead time to actually arrange it
    if (finding.type === 'balance_threshold' && alert) {
      const leadDays = daysBetween(today, finding.projectedDate);
      if (leadDays >= MIN_LEAD_TIME_FOR_FINANCING_DAYS) {
        await generateFinancingOffers(admin, orgId, alert.id, settings.min_balance_cents, finding, today);
      }
    }
  }

  return { fired, resolved };
}

async function sendAlertEmail(
  admin: SupabaseAdmin,
  env: AlertsEnv,
  orgId: string,
  finding: AlertFinding,
) {
  const { data: org } = await admin.from('organizations').select('name, legal_name').eq('id', orgId).single();
  const { data: ownerMember } = await admin
    .from('organization_members')
    .select('user_id')
    .eq('organization_id', orgId)
    .eq('role', 'owner')
    .limit(1)
    .maybeSingle();
  if (!ownerMember) return;
  const { data: profile } = await admin
    .from('profiles')
    .select('email, full_name')
    .eq('id', ownerMember.user_id)
    .maybeSingle();
  if (!profile?.email) return;

  const body = `${finding.message}

See the full forecast and your options: ${env.appUrl}/forecast

You're getting this because your alert thresholds are set in Alic → Alerts.`;
  const provider = createResendProvider(env.resendApiKey!);
  await provider.send({
    to: profile.email,
    from: senderFor('Alic', env.fallbackFrom),
    replyTo: profile.email,
    subject: `Cash flow alert — ${org?.name ?? ''}`,
    html: toEmailHtml(body, { businessName: 'Alic · app.getalic.com' }),
    text: body,
  });
}

async function generateFinancingOffers(
  admin: SupabaseAdmin,
  orgId: string,
  alertId: string,
  bufferCents: number,
  finding: AlertFinding,
  today: string,
) {
  // one active offer set per org — regenerate only if none undismissed
  const { count } = await admin
    .from('financing_offers')
    .select('*', { count: 'exact', head: true })
    .eq('organization_id', orgId)
    .is('dismissed_at', null);
  if ((count ?? 0) > 0) return;

  const gap = Math.max(0, bufferCents - finding.projectedBalanceCents);
  const { data: overdueInvoices } = await admin
    .from('invoices')
    .select('balance_cents')
    .eq('organization_id', orgId)
    .in('status', ['open', 'partially_paid'])
    .lt('due_date', today);
  const overdueAr = (overdueInvoices ?? []).reduce(
    (s: number, i: { balance_cents: number }) => s + i.balance_cents,
    0,
  );

  const offers = financingOffersForShortfall(gap, overdueAr);
  await admin.from('financing_offers').insert(
    offers.map((o) => ({ ...o, organization_id: orgId, alert_id: alertId })),
  );
}
