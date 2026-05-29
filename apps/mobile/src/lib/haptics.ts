import * as Haptics from 'expo-haptics';

/**
 * Thin wrapper over `expo-haptics` that swallows errors and dedupes
 * the four feedback styles we actually use across the app. Centralized
 * so a future "haptics off" preference can be honored in one place
 * instead of every call site, and so callers don't have to remember
 * the exact iOS impact-style names.
 *
 *   - `light`   — secondary taps (filter chips, swatches, tab nav).
 *   - `tap`     — primary taps (buttons, card opens, modal opens).
 *   - `success` — confirmation hits (trade filled, claim, purchase OK).
 *   - `error`   — failure (insufficient balance, payment declined,
 *                 banned-user error).
 *   - `warn`    — soft heads-up (delete confirms, ban menu open).
 *
 * Every method is fire-and-forget — `expo-haptics` returns a Promise
 * but the success/error of the call is unobservable from JS and we
 * don't want a haptic error to bubble up into the UI.
 */
export const haptics = {
  light(): void {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  },
  tap(): void {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  },
  heavy(): void {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
  },
  success(): void {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  },
  error(): void {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
  },
  warn(): void {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
  },
  selection(): void {
    void Haptics.selectionAsync().catch(() => {});
  },
};
