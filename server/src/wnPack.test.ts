import assert from "node:assert/strict";
import { test } from "node:test";
import { parseWnPack, wnContent } from "./wnPack.ts";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAH33DSAAAAABJRU5ErkJggg==", "base64");
const pack = (files: Record<string, string | Buffer>) =>
  JSON.stringify({ format: "waternelo-pack", version: 1, files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, Buffer.from(v).toString("base64")])) });
const base = { "project.json": JSON.stringify({ name: "Super gra", width: 320, height: 180 }) };

test("pusta paczka (nowa gra) jest poprawna, uszkodzona nie", () => {
  assert.ok(parseWnPack("").ok);
  assert.ok(!parseWnPack("{").ok);
  assert.ok(!parseWnPack(JSON.stringify({ format: "x", files: {} })).ok);
  assert.ok(!parseWnPack(JSON.stringify({ format: "waternelo-pack", files: [] })).ok);
});

test("paczka: ścieżki, typy, rozmiary i PNG są sprawdzane", () => {
  assert.ok(parseWnPack(pack({ ...base, "assets/a.png": png, "scripts/a.wl": "print(1)" })).ok);
  assert.match(parseWnPack(pack({ ...base, "../a.json": "{}" })).error!, /nazwa pliku/);
  assert.match(parseWnPack(pack({ ...base, "a.exe": "MZ" })).error!, /typ pliku/);
  assert.match(parseWnPack(pack({ ...base, "assets/a.png": "nie png" })).error!, /PNG/);
  assert.match(parseWnPack(pack({ ...base, "big.ttf": Buffer.alloc(3 * 1024 * 1024 + 1) })).error!, /za duży/);
  assert.match(parseWnPack(pack({ "scenes/a.scene.json": "{}" })).error!, /project\.json/);
  assert.match(parseWnPack(pack({ ...base, "scenes/a.scene.json": "{x" })).error!, /uszkodzony/);
  assert.match(parseWnPack(JSON.stringify({ format: "waternelo-pack", files: { "project.json": "***" } })).error!, /Uszkodzony plik/);
  const many: Record<string, string> = { ...base };
  for (let i = 0; i < 401; i++) many[`scripts/s${i}.wl`] = "x";
  assert.match(parseWnPack(pack(many)).error!, /Za dużo plików/);
  const total: Record<string, Buffer | string> = { ...base };
  for (let i = 0; i < 5; i++) total[`a${i}.ttf`] = Buffer.alloc(2800 * 1024);
  assert.match(parseWnPack(pack(total)).error!, /za duża/);
});

test("treści do moderacji: napisy ze scen i skryptów, obrazy PNG", () => {
  const c = wnContent(
    pack({
      ...base,
      "scenes/a.scene.json": JSON.stringify({ entities: [{ name: "Gracz", text: { value: "Witaj w mojej grze" } }, { ui: { type: "button", label: "Zagraj teraz" } }] }),
      "scripts/a.wl": 'print("To jest komunikat dla gracza")\nlet x = "id_1"',
      "assets/a.png": png,
    }),
  );
  const all = c.texts.join(" | ");
  assert.ok(all.includes("Super gra"));
  assert.ok(all.includes("Witaj w mojej grze"));
  assert.ok(all.includes("Zagraj teraz"));
  assert.ok(all.includes("To jest komunikat dla gracza"));
  assert.ok(!all.includes("id_1"));
  assert.equal(c.images.length, 1);
  assert.ok(c.images[0].url.startsWith("data:image/png;base64,"));
  assert.deepEqual(wnContent("{").texts, []);
});
