# Implementation Plan: Hexis × Hermes MVP

## Overview

This implementation plan breaks down the Hexis × Hermes MVP into actionable tasks for a 2-day sprint (December 11-12, 2026). The system combines an Android mobile client (Hexis) built with Expo CNG targeting Android 15 (Infinix Hot 60 Pro+ / XOS), and a Windows 11 bridge application (Hermes) using FastAPI with Ollama integration in WSL2. Day 1 establishes core Android functionality with a hardened timer engine and local SQLite/MMKV persistence. Day 2 adds backend synchronization, AI accountability via Telegram, scheduling ergonomics, habit tracking, and end-to-end validation.

**Technology Stack:**
- **Android**: Expo SDK 52.0.0 + CNG, TypeScript, React Native, Kotlin native modules
- **Backend**: FastAPI (Python 3.11+), Ollama (Gemma in WSL2), faster-whisper, python-telegram-bot
- **Data**: SQLite (expo-sqlite, Python aiosqlite), encrypted MMKV + Native SharedPreferences mirror
- **Network**: HTTP over Tailscale (port 8765) with `X-Hexis-Token` authentication

## Tasks

### Day 1: Android Core + Timer Hardening (Friday, Dec 11) — COMPLETED

- [x] 1. Project initialization and environment setup
  - [x] Monorepo structure (`hexis-android/`, `hermes-bridge/`, `docs/`), Expo CNG TypeScript strict mode, core dependencies (`expo-sqlite`, `@notifee/react-native`, `react-native-mmkv`, `date-fns`, `uuid`), Android targetSdk 35 / minSdk 29
  - _Requirements: FR-25, NFR-Performance, NFR-Reliability_

- [x] 2. Design tokens and theming system
  - [x] 2.1 Create design tokens file at `src/theme/tokens.ts` (Warm Alabaster palette, spacing, typography, radii, shadows)
  - [x] 2.2 Create `ThemeProvider` context and `useTheme` hook
  - [x] 2.3 Bundle custom fonts (`Newsreader`, `Inter`, `JetBrains Mono`) and typography helpers
  - _Requirements: FR-21, NFR-Usability_

- [x] 3. SQLite database schema and initialization
  - [x] 3.1 Create `src/database/schema.ts` (`tasks`, `schedule_blocks`, `outbox_events`)
  - [x] 3.2 Create `src/database/DatabaseService.ts` with CRUD, outbox methods, and transaction wrapper
  - _Requirements: FR-1, FR-11, NFR-Reliability_

- [x] 4. Logical Day calculation and time utilities
  - [x] Create `src/utils/logicalDay.ts` (03:00 WIB cutoff, `slotIndexToTime`, `timeToSlotIndex`, `isCurrentSlot`)
  - _Requirements: FR-1, FR-13_

- [x] 5. Core timer state machine implementation
  - [x] 5.1 Create timer state types & presets (`LOCK_IN` 23m/7m, `DEEP_LAB` 50m/10m)
  - [x] 5.2 Implement encrypted MMKV persistence (`TimerPersistence.ts`)
  - [x] 5.3 Implement `TimerEngine.ts` state transitions, validation guards, and SharedPreferences mirror sync
  - [x] 5.4 Implement `useCountdown` hook with 1s tick and completion callbacks
  - [x] 5.5 Implement 10-minute grace watchdog timer
  - _Requirements: FR-3, FR-4, FR-5, FR-12, FR-14_

- [x] 6. Android native module: SharedPreferences mirror
  - [x] 6.1 Create `TimerStateModule.kt` and register in `MainApplication.kt`
  - [x] 6.2 Create `src/services/NativeTimerState.ts` TypeScript bridge
  - _Requirements: FR-5, NFR-Reliability_

- [x] 7. Android native module: BootCompletedReceiver
  - [x] 7.1 Create `BootCompletedReceiver.kt` reading `SharedPreferences("timer_state")`
  - [x] 7.2 Register receiver and `RECEIVE_BOOT_COMPLETED` in `AndroidManifest.xml`
  - [x] 7.3 Handle `RESTORE_TIMER` intent in `MainActivity.kt` (before `super.onCreate`) and `App.tsx`
  - _Requirements: FR-5, FR-14_

