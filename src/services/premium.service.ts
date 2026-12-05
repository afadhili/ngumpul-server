import { eq } from "drizzle-orm";
import { db } from "../db/index";
import { premiumSubscription } from "../db/schema/features";

export type PremiumState = { active: boolean; plan: string | null; expiresAt: string | null };

type Row = typeof premiumSubscription.$inferSelect;

export function isRowActive(row: Row | undefined, now = new Date()) {
    if (!row || row.status !== "active") return false;
    return !row.expiresAt || row.expiresAt.getTime() > now.getTime();
}

export function toPremiumState(row: Row | undefined): PremiumState {
    const active = isRowActive(row);
    return {
        active,
        plan: row ? row.plan : null,
        expiresAt: row?.expiresAt ? row.expiresAt.toISOString() : null,
    };
}

export async function getPremiumRow(userId: string) {
    const [row] = await db.select().from(premiumSubscription).where(eq(premiumSubscription.userId, userId)).limit(1);
    return row;
}

export async function isPremiumUser(userId: string) {
    return isRowActive(await getPremiumRow(userId));
}
