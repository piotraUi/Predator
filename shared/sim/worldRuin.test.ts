// Koniec świata w wielkiej walce (WorldRuin): zniszczenia są prawdziwe (klocki, kolizje, obrażenia), ale chwilowe -
// po restore() / rebuild() świat jest dokładnie taki jak przed walką; spawn, pojazdy, NPC i fizyka są nietknięte;
// gracze na bezpiecznej wyspie przy spawnie, moderatorzy w walce i boty nie giną; limity klocków są pilnowane.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_AVATAR } from "../catalog.ts";
import type { Part } from "../types.ts";
import { baseplate, sanitizeWorld } from "../world.ts";
import { cleanRuin, hellMix, hellSkyDef, ruinLimits, RUIN_OFF, SAFE_SPAWN_R, type RuinState } from "../ruin.ts";
import { BAN_HAMMER } from "../animePack.ts";
import { WorldRuin } from "./worldRuin.ts";
import { run } from "./simHarness.ts";

const box = (id: string, o: Partial<Part>): Part => ({ id, name: id, shape: "box", kind: "normal", x: 0, y: 1, z: 0, sx: 2, sy: 2, sz: 2, ry: 0, color: "#a0522d", transparency: 0, collide: true, ...o });

/** płyta, spawn, skrzynki, wieże (budynki), auto (siedzenie + model), NPC i klocek z fizyką */
function world() {
  const parts: Part[] = [baseplate(), box("spawn", { kind: "spawn", x: 0, y: 0.5, z: 0, sx: 6, sy: 1, sz: 6, color: "#6e6e78" })];
  for (let x = -60; x <= 60; x += 10) for (let z = -60; z <= 60; z += 10) if (Math.hypot(x, z) > 20) parts.push(box(`c${x}_${z}`, { x, z }));
  for (let i = 0; i < 8; i++) parts.push(box(`tower${i}`, { x: -45 + i * 13, y: 7, z: 40, sx: 4, sy: 14, sz: 4, color: "#9e9e9e" }));
  parts.push(box("car-seat", { kind: "seat", vehicle: "car", group: "car", x: 40, y: 1, z: -40 }), box("car-body", { group: "car", x: 40, y: 1.5, z: -42, sx: 4, sy: 1, sz: 6 }));
  parts.push(box("npc", { kind: "npc", x: -40, z: -40 }), box("ball", { shape: "sphere", dynamic: true, x: 30, y: 2, z: 30 }));
  return sanitizeWorld({ parts });
}

function setup() {
  const data = world();
  const original = JSON.stringify(data.parts);
  const r = run(data);
  r.join("safe");
  r.join("far");
  r.advance(3);
  // jeden gracz przy spawnie, drugi daleko na mapie
  r.sim.handle("far", "m", { x: 45, y: 0, z: 25, ry: 0, a: "idle" });
  return { r, data, original };
}

/** świat do porównania: bez klocków z fizyką (te i tak toczą się w zwykłej grze - restore odstawia je tylko na miejsce sprzed walki) */
const norm = (j: string) => (JSON.parse(j) as Part[]).filter((p) => !p.dynamic).map((p) => ({ ...p, rx: p.rx ?? 0, rz: p.rz ?? 0 }));

/** symulacja z klientem, który po śmierci się odradza */
function play(r: ReturnType<typeof run>, ru: WorldRuin, secs: number, each?: () => void) {
  for (let i = 0; i < secs * 10; i++) {
    ru.step(0.1);
    r.advance(0.1);
    for (const p of r.sim.players.values()) if (p.dead && !p.actor) r.sim.handle(p.sid, "respawned", null);
    each?.();
  }
}

