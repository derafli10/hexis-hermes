# Design Document: Hexis × Hermes MVP v1.4

## Overview

Hexis × Hermes v1.4 is a time management ecosystem consisting of an Android client (Hexis) and a Windows 11 bridge application (Hermes) with local AI accountability. The system features a 48-slot timeline planner with Logical Day cutoff at 03:00 WIB, a hardened timer engine for Android 15, FastAPI bridge on Windows 11 connecting to Ollama (Gemma) in WSL2, and Telegram-based AI accountability. The architecture emphasizes offline-first operation, anti-split-brain protocols, and native platform integration.

Hexis is built with Expo CNG (Continuous Native Generation) targeting Android 15 on the Infinix Hot 60 Pro+ (XOS). Hermes runs as a native Windows 11 application using Python 3.11+ FastAPI, connecting to Ollama in WSL2 for local LLM inference. All data synchronization occurs over Tailscale (port 8765) with SQLite as the primary data store on both platforms. The UI follows a 100% Warm Alabaster Light Mode design language.

## Architecture

### System Topology

```
┌─────────────────────────────────────────────────────────────────┐
│                        HEXIS × HERMES v1.4                      │
│                     Time Management Ecosystem                    │
└─────────────────────────────────────────────────────────────────┘

┌────────────────────────┐         ┌──────────────────────────────┐
│   ANDROID CLIENT       │         │   WINDOWS 11 BRIDGE          │
│   (Hexis)              │◄───────►│   (Hermes)                   │
│                        │ Tailscale│                              │
│  ┌──────────────────┐ │  :8765   │  ┌────────────────────────┐ │
│  │ 48-Slot Timeline │ │          │  │  FastAPI Bridge        │ │
│  │ Planner          │ │          │  │  (Python 3.11+)        │ │
│  └──────────────────┘ │          │  └────────────────────────┘ │
│                        │          │            │                 │
│  ┌──────────────────┐ │          │            ▼                 │
│  │ Timer Engine     │ │          │  ┌────────────────────────┐ │
│  │ (State Machine)  │ │          │  │  Sessions DB           │ │
│  └──────────────────┘ │          │  │  (SQLite)              │ │
│                        │          │  └────────────────────────┘ │
│  ┌──────────────────┐ │          │            │                 │
│  │ SQLite Store     │ │          │            ▼                 │
│  │ (tasks, blocks)  │ │          │  ┌────────────────────────┐ │
│  └──────────────────┘ │          │  │  Telegram Router       │ │
│                        │          │  │  (python-telegram-bot) │ │
│  ┌──────────────────┐ │          │  └────────────────────────┘ │
│  │ Notifee ALARM    │ │          │            │                 │
│  │ + AlarmManager   │ │          │            ▼                 │
│  └──────────────────┘ │          │  ┌────────────────────────┐ │
│                        │          │  │  WSL2 Integration      │ │
│  ┌──────────────────┐ │          │  │  (Ollama Gemma)        │ │
│  │ BootReceiver     │ │          │  │  localhost:11434/v1    │ │
│  └──────────────────┘ │          │  └────────────────────────┘ │
└────────────────────────┘          └──────────────────────────────┘
         │                                      │
         │                                      │
         └──────────────┬───────────────────────┘
                        │
                        ▼
              ┌──────────────────┐
              │  Telegram Cloud  │
              │  (Bot API)       │
              └──────────────────┘
```

### Component Topology

#### Android Client (Hexis)
- **Platform**: Android 15, Infinix Hot 60 Pro+ (XOS)
- **Framework**: Expo SDK 52.0.0 with CNG (Continuous Native Generation)
- **Language**: TypeScript (React Native), Kotlin (native modules)
- **Database**: SQLite (expo-sqlite)
- **UI**: React Native, Warm Alabaster Light Mode (100%)
- **Notifications**: Notifee + AlarmManager (USAGE_ALARM, bypassDnd)
- **Network**: Expo fetch, Tailscale connectivity

#### Windows 11 Bridge (Hermes)
- **Platform**: Windows 11 (NTFS native, no WSL monorepo)
- **Framework**: FastAPI (Python 3.11+)
- **Language**: Python
- **Database**: SQLite (Python sqlite3)
- **AI Engine**: Ollama (Gemma model) in WSL2
- **Telegram**: python-telegram-bot library
- **Network**: FastAPI server on port 8765 (Tailscale)

#### Communication Protocol
- **Transport**: HTTP/HTTPS over Tailscale
- **Port**: 8765 (FastAPI server)
- **Data Format**: JSON
- **Sync Strategy**: Android → Windows (outbox pattern)
- **Anti-Split-Brain**: Laptop is single source of truth for sessions

## Data Models

### Android SQLite Schema (hexis.db)

#### Table: tasks
```sql
CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('PENDING', 'DONE')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
```

**Fields**:
- `id`: UUID (TEXT), primary key
- `title`: Task description (TEXT, NOT NULL)
- `status`: Task status (TEXT, CHECK constraint: 'PENDING' | 'DONE')
- `created_at`: Unix timestamp milliseconds (INTEGER)
- `updated_at`: Unix timestamp milliseconds (INTEGER)

#### Table: schedule_blocks
```sql
CREATE TABLE schedule_blocks (
  id TEXT PRIMARY KEY,
  task_id TEXT,
  logical_day TEXT NOT NULL,
  slot_index INTEGER NOT NULL CHECK(slot_index >= 0 AND slot_index < 48),
  duration_ms INTEGER NOT NULL CHECK(duration_ms > 0),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL,
  UNIQUE(logical_day, slot_index)
);
```

**Fields**:
- `id`: UUID (TEXT), primary key
- `task_id`: Foreign key to tasks.id (TEXT, nullable)
- `logical_day`: Date string 'YYYY-MM-DD' (TEXT, NOT NULL)
- `slot_index`: 0-47 index in 48-slot timeline (INTEGER, CHECK constraint)
- `duration_ms`: Block duration in milliseconds (INTEGER, > 0)
- `created_at`: Unix timestamp milliseconds (INTEGER)
- `updated_at`: Unix timestamp milliseconds (INTEGER)
- **Unique constraint**: (logical_day, slot_index) - one block per slot per day

#### Table: outbox_events
```sql
CREATE TABLE outbox_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  synced_at INTEGER
);
```

**Fields**:
- `id`: UUID (TEXT), primary key
- `event_type`: Event type identifier (TEXT, NOT NULL)
- `payload`: JSON string containing event data (TEXT, NOT NULL)
- `created_at`: Unix timestamp milliseconds (INTEGER)
- `synced_at`: Unix timestamp when synced to laptop (INTEGER, nullable)

**Purpose**: Outbox pattern for reliable event delivery to Windows bridge

### Windows SQLite Schema (hermes.db)

#### Table: sessions
```sql
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  block_id TEXT NOT NULL,
  task_title TEXT NOT NULL,
  logical_day TEXT NOT NULL,
  slot_index INTEGER NOT NULL,
  planned_duration_ms INTEGER NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('PLANNED', 'RUNNING_FOCUS', 'RUNNING_BREAK', 'IDLE', 'INTERRUPTED')),
  actual_start_ms INTEGER,
  actual_end_ms INTEGER,
  actual_break_end_ms INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
```

**Fields**:
- `id`: UUID (TEXT), primary key
- `block_id`: Reference to Android schedule_blocks.id (TEXT, NOT NULL)
- `task_title`: Snapshot of task title (TEXT, NOT NULL)
- `logical_day`: Date string 'YYYY-MM-DD' (TEXT, NOT NULL)
- `slot_index`: 0-47 index (INTEGER, NOT NULL)
- `planned_duration_ms`: Planned duration (INTEGER, NOT NULL)
- `state`: Current session state (TEXT, CHECK constraint)
- `actual_start_ms`: Unix timestamp when focus started (INTEGER, nullable)
- `actual_end_ms`: Unix timestamp when focus ended (INTEGER, nullable)
- `actual_break_end_ms`: Unix timestamp when break ended (INTEGER, nullable)
- `created_at`: Unix timestamp milliseconds (INTEGER)
- `updated_at`: Unix timestamp milliseconds (INTEGER)

#### Table: blocks_telemetry
```sql
CREATE TABLE blocks_telemetry (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  timestamp_ms INTEGER NOT NULL,
  metadata TEXT,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
);
```

**Fields**:
- `id`: UUID (TEXT), primary key
- `session_id`: Foreign key to sessions.id (TEXT, NOT NULL)
- `event_type`: Telemetry event type (TEXT, NOT NULL)
- `timestamp_ms`: Event timestamp (INTEGER, NOT NULL)
- `metadata`: JSON string with additional data (TEXT, nullable)
- `created_at`: Record creation timestamp (INTEGER)

#### Table: pending_checkins
```sql
CREATE TABLE pending_checkins (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  checkin_type TEXT NOT NULL CHECK(checkin_type IN ('FOCUS_END', 'BREAK_END')),
  due_at_ms INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
);
```

