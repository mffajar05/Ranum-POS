# Product Requirements Document (PRD): Ranum Pos — Aplikasi POS Desktop Lokal

**Target Platform:** Windows 10 / Windows 11 Desktop (64-bit)

**Mode Operasi:** 100% Lokal / Offline (Tanpa Koneksi Internet)

**Distribusi:** Standalone Offline Installer (`.exe` / `.msi`) — Dapat Diinstal di Laptop/PC Windows Lainnya

**Target Pembaca:** Developer & LLM Coding Agents (Cursor, Claude Code, Codex, Gemini CLI, dll.)

## 1. Ringkasan Eksekutif & Konteks Bisnis

**Ranum Pos** adalah aplikasi Point of Sale (POS) desktop lokal yang dirancang khusus untuk usaha ritel Alat Tulis Kantor (ATK) dan layanan harian seperti **Print, Fotokopi, ATK, Pembayaran Online, dan Layanan Lainnya**. Profil toko (nama toko, alamat, dan kontak) bersifat dinamis dan dapat diatur oleh pengguna saat instalasi pertama maupun melalui menu Pengaturan.

Tujuan proyek ini adalah membangun **Ranum Pos**, aplikasi desktop Point of Sale (POS) lokal untuk PC/laptop Windows yang:

1. Berjalan sepenuhnya **offline** tanpa server cloud atau ketergantungan internet.

2. Memiliki antarmuka **clean, minimalist, bebas distraksi, dan ramah pengguna** dengan alur kerja yang sederhana namun memiliki fitur bisnis yang lengkap dan proper.

3. Menggunakan identitas visual **Ranum Pos** yang hangat, modern, dan ramah di mata (nuansa krem hangat, aksen oranye cerah, dan biru navy yang tegas).

4. **Dinamis untuk jangka panjang** dalam 1 aplikasi desktop: saat ini dapat dipakai sendiri oleh Pemilik Toko, dan ke depan dapat menambah/menonaktifkan akun **Karyawan Kasir** kapan saja dengan **login terpisah**, **pembatasan ketat hak akses kasir**, serta **Log Aktivitas (Audit Trail)** untuk kebutuhan audit internal.

5. Dilengkapi manajemen **keluar-masuk stok barang (kartu stok)**, **pengaturan margin harga**, dan **laporan keuangan toko** (omzet, HPP, pengeluaran operasional, arus kas, dan laba bersih riil).

6. Mendukung **fitur scanner barcode secara opsional** (dapat diaktifkan atau dinonaktifkan sesuai kebutuhan sehingga kasir tetap nyaman menggunakan mode manual saja).

7. Dapat **diinstal dengan mudah di laptop/PC Windows lainnya** lewat file installer tunggal tanpa perlu setup teknis, internet, atau lisensi terkunci perangkat.

### Batasan Keras (Hard Constraints untuk Agent LLM)

* **MUST** berjalan 100% offline setelah terinstal di Windows (tidak boleh memuat font, ikon, skrip, atau aset apa pun dari CDN eksternal saat runtime).

* **MUST** dapat diinstal dan dijalankan di laptop/PC Windows 10/11 lain menggunakan installer mandiri (`.exe` / `.msi`) tanpa membutuhkan Node.js, Rust, atau koneksi internet saat instalasi.

* **MUST** menjaga tampilan tetap sederhana dan fokus pada fitur (navigasi sidebar maksimal 6 menu untuk Pemilik dan 2 menu untuk Kasir; sub-fitur dikelompokkan rapi memakai tab di dalam halaman terkait).

* **MUST** memisahkan autentikasi & membatasi ketat hak akses antara **Pemilik Toko (`OWNER`)** dan **Karyawan Kasir (`CASHIER`)** di 3 lapis (UI, Route Guard, dan Service/DB), dengan password/PIN tersimpan dalam bentuk hash aman (bukan plain text).

* **MUST** mencatat setiap aktivitas kritikal ke tabel **Log Aktivitas (`activity_logs`)** secara otomatis dan bersifat **append-only** (tidak boleh ada fitur edit atau hapus log demi integritas audit internal).

* **MUST** menyimpan seluruh data ke database **SQLite lokal** di path dinamis `%APPDATA%\RanumPos\pos.db` (dilarang hardcode path user tertentu).

* **MUST** menyediakan toggle **Aktif/Nonaktif Scanner Barcode** (default: **Nonaktif / Mode Manual**) agar aplikasi tetap 100% fungsional tanpa alat scanner.

* **MUST** menyimpan seluruh nilai mata uang Rupiah (`IDR`) sebagai **bilangan bulat (`INTEGER`)**, bukan floating-point, untuk mencegah galat pembulatan.

* **MUST** menggunakan Bahasa Indonesia yang singkat, jelas, dan konsisten di seluruh teks UI.

* **MUST NOT** menambahkan fitur kompleks di luar ruang lingkup (seperti sinkronisasi cloud, multi-cabang real-time, jurnal akuntansi debit-kredit berlapis, hardware lock/DRM, atau integrasi API PPOB online).

## 2. Profil Pengguna, Pembatasan Hak Akses (RBAC) & Tujuan UX

Aplikasi ini menggunakan **1 aplikasi desktop terpadu** dengan **login terpisah** berdasarkan peran. Peran **Karyawan Kasir (`CASHIER`)** dibatasi secara ketat hanya pada operasional pelayanan harian dan **tidak dapat melihat maupun mengakses** fitur-fitur strategis milik **Pemilik Toko (`OWNER`)**.

### 2.1 Matriks Pembatasan Hak Akses (Permission Matrix)

| Fitur / Aksi | Pemilik Toko (`OWNER`) | Karyawan Kasir (`CASHIER`) | Keterangan Pembatasan | 
| ----- | ----- | ----- | ----- | 
| **Layar Kasir & Checkout** | Penuh | Penuh | Kasir hanya dapat memproses transaksi penjualan & mencetak struk. | 
| **Ubah Harga Jual ATK di Kasir** | Boleh | **Dibatasi (Terkunci)** | Harga barang ATK terkunci sesuai katalog; kasir tidak bisa menurunkan/mengubah harga satuan ATK. | 
| **Diskon Transaksi di Kasir** | Boleh | **Opsional (Default: Terkunci)** | Dapat dikontrol oleh Pemilik di Pengaturan (`allow_cashier_discount`, default `Off`). | 
| **Riwayat Transaksi & Cetak Ulang** | Semua kasir & semua tanggal | **Terbatas (Transaksi sendiri hari ini)** | Kasir hanya bisa melihat & cetak ulang struk miliknya hari ini (tercatat `RECEIPT_REPRINT`); tidak melihat total omzet toko atau transaksi kasir lain. | 
| **Batalkan Transaksi (Void)** | Boleh | **Dilarang** | Tombol tidak muncul; fungsi diblokir di `rbac.ts`. | 
| **Lihat Harga Modal, Margin & Laba** | Penuh | **Dilarang** | Kolom `cost_price`, `margin_value`, dan `line_profit` tidak pernah dikirim ke UI untuk `CASHIER`. | 
| **Kelola Produk, Harga & Margin** | Penuh | **Dilarang** | Menu `Produk & Stok` disembunyikan dan route diblokir. | 
| **Keluar-Masuk Stok (Kartu Stok / Opname)** | Penuh | **Dilarang** | Hanya Pemilik yang boleh restok, catat rusak/pakai sendiri, dan opname stok. | 
| **Laporan Keuangan & Pengeluaran Toko** | Penuh | **Dilarang** | Menu `Keuangan` disembunyikan dan route diblokir. | 
| **Log Aktivitas (Audit Trail)** | Lihat & Ekspor CSV | **Dilarang** | Menu `Log Aktivitas` khusus Pemilik (bersifat `append-only`, tidak bisa dihapus siapa pun). | 
| **Pengaturan Toko & Margin Default** | Penuh | **Dilarang** | Menu `Pengaturan` disembunyikan dan route diblokir (kecuali toggle Scanner Barcode cepat di layar kasir). | 
| **Manajemen Akun & Backup/Restore DB** | Penuh | **Dilarang** | Hanya Pemilik yang bisa tambah/nonaktifkan akun dan backup/restore database. | 
| **Ekspor Data (CSV)** | Penuh | **Dilarang** | Mencegah penyalinan data penjualan, katalog modal, atau audit keluar dari toko. | 

