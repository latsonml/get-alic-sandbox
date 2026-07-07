'use client';

import { SupportEmailButton } from '@/components/support-email-button';
import { cn } from '@/lib/utils';

export function AuthSupportEmailLink() {
  return (
    <SupportEmailButton
      label="Email Support"
      className={cn(
        'flex cursor-pointer items-center gap-2 text-sm text-white/60 transition duration-100 ease-linear outline-none hover:text-white/80 focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-[#12212F]',
      )}
      copiedClassName="text-brand"
      iconClassName="text-brand"
    />
  );
}
