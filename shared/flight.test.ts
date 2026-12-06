// Fizyka samolotu: rozbieg, start, wznoszenie, zakręty, przeciągnięcie, lądowanie i rozbicia.
import assert from "node:assert/strict";
import { test } from "node:test";
import { crashMessage, FLIGHT, heightAboveGround, startFlight, stepFlight, type FlightInput, type FlightState, type FlightStep } from "./flight.ts";
import { CollisionWorld } from "./physics.ts";
import { makePart } from "./world.ts";
import { land, steer, takeoff } from "./sim/flightPilot.ts";

const G = 196.2;
const DT = 1 / 60;
const ground = () => makePart({ name: "Ziemia", x: 0, y: -1, z: 0, sx: 4000, sy: 2, sz: 4000 });

function fly(w: CollisionWorld, st: FlightState, secs: number, control: (st: FlightState) => FlightInput, stop?: (r: FlightStep) => boolean): FlightStep | null {
  for (let i = 0; i < secs * 60; i++) {
    const r = stepFlight(st, control(st), DT, G, w);
    if (r.crashed || stop?.(r)) return r;
  }
  return null;
}

test("samolot: bez gazu stoi, z gazem rozpędza się, ale bez podniesienia nosa nie startuje", () => {
  const w = new CollisionWorld([ground()]);
  const st = startFlight(0, 0, 0, 0);
  fly(w, st, 2, () => ({ pitch: 0, roll: 0, throttle: 0 }));
  assert.equal(st.speed, 0);
  assert.ok(Math.abs(st.vb.z) < 0.01);
  fly(w, st, 8, () => ({ pitch: 0, roll: 0, throttle: 1 }));
  assert.ok(st.throttle > 0.99);
  assert.ok(st.speed > FLIGHT.rotateSpeed, `prędkość ${st.speed}`);
  assert.ok(!st.airborne && st.vb.onGround && st.vb.y < 0.1);
  // jedzie do przodu (heading 0 = w stronę -z)
  assert.ok(st.vb.z < -100);
});

test("samolot: przy małej prędkości nos się nie podnosi, po rozpędzeniu startuje i się wznosi", () => {
  const w = new CollisionWorld([ground()]);
  const st = startFlight(0, 0, 0, 0);
  fly(w, st, 1.5, () => ({ pitch: 1, roll: 0, throttle: 1 }));
  assert.ok(st.speed < FLIGHT.rotateSpeed && !st.airborne && st.pitch === 0, `za wcześnie: v=${st.speed}`);
  let took = false;
  fly(w, st, 30, takeoff, (r) => (took ||= r.tookOff) && st.vb.y > 40);
  assert.ok(took, "oderwał się od pasa");
  assert.ok(st.airborne && st.vb.y > 40, `wysokość ${st.vb.y}`);
  assert.ok(heightAboveGround(w, st.vb.x, st.vb.y, st.vb.z)! > 39);
});

test("samolot: przechył w prawo skręca w prawo (jak auto), puszczone stery wyrównują lot", () => {
  const w = new CollisionWorld([ground()]);
  const st = startFlight(0, 0, 0, 0);
  fly(w, st, 30, takeoff, () => st.vb.y > 60);
  const h0 = st.heading;
  fly(w, st, 2, () => ({ pitch: 0, roll: 1, throttle: 0 }));
  assert.ok(st.roll > 0.6, `przechył ${st.roll}`);
  assert.ok(st.heading - h0 > 0.6, `zakręt ${st.heading - h0}`);
  fly(w, st, 3, () => ({ pitch: 0, roll: 0, throttle: 0 }));
  assert.ok(Math.abs(st.roll) < 0.05, "skrzydła poziomo");
  assert.ok(Math.abs(st.pitch) < 0.15, "nos poziomo");
});

test("samolot: bez gazu i z nosem w górze przeciąga się i opada", () => {
  const w = new CollisionWorld([ground()]);
  const st = startFlight(0, 0, 0, 0);
  fly(w, st, 40, takeoff, () => st.vb.y > 150);
  let stalled = false;
  fly(w, st, 15, () => ({ pitch: 1, roll: 0, throttle: -1 }), () => (stalled = st.stall));
  assert.ok(stalled, "przeciągnięcie");
  const y = st.vb.y;
  fly(w, st, 1, () => ({ pitch: 1, roll: 0, throttle: -1 }));
  assert.ok(st.vb.y < y, "traci wysokość");
  // wyjście z przeciągnięcia: nos w dół i gaz
  fly(w, st, 2, () => ({ pitch: -0.5, roll: 0, throttle: 1 }));
  assert.ok(!st.stall && st.speed > FLIGHT.stallSpeed);
});

test("samolot: łagodne lądowanie na pasie, potem hamowanie do zatrzymania", () => {
  const w = new CollisionWorld([ground()]);
  const st = startFlight(0, 0, 0, 0);
  fly(w, st, 30, takeoff, () => st.vb.y > 30);
  // okrążenie: wlot na pas z drugiej strony (pas od z=-1500 do z=-2000 w stronę -z)
  fly(w, st, 60, (s) => steer(s, 0, 60, -900), () => st.vb.z < -880);
  let landed: FlightStep | null = null;
  const crash = fly(w, st, 120, (s) => land(s, w, 0, -1300, 0, -1900, 0), (r) => {
    if (r.landed) landed = r;
    return !!landed && st.speed < 0.5;
  });
  assert.ok(!crash?.crashed, `rozbił się: ${crash?.crashed} (opadanie ${st.lastTouchdown})`);
  assert.ok(landed, "przyziemił");
  assert.ok(st.lastTouchdown! < FLIGHT.safeSink);
  assert.ok(st.speed < 0.5 && !st.airborne);
});

test("samolot: lot w ziemię, w ścianę i do wody kończy się rozbiciem", () => {
  const w = new CollisionWorld([ground(), makePart({ x: 0, y: 100, z: -600, sx: 400, sy: 200, sz: 10 }), makePart({ name: "Jezioro", kind: "water", collide: false, x: 0, y: 5, z: 800, sx: 300, sy: 10, sz: 300 })]);
  const dive = startFlight(0, 0, 0, 0);
  fly(w, dive, 30, takeoff, () => dive.vb.y > 50);
  const r1 = fly(w, dive, 20, () => ({ pitch: -1, roll: 0, throttle: 1 }));
  assert.equal(r1?.crashed, "ground");

  const wall = startFlight(0, 0, 0, 0);
  const r2 = fly(w, wall, 40, (s) => (s.airborne ? steer(s, 0, 40, -700) : takeoff(s)));
  assert.equal(r2?.crashed, "wall");

  const lake = startFlight(0, 0, 0, Math.PI);
  const r3 = fly(w, lake, 40, (s) => (s.airborne ? steer(s, 0, 4, 800, 60) : takeoff(s)));
  assert.equal(r3?.crashed, "water");
  assert.match(crashMessage("water"), /wody/);
});