### Prinsip Desain UX

* **Zero Clutter & Fokus Fitur:** Sidebar tetap ramping dan otomatis menyesuaikan peran yang login. Setiap halaman hanya menampilkan 1 fokus utama (gunakan maksimal 2 tab sederhana bila ada sub-fitur terkait seperti Kartu Stok di dalam Produk, atau Pengeluaran di dalam Keuangan).

* **Alur Kasir 3 Langkah:** Pilih/cari/scan item → Cek keranjang & tekan Bayar → Masukkan uang diterima & cetak struk.

* **Pergantian Shift Cepat:** Tersedia tombol **Ganti Akun / Logout** di bagian bawah sidebar agar perpindahan antara Pemilik dan Kasir (atau antar shift kasir) berlangsung cepat dan setiap transaksi tercatat atas nama petugas yang benar.

* **Ramah Keyboard, Mouse & Scanner Opsional:** Mendukung pintasan keyboard utama (`F1` fokus pencarian, `F2` buka modal bayar, `Enter` konfirmasi, `Esc` tutup modal) serta mode scanner barcode opsional yang tidak mengganggu input manual saat dinonaktifkan.

* **Umpan Balik Jelas:** Gunakan toast notifikasi singkat (non-blocking) untuk konfirmasi transaksi berhasil, barcode terbaca/tidak ditemukan, stok menipis, atau backup selesai. Jangan gunakan `alert()`/`confirm()` bawaan browser.

## 3. Rekomendasi Tech Stack

Stack berikut dipilih karena menghasilkan installer Windows mandiri yang sangat ringan (\~10–20 MB), startup cepat di laptop/PC spesifikasi standar, 100% offline, dan sangat mudah dikembangkan secara presisi oleh agent LLM:

| Lapisan | Teknologi | Alasan Pemilihan | 
| ----- | ----- | ----- | 
| **Desktop Runtime** | **Tauri v2** (Rust + Windows WebView2) | Ringan, hemat RAM dibanding Electron, menghasilkan installer `.exe` (NSIS) / `.msi` mandiri yang mudah diinstal di laptop Windows lain. | 
| **Frontend UI** | **React 18 + TypeScript + Vite** | Ekosistem matang, type-safe, mudah dirakit dengan komponen modular dan konsisten. | 
| **Styling** | **Tailwind CSS v3/v4** | Mendukung design token Ranum Pos secara presisi dengan tampilan clean & minimalist. | 
| **State Management** | **Zustand** | Ringan, minimal boilerplate, cocok untuk state sesi login (`useAuthStore`), keranjang kasir, dan pengaturan aktif. | 
| **Database Lokal** | **SQLite** (`tauri-plugin-sql` / `rusqlite`) | File database tunggal (`.db`) di `%APPDATA%`, mendukung WAL mode, mudah di-backup/restore antar laptop. | 
| **Keamanan Akun Lokal** | Rust `argon2` (atau `pbkdf2` + salt acak) | Hashing password/PIN lokal yang aman tanpa layanan autentikasi eksternal. | 
| **Ikon & Font Lokal** | **Lucide React** + **Plus Jakarta Sans** (`.woff2` lokal) | Ikon vektor bersih dan font modern yang dibundel di folder aplikasi agar 100% offline. | 
| **Scanner Barcode** | Global Keyboard Wedge Listener (`HID` USB/Bluetooth) | Kompatibel dengan hampir semua scanner barcode pasaran tanpa perlu instal driver khusus, bisa di-toggle on/off. | 
| **Cetak Struk** | ESC/POS Raw Print (via Rust) + Fallback HTML `@media print` | Mendukung printer thermal 58mm & 80mm maupun printer standar Windows. | 
| **Testing** | **Vitest** (unit test hitung margin, laba bersih, stok, RBAC & barcode) | Memastikan seluruh kalkulasi keuangan, margin, kembalian, dan pembatasan akses 100% akurat. | 

*Catatan Alternatif:* Jika lingkungan pengembangan tidak mengizinkan instalasi Rust/Cargo, frontend React + TypeScript + Tailwind + SQLite schema di dokumen ini dapat langsung dipindahkan ke **Electron + `better-sqlite3` + `electron-builder` (NSIS `.exe`)** tanpa mengubah desain UI maupun logika bisnis.

## 4. Sistem Desain UI (Identitas Visual Ranum Pos)

Palet warna dan karakter visual Ranum Pos mengusung nuansa hangat dan profesional: latar belakang krem lembut yang ramah di mata, oranye cerah sebagai titik fokus aksi utama, serta biru navy untuk struktur navigasi dan tipografi penting.

### 4.1 Palet Warna (Design Tokens)

| Token CSS | Kode Hex | Karakter Visual | Penggunaan di UI | 
| ----- | ----- | ----- | ----- | 
| `--bg-canvas` | `#FEF6EB` | Krem hangat utama | Latar belakang utama aplikasi & layar login (warm cream, tidak menyilaukan) | 
| `--surface-card` | `#FFFFFF` | Kontras bersih untuk konten | Kartu produk, panel keranjang, kartu login, modal pembayaran, tabel | 
| `--surface-subtle` | `#F8F0E5` | Krem lembut sekunder | Latar input pencarian, header tabel, chip kategori non-aktif | 
| `--border-soft` | `#E8D8C4` | Garis hangat ilustrasi | Garis pemisah kartu, border input, divider halus | 
| `--brand-orange` | `#F87020` | Oranye cerah utama | Tombol CTA utama ("Bayar", "Masuk", "Simpan"), badge jumlah keranjang, tab aktif | 
| `--brand-orange-hover` | `#DC5C12` | Varian gelap oranye | State hover tombol utama | 
| `--brand-navy` | `#294889` | Biru navy struktural | Sidebar/navbar utama, teks judul utama, angka total harga | 
| `--brand-navy-dark` | `#1C3466` | Varian gelap navy | State hover tombol sekunder navy, header cetak | 
| `--accent-teal` | `#2F6D72` | Warna aksen printer | Status Lunas, Stok Masuk, Laba Positif, status Scanner Aktif | 
| `--accent-mustard` | `#F0B454` | Aksen folder & printer | Peringatan stok menipis, badge Pembayaran Online, badge role Pemilik | 
| `--accent-periwinkle` | `#789CCC` | Aksen buku tulis | Badge kategori ATK, badge role Kasir | 
| `--text-primary` | `#1E293B` | Netral kontras tinggi | Teks utama body & label (WCAG AA+ di atas putih & krem) | 
| `--text-muted` | `#64748B` | Netral sekunder | Subjudul, kode SKU, keterangan waktu | 
| `--danger` | `#DC2626` | Semantik standar | Tombol hapus, batal transaksi (Void), Stok Keluar/Rusak, Pengeluaran, error | 

### 4.2 Tipografi & Komponen

* **Font Utama:** `Plus Jakarta Sans` (bundled lokal) untuk teks UI, dengan fallback `Segoe UI, sans-serif`.

* **Angka & Harga:** Wajib menggunakan `font-variant-numeric: tabular-nums` agar nominal Rupiah pada keranjang, tabel stok, dan laporan keuangan selalu rata kanan dengan rapi.