- [x] 8. Notifee USAGE_ALARM notifications
  - [x] 8.1 Create `NotificationService.ts` with `hexis_timer_alarm` channel (`bypassDnd: true`, HIGH importance)
  - [x] 8.2 Implement persistent focus notification
  - [x] 8.3 Implement break notification
  - [x] 8.4 Implement completion notification
  - _Requirements: FR-20, FR-3, FR-4, FR-5_

- [x] 9. AlarmManager exact alarm scheduling
  - [x] 9.1 Create `AlarmManagerModule.kt` (`setExactAndAllowWhileIdle`)
  - [x] 9.2 Create `AlarmReceiver.kt` launching `TIMER_ALARM_TRIGGERED`
  - [x] 9.3 Integrate alarm scheduling and cancellation into `TimerEngine.ts`
  - _Requirements: FR-5, FR-20_

- [x] 10. Request Android permissions and battery optimization
  - [x] Create `PermissionsService.ts` (`SCHEDULE_EXACT_ALARM`, `POST_NOTIFICATIONS`, battery optimization exemption)
  - _Requirements: FR-5, FR-25_

- [x] 11. Core UI components library
  - [x] 11.1 `Button.tsx` (high-contrast primary/secondary/danger variants)
  - [x] 11.2 `BlockCard.tsx` (block type colors & execution states)
  - [x] 11.3 `SlotRow.tsx` (60px fixed slot + multi-slot continuation card)
  - [x] 11.4 `TimerDisplay.tsx` (JetBrains Mono countdown + animated ring)
  - _Requirements: FR-1, FR-2, FR-3, FR-4, FR-12, FR-21_

- [x] 12. DailyTimeline48 screen implementation
  - [x] 12.1–12.5 48-slot virtualized FlatList, current time red line, multi-slot block span rendering, day navigation, and "+" FAB
  - _Requirements: FR-1, FR-11, FR-27, NFR-Performance_

- [x] 13. ActiveTimer screen implementation
  - [x] `ActiveTimer.tsx` with countdown subscription, session metadata, and Cancel confirmation flow
  - _Requirements: FR-3, FR-4, FR-21_

- [x] 14. Checkpoint: Day 1 integration testing
  - [x] Add R8/ProGuard keep rules (`RoomDatabase`, `androidx.work`, `com.hexis`, `mmkv`) and build standalone release APK (`./gradlew assembleRelease`)
  - [x] Install and validate on Infinix Hot 60 Pro+ (Android 15 / XOS)
  - [x] TC-01 PASSED: Slot 0 creation & SQLite persistence across app close
  - [x] TC-02 PASSED: Lock-In timer start, `RUNNING_FOCUS` state, persistent notification
  - [x] TC-04 PASSED (with XOS note): Timer state & accurate countdown restored after device reboot (XOS blocks auto-foreground launch from background receiver; opens accurately upon tapping app)
  - [x] TC-07 PASSED: 48-slot timeline, current time indicator, day navigation
  - [x] TC-08 PASSED: Overlapping block / collision validation guard
  - [x] TC-11 PASSED: Force-close app during active timer restores accurate countdown
  - [x] TC-13 PASSED: Midnight crossover (`23:59 → 00:00`) continues timer without changing Logical Day before `03:00 WIB`
  - [ ] **DEFERRED TO FINAL MVP POLISH (Task 31):** TC-05 (bundle custom alarm audio file in `android/app/src/main/res/raw/` and re-verify alarm sound + DND bypass)

---

### Day 2: Backend Integration + AI Accountability + MVP Polish (Saturday, Dec 12)

- [x] 15. Windows FastAPI project initialization
  - [x] 15.1 Create `hermes-bridge/` directory layout: `app/`, `app/database/`, `app/models/`, `app/services/`, `app/routes/`, `app/prompts/`, `data/`, `tmp_audio/`
  - [x] 15.2 Create Python virtual environment (`python -m venv venv`) and install `requirements.txt`: `fastapi`, `uvicorn[standard]`, `python-telegram-bot`, `faster-whisper`, `httpx`, `pydantic`, `aiosqlite`, `python-dotenv`
  - [x] 15.3 Create `app/config.py` loading `.env` variables: `TELEGRAM_BOT_TOKEN`, `AUTHORIZED_USER_ID`, `HEXIS_TOKEN`, `OLLAMA_BASE_URL` (`http://localhost:11434/v1`), `OLLAMA_MODEL` (`gemma4-64k:latest`), `WHISPER_MODEL` (`small`), `DATABASE_PATH` (`./data/hermes.db`)
  - [ ] 15.4 Verify local prerequisites: Ollama reachable from Windows (`http://localhost:11434/v1/models`) and Tailscale IPv4 active
  - _Requirements: FR-15 (Host Service Communication), FR-16 (LLM Service), FR-17 (Telegram Bot), NFR-Security_
  - _Design: Architecture §2.2 (Windows 11 Bridge), Dependencies §13_

