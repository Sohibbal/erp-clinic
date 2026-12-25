<div align="center">
  <img src="./public/logo.jpeg" alt="Sunrise Clinic Logo" width="220" />

  <h1>ERP Sunrise Clinic</h1>

  <p>
    Sistem Enterprise Resource Planning (ERP) untuk operasional Klinik Kecantikan Sunrise: reservasi jadwal, antrean, POS, gabungan tagihan, rekam medis elektronik, inventori farmasi, laporan keuangan, dan asisten chatbot hybrid.
  </p>

  <p>
    <a href="#fitur-utama"><strong>Jelajahi Fitur</strong></a>
    ·
    <a href="#tech-stack">Tech Stack</a>
    ·
    <a href="#panduan-instalasi">Panduan Instalasi</a>
    ·
    <a href="#struktur-proyek">Struktur Proyek</a>
  </p>

  <p>
    <img src="https://img.shields.io/badge/Next.js_16-FAEDCD?style=for-the-badge&logo=next.js&logoColor=black" alt="Next.js 16" />
    <img src="https://img.shields.io/badge/React_19-D4A373?style=for-the-badge&logo=react&logoColor=white" alt="React 19" />
    <img src="https://img.shields.io/badge/Tailwind_CSS_4-FEFAE0?style=for-the-badge&logo=tailwindcss&logoColor=black" alt="Tailwind CSS 4" />
    <img src="https://img.shields.io/badge/Prisma_ORM-D4A373?style=for-the-badge&logo=prisma&logoColor=white" alt="Prisma ORM" />
    <img src="https://img.shields.io/badge/PostgreSQL-FAEDCD?style=for-the-badge&logo=postgresql&logoColor=black" alt="PostgreSQL" />
    <img src="https://img.shields.io/badge/TypeScript-D4A373?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
    <img src="https://img.shields.io/badge/Bun-FAEDCD?style=for-the-badge&logo=bun&logoColor=black" alt="Bun" />
  </p>
</div>

---

## Tentang Proyek

**ERP Sunrise Clinic** adalah aplikasi web internal dan portal landing page yang dirancang untuk mengelola alur kerja harian Klinik Kecantikan Sunrise secara terpadu. Antarmuka menggunakan palet warna *cream & chocolate* dengan tata letak berbasis bento card, sidebar yang dapat diperkecil, serta konsistensi modal dan input di seluruh peran pengguna.

Arsitektur backend memanfaatkan **Next.js App Router** dengan **Server Actions** untuk operasi ERP inti dan **Route Handlers** (`/api/...`) khusus untuk endpoint chatbot publik, pengajuan/cek status booking pengunjung, serta unggah foto profil via UploadThing.

---

## Fitur Utama

### Role-Based Access Control (RBAC)
- **Owner (Pemilik / Dokter Utama):** Dashboard analitik, grafik pemasukan vs pengeluaran fee staf per tahun (mulai 2024), laporan pendapatan & penggajian, manajemen layanan/promo, manajemen karyawan (termasuk foto profil), kalender booking, inventori, pengaturan klinik, dan Copilot.
- **Kasir (Resepsionis):** Pendaftaran pasien, manajemen antrean, kalender booking & check-in, POS individu maupun gabungan tagihan, cetak invoice, penjualan retail, input rekam medis elektronik, dan Copilot.
- **Apoteker:** Manajemen stok produk, riwayat mutasi inventori, peringatan stok habis/menipis/hampir kedaluwarsa, dan Copilot inventori.

### Jadwal Booking & Kalender Interaktif
- Tampilan **Bulanan** dan **Timeline Harian** dalam satu layar penuh dengan filter dokter, terapis, dan status.
- Validasi otomatis terhadap **jam operasional klinik** (urut Senin–Minggu) dan **deteksi bentrok jadwal** dokter maupun terapis.
- Check-in langsung dari jadwal booking ke antrean & tagihan tertunda (mendukung pasien terdaftar maupun registrasi cepat tamu baru).
- **Badge peringatan** di sidebar & toolbar kalender untuk booking baru yang masuk dari chatbot landing page.
- **Kode booking unik** (`BK-YYMM-XXXX`) dan **balasan publik (`feedbackNote`)** yang terpisah dari catatan internal klinik (`notes`).
- Tombol **`Balas WA`** 1-klik (`wa.me/62...`) dengan template pesan otomatis sesuai status (*Terjadwal*, *Dikonfirmasi*, *Dibatalkan*, *Tidak Hadir*, *Selesai*), serta opsi **`Simpan & Balas WA`** pada modal ubah status. Jika nomor HP kosong, tombol **`Isi No. WA`** tampil agar kasir langsung bisa melengkapinya.

