// Ragdoll na silniku Rapier, liczony na serwerze (wszyscy widzą tę samą pozę). Tułów, głowa, ręce i nogi to osobne bryły połączone przegubami kulistymi.
// Leżąca postać zderza się z prawdziwymi klockami gry (ściany, schody, dziury w Union), blokami i terenem.
import { terrainContact, voxelBoxes, type Box, type CollisionWorld } from "./physics.ts";
import { RAPIER, staticCollider } from "./rigid.ts";
import { RAG_PIECES, matrix, type Piece, type RagPiece } from "./ragdollPose.ts";

type V3 = [number, number, number];
type Limb = Exclude<Piece, "torso">;

const GRAV = 170;
const SUBSTEP = 1 / 120;
/** poniżej tej wysokości ragdoll już nie spada (wypadł ze świata) */
const VOID_Y = -80;

interface LimbDef {
  /** staw w układzie tułowia i w układzie kończyny (jednostki postaci) */
  pivot: V3;
  own: V3;
  /** kierunek spoczynkowy od stawu i największe zgięcie (radiany) */
  rest: V3;
  maxAng: number;
  /** połowa rozmiaru kolizji - trochę mniejsza niż wygląd, żeby sąsiednie części się nie wypychały */
  half: V3;
}

const arm = (x: number): LimbDef => ({ pivot: [x, 1, 0], own: [0, 1, 0], rest: [0, -1, 0], maxAng: 2.3, half: [0.45, 0.95, 0.45] });
const leg = (x: number): LimbDef => ({ pivot: [x, -1, 0], own: [0, 1, 0], rest: [0, -1, 0], maxAng: 1.5, half: [0.45, 0.95, 0.45] });
const LIMBS: Record<Limb, LimbDef> = {
  head: { pivot: [0, 1, 0], own: [0, -0.65, 0], rest: [0, 1, 0], maxAng: 0.95, half: [0.55, 0.55, 0.55] },
  la: arm(-1.5),
  ra: arm(1.5),
  ll: leg(-0.5),
  rl: leg(0.5),
};

const apply = (R: number[], v: V3): V3 => [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]];
const xyz = (v: V3) => ({ x: v[0], y: v[1], z: v[2] });

export class Ragdoll {
  pieces: Record<Piece, RagPiece>;
  age = 0;
  private engine: RAPIER.World;
  private bodies = {} as Record<Piece, RAPIER.RigidBody>;
  private statics = new Map<string, { box: Box | null; collider: RAPIER.Collider }>();

