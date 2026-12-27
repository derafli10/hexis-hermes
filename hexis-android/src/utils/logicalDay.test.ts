/**
 * Tests for Logical Day Calculation and Time Utilities
 * 
 * Requirements: FR-1 (Logical Day Timeline), FR-13 (Midnight Crossover)
 * Design: Algorithms §8.1 (Logical Day Calculation)
 */

import {
  calculateLogicalDay,
  slotIndexToTime,
  timeToSlotIndex,
  isCurrentSlot,
  getSlotStartTime,
  getSlotEndTime,
  durationToSlots,
  slotsToDuration,
} from './logicalDay';

describe('logicalDay utilities', () => {
  describe('calculateLogicalDay', () => {
    it('should return previous calendar day for times before 03:00 WIB', () => {
      // 2025-01-15 02:30:00 WIB
      const timestamp = new Date('2025-01-15T02:30:00+07:00').getTime();
      expect(calculateLogicalDay(timestamp)).toBe('2025-01-14');
    });

    it('should return current calendar day for times at 03:00 WIB', () => {
      // 2025-01-15 03:00:00 WIB
      const timestamp = new Date('2025-01-15T03:00:00+07:00').getTime();
      expect(calculateLogicalDay(timestamp)).toBe('2025-01-15');
    });

    it('should return current calendar day for times after 03:00 WIB', () => {
      // 2025-01-15 23:00:00 WIB
      const timestamp = new Date('2025-01-15T23:00:00+07:00').getTime();
      expect(calculateLogicalDay(timestamp)).toBe('2025-01-15');
    });

    it('should handle edge case at 02:59:59 WIB', () => {
      // 2025-01-15 02:59:59 WIB
      const timestamp = new Date('2025-01-15T02:59:59+07:00').getTime();
      expect(calculateLogicalDay(timestamp)).toBe('2025-01-14');
    });

    it('should handle midnight boundary (00:00)', () => {
      // 2025-01-15 00:00:00 WIB
      const timestamp = new Date('2025-01-15T00:00:00+07:00').getTime();
      expect(calculateLogicalDay(timestamp)).toBe('2025-01-14');
    });

    it('should handle afternoon times', () => {
      // 2025-01-15 14:30:00 WIB
      const timestamp = new Date('2025-01-15T14:30:00+07:00').getTime();
      expect(calculateLogicalDay(timestamp)).toBe('2025-01-15');
    });
  });

  describe('slotIndexToTime', () => {
    it('should return correct time range for slot 0', () => {
      expect(slotIndexToTime(0)).toBe('03:00 - 03:29');
    });

    it('should return correct time range for slot 1', () => {
      expect(slotIndexToTime(1)).toBe('03:30 - 03:59');
    });

    it('should return correct time range for slot 23', () => {
      expect(slotIndexToTime(23)).toBe('14:30 - 14:59');
    });

    it('should return correct time range for slot 24', () => {
      expect(slotIndexToTime(24)).toBe('15:00 - 15:29');
    });

    it('should return correct time range for slot 47 (crosses midnight)', () => {
      expect(slotIndexToTime(47)).toBe('02:30 - 02:59');
    });

    it('should return correct time range for slot 42 (midnight)', () => {
      expect(slotIndexToTime(42)).toBe('00:00 - 00:29');
    });

    it('should throw error for slot index < 0', () => {
      expect(() => slotIndexToTime(-1)).toThrow('Slot index must be between 0 and 47');
    });

    it('should throw error for slot index >= 48', () => {
      expect(() => slotIndexToTime(48)).toThrow('Slot index must be between 0 and 47');
    });
  });

  describe('timeToSlotIndex', () => {
    it('should return 0 for 03:00 WIB', () => {
      const timestamp = new Date('2025-01-15T03:00:00+07:00').getTime();
      expect(timeToSlotIndex(timestamp)).toBe(0);
    });

    it('should return 0 for 03:15 WIB', () => {
      const timestamp = new Date('2025-01-15T03:15:00+07:00').getTime();
      expect(timeToSlotIndex(timestamp)).toBe(0);
    });

    it('should return 1 for 03:30 WIB', () => {
      const timestamp = new Date('2025-01-15T03:30:00+07:00').getTime();
      expect(timeToSlotIndex(timestamp)).toBe(1);
    });

    it('should return 23 for 14:45 WIB', () => {
      const timestamp = new Date('2025-01-15T14:45:00+07:00').getTime();
      expect(timeToSlotIndex(timestamp)).toBe(23);
    });

    it('should return 42 for midnight (00:00 WIB)', () => {
      const timestamp = new Date('2025-01-16T00:00:00+07:00').getTime();
      expect(timeToSlotIndex(timestamp)).toBe(42);
    });

    it('should return 47 for 02:30 WIB (last slot)', () => {
      const timestamp = new Date('2025-01-16T02:30:00+07:00').getTime();
      expect(timeToSlotIndex(timestamp)).toBe(47);
    });

    it('should return 47 for 02:59 WIB (end of logical day)', () => {
      const timestamp = new Date('2025-01-16T02:59:00+07:00').getTime();
      expect(timeToSlotIndex(timestamp)).toBe(47);
    });

    it('should handle afternoon times correctly', () => {
      const timestamp = new Date('2025-01-15T15:00:00+07:00').getTime();
      expect(timeToSlotIndex(timestamp)).toBe(24);
    });

    it('should handle evening times correctly', () => {
      const timestamp = new Date('2025-01-15T20:30:00+07:00').getTime();
      expect(timeToSlotIndex(timestamp)).toBe(35);
    });
  });

  describe('isCurrentSlot', () => {
    it('should return true when slot matches current time', () => {
      const timestamp = new Date('2025-01-15T03:15:00+07:00').getTime();
      expect(isCurrentSlot(0, timestamp)).toBe(true);
    });

    it('should return false when slot does not match current time', () => {
      const timestamp = new Date('2025-01-15T03:15:00+07:00').getTime();
      expect(isCurrentSlot(1, timestamp)).toBe(false);
    });

    it('should return false for negative slot index', () => {
      const timestamp = new Date('2025-01-15T03:15:00+07:00').getTime();
      expect(isCurrentSlot(-1, timestamp)).toBe(false);
    });

    it('should return false for slot index >= 48', () => {
      const timestamp = new Date('2025-01-15T03:15:00+07:00').getTime();
      expect(isCurrentSlot(48, timestamp)).toBe(false);
    });

    it('should handle afternoon slot correctly', () => {
      const timestamp = new Date('2025-01-15T14:45:00+07:00').getTime();
      expect(isCurrentSlot(23, timestamp)).toBe(true);
      expect(isCurrentSlot(24, timestamp)).toBe(false);
    });
  });

  describe('getSlotStartTime', () => {
    it('should return correct timestamp for slot 0', () => {
      const startTime = getSlotStartTime('2025-01-15', 0);
      const expectedTime = new Date('2025-01-15T03:00:00+07:00').getTime();
      expect(startTime).toBe(expectedTime);
    });

    it('should return correct timestamp for slot 1', () => {
      const startTime = getSlotStartTime('2025-01-15', 1);
      const expectedTime = new Date('2025-01-15T03:30:00+07:00').getTime();
      expect(startTime).toBe(expectedTime);
    });

    it('should return correct timestamp for slot 47 (next calendar day)', () => {
      const startTime = getSlotStartTime('2025-01-15', 47);
      const expectedTime = new Date('2025-01-16T02:30:00+07:00').getTime();
      expect(startTime).toBe(expectedTime);
    });

    it('should throw error for invalid slot index', () => {
      expect(() => getSlotStartTime('2025-01-15', -1)).toThrow();
      expect(() => getSlotStartTime('2025-01-15', 48)).toThrow();
    });
  });

  describe('getSlotEndTime', () => {
    it('should return correct timestamp for slot 0 end', () => {
      const endTime = getSlotEndTime('2025-01-15', 0);
      const startTime = new Date('2025-01-15T03:00:00+07:00').getTime();
      const expectedEnd = startTime + (30 * 60 * 1000) - 1; // 29:59.999
      expect(endTime).toBe(expectedEnd);
    });

    it('should return timestamp exactly 30 minutes minus 1ms after start', () => {
      const startTime = getSlotStartTime('2025-01-15', 10);
      const endTime = getSlotEndTime('2025-01-15', 10);
      expect(endTime - startTime).toBe((30 * 60 * 1000) - 1);
    });
  });

  describe('durationToSlots', () => {
    it('should return 1 slot for 30 minutes', () => {
      const durationMs = 30 * 60 * 1000;
      expect(durationToSlots(durationMs)).toBe(1);
    });

    it('should return 2 slots for 60 minutes', () => {
      const durationMs = 60 * 60 * 1000;
      expect(durationToSlots(durationMs)).toBe(2);
    });

    it('should return 2 slots for 45 minutes (ceiling)', () => {
      const durationMs = 45 * 60 * 1000;
      expect(durationToSlots(durationMs)).toBe(2);
    });

    it('should return 2 slots for 31 minutes (ceiling)', () => {
      const durationMs = 31 * 60 * 1000;
      expect(durationToSlots(durationMs)).toBe(2);
    });

    it('should return 1 slot for 1 minute', () => {
      const durationMs = 1 * 60 * 1000;
      expect(durationToSlots(durationMs)).toBe(1);
    });
  });

  describe('slotsToDuration', () => {
    it('should return correct duration for 1 slot', () => {
      expect(slotsToDuration(1)).toBe(30 * 60 * 1000);
    });

    it('should return correct duration for 2 slots', () => {
      expect(slotsToDuration(2)).toBe(60 * 60 * 1000);
    });

    it('should return correct duration for 4 slots', () => {
      expect(slotsToDuration(4)).toBe(120 * 60 * 1000);
    });

    it('should return 0 for 0 slots', () => {
      expect(slotsToDuration(0)).toBe(0);
    });
  });

  describe('midnight crossover handling (FR-13)', () => {
    it('should handle blocks spanning midnight correctly', () => {
      // Test that times just before and after midnight are in the same logical day
      const time1 = new Date('2025-01-15T23:30:00+07:00').getTime(); // 23:30
      const time2 = new Date('2025-01-16T00:30:00+07:00').getTime(); // 00:30 next day
      
      const logicalDay1 = calculateLogicalDay(time1);
      const logicalDay2 = calculateLogicalDay(time2);
      
      // Both should be in the same logical day (2025-01-15)
      expect(logicalDay1).toBe('2025-01-15');
      expect(logicalDay2).toBe('2025-01-15');
    });

    it('should calculate slot indices correctly across midnight', () => {
      // 23:30 WIB should be slot 41
      const time1 = new Date('2025-01-15T23:30:00+07:00').getTime();
      expect(timeToSlotIndex(time1)).toBe(41);
      
      // 00:00 WIB should be slot 42
      const time2 = new Date('2025-01-16T00:00:00+07:00').getTime();
      expect(timeToSlotIndex(time2)).toBe(42);
      
      // 02:00 WIB should be slot 46
      const time3 = new Date('2025-01-16T02:00:00+07:00').getTime();
      expect(timeToSlotIndex(time3)).toBe(46);
    });

    it('should verify slot time ranges across midnight', () => {
      // Slot 42 should be 00:00 - 00:29
      expect(slotIndexToTime(42)).toBe('00:00 - 00:29');
      
      // Slot 43 should be 00:30 - 00:59
      expect(slotIndexToTime(43)).toBe('00:30 - 00:59');
      
      // Slot 46 should be 02:00 - 02:29
      expect(slotIndexToTime(46)).toBe('02:00 - 02:29');
      
      // Slot 47 should be 02:30 - 02:59
      expect(slotIndexToTime(47)).toBe('02:30 - 02:59');
    });
  });

  describe('roundtrip conversions', () => {
    it('should convert slot to time and back correctly', () => {
      for (let slot = 0; slot < 48; slot++) {
        const timeRange = slotIndexToTime(slot);
        const [startTime] = timeRange.split(' - ');
        
        // Parse the start time and create a timestamp
        const [hours, minutes] = startTime.split(':').map(Number);
        
        // Determine the calendar date based on the hour
        let calendarDate: Date;
        if (hours >= 3) {
          // Same calendar day
          calendarDate = new Date('2025-01-15T00:00:00+07:00');
        } else {
          // Next calendar day (after midnight)
          calendarDate = new Date('2025-01-16T00:00:00+07:00');
        }
        
        calendarDate.setHours(hours, minutes, 0, 0);
        const timestamp = calendarDate.getTime();
        
        const calculatedSlot = timeToSlotIndex(timestamp);
        expect(calculatedSlot).toBe(slot);
      }
    });
  });
});
