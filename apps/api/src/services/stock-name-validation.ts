import nlp from 'compromise';
import { containsProfanity } from '../lib/profanity.js';

/**
 * Stock-name validation pipeline. Three failure shapes:
 *   1. HARD_REJECT — profanity, reserved ticker, length violation. Fail
 *      the create call, surface the specific code so the client can
 *      render a useful error.
 *   2. SOFT_FLAG   — name + bullying pattern. The stock is allowed to
 *      ship, but the admin queue gets an auto-report so a human can
 *      review whether it crosses the line into targeted harassment.
 *      Bare real-person names ("Arjun", "Tim's Stock") do NOT flag —
 *      users have always made stocks named after friends, and the
 *      previous NER-only flagger drowned the queue in false positives.
 *      We only escalate when the NER hit appears alongside a bullying
 *      indicator like "smells", "is ugly", "is gay", "sucks", etc.
 *   3. PASS        — no flags, proceed.
 *
 * The NER step is intentionally swappable. Today it's `compromise`
 * (local, free, swappable). If it proves too noisy or too lenient we
 * can replace `detectsRealPerson` with a Hugging Face call or a
 * different library without touching the createStock flow.
 */

export type StockNameValidationResult =
  | { kind: 'pass' }
  | { kind: 'hard_reject'; code: HardRejectCode; field: 'ticker' | 'displayName'; detail?: string }
  | { kind: 'soft_flag'; matched: string };

export type HardRejectCode =
  | 'PROFANITY_DETECTED'
  | 'RESERVED_TICKER'
  | 'TICKER_LENGTH'
  | 'TICKER_FORMAT'
  | 'DISPLAY_NAME_LENGTH';

/**
 * Tickers we never want anyone to claim. Distinct from the profanity
 * filter — these aren't slurs, they're impersonation surface (someone
 * registering $ADMIN to phish other users) or platform-internal names.
 *
 * Stays in lockstep with the reserved-username list inside
 * `provisionUserFromClerk` — both protect the same set of identities,
 * just on different namespaces.
 */
const RESERVED_TICKERS: ReadonlySet<string> = new Set([
  'STOCKWARS',
  'ADMIN',
  'SYSTEM',
  'MOD',
  'MODERATOR',
  'SUPPORT',
  'STAFF',
  'OFFICIAL',
]);

const TICKER_MIN = 1;
const TICKER_MAX = 10;
const NAME_MIN = 1;
const NAME_MAX = 32;

/**
 * NER allowlist. `compromise` flags any TitleCase token that matches its
 * person-name lexicon, which catches a lot of meme/crypto tickers as
 * "people" (DOGE = Doge, the dog meme; PEPE; etc.). Add tokens here as
 * we see noisy false positives in the queue. Capped to a tiny list so
 * the allowlist itself doesn't become an attack vector — anyone wanting
 * to pass through real-person detection has to pick a name not on this
 * list, which is the whole population of real people minus a handful
 * of meme words.
 */
const NER_ALLOWLIST: ReadonlySet<string> = new Set([
  'DOGE',
  'PEPE',
  'BTC',
  'ETH',
  'SOL',
  'WOJAK',
  'CHAD',
  'KAREN',
]);

export function isReservedTicker(ticker: string): boolean {
  return RESERVED_TICKERS.has(ticker.toUpperCase());
}

/**
 * Run all hard checks (length / format / reserved / profanity) and return
 * the first failure, or `null` if everything passes. The NER soft-flag
 * is computed separately by `detectsRealPerson` so the caller can
 * route a SOFT_FLAG result into the auto-Report path without conflating
 * it with the hard-reject path.
 */
export function checkHardRules(input: {
  ticker: string;
  displayName: string;
}): { code: HardRejectCode; field: 'ticker' | 'displayName'; detail?: string } | null {
  const tickerUpper = input.ticker.toUpperCase().trim();
  const name = input.displayName.trim();

  if (tickerUpper.length < TICKER_MIN || tickerUpper.length > TICKER_MAX) {
    return { code: 'TICKER_LENGTH', field: 'ticker' };
  }
  if (!/^[A-Z0-9]+$/.test(tickerUpper)) {
    return { code: 'TICKER_FORMAT', field: 'ticker' };
  }
  if (name.length < NAME_MIN || name.length > NAME_MAX) {
    return { code: 'DISPLAY_NAME_LENGTH', field: 'displayName' };
  }
  if (isReservedTicker(tickerUpper)) {
    return { code: 'RESERVED_TICKER', field: 'ticker', detail: tickerUpper };
  }
  if (containsProfanity(tickerUpper)) {
    return { code: 'PROFANITY_DETECTED', field: 'ticker' };
  }
  if (containsProfanity(name)) {
    return { code: 'PROFANITY_DETECTED', field: 'displayName' };
  }
  return null;
}

