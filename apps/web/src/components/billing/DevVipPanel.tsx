'use client';

import { Button } from '@/components/ui/button';
import { useAuthedApi } from '@/lib/use-authed-api';
import { Wrench } from 'lucide-react';
import { type FC, useState } from 'react';

/**
 * Dev-only VIP shortcut. In localhost the Stripe webhook never reaches
 * the API (you'd need `stripe listen --forward-to ...` running), so a
 * "successful" checkout doesn't create the local Subscription row that
 * `isVip()` reads — every VIP gate fails. This panel calls the matching
 * dev-only endpoints to fabricate / revoke the local Subscription row
 * directly.
 *
 * Renders only when `NEXT_PUBLIC_NODE_ENV !== 'production'` (the env
 * gate is checked client-side; the underlying server endpoints also
 * 404 outside of dev as defense-in-depth).
 */

export const DevVipPanel: FC<{ onChanged?: () => void }> = ({ onChanged }) => {
  const api = useAuthedApi();
  const [pending, setPending] = useState<'monthly' | 'yearly' | 'revoke' | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Vite/Next inlines NODE_ENV at build; production builds compile
  // this whole branch out via the `if` below.
  if (process.env.NODE_ENV === 'production') return null;

  async function grant(plan: 'monthly' | 'yearly') {
    setPending(plan);
    setErr(null);
    setMsg(null);
    try {
      await api.devGrantVip(plan);
      setMsg(`VIP granted (${plan}). Refreshing data — VIP perks should be live now.`);
      onChanged?.();
    } catch {
      setErr("Couldn't grant VIP. Is the API running?");
    } finally {
      setPending(null);
    }
  }

  async function revoke() {
    setPending('revoke');
    setErr(null);
    setMsg(null);
    try {
      await api.devRevokeVip();
      setMsg('VIP revoked locally.');
      onChanged?.();
    } catch {
      setErr("Couldn't revoke. Is the API running?");
    } finally {
      setPending(null);
    }
  }

  return (
    <section className="rounded-2xl border border-dashed border-brand-gold/50 bg-brand-gold/5 p-5">
      <div className="flex items-center gap-2">
        <Wrench className="h-4 w-4 text-brand-gold" />
        <h2 className="font-display text-sm uppercase tracking-wider text-brand-gold">
          Dev-only · localhost VIP shortcut
        </h2>
      </div>
      <p className="mt-2 font-body text-xs text-brand-textSecondary">
        Stripe webhooks don't fire on localhost without{' '}
        <span className="font-mono">stripe listen</span>. These buttons fabricate the local
        Subscription row directly so you can test VIP perks (custom branding, image upload, verified
        tick, prestige badges) without actual checkout. Hidden in production.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          onClick={() => grant('monthly')}
          disabled={pending !== null}
          className="font-display"
        >
          {pending === 'monthly' ? 'Granting…' : 'Grant VIP (monthly)'}
        </Button>
        <Button
          onClick={() => grant('yearly')}
          disabled={pending !== null}
          variant="outline"
          className="font-display"
        >
          {pending === 'yearly' ? 'Granting…' : 'Grant VIP (yearly + Platinum unlock)'}
        </Button>
        <Button
          onClick={revoke}
          disabled={pending !== null}
          variant="outline"
          className="font-display"
        >
          {pending === 'revoke' ? 'Revoking…' : 'Revoke VIP'}
        </Button>
      </div>
      {msg ? <p className="mt-3 text-xs text-brand-up">{msg}</p> : null}
      {err ? <p className="mt-3 text-xs text-brand-down">{err}</p> : null}
    </section>
  );
};
