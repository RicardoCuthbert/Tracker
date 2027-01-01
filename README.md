<div align="center">
  <img src="src/app/icon.png" width="80" height="80" alt="Logo kucing Finance Planner" />
  <h1>Finance Planner</h1>
  <p><strong>A little clarity, one month at a time.</strong></p>
  <p>Catat keuangan pribadi dan bersama, dengan ruang yang tetap terpisah.</p>
  <p>
    <img src="https://img.shields.io/badge/Next.js-16.4.5-082f49?style=flat-square&amp;logo=nextdotjs&amp;logoColor=white" alt="Next.js 16.4.5" />
    <img src="https://img.shields.io/badge/TypeScript-Strict-0284c7?style=flat-square&amp;logo=typescript&amp;logoColor=white" alt="TypeScript strict" />
    <img src="https://img.shields.io/badge/Supabase-PostgreSQL-287D59?style=flat-square&amp;logo=supabase&amp;logoColor=white" alt="Supabase PostgreSQL" />
    <img src="https://img.shields.io/badge/Status-Local%20Development-d91670?style=flat-square" alt="Status pengembangan lokal" />
  </p>
  <p><a href="#preview">Preview</a> · <a href="#fitur">Fitur &amp; Status</a> · <a href="#setup">Mulai Lokal</a> · <a href="#checks">Development Checks</a> · <a href="#dokumentasi">Dokumentasi</a></p>
</div>

---

**Finance Planner** membantu mencatat akun, pemasukan, pengeluaran, transfer, budget, dan goal di workspace pribadi. Workspace bersama adalah pantauan hanya-baca untuk akun yang dipilih pemiliknya agar terlihat. Ringkasan bulanan memakai nilai **IDR rupiah utuh**, tanggal finansial **Asia/Jakarta**, serta tabel kategori dengan nominal persis di samping grafik.

> **Status:** semua fitur pada tabel di bawah sudah diimplementasikan dan diuji secara lokal dengan data sintetis. Verifikasi Supabase hosted, uji perangkat fisik, dan persetujuan rilis belum selesai; jangan gunakan data keuangan nyata dahulu.

<a id="preview"></a>

## ✨ Preview

Screenshot berikut memakai identitas dan transaksi sintetis dari pengujian lokal.

<p align="center">
  <a href="artifacts/readme/overview-desktop.png"><img src="artifacts/readme/overview-desktop.png" width="100%" alt="Overview desktop: total saldo, income hijau, spending merah, transaksi terbaru, dan donut kategori dengan nominal persis" /></a>
</p>

<details>
<summary><strong>Lihat tampilan mobile: sign-in, Overview, edit transaksi, dan Goals</strong></summary>

<p align="center">
  <a href="artifacts/readme/sign-in-mobile.png"><img src="artifacts/readme/sign-in-mobile.png" width="200" alt="Sign-in mobile dengan email/password, lupa password, dan Google" /></a>
  <a href="artifacts/readme/overview-mobile.png"><img src="artifacts/readme/overview-mobile.png" width="200" alt="Overview mobile dengan ringkasan bulan, transaksi terbaru, tombol tambah, dan navigasi bawah" /></a>
  <a href="artifacts/readme/transaction-mobile.png"><img src="artifacts/readme/transaction-mobile.png" width="200" alt="Form edit transaksi mobile dengan pilihan kategori, akun, tanggal, dan Record refund di bawah More" /></a>
  <a href="artifacts/readme/goals-mobile.png"><img src="artifacts/readme/goals-mobile.png" width="200" alt="Goals mobile dengan uang yang disisihkan, uang bebas, dan peringatan saldo akun yang kurang" /></a>
</p>

</details>

<a id="fitur"></a>

## 🧾 Fitur & Status

