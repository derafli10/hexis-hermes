# Requirements Document

## Introduction

Hexis × Hermes MVP is a holiday semester planner with AI accountability designed for a D4 TRK engineering student during a 30-day holiday period (23 December 2026 - 22 January 2027). The system combines a 48-slot Logical Day timeline with AI-powered accountability through Telegram to help maintain academic discipline during breaks. The system operates on an Infinix Hot 60 Pro+ (Android 15/XOS) with backend services running on an Acer Nitro 15 AI (Windows 11) host.

The core innovation is a hardened timer engine that survives Android Doze, reboots, Silent mode, and DND mode, ensuring reliable alarms for Lock-In blocks (23/7 cycles) and Deep-Lab blocks (50/10 cycles). Hermes AI acts as an accountability partner, challenging the user through Telegram check-ins to verify productive time usage.

## Glossary

- **Hexis**: The Android mobile application providing the 48-slot timeline interface and timer engine
- **Hermes**: The AI accountability agent accessible via Telegram Bot API
- **Logical_Day**: A 48-slot timeline from 03:00 to 02:59 the next calendar day
- **Block**: A contiguous sequence of 30-minute slots with a type (Lock-In, Deep-Lab, or Life)
- **Lock_In_Block**: A work block with 23/7 cycles (23 minutes focus, 7 minutes break)
- **Deep_Lab_Block**: An intensive work block with 50/10 cycles (50 minutes focus, 10 minutes break)
- **Life_Block**: A non-work block for meals, rest, and personal activities
- **Timer_Engine**: The hardened timer system that survives Android power management
- **Check_In**: A voice note submission to Hermes AI for accountability verification
- **Quota**: The target number of Lock-In and Deep-Lab blocks scheduled per day
- **Host_Service**: The FastAPI backend running on the Windows laptop
- **LLM_Service**: Ollama running in WSL2 providing Hermes AI capabilities
- **Telegram_Bot**: The interface through which users interact with Hermes

## Requirements

### Requirement 1: Logical Day Timeline Management

**User Story:** As a student, I want to plan my day across a 48-slot timeline from 03:00 to 02:59, so that I can structure my entire waking period including late-night study sessions.

#### Acceptance Criteria

1. THE Hexis SHALL provide a 48-slot timeline representing 30-minute intervals from 03:00 to 02:59
2. WHEN the current time crosses 03:00, THE Hexis SHALL transition to the next Logical Day
3. WHEN a user views the timeline, THE Hexis SHALL display all 48 slots with their current block type assignments
4. THE Hexis SHALL allow users to assign block types (Lock-In, Deep-Lab, Life) to any slot
5. WHEN a user modifies a slot assignment, THE Hexis SHALL persist the change to local storage immediately
6. THE Hexis SHALL display the current slot with visual prominence on the timeline
7. WHEN displaying time labels, THE Hexis SHALL use 24-hour format (HH:MM)

### Requirement 2: Block Type Management

**User Story:** As a student, I want to designate different block types for work and life activities, so that I can balance focused study with rest and personal time.

#### Acceptance Criteria

1. THE Hexis SHALL support three block types: Lock-In, Deep-Lab, and Life
2. WHEN a user creates a Lock-In block, THE Hexis SHALL associate it with 23/7 timer cycles
3. WHEN a user creates a Deep-Lab block, THE Hexis SHALL associate it with 50/10 timer cycles
4. WHEN a user creates a Life block, THE Hexis SHALL mark it as non-work time with no timer cycles
5. THE Hexis SHALL allow users to create blocks spanning multiple contiguous slots
6. WHEN a user attempts to create overlapping blocks, THE Hexis SHALL prevent the operation and display an error
7. THE Hexis SHALL visually distinguish block types using color coding (Blaze Orange for Lock-In, Royal Blue for Deep-Lab, Sage Green for Life)

### Requirement 3: Lock-In Timer Execution

**User Story:** As a student, I want 23-minute focus periods followed by 7-minute breaks during Lock-In blocks, so that I maintain sustainable work intensity.

#### Acceptance Criteria

