/**
 * ConnectivityService - Monitors Windows Hermes Bridge reachability via /api/health.
 *
 * Requirements: FR-8 (Offline Fallback), FR-15 (Host Service Communication)
 */

import { getHostConfig, HostConfig } from './SettingsStorage';
import { SyncService, syncService } from './SyncService';

export type ConnectionStatus = 'online' | 'offline' | 'unconfigured';
export type ConnectivityListener = (status: ConnectionStatus) => void;

export interface ConnectivityServiceOptions {
  timeoutMs?: number;
  getConfig?: () => HostConfig;
  syncServiceInstance?: Pick<SyncService, 'syncNow'>;
}

const DEFAULT_HEALTH_TIMEOUT_MS = 5_000;

export class ConnectivityService {
  private readonly timeoutMs: number;
  private readonly getConfig: () => HostConfig;
  private readonly syncSvc: Pick<SyncService, 'syncNow'>;

  private status: ConnectionStatus = 'unconfigured';
  private listeners = new Set<ConnectivityListener>();
  private monitorIntervalId: ReturnType<typeof setInterval> | null = null;

  constructor(options: ConnectivityServiceOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? DEFAULT_HEALTH_TIMEOUT_MS;
    this.getConfig = options.getConfig ?? getHostConfig;
    this.syncSvc = options.syncServiceInstance ?? syncService;

    const initialConfig = this.getConfig();
    this.status = initialConfig.hostUrl ? 'offline' : 'unconfigured';
  }

  getStatus(): ConnectionStatus {
    return this.status;
  }

  subscribe(listener: ConnectivityListener): () => void {
    this.listeners.add(listener);
    listener(this.status);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private setStatus(nextStatus: ConnectionStatus): void {
    const previousStatus = this.status;
    this.status = nextStatus;

    if (previousStatus !== nextStatus) {
      for (const listener of this.listeners) {
        listener(nextStatus);
      }
    }

    // TC-10: Automatically flush outbox when recovering from offline -> online
    if (previousStatus === 'offline' && nextStatus === 'online') {
      void this.syncSvc.syncNow();
    }
  }

  /**
   * Ping GET {hostUrl}/api/health with 5s timeout and update connection status.
   */
  async checkHealth(): Promise<ConnectionStatus> {
    const { hostUrl } = this.getConfig();
    if (!hostUrl) {
      this.setStatus('unconfigured');
      return 'unconfigured';
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await fetch(`${hostUrl}/api/health`, {
        method: 'GET',
        signal: controller.signal,
      });

      if (response.ok) {
        this.setStatus('online');
        return 'online';
      }

      this.setStatus('offline');
      return 'offline';
    } catch {
      this.setStatus('offline');
      return 'offline';
    } finally {
      clearTimeout(timeoutId);
    }
  }

  startMonitoring(intervalMs: number = 30_000): void {
    this.stopMonitoring();
    void this.checkHealth();
    this.monitorIntervalId = setInterval(() => {
      void this.checkHealth();
    }, intervalMs);
  }

  stopMonitoring(): void {
    if (this.monitorIntervalId !== null) {
      clearInterval(this.monitorIntervalId);
      this.monitorIntervalId = null;
    }
  }
}

export const connectivityService = new ConnectivityService();
