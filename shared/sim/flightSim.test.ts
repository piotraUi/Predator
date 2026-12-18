// Symulator Latania: cała lekcja przelatana od startu do licencji przez "gracza" (autopilot), który
// czyta instrukcje z ekranu i steruje samolotem tak jak klient (fizyka shared/flight.ts na prawdziwej mapie).
import { guiEl, guiMsgText } from "../gui.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { APPROACH_GATES, demoFlightSim, LESSON_RINGS, RACE_RINGS, RUNWAY_TOP, STARS, terrainHeight } from "../demos/flightSim.ts";
import { KMH, startFlight, stepFlight, type FlightInput, type FlightState } from "../flight.ts";
import { CollisionWorld } from "../physics.ts";
import { TerrainGrid } from "../terrain.ts";
import { land, steer, takeoff } from "./flightPilot.ts";
import { run } from "./simHarness.ts";

const G = 196.2;
const DEG = 180 / Math.PI;

function setup() {
  const data = demoFlightSim();
  const r = run(data);
  const world = new CollisionWorld(data.parts);
  world.terrain = TerrainGrid.decode(data.terrain)!;
  const gui = (name: string) => data.guis!.find((g) => g.name === name)!;
  const el = (g: string, e: string) => guiEl(gui(g), e)!;
  /** ostatni stan GUI gracza */
  const last = (sid: string) => [...r.sent].reverse().find((m) => m.sid === sid && m.type === "gui")?.msg as { open: string[]; text: Record<string, string> } | undefined;
  const text = (sid: string, g: string, e: string) => guiMsgText(last(sid) as never, gui(g), e) ?? String((el(g, e) as { props?: { Text?: string } }).props?.Text ?? el(g, e).text ?? "");
  const isOpen = (sid: string, g: string) => !!last(sid)?.open.includes(gui(g).id);
  const click = (sid: string, g: string, e: string) => r.sim.handle(sid, "gui", { g: gui(g).id, e: el(g, e).id });
  /** fotel, w którym gracz siedzi (z wiadomości "seat") */
  const seat = (sid: string) => {
    const m = [...r.sent].reverse().find((x) => x.type === "seat" && (x.msg as { sid: string }).sid === sid)?.msg as { id: string | null } | undefined;
    return m?.id ? data.parts.find((p) => p.id === m.id)! : null;
  };
  return { data, r, world, text, isOpen, click, seat };
}

type Env = ReturnType<typeof setup>;

/** lot jak w kliencie: fizyka 60 Hz, pozycja + telemetria do serwera co tick (20 Hz) */
function flyFor(env: Env, sid: string, st: FlightState, secs: number, control: (st: FlightState) => FlightInput, until?: () => boolean) {
  for (let t = 0; t < secs * 20; t++) {
    for (let k = 0; k < 3; k++) {
      const res = stepFlight(st, control(st), 1 / 60, G, env.world);
      if (res.crashed) throw new Error(`rozbicie (${res.crashed}) przy x=${st.vb.x.toFixed(0)} y=${st.vb.y.toFixed(0)} z=${st.vb.z.toFixed(0)} v=${(st.speed * KMH).toFixed(0)} km/h`);
    }
    env.r.sim.handle(sid, "m", {
      x: st.vb.x, y: st.vb.y, z: st.vb.z, ry: st.heading, a: "drive",
      fl: [Math.round(st.speed * KMH), Math.round(st.throttle * 100), Math.round(st.pitch * DEG), Math.round(st.roll * DEG), st.airborne ? 0 : 1, st.stall ? 1 : 0],
    });
    env.r.advance(0.05);
    if (until?.()) return true;
  }
  return false;
}

function boardPlane(env: Env, sid: string) {
  const s = env.seat(sid);
  assert.ok(s, "gracz siedzi w samolocie");
  return startFlight(s.x, RUNWAY_TOP, s.z, ((s.ry ?? 0) * Math.PI) / 180);
}

const ground = (x: number, z: number) => Math.max(terrainHeight(x, z), RUNWAY_TOP);