1. WHEN a Lock-In block begins, THE Timer_Engine SHALL start the first 23-minute focus cycle
2. WHEN a 23-minute focus cycle completes, THE Timer_Engine SHALL trigger an alarm and start a 7-minute break cycle
3. WHEN a 7-minute break cycle completes, THE Timer_Engine SHALL trigger an alarm and start the next 23-minute focus cycle
4. WHILE a Lock-In block is active, THE Timer_Engine SHALL continue cycling between 23-minute focus and 7-minute break periods
5. WHEN a Lock-In block ends, THE Timer_Engine SHALL stop any active cycle
6. THE Timer_Engine SHALL survive Android Doze mode without missing alarms
7. THE Timer_Engine SHALL survive device reboots and resume timing correctly
8. THE Timer_Engine SHALL function correctly when the device is in Silent or DND mode

### Requirement 4: Deep-Lab Timer Execution

**User Story:** As a student, I want 50-minute focus periods followed by 10-minute breaks during Deep-Lab blocks, so that I can sustain extended concentration on complex problems.

#### Acceptance Criteria

1. WHEN a Deep-Lab block begins, THE Timer_Engine SHALL start the first 50-minute focus cycle
2. WHEN a 50-minute focus cycle completes, THE Timer_Engine SHALL trigger an alarm and start a 10-minute break cycle
3. WHEN a 10-minute break cycle completes, THE Timer_Engine SHALL trigger an alarm and start the next 50-minute focus cycle
4. WHILE a Deep-Lab block is active, THE Timer_Engine SHALL continue cycling between 50-minute focus and 10-minute break periods
5. WHEN a Deep-Lab block ends, THE Timer_Engine SHALL stop any active cycle
6. THE Timer_Engine SHALL survive Android Doze mode without missing alarms
7. THE Timer_Engine SHALL survive device reboots and resume timing correctly
8. THE Timer_Engine SHALL function correctly when the device is in Silent or DND mode

### Requirement 5: Timer Hardening Against Android Power Management

**User Story:** As a student, I need my alarms to fire reliably regardless of Android power management, so that I never miss a work cycle transition.

#### Acceptance Criteria

1. THE Timer_Engine SHALL use AlarmManager.setAlarmClock for all timer alarms
2. THE Timer_Engine SHALL request SCHEDULE_EXACT_ALARM permission at app startup
3. THE Timer_Engine SHALL request battery optimization exemption from the user
4. WHEN Android Doze mode activates, THE Timer_Engine SHALL continue firing alarms at scheduled times
5. WHEN the device reboots, THE Timer_Engine SHALL restore active timers from persistent storage
6. WHEN the device is in Silent mode, THE Timer_Engine SHALL override Silent mode for work cycle alarms
7. WHEN the device is in DND mode, THE Timer_Engine SHALL override DND mode for work cycle alarms
8. THE Timer_Engine SHALL persist timer state to SQLite before every system state change

### Requirement 6: Check-In Submission via Telegram

**User Story:** As a student, I want to report my progress to Hermes through Telegram voice notes, so that I can quickly share what I accomplished without typing.

#### Acceptance Criteria

1. WHEN a user sends a voice note to the Telegram_Bot, THE Telegram_Bot SHALL accept the audio file
2. WHEN a voice note is received, THE Telegram_Bot SHALL forward it to the Host_Service for transcription
3. THE Host_Service SHALL transcribe the voice note using Whisper via the LLM_Service
4. WHEN transcription completes, THE Host_Service SHALL store the transcribed text with the check-in timestamp
5. THE Host_Service SHALL associate the check-in with the user's current or most recent work block
6. WHEN multiple voice notes arrive within 90 seconds, THE Host_Service SHALL merge them into a single check-in entry
7. WHEN transcription fails, THE Telegram_Bot SHALL notify the user and prompt for resubmission

### Requirement 7: Hermes AI Accountability Challenges

**User Story:** As a student, I want Hermes to challenge me on my check-ins, so that I am held accountable for how I actually spent my time.

#### Acceptance Criteria