**Fields**:
- `id`: UUID (TEXT), primary key
- `session_id`: Foreign key to sessions.id (TEXT, NOT NULL)
- `checkin_type`: Type of check-in (TEXT, CHECK: 'FOCUS_END' | 'BREAK_END')
- `due_at_ms`: Unix timestamp when check-in is due (INTEGER, NOT NULL)
- `created_at`: Record creation timestamp (INTEGER)

#### Table: session_checkins
```sql
CREATE TABLE session_checkins (
  id TEXT PRIMARY KEY,
  pending_checkin_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  checkin_type TEXT NOT NULL,
  user_text TEXT,
  audio_path TEXT,
  transcript TEXT,
  responded_at_ms INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (pending_checkin_id) REFERENCES pending_checkins(id) ON DELETE CASCADE,
  FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
);
```

**Fields**:
- `id`: UUID (TEXT), primary key
- `pending_checkin_id`: Foreign key to pending_checkins.id (TEXT, NOT NULL)
- `session_id`: Foreign key to sessions.id (TEXT, NOT NULL)
- `checkin_type`: Type of check-in (TEXT, NOT NULL)
- `user_text`: Text response from user (TEXT, nullable)
- `audio_path`: File path to audio recording (TEXT, nullable)
- `transcript`: Transcribed text from audio (TEXT, nullable)
- `responded_at_ms`: Unix timestamp of response (INTEGER, NOT NULL)
- `created_at`: Record creation timestamp (INTEGER)

#### Table: daily_rollups
```sql
CREATE TABLE daily_rollups (
  id TEXT PRIMARY KEY,
  logical_day TEXT NOT NULL UNIQUE,
  total_sessions INTEGER NOT NULL DEFAULT 0,
  completed_sessions INTEGER NOT NULL DEFAULT 0,
  total_planned_ms INTEGER NOT NULL DEFAULT 0,
  total_actual_ms INTEGER NOT NULL DEFAULT 0,
  rollup_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
```

**Fields**:
- `id`: UUID (TEXT), primary key
- `logical_day`: Date string 'YYYY-MM-DD' (TEXT, UNIQUE, NOT NULL)
- `total_sessions`: Count of all sessions (INTEGER, DEFAULT 0)
- `completed_sessions`: Count of completed sessions (INTEGER, DEFAULT 0)
- `total_planned_ms`: Sum of planned durations (INTEGER, DEFAULT 0)
- `total_actual_ms`: Sum of actual durations (INTEGER, DEFAULT 0)
- `rollup_json`: JSON summary of day's activities (TEXT, NOT NULL)
- `created_at`: Record creation timestamp (INTEGER)
- `updated_at`: Record update timestamp (INTEGER)

## Core Subsystems

### 1. 48-Slot Timeline Planner (Android)

**Purpose**: Provide a 48-slot timeline interface for planning time blocks with Logical Day cutoff at 03:00 WIB.

**Key Components**:
- **DailyTimeline48 Screen**: Main timeline UI displaying 48 slots (30-minute intervals)
- **Logical Day Calculator**: Converts wall clock time to logical day dates
- **Block Editor Sheet**: Modal for creating/editing schedule blocks
- **Slot Renderer**: Renders individual time slots with visual indicators

**Logical Day Definition**:
```
Logical Day starts at 03:00 WIB and ends at 02:59 WIB next calendar day.

Examples:
- 2025-01-15 02:30 WIB → Logical Day 2025-01-14
- 2025-01-15 03:00 WIB → Logical Day 2025-01-15
- 2025-01-15 23:00 WIB → Logical Day 2025-01-15
```

**Slot Index Mapping**:
```
Slot 0:  03:00 - 03:29 WIB
Slot 1:  03:30 - 03:59 WIB
...
Slot 23: 14:30 - 14:59 WIB
Slot 24: 15:00 - 15:29 WIB
...
Slot 47: 02:30 - 02:59 WIB (next calendar day)
```

**Data Flow**:
```
User selects slot(s) → BlockEditorSheet opens
  → User enters task + duration
  → Creates schedule_block record(s)
  → Updates DailyTimeline48 UI
  → Creates outbox_event for sync
```

### 2. Timer Engine (Android)

**Purpose**: Execute scheduled time blocks with accurate timing, notifications, and state management.

**State Machine**:
```
                    ┌─────────┐
                    │ PLANNED │
                    └────┬────┘
                         │ User starts timer
                         ▼
                 ┌──────────────┐
            ┌───►│RUNNING_FOCUS │───┐
            │    └──────────────┘   │ Focus duration complete
            │                       │
            │                       ▼
            │              ┌─────────────────┐
            │              │ RUNNING_BREAK   │
            │              └────────┬────────┘
            │                       │ Break duration complete
            │                       ▼
            │                  ┌────────┐
            └──────────────────┤  IDLE  │
                               └────┬───┘
                                    │
                    ┌───────────────┼───────────────┐
                    │ User cancels  │ Grace timeout │
                    ▼               ▼               ▼
              ┌─────────────┐  ┌────────────┐  Continue
              │INTERRUPTED  │  │   IDLE     │  next session
              └─────────────┘  └────────────┘
```

**States**:
- **PLANNED**: Block exists in schedule but not started
- **RUNNING_FOCUS**: Focus period is active
- **RUNNING_BREAK**: Break period is active
- **IDLE**: Session complete, waiting for user action
- **INTERRUPTED**: Session cancelled or timed out

**Transitions**:
1. `PLANNED → RUNNING_FOCUS`: User taps "Start" on block
2. `RUNNING_FOCUS → RUNNING_BREAK`: Focus duration completes
3. `RUNNING_BREAK → IDLE`: Break duration completes
4. `IDLE → RUNNING_FOCUS`: Grace watchdog allows next session start
5. `* → INTERRUPTED`: User cancels or grace timeout occurs

**Timing Mechanism**:
- **Focus Duration**: Configured per block (e.g., 25 minutes)
- **Break Duration**: 20% of focus duration (e.g., 5 minutes for 25-minute focus)
- **Grace Window**: 10 minutes after break ends (watchdog timeout)

### 3. Session Lookahead Engine (Windows)

**Purpose**: Predict upcoming contiguous sessions and schedule check-ins proactively.

**Algorithm**: Contiguous Session Lookahead

```
ALGORITHM findContiguousSessions(logicalDay, startSlotIndex)
  INPUT: logicalDay (string), startSlotIndex (integer 0-47)
  OUTPUT: list of session objects
  
  sessions ← empty list
  currentSlot ← startSlotIndex
  
  WHILE currentSlot < 48 DO
    block ← queryScheduleBlock(logicalDay, currentSlot)
    
    IF block IS NULL THEN
      BREAK  // No more contiguous blocks
    END IF
    
    session ← createSessionFromBlock(block)
    sessions.append(session)
    
    // Calculate next slot index
    slotsUsed ← ceiling(block.duration_ms / 1800000)  // 30 min = 1800000 ms
    currentSlot ← currentSlot + slotsUsed
  END WHILE
  
  RETURN sessions
END ALGORITHM
```

**Preconditions**:
- `logicalDay` is a valid date string 'YYYY-MM-DD'
- `startSlotIndex` is in range [0, 47]
- Schedule blocks are stored in database

**Postconditions**:
- Returns list of contiguous sessions starting from `startSlotIndex`
- Empty list if no blocks found
- Sessions are ordered by slot index

**Example**:
```
Input: logicalDay='2025-01-15', startSlotIndex=0
Blocks in DB:
  - Slot 0: "Deep Work" (60 min = 2 slots)
  - Slot 2: "Email" (30 min = 1 slot)
  - Slot 3: Empty
Output: [Session(Deep Work, slot=0), Session(Email, slot=2)]
```

### 4. Telegram Router (Windows)

**Purpose**: Handle bidirectional communication between AI and user via Telegram.

**Message Flow**:
```
Outbound (AI → User):
  Check-in due → Router generates message
    → Telegram Bot API sends message
    → User receives notification

Inbound (User → AI):
  User sends text/audio → Telegram Bot API receives
    → Router parses message
    → Routes to appropriate handler
    → Updates database
    → Sends acknowledgment
```

**Message Types**:
- **Check-In Request**: "🔔 Session complete! What did you accomplish?"
- **User Text Response**: Free-form text answer
- **User Audio Response**: Voice message (triggers faster-whisper transcription)
- **Command Messages**: /status, /skip, /cancel

**Handlers**:
- `handleFocusEndCheckin()`: Process focus period completion
- `handleBreakEndCheckin()`: Process break period completion
- `handleTextResponse()`: Store text check-in
- `handleAudioResponse()`: Transcribe and store audio check-in
- `handleCommand()`: Execute bot commands

## State Machine Specification

### Timer State Machine (Android)

**States**:

| State | Description | Entry Actions | Exit Actions |
|-------|-------------|---------------|--------------|
| PLANNED | Block scheduled, not started | None | Create outbox event |
| RUNNING_FOCUS | Focus period active | Start countdown timer, Show notification, Create session on laptop | Stop timer, Trigger break transition |
| RUNNING_BREAK | Break period active | Start break timer, Update notification | Stop timer, Transition to IDLE |
| IDLE | Session complete, grace window active | Show completion notification, Start grace watchdog | Cancel watchdog |
| INTERRUPTED | Session cancelled or timed out | Log interruption, Clear notifications | Archive session |

