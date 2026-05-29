'use client';

import { OrbitLoaderInline } from '@/components/orbit-loader';
import { BackLink } from '@/components/shell/BackLink';
import { usePageTitle } from '@/components/shell/PageHeaderContext';
import { Button } from '@/components/ui/button';
import { ImageUploadField } from '@/components/uploads/ImageUploadField';
import { useAuthedApi } from '@/lib/use-authed-api';
import {
  ApiError,
  type ClanDTO,
  type ClanMemberDTO,
  type ClanRole,
  type ClanVisibility,
} from '@stockwars/api-client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';

type LoadState =
  | { kind: 'loading' }
  | {
      kind: 'ready';
      clan: ClanDTO;
      role: ClanRole;
      members: ClanMemberDTO[];
    }
  | { kind: 'error'; message: string }
  | { kind: 'denied' };

export function ClanSettingsShell({ slug }: { slug: string }) {
  usePageTitle('Clan settings');
  const api = useAuthedApi();
  const router = useRouter();
  const [state, setState] = useState<LoadState>({ kind: 'loading' });

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<ClanVisibility>('PUBLIC');
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imageBusy, setImageBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const detail = await api.getClan(slug);
      if (!detail.viewer.isMember || !detail.viewer.role) {
        setState({ kind: 'denied' });
        return;
      }
      if (detail.viewer.role !== 'OWNER' && detail.viewer.role !== 'ADMIN') {
        setState({ kind: 'denied' });
        return;
      }
      const membersRes = await api.getClanMembers(detail.clan.id);
      setState({
        kind: 'ready',
        clan: detail.clan,
        role: detail.viewer.role,
        members: membersRes.members,
      });
      setName(detail.clan.name);
      setDescription(detail.clan.description ?? '');
      setVisibility(detail.clan.visibility);
      setImageUrl(detail.clan.imageUrl);
    } catch (err) {
      setState({
        kind: 'error',
        message: err instanceof ApiError ? `HTTP ${err.status}` : 'Could not load.',
      });
    }
  }, [api, slug]);

  useEffect(() => {
    void reload();
  }, [reload]);

  if (state.kind === 'loading') {
    return (
      <main className="container py-8">
        <OrbitLoaderInline />
      </main>
    );
  }
  if (state.kind === 'denied') {
    return (
      <main className="container space-y-4 py-8">
        <BackLink href={`/clans/${slug}`} label="Back to clan" />
        <p className="text-brand-danger">You don't have permission to manage this clan.</p>
      </main>
    );
  }
  if (state.kind === 'error') {
    return <main className="container py-8 text-brand-danger">{state.message}</main>;
  }

  const { clan, role, members } = state;

  const handleUpload = async (dataUrl: string): Promise<string> => {
    setImageBusy(true);
    try {
      const { url } = await api.uploadPendingClanImage(dataUrl);
      setImageUrl(url);
      return url;
    } finally {
      setImageBusy(false);
    }
  };

  const handleClearImage = async () => {
    setImageUrl(null);
  };

  const onSave = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await api.updateClan(clan.id, {
        name: name.trim(),
        description: description.trim() || null,
        imageUrl,
        visibility,
      });
      // "Save and close" — drop the editor and land back on the
      // clan detail page so the user immediately sees the persisted
      // branding without an extra click. We push the NEW slug from
      // the response in case it changed (currently slugs are
      // immutable, but the response-driven nav is the future-safe
      // pattern).
      router.push(`/clans/${res.clan.slug}`);
    } catch (err) {
      setError(err instanceof ApiError ? errMessage(err) : 'Could not save.');
      setSaving(false);
    }
  };

  const onDisband = async () => {
    if (
      !confirm(
        "Disband this clan? Every member's clan-stock holdings will be auto-settled and refunded. This cannot be undone.",
      )
    )
      return;
    try {
      const res = await api.disbandClan(clan.id);
      alert(`Disbanded. ${res.membersAffected} members refunded.`);
      router.push('/clans');
    } catch (err) {
      alert(err instanceof ApiError ? errMessage(err) : 'Could not disband.');
    }
  };

  const onTransfer = async (toUserId: string, toUsername: string) => {
    if (!confirm(`Transfer ownership to @${toUsername}? You'll become an admin.`)) return;
    try {
      await api.transferClanOwnership(clan.id, toUserId);
      await reload();
    } catch (err) {
      alert(err instanceof ApiError ? errMessage(err) : 'Could not transfer.');
    }
  };

  return (
    <main className="container max-w-2xl py-8 space-y-8">
      <div className="space-y-3">
        <BackLink href={`/clans/${clan.slug}`} label={`Back to ${clan.name}`} />
        <h1 className="font-display text-3xl font-bold text-brand-textPrimary">Clan settings</h1>
      </div>

      <section className="space-y-4 rounded-xl border border-border bg-brand-surface p-5">
        <h2 className="font-display text-lg text-brand-textPrimary">General</h2>

        <Field label="Image">
          <ImageUploadField
            currentUrl={imageUrl}
            onUpload={handleUpload}
            onClear={handleClearImage}
            shape="square"
            size={96}
            emptyLabel="Upload image"
          />
        </Field>

        <Field label="Name">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={60}
            className={inputCls}
          />
        </Field>

        <Field label="Description">
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={4}
            maxLength={500}
            className={`${inputCls} resize-y`}
          />
        </Field>

        <Field label="Visibility">
          <select
            value={visibility}
            onChange={(e) => setVisibility(e.target.value as ClanVisibility)}
            className={inputCls}
          >
            <option value="PUBLIC">Public — any VIP can join</option>
            <option value="INVITE_ONLY">Invite only</option>
          </select>
        </Field>

        {error && <p className="text-sm text-brand-danger">{error}</p>}

        <div className="flex gap-3">
          <Button onClick={onSave} disabled={saving || imageBusy}>
            {saving ? 'Saving…' : 'Save and close'}
          </Button>
        </div>
      </section>

      {role === 'OWNER' && (
        <section className="space-y-3 rounded-xl border border-border bg-brand-surface p-5">
          <h2 className="font-display text-lg text-brand-textPrimary">Transfer ownership</h2>
          <p className="text-sm text-brand-textSecondary">
            Pass the OWNER role to another member. You'll become an admin.
          </p>
          <ul className="flex flex-col divide-y divide-border">
            {members
              .filter((m) => m.role !== 'OWNER')
              .map((m) => (
                <li key={m.userId} className="flex items-center gap-3 py-2">
                  <span className="flex-1 text-sm text-brand-textPrimary">
                    @{m.username}{' '}
                    <span className="text-xs uppercase tracking-wide text-brand-textSecondary">
                      {m.role}
                    </span>
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void onTransfer(m.userId, m.username)}
                  >
                    Transfer
                  </Button>
                </li>
              ))}
            {members.length <= 1 && (
              <li className="py-2 text-sm text-brand-textSecondary">
                No other members to transfer to.
              </li>
            )}
          </ul>
        </section>
      )}

      {role === 'OWNER' && (
        <section className="space-y-3 rounded-xl border border-brand-danger/30 bg-brand-surface p-5">
          <h2 className="font-display text-lg text-brand-danger">Danger zone</h2>
          <p className="text-sm text-brand-textSecondary">
            Disbanding auto-sells every member's clan-stock holdings and closes the clan.
          </p>
          <Button variant="destructive" onClick={onDisband}>
            Disband clan
          </Button>
        </section>
      )}
    </main>
  );
}

const inputCls =
  'w-full rounded-lg border border-border bg-brand-surfaceElevated px-3 py-2 text-sm text-brand-textPrimary placeholder:text-brand-textSecondary focus:border-brand-lime focus:outline-none';

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium text-brand-textPrimary">{label}</span>
      {children}
    </div>
  );
}

function errMessage(err: ApiError): string {
  const body = err.body as Record<string, unknown> | null;
  if (body && 'error' in body) {
    const code = String(body.error ?? '');
    if (code === 'clan_invalid' && typeof body.message === 'string') return String(body.message);
    if (code === 'clan_role_required') return "You don't have permission for that action.";
    if (code === 'image_invalid') return 'Image rejected. Try a smaller PNG/JPG.';
    return code.replace(/_/g, ' ');
  }
  return `HTTP ${err.status}`;
}
