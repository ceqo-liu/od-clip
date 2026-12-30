<div align="center">
<img width="512" height="512" alt="image" src="https://github.com/user-attachments/assets/67ba0bcc-1857-4555-ba88-38a1748a0f2b" />

# OD Clip

**Perekam clip ringan untuk Windows dari Ophelia District.**

Tekan F9, momen terakhir tersimpan. Tanpa akun, feed, dan watermark.

<img width="1229" height="777" alt="image" src="https://github.com/user-attachments/assets/da5d183e-7ad1-493e-b9d2-7509a7aec7fb" />

</div>

[![Downloads](https://img.shields.io/github/downloads/ceqo-liu/od-clip/total?style=flat-square&color=E11D48)](https://github.com/ceqo-liu/od-clip/releases)
[![Build](https://img.shields.io/github/actions/workflow/status/ceqo-liu/od-clip/build-windows.yml?style=flat-square&label=build)](https://github.com/ceqo-liu/od-clip/actions)
[![Version](https://img.shields.io/github/v/release/ceqo-liu/od-clip?style=flat-square&color=E11D48)](https://github.com/ceqo-liu/od-clip/releases)
[![License](https://img.shields.io/github/license/ceqo-liu/od-clip?style=flat-square)](LICENSE)

[**Download OD Clip**](https://github.com/ceqo-liu/od-clip/releases) · Gratis · Open source · Tanpa akun

OD Clip menyimpan beberapa detik terakhir permainan Anda di memori.
Tekan satu tombol untuk menyimpan momen yang baru saja terjadi,
tanpa merekam dari awal. Tidak ada akun, feed, iklan, telemetri,
atau watermark. Semua clip tersimpan lokal di komputer Anda.

Aplikasi dirancang untuk perangkat berspesifikasi terbatas:
encoding menggunakan hardware GPU, dan jendela aplikasi dapat
ditutup sepenuhnya selama bermain. Hanya perekam di system tray
yang tetap berjalan.

## Fitur

- **Instant replay** — `F9` menyimpan detik-detik terakhir sebagai
  clip. Durasi buffer dapat diatur dari 15 detik hingga 5 menit.
- **Perekaman sesi** — `F10` memulai dan menghentikan perekaman
  sesi penuh. `F8` menandai momen selama perekaman.
- **Audio** — audio game dan mikrofon dapat dicampur atau dipisah
  ke track tersendiri, dengan peredam noise mikrofon.
- **Editor** — pemotongan clip, pengaturan volume per track, dan
  ekspor dengan preset ukuran untuk Discord.
- **Sumber capture** — deteksi jendela game otomatis, atau kunci
  manual ke jendela/layar tertentu.
- **Aktivitas Discord** — profil Discord menampilkan game yang
  sedang dimainkan, dengan keterangan "with OD Clip".
- **Bahasa** — Bahasa Indonesia (bawaan) dan Inggris.
- **Tema** — Crimson, hitam-merah khas Ophelia District.

## Penggunaan

1. Unduh installer dari halaman **Releases**, atau artifact build
   terbaru di tab **Actions**. Installer belum ditandatangani;
   apabila Windows SmartScreen memberi peringatan, pilih
   *More info → Run anyway*.
2. Buka OD Clip dan atur kualitas serta hotkey. Tutup jendela
   aplikasi; perekam tetap siaga di system tray.
3. Tekan `F9` untuk menyimpan clip. Clip tersimpan di
   `Videos\OD-Clip`.
4. Buka kembali OD Clip untuk meninjau, memotong, dan mengekspor
   clip.

Untuk GPU terintegrasi, mulai dari 720p–1080p, 30–60 FPS,
encoder H.264. Naikkan kualitas secara bertahap selama performa
game tetap stabil.

## Build dari Source

Membutuhkan Node.js 22 dan Rust stable di Windows.

```powershell
./scripts/restore-assets.ps1
npm ci
npx tauri build --bundles nsis
```

Ikon dan suara preset disimpan sebagai teks base64 di
`assets-b64/`; script di atas mengembalikannya ke bentuk biner.
FFmpeg dan ffprobe sidecar harus ditempatkan di
`src-tauri/binaries/` sebelum build rilis. Lihat
`.github/workflows/build-windows.yml` untuk proses otomatisnya.

## Status

Alpha, versi 0.1.0. Diuji pada Ryzen 7 5700U, Radeon Vega 8,
RAM 8 GB. Laporan bug dan usulan fitur dapat disampaikan melalui
Issues.

## Kredit dan Lisensi

OD Clip merupakan fork dari
[iKoch](https://github.com/its-lemon/iKoch) karya its-lemon,
dengan rebrand, Bahasa Indonesia, dan penyesuaian untuk
Ophelia District.

Dirilis di bawah lisensi MIT. Lihat [LICENSE](LICENSE).
OD Clip tidak berafiliasi dengan Medal.tv.
