// ✈ Symulator Latania - szkoła pilotów w klockowym świecie.
//  - Lekcja krok po kroku: gaz, rozbieg, start, wznoszenie, lot poziomy, zakręty, obręcze, podejście,
//    lądowanie i hamowanie. Każdy krok ma instrukcję, postęp i wskazówkę kierunku; rozbicie nie kasuje postępu.
//  - Po lekcji (licencja pilota): wyścig obręczy na czas, 8 gwiazd do odszukania i lądowanie na wyspie,
//    a do tego wolny lot. Postęp (licencja, gwiazdy, rekordy) się zapisuje.
// Samolot to pojazd silnika "plane" (shared/flight.ts) - przyrządy i sterowanie dotykowe dokłada silnik.
// Mapa jest budowana z kodu, zasady gry są w skryptach Lua.
import { TerrainGrid } from "../terrain.ts";
import type { GuiDef, GuiEl } from "../gui.ts";
import type { BadgeDef, Part, WorldData, WorldScript, WorldSound } from "../types.ts";
import { emptyWorld, welcomeBadge } from "../world.ts";
import { synth } from "./candyTycoon.ts";

// ---------- teren ----------

function rng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ss = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const dist = (x: number, z: number, cx: number, cz: number) => Math.hypot(x - cx, z - cz);

/** poziom trawy lotniska i wierzch pasa startowego */
export const GROUND = 4;
export const RUNWAY_TOP = 4.3;
const N = 256, CELL = 14, CX = 0, CZ = 100;
export const PEAK = { x: -620, z: -380 };
export const LAKE = { x: -720, z: 620 };
export const ISLAND = { x: -720, z: 620, rx: 60, rz: 125 };
const WATER = 1.5;
export const CASTLE = { x: -380, z: -1050 };
export const MILLS = { x: 820, z: 150 };
export const VILLAGE = { x: -330, z: 1380 };
const LIGHT = { x: -770, z: 560 };
/** pas na wyspie (wzdłuż osi z) */
export const ISLAND_STRIP = { x: -720, z: 620, w: 26, len: 190, top: 6.3 };

/** odległość punktu od prostokąta (0 w środku) */
const rectDist = (x: number, z: number, x0: number, x1: number, z0: number, z1: number) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));

function rawHeight(x: number, z: number) {
  const hills = 14 * Math.sin(x * 0.0045 + 0.7) * Math.cos(z * 0.0052 - 0.3) + 8 * Math.sin((x + 2 * z) * 0.0031) + 5 * Math.sin(x * 0.011) * Math.sin(z * 0.013);
  let h = 16 + hills;
  // góry na północy (z coraz wyższe w stronę krawędzi)
  h += ss(-1480, -1640, z) * (150 + 50 * Math.sin(x * 0.01) + 35 * Math.sin(x * 0.023 + 1));
  // Orla Góra - samotny szczyt z gwiazdą na czubku
  h += 200 * Math.exp(-((dist(x, z, PEAK.x, PEAK.z) / 130) ** 2));
  // wzgórze z ruinami zamku i wzgórza z wiatrakami
  h += 50 * Math.exp(-((dist(x, z, CASTLE.x, CASTLE.z) / 110) ** 2));
  h += 30 * Math.exp(-((dist(x, z, MILLS.x, MILLS.z) / 160) ** 2));
  // krawędź świata: wysokie góry dookoła
  h += (Math.max(0, Math.abs(x) - 1450) + Math.max(0, z - 1680)) * 0.9;
  // jezioro z wyspą
  const dl = dist(x, z, LAKE.x, LAKE.z);
  h = lerp(h, -10, ss(250, 190, dl));
  const e = Math.hypot((x - ISLAND.x) / ISLAND.rx, (z - ISLAND.z) / ISLAND.rz);
  h = lerp(h, 6, ss(1.15, 0.85, e));
  if (dl > 250) h = Math.max(h, 3);
  // lotnisko: równa trawa, a od południa płaskie podejście do lądowania
  h = lerp(h, GROUND, ss(130, 0, rectDist(x, z, -150, 260, -560, 560)));
  h = lerp(h, Math.min(h, 8), ss(110, 0, rectDist(x, z, -140, 140, 560, 1300)));
  return h;
}
export const terrainHeight = rawHeight;

function buildTerrain() {
  const g = new TerrainGrid(N, CELL, CX, CZ);
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) g.h[j * (N + 1) + i] = rawHeight(g.x0 + i * CELL, g.z0 + j * CELL);
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const h = (g.hAt(i, j) + g.hAt(i + 1, j) + g.hAt(i, j + 1) + g.hAt(i + 1, j + 1)) / 4;
      const x = g.x0 + (i + 0.5) * CELL, z = g.z0 + (j + 0.5) * CELL;
      const slope = Math.max(Math.abs(g.hAt(i + 1, j) - g.hAt(i, j)), Math.abs(g.hAt(i, j + 1) - g.hAt(i, j))) / CELL;
      const dl = dist(x, z, LAKE.x, LAKE.z);
      let m = 0;
      if (h > 175) m = 3;
      else if (h > 105 || slope > 0.9) m = 2;
      else if (dl < 275 && h < 4.5) m = 1;
      g.m[j * N + i] = m;
      if (dl < 250 && h < WATER) g.w[j * N + i] = WATER;
    }
  return g;
}

// ---------- trasy: obręcze lekcji, bramki podejścia, wyścig, gwiazdy ----------

export interface Ring {
  x: number; y: number; z: number;
  /** kierunek lotu przez obręcz (jak heading samolotu) */
  h: number;
  /** połowa szerokości i wysokości otworu */
  w: number; hh: number;
}

const headingOf = (dx: number, dz: number) => Math.atan2(-dx, -dz);

function course(pts: [number, number, number][], w: number, hh: number, before: [number, number], after: [number, number], absolute = false): Ring[] {
  return pts.map(([x, z, agl], i) => {
    const prev = i > 0 ? pts[i - 1] : before;
    const next = i < pts.length - 1 ? pts[i + 1] : after;
    const h = headingOf(next[0] - prev[0], next[1] - prev[1]);
    const y = absolute ? agl : Math.max(rawHeight(x, z), GROUND) + agl;
    return { x, y: Math.round(y * 10) / 10, z, h, w, hh };
  });
}

/** duży krąg: po zakrętach lekcji obręcze prowadzą na wschód, potem na południe i nad podejście do pasa */
export const LESSON_RINGS = course(
  [[330, -1290, 95], [760, -1080, 100], [930, -560, 100], [780, 60, 90], [520, 760, 80], [180, 1300, 70]],
  17, 13, [60, -1200], [0, 1100],
);
/** bramki podejścia: prosto na pas, coraz niżej */
export const APPROACH_GATES: Ring[] = [
  { x: 0, y: RUNWAY_TOP + 50, z: 950, h: 0, w: 26, hh: 18 },
  { x: 0, y: RUNWAY_TOP + 26, z: 680, h: 0, w: 26, hh: 15 },
];
/** wyścig: dookoła Orlej Góry, nisko nad jeziorem i z powrotem na lotnisko */
export const RACE_RINGS = course(
  [[0, -260, 45], [-200, -700, 60], [-560, -860, 70], [-950, -560, 70], [-980, -60, 55], [-900, 420, 30], [-560, 880, 35], [-250, 1050, 50], [0, 650, 30]],
  13, 11, [0, 300], [0, 300],
);
/** pas startowy (prostokąt do sprawdzania lądowania) */
export const RUNWAY = { x: 0, z: 0, w: 60, len: 820 };

export const STARS: { name: string; x: number; y: number; z: number }[] = [
  { name: "Szczyt Orlej Góry", x: PEAK.x, y: rawHeight(PEAK.x, PEAK.z) + 30, z: PEAK.z },
  { name: "Latarnia na wyspie", x: LIGHT.x, y: 75, z: LIGHT.z },
  { name: "Wiatraki", x: MILLS.x, y: rawHeight(MILLS.x, MILLS.z) + 60, z: MILLS.z },
  { name: "Ruiny zamku", x: CASTLE.x, y: rawHeight(CASTLE.x, CASTLE.z) + 48, z: CASTLE.z },
  { name: "Balon", x: 200, y: 190, z: 700 },
  { name: "Wieża kontroli lotów", x: 120, y: RUNWAY_TOP + 58, z: 150 },
  { name: "Przełęcz", x: 300, y: rawHeight(300, -1500) + 40, z: -1500 },
  { name: "Wioska", x: VILLAGE.x, y: rawHeight(VILLAGE.x, VILLAGE.z) + 45, z: VILLAGE.z },
].map((s) => ({ ...s, y: Math.round(s.y) }));

/** miejsca startowe samolotów (rząd na początku pasa, nosem na północ) */
export const PLANE_SLOTS = [-50, -30, -10, 10, 30, 50].map((x) => ({ x, z: 380 }));

// ---------- klocki ----------

type Opts = Partial<Part>;

