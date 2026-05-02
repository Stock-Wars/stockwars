import { OG_HEIGHT, OG_WIDTH, og, ogFonts, ogLogoHorizontal } from '@/lib/og-utils';
import { ImageResponse } from 'next/og';

// Default OG card. Used by the root layout's `metadata` export and
// inherited by any route that doesn't drop its own
// `opengraph-image.tsx` sibling. So shares of `/`, `/leaderboards`,
// `/refer`, etc. get the Stock Wars wordmark + tagline preview
// instead of falling back to the apple-icon thumbnail.
export const runtime = 'nodejs';
export const alt = 'Stock Wars — Trade stocks of anything';
export const size = { width: OG_WIDTH, height: OG_HEIGHT };
export const contentType = 'image/png';

export default async function Image() {
  const [fonts, logoSrc] = await Promise.all([ogFonts(), ogLogoHorizontal()]);
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: og.midnight,
        color: og.textPrimary,
        padding: 80,
        fontFamily: 'body',
      }}
    >
      <div
        style={{
          display: 'flex',
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          flexDirection: 'column',
          gap: 24,
        }}
      >
        {/* Brand horizontal lockup, social-tuned variant. Width
            sized so the wordmark reads at thumbnail size in
            iMessage / Discord / X previews; aspect ratio (10:3) is
            preserved by satori from the source image. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logoSrc} alt="Stock Wars" width={720} height={216} style={{ display: 'flex' }} />
        <span
          style={{
            fontFamily: 'body',
            fontSize: 36,
            color: og.textSecondary,
            textAlign: 'center',
            maxWidth: 900,
          }}
        >
          Trade stocks of anything. Memes, friends, inside jokes.
        </span>
      </div>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          fontFamily: 'mono',
          fontSize: 22,
          color: og.lime,
        }}
      >
        <span>stockwars.app</span>
        <span style={{ color: og.textSecondary }}>13+ only · play money only</span>
      </div>
    </div>,
    {
      ...size,
      fonts,
    },
  );
}
