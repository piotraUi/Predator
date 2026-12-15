// Kino Predator - wspólne oglądanie filmów. Hol z kasą, barem z popcornem, plakatami i tablicą repertuaru,
// sala z rzędami foteli (amfiteatr), wielki ekran z kurtyną i przygaszane światło w czasie seansu.
// Filmy to biblioteka serwera (admin wgrywa je w panelu: Aplikacje → Filmy); gra pokazuje tylko te, które są.
// Odtwarzanie jest zsynchronizowane przez serwer (playVideo / pauseVideo / seekVideo - shared/video.ts).
import type { GuiDef, GuiEl } from "../gui.ts";
import type { BadgeDef, Part, WorldData, WorldScript } from "../types.ts";
import { makePart, makeTool, newId } from "../world.ts";
import { Tree, ud, v2 } from "./guiKit.ts";

/** ile pozycji (seriali / filmów) mieści tablica w holu */
export const KINO_BOARD = 6;
/** ile wierszy ma przewijana lista w oknie wyboru (seriale + odcinki naraz) */
export const KINO_ROWS = 400;

// wymiary budynku
const W = 34; // ściany boczne w x = ±34
const FOYER_Y = 4.8; // podłoga holu (na podeście, sala schodzi w dół do ekranu)
const FOYER_TOP = 16.8;
const HALL_TOP = 30;
const Z_SCREEN = -62; // ściana z ekranem
const Z_MID = 12; // ściana między holem a salą
const Z_FRONT = 42; // wejście
/** rzędy foteli: środek rzędu i wysokość podłogi */
export const ROWS = 7;
const rowZ = (r: number) => -28 + r * 6;
const rowTop = (r: number) => r * 0.8;

const C = {
  wallOut: "#2f2236",
  wallIn: "#2a1c30",
  hallWall: "#1b1322",
  gold: "#d4a017",
  carpet: "#7a1020",
  hallCarpet: "#2a0f18",
  seat: "#a3122a",
  seatBack: "#7f0d20",
  dark: "#0b0b0e",
};

