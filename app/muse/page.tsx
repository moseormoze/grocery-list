'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronRight, Loader2 } from 'lucide-react';
import { useTranslations } from '@/lib/i18n';
import { getCurrentUser } from '@/lib/supabase/client';
import { createMuseKey, disconnectMuse, getMuseConnection, type MuseConnection } from '@/lib/supabase/muse';

export default function MusePage() {
  const router = useRouter();
  const { t } = useTranslations();
  const [userId, setUserId] = useState<string | null>(null);
  const [connection, setConnection] = useState<MuseConnection | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'busy' | 'unavailable'>('loading');
  const [failed, setFailed] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [copied, setCopied] = useState<'message' | 'key' | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const user = await getCurrentUser();
        if (!user) { router.push('/auth/signup'); return; }
        const current = await getMuseConnection();
        if (!active) return;
        setUserId(user.id);
        setConnection(current);
        setStatus('ready');
      } catch {
        if (active) setStatus('unavailable');
      }
    };
    load();
    return () => { active = false; clearTimeout(copyTimer.current); };
  }, [router]);

  const run = async (action: () => Promise<void>) => {
    setStatus('busy');
    setFailed(false);
    try { await action(); } catch { setFailed(true); }
    setStatus('ready');
  };

  const create = () => run(async () => {
    setKey(await createMuseKey());
    setConnection({ created_at: new Date().toISOString(), last_used_at: null });
  });

  const disconnect = () => {
    if (!confirming) { setConfirming(true); return; }
    setConfirming(false);
    run(async () => {
      if (!userId) return;
      await disconnectMuse(userId);
      setKey(null);
      setConnection(null);
    });
  };

  const copy = async (kind: 'message' | 'key', text: string) => {
    setFailed(false);
    try { await navigator.clipboard.writeText(text); } catch { setFailed(true); return; }
    setCopied(kind);
    clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopied(null), 2000);
  };

  if (status === 'loading') {
    return <div className="min-h-screen bg-cream flex items-center justify-center text-ink-70">{t('muse.loading')}</div>;
  }

  const busy = status === 'busy';
  const message = t('muse.message', { url: `${window.location.origin}/api/muse/openapi.json` });

  return (
    <main className="min-h-screen bg-cream px-6 pt-5 pb-12">
      <div className="mx-auto w-full max-w-md flex flex-col gap-5">
        <button className="icon-btn -ms-3" aria-label={t('muse.back')} onClick={() => router.push('/lists')}>
          <ChevronRight size={22} />
        </button>
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-bold leading-tight">{t('muse.title')}</h1>
          {!connection && <p className="text-base text-ink-70 leading-relaxed">{t('muse.description')}</p>}
        </div>

        {(failed || status === 'unavailable') && (
          <div role="alert" className="rounded-xl bg-errorBg px-4 py-3 text-sm font-medium text-danger">{t('muse.error')}</div>
        )}

        {key && (
          <>
            <section className="bg-surface rounded-xl border border-ink-06 p-4 flex flex-col gap-3">
              <h2 className="text-base font-bold">{t('muse.stepMessage')}</h2>
              <p className="text-sm text-ink-70 leading-relaxed whitespace-pre-line break-words">{message}</p>
              <button className="btn btn-accent w-full" onClick={() => copy('message', message)}>
                {t(copied === 'message' ? 'muse.copied' : 'muse.copyMessage')}
              </button>
            </section>
            <section className="bg-surface rounded-xl border border-ink-06 p-4 flex flex-col gap-3">
              <h2 className="text-base font-bold">{t('muse.stepKey')}</h2>
              <code dir="ltr" className="text-sm font-mono break-all bg-ink-06 rounded-xl p-3">{key}</code>
              <p className="text-sm text-ink-70">{t('muse.keyWarning')}</p>
              <button className="btn btn-accent w-full" onClick={() => copy('key', key)}>
                {t(copied === 'key' ? 'muse.copied' : 'muse.copyKey')}
              </button>
            </section>
          </>
        )}

        {connection && !key && (
          <div role="status" className="bg-surface rounded-xl border border-ink-06 p-4 flex flex-col gap-1">
            <p className="text-base font-bold">
              {connection.last_used_at
                ? t('muse.connected', { date: new Date(connection.last_used_at).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' }) })
                : t('muse.waiting')}
            </p>
            <p className="text-sm text-ink-70">{t('muse.lostKey')}</p>
          </div>
        )}

        <ul className="flex flex-col gap-2 text-sm text-ink-70 leading-relaxed">
          <li>{t('muse.permissions')}</li>
          <li>{t('muse.personal')}</li>
          <li>{t('muse.privacy')}</li>
        </ul>

        {status !== 'unavailable' && (connection ? (
          <button className="btn btn-soft w-full" disabled={busy} onClick={disconnect}>
            {busy && <Loader2 size={16} className="animate-spin" />}
            {t(busy ? 'muse.disconnecting' : confirming ? 'muse.confirmDisconnect' : 'muse.disconnect')}
          </button>
        ) : (
          <button className="btn btn-accent w-full" disabled={busy} onClick={create}>
            {busy && <Loader2 size={16} className="animate-spin" />}
            {t(busy ? 'muse.creating' : 'muse.create')}
          </button>
        ))}
      </div>
    </main>
  );
}
