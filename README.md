# OD Clip

**Clip momen terakhir, tanpa aplikasi berat yang ikut nongkrong.**

OD Clip adalah perekam clip ringan untuk Windows dari Ophelia District.
Ia menyimpan beberapa detik terakhir permainanmu di memori, jadi saat
momen bagus baru saja lewat, satu tombol cukup untuk menyimpannya —
tanpa harus merekam dari awal dan tanpa akun, feed, atau watermark.

Dibuat untuk PC dan laptop spek pas-pasan: encoder hardware GPU yang
kerja, bukan CPU, dan jendela aplikasinya boleh ditutup total selagi
main. Yang tinggal hanya perekam kecil di tray.

## Yang bisa dilakukan

- **Instant replay** — tekan `F9`, detik-detik terakhir tersimpan jadi
  clip. Panjang buffer bisa diatur dari 15 detik sampai 5 menit.
- **Rekam sesi penuh** — `F10` untuk mulai/berhenti merekam sesi
  panjang, `F8` untuk menandai momen di tengah rekaman.
- **Audio game + mikrofon** — bisa dicampur atau dipisah jadi track
  sendiri-sendiri, lengkap dengan peredam noise mikrofon.
- **Editor clip bawaan** — potong awal/akhir, atur volume per track,
  lalu ekspor dengan preset ukuran siap kirim ke Discord.
- **Deteksi game otomatis** — perekaman mengikuti jendela game yang
  sedang aktif, atau kunci manual ke satu jendela/layar.
- **Bahasa Indonesia** sebagai bahasa bawaan, Inggris juga tersedia.
- **Tema Crimson** hitam-merah khas Ophelia District.

Yang sengaja tidak ada: akun, upload cloud, feed sosial, iklan,
telemetri, watermark, dan fitur berbayar yang dikunci. Clip kamu
tinggal di komputermu, di folder `Videos\OD Clip`.

## Cara pakai

1. Download installer dari halaman **Releases** (atau artifact build
   terbaru di tab **Actions**), lalu install seperti biasa.
   Windows SmartScreen mungkin memberi peringatan karena installer
   belum ditandatangani — pilih *More info → Run anyway*.
2. Buka OD Clip sekali untuk mengatur kualitas dan hotkey, lalu
   tutup jendelanya. Perekam tetap siaga di tray.
3. Main seperti biasa. Momen bagus lewat? Tekan `F9`.
4. Buka lagi OD Clip untuk melihat, memotong, dan mengekspor clip.

Saran untuk laptop GPU terintegrasi (mis. Radeon Vega): mulai dari
720p–1080p, 30–60 FPS, encoder H.264, dan naikkan pelan-pelan
selama FPS game tetap nyaman.

## Build dari source

Butuh Node.js 22 dan Rust stable di Windows.

```powershell
./scripts/restore-assets.ps1   # kembalikan ikon & suara dari assets-b64/
npm ci
npx tauri build --bundles nsis
```

Ikon dan suara preset disimpan sebagai teks base64 di `assets-b64/`
supaya repo ini bisa dipush lewat tooling teks; script di atas
mengembalikannya jadi file biner asli. FFmpeg/ffprobe sidecar perlu
ditaruh di `src-tauri/binaries/` sebelum build rilis — lihat workflow
`.github/workflows/build-windows.yml` untuk contoh otomatisnya.

## Status

Alpha, versi 0.1.0. Dipakai dan diuji di laptop Ryzen 7 5700U /
Radeon Vega 8 / RAM 8 GB. Laporan bug dan saran fitur diterima lewat
Issues.

## Kredit & lisensi

OD Clip adalah fork dari [iKoch](https://github.com/its-lemon/iKoch)
karya its-lemon, dengan rebrand, bahasa Indonesia, dan penyesuaian
untuk Ophelia District. Terima kasih untuk fondasi perekamnya yang
ringan.

Dirilis di bawah lisensi MIT — lihat [LICENSE](LICENSE).
OD Clip tidak berafiliasi dengan Medal.tv.