* **Radius Sudut:** `12px` (`rounded-xl`) untuk kartu dan modal; `8px` (`rounded-lg`) untuk tombol dan input; `9999px` (`rounded-full`) untuk pil filter kategori.

* **Bayangan (Shadow):** Sangat halus (`0 1px 3px rgba(41, 72, 137, 0.08)`), menjaga kesan flat, bersih, dan modern.

### 4.3 Struktur Tata Letak (Layout)

* **Layar Login Minimalis:** Kartu putih terpusat di atas latar `--bg-canvas` (`#FEF6EB`) menampilkan judul aplikasi **Ranum Pos** dan nama toko aktif (dari `store_settings`), pilihan cepat daftar akun aktif (klik kartu nama akun atau ketik username), input **PIN / Password**, dan tombol **Masuk** berwarna `--brand-orange`.

* **Navigasi Kiri Minimalis (Fixed Rail 72px–210px, background `--brand-navy`):**

  * **Untuk Pemilik Toko (`OWNER` — tetap 6 menu ringkas):**

    1. **Kasir** (halaman default setelah login)

    2. **Produk & Stok** *(2 tab: `Katalog & Margin` | `Keluar-Masuk Stok`)*

    3. **Riwayat** *(semua transaksi, cetak ulang & Void)*

    4. **Keuangan** *(2 tab: `Laporan Keuangan` | `Pengeluaran Toko`)*

    5. **Log Aktivitas** *(audit internal append-only)*

    6. **Pengaturan** *(Profil Toko, Scanner, Margin Default, Manajemen Akun, Backup/Restore)*

  * **Untuk Karyawan Kasir (`CASHIER` — hanya 2 menu fokus):**

    1. **Kasir** (halaman default setelah login)

    2. **Riwayat** *(hanya transaksi miliknya hari ini & cetak ulang struk)*

  * **Footer Sidebar:** Menampilkan nama pengguna aktif + badge peran (`Pemilik` / `Kasir`) + tombol **Keluar / Ganti Akun**.

* **Layar Kasir (Split 2 Kolom di resolusi ≥ 1024px):**

  * **Kolom Kiri (\~65%):** Baris atas berisi kotak pencarian cepat + **pil toggle ringkas status Scanner** (`Mode Manual` / `Scanner Aktif`) + tombol `+ Item Cepat`. Di bawahnya terdapat pil kategori (`Semua`, `ATK`, `Print`, `Fotokopi`, `Pembayaran Online`, `Lainnya`) dan grid kartu produk/jasa yang bersih (ikon kategori/nama, harga jelas, sisa stok khusus ATK).

  * **Kolom Kanan (\~35%, Sticky):** Panel Keranjang Belanja berisi daftar item aktif (tombol `-` / `+`, input jumlah langsung untuk lembar print/fotokopi, hapus item), subtotal, diskon opsional (hanya tampil bagi kasir jika diizinkan Pemilik), total besar berwarna `--brand-navy`, dan tombol besar berwarna `--brand-orange` bertuliskan **Bayar (F2)**.

## 5. Aturan Bisnis Spesifik Domain (ATK & Layanan)

Aplikasi ini harus membedakan karakteristik 4 jenis kategori utama agar pencatatan stok, margin, dan laporan keuangan akurat:

| Kategori | Tipe Item (`item_type`) | Lacak Stok? | Perilaku di Layar Kasir | Perhitungan Laba | 
| ----- | ----- | ----- | ----- | ----- | 
| **ATK** | `PRODUCT` | Ya (`track_stock = 1`) | Klik atau scan barcode (jika mode scanner aktif) menambahkan +1 ke keranjang; harga jual terkunci bagi `CASHIER`; stok otomatis berkurang saat checkout; tampilkan peringatan jika stok `<= min_stock`. | `Harga Jual - Harga Modal` | 
| **Print & Fotokopi** | `SERVICE` | Tidak (`track_stock = 0`) | Mendukung input jumlah lembar langsung (misal 25 lembar) dan opsi ubah harga satuan per item jika ada penyesuaian (misal cetak penuh warna / jilid — tercatat di log bila diubah). | `Harga Jual - Estimasi Modal (opsional)` | 
| **Pembayaran Online** | `PPOB` | Tidak (`track_stock = 0`) | Saat dipilih, muncul modal mini untuk mengisi: **Nominal Tagihan/Transfer** (`base_amount`), **Biaya Admin/Jasa** (`admin_fee`), dan **Catatan/No. Tujuan** (opsional). Total bayar pelanggan = `base_amount + admin_fee`. | Laba = `admin_fee` (perputaran `base_amount` dipisahkan dari omzet produk/jasa agar laporan keuangan tidak bias). | 
| **Lainnya / Item Cepat** | `CUSTOM` | Tidak (`track_stock = 0`) | Kasir dapat mengetik nama layanan/barang dadakan, jumlah, dan harga langsung di kasir tanpa perlu mendaftarkan ke katalog permanen (tercatat di rincian struk & log). | `Harga Jual - Modal (default 0)` | 

## 6. Kebutuhan Fungsional (Functional Requirements)

### FR-01: Autentikasi, Manajemen Akun Dinamis & Penegakan RBAC 3 Lapis

* **Setup Awal Pemilik (First-Run Onboarding):** Saat aplikasi pertama kali dijalankan pada database kosong, tampilkan layar pembuatan akun **Pemilik Toko (`OWNER`)** pertama (Nama Lengkap, Username, PIN/Password minimal 4 karakter).

* **Layar Login:** Pengguna memilih akun aktif dari daftar (atau mengetik username) lalu memasukkan PIN/Password. Setelah berhasil, sesi aktif disimpan di `useAuthStore` dan tercatat di `activity_logs` (`LOGIN`). Jika gagal, catat `LOGIN_FAILED`.

* **Manajemen Akun Kasir (Khusus `OWNER` di menu Pengaturan):**

  * Pemilik dapat menambah akun `CASHIER` baru kapan saja (Nama Lengkap, Username unik, PIN/Password awal), mereset PIN/Password kasir, atau menonaktifkan akun kasir (`is_active = 0`) saat karyawan sudah tidak bekerja.

  * Akun yang dinonaktifkan tidak muncul di layar login, tetapi seluruh riwayat transaksi dan log auditnya tetap tersimpan utuh.

* **Penegakan Pembatasan Hak Akses (RBAC 3 Lapis):**

  1. **Lapis UI:** Menu, tab, dan tombol milik `OWNER` tidak di-render saat login sebagai `CASHIER`.

  2. **Lapis Route Guard:** Akses paksa ke halaman khusus `OWNER` oleh `CASHIER` otomatis dialihkan ke layar **Kasir** dan dicatat sebagai `UNAUTHORIZED_ACCESS` di `activity_logs`.

  3. **Lapis Service/DB (`rbac.ts`):** Setiap fungsi mutasi/query khusus Pemilik wajib memeriksa `requireOwner(currentUser)` sebelum menjalankan query SQLite; query daftar produk untuk `CASHIER` hanya mengembalikan kolom publik tanpa `cost_price` maupun `margin_value`.

### FR-02: Modul Kasir, Checkout & Mode Scanner Barcode Opsional

* Pencarian manual real-time berdasarkan nama item atau kode SKU.

* Filter cepat berdasarkan kategori: `Semua`, `ATK`, `Print`, `Fotokopi`, `Pembayaran Online`, `Lainnya`.

