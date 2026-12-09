import React from 'react';
import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import Home from '../page';

const mock = vi.hoisted(() => {
  const push = vi.fn();
  return { push, router: { push }, checkAuthStatus: vi.fn() };
});
// Next's app router returns the same instance on every render; mirror that.
vi.mock('next/navigation', () => ({ useRouter: () => mock.router }));
vi.mock('@/lib/supabase/auth', () => ({ checkAuthStatus: mock.checkAuthStatus }));

beforeEach(() => { vi.resetAllMocks(); });
afterEach(() => cleanup());

describe('Home page auth check', () => {
  it('sends a signed-in user to the lists', async () => {
    mock.checkAuthStatus.mockResolvedValueOnce('signed-in');
    render(<Home />);
    await waitFor(() => expect(mock.push).toHaveBeenCalledWith('/lists'));
  });

  it('sends a signed-out user to sign-up', async () => {
    mock.checkAuthStatus.mockResolvedValueOnce('signed-out');
    render(<Home />);
    await waitFor(() => expect(mock.push).toHaveBeenCalledWith('/auth/signup'));
  });

  it('stays put and explains in Hebrew when the server is unreachable', async () => {
    mock.checkAuthStatus.mockResolvedValueOnce('unreachable');
    render(<Home />);
    expect(await screen.findByText('אין חיבור לשרת')).toBeInTheDocument();
    expect(screen.getByText('לא צריך להתחבר מחדש. נסו שוב בעוד רגע.')).toBeInTheDocument();
    expect(mock.push).not.toHaveBeenCalled();
  });

  it('retries the check when the user taps "נסו שוב"', async () => {
    mock.checkAuthStatus.mockResolvedValueOnce('unreachable').mockResolvedValueOnce('signed-in');
    render(<Home />);
    fireEvent.click(await screen.findByRole('button', { name: 'נסו שוב' }));
    await waitFor(() => expect(mock.push).toHaveBeenCalledWith('/lists'));
    expect(mock.checkAuthStatus).toHaveBeenCalledTimes(2);
  });
});
