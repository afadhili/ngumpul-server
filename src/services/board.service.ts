import { eq } from "drizzle-orm";
import { db } from "../db/index";
import { board } from "../db/schema/features";

export type BoardRow = typeof board.$inferSelect;

export const BOARD_BACKGROUNDS = ["putih", "kotak", "titik", "gelap"] as const;
export const BOARD_KINDS = ["pribadi", "grup"] as const;
export const PRIVATE_ACCESS = ["berdua", "saya"] as const;
export const GROUP_ACCESS = ["semua", "pilihan"] as const;

export function stringIds(value: unknown, max = 200): string[] {
    if (!Array.isArray(value)) return [];
    const out = new Set<string>();
    for (const item of value) {
        if (typeof item === "string" && item.length > 0 && item.length <= 128) out.add(item);
        if (out.size >= max) break;
    }
    return [...out];
}

export function boardParticipants(row: BoardRow) {
    return stringIds(row.participants);
}

export function canViewBoard(row: BoardRow, userId: string) {
    return row.createdBy === userId || boardParticipants(row).includes(userId);
}

/** Pembuat selalu boleh menggambar; peserta lain mengikuti mode akses papan. */
export function canDrawBoard(row: BoardRow, userId: string) {
    if (!canViewBoard(row, userId)) return false;
    if (row.createdBy === userId) return true;
    switch (row.accessMode) {
        case "berdua":
        case "semua":
            return true;
        case "pilihan":
            return stringIds(row.accessIds).includes(userId);
        default:
            return false;
    }
}

export function toPublicBoard(row: BoardRow) {
    return {
        id: row.id,
        nama: row.name,
        pembuat: row.createdBy,
        jenis: row.kind,
        peserta: boardParticipants(row),
        akses: { mode: row.accessMode, ids: stringIds(row.accessIds) },
        latar: row.background,
        dibuat: row.createdAt.getTime(),
        rev: row.rev,
        thumb: row.thumb,
    };
}

export async function loadBoard(id: string) {
    const [row] = await db.select().from(board).where(eq(board.id, id)).limit(1);
    return row;
}
