jest.mock('react-native-mmkv', () => {
  const store = new Map<string, string>();
  return {
    createMMKV: () => ({
      getString: (k: string) => store.get(k),
      set: (k: string, v: string) => {
        store.set(k, v);
      },
      remove: (k: string) => {
        store.delete(k);
      },
      contains: (k: string) => store.has(k),
    }),
  };
});

import { saveHostConfig } from '../SettingsService';
import { fetchHistoricalDayCheckins } from '../HistoricalDayService';

describe('HistoricalDayService', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('fetches check-in transcripts and rollup when online', async () => {
    saveHostConfig({
      hostUrl: 'http://100.92.183.125:8765',
      hexisToken: 'secret-token',
    });

    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        logical_day: '2026-12-11',
        rollup: {
          logical_day: '2026-12-11',
          total_sessions: 4,
          completed_sessions: 4,
          quota_met: 1,
          streak_count: 3,
        },
        checkins: [
          {
            id: 'c1',
            session_id: 's1',
            checkin_type: 'FOCUS_END',
            user_text: null,
            transcript: 'Selesai API routes.',
            ai_response: 'Mantap!',
            responded_at_ms: 1000,
            slot_index: 10,
          },
        ],
      }),
    }) as unknown as typeof fetch;

    const res = await fetchHistoricalDayCheckins('2026-12-11');
    expect(res.online).toBe(true);
    expect(res.checkins).toHaveLength(1);
    expect(res.checkins[0].transcript).toBe('Selesai API routes.');
    expect(res.rollup?.streak_count).toBe(3);
  });

  it('returns offline state gracefully on network failure', async () => {
    saveHostConfig({
      hostUrl: 'http://100.92.183.125:8765',
      hexisToken: 'secret-token',
    });

    globalThis.fetch = jest.fn().mockRejectedValue(new Error('Offline')) as unknown as typeof fetch;

    const res = await fetchHistoricalDayCheckins('2026-12-11');
    expect(res.online).toBe(false);
    expect(res.checkins).toEqual([]);
    expect(res.rollup).toBeNull();
  });
});
