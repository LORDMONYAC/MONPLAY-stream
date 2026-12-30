# Catatan rilis

## v2.5.0
- Mode Game dihapus (layar hitam). Tombol Kunci kembali.
- Saat terkunci, chat ditampilkan putih tebal di latar hitam agar tetap terbaca ketika transparan.

## v2.4.0
- Tombol Kunci diganti Mode Game: latar transparan, tulisan chat, angka, dan info join/like tetap jelas, klik tembus. Ctrl+Alt+K kunci/buka, Ctrl+Alt+X tutup.

## v2.3.0
- Transparansi Dock 30-100% (menu Alat).
- Kunci Dock: hanya chat yang tampil dan klik tembus. Buka dengan Ctrl+Alt+K.

## v2.2.2
- Gambar karakter bot diganti gambar polos.

## v2.2.1 (calon rilis)
- Tambah LICENSE (AGPL-3.0), daftar komponen pihak ketiga, dan panduan masalah. Tidak ada fitur baru.

## v2.2.0
- Halaman /cadangan: ekspor dan impor pengaturan overlay, unggah suara MP3.

## v2.1.0
- MONPLAY.bat: jalankan aplikasi dari folder utama.
- GitHub Actions "Buat paket Windows": paket sudah berisi Node.js dan komponen, tinggal ekstrak dan klik.

## v2.0.0
- Nama baru: MONPLAY stream.
- Mode lokal: alert, chat, leaderboard, top gift, dan pengaturan berjalan di laptop tanpa Cloudflare.
- Suara dan GIF bawaan tidak disertakan; unggah sendiri.

## v1.4.0 (30 Desember 2026)
- Pesan error dan status disimpan ke listener/log.txt (maks sekitar 500 KB, plus satu log.lama.txt).
- Kalau program mati mendadak, mulai-alert.bat menyalakannya lagi (maks 5 kali). Tekan Mulai lagi di Dock.
- studio.json punya cadangan (studio.json.bak) yang dipakai otomatis kalau file utama rusak.

## v1.3.0 (30 Desember 2026)
- Peserta undian yang masuk bersamaan dikirim gabungan tiap 1/4 detik (lebih ringan).
- Peserta dan pemenang undian disimpan di studio.json, tidak hilang kalau program ditutup.
- Nama pembuat (LordMonyac) tampil di Dock (menu Alat) dan README.

## v1.2.0 (30 Desember 2026)
- Antrian mabar: semua nama tampil bernomor. Kalau kolom penuh ke bawah, lanjut ke kolom baru (sebelumnya hanya 6 nama).
- Undian: nama peserta tampil di overlay pemenang (/o/winner) sejak "Buka pendaftaran" (sebelumnya hanya pemenang).
- Ukuran huruf daftar menyesuaikan jumlah peserta dan ukuran Browser Source.

File berubah: listener/overlay/widget.html, listener/studio.js, listener/dock.html, listener/package.json, listener/package-lock.json, CHANGELOG.md.

## v1.1.0 (30 Desember 2026)
Perbaikan tampilan Dock:
- Panel menu (Suara, Tampilan, Daftar, Alat, Studio) tidak lagi menutupi live chat.
- Jendela sempit: panel di bawah menu bar, chat di bawah panel. Tinggi panel bisa ditarik dari pojok kanan bawahnya.
- Jendela lebar (760 px ke atas): panel pindah ke samping kanan chat.
- Panel punya judul dan tombol ✕. Panel tidak tertutup saat chat diklik atau jendela diubah ukurannya.
- Angka penonton/like disembunyikan sementara kalau panel terbuka di jendela pendek.
- Nomor versi tampil di menu bar (tersembunyi kalau jendela sangat sempit).

File berubah: listener/dock.html, listener/package.json, listener/package-lock.json, CHANGELOG.md (baru).

## v1.0.0 (sebelumnya)
- Panel menu melayang di atas daftar chat sehingga chat tertutup.
