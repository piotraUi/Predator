// Klockowe auta, pojazdy służb, pojazdy „na rozwałkę” (gubią części przy zderzeniach) i klocki na tor wyścigowy.
// Przód = -z, kierowca siedzi na klocku "seat".
import { bx, cy, cyH, glassP, neonP, wheelP, wg, type MP } from "./toolboxModels.ts";

const DARK = "#263238", SEAT = "#37474f", CHROME = "#cfd8dc";
const steel = { material: "metal" } as const;

interface CarSpec {
  color: string;
  /** kolor słupków, listew i lusterek */
  trim?: string;
  /** szerokość, długość, promień koła */
  w?: number;
  l?: number;
  r?: number;
  /** dach ze słupkami i bocznymi szybami (bez = kabriolet) */
  roof?: boolean;
  /** długość maski i bagażnika */
  hood?: number;
  tail?: number;
  /** wysokość szyb (od linii okien do dachu) */
  glassH?: number;
  /** zamiast tylnej części kabiny: zabudowa (bus, karetka) albo otwarta paka (pickup) o tej długości */
  cargo?: number;
  bed?: number;
  /** kolor zabudowy */
  cargoColor?: string;
  /** false = bez kół (monster truck i terenówka dostają własne, większe) */
  wheels?: boolean;
}

/** wysokość wierzchu dachu auta o danym promieniu koła i wysokości szyb */
const roofY = (r = 1.15, glassH = 1.9) => r * 0.55 + 1.75 + glassH + 0.35;
/** podnosi klocki (np. karoserię na wysokim zawieszeniu) */
const lift = (parts: MP[], dy: number): MP[] => parts.map((q) => ({ ...q, y: (q.y ?? 0) + dy }));
/** duże koło terenowe: opona z bieżnikiem, felga, piasta */
const bigWheel = (x: number, z: number, r: number, w: number, rim: string): MP[] => {
  const s = x < 0 ? -1 : 1;
  return [
    cyH(x, r, z, r * 2, w, "#1b1b1f", "x"),
    ...[0, 30, 60, 90, 120, 150].map((a) => bx(x, r - 0.15, z, w - 0.1, 0.3, r * 2 + 0.12, "#111", { rx: a, collide: false })),
    cyH(x + s * w * 0.45, r, z, r * 1.15, w * 0.15, rim, "x", { ...steel, collide: false }),
    cyH(x + s * w * 0.55, r, z, r * 0.4, w * 0.15, CHROME, "x", { ...steel, collide: false }),
  ];
};

/** zwykłe auto złożone z wielu osobnych klocków - przy rozbiciu rozlatują się po kawałku.
 *  Zamknięta kabina: szyba przednia i tylna pod kątem, boczne szyby z trójkątami, słupki, dach, lusterka. */
function car(s: CarSpec): MP[] {
  const { color, trim = DARK, w = 6, l = 11, r = 1.15, roof = true, hood = 3.4, tail = 2.4, glassH = 1.9, cargo = 0, bed = 0, cargoColor = color, wheels = true } = s;
  const yb = r * 0.55, hb = 1.75, yl = yb + hb, top = yl + glassH;
  const front = -l / 2, back = l / 2;
  const cabF = front + hood, cabB = back - Math.max(tail, cargo, bed);
  const ws = glassH * 0.75, rs = tail < 1.6 ? glassH * 0.3 : glassH * 0.6;
  const rear = cargo || bed ? 0 : rs;
  const wa = (Math.atan2(ws, glassH) * 180) / Math.PI, ra = (Math.atan2(rear, glassH) * 180) / Math.PI;
  const zf = front + r + 0.9, zr = back - r - 0.9;
  const hw = w / 2;
  const p: MP[] = [bx(0, yb - 0.35, 0, w - 1.2, 0.45, l - 1.4, "#1f2326")];
  // przód: maska (z opadającym nosem), zderzak, grill, reflektory, tablica
  p.push(bx(0, yb, cabF - (hood - 0.9) / 2, w, hb - 0.2, hood - 0.9, color, steel), wg(0, yb + hb * 0.45, front + 0.45, w, hb * 0.35, 0.9, color, 0, steel), bx(0, yb, front + 0.45, w, hb * 0.45, 0.9, color, steel));
  p.push(bx(0, yb - 0.15, front - 0.05, w + 0.15, 0.6, 0.5, "#2b3036"), bx(0, yb + 0.5, front - 0.05, w * 0.42, 0.5, 0.2, "#15191c"), bx(0, yb + 0.95, front - 0.03, w * 0.34, 0.12, 0.2, CHROME, { collide: false, ...steel }));
  p.push(bx(0, yb + 0.05, front - 0.35, 1.5, 0.45, 0.08, "#fafafa", { collide: false }));
  // tył: bagażnik albo nic (zabudowa / paka), zderzak, lampy
  if (!cargo && !bed) p.push(bx(0, yb, back - tail / 2, w, hb, tail, color, steel), bx(0, yl - 0.05, back - tail / 2, w - 0.2, 0.1, tail - 0.2, color, { collide: false, ...steel }));
  p.push(bx(0, yb - 0.15, back + 0.05, w + 0.15, 0.6, 0.5, "#2b3036"), bx(0, yb + 0.05, back + 0.35, 1.5, 0.45, 0.08, "#fafafa", { collide: false }));
  for (const sd of [-1, 1]) {
    const x = sd * hw;
    p.push(neonP(sd * (hw - 0.85), yb + 0.75, front - 0.06, 1.3, 0.55, 0.2, "#fff9c4"), neonP(sd * (hw - 0.3), yb + 0.4, front - 0.06, 0.35, 0.22, 0.2, "#ffb74d"));
    p.push(neonP(sd * (hw - 0.7), yb + 0.95, back + 0.06, 1.0, 0.5, 0.2, "#ff1744"), neonP(sd * (hw - 1.4), yb + 0.95, back + 0.06, 0.35, 0.5, 0.2, "#fafafa"));
    // drzwi (w kabinie wnętrze jest puste), listwa, klamki, progi
    p.push(bx(x - sd * 0.25, yb, (cabF + cabB) / 2, 0.5, hb, cabB - cabF, color, steel));
    p.push(bx(x + sd * 0.02, yb + 0.15, (cabF + cabB) / 2, 0.06, 0.2, cabB - cabF + hood * 0.6, "#2b3036", { collide: false }));
    p.push(bx(x + sd * 0.03, yb + 0.1, (cabF + cabB) / 2, 0.06, hb - 0.2, 0.06, "#15191c", { collide: false }));
    for (const dz of [0.25, 0.75]) p.push(bx(x + sd * 0.05, yl - 0.55, cabF + (cabB - cabF) * dz + 0.4, 0.08, 0.12, 0.45, CHROME, { collide: false, ...steel }));
    // nadkola i koła
    if (wheels) for (const z of [zf, zr]) p.push(bx(x + sd * 0.01, yb, z, 0.06, r * 0.75, r * 2.3, "#121518", { collide: false }), ...wheelP(sd * (hw - 0.35), z, r, 1.05), cyH(sd * (hw + 0.28), r, z, r * 0.35, 0.1, "#90a4ae", "x", { collide: false, ...steel }));
    // lusterko
    p.push(bx(x + sd * 0.35, yl + 0.2, cabF + 0.45, 0.6, 0.45, 0.3, color, steel), glassP(x + sd * 0.35, yl + 0.27, cabF + 0.62, 0.45, 0.3, 0.05, { transparency: 0.1, color: "#cfe8f7" } as MP));
  }
  // wnętrze: podłoga, deska z zegarami, kierownica, fotele, kanapa
  p.push(bx(0, yb, (cabF + cabB) / 2, w - 1, 0.3, cabB - cabF, "#3a3f45"), bx(0, yb + 0.3, cabF + 0.45, w - 1, 1.2, 0.9, DARK), bx(0, yb + 1.5, cabF + 0.55, w - 1.2, 0.15, 0.7, "#1b2023"));
  p.push(neonP(-1.3, yb + 1.25, cabF + 0.92, 0.8, 0.25, 0.05, "#4dd0e1"), cyH(-w / 4 + 0.15, yb + 1.85, cabF + 1.05, 1.15, 0.18, "#15191c", "z", { rx: 60, collide: false }));
  const seatZ = cabF + 2.0;
  p.push(bx(-w / 4 + 0.15, yb + 0.3, seatZ, 1.8, 0.5, 1.7, SEAT, { kind: "seat", vehicle: "car" }), bx(-w / 4 + 0.15, yb + 0.8, seatZ + 0.95, 1.8, 1.7, 0.35, SEAT, { rx: -8 }));
  p.push(bx(w / 4 - 0.15, yb + 0.3, seatZ, 1.8, 0.5, 1.7, SEAT), bx(w / 4 - 0.15, yb + 0.8, seatZ + 0.95, 1.8, 1.7, 0.35, SEAT, { rx: -8 }));
  if (cabB - cabF > 5.2 && !cargo) p.push(bx(0, yb + 0.3, cabB - 1.0, w - 1.2, 0.5, 1.5, SEAT), bx(0, yb + 0.8, cabB - 0.35, w - 1.2, 1.5, 0.3, SEAT));
  // szyba przednia z ramką
  const wsLen = Math.hypot(ws, glassH);
  p.push(glassP(0, yl + glassH / 2 - wsLen / 2, cabF + ws / 2, w - 0.6, wsLen, 0.15, { rx: wa }));
  if (!roof) {
    p.push(bx(0, yl + glassH / 2 + wsLen / 2 - 0.15, cabF + ws / 2 + (glassH / 2) * Math.sin((wa * Math.PI) / 180) + 0.05, w - 0.4, 0.2, 0.25, trim, { rx: wa }));
    for (const sd of [-1, 1]) p.push(bx(sd * (hw - 0.2), yl + glassH / 2 - wsLen / 2, cabF + ws / 2, 0.2, wsLen, 0.25, trim, { rx: wa }));
    return p;
  }
  // dach, słupki A/B/C, boczne szyby (prostokąt + trójkąty z klinów), tylna szyba
  const rf = cabF + ws, rb = cabB - rear;
  p.push(bx(0, top, (rf + rb) / 2, w - 0.5, 0.35, rb - rf + 0.4, color, steel), bx(0, top + 0.35, (rf + rb) / 2, w - 1.6, 0.05, rb - rf - 0.4, color, { collide: false, ...steel }));
  for (const sd of [-1, 1]) {
    const x = sd * (hw - 0.3);
    p.push(bx(x, yl + glassH / 2 - wsLen / 2, cabF + ws / 2, 0.3, wsLen, 0.3, trim, { rx: wa }));
    p.push(bx(x, yl, (rf + rb) / 2 + 0.3, 0.32, glassH, 0.35, trim));
    p.push(glassP(x, yl, (rf + rb) / 2, 0.12, glassH, rb - rf));
    p.push(wg(x, yl, cabF + ws / 2, 0.12, glassH, ws, "#a9d9f5", 0, { material: "glass", transparency: 0.35, collide: false }));
    if (rear) {
      const rl = Math.hypot(rear, glassH);
      p.push(wg(x, yl, cabB - rear / 2, 0.12, glassH, rear, "#a9d9f5", 180, { material: "glass", transparency: 0.35, collide: false }));
      p.push(bx(x, yl + glassH / 2 - rl / 2, cabB - rear / 2, 0.3, rl, 0.35, trim, { rx: -ra }));
    } else p.push(bx(x, yl, rb - 0.15, 0.32, glassH, 0.3, trim));
  }
  if (rear) {
    const rl = Math.hypot(rear, glassH);
    p.push(glassP(0, yl + glassH / 2 - rl / 2, cabB - rear / 2, w - 0.6, rl, 0.15, { rx: -ra }));
  }
  if (cargo) {
    // zabudowa: wyższa skrzynia od tyłu kabiny do końca auta
    const ch = top - yb + 0.9;
    p.push(bx(0, yb, cabB + cargo / 2, w, ch, cargo, cargoColor, steel), bx(0, yb + ch, cabB + cargo / 2, w - 0.3, 0.25, cargo - 0.3, "#cfd8dc"));
    p.push(bx(0, yb + 0.3, back + 0.02, 0.08, ch - 0.6, 0.06, "#37474f", { collide: false }));
    for (const sd of [-1, 1]) p.push(glassP(sd * (w / 4), yb + ch - 1.9, back + 0.03, w / 2 - 0.7, 1.3, 0.06));
  }
  if (bed) {
    // otwarta paka z burtami
    p.push(bx(0, yb, cabB + bed / 2, w, 0.4, bed, "#3a3f45"), bx(0, yb, back - 0.2, w, hb, 0.4, color, steel), bx(0, yb, cabB + 0.2, w, hb + 0.3, 0.4, color, steel));
    for (const sd of [-1, 1]) p.push(bx(sd * (hw - 0.2), yb, cabB + bed / 2, 0.4, hb, bed, color, steel), bx(sd * (hw - 0.2), yb + hb, cabB + bed / 2, 0.5, 0.12, bed, CHROME, { collide: false, ...steel }));
  }
  return p;
}

const breakable = (parts: MP[]): MP[] => parts.map((q) => (q.kind === "seat" && q.vehicle ? { ...q, breakable: true } : q));

// ---------- Auta ----------
const hatchback = (): MP[] => [...car({ color: "#1e88e5", l: 9.8, hood: 2.8, tail: 1.2, glassH: 2.0 }), bx(0, roofY(1.15, 2.0), 2.9, 5.2, 0.2, 1.0, "#1565c0", { ...steel, rx: 8 })];
const cabrio = (): MP[] => [
  ...car({ color: "#ec407a", trim: CHROME, roof: false, hood: 3.8, tail: 2.6 }),
  ...[-1.35, 1.35].flatMap((x) => [cyH(x, 3.6, 1.35, 0.25, 1.5, CHROME, "x", { ...steel, collide: false }), bx(x - 0.7, 2.4, 1.35, 0.2, 1.3, 0.2, CHROME, steel), bx(x + 0.7, 2.4, 1.35, 0.2, 1.3, 0.2, CHROME, steel)]),
  bx(0, 2.35, 3.3, 5.2, 0.15, 2.4, "#ad1457", { collide: false }),
];
const limo = (): MP[] => [
  ...car({ color: "#1c1c1e", trim: "#0d0d0f", l: 18, hood: 3.8, tail: 3 }),
  ...[-1, 1].flatMap((s) => [bx(s * 2.75, 2.38, -0.4, 0.32, 1.9, 0.4, "#0d0d0f"), bx(s * 2.75, 2.38, 2.6, 0.32, 1.9, 0.4, "#0d0d0f"), bx(s * 3.02, 1.35, 0, 0.06, 0.12, 15, CHROME, { ...steel, collide: false })]),
  bx(0, 0.55, -9.05, 2.2, 0.6, 0.1, CHROME, { ...steel, collide: false }), cy(0, 2.35, -8.6, 0.25, 0.5, CHROME, steel),
];
const van = (): MP[] => [
  ...car({ color: "#eceff1", l: 12.5, hood: 2.4, cargo: 6.6, glassH: 2.0 }),
  ...[-1, 1].map((s) => bx(s * 3.03, 1.6, 2.2, 0.06, 0.45, 8.5, "#1e88e5", { collide: false })),
  ...[-1.4, 1.4].map((x) => bx(x, roofY(1.15, 2.0) + 1.15, 2.9, 0.25, 0.3, 5.8, "#90a4ae", steel)),
];
const taxi = (): MP[] => {
  const y = roofY();
  const p: MP[] = [...car({ color: "#fbc02d", hood: 3.2, tail: 2.6 }), bx(0, y, 0.3, 2.6, 0.2, 1.1, DARK), bx(0, y + 0.2, 0.3, 2.4, 0.75, 0.9, "#fff59d", { material: "neon", collide: false })];
  for (const s of [-1, 1]) for (let i = 0; i < 8; i++) p.push(bx(s * 3.03, 1.5 + (i % 2) * 0.3, -2.4 + i * 0.6, 0.06, 0.3, 0.6, "#212121", { collide: false }));
  return p;
};
const formula = (): MP[] => {
  const C = "#e53935", W = "#fafafa";
  const p: MP[] = [
    bx(0, 0.45, 0.4, 2.4, 0.9, 7.6, C, steel), wg(0, 0.45, -5.0, 1.8, 0.75, 2.6, C, 0, steel), bx(0, 0.4, -6.6, 1.0, 0.45, 1.4, W),
    bx(0, 0.25, -7.0, 6.8, 0.15, 1.3, DARK), bx(0, 0.4, -7.35, 6.8, 0.25, 0.4, C, steel),
    bx(0, 1.35, 2.6, 2.2, 1.4, 3.4, C, steel), wg(0, 2.75, 1.9, 1.6, 0.9, 2.2, C, 0, steel), bx(0, 2.75, 3.6, 1.6, 0.9, 1.6, C, steel),
    cyH(0, 3.2, 0.9, 1.0, 0.25, DARK, "z", { collide: false }), bx(0, 1.35, 0.1, 1.5, 0.15, 1.7, "#111"),
    bx(0, 3.0, -0.4, 0.25, 0.25, 1.6, DARK, { rx: 10, collide: false }), bx(0, 1.35, -0.85, 0.2, 1.7, 0.2, DARK, { collide: false }),
    bx(0, 0.45, 5.3, 2.0, 1.2, 1.6, "#37474f", steel), cy(0, 0.9, 6.2, 0.6, 0.4, "#ff6d00", { material: "neon", rx: 90, collide: false }),
    bx(0, 3.2, 5.6, 6.0, 0.25, 1.5, DARK), bx(0, 3.55, 5.9, 6.0, 0.15, 0.8, C, { rx: -15 }),
    bx(0, 1.35, 0.6, 1.4, 0.45, 1.6, SEAT, { kind: "seat", vehicle: "car" }), bx(0, 1.8, 1.45, 1.4, 1.0, 0.35, SEAT, { rx: -12 }),
    bx(0, 1.8, -0.4, 1.2, 0.12, 0.6, "#15191c"), cyH(0, 2.35, -0.25, 0.8, 0.12, "#15191c", "z", { collide: false }),
  ];
  for (const s of [-1, 1]) {
    p.push(bx(s * 1.85, 0.45, 1.6, 1.4, 1.1, 3.8, C, steel), wg(s * 1.85, 0.45, -0.75, 1.4, 1.1, 0.9, C, 0, steel), bx(s * 1.85, 1.0, -0.32, 1.2, 0.5, 0.1, "#111", { collide: false }));
    p.push(bx(s * 3.0, 3.2, 5.6, 0.12, 1.6, 1.8, W), bx(s * 3.25, 0.2, -7.0, 0.12, 0.9, 1.6, W));
    for (const z of [-4.2, 4.4]) {
      p.push(...wheelP(s * 3.1, z, z > 0 ? 1.3 : 1.1, z > 0 ? 1.6 : 1.3, "#fdd835"));
      p.push(bx(s * 2.0, z > 0 ? 1.1 : 0.9, z, 1.8, 0.15, 0.25, "#212121", { collide: false, rz: s * 6 }), bx(s * 2.0, z > 0 ? 1.6 : 1.4, z + 0.3, 1.8, 0.15, 0.2, "#212121", { collide: false, rz: -s * 6 }));
    }
    p.push(bx(s * 0.55, 0.62, 6.15, 0.3, 0.3, 0.2, "#ff1744", { material: "neon", collide: false }));
  }
  p.push(bx(0, 1.85, 4.4, 0.5, 0.15, 3.0, W, { collide: false }), bx(0, 0.9, -5.6, 0.6, 0.12, 0.6, W, { collide: false }));
  return p;
};

// ---------- Służby ----------
/** belka świateł na dachu (niebieskie i czerwone) */
const lightbar = (y: number, z: number, w = 3.6): MP[] => [bx(0, y, z, w, 0.25, 0.9, DARK), neonP(-w / 4, y + 0.25, z, w / 2 - 0.1, 0.45, 0.8, "#2962ff"), neonP(w / 4, y + 0.25, z, w / 2 - 0.1, 0.45, 0.8, "#ff1744")];
const police = (): MP[] => [
  ...car({ color: "#eceff1", hood: 3.4, tail: 2.6 }),
  ...lightbar(roofY(), 0.4),
  ...[-1, 1].flatMap((s) => [bx(s * 3.03, 1.4, 0, 0.06, 0.6, 10.6, "#1a237e", { collide: false }), bx(s * 3.04, 2.1, 0, 0.06, 0.15, 10.6, "#ffeb3b", { collide: false })]),
  bx(0, 0.25, -5.75, 4.8, 1.6, 0.25, "#212121", steel), ...[-1.6, 1.6].map((x) => bx(x, 0.25, -5.6, 0.3, 1.6, 0.4, "#212121", steel)),
];
const ambulance = (): MP[] => {
  const p: MP[] = [...car({ color: "#fafafa", l: 13, hood: 2.8, cargo: 7, w: 6.4, glassH: 2.0 })];
  const top = 0.63 + 1.75 + 2.0 + 0.9 + 0.25;
  p.push(...lightbar(roofY(1.15, 2.0), -1.2, 3.4));
  for (const s of [-1, 1]) {
    p.push(bx(s * 3.23, 1.4, 0, 0.06, 0.7, 12.4, "#d32f2f", { collide: false }), bx(s * 3.23, 2.2, 0, 0.06, 0.2, 12.4, "#1565c0", { collide: false }));
    p.push(bx(s * 3.24, 3.0, 3.0, 0.06, 0.6, 1.8, "#d32f2f", { collide: false }), bx(s * 3.24, 2.4, 3.0, 0.06, 1.8, 0.6, "#d32f2f", { collide: false }));
    p.push(neonP(s * 2.9, top - 0.5, 6.4, 0.5, 0.5, 0.3, "#ff1744"), neonP(s * 2.9, top - 0.5, -0.65, 0.5, 0.5, 0.3, "#2962ff"));
  }
  p.push(bx(0, 1.6, 6.55, 0.6, 1.8, 0.06, "#d32f2f", { collide: false }), bx(0, 2.2, 6.55, 1.8, 0.6, 0.06, "#d32f2f", { collide: false }));
  return p;
};
const firetruck = (): MP[] => {
  const r = 1.5, yb = r * 0.55;
  const p: MP[] = [...car({ color: "#d32f2f", w: 6.8, l: 17, hood: 2.2, cargo: 10.2, r, glassH: 2.1 })];
  const top = yb + 1.75 + 2.1 + 0.9 + 0.25;
  for (const s of [-1, 1]) {
    p.push(...wheelP(s * 3.05, 2.6, r, 1.05), bx(s * 3.41, yb, 2.6, 0.06, r * 0.75, r * 2.3, "#121518", { collide: false }));
    for (let i = 0; i < 4; i++) p.push(bx(s * 3.42, 3.15, -0.3 + i * 2.4, 0.06, 1.6, 2.1, "#b71c1c", { collide: false }), bx(s * 3.45, 3.85, -0.3 + i * 2.4, 0.06, 0.12, 1.0, CHROME, { ...steel, collide: false }));
    p.push(bx(s * 3.44, 2.95, 3.4, 0.06, 0.15, 10.0, "#fdd835", { collide: false }));
    p.push(bx(s * 1.1, top + 0.5, 2.8, 0.3, 0.3, 12.5, CHROME, steel), bx(s * 2.6, top, 3.0, 0.25, 0.7, 9.6, CHROME, steel));
  }
  for (let z = -3.0; z <= 8.8; z += 1.0) p.push(bx(0, top + 0.55, z, 2.2, 0.15, 0.22, CHROME, { ...steel, collide: false }));
  p.push(bx(0, top, 7.2, 2.4, 0.5, 1.4, DARK), bx(0, top, 0.2, 2.6, 0.5, 1.6, DARK));
  p.push(...lightbar(roofY(r, 2.1), -4.3, 4.2));
  p.push(cyH(0, top - 1.3, 8.52, 2.6, 0.5, "#fdd835", "z", { collide: false }), cyH(0, top - 1.3, 8.8, 1.4, 0.12, "#eceff1", "z", { collide: false }));
  return p;
};

// ---------- Rozwałka ----------
const sport = () => breakable([
  ...car({ color: "#ff6f00", trim: "#212121", roof: false, r: 1.1, hood: 4, tail: 2.6, glassH: 1.5 }),
  bx(-2.0, 2.4, 4.7, 0.3, 1.0, 0.6, DARK), bx(2.0, 2.4, 4.7, 0.3, 1.0, 0.6, DARK), bx(0, 3.4, 4.8, 6.2, 0.25, 1.3, "#212121", { rx: -8 }),
  ...[-1, 1].map((s) => bx(s * 1.2, 2.16, -3.8, 0.8, 0.06, 3.0, "#212121", { collide: false })),
]);
const sedan = () => breakable(car({ color: "#43a047", l: 12, hood: 3.6, tail: 3 }));
const offroad = () => {
  const L = 1.0, y = roofY(1.15, 2.1) + L;
  return breakable([
    ...lift(car({ color: "#6d4c41", trim: "#212121", w: 6.6, hood: 3, tail: 1.6, glassH: 2.1, wheels: false }), L),
    ...[-1, 1].flatMap((s) => [-3.45, 3.45].flatMap((z) => [...bigWheel(s * 3.85, z, 1.7, 1.4, "#9e9e9e"), bx(s * 3.75, 3.45, z, 1.6, 0.3, 3.8, "#212121", { collide: false })])),
    bx(0, 0.9, -5.95, 5.4, 0.35, 0.3, DARK, steel), bx(0, 2.5, -5.95, 5.4, 0.35, 0.3, DARK, steel), ...[-2.4, 2.4].map((x) => bx(x, 0.9, -5.95, 0.35, 1.95, 0.3, DARK, steel)),
    bx(0, y, 0.4, 5.2, 0.25, 4.0, "#212121"), ...[-1.8, -0.6, 0.6, 1.8].map((x) => neonP(x, y + 0.25, -1.4, 0.8, 0.5, 0.4, "#fff9c4")),
    cyH(0, 3.4, 5.85, 2.6, 0.8, "#1b1b1f", "z"), cyH(0, 3.4, 6.2, 1.4, 0.12, "#9e9e9e", "z", { collide: false }),
  ]);
};
const pickup = () => breakable([
  ...car({ color: "#c62828", l: 13.5, hood: 3.4, bed: 5.4 }),
  bx(0, 1.03, 4.4, 2.4, 1.6, 2.0, "#a1887f", { texture: "planks" }), bx(-1.6, 1.03, 5.6, 1.4, 1.0, 1.2, "#8d6e63", { texture: "planks" }),
]);
const monster = () => {
  const L = 3.2;
  return breakable([
    ...lift(car({ color: "#7b1fa2", trim: "#212121", w: 6.4, l: 12, hood: 3.4, tail: 2.8, wheels: false }), L),
    ...[-1, 1].flatMap((s) => [-3.95, 3.95].flatMap((z) => [
      ...bigWheel(s * 4.3, z, 3, 2.1, "#76ff03"),
      bx(s * 2.6, 1.6, z, 0.4, 2.4, 0.4, CHROME, steel), bx(s * 2.6, 2.9, z + 0.6, 0.35, 1.6, 0.35, "#76ff03", { collide: false, rx: 25 }),
      cyH(s * 1.8, 3.0, z, 0.5, 3.0, "#37474f", "x", { collide: false }),
    ])),
    ...[-1, 1].flatMap((s) => [bx(s * 3.22, 4.4, -1.5, 0.06, 0.9, 3.0, "#ff6d00", { collide: false }), wg(s * 3.22, 4.95, -0.2, 0.06, 0.6, 1.2, "#ffd600", 0, { collide: false })]),
    cyH(0, 3.0, 0, 0.8, 8.0, "#37474f", "z", { collide: false }),
  ]);
};
const derby = () => breakable([
  ...car({ color: "#90a4ae", trim: "#ffca28", roof: false }),
  bx(0, 0.4, -6.1, 6.8, 1.4, 0.5, "#455a64", steel), ...[-2.4, 0, 2.4].map((x) => wg(x, 0.4, -6.85, 0.8, 1.4, 1, "#ffca28", 0)),
  ...[-1, 1].map((s) => bx(s * 3.04, 1.3, 0.4, 0.06, 1.0, 3, "#ffca28", { collide: false })),
  bx(0, 5.3, 1.6, 5.2, 0.3, 0.3, "#455a64"), bx(-2.5, 2.4, 1.6, 0.3, 2.9, 0.3, "#455a64"), bx(2.5, 2.4, 1.6, 0.3, 2.9, 0.3, "#455a64"),
  bx(0, 5.3, -0.4, 0.3, 0.3, 4.0, "#455a64", { rx: 0 }), bx(0, 2.4, 2.9, 0.3, 0.3, 2.6, "#455a64"),
]);
/** samolot z samych klocków - w zderzeniu gubi skrzydła i ogon */
const blockPlane = () => breakable([
  ...[-4.5, -1.5, 1.5, 4.5].map((z) => bx(0, 3, z, 3, 2.6, 3, z === -4.5 ? "#d32f2f" : "#f5f5f5")),
  bx(0, 3.4, -6.5, 2, 1.8, 1, "#d32f2f"), bx(0, 4.2, -7.2, 0.5, 0.5, 0.4, CHROME),
  bx(0, 1.6, -7.5, 0.4, 5.8, 0.2, DARK, { collide: false }),
  ...[-1, 1].flatMap((s) => [3.5, 6.5, 9.5].map((x) => bx(s * x, 4.2, -1, 3, 0.4, 3.6, x === 9.5 ? "#d32f2f" : "#f5f5f5"))),
  ...[-1, 1].map((s) => bx(s * 3, 4.6, 6.5, 3, 0.3, 2.2, "#f5f5f5")),
  bx(0, 5.6, 6.8, 0.4, 3.2, 2.2, "#d32f2f"),
  bx(0, 5.6, 0.2, 1.8, 0.4, 1.8, SEAT, { kind: "seat", vehicle: "plane" }), bx(0, 6, 1.3, 1.8, 1.4, 0.4, SEAT), glassP(0, 5.6, -1.4, 2.6, 1.2, 0.2, { rx: 20 }),
  ...[-1, 1].flatMap((s) => [bx(s * 2.2, 1.2, -1, 0.3, 1.9, 0.3, DARK), ...wheelP(s * 2.4, -1, 1, 0.7)]),
  bx(0, 1, 5.2, 0.3, 2, 0.3, DARK), ...wheelP(0, 5.2, 0.7, 0.5),
]);

// ---------- Tor wyścigowy ----------
const ramp = (): MP[] => [
  wg(0, 0, 0, 12, 4, 14, "#ffb300", 180),
  ...[-5.85, 5.85].flatMap((x) => [wg(x, 0, 0, 0.3, 4.4, 14, "#455a64", 180, { collide: false }), bx(x, 0, 6.6, 0.35, 0.6, 0.8, "#37474f")]),
  ...Array.from({ length: 6 }, (_, i) => bx(-5 + i * 2, 4, -6.95, 2, 0.12, 0.1, i % 2 ? "#212121" : "#fdd835", { collide: false })),
  ...[-3.5, 3.5].flatMap((x) => [-3, 0.5, 4].map((z) => bx(x, 2 - (z * 4) / 14 - 0.02, z, 1.2, 0.08, 1.6, "#fff59d", { material: "neon", collide: false, rx: 16 }))),
];
const crashWall = (): MP[] => [0, 1, 2].flatMap((row) => [-6, -2, 2, 6].map((x, i) => bx(x + (row % 2) * 0.5, row * 2, 0, 4, 2, 2, (i + row) % 2 ? "#e53935" : "#fafafa", { dynamic: true })));
const tyres = (): MP[] => [-3, 0, 3].flatMap((x) => [0, 1, 2].map((i) => cy(x, i * 1.1, 0, 2.8, 1.1, i === 1 ? "#d32f2f" : "#212121", { dynamic: true })));
const cones = (): MP[] => [-6, -2, 2, 6].flatMap((x) => [bx(x, 0, 0, 1.6, 0.3, 1.6, "#212121", { dynamic: true }), cy(x, 0.3, 0, 0.9, 1.8, "#ff6d00", { dynamic: true })]);
const raceGate = (): MP[] => [
  ...[-1, 1].map((s) => bx(s * 10, 0, 0, 1.2, 10, 1.2, "#eceff1", steel)),
  ...Array.from({ length: 10 }, (_, i) => bx(-9 + i * 2, 10, 0, 2, 1.6, 0.6, i % 2 ? "#212121" : "#fafafa")),
  ...Array.from({ length: 10 }, (_, i) => bx(-9 + i * 2, 0, 0, 2, 0.1, 2, i % 2 ? "#fafafa" : "#212121", { collide: false })),
];

// ---------- Niszczarki (shred = rozrywa pojazdy) ----------
const zone = (x: number, y0: number, z: number, sx: number, sy: number, sz: number, o: MP = {}): MP => bx(x, y0, z, sx, sy, sz, "#ff1744", { material: "neon", transparency: 0.8, collide: false, shred: true, ...o });
const stripes = (x: number, y0: number, z: number, n: number): MP[] => Array.from({ length: n }, (_, i) => bx(x, y0, z - n + 1 + i * 2, 1.7, 0.6, 2, i % 2 ? "#212121" : "#fdd835"));
const shredder = (): MP[] => [
  ...[-8, 8].flatMap((x) => [bx(x, 0, 0, 1.5, 5, 10, "#455a64", steel), ...stripes(x, 5, 0, 5)]),
  ...[-2, 2].flatMap((z) => [
    cyH(0, 1, z, 2, 14.5, "#78909c", "x", { ...steel, collide: false }),
    ...Array.from({ length: 11 }, (_, i) => bx(-6.5 + i * 1.3, 1.6, z + (i % 2 ? 0.4 : -0.4), 0.5, 0.9, 0.5, "#cfd8dc", { rz: 45, collide: false, ...steel })),
  ]),
  zone(0, 0, 0, 14, 3, 6),
];
const press = (): MP[] => [
  ...[-8.5, 8.5].flatMap((x) => [bx(x, 0, 0, 2, 15, 3, "#fdd835", steel), bx(x, 0, 0, 3, 1, 9, "#37474f")]),
  bx(0, 15, 0, 19, 2, 4, "#fdd835", steel),
  bx(0, 9.5, 0, 14, 2.5, 8, "#546e7a", { ...steel, collide: false, shred: true, piston: [0, -9, 0] }),
  cy(0, 12, 0, 2, 3.5, "#cfd8dc", { ...steel, collide: false, piston: [0, -9, 0] }),
];
const crusher = (): MP[] => [
  ...[-1, 1].flatMap((s) => [
    bx(s * 10, 0, 0, 2, 7, 12, "#b71c1c", { ...steel, collide: false, shred: true, piston: [-s * 7, 0, 0] }),
    bx(s * 14, 0, 0, 4, 3, 6, "#37474f", steel),
  ]),
];
const saws = (): MP[] => [-6, 0, 6].flatMap((x, i) => [
  cy(x, 0, 0, 1.2, 0.8, "#263238"),
  ...[0, 45, 90, 135].map((ry) => bx(x, 0.8, 0, 5.4, 0.3, 0.7, i % 2 ? "#cfd8dc" : "#eceff1", { ry, spin: true, collide: false, ...steel })),
  zone(x, 0, 0, 5, 2, 5, { transparency: 1 }),
]);
const spikes = (): MP[] => [
  bx(0, 0, 0, 14, 0.4, 8, "#37474f"),
  ...[-5.5, -3.3, -1.1, 1.1, 3.3, 5.5].flatMap((x) => [-2.5, 0, 2.5].map((z) => bx(x, 0.1, z, 0.7, 1.2, 0.7, "#cfd8dc", { rz: 45, collide: false, ...steel }))),
  zone(0, 0, 0, 13, 1.8, 7, { transparency: 1 }),
];
const laserGate = (): MP[] => [
  ...[-17, 17].flatMap((x) => [bx(x, 0, 0, 2, 24, 2, "#263238", steel), neonP(x, 24, 0, 1.4, 1, 1.4, "#ff1744")]),
  ...[1.6, 7, 12.5, 18].map((y) => zone(0, y, 0, 32, 0.5, 0.5, { transparency: 0.1 })),
];
const rotor = (): MP[] => [
  cy(0, 0, 0, 3, 9, "#455a64", steel),
  ...[0, 60, 120].map((ry) => bx(0, 9, 0, 34, 0.8, 1.4, "#eceff1", { ry, spin: true, collide: false, ...steel })),
  zone(0, 8.4, 0, 32, 2, 32, { transparency: 1 }),
  ...[0, 90].map((ry) => bx(0, 9.8, 0, 4, 0.6, 4, "#d32f2f", { ry })),
];

/** [kategoria, id, nazwa, ikona, klocki] */
export const CAR_MODELS: [string, string, string, string, () => MP[]][] = [
  ["Auta", "hatchback", "Hatchback", "🚙", hatchback],
  ["Auta", "cabrio", "Kabriolet", "🚗", cabrio],
  ["Auta", "limo", "Limuzyna", "🚘", limo],
  ["Auta", "van", "Bus dostawczy", "🚐", van],
  ["Auta", "taxi", "Taksówka", "🚕", taxi],
  ["Auta", "formula", "Wyścigówka", "🏎️", formula],
  ["Służby", "police", "Radiowóz", "🚓", police],
  ["Służby", "ambulance", "Karetka", "🚑", ambulance],
  ["Służby", "firetruck", "Wóz strażacki", "🚒", firetruck],
  ["Rozwałka", "sport", "Sportowy (rozwala się)", "🏎️", sport],
  ["Rozwałka", "sedan", "Sedan (rozwala się)", "🚗", sedan],
  ["Rozwałka", "offroad", "Terenówka (rozwala się)", "🚙", offroad],
  ["Rozwałka", "pickup", "Pickup (rozwala się)", "🛻", pickup],
  ["Rozwałka", "monster", "Monster truck (rozwala się)", "🚜", monster],
  ["Rozwałka", "derby", "Auto do derby (rozwala się)", "💥", derby],
  ["Rozwałka", "plane", "Samolot (rozwala się)", "✈️", blockPlane],
  ["Niszczarki", "shredder", "Shredder", "🦷", shredder],
  ["Niszczarki", "press", "Prasa hydrauliczna", "🔨", press],
  ["Niszczarki", "crusher", "Zgniatarka", "🗜️", crusher],
  ["Niszczarki", "saws", "Piły tarczowe", "🪚", saws],
  ["Niszczarki", "spikes", "Kolce", "🔺", spikes],
  ["Niszczarki", "lasers", "Laserowa brama (samoloty)", "🔴", laserGate],
  ["Niszczarki", "rotor", "Wielki wirnik (samoloty)", "🌀", rotor],
  ["Tor wyścigowy", "ramp", "Rampa", "📐", ramp],
  ["Tor wyścigowy", "crashwall", "Ściana do rozbicia", "🧱", crashWall],
  ["Tor wyścigowy", "tyres", "Opony", "🛞", tyres],
  ["Tor wyścigowy", "cones", "Pachołki", "🚧", cones],
  ["Tor wyścigowy", "gate", "Brama start / meta", "🏁", raceGate],
];
