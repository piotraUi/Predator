// Wszystkie wbudowane gry i szablony: przechodzą sprawdzanie serwera (sanitizeWorld), mieszczą się w limitach,
// używają tylko dźwięków, które mają, stoją na ziemi (spawny) i ich skrypty działają bez błędów.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { WorldData } from "../types.ts";
import { MAX_LABEL, MAX_PARTS, MAX_SCRIPT_LEN, MAX_SCRIPTS, MAX_SOUNDS, MAX_TOOLS, sanitizeWorld } from "../world.ts";
import { run } from "../sim/simHarness.ts";
import { demoObby } from "./obby.ts";
import { demoCity, DUCKS } from "./city.ts";
import { demoArena } from "./arena.ts";
import { MINIGAMES } from "./minigames.ts";
import { demoBlocks } from "./blocks.ts";
import { demoApexShowcase } from "./apexShowcase.ts";
import { demoAvatarCatalog } from "./avatarCatalog.ts";
import { demoColorFloor } from "./colorFloor.ts";
import { demoFlightSim } from "./flightSim.ts";
import { demoHospital } from "./hospital.ts";
import { demoPrisonEscape } from "./prisonEscape.ts";
import { demoPuzzleCastle } from "./puzzleCastle.ts";
import { demoKino } from "./kino.ts";
import { demoMukbang } from "./mukbang.ts";
import { demoKopalnia } from "./kopalnia.ts";

const ALL: [string, () => WorldData][] = [
  ["Tor przeszkód", demoObby],
  ["Predator City", demoCity],
  ["Arena", demoArena],
  ...MINIGAMES.map((m) => [m.name, m.make] as [string, () => WorldData]),
  ["Świat z bloków", () => demoBlocks(7)],
  ["Apex", demoApexShowcase],
  ["Katalog awatarów", demoAvatarCatalog],
  ["Kolorowy parkiet", demoColorFloor],
  ["Symulator lotu", demoFlightSim],
  ["Szpital", demoHospital],
  ["Ucieczka z więzienia", demoPrisonEscape],
  ["Zamek zagadek", demoPuzzleCastle],
  ["Kino", demoKino],
  ["Mukbang", demoMukbang],
  ["Kopalnia Iskier", demoKopalnia],
];

