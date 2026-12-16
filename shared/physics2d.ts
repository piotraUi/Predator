// Fizyka platformówki 2D (podobna do GDevelopa, żeby przeniesione gry chodziły tak samo):
// przyspieszanie i hamowanie, grawitacja, skok z "przytrzymaniem", drabiny,
// platformy jednostronne (jumpthru) i zwykłe ściany. Działa na prostokątach (AABB).
import type { Physics2D, Solid2D } from "./types2d.ts";
import { overlaps, type Box } from "./world2d.ts";

export interface Solid {
  box: Box;
  type: Exclude<Solid2D, "none">;
  /** id obiektu (do sprawdzania, na czym stoi gracz) */
  obj: string;
  /** id instancji */
  id: string;
}

const CELL = 256;

/** Teren z bloków widziany przez fizykę (BlockGrid z blockGrid.ts) */
export interface TerrainLike {
  eachSolid(b: Box, fn: (x: number, y: number, c: number, r: number) => void): void;
  readonly cell: number;
}

/** Siatka przestrzenna ze statycznymi platformami + lista ruchomych (bramy, inni gracze) */
export class SolidWorld {
  private grid = new Map<string, Solid[]>();
  private big: Solid[] = [];
  dynamic: Solid[] = [];
  /** wyłączone instancje (np. otwarte bramy) */
  disabled = new Set<string>();
  /**
   * Teren z bloków: każdy blok w zapytaniu to ściana. Obiekty Solid bloków są wielokrotnego użytku -
   * wynik zapytania jest ważny tylko do następnego zapytania (tak używa go fizyka).
   */
  terrain: TerrainLike | null = null;
  private pool: Solid[] = [];

  constructor(solids: Solid[] = []) {
    for (const s of solids) this.add(s);
  }

  private terrainSolids(b: Box, out: Solid[]) {
    const t = this.terrain!;
    let n = 0;
    const s = t.cell;
    t.eachSolid(b, (x, y) => {
      let o = this.pool[n];
      if (!o) o = this.pool[n] = { box: { x: 0, y: 0, w: s, h: s }, type: "solid", obj: "", id: "" };
      o.box.x = x;
      o.box.y = y;
      o.box.w = s;
      o.box.h = s;
      n++;
      out.push(o);
    });
  }

  add(s: Solid) {
    const b = s.box;
    const x0 = Math.floor(b.x / CELL), x1 = Math.floor((b.x + b.w) / CELL);
    const y0 = Math.floor(b.y / CELL), y1 = Math.floor((b.y + b.h) / CELL);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 400) {
      this.big.push(s);
      return;
    }
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++) {
        const k = x + "," + y;
        const list = this.grid.get(k);
        if (list) list.push(s);
        else this.grid.set(k, [s]);
      }
  }

  query(b: Box, out: Solid[] = []): Solid[] {
    out.length = 0;
    const seen = new Set<Solid>();
    const x0 = Math.floor(b.x / CELL), x1 = Math.floor((b.x + b.w) / CELL);
    const y0 = Math.floor(b.y / CELL), y1 = Math.floor((b.y + b.h) / CELL);
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++) {
        const list = this.grid.get(x + "," + y);
        if (!list) continue;
        for (const s of list) if (!seen.has(s) && overlaps(b, s.box)) (seen.add(s), out.push(s));
      }
    for (const s of this.big) if (overlaps(b, s.box)) out.push(s);
    for (const s of this.dynamic) if (overlaps(b, s.box)) out.push(s);
    if (this.terrain) this.terrainSolids(b, out);
    if (this.disabled.size) {
      let k = 0;
      for (const s of out) if (!this.disabled.has(s.id)) out[k++] = s;
      out.length = k;
    }
    return out;
  }
}

export interface Input2D {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  jump: boolean;
}

export const NO_INPUT: Input2D = { left: false, right: false, up: false, down: false, jump: false };