export function demoKino(): WorldData {
  const parts: Part[] = [];
  const add = (p: Partial<Part>) => {
    const part = makePart(p);
    parts.push(part);
    return part;
  };
  /** prostopadłościan od (x0,y0,z0) do (x1,y1,z1) */
  const box = (name: string, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: string, o: Partial<Part> = {}) =>
    add({ name, x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, sx: Math.abs(x1 - x0), sy: Math.abs(y1 - y0), sz: Math.abs(z1 - z0), color, locked: true, ...o });
  const lamp = (name: string, x: number, y: number, z: number, color: string, range: number, brightness: number, size = 1) =>
    add({ name, shape: "sphere", x, y, z, sx: size, sy: size, sz: size, color, material: "neon", collide: false, locked: true, light: { color, range, brightness } });

  // ---------- na zewnątrz: plac, chodnik, ulica, latarnie ----------
  box("Ziemia", -200, -1, -200, 200, 0, 200, "#2c2c31");
  box("Chodnik", -60, 0, 44.5, 60, 0.15, 62, "#8d8d94", { texture: "tiles" });
  box("Ulica", -120, 0, 62, 120, 0.08, 80, "#232327");
  for (let x = -110; x <= 110; x += 14) box("Pasy", x - 3, 0.08, 70.7, x + 3, 0.12, 71.3, "#e8e8e8", { collide: false });
  for (const x of [-30, 30]) {
    box("Latarnia", x - 0.4, 0, 58.6, x + 0.4, 12, 59.4, "#3a3a40", { shape: "cylinder" });
    lamp("Lampa ulicy", x, 12.6, 59, "#ffd9a0", 34, 1.4, 1.6);
  }
  add({ name: "Spawn", kind: "spawn", x: 0, y: 0.25, z: 54, sx: 8, sy: 0.3, sz: 6, color: "#8d8d94", locked: true });

  // ---------- bryła budynku ----------
  // podest holu (pod nim nic nie ma) i schody do wejścia
  box("Podest holu", -W, 0, Z_MID, W, FOYER_Y, Z_FRONT + 0.5, "#241a28");
  box("Podest wejścia", -10, 0, Z_FRONT + 0.5, 10, FOYER_Y, Z_FRONT + 2.5, "#55505c");
  for (let k = 1; k <= 5; k++) box("Schody", -10, 0, Z_FRONT + 1.5 + k, 10, FOYER_Y - 0.8 * k, Z_FRONT + 2.5 + k, "#5f5a66");
  // fasada z otworem drzwi
  box("Fasada", -W - 0.5, 0, Z_FRONT - 0.5, -6, 21, Z_FRONT + 0.5, C.wallOut, { texture: "brick" });
  box("Fasada", 6, 0, Z_FRONT - 0.5, W + 0.5, 21, Z_FRONT + 0.5, C.wallOut, { texture: "brick" });
  box("Fasada", -6, FOYER_Y + 10, Z_FRONT - 0.5, 6, 21, Z_FRONT + 0.5, C.wallOut, { texture: "brick" });
  // szklane drzwi (otwarte - da się przejść) i ramy
  for (const x of [-6, 6]) box("Rama drzwi", x - 0.4, FOYER_Y, Z_FRONT - 0.6, x + 0.4, FOYER_Y + 10, Z_FRONT + 0.6, C.gold, { material: "metal" });
  // markiza z neonem
  box("Daszek", -13, 15, Z_FRONT + 0.5, 13, 15.6, Z_FRONT + 6, "#1a1420");
  box("Neon Kino", -12, 16, Z_FRONT + 0.6, 12, 20.4, Z_FRONT + 1.4, "#120d18", {
    gui: { face: "front", text: "★ KINO PREDATOR ★", textColor: "#ffd34d", textSize: 46, bg: "#120d18" },
  });
  for (let i = 0; i <= 16; i++) add({ name: "Żarówka", shape: "sphere", x: -12 + i * 1.5, y: 15.8, z: Z_FRONT + 5.6, sx: 0.5, sy: 0.5, sz: 0.5, color: "#ffe27a", material: "neon", collide: false, locked: true });
  lamp("Światło markizy", 0, 14, Z_FRONT + 4, "#ffcf7a", 26, 1.3, 0.6);
  // plakaty na zewnątrz po bokach wejścia
  box("Gablota", -22, FOYER_Y + 1, Z_FRONT + 0.5, -14, FOYER_Y + 11, Z_FRONT + 0.9, "#1d3b8f", {
    collide: false,
    gui: { face: "front", text: "PIOTR\nW KOSMOSIE\n🚀\nteraz w kinie", textColor: "#ffffff", textSize: 12, bg: "#1d3b8f" },
  });
  box("Gablota", 14, FOYER_Y + 1, Z_FRONT + 0.5, 22, FOYER_Y + 11, Z_FRONT + 0.9, "#8f1d1d", {
    collide: false,
    gui: { face: "front", text: "PREDATOR\nFILM\n🎬\nseanse codziennie", textColor: "#ffe9a8", textSize: 12, bg: "#8f1d1d" },
  });

  // ---------- hol ----------
  box("Wykładzina holu", -W + 0.5, FOYER_Y, Z_MID + 0.5, W - 0.5, FOYER_Y + 0.08, Z_FRONT - 0.5, C.carpet, { collide: false });
  box("Ściana holu", -W - 0.5, FOYER_Y, Z_MID, -W + 0.5, FOYER_TOP, Z_FRONT, C.wallIn);
  box("Ściana holu", W - 0.5, FOYER_Y, Z_MID, W + 0.5, FOYER_TOP, Z_FRONT, C.wallIn);
  box("Dach holu", -W - 0.5, FOYER_TOP, Z_MID, W + 0.5, FOYER_TOP + 1, Z_FRONT + 0.5, "#19131d");
  // złote listwy pod sufitem
  for (const x of [-W + 0.6, W - 0.6]) box("Listwa", x - 0.1, FOYER_TOP - 0.8, Z_MID, x + 0.1, FOYER_TOP - 0.5, Z_FRONT, C.gold, { material: "neon", collide: false });
  for (const [x, z] of [[-14, 20], [14, 20], [-14, 34], [14, 34]]) lamp("Lampa holu", x, FOYER_TOP - 1.2, z, "#ffd9a0", 30, 1.1, 1.4);
  // kolumny
  for (const x of [-8, 8]) for (const z of [18, 30]) box("Kolumna", x - 0.8, FOYER_Y, z - 0.8, x + 0.8, FOYER_TOP, z + 0.8, "#3b2a40", { shape: "cylinder" });

  // kasa biletowa (po lewej) z kasjerem
  box("Kasa", -30, FOYER_Y, 30, -16, FOYER_Y + 3.4, 32, "#3b1d2a", { click: { text: "Kup bilet 🎟️", distance: 12 } });
  box("Blat kasy", -30.3, FOYER_Y + 3.4, 29.7, -15.7, FOYER_Y + 3.7, 32.3, C.gold, { material: "metal" });
  box("Szyba kasy", -30, FOYER_Y + 3.7, 31.4, -16, FOYER_Y + 8, 31.6, "#bfe3ff", { material: "glass", transparency: 0.7 });
  box("Napis kasy", -30, FOYER_Y + 8.4, 30.8, -16, FOYER_Y + 10.4, 31.2, "#111016", { collide: false, gui: { face: "front", text: "🎟️ KASA BILETOWA", textColor: "#ffd34d", textSize: 55, bg: "#111016" } });
  add({ name: "Kasjerka", kind: "npc", x: -23, y: FOYER_Y + 2.6, z: 27.6, sx: 2, sy: 5.2, sz: 2, ry: 180, color: "#ffffff", transparency: 0, locked: true });

  // bar z popcornem (po prawej)
  box("Bar", 16, FOYER_Y, 30, 30, FOYER_Y + 3.4, 32, "#3b1d2a");
  box("Blat baru", 15.7, FOYER_Y + 3.4, 29.7, 30.3, FOYER_Y + 3.7, 32.3, C.gold, { material: "metal" });
  box("Maszyna do popcornu", 24.5, FOYER_Y + 3.7, 29.9, 28.5, FOYER_Y + 8.2, 32.1, "#fff3c4", { material: "glass", transparency: 0.45, click: { text: "Weź popcorn 🍿", distance: 12 } });
  box("Daszek maszyny", 24.3, FOYER_Y + 8.2, 29.7, 28.7, FOYER_Y + 8.9, 32.3, "#c0392b");
  for (let i = 0; i < 14; i++) {
    const a = i * 2.39996;
    add({ name: "Popcorn", shape: "sphere", x: 26.5 + Math.cos(a) * (0.4 + (i % 4) * 0.35), y: FOYER_Y + 4.2 + (i % 3) * 0.35, z: 31 + Math.sin(a) * 0.6, sx: 0.55, sy: 0.5, sz: 0.55, color: "#ffe9a0", collide: false, locked: true });
  }
  box("Dystrybutor coli", 18, FOYER_Y + 3.7, 30.2, 21, FOYER_Y + 7.4, 31.8, "#b3121f", { click: { text: "Weź colę 🥤", distance: 12 } });
  box("Logo coli", 18.2, FOYER_Y + 5, 31.8, 20.8, FOYER_Y + 6.6, 31.95, "#ffffff", { collide: false, gui: { face: "front", text: "COLA 🥤", textColor: "#b3121f", textSize: 50, bg: "#ffffff" } });
  box("Menu baru", 16, FOYER_Y + 8.4, 30.8, 30, FOYER_Y + 10.4, 31.2, "#111016", { collide: false, gui: { face: "front", text: "🍿 Popcorn · 🥤 Cola · 🌭 Hot-dog", textColor: "#ffffff", textSize: 45, bg: "#111016" } });
  add({ name: "Barman", kind: "npc", x: 22, y: FOYER_Y + 2.6, z: 27.6, sx: 2, sy: 5.2, sz: 2, ry: 180, color: "#ffffff", locked: true });

  // tablica repertuaru (lewa ściana) - filmy klikane, tytuły ustawia skrypt (pokazuje tylko wgrane filmy)
  box("Tablica", -W + 0.5, FOYER_Y + 1.5, 13.5, -W + 0.9, FOYER_Y + 11.5, 27.5, "#141018", {
    collide: false,
    gui: { face: "right", text: "", bg: "#141018" },
  });
  box("Napis repertuar", -W + 0.5, FOYER_Y + 11.6, 13.5, -W + 0.9, FOYER_Y + 13.6, 27.5, "#141018", {
    collide: false,
    gui: { face: "right", text: "🎬 REPERTUAR - kliknij film, a włączy się w sali", textColor: "#ffd34d", textSize: 42, bg: "#141018" },
  });
  for (let i = 0; i < KINO_BOARD; i++) {
    const col = i % 3, row = Math.floor(i / 3);
    const z = 16 + col * 4.6, y = FOYER_Y + 8.6 - row * 5;
    add({
      name: "Film" + (i + 1), x: -W + 1.05, y, z, sx: 0.3, sy: 4, sz: 4, color: ["#1d3b8f", "#5a2d91", "#8f1d1d", "#1d6b4f", "#8f5b1d", "#2d5a91"][i], locked: true, collide: false,
      click: { text: "Włącz ten film 🎬", distance: 16 },
      gui: { face: "right", text: "▶\nFILM " + (i + 1), textColor: "#ffffff", textSize: 22 },
    });
  }

  // plakaty (prawa ściana)
  const posters: [string, string, string][] = [
    ["PIOTR W KOSMOSIE\n🚀\nodcinek 1", "#1d3b8f", "#ffffff"],
    ["PIOTR W KOSMOSIE\n🪐\nodcinek 2", "#5a2d91", "#ffffff"],
    ["PREDATOR\n🎬\nFILM\nczęść 1", "#8f1d1d", "#ffe9a8"],
    ["PREDATOR\nczęść 2\n✨\nWKRÓTCE", "#1a1a1f", "#ffd34d"],
  ];
  posters.forEach(([text, bg, color], i) => {
    const z = 15.5 + i * 3.6;
    box("Rama plakatu", W - 0.9, FOYER_Y + 2.6, z - 1.6, W - 0.5, FOYER_Y + 9.4, z + 1.6, C.gold, { material: "metal", collide: false });
    box("Plakat", W - 1, FOYER_Y + 2.9, z - 1.35, W - 0.85, FOYER_Y + 9.1, z + 1.35, bg, { collide: false, gui: { face: "left", text, textColor: color, textSize: 13, bg } });
  });

  // kanapy przy wejściu (można usiąść) i rośliny
  for (const x of [-26, 26]) {
    add({ name: "Kanapa", kind: "seat", x, y: FOYER_Y + 0.6, z: 38.5, sx: 7, sy: 1.2, sz: 2.6, ry: 180, color: "#5a1830", locked: true });
    box("Oparcie kanapy", x - 3.5, FOYER_Y, 40, x + 3.5, FOYER_Y + 3.2, 40.8, "#4a1226");
  }
  for (const [x, z] of [[-12, 39], [12, 39], [-31, 14], [31, 37]]) {
    box("Donica", x - 0.9, FOYER_Y, z - 0.9, x + 0.9, FOYER_Y + 1.6, z + 0.9, "#3a2a20", { shape: "cylinder" });
    add({ name: "Roślina", shape: "sphere", x, y: FOYER_Y + 3, z, sx: 2.6, sy: 3, sz: 2.6, color: "#2f7a3a", collide: false, locked: true });
  }
  // słupki z taśmą prowadzące do sali
  for (const x of [-7, 7]) {
    for (const z of [15, 21]) {
      box("Słupek", x - 0.25, FOYER_Y, z - 0.25, x + 0.25, FOYER_Y + 2.6, z + 0.25, C.gold, { shape: "cylinder", material: "metal" });
    }
    box("Taśma", x - 0.08, FOYER_Y + 2.1, 15, x + 0.08, FOYER_Y + 2.4, 21, "#9b111e", { collide: false });
  }

  // ---------- ściana między holem a salą (drzwi na środku) ----------
  box("Ściana sali", -W - 0.5, 0, Z_MID - 0.5, -5, HALL_TOP, Z_MID + 0.5, C.wallIn);
  box("Ściana sali", 5, 0, Z_MID - 0.5, W + 0.5, HALL_TOP, Z_MID + 0.5, C.wallIn);
  box("Ściana sali", -5, FOYER_Y + 10, Z_MID - 0.5, 5, HALL_TOP, Z_MID + 0.5, C.wallIn);
  for (const x of [-5, 5]) box("Rama drzwi sali", x - 0.4, FOYER_Y, Z_MID - 0.6, x + 0.4, FOYER_Y + 10, Z_MID + 0.6, C.gold, { material: "metal" });
  box("Napis sala", -6, FOYER_Y + 10.4, Z_MID + 0.5, 6, FOYER_Y + 12.6, Z_MID + 0.9, "#111016", {
    collide: false,
    gui: { face: "front", text: "SALA 1 🎬", textColor: "#ffd34d", textSize: 60, bg: "#111016" },
  });

  // ---------- sala kinowa ----------
  box("Wykładzina sali", -W + 0.5, 0, Z_SCREEN + 0.5, W - 0.5, 0.08, Z_MID - 0.5, C.hallCarpet, { collide: false });
  box("Ściana sali", -W - 0.5, 0, Z_SCREEN - 0.5, -W + 0.5, HALL_TOP, Z_MID, C.hallWall);
  box("Ściana sali", W - 0.5, 0, Z_SCREEN - 0.5, W + 0.5, HALL_TOP, Z_MID, C.hallWall);
  box("Ściana ekranu", -W - 0.5, 0, Z_SCREEN - 0.5, W + 0.5, HALL_TOP, Z_SCREEN + 0.5, "#111015");
  box("Sufit sali", -W - 0.5, HALL_TOP, Z_SCREEN - 0.5, W + 0.5, HALL_TOP + 1, Z_MID + 0.5, "#0f0c13");
  // panele akustyczne na ścianach bocznych
  for (let z = Z_SCREEN + 8; z < Z_MID - 4; z += 8)
    for (const s of [-1, 1]) box("Panel", s * (W - 0.7) - 0.2, 6, z - 2.6, s * (W - 0.7) + 0.2, 24, z + 2.6, (z / 8) % 2 ? "#3a1526" : "#2a1030", { collide: false });
  // kinkiety (przygaszają się w czasie seansu razem z całą salą)
  for (let z = Z_SCREEN + 12; z < Z_MID - 4; z += 16) for (const s of [-1, 1]) lamp("Kinkiet", s * (W - 1.2), 14, z, "#ffb36b", 18, 0.7, 0.9);
  // gwiazdki na suficie
  for (let i = 0; i < 24; i++) {
    const x = Math.sin(i * 12.9898) * 30, z = Z_SCREEN + 6 + ((i * 37) % 66);
    add({ name: "Gwiazdka", shape: "sphere", x, y: HALL_TOP - 0.3, z, sx: 0.35, sy: 0.35, sz: 0.35, color: "#fff6d8", material: "neon", collide: false, locked: true });
  }

  // ekran, rama, kurtyna, scena
  box("Rama ekranu", -23.5, 2.8, Z_SCREEN + 0.5, 23.5, 29.6, Z_SCREEN + 0.8, "#050506", { collide: false });
  add({
    name: "Ekran", x: 0, y: 16.4, z: Z_SCREEN + 1, sx: 44, sy: 24.75, sz: 0.3, color: "#08080c", locked: true,
    screen: { face: "front", range: 72 },
    gui: { face: "front", text: "KINO PREDATOR\n\nWybierz film na tablicy w holu albo pilotem 🎬", textColor: "#d4a017", textSize: 7, bg: "#0a0a12" },
  });
  for (const s of [-1, 1]) {
    box("Kurtyna", s * 23.6 - 3.2, 1.2, Z_SCREEN + 0.9, s * 23.6 + 3.2, 29.8, Z_SCREEN + 2.4, "#7d0d1e", { collide: false });
    for (let k = 0; k < 4; k++) box("Fałda", s * 23.6 - 2.8 + k * 1.6, 1.2, Z_SCREEN + 2.3, s * 23.6 - 2.3 + k * 1.6, 29.8, Z_SCREEN + 2.6, "#62091a", { collide: false });
  }
  box("Lambrekin", -27, 28.8, Z_SCREEN + 0.9, 27, 30, Z_SCREEN + 2.8, "#62091a", { collide: false });
  box("Scena", -30, 0, Z_SCREEN + 0.5, 30, 1.2, Z_SCREEN + 6.5, "#241a2a");
  box("Listwa sceny", -30, 1.0, Z_SCREEN + 6.5, 30, 1.2, Z_SCREEN + 6.7, C.gold, { material: "neon", collide: false });

  // amfiteatr: rzędy foteli (rząd 0 przy ekranie na podłodze, ostatni na poziomie holu)
  for (let r = 1; r < ROWS; r++) {
    const z0 = rowZ(r) - 3, z1 = r === ROWS - 1 ? Z_MID - 0.5 : rowZ(r) + 3;
    box("Stopień", -W + 0.5, 0, z0, W - 0.5, rowTop(r), z1, "#2b1420");
    box("Wykładzina stopnia", -W + 0.5, rowTop(r), z0, W - 0.5, rowTop(r) + 0.05, z1, C.hallCarpet, { collide: false });
    // podświetlone krawędzie stopni w przejściach
    for (const x of [-27, 0, 27]) box("Światełko stopnia", x - 1.5, rowTop(r) - 0.25, z0 - 0.06, x + 1.5, rowTop(r) - 0.1, z0 + 0.02, "#ffb347", { material: "neon", collide: false });
  }
  for (let r = 0; r < ROWS; r++) {
    const top = rowTop(r), z = rowZ(r);
    const xs: number[] = [];
    for (let i = 0; i < 5; i++) xs.push(-(4 + i * 3.6), 4 + i * 3.6);
    xs.sort((a, b) => a - b);
    xs.forEach((x, i) => {
      add({ name: `Fotel ${r + 1}-${i + 1}`, kind: "seat", x, y: top + 0.5, z: z - 0.2, sx: 3, sy: 1, sz: 3, color: C.seat, locked: true });
      box("Oparcie", x - 1.5, top + 1, z + 1.3, x + 1.5, top + 4.2, z + 1.9, C.seatBack);
    });
    // podłokietniki między fotelami
    for (const side of [-1, 1])
      for (let i = 0; i <= 5; i++) {
        const x = side * (2.2 + i * 3.6);
        box("Podłokietnik", x - 0.2, top, z - 1.6, x + 0.2, top + 2.2, z + 1.3, "#1a0d12");
      }
    box("Numer rzędu", -W + 0.6, top + 0.5, z - 0.6, -W + 0.8, top + 2.5, z + 0.6, "#111016", { collide: false, gui: { face: "right", text: String(r + 1), textColor: "#ffb347", textSize: 70, bg: "#111016" } });
  }

  // kabina projektora nad drzwiami i promień światła (widoczny w czasie seansu)
  box("Kabina", -4, 19, Z_MID - 1.6, 4, 24, Z_MID - 0.5, "#141018");
  add({ name: "Okienko projektora", x: 0, y: 21.5, z: Z_MID - 1.7, sx: 2, sy: 1.2, sz: 0.2, color: "#fff8e0", material: "neon", collide: false, locked: true });
  add({
    name: "Promien", x: 0, y: 19, z: (Z_MID - 1.7 + Z_SCREEN + 1) / 2, sx: 10, sy: 7, sz: Z_MID - 1.7 - (Z_SCREEN + 1), rx: 3.6,
    color: "#cfe3ff", material: "neon", transparency: 1, collide: false, locked: true,
  });
  // panel sterowania przy wejściu do sali (to samo co pilot w okienku)
  box("Pulpit", 22, rowTop(ROWS - 1), 8.5, 26, rowTop(ROWS - 1) + 3, 10.5, "#141018");
  const btn = (name: string, x: number, color: string, text: string, label: string) =>
    add({ name, x, y: rowTop(ROWS - 1) + 3.4, z: 9.5, sx: 1.2, sy: 0.8, sz: 1.2, color, material: "neon", locked: true, click: { text, distance: 12 }, label });
  btn("Przycisk pauza", 22.8, "#ffd34d", "Pauza / wznów", "⏯");
  btn("Przycisk od nowa", 24, "#4dd2ff", "Od nowa", "⏮");
  btn("Przycisk stop", 25.2, "#ff4d4d", "Wyłącz film", "⏹");
  box("Wyjście", -5, FOYER_Y + 7, Z_MID - 0.9, -1, FOYER_Y + 8.4, Z_MID - 0.5, "#0d3b1d", { collide: false, gui: { face: "back", text: "🚪 WYJŚCIE", textColor: "#6dff8a", textSize: 60, bg: "#0d3b1d" } });

  // przedmioty z części (jak Tool z klocków w Roblox Studio): cola się pije (3 łyki), popcorn je (5 garści), potem znikają
  const cola = makeTool("Cola");
  const popcorn = makeTool("Popcorn");
  const badges: BadgeDef[] = [
    { id: newId(), name: "Bilet do kina", icon: "🎟️", description: "Kup bilet w kasie Kina Predator", trigger: "script", reward: 5 },
    { id: newId(), name: "Popcorn!", icon: "🍿", description: "Weź popcorn przed seansem", trigger: "script", reward: 5 },
    { id: newId(), name: "Kinomaniak", icon: "🎬", description: "Obejrzyj 5 minut filmu na fotelu", trigger: "script", reward: 15 },
  ];
  const scripts: WorldScript[] = [{ id: newId(), name: "Kino", type: "lua", enabled: true, source: KINO_SCRIPT }];
  return {
    parts,
    scripts,
    guis: kinoGuis(),
    tools: [cola, popcorn],
    badges,
    skyColor: "#1b1530",
    skybox: "night",
    atmosphere: { hour: 20.5, cycle: 0, weather: "clear", wind: 0.1 },
    light: { brightness: 1, fog: 0, flashlight: false },
    gravity: 196.2,
    pvp: false,
    characters: [],
    animations: [],
    genre: "hangout",
  };
}

