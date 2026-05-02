import { dark } from '@clerk/themes';
import type { Appearance } from '@clerk/types';

import { colors, typography } from '@stockwars/design-tokens';

/**
 * Phase 2.6 reset: Clerk's hosted `<SignIn />` and `<SignUp />` render the
 * full auth UX. We theme them via this `appearance` object so they read as
 * Stock Wars (lime + midnight + JetBrains Mono on input fields), not as a
 * generic Clerk page.
 *
 * Trade-off: Clerk's component library wins; we stop maintaining custom
 * verification + reverification flows. The acceptance bar is "looks
 * recognizably Stock Wars," not pixel-perfect — Clerk's CSS resists deep
 * customization in places and that's fine.
 */
export const clerkAppearance: Appearance = {
  baseTheme: dark,
  variables: {
    colorPrimary: colors.primary,
    colorBackground: colors.background,
    colorInputBackground: colors.surface,
    colorInputText: colors.textPrimary,
    colorText: colors.textPrimary,
    colorTextSecondary: colors.textSecondary,
    colorDanger: colors.danger,
    colorSuccess: colors.success,
    colorWarning: colors.goldAccent,
    colorNeutral: colors.border,
    fontFamily: `${typography.body}, system-ui, sans-serif`,
    fontFamilyButtons: `${typography.body}, system-ui, sans-serif`,
    borderRadius: '12px',
    spacingUnit: '1rem',
  },
  elements: {
    rootBox: 'w-full max-w-md',
    card: 'bg-brand-surface border border-border shadow-none',

    // Headings inside the form (Clerk's own "Sign in" / "Create your account"
    // titles — we render our own headers above the form, so these stay
    // small/quiet rather than being the page hero.)
    headerTitle: 'font-display text-xl text-brand-textPrimary',
    headerSubtitle: 'text-brand-textSecondary text-sm',

    // Buttons
    formButtonPrimary:
      'bg-brand-lime hover:opacity-90 text-brand-midnight font-display normal-case rounded-md',
    formButtonReset:
      'text-brand-textSecondary hover:text-brand-textPrimary font-mono uppercase tracking-wider text-xs',

    // Inputs — JetBrains Mono on the actual input text matches the rest of
    // the Stock Wars surface where we use mono for "data."
    formFieldInput:
      'bg-brand-surfaceElev border border-border text-brand-textPrimary rounded-md font-mono',
    formFieldLabel: 'text-brand-textSecondary text-xs uppercase tracking-wider font-mono',
    formFieldInputShowPasswordButton: 'text-brand-textSecondary hover:text-brand-textPrimary',

    // Links + footer
    footerActionLink: 'text-brand-lime hover:underline',
    footerActionText: 'text-brand-textSecondary',
    identityPreviewText: 'text-brand-textPrimary',
    identityPreviewEditButtonIcon: 'text-brand-textSecondary',

    // Dividers
    dividerLine: 'bg-border',
    dividerText: 'text-brand-textSecondary',

    // Verification code input
    otpCodeFieldInput:
      'bg-brand-surfaceElev border border-border text-brand-textPrimary rounded-md font-mono',

    // Alerts (errors)
    alertText: 'text-brand-down text-sm',
    formFieldErrorText: 'text-brand-down text-xs',

    // Phase 2.6.2 Fix 5: social-auth buttons (Continue with Google etc.)
    // were blending into the surface. Bump them to the elevated surface
    // tone with an explicit border + hover so the button reads as a real
    // tappable control, not a tone-on-tone background block.
    socialButtonsBlockButton:
      'bg-brand-surfaceElev border border-border hover:border-brand-lime hover:bg-brand-surface text-brand-textPrimary rounded-md transition-colors',
    socialButtonsBlockButtonText: 'text-brand-textPrimary font-medium',
    socialButtonsBlockButtonArrow: 'text-brand-textSecondary',
    socialButtonsProviderIcon: 'h-4 w-4',
    dividerRow: 'my-4',
  },
};
