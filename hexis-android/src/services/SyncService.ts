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
  failed: boolean;
  skipped: boolean;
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
   * Fetch unsynced outbox events (up to batchSize, FIFO) and POST to /api/events
   * with exponential backoff retry (maxAttempts per cycle).
   */
  async syncNow(): Promise<SyncResult> {
    if (this.isSyncing) {
      return { synced: 0, failed: false, skipped: true, attempts: 0 };
    }

    const config = this.getConfig();
    if (!isHostConfigured(config) || !dbService.isInitialized()) {
      return { synced: 0, failed: false, skipped: true, attempts: 0 };
    }

    this.isSyncing = true;
    try {
      const events = await dbService.getUnsyncedOutboxEvents(this.batchSize);
      if (events.length === 0) {
        return { synced: 0, failed: false, skipped: false, attempts: 0 };
      }

      const wirePayload = events.map((ev: OutboxEvent) => ({
        event_id: ev.id,
        event_type: ev.event_type,
        timestamp_ms: ev.created_at,
        payload: parseOutboxPayload(ev.payload),
      }));

      let lastError = 'Unknown sync error';
      for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
        try {
          await this.postEvents(config, wirePayload);
          for (const ev of events) {
            await dbService.markEventSynced(ev.id);
          }
          return {
            synced: events.length,
            failed: false,
            skipped: false,
            attempts: attempt,
          };
        } catch (err) {
          lastError = err instanceof Error ? err.message : String(err);
          if (attempt < this.maxAttempts) {
            const delayMs = this.backoffBaseMs * Math.pow(2, attempt - 1);
            await sleep(delayMs);
          }
        }
      }

      // Offline-safe queuing: never drop events on failure
      console.warn('[SyncService] Sync failed after retries:', lastError);
      return {
        synced: 0,
        failed: true,
        skipped: false,
        attempts: this.maxAttempts,
        error: lastError,
      };
    } finally {
      this.isSyncing = false;
    }
  }

  private async postEvents(
    config: HostConfig,
    events: Array<{
      event_id: string;
      event_type: string;
      timestamp_ms: number;
      payload: Record<string, unknown>;
    }>
  ): Promise<void> {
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
    } finally {
      clearTimeout(timeoutId);
    }
  }

  /**
   * Start periodic background sync tied to React Native AppState (active vs background).
   */
  startAutoSync(intervalMs: number = 60_000): void {
    this.stopAutoSync();
    this.intervalMs = intervalMs;

    if (AppState.currentState === 'active') {
      this.startPollingTimer();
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
