// Walka anime: bot Predator kontra boty GutoKid / ??? - cały pokaz w symulacji gry (dołączenie, lot, Ban Hammer,
// trafienie, znikanie, komunikaty "opuścił grę"), bez ruszania prawdziwego gracza.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_AVATAR } from "../catalog.ts";
import { ANIME_ANIMS, BAN_HAMMER, builtinAnimation, findAnimation, findTool } from "../animePack.ts";
import { isBotAccount } from "../cheats.ts";
import { baseplate, sanitizeWorld } from "../world.ts";
import { AnimeDuel } from "./animeDuel.ts";
import { run } from "./simHarness.ts";

const PRED = { sid: "bot-1", userId: 1, username: "Predator", avatar: DEFAULT_AVATAR };

function setup(victims: { sid: string; name: string }[]) {
  const r = run(sanitizeWorld({ parts: [baseplate()] }));
  r.join("h");
  r.advance(4);
  for (const v of victims) {
    const p = r.sim.actorJoin(v.sid, { userId: 10 + v.sid.length, username: v.name, avatar: DEFAULT_AVATAR, isOwner: false, admin: false, owned: [] });
    assert.ok(p);
    // bot stoi na ziemi kawałek od spawnu
    p.x += 4;
    p.y = r.sim.groundBelow(p.x, p.y, p.z) ?? p.y;
  }
  return r;
}

/** cała walka krokami po 0.1 s (zegar gry idzie razem z nią) */
function play(r: ReturnType<typeof setup>, d: AnimeDuel, maxSecs = 120) {
  const ys = new Map<string, number>();
  let left: string[] = [];
  for (let i = 0; i < maxSecs * 10 && !d.done; i++) {
    d.step(0.1);
    r.advance(0.1);
    for (const p of r.sim.players.values()) ys.set(p.sid, Math.max(ys.get(p.sid) ?? -1e9, p.y));
    left = d.events.filter((e) => e.startsWith("left:"));
  }
  return { ys, left };
}

test("pakiet anime: wszystkie animacje mają klatki, Ban Hammer jest zrobiony z części", () => {
  for (const name of ["pose-start", "fly-start", "dash", "combo", "block", "dodge", "clash", "hammer-draw", "hammer-swing", "hammer-smash", "hit-react", "look-hands", "salute", "bow", "wave"]) {
    const a = findAnimation([], "@anime-" + name);
    assert.ok(a, name);
    assert.ok(a.keyframes.length >= 2 && a.duration > 0, name);
    for (const k of a.keyframes) assert.ok(k.t >= 0 && k.t <= a.duration + 1e-9, name);
  }
  assert.equal(new Set(ANIME_ANIMS.map((a) => a.id)).size, ANIME_ANIMS.length);
  assert.equal(builtinAnimation("anime: dash")?.id, "@anime-dash");
  assert.ok((BAN_HAMMER.parts?.length ?? 0) >= 6);
  assert.equal(BAN_HAMMER.damage, 0);
  assert.equal(findTool([], BAN_HAMMER.id), BAN_HAMMER);
  assert.equal(findTool([], "@nie-ma"), null);
});

test("konta botów: GutoKid, ??? i Predator (ale cheaty dalej tylko dla GutoKid i ???)", () => {
  for (const n of ["GutoKid", "???", "Predator", "predator"]) assert.equal(isBotAccount(n), true, n);
  for (const n of ["Kiti_9", "Predator2", "", null]) assert.equal(isBotAccount(n), false, String(n));
});