**Transitions**:

| From | To | Trigger | Guard | Actions |
|------|----|---------| ------|---------|
| PLANNED | RUNNING_FOCUS | User taps "Start" | Current time ≥ block start time | 1. Create session on laptop<br>2. Start focus timer<br>3. Show ALARM notification |
| RUNNING_FOCUS | RUNNING_BREAK | Focus timer expires | elapsed ≥ focus_duration_ms | 1. Update session state<br>2. Start break timer<br>3. Update notification |
| RUNNING_BREAK | IDLE | Break timer expires | elapsed ≥ break_duration_ms | 1. Update session state<br>2. Start grace watchdog<br>3. Show completion notification |
| IDLE | RUNNING_FOCUS | User starts next block | Within grace window (10 min) | Same as PLANNED → RUNNING_FOCUS |
| IDLE | INTERRUPTED | Grace timeout | grace_elapsed > 10 minutes | 1. Mark session as interrupted<br>2. Clear notifications |
| RUNNING_FOCUS | INTERRUPTED | User cancels | User action | 1. Stop timer<br>2. Mark session as interrupted<br>3. Clear notifications |
| RUNNING_BREAK | INTERRUPTED | User cancels | User action | Same as above |

**Invariants**:
- Only one block can be in RUNNING_FOCUS or RUNNING_BREAK state at a time
- IDLE state must have a grace watchdog timer active
- All timing is based on Unix timestamps (milliseconds)
- Notifications must have USAGE_ALARM category and bypassDnd=true

### Session Lifecycle (Windows)

**States**:

| State | Description | Triggers Check-In? |
|-------|-------------|-------------------|
| PLANNED | Awaiting Android start | No |
| RUNNING_FOCUS | Focus period active on Android | No (Android is running) |
| RUNNING_BREAK | Break period active on Android | No (Android is running) |
| IDLE | Focus/break complete, waiting for user response | Yes (FOCUS_END or BREAK_END) |
| INTERRUPTED | Session cancelled or abandoned | No |

**Check-In Triggers**:
1. **FOCUS_END**: When session transitions RUNNING_FOCUS → RUNNING_BREAK → IDLE
2. **BREAK_END**: When break completes (optional, based on configuration)

**Check-In Lifecycle**:
```
Session reaches IDLE
  → Create pending_checkin record
  → Schedule Telegram message
  → Wait for user response (text or audio)
  → Receive response via Telegram webhook
  → Create session_checkins record
  → Mark pending_checkin as completed
  → (Optional) Trigger AI analysis
```

## Algorithms

### Algorithm 1: Logical Day Calculation

```
ALGORITHM calculateLogicalDay(wallClockTimestamp)
  INPUT: wallClockTimestamp (Unix milliseconds, WIB timezone)
  OUTPUT: logicalDay (string 'YYYY-MM-DD')
  
  // Constants
  CUTOFF_HOUR ← 3  // 03:00 WIB
  MILLISECONDS_PER_HOUR ← 3600000
  
  // Convert to WIB datetime object
  wibDate ← toDateTime(wallClockTimestamp, timezone='Asia/Jakarta')
  
  // Extract hour
  hour ← wibDate.hour
  
  IF hour < CUTOFF_HOUR THEN
    // Before 03:00 WIB, belongs to previous calendar day
    logicalDate ← wibDate.date - 1 day
  ELSE
    // On or after 03:00 WIB, belongs to current calendar day
    logicalDate ← wibDate.date
  END IF
  
  // Format as 'YYYY-MM-DD'
  logicalDay ← format(logicalDate, 'YYYY-MM-DD')
  
  RETURN logicalDay
END ALGORITHM
```

**Preconditions**:
- `wallClockTimestamp` is valid Unix milliseconds
- Timezone is correctly set to WIB (UTC+7)

**Postconditions**:
- Returns valid date string in 'YYYY-MM-DD' format
- Date correctly reflects logical day based on 03:00 cutoff

**Examples**:
```
Input:  2025-01-15 02:30:00 WIB (1736893800000)
Output: "2025-01-14"

Input:  2025-01-15 03:00:00 WIB (1736895600000)
Output: "2025-01-15"

Input:  2025-01-15 23:30:00 WIB (1736969400000)
Output: "2025-01-15"
```

### Algorithm 2: Contiguous Session Lookahead

```
ALGORITHM lookaheadContiguousSessions(logicalDay, startSlotIndex, maxSessions)
  INPUT: 
    logicalDay (string 'YYYY-MM-DD')
    startSlotIndex (integer 0-47)
    maxSessions (integer, max number of sessions to look ahead)
  OUTPUT: 
    sessions (list of session objects)
  
  sessions ← empty list
  currentSlot ← startSlotIndex
  
  FOR i ← 0 TO maxSessions - 1 DO
    IF currentSlot >= 48 THEN
      BREAK  // Exceeded 48-slot timeline
    END IF
    
    // Query database for block at current slot
    block ← SELECT * FROM schedule_blocks 
            WHERE logical_day = logicalDay 
            AND slot_index = currentSlot
    
    IF block IS NULL THEN
      BREAK  // Gap found, stop lookahead
    END IF
    
    // Create session from block
    session ← {
      id: generateUUID(),
      block_id: block.id,
      task_title: lookupTaskTitle(block.task_id),
      logical_day: logicalDay,
      slot_index: currentSlot,
      planned_duration_ms: block.duration_ms,
      state: 'PLANNED',
      created_at: currentTimestamp()
    }
    
    sessions.append(session)
    
    // Calculate slots consumed by this block
    slotsConsumed ← ceiling(block.duration_ms / 1800000)
    currentSlot ← currentSlot + slotsConsumed
  END FOR
  
  RETURN sessions
END ALGORITHM
```

**Preconditions**:
- `logicalDay` is valid 'YYYY-MM-DD' format
- `startSlotIndex` in range [0, 47]
- `maxSessions` > 0
- Database connection is active

**Postconditions**:
- Returns list of contiguous sessions
- List length ≤ maxSessions
- Sessions are ordered by slot_index
- Empty list if no blocks found at startSlotIndex

**Loop Invariants**:
- `currentSlot` ≤ 48
- All sessions in list are contiguous (no gaps)
- Each session has valid slot_index

### Algorithm 3: Grace Watchdog Timer

```
ALGORITHM graceWatchdog(sessionId, actualBreakEndMs)
  INPUT:
    sessionId (string UUID)
    actualBreakEndMs (Unix milliseconds when break ended)
  OUTPUT:
    action (CONTINUE_NEXT_SESSION | INTERRUPT_SESSION)
  
  // Constants
  GRACE_WINDOW_MS ← 600000  // 10 minutes = 600000 ms
  
  // Calculate grace deadline
  graceDeadlineMs ← actualBreakEndMs + GRACE_WINDOW_MS
  
  // Start watchdog timer
  WHILE currentTimeMs() < graceDeadlineMs DO
    // Check if next session started
    nextSession ← queryNextSession(sessionId)
    
    IF nextSession IS NOT NULL AND nextSession.state = 'RUNNING_FOCUS' THEN
      // User started next session within grace window
      RETURN CONTINUE_NEXT_SESSION
    END IF
    
    // Sleep for 1 second before next check
    sleep(1000)
  END WHILE
  
  // Grace window expired
  updateSessionState(sessionId, 'INTERRUPTED')
  logTelemetry(sessionId, 'GRACE_TIMEOUT', currentTimeMs())
  
  RETURN INTERRUPT_SESSION
END ALGORITHM
```

**Preconditions**:
- `sessionId` exists in database
- `actualBreakEndMs` is valid Unix timestamp
- Session is in IDLE state

**Postconditions**:
- If next session starts within 10 minutes, returns CONTINUE_NEXT_SESSION
- If grace window expires, session marked as INTERRUPTED
- Telemetry event logged

**Timing Behavior**:
```
Break ends at T
Grace window: T to T+10min

Case 1 (Continue):
  T+3min: User starts next session → CONTINUE_NEXT_SESSION

Case 2 (Timeout):
  T+10min: No action → INTERRUPT_SESSION
```

### Algorithm 4: Duplicate Last Non-Empty Day

```
ALGORITHM duplicateLastNonEmptyDay(targetLogicalDay)
  INPUT: targetLogicalDay (string 'YYYY-MM-DD')
  OUTPUT: newBlocks (list of schedule_block objects)
  
  // Find most recent day with blocks before targetLogicalDay
  sourceDay ← SELECT logical_day 
              FROM schedule_blocks 
              WHERE logical_day < targetLogicalDay 
              ORDER BY logical_day DESC 
              LIMIT 1
  
  IF sourceDay IS NULL THEN
    RETURN empty list  // No previous day found
  END IF
  
  // Fetch all blocks from source day
  sourceBlocks ← SELECT * FROM schedule_blocks 
                 WHERE logical_day = sourceDay 
                 ORDER BY slot_index ASC
  
  newBlocks ← empty list
  
  // Duplicate each block to target day
  FOR each block IN sourceBlocks DO
    newBlock ← {
      id: generateUUID(),
      task_id: block.task_id,  // Keep same task reference
      logical_day: targetLogicalDay,  // New target day
      slot_index: block.slot_index,  // Same slot position
      duration_ms: block.duration_ms,  // Same duration
      created_at: currentTimestamp(),
      updated_at: currentTimestamp()
    }
    
    // Insert into database
    INSERT INTO schedule_blocks VALUES (newBlock)
    
    newBlocks.append(newBlock)
  END FOR
  
  RETURN newBlocks
END ALGORITHM
```

