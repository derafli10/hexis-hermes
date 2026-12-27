# Hexis - panduan project

Komunikasi dalam Bahasa Indonesia; istilah teknis boleh Inggris. Environment: Windows + PowerShell.
Source code adalah sumber kebenaran. README, `docs/`, dan `TASK_*.md` sebagian sudah usang.

## Overview

Hexis: planner harian 48 slot + focus timer (Android), dengan bridge di laptop untuk sync, check-in Telegram, dan akses AI agent (Hermes).

- `hexis-android/`: Expo SDK 58, React Native 0.88, TypeScript, Kotlin. SQLite `hexis.db`, MMKV, Notifee, AlarmManager. Package `com.hexis`.
- `hermes-bridge/`: FastAPI (port 8765), SQLite `data/hermes.db`, Telegram, faster-whisper, Ollama.
- `hermes-bridge/mcp_server/server.py`: MCP server stdio untuk Hermes. Tidak membuka DB langsung, hanya memanggil `/api/agent/*`.
- Hermes Gateway (port 8642) berada di luar repo: `%LOCALAPPDATA%\hermes`. Profil Hexis: `profiles\hexis`. Jangan menyentuh konfigurasi Reyhana.

## Arsitektur

```
UI (App.tsx, ActiveTimer, useCountdown)
  -> TimerEngine -> MMKV (state aktif)
                 -> NativeTimerState -> SharedPreferences "timer_state"
                 -> AlarmScheduler -> AlarmManager -> AlarmReceiver (chime, transisi native, jadwal Break)
                 -> outbox_events (SQLite) -> SyncService -> POST /api/events (X-Hexis-Token)
FastAPI -> hermes.db -> Telegram check-in
Hermes profil hexis -> MCP (stdio) -> /api/agent/* (X-Hexis-Agent-Token)
```

State: `RUNNING_FOCUS -> RUNNING_BREAK -> IDLE`, lalu state aktif dibersihkan (grace 10 menit).
LOCK_IN: fokus dari Settings `defaultFocusMin` (default 23), break 7 menit (1 menit bila fokus < 5). DEEP_LAB: 50/10. LIFE: tanpa timer.

## File yang harus berubah bersama

- Schema state native: `src/services/NativeTimerState.ts`, `TimerStateModule.kt`, `AlarmReceiver.kt`, `BootCompletedReceiver.kt` (key SharedPreferences diduplikasi di tiap file).
- Alarm ID `focus_end_<id>` / `break_end_<id>`: `AlarmScheduler.ts`, `AlarmReceiver.kt`, `App.tsx`. Intent, action, dan request code harus identik di `AlarmManagerModule.kt` dan `AlarmReceiver.kt`; kalau tidak, cancel gagal dan alarm bisa ganda.
- Channel `hexis_timer_alarm`: `NotificationService.ts` dan `AlarmReceiver.kt`. Setting channel tidak bisa diubah setelah dibuat; perubahan suara atau audio usage butuh channel ID baru.
- Event timer: `TimerEngine.emitOutboxEvent`, `app/routes/events.py`, `QuotaService.ts`.
- Logical day mulai 03:00 WIB: `src/utils/logicalDay.ts`, `telegram_router.py`.

## Keputusan arsitektur

- `AlarmReceiver` adalah satu-satunya sumber chime completion. JS hanya transisi state dan progress notification yang silent.
- Jangan membuka MainActivity secara paksa saat timer selesai.
- Sesi dihitung selesai begitu Focus habis. `TIMER_COMPLETED` ditulis saat grace habis, Cancel saat Break, atau sesi berikutnya dimulai. Hanya Cancel saat Focus yang menghasilkan `INTERRUPTED`. Ini menggantikan aturan grace di `.kiro/specs/.../design.md`.
- Transisi memakai deadline asli, bukan waktu app dibuka, dan harus idempotent.

## Keamanan data

Tanpa persetujuan eksplisit, jangan: menghapus/reset SQLite, tabel, MMKV, atau app data; uninstall app; mengubah schema tanpa migration plan; mengganti persistence; menghilangkan event outbox (`TIMER_STARTED`, `TIMER_FOCUS_END`, `TIMER_BREAK_END`, `TIMER_INTERRUPTED`, `TIMER_COMPLETED`).

- Jangan menjalankan `expo prebuild --clean`: Kotlin di `android/` ditulis tangan dan akan hilang. Untuk folder ini, abaikan aturan "never edit android by hand" di `hexis-android/AGENTS.md`.
- `hexis-android/android/` dilacak git (hanya output build yang diabaikan). Jangan mengembalikan aturan `/android` di `.gitignore`.
- Jangan menampilkan atau meng-commit isi `.env`. `.env.example` hanya boleh berisi placeholder.
- Startup FastAPI dengan `.env` asli bisa mengirim check-in Telegram sungguhan.

## Aturan kerja

1. Baca file terkait, call site, native module, dan test sebelum mengedit.
2. Cari root cause dulu, lalu perubahan minimal. Jangan menulis ulang banyak file untuk satu bug.
3. Jelaskan file, fungsi, alasan, dampak, dan test untuk setiap perubahan.
4. Laporkan TypeScript, Jest, Kotlin, runtime Android, dan perilaku di device secara terpisah. Compile sukses bukan runtime sukses.
5. Jangan mengubah test hanya supaya lulus.
6. Jangan commit, push, `git reset --hard`, atau `git clean -fd` tanpa diminta.

## Command (PowerShell)

```powershell
# dari hexis-android
npx tsc --noEmit
npx jest --runInBand
# dari hexis-android\android
.\gradlew.bat :app:compileDebugKotlin
# dari hermes-bridge (test memakai DB sementara)
.\venv\Scripts\python.exe -m pytest tests
.\venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8765
```

`venv` untuk FastAPI, `.mcp-venv` untuk MCP server. Jalankan lewat `python.exe -m ...`; launcher `.exe` di kedua venv menyimpan path `C:\` lama.

## Masalah terbuka (audit 2026-12-27)

Hapus butir yang sudah diperbaiki dan diverifikasi.

- Project pindah dari `C:\Projects` ke `D:\Projects`; path lama masih ada di `start-fastapi.cmd`, task `Hexis-FastAPI`, dan `mcp_servers.hexis_productivity` pada profil Hermes hexis.
- `App.tsx:644-645` memakai `removePrefix`: `tsc` gagal.
- Alarm tidak dijadwalkan ulang setelah reboot.
- Channel alarm dibuat Notifee dengan `USAGE_NOTIFICATION`, bukan `USAGE_ALARM`.
- Deep link `hexis://timer-alarm` dan `restore-timer` tidak sampai ke JS karena action intent bukan `ACTION_VIEW`; rekonsiliasi hanya lewat bootstrap dan AppState.
- Auto-sync tidak pernah dimulai; sync hanya manual, 10 event per tekan. Satu event yang ditolak menahan seluruh antrean.
- Tombol Cancel/Skip Break pada notifikasi tidak berfungsi saat app di background (`index.ts`, TODO).
- Journal (MCP dan `routes/agent.py`) memakai hari kalender WIB, bukan cutoff 03:00.
- Test gagal: `TimerEngine` (1), `NotificationService` (4), `DatabaseService` (suite tidak bisa dimuat). `AlarmScheduler` dan Kotlin belum punya test.
