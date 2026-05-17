import { BadgeCheck } from 'lucide-react-native';
import { colors } from '../lib/theme';

type Props = {
  size?: number;
};

/**
 * Lime BadgeCheck — port of apps/web's VerifiedCheckmark. Same
 * icon, same brand-lime fill, sized to sit inline with the
 * surrounding text. Default 20 matches the web's default; pass
 * a smaller size on dense surfaces (comment author lines).
 */
export function VerifiedCheckmark({ size = 18 }: Props) {
  return (
    <BadgeCheck
      color={colors.primary}
      fill="transparent"
      size={size}
      strokeWidth={2.25}
      accessibilityLabel="Verified creator"
    />
  );
}
