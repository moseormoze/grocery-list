import { supabase } from './client';

export interface SignUpResult {
  success: boolean;
  error?: string;
}

export type AuthStatus = 'signed-in' | 'signed-out' | 'unreachable';

export const SERVER_UNREACHABLE_MESSAGE = 'אין חיבור לשרת. נסו שוב בעוד רגע.';

const AUTH_CHECK_TIMEOUT_MS = 10_000;

// Supabase reports "could not reach the auth server" in several shapes:
// a network failure (Safari: "Load failed") arrives as AuthRetryableFetchError,
// and an HTML error page from Cloudflare (e.g. 526) arrives as AuthUnknownError.
// None of these mean the user is signed out.
function isUnreachableError(error: { name?: string; status?: number } | null | undefined): boolean {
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
      return {
        success: false,
        error: isUnreachableError(error) ? SERVER_UNREACHABLE_MESSAGE : error.message,
      };
    }

    return { success: true };
  } catch {
    return { success: false, error: SERVER_UNREACHABLE_MESSAGE };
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