/** okno wyboru filmu: przewijana lista (ScrollingFrame) - seriale (klik = rozwija odcinki) i pojedyncze filmy; wiersze R1..Rn wypełnia skrypt */
function kinoList(): GuiDef {
  const t = new Tree("kf");
  const win = t.add("Frame", "Okno", null, { AnchorPoint: v2(0.5, 0.5), Position: ud(0.5, 0.5, 0, 24), Size: ud(0.56, 0.8), BackgroundColor3: "#1a1220", BorderSizePixel: 0 });
  t.add("UISizeConstraint", "Min", win, { MinSize: v2(300, 280) });
  t.corner(win, 16);
  t.stroke(win, "#d4a017", 3);
  t.label("Tytul", win, 0.04, 0.02, 0.92, 0.09, "🎬 Wybierz film lub serial", "#ffd34d", {}, 34);
  t.label("Info", win, 0.04, 0.11, 0.92, 0.06, "Kliknij serial, żeby zobaczyć odcinki - listę przewijasz kółkiem myszy albo palcem", "#cfc6d8", { Font: "SourceSans" }, 20);
  const frame = t.add("ScrollingFrame", "Lista", win, {
    Position: ud(0.04, 0.19), Size: ud(0.92, 0.65), BackgroundColor3: "#0e0a12", BorderSizePixel: 0, CanvasSize: ud(0, 0), AutomaticCanvasSize: "Y", ScrollBarThickness: 10,
  });
  t.corner(frame, 10);
  t.add("UIListLayout", "Uklad", frame, { FillDirection: "Vertical", Padding: { Scale: 0, Offset: 6 }, SortOrder: "LayoutOrder", HorizontalAlignment: "Left", VerticalAlignment: "Top" });
  t.add("UIPadding", "Odstep", frame, { PaddingTop: { Scale: 0, Offset: 6 }, PaddingBottom: { Scale: 0, Offset: 6 }, PaddingLeft: { Scale: 0, Offset: 6 } });
  for (let i = 1; i <= KINO_ROWS; i++)
    t.add("TextButton", "R" + i, frame, {
      Size: { X: { Scale: 1, Offset: -26 }, Y: { Scale: 0, Offset: 46 } }, LayoutOrder: i, BackgroundColor3: "#3a1526", BorderSizePixel: 0, Text: "", TextColor3: "#ffffff",
      TextSize: 21, Font: "SourceSansBold", TextXAlignment: "Left", Visible: false,
    });
  const close = t.button("Zamknij", win, 0.36, 0.87, 0.28, 0.095, "✖ Zamknij", "#555a70", "#ffffff", { Action: { type: "close" } }, 26);
  t.corner(close, 12);
  return t.gui("Filmy", false, { modal: true });
}

