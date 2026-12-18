// Hard Obby: bot przechodzi całą grę na prawdziwej fizyce (shared/physics.ts) i prawdziwej symulacji
// serwera (skrypty Lua ruszają przeszkodami), a osobno liczone jest okno odbicia każdego skoku.
import { guiEl } from "../gui.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildHardObby, demoHardObby, type Waypoint } from "../demos/hardObby.ts";
import { CollisionWorld, sdf, stepBody, type Body } from "../physics.ts";
import { sanitizeWorld } from "../world.ts";
import type { Part, WorldData } from "../types.ts";
import { run } from "./simHarness.ts";
import { GameSim } from "./gameSim.ts";
import { DEFAULT_AVATAR } from "../catalog.ts";
import type { PlayerData } from "./playerData.ts";

const DT = 1 / 60;
/** odległość od wirnika, przy której bot uznaje go za trafienie */
const LIMIT = 1.2;
const SPEED = 16;
const JUMP = 50;
const G = 196.2;

function steer(body: Body, tx: number, tz: number) {
  const dx = tx - body.x, dz = tz - body.z, d = Math.hypot(dx, dz);
  const v = d < 1e-6 ? 0 : Math.min(SPEED, d / DT);
  body.vx = d ? (dx / d) * v : 0;
  body.vz = d ? (dz / d) * v : 0;
  return d;
}

test("Hard Obby: dane gry przechodzą sprawdzanie serwera", () => {
  const data = demoHardObby();
  const clean = sanitizeWorld(data);
  assert.equal(clean.parts.length, data.parts.length);
  assert.equal(clean.guis?.length, 3);
  assert.equal(clean.sounds?.length, 1);
  assert.equal(clean.badges?.length, data.badges?.length);
});

test("Hard Obby: każdy skok ma okno odbicia (co najmniej 1 jednostka = 62 ms)", () => {
  const w = buildHardObby();
  const byId = (key: string) => w.parts.find((p) => p.id === key) ?? w.parts.find((p) => p.name === key)!;
  const world = new CollisionWorld(w.parts.filter((p) => p.kind !== "kill"));
  const windows: { stage: number; to: string; window: number }[] = [];
  for (let i = 1; i < w.route.length; i++) {
    const wp = w.route[i], prev = w.route[i - 1];
    if (wp.jumpZ === undefined) continue;
    let a = byId(prev.part);
    const b = byId(wp.part);
    // z promu i windy skacze się, gdy dojadą na miejsce
    if (prev.wait?.kind === "near") {
      a = { ...a, [prev.wait.axis]: prev.wait.at };
      world.set(a);
    }
    if (a === b) continue; // przeskok nad lawą na tej samej platformie - sprawdza go bot
    let ok = 0;
    for (let lead = -1; lead <= 4; lead += 0.25) {
      const body: Body = { x: a.x + prev.dx, y: a.y + a.sy / 2, z: Math.max(a.z + prev.dz, wp.jumpZ + lead + 0.05), vx: 0, vy: 0, vz: 0, onGround: true };
      body.z = Math.min(body.z, a.z + a.sz / 2);
      let jumped = false;
      for (let f = 0; f < 240; f++) {
        steer(body, b.x + wp.dx, b.z + wp.dz);
        if (!jumped && body.onGround && body.z <= wp.jumpZ - 0.5 + lead) {
          body.vy = JUMP;
          body.onGround = false;
          jumped = true;
        }
        const res = stepBody(world, body, DT, G);
        if (jumped && res.landedOn?.id === b.id) {
          ok++;
          break;
        }
        if (body.y < a.y - 12) break;
      }
    }
    windows.push({ stage: wp.stage, to: b.name, window: ok * 0.25 });
  }
  const worst = [...windows].sort((x, y) => x.window - y.window).slice(0, 8);
  console.log(`skoków: ${windows.length}, najtrudniejsze:`, worst.map((x) => `etap ${x.stage} -> ${x.to}: ${x.window}`).join("; "));
  assert.deepEqual(windows.filter((x) => x.window < 1), []);
});

