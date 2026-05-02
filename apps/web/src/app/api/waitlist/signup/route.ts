import { signupForWaitlist } from '@/lib/waitlist-server/service';
import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

// Force the Node.js runtime — Prisma + the React Email render
// pipeline both need full Node, not Edge.
export const runtime = 'nodejs';
// Don't pre-render or cache — every signup hits the DB and sends
// an email; caching the response would be incorrect.
export const dynamic = 'force-dynamic';

const SignupBody = z
  .object({
    email: z.string().trim().toLowerCase().email().max(254),
    referredByCode: z.string().min(4).max(16).optional(),
  })
  .strict();

function pickIp(req: NextRequest): string | null {
  // Vercel sets x-forwarded-for with the originating client IP as
  // the first entry. NextRequest also exposes `req.ip` on Vercel
  // edge but not consistently on Node runtimes — the header is the
  // reliable source.
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0]?.trim() ?? null;
  const real = req.headers.get('x-real-ip');
  if (real) return real.trim();
  return null;
}

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'bad_request', message: 'invalid json' }, { status: 400 });
  }
  const parsed = SignupBody.safeParse(body ?? {});
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'bad_request', issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const ip = pickIp(req);
  const userAgent = (req.headers.get('user-agent') ?? '').slice(0, 512) || null;

  const result = await signupForWaitlist({
    email: parsed.data.email,
    referredByCode: parsed.data.referredByCode ?? null,
    ip,
    userAgent,
  });
  return NextResponse.json(result);
}