function kinoGuis(): GuiDef[] {
  let id = 0;
  const el = (type: GuiEl["type"], name: string, x: number, y: number, w: number, h: number, o: Partial<GuiEl> = {}): GuiEl => ({ id: `ki${++id}`, type, name, x, y, w, h, ...o });
  const button = (name: string, x: number, y: number, w: number, h: number, text: string, bg: string, size = 18, o: Partial<GuiEl> = {}) =>
    el("button", name, x, y, w, h, { text, fontSize: size, bold: true, color: "#ffffff", bg, bg2: "#140d18", radius: 10, border: "#d4a01788", borderWidth: 2, align: "center", ...o });
  return [
    {
      id: "kiPilot", name: "Pilot", open: true,
      elements: [
        el("frame", "Tlo", 79, 26, 20, 31, { bg: "#120d18", bgOpacity: 0.82, radius: 14, border: "#d4a017", borderWidth: 2 }),
        el("text", "Naglowek", 80, 27, 18, 4, { text: "🎬 PILOT KINA", fontSize: 16, bold: true, color: "#ffd34d", align: "center" }),
        el("text", "Tytul", 80, 31, 18, 5, { text: "🎬 Nic nie gra", fontSize: 14, bold: true, color: "#ffffff", align: "center" }),
        el("text", "Czas", 80, 36, 18, 4, { text: "Wybierz film 🎞", fontSize: 14, color: "#cfc6d8", align: "center" }),
        button("Wybierz", 80, 40.5, 18, 5, "🎞 Filmy", "#7d0d1e", 16),
        button("Pauza", 80, 46, 8.8, 4.8, "⏸ Pauza", "#2d2a52", 14),
        button("OdNowa", 89.2, 46, 8.8, 4.8, "⏮ Od nowa", "#2d2a52", 14),
        button("Stop", 80, 51.3, 18, 4.6, "⏹ Wyłącz film", "#3a3a44", 14),
      ],
    },
    kinoList(),
  ];
}

