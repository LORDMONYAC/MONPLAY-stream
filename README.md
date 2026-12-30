# MONPLAY stream

Alert dan overlay live streaming, berjalan di laptop sendiri. Dibuat oleh LordMonyac. Tidak berafiliasi dengan TikTok.

## Cara pakai (Windows)
Paket siap pakai: ekstrak, klik dua kali `MONPLAY.bat`, lanjut ke langkah 3. Dari kode sumber, ikuti semua langkah.

1. Pasang Node.js (https://nodejs.org), lalu ekstrak folder ini.
2. Klik dua kali `listener/mulai-alert.bat`. Dock akan terbuka; isi username lalu tekan Mulai.
3. Di OBS, tambah Browser Source:
   - Alert: http://127.0.0.1:3900/overlay-alert
   - Chat: http://127.0.0.1:3900/overlay-chat
   - Leaderboard: http://127.0.0.1:3900/overlay-leaderboard
   - Top gift: http://127.0.0.1:3900/overlay-topgift
4. Atur tampilan di http://127.0.0.1:3900/admin (kolom kunci boleh dikosongkan).

## Kalau bermasalah
- Windows menampilkan peringatan: pastikan paket diunduh dari repo resmi ini.
- Port sudah dipakai: tutup jendela MONPLAY atau versi lain yang masih jalan.
- Tidak tersambung: pastikan akun sedang live dan internet lancar. Koneksi TikTok tidak resmi, jadi sewaktu-waktu bisa gagal.
- Melapor masalah: sertakan listener/log.txt, hapus dulu kunci atau password di dalamnya.

## Lisensi
AGPL-3.0, lihat LICENSE. Komponen lain: PIHAK-KETIGA.md.
