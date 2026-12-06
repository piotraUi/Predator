// Fizyka samolotu (pojazd "plane"): gaz, rozbieg i oderwanie od ziemi, wznoszenie, przechył i zakręt,
// przeciągnięcie przy małej prędkości, lądowanie i rozbicie. Model jest uproszczony (zręcznościowy),
// ale uczy prawdziwych zasad: bez prędkości skrzydła nie niosą, a przyziemiać trzeba łagodnie.
// Działa tak samo w grze (u pilota) i w testach - bez zależności od przeglądarki.
import { raycastParts, stepBody, waterAt, type Body, type CollisionWorld, type StepResult } from "./physics.ts";

/** Ustawienia samolotu. Jednostka prędkości: studs/s (1 stud = 1 m, więc km/h = × 3.6). */
export const FLIGHT = {
  /** największa prędkość w locie poziomym na pełnym gazie */
  maxSpeed: 110,
  /** ciąg silnika na pełnym gazie (przyspieszenie, studs/s²) */
  thrust: 34,
  /** prędkość, od której można podnieść nos i oderwać się od pasa */
  rotateSpeed: 38,
  /** poniżej tej prędkości skrzydła tracą siłę nośną (przeciągnięcie) */
  stallSpeed: 30,
  /** jak szybko zmienia się gaz (cały zakres w ~2,2 s) */
  throttleRate: 0.45,
  /** największe pochylenie nosa w górę / w dół (radiany) */
  maxPitch: 0.6,
  minPitch: -0.7,
  /** największy przechył (radiany) */
  maxRoll: 0.85,
  /** prędkość pochylania nosa (rad/s) */
  pitchRate: 0.9,
  /** jak szybko samolot wraca do lotu poziomego po puszczeniu sterów (rad/s) */
  levelRate: 0.35,
  /** jak szybko przechyla się samolot */
  rollResponse: 2.6,
  /** prędkość zakrętu przy przechyle 90° (rad/s); przy 45° to ok. 0,7 */
  turnRate: 1.0,
  /** skręt kółkiem na ziemi (rad/s) */
  groundTurn: 1.1,
  /** grawitacja wzdłuż lotu: wznoszenie zwalnia, nurkowanie przyspiesza */
  slope: 30,
  /** opadanie przy przeciągnięciu (studs/s) */
  stallSink: 26,
  /** hamowanie na ziemi przy zerowym gazie i opór toczenia */
  brake: 22,
  rolling: 3,
  /** największe bezpieczne opadanie przy przyziemieniu (studs/s) */
  safeSink: 18,
  /** największy bezpieczny przechył przy przyziemieniu (radiany, ok. 26°) */
  safeRoll: 0.45,
  /** sufit lotu (nad nim samolot nie wznosi się) */
  ceiling: 900,
} as const;

export const DRAG = FLIGHT.thrust / (FLIGHT.maxSpeed * FLIGHT.maxSpeed);
/** studs/s -> km/h (tak prędkość widzi gracz) */
export const KMH = 3.6;

export interface FlightInput {
  /** -1..1: w górę = nos w górę (wznoszenie) */
  pitch: number;
  /** -1..1: w prawo = przechył i zakręt w prawo */
  roll: number;
  /** -1..1: więcej / mniej gazu (zmienia gaz stopniowo) */
  throttle: number;
  /** hamulec kół (na ziemi) */
  brake?: boolean;
}

export type CrashReason = "ground" | "wall" | "water" | "roll";

export interface FlightState {
  /** spód samolotu - kolizje jak u postaci */
  vb: Body;
  /** kierunek lotu (radiany, jak obrót postaci: 0 = przodem w stronę -z) */
  heading: number;
  /** nos w górę > 0 (radiany) */
  pitch: number;
  /** przechył w prawo > 0 (radiany) */
  roll: number;
  /** gaz 0..1 */
  throttle: number;
  /** prędkość wzdłuż kadłuba (studs/s) */
  speed: number;
  /** w powietrzu (oderwał się od pasa) */
  airborne: boolean;
  /** przeciągnięcie: za mała prędkość w powietrzu */
  stall: boolean;
  /** prędkość pionowa z ostatniego kroku (studs/s, + w górę) */
  climb: number;
  /** ostatnie przyziemienie: opadanie w chwili dotknięcia ziemi (studs/s) */
  lastTouchdown: number | null;
}