* **Opsi Scanner Barcode (Opsional — Toggle On/Off):**

  * Pengguna dapat mengaktifkan atau menonaktifkan fitur scanner barcode di **Pengaturan** maupun lewat tombol pil cepat di layar Kasir (`Scanner Aktif` / `Mode Manual`).

  * **Default:** **Nonaktif (`Mode Manual`)**, sehingga aplikasi nyaman dipakai tanpa alat scanner.

  * **Saat Scanner Aktif:**

    * Mendukung semua scanner barcode **USB / Bluetooth mode HID (Keyboard Wedge)** tanpa driver tambahan.

    * Listener global (`useBarcodeScanner`) menangkap rangkaian karakter cepat (interval antar karakter `< 50ms` yang diakhiri `Enter`) dan otomatis mencari kecocokan tepat (`exact match`) pada kolom `products.sku`.

    * Jika ditemukan, produk langsung masuk ke keranjang (`+1`) dengan umpan balik suara *beep* lembut opsional (Web Audio API lokal) dan highlight singkat pada baris item di keranjang.

    * Jika tidak ditemukan, muncul toast non-blocking `"Barcode [kode] belum terdaftar"`.

    * Listener otomatis dijeda saat modal pembayaran, modal PPOB, atau modal input teks sedang terbuka agar tidak bertabrakan dengan ketikan manual.

  * **Saat Scanner Nonaktif (Mode Manual):** Listener scanner dimatikan total; kasir memilih produk lewat klik kartu atau ketik pencarian biasa.

* Tambah, ubah kuantitas (termasuk ketik angka langsung untuk jumlah lembar print/fotokopi), ubah catatan per item, dan hapus item di keranjang.

* **Diskon Transaksi (`Rp`):** Selalu aktif untuk `OWNER`; untuk `CASHIER` mengikuti pengaturan `allow_cashier_discount` (default `Off` / terkunci).

* Modal Pembayaran (`F2`):

  * Pilihan metode bayar: **Tunai**, **QRIS (Catat Manual)**, **Transfer Bank (Catat Manual)**.

  * Untuk Tunai: tombol pecahan cepat (**Uang Pas**, `Rp5.000`, `Rp10.000`, `Rp20.000`, `Rp50.000`, `Rp100.000`) + kalkulasi kembalian otomatis secara real-time.

  * Tombol **Selesaikan & Cetak Struk** dan **Selesaikan Tanpa Cetak**.

* **Kriteria Penerimaan:**

  * Transaksi tidak dapat diselesaikan jika keranjang kosong atau uang tunai kurang dari total bayar.

  * Setiap transaksi otomatis mencatat `user_id` dan `cashier_name` dari akun yang sedang login, mengurangi stok ATK sekaligus mencatat `stock_logs` (`OUT`/`SALE`), serta menulis entri `TX_CREATE` ke `activity_logs` dalam satu transaksi SQLite yang atomik.

### FR-03: Cetak Struk & Preview Struk

* Format struk mendukung lebar kertas **58mm** (default) dan **80mm** (dapat diubah di Pengaturan).

* Header struk otomatis mengambil data dinamis dari Profil Toko (`store_settings`):

  * Baris 1 (tebal): `store_name` (Nama Toko)

  * Baris 2: `store_address` (Alamat Toko, opsional)

  * Baris 3: `store_phone` (No. HP / WA Toko, opsional)

* Isi struk: Nomor struk (`INV-YYYYMMDD-XXXX`), tanggal & jam lokal, **nama kasir (`Kasir: [Nama]`)**, daftar item (`nama`, `qty x harga`, `subtotal`, catatan PPOB bila ada), total, metode bayar, tunai/dibayar, kembalian, dan pesan penutup (`Terima kasih telah berbelanja!`).

* **Kriteria Penerimaan:**

  * Pengguna dapat melihat preview struk di layar dan mencetak ulang struk dari halaman Riwayat (setiap cetak ulang otomatis tercatat sebagai `RECEIPT_REPRINT` di Log Aktivitas).

### FR-04: Manajemen Produk, Layanan & Pengaturan Margin (Khusus `OWNER`)

* Berada di halaman **Produk & Stok → Tab `Katalog & Margin`**.

* CRUD lengkap untuk produk/jasa: Nama, **Kode / Barcode (SKU — opsional)**, Kategori, Tipe (`PRODUCT`, `SERVICE`, `PPOB`, `CUSTOM`), Harga Modal (`cost_price`), **Mode Penetapan Margin**, Harga Jual (`sell_price`), Satuan (`pcs`, `lembar`, `paket`, `transaksi`), Stok Awal, dan Batas Stok Menipis (`min_stock`).

* **Pengaturan Margin yang Fleksibel & Sederhana:**

  * Di **Pengaturan**, Pemilik dapat menentukan **Margin Default per Kategori** (misal ATK default `25%`, Pembayaran Online default biaya admin `Rp2.500`) dan opsi **Pembulatan Harga Jual** (`Tanpa Pembulatan`, `Kelipatan Rp100`, atau `Kelipatan Rp500` — default `Kelipatan Rp100`).

  * Saat menambah/mengedit produk, Pemilik dapat memilih 3 mode penentuan harga:

    1. **Margin Persen (`%`):** Isi `Harga Modal` + `% Margin` → `Harga Jual` terhitung otomatis (`ceil_round(cost * (1 + margin/100))`).

    2. **Margin Nominal (`Rp`):** Isi `Harga Modal` + `Untung Rp` → `Harga Jual = cost + margin`.

    3. **Harga Manual:** Isi `Harga Modal` & `Harga Jual` bebas → UI otomatis menampilkan info margin (`Untung Rp X / Y%`) dan peringatan lembut bila Harga Jual < Harga Modal.

* Kolom **Kode / Barcode (SKU)** dapat diisi secara manual atau diisi otomatis dengan men-scan barcode produk saat kursor aktif di kolom tersebut.

* Status aktif/non-aktif (`is_active`) untuk menonaktifkan item tanpa merusak riwayat transaksi lama.

* **Kriteria Penerimaan:**

  * Perubahan harga/margin pada katalog tidak mengubah harga pada transaksi lama (snapshot disimpan di `transaction_items`), dan perubahan harga dicatat di `activity_logs`.

### FR-05: Manajemen Keluar-Masuk Stok Barang / Kartu Stok (Khusus `OWNER`)

* Berada di halaman **Produk & Stok → Tab `Keluar-Masuk Stok`** (tetap ringkas tanpa menambah menu baru di sidebar).

* Menampilkan ringkasan status stok (Total SKU ATK aktif, Jumlah Barang Stok Menipis, Nilai Aset Stok berdasarkan Harga Modal) + tabel **Kartu Stok** kronologis dengan filter berdasarkan **Produk**, **Arah Mutasi (`Semua`, `Masuk`, `Keluar`, `Opname`)**, dan **Rentang Tanggal**.

* Mendukung seluruh jenis pergerakan stok yang proper untuk toko ATK & layanan cetak:

  * **Stok Masuk (`IN`):**

    * `RESTOCK`: Pembelian/kulakan barang baru (input jumlah masuk, catatan supplier/nota opsional, dan opsi pembaruan Harga Modal terbaru + opsi langsung catat sebagai Pengeluaran Belanja Stok di Laporan Keuangan).

    * `VOID_RETURN`: Otomatis bertambah saat transaksi dibatalkan (Void).

  * **Stok Keluar (`OUT`):**

    * `SALE`: Otomatis berkurang saat checkout di kasir.

    * `INTERNAL_USE`: Barang ATK diambil untuk dipakai operasional toko (misalnya 1 rim kertas HVS atau tinta untuk mesin print/fotokopi).

    * `DAMAGED_LOST`: Barang rusak, cacat, atau hilang.

  * **Penyesuaian / Opname (`ADJUST`):** Koreksi langsung ke jumlah stok fisik aktual di rak dengan catatan alasan wajib.

* Setiap pergerakan stok mencatat `stock_before`, `change_qty`, `stock_after`, `user_name`, alasan, dan timestamp di `stock_logs` sekaligus tercatat di `activity_logs`.

