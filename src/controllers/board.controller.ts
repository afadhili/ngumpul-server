import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import type { Context } from "hono";
import { db } from "../db/index";
import { board, boardOp } from "../db/schema/features";
import { canAccessDirectConversation } from "../lib/direct-conversation";
import { getSessionUserId } from "../lib/request-auth";
import {
    BOARD_BACKGROUNDS,
    BOARD_KINDS,
    GROUP_ACCESS,
    PRIVATE_ACCESS,
    canDrawBoard,
    canViewBoard,
    loadBoard,
    stringIds,
    toPublicBoard,
} from "../services/board.service";
import { broadcastBoard, closeBoardSockets, refreshBoardAccess, storeBoardOp } from "../services/board-socket.service";
import { getServerMemberIds } from "../services/server-event.service";

const BOARD_ID_PATTERN = /^pg_[a-z0-9]{6,40}$/;
const MAX_PARTICIPANTS = 100;
const MAX_THUMB_LENGTH = 300_000;
const OPS_PAGE_SIZE = 5000;

type Record_ = Record<string, unknown>;

async function readBody(c: Context): Promise<Record_ | null> {
    try {
        const body = await c.req.json();
        return typeof body === "object" && body !== null && !Array.isArray(body) ? body as Record_ : null;
    } catch {
        return null;
    }
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | null {
    return typeof value === "string" && (allowed as readonly string[]).includes(value) ? value as T : null;
}

export async function createBoard(c: Context) {
    const userId = await getSessionUserId(c);
    if (!userId) return c.json({ error: "Unauthorized" }, 401);
    const body = await readBody(c);
    if (!body) return c.json({ error: "Request body must be an object" }, 400);

    const kind = oneOf(body.jenis, BOARD_KINDS);
    if (!kind) return c.json({ error: "jenis must be pribadi or grup" }, 400);
    const background = body.latar === undefined ? "putih" : oneOf(body.latar, BOARD_BACKGROUNDS);
    if (!background) return c.json({ error: `latar must be one of ${BOARD_BACKGROUNDS.join(", ")}` }, 400);
    const name = typeof body.nama === "string" ? body.nama.trim() : "Papan gambar";
    if (name.length < 1 || name.length > 80) return c.json({ error: "nama must be 1-80 characters" }, 400);

    const access = typeof body.akses === "object" && body.akses !== null && !Array.isArray(body.akses)
        ? body.akses as Record_ : {};
    const allowedModes = kind === "pribadi" ? PRIVATE_ACCESS : GROUP_ACCESS;
    const accessMode = access.mode === undefined ? allowedModes[0] : oneOf(access.mode, allowedModes);
    if (!accessMode) return c.json({ error: `akses.mode must be one of ${allowedModes.join(", ")}` }, 400);

    const others = stringIds(body.peserta, MAX_PARTICIPANTS + 1).filter(id => id !== userId);
    if (others.length > MAX_PARTICIPANTS) return c.json({ error: `peserta must not exceed ${MAX_PARTICIPANTS}` }, 400);
    if (kind === "pribadi" && others.length !== 1) return c.json({ error: "Papan pribadi harus punya satu lawan chat" }, 400);
    if (kind === "grup" && others.length === 0) return c.json({ error: "Papan grup harus punya peserta" }, 400);

    // Peserta harus orang yang memang boleh dihubungi pembuat: teman, atau anggota server yang disebut.
    const serverId = typeof body.serverId === "string" && body.serverId.length <= 128 ? body.serverId : null;
    if (kind === "grup" && serverId) {
        const members = new Set(await getServerMemberIds(serverId));
        if (!members.has(userId) || others.some(id => !members.has(id))) {
            return c.json({ error: "Peserta harus anggota server yang sama" }, 403);
        }
    } else {
        const checks = await Promise.all(others.map(id => canAccessDirectConversation(userId, id)));
        if (checks.some(ok => !ok)) return c.json({ error: "Peserta harus teman kamu" }, 403);
    }

    const participants = [userId, ...others];
    const accessIds = stringIds(access.ids).filter(id => participants.includes(id));

    let id = typeof body.id === "string" && BOARD_ID_PATTERN.test(body.id) ? body.id : "";
    if (id) {
        const existing = await loadBoard(id);
        if (existing) return existing.createdBy === userId
            ? c.json({ board: toPublicBoard(existing) }, 200)
            : c.json({ error: "Board id already used" }, 409);
    } else {
        id = "pg_" + randomUUID().replace(/-/g, "").slice(0, 12);
    }

    const [row] = await db.insert(board).values({
        id, name, createdBy: userId, kind, serverId: kind === "grup" ? serverId : null, background,
        accessMode, accessIds, participants,
    }).returning();
    return c.json({ board: toPublicBoard(row) }, 201);
}

export async function getBoard(c: Context) {
    const userId = await getSessionUserId(c);
    if (!userId) return c.json({ error: "Unauthorized" }, 401);
    const row = await loadBoard(c.req.param("id") ?? "");
    if (!row) return c.json({ error: "Board not found" }, 404);
    if (!canViewBoard(row, userId)) return c.json({ error: "Forbidden" }, 403);
    return c.json({ board: toPublicBoard(row) }, 200);
}

export async function updateBoard(c: Context) {
    const userId = await getSessionUserId(c);
    if (!userId) return c.json({ error: "Unauthorized" }, 401);
    const row = await loadBoard(c.req.param("id") ?? "");
    if (!row) return c.json({ error: "Board not found" }, 404);
    if (!canViewBoard(row, userId)) return c.json({ error: "Forbidden" }, 403);
    const body = await readBody(c);
    if (!body) return c.json({ error: "Request body must be an object" }, 400);

    const patch: Partial<typeof board.$inferInsert> = {};
    const isOwner = row.createdBy === userId;
    if (body.thumb !== undefined) {
        if (typeof body.thumb !== "string" || body.thumb.length > MAX_THUMB_LENGTH) {
            return c.json({ error: "thumb must be a string of at most 300000 characters" }, 400);
        }
        if (!canDrawBoard(row, userId)) return c.json({ error: "Forbidden" }, 403);
        patch.thumb = body.thumb;
    }
    if (body.nama !== undefined || body.latar !== undefined || body.akses !== undefined) {
        if (!isOwner) return c.json({ error: "Only the creator can change this board" }, 403);
        if (body.nama !== undefined) {
            const name = typeof body.nama === "string" ? body.nama.trim() : "";
            if (name.length < 1 || name.length > 80) return c.json({ error: "nama must be 1-80 characters" }, 400);
            patch.name = name;
        }
        if (body.latar !== undefined) {
            const background = oneOf(body.latar, BOARD_BACKGROUNDS);
            if (!background) return c.json({ error: `latar must be one of ${BOARD_BACKGROUNDS.join(", ")}` }, 400);
            patch.background = background;
        }
        if (body.akses !== undefined) {
            const access = typeof body.akses === "object" && body.akses !== null && !Array.isArray(body.akses)
                ? body.akses as Record_ : null;
            const allowedModes = row.kind === "pribadi" ? PRIVATE_ACCESS : GROUP_ACCESS;
            const mode = access ? oneOf(access.mode, allowedModes) : null;
            if (!mode) return c.json({ error: `akses.mode must be one of ${allowedModes.join(", ")}` }, 400);
            patch.accessMode = mode;
            patch.accessIds = stringIds(access!.ids).filter(id => stringIds(row.participants).includes(id));
        }
    }
    if (Object.keys(patch).length === 0) return c.json({ error: "No board fields provided" }, 400);

    const [updated] = await db.update(board).set({ ...patch, rev: row.rev + 1 }).where(eq(board.id, row.id)).returning();
    refreshBoardAccess(updated);
    broadcastBoard(updated.id, { k: "meta", papan: updated.id, uid: userId });
    return c.json({ board: toPublicBoard(updated) }, 200);
}

export async function deleteBoard(c: Context) {
    const userId = await getSessionUserId(c);
    if (!userId) return c.json({ error: "Unauthorized" }, 401);
    const row = await loadBoard(c.req.param("id") ?? "");
    if (!row) return c.json({ error: "Board not found" }, 404);
    if (!canViewBoard(row, userId)) return c.json({ error: "Forbidden" }, 403);
    if (row.createdBy !== userId) return c.json({ error: "Only the creator can delete this board" }, 403);
    await db.delete(board).where(eq(board.id, row.id));
    closeBoardSockets(row.id);
    return c.body(null, 204);
}

export async function listBoardOps(c: Context) {
    const userId = await getSessionUserId(c);
    if (!userId) return c.json({ error: "Unauthorized" }, 401);
    const row = await loadBoard(c.req.param("id") ?? "");
    if (!row) return c.json({ error: "Board not found" }, 404);
    if (!canViewBoard(row, userId)) return c.json({ error: "Forbidden" }, 403);
    const after = Number(c.req.query("after") ?? "0");
    if (!Number.isInteger(after) || after < 0) return c.json({ error: "after must be a non-negative integer" }, 400);
    const rows = await db.select({ data: boardOp.data }).from(boardOp)
        .where(eq(boardOp.boardId, row.id)).orderBy(asc(boardOp.seq)).limit(OPS_PAGE_SIZE).offset(after);
    return c.json({ ops: rows.map(row => row.data), next: after + rows.length }, 200);
}

export async function addBoardOp(c: Context) {
    const userId = await getSessionUserId(c);
    if (!userId) return c.json({ error: "Unauthorized" }, 401);
    const row = await loadBoard(c.req.param("id") ?? "");
    if (!row) return c.json({ error: "Board not found" }, 404);
    if (!canViewBoard(row, userId)) return c.json({ error: "Forbidden" }, 403);
    if (!canDrawBoard(row, userId)) return c.json({ error: "Forbidden" }, 403);
    const body = await readBody(c);
    if (!body) return c.json({ error: "Request body must be an object" }, 400);
    const stored = await storeBoardOp(row, userId, body.op);
    if ("error" in stored) return c.json({ error: stored.error }, 400);
    if (stored.created) broadcastBoard(row.id, { k: "op", papan: row.id, op: stored.op });
    return c.json({ ok: true }, 201);
}