// Siedzenia i pojazdy (samochód, łódka, deskorolka, samolot).
// Gracz siadający na klocku "seat" z pojazdem steruje całym modelem (klocki z tym samym "group").
// W trakcie jazdy model jedzie za kierowcą u wszystkich graczy (tylko wygląd), a serwer przestawia
// prawdziwe klocki dopiero, gdy kierowca wstanie - dlatego jazda nie obciąża sieci.
import type { Part, VehicleType } from "../../../shared/types.ts";
import { CollisionWorld, rotationMatrix, sdf, stepBody, waterAt, type Body, type StepResult } from "../../../shared/physics.ts";
import { startFlight, stepFlight, type CrashReason, type FlightState } from "../../../shared/flight.ts";
import { apply3, mul3 } from "../apex/math.ts";
import type { WorldView } from "../engine/world.ts";

/** Co silnik robi z klockami pojazdu - Babylon przesuwa meshe, Apex przepisuje instancje. */
export interface RideHost {
  /** pojazd zaczyna jechać (klocki przestają być nieruchome) */
  begin(part: Part): void;
  /** tylko wygląd: klocek w danym miejscu (ry w stopniach); rot = pełny obrót 3x3 (samolot: pochylenie i przechył) */
  place(part: Part, x: number, y: number, z: number, ryDeg: number, rot?: number[]): void;
  /** pojazd stanął: part ma już docelowe położenie */
  finish(part: Part): void;
}

export function babylonRideHost(world: WorldView): RideHost {
  return {
    begin(p) {
      const mesh = world.meshes.get(p.id);
      if (!mesh) return;
      mesh.unfreezeWorldMatrix();
      // obwiednia musi jechać z pojazdem, inaczej kamera "gubi" auto (znika poza starym miejscem)
      mesh.doNotSyncBoundingInfo = false;
    },
    place(p, x, y, z, ryDeg) {
      const mesh = world.meshes.get(p.id);
      if (!mesh) return;
      mesh.position.set(x, y, z);
      mesh.rotation.y = ryDeg * (Math.PI / 180);
    },
    finish(p) {
      world.apply(p);
      const mesh = world.meshes.get(p.id);
      if (mesh) {
        mesh.freezeWorldMatrix();
        mesh.doNotSyncBoundingInfo = true;
      }
    },
  };
}

export interface Pose {
  x: number;
  y: number;
  z: number;
  /** obrót jak u postaci (radiany, 0 = przodem w stronę -z) */
  ry: number;
  /** samolot: nos w górę i przechył w prawo (radiany) */
  pitch?: number;
  roll?: number;
}

export interface Ride {
  sid: string;
  seat: Part;
  type: VehicleType | null;
  /** siedzenie w chwili wsiadania */
  start: { x: number; y: number; z: number; ry: number };
  /** części modelu w chwili wsiadania */
  parts: { part: Part; x: number; y: number; z: number; ry: number }[];
  /** wysokość wierzchu siedzenia nad spodem pojazdu */
  lift: number;
}

const DEG = Math.PI / 180;

/** kierunek "do przodu" dla obrotu postaci */
export const forward = (ry: number): [number, number] => [-Math.sin(ry), -Math.cos(ry)];

export class Rides {
  readonly bySid = new Map<string, Ride>();

  constructor(
    private host: RideHost,
    private collisions: CollisionWorld,
    private parts: Map<string, Part>,
  ) {}

  private groupOf(seat: Part): Part[] {
    if (!seat.group) return [seat];
    return [...this.parts.values()].filter((p) => p.group === seat.group);
  }

  /** ktoś usiadł (także my) - zwraca przejażdżkę */
  start(sid: string, seatId: string): Ride | null {
    this.end(sid, null);
    const seat = this.parts.get(seatId);
    if (!seat) return null;
    const group = seat.vehicle ? this.groupOf(seat) : [seat];
    const minY = Math.min(...group.map((p) => p.y - p.sy / 2));
    const ride: Ride = {
      sid,
      seat,
      type: seat.vehicle ?? null,
      start: { x: seat.x, y: seat.y, z: seat.z, ry: seat.ry },
      parts: group.map((p) => ({ part: p, x: p.x, y: p.y, z: p.z, ry: p.ry })),
      lift: seat.y + seat.sy / 2 - minY,
    };
    if (ride.type)
      for (const o of ride.parts) {
        // jadący pojazd nie blokuje graczy w starym miejscu (i kierowca nie zderza się z własnym autem)
        this.collisions.remove(o.part.id);
        this.host.begin(o.part);
      }
    this.bySid.set(sid, ride);
    return ride;
  }

  /** część odpadła od pojazdu (albo zniknęła) */
  detach(id: string) {
    for (const r of this.bySid.values()) r.parts = r.parts.filter((o) => o.part.id !== id);
  }

  /** wysiadanie: pojazd zostaje tam, gdzie dojechał (to samo liczy serwer) */
  end(sid: string, pose: Pose | null) {
    const ride = this.bySid.get(sid);
    if (!ride) return;
    this.bySid.delete(sid);
    if (!ride.type) return;
    // wysiadając, pojazd staje prosto (bez pochylenia i przechyłu - tak samo liczy serwer)
    const flat = pose ? { ...pose, pitch: 0, roll: 0 } : null;
    for (const o of ride.parts) {
      const t = flat ? this.transform(ride, o, flat) : { x: o.part.x, y: o.part.y, z: o.part.z, ry: o.part.ry };
      Object.assign(o.part, t);
      this.host.finish(o.part);
      this.collisions.set(o.part);
    }
  }

  /** położenie części pojazdu dla pozycji kierowcy (stopy kierowcy = wierzch siedzenia) */
  private transform(ride: Ride, o: Ride["parts"][number], pose: Pose) {
    if (pose.pitch || pose.roll) return this.transform3(ride, o, pose);
    const turn = pose.ry - ride.start.ry * DEG;
    const cos = Math.cos(turn), sin = Math.sin(turn);
    const sy = pose.y - ride.seat.sy / 2;
    const dx = o.x - ride.start.x, dz = o.z - ride.start.z;
    return {
      x: pose.x + dx * cos + dz * sin,
      y: sy + (o.y - ride.start.y),
      z: pose.z - dx * sin + dz * cos,
      ry: (((o.ry + turn / DEG) % 360) + 360) % 360,
    };
  }

  /** jak transform, ale z pochyleniem i przechyłem (samolot); obraca wokół środka siedzenia */
  private transform3(ride: Ride, o: Ride["parts"][number], pose: Pose) {
    const tilt = rotationMatrix((pose.pitch ?? 0) / DEG, pose.ry / DEG, (pose.roll ?? 0) / DEG);
    const m = mul3(tilt, rotationMatrix(0, -ride.start.ry, 0));
    const d = apply3(m, [o.x - ride.start.x, o.y - ride.start.y, o.z - ride.start.z]);
    const sy = pose.y - ride.seat.sy / 2;
    const rot = mul3(m, rotationMatrix(o.part.rx ?? 0, o.ry, o.part.rz ?? 0));
    const ry = (((o.ry + (pose.ry / DEG - ride.start.ry)) % 360) + 360) % 360;
    return { x: pose.x + d[0], y: sy + d[1], z: pose.z + d[2], ry, rot };
  }

  /** co klatkę: modele pojazdów jadą za kierowcami */
  update(poseOf: (sid: string) => Pose | null) {
    for (const ride of this.bySid.values()) {
      if (!ride.type) continue;
      const pose = poseOf(ride.sid);
      if (!pose) continue;
      for (const o of ride.parts) {
        const t = this.transform(ride, o, pose);
        this.host.place(o.part, t.x, t.y, t.z, t.ry, "rot" in t ? t.rot : undefined);
      }
    }
  }

  /** siedzenie zajęte przez kogoś */
  taken(seatId: string) {
    for (const r of this.bySid.values()) if (r.seat.id === seatId) return true;
    return false;
  }
}

// =====================================================================
// Prowadzenie pojazdu (tylko u kierowcy)
// =====================================================================

export interface DriveState {
  /** spód pojazdu (fizyka) */
  vb: Body;
  /** prędkość do przodu (samochód, łódka) */
  speed: number;
  heading: number;
  /** samolot: pełny stan lotu (vb to ten sam obiekt co fl.vb) */
  fl?: FlightState;
}

