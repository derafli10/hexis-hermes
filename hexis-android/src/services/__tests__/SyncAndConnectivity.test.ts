import { dbService, OutboxEvent } from '../../database/DatabaseService';
import { SyncService } from '../SyncService';
import { ConnectivityService } from '../ConnectivityService';

jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: jest.fn(),
}));

jest.mock('react-native-mmkv', () => ({
  createMMKV: () => ({
    getString: jest.fn(),
    set: jest.fn(),
    remove: jest.fn(),
    contains: jest.fn(),
  }),
}));

jest.mock('react-native', () => ({
  AppState: {
    currentState: 'active',
    addEventListener: jest.fn(() => ({ remove: jest.fn() })),
  },
}));

describe('SyncService & ConnectivityService', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('syncs unsynced outbox events with X-Hexis-Token and marks them synced', async () => {
    const sampleEvents: OutboxEvent[] = [
      {
        id: 'evt-1',
        event_type: 'BLOCK_CREATED',
        payload: JSON.stringify({ id: 'blk-1', logical_day: '2026-12-12', slot_index: 10 }),
        created_at: 1000,
        synced_at: null,
      },
    ];

    jest.spyOn(dbService, 'isInitialized').mockReturnValue(true);
    jest.spyOn(dbService, 'getUnsyncedOutboxEvents').mockResolvedValue(sampleEvents);
    jest.spyOn(dbService, 'getAppState').mockResolvedValue(null);
    const markSpy = jest.spyOn(dbService, 'markEventSynced').mockResolvedValue();

    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      json: async () => ({ results: [{ event_id: 'evt-1', rejected: false }] }),
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const svc = new SyncService({
      backoffBaseMs: 1,
      getConfig: () => ({ hostUrl: 'http://100.92.183.125:8765', hexisToken: 'secret-123' }),
    });

    const result = await svc.syncNow();
    expect(result.synced).toBe(1);
    expect(result.failed).toBe(false);
    expect(fetchMock).toHaveBeenCalledWith(
      'http://100.92.183.125:8765/api/events',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'X-Hexis-Token': 'secret-123',
        }),
      })
    );
    expect(markSpy).toHaveBeenCalledWith('evt-1');
  });

  it('retries up to 3 times on failure and never drops outbox events', async () => {
    const sampleEvents: OutboxEvent[] = [
      {
        id: 'evt-2',
        event_type: 'TIMER_STARTED',
        payload: JSON.stringify({ session_id: 's1' }),
        created_at: 2000,
        synced_at: null,
      },
    ];

    jest.spyOn(dbService, 'isInitialized').mockReturnValue(true);
    jest.spyOn(dbService, 'getUnsyncedOutboxEvents').mockResolvedValue(sampleEvents);
    jest.spyOn(dbService, 'getAppState').mockResolvedValue(null);
    const markSpy = jest.spyOn(dbService, 'markEventSynced').mockResolvedValue();

    jest
      .spyOn(dbService, 'getOutboxBacklog')
      .mockResolvedValue({ count: 1, oldestCreatedAt: 2000 });
    const fetchMock = jest.fn().mockRejectedValue(new Error('Network error'));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const svc = new SyncService({
      maxAttempts: 3,
      backoffBaseMs: 1,
      getConfig: () => ({ hostUrl: 'http://100.92.183.125:8765', hexisToken: 'secret-123' }),
    });

    const result = await svc.syncNow();
    expect(result.failed).toBe(true);
    expect(result.attempts).toBe(3);
    expect(result.synced).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(markSpy).not.toHaveBeenCalled();
  });

  it('triggers SyncService.syncNow() when connectivity transitions offline -> online', async () => {
    const syncSpy = jest.fn().mockResolvedValue({
      synced: 1,
      failed: false,
      skipped: false,
      attempts: 1,
    });

    const fetchMock = jest
      .fn()
      .mockRejectedValueOnce(new Error('Timeout'))
      .mockResolvedValueOnce({ ok: true, status: 200 });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const conn = new ConnectivityService({
      getConfig: () => ({ hostUrl: 'http://100.92.183.125:8765', hexisToken: 'secret-123' }),
      syncServiceInstance: { syncNow: syncSpy },
    });

    expect(await conn.checkHealth()).toBe('offline');
    expect(syncSpy).not.toHaveBeenCalled();

    expect(await conn.checkHealth()).toBe('online');
    expect(syncSpy).toHaveBeenCalledTimes(1);
  });
});