- [x] 16. Windows SQLite database schema & repository
  - [x] 16.1 Create `app/database/schema.py` with SQLite tables (WAL mode + foreign keys enabled):
    - `schedule_blocks`: `id` (PK), `task_id`, `task_title`, `block_type` (`LOCK_IN|DEEP_LAB|LIFE`), `logical_day`, `slot_index` (0-47), `duration_ms`, `created_at`, `updated_at`, `UNIQUE(logical_day, slot_index)` *(required for Task 18 Lookahead & daily quota)*
    - `sessions`: `id` (PK), `block_id`, `task_title`, `block_type`, `logical_day`, `slot_index`, `planned_duration_ms`, `state`, `actual_start_ms`, `actual_end_ms`, `actual_break_end_ms`, `created_at`, `updated_at`
    - `blocks_telemetry`: `id` (PK), `event_id` (UNIQUE for idempotency), `session_id` (nullable FK), `event_type`, `timestamp_ms`, `metadata` (JSON), `created_at`
    - `pending_checkins`: `id` (PK), `session_id` (FK), `checkin_type` (`FOCUS_END|BREAK_END|INTERRUPTED`), `status` (`PENDING|SENT|ANSWERED|EXPIRED`), `due_at_ms`, `sent_at_ms`, `created_at`
    - `session_checkins`: `id` (PK), `pending_checkin_id` (FK), `session_id` (FK), `checkin_type`, `user_text`, `audio_path`, `transcript`, `ai_response`, `responded_at_ms`, `created_at`
    - `daily_rollups`: `id` (PK), `logical_day` (UNIQUE), `total_sessions`, `completed_sessions`, `quota_met` (INTEGER 0/1), `streak_count`, `total_planned_ms`, `total_actual_ms`, `rollup_json`, `created_at`, `updated_at`
  - [x] 16.2 Create async `init_database()` in `app/database/db.py` with indices on `logical_day`, `session_id`, `pending_checkins(status)`, and `blocks_telemetry(event_id)`
  - [x] 16.3 Create `app/services/database.py` repository wrapper:
    - Block mirror CRUD: `upsert_schedule_block`, `delete_schedule_block`, `get_blocks_by_day`
    - Session CRUD: `upsert_session`, `update_session_state`, `get_session`, `get_sessions_by_day`
    - Check-in CRUD: `create_pending_checkin`, `mark_checkin_sent`, `mark_checkin_answered`, `get_unsent_pending_checkins`, `get_latest_open_checkin`, `create_session_checkin`, `get_checkins_by_day`
    - Telemetry & idempotency: `has_processed_event(event_id)`, `log_event(...)`
    - Rollup & streak: `recalculate_daily_rollup(logical_day)`, `get_current_streak()`
  - _Requirements: FR-6, FR-9, FR-15, FR-18, FR-19, FR-27, NFR-Reliability_
  - _Design: Data Models §4 (Windows SQLite Schema)_

