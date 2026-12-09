import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { outageSafeFetch } from '@/lib/supabase/outage-safe-fetch';

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
      global: { fetch: outageSafeFetch() },
    }
  );

  // Touching getUser() forces the SDK to refresh the session token if needed
  // and write the rotated tokens back to cookies on the response.
  // During an Auth outage the SDK retries with backoff for ~30s; don't hold the
  // page for that. On timeout the cookies are left as they are.
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    supabase.auth.getUser().catch(() => undefined),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, AUTH_REFRESH_BUDGET_MS);
    }),
  ]);
  clearTimeout(timer);

  return response;
}

export const AUTH_REFRESH_BUDGET_MS = 3_000;

export const config = {
  matcher: [
    // Run on everything except static assets and Next internals.
    '/((?!_next/static|_next/image|favicon.ico|icon.png|apple-icon.png|manifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