  /** `kick` = prędkość wyrzutu (z rozbitego auta), `skip` = klocki, przez które ciało przelatuje */
  constructor(origin: V3, ry: number, private s: number, private world: CollisionWorld, kick?: V3, private skip?: Set<string>) {
    this.engine = new RAPIER.World({ x: 0, y: -GRAV, z: 0 });
    this.engine.integrationParameters.lengthUnit = 2;
    const rot = { x: 0, y: Math.sin(ry / 2), z: 0, w: Math.cos(ry / 2) };
    const R = matrix(rot);
    const center: V3 = [origin[0], origin[1] + 3 * s, origin[2]];
    // impuls: wyrzut w górę i w bok, obrót tułowia
    const vel = kick ? { x: kick[0], y: kick[1], z: kick[2] } : { x: (Math.random() - 0.5) * 12, y: 10 + Math.random() * 5, z: (Math.random() - 0.5) * 12 };
    const make = (name: Piece, at: V3, half: V3) => {
      const body = this.engine.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(...at)
          .setRotation(rot)
          .setLinvel(vel.x, vel.y, vel.z)
          .setAngularDamping(name === "torso" ? 0.4 : 2)
          .setCcdEnabled(true),
      );
      this.engine.createCollider(RAPIER.ColliderDesc.cuboid(half[0] * s, half[1] * s, half[2] * s).setFriction(0.8).setRestitution(0.1), body);
      this.bodies[name] = body;
      return body;
    };
    const torso = make("torso", center, [1, 1, 0.5]);
    torso.setAngvel({ x: (Math.random() - 0.5) * 6, y: (Math.random() - 0.5) * 3, z: (Math.random() - 0.5) * 6 }, true);
    for (const [name, l] of Object.entries(LIMBS) as [Limb, LimbDef][]) {
      const at = apply(R, [l.pivot[0] - l.own[0], l.pivot[1] - l.own[1], l.pivot[2] - l.own[2]]);
      const body = make(name, [center[0] + at[0] * s, center[1] + at[1] * s, center[2] + at[2] * s], l.half);
      const joint = RAPIER.JointData.spherical(xyz([l.pivot[0] * s, l.pivot[1] * s, l.pivot[2] * s]), xyz([l.own[0] * s, l.own[1] * s, l.own[2] * s]));
      this.engine.createImpulseJoint(joint, torso, body, true).setContactsEnabled(false);
    }
    this.pieces = {} as Record<Piece, RagPiece>;
    this.sync();
  }

  /** pamięć silnika (WASM) trzeba zwolnić ręcznie */
  free() {
    this.engine.free();
  }

  /** poza do wysłania klientom: po 7 liczb (pozycja i kwaternion) na część, w kolejności RAG_PIECES */
  pose(): number[] {
    const out: number[] = [];
    for (const name of RAG_PIECES) {
      const t = this.bodies[name].translation(), q = this.bodies[name].rotation();
      for (const v of [t.x, t.y, t.z, q.x, q.y, q.z, q.w]) out.push(Math.round(v * 1000) / 1000);
    }
    return out;
  }

  private sync() {
    for (const [name, body] of Object.entries(this.bodies) as [Piece, RAPIER.RigidBody][]) {
      const t = body.translation();
      this.pieces[name] = { p: [t.x, t.y, t.z], R: matrix(body.rotation()) };
    }
  }

  step(dt: number) {
    dt = Math.min(dt, 0.05);
    this.age += dt;
    if (dt <= 0 || this.bodies.torso.translation().y < VOID_Y) return;
    this.surroundings();
    // po chwili ciało uspokaja się zamiast dygotać
    if (this.age > 1.8) for (const b of Object.values(this.bodies)) b.setAngularDamping(4);
    const n = Math.ceil(dt / SUBSTEP);
    this.engine.timestep = dt / n;
    for (let i = 0; i < n; i++) {
      this.limit();
      this.engine.step();
      if (this.world.terrain) for (const b of Object.values(this.bodies)) this.onTerrain(b);
    }
    this.sync();
  }

  /** stawy nie wyginają się dalej niż u człowieka-klocka */
  private limit() {
    const torso = this.bodies.torso;
    const T = matrix(torso.rotation()), w = torso.angvel();
    for (const [name, l] of Object.entries(LIMBS) as [Limb, LimbDef][]) {
      const body = this.bodies[name];
      const want = apply(T, l.rest), have = apply(matrix(body.rotation()), l.rest);
      const cos = want[0] * have[0] + want[1] * have[1] + want[2] * have[2];
      const over = Math.acos(Math.max(-1, Math.min(1, cos))) - l.maxAng;
      if (over <= 0) continue;
      const axis: V3 = [have[1] * want[2] - have[2] * want[1], have[2] * want[0] - have[0] * want[2], have[0] * want[1] - have[1] * want[0]];
      const len = Math.hypot(...axis);
      if (len < 1e-4) continue;
      const k = Math.min(20, over * 20) / len;
      body.setAngvel({ x: w.x + axis[0] * k, y: w.y + axis[1] * k, z: w.z + axis[2] * k }, true);
    }
  }

  /** kolizje klocków i bloków w pobliżu leżącej postaci */
  private surroundings() {
    const at = this.bodies.torso.translation(), v = this.bodies.torso.linvel();
    const r = 6 * this.s + Math.hypot(v.x, v.y, v.z) * 0.1 + 2;
    for (const [key, s] of this.statics) {
      if (!s.box || this.world.get(key) === s.box) continue;
      this.engine.removeCollider(s.collider, true);
      this.statics.delete(key);
    }
    for (const box of this.world.query(at.x - r, at.x + r, at.z - r, at.z + r)) {
      const id = box.part.id;
      if (!box.part.collide || box.part.debris || this.skip?.has(id) || this.statics.has(id) || box.minY > at.y + r || box.maxY < at.y - r) continue;
      this.statics.set(id, { box, collider: this.engine.createCollider(staticCollider(box)) });
    }
    if (!this.world.voxels) return;
    for (const box of voxelBoxes(this.world.voxels, at.x - r, at.x + r, at.y - r, at.y + r, at.z - r, at.z + r)) {
      const key = `#${box.part.x},${box.part.y},${box.part.z}`;
      if (this.statics.has(key)) continue;
      const desc = RAPIER.ColliderDesc.cuboid(box.hx, box.hy, box.hz).setTranslation(box.part.x, box.part.y, box.part.z);
      this.statics.set(key, { box: null, collider: this.engine.createCollider(desc) });
    }
  }

  private onTerrain(body: RAPIER.RigidBody) {
    const at = body.translation(), radius = 0.5 * this.s;
    const hit = terrainContact(this.world.terrain!, at.x, at.y, at.z);
    if (!hit || hit.d >= radius) return;
    const [nx, ny, nz] = hit.n;
    const pen = Math.min(radius - hit.d, 2);
    body.setTranslation({ x: at.x + nx * pen, y: at.y + ny * pen, z: at.z + nz * pen }, true);
    const v = body.linvel();
    const vn = v.x * nx + v.y * ny + v.z * nz;
    if (vn < 0) body.setLinvel({ x: (v.x - vn * nx) * 0.9, y: v.y - vn * ny, z: (v.z - vn * nz) * 0.9 }, true);
  }
}
