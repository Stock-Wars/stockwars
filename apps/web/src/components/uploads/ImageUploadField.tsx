'use client';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { ImagePlus, Loader2, Trash2 } from 'lucide-react';
import { type FC, useRef, useState } from 'react';
import { ACCEPTED_IMAGE_MIME, MAX_RAW_FILE_BYTES, resizeFileToDataUrl } from './resize';

/**
 * Reusable VIP image upload field. The owning page passes a single
 * async `onUpload(dataUrl)` callback that returns the public URL —
 * this component handles file picking, client-side resize, base64
 * encoding, validation, and progress UI.
 *
 * Three ways to start an upload:
 *   - Click the preview tile itself (most discoverable)
 *   - Drag a file onto the tile
 *   - Click the "Replace" / "Upload" button to open the file picker
 *
 * Client-side resize matters: phone camera shots are 4-12 MB, well
 * past our 1.5 MB raw cap. Drawing the image into a 512×512 canvas
 * before encoding gets us a predictable size + the right aspect for
 * an avatar/tile slot.
 */

export type ImageUploadFieldProps = {
  /** Existing image URL to render in the preview slot. Null = empty
   *  state with the "+" placeholder. */
  currentUrl: string | null;
  /** Called with the resized + base64-encoded data URL. Should return
   *  the persisted public URL once the server confirms. */
  onUpload: (dataUrl: string) => Promise<string>;
  /** Called when the user removes the image. Falls back to disabling
   *  the Remove button if not provided. */
  onClear?: () => Promise<void>;
  /** Disable interaction. Used to gate non-VIP users — the tile and
   *  buttons render but inputs / drops are inert. */
  disabled?: boolean;
  /** "circle" matches an avatar slot; "square" matches a stock tile. */
  shape?: 'circle' | 'square';
  /** Pixel size of the preview. Default 96. */
  size?: number;
  /** "Replace" / "Add" / etc. */
  emptyLabel?: string;
};

export const ImageUploadField: FC<ImageUploadFieldProps> = ({
  currentUrl,
  onUpload,
  onClear,
  disabled,
  shape = 'circle',
  size = 96,
  emptyLabel = 'Upload',
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(currentUrl);
  const [dragOver, setDragOver] = useState(false);

  async function handleFile(file: File) {
    setError(null);
    if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) {
      setError('Use a PNG, JPG, or WebP.');
      return;
    }
    if (file.size > MAX_RAW_FILE_BYTES) {
      setError('That file is over 12 MB — pick something smaller.');
      return;
    }
    setPending(true);
    try {
      const dataUrl = await resizeFileToDataUrl(file);
      if (!dataUrl) {
        setError("That image couldn't be decoded.");
        return;
      }
      // Optimistic preview — the resized data URL renders immediately
      // even before the server confirms the upload.
      setPreviewUrl(dataUrl);
      const persistedUrl = await onUpload(dataUrl);
      setPreviewUrl(persistedUrl);
    } catch (err) {
      // Revert preview to the last-known-server URL on any failure.
      setPreviewUrl(currentUrl);
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : 'Upload failed. Try again.';
      setError(msg);
    } finally {
      setPending(false);
    }
  }

  async function handleClear() {
    if (!onClear) return;
    setPending(true);
    setError(null);
    try {
      await onClear();
      setPreviewUrl(null);
    } catch {
      setError("Couldn't remove the image.");
    } finally {
      setPending(false);
    }
  }

  function openPicker() {
    if (disabled || pending) return;
    inputRef.current?.click();
  }

  // Drag-drop handlers. We attach them to the tile itself so the
  // entire square / circle is a drop target. `dragOver` lights up
  // the tile with a lime ring so the user has feedback BEFORE they
  // release.
  function onDragEnter(e: React.DragEvent) {
    if (disabled || pending) return;
    if (Array.from(e.dataTransfer.types).includes('Files')) {
      e.preventDefault();
      setDragOver(true);
    }
  }
  function onDragOver(e: React.DragEvent) {
    if (disabled || pending) return;
    if (Array.from(e.dataTransfer.types).includes('Files')) {
      e.preventDefault();
    }
  }
  function onDragLeave(e: React.DragEvent) {
    // Don't unflag on entering a child element — only when actually
    // leaving the tile bounds.
    if (e.currentTarget === e.target) setDragOver(false);
  }
  function onDrop(e: React.DragEvent) {
    if (disabled || pending) return;
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleFile(file);
  }

  const radius = shape === 'circle' ? 'rounded-full' : 'rounded-2xl';
  const interactive = !disabled && !pending;

  return (
    <div className="flex items-start gap-4">
      {/* Tile — click to open picker, drag-drop a file to upload.
          Lime ring on dragOver. The whole element is a button so
          keyboard users can Enter/Space into the picker. */}
      <button
        type="button"
        onClick={openPicker}
        onDragEnter={onDragEnter}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        disabled={!interactive}
        aria-label={previewUrl ? 'Replace image' : 'Upload image'}
        className={cn(
          'relative flex flex-shrink-0 items-center justify-center overflow-hidden border-2 border-dashed bg-brand-midnight transition-colors',
          radius,
          dragOver
            ? 'border-brand-lime bg-brand-lime/5'
            : 'border-border hover:border-brand-lime/60',
          !interactive && 'cursor-not-allowed opacity-60 hover:border-border',
        )}
        style={{ width: size, height: size }}
      >
        {previewUrl ? (
          <img src={previewUrl} alt="" className="h-full w-full object-cover" />
        ) : (
          <ImagePlus
            className={cn(
              'transition-colors',
              dragOver ? 'text-brand-lime' : 'text-brand-textSecondary',
            )}
            size={Math.max(20, size / 4)}
          />
        )}
        {pending ? (
          <span className="absolute inset-0 flex items-center justify-center bg-brand-midnight/70">
            <Loader2 className="animate-spin text-brand-lime" size={Math.max(16, size / 5)} />
          </span>
        ) : null}
      </button>
      <div className="min-w-0 flex-1 space-y-2">
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPTED_IMAGE_MIME}
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFile(file);
            e.target.value = '';
          }}
          disabled={disabled || pending}
        />
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            onClick={openPicker}
            disabled={!interactive}
            variant="outline"
            className="font-display"
          >
            {previewUrl ? 'Replace' : emptyLabel}
          </Button>
          {previewUrl && onClear ? (
            <Button
              type="button"
              onClick={handleClear}
              disabled={!interactive}
              variant="outline"
              className="font-display"
            >
              <Trash2 className="mr-1 h-3.5 w-3.5" />
              Remove
            </Button>
          ) : null}
        </div>
        <p className="text-xs text-brand-textSecondary">
          Drop a file on the tile, click it, or use the button. PNG / JPG / WebP, auto-cropped to a
          512×512 square.
        </p>
        {error ? <p className="text-xs text-brand-down">{error}</p> : null}
      </div>
    </div>
  );
};
