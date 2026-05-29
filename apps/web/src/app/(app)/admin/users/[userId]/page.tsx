'use client';

import dynamic from 'next/dynamic';

const Inner = dynamic(() => import('./user-shell'), { ssr: false });

export default function Page(): JSX.Element {
  return <Inner />;
}
