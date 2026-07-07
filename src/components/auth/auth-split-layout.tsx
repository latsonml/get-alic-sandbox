import type { ReactNode } from 'react';
import { AlicLogo } from '@/components/foundations/alic-logo';
import { AuthFlowProgress } from '@/components/auth/auth-flow-progress';
import { AuthPanelEdgeBlocks } from '@/components/auth/auth-panel-edge-blocks';
import { AuthSupportEmailLink } from '@/components/auth/auth-support-email-link';
import { authTestimonials, type AuthTestimonialKey } from '@/lib/auth-testimonials';
import { cn } from '@/lib/utils';

interface AuthFlowProgressConfig {
  currentStep: number;
  totalSteps?: number;
}

interface AuthSplitLayoutProps {
  children: ReactNode;
  testimonialKey?: AuthTestimonialKey;
  contentWidth?: 'default' | 'wide';
  progress?: AuthFlowProgressConfig;
}

export function AuthSplitLayout({
  children,
  testimonialKey = 'maria',
  contentWidth = 'default',
  progress,
}: AuthSplitLayoutProps) {
  const testimonial = authTestimonials[testimonialKey];

  return (
    <section className="grid min-h-screen grid-cols-1 bg-white lg:grid-cols-2">
      <div
        className={cn(
          'relative hidden flex-1 flex-col items-center justify-center self-stretch overflow-hidden lg:flex',
          'bg-[#12212F] bg-[radial-gradient(ellipse_at_top_left,rgba(61,191,173,0.14)_0%,transparent_55%)]',
        )}
      >
        <AuthPanelEdgeBlocks />

        <figure className="relative z-10 flex max-w-lg flex-col items-center gap-6 px-12 text-center xl:px-20">
          <span
            className="font-display text-[4.5rem] leading-none text-brand select-none"
            aria-hidden="true"
          >
            &ldquo;
          </span>
          <blockquote className="font-display text-2xl font-medium text-balance text-white">
            {testimonial.quote}
          </blockquote>
          <div className="h-px w-12 bg-brand" aria-hidden="true" />
          <figcaption className="flex flex-col gap-1">
            <p className="text-base font-semibold text-white">{testimonial.author}</p>
            <cite className="text-sm font-medium text-white/70 not-italic">{testimonial.title}</cite>
          </figcaption>
        </figure>

        <footer className="absolute inset-x-0 bottom-0 z-10 hidden justify-between px-8 pb-8 lg:flex">
          <p className="text-sm text-white/60">© Alic Technologies</p>
          <AuthSupportEmailLink />
        </footer>
      </div>

      <div className="flex min-h-screen flex-col bg-white">
        <div className="shrink-0 px-4 pt-4 sm:px-6 md:px-8">
          <div
            className={cn(
              'mx-auto flex w-full flex-col gap-6',
              contentWidth === 'wide' ? 'sm:max-w-xl' : 'sm:max-w-sm',
            )}
          >
            <AlicLogo height="md" theme="onLight" className="shrink-0" />
            {progress && (
              <AuthFlowProgress currentStep={progress.currentStep} totalSteps={progress.totalSteps} />
            )}
          </div>
        </div>

        <div className="flex flex-1 flex-col justify-center overflow-y-auto px-4 pt-10 pb-12 sm:px-6 md:px-8">
          <div
            className={cn(
              'mx-auto flex w-full flex-col gap-6',
              contentWidth === 'wide' ? 'sm:max-w-xl' : 'sm:max-w-sm',
            )}
          >
            {children}
          </div>
        </div>
      </div>
    </section>
  );
}
