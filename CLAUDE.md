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
- Alarm ID `focus_end_<id>` / `break_end_<id>`: `AlarmScheduler.ts`, `AlarmReceiver.kt`, `App.tsx`. Intent, action, dan request code harus identik di `AlarmManagerModule.kt` dan `TimerAlarmScheduler.kt`; kalau tidak, cancel gagal dan alarm bisa ganda.
- Channel `hexis_timer_chime_v2`: dibuat hanya di `TimerAlarmChannel.kt` (`USAGE_ALARM`), ID-nya dipakai juga di `NotificationService.ts`. Suara dirujuk lewat nama (`raw/alarm_chime`), bukan `R.raw`, karena nomor resource bisa berubah antar build. Jangan membuatnya lewat Notifee, karena Notifee selalu memakai volume notifikasi. Perubahan suara atau audio usage butuh channel ID baru yang belum pernah dipakai; cek dulu channel di HP dengan `adb shell dumpsys notification`.
- Channel progress `hexis_timer_progress_v1` harus `LOW` tanpa `sound`; `sound: ''` justru memakai suara notifikasi bawaan.
- Event timer: `TimerEngine.emitOutboxEvent`, `app/routes/events.py`, `QuotaService.ts`.
- Logical day mulai 03:00 WIB: `src/utils/logicalDay.ts` dan `hermes-bridge/app/logical_day.py` (dipakai Telegram, API agent, dan jurnal).

## Keputusan arsitektur

- `AlarmReceiver` adalah satu-satunya sumber chime completion. JS hanya transisi state dan progress notification yang silent.
- Jangan membuka MainActivity secara paksa saat timer selesai.
- Sesi dihitung selesai begitu Focus habis. `TIMER_COMPLETED` ditulis saat grace habis, Cancel saat Break, atau sesi berikutnya dimulai. Hanya Cancel saat Focus yang menghasilkan `INTERRUPTED`. Ini menggantikan aturan grace di `.kiro/specs/.../design.md`.
- Setelah reboot, `BootCompletedReceiver` menjadwalkan ulang alarm tanpa membuka app (logika di `BootRestorePlanner.kt`). `TimerEngine.restoreAlarms()` melakukan hal yang sama saat app dibuka. Deadline yang sudah lewat tidak dibunyikan.
- Auto-sync berjalan saat app di foreground (langsung, lalu tiap 60 detik). Bridge melaporkan hasil per event: event tidak valid ditandai `rejected`, tetap tersimpan di outbox, dan hanya dikirim ulang lewat Sync Now. Error sementara menggagalkan batch supaya dicoba lagi. Bila sync gagal dan data tertua sudah menunggu 10 menit, timeline menampilkan `SyncStatusBanner`.
- Check-in yang lebih tua dari `CHECKIN_MAX_AGE_MINUTES` (default 120) menjadi `EXPIRED` dan tidak dikirim ke Telegram. Pengiriman hanya lewat `flush_unsent_checkins`.
- Pesan Telegram masuk diterima Hermes, bukan FastAPI (`TELEGRAM_POLLING_ENABLED=false`; jangan dinyalakan, bot yang sama akan konflik). Balasan check-in disimpan lewat tool MCP `get_open_checkins` dan `answer_checkin`: otomatis bila hanya satu yang terbuka. Bila beberapa terbuka, tool menolak sampai pengguna menyebut sesinya, dan menolak bila judul atau jam yang disebut tidak cocok dengan `checkin_id`; aturan ini ditegakkan di kode karena model mengabaikan instruksi teks.
- Error yang perlu dibaca Hermes harus memakai `ToolError` di `mcp_server/server.py`; exception lain disembunyikan SDK.
- Hanya ada satu `TimerEngine` (`sharedTimer.ts`), di luar React, karena tombol notifikasi bisa berjalan tanpa UI. Layar memakai `subscribeToTimer`.
- Sesi yang berjalan hanya punya satu notifikasi. Bila `keepAlive` aktif (default), itu notifikasi `KeepAliveService`; isi dan tombolnya ditentukan `BackgroundStatus.kt`, dan tombolnya membuka app lewat link `hexis://timer-action?action=..&sessionId=..` (`ACTION_VIEW`) ke `handleTimerActionUrl`. Bila `keepAlive` mati, notifikasi progress Notifee dipakai lewat `timerNotifications.ts` (antrean; keadaan terbaru yang menang). Kedua jalur berakhir di `timerNotificationActions.ts`.
- Mulai fokus dari jadwal berjalan di Kotlin (`ScheduledFocusManager.kt`, aturan di `ScheduledFocusRules.kt`), supaya tetap jalan saat app tertutup. Saat jam blok tiba: pengingat, hitung mundur 1 menit, lalu mulai. Akhir blok tetap; telat hanya memotong Focus, Break selalu penuh. `focusCycle.ts` menerapkan aturan yang sama untuk mulai manual.
- `scheduledFocus.ts` mengirim jadwal 7 hari ke native dan mengambil alih sesi yang dimulai native (`catchUpWithNative`). Kode yang mengubah blok atau tugas lewat SQL langsung harus memanggil `dbService.notifyScheduleChanged()`.
- ID event timer di outbox adalah `<sessionId>:<jenis>`, sehingga pengulangan tidak menggandakan data.
- XOS membekukan app di background dan menahan alarmnya sampai app dibuka (2026-12-28: terlambat 12 menit). Karena itu semua alarm memakai `setAlarmClock` lewat `TimerAlarmScheduler`: XOS mencairkan app khusus untuk jenis ini (log HP 2026-12-29: `unfreeze ... reason=alarmClock`, chime Focus 15 menit tepat waktu setelah beku 408 detik). Jangan kembali ke `setExactAndAllowWhileIdle`. `KeepAliveService.kt` (foreground service, notifikasi tetap) tidak mencegah pembekuan, dan mati bila app digeser dari recent apps (XOS menolak restart service; alarm atau membuka app menyalakannya lagi); app hanya cair sekitar 5 detik per alarm, jadi pekerjaan di receiver harus singkat. Uji alarm dengan durasi minimal 10 menit di background; uji 1 menit tidak menangkap masalah ini.
- Transisi memakai deadline asli, bukan waktu app dibuka, dan harus idempotent.