function buildWorld() {
  const parts: Part[] = [];
  let id = 0;
  const P = (o: Opts): Part => {
    const p: Part = { id: "fs" + id++, name: "Klocek", shape: "box", kind: "normal", x: 0, y: 0, z: 0, sx: 1, sy: 1, sz: 1, ry: 0, color: "#cccccc", transparency: 0, collide: true, material: "plastic", ...o };
    parts.push(p);
    return p;
  };
  const R = rng(1903);
  const G = GROUND, T = RUNWAY_TOP;

  // ----- pas startowy -----
  P({ name: "Pas startowy", x: 0, y: T - 0.15, z: 0, sx: RUNWAY.w, sy: 0.3, sz: RUNWAY.len, color: "#3a3d44", texture: "concrete", locked: true });
  P({ name: "Płyta startowa", x: 0, y: T - 0.15, z: 395, sx: 130, sy: 0.3, sz: 50, color: "#8d939c", texture: "concrete", locked: true });
  for (let z = -370; z <= 330; z += 40) P({ name: "Linia", x: 0, y: T + 0.01, z, sx: 1, sy: 0.02, sz: 18, color: "#f4f4f4", collide: false });
  for (const end of [-1, 1])
    for (let k = 0; k < 6; k++) {
      const off = 5 + k * 4;
      for (const s of [-1, 1]) P({ name: "Pasy progu", x: s * off, y: T + 0.01, z: end * 385, sx: 2.2, sy: 0.02, sz: 26, color: "#f4f4f4", collide: false });
    }
  for (const s of [-1, 1]) {
    P({ name: "Strefa przyziemienia", x: s * 9, y: T + 0.01, z: 250, sx: 5, sy: 0.02, sz: 40, color: "#f4f4f4", collide: false });
    P({ name: "Krawędź pasa", x: s * 29.2, y: T + 0.01, z: 0, sx: 0.8, sy: 0.02, sz: RUNWAY.len, color: "#f4f4f4", collide: false });
  }
  // światła pasa: białe po bokach, zielone na początku, czerwone na końcu
  for (let z = -400; z <= 400; z += 50)
    for (const s of [-1, 1]) P({ name: "Światło pasa", x: s * 31.5, y: T + 0.3, z, sx: 0.8, sy: 0.6, sz: 0.8, color: z === 400 ? "#3dff7a" : z === -400 ? "#ff3d3d" : "#fff6d0", material: "neon", collide: false });
  // strzałki "start" na płycie
  for (const s of PLANE_SLOTS) P({ name: "Strzałka", shape: "wedge", x: s.x, y: T + 0.06, z: s.z - 14, sx: 4, sy: 0.12, sz: 5, color: "#ffd23f", collide: false });

  // ----- płyta postojowa, budynki lotniska -----
  P({ name: "Płyta postojowa", x: 165, y: G + 0.15, z: 30, sx: 170, sy: 0.3, sz: 330, color: "#9aa0a8", texture: "concrete", locked: true });
  P({ name: "Droga kołowania", x: 62, y: G + 0.15, z: 260, sx: 44, sy: 0.3, sz: 30, color: "#3a3d44", texture: "concrete" });
  // hangar
  const hx = 190, hz = -70;
  P({ name: "Hangar", x: hx, y: G + 12, z: hz, sx: 52, sy: 24, sz: 70, color: "#c8ccd2", texture: "metal" });
  P({ name: "Brama hangaru", x: hx - 26.2, y: G + 9, z: hz, sx: 0.6, sy: 18, sz: 54, color: "#3b4656", texture: "metal" });
  P({ name: "Dach hangaru", shape: "wedge", x: hx + 13, y: G + 28, z: hz, sx: 70, sy: 8, sz: 26, ry: 90, color: "#7d8794" });
  P({ name: "Dach hangaru", shape: "wedge", x: hx - 13, y: G + 28, z: hz, sx: 70, sy: 8, sz: 26, ry: -90, color: "#7d8794" });
  P({ name: "Napis hangaru", x: hx - 26.6, y: G + 21, z: hz, sx: 0.3, sy: 3, sz: 30, color: "#ff8f1f", material: "neon", collide: false, label: "HANGAR" });
  // szkoła pilotów (tu pojawiają się gracze)
  const sx0 = 200, sz0 = 95;
  P({ name: "Szkoła pilotów", x: sx0, y: G + 8, z: sz0, sx: 34, sy: 16, sz: 46, color: "#eef1f5", texture: "concrete" });
  P({ name: "Okna", x: sx0 - 17.2, y: G + 11, z: sz0, sx: 0.4, sy: 4, sz: 40, color: "#5fc4ff", material: "glass", transparency: 0.2, collide: false });
  P({ name: "Okna", x: sx0 - 17.2, y: G + 5, z: sz0 + 8, sx: 0.4, sy: 3.2, sz: 22, color: "#5fc4ff", material: "glass", transparency: 0.2, collide: false });
  P({ name: "Drzwi", x: sx0 - 17.2, y: G + 3, z: sz0 - 12, sx: 0.4, sy: 6, sz: 6, color: "#2d3e55", collide: false });
  P({ name: "Daszek", x: sx0 - 20, y: G + 7, z: sz0 - 12, sx: 6, sy: 0.5, sz: 10, color: "#3ba8ff" });
  P({ name: "Szyld", x: sx0 - 17.6, y: G + 17.5, z: sz0, sx: 0.5, sy: 3.5, sz: 30, color: "#3ba8ff", material: "neon", collide: false, label: "✈ SZKOŁA PILOTÓW" });
  P({ name: "Dach szkoły", x: sx0, y: G + 16.3, z: sz0, sx: 35, sy: 0.6, sz: 47, color: "#4b5563" });
  P({ name: "Spawn", kind: "spawn", x: sx0 - 30, y: G + 0.4, z: sz0 - 12, sx: 10, sy: 0.4, sz: 10, color: "#3ba8ff", material: "neon" });
  // wieża kontroli lotów
  const tx = 120, tz = 150;
  P({ name: "Wieża", shape: "cylinder", x: tx, y: G + 18, z: tz, sx: 9, sy: 36, sz: 9, color: "#e9edf2", texture: "concrete" });
  P({ name: "Kabina wieży", x: tx, y: G + 39.5, z: tz, sx: 15, sy: 7, sz: 15, color: "#7fd3ff", material: "glass", transparency: 0.25 });
  P({ name: "Dach wieży", x: tx, y: G + 43.4, z: tz, sx: 17, sy: 0.8, sz: 17, color: "#394150" });
  P({ name: "Antena", x: tx, y: G + 47, z: tz, sx: 0.5, sy: 6.5, sz: 0.5, color: "#cfd6de", collide: false });
  P({ name: "Lampa antenowa", shape: "sphere", x: tx, y: G + 50.6, z: tz, sx: 1.2, sy: 1.2, sz: 1.2, color: "#ff3d3d", material: "neon", collide: false });
  // rękaw wiatrowy
  P({ name: "Maszt", x: 48, y: G + 5, z: -250, sx: 0.4, sy: 10, sz: 0.4, color: "#d8dde3" });
  for (let k = 0; k < 4; k++) P({ name: "Rękaw wiatrowy", shape: "cylinder", x: 48 - 1.2 - k * 1.3, y: G + 9.4 - k * 0.15, z: -250, sx: 2 - k * 0.3, sy: 1.3, sz: 2 - k * 0.3, rz: 90, color: k % 2 ? "#ffffff" : "#ff7a1a", collide: false });
  // cysterna z paliwem i pachołki
  P({ name: "Cysterna", x: 110, y: G + 2.6, z: -10, sx: 4, sy: 3, sz: 7, color: "#e74c3c" });
  P({ name: "Cysterna", shape: "cylinder", x: 110, y: G + 3, z: -18, sx: 4, sy: 9, sz: 4, rx: 90, color: "#f4f4f4", texture: "metal" });
  for (const [x, z] of [[85, -100], [85, -60], [85, -20], [85, 20]]) P({ name: "Pachołek", shape: "cylinder", x, y: G + 0.9, z, sx: 1, sy: 1.6, sz: 1, color: "#ff7a1a" });

  // ----- samoloty do latania -----
  const SCHEMES = [
    ["#e63946", "#ffffff"], ["#1d6fd6", "#ffd23f"], ["#2a9d55", "#ffffff"],
    ["#ff8f1f", "#22314a"], ["#8e44ad", "#ffffff"], ["#17a2b8", "#ffffff"],
  ];
  PLANE_SLOTS.forEach((s, i) => plane(P, i + 1, s.x, T, s.z, SCHEMES[i][0], SCHEMES[i][1]));

  // ----- obręcze i bramki -----
  for (const [i, r] of LESSON_RINGS.entries()) ring(P, "Lekcja_Obrecz_" + (i + 1), "Lekcja_Swiatlo_" + (i + 1), r, "#ffffff", "#39ff88");
  for (const [i, r] of APPROACH_GATES.entries()) ring(P, "Bramka_" + (i + 1), "Bramka_Swiatlo_" + (i + 1), r, "#ffe08a", "#39ff88");
  for (const [i, r] of RACE_RINGS.entries()) ring(P, "Wyscig_Obrecz_" + (i + 1), "Wyscig_Swiatlo_" + (i + 1), r, "#ff9f43", "#fff35c");
  for (const [i, s] of STARS.entries()) {
    P({ name: "Gwiazda_" + (i + 1), x: s.x, y: s.y, z: s.z, sx: 6, sy: 6, sz: 6, ry: 45, color: "#ffd700", material: "neon", collide: false, spin: true, emitter: "magic" });
  }

  // ----- wyspa: pas, latarnia, pomost -----
  const S = ISLAND_STRIP;
  P({ name: "Pas na wyspie", x: S.x, y: S.top - 0.15, z: S.z, sx: S.w, sy: 0.3, sz: S.len, color: "#3a3d44", texture: "concrete" });
  for (let z = S.z - 80; z <= S.z + 80; z += 32) P({ name: "Linia", x: S.x, y: S.top + 0.01, z, sx: 0.8, sy: 0.02, sz: 14, color: "#f4f4f4", collide: false });
  for (const end of [-1, 1]) for (const s of [-1, 1]) P({ name: "Światło pasa", x: S.x + s * 14, y: S.top + 0.3, z: S.z + end * 94, sx: 0.8, sy: 0.6, sz: 0.8, color: "#3dff7a", material: "neon", collide: false });
  const lx = LIGHT.x, lz = LIGHT.z;
  for (let k = 0; k < 7; k++) P({ name: "Latarnia", shape: "cylinder", x: lx, y: 6 + 3 + k * 6, z: lz, sx: 7 - k * 0.4, sy: 6, sz: 7 - k * 0.4, color: k % 2 ? "#ffffff" : "#e63946" });
  P({ name: "Światło latarni", shape: "cylinder", x: lx, y: 6 + 45, z: lz, sx: 4.4, sy: 4, sz: 4.4, color: "#fff4a3", material: "neon", collide: false, light: { color: "#fff4a3", range: 60, brightness: 1.5 } });
  P({ name: "Dach latarni", shape: "cylinder", x: lx, y: 6 + 48, z: lz, sx: 5.4, sy: 2, sz: 5.4, color: "#2b2f36" });

  // ----- ruiny zamku na wzgórzu -----
  const cx = CASTLE.x, cz = CASTLE.z, cg = rawHeight(cx, cz);
  for (const [dx, dz] of [[-18, -18], [18, -18], [-18, 18], [18, 18]]) P({ name: "Baszta", shape: "cylinder", x: cx + dx, y: cg + 9, z: cz + dz, sx: 8, sy: 22, sz: 8, color: "#8b8f97", texture: "stone" });
  for (const [dx, dz, w, d] of [[0, -18, 30, 3], [0, 18, 30, 3], [-18, 0, 3, 30], [18, 4, 3, 22]]) P({ name: "Mur", x: cx + dx, y: cg + 5, z: cz + dz, sx: w, sy: 12, sz: d, color: "#9aa0a8", texture: "stone" });
  P({ name: "Flaga", x: cx - 18, y: cg + 24, z: cz - 18, sx: 0.3, sy: 6, sz: 0.3, color: "#5b3a1e", collide: false });
  P({ name: "Flaga", x: cx - 16.5, y: cg + 26, z: cz - 18, sx: 3, sy: 2, sz: 0.2, color: "#e63946", collide: false });

  // ----- wiatraki -----
  for (const [wx, wz] of [[-80, -90], [-20, 20], [40, 130], [-30, 210]].map(([a, b]) => [MILLS.x + a, MILLS.z + b])) {
    const g = rawHeight(wx, wz);
    P({ name: "Wiatrak", x: wx, y: g + 14, z: wz, sx: 2.2, sy: 28, sz: 2.2, color: "#f2f4f7" });
    P({ name: "Gondola", x: wx, y: g + 28.5, z: wz - 1, sx: 2.6, sy: 2.6, sz: 4.5, color: "#e1e5ea" });
    for (const a of [0, 120, 240]) P({ name: "Śmigło wiatraka", x: wx, y: g + 28.5, z: wz - 3.4, sx: 1.2, sy: 18, sz: 0.4, rz: a, color: "#ffffff", collide: false });
  }

  // ----- balony na ogrzane powietrze -----
  for (const [bx, by, bz, c1, c2] of [[200, 150, 700, "#ff5d8f", "#ffd23f"], [-300, 180, -200, "#3ba8ff", "#ffffff"], [420, 160, -600, "#7bd389", "#ff9f43"]] as [number, number, number, string, string][]) {
    P({ name: "Balon", shape: "sphere", x: bx, y: by, z: bz, sx: 22, sy: 26, sz: 22, color: c1, collide: false });
    P({ name: "Balon pas", shape: "cylinder", x: bx, y: by, z: bz, sx: 22.4, sy: 5, sz: 22.4, color: c2, collide: false });
    P({ name: "Kosz balonu", x: bx, y: by - 18, z: bz, sx: 4, sy: 3, sz: 4, color: "#8b5a2b", texture: "planks", collide: false });
    for (const [dx, dz] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) P({ name: "Lina", x: bx + dx, y: by - 12.5, z: bz + dz, sx: 0.2, sy: 8, sz: 0.2, color: "#4a3b2a", collide: false });
  }

  // ----- wioska na południu -----
  for (let k = 0; k < 7; k++) {
    const hx2 = VILLAGE.x - 48 + (k % 4) * 32 + (k > 3 ? 14 : 0), hz2 = VILLAGE.z - 20 + (k > 3 ? 40 : 0);
    const g = rawHeight(hx2, hz2);
    const cols = ["#f2d6a2", "#e8b4a0", "#cfe3f2", "#f6f1e7"];
    P({ name: "Dom", x: hx2, y: g + 4, z: hz2, sx: 12, sy: 8, sz: 10, color: cols[k % 4], texture: "planks" });
    P({ name: "Dach", shape: "wedge", x: hx2, y: g + 10.5, z: hz2 - 2.6, sx: 13, sy: 5, sz: 5.4, color: "#b5452f" });
    P({ name: "Dach", shape: "wedge", x: hx2, y: g + 10.5, z: hz2 + 2.6, sx: 13, sy: 5, sz: 5.4, ry: 180, color: "#b5452f" });
  }

  // ----- klockowe drzewa (z dala od pasa, podejścia i jeziora) -----
  let trees = 0;
  for (let tries = 0; trees < 260 && tries < 6000; tries++) {
    const x = -1420 + R() * 2840, z = -1350 + R() * 2950;
    if (rectDist(x, z, -170, 280, -580, 580) < 30 || rectDist(x, z, -160, 160, 560, 1300) < 10) continue;
    if (dist(x, z, LAKE.x, LAKE.z) < 270 || dist(x, z, CASTLE.x, CASTLE.z) < 45 || dist(x, z, VILLAGE.x, VILLAGE.z) < 90) continue;
    const g = rawHeight(x, z);
    if (g > 95 || g < 3.5) continue;
    // drzewa rosną w kępach
    const s = 0.8 + R() * 0.7;
    const green = ["#3f8f3c", "#4aa044", "#2f7a35", "#5aaa48"][trees % 4];
    P({ name: "Drzewo", x, y: g + 2.5 * s, z, sx: 1.4 * s, sy: 5 * s, sz: 1.4 * s, color: "#6b4a2b", collide: false });
    P({ name: "Liście", x, y: g + 6.5 * s, z, sx: 6 * s, sy: 5 * s, sz: 6 * s, ry: R() * 90, color: green, collide: false });
    P({ name: "Liście", x, y: g + 9.8 * s, z, sx: 3.6 * s, sy: 2.6 * s, sz: 3.6 * s, ry: R() * 90, color: green, collide: false });
    trees++;
  }
  return parts;
}

