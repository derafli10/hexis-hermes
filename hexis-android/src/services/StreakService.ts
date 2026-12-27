/**
 * StreakService - Habit retention streak tracking & SQLite persistence.
 *
 * Requirements: FR-19 (Habit Retention Tracking)
 * Design: Components §12.1
 */

import { addDays, format, parseISO, subDays } from 'date-fns';
import { dbService } from '../database';
import { calculateLogicalDay } from '../utils/logicalDay';
import { getQuotaProgress } from './QuotaService';

export const APP_STATE_CURRENT_STREAK_KEY = 'current_streak';
export const APP_STATE_LAST_EVALUATED_DAY_KEY = 'last_evaluated_logical_day';

const MAX_LOOKBACK_DAYS = 365;

export interface PersistedStreak {
  currentStreak: number;
  lastEvaluatedLogicalDay: string | null;
}

function shiftDateString(logicalDay: string, deltaDays: number): string {
  const base = parseISO(logicalDay);
  const shifted = deltaDays >= 0 ? addDays(base, deltaDays) : subDays(base, Math.abs(deltaDays));
  return format(shifted, 'yyyy-MM-dd');
}

export async function getPersistedStreak(): Promise<PersistedStreak> {
  if (!dbService || !dbService.isInitialized?.()) {
    return { currentStreak: 0, lastEvaluatedLogicalDay: null };
  }
  const [rawStreak, lastDay] = await Promise.all([
    dbService.getAppState(APP_STATE_CURRENT_STREAK_KEY),
    dbService.getAppState(APP_STATE_LAST_EVALUATED_DAY_KEY),
  ]);
  const parsed = rawStreak ? parseInt(rawStreak, 10) : 0;
  return {
    currentStreak: Number.isNaN(parsed) ? 0 : parsed,
    lastEvaluatedLogicalDay: lastDay,
  };
}

/**
 * Evaluate consecutive past Logical Days (prior to 03:00 WIB cutoff)
 * where total > 0 and completed >= total (quota met), resetting to 0 on a missed day.
 */
export async function calculateStreak(todayLogicalDay?: string): Promise<number> {
  if (!dbService || !dbService.isInitialized?.()) {
    return 0;
  }

  const today = todayLogicalDay ?? calculateLogicalDay();
  let streak = 0;
  let cursorDay = shiftDateString(today, -1);

  for (let i = 0; i < MAX_LOOKBACK_DAYS; i++) {
    const progress = await getQuotaProgress(cursorDay);
    if (progress.total > 0 && progress.met) {
      streak += 1;
      cursorDay = shiftDateString(cursorDay, -1);
    } else {
      break;
    }
  }

  await dbService.setAppState(APP_STATE_CURRENT_STREAK_KEY, String(streak));
  await dbService.setAppState(APP_STATE_LAST_EVALUATED_DAY_KEY, today);
  return streak;
}
