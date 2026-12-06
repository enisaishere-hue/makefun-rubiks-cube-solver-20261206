# Laporan verifikasi — Rubik's Cube solver, run 20261206 (build-only)

Tanggal build: 5 Desember 2026 (kompetisi belum buka; repo & submit DILARANG sampai 6 Des 07:00 WIB).
Entry final: `main.ts` (610 baris, 24.019 byte) + `LICENSE` (starter, MIT) di folder ini.
Repo lama `makefun-rubiks*` dan semua repo entry lain TIDAK disentuh.

## Hasil akhir (practice set, kit scorer resmi)

| Kubus | Par | Langkah | Poin |
|-------|-----|---------|------|
| i001 | 16 | 19 | 767.313 |
| i002 | 14 | 20 | 592.000 |
| i003 | 15 | 20 | 650.000 |
| i004 | 14 | 19 | 634.349 |
| i005 | 16 | 19 | 767.313 |
| i006 | 14 | 19 | 634.349 |
| i007 | 16 | 20 | 712.000 |
| i008 | 15 | 19 | 698.615 |
| i009 | 15 | 20 | 650.000 |
| i010 | 15 | 16 | 903.125 |

- **Skor practice: 700.906 / 1.000.000 — passed=1, answered 10/10, semua terselesaikan.**
- Rata-rata panjang solusi: 19,1 langkah.
- Baseline penyelenggara (two-phase 1.0.0, solusi pertama ≤22) di set yang sama: **585.405** → entry ini mengalahkan baseline **+115.501 poin**.
- Catatan: set practice run ini BERBEDA dari run 29 Nov (draw berbeda), jadi skor 740.829 v4 lama di run itu bukan patokan apel-ke-apel.

## Waktu (single-core, `taskset -c 0`, VM ini)

| Pengukuran | Waktu |
|-----------|-------|
| Run 1 (verifikasi akhir) | 15,6 dtk wall / 7,7 dtk CPU |
| Run 2 (verifikasi akhir) | 9,7 dtk wall / 7,0 dtk CPU |
| grade-local exec 1 | 7,6 dtk dari budget 60 dtk |
| grade-local exec 2 | 13,2 dtk dari budget 60 dtk (22%, "inside a third") |

Waktu wall berfluktuasi dengan beban VM (CPU stabil ~7 dtk). Jauh di bawah batas grader 60 dtk; margin ~4–8x. Node budget total 110M node (~11M node/detik).

## Verifikasi yang dijalankan (semua lolos)

1. **Kit scorer resmi** pada practice set → 700.906, passed=1 (di atas).
2. **Determinisme**: dua run lokal byte-identik (`diff -r` bersih); grade-local "L1 regrade reproduced byte for byte".
3. **grade-local** (`--driver process`): status finished, skor 700.906, ukuran entry 24.026 byte (1 file; LICENSE starter-identik dihitung 0), eligible ranked yes / prize yes.
4. **Kit check** (`check --kit . --repo <entry> --worktree`): PASS snapshot, license_osi (MIT), entrypoint (main.ts, node22), entry_size (25.084 byte ≤ 1 MiB). Satu-satunya FAIL adalah `competition_open` — wajar, kompetisi baru buka 6 Des 07:00 WIB. Item "at submission" (repo_public, repo_owner, repo_created_after_open, commit_in_repo, duplicate_snapshot) hanya bisa lolos saat submit dengan repo GitHub baru.
5. **Ukuran repo**: main.ts 24.019 + LICENSE 1.065 = 25.084 byte total (≤ 1.048.576).
6. **Konstruk terlarang**: tidak ada `Date`, `Math.random`, clock, network, atau baca env selain `MAKEFUN_INPUT_DIR` / `MAKEFUN_OUTPUT_DIR` (mekanisme resmi, sama seperti starter/baseline). Pencarian dibatasi node count, bukan waktu.
7. **Perilaku darurat**: bila satu kubus tak dapat solusi dari semua orientasi, ada fallback first-solution-only (+3M node); tidak pernah terpicu di practice set.