- [x] 17. FastAPI application, authentication, and endpoints
  - [x] 17.1 Create `app/main.py` with FastAPI `lifespan` manager:
    - On startup: initialize SQLite DB, load Whisper model (or lazy-init), start Telegram Bot polling asynchronously, and flush any unsent `pending_checkins` (sleep/wake recovery for TC-12)
    - On shutdown: stop Telegram Bot cleanly and close HTTP/DB resources
    - Configure CORS middleware for Tailscale subnet and `X-Hexis-Token` auth dependency (`app/routes/auth.py`)
  - [x] 17.2 Implement `POST /api/events` (idempotent event ingestion, protected by `X-Hexis-Token`):
    - Accept single or batch payload: `{ event_id: str, event_type: str, timestamp_ms: int, payload: dict }`
    - Support event types: `BLOCK_CREATED`, `BLOCK_UPDATED`, `BLOCK_DELETED`, `TIMER_STARTED`, `TIMER_FOCUS_END`, `TIMER_BREAK_END`, `TIMER_COMPLETED`, `TIMER_INTERRUPTED`
    - Deduplicate via `event_id` (return `200 OK` with `duplicate: true` if already processed)
    - Side effects: mirror blocks to `schedule_blocks`, upsert `sessions`, update `daily_rollups`, and enqueue + trigger Telegram check-in on `TIMER_FOCUS_END`
  - [x] 17.3 Implement session & history read/write endpoints (protected by `X-Hexis-Token`):
    - `GET /api/sessions/{session_id}` — retrieve session details and linked check-ins
    - `POST /api/sessions` & `PUT /api/sessions/{session_id}/state` — direct session state management
    - `GET /api/days/{logical_day}/checkins` — return check-in transcripts, AI replies, and rollup stats for Android historical view (FR-27)
    - `GET /api/lookahead/{logical_day}/{start_slot_index}` — expose contiguous session lookahead preview
  - [x] 17.4 Implement `GET /api/health` (unauthenticated or token-optional status check):
    - Return `{ status: "ok", version: "1.0.0", ollama_connected: bool, telegram_connected: bool, whisper_ready: bool }`
  - _Requirements: FR-6, FR-15, FR-27, NFR-Performance, NFR-Reliability, NFR-Security_
  - _Design: Components §12.3 (FastAPI Endpoints)_

- [x] 18. Contiguous session lookahead algorithm (Windows)
  - [x] Create `app/services/lookahead.py`
  - [x] Implement `lookahead_contiguous_sessions(logical_day: str, start_slot_index: int, max_sessions: int = 5)`
  - [x] Query Windows `schedule_blocks` starting from `start_slot_index`
  - [x] Calculate slots consumed per block: `math.ceil(duration_ms / 1_800_000)`
  - [x] Traverse contiguous `LOCK_IN` / `DEEP_LAB` blocks until a gap, `LIFE` block, or slot 47 boundary is reached
  - [x] Return ordered session preview list with slot ranges and total focus duration (used in Telegram check-in context and `/status`)
  - _Requirements: FR-3, FR-4_
  - _Design: Algorithms §8.2 (Contiguous Session Lookahead)_

- [x] 19. Outbox event emission & SyncService (Android)
  - [x] 19.1 Wire outbox event emission across Android core flows:
    - Emit `BLOCK_CREATED`, `BLOCK_UPDATED`, `BLOCK_DELETED` into SQLite `outbox_events` inside `DatabaseService` transactions
    - Emit `TIMER_STARTED`, `TIMER_FOCUS_END`, `TIMER_BREAK_END`, `TIMER_COMPLETED`, `TIMER_INTERRUPTED` from `TimerEngine.ts` with UUID `event_id` and full session payload
  - [x] 19.2 Create `src/services/SyncService.ts`:
    - Read `hostUrl` and `hexisToken` from Settings/MMKV config
    - Implement `syncNow()`: fetch unsynced `outbox_events` (batch up to 10, FIFO order), POST to `{hostUrl}/api/events` with `X-Hexis-Token` header, mark `synced_at` on `2xx`
    - Implement exponential backoff retry (max 3 attempts per cycle) and offline-safe queuing (never drop events on timeout/network failure)
    - Implement `startAutoSync(60_000)` / `stopAutoSync()` tied to `AppState` (`active` vs `background`)
  - [x] 19.3 Create `src/services/ConnectivityService.ts`:
    - Ping `GET {hostUrl}/api/health` with 5s timeout
    - Expose connection status (`online | offline | unconfigured`) for Timeline/Settings indicator
    - Automatically trigger `SyncService.syncNow()` when status transitions from `offline → online` (TC-10)
  - _Requirements: FR-8 (Offline Fallback), FR-15 (Host Service Communication), NFR-Reliability, NFR-Security_
  - _Design: Components §12.1 (SyncService), Algorithms §8.6 (Outbox Processing)_

