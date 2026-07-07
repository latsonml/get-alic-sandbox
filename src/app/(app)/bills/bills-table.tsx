'use client';

import { useMemo, useState } from 'react';
import { formatDay } from '@/lib/format';
import { formatCents } from '@/lib/utils';
import { TableFilterBar } from '@/components/table-filter-bar';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { BillActions } from './bill-actions';

export interface BillRow {
  id: string;
  doc_number: string | null;
  vendor_name: string;
  vendor_email: string | null;
  due_date: string | null;
  planned_payment_date: string | null;
  amount_cents: number;
  balance_cents: number;
  status: string;
}

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'open', label: 'Open' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'paid', label: 'Paid' },
];

export function BillsTable({
  bills,
  actionsDisabled,
}: {
  bills: BillRow[];
  actionsDisabled: boolean;
}) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const today = new Date().toISOString().slice(0, 10);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bills.filter((b) => {
      const isOpen = b.status === 'open' || b.status === 'partially_paid';
      const isOverdue = isOpen && Boolean(b.due_date && b.due_date < today);
      if (filter === 'open' && !isOpen) return false;
      if (filter === 'overdue' && !isOverdue) return false;
      if (filter === 'paid' && b.status !== 'paid') return false;
      if (!q) return true;
      return (
        b.vendor_name.toLowerCase().includes(q) || (b.doc_number ?? '').toLowerCase().includes(q)
      );
    });
  }, [bills, search, filter, today]);

  return (
    <div>
      <TableFilterBar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search vendor or bill #"
        filters={FILTERS}
        activeFilter={filter}
        onFilterChange={setFilter}
      />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Bill</TableHead>
            <TableHead>Vendor</TableHead>
            <TableHead className="hidden sm:table-cell">Due</TableHead>
            <TableHead className="hidden sm:table-cell">Scheduled</TableHead>
            <TableHead className="text-right">Balance</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {filtered.length === 0 && (
            <TableRow>
              <TableCell colSpan={5} className="py-8 text-center text-sm text-ink-muted">
                No bills match{search.trim() ? ` “${search.trim()}”` : ' this filter'}
              </TableCell>
            </TableRow>
          )}
          {filtered.map((b) => (
            <TableRow key={b.id}>
              <TableCell className="money font-medium">{b.doc_number}</TableCell>
              <TableCell className="max-w-48 truncate">{b.vendor_name}</TableCell>
              <TableCell className="hidden whitespace-nowrap sm:table-cell">
                {b.due_date ? formatDay(b.due_date) : '—'}
              </TableCell>
              <TableCell className="hidden whitespace-nowrap sm:table-cell">
                {b.status === 'open' || b.status === 'partially_paid' ? (
                  <BillActions
                    billId={b.id}
                    plannedDate={b.planned_payment_date}
                    hasVendorEmail={Boolean(b.vendor_email)}
                    disabled={actionsDisabled}
                  />
                ) : (
                  <span className="text-xs text-ink-muted">—</span>
                )}
              </TableCell>
              <TableCell className="money whitespace-nowrap text-right font-medium">
                {formatCents(b.balance_cents)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
