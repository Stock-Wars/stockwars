'use client';

import { Button } from '@/components/ui/button';
import { useAuthedApi } from '@/lib/use-authed-api';
import { useAuth } from '@clerk/nextjs';
import { ApiError, formatDollars } from '@stockwars/api-client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

const TICKER_REGEX = /^[A-Z0-9]{3,10}$/;
const TOTAL_COST_CENTS = 150_000n; // $1,500

export function StockCreateForm() {
  const { isLoaded, isSignedIn } = useAuth();
  const router = useRouter();
  const api = useAuthedApi();
  const [ticker, setTicker] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const tickerNormalized = ticker.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const tickerOk = TICKER_REGEX.test(tickerNormalized);
  const nameOk = displayName.trim().length > 0 && displayName.length <= 50;
  const descOk = description.length <= 280;
  const ready = isLoaded && isSignedIn && tickerOk && nameOk && descOk && !busy;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.createStock({
        ticker: tickerNormalized,
        displayName: displayName.trim(),
        description: description.trim() || undefined,
      });
      router.push(`/s/${res.stock.ticker}`);
    } catch (err) {
      if (err instanceof ApiError) {
        const body = err.body as { error?: string; message?: string } | null;
        setError(body?.message ?? `Could not create stock (${err.status}).`);
      } else {
        setError('Could not create stock.');
      }
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-6 md:grid-cols-[2fr_1fr]">
      <div className="space-y-4">
        {/* Phase 2.6 Fix 8: form order matches the visual hierarchy on the
            detail page — display name is the giant hero, ticker is the small
            $-prefixed mono label, description fills out the pitch. */}
        <Field label="Stock name" hint="The meme. 1–50 chars.">
          <input
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            maxLength={50}
            className="w-full rounded-md border border-border bg-brand-surfaceElev px-3 py-2 text-lg text-brand-textPrimary placeholder:text-brand-textSecondary focus:border-brand-lime focus:outline-none"
            placeholder="e.g. Trucker Diet"
            // biome-ignore lint/a11y/noAutofocus: dedicated /stocks/create page; first-field focus is the explicit Phase 2.6 Fix 8 spec.
            autoFocus
          />
          <div className="mt-1 text-right font-mono text-xs text-brand-textSecondary">
            {displayName.length}/50
          </div>
        </Field>

        <Field label="Ticker" hint="2–10 uppercase letters or numbers.">
          <input
            type="text"
            value={ticker}
            onChange={(e) => setTicker(e.target.value)}
            maxLength={10}
            className="w-full rounded-md border border-border bg-brand-surfaceElev px-3 py-2 font-mono text-base uppercase text-brand-textPrimary placeholder:text-brand-textSecondary focus:border-brand-lime focus:outline-none"
            placeholder="e.g. TRDI"
            autoComplete="off"
            spellCheck={false}
          />
          {ticker && !tickerOk ? (
            <p className="mt-1 text-xs text-brand-down">Use 3–10 letters/numbers only.</p>
          ) : null}
        </Field>

        <Field label="Description" hint="Optional. The pitch in one line.">
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={280}
            rows={3}
            className="w-full rounded-md border border-border bg-brand-surfaceElev px-3 py-2 text-brand-textPrimary placeholder:text-brand-textSecondary focus:border-brand-lime focus:outline-none"
            placeholder="e.g. Gummy bearrrrrrs, kitty kitty, no rolla dogs?"
          />
          <div className="mt-1 text-right font-mono text-xs text-brand-textSecondary">
            {description.length}/280
          </div>
        </Field>

        <Button type="submit" size="lg" disabled={!ready} className="font-display">
          {busy ? 'Launching…' : `Launch for ${formatDollars(TOTAL_COST_CENTS)}`}
        </Button>
        {error ? <p className="text-sm text-brand-down">{error}</p> : null}
      </div>

      <aside className="rounded-2xl border border-border bg-brand-surface p-5">
        <div className="mb-3 font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
          Cost summary
        </div>
        <CostRow label="Creation fee" cents="100000" />
        <CostRow label="Initial buy-in" cents="50000" />
        <div className="my-3 border-t border-border" />
        <CostRow label="Total" cents="150000" emphasis />
        <p className="mt-4 font-mono text-xs text-brand-textSecondary">
          The fee is burned. The buy-in becomes your first position — you can sell it back any time,
          minus 3% trading fee. 10/month free, 30/month VIP.
        </p>
      </aside>
    </form>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the form input is passed in as children — Biome can't see through props.
    <label className="block">
      <div className="mb-1 flex items-baseline justify-between">
        <span className="font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
          {label}
        </span>
        {hint ? <span className="text-xs text-brand-textSecondary">{hint}</span> : null}
      </div>
      {children}
    </label>
  );
}

function CostRow({
  label,
  cents,
  emphasis,
}: {
  label: string;
  cents: string;
  emphasis?: boolean;
}) {
  return (
    <div className="mb-2 flex items-center justify-between">
      <span
        className={emphasis ? 'font-display text-brand-textPrimary' : 'text-brand-textSecondary'}
      >
        {label}
      </span>
      <span
        className={
          emphasis
            ? 'font-mono text-lg text-brand-lime'
            : 'font-mono text-sm text-brand-textPrimary'
        }
      >
        {formatDollars(cents)}
      </span>
    </div>
  );
}
