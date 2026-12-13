// Hard Obby: trudny tor przeszkód - 9 etapów z punktami kontrolnymi nad lawą.
// Mapa i trasa powstają z kodu. Trasa (route) opisuje, którędy przechodzi się tor - test
// shared/sim/hardObby.test.ts przechodzi nią całą grę i sprawdza, że każdy skok jest wykonalny.
//
// Fizyka postaci (prędkość 16, skok 50, grawitacja 196,2): wysokość skoku ok. 6,4, daleko ok. 8 po płaskim.
// Skoków od ściany w Predatorze nie ma, więc tor ich nie używa.
import type { BadgeDef, Part, WorldData, WorldScript } from "../types.ts";
import type { GuiDef, GuiEl } from "../gui.ts";
import { makePart, newId, welcomeBadge } from "../world.ts";

/** punkt trasy: dokąd iść (klocek + przesunięcie od jego środka) i jak */
export interface Waypoint {
  stage: number;
  part: string;
  dx: number;
  dz: number;
  /** skok: odbicie, gdy gracz minie tę współrzędną z (idzie w stronę -z) */
  jumpZ?: number;
  /** najpierw poczekaj, aż przeszkoda się ustawi */
  wait?:
    | { kind: "near"; axis: "x" | "y" | "z"; at: number; tol: number }
    | { kind: "fresh"; group: number }
    | { kind: "laser"; part: string; minY: number };
  /** przeskakuj obracające się belki po drodze */
  dodge?: boolean;
  /** prom: omijaj ściany lasera - przed tą współrzędną z prawą stroną, potem lewą */
  weave?: number;
  /** trampolina: do tego punktu leci się z wybicia */
  bounce?: boolean;
}

export interface Mover {
  name: string;
  axis: "x" | "y" | "z";
  amp: number;
  period: number;
  phase: number;
  x: number;
  y: number;
  z: number;
}

export const STAGE_NAMES = [
  "Rozgrzewka",
  "Lawowe pola",
  "Wąskie belki",
  "Ruchome wyspy",
  "Znikające chmury",
  "Wirówki",
  "Trampoliny",
  "Lasery",
  "Piekielny finał",
];

/** czas jednej fazy znikających platform (s) */
export const VANISH_PHASE = 1.5;

const RED = "#ff2d2d";

