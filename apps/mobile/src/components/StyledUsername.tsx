import { VIP_USERNAME_GLOW, VIP_USERNAME_METALLIC } from '@stockwars/config';
import type { TextProps, TextStyle } from 'react-native';
import { Text } from 'react-native';

type Cosmetics = {
  vipUsernameColor: string | null;
  vipUsernameGlow?: boolean; // legacy, unused
};

type Props = Omit<TextProps, 'children'> & {
  username: string;
  cosmetics: Cosmetics | null | undefined;
  prefix?: '@' | '';
  style?: TextStyle | TextStyle[];
};

/**
 * Renders `@username` with the user's VIP color. Four modes, all
 * rendered as a single plain `<Text>` — no Reanimated, no worklets,
 * no animation. Every prior animated implementation hit a
 * "cannot read property 'forEach' of null" crash from Reanimated's
 * worklet teardown when the user swapped colors in the picker,
 * because the unmount race left a dangling shared value reference
 * on the UI thread. Going fully static eliminates the entire crash
 * surface — switching color is just a React rerender, no animation
 * lifecycle to mishandle.
 *
 * Visual distinction:
 *   - **Plain** (no cosmetics): inherits `style.color` from parent.
 *   - **Solid hex**: picked color + a 1-px darker drop-shadow.
 *   - **Metallic** (`fx:gold` / `fx:silver` / `fx:bronze`): fixed
 *     metal color + a bright halo `textShadow` that wraps the
 *     letterforms — reads as "shine" along the edges.
 *   - **Glow** (`fx:glow-*`): saturated bright hue + a wider colored
 *     halo. The halo + brightness alone read as a neon sign without
 *     needing a pulse animation.
 *
 * Always a single Text — composes correctly whether placed at the
 * top level OR inside a parent `<Text>`.
 */
export function StyledUsername({ username, cosmetics, prefix = '@', style, ...rest }: Props) {
  const color = cosmetics?.vipUsernameColor ?? null;
  const content = `${prefix}${username}`;

  if (!color) {
    return (
      <Text {...rest} style={style}>
        {content}
      </Text>
    );
  }

  const metallic = VIP_USERNAME_METALLIC[color];
  if (metallic) {
    return (
      <Text
        {...rest}
        style={[
          style,
          {
            color: metallic.color,
            textShadowColor: metallic.glow,
            textShadowOffset: { width: 0, height: 0 },
            textShadowRadius: 6,
            letterSpacing: 0.3,
            fontWeight: '800',
          },
        ]}
      >
        {content}
      </Text>
    );
  }

  const glow = VIP_USERNAME_GLOW[color];
  if (glow) {
    return (
      <Text
        {...rest}
        style={[
          style,
          {
            color: glow.bright,
            textShadowColor: glow.halo,
            textShadowOffset: { width: 0, height: 0 },
            // Slightly wider than metallics so the neon read is
            // distinct, but tight enough that letters don't smear
            // into a rectangular wash on Android.
            textShadowRadius: 7,
            letterSpacing: 0.3,
            fontWeight: '800',
          },
        ]}
      >
        {content}
      </Text>
    );
  }

  // Solid hex (basics) — color the text directly with a 1-px darker
  // drop shadow for depth.
  if (color.startsWith('#')) {
    return (
      <Text
        {...rest}
        style={[
          style,
          {
            color,
            textShadowColor: darken(color, 0.55),
            textShadowOffset: { width: 0, height: 1 },
            textShadowRadius: 0,
            letterSpacing: 0.2,
          },
        ]}
      >
        {content}
      </Text>
    );
  }

  // Unknown / legacy FX token (e.g. an old `fx:diamond` row that
  // never got cleared from the DB) — fall back to plain text so the
  // app keeps rendering instead of crashing.
  return (
    <Text {...rest} style={style}>
      {content}
    </Text>
  );
}

function darken(hex: string, amount: number): string {
  const stripped = hex.replace('#', '');
  if (stripped.length !== 6) return hex;
  const r = Number.parseInt(stripped.slice(0, 2), 16);
  const g = Number.parseInt(stripped.slice(2, 4), 16);
  const b = Number.parseInt(stripped.slice(4, 6), 16);
  const a = Math.max(0, Math.min(1, amount));
  return `#${[r, g, b]
    .map((v) => Math.round(v * (1 - a)))
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('')}`;
}