export interface Body2D {
  /** prostokąt kolizji */
  box: Box;
  vx: number;
  vy: number;
  onFloor: boolean;
  onLadder: boolean;
  jumping: boolean;
  /** ile jeszcze trwa "przytrzymanie" skoku (s) */
  sustain: number;
  /** jak w GDevelop: osobno prędkość skoku (w górę) i spadania (w dół), vy = fallV - jumpV */
  jumpV: number;
  fallV: number;
  /** skok trzymany bez puszczania od początku skoku */
  jumpHeld: boolean;
  /** poprzedni stan klawisza skoku (skok tylko po wciśnięciu) */
  jumpWas: boolean;
  /** skok wciśnięty przed chwilą - zadziała zaraz po wylądowaniu */
  jumpBuffer: number;
  /** schodzenie w dół przez platformę jumpthru */
  dropThrough: number;
  /** obiekt, na którym stoi */
  floorObj: string | null;
  /** zablokowany ruch w poziomie w ostatnim kroku (ściana) */
  blocked: boolean;
  /** stała siła w poziomie (px/s), np. jazda na deskorolce */
  force: number;
  /** chwilowa siła (trampolina) w px/s i ile jeszcze działa (s) - jak "addForce" na sekundę w GDevelopie */
  pushX: number;
  pushY: number;
  pushT: number;
}

export function newBody(box: Box): Body2D {
  return {
    box: { ...box }, vx: 0, vy: 0, onFloor: false, onLadder: false, jumping: false, sustain: 0,
    jumpV: 0, fallV: 0, jumpHeld: false, jumpWas: false, jumpBuffer: 0, dropThrough: 0, floorObj: null, blocked: false, force: 0,
    pushX: 0, pushY: 0, pushT: 0,
  };
}

const EPS = 0.01;
const tmp: Solid[] = [];

function overlapsType(world: SolidWorld, b: Box, type: Solid["type"]) {
  for (const s of world.query(b, tmp)) if (s.type === type) return true;
  return false;
}

/** Czy prostokąt jest w ścianie (np. zamknęła się na nim brama) */
export function inSolid(world: SolidWorld, b: Box) {
  return overlapsType(world, b, "solid");
}

/**
 * Jeden krok fizyki. `p` to parametry (prędkości, grawitacja), `maxSpeed` może być nadpisane.
 * Zwraca true, gdy postać właśnie skoczyła.
 */
export function stepBody(world: SolidWorld, body: Body2D, input: Input2D, dt: number, p: Physics2D, maxSpeed = p.maxSpeed): boolean {
  let jumped = false;
  const steps = Math.max(1, Math.ceil(dt / (1 / 60)));
  const h = dt / steps;
  const pressed = input.jump && !body.jumpWas;
  body.jumpWas = input.jump;
  if (pressed) body.jumpBuffer = 0.12;
  for (let i = 0; i < steps; i++) {
    if (subStep(world, body, input, h, p, maxSpeed)) jumped = true;
  }
  return jumped;
}