* Tombol **Ekspor Kartu Stok (CSV)** untuk arsip atau audit stok bulanan.

### FR-06: Riwayat Transaksi & Pembatalan (Void)

* **Untuk `OWNER`:** Melihat seluruh riwayat transaksi semua kasir dan semua rentang tanggal, dengan filter tanggal, metode bayar, nama kasir, dan pencarian nomor struk, plus tombol **Cetak Ulang Struk** dan **Batalkan Transaksi (Void)**.

* **Untuk `CASHIER`:** Hanya menampilkan transaksi **miliknya sendiri pada hari ini** (`user_id = currentUser.id AND date(created_at) = date('now', 'localtime')`), hanya bisa melihat detail item & **Cetak Ulang Struk** (tanpa ringkasan total omzet toko dan tanpa tombol Void).

* Fitur **Batalkan Transaksi (Void)** (**khusus `OWNER`**) dengan konfirmasi modal + alasan pembatalan wajib diisi: status berubah menjadi `VOID`, stok ATK dikembalikan otomatis (`VOID_RETURN`), tidak dihitung dalam laporan keuangan, dan tercatat di `activity_logs` (`TX_VOID`).

### FR-07: Laporan Keuangan Toko & Catatan Pengeluaran (Khusus `OWNER`)

* Berada di halaman **Keuangan** dengan 2 tab bersih: **`Laporan Keuangan`** dan **`Pengeluaran Toko`**.

* **Tab 1: Laporan Keuangan**

  * Filter periode: **Hari Ini**, **Minggu Ini**, **Bulan Ini**, dan **Rentang Tanggal Custom**, plus filter opsional **Per Kasir** untuk pengecekan setoran shift.

  * **4 Kartu Ringkasan Keuangan (KPI):**

    1. **Pendapatan Penjualan Bersih** = Omzet ATK/Print/Fotokopi/Lainnya (setelah diskon) + Biaya Admin Pembayaran Online *(perputaran pokok tagihan PPOB ditampilkan sebagai sub-info terpisah agar tidak mencampur uang titipan dengan omzet toko)*.

    2. **Total Pengeluaran Operasional** = Total biaya operasional toko pada periode terpilih.

    3. **Laba Bersih Riil** = `(Laba Kotor Penjualan ATK/Jasa + Biaya Admin PPOB) - Pengeluaran Operasional`.

    4. **Arus Kas (Uang Masuk vs Keluar)** = Rincian kas masuk per metode (`Tunai`, `QRIS`, `Transfer`) dikurangi pengeluaran per metode, plus saldo arus kas bersih.

  * **Tabel Ringkasan Laba Rugi Sederhana:** Menampilkan baris terstruktur: `Pendapatan Penjualan ATK & Jasa` → `Pendapatan Jasa/Admin PPOB` → `Harga Pokok Penjualan (Modal Terjual)` → `Laba Kotor` → `Biaya Operasional Toko` → **`Laba Bersih`**.

  * Tabel ringkasan per kategori, tabel **Setoran per Kasir**, dan daftar 10 produk/jasa terlaris.

  * Tombol **Ekspor Laporan Keuangan (CSV)** untuk dibuka di Excel.

* **Tab 2: Pengeluaran Toko**

  * Pencatatan pengeluaran operasional yang cepat dan sederhana: `Tanggal`, `Kategori Pengeluaran` (`Operasional Print/FC`, `Belanja/Kulakan Stok`, `Listrik & Internet`, `Gaji Karyawan`, `Sewa & Perawatan`, `Lainnya`), `Metode Bayar` (`Tunai` / `Transfer`), `Nominal (Rp)`, dan `Keterangan`.

  * Daftar riwayat pengeluaran dengan filter periode & kategori, serta aksi hapus pengeluaran (tercatat di `activity_logs`).

### FR-08: Log Aktivitas & Audit Internal (Khusus `OWNER`)

* Mencatat secara otomatis setiap peristiwa penting berikut:

  * **Autentikasi & Keamanan:** `LOGIN`, `LOGOUT`, `LOGIN_FAILED`, `UNAUTHORIZED_ACCESS`

  * **Transaksi:** `TX_CREATE` (invoice, total, diskon, metode bayar), `TX_VOID` (invoice, alasan), `RECEIPT_REPRINT` (invoice)

  * **Produk & Margin:** `PRODUCT_CREATE`, `PRODUCT_UPDATE` (mencatat harga modal/jual/margin sebelum → sesudah), `PRODUCT_DEACTIVATE`

  * **Keluar-Masuk Stok:** `STOCK_RESTOCK`, `STOCK_INTERNAL_USE`, `STOCK_DAMAGED_LOST`, `STOCK_ADJUSTMENT`

  * **Keuangan:** `EXPENSE_CREATE`, `EXPENSE_DELETE`

  * **Pengguna & Sistem:** `USER_CREATE`, `USER_UPDATE`, `USER_DEACTIVATE`, `SETTINGS_UPDATE`, `DB_BACKUP`, `DB_RESTORE`

* Halaman **Log Aktivitas** menyediakan filter berdasarkan **Rentang Tanggal**, **Pengguna (Pemilik / Kasir)**, dan **Jenis Aktivitas**, serta tombol **Ekspor Log Audit ke CSV**.

* **Kriteria Penerimaan:**

  * Log bersifat **append-only** (tidak ada tombol hapus atau edit log di UI maupun query `DELETE`/`UPDATE` pada tabel `activity_logs`).

### FR-09: Pengaturan Toko, Margin Default, Scanner & Backup/Restore (Khusus `OWNER`)

* Edit profil toko (Nama Toko, Alamat, Nomor WA, Footer Struk, Ukuran Kertas Struk `58mm`/`80mm`, pilihan Printer default).

* **Kontrol Kebijakan Kasir:** Toggle **Izinkan Kasir Memberi Diskon** (`allow_cashier_discount`, default `Off`).

* **Pengaturan Margin Default & Pembulatan:** Atur margin bawaan per kategori (`%` atau `Rp`) serta pembulatan harga jual otomatis (`0`, `100`, atau `500`).

* **Pengaturan Scanner Barcode:**

  * Toggle **Aktifkan Scanner Barcode** (`On` / `Off`, default `Off`).

  * Toggle **Bunyi Beep Saat Scan Berhasil** (`On` / `Off`, default `On`).

* **Manajemen Akun Pengguna:** Tambah/edit/nonaktifkan akun `CASHIER` dan ubah password/PIN `OWNER`.

* **Backup Database:** 1 tombol untuk menyalin file `.db` SQLite ke folder pilihan pengguna (misalnya flashdisk atau folder Documents) dengan nama otomatis `backup_ranum_pos_YYYYMMDD_HHmm.db`.

* **Restore Database:** 1 tombol untuk memilih file `.db` backup, memvalidasi skema sebelum menimpa database aktif, lalu memuat ulang aplikasi.

### FR-10: Distribusi & Instalasi di Laptop/PC Windows Lainnya

* Aplikasi harus dibuild menjadi **Standalone Offline Installer Windows** (`.exe` NSIS dan/atau `.msi`) yang dapat disalin ke flashdisk dan diinstal langsung di laptop/PC Windows 10/11 lainnya tanpa koneksi internet dan tanpa perlu menginstal runtime developer (Node.js/Rust/Python).

* Bundler Tauri (`tauri.conf.json`) dikonfigurasi menggunakan **`webviewInstallMode: { "type": "offlineInstaller" }`** (atau `embedBootstrapper` dengan fallback paket offline WebView2) agar laptop Windows 10 tanpa WebView2 tetap dapat menginstal aplikasi secara offline.