test("koniec świata: mapa naprawdę się niszczy (gruz, kratery, lawa, rozpad podłogi), a restore() przywraca wszystko co do joty", () => {
  const { r, data, original } = setup();
  const ru = new WorldRuin(r.sim, { power: 2, seed: 3, center: [0, 0, 0], radius: 70 });
  const lim = ruinLimits(2);
  const keep = ["spawn", "car-seat", "car-body", "npc"].map((id) => JSON.stringify(data.parts.find((p) => p.id === id)));
  ru.doom = 1;
  ru.setSky({ sky: 1, rift: 0.9, embers: 1, rumble: 0.6, stage: "piekło" });
  // meteoryt prosto w gracza daleko na mapie
  const far = r.sim.players.get("far")!;
  ru.meteor([far.x, 0, far.z], 1, 5);
  let maxTemps = 0;
  play(r, ru, 70, () => (maxTemps = Math.max(maxTemps, ru.changed.temps)));
  const st = ru.stats;
  for (const k of ["meteors", "broken", "craters", "cracks", "shattered", "crumbled", "bolts", "scorched", "fires"] as const) assert.ok(st[k] > 0, `${k}: ${st[k]}`);
  assert.ok(st.deaths >= 1, "gracz na mapie zginął");
  assert.ok(r.sent.some((s) => s.sid === "far" && s.type === "kill"), "klient dostaje kill i się odradza");
  assert.ok(r.said.some((t) => t.startsWith("💀 Gracz_far")), "na czacie");
  // gracz na bezpiecznej wyspie przy spawnie - nic mu się nie stało
  assert.ok(!r.sent.some((s) => s.sid === "safe" && s.type === "kill"));
  assert.equal(r.sim.players.get("safe")!.hp, 100);
  // limity (telefony, sieć)
  assert.ok(maxTemps <= lim.temps, `tymczasowe klocki: ${maxTemps}`);
  assert.ok(ru.changed.touched <= lim.touched && ru.changed.fires <= lim.fires && ru.changed.cracks <= lim.cracks);
  // spawn, auto i NPC nietknięte
  assert.deepEqual(["spawn", "car-seat", "car-body", "npc"].map((id) => JSON.stringify(data.parts.find((p) => p.id === id))), keep);
  // pod spawnem dalej jest podłoga (kawałki przy spawnie nie spadają)
  assert.ok(r.sim.standHeight(0, 0, 3) !== null, "podłoga pod spawnem");
  assert.ok(r.sim.standHeight(3 + SAFE_SPAWN_R * 0.5, 3, 3) !== null);
  assert.ok(r.sim.standHeight(SAFE_SPAWN_R * 0.7, 0, 3) !== null, "kawałki podłogi przylegają (bez szpar)");
  // stan dla graczy: piekło, ogień
  const last = r.sent.filter((s) => s.type === "ruin").at(-1)!.msg as RuinState;
  assert.ok(last.on && last.sky === 1 && last.rift === 0.9 && last.stage === "piekło");
  ru.restore();
  r.advance(0.2);
  assert.deepEqual(norm(JSON.stringify(data.parts)), norm(original), "świat dokładnie jak przed walką");
  assert.ok(data.parts.find((p) => p.id === "ball")!.y > -5, "piłka z fizyką nie została w otchłani");
  assert.ok(![...r.sim.allParts()].some((p) => p.id.startsWith("@")), "gruz, lawa i kratery zniknęły");
  assert.deepEqual(ru.changed, { touched: 0, temps: 0, fires: 0, cracks: 0, chunks: 0 });
  assert.deepEqual(r.sent.filter((s) => s.type === "ruin").at(-1)!.msg, { ...RUIN_OFF, fires: [] });
  assert.equal(r.sim.ruinHook, null);
  // po restore() nic się już nie dzieje
  const n = r.sent.length;
  ru.meteor([10, 0, 10]);
  ru.step(5);
  assert.equal(r.sent.length, n);
  for (const p of r.sim.players.values()) if (!p.dead) assert.equal(p.hp, p.maxHp, "pełne zdrowie po walce");
  r.done();
});

test("odbudowa na oczach graczy: klocki wracają płynnie (tw), po kilku sekundach wszystko jak było", () => {
  const { r, data, original } = setup();
  const ru = new WorldRuin(r.sim, { power: 3, seed: 8, center: [0, 0, 0], radius: 70 });
  ru.doom = 1;
  play(r, ru, 30);
  assert.ok(ru.changed.touched > 0 && ru.changed.temps > 0);
  const from = r.sent.length;
  ru.rebuild(4);
  play(r, ru, 5);
  assert.ok(r.sent.slice(from).some((s) => s.type === "part" && (s.msg as { tw?: number }[]).some((c) => (c.tw ?? 0) >= 1)), "płynny powrót");
  assert.ok(!ru.active);
  assert.deepEqual(norm(JSON.stringify(data.parts)), norm(original));
  r.done();
});