/** klockowy samolot (nos w stronę -z); grupa "samolot_N", fotel "Fotel N" (pojazd "plane") */
function plane(P: (o: Opts) => Part, n: number, x: number, g: number, z: number, main: string, accent: string) {
  const group = "samolot_" + n;
  const B = (o: Opts) => P({ name: "Samolot " + n, group, collide: false, ...o, x: x + (o.x ?? 0), y: g + (o.y ?? 0), z: z + (o.z ?? 0) });
  B({ y: 2.4, z: 0.8, sx: 2.8, sy: 2.4, sz: 11, color: main });
  B({ y: 2.3, z: -5.2, sx: 2.6, sy: 2.2, sz: 1.6, color: accent });
  B({ y: 2.3, z: -6.15, sx: 2.2, sy: 1.9, sz: 0.3, color: "#2b2f36" });
  B({ shape: "sphere", y: 2.3, z: -6.6, sx: 1.1, sy: 1.1, sz: 1.1, color: "#f4f4f4" });
  B({ y: 2.3, z: -6.9, sx: 0.35, sy: 5.4, sz: 0.2, color: "#22262c" });
  B({ y: 2.3, z: -6.9, sx: 5.4, sy: 0.35, sz: 0.2, color: "#22262c" });
  B({ shape: "cylinder", y: 2.3, z: -7.0, sx: 5.6, sy: 0.08, sz: 5.6, rx: 90, color: "#e9edf2", transparency: 0.78 });
  // skrzydła (dolnopłat) z paskami i światłami pozycyjnymi: lewe (+x) czerwone, prawe (-x) zielone
  B({ y: 1.7, z: -0.6, sx: 18, sy: 0.45, sz: 3.2, color: "#f7f7f2" });
  for (const s of [-1, 1]) B({ y: 1.96, z: -0.6, x: s * 6.2, sx: 2.6, sy: 0.05, sz: 3.25, color: main });
  B({ y: 1.7, z: -0.6, x: 9.15, sx: 0.5, sy: 0.55, sz: 1.2, color: "#ff3d3d", material: "neon" });
  B({ y: 1.7, z: -0.6, x: -9.15, sx: 0.5, sy: 0.55, sz: 1.2, color: "#3dff7a", material: "neon" });
  // kabina: fotel pilota, szyba, zagłówek
  P({ name: "Fotel " + n, group, kind: "seat", vehicle: "plane", x, y: g + 2.2, z: z + 0.8, sx: 1.6, sy: 0.4, sz: 1.6, color: "#2b2f36", collide: false });
  B({ y: 4.05, z: -1.0, sx: 2.5, sy: 1.1, sz: 0.25, rx: -35, color: "#bfe6ff", material: "glass", transparency: 0.35 });
  B({ y: 3.75, z: 2.6, sx: 2.6, sy: 0.9, sz: 1.4, color: accent });
  // ogon
  B({ y: 2.7, z: 7.4, sx: 1.8, sy: 1.6, sz: 3, color: main });
  B({ y: 3.0, z: 8.6, sx: 7, sy: 0.35, sz: 2, color: "#f7f7f2" });
  B({ y: 4.6, z: 8.7, sx: 0.35, sy: 3.2, sz: 2, color: accent });
  // podwozie
  for (const s of [-1, 1]) {
    B({ shape: "cylinder", x: s * 1.8, y: 0.7, z: -1.4, sx: 1.4, sy: 0.6, sz: 1.4, rz: 90, color: "#1d1f23" });
    B({ x: s * 1.55, y: 1.35, z: -1.4, sx: 0.3, sy: 1.1, sz: 0.3, color: "#9aa3ad" });
  }
  B({ shape: "cylinder", y: 0.45, z: 7.9, sx: 0.9, sy: 0.4, sz: 0.9, rz: 90, color: "#1d1f23" });
}

