'use client';

import dynamic from 'next/dynamic';

const Inner = dynamic(() => import('./stock-shell'), { ssr: false });

export default function Page(): JSX.Element {
  return <Inner />;
}
