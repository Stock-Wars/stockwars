/**
 * Client-side image resize used by `ImageUploadField` and the
 * inline avatar trigger on the profile page. Reads the picked file
 * as a blob URL, decodes via `<img>.onload`, center-crops + scales
 * to a 512×512 canvas, and encodes as JPEG (q=0.85). The resulting
 * data URL fits comfortably under the 1.5 MB raw cap the server
 * enforces for any phone-camera input.
 *
 * Returns null on a non-image / decode failure rather than throwing
 * — every caller renders a friendly error in that case.
 */

const RESIZE_PX = 512;

function readImage(file: File): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

export async function resizeFileToDataUrl(file: File): Promise<string | null> {
  const img = await readImage(file);
  if (!img) return null;
  const canvas = document.createElement('canvas');
  canvas.width = RESIZE_PX;
  canvas.height = RESIZE_PX;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  // Center-crop the largest square that fits in the source image.
  const side = Math.min(img.naturalWidth, img.naturalHeight);
  const sx = (img.naturalWidth - side) / 2;
  const sy = (img.naturalHeight - side) / 2;
  ctx.drawImage(img, sx, sy, side, side, 0, 0, RESIZE_PX, RESIZE_PX);
  return canvas.toDataURL('image/jpeg', 0.85);
}

export const ACCEPTED_IMAGE_MIME = 'image/png,image/jpeg,image/webp';
export const MAX_RAW_FILE_BYTES = 12 * 1024 * 1024;
