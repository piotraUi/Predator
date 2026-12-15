// Walka anime: bot Predator kontra boty GutoKid / ??? - cały pokaz w symulacji gry (dołączenie, lot, Ban Hammer,
// trafienie, znikanie, komunikaty "opuścił grę"), bez ruszania prawdziwego gracza.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_AVATAR } from "../catalog.ts";
import { ANIME_ANIMS, BAN_HAMMER, builtinAnimation, findAnimation, findTool } from "../animePack.ts";
import { isBotAccount } from "../cheats.ts";
import { baseplate, sanitizeWorld } from "../world.ts";
import { AnimeDuel } from "./animeDuel.ts";
import { bodyGap, bodyPush, MIN_GAP } from "./choreo.ts";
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

test("walka bez przenikania: ciała trzymają odstęp, dash kończy się przed przeciwnikiem", () => {
  for (const seed of [1, 2, 3, 7, 11]) {
    const r = setup([{ sid: "bot-g", name: "GutoKid" }, { sid: "bot-u", name: "???" }]);
    const d = new AnimeDuel(r.sim, { predator: PRED, victims: ["bot-g", "bot-u"], seed });
    const playing = new Map<string, string | null>();
    let seen = 0;
    for (let i = 0; i < 1200 && !d.done; i++) {
      d.step(0.1);
      r.advance(0.1);
      for (const s of r.sent.slice(seen)) if (s.type === "panim") playing.set((s.msg as { sid: string }).sid, (s.msg as { anim: string | null }).anim);
      seen = r.sent.length;
      const list = [...r.sim.players.values()];
      for (const a of list)
        for (const b of list) {
          if (a.sid >= b.sid || (!a.actor && !b.actor)) continue;
          const gap = bodyGap([a.x, a.y, a.z], [b.x, b.y, b.z]);
          assert.ok(gap >= MIN_GAP - 0.05, `seed ${seed}, t=${d.t.toFixed(1)}: ${a.username} i ${b.username} za blisko (${gap.toFixed(2)})`);
        }
      // pochylony dash tylko z daleka (głowy pochylonych postaci nie wchodzą w siebie)
      for (const a of list.filter((p) => p.actor && playing.get(p.sid) === "@anime-dash"))
        for (const b of list.filter((p) => p.actor && p !== a)) {
          const dist = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
          assert.ok(dist > 6, `seed ${seed}, t=${d.t.toFixed(1)}: dash ${a.username} tuż przy ${b.username} (${dist.toFixed(2)})`);
        }
    }
    assert.ok(d.done);
    r.done();
  }
});

test("bodyPush / bodyGap: odstęp tylko, gdy ciała są na tej samej wysokości", () => {
  assert.equal(bodyPush([0, 0, 0], [5, 0, 0]), null);
  const p = bodyPush([1, 0, 0], [0, 0, 0])!;
  assert.ok(Math.abs(p[0] - (MIN_GAP - 1)) < 1e-9 && p[1] === 0);
  assert.equal(bodyPush([0, 10, 0], [0, 0, 0]), null, "jeden wysoko nad drugim");
  assert.ok(bodyPush([0, 0, 0], [0, 0, 0]), "w tym samym miejscu - rozsuwa");
  assert.equal(bodyGap([0, 6, 0], [0, 0, 0]), Infinity);
});

