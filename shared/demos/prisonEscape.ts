// 🔓 Ucieczka z Więzienia - pięć etapów z zagadkami, od celi aż do wolności.
// Każdy gracz ucieka na własną rękę (własne kody i przedmioty), ale wszyscy są w tym samym więzieniu.
// Etapy: 1. Cela (kod szafki z kresek i planu dnia, łyżką odkręcasz kratkę)
//        2. Szyb wentylacyjny (ciemny labirynt, wiatraki, śrubokręt)
//        3. Pralnia (strażnicy z latarkami, kosze na pranie, karta dostępu)
//        4. Rozdzielnia (włącznik światła, zagadka z kablami)
//        5. Dziedziniec (reflektory, kod bramy z 4 cyfr zebranych po drodze)
// Postęp zapisuje się po każdym etapie, czas trafia do rankingu najszybszych ucieczek.
import { DEFAULT_AVATAR } from "../catalog.ts";
import type { GuiDef } from "../gui.ts";
import type { BadgeDef, CharacterDef, Part, WorldData, WorldSound } from "../types.ts";
import { emptyWorld, welcomeBadge } from "../world.ts";
import { synth } from "./candyTycoon.ts";
import { centerWindow, Tree, ud, v2 } from "./guiKit.ts";

// ---------------------------------------------------------------- etapy i ich miejsca

/** początek każdej strefy (strefy leżą daleko od siebie, przejście = teleport) */
export const OX = { cela: 0, szyb: 250, pralnia: 500, rozdzielnia: 750, dziedziniec: 1000 };

export const STAGES = [
  { nazwa: "CELA", opis: "Znajdź kod do szafki i odkręć kratkę wentylacyjną.", x: OX.cela, z: 2, jasnosc: 0.9 },
  { nazwa: "SZYB WENTYLACYJNY", opis: "Uważaj na wiatraki. Bez śrubokręta nie wyjdziesz.", x: 0, z: 0, jasnosc: 0.32 },
  { nazwa: "PRALNIA", opis: "Zdobądź kartę dostępu. Nie daj się zobaczyć strażnikom!", x: OX.pralnia, z: 20, jasnosc: 0.75 },
  { nazwa: "ROZDZIELNIA", opis: "Włącz światło i podłącz kable, żeby wyłączyć alarm.", x: OX.rozdzielnia, z: 9, jasnosc: 0.1 },
  { nazwa: "DZIEDZINIEC", opis: "Omijaj reflektory i wpisz kod bramy.", x: OX.dziedziniec, z: 40, jasnosc: 0.55 },
];

// ---------- szyb wentylacyjny: labirynt 9 x 9 pól po 8 kratek
export const MAZE = [
  "#########",
  "#S..#...#",
  "###.#.#.#",
  "#...F.#K#",
  "#.#####.#",
  "#...#.F.#",
  "###F#.###",
  "#E....F.#",
  "#########",
];
export const CELL = 8;
export const mazeXZ = (r: number, c: number) => ({ x: OX.szyb + (c - 4) * CELL, z: (r - 4) * CELL });
const mazeFind = (ch: string) => {
  const out: { r: number; c: number }[] = [];
  MAZE.forEach((row, r) => [...row].forEach((x, c) => x === ch && out.push({ r, c })));
  return out;
};
/** wiatraki: włączone, gdy (czas + przesunięcie) mod 5 >= 2.6; zielona lampka 0-2, żółta 2-2.6 */
export const FAN_PERIOD = 5;
export const FAN_ON = 2.6;
export const FAN_WARN = 2.0;
export const FANS = mazeFind("F").map((f, i) => ({ ...f, ...mazeXZ(f.r, f.c), off: [0, 1.3, 2.6, 3.7][i % 4] }));
STAGES[1].x = mazeXZ(1, 1).x;
STAGES[1].z = mazeXZ(1, 1).z;

// ---------- pralnia: strażnicy chodzą tam i z powrotem; widzą prostokąt przed sobą (jak światło latarki)
export const GUARD_SIGHT = { length: 11, half: 3, near: 2.5 };
export const GUARDS = [
  { nazwa: "Strażnik_1", latarka: "Latarka_1", ax: OX.pralnia - 18, az: 0, bx: OX.pralnia + 18, bz: 0, v: 7 },
  { nazwa: "Strażnik_2", latarka: "Latarka_2", ax: OX.pralnia + 18, az: -16, bx: OX.pralnia - 18, bz: -16, v: 6 },
];
/** rzędy pralek zasłaniają widok (x0, z0, x1, z1) */
export const OBSTACLES = [
  [OX.pralnia - 22, -9.5, OX.pralnia + 22, -6.5],
  [OX.pralnia - 22, 6.5, OX.pralnia + 22, 9.5],
];
/** pozycja strażnika w chwili t (tam i z powrotem ze stałą prędkością) */
export function guardAt(g: (typeof GUARDS)[number], t: number) {
  const dx = g.bx - g.ax, dz = g.bz - g.az;
  const len = Math.hypot(dx, dz);
  const s = (t * g.v) % (2 * len);
  const ux = dx / len, uz = dz / len;
  return s < len ? { x: g.ax + ux * s, z: g.az + uz * s, fx: ux, fz: uz } : { x: g.bx - ux * (s - len), z: g.bz - uz * (s - len), fx: -ux, fz: -uz };
}

// ---------- dziedziniec: reflektory jeżdżą w lewo i w prawo po pasach
export const SPOT_R = 6;
export const SEARCHLIGHTS = [
  { nazwa: "Światło_1", z: 24, a: 29, okres: 9, faza: 0 },
  { nazwa: "Światło_2", z: 4, a: 29, okres: 7.5, faza: 2 },
  { nazwa: "Światło_3", z: -16, a: 29, okres: 10, faza: 4 },
  { nazwa: "Światło_4", z: -34, a: 29, okres: 8, faza: 1 },
];
export const GATE_Z = -50;
export const FREEDOM_Z = -55;

// ---------- zagadka z kablami: cztery kable, cztery zaciski, zasady dają dokładnie jedno rozwiązanie
export const WIRE_COLORS: [string, string, string][] = [
  ["Czerwony", "🔴", "#ff3b3b"],
  ["Niebieski", "🔵", "#3b8bff"],
  ["Zielony", "🟢", "#2ecc71"],
  ["Żółty", "🟡", "#ffd23f"],
];
export type WireClue =
  | { t: "not"; a: number; n: number }
  | { t: "higher"; a: number; b: number }
  | { t: "next"; a: number; b: number }
  | { t: "even"; a: number }
  | { t: "odd"; a: number };

export function clueHolds(c: WireClue, perm: number[]) {
  switch (c.t) {
    case "not": return perm[c.a] !== c.n;
    case "higher": return perm[c.a] > perm[c.b];
    case "next": return Math.abs(perm[c.a] - perm[c.b]) === 1;
    case "even": return perm[c.a] % 2 === 0;
    case "odd": return perm[c.a] % 2 === 1;
  }
}
const wName = (i: number) => `${WIRE_COLORS[i][1]} ${WIRE_COLORS[i][0]}`;
export function clueText(c: WireClue) {
  switch (c.t) {
    case "not": return `${wName(c.a)} NIE idzie do zacisku ${c.n}.`;
    case "higher": return `${wName(c.a)} ma wyższy numer niż ${wName(c.b)}.`;
    case "next": return `${wName(c.a)} i ${wName(c.b)} są tuż obok siebie.`;
    case "even": return `${wName(c.a)} idzie do zacisku z parzystym numerem.`;
    case "odd": return `${wName(c.a)} idzie do zacisku z nieparzystym numerem.`;
  }
}
export const ALL_PERMS: number[][] = (() => {
  const out: number[][] = [];
  const go = (cur: number[]) => {
    if (cur.length === 4) return void out.push(cur);
    for (let n = 1; n <= 4; n++) if (!cur.includes(n)) go([...cur, n]);
  };
  go([]);
  return out;
})();
export const wireSolutions = (clues: WireClue[]) => ALL_PERMS.filter((p) => clues.every((c) => clueHolds(c, p)));