export function buildHardObby() {
  const parts: Part[] = [];
  const route: Waypoint[] = [];
  const movers: Mover[] = [];
  const spinners: { name: string; speed: number }[] = [];
  const lasers: Mover[] = [];

  const add = (name: string, x: number, y: number, z: number, sx: number, sy: number, sz: number, color: string, o: Partial<Part> = {}) => {
    const p = makePart({ name, x, y, z, sx, sy, sz, color, ...o });
    parts.push(p);
    return p;
  };
  const kill = (x: number, y: number, z: number, sx: number, sy: number, sz: number, name = "Lawa", o: Partial<Part> = {}) =>
    add(name, x, y, z, sx, sy, sz, RED, { kind: "kill", material: "neon", collide: false, ...o });

  // kursor budowy: x środka, wysokość wierzchu i dalsza krawędź (z maleje w stronę mety)
  let cx = 0;
  let top = 20;
  let edge = 0;
  let stage = 0;
  let n = 0;
  const uid = (base: string) => `${base}_${++n}`;
  const way = (part: string, dx: number, dz: number, o: Partial<Waypoint> = {}) => route.push({ stage, part, dx, dz, ...o });

  interface HopOpts extends Partial<Part> {
    gap: number;
    rise?: number;
    dx?: number;
    w?: number;
    l?: number;
    name?: string;
    wait?: Waypoint["wait"];
    /** nie idź na koniec platformy (zrobi to następny element) */
    stay?: boolean;
  }
  /** następna platforma za przerwą - gracz musi na nią doskoczyć */
  const hop = (color: string, o: HopOpts) => {
    const { gap, rise = 0, dx = 0, w = 5, l = 5, name = uid("Skok"), wait, stay, ...rest } = o;
    const from = edge;
    cx += dx;
    top += rise;
    const z = from - gap - l / 2;
    add(name, cx, top - 0.5, z, w, 1, l, color, rest);
    // lądowanie: od razu za bliższą krawędzią (długie) albo na środku (krótkie)
    const land = l > 6 ? l / 2 - 2 : 0;
    way(name, 0, land, { jumpZ: from + 0.5, ...(wait ? { wait } : {}) });
    edge = from - gap - l;
    // podejście do dalszej krawędzi przed kolejnym skokiem
    if (!stay && l > 3) way(name, 0, -l / 2 + 1);
    return { name, z, w, l };
  };

  /** płytka lawy w poprzek platformy - trzeba ją przeskoczyć */
  const strip = (host: string, hz: number, z: number, w: number, depth: number) => {
    kill(cx, top + 0.35, z, w, 0.7, depth);
    const near = z + depth / 2;
    way(host, 0, z - depth / 2 - 3 - hz, { jumpZ: near + 2.2 });
  };

  /** punkt kontrolny: duża bezpieczna platforma z bramą */
  const checkpoint = (color: string, gap = 5, rise = 0) => {
    stage++;
    top += rise;
    const z = edge - gap - 7;
    const name = `Punkt_${stage}`;
    cx = 0;
    add(name, 0, top - 0.5, z, 14, 1, 14, "#2fbf4f");
    add("Obramowanie", 0, top - 1.2, z, 15, 0.6, 15, color);
    for (const s of [-1, 1]) add("Słup bramy", s * 7.8, top + 5.5, z, 1, 13, 1, color, { material: "metal" });
    add("Brama", 0, top + 12.5, z, 16.6, 1.4, 1, color, { material: "neon", label: `Etap ${stage}/9: ${STAGE_NAMES[stage - 1]}` });
    way(name, 0, 4, { jumpZ: edge + 0.5, stage: stage - 1 });
    way(name, 0, -6);
    edge = z - 7;
  };

  /** ozdoby po bokach toru (daleko, żeby nie przeszkadzały) */
  const decorate = (fromZ: number, y: number, kind: number, colors: string[]) => {
    const len = fromZ - edge;
    for (let i = 0; i * 22 < len; i++) {
      const side = i % 2 ? 1 : -1;
      const x = side * (26 + ((i * 7) % 11));
      const z = fromZ - i * 22 - 8;
      const c = colors[i % colors.length];
      if (kind === 0) {
        // drzewa na wysepkach
        add("Wysepka", x, y - 8, z, 9, 2, 9, "#6b4b32", { shape: "cylinder" });
        add("Pień", x, y - 4, z, 1.6, 6, 1.6, "#7a5230", { shape: "cylinder" });
        add("Korona", x, y + 1, z, 7, 6, 7, c, { shape: "sphere", collide: false });
      } else if (kind === 1) {
        // skały / słupy
        add("Skała", x, y / 2 - 3, z, 5, y - 6, 5, c, { shape: "cylinder", texture: "stone" });
        add("Czubek", x, y - 4.5, z, 3, 3, 3, "#ff8a1e", { shape: "sphere", material: "neon", collide: false });
      } else if (kind === 2) {
        // chmury
        for (let k = 0; k < 3; k++)
          add("Chmura", x + k * 3 - 3, y + (k === 1 ? 1.2 : 0) - 2, z, 5, 4, 5, c, { shape: "sphere", collide: false });
      } else {
        // kryształy i neony
        add("Kryształ", x, y + (i % 3) * 3, z, 3, 8, 3, c, { material: "neon", rz: 18 * side, rx: 12, collide: false });
        add("Pierścień", x, y - 6, z, 7, 0.6, 7, c, { shape: "cylinder", material: "metal", collide: false });
      }
    }
  };

  // ---------- start ----------
  add("Start", 0, top - 0.5, 8, 18, 1, 16, "#8a8fa3", { kind: "spawn" });
  add("Napis startowy", 0, top + 11, 1, 16, 3, 0.6, "#ff3b3b", { material: "neon", collide: false, label: "HARD OBBY 🔥" });
  for (const s of [-1, 1]) add("Słup startu", s * 8.5, top + 6, 1, 1, 14, 1, "#2b2d42", { material: "metal" });
  way("Start", 0, -7);
  edge = 0;

  // ---------- 1. Rozgrzewka ----------
  let z0 = edge;
  checkpoint("#4cc9f0", 4);
  hop("#4cc9f0", { gap: 4, w: 5, l: 5 });
  hop("#4895ef", { gap: 5, dx: 2 });
  hop("#4361ee", { gap: 5, rise: 1.5, dx: -4 });
  hop("#3f37c9", { gap: 5.5, w: 4.5, l: 4.5, dx: -2 });
  hop("#4361ee", { gap: 5.5, rise: 2, w: 4, l: 4, dx: 3 });
  hop("#4895ef", { gap: 6, w: 4, l: 4, dx: 3 });
  hop("#4cc9f0", { gap: 4, rise: 3.5, w: 4, l: 4, dx: -2 });
  hop("#56cfe1", { gap: 6.5, rise: -2, w: 4, l: 4 });
  decorate(z0, 20, 0, ["#2dc653", "#80ed99", "#208b3a"]);

  // ---------- 2. Lawowe pola ----------
  z0 = edge;
  checkpoint("#ff9f1c");
  {
    const a = hop("#5c4742", { gap: 5, w: 7, l: 26, stay: true });
    strip(a.name, a.z, a.z + 5, 7, 1.6);
    strip(a.name, a.z, a.z - 5, 7, 2.2);
    way(a.name, 0, -a.l / 2 + 1);
    hop("#ff9f1c", { gap: 6, w: 3.5, l: 3.5, dx: 3 });
    hop("#ff7b00", { gap: 6, w: 3.2, l: 3.2, dx: -5 });
    hop("#ff9f1c", { gap: 6, rise: 2, w: 3, l: 3, dx: 2 });
    const b = hop("#5c4742", { gap: 5, w: 5, l: 28, dx: 0, stay: true });
    strip(b.name, b.z, b.z + 7, 5, 2);
    strip(b.name, b.z, b.z - 1, 5, 2.4);
    strip(b.name, b.z, b.z - 8.5, 5, 2);
    way(b.name, 0, -b.l / 2 + 1);
    hop("#ff7b00", { gap: 6.5, w: 3, l: 3, dx: -3 });
    hop("#ff9f1c", { gap: 6.5, w: 3, l: 3, dx: 3 });
  }
  decorate(z0, top, 1, ["#6d4c41", "#4e342e"]);

  // ---------- 3. Wąskie belki ----------
  z0 = edge;
  checkpoint("#2dc653");
  {
    hop("#b08968", { gap: 4, w: 1.6, l: 18, texture: "planks" });
    hop("#9c6644", { gap: 4.5, w: 1.2, l: 16, dx: 4, texture: "planks" });
    const c = hop("#b08968", { gap: 4.5, w: 1.8, l: 24, dx: -5, texture: "planks", stay: true });
    for (const off of [4, -5]) strip(c.name, c.z, c.z + off, 1.8, 1.4);
    way(c.name, 0, -c.l / 2 + 1);
    hop("#7f5539", { gap: 5, w: 0.9, l: 16, dx: 4, texture: "planks" });
    hop("#2dc653", { gap: 5.5, w: 3, l: 3, rise: 1.5, dx: -3 });
    hop("#e9edc9", { gap: 5, w: 0.7, l: 14, dx: -2 });
    hop("#9c6644", { gap: 6, w: 1, l: 8, dx: 3, rise: 1.5, texture: "planks" });
  }
  decorate(z0, top, 0, ["#007200", "#38b000", "#004b23"]);

  // ---------- 4. Ruchome wyspy ----------
  z0 = edge;
  checkpoint("#00b4d8");
  {
    const mover = (axis: Mover["axis"], size: number, color: string, gap: number, amp: number, period: number, phase: number, rise = 0) => {
      const name = uid("Ruchoma");
      top += rise;
      const z = edge - gap - size / 2;
      add(name, 0, top - 0.5, z, size, 1, size, color, { material: "metal" });
      movers.push({ name, axis, amp, period, phase, x: 0, y: top - 0.5, z });
      way(name, 0, 0, { jumpZ: edge + 0.5, wait: { kind: "near", axis: "x", at: 0, tol: 2.5 } });
      edge = z - size / 2;
      cx = 0;
    };
    hop("#90e0ef", { gap: 4, w: 5, l: 5 });
    mover("x", 6, "#00b4d8", 4.5, 7, 5, 0);
    mover("x", 5, "#0096c7", 4.5, 7, 4.5, 0.4);
    mover("x", 4.5, "#0077b6", 5, 8, 4.2, 0.7);
    hop("#90e0ef", { gap: 5, w: 5, l: 5, rise: 1 });
    // prom: wozi przez wielką przepaść
    {
      const name = uid("Prom");
      const near = edge - 3 - 3.5;
      const far = near - 26;
      add(name, cx, top - 0.5, near, 6, 1, 7, "#ffd166", { material: "metal" });
      movers.push({ name, axis: "z", amp: 13, period: 15, phase: 0, x: cx, y: top - 0.5, z: (near + far) / 2 });
      way(name, 0, 0, { jumpZ: edge + 0.5, wait: { kind: "near", axis: "z", at: near, tol: 1 } });
      // w trakcie rejsu trzeba schodzić na boki: najpierw ściana lasera z lewej, potem z prawej
      const mid = (near + far) / 2;
      kill(cx - 1.9, top + 2, mid + 4, 2.6, 4, 0.5, "Laser promu");
      kill(cx + 1.9, top + 2, mid - 4, 2.6, 4, 0.5, "Laser promu");
      edge = far - 3.5;
      way(name, 0, 0, { wait: { kind: "near", axis: "z", at: far, tol: 1.2 }, weave: mid });
    }
    hop("#90e0ef", { gap: 3.5, w: 5, l: 5 });
    // winda
    {
      const name = uid("Winda");
      const z = edge - 3 - 3;
      add(name, cx, top - 0.5, z, 6, 1, 6, "#ef476f", { material: "metal" });
      movers.push({ name, axis: "y", amp: 6, period: 7, phase: 0, x: cx, y: top - 0.5 + 6, z });
      way(name, 0, 0, { jumpZ: edge + 0.5, wait: { kind: "near", axis: "y", at: top - 0.5, tol: 0.6 } });
      edge = z - 3;
      top += 12;
      way(name, 0, -2, { wait: { kind: "near", axis: "y", at: top - 0.5, tol: 0.6 } });
    }
    hop("#90e0ef", { gap: 4, w: 5, l: 5 });
  }
  decorate(z0, top - 6, 2, ["#caf0f8", "#ade8f4"]);

  // ---------- 5. Znikające chmury ----------
  z0 = edge;
  checkpoint("#b5179e");
  {
    const colors = ["#ffffff", "#e0c3fc", "#bde0fe"];
    const gaps = [4.5, 5, 5, 5.5, 5, 5.5, 5.5, 5, 5.5];
    const dxs = [0, 3, -4, -3, 4, 3, -4, -2, 2];
    gaps.forEach((gap, i) => {
      const group = i % 3;
      const name = `Znikaj_${group + 1}`;
      const size = i < 4 ? 5 : 4.2;
      hop(colors[group], { name: `${name}`, gap, dx: dxs[i], w: size, l: size, rise: i % 4 === 2 ? 1.5 : 0, stay: true, wait: { kind: "fresh", group } });
      // wiele klocków o tej samej nazwie: trasa wskazuje konkretny po pozycji
      const p = parts[parts.length - 1];
      p.name = `${name}`;
      route[route.length - 1].part = p.id;
    });
    hop("#b5179e", { gap: 4.5, w: 6, l: 6 });
  }
  decorate(z0, top, 2, ["#f1c0e8", "#cfbaf0"]);

  // ---------- 6. Wirówki ----------
  z0 = edge;
  checkpoint("#f72585");
  {
    const wheel = (color: string, gap: number, speed: number, bars: number) => {
      const name = uid("Tarcza");
      const R = 9;
      const z = edge - gap - R;
      add(name, 0, top - 0.5, z, R * 2, 1, R * 2, color, { shape: "cylinder" });
      add("Oś", 0, top + 1, z, 1.6, 2, 1.6, "#2b2d42", { shape: "cylinder", material: "metal" });
      for (let b = 0; b < bars; b++) {
        const bar = uid("Wirnik");
        kill(0, top + 0.55, z, R * 2 - 3, 0.5, 0.5, bar, { ry: (b * 180) / bars });
        spinners.push({ name: bar, speed });
      }
      way(name, 3, R - 0.9, { jumpZ: edge + 0.5, dodge: true });
      way(name, 4, 0, { dodge: true });
      way(name, 0, -R + 0.7, { dodge: true });
      edge = z - R;
      cx = 0;
    };
    wheel("#7209b7", 4, 55, 1);
    hop("#f72585", { gap: 5, w: 4, l: 4 });
    wheel("#560bad", 5, -75, 1);
    hop("#f72585", { gap: 5.5, w: 3.5, l: 3.5, rise: 1.5 });
    wheel("#480ca8", 5, 55, 2);
    hop("#f72585", { gap: 5.5, w: 3.5, l: 3.5 });
  }
  decorate(z0, top, 3, ["#f72585", "#7209b7", "#4cc9f0"]);

  // ---------- 7. Trampoliny ----------
  z0 = edge;
  checkpoint("#ffd60a");
  {
    const tramp = (gapAfter: number, rise: number) => {
      const pad = uid("Trampolina");
      const z = edge - 3 - 3;
      add(pad, cx, top - 0.5, z, 6, 1, 6, "#ff4dd2", { kind: "bounce", material: "neon" });
      way(pad, 0, 0, { jumpZ: edge + 0.5 });
      edge = z - 3;
      top += rise;
      const name = uid("Półka");
      const lz = edge - gapAfter - 4;
      add(name, cx, top - 0.5, lz, 7, 1, 8, "#ffd60a");
      way(name, 0, 0, { bounce: true });
      way(name, 0, -3);
      edge = lz - 4;
    };
    tramp(4, 20);
    hop("#fca311", { gap: 3, rise: 4.5, w: 4, l: 4, dx: 3 });
    hop("#ffb703", { gap: 3.5, rise: 4.5, w: 3.5, l: 3.5, dx: -5 });
    hop("#fca311", { gap: 3, rise: 5, w: 3.5, l: 3.5, dx: 4 });
    hop("#ffb703", { gap: 3.5, rise: 5, w: 3, l: 3, dx: -4 });
    hop("#e9c46a", { gap: 5, rise: -9, w: 5, l: 5, dx: 2 });
    tramp(6, 22);
    hop("#fca311", { gap: 6, rise: 3, w: 3, l: 3, dx: -2 });
    hop("#ffb703", { gap: 4, rise: 4.5, w: 3, l: 3, dx: 2 });
  }
  decorate(z0, top - 10, 1, ["#bc6c25", "#99582a"]);

  // ---------- 8. Lasery ----------
  z0 = edge;
  checkpoint("#00f5d4");
  {
    const corridor = (count: number, period: number, w: number) => {
      const name = uid("Korytarz");
      const l = 8 + count * 9;
      const z = edge - 5 - l / 2;
      add(name, 0, top - 0.5, z, w, 1, l, "#22223b", { texture: "metal", material: "metal" });
      way(name, 0, l / 2 - 1.5, { jumpZ: edge + 0.5 });
      for (let i = 0; i < count; i++) {
        const lz = z + l / 2 - 9 - i * 9;
        const laser = uid("Laser");
        kill(0, top + 5, lz, w + 3, 0.8, 0.8, laser);
        lasers.push({ name: laser, axis: "y", amp: 4, period, phase: (i * 0.31) % 1, x: 0, y: top + 5, z: lz });
        for (const s of [-1, 1]) add("Emiter", s * (w / 2 + 2), top + 5, lz, 0.8, 11, 0.8, "#00f5d4", { material: "metal" });
        way(name, 0, lz + 3 - z);
        way(name, 0, lz - 3 - z, { wait: { kind: "laser", part: laser, minY: top + 6.2 } });
      }
      way(name, 0, -l / 2 + 1);
      edge = z - l / 2;
      cx = 0;
    };
    corridor(3, 5, 5);
    hop("#00bbf9", { gap: 5.5, w: 3.5, l: 3.5, dx: 3 });
    hop("#00f5d4", { gap: 5.5, w: 3.5, l: 3.5, dx: -6, rise: 1.5 });
    corridor(4, 4.2, 4);
    hop("#00bbf9", { gap: 6, w: 3, l: 3 });
  }
  decorate(z0, top, 3, ["#00f5d4", "#9b5de5", "#00bbf9"]);

  // ---------- 9. Piekielny finał ----------
  z0 = edge;
  checkpoint("#d00000");
  {
    hop("#370617", { gap: 6, w: 2.5, l: 2.5, dx: 3 });
    hop("#6a040f", { gap: 6, w: 2.5, l: 2.5, dx: -5, rise: 1.5 });
    hop("#9d0208", { gap: 6.8, w: 2.5, l: 2.5, dx: 3 });
    const beam = hop("#e85d04", { gap: 5, w: 0.8, l: 22, stay: true });
    strip(beam.name, beam.z, beam.z + 3, 0.8, 1.4);
    strip(beam.name, beam.z, beam.z - 5, 0.8, 1.4);
    way(beam.name, 0, -beam.l / 2 + 1);
    {
      const name = uid("Ruchoma");
      const z = edge - 5 - 2;
      add(name, 0, top - 0.5, z, 4, 1, 4, "#faa307", { material: "metal" });
      movers.push({ name, axis: "x", amp: 8, period: 3.6, phase: 0.2, x: 0, y: top - 0.5, z });
      way(name, 0, 0, { jumpZ: edge + 0.5, wait: { kind: "near", axis: "x", at: 0, tol: 2.5 } });
      edge = z - 2;
      cx = 0;
    }
    [5, 5.5, 5.5].forEach((gap, i) => {
      hop(["#ffffff", "#e0c3fc", "#bde0fe"][i], { gap, w: 4, l: 4, dx: [0, 3, -5][i], stay: true, wait: { kind: "fresh", group: i } });
      const p = parts[parts.length - 1];
      p.name = `Znikaj_${i + 1}`;
      route[route.length - 1].part = p.id;
    });
    hop("#dc2f02", { gap: 6, w: 3, l: 3, dx: 2 });
    // ostatnia wirówka: mała i szybka
    {
      const name = uid("Tarcza");
      const z = edge - 5 - 7;
      cx = 0;
      add(name, 0, top - 0.5, z, 14, 1, 14, "#6a040f", { shape: "cylinder" });
      add("Oś", 0, top + 1, z, 1.6, 2, 1.6, "#2b2d42", { shape: "cylinder", material: "metal" });
      for (let b = 0; b < 2; b++) {
        const bar = uid("Wirnik");
        kill(0, top + 0.55, z, 11, 0.5, 0.5, bar, { ry: b * 90 });
        spinners.push({ name: bar, speed: 60 });
      }
      way(name, 2.5, 6.2, { jumpZ: edge + 0.5, dodge: true });
      way(name, 3.5, 0, { dodge: true });
      way(name, 0, -6.4, { dodge: true });
      edge = z - 7;
    }
    hop("#d00000", { gap: 6, w: 2.5, l: 2.5, rise: 2 });
    hop("#dc2f02", { gap: 6.8, w: 2.5, l: 2.5, dx: -3 });
  }
  decorate(z0, top, 1, ["#370617", "#6a040f"]);

  // ---------- meta ----------
  const mz = edge - 6 - 10;
  add("Meta", 0, top - 0.5, mz, 20, 1, 20, "#ffd700", { material: "neon" });
  way("Meta", 0, 6, { jumpZ: edge + 0.5 });
  for (const s of [-1, 1]) add("Słup mety", s * 10, top + 7, mz + 8, 1.4, 14, 1.4, "#ffffff", { material: "metal" });
  add("Brama mety", 0, top + 14.5, mz + 8, 21.4, 2.4, 1.2, "#ffd700", { material: "neon", label: "META 🏆" });
  add("Cokół", 0, top + 1, mz - 4, 5, 2, 5, "#ffffff", { shape: "cylinder" });
  add("Puchar nóżka", 0, top + 3, mz - 4, 1, 2, 1, "#ffb700", { shape: "cylinder", material: "metal" });
  add("Puchar", 0, top + 5.5, mz - 4, 4, 3, 4, "#ffd700", { material: "metal", shape: "sphere", emitter: "sparks" });
  for (const s of [-1, 1]) add("Pochodnia", s * 8, top + 1.5, mz - 8, 1.2, 3, 1.2, "#5c4033", { shape: "cylinder", emitter: "fire" });

  // ---------- lawa pod całym torem ----------
  const length = 40 - (mz - 30);
  for (let i = 0; i * 200 < length; i++) kill(0, 0, 40 - i * 200 - 100, 120, 1, 200, "Morze lawy", { color: "#b3300a", material: "plastic", collide: true });

  return { parts, route, movers, lasers, spinners };
}

