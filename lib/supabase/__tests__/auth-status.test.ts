import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { checkAuthStatus, signUpWithEmail, SERVER_UNREACHABLE_MESSAGE } from '../auth';
import * as client from '../client';

vi.mock('../client', () => ({
  supabase: {
    auth: {
      signInWithOtp: vi.fn(),
      getUser: vi.fn(),
    },
  },
}));

const auth = (client.supabase as unknown as {
  auth: { getUser: ReturnType<typeof vi.fn>; signInWithOtp: ReturnType<typeof vi.fn> };
}).auth;

function authError(name: string, message: string, status?: number) {
  return Object.assign(new Error(message), { name, status, __isAuthError: true });
}

describe('checkAuthStatus', () => {
  beforeEach(() => { vi.clearAllMocks(); });
  afterEach(() => { vi.useRealTimers(); });

  it('returns signed-in when Supabase returns a user', async () => {
    auth.getUser.mockResolvedValueOnce({ data: { user: { id: 'u1' } }, error: null });
    expect(await checkAuthStatus()).toBe('signed-in');
  });

  it('returns signed-out when there is no session', async () => {
    auth.getUser.mockResolvedValueOnce({
      data: { user: null },
      error: authError('AuthSessionMissingError', 'Auth session missing!', 400),
    });
    expect(await checkAuthStatus()).toBe('signed-out');
  });

  it('returns signed-out when the token is rejected', async () => {
    auth.getUser.mockResolvedValueOnce({
      data: { user: null },
      error: authError('AuthApiError', 'invalid JWT', 403),
    });
    expect(await checkAuthStatus()).toBe('signed-out');
  });

  it('returns unreachable when the browser cannot reach the server (Safari "Load failed")', async () => {
    auth.getUser.mockResolvedValueOnce({
      data: { user: null },
      error: authError('AuthRetryableFetchError', 'Load failed', 0),
    });
    expect(await checkAuthStatus()).toBe('unreachable');
  });

  it('returns unreachable when the server answers with an HTML error page (e.g. Cloudflare 526)', async () => {
    auth.getUser.mockResolvedValueOnce({
      data: { user: null },
      error: authError('AuthUnknownError', 'Unexpected token <'),
    });
    expect(await checkAuthStatus()).toBe('unreachable');
  });

  it('returns unreachable on a 5xx error', async () => {
    auth.getUser.mockResolvedValueOnce({
      data: { user: null },
      error: authError('AuthApiError', 'Internal error', 500),
    });
    expect(await checkAuthStatus()).toBe('unreachable');
  });

  it('returns unreachable when getUser throws', async () => {
    auth.getUser.mockRejectedValueOnce(new TypeError('Load failed'));
    expect(await checkAuthStatus()).toBe('unreachable');
  });

  it('returns unreachable when the server does not answer within the timeout', async () => {
    vi.useFakeTimers();
    auth.getUser.mockReturnValueOnce(new Promise(() => {}));
    const pending = checkAuthStatus(10_000);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await pending).toBe('unreachable');
  });
});

describe('signUpWithEmail when the server is unreachable', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('shows the Hebrew unreachable message instead of "Load failed"', async () => {
    auth.signInWithOtp.mockResolvedValueOnce({
      error: authError('AuthRetryableFetchError', 'Load failed', 0),
    });
    const result = await signUpWithEmail('a@b.co');
    expect(result).toEqual({ success: false, error: SERVER_UNREACHABLE_MESSAGE });
  });

  it('shows the Hebrew unreachable message when the call throws', async () => {
    auth.signInWithOtp.mockRejectedValueOnce(new TypeError('Load failed'));
    const result = await signUpWithEmail('a@b.co');
    expect(result).toEqual({ success: false, error: SERVER_UNREACHABLE_MESSAGE });
  });

  it('keeps ordinary errors as they are', async () => {
    auth.signInWithOtp.mockResolvedValueOnce({
      error: authError('AuthApiError', 'Invalid email', 400),
    });
    const result = await signUpWithEmail('a@b.co');
    expect(result).toEqual({ success: false, error: 'Invalid email' });
  });
});
