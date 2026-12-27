# Utility Functions

## Logical Day Utilities

This module provides time and slot management utilities for the 48-slot timeline system with 03:00 WIB cutoff.

### Core Concepts

- **Logical Day**: A 24-hour period from 03:00 WIB to 02:59 WIB next calendar day
- **48 Slots**: Each slot represents 30 minutes (0-47)
- **Timezone**: Asia/Jakarta (WIB = UTC+7)

### Usage Examples

```typescript
import {
  calculateLogicalDay,
  slotIndexToTime,
  timeToSlotIndex,
  isCurrentSlot,
  getSlotStartTime,
  getSlotEndTime,
  durationToSlots,
  slotsToDuration,
} from '@/utils';

// Calculate logical day for a timestamp
const logicalDay = calculateLogicalDay();
// Returns: "2025-01-15" (current logical day)

// Before 03:00 WIB returns previous calendar day
const timestamp1 = new Date('2025-01-15T02:30:00+07:00').getTime();
calculateLogicalDay(timestamp1);
// Returns: "2025-01-14"

// At/after 03:00 WIB returns current calendar day
const timestamp2 = new Date('2025-01-15T03:00:00+07:00').getTime();
calculateLogicalDay(timestamp2);
// Returns: "2025-01-15"

// Convert slot index to time range string
slotIndexToTime(0);  // "03:00 - 03:29"
slotIndexToTime(23); // "14:30 - 14:59"
slotIndexToTime(47); // "02:30 - 02:59"

// Convert timestamp to slot index
const now = new Date('2025-01-15T14:45:00+07:00').getTime();
timeToSlotIndex(now); // Returns: 23

// Check if a slot is the current time slot
isCurrentSlot(23, now); // Returns: true

// Get slot start/end timestamps
const startTime = getSlotStartTime('2025-01-15', 0);
// Returns: Unix timestamp for 2025-01-15 03:00:00 WIB

const endTime = getSlotEndTime('2025-01-15', 0);
// Returns: Unix timestamp for 2025-01-15 03:29:59.999 WIB

// Convert between duration and slot count
durationToSlots(45 * 60 * 1000); // 45 min → 2 slots (ceiling)
slotsToDuration(2);               // 2 slots → 60 min (1800000 ms)
```

### Slot Mapping Reference

```
Slot 0:  03:00 - 03:29
Slot 1:  03:30 - 03:59
Slot 2:  04:00 - 04:29
...
Slot 23: 14:30 - 14:59
Slot 24: 15:00 - 15:29
...
Slot 41: 23:30 - 23:59
Slot 42: 00:00 - 00:29 (next calendar day)
Slot 43: 00:30 - 00:59
...
Slot 47: 02:30 - 02:59
```

### Requirements

- **FR-1**: Logical Day Timeline Management
- **FR-13**: Midnight Crossover Handling
- **Design §8.1**: Logical Day Calculation Algorithm

### Testing

Run tests with:

```bash
npm test src/utils/logicalDay.test.ts
```

All 47 tests cover:
- Logical day calculation (before/after cutoff)
- Slot to time conversion
- Time to slot conversion
- Current slot detection
- Midnight crossover handling
- Roundtrip conversions