/** kwadratowa obręcz (4 belki) i jej podświetlenie (trochę większe, widoczne tylko dla gracza, który do niej leci) */
function ring(P: (o: Opts) => Part, name: string, glow: string, r: Ring, color: string, glowColor: string) {
  const c = Math.cos(r.h), s = Math.sin(r.h);
  const ry = (r.h * 180) / Math.PI;
  const at = (lx: number, ly: number) => ({ x: r.x + lx * c, y: r.y + ly, z: r.z - lx * s });
  const bars = (nm: string, t: number, col: string, mat: Part["material"]) => {
    for (const sy of [-1, 1]) P({ name: nm, ...at(0, sy * (r.hh + t / 2)), sx: 2 * r.w + 2 * t, sy: t, sz: t, ry, color: col, material: mat, collide: false });
    for (const sx of [-1, 1]) P({ name: nm, ...at(sx * (r.w + t / 2), 0), sx: t, sy: 2 * r.hh, sz: t, ry, color: col, material: mat, collide: false });
  };
  bars(name, 2.2, color, "neon");
  bars(glow, 2.8, glowColor, "neon");
}

// ---------- skrypty ----------

const n1 = (v: number) => String(Math.round(v * 10) / 10);
const n3 = (v: number) => String(Math.round(v * 1000) / 1000);
const ringLua = (r: Ring) => `{ x = ${n1(r.x)}, y = ${n1(r.y)}, z = ${n1(r.z)}, h = ${n3(r.h)}, w = ${n1(r.w)}, hh = ${n1(r.hh)} }`;

function trasyScript() {
  return `-- Trasy (moduł): położenie obręczy, bramek, gwiazd i pasów. Wygenerowane razem z mapą.
local T = {}
T.fotele = { ${PLANE_SLOTS.map((_, i) => `"Fotel ${i + 1}"`).join(", ")} }
T.obrecze = {
  ${LESSON_RINGS.map(ringLua).join(",\n  ")}
}
T.bramki = {
  ${APPROACH_GATES.map(ringLua).join(",\n  ")}
}
T.wyscig = {
  ${RACE_RINGS.map(ringLua).join(",\n  ")}
}
T.gwiazdy = {
  ${STARS.map((s) => `{ nazwa = "${s.name}", x = ${s.x}, y = ${s.y}, z = ${s.z} }`).join(",\n  ")}
}
-- pas lotniska (z płytą startową) i pas na wyspie: środek i połowy wymiarów
T.pas = { x = 0, z = 0, w = 70, d = 430, y = ${RUNWAY_TOP} }
T.przyziemienie = { x = 0, y = ${RUNWAY_TOP}, z = 250 }
T.wyspa = { x = ${ISLAND_STRIP.x}, z = ${ISLAND_STRIP.z}, w = ${ISLAND_STRIP.w / 2 + 4}, d = ${ISLAND_STRIP.len / 2 + 5}, y = ${ISLAND_STRIP.top} }
-- granice mapy (dalej są góry)
T.granica = { x0 = -1420, x1 = 1420, z0 = -1400, z1 = 1640 }
return T
`;
}