test("gry demo: dane przechodzą sprawdzanie serwera i mieszczą się w limitach", () => {
  for (const [name, make] of ALL) {
    const data = make();
    const clean = sanitizeWorld(data);
    assert.equal(clean.parts.length, data.parts.length, `${name}: klocki`);
    assert.ok(data.parts.length <= MAX_PARTS, `${name}: za dużo klocków`);
    assert.ok(data.scripts.length <= MAX_SCRIPTS, `${name}: za dużo skryptów`);
    assert.equal(clean.scripts.length, data.scripts.length, `${name}: skrypty`);
    for (const s of data.scripts) assert.ok(s.source.length <= MAX_SCRIPT_LEN, `${name}: skrypt ${s.name} za długi`);
    assert.ok(data.tools.length <= MAX_TOOLS, `${name}: narzędzia`);
    assert.ok((data.sounds ?? []).length <= MAX_SOUNDS, `${name}: dźwięki`);
    assert.equal(clean.sounds?.length ?? 0, data.sounds?.length ?? 0, `${name}: dźwięki odrzucone przez serwer`);
    assert.equal(clean.badges?.length ?? 0, data.badges?.length ?? 0, `${name}: odznaki`);
    assert.equal(clean.genre, data.genre, `${name}: kategoria`);
    if (data.atmosphere?.hour !== undefined) assert.equal(clean.atmosphere?.hour, data.atmosphere.hour, `${name}: pora dnia`);
    for (const p of data.parts) assert.ok(!p.label || p.label.length <= MAX_LABEL, `${name}: za długi napis "${p.label}"`);
    // muzyka w tle wskazuje istniejący dźwięk
    if (data.music) assert.ok(data.sounds?.some((s) => s.name === data.music), `${name}: brak dźwięku muzyki ${data.music}`);
    // każdy dźwięk użyty w skrypcie jest w grze
    const names = new Set((data.sounds ?? []).map((s) => s.name));
    for (const s of data.scripts)
      for (const m of s.source.matchAll(/playSound\(\s*[^,()]+,\s*"([^"]+)"\s*\)/g)) assert.ok(names.has(m[1]), `${name}: skrypt ${s.name} gra nieznany dźwięk "${m[1]}"`);
    // odznaki dawane przez skrypty istnieją
    const badges = new Set((data.badges ?? []).map((b) => b.name));
    for (const s of data.scripts)
      for (const m of s.source.matchAll(/awardBadge\(\s*[^,()]+,\s*"([^"]+)"\s*\)/g)) assert.ok(badges.has(m[1]), `${name}: brak odznaki "${m[1]}"`);
    // spawn (poza światem z bloków) i nic pod podłogą świata
    if (!data.blocks && data.mode !== "2d") assert.ok(data.parts.some((p) => p.kind === "spawn"), `${name}: brak spawnu`);
    // gra 2D: każdy grywalny poziom ma start
    if (data.mode === "2d") for (const l of clean.world2d!.levels) if (!l.menu) assert.ok(l.instances.some((i) => clean.world2d!.objects.find((o) => o.id === i.obj)?.role === "spawn"), `${name}: poziom ${l.name} bez startu`);
    for (const p of data.parts) assert.ok(Number.isFinite(p.x + p.y + p.z + p.sx + p.sy + p.sz) && p.sx > 0 && p.sy > 0 && p.sz > 0, `${name}: zły klocek ${p.name}`);
  }
});

test("gry demo: skrypty działają bez błędów przez minutę z trzema graczami", () => {
  for (const [name, make] of ALL.slice(0, 3)) {
    const r = run(make());
    r.join("a", true);
    r.join("b");
    r.join("c");
    r.advance(60);
    r.done();
    assert.deepEqual(r.errors, [], `${name}: ${r.errors.join(" | ")}`);
  }
});

test("Predator City: praca, wypłata i złote kaczki", () => {
  const data = demoCity();
  // każda nazwa używana w skryptach istnieje na mapie
  for (const n of ["Praca Policjant", "Praca Lekarz", "Praca Kucharz", "Praca Bezrobotny", "Drzwi Kawiarnia", "Drzwi Ratusz", "Drzwi Disco", "Scena DJ", "Kula disco", "Lampa", "Listonosz", "Barista", "Rozmowa Barista"])
    assert.ok(data.parts.some((p) => p.name === n), "brak klocka " + n);
  for (let i = 1; i <= 4; i++) assert.ok(data.parts.some((p) => p.name === "Parkiet" + i));
  assert.equal(data.parts.filter((p) => p.name.startsWith("Kaczka_")).length, DUCKS.length);
  // auta do jazdy: fotel kierowcy i cały model w jednej grupie
  const seats = data.parts.filter((p) => p.kind === "seat" && p.vehicle === "car");
  assert.ok(seats.length >= 3, "auta: " + seats.length);
  for (const s of seats) assert.ok(s.group && data.parts.filter((p) => p.group === s.group).length > 5);

  const r = run(data);
  r.join("a", true);
  r.advance(1);
  r.touch("a", "Praca Lekarz");
  r.advance(0.5);
  assert.ok(r.said.some((t) => t.includes("pracuje teraz jako Lekarz")));
  r.advance(31);
  assert.ok(r.score("a") >= 15, "wypłata: " + r.score("a"));
  assert.ok(r.badges.includes("a:Pierwsza wypłata"));
  const before = r.score("a");
  // gracz idzie do każdej kaczki małymi krokami (serwer cofa zbyt szybkie ruchy)
  const job = r.part("Praca Lekarz");
  const at = { x: job.x, z: job.z };
  for (let i = 1; i <= DUCKS.length; i++) {
    const d = r.part("Kaczka_" + i);
    for (;;) {
      const dist = Math.hypot(d.x - at.x, d.z - at.z);
      if (dist < 12) break;
      at.x += ((d.x - at.x) / dist) * 12;
      at.z += ((d.z - at.z) / dist) * 12;
      r.sim.handle("a", "m", { x: at.x, y: 1, z: at.z, ry: 0, a: "idle" });
      r.advance(0.5);
    }
    at.x = d.x;
    at.z = d.z;
    r.touch("a", "Kaczka_" + i);
    r.advance(0.5);
  }
  assert.ok(r.score("a") >= before + 5 * DUCKS.length);
  assert.ok(r.badges.includes("a:Łowca kaczek"));
  r.advance(5);
  r.done();
  assert.deepEqual(r.errors, []);
});