const lua = (v: number) => String(Math.round(v * 1000) / 1000);

function obstacleScript(w: ReturnType<typeof buildHardObby>) {
  const moving = [...w.movers, ...w.lasers]
    .map((m) => `  { n = "${m.name}", axis = "${m.axis}", amp = ${lua(m.amp)}, T = ${lua(m.period)}, f = ${lua(m.phase)}, x = ${lua(m.x)}, y = ${lua(m.y)}, z = ${lua(m.z)} },`)
    .join("\n");
  const spin = w.spinners.map((s) => `  { n = "${s.name}", v = ${s.speed}, a = ${lua(w.parts.find((p) => p.name === s.name)!.ry)} },`).join("\n");
  return `-- Ruchome przeszkody Hard Obby: platformy, lasery, wirniki i znikające chmury.
local RUCHOME = {
${moving}
}
local WIRNIKI = {
${spin}
}

every(0.1, function()
  local t = time()
  for _, m in ipairs(RUCHOME) do
    local o = m.amp * math.sin((t / m.T + m.f) * 2 * math.pi)
    local x, y, z = m.x, m.y, m.z
    if m.axis == "x" then x = x + o elseif m.axis == "y" then y = y - o else z = z + o end
    tweenPart(m.n, x, y, z, 0.12)
  end
  for _, w in ipairs(WIRNIKI) do
    setRotation(w.n, (w.a + t * w.v) % 360)
  end
end)

-- Znikające chmury: 3 grupy. W każdej fazie jedna grupa jest niewidoczna,
-- a grupa, która zaraz zniknie, najpierw robi się czerwona (ostrzeżenie).
local FAZA = ${VANISH_PHASE}
local KOLORY = { "#ffffff", "#e0c3fc", "#bde0fe" }
local ukryta, ostrzega = 0, 0
every(0.05, function()
  local t = time()
  local faza = math.floor(t / FAZA)
  local teraz = faza % 3 + 1
  if teraz ~= ukryta then
    if ukryta > 0 then
      setVisible("Znikaj_" .. ukryta, true)
      setColor("Znikaj_" .. ukryta, KOLORY[ukryta])
    end
    setVisible("Znikaj_" .. teraz, false)
    ukryta = teraz
  end
  local nastepna = (faza + 1) % 3 + 1
  if t % FAZA > FAZA - 0.6 and ostrzega ~= faza then
    ostrzega = faza
    setColor("Znikaj_" .. nastepna, "#ff4d4d")
  end
end)
`;
}

