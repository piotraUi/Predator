// Predator City - gra społeczna: plac z fontanną, kawiarnia z ogródkiem, ratusz z wieżą zegarową i pracami,
// park z placem zabaw i stawem, klub disco, osiedle domków, auta do jazdy, listonosz chodzący po chodniku,
// 10 złotych kaczek do znalezienia, wypłaty co 30 s, doba trwająca 8 minut i latarnie zapalane nocą.
// Mapa budowana z kodu (te same klocki, co w Studio), a logika w kilku małych skryptach Lua.
import { makeAnim } from "../anim.ts";
import { DEFAULT_AVATAR } from "../catalog.ts";
import type { GuiDef, GuiEl } from "../gui.ts";
import type { Accessory, AnimDef, BadgeDef, CharacterDef, Part, ToolDef, WorldData, WorldScript, WorldSound } from "../types.ts";
import { makePart, makeTool, newId, spawnPart, welcomeBadge } from "../world.ts";
import { stamp, synth } from "./kit.ts";

type Opts = Partial<Part>;

/** miejsca złotych kaczek (x, wysokość podłoża, z) - schowane w zakamarkach miasta */
export const DUCKS: [number, number, number][] = [
  [-60, 0.8, -49],   // w ratuszu w kącie za tablicami prac
  [50, 0.8, -43],    // w kawiarni za ladą
  [-56, 0.8, 50],    // w disco za sceną
  [88, 0.3, 80],     // w parku w kącie przy stawie
  [60, 0.3, 26],     // w parku przy wejściu
  [0, 0.2, -142],    // na końcu ulicy na północy
  [0, 0.2, 142],     // na końcu ulicy na południu
  [142, 0.2, 0],     // na końcu ulicy na wschodzie
  [-142, 0.2, 0],    // na końcu ulicy na zachodzie
  [-19, 0, -110],    // między domkami
];
/** granica miasta (niewidzialna ściana) */
const EDGE = 150;

