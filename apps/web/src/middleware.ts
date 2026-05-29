import { clerkMiddleware } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';

// During Phase 0 the project may run without a real Clerk publishable key
// (e.g. fresh-clone scaffolding). Clerk's middleware throws on placeholder
// keys, so we no-op when the key isn't a properly-formatted live/test key.
// Phase 1 flips this on for real by setting NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY.
const publishableKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? '';
const isRealClerkKey = /^pk_(test|live)_[A-Za-z0-9]+$/.test(publishableKey);

// Phase 2.5 v2: /sign-up is now a real first-class page (the guest-upgrade
// flow). The earlier redirect-to-/ shim has been removed.
export default isRealClerkKey ? clerkMiddleware() : () => NextResponse.next();

export const config = {
  matcher: [
    // Skip Next.js internals, static files, AND OG/Twitter image
    // routes. The OG generators are server-rendered metadata files
    // that link previewers (iMessage / Discord / X) fetch with no
    // cookies — running them through Clerk's dev-browser handshake
    // produced a 404 on raw curls and silently degraded the rich
    // preview to "title + favicon" in iMessage. Excluded by an
    // explicit suffix match here so production link previewers
    // never get bounced by Clerk either.
    '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)|.*opengraph-image|.*twitter-image).*)',
    // Always run for API routes.
    '/(api|trpc)(.*)',
  ],
};