function gameScript() {
  return `-- ✈ Symulator Latania: szkoła pilotów (lekcja krok po kroku), misje i wolny lot.
-- Samolot to pojazd "plane": silnik pokazuje przyrządy i przyciski gazu, a ten skrypt prowadzi lekcję.
local T = require("Trasy")
local ILE_GWIAZD = #T.gwiazdy
local stan = {}       -- gracz -> postęp
local napisy = {}     -- ostatnio wysłane napisy (żeby nie wysyłać tego samego)

-- ---------- pomocnicze ----------
local function napis(p, gui, el, t)
  local k = p .. "|" .. gui .. "|" .. el
  if napisy[k] ~= t then
    napisy[k] = t
    setGuiText(p, gui, el, t)
  end
end

local function pasek(p, k)
  local s = stan[p]
  local v = math.floor(clamp(k or 0, 0, 1) * 40 + 0.5)
  if s.pasek == v then return end
  s.pasek = v
  PlayerGui(p).Lekcja.Pasek.Size = UDim2.new(0.36 * v / 40 + 0.002, 0, 0.014, 0)
end

local function ladnyCzas(t)
  local m = math.floor(t / 60)
  return string.format("%d:%04.1f", m, t - m * 60)
end

local function kat(a)
  while a > math.pi do a = a - 2 * math.pi end
  while a < -math.pi do a = a + 2 * math.pi end
  return a
end

-- kierunek lotu gracza (jak heading samolotu)
local function kurs(p)
  local l = getPlayerLook(p)
  if not l then return 0 end
  return math.atan(-l[1], -l[2])
end

-- przelot przez obręcz: odcinek od poprzedniej do obecnej pozycji przecina płaszczyznę obręczy w otworze
local function przelot(s, r, x, y, z)
  if not s.px then return false end
  local nx, nz = -math.sin(r.h), -math.cos(r.h)
  local d0 = (s.px - r.x) * nx + (s.pz - r.z) * nz
  local d1 = (x - r.x) * nx + (z - r.z) * nz
  if (d0 < 0) == (d1 < 0) then return false end
  local t = d0 / (d0 - d1)
  local cx, cy, cz = s.px + (x - s.px) * t, s.py + (y - s.py) * t, s.pz + (z - s.pz) * t
  local bok = (cx - r.x) * math.cos(r.h) - (cz - r.z) * math.sin(r.h)
  -- pozycja samolotu to spód kół - kadłub jest ok. 2 m wyżej
  return math.abs(bok) <= r.w + 1.5 and math.abs(cy + 2 - r.y) <= r.hh + 1.5
end

-- wskazówka: w którą stronę skręcić, ile metrów i czy wyżej / niżej
local function wskaz(p, cel, x, y, z, nazwa)
  if not cel then
    if stan[p].celPokazany then hideGui(p, "Cel") stan[p].celPokazany = false end
    return
  end
  local d = distance(x, z, cel.x, cel.z)
  local roz = kat(math.atan(-(cel.x - x), -(cel.z - z)) - kurs(p))
  local strz
  if math.abs(roz) < 0.22 then strz = "⬆ prosto"
  elseif math.abs(roz) > 2.2 then strz = "↩ zawróć"
  elseif roz > 0 then strz = "➡ w prawo"
  else strz = "⬅ w lewo" end
  local pion = ""
  if cel.y then
    if cel.y - y > 12 then pion = " · wyżej ⤴" elseif y - cel.y > 12 then pion = " · niżej ⤵" end
  end
  local m = d >= 1000 and string.format("%.1f km", d / 1000) or (math.floor(d / 10) * 10 .. " m")
  napis(p, "Cel", "Kierunek", (nazwa and (nazwa .. ": ") or "") .. strz .. " · " .. m .. pion)
  if not stan[p].celPokazany then showGui(p, "Cel") stan[p].celPokazany = true end
end

local function swiatlo(p, nazwa, wl)
  setVisibleFor(p, nazwa, wl)
end

-- podświetlenie tylko następnego celu (obręcze lekcji, bramki, wyścig)
local function podswietl(p, lista, prefiks, nr)
  for i = 1, #lista do swiatlo(p, prefiks .. i, i == nr) end
end

local function schowajWszystko(p)
  podswietl(p, T.obrecze, "Lekcja_Swiatlo_", 0)
  podswietl(p, T.bramki, "Bramka_Swiatlo_", 0)
  podswietl(p, T.wyscig, "Wyscig_Swiatlo_", 0)
end

local function naPasie(x, z, pas)
  return math.abs(x - pas.x) <= pas.w and math.abs(z - pas.z) <= pas.d
end

local function zapiszGwiazdy(p)
  local s = stan[p]
  local t = ""
  for i = 1, ILE_GWIAZD do t = t .. (s.gwiazdy[i] and "1" or "0") end
  saveData(p, "gwiazdy", t)
end

local function ileGwiazd(s)
  local n = 0
  for i = 1, ILE_GWIAZD do if s.gwiazdy[i] then n = n + 1 end end
  return n
end

-- ---------- lekcja: kroki ----------
local KROKI = {
  { tytul = "⚙ Uruchom silnik", opis = "Dodaj gazu do pełna: trzymaj W (telefon: przycisk ▲ GAZ). Dźwignię gazu widzisz na dole ekranu.",
    test = function(p, s, f) return f.throttle >= 95, "Gaz: " .. f.throttle .. "%", f.throttle / 100 end },
  { tytul = "🛣 Rozbieg", opis = "Trzymaj pełny gaz i jedź prosto. Patrz na prędkość: przy 137 km/h pasek zrobi się zielony.",
    test = function(p, s, f) return f.speed >= 137, f.speed .. " / 137 km/h", f.speed / 137 end },
  { tytul = "🛫 Start!", opis = "Podnieś nos: strzałka ↑ (telefon: joystick w górę). Samolot oderwie się od pasa!",
    test = function(p, s, f) return not f.onGround and f.altitude >= 8, "Wysokość: " .. f.altitude .. " m", f.altitude / 8 end },
  { tytul = "⬆ Wznoszenie", opis = "Trzymaj nos lekko w górze i wznieś się na 80 m. Za stromo = samolot traci prędkość!",
    test = function(p, s, f) return f.altitude >= 80, f.altitude .. " / 80 m", f.altitude / 80 end },
  { tytul = "➡ Lot poziomy", opis = "Puść strzałki - samolot sam wyrówna lot. Leć prosto przez 5 sekund (wysokość 50-250 m).",
    test = function(p, s, f)
      if math.abs(f.pitch) <= 8 and math.abs(f.roll) <= 15 and f.altitude >= 50 and f.altitude <= 250 then s.licz = s.licz + 0.1 else s.licz = math.max(0, s.licz - 0.2) end
      return s.licz >= 5, string.format("%.1f / 5 s", s.licz), s.licz / 5
    end },
  { tytul = "↪ Zakręt w prawo", opis = "Przechyl samolot w prawo: D albo → (telefon: joystick w prawo). Skręć o 90°, potem puść.",
    test = function(p, s, f)
      local st = math.floor(math.deg(math.max(0, s.skret)))
      return st >= 85, st .. "° / 90°", st / 90
    end },
  { tytul = "↩ Zakręt w lewo", opis = "Teraz w lewo: A albo ← (telefon: joystick w lewo). Skręć o 90°.",
    test = function(p, s, f)
      local st = math.floor(math.deg(math.max(0, -s.skret)))
      return st >= 85, st .. "° / 90°", st / 90
    end },
  { tytul = "⭕ Obręcze", opis = "Przeleć przez " .. #T.obrecze .. " obręczy. Następna świeci na zielono - leć tam, gdzie pokazuje strzałka.",
    cel = function(s) return T.obrecze[s.obr + 1], "Obręcz " .. (s.obr + 1) end,
    test = function(p, s, f, x, y, z)
      local r = T.obrecze[s.obr + 1]
      if r and przelot(s, r, x, y, z) then
        s.obr = s.obr + 1
        playSound(p, "obrecz")
        podswietl(p, T.obrecze, "Lekcja_Swiatlo_", s.obr + 1)
      end
      return s.obr >= #T.obrecze, s.obr .. " / " .. #T.obrecze, s.obr / #T.obrecze
    end },
  { tytul = "🛬 Podejście", opis = "Zmniejsz gaz do ok. 40% (S) i przeleć przez 2 bramki - prowadzą prosto na pas.",
    cel = function(s) return T.bramki[s.bram + 1], "Bramka " .. (s.bram + 1) end,
    test = function(p, s, f, x, y, z)
      for i = s.bram + 1, #T.bramki do
        if przelot(s, T.bramki[i], x, y, z) then
          s.bram = i
          playSound(p, "obrecz")
          podswietl(p, T.bramki, "Bramka_Swiatlo_", i + 1)
          break
        end
      end
      return s.bram >= #T.bramki, s.bram .. " / " .. #T.bramki, s.bram / #T.bramki
    end },
  { tytul = "🛬 Lądowanie", opis = "Opadaj powoli (mniej niż 5 m/s). Tuż nad pasem lekko podnieś nos i dotknij kołami ziemi.",
    cel = function(s) return T.przyziemienie, "Pas" end,
    test = function(p, s, f, x, y, z)
      return f.onGround and naPasie(x, z, T.pas), "Wysokość: " .. f.altitude .. " m", 1 - clamp(f.altitude / 60, 0, 1)
    end },
  { tytul = "🛑 Hamowanie", opis = "Gaz na zero (S) - samolot sam hamuje. Zatrzymaj się na pasie.",
    test = function(p, s, f, x, y, z)
      return f.onGround and f.speed < 5, f.speed .. " km/h", 1 - clamp(f.speed / 150, 0, 1)
    end },
}
local ILE_KROKOW = #KROKI

-- ---------- tryby i GUI ----------
local function menu(p)
  local s = stan[p]
  napis(p, "Menu", "Licencja", s.licencja and "🎓 Licencja pilota: ✅ masz!" or "🎓 Licencja pilota: zdobędziesz ją po lekcji")
  napis(p, "Menu", "Lekcja", s.licencja and "🎓 Lekcja latania (powtórka)" or (s.krok > 1 and ("🎓 Lekcja: dokończ (krok " .. s.krok .. ")") or "🎓 Lekcja latania - zacznij tutaj!"))
  napis(p, "Menu", "Wyscig", s.licencja and "🏁 Wyścig obręczy" or "🔒 Wyścig obręczy")
  napis(p, "Menu", "Gwiazdy", (s.licencja and "⭐ Gwiazdy " or "🔒 Gwiazdy ") .. ileGwiazd(s) .. "/" .. ILE_GWIAZD)
  napis(p, "Menu", "Wyspa", (s.licencja and "🏝 Lądowanie na wyspie" or "🔒 Lądowanie na wyspie") .. (s.wyspa and " ✅" or ""))
  local rek = loadGlobal("rekordWyscigu", 0)
  napis(p, "Menu", "Rekordy", "🏁 Twój rekord wyścigu: " .. (s.rekord > 0 and ladnyCzas(s.rekord) or "--") .. "    🏆 Rekord gry: " .. (rek > 0 and (ladnyCzas(rek) .. " (" .. loadGlobal("rekordNick", "?") .. ")") or "--"))
  showGui(p, "Menu")
end

local function chowajPanele(p)
  hideGui(p, "Lekcja")
  hideGui(p, "Misja")
  hideGui(p, "Cel")
  stan[p].celPokazany = false
  schowajWszystko(p)
end

-- posadź gracza w wolnym samolocie na początku pasa
local function sadz(p)
  local s = stan[p]
  if not s or s.tryb == "menu" then return end
  s.przesiadka = true
  unsit(p)
  s.przesiadka = false
  for _, f in ipairs(T.fotele) do
    resetVehicle(f)
    if sitIn(p, f) then
      s.fotel = f
      s.px = nil
      return true
    end
  end
  tell(p, "✈ Wszystkie samoloty są w powietrzu - zaczekaj chwilkę, zaraz spróbuję znowu.")
  after(3, function() if stan[p] and not getSeat(p) then sadz(p) end end)
  return false
end

local function pokazKrok(p)
  local s = stan[p]
  local k = KROKI[s.krok]
  s.licz, s.skret, s.pasek = 0, 0, nil
  napis(p, "Lekcja", "Krok", "LEKCJA · KROK " .. s.krok .. "/" .. ILE_KROKOW)
  napis(p, "Lekcja", "Tytul", k.tytul)
  napis(p, "Lekcja", "Opis", k.opis)
  napis(p, "Lekcja", "Postep", "")
  pasek(p, 0)
  podswietl(p, T.obrecze, "Lekcja_Swiatlo_", s.krok == 8 and s.obr + 1 or 0)
  podswietl(p, T.bramki, "Bramka_Swiatlo_", s.krok == 9 and s.bram + 1 or 0)
end

local function zacznijLekcje(p)
  local s = stan[p]
  chowajPanele(p)
  s.tryb = "lekcja"
  if s.krok > ILE_KROKOW or s.licencja then s.krok, s.rozbicia, s.czasLekcji = 1, 0, 0 end
  s.obr, s.bram = s.krok > 8 and #T.obrecze or 0, s.krok > 9 and #T.bramki or 0
  s.ponowny = s.krok >= 4
  if s.krok < 4 then s.krok = 1 end
  s.start = time()
  showGui(p, "Lekcja")
  showGui(p, "Przyciski")
  pokazKrok(p)
  if s.ponowny then
    napis(p, "Lekcja", "Tytul", "🛫 Wystartuj ponownie")
    napis(p, "Lekcja", "Opis", "Gaz do pełna (W), rozbieg, a przy 137 km/h nos w górę (↑). Potem wracamy do kroku " .. s.krok .. ".")
  end
  sadz(p)
end

local function licencja(p)
  local s = stan[p]
  s.licencja = true
  s.krok = ILE_KROKOW + 1
  saveData(p, "licencja", true)
  saveData(p, "krok", 1)
  awardBadge(p, "Licencja pilota")
  addScore(p, 10)
  local czas = s.czasLekcji + (time() - s.start)
  napis(p, "Licencja", "Pilot", "Pilot: " .. playerName(p))
  napis(p, "Licencja", "Wynik", "Czas lekcji: " .. ladnyCzas(czas) .. "   ·   rozbicia: " .. s.rozbicia)
  hideGui(p, "Lekcja")
  hideGui(p, "Cel")
  s.celPokazany = false
  s.tryb = "wolny"
  showGui(p, "Licencja")
  playSound(p, "licencja")
  say("🎓 " .. playerName(p) .. " zdobył(a) licencję pilota! Gratulacje!")
end

local function nastepny(p)
  local s = stan[p]
  s.krok = s.krok + 1
  playSound(p, "krok")
  if s.krok > ILE_KROKOW then return licencja(p) end
  -- zapis: po rozbiciu albo ponownym wejściu wracamy do tego kroku (od startu)
  saveData(p, "krok", s.krok)
  if s.krok == 4 then awardBadge(p, "Pierwszy start") end
  showGui(p, "Brawo")
  after(1.4, function() if stan[p] then hideGui(p, "Brawo") end end)
  pokazKrok(p)
end

local function lekcja(p, s, f, x, y, z)
  if s.ponowny then
    -- po rozbiciu / restarcie: najpierw znów w powietrze, potem dalej od zapisanego kroku
    local frac = f.onGround and (f.speed / 137) * 0.6 or 0.6 + clamp(f.altitude / 40, 0, 1) * 0.4
    pasek(p, frac)
    napis(p, "Lekcja", "Postep", f.onGround and (f.speed .. " / 137 km/h") or (f.altitude .. " / 40 m"))
    if not f.onGround and f.altitude >= 40 then
      s.ponowny = false
      pokazKrok(p)
    end
    return
  end
  local k = KROKI[s.krok]
  if k.cel then
    local c, nazwa = k.cel(s)
    wskaz(p, c, x, y, z, nazwa)
  else
    wskaz(p, nil)
  end
  local ok, txt, frac = k.test(p, s, f, x, y, z)
  napis(p, "Lekcja", "Postep", txt or "")
  pasek(p, frac)
  if ok then nastepny(p) end
end

-- ---------- misje ----------
local function zacznijMisje(p, tryb)
  local s = stan[p]
  chowajPanele(p)
  s.tryb = tryb
  s.obr, s.start, s.px = 0, nil, nil
  showGui(p, "Przyciski")
  showGui(p, "Misja")
  if tryb == "wyscig" then
    napis(p, "Misja", "Nazwa", "🏁 WYŚCIG OBRĘCZY")
    napis(p, "Misja", "Info", "Wystartuj i leć do obręczy 1")
    podswietl(p, T.wyscig, "Wyscig_Swiatlo_", 1)
  elseif tryb == "gwiazdy" then
    napis(p, "Misja", "Nazwa", "⭐ GWIAZDY")
    napis(p, "Misja", "Info", "Zebrane: " .. ileGwiazd(s) .. " / " .. ILE_GWIAZD)
  elseif tryb == "wyspa" then
    napis(p, "Misja", "Nazwa", "🏝 LĄDOWANIE NA WYSPIE")
    napis(p, "Misja", "Info", "Leć nad jezioro i wyląduj na krótkim pasie")
  else
    napis(p, "Misja", "Nazwa", "🕊 WOLNY LOT")
    napis(p, "Misja", "Info", "Leć, gdzie chcesz! Gwiazdy: " .. ileGwiazd(s) .. "/" .. ILE_GWIAZD)
  end
  sadz(p)
end

local function wynik(p, tytul, linia1, linia2)
  napis(p, "Wynik", "Tytul", tytul)
  napis(p, "Wynik", "Linia1", linia1)
  napis(p, "Wynik", "Linia2", linia2)
  showGui(p, "Wynik")
  playSound(p, "licencja")
end

local function najblizszaGwiazda(s, x, z)
  local best, bd
  for i, g in ipairs(T.gwiazdy) do
    if not s.gwiazdy[i] then
      local d = distance(x, z, g.x, g.z)
      if not bd or d < bd then best, bd = g, d end
    end
  end
  return best
end

-- gwiazdy da się zbierać w każdym locie poza lekcją
local function zbieraj(p, s, x, y, z)
  for i, g in ipairs(T.gwiazdy) do
    if not s.gwiazdy[i] and distance3(x, y, z, g.x, g.y, g.z) < 24 then
      s.gwiazdy[i] = true
      zapiszGwiazdy(p)
      setVisibleFor(p, "Gwiazda_" .. i, false)
      playSound(p, "gwiazda")
      addScore(p, 1)
      local n = ileGwiazd(s)
      tell(p, "⭐ Gwiazda: " .. g.nazwa .. " (" .. n .. "/" .. ILE_GWIAZD .. ")")
      if n == ILE_GWIAZD then
        awardBadge(p, "Łowca gwiazd")
        if s.tryb == "gwiazdy" then wynik(p, "⭐ WSZYSTKIE GWIAZDY!", "Znalazłeś(-aś) wszystkie " .. ILE_GWIAZD .. " gwiazd.", "Jesteś prawdziwym odkrywcą przestworzy!") end
      end
    end
  end
end

local function misja(p, s, f, x, y, z)
  if s.tryb == "wyscig" then
    local r = T.wyscig[s.obr + 1]
    if r then
      wskaz(p, r, x, y, z, "Obręcz " .. (s.obr + 1))
      if przelot(s, r, x, y, z) then
        s.obr = s.obr + 1
        if s.obr == 1 then s.start = time() end
        playSound(p, "obrecz")
        podswietl(p, T.wyscig, "Wyscig_Swiatlo_", s.obr + 1)
        if s.obr == #T.wyscig then
          local t = time() - s.start
          local nowy = s.rekord == 0 or t < s.rekord
          if nowy then s.rekord = t saveData(p, "rekordWyscigu", t) end
          local g = loadGlobal("rekordWyscigu", 0)
          if g == 0 or t < g then saveGlobal("rekordWyscigu", t) saveGlobal("rekordNick", playerName(p)) end
          awardBadge(p, "Wyścig obręczy")
          addScore(p, 5)
          say("🏁 " .. playerName(p) .. " ukończył(a) wyścig obręczy w " .. ladnyCzas(t) .. "!")
          wynik(p, "🏁 META!", "Czas: " .. ladnyCzas(t), nowy and "⭐ Nowy rekord osobisty!" or ("Twój rekord: " .. ladnyCzas(s.rekord)))
          s.tryb = "wolny"
          napis(p, "Misja", "Nazwa", "🕊 WOLNY LOT")
          napis(p, "Misja", "Info", "Teraz wyląduj albo leć dalej")
          wskaz(p, nil)
          return
        end
      end
      napis(p, "Misja", "Info", "Obręcze " .. s.obr .. "/" .. #T.wyscig .. "   ⏱ " .. (s.start and ladnyCzas(time() - s.start) or "0:00.0"))
    end
  elseif s.tryb == "gwiazdy" then
    local g = najblizszaGwiazda(s, x, z)
    wskaz(p, g, x, y, z, g and g.nazwa or nil)
    napis(p, "Misja", "Info", "Zebrane: " .. ileGwiazd(s) .. " / " .. ILE_GWIAZD)
  elseif s.tryb == "wyspa" then
    if f.onGround and naPasie(x, z, T.wyspa) and math.abs(y - T.wyspa.y) < 3 then
      if f.speed < 5 then
        s.tryb = "wolny"
        s.wyspa = true
        saveData(p, "wyspa", true)
        awardBadge(p, "Lądowanie na wyspie")
        addScore(p, 5)
        wynik(p, "🏝 WYLĄDOWAŁEŚ!", "Krótki pas na wyspie zaliczony.", "Wystartuj i wróć na lotnisko - albo leć dalej!")
        napis(p, "Misja", "Nazwa", "🕊 WOLNY LOT")
        napis(p, "Misja", "Info", "Leć, gdzie chcesz!")
        wskaz(p, nil)
        return
      end
      napis(p, "Misja", "Info", "Hamuj! " .. f.speed .. " km/h")
    else
      napis(p, "Misja", "Info", f.onGround and "Wyląduj na pasie na wyspie" or ("Wysokość " .. f.altitude .. " m · prędkość " .. f.speed .. " km/h"))
    end
    wskaz(p, { x = T.wyspa.x, y = T.wyspa.y + 30, z = T.wyspa.z + T.wyspa.d }, x, y, z, "Wyspa")
  else
    wskaz(p, nil)
  end
end

-- ---------- zdarzenia ----------
onPlayerJoin(function(p)
  local s = {
    tryb = "menu",
    krok = loadData(p, "krok", 1),
    licencja = loadData(p, "licencja", false),
    rekord = loadData(p, "rekordWyscigu", 0),
    wyspa = loadData(p, "wyspa", false),
    gwiazdy = {},
    rozbicia = 0, czasLekcji = 0, obr = 0, bram = 0, licz = 0, skret = 0,
  }
  local g = loadData(p, "gwiazdy", "")
  for i = 1, ILE_GWIAZD do s.gwiazdy[i] = string.sub(g, i, i) == "1" end
  stan[p] = s
  for i = 1, ILE_GWIAZD do if s.gwiazdy[i] then setVisibleFor(p, "Gwiazda_" .. i, false) end end
  schowajWszystko(p)
  setScore(p, ileGwiazd(s) + (s.licencja and 10 or 0))
  menu(p)
end)

onPlayerLeave(function(p)
  local s = stan[p]
  if s and s.tryb == "lekcja" and s.krok <= ILE_KROKOW then saveData(p, "krok", s.krok) end
  stan[p] = nil
  for k in pairs(napisy) do
    if string.sub(k, 1, #p + 1) == p .. "|" then napisy[k] = nil end
  end
end)

-- samolot wolny = wraca na swoje miejsce na pasie
onUnsit(function(p, fotel)
  resetVehicle(fotel)
  local s = stan[p]
  if not s or s.przesiadka then return end
  s.fotel = nil
  if s.tryb ~= "menu" and getHealth(p) > 0 then tell(p, "🚶 Wysiadłeś(-aś). Kliknij ↺ Na pas, żeby znów polecieć.") end
end)

onCrash(function(p, powod)
  local s = stan[p]
  if not s then return end
  s.rozbicia = s.rozbicia + 1
  playSound(p, "bum")
  if s.tryb == "lekcja" then
    if s.krok >= 4 then s.ponowny = true end
    tell(p, "💥 Spokojnie - każdy pilot kiedyś się pomylił! Postęp lekcji zostaje, zaraz znowu wystartujesz.")
  elseif s.tryb == "wyscig" then
    s.obr, s.start = 0, nil
    podswietl(p, T.wyscig, "Wyscig_Swiatlo_", 1)
    tell(p, "💥 Rozbity samolot - wyścig od nowa. Dasz radę!")
  else
    tell(p, "💥 Ups! Zaraz dostaniesz nowy samolot.")
  end
end)

onRespawn(function(p)
  local s = stan[p]
  if not s or s.tryb == "menu" then return end
  s.px = nil
  if s.tryb == "lekcja" and s.ponowny then
    napis(p, "Lekcja", "Tytul", "🛫 Wystartuj ponownie")
    napis(p, "Lekcja", "Opis", "Gaz do pełna (W), rozbieg, a przy 137 km/h nos w górę (↑). Potem wracamy do kroku " .. s.krok .. ".")
  end
  after(0.5, function() if stan[p] then sadz(p) end end)
end)

onGuiClick(function(p, gui, b)
  local s = stan[p]
  if not s then return end
  if gui == "Menu" then
    if b == "Lekcja" then
      hideGui(p, "Menu")
      zacznijLekcje(p)
    elseif b == "Wyscig" or b == "Gwiazdy" or b == "Wyspa" or b == "Wolny" then
      if b ~= "Wolny" and not s.licencja then
        tell(p, "🔒 Najpierw ukończ lekcję latania - wtedy dostaniesz licencję pilota!")
        return
      end
      hideGui(p, "Menu")
      zacznijMisje(p, b == "Wyscig" and "wyscig" or b == "Gwiazdy" and "gwiazdy" or b == "Wyspa" and "wyspa" or "wolny")
    elseif b == "Zamknij" then
      hideGui(p, "Menu")
      if s.tryb == "menu" then zacznijMisje(p, "wolny") end
    end
  elseif gui == "Przyciski" then
    if b == "Menu" then menu(p)
    elseif b == "Restart" and cooldown("restart_" .. p, 2) then
      s.px = nil
      if s.tryb == "lekcja" then
        if s.krok >= 4 then s.ponowny = true end
        if s.krok < 4 then s.krok = 1 end
        zacznijLekcje(p)
      elseif s.tryb == "wyscig" then
        zacznijMisje(p, "wyscig")
      else
        sadz(p)
      end
    end
  elseif gui == "Licencja" then
    hideGui(p, "Licencja")
    if b == "Misje" then menu(p) else zacznijMisje(p, "wolny") end
  elseif gui == "Wynik" then
    hideGui(p, "Wynik")
    if b == "Jeszcze" then zacznijMisje(p, s.tryb == "wolny" and "wyscig" or s.tryb) else menu(p) end
  end
end)

-- główna pętla: 10 razy na sekundę sprawdzamy lot każdego gracza
every(0.1, function()
  for _, p in ipairs(getPlayers()) do
    local s = stan[p]
    if s and s.tryb ~= "menu" then
      local x, y, z = getPlayerPosition(p)
      local f = getFlight(p)
      if f and x then
        -- zakręty liczymy z kursu (w prawo = dodatnio)
        local k = kurs(p)
        if s.kurs and not f.onGround then s.skret = s.skret + kat(k - s.kurs) end
        s.kurs = k
        if s.tryb == "lekcja" then lekcja(p, s, f, x, y, z)
        else
          misja(p, s, f, x, y, z)
          zbieraj(p, s, x, y, z)
        end
        if x < T.granica.x0 or x > T.granica.x1 or z < T.granica.z0 or z > T.granica.z1 then
          napis(p, "Cel", "Kierunek", "⚠ Koniec mapy - zawróć!")
          if not s.celPokazany then showGui(p, "Cel") s.celPokazany = true end
        end
        s.px, s.py, s.pz = x, y, z
      elseif s.tryb == "lekcja" then
        wskaz(p, nil)
      end
    end
  end
end)
`;
}