**Preconditions**:
- `targetLogicalDay` is valid 'YYYY-MM-DD' format
- `targetLogicalDay` has no existing blocks (should be empty)
- Database connection is active

**Postconditions**:
- All blocks from most recent non-empty day are duplicated to target day
- New blocks have new UUIDs
- Original task references are preserved
- Slot indices are preserved
- Empty list returned if no source day exists

**Example**:
```
Database state:
  2025-01-14: [Block(slot=0, duration=60min), Block(slot=2, duration=30min)]
  2025-01-15: []
  2025-01-16: []

Call: duplicateLastNonEmptyDay("2025-01-16")

Result:
  2025-01-16: [Block(slot=0, duration=60min), Block(slot=2, duration=30min)]
                (new UUIDs, same slots and durations)
```

### Algorithm 5: +1 Shift with Overflow Guard

```
ALGORITHM shiftBlocksForward(logicalDay, startSlotIndex)
  INPUT:
    logicalDay (string 'YYYY-MM-DD')
    startSlotIndex (integer 0-47, insertion point)
  OUTPUT:
    success (boolean)
  
  // Constants
  MAX_SLOT_INDEX ← 47
  SLOT_DURATION_MS ← 1800000  // 30 minutes
  
  // Fetch all blocks from startSlotIndex onwards, ordered by slot
  blocksToShift ← SELECT * FROM schedule_blocks 
                  WHERE logical_day = logicalDay 
                  AND slot_index >= startSlotIndex 
                  ORDER BY slot_index ASC
  
  IF blocksToShift IS EMPTY THEN
    RETURN true  // No blocks to shift
  END IF
  
  // Calculate total slots needed if shifted
  lastBlock ← blocksToShift[last]
  lastBlockSlots ← ceiling(lastBlock.duration_ms / SLOT_DURATION_MS)
  newLastSlotIndex ← lastBlock.slot_index + 1 + lastBlockSlots - 1
  
  IF newLastSlotIndex > MAX_SLOT_INDEX THEN
    // Overflow: would exceed 48-slot boundary
    RETURN false  // Reject shift operation
  END IF
  
  // Shift blocks in reverse order to avoid conflicts
  FOR each block IN reverse(blocksToShift) DO
    newSlotIndex ← block.slot_index + 1
    
    UPDATE schedule_blocks 
    SET slot_index = newSlotIndex,
        updated_at = currentTimestamp()
    WHERE id = block.id
  END FOR
  
  RETURN true
END ALGORITHM
```

**Preconditions**:
- `logicalDay` is valid 'YYYY-MM-DD'
- `startSlotIndex` in range [0, 47]
- Database connection is active
- UNIQUE constraint exists on (logical_day, slot_index)

**Postconditions**:
- If successful: All blocks from startSlotIndex onwards shifted by +1 slot
- If overflow: No changes made, returns false
- Unique constraint never violated during shift

**Loop Invariants**:
- Each update preserves the unique (logical_day, slot_index) constraint
- Reverse iteration prevents update conflicts
- All blocks remain within [0, 47] slot range

**Example**:
```
Before:
  Slot 5: Block A (30 min = 1 slot)
  Slot 6: Block B (60 min = 2 slots)
  Slot 8: Block C (30 min = 1 slot)

Call: shiftBlocksForward("2025-01-15", 6)

After (success):
  Slot 5: Block A (unchanged)
  Slot 7: Block B (shifted +1)
  Slot 9: Block C (shifted +1)

Overflow case:
  Slot 46: Block X (60 min = 2 slots)
  → Last slot would be 47 (46 + 1 + 2 - 1 = 48, exceeds 47)
  → Returns false, no changes
```

## SQLite Transaction Patterns

### Pattern 1: Create Schedule Block with Conflict Resolution

```
TRANSACTION createScheduleBlock(block)
  BEGIN TRANSACTION
  
  TRY
    // Check if slot is already occupied
    existingBlock ← SELECT id FROM schedule_blocks 
                    WHERE logical_day = block.logical_day 
                    AND slot_index = block.slot_index
    
    IF existingBlock IS NOT NULL THEN
      // Slot occupied, attempt +1 shift
      shiftSuccess ← shiftBlocksForward(block.logical_day, block.slot_index)
      
      IF NOT shiftSuccess THEN
        ROLLBACK TRANSACTION
        RETURN error("Cannot shift blocks: overflow")
      END IF
    END IF
    
    // Insert new block
    INSERT INTO schedule_blocks (
      id, task_id, logical_day, slot_index, 
      duration_ms, created_at, updated_at
    ) VALUES (
      block.id, block.task_id, block.logical_day, 
      block.slot_index, block.duration_ms, 
      currentTimestamp(), currentTimestamp()
    )
    
    // Create outbox event for sync
    INSERT INTO outbox_events (
      id, event_type, payload, created_at
    ) VALUES (
      generateUUID(), 'BLOCK_CREATED', 
      toJSON(block), currentTimestamp()
    )
    
    COMMIT TRANSACTION
    RETURN success(block)
    
  CATCH error
    ROLLBACK TRANSACTION
    RETURN error(error.message)
  END TRY
END TRANSACTION
```

### Pattern 2: Session State Transition

```
TRANSACTION transitionSessionState(sessionId, newState, stateData)
  BEGIN TRANSACTION
  
  TRY
    // Fetch current session
    session ← SELECT * FROM sessions WHERE id = sessionId FOR UPDATE
    
    IF session IS NULL THEN
      ROLLBACK TRANSACTION
      RETURN error("Session not found")
    END IF
    
    // Validate state transition
    validTransition ← validateTransition(session.state, newState)
    IF NOT validTransition THEN
      ROLLBACK TRANSACTION
      RETURN error("Invalid state transition")
    END IF
    
    // Update session state
    UPDATE sessions 
    SET state = newState,
        actual_start_ms = stateData.actual_start_ms,
        actual_end_ms = stateData.actual_end_ms,
        actual_break_end_ms = stateData.actual_break_end_ms,
        updated_at = currentTimestamp()
    WHERE id = sessionId
    
    // Log telemetry
    INSERT INTO blocks_telemetry (
      id, session_id, event_type, 
      timestamp_ms, metadata, created_at
    ) VALUES (
      generateUUID(), sessionId, 
      'STATE_TRANSITION',
      currentTimestamp(),
      toJSON({from: session.state, to: newState}),
      currentTimestamp()
    )
    
    // Create check-in if transitioning to IDLE
    IF newState = 'IDLE' THEN
      INSERT INTO pending_checkins (
        id, session_id, checkin_type, 
        due_at_ms, created_at
      ) VALUES (
        generateUUID(), sessionId, 'FOCUS_END',
        currentTimestamp(), currentTimestamp()
      )
    END IF
    
    COMMIT TRANSACTION
    RETURN success(session)
    
  CATCH error
    ROLLBACK TRANSACTION
    RETURN error(error.message)
  END TRY
END TRANSACTION
```

### Pattern 3: Outbox Processing (Android → Windows Sync)

```
TRANSACTION processOutboxBatch(batchSize)
  BEGIN TRANSACTION
  
  TRY
    // Fetch unsynchronized events
    events ← SELECT * FROM outbox_events 
             WHERE synced_at IS NULL 
             ORDER BY created_at ASC 
             LIMIT batchSize
    
    IF events IS EMPTY THEN
      COMMIT TRANSACTION
      RETURN success(0)
    END IF
    
    successfulSyncs ← 0
    
    FOR each event IN events DO
      // Send to Windows bridge
      response ← httpPost(
        'http://hermes.tailscale:8765/api/events',
        body: event.payload,
        headers: {'Content-Type': 'application/json'}
      )
      
      IF response.status = 200 THEN
        // Mark as synced
        UPDATE outbox_events 
        SET synced_at = currentTimestamp() 
        WHERE id = event.id
        
        successfulSyncs ← successfulSyncs + 1
      ELSE
        // Log sync failure but continue batch
        logError('Outbox sync failed', event.id, response.status)
      END IF
    END FOR
    
    COMMIT TRANSACTION
    RETURN success(successfulSyncs)
    
  CATCH error
    ROLLBACK TRANSACTION
    RETURN error(error.message)
  END TRY
END TRANSACTION
```

## Native Android Integration

### 1. BootCompletedReceiver (Kotlin)

**Purpose**: Reinitialize timer engine after device reboot.

**File**: `android/app/src/main/java/com/hexis/BootCompletedReceiver.kt`

