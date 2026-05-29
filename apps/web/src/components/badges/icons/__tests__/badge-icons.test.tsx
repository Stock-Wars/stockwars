import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BronzeBadge, GoldBadge, MythicBadge, PlatinumBadge, SilverBadge } from '../index';

/**
 * Phase 7 follow-on: SVG icon contract tests.
 *
 * Pure-render tests via `react-dom/server` — no jsdom needed since
 * we only inspect the serialized SVG string. Locks in the four
 * properties from the spec:
 *   1. Each component renders <svg viewBox="0 0 200 200">
 *   2. Mythic includes the aura element; the others do not
 *   3. `size` prop reflects in width + height attributes
 *   4. `useId()` produces distinct gradient ids on multiple
 *      instances of the same tier rendered together
 */

const COMPONENTS = [
  { name: 'BronzeBadge', Component: BronzeBadge },
  { name: 'SilverBadge', Component: SilverBadge },
  { name: 'GoldBadge', Component: GoldBadge },
  { name: 'PlatinumBadge', Component: PlatinumBadge },
  { name: 'MythicBadge', Component: MythicBadge },
] as const;

describe('badge icons — viewBox', () => {
  for (const { name, Component } of COMPONENTS) {
    it(`${name} renders an SVG with viewBox="0 0 200 200"`, () => {
      const markup = renderToStaticMarkup(<Component />);
      expect(markup).toMatch(/<svg[^>]*viewBox="0 0 200 200"/);
    });
  }
});

describe('badge icons — Mythic aura is exclusive', () => {
  // The aura is a <circle r="110"> with a fill referencing a
  // my-aura-* gradient. Other tiers don't have an aura element.
  it('Mythic includes a circle with r="110" referencing the my-aura gradient', () => {
    const markup = renderToStaticMarkup(<MythicBadge />);
    expect(markup).toMatch(/<circle[^>]*r="110"[^>]*url\(#my-aura-/);
  });

  it('non-Mythic tiers do NOT include a circle r="110"', () => {
    for (const { Component, name } of COMPONENTS) {
      if (name === 'MythicBadge') continue;
      const markup = renderToStaticMarkup(<Component />);
      expect(markup).not.toMatch(/<circle[^>]*r="110"/);
    }
  });

  it('Mythic SVG ships overflow="visible" so the aura isn\'t clipped', () => {
    const markup = renderToStaticMarkup(<MythicBadge />);
    expect(markup).toMatch(/<svg[^>]*overflow="visible"/);
  });
});

describe('badge icons — size prop', () => {
  for (const { name, Component } of COMPONENTS) {
    it(`${name} applies size to width + height (default 32)`, () => {
      const markup = renderToStaticMarkup(<Component />);
      expect(markup).toMatch(/<svg[^>]*width="32"/);
      expect(markup).toMatch(/<svg[^>]*height="32"/);
    });

    it(`${name} applies a custom size prop`, () => {
      const markup = renderToStaticMarkup(<Component size={48} />);
      expect(markup).toMatch(/<svg[^>]*width="48"/);
      expect(markup).toMatch(/<svg[^>]*height="48"/);
    });
  }
});

describe('badge icons — gradient ids are unique per instance', () => {
  // Render two of the same tier in one tree. useId() must give them
  // different ids so the second instance doesn't pick up the first's
  // gradient via id collision.
  for (const { name, Component } of COMPONENTS) {
    it(`${name}: two instances on the same page get distinct face gradient ids`, () => {
      const markup = renderToStaticMarkup(
        <div>
          <Component />
          <Component />
        </div>,
      );
      // Pull every "id=\"X-face-..." occurrence and assert at least
      // two distinct values. The face-gradient id prefix is
      // tier-specific (bz-, sv-, gd-, pt-, my-).
      const ids = markup.match(/id="[a-z]{2}-face-[^"]+"/g) ?? [];
      const unique = new Set(ids);
      expect(ids.length).toBeGreaterThanOrEqual(2);
      expect(unique.size).toBe(ids.length);
    });
  }
});