// ---------- GUI ----------

function guis(): GuiDef[] {
  let n = 0;
  const el = (type: GuiEl["type"], name: string, x: number, y: number, w: number, h: number, o: Partial<GuiEl> = {}): GuiEl => ({ id: `fs${++n}`, type, name, x, y, w, h, ...o });
  const text = (name: string, x: number, y: number, w: number, h: number, t: string, size: number, color = "#ffffff", o: Partial<GuiEl> = {}) =>
    el("text", name, x, y, w, h, { text: t, fontSize: size, color, align: "center", bold: true, ...o });
  const button = (name: string, x: number, y: number, w: number, h: number, t: string, bg: string, size = 26, o: Partial<GuiEl> = {}) =>
    el("button", name, x, y, w, h, { text: t, fontSize: size, bold: true, color: "#ffffff", bg, radius: 18, align: "center", border: "#ffffff40", ...o });
  const panel = (name: string, x: number, y: number, w: number, h: number, border: string, bg = "#0f1826") => el("frame", name, x, y, w, h, { bg, bgOpacity: 0.95, radius: 26, border });
  return [
    {
      id: "fsMenu", name: "Menu", open: true, modal: true,
      elements: [
        panel("Okno", 17, 3, 66, 84, "#3ba8ff"),
        el("frame", "Pasek", 17, 3, 66, 1.2, { bg: "#3ba8ff", radius: 6 }),
        text("Tytul", 23, 5.5, 54, 9, "✈ SYMULATOR LATANIA", 48, "#ffffff"),
        text("Pod", 19, 14.5, 62, 4.5, "Szkoła Pilotów - naucz się latać krok po kroku", 21, "#9fc6ea", { bold: false }),
        text("Licencja", 19, 19.2, 62, 4.5, "🎓 Licencja pilota: zdobędziesz ją po lekcji", 19, "#ffd23f"),
        button("Lekcja", 21, 25, 58, 11, "🎓 Lekcja latania - zacznij tutaj!", "#22b562", 30),
        button("Wyscig", 21, 38, 28.5, 9.5, "🔒 Wyścig obręczy", "#e07b12", 21),
        button("Gwiazdy", 50.5, 38, 28.5, 9.5, "🔒 Gwiazdy 0/8", "#c99a06", 21),
        button("Wyspa", 21, 49, 28.5, 9.5, "🔒 Lądowanie na wyspie", "#138fa1", 21),
        button("Wolny", 50.5, 49, 28.5, 9.5, "🕊 Wolny lot", "#6a51e0", 21),
        text("Rekordy", 19, 59.5, 62, 4.5, "🏁 Twój rekord wyścigu: --", 17, "#cfe3f7", { bold: false }),
        el("frame", "Ramka", 21, 65, 58, 19, { bg: "#ffffff", bgOpacity: 0.06, radius: 16 }),
        text("Ster1", 22, 66.3, 56, 4.5, "⌨ Komputer: W/S gaz · A/D skręt · ↑/↓ nos · Spacja hamulec", 17, "#dce8f5", { bold: false }),
        text("Ster2", 22, 71.3, 56, 4.5, "📱 Telefon: joystick = nos i skręt · przyciski ▲▼ GAZ", 17, "#dce8f5", { bold: false }),
        text("Ster3", 22, 76.3, 56, 4.5, "🎮 Pad: lewa gałka = nos i skręt · RT/LT = gaz", 15, "#9fb3c8", { bold: false }),
        button("Zamknij", 76.5, 5, 5, 8, "✖", "#3a4256", 24, { radius: 14 }),
      ],
    },
    {
      id: "fsLekcja", name: "Lekcja", open: false,
      elements: [
        el("frame", "Tlo", 30.5, 8.5, 39, 18, { bg: "#0d1522", bgOpacity: 0.9, radius: 18, border: "#3ba8ff" }),
        text("Krok", 32, 9.3, 22, 3.6, "LEKCJA · KROK 1/11", 15, "#7cc8ff", { align: "left" }),
        text("Postep", 52, 9.3, 16.5, 3.6, "", 17, "#ffd23f", { align: "right" }),
        text("Tytul", 32, 12.7, 36, 5, "⚙ Uruchom silnik", 28, "#ffffff", { align: "left" }),
        text("Opis", 32, 17.5, 36, 6.2, "", 17, "#dfe9f5", { align: "left", bold: false }),
        el("frame", "PasekTlo", 32, 24.1, 36, 1.4, { bg: "#ffffff", bgOpacity: 0.14, radius: 6 }),
        el("frame", "Pasek", 32, 24.1, 0.2, 1.4, { bg: "#36d67a", radius: 6 }),
      ],
    },
    {
      id: "fsCel", name: "Cel", open: false,
      elements: [
        el("frame", "Tlo", 34, 28, 32, 5.4, { bg: "#000000", bgOpacity: 0.6, radius: 16, border: "#39ff8866" }),
        text("Kierunek", 34, 28, 32, 5.4, "", 21, "#b8ffcf"),
      ],
    },
    {
      id: "fsBrawo", name: "Brawo", open: false,
      elements: [
        el("frame", "Tlo", 39, 35, 22, 6.5, { bg: "#1e9e57", bgOpacity: 0.95, radius: 18, border: "#ffffff66" }),
        text("Napis", 39, 35, 22, 6.5, "✅ Świetnie!", 28),
      ],
    },
    {
      id: "fsMisja", name: "Misja", open: false,
      elements: [
        el("frame", "Tlo", 32, 8.5, 36, 11.5, { bg: "#0d1522", bgOpacity: 0.9, radius: 18, border: "#ffb02e" }),
        text("Nazwa", 33, 9.2, 34, 4, "🏁 WYŚCIG OBRĘCZY", 18, "#ffb02e"),
        text("Info", 33, 13.4, 34, 5.6, "", 24, "#ffffff"),
      ],
    },
    {
      id: "fsPrzyciski", name: "Przyciski", open: false,
      elements: [
        button("Menu", 1.5, 24, 12, 6.5, "☰ Menu", "#3a4256", 20, { radius: 14 }),
        button("Restart", 1.5, 31.5, 12, 6.5, "↺ Na pas", "#2f6fd6", 20, { radius: 14 }),
      ],
    },
    {
      id: "fsLicencja", name: "Licencja", open: false, modal: true,
      elements: [
        panel("Okno", 23, 8, 54, 75, "#ffd23f", "#141c2c"),
        el("frame", "Pasek", 23, 8, 54, 1.4, { bg: "#ffd23f", radius: 6 }),
        text("Tytul", 23, 11, 54, 11, "🎓 LICENCJA PILOTA", 50, "#ffd23f"),
        text("Pilot", 25, 27, 50, 7, "Pilot: ", 32, "#ffffff"),
        text("Wynik", 25, 35, 50, 6, "", 22, "#bfe3ff", { bold: false }),
        el("frame", "Odbl", 28, 44, 44, 15, { bg: "#ffffff", bgOpacity: 0.07, radius: 16 }),
        text("Odbl1", 28, 45, 44, 5.5, "Odblokowano:", 20, "#9fb3c8"),
        text("Odbl2", 28, 50.5, 44, 7, "🏁 Wyścig · ⭐ Gwiazdy · 🏝 Wyspa", 24, "#ffffff"),
        button("Misje", 28, 65, 21, 11, "🏁 Misje", "#22b562", 28),
        button("Dalej", 51, 65, 21, 11, "🕊 Lataj dalej", "#6a51e0", 26),
      ],
    },
    {
      id: "fsWynik", name: "Wynik", open: false, modal: true,
      elements: [
        panel("Okno", 25, 16, 50, 66, "#ffb02e", "#141c2c"),
        text("Tytul", 25, 20, 50, 12, "🏁 META!", 52, "#ffb02e"),
        text("Linia1", 27, 34, 46, 7, "", 30, "#ffffff"),
        text("Linia2", 27, 42, 46, 6, "", 22, "#ffe27a", { bold: false }),
        button("Jeszcze", 29, 60, 20, 11, "↺ Jeszcze raz", "#22b562", 24),
        button("Menu", 51, 60, 20, 11, "☰ Menu", "#3a4256", 24),
      ],
    },
  ];
}