- [x] 20. Ollama client & AI accountability engine (Windows)
  - [x] 20.1 Create `app/services/ollama_client.py`:
    - Implement `OllamaClient` calling `OLLAMA_BASE_URL` (`http://localhost:11434/v1/chat/completions`) via `httpx.AsyncClient`
    - Default model from `.env` (`gemma4-64k:latest`), 30-second request timeout
    - Implement `health_check()` against `/v1/models`
  - [x] 20.2 Create `app/prompts/accountability.py`:
    - Define `CHECKIN_PROMPT` accepting `task_title`, `duration_minutes`, `user_text`, and optional `next_session_preview` (from Lookahead)
    - Instruct concise 2–3 sentence Indonesian/English response matching user's language: acknowledge concrete deliverables or firmly challenge vague excuses with a specific follow-up question
  - [x] 20.3 Implement `generate_ai_response(task_title, duration_minutes, user_text, next_block=None)`:
    - Handle Ollama timeout/connection error gracefully with fallback: `"Response recorded ✓ (AI sedang offline)"` without blocking database save
  - _Requirements: FR-7 (AI Accountability), FR-16 (LLM Service), NFR-Reliability_
  - _Design: Components §12.3 (OllamaClient)_

- [x] 21. faster-whisper voice transcription service (Windows)
  - [x] 21.1 Create `app/services/whisper_transcriber.py`:
    - Initialize `WhisperModel(model_size, device="cpu", compute_type="int8")` using `WHISPER_MODEL` from config
  - [x] 21.2 Implement async-safe `transcribe(audio_path: str) -> TranscriptionResult`:
    - Run inference in `asyncio.to_thread(...)` so FastAPI and Telegram bot never block
    - Support Telegram `.ogg` (Opus) natively via PyAV/FFmpeg; extract `text`, `language`, `duration`, and confidence/probability
  - [x] 21.3 Handle corrupt/empty/unsupported audio gracefully:
    - Log structured error, return `TranscriptionResult(text="", error=str(e))`, and ensure temporary audio file cleanup in `finally` block
  - _Requirements: FR-6 (Check-In Submission), FR-16, NFR-Performance (<15s target), NFR-Reliability_
  - _Design: Components §12.3 (WhisperTranscriber), Error Scenario 5_

- [x] 22. Telegram bot setup & command routing (Windows)
  - [x] 22.1 Create `app/services/telegram_router.py`:
    - Initialize `python-telegram-bot` `Application` with `TELEGRAM_BOT_TOKEN` in async polling mode (integrated with FastAPI `lifespan`)
    - Enforce strict `AUTHORIZED_USER_ID` guard on all handlers (silently reject/log unauthorized chat IDs)
  - [x] 22.2 Implement voice note handler (`MessageHandler(filters.VOICE | filters.AUDIO)`):
    - Download voice file to `tmp_audio/`, transcribe via `WhisperTranscriber`, delete temp file, and pass transcript into the 90-second multi-voice-note merge buffer (Task 23.3)
  - [x] 22.3 Implement text response handler (`MessageHandler(filters.TEXT & ~filters.COMMAND)`):
    - Attach text reply to the latest open `pending_checkins` record (or log as ad-hoc check-in if none pending) and trigger AI accountability reply
  - [x] 22.4 Implement `/status` command handler:
    - Query current Logical Day (03:00 WIB cutoff) blocks, completed sessions, quota fraction (e.g. `5/8`), current streak, and next upcoming block from Lookahead
    - Send concise formatted status report with emoji indicators
  - [x] 22.5 Implement `send_checkin(pending_checkin, session, next_block=None)`:
    - Send `"🔔 Sesi selesai: {task_title} ({duration}m)! Apa output konkret yang berhasil kamu selesaikan? (Balas teks atau voice note)"`
    - Mark `pending_checkins.status = 'SENT'` upon delivery success
  - _Requirements: FR-6, FR-7, FR-9, FR-17, FR-26, NFR-Security_
  - _Design: Components §12.3 (TelegramRouter)_

