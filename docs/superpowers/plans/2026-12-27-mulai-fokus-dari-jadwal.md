# Rencana kerja: mulai fokus dari jadwal

Spec: [2026-12-27-mulai-fokus-dari-jadwal-design.md](../specs/2026-12-27-mulai-fokus-dari-jadwal-design.md)

Dikerjakan langsung di sesi ini, test dulu di setiap bagian. Commit dan pemasangan APK menunggu izin pengguna.

## Batasan

- Hitung mundur 60 detik; fokus minimal 5 menit (atau fokus normal bila lebih pendek); Break tidak pernah dipotong.
- Jadwal dikirim untuk 7 hari ke depan.
- Schema SQLite HP dan bridge tidak berubah. App tidak pernah dibuka paksa.

## Bagian

- [x] **1. Aturan (Kotlin murni).** `ScheduledFocusRules.kt`: `focusMs(block, now)`, `decide(block, now, runningUntil)` menghasilkan `Prompt`, `Wait(until)`, atau `Missed`, dan `planSync(...)` yang memilih blok untuk dijadwalkan, diingatkan sekarang, atau dilewati. Unit test: `ScheduledFocusRulesTest.kt`.
- [x] **2. Native.** `ScheduledFocusStore.kt` (SharedPreferences `scheduled_focus`: daftar blok, blok yang sudah ditangani, pengingat aktif, antrean sesi), `ScheduledFocusManager.kt` (alarm, mulai, batal, reboot), `ScheduledFocusNotifications.kt`, `ScheduledFocusReceiver.kt` (tombol), `ScheduledFocusModule.kt`. `AlarmReceiver` meneruskan alarm `sched_*`.
- [x] **3. Kirim jadwal.** `scheduledFocus.ts`: `syncScheduledFocus()`. `DatabaseService` memberi tahu setiap perubahan blok atau tugas, supaya tidak ada call site yang terlewat.
- [x] **4. Susulkan sesi.** `TimerEngine.adoptNativeSessions(records)` dan `catchUpWithNative()`. ID event timer menjadi `<sessionId>:<jenis>` supaya pengulangan tidak menggandakan. State native hanya dihapus bila ID sesinya cocok.
- [x] **5. App.** Panggil `catchUpWithNative()` saat startup, app aktif, event native, dan sebelum mulai manual. Sakelar di Settings. Durasi mulai manual mengikuti akhir blok.
- [ ] **6. Verifikasi.** `tsc`, Jest, unit test Kotlin, build APK, lalu uji di HP.

## Yang paling mungkin terlewat

- Beberapa sesi selesai sebelum app dibuka: semuanya harus masuk, berurutan.
- Pengingat jatuh tepat saat Break sesi lain selesai: tidak dianggap bentrok.
- Blok dihapus atau digeser saat hitung mundur: tidak boleh tetap mulai.
- Blok dibuat untuk slot yang sudah berjalan: tidak langsung mengingatkan.
- App terbuka saat Kotlin memulai sesi: layar timer harus muncul.