const script = (name: string, source: string): WorldScript => ({ id: "fs-" + name, name, type: "lua", enabled: true, source });
const badge = (name: string, icon: string, description: string, reward: number): BadgeDef => ({ id: "fsb-" + name, name, icon, description, trigger: "script", reward });

const SOUNDS: WorldSound[] = [
  { id: "fs-muzyka", name: "Słoneczna wyspa", url: "/music/sloneczna-wyspa.mp3", volume: 0.35 },
  { id: "fs-obrecz", name: "obrecz", volume: 0.6, url: synth([[880, 0.07, 0.7], [1320, 0.16, 0.7]]) },
  { id: "fs-krok", name: "krok", volume: 0.6, url: synth([[523, 0.08, 0.6], [784, 0.08, 0.6], [1047, 0.2, 0.6]]) },
  { id: "fs-gwiazda", name: "gwiazda", volume: 0.7, url: synth([[1568, 0.06, 0.6], [2093, 0.06, 0.6], [2637, 0.22, 0.5]]) },
  { id: "fs-licencja", name: "licencja", volume: 0.7, url: synth([[523, 0.12, 0.7], [659, 0.12, 0.7], [784, 0.12, 0.7], [1047, 0.4, 0.7]]) },
  { id: "fs-bum", name: "bum", volume: 0.8, url: synth([[90, 0.25, 0.8, "noise"], [60, 0.5, 0.6, "noise"]]) },
];

export function demoFlightSim(): WorldData {
  const w = emptyWorld();
  return {
    ...w,
    parts: buildWorld(),
    terrain: buildTerrain().encode(),
    scripts: [script("Trasy", trasyScript()), script("Szkoła", gameScript())],
    guis: guis(),
    skyColor: "#8ec8ff",
    skybox: "day",
    atmosphere: { hour: 11, cycle: 0, wind: 0.25 },
    nature: { grass: true },
    gravity: 196.2,
    tools: [],
    pvp: false,
    genre: "adventure",
    sounds: SOUNDS,
    music: "Słoneczna wyspa",
    badges: [
      welcomeBadge(),
      badge("Pierwszy start", "🛫", "Oderwij samolot od pasa w lekcji latania", 5),
      badge("Licencja pilota", "🎓", "Ukończ całą lekcję latania", 20),
      badge("Wyścig obręczy", "🏁", "Ukończ wyścig obręczy", 15),
      badge("Lądowanie na wyspie", "🏝", "Wyląduj i zatrzymaj się na pasie na wyspie", 15),
      badge("Łowca gwiazd", "⭐", "Zbierz wszystkie 8 gwiazd", 25),
    ],
  };
}