export interface DriveInput {
  /** W/S albo joystick w pionie */
  moveY: number;
  /** A/D albo joystick w poziomie */
  moveX: number;
  jump: boolean;
  /** kierunek kamery (do deskorolki) */
  camFwd: [number, number];
  /** samolot: więcej / mniej gazu (-1..1); moveY = nos w górę / w dół, moveX = przechył */
  throttle?: number;
}

export type DriveResult = StepResult & { crashed?: CrashReason | null; landed?: boolean; tookOff?: boolean; /** nagle utracona prędkość (zderzenie) */ impact?: number };

const CAR = { max: 75, reverse: 25, acc: 42, brake: 95, roll: 30, turn: 1.9 };
const BOAT = { max: 55, reverse: 18, acc: 26, brake: 50, roll: 14, turn: 1.4 };
const SKATE = { max: 50, grip: 1.6, roll: 0.35 };
/** jak głęboko łódka siedzi w wodzie */
const DRAFT = 0.6;

export function startDrive(ride: Ride): DriveState {
  if (ride.type === "plane") {
    const fl = startFlight(ride.seat.x, ride.seat.y + ride.seat.sy / 2 - ride.lift, ride.seat.z, ride.seat.ry * DEG);
    return { vb: fl.vb, speed: 0, heading: fl.heading, fl };
  }
  return {
    vb: { x: ride.seat.x, y: ride.seat.y + ride.seat.sy / 2 - ride.lift, z: ride.seat.z, vx: 0, vy: 0, vz: 0, onGround: true },
    speed: 0,
    heading: ride.seat.ry * DEG,
  };
}

/** obrys pojazdu w jego własnym układzie: do przodu (a) i na boki (b) od fotela kierowcy */
const footOf = (ride: Ride) => {
  const sr = ride.start.ry * DEG;
  const [fx, fz] = forward(sr);
  let a0 = 0, a1 = 0, b0 = 0, b1 = 0;
  for (const o of ride.parts) {
    if (o.part.collide === false || o.part.sy < 0.4) continue;
    const dx = o.x - ride.start.x, dz = o.z - ride.start.z;
    const a = dx * fx + dz * fz, b = dx * Math.cos(sr) - dz * Math.sin(sr);
    const r = Math.max(o.part.sx, o.part.sz) / 2;
    a0 = Math.min(a0, a - r); a1 = Math.max(a1, a + r);
    b0 = Math.min(b0, b - r); b1 = Math.max(b1, b + r);
  }
  return { a0: a0 + 0.3, a1: a1 - 0.3, b0: b0 + 0.3, b1: b1 - 0.3 };
};
const footCache = new WeakMap<Ride, ReturnType<typeof footOf>>();

/** czy obrys pojazdu (przód, tył i boki, nie tylko kierowca) w danym miejscu i z danym kierunkiem siedzi w czymś twardym */
function bodyHit(ride: Ride, x: number, z: number, y: number, heading: number, world: CollisionWorld): Part | null {
  let f = footCache.get(ride);
  if (!f) footCache.set(ride, (f = footOf(ride)));
  const [fx, fz] = forward(heading);
  const rx = Math.cos(heading), rz = -Math.sin(heading);
  const pts: [number, number][] = [];
  const lat = [f.b0, f.b0 * 0.5, 0, f.b1 * 0.5, f.b1];
  const len = [f.a0, f.a0 * 0.5, 0, f.a1 * 0.5, f.a1];
  for (const b of lat) pts.push([f.a1, b], [f.a0, b]);
  for (const a of len) pts.push([a, f.b0], [a, f.b1]);
  // dość wysoko, żeby wjazd na rampę nie był zderzeniem
  const py = y + 2.8;
  for (const [a, b] of pts) {
    const px = x + fx * a + rx * b, pz = z + fz * a + rz * b;
    for (const box of world.query(px, px, pz, pz)) if (box.part.collide && !box.part.debris && box.part.shape !== "wedge" && box.part.kind !== "water" && sdf(box, px, py, pz) < 0) return box.part;
  }
  return null;
}