### POS, Diskon Gabungan & Gabung Tagihan
- Pemilihan **kuantitas treatment lebih dari 1** dengan penyesuaian otomatis produk terkait (*linked products*).
- **Voucher diskon persen + potongan nominal kelipatan Rp5.000** yang dapat digabung. Fee dokter & terapis dihitung dari harga layanan sebelum potongan voucher.
- **Gabung & Bayar (`BillingGroup`, kode `#GRP-YYYYMMDD-N`)** untuk menyatukan beberapa antrean (misal Ibu & Anak) dalam satu struk pembayaran dengan mode diskon **`Per Pasien`**, **`Bagi Rata`** (dengan rollover kapasitas), atau **`Proporsional`**, sambil tetap membuat **rekam medis terpisah untuk setiap pasien**.
- Guard transisi status transaksi (`PENDING`, `PAID`, `CANCELLED`, `REFUNDED`), pemulihan stok otomatis saat batal/refund/hapus, sinkronisasi total `BillingGroup`, dan pembatalan antrean/booking tertaut.
- Cetak invoice dan laporan transaksi dengan filter tanggal spesifik.

### Rekam Medis Elektronik (EMR)
- Pencarian pasien berbasis ketikan (nama / No. RM / NIK) langsung di halaman **Input Rekam Medis**.
- Pencatatan anamnesis, diagnosis, dan tindakan yang terhubung langsung dengan transaksi layanan klinik berstatus lunas.

### Inventori & Mutasi Stok
- Pelacakan stok produk secara real-time dengan status otomatis: `IN_STOCK`, `LOW_STOCK` (<= 5), `EXPIRING` (<= 90 hari), dan `OUT_OF_STOCK`.
- Validasi ketat mutasi keluar (`SALE`, `USAGE`, `EXPIRED`) agar stok tidak dapat terpotong melebihi ketersediaan.
- Pencatatan riwayat mutasi (`RESTOCK`, `SALE`, `USAGE`, `EXPIRED`, `ADJUSTMENT`).

### Asisten Chatbot Hybrid & Cek Status Booking
- **Copilot Internal** untuk Owner, Kasir, dan Apoteker dengan konteks data live sesuai hak akses serta menu tanya cepat dinamis.
- **Sunrise Beauty Assistant (Publik)** pada landing page untuk info harga/promo layanan, jam operasional, pengajuan booking (dengan kolom nomor WA wajib minimal 9 digit dan dukungan format `08...`, `+628...`, maupun `628...`), serta **cek status booking langsung di chat** (`cek booking BK-YYMM-XXXX 7890` atau alur 2 langkah) dengan verifikasi 4 digit terakhir nomor HP dan penyamaran nama demi privasi.
- Mendukung rolling multi-model **Groq / OpenAI-compatible API** dengan fallback deterministik *rule-based* apabila API key tidak diisi atau sedang tidak tersedia.

### Pengaturan Klinik & Unggah Foto Profil
- Pengurutan jam operasional konsisten **Senin hingga Minggu** dengan validasi jam tutup harus lebih besar dari jam buka.
- Unggah dan ganti foto profil karyawan (`/owner/employees`) menggunakan **UploadThing** dengan kompresi otomatis ke format **WebP** di sisi klien (maksimal 512px) serta penghapusan file lama saat diganti atau dihapus. Foto profil akun Owner otomatis sinkron dengan sidebar.

---

## Tech Stack

