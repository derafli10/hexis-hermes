/**
 * Logical Day Calculation and Time Utilities
 * 
 * Implements the 48-slot timeline system with 03:00 WIB cutoff.
 * - Logical Day: 03:00 WIB to 02:59 WIB next calendar day
 * - 48 slots: Each slot is 30 minutes (0-47)
 * - Slot 0: 03:00-03:29, Slot 1: 03:30-03:59, ..., Slot 47: 02:30-02:59
 */

import { format, addDays, subDays, startOfDay, addMinutes } from 'date-fns';
import { toZonedTime, fromZonedTime } from 'date-fns-tz';

// Constants
const TIMEZONE = 'Asia/Jakarta'; // WIB = UTC+7
const CUTOFF_HOUR = 3; // 03:00 WIB
const SLOT_DURATION_MINUTES = 30;
const TOTAL_SLOTS = 48;
const MILLISECONDS_PER_MINUTE = 60000;
const SLOT_DURATION_MS = SLOT_DURATION_MINUTES * MILLISECONDS_PER_MINUTE;

/**
 * Calculate the logical day for a given timestamp.
 * 
 * Algorithm: Logical Day Calculation (Design §8.1)
 * - If time is before 03:00 WIB, logical day is previous calendar day
 * - If time is at/after 03:00 WIB, logical day is current calendar day
 * 
 * @param timestamp - Unix timestamp in milliseconds (defaults to current time)
 * @returns Logical day as 'YYYY-MM-DD' string
 * 
 * @example
 * calculateLogicalDay(new Date('2025-01-15T02:30:00+07:00').getTime())
 * // Returns: "2025-01-14" (before cutoff)
 * 
 * calculateLogicalDay(new Date('2025-01-15T03:00:00+07:00').getTime())
 * // Returns: "2025-01-15" (at/after cutoff)
 */
export function calculateLogicalDay(timestamp: number = Date.now()): string {
  // Convert to WIB timezone
  const wibDate = toZonedTime(timestamp, TIMEZONE);
  
  // Extract hour
  const hour = wibDate.getHours();
  
  // Before 03:00 WIB → previous calendar day
  // On/after 03:00 WIB → current calendar day
  const logicalDate = hour < CUTOFF_HOUR 
    ? subDays(wibDate, 1) 
    : wibDate;
  
  // Format as 'YYYY-MM-DD'
  return format(logicalDate, 'yyyy-MM-dd');
}

/**
 * Convert a slot index (0-47) to a time range string.
 * 
 * @param slotIndex - Slot index (0-47)
 * @returns Time range string in format "HH:MM - HH:MM"
 * 
 * @example
 * slotIndexToTime(0)  // Returns: "03:00 - 03:29"
 * slotIndexToTime(1)  // Returns: "03:30 - 03:59"
 * slotIndexToTime(23) // Returns: "14:30 - 14:59"
 * slotIndexToTime(47) // Returns: "02:30 - 02:59"
 * 
 * @throws Error if slotIndex is out of range [0, 47]
 */
export function slotIndexToTime(slotIndex: number): string {
  if (slotIndex < 0 || slotIndex >= TOTAL_SLOTS) {
    throw new Error(`Slot index must be between 0 and ${TOTAL_SLOTS - 1}, got ${slotIndex}`);
  }
  
  // Calculate start time: 03:00 + (slotIndex * 30 minutes)
  // Note: We use a reference date, only the time matters
  const referenceDate = new Date(2025, 0, 15); // Jan 15, 2025
  const logicalDayStart = new Date(referenceDate);
  logicalDayStart.setHours(CUTOFF_HOUR, 0, 0, 0);
  
  const slotStartMinutes = slotIndex * SLOT_DURATION_MINUTES;
  const slotStart = addMinutes(logicalDayStart, slotStartMinutes);
  const slotEnd = addMinutes(slotStart, SLOT_DURATION_MINUTES - 1); // -1 to show 03:29 instead of 03:30
  
  const startTime = format(slotStart, 'HH:mm');
  const endTime = format(slotEnd, 'HH:mm');
  
  return `${startTime} - ${endTime}`;
}

/**
 * Convert a timestamp to its corresponding slot index.
 * 
 * Algorithm:
 * 1. Convert timestamp to WIB timezone
 * 2. Calculate minutes since logical day start (03:00 WIB)
 * 3. Divide by 30 to get slot index
 * 4. Handle wraparound for times before 03:00 (slots 46-47)
 * 
 * @param timestamp - Unix timestamp in milliseconds (defaults to current time)
 * @returns Slot index (0-47)
 * 
 * @example
 * timeToSlotIndex(new Date('2025-01-15T03:00:00+07:00').getTime())
 * // Returns: 0 (03:00-03:29)
 * 
 * timeToSlotIndex(new Date('2025-01-15T14:45:00+07:00').getTime())
 * // Returns: 23 (14:30-14:59)
 * 
 * timeToSlotIndex(new Date('2025-01-16T02:30:00+07:00').getTime())
 * // Returns: 47 (02:30-02:59, next calendar day but same logical day)
 */
