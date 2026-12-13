# Shared hanya-pantau dengan akun terlihat — spesifikasi

**Status:** disetujui 2026-12-13: pemilik (Cuthbert) "pakai usulmu", lalu Valen setuju
(dikonfirmasi pemilik di chat). Implementasi **lokal** diotorisasi lewat brief coding-agent
pemilik 2026-12-13: migration 005 sebagai file, RPC, UI, tes dan perubahan dokumen §9.
Tetap tidak diotorisasi: menjalankan migration di Supabase hosted (dilakukan pemilik manual),
konfigurasi hosted, deploy, push dan penghapusan data finansial.

Keputusan tercatat: [DECISIONS D-SV](DECISIONS.md#2026-12-13--shared-hanya-pantau-akun-terlihat-usulan).
Dokumen ini menutup **O01** untuk launch (lihat §9). **Implementasi lokal 2026-12-13:** migration 005, RPC, UI dan tes selesai; belum diterapkan di hosted.

**Catatan label UI (2026-12-13, remediation slice 1 / E1):** UI memakai bahasa Inggris secara konsisten. Label yang dikutip di spesifikasi ini tampil sebagai: "Show to partner" (Tampilkan ke partner), "Split across accounts" (Pecah ke beberapa akun), "Moved out" (Pindah keluar), "Correction" (Koreksi), "Only accounts marked visible" (Hanya akun yang ditandai terlihat), "No accounts shown yet. Mark accounts as visible in your personal workspace." (kosong), undangan: "Your partner sees only the accounts each of you marks as visible." Maknanya tidak berubah. Pilihan bahasa final tetap O08; tanpa i18n.

## 1. Masalah

Pemilik mengira workspace shared menampilkan uang personal dia dan partner.
Implementasi sekarang memperlakukan shared sebagai buku ketiga yang terpisah
(R20, R34): uangnya hanya dari saldo awal akun shared, tanpa transfer dari personal.
Menggabungkan seluruh personal (opsi "gabung semua") menghapus privasi, jadi ditolak.

## 2. Model baru dalam satu paragraf

Setiap orang mencatat **semua** transaksi di workspace personalnya sendiri. Setiap
akun personal punya satu pengaturan: **Show to partner** (Tampilkan ke partner; default mati). Workspace
shared tidak lagi menyimpan transaksi. Isinya hanya halaman **pantau** yang menampilkan
akun-akun yang ditandai terlihat milik setiap anggota aktif, lengkap dengan
transaksinya, plus total gabungan khusus akun terlihat. Akun lain tidak pernah
keluar dari database ke partner.

## 3. Contoh pemakaian

Gaji 7.400.000 masuk. Di form income, Cuthbert memilih **Split across accounts** (Pecah ke beberapa akun):
4.000.000 ke **Tabungan** (privat) dan 3.400.000 ke **Dompet Harian** (terlihat).
Jajan dan makan dibayar dari Dompet Harian, jadi Valen melihatnya. Kalau Dompet
Harian habis, Cuthbert transfer dari Tabungan. Valen hanya melihat
"Top-up +100.000", tanpa nama akun asal dan tanpa saldo Tabungan.

## 4. Aturan (pengganti R20/R34/R35/R36 untuk shared)

| ID | Aturan |
|---|---|
| SV1 | Akun milik satu workspace personal. Flag `visible_to_partner` hanya ada di akun personal, default `false`, diubah hanya oleh pemilik akun. |
| SV2 | Workspace shared **read-only**: semua RPC tulis finansial (`save_transaction`, `void_transaction`, `save_financial_record`, `allocate_goal`, `archive_goal`) menolak workspace `kind='shared'` dengan `42501`. Undangan dan penerimaan undangan tetap berjalan. |
| SV3 | Partner = anggota aktif lain di workspace shared yang sama. Tanpa membership aktif bersama, partner tidak melihat apa pun. Pencabutan membership langsung menutup akses dua arah. |
| SV4 | Partner melihat untuk akun terlihat: nama dan jenis akun, saldo awal dan tanggalnya, saldo penutup, serta setiap transaksi yang punya posting di akun itu: jenis, nominal, tanggal, kategori (nama), deskripsi, status void. |
| SV5 | Partner **tidak pernah** melihat: akun privat (nama, id, saldo), transaksi yang hanya menyentuh akun privat, sisi privat dari transfer, total income sebelum dipecah, catatan audit personal, anggaran dan goal personal. |
| SV6 | Transfer privat → terlihat tampil sebagai **Top-up** (dana masuk). Terlihat → privat tampil sebagai **Moved out** (Pindah keluar). Antar dua akun terlihat milik orang yang sama tampil sebagai transfer internal. Transfer tidak dihitung income atau pengeluaran (D05 tetap). |
| SV7 | Mematikan flag menyembunyikan **seluruh riwayat** akun itu dari partner seketika, bukan hanya transaksi berikutnya. Menyalakan kembali menampilkan seluruh riwayat lagi. Perubahan flag diaudit di workspace personal. |
| SV8 | Laporan personal tidak berubah: income, pengeluaran dan saldo personal tetap menghitung semua akun, terlihat maupun privat. |
| SV9 | Total di halaman pantau hanya dari akun terlihat. Tidak ada angka yang menggabungkan akun privat siapa pun. Label wajib: "Only accounts marked visible" (lihat catatan label UI). |
| SV10 | Income pecah = satu operasi atomik dan idempoten yang membuat N transaksi income (N 2–5) di akun berbeda dalam workspace personal yang sama, dengan tanggal, kategori dan deskripsi sama. Jumlah bagian = total yang diketik. Gagal satu, gagal semua. Hasilnya tetap N transaksi biasa yang bisa diedit atau di-void sendiri-sendiri. |
| SV11 | Data finansial lama di workspace shared (akun/transaksi yang sudah dibuat) **diarsipkan, tidak dihapus**: tidak lagi dibaca halaman pantau dan tidak bisa ditulis. Reset dummy tetap lewat SQL manual pemilik. |
| SV12 | Uang tetap bigint, integer string lintas JSON. Bulan ditentukan dari `economic_date` Asia/Jakarta. |

## 5. Rumus halaman pantau (per anggota, lalu gabungan)

Untuk bulan terpilih M dan himpunan akun terlihat milik anggota:

- **Saldo penutup** = Σ saldo awal + Σ posting sampai akhir M (hari ini untuk bulan berjalan). Void dikecualikan.
- **Dana masuk** = income + top-up (SV6) dalam M. Ditampilkan terpisah: "Income" dan "Top-up".
- **Pengeluaran kotor**, **refund**, **pengeluaran bersih** = rumus DOMAIN_RULES yang sama, dibatasi pada posting di akun terlihat.
- **Moved out** (Pindah keluar) ditampilkan sebagai baris sendiri, bukan pengeluaran.
- **Kategori gabungan**: dikelompokkan per nama kategori yang di-trim, tidak peka huruf besar/kecil ("Makan" milik Cuthbert dan "makan" milik Valen jadi satu baris). Per anggota tetap ditampilkan terpisah.
- **Gabungan** = jumlah per-anggota. Satu transaksi hanya punya satu pemilik, jadi tidak ada dobel.

Koreksi (`correction`) di akun terlihat ditampilkan sebagai baris "Correction", bukan income atau pengeluaran.

## 6. Perubahan teknis (untuk implementasi nanti)

**Migration 005** (dijalankan pemilik manual di SQL Editor, seperti 004):

1. `alter table ledger.accounts add column visible_to_partner boolean not null default false`, plus check: hanya `true` bila workspace akun `kind='personal'` (lewat trigger, karena check tidak bisa membaca tabel lain).
2. `save_financial_record` untuk entity `account`: terima `visible_to_partner`. Ditolak di workspace shared. Ikut versi optimistik dan audit yang sudah ada.
3. Guard read-only: satu pemeriksaan di `ledger.begin_operation` (semua RPC tulis lewat sini) bahwa workspace bukan `shared`.
4. RPC baru `public.save_split_income(w uuid, op uuid, p jsonb)`: validasi SV10 lalu sisipkan N transaksi income dan posting dalam satu transaksi database, dengan satu `operation_id` dan audit per transaksi.
5. RPC baru `public.read_shared_view(w uuid, month_start date)` (`security definer`, `search_path=''`):
   - caller harus anggota aktif `w` dan `w.kind='shared'`, selain itu `42501`;
   - untuk setiap anggota aktif, ambil workspace personalnya, lalu akun dengan `visible_to_partner` dan transaksi yang punya posting di akun itu;
   - kembalikan JSON terkurasi: tanpa id akun privat, tanpa id workspace personal, dengan sisi transfer privat diganti label SV6;
   - **tidak ada** perluasan RLS di tabel `ledger`. Akses partner hanya lewat RPC ini.
6. `list_workspaces` / `read_workspace_overview` tidak berubah untuk personal. Untuk shared, UI memakai `read_shared_view`.

**UI:**

- Form akun: toggle **Show to partner** dengan penjelasan SV4/SV7 sebelum disimpan.
- Daftar akun personal: ikon 👁/🔒 per akun.
- Form income: tombol **Split across accounts** (Pecah ke beberapa akun) (2–5 baris akun + nominal, sisa dihitung, tidak bisa simpan bila jumlah ≠ total).
- Halaman shared: tanpa tombol tambah dan tanpa FAB. Isinya ringkasan gabungan, donut kategori gabungan dengan tabel eksak, lalu bagian per anggota (saldo per akun terlihat dan transaksi terbaru). Kosong: "No accounts shown yet. Mark accounts as visible in your personal workspace."
- Teks undangan diganti: "Partner hanya melihat akun yang masing-masing tandai terlihat."

## 7. Fixture acceptance (deterministik)

Desember 2026, semua akun dibuka 1 Des.

**Cuthbert:** Tabungan (privat, awal 0), Dompet Harian (terlihat, awal 0)
1. 1 Des income Gaji pecah: 4.000.000 Tabungan + 3.400.000 Harian
2. 2 Des expense Makan 50.000 dari Harian
3. 5 Des expense Transport 20.000 dari Harian
4. 6 Des expense Hadiah 600.000 dari Tabungan
5. 7 Des transfer Tabungan → Harian 100.000
6. 8 Des refund Makan 10.000 ke Harian

**Valen:** Harian V (terlihat, awal 1.000.000), Rahasia (privat, awal 0)
1. 3 Des expense makan 200.000 dari Harian V
2. 4 Des income 5.000.000 ke Rahasia

**Halaman pantau yang diharapkan:**

| | Cuthbert | Valen | Gabungan |
|---|---|---|---|
| Saldo penutup akun terlihat | 3.440.000 | 800.000 | 4.240.000 |
| Income | 3.400.000 | 0 | 3.400.000 |
| Top-up | 100.000 | 0 | 100.000 |
| Pengeluaran kotor | 70.000 | 200.000 | 270.000 |
| Refund | 10.000 | 0 | 10.000 |
| Pengeluaran bersih | 60.000 | 200.000 | 260.000 |
| Kategori Makan (gabungan) | | | 240.000 |
| Kategori Transport (gabungan) | | | 20.000 |

**Tidak boleh muncul di mana pun pada respons `read_shared_view`:** "Tabungan",
"Hadiah", 600.000, saldo Tabungan 3.300.000, bagian privat 4.000.000, total gaji
7.400.000, "Rahasia", 5.000.000, id akun privat, id operasi.

**Laporan personal Cuthbert tetap:** income 7.400.000; pengeluaran bersih 660.000;
saldo total 6.740.000.

## 8. Tes wajib

- Database (PGlite dan role `authenticated` asli): fixture §7 tepat; respons tidak memuat nilai terlarang; non-anggota dan anggota yang dicabut ditolak `42501`; panggilan RPC langsung dengan id workspace personal partner ditolak; semua RPC tulis ditolak di workspace shared; flag mati menyembunyikan riwayat seketika; split income atomik (satu bagian invalid → nol baris), idempoten (retry op sama tidak menggandakan) dan jumlah harus sama dengan total; trigger menolak `visible_to_partner=true` di akun workspace shared.
- Unit: validasi form split (jumlah, 2–5 bagian, format rupiah).
- Browser: dua sesi identitas terpisah; toggle akun lalu partner melihat atau berhenti melihat; halaman shared tanpa kontrol tambah; 320px tanpa scroll horizontal.

## 9. Dokumen yang diubah saat implementasi disetujui

- `AGENTS.md`: aturan "No automatic personal/shared mirroring or combined totals" diganti dengan rujukan ke SV1–SV12.
- `DOMAIN_RULES.md`: R20, R34, R35, R36 diberi catatan supersede, rumus §5 ditambahkan.
- `PRODUCT.md`: P03, P12, J05 dan "No combined Personal + Shared total" diperbarui.
- `DECISIONS.md`: D-SV dari usulan menjadi diterima; O01 diberi disposisi "launch: tanpa reimburse/utang; uang rumah dipantau lewat akun terlihat".
- `DATABASE.md`, `AUTH_WORKSPACES.md`, `ROADMAP.md` (catatan M09), `agent.md`.

## 10. Di luar scope

Patungan, utang-piutang dan reimburse; anggaran atau goal bersama; menyembunyikan
deskripsi per transaksi; lebih dari dua anggota; pindah akun antar orang; notifikasi
ke partner; ekspor.