function subStep(world: SolidWorld, b: Body2D, input: Input2D, dt: number, p: Physics2D, maxSpeed: number): boolean {
  let jumped = false;
  b.jumpBuffer = Math.max(0, b.jumpBuffer - dt);
  b.dropThrough = Math.max(0, b.dropThrough - dt);

  // --- drabina ---
  // stopy na samym szczycie drabiny też się liczą (tam kończy się wspinanie)
  const onLadderNow = overlapsType(world, { x: b.box.x, y: b.box.y, w: b.box.w, h: b.box.h + 0.5 }, "ladder");
  // stoi na szczycie drabiny i wciska "w dół" = schodzi po drabinie
  const topBelow = input.down && b.onFloor && overlapsType(world, { x: b.box.x + EPS, y: b.box.y + b.box.h, w: b.box.w - 2 * EPS, h: 2 }, "ladder");
  if (!onLadderNow && !topBelow) b.onLadder = false;
  else if ((input.up || input.down) && (!b.onFloor || topBelow || input.up) && !(b.jumping && b.vy < 0)) b.onLadder = true;

  // --- poziomo ---
  const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  if (dir !== 0) {
    // przy zmianie kierunku hamujemy szybciej (jak w GDevelop: przyspieszenie + hamowanie)
    const a = Math.sign(b.vx) === -dir ? p.acceleration + p.deceleration : p.acceleration;
    b.vx += dir * a * dt;
  } else if (b.vx !== 0) {
    const d = p.deceleration * dt;
    b.vx = Math.abs(b.vx) <= d ? 0 : b.vx - Math.sign(b.vx) * d;
  }
  if (Math.abs(b.vx) > maxSpeed) b.vx = Math.sign(b.vx) * maxSpeed;

  // --- pionowo ---
  const startJump = () => {
    b.jumpBuffer = 0;
    b.jumpV = p.jumpSpeed;
    b.fallV = 0;
    b.sustain = p.jumpSustain;
    b.jumpHeld = true;
    b.jumping = true;
    b.onFloor = false;
    jumped = true;
  };
  if (b.onLadder) {
    b.jumping = false;
    b.jumpV = b.fallV = 0;
    b.vy = input.up ? -p.ladderSpeed : input.down ? p.ladderSpeed : 0;
    if (b.jumpBuffer > 0) {
      b.onLadder = false;
      startJump();
    }
  } else {
    if (b.jumpBuffer > 0 && b.onFloor) startJump();
    if (b.jumping) {
      // jak w GDevelop: prędkość skoku maleje po puszczeniu klawisza albo po czasie przytrzymania...
      if (!input.jump) b.jumpHeld = false;
      b.sustain -= dt;
      if (!b.jumpHeld || b.sustain < 0) b.jumpV -= p.gravity * dt;
      if (b.jumpV <= 0) {
        b.jumpV = 0;
        b.jumping = false;
      }
    }
    // ...a grawitacja i tak cały czas ciągnie w dół (dlatego skoki są niższe niż "fizycznie")
    b.fallV = Math.min(p.maxFallSpeed, b.fallV + p.gravity * dt);
    b.vy = b.fallV - b.jumpV;
  }
  if (input.down && b.onFloor && !b.onLadder) b.dropThrough = 0.25;

  // --- trampolina ---
  const pushing = b.pushT > 0;
  if (pushing) b.pushT = Math.max(0, b.pushT - dt);
  const px = pushing ? b.pushX : 0, py = pushing ? b.pushY : 0;

  // --- ruch w poziomie z kolizją ---
  const dx = (b.vx + b.force + px) * dt;
  b.blocked = false;
  if (dx !== 0) {
    const sweep: Box = dx > 0 ? { x: b.box.x + b.box.w, y: b.box.y + EPS, w: dx, h: b.box.h - 2 * EPS } : { x: b.box.x + dx, y: b.box.y + EPS, w: -dx, h: b.box.h - 2 * EPS };
    let move = dx;
    for (const s of world.query(sweep, tmp)) {
      if (s.type !== "solid") continue;
      // już w środku tej ściany (np. brama zamknęła się na graczu) - nie blokuje
      if (overlaps({ x: b.box.x + EPS, y: b.box.y + EPS, w: b.box.w - 2 * EPS, h: b.box.h - 2 * EPS }, s.box)) continue;
      if (dx > 0) move = Math.min(move, s.box.x - (b.box.x + b.box.w));
      else move = Math.max(move, s.box.x + s.box.w - b.box.x);
    }
    if (move !== dx) {
      b.blocked = true;
      b.vx = 0;
    }
    b.box.x += move;
  }

  // --- ruch w pionie z kolizją ---
  const dy = (b.vy + py) * dt;
  const wasOnFloor = b.onFloor;
  b.onFloor = false;
  if (dy > 0) {
    const bottom = b.box.y + b.box.h;
    const sweep: Box = { x: b.box.x + EPS, y: bottom, w: b.box.w - 2 * EPS, h: dy + EPS };
    let move = dy;
    let hit: Solid | null = null;
    for (const s of world.query(sweep, tmp)) {
      // drabina nigdy nie jest podłogą - można się po niej tylko wspinać (jak w GDevelopie)
      if (s.type === "ladder") continue;
      if (s.type === "jumpthru" && (b.dropThrough > 0 || s.box.y < bottom - 1 || b.onLadder)) continue;
      if (s.type === "solid" && s.box.y < bottom - 1) continue; // już w środku
      const d = s.box.y - bottom;
      if (d < move) {
        move = Math.max(0, d);
        hit = s;
      }
    }
    b.box.y += move;
    if (hit) land(b, hit);
  } else if (dy < 0) {
    const sweep: Box = { x: b.box.x + EPS, y: b.box.y + dy, w: b.box.w - 2 * EPS, h: -dy };
    let move = dy;
    if (b.onLadder) {
      // wspinanie kończy się na szczycie drabiny (nogi zostają na drabinie) - dalej trzeba zejść w bok
      let top = Infinity;
      const feet = { x: b.box.x, y: b.box.y, w: b.box.w, h: b.box.h + 0.5 };
      for (const s of world.query(feet, tmp)) if (s.type === "ladder" && overlaps(feet, s.box)) top = Math.min(top, s.box.y);
      if (top < Infinity) move = Math.max(move, Math.min(0, top - (b.box.y + b.box.h)));
    }
    for (const s of world.query(sweep, tmp)) {
      if (s.type !== "solid") continue;
      // trampolina wyrzuca przez platformy nad głową (jak siły w GDevelopie)
      if (py < 0) continue;
      if (s.box.y + s.box.h > b.box.y + 1) continue; // już w środku
      move = Math.max(move, s.box.y + s.box.h - b.box.y);
    }
    if (move !== dy) {
      // uderzenie głową w sufit
      b.jumpV = 0;
      b.jumping = false;
      b.vy = b.fallV;
    }
    b.box.y += move;
  } else if (!b.onLadder || wasOnFloor) {
    // stoimy - sprawdzamy, czy pod nogami dalej jest podłoga
    const probe: Box = { x: b.box.x + EPS, y: b.box.y + b.box.h, w: b.box.w - 2 * EPS, h: 1 };
    for (const s of world.query(probe, tmp)) {
      if (s.type === "ladder") continue;
      if (s.type === "jumpthru" && b.dropThrough > 0) continue;
      if (Math.abs(s.box.y - (b.box.y + b.box.h)) <= 1) {
        land(b, s);
        break;
      }
    }
  }
  if (!b.onFloor) b.floorObj = null;
  return jumped;
}

