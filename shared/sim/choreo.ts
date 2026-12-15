// Wspólna "reżyseria" pokazów botów (walka anime: animeDuel.ts, wielka walka: bigBattle.ts).
// Plan to lista zdarzeń w czasie (at), a postaciami-botami steruje ruch do celu (go) liczony co krok:
//  - ciała się nie przenikają: postacie trzymają odstęp (MIN_GAP w poziomie, gdy ich ciała są na tej samej wysokości)
//    od wszystkich - botów i prawdziwych graczy (bot się odsuwa, gracza nikt nie przesuwa),
//  - dash (pochylenie o 60°) kończy się, zanim postacie się zbliżą - pochylone głowy weszłyby w siebie,
//  - postać nie wchodzi w podłogę, a lądowanie stawia stopy dokładnie na wierzchu klocka (GameSim.standHeight).
// Czas liczy sam pokaz (step(dt)), więc test może przewinąć całość w ułamku sekundy.
import type { Anim } from "../types.ts";
import { animeId, type AnimeFx } from "../animePack.ts";
import type { GameSim } from "./gameSim.ts";

export type V3 = [number, number, number];

/** wysokość ciała postaci (od stóp do czubka głowy) */
export const BODY_H = 5.2;
/** najmniejsza odległość w poziomie między środkami postaci, gdy ich ciała są na tej samej wysokości (tułów 2 szer., ręce) */
export const MIN_GAP = 3;
/** wymiana ciosów: odległość środek-środek (kopnięcie i ciosy dochodzą do przeciwnika, ale ciała się nie stykają) */
export const CLASH_GAP = 4.4;
/**
 * dash (pochylenie o ~60° wokół stóp: głowa wysuwa się ok. 4.6 jednostki do przodu) kończy się na tylu jednostkach
 * od przeciwnika - dwie pochylone postacie bliżej niż 2 × 4.6 + głowa weszłyby w siebie głowami
 */
export const DASH_STOP = 11;

export interface Mover {
  sid: string;
  gx: number; gy: number; gz: number;
  speed: number;
  /** na kogo patrzy (sid) albo kąt; null = w kierunku ruchu */
  face: string | number | null;
  anim: Anim;
}

/**
 * O ile przesunąć postać A (stopy w `a`), żeby nie weszła w postać B (stopy w `b`): null = nie trzeba.
 * Ciała to pionowe bryły BODY_H; jeśli zachodzą na siebie w pionie, w poziomie muszą być min. `min` od siebie.
 */
export function bodyPush(a: V3, b: V3, min = MIN_GAP): [number, number] | null {
  const overlap = Math.min(a[1], b[1]) + BODY_H - Math.max(a[1], b[1]);
  if (overlap <= 0.4) return null;
  const dx = a[0] - b[0], dz = a[2] - b[2];
  const d = Math.hypot(dx, dz);
  if (d >= min - 1e-6) return null;
  if (d < 1e-4) return [min, 0];
  return [(dx / d) * (min - d), (dz / d) * (min - d)];
}

/** odległość w poziomie, gdy ciała zachodzą na siebie w pionie (Infinity = jedno nad drugim, nie dotykają się) */
export function bodyGap(a: V3, b: V3): number {
  const overlap = Math.min(a[1], b[1]) + BODY_H - Math.max(a[1], b[1]);
  return overlap <= 0.4 ? Infinity : Math.hypot(a[0] - b[0], a[2] - b[2]);
}

export const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

export class Choreo {
  /** czas od początku pokazu (s) */
  t = 0;
  done = false;
  /** przebieg (do testów i logów) */
  readonly events: string[] = [];
  protected queue: { at: number; fn: () => void }[] = [];
  protected movers = new Map<string, Mover>();
  protected rand: () => number;
  /** wbudowana animacja, którą bot właśnie gra (nazwa bez "@anime-") */
  protected playing = new Map<string, string | null>();

  constructor(protected sim: GameSim, seed?: number) {
    this.rand = rng(seed ?? Math.floor(Math.random() * 1e9));
  }

  /** całkowita długość pokazu (s) */
  get length() {
    return this.queue.length ? Math.max(...this.queue.map((q) => q.at)) : 0;
  }

  protected pick<T>(a: readonly T[]): T {
    return a[Math.floor(this.rand() * a.length)];
  }

  protected at(t: number, fn: () => void) {
    this.queue.push({ at: t, fn });
  }

  protected alive = (sid: string) => this.sim.players.has(sid);

