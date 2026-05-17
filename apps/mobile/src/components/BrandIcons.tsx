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