* Aplikasi **tidak boleh** mengunci perangkat (tanpa hardware ID / aktivasi online) sehingga bebas dipasang di laptop kasir utama, laptop cadangan, atau laptop pemilik.

* Memindahkan seluruh data toko (termasuk katalog, stok, pengeluaran, akun, riwayat transaksi, dan log audit) ke laptop baru cukup dilakukan dengan 2 langkah: **Backup Database** di laptop lama → **Restore Database** setelah instalasi di laptop baru.

## 7. Skema Database Lokal (SQLite DDL)

Agent LLM harus menggunakan skema berikut sebagai sumber kebenaran utama (aktifkan `PRAGMA foreign_keys = ON;` dan `PRAGMA journal_mode = WAL;` saat inisialisasi koneksi):

```
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    full_name TEXT NOT NULL,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('OWNER', 'CASHIER')),
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    slug TEXT NOT NULL UNIQUE,
    default_item_type TEXT NOT NULL CHECK (default_item_type IN ('PRODUCT', 'SERVICE', 'PPOB', 'CUSTOM')),
    default_margin_type TEXT NOT NULL DEFAULT 'PERCENT' CHECK (default_margin_type IN ('MANUAL', 'PERCENT', 'FIXED')),
    default_margin_value INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sku TEXT UNIQUE,
    name TEXT NOT NULL,
    category_id INTEGER NOT NULL,
    item_type TEXT NOT NULL CHECK (item_type IN ('PRODUCT', 'SERVICE', 'PPOB', 'CUSTOM')),
    unit TEXT NOT NULL DEFAULT 'pcs',
    cost_price INTEGER NOT NULL DEFAULT 0,
    margin_type TEXT NOT NULL DEFAULT 'MANUAL' CHECK (margin_type IN ('MANUAL', 'PERCENT', 'FIXED')),
    margin_value INTEGER NOT NULL DEFAULT 0,
    sell_price INTEGER NOT NULL DEFAULT 0,
    track_stock INTEGER NOT NULL DEFAULT 0,
    stock INTEGER NOT NULL DEFAULT 0,
    min_stock INTEGER NOT NULL DEFAULT 5,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (category_id) REFERENCES categories(id)
);

CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_number TEXT NOT NULL UNIQUE,
    user_id INTEGER,
    cashier_name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'COMPLETED' CHECK (status IN ('COMPLETED', 'VOID')),
    payment_method TEXT NOT NULL CHECK (payment_method IN ('CASH', 'QRIS', 'TRANSFER')),
    subtotal INTEGER NOT NULL,
    discount_amount INTEGER NOT NULL DEFAULT 0,
    total_amount INTEGER NOT NULL,
    paid_amount INTEGER NOT NULL,
    change_amount INTEGER NOT NULL DEFAULT 0,
    total_cost INTEGER NOT NULL DEFAULT 0,
    total_profit INTEGER NOT NULL DEFAULT 0,
    notes TEXT,
    void_reason TEXT,
    voided_by_user_id INTEGER,
    voided_by_name TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    voided_at TEXT,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
    FOREIGN KEY (voided_by_user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS transaction_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    transaction_id INTEGER NOT NULL,
    product_id INTEGER,
    item_name TEXT NOT NULL,
    category_name TEXT NOT NULL,
    item_type TEXT NOT NULL CHECK (item_type IN ('PRODUCT', 'SERVICE', 'PPOB', 'CUSTOM')),
    qty INTEGER NOT NULL,
    unit_cost INTEGER NOT NULL DEFAULT 0,
    unit_price INTEGER NOT NULL,
    admin_fee INTEGER NOT NULL DEFAULT 0,
    line_total INTEGER NOT NULL,
    line_profit INTEGER NOT NULL,
    item_note TEXT,
    FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE CASCADE,
    FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS stock_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL,
    user_id INTEGER,
    user_name TEXT NOT NULL,
    direction TEXT NOT NULL CHECK (direction IN ('IN', 'OUT', 'ADJUST')),
    stock_before INTEGER NOT NULL,
    change_qty INTEGER NOT NULL,
    stock_after INTEGER NOT NULL,
    unit_cost_snapshot INTEGER NOT NULL DEFAULT 0,
    reason TEXT NOT NULL CHECK (reason IN ('SALE', 'VOID_RETURN', 'RESTOCK', 'INTERNAL_USE', 'DAMAGED_LOST', 'ADJUSTMENT')),
    reference_id INTEGER,
    note TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS expenses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    expense_date TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('OPERATIONAL_PRINT', 'STOCK_PURCHASE', 'UTILITIES', 'SALARY', 'RENT_MAINTENANCE', 'OTHER')),
    payment_method TEXT NOT NULL DEFAULT 'CASH' CHECK (payment_method IN ('CASH', 'TRANSFER')),
    amount INTEGER NOT NULL CHECK (amount > 0),
    description TEXT NOT NULL,
    user_id INTEGER,
    user_name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS activity_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    user_name TEXT NOT NULL,
    user_role TEXT NOT NULL CHECK (user_role IN ('OWNER', 'CASHIER', 'SYSTEM')),
    action_type TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT,
    summary TEXT NOT NULL,
    metadata_json TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS store_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    store_name TEXT NOT NULL DEFAULT 'Nama Toko Anda',
    store_address TEXT NOT NULL DEFAULT '',
    store_phone TEXT NOT NULL DEFAULT '',
    receipt_footer TEXT NOT NULL DEFAULT 'Terima kasih telah berbelanja!',
    paper_width TEXT NOT NULL DEFAULT '58mm' CHECK (paper_width IN ('58mm', '80mm')),
    printer_name TEXT DEFAULT '',
    price_rounding_step INTEGER NOT NULL DEFAULT 100 CHECK (price_rounding_step IN (0, 100, 500)),
    allow_cashier_discount INTEGER NOT NULL DEFAULT 0,
    barcode_scanner_enabled INTEGER NOT NULL DEFAULT 0,
    barcode_beep_enabled INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
CREATE INDEX IF NOT EXISTS idx_products_active ON products(is_active);
CREATE INDEX IF NOT EXISTS idx_products_sku ON products(sku);
CREATE INDEX IF NOT EXISTS idx_transactions_created_at ON transactions(created_at);
CREATE INDEX IF NOT EXISTS idx_transactions_status ON transactions(status);
CREATE INDEX IF NOT EXISTS idx_transactions_user_id ON transactions(user_id);
CREATE INDEX IF NOT EXISTS idx_tx_items_tx_id ON transaction_items(transaction_id);
CREATE INDEX IF NOT EXISTS idx_stock_logs_product_id ON stock_logs(product_id);
CREATE INDEX IF NOT EXISTS idx_stock_logs_created_at ON stock_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date);
CREATE INDEX IF NOT EXISTS idx_activity_logs_created_at ON activity_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_activity_logs_user_id ON activity_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_activity_logs_action ON activity_logs(action_type);


```

### Data Awal (Seed Data Default)

Saat aplikasi pertama kali dijalankan pada database kosong, jalankan seed otomatis:

* **Kategori & Margin Default:**

  * `ATK` (`PRODUCT`, default margin `PERCENT` `25`)

  * `Print` (`SERVICE`, default margin `MANUAL` `0`)

  * `Fotokopi` (`SERVICE`, default margin `MANUAL` `0`)

  * `Pembayaran Online` (`PPOB`, default biaya admin `FIXED` `2500`)

  * `Lainnya` (`CUSTOM`, default margin `MANUAL` `0`)

