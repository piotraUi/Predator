import assert from "node:assert/strict";
import { test } from "node:test";
import { safePackPath, wnScriptStrings } from "./wnGame.ts";
import { MAX_WN_PACK_CHARS } from "./wnGame.ts";
import { sanitizeWorld } from "./world.ts";

test("ścieżki z paczki gry Waternelo: tylko bezpieczne", () => {
  for (const ok of ["project.json", "scenes/main.scene.json", "assets/ikona gracza.png", "scripts/ąę.wl"]) assert.ok(safePackPath(ok), ok);
  for (const bad of ["", "/etc/passwd", "../x.json", "a/../b.json", "a\\b.json", ".git/config", "scripts/.ukryty.wl", "a//b.json", "x".repeat(200), "a:b.json", "a<b>.json"])
    assert.ok(!safePackPath(bad), bad);
});

test("napisy ze skryptu WaterScript: tylko zdania", () => {
  const s = wnScriptStrings('print("Witaj w grze")\nlet a = "x"\nset_text("Wynik: 5")\nlet nazwa = "player_name"');
  assert.deepEqual(s, ["Witaj w grze", "Wynik: 5"]);
});

test("świat Waternelo w sanitizeWorld: tylko paczka, bez silnika Predatora, limit rozmiaru", () => {
  const w = sanitizeWorld({ mode: "wn", wn: { pack: "{}" }, parts: [{ id: "a" }], scripts: [{ source: "x" }], html: "<b>", badges: [{ id: "b", name: "x" }] });
  assert.equal(w.mode, "wn");
  assert.equal(w.wn?.pack, "{}");
  assert.equal(w.parts.length, 0);
  assert.equal(w.scripts.length, 0);
  assert.equal(w.html, undefined);
  assert.equal(w.badges?.length, 1, "odznaki są czyszczone, a serwer nadpisuje je z project.json przy zapisie");
  assert.equal(sanitizeWorld({ mode: "wn", wn: { pack: "x".repeat(MAX_WN_PACK_CHARS + 1) } }).wn?.pack, "", "za duża paczka jest odrzucana");
  assert.equal(sanitizeWorld({ mode: "wn", wn: { pack: 5 } }).wn?.pack, "");
});