function gameScript() {
  return `-- Hard Obby: punkty kontrolne, licznik czasu i upadków, rekordy i odznaki.
local ETAPY = { ${STAGE_NAMES.map((s) => `"${s}"`).join(", ")} }
local ILE = #ETAPY
local stan = {}      -- gracz -> postęp
local punkty = {}    -- numer etapu -> { x, y, z }

for i = 1, ILE do
  local x, y, z = getPosition("Punkt_" .. i)
  punkty[i] = { x, y + 0.6, z + 2 }
end
local sx, sy, sz = getPosition("Start")
punkty[0] = { sx, sy + 0.6, sz }

local function czas(s)
  local t = s.czas
  if s.start then t = t + (time() - s.start) end
  return t
end

local function ladnyCzas(t)
  local m = math.floor(t // 60)
  return string.format("%d:%04.1f", m, t - m * 60)
end

local function zapisz(p)
  local s = stan[p]
  -- po ukończeniu zapis jest już wyzerowany (następne wejście = nowy bieg)
  if not s or s.meta then return end
  saveData(p, "etap", s.etap)
  saveData(p, "upadki", s.upadki)
  saveData(p, "czas", czas(s))
end

local function hud(p)
  local s = stan[p]
  if not s then return end
  setGuiText(p, "HUD", "Etap", s.meta and "🏆 Meta!" or ("🚩 Etap " .. s.etap .. "/" .. ILE))
  setGuiText(p, "HUD", "Nazwa", s.etap == 0 and "Start" or ETAPY[s.etap])
  setGuiText(p, "HUD", "Pasek", string.rep("■", s.etap) .. string.rep("□", ILE - s.etap))
  setGuiText(p, "HUD", "Upadki", "💀 " .. s.upadki)
  setGuiText(p, "HUD", "Rekord", s.rekord > 0 and ("⭐ " .. ladnyCzas(s.rekord)) or "⭐ --")
  setGuiText(p, "HUD", "Czas", "⏱ " .. ladnyCzas(czas(s)))
end

local function menu(p)
  local s = stan[p]
  local rek = loadGlobal("rekord", 0)
  local kto = loadGlobal("rekordNick", "")
  setGuiText(p, "Menu", "Postep", s.etap > 0 and ("Twój zapis: etap " .. s.etap .. "/" .. ILE .. ", upadki: " .. s.upadki) or "9 etapów. Jesteś gotów?")
  setGuiText(p, "Menu", "Rekordy", rek > 0 and ("Rekord gry: " .. ladnyCzas(rek) .. " (" .. kto .. ")") or "Rekord gry: jeszcze nikt nie ukończył!")
  setGuiText(p, "Menu", "Graj", s.etap > 0 and "▶ Kontynuuj" or "▶ Graj")
  showGui(p, "Menu")
end

local function naPunkt(p)
  local s = stan[p]
  local c = punkty[s.etap]
  teleport(p, c[1], c[2], c[3])
end

local function odNowa(p)
  local s = stan[p]
  s.etap, s.upadki, s.czas, s.meta, s.start = 0, 0, 0, false, time()
  setScore(p, 0)
  zapisz(p)
  naPunkt(p)
  hud(p)
end

onPlayerJoin(function(p)
  local s = {
    etap = loadData(p, "etap", 0),
    upadki = loadData(p, "upadki", 0),
    czas = loadData(p, "czas", 0),
    rekord = loadData(p, "rekord", 0),
    meta = false,
  }
  stan[p] = s
  setScore(p, s.etap)
  hud(p)
  menu(p)
  tell(p, "🔥 Hard Obby: dojdź do złotej mety. Czerwone = śmierć. Zielone platformy zapisują postęp!")
end)

onPlayerLeave(function(p)
  zapisz(p)
  stan[p] = nil
end)

onRespawn(function(p)
  if stan[p] then naPunkt(p) end
end)

onDied(function(p)
  local s = stan[p]
  if not s or s.meta then return end
  s.upadki = s.upadki + 1
  zapisz(p)
  hud(p)
end)

for i = 1, ILE do
  onTouch("Punkt_" .. i, function(p)
    local s = stan[p]
    if not s or s.meta or i ~= s.etap + 1 then return end
    s.etap = i
    setScore(p, i)
    zapisz(p)
    hud(p)
    tell(p, "✅ Punkt kontrolny! Etap " .. i .. "/" .. ILE .. ": " .. ETAPY[i])
    if i == 2 then awardBadge(p, "Pierwszy etap za Tobą") end
    if i == 6 then
      awardBadge(p, "Połowa drogi")
      say("🔥 " .. playerName(p) .. " jest już na etapie " .. i .. "!")
    end
    if i == ILE then say("😱 " .. playerName(p) .. " dotarł(a) do piekielnego finału!") end
  end)
end

onTouch("Meta", function(p)
  local s = stan[p]
  if not s or s.meta or s.etap < ILE then return end
  local t = czas(s)
  s.meta, s.czas, s.start = true, t, nil
  addScore(p, 1)
  local nowy = s.rekord == 0 or t < s.rekord
  if nowy then
    s.rekord = t
    saveData(p, "rekord", t)
  end
  local globalny = loadGlobal("rekord", 0)
  if globalny == 0 or t < globalny then
    saveGlobal("rekord", t)
    saveGlobal("rekordNick", playerName(p))
  end
  -- następne wejście do gry zaczyna nowy bieg
  saveData(p, "etap", 0)
  saveData(p, "upadki", 0)
  saveData(p, "czas", 0)
  awardBadge(p, "Hard Obby")
  if s.upadki <= 10 then awardBadge(p, "Stalowe nerwy") end
  setGuiText(p, "Wygrana", "Wynik", "Czas: " .. ladnyCzas(t) .. "   Upadki: " .. s.upadki)
  setGuiText(p, "Wygrana", "Nowy", nowy and "⭐ Nowy rekord osobisty!" or ("Twój rekord: " .. ladnyCzas(s.rekord)))
  showGui(p, "Wygrana")
  hud(p)
  say("🏆 " .. playerName(p) .. " ukończył(a) Hard Obby w " .. ladnyCzas(t) .. "!")
end)

onGuiClick(function(p, gui, button)
  local s = stan[p]
  if not s then return end
  if gui == "Menu" and button == "Graj" then
    hideGui(p, "Menu")
    if not s.start and not s.meta then
      s.start = time()
      naPunkt(p)
    end
  elseif gui == "Menu" and button == "OdNowa" then
    hideGui(p, "Menu")
    odNowa(p)
  elseif gui == "HUD" and button == "Wroc" then
    if not s.meta and cooldown("wroc_" .. playerName(p), 2) then naPunkt(p) end
  elseif gui == "HUD" and button == "Pomoc" then
    menu(p)
  elseif gui == "Wygrana" and button == "Jeszcze" then
    hideGui(p, "Wygrana")
    odNowa(p)
  end
end)

every(0.5, function()
  for _, p in ipairs(getPlayers()) do
    local s = stan[p]
    if s and s.start then setGuiText(p, "HUD", "Czas", "⏱ " .. ladnyCzas(czas(s))) end
  end
end)
`;
}

