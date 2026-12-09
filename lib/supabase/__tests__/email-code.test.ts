import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  signUpWithEmail,
  verifyEmailCode,
  destinationAfterLogin,
  EMAIL_RATE_LIMIT_MESSAGE,
  INVALID_CODE_MESSAGE,
  TOO_MANY_ATTEMPTS_MESSAGE,
  SERVER_UNREACHABLE_MESSAGE,
} from '../auth';
import * as client from '../client';

const db = vi.hoisted(() => ({ maybeSingle: vi.fn() }));

vi.mock('../client', () => ({
  supabase: {
    auth: { signInWithOtp: vi.fn(), verifyOtp: vi.fn(), getUser: vi.fn() },
    from: vi.fn(() => ({ select: () => ({ eq: () => ({ maybeSingle: db.maybeSingle }) }) })),
  },
}));

const auth = (client.supabase as unknown as {
  auth: { signInWithOtp: ReturnType<typeof vi.fn>; verifyOtp: ReturnType<typeof vi.fn> };
}).auth;

function authError(name: string, message: string, status: number, code?: string) {
  return Object.assign(new Error(message), { name, status, code, __isAuthError: true });
}

beforeEach(() => { vi.clearAllMocks(); });

describe('signUpWithEmail rate limit', () => {
  it('shows Hebrew instead of "email rate limit exceeded"', async () => {
    auth.signInWithOtp.mockResolvedValueOnce({
      error: authError('AuthApiError', 'email rate limit exceeded', 429, 'over_email_send_rate_limit'),
    });
    expect(await signUpWithEmail('a@b.co')).toEqual({ success: false, error: EMAIL_RATE_LIMIT_MESSAGE });
  });
});

describe('verifyEmailCode', () => {
  it('verifies the code typed in the app and returns the user', async () => {
    auth.verifyOtp.mockResolvedValueOnce({ data: { user: { id: 'u1' }, session: {} }, error: null });
    const result = await verifyEmailCode('a@b.co', ' 1234 5678 ');
    expect(auth.verifyOtp).toHaveBeenCalledWith({ email: 'a@b.co', token: '12345678', type: 'email' });
    expect(result).toEqual({ success: true, userId: 'u1' });
  });

  it('explains a wrong or expired code in Hebrew', async () => {
    auth.verifyOtp.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: authError('AuthApiError', 'Token has expired or is invalid', 403, 'otp_expired'),
    });
    expect(await verifyEmailCode('a@b.co', '00000000')).toEqual({ success: false, error: INVALID_CODE_MESSAGE });
  });

  it('explains too many attempts in Hebrew', async () => {
    auth.verifyOtp.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: authError('AuthApiError', 'Request rate limit reached', 429, 'over_request_rate_limit'),
    });
    expect(await verifyEmailCode('a@b.co', '12345678')).toEqual({ success: false, error: TOO_MANY_ATTEMPTS_MESSAGE });
  });

  it('reports an unreachable server in Hebrew', async () => {
    auth.verifyOtp.mockRejectedValueOnce(new TypeError('Load failed'));
    expect(await verifyEmailCode('a@b.co', '12345678')).toEqual({ success: false, error: SERVER_UNREACHABLE_MESSAGE });
  });

  it('rejects input that is not a code without calling Supabase', async () => {
    expect(await verifyEmailCode('a@b.co', 'abc')).toEqual({ success: false, error: INVALID_CODE_MESSAGE });
    expect(auth.verifyOtp).not.toHaveBeenCalled();
  });
});

describe('destinationAfterLogin', () => {
  it('goes to the lists when the user has a profile', async () => {
    db.maybeSingle.mockResolvedValueOnce({ data: { id: 'u1' } });
    expect(await destinationAfterLogin('u1', null)).toBe('/lists');
  });

  it('asks for a name when there is no profile yet', async () => {
    db.maybeSingle.mockResolvedValueOnce({ data: null });
    expect(await destinationAfterLogin('u1', null)).toBe('/auth/name');
  });

  it('continues a pending partner invite first', async () => {
    db.maybeSingle.mockResolvedValueOnce({ data: { id: 'u1' } });
    expect(await destinationAfterLogin('u1', 'tok 1')).toBe('/invite/tok%201');
  });
});
