import React from 'react';
import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import SignUpPage from '../page';

const mock = vi.hoisted(() => {
  const replace = vi.fn();
  return {
    replace,
    router: { replace, push: vi.fn() },
    params: new URLSearchParams(),
    signUpWithEmail: vi.fn(),
    verifyEmailCode: vi.fn(),
    destinationAfterLogin: vi.fn(),
  };
});
vi.mock('next/navigation', () => ({ useRouter: () => mock.router, useSearchParams: () => mock.params }));
vi.mock('@/lib/supabase/auth', () => ({
  signUpWithEmail: mock.signUpWithEmail,
  verifyEmailCode: mock.verifyEmailCode,
  destinationAfterLogin: mock.destinationAfterLogin,
}));

beforeEach(() => {
  vi.resetAllMocks();
  mock.params = new URLSearchParams();
});
afterEach(() => { cleanup(); });

async function requestCode(email = 'a@b.co') {
  mock.signUpWithEmail.mockResolvedValueOnce({ success: true });
  render(<SignUpPage />);
  fireEvent.change(screen.getByLabelText('כתובת דוא״ל'), { target: { value: email } });
  fireEvent.click(screen.getByRole('button', { name: 'שלח קוד התחברות' }));
  return screen.findByLabelText('קוד מהמייל');
}

describe('sign-up with an emailed code', () => {
  it('after sending, asks for the code from the email', async () => {
    const input = await requestCode();
    expect(input).toHaveAttribute('autocomplete', 'one-time-code');
    expect(input).toHaveAttribute('inputmode', 'numeric');
    expect(screen.getByText(/שלחנו קוד התחברות לכתובת/)).toBeInTheDocument();
  });

  it('logs in with the code and goes where the app decides', async () => {
    const input = await requestCode();
    mock.verifyEmailCode.mockResolvedValueOnce({ success: true, userId: 'u1' });
    mock.destinationAfterLogin.mockResolvedValueOnce('/lists');
    fireEvent.change(input, { target: { value: '12345678' } });
    fireEvent.click(screen.getByRole('button', { name: 'התחברות' }));
    await waitFor(() => expect(mock.replace).toHaveBeenCalledWith('/lists'));
    expect(mock.verifyEmailCode).toHaveBeenCalledWith('a@b.co', '12345678');
    expect(mock.destinationAfterLogin).toHaveBeenCalledWith('u1', null);
  });

  it('passes a pending invite through to the destination', async () => {
    mock.params = new URLSearchParams('invite=tok');
    const input = await requestCode();
    mock.verifyEmailCode.mockResolvedValueOnce({ success: true, userId: 'u1' });
    mock.destinationAfterLogin.mockResolvedValueOnce('/invite/tok');
    fireEvent.change(input, { target: { value: '12345678' } });
    fireEvent.click(screen.getByRole('button', { name: 'התחברות' }));
    await waitFor(() => expect(mock.destinationAfterLogin).toHaveBeenCalledWith('u1', 'tok'));
  });

  it('shows the Hebrew error and stays on the code step when the code is wrong', async () => {
    const input = await requestCode();
    mock.verifyEmailCode.mockResolvedValueOnce({ success: false, error: 'הקוד שגוי' });
    fireEvent.change(input, { target: { value: '00000000' } });
    fireEvent.click(screen.getByRole('button', { name: 'התחברות' }));
    expect(await screen.findByText('הקוד שגוי')).toBeInTheDocument();
    expect(screen.getByLabelText('קוד מהמייל')).toBeInTheDocument();
    expect(mock.replace).not.toHaveBeenCalled();
  });

  it('explains in Hebrew when a login link failed in this app instead of silently starting over', async () => {
    mock.params = new URLSearchParams('error=PKCE%20code%20verifier%20not%20found%20in%20storage');
    render(<SignUpPage />);
    expect(screen.getByText('הקישור מהמייל לא עובד באפליקציה הזו. בקשו קוד והקלידו אותו כאן.')).toBeInTheDocument();
    expect(screen.queryByText(/PKCE/)).not.toBeInTheDocument();
  });
});
