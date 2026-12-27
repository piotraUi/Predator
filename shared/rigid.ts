// Fizyka brył jak w Robloxie (silnik Rapier, liczona na serwerze): klocki z polem `dynamic` spadają, przewracają się,
// układają w stosy, toczą i dają się popychać; łączą je spawy, zawiasy, przeguby, liny i sprężyny.
// Klocki nieruchome stają się kolizjami dopiero, gdy coś ruchomego jest w pobliżu.
import RAPIER from "@dimforge/rapier3d-compat";
import { rotationMatrix, terrainContact, voxelBoxes, type Box, type CollisionWorld } from "./physics.ts";
import type { Part } from "./types.ts";

export { RAPIER };

await RAPIER.init();

const SUBSTEP = 1 / 60;
const PLAYER_H = 5.2;
/** trochę więcej niż promień gracza, żeby samo dotknięcie popychało (klient zatrzymuje gracza na powierzchni) */
const PUSH_R = 1.15;
const DENSITY: Record<string, number> = { plastic: 0.7, metal: 7.8, glass: 2.4, neon: 0.7 };

export interface RigidBody {
  id: string;
  part: Part;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  sleeping: boolean;
  /** pozycja i obrót ostatnio wysłane do klientów */
  sx: number; sy: number; sz: number;
  rot: [number, number, number];
  home: [number, number, number];
  handle: RAPIER.RigidBody;
}

export interface PushSource {
  id?: string;
  x: number; y: number; z: number;
  /** prędkość pozioma gracza (jednostki / s) */
  vx: number; vz: number;
}

/** punkt świata -> układ klocka (z jego obrotem) */
export function toLocal(part: Part, p: [number, number, number]): [number, number, number] {
  const r = turn(conj(quatOf(part)), { x: p[0] - part.x, y: p[1] - part.y, z: p[2] - part.z });
  return [r.x, r.y, r.z];
}
/** kierunek świata -> układ klocka */
export function dirToLocal(part: Part, d: [number, number, number]): [number, number, number] {
  const r = turn(conj(quatOf(part)), { x: d[0], y: d[1], z: d[2] });
  return [r.x, r.y, r.z];
}

export type JointType = "weld" | "hinge" | "ball" | "rope" | "spring" | "rod" | "prismatic" | "servo" | "motor";
/** złącza obrotowe (jedna oś swobody); servo trzyma kąt docelowy, motor kręci z prędkością, hinge: swobodny albo z silnikiem */
const isRevolute = (t: JointType) => t === "hinge" || t === "servo" || t === "motor";

/** grupy kolizji Rapiera z pola Part.cgroup: klocki z tą samą grupą (>0) nie zderzają się ze sobą, reszta jak zwykle */
export function groupsOf(part: Part): number {
  const g = part.cgroup && part.cgroup >= 1 && part.cgroup <= 15 ? Math.round(part.cgroup) : 0;
  const member = 1 << g;
  const filter = g ? 0xffff & ~member : 0xffff;
  return ((member << 16) | filter) >>> 0;
}

export interface JointSpec {
  type: JointType;
  /** id klocków */
  a: string;
  b: string;
  /** punkty zaczepienia w układzie klocka (domyślnie środek; zawias i przegub: pomiędzy klockami) */
  pa?: [number, number, number];
  pb?: [number, number, number];
  /** oś zawiasu w układzie klocka A */
  axis?: [number, number, number];
  /** lina: największa długość; sprężyna: długość spoczynkowa */
  length?: number;
  stiffness?: number;
  damping?: number;
  /** silnik zawiasu (radiany / s) */
  speed?: number;
  /** granice ruchu: zawias / servo w radianach, prowadnica w jednostkach (względem położenia początkowego) */
  min?: number;
  max?: number;
  /** servo: kąt docelowy (radiany) */
  target?: number;
}

type V3 = { x: number; y: number; z: number };
type Quat = { x: number; y: number; z: number; w: number };

const rad = Math.PI / 180;