- [x] 23. Check-in lifecycle, sleep recovery & multi-voice-note merging (Windows)
  - [x] 23.1 Create `app/services/checkin_orchestrator.py`:
    - On `TIMER_FOCUS_END` ingestion: create `pending_checkins` row (`status='PENDING'`) and immediately dispatch via `TelegramRouter.send_checkin(...)`
    - Add wake/recovery worker (`flush_unsent_checkins()`): runs on server startup and every 60s to deliver any queued `PENDING` check-ins after laptop sleep/network outage (TC-12)
  - [x] 23.2 Implement response finalization flow:
    - Persist `session_checkins` record (`user_text` / `transcript`), mark `pending_checkins.status = 'ANSWERED'`
    - Call `OllamaClient.generate_ai_response(...)`, save `ai_response` to `session_checkins`, and reply to user on Telegram
  - [x] 23.3 Implement 90-second multi-voice-note merging (FR-22):
    - On first voice note for an open check-in: start a 90-second `asyncio` timer and reply with brief ack (`"🎙️ Voice note diterima. Kirim lanjutan dalam 90 detik jika ada, atau ketik /done untuk langsung proses."`)
    - Append additional voice note transcripts received within the window in arrival order
    - When timer expires (or `/done` sent): concatenate transcripts, create a single `session_checkins` record, and generate one unified AI response
  - _Requirements: FR-6, FR-7, FR-22, NFR-Reliability_
  - _Design: Components §12.3, Edge Cases (Multi-Voice-Note Merging)_

- [x] 24. Block schema migration (+`block_type`), +1 shift & day duplication (Android)
  - [x] 24.1 Add safe SQLite schema migration in `src/database/schema.ts` & `DatabaseService.ts`:
    - Add `block_type TEXT NOT NULL DEFAULT 'LOCK_IN'` column to `schedule_blocks` (using `PRAGMA table_info` check + `ALTER TABLE` so existing data is preserved)
    - Update `ScheduleBlock` TypeScript type and CRUD queries to store/read `block_type` (`LOCK_IN | DEEP_LAB | LIFE`)
  - [x] 24.2 Create `src/database/blockOperations.ts` — implement `+1 shift with overflow guard`:
    - `shiftBlocksForward(logicalDay, startSlotIndex, shiftBy = 1)`: query blocks from `startSlotIndex` onward, verify `max(slot_index + span - 1) + shiftBy <= 47`, reject if overflow; otherwise shift in descending slot order inside a single transaction
  - [x] 24.3 Implement `duplicateLastNonEmptyDay(targetLogicalDay)`:
    - Find most recent `logical_day < targetLogicalDay` with blocks, clone all blocks with new UUIDs into `targetLogicalDay` (skipping if target already has blocks unless confirmed), and emit `BLOCK_CREATED` outbox events
  - [x] 24.4 Integrate optional conflict resolution ("Geser jadwal di bawahnya (+1 slot)") into block creation flow with rollback on overflow
  - _Requirements: FR-1, FR-2, FR-11, NFR-Reliability_
  - _Design: Algorithms §8.4, §8.5, SQLite Transactions §9.1_

- [x] 25. Full BlockEditorSheet component (Android)
  - [x] Create `src/components/BlockEditorSheet.tsx` (replacing the minimal Day 1 modal in `App.tsx`)
  - [x] Implement task selector: choose existing task from SQLite OR type a new task title inline
  - [x] Implement slot index picker (`0-47`) with live time-range preview (e.g. `"09:00 - 09:59"`)
  - [x] Implement block type selector: **Lock-In** (Blaze Orange, 23m/7m), **Deep-Lab** (Royal Blue, 50m/10m), **Life** (Sage Green, no timer)
  - [x] Implement duration selector: preset defaults (30m Lock-In, 60m Deep-Lab) plus flexible Life durations (`30, 60, 90, 120, 180, 240` min)
  - [x] Validate inputs (`slot [0-47]`, `slot + span <= 48`, title required), offer "+1 Shift" or collision alert on overlap, and disable "Start Focus" button for `LIFE` blocks
  - [x] Add "Duplicate Last Day" quick action button on empty days in `DailyTimeline48.tsx`
  - _Requirements: FR-2, FR-11, FR-21, NFR-Usability_
  - _Design: Core UI Components §10.3 (BlockEditorSheet)_

