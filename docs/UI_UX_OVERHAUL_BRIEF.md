# Brief perbaikan UI/UX — Finance Planner

Dibuat 2026-12-13 dari audit kode + app yang dijalankan (fixture lokal sintetis, 1440px dan 390px).
Dokumen ini adalah **prompt siap tempel** untuk AI coding agent. Salin semua isi di bawah garis.

---

## PROMPT

Kamu adalah senior product engineer + product designer yang ditugasi menghidupkan UI/UX Finance
Planner. Pemilik menilai aplikasi ini **kaku**: benar secara fungsi dan aman, tapi terasa seperti
formulir audit, bukan teman yang membantu mengatur uang. Tugasmu: membuatnya hangat, jelas, cepat
dipakai harian, dan berkarakter, **tanpa mengubah satu pun aturan uang, privasi, atau database**.

### 0. Wajib dibaca dulu

1. `AGENTS.md` (aturan kerja, privasi, uang), lalu `agent.md` (status + log sesi).
2. `docs/DOMAIN_RULES.md`, `docs/DECISIONS.md` (terutama O08), `docs/TRANSACTION_MANAGEMENT.md`.
3. `docs/DESIGN_SYSTEM.md` bagian "sky / white / hot pink", `docs/VISUAL_IDENTITY.md`,
   `docs/UX_REVIEW_2026-11-08.md`.
4. Panduan Next.js lokal di `node_modules/next/dist/docs/` sebelum menyentuh route, layout,
   `next/font`, atau metadata. Versi Next ini berbeda dari data latihanmu.
5. Source: `src/app/globals.css`, `src/features/workspaces/*`, `src/features/transactions/forms.tsx`,
   `src/app/(live)/**`, `src/app/sign-in`, `src/app/sign-up`, `src/components/**`,
   `tests/e2e/*.mjs`.

### 1. Otoritas dan batasan

