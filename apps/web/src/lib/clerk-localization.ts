import { enUS } from '@clerk/localizations';
import type { LocalizationResource } from '@clerk/types';

/**
 * Phase 2.6.2 Fix 4: Stock Wars uses "Log in" everywhere as the verb for
 * returning-user authentication. Clerk's hosted SignUp component ships
 * "Already have an account? Sign in" by default, which clashes with our
 * own header link + the existing /log-in route name. Localization is the
 * Clerk-supported way to override these strings (NOT appearance — that
 * touches CSS only).
 *
 * The three actionLink overrides cover the SignUp surface paths:
 *   - `start`         — the main signup form's footer link
 *   - `continue`      — the "fill in missing fields" follow-up screen
 *   - `restrictedAccess` — the "signups are currently disabled" screen
 *
 * SignIn-side localization stays default ("Don't have an account? Sign up")
 * because that copy already matches our convention.
 */
export const stockWarsLocalization: LocalizationResource = {
  ...enUS,
  signUp: {
    ...enUS.signUp,
    start: {
      ...enUS.signUp?.start,
      actionLink: 'Log in',
    },
    continue: {
      ...enUS.signUp?.continue,
      actionLink: 'Log in',
    },
    restrictedAccess: {
      ...enUS.signUp?.restrictedAccess,
      actionLink: 'Log in',
    },
  },
};
