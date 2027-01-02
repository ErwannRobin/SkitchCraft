<div align="center">

<img src="../../app/src/assets/app-icon.png" width="112" alt="Ikon SkitchCraft">

# SkitchCraft

### Capture. Annotate. Share.

**Cara cepat, gratis, dan open source untuk menjelaskan apa pun lewat gambar.**<br>
Tangkap layar, tambahkan panah, samarkan yang privat, beri anotasi pada PDF, lalu lanjutkan pekerjaan, di macOS, Windows, dan Linux.

[![GitHub stars](https://img.shields.io/github/stars/ErwannRobin/SkitchCraft?style=flat&logo=github&color=f0326e)](https://github.com/ErwannRobin/SkitchCraft/stargazers)
[![Latest release](https://img.shields.io/github/v/release/ErwannRobin/SkitchCraft?color=f0326e)](https://github.com/ErwannRobin/SkitchCraft/releases/latest)
[![MIT license](https://img.shields.io/github/license/ErwannRobin/SkitchCraft?color=111)](../../LICENSE)
![macOS](https://img.shields.io/badge/macOS-supported-111?logo=apple&logoColor=white)
![Windows](https://img.shields.io/badge/Windows-supported-0078D4?logo=windows&logoColor=white)
![Linux](https://img.shields.io/badge/Linux-supported-FCC624?logo=linux&logoColor=black)
[![Try it in your browser](https://img.shields.io/badge/try%20it-in%20your%20browser-f0326e)](https://skitchcraft.app/)
![Languages](https://img.shields.io/badge/languages-22-f0326e)
![Built with Tauri 2 and Rust](https://img.shields.io/badge/built%20with-Tauri%202%20%2B%20Rust-24C8DB?logo=tauri&logoColor=white)

[English](../../README.md) · [中文](README.zh.md) · [Español](README.es.md) · [हिन्दी](README.hi.md) · [العربية](README.ar.md) · [Português](README.pt.md) · [বাংলা](README.bn.md) · [Русский](README.ru.md) · [日本語](README.ja.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [한국어](README.ko.md) · [Italiano](README.it.md) · [Türkçe](README.tr.md) · [Tiếng Việt](README.vi.md) · **Bahasa Indonesia** · [Polski](README.pl.md) · [Nederlands](README.nl.md) · [ไทย](README.th.md) · [Українська](README.uk.md)

<img src="../screenshots/id/hero.png" alt="SkitchCraft sedang memberi anotasi pada tangkapan layar dasbor: panah, balon keterangan, sorotan, cap, dan alamat e-mail yang dipikselkan" width="100%">

</div>

---

## Mengapa SkitchCraft?

Sering kali Anda tidak butuh editor foto. Anda butuh **menunjukkan sesuatu kepada orang lain**: bug di sebuah halaman, tombol yang harus diklik, pasal kontrak yang perlu diubah, foto yang Anda pilih. SkitchCraft dibuat untuk momen seperti itu.

- ⚡ **Instan.** Terbuka dalam sekejap dan tetap cepat pada gambar 200 megapiksel, berkat mesin Rust dan perender ubin berbasis GPU.
- 🎯 **Jelas.** Satu baris alat, panah besar yang ramah, tanpa panel layer yang harus dipelajari. Jika Anda pernah memakai Skitch, Anda sudah tahu cara memakainya.
- 🔒 **Privat.** Semuanya terjadi di komputer Anda. Tanpa akun, tanpa unggahan, tanpa langganan. Bagian yang disamarkan dibakar langsung ke piksel dan diperiksa saat ekspor.
- 📄 **Lebih dari sekadar tangkapan layar.** Beri anotasi pada PDF, perbaiki salah ketik di teks PDF itu sendiri, jelajahi satu folder penuh, bandingkan dua gambar, lakukan edit cepat.
- 🌍 **Di mana saja.** Aplikasi yang terasa native di macOS, Windows, dan Linux, dalam 22 bahasa.
- 💸 **Gratis dan open source.** Selamanya.

## Sekilas tur

<table>
<tr>
<td width="50%" valign="top">
<img src="../screenshots/annotate-dark.png" alt="Memberi anotasi pada pemandangan dengan tema gelap, panel stiker dan cap terbuka"><br>
<b>Anotasi apa saja.</b> Panah (lurus atau melengkung), teks, persegi panjang, elips, pena dan stabilo, nomor langkah, cap, dan stiker emoji, masing-masing dengan kontur kontras agar terbaca di latar apa pun. Tema terang dan gelap.
</td>
<td width="50%" valign="top">
<img src="../screenshots/pdf.png" alt="PDF dua halaman terbuka dengan hasil pencarian disorot dan strip halaman"><br>
<b>PDF yang sungguhan.</b> Buka, beri anotasi, dan simpan PDF dengan semua alat. Pilih dan salin teks aslinya, cari di dalamnya, ikuti tautannya, bahkan edit satu baris teks langsung di tempat: disimpan sebagai teks asli, dengan font bawaan halaman itu.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="../screenshots/folder-grid.png" alt="Sebuah folder berisi gambar dan satu PDF dalam tampilan kisi"><br>
<b>Penampil gambar sejati.</b> Buka folder, bukan "pustaka". Telusuri gambar dengan strip film, beralih ke kisi (⌘J), urutkan menurut nama, tanggal, ukuran file, atau dimensi, baca metadata EXIF dan GPS, bandingkan dua gambar berdampingan.
</td>
<td width="50%" valign="top">
<img src="../screenshots/command-palette.png" alt="Palet perintah di atas gambar yang sudah diberi anotasi"><br>
<b>Mengutamakan keyboard.</b> Setiap aksi hanya sejauh ⌘K di palet perintah, setiap alat punya pintasan satu huruf, dan tombol bisa menampilkan pintasannya selagi Anda mempelajarinya.
</td>
</tr>
</table>

## Fitur

### 📸 Tangkap
- **Area, jendela, atau layar penuh**, dengan pintasan global (⇧⌘2 area, ⇧⌘1 layar) yang tetap berfungsi saat SkitchCraft berjalan di latar belakang.
- **Tempel** gambar apa pun dari papan klip (⌘V) atau **jatuhkan** file ke jendela.
- Linux: memakai alat tangkap layar bawaan desktop Anda (Spectacle, GNOME Screenshot, grim + slurp, maim, scrot…).

### ✏️ Anotasi
- **Panah** lurus atau melengkung, dengan ujung meruncing ala Skitch.
- **Teks** dengan lingkar cahaya otomatis, sehingga tetap terbaca di gambar yang ramai.
- **Bentuk**: persegi panjang (sudut membulat atau tidak) dan elips, hanya garis tepi atau terisi.
- **Pena dan stabilo**, **nomor langkah** (1, 2, 3…) untuk tutorial.
- **Sorotan**: meredupkan semuanya kecuali satu atau beberapa area (persegi panjang atau elips), dengan kekuatan yang bisa diatur.
- **Kaca pembesar** (mode lanjutan): persegi panjang atau elips yang menampilkan apa yang ada di belakangnya dalam ukuran lebih besar (1,5× hingga 6×).
- **Ukur** (mode lanjutan): mengukur jarak dalam piksel dengan menyeret, atau lebar dan tinggi sebuah item dengan mengekliknya (tepinya ditemukan otomatis); juga dalam piksel logis untuk tangkapan Retina. Ukuran bisa dicap pada gambar sebagai panah dimensi.
- **Cap**: Disetujui, Ditolak, Peringatan, Info, Catatan, Suka, Rahasia, Ditunda, dengan label yang bisa diedit.
- **Stiker emoji** dari panel yang bisa dicari.
- Pindahkan, ubah ukuran, putar, ganti warna, duplikasi, dan susun objek apa pun; gayanya mengikuti pilihan Anda.
- **Urungkan tanpa batas**, plus garis waktu **riwayat tindakan**: lompat kembali ke langkah mana pun, atau cabangkan versi lama ke jendela baru.

### 🕶️ Samarkan dengan aman
- **Pikselkan**, **blok solid**, atau **hapus**, dalam bentuk persegi panjang atau elips, dengan pratinjau langsung.
- Bagian yang disamarkan **dibakar ke piksel hasil ekspor dan diverifikasi**, tidak pernah dibiarkan sebagai layer yang bisa dilepas. Menyimpan dokumen yang bisa diedit dan masih memuat piksel tersembunyi akan menampilkan peringatan privasi.

### 📄 PDF
- Buka PDF multi-halaman, beri anotasi pada halaman mana pun dengan semua alat, simpan kembali sebagai PDF.
- **Pilih, salin, dan cari** teks asli halaman (⌘F, ⌘G / ⇧⌘G).
- **Edit teks langsung di tempat**: klik dua kali sebuah baris, ketik, dan disimpan sebagai teks asli, dengan font halaman itu jika font tersebut memiliki hurufnya.
- Tautan yang bisa diklik, navigasi halaman (⌥↑ / ⌥↓), dokumen yang dilindungi kata sandi.

### 🖼️ Lihat dan jelajahi
- Membuka **gambar raksasa secara instan**: piramida ubin yang dirender GPU dengan manajemen warna (profil ICC tersemat dikonversi ke sRGB).
- **Strip film folder** dan **tampilan kisi** dengan cache thumbnail; PDF muncul di strip lengkap dengan halamannya.
- **GIF, APNG, dan WebP animasi** bisa diputar dan diberi anotasi dengan semua alat; **video** (MP4, MOV, WebM) bisa diputar serta diputar atau dibalik.
- **Inspektur** dengan metadata kamera, lensa, eksposur, tanggal, dan GPS.
- **Bandingkan** dua gambar berdampingan dengan zoom dan geser yang tersinkron.
- **Salin teks dari gambar mana pun** (di macOS, lewat pengenalan teks di perangkat).

### 🪄 Edit cepat
- **Potong** dengan rasio aspek, **luruskan**, dan koreksi **perspektif**.
- **Putar** 90° atau sudut berapa pun, **balik**, **ubah ukuran**.
- **Sesuaikan warna**: kecerahan, kontras, saturasi, eksposur, suhu.
- Perintah pintar di perangkat: **hapus latar** (macOS), **perbesar 2× / 4×**, **perluas kanvas**, **luruskan dokumen**, **perbaiki mata merah**. Tanpa cloud.

### 💾 File dan berbagi
- Ekspor ke **PNG, JPEG, WebP, TIFF, BMP, OpenRaster** dan **PDF**, serta **GIF / APNG / WebP** animasi.
- **Dokumen yang bisa diedit `.skitchcraft`**: buka lagi nanti dan setiap panah tetap berupa panah. Di baliknya adalah file OpenRaster, jadi aplikasi lain masih bisa menampilkannya.
- **Salin** gambar yang sudah diratakan (⌘C), **seret** langsung dari jendela ke chat atau e-mail, atau gunakan menu **Bagikan** sistem.
- **Pemulihan saat crash** mengembalikan pekerjaan yang belum disimpan pada peluncuran berikutnya; perubahan eksternal pada file yang terbuka juga terdeteksi.

### 🧭 Kenyamanan
- 22 bahasa antarmuka, mengikuti sistem Anda atau dipilih di Pengaturan.
- Tema terang dan gelap, banyak jendela, layar penuh sejati, pusat notifikasi dengan pengaturan per jenis.
- Dibuat dengan memperhatikan aksesibilitas: navigasi keyboard di mana-mana, kontrol berlabel.

## Perbandingan

| | **SkitchCraft** | Skitch | CleanShot X | Shottr | Flameshot | ShareX |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| macOS | ✅ | ✅ | ✅ | ✅ | ✅ | — |
| Windows | ✅ | — ¹ | — | — | ✅ | ✅ |
| Linux | ✅ | — | — | — | ✅ | — |
| Gratis | ✅ | ✅ | — | ◐ ² | ✅ | ✅ |
| Open source | ✅ | — | — | — | ✅ | ✅ |
| Dikembangkan aktif | ✅ | — | ✅ | ✅ | ✅ | ✅ |
| Tangkap layar | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Panah, teks, bentuk, stabilo | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Pikselkan / buramkan info sensitif | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Beri anotasi pada PDF | ✅ | ✅ | — | — | — | — |
| Edit teks PDF | ✅ | — | — | — | — | — |
| Salin teks dari gambar (OCR) | ◐ ³ | — | ✅ | ✅ | — | ✅ |
| Penampil folder dengan strip film dan kisi | ✅ | — | — | — | — | — |
| Buka dan beri anotasi pada GIF animasi | ✅ | — | — | — | — | — |
| Potong, putar, ubah ukuran, atur warna | ✅ | ◐ | ◐ | ◐ | — | ✅ |
| Tangkapan bergulir | — | — | ✅ | ✅ | — | ✅ |
| Rekam layar | — | — | ✅ | — | — | ✅ |

✅ ya · ◐ sebagian · — tidak

¹ Skitch untuk Windows sudah dihentikan. ² Gratis dengan lisensi berbayar opsional. ³ Untuk saat ini hanya macOS.

*Berdasarkan dokumentasi publik tiap produk per November 2026. Menemukan kesalahan? Silakan buka issue.*

**Belum ada di daftar:** tangkapan bergulir, perekaman layar, dan tautan cloud ada di peta jalan. SkitchCraft lebih dulu berfokus mengerjakan tugas gambar sehari-hari dengan sangat baik, secara offline.

## Dapatkan SkitchCraft

SkitchCraft sedang dalam tahap beta. Penguji mendapatkan installer dari [skitchcraft.com](https://skitchcraft.com):

| Sistem | Installer |
|---|---|
| macOS (Apple silicon dan Intel) | `.dmg` |
| Windows | `.exe` |
| Linux (x86_64, ARM64) | `.AppImage` (distribusi apa pun), `.deb` (Debian, Ubuntu), `.rpm` (Fedora, openSUSE) atau Flatpak |

Aplikasi memperbarui dirinya sendiri, kecuali Flatpak: instal file `.flatpak` yang baru di atas yang lama (`flatpak install --user SkitchCraft_<version>_<arch>.flatpak`).

Anda juga bisa membangunnya dari kode sumber dalam beberapa menit (lihat [Pengembangan](#development)):

```sh
git clone https://github.com/ErwannRobin/SkitchCraft.git
cd SkitchCraft
make setup && make bundle   # installers for this system land in target/release/bundle/
```

## Pintasan keyboard

| Aksi | macOS | Windows / Linux |
|---|---|---|
| Palet perintah | ⌘K | Ctrl+K |
| Tangkap area / layar | ⇧⌘2 / ⇧⌘1 | Ctrl+Shift+2 / Ctrl+Shift+1 |
| Buka gambar / folder | ⌘O / ⇧⌘O | Ctrl+O / Ctrl+Shift+O |
| Tempel gambar | ⌘V | Ctrl+V |
| Salin gambar beranotasi | ⌘C | Ctrl+C |
| Simpan / Simpan sebagai | ⌘S / ⇧⌘S | Ctrl+S / Ctrl+Shift+S |
| Simpan dokumen yang bisa diedit | ⌥⌘S | Ctrl+Alt+S |
| Tampilan kisi / Inspektur | ⌘J / ⌘I | Ctrl+J / Ctrl+I |
| Cari di PDF | ⌘F | Ctrl+F |
| Alat: pilih, panah, teks, bentuk, pena, samarkan, potong, ukur, langkah | V A T R P B C M N | V A T R P B C M N |
| Semua pintasan | ⌘/ | Ctrl+/ |

<details>
<summary><b>Tips dan batasan yang perlu diketahui</b></summary>

- **Layar penuh** (⌃⌘F di macOS, ⌘↩ di tempat lain, tombol hijau, menu Jendela): jendela memenuhi seluruh layar tanpa sudut membulat atau strip transparan, dan kembali ke bingkai sebelumnya saat keluar. Sama untuk semua jalur.
- **Notifikasi** memiliki daftar jenis yang tetap (simpan, tangkap, papan klip, edit, perubahan file, PDF, bagikan, teks, aplikasi, kesalahan). **Pengaturan ▸ Notifikasi** selalu menampilkan semuanya; masing-masing bisa ditampilkan sebagai toast, dibisukan (hanya disimpan di pusat notifikasi), atau disembunyikan. Kesalahan bisa dibisukan tetapi tidak pernah disembunyikan. Pusat notifikasi (⌥⌘N) mengelompokkan entri menurut jenis, terbaru lebih dulu, dengan tombol Hapus untuk setiap jenis.
- **Teks PDF** adalah teks asli halaman: seret untuk memilih, klik dua kali sebuah kata, klik tiga kali satu baris, ⌘A memilih teks halaman, ⌘C menyalinnya beserta pemisah barisnya (gambar disalin bila tidak ada yang dipilih).
- **Mengedit teks PDF**: dengan alat Teks klik sebuah baris, atau tekan Enter pada pilihan, atau klik kanan ▸ Edit teks. Baris diubah langsung di tempat dan disimpan sebagai teks asli dengan font halaman itu jika font tersebut memiliki hurufnya, jika tidak dengan font standar terdekat. Batasan: baris yang diputar dan baris kanan-ke-kiri bisa disalin tetapi tidak bisa diedit; teks di dalam form XObject atau font Type 3 ditutup, bukan dihapus, saat disimpan; menyimpan PDF yang dilindungi kata sandi ditolak.
- **Pencarian dan halaman PDF**: ⌘F membuka bilah pencarian di seluruh halaman (⌘G / ⇧⌘G untuk hasil berikutnya / sebelumnya, Esc menutup; sorotan tidak digambar pada halaman yang gambarnya sudah diedit). ⌥↑ / ⌥↓ atau PageUp / PageDown berpindah halaman; bilah status menampilkan "Page n of m" dan menerima nomor halaman. PDF yang dilindungi kata sandi akan meminta kata sandinya.
- **Kisi** adalah ⌘J (⌘G mencari hasil berikutnya di PDF).

</details>

---

<a id="development"></a>

## Pengembangan

SkitchCraft adalah aplikasi [Tauri 2](https://v2.tauri.app/): inti Rust (dekode, manajemen warna, piramida ubin, rasterizer anotasi, penulis PDF) dan antarmuka React + TypeScript dengan perender ubin WebGL2.

Prasyarat: rustup (toolchain yang dikunci di `rust-toolchain.toml` terpasang sendiri), Node.js 22+, GNU make, dan [prasyarat platform Tauri 2](https://v2.tauri.app/start/prerequisites/) (Xcode Command Line Tools di macOS; MSVC Build Tools dan WebView2 di Windows, gunakan Git Bash untuk `make`; WebKitGTK 4.1 dan GTK 3 di Linux, lihat di bawah).

```sh
make setup      # install UI dependencies, fetch crates
make dev        # desktop app with hot reload
make dev-ui     # UI only, in a browser, with the mock backend
make check      # rustfmt + clippy + typecheck + all tests (pre-push gate)
make bench      # engine benchmark (quick synthetic set)
make selftest   # end-to-end self-test of the release app
make help       # every target
```

Tangkapan layar di README dibuat dari antarmuka pada backend tiruan (mock) dengan gambar contoh: lihat [scripts/screenshots](../../scripts/screenshots/README.md).

### Linux

Di Debian atau Ubuntu, pasang dulu pustaka sistemnya:

```sh
sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev
```

Di Fedora:

```sh
sudo dnf install -y webkit2gtk4.1-devel gtk3-devel libappindicator-gtk3-devel librsvg2-devel libxdo-devel openssl-devel
```

Untuk membangun semua installer Linux, termasuk Flatpak, di Linux atau di Mac (dalam Docker):

```sh
make release-linux-setup   # once: system libraries, flatpak-builder and the Flatpak runtime (on a Mac: a Docker image)
make bundle-linux          # .AppImage, .deb, .rpm and .flatpak in target/release-linux/<version>/linux/
```

`make bundle` membangun paket `.deb`, `.rpm`, dan `.AppImage`. Catatan:

- **Tangkap layar** memakai alat tangkap layar bawaan desktop, yang ditemukan di `PATH`: `spectacle` (KDE), `gnome-screenshot` (GNOME), `grim` + `slurp` (Sway, Hyprland), atau di X11 `maim`, `scrot`, atau `import` dari ImageMagick. Pengaturan menunjukkan alat yang dipakai. Jika tidak ada yang terpasang, penangkapan dinonaktifkan.
- **Pintasan tangkap global** hanya andal di X11. Di Wayland pintasan itu mungkin hanya aktif saat jendela SkitchCraft sedang difokuskan; gunakan tombol tangkap atau pintasan desktop sebagai gantinya.
- **Jendela kosong** pada beberapa driver GPU (sering NVIDIA di Wayland): jalankan dengan `WEBKIT_DISABLE_DMABUF_RENDERER=1 skitchcraft`.
- Cap emoji memakai font *Noto Color Emoji* bila terpasang, jika tidak memakai gambar bawaan.
- **Flatpak**: tangkapan layar memakai alat tangkapan layar yang terpasang di komputer (melalui `flatpak-spawn --host`). Perekaman layar dan penyuntingan video memakai `ffmpeg` dari runtime GNOME, yang mungkin tidak punya beberapa codec; jika gagal, gunakan AppImage, `.deb` atau `.rpm`.

### Struktur repositori

```text
crates/sc-engine     decode, orientation, ICC→sRGB, tile pyramid, image store, thumbnails
crates/sc-annotate   annotation model + CPU rasterizer for flattened export
crates/sc-edit       image edits (crop, rotate, resize, color, on-device smart commands)
crates/sc-capture    screen capture and global shortcuts
crates/sc-folder     folder scanning, sorting, thumbnail disk cache
crates/sc-pdf        PDF saving: annotations, edited text, flattened pages
crates/sc-ora        OpenRaster and .skitchcraft documents
crates/sc-meta       EXIF / GPS metadata
crates/sc-db         SQLite recents and crash-recovery snapshots
crates/sc-bench      headless benchmark (synthetic and real images)
app/                 React + TypeScript UI (WebGL2 tile renderer, annotation overlay)
app/src-tauri        Tauri 2 shell (commands + sc:// tile protocol)
```

### Dokumen

| Dokumen | Tujuan |
|---|---|
| [docs/PRD.md](../PRD.md) | Kebutuhan produk dan arsitektur target |
| [docs/decisions.md](../decisions.md) | Keputusan rekayasa dan kapan perlu ditinjau ulang |
| [docs/openraster-compatibility.md](../openraster-compatibility.md) | Apa yang bertahan setelah bolak-balik ORA |
| [docs/phase0/prototype-architecture.md](../phase0/prototype-architecture.md) | Kontrak modul (API Rust, IPC, protokol `sc://`) |
| [docs/phase0/validation-plan.md](../phase0/validation-plan.md) | Pertanyaan kinerja, kriteria selesai, prosedur benchmark |

## Berkontribusi

Laporan bug, ide, terjemahan, dan pull request sangat disambut. Sebelum membuka pull request, jalankan `make check` (pemformatan, lint, pemeriksaan tipe, dan semua pengujian). String antarmuka berada di `app/src/i18n/locales/`, satu file per bahasa, dengan teks Inggris sebagai kuncinya.

## Kredit

SkitchCraft berdiri di atas pundak [Tauri](https://tauri.app/), [pdf.js](https://mozilla.github.io/pdf.js/) (Apache-2.0), [lopdf](https://github.com/J-F-Liu/lopdf), [tiny-skia](https://github.com/RazrFalcon/tiny-skia), [resvg](https://github.com/linebender/resvg), dan karya seni [Fluent Emoji](https://github.com/microsoft/fluentui-emoji) (MIT). Proyek ini terinspirasi oleh Skitch, aplikasi anotasi yang sangat dicintai. SkitchCraft adalah proyek independen, tidak berafiliasi dengan atau didukung oleh Evernote; Skitch adalah merek dagang pemiliknya.

## Lisensi

SkitchCraft dirilis di bawah [Lisensi MIT](../../LICENSE). Karya grafis yang disertakan tetap memakai lisensinya sendiri: [Fluent Emoji](../../assets/emoji/LICENSE) (MIT), [Fluent UI System Icons](../../assets/icons/LICENSE) (MIT), [Community Sans](../../assets/fonts/OFL.txt) (SIL Open Font License 1.1), dan [font Gabarito](../../site/public/fonts/OFL.txt) situs web (SIL Open Font License 1.1).
