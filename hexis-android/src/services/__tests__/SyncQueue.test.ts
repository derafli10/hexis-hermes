/**
 * Outbox queue behaviour of SyncService on a real in-memory database.
 */

import { AppState } from 'react-native';
import { dbService } from '../../database/DatabaseService';
import { SyncProblem, SyncService } from '../SyncService';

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

  describe('problem status', () => {
    const MINUTE = 60_000;
    let service: SyncService;
    let problems: (SyncProblem | null)[];

    const addEvent = async (minutesAgo: number) => {
      const created = Date.now() - minutesAgo * MINUTE;
      jest.spyOn(Date, 'now').mockReturnValueOnce(created);
      await dbService.createOutboxEvent('TIMER_STARTED', {});
      return created;
    };

    const respond = (response: unknown) => {
      globalThis.fetch = jest.fn(async () => {
        if (response instanceof Error) throw response;
        return response;
      }) as unknown as typeof fetch;
    };

    beforeEach(() => {
      service = newService();
      problems = [];
      service.subscribe((problem) => problems.push(problem));
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('starts without a problem', () => {
      expect(problems).toEqual([null]);
    });

    it('reports how much data is stuck and since when', async () => {
      const oldest = await addEvent(30);
      await addEvent(5);
      respond(new Error('Failed to connect'));

      await service.syncNow();

      expect(problems.at(-1)).toEqual({
        kind: 'unreachable',
        pending: 2,
        oldestMs: oldest,
      });
    });

    it.each([
      [401, 'unauthorized'],
      [500, 'server'],
    ])('distinguishes HTTP %i', async (status, kind) => {
      await addEvent(30);
      respond({ ok: false, status, statusText: '' });

      await service.syncNow();

      expect(problems.at(-1)?.kind).toBe(kind);
    });

    it('stays quiet about a short interruption', async () => {
      await addEvent(5);
      respond(new Error('Failed to connect'));

      await service.syncNow();

      expect(problems.at(-1)).toBeNull();
    });

    it('clears the problem after a successful sync', async () => {
      await addEvent(30);
      const working = globalThis.fetch;
      respond(new Error('Failed to connect'));
      await service.syncNow();

      globalThis.fetch = working;
      await service.syncNow();

      expect(problems.at(-1)).toBeNull();
    });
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
