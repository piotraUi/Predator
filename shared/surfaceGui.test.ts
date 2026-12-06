import { test } from "node:test";
import assert from "node:assert/strict";
import { makePart, sanitizeWorld } from "./world.ts";

function withGui(gui: unknown) {
  const w = { parts: [makePart({ name: "Tablica", x: 0, y: 1, z: 0, sx: 4, sy: 2, sz: 1 })] } as never;
  (w as { parts: { gui?: unknown }[] }).parts[0].gui = gui;
  return sanitizeWorld(w).parts[0].gui;
}

test("napis i obraz na ścianie klocka", () => {
  const g = withGui({ face: "top", text: " Witaj ", image: "https://i.imgur.com/a.png", bg: "#112233", textSize: 500 });
  assert.equal(g?.face, "top");
  assert.equal(g?.text, "Witaj");
  assert.equal(g?.image, "https://i.imgur.com/a.png");
  assert.equal(g?.bg, "#112233");
  assert.equal(g?.textSize, 100);
});

test("zły adres obrazu, zła ściana i pusty napis", () => {
  assert.equal(withGui({ text: "x", image: "javascript:alert(1)" })?.image, undefined);
  assert.equal(withGui({ text: "x", image: "http://a.pl/a.png" })?.image, undefined);
  assert.equal(withGui({ text: "x", face: "skos" })?.face, "front");
  assert.equal(withGui({ text: "  ", image: "nie link" }), undefined);
});