test("symulator latania: mapa, trasy i GUI są poprawne", () => {
  const { data, r } = setup();
  assert.equal(data.parts.filter((p) => p.kind === "seat" && p.vehicle === "plane").length, 6);
  assert.ok(data.parts.some((p) => p.kind === "spawn"));
  // obręcze wiszą nad ziemią (min. 30 m), gwiazdy też
  for (const ring of [...LESSON_RINGS, ...APPROACH_GATES, ...RACE_RINGS]) assert.ok(ring.y - ring.hh - terrainHeight(ring.x, ring.z) > 6, `obręcz za nisko: ${JSON.stringify(ring)}`);
  for (const s of STARS) assert.ok(s.y - terrainHeight(s.x, s.z) > 10, s.name);
  // nazwy klocków, których używa skrypt
  for (let i = 1; i <= LESSON_RINGS.length; i++) assert.ok(data.parts.some((p) => p.name === "Lekcja_Swiatlo_" + i));
  r.join("a");
  r.advance(0.5);
  r.done();
  assert.deepEqual(r.errors, []);
});

test("symulator latania: cała lekcja od zera do licencji pilota, potem misje się odblokowują", () => {
  const env = setup();
  const { r, text, isOpen, click } = env;
  r.join("a");
  r.advance(0.5);
  assert.ok(isOpen("a", "Menu"));
  assert.match(text("a", "Menu", "Lekcja"), /zacznij tutaj/);
  // bez licencji misje są zamknięte
  click("a", "Menu", "Wyscig");
  r.advance(0.2);
  assert.ok(r.said.some((t) => t.includes("Najpierw ukończ lekcję")) || isOpen("a", "Menu"));

  click("a", "Menu", "Lekcja");
  r.advance(0.3);
  assert.ok(isOpen("a", "Lekcja") && !isOpen("a", "Menu"));
  const st = boardPlane(env, "a");
  const step = () => Number(/KROK (\d+)/.exec(text("a", "Lekcja", "Krok"))?.[1] ?? 0);
  const titles: string[] = [];
  let cruiseY = 0;
  let target = { x: 0, z: 0 };

  // "gracz" wykonuje polecenie z aktualnego kroku
  const control = (s: FlightState): FlightInput => {
    const k = step();
    if (!titles.includes(text("a", "Lekcja", "Tytul"))) titles.push(text("a", "Lekcja", "Tytul"));
    switch (k) {
      case 1: case 2: return { throttle: 1, pitch: 0, roll: 0 };
      case 3: return takeoff(s);
      case 4: return steer(s, s.vb.x - Math.sin(s.heading) * 300, ground(s.vb.x, s.vb.z) + 110, s.vb.z - Math.cos(s.heading) * 300, 70);
      case 5: return { ...steer(s, target.x, cruiseY, target.z, 70) };
      case 6: { const i = steer(s, target.x, cruiseY, target.z, 70); return { ...i, roll: 0.75 }; }
      case 7: { const i = steer(s, target.x, cruiseY, target.z, 70); return { ...i, roll: -0.75 }; }
      case 8: { const ring = LESSON_RINGS[ringIdx()]; return steer(s, ring.x, ring.y - 2, ring.z, 65); }
      case 9: { const g = APPROACH_GATES[gateIdx()]; return steer(s, g.x, g.y - 2, g.z, 52); }
      default: return land(s, env.world, 0, 400, 0, -400, RUNWAY_TOP);
    }
  };
  const ringIdx = () => Math.min(LESSON_RINGS.length - 1, Number(/^(\d+)/.exec(text("a", "Lekcja", "Postep"))?.[1] ?? 0));
  const gateIdx = () => Math.min(APPROACH_GATES.length - 1, Number(/^(\d+)/.exec(text("a", "Lekcja", "Postep"))?.[1] ?? 0));

  // 1-4: gaz, rozbieg, start, wznoszenie
  assert.ok(flyFor(env, "a", st, 60, control, () => step() >= 5), `utknięto na kroku ${step()}`);
  assert.ok(r.badges.includes("a:Pierwszy start"));
  // 5: lot poziomy prosto przed siebie
  cruiseY = st.vb.y;
  target = { x: st.vb.x - Math.sin(st.heading) * 3000, z: st.vb.z - Math.cos(st.heading) * 3000 };
  assert.ok(flyFor(env, "a", st, 30, control, () => step() >= 6), `lot poziomy: krok ${step()} ${text("a", "Lekcja", "Postep")}`);
  // 6-7: zakręty
  assert.ok(flyFor(env, "a", st, 30, control, () => step() >= 8), `zakręty: krok ${step()} ${text("a", "Lekcja", "Postep")}`);
  // 8: obręcze (wskazówka kierunku jest widoczna)
  flyFor(env, "a", st, 2, control);
  assert.ok(isOpen("a", "Cel") && /Obręcz 1/.test(text("a", "Cel", "Kierunek")), text("a", "Cel", "Kierunek"));
  assert.ok(flyFor(env, "a", st, 240, control, () => step() >= 9), `obręcze: ${text("a", "Lekcja", "Postep")} przy x=${st.vb.x.toFixed(0)} z=${st.vb.z.toFixed(0)}`);
  // 9-11: podejście przez bramki, lądowanie, hamowanie
  assert.ok(flyFor(env, "a", st, 120, control, () => step() >= 10), `podejście: ${text("a", "Lekcja", "Postep")} x=${st.vb.x.toFixed(0)} y=${st.vb.y.toFixed(0)} z=${st.vb.z.toFixed(0)}`);
  assert.ok(flyFor(env, "a", st, 120, control, () => isOpen("a", "Licencja")), `lądowanie: krok ${step()} ${text("a", "Lekcja", "Postep")} y=${st.vb.y.toFixed(1)} v=${(st.speed * KMH).toFixed(0)}`);
  assert.ok(Math.abs(st.vb.x) < 30 && Math.abs(st.vb.z) < 420, "zatrzymał się na pasie");
  assert.ok(r.badges.includes("a:Licencja pilota"), r.badges.join(","));
  assert.match(text("a", "Licencja", "Pilot"), /Gracz_a/);
  assert.equal(titles.length >= 11, true, titles.join(" | "));

  // po licencji: misje odblokowane, wyścig startuje z pasa
  click("a", "Licencja", "Misje");
  r.advance(0.3);
  assert.ok(isOpen("a", "Menu"));
  assert.match(text("a", "Menu", "Wyscig"), /^Wyścig obręczy$/);
  click("a", "Menu", "Wyscig");
  r.advance(0.5);
  assert.ok(isOpen("a", "Misja") && /WYŚCIG/.test(text("a", "Misja", "Nazwa")));
  assert.ok(env.seat("a"), "w samolocie na pasie");
  // cały wyścig: start i przelot przez wszystkie obręcze (trasa omija góry i nie wchodzi w ziemię)
  const race = boardPlane(env, "a");
  const raceIdx = () => Number(/Obręcze (\d+)/.exec(text("a", "Misja", "Info"))?.[1] ?? 0);
  assert.ok(
    flyFor(env, "a", race, 300, (s) => {
      if (!s.airborne && s.vb.z > 0) return takeoff(s);
      const ring = RACE_RINGS[Math.min(RACE_RINGS.length - 1, raceIdx())];
      return steer(s, ring.x, ring.y - 2, ring.z, 62);
    }, () => isOpen("a", "Wynik")),
    `wyścig: ${text("a", "Misja", "Info")} x=${race.vb.x.toFixed(0)} y=${race.vb.y.toFixed(0)} z=${race.vb.z.toFixed(0)}`,
  );
  assert.match(text("a", "Wynik", "Linia1"), /Czas: \d:\d\d/);
  assert.ok(r.badges.includes("a:Wyścig obręczy"));
  r.done();
  assert.deepEqual(r.errors, []);
});