/** skrypt serwera Kina (Lua) */
export const KINO_SCRIPT = `-- Kino Predator: wspólne oglądanie filmów. Filmy i seriale wgrywa admin serwera (panel admina → Aplikacje → Filmy i seriale),
-- a gra pokazuje tylko te, które są na serwerze. playVideo pilnuje, żeby wszyscy widzieli ten sam moment.
local EKRAN = "Ekran"
local NA_TABLICY = ${KINO_BOARD}
local WIERSZE = ${KINO_ROWS}
local films = {}
local shows = {}   -- seriale: { {id=, title=, eps={filmy po kolei}} }
local loose = {}   -- pojedyncze filmy
local top = {}     -- pozycje tablicy: seriale, potem pojedyncze filmy
local view = {}    -- per gracz: które seriale rozwinięte i co pokazują wiersze listy
local light = {}
local watched = {}

local function titleOf(id)
  for _, f in ipairs(films) do
    if f.id == id then return f.title end
  end
  return id
end

local function filmLine(f)
  if not f then return "—" end
  if f.duration and f.duration > 0 then return "▶ " .. f.title .. "  (" .. formatTime(math.floor(f.duration)) .. ")" end
  return "▶ " .. f.title
end

-- wiersz listy: napis i kolor; serial = nagłówek (klik rozwija odcinki), odcinek jest wcięty
local function rowLook(v, e)
  if e.kind == "show" then
    local s = e.s
    return (v.open[s.id] and "▾ " or "▸ ") .. "📺 " .. s.title .. "   ·   " .. #s.eps .. " odc.", "#5a1a34"
  end
  if e.n then return "      " .. e.n .. ".  " .. filmLine(e.f), "#2e1a42" end
  return "🎬 " .. e.f.title .. (e.f.duration and e.f.duration > 0 and ("  (" .. formatTime(math.floor(e.f.duration)) .. ")") or ""), "#3a1526"
end

local function entriesFor(v)
  local out = {}
  for _, s in ipairs(shows) do
    out[#out + 1] = { kind = "show", s = s }
    if v.open[s.id] then
      for i, f in ipairs(s.eps) do out[#out + 1] = { kind = "film", f = f, n = i } end
    end
  end
  for _, f in ipairs(loose) do out[#out + 1] = { kind = "film", f = f } end
  return out
end

-- rysuje listę jednego gracza (wysyła tylko to, co się zmieniło)
local function drawList(p)
  local v = view[p]
  if not v then return end
  local entries = entriesFor(v)
  v.entries = entries
  local ui = PlayerGui(p)["Filmy"]
  for i = 1, WIERSZE do
    local e = entries[i]
    local text, color = "", ""
    if e then text, color = rowLook(v, e) end
    local key = text .. "|" .. color
    if v.cache[i] ~= key then
      v.cache[i] = key
      setGuiText(p, "Filmy", "R" .. i, text)
      local node = ui:FindFirstChild("R" .. i, true)
      if node then
        node.Visible = e ~= nil
        if e then node.BackgroundColor3 = color end
      end
    end
  end
  local info
  if #films == 0 then
    info = "Brak filmów - admin wgrywa je w panelu (Aplikacje → Filmy i seriale)"
  elseif #entries > WIERSZE then
    info = "Pierwsze " .. WIERSZE .. " z " .. #entries .. " pozycji - przewijaj listę"
  elseif #shows > 0 then
    info = "Kliknij serial, żeby zobaczyć odcinki · listę przewijasz kółkiem myszy albo palcem"
  else
    info = "Kliknij film - włączy się dla całej sali"
  end
  if v.info ~= info then
    v.info = info
    setGuiText(p, "Filmy", "Info", info)
  end
end

local function newView(p)
  local cache = {}
  for i = 1, WIERSZE do cache[i] = "|" end
  view[p] = { open = {}, entries = {}, cache = cache }
end

-- odświeża listę filmów z serwera (nowo wgrane pojawiają się same)
local function refresh()
  films = getVideos()
  shows, loose = {}, {}
  local byId = {}
  for _, f in ipairs(films) do
    if f.show and f.show ~= "" then
      local s = byId[f.show]
      if not s then
        s = { id = f.show, title = f.showTitle or f.show, eps = {} }
        byId[f.show] = s
        shows[#shows + 1] = s
      end
      s.eps[#s.eps + 1] = f
    else
      loose[#loose + 1] = f
    end
  end
  top = {}
  for _, s in ipairs(shows) do top[#top + 1] = { kind = "show", s = s } end
  for _, f in ipairs(loose) do top[#top + 1] = { kind = "film", f = f } end
  for i = 1, NA_TABLICY do
    local e = top[i]
    if e then
      if e.kind == "show" then setLabel("Film" .. i, "📺 " .. e.s.title .. "\\n" .. #e.s.eps .. " odc.")
      else setLabel("Film" .. i, "🎬 " .. e.f.title) end
      setVisible("Film" .. i, true)
    else
      setLabel("Film" .. i, "")
      setVisible("Film" .. i, false)
    end
  end
  for _, p in ipairs(getPlayers()) do drawList(p) end
end

-- pilot: tytuł, czas i przycisk pauzy
local function status(target)
  local v = getVideo(EKRAN)
  if not v then
    setGuiText(target, "Pilot", "Tytul", "🎬 Nic nie gra")
    setGuiText(target, "Pilot", "Czas", "Wybierz film 🎞")
    setGuiText(target, "Pilot", "Pauza", "⏸ Pauza")
    setLabel("Napis sala", "")
    return
  end
  local t = formatTime(math.floor(v.time))
  if v.duration > 0 then t = t .. " / " .. formatTime(math.floor(v.duration)) end
  setGuiText(target, "Pilot", "Tytul", "🎬 " .. titleOf(v.id))
  setGuiText(target, "Pilot", "Czas", (v.paused and "⏸ " or "▶ ") .. t)
  setGuiText(target, "Pilot", "Pauza", v.paused and "▶ Wznów" or "⏸ Pauza")
  if target == nil then setLabel("Napis sala", (v.paused and "⏸ " or "🔴 Seans: ") .. titleOf(v.id)) end
end

-- jeden pilot na całą salę: chwila przerwy między poleceniami (żeby nikt nie "klikał w kółko")
local function canAct(p)
  if not cooldown("kino:" .. getUserId(p) .. ":" .. playerName(p), 3) then
    tell(p, "⏳ Chwilka - pilot odpoczywa")
    return false
  end
  if not cooldown("kino:sala", 1.5) then
    tell(p, "⏳ Ktoś właśnie zmienia film")
    return false
  end
  return true
end

local function start(p, f)
  if not canAct(p) then return end
  if playVideo(EKRAN, f.id, 0) then
    say("🎬 " .. playerName(p) .. " włącza film „" .. f.title .. "” - zapraszamy na salę!")
    setTransparency("Promien", 0.9)
    status(nil)
  else
    tell(p, "Nie udało się włączyć filmu - może został usunięty")
    refresh()
  end
end

local function togglePause(p)
  local v = getVideo(EKRAN)
  if not v then
    tell(p, "Najpierw wybierz film 🎞")
    return
  end
  if not canAct(p) then return end
  if v.paused then
    resumeVideo(EKRAN)
    setTransparency("Promien", 0.9)
    say("▶ " .. playerName(p) .. " wznawia film")
  else
    pauseVideo(EKRAN)
    setTransparency("Promien", 1)
    say("⏸ " .. playerName(p) .. " zatrzymuje film")
  end
  status(nil)
end

local function restart(p)
  local v = getVideo(EKRAN)
  if not v then
    tell(p, "Najpierw wybierz film 🎞")
    return
  end
  if not canAct(p) then return end
  seekVideo(EKRAN, 0)
  if v.paused then resumeVideo(EKRAN) end
  setTransparency("Promien", 0.9)
  say("⏮ " .. playerName(p) .. " puszcza film od początku")
  status(nil)
end

local function stop(p)
  if not getVideo(EKRAN) then return end
  if not canAct(p) then return end
  stopVideo(EKRAN)
  setTransparency("Promien", 1)
  say("⏹ " .. playerName(p) .. " wyłącza film")
  status(nil)
end

refresh()
every(15, refresh)
every(1, function() status(nil) end)

onPlayerJoin(function(p)
  newView(p)
  drawList(p)
  status(p)
  tell(p, "🍿 Witaj w Kinie Predator! Wybierz film na tablicy w holu albo pilotem (po prawej), usiądź w fotelu i oglądaj razem z innymi.")
end)

onPlayerLeave(function(p)
  view[p] = nil
  light[p] = nil
  watched[p] = nil
end)

onGuiClick(function(p, gui, button)
  if gui == "Pilot" then
    if button == "Wybierz" then
      refresh()
      showGui(p, "Filmy")
    elseif button == "Pauza" then togglePause(p)
    elseif button == "OdNowa" then restart(p)
    elseif button == "Stop" then stop(p) end
  elseif gui == "Filmy" then
    local i = tonumber(string.match(button, "^R(%d+)$"))
    local v = view[p]
    local e = i and v and v.entries[i]
    if not e then return end
    if e.kind == "show" then
      v.open[e.s.id] = not v.open[e.s.id] or nil
      drawList(p)
    else
      hideGui(p, "Filmy")
      start(p, e.f)
    end
  end
end)

onPartClick(function(p, name)
  local i = tonumber(string.match(name, "^Film(%d+)$"))
  if i then
    local e = top[i]
    if not e then return end
    if e.kind == "show" then
      if view[p] then view[p].open[e.s.id] = true end
      drawList(p)
      showGui(p, "Filmy")
      return
    end
    return start(p, e.f)
  end
  if name == "Przycisk pauza" then return togglePause(p) end
  if name == "Przycisk od nowa" then return restart(p) end
  if name == "Przycisk stop" then return stop(p) end
  if name == "Kasa" then
    tell(p, "🎟️ Proszę, oto bilet! Sala 1 jest na wprost - miłego seansu.")
    awardBadge(p, "Bilet do kina")
  elseif name == "Maszyna do popcornu" then
    if hasTool(p, "Popcorn") then setToolUses(p, "Popcorn", 5) else giveTool(p, "Popcorn") end
    tell(p, "🍿 Świeży, ciepły popcorn! Kliknij, żeby jeść - starczy na 5 garści.")
    effect("dust", 26.5, 10.5, 31, 10)
    awardBadge(p, "Popcorn!")
  elseif name == "Dystrybutor coli" then
    if hasTool(p, "Cola") then setToolUses(p, "Cola", 3) else giveTool(p, "Cola") end
    tell(p, "🥤 Zimna cola! Weź ją do ręki i kliknij, żeby się napić - starczy na 3 łyki.")
  end
end)

-- cola i popcorn znikają same po ostatnim użyciu (serwer liczy łyki); tu tylko podpowiedź, gdzie dobrać
onToolUse(function(p, tool, left)
  if left ~= 0 then return end
  if tool == "Cola" then tell(p, "🥤 Puszka pusta - weź następną z dystrybutora coli.") end
  if tool == "Popcorn" then tell(p, "🍿 Pusty kubek! Dobierz przy maszynie do popcornu.") end
end)

onVideoEnd(function(screen, id)
  setTransparency("Promien", 1)
  say("🎬 Koniec filmu „" .. titleOf(id) .. "”. Wybierz następny na tablicy albo pilotem!")
  status(nil)
end)

-- światło: w sali gaśnie w czasie seansu (w holu i na zewnątrz zostaje normalne); minuty oglądania na fotelu
every(0.5, function()
  local v = getVideo(EKRAN)
  local playing = v ~= nil and not v.paused
  for _, p in ipairs(getPlayers()) do
    local x, y, z = getPlayerPosition(p)
    local b = 1
    if z < ${Z_MID - 0.5} and z > ${Z_SCREEN} and math.abs(x) < ${W} then
      if playing then b = 0.12 elseif v then b = 0.4 else b = 0.75 end
    end
    if light[p] ~= b then
      light[p] = b
      setLight(b, nil, p)
    end
    if playing and getSeat(p) and string.match(getSeat(p), "^Fotel") then
      watched[p] = (watched[p] or 0) + 0.5
      if watched[p] == 300 then awardBadge(p, "Kinomaniak") end
    end
  end
end)
`;