## Keamanan data

Tanpa persetujuan eksplisit, jangan: menghapus/reset SQLite, tabel, MMKV, atau app data; uninstall app; mengubah schema tanpa migration plan; mengganti persistence; menghilangkan event outbox (`TIMER_STARTED`, `TIMER_FOCUS_END`, `TIMER_BREAK_END`, `TIMER_INTERRUPTED`, `TIMER_COMPLETED`).

- Jangan menjalankan `expo prebuild --clean`: Kotlin di `android/` ditulis tangan dan akan hilang. Untuk folder ini, abaikan aturan "never edit android by hand" di `hexis-android/AGENTS.md`.
- `hexis-android/android/` dilacak git (hanya output build yang diabaikan). Jangan mengembalikan aturan `/android` di `.gitignore`.
- Jangan menampilkan atau meng-commit isi `.env`. `.env.example` hanya boleh berisi placeholder.
- Startup FastAPI dengan `.env` asli bisa mengirim check-in Telegram sungguhan. Di PowerShell, `$env:TELEGRAM_BOT_TOKEN=''` menghapus variabelnya sehingga token dari `.env` tetap terpakai; untuk uji terisolasi, set env kosong lewat Git Bash atau Python.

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
.\gradlew.bat :app:testDebugUnitTest
# dari hermes-bridge (test memakai DB sementara)
.\venv\Scripts\python.exe -m pytest tests
.\.mcp-venv\Scripts\python.exe -m unittest discover mcp_server/tests
.\venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8765
```

FastAPI dijalankan scheduled task `Hexis-FastAPI` (port 8765): saat startup, saat login, dan dicek tiap menit. Task menjalankan `start-fastapi.cmd` -> `run-fastapi.ps1`, yang memeriksa `/api/alive` tiap 15 detik dan me-restart server yang mati atau tiga kali tidak menjawab (catatan di `logs/fastapi-watch.log`). Pengecekan jawaban itu wajib: laptop memakai Fast Startup, dan drive `D:` dipasang ulang saat menyala; proses lama masih terlihat hidup, tetapi crash dengan `0xC0000006` pada permintaan pertama. Restart manual tanpa Administrator: `Stop-ScheduledTask` lalu `Start-ScheduledTask`; server lama bertahan dan hanya diganti bila tidak menjawab, jadi perubahan kode Python butuh menghentikan prosesnya lewat Administrator. Mengubah task butuh PowerShell Administrator. Koneksi Telegram dicoba ulang tiap 30 detik bila jaringan belum siap.
`venv` untuk FastAPI, `.mcp-venv` untuk MCP server. Jalankan lewat `python.exe -m ...`; launcher `.exe` di kedua venv menyimpan path `C:\` lama.

## Masalah terbuka (audit 2026-12-27)

Hapus butir yang sudah diperbaiki dan diverifikasi.

- Mulai dari jadwal terverifikasi di log HP saat app mati (2026-12-29): pengingat 12:30:00,7, mulai otomatis 12:31:00,9, chime Focus 12:53 dan Break 13:00 tepat waktu. Chime saat mulai otomatis dibisukan DND karena kategorinya `progress`; sudah diganti ke `alarm` dan terpasang di HP (2026-12-29 15:40), belum diuji. Notifikasi ber-chime harus selalu berkategori `alarm`.
- Notifikasi `KeepAliveService` terverifikasi lewat log HP dan bridge (2026-12-29): satu notifikasi per sesi, serta Cancel dan Skip Break saat app di background. Belum diuji: kedua tombol saat proses app sudah mati.
- Pemulihan `run-fastapi.ps1` lulus uji crash dan macet di port terpisah (2026-12-29), tetapi belum terbukti setelah laptop dimatikan dan dinyalakan.
- Hitungan "n/m blocks" di `DailyTimeline48` memanggil `computeQuotaProgress` tanpa `completedBlockIds`, jadi sesi yang selesai tidak dihitung (hanya tugas yang dicentang). Streak memakai `getQuotaProgress`, yang menghitungnya.
- Deep link `hexis://timer-alarm` tidak sampai ke JS karena action intent bukan `ACTION_VIEW`; rekonsiliasi hanya lewat bootstrap dan AppState. Handler `restore-timer` di `App.tsx` tidak punya pengirim lagi.
- Auto-sync tidak berjalan saat app di background, jadi check-in Telegram baru terkirim setelah app dibuka.
- Penyimpanan balasan check-in bergantung pada model Hermes yang memilih memanggil tool. Teks terbukti tersimpan di chat asli (2026-12-27); voice note belum diuji. Model gratis kadang kena rate limit (429), sehingga pesan harus dikirim ulang.
- Tombol notifikasi Notifee (dipakai bila `keepAlive` mati) terverifikasi lewat log HP dan bridge (2026-12-27): Cancel dan Skip Break saat app di background, serta Cancel saat app tertutup (dua kali). Belum diuji: Skip Break saat app tertutup, dan mengetuk badan notifikasi saat app tertutup (sesi harus tetap berjalan).
- Banner sync gagal terverifikasi di HP (2026-12-27): pengguna melihatnya saat data tertahan 22 menit, dan data masuk setelah koneksi pulih. Varian token ditolak dan error bridge baru diuji lewat test otomatis.
- Bila `keepAlive` mati, notifikasi "Focus Mode Active" tidak berganti saat Focus habis dan app di background, karena `AlarmReceiver` tidak menyentuh notifikasi progress; baru berganti saat app dibuka.
- Alarm di Infinix X6886 (2026-12-27): log HP mengonfirmasi chime Focus dan Break pada mode normal dan DND. Silent dan layar terkunci belum terkonfirmasi di log.
- Alarm yang jatuh dalam sekitar 15 menit pertama setelah reboot terlewat. XOS memanggil app pihak ketiga bergiliran, satu per 10 detik mulai sekitar 10 menit setelah boot; pada uji 2026-12-27 `BootCompletedReceiver` baru jalan 14,5 menit setelah boot. Receiver tidak diblokir, dan sesi tetap tercatat benar saat app dibuka. Ide yang belum diuji: ikut mendengarkan `MEDIA_MOUNTED`, yang membangunkan WhatsApp kurang dari satu menit setelah kunci dibuka.
- `AlarmScheduler`, `AlarmReceiver`, dan native module belum punya test; test Kotlin baru mencakup `BootRestorePlanner`.