* **Contoh Produk/Layanan Siap Pakai** (agar toko bisa langsung mencoba atau mengedit):

  * Print Hitam Putih A4 (`lembar`, Rp500), Print Warna A4 (`lembar`, Rp1.500), Fotokopi A4/F4 (`lembar`, Rp300), Jilid Lakban (`paket`, Rp5.000), Laminating A4 (`lembar`, Rp5.000).

  * Pulpen Standard AE7 (`pcs`, modal Rp2.000, jual Rp3.000), Buku Tulis 38 Lembar (`pcs`, modal Rp3.200, jual Rp4.500), Kertas HVS A4 Eceran (`lembar`, modal Rp120, jual Rp200), Map Kertas (`pcs`, modal Rp900, jual Rp1.500).

  * Pembayaran Online / PPOB Umum (`transaksi`, nominal fleksibel + biaya admin default Rp2.500).

* **Akun Awal:** Saat tabel `users` kosong, arahkan ke layar **Buat Akun Pemilik Toko** pertama kali (tidak ada password hardcoded yang lemah).

## 8. Struktur Direktori Proyek yang Disarankan

```
ranum-pos/
├── src-tauri/
│   ├── src/
│   │   ├── main.rs
│   │   ├── lib.rs
│   │   ├── db/
│   │   │   ├── migrations.sql
│   │   │   └── seed.sql
│   │   └── commands/
│   │       ├── auth.rs           # Hashing & verifikasi password/PIN lokal (Argon2)
│   │       ├── printer.rs        # Cetak thermal ESC/POS Windows
│   │       └── backup.rs         # Backup & restore file .db lokal antar laptop
│   ├── Cargo.toml
│   └── tauri.conf.json           # Konfigurasi NSIS/MSI offline installer
├── public/
│   └── fonts/                    # PlusJakartaSans-*.woff2 (lokal offline)
├── src/
│   ├── styles/
│   │   └── theme.css             # Design tokens warna Ranum Pos
│   ├── types/
│   │   └── pos.ts                # Tipe TypeScript: User, Product, StockLog, Expense, AuditLog
│   ├── hooks/
│   │   └── useBarcodeScanner.ts  # Listener scanner barcode HID (aktif sesuai toggle)
│   ├── lib/
│   │   ├── db.ts                 # Wrapper query SQLite & atomic checkout/stock/expense
│   │   ├── audit.ts              # Helper pencatatan activity_logs (append-only)
│   │   ├── rbac.ts               # Guard 3 lapis: canAccess(), requireOwner(), filterPublicProduct()
│   │   ├── format.ts             # Formatter Rupiah (Rp12.500) & tanggal lokal
│   │   ├── sound.ts              # Beep lokal ringan via Web Audio API (tanpa file mp3)
│   │   └── calculations.ts       # Fungsi murni: margin, pembulatan, subtotal, laba bersih, arus kas
│   ├── store/
│   │   ├── useAuthStore.ts       # State akun aktif, role, login/logout
│   │   ├── useCartStore.ts       # State keranjang kasir
│   │   └── useSettingsStore.ts   # State profil toko, margin default, toggle scanner & cetak
│   ├── components/
│   │   ├── layout/Sidebar.tsx    # Menu dinamis sesuai role + tombol ganti akun
│   │   ├── pos/ProductGrid.tsx
│   │   ├── pos/CartPanel.tsx
│   │   ├── pos/PaymentModal.tsx
│   │   ├── pos/PpobModal.tsx
│   │   ├── pos/CustomItemModal.tsx
│   │   ├── inventory/StockMovementTab.tsx  # Tab Kartu Stok Keluar-Masuk
│   │   ├── finance/ExpenseTab.tsx          # Tab Catatan Pengeluaran Toko
│   │   └── receipt/ReceiptTemplate.tsx
│   ├── pages/
│   │   ├── LoginPage.tsx         # Setup pemilik pertama & login Pemilik/Kasir
│   │   ├── CashierPage.tsx
│   │   ├── ProductsPage.tsx      # Khusus OWNER (Tab Katalog & Margin | Tab Keluar-Masuk Stok)
│   │   ├── HistoryPage.tsx       # Terbatas transaksi sendiri hari ini untuk CASHIER; Void khusus OWNER
│   │   ├── FinancePage.tsx       # Khusus OWNER (Tab Laporan Keuangan | Tab Pengeluaran)
│   │   ├── AuditLogPage.tsx      # Khusus OWNER (Log Aktivitas)
│   │   └── SettingsPage.tsx      # Khusus OWNER (Profil, Kebijakan Kasir, Margin, Scanner, Akun, Backup)
│   ├── App.tsx
│   └── main.tsx
├── tests/
│   └── calculations.test.ts      # Unit test margin, laba bersih, arus kas, RBAC & barcode
└── package.json


```

## 9. Kebutuhan Non-Fungsional & Penanganan Edge Cases

