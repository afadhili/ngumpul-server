import { WebSocket } from "ws";
import { db } from "../db/index";
import { boardOp } from "../db/schema/features";
import { canDrawBoard, canViewBoard, type BoardRow } from "./board.service";

type Entry = { socket: WebSocket; userId: string; canDraw: boolean };

/**
 * Registri soket papan gambar di memori. Papan hanya disiarkan ke soket di proses ini,
 * jadi untuk lebih dari satu instans server perlu pub/sub (lihat redis-pubsub.ts).
 */
const boards = new Map<string, Set<Entry>>();

const MAX_OP_BYTES = 100_000;
const MAX_MESSAGES_PER_SECOND = 400;

function send(socket: WebSocket, payload: unknown) {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload));
}

export function broadcastBoard(boardId: string, payload: unknown, except?: WebSocket) {
    const entries = boards.get(boardId);
    if (!entries) return;
    const text = JSON.stringify(payload);
    for (const entry of entries) {
        if (entry.socket !== except && entry.socket.readyState === WebSocket.OPEN) entry.socket.send(text);
    }
}

/** Dipanggil setelah papan diubah: tutup soket yang tidak lagi boleh melihat, perbarui hak menggambar. */
export function refreshBoardAccess(row: BoardRow) {
    const entries = boards.get(row.id);
    if (!entries) return;
    for (const entry of entries) {
        if (!canViewBoard(row, entry.userId)) entry.socket.close(4003, "You no longer have access to this board");
        else entry.canDraw = canDrawBoard(row, entry.userId);
    }
}

export function closeBoardSockets(boardId: string) {
    for (const entry of boards.get(boardId) ?? []) entry.socket.close(4004, "Board deleted");
}

export function closeAllBoardSockets(code = 1001, reason = "Server shutting down") {
    for (const entries of boards.values()) for (const entry of entries) entry.socket.close(code, reason);
}

export async function storeBoardOp(row: BoardRow, userId: string, input: unknown) {
    if (typeof input !== "object" || input === null || Array.isArray(input)) return { error: "op must be an object" } as const;
    const op = { ...(input as Record<string, unknown>) };
    if (typeof op.id !== "string" || op.id.length === 0 || op.id.length > 64) return { error: "op.id is required (max 64 characters)" } as const;
    op.uid = userId;
    op.papan = row.id;
    if (JSON.stringify(op).length > MAX_OP_BYTES) return { error: "op is too large" } as const;
    const inserted = await db.insert(boardOp).values({ boardId: row.id, opId: op.id, userId, data: op })
        .onConflictDoNothing().returning({ seq: boardOp.seq });
    return { op, created: inserted.length > 0 } as const;
}

const RELAY_ONLY = new Set(["live", "live-batal", "kursor", "hadir", "pergi", "meta"]);
const NEEDS_DRAW = new Set(["op", "live", "live-batal", "meta"]);

export function attachBoardSocket(socket: WebSocket, userId: string, row: BoardRow) {
    const entry: Entry = { socket, userId, canDraw: canDrawBoard(row, userId) };
    let entries = boards.get(row.id);
    if (!entries) boards.set(row.id, entries = new Set());
    entries.add(entry);
    send(socket, { type: "connected", boardId: row.id, canDraw: entry.canDraw });

    let windowStart = Date.now();
    let count = 0;
    socket.on("message", raw => {
        const now = Date.now();
        if (now - windowStart > 1000) { windowStart = now; count = 0; }
        if (++count > MAX_MESSAGES_PER_SECOND) return;
        void handle(raw).catch(error => console.error("Unable to handle board message:", error));
    });
    socket.on("close", () => {
        entries!.delete(entry);
        if (entries!.size === 0 && boards.get(row.id) === entries) boards.delete(row.id);
        broadcastBoard(row.id, { k: "pergi", papan: row.id, uid: userId });
    });
    socket.on("error", error => console.error("Board WebSocket error:", error.message));

    async function handle(raw: import("ws").RawData) {
        let message: unknown;
        try { message = JSON.parse(raw.toString()); } catch { return send(socket, { k: "error", error: "Invalid JSON payload" }); }
        if (typeof message !== "object" || message === null || Array.isArray(message)) return;
        const body = message as Record<string, unknown>;
        const kind = typeof body.k === "string" ? body.k : "";
        if (NEEDS_DRAW.has(kind) && !entry.canDraw) return send(socket, { k: "error", error: "forbidden" });

        if (kind === "op") {
            const stored = await storeBoardOp(row, userId, body.op);
            if ("error" in stored) return send(socket, { k: "error", error: stored.error });
            if (stored.created) broadcastBoard(row.id, { k: "op", papan: row.id, op: stored.op }, socket);
            return;
        }
        if (RELAY_ONLY.has(kind)) {
            broadcastBoard(row.id, { ...body, k: kind, papan: row.id, uid: userId }, socket);
        }
    }
}