| Bagian | Implementasi saat ini | Batas |
| --- | --- | --- |
| Autentikasi | Email/password, konfirmasi email, lupa dan ganti password, Google OAuth bila dikonfigurasi | Delivery email dan consent Google hosted belum diverifikasi |
| Workspace pribadi | Provisioning untuk identitas terverifikasi; data terisolasi; panduan tiga langkah untuk workspace baru | Berpindah workspace tidak mengubah identitas |
| Workspace bersama | Pantauan hanya-baca: akun bertanda "Show to partner", total gabungan, dan transaksinya. Undangan lewat UUID, bisa diterima, ditolak, atau dibatalkan | Maksimal dua anggota; undangan tidak dikirim lewat email; belum ada keluar/keluarkan anggota |
| Akun & kategori | Cash, bank, e-wallet, savings; saldo awal; ubah nama, arsip/pulihkan; koreksi saldo (Correct balance) | Akun hanya bisa diarsipkan saat saldo Rp0; belum ada koneksi bank |
| Transaksi | Buat/edit pemasukan, pengeluaran, transfer; bagi pemasukan ke 2–5 akun; refund; hapus dengan alasan (void); riwayat perubahan | Jenis transaksi tidak berubah saat edit |
| Daftar & ekspor | Terbaru dulu; cari catatan; filter akun, kategori, tipe; per bulan atau semua bulan; saldo berjalan per akun; ekspor CSV | Ekspor hanya workspace pribadi, maksimal 100.000 baris; belum ada rentang tanggal bebas |
| Overview bulanan | Total balance, Income, Spending setelah refund, lima transaksi terbaru, donut kategori dan tabel nominal persis | Dihitung per workspace |
| Budgets | Budget per kategori per bulan, salin dari bulan lalu, tren enam bulan dengan tabel persis | Sisa budget bukan jaminan uang tunai |
| Goals | Target dan tenggat, sisihkan/lepaskan uang per akun, arsip, peringatan saldo kurang | Menyisihkan uang bukan pengeluaran atau transfer |
| Penyimpanan & konflik | Konfirmasi setelah tersimpan, retry idempoten, pemeriksaan versi; draft tetap ada saat pindah app atau offline | Konflik membutuhkan reload; draft hanya di memori |
| Tampilan | Tema terang/gelap mengikuti sistem, logo dan ilustrasi kucing, layout desktop dan mobile mulai 320px | Bahasa antarmuka masih Inggris |
| PWA | Ikon home screen (Android/iPhone), jendela standalone | Tanpa cache offline, jadi membuka app butuh koneksi; belum diuji menyeluruh di perangkat fisik |

**Alur utama:** masuk → workspace pribadi terbuka → tambah akun dan saldo awal → tambah kategori → catat transaksi → periksa bulan, budget, dan goal.

| Route | Isi |
| --- | --- |
| `/` | Workspace pribadi; ke `/workspaces` bila belum login, ada undangan, atau terjadi error |
| `/workspaces` | Daftar workspace, pembuatan workspace bersama, dan undangan |
| `/w/[workspaceId]` | Overview; untuk workspace bersama, pantauan hanya-baca |
| `/w/[workspaceId]/transactions`, `/budgets`, `/goals`, `/accounts` | Halaman workspace pribadi |
| `/sign-in`, `/sign-up`, `/forgot-password`, `/auth/reset` | Autentikasi |

`/accounts`, `/transactions`, dan `/budgets` tanpa workspace mengarah ke `/workspaces`.

<a id="setup"></a>

## 🚀 Mulai Lokal

**Prasyarat:** Node.js **24 LTS**, npm, dan proyek Supabase yang disiapkan sesuai [panduan database](docs/DATABASE.md) serta [panduan Auth/workspace](docs/AUTH_WORKSPACES.md).

### 1. Ambil source dan dependency

```sh
git clone https://github.com/RicardoCuthbert/Tracker.git
cd Tracker
npm ci
```

### 2. Siapkan environment

Salin `.env.example` menjadi `.env.local`:

```powershell
# PowerShell (Windows)
Copy-Item .env.example .env.local
```

