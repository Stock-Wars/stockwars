import { runWaitlistResendRetry } from '@/lib/waitlist-server/service';
import { type NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Vercel Cron retry job for waitlist entries whose Resend sync
 * failed during the signup hot path. Wired in `vercel.json` to
 * fire every minute.
 *
 * Vercel automatically signs cron requests with a Bearer token
 * matching the `CRON_SECRET` env var (auto-managed by Vercel —
 * you don't have to set it). We verify it so external callers
 * can't trigger arbitrary retries.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const auth = req.headers.get('authorization');
    if (auth !== `Bearer ${secret}`) {
      return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
    }
  }
  const summary = await runWaitlistResendRetry();
  return NextResponse.json(summary);
}