test("stopy na powierzchni: grube klocki, podwórko otoczone budynkami, lądowanie po trafieniu", () => {
  // podwórko 12×12 na płycie, dookoła wysokie "budynki" (bloki wysokości 6) - Predator zaczyna 16 jednostek dalej, czyli NA budynku
  const top = 6;
  const blocks = [
    { x: 0, z: 26, sx: 64, sz: 40 },
    { x: 0, z: -26, sx: 64, sz: 40 },
    { x: 26, z: 0, sx: 40, sz: 12 },
    { x: -26, z: 0, sx: 40, sz: 12 },
  ].map((b, i) => ({ id: "dom" + i, name: "Dom" + i, shape: "box" as const, kind: "normal" as const, x: b.x, y: top / 2, z: b.z, sx: b.sx, sy: top, sz: b.sz, ry: 0, color: "#888888", transparency: 0, collide: true }));
  const world = sanitizeWorld({ parts: [baseplate(), ...blocks] });
  const r = run(world);
  r.join("h");
  r.advance(1);
  const base = r.sim.standHeight(0, 0, 3)!;
  // standHeight: w środku grubego klocka nie stoimy na płycie pod nim, tylko na jego wierzchu
  assert.ok(Math.abs(r.sim.standHeight(0, 26, base + 1)! - (base + top)) < 0.01, "na wierzchu budynku");
  assert.ok(Math.abs(r.sim.standHeight(0, 0, base + 2)! - base) < 0.01, "na podwórku");
  assert.equal(r.sim.bodyFree(0, base + 1, 26), false);
  assert.equal(r.sim.bodyFree(0, base + top, 26), true);
  const g = r.sim.actorJoin("bot-g", { userId: 20, username: "GutoKid", avatar: DEFAULT_AVATAR, isOwner: false, admin: false, owned: [] })!;
  for (const seed of [1, 4, 9]) {
    // bot "wisi" trochę nad podwórkiem (jak po wejściu na spawn) - walka stawia go na ziemi
    r.sim.actorMove("bot-g", 0, base + 2.5, 0, 0, "idle");
    const d = new AnimeDuel(r.sim, { predator: PRED, victims: ["bot-g"], seed });
    d.step(0.05);
    const p = r.sim.players.get("bot-1")!;
    const expect = r.sim.standHeight(p.x, p.z, p.y)!;
    assert.ok(Math.abs(p.y - expect) < 0.01, `seed ${seed}: Predator stoi na wierzchu (${p.y} vs ${expect})`);
    assert.ok(r.sim.bodyFree(p.x, p.y, p.z), `seed ${seed}: Predator nie jest w klocku`);
    assert.ok(Math.abs(g.y - base) < 0.01, `seed ${seed}: GutoKid na podwórku (${g.y})`);
    // cała walka do lądowania trafionego: zawsze nad podłogą, a po lądowaniu stopy na wierzchu
    let landed = false;
    for (let i = 0; i < 900 && !d.events.some((e) => e.startsWith("fade:")); i++) {
      d.step(0.1);
      r.advance(0.1);
      for (const q of [g, r.sim.players.get("bot-1")]) {
        if (!q) continue;
        const floor = r.sim.groundBelow(q.x, q.y - 0.5, q.z, 3);
        assert.ok(floor === null || q.y >= floor - 0.01, `seed ${seed}, t=${d.t.toFixed(1)}: ${q.username} w podłodze`);
      }
      landed = true;
    }
    assert.ok(landed);
    const land = r.sim.standHeight(g.x, g.z, g.y)!;
    assert.ok(Math.abs(g.y - land) < 0.05, `seed ${seed}: trafiony GutoKid wylądował stopami na wierzchu (${g.y.toFixed(2)} vs ${land.toFixed(2)})`);
    assert.ok(r.sim.bodyFree(g.x, g.y, g.z), `seed ${seed}: GutoKid nie jest w klocku`);
    d.stop();
    // przerwana walka: GutoKid zostaje w grze, na powierzchni
    if (r.sim.players.has("bot-g")) assert.ok(r.sim.bodyFree(g.x, g.y, g.z));
    else break;
  }
  r.done();
});

test("Ban Hammer w dłoni: pojawia się przy uniesionej ręce i jest w ręce przy każdym zamachu do końca walki", () => {
  const r = setup([{ sid: "bot-g", name: "GutoKid" }]);
  const d = new AnimeDuel(r.sim, { predator: PRED, victims: ["bot-g"], seed: 5 });
  const at = (type: string, pred: (m: Record<string, unknown>) => boolean) => r.sent.filter((s) => s.type === type && pred(s.msg as Record<string, unknown>));
  let drawAt = -1, eqAt = -1;
  const swingsWithHammer: boolean[] = [];
  for (let i = 0; i < 900 && !d.done; i++) {
    const before = r.sent.length;
    d.step(0.1);
    r.advance(0.1);
    const now = r.sent.slice(before);
    if (drawAt < 0 && now.some((s) => s.type === "panim" && (s.msg as { anim: string }).anim === "@anime-hammer-draw")) drawAt = d.t;
    if (eqAt < 0 && now.some((s) => s.type === "eq" && (s.msg as { tool: string }).tool === BAN_HAMMER.id)) eqAt = d.t;
    for (const s of now) if (s.type === "act" && (s.msg as { sid: string }).sid === "bot-1") swingsWithHammer.push((s.msg as { tool: string }).tool === BAN_HAMMER.id && r.sim.players.get("bot-1")?.tool === BAN_HAMMER.id);
  }
  assert.ok(drawAt > 0 && eqAt > 0);
  // ręka jest w górze w 0.4 s animacji wyciągnięcia - wtedy młot pojawia się w dłoni (nie wcześniej i nie dużo później)
  assert.ok(eqAt - drawAt >= 0.3 && eqAt - drawAt <= 0.6, `młot w dłoni ${(eqAt - drawAt).toFixed(2)} s po starcie wyciągania`);
  assert.ok(swingsWithHammer.length >= 3 && swingsWithHammer.every(Boolean), "każdy zamach z młotem w ręce");
  // przed każdym zamachem serwer przypomina graczom, co Predator trzyma (np. ktoś wszedł w trakcie walki)
  assert.ok(at("eq", (m) => m.sid === "bot-1" && m.tool === BAN_HAMMER.id).length >= 3);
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