export function demoCity(): WorldData {
  const parts: Part[] = [];
  const box = (name: string, x: number, y: number, z: number, sx: number, sy: number, sz: number, color: string, o: Opts = {}) => {
    const p = makePart({ name, x, y, z, sx, sy, sz, color, ...o });
    parts.push(p);
    return p;
  };
  /** klocek stojący na wysokości `base` */
  const stand = (name: string, x: number, base: number, z: number, sx: number, sy: number, sz: number, color: string, o: Opts = {}) =>
    box(name, x, base + sy / 2, z, sx, sy, sz, color, o);

  // ---------- teren, drogi, chodniki ----------
  box("Trawa", 0, -0.5, 0, 512, 1, 512, "#5b9a3c", { texture: "grass", locked: true });
  const ROAD = "#3a3b40";
  const WALK = "#c4beb3";
  box("Ulica", 0, 0.1, 0, EDGE * 2, 0.2, 14, ROAD, { texture: "concrete" });
  box("Ulica", 0, 0.1, 0, 14, 0.2, EDGE * 2, ROAD, { texture: "concrete" });
  for (const s of [-1, 1]) {
    box("Chodnik", 0, 0.25, s * 9.5, EDGE * 2, 0.5, 5, WALK, { texture: "tiles" });
    box("Chodnik", s * 9.5, 0.25, 0, 5, 0.5, EDGE * 2, WALK, { texture: "tiles" });
  }
  // przerywane pasy i przejścia dla pieszych przy placu
  for (let t = -EDGE + 5; t <= EDGE - 5; t += 10) {
    if (Math.abs(t) < 32) continue;
    box("Pasy", t, 0.22, 0, 4, 0.05, 0.5, "#f1e05a", { collide: false });
    box("Pasy", 0, 0.22, t, 0.5, 0.05, 4, "#f1e05a", { collide: false });
  }
  for (const s of [-1, 1])
    for (let k = -3; k <= 3; k++) {
      box("Zebra", s * 26, 0.22, k * 2, 3, 0.05, 1, "#f5f5f5", { collide: false });
      box("Zebra", k * 2, 0.22, s * 26, 1, 0.05, 3, "#f5f5f5", { collide: false });
    }

  // ---------- plac z fontanną ----------
  const PLAZA = 22;
  box("Plac", 0, 0.3, 0, PLAZA * 2, 0.6, PLAZA * 2, "#d7cfc2", { texture: "cobble" });
  box("Krawężnik placu", 0, 0.62, 0, 30, 0.04, 30, "#bfb5a5", { collide: false, shape: "cylinder" });
  stand("Fontanna", 0, 0.6, 0, 14, 1.4, 14, "#9e9e9e", { shape: "cylinder", texture: "stone" });
  stand("Woda", 0, 2.0, 0, 12.4, 0.3, 12.4, "#29b6f6", { shape: "cylinder", material: "glass", collide: false, transparency: 0.2 });
  stand("Fontanna", 0, 2.0, 0, 2, 4, 2, "#bdbdbd", { shape: "cylinder", texture: "stone" });
  stand("Fontanna Góra", 0, 6.0, 0, 4.5, 0.6, 4.5, "#bdbdbd", { shape: "cylinder", texture: "stone" });
  box("Tryskacz", 0, 7.2, 0, 1.2, 1.6, 1.2, "#81d4fa", { shape: "sphere", material: "neon", collide: false, emitter: "splash", light: { color: "#bfe9ff", range: 22, brightness: 0.8 } });
  // spawny dookoła fontanny
  for (const [x, z] of [[-12, 0], [12, 0], [0, -12], [0, 12]]) {
    const s = spawnPart(x, z);
    s.y = 0.7;
    s.sy = 0.2;
    s.sx = s.sz = 4;
    s.color = "#c8bfb0";
    s.texture = "checker";
    parts.push(s);
  }
  // ławki zwrócone do fontanny i kwietniki w rogach placu
  stamp(parts, "bench", 0, -17, 180, { y: 0.6 });
  stamp(parts, "bench", 0, 17, 0, { y: 0.6 });
  stamp(parts, "bench", -17, 0, 270, { y: 0.6 });
  stamp(parts, "bench", 17, 0, 90, { y: 0.6 });
  for (const [x, z, seed] of [[-14.5, -14.5, 2], [14.5, -14.5, 5], [-14.5, 14.5, 8], [14.5, 14.5, 11]] as const) stamp(parts, "flowers", x, z, 0, { y: 0.6, seed });
  // tablica z mapą miasta
  stand("Tablica miasta", 0, 0.6, -21, 7, 4, 0.4, "#2b2d42", { label: "🗺 Ratusz NW · Kawiarnia NE · Disco SW · Park SE" });
  stand("Nogi tablicy", 0, 0.6, -21, 6, 0.6, 0.3, "#4e342e");

  // ---------- latarnie (świecą nocą, skrypt „Dzień i noc” zmienia ich kolor) ----------
  const lamp = (x: number, z: number, armX: number, armZ: number) => {
    stand("Słup", x, 0.5, z, 0.5, 9, 0.5, "#37474f", { shape: "cylinder", material: "metal" });
    stand("Podstawa słupa", x, 0.5, z, 1, 0.8, 1, "#263238", { shape: "cylinder" });
    box("Ramię latarni", x + armX * 0.9, 9.3, z + armZ * 0.9, armX ? 2 : 0.3, 0.3, armZ ? 2 : 0.3, "#37474f", { material: "metal" });
    box("Lampa", x + armX * 1.8, 8.9, z + armZ * 1.8, 1.2, 0.6, 1.2, "#9e9e9e", { material: "neon", collide: false, light: { color: "#ffe9a8", range: 22, brightness: 0.9 } });
  };
  for (let t = -135; t <= 135; t += 30) {
    if (Math.abs(t) < 30) continue;
    const s = (t / 30) % 2 ? 1 : -1;
    lamp(t, s * 11.3, 0, -s);
    lamp(s * 11.3, t, -s, 0);
  }
  for (const [x, z] of [[-20, -20], [20, -20], [-20, 20], [20, 20]]) lamp(x, z, -Math.sign(x), 0);

  // ---------- budynki z prawdziwymi oknami ----------
  const DOOR_W = 5;
  const DOOR_H = 7;
  const FLOOR = 0.8;
  type Side = "n" | "s" | "e" | "w";
  /** Budynek: podłoga, 4 ściany z otworami na okna (z szybami) i drzwi ("Drzwi <nazwa>"), dach z attyką i gzymsem. */
  const building = (name: string, cx: number, cz: number, w: number, d: number, h: number, wall: string, roof: string, door: Side, accent: string, o: { brick?: boolean } = {}) => {
    stand("Podłoga " + name, cx, 0, cz, w, FLOOR, d, "#e0d7c6", { texture: "planks" });
    const t = 1;
    const rows = h >= 15 ? [3, 10.5] : [3];
    const WIN_W = 3, WIN_H = 3.6;
    const tex: Opts = o.brick ? { texture: "brick" } : { texture: "concrete" };
    for (const side of ["n", "s", "e", "w"] as const) {
      const alongX = side === "n" || side === "s";
      const len = alongX ? w : d - 2 * t;
      const out = side === "s" || side === "e" ? 1 : -1;
      const px = side === "e" ? cx + w / 2 - t / 2 : side === "w" ? cx - w / 2 + t / 2 : cx;
      const pz = side === "s" ? cz + d / 2 - t / 2 : side === "n" ? cz - d / 2 + t / 2 : cz;
      /** punkt na ścianie: u = odległość od środka wzdłuż ściany */
      const at = (u: number): [number, number] => (alongX ? [px + u, pz] : [px, pz + u]);
      const seg = (u: number, len2: number, y0: number, y1: number) => {
        if (len2 <= 0.05 || y1 - y0 <= 0.05) return;
        const [x, z] = at(u);
        stand("Ściana " + name, x, FLOOR + y0, z, alongX ? len2 : t, y1 - y0, alongX ? t : len2, wall, tex);
      };
      // otwory: drzwi na środku ściany frontowej, okna co ~7 jednostek
      const openings: { u: number; w: number; holes: [number, number][]; door?: boolean }[] = [];
      if (side === door) openings.push({ u: 0, w: DOOR_W, holes: [[0, DOOR_H]], door: true });
      const n = Math.max(1, Math.floor((len - 4) / 7));
      for (let k = 0; k < n; k++) {
        const u = -len / 2 + 2 + ((k + 0.5) * (len - 4)) / n;
        if (side === door && Math.abs(u) < DOOR_W / 2 + WIN_W / 2 + 1) continue;
        openings.push({ u, w: WIN_W, holes: rows.map((b) => [b, b + WIN_H] as [number, number]) });
      }
      openings.sort((a, b) => a.u - b.u);
      let cur = -len / 2;
      for (const op of openings) {
        const a = op.u - op.w / 2, b = op.u + op.w / 2;
        seg((cur + a) / 2, a - cur, 0, h);
        let y = 0;
        for (const [y0, y1] of op.holes) {
          seg(op.u, op.w, y, y0);
          y = y1;
          if (op.door) continue;
          const [gx, gz] = at(op.u);
          stand("Szyba", gx, FLOOR + y0, gz, alongX ? op.w : 0.2, y1 - y0, alongX ? 0.2 : op.w, "#9fd6f5", { material: "glass", transparency: 0.35 });
          // parapet od zewnątrz
          const [sx2, sz2] = alongX ? [gx, gz + out * 0.7] : [gx + out * 0.7, gz];
          stand("Parapet", sx2, FLOOR + y0 - 0.3, sz2, alongX ? op.w + 0.6 : 0.4, 0.3, alongX ? 0.4 : op.w + 0.6, "#efebe9");
        }
        seg(op.u, op.w, y, h);
        if (op.door) {
          const [dx, dz] = at(op.u);
          stand("Drzwi " + name, dx, FLOOR, dz, alongX ? DOOR_W : 0.6, DOOR_H, alongX ? 0.6 : DOOR_W, "#6d4c41", { texture: "planks" });
          // daszek nad drzwiami
          const [cx2, cz2] = alongX ? [dx, dz + out * 1.6] : [dx + out * 1.6, dz];
          stand("Daszek " + name, cx2, FLOOR + DOOR_H + 0.4, cz2, alongX ? DOOR_W + 2 : 2.4, 0.4, alongX ? 2.4 : DOOR_W + 2, accent);
        }
        cur = b;
      }
      seg((cur + len / 2) / 2, len / 2 - cur, 0, h);
    }
    // dach, gzyms i attyka
    const top = FLOOR + h;
    stand("Dach " + name, cx, top, cz, w + 1, 0.8, d + 1, roof, { texture: "concrete" });
    stand("Gzyms " + name, cx, top - 0.6, cz, w + 1.4, 0.6, d + 1.4, accent);
    for (const s of [-1, 1]) {
      stand("Attyka", cx, top + 0.8, cz + s * (d / 2 + 0.2), w + 1, 1, 0.6, wall, tex);
      stand("Attyka", cx + s * (w / 2 + 0.2), top + 0.8, cz, 0.6, 1, d - 0.2, wall, tex);
    }
    // klimatyzator na dachu i lampa pod sufitem
    stand("Klimatyzator", cx + w / 4, top + 0.8, cz - d / 4, 3, 1.6, 2.4, "#b0bec5", { material: "metal" });
    box("Lampa sufitowa", cx, top - 0.25, cz, 4, 0.3, 1.2, "#fffde7", { material: "neon", collide: false, light: { color: "#fff4d6", range: Math.max(w, d), brightness: 0.7 } });
    return top;
  };

  // ---------- kawiarnia (północny wschód) z ogródkiem ----------
  building("Kawiarnia", 42, -36, 28, 20, 11, "#d7a86e", "#6d4c41", "s", "#ff7043", { brick: true });
  stand("Szyld Kawiarnia", 42, 12.4, -25.3, 12, 1.6, 0.4, "#ff7043", { material: "neon", label: "☕ Kawiarnia" });
  // markiza w paski nad witryną
  for (let k = 0; k < 8; k++) stand("Markiza", 30.45 + k * 3.3, 8.6, -24.2, 3.3, 0.3, 3, k % 2 ? "#ffffff" : "#e53935");
  stand("Lada", 42, FLOOR, -40, 16, 3, 2.5, "#5d4037", { texture: "planks" });
  stand("Blat", 42, FLOOR + 3, -40, 16.4, 0.3, 2.9, "#efebe9");
  stand("Ekspres", 36, FLOOR + 3.3, -40.5, 2, 1.6, 1.4, "#212121", { material: "metal" });
  stand("Półka z ciastkami", 48, FLOOR + 3.3, -40.5, 3, 1, 1.4, "#ffccbc", { material: "glass", transparency: 0.3 });
  // stoliki w środku i w ogródku (krzesła to miejsca do siedzenia)
  const cafeTable = (x: number, z: number, base: number, umbrella: boolean) => {
    stand("Stolik", x, base + 2.1, z, 3, 0.3, 3, "#fafafa", { shape: "cylinder" });
    stand("Stolik noga", x, base, z, 0.4, 2.1, 0.4, "#424242", { shape: "cylinder" });
    for (const s of [-1, 1]) stand("Krzesło", x + s * 2.6, base, z, 1.6, 1.2, 1.6, "#ff8a65", { kind: "seat" });
    if (umbrella) {
      stand("Parasol", x, base + 2.4, z, 0.3, 4.4, 0.3, "#eeeeee", { shape: "cylinder" });
      stand("Parasol", x, base + 6.8, z, 6, 0.5, 6, "#e53935", { shape: "cylinder" });
    }
  };
  for (const x of [34, 50]) cafeTable(x, -31, FLOOR, false);
  for (const x of [33, 42, 51]) cafeTable(x, -19, 0, true);
  for (const s of [-1, 1]) stand("Donica", 42 + s * 14, 0, -19, 2, 1.4, 2, "#8d6e63", { texture: "planks" });
  for (const s of [-1, 1]) box("Krzew", 42 + s * 14, 2.2, -19, 2.4, 2, 2.4, "#43a047", { shape: "sphere", collide: false });

  // ---------- ratusz (północny zachód) z wieżą zegarową ----------
  const rTop = building("Ratusz", -44, -40, 38, 24, 16, "#eceff1", "#546e7a", "s", "#ffd54f");
  for (let k = 0; k < 3; k++) stand("Schody Ratusz", -44, k * 0.27, -26.5 - k * 0.4, 16 - k * 2, 0.27, 3 - k * 0.8, "#cfd8dc", { texture: "stone" });
  for (const x of [-56, -50, -38, -32]) stand("Kolumna", x, 0, -26.5, 1.6, 16.8, 1.6, "#ffffff", { shape: "cylinder", texture: "stone" });
  stand("Portyk", -44, 16.8, -26.5, 28, 1, 3.4, "#eceff1", { texture: "stone" });
  stand("Tympanon", -44, 17.8, -26.5, 20, 1.4, 3, "#eceff1", { texture: "stone" });
  stand("Tympanon", -44, 19.2, -26.5, 12, 1.4, 2.6, "#eceff1", { texture: "stone" });
  stand("Szyld Ratusz", -44, 13.6, -27.6, 14, 1.6, 0.4, "#ffd54f", { material: "neon", label: "🏛 Ratusz - prace" });
  // wieża zegarowa na dachu
  stand("Wieża zegarowa", -44, rTop + 0.8, -42, 7, 10, 7, "#cfd8dc", { texture: "stone" });
  box("Zegar", -44, rTop + 7, -45.6, 4.4, 4.4, 0.3, "#fffde7", { shape: "cylinder", rx: 90, material: "neon" });
  box("Wskazówka", -44, rTop + 7.6, -45.8, 0.3, 1.8, 0.1, "#212121");
  box("Wskazówka", -43.4, rTop + 7, -45.8, 1.4, 0.3, 0.1, "#212121");
  stand("Dach wieży", -44, rTop + 10.8, -42, 8, 1, 8, "#546e7a");
  stand("Dach wieży", -44, rTop + 11.8, -42, 5.5, 1.4, 5.5, "#546e7a");
  stand("Dach wieży", -44, rTop + 13.2, -42, 3, 1.4, 3, "#546e7a");
  stand("Maszt", -44, rTop + 14.6, -42, 0.3, 5, 0.3, "#e0e0e0", { shape: "cylinder", material: "metal" });
  box("Flaga miasta", -42.9, rTop + 18.6, -42, 2, 1.3, 0.1, "#e53935");

  // ---------- park (południowy wschód) ----------
  stand("Park", 58, 0, 52, 76, 0.3, 68, "#4caf50", { texture: "grass" });
  stand("Ścieżka", 58, 0.3, 52, 4, 0.05, 68, "#d7ccc8", { texture: "dirt", collide: false });
  stand("Ścieżka", 58, 0.3, 52, 76, 0.05, 4, "#d7ccc8", { texture: "dirt", collide: false });
  // staw z brzegiem, kaczuszkami i fontanną
  stand("Brzeg stawu", 80, 0.3, 72, 22, 0.6, 16, "#9e9e9e", { shape: "cylinder", texture: "stone" });
  stand("Staw", 80, 0.9, 72, 20, 0.1, 14, "#29b6f6", { shape: "cylinder", material: "glass", collide: false, transparency: 0.15 });
  box("Fontanna w stawie", 80, 1.4, 72, 0.8, 0.8, 0.8, "#b3e5fc", { shape: "sphere", collide: false, emitter: "splash" });
  for (const [x, z] of [[75, 70], [84, 75], [78, 76]]) {
    box("Kaczuszka", x, 1.3, z, 1, 0.8, 1.4, "#ffeb3b", { shape: "sphere", collide: false });
    box("Kaczuszka", x, 1.9, z - 0.5, 0.6, 0.6, 0.6, "#ffeb3b", { shape: "sphere", collide: false });
  }
  // drzewa różnych gatunków
  const KINDS = ["oak", "birch", "pine", "oak"];
  [[28, 26], [30, 76], [44, 80], [90, 26], [92, 44], [66, 82], [36, 62], [52, 67], [92, 60], [28, 40]].forEach(([x, z], i) =>
    stamp(parts, "tree", x, z, (i * 47) % 360, { y: 0.3, seed: 20 + i, opts: { kind: KINDS[i % KINDS.length], h: 12 + (i % 4) * 2 } }),
  );
  // plac zabaw
  stamp(parts, "slide", 44, 46, 180, { y: 0.3, seed: 3 });
  stamp(parts, "swing", 72, 28, 0, { y: 0.3, seed: 4 });
  stand("Trampolina", 34, 0.3, 48, 6, 0.8, 6, "#ff66cc", { kind: "bounce", material: "neon" });
  stand("Rama trampoliny", 34, 0.3, 48, 7, 0.5, 7, "#455a64", { shape: "cylinder", material: "metal" });
  stand("Piaskownica", 48, 0.3, 30, 8, 0.6, 8, "#ffe082", { texture: "sand" });
  stamp(parts, "gazebo", 74, 52, 0, { y: 0.3, seed: 6 });
  stamp(parts, "bench", 66, 40, 0, { y: 0.3 });
  stamp(parts, "bench", 50, 60, 0, { y: 0.3 });
  // żywopłot dookoła parku z wejściami przy ścieżkach
  for (const [x, z, sx, sz] of [[38, 18.6, 36, 1.2], [78, 18.6, 36, 1.2], [38, 85.4, 36, 1.2], [78, 85.4, 36, 1.2], [20.6, 34.3, 1.2, 31.4], [20.6, 69.7, 1.2, 31.4], [95.4, 34.3, 1.2, 31.4], [95.4, 69.7, 1.2, 31.4]])
    stand("Żywopłot", x, 0.3, z, sx, 1.6, sz, "#2e7d32");

  // ---------- klub disco (południowy zachód) ----------
  const dTop = building("Disco", -44, 40, 32, 28, 12, "#311b92", "#1a0033", "n", "#e040fb");
  stand("Szyld Disco", -44, 13.2, 25.3, 14, 1.6, 0.4, "#e040fb", { material: "neon", label: "🪩 Klub Disco" });
  for (const s of [-1, 1]) stand("Neon", -44 + s * 16.3, 0.8, 25.8, 0.3, dTop - 1, 0.3, s < 0 ? "#00e5ff" : "#ff4081", { material: "neon" });
  const tiles = ["#e91e63", "#2196f3", "#ffeb3b", "#4caf50"];
  let n = 0;
  for (let ix = 0; ix < 4; ix++)
    for (let iz = 0; iz < 4; iz++)
      stand("Parkiet" + ((n++ % 4) + 1), -50 + ix * 4, FLOOR, 30 + iz * 4, 3.9, 0.2, 3.9, tiles[(ix + iz) % 4], { material: "neon" });
  stand("Scena DJ", -44, FLOOR, 50, 12, 1.6, 4, "#212121", { texture: "metal" });
  stand("Konsola DJ", -44, FLOOR + 1.6, 48.8, 5, 1.2, 1.4, "#424242");
  for (const s of [-1, 1]) stand("Głośnik", -44 + s * 8, FLOOR, 51, 2.4, 5, 2.4, "#1a1a1a", { texture: "metal" });
  box("Kula disco", -44, 10.5, 40, 2.4, 2.4, 2.4, "#e0e0e0", { shape: "sphere", material: "metal", spin: true, collide: false, light: { color: "#ff80ff", range: 24, brightness: 1 } });
  box("Linka kuli", -44, 11.9, 40, 0.1, 0.6, 0.1, "#9e9e9e", { collide: false });

  // ---------- osiedle domków (gotowe domy z biblioteki, drzwi od strony ulicy) ----------
  const HOUSES: { x: number; z: number; yaw: number; wall: string; roof: string; seed: number }[] = [
    { x: -32, z: -75, yaw: 270, wall: "beige", roof: "red", seed: 31 },
    { x: 32, z: -75, yaw: 90, wall: "yellow", roof: "brown", seed: 32 },
    { x: -32, z: -112, yaw: 270, wall: "blue", roof: "gray", seed: 33 },
    { x: 32, z: -112, yaw: 90, wall: "pink", roof: "red", seed: 34 },
    { x: -32, z: 100, yaw: 270, wall: "white", roof: "blue", seed: 35 },
    { x: 32, z: 112, yaw: 90, wall: "green", roof: "brown", seed: 36 },
    { x: -32, z: 132, yaw: 270, wall: "orange", roof: "gray", seed: 37 },
  ];
  HOUSES.forEach((h, i) => {
    stamp(parts, "house", h.x, h.z, h.yaw, { seed: h.seed, opts: { w: 18, d: 14, floors: 1, roof: "gable", wallKey: h.wall, roofKey: h.roof, chimney: i % 2 === 0, porch: true, fence: false } });
    // skrzynka na listy przy chodniku
    const sx = Math.sign(-h.x);
    stand("Skrzynka na listy", h.x + sx * 16.5, 0, h.z + 6, 0.3, 3, 0.3, "#5d4037");
    stand("Skrzynka na listy", h.x + sx * 16.5, 3, h.z + 6, 1, 0.8, 0.7, "#c62828");
  });
  // drzewa między domkami
  [[-32, -93], [32, -93], [-32, 116], [32, 94], [32, 130]].forEach(([x, z], i) => stamp(parts, "tree", x, z, i * 70, { seed: 60 + i, opts: { kind: i % 2 ? "birch" : "oak", h: 14 } }));

  // ---------- auta do jazdy (wsiądź na fotel kierowcy) ----------
  for (const [x, z, yaw, colorKey, seed] of [[34, 3.5, 90, "red", 1], [-62, -3.5, 270, "blue", 2], [3.5, -48, 0, "yellow", 3], [-3.5, 56, 180, "green", 4]] as const)
    stamp(parts, "car", x, z, yaw, { y: 0.2, seed, opts: { colorKey }, group: true, over: { breakable: true } });

  // ---------- granica miasta: niewidzialne ściany i las dookoła ----------
  for (const [x, z, sx, sz] of [[0, -EDGE, EDGE * 2, 1], [0, EDGE, EDGE * 2, 1], [-EDGE, 0, 1, EDGE * 2], [EDGE, 0, 1, EDGE * 2]] as const)
    box("Granica", x, 15, z, sx, 30, sz, "#ffffff", { transparency: 1 });
  for (let k = 0; k < 28; k++) {
    const a = (k / 28) * Math.PI * 2;
    const r = EDGE + 12 + (k % 3) * 6;
    stamp(parts, "tree", Math.round(Math.cos(a) * r), Math.round(Math.sin(a) * r), k * 37, { seed: 100 + k, opts: { kind: k % 2 ? "pine" : "oak", h: 14 + (k % 4) * 2 } });
  }
  // znaki na końcach ulic
  for (const [x, z, ry] of [[0, -EDGE + 3, 0], [0, EDGE - 3, 180], [EDGE - 3, 0, 90], [-EDGE + 3, 0, 270]] as const)
    stand("Znak końca miasta", x + (ry % 180 ? 0 : 9.5), 0.5, z + (ry % 180 ? 9.5 : 0), 3, 2, 0.3, "#1565c0", { ry, label: "Koniec Predator City" });

  // ---------- złote kaczki do znalezienia ----------
  DUCKS.forEach(([x, y, z], i) =>
    box(`Kaczka_${i + 1}`, x, y + 1.2, z, 1.4, 1.4, 1.4, "#ffd700", { shape: "sphere", material: "neon", collide: false, spin: true }),
  );

  // ---------- postacie ----------
  const acc = (joint: Accessory["joint"], shape: Accessory["shape"], color: string, x: number, y: number, z: number, sx: number, sy: number, sz: number, glow = false): Accessory => ({
    id: newId(), joint, shape, color, material: glow ? "neon" : "plastic", x, y, z, sx, sy, sz, rx: 0, ry: 0, rz: 0,
  });
  const character = (name: string, look: Partial<CharacterDef["look"]>, accessories: Accessory[] = []): CharacterDef => ({
    id: newId(),
    name,
    look: { ...DEFAULT_AVATAR, ...look },
    scale: 1,
    accessories,
  });
  const skin = "#f8d9b4";
  const barista = character("Barista", { head: skin, arms: skin, torso: "#6d4c41", legs: "#3e2723", face: "grin", hat: "cap" }, [
    acc("torso", "box", "#fafafa", 0, -0.2, -0.52, 1.6, 1.6, 0.06),
  ]);
  const mayor = character("Burmistrz", { head: skin, arms: "#212121", torso: "#212121", legs: "#212121", hat: "tophat", face: "smile" }, [
    acc("torso", "box", "#c62828", 0, 0.3, -0.52, 0.3, 1, 0.06),
    acc("torso", "cylinder", "#ffd700", 0.55, 0.5, -0.53, 0.35, 0.06, 0.35, true),
  ]);
  const police = character("Policjant", { head: skin, arms: "#1a237e", torso: "#283593", legs: "#1a237e", face: "cool", hat: "none" }, [
    acc("head", "box", "#1a237e", 0, 0.75, 0, 1.4, 0.35, 1.4),
    acc("head", "box", "#1a237e", 0, 0.62, -0.75, 1.3, 0.1, 0.5),
    acc("torso", "cylinder", "#ffd700", 0.55, 0.5, -0.53, 0.4, 0.06, 0.4, true),
  ]);
  const doctor = character("Lekarz", { head: skin, arms: "#ffffff", torso: "#ffffff", legs: "#b0bec5", face: "smile" }, [
    acc("torso", "box", "#e53935", 0, 0.3, -0.52, 0.8, 0.25, 0.06, true),
    acc("torso", "box", "#e53935", 0, 0.3, -0.52, 0.25, 0.8, 0.06, true),
  ]);
  const cook = character("Kucharz", { head: skin, arms: "#ffffff", torso: "#ffffff", legs: "#37474f", face: "grin" }, [
    acc("head", "cylinder", "#ffffff", 0, 1.1, 0, 1.2, 1.2, 1.2),
    acc("head", "sphere", "#ffffff", 0, 1.8, 0, 1.6, 0.8, 1.6),
  ]);
  const dj = character("DJ", { head: "#a0694b", arms: "#a0694b", torso: "#7b1fa2", legs: "#212121", face: "cool" }, [
    acc("head", "box", "#212121", 0, 0.7, 0, 1.5, 0.2, 0.3),
    acc("head", "cylinder", "#e040fb", 0.72, 0, 0, 0.5, 0.3, 0.5, true),
    acc("head", "cylinder", "#e040fb", -0.72, 0, 0, 0.5, 0.3, 0.5, true),
  ]);
  const postman = character("Listonosz", { head: skin, arms: "#1565c0", torso: "#1e88e5", legs: "#0d47a1", face: "smile", hat: "cap" }, [
    acc("torso", "box", "#8d6e63", 0.7, -0.4, 0, 0.5, 1, 1.2),
  ]);
  const characters = [barista, mayor, police, doctor, cook, dj, postman];
  // obrót akcesoriów na bokach głowy (słuchawki)
  for (const a of dj.accessories.slice(1)) a.rz = 90;

  // ---------- animacje ----------
  const wave = makeAnim("Machanie");
  const disco = makeAnim("Disco");
  const bow = makeAnim("Ukłon");
  const sit = makeAnim("Siedzenie");
  const animations: AnimDef[] = [wave, disco, bow, sit];

  // ---------- NPC ----------
  const npc = (name: string, x: number, y: number, z: number, ch: CharacterDef, anim: AnimDef | null, ry = 0, label?: string) =>
    box(name, x, y + 2.6, z, 2, 5.2, 1, "#7fb8ff", { kind: "npc", characterId: ch.id, animId: anim?.id, ry, ...(label ? { label } : {}) });
  npc("Barista", 42, FLOOR, -43, barista, null, 180, "Barista");
  npc("Burmistrz", -44, FLOOR, -34, mayor, wave, 180, "Burmistrz");
  npc("DJ", -44, FLOOR + 1.6, 51, dj, disco, 0);
  npc("Tancerz", -48, FLOOR + 0.2, 36, police, disco, 90);
  npc("Spacerowicz", 66, 0.3 + 1.2, 39.5, cook, sit, 0);
  npc("Listonosz", 8.6, 0.5, -40, postman, null, 0, "Listonosz");
  // niewidzialne strefy rozmowy przed ladą, sceną i burmistrzem (NPC stoją za nimi)
  box("Rozmowa Barista", 42, 3.8, -36.5, 12, 6, 3, "#ffffff", { transparency: 1, collide: false });
  box("Rozmowa DJ", -44, 3.8, 46, 12, 6, 2.5, "#ffffff", { transparency: 1, collide: false });
  box("Rozmowa Burmistrz", -44, 3.8, -31.5, 8, 6, 3, "#ffffff", { transparency: 1, collide: false });

  // ---------- narzędzia ----------
  const coffee = makeTool("Kawa", { name: "Kawa" });
  const medkit = makeTool("Apteczka", { name: "Apteczka" });
  const hotdog = makeTool("Mikstura", { name: "Hot-dog", model: "potion", color: "#d9822b", heal: 25, cooldown: 4 });
  const badgeTool: ToolDef = { ...makeTool("Różdżka"), name: "Odznaka", type: "custom", model: "wand", color: "#ffd700", cooldown: 2 };
  const phone: ToolDef = { ...makeTool("Pistolet"), name: "Telefon", type: "custom", model: "phone", color: "#263238", cooldown: 3, starter: true };
  const tools = [coffee, medkit, hotdog, badgeTool, phone];
  box("Kawa na ladzie", 46, FLOOR + 3.5, -38.5, 2.5, 0.4, 4, "#ffd24a", { kind: "pickup", toolId: coffee.id, material: "neon", collide: false, label: "☕ Weź kawę" });

  // tablice prac w ratuszu
  const job = (name: string, x: number, color: string, label: string) => {
    stand(name, x, FLOOR, -46, 6, 0.4, 6, color, { material: "neon", collide: false, label });
    stand("Tabliczka " + name, x, 3.8, -50.8, 5, 2.4, 0.3, color, { material: "neon" });
  };
  job("Praca Policjant", -54, "#3949ab", "👮 Policjant 15 zł");
  job("Praca Lekarz", -44, "#e53935", "🩺 Lekarz 15 zł");
  job("Praca Kucharz", -34, "#fb8c00", "🌭 Kucharz 12 zł");
  stand("Praca Bezrobotny", -58, FLOOR, -33, 4, 0.4, 4, "#9e9e9e", { material: "neon", collide: false, label: "Zwolnij się" });

  // ---------- skrypty ----------
  const sc = (name: string, source: string): WorldScript => ({ id: newId(), name, type: "lua", enabled: true, source });
  const scripts: WorldScript[] = [
    sc("Witaj w mieście", `-- Powitanie, pomoc i licznik na ekranie
onPlayerJoin(function(player)
  tell(player, "🏙️ Witaj w Predator City, " .. playerName(player) .. "!")
  tell(player, "Wybierz pracę w Ratuszu, kawa czeka w Kawiarni, a w klubie Disco gra muzyka 🎵")
  tell(player, "🦆 W mieście ukryto 10 złotych kaczek - znajdziesz wszystkie?")
  tell(player, "Komendy: /pomoc, /praca, /kasa   ·   Auta: wsiądź na fotel kierowcy 🚗")
end)

onChat(function(player, msg)
  if msg == "/pomoc" then
    tell(player, "🗺️ Ratusz (NW) - prace | Kawiarnia (NE) - kawa | Park (SE) - staw, plac zabaw | Disco (SW) - taniec | Domki - na północy i południu")
  end
end)
`),
    sc("Prace i wypłata", `-- Prace: wejdź na kolorowe pole w Ratuszu. Co 30 sekund dostajesz wypłatę (ranking = kasa, zapisuje się).
local WYPLATA_CO = 30
local jobs = {}
local pay = { Policjant = 15, Lekarz = 15, Kucharz = 12 }
local toolFor = { Policjant = "Odznaka", Lekarz = "Apteczka", Kucharz = "Hot-dog" }

local function hud(player)
  setGuiText(player, "HUD", "Kasa", "💰 " .. getScore(player) .. " zł")
  setGuiText(player, "HUD", "Praca", jobs[player] and ("💼 " .. jobs[player]) or "💼 Bez pracy")
end

local function takeJob(player, name)
  if jobs[player] == name then return end
  local old = jobs[player]
  if old and toolFor[old] then removeTool(player, toolFor[old]) end
  jobs[player] = name
  if name then
    setCharacter(player, name)
    giveTool(player, toolFor[name])
    playSound(player, "praca")
    say("💼 " .. playerName(player) .. " pracuje teraz jako " .. name .. "!")
  else
    setCharacter(player)
    tell(player, "Nie pracujesz już. Wybierz nową pracę w Ratuszu.")
  end
  hud(player)
end

onTouch("Praca Policjant", function(p) takeJob(p, "Policjant") end)
onTouch("Praca Lekarz", function(p) takeJob(p, "Lekarz") end)
onTouch("Praca Kucharz", function(p) takeJob(p, "Kucharz") end)
onTouch("Praca Bezrobotny", function(p) takeJob(p, nil) end)

onPlayerJoin(function(player)
  setScore(player, loadData(player, "kasa", 0))
  hud(player)
end)

-- po odrodzeniu wracają narzędzia z pracy
onRespawn(function(player)
  local j = jobs[player]
  if j then giveTool(player, toolFor[j]) end
end)

onPlayerLeave(function(player)
  saveData(player, "kasa", getScore(player))
  jobs[player] = nil
end)

every(WYPLATA_CO, function()
  for _, p in ipairs(getPlayers()) do
    local j = jobs[p]
    local amount = j and pay[j] or 3
    addScore(p, amount)
    saveData(p, "kasa", getScore(p))
    playSound(p, "wyplata")
    tell(p, "💰 Wypłata: +" .. amount .. (j and (" (" .. j .. ")") or " (zasiłek)"))
    if j then awardBadge(p, "Pierwsza wypłata") end
    if getScore(p) >= 500 then awardBadge(p, "Bogacz") end
    hud(p)
  end
end)

onChat(function(player, msg)
  if msg == "/praca" then
    tell(player, jobs[player] and ("Pracujesz jako " .. jobs[player]) or "Nie masz pracy - idź do Ratusza")
  elseif msg == "/kasa" then
    tell(player, "Masz " .. getScore(player) .. " zł")
  end
end)

onToolUse(function(player, tool)
  if tool == "Odznaka" then
    say("👮 " .. playerName(player) .. ": Policja! Proszę się zatrzymać!")
  elseif tool == "Telefon" then
    tell(player, "📱 Brak nowych wiadomości. Może zadzwoń do znajomego na czacie? 😉")
  end
end)
`),
    sc("Dzień i noc", `-- Doba trwa 8 minut (ustawienia świata). Nocą świecą latarnie, a na ekranie widać porę dnia.
local noc = nil
local function pora(h)
  if h >= 5 and h < 8 then return "🌅 Świt" end
  if h >= 8 and h < 18 then return "☀️ Dzień" end
  if h >= 18 and h < 21 then return "🌇 Wieczór" end
  return "🌙 Noc"
end
every(2, function()
  local h = getHour()
  local teraz = h < 6 or h >= 19
  if teraz ~= noc then
    noc = teraz
    setColor("Lampa", noc and "#fff59d" or "#9e9e9e")
    if noc then say("🌙 Zapada noc - latarnie się świecą. Disco właśnie się rozkręca! 🪩") else say("☀️ Dzień dobry, Predator City!") end
  end
  for _, p in ipairs(getPlayers()) do
    setGuiText(p, "HUD", "Pora", pora(h) .. "  " .. string.format("%02d:%02d", math.floor(h), math.floor((h % 1) * 60)))
  end
end)
`),
    sc("Drzwi", `-- Drzwi otwierają się, gdy ktoś w nie wejdzie, i zamykają po 3 sekundach
local doors = { "Drzwi Kawiarnia", "Drzwi Ratusz", "Drzwi Disco" }
for _, name in ipairs(doors) do
  local open = false
  onTouch(name, function(player)
    if open then return end
    open = true
    move(name, 0, 7.5, 0)
    wait(3)
    move(name, 0, -7.5, 0)
    open = false
  end)
end
`),
    sc("Disco", `-- Kolorowy parkiet i kula disco
local colors = { "#e91e63", "#2196f3", "#ffeb3b", "#4caf50", "#ff5722", "#00e5ff", "#d500f9" }
local step = 0
every(0.5, function()
  step = step + 1
  for n = 1, 4 do
    setColor("Parkiet" .. n, colors[(step + n) % #colors + 1])
  end
  setColor("Kula disco", colors[step % #colors + 1])
end)

onTouch("Scena DJ", function(player)
  if not cooldown("scena_" .. playerName(player), 4) then return end
  playAnimation(player, "Disco")
  awardBadge(player, "Gwiazda parkietu")
end)
`),
    sc("Rozmowy z NPC", `-- NPC odpowiadają, gdy do nich podejdziesz
local talked = {}
local function talk(npc, text)
  local function say_it(player)
    local key = npc .. playerName(player)
    if talked[key] and time() - talked[key] < 10 then return end
    talked[key] = time()
    tell(player, "💬 " .. npc .. ": " .. text)
  end
  onTouch(npc, say_it)
  if partExists("Rozmowa " .. npc) then onTouch("Rozmowa " .. npc, say_it) end
end
talk("Barista", "Dzień dobry! Kubek kawy stoi na ladzie - weź go, a będziesz szybciej biegać ☕")
talk("Burmistrz", "Witam w naszym mieście! Stań na kolorowym polu w głębi Ratusza, żeby dostać pracę.")
talk("DJ", "Wejdź na scenę, a zatańczysz jak gwiazda! 🎧")
talk("Spacerowicz", "Piękny dziś dzień w parku, prawda? Podobno przy stawie ktoś zgubił złotą kaczkę 🦆")
talk("Tancerz", "Ale imprezka! 🕺")
talk("Listonosz", "Roznoszę listy po całym mieście! Na końcach ulic widziałem coś złotego... ✉️")
`),
    sc("Złote kaczki", `-- 10 złotych kaczek ukrytych w mieście. Każdy gracz zbiera własne; postęp się zapisuje.
local ILE = ${DUCKS.length}
local zebrane = {}   -- gracz -> { [numer] = true }

local function ile(p)
  local n = 0
  for _ in pairs(zebrane[p] or {}) do n = n + 1 end
  return n
end

local function hud(p) setGuiText(p, "HUD", "Kaczki", "🦆 " .. ile(p) .. "/" .. ILE) end

onPlayerJoin(function(p)
  zebrane[p] = {}
  for _, i in ipairs(loadData(p, "kaczki", {})) do
    zebrane[p][i] = true
    setVisibleFor(p, "Kaczka_" .. i, false)
  end
  hud(p)
end)

onPlayerLeave(function(p) zebrane[p] = nil end)

for i = 1, ILE do
  onTouch("Kaczka_" .. i, function(p)
    local z = zebrane[p]
    if not z or z[i] then return end
    z[i] = true
    setVisibleFor(p, "Kaczka_" .. i, false)
    local lista = {}
    for k in pairs(z) do table.insert(lista, k) end
    saveData(p, "kaczki", lista)
    addScore(p, 5)
    playSound(p, "kaczka")
    hud(p)
    local n = ile(p)
    if n == ILE then
      awardBadge(p, "Łowca kaczek")
      say("🦆 " .. playerName(p) .. " znalazł(a) wszystkie złote kaczki!")
    else
      tell(p, "🦆 Złota kaczka! " .. n .. "/" .. ILE .. " (+5 zł)")
    end
  end)
end
`),
    sc("Listonosz", `-- Listonosz spaceruje chodnikiem między placem a osiedlem i z powrotem
local TRASA = { { 8.6, -26 }, { 8.6, -130 } }
local cel = 1
local czeka = 0
every(0.1, function()
  if czeka > 0 then czeka = czeka - 0.1 return end
  local x, _, z = getPosition("Listonosz")
  if not x then return end
  local c = TRASA[cel]
  if (x - c[1]) ^ 2 + (z - c[2]) ^ 2 < 2 then
    cel = cel % #TRASA + 1
    czeka = 3
  else
    npcStep("Listonosz", c[1], c[2], 6, 0.12)
  end
end)
`),
  ];

  const sounds: WorldSound[] = [
    { id: "ct-muzyka", name: "Klockowe miasto", url: "/music/klockowe-miasto.mp3", volume: 0.35 },
    { id: "ct-wyplata", name: "wyplata", volume: 0.6, url: synth([[1320, 0.07, 0.7], [1760, 0.09, 0.7], [2640, 0.22, 0.5]]) },
    { id: "ct-kaczka", name: "kaczka", volume: 0.6, url: synth([[880, 0.06, 0.6], [1175, 0.06, 0.6], [1568, 0.18, 0.6]]) },
    { id: "ct-praca", name: "praca", volume: 0.6, url: synth([[523, 0.08, 0.6], [659, 0.08, 0.6], [784, 0.2, 0.6]]) },
  ];
  const badge = (name: string, icon: string, description: string, reward: number): BadgeDef => ({ id: "ctb-" + name, name, icon, description, trigger: "script", reward });

  return {
    parts,
    scripts,
    guis: [cityHud()],
    tools,
    characters,
    animations,
    pvp: false,
    skyColor: "#8ec8ff",
    skybox: "day",
    atmosphere: { hour: 9, cycle: 480, wind: 0.2 },
    gravity: 196.2,
    genre: "roleplay",
    sounds,
    music: "Klockowe miasto",
    badges: [
      welcomeBadge(),
      badge("Pierwsza wypłata", "💼", "Dostań wypłatę w pracy", 3),
      badge("Bogacz", "💰", "Uzbieraj 500 zł", 10),
      badge("Łowca kaczek", "🦆", "Znajdź wszystkie 10 złotych kaczek", 15),
      badge("Gwiazda parkietu", "🪩", "Zatańcz na scenie w klubie Disco", 3),
    ],
  };
}

/** licznik miasta: kasa, praca, kaczki i pora dnia - przy lewej krawędzi pod czatem */
function cityHud(): GuiDef {
  let id = 0;
  const el = (type: GuiEl["type"], name: string, x: number, y: number, w: number, h: number, o: Partial<GuiEl> = {}): GuiEl => ({ id: `ct${++id}`, type, name, x, y, w, h, ...o });
  const text = (name: string, y: number, t: string, size: number, color: string) =>
    el("text", name, 2, y, 21, 5, { text: t, fontSize: size, bold: true, color, align: "left", font: "cartoon" });
  return {
    id: "ctHud", name: "HUD", open: true,
    elements: [
      el("frame", "Tlo", 1.5, 34, 22, 22, { bg: "#0d1b2a", bgOpacity: 0.6, radius: 14, border: "#4fc3f7", borderWidth: 2 }),
      text("Kasa", 34.5, "💰 0 zł", 24, "#ffe27a"),
      text("Praca", 39.5, "💼 Bez pracy", 18, "#ffffff"),
      text("Kaczki", 44.5, "🦆 0/10", 20, "#ffd700"),
      text("Pora", 49.5, "☀️ Dzień", 18, "#b3e5fc"),
    ],
  };
}