function land(b: Body2D, s: Solid) {
  b.onFloor = true;
  b.jumping = false;
  b.sustain = 0;
  b.jumpV = 0;
  b.fallV = 0;
  if (b.vy > 0) b.vy = 0;
  b.floorObj = s.obj;
}

/**
 * Widok z góry: bez grawitacji i skakania, ruch w 8 kierunków (po skosie tak samo szybko),
 * ściany blokują w obu osiach. Drabiny i platformy "jumpthru" nie mają tu znaczenia.
 */
export function stepTopDown(world: SolidWorld, b: Body2D, input: Input2D, dt: number, p: Physics2D, maxSpeed = p.maxSpeed) {
  let dx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  let dy = (input.down ? 1 : 0) - (input.up ? 1 : 0);
  const l = Math.hypot(dx, dy);
  if (l > 0) (dx /= l), (dy /= l);
  // szybkie ruszanie i hamowanie (jak w RPG), bez poślizgu
  const k = Math.min(1, dt * 14);
  b.vx += (dx * maxSpeed - b.vx) * k;
  b.vy += (dy * maxSpeed - b.vy) * k;
  if (Math.abs(b.vx) < 0.5 && !dx) b.vx = 0;
  if (Math.abs(b.vy) < 0.5 && !dy) b.vy = 0;
  b.onFloor = true;
  b.onLadder = false;
  b.jumping = false;
  b.jumpV = b.fallV = 0;
  b.floorObj = null;
  b.blocked = false;
  const steps = Math.max(1, Math.ceil(dt / (1 / 60)));
  for (let i = 0; i < steps; i++) {
    const pushing = b.pushT > 0;
    if (pushing) b.pushT = Math.max(0, b.pushT - dt / steps);
    const mx = ((b.vx + b.force + (pushing ? b.pushX : 0)) * dt) / steps;
    const my = ((b.vy + (pushing ? b.pushY : 0)) * dt) / steps;
    if (mx) {
      const moved = sweepAxis(world, b.box, mx, "x");
      if (moved !== mx) (b.blocked = true), (b.vx = 0);
      b.box.x += moved;
    }
    if (my) {
      const moved = sweepAxis(world, b.box, my, "y");
      if (moved !== my) b.vy = 0;
      b.box.y += moved;
    }
  }
}

