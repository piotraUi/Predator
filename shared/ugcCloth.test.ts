import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ATLAS_CELL,
  ATLAS_FACES,
  ATLAS_GUTTER,
  ATLAS_H,
  ATLAS_W,
  LEFT_LIMB,
  RIGHT_LIMB,
  TEMPLATE_H,
  TEMPLATE_W,
  TORSO,
  VERIFY_CODE_RE,
  atlasCell,
  atlasFace,
  atlasUV,
  boxFaceUV,
  parseRobloxAssetUrl,
  parseUgcId,
  ugcItemId,
  type BoxFaces,
  type Rect,
} from "./ugcCloth.ts";
import { findItem, setItemResolver } from "./catalog.ts";

test("link do przedmiotu Robloxa: tylko roblox.com i numer", () => {
  const ok: [string, number][] = [
    ["https://www.roblox.com/catalog/607785314/ROBLOX-Jacket", 607785314],
    ["https://www.roblox.com/catalog/607785314", 607785314],
    ["www.roblox.com/catalog/123/x", 123],
    ["https://roblox.com/catalog/55/", 55],
    ["https://pl.roblox.com/catalog/77/Kurtka", 77],
    ["https://www.roblox.com/pl/catalog/88/Kurtka", 88],
    ["https://www.roblox.com/library/42/Shirt", 42],
    ["https://create.roblox.com/store/asset/99/Shirt", 99],
    ["https://www.roblox.com/item.aspx?id=31", 31],
    ["  607785314  ", 607785314],
    ["http://www.roblox.com/catalog/5/a?ref=x#y", 5],
  ];
  for (const [url, id] of ok) assert.equal(parseRobloxAssetUrl(url), id, url);
  const bad = [
    "",
    "abc",
    "https://evil.com/catalog/123",
    "https://www.roblox.com.evil.com/catalog/123",
    "https://evilroblox.com/catalog/123",
    "https://user:pass@www.roblox.com/catalog/123",
    "https://www.roblox.com:8080/catalog/123",
    "https://www.roblox.com/games/123/Some-Game",
    "https://www.roblox.com/users/123/profile",
    "https://www.roblox.com/catalog/abc",
    "https://www.roblox.com/catalog/0",
    "https://www.roblox.com/catalog/12345678901234567890",
    "ftp://www.roblox.com/catalog/1",
    "javascript:alert(1)",
    "https://127.0.0.1/catalog/1",
    "https://www.roblox.com/item.aspx?id=1;2",
  ];
  for (const url of bad) assert.equal(parseRobloxAssetUrl(url), null, url);
});

test("numery ubrań graczy", () => {
  assert.equal(ugcItemId("shirt", 12), "ugc-shirt-12");
  assert.deepEqual(parseUgcId("ugc-pants-7"), { type: "pants", id: 7 });
  for (const bad of ["ugc-shirt-0", "ugc-hat-1", "ugc-shirt-", "ugc-shirt-1x", "tshirt-red", "ugc-shirt-1234567890"]) assert.equal(parseUgcId(bad), null, bad);
});

test("findItem: przedmioty spoza katalogu tylko przez zarejestrowaną funkcję (serwer jej nie ma)", () => {
  assert.equal(findItem("ugc-shirt-1"), undefined);
  setItemResolver((id) => (id === "ugc-shirt-1" ? { id, name: "x", type: "shirt", price: 0, icon: "👕" } : undefined));
  assert.equal(findItem("ugc-shirt-1")?.type, "shirt");
  assert.equal(findItem("tshirt-red")?.id, "tshirt-red");
  setItemResolver(null);
  assert.equal(findItem("ugc-shirt-1"), undefined);
});

const inside = ([x, y, w, h]: Rect) => x >= 0 && y >= 0 && x + w <= TEMPLATE_W && y + h <= TEMPLATE_H;
const overlap = (a: Rect, b: Rect) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];

test("pola szablonu 585x559: w obrazku, bez nakładania, wymiary jak w Robloxie", () => {
  const all = [TORSO, RIGHT_LIMB, LEFT_LIMB].flatMap((f) => Object.values(f) as Rect[]);
  for (const r of all) assert.ok(inside(r), String(r));
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) assert.ok(!overlap(all[i], all[j]), `${all[i]} / ${all[j]}`);
  // tułów 2x2x1 -> 128x128 przód, 64 boki; kończyny 1x2x1 -> 64x128, wierzch 64x64
  assert.deepEqual([TORSO.front[2], TORSO.front[3], TORSO.left[2], TORSO.up[3]], [128, 128, 64, 64]);
  for (const f of [RIGHT_LIMB, LEFT_LIMB]) assert.deepEqual([f.front[2], f.front[3], f.up[2], f.up[3]], [64, 128, 64, 64]);
});

/** punkt bryły (środek w 0, wymiary size) na ścianie o normalnej n -> piksel szablonu */
function toTemplate(faces: BoxFaces, pos: number[], n: number[], size: number[]): [number, number] {
  const { face, u, v } = boxFaceUV(pos, n, size);
  const [x, y, w, h] = faces[ATLAS_FACES[face]];
  return [x + u * w, y + (1 - v) * h];
}