```sh
# macOS / Linux
cp .env.example .env.local
```

| Variable | Kebutuhan | Isi |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Aplikasi live | URL proyek Supabase |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Aplikasi live | Publishable key; jangan isi secret/service-role key |
| `SITE_URL` | Aplikasi live | Origin kanonis, misalnya `http://127.0.0.1:3000` |
| `TEST_DATABASE_URL` | Opsional, tes concurrency | PostgreSQL lokal khusus fixture; jangan gunakan database produksi |

`.env.local` diabaikan Git. Credential tidak masuk README, screenshot, atau source control.

### 3. Siapkan database dan Auth

Tinjau migration **001–011** di [supabase/migrations](supabase/migrations/) secara berurutan; operator berwenang hanya menerapkan yang belum ada, **sebelum** menjalankan kode yang membutuhkannya.

| Migration | Isi |
| --- | --- |
| 001–003 | Schema ledger, RLS, operasi tulis, pembacaan workspace |
| 004 | Provisioning untuk **semua identitas terverifikasi** (menggantikan allowlist), workspace bersama, undangan |
| 005 | Pantauan bersama hanya-baca dan bagi pemasukan |
| 006 | Daftar terbaru dulu, filter, saldo berjalan, Overview v2, aturan arsip |
| 007 | Hapus budget bulanan |
| 008 | Refund dan riwayat perubahan |
| 009 | Arsip goal dan uang yang disisihkan per akun |
| 010 | Batalkan atau tolak undangan |
| 011 | Hapus akun yang belum pernah dipakai |

Ikuti konfigurasi email confirmation, reset password, callback, dan Google pada [AUTH_WORKSPACES.md](docs/AUTH_WORKSPACES.md). Untuk memeriksa hasil penerapan, jalankan [read_only_catalog.sql](supabase/audit/read_only_catalog.sql) di database tujuan (hanya membaca).

Perubahan migration remote, konfigurasi hosted, dan deployment memerlukan persetujuan owner terpisah. Push source ke GitHub bukan bukti bahwa database hosted sudah siap.

### 4. Jalankan aplikasi

```sh
npm run dev
```

