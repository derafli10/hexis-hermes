# Rancangan: mulai fokus dari jadwal

Status: disetujui pengguna (2026-12-27). Bagian bertanda **[usulan]** adalah keputusan Claude yang boleh dikoreksi.

## Tujuan

Pengguna sering tidak memperhatikan jam sehingga kegiatan yang sudah direncanakan terlewat. Hexis harus menjaga rencana itu: mengingatkan saat jam blok tiba, meminta konfirmasi, dan memulai sendiri bila tidak dijawab.

**Berhasil bila** blok Lock-In dan Deep-Lab berjalan pada waktunya walaupun Hexis tertutup dan HP tidak disentuh.

**Gagal bila** app terbuka paksa, dua sesi berjalan bersamaan, blok yang dibatalkan tetap mulai, atau sesi hilang dari data karena app tidak dibuka.

**Bukan bagian ini:** blok Life, pengingat sebelum jam mulai, tunda (snooze), dan mempercepat alarm setelah reboot.

## Alur

```text
09:00  Chime: "Waktunya fokus: Baca jurnal. Mulai otomatis 09:01"
       [Jalankan]  [Batalkan]
         Jalankan       -> fokus mulai saat itu
         Batalkan       -> sesi dilewati; blok tetap ada dan bisa dimulai manual
         tidak dijawab  -> 09:01 fokus mulai, chime sekali lagi
09:01  "Fokus berjalan sampai 09:23" (hitung mundur, silent)
09:23  Chime Focus selesai, Break 7 menit penuh
09:30  Break selesai, blok berikutnya mengingatkan
```

## Aturan durasi

Akhir blok tetap. Keterlambatan hanya memotong Focus; Break selalu penuh.

```text
akhir blok = jam mulai blok + durasi blok
fokus      = min(fokus normal, akhir blok - break - waktu mulai sebenarnya)
```

| Lock-In 09:00 (23/7) mulai | Fokus | Break | Selesai |
|---|---|---|---|
| 09:00 | 23 menit | 7 menit | 09:30 |
| 09:01 (otomatis) | 22 menit | 7 menit | 09:30 |
| 09:10 | 13 menit | 7 menit | 09:30 |

- Blok berurutan tidak saling menggeser.
- **[usulan]** Bila sisa fokus kurang dari 5 menit (atau kurang dari fokus normal, bila itu lebih pendek), sesi tidak dimulai. Notifikasi berubah menjadi "Terlewat", tanpa chime.
- **[usulan]** Aturan yang sama berlaku saat blok dimulai manual di dalam jamnya. Di luar jamnya, durasi penuh seperti sekarang.

## Perilaku lain

- **[usulan]** Hitung mundur 1 menit.
- **[usulan]** Settings mendapat sakelar "Mulai fokus otomatis dari jadwal", awalnya menyala.
- Bila sesi lain masih berjalan, pengingat menunggu sampai Break sesi itu selesai, lalu memakai aturan durasi di atas.
- Blok yang tugasnya sudah DONE tidak diingatkan.
- Setelah Batalkan, blok yang sama tidak mengingatkan lagi, kecuali dipindah ke jam lain.
- **[usulan]** Sesi yang mulai otomatis tetap dihitung selesai seperti biasa, tetapi event-nya diberi `start_source`: `auto`, `prompt` (Jalankan), atau `manual`. Bridge sudah menyimpan payload lengkap, jadi schema tidak berubah.
- Mengetuk notifikasi membuka Hexis dengan timer yang berjalan. Membatalkan di tengah sesi dilakukan dari Hexis atau dari notifikasi progress yang muncul setelah app dibuka.

## Pendekatan yang dipertimbangkan