function mul(a: Quat, b: Quat): Quat {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}
const conj = (q: Quat): Quat => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w });
function turn(q: Quat, v: V3): V3 {
  const r = mul(mul(q, { ...v, w: 0 }), conj(q));
  return { x: r.x, y: r.y, z: r.z };
}

/** kąty klocka (kolejność jak w rotationMatrix: Ry * Rx * Rz) -> kwaternion */
function quatOf(p: Part): Quat {
  const half = (deg: number) => [Math.sin((deg * rad) / 2), Math.cos((deg * rad) / 2)] as const;
  const [sx, cx] = half(p.rx ?? 0), [sy, cy] = half(p.ry), [sz, cz] = half(p.rz ?? 0);
  return mul(mul({ x: 0, y: sy, z: 0, w: cy }, { x: sx, y: 0, z: 0, w: cx }), { x: 0, y: 0, z: sz, w: cz });
}

/** kwaternion -> kąty klocka w stopniach */
export function anglesOf(q: Quat): [number, number, number] {
  const { x, y, z, w } = q;
  const m12 = 2 * (y * z - x * w);
  const round = (r: number) => Math.round((r / rad) * 10) / 10 || 0;
  if (Math.abs(m12) > 0.9999) {
    return [round(-Math.sign(m12) * (Math.PI / 2)), round(Math.atan2(-2 * (x * z - y * w), 1 - 2 * (y * y + z * z))), 0];
  }
  return [
    round(Math.asin(-m12)),
    round(Math.atan2(2 * (x * z + y * w), 1 - 2 * (x * x + y * y))),
    round(Math.atan2(2 * (x * y + z * w), 1 - 2 * (x * x + z * z))),
  ];
}

/** wierzchołki klina / klina narożnego w układzie klocka (jak w sdf z physics.ts) */
function wedgePoints(hx: number, hy: number, hz: number, corner: boolean): Float32Array {
  const bottom = [-hx, -hy, -hz, hx, -hy, -hz, -hx, -hy, hz, hx, -hy, hz];
  const top = corner ? [hx, hy, hz] : [-hx, hy, hz, hx, hy, hz];
  return new Float32Array([...bottom, ...top]);
}

function colliderFor(shape: Part["shape"], hx: number, hy: number, hz: number): RAPIER.ColliderDesc {
  const thin = (v: number) => Math.max(0.02, v);
  [hx, hy, hz] = [thin(hx), thin(hy), thin(hz)];
  if (shape === "sphere") return RAPIER.ColliderDesc.ball(Math.min(hx, hy, hz));
  if (shape === "cylinder") return RAPIER.ColliderDesc.cylinder(hy, Math.min(hx, hz));
  if (shape === "wedge" || shape === "cornerwedge") {
    const hull = RAPIER.ColliderDesc.convexHull(wedgePoints(hx, hy, hz, shape === "cornerwedge"));
    if (hull) return hull;
  }
  return RAPIER.ColliderDesc.cuboid(hx, hy, hz);
}

function pieces(tris: Float32Array): RAPIER.ColliderDesc | null {
  const index = Uint32Array.from({ length: tris.length / 3 }, (_, i) => i);
  return RAPIER.ColliderDesc.convexDecomposition(tris.slice(), index) ?? RAPIER.ColliderDesc.convexHull(tris.slice());
}

/** nieruchoma kolizja klocka (siatki - dokładna, z dziurami) w jego miejscu */
export function staticCollider(box: Box): RAPIER.ColliderDesc {
  const mesh = box.tris && RAPIER.ColliderDesc.trimesh(box.tris.slice(), Uint32Array.from({ length: box.tris.length / 3 }, (_, i) => i));
  return (mesh || colliderFor(box.part.shape, box.hx, box.hy, box.hz))
    .setTranslation(box.part.x, box.part.y, box.part.z)
    .setRotation(quatOf(box.part))
    .setFriction(box.part.friction ?? 0.5)
    .setCollisionGroups(groupsOf(box.part));
}

