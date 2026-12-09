// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { AuthClient } from '@supabase/auth-js';
import { outageSafeFetch } from '../outage-safe-fetch';

const AUTH_URL = 'https://example.supabase.co/auth/v1';
const STORAGE_KEY = 'sb-test-auth-token';

const cloudflare526 = () =>
  new Response('<!DOCTYPE html><title>526: Invalid SSL certificate</title>', {
    status: 526,
    headers: { 'content-type': 'text/html' },
  });

describe('outageSafeFetch', () => {
  it('turns an auth 5xx the library does not know (526) into 503', async () => {
    const base = vi.fn().mockResolvedValue(cloudflare526());
    const res = await outageSafeFetch(base)(`${AUTH_URL}/token?grant_type=refresh_token`);
    expect(res.status).toBe(503);
  });

  it('leaves non-auth requests alone', async () => {
    const base = vi.fn().mockResolvedValue(cloudflare526());
    const res = await outageSafeFetch(base)('https://example.supabase.co/rest/v1/lists');
    expect(res.status).toBe(526);
  });

  it('leaves successful and 4xx auth responses alone', async () => {
    const ok = new Response('{}', { status: 200 });
    const bad = new Response('{"code":"refresh_token_not_found"}', { status: 400 });
    expect((await outageSafeFetch(vi.fn().mockResolvedValue(ok))(`${AUTH_URL}/user`)).status).toBe(200);
    expect((await outageSafeFetch(vi.fn().mockResolvedValue(bad))(`${AUTH_URL}/token`)).status).toBe(400);
  });

  it('accepts a Request object as input', async () => {
    const base = vi.fn().mockResolvedValue(cloudflare526());
    const res = await outageSafeFetch(base)(new Request(`${AUTH_URL}/user`));
    expect(res.status).toBe(503);
  });
});

describe('saved login during an auth outage (real Supabase auth client)', () => {
  function makeClient(fetchImpl: typeof fetch) {
    const store = new Map<string, string>();
    const now = Math.floor(Date.now() / 1000);
    store.set(
      STORAGE_KEY,
      JSON.stringify({
        access_token: 'expired-access-token',
        refresh_token: 'valid-refresh-token',
        token_type: 'bearer',
        expires_in: 3600,
        expires_at: now - 60,
        user: { id: 'u1', aud: 'authenticated', role: 'authenticated', email: 'a@b.co' },
      }),
    );
    const client = new AuthClient({
      url: AUTH_URL,
      headers: { apikey: 'test' },
      storageKey: STORAGE_KEY,
      storage: {
        getItem: (k) => store.get(k) ?? null,
        setItem: (k, v) => { store.set(k, v); },
        removeItem: (k) => { store.delete(k); },
      },
      autoRefreshToken: false,
      persistSession: true,
      detectSessionInUrl: false,
      lock: async (_name, _timeout, fn) => fn(),
      fetch: fetchImpl,
    });
    return { client, store };
  }

  it('without the fix, a 526 during token refresh erases the saved login (the 2026-12-09 bug)', async () => {
    const { client, store } = makeClient(vi.fn().mockImplementation(async () => cloudflare526()));
    await client.getUser();
    expect(store.has(STORAGE_KEY)).toBe(false);
  });

  it('with the fix, the saved login survives a 526 during token refresh', async () => {
    const base = vi.fn().mockImplementation(async () => cloudflare526());
    const { client, store } = makeClient(outageSafeFetch(base));
    // The library retries temporary errors with backoff for ~30s; fast-forward it.
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
    try {
      const pending = client.getUser();
      await vi.advanceTimersByTimeAsync(60_000);
      const { data, error } = await pending;
      expect(data.user).toBeNull();
      expect(error?.name).toBe('AuthRetryableFetchError');
      expect(store.has(STORAGE_KEY)).toBe(true);
      expect(base.mock.calls.length).toBeGreaterThan(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
