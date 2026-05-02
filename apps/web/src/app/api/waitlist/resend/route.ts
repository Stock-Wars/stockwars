import { resendWelcomeForEmail } from '@/lib/waitlist-server/service';
import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ResendBody = z
  .object({
    email: z.string().trim().toLowerCase().email().max(254),
  })
  .strict();

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'bad_request', message: 'invalid json' }, { status: 400 });
  }
  const parsed = ResendBody.safeParse(body ?? {});
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'bad_request', issues: parsed.error.issues },
      { status: 400 },
    );
  }
  const result = await resendWelcomeForEmail(parsed.data.email);
  // Don't leak whether the email is on the waitlist — return 200
  // regardless so a brute-forcer can't enumerate signups by polling.
  if ('error' in result) {
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json(result);
}
