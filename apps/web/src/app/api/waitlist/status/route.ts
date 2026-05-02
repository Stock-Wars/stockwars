import { getWaitlistStatus } from '@/lib/waitlist-server/service';
import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const StatusQuery = z.object({
  code: z.string().min(4).max(16),
});

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get('code') ?? '';
  const parsed = StatusQuery.safeParse({ code });
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'bad_request', issues: parsed.error.issues },
      { status: 400 },
    );
  }
  const status = await getWaitlistStatus(parsed.data.code);
  if (!status) {
    return NextResponse.json({ error: 'not_found' }, { status: 404 });
  }
  return NextResponse.json(status);
}