1. WHEN a check-in is submitted, THE Host_Service SHALL generate an AI response using the LLM_Service
2. THE LLM_Service SHALL analyze the check-in content for productivity indicators
3. WHEN the check-in indicates productive work, THE LLM_Service SHALL generate an encouraging acknowledgment
4. WHEN the check-in is vague or unproductive, THE LLM_Service SHALL generate a challenging question
5. THE Telegram_Bot SHALL deliver the AI response to the user within 10 seconds of check-in submission
6. THE LLM_Service SHALL reference the user's planned block type when evaluating check-in quality
7. WHEN the user responds to a challenge, THE LLM_Service SHALL continue the accountability conversation

### Requirement 8: Offline Fallback for Telegram Unavailability

**User Story:** As a student, I need the app to function when Telegram or the host laptop is unavailable, so that I can continue working without disruption.

#### Acceptance Criteria

1. WHEN the Telegram_Bot is unreachable, THE Hexis SHALL allow users to record voice notes locally
2. WHEN the Host_Service is unreachable, THE Hexis SHALL queue voice notes for later upload
3. WHEN connectivity is restored, THE Hexis SHALL automatically upload queued voice notes to the Host_Service
4. WHILE offline, THE Timer_Engine SHALL continue executing work cycles without degradation
5. WHILE offline, THE Hexis SHALL continue allowing timeline modifications and block assignments
6. THE Hexis SHALL display connectivity status to the user
7. WHEN queued check-ins are uploaded, THE Telegram_Bot SHALL deliver AI responses for each one in chronological order

### Requirement 9: Daily Quota Tracking

**User Story:** As a student, I want to see how many work blocks I've completed versus my target, so that I can gauge my daily progress.

#### Acceptance Criteria

1. THE Hexis SHALL calculate the daily quota as the number of Lock-In and Deep-Lab blocks scheduled
2. WHEN a work block completes, THE Hexis SHALL increment the completion counter
3. THE Hexis SHALL display quota progress as a fraction (e.g., "5/8 blocks")
4. WHEN quota is met, THE Hexis SHALL display a visual indicator of daily goal achievement
5. THE Hexis SHALL reset the completion counter at 03:00 each morning
6. THE Hexis SHALL exclude Life blocks from quota calculations
7. THE Hexis SHALL persist quota progress to survive app restarts

### Requirement 10: Check-In Submission Friction Minimization

**User Story:** As a student, I want to submit check-ins with minimal steps, so that reporting doesn't interrupt my work flow.

#### Acceptance Criteria

1. THE Hexis SHALL provide a one-tap action to open the Telegram_Bot chat
2. THE Telegram_Bot chat SHALL be pre-configured with the bot's contact
3. WHEN the user opens the Telegram chat, THE Telegram_Bot SHALL be ready to receive voice notes immediately
4. THE Hexis SHALL measure the time from check-in intent to submission completion
5. THE Hexis SHALL target a maximum 25-second duration for check-in submission
6. THE Hexis SHALL avoid requiring typed input for standard check-ins
7. THE Hexis SHALL avoid multi-screen navigation for check-in submission

### Requirement 11: Day Plan Creation and Modification

**User Story:** As a student, I want to plan my day the night before, so that I wake up with a clear structure already in place.

#### Acceptance Criteria

1. THE Hexis SHALL allow users to create block assignments for future Logical Days
2. THE Hexis SHALL allow users to modify block assignments at any time before or during execution
3. WHEN a user modifies a block during execution, THE Timer_Engine SHALL adapt immediately if the current slot is affected
4. THE Hexis SHALL support copying a previous day's plan to a new day
5. THE Hexis SHALL warn users when modifying a block that is currently executing
6. THE Hexis SHALL persist all block assignments to SQLite
7. WHEN the user creates a plan with zero work blocks, THE Hexis SHALL allow it without warning

### Requirement 12: Block Execution State Tracking

**User Story:** As a student, I want to see which blocks are completed, in progress, or upcoming, so that I know where I am in my day plan.

#### Acceptance Criteria

