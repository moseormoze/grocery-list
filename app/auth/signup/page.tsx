'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { signUpWithEmail, verifyEmailCode, destinationAfterLogin } from '@/lib/supabase/auth';

const LINK_FAILED_MESSAGE = 'הקישור מהמייל לא עובד באפליקציה הזו. בקשו קוד והקלידו אותו כאן.';

function SignUpFallback() {
  return (
    <div className="min-h-screen bg-cream flex items-center justify-center">
      <div className="text-ink-70 font-medium">טוען...</div>
    </div>
  );
}

function ErrorBox({ message }: { message: string }) {
  return (
    <div role="alert" className="px-4 py-3 bg-danger/10 text-danger rounded-lg text-sm font-medium border border-danger/20">
      {message}
    </div>
  );
}

function SignUpInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const inviteToken = searchParams?.get('invite') ?? null;
  const linkFailed = !!searchParams?.get('error');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(linkFailed ? LINK_FAILED_MESSAGE : null);
  const [sent, setSent] = useState(false);

  const validateEmail = (e: string): boolean => {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!email.trim()) {
      setError('כתובת דוא״ל נדרשת');
      return;
    }

    if (!validateEmail(email)) {
      setError('כתובת דוא״ל לא תקינה');
      return;
    }

    setLoading(true);
    const result = await signUpWithEmail(email, inviteToken ?? undefined);
    setLoading(false);

    if (!result.success) {
      setError(result.error || 'שגיאה בשליחת קוד');
      return;
    }

    setSent(true);
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    const result = await verifyEmailCode(email, code);
    if (!result.success || !result.userId) {
      setError(result.error || 'לא הצלחנו להתחבר. נסו שוב.');
      setLoading(false);
      return;
    }

    router.replace(await destinationAfterLogin(result.userId, inviteToken));
  };

  if (sent) {
    return (
      <div className="min-h-screen bg-cream flex flex-col items-center justify-center px-6 py-8">
        <div className="w-full max-w-sm flex flex-col gap-8">
          <div className="flex flex-col items-center gap-3 text-center">
            <div className="w-24 h-24 rounded-full bg-accent-bg flex items-center justify-center text-4xl">📬</div>
            <h2 className="text-2xl font-bold">בדקו את המייל</h2>
            <p className="text-sm text-ink-70 leading-relaxed">
              שלחנו קוד התחברות לכתובת <span className="ltr font-bold">{email}</span>
            </p>
          </div>

          <form onSubmit={handleVerify} className="flex flex-col gap-5">
            <div className="flex flex-col gap-2">
              <label htmlFor="email-code" className="text-xs font-bold text-ink-70">קוד מהמייל</label>
              <input
                id="email-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={12}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                dir="ltr"
                disabled={loading}
                className="input text-center text-2xl tracking-[0.3em]"
              />
            </div>

            {error && <ErrorBox message={error} />}

            <button type="submit" disabled={loading} className="btn btn-accent w-full">
              {loading ? 'מתחבר...' : 'התחברות'}
            </button>
          </form>

          <button
            type="button"
            onClick={() => {
              setSent(false);
              setCode('');
              setError(null);
            }}
            className="btn btn-soft"
          >
            שליחה לכתובת אחרת
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-cream flex flex-col items-center justify-center px-6 py-8">
      <div className="w-full max-w-sm flex flex-col gap-8">
        <div className="flex flex-col gap-2 text-center">
          <div className="text-5xl">📝</div>
          <h1 className="text-3xl font-bold">ברוכים הבאים</h1>
          <p className="text-sm text-ink-70">בואו נתחיל עם רשימת קניות משותפת</p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <label htmlFor="signup-email" className="text-xs font-bold text-ink-70">כתובת דוא״ל</label>
            <input
              id="signup-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              dir="auto"
              disabled={loading}
              className="input"
            />
          </div>

          {error && <ErrorBox message={error} />}

          <button
            type="submit"
            disabled={loading}
            className="btn btn-accent w-full"
          >
            {loading ? 'שולח...' : 'שלח קוד התחברות'}
          </button>
        </form>

        <div className="text-center text-xs text-ink-70">
          <p>נראה שאתה חדש בכאן? אנחנו ניצור לך חשבון.</p>
        </div>
      </div>
    </div>
  );
}

export default function SignUpPage() {
  return (
    <Suspense fallback={<SignUpFallback />}>
      <SignUpInner />
    </Suspense>
  );
}