1. **Kotlin memulai sesi (dipilih pengguna).** Tidak bergantung pada JavaScript, sama seperti transisi Focus ke Break yang sudah terbukti di HP. Kekurangan: sebagian logika mulai ada di dua tempat.
2. **JavaScript di background.** Satu engine dan lebih sedikit kode, tetapi XOS mematikan proses Hexis saat app digeser.
3. **Membuka Hexis paksa.** Ditolak; bertentangan dengan keputusan bahwa app tidak boleh terbuka sendiri.

## Rancangan teknis

**Menjadwalkan.** Satu fungsi JS, `syncScheduledFocus()`, membaca blok Lock-In dan Deep-Lab 7 hari ke depan dan mengirim daftar lengkapnya ke native module. Kotlin menyimpannya di SharedPreferences tersendiri, membatalkan alarm lama, lalu memasang alarm per blok. Fungsi ini dipanggil saat startup, saat app aktif lagi, dan setelah setiap perubahan blok, status tugas, atau Settings: buat, ubah, hapus, geser, salin hari, onboarding, dan Hapus Semua Data.

**Saat jamnya tiba.** Receiver menampilkan pengingat di channel chime yang ada dan memasang alarm hitung mundur. Tombol Jalankan dan Batalkan ditangani receiver, tanpa membuka app. Ketiga jalan mulai (tombol, hitung mundur, tertunda) memakai satu fungsi yang memeriksa ulang bahwa blok masih terjadwal, belum ditangani, dan tidak ada sesi berjalan.

**Memulai.** Kotlin membuat ID sesi, menulis state ke `timer_state` dengan key yang sama seperti sekarang, dan menjadwalkan alarm Focus. Focus, Break, dan pemulihan reboot selanjutnya memakai jalur yang ada.

**Menyusulkan data.** `timer_state` hanya memuat satu sesi, sedangkan beberapa blok bisa selesai sebelum app dibuka. Karena itu setiap sesi native juga dicatat dalam antrean native. Saat startup, saat app aktif, dan saat Kotlin memberi tahu app yang sedang terbuka, JS:

1. membaca antrean berurutan;
2. menulis `TIMER_STARTED`, `TIMER_FOCUS_END`, `TIMER_BREAK_END`, dan `TIMER_COMPLETED` dengan jam aslinya;
3. menjadikan sesi yang masih berjalan sebagai sesi aktif di MMKV;
4. baru kemudian menghapus catatan dari antrean.

ID event dibuat dari ID sesi dan jenis event, sehingga proses yang terputus tidak menggandakan data.

**Jenis blok** disimpan bersama sesi. Sekarang jenisnya ditebak dari durasi (45 menit ke atas dianggap Deep-Lab), dan tebakan itu salah bila fokus Deep-Lab terpotong.

**Bila JS dan Kotlin memulai bersamaan**, sesi yang lebih dulu tercatat di `timer_state` yang dipakai. JS memeriksa state native sebelum memulai sesi manual.

**Setelah reboot**, `BootCompletedReceiver` memasang ulang alarm. Blok yang jamnya baru lewat langsung diingatkan bila sisa fokusnya masih cukup. Jeda sekitar 15 menit dari XOS tetap berlaku.

## Pengujian

- Unit test Kotlin tanpa Android: aturan durasi, keputusan mulai/tunggu/lewati, dan pemilihan blok setelah reboot.
- Jest: isi jadwal yang dikirim, penyusulan satu dan beberapa sesi, proses terputus, serta jenis blok yang terpotong.
- Di HP: Jalankan, Batalkan, tanpa jawaban, dua blok berurutan, blok digeser dan dihapus, app tertutup, dan layar terkunci.

## Risiko

- App yang dihentikan paksa (force stop) kehilangan semua alarm sampai dibuka lagi.
- Bila Hexis tidak dibuka lebih dari 7 hari, blok setelahnya tidak diingatkan.
- Sesi tetap berjalan walaupun pengguna tidak ada di tempat. Tanda `auto` membuatnya bisa dibedakan, tetapi kuota dan streak tetap menghitungnya.