Buka **[http://127.0.0.1:3000](http://127.0.0.1:3000)**. Untuk preview production lokal:

```sh
npm run build
npm start
```

Webpack dipilih eksplisit karena subprocess PostCSS Turbopack gagal pada lingkungan Windows pengembangan. Tidak ada patch ke internal framework.

<a id="arsitektur"></a>

## 🏗️ Arsitektur & Aturan Keuangan

```text
Browser · workspace dan bulan aktif
   ↓
Next.js · verified session, validasi, Server Actions
   ↓ user-scoped client
Supabase · public RPC → ledger PostgreSQL + RLS + audit
```

| Lapisan | Stack / tanggung jawab |
| --- | --- |
| UI | Next.js App Router, React, Tailwind CSS, shadcn/ui |
| Grafik | Recharts dengan tabel nominal persis dan guard konversi angka |
| Domain & kontrak | TypeScript strict, bigint, integer string pada RPC JSON |
| Identitas & akses | Supabase Auth, workspace membership, PostgreSQL RLS |
| Integritas tulis | RPC atomik, operation UUID, optimistic revision, audit scoped |

- **Saldo awal bukan income.** Transfer atomik tidak dihitung sebagai pemasukan atau pengeluaran.
- **Privasi per workspace.** Workspace bersama hanya menampilkan akun yang ditandai terlihat oleh pemiliknya; akun lain tidak muncul, termasuk dalam total. Tidak ada split/reimbursement.
- **Refund bukan income.** Refund mengurangi spending pada bulan refund dan tidak bisa melebihi pengeluaran asalnya.
- **Budget dan goal bukan transaksi.** Budget kosong berbeda dari Rp0; uang goal hanya disisihkan, tidak berpindah.
- **Uang tanpa float.** PostgreSQL/TypeScript memakai bigint; JSON membawa integer string tanpa pembulatan diam-diam.
- **Riwayat dipertahankan.** Void menyimpan jejak dan alasan; UI biasa tidak menghapus histori finansial.
- **Teks pencarian tidak masuk URL.** Teks disimpan di cookie httpOnly yang terikat pengguna dan dihapus saat sign-out.
- **Draft mengikuti identitas.** Tampilan privat disembunyikan saat blur, akses diperiksa kembali, dan pergantian identitas membuang draft lama.

### Struktur repository

```text
Tracker/
├── src/app/                  # Routes, layouts, Auth, metadata dan ikon
├── src/features/
│   ├── transactions/         # Form, validasi, daftar, CSV dan write boundary
│   ├── budgets/, goals/       # Tren, salin budget dan status goal
│   └── workspaces/           # Discovery, sharing, live shell dan privasi
├── src/components/           # shadcn/ui dan komponen brand
├── src/lib/                  # Money/date helpers dan Supabase clients/contracts
├── supabase/                 # Migration 001–011, audit read-only, rollback 006
├── public/illustrations/     # Aset optimasi dan inventory sumber
├── Asset lucu lucu/           # Aset ilustrasi asli, dipertahankan utuh
├── artifacts/                # Screenshot README dan bukti visual sintetis
├── tests/                    # Unit, database/RLS dan browser
├── scripts/                  # Audit, type generation, smoke dan optimasi aset
└── docs/                     # Product, aturan domain, keputusan dan evidence
```

<a id="checks"></a>

## 🧪 Development Checks

```sh
npm run lint
npm run typecheck
npm test
npm run test:db
npm run build
npm run audit:local
```

<details>
<summary><strong>Browser, HTTP, database native, dan audit tambahan</strong></summary>

| Command | Persiapan dan cakupan |
| --- | --- |
| `npm run test:e2e` | Setelah build; Auth/HTTP lokal, ledger SQL/RLS, dua identitas sintetis, transaksi, refund, budgets, goals, CSV, workspace bersama, retry/conflict, privacy, tema gelap dan reflow. Port 3142/3143 |
| `node tests/e2e/branding.mjs` | Setelah build; logo/ikon, aset, empty states, navigasi dan lima lebar layar. Port 3144 |
| `npm run test:integration` | Jalankan preview production pada port 3131 dahulu; guards, redirects, cache dan security headers, penolakan action tanpa autentikasi |
| `npm run db:types` | Regenerasi kontrak RPC; `typecheck` memeriksa kesesuaiannya |
| `npm run audit:staging` | Audit discovery hosted read-only; gagal bila signature RPC yang diperlukan belum tersedia |

Playwright `1.66.0` adalah devDependency (terpasang lewat `npm ci`). Browser-nya dipasang sekali: `npx playwright install chromium`, atau pakai Chrome yang sudah ada dengan `CHROME_PATH` (mis. `C:\Program Files\Google\Chrome\Application\chrome.exe`). `PLAYWRIGHT_MODULE` tetap opsional untuk memakai instalasi Playwright lain. Hasil run tersimpan di `test-results/` yang diabaikan Git.

Tes database default memakai PGlite dengan role PostgreSQL/RLS sesungguhnya. Pemeriksaan multi-connection membutuhkan `TEST_DATABASE_URL` ke cluster loopback khusus fixture; tanpa itu satu tes concurrency dilewati. Persyaratan lengkap: [DATABASE.md](docs/DATABASE.md).

Preview HTTP pada port 3131:

```sh
npm run start -- --port 3131
```

Jalankan `npm run test:integration` dari terminal kedua.

CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)) menjalankan `npm ci`, lint, typecheck, unit, `test:db`, build, lalu kedua browser suite (Chromium) pada Node 24 setiap push dan pull request, tanpa secret. Tanpa env Supabase, build tetap lulus; halaman Auth tampil sebagai belum dikonfigurasi dan tidak ada layanan hosted yang dihubungi.