| Kategori | Teknologi |
| :--- | :--- |
| Framework | [Next.js 16.2](https://nextjs.org/) (App Router, Server Actions, Route Handlers) |
| Library UI | [React 19.2](https://react.dev/) |
| Styling | [Tailwind CSS v4](https://tailwindcss.com/) |
| ORM & Database | [Prisma 6.16](https://www.prisma.io/) & PostgreSQL |
| Runtime & Package Manager | [Bun](https://bun.sh/) |
| Bahasa | [TypeScript 5](https://www.typescriptlang.org/) |
| Autentikasi & Sesi | [Jose](https://github.com/panva/jose) (JWT cookie per role) & scrypt password hashing |
| Visualisasi Data | [Recharts 3](https://recharts.org/) |
| Notifikasi | [Sonner 2](https://sonner.emilkowal.ski/) |
| Upload File | [UploadThing 7](https://uploadthing.com/) (opsional) |
| LLM Chatbot | OpenAI-compatible API / Groq (opsional, dengan fallback rule-based) |

---

## Panduan Instalasi

### Prasyarat
- [Bun](https://bun.sh/) (disarankan v1.1 atau lebih baru)
- PostgreSQL (lokal atau layanan cloud)
- Git

### Langkah Instalasi

1. **Clone repositori**
   ```bash
   git clone https://github.com/your-username/erp-clinic.git
   cd erp-clinic
   ```

2. **Instal dependensi**
   ```bash
   bun install
   ```

3. **Konfigurasi environment variables**
   Salin `.env.example` menjadi `.env`, lalu isi sesuai lingkungan Anda:
   ```env
   DATABASE_URL="postgresql://username:password@localhost:5432/erp_clinic?schema=public"
   SESSION_SECRET="ganti-dengan-random-secret-minimal-32-karakter"

   # Opsional: Hybrid AI Chatbot (Groq / OpenAI-compatible)
   # GROQ_API_KEY=""
   # OPENAI_API_KEY=""
   # OPENAI_BASE_URL="https://api.groq.com/openai/v1"
   # OPENAI_MODEL="openai/gpt-oss-20b"
   # OPENAI_FALLBACK_MODELS="openai/gpt-oss-120b,qwen/qwen3.8-27b,allam-2-7b"

   # Opsional: UploadThing untuk foto profil karyawan (WebP auto-compress)
   # UPLOADTHING_TOKEN=""
   ```

4. **Sinkronisasi skema database**
   ```bash
   bun run db:push
   ```

5. **Isi data awal (seed database)**
   ```bash
   bun run db:seed
   ```

6. **Jalankan server development**
   ```bash
   bun run dev
   ```
   Akses aplikasi di [http://localhost:3000](http://localhost:3000).

---

## Akun Demo

Akun default untuk login setelah inisialisasi data:

| Role | Nama | Email | Password |
| :--- | :--- | :--- | :--- |
| **Owner (Dokter)** | dr. Popi Novia | `owner@sunrise.com` | `owner123` |
| **Kasir** | Riana Wulan | `kasir@sunrise.com` | `kasir123` |
| **Apoteker** | Anisa Wulandari | `apoteker@sunrise.com` | `apoteker123` |

> Segera ubah kata sandi default sebelum aplikasi digunakan di lingkungan produksi.

---

## Struktur Proyek

```text
sunrise/
├── docs/
│   └── CHATBOT_ARCHITECTURE_BLUEPRINT.md  # Blueprint arsitektur chatbot hybrid
├── prisma/
│   ├── schema.prisma          # Definisi model database PostgreSQL
│   └── seed.ts                # Data awal & simulasi operasional
├── public/                    # Aset statis (logo & ikon)
├── src/
│   ├── actions/               # Server Actions (auth, booking, clinic, dashboard,
│   │                          # employee, medical-record, patient, product, queue,
│   │                          # service, transaction, copilot)
│   ├── app/
│   │   ├── (auth)/login/      # Halaman autentikasi
│   │   ├── api/               # Route Handlers (copilot, public-booking, status, uploadthing)
│   │   ├── apoteker/          # Dashboard & Copilot Apoteker
│   │   ├── kasir/             # Dashboard, Booking, Billing, Invoice, EMR, Retail, Copilot
│   │   ├── owner/             # Analitik, Booking, Karyawan, Layanan, Revenue, Payroll,
│   │   │                      # Inventori, Laporan, Pengaturan, Copilot
│   │   └── page.tsx           # Landing page publik + widget chatbot
│   ├── components/
│   │   ├── copilot/           # Renderer pesan chatbot
│   │   ├── layout/            # Header & sidebar collapsible per role
│   │   └── ui/                # Modal, AppSelect, AppDatePicker, ConfirmDialog, dll.
│   ├── features/              # Modul UI per domain (billing, booking, copilot,
│   │                          # inventory, landing, owner, apoteker)
│   ├── lib/                   # Utilitas (prisma, session, discount, booking-utils,
│   │                          # stock, error-message, image-compress, copilot, llm)
│   └── proxy.ts               # Middleware proteksi rute per role
├── .env.example
└── package.json
```

---

## Daftar Perintah

| Perintah | Deskripsi |
| :--- | :--- |
| `bun run dev` | Menjalankan server development. |
| `bun run build` | Mengompilasi aplikasi untuk produksi. |
| `bun run start` | Menjalankan hasil build produksi. |
| `bun run lint` | Menjalankan ESLint untuk pemeriksaan kode. |
| `bun run db:push` | Mendorong perubahan `prisma/schema.prisma` ke PostgreSQL. |
| `bun run db:generate` | Regenerasi Prisma Client. |
| `bun run db:seed` | Mengisi database dengan data awal/simulasi. |
| `bun run db:studio` | Membuka Prisma Studio di browser. |

---

## Kontribusi

1. Fork repositori ini.
2. Buat branch fitur baru (`git checkout -b feature/nama-fitur`).
3. Commit perubahan Anda (`git commit -m "feat: deskripsi perubahan"`).
4. Push ke branch tersebut (`git push origin feature/nama-fitur`).
5. Ajukan Pull Request.

---

## Lisensi

Didistribusikan di bawah Lisensi MIT. Bebas digunakan dan dimodifikasi untuk kebutuhan pribadi maupun komersial.
