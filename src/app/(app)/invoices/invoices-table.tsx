'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { daysFromToday, formatDay } from '@/lib/format';
import { formatCents, cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { TableFilterBar } from '@/components/table-filter-bar';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ChaseActions } from './chase-actions';

export interface InvoiceRow {
  id: string;
  doc_number: string | null;
  customer_ref: string | null;
  customer_name: string;
  due_date: string | null;
  amount_cents: number;
  balance_cents: number;
  status: string;
}

export interface EnrollmentRow {
  id: string;
  status: string;
  current_step: number;
  next_send_at: string | null;
}

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'open', label: 'Open' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'partial', label: 'Partial' },
  { id: 'paid', label: 'Paid' },
];

function statusBadge(status: string, overdue: boolean) {
  if (status === 'paid') return <Badge variant="brand">Paid</Badge>;
  if (overdue) return <Badge variant="danger">Overdue</Badge>;
  if (status === 'partially_paid') return <Badge variant="warning">Partial</Badge>;
  return <Badge variant="neutral">Open</Badge>;
}

export function InvoicesTable({
  invoices,
  enrollments,
  readOnly,
  arChaseEnabled,
}: {
  invoices: InvoiceRow[];
  enrollments: Record<string, EnrollmentRow>;
  readOnly: boolean;
  arChaseEnabled: boolean;
}) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const today = new Date().toISOString().slice(0, 10);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return invoices.filter((inv) => {
      const isOpen = inv.status === 'open' || inv.status === 'partially_paid';
      const isOverdue = isOpen && Boolean(inv.due_date && inv.due_date < today);
      if (filter === 'open' && !isOpen) return false;
      if (filter === 'overdue' && !isOverdue) return false;
      if (filter === 'partial' && inv.status !== 'partially_paid') return false;
      if (filter === 'paid' && inv.status !== 'paid') return false;
      if (!q) return true;
      return (
        inv.customer_name.toLowerCase().includes(q) ||
        (inv.doc_number ?? '').toLowerCase().includes(q)
      );
    });
  }, [invoices, search, filter, today]);

  return (
    <div>
      <TableFilterBar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search customer or invoice #"
        filters={FILTERS}
        activeFilter={filter}
        onFilterChange={setFilter}
      />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Invoice</TableHead>
            <TableHead>Customer</TableHead>
            <TableHead className="hidden sm:table-cell">Due</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Balance</TableHead>
            <TableHead className="text-right">Chase</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {filtered.length === 0 && (
            <TableRow>
              <TableCell colSpan={6} className="py-8 text-center text-sm text-ink-muted">
                No invoices match{search.trim() ? ` “${search.trim()}”` : ' this filter'}
              </TableCell>
            </TableRow>
          )}
          {filtered.map((inv) => {
            const isOpen = inv.status === 'open' || inv.status === 'partially_paid';
            const isOverdue = isOpen && Boolean(inv.due_date && inv.due_date < today);
            return (
              <TableRow key={inv.id}>
                <TableCell className="money font-medium">#{inv.doc_number}</TableCell>
                <TableCell className="max-w-48 truncate">
                  {inv.customer_ref ? (
                    <Link
                      href={`/invoices/customers/${encodeURIComponent(inv.customer_ref)}`}
                      className="underline-offset-4 hover:underline"
                    >
                      {inv.customer_name}
                    </Link>
                  ) : (
                    inv.customer_name
                  )}
                </TableCell>
                <TableCell className="hidden whitespace-nowrap sm:table-cell">
                  {inv.due_date ? (
                    <span className={cn(isOverdue && 'text-danger')}>
                      {formatDay(inv.due_date)}
                      {isOverdue && ` · ${-daysFromToday(inv.due_date)}d late`}
                    </span>
                  ) : (
                    '—'
                  )}
                </TableCell>
                <TableCell>{statusBadge(inv.status, isOverdue)}</TableCell>
                <TableCell className="money whitespace-nowrap text-right font-medium">
                  {formatCents(inv.balance_cents)}
                </TableCell>
                <TableCell className="whitespace-nowrap text-right">
                  {isOpen ? (
                    <ChaseActions
                      invoiceId={inv.id}
                      enrollment={enrollments[inv.id] ?? null}
                      disabled={readOnly}
                      arChaseEnabled={arChaseEnabled}
                    />
                  ) : (
                    <span className="text-xs text-ink-muted">—</span>
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