function guis(): GuiDef[] {
  let id = 0;
  const el = (type: GuiEl["type"], name: string, x: number, y: number, w: number, h: number, o: Partial<GuiEl> = {}): GuiEl => ({
    id: `ho${++id}`, type, name, x, y, w, h, ...o,
  });
  const text = (name: string, x: number, y: number, w: number, h: number, t: string, size: number, color = "#ffffff", o: Partial<GuiEl> = {}) =>
    el("text", name, x, y, w, h, { text: t, fontSize: size, color, align: "center", bold: true, ...o });
  const button = (name: string, x: number, y: number, w: number, h: number, t: string, bg: string, size = 30, o: Partial<GuiEl> = {}) =>
    el("button", name, x, y, w, h, { text: t, fontSize: size, bold: true, color: "#ffffff", bg, radius: 16, align: "center", ...o });
  const panel = (name: string, x: number, y: number, w: number, h: number, border: string) =>
    el("frame", name, x, y, w, h, { bg: "#161221", bgOpacity: 0.94, radius: 22, border });
  return [
    {
      id: "hoHud", name: "HUD", open: true,
      elements: [
        el("frame", "TloEtap", 1.5, 26, 22, 15, { bg: "#000000", bgOpacity: 0.55, radius: 14 }),
        text("Etap", 2, 26.5, 21, 6, "🚩 Etap 0/9", 28, "#ffd24a"),
        text("Nazwa", 2, 32, 21, 4, "Start", 18, "#d0d0e0"),
        text("Pasek", 2, 36, 21, 4, "□□□□□□□□□", 20, "#39e66a"),
        el("frame", "TloCzas", 39, 2, 22, 8, { bg: "#000000", bgOpacity: 0.55, radius: 14 }),
        text("Czas", 39, 2.5, 22, 7, "⏱ 0:00.0", 30),
        el("frame", "TloLicz", 1.5, 42, 22, 6, { bg: "#000000", bgOpacity: 0.55, radius: 14 }),
        text("Upadki", 2, 42.5, 8, 5, "💀 0", 22, "#ff8a8a"),
        text("Rekord", 10, 42.5, 13, 5, "⭐ --", 22, "#ffe27a"),
        button("Wroc", 1.5, 49.5, 16, 6.5, "↩ Do punktu", "#3a86ff", 20),
        button("Pomoc", 18, 49.5, 5.5, 6.5, "☰", "#555a70", 24),
      ],
    },
    {
      id: "hoMenu", name: "Menu", open: true, modal: true,
      elements: [
        panel("Okno", 22, 8, 56, 82, "#ff3b3b"),
        text("Tytul", 22, 11, 56, 15, "HARD OBBY", 76, "#ff4d4d"),
        text("Opis", 24, 27, 52, 6, "Bardzo trudny tor przeszkód nad lawą 🔥", 22, "#d0d0e0"),
        text("Zasady", 24, 34, 52, 6, "🟥 czerwone = śmierć   🟩 zielone = zapis", 20, "#ffffff"),
        text("Postep", 24, 42, 52, 6, "9 etapów. Jesteś gotów?", 22, "#ffd24a"),
        button("Graj", 34, 51, 32, 12, "▶ Graj", "#2ecc71", 38),
        button("OdNowa", 39, 66, 22, 8, "↺ Od nowa", "#6c5b7b", 24),
        text("Rekordy", 24, 78, 52, 7, "Rekord gry: --", 20, "#ffe27a"),
      ],
    },
    {
      id: "hoWin", name: "Wygrana", open: false, modal: true,
      elements: [
        panel("Okno", 24, 18, 52, 62, "#ffd700"),
        text("Tytul", 24, 22, 52, 13, "🏆 UKOŃCZONE!", 56, "#ffd700"),
        text("Podtytul", 26, 36, 48, 7, "Pokonałeś Hard Obby!", 26),
        text("Wynik", 26, 45, 48, 7, "", 26, "#bfe3ff"),
        text("Nowy", 26, 53, 48, 6, "", 22, "#ffe27a"),
        button("Jeszcze", 29, 65, 20, 10, "↺ Jeszcze raz", "#2ecc71", 24),
        button("Zostan", 51, 65, 20, 10, "✖ Zostań na mecie", "#555a70", 20, { action: { type: "close" } }),
      ],
    },
  ];
}

