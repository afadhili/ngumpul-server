-- Rujukan SQL untuk tabel baru (premium_subscription, board, board_op).
-- Cara resmi: jalankan `pnpm db:generate` lalu `pnpm db:migrate`; Drizzle membuat folder migrasi
-- dan snapshot dari src/db/schema/features.ts. Berkas ini hanya untuk dibandingkan atau dijalankan manual.

CREATE TABLE "premium_subscription" (
	"user_id" text PRIMARY KEY,
	"plan" text DEFAULT 'premium' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"source" text DEFAULT 'manual' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	CONSTRAINT "premium_subscription_status_check" CHECK ("status" IN ('active','cancelled'))
);
ALTER TABLE "premium_subscription" ADD CONSTRAINT "premium_subscription_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;

CREATE TABLE "board" (
	"id" text PRIMARY KEY,
	"name" text NOT NULL,
	"created_by" text NOT NULL,
	"kind" text NOT NULL,
	"server_id" text,
	"background" text DEFAULT 'putih' NOT NULL,
	"access_mode" text NOT NULL,
	"access_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"participants" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"thumb" text DEFAULT '' NOT NULL,
	"rev" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "board_kind_check" CHECK ("kind" IN ('pribadi','grup')),
	CONSTRAINT "board_background_check" CHECK ("background" IN ('putih','kotak','titik','gelap')),
	CONSTRAINT "board_access_mode_check" CHECK ("access_mode" IN ('berdua','saya','semua','pilihan'))
);
CREATE INDEX "board_created_by_idx" ON "board" ("created_by","created_at");
ALTER TABLE "board" ADD CONSTRAINT "board_created_by_user_id_fkey" FOREIGN KEY ("created_by") REFERENCES "user"("id") ON DELETE CASCADE;

CREATE TABLE "board_op" (
	"seq" bigserial PRIMARY KEY,
	"board_id" text NOT NULL,
	"op_id" text NOT NULL,
	"user_id" text NOT NULL,
	"data" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX "board_op_board_op_unique" ON "board_op" ("board_id","op_id");
CREATE INDEX "board_op_board_seq_idx" ON "board_op" ("board_id","seq");
ALTER TABLE "board_op" ADD CONSTRAINT "board_op_board_id_board_id_fkey" FOREIGN KEY ("board_id") REFERENCES "board"("id") ON DELETE CASCADE;
ALTER TABLE "board_op" ADD CONSTRAINT "board_op_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;