test("walka z GutoKid: lot, Ban Hammer, trafienie, znikanie, komunikaty i wyjście Predatora", () => {
  const r = setup([{ sid: "bot-g", name: "GutoKid" }]);
  const human = r.sim.players.get("h")!;
  const humanAt = { x: human.x, y: human.y, z: human.z };
  const ground = r.sim.players.get("bot-g")!.y;
  const left: string[] = [];
  const d = new AnimeDuel(r.sim, { predator: PRED, victims: ["bot-g"], seed: 7, onLeave: (s) => left.push(s) });
  assert.ok(d.length >= 40 && d.length <= 60, `długość walki ${d.length}`);
  const { ys } = play(r, d);
  assert.ok(d.done);
  assert.deepEqual(
    d.events.filter((e) => !e.startsWith("clash")),
    ["join", "fly", "hammer", "hit:GutoKid", "fade:GutoKid", "left:GutoKid", "wave", "left:Predator"],
  );
  assert.ok(d.events.includes("clash"));
  // latali wysoko nad ziemią
  assert.ok(ys.get("bot-1")! > ground + 4, "Predator latał");
  assert.ok(ys.get("bot-g")! > ground + 4, "GutoKid latał");
  // boty opuściły grę z komunikatem systemowym
  assert.ok(r.said.includes("GutoKid opuścił grę"));
  assert.ok(r.said.includes("Predator opuścił grę"));
  assert.ok(r.said.indexOf("GutoKid opuścił grę") < r.said.indexOf("Predator opuścił grę"));
  assert.deepEqual(left, ["bot-g", "bot-1"]);
  assert.ok(!r.sim.players.has("bot-1") && !r.sim.players.has("bot-g"));
  // Ban Hammer w ręce, animacje z pakietu, efekty: smuga, fala, trafienie, znikanie trafionego
  assert.ok(r.sent.some((s) => s.type === "eq" && (s.msg as { tool: string }).tool === BAN_HAMMER.id));
  const anims = new Set(r.sent.filter((s) => s.type === "panim").map((s) => (s.msg as { anim: string | null }).anim));
  for (const a of ["dash", "combo", "block", "dodge", "clash", "hammer-draw", "hammer-smash", "hit-react", "look-hands", "salute", "wave", "fly-start"]) assert.ok(anims.has("@anime-" + a), a);
  const fx = r.sent.filter((s) => s.type === "afx").map((s) => s.msg as { k: string; sid?: string });
  for (const k of ["trail", "wave", "impact", "summon"]) assert.ok(fx.some((f) => f.k === k), k);
  assert.ok(fx.some((f) => f.k === "dissolve" && f.sid === "bot-g"));
  // prawdziwy gracz nietknięty: jest w grze, ma pełne zdrowie, nikt go nie przesuwał ani nie wyrzucił
  const h = r.sim.players.get("h")!;
  assert.equal(h.hp, h.maxHp);
  assert.deepEqual({ x: h.x, y: h.y, z: h.z }, humanAt);
  assert.equal(r.kicked.length, 0);
  assert.equal(r.sent.filter((s) => s.sid === "h" && s.type === "tp").length, 0);
  // bez krwi
  assert.ok(!r.sent.some((s) => s.type === "fx" && (s.msg as { kind: string }).kind === "blood"));
  r.done();
});

test("dwa boty naraz: Predator załatwia je po kolei w niecałą minutę", () => {
  const r = setup([{ sid: "bot-g", name: "GutoKid" }, { sid: "bot-u", name: "???" }]);
  const d = new AnimeDuel(r.sim, { predator: PRED, victims: ["bot-g", "bot-u"], seed: 3 });
  assert.ok(d.length >= 40 && d.length <= 60, `długość walki ${d.length}`);
  play(r, d);
  const order = d.events.filter((e) => /^(hit|fade|left):/.test(e));
  assert.deepEqual(order, ["hit:GutoKid", "fade:GutoKid", "left:GutoKid", "hit:???", "fade:???", "left:???", "left:Predator"]);
  assert.ok(r.said.includes("??? opuścił grę"));
  r.done();
});

test("walka tylko z botami: zwykły gracz nie może być ofiarą", () => {
  const r = setup([]);
  const d = new AnimeDuel(r.sim, { predator: PRED, victims: ["h"] });
  assert.ok(d.done, "gracz bez flagi bota - walki nie ma");
  assert.ok(!r.sim.players.has("bot-1"));
  r.done();
});

test("przerwanie walki: Predator wychodzi, GutoKid wraca na ziemię i zostaje w grze", () => {
  const r = setup([{ sid: "bot-g", name: "GutoKid" }]);
  const ground = r.sim.players.get("bot-g")!.y;
  const d = new AnimeDuel(r.sim, { predator: PRED, victims: ["bot-g"], seed: 1 });
  for (let i = 0; i < 120; i++) d.step(0.1);
  assert.ok(r.sim.players.get("bot-g")!.y > ground + 2, "w powietrzu");
  d.stop();
  assert.ok(d.done);
  assert.ok(!r.sim.players.has("bot-1"));
  const g = r.sim.players.get("bot-g")!;
  assert.ok(Math.abs(g.y - ground) < 1.5, `na ziemi (${g.y} vs ${ground})`);
  r.done();
});

test("bot w grze: strażnik ruchu go nie cofa i nie dostaje obrażeń", () => {
  const r = setup([{ sid: "bot-g", name: "GutoKid" }]);
  r.sim.actorMove("bot-g", 0, 40, 0, 0, "fly");
  r.advance(1);
  r.sim.handle("bot-g", "m", { x: 300, y: 80, z: 300, ry: 0, a: "idle" });
  assert.equal(r.sent.filter((s) => s.sid === "bot-g" && s.type === "tp").length, 0);
  assert.equal(r.sim.players.get("bot-g")!.y >= 40, true, "zostaje w powietrzu");
  // zwykły gracz nie może użyć actorMove
  const h = r.sim.players.get("h")!;
  const hx = h.x;
  r.sim.actorMove("h", 500, 500, 500, 0, "fly");
  assert.equal(r.sim.players.get("h")!.x, hx);
  r.done();
});
