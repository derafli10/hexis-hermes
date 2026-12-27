import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import { ThemeProvider } from '../../theme';
import type { SyncProblem } from '../../services/SyncService';
import { SyncStatusBanner } from '../SyncStatusBanner';

jest.mock('expo-font', () => ({
  loadAsync: jest.fn(),
  isLoaded: jest.fn(() => true),
}));

function fakeService(problem: SyncProblem | null) {
  let listener: (p: SyncProblem | null) => void = () => {};
  return {
    subscribe: (next: typeof listener) => {
      listener = next;
      next(problem);
      return () => {};
    },
    syncNow: jest.fn(async () => ({}) as never),
    emit: (p: SyncProblem | null) => listener(p),
  };
}

const show = (service: ReturnType<typeof fakeService>) =>
  render(
    <ThemeProvider>
      <SyncStatusBanner service={service} />
    </ThemeProvider>,
  );

const todayAt = (hour: number, minute: number) => new Date().setHours(hour, minute, 0, 0);

describe('SyncStatusBanner', () => {
  it('shows nothing while sync works', async () => {
    const { queryByTestId } = await show(fakeService(null));
    expect(queryByTestId('sync-status-banner')).toBeNull();
  });

  it('tells how much data is waiting, since when, and what to check', async () => {
    const { getByText } = await show(
      fakeService({ kind: 'unreachable', pending: 12, oldestMs: todayAt(10, 46) }),
    );

    expect(getByText('12 data belum terkirim sejak 10:46')).toBeTruthy();
    expect(getByText(/Tailscale di HP/)).toBeTruthy();
  });

  it('includes the date for older data', async () => {
    const oldestMs = new Date(2026, 0, 5, 9, 7).getTime();
    const { getByText } = await show(fakeService({ kind: 'server', pending: 1, oldestMs }));

    expect(getByText('1 data belum terkirim sejak 5 Jan 09:07')).toBeTruthy();
  });

  it('points to the token when the bridge refuses it', async () => {
    const { getByText } = await show(
      fakeService({ kind: 'unauthorized', pending: 1, oldestMs: todayAt(10, 0) }),
    );
    expect(getByText(/HEXIS_TOKEN/)).toBeTruthy();
  });

  it('retries on press and disappears once sync works', async () => {
    const service = fakeService({ kind: 'unreachable', pending: 1, oldestMs: todayAt(9, 0) });
    const { getByTestId, queryByTestId } = await show(service);

    await fireEvent.press(getByTestId('sync-retry-button'));
    expect(service.syncNow).toHaveBeenCalledTimes(1);

    await act(async () => service.emit(null));
    expect(queryByTestId('sync-status-banner')).toBeNull();
  });
});