```kotlin
package com.hexis

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log

class BootCompletedReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED) {
            Log.d("BootCompletedReceiver", "Device boot detected")
            
            // Read SharedPreferences mirror
            val prefs = context.getSharedPreferences("timer_state", Context.MODE_PRIVATE)
            val activeSessionId = prefs.getString("active_session_id", null)
            val timerState = prefs.getString("timer_state", null)
            
            if (activeSessionId != null && timerState != null) {
                Log.d("BootCompletedReceiver", "Restoring timer: session=$activeSessionId state=$timerState")
                
                // Reinitialize timer engine
                val restoreIntent = Intent(context, MainActivity::class.java).apply {
                    action = "RESTORE_TIMER"
                    putExtra("session_id", activeSessionId)
                    putExtra("timer_state", timerState)
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK
                }
                context.startActivity(restoreIntent)
            }
        }
    }
}
```

**AndroidManifest.xml Registration**:
```xml
<receiver
    android:name=".BootCompletedReceiver"
    android:enabled="true"
    android:exported="true">
    <intent-filter>
        <action android:name="android.intent.action.BOOT_COMPLETED" />
    </intent-filter>
</receiver>

<uses-permission android:name="android.permission.RECEIVE_BOOT_COMPLETED" />
```

### 2. SharedPreferences Mirror (Kotlin)

**Purpose**: Persist timer state to survive process death and reboots.

**File**: `android/app/src/main/java/com/hexis/TimerStateModule.kt`

```kotlin
package com.hexis

import android.content.Context
import com.facebook.react.bridge.*

class TimerStateModule(reactContext: ReactApplicationContext) : 
    ReactContextBaseJavaModule(reactContext) {
    
    override fun getName() = "TimerState"
    
    @ReactMethod
    fun saveTimerState(sessionId: String, state: String, promise: Promise) {
        try {
            val prefs = reactApplicationContext
                .getSharedPreferences("timer_state", Context.MODE_PRIVATE)
            
            prefs.edit().apply {
                putString("active_session_id", sessionId)
                putString("timer_state", state)
                putLong("saved_at", System.currentTimeMillis())
                apply()
            }
            
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("SAVE_ERROR", e.message, e)
        }
    }
    
    @ReactMethod
    fun loadTimerState(promise: Promise) {
        try {
            val prefs = reactApplicationContext
                .getSharedPreferences("timer_state", Context.MODE_PRIVATE)
            
            val sessionId = prefs.getString("active_session_id", null)
            val state = prefs.getString("timer_state", null)
            val savedAt = prefs.getLong("saved_at", 0)
            
            val result = Arguments.createMap().apply {
                putString("sessionId", sessionId)
                putString("state", state)
                putDouble("savedAt", savedAt.toDouble())
            }
            
            promise.resolve(result)
        } catch (e: Exception) {
            promise.reject("LOAD_ERROR", e.message, e)
        }
    }
    
    @ReactMethod
    fun clearTimerState(promise: Promise) {
        try {
            val prefs = reactApplicationContext
                .getSharedPreferences("timer_state", Context.MODE_PRIVATE)
            
            prefs.edit().clear().apply()
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("CLEAR_ERROR", e.message, e)
        }
    }
}
```

### 3. Notifee Integration (TypeScript)

**Purpose**: Display persistent ALARM notifications with bypassDnd capability.

**File**: `src/services/NotificationService.ts`

```typescript
import notifee, { 
  AndroidCategory, 
  AndroidImportance,
  TriggerType 
} from '@notifee/react-native';

export class NotificationService {
  private channelId = 'hexis_timer_alarm';
  
  async initialize() {
    // Create notification channel
    await notifee.createChannel({
      id: this.channelId,
      name: 'Timer Alarms',
      importance: AndroidImportance.HIGH,
      sound: 'default',
      vibration: true,
      bypassDnd: true,  // Critical: bypass Do Not Disturb
    });
  }
  
  async showFocusNotification(
    sessionId: string,
    taskTitle: string,
    remainingMs: number
  ) {
    await notifee.displayNotification({
      id: `focus_${sessionId}`,
      title: '🎯 Focus Mode',
      body: taskTitle,
      android: {
        channelId: this.channelId,
        category: AndroidCategory.ALARM,  // USAGE_ALARM
        importance: AndroidImportance.HIGH,
        ongoing: true,  // Persistent notification
        progress: {
          max: 100,
          current: 0,  // Updated via progress updates
        },
        actions: [
          {
            title: 'Cancel',
            pressAction: { id: 'cancel' },
          },
        ],
      },
    });
  }
  
  async updateProgress(sessionId: string, percentComplete: number) {
    await notifee.displayNotification({
      id: `focus_${sessionId}`,
      android: {
        channelId: this.channelId,
        progress: {
          max: 100,
          current: Math.round(percentComplete),
        },
      },
    });
  }
  
  async showBreakNotification(sessionId: string, breakDurationMs: number) {
    await notifee.displayNotification({
      id: `break_${sessionId}`,
      title: '☕ Break Time',
      body: `${breakDurationMs / 60000} minute break`,
      android: {
        channelId: this.channelId,
        category: AndroidCategory.ALARM,
        importance: AndroidImportance.HIGH,
        ongoing: true,
      },
    });
  }
  
  async cancelNotification(sessionId: string) {
    await notifee.cancelNotification(`focus_${sessionId}`);
    await notifee.cancelNotification(`break_${sessionId}`);
  }
}
```

### 4. AlarmManager Integration (Kotlin)

**Purpose**: Trigger timer transitions even when app is in background or device is in Doze mode.

**File**: `android/app/src/main/java/com/hexis/AlarmManagerModule.kt`

```kotlin
package com.hexis

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import com.facebook.react.bridge.*

class AlarmManagerModule(reactContext: ReactApplicationContext) : 
    ReactContextBaseJavaModule(reactContext) {
    
    override fun getName() = "AlarmManager"
    
    @ReactMethod
    fun scheduleExactAlarm(
        alarmId: String,
        triggerAtMs: Double,
        promise: Promise
    ) {
        try {
            val alarmManager = reactApplicationContext
                .getSystemService(Context.ALARM_SERVICE) as AlarmManager
            
            val intent = Intent(reactApplicationContext, AlarmReceiver::class.java).apply {
                action = "TIMER_ALARM"
                putExtra("alarm_id", alarmId)
            }
            
            val pendingIntent = PendingIntent.getBroadcast(
                reactApplicationContext,
                alarmId.hashCode(),
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                // Android 12+ requires exact alarm permission
                if (alarmManager.canScheduleExactAlarms()) {
                    alarmManager.setExactAndAllowWhileIdle(
                        AlarmManager.RTC_WAKEUP,
                        triggerAtMs.toLong(),
                        pendingIntent
                    )
                    promise.resolve(true)
                } else {
                    promise.reject("PERMISSION_ERROR", "Cannot schedule exact alarms")
                }
            } else {
                alarmManager.setExactAndAllowWhileIdle(
                    AlarmManager.RTC_WAKEUP,
                    triggerAtMs.toLong(),
                    pendingIntent
                )
                promise.resolve(true)
            }
        } catch (e: Exception) {
            promise.reject("ALARM_ERROR", e.message, e)
        }
    }
    
    @ReactMethod
    fun cancelAlarm(alarmId: String, promise: Promise) {
        try {
            val alarmManager = reactApplicationContext
                .getSystemService(Context.ALARM_SERVICE) as AlarmManager
            
            val intent = Intent(reactApplicationContext, AlarmReceiver::class.java)
            val pendingIntent = PendingIntent.getBroadcast(
                reactApplicationContext,
                alarmId.hashCode(),
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            
            alarmManager.cancel(pendingIntent)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("CANCEL_ERROR", e.message, e)
        }
    }
}
```

**AlarmReceiver.kt**:
```kotlin
package com.hexis

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log

class AlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == "TIMER_ALARM") {
            val alarmId = intent.getStringExtra("alarm_id")
            Log.d("AlarmReceiver", "Alarm triggered: $alarmId")
            
            // Send event to React Native
            val triggerIntent = Intent(context, MainActivity::class.java).apply {
                action = "TIMER_ALARM_TRIGGERED"
                putExtra("alarm_id", alarmId)
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            }
            context.startActivity(triggerIntent)
        }
    }
}
```

## Design Tokens & UI Architecture

### Color Palette: Warm Alabaster Light Mode

**File**: `src/theme/tokens.ts`

