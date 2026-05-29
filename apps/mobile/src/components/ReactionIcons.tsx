import type { ReactionType } from '@stockwars/api-client';
import type { ComponentType } from 'react';
import Svg, { Circle, G, Line, Path, Rect, Text } from 'react-native-svg';

type IconProps = { size?: number };

/**
 * Reaction glyphs — direct port of apps/web/src/components/reactions/
 * icons/*. Same viewBox (32×32), same transform (`translate(16, 16)`),
 * same path data. Web's `<svg>` becomes react-native-svg's `<Svg>`,
 * `fill="..."` stays string-typed. Stays in lockstep with the web
 * so a 🚀 SEND looks identical on both platforms.
 */
export const SendIcon: ComponentType<IconProps> = ({ size = 16 }) => (
  <Svg width={size} height={size} viewBox="0 0 32 32">
    <G x={16} y={16}>
      <Path d="M 0 -12 L 6 -2 L -6 -2 Z" fill="#C4FF00" />
      <Rect x={-6} y={-2} width={12} height={14} fill="#C4FF00" />
      <Circle cx={0} cy={2} r={2.5} fill="#0A0E1A" />
      <Path d="M -6 8 L -11 14 L -6 12 Z" fill="#C4FF00" />
      <Path d="M 6 8 L 11 14 L 6 12 Z" fill="#C4FF00" />
      <Path
        d="M -5 12 L -6 18 L -3 16 L -1.5 22 L 0 17 L 1.5 22 L 3 16 L 6 18 L 5 12 Z"
        fill="#FBBF24"
      />
      <Path d="M -3 14 L -2 20 L 0 17 L 2 20 L 3 14 Z" fill="#FCD34D" />
    </G>
  </Svg>
);

export const RektIcon: ComponentType<IconProps> = ({ size = 16 }) => (
  <Svg width={size} height={size} viewBox="0 0 32 32">
    <G x={16} y={16}>
      <Path
        d="M -11 -2 Q -11 -14 0 -14 Q 11 -14 11 -2 L 11 5 Q 11 8 8 8 L 5 8 L 5 11 L -5 11 L -5 8 L -8 8 Q -11 8 -11 5 Z"
        fill="#F2F4FF"
      />
      <Circle cx={-5} cy={-1} r={2.8} fill="#0A0E1A" />
      <Circle cx={5} cy={-1} r={2.8} fill="#0A0E1A" />
      <Path d="M -1.5 4 L 0 7 L 1.5 4 Z" fill="#0A0E1A" />
    </G>
  </Svg>
);

export const HoldIcon: ComponentType<IconProps> = ({ size = 16 }) => (
  <Svg width={size} height={size} viewBox="0 0 32 32">
    <G x={16} y={16}>
      <Path d="M 0 -11 L 10 -3 L 0 13 L -10 -3 Z" fill="#C4FF00" />
      <Path d="M 0 -11 L -5 -3 L 0 -1.5 L 5 -3 Z" fill="#E8FF6B" />
      <Path d="M -5 -3 L 0 13 L 0 -1.5 Z" fill="#9BCC00" />
    </G>
  </Svg>
);

export const PumpIcon: ComponentType<IconProps> = ({ size = 16 }) => (
  <Svg width={size} height={size} viewBox="0 0 32 32">
    <G x={16} y={16}>
      <Line x1={0} y1={-14} x2={0} y2={-8} stroke="#34D399" strokeWidth={1.5} />
      <Rect x={-6} y={-8} width={12} height={14} fill="#34D399" />
      <Line x1={0} y1={6} x2={0} y2={12} stroke="#34D399" strokeWidth={1.5} />
    </G>
  </Svg>
);

export const DumpIcon: ComponentType<IconProps> = ({ size = 16 }) => (
  <Svg width={size} height={size} viewBox="0 0 32 32">
    <G x={16} y={16}>
      <Line x1={0} y1={-14} x2={0} y2={-8} stroke="#F87171" strokeWidth={1.5} />
      <Rect x={-6} y={-8} width={12} height={14} fill="#F87171" />
      <Line x1={0} y1={6} x2={0} y2={12} stroke="#F87171" strokeWidth={1.5} />
    </G>
  </Svg>
);

export const BagIcon: ComponentType<IconProps> = ({ size = 16 }) => (
  <Svg width={size} height={size} viewBox="0 0 32 32">
    <G x={16} y={16}>
      <Path
        d="M -9 -14 Q -7 -9 -5.5 -6 L 5.5 -6 Q 7 -9 9 -14 Q 5.5 -12 2.5 -13 Q 0 -14 -2.5 -13 Q -5.5 -12 -9 -14 Z"
        fill="#FBBF24"
      />
      <Path d="M -5.5 -13 L -5 -7" stroke="#D89412" strokeWidth={0.5} fill="none" />
      <Path d="M -2 -13.5 L -2 -7" stroke="#D89412" strokeWidth={0.5} fill="none" />
      <Path d="M 2 -13.5 L 2 -7" stroke="#D89412" strokeWidth={0.5} fill="none" />
      <Path d="M 5.5 -13 L 5 -7" stroke="#D89412" strokeWidth={0.5} fill="none" />
      <Rect x={-7} y={-6.5} width={14} height={2.8} rx={0.7} fill="#E0A920" />
      <Path
        d="M -7 -3.5 Q -12.5 -1 -12.5 5.5 Q -12.5 12.5 -5.5 14 Q 0 14.5 5.5 14 Q 12.5 12.5 12.5 5.5 Q 12.5 -1 7 -3.5 Z"
        fill="#FBBF24"
      />
      <Path d="M -4 -3.5 Q -5.5 0 -7 4" stroke="#D89412" strokeWidth={0.4} fill="none" />
      <Path d="M 4 -3.5 Q 5.5 0 7 4" stroke="#D89412" strokeWidth={0.4} fill="none" />
      <Path
        d="M 7 -3.5 Q 12.5 -1 12.5 5.5 Q 12.5 12.5 5.5 14 Q 8.5 11 10 5.5 Q 10 0 8.5 -3 Z"
        fill="#D89412"
        opacity={0.5}
      />
      <Text
        x={0}
        y={8}
        textAnchor="middle"
        fontFamily="Space Grotesk"
        fontSize={11}
        fontWeight={700}
        fill="#0A0E1A"
      >
        $
      </Text>
    </G>
  </Svg>
);

export const REACTION_ICON: Record<ReactionType, ComponentType<IconProps>> = {
  SEND: SendIcon,
  REKT: RektIcon,
  HOLD: HoldIcon,
  PUMP: PumpIcon,
  DUMP: DumpIcon,
  BAG: BagIcon,
};

export const REACTION_LABEL: Record<ReactionType, string> = {
  SEND: 'Send',
  REKT: 'Rekt',
  HOLD: 'Hold',
  PUMP: 'Pump',
  DUMP: 'Dump',
  BAG: 'Bag',
};

/** Web's REACTION_ORDER. Same sequence so the picker reads the
 *  same on both platforms. */
export const REACTION_ORDER: ReactionType[] = ['SEND', 'PUMP', 'HOLD', 'BAG', 'DUMP', 'REKT'];
