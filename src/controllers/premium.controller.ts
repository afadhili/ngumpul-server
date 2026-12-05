import { timingSafeEqual } from "node:crypto";
import type { Context } from "hono";
import { db } from "../db/index";
import { premiumSubscription } from "../db/schema/features";
import { getSessionUserId } from "../lib/request-auth";
import { getPremiumRow, toPremiumState } from "../services/premium.service";

/**
 * Aktivasi premium.
 * - Jika PREMIUM_ACTIVATION_CODE diisi, body harus memuat `code` yang sama.
 * - Jika kosong, aktivasi terbuka untuk semua akun yang login (cocok untuk tahap uji).
 * - PREMIUM_DURATION_DAYS (opsional) mengatur masa berlaku; kosong berarti tanpa batas.
 */
function codeMatches(given: unknown, expected: string) {
    if (typeof given !== "string") return false;
    const a = Buffer.from(given);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
}

export async function getPremium(c: Context) {
    const userId = await getSessionUserId(c);
    if (!userId) return c.json({ error: "Unauthorized" }, 401);
    return c.json({ premium: toPremiumState(await getPremiumRow(userId)) }, 200);
}

export async function activatePremium(c: Context) {
    const userId = await getSessionUserId(c);
    if (!userId) return c.json({ error: "Unauthorized" }, 401);
    let body: Record<string, unknown> = {};
    try {
        const parsed = await c.req.json();
        if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) body = parsed as Record<string, unknown>;
    } catch { /* body kosong diperbolehkan */ }

    const expectedCode = process.env.PREMIUM_ACTIVATION_CODE?.trim();
    if (expectedCode && !codeMatches(body.code, expectedCode)) {
        return c.json({ error: "Kode aktivasi tidak valid" }, 403);
    }
    const days = Number(process.env.PREMIUM_DURATION_DAYS ?? "");
    const now = new Date();
    const expiresAt = Number.isFinite(days) && days > 0 ? new Date(now.getTime() + days * 86_400_000) : null;
    const [row] = await db.insert(premiumSubscription).values({
        userId,
        plan: "premium",
        status: "active",
        source: expectedCode ? "code" : "manual",
        startedAt: now,
        expiresAt,
        cancelledAt: null,
    }).onConflictDoUpdate({
        target: premiumSubscription.userId,
        set: { plan: "premium", status: "active", source: expectedCode ? "code" : "manual", startedAt: now, expiresAt, cancelledAt: null },
    }).returning();
    return c.json({ premium: toPremiumState(row) }, 200);
}

export async function cancelPremium(c: Context) {
    const userId = await getSessionUserId(c);
    if (!userId) return c.json({ error: "Unauthorized" }, 401);
    const existing = await getPremiumRow(userId);
    if (!existing) return c.json({ premium: toPremiumState(undefined) }, 200);
    const [row] = await db.insert(premiumSubscription).values({ ...existing, status: "cancelled", cancelledAt: new Date() })
        .onConflictDoUpdate({ target: premiumSubscription.userId, set: { status: "cancelled", cancelledAt: new Date() } })
        .returning();
    return c.json({ premium: toPremiumState(row) }, 200);
}
