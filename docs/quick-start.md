# Quick Start Guide - Hexis × Hermes MVP

## Prerequisites

### For Android Development
- Node.js v18+ installed
- npm or yarn package manager
- Android Studio with Android SDK
- Expo CLI (`npm install -g expo-cli`)
- Physical Android device or emulator (Android 10/API 29+)

### For Windows Bridge Development
- Python 3.11+
- WSL2 with Ubuntu
- Ollama installed in WSL2
- Telegram Bot token (from @BotFather)

## Android Client Setup

### 1. Install Dependencies
```bash
cd hexis-android
npm install
```

### 2. Configure Environment
Edit `.env.development` with your local settings:
```env
API_BASE_URL=http://localhost:8765
API_TIMEOUT=30000
ENABLE_DEBUG_LOGGING=true
APP_ENV=development
```

### 3. Run Development Server
```bash
npm start
```

### 4. Run on Android Device
```bash
# Connect device via USB with USB debugging enabled
npm run android
```

### 5. Build APK for Testing
```bash
# Install EAS CLI
npm install -g eas-cli

# Build development APK
eas build --profile development --platform android --local
```

## Windows Bridge Setup (Day 2)

### 1. Create Python Virtual Environment
```bash
cd hermes-bridge
python -m venv venv
venv\Scripts\activate  # On Windows
```

### 2. Install Dependencies
```bash
pip install -r requirements.txt
```

### 3. Configure Environment
Create `.env` file in `hermes-bridge/`:
```env
TELEGRAM_BOT_TOKEN=your_bot_token_here
AUTHORIZED_USER_ID=your_telegram_user_id
HEXIS_TOKEN=random_secure_token
OLLAMA_BASE_URL=http://localhost:11434/v1
```

### 4. Start Ollama in WSL2
```bash
# In WSL2 terminal
ollama serve
ollama pull gemma4-64k:latest
```

### 5. Run FastAPI Server
```bash
python -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8765
```

## Telegram Bot Setup

### 1. Create Bot with @BotFather
1. Open Telegram and search for @BotFather
2. Send `/newbot`
3. Follow prompts to create bot
4. Save the bot token

### 2. Get Your User ID
1. Open @userinfobot in Telegram
2. Send `/start`
3. Save your user ID

### 3. Configure Bot Token
Add the token to `hermes-bridge/.env`:
```env
TELEGRAM_BOT_TOKEN=123456789:ABCdefGHIjklMNOpqrsTUVwxyz
AUTHORIZED_USER_ID=123456789
```

## Verification Steps

### Android Client
1. ✅ App launches without errors
2. ✅ TypeScript compilation passes (`npx tsc --noEmit`)
3. ✅ All dependencies installed correctly
4. ✅ Warm Alabaster background visible

### Windows Bridge
1. ✅ FastAPI server starts on port 8765
2. ✅ `/api/health` endpoint returns 200 OK
3. ✅ Ollama connection verified
4. ✅ Database initialized without errors

### Telegram Bot
1. ✅ Bot responds to `/start` command
2. ✅ Bot accepts voice messages
3. ✅ Bot rejects unauthorized users

## Troubleshooting

### Android: "SCHEDULE_EXACT_ALARM permission denied"
**Solution:** Manually enable in Settings → Apps → Hexis → Permissions → Alarms & reminders

### Android: Expo build fails
**Solution:** Ensure Android SDK is properly configured:
```bash
npx expo-doctor
```

### Windows: Ollama connection failed
**Solution:** Check WSL2 port forwarding:
```bash
# In PowerShell as Admin
netsh interface portproxy add v4tov4 listenport=11434 listenaddress=0.0.0.0 connectport=11434 connectaddress=127.0.0.1
```

### Telegram: Bot not responding
**Solution:** Verify bot token and check FastAPI logs for errors

## Development Workflow

### Day 1 (Android Core)
1. Implement database schema and services
2. Create timer engine state machine
3. Build native modules (BootReceiver, AlarmManager)
4. Implement UI components and screens
5. Test timer hardening features

### Day 2 (Backend Integration)
1. Build FastAPI endpoints
2. Integrate Ollama for AI responses
3. Set up Telegram bot routing
4. Implement check-in flow
5. Test end-to-end synchronization

## Testing Checklist

- [ ] Timeline displays 48 slots correctly
- [ ] Can create schedule blocks
- [ ] Timer starts and shows notification
- [ ] Timer survives device reboot
- [ ] Timer works in Silent/DND mode
- [ ] Check-ins send via Telegram
- [ ] AI responds to check-ins
- [ ] Offline mode queues events
- [ ] Quota tracking accurate
- [ ] Streak counter updates

## Next Steps

After completing setup:
1. Review design tokens and implement theming system (Task 2)
2. Create SQLite database schema (Task 3)
3. Implement Logical Day calculations (Task 4)
4. Build timer state machine (Task 5)

Refer to [tasks.md](./.kiro/specs/hexis-hermes-mvp/tasks.md) for detailed implementation plan.
