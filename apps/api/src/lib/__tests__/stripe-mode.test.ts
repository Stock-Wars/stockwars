import { describe, expect, it } from 'vitest';
import { StripeLiveModeLockoutError, assertStripeMode, inspectStripeMode } from '../stripe-mode.js';

// These tests pin the Phase 7 launch-readiness contract: a sk_live_* key
// without STRIPE_LIVE_MODE_ENABLED=true MUST hard-fail. If anything in
// this file weakens, the next deploy can accidentally accept real money.
describe('stripe-mode', () => {
  describe('inspectStripeMode', () => {
    it('reports unconfigured when no key is set', () => {
      const report = inspectStripeMode({
        secretKey: undefined,
        liveModeEnabledFlag: undefined,
      });
      expect(report).toEqual({ mode: 'unconfigured', liveAllowed: false });
    });

    it('reports test mode for sk_test_* keys regardless of override', () => {
      expect(
        inspectStripeMode({ secretKey: 'sk_test_abc123', liveModeEnabledFlag: undefined }),
      ).toEqual({ mode: 'test', liveAllowed: false });
      expect(
        inspectStripeMode({ secretKey: 'sk_test_abc123', liveModeEnabledFlag: 'true' }),
      ).toEqual({ mode: 'test', liveAllowed: true });
    });

    it('reports live mode for sk_live_* keys', () => {
      expect(
        inspectStripeMode({ secretKey: 'sk_live_abc123', liveModeEnabledFlag: undefined }),
      ).toEqual({ mode: 'live', liveAllowed: false });
      expect(
        inspectStripeMode({ secretKey: 'sk_live_abc123', liveModeEnabledFlag: 'true' }),
      ).toEqual({ mode: 'live', liveAllowed: true });
    });

    it('only "true" enables live mode — "1", "yes", "TRUE" do not', () => {
      for (const flag of ['1', 'yes', 'TRUE', 'True', 'false', '']) {
        expect(inspectStripeMode({ secretKey: 'sk_live_abc', liveModeEnabledFlag: flag })).toEqual({
          mode: 'live',
          liveAllowed: false,
        });
      }
    });
  });

  describe('assertStripeMode', () => {
    it('passes for test keys', () => {
      expect(() =>
        assertStripeMode({ secretKey: 'sk_test_abc', liveModeEnabledFlag: undefined }),
      ).not.toThrow();
    });

    it('passes for unconfigured (no key)', () => {
      expect(() =>
        assertStripeMode({ secretKey: undefined, liveModeEnabledFlag: undefined }),
      ).not.toThrow();
    });

    it('passes for live keys when override is exactly "true"', () => {
      const report = assertStripeMode({
        secretKey: 'sk_live_abc',
        liveModeEnabledFlag: 'true',
      });
      expect(report).toEqual({ mode: 'live', liveAllowed: true });
    });

    it('THROWS for live keys without the override (lockout contract)', () => {
      expect(() =>
        assertStripeMode({ secretKey: 'sk_live_abc', liveModeEnabledFlag: undefined }),
      ).toThrow(StripeLiveModeLockoutError);
      expect(() =>
        assertStripeMode({ secretKey: 'sk_live_abc', liveModeEnabledFlag: 'false' }),
      ).toThrow(StripeLiveModeLockoutError);
      expect(() =>
        assertStripeMode({ secretKey: 'sk_live_abc', liveModeEnabledFlag: '1' }),
      ).toThrow(StripeLiveModeLockoutError);
    });

    it('thrown error carries the lockout code for catch-all handlers', () => {
      try {
        assertStripeMode({ secretKey: 'sk_live_abc', liveModeEnabledFlag: undefined });
        throw new Error('should have thrown');
      } catch (err) {
        expect(err).toBeInstanceOf(StripeLiveModeLockoutError);
        expect((err as StripeLiveModeLockoutError).code).toBe('STRIPE_LIVE_MODE_LOCKOUT');
      }
    });
  });
});