- [x] 26. Settings screen & encrypted config storage (Android)
  - [x] 26.1 Create `src/services/SettingsService.ts` backed by **encrypted MMKV** (`hexis-settings`) storing: `hostUrl` (Tailscale IP:8765), `hexisToken`, `notificationsEnabled`, `alarmSound`, `vibrationEnabled`, `defaultFocusMin`, `breakRatio`, `graceWindowMin`, `onboardingComplete`
  - [x] 26.2 Create `src/screens/Settings.tsx` accessible from Timeline header gear icon:
    - **Connection:** Host Service URL input, `HEXIS_TOKEN` masked input, live status badge (`Online / Offline`), **"Test Connection"** button calling `/api/health`
    - **Notifications & Alarm:** enable/disable toggle, sound preview button, vibration toggle
    - **Timer:** view/edit focus duration, break ratio, grace window
    - **Data & Sync:** pending outbox counter, **"Sync Now"** button, **"Export Database"** (JSON share/save), **"Clear All Data"** (with confirmation)
    - **About:** app version (`1.0.0`), build info
  - _Requirements: FR-15, FR-18, NFR-Security, NFR-Usability_
  - _Design: Core UI Components §10.4 (Settings Screen)_

- [x] 27. Daily quota tracking & timeline header display (Android)
  - [x] Create `src/services/QuotaService.ts`
  - [x] Implement `calculateDailyQuota(logicalDay)`: count scheduled `LOCK_IN` + `DEEP_LAB` blocks (excluding `LIFE` blocks)
  - [x] Implement `getCompletedBlocks(logicalDay)`: count focus blocks whose task status is `DONE` or completed session logged
  - [x] Implement `getQuotaProgress(logicalDay)` returning `{ completed, total, percentage, met }`
  - [x] Display quota badge in `DailyTimeline48` header (e.g. `"5/8 blocks"` with green checkmark when met) and reset automatically at `03:00 WIB`
  - _Requirements: FR-9 (Quota Tracking)_
  - _Design: Components §12.1_

- [x] 28. Streak tracking & persistence (Android)
  - [x] Create `src/services/StreakService.ts`
  - [x] Add `app_state` key-value table in Android SQLite (or encrypted MMKV) to persist `current_streak` and `last_evaluated_logical_day`
  - [x] Implement `calculateStreak()`: evaluate consecutive past Logical Days (prior to `03:00 WIB` cutoff) where `total > 0` and `completed >= total` (or quota threshold met), resetting to `0` on missed day
  - [x] Display current streak indicator (`🔥 Xd`) in `DailyTimeline48` header alongside quota badge
  - _Requirements: FR-19 (Habit Retention Tracking)_
  - _Design: Components §12.1_

- [x] 29. Onboarding wizard flow (Android)
  - [x] Create `src/screens/Onboarding.tsx` shown on first launch (`!settings.onboardingComplete`):
    - **Step 1 — Welcome:** Hexis × Hermes overview & Logical Day (`03:00 - 02:59 WIB`) concept
    - **Step 2 — Permissions:** Interactive checks/requests for Exact Alarms, Notifications, Battery Optimization exemption, plus XOS Auto-start / Display-over-apps guidance
    - **Step 3 — Connect Hermes Bridge:** Input Tailscale Host Service URL (`http://<tailscale-ip>:8765`) & `HEXIS_TOKEN`, run **"Test Connection"** verifying FastAPI + Ollama + Telegram Bot readiness *(Note: `TELEGRAM_BOT_TOKEN` remains securely on Windows `.env` only)*
    - **Step 4 — Starter Day Plan:** One-tap generate example day plan (2 Lock-In, 1 Deep-Lab, 10 Life blocks) or start blank
  - [x] Persist `onboardingComplete = true` and navigate to `DailyTimeline48`
  - _Requirements: FR-25 (Initial Onboarding Flow), NFR-Security, NFR-Usability_

- [x] 30. Historical day navigation & check-in transcripts (Android)
  - [x] Enhance `DailyTimeline48.tsx` for past Logical Days (`logicalDay < todayLogicalDay`):
    - Add date picker modal triggered by tapping the header date label (in addition to `<` / `>` buttons)
    - Display completed / missed status badges, historical quota achievement, and streak snapshot for the selected day
    - Disable block creation/editing/timer launch on past days (read-only mode)
    - Fetch check-in transcripts & AI responses from `GET /api/days/{logical_day}/checkins` (gracefully showing offline state if unreachable) and display them in a read-only Block Detail sheet when tapping a past block
  - _Requirements: FR-27 (Historical Data Viewing)_

