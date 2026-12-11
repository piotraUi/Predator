// Klockowe auta, pojazdy służb, pojazdy „na rozwałkę” (gubią części przy zderzeniach) i klocki na tor wyścigowy.
// Przód = -z, kierowca siedzi na klocku "seat".
import { bx, cy, cyH, glassP, neonP, wheelP, wg, type MP } from "./toolboxModels.ts";

const DARK = "#263238", SEAT = "#37474f", CHROME = "#cfd8dc";
const steel = { material: "metal" } as const;

interface CarSpec {
  color: string;
  trim?: string;
  /** szerokość, długość, promień koła */
  w?: number;
  l?: number;
  r?: number;
  /** dach ze słupkami (bez = kabriolet) */
  roof?: boolean;
  /** długość maski i bagażnika */
  hood?: number;
  tail?: number;
}

/** zwykłe auto złożone z wielu osobnych klocków - przy rozbiciu rozlatują się po kawałku */
function car(s: CarSpec): MP[] {
  const { color, trim = color, w = 6, l = 11, r = 1.15, roof = true, hood = 3.4, tail = 2.4 } = s;
  const base = r * 0.9;
  const mid = (hood - tail) / 2, cab = l - hood - tail;
  const front = -l / 2, back = l / 2;
  const p: MP[] = [bx(0, base - 0.3, 0, w - 0.8, 0.6, l - 0.6, "#1f2326")];
  for (const side of [-1, 1]) {
    // maska i bagażnik w połówkach, drzwi, błotniki
    p.push(bx((side * w) / 4, base + 0.3, front + hood / 2, w / 2, 1.3, hood, color, steel));
    p.push(bx((side * w) / 4, base + 0.3, back - tail / 2, w / 2, 1.3, tail, color, steel));
    p.push(bx(side * (w / 2 - 0.25), base + 0.3, mid, 0.5, 1.7, cab, color, steel));
    p.push(bx(side * (w / 2 - 0.2), base + 1.1, mid, 0.55, 0.25, cab * 0.9, trim, { collide: false }));
    p.push(neonP(side * (w / 2 - 1.1), base + 0.8, front - 0.1, 1.2, 0.6, 0.25, "#fff9c4"));
    p.push(neonP(side * (w / 2 - 1.1), base + 0.8, back + 0.1, 1.1, 0.5, 0.25, "#ff1744"));
    for (const z of [front + r + 0.7, back - r - 0.7]) p.push(...wheelP(side * (w / 2 + 0.1), z, r, 1));
  }
  p.push(bx(0, base - 0.1, front - 0.35, w + 0.2, 0.6, 0.6, CHROME, steel), bx(0, base - 0.1, back + 0.35, w + 0.2, 0.6, 0.6, CHROME, steel));
  p.push(bx(0, base + 0.5, front - 0.1, 2.4, 0.6, 0.2, "#1c2124"));
  // kokpit: deska, kierownica, fotele
  const dash = front + hood + 0.5;
  p.push(bx(0, base + 0.3, dash, w - 1, 1.4, 0.8, DARK), cyH(-1.3, base + 2, dash + 0.7, 1.2, 0.2, DARK, "z", { rx: 60, collide: false }));
  const seatZ = mid + 0.4;
  p.push(bx(-1.3, base + 0.3, seatZ, 1.9, 0.45, 1.8, SEAT, { kind: "seat", vehicle: "car" }));
  p.push(bx(-1.3, base + 0.75, seatZ + 1.1, 1.9, 1.5, 0.4, SEAT), bx(1.3, base + 0.3, seatZ, 1.9, 0.45, 1.8, SEAT), bx(1.3, base + 0.75, seatZ + 1.1, 1.9, 1.5, 0.4, SEAT));
  p.push(glassP(0, base + 1.8, dash - 0.2, w - 0.8, 1.7, 0.2, { rx: 20 }));
  if (roof) {
    const top = base + 5.1;
    for (const side of [-1, 1]) {
      p.push(bx(side * (w / 2 - 0.3), base + 2, back - tail - 0.3, 0.35, top - base - 2, 0.4, trim));
      p.push(bx(side * (w / 2 - 0.3), base + 2, dash + 0.2, 0.3, top - base - 2, 0.3, trim, { collide: false }));
    }
    p.push(bx(0, top, (dash + back - tail) / 2, w, 0.4, back - tail - dash + 0.2, color, steel));
  }
  return p;
}

const breakable = (parts: MP[]): MP[] => parts.map((q) => (q.kind === "seat" && q.vehicle ? { ...q, breakable: true } : q));

// ---------- Auta ----------
const hatchback = () => car({ color: "#1e88e5", l: 9.6, hood: 2.8, tail: 1.4 });
const cabrio = () => car({ color: "#ec407a", roof: false });
const limo = () => [...car({ color: "#212121", trim: CHROME, l: 18, hood: 3.8, tail: 3 }), ...[-3, 3].flatMap((z) => [-1, 1].map((s) => glassP(s * 2.7, 4.2, z, 0.15, 1.4, 3.4)))];
const van = (): MP[] => [...car({ color: "#eceff1", trim: "#90a4ae", l: 12, hood: 2.4, tail: 4.6 }), bx(0, 2.6, 3.8, 6, 3.5, 4.4, "#eceff1", steel)];
const taxi = (): MP[] => [...car({ color: "#fbc02d", trim: "#212121" }), neonP(0, 6.55, 0.4, 2.2, 0.8, 1, "#fff59d")];
const formula = (): MP[] => {
  const C = "#e53935";
  const p: MP[] = [bx(0, 0.8, 0, 2.6, 0.8, 9, C, steel), wg(0, 0.8, -5.5, 2.2, 0.8, 2, C, 0, steel), bx(0, 0.7, -6.8, 6.4, 0.25, 1.1, DARK)];
  p.push(bx(0, 1.6, -2.4, 1.8, 0.5, 3, C, steel), bx(0, 1.6, 2.9, 2.4, 1.2, 2.6, C, steel), bx(0, 2.8, 3.4, 1.4, 0.8, 1.4, DARK));
  for (const s of [-1, 1]) {
    p.push(bx(s * 2, 0.8, 1, 1.2, 0.9, 3.6, C, steel), bx(s * 2.6, 1.7, 4.7, 0.25, 1.9, 1.2, DARK));
    for (const z of [-3.6, 3.4]) p.push(...wheelP(s * 3.1, z, 1.2, 1.4, "#fdd835"), bx(s * 1.8, 1.1, z, 1.8, 0.2, 0.3, CHROME, { collide: false }));
  }
  p.push(bx(0, 3.5, 4.8, 6, 0.3, 1.4, DARK), bx(0, 1.6, 0.2, 1.6, 0.4, 1.8, SEAT, { kind: "seat", vehicle: "car" }), bx(0, 2, 1.3, 1.6, 1.1, 0.4, SEAT));
  return p;
};

// ---------- Służby ----------
const police = (): MP[] => [
  ...car({ color: "#eceff1", trim: "#1a237e" }),
  bx(0, 6.55, 0.4, 3.4, 0.25, 1, DARK), neonP(-1, 6.8, 0.4, 1.2, 0.55, 0.9, "#2962ff"), neonP(1, 6.8, 0.4, 1.2, 0.55, 0.9, "#ff1744"),
  ...[-1, 1].map((s) => bx(s * 3.05, 1.6, 0.4, 0.15, 1, 3.6, "#1a237e", { collide: false })),
];
const ambulance = (): MP[] => [
  ...car({ color: "#fafafa", trim: "#d32f2f", l: 12, hood: 2.8, tail: 4.8, w: 6.4 }),
  bx(0, 2.6, 3.7, 6.4, 3.9, 4.6, "#fafafa"),
  ...[-1, 1].flatMap((s) => [bx(s * 3.25, 4, 3.7, 0.1, 0.7, 2.4, "#d32f2f", { collide: false }), bx(s * 3.25, 3.15, 3.7, 0.1, 2.4, 0.7, "#d32f2f", { collide: false })]),
  neonP(-1.6, 6.55, 3.7, 1.4, 0.6, 1, "#2962ff"), neonP(1.6, 6.55, 3.7, 1.4, 0.6, 1, "#ff1744"),
];
const firetruck = (): MP[] => {
  const p = [...car({ color: "#d32f2f", trim: "#fdd835", l: 17, hood: 2, tail: 9, w: 6.8, r: 1.5 })];
  p.push(bx(0, 3, 4.2, 6.8, 2.4, 8.4, "#d32f2f", steel));
  for (const s of [-1, 1]) {
    p.push(bx(s * 1.2, 5.9, 3.2, 0.3, 0.3, 11, CHROME, steel), bx(s * 3.45, 3.4, 4.2, 0.15, 1.6, 7, CHROME, { collide: false, ...steel }));
    p.push(...wheelP(s * 3.5, 2.4, 1.5, 1));
  }
  for (let z = -2; z <= 8.4; z += 1.3) p.push(bx(0, 6, z, 2.4, 0.15, 0.25, CHROME, { collide: false }));
  p.push(bx(0, 5.4, 3, 1.4, 0.5, 1.4, DARK), neonP(-1.4, 7, -3.2, 1.2, 0.6, 1, "#2962ff"), neonP(1.4, 7, -3.2, 1.2, 0.6, 1, "#ff1744"));
  return p;
};

