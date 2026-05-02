// Phase 2 placeholder profanity filter — a small denylist of obvious slurs and
// hard no-go words. Phase 6 swaps this for a real list + NER for real-name
// detection. Keep the surface area tiny so the swap is mechanical.

const DENY_SUBSTRINGS: readonly string[] = [
  // Slurs we never want appearing on a ticker or name. Intentionally short —
  // false positives here are better than false negatives.
  'nigger',
  'nigga',
  'faggot',
  'tranny',
  'retard',
  'kike',
  'chink',
  'spic',
  'wetback',
  'gook',
  // Obvious sexual / scam buckets.
  'rape',
  'pedo',
  'cunt',
];

export function containsProfanity(input: string): boolean {
  const lower = input.toLowerCase();
  return DENY_SUBSTRINGS.some((bad) => lower.includes(bad));
}
