import { supabase } from './client';
import { routeAfterCallback } from '@/lib/auth/routeAfterCallback';

export interface SignUpResult {
  success: boolean;
  error?: string;
}

export type AuthStatus = 'signed-in' | 'signed-out' | 'unreachable';

export const SERVER_UNREACHABLE_MESSAGE = 'אין חיבור לשרת. נסו שוב בעוד רגע.';
export const EMAIL_RATE_LIMIT_MESSAGE = 'נשלחו יותר מדי מיילים בשעה האחרונה. נסו שוב מאוחר יותר.';
export const INVALID_CODE_MESSAGE = 'הקוד שגוי או שפג תוקפו. בדקו את הקוד במייל האחרון ונסו שוב.';
export const TOO_MANY_ATTEMPTS_MESSAGE = 'יותר מדי ניסיונות. חכו כמה דקות ונסו שוב.';
export const LOGIN_FAILED_MESSAGE = 'לא הצלחנו להתחבר. נסו שוב.';

type AuthErrorLike = { name?: string; status?: number; code?: string } | null | undefined;

const AUTH_CHECK_TIMEOUT_MS = 10_000;

// Supabase reports "could not reach the auth server" in several shapes:
// a network failure (Safari: "Load failed") arrives as AuthRetryableFetchError,
// and an HTML error page from Cloudflare (e.g. 526) arrives as AuthUnknownError.
// None of these mean the user is signed out.
function isUnreachableError(error: AuthErrorLike): boolean {
  if (!error) return false;
  if (error.name === 'AuthRetryableFetchError' || error.name === 'AuthUnknownError') return true;
  return typeof error.status === 'number' && error.status >= 500;
}

export async function checkAuthStatus(timeoutMs: number = AUTH_CHECK_TIMEOUT_MS): Promise<AuthStatus> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<AuthStatus>((resolve) => {
    timer = setTimeout(() => resolve('unreachable'), timeoutMs);
  });

  const check = (async (): Promise<AuthStatus> => {
    try {
      const { data, error } = await supabase.auth.getUser();
      if (data?.user) return 'signed-in';
      return isUnreachableError(error) ? 'unreachable' : 'signed-out';
    } catch {
      return 'unreachable';
    }
  })();

  try {
    return await Promise.race([check, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export async function signUpWithEmail(email: string, inviteToken?: string): Promise<SignUpResult> {
  try {
    const callbackUrl = inviteToken
      ? `${process.env.NEXT_PUBLIC_APP_URL}/auth/callback?invite=${encodeURIComponent(inviteToken)}`
      : `${process.env.NEXT_PUBLIC_APP_URL}/auth/callback`;

    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        emailRedirectTo: callbackUrl,
        shouldCreateUser: true,
      },
    });

    if (error) {
      let message = error.message;
      if (isUnreachableError(error)) message = SERVER_UNREACHABLE_MESSAGE;
      else if (error.code === 'over_email_send_rate_limit') message = EMAIL_RATE_LIMIT_MESSAGE;
      return { success: false, error: message };
    }

    return { success: true };
  } catch {
    return { success: false, error: SERVER_UNREACHABLE_MESSAGE };
  }
}

export interface CodeLoginResult {
  success: boolean;
  userId?: string;
  error?: string;
}

// The emailed link only works in the browser that requested it (PKCE), and an
// iPhone home-screen app does not share storage with Safari, where mail links
// open. Typing the emailed code creates the session inside the app itself.
export async function verifyEmailCode(email: string, code: string): Promise<CodeLoginResult> {
  const token = code.replace(/\s/g, '');
  if (!/^\d{6,10}$/.test(token)) return { success: false, error: INVALID_CODE_MESSAGE };

  try {
    const { data, error } = await supabase.auth.verifyOtp({ email, token, type: 'email' });
    if (error) {
      if (isUnreachableError(error)) return { success: false, error: SERVER_UNREACHABLE_MESSAGE };
      if (error.status === 429) return { success: false, error: TOO_MANY_ATTEMPTS_MESSAGE };
      if (error.code === 'otp_expired' || error.status === 403) return { success: false, error: INVALID_CODE_MESSAGE };
      return { success: false, error: LOGIN_FAILED_MESSAGE };
    }
    if (!data.user) return { success: false, error: LOGIN_FAILED_MESSAGE };
    return { success: true, userId: data.user.id };
  } catch {
    return { success: false, error: SERVER_UNREACHABLE_MESSAGE };
  }
}

export async function destinationAfterLogin(userId: string, inviteToken: string | null): Promise<string> {
  const { data: profile } = await supabase.from('users').select('id').eq('id', userId).maybeSingle();
  const decision = routeAfterCallback({ hasUser: true, hasProfile: !!profile, pendingInviteToken: inviteToken });
  switch (decision.kind) {
    case 'invite':
      return `/invite/${encodeURIComponent(decision.token)}`;
    case 'name':
      return '/auth/name';
    case 'lists':
      return '/lists';
    default:
      return '/auth/signup';
  }
}

export async function verifyMagicLink(token: string): Promise<SignUpResult> {
  try {
    const { error } = await supabase.auth.verifyOtp({
      token_hash: token,
      type: 'email',
    });

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (e) {
    return { success: false, error: String(e) };
  }
}

export async function createUserProfile(userId: string, email: string, name: string, householdId: string) {
  try {
    const { data, error } = await supabase
      .from('users')
      .insert({
        id: userId,
        email,
        name,
        household_id: householdId,
      })
      .select()
      .single();

    if (error) {
      console.error('createUserProfile error:', error);
      return { success: false, error: error.message };
    }

    return { success: true, data };
  } catch (e) {
    console.error('createUserProfile exception:', e);
    return { success: false, error: String(e) };
  }
}

export async function getUserHousehold(userId: string) {
  try {
    const { data, error } = await supabase
      .from('users')
      .select('household_id')
      .eq('id', userId)
      .single();

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true, householdId: data?.household_id };
  } catch (e) {
    return { success: false, error: String(e) };
  }
}

export async function createHousehold() {
  try {
    const { data, error } = await supabase
      .from('households')
      .insert({})
      .select()
      .single();

    if (error) {
      console.error('createHousehold error:', error);
      return { success: false, error: error.message };
    }

    return { success: true, householdId: data?.id };
  } catch (e) {
    console.error('createHousehold exception:', e);
    return { success: false, error: String(e) };
  }
}
