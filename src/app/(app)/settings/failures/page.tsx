import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowLeft, CheckCircle2 } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { getOrgContext } from '@/lib/data/context';
import { relativeTime } from '@/lib/format';
import { FadeIn } from '@/components/motion/fade-in';
import { PageHeader } from '@/components/page-header';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

export const metadata = { title: 'System health' };

/** Internal failures view (spec: no external monitoring in v1). Admin-only. */
export default async function FailuresPage() {
  const { org, role } = await getOrgContext();
  if (role === 'member') redirect('/settings');

  const supabase = await createClient();
  const [{ data: jobs }, { data: apiLogs }] = await Promise.all([
    supabase
      .from('job_runs')
      .select('job_name, status, error, started_at, finished_at, payload')
      .eq('organization_id', org.id)
      .order('started_at', { ascending: false })
      .limit(30),
    supabase
      .from('external_api_logs')
      .select('provider, endpoint, ok, status_code, duration_ms, error, created_at')
      .eq('organization_id', org.id)
      .order('created_at', { ascending: false })
      .limit(30),
  ]);

  const failedJobs = (jobs ?? []).filter((j) => j.status === 'failed');

  return (
    <div>
      <Link href="/settings" className="mb-4 inline-flex items-center gap-1.5 text-sm text-ink-muted hover:text-ink">
        <ArrowLeft className="h-3.5 w-3.5" /> Settings
      </Link>
      <PageHeader
        title="System health"
        description="Job runs and external API calls for your organization — the internal failures view (structured logging, no external monitoring in v1)."
      />

      <div className="space-y-6">
        <FadeIn index={0}>
          <div className="rounded-2xl border border-stroke bg-white p-6">
            <h2 className="mb-4 text-sm font-semibold">Recent jobs</h2>
            {!jobs?.length ? (
              <p className="flex items-center gap-2 py-4 text-sm text-ink-muted">
                <CheckCircle2 className="h-4 w-4 text-brand" /> No jobs recorded yet.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Job</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="hidden sm:table-cell">When</TableHead>
                    <TableHead>Detail</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {jobs.map((j, i) => (
                    <TableRow key={i}>
                      <TableCell className="font-medium">{j.job_name}</TableCell>
                      <TableCell>
                        <Badge variant={j.status === 'failed' ? 'danger' : j.status === 'running' ? 'warning' : 'brand'}>
                          {j.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="hidden whitespace-nowrap text-ink-muted sm:table-cell">
                        {relativeTime(j.started_at)}
                      </TableCell>
                      <TableCell className="max-w-80 truncate text-xs text-ink-muted">
                        {j.error ?? (j.payload ? JSON.stringify(j.payload) : '—')}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
            {failedJobs.length > 0 && (
              <p className="mt-3 text-xs text-danger">
                {failedJobs.length} failed job{failedJobs.length === 1 ? '' : 's'} — failures retry on
                the next scheduled run; persistent ones usually mean an integration needs reauth.
              </p>
            )}
          </div>
        </FadeIn>

        <FadeIn index={1}>
          <div className="rounded-2xl border border-stroke bg-white p-6">
            <h2 className="mb-4 text-sm font-semibold">External API calls</h2>
            {!apiLogs?.length ? (
              <p className="py-4 text-sm text-ink-muted">Nothing logged yet.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Provider</TableHead>
                    <TableHead>Endpoint</TableHead>
                    <TableHead>Result</TableHead>
                    <TableHead className="hidden text-right sm:table-cell">Duration</TableHead>
                    <TableHead className="hidden sm:table-cell">When</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {apiLogs.map((l, i) => (
                    <TableRow key={i}>
                      <TableCell className="font-medium capitalize">{l.provider}</TableCell>
                      <TableCell className="max-w-56 truncate text-xs">{l.endpoint}</TableCell>
                      <TableCell>
                        <Badge variant={l.ok ? 'brand' : 'danger'}>
                          {l.ok ? 'ok' : (l.error ?? `error ${l.status_code ?? ''}`)}
                        </Badge>
                      </TableCell>
                      <TableCell className="money hidden whitespace-nowrap text-right text-xs text-ink-muted sm:table-cell">
                        {l.duration_ms != null ? `${l.duration_ms}ms` : '—'}
                      </TableCell>
                      <TableCell className="hidden whitespace-nowrap text-xs text-ink-muted sm:table-cell">
                        {relativeTime(l.created_at)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        </FadeIn>
      </div>
    </div>
  );
}