/** Plecak odrzutowy: paliwo (s) i siła ciągu. Zmieniany przez stepJetpack. */
export interface Jetpack2D {
  fuel: number;
  maxFuel: number;
  /** przyspieszenie w górę przy locie (px/s², większe od grawitacji) */
  thrust: number;
  /** najszybsze wznoszenie (px/s) */
  maxRise: number;
  /** ile paliwa wraca na sekundę na ziemi */
  refill: number;
  /** czy w tej klatce leciał (do efektów i animacji) */
  flying: boolean;
}

export function newJetpack(maxFuel = 3, thrust = 1300, maxRise = 220): Jetpack2D {
  return { fuel: maxFuel, maxFuel, thrust, maxRise, refill: maxFuel * 0.9, flying: false };
}

/**
 * Ruch z plecakiem odrzutowym (kopalnie, kosmos): grawitacja, a skok albo "w górę" trzymane = lot,
 * dopóki jest paliwo. Na ziemi paliwo wraca. Przy chodzeniu postać sama wchodzi na stopień wysoki
 * na `stepUp` px (jeden blok terenu), żeby nie zacinać się w tunelach.
 */
export function stepJetpack(world: SolidWorld, b: Body2D, input: Input2D, dt: number, p: Physics2D, jet: Jetpack2D, maxSpeed = p.maxSpeed, stepUp = 8) {
  const steps = Math.max(1, Math.ceil(dt / (1 / 60)));
  const h = dt / steps;
  jet.flying = false;
  b.onLadder = false;
  b.jumping = false;
  b.jumpV = 0;
  for (let i = 0; i < steps; i++) {
    const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    // w powietrzu skręca się trochę wolniej niż na ziemi
    const acc = (b.onFloor ? p.acceleration : p.acceleration * 0.75) * h;
    if (dir) {
      // przy zmianie kierunku hamuje dwa razy mocniej
      const a = Math.sign(b.vx) === -dir ? acc * 2 : acc;
      b.vx += Math.max(-a, Math.min(a, dir * maxSpeed - b.vx));
    } else {
      const d = (b.onFloor ? p.deceleration : p.deceleration * 0.35) * h;
      b.vx = Math.abs(b.vx) <= d ? 0 : b.vx - Math.sign(b.vx) * d;
    }
    if (Math.abs(b.vx) > maxSpeed) b.vx = Math.sign(b.vx) * maxSpeed;
    const wantsUp = input.jump || input.up;
    if (wantsUp && jet.fuel > 0) {
      jet.flying = true;
      jet.fuel = Math.max(0, jet.fuel - h);
      b.vy -= jet.thrust * h;
      if (b.vy < -jet.maxRise) b.vy = -jet.maxRise;
    }
    b.vy += p.gravity * (input.down ? 1.8 : 1) * h;
    if (b.vy > p.maxFallSpeed) b.vy = p.maxFallSpeed;
    if (b.onFloor && !jet.flying) jet.fuel = Math.min(jet.maxFuel, jet.fuel + jet.refill * h);

    const pushing = b.pushT > 0;
    if (pushing) b.pushT = Math.max(0, b.pushT - h);
    const mx = (b.vx + b.force + (pushing ? b.pushX : 0)) * h;
    const my = (b.vy + (pushing ? b.pushY : 0)) * h;
    b.blocked = false;
    if (mx) {
      let moved = sweepAxis(world, b.box, mx, "x");
      if (moved !== mx && b.onFloor && stepUp > 0) {
        // stopień: podnosimy postać, jeśli nad nim jest miejsce
        const up = sweepAxis(world, b.box, -stepUp, "y");
        if (up === -stepUp) {
          const raised = { ...b.box, y: b.box.y - stepUp };
          const again = sweepAxis(world, raised, mx, "x");
          if (Math.abs(again) > Math.abs(moved)) {
            b.box.y -= stepUp;
            moved = again;
          }
        }
      }
      if (moved !== mx) (b.blocked = true), (b.vx = 0);
      b.box.x += moved;
    }
    const wasFloor = b.onFloor;
    b.onFloor = false;
    if (my) {
      const moved = sweepAxis(world, b.box, my, "y");
      if (moved !== my) {
        if (my > 0) b.onFloor = true;
        b.vy = 0;
      }
      b.box.y += moved;
    }
    if (!b.onFloor && b.vy >= 0) {
      // stoimy - czy pod nogami dalej jest podłoga
      const probe: Box = { x: b.box.x + EPS, y: b.box.y + b.box.h, w: b.box.w - 2 * EPS, h: wasFloor ? 1 : 0.05 };
      for (const s of world.query(probe, tmp))
        if (s.type === "solid" && Math.abs(s.box.y - (b.box.y + b.box.h)) <= 1) {
          b.onFloor = true;
          break;
        }
    }
  }
  b.fallV = Math.max(0, b.vy);
}

