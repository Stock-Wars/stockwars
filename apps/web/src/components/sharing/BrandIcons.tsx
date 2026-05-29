import type { SVGProps } from 'react';

/**
 * Web port of the mobile `BrandIcons` set. Each glyph is a flat SVG
 * stylized down to the brand's core shape — recognizable in a 16-22px
 * bubble without infringing on logos we can't legally alter (Apple,
 * Meta, X, Telegram all prohibit redistribution of their official
 * marks). Render through `<svg>` with `fill="currentColor"` by
 * default so callers can tint via `className="text-..."` or override
 * with the `fill` prop.
 *
 * Keep these paths in sync with `apps/mobile/src/components/BrandIcons.tsx` —
 * if a glyph is updated on one platform, mirror it on the other so
 * web and mobile shares feel like the same product.
 */

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Base({ size = 22, children, ...rest }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  );
}

/** iOS Messages: chat bubble with reply tail. */
export function MessagesIcon(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M12 3C6.48 3 2 6.92 2 11.74c0 2.46 1.18 4.67 3.06 6.22-.21 1.05-.83 2.51-1.92 3.4-.16.13-.05.4.15.38 2.43-.22 4.27-1.4 5.13-2.05 1.13.38 2.34.59 3.58.59 5.52 0 10-3.92 10-8.74C22 6.92 17.52 3 12 3z" />
    </Base>
  );
}

/** Apple Mail: envelope with subtle flap. */
export function MailIcon(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zm0 2v.4l8 4.6 8-4.6V7H4zm16 2.7l-7.5 4.3a1 1 0 0 1-1 0L4 9.7V17h16V9.7z" />
    </Base>
  );
}

/** X / Twitter — the X glyph. */
export function XIcon(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </Base>
  );
}

/** WhatsApp: chat bubble with phone handset. */
export function WhatsAppIcon(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01a1.1 1.1 0 0 0-.797.371c-.273.298-1.04 1.016-1.04 2.479s1.065 2.876 1.213 3.074c.149.198 2.096 3.2 5.077 4.487.71.306 1.263.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347zM12.05 21.785h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c0-5.45 4.436-9.884 9.888-9.884a9.82 9.82 0 0 1 6.992 2.898 9.825 9.825 0 0 1 2.892 6.994c-.003 5.45-4.437 9.884-9.888 9.884z" />
    </Base>
  );
}

/** Telegram: paper-plane glyph. */
export function TelegramIcon(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z" />
    </Base>
  );
}

/** Instagram: square camera glyph. */
export function InstagramIcon(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M7 2h10a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5zm0 2a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3V7a3 3 0 0 0-3-3H7zm5 3.25a4.75 4.75 0 1 1 0 9.5 4.75 4.75 0 0 1 0-9.5zm0 2a2.75 2.75 0 1 0 0 5.5 2.75 2.75 0 0 0 0-5.5zm5.5-2.875a1.125 1.125 0 1 1 0 2.25 1.125 1.125 0 0 1 0-2.25z" />
    </Base>
  );
}

/** Snapchat: stylized ghost. */
export function SnapchatIcon(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M12 2.25c3.42 0 5.45 2.51 5.45 5.42 0 1.5-.04 2.65-.06 3.27.27.13.6.22.94.22.5 0 1-.16 1.34-.34.13-.07.26-.1.4-.1.32 0 .63.18.71.5.13.5-.27.85-.83 1.11-.65.3-1.16.46-1.16.85 0 .68 2.18 1.39 3.06 1.39.34 0 .53.27.53.55 0 .67-1.46 1.32-3.5 1.62-.06.08-.15.46-.24.83-.07.27-.27.4-.55.4-.13 0-.3-.04-.5-.09-.4-.1-.79-.18-1.34-.18-.66 0-1.1.08-1.5.34-.81.55-1.62 1.4-3.25 1.4s-2.43-.85-3.25-1.4c-.4-.26-.84-.34-1.5-.34-.55 0-.94.07-1.34.18-.2.05-.37.09-.5.09-.28 0-.48-.13-.55-.4-.09-.37-.18-.75-.24-.83-2.04-.3-3.5-.95-3.5-1.62 0-.28.19-.55.53-.55.88 0 3.06-.71 3.06-1.39 0-.39-.51-.55-1.16-.85-.56-.26-.96-.6-.83-1.11.08-.32.39-.5.71-.5.14 0 .27.03.4.1.34.18.84.34 1.34.34.34 0 .67-.09.94-.22-.02-.62-.06-1.77-.06-3.27 0-2.91 2.03-5.42 5.45-5.42z" />
    </Base>
  );
}

/** TikTok: musical-note-like glyph. */
export function TikTokIcon(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5.8 20.1a6.34 6.34 0 0 0 10.86-4.43V8.84a8.16 8.16 0 0 0 4.77 1.52V6.91a4.85 4.85 0 0 1-1.84-.22z" />
    </Base>
  );
}

/** Reddit: alien-head silhouette. */
export function RedditIcon(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M22 12.07c0-1.21-.98-2.19-2.19-2.19-.59 0-1.13.24-1.52.62-1.5-1.07-3.55-1.75-5.83-1.83l1-4.69 3.27.7c.04.83.72 1.5 1.56 1.5.86 0 1.56-.7 1.56-1.56s-.7-1.56-1.56-1.56c-.62 0-1.15.36-1.4.88l-3.65-.78c-.18-.04-.36.08-.4.26l-1.11 5.23c-2.32.07-4.4.75-5.92 1.83-.39-.38-.93-.62-1.52-.62C1.98 9.88 1 10.86 1 12.07c0 .89.53 1.66 1.29 2.01-.04.21-.06.42-.06.64C2.23 17.5 6.59 20 12 20s9.77-2.5 9.77-5.28c0-.22-.02-.43-.06-.64.76-.35 1.29-1.12 1.29-2.01zM7.85 13.55c0-.84.68-1.52 1.52-1.52s1.52.68 1.52 1.52-.68 1.52-1.52 1.52-1.52-.68-1.52-1.52zm7.97 4.32c-.94.94-2.74 1.01-3.32 1.01-.58 0-2.38-.07-3.32-1.01a.36.36 0 0 1 0-.51.36.36 0 0 1 .51 0c.59.59 1.86.8 2.81.8.95 0 2.22-.21 2.81-.8a.36.36 0 0 1 .51 0c.14.14.14.37 0 .51zm-.28-2.8c-.84 0-1.52-.68-1.52-1.52s.68-1.52 1.52-1.52 1.52.68 1.52 1.52-.68 1.52-1.52 1.52z" />
    </Base>
  );
}

/** Three-dots "More" — matches the mobile fallback target. */
export function MoreDotsIcon(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M6 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0zm8 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0zm8 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0z" />
    </Base>
  );
}