  /** bot pisze na czacie (przez zwykły czat gry - filtr słów i limit spamu jak u graczy) */
  protected say(sid: string, text: string, v?: string) {
    if (this.alive(sid)) this.sim.handle(sid, "chat", v ? text.replace("{v}", v) : text);
  }

  protected anim(sid: string, name: string | null) {
    if (!this.alive(sid)) return;
    this.playing.set(sid, name);
    this.sim.actorAnimation(sid, name === null ? null : animeId(name));
  }

  protected pos(sid: string): V3 {
    const p = this.sim.players.get(sid);
    return p ? [p.x, p.y, p.z] : [0, 0, 0];
  }

  protected go(sid: string, to: V3, speed: number, anim: Anim = "fly", face: Mover["face"] = null) {
    const m = this.movers.get(sid);
    if (!m) return;
    Object.assign(m, { gx: to[0], gy: to[1], gz: to[2], speed, anim, face });
  }

  protected fx(f: AnimeFx) {
    this.sim.animeFx(f);
  }

  protected addMover(sid: string, face: string | null) {
    const p = this.sim.players.get(sid);
    if (!p) return;
    this.movers.set(sid, { sid, gx: p.x, gy: p.y, gz: p.z, speed: 0, face, anim: "idle" });
  }

  /** wysokość stóp na powierzchni pod punktem (stopy na wierzchu, ciało nie w klocku) */
  protected surface(x: number, z: number, nearY: number, fallback: number) {
    return this.sim.standHeight(x, z, nearY) ?? fallback;
  }

  /** postawienie bota od razu na powierzchni (pierwsze ustawienie przed walką) */
  protected place(sid: string, x: number, nearY: number, z: number, ry = 0) {
    const y = this.surface(x, z, nearY, nearY);
    this.sim.actorMove(sid, x, y, z, ry, "idle");
    const m = this.movers.get(sid);
    if (m) Object.assign(m, { gx: x, gy: y, gz: z, speed: 0 });
  }

  step(dt: number) {
    if (this.done) return;
    this.t += dt;
    this.queue.sort((a, b) => a.at - b.at);
    while (this.queue.length && this.queue[0].at <= this.t && !this.done) this.queue.shift()!.fn();
    if (this.done) return;
    this.tick(dt);
    if (this.done) return;
    for (const m of this.movers.values()) this.move(m, dt);
  }

  /** dodatkowa logika co krok (np. wygaśnięcie przytrzymania) */
  protected tick(_dt: number) {}

  protected move(m: Mover, dt: number) {
    const p = this.sim.players.get(m.sid);
    if (!p) return void this.movers.delete(m.sid);
    const dx = m.gx - p.x, dy = m.gy - p.y, dz = m.gz - p.z;
    const d = Math.hypot(dx, dy, dz);
    // szybko, ale z wyhamowaniem przy celu (dash wygląda jak w anime: start z miejsca, miękkie zatrzymanie)
    const v = Math.min(m.speed, 3 + d * 6);
    const k = d > 1e-3 ? Math.min(1, (v * dt) / d) : 1;
    let x = p.x + dx * k, y = p.y + dy * k, z = p.z + dz * k;
    // ciała się nie przenikają: odsuwamy bota od każdej innej postaci (gracza nikt nie przesuwa)
    for (const o of this.sim.players.values()) {
      if (o.sid === m.sid || o.dead) continue;
      const push = bodyPush([x, y, z], [o.x, o.y, o.z]);
      if (push) {
        x += push[0];
        z += push[1];
      }
    }
    // nie wchodzi w podłogę: wierzch klocka tuż pod stopami (albo trochę nad nimi) podnosi postać
    const floor = this.sim.groundBelow(x, y - 0.5, z, 3);
    if (floor !== null && floor > y) y = floor;
    let ry = p.ry;
    const f = typeof m.face === "string" ? this.sim.players.get(m.face) : null;
    if (f) ry = Math.atan2(-(f.x - x), -(f.z - z));
    else if (typeof m.face === "number") ry = m.face;
    else if (Math.hypot(dx, dz) > 0.3) ry = Math.atan2(-dx, -dz);
    // dash kończy się przed przeciwnikiem (pochylone ciało sięga ponad 4 jednostki do przodu)
    if (f && this.playing.get(m.sid) === "dash" && Math.hypot(f.x - x, f.y - y, f.z - z) < DASH_STOP) this.anim(m.sid, "ready");
    this.sim.actorMove(m.sid, x, y, z, ry, m.anim);
  }
}
