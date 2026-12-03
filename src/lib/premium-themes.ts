/**
 * Tema yang hanya boleh dipakai akun premium. Daftar ini mengikuti objek TEMA di
 * frontend (assets/js/tema/theme.js, bendera `premium: true`). Tema lain, termasuk
 * system, light, dark, dan tema gratis, boleh dipakai semua akun.
 */
export const PREMIUM_THEMES: ReadonlySet<string> = new Set([
    "reignaissance", "aurora", "glacier", "polardusk",
    "matchalatte", "taromilk", "strawberrymilk", "cremebrulee", "brownsugar", "redvelvet",
    "noir", "ivory",
    "springmeadow", "summersolstice", "autumnmist", "winterfrost",
    "mapleamber", "pastelparty", "goldenhour", "liquidglass",
    "gameboy", "terminal", "synthwave",
    "nebula", "supernova", "stardust", "proximaterra", "keplerazure", "boomerang", "eventhorizon",
    "lavender", "sunflower", "lotus", "wisteriadusk",
    "rainy", "ocean", "campfire",
]);

/** Id tema yang diterima server: huruf kecil, angka, strip. */
export const THEME_ID_PATTERN = /^[a-z0-9_-]{1,40}$/;