Security headers (semua route, dari [next.config.ts](next.config.ts)): `Content-Security-Policy-Report-Only` (laporan hanya di console browser; belum di-enforce), `X-Frame-Options: DENY`, `Referrer-Policy`, `X-Content-Type-Options`, `Permissions-Policy`, HSTS. `form-action` mengizinkan origin Supabase dari `NEXT_PUBLIC_SUPABASE_URL` saat build dan Google untuk OAuth.

</details>

<details>
<summary><strong>🛠 Troubleshooting</strong></summary>

| Gejala | Periksa |
| --- | --- |
| Konfigurasi live tidak tersedia | Tiga variable aplikasi, origin `SITE_URL`, dan format publishable key |
| Sign-in atau confirmation gagal | Provider Auth, email delivery, callback allowlist dan kecocokan proyek |
| RPC tidak ditemukan | Migration yang sudah diterapkan dan kontrak pada panduan database; jangan mengganti kegagalan dengan data sample |
| Workspace tidak bisa diakses | Identitas terverifikasi dan membership aktif; undangan pending belum memberi akses |
| Konflik saat edit | Reload data terbaru sebelum mengirim command baru |
| Hasil save belum pasti | Gunakan retry command yang sama dari UI agar transaksi tidak digandakan |
| Playwright/browser tidak ditemukan | `npm ci`, lalu `npx playwright install chromium` atau `CHROME_PATH` |
| Concurrency test skipped | Siapkan database lokal terisolasi sesuai kontrak `TEST_DATABASE_URL` |

</details>

<a id="dokumentasi"></a>

## 📚 Dokumentasi & Kontribusi

| Tujuan | Referensi |
| --- | --- |
| Memahami produk dan batas scope | [Product](docs/PRODUCT.md) · [Roadmap](docs/ROADMAP.md) |
| Membaca aturan uang, tanggal dan privasi | [Domain rules](docs/DOMAIN_RULES.md) · [Decisions](docs/DECISIONS.md) |
| Menyiapkan database dan identitas | [Database](docs/DATABASE.md) · [Auth & workspaces](docs/AUTH_WORKSPACES.md) |
| Memahami pantauan bersama | [Shared visibility](docs/SHARED_VISIBILITY.md) |
| Memahami transaksi dan UX live | [Transaction management](docs/TRANSACTION_MANAGEMENT.md) · [UX review](docs/UX_REVIEW_2026-11-08.md) |
| Melihat brand dan pemetaan ilustrasi | [Design system](docs/DESIGN_SYSTEM.md) · [Visual identity](docs/VISUAL_IDENTITY.md) · [Asset inventory](public/illustrations/inventory.json) |
| Membaca batasan dan status | [Roadmap](docs/ROADMAP.md) · [Auth and workspace status](docs/AUTH_WORKSPACES.md) |
| Menelusuri desain awal | [Historical frontend prototype](docs/FRONTEND_PROTOTYPE.md) |

Untuk kontribusi, gunakan branch terpisah, batasi perubahan pada scope yang disepakati, dan sertakan tes untuk uang, privasi, atau concurrency. Laporkan masalah melalui [GitHub Issues](https://github.com/RicardoCuthbert/Tracker/issues) dengan langkah reproduksi dan pesan error tanpa credential maupun data keuangan pribadi.

**Batas verifikasi:** fixture lokal tidak membuktikan hosted Auth/RPC, email/Google, token refresh, atau akses dua browser hosted. Native concurrency, perangkat fisik, screen reader dan lintas browser tetap memerlukan verifikasi terpisah. Lihat evidence terkait sebelum menyimpulkan siap rilis.

---

<sub>Ilustrasi berasal dari aset yang disediakan dalam repository; sumber dan hasil optimasi dicatat dalam inventory. Lisensi proyek belum ditetapkan; tidak ada pemberian hak redistribusi aset pihak ketiga melalui README ini. Diperbarui 31 Desember 2026.</sub>
