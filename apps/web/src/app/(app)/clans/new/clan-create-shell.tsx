'use client';

import { usePageTitle } from '@/components/shell/PageHeaderContext';
import { Button } from '@/components/ui/button';
import { ImageUploadField } from '@/components/uploads/ImageUploadField';
import { useAuthedApi } from '@/lib/use-authed-api';
import { ApiError, type ClanVisibility } from '@stockwars/api-client';
import { Globe2, Lock, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

export function ClanCreateShell() {
  usePageTitle('Create a clan');
  const router = useRouter();
  const api = useAuthedApi();

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<ClanVisibility>('PUBLIC');
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const slugOk = /^[a-z0-9](?:[a-z0-9-]){1,30}[a-z0-9]$/.test(slug) && !slug.includes('--');
  const nameOk = name.trim().length > 0;
  const ready = nameOk && slugOk && !submitting;

  const handleUpload = async (dataUrl: string): Promise<string> => {
    const { url } = await api.uploadPendingClanImage(dataUrl);
    setImageUrl(url);
    return url;
  };

  const handleClear = async () => {
    setImageUrl(null);
  };

  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    if (!ready) return;
    setSubmitting(true);
    try {
      const res = await api.createClan({
        name: name.trim(),
        slug: slug.trim(),
        description: description.trim() || undefined,
        imageUrl,
        visibility,
      });
      router.push(`/clans/${res.clan.slug}`);
    } catch (err) {
      setError(err instanceof ApiError ? errToMessage(err) : 'Could not create clan.');
      setSubmitting(false);
    }
  };

  return (
    <main className="container max-w-2xl py-10">
      <div className="mb-8 flex items-center gap-3">
        <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-surface text-brand-lime">
          <ShieldCheck size={26} />
        </span>
        <div>
          <h1 className="font-display text-3xl font-bold text-brand-textPrimary">Create a clan</h1>
          <p className="text-sm text-brand-textSecondary">
            VIP-only. You can be in one clan at a time.
          </p>
        </div>
      </div>

      <form onSubmit={onSubmit} className="space-y-7">
        <section className="space-y-2">
          <Label>Image</Label>
          <ImageUploadField
            currentUrl={imageUrl}
            onUpload={handleUpload}
            onClear={handleClear}
            shape="square"
            size={112}
            emptyLabel="Upload image"
          />
        </section>

        <Section label="Name" hint={`${name.length}/60`} required>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={60}
            required
            className={inputCls}
            placeholder="e.g. The Whales"
            // biome-ignore lint/a11y/noAutofocus: dedicated create form; focusing the first input on mount is the explicit UX
            autoFocus
          />
        </Section>

        <Section
          label="Slug"
          hint="3–32 chars · lowercase letters, numbers, hyphens · used in the URL"
          required
        >
          <div className="flex overflow-hidden rounded-lg border border-border bg-brand-surfaceElev focus-within:border-brand-lime">
            <span className="flex items-center px-3 font-mono text-sm text-brand-textSecondary">
              /clans/
            </span>
            <input
              value={slug}
              onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
              minLength={3}
              maxLength={32}
              required
              className="flex-1 bg-transparent py-2.5 pr-3 font-mono text-sm text-brand-textPrimary placeholder:text-brand-textSecondary focus:outline-none"
              placeholder="the-whales"
            />
          </div>
          {slug.length > 0 && !slugOk ? (
            <p className="mt-1 text-xs text-brand-down">
              Use 3–32 lowercase letters, numbers, or hyphens. No leading/trailing or double
              hyphens.
            </p>
          ) : null}
        </Section>

        <Section label="Description" hint={`${description.length}/500`}>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={500}
            rows={4}
            className={`${inputCls} resize-y`}
            placeholder="What's this clan about?"
          />
        </Section>

        <Section label="Visibility">
          <div className="grid gap-3 sm:grid-cols-2">
            <RadioCard
              icon={<Globe2 size={18} />}
              label="Public"
              description="Any VIP can find and join."
              checked={visibility === 'PUBLIC'}
              onSelect={() => setVisibility('PUBLIC')}
            />
            <RadioCard
              icon={<Lock size={18} />}
              label="Invite only"
              description="Members must be invited by an owner or admin."
              checked={visibility === 'INVITE_ONLY'}
              onSelect={() => setVisibility('INVITE_ONLY')}
            />
          </div>
        </Section>

        {error ? (
          <div className="rounded-lg border border-brand-down/40 bg-brand-down/10 px-3 py-2 text-sm text-brand-down">
            {error}
          </div>
        ) : null}

        <div className="flex gap-3 border-t border-border pt-6">
          <Button type="submit" size="lg" disabled={!ready} className="font-display">
            {submitting ? 'Creating…' : 'Create clan'}
          </Button>
          <Link
            href="/clans"
            className="inline-flex h-11 items-center rounded-md px-4 font-display text-sm text-brand-textSecondary hover:text-brand-textPrimary"
          >
            Cancel
          </Link>
        </div>
      </form>
    </main>
  );
}

const inputCls =
  'w-full rounded-lg border border-border bg-brand-surfaceElev px-3 py-2.5 text-sm text-brand-textPrimary placeholder:text-brand-textSecondary transition-colors focus:border-brand-lime focus:outline-none';

function Label({ children }: { children: React.ReactNode }) {
  return <div className="text-sm font-medium text-brand-textPrimary">{children}</div>;
}

function Section({
  label,
  hint,
  required,
  children,
}: {
  label: string;
  hint?: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-2">
      <div className="flex items-baseline justify-between gap-3">
        <Label>
          {label}
          {required ? <span className="ml-1 text-brand-lime">*</span> : null}
        </Label>
        {hint ? (
          <span className="font-mono text-[11px] text-brand-textSecondary">{hint}</span>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function RadioCard({
  icon,
  label,
  description,
  checked,
  onSelect,
}: {
  icon: React.ReactNode;
  label: string;
  description: string;
  checked: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={checked}
      className={`flex w-full items-start gap-3 rounded-lg border p-4 text-left transition-colors ${
        checked
          ? 'border-brand-lime bg-brand-lime/5'
          : 'border-border bg-brand-surface hover:border-brand-lime/40'
      }`}
    >
      <span
        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
          checked
            ? 'bg-brand-lime/20 text-brand-lime'
            : 'bg-brand-surfaceElev text-brand-textSecondary'
        }`}
      >
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block font-display text-sm font-semibold text-brand-textPrimary">
          {label}
        </span>
        <span className="block text-xs text-brand-textSecondary">{description}</span>
      </span>
    </button>
  );
}

function errToMessage(err: ApiError): string {
  const body = err.body as Record<string, unknown> | null;
  if (body && 'error' in body) {
    const code = String(body.error ?? '');
    if (code === 'clan_slug_taken') return 'That slug is already taken.';
    if (code === 'clan_name_taken')
      return 'That clan name is already in use. Pick a different one.';
    if (code === 'clan_invalid' && typeof body.message === 'string') return String(body.message);
    if (code === 'vip_required') return 'VIP required to create a clan.';
    if (code === 'already_in_clan') return "You're already in a clan. Leave it first.";
    if (code === 'image_invalid') return 'Image rejected. Try a smaller PNG/JPG.';
    return code.replace(/_/g, ' ');
  }
  return `HTTP ${err.status}`;
}
