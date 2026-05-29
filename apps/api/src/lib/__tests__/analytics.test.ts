import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Mock posthog-node so the test never opens a real connection / fires
// a real network request. The mock factory is hoisted; we capture the
// constructor + instance methods so individual tests can assert on
// them.
const mockCapture = vi.fn();
const mockIdentify = vi.fn();
const mockShutdown = vi.fn(async () => {});
const mockCtor = vi.fn();

vi.mock('posthog-node', () => ({
  PostHog: class {
    capture = mockCapture;
    identify = mockIdentify;
    shutdown = mockShutdown;
    constructor(...args: unknown[]) {
      mockCtor(...args);
    }
  },
}));

// Import AFTER the mock is registered so the module under test picks
// up the stub. Use dynamic import for full hoisting safety.
async function loadModules() {
  const analytics = await import('../analytics.js');
  const posthog = await import('../posthog.js');
  return { analytics, posthog };
}

describe('lib/analytics', () => {
  const originalKey = process.env.POSTHOG_API_KEY;

  beforeEach(async () => {
    mockCapture.mockClear();
    mockIdentify.mockClear();
    mockShutdown.mockClear();
    mockCtor.mockClear();
    // Each test resets the singleton + warning state so the next call
    // either re-materializes the client or short-circuits cleanly.
    const { posthog } = await loadModules();
    posthog._resetPostHogForTests();
    // biome-ignore lint/performance/noDelete: must actually unset the env var; assigning undefined would set the string "undefined"
    delete process.env.POSTHOG_API_KEY;
  });

  afterEach(() => {
    // biome-ignore lint/performance/noDelete: must actually unset the env var; assigning undefined would set the string "undefined"
    if (originalKey === undefined) delete process.env.POSTHOG_API_KEY;
    else process.env.POSTHOG_API_KEY = originalKey;
  });

  it('trackEvent is a no-op when POSTHOG_API_KEY is unset', async () => {
    const { analytics } = await loadModules();
    analytics.trackEvent({ userId: 'u1', event: 'test_event', properties: { foo: 'bar' } });
    expect(mockCtor).not.toHaveBeenCalled();
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it('trackEvent calls posthog.capture with the right shape when key is set', async () => {
    process.env.POSTHOG_API_KEY = 'phc_test_key';
    const { analytics } = await loadModules();
    analytics.trackEvent({
      userId: 'user-cuid-123',
      event: 'trade_executed',
      properties: { kind: 'BUY', cash_cents: 1000n, ticker: 'GIGACHAD' },
    });
    expect(mockCtor).toHaveBeenCalledTimes(1);
    expect(mockCapture).toHaveBeenCalledTimes(1);
    expect(mockCapture).toHaveBeenCalledWith({
      distinctId: 'user-cuid-123',
      event: 'trade_executed',
      // BigInt is serialized to string at the analytics boundary so
      // PostHog's wire format (JSON) doesn't crash. Verifying that
      // here keeps the contract from regressing silently.
      properties: { kind: 'BUY', cash_cents: '1000', ticker: 'GIGACHAD' },
    });
  });

  it('shutdownPostHog calls posthog.shutdown and clears the singleton', async () => {
    process.env.POSTHOG_API_KEY = 'phc_test_key';
    const { analytics, posthog } = await loadModules();
    // Materialize the singleton via a capture call.
    analytics.trackEvent({ userId: 'u1', event: 'test' });
    expect(mockCtor).toHaveBeenCalledTimes(1);

    await posthog.shutdownPostHog();
    expect(mockShutdown).toHaveBeenCalledTimes(1);

    // After shutdown, the next event should re-materialize a fresh
    // client (constructor called twice total) — proving the singleton
    // was actually cleared.
    analytics.trackEvent({ userId: 'u1', event: 'test_again' });
    expect(mockCtor).toHaveBeenCalledTimes(2);
  });
});