/** gra jak klient: fizyka postaci, dotykanie, śmierć w lawie, ruch przeszkód z serwera */
function playthrough(data: WorldData, seed: number) {
  // identyfikatory klocków są losowe - trasę z tej budowy dopasowujemy po kolejności klocków
  const ref = buildHardObby();
  const live = structuredClone(data.parts) as Part[];
  const world = new CollisionWorld(live);
  const find = (key: string) => {
    const i = ref.parts.findIndex((p) => p.id === key);
    return i >= 0 ? live[i] : live.find((p) => p.name === key)!;
  };
  const wps = ref.route;
  const byId = new Map(live.map((p) => [p.id, p]));
  const bars = live.filter((p) => /^Wirnik/.test(p.name));

  const h = run(data);
  const spawn = live.find((p) => p.kind === "spawn")!;
  const start = () => ({ x: spawn.x, y: spawn.y + spawn.sy / 2 + 0.2, z: spawn.z });
  const body: Body = { ...start(), vx: 0, vy: 0, vz: 0, onGround: false };
  let rnd = seed;
  const random = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647;
  const send = () => h.sim.handle("a", "m", { x: body.x, y: body.y, z: body.z, ry: 0, a: "idle" });

  h.join("a");
  h.advance(0.5);
  const menu = data.guis!.find((g) => g.name === "Menu")!;
  h.sim.handle("a", "gui", { g: menu.id, e: guiEl(menu, "Graj")!.id });

  let rel = [0, 0];
  let read = 0, ground: string | null = null, touching = new Set<string>();
  let i = 0, stage = 0, dead = 0, jumped = false, released = false, wpFrames = 0, idle = Math.floor(random() * 600), frame = 0, tick = 0;
  const deaths: Record<number, number> = {};
  const lastY = new Map<string, number>();
  const seenAt = new Map<string, number>();
  const messages = () => {
    for (; read < h.sent.length; read++) {
      const m = h.sent[read];
      if (m.type === "tp") Object.assign(body, m.msg, { vx: 0, vy: 0, vz: 0 });
      if (m.type !== "part") continue;
      for (const { tw: _tw, ...c } of m.msg as (Partial<Part> & { id: string; tw?: number })[]) {
        const p = byId.get(c.id);
        if (!p) continue;
        if (c.id === ground && body.onGround) {
          body.x += (c.x ?? p.x) - p.x;
          body.y += (c.y ?? p.y) - p.y;
          body.z += (c.z ?? p.z) - p.z;
        }
        if (p.collide === false && c.collide === true) seenAt.set(p.id, frame);
        lastY.set(p.id, p.y);
        lastY.set(p.id + "x", p.x);
        Object.assign(p, c);
        world.set(p);
      }
    }
  };
  const ready = (wp: Waypoint) => {
    const t = find(wp.part);
    const c = wp.wait!;
    // wyspy w bok: skacze się, gdy platforma właśnie nadjeżdża do środka (jak zrobiłby to człowiek)
    if (c.kind === "near" && c.axis === "x") return Math.abs(t.x - c.at) <= 5 && Math.abs(t.x - c.at) < Math.abs((lastY.get(t.id + "x") ?? t.x) - c.at);
    if (c.kind === "near") return Math.abs(t[c.axis] - c.at) <= c.tol;
    if (c.kind === "fresh") return t.collide && frame - (seenAt.get(t.id) ?? -999) < 12;
    const l = find(c.part);
    return l.y >= c.minY && l.y >= (lastY.get(l.id) ?? 0);
  };
  // przed wskoczeniem na tarczę: czekaj, aż w miejscu lądowania nie będzie za chwilę wirnika
  const landingFree = (x: number, y: number, z: number) =>
    bars.every((bar) => {
      const speed = ref.spinners.find((q) => q.name === bar.name)!.speed;
      return [0.5, 0.7, 0.9, 1.1].every((s) => {
        const turned = new CollisionWorld([{ ...bar, ry: bar.ry + speed * s }]).get(bar.id)!;
        return sdf(turned, x, bar.y, z) > 2 || Math.abs(bar.y - y) > 4;
      });
    });
  /** czy idąc dalej (i skacząc w klatce jumpAt, -1 = bez skoku) gracz nie wpadnie na wirnik */
  const survives = (from: Body, x: number, z: number, jumpAt: number) => {
    const b = { ...from };
    const near = bars.filter((bar) => Math.abs(bar.z - from.z) < 20 && Math.abs(bar.y - from.y) < 10);
    for (let f = 0; f < (jumpAt < 0 ? 24 : jumpAt + 34); f++) {
      steer(b, x, z);
      if (f === jumpAt && b.onGround) {
        b.vy = JUMP;
        b.onGround = false;
      }
      stepBody(world, b, DT, G);
      for (const bar of near) {
        const speed = ref.spinners.find((q) => q.name === bar.name)!.speed;
        const box = new CollisionWorld([{ ...bar, ry: bar.ry + speed * f * DT }]).get(bar.id)!;
        if ([0.9, 2.6, 4.3].some((h) => sdf(box, b.x, b.y + h, b.z) < LIMIT)) return false;
      }
    }
    return true;
  };
  const next = () => {
    i++;
    jumped = released = false;
    wpFrames = 0;
  };
  const maxFrames = 60 * 60 * 30;
  for (; frame < maxFrames && i < wps.length; frame++) {
    // serwer: 20 klatek na sekundę
    tick += DT;
    while (tick >= 0.05) {
      tick -= 0.05;
      h.advance(0.05);
    }
    messages();
    if (dead) {
      if (--dead === 0) {
        Object.assign(body, start(), { vx: 0, vy: 0, vz: 0 });
        h.sim.handle("a", "respawned", {});
        messages();
        i = stage === 0 ? 0 : wps.findIndex((w) => w.part === `Punkt_${stage}`) + 1;
        jumped = released = false;
        wpFrames = 0;
        idle = Math.floor(random() * 180);
      }
      continue;
    }
    const wp = wps[i];
    const t = find(wp.part);
    let tx = t.x + wp.dx, tz = t.z + wp.dz;
    if (idle > 0) {
      idle--;
      body.vx = body.vz = 0;
    } else if (!released && ((wp.wait && !ready(wp)) || (wp.dodge && wp.jumpZ !== undefined && !landingFree(tx, t.y, tz)))) {
      // w czasie skoku na jadącej platformie gracz leci razem z nią
      if (body.onGround) {
        body.vx = body.vz = 0;
        rel = [body.x - t.x, body.z - t.z];
        if (wp.weave !== undefined) steer(body, t.x + (t.z > wp.weave ? 1.8 : -1.8), t.z);
      } else steer(body, t.x + rel[0], t.z + rel[1]);
    } else {
      released = true;
      // za pierwszym razem odbicie z różnym wyprzedzeniem, jak człowiek
      steer(body, tx, tz);
      if (wp.jumpZ !== undefined && !jumped && body.onGround && body.z <= wp.jumpZ - 0.6) {
        body.vy = JUMP;
        body.onGround = false;
        jumped = true;
      }
    }
    // wirniki: gracz przewiduje, czy zdąży przejść, czy musi teraz podskoczyć
    if (wp.dodge && body.onGround && idle === 0 && !survives(body, tx, tz, -1)) {
      const jumps = [0, 2, 4, 6].map((k) => survives(body, tx, tz, k));
      if (jumps[0] && !jumps[1]) {
        body.vy = JUMP;
        body.onGround = false;
      } else if (!jumps.some(Boolean)) {
        // ani iść, ani przeskoczyć: stój i poczekaj, a gdy belka dojeżdża - skocz w miejscu
        if (survives(body, body.x, body.z, -1)) body.vx = body.vz = 0;
        else if (survives(body, body.x, body.z, 0)) {
          body.vx = body.vz = 0;
          body.vy = JUMP;
          body.onGround = false;
        }
      }
    }
    const res = stepBody(world, body, DT, G);
    ground = res.landedOn?.id ?? null;
    const bounced = res.landedOn?.kind === "bounce";
    if (bounced) body.vy = 110;
    if (frame % 3 === 0) send();
    const nowTouch = new Set(res.touched.map((p) => p.id));
    let killed = false;
    for (const p of res.touched) if (p.kind === "kill") killed = true;
    for (const id of nowTouch)
      if (!touching.has(id)) {
        send();
        h.sim.handle("a", "touch", id);
      }
    touching = nowTouch;
    const m = /^Punkt_(\d)$/.exec(res.landedOn?.name ?? "");
    if (m) stage = Math.max(stage, Number(m[1]));
    if (killed || ++wpFrames > 60 * 25) {
      deaths[stage] = (deaths[stage] ?? 0) + 1;
      if ((deaths[stage] ?? 0) > 60) return { done: false, at: `etap ${stage}, punkt ${i} (${t.name}) @ ${body.x.toFixed(1)},${body.y.toFixed(1)},${body.z.toFixed(1)}`, deaths, h, seconds: frame / 60 };
      h.sim.handle("a", "died", {});
      dead = 180;
      continue;
    }
    tx = t.x + wp.dx;
    tz = t.z + wp.dz;
    const there = Math.hypot(tx - body.x, tz - body.z) < 0.6;
    if (wp.part.startsWith("Trampolina") ? bounced : there && body.onGround && released && (wp.jumpZ === undefined || jumped)) next();
  }
  h.advance(1);
  return { done: i >= wps.length, at: `punkt ${i}`, deaths, h, seconds: frame / 60 };
}

