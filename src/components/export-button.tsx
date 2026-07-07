import { Download } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** CSV download link (users and their accountants will ask). */
export function ExportButton({ kind, label = 'Export CSV' }: { kind: string; label?: string }) {
  return (
    <a
      href={`/api/export/${kind}`}
      download
      className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }))}
    >
      <Download className="h-3.5 w-3.5" /> {label}
    </a>
  );
}
