# Running Status

PWA (React, TypeScript, Vite, Firestore) untuk memantau dan mengubah status 56 unit Urea 1B: `RUNNING`, `STANDBY`, `IGNORE`.

## Perintah
- `npm install --legacy-peer-deps` (sama dengan CI, tanpa opsi ini install gagal).
- `npm run dev`, `npm run lint` (cek tipe), `npm run build`.
- Tanpa variabel `VITE_FIREBASE_*`, app berjalan dengan data lokal. Aman untuk development.

## Rilis
- Push ke `main` langsung men-deploy ke GitHub Pages dan dipakai operator. Kerjakan di branch, dan merge hanya setelah pemilik setuju.
- `Major` perubahan besar, `Minor` fitur, `Patch` perbaikan bug.
- Samakan versi di `APP_VERSION` (`src/data/urea1bEquipments.ts`), `package.json`, `README.md`, `CHANGELOG.md`, dan `src/data/changelog.ts`.

## Data
- Statusnya dibaca ekstensi TPM Smart Checklist (`crocolatozz/tpm-smart-checklist`) untuk mengisi checklist, jadi status yang salah membuat checklist salah. Perubahan format `equipments` (`tag`, `status`, `updatedAt`) harus cocok di kedua repo.
- Daftar unit harus sama dengan `equipment-db.js` di repo ekstensi.
- Firestore rules hanya menerima 56 unit terdaftar (fungsi `unitTerdaftar()`), field `tag`, `status`, `updatedAt`, dan maksimal 50 kata kunci per daftar. Unit baru wajib ditambahkan di 3 tempat: rules, `src/data/urea1bEquipments.ts`, dan `equipment-db.js` di repo ekstensi.
- Rules dipasang manual oleh pemilik di Firebase Console dan dipakai bersama app lain (DILOC, Kas Grup C, myShift). Selalu minta isi rules terbaru, ubah hanya blok `equipments` dan `config`, dan jangan simpan rules lengkap di repo publik ini.
- Jangan menulis status tanpa aksi pengguna. Seeder otomatis dihapus di v1.4.1 karena koneksi gagal terbaca sebagai database kosong, lalu semua unit tertulis `RUNNING`.
- Jangan menulis ke Firestore asli saat test.
- Tanpa akun login, sesuai keputusan pemilik.

## Aturan kerja
- Bahasa Indonesia yang singkat, kritis, dan santai, dengan emoji seperlunya di chat.
- Nilai dulu risiko bug, race condition, layout di HP sempit, dan regresi sebelum menyusun rencana.
- Kumpulkan dan sepakati daftar revisi sebelum mengerjakan. Konfirmasi dulu untuk pekerjaan besar.
- Jangan mengubah konfigurasi Firebase, `.github/workflows/*.yml`, atau fitur inti kecuali diminta.
- Footer: `©2026 — Developed by FIKRI`, tanpa nomor versi.
