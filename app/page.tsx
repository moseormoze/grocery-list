'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { checkAuthStatus } from '@/lib/supabase/auth';

export default function Home() {
  const router = useRouter();
  const [unreachable, setUnreachable] = useState(false);

  const checkAuth = useCallback(async () => {
    setUnreachable(false);
    const status = await checkAuthStatus();

    if (status === 'signed-in') {
      router.push('/lists');
    } else if (status === 'signed-out') {
      router.push('/auth/signup');
    } else {
      setUnreachable(true);
    }
  }, [router]);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  if (unreachable) {
    return (
      <div className="min-h-screen bg-cream flex flex-col items-center justify-center px-6 py-8">
        <div className="w-full max-w-sm flex flex-col items-center gap-4 text-center" role="alert">
          <div className="text-5xl">📡</div>
          <h1 className="text-2xl font-bold">אין חיבור לשרת</h1>
          <p className="text-sm text-ink-70 leading-relaxed">לא צריך להתחבר מחדש. נסו שוב בעוד רגע.</p>
          <button type="button" onClick={checkAuth} className="btn btn-accent w-full mt-4">
            נסו שוב
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-cream flex items-center justify-center">
      <div className="text-center">טוען...</div>
    </div>
  );
}
