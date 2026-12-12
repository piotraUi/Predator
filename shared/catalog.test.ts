import assert from "node:assert/strict";
import { test } from "node:test";
import { CATALOG, CLOTH_PATTERNS, CLOTH_PRINTS, DEFAULT_AVATAR, FREE_ITEMS, ITEM_TYPES, WEAR_TYPES, findItem } from "./catalog.ts";
import { MAX_BADGE_REWARD } from "./types.ts";
import { sanitizeBadges, sanitizeLook, sanitizeWorld, welcomeBadge } from "./world.ts";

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
    if (c.print || c.sleeveColor || c.under || c.zip) assert.equal(i.type, "shirt", `${i.id}: nadruk, rękawy, rozpięcie i zamek tylko w koszulkach`);
    if (c.skirt || c.tights) assert.equal(i.type, "pants", `${i.id}: spódniczka i rajstopy tylko w spodniach`);
    if (c.tights) assert.ok(c.skirt, `${i.id}: rajstopy tylko pod spódniczką`);
    for (const col of [c.color, c.accent, c.accent2, c.trim, c.sleeveColor, c.under, c.zip, c.tights]) if (col !== undefined) assert.match(col, hex, i.id);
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

test("sklep: style nastolatków - fryzury, ubrania i dodatki (też nowe miejsce na okulary i kolczyki)", () => {
  // każde miejsce z zakładek sklepu (poza emotkami) da się założyć i ma domyślne "nic"
  assert.deepEqual([...WEAR_TYPES].sort(), ITEM_TYPES.map((t) => t.type).filter((t) => t !== "emote").sort());
  for (const t of WEAR_TYPES) assert.ok(t in DEFAULT_AVATAR, t);
  // id mieszczą się w limitach zapisu awatara (czapki i twarze: 20 znaków, reszta: 30)
  for (const i of CATALOG) assert.ok(i.id.length <= (i.type === "hat" || i.type === "face" ? 20 : 30), i.id);
  const count = (t: string, ids: string[]) => ids.filter((id) => findItem(id)?.type === t).length;
  assert.equal(count("hair", ["hair-emostreak", "hair-scene", "hair-grunge", "hair-skater", "hair-punkspikes", "hair-afropuffs", "hair-boxbraids", "hair-ombre", "hair-splitdye"]), 9);
  assert.equal(count("hat", ["cap-back", "snapback", "beanie-stripe", "sweatband", "cat-headphones"]), 5);
  assert.equal(count("back", ["skateboard", "guitar-case", "backpack-mini", "backpack-studs"]), 4);
  assert.equal(count("neck", ["chain-silver", "choker", "choker-studs", "lock-chain"]), 4);
  assert.equal(count("pants", ["ripped-jeans", "cargo-khaki", "skirt-tartan", "skirt-checker"]), 4);
  assert.equal(count("shirt", ["leather-jacket", "flannel-open", "denim-jacket", "bomber", "tee-skate"]), 5);
  const acc = CATALOG.filter((i) => i.type === "acc");
  assert.ok(acc.length >= 10);
  for (const i of acc) assert.ok(i.price > 0 && !i.offsale && i.color, i.id);
  // dodatek przy twarzy przechodzi przez sprzątanie wyglądu, a brak = "none"
  assert.equal(sanitizeLook({ acc: "sunglasses" }).acc, "sunglasses");
  assert.equal(sanitizeLook({}).acc, "none");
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