interface Joint {
  spec: JointSpec;
  joint: RAPIER.ImpulseJoint | null;
  /** ciała-kotwice dla nieruchomych końców */
  anchors: RAPIER.RigidBody[];
}

export class RigidWorld {
  readonly bodies = new Map<string, RigidBody>();
  private joints = new Map<string, Joint>();
  private engine: RAPIER.World | null = null;
  private statics = new Map<string, { box: Box | null; collider: RAPIER.Collider }>();
  private players = new Map<string, RAPIER.RigidBody>();

  constructor(private world: CollisionWorld, public gravity: number) {}

  private rapier(): RAPIER.World {
    if (!this.engine) {
      this.engine = new RAPIER.World({ x: 0, y: -this.gravity, z: 0 });
      this.engine.integrationParameters.lengthUnit = 2;
    }
    return this.engine;
  }

  add(part: Part): RigidBody {
    const old = this.bodies.get(part.id);
    if (old) return old;
    // ten klocek mógł być do tej pory nieruchomą kolizją
    this.dropStatic(part.id);
    const handle = this.rapier().createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(part.x, part.y, part.z)
        .setRotation(quatOf(part))
        .setAngularDamping(part.shape === "sphere" ? 0.6 : 0.2)
        .setLinearDamping(0.05)
        .setCcdEnabled(true),
    );
    const b: RigidBody = {
      id: part.id, part, x: part.x, y: part.y, z: part.z, vx: 0, vy: 0, vz: 0, sleeping: false,
      sx: part.x, sy: part.y, sz: part.z, rot: [part.rx ?? 0, part.ry, part.rz ?? 0], home: [part.x, part.y, part.z], handle,
    };
    this.bodies.set(part.id, b);
    this.shape(b);
    this.relink(part.id);
    return b;
  }

  private shape(b: RigidBody) {
    const engine = this.rapier();
    while (b.handle.numColliders() > 0) engine.removeCollider(b.handle.collider(0), false);
    const p = b.part;
    // ruchoma siatka: podział na wypukłe kawałki (V-HACD), więc dziury zostają dziurami
    const tris = this.world.get(b.id)?.tris;
    const desc = ((tris && pieces(tris)) || colliderFor(p.shape, p.sx / 2, p.sy / 2, p.sz / 2))
      .setRestitution(p.bounce ?? 0.3)
      .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Max)
      .setFriction(p.friction ?? 0.5)
      .setCollisionGroups(groupsOf(p))
      .setDensity(p.density ?? DENSITY[p.material ?? "plastic"] ?? 0.7);
    if (!p.collide) desc.setSensor(true);
    engine.createCollider(desc, b.handle);
  }

  remove(id: string) {
    const b = this.bodies.get(id);
    for (const [key, j] of this.joints) if (j.spec.a === id || j.spec.b === id) (this.unlink(j), b || this.joints.delete(key));
    if (b) {
      this.bodies.delete(id);
      this.engine?.removeRigidBody(b.handle);
      this.relink(id);
    }
    const gone = this.statics.get(id)?.box;
    this.dropStatic(id);
    if (gone) this.wakeNear(gone);
    if (b) this.wakeNear({ minX: b.x - b.part.sx, maxX: b.x + b.part.sx, minY: b.y - b.part.sy, maxY: b.y + b.part.sy, minZ: b.z - b.part.sz, maxZ: b.z + b.part.sz });
  }

  private wakeNear(box: { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number }) {
    for (const b of this.bodies.values()) {
      const r = Math.hypot(b.part.sx, b.part.sy, b.part.sz) / 2 + 1;
      if (b.x + r > box.minX && b.x - r < box.maxX && b.y + r > box.minY && b.y - r < box.maxY && b.z + r > box.minZ && b.z - r < box.maxZ) this.wake(b.id);
    }
  }

  wake(id: string) {
    const b = this.bodies.get(id);
    if (b) {
      b.sleeping = false;
      b.handle.wakeUp();
    }
  }

  private wakeAll() {
    for (const id of this.bodies.keys()) this.wake(id);
  }

  /** nagła zmiana (skrypt popchnął klocek): dodaje prędkość */
  push(id: string, vx: number, vy: number, vz: number) {
    const b = this.bodies.get(id);
    if (!b) return;
    const v = b.handle.linvel();
    this.setVelocity(id, v.x + vx, v.y + vy, v.z + vz);
  }

  setVelocity(id: string, vx: number, vy: number, vz: number) {
    const b = this.bodies.get(id);
    if (!b) return;
    b.handle.setLinvel({ x: vx, y: vy, z: vz }, true);
    b.vx = vx; b.vy = vy; b.vz = vz;
    b.sleeping = false;
  }

  setSpin(id: string, x: number, y: number, z: number) {
    this.bodies.get(id)?.handle.setAngvel({ x, y, z }, true);
  }

  /** popchnięcie z uwzględnieniem masy (part:ApplyImpulse) */
  impulse(id: string, x: number, y: number, z: number) {
    const b = this.bodies.get(id);
    if (!b) return;
    b.handle.applyImpulse({ x, y, z }, true);
    const v = b.handle.linvel();
    b.vx = v.x; b.vy = v.y; b.vz = v.z;
    b.sleeping = false;
  }

  mass(id: string) {
    return this.bodies.get(id)?.handle.mass() ?? 0;
  }

  teleport(id: string, x: number, y: number, z: number) {
    const b = this.bodies.get(id);
    if (!b) return;
    b.x = x; b.y = y; b.z = z; b.vx = b.vy = b.vz = 0;
    b.sx = x; b.sy = y; b.sz = z;
    b.handle.setTranslation({ x, y, z }, true);
    b.handle.setLinvel({ x: 0, y: 0, z: 0 }, true);
    b.handle.setAngvel({ x: 0, y: 0, z: 0 }, true);
    b.sleeping = false;
  }

  /** skrypt zmienił obrót, rozmiar albo materiał klocka */
  reshape(id: string) {
    const b = this.bodies.get(id);
    if (!b) return;
    b.handle.setRotation(quatOf(b.part), true);
    b.rot = [b.part.rx ?? 0, b.part.ry, b.part.rz ?? 0];
    this.shape(b);
    this.wake(id);
  }

  // ---------- złącza ----------

  joint(key: string, spec: JointSpec) {
    this.unjoint(key);
    const j: Joint = { spec: { ...spec }, joint: null, anchors: [] };
    this.joints.set(key, j);
    this.link(j);
  }

  unjoint(key: string) {
    const j = this.joints.get(key);
    if (!j) return;
    this.unlink(j);
    this.joints.delete(key);
    this.wakeAll();
  }

  motor(key: string, speed: number) {
    const j = this.joints.get(key);
    if (!j) return;
    j.spec.speed = speed;
    if (j.joint && (j.spec.type === "hinge" || j.spec.type === "motor")) (j.joint as RAPIER.RevoluteImpulseJoint).configureMotorVelocity(speed, 2000);
    this.wake(j.spec.a);
    this.wake(j.spec.b);
  }

  private relink(id: string) {
    for (const j of this.joints.values()) {
      if (j.spec.a !== id && j.spec.b !== id) continue;
      this.unlink(j);
      this.link(j);
    }
  }

  private unlink(j: Joint) {
    // usunięcie ciała w Rapierze usuwa też jego złącza
    if (j.joint && this.engine && this.engine.impulseJoints.contains(j.joint.handle)) this.engine.removeImpulseJoint(j.joint, true);
    for (const a of j.anchors) this.engine?.removeRigidBody(a);
    j.joint = null;
    j.anchors = [];
  }

  private link(j: Joint) {
    const { spec } = j;
    // co najmniej jeden koniec musi się ruszać
    if (!this.bodies.has(spec.a) && !this.bodies.has(spec.b)) return;
    const end = (id: string) => {
      const body = this.bodies.get(id)?.handle;
      if (body) return body;
      const part = this.world.get(id)?.part;
      if (!part) return null;
      const anchor = this.rapier().createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(part.x, part.y, part.z).setRotation(quatOf(part)));
      // kolizja nieruchomego końca jest na kotwicy: złącze wyłącza wtedy zderzenia między tą parą
      if (part.collide) this.rapier().createCollider(colliderFor(part.shape, part.sx / 2, part.sy / 2, part.sz / 2).setFriction(0.5), anchor);
      this.dropStatic(id);
      j.anchors.push(anchor);
      return anchor;
    };
    const a = end(spec.a), b = end(spec.b);
    if (!a || !b) return this.unlink(j);
    const pa = a.translation(), pb = b.translation(), qa = a.rotation(), qb = b.rotation();
    const middle = { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2, z: (pa.z + pb.z) / 2 };
    const local = (p: V3, q: Quat, at: V3) => turn(conj(q), { x: at.x - p.x, y: at.y - p.y, z: at.z - p.z });
    const point = (own: [number, number, number] | undefined, fallback: V3) => (own ? { x: own[0], y: own[1], z: own[2] } : fallback);
    const zero = { x: 0, y: 0, z: 0 };
    let data: RAPIER.JointData;
    if (spec.type === "weld") {
      // zostają w takim położeniu względem siebie, w jakim są teraz
      data = RAPIER.JointData.fixed(local(pa, qa, pb), mul(conj(qa), qb), zero, { x: 0, y: 0, z: 0, w: 1 });
    } else if (spec.type === "rod") {
      // sztywny drążek: stała odległość w obie strony (bardzo twarda sprężyna)
      const length = spec.length ?? Math.hypot(pb.x - pa.x, pb.y - pa.y, pb.z - pa.z);
      data = RAPIER.JointData.spring(length, spec.stiffness ?? 20000, spec.damping ?? 400, point(spec.pa, zero), point(spec.pb, zero));
    } else if (spec.type === "rope" || spec.type === "spring") {
      const length = spec.length ?? Math.hypot(pb.x - pa.x, pb.y - pa.y, pb.z - pa.z);
      data = spec.type === "rope"
        ? RAPIER.JointData.rope(length, point(spec.pa, zero), point(spec.pb, zero))
        : RAPIER.JointData.spring(length, spec.stiffness ?? 100, spec.damping ?? 5, point(spec.pa, zero), point(spec.pb, zero));
    } else {
      const at = point(spec.pa, local(pa, qa, middle));
      const world = turn(qa, at);
      const other = point(spec.pb, local(pb, qb, { x: pa.x + world.x, y: pa.y + world.y, z: pa.z + world.z }));
      const axis = point(spec.axis, { x: 0, y: 1, z: 0 });
      data = isRevolute(spec.type) ? RAPIER.JointData.revolute(at, other, axis) : spec.type === "prismatic" ? RAPIER.JointData.prismatic(at, other, axis) : RAPIER.JointData.spherical(at, other);
    }
    j.joint = this.rapier().createImpulseJoint(data, a, b, true);
    j.joint.setContactsEnabled(false);
    if (isRevolute(spec.type) || spec.type === "prismatic") {
      const unit = j.joint as RAPIER.RevoluteImpulseJoint;
      // współrzędna prowadnicy w Rapierze liczy się od B do A (odwrotnie niż "B względem A"), więc granice odwracamy
      if (spec.min !== undefined || spec.max !== undefined) {
        const lo = spec.min ?? -1e6, hi = spec.max ?? 1e6;
        if (spec.type === "prismatic") unit.setLimits(-hi, -lo);
        else unit.setLimits(lo, hi);
      }
      if ((spec.type === "hinge" || spec.type === "motor") && spec.speed) unit.configureMotorVelocity(spec.speed, 2000);
      if (spec.type === "servo") unit.configureMotorPosition(spec.target ?? 0, spec.stiffness ?? 200, spec.damping ?? 20);
    }
  }

  // ---------- krok ----------

  /** jeden krok symulacji; zwraca bryły, które się ruszyły (do wysłania klientom) */
  step(dt: number, pushers: PushSource[] = []): RigidBody[] {
    if (!this.engine || this.bodies.size === 0) return [];
    const engine = this.engine;
    engine.gravity = { x: 0, y: -this.gravity, z: 0 };
    // silnik zawiasu nie pozwala bryle zasnąć
    for (const j of this.joints.values()) if ((j.spec.speed && (j.spec.type === "hinge" || j.spec.type === "motor")) || j.spec.type === "servo") (this.wake(j.spec.a), this.wake(j.spec.b));
    const n = Math.max(1, Math.ceil(dt / SUBSTEP));
    engine.timestep = dt / n;
    this.syncStatics(dt);
    this.syncPlayers(pushers);
    for (let i = 0; i < n; i++) {
      for (const [key, body] of this.players) {
        const p = pushers.find((q, index) => (q.id ?? String(index)) === key)!;
        // płynnie w stronę nowej pozycji gracza
        const at = body.translation(), k = 1 / (n - i);
        body.setNextKinematicTranslation({ x: at.x + (p.x - at.x) * k, y: at.y + (p.y + PLAYER_H / 2 + 0.2 - at.y) * k, z: at.z + (p.z - at.z) * k });
      }
      engine.step();
      if (this.world.terrain) for (const b of this.bodies.values()) this.onTerrain(b);
    }
    const moved: RigidBody[] = [];
    for (const b of this.bodies.values()) {
      const at = b.handle.translation(), v = b.handle.linvel();
      b.x = at.x; b.y = at.y; b.z = at.z;
      b.vx = v.x; b.vy = v.y; b.vz = v.z;
      b.sleeping = b.handle.isSleeping();
      if (b.y < -300) {
        // spadł ze świata - wraca na pozycję początkową
        this.teleport(b.id, b.home[0], b.home[1] + 5, b.home[2]);
      }
      const rot = b.sleeping ? b.rot : anglesOf(b.handle.rotation());
      const turned = rot.some((a, i) => Math.abs(a - b.rot[i]) > 0.5);
      if (!turned && Math.abs(b.x - b.sx) + Math.abs(b.y - b.sy) + Math.abs(b.z - b.sz) < 0.02) continue;
      b.sx = b.x; b.sy = b.y; b.sz = b.z;
      b.rot = rot;
      Object.assign(b.part, { x: b.x, y: b.y, z: b.z, rx: rot[0], ry: rot[1], rz: rot[2] });
      this.world.set(b.part);
      moved.push(b);
    }
    return moved;
  }

  private dropStatic(key: string) {
    const s = this.statics.get(key);
    if (!s) return;
    this.engine!.removeCollider(s.collider, false);
    this.statics.delete(key);
  }

  /** kolizje dla nieruchomych klocków i bloków w pobliżu brył */
  private syncStatics(dt: number) {
    const engine = this.engine!;
    let changed = false;
    for (const [key, s] of this.statics) {
      if (!s.box || this.world.get(key) === s.box) continue;
      this.dropStatic(key);
      this.wakeNear(s.box);
      const now = this.world.get(key);
      if (now) this.wakeNear(now);
    }
    const blocks = new Set<string>();
    const jointed = new Set<string>();
    for (const j of this.joints.values()) if (j.anchors.length) jointed.add(j.spec.a).add(j.spec.b);
    for (const b of this.bodies.values()) {
      if (b.handle.isSleeping() && !this.world.voxels) continue;
      const p = b.part;
      const speed = Math.hypot(b.vx, b.vy, b.vz);
      const r = Math.hypot(p.sx, p.sy, p.sz) / 2 + speed * dt * 2 + 4;
      for (const box of this.world.query(b.x - r, b.x + r, b.z - r, b.z + r)) {
        const id = box.part.id;
        if (!box.part.collide || this.bodies.has(id) || this.statics.has(id) || jointed.has(id)) continue;
        if (box.minY > b.y + r || box.maxY < b.y - r) continue;
        const desc = staticCollider(box);
        this.statics.set(id, { box, collider: engine.createCollider(desc) });
      }
      if (this.world.voxels) {
        const around = Math.min(r, 12);
        for (const box of voxelBoxes(this.world.voxels, b.x - around, b.x + around, b.y - around, b.y + around, b.z - around, b.z + around)) {
          const key = `#${box.part.x},${box.part.y},${box.part.z}`;
          blocks.add(key);
          if (this.statics.has(key)) continue;
          const desc = RAPIER.ColliderDesc.cuboid(box.hx, box.hy, box.hz).setTranslation(box.part.x, box.part.y, box.part.z);
          this.statics.set(key, { box: null, collider: engine.createCollider(desc) });
        }
      }
    }
    for (const [key, s] of this.statics) {
      if (s.box || blocks.has(key)) continue;
      this.dropStatic(key);
      changed = true;
    }
    if (changed) this.wakeAll();
  }

  /** gracze jako ciała sterowane z zewnątrz: popychają bryły */
  private syncPlayers(pushers: PushSource[]) {
    const engine = this.engine!;
    const seen = new Set<string>();
    pushers.forEach((p, i) => {
      const key = p.id ?? String(i);
      seen.add(key);
      const at = { x: p.x, y: p.y + PLAYER_H / 2 + 0.2, z: p.z };
      let body = this.players.get(key);
      if (!body) {
        body = engine.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(at.x, at.y, at.z));
        // kapsuła zaczyna się nad stopami, żeby stojący na bryle jej nie wgniatał
        engine.createCollider(RAPIER.ColliderDesc.capsule(PLAYER_H / 2 - PUSH_R - 0.2, PUSH_R), body);
        this.players.set(key, body);
      }
      const now = body.translation();
      // teleport / odrodzenie: bez rozpędzania wszystkiego po drodze
      if (Math.hypot(now.x - at.x, now.y - at.y, now.z - at.z) > 8) body.setTranslation(at, false);
    });
    for (const [key, body] of this.players) {
      if (seen.has(key)) continue;
      engine.removeRigidBody(body);
      this.players.delete(key);
    }
  }

  private onTerrain(b: RigidBody) {
    if (b.handle.isSleeping()) return;
    const p = b.part, at = b.handle.translation();
    const m = rotationMatrix(...anglesOf(b.handle.rotation()));
    const ball = p.shape === "sphere";
    const radius = ball ? Math.min(p.sx, p.sy, p.sz) / 2 : 0;
    let worst: { pen: number; n: [number, number, number] } | null = null;
    for (const sx of ball ? [0] : [-1, 1])
      for (const sy of ball ? [0] : [-1, 1])
        for (const sz of ball ? [0] : [-1, 1]) {
          const x = (sx * p.sx) / 2, y = (sy * p.sy) / 2, z = (sz * p.sz) / 2;
          const hit = terrainContact(this.world.terrain!, at.x + m[0] * x + m[1] * y + m[2] * z, at.y + m[3] * x + m[4] * y + m[5] * z, at.z + m[6] * x + m[7] * y + m[8] * z);
          if (hit && hit.d < radius && (!worst || radius - hit.d > worst.pen)) worst = { pen: radius - hit.d, n: hit.n };
        }
    if (!worst) return;
    const [nx, ny, nz] = worst.n;
    const pen = Math.min(worst.pen, 2);
    b.handle.setTranslation({ x: at.x + nx * pen, y: at.y + ny * pen, z: at.z + nz * pen }, true);
    const v = b.handle.linvel();
    const vn = v.x * nx + v.y * ny + v.z * nz;
    if (vn >= 0) return;
    const e = -vn > 4 ? (p.bounce ?? 0.3) : 0;
    const damp = ball ? 0.995 : 0.92;
    b.handle.setLinvel({ x: (v.x - (1 + e) * vn * nx) * damp, y: v.y - (1 + e) * vn * ny, z: (v.z - (1 + e) * vn * nz) * damp }, true);
    const w = b.handle.angvel();
    b.handle.setAngvel({ x: w.x * damp, y: w.y * damp, z: w.z * damp }, true);
  }
}