function makeWirePuzzles(count: number, seed: number) {
  let s = seed >>> 0;
  const rnd = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const shuffle = <T>(a: T[]) => {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const out: { perm: number[]; clues: WireClue[] }[] = [];
  while (out.length < count) {
    const perm = ALL_PERMS[Math.floor(rnd() * 24)];
    const pool: WireClue[] = [];
    for (let a = 0; a < 4; a++) {
      for (let n = 1; n <= 4; n++) if (perm[a] !== n) pool.push({ t: "not", a, n });
      pool.push(perm[a] % 2 === 0 ? { t: "even", a } : { t: "odd", a });
      for (let b = 0; b < 4; b++) {
        if (a === b) continue;
        if (perm[a] > perm[b]) pool.push({ t: "higher", a, b });
        if (a < b && Math.abs(perm[a] - perm[b]) === 1) pool.push({ t: "next", a, b });
      }
    }
    shuffle(pool);
    const clues: WireClue[] = [];
    for (const c of pool) {
      clues.push(c);
      if (wireSolutions(clues).length === 1) break;
    }
    // usuń zasady, bez których i tak jest jedno rozwiązanie
    for (let i = clues.length - 1; i >= 0; i--) {
      const less = clues.filter((_, k) => k !== i);
      if (wireSolutions(less).length === 1) clues.splice(i, 1);
    }
    if (clues.length >= 3 && clues.length <= 6 && !out.some((o) => o.perm.join() === perm.join())) out.push({ perm, clues });
  }
  return out;
}
export const WIRE_PUZZLES = makeWirePuzzles(10, 4170);

// ---------------------------------------------------------------- mapa

const NPC_Y = 2.6;

function buildParts(): Part[] {
  const parts: Part[] = [];
  let id = 0;
  const P = (o: Partial<Part>): Part => {
    const p: Part = { id: "pe" + id++, name: "Klocek", shape: "box", kind: "normal", x: 0, y: 0, z: 0, sx: 1, sy: 1, sz: 1, ry: 0, color: "#8d9196", transparency: 0, collide: true, material: "plastic", ...o };
    parts.push(p);
    return p;
  };
  const CONCRETE = "#8a8d92", DARK = "#3a3d42", ORANGE = "#ff7a1a";
  /** pudełko od (x0, z0) do (x1, z1), od y0 do y1 */
  const box = (name: string, x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, color: string, o: Partial<Part> = {}) =>
    P({ name, x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, sx: x1 - x0, sy: y1 - y0, sz: z1 - z0, color, ...o });
  /** zamknięty pokój: podłoga, 4 ściany, sufit */
  const room = (x0: number, z0: number, x1: number, z1: number, h: number, wall: string, floor: string, o: { floorTex?: Part["texture"]; wallTex?: Part["texture"] } = {}) => {
    box("Podłoga", x0, z0, x1, z1, -1, 0, floor, { texture: o.floorTex ?? "concrete" });
    box("Ściana", x0 - 1, z0 - 1, x1 + 1, z0, 0, h, wall, { texture: o.wallTex ?? "concrete" });
    box("Ściana", x0 - 1, z1, x1 + 1, z1 + 1, 0, h, wall, { texture: o.wallTex ?? "concrete" });
    box("Ściana", x0 - 1, z0, x0, z1, 0, h, wall, { texture: o.wallTex ?? "concrete" });
    box("Ściana", x1, z0, x1 + 1, z1, 0, h, wall, { texture: o.wallTex ?? "concrete" });
    box("Sufit", x0 - 1, z0 - 1, x1 + 1, z1 + 1, h, h + 0.6, "#4a4d52");
  };
  const lamp = (x: number, y: number, z: number, color = "#fff1c9", range = 22, brightness = 0.9) =>
    P({ name: "Lampa", x, y, z, sx: 3, sy: 0.25, sz: 1, color, material: "neon", collide: false, light: { color, range, brightness } });
  const stripe = (name: string, x: number, y: number, z: number, sx: number, sz: number, ry = 0) =>
    P({ name, x, y, z, sx, sy: 0.05, sz, ry, color: "#ffcc00", texture: "hazard", collide: false });

  // ============ ETAP 1: CELA ============
  const c = OX.cela;
  box("Podłoga", c - 32, -12, c + 32, 24, -1, 0, "#5d6166", { texture: "concrete" });
  box("Ściana", c - 33, -12, c + 33, -11, 0, 12, CONCRETE, { texture: "concrete" });
  box("Ściana", c - 33, 23, c + 33, 24, 0, 12, CONCRETE, { texture: "concrete" });
  box("Ściana", c - 33, -11, c - 32, 23, 0, 12, CONCRETE, { texture: "concrete" });
  box("Ściana", c + 32, -11, c + 33, 23, 0, 12, CONCRETE, { texture: "concrete" });
  box("Sufit", c - 33, -12, c + 33, 24, 12, 12.6, "#4a4d52");
  // ściany celi (i sąsiednich cel)
  for (const x of [-10, 10, -30, 30]) box("Ściana celi", c + x - 0.5, -11, c + x + 0.5, 10, 0, 12, CONCRETE, { texture: "brick" });
  box("Ściana celi", c - 32, -11, c + 32, -10, 0, 12, "#9a9da2", { texture: "brick" });
  // kraty
  for (const cx of [-20, 0, 20]) {
    for (let x = cx - 9.4; x <= cx + 9.4; x += 1.2) P({ name: "Krata", shape: "cylinder", x: c + x, y: 6, z: 10, sx: 0.35, sy: 12, sz: 0.35, color: DARK, material: "metal" });
    box("Belka kraty", c + cx - 10, 9.8, c + cx + 10, 10.2, 7.6, 8.0, DARK, { material: "metal" });
  }
  P({ name: "Zamek kraty", x: c + 3.5, y: 4, z: 10.4, sx: 1, sy: 1.4, sz: 0.4, color: "#b0892f", material: "metal" });
  // wyposażenie celi
  box("Prycza", c - 9.5, -9.5, c - 5.5, -1.5, 0, 1.8, "#6b4a2b");
  P({ name: "Materac", x: c - 7.5, y: 2.05, z: -5.5, sx: 3.6, sy: 0.5, sz: 7.6, color: "#c9c1a8", click: { text: "Podnieś materac", distance: 7 } });
  P({ name: "Poduszka", x: c - 7.5, y: 2.5, z: -8.4, sx: 2.6, sy: 0.4, sz: 1.2, color: "#e8e2d0", collide: false });
  P({ name: "Plan dnia", x: c + 1, y: 6, z: -9.45, sx: 4, sy: 5, sz: 0.1, color: "#efe6cf", click: { text: "Przeczytaj plan dnia", distance: 8 }, label: "📋 PLAN DNIA" });
  P({ name: "Kreski na ścianie", x: c + 9.45, y: 5, z: -1, sx: 0.1, sy: 3.6, sz: 6, color: "#6f7277", click: { text: "Obejrzyj kreski", distance: 8 } });
  for (let k = 0; k < 9; k++) P({ name: "Kreska", x: c + 9.4, y: 4.2 + (k % 3) * 0.9, z: -3 + Math.floor(k / 3) * 1.6 + (k % 3) * 0.3, sx: 0.05, sy: 0.7, sz: 0.1, color: "#f2efe6", collide: false });
  P({ name: "Szafka", x: c + 7, y: 3, z: -8.2, sx: 4, sy: 6, sz: 3, color: "#6c7a89", material: "metal", click: { text: "Szafka na kod", distance: 7 } });
  P({ name: "Kłódka", x: c + 7, y: 3.4, z: -6.6, sx: 0.8, sy: 1, sz: 0.3, color: "#d4af37", material: "metal", collide: false });
  P({ name: "Kratka wentylacyjna", x: c - 9.45, y: 1.6, z: 5, sx: 0.2, sy: 2.6, sz: 3.4, color: "#9ea3a8", material: "metal", click: { text: "Odkręć kratkę", distance: 7 } });
  for (let k = 0; k < 4; k++) P({ name: "Szczebelek", x: c - 9.3, y: 0.7 + k * 0.6, z: 5, sx: 0.1, sy: 0.15, sz: 3.2, color: "#2b2d31", collide: false });
  box("Toaleta", c + 6, 4, c + 8.5, 6.5, 0, 1.6, "#e9edf0");
  box("Umywalka", c + 8, 0, c + 9.5, 2.5, 2.4, 3.2, "#e9edf0");
  P({ name: "Okienko", x: c - 2, y: 10, z: -9.45, sx: 3, sy: 1.6, sz: 0.1, color: "#8fc7ff", material: "neon", collide: false, light: { color: "#a8c8ff", range: 16, brightness: 0.5 } });
  for (let k = 0; k < 4; k++) P({ name: "Kraty okienka", x: c - 3.2 + k * 0.8, y: 10, z: -9.4, sx: 0.12, sy: 1.6, sz: 0.12, color: DARK, collide: false });
  lamp(c, 11.6, -1, "#ffe9b0", 22, 0.8);
  P({ name: "Spawn", kind: "spawn", x: c, y: 0.15, z: 2, sx: 6, sy: 0.3, sz: 4, color: "#5d6166", transparency: 1, collide: false });
  // korytarz i strażnik (tylko patrzy)
  for (let x = -24; x <= 24; x += 12) lamp(c + x, 11.6, 17);
  P({ name: "Napis blok", x: c, y: 9.5, z: 23.4, sx: 14, sy: 2, sz: 0.2, color: "#2b2d31", label: "BLOK C · CELE 1-3" });
  stripe("Pas", c, 0.03, 11.2, 60, 0.8);
  P({ name: "Strażnik Zenek", kind: "npc", characterId: "pe-straznik", x: c - 22, y: NPC_Y, z: 16, sx: 2, sy: 5.2, sz: 1, ry: -90, color: "#7fb8ff", collide: false, label: "Strażnik Zenek" });

  // ============ ETAP 2: SZYB WENTYLACYJNY ============
  const H2 = 7;
  const m0 = mazeXZ(0, 0), m8 = mazeXZ(8, 8);
  box("Podłoga szybu", m0.x - 4, m0.z - 4, m8.x + 4, m8.z + 4, -1, 0, "#6b6f75", { texture: "metal", material: "metal" });
  box("Sufit szybu", m0.x - 4, m0.z - 4, m8.x + 4, m8.z + 4, H2, H2 + 0.6, "#4a4d52", { material: "metal" });
  MAZE.forEach((row, r) =>
    [...row].forEach((ch, col) => {
      const { x, z } = mazeXZ(r, col);
      if (ch === "#") P({ name: "Ściana szybu", x, y: H2 / 2, z, sx: CELL, sy: H2, sz: CELL, color: "#7d8288", texture: "metal", material: "metal" });
      else P({ name: "Pasek", x, y: 0.03, z, sx: 1.2, sy: 0.04, sz: 1.2, color: "#3dffb0", material: "neon", collide: false });
    }),
  );
  FANS.forEach((f, i) => {
    const k = i + 1;
    P({ name: "Wiatrak_" + k, shape: "cylinder", x: f.x, y: H2 - 0.4, z: f.z, sx: 6.4, sy: 0.3, sz: 6.4, color: "#3a3d42", material: "metal", spin: true, collide: false });
    for (const ry of [0, 60, 120]) P({ name: "Łopatka_" + k, x: f.x, y: H2 - 0.7, z: f.z, sx: 6, sy: 0.1, sz: 0.8, ry, color: "#c9ced4", material: "metal", collide: false, spin: true });
    P({ name: "Wiatr_" + k, x: f.x, y: H2 / 2, z: f.z, sx: CELL - 0.4, sy: H2 - 1, sz: CELL - 0.4, color: "#bfe8ff", material: "glass", transparency: 1, collide: false });
    P({ name: "Lampka_" + k, shape: "sphere", x: f.x, y: H2 - 1.6, z: f.z, sx: 0.9, sy: 0.9, sz: 0.9, color: "#22ff66", material: "neon", collide: false, light: { color: "#ffffff", range: 10, brightness: 0.6 } });
  });
  const k2 = mazeXZ(3, 7);
  P({ name: "Śrubokręt", x: k2.x, y: 0.25, z: k2.z, sx: 0.4, sy: 0.3, sz: 2, color: "#ff3b3b", click: { text: "Podnieś śrubokręt", distance: 6 }, emitter: "sparks", label: "🪛" });
  const e2 = mazeXZ(7, 1);
  P({ name: "Kratka wyjściowa", x: e2.x - CELL / 2 + 0.15, y: 2.6, z: e2.z, sx: 0.3, sy: 4, sz: 5, color: "#b5bbc2", material: "metal", click: { text: "Odkręć kratkę", distance: 7 }, light: { color: "#ffd9a0", range: 12, brightness: 0.8 } });
  const s2 = mazeXZ(1, 1);
  P({ name: "Napis szyb", x: s2.x - CELL / 2 + 0.1, y: 3.5, z: s2.z, sx: 0.1, sy: 1.6, sz: 5, color: "#2b2d31", label: "⬅ wejście z celi", collide: false });

  // ============ ETAP 3: PRALNIA ============
  const l = OX.pralnia;
  room(l - 30, -24, l + 30, 24, 12, "#a7b0b8", "#c9d1d6", { floorTex: "tiles", wallTex: "tiles" });
  for (const z of [-8, 8]) {
    for (let x = -20; x <= 20; x += 4) {
      P({ name: "Pralka", x: l + x, y: 2.5, z, sx: 3.8, sy: 5, sz: 3, color: "#eef2f5" });
      P({ name: "Okienko pralki", shape: "cylinder", x: l + x, y: 2.4, z: z + (z < 0 ? 1.52 : -1.52), sx: 2.2, sy: 0.1, sz: 2.2, rx: 90, color: "#4b6b8a", material: "glass", collide: false });
    }
    box("Blat", l - 22, z - 1.6, l + 22, z + 1.6, 5, 5.4, "#7d868e");
  }
  // kosze na pranie - można w nich usiąść i się schować
  const baskets = [[-10, -21], [4, -21], [14, -21], [-8, 4.5], [10, -4.5], [-26, 2]];
  baskets.forEach(([x, z], i) => {
    P({ name: "Kosz_" + (i + 1), kind: "seat", x: l + x, y: 1.6, z, sx: 3, sy: 0.4, sz: 3, color: "#3b8bff", label: "🧺 schowaj się" });
    P({ name: "Brzeg kosza", x: l + x, y: 1, z, sx: 3.2, sy: 2, sz: 3.2, color: "#3b8bff", transparency: 0.15, collide: false });
    P({ name: "Pranie", shape: "sphere", x: l + x, y: 2.2, z, sx: 2.8, sy: 1, sz: 2.8, color: ["#ffffff", "#ff9f43", "#a29bfe"][i % 3], collide: false });
  });
  box("Biurko strażnika", l - 28, -23.5, l - 24, -19.5, 0, 3, "#6b4a2b");
  P({ name: "Karta dostępu", x: l - 26, y: 3.15, z: -21.5, sx: 1.2, sy: 0.15, sz: 0.8, color: "#22d3ee", material: "neon", click: { text: "Weź kartę", distance: 8 }, label: "💳" });
  P({ name: "Kubek", shape: "cylinder", x: l - 27.2, y: 3.5, z: -22.5, sx: 0.6, sy: 0.9, sz: 0.6, color: "#ffffff", collide: false });
  box("Drzwi z czytnikiem", l + 23.5, -24.4, l + 28.5, -24, 0, 8, "#5f6b75", { material: "metal" });
  P({ name: "Czytnik", x: l + 22.5, y: 4, z: -23.7, sx: 1, sy: 1.6, sz: 0.3, color: "#ff2d2d", material: "neon", click: { text: "Przyłóż kartę", distance: 7 } });
  stripe("Pas", l + 26, 0.03, -22.5, 6, 2);
  box("Drzwi wejściowe", l - 3, 23.6, l + 3, 24, 0, 8, "#5f6b75", { material: "metal" });
  for (const x of [-20, 0, 20]) for (const z of [-16, 0, 16]) lamp(l + x, 11.6, z, "#e9f4ff", 18, 0.6);
  P({ name: "Napis pralnia", x: l, y: 9, z: 23.4, sx: 12, sy: 2, sz: 0.2, color: "#2b2d31", label: "🧺 PRALNIA · WSTĘP TYLKO DLA PERSONELU" });
  GUARDS.forEach((g, i) => {
    P({ name: g.nazwa, kind: "npc", characterId: "pe-straznik", x: g.ax, y: NPC_Y, z: g.az, sx: 2, sy: 5.2, sz: 1, color: "#7fb8ff", collide: false, label: "👮 Strażnik" });
    P({ name: g.latarka, x: g.ax + 5.5, y: 0.08, z: g.az, sx: GUARD_SIGHT.half * 2, sy: 0.06, sz: GUARD_SIGHT.length - 0.5, color: "#fff3a0", material: "neon", transparency: 0.55, collide: false });
    void i;
  });

  // ============ ETAP 4: ROZDZIELNIA ============
  const r4 = OX.rozdzielnia;
  room(r4 - 15, -12, r4 + 15, 12, 10, "#5c636b", "#3f444a", { wallTex: "metal", floorTex: "metal" });
  P({ name: "Włącznik światła", x: r4 - 14.45, y: 4, z: 8, sx: 0.2, sy: 1.4, sz: 1, color: "#3dff6e", material: "neon", click: { text: "Włącz światło", distance: 7 }, light: { color: "#3dff6e", range: 8, brightness: 0.8 } });
  P({ name: "Skrzynka z kablami", x: r4, y: 4.5, z: -11.4, sx: 7, sy: 6, sz: 1, color: "#6c7a89", material: "metal", click: { text: "Podłącz kable", distance: 8 } });
  for (const [i, col] of WIRE_COLORS.entries()) P({ name: "Kabel", x: r4 - 2.4 + i * 1.6, y: 7.9, z: -11.6, sx: 0.4, sy: 2, sz: 0.4, color: col[2], collide: false });
  P({ name: "Wyświetlacz", x: r4 + 7, y: 6.5, z: -11.45, sx: 4, sy: 2, sz: 0.2, color: "#0a1a0f", material: "neon", collide: false, label: "⚠ ALARM AKTYWNY" });
  P({ name: "Dźwignia alarmu", x: r4 + 11.5, y: 4, z: -11.3, sx: 1, sy: 3, sz: 0.8, color: "#ff2d2d", material: "metal", click: { text: "Wyłącz alarm", distance: 7 } });
  box("Transformator", r4 - 14, -11, r4 - 9, -6, 0, 6, "#7d868e", { material: "metal" });
  box("Transformator", r4 + 9, 6, r4 + 14, 11, 0, 6, "#7d868e", { material: "metal" });
  P({ name: "Iskry", x: r4 - 11.5, y: 6.4, z: -8.5, sx: 0.5, sy: 0.5, sz: 0.5, color: "#ffcc00", material: "neon", collide: false, emitter: "sparks" });
  for (let k = 0; k < 4; k++) P({ name: "Rura", shape: "cylinder", x: r4 - 6 + k * 4, y: 9.2, z: 0, sx: 0.6, sy: 24, sz: 0.6, rx: 90, color: "#8a6d4b", material: "metal", collide: false });
  stripe("Pas", r4, 0.03, -9.5, 18, 1.2);
  P({ name: "Napis rozdzielnia", x: r4 + 14.45, y: 6, z: 0, sx: 0.2, sy: 2, sz: 10, color: "#ffcc00", label: "⚡ WYSOKIE NAPIĘCIE ⚡" });
  lamp(r4, 9.6, 0, "#fff1c9", 24, 0.9);

  // ============ ETAP 5: DZIEDZINIEC ============
  const d = OX.dziedziniec;
  box("Plac", d - 36, GATE_Z, d + 36, 46, -1, 0, "#3c3f44", { texture: "concrete" });
  box("Mur", d - 37, 46, d + 37, 47, 0, 16, CONCRETE, { texture: "brick" });
  box("Mur", d - 37, GATE_Z, d - 36, 46, 0, 16, CONCRETE, { texture: "brick" });
  box("Mur", d + 36, GATE_Z, d + 37, 46, 0, 16, CONCRETE, { texture: "brick" });
  box("Mur", d - 37, GATE_Z - 1, d - 5, GATE_Z, 0, 16, CONCRETE, { texture: "brick" });
  box("Mur", d + 5, GATE_Z - 1, d + 37, GATE_Z, 0, 16, CONCRETE, { texture: "brick" });
  box("Nadproże bramy", d - 5, GATE_Z - 1, d + 5, GATE_Z, 12, 16, CONCRETE, { texture: "brick" });
  for (const [x0, z0, x1, z1] of [[-37, 46, 37, 47], [-37, GATE_Z, -36, 46], [36, GATE_Z, 37, 46], [-37, GATE_Z - 1, 37, GATE_Z]])
    P({ name: "Drut kolczasty", shape: "cylinder", x: d + (x0 + x1) / 2, y: 16.6, z: (z0 + z1) / 2, sx: 1.2, sy: Math.max(x1 - x0, z1 - z0), sz: 1.2, rx: x1 - x0 > 2 ? 0 : 90, rz: x1 - x0 > 2 ? 90 : 0, color: "#9aa0a6", material: "metal", collide: false });
  for (let x = -4.5; x <= 4.6; x += 1) P({ name: "Brama", x: d + x, y: 6, z: GATE_Z - 0.5, sx: 0.4, sy: 12, sz: 0.4, color: "#2b2d31", material: "metal" });
  for (const y of [2, 6, 10]) P({ name: "Brama", x: d, y, z: GATE_Z - 0.5, sx: 10, sy: 0.4, sz: 0.5, color: "#2b2d31", material: "metal" });
  P({ name: "Panel bramy", x: d + 6.5, y: 3.5, z: GATE_Z + 0.35, sx: 1.6, sy: 2.2, sz: 0.3, color: ORANGE, material: "neon", click: { text: "Wpisz kod bramy", distance: 7 }, label: "🔢" });
  // pasy reflektorów i wieże
  for (const s of SEARCHLIGHTS) {
    P({ name: s.nazwa, shape: "cylinder", x: d, y: 0.08, z: s.z, sx: SPOT_R * 2, sy: 0.06, sz: SPOT_R * 2, color: "#fffbe0", material: "neon", transparency: 0.4, collide: false });
    for (const x of [-34.5, 34.5]) stripe("Pas", d + x, 0.03, s.z, 1.5, SPOT_R * 2);
  }
  for (const [x, z] of [[-33, 43], [33, 43], [-33, GATE_Z + 3], [33, GATE_Z + 3]]) {
    box("Wieża", d + x - 2, z - 2, d + x + 2, z + 2, 0, 20, "#6c6f74", { texture: "concrete" });
    P({ name: "Budka wieży", x: d + x, y: 21.5, z, sx: 6, sy: 3, sz: 6, color: "#4a4d52" });
    P({ name: "Reflektor", shape: "cylinder", x: d + x, y: 23.4, z, sx: 2, sy: 1, sz: 2, color: "#fffbe0", material: "neon", collide: false, light: { color: "#fffbe0", range: 30, brightness: 0.8 } });
  }
  // skrzynie w bezpiecznych miejscach (między pasami światła)
  for (const [x, z] of [[-18, 14], [12, 14], [20, -6], [-10, -6], [-24, -26], [16, -26], [-20, 36], [22, 36]])
    P({ name: "Skrzynia", x: d + x, y: 1.5, z, sx: 3, sy: 3, sz: 3, color: "#8b5a2b", texture: "planks" });
  P({ name: "Napis dziedziniec", x: d, y: 9, z: 45.4, sx: 16, sy: 2, sz: 0.2, color: "#2b2d31", label: "🌙 SPACERNIAK · ZAKAZ WSTĘPU PO 22:00" });
  // wolność za bramą
  box("Trawa", d - 60, -110, d + 60, GATE_Z - 1, -1, -0.02, "#4f8a3c", { texture: "grass" });
  box("Droga", d - 60, -78, d + 60, -66, -0.02, 0.06, "#2f3237");
  P({ name: "Przystanek", x: d + 10, y: 4, z: -63, sx: 8, sy: 0.4, sz: 3, color: "#3b8bff" });
  for (const x of [6.5, 13.5]) P({ name: "Słupek", x: d + x, y: 2, z: -63, sx: 0.3, sy: 4, sz: 0.3, color: "#c9ced4", material: "metal" });
  P({ name: "Tablica wolności", x: d, y: 4, z: -60, sx: 8, sy: 2, sz: 0.3, color: "#ffcc00", label: "🌅 WOLNOŚĆ! Idź dalej →" });
  for (const [x, z] of [[-30, -70], [-20, -90], [25, -88], [40, -72], [-45, -60]]) {
    P({ name: "Pień", shape: "cylinder", x: d + x, y: 2, z, sx: 1.2, sy: 4, sz: 1.2, color: "#6b4a2b", collide: false });
    P({ name: "Korona", shape: "sphere", x: d + x, y: 6, z, sx: 6, sy: 5.4, sz: 6, color: "#2f7a35", collide: false });
  }
  return parts;
}

// ---------------------------------------------------------------- GUI

const K = {
  black: "#0e0f12", concrete: "#22252a", plate: "#2a2d33", orange: "#ff7a1a", yellow: "#ffcc00", red: "#ff2d2d",
  chalk: "#f2efe6", paper: "#efe6cf", ink: "#2b2620", lcd: "#0a1a0f", green: "#5cff8a", grey: "#9aa0a6",
};
const TITLE = "Bangers";
const MONO = "Code";

/** taśma ostrzegawcza (żółto-czarne paski) */
function hazard(t: Tree, parent: string | null, x: number, y: number, w: number, h: number, n = 14) {
  const id = t.frame("Tasma", parent, x, y, w, h, K.yellow);
  const stops: [number, string][] = [];
  for (let i = 0; i < n; i++) {
    const a = i / n, b = (i + 0.5) / n;
    stops.push([a, K.yellow], [b - 0.0005, K.yellow], [b, "#111111"], [Math.min(1, (i + 1) / n - 0.0005), "#111111"]);
  }
  t.gradient(id, stops, 0);
  return id;
}

function hudGui(): GuiDef {
  const t = new Tree("peh");
  // tablica z czasem
  const plate = t.add("Frame", "Tablica", null, { AnchorPoint: v2(0.5, 0), Position: ud(0.5, 0, 0, 62), Size: ud(0.26, 0.1), BackgroundColor3: K.black, BackgroundTransparency: 0.08 });
  t.aspect(plate, 4.2);
  t.corner(plate, 0.12);
  t.stroke(plate, K.orange, 2);
  hazard(t, plate, 0, 0.86, 1, 0.14, 18);
  t.label("EtapNazwa", plate, 0.04, 0.06, 0.92, 0.3, "ETAP 1/5 · CELA", K.orange, { Font: TITLE }, 22);
  t.label("Czas", plate, 0.04, 0.34, 0.92, 0.5, "00:00", K.chalk, { Font: MONO }, 40);
  // czujność
  const al = t.add("Frame", "CzujnoscRamka", null, { AnchorPoint: v2(0.5, 0), Position: ud(0.5, 0.105, 0, 62), Size: ud(0.22, 0.04), BackgroundColor3: K.black, BackgroundTransparency: 0.15, Visible: false });
  t.aspect(al, 9);
  t.corner(al, 0.5);
  t.stroke(al, K.red, 2);
  const bar = t.frame("CzujnoscPasek", al, 0, 0, 0.02, 1, K.red);
  t.corner(bar, 0.5);
  t.gradient(bar, [[0, "#ffcc00"], [1, "#ff2d2d"]]);
  t.label("CzujnoscTekst", al, 0, 0.1, 1, 0.8, "👁 CZUJNOŚĆ", K.chalk, { Font: TITLE }, 18);
  // komunikat
  const toast = t.add("Frame", "Komunikat", null, { AnchorPoint: v2(0.5, 0), Position: ud(0.5, 0.16, 0, 62), Size: ud(0.44, 0.07), BackgroundColor3: K.black, BackgroundTransparency: 0.1, Visible: false });
  t.aspect(toast, 9);
  t.corner(toast, 0.2);
  t.frame("KomunikatPasek", toast, 0, 0, 0.012, 1, K.orange);
  t.label("KomunikatTekst", toast, 0.03, 0.1, 0.94, 0.8, "", K.chalk, {}, 22);
  // lewa kolumna: kieszeń, kod bramy, przyciski
  const col = t.add("Frame", "Lewa", null, { Position: ud(0.012, 0, 0, 62), Size: ud(0.2, 0.7), BackgroundTransparency: 1 });
  t.add("UIListLayout", "Uklad", col, { FillDirection: "Vertical", Padding: { Scale: 0.02, Offset: 0 }, HorizontalAlignment: "Left", SortOrder: "LayoutOrder" });
  const pocket = t.add("Frame", "KieszenPanel", col, { Size: ud(1, 0.2), BackgroundColor3: K.concrete, BackgroundTransparency: 0.08, LayoutOrder: 1 });
  t.aspect(pocket, 2.6);
  t.corner(pocket, 0.12);
  t.stroke(pocket, "#3d4148", 2);
  t.frame("KieszenGora", pocket, 0, 0, 1, 0.3, "#30343b");
  t.label("KieszenTytul", pocket, 0.06, 0.02, 0.88, 0.26, "🎒 KIESZEŃ", K.yellow, { Font: TITLE, TextXAlignment: "Left" }, 20);
  t.label("Kieszen", pocket, 0.06, 0.36, 0.88, 0.58, "pusto", K.chalk, { TextXAlignment: "Left", TextYAlignment: "Top" }, 20);
  const code = t.add("Frame", "KodPanel", col, { Size: ud(1, 0.2), BackgroundColor3: K.concrete, BackgroundTransparency: 0.08, LayoutOrder: 2 });
  t.aspect(code, 2.6);
  t.corner(code, 0.12);
  t.stroke(code, "#3d4148", 2);
  t.frame("KodGora", code, 0, 0, 1, 0.3, "#30343b");
  t.label("KodTytul", code, 0.06, 0.02, 0.88, 0.26, "🔢 KOD BRAMY", K.yellow, { Font: TITLE, TextXAlignment: "Left" }, 20);
  for (let i = 0; i < 4; i++) {
    const s = t.frame("Slot" + (i + 1), code, 0.06 + i * 0.225, 0.4, 0.19, 0.5, K.lcd);
    t.corner(s, 0.2);
    t.stroke(s, "#1f3a26", 2);
    t.label("Kod" + (i + 1), s, 0, 0.05, 1, 0.9, "?", "#2e6b3e", { Font: MONO }, 30);
  }
  const btns = t.add("Frame", "Przyciski", col, { Size: ud(1, 0.12), BackgroundTransparency: 1, LayoutOrder: 3 });
  t.aspect(btns, 4.4);
  const hint = t.button("BtnPodpowiedz", btns, 0, 0, 0.62, 1, "💡 PODPOWIEDŹ", K.yellow, "#111111", { Font: TITLE }, 22);
  t.corner(hint, 0.25);
  t.stroke(hint, "#111111", 2);
  const menu = t.button("BtnMenu", btns, 0.66, 0, 0.34, 1, "☰ MENU", K.plate, K.chalk, { Font: TITLE }, 22);
  t.corner(menu, 0.25);
  t.stroke(menu, "#4a4f57", 2);
  return t.gui("Hud", true, { order: 0 });
}

function startGui(): GuiDef {
  const t = new Tree("pes");
  const bg = t.frame("Tlo", null, 0, 0, 1, 1, K.black, { Active: true });
  t.gradient(bg, [[0, "#1a1c20"], [0.6, "#0e0f12"], [1, "#1f0d05"]], 90);
  hazard(t, bg, 0, 0, 1, 0.035, 30);
  hazard(t, bg, 0, 0.965, 1, 0.035, 30);
  // reflektor w tle
  const beam = t.frame("Snop", bg, 0.55, -0.2, 0.25, 1.4, "#fff3c0", { Rotation: 24, BackgroundTransparency: 0.0 });
  t.gradient(beam, [[0, "#fff3c0"], [1, "#fff3c0"]], 90, [[0, 0.82], [1, 1]]);
  const win = centerWindow(t, "Okno", null, 0.92, 0.84, 1.9, K.black, { BackgroundTransparency: 1 });
  // lewa strona: tytuł i przyciski
  t.textStroke(t.label("Tytul", win, 0, 0.02, 0.56, 0.18, "UCIECZKA", K.orange, { Font: TITLE, TextXAlignment: "Left" }, 120), "#000000", 3);
  t.textStroke(t.label("Tytul2", win, 0, 0.2, 0.56, 0.18, "Z WIĘZIENIA", K.chalk, { Font: TITLE, TextXAlignment: "Left" }, 120), "#000000", 3);
  t.label("Podtytul", win, 0, 0.39, 0.56, 0.1, "5 etapów · zagadki · strażnicy · jedna brama", K.grey, { TextXAlignment: "Left" }, 28);
  const nowa = t.button("Nowa", win, 0, 0.53, 0.42, 0.15, "▶ NOWA UCIECZKA", K.orange, "#111111", { Font: TITLE }, 46);
  t.corner(nowa, 0.18);
  t.stroke(nowa, "#ffb067", 3);
  const dalej = t.button("Kontynuuj", win, 0, 0.71, 0.42, 0.12, "⏩ KONTYNUUJ", K.plate, K.yellow, { Font: TITLE, Visible: false }, 36);
  t.corner(dalej, 0.18);
  t.stroke(dalej, K.yellow, 2);
  t.label("Info", win, 0, 0.86, 0.56, 0.12, "Podejdź do rzeczy i naciśnij E albo kliknij. Utknąłeś? 💡 Podpowiedź.", "#c8c2b4", { TextXAlignment: "Left", Font: "SourceSans" }, 22);
  // karta więźnia
  t.shadow(win, 0.6, 0.02, 0.38, 0.5, 0.04, 0.012, 0.6);
  const card = t.frame("Karta", win, 0.6, 0.02, 0.38, 0.5, K.paper, { Rotation: 2 });
  t.corner(card, 0.04);
  t.frame("KartaPas", card, 0, 0, 1, 0.16, "#3a3d42");
  t.label("KartaTytul", card, 0.05, 0.02, 0.9, 0.12, "KARTA WIĘŹNIA", K.chalk, { Font: TITLE }, 30);
  const photo = t.frame("Zdjecie", card, 0.05, 0.22, 0.34, 0.7, "#c9c2ad");
  for (let i = 0; i < 6; i++) t.frame("Linia", photo, 0, 0.1 + i * 0.15, 1, 0.012, "#7d776a");
  t.label("Twarz", photo, 0.1, 0.15, 0.8, 0.7, "🧑", K.ink, {}, 90);
  t.label("Numer", card, 0.43, 0.22, 0.54, 0.16, "Nr 0000", K.ink, { Font: MONO, TextXAlignment: "Left" }, 30);
  t.label("Wyrok", card, 0.43, 0.4, 0.54, 0.22, "Wyrok: za zjedzenie ostatniego pączka", "#5a5246", { TextXAlignment: "Left", Font: "SourceSans" }, 20);
  t.label("Rekord", card, 0.43, 0.66, 0.54, 0.26, "🏁 Rekord: brak", K.ink, { TextXAlignment: "Left" }, 24);
  const stamp = t.label("StempelKarty", card, 0.55, 0.05, 0.42, 0.16, "SKAZANY", K.red, { Font: TITLE, Rotation: -12 }, 30);
  t.stroke(stamp, K.red, 2);
  // ranking
  const board = t.frame("Tablica", win, 0.6, 0.58, 0.38, 0.4, "#15171b");
  t.corner(board, 0.06);
  t.stroke(board, "#3d4148", 2);
  t.label("RankingTytul", board, 0.05, 0.03, 0.9, 0.18, "🏆 NAJSZYBSZE UCIECZKI", K.yellow, { Font: TITLE }, 28);
  t.label("Ranking", board, 0.06, 0.24, 0.88, 0.72, "", K.chalk, { Font: MONO, TextXAlignment: "Left", TextYAlignment: "Top" }, 24);
  return t.gui("Start", true, { modal: true, order: 20 });
}

function noteGui(): GuiDef {
  const t = new Tree("pen");
  t.frame("Tlo", null, 0, 0, 1, 1, "#000000", { Active: true, BackgroundTransparency: 0.5 });
  const win = centerWindow(t, "Kartka", null, 0.82, 0.8, 1.45, K.paper, { Rotation: -1.5 });
  t.gradient(win, [[0, "#f4ecd6"], [1, "#e4d7b4"]], 90);
  for (let i = 0; i < 9; i++) t.frame("Linia", win, 0.04, 0.25 + i * 0.075, 0.92, 0.004, "#b9c9d9");
  t.frame("Margines", win, 0.08, 0, 0.004, 1, "#e08a8a");
  for (const [x, r] of [[0.1, -8], [0.78, 6]] as [number, number][]) t.frame("Tasma klejaca", win, x, -0.04, 0.14, 0.08, "#fff6c8", { BackgroundTransparency: 0.25, Rotation: r });
  t.label("NotatkaTytul", win, 0.12, 0.06, 0.62, 0.14, "", K.ink, { Font: "Cartoon", TextXAlignment: "Left" }, 44);
  t.label("NotatkaTekst", win, 0.12, 0.23, 0.8, 0.6, "", K.ink, { Font: "Cartoon", TextXAlignment: "Left", TextYAlignment: "Top" }, 34);
  const stamp = t.label("Stempel", win, 0.68, 0.05, 0.28, 0.14, "TAJNE", K.red, { Font: TITLE, Rotation: 12, TextTransparency: 0.1 }, 46);
  t.stroke(stamp, K.red, 3);
  const x = t.button("NotatkaZamknij", win, 0.66, 0.85, 0.3, 0.11, "✖ ZAMKNIJ", "#2b2620", K.paper, { Font: TITLE }, 28);
  t.corner(x, 0.2);
  return t.gui("Notatka", false, { modal: true, order: 30 });
}

function keypadGui(): GuiDef {
  const t = new Tree("pek");
  t.frame("Tlo", null, 0, 0, 1, 1, "#000000", { Active: true, BackgroundTransparency: 0.5 });
  const win = centerWindow(t, "Panel", null, 0.5, 0.86, 0.78, "#3a3f46");
  t.corner(win, 0.05);
  t.gradient(win, [[0, "#4b5058"], [0.5, "#2f3338"], [1, "#24272b"]], 90);
  t.stroke(win, "#16181b", 4);
  for (const [x, y] of [[0.03, 0.02], [0.92, 0.02], [0.03, 0.95], [0.92, 0.95]]) {
    const s = t.frame("Nit", win, x, y, 0.05, 0.035, "#8c939c");
    t.corner(s, 0.5);
  }
  hazard(t, win, 0.08, 0.03, 0.62, 0.025, 12);
  t.label("KlawTytul", win, 0.06, 0.065, 0.74, 0.07, "", K.yellow, { Font: TITLE, TextXAlignment: "Left" }, 30);
  const x = t.button("KlawZamknij", win, 0.82, 0.05, 0.12, 0.09, "✖", K.red, "#ffffff", { Font: TITLE }, 30);
  t.corner(x, 0.3);
  const lcd = t.frame("Ekran", win, 0.08, 0.16, 0.84, 0.15, K.lcd);
  t.corner(lcd, 0.12);
  t.stroke(lcd, "#000000", 3);
  t.gradient(lcd, [[0, "#0f2a17"], [1, "#07130b"]], 90);
  t.label("KlawEkran", lcd, 0.04, 0.08, 0.92, 0.84, "_ _ _", K.green, { Font: MONO }, 64);
  t.label("KlawInfo", win, 0.08, 0.32, 0.84, 0.07, "", "#d7dbe0", { Font: "SourceSans" }, 22);
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", "OK"];
  keys.forEach((k, i) => {
    const col = i % 3, row = Math.floor(i / 3);
    const name = "K" + k;
    const bg = k === "OK" ? "#1f9d4c" : k === "C" ? "#b8322a" : "#d9dde2";
    const fg = k === "OK" || k === "C" ? "#ffffff" : "#1b1d20";
    t.shadow(win, 0.08 + col * 0.29, 0.41 + row * 0.14, 0.26, 0.12, 0.18, 0.008, 0.4);
    const b = t.button(name, win, 0.08 + col * 0.29, 0.41 + row * 0.14, 0.26, 0.12, k === "C" ? "⌫" : k, bg, fg, { Font: TITLE }, 44);
    t.corner(b, 0.18);
  });
  return t.gui("Klawiatura", false, { modal: true, order: 30 });
}

function grateGui(): GuiDef {
  const t = new Tree("peg");
  t.frame("Tlo", null, 0, 0, 1, 1, "#000000", { Active: true, BackgroundTransparency: 0.45 });
  const win = centerWindow(t, "Ramka", null, 0.6, 0.86, 1, "#5b6168");
  t.corner(win, 0.04);
  t.gradient(win, [[0, "#8a9199"], [1, "#4b5157"]], 45);
  t.stroke(win, "#1b1d20", 4);
  t.label("KratkaTytul", win, 0.06, 0.03, 0.74, 0.09, "🔩 ODKRĘĆ KRATKĘ", "#111111", { Font: TITLE, TextXAlignment: "Left" }, 38);
  const x = t.button("KratkaZamknij", win, 0.86, 0.03, 0.09, 0.09, "✖", K.red, "#ffffff", { Font: TITLE }, 30);
  t.corner(x, 0.3);
  const grill = t.frame("Kratka", win, 0.12, 0.16, 0.76, 0.66, "#1b1d20");
  t.corner(grill, 0.03);
  for (let i = 0; i < 8; i++) {
    const s = t.frame("Szczebel", grill, 0.05, 0.06 + i * 0.112, 0.9, 0.06, "#9aa1a8");
    t.corner(s, 0.5);
  }
  for (const [i, [px, py]] of ([[0.04, 0.12], [0.84, 0.12], [0.04, 0.74], [0.84, 0.74]] as [number, number][]).entries()) {
    const b = t.button("Sruba" + (i + 1), win, px, py, 0.12, 0.12, "✚", "#c7ccd2", "#2b2d31", { Font: TITLE }, 40);
    t.corner(b, 0.5);
    t.stroke(b, "#2b2d31", 3);
  }
  t.label("KratkaInfo", win, 0.06, 0.86, 0.88, 0.1, "", "#111111", {}, 26);
  return t.gui("Kratka", false, { modal: true, order: 30 });
}

function wiresGui(): GuiDef {
  const t = new Tree("pew");
  t.frame("Tlo", null, 0, 0, 1, 1, "#000000", { Active: true, BackgroundTransparency: 0.45 });
  const win = centerWindow(t, "Szafa", null, 0.94, 0.86, 1.85, "#1d2024");
  t.corner(win, 0.04);
  t.stroke(win, K.yellow, 3);
  hazard(t, win, 0, 0, 1, 0.04, 40);
  t.label("KableTytul", win, 0.03, 0.06, 0.6, 0.1, "⚡ SKRZYNKA Z KABLAMI", K.yellow, { Font: TITLE, TextXAlignment: "Left" }, 40);
  const x = t.button("KableZamknij", win, 0.92, 0.06, 0.05, 0.09, "✖", K.red, "#ffffff", { Font: TITLE }, 30);
  t.corner(x, 0.3);
  // kartka z zasadami
  const paper = t.frame("Instrukcja", win, 0.03, 0.19, 0.42, 0.76, K.paper, { Rotation: -1 });
  t.corner(paper, 0.03);
  t.label("InstrukcjaTytul", paper, 0.06, 0.03, 0.88, 0.12, "📄 INSTRUKCJA", K.ink, { Font: TITLE, TextXAlignment: "Left" }, 32);
  t.label("KableZasady", paper, 0.06, 0.17, 0.88, 0.8, "", K.ink, { Font: "Cartoon", TextXAlignment: "Left", TextYAlignment: "Top" }, 26);
  // kable i zaciski
  const panel = t.frame("Panel", win, 0.48, 0.19, 0.49, 0.6, "#2a2d33");
  t.corner(panel, 0.04);
  WIRE_COLORS.forEach(([name, , color], i) => {
    const y = 0.05 + i * 0.235;
    const wire = t.frame("Przewod" + (i + 1), panel, 0.03, y + 0.06, 0.56, 0.08, color);
    t.corner(wire, 0.5);
    t.label("KolorNazwa" + (i + 1), panel, 0.03, y - 0.02, 0.5, 0.08, name.toUpperCase(), color, { Font: TITLE, TextXAlignment: "Left" }, 22);
    const b = t.button("Kabel" + (i + 1), panel, 0.62, y, 0.34, 0.19, "→ ?", "#0a1a0f", K.green, { Font: MONO }, 34);
    t.corner(b, 0.2);
    t.stroke(b, color, 3);
  });
  const go = t.button("Polacz", win, 0.48, 0.82, 0.24, 0.13, "⚡ PODŁĄCZ", K.orange, "#111111", { Font: TITLE }, 36);
  t.corner(go, 0.2);
  t.label("KableInfo", win, 0.74, 0.82, 0.23, 0.13, "Kliknij zacisk, żeby zmienić numer.", "#d7dbe0", { Font: "SourceSans" }, 20);
  return t.gui("Kable", false, { modal: true, order: 30 });
}

function titleCardGui(): GuiDef {
  const t = new Tree("pep");
  const bg = t.frame("PlanszaTlo", null, 0, 0.3, 1, 0.4, K.black, { BackgroundTransparency: 0.12 });
  t.gradient(bg, [[0, "#000000"], [0.5, "#16181c"], [1, "#000000"]], 0, [[0, 0.6], [0.5, 0], [1, 0.6]]);
  hazard(t, bg, 0, 0, 1, 0.06, 40);
  hazard(t, bg, 0, 0.94, 1, 0.06, 40);
  t.label("PlanszaNr", bg, 0.1, 0.1, 0.8, 0.38, "ETAP 1", K.orange, { Font: TITLE }, 110);
  t.label("PlanszaNazwa", bg, 0.1, 0.48, 0.8, 0.22, "", K.chalk, { Font: TITLE }, 56);
  t.label("PlanszaOpis", bg, 0.1, 0.72, 0.8, 0.16, "", K.grey, {}, 30);
  return t.gui("Plansza", false, { order: 40 });
}

function freedomGui(): GuiDef {
  const t = new Tree("pef");
  const bg = t.frame("Tlo", null, 0, 0, 1, 1, "#ff9a5a", { Active: true });
  t.gradient(bg, [[0, "#ffcf7a"], [0.45, "#ff9a5a"], [1, "#5b3a8c"]], 90);
  const sun = t.frame("Slonce", bg, 0.38, 0.52, 0.24, 0.43, "#fff1b8", { BackgroundTransparency: 0.2 });
  t.aspect(sun, 1);
  t.corner(sun, 0.5);
  const win = centerWindow(t, "Okno", null, 0.86, 0.84, 1.7, "#000000", { BackgroundTransparency: 1 });
  t.textStroke(t.label("WolnoscTytul", win, 0, 0, 1, 0.26, "WOLNOŚĆ!", "#ffffff", { Font: TITLE }, 140), "#5b2a0c", 4);
  t.label("WynikCzas", win, 0.05, 0.27, 0.9, 0.12, "", "#2b1405", { Font: MONO }, 48);
  t.label("WynikRekord", win, 0.05, 0.39, 0.9, 0.08, "", "#3b1d08", {}, 30);
  const board = t.frame("Tablica", win, 0.25, 0.5, 0.5, 0.33, "#1b1d22", { BackgroundTransparency: 0.1 });
  t.corner(board, 0.08);
  t.label("WynikRankingTytul", board, 0.05, 0.04, 0.9, 0.2, "🏆 NAJSZYBSZE UCIECZKI", K.yellow, { Font: TITLE }, 28);
  t.label("WynikRanking", board, 0.08, 0.26, 0.84, 0.7, "", K.chalk, { Font: MONO, TextXAlignment: "Left", TextYAlignment: "Top" }, 24);
  const again = t.button("Znowu", win, 0.33, 0.87, 0.34, 0.12, "🔁 UCIEKNIJ JESZCZE RAZ", "#111111", "#ffcc00", { Font: TITLE }, 36);
  t.corner(again, 0.25);
  return t.gui("Wolnosc", false, { modal: true, order: 35 });
}

// ---------------------------------------------------------------- skrypt

const L = (s: string) => JSON.stringify(s);

function gameScript(): string {
  const stages = STAGES.map((s, i) => `{ nazwa = ${L(s.nazwa)}, opis = ${L(s.opis)}, x = ${s.x}, y = 0.5, z = ${s.z}, jasnosc = ${s.jasnosc}, nr = ${i + 1} }`).join(",\n  ");
  const fans = FANS.map((f, i) => `{ k = ${i + 1}, x = ${f.x}, z = ${f.z}, off = ${f.off} }`).join(", ");
  const guards = GUARDS.map((g) => `{ nazwa = ${L(g.nazwa)}, latarka = ${L(g.latarka)}, ax = ${g.ax}, az = ${g.az}, bx = ${g.bx}, bz = ${g.bz}, v = ${g.v} }`).join(", ");
  const obst = OBSTACLES.map((o) => `{ ${o.join(", ")} }`).join(", ");
  const lights = SEARCHLIGHTS.map((s) => `{ nazwa = ${L(s.nazwa)}, z = ${s.z}, a = ${s.a}, okres = ${s.okres}, faza = ${s.faza} }`).join(", ");
  const puzzles = WIRE_PUZZLES.map((p) => `{ perm = { ${p.perm.join(", ")} }, zasady = { ${p.clues.map((c) => L(clueText(c))).join(", ")} } }`).join(",\n  ");
  return `-- 🔓 Ucieczka z Więzienia: etapy, zagadki, strażnicy, reflektory, ranking.
local ETAPY = {
  ${stages}
}
local WIATRAKI = { ${fans} }
local STRAZNICY = { ${guards} }
local PRZESZKODY = { ${obst} }
local SWIATLA = { ${lights} }
local ZAGADKI = {
  ${puzzles}
}
local KOLORY = { ${WIRE_COLORS.map(([n, e]) => L(e + " " + n)).join(", ")} }
local OX5 = ${OX.dziedziniec}
local OX1 = ${OX.cela}
local NPC_Y = ${NPC_Y}
local CELL = ${CELL}
local FAN_OKRES, FAN_ON, FAN_UWAGA = ${FAN_PERIOD}, ${FAN_ON}, ${FAN_WARN}
local WZROK_DL, WZROK_POL, WZROK_BLISKO = ${GUARD_SIGHT.length}, ${GUARD_SIGHT.half}, ${GUARD_SIGHT.near}
local PROMIEN = ${SPOT_R}
local BRAMA_Z, WOLNOSC_Z = ${GATE_Z}, ${FREEDOM_Z}
local ZNACZKI = { "☀", "☾", "★" }
local PLAN = { ["☀"] = "Spacer na słońcu", ["☾"] = "Cisza nocna", ["★"] = "Apel" }
-- które klocki działają na którym etapie
local ETAP_KLOCKA = {
  ["Materac"] = 1, ["Plan dnia"] = 1, ["Kreski na ścianie"] = 1, ["Szafka"] = 1, ["Kratka wentylacyjna"] = 1,
  ["Śrubokręt"] = 2, ["Kratka wyjściowa"] = 2,
  ["Karta dostępu"] = 3, ["Czytnik"] = 3,
  ["Włącznik światła"] = 4, ["Skrzynka z kablami"] = 4, ["Dźwignia alarmu"] = 4,
  ["Panel bramy"] = 5,
}

local G = {}

-- ---------------------------------------------------------------- GUI
local napisy, elementy, cechy = {}, {}, {}
local function txt(p, gui, el, t)
  local k = p .. "|" .. gui .. "|" .. el
  if napisy[k] ~= t then napisy[k] = t setGuiText(p, gui, el, t) end
end
local function cecha(p, gui, name, prop, value, klucz)
  local k = p .. "|" .. gui .. "|" .. name .. "|" .. prop
  local v = klucz or tostring(value)
  if cechy[k] == v then return end
  cechy[k] = v
  local ek = p .. "|" .. gui .. "|" .. name
  local e = elementy[ek]
  if not e then e = PlayerGui(p)[gui]:FindFirstChild(name, true) elementy[ek] = e end
  if e then e[prop] = value end
end

local toastDo = {}
local function toast(p, t, sek)
  txt(p, "Hud", "KomunikatTekst", t)
  cecha(p, "Hud", "Komunikat", "Visible", true)
  toastDo[p] = time() + (sek or 3.5)
end

local function notatka(p, tytul, tekst, stempel)
  txt(p, "Notatka", "NotatkaTytul", tytul)
  txt(p, "Notatka", "NotatkaTekst", tekst)
  txt(p, "Notatka", "Stempel", stempel or "TAJNE")
  showGui(p, "Notatka")
  playSound(p, "papier")
end

local planszaNr = {}
local function plansza(p, nr, nazwa, opis, kolor)
  txt(p, "Plansza", "PlanszaNr", nr)
  txt(p, "Plansza", "PlanszaNazwa", nazwa)
  txt(p, "Plansza", "PlanszaOpis", opis)
  cecha(p, "Plansza", "PlanszaNr", "TextColor3", kolor or "#ff7a1a")
  showGui(p, "Plansza")
  planszaNr[p] = (planszaNr[p] or 0) + 1
  local moj = planszaNr[p]
  after(2.8, function() if G[p] and planszaNr[p] == moj then hideGui(p, "Plansza") end end)
end

-- ---------------------------------------------------------------- czas, zapis, ranking
local function czasGry(g)
  if g.biegnie then return g.czas0 + (time() - g.od) end
  return g.czas0
end
local function zegar(s)
  s = math.max(0, math.floor(s))
  return string.format("%02d:%02d", s // 60, s % 60)
end

local function napis(t)
  local s = ""
  for i = 1, #t do s = s .. tostring(t[i]) end
  return s
end
local function cyfry(s)
  local t = {}
  for i = 1, #s do t[i] = tonumber(string.sub(s, i, i)) end
  return t
end

local function zapisz(p)
  local g = G[p]
  saveData(p, "wtrakcie", g.wtrakcie)
  saveData(p, "etap", g.etap)
  saveData(p, "czas", math.floor(czasGry(g)))
  saveData(p, "cyfry", napis(g.cyfry))
  local z = ""
  for i = 1, 4 do z = z .. (g.znal[i] and "1" or "0") end
  saveData(p, "znal", z)
  saveData(p, "plakat", napis(g.plakat))
  saveData(p, "kreski", napis(g.kreski))
  saveData(p, "zagadka", g.zagadka)
  saveData(p, "przedm", (g.lyzka and "L" or "") .. (g.srub and "S" or "") .. (g.kableOk and "K" or ""))
  saveData(p, "podp", g.podp)
  saveData(p, "wpadki", g.wpadki)
end

local function ranking()
  local s = loadGlobal("ranking", "")
  local t = {}
  for nick, sek in string.gmatch(s, "([^:;]+):(%d+)") do t[#t + 1] = { nick = nick, sek = tonumber(sek) } end
  return t
end
local function dopiszRanking(nick, sek)
  nick = string.gsub(nick, "[:;]", "")
  local t = ranking()
  local jest = false
  for _, e in ipairs(t) do
    if e.nick == nick then
      jest = true
      if sek < e.sek then e.sek = sek end
    end
  end
  if not jest then t[#t + 1] = { nick = nick, sek = sek } end
  table.sort(t, function(a, b) return a.sek < b.sek end)
  local out = {}
  for i = 1, math.min(5, #t) do out[#out + 1] = t[i].nick .. ":" .. t[i].sek end
  saveGlobal("ranking", table.concat(out, ";"))
end
local function rankingTekst()
  local t = ranking()
  if #t == 0 then return "Nikt jeszcze nie uciekł.\\nMożesz być pierwszy/a!" end
  local medale = { "🥇", "🥈", "🥉", "4.", "5." }
  local out = {}
  for i, e in ipairs(t) do out[#out + 1] = medale[i] .. " " .. zegar(e.sek) .. "  " .. e.nick end
  return table.concat(out, "\\n")
end

-- ---------------------------------------------------------------- HUD
local function kieszen(g)
  local t = {}
  if g.lyzka and g.etap <= 1 then t[#t + 1] = "🥄 Łyżka" end
  if g.srub and g.etap <= 2 then t[#t + 1] = "🪛 Śrubokręt" end
  if g.karta and g.etap <= 3 then t[#t + 1] = "💳 Karta dostępu" end
  if #t == 0 then return "pusto" end
  return table.concat(t, "\\n")
end

local function hud(p)
  local g = G[p]
  if not g then return end
  local e = ETAPY[g.etap]
  txt(p, "Hud", "EtapNazwa", "ETAP " .. g.etap .. "/5 · " .. e.nazwa)
  txt(p, "Hud", "Czas", "⏱ " .. zegar(czasGry(g)))
  txt(p, "Hud", "Kieszen", kieszen(g))
  for i = 1, 4 do
    txt(p, "Hud", "Kod" .. i, g.znal[i] and tostring(g.cyfry[i]) or "?")
    cecha(p, "Hud", "Kod" .. i, "TextColor3", g.znal[i] and "#5cff8a" or "#2e6b3e")
  end
  local czujny = g.biegnie and (g.etap == 3 or g.etap == 5)
  cecha(p, "Hud", "CzujnoscRamka", "Visible", czujny == true)
  if czujny then
    local f = clamp(g.czujnosc / 100, 0.02, 1)
    cecha(p, "Hud", "CzujnoscPasek", "Size", UDim2.new(f, 0, 1, 0), string.format("%.2f", f))
  end
  if toastDo[p] and time() > toastDo[p] then
    toastDo[p] = nil
    cecha(p, "Hud", "Komunikat", "Visible", false)
  end
end

local function startEkran(p)
  local g = G[p]
  txt(p, "Start", "Numer", "Nr " .. string.format("%04d", g.numer))
  txt(p, "Start", "Rekord", g.rekord > 0 and ("🏁 Rekord: " .. zegar(g.rekord)) or "🏁 Rekord: brak")
  txt(p, "Start", "Ranking", rankingTekst())
  cecha(p, "Start", "Kontynuuj", "Visible", g.wtrakcie == true)
  txt(p, "Start", "Kontynuuj", "⏩ KONTYNUUJ · ETAP " .. g.etap .. " · " .. zegar(czasGry(g)))
  showGui(p, "Start")
end

-- ---------------------------------------------------------------- etapy
local function wejdz(p, n, powod)
  local g = G[p]
  local stary = g.etap
  g.etap = n
  g.czujnosc = 0
  g.ochrona = time() + 1.5
  local e = ETAPY[n]
  if n == 3 then g.karta = false end
  if n == 4 then g.swiatlo = false end
  if n == 5 and powod ~= "zlapany" then g.wpadki5 = 0 end
  if n == 3 and powod ~= "zlapany" then g.wpadki3 = 0 end
  teleport(p, e.x, e.y, e.z)
  setLight(e.jasnosc, nil, p)
  setVisibleFor(p, "Śrubokręt", not g.srub)
  setVisibleFor(p, "Karta dostępu", not g.karta)
  setVisibleFor(p, "Brama", not g.brama)
  for _, gui in ipairs({ "Notatka", "Klawiatura", "Kratka", "Kable" }) do hideGui(p, gui) end
  if powod == "zlapany" then
    plansza(p, "🚨 ZŁAPANY!", "Strażnicy odprowadzają Cię z powrotem", "Spróbuj jeszcze raz - etap " .. n .. " od początku.", "#ff2d2d")
  elseif powod == "wiatr" then
    plansza(p, "💨 FIUUU!", "Wiatrak zdmuchnął Cię do początku szybu", "Patrz na lampki: zielona = można iść.", "#5ad1ff")
  else
    plansza(p, "ETAP " .. n, e.nazwa, e.opis)
    if stary ~= n then playSound(p, "etap") end
  end
  if n >= 2 then awardBadge(p, "Pierwszy krok") end
  zapisz(p)
  hud(p)
end

local function losuj(g)
  for i = 1, 4 do g.cyfry[i] = math.random(1, 9) end
  g.znal = { false, false, false, false }
  g.plakat = shuffle({ 1, 2, 3 })
  g.kreski = { math.random(2, 9), math.random(2, 9), math.random(2, 9) }
  g.zagadka = math.random(1, #ZAGADKI)
  g.lyzka, g.srub, g.karta, g.kableOk, g.brama, g.swiatlo = false, false, false, false, false, false
  g.podp, g.wpadki, g.wpadki3, g.wpadki5, g.bledyKabli = 0, 0, 0, 0, 0
  g.pnr = {}
  g.kable = { 0, 0, 0, 0 }
end

local function kodSzafki(g)
  local s = ""
  for _, k in ipairs(g.plakat) do s = s .. g.kreski[k] end
  return s
end

local function nowaGra(p)
  local g = G[p]
  losuj(g)
  g.czas0 = 0
  g.od = time()
  g.biegnie = true
  g.wtrakcie = true
  g.koniec = false
  hideGui(p, "Start")
  hideGui(p, "Wolnosc")
  setSkybox("night", p)
  resetAvatar(p)
  tryOn(p, "stripes")
  wejdz(p, 1)
end

local function dalej(p)
  local g = G[p]
  g.od = time()
  g.biegnie = true
  hideGui(p, "Start")
  wejdz(p, g.etap)
end

local function pauza(p)
  local g = G[p]
  if g.biegnie then
    g.czas0 = czasGry(g)
    g.biegnie = false
    zapisz(p)
  end
  startEkran(p)
end

local function koniec(p)
  local g = G[p]
  if g.koniec then return end
  g.koniec = true
  local sek = math.floor(czasGry(g))
  g.czas0 = sek
  g.biegnie = false
  g.wtrakcie = false
  g.etap = 1
  local nowy = g.rekord == 0 or sek < g.rekord
  if nowy then
    g.rekord = sek
    saveData(p, "rekord", sek)
  end
  dopiszRanking(playerName(p), sek)
  awardBadge(p, "Wolność!")
  if sek < 600 then awardBadge(p, "Błyskawica") end
  if g.podp == 0 then awardBadge(p, "Bez podpowiedzi") end
  addScore(p, 1)
  saveData(p, "ucieczki", loadData(p, "ucieczki", 0) + 1)
  zapisz(p)
  setSkybox("dawn", p)
  setLight(1, nil, p)
  playSound(p, "wygrana")
  txt(p, "Wolnosc", "WynikCzas", "⏱ " .. zegar(sek))
  txt(p, "Wolnosc", "WynikRekord", (nowy and "🎉 Nowy rekord!" or ("🏁 Twój rekord: " .. zegar(g.rekord))) .. "   ·   🚨 wpadki: " .. g.wpadki .. "   ·   💡 podpowiedzi: " .. g.podp)
  txt(p, "Wolnosc", "WynikRanking", rankingTekst())
  showGui(p, "Wolnosc")
  say("🔓 " .. playerName(p) .. " uciekł(a) z więzienia w " .. zegar(sek) .. "!")
end

local function zlapany(p, co)
  local g = G[p]
  g.wpadki = g.wpadki + 1
  if g.etap == 3 then g.wpadki3 = (g.wpadki3 or 0) + 1 end
  playSound(p, co == "wiatr" and "wiatr" or "alarm")
  wejdz(p, g.etap, co == "wiatr" and "wiatr" or "zlapany")
end

-- ---------------------------------------------------------------- zagadki: klawiatura, kratka, kable
local function ekran(p)
  local g = G[p]
  local dl = g.klaw == "szafka" and 3 or 4
  local s = ""
  for i = 1, dl do
    local c = string.sub(g.wpis, i, i)
    s = s .. (c ~= "" and c or "_") .. (i < dl and " " or "")
  end
  txt(p, "Klawiatura", "KlawEkran", s)
end

local function klawiatura(p, rodzaj)
  local g = G[p]
  g.klaw = rodzaj
  g.wpis = ""
  txt(p, "Klawiatura", "KlawTytul", rodzaj == "szafka" and "🔒 SZAFKA · 3 CYFRY" or "🚪 BRAMA · 4 CYFRY")
  txt(p, "Klawiatura", "KlawInfo", rodzaj == "szafka" and "Kod ukryty jest gdzieś w celi." or "Wpisz cyfry kodu bramy po kolei.")
  ekran(p)
  showGui(p, "Klawiatura")
end

local function kratka(p, cel)
  local g = G[p]
  g.sruby = { 0, 0, 0, 0 }
  g.kratkaCel = cel
  for i = 1, 4 do
    cecha(p, "Kratka", "Sruba" .. i, "Visible", true)
    cecha(p, "Kratka", "Sruba" .. i, "Rotation", 0)
  end
  txt(p, "Kratka", "KratkaInfo", cel == 2 and "🥄 Kręć łyżką: kliknij każdą śrubę 3 razy." or "🪛 Kręć śrubokrętem: kliknij każdą śrubę 3 razy.")
  showGui(p, "Kratka")
end

local function kable(p)
  local g = G[p]
  local z = ZAGADKI[g.zagadka]
  local linie = { "Podłącz każdy kabel do innego zacisku (1-4):", "" }
  for i, s in ipairs(z.zasady) do linie[#linie + 1] = i .. ". " .. s end
  txt(p, "Kable", "KableZasady", table.concat(linie, "\\n"))
  for i = 1, 4 do txt(p, "Kable", "Kabel" .. i, g.kable[i] == 0 and "→ ?" or ("→ " .. g.kable[i])) end
  txt(p, "Kable", "KableInfo", "Kliknij zacisk, żeby zmienić numer.")
  showGui(p, "Kable")
end

-- ---------------------------------------------------------------- podpowiedzi
local PODP = {
  { "Rozejrzyj się po celi. Plan dnia na ścianie, kreski przy szafce i materac coś ukrywają.",
    "Kreski liczą dni przy każdym znaczku. Cyfry kodu ustaw w takiej kolejności, w jakiej znaczki są w planie dnia.",
    "kod1" },
  { "Wiatraki działają na zmianę. Zielona lampka = idź, żółta = zaraz ruszy, czerwona = stój!",
    "Kratka wyjściowa jest przykręcona. Śrubokręt leży w bocznym korytarzu po prawej (na wschodzie).",
    "Ze śrubokrętem idź na sam dół mapy i w lewo. Kratka wyjściowa świeci na ciepło." },
  { "Strażnik widzi tylko to, co jest w żółtym świetle jego latarki. Pralki zasłaniają widok.",
    "Gdy ktoś idzie w Twoją stronę, wskocz do niebieskiego kosza na pranie (usiądź w nim).",
    "Karta leży na biurku w lewym górnym rogu, drzwi są w prawym górnym. Przejdź bokami, gdy strażnik się odwróci." },
  { "Jest ciemno! Poszukaj świecącego zielonego włącznika przy ścianie.",
    "Zacznij od zasad „NIE idzie do”. Wypisz, gdzie każdy kabel może iść, i skreślaj.",
    "kabel1" },
  { "Reflektory jeżdżą w lewo i w prawo. Między pasami światła jest bezpiecznie.",
    "Poczekaj, aż światło dojedzie do drugiej ściany i zawróci - wtedy biegnij po swojej stronie.",
    "kod" },
}

local function podpowiedz(p)
  local g = G[p]
  if not g.biegnie then return end
  if g.nastPodp and time() < g.nastPodp then
    toast(p, "⏳ Następna podpowiedź za " .. math.ceil(g.nastPodp - time()) .. " s")
    return
  end
  local n = math.min(3, (g.pnr[g.etap] or 0) + 1)
  g.pnr[g.etap] = n
  local t = PODP[g.etap][n]
  if t == "kod1" then
    t = "Pierwsza cyfra kodu szafki to " .. string.sub(kodSzafki(g), 1, 1) .. ". Resztę policz tak samo!"
  elseif t == "kabel1" then
    t = KOLORY[1] .. " idzie do zacisku " .. ZAGADKI[g.zagadka].perm[1] .. ". Reszta wynika z zasad."
  elseif t == "kod" then
    local s = ""
    for i = 1, 4 do s = s .. (g.znal[i] and tostring(g.cyfry[i]) or "?") end
    t = "Kod bramy to cyfry z panelu po lewej, po kolei: " .. s .. ". Panel jest przy bramie, po prawej."
  end
  g.podp = g.podp + 1
  g.nastPodp = time() + 15
  notatka(p, "💡 Podpowiedź " .. n .. "/3", t, "POMOC")
end

-- ---------------------------------------------------------------- strażnicy, wiatraki, reflektory
local function straznikW(s, t)
  local dx, dz = s.bx - s.ax, s.bz - s.az
  local len = math.sqrt(dx * dx + dz * dz)
  local d = (t * s.v) % (2 * len)
  local ux, uz = dx / len, dz / len
  if d < len then return s.ax + ux * d, s.az + uz * d, ux, uz end
  return s.bx - ux * (d - len), s.bz - uz * (d - len), -ux, -uz
end

-- czy odcinek (x1,z1)-(x2,z2) przecina prostokąt (metoda "slab")
local function przecina(x1, z1, x2, z2, b)
  local t0, t1 = 0, 1
  local dx, dz = x2 - x1, z2 - z1
  for _, os in ipairs({ { dx, x1, b[1], b[3] }, { dz, z1, b[2], b[4] } }) do
    local d, p0, lo, hi = os[1], os[2], os[3], os[4]
    if math.abs(d) < 1e-9 then
      if p0 < lo or p0 > hi then return false end
    else
      local a, c = (lo - p0) / d, (hi - p0) / d
      if a > c then a, c = c, a end
      t0 = math.max(t0, a)
      t1 = math.min(t1, c)
      if t0 > t1 then return false end
    end
  end
  return true
end

local function widzi(s, t, px, pz)
  local gx, gz, fx, fz = straznikW(s, t)
  local dx, dz = px - gx, pz - gz
  if math.sqrt(dx * dx + dz * dz) < WZROK_BLISKO then return true end
  local przod = dx * fx + dz * fz
  local bok = math.abs(dx * fz - dz * fx)
  if przod < 0 or przod > WZROK_DL or bok > WZROK_POL then return false end
  for _, b in ipairs(PRZESZKODY) do if przecina(gx, gz, px, pz, b) then return false end end
  return true
end

local function swiatloW(s, t)
  return OX5 + s.a * math.sin(2 * math.pi * t / s.okres + s.faza), s.z
end

local stanWiatraka = {}
local function wiatrakStan(f, t)
  local ph = (t + f.off) % FAN_OKRES
  if ph >= FAN_ON then return "on" elseif ph >= FAN_UWAGA then return "uwaga" end
  return "off"
end

every(0.2, function()
  local t = time()
  local w = { false, false, false, false, false }
  for _, g in pairs(G) do if g.biegnie then w[g.etap] = true end end
  -- wiatraki
  if w[2] then
    for _, f in ipairs(WIATRAKI) do
      local s = wiatrakStan(f, t)
      if stanWiatraka[f.k] ~= s then
        stanWiatraka[f.k] = s
        setTransparency("Wiatr_" .. f.k, s == "on" and 0.55 or 1)
        setColor("Lampka_" .. f.k, s == "on" and "#ff2d2d" or (s == "uwaga" and "#ffcc00" or "#22ff66"))
      end
    end
  end
  -- strażnicy
  if w[3] then
    for _, s in ipairs(STRAZNICY) do
      local x, z, fx, fz = straznikW(s, t + 0.2)
      npcWalk(s.nazwa, x, NPC_Y, z, s.v)
      tweenPart(s.latarka, x + fx * (WZROK_DL / 2 + 0.25), 0.08, z + fz * (WZROK_DL / 2 + 0.25), 0.2)
      setRotation(s.latarka, math.deg(math.atan(fx, fz)))
    end
  end
  -- reflektory
  if w[5] then
    for _, s in ipairs(SWIATLA) do
      local x, z = swiatloW(s, t + 0.2)
      tweenPart(s.nazwa, x, 0.08, z, 0.2)
    end
  end
  -- czy ktoś wpadł
  for p, g in pairs(G) do
    if g.biegnie and time() > (g.ochrona or 0) then
      local px, _, pz = getPlayerPosition(p)
      if px then
        if g.etap == 2 then
          for _, f in ipairs(WIATRAKI) do
            if wiatrakStan(f, t) == "on" and math.abs(px - f.x) < CELL / 2 + 0.3 and math.abs(pz - f.z) < CELL / 2 + 0.3 then
              zlapany(p, "wiatr")
              break
            end
          end
        elseif g.etap == 3 or g.etap == 5 then
          local widac = false
          local schowany = g.etap == 3 and string.sub(getSeat(p) or "", 1, 5) == "Kosz_"
          if g.etap == 3 and not schowany then
            for _, s in ipairs(STRAZNICY) do if widzi(s, t, px, pz) then widac = true end end
          elseif g.etap == 5 then
            for _, s in ipairs(SWIATLA) do
              local sx, sz = swiatloW(s, t)
              if distance(px, pz, sx, sz) < PROMIEN then widac = true end
            end
            if g.brama and pz < WOLNOSC_Z then koniec(p) end
          end
          if widac then
            g.czujnosc = g.czujnosc + (g.etap == 3 and 40 or 50)
            if cooldown("pik_" .. p, 0.6) then playSound(p, "pik") end
          else
            g.czujnosc = math.max(0, g.czujnosc - 12)
          end
          if g.czujnosc >= 100 then zlapany(p, "straz") end
        end
      end
    end
  end
end)

-- strażnik Zenek chodzi po korytarzu bloku C
local zenekLewo = false
every(10, function()
  zenekLewo = not zenekLewo
  npcWalk("Strażnik Zenek", OX1 + (zenekLewo and 24 or -22), NPC_Y, 16, 4.6)
end)

every(1, function()
  for p, g in pairs(G) do
    hud(p)
    if g.biegnie and cooldown("zapis_" .. p, 10) then saveData(p, "czas", math.floor(czasGry(g))) end
  end
end)

-- ---------------------------------------------------------------- gracze
onPlayerJoin(function(p)
  local g = {
    numer = math.random(1000, 9999), rekord = loadData(p, "rekord", 0), wtrakcie = loadData(p, "wtrakcie", false),
    etap = loadData(p, "etap", 1), czas0 = loadData(p, "czas", 0), biegnie = false, cyfry = {}, znal = {}, plakat = {}, kreski = {},
    pnr = {}, kable = { 0, 0, 0, 0 }, czujnosc = 0,
  }
  G[p] = g
  losuj(g)
  if g.wtrakcie then
    local c = cyfry(loadData(p, "cyfry", ""))
    if #c == 4 then g.cyfry = c end
    local z = loadData(p, "znal", "0000")
    for i = 1, 4 do g.znal[i] = string.sub(z, i, i) == "1" end
    local pl = cyfry(loadData(p, "plakat", ""))
    if #pl == 3 then g.plakat = pl end
    local kr = cyfry(loadData(p, "kreski", ""))
    if #kr == 3 then g.kreski = kr end
    g.zagadka = clamp(loadData(p, "zagadka", 1), 1, #ZAGADKI)
    local pr = loadData(p, "przedm", "")
    g.lyzka = string.find(pr, "L") ~= nil
    g.srub = string.find(pr, "S") ~= nil
    g.kableOk = string.find(pr, "K") ~= nil
    g.podp = loadData(p, "podp", 0)
    g.wpadki = loadData(p, "wpadki", 0)
  else
    g.etap = 1
    g.czas0 = 0
  end
  tryOn(p, "stripes")
  setSkybox("night", p)
  setLight(ETAPY[1].jasnosc, nil, p)
  showGui(p, "Hud")
  startEkran(p)
  hud(p)
end)

onPlayerLeave(function(p)
  local g = G[p]
  if g and g.biegnie then
    g.czas0 = czasGry(g)
    g.biegnie = false
    zapisz(p)
  end
  G[p] = nil
  toastDo[p] = nil
  for _, tab in ipairs({ napisy, elementy, cechy }) do
    for k in pairs(tab) do if string.sub(k, 1, #p + 1) == p .. "|" then tab[k] = nil end end
  end
end)

onPartClick(function(p, nazwa)
  local g = G[p]
  if not g then return end
  if not g.biegnie then startEkran(p) return end
  if ETAP_KLOCKA[nazwa] and ETAP_KLOCKA[nazwa] ~= g.etap then return end
  if nazwa == "Materac" then
    notatka(p, "Kartka spod materaca", "Ktoś tu siedział przede mną i zostawił wiadomość:\\n\\n„Kreski na ścianie liczą dni przy każdym znaczku.\\nKod szafki = liczby kresek, ułożone w kolejności z planu dnia.”\\n\\n- więzień nr 0001")
  elseif nazwa == "Plan dnia" then
    local linie = { "PLAN DNIA · BLOK C", "" }
    for i, k in ipairs(g.plakat) do linie[#linie + 1] = i .. ".  " .. ZNACZKI[k] .. "  " .. PLAN[ZNACZKI[k]] end
    notatka(p, "📋 Plan dnia", table.concat(linie, "\\n"), "BLOK C")
  elseif nazwa == "Kreski na ścianie" then
    local linie = { "Wydrapane w ścianie:", "" }
    for k = 1, 3 do
      local n = g.kreski[k]
      local s = ""
      for i = 1, n do s = s .. "|" if i % 5 == 0 and i < n then s = s .. "  " end end
      linie[#linie + 1] = ZNACZKI[k] .. "    " .. s
    end
    notatka(p, "✏ Kreski na ścianie", table.concat(linie, "\\n"), "DNI")
  elseif nazwa == "Szafka" then
    if g.lyzka then
      notatka(p, "Pusta szafka", "Łyżkę już masz. Na drzwiczkach od środka:\\n\\n„BRAMA - 1. cyfra: " .. g.cyfry[1] .. "”", "BRAMA")
    else
      klawiatura(p, "szafka")
    end
  elseif nazwa == "Kratka wentylacyjna" then
    if not g.lyzka then toast(p, "🔩 Kratka jest przykręcona. Czymś trzeba odkręcić śruby...") playSound(p, "blad") return end
    kratka(p, 2)
  elseif nazwa == "Śrubokręt" then
    if g.srub then return end
    g.srub = true
    g.znal[2] = true
    setVisibleFor(p, "Śrubokręt", false)
    playSound(p, "zdobycz")
    notatka(p, "🪛 Śrubokręt!", "Na rączce ktoś wyrył:\\n\\n„BRAMA - 2. cyfra: " .. g.cyfry[2] .. "”\\n\\nTeraz odkręcisz kratkę wyjściową.", "BRAMA")
    zapisz(p)
  elseif nazwa == "Kratka wyjściowa" then
    if not g.srub then toast(p, "🔩 Te śruby są za ciasne na palce. Potrzebny śrubokręt!") playSound(p, "blad") return end
    kratka(p, 3)
  elseif nazwa == "Karta dostępu" then
    if g.karta then return end
    g.karta = true
    g.znal[3] = true
    setVisibleFor(p, "Karta dostępu", false)
    playSound(p, "zdobycz")
    notatka(p, "💳 Karta dostępu", "Na odwrocie karty ktoś napisał długopisem:\\n\\n„BRAMA - 3. cyfra: " .. g.cyfry[3] .. "”\\n\\nDrzwi z czytnikiem są w prawym górnym rogu pralni.", "BRAMA")
  elseif nazwa == "Czytnik" then
    if not g.karta then toast(p, "🔴 Czytnik piszczy: brak karty!") playSound(p, "blad") return end
    if (g.wpadki3 or 0) == 0 then awardBadge(p, "Duch") end
    wejdz(p, 4)
  elseif nazwa == "Włącznik światła" then
    if g.swiatlo then return end
    g.swiatlo = true
    setLight(1, nil, p)
    playSound(p, "klik")
    toast(p, "💡 Światło! Teraz widać skrzynkę z kablami.")
  elseif nazwa == "Skrzynka z kablami" then
    if not g.swiatlo then toast(p, "🌑 Za ciemno, nic nie widać. Najpierw znajdź włącznik światła.") return end
    if g.kableOk then
      notatka(p, "⚡ Prąd płynie", "Na wyświetlaczu:\\n\\n„ALARM GOTOWY DO WYŁĄCZENIA\\nBRAMA - 4. cyfra: " .. g.cyfry[4] .. "”", "BRAMA")
    else
      kable(p)
    end
  elseif nazwa == "Dźwignia alarmu" then
    if not g.kableOk then toast(p, "⚡ Dźwignia nie działa - nie ma prądu. Podłącz kable!") playSound(p, "blad") return end
    playSound(p, "dzwignia")
    wejdz(p, 5)
  elseif nazwa == "Panel bramy" then
    if g.brama then toast(p, "🚪 Brama jest otwarta - uciekaj!") return end
    klawiatura(p, "brama")
  end
end)

onGuiClick(function(p, gui, b)
  local g = G[p]
  if not g then return end
  if gui == "Start" then
    if b == "Nowa" then nowaGra(p) elseif b == "Kontynuuj" and g.wtrakcie then dalej(p) end
  elseif gui == "Hud" then
    if b == "BtnPodpowiedz" then podpowiedz(p) elseif b == "BtnMenu" then pauza(p) end
  elseif gui == "Notatka" and b == "NotatkaZamknij" then
    hideGui(p, "Notatka")
  elseif gui == "Wolnosc" and b == "Znowu" then
    nowaGra(p)
  elseif gui == "Klawiatura" then
    if b == "KlawZamknij" then hideGui(p, "Klawiatura") return end
    local dl = g.klaw == "szafka" and 3 or 4
    if b == "KC" then
      g.wpis = ""
    elseif b == "KOK" then
      local dobry = g.klaw == "szafka" and kodSzafki(g) or napis(g.cyfry)
      if g.wpis == dobry then
        hideGui(p, "Klawiatura")
        playSound(p, "otwarte")
        if g.klaw == "szafka" then
          g.lyzka = true
          g.znal[1] = true
          zapisz(p)
          notatka(p, "🔓 Szafka otwarta!", "W środku leży 🥄 łyżka. Przyda się do śrub!\\n\\nNa drzwiczkach od środka ktoś wydrapał:\\n„BRAMA - 1. cyfra: " .. g.cyfry[1] .. "”", "BRAMA")
        else
          g.brama = true
          setVisibleFor(p, "Brama", false)
          plansza(p, "🚪 OTWARTE!", "Brama stoi otworem", "Biegnij na wolność - za bramę!", "#5cff8a")
        end
        return
      end
      g.wpis = ""
      playSound(p, "blad")
      txt(p, "Klawiatura", "KlawInfo", "❌ Zły kod! Spróbuj jeszcze raz.")
    elseif string.sub(b, 1, 1) == "K" and #g.wpis < dl then
      g.wpis = g.wpis .. string.sub(b, 2)
      playSound(p, "klik")
      txt(p, "Klawiatura", "KlawInfo", g.klaw == "szafka" and "Kod ukryty jest gdzieś w celi." or "Wpisz cyfry kodu bramy po kolei.")
    end
    ekran(p)
  elseif gui == "Kratka" then
    if b == "KratkaZamknij" then hideGui(p, "Kratka") return end
    local i = tonumber(string.sub(b, 6))
    if i and g.sruby and g.sruby[i] < 3 then
      g.sruby[i] = g.sruby[i] + 1
      playSound(p, "klik")
      cecha(p, "Kratka", "Sruba" .. i, "Rotation", g.sruby[i] * 120)
      if g.sruby[i] >= 3 then cecha(p, "Kratka", "Sruba" .. i, "Visible", false) end
      local ile = 0
      for k = 1, 4 do if g.sruby[k] >= 3 then ile = ile + 1 end end
      txt(p, "Kratka", "KratkaInfo", "Wykręcone śruby: " .. ile .. " / 4")
      if ile == 4 then
        hideGui(p, "Kratka")
        playSound(p, "zdobycz")
        local cel = g.kratkaCel
        after(0.3, function() if G[p] and G[p].biegnie then wejdz(p, cel) end end)
      end
    end
  elseif gui == "Kable" then
    if b == "KableZamknij" then hideGui(p, "Kable") return end
    local i = tonumber(string.sub(b, 6))
    if string.sub(b, 1, 5) == "Kabel" and i then
      g.kable[i] = g.kable[i] % 4 + 1
      playSound(p, "klik")
      txt(p, "Kable", "Kabel" .. i, "→ " .. g.kable[i])
    elseif b == "Polacz" then
      if g.blokada and time() < g.blokada then txt(p, "Kable", "KableInfo", "⏳ Iskry jeszcze lecą... chwila!") return end
      local uzyte = {}
      for k = 1, 4 do
        if g.kable[k] == 0 then txt(p, "Kable", "KableInfo", "Podłącz wszystkie 4 kable.") return end
        if uzyte[g.kable[k]] then txt(p, "Kable", "KableInfo", "Dwa kable nie mogą iść do jednego zacisku!") return end
        uzyte[g.kable[k]] = true
      end
      local z = ZAGADKI[g.zagadka]
      for k = 1, 4 do
        if g.kable[k] ~= z.perm[k] then
          g.bledyKabli = g.bledyKabli + 1
          g.blokada = time() + 2
          playSound(p, "iskry")
          txt(p, "Kable", "KableInfo", "⚡ Iskry! Coś jest źle. Sprawdź zasady.")
          return
        end
      end
      g.kableOk = true
      g.znal[4] = true
      if g.bledyKabli == 0 then awardBadge(p, "Elektryk") end
      zapisz(p)
      hideGui(p, "Kable")
      playSound(p, "otwarte")
      notatka(p, "⚡ Prąd płynie!", "Na wyświetlaczu pojawił się napis:\\n\\n„ALARM GOTOWY DO WYŁĄCZENIA\\nBRAMA - 4. cyfra: " .. g.cyfry[4] .. "”\\n\\nPociągnij czerwoną dźwignię.", "BRAMA")
    end
  end
end)

onChat(function(p, m)
  if m == "/menu" and G[p] then pauza(p) end
end)
`;
}

// ---------------------------------------------------------------- świat

const badge = (name: string, icon: string, description: string, reward: number): BadgeDef => ({ id: "peb-" + name, name, icon, description, trigger: "script", reward });

const SOUNDS: WorldSound[] = [
  { id: "pe-muzyka", name: "Baza", url: "/music/kosmiczna-baza.mp3", volume: 0.22 },
  { id: "pe-klik", name: "klik", volume: 0.4, url: synth([[1760, 0.03, 0.35, "square"]]) },
  { id: "pe-pik", name: "pik", volume: 0.45, url: synth([[1175, 0.07, 0.45, "square"]]) },
  { id: "pe-blad", name: "blad", volume: 0.5, url: synth([[196, 0.12, 0.5, "square"], [147, 0.2, 0.5, "square"]]) },
  { id: "pe-papier", name: "papier", volume: 0.3, url: synth([[2400, 0.03, 0.15, "noise"], [1800, 0.04, 0.1, "noise"]]) },
  { id: "pe-zdobycz", name: "zdobycz", volume: 0.55, url: synth([[784, 0.07, 0.5], [1047, 0.07, 0.5], [1319, 0.16, 0.5]]) },
  { id: "pe-otwarte", name: "otwarte", volume: 0.55, url: synth([[523, 0.08, 0.5], [784, 0.08, 0.5], [1047, 0.2, 0.5]]) },
  { id: "pe-alarm", name: "alarm", volume: 0.55, url: synth([[880, 0.18, 0.5, "square"], [587, 0.18, 0.5, "square"], [880, 0.18, 0.5, "square"], [587, 0.18, 0.5, "square"]]) },
  { id: "pe-wiatr", name: "wiatr", volume: 0.45, url: synth([[180, 0.25, 0.4, "noise"], [120, 0.35, 0.3, "noise"]]) },
  { id: "pe-iskry", name: "iskry", volume: 0.45, url: synth([[3000, 0.03, 0.4, "square"], [2200, 0.03, 0.4, "square"], [3400, 0.05, 0.4, "square"]]) },
  { id: "pe-etap", name: "etap", volume: 0.5, url: synth([[392, 0.1, 0.5, "sine"], [523, 0.1, 0.5, "sine"], [659, 0.22, 0.5, "sine"]]) },
  { id: "pe-dzwignia", name: "dzwignia", volume: 0.5, url: synth([[110, 0.12, 0.6, "square"], [82, 0.2, 0.6, "square"]]) },
  { id: "pe-wygrana", name: "wygrana", volume: 0.65, url: synth([[523, 0.12, 0.6], [659, 0.12, 0.6], [784, 0.12, 0.6], [1047, 0.4, 0.6]]) },
];

function characters(): CharacterDef[] {
  return [
    {
      id: "pe-straznik", name: "Strażnik",
      look: { ...DEFAULT_AVATAR, head: "#e0ac69", arms: "#e0ac69", torso: "#22324a", legs: "#1b2433", hat: "police", shirt: "tshirt-black", pants: "black-pants", face: "af-grumpy", hair: "hair-buzz", hairColor: "#3b2314" },
      scale: 1, accessories: [],
    },
  ];
}

export function demoPrisonEscape(): WorldData {
  const w = emptyWorld();
  return {
    ...w,
    parts: buildParts(),
    scripts: [{ id: "pe-gra", name: "Ucieczka", type: "lua", enabled: true, source: gameScript() }],
    guis: [hudGui(), startGui(), noteGui(), keypadGui(), grateGui(), wiresGui(), titleCardGui(), freedomGui()],
    characters: characters(),
    skyColor: "#0b1330",
    skybox: "night",
    atmosphere: { hour: 23, cycle: 0 },
    gravity: 196.2,
    tools: [],
    pvp: false,
    genre: "puzzle",
    sounds: SOUNDS,
    music: "Baza",
    badges: [
      welcomeBadge(),
      badge("Pierwszy krok", "🥄", "Wydostań się z celi", 5),
      badge("Duch", "👻", "Przejdź pralnię tak, żeby nikt Cię nie złapał", 15),
      badge("Elektryk", "⚡", "Podłącz kable dobrze za pierwszym razem", 15),
      badge("Wolność!", "🔓", "Ucieknij z więzienia", 30),
      badge("Błyskawica", "⏱", "Ucieknij w mniej niż 10 minut", 40),
      badge("Bez podpowiedzi", "🧠", "Ucieknij bez żadnej podpowiedzi", 40),
    ],
  };
}
