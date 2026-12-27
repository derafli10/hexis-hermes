/**
 * SyncService - Reliable outbox synchronization from Android SQLite to Windows FastAPI Bridge.
 *
 * Requirements: FR-8 (Offline Fallback), FR-15 (Host Service Communication), NFR-Reliability, NFR-Security
 * Design: Components §12.1 (SyncService), Algorithms §8.6 (Outbox Processing)
 */

import { AppState, AppStateStatus, NativeEventSubscription } from 'react-native';
import { dbService, OutboxEvent } from '../database/DatabaseService';
import { getHostConfig, HostConfig, isHostConfigured } from './SettingsStorage';

export interface SyncResult {
  synced: number;
  /** Events the bridge refused. They stay in the outbox but are not resent. */
  rejected: number;
  failed: boolean;
  skipped: boolean;
  /** True when skipped because another sync is still running. */
  busy?: boolean;
  attempts: number;
  error?: string;
}

export interface SyncServiceOptions {
  batchSize?: number;
  maxAttempts?: number;
  backoffBaseMs?: number;
  requestTimeoutMs?: number;
  getConfig?: () => HostConfig;
}

/** app_state key holding the IDs of events the bridge rejected. */
const REJECTED_EVENTS_KEY = 'sync_rejected_event_ids';

const DEFAULT_BATCH_SIZE = 10;
const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_BACKOFF_BASE_MS = 1_000;
const DEFAULT_REQUEST_TIMEOUT_MS = 10_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseOutboxPayload(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null ? parsed : { value: parsed };
  } catch {
    return { raw };
  }
}

export class SyncService {
  private readonly batchSize: number;
  private readonly maxAttempts: number;
  private readonly backoffBaseMs: number;
  private readonly requestTimeoutMs: number;
  private readonly getConfig: () => HostConfig;

  private isSyncing = false;
  private intervalId: ReturnType<typeof setInterval> | null = null;
  private intervalMs = 60_000;
  private appStateSubscription: NativeEventSubscription | null = null;

  constructor(options: SyncServiceOptions = {}) {
    this.batchSize = options.batchSize ?? DEFAULT_BATCH_SIZE;
    this.maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
    this.backoffBaseMs = options.backoffBaseMs ?? DEFAULT_BACKOFF_BASE_MS;
    this.requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    this.getConfig = options.getConfig ?? getHostConfig;
  }

  /**
   * Send all unsynced outbox events in FIFO batches to /api/events, retrying
   * each batch with exponential backoff.
   *
   * Rejected events are skipped by later syncs so they cannot block the queue.
   * Pass retryRejected to send them again.
   */
  async syncNow(options: { retryRejected?: boolean } = {}): Promise<SyncResult> {
    const result: SyncResult = {
      synced: 0,
      rejected: 0,
      failed: false,
      skipped: false,
      attempts: 0,
    };

    if (this.isSyncing) {
      return { ...result, skipped: true, busy: true };
    }

    const config = this.getConfig();
    if (!isHostConfigured(config) || !dbService.isInitialized()) {
      return { ...result, skipped: true };
    }

    this.isSyncing = true;
    try {
      const rejectedIds = options.retryRejected ? [] : await this.loadRejectedIds();

      while (true) {
        const events = await dbService.getUnsyncedOutboxEvents(this.batchSize, rejectedIds);
        if (events.length === 0) {
          break;
        }

        const batch = await this.sendWithRetry(config, events);
        result.attempts += batch.attempts;

        if (!batch.rejected) {
          // Offline-safe queuing: never drop events on failure
          console.warn('[SyncService] Sync failed after retries:', batch.error);
          return { ...result, failed: true, error: batch.error };
        }

        for (const ev of events) {
          if (batch.rejected.has(ev.id)) {
            rejectedIds.push(ev.id);
            result.rejected += 1;
          } else {
            await dbService.markEventSynced(ev.id);
            result.synced += 1;
          }
        }

        if (batch.rejected.size > 0 || options.retryRejected) {
          await dbService.setAppState(REJECTED_EVENTS_KEY, JSON.stringify(rejectedIds));
        }

        if (events.length < this.batchSize) {
          break;
        }
      }

      return result;
    } finally {
      this.isSyncing = false;
    }
  }

  private async loadRejectedIds(): Promise<string[]> {
    const raw = await dbService.getAppState(REJECTED_EVENTS_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  }

  /** Returns the rejected event IDs, or only an error once all attempts failed. */
  private async sendWithRetry(
    config: HostConfig,
    events: OutboxEvent[]
  ): Promise<{ attempts: number; rejected?: Set<string>; error?: string }> {
    const wirePayload = events.map((ev) => ({
      event_id: ev.id,
      event_type: ev.event_type,
      timestamp_ms: ev.created_at,
      payload: parseOutboxPayload(ev.payload),
    }));

    let error = 'Unknown sync error';
    for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
      try {
        return { attempts: attempt, rejected: await this.postEvents(config, wirePayload) };
      } catch (err) {
        error = err instanceof Error ? err.message : String(err);
        if (attempt < this.maxAttempts) {
          await sleep(this.backoffBaseMs * Math.pow(2, attempt - 1));
        }
      }
    }
    return { attempts: this.maxAttempts, error };
  }

  private async postEvents(
    config: HostConfig,
    events: Array<{
      event_id: string;
      event_type: string;
      timestamp_ms: number;
      payload: Record<string, unknown>;
    }>
  ): Promise<Set<string>> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.requestTimeoutMs);

    try {
      const response = await fetch(`${config.hostUrl}/api/events`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Hexis-Token': config.hexisToken,
        },
        body: JSON.stringify(events),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status} ${response.statusText}`);
      }

      const body = (await response.json()) as {
        results?: Array<{ event_id: string; rejected?: boolean }>;
      };
      return new Set(
        (body.results ?? []).filter((r) => r.rejected).map((r) => r.event_id)
      );
    } finally {
      clearTimeout(timeoutId);
    }
  }

  /**
   * Sync now and then periodically while the app is in the foreground.
   */
  startAutoSync(intervalMs: number = 60_000): void {
    this.stopAutoSync();
    this.intervalMs = intervalMs;

    if (AppState.currentState === 'active') {
      this.startPollingTimer();
      void this.syncNow();
    }

    this.appStateSubscription = AppState.addEventListener(
      'change',
      (nextState: AppStateStatus) => {
        if (nextState === 'active') {
          this.startPollingTimer();
          void this.syncNow();
        } else {
          this.stopPollingTimer();
        }
      }
    );
  }

  stopAutoSync(): void {
    this.stopPollingTimer();
    if (this.appStateSubscription) {
      this.appStateSubscription.remove();
      this.appStateSubscription = null;
    }
  }

  private startPollingTimer(): void {
    if (this.intervalId !== null) return;
    this.intervalId = setInterval(() => {
      void this.syncNow();
    }, this.intervalMs);
  }

  private stopPollingTimer(): void {
    if (this.intervalId !== null) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }
}

export const syncService = new SyncService();