/** ile da się przesunąć prostokąt w jednej osi, zanim trafi w ścianę */
function sweepAxis(world: SolidWorld, box: Box, d: number, axis: "x" | "y"): number {
  const sweep: Box =
    axis === "x"
      ? d > 0 ? { x: box.x + box.w, y: box.y + EPS, w: d, h: box.h - 2 * EPS } : { x: box.x + d, y: box.y + EPS, w: -d, h: box.h - 2 * EPS }
      : d > 0 ? { x: box.x + EPS, y: box.y + box.h, w: box.w - 2 * EPS, h: d } : { x: box.x + EPS, y: box.y + d, w: box.w - 2 * EPS, h: -d };
  let move = d;
  const inner = { x: box.x + EPS, y: box.y + EPS, w: box.w - 2 * EPS, h: box.h - 2 * EPS };
  for (const s of world.query(sweep, tmp)) {
    if (s.type !== "solid" || overlaps(inner, s.box)) continue;
    if (axis === "x") move = d > 0 ? Math.min(move, s.box.x - (box.x + box.w)) : Math.max(move, s.box.x + s.box.w - box.x);
    else move = d > 0 ? Math.min(move, s.box.y - (box.y + box.h)) : Math.max(move, s.box.y + s.box.h - box.y);
  }
  return d > 0 ? Math.max(0, move) : Math.min(0, move);
}

/** Punkt w ścianie (np. "czujnik" potwora przed nim) */
export function pointInSolid(world: SolidWorld, x: number, y: number) {
  for (const s of world.query({ x, y, w: 0.01, h: 0.01 }, tmp)) if (s.type === "solid") return true;
  return false;
}
