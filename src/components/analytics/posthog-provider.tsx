'use client';

import { useEffect, useRef } from 'react';
import posthog from 'posthog-js';
import { createClient } from '@/lib/supabase/client';
import { identifyPosthogUser, resetPosthogUser } from '@/lib/analytics/posthog-auth';

let initialized = false;

function initPosthog(): void {
  if (initialized || typeof window === 'undefined') return;

  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  if (!key) return;

  posthog.init(key, {
    api_host: process.env.NEXT_PUBLIC_POSTHOG_HOST ?? 'https://us.i.posthog.com',
    person_profiles: 'identified_only',
    capture_pageview: true,
    capture_pageleave: true,
  });
  initialized = true;
}

/** Initializes PostHog and syncs Supabase auth state to person profiles. */
export function PostHogProvider({ children }: { children: React.ReactNode }) {
  const supabaseRef = useRef(createClient());

  useEffect(() => {
    initPosthog();

    const supabase = supabaseRef.current;

    const sync = (session: { user: Parameters<typeof identifyPosthogUser>[0] } | null) => {
      if (session?.user) {
        identifyPosthogUser(session.user);
        return;
      }
      resetPosthogUser();
    };

    void supabase.auth.getSession().then(({ data: { session } }) => {
      sync(session);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      sync(session);
    });

    return () => subscription.unsubscribe();
  }, []);

  return children;
}
