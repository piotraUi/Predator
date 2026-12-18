// GUI gier wbudowanych: stałe id (skrót gry na serwerze zmienia się tylko razem z wyglądem), motyw, skala "design", wszystkie
// elementy, których używają skrypty (setGuiText, napis, onGuiClick), istnieją, a układ nic nie wypycha poza ekran.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { WorldData } from "../types.ts";
import { lintAll } from "../guiLint.ts";
import { applyStyles } from "../guiStyle.ts";
import { demoArena } from "./arena.ts";
import { demoObby } from "./obby.ts";
import { demoCity } from "./city.ts";
import { demoAvatarCatalog } from "./avatarCatalog.ts";
import { demoFlightSim } from "./flightSim.ts";
import { demoColorFloor } from "./colorFloor.ts";
import { demoPuzzleCastle } from "./puzzleCastle.ts";
import { demoKino } from "./kino.ts";
import { demoMukbang } from "./mukbang.ts";
import { demoHardObby } from "./hardObby.ts";
import { demoTycoon, demoRace, demoTower } from "./minigames.ts";

const GAMES: [string, () => WorldData][] = [
  ["Tor przeszkód", demoObby], ["Arena", demoArena], ["Predator City", demoCity], ["Katalog Avatara", demoAvatarCatalog], ["Symulator Latania", demoFlightSim],
  ["Kolorowy Parkiet", demoColorFloor], ["Zamek Zagadek", demoPuzzleCastle], ["Kino", demoKino], ["Mukbang", demoMukbang], ["Hard Obby", demoHardObby],
  ["Pizzeria", demoTycoon], ["Wyścigi", demoRace], ["Wieża", demoTower],
];

for (const [name, make] of GAMES) {
  test(`GUI gry ${name}: stałe id, motyw, nazwy ze skryptów i układ`, () => {
    const a = make().guis ?? [];
    const b = make().guis ?? [];
    assert.ok(a.length > 0, "gra ma GUI");
    // te same drzewa przy każdym zbudowaniu (skrót gry nie skacze)
    assert.equal(JSON.stringify(a), JSON.stringify(b));
    const ids = new Set<string>();
    for (const g of a) {
      assert.ok(g.tree?.length, `${g.name}: drzewo`);
      assert.ok(g.theme, `${g.name}: motyw`);
      assert.equal(g.design, true, `${g.name}: skala design`);
      for (const n of g.tree!) {
        assert.ok(!ids.has(g.id + n.id), "id węzła unikalne");
        ids.add(g.id + n.id);
      }
      // nic nie wychodzi poza ekran ani nie nachodzi na inne przyciski
      const bad = lintAll(applyStyles(g.tree!, g.styles), { design: g.design, modal: g.modal }).filter((w) => /sticks out|overlaps/.test(w));
      assert.deepEqual(bad, [], `${name}/${g.name}`);
    }
    // elementy, które skrypty ustawiają: setGuiText(p, "GUI", "Element", ...) / napis(p, "GUI", "Element", ...)
    const src = (make().scripts ?? []).map((s) => s.source).join("\n");
    const re = /(?:setGuiText|napis)\(\s*[A-Za-z_.()"' ]*?,\s*"([^"]+)"\s*,\s*"([^"]+)"(\s*\.\.)?/g;
    for (let m; (m = re.exec(src)); ) {
      const [, gui, el, dynamic] = m;
      if (dynamic) continue;
      const g = a.find((x) => x.name === gui);
      if (!g) continue; // GUI robione przez skrypt albo w innym miejscu
      if (/^[A-Z]\d*$/.test(el) || /^(C|I|R|D_)\d*/.test(el)) continue; // wiersze list tworzone w pętli
      assert.ok(g.tree!.some((n) => n.name === el && n.props.Text !== undefined), `${name}: skrypt ustawia ${gui}/${el}, którego nie ma`);
    }
  });
}