1. THE Hexis SHALL mark blocks as "upcoming" when their start time is in the future
2. WHEN a block's start time arrives, THE Hexis SHALL transition it to "in progress"
3. WHEN a block's end time passes, THE Hexis SHALL transition it to "completed"
4. THE Hexis SHALL visually distinguish block states using opacity or iconography
5. THE Hexis SHALL update block states in real-time as the clock advances
6. THE Hexis SHALL persist block execution state to survive app restarts
7. WHEN the user views a past Logical Day, THE Hexis SHALL display all blocks as "completed"

### Requirement 13: Midnight Crossover Handling

**User Story:** As a student, I want blocks to execute correctly when they cross the calendar midnight boundary, so that I can plan late-night work sessions without confusion.

#### Acceptance Criteria

1. WHEN a block spans from 23:30 to 01:00, THE Timer_Engine SHALL execute it as a single contiguous block
2. WHEN the calendar date changes at 00:00, THE Timer_Engine SHALL continue active timers without interruption
3. THE Hexis SHALL display time labels correctly for slots after midnight (e.g., "00:00", "01:30")
4. WHEN the Logical Day transitions at 03:00, THE Hexis SHALL archive the previous day's execution data
5. THE Hexis SHALL associate blocks that span midnight with the Logical Day in which they started
6. THE Host_Service SHALL correctly timestamp check-ins submitted after midnight but before 03:00
7. THE Hexis SHALL handle timezone changes without breaking the 03:00 cutoff rule

### Requirement 14: Late Start Recovery

**User Story:** As a student, I want the app to handle situations where I start a block late, so that my entire day plan doesn't become invalid.

#### Acceptance Criteria

1. WHEN the current time is past a block's scheduled start, THE Hexis SHALL allow the user to start the block immediately
2. WHEN a late-started block begins, THE Timer_Engine SHALL execute the remaining cycles for that block
3. THE Hexis SHALL mark skipped slots as "missed" rather than "completed"
4. THE Hexis SHALL display missed blocks with distinct visual styling
5. WHEN the user views their quota progress, THE Hexis SHALL count late-started blocks toward completion
6. THE Hexis SHALL avoid automatically starting missed blocks without user confirmation
7. WHEN multiple blocks are missed, THE Hexis SHALL allow the user to skip to the current time in the plan

### Requirement 15: Host Service Communication

**User Story:** As a student, I need the mobile app to communicate with the host laptop service, so that Hermes AI can process my check-ins.

#### Acceptance Criteria

1. THE Hexis SHALL discover the Host_Service IP address via local network broadcast
2. WHEN the Host_Service is discovered, THE Hexis SHALL establish a persistent connection
3. THE Hexis SHALL use HTTP REST API for all Host_Service communication
4. WHEN uploading a voice note, THE Hexis SHALL send the audio file as multipart/form-data
5. WHEN requesting AI responses, THE Hexis SHALL receive JSON responses from the Host_Service
6. THE Hexis SHALL retry failed requests up to 3 times with exponential backoff
7. WHEN the Host_Service is unreachable after 3 retries, THE Hexis SHALL queue the request for later

### Requirement 16: LLM Service Integration

**User Story:** As a system operator, I need the host service to communicate with Ollama in WSL2, so that Hermes AI has access to language model capabilities.

#### Acceptance Criteria

1. THE Host_Service SHALL connect to the LLM_Service at localhost:11434 via WSL2 port forwarding
2. WHEN generating an AI response, THE Host_Service SHALL send the check-in context to the LLM_Service
3. THE LLM_Service SHALL use a prompt template that emphasizes accountability and challenge
4. THE Host_Service SHALL set a 30-second timeout for LLM_Service responses
5. WHEN the LLM_Service times out, THE Host_Service SHALL return a fallback response via Telegram
6. THE Host_Service SHALL use Whisper for voice transcription via the LLM_Service
7. WHEN the laptop enters sleep mode, THE Host_Service SHALL gracefully handle interrupted LLM requests

### Requirement 17: Telegram Bot Configuration

**User Story:** As a user, I want to interact with Hermes through my existing Telegram account, so that I don't need to install additional communication apps.

#### Acceptance Criteria