| Aspek | Target / Aturan | 
| ----- | ----- | 
| **Kecepatan Startup** | Aplikasi siap digunakan di layar Login/Kasir dalam `< 2 detik` pada PC Windows standar (RAM 4–8 GB). | 
| **Ketahanan Data (Crash Safety)** | SQLite WAL mode aktif; transaksi checkout + mutasi stok + log aktivitas dibungkus `BEGIN IMMEDIATE ... COMMIT` agar listrik padam tidak merusak database. | 
| **Integritas Audit Trail** | Tabel `activity_logs` tidak memiliki fungsi `UPDATE` atau `DELETE`; seluruh perubahan harga/margin, stok, pengeluaran, void, cetak ulang struk, login, dan percobaan akses tidak sah tercatat dengan timestamp lokal PC. | 
| **Isolasi Data Rahasia dari Kasir** | Akun `CASHIER` tidak pernah menerima field `cost_price`, `margin_value`, `total_cost`, atau `total_profit` di UI maupun state aplikasi. | 
| **Offline Murni** | Zero external network requests di dev/prod build. Semua font & aset dibundel lokal. | 
| **Portabilitas & Instalasi Multi-Laptop** | Installer `.exe` / `.msi` mandiri tanpa hak akses server/lisensi; database dibuat otomatis di `%APPDATA%\RanumPos\` saat aplikasi pertama kali dijalankan di laptop baru. | 
| **Resolusi Layar** | Optimal pada `1366×768` (laptop kasir umum) hingga `1920×1080` tanpa horizontal scroll. | 
| **Penanganan Scanner Barcode** | Jika toggle scanner `Off`, event listener tidak terdaftar. Jika `On`, hanya memproses input berkecepatan tinggi (`< 50ms`/karakter + `Enter`) saat tidak ada modal form aktif, sehingga ketikan manual tetap aman. | 
| **Penanganan Pembulatan Margin** | Rumus margin persen menggunakan pembulatan ke atas sesuai `price_rounding_step` (`0`, `100`, atau `500`) agar harga jual rapi dan tidak menggerus target margin. | 
| **Penanganan Stok 0 / Minus** | Jika stok ATK = 0, kasir tetap bisa memilih lanjut dengan peringatan visual (mencegah antrean macet bila lupa input restok), dan stok dicatat akurat di `stock_logs` untuk opname. | 
| **Format Nomor Struk** | `INV-YYYYMMDD-0001` direset per hari berdasarkan waktu lokal PC; nomor tidak pernah dipakai ulang meskipun transaksi sebelumnya di-void. | 
| **Perhitungan PPOB di Laporan Keuangan** | `unit_price` = nominal tagihan (`base_amount`), `admin_fee` = biaya jasa. Pendapatan riil toko hanya menghitung `admin_fee * qty`, sedangkan total perputaran pokok PPOB ditampilkan di baris terpisah. | 

## 10. Rencana Implementasi Bertahap (Agent Execution Roadmap)

Agent LLM sebaiknya mengeksekusi pengembangan secara berurutan per fase berikut dan memverifikasi setiap fase sebelum lanjut:

### Fase 1: Pondasi Aplikasi, Database, Autentikasi & Design System

* Inisialisasi proyek Tauri v2 + React + TypeScript + Tailwind CSS.

* Konfigurasi font lokal (`Plus Jakarta Sans`) dan design tokens warna Ranum Pos di `theme.css`.

* Implementasi koneksi SQLite lokal di path dinamis `%APPDATA%`, migrasi skema lengkap (Bagian 7), dan seed data awal.

* Implementasi `auth.rs` (hashing Argon2), `LoginPage` (setup pemilik pertama + login akun), `useAuthStore`, helper `rbac.ts` (3 lapis), helper `audit.ts`, dan `Sidebar` dinamis sesuai peran.

* **Definition of Done (DoD):** Aplikasi terbuka offline, mendukung pembuatan akun Pemilik pertama, login/logout `OWNER` vs `CASHIER` berjalan baik, route khusus `OWNER` terblokir dari `CASHIER`, dan aktivitas login tercatat di `activity_logs`.

### Fase 2: Katalog & Margin, Keluar-Masuk Stok, Kasir Inti & Scanner Opsional

* Bangun `ProductsPage` (khusus `OWNER`) dengan 2 tab bersih:

  * **Tab `Katalog & Margin`:** CRUD produk/jasa, SKU/Barcode opsional, kalkulator margin otomatis (`%` / `Rp` / manual + pembulatan), dan peringatan bila jual < modal.

  * **Tab `Keluar-Masuk Stok`:** Restok barang masuk, stok keluar non-penjualan (`INTERNAL_USE`, `DAMAGED_LOST`), opname fisik, riwayat Kartu Stok, dan ekspor CSV.

* Bangun `CashierPage` (`ProductGrid`, pencarian manual, pil toggle `Mode Manual / Scanner Aktif`, filter kategori, `CartPanel`, `PpobModal`, `CustomItemModal`, `PaymentModal`, pintasan keyboard `F1`/`F2`/`Esc`) dengan penguncian harga jual ATK & kontrol diskon untuk `CASHIER`.

* Implementasi hook `useBarcodeScanner.ts` + bunyi beep lokal (`sound.ts`) yang hanya aktif bila toggle scanner dinyalakan.

* Implementasi transaksi checkout atomik ke SQLite (mencatat `cashier_name`, mutasi `stock_logs`, dan `TX_CREATE` di `activity_logs`).

* Tulis unit test di `tests/calculations.test.ts` untuk kalkulasi margin & pembulatan, subtotal, diskon, kembalian, laba ATK/Jasa/PPOB, pembatasan RBAC, dan deteksi buffer scanner barcode.

* **Definition of Done (DoD):** Kasir dan Pemilik dapat bertransaksi lancar (manual maupun scanner), kasir tidak melihat modal/margin maupun mengubah harga ATK, stok keluar-masuk tercatat lengkap di Kartu Stok, dan seluruh unit test lulus.

### Fase 3: Struk, Riwayat Transaksi, Laporan Keuangan & Log Aktivitas

* Bangun `ReceiptTemplate` (58mm & 80mm) dengan header profil toko dinamis + nama kasir + integrasi cetak Windows.

* Bangun `HistoryPage` (untuk `OWNER`: semua transaksi + Void; untuk `CASHIER`: terbatas transaksi miliknya hari ini & cetak ulang struk saja yang tercatat di audit log).

* Bangun `FinancePage` (khusus `OWNER`) dengan 2 tab bersih:

  * **Tab `Laporan Keuangan`:** 4 kartu KPI, tabel Laba Rugi sederhana, arus kas per metode bayar, setoran per kasir, item terlaris, dan ekspor CSV.

  * **Tab `Pengeluaran Toko`:** Form catat pengeluaran operasional + daftar & filter pengeluaran.

* Bangun `AuditLogPage` (khusus `OWNER`: tabel kronologis Log Aktivitas append-only, filter tanggal/user/aksi, dan ekspor CSV).

* **Definition of Done (DoD):** Laporan keuangan menampilkan Laba Bersih Riil (`Laba Kotor - Pengeluaran`) dan Arus Kas secara akurat; transaksi Void hanya bisa dilakukan `OWNER`, mengembalikan stok, memperbarui laporan, dan seluruh aksi kritikal tercatat di Log Aktivitas.

### Fase 4: Pengaturan, Manajemen Akun, Backup/Restore & Standalone Installer Windows

* Bangun `SettingsPage` (khusus `OWNER`: edit profil toko, lebar struk, **Kebijakan Kasir `allow_cashier_discount`**, **Margin Default & Pembulatan**, toggle Scanner Barcode & Beep, **Manajemen Akun Kasir** tambah/reset/nonaktifkan, serta tombol Backup `.db` & Restore `.db`).

* Audit offline penuh (pastikan 0 request eksternal di DevTools Network tab) dan audit keamanan RBAC (pastikan akun `CASHIER` tidak bisa mengakses halaman, data modal/laba, maupun aksi milik `OWNER`).

* Konfigurasi `tauri.conf.json` untuk **Standalone Offline Installer** Windows (`.exe` NSIS / `.msi` dengan dukungan WebView2 offline) lalu jalankan `tauri build`.

* Uji instalasi installer pada laptop/PC Windows bersih (tanpa Node/Rust dan tanpa internet) serta uji pindah data lewat Backup → Restore `.db`.

* **Definition of Done (DoD):** Installer berhasil dipasang di laptop Windows lain secara offline, seluruh fitur dan pembatasan hak akses berjalan stabil tanpa error.

## 11. Panduan Khusus untuk Agent LLM (Coding Rules)

1. **Jangan gunakan CDN:** Unduh atau bundel seluruh font dan library ke dalam proyek lokal.

2. **Jangan gunakan `float` untuk uang:** Semua harga, modal, margin nominal, pengeluaran, subtotal, diskon, dan kembalian wajib integer Rupiah.

3. **Jaga tampilan tetap bersih tanpa distraksi:** Pertahankan struktur 6 menu untuk `OWNER` dan 2 menu untuk `CASHIER`; gunakan tab sederhana di dalam halaman (`Produk & Stok` dan `Keuangan`) alih-alih memecah menjadi banyak menu sidebar.

4. **Tegakkan RBAC di 3 lapis:** Sembunyikan menu/tombol `OWNER` di UI, pasang route guard yang mengalihkan & mencatat `UNAUTHORIZED_ACCESS`, dan panggil `requireOwner()` di lapisan query/command. Jangan pernah mengirim `cost_price`, `margin_value`, atau `total_profit` ke state saat login sebagai `CASHIER`.

5. **Jaga integritas audit internal:** Setiap mutasi penting (transaksi, void, cetak ulang struk, ubah harga/margin, keluar-masuk stok, pengeluaran, kelola akun, backup/restore, login, dan percobaan akses tidak sah) wajib menulis entri ke `activity_logs`. Jangan pernah membuat fungsi hapus/edit untuk `activity_logs`.

6. **Jaga kompatibilitas lintas laptop:** Gunakan API path direktori aplikasi Tauri (`app_data_dir`) untuk lokasi `.db` dan konfigurasi; jangan pernah hardcode drive atau username Windows.

7. **Pastikan mode manual selalu aman:** Fitur scanner barcode wajib bersifat opsional (`default: off`) dan tidak boleh memblokir atau mengganggu kasir yang menggunakan mouse/keyboard manual.

8. **Pisahkan logika bisnis dari komponen UI:** Letakkan kalkulasi margin/laba/arus kas di `src/lib/calculations.ts`, aturan akses di `src/lib/rbac.ts`, audit trail di `src/lib/audit.ts`, dan query database di `src/lib/db.ts`.

9. **Verifikasi setiap fase:** Jalankan typecheck (`tsc --noEmit`), unit test (`vitest run`), dan uji visual sebelum menyatakan fase selesai.