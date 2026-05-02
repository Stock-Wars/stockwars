import { colors } from '@stockwars/design-tokens';
import type { MetadataRoute } from 'next';

// Web app manifest. Powers "Add to Home Screen" on Android,
// PWA-aware browsers, and some desktop install prompts. The icons
// listed here are picked up automatically by Next from the
// colocated `app/icon.tsx` and `app/apple-icon.tsx` — we don't
// have to point at separate paths.
//
// theme_color drives the system status-bar tint when the app is
// installed; matching `colors.background` keeps the chrome in the
// same midnight palette as the in-app surfaces.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Stock Wars',
    short_name: 'Stock Wars',
    description: 'Create stocks of memes, friends, inside jokes. Trade them. Top the leaderboard.',
    start_url: '/',
    display: 'standalone',
    theme_color: colors.background,
    background_color: colors.background,
    icons: [
      // Browser tab + Android install: small favicon + 180 apple-touch
      // are auto-served by Next from the colocated `app/icon.png` and
      // `app/apple-icon.png`. The 512/1024 entries point at the raw
      // brand assets in /public/logo so PWA install prompts and
      // Android home-screen shortcuts get a crisp icon at any size.
      { src: '/icon.png', sizes: '32x32', type: 'image/png' },
      { src: '/apple-icon.png', sizes: '180x180', type: 'image/png' },
      { src: '/logo/stockwars-app-icon-512.png', sizes: '512x512', type: 'image/png' },
      {
        src: '/logo/stockwars-app-icon-1024.png',
        sizes: '1024x1024',
        type: 'image/png',
        purpose: 'any',
      },
    ],
  };
}
