/**
 * HistoricalDayService - Fetch past logical day check-in transcripts & rollups.
 *
 * Requirements: FR-27 (Historical Data Viewing)
 */

import { getHostConfig, isHostConfigured } from './SettingsService';

export interface HistoricalCheckinItem {
  id: string;
  session_id: string;
  checkin_type: string;
  user_text: string | null;
  transcript: string | null;
  ai_response: string | null;
  responded_at_ms: number;
  task_title?: string;
  block_type?: string;
  slot_index?: number;
}

export interface HistoricalRollup {
  logical_day: string;
  total_sessions: number;
  completed_sessions: number;
  quota_met: number;
  streak_count: number;
}

export interface HistoricalDayResponse {
  online: boolean;
  checkins: HistoricalCheckinItem[];
  rollup: HistoricalRollup | null;
}

export async function fetchHistoricalDayCheckins(
  logicalDay: string,
  timeoutMs: number = 5_000
): Promise<HistoricalDayResponse> {
  const config = getHostConfig();
  if (!isHostConfigured(config)) {
    return { online: false, checkins: [], rollup: null };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const resp = await fetch(`${config.hostUrl}/api/days/${logicalDay}/checkins`, {
      method: 'GET',
      headers: {
        'X-Hexis-Token': config.hexisToken,
      },
      signal: controller.signal,
    });

    if (!resp.ok) {
      return { online: false, checkins: [], rollup: null };
    }

    const data = (await resp.json()) as {
      checkins?: HistoricalCheckinItem[];
      rollup?: HistoricalRollup | null;
    };

    return {
      online: true,
      checkins: Array.isArray(data.checkins) ? data.checkins : [],
      rollup: data.rollup ?? null,
    };
  } catch {
    return { online: false, checkins: [], rollup: null };
  } finally {
    clearTimeout(timer);
  }
}
