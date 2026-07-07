'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function WelcomeForm({ firstName }: { firstName: string | null }) {
  const router = useRouter();
  const [companyName, setCompanyName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const supabase = createClient();
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York';
    const { error } = await supabase.rpc('create_organization', {
      p_name: companyName,
      p_timezone: timezone,
    });
    if (error) {
      setError(error.message);
      setLoading(false);
      return;
    }
    // replace the seeded narrative forecast with a real engine run over the
    // demo data, so Forecast/Scenarios/Dashboard all share one model
    await fetch('/api/forecast/recompute', { method: 'POST' }).catch(() => {});
    router.push('/onboarding');
    router.refresh();
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: 'easeOut' }}
    >
      <h1 className="font-display text-4xl tracking-tight">
        {firstName ? `Hi ${firstName}.` : 'Almost there.'}
      </h1>
      <p className="mt-2 text-sm text-ink-muted">
        What&apos;s your company called? We&apos;ll set up your workspace with sample data so
        you can see everything Alic does.
      </p>

      <form onSubmit={handleSubmit} className="mt-8 space-y-4">
        <div className="space-y-2">
          <Label htmlFor="companyName">Company name</Label>
          <Input
            id="companyName"
            required
            value={companyName}
            onChange={(e) => setCompanyName(e.target.value)}
            placeholder="Riverside Coffee Co."
            autoFocus
          />
        </div>

        {error && <p className="text-sm text-danger">{error}</p>}

        <Button type="submit" size="lg" variant="brand" className="w-full" disabled={loading}>
          {loading ? 'Setting up…' : 'Create my workspace'}
        </Button>
      </form>
    </motion.div>
  );
}