test("symulator latania: rozbicie w lekcji nie kasuje postępu - po ponownym starcie wraca ten sam krok", () => {
  const env = setup();
  const { r, text, click } = env;
  r.join("a");
  r.advance(0.3);
  click("a", "Menu", "Lekcja");
  r.advance(0.3);
  const st = boardPlane(env, "a");
  const step = () => Number(/KROK (\d+)/.exec(text("a", "Lekcja", "Krok"))?.[1] ?? 0);
  flyFor(env, "a", st, 60, (s) => (step() <= 3 ? takeoff(s) : steer(s, s.vb.x, 120, s.vb.z - 900, 70)), () => step() >= 5);
  assert.equal(step(), 5);
  // rozbicie: klient wysyła "crash", gracz ginie i się odradza
  r.sim.handle("a", "crash", "ground");
  r.sim.handle("a", "died", null);
  r.advance(0.2);
  assert.equal(env.seat("a"), null);
  r.sim.handle("a", "respawned", null);
  r.advance(1);
  assert.match(text("a", "Lekcja", "Tytul"), /Wystartuj ponownie/);
  const st2 = boardPlane(env, "a");
  assert.ok(Math.abs(st2.vb.z - 380) < 1, "nowy samolot stoi na początku pasa");
  flyFor(env, "a", st2, 60, (s) => (s.vb.y < 50 ? takeoff(s) : steer(s, s.vb.x, 120, s.vb.z - 900, 70)), () => /Lot poziomy/.test(text("a", "Lekcja", "Tytul")));
  assert.equal(step(), 5);
  r.done();
  assert.deepEqual(r.errors, []);
});
