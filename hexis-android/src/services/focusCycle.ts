/**
 * Focus and break durations.
 *
 * ScheduledFocusRules.kt applies the same rule when native code starts a block.
 */

import type { BlockType } from '../database/DatabaseService';
import { getSettings } from './SettingsService';
import { DEEP_LAB_PRESET, LOCK_IN_PRESET } from './TimerTypes';

export interface FocusCycle {
  focusDurationMs: number;
  breakDurationMs: number;
}

const MIN_FOCUS_MS = 5 * 60 * 1000;

/** Durations of a block that starts on time. */
export function getFocusCycle(blockType: BlockType): FocusCycle {
  switch (blockType) {
    case 'LOCK_IN': {
      const { defaultFocusMin } = getSettings();
      return {
        focusDurationMs: Math.max(1, defaultFocusMin) * 60 * 1000,
        // For short LOCK_IN test sessions, use a 1-minute break.
        breakDurationMs:
          defaultFocusMin < 5 ? 60 * 1000 : LOCK_IN_PRESET.breakDurationMs,
      };
    }

    case 'DEEP_LAB':
      return {
        focusDurationMs: DEEP_LAB_PRESET.focusDurationMs,
        breakDurationMs: DEEP_LAB_PRESET.breakDurationMs,
      };

    case 'LIFE':
      throw new Error('LIFE blocks do not have timer cycles');

    default:
      throw new Error(`Unknown block type: ${blockType}`);
  }
}

/**
 * Focus duration when starting at startMs, or null when too little is left.
 * The block end is fixed and the break is never shortened.
 */
export function focusUntilBlockEnd(
  { focusDurationMs, breakDurationMs }: FocusCycle,
  startMs: number,
  blockEndMs: number,
): number | null {
  const focusMs = Math.min(focusDurationMs, blockEndMs - breakDurationMs - startMs);
  return focusMs >= Math.min(MIN_FOCUS_MS, focusDurationMs) ? focusMs : null;
}
