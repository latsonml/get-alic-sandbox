'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import { formatDay } from '@/lib/format';
import { formatCents, cn } from '@/lib/utils';
import { TableFilterBar } from '@/components/table-filter-bar';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

export interface TxnRow {
  id: string;
  txn_date: string;
  name: string;
  merchant_name: string | null;
  heron_category: string | null;
  amount_cents: number;
  bank_account_id: string;
  pending: boolean;
}

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'in', label: 'Money in' },
  { id: 'out', label: 'Money out' },
];

/**
 * Live transactions table: initial rows from the server, then Supabase
 * Realtime pushes inserts/updates straight into the TanStack Query cache —
 * new rows slide in and a "N new transactions" toast fires. No refresh.
 */
export function TransactionsLive({
  orgId,
  initial,
  accountNames,
}: {
  orgId: string;
  initial: TxnRow[];
  accountNames: Record<string, string>;
}) {
  const queryClient = useQueryClient();
  const reduced = useReducedMotion();
  const pendingCount = useRef(0);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');

  const { data: rows } = useQuery<TxnRow[]>({
    queryKey: ['transactions', orgId],
    initialData: initial,
    queryFn: async () => {
      const supabase = createClient();
      const { data } = await supabase
        .from('bank_transactions')
        .select('id, txn_date, name, merchant_name, heron_category, amount_cents, bank_account_id, pending')
        .eq('organization_id', orgId)
        .eq('removed', false)
        .order('txn_date', { ascending: false })
        .limit(50);
      return (data ?? []) as TxnRow[];
    },
    staleTime: 10_000,
  });

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel(`txns-${orgId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'bank_transactions', filter: `organization_id=eq.${orgId}` },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            pendingCount.current += 1;
            if (toastTimer.current) clearTimeout(toastTimer.current);
            toastTimer.current = setTimeout(() => {
              const n = pendingCount.current;
              pendingCount.current = 0;
              toast.info(`${n} new transaction${n === 1 ? '' : 's'}`);
            }, 800);
          }
          queryClient.invalidateQueries({ queryKey: ['transactions', orgId] });
          queryClient.invalidateQueries({ queryKey: ['entitlements'] });
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [orgId, queryClient]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (rows ?? []).filter((t) => {
      if (filter === 'in' && t.amount_cents <= 0) return false;
      if (filter === 'out' && t.amount_cents >= 0) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        (t.merchant_name ?? '').toLowerCase().includes(q) ||
        (t.heron_category ?? '').replace(/_/g, ' ').toLowerCase().includes(q) ||
        (accountNames[t.bank_account_id] ?? '').toLowerCase().includes(q)
      );
    });
  }, [rows, search, filter, accountNames]);

  return (
    <div>
    <TableFilterBar
      search={search}
      onSearchChange={setSearch}
      searchPlaceholder="Search description, category, or account"
      filters={FILTERS}
      activeFilter={filter}
      onFilterChange={setFilter}
    />
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Date</TableHead>
          <TableHead>Description</TableHead>
          <TableHead className="hidden sm:table-cell">Account</TableHead>
          <TableHead className="hidden sm:table-cell">Category</TableHead>
          <TableHead className="text-right">Amount</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {filtered.length === 0 && (
          <TableRow>
            <TableCell colSpan={5} className="py-8 text-center text-sm text-ink-muted">
              No transactions match{search.trim() ? ` “${search.trim()}”` : ' this filter'}
            </TableCell>
          </TableRow>
        )}
        <AnimatePresence initial={false}>
          {filtered.map((t) => (
            <motion.tr
              key={t.id}
              layout={!reduced}
              initial={reduced ? false : { opacity: 0, x: -12 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.25, ease: 'easeOut' }}
              className="border-b border-stroke transition-colors last:border-0 hover:bg-offwhite/60"
            >
              <TableCell className="whitespace-nowrap text-ink-muted">
                {formatDay(t.txn_date)}
              </TableCell>
              <TableCell className="max-w-56 truncate font-medium">
                {t.merchant_name ?? t.name}
                {t.pending && <span className="ml-1.5 text-xs text-ink-muted">pending</span>}
              </TableCell>
              <TableCell className="hidden text-ink-muted sm:table-cell">
                {accountNames[t.bank_account_id] ?? '—'}
              </TableCell>
              <TableCell className="hidden sm:table-cell">
                {t.heron_category && (
                  <span className="rounded-full bg-offwhite px-2 py-0.5 text-xs text-ink-muted">
                    {t.heron_category.replace(/_/g, ' ')}
                  </span>
                )}
              </TableCell>
              <TableCell
                className={cn(
                  'money whitespace-nowrap text-right font-medium',
                  t.amount_cents > 0 ? 'text-ink' : 'text-ink-muted',
                )}
              >
                {t.amount_cents > 0 ? '+' : ''}
                {formatCents(t.amount_cents)}
              </TableCell>
            </motion.tr>
          ))}
        </AnimatePresence>
      </TableBody>
    </Table>
    </div>
  );
}