- [ ] 31. Checkpoint: Final MVP Polish (TC-05 Alarm Audio) & Day 2 E2E Validation
  - [ ] **31.1 Deferred Day 1 Fix — Alarm Audio & TC-05 DND Verification:**
    - Bundle alarm audio asset (e.g. `alarm_chime.mp3` / `.wav`) in `hexis-android/android/app/src/main/res/raw/` and configure `sound: 'alarm_chime'` on Notifee `hexis_timer_alarm` channel
    - Rebuild release APK (`./gradlew assembleRelease`), install on Infinix Hot 60 Pro+, enable **DND**, lock screen, and verify **TC-05**: alarm audio & vibration break through DND on focus completion
  - [ ] **31.2 Start Windows Hermes Bridge:**
    - Verify Ollama running in WSL2: `curl http://localhost:11434/v1/models`
    - Start FastAPI + Telegram Bot: `uvicorn app.main:app --host 0.0.0.0 --port 8765`
    - Verify `/api/health` returns `ollama_connected: true` and `telegram_connected: true` over Tailscale IP
  - [ ] **31.3 Execute Day 2 Test Cases (TC-03, TC-06, TC-09, TC-10, TC-12):**
    - Verify **TC-03**: Create block & start session on Android → verify synced to Windows SQLite `schedule_blocks` & `sessions`
    - Verify **TC-06**: Send voice note via Telegram → verify `faster-whisper` transcript (<15s) + Ollama AI accountability reply + multi-voice-note 90s merge (FR-22)
    - Verify **TC-09**: Complete focus cycle on Android → verify `TIMER_FOCUS_END` triggers `FOCUS_END` check-in prompt on Telegram
    - Verify **TC-10**: Enable Airplane Mode on Android, create blocks offline (confirm `outbox_events` queued); disable Airplane Mode → verify auto-sync delivers without duplicates
    - Verify **TC-12**: Put Windows laptop to sleep during active session, finish focus on Android, wake laptop → verify queued outbox/check-ins process and deliver on wake
    - Verify end-to-end flow: Onboarding → Create block → Start timer → Complete focus → DND alarm (TC-05) → Telegram check-in → Voice note → AI reply → View transcript in History
    - Verify Quota (`completed/total` excluding Life blocks), `/status` command, and Streak counter across consecutive days
  - [ ] Document final release notes and any post-MVP backlog items

## Notes

- **Sprint Focus:** Day 1 (Tasks 1–14) is complete; Day 2 (Tasks 15–31) delivers Hermes Bridge, Telegram/Whisper/Ollama accountability, Android sync, and final polish.
- **Security Alignment:** `TELEGRAM_BOT_TOKEN` stays exclusively in Windows `hermes-bridge/.env`. Android stores `hostUrl` and `HEXIS_TOKEN` in encrypted MMKV and authenticates every request via `X-Hexis-Token` over Tailscale.
- **Idempotency:** Every Android `outbox_events` record carries a UUID `event_id`; Windows `POST /api/events` deduplicates by `event_id` so retries and sleep/wake flushes never trigger duplicate Telegram check-ins.
- **XOS Compatibility:** Release builds require ProGuard keep rules (`RoomDatabase`, `androidx.work`, `com.hexis`, `mmkv`) and XOS permissions (Unrestricted battery, Auto-start, Exact Alarm, Notifications).
- **Performance Targets:** <2s app launch, <5s alarm drift, <15s voice transcription, <100ms UI response.

## Task Dependency Graph (Day 2 Remaining Waves)

```json
{
  "completed_waves": {
    "day_1": ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14"]
  },
  "remaining_waves": [
    {
      "id": 1,
      "label": "Hermes Foundation & Android Schema Migration",
      "tasks": ["15", "24.1", "26.1"]
    },
    {
      "id": 2,
      "label": "Windows DB & AI/Audio Clients + Android Outbox Emission",
      "tasks": ["16", "20", "21", "19.1"]
    },
    {
      "id": 3,
      "label": "FastAPI Endpoints, Lookahead & Telegram Bot",
      "tasks": ["17", "18", "22", "19.2", "19.3"]
    },
    {
      "id": 4,
      "label": "Check-In Orchestration & Android Scheduling/UX",
      "tasks": ["23", "24.2", "24.3", "24.4", "26.2", "27", "28"]
    },
    {
      "id": 5,
      "label": "Editor Sheet, Onboarding & Historical Transcripts",
      "tasks": ["25", "29", "30"]
    },
    {
      "id": 6,
      "label": "Final Polish (TC-05 Alarm Audio) & Day 2 E2E Validation",
      "tasks": ["31"]
    }
  ]
}