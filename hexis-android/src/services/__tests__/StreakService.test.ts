jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: jest.fn(),
}));

import { dbService } from '../../database';
import * as QuotaService from '../QuotaService';
import {
  APP_STATE_CURRENT_STREAK_KEY,
  APP_STATE_LAST_EVALUATED_DAY_KEY,
  calculateStreak,
} from '../StreakService';

describe('StreakService', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('counts consecutive past days with quota met and persists to app_state', async () => {
    jest.spyOn(dbService, 'isInitialized').mockReturnValue(true);
    const setStateSpy = jest.spyOn(dbService, 'setAppState').mockResolvedValue();

    jest.spyOn(QuotaService, 'getQuotaProgress').mockImplementation(async (day: string) => {
      if (day === '2026-12-11' || day === '2026-12-10') {
        return { completed: 4, total: 4, percentage: 100, met: true };
      }
      return { completed: 1, total: 3, percentage: 33, met: false };
    });

    const streak = await calculateStreak('2026-12-12');
    expect(streak).toBe(2);
    expect(setStateSpy).toHaveBeenCalledWith(APP_STATE_CURRENT_STREAK_KEY, '2');
    expect(setStateSpy).toHaveBeenCalledWith(APP_STATE_LAST_EVALUATED_DAY_KEY, '2026-12-12');
  });

  it('resets streak to 0 when yesterday missed quota', async () => {
    jest.spyOn(dbService, 'isInitialized').mockReturnValue(true);
    const setStateSpy = jest.spyOn(dbService, 'setAppState').mockResolvedValue();

    jest.spyOn(QuotaService, 'getQuotaProgress').mockResolvedValue({
      completed: 0,
      total: 0,
      percentage: 0,
      met: false,
    });

    const streak = await calculateStreak('2026-12-12');
    expect(streak).toBe(0);
    expect(setStateSpy).toHaveBeenCalledWith(APP_STATE_CURRENT_STREAK_KEY, '0');
  });
});