test("orientacja: przód postaci to -z, prawa strona postaci to -x - jak w szablonie Robloxa", () => {
  const T = [2, 2, 1];
  // przód tułowia: prawy bok postaci (-x) jest po LEWEJ stronie pola PRZÓD
  assert.deepEqual(toTemplate(TORSO, [-1, 1, -0.5], [0, 0, -1], T), [231, 74]);
  // tył: widziany od tyłu - prawy bok postaci (-x) po PRAWEJ stronie pola TYŁ
  assert.deepEqual(toTemplate(TORSO, [-1, 1, 0.5], [0, 0, 1], T), [427 + 128, 74]);
  // ściana lewego boku (+x) ma przednią krawędź po lewej (styka się z prawą krawędzią przodu)
  assert.deepEqual(toTemplate(TORSO, [1, 1, -0.5], [1, 0, 0], T), [361, 74]);
  // prawy bok (-x): przednia krawędź po prawej (styka się z lewą krawędzią przodu)
  assert.deepEqual(toTemplate(TORSO, [-1, 1, -0.5], [-1, 0, 0], T), [165 + 64, 74]);
});

test("szwy: sąsiednie ściany bryły trafiają na sąsiednie krawędzie pól szablonu (2 px przerwy jak w Robloxie)", () => {
  const T = [2, 2, 1];
  const L = [1, 2, 1];
  const near = (a: [number, number], b: [number, number], d = 2.01) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= d;
  for (const y of [-0.8, 0, 0.6]) {
    // przód | lewy bok
    assert.ok(near(toTemplate(TORSO, [1, y, -0.5], [0, 0, -1], T), toTemplate(TORSO, [1, y, -0.5], [1, 0, 0], T)));
    // prawy bok | przód
    assert.ok(near(toTemplate(TORSO, [-1, y, -0.5], [-1, 0, 0], T), toTemplate(TORSO, [-1, y, -0.5], [0, 0, -1], T)));
    // lewy bok | tył
    assert.ok(near(toTemplate(TORSO, [1, y, 0.5], [1, 0, 0], T), toTemplate(TORSO, [1, y, 0.5], [0, 0, 1], T)));
    // kończyny: przód | lewy bok (lewa kończyna: F potem L), lewy | tył, tył | prawy
    assert.ok(near(toTemplate(LEFT_LIMB, [0.5, y, -0.5], [0, 0, -1], L), toTemplate(LEFT_LIMB, [0.5, y, -0.5], [1, 0, 0], L)));
    assert.ok(near(toTemplate(LEFT_LIMB, [0.5, y, 0.5], [1, 0, 0], L), toTemplate(LEFT_LIMB, [0.5, y, 0.5], [0, 0, 1], L)));
    assert.ok(near(toTemplate(LEFT_LIMB, [-0.5, y, 0.5], [0, 0, 1], L), toTemplate(LEFT_LIMB, [-0.5, y, 0.5], [-1, 0, 0], L)));
    // prawa kończyna: L B R F
    assert.ok(near(toTemplate(RIGHT_LIMB, [0.5, y, 0.5], [1, 0, 0], L), toTemplate(RIGHT_LIMB, [0.5, y, 0.5], [0, 0, 1], L)));
    assert.ok(near(toTemplate(RIGHT_LIMB, [-0.5, y, 0.5], [0, 0, 1], L), toTemplate(RIGHT_LIMB, [-0.5, y, 0.5], [-1, 0, 0], L)));
    assert.ok(near(toTemplate(RIGHT_LIMB, [-0.5, y, -0.5], [-1, 0, 0], L), toTemplate(RIGHT_LIMB, [-0.5, y, -0.5], [0, 0, -1], L)));
  }
  for (const x of [-0.9, 0, 0.7]) {
    // przód | wierzch i przód | spód
    assert.ok(near(toTemplate(TORSO, [x, 1, -0.5], [0, 0, -1], T), toTemplate(TORSO, [x, 1, -0.5], [0, 1, 0], T)));
    assert.ok(near(toTemplate(TORSO, [x, -1, -0.5], [0, 0, -1], T), toTemplate(TORSO, [x, -1, -0.5], [0, -1, 0], T)));
  }
  for (const x of [-0.4, 0.3]) {
    assert.ok(near(toTemplate(LEFT_LIMB, [x, 1, -0.5], [0, 0, -1], L), toTemplate(LEFT_LIMB, [x, 1, -0.5], [0, 1, 0], L)));
    assert.ok(near(toTemplate(RIGHT_LIMB, [x, -1, -0.5], [0, 0, -1], L), toTemplate(RIGHT_LIMB, [x, -1, -0.5], [0, -1, 0], L)));
  }
});

test("atlas 3x2: kratki z marginesem, UV w środku kratki", () => {
  assert.equal(ATLAS_W, 3 * ATLAS_CELL);
  assert.equal(ATLAS_H, 2 * ATLAS_CELL);
  for (let f = 0; f < 6; f++) {
    const [x, y, w, h] = atlasCell(f);
    assert.equal(w, ATLAS_CELL - 2 * ATLAS_GUTTER);
    const [u0, v0] = atlasUV(f, 0, 1);
    const [u1, v1] = atlasUV(f, 1, 0);
    assert.ok(Math.abs(u0 * ATLAS_W - x) < 1e-9 && Math.abs(v0 * ATLAS_H - y) < 1e-9);
    assert.ok(Math.abs(u1 * ATLAS_W - (x + w)) < 1e-9 && Math.abs(v1 * ATLAS_H - (y + h)) < 1e-9);
  }
  assert.deepEqual([atlasFace(1, 0, 0), atlasFace(-1, 0, 0), atlasFace(0, 1, 0), atlasFace(0, -1, 0), atlasFace(0, 0, 1), atlasFace(0, 0, -1)], [0, 1, 2, 3, 4, 5]);
});

test("kod weryfikacji", () => {
  assert.ok(VERIFY_CODE_RE.test("PREDATOR-ABCDEFGH"));
  assert.ok(!VERIFY_CODE_RE.test("PREDATOR-ABCDEFG0"));
});
