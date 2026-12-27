import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import MusePage from '../page';

const mock = vi.hoisted(() => {
  const push = vi.fn();
  return { push, router: { push }, user: vi.fn(), get: vi.fn(), create: vi.fn(), disconnect: vi.fn(), copy: vi.fn() };
});
vi.mock('next/navigation', () => ({ useRouter: () => mock.router }));
vi.mock('@/lib/supabase/client', () => ({ getCurrentUser: mock.user }));
vi.mock('@/lib/supabase/muse', () => ({ getMuseConnection: mock.get, createMuseKey: mock.create, disconnectMuse: mock.disconnect }));

beforeEach(() => {
  vi.resetAllMocks();
  mock.user.mockResolvedValue({ id: 'u1' });
  mock.get.mockResolvedValue(null);
  mock.create.mockResolvedValue('muse_secret');
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: mock.copy } });
});
afterEach(() => cleanup());

it('creates a key and keeps it out of the message meant for the chat', async () => {
  render(<MusePage />);
  fireEvent.click(await screen.findByRole('button', { name: 'יצירת מפתח חיבור' }));
  expect(await screen.findByText('muse_secret')).toHaveAttribute('dir', 'ltr');
  fireEvent.click(screen.getByRole('button', { name: 'העתקת ההודעה' }));
  await screen.findByRole('button', { name: 'הועתק' });
  expect(mock.copy.mock.calls[0][0]).toContain('/api/muse/openapi.json');
  expect(mock.copy.mock.calls[0][0]).not.toContain('muse_secret');
  fireEvent.click(screen.getByRole('button', { name: 'העתקת המפתח' }));
  await waitFor(() => expect(mock.copy).toHaveBeenLastCalledWith('muse_secret'));
});
it('disconnects only after a second tap', async () => {
  mock.get.mockResolvedValue({ created_at: '2026-12-27T10:00:00Z', last_used_at: '2026-12-27T11:00:00Z' });
  render(<MusePage />);
  fireEvent.click(await screen.findByRole('button', { name: 'ניתוק Muse' }));
  expect(screen.getByRole('status')).toHaveTextContent('Muse מחובר');
  expect(mock.disconnect).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'לנתק? לחצו שוב לאישור' }));
  expect(await screen.findByRole('button', { name: 'יצירת מפתח חיבור' })).toBeInTheDocument();
  expect(mock.disconnect).toHaveBeenCalledWith('u1');
});
it('shows a failure and keeps the connection when disconnecting fails', async () => {
  mock.get.mockResolvedValue({ created_at: '2026-12-27T10:00:00Z', last_used_at: null });
  mock.disconnect.mockRejectedValue(new Error('offline'));
  render(<MusePage />);
  fireEvent.click(await screen.findByRole('button', { name: 'ניתוק Muse' }));
  fireEvent.click(screen.getByRole('button', { name: 'לנתק? לחצו שוב לאישור' }));
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'ניתוק Muse' })).toBeEnabled();
});
it('does not offer a new key when the current state cannot be read', async () => {
  mock.get.mockRejectedValue(new Error('offline'));
  render(<MusePage />);
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'יצירת מפתח חיבור' })).toBeNull();
});
it('sends a signed-out visitor to sign-up', async () => {
  mock.user.mockResolvedValue(null);
  render(<MusePage />);
  await waitFor(() => expect(mock.push).toHaveBeenCalledWith('/auth/signup'));
});