// ---------- Rozwałka ----------
const sport = () => breakable([
  ...car({ color: "#ff6f00", trim: "#212121", roof: false, r: 1.1, hood: 4, tail: 2.6 }),
  bx(-2.2, 2.6, 4.9, 0.3, 1, 0.8, DARK), bx(2.2, 2.6, 4.9, 0.3, 1, 0.8, DARK), bx(0, 3.6, 5, 6.4, 0.3, 1.2, "#212121"),
]);
const sedan = () => breakable(car({ color: "#43a047", l: 12, hood: 3.6, tail: 3 }));
const offroad = () => breakable([
  ...car({ color: "#6d4c41", trim: "#212121", r: 1.8, w: 6.6, hood: 3, tail: 1.6 }),
  bx(0, 1.8, -6.5, 4.6, 2, 0.4, DARK, steel), ...[-1.8, -0.6, 0.6, 1.8].map((x) => neonP(x, 7.1, -0.6, 0.8, 0.6, 0.5, "#fff9c4")),
  ...wheelP(0.4, 6.4, 1.3, 0.9),
]);
const pickup = () => breakable([
  ...car({ color: "#c62828", l: 13, hood: 3.2, tail: 5.4 }),
  ...[-1, 1].map((s) => bx(s * 2.75, 2.6, 3.8, 0.5, 1.4, 5.4, "#c62828", steel)),
  bx(0, 2.6, 6.3, 5, 1.4, 0.4, "#c62828", steel), bx(0, 2.6, 4.4, 2.4, 1.6, 2, "#a1887f", { texture: "planks" }),
]);
const monster = () => breakable([
  ...car({ color: "#7b1fa2", trim: "#76ff03", r: 3, w: 6.4, l: 12, hood: 3.4, tail: 2.8 }),
  ...[-1, 1].flatMap((s) => [-2.3, 2.3].map((z) => bx(s * 2.4, 1.2, z, 0.5, 1.9, 0.5, CHROME, steel))),
]);
const derby = () => breakable([
  ...car({ color: "#90a4ae", trim: "#ffca28", roof: false }),
  bx(0, 1.2, -6.4, 6.8, 1.2, 0.6, "#455a64", steel), ...[-2.4, 0, 2.4].map((x) => wg(x, 1.2, -7.1, 0.8, 1.2, 1, "#ffca28", 0)),
  ...[-1, 1].map((s) => bx(s * 3.1, 1.8, 0.4, 0.2, 1.4, 3, "#ffca28", { collide: false })),
  bx(0, 5.4, 2.4, 5.4, 0.3, 0.3, "#455a64"), bx(-2.6, 2.5, 2.4, 0.3, 3, 0.3, "#455a64"), bx(2.6, 2.5, 2.4, 0.3, 3, 0.3, "#455a64"),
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
const ramp = (): MP[] => [wg(0, 0, 0, 12, 4, 14, "#ffb300", 180), ...[-5.7, 5.7].map((x) => bx(x, 0, 0, 0.6, 0.6, 14, "#455a64", { collide: false }))];
const crashWall = (): MP[] => [0, 1, 2].flatMap((row) => [-6, -2, 2, 6].map((x) => bx(x + (row % 2) * 0.5, row * 2, 0, 4, 2, 2, (x / 4 + row) % 2 ? "#e53935" : "#fafafa", { dynamic: true })));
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
