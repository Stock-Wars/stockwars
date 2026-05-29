'use client';

import dynamic from 'next/dynamic';

// `ssr: false` is the only way to truly skip server-side rendering
// of the inner content. The shell calls `useUser()` directly, which
// requires <ClerkProvider /> mounted — and on waitlist-only Vercel
// deploys we don't set the Clerk env vars, so SSR throws at build
// time. With ssr:false the shell renders client-side only, so build
// prerender succeeds.
const Inner = dynamic(() => import('./notifications-shell'), { ssr: false });

export default function Page() {
  return <Inner />;
}