1. THE Telegram_Bot SHALL be registered with the Telegram Bot API using a valid bot token
2. THE Telegram_Bot SHALL accept voice messages from the authorized user
3. THE Telegram_Bot SHALL reject messages from unauthorized users
4. WHEN the bot starts, THE Telegram_Bot SHALL send a welcome message to the authorized user
5. THE Telegram_Bot SHALL support the /status command to display current quota and block progress
6. THE Telegram_Bot SHALL support the /help command to display available commands
7. THE Telegram_Bot SHALL deliver AI responses within 10 seconds of check-in submission under normal conditions

### Requirement 18: Data Persistence and Security

**User Story:** As a user, I want my timeline data and check-ins stored securely, so that my personal information is protected.

#### Acceptance Criteria

1. THE Hexis SHALL store all block assignments in a local SQLite database
2. THE Hexis SHALL store sensitive configuration (API tokens, bot credentials) in expo-secure-store
3. THE Hexis SHALL encrypt voice note files before storing them locally
4. THE Host_Service SHALL store check-in transcripts in a local database with timestamps
5. THE Host_Service SHALL avoid logging sensitive information (tokens, credentials) to console or files
6. THE Hexis SHALL avoid transmitting data over unencrypted connections
7. WHEN the user uninstalls the app, THE Hexis SHALL leave no unencrypted personal data on the device

### Requirement 19: Habit Retention Tracking

**User Story:** As a user, I want to see my streak of consecutive days meeting quota, so that I am motivated to maintain consistency.

#### Acceptance Criteria

1. THE Hexis SHALL track the number of consecutive days where quota was met or exceeded
2. WHEN quota is met at the end of a Logical Day, THE Hexis SHALL increment the streak counter
3. WHEN quota is not met at the end of a Logical Day, THE Hexis SHALL reset the streak counter to zero
4. THE Hexis SHALL display the current streak prominently on the home screen
5. THE Hexis SHALL persist streak data to survive app restarts
6. THE Hexis SHALL calculate streak based on the 03:00 Logical Day boundary, not calendar days
7. WHEN the user views historical data, THE Hexis SHALL display past streak milestones

### Requirement 20: Alarm Audio Playback

**User Story:** As a student, I need audible alarms when work cycles transition, so that I am notified even if I'm not looking at the device.

#### Acceptance Criteria

1. WHEN a focus cycle ends, THE Timer_Engine SHALL play an alarm sound at high volume
2. WHEN a break cycle ends, THE Timer_Engine SHALL play an alarm sound at high volume
3. THE Timer_Engine SHALL use distinct alarm sounds for focus-to-break and break-to-focus transitions
4. THE Timer_Engine SHALL play alarms at maximum volume regardless of device volume settings
5. THE Timer_Engine SHALL vibrate the device in addition to playing audio
6. WHEN an alarm is playing, THE Hexis SHALL display a full-screen notification with cycle transition details
7. THE Timer_Engine SHALL continue playing alarms until the user dismisses the notification

### Requirement 21: User Interface Visual Design

**User Story:** As a user, I want a calm, warm visual aesthetic, so that the app feels supportive rather than stressful.

#### Acceptance Criteria