## Metode (ditulis dari nol di sesi ini)

- Two-phase Kociemba implementasi sendiri: koordinat twist (2187), flip (2048), FRtoBR (11880), URFtoDLF (20160), URtoDF-phase2 (20160), URtoUL/UBtoDF (1320); tabel pruning sliceTwist, sliceFlip, sliceURFtoDLFParity, sliceURtoDFParity dibangun saat runtime via BFS antrean (bukan tabel bawaan — repo hanya main.ts).
- Tabel gerak kubus (6 face turn) diturunkan dari geometri 3D di sesi ini (skrip `derive.mjs`), diverifikasi 300/300 urutan acak terhadap `cube.mjs` kit sebagai oracle; SEMUA tabel transisi + `combineU` + konsistensi pruning diverifikasi tanpa mismatch (`debug5.ts`).
- Pencarian: IDA* phase-1 + phase-2, budget node global 110M untuk 10 kubus (sisa budget didistribusikan ulang deterministik ke kubus berikut), dijalankan pada 6 orientasi (3 sumbu × kubus/invers), ambil solusi terpendek; berhenti dini bila ≤17 langkah.
- TIDAK menyalin baseline (`twophase.mjs`/`cube.mjs`) maupun kode entry 29 Nov — hanya dipelajari cara kerjanya.

## Dua bug yang ditemukan & diperbaiki saat build

1. **Koordinat slice kubus solved = 494, bukan 0** (encoding colex saya): BFS pruning phase-1 mulai dari state salah + cek daun `slice === 0` → pencarian tidak menemukan solusi apa pun. Perbaiki: BFS mulai dari indeks 494, cek daun `slice === 494`.
2. **Rotasi sumbu via string facelet memindahkan center** sehingga `fromFacelets` (yang mengukur orientasi terhadap U/D spasial) menghasilkan state salah → 6 dari 10 solusi tidak menyelesaikan kubus (skor 285.444). Perbaiki: rotasi posisi + relabel warna untuk mengembalikan center (`relabelRotate`), peta gerak dipertahankan. Setelah perbaikan: 10/10 terselesaikan, terverifikasi per-orientasi terhadap oracle kit (`debug4.ts`).

## Yang dicoba tapi DITOLAK (tercatat agar tidak diulang)

- Budget 220M node: skor IDENTIK 700.906 (pencarian jenuh di struktur ini; 110M sudah cukup).
- Tabel pruning gabungan (twist, flip) 4,48M entri: hanya +0–2 pada bound, build 7,8 detik — tidak sepadan, tidak dipakai.

## Yang masih harus dilakukan sesi submit (6 Des ≥07:00 WIB)

1. Buat repo GitHub BARU (setelah buka), `init` kit di repo kosong, salin `main.ts` + `LICENSE` (file ini), commit, push.
2. Tambah `.makefun/owner.json` bila perlu (klaim wallet) — lihat RULES.txt "Before you submit".
3. `check` ulang, lalu `submit` (transkrip TIDAK wajib untuk kompetisi ini).
4. Jangan submit ulang / rebuild entry household-budget; entry ini mandiri.

## File di folder kerja ini

- `main.ts` — solver final (SATU-SATUNYA file entry + LICENSE).
- `LICENSE` — MIT dari starter kit.
- `REPORT.md` — laporan ini.
- `derive.mjs` — skrip derivasi tabel gerak dari geometri 3D (build-time only).
- `debug1.ts`–`debug10.ts`, `test-*.ts` — harness debug/uji (bukan bagian entry).
- `out-run1/`, `out-run2/` — output dua run determinisme (byte-identik); `out-110m/`, `out-220m/` — run tuning budget; `out-60m*` — run awal (sebelum perbaikan rotasi, JANGAN dipakai).
