'use client';

import dynamic from 'next/dynamic';

const Inner = dynamic(() => import('./stocks-shell'), { ssr: false });

export default function Page(): JSX.Element {
  return <Inner />;
}
