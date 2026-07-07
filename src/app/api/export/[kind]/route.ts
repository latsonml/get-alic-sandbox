import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireOrg } from '@/lib/server/require-org';
import { centsToDollarString, toCsv } from '@/lib/csv';

/**
 * GET /api/export/{transactions|invoices|forecast|reconciliations}
 * CSV exports for users and their accountants. RLS-scoped queries.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ kind: string }> },
) {
  const { kind } = await params;
  const { ctx, error } = await requireOrg();
  if (error) return error;

  const supabase = await createClient();
  let csv: string;
  let filename: string;

  switch (kind) {
    case 'transactions': {
      const { data } = await supabase
        .from('bank_transactions')
        .select('txn_date, name, merchant_name, heron_category, amount_cents, currency, pending, is_demo')
        .eq('organization_id', ctx.orgId)
        .eq('removed', false)
        .order('txn_date', { ascending: false })
        .limit(10000);
      csv = toCsv(
        (data ?? []).map((t) => ({ ...t, amount: centsToDollarString(t.amount_cents) })),
        [
          { key: 'txn_date', header: 'Date' },
          { key: 'name', header: 'Description' },
          { key: 'merchant_name', header: 'Merchant' },
          { key: 'heron_category', header: 'Category' },
          { key: 'amount', header: 'Amount' },
          { key: 'currency', header: 'Currency' },
          { key: 'pending', header: 'Pending' },
          { key: 'is_demo', header: 'Demo' },
        ],
      );
      filename = 'alic-transactions.csv';
      break;
    }
    case 'invoices': {
      const { data } = await supabase
        .from('invoices')
        .select('doc_number, customer_name, issue_date, due_date, amount_cents, balance_cents, status, is_demo')
        .eq('organization_id', ctx.orgId)
        .order('due_date', { ascending: false })
        .limit(10000);
      csv = toCsv(
        (data ?? []).map((i) => ({
          ...i,
          amount: centsToDollarString(i.amount_cents),
          balance: centsToDollarString(i.balance_cents),
        })),
        [
          { key: 'doc_number', header: 'Invoice' },
          { key: 'customer_name', header: 'Customer' },
          { key: 'issue_date', header: 'Issued' },
          { key: 'due_date', header: 'Due' },
          { key: 'amount', header: 'Amount' },
          { key: 'balance', header: 'Balance' },
          { key: 'status', header: 'Status' },
          { key: 'is_demo', header: 'Demo' },
        ],
      );
      filename = 'alic-invoices.csv';
      break;
    }
    case 'forecast': {
      const { data } = await supabase
        .from('forecasts')
        .select('forecast_lines(line_date, amount_cents, projected_balance_cents)')
        .eq('organization_id', ctx.orgId)
        .eq('is_current', true)
        .order('generated_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      const lines = (data?.forecast_lines ?? []).sort((a, b) => a.line_date.localeCompare(b.line_date));
      csv = toCsv(
        lines.map((l) => ({
          date: l.line_date,
          net: centsToDollarString(l.amount_cents),
          projected_balance: centsToDollarString(l.projected_balance_cents),
        })),
        [
          { key: 'date', header: 'Date' },
          { key: 'net', header: 'Net change' },
          { key: 'projected_balance', header: 'Projected balance' },
        ],
      );
      filename = 'alic-forecast.csv';
      break;
    }
    case 'reconciliations': {
      const { data } = await supabase
        .from('reconciliations')
        .select('period_start, period_end, revenue_cents, calculated_owed_cents, actual_paid_cents, variance_cents, status, refunded_amount_cents, position:mca_positions(funder_name)')
        .eq('organization_id', ctx.orgId)
        .order('period_start', { ascending: false });
      csv = toCsv(
        (data ?? []).map((r) => ({
          funder: (r.position as { funder_name?: string } | null)?.funder_name ?? '',
          period_start: r.period_start,
          period_end: r.period_end,
          revenue: centsToDollarString(r.revenue_cents),
          calculated_owed: centsToDollarString(r.calculated_owed_cents),
          actual_paid: centsToDollarString(r.actual_paid_cents),
          variance: centsToDollarString(r.variance_cents),
          status: r.status,
          refunded: centsToDollarString(r.refunded_amount_cents),
        })),
        [
          { key: 'funder', header: 'Funder' },
          { key: 'period_start', header: 'Period start' },
          { key: 'period_end', header: 'Period end' },
          { key: 'revenue', header: 'Revenue (Heron)' },
          { key: 'calculated_owed', header: 'Calculated owed' },
          { key: 'actual_paid', header: 'Actually debited' },
          { key: 'variance', header: 'Variance' },
          { key: 'status', header: 'Status' },
          { key: 'refunded', header: 'Refunded' },
        ],
      );
      filename = 'alic-reconciliations.csv';
      break;
    }
    default:
      return NextResponse.json({ error: 'unknown_export' }, { status: 404 });
  }

  return new NextResponse(csv, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${filename}"`,
    },
  });
}