```typescript
export const tokens = {
  colors: {
    // Primary: Warm Alabaster (Off-White)
    background: '#FAF8F5',         // Alabaster background
    surface: '#FFFFFF',            // Pure white for cards
    surfaceElevated: '#FFFDF9',    // Slightly warm white
    
    // Text
    textPrimary: '#2C2419',        // Dark brown for primary text
    textSecondary: '#5C5248',      // Medium brown for secondary text
    textTertiary: '#8A7F73',       // Light brown for tertiary text
    textDisabled: '#B8AFA3',       // Very light brown for disabled
    
    // Accents
    accentFocus: '#E8A87C',        // Warm terracotta for focus state
    accentBreak: '#A8C5A8',        // Soft sage for break state
    accentSuccess: '#7CAE7A',      // Muted green for success
    accentWarning: '#E8C07C',      // Warm amber for warnings
    accentError: '#D88C8C',        // Soft red for errors
    
    // Borders
    borderDefault: '#E5DFD6',      // Subtle warm gray border
    borderFocus: '#D4C4B0',        // Darker border for focus
    
    // States
    hoverOverlay: 'rgba(44, 36, 25, 0.04)',   // 4% dark brown
    pressedOverlay: 'rgba(44, 36, 25, 0.08)',  // 8% dark brown
    focusRing: 'rgba(232, 168, 124, 0.3)',    // 30% terracotta
  },
  
  spacing: {
    xs: 4,
    sm: 8,
    md: 16,
    lg: 24,
    xl: 32,
    xxl: 48,
  },
  
  typography: {
    // Font family (System default)
    fontFamily: 'System',
    
    // Font sizes
    h1: { fontSize: 32, lineHeight: 40, fontWeight: '700' },
    h2: { fontSize: 24, lineHeight: 32, fontWeight: '600' },
    h3: { fontSize: 20, lineHeight: 28, fontWeight: '600' },
    body: { fontSize: 16, lineHeight: 24, fontWeight: '400' },
    bodySmall: { fontSize: 14, lineHeight: 20, fontWeight: '400' },
    caption: { fontSize: 12, lineHeight: 16, fontWeight: '400' },
    button: { fontSize: 16, lineHeight: 24, fontWeight: '600' },
  },
  
  borderRadius: {
    sm: 4,
    md: 8,
    lg: 12,
    xl: 16,
    full: 9999,
  },
  
  shadows: {
    sm: {
      shadowColor: '#2C2419',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.05,
      shadowRadius: 2,
      elevation: 1,
    },
    md: {
      shadowColor: '#2C2419',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.08,
      shadowRadius: 4,
      elevation: 3,
    },
    lg: {
      shadowColor: '#2C2419',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.12,
      shadowRadius: 8,
      elevation: 5,
    },
  },
};
```

### Core UI Components

#### 1. DailyTimeline48 Screen

**Purpose**: Main timeline view displaying 48 time slots for the current logical day.

**File**: `src/screens/DailyTimeline48.tsx`

**Component Structure**:
```
DailyTimeline48
├── Header
│   ├── LogicalDayDisplay (e.g., "Thu, Jan 15 2025")
│   └── TodayButton (jump to current logical day)
├── TimelineGrid (FlatList)
│   ├── TimeSlot (x48)
│   │   ├── TimeLabel (e.g., "03:00 - 03:29")
│   │   ├── BlockCard (if scheduled)
│   │   │   ├── TaskTitle
│   │   │   ├── DurationBadge
│   │   │   └── StateIndicator
│   │   └── EmptySlot (if unscheduled)
│   └── CurrentTimeIndicator
└── FloatingActionButton (+ Add Block)
```

**Key Features**:
- Virtualized list (FlatList) for performance
- Current time indicator line (red line at current slot)
- Color-coded blocks based on state (PLANNED, RUNNING_FOCUS, RUNNING_BREAK, IDLE)
- Pull-to-refresh for sync
- Long-press to edit/delete blocks

#### 2. ActiveTimer Screen

**Purpose**: Full-screen timer display during focus/break sessions.

**File**: `src/screens/ActiveTimer.tsx`

**Component Structure**:
```
ActiveTimer
├── TaskTitleHeader
├── CountdownCircle (animated progress ring)
│   ├── RemainingTime (MM:SS)
│   └── ProgressArc (animated)
├── StateIndicator ("Focus" or "Break")
├── SessionInfo
│   ├── SlotRange (e.g., "Slot 12-13")
│   └── LogicalDay
└── ActionButtons
    ├── PauseButton (future feature)
    └── CancelButton
```

**Animations**:
- Progress ring animates smoothly using React Native Reanimated
- Color transitions: accentFocus → accentBreak
- Vibration on state transitions

#### 3. BlockEditorSheet

**Purpose**: Bottom sheet modal for creating/editing schedule blocks.

**File**: `src/components/BlockEditorSheet.tsx`

**Component Structure**:
```
BlockEditorSheet (BottomSheet)
├── SheetHeader
│   ├── Title ("New Block" / "Edit Block")
│   └── CloseButton
├── Form
│   ├── TaskSelector (dropdown)
│   ├── SlotIndexInput (number picker 0-47)
│   ├── DurationInput (minutes picker)
│   └── SlotPreview ("03:00 - 04:29")
└── Actions
    ├── SaveButton
    └── DeleteButton (edit mode only)
```

**Validation**:
- Slot index must be [0-47]
- Duration must be > 0
- Slot conflict detection (shows warning)
- Auto-calculate end slot based on duration

#### 4. Settings Screen

**Purpose**: Configuration and preferences.

**File**: `src/screens/Settings.tsx`

**Sections**:
1. **Connection**
   - Windows Bridge URL input
   - Connection status indicator
   - Test Connection button
2. **Notifications**
   - Enable/disable notifications toggle
   - Notification sound picker
   - Vibration toggle
3. **Timer**
   - Default focus duration (minutes)
   - Break ratio (% of focus duration)
   - Grace window (minutes)
4. **Data**
   - Sync Now button
   - Export SQLite database
   - Clear all data (destructive)
5. **About**
   - Version number
   - Build info
   - Licenses

## Components and Interfaces

### Android Components

#### TimerEngine (TypeScript)

**Purpose**: Core timer state machine implementation.

**File**: `src/services/TimerEngine.ts`

**Public Interface**:
```typescript
interface TimerEngine {
  // State management
  startFocus(blockId: string): Promise<void>;
  transitionToBreak(): Promise<void>;
  transitionToIdle(): Promise<void>;
  cancel(): Promise<void>;
  
  // State queries
  getCurrentState(): TimerState;
  getActiveSession(): Session | null;
  getRemainingMs(): number;
  
  // Event listeners
  onStateChange(callback: (state: TimerState) => void): Unsubscribe;
  onTick(callback: (remainingMs: number) => void): Unsubscribe;
  
  // Persistence
  saveState(): Promise<void>;
  restoreState(): Promise<void>;
}

type TimerState = 
  | 'PLANNED' 
  | 'RUNNING_FOCUS' 
  | 'RUNNING_BREAK' 
  | 'IDLE' 
  | 'INTERRUPTED';
```

**Key Methods**:

1. **startFocus(blockId: string)**
   - Validates block exists and is PLANNED
   - Creates session on Windows bridge
   - Starts countdown timer
   - Shows ALARM notification
   - Schedules AlarmManager trigger
   - Transitions to RUNNING_FOCUS

2. **transitionToBreak()**
   - Validates current state is RUNNING_FOCUS
   - Calculates break duration (20% of focus)
   - Updates session state on bridge
   - Updates notification
   - Starts break countdown
   - Transitions to RUNNING_BREAK

3. **transitionToIdle()**
   - Validates current state is RUNNING_BREAK
   - Marks session as complete on bridge
   - Shows completion notification
   - Starts grace watchdog
   - Transitions to IDLE

4. **cancel()**
   - Marks session as INTERRUPTED
   - Cancels all timers and alarms
   - Clears notifications
   - Syncs to bridge

#### DatabaseService (TypeScript)

**Purpose**: SQLite operations wrapper with transaction support.

**File**: `src/services/DatabaseService.ts`

**Public Interface**:
```typescript
interface DatabaseService {
  // Tasks
  createTask(task: Omit<Task, 'id' | 'created_at' | 'updated_at'>): Promise<Task>;
  updateTask(id: string, updates: Partial<Task>): Promise<Task>;
  deleteTask(id: string): Promise<void>;
  getTasks(status?: TaskStatus): Promise<Task[]>;
  
  // Schedule Blocks
  createBlock(block: Omit<ScheduleBlock, 'id' | 'created_at' | 'updated_at'>): Promise<ScheduleBlock>;
  updateBlock(id: string, updates: Partial<ScheduleBlock>): Promise<ScheduleBlock>;
  deleteBlock(id: string): Promise<void>;
  getBlocksByDay(logicalDay: string): Promise<ScheduleBlock[]>;
  getBlockAtSlot(logicalDay: string, slotIndex: number): Promise<ScheduleBlock | null>;
  
  // Outbox
  createOutboxEvent(event: OutboxEvent): Promise<void>;
  getUnsynced OutboxEvents(limit: number): Promise<OutboxEvent[]>;
  markEventSynced(eventId: string): Promise<void>;
  
  // Transactions
  runTransaction<T>(fn: (tx: Transaction) => Promise<T>): Promise<T>;
}
```

#### SyncService (TypeScript)

**Purpose**: Manage outbox processing and sync with Windows bridge.

**File**: `src/services/SyncService.ts`

