# Catatan: premium, tema string, dan papan gambar

Berkas baru:
- `src/controllers/premium.controller.ts`, `src/services/premium.service.ts`, `src/lib/premium-themes.ts`
- `src/controllers/board.controller.ts`, `src/services/board.service.ts`, `src/services/board-socket.service.ts`
- Tabel baru di `src/db/schema/features.ts`: `premium_subscription`, `board`, `board_op`

Berkas yang diubah:
- `src/routes/api.routes.ts` (rute `/premium*` dan `/boards*`)
- `src/controllers/user-preference.controller.ts` (`theme` jadi id string, tema premium dijaga `403 premium_required`)
- `src/controllers/pin.controller.ts`, `src/routes/server.routes.ts` (batas sematan 3 gratis dan 5 premium, `409 pin_limit`)
- `src/openapi/schemas.ts` (skema `theme`)
- `src/controllers/websocket.controller.ts` (cabang `/ws/board`), `src/server.ts` (teks log)
- `ENDPOINT.md`, `.env.example`

Langkah setelah menempel:
1. `pnpm db:generate` lalu `pnpm db:migrate` (rujukan SQL: `catatan/migrasi-premium-papan.sql`).
2. `pnpm build` dan `pnpm check:rpc` untuk memastikan tipe aman.
3. Coba dari frontend: tombol API > Backend lokal, buat papan dari chat dan grup.

Belum dikerjakan:
- Siaran papan antar instans server (sekarang hanya satu proses).
- Daftar tema premium harus dijaga sama dengan frontend (`assets/js/tema/theme.js`).