/** jeden krok jazdy; zwraca wynik fizyki (dotknięte klocki - np. lawa) */
export function drive(ride: Ride, st: DriveState, input: DriveInput, dt: number, gravity: number, world: CollisionWorld, jumpPower: number): DriveResult {
  const vb = st.vb;
  if (ride.type === "plane" && st.fl) {
    // samolot: skok = hamulec kół (na ziemi)
    const r = stepFlight(st.fl, { pitch: input.moveY, roll: input.moveX, throttle: input.throttle ?? 0, brake: input.jump }, dt, gravity, world);
    st.heading = st.fl.heading;
    st.speed = st.fl.speed;
    return r;
  }
  if (ride.type === "skate") {
    // deskorolka: jedzie tam, gdzie pchasz (względem kamery), z rozpędem i poślizgiem
    const [cx, cz] = input.camFwd;
    const rx = cz, rz = -cx;
    const tx = (rx * input.moveX + cx * input.moveY) * SKATE.max;
    const tz = (rz * input.moveX + cz * input.moveY) * SKATE.max;
    const pushing = Math.hypot(input.moveX, input.moveY) > 0.1;
    const k = Math.min(1, dt * (pushing ? SKATE.grip : SKATE.roll) * (vb.onGround ? 1 : 0.15));
    vb.vx += (tx - vb.vx) * k;
    vb.vz += (tz - vb.vz) * k;
    const sp = Math.hypot(vb.vx, vb.vz);
    if (sp > 2) {
      const target = Math.atan2(-vb.vx, -vb.vz);
      let d = target - st.heading;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      st.heading += d * Math.min(1, dt * 8);
    }
    st.speed = sp;
    // ollie
    if (input.jump && vb.onGround) {
      vb.vy = jumpPower * 0.85;
      vb.onGround = false;
    }
    return stepBody(world, vb, dt, gravity, null);
  }

  const c = ride.type === "boat" ? BOAT : CAR;
  // łódka pływa tylko po wodzie
  const surface = ride.type === "boat" ? (waterAt(world, vb.x, vb.y + DRAFT - 0.05, vb.z) ?? waterAt(world, vb.x, vb.y - 1.5, vb.z)) : null;
  const floating = surface !== null;
  const canDrive = ride.type === "boat" ? floating : vb.onGround;
  const heading0 = st.heading;
  if (canDrive) {
    const t = input.moveY;
    if (t > 0.05) st.speed = st.speed < 0 ? st.speed + c.brake * dt : Math.min(c.max, st.speed + c.acc * t * dt);
    else if (t < -0.05) st.speed = st.speed > 0 ? st.speed - c.brake * dt : Math.max(-c.reverse, st.speed + c.acc * t * dt);
    else st.speed -= Math.sign(st.speed) * Math.min(Math.abs(st.speed), c.roll * dt);
    // skręt działa w trakcie jazdy (na wstecznym odwrotnie - jak w prawdziwym aucie)
    st.heading += input.moveX * c.turn * dt * Math.max(-1, Math.min(1, st.speed / 15));
  } else if (ride.type === "boat") {
    // łódka na lądzie prawie się nie rusza
    st.speed *= Math.max(0, 1 - dt * 4);
  }
  const [fx, fz] = forward(st.heading);
  vb.vx = fx * st.speed;
  vb.vz = fz * st.speed;
  const px = vb.x, pz = vb.z;
  let res: DriveResult;
  if (floating) {
    vb.vy = 0;
    res = stepBody(world, vb, dt, 0, null);
    const target = surface! - DRAFT;
    vb.y += (target - vb.y) * Math.min(1, dt * 6);
  } else res = stepBody(world, vb, dt, gravity, null);
  // rozbijalne auto uderza całym obrysem (maska, tył, boki), a nie dopiero kierowcą
  if (ride.seat.breakable && ride.type !== "plane") {
    // skręt w ścianę nie obraca auta przez nią
    if (st.heading !== heading0 && bodyHit(ride, px, pz, vb.y, st.heading, world) && !bodyHit(ride, px, pz, vb.y, heading0, world)) st.heading = heading0;
    if (bodyHit(ride, vb.x, vb.z, vb.y, st.heading, world) && !bodyHit(ride, px, pz, vb.y, st.heading, world)) {
      vb.x = px;
      vb.z = pz;
    }
  }
  // uderzenie w ścianę wytraca prędkość
  const moved = ((vb.x - px) * fx + (vb.z - pz) * fz) / Math.max(dt, 1e-4);
  if (Math.abs(moved) < Math.abs(st.speed) * 0.6) {
    res.impact = Math.abs(st.speed) - Math.abs(moved);
    st.speed = moved;
  }
  return res;
}