**Public Interface**:
```typescript
interface SyncService {
  // Manual sync
  syncNow(): Promise<SyncResult>;
  
  // Auto sync
  startAutoSync(intervalMs: number): void;
  stopAutoSync(): void;
  
  // Status
  getSyncStatus(): SyncStatus;
  getLastSyncTime(): number | null;
}

interface SyncResult {
  success: boolean;
  syncedCount: number;
  failedCount: number;
  errors: string[];
}

interface SyncStatus {
  isConnected: boolean;
  pendingEvents: number;
  lastSyncMs: number | null;
}
```

**Sync Algorithm**:
1. Fetch unsynchronized outbox events (batch size: 10)
2. For each event, POST to Windows bridge `/api/events`
3. On success (HTTP 200), mark event as synced
4. On failure, log error and continue batch
5. Return summary of sync operation

### Windows Components

#### FastAPI Application (Python)

**Purpose**: HTTP server exposing endpoints for Android client and Telegram integration.

**File**: `hermes/app.py`

**Endpoints**:

```python
# Event ingestion from Android
POST /api/events
  Request: { event_type: str, payload: dict }
  Response: { success: bool, event_id: str }
  
# Session management
GET /api/sessions/{session_id}
  Response: Session object
  
POST /api/sessions
  Request: Session creation data
  Response: Created session
  
PUT /api/sessions/{session_id}/state
  Request: { state: str, state_data: dict }
  Response: Updated session
  
# Check-ins
GET /api/checkins/pending
  Response: List of pending check-ins
  
POST /api/checkins/{checkin_id}/respond
  Request: { text?: str, audio_path?: str }
  Response: Created session_checkins record
  
# Telegram webhook
POST /api/telegram/webhook
  Request: Telegram Update object
  Response: { ok: bool }
  
# Health check
GET /api/health
  Response: { status: 'ok', version: str }
```

**Startup Sequence**:
1. Initialize SQLite database (create tables if not exist)
2. Start FastAPI server on port 8765
3. Initialize Telegram bot webhook
4. Start background task scheduler
5. Connect to Ollama (verify WSL2 reachability)

#### TelegramRouter (Python)

**Purpose**: Handle Telegram bot interactions and AI responses.

**File**: `hermes/telegram_router.py`

**Key Functions**:

```python
async def send_checkin(checkin: PendingCheckin) -> None:
    """Send check-in request to user via Telegram"""
    
async def handle_text_response(update: Update, context: Context) -> None:
    """Process text message from user"""
    
async def handle_audio_response(update: Update, context: Context) -> None:
    """Process voice message from user"""
    
async def transcribe_audio(audio_path: str) -> str:
    """Transcribe audio using faster-whisper"""
    
async def generate_ai_response(checkin: SessionCheckin) -> str:
    """Generate AI accountability response using Ollama"""
```

**Message Flow**:
```
Pending check-in created
  → send_checkin() formats message
  → Telegram Bot API sends message
  → User responds (text or audio)
  → Telegram webhook triggers handler
  → handle_text_response() or handle_audio_response()
  → Store session_checkins record
  → (Optional) generate_ai_response() via Ollama
  → Send AI response to user
```

#### OllamaClient (Python)

**Purpose**: Interface with Ollama LLM in WSL2.

**File**: `hermes/ollama_client.py`

**Public Interface**:
```python
class OllamaClient:
    def __init__(self, base_url: str = "http://localhost:11434/v1"):
        self.base_url = base_url
        
    async def generate(
        self, 
        prompt: str, 
        model: str = "gemma:2b",
        temperature: float = 0.7
    ) -> str:
        """Generate text completion"""
        
    async def health_check(self) -> bool:
        """Verify Ollama is reachable"""
```

**Prompt Template for Check-In Response**:
```python
CHECKIN_PROMPT = """You are an AI accountability partner for a time management system.

The user just completed a focus session:
Task: {task_title}
Duration: {duration_minutes} minutes
User's response: "{user_text}"

Provide a brief (2-3 sentences) encouraging response that:
1. Acknowledges their progress
2. Asks a clarifying question if needed
3. Keeps them motivated

Response:"""
```

#### WhisperTranscriber (Python)

**Purpose**: Transcribe audio check-ins using faster-whisper.

**File**: `hermes/whisper_transcriber.py`

**Public Interface**:
```python
class WhisperTranscriber:
    def __init__(self, model_size: str = "small"):
        self.model = WhisperModel(model_size, device="cpu", compute_type="int8")
        
    async def transcribe(self, audio_path: str) -> TranscriptionResult:
        """Transcribe audio file to text"""
        
class TranscriptionResult:
    text: str
    language: str
    confidence: float
```

**Transcription Workflow**:
1. Download audio file from Telegram
2. Convert to WAV format (if needed)
3. Run faster-whisper inference
4. Extract text and confidence score
5. Return result for storage

## Correctness Properties

### Property 1: Logical Day Consistency
```
∀ timestamp ∈ [00:00:00, 02:59:59]: 
  calculateLogicalDay(timestamp) = calendar_date - 1 day

∀ timestamp ∈ [03:00:00, 23:59:59]:
  calculateLogicalDay(timestamp) = calendar_date
```

### Property 2: Slot Uniqueness
```
∀ logical_day, slot_index:
  COUNT(schedule_blocks WHERE logical_day = logical_day AND slot_index = slot_index) ≤ 1
```

### Property 3: Session State Transitions
```
∀ session:
  (session.state = RUNNING_FOCUS) ⟹ ∃! countdown_timer
  (session.state = RUNNING_BREAK) ⟹ ∃! break_timer
  (session.state = IDLE) ⟹ ∃! grace_watchdog
```

### Property 4: Grace Window Termination
```
∀ session WHERE state = IDLE:
  LET grace_start = session.actual_break_end_ms
  LET grace_end = grace_start + 600000  // 10 minutes
  
  (current_time > grace_end AND state = IDLE) ⟹ state = INTERRUPTED
```

### Property 5: Outbox Event Ordering
```
∀ event₁, event₂ ∈ outbox_events WHERE synced_at IS NOT NULL:
  (event₁.created_at < event₂.created_at) ⟹ (event₁.synced_at ≤ event₂.synced_at)
```

### Property 6: Contiguous Session Ordering
```
∀ sessions = lookaheadContiguousSessions(day, slot):
  ∀ i ∈ [0, length(sessions) - 2]:
    sessions[i].slot_index + slotsUsed(sessions[i]) = sessions[i+1].slot_index
```

### Property 7: Timer Notification Persistence
```
∀ session WHERE state ∈ {RUNNING_FOCUS, RUNNING_BREAK}:
  ∃ notification WHERE category = ALARM AND bypassDnd = true
```

### Property 8: Break Duration Calculation
```
∀ session:
  break_duration_ms = floor(session.planned_duration_ms * 0.20)
```

### Property 9: Shift Overflow Prevention
```
∀ shift_operation ON logical_day FROM start_slot:
  LET last_block = MAX(schedule_blocks WHERE logical_day = logical_day)
  LET new_end_slot = last_block.slot_index + 1 + slotsUsed(last_block) - 1
  
  shift_operation.success ⟹ (new_end_slot ≤ 47)
```

### Property 10: Check-In Atomicity
```
∀ pending_checkin:
  (∃ session_checkin WHERE pending_checkin_id = pending_checkin.id)
    ⟹ (pending_checkin.created_at < session_checkin.responded_at_ms)
```

## Error Handling

### Error Scenario 1: Slot Conflict on Block Creation

**Condition**: User attempts to create block at occupied slot
**Response**: 
1. Attempt +1 shift of existing blocks
2. If shift succeeds, insert new block
3. If shift fails (overflow), show error: "Cannot add block: timeline full"
**Recovery**: User must manually reorganize blocks or choose different slot

### Error Scenario 2: Windows Bridge Unreachable

**Condition**: Android cannot connect to FastAPI server on port 8765
**Response**:
1. Outbox events accumulate in local SQLite
2. SyncService retries every 60 seconds
3. Show "Offline" indicator in UI
**Recovery**: 
- Auto-reconnects when bridge becomes reachable
- Manual sync via "Sync Now" button

### Error Scenario 3: Timer State Desync After Reboot

**Condition**: Device reboots during active timer session
**Response**:
1. BootCompletedReceiver reads SharedPreferences mirror
2. If active session found, restore timer state
3. Query Windows bridge for authoritative session state
4. Reconcile local and remote state
**Recovery**: Resumes timer or marks session as INTERRUPTED based on elapsed time

### Error Scenario 4: Ollama LLM Unavailable

**Condition**: FastAPI cannot reach Ollama in WSL2
**Response**:
1. Log error: "Ollama connection failed"
2. Skip AI response generation
3. Send generic acknowledgment to user: "Response recorded ✓"
**Recovery**: Health check every 5 minutes, resume AI responses when available

### Error Scenario 5: Faster-Whisper Transcription Failure

**Condition**: Audio transcription fails (corrupt file, unsupported format)
**Response**:
1. Log error with audio file details
2. Store session_checkin with audio_path only (no transcript)
3. Notify user: "Could not transcribe audio. Text saved."
**Recovery**: Manual review of audio file by user

### Error Scenario 6: Duplicate Last Day - No Previous Day