const script = (name: string, source: string): WorldScript => ({ id: newId(), name, type: "lua", enabled: true, source });
const badge = (name: string, icon: string, description: string, reward: number): BadgeDef => ({ id: newId(), name, icon, description, trigger: "script", reward });

export function demoHardObby(): WorldData {
  const w = buildHardObby();
  return {
    parts: w.parts,
    scripts: [script("Gra", gameScript()), script("Przeszkody", obstacleScript(w))],
    guis: guis(),
    skyColor: "#ff9966",
    skybox: "sunset",
    atmosphere: { hour: 18.6, cycle: 0, wind: 0.4 },
    light: { brightness: 0.9, fog: 700, flashlight: false },
    gravity: 196.2,
    tools: [],
    pvp: false,
    genre: "obby",
    characters: [],
    animations: [],
    sounds: [{ id: "ho-muzyka", name: "Wieża przeszkód", url: "/music/wieza-przeszkod.mp3", volume: 0.5 }],
    music: "Wieża przeszkód",
    badges: [
      welcomeBadge(),
      badge("Pierwszy etap za Tobą", "🥉", "Dotrzyj do etapu 2", 5),
      badge("Połowa drogi", "🥈", "Dotrzyj do etapu 6", 10),
      badge("Hard Obby", "🏆", "Ukończ cały tor", 25),
      badge("Stalowe nerwy", "💎", "Ukończ tor z najwyżej 10 upadkami", 25),
    ],
  };
}
