/**
 * Outbox queue behaviour of SyncService on a real in-memory database.
 */

import { AppState } from 'react-native';
import { dbService } from '../../database/DatabaseService';
import { SyncService } from '../SyncService';

jest.mock('expo-sqlite', () =>
  require('../../database/testing/inMemorySqlite').createInMemorySqlite(),
);

jest.mock('react-native', () => ({
  AppState: {
    currentState: 'active',
    addEventListener: jest.fn(() => ({ remove: jest.fn() })),
  },
}));

const originalFetch = globalThis.fetch;

describe('SyncService queue', () => {
  let sentBatches: string[][];
  let rejectedTypes: Set<string>;

  const newService = () =>
    new SyncService({
      backoffBaseMs: 1,
      getConfig: () => ({ hostUrl: 'http://bridge', hexisToken: 'token' }),
    });

  const pendingTypes = async () =>
    (await dbService.getUnsyncedOutboxEvents(100)).map((e) => e.event_type);

  beforeEach(async () => {
    await dbService.initialize();
    sentBatches = [];
    rejectedTypes = new Set();

    globalThis.fetch = jest.fn(async (_url: string, init: RequestInit) => {
      const events = JSON.parse(init.body as string);
      sentBatches.push(events.map((e: any) => e.event_type));

      return {
        ok: true,
        status: 200,
        json: async () => ({
          results: events.map((e: any) => ({
            event_id: e.event_id,
            rejected: rejectedTypes.has(e.event_type),
          })),
        }),
      };
    }) as unknown as typeof fetch;
  });

  afterEach(async () => {
    globalThis.fetch = originalFetch;
    await dbService.close();
  });

  it('sends the whole queue in order, not just one batch', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    const types = Array.from({ length: 25 }, (_, i) => `EVENT_${i}`);
    for (const type of types) {
      await dbService.createOutboxEvent(type, {});
    }

    const result = await newService().syncNow();
    jest.restoreAllMocks();

    expect(result).toMatchObject({ synced: 25, rejected: 0, failed: false });
    expect(sentBatches.map((batch) => batch.length)).toEqual([10, 10, 5]);
    expect(sentBatches.flat()).toEqual(types);
    expect(await pendingTypes()).toEqual([]);
  });

  it('keeps a rejected event but does not send it again automatically', async () => {
    rejectedTypes.add('BAD');
    await dbService.createOutboxEvent('BAD', {});
    await dbService.createOutboxEvent('GOOD', {});

    const result = await newService().syncNow();
    expect(result).toMatchObject({ synced: 1, rejected: 1, failed: false });
    expect(await pendingTypes()).toEqual(['BAD']);

    // A new instance stands for an app restart.
    await newService().syncNow();
    expect(sentBatches).toHaveLength(1);
  });

  it('retries rejected events when the user asks for it', async () => {
    rejectedTypes.add('BAD');
    await dbService.createOutboxEvent('BAD', {});
    await newService().syncNow();

    rejectedTypes.clear();
    const result = await newService().syncNow({ retryRejected: true });

    expect(result.synced).toBe(1);
    expect(await pendingTypes()).toEqual([]);
  });

  it('syncs as soon as auto-sync starts in the foreground', async () => {
    const service = newService();
    const syncNow = jest.spyOn(service, 'syncNow');

    service.startAutoSync();
    service.stopAutoSync();

    expect(AppState.currentState).toBe('active');
    expect(syncNow).toHaveBeenCalledTimes(1);
    await syncNow.mock.results[0].value;
  });
});