**Condition**: User invokes "Duplicate Last Day" but no previous days exist
**Response**:
1. Show info message: "No previous day to duplicate"
2. Open empty timeline for manual planning
**Recovery**: User manually creates blocks

### Error Scenario 7: AlarmManager Exact Alarm Permission Denied

**Condition**: Android 12+ user denies SCHEDULE_EXACT_ALARM permission
**Response**:
1. Show warning: "Timer may be delayed. Grant exact alarm permission."
2. Fallback to inexact alarms (less reliable)
3. Provide "Open Settings" button to grant permission
**Recovery**: User grants permission, app re-initializes with exact alarms

### Error Scenario 8: SQLite Database Corruption

**Condition**: Database file corrupted (rare, but possible)
**Response**:
1. Catch SQLite error on initialization
2. Attempt database repair using PRAGMA integrity_check
3. If repair fails, rename to hexis.db.backup
4. Create fresh database, lose local data
5. Show error: "Database corrupted. Restored from backup."
**Recovery**: User may lose unsynchronized data; synced data remains on Windows bridge

## Testing Strategy

### Unit Testing Approach

**Framework**: Jest + React Native Testing Library

**Key Test Suites**:

1. **LogicalDayCalculator.test.ts**
   - Test cutoff boundary (02:59:59 vs 03:00:00)
   - Test date transitions across midnight
   - Test timezone handling (WIB = UTC+7)

2. **TimerEngine.test.ts**
   - Test all state transitions (PLANNED → RUNNING_FOCUS → RUNNING_BREAK → IDLE)
   - Test cancellation from each state
   - Test timer accuracy (mocked time progression)
   - Test SharedPreferences persistence

3. **DatabaseService.test.ts**
   - Test CRUD operations on all tables
   - Test transaction rollback on error
   - Test unique constraint enforcement (slot conflicts)
   - Test foreign key cascades

4. **SyncService.test.ts**
   - Test outbox batch processing
   - Test retry logic on HTTP failure
   - Test connection status detection

5. **ContiguousLookahead.test.ts**
   - Test contiguous block detection
   - Test gap detection (stops lookahead)
   - Test slot calculation across multi-slot blocks
   - Test empty schedule (returns empty list)

**Coverage Goal**: >80% line coverage for core business logic

### Property-Based Testing Approach

**Framework**: fast-check (JavaScript/TypeScript property testing)

**Property Test Library**: fast-check

**Properties to Test**:

1. **Property: Logical Day Idempotence**
   ```typescript
   property('calculateLogicalDay is idempotent', 
     fc.integer(), 
     (timestamp) => {
       const day1 = calculateLogicalDay(timestamp);
       const day2 = calculateLogicalDay(timestamp);
       return day1 === day2;
     }
   );
   ```

2. **Property: Slot Shift Reversibility**
   ```typescript
   property('shift forward then backward restores original state',
     fc.array(fc.record({ slot_index: fc.integer(0, 47) })),
     (blocks) => {
       const original = deepClone(blocks);
       shiftBlocksForward(day, 0);
       shiftBlocksBackward(day, 0);
       return deepEqual(blocks, original);
     }
   );
   ```

3. **Property: Session Lookahead Length Bound**
   ```typescript
   property('lookahead never exceeds 48 slots',
     fc.integer(0, 47),
     fc.integer(1, 48),
     (startSlot, maxSessions) => {
       const sessions = lookaheadContiguousSessions(day, startSlot, maxSessions);
       const totalSlots = sessions.reduce((acc, s) => 
         acc + Math.ceil(s.duration_ms / 1800000), 0
       );
       return startSlot + totalSlots <= 48;
     }
   );
   ```

4. **Property: Grace Watchdog Timeout Consistency**
   ```typescript
   property('grace watchdog always fires at break_end + 10 min',
     fc.integer(),
     (breakEndMs) => {
       const timeoutMs = startGraceWatchdog(breakEndMs);
       return timeoutMs === breakEndMs + 600000;
     }
   );
   ```

### Integration Testing Approach

**Framework**: Detox (React Native E2E testing)

**Test Scenarios**:

1. **Full Session Flow**
   - Create task
   - Create schedule block at slot 0
   - Start timer
   - Wait for focus completion (or fast-forward time)
   - Verify break transition
   - Wait for break completion
   - Verify IDLE state

2. **Offline Sync Recovery**
   - Disconnect from Windows bridge
   - Create multiple blocks
   - Verify outbox accumulation
   - Reconnect to bridge
   - Verify auto-sync clears outbox

3. **Reboot Recovery**
   - Start timer session
   - Trigger simulated reboot (via ADB)
   - Verify BootCompletedReceiver restores state
   - Verify timer continues from correct position

4. **Slot Conflict Resolution**
   - Create block at slot 5
   - Attempt to create another block at slot 5
   - Verify +1 shift occurs
   - Verify original block now at slot 6

5. **Telegram Check-In Flow** (Windows bridge)
   - Start session on Android
   - Wait for focus completion
   - Verify Telegram message sent
   - Respond via Telegram (simulated)
   - Verify session_checkins record created

**Test Environment**:
- Android emulator (Android 15, API 35)
- Local FastAPI server (mocked Ollama responses)
- Mocked Telegram bot (no real messages sent)

## Performance Considerations

### Timeline Rendering Optimization

**Challenge**: Rendering 48 slots efficiently without lag

**Solution**:
- Use FlatList with windowSize=10 (render 10 items above/below viewport)
- Implement getItemLayout for consistent slot heights
- Memoize slot components with React.memo
- Use key extractor based on slot_index (stable keys)

**Target**: 60 FPS scrolling performance

### Database Query Optimization

**Challenge**: Frequent queries during timeline navigation

**Solution**:
- Index on (logical_day, slot_index) for fast lookups
- Cache current day's blocks in memory
- Batch inserts/updates during sync
- Use prepared statements for repeated queries

**Target**: <5ms query time for getBlocksByDay()

### Notification Latency

**Challenge**: Timely notifications even when app is backgrounded

**Solution**:
- AlarmManager with EXACT_AND_ALLOW_WHILE_IDLE
- Notifee ALARM category with bypassDnd
- Keep foreground service during RUNNING_FOCUS state
- Wake lock during timer transitions

**Target**: <1 second latency for state transition notifications

### Sync Throughput

**Challenge**: Minimize data transfer and sync time

**Solution**:
- Batch outbox events (10 per request)
- Compress JSON payloads (gzip)
- Incremental sync (only changed data)
- Background sync during idle periods

**Target**: Sync 100 events in <5 seconds over Tailscale

## Security Considerations

### Data at Rest

**Threat**: Unauthorized access to SQLite databases

**Mitigation**:
- Android: Use SQLCipher for encrypted database (future)
- Windows: Store hermes.db in user profile directory (Windows file permissions)
- No plaintext passwords or tokens in database

### Data in Transit

**Threat**: MITM attacks on Tailscale connection

**Mitigation**:
- Tailscale provides WireGuard encryption (end-to-end)
- Verify Tailscale connection before sync
- Implement HTTPS for FastAPI (self-signed cert acceptable over Tailscale)

### Telegram Bot Token

**Threat**: Token exposure allows impersonation

**Mitigation**:
- Store token in environment variable (not hardcoded)
- Use webhook mode (no polling) to minimize token usage
- Implement IP whitelist for webhook endpoint (Telegram IPs only)
- Rotate token if compromised

### Audio File Storage

**Threat**: Voice recordings contain PII

**Mitigation**:
- Store audio files outside of web-accessible directories
- Implement file expiration (delete after 30 days)
- Optionally encrypt audio files at rest
- Provide user control to delete recordings

### Ollama Access Control

**Threat**: Unauthorized access to LLM via exposed port

**Mitigation**:
- Ollama only listens on localhost:11434 (not exposed externally)
- FastAPI accesses via WSL2 bridge (127.0.0.1)
- No authentication needed (localhost-only access)

## Dependencies

### Android (package.json)

```json
{
  "dependencies": {
    "expo": "~52.0.0",
    "expo-sqlite": "~15.0.0",
    "react": "18.3.1",
    "react-native": "0.76.5",
    "@notifee/react-native": "^9.0.0",
    "react-native-reanimated": "~3.16.1",
    "@gorhom/bottom-sheet": "^5",
    "date-fns": "^4.1.0",
    "uuid": "^11.0.3"
  },
  "devDependencies": {
    "@types/react": "~18.3.12",
    "@types/react-native": "~0.76.0",
    "typescript": "^5.3.0",
    "jest": "^29.7.0",
    "@testing-library/react-native": "^12.9.0",
    "detox": "^20.30.3"
  }
}
```

### Windows (requirements.txt)

```txt
fastapi==0.115.6
uvicorn[standard]==0.34.0
python-telegram-bot==21.10
faster-whisper==1.1.0
httpx==0.28.1
pydantic==2.10.5
python-multipart==0.0.20
aiosqlite==0.20.0
```

### System Dependencies

- **Android SDK**: API 35 (Android 15)
- **Python**: 3.11+
- **Ollama**: Latest (Gemma model)
- **WSL2**: Ubuntu 22.04 or later
- **Tailscale**: Latest client on both Android and Windows