test("lawa parzy, siła 1 nie rani, moderator w walce i boty nie giną", () => {
  const { r } = setup();
  const ru = new WorldRuin(r.sim, { power: 2, seed: 5, center: [0, 0, 0] });
  // szczelina z lawą obok gracza, potem gracz w nią wchodzi
  const c = ru.crack(35, 5, 0, 8);
  assert.ok(c, "szczelina");
  assert.equal(ru.crack(45, 25, 0, 8), null, "nie pod nogami gracza");
  play(r, ru, 2);
  // gracz idzie do szczeliny (krokami - strażnik ruchu nie pozwala na teleport)
  for (let i = 1; i <= 10; i++) {
    r.sim.handle("far", "m", { x: 45 - i, y: 0, z: 25 - i * 2, ry: 0, a: "walk" });
    play(r, ru, 0.1);
  }
  play(r, ru, 3);
  assert.ok(r.said.some((t) => /Gracz_far wpadł do lawy/.test(t)), "lawa");
  // moderator w walce (Ban Hammer, latanie) i bot - bez obrażeń
  r.sim.join("mod", { userId: 70, username: "Moder", avatar: DEFAULT_AVATAR, isOwner: false });
  r.sim.actorJoin("bot", { userId: 71, username: "GutoKid", avatar: DEFAULT_AVATAR, isOwner: false });
  r.advance(3);
  assert.ok(r.sim.battleGear("mod", true, BAN_HAMMER.id));
  for (const sid of ["mod", "bot"]) assert.equal(r.sim.envDamage(sid, 500, "test"), null, sid);
  ru.restore();
  // siła 1: pokaz bez obrażeń
  const ru1 = new WorldRuin(r.sim, { power: 1, seed: 1, center: [0, 0, 0] });
  r.sim.handle("far", "m", { x: 45, y: 0, z: 25, ry: 0, a: "idle" });
  r.advance(4);
  const far = r.sim.players.get("far")!;
  const hp = far.hp;
  ru1.meteor([45, 0, 25], 0.5, 6);
  play(r, ru1, 2);
  assert.equal(far.hp, hp, "siła 1 - nikt nie ginie");
  ru1.restore();
  r.done();
});

test("gracz wchodzący w trakcie widzi to samo: niebo i ogień (ruin) oraz gruz w init", () => {
  const { r } = setup();
  const ru = new WorldRuin(r.sim, { power: 2, seed: 2, center: [0, 0, 0] });
  ru.setSky({ sky: 0.7, rift: 0.3, stage: "piekło" });
  ru.ignite(30, 0, 30, 2, 20);
  ru.crater(-30, 0, 30, 3);
  play(r, ru, 1);
  r.join("late");
  const toLate = r.sent.filter((s) => s.sid === "late");
  const init = toLate.find((s) => s.type === "init")!.msg as { world: { parts: Part[] } };
  assert.ok(init.world.parts.some((p) => p.id.startsWith("@ruin-k")), "krater w świecie od razu");
  const st = toLate.find((s) => s.type === "ruin")!.msg as RuinState;
  assert.equal(st.sky, 0.7);
  assert.equal(st.rift, 0.3);
  assert.equal(st.fires.length, 1);
  ru.restore();
  r.join("after");
  assert.ok(!r.sent.some((s) => s.sid === "after" && s.type === "ruin"), "po walce nikt nie dostaje stanu końca świata");
  r.done();
});

test("stan od serwera i piekielne niebo: bezpieczne liczby, mieszanie kolorów", () => {
  assert.deepEqual(cleanRuin(null), { ...RUIN_OFF, fires: [] });
  const c = cleanRuin({ on: true, sky: 7, rift: -1, embers: NaN, rumble: 0.5, stage: "x".repeat(99), fires: [[1, 2, 3, 99], [1, "a", 3, 1], "zło"] });
  assert.equal(c.sky, 1);
  assert.equal(c.rift, 0);
  assert.equal(c.embers, 0);
  assert.equal(c.stage.length, 24);
  assert.deepEqual(c.fires, [[1, 2, 3, 8]]);
  assert.equal(hellMix("#3d8fe0", 0), "#3d8fe0");
  assert.equal(hellMix("#3d8fe0", 1), "#e2410f");
  const d = hellSkyDef(null, "#8ec8ff", 0.5);
  assert.match(d.top, /^#[0-9a-f]{6}$/);
  assert.ok(d.light < 1 && d.light > 0.7);
});
