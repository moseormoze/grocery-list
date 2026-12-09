// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';

const ssr = vi.hoisted(() => {
  const fakeClient = (..._args: unknown[]) => ({
    auth: { getUser: async () => ({ data: { user: null } }) },
  });
  return { createBrowserClient: vi.fn(fakeClient), createServerClient: vi.fn(fakeClient) };
});
vi.mock('@supabase/ssr', () => ssr);
vi.mock('next/headers', () => ({ cookies: async () => ({ getAll: () => [], set: vi.fn() }) }));

async function expectOutageSafe(options: unknown) {
  const fetchOption = (options as { global?: { fetch?: typeof fetch } })?.global?.fetch;
  expect(fetchOption).toBeTypeOf('function');
  const original = globalThis.fetch;
  globalThis.fetch = vi.fn(async () => new Response('<html>526</html>', { status: 526 })) as typeof fetch;
  try {
    const res = await fetchOption!('https://x.supabase.co/auth/v1/token');
    expect(res.status).toBe(503);
  } finally {
    globalThis.fetch = original;
  }
}

describe('every Supabase client keeps the login during an auth outage', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://x.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon';
  });

  it('browser client', async () => {
    await import('../client');
    await expectOutageSafe(ssr.createBrowserClient.mock.calls[0]?.[2]);
  });

  it('server client', async () => {
    const { createServerSupabase } = await import('../server');
    await createServerSupabase();
    await expectOutageSafe(ssr.createServerClient.mock.calls[0]?.[2]);
  });

  it('middleware does not hold the page while Supabase keeps retrying', async () => {
    ssr.createServerClient.mockImplementationOnce(() => ({
      auth: { getUser: () => new Promise<never>(() => {}) },
    }));
    const { NextRequest } = await import('next/server');
    const { middleware, AUTH_REFRESH_BUDGET_MS } = await import('../../../middleware');
    vi.useFakeTimers();
    try {
      const pending = middleware(new NextRequest('https://app.test/lists'));
      await vi.advanceTimersByTimeAsync(AUTH_REFRESH_BUDGET_MS);
      const response = await pending;
      expect(response.status).toBe(200);
      expect(response.headers.get('set-cookie')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('middleware', async () => {
    const { NextRequest } = await import('next/server');
    const { middleware } = await import('../../../middleware');
    await middleware(new NextRequest('https://app.test/lists'));
    await expectOutageSafe(ssr.createServerClient.mock.calls[0]?.[2]);
  });
});