Brief ini dari pemilik dan **menggantikan** larangan visual lama di `DESIGN_SYSTEM.md` /
`VISUAL_IDENTITY.md` ("no animation", "no bounce", "no chart draw-in", "use rules before
containers", "no downloaded fonts"). Batasan lain tetap berlaku.

Diizinkan: presentasi, layout, copy, ikon, motion, tipografi, empty/loading/error state, struktur
komponen UI, route UI baru yang hanya membaca RPC yang sudah ada, dan pembaruan tes E2E/unit yang
terdampak.

Dilarang:
- Mengubah SQL/migration, RPC, decoder `src/lib/supabase/*`, validasi uang, idempotency,
  revision/conflict, atau semantik void. Kalau sebuah perbaikan UX butuh perubahan SQL, **berhenti
  dan tulis usulannya** di laporan; jangan kerjakan.
- Float untuk uang. Semua nominal tetap `bigint`/string; chart memakai guard `chartNumber` yang ada.
- Menampilkan sukses sebelum persistence terkonfirmasi. Toast sukses hanya setelah `status === 'saved'`.
- Melemahkan `PrivateView` (sembunyi saat blur/hidden, recheck akses, buang draft identitas lama,
  portal tersembunyi). Boleh diganti tampilannya, **perilakunya tidak**.
- Menyimpan draft/finansial di `localStorage`, URL, atau log.
- Commit, push, deploy, migrasi remote, mengirim undangan nyata.
- Dependency baru tanpa alasan tertulis. Yang boleh dipertimbangkan, satu per satu:
  `tw-animate-css` (kelas `animate-in` shadcn saat ini tidak bekerja karena paket ini tidak ada)
  dan `sonner` (toast standar shadcn). `next/font` sudah built-in, bukan dependency.

### 2. Gate keputusan pemilik: tanyakan sebelum mengerjakan bagian terkait

| Gate | Pertanyaan | Rekomendasi |
|---|---|---|
| G1 Bahasa (O08) | UI Bahasa Indonesia atau Inggris? | Indonesia: pemilik dan pengguna berbahasa Indonesia, IDR, Jakarta. Kalau disetujui: `lang="id"`, semua copy diterjemahkan, tanggal `13 Des`, input tanggal mengikuti locale id. |
| G2 Urutan transaksi | Daftar terbaru di atas? | Butuh perubahan `read_transactions` (keyset ascending di SQL). Di luar scope ini. Untuk sekarang judul jujur ("Transaksi bulan ini", urut tanggal) dan usulkan migration terpisah. **Jangan** membalik urutan di client: halaman 1 = 50 transaksi terlama. |
| G3 Dark mode | Perlu sekarang? | Siapkan token warna semantik sekarang; dark theme penuh menyusul. |
| G4 Dependency | Setuju `tw-animate-css` + `sonner`? | Ya, keduanya ekosistem shadcn dan kecil. Kalau ditolak, tulis keyframes CSS sendiri + live region toast minimal. |

Sambil menunggu jawaban, kerjakan bagian yang tidak bergantung pada gate.

### 3. Diagnosis: kenapa terasa kaku

Akar masalah, bukan gejala:

1. **Larangan motion yang disengaja.** `globals.css` memaksa `animation: none` pada dialog, overlay
   dan skeleton. `tw-animate-css` tidak terpasang, jadi kelas `animate-in/fade-in/zoom-in` dari shadcn
   tidak melakukan apa-apa. Dialog muncul dan hilang seketika, tanpa feedback setelah simpan, tanpa
   transisi antar-state.
2. **Tipografi default sistem.** `system-ui` + Georgia, tanpa skala tipe yang disengaja. Heading serif
   Georgia terasa seperti dokumen Word, bukan produk.
3. **CSS menumpuk jadi lapisan tambalan.** `globals.css` (~350 baris padat) berisi tiga palet historis,
   override `!important`, selector `[data-variant]` global, dan blok "2026-12-12 UX audit". Hex
   hardcoded (`#738197`, `#245a92`, `#a33232`, `#14263f`) tersebar; token semantik minim.
4. **Hierarki datar.** Setiap panel sama: putih, border 1px, radius 10px. Tidak ada satu angka yang
   jadi pahlawan. Ringkasan bulanan tiga kolom setara.
5. **Karakter terkubur.** 12 ilustrasi kucing dari pemilik; hanya 3 yang muncul di app live, dan hanya
   di empty state. Halaman sign-in punya separuh layar gradient kosong tanpa ilustrasi.
6. **Bahasa teknis bocor ke pengguna.** "Saved to Supabase", "Verifying access and reading the
   database", "Asia/Jakarta", "IDR" diulang di setiap dialog/footer, "Void", "Retry exact operation",
   "signed; zero allowed", UUID pengguna untuk undangan.
7. **Tabel dulu, manusia kemudian.** Transaksi tampil sebagai tabel dengan tombol Edit + Void di setiap
   baris (28 tombol untuk 14 transaksi), tanpa pengelompokan hari, ikon kategori, atau pencarian.

### 4. Temuan audit (urut prioritas)

Bukti: dijalankan di build produksi lokal dengan Auth adapter + ledger SQL/RLS fixture, data sintetis
14 transaksi, 3 akun, 7 kategori.

#### P0: rusak atau merusak kepercayaan

| # | Temuan | Lokasi | Perbaikan |
|---|---|---|---|
| P0-1 | Pesan sukses berbunyi **"Saved to Supabase."** Nama provider bocor ke pengguna, melanggar preferensi pemilik di `agent.md` §2. | `src/features/transactions/write.ts:28` | "Tersimpan. Saldo diperbarui." Cari semua copy lain yang menyebut provider/database: `src/app/(live)/loading.tsx` ("reading the database"), caption tabel "Database transaction records". |
| P0-2 | Setiap kali jendela kehilangan fokus (alt-tab, klik monitor lain, buka DevTools), seluruh app berubah jadi teks polos tanpa gaya **"Verifying access…"** di pojok kiri atas. Saat berpindah halaman juga muncul dulu sampai pengguna klik halaman. Terasa seperti crash. | `src/features/workspaces/private-view.tsx` | Pertahankan perilakunya. Ganti tampilannya dengan "privacy curtain" bermerek: layar penuh, logo + ilustrasi `cat-at-rest.svg`, teks "Data disembunyikan saat jendela tidak aktif", tombol "Tampilkan lagi" yang memanggil `resume`/fokus. State unavailable mendapat tombol retry bergaya `Button`. Cek apakah navigasi client di dalam tab yang sudah fokus perlu menunggu klik; kalau `document.hasFocus()` sudah true, jangan tampilkan curtain. |
| P0-3 | Pemisah ribuan tidak konsisten: input menulis **"Rp 35,000"** (koma, gaya Inggris), sedangkan semua tampilan memakai **"Rp35.000"** (titik, id-ID). Untuk aplikasi uang, ini membuat ragu. | `src/features/transactions/amount-input.ts` (`formatAmountInput`) vs `src/lib/prototype.ts` (`formatIDR`) | Satu format: titik id-ID, sama dengan tampilan. Pertahankan penolakan desimal/exponent dan perilaku caret. Perbarui `tests/unit` yang terkait; tambahkan kasus input "1.250.000" dan paste "1,250,000" (harus ditolak atau dinormalisasi sesuai aturan yang ada, tulis tesnya dulu). |
| P0-4 | Link **"Explore sample workspace"** di sign-in mengarah ke `/`, yang redirect ke `/workspaces`, lalu ke `/sign-in`. Loop; tombolnya tidak melakukan apa pun. | `src/app/sign-in/page.tsx`, `src/app/page.tsx` | Arahkan ke `/budgets` (prototype sample) atau hapus link bila sample tidak ingin dipromosikan. Jangan biarkan link mati. |
| P0-5 | Aksi destruktif **Void** memakai tombol pink yang sama dengan "Add transaction". Judul "Delete / void transaction", isi memakai tanggal ISO mentah `2026-12-01 · income`. | `forms.tsx` operation `void` | Variant `destructive` (merah), judul "Batalkan transaksi?", ringkasan transaksi sebagai kartu (ikon, deskripsi, nominal besar, tanggal ramah), alasan dengan chip cepat ("Salah input", "Duplikat", "Dibatalkan") + teks bebas. Copy menjelaskan bahwa histori tetap tersimpan. |

#### P1: alur inti terasa berat

| # | Temuan | Perbaikan |
|---|---|---|
| P1-1 | Setelah simpan, dialog berganti jadi "Saved…" + tombol **Done**. Satu klik ekstra untuk setiap transaksi; tidak ada opsi "tambah lagi". | Saat `saved`: tutup dialog, tampilkan toast "Pengeluaran Rp35.000 tersimpan" (aria-live polite) dengan aksi opsional "Tambah lagi". Pertahankan dialog terbuka untuk `uncertain`/`conflict`/`denied`. Perbarui tes E2E yang mengklik "Done". |
| P1-2 | Form transaksi: input tanggal native format **mm/dd/yyyy** (locale en-US), label "Transaction date · Jakarta"; kategori lewat dropdown `Select`; tombol "Add expense category" selebar form dan seberat aksi utama; validasi memakai tooltip browser bahasa Inggris "Please fill out this field". | Nominal jadi hero (besar, center, tabular). Chip tanggal "Hari ini / Kemarin / Pilih tanggal". Kategori sebagai grid chip dengan ikon (dari Lucide, dipetakan dari nama atau pilihan ikon tanpa schema baru: fallback ikon generik). "Kategori baru" jadi chip terakhir di grid. Akun sebagai segmented/chip bila ≤4 akun. Validasi inline milik app (`noValidate` + pesan sendiri), tetap dengan `aria-invalid` + `aria-describedby`. "Jakarta/IDR" dihapus dari label; cukup sekali di pengaturan atau tooltip. |
| P1-3 | Daftar transaksi: tombol Edit + Void di setiap baris; semua expense memakai ikon keranjang yang sama; tidak ada pengelompokan hari; deskripsi kosong tampil "Expense transaction"; label jenis "Expense/Income" di bawah setiap nominal. | Baris bisa diklik/ditekan (Enter/Space) untuk membuka sheet detail berisi Edit dan Batalkan. Atau menu kebab (`DropdownMenu` yang ada) dengan nama aksesibel lengkap. Kelompokkan per tanggal dengan header "Sen, 9 Des" dan subtotal hari. Ikon/warna per kategori. Nominal: merah-netral untuk keluar, hijau/primary untuk masuk, abu untuk transfer, dicoret untuk voided. Deskripsi kosong menampilkan nama kategori. Jenis cukup tersirat dari tanda dan ikon; label hanya untuk transfer/refund. |
| P1-4 | Mobile 390px: setiap transaksi setinggi ±105px karena dua tombol; tombol "Add transaction" hilang saat scroll; transaksi berada setelah ringkasan, donut, tabel 7 kategori dan semua akun (perlu scroll ±3 layar). Pemilih workspace memakan satu blok penuh. | FAB / tombol tambah melayang di atas bottom nav (safe-area aware), selalu terlihat. Urutan mobile: ringkasan → 5 transaksi terbaru + "Lihat semua" → kategori → akun. Baris transaksi ≤64px. Workspace switcher pindah ke topbar (chip kecil). Tes: tidak ada horizontal scroll di 320px. |
| P1-5 | Navigasi Overview/Transactions/Accounts hanya anchor `#` dalam satu halaman panjang. Bottom nav tidak punya state aktif; sidebar menandai aktif lewat `:target` yang salah saat scroll manual. | Pilihan A (disarankan): route terpisah `/w/[id]` (ringkasan), `/w/[id]/transactions`, `/w/[id]/accounts`, memakai RPC baca yang sudah ada dan pola `verifiedSession` + `financeReader` yang sama, dengan `aria-current="page"`. Pilihan B: tetap satu halaman, state aktif dari IntersectionObserver. Pilih A kecuali ada alasan kuat; catat di laporan. |
| P1-6 | Kontrol bulan: `<input type="month">` native + tombol terpisah **"View month"** (GET form). Tidak ada panah bulan sebelum/sesudah. | Komponen bulan: tombol ‹ › + label "Desember 2026" yang membuka picker, navigasi lewat link `?month=`. Bulan depan dinonaktifkan bila di masa depan (aturan: masa depan tidak tersedia). Hapus "View month". |
| P1-7 | Donut: palet 4 warna diulang untuk 7 kategori (biru, pink, biru, pink); Tagihan dan Belanja Bulanan tidak bisa dibedakan. Tabel kategori tidak diurutkan dan tanpa persentase. | Palet kategorikal 8 warna yang lolos kontras, diurutkan dari terbesar. Tabel: urut nominal turun, kolom %, bar mini horizontal. Pertimbangkan bar horizontal menggantikan donut di mobile. Tabel eksak tetap ada (aturan aksesibilitas). Hover/focus segmen menyorot baris tabel. |
| P1-8 | Halaman sign-in: separuh kiri gradient kosong dengan "Warm Ledger" dan dua kalimat. Sign-up memakai layout yang sama sekali berbeda (kartu tengah polos). Tidak ada tombol tampilkan password atau petunjuk "min. 8 karakter". `<p role="status">` kosong membuat jarak aneh. | Satu layout auth bersama untuk sign-in dan sign-up. Panel kiri memakai `welcome-together.webp` sebagai hero (sudah dioptimasi, tercatat "Reserved: welcome"). Toggle tampilkan password (ikon mata, label aksesibel). Hint panjang password di sign-up. Status hanya dirender saat ada pesan. Google tetap outline, email tetap aksi utama. |
| P1-9 | Halaman `/workspaces`: satu kartu kecil sendirian di kiri; "Personal / Personal · Private to you" berulang; panel "Pending invitations" kosong selalu tampil; undangan memakai **UUID mentah** dan instruksi panjang. | Kartu workspace lebih kaya: ilustrasi, ringkasan aman (nama, jenis, jumlah anggota; tanpa nominal kecuali dari RPC yang memang mengembalikannya). Sembunyikan panel undangan saat kosong; tampilkan badge bila ada. UUID diberi tombol salin + tampilan monospace terpotong + penjelasan satu kalimat. Alur undang tetap tanpa direktori pengguna (aturan produk). |

#### P2: polish, konsistensi, karakter

| # | Temuan | Perbaikan |
|---|---|---|
| P2-1 | Copy datar/generik: "Your month, in focus.", "The latest in your ledger", "Reserved Rp0" di setiap akun, footer "Private to you · IDR · Asia/Jakarta", sidebar "Your finances, one workspace at a time." | Sapaan kontekstual ("Selamat pagi, Cuthbert" dari bagian lokal email atau nama, tanpa data baru), insight satu kalimat dari angka yang sudah ada ("Pengeluaran terbesar: Belanja Bulanan, 40%"). Sembunyikan "Reserved" bila nol. Konteks privasi cukup satu badge kecil di topbar. |
| P2-2 | Kartu akun: tanpa ikon jenis (cash/bank/e-wallet/savings), tanpa total saldo semua akun di satu tempat (total = closing cash yang sudah ada). | Ikon per jenis, nominal tabular, total di header panel. Saldo negatif: badge peringatan, bukan teks merah panjang. |
| P2-3 | Empty/loading/error/404 polos: loading = kotak "Loading workspace" + satu skeleton; error = teks; 404 tanpa ilustrasi atau shell. | Skeleton berbentuk layout sebenarnya (ringkasan, daftar), shimmer halus (dimatikan saat reduced-motion). Error dan 404 memakai `EmptyState` + ilustrasi (`comfort-the-cat.svg`, `cat-at-rest.svg`) + aksi jelas. Bedakan tetap: nol, belum diatur, kosong, loading, stale, ditolak, gagal. |
| P2-4 | Ilustrasi tak terpakai di app live: `welcome-together`, `walking-together`, `care-for-the-cat`, `comfort-the-cat`, `cat-at-rest`, `small-high-five`, `empty-wallet`. | Petakan: welcome → auth; small-high-five → toast/sukses transaksi pertama bulan ini; comfort-the-cat → error; cat-at-rest → privacy curtain/404; walking-together → workspace shared; empty-wallet → akun kosong/saldo nol. Perbarui kolom `use` di `public/illustrations/inventory.json`. Ilustrasi tetap sekunder terhadap angka. |
| P2-5 | Topbar: hanya email mentah + tombol Sign out besar (mobile). Tidak ada avatar/menu akun. | Avatar inisial + `DropdownMenu` (email, Kelola workspace, Keluar). Sign out tetap `form` dengan `data-session-action` dan `invalidateOtherWindows`. |
| P2-6 | Tombol "Add category" duduk di header panel transaksi, tidak berhubungan dengan daftar. | Pindahkan ke halaman/section kategori atau ke dalam form transaksi saja. |
| P2-7 | Halaman sample (`/budgets`, `/goals`, `/settings`) bisa dibuka saat login dan menampilkan "Cuthbert / Demo", data Nov 2026 palsu, dan shell berbeda; link "Explore separate sample budgets" muncul di halaman error live. | Tandai jelas sebagai pratinjau (banner) atau sembunyikan dari pengguna login. Jangan campur data sample dengan data live dalam satu pandangan. |
| P2-8 | `html lang="en"`, metadata Inggris. | Ikuti G1. |

### 5. Arah desain

Nama arah tetap **Warm Ledger**: buku kas yang hangat dan rapi, bukan dashboard korporat atau aplikasi
crypto. Palet sky blue + putih + hot pink dipertahankan (keputusan pemilik), dirapikan jadi sistem.

**Token** (`:root` + `@theme inline`, satu sumber kebenaran; hapus palet forest/navy lama dan hex liar):
- Surface: `--canvas` (sky-50), `--surface` (putih), `--surface-sunken`, `--surface-raised`.
- Ink: `--ink`, `--ink-muted`, `--ink-subtle`. Garis: `--line`, `--line-strong` (kontrol).
- Aksi: `--action` (pink, aksi utama saja), `--action-hover`, `--focus`.
- Makna uang: `--money-in`, `--money-out`, `--money-transfer`, `--warning`, `--danger`. Jangan
  memakai warna sebagai satu-satunya penanda; selalu ada tanda +/− atau ikon.
- Radius: 8 / 12 / 16 / pill. Shadow: 2 tingkat lembut berbasis ink sky (bukan hitam).
- Spacing: skala 4px; ritme panel 24px desktop, 16px mobile.
- Kategori: 8 warna kategorikal; uji kontras terhadap putih dan teks.

**Tipografi** via `next/font` (self-hosted saat build, tanpa request runtime ke pihak ketiga):
- Sans UI + angka: satu keluarga dengan tabular figures yang bagus (mis. Plus Jakarta Sans, Inter,
  atau Geist). Pilih satu, jelaskan alasannya.
- Display untuk heading besar saja: serif hangat yang lebih modern dari Georgia (mis. Fraunces /
  Instrument Serif) atau tanpa serif sama sekali. Jangan lebih dari dua keluarga.
- Skala: 12/14/16/20/24/32/40. Nominal hero 40px desktop / 32px mobile, `tabular-nums`.

**Motion** (CSS dulu; `tw-animate-css` jika G4 disetujui):
- Durasi 120–240ms, easing `cubic-bezier(.2,.8,.2,1)`. Dialog: fade + scale 0.98→1; mobile sheet:
  slide-up. Overlay fade. Toast: slide + fade.
- Baris baru setelah simpan: highlight singkat. Hover baris/kartu: elevasi halus.
- Skeleton shimmer. Pergantian bulan: crossfade konten.
- **Jangan** animasi angka berjalan (count-up) pada saldo: angka eksak harus langsung benar.
- `prefers-reduced-motion: reduce` mematikan semua transform/animasi; opacity instan.

**Komponen**: pakai shadcn yang ada (`Button`, `Dialog`, `Select`, `DropdownMenu`, `Input`,
`Label`, `Skeleton`). Tambah primitive shadcn hanya bila dipakai sekarang (mis. `Sheet` untuk mobile
detail, `Tooltip`). Ikuti pola file `src/components/ui/*` yang ada. `PortalContainer` /
`PortalConcealed` wajib dipakai oleh portal baru (toast, sheet, tooltip) agar tetap tersembunyi saat
`PrivateView` menyembunyikan konten.

### 6. Rencana kerja (urutan)

Kerjakan per fase. Setelah tiap fase: lint, typecheck, unit, build, dan E2E terkait hijau sebelum lanjut.

1. **Fondasi**: token, font, motion dasar, reduced-motion. Bersihkan `globals.css`: buang selector
   prototype yang mati, palet lama, `!important` yang tidak perlu; pindahkan gaya komponen ke kelas
   Tailwind di komponen bila itu pola yang ada. Jangan mengubah tampilan halaman prototype lebih dari
   yang perlu agar tidak rusak.
2. **P0-1 … P0-5**.
3. **Form transaksi + toast** (P1-1, P1-2).
4. **Daftar transaksi + mobile** (P1-3, P1-4).
5. **Navigasi + bulan** (P1-5, P1-6).
6. **Overview** (P1-7, P2-1, P2-2).
7. **Auth + workspaces** (P1-8, P1-9, P2-5).
8. **State & ilustrasi** (P2-3, P2-4, P2-6, P2-7, P2-8).
9. **Copy pass** sesuai G1: kumpulkan string dalam objek copy sederhana per fitur hanya bila G1 = dua
   bahasa; untuk satu bahasa cukup tulis langsung.

### 7. Acceptance criteria

- Tidak ada teks "Supabase", "database", "RPC", "UUID", "Asia/Jakarta", "signed", "operation" di UI
  pengguna (kecuali UUID undangan dengan label yang manusiawi). Cek dengan `rg` pada `src/`.
- Format nominal identik di input dan tampilan.
- Tambah transaksi dari klik pertama sampai toast: ≤ 4 interaksi untuk expense biasa (buka, ketik
  nominal, pilih kategori, simpan). Ukur dan laporkan.
- Mobile 390px: tombol tambah selalu terlihat; baris transaksi ≤ 64px; tidak ada horizontal scroll
  di 320, 390, 768, 1024, 1440.
- Privacy curtain tampil bermerek, dan semua tes privasi E2E lama tetap lulus (draft concealed,
  identitas ganti membuang draft, portal tersembunyi, retry access).
- Tombol destruktif berwarna danger dan berbeda dari aksi utama.
- Kontras WCAG 2.2 AA untuk teks dan kontrol; focus ring terlihat di semua elemen interaktif;
  target sentuh ≥ 44px; semua ikon-only button punya nama aksesibel; chart punya tabel eksak.
- Reduced-motion: tidak ada transform/animasi.
- Tidak ada perubahan pada `supabase/`, `src/lib/supabase/*`, `src/features/transactions/write.ts`
  (kecuali string pesan), `validation.ts` (kecuali string pesan), dan semantik `actions.ts`.

### 8. Verifikasi

Baca `package.json` dulu; jangan klaim script yang tidak ada lulus. Di Windows pakai `npm.cmd`.

```powershell
npm.cmd run lint
npm.cmd run typecheck
npm.cmd test
npm.cmd run test:db
npm.cmd run build
npm.cmd run test:e2e
node tests/e2e/branding.mjs
```

- E2E butuh Playwright eksternal (`PLAYWRIGHT_MODULE`, `CHROME_PATH`), lihat `agent.md` §9.
  Pasang `playwright-core` sementara di folder scratch, **bukan** dependency proyek.
- Tes E2E mencari teks/role persis ("Add transaction", "Save", "Done", "Your accounts",
  "Personal · Private to you", "Delete / void transaction", "Confirm void", "View month",
  "The latest in your ledger", dll. — total ±40 selector di `tests/e2e/transactions.mjs` dan
  `branding.mjs`). Saat copy berubah, perbarui selector **dan** pertahankan asersi perilakunya.
  Jangan menghapus asersi agar tes hijau.
- Ambil screenshot sebelum/sesudah di 320/390/768/1024/1440 (data sintetis saja) ke `test-results/`
  dan sebutkan di laporan.
- Uji keyboard: Tab melalui shell, buka/tutup dialog, pilih chip kategori, menu baris, Escape.

### 9. Dokumentasi dan laporan

- Perbarui `docs/DESIGN_SYSTEM.md` dengan bagian baru bertanggal yang menyatakan sistem aktif
  (token, font, motion) dan bahwa larangan motion lama digantikan brief ini.
- Perbarui `agent.md`: snapshot status (Frontend, Desain) + entri log sesi sesuai formatnya.
- Laporan akhir (ringkas, Bahasa Indonesia): apa yang berubah per fase, bukti command + hasil,
  screenshot, jawaban gate yang dipakai, usulan yang butuh SQL (mis. urutan terbaru di atas), cek
  yang dilewati, risiko tersisa. Jangan mencentang ROADMAP.
