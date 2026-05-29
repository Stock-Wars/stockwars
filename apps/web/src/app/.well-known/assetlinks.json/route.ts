import { NextResponse } from 'next/server';

/**
 * Android Digital Asset Links — the equivalent of iOS' AASA file.
 * Without this, tapping a `https://stockwars.app/s/CASOA` link on
 * an Android device opens Chrome; with it, Android routes the tap
 * to the Stock Wars app when installed (auto-verified app links).
 *
 * Android requires:
 *   - Path: exactly `/.well-known/assetlinks.json`
 *   - Content-Type: `application/json`
 *   - Served over HTTPS, no redirects
 *
 * The SHA-256 fingerprint comes from the upload keystore used to
 * sign the Play Store release. We pull it from env so the file
 * stays out of source control (and so dev / staging / prod can
 * point at different signing identities).
 */
export const runtime = 'nodejs';
export const dynamic = 'force-static';
export const revalidate = 3600;

const PACKAGE_NAME = 'app.stockwars.mobile';
const FINGERPRINT_SHA256 =
  process.env.ANDROID_RELEASE_SHA256 ?? 'PLACEHOLDER:FILL_IN_WHEN_KEYSTORE_IS_CREATED';

export function GET() {
  const body = [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: PACKAGE_NAME,
        sha256_cert_fingerprints: [FINGERPRINT_SHA256],
      },
    },
  ];
  return new NextResponse(JSON.stringify(body), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'public, max-age=3600, s-maxage=3600',
    },
  });
}
