import assert from "node:assert/strict";
import { test } from "node:test";
import { makePart } from "../world.ts";
import { floatingParts, floatingWarning } from "./floating.ts";

const p = (name: string, y: number, sy: number, o = {}) => makePart({ name, x: 0, y, z: 0, sx: 4, sy, sz: 4, ...o });

test("wiszące klocki: wieża stoi, oderwana lampa i wisząca kępka są wykryte z wysokością do poprawy", () => {
  const floor = p("Podłoże", -0.5, 1, { sx: 100, sz: 100 });
  const wall = p("Ściana", 5, 10);
  const roof = p("Dach", 10.5, 1);
  const lamp = p("Lampa", 20, 2);
  const flowerA = p("Kwiat", 4, 1, { x: 20 });
  const flowerB = p("Płatek", 4.9, 1, { x: 20 });
  const coin = p("Moneta", 8, 1, { x: 30, spin: true });
  const f = floatingParts([wall, roof, lamp, flowerA, flowerB, coin], [floor]);
  assert.deepEqual(f.map((x) => x.part.name).sort(), ["Kwiat", "Lampa", "Płatek"]);
  assert.equal(f.find((x) => x.part.name === "Lampa")!.restY, 12, "lampa stanęłaby na dachu");
  assert.equal(f.find((x) => x.part.name === "Kwiat")!.restY, 0.5, "kwiat na ziemi");
  assert.match(floatingWarning(f)!, /3 part\(s\) are FLOATING/);
  assert.equal(floatingWarning([]), undefined);
});

test("wiszące klocki: obrócony dach oparty o ścianę nie jest zgłaszany", () => {
  const wall = p("Ściana", 5, 10, { z: 5, sz: 1 });
  const slope = makePart({ name: "Połać", x: 0, y: 11.5, z: 2.5, sx: 4, sy: 0.4, sz: 7, rx: -30 });
  assert.deepEqual(floatingParts([wall, slope], []), []);
});
