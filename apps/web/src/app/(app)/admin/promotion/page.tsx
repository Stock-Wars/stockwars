'use client';

import dynamic from 'next/dynamic';

const Inner = dynamic(() => import('./promotion-shell'), { ssr: false });

export default function Page(): JSX.Element {
  return <Inner />;
}
