'use client';

import dynamic from 'next/dynamic';

// Same pattern as `admin/comments`: skip prerender so a Clerk-less
// build (waitlist deploy) doesn't choke on `useUser()` at build time.
const Inner = dynamic(() => import('./admin-shell'), { ssr: false });

export default function Page(): JSX.Element {
  return <Inner />;
}
