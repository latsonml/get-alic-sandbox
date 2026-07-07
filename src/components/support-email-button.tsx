'use client';

import { useState } from 'react';
import { Check, Mail } from 'lucide-react';
import { cn } from '@/lib/utils';

export const SUPPORT_EMAIL = 'support@getalic.com';

interface SupportEmailButtonProps {
  label?: string;
  copiedLabel?: string;
  className?: string;
  copiedClassName?: string;
  iconClassName?: string;
  onAfterClick?: () => void;
}

/** Copies support@getalic.com to the clipboard; falls back to mailto: on failure. */
export function SupportEmailButton({
  label = 'Email Support',
  copiedLabel = 'Copied!',
  className,
  copiedClassName,
  iconClassName,
  onAfterClick,
}: SupportEmailButtonProps) {
  const [copied, setCopied] = useState(false);
  const Icon = copied ? Check : Mail;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(SUPPORT_EMAIL);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      window.location.href = `mailto:${SUPPORT_EMAIL}`;
    }
    onAfterClick?.();
  }

  return (
    <>
      <span aria-live="polite" className="sr-only">
        {copied ? 'Email address copied to clipboard' : ''}
      </span>
      <button
        type="button"
        onClick={() => void handleCopy()}
        aria-label={copied ? 'Email copied' : label}
        className={cn(className, copied && copiedClassName)}
      >
        <Icon className={cn('size-4 shrink-0', iconClassName)} aria-hidden="true" />
        {copied ? copiedLabel : label}
      </button>
    </>
  );
}
