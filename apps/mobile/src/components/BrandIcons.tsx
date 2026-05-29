import Svg, { Path } from 'react-native-svg';

type IconProps = {
  size?: number;
  color?: string;
};

/**
 * Recognizable brand glyphs for the share sheet. Drawn as SVG paths
 * so they render crisp at every density and don't depend on the
 * third-party app being installed on the device (the simulator
 * usually doesn't have most of these). Colors are the channel's
 * canonical brand — passed through `color` props so the share
 * sheet's tinted bubble background picks the same family.
 *
 * Keep these glyphs simple: the goal is a recognizable badge in a
 * 22-28px circle, not pixel-perfect logo reproduction. Apple,
 * Meta, X, and Telegram brand guidelines prohibit altering the
 * actual logos, so we stylize each glyph to its core shape
 * (chat bubble, envelope, paper plane, etc.).
 */

/** iOS Messages: chat bubble with reply tail. */
export function MessagesIcon({ size = 22, color = '#FFFFFF' }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M12 3C6.48 3 2 6.92 2 11.74c0 2.46 1.18 4.67 3.06 6.22-.21 1.05-.83 2.51-1.92 3.4-.16.13-.05.4.15.38 2.43-.22 4.27-1.4 5.13-2.05 1.13.38 2.34.59 3.58.59 5.52 0 10-3.92 10-8.74C22 6.92 17.52 3 12 3z"
        fill={color}
      />
    </Svg>
  );
}

/** Apple Mail: envelope with subtle flap. */
export function MailIcon({ size = 22, color = '#FFFFFF' }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zm0 2v.4l8 4.6 8-4.6V7H4zm16 2.7l-7.5 4.3a1 1 0 0 1-1 0L4 9.7V17h16V9.7z"
        fill={color}
      />
    </Svg>
  );
}

/** X / Twitter: the X glyph. */
export function XIcon({ size = 22, color = '#FFFFFF' }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"
        fill={color}
      />
    </Svg>
  );
}

/** WhatsApp: chat bubble with phone handset. */
export function WhatsAppIcon({ size = 22, color = '#FFFFFF' }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01a1.1 1.1 0 0 0-.797.371c-.273.298-1.04 1.016-1.04 2.479s1.065 2.876 1.213 3.074c.149.198 2.096 3.2 5.077 4.487.71.306 1.263.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347zM12.05 21.785h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c0-5.45 4.436-9.884 9.888-9.884a9.82 9.82 0 0 1 6.992 2.898 9.825 9.825 0 0 1 2.892 6.994c-.003 5.45-4.437 9.884-9.888 9.884z"
        fill={color}
      />
    </Svg>
  );
}

/** Telegram: paper-plane glyph. */
export function TelegramIcon({ size = 22, color = '#FFFFFF' }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z"
        fill={color}
      />
    </Svg>
  );
}

/** Instagram: square camera glyph. */
export function InstagramIcon({ size = 22, color = '#FFFFFF' }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M7 2h10a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5zm0 2a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3V7a3 3 0 0 0-3-3H7zm5 3.25a4.75 4.75 0 1 1 0 9.5 4.75 4.75 0 0 1 0-9.5zm0 2a2.75 2.75 0 1 0 0 5.5 2.75 2.75 0 0 0 0-5.5zm5.5-2.875a1.125 1.125 0 1 1 0 2.25 1.125 1.125 0 0 1 0-2.25z"
        fill={color}
      />
    </Svg>
  );
}

/** Snapchat: stylized ghost. */
export function SnapchatIcon({ size = 22, color = '#FFFFFF' }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M12 2.25c3.42 0 5.45 2.51 5.45 5.42 0 1.5-.04 2.65-.06 3.27.27.13.6.22.94.22.5 0 1-.16 1.34-.34.13-.07.26-.1.4-.1.32 0 .63.18.71.5.13.5-.27.85-.83 1.11-.65.3-1.16.46-1.16.85 0 .68 2.18 1.39 3.06 1.39.34 0 .53.27.53.55 0 .67-1.46 1.32-3.5 1.62-.06.08-.15.46-.24.83-.07.27-.27.4-.55.4-.13 0-.3-.04-.5-.09-.4-.1-.79-.18-1.34-.18-.66 0-1.1.08-1.5.34-.81.55-1.62 1.4-3.25 1.4s-2.43-.85-3.25-1.4c-.4-.26-.84-.34-1.5-.34-.55 0-.94.07-1.34.18-.2.05-.37.09-.5.09-.28 0-.48-.13-.55-.4-.09-.37-.18-.75-.24-.83-2.04-.3-3.5-.95-3.5-1.62 0-.28.19-.55.53-.55.88 0 3.06-.71 3.06-1.39 0-.39-.51-.55-1.16-.85-.56-.26-.96-.6-.83-1.11.08-.32.39-.5.71-.5.14 0 .27.03.4.1.34.18.84.34 1.34.34.34 0 .67-.09.94-.22-.02-.62-.06-1.77-.06-3.27 0-2.91 2.03-5.42 5.45-5.42z"
        fill={color}
      />
    </Svg>
  );
}

/** TikTok: musical-note-like glyph. */
export function TikTokIcon({ size = 22, color = '#FFFFFF' }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5.8 20.1a6.34 6.34 0 0 0 10.86-4.43V8.84a8.16 8.16 0 0 0 4.77 1.52V6.91a4.85 4.85 0 0 1-1.84-.22z"
        fill={color}
      />
    </Svg>
  );
}

/** Three-dots "More" — replaces the lucide MoreHorizontal so the
 *  fallback target matches the others' visual weight. */
export function MoreDotsIcon({ size = 22, color = '#FFFFFF' }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M6 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0zm8 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0zm8 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0z"
        fill={color}
      />
    </Svg>
  );
}
