# Hexis × Hermes MVP

> **Not open source. All rights reserved.** You may read this code, but not use, copy, modify, or distribute it without written permission. See [LICENSE](LICENSE).

**Version:** 1.0.0  
**Target Period:** December 23, 2026 - January 22, 2027 (30-day deployment)

## Overview

Hexis × Hermes is a time management ecosystem combining an Android mobile client (Hexis) with a Windows 11 bridge application (Hermes) featuring local AI accountability. The system uses a 48-slot timeline planner with a Logical Day cutoff at 03:00 WIB and a hardened timer engine for Android 15.

## Project Structure

```
hexis-hermes/
├── hexis-android/      # Expo Android client (React Native + TypeScript)
├── hermes-bridge/      # Windows 11 FastAPI bridge with Ollama integration
├── docs/               # Project documentation
├── PRD/                # Product Requirements Documents
└── .kiro/              # Kiro specifications and tasks
```

## Technology Stack

### Android Client (Hexis)
- **Framework:** Expo SDK 52 with CNG (Continuous Native Generation)
- **Language:** TypeScript, Kotlin (native modules)
- **Database:** SQLite (expo-sqlite)
- **UI:** React Native with Warm Alabaster Light Mode design
- **Notifications:** Notifee + AlarmManager
- **Storage:** MMKV for state persistence

### Windows Bridge (Hermes)
- **Framework:** FastAPI (Python 3.11+)
- **AI Engine:** Ollama (Gemma model) in WSL2
- **Database:** SQLite
- **Integration:** Telegram Bot API, faster-whisper transcription
- **Network:** Tailscale (port 8765)

## Quick Start

### Android Client
```bash
cd hexis-android
npm install
npm run android
```

### Windows Bridge
```bash
cd hermes-bridge
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
python -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8765
```

## Key Features

- **48-Slot Timeline:** Logical Day from 03:00 to 02:59
- **Hardened Timer Engine:** Survives Android Doze, reboots, Silent/DND modes
- **Block Types:** Lock-In (23/7 cycles), Deep-Lab (50/10 cycles), Life blocks
- **AI Accountability:** Telegram-based check-ins with Hermes AI challenges
- **Offline-First:** Queue-based sync with graceful degradation
- **Habit Tracking:** Streak counting and quota monitoring

## Development Status

✅ **Task 1 Complete** - Project initialization and environment setup
- Monorepo structure created
- Expo project initialized with TypeScript strict mode
- Core dependencies installed (expo-sqlite, @notifee/react-native, react-native-mmkv, date-fns, uuid)
- app.json configured with Android settings (minSdk 29, targetSdk 35)
- Environment configuration files created

## Documentation

- [Setup Summary](./docs/setup-summary.md)
- [Requirements](./kiro/specs/hexis-hermes-mvp/requirements.md)
- [Design Document](./.kiro/specs/hexis-hermes-mvp/design.md)
- [Implementation Tasks](./.kiro/specs/hexis-hermes-mvp/tasks.md)

## Target Device

- **Device:** Infinix Hot 60 Pro+
- **OS:** Android 15 (XOS)
- **Display:** 6.78"

## License

Copyright (c) 2026 derafli10. All rights reserved.

This is a personal project, not open source software. The code is public to read only; using, copying, modifying, or distributing it requires written permission. See [LICENSE](LICENSE).

Third-party components keep their own licenses, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Contact

For questions or support, refer to the project specifications in `.kiro/specs/hexis-hermes-mvp/`
