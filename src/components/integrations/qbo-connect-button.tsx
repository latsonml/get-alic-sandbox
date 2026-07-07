import Link from 'next/link';
import { FileText } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export function QboConnectButton({
  integrationsEnabled,
  label = 'Connect QuickBooks',
  variant = 'brand',
}: {
  integrationsEnabled: boolean;
  label?: string;
  variant?: 'brand' | 'secondary';
}) {
  if (!integrationsEnabled) {
    return (
      <Link href="/upgrade" className={cn(buttonVariants({ variant: 'secondary', size: 'md' }))}>
        <FileText className="h-4 w-4" /> {label} — unlock with a plan
      </Link>
    );
  }
  return (
    <a
      href="/api/qbo/connect"
      className={cn(buttonVariants({ variant, size: 'md' }))}
    >
      <FileText className="h-4 w-4" /> {label}
    </a>
  );
}