1. THE Hexis SHALL use Warm Alabaster (#FFF4E8) as the primary background color for 100% of screens
2. THE Hexis SHALL use Newsreader font for headings
3. THE Hexis SHALL use Inter font for body text
4. THE Hexis SHALL use JetBrains Mono font for time displays and numeric data
5. THE Hexis SHALL use Blaze Orange (#FF6600) to indicate Lock-In blocks
6. THE Hexis SHALL use Royal Blue (#4169E1) to indicate Deep-Lab blocks
7. THE Hexis SHALL use Sage Green (#87AE73) to indicate Life blocks
8. THE Hexis SHALL avoid dark backgrounds and high-contrast color schemes

### Requirement 22: Multi-Voice-Note Merging

**User Story:** As a user, I want to send multiple voice notes in quick succession without creating separate check-ins, so that I can speak naturally in multiple recordings.

#### Acceptance Criteria

1. WHEN a voice note is received, THE Host_Service SHALL start a 90-second merge window
2. WHEN additional voice notes arrive within the merge window, THE Host_Service SHALL transcribe and concatenate them
3. WHEN the merge window expires, THE Host_Service SHALL treat the concatenated transcript as a single check-in
4. THE Host_Service SHALL preserve the order of voice notes during concatenation
5. THE Host_Service SHALL generate a single AI response for the merged check-in
6. WHEN voice notes arrive after the merge window, THE Host_Service SHALL create a new check-in
7. THE Telegram_Bot SHALL indicate to the user when merging is active

### Requirement 23: Zero-Block Day Handling

**User Story:** As a user, I want to plan days with no work blocks for rest or emergencies, so that the app doesn't penalize me for intentional breaks.

#### Acceptance Criteria

1. WHEN a Logical Day has zero Lock-In and zero Deep-Lab blocks, THE Hexis SHALL allow it without warnings
2. WHEN a zero-block day ends, THE Hexis SHALL not penalize the streak counter
3. THE Hexis SHALL display zero-block days distinctly in the historical view
4. THE Hexis SHALL exclude zero-block days from productivity averages
5. WHEN the user views a zero-block day, THE Hexis SHALL display all 48 slots as Life blocks
6. THE Timer_Engine SHALL not execute any work cycles on zero-block days
7. THE Hexis SHALL allow check-ins on zero-block days for journaling purposes

### Requirement 24: Laptop Sleep Mode Handling

**User Story:** As a user, I need the system to handle situations where my laptop sleeps, so that Hermes functionality gracefully degrades without data loss.

#### Acceptance Criteria

1. WHEN the laptop enters sleep mode, THE Host_Service SHALL detect the pending sleep state
2. WHEN sleep is detected, THE Host_Service SHALL flush all pending database writes
3. WHEN the laptop wakes, THE Host_Service SHALL restore its connection to the LLM_Service
4. WHILE the laptop is asleep, THE Hexis SHALL queue check-ins for later processing
5. WHEN the laptop wakes, THE Host_Service SHALL process queued check-ins in chronological order
6. THE Host_Service SHALL avoid losing queued check-ins if the laptop remains asleep for extended periods
7. THE Telegram_Bot SHALL notify the user when the host becomes unavailable due to sleep

### Requirement 25: Initial Onboarding Flow

**User Story:** As a new user, I want to complete initial setup quickly, so that I can start using the app on the first launch.

#### Acceptance Criteria

1. WHEN the app launches for the first time, THE Hexis SHALL present a welcome screen
2. THE Hexis SHALL request necessary Android permissions (alarms, notifications, battery optimization exemption)
3. THE Hexis SHALL guide the user to configure the Telegram Bot token
4. THE Hexis SHALL guide the user to configure the Host Service IP address
5. THE Hexis SHALL verify connectivity to the Host_Service during onboarding
6. THE Hexis SHALL create an initial example day plan with 2 Lock-In, 1 Deep-Lab, and 10 Life blocks
7. WHEN onboarding completes, THE Hexis SHALL navigate the user to the main timeline screen

### Requirement 26: Status Command via Telegram

**User Story:** As a user, I want to query my current progress through Telegram, so that I can check my status without opening the app.

#### Acceptance Criteria

1. WHEN the user sends "/status" to the Telegram_Bot, THE Telegram_Bot SHALL retrieve current quota progress from the Host_Service
2. THE Telegram_Bot SHALL respond with the number of completed blocks, remaining blocks, and current streak
3. THE Telegram_Bot SHALL include the current block type and time remaining in the response
4. WHEN the Host_Service is unreachable, THE Telegram_Bot SHALL notify the user of connectivity issues
5. THE Telegram_Bot SHALL format the status response in a human-readable format with emoji indicators
6. THE Telegram_Bot SHALL respond to the status command within 5 seconds
7. WHEN no day plan exists, THE Telegram_Bot SHALL notify the user that no plan is active

### Requirement 27: Historical Data Viewing

**User Story:** As a user, I want to review past days' execution, so that I can reflect on my productivity patterns.

#### Acceptance Criteria

1. THE Hexis SHALL allow users to navigate to past Logical Days
2. WHEN viewing a past day, THE Hexis SHALL display all blocks with their completed/missed status
3. THE Hexis SHALL display check-in transcripts associated with past blocks
4. THE Hexis SHALL display quota achievement for each past day
5. THE Hexis SHALL allow users to scroll back up to 30 days into the past
6. THE Hexis SHALL display the streak value at the end of each historical day
7. WHEN viewing a past day, THE Hexis SHALL avoid allowing modifications to completed blocks

## Non-Functional Requirements

### Performance Requirements

1. THE Hexis SHALL launch and display the timeline within 2 seconds on the target device (Infinix Hot 60 Pro+)
2. THE Timer_Engine SHALL fire alarms with no more than 5 seconds of drift from the scheduled time
3. THE Host_Service SHALL transcribe a 60-second voice note within 15 seconds
4. THE Hexis SHALL update the UI in response to user input within 100 milliseconds
5. THE Host_Service SHALL handle 10 concurrent check-in requests without degradation
6. THE Hexis SHALL consume no more than 150 MB of RAM during normal operation
7. THE Timer_Engine SHALL consume no more than 5% battery per 24-hour period with 8 work blocks

### Reliability Requirements

1. THE Timer_Engine SHALL achieve 100% alarm reliability under normal Android conditions
2. THE Hexis SHALL recover gracefully from crashes without losing timeline data
3. THE Host_Service SHALL automatically reconnect to the LLM_Service after transient failures
4. THE Hexis SHALL queue check-ins during offline periods with no data loss for up to 24 hours
5. THE Timer_Engine SHALL correctly resume timing after device reboots
6. THE Host_Service SHALL log errors to disk for post-mortem analysis
7. THE Hexis SHALL avoid data corruption if the app is force-closed during database writes

### Usability Requirements

1. THE Hexis SHALL require no more than 3 taps to create a new block on the timeline
2. THE Hexis SHALL provide visual feedback for all user actions within 100 milliseconds
3. THE Hexis SHALL use intuitive iconography that requires no text labels
4. THE Telegram_Bot SHALL provide helpful error messages when commands fail
5. THE Hexis SHALL display time in the user's local timezone without configuration
6. THE Hexis SHALL avoid modal dialogs that block user interaction unless absolutely necessary
7. THE Hexis SHALL support one-handed operation on the target device (6.78" display)

### Security Requirements

1. THE Hexis SHALL store API tokens and credentials in encrypted storage only
2. THE Host_Service SHALL authenticate the Telegram_Bot using token-based authentication
3. THE Hexis SHALL refuse to connect to Host_Service instances using HTTP (require HTTPS in production)
4. THE Host_Service SHALL validate all incoming requests to prevent injection attacks
5. THE Hexis SHALL avoid logging sensitive user data (voice transcripts, personal information)
6. THE Host_Service SHALL run with minimal system privileges on the Windows host
7. THE Hexis SHALL clear sensitive data from memory after use

## Success Metrics

The Hexis × Hermes MVP will be considered successful if the following metrics are achieved during the 30-day deployment period (23 December 2026 - 22 January 2027):

1. **Habit Retention Rate**: User maintains at least an 80% daily quota completion rate across the 30-day period
2. **Quota Completion**: User completes at least 75% of scheduled work blocks on average per day
3. **Check-In Rate**: User submits check-ins for at least 85% of completed work blocks
4. **Reporting Friction**: Average time from check-in intent to submission is 25 seconds or less
5. **Alarm Reliability**: Timer alarms fire successfully 100% of the time without user intervention
6. **Streak Achievement**: User achieves at least one streak of 7 consecutive days meeting quota
7. **Offline Resilience**: Zero data loss during offline periods or connectivity disruptions
8. **System Uptime**: Host_Service maintains 95% uptime during waking hours (08:00-02:00)

## Scope Boundaries

### In Scope

- 48-slot Logical Day timeline with 03:00 cutoff
- Three block types: Lock-In (23/7), Deep-Lab (50/10), Life
- Hardened timer engine surviving Doze, reboot, Silent, DND
- Voice note check-ins via Telegram
- Hermes AI accountability challenges via Ollama
- FastAPI host service with Whisper transcription
- Offline fallback with queued check-ins
- Local SQLite persistence
- Single-user Android app targeting Infinix Hot 60 Pro+ (Android 15/XOS)
- 30-day deployment period (23 Dec 2026 - 22 Jan 2027)
- 100% Warm Alabaster Light theme

### Out of Scope

- Dark mode support
- Multi-user support or user accounts
- Cloud backend or synchronization across devices
- Calendar integration with Google Calendar or other external calendars
- Web dashboard or desktop application
- Play Store deployment or distribution
- iOS or cross-platform support beyond Android
- Advanced analytics, charts, or productivity visualizations
- Social features or sharing progress with others
- Customizable timer cycles beyond 23/7 and 50/10
- Integration with external task management systems (Todoist, Notion, etc.)
- Automated habit suggestions or AI-driven scheduling optimization

## Edge Cases and Special Scenarios

### Midnight Crossover
- Blocks spanning from before midnight to after midnight (e.g., 23:30 to 01:00) execute as single contiguous blocks without interruption
- Timer cycles continue seamlessly across the calendar date boundary
- Check-ins submitted between 00:00 and 02:59 are associated with the previous Logical Day

### Late Start
- When a user begins a block after its scheduled start time, the system allows immediate start and executes remaining cycles
- Skipped slots are marked as "missed" and do not count toward quota completion
- Late starts do not invalidate the entire day plan; subsequent blocks proceed as scheduled

### Offline Fallback
- When Telegram or Host_Service is unreachable, voice notes are recorded and queued locally
- Timer execution continues without degradation during offline periods
- When connectivity restores, queued check-ins upload automatically and AI responses arrive in order

### Laptop Sleep
- When the host laptop enters sleep mode, the Host_Service flushes pending writes and enters a dormant state
- Mobile app detects host unavailability and queues new check-ins
- On wake, Host_Service reconnects to LLM_Service and processes queued check-ins chronologically

### Multi-Voice-Note Merging
- Voice notes arriving within 90 seconds are automatically merged into a single check-in
- Transcripts are concatenated in arrival order
- A single AI response is generated for the merged content

### Zero-Block Days
- Days planned with zero work blocks (all Life blocks) are permitted without warnings
- Zero-block days do not break the streak counter
- Timer engine remains idle; check-ins are still accepted for journaling purposes

### Device Reboot During Active Block
- Timer state is persisted before reboot
- On reboot, Timer_Engine recalculates elapsed time and resumes correct cycle
- Alarms for missed cycles during boot do not fire retroactively

### Timezone Changes
- Logical Day 03:00 cutoff respects the device's current timezone
- Timeline displays adjust to reflect timezone changes without data loss
- Check-in timestamps are stored in UTC and displayed in local time

## Validation References

This requirements document derives business requirements from the technical design documented in `.kiro/specs/hexis-hermes-mvp/design.md`. Key design sections validated by these requirements include:

- **Core Concepts** (Design §2): Logical Day definition, block types, timer cycles
- **Data Models** (Design §4): SQLite schema, block state machine, timer state structure
- **Timer Engine Architecture** (Design §5.1): AlarmManager usage, hardening strategies, reboot recovery
- **Check-In Flow** (Design §5.2): Voice note submission, transcription, AI response generation
- **Telegram Integration** (Design §5.3): Bot configuration, command handling, message routing
- **UI Component Hierarchy** (Design §6): TimelineView, BlockCard, TimerDisplay, CheckInButton
- **Offline Resilience** (Design §5.4): Queue management, connectivity detection, sync strategies
- **Typography & Color** (Design §7): Newsreader/Inter/JetBrains Mono, Warm Alabaster, block color coding

Each functional requirement (FR-01 through FR-27 enumerated in the design document) has been translated into one or more EARS-formatted acceptance criteria with explicit validation references to the design architecture.