export function startFlight(x: number, y: number, z: number, heading: number): FlightState {
  return {
    vb: { x, y, z, vx: 0, vy: 0, vz: 0, onGround: true },
    heading,
    pitch: 0,
    roll: 0,
    throttle: 0,
    speed: 0,
    airborne: false,
    stall: false,
    climb: 0,
    lastTouchdown: null,
  };
}

export interface FlightStep extends StepResult {
  /** samolot się rozbił (null = cały) */
  crashed: CrashReason | null;
  /** w tym kroku samolot oderwał się od ziemi */
  tookOff: boolean;
  /** w tym kroku samolot bezpiecznie przyziemił */
  landed: boolean;
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const toward = (v: number, target: number, step: number) => (v < target ? Math.min(target, v + step) : Math.max(target, v - step));

/** wysokość nad ziemią / wodą pod samolotem (null = brak gruntu w zasięgu) */
export function heightAboveGround(world: CollisionWorld, x: number, y: number, z: number, max = 2000): number | null {
  const hit = raycastParts(world, x, y + 0.5, z, 0, -1, 0, max);
  let h = hit ? Math.max(0, hit.dist - 0.5) : null;
  // woda terenu w kratce pod samolotem (powierzchnia wody liczy się jak ziemia)
  const t = world.terrain;
  const k = t ? t.cellIndex(x, z) : -1;
  const lvl = t && k >= 0 ? t.w[k] : NaN;
  if (!Number.isNaN(lvl) && y >= lvl && y - lvl <= max && (h === null || y - lvl < h)) h = y - lvl;
  return h;
}

/** Jeden krok lotu. */
export function stepFlight(st: FlightState, input: FlightInput, dt: number, gravity: number, world: CollisionWorld): FlightStep {
  const F = FLIGHT;
  const vb = st.vb;
  st.throttle = clamp(st.throttle + clamp(input.throttle, -1, 1) * F.throttleRate * dt, 0, 1);
  const pitchIn = clamp(input.pitch, -1, 1);
  const rollIn = clamp(input.roll, -1, 1);
  let tookOff = false;
  let landed = false;
  let crashed: CrashReason | null = null;

  // ---------- prędkość wzdłuż kadłuba: ciąg - opór - grawitacja na wznoszeniu ----------
  let acc = F.thrust * st.throttle - DRAG * st.speed * Math.abs(st.speed);
  if (st.airborne) acc -= F.slope * Math.sin(st.pitch);
  else {
    // na ziemi: opór toczenia, a przy zerowym gazie (albo hamulcu) hamują koła
    const braking = input.brake || st.throttle < 0.02;
    const stop = (braking ? F.brake : F.rolling) * dt;
    st.speed = toward(st.speed, 0, stop);
  }
  st.speed = Math.max(0, st.speed + acc * dt);

  if (!st.airborne) {
    // ---------- rozbieg i kołowanie ----------
    st.roll = toward(st.roll, 0, 2 * dt);
    st.heading += rollIn * F.groundTurn * dt * Math.min(1, st.speed / 10);
    // nos podnosi się dopiero przy prędkości oderwania - wcześniej koło przednie trzyma się pasa
    if (st.speed >= F.rotateSpeed && pitchIn > 0.05) st.pitch = Math.min(F.maxPitch * 0.7, st.pitch + pitchIn * F.pitchRate * dt);
    else st.pitch = toward(st.pitch, 0, 1.2 * dt);
    st.stall = false;
  } else {
    // ---------- lot ----------
    st.roll += (rollIn * F.maxRoll - st.roll) * Math.min(1, dt * F.rollResponse);
    st.stall = st.speed < F.stallSpeed;
    // ster wysokości działa słabiej, gdy brakuje prędkości
    const authority = st.stall ? st.speed / F.stallSpeed : 1;
    if (Math.abs(pitchIn) > 0.05) st.pitch += pitchIn * F.pitchRate * authority * dt;
    else st.pitch = toward(st.pitch, 0, F.levelRate * dt);
    st.heading += Math.sin(st.roll) * F.turnRate * dt;
    // przeciągnięcie: nos sam opada (samolot "szuka" prędkości)
    if (st.stall) st.pitch -= (1 - st.speed / F.stallSpeed) * 1.8 * dt;
    st.pitch = clamp(st.pitch, F.minPitch, F.maxPitch);
  }

  // ---------- ruch ----------
  const fx = -Math.sin(st.heading), fz = -Math.cos(st.heading);
  const horiz = st.speed * Math.cos(st.pitch);
  vb.vx = fx * horiz;
  vb.vz = fz * horiz;
  const px = vb.x, py = vb.y, pz = vb.z;
  let res: StepResult;
  if (!st.airborne) {
    const lift = st.speed >= F.rotateSpeed && st.pitch > 0.04 ? st.speed * Math.sin(st.pitch) : 0;
    if (lift > 0) {
      st.airborne = true;
      tookOff = true;
      vb.vy = lift;
      vb.onGround = false;
      res = stepBody(world, vb, dt, 0, null);
    } else {
      res = stepBody(world, vb, dt, gravity, null);
      // zjechał z krawędzi (np. lotniskowiec, klif): leci, jeśli ma prędkość, inaczej spada
      if (!vb.onGround && st.speed >= F.stallSpeed) st.airborne = true;
    }
  } else {
    const lostLift = st.stall ? (1 - (st.speed / F.stallSpeed) ** 2) * F.stallSink : 0;
    vb.vy = st.speed * Math.sin(st.pitch) - lostLift;
    if (vb.y > F.ceiling && vb.vy > 0) vb.vy = 0;
    const sink = -vb.vy;
    res = stepBody(world, vb, dt, 0, null);
    if (vb.onGround) {
      // ---------- przyziemienie: łagodnie i na kołach albo rozbicie ----------
      st.lastTouchdown = Math.max(0, sink);
      if (sink > F.safeSink || st.pitch < -0.25) crashed = "ground";
      else if (Math.abs(st.roll) > F.safeRoll) crashed = "roll";
      else {
        st.airborne = false;
        st.pitch = Math.max(0, st.pitch);
        landed = true;
      }
      vb.vy = 0;
    }
  }
  // uderzenie w ścianę / zbocze: samolot przeleciał dużo mniej, niż powinien
  const want = horiz * dt;
  const got = Math.hypot(vb.x - px, vb.z - pz);
  if (!crashed && want > 0.3 && got < want * 0.5 && st.speed > 20) crashed = "wall";
  else if (want > 0.3 && got < want * 0.6) st.speed *= got / want;
  // woda: samolot nie jest wodnosamolotem
  if (!crashed && waterAt(world, vb.x, vb.y + 0.4, vb.z) !== null && (st.airborne || st.speed > 5)) crashed = "water";
  st.climb = (vb.y - py) / Math.max(dt, 1e-4);
  if (crashed) {
    st.speed = 0;
    st.throttle = 0;
  }
  return { ...res, crashed, tookOff, landed };
}

/** komunikat dla gracza po rozbiciu */
export function crashMessage(reason: CrashReason): string {
  switch (reason) {
    case "ground":
      return "Za twarde lądowanie! Zwolnij i opadaj łagodnie.";
    case "roll":
      return "Skrzydło zahaczyło o ziemię! Wyrównaj przed lądowaniem.";
    case "water":
      return "Samolot wpadł do wody!";
    default:
      return "Zderzenie! Leć wyżej i omijaj przeszkody.";
  }
}
