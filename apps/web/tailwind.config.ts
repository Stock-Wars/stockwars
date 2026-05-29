import { colors, radius, spacing } from '@stockwars/design-tokens';
import type { Config } from 'tailwindcss';
import animate from 'tailwindcss-animate';

const config: Config = {
  darkMode: ['class'],
  content: ['./src/**/*.{ts,tsx,mdx}'],
  theme: {
    container: {
      center: true,
      padding: '1rem',
      screens: {
        '2xl': '1400px',
      },
    },
    extend: {
      colors: {
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        primary: {
          DEFAULT: 'hsl(var(--primary))',
          foreground: 'hsl(var(--primary-foreground))',
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))',
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))',
        },
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))',
        },
        popover: {
          DEFAULT: 'hsl(var(--popover))',
          foreground: 'hsl(var(--popover-foreground))',
        },
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))',
        },
        // Stock Wars brand tokens — pulled from @stockwars/design-tokens.
        brand: {
          lime: colors.primary,
          midnight: colors.background,
          surface: colors.surface,
          surfaceElev: colors.surfaceElev,
          textPrimary: colors.textPrimary,
          textSecondary: colors.textSecondary,
          up: colors.success,
          down: colors.danger,
          gold: colors.goldAccent,
        },
      },
      borderRadius: {
        lg: `${radius.lg}px`,
        md: `${radius.md}px`,
        sm: `${radius.sm}px`,
      },
      spacing: Object.fromEntries(Object.entries(spacing).map(([k, v]) => [k, `${v}px`])) as Record<
        string,
        string
      >,
      fontFamily: {
        display: ['var(--font-display)', 'system-ui', 'sans-serif'],
        body: ['var(--font-body)', 'system-ui', 'sans-serif'],
        mono: ['var(--font-mono)', 'ui-monospace', 'monospace'],
        // VIP stock-name extras. These map to system-stack families
        // so we don't ship more web-font bytes for a cosmetic that
        // most users won't pick. Listed here so Tailwind's purge
        // doesn't strip `font-serif` / `font-script` / etc. when
        // they're added dynamically via stock-name-font.ts.
        serif: ['ui-serif', 'Georgia', 'Cambria', 'serif'],
        script: ['"Apple Chancery"', '"Brush Script MT"', 'cursive'],
        fantasy: ['"Papyrus"', 'fantasy', 'system-ui'],
        condensed: [
          '"Helvetica Neue Condensed"',
          '"Roboto Condensed"',
          '"Arial Narrow"',
          'sans-serif',
        ],
      },
      keyframes: {
        'accordion-down': {
          from: { height: '0' },
          to: { height: 'var(--radix-accordion-content-height)' },
        },
        'accordion-up': {
          from: { height: 'var(--radix-accordion-content-height)' },
          to: { height: '0' },
        },
        marquee: {
          from: { transform: 'translateX(0%)' },
          to: { transform: 'translateX(-50%)' },
        },
        // Candle "tick" loader. Each bar collapses to a 30% bottom-
        // anchored sliver, then springs back to full height — like a
        // stock printing a new candle. Staggering the delay across
        // adjacent bars makes the row read as a chart in motion.
        // `transform-origin: bottom` is set on the element so the
        // scaleY pivots from the floor instead of the center.
        'candle-tick': {
          '0%, 100%': { transform: 'scaleY(1)' },
          '40%': { transform: 'scaleY(0.3)' },
          '70%': { transform: 'scaleY(1.05)' },
        },
      },
      animation: {
        'accordion-down': 'accordion-down 0.2s ease-out',
        'accordion-up': 'accordion-up 0.2s ease-out',
        marquee: 'marquee 40s linear infinite',
        'candle-tick': 'candle-tick 1.2s ease-in-out infinite',
      },
    },
  },
  plugins: [animate],
};

export default config;
