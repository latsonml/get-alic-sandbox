'use client';

import { useState } from 'react';
import { cn } from '@/lib/utils';

function monogram(name: string): string {
  const words = name.replace(/[^a-zA-Z0-9\s]/g, '').trim().split(/\s+/);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

export function ProviderLogo({
  name,
  domain,
  brandColor,
}: {
  name: string;
  domain: string;
  brandColor: string;
}) {
  const token = process.env.NEXT_PUBLIC_LOGO_DEV_PUBLISHABLE_KEY;
  const [failed, setFailed] = useState(false);

  const showMonogram = !token || failed;

  return (
    <div
      className={cn(
        'relative flex h-[140px] w-full items-center justify-center',
        !showMonogram && 'bg-offwhite',
      )}
      style={showMonogram ? { backgroundColor: brandColor } : undefined}
    >
      {showMonogram ? (
        <span
          className="font-display text-3xl font-semibold text-white/90"
          aria-hidden
        >
          {monogram(name)}
        </span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`https://img.logo.dev/${domain}?token=${token}&size=120&format=png&fallback=404`}
          alt=""
          referrerPolicy="origin"
          className="max-h-20 max-w-[70%] object-contain"
          onError={() => setFailed(true)}
        />
      )}
    </div>
  );
}
