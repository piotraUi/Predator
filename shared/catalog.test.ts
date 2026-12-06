import assert from "node:assert/strict";
import { test } from "node:test";
import { CATALOG, CLOTH_PATTERNS, CLOTH_PRINTS, DEFAULT_AVATAR, FREE_ITEMS, ITEM_TYPES, findItem } from "./catalog.ts";
import { MAX_BADGE_REWARD } from "./types.ts";
import { sanitizeBadges, sanitizeWorld, welcomeBadge } from "./world.ts";

test("sklep: unikalne id, znane typy, dużo rzeczy", () => {
  const ids = new Set(CATALOG.map((i) => i.id));
  assert.equal(ids.size, CATALOG.length);
  for (const i of CATALOG) assert.ok(ITEM_TYPES.some((t) => t.type === i.type), i.id);
  for (const t of ["shirt", "pants", "hat"] as const) assert.ok(CATALOG.filter((i) => i.type === t).length >= 10, t);
  for (const i of CATALOG.filter((i) => i.type === "shirt" || i.type === "pants")) assert.ok(i.cloth, i.id);
  assert.ok(FREE_ITEMS.every((id) => findItem(id)?.price === 0 && !findItem(id)?.offsale));
  assert.equal(findItem(DEFAULT_AVATAR.face)?.type, "face");
});

test("sklep: ubrania mają poprawne wzory, nadruki i kolory", () => {
  const hex = /^#[0-9a-f]{6}$/i;
  const clothes = CATALOG.filter((i) => i.cloth);
  for (const i of clothes) {
    const c = i.cloth!;
    assert.ok(i.id.length <= 30, `${i.id}: id dłuższe niż zapisuje awatar`);
    assert.ok((CLOTH_PATTERNS as readonly string[]).includes(c.pattern), `${i.id}: wzór ${c.pattern}`);
    if (c.print) assert.ok((CLOTH_PRINTS as readonly string[]).includes(c.print), `${i.id}: nadruk ${c.print}`);
    if (c.print || c.sleeveColor) assert.equal(i.type, "shirt", `${i.id}: nadruk i rękawy tylko w koszulkach`);
    for (const col of [c.color, c.accent, c.accent2, c.trim, c.sleeveColor]) if (col !== undefined) assert.match(col, hex, i.id);
    assert.equal(i.color, c.color, i.id);
  }
  // każdy nadruk i każdy wzór jest użyty w sklepie, a nowe ubrania są oznaczone i do kupienia
  for (const p of CLOTH_PRINTS) assert.ok(clothes.some((i) => i.cloth!.print === p), `nieużyty nadruk ${p}`);
  for (const p of CLOTH_PATTERNS) assert.ok(clothes.some((i) => i.cloth!.pattern === p), `nieużyty wzór ${p}`);
  const fresh = clothes.filter((i) => i.cloth!.print || i.cloth!.trim || (CLOTH_PATTERNS.indexOf(i.cloth!.pattern) >= CLOTH_PATTERNS.indexOf("zigzag")));
  assert.ok(fresh.filter((i) => i.type === "shirt").length >= 20 && fresh.filter((i) => i.type === "pants").length >= 12);
  for (const i of fresh) assert.ok(i.isNew && !i.offsale && i.price > 0 && i.price <= 200, i.id);
  // stare rzeczy zostały (zapisane awatary dalej je znajdują)
  for (const id of ["tshirt-red", "hoodie-black", "galaxy", "jeans", "tracksuit", "gold-pants"]) assert.ok(findItem(id)?.cloth, id);
});

test("odznaki: sprzątanie danych", () => {
  const b = sanitizeBadges([
    { name: "  ", icon: "x" },
    { id: "a", name: "Mistrz", icon: "🏆🏆🏆", trigger: "join", reward: 9999 },
    { name: "Skrypt", trigger: "cokolwiek", reward: -5 },
    "zły",
  ]);
  assert.equal(b.length, 2);
  assert.deepEqual(b[0], { id: "a", name: "Mistrz", description: "", icon: "🏆🏆", trigger: "join", reward: MAX_BADGE_REWARD });
  assert.equal(b[1].trigger, "script");
  assert.equal(b[1].reward, 0);
  assert.ok(b[1].id);
  assert.equal(welcomeBadge().trigger, "join");
  assert.deepEqual(sanitizeWorld({ badges: [welcomeBadge()] }).badges?.length, 1);
});
