import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

export const ALIC_BRAND_TAG = 'For Business';

export interface AlicBrandLogoProps extends HTMLAttributes<HTMLDivElement> {
  variant?: 'full' | 'mark';
  tag?: string;
}

const markSizeClasses = {
  sm: '[&_.alic-brand-mark]:text-lg',
  md: '[&_.alic-brand-mark]:text-2xl',
  lg: '[&_.alic-brand-mark]:text-3xl',
};

interface AlicLogoProps {
  className?: string;
  height?: 'sm' | 'md' | 'lg';
  theme?: 'onDark' | 'onLight';
  tag?: string;
}

export function AlicBrandLogo({ variant = 'full', tag, className, ...props }: AlicBrandLogoProps) {
  return (
    <div
      {...props}
      role="img"
      aria-label={tag ? `Alic ${tag}` : 'Alic'}
      className={cn('alic-brand', className)}
    >
      <span className="alic-brand-mark">
        Alic<sup>®</sup>
      </span>
      {variant === 'full' && tag ? <span className="alic-brand-tag">{tag}</span> : null}
    </div>
  );
}

/** Alic wordmark — matches the GetAlic platform design system. */
export function AlicLogo({
  className,
  height = 'md',
  theme = 'onLight',
  tag = ALIC_BRAND_TAG,
}: AlicLogoProps) {
  return (
    <AlicBrandLogo
      variant="full"
      tag={tag}
      className={cn(
        markSizeClasses[height],
        theme === 'onDark' && '[&_.alic-brand-mark]:text-white [&_.alic-brand-tag]:text-white/70',
        className,
      )}
    />
  );
}
