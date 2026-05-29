'use client';

import { cn } from '@/lib/utils';
import { VIP_USERNAME_COLORS } from '@stockwars/config';
import { Check } from 'lucide-react';
import type { FC } from 'react';

/**
 * Phase 7: 20-swatch username color picker. Curated palette only —
 * no free hex input. The list comes straight from `@stockwars/config`
 * so adding a color in the future means one line change there, no
 * new component work.
 *
 * `null` is a valid selection — it represents "no color, use the
 * default lime". The "clear" affordance is the first tile.
 */

export type UsernameColorPickerProps = {
  value: string | null;
  onChange: (next: string | null) => void;
  disabled?: boolean;
};

export const UsernameColorPicker: FC<UsernameColorPickerProps> = ({
  value,
  onChange,
  disabled,
}) => {
  return (
    <div className="grid grid-cols-7 gap-2 sm:grid-cols-10">
      <button
        type="button"
        aria-label="Clear color (use default)"
        aria-pressed={value === null}
        onClick={() => onChange(null)}
        disabled={disabled}
        className={cn(
          'flex h-9 w-9 items-center justify-center rounded-lg border text-xs font-medium transition',
          value === null
            ? 'border-brand-lime bg-brand-surfaceElev text-brand-lime'
            : 'border-border bg-brand-surface text-brand-textSecondary hover:border-brand-textSecondary',
          disabled && 'pointer-events-none opacity-50',
        )}
      >
        —
      </button>
      {VIP_USERNAME_COLORS.map((hex) => {
        const selected = value === hex;
        return (
          <button
            type="button"
            key={hex}
            aria-label={`Select ${hex}`}
            aria-pressed={selected}
            onClick={() => onChange(hex)}
            disabled={disabled}
            className={cn(
              'flex h-9 w-9 items-center justify-center rounded-lg border-2 transition',
              selected ? 'border-brand-textPrimary' : 'border-transparent hover:border-border',
              disabled && 'pointer-events-none opacity-50',
            )}
            style={{ backgroundColor: hex }}
          >
            {selected ? <Check size={16} className="text-brand-midnight" /> : null}
          </button>
        );
      })}
    </div>
  );
};
