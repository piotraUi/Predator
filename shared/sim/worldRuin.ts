// KONIEC ŚWIATA (wielka walka - shared/sim/bigBattle.ts): serwer niszczy mapę naprawdę, ale tylko na chwilę.
//  - mołotowy wypalają klocki i zostawiają ogień, który sam się rozprzestrzenia (z limitem),
//  - meteoryty z czerwonym kręgiem ostrzegawczym: krater, rozbite i odlatujące klocki, zawalone budynki, fala uderzeniowa,
//  - ziemia pęka (szczeliny z lawą), wielkie podłogi pękają na kawałki, które po kolei spadają w otchłań,
//  - pioruny z piekielnego nieba, żar w powietrzu, niebo czerwienieje, pęka i rozpada się (stan "ruin" u graczy),
//  - gracze giną (meteoryt, wybuch, lawa, ogień, piorun) i odradzają się normalnie; moderatorzy w walce i boty - nie.
// Wokół miejsc startowych zostaje bezpieczna wyspa (SAFE_SPAWN_R), żeby odrodzeni mieli gdzie stanąć.
//
// BEZPIECZEŃSTWO ZAPISU: wszystko dzieje się w pamięci pokoju (GameSim) - zmienione klocki mają zapamiętany oryginał,
// a nowe (gruz, kawałki podłogi, lawa, kratery) mają id "@ruin-…" i znikają. restore() przywraca świat, niebo i zdrowie
// graczy: koniec walki, przerwanie z panelu, limit czasu; restart serwera i tak wczytuje grę od nowa z bazy.
// Serwer nigdy nie zapisuje świata gry z pokoju, więc zapisane gry twórców nie są ruszane.
import type { Part } from "../types.ts";
import { ruinLimits, RUIN_OFF, SAFE_SPAWN_R, type RuinPower, type RuinState } from "../ruin.ts";
import type { AnimeFx } from "../animePack.ts";
import type { GameSim, PartChange } from "./gameSim.ts";
import { rng } from "./choreo.ts";

export type V3 = [number, number, number];

/** pola klocka, które zniszczenie może zmienić - wracają w restore() */
interface Orig { x: number; y: number; z: number; rx: number; ry: number; rz: number; color: string; transparency: number; collide: boolean }

interface Fire { x: number; y: number; z: number; r: number; until: number; nextSpread: number }
interface Crack { id: string; x: number; y: number; z: number; len: number; w: number; ang: number; hot: boolean }
interface Chunk { id: string; x: number; z: number; top: number; hx: number; hz: number; safe: boolean; state: "solid" | "cracking" | "gone" }

export interface RuinOptions {
  power?: RuinPower;
  seed?: number;
  /** środek walki (wokół niego dzieje się najwięcej) */
  center?: V3;
  /** promień mapy, po której spadają meteoryty (domyślnie z rozmiaru świata) */
  radius?: number;
}

/** obrażenia (przy sile 2; siła 3 = x1.3, siła 1 = bez obrażeń) i ich przyczyny na czacie */
export const RUIN_DAMAGE = {
  meteor: { hit: 100, near: 40, why: "został trafiony meteorytem ☄️", whyNear: "nie uciekł przed wybuchem 💥" },
  lava: { perSec: 45, why: "wpadł do lawy 🌋" },
  fire: { perSec: 16, why: "spłonął 🔥" },
  bolt: { hit: 70, r: 3.5, why: "został trafiony piorunem ⚡" },
};

const CHAR = "#2a1d17";
const LAVA_DIM = "#8a1c00";
const LAVA = "#ff5a00";
const LAVA_HOT = "#ffb300";

const lerpHex = (a: string, b: string, k: number) => {
  const pa = /^#[0-9a-f]{6}$/i.test(a) ? parseInt(a.slice(1), 16) : 0x808080;
  const pb = parseInt(b.slice(1), 16);
  const ch = (s: number) => Math.round(((pa >> s) & 255) + (((pb >> s) & 255) - ((pa >> s) & 255)) * k);
  return "#" + [16, 8, 0].map((s) => ch(s).toString(16).padStart(2, "0")).join("");
};
const r2 = (n: number) => Math.round(n * 100) / 100;
/** najwięcej kraterów naraz (starsze znikają) */
const MAX_CRATERS = 18;

export class WorldRuin {
  /** stan wysyłany graczom */
  readonly state: RuinState = { ...RUIN_OFF, on: true, fires: [] };
  /** czas od początku (s) - liczy step(dt) */
  t = 0;
  active = true;
  /** poziom zagłady 0..1 - ustawia walka; od niego zależy, jak często coś spada, pęka i się wali */
  doom = 0;
  readonly power: RuinPower;
  readonly lim: ReturnType<typeof ruinLimits>;
  /** przebieg (testy i logi) */
  readonly stats = { scorched: 0, broken: 0, collapsed: 0, shattered: 0, crumbled: 0, cracks: 0, craters: 0, meteors: 0, bolts: 0, shocks: 0, fires: 0, deaths: 0, hurts: 0 };

