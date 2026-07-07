/** Minimal, correct CSV encoding (quotes, commas, newlines, BOM for Excel). */
export function toCsv(
  rows: Record<string, unknown>[],
  columns: { key: string; header: string }[],
): string {
  const escape = (v: unknown): string => {
    if (v == null) return '';
    const s = String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [
    columns.map((c) => escape(c.header)).join(','),
    ...rows.map((r) => columns.map((c) => escape(r[c.key])).join(',')),
  ];
  return `﻿${lines.join('\r\n')}`;
}

export function centsToDollarString(cents: number | null | undefined): string {
  return cents == null ? '' : (cents / 100).toFixed(2);
}
