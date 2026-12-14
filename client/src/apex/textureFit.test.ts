// Tekstura klocka "całe zdjęcie na ścianie".
import assert from "node:assert/strict";
import { test } from "node:test";
import { FIT_BASE, fitRepeats, fitTileCode, isFitTile } from "./textureFit.ts";

test("kod kafelka leży poniżej kodów UV ścian, koszulek i naklejek (-1..-4) i da się z niego odczytać bok", () => {
  for (const size of [0.5, 8, 10, 64]) {
    const code = fitTileCode(size);
    assert.ok(code < -4);
    assert.ok(isFitTile(code));
    assert.ok(Math.abs(FIT_BASE - code - size) < 1e-9);
  }
  assert.equal(isFitTile(8), false);
  assert.equal(isFitTile(-4), false);
  assert.equal(isFitTile(0), false);
});

test("zdjęcie powtarza się całe: zaokrąglona liczba kafelków, zawsze co najmniej jeden", () => {
  assert.equal(fitRepeats(8, 10), 1);
  assert.equal(fitRepeats(3, 10), 1);
  assert.equal(fitRepeats(240, 10), 24);
  assert.equal(fitRepeats(30, 10), 3);
  assert.equal(fitRepeats(20, 8), 3);
  assert.equal(fitRepeats(512, 10), 51);
});