  private orig = new Map<string, Orig>();
  private temps = new Set<string>();
  /** wielkie podłogi ukryte po rozpadzie na kawałki */
  private shattered = new Set<string>();
  private fires: Fire[] = [];
  private cracks: Crack[] = [];
  private chunks: Chunk[] = [];
  /** kratery (po dwa klocki) od najstarszego */
  private craters: string[][] = [];
  private queue: { at: number; fn: () => void }[] = [];
  private rand: () => number;
  private seq = 0;
  private safe: { x: number; z: number }[];
  private center: V3;
  private radius: number;
  private vehicleGroups = new Set<string>();
  /** klocki z fizyką: gdzie były przed walką (mogą spaść w otchłań razem z podłogą - wracają w restore) */
  private dynHome = new Map<string, { x: number; y: number; z: number; rx: number; ry: number; rz: number }>();
  private dirty = true;
  private lastSend = -9;
  private lastDeathMsg = -9;
  private pain = new Map<string, number>();
  private nextPain = 0;
  private inAir = 0;

  constructor(private sim: GameSim, o: RuinOptions = {}) {
    this.power = o.power ?? 2;
    this.lim = ruinLimits(this.power);
    this.rand = rng(o.seed ?? Math.floor(Math.random() * 1e9));
    this.safe = sim.spawnSpots().map((s) => ({ x: s.x, z: s.z }));
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of sim.allParts()) {
      if (p.kind === "seat" && p.vehicle && p.group) this.vehicleGroups.add(p.group);
      if (p.dynamic) this.dynHome.set(p.id, { x: p.x, y: p.y, z: p.z, rx: p.rx ?? 0, ry: p.ry, rz: p.rz ?? 0 });
      if (p.id.startsWith("@")) continue;
      minX = Math.min(minX, p.x - p.sx / 2);
      maxX = Math.max(maxX, p.x + p.sx / 2);
      minZ = Math.min(minZ, p.z - p.sz / 2);
      maxZ = Math.max(maxZ, p.z + p.sz / 2);
    }
    this.center = o.center ?? [Number.isFinite(minX) ? (minX + maxX) / 2 : 0, 0, Number.isFinite(minZ) ? (minZ + maxZ) / 2 : 0];
    const ext = Number.isFinite(minX) ? Math.max(maxX - minX, maxZ - minZ) / 2 : 60;
    this.radius = o.radius ?? Math.max(40, Math.min(150, ext));
    sim.ruinHook = { state: () => this.snapshot() };
    this.send(true);
  }

  // ---------- stan dla graczy ----------

  snapshot(): RuinState {
    return { ...this.state, fires: this.fires.map((f) => [r2(f.x), r2(f.y), r2(f.z), r2(f.r)] as [number, number, number, number]) };
  }

  /** niebo, pęknięcia, żar, drgania, etap - płynne przejście robi klient */
  setSky(p: Partial<Pick<RuinState, "sky" | "rift" | "embers" | "rumble" | "stage">>) {
    const s = this.state;
    const before = s.rift;
    Object.assign(s, p);
    for (const k of ["sky", "rift", "embers", "rumble"] as const) s[k] = Math.max(0, Math.min(1, s[k]));
    // każde mocniejsze pęknięcie nieba słychać i widać u wszystkich
    if (s.rift > before + 0.05) this.fx({ k: "skycrack" });
    this.dirty = true;
  }

  private send(force = false) {
    if (!this.active || (!force && (!this.dirty || this.t - this.lastSend < 0.5))) return;
    this.dirty = false;
    this.lastSend = this.t;
    this.sim.broadcastMsg("ruin", this.snapshot());
  }

  private fx(f: AnimeFx) {
    this.sim.animeFx(f);
  }

  private later(dt: number, fn: () => void) {
    this.queue.push({ at: this.t + dt, fn });
  }

  // ---------- co wolno niszczyć ----------

  isSafe(x: number, z: number, extra = 0) {
    return this.safe.some((s) => Math.hypot(s.x - x, s.z - z) < SAFE_SPAWN_R + extra);
  }

  private humans() {
    return [...this.sim.players.values()].filter((p) => !p.actor);
  }

  /** zwykły klocek świata, który można spalić / rozbić / zawalić (bez spawnu, siedzeń, pojazdów, NPC, fizyki, ekranów) */
  private touchable(p: Readonly<Part>) {
    if (p.id.startsWith("@") || p.kind !== "normal" || p.transparency >= 0.95 || this.shattered.has(p.id)) return false;
    if (p.dynamic || p.vehicle || p.link || p.piston || p.screen || p.debris || p.click) return false;
    if (p.group && this.vehicleGroups.has(p.group)) return false;
    return !this.isSafe(p.x, p.z, Math.max(p.sx, p.sz) / 2);
  }

  /** zapamiętuje oryginał przed pierwszą zmianą; false = limit zmienionych klocków */
  private keep(p: Readonly<Part>) {
    if (this.orig.has(p.id)) return true;
    if (this.orig.size >= this.lim.touched) return false;
    this.orig.set(p.id, { x: p.x, y: p.y, z: p.z, rx: p.rx ?? 0, ry: p.ry, rz: p.rz ?? 0, color: p.color, transparency: p.transparency, collide: p.collide });
    return true;
  }

  private set(id: string, c: PartChange) {
    if (!this.active) return;
    const p = this.sim.partById(id);
    if (!p || (!id.startsWith("@") && !this.keep(p))) return;
    this.sim.ruinSet(id, c);
  }

  private addTemp(part: Omit<Part, "id" | "kind" | "transparency" | "collide" | "ry"> & Partial<Pick<Part, "transparency" | "collide" | "ry">>, tag: string): string | null {
    if (!this.active || this.temps.size >= this.lim.temps) return null;
    const id = `@ruin-${tag}${++this.seq}`;
    const ok = this.sim.addTempPart({ kind: "normal", transparency: 0, collide: false, ry: 0, ...part, id } as Part);
    if (!ok) return null;
    this.temps.add(id);
    return id;
  }

  private dropTemp(id: string) {
    if (!this.temps.delete(id)) return;
    this.sim.removeTempPart(id);
  }

  /** klocki w promieniu (w poziomie, z zapasem na rozmiar) i w rozsądnej wysokości */
  private near(x: number, y: number, z: number, r: number, max: number) {
    const out: { p: Readonly<Part>; d: number }[] = [];
    for (const p of this.sim.allParts()) {
      if (!this.touchable(p)) continue;
      const d = Math.hypot(p.x - x, p.z - z) - Math.min(p.sx, p.sz) / 2;
      if (d > r || Math.abs(p.y - y) > r + p.sy / 2 + 4) continue;
      out.push({ p, d });
    }
    return out.sort((a, b) => a.d - b.d).slice(0, max);
  }

  private isFloor(p: Readonly<Part>) {
    return Math.max(p.sx, p.sz) >= 20 && p.sy <= 14 && p.sy < Math.min(p.sx, p.sz);
  }

  // ---------- zniszczenia ----------

  /** wypalenie: klocki w promieniu ciemnieją (zwęglone) */
  scorch(x: number, y: number, z: number, r: number, max = 8) {
    let n = 0;
    for (const { p, d } of this.near(x, y, z, r, max)) {
      const o = this.orig.get(p.id);
      const k = Math.max(0.35, 0.75 * (1 - Math.max(0, d) / Math.max(1, r)));
      const base = o?.color ?? p.color;
      const now = lerpHex(base, CHAR, k);
      if (now === p.color) continue;
      this.set(p.id, { color: now });
      n++;
    }
    this.stats.scorched += n;
    return n;
  }

  /** płonące miejsce (ogień rozchodzi się sam - step); zwraca false przy limicie */
  ignite(x: number, y: number, z: number, r: number, secs: number) {
    if (!this.active) return false;
    if (this.isSafe(x, z, -4)) return false;
    // blisko innego ognia - tylko go wydłużamy
    const same = this.fires.find((f) => Math.hypot(f.x - x, f.z - z) < Math.max(f.r, r) * 0.8 && Math.abs(f.y - y) < 3);
    if (same) {
      same.until = Math.max(same.until, this.t + secs);
      same.r = Math.min(6, Math.max(same.r, r));
      return true;
    }
    if (this.fires.length >= this.lim.fires) this.fires.sort((a, b) => a.until - b.until).shift();
    this.fires.push({ x, y, z, r: Math.min(6, r), until: this.t + secs, nextSpread: this.t + 2 + this.rand() * 2 });
    this.stats.fires++;
    this.dirty = true;
    return true;
  }

  /** mały / średni klocek odrywa się, leci w górę i w bok od wybuchu, a potem spada w otchłań */
  breakPart(p: Readonly<Part>, from: V3, force = 1) {
    if (!this.touchable(p) || !this.keep(p)) return false;
    const dx = p.x - from[0], dz = p.z - from[2];
    const d = Math.hypot(dx, dz) || 1;
    const out = (6 + this.rand() * 10) * force;
    const up = (5 + this.rand() * 12) * force;
    const tw = 0.7 + this.rand() * 0.5;
    this.set(p.id, {
      x: r2(p.x + (dx / d) * out), y: r2(p.y + up), z: r2(p.z + (dz / d) * out),
      rx: Math.round((this.rand() - 0.5) * 340), rz: Math.round((this.rand() - 0.5) * 340),
      collide: false, color: lerpHex(this.orig.get(p.id)!.color, CHAR, 0.45), tw,
    });
    const id = p.id;
    this.later(tw, () => {
      const q = this.sim.partById(id);
      if (q) this.set(id, { x: r2(q.x + (dx / d) * 4), y: -180, z: r2(q.z + (dz / d) * 4), tw: 2.6 });
    });
    this.later(tw + 2.8, () => this.set(id, { transparency: 1 }));
    this.stats.broken++;
    return true;
  }

  /** wysoki klocek (ściana, wieża, budynek) przewraca się od wybuchu i zapada */
  collapse(p: Readonly<Part>, from: V3) {
    if (!this.touchable(p) || !this.keep(p)) return false;
    const dx = p.x - from[0], dz = p.z - from[2];
    const d = Math.hypot(dx, dz) || 1;
    const tilt = 55 + this.rand() * 30;
    // przechył od wybuchu: wokół osi prostopadłej do kierunku (w przybliżeniu rx/rz)
    const rx = Math.round((dz / d) * tilt), rz = Math.round((-dx / d) * tilt);
    this.set(p.id, { rx, rz, y: r2(p.y - p.sy * 0.3), x: r2(p.x + (dx / d) * p.sy * 0.3), z: r2(p.z + (dz / d) * p.sy * 0.3), collide: false, color: lerpHex(this.orig.get(p.id)!.color, CHAR, 0.3), tw: 1.4 + this.rand() * 0.6 });
    const id = p.id, y0 = p.y, sy = p.sy;
    // po chwili osuwa się jeszcze niżej (gruzowisko)
    this.later(6 + this.rand() * 4, () => this.set(id, { y: r2(y0 - sy * 0.75), tw: 3 }));
    this.sim.broadcastMsg("fx", { kind: "dust", x: p.x, y: p.y - p.sy / 2 + 1, z: p.z, n: 30 });
    this.stats.collapsed++;
    return true;
  }

  /** wielka podłoga pęka na kawałki (tymczasowe klocki) - te potem po kolei spadają w otchłań; bezpieczne zostają */
  shatter(p: Readonly<Part>) {
    // podłoga może sięgać pod spawn (wtedy pęka cała, ale kawałki przy spawnie zostają) - stąd bez touchable()
    if (!this.active || p.kind !== "normal" || p.id.startsWith("@") || this.shattered.has(p.id)) return false;
    if (p.group && this.vehicleGroups.has(p.group)) return false;
    if (!this.isFloor(p) || p.shape !== "box" || p.mesh || p.union || (p.rx ?? 0) !== 0 || (p.rz ?? 0) !== 0 || ((p.ry % 90) + 90) % 90 > 0.01) return false;
    if (p.dynamic || p.vehicle || p.link || p.piston || p.screen || p.transparency >= 0.95) return false;
    const swap = Math.round(((p.ry % 180) + 180) % 180) === 90;
    const w = swap ? p.sz : p.sx, dpt = swap ? p.sx : p.sz;
    const nx = Math.max(1, Math.min(this.lim.grid, Math.round(w / 16)));
    const nz = Math.max(1, Math.min(this.lim.grid, Math.round(dpt / 16)));
    if (nx * nz < 2 || this.temps.size + nx * nz > this.lim.temps || !this.keep(p)) return false;
    const cw = w / nx, cd = dpt / nz;
    const top = p.y + p.sy / 2;
    const made: Chunk[] = [];
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < nz; j++) {
        const x = p.x - w / 2 + cw * (i + 0.5), z = p.z - dpt / 2 + cd * (j + 0.5);
        const id = this.addTemp({ name: "@Gruz", shape: "box", x: r2(x), y: p.y, z: r2(z), sx: r2(cw), sy: p.sy, sz: r2(cd), color: p.color, ...(p.material ? { material: p.material } : {}), ...(p.texture ? { texture: p.texture } : {}), collide: p.collide }, "c");
        if (!id) continue;
        const safe = this.safe.some((s) => Math.abs(s.x - x) < cw / 2 + SAFE_SPAWN_R && Math.abs(s.z - z) < cd / 2 + SAFE_SPAWN_R);
        made.push({ id, x, z, top, hx: cw / 2, hz: cd / 2, safe, state: "solid" });
      }
    if (!made.length) return false;
    this.chunks.push(...made);
    // kawałki już są u graczy (partAdd od razu) - dopiero teraz znika cała płyta, więc nikt nie spada przez szparę
    this.shattered.add(p.id);
    this.sim.ruinSet(p.id, { transparency: 1, collide: false });
    this.fx({ k: "quake", x: p.x, z: p.z, r: Math.max(w, dpt), secs: 1.5, p: 1.6 });
    this.stats.shattered++;
    return true;
  }

  /** kawałek podłogi: najpierw pęka i świeci (ostrzeżenie), po chwili wszystko, co na nim stoi, spada w otchłań */
  crumble(c: Chunk) {
    if (c.safe || c.state !== "solid" || !this.active) return false;
    c.state = "cracking";
    const p = this.sim.partById(c.id);
    if (!p) return false;
    this.set(c.id, { color: lerpHex(p.color, "#3a0d00", 0.6), y: r2(p.y - 0.4), tw: 0.3 });
    this.sim.broadcastMsg("fx", { kind: "dust", x: c.x, y: c.top + 0.5, z: c.z, n: 40 });
    this.sim.broadcastMsg("fx", { kind: "sparks", x: c.x, y: c.top + 0.5, z: c.z, n: 20 });
    this.fx({ k: "quake", x: c.x, z: c.z, r: Math.max(c.hx, c.hz) * 3, secs: 1.6, p: 1.2 });
    this.later(1.8, () => {
      // najpierw znika kolizja (gracze zaczynają spadać sami), dopiero w następnym kroku kawałek leci w dół
      this.set(c.id, { collide: false });
      // to, co stało na kawałku, leci razem z nim
      let n = 0;
      for (const q of this.sim.allParts()) {
        if (n >= 20 || !this.touchable(q) || q.y - q.sy / 2 < c.top - 1 || q.y - q.sy / 2 > c.top + 4) continue;
        if (Math.abs(q.x - c.x) > c.hx || Math.abs(q.z - c.z) > c.hz) continue;
        if (!this.keep(q)) break;
        const id = q.id;
        this.set(id, { collide: false });
        this.later(0.15 + this.rand() * 0.4, () => {
          const r = this.sim.partById(id);
          if (r) this.set(id, { y: -200, rx: Math.round((this.rand() - 0.5) * 200), rz: Math.round((this.rand() - 0.5) * 200), tw: 3.5 + this.rand() });
        });
        this.later(4.8, () => this.set(id, { transparency: 1 }));
        n++;
      }
    });
    this.later(1.95, () => {
      const q = this.sim.partById(c.id);
      if (q) this.set(c.id, { y: -200, rx: Math.round((this.rand() - 0.5) * 60), rz: Math.round((this.rand() - 0.5) * 60), tw: 4 });
      c.state = "gone";
      this.stats.crumbled++;
    });
    this.later(6.2, () => this.set(c.id, { transparency: 1 }));
    return true;
  }

  /** szczelina z lawą: najpierw ciemnoczerwona (ostrzeżenie), po chwili gorąca - stanie w niej parzy */
  crack(x: number, z: number, ang: number, len: number) {
    if (!this.active || this.cracks.length >= this.lim.cracks || this.isSafe(x, z, len / 2 + 2)) return null;
    if (this.humans().some((h) => Math.hypot(h.x - x, h.z - z) < len / 2 + 2.5)) return null;
    const y = this.sim.standHeight(x, z, this.center[1] + 5, 60);
    if (y === null) return null;
    const w = 0.9 + this.rand() * 0.9;
    const id = this.addTemp({ name: "@Lawa", shape: "box", x: r2(x), y: r2(y + 0.07), z: r2(z), sx: r2(w), sy: 0.16, sz: r2(len), ry: Math.round((ang * 180) / Math.PI), color: LAVA_DIM, material: "neon" }, "l");
    if (!id) return null;
    const c: Crack = { id, x, y, z, len, w, ang, hot: false };
    this.cracks.push(c);
    this.scorch(x, y, z, len / 2, 4);
    this.sim.broadcastMsg("fx", { kind: "dust", x, y: y + 0.4, z, n: 18 });
    this.later(1.5, () => {
      if (!this.temps.has(id)) return;
      c.hot = true;
      this.set(id, { color: this.rand() < 0.5 ? LAVA : LAVA_HOT, sy: 0.3 });
      this.sim.broadcastMsg("fx", { kind: "fire", x, y: y + 0.3, z, n: 14 });
    });
    this.stats.cracks++;
    return c;
  }

  /** krater: ciemny ślad i żarzący się środek, który po chwili stygnie */
  crater(x: number, y: number, z: number, r: number) {
    // najstarsze kratery znikają (limit klocków zostaje na rozpad podłóg i lawę)
    while (this.craters.length >= MAX_CRATERS) for (const id of this.craters.shift()!) this.dropTemp(id);
    const a = this.addTemp({ name: "@Krater", shape: "cylinder", x: r2(x), y: r2(y + 0.05), z: r2(z), sx: r2(r * 2.2), sy: 0.12, sz: r2(r * 2.2), color: "#1b120e" }, "k");
    const b = this.addTemp({ name: "@Krater", shape: "cylinder", x: r2(x), y: r2(y + 0.1), z: r2(z), sx: r2(r * 0.9), sy: 0.14, sz: r2(r * 0.9), color: LAVA, material: "neon" }, "k");
    if (b) this.later(6, () => this.set(b, { color: "#3a1206", material: "plastic" }));
    if (a || b) {
      this.stats.craters++;
      this.craters.push([a, b].filter((v): v is string => !!v));
    }
  }

  // ---------- zdarzenia ----------

  /** meteoryt: krąg ostrzegawczy i lot z nieba (`secs`), potem uderzenie */
  meteor(to: V3, secs = 1.8, r = 4.5) {
    if (!this.active || this.inAir >= this.lim.meteors) return false;
    this.inAir++;
    const a = this.rand() * Math.PI * 2;
    const from: V3 = [to[0] + Math.cos(a) * 55, to[1] + 140, to[2] + Math.sin(a) * 55];
    this.fx({ k: "meteor", from, to, secs, r });
    this.stats.meteors++;
    this.later(secs, () => {
      this.inAir = Math.max(0, this.inAir - 1);
      this.impact(to, r);
    });
    return true;
  }

  /** uderzenie (meteoryt, wielki wybuch): ogień, krater, rozbite i zawalone klocki, rany */
  impact(at: V3, r: number) {
    if (!this.active) return;
    const [x, y, z] = at;
    this.fx({ k: "boom", x, y: y + 0.5, z, big: true });
    this.fx({ k: "shock", x, y: y + 0.4, z, r: r * 3.5, c: "#ff7043" });
    this.fx({ k: "quake", x, z, r: r * 10, secs: 1.2, p: 1.8 });
    if (!this.isSafe(x, z)) this.crater(x, y, z, r * 0.7);
    for (const { p } of this.near(x, y, z, r * 1.6, 10)) {
      if (this.isFloor(p)) {
        if (this.power >= 2 && this.doom > 0.55 && this.rand() < 0.35) this.shatter(p);
        continue;
      }
      if (p.sy >= 6 && p.sy >= Math.max(p.sx, p.sz) * 0.7) this.collapse(p, at);
      else if (Math.max(p.sx, p.sy, p.sz) <= 12 && p.sx * p.sy * p.sz <= 400) this.breakPart(p, at, 1.2);
    }
    this.scorch(x, y, z, r * 2.2, 12);
    this.ignite(x, y + 0.2, z, r * 0.7, 14 + this.rand() * 10);
    this.hurtAround(x, y, z, r * 0.75, r * 1.7, RUIN_DAMAGE.meteor.hit, RUIN_DAMAGE.meteor.near, RUIN_DAMAGE.meteor.why, RUIN_DAMAGE.meteor.whyNear);
  }

  /** piorun z piekielnego nieba */
  bolt(x: number, z: number) {
    if (!this.active) return;
    const y = this.sim.standHeight(x, z, this.center[1] + 10, 80) ?? this.center[1];
    this.fx({ k: "bolt", x, y, z });
    this.stats.bolts++;
    this.later(0.12, () => {
      this.fx({ k: "impact", x, y: y + 0.5, z, big: true });
      this.scorch(x, y, z, 3, 4);
      this.ignite(x, y + 0.2, z, 1.6, 8);
      const b = RUIN_DAMAGE.bolt;
      this.hurtAround(x, y, z, b.r, 0, b.hit, 0, b.why, "");
    });
  }

  /** fala uderzeniowa: pierścień przez pół mapy, drgania, lekkie przedmioty odlatują */
  shock(x: number, z: number, r = 60) {
    if (!this.active) return;
    const y = this.sim.standHeight(x, z, this.center[1] + 5, 60) ?? this.center[1];
    this.fx({ k: "shock", x, y: y + 0.5, z, r, c: "#ffab40" });
    this.fx({ k: "quake", x, z, r: r * 1.5, secs: 2.5, p: 2.2 });
    this.stats.shocks++;
    let n = 0;
    for (const { p } of this.near(x, y, z, r * 0.6, 40)) {
      if (n >= 6) break;
      if (!this.isFloor(p) && Math.max(p.sx, p.sy, p.sz) <= 6 && this.rand() < 0.5 && this.breakPart(p, [x, y, z], 0.8)) n++;
    }
  }

  /** rany w promieniu: `rHit` = `hit` obrażeń, dalej do `rNear` = `near` */
  private hurtAround(x: number, y: number, z: number, rHit: number, rNear: number, hit: number, near: number, why: string, whyNear: string) {
    if (this.power === 1) return;
    const k = this.power === 3 ? 1.3 : 1;
    for (const h of this.humans()) {
      const d = Math.hypot(h.x - x, h.z - z);
      // bezpieczna wyspa przy spawnie: tam nic nie rani
      if (Math.abs(h.y - y) > 8 || this.isSafe(h.x, h.z)) continue;
      if (d < rHit) this.hurt(h.sid, hit * k, why);
      else if (d < rNear && near > 0) this.hurt(h.sid, near * k, whyNear);
    }
  }

  private hurt(sid: string, amount: number, why: string) {
    // na czacie najwyżej jedna śmierć na 1.5 s (przy wielu graczach czat byłby nieczytelny)
    const msg = this.t - this.lastDeathMsg > 1.5;
    const r = this.sim.envDamage(sid, amount, msg ? why : "");
    if (r === "dead") {
      this.stats.deaths++;
      if (msg) this.lastDeathMsg = this.t;
      const p = this.sim.players.get(sid);
      if (p) this.sim.broadcastMsg("fx", { kind: "fire", x: p.x, y: p.y + 2, z: p.z, n: 20 });
    } else if (r === "hurt") this.stats.hurts++;
  }

  // ---------- reżyser chaosu: losowe zdarzenia zależne od poziomu zagłady ----------

  /** losowy punkt na mapie (na powierzchni) - z dala od bezpiecznej wyspy */
  spot(minR = 6, maxR = this.radius, nearY = this.center[1]): V3 | null {
    for (let i = 0; i < 14; i++) {
      const a = this.rand() * Math.PI * 2, r = minR + Math.sqrt(this.rand()) * (maxR - minR);
      const x = this.center[0] + Math.cos(a) * r, z = this.center[2] + Math.sin(a) * r;
      if (this.isSafe(x, z, 3)) continue;
      const y = this.sim.standHeight(x, z, nearY + 10, 120);
      if (y === null) continue;
      return [x, y, z];
    }
    return null;
  }

  /** punkt obok losowego gracza (meteoryt "celuje" w graczy - krąg ostrzegawczy daje czas na ucieczkę) */
  private nearHuman(): V3 | null {
    const list = this.humans().filter((h) => !h.dead && !this.isSafe(h.x, h.z, 2));
    if (!list.length) return null;
    const h = list[Math.floor(this.rand() * list.length)];
    const a = this.rand() * Math.PI * 2, r = 1.5 + this.rand() * 4;
    const x = h.x + Math.cos(a) * r, z = h.z + Math.sin(a) * r;
    if (this.isSafe(x, z, 2)) return null;
    const y = this.sim.standHeight(x, z, h.y, 30);
    return y === null ? null : [x, y, z];
  }

  private chance(perSec: number, dt: number) {
    return this.rand() < perSec * dt;
  }

  private director(dt: number) {
    const d = this.doom;
    if (d <= 0) return;
    const pk = this.power === 3 ? 1.35 : this.power === 1 ? 0.6 : 1;
    if (this.chance(0.85 * d * pk, dt)) {
      const to = this.power >= 2 && this.rand() < 0.3 ? this.nearHuman() : null;
      const s = to ?? this.spot(4);
      if (s) this.meteor(s, 1.6 + this.rand() * 0.8, 3.5 + this.rand() * 2.5 * (0.5 + d));
    }
    if (this.state.sky > 0.45 && this.chance(0.45 * d * pk, dt)) {
      const s = this.spot(4);
      if (s) this.bolt(s[0], s[2]);
    }
    if (d > 0.3 && this.chance(0.5 * d * pk, dt)) this.growCrack();
    if (d > 0.4 && this.chance(0.25 * d * pk, dt)) {
      const s = this.spot(4);
      const tall = s ? this.near(s[0], s[1], s[2], 25, 30).find(({ p }) => !this.orig.has(p.id) && p.sy >= 6 && p.sy >= Math.max(p.sx, p.sz) * 0.7) : undefined;
      if (tall && s) this.collapse(tall.p, [s[0] + (this.rand() - 0.5) * 6, s[1], s[2] + (this.rand() - 0.5) * 6]);
    }
    if (d > 0.6 && this.power >= 2 && this.chance(0.2 * d, dt)) {
      const floors = [...this.sim.allParts()].filter((p) => this.isFloor(p) && !this.shattered.has(p.id) && !p.id.startsWith("@") && p.kind === "normal");
      const f = floors[Math.floor(this.rand() * floors.length)];
      if (f) this.shatter(f);
    }
    if (d > 0.55 && this.chance(0.7 * d * pk, dt)) {
      const list = this.chunks.filter((c) => c.state === "solid" && !c.safe);
      // najpierw te dalej od walki (mapa rozpada się od brzegów)
      list.sort((a, b) => Math.hypot(b.x - this.center[0], b.z - this.center[2]) - Math.hypot(a.x - this.center[0], a.z - this.center[2]));
      const c = list[Math.floor(this.rand() * Math.min(3, list.length))];
      if (c) this.crumble(c);
    }
    if (d > 0.7 && this.chance(0.1 * d * pk, dt)) {
      const s = this.spot(0, this.radius * 0.7);
      if (s) this.shock(s[0], s[2], 50 + this.rand() * 30);
    }
  }

  /** ziemia pęka: nowa szczelina obok poprzedniej (ciąg szczelin wygląda jak rozłam) albo w nowym miejscu */
  growCrack() {
    const last = this.cracks[this.cracks.length - 1];
    if (last && this.rand() < 0.65) {
      const a = last.ang + (this.rand() - 0.5) * 1.2;
      const len = 4 + this.rand() * 5;
      const ex = last.x + Math.sin(last.ang) * (last.len / 2), ez = last.z + Math.cos(last.ang) * (last.len / 2);
      return this.crack(ex + Math.sin(a) * (len / 2), ez + Math.cos(a) * (len / 2), a, len);
    }
    const s = this.spot(6);
    return s ? this.crack(s[0], s[2], this.rand() * Math.PI, 4 + this.rand() * 6) : null;
  }

  // ---------- krok ----------

  step(dt: number) {
    if (!this.active) return;
    this.t += dt;
    this.queue.sort((a, b) => a.at - b.at);
    while (this.queue.length && this.queue[0].at <= this.t && this.active) this.queue.shift()!.fn();
    if (!this.active) return;
    this.director(dt);
    this.stepFires();
    this.stepPain(dt);
    this.send();
  }

  /** ogień gaśnie po czasie, a zanim zgaśnie - przeskakuje na pobliskie klocki */
  private stepFires() {
    const before = this.fires.length;
    this.fires = this.fires.filter((f) => f.until > this.t);
    if (this.fires.length !== before) this.dirty = true;
    for (const f of [...this.fires]) {
      if (this.t < f.nextSpread) continue;
      f.nextSpread = this.t + 2.5 + this.rand() * 3;
      if (this.rand() > 0.55) continue;
      const list = this.near(f.x, f.y, f.z, 9, 6).filter(({ p, d }) => d > f.r * 0.5 && !this.fires.some((g) => Math.hypot(g.x - p.x, g.z - p.z) < 2.5));
      const n = list[Math.floor(this.rand() * list.length)];
      if (!n) continue;
      const top = n.p.y + n.p.sy / 2;
      this.scorch(n.p.x, n.p.y, n.p.z, 1.5, 2);
      this.ignite(n.p.x, top, n.p.z, Math.min(3.5, Math.max(1.2, Math.min(n.p.sx, n.p.sz) / 2)), 10 + this.rand() * 10);
    }
  }

  /** lawa i ogień parzą stojących w nich graczy (obrażenia co 0.5 s) */
  private stepPain(dt: number) {
    if (this.power === 1) return;
    const k = this.power === 3 ? 1.3 : 1;
    for (const h of this.humans()) {
      if (h.dead) continue;
      let lava = false, fire = false;
      for (const c of this.cracks) {
        if (!c.hot) continue;
        // współrzędne gracza w układzie szczeliny
        const dx = h.x - c.x, dz = h.z - c.z;
        const along = dx * Math.sin(c.ang) + dz * Math.cos(c.ang);
        const across = dx * Math.cos(c.ang) - dz * Math.sin(c.ang);
        if (Math.abs(along) < c.len / 2 + 0.3 && Math.abs(across) < c.w / 2 + 0.7 && h.y > c.y - 1.5 && h.y < c.y + 1.6) {
          lava = true;
          break;
        }
      }
      if (!lava) for (const f of this.fires) if (Math.hypot(h.x - f.x, h.z - f.z) < f.r * 0.85 && h.y > f.y - 1.5 && h.y < f.y + 2.5) fire = true;
      if (lava) this.pain.set(h.sid, (this.pain.get(h.sid) ?? 0) + RUIN_DAMAGE.lava.perSec * k * dt);
      else if (fire) this.pain.set(h.sid, (this.pain.get(h.sid) ?? 0) + RUIN_DAMAGE.fire.perSec * k * dt);
      if (lava || fire) this.pain.set(h.sid + "#why", lava ? 1 : 0);
    }
    if (this.t < this.nextPain) return;
    this.nextPain = this.t + 0.5;
    for (const [sid, n] of this.pain) {
      if (sid.endsWith("#why")) continue;
      const why = this.pain.get(sid + "#why") === 1 ? RUIN_DAMAGE.lava.why : RUIN_DAMAGE.fire.why;
      const p = this.sim.players.get(sid);
      if (p && n > 0) {
        this.hurt(sid, n, why);
        this.sim.broadcastMsg("fx", { kind: "fire", x: p.x, y: p.y + 1, z: p.z, n: 6 });
      }
    }
    this.pain.clear();
  }

  // ---------- odbudowa ----------

  /**
   * Świat wraca na oczach graczy: od środka walki na zewnątrz klocki wylatują z otchłani na swoje miejsca, gruz i lawa
   * znikają, niebo jaśnieje. Po `secs` sekundach i tak przychodzi pełne restore().
   */
  rebuild(secs = 4) {
    if (!this.active) return;
    this.doom = 0;
    this.setSky({ sky: 0, rift: 0, embers: 0, rumble: 0, stage: "odbudowa" });
    this.queue = [];
    this.fires = [];
    for (const c of this.cracks) c.hot = false;
    this.dirty = true;
    const [cx, , cz] = this.center;
    const ids = [...this.orig.keys()].map((id) => {
      const o = this.orig.get(id)!;
      return { id, d: Math.hypot(o.x - cx, o.z - cz) };
    });
    const maxD = Math.max(1, ...ids.map((i) => i.d));
    for (const { id, d } of ids) {
      if (this.shattered.has(id)) continue;
      this.later((d / maxD) * secs * 0.8, () => this.restorePart(id, 1.2));
    }
    const temps = [...this.temps];
    for (const id of temps) {
      const p = this.sim.partById(id);
      const d = p ? Math.hypot(p.x - cx, p.z - cz) : maxD;
      // kawałki podłóg znikają dopiero na końcu (razem z powrotem całej płyty)
      if (!id.startsWith("@ruin-c")) this.later((d / maxD) * secs * 0.8, () => this.dropTemp(id));
    }
    this.later(secs, () => this.restore());
  }

  private restorePart(id: string, tw = 0) {
    const o = this.orig.get(id);
    if (!o) return;
    this.orig.delete(id);
    this.shattered.delete(id);
    if (!this.sim.partById(id)) return;
    const back: PartChange = { x: o.x, y: o.y, z: o.z, rx: o.rx, ry: o.ry, rz: o.rz, color: o.color, transparency: o.transparency, collide: o.collide };
    this.sim.ruinSet(id, tw ? { ...back, tw } : back);
  }

  /** wszystko wraca od razu: klocki, niebo, ogień, zdrowie graczy; gruz i lawa znikają (koniec, przerwanie, limit czasu) */
  restore() {
    if (!this.active) return;
    // najpierw wracają całe podłogi (od razu u graczy), potem znikają ich kawałki - nikt nie wpada w szparę
    for (const id of [...this.shattered]) {
      const o = this.orig.get(id);
      this.orig.delete(id);
      this.shattered.delete(id);
      if (o && this.sim.partById(id)) this.sim.updateTempPart(id, { x: o.x, y: o.y, z: o.z, rx: o.rx, ry: o.ry, rz: o.rz, color: o.color, transparency: o.transparency, collide: o.collide });
    }
    for (const id of [...this.orig.keys()]) this.restorePart(id);
    for (const id of [...this.temps]) this.dropTemp(id);
    // klocki z fizyką, które walka ruszyła (spadły z podłogą, odbiły się od gruzu), stają tam, gdzie stały
    for (const [id, home] of this.dynHome) {
      const p = this.sim.partById(id);
      if (p && Math.hypot(p.x - home.x, p.y - home.y, p.z - home.z) > 0.05) this.sim.resetDynamic(id, home);
    }
    this.active = false;
    this.queue = [];
    this.fires = [];
    this.cracks = [];
    this.chunks = [];
    this.craters = [];
    this.pain.clear();
    this.doom = 0;
    Object.assign(this.state, RUIN_OFF, { fires: [] });
    if (this.sim.ruinHook) this.sim.ruinHook = null;
    this.sim.broadcastMsg("ruin", { ...RUIN_OFF, fires: [] });
    this.sim.healHumans();
  }

  /** ile rzeczy jest teraz zmienionych (testy: po restore() wszystko = 0) */
  get changed() {
    return { touched: this.orig.size, temps: this.temps.size, fires: this.fires.length, cracks: this.cracks.length, chunks: this.chunks.filter((c) => c.state !== "gone").length };
  }
}
