// Migracja w obie strony na wszystkich grach 3D: demach z shared/demos i plikach games/*.pgame.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { WorldData } from "../types.ts";
import { sanitizeWorld } from "../world.ts";
import { parseGameFile } from "../gamefile.ts";
import { MINIGAMES } from "../demos/minigames.ts";
import { demoObby } from "../demos/obby.ts";
import { demoCity } from "../demos/city.ts";
import { demoArena } from "../demos/arena.ts";
import { demoBlocks } from "../demos/blocks.ts";
import { demoApexShowcase } from "../demos/apexShowcase.ts";
import { demoAvatarCatalog } from "../demos/avatarCatalog.ts";
import { demoColorFloor } from "../demos/colorFloor.ts";
import { demoFlightSim } from "../demos/flightSim.ts";
import { demoHospital } from "../demos/hospital.ts";
import { demoPrisonEscape } from "../demos/prisonEscape.ts";
import { demoPuzzleCastle } from "../demos/puzzleCastle.ts";
import { demoKino } from "../demos/kino.ts";
import { demoMukbang } from "../demos/mukbang.ts";
import { demoKopalnia } from "../demos/kopalnia.ts";
import { canMigrate, loadWorldTree, needsTreeExtension, treeToWorld, worldToTree } from "./migrate.ts";
import { serializeTree, loadTree } from "./serialize.ts";

const DEMOS: [string, () => WorldData][] = [
  ["Tor przeszkód", demoObby], ["Predator City", demoCity], ["Arena", demoArena],
  ...MINIGAMES.map((m) => [m.name, m.make] as [string, () => WorldData]),
  ["Świat z bloków", () => demoBlocks(7)], ["Apex", demoApexShowcase], ["Katalog awatarów", demoAvatarCatalog],
  ["Kolorowy parkiet", demoColorFloor], ["Symulator lotu", demoFlightSim], ["Szpital", demoHospital],
  ["Ucieczka z więzienia", demoPrisonEscape], ["Zamek zagadek", demoPuzzleCastle], ["Kino", demoKino],
  ["Mukbang", demoMukbang], ["Kopalnia Iskier", demoKopalnia],
];

const gamesDir = join(import.meta.dirname, "../../games");
for (const f of readdirSync(gamesDir)) {
  if (!f.endsWith(".pgame")) continue;
  DEMOS.push(["games/" + f, () => parseGameFile(readFileSync(join(gamesDir, f), "utf8")).data]);
}

/** postać kanoniczna do porównań: po sanitizeWorld, klocki / skrypty posortowane po id, wartości równe domyślnym pominięte */
function canon(w: WorldData) {
  const c = JSON.parse(JSON.stringify(sanitizeWorld(w))) as Record<string, any>;
  const byId = (a: { id: string }[]) => a.sort((x, y) => x.id.localeCompare(y.id));
  for (const k of ["parts", "tools", "characters", "animations", "badges", "products", "sounds", "places"]) if (Array.isArray(c[k])) byId(c[k]);
  c.scripts = c.scripts ?? [];
  const fixPart = (p: any) => {
    if (p.screen) {
      if (p.screen.range === 60) delete p.screen.range;
      if (p.screen.volume === 1) delete p.screen.volume;
    }
    p.union?.forEach(fixPart);
  };
  c.parts.forEach(fixPart);
  if (c.atmosphere?.wind === 0.15) delete c.atmosphere.wind;
  if (c.atmosphere && !Object.keys(c.atmosphere).length) delete c.atmosphere;
  for (const g of c.guis ?? []) {
    if (g.tree && !g.tree.length) delete g.tree;
    if (g.order === 0) delete g.order;
    // kolejność tablicy drzewa GUI nie ma znaczenia, ważna jest kolejność rodzeństwa: porównujemy w kolejności DFS
    if (g.tree) {
      const out: any[] = [];
      const visit = (parent: string | undefined) => {
        for (const n of g.tree) if (n.parent === parent) { out.push(n); visit(n.id); }
      };
      visit(undefined);
      g.tree = out;
    }
  }
  return c;
}

for (const [name, make] of DEMOS) {
  const data = make();
  if (!canMigrate(data)) continue;
  test(`migracja w obie strony: ${name}`, () => {
    const tree = worldToTree(data);
    assert.deepEqual(tree.warnings, [], `ostrzeżenia przy wczytaniu: ${tree.warnings.slice(0, 5).join(" | ")}`);
    const back = treeToWorld(tree);
    const a = canon(data), b = canon(back);
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) assert.deepEqual(b[key], a[key], `pole ${key}`);
    // zapis i odczyt drzewa dają to samo drzewo
    const again = loadTree(JSON.parse(JSON.stringify(serializeTree(tree))));
    assert.deepEqual(serializeTree(again), serializeTree(tree));
    // drzewo zrobione ze starego świata nie wymaga dodatku studio3
    assert.equal(needsTreeExtension(tree), false, "needsTreeExtension");
    // wczytanie z dodatku studio3 daje to samo
    const viaExt = loadWorldTree({ ...data, studio3: serializeTree(tree) });
    assert.deepEqual(serializeTree(viaExt), serializeTree(tree));
  });
}

test("co najmniej kilkanaście gier 3D zostało sprawdzonych", () => {
  assert.ok(DEMOS.filter(([, m]) => canMigrate(m())).length >= 15);
});