export function timeToSlotIndex(timestamp: number = Date.now()): number {
  // Convert to WIB timezone
  const wibDate = toZonedTime(timestamp, TIMEZONE);
  
  const hour = wibDate.getHours();
  const minute = wibDate.getMinutes();
  
  // Calculate total minutes since midnight
  const minutesSinceMidnight = hour * 60 + minute;
  
  // Calculate minutes since logical day start (03:00)
  let minutesSinceLogicalDayStart: number;
  
  if (hour >= CUTOFF_HOUR) {
    // On or after 03:00 → same day
    minutesSinceLogicalDayStart = minutesSinceMidnight - (CUTOFF_HOUR * 60);
  } else {
    // Before 03:00 → this is end of previous logical day
    // Calculate minutes from 03:00 previous day to now
    // = 24 hours - 03:00 + current time
    minutesSinceLogicalDayStart = (24 - CUTOFF_HOUR) * 60 + minutesSinceMidnight;
  }
  
  // Convert to slot index (floor division by 30)
  const slotIndex = Math.floor(minutesSinceLogicalDayStart / SLOT_DURATION_MINUTES);
  
  // Clamp to valid range [0, 47]
  return Math.max(0, Math.min(slotIndex, TOTAL_SLOTS - 1));
}

/**
 * Check if a given slot index matches the current time slot.
 * 
 * @param slotIndex - Slot index to check (0-47)
 * @param timestamp - Unix timestamp in milliseconds (defaults to current time)
 * @returns true if the slot matches the current time slot, false otherwise
 * 
 * @example
 * // If current time is 14:45 WIB
 * isCurrentSlot(23) // Returns: true (14:30-14:59)
 * isCurrentSlot(24) // Returns: false
 */
export function isCurrentSlot(slotIndex: number, timestamp: number = Date.now()): boolean {
  if (slotIndex < 0 || slotIndex >= TOTAL_SLOTS) {
    return false;
  }
  
  const currentSlotIndex = timeToSlotIndex(timestamp);
  return slotIndex === currentSlotIndex;
}

/**
 * Get the start timestamp for a given logical day and slot index.
 * 
 * @param logicalDay - Logical day as 'YYYY-MM-DD' string
 * @param slotIndex - Slot index (0-47)
 * @returns Unix timestamp in milliseconds for the slot start time in WIB
 * 
 * @example
 * getSlotStartTime('2025-01-15', 0)
 * // Returns timestamp for 2025-01-15 03:00:00 WIB
 * 
 * getSlotStartTime('2025-01-15', 47)
 * // Returns timestamp for 2025-01-16 02:30:00 WIB (next calendar day)
 */
export function getSlotStartTime(logicalDay: string, slotIndex: number): number {
  if (slotIndex < 0 || slotIndex >= TOTAL_SLOTS) {
    throw new Error(`Slot index must be between 0 and ${TOTAL_SLOTS - 1}, got ${slotIndex}`);
  }
  
  // Parse logical day
  const [year, month, day] = logicalDay.split('-').map(Number);
  
  // Create date at logical day start (03:00 WIB)
  // Note: month is 0-indexed in Date constructor
  const logicalDayStartLocal = new Date(year, month - 1, day, CUTOFF_HOUR, 0, 0, 0);
  
  // Convert to WIB timezone (create a Date object in WIB)
  const logicalDayStartWIB = fromZonedTime(logicalDayStartLocal, TIMEZONE);
  
  // Add slot offset
  const slotStartMinutes = slotIndex * SLOT_DURATION_MINUTES;
  const slotStart = addMinutes(logicalDayStartWIB, slotStartMinutes);
  
  return slotStart.getTime();
}

/**
 * Get the end timestamp for a given logical day and slot index.
 * 
 * @param logicalDay - Logical day as 'YYYY-MM-DD' string
 * @param slotIndex - Slot index (0-47)
 * @returns Unix timestamp in milliseconds for the slot end time in WIB
 * 
 * @example
 * getSlotEndTime('2025-01-15', 0)
 * // Returns timestamp for 2025-01-15 03:29:59.999 WIB
 */
export function getSlotEndTime(logicalDay: string, slotIndex: number): number {
  const startTime = getSlotStartTime(logicalDay, slotIndex);
  // End time is 30 minutes minus 1 millisecond after start
  return startTime + SLOT_DURATION_MS - 1;
}

/**
 * Calculate how many 30-minute slots a duration spans.
 * 
 * @param durationMs - Duration in milliseconds
 * @returns Number of slots (ceiling division)
 * 
 * @example
 * durationToSlots(1800000)  // 30 min → 1 slot
 * durationToSlots(3600000)  // 60 min → 2 slots
 * durationToSlots(2700000)  // 45 min → 2 slots (ceiling)
 */
export function durationToSlots(durationMs: number): number {
  return Math.ceil(durationMs / SLOT_DURATION_MS);
}

/**
 * Calculate duration in milliseconds for a given number of slots.
 * 
 * @param slots - Number of slots
 * @returns Duration in milliseconds
 * 
 * @example
 * slotsToDuration(1)  // Returns: 1800000 (30 min)
 * slotsToDuration(2)  // Returns: 3600000 (60 min)
 */
export function slotsToDuration(slots: number): number {
  return slots * SLOT_DURATION_MS;
}