for (const seed of [12345, 777, 2024, 31337]) test(`Hard Obby: bot przechodzi cały tor do mety (start ${seed})`, () => {
  const r = playthrough(demoHardObby(), seed);
  console.log(`czas bota: ${r.seconds.toFixed(0)} s, upadki wg etapu:`, JSON.stringify(r.deaths), r.done ? "META" : "STOP: " + r.at);
  const errors = [...r.h.errors];
  const badges = [...r.h.badges];
  const said = [...r.h.said];
  r.h.done();
  assert.deepEqual(errors, []);
  assert.ok(r.done, r.at);
  assert.ok(badges.some((b) => b.endsWith(":Hard Obby")), badges.join());
  assert.ok(said.some((s) => s.includes("ukończył(a) Hard Obby")));
});

test("Hard Obby: punkty kontrolne, upadki, zapis i przyciski", () => {
  const data = demoHardObby();
  const saves = new Map<number, PlayerData>();
  const errors: string[] = [];
  let tp: { x: number; y: number; z: number } | null = null;
  let texts: Record<string, string> = {};
  const realNow = Date.now;
  let clock = realNow();
  Date.now = () => clock;
  const sim = new GameSim(
    data,
    {
      send: (_sid, type, msg) => {
        if (type === "tp") tp = msg as typeof tp;
        if (type === "gui") {
          const m = msg as { text?: Record<string, string>; props?: Record<string, { Text?: unknown }> };
          texts = { ...(m.text ?? {}), ...Object.fromEntries(Object.entries(m.props ?? {}).filter(([, p]) => typeof p.Text === "string").map(([k, p]) => [k, p.Text as string])) };
        }
        const m = msg as { error?: boolean; text?: string };
        if (type === "log" && m.error) errors.push(String(m.text));
      },
      broadcast: () => {},
      storage: { load: (id) => saves.get(id) ?? {}, save: (id, d) => void saves.set(id, d) },
    },
    { id: 1, name: "test", ownerName: "Twórca" },
  );
  const advance = (s: number) => {
    for (let i = 0; i < s * 20; i++) (clock += 50), sim.tick();
  };
  const join = () => sim.join("a", { userId: 5, username: "Gracz", avatar: DEFAULT_AVATAR, isOwner: true });
  const click = (gui: string, name: string) => {
    const g = data.guis!.find((x) => x.name === gui)!;
    sim.handle("a", "gui", { g: g.id, e: guiEl(g, name)!.id });
    advance(0.1);
  };
  const part = (name: string) => data.parts.find((p) => p.name === name)!;
  const touch = (name: string) => {
    const p = part(name);
    advance(2);
    // jak po teleporcie ze skryptu: ustawiamy gracza przy klocku (strażnik ruchu nie blokuje)
    Object.assign(sim.players.get("a")!, { x: p.x, y: p.y + 1, z: p.z });
    sim.handle("a", "touch", p.id);
    advance(0.1);
  };
  join();
  click("Menu", "Graj");
  touch("Punkt_3"); // przeskoczenie etapów się nie liczy
  assert.ok(!saves.get(5)?.etap);
  touch("Punkt_1");
  touch("Punkt_2");
  assert.equal(saves.get(5)!.etap, 2);
  sim.handle("a", "died", {});
  tp = null;
  sim.handle("a", "respawned", {});
  advance(0.2);
  assert.ok(tp && Math.abs((tp as { z: number }).z - part("Punkt_2").z - 2) < 0.01, "powrót na punkt kontrolny");
  assert.equal(saves.get(5)!.upadki, 1);
  click("HUD", "Wroc");
  click("HUD", "Pomoc");
  sim.leave("a");
  join();
  advance(0.2);
  assert.ok(Object.values(texts).some((t) => t.includes("etap 2/9")), "menu pokazuje zapis");
  click("Menu", "Graj");
  for (let i = 3; i <= 9; i++) touch("Punkt_" + i);
  touch("Meta");
  assert.ok((saves.get(5)!.rekord as number) > 0, "rekord zapisany");
  sim.leave("a");
  assert.equal(saves.get(5)!.etap, 0, "po mecie następny bieg od początku");
  join();
  click("Menu", "OdNowa");
  click("Wygrana", "Jeszcze");
  sim.dispose();
  Date.now = realNow;
  assert.deepEqual(errors, []);
});
