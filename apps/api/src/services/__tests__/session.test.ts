import { describe, expect, it } from 'vitest';
import { shouldShowClaimPrompt } from '../session.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

function baseUser(overrides: Partial<Parameters<typeof shouldShowClaimPrompt>[0]> = {}) {
  return {
    accountClaimedAt: null,
    firstSessionAt: new Date(Date.now() - 5 * DAY),
    claimPromptDismissedCount: 0,
    claimPromptLastShownAt: null,
    engagementMilestones: {},
    ...overrides,
  };
}

describe('shouldShowClaimPrompt', () => {
  it('never shows for already-claimed users', () => {
    expect(shouldShowClaimPrompt(baseUser({ accountClaimedAt: new Date() }))).toBe(false);
  });

  it('never shows on Day 1 (first session < 24h ago)', () => {
    expect(
      shouldShowClaimPrompt(baseUser({ firstSessionAt: new Date(Date.now() - 2 * HOUR) })),
    ).toBe(false);
  });

  it('shows on Day 2+ when dismissals = 0', () => {
    expect(
      shouldShowClaimPrompt(baseUser({ firstSessionAt: new Date(Date.now() - 36 * HOUR) })),
    ).toBe(true);
  });

  it('throttles to every 2nd session at dismissals = 4-6', () => {
    const user = baseUser({
      claimPromptDismissedCount: 5,
      claimPromptLastShownAt: new Date(Date.now() - 6 * HOUR),
    });
    expect(shouldShowClaimPrompt(user)).toBe(false);

    const later = baseUser({
      claimPromptDismissedCount: 5,
      claimPromptLastShownAt: new Date(Date.now() - 30 * HOUR),
    });
    expect(shouldShowClaimPrompt(later)).toBe(true);
  });

  it('throttles to every 3rd session at dismissals 7+', () => {
    const user = baseUser({
      claimPromptDismissedCount: 10,
      claimPromptLastShownAt: new Date(Date.now() - 30 * HOUR),
    });
    expect(shouldShowClaimPrompt(user)).toBe(false);

    const later = baseUser({
      claimPromptDismissedCount: 10,
      claimPromptLastShownAt: new Date(Date.now() - 60 * HOUR),
    });
    expect(shouldShowClaimPrompt(later)).toBe(true);
  });

  it('milestone after last-shown forces a show even when throttled', () => {
    const lastShown = new Date(Date.now() - 6 * HOUR);
    const milestoneAfter = new Date(lastShown.getTime() + 1 * HOUR).toISOString();
    const user = baseUser({
      claimPromptDismissedCount: 10,
      claimPromptLastShownAt: lastShown,
      engagementMilestones: { first_trade: milestoneAfter },
    });
    expect(shouldShowClaimPrompt(user)).toBe(true);
  });

  it('milestone before last-shown does not force a show', () => {
    const lastShown = new Date(Date.now() - 6 * HOUR);
    const milestoneBefore = new Date(lastShown.getTime() - 1 * HOUR).toISOString();
    const user = baseUser({
      claimPromptDismissedCount: 10,
      claimPromptLastShownAt: lastShown,
      engagementMilestones: { first_trade: milestoneBefore },
    });
    expect(shouldShowClaimPrompt(user)).toBe(false);
  });
});
