/**
 * Image upload helper. Validates a base64 data URL (size + MIME) and
 * returns it ready to persist directly into the DB column.
 *
 * No external storage. The `profileImageUrl` and `customImageUrl`
 * columns are TEXT in Postgres; an 80-100 KB JPEG data URL fits with
 * room to spare. The browser renders `<img src="data:image/...">`
 * natively, so we don't need a CDN to display them.
 *
 * This used to wrap Vercel Blob's `put()` with a dev fallback. The
 * fallback was the only path that ever actually shipped (no one was
 * going to provision Blob storage just to test PFP upload locally),
 * and the conditional logic kept hiding bugs. Killed the abstraction.
 * If Stock Wars grows enough that 100 KB per row matters, swapping in
 * a real CDN is a one-file change here — every caller sees the same
 * `{ url }` shape.
 */

export class ImageValidationError extends Error {
  readonly code = 'IMAGE_VALIDATION';
  constructor(
    public readonly reason: 'too_large' | 'unsupported_mime' | 'malformed_data_url',
    message: string,
  ) {
    super(message);
  }
}

const MAX_BYTES = 1_572_864; // 1.5 MB raw image
const ALLOWED_MIME = new Set(['image/png', 'image/jpeg', 'image/webp']);

function decodeDataUrl(dataUrl: string): { bytes: Buffer; mime: string } {
  const match = /^data:([^;]+);base64,(.+)$/i.exec(dataUrl);
  if (!match) {
    throw new ImageValidationError('malformed_data_url', 'Expected base64 data URL');
  }
  const mime = (match[1] ?? '').toLowerCase();
  const b64 = match[2] ?? '';
  if (!ALLOWED_MIME.has(mime)) {
    throw new ImageValidationError(
      'unsupported_mime',
      `MIME ${mime} is not in the allowed set (PNG, JPEG, WebP)`,
    );
  }
  const bytes = Buffer.from(b64, 'base64');
  if (bytes.length > MAX_BYTES) {
    throw new ImageValidationError(
      'too_large',
      `Image is ${bytes.length} bytes, max is ${MAX_BYTES}`,
    );
  }
  return { bytes, mime };
}

export type UploadKind = 'profile' | 'stock' | 'clan';

/**
 * Validate a base64 data URL and return a normalized one ready to
 * write to the DB. The `userId` and `kind` parameters are kept on the
 * signature for forward-compat with a real CDN — a future caller can
 * partition storage paths by them — but the current implementation
 * just returns the validated data URL.
 */
export async function uploadVipImage(opts: {
  userId: string;
  kind: UploadKind;
  dataUrl: string;
}): Promise<{ url: string }> {
  const { bytes, mime } = decodeDataUrl(opts.dataUrl);
  return { url: `data:${mime};base64,${bytes.toString('base64')}` };
}