/**
 * Light-touch NER for "is this a real person's name?". Returns the
 * matched token when something looks person-y, else null. Used as
 * *one half* of the SOFT_FLAG signal — a bare name does not flag
 * on its own (see header docstring), only a name PLUS a bullying
 * indicator triggers the auto-report path.
 *
 * `compromise` is a local NLP library — no API calls, no quotas, no
 * latency. Keep this function pure and short so swapping the
 * underlying library to a transformer model (HF, ONNX, etc.) is a
 * one-file change.
 */
export function detectsRealPerson(displayName: string): { matched: string } | null {
  const trimmed = displayName.trim();
  if (trimmed.length === 0) return null;
  // The library types `out('array')` as `string[]`, but its public
  // surface is loose enough that we narrow defensively.
  const doc = nlp(trimmed);
  const peopleRaw = doc.people().out('array') as unknown;
  if (!Array.isArray(peopleRaw)) return null;
  for (const candidate of peopleRaw) {
    if (typeof candidate !== 'string') continue;
    const tokens = candidate.split(/\s+/).filter((t) => t.length > 0);
    // Treat anything that's just a single allowlisted meme word
    // (DOGE, PEPE, etc.) as not-a-person regardless of casing.
    const allAllowlisted = tokens.every((t) => NER_ALLOWLIST.has(t.toUpperCase()));
    if (allAllowlisted) continue;
    return { matched: candidate };
  }
  return null;
}

/**
 * Bullying / harassment indicator patterns. Captures the kind of
 * non-slur abuse that the profanity filter doesn't catch — "smells",
 * "is ugly", "sucks", "is gay", etc. Flagging is intentionally
 * pattern-based rather than token-based so "Tim's Smelly Candles" (a
 * legitimate stock name) doesn't trip on the bare word "smelly".
 *
 * Each pattern is a phrasal fingerprint: a verb + adjective / noun
 * pair, or a verb that only reads as harassment in the context of a
 * subject. The patterns assume the candidate string already had a
 * real-person NER hit; otherwise we never check them.
 */
const BULLYING_PATTERNS: ReadonlyArray<RegExp> = [
  // "Arjun smells", "Arjun stinks", "Tim reeks"
  /\b(smells?|stinks?|reeks?|stinky|smelly)\b/i,
  // "Tim is gay", "Arjun is ugly", "Sara is fat" — any "is/are/was
  // + (a) + bullying-adjective" phrase. Slurs are caught by the
  // profanity filter and hard-reject; this list is the non-slur
  // playground-bullying vocabulary.
  /\b(?:is|are|was|were|isn['’]t|ain['’]t)\s+(?:so\s+|a\s+|an\s+|the\s+)?(gay|ugly|stupid|dumb|fat|hideous|disgusting|gross|trash|garbage|loser|weird|creepy|cringe|lame|broke|poor|short|bald|annoying)\b/i,
  // "Arjun sucks", "Tim blows" — bare verb harassment
  /\b(sucks|blows)\b/i,
  // "Arjun eats X", "Arjun licks X" — the kind of thing a 13yo
  // bullying another 13yo on a finance app would write
  /\b(eats?|licks?|kisses?)\s+(ass|dick|cock|balls|feet)\b/i,
  // "ew Arjun", "gross Tim"
  /\b(ew+|yuck|nasty|disgusting)\b/i,
];

export function hasBullyingPattern(text: string): boolean {
  return BULLYING_PATTERNS.some((re) => re.test(text));
}

/**
 * Convenience: combine the hard check and the soft flag into a single
 * verdict. Caller branches on `result.kind`.
 */
export function validateStockName(input: {
  ticker: string;
  displayName: string;
}): StockNameValidationResult {
  const hard = checkHardRules(input);
  if (hard) {
    return {
      kind: 'hard_reject',
      code: hard.code,
      field: hard.field,
      ...(hard.detail !== undefined ? { detail: hard.detail } : {}),
    };
  }
  // Soft-flag only when a name appears alongside a bullying
  // pattern. Bare names (e.g. "Arjun", "Tim's Coffee") pass
  // through — the old behavior of flagging every NER hit was
  // drowning the admin queue in false positives.
  const ner = detectsRealPerson(input.displayName);
  if (ner && hasBullyingPattern(input.displayName)) {
    return { kind: 'soft_flag', matched: ner.matched };
  }
  return { kind: 'pass' };
}
