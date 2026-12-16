// Mukbang - wesoła restauracja: zamawiasz jedzenie przy ladzie (menu w okienku), kucharze je przygotowują, danie pojawia się
// na tacce przy ladzie, bierzesz je do ręki i jesz gryz po gryzie (animacja jedzenia / picia, zużycie porcjami).
// Do tego studio LIVE z kamerą i licznikiem widzów, wyzwania mukbangu na czas, quiz szefa kuchni, klienci-NPC czekający
// na zamówienia (praca kelnera) i tablica "najwięcej zjedzone". "Pełny brzuszek" daje przerwę - jemy dla zabawy, nie na siłę.
// Jedzenie, naczynia i meble to własne modele z Blendera (scripts/blender/mukbang_food.py -> assets/mukbang -> mukbangMeshes.ts).
import type { GuiDef, GuiEl } from "../gui.ts";
import type { ActionAnim, BadgeDef, Part, ToolDef, ToolPart, WorldData, WorldScript, WorldSound } from "../types.ts";
import { ACTION_TIME } from "../toolAnim.ts";
import type { PartMesh } from "../meshes.ts";
import { makePart, newId } from "../world.ts";
import { Tree, ud, v2 } from "./guiKit.ts";
import { synth } from "./candyTycoon.ts";
import { MUKBANG_MODELS } from "./mukbangMeshes.ts";

export interface Dish {
  id: string;
  name: string;
  emoji: string;
  /** cena w monetach gry */
  price: number;
  /** ile gryzów / łyków */
  bites: number;
  /** ile sekund przygotowuje kuchnia */
  prep: number;
  /** ile brzuszka zapełnia jeden gryz (100 = pełny) */
  fill: number;
  drink?: boolean;
  sweet?: boolean;
}

export const DISHES: Dish[] = [
  { id: "burger", name: "Burger", emoji: "🍔", price: 10, bites: 4, prep: 4, fill: 7 },
  { id: "pizza", name: "Pizza", emoji: "🍕", price: 18, bites: 6, prep: 6, fill: 6 },
  { id: "pizza_slice", name: "Kawałek pizzy", emoji: "🍕", price: 6, bites: 2, prep: 2, fill: 6 },
  { id: "fries", name: "Frytki", emoji: "🍟", price: 6, bites: 5, prep: 3, fill: 4 },
  { id: "hotdog", name: "Hot-dog", emoji: "🌭", price: 8, bites: 3, prep: 3, fill: 7 },
  { id: "ramen", name: "Ramen", emoji: "🍜", price: 14, bites: 5, prep: 5, fill: 6 },
  { id: "sushi", name: "Sushi", emoji: "🍣", price: 16, bites: 5, prep: 5, fill: 5 },
  { id: "spaghetti", name: "Spaghetti", emoji: "🍝", price: 12, bites: 5, prep: 5, fill: 6 },
  { id: "kebab", name: "Kebab", emoji: "🌯", price: 10, bites: 4, prep: 4, fill: 7 },
  { id: "chicken", name: "Kurczak", emoji: "🍗", price: 14, bites: 5, prep: 5, fill: 6 },
  { id: "tacos", name: "Tacos", emoji: "🌮", price: 10, bites: 4, prep: 4, fill: 6 },
  { id: "cake", name: "Tort", emoji: "🎂", price: 20, bites: 6, prep: 6, fill: 5, sweet: true },
  { id: "icecream", name: "Lody", emoji: "🍦", price: 6, bites: 3, prep: 2, fill: 4, sweet: true },
  { id: "donut", name: "Donut", emoji: "🍩", price: 5, bites: 3, prep: 2, fill: 4, sweet: true },
  { id: "cola", name: "Cola", emoji: "🥤", price: 4, bites: 3, prep: 1, fill: 2, drink: true },
  { id: "popcorn", name: "Popcorn", emoji: "🍿", price: 5, bites: 5, prep: 2, fill: 3 },
];

/** tacki do odbioru zamówień przy ladzie */
export const TRAYS = 6;
/** klienci-NPC czekający na zamówienia */
export const CUSTOMERS = 3;
/** niegotowe dania leżą tyle pod podłogą - niewidzialny klocek dalej dałoby się kliknąć */
export const DISH_HIDDEN = 40;
/** monety na start */
export const START_COINS = 30;
/** id siatki modelu w grze */
export const meshOf = (id: string) => "mb_" + id;

const FY = 0.3; // podłoga restauracji
const H = 16; // wysokość sali
const X0 = -40, X1 = 40, Z_BACK = -46, Z_FRONT = 32;
const COUNTER_Z = 7.5; // lada (środek)
const COUNTER_TOP = FY + 3.4;
const trayX = (k: number) => -12.5 + (k - 1) * 5;

const C = {
  wall: "#fff1dc",
  wallOut: "#ff8fab",
  floor: "#f7e3c4",
  wood: "#a8693a",
  pink: "#ff5aa5",
  mint: "#7fe0c0",
  yellow: "#ffd23f",
  dark: "#3a2433",
};

export function demoMukbang(): WorldData {
  const parts: Part[] = [];
  const add = (p: Partial<Part>) => {
    const part = makePart(p);
    parts.push(part);
    return part;
  };
  const box = (name: string, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: string, o: Partial<Part> = {}) =>
    add({ name, x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, sx: Math.abs(x1 - x0), sy: Math.abs(y1 - y0), sz: Math.abs(z1 - z0), color, locked: true, ...o });
  const lamp = (name: string, x: number, y: number, z: number, color: string, range: number, brightness: number, size = 1) =>
    add({ name, shape: "sphere", x, y, z, sx: size, sy: size, sz: size, color, material: "neon", collide: false, locked: true, light: { color, range, brightness } });
  /** model z Blendera postawiony na wysokości `y0`; `size` = największy wymiar */
  const model = (id: string, name: string, x: number, y0: number, z: number, size: number, o: Partial<Part> = {}) => {
    const m = MUKBANG_MODELS[id];
    const k = size / Math.max(...m.span);
    const [sx, sy, sz] = m.span.map((v) => Math.max(0.05, v * k));
    return add({ name, mesh: meshOf(id), x, y: y0 + sy / 2, z, sx, sy, sz, color: "#ffffff", locked: true, collide: false, ...o });
  };
  /** stolik z dwoma krzesłami (siedzenia), krzesła patrzą na stół */
  const CHAIR = 2.87, TABLE = 3.6;
  const tableTop = FY + (MUKBANG_MODELS.table.span[1] * TABLE) / Math.max(...MUKBANG_MODELS.table.span);
  const seat = (name: string, x: number, z: number, ry: number) => {
    model("chair", "Krzesło", x, FY, z, CHAIR, { ry, collide: true });
    // poduszka siedzenia (to na niej się siada) w kolorze krzesła
    add({ name, kind: "seat", x, y: FY + 1.32, z: z + (ry ? 0.05 : -0.05), sx: 1.3, sy: 0.3, sz: 1.3, ry, color: "#e53935", locked: true });
  };
  const table = (x: number, z: number, n: string, food?: string) => {
    model("table", "Stolik", x, FY, z, TABLE, { collide: true });
    seat("Krzesło " + n + "A", x, z + 3.1, 0);
    seat("Krzesło " + n + "B", x, z - 3.1, 180);
    if (food) {
      model("plate", "Talerz", x - 0.3, tableTop, z + 0.4, 1.4);
      model(food, "Danie na stole", x - 0.3, tableTop + 0.1, z + 0.4, 1.2);
      model("cola", "Cola na stole", x + 1, tableTop, z - 0.6, 0.9);
      model("cutlery", "Sztućce", x + 0.9, tableTop, z + 0.7, 0.8, { ry: 90 });
    }
  };

  // ---------- na zewnątrz ----------
  box("Ziemia", -200, -1, -200, 200, 0, 200, "#7cc36b", { texture: "grass" });
  box("Chodnik", -60, 0, Z_FRONT + 0.5, 60, 0.15, 52, "#d8d2c8", { texture: "tiles" });
  box("Ulica", -120, 0, 52, 120, 0.08, 70, "#3a3a40");
  for (let x = -110; x <= 110; x += 14) box("Pasy", x - 3, 0.08, 60.7, x + 3, 0.12, 61.3, "#ffffff", { collide: false });
  add({ name: "Spawn", kind: "spawn", x: 0, y: 0.25, z: 44, sx: 8, sy: 0.3, sz: 6, color: "#d8d2c8", locked: true });
  for (const x of [-30, 30]) {
    box("Latarnia", x - 0.4, 0, 48.6, x + 0.4, 11, 49.4, "#3a3a40", { shape: "cylinder" });
    lamp("Lampa ulicy", x, 11.6, 49, "#ffe1b0", 30, 1.2, 1.4);
  }
  // ogródek: parasole i donice przed wejściem
  for (const x of [-24, 24]) {
    box("Parasol", x - 0.2, 0, 40.8, x + 0.2, 7, 41.2, "#ffffff", { shape: "cylinder" });
    box("Czasza parasola", x - 4, 7, 37, x + 4, 7.6, 45, x < 0 ? C.pink : C.mint, { shape: "cylinder", collide: false });
    model("table", "Stolik ogródka", x, 0.15, 41, 3.2, { collide: true });
  }

  // ---------- budynek ----------
  box("Podłoga", X0, 0, Z_BACK, X1, FY, Z_FRONT, C.floor, { texture: "checker" });
  // fasada z drzwiami i witrynami
  box("Fasada", X0 - 0.6, 0, Z_FRONT - 0.3, -6, H + 2, Z_FRONT + 0.6, C.wallOut, { texture: "brick" });
  box("Fasada", 6, 0, Z_FRONT - 0.3, X1 + 0.6, H + 2, Z_FRONT + 0.6, C.wallOut, { texture: "brick" });
  box("Fasada", -6, FY + 10, Z_FRONT - 0.3, 6, H + 2, Z_FRONT + 0.6, C.wallOut, { texture: "brick" });
  for (const s of [-1, 1]) {
    box("Witryna", s * 10, FY + 2.5, Z_FRONT - 0.35, s * 30, FY + 9, Z_FRONT + 0.65, "#bfe9ff", { material: "glass", transparency: 0.55 });
    box("Rama drzwi", s * 6 - 0.4, FY, Z_FRONT - 0.5, s * 6 + 0.4, FY + 10, Z_FRONT + 0.8, C.yellow);
  }
  box("Szyld", -16, FY + 11, Z_FRONT + 0.6, 16, FY + 15.5, Z_FRONT + 1.4, "#3a2433", {
    gui: { face: "front", text: "🍜 MUKBANG 🍔", textColor: "#ffd23f", textSize: 60, bg: "#3a2433" },
  });
  for (let i = 0; i <= 20; i++) add({ name: "Żarówka", shape: "sphere", x: -15.5 + i * 1.55, y: FY + 10.7, z: Z_FRONT + 1.5, sx: 0.5, sy: 0.5, sz: 0.5, color: i % 2 ? C.pink : C.yellow, material: "neon", collide: false, locked: true });
  box("Markiza", -8, FY + 10, Z_FRONT + 0.6, 8, FY + 10.5, Z_FRONT + 4, C.mint, { collide: false });
  lamp("Światło wejścia", 0, FY + 9.4, Z_FRONT + 3, "#ffe1b0", 24, 1.2, 0.6);
  // ściany boczne, tylna i dach
  box("Ściana", X0 - 0.6, 0, Z_BACK, X0, H + 2, Z_FRONT, C.wall);
  box("Ściana", X1, 0, Z_BACK, X1 + 0.6, H + 2, Z_FRONT, C.wall);
  box("Ściana", X0 - 0.6, 0, Z_BACK - 0.6, X1 + 0.6, H + 2, Z_BACK, C.wall);
  box("Dach", X0 - 0.6, H, Z_BACK - 0.6, X1 + 0.6, H + 1, Z_FRONT + 0.6, "#f3d9e6");
  // pas kafelków na dole ścian
  for (const [x0, x1, z0, z1] of [[X0, X0 + 0.15, Z_BACK, Z_FRONT - 0.3], [X1 - 0.15, X1, Z_BACK, Z_FRONT - 0.3], [X0, X1, Z_BACK, Z_BACK + 0.15]] as const)
    box("Lamperia", x0, FY, z0, x1, FY + 3, z1, "#ffb3c7", { texture: "tiles", collide: false });
  // lampy pod sufitem
  for (const x of [-28, -10, 10, 28]) for (const z of [24, 14, -2, -20, -36]) lamp("Lampa", x, H - 1.2, z, "#ffe6c2", 26, 0.9, 1.3);

  // ---------- sala: stoliki z krzesłami ----------
  const foods = ["pizza", "ramen", "burger", "sushi", undefined, "donut", undefined, "spaghetti"];
  let t = 0;
  for (const x of [-30, -20, 20, 30]) for (const z of [26, 16]) table(x, z, String(++t), foods[t - 1]);
  // donice z roślinami między strefami
  for (const [x, z] of [[-12, 30], [12, 30], [-38, 12], [38, 12], [-14, -12], [14, -12]]) {
    box("Donica", x - 0.9, FY, z - 0.9, x + 0.9, FY + 1.6, z + 0.9, C.wood, { shape: "cylinder" });
    add({ name: "Roślina", shape: "sphere", x, y: FY + 3, z, sx: 2.6, sy: 3, sz: 2.6, color: "#3fa34d", collide: false, locked: true });
  }

  // ---------- lada z tackami do odbioru i kasą ----------
  box("Lada", -16, FY, COUNTER_Z - 1.5, 16, COUNTER_TOP, COUNTER_Z + 1.5, C.pink);
  box("Blat lady", -16.3, COUNTER_TOP, COUNTER_Z - 1.8, 16.3, COUNTER_TOP + 0.2, COUNTER_Z + 1.8, "#fff7ec");
  for (let i = 0; i < 8; i++) box("Pasek lady", -15 + i * 4, FY + 0.5, COUNTER_Z + 1.5, -13 + i * 4, COUNTER_TOP - 0.5, COUNTER_Z + 1.6, i % 2 ? C.yellow : C.mint, { collide: false });
  const top = COUNTER_TOP + 0.2;
  for (let k = 1; k <= TRAYS; k++) {
    model("tray", "Tacka " + k, trayX(k), top, COUNTER_Z, 3.4);
    add({ name: "Numer tacki", x: trayX(k), y: top + 0.05, z: COUNTER_Z + 1.65, sx: 0.9, sy: 0.6, sz: 0.1, color: "#3a2433", locked: true, collide: false, gui: { face: "front", text: String(k), textColor: "#ffd23f", textSize: 70, bg: "#3a2433" } });
    // każde danie czeka ukryte na każdej tacce - skrypt pokazuje to zamówione
    for (const d of DISHES) {
      const big = d.id === "pizza" || d.id === "cake" || d.id === "spaghetti" || d.id === "sushi" || d.id === "ramen";
      model(d.id, `Danie${k}_${d.id}`, trayX(k), top + 0.25 - DISH_HIDDEN, COUNTER_Z, big ? 2.4 : 1.9, {
        transparency: 1, click: { text: "Weź " + d.emoji, distance: 14 },
      });
    }
  }
  box("Kasa", 12.5, top, COUNTER_Z + 0.4, 15.5, top + 1.6, COUNTER_Z + 1.6, "#3a2433", { click: { text: "Zamów jedzenie 🍽", distance: 14 } });
  box("Ekranik kasy", 12.7, top + 1.6, COUNTER_Z + 0.8, 15.3, top + 2.8, COUNTER_Z + 1.2, "#7fe0c0", { material: "neon", collide: false, click: { text: "Zamów jedzenie 🍽", distance: 14 } });
  box("Napis kasy", 12.3, top + 3, COUNTER_Z + 0.8, 15.7, top + 4.2, COUNTER_Z + 1.2, "#3a2433", { collide: false, gui: { face: "front", text: "🛎 ZAMÓW", textColor: "#ffffff", textSize: 50, bg: "#3a2433" } });
  // menu nad ladą (jak w prawdziwym barze)
  const cols = [DISHES.slice(0, 6), DISHES.slice(6, 11), DISHES.slice(11)];
  cols.forEach((list, i) => {
    const x = -11 + i * 11;
    box("Tablica menu", x - 5, FY + 9.5, 5.2, x + 5, FY + 14.5, 5.6, "#3a2433", {
      collide: false, gui: { face: "front", text: list.map((d) => `${d.emoji} ${d.name} ${d.price}🪙`).join("\n"), textColor: "#fff3d6", textSize: 13, bg: "#3a2433" },
    });
  });
  box("Napis menu", -16, FY + 14.6, 5.2, 16, FY + 15.6, 5.6, C.pink, { collide: false, gui: { face: "front", text: "MENU - kliknij kasę 🛎 albo przycisk 🍽 Menu", textColor: "#ffffff", textSize: 40, bg: C.pink } });

  // ---------- kuchnia za ladą ----------
  box("Ściana kuchni", -16.6, FY, -10.6, 16.6, H, -10, "#ffffff", { texture: "tiles" });
  for (const s of [-1, 1]) box("Ściana kuchni", s * 16 - 0.6, FY, -10.6, s * 16 + 0.6, H, COUNTER_Z - 1.5, "#ffffff", { texture: "tiles" });
  box("Posadzka kuchni", -16, FY, -10, 16, FY + 0.05, COUNTER_Z - 1.5, "#d9e6ea", { texture: "tiles", collide: false });
  for (let i = 0; i < 4; i++) {
    const x = -12 + i * 4.2;
    box("Kuchenka", x - 1.9, FY, -9.8, x + 1.9, FY + 3.2, -6.4, "#b0b4b8", { material: "metal" });
    add({ name: "Garnek", shape: "cylinder", x, y: FY + 4.1, z: -8.1, sx: 2.2, sy: 1.8, sz: 2.2, color: i % 2 ? "#ff7043" : "#c0c4c8", material: "metal", locked: true, emitter: "smoke", emitterCfg: { c0: "#ffffff", c1: "#e8e8e8", rate: 0.35, size: 0.8 } });
  }
  box("Okap", -14, FY + 9, -10, 4.5, FY + 10.2, -5.8, "#90979c", { material: "metal", collide: false });
  box("Lodówka", 9, FY, -9.8, 14, FY + 9, -6.6, "#e8f4fa", { material: "metal" });
  box("Uchwyt lodówki", 9.6, FY + 3, -6.6, 9.9, FY + 7, -6.4, "#90979c", { collide: false });
  box("Stół kucharza", -6, FY, -2.5, 6, FY + 3.2, 0.5, "#c0c4c8", { material: "metal" });
  model("pizza", "Pizza w kuchni", -3, FY + 3.2, -1, 2.2);
  model("burger", "Burger w kuchni", 1, FY + 3.2, -1, 1.5);
  model("fries", "Frytki w kuchni", 3.6, FY + 3.2, -1, 1.4);
  add({ name: "Kucharz", kind: "npc", x: -6, y: FY + 2.6, z: 3, sx: 2, sy: 5.2, sz: 2, ry: 180, color: "#ffffff", locked: true, label: "🍳 Szef Kuchni" });
  add({ name: "Kucharka", kind: "npc", x: 6, y: FY + 2.6, z: 3, sx: 2, sy: 5.2, sz: 2, ry: 180, color: "#ffffff", locked: true, label: "🍳 Kucharka Ola" });
  lamp("Lampa kuchni", 0, H - 1.5, -4, "#ffffff", 26, 1, 1.2);

  // ---------- studio LIVE (lewa tylna część) ----------
  const SX = -28;
  box("Scena LIVE", -39.4, FY, -45.4, -17, FY + 1, -31, "#3a2433");
  box("Listwa sceny", -39.4, FY + 0.8, -31, -17, FY + 1, -30.8, C.pink, { material: "neon", collide: false });
  const ST = FY + 1;
  model("table", "Stół LIVE", SX, ST, -38, TABLE, { collide: true });
  model("chair", "Krzesło dekor", SX, ST, -41.1, CHAIR, { ry: 180, collide: true });
  add({ name: "Krzesło LIVE", kind: "seat", x: SX, y: ST + 1.32, z: -41.05, sx: 1.3, sy: 0.3, sz: 1.3, ry: 180, color: "#e53935", locked: true, label: "🔴 Usiądź i jedz na żywo!" });
  model("microphone", "Mikrofon", SX + 1.2, ST + (tableTop - FY), -38.6, 1.3);
  for (const s of [-1, 1]) model("ring_light", "Lampa pierścieniowa", SX + s * 5, ST, -39, 5.5, { collide: true });
  for (const s of [-1, 1]) lamp("Światło LIVE", SX + s * 5, ST + 4.6, -38.8, "#fffbe6", 18, 1.1, 0.3);
  model("camera", "Kamera", SX, FY, -28, 4.2, { collide: true });
  add({ name: "Lampka REC", shape: "sphere", x: SX + 0.8, y: FY + 4.2, z: -29, sx: 0.4, sy: 0.4, sz: 0.4, color: "#ff1744", material: "neon", collide: false, locked: true });
  box("Ekran LIVE", SX - 8, FY + 7, Z_BACK + 0.1, SX + 6, FY + 14, Z_BACK + 0.5, "#14101c", {
    gui: { face: "front", text: "🔴 NA ŻYWO\nMUKBANG SHOW", textColor: "#ffffff", textSize: 18, bg: "#14101c" }, label: "🔴 NA ŻYWO · 👀 0 widzów",
  });
  for (let i = 1; i <= 3; i++)
    box("Czat" + i, -18.6, FY + 13 - i * 2, Z_BACK + 0.1, -17.2 + 0.01, FY + 13.4 - i * 2 + 1.2, Z_BACK + 0.5, "#2b2040", { collide: false });
  box("Napis studio", -39, FY + 14.6, -31.2, -17, FY + 15.6, -30.8, "#ff1744", { collide: false, gui: { face: "front", text: "📺 STUDIO MUKBANG LIVE", textColor: "#ffffff", textSize: 40, bg: "#ff1744" } });
  // widownia na ławkach (patrzą na scenę)
  for (const z of [-22, -16]) {
    add({ name: "Ławka widowni", kind: "seat", x: SX, y: FY + 0.7, z, sx: 14, sy: 1.2, sz: 2.4, color: "#7c4dff", locked: true });
    box("Oparcie ławki", SX - 7, FY, z + 1.2, SX + 7, FY + 3, z + 1.8, "#5e35b1");
  }

  // ---------- strefa klientów (prawa tylna część): klienci czekają na zamówienia ----------
  box("Napis klienci", 18, FY + 12, Z_BACK + 0.1, 39, FY + 14, Z_BACK + 0.5, C.mint, { collide: false, gui: { face: "front", text: "🛎 KLIENCI CZEKAJĄ - przynieś im danie!", textColor: "#3a2433", textSize: 34, bg: C.mint } });
  for (let i = 1; i <= CUSTOMERS; i++) {
    const z = -40 + (i - 1) * 9;
    model("table", "Stolik klienta " + i, 28, FY, z + 2.6, 3.2, { collide: true, click: { text: "Podaj danie 🛎", distance: 14 } });
    add({ name: "Klient " + i, kind: "npc", x: 28, y: FY + 2.6, z: z - 0.6, sx: 2, sy: 5.2, sz: 2, ry: 180, color: "#ffffff", locked: true, label: "🙋 Klient" });
    model("plate", "Pusty talerz", 28, FY + 2.75, z + 2.6, 1.3);
  }

  // ---------- kącik quizu i tablica wyzwań (lewa przednia część) ----------
  box("Tablica wyzwań", X0 + 0.05, FY + 3, -6, X0 + 0.5, FY + 11, 6, "#3a2433", {
    click: { text: "Weź wyzwanie 🎯", distance: 14 },
    gui: { face: "right", text: "🎯 WYZWANIA MUKBANGU\n\nZjedz dania na czas\ni zgarnij monety!\n\nkliknij tutaj", textColor: "#ffd23f", textSize: 16, bg: "#3a2433" },
  });
  add({ name: "Szef Quizu", kind: "npc", x: -30, y: FY + 2.6, z: -8, sx: 2, sy: 5.2, sz: 2, ry: 0, color: "#ffffff", locked: true, label: "❓ Quiz Szefa" });
  box("Pulpit quizu", -32, FY, -5.6, -28, FY + 3, -4, "#ffd23f", { click: { text: "Zagraj w quiz ❓", distance: 14 }, gui: { face: "front", text: "❓ QUIZ", textColor: "#3a2433", textSize: 60, bg: "#ffd23f" } });

  // ---------- tablica rekordów i kącik zdjęć (prawa przednia część) ----------
  box("Tablica rekordów", X1 - 0.5, FY + 3, -6, X1 - 0.05, FY + 11, 6, "#3a2433", {
    gui: { face: "left", text: "🏆 NAJWIĘCEJ ZJEDZONE\n\n(dzisiaj na serwerze)", textColor: "#ffd23f", textSize: 16, bg: "#3a2433" }, label: "🏆 Jeszcze nikt - bądź pierwszy!",
  });
  box("Rekord", X1 - 0.5, FY + 11.4, -6, X1 - 0.05, FY + 13, 6, C.pink, { collide: false, label: "👑 Rekord: -" });
  box("Ścianka zdjęć", 24, FY, -9, 36, FY + 9, -8.4, C.yellow, { gui: { face: "front", text: "📸 MNIAM!\n😋", textColor: "#3a2433", textSize: 50, bg: C.yellow } });
  for (const x of [26, 34]) model(x < 30 ? "donut" : "icecream", "Wielka rzeźba", x, FY, -6.5, 4, { collide: true, ry: 20 });

  // ---------- modele (siatki z Blendera) ----------
  const meshes: Record<string, PartMesh> = {};
  for (const [id, m] of Object.entries(MUKBANG_MODELS)) meshes[meshOf(id)] = m.mesh;

  const badges: BadgeDef[] = [
    { id: newId(), name: "Pierwszy kęs", icon: "😋", description: "Zjedz pierwsze danie w restauracji Mukbang", trigger: "script", reward: 5 },
    { id: newId(), name: "Smakosz", icon: "🍽", description: "Spróbuj 8 różnych dań z menu", trigger: "script", reward: 15 },
    { id: newId(), name: "Słodki ząb", icon: "🍩", description: "Zjedz tort, donuta i lody", trigger: "script", reward: 10 },
    { id: newId(), name: "Mistrz wyzwania", icon: "⏱", description: "Ukończ wyzwanie mukbangu na czas", trigger: "script", reward: 15 },
    { id: newId(), name: "Gwiazda transmisji", icon: "📺", description: "Zbierz 500 widzów w studiu LIVE", trigger: "script", reward: 15 },
    { id: newId(), name: "Pomocny kelner", icon: "🛎", description: "Podaj 3 dania klientom", trigger: "script", reward: 10 },
    { id: newId(), name: "Kulinarny mózg", icon: "🧠", description: "Odpowiedz dobrze na 5 pytań w quizie szefa", trigger: "script", reward: 10 },
  ];
  const sounds: WorldSound[] = [
    { id: "mb-muzyka", name: "Wesoły sklep", url: "/music/wesoly-sklep.mp3", volume: 0.3 },
    { id: "mb-kasa", name: "kasa", volume: 0.5, url: synth([[1320, 0.07, 0.6], [1760, 0.09, 0.6], [2640, 0.18, 0.5]]) },
    { id: "mb-dzwonek", name: "dzwonek", volume: 0.6, url: synth([[1568, 0.12, 0.6], [1319, 0.28, 0.5]]) },
    { id: "mb-gryz", name: "gryz", volume: 0.5, url: synth([[0, 0.02, 0, "noise"], [200, 0.05, 0.5, "noise"], [0, 0.03, 0], [160, 0.05, 0.4, "noise"]]) },
    { id: "mb-lyk", name: "lyk", volume: 0.5, url: synth([[330, 0.06, 0.5], [262, 0.1, 0.4]]) },
    { id: "mb-brawo", name: "brawo", volume: 0.6, url: synth([[523, 0.1, 0.6], [659, 0.1, 0.6], [784, 0.1, 0.6], [1047, 0.3, 0.6]]) },
    { id: "mb-zle", name: "zle", volume: 0.5, url: synth([[330, 0.12, 0.5, "square"], [247, 0.2, 0.5, "square"]]) },
  ];
  return {
    parts,
    meshes,
    scripts: [{ id: newId(), name: "Mukbang", type: "lua", enabled: true, source: MUKBANG_SCRIPT }] as WorldScript[],
    guis: mukbangGuis(),
    tools: DISHES.map(dishTool),
    badges,
    sounds,
    music: "Wesoły sklep",
    skyColor: "#ffc9a8",
    skybox: "sunset",
    atmosphere: { hour: 18.5, cycle: 0, weather: "clear", wind: 0.15 },
    light: { brightness: 1.05, fog: 0, flashlight: false },
    gravity: 196.2,
    pvp: false,
    characters: [],
    animations: [],
    genre: "hangout",
  };
}

/** jak się je dane danie: ruch postaci (shared/toolAnim.ts) - sushi pałeczkami, burger oburącz, ramen z siorbaniem... */
export const DISH_ANIM: Record<string, ActionAnim> = {
  burger: "burger", pizza: "pizza", pizza_slice: "slice", fries: "fries", hotdog: "wrap", ramen: "noodles", sushi: "sushi",
  spaghetti: "twirl", kebab: "wrap", chicken: "drumstick", tacos: "burger", cake: "fork", icecream: "lick", donut: "bite",
  cola: "straw", popcorn: "popcorn",
};

const r3 = (v: number) => Math.round(v * 1000) / 1000;
type P = Partial<ToolPart>;
/** część z modelem z Blendera, największy wymiar = size, środek w (x, y, z) */
const meshPart = (name: string, id: string, size: number, x: number, y: number, z: number, o: P = {}): ToolPart => {
  const m = MUKBANG_MODELS[id];
  const k = size / Math.max(...m.span);
  const [sx, sy, sz] = m.span.map((v) => Math.max(0.03, r3(v * k)));
  return { name, shape: "box", mesh: meshOf(id), x, y, z, sx, sy, sz, color: "#ffffff", ...o };
};
const prim = (name: string, shape: ToolPart["shape"], x: number, y: number, z: number, sx: number, sy: number, sz: number, color: string, o: P = {}): ToolPart =>
  ({ name, shape, x, y, z, sx, sy, sz, color, ...o });
const L = { hand: "left" as const };
/** pałeczki w prawej dłoni (końce przed dłonią, -z) */
const chopsticks = (): ToolPart[] => [-1, 1].map((s) => prim("Pałeczka", "cylinder", s * 0.035, 0.06, -0.42, 0.05, 0.92, 0.05, "#e0b47a", { rx: 90, ry: s * 1.5 }));
/** widelec w prawej dłoni (zęby przed dłonią) */
const fork = (len = 0.72): ToolPart[] => [
  prim("Trzonek widelca", "box", 0, 0.04, -len / 2 - 0.02, 0.05, 0.03, len, "#d5dbe0", { material: "metal" }),
  prim("Widelec", "box", 0, 0.04, -len - 0.08, 0.14, 0.025, 0.2, "#d5dbe0", { material: "metal" }),
];
/** wyciągnięty kawałek pizzy (czubek do góry, ser do siebie) i ciągnący się ser po gryzie */
const slice = (size: number, during?: [number, number], cheese: [number, number] = [0.47, 0.66]): ToolPart[] => {
  const s = meshPart("Kawałek pizzy", "pizza_slice", size, 0, size * 0.55, -0.05, { rx: 90, shrink: true, ...(during ? { during } : {}) });
  return [s, prim("Ciągnący się ser", "cylinder", 0, size * 0.98, 0.18, 0.035, 0.36, 0.035, "#f6c945", { rx: 90, during: cheese })];
};

/** jak trzymać i jeść każde danie: części (prawa dłoń, lewa dłoń, kęsy) i punkt gryzienia */
function dishLook(id: string): { parts: ToolPart[]; tip: [number, number, number] } {
  switch (id) {
    case "sushi": {
      // deska z pięcioma kawałkami nigiri i miseczka sosu sojowego w lewej dłoni, pałeczki w prawej
      const fish = ["#ff8a5c", "#e8434f", "#ffd54f", "#ff8a5c", "#e8434f"];
      return {
        parts: [
          ...chopsticks(),
          prim("Ryż na pałeczkach", "box", 0, 0.02, -0.84, 0.12, 0.08, 0.2, "#f7f3e8", { during: [0.3, 0.71] }),
          prim("Ryba na pałeczkach", "box", 0, 0.08, -0.84, 0.13, 0.04, 0.21, "#ff8a5c", { during: [0.3, 0.71] }),
          prim("Deska", "box", -0.15, 0.04, -0.25, 1.15, 0.08, 0.46, "#c98e56", L),
          ...fish.flatMap((c, i) => [
            prim("Ryż", "box", 0.29 - i * 0.22, 0.13, -0.25, 0.16, 0.1, 0.26, "#f7f3e8", { ...L, bite: i + 1 }),
            prim("Ryba", "box", 0.29 - i * 0.22, 0.205, -0.25, 0.18, 0.05, 0.28, c, { ...L, bite: i + 1 }),
          ]),
          prim("Miseczka sosu", "cylinder", -0.92, 0.03, -0.25, 0.3, 0.06, 0.3, "#f5f5f5", L),
          prim("Sos sojowy", "cylinder", -0.92, 0.065, -0.25, 0.24, 0.02, 0.24, "#3b1d0e", L),
        ],
        tip: [0, 0.06, -0.86],
      };
    }
    case "ramen":
      // miska w lewej dłoni (dodatki znikają gryz po gryzie), pałeczki z makaronem w prawej
      return {
        parts: [
          ...chopsticks(),
          ...[-0.03, 0, 0.03].map((x, i) => prim("Makaron", "cylinder", x, -0.16 + i * 0.03, -0.86, 0.03, 0.42, 0.03, "#f3d27a", { during: [0.28, 0.73] })),
          meshPart("Miska ramen", "ramen", 1, -0.15, 0.245, -0.25, L),
          prim("Jajko", "sphere", 0.05, 0.5, -0.2, 0.22, 0.14, 0.18, "#fff3d6", { ...L, bite: 1 }),
          prim("Żółtko", "sphere", 0.05, 0.55, -0.2, 0.11, 0.08, 0.1, "#ffb300", { ...L, bite: 1 }),
          prim("Naruto", "cylinder", -0.32, 0.5, -0.08, 0.2, 0.05, 0.2, "#ffffff", { ...L, bite: 2 }),
          prim("Naruto środek", "cylinder", -0.32, 0.505, -0.08, 0.1, 0.055, 0.1, "#ff7fae", { ...L, bite: 2 }),
          prim("Chashu", "cylinder", -0.1, 0.49, -0.42, 0.26, 0.05, 0.26, "#a0522d", { ...L, bite: 3 }),
          prim("Nori", "box", -0.34, 0.52, -0.5, 0.28, 0.18, 0.03, "#1f3d2b", { ...L, bite: 4 }),
        ],
        tip: [0, 0.06, -0.86],
      };
    case "spaghetti":
      return {
        parts: [
          ...fork(),
          prim("Makaron na widelcu", "sphere", 0, 0.07, -0.84, 0.22, 0.16, 0.22, "#f3c766", { during: [0.2, 0.71] }),
          prim("Sos", "sphere", 0, 0.15, -0.84, 0.12, 0.07, 0.12, "#c0392b", { during: [0.2, 0.71] }),
          meshPart("Talerz spaghetti", "spaghetti", 1, -0.15, 0.12, -0.25, { ...L, shrink: true }),
        ],
        tip: [0, 0.07, -0.86],
      };
    case "cake":
      return {
        parts: [
          ...fork(0.6),
          prim("Kawałek tortu", "box", 0, 0.1, -0.7, 0.14, 0.12, 0.14, "#f8a5c2", { during: [0.3, 0.67] }),
          prim("Krem", "box", 0, 0.18, -0.7, 0.15, 0.04, 0.15, "#fff5f8", { during: [0.3, 0.67] }),
          meshPart("Tort", "cake", 0.95, -0.15, 0.26, -0.25, { ...L, shrink: true }),
        ],
        tip: [0, 0.1, -0.72],
      };
    case "burger":
      return { parts: [meshPart("Burger", "burger", 0.85, 0, 0.32, -0.05, { shrink: true })], tip: [0, 0.5, 0.33] };
    case "tacos":
      return { parts: [meshPart("Tacos", "tacos", 0.85, 0, 0.2, -0.05, { shrink: true })], tip: [0, 0.32, 0.25] };
    case "pizza_slice":
      return { parts: slice(0.9), tip: [0, 0.9 * 0.98, -0.05] };
    case "pizza":
      return {
        parts: [...slice(0.75, [0.26, 0.96], [0.57, 0.76]), meshPart("Pizza", "pizza", 1, -0.15, 0.05, -0.25, { ...L, shrink: true })],
        tip: [0, 0.75 * 0.98, -0.05],
      };
    case "fries":
      return {
        parts: [
          prim("Frytka", "box", 0, 0.28, -0.05, 0.06, 0.5, 0.06, "#f6c143", { during: [0.26, 0.57] }),
          meshPart("Frytki", "fries", 0.75, -0.1, 0.375, -0.2, { ...L, shrink: true }),
        ],
        tip: [0, 0.52, -0.05],
      };
    case "popcorn":
      return {
        parts: [
          ...([[0, 0.3, -0.1], [0.07, 0.36, -0.05], [-0.06, 0.34, -0.15], [0.02, 0.4, -0.12]] as const).map(([x, y, z]) => prim("Popcorn", "sphere", x, y, z, 0.13, 0.12, 0.13, "#fff4d6", { during: [0.26, 0.53] })),
          meshPart("Kubełek popcornu", "popcorn", 0.75, -0.1, 0.36, -0.2, { ...L, shrink: true }),
        ],
        tip: [0, 0.36, -0.12],
      };
    case "hotdog":
      return { parts: [meshPart("Hot-dog", "hotdog", 0.85, 0, 0.47, -0.05, { rz: 90, shrink: true })], tip: [0, 0.88, -0.05] };
    case "kebab":
      return { parts: [meshPart("Kebab", "kebab", 0.85, 0, 0.45, -0.05, { shrink: true })], tip: [0, 0.86, -0.05] };
    case "chicken":
      // udko w prawej dłoni (mięso maleje), kubełek z kurczakiem w lewej
      return {
        parts: [
          prim("Kość", "cylinder", 0, 0.12, -0.05, 0.08, 0.32, 0.08, "#fafafa"),
          prim("Końcówka kości", "sphere", 0, -0.03, -0.05, 0.13, 0.13, 0.13, "#fafafa"),
          prim("Udko", "sphere", 0, 0.5, -0.05, 0.32, 0.5, 0.32, "#c8772e", { shrink: true }),
          meshPart("Kubełek kurczaka", "chicken", 0.8, -0.1, 0.4, -0.2, L),
        ],
        tip: [0, 0.72, -0.05],
      };
    case "icecream":
      return { parts: [meshPart("Lody", "icecream", 1, 0, 0.45, -0.05, { shrink: true })], tip: [0, 0.9, -0.05] };
    case "donut":
      return { parts: [meshPart("Donut", "donut", 0.8, 0, 0.42, -0.05, { rx: 90, shrink: true })], tip: [0, 0.8, -0.05] };
    case "cola":
      // kubek ze słomką (słomka jest w modelu z Blendera) - pije się przez słomkę, bez przechylania
      return { parts: [meshPart("Cola", "cola", 1, 0, 0.45, -0.05)], tip: [0.1, 0.94, -0.05] };
    default: {
      const m = MUKBANG_MODELS[id];
      const tall = m.span[1] > Math.max(m.span[0], m.span[2]);
      const part = meshPart(id, id, tall ? 1 : 0.85, 0, 0, -0.35);
      part.y = r3(part.sy / 2 - 0.05);
      return { parts: [part], tip: [0, r3(part.sy - 0.05), -0.35] };
    }
  }
}

/** jedzenie w ręce: model z Blendera (ToolPart.mesh) i części z klocków, ruch jedzenia po swojemu, jedzenie porcjami */
export function dishTool(d: Dish): ToolDef {
  const look = dishLook(d.id);
  const anim = DISH_ANIM[d.id] ?? (d.drink ? "drink" : "eat");
  return {
    id: "mb-" + d.id,
    name: d.name,
    type: "custom",
    model: "coffee",
    color: "#ffffff",
    damage: 0,
    range: 0,
    // następny gryz dopiero po skończonym ruchu
    cooldown: Math.max(1.6, Math.ceil((ACTION_TIME[anim] + 0.1) * 10) / 10),
    heal: 0,
    boost: 0,
    starter: false,
    icon: d.emoji,
    anim,
    uses: d.bites,
    tip: look.tip,
    parts: look.parts.map((p) => ({ ...p, name: p.name?.slice(0, 30) })),
  };
}

const PINK = { bg: "#ffd6ec", bg2: "#ff9ecf", border: "#ffffff", button: "#ff5aa5", text: "#6a1b4d" };

/** okno trochę nad środkiem - na telefonie w poziomie nie wchodzi pod pasek przedmiotów i życia */
function gameWindow(t: Tree, w: number, h: number, ratio: number, bg: string) {
  const id = t.add("Frame", "Okno", null, { AnchorPoint: v2(0.5, 0.5), Position: ud(0.5, 0.47), Size: ud(w, h), BackgroundColor3: bg, BorderSizePixel: 0 });
  t.aspect(id, ratio);
  return id;
}

/** okno menu: siatka 4 x 4 kart z daniami (wszystko w skali ekranu - telefon i komputer) */
function menuGui(): GuiDef {
  const t = new Tree("mm");
  const win = gameWindow(t, 0.7, 0.66, 1.4, PINK.bg);
  t.corner(win, 0.06);
  t.stroke(win, PINK.border, 4);
  t.gradient(win, [[0, PINK.bg], [1, PINK.bg2]], 90);
  t.label("Tytul", win, 0.11, 0.02, 0.78, 0.09, "🍽 Menu restauracji Mukbang", PINK.text, {}, 40);
  t.label("Info", win, 0.04, 0.105, 0.92, 0.055, "Kliknij danie - kucharz je przygotuje, a odbierzesz je na tacce przy ladzie", PINK.text, { Font: "SourceSans" }, 22);
  DISHES.forEach((d, i) => {
    const col = i % 4, row = Math.floor(i / 4);
    const b = t.button("D_" + d.id, win, 0.04 + col * 0.235, 0.175 + row * 0.2, 0.215, 0.18, "", "#ffffff", PINK.text);
    t.corner(b, 0.18);
    t.stroke(b, PINK.button, 3);
    t.label("Nazwa", b, 0.04, 0.08, 0.92, 0.5, `${d.emoji} ${d.name}`, PINK.text, {}, 24);
    t.label("Cena", b, 0.04, 0.6, 0.92, 0.32, `${d.price} 🪙 · ${d.bites} ${d.drink ? "łyki" : d.bites < 5 ? "gryzy" : "gryzów"}`, PINK.button, { Font: "SourceSans" }, 18);
  });
  const close = t.button("Zamknij", win, 0.895, 0.02, 0.085, 0.085, "✖", PINK.button, "#ffffff", { Action: { type: "close" } }, 28);
  t.corner(close, 0.3);
  return t.gui("Menu", false, { modal: true });
}

/** quiz szefa kuchni: pytanie i trzy odpowiedzi (tekst ustawia skrypt) */
function quizGui(): GuiDef {
  const t = new Tree("mq");
  const win = gameWindow(t, 0.6, 0.66, 1.35, "#fff8d6");
  t.corner(win, 0.06);
  t.stroke(win, "#ffb300", 4);
  t.label("Tytul", win, 0.13, 0.03, 0.73, 0.1, "❓ Quiz Szefa Kuchni", "#5d3a00", {}, 40);
  t.label("Pytanie", win, 0.06, 0.15, 0.88, 0.2, "...", "#3a2433", {}, 34);
  for (let i = 1; i <= 3; i++) {
    const b = t.button("A" + i, win, 0.1, 0.37 + (i - 1) * 0.15, 0.8, 0.12, "...", "#ffd23f", "#3a2433", {}, 30);
    t.corner(b, 0.3);
  }
  t.label("Wynik", win, 0.06, 0.84, 0.88, 0.08, "", "#5d3a00", { Font: "SourceSans" }, 24);
  const close = t.button("Zamknij", win, 0.87, 0.03, 0.1, 0.1, "✖", "#ff7043", "#ffffff", { Action: { type: "close" } }, 26);
  t.corner(close, 0.3);
  return t.gui("Quiz", false, { modal: true });
}

function mukbangGuis(): GuiDef[] {
  let id = 0;
  const el = (type: GuiEl["type"], name: string, x: number, y: number, w: number, h: number, o: Partial<GuiEl> = {}): GuiEl => ({ id: `mh${++id}`, type, name, x, y, w, h, ...o });
  const button = (name: string, x: number, y: number, w: number, h: number, text: string, bg: string, size = 16) =>
    el("button", name, x, y, w, h, { text, fontSize: size, bold: true, color: "#ffffff", bg, bg2: "#c2185b", radius: 12, border: "#ffffff", borderWidth: 2, align: "center" });
  const line = (name: string, y: number, text: string, size = 15) => el("text", name, 80, y, 18, 3.6, { text, fontSize: size, bold: true, color: PINK.text, align: "center" });
  return [
    {
      id: "mhHud", name: "HUD", open: true,
      elements: [
        el("frame", "Tlo", 79, 33, 20, 33, { bg: PINK.bg, bg2: PINK.bg2, bgOpacity: 0.92, radius: 14, border: "#ffffff", borderWidth: 3 }),
        line("Naglowek", 33.6, "🍜 MUKBANG", 17),
        line("Monety", 37.2, `🪙 ${START_COINS} monet`),
        line("Brzuch", 40.6, "😋 ▱▱▱▱▱"),
        line("Zjedzone", 44, "🍽 Zjedzone: 0"),
        el("text", "Wyzwanie", 80, 47.4, 18, 3.4, { text: "🎯 Weź wyzwanie!", fontSize: 13, color: PINK.text, align: "center" }),
        button("Menu", 80, 51.2, 18, 4.4, "🍽 Menu", "#ff5aa5", 17),
        button("WyzBtn", 80, 56, 18, 4.4, "🎯 Wyzwanie", "#7c4dff", 14),
        button("QuizBtn", 80, 60.8, 18, 4.4, "❓ Quiz", "#00a884", 14),
      ],
    },
    menuGui(),
    quizGui(),
  ];
}

/** pytania quizu: [pytanie, odpowiedzi, numer dobrej] */
export const QUIZ: [string, string[], number][] = [
  ["Z jakiego kraju pochodzi sushi?", ["Japonia", "Włochy", "Meksyk"], 1],
  ["Z jakiego kraju pochodzi pizza?", ["Francja", "Włochy", "Polska"], 2],
  ["Tacos to danie z…", ["Meksyku", "Chin", "Norwegii"], 1],
  ["Z czego robi się frytki?", ["Z marchewki", "Z jabłek", "Z ziemniaków"], 3],
  ["Ramen to zupa z…", ["Makaronem", "Ryżem na patyku", "Czekoladą"], 1],
  ["Co jest w środku donuta?", ["Dziura!", "Kamień", "Ser żółty"], 1],
  ["Jakiego koloru jest dojrzały pomidor?", ["Niebieski", "Czerwony", "Fioletowy"], 2],
  ["Z czego robi się popcorn?", ["Z ryżu", "Z kukurydzy", "Z grochu"], 2],
  ["Ile nóżek ma typowy stół w restauracji?", ["4", "7", "12"], 1],
  ["Co pije się przez słomkę?", ["Zupę w misce", "Napój", "Kanapkę"], 2],
  ["Spaghetti to rodzaj…", ["Makaronu", "Ciasta", "Owocu"], 1],
  ["Czym je się ramen w Japonii?", ["Pałeczkami", "Grabiami", "Rękawicą"], 1],
];

export const CHALLENGES: { text: string; count: number; secs: number; only?: string[] }[] = [
  { text: "Zjedz 2 dowolne dania w 3 minuty", count: 2, secs: 180 },
  { text: "Zjedz coś słodkiego (tort, donut, lody) w 2 minuty", count: 1, secs: 120, only: ["cake", "donut", "icecream"] },
  { text: "Zjedz danie z Azji (ramen albo sushi) w 3 minuty", count: 1, secs: 180, only: ["ramen", "sushi"] },
  { text: "Zjedz 2 przekąski (frytki, popcorn, hot-dog, kawałek pizzy) w 3 minuty", count: 2, secs: 180, only: ["fries", "popcorn", "hotdog", "pizza_slice"] },
  { text: "Wypij colę i zjedz burgera w 3 minuty", count: 2, secs: 180, only: ["cola", "burger"] },
];

const luaStr = (s: string) => JSON.stringify(s);
const luaDishes = DISHES.map(
  (d) => `  { id = ${luaStr(d.id)}, nazwa = ${luaStr(d.name)}, emoji = ${luaStr(d.emoji)}, cena = ${d.price}, gryzy = ${d.bites}, czas = ${d.prep}, syci = ${d.fill}, picie = ${!!d.drink}, slodkie = ${!!d.sweet} },`,
).join("\n");
const luaQuiz = QUIZ.map(([q, a, ok]) => `  { ${luaStr(q)}, { ${a.map(luaStr).join(", ")} }, ${ok} },`).join("\n");
const luaChallenges = CHALLENGES.map((c) => `  { opis = ${luaStr(c.text)}, ile = ${c.count}, czas = ${c.secs}${c.only ? `, tylko = { ${c.only.map(luaStr).join(", ")} }` : ""} },`).join("\n");

/** skrypt serwera (Lua): zamówienia, kuchnia, tacki, jedzenie, brzuszek, wyzwania, LIVE, quiz, klienci, rekordy */
export const MUKBANG_SCRIPT = `-- Restauracja Mukbang: zamów jedzenie, odbierz je z tacki i jedz gryz po gryzie!
-- Serwer pilnuje wszystkiego: monet, kolejki, tacek, limitu dań w ręce i "pełnego brzuszka" (przerwa po najedzeniu).
local DANIA = {
${luaDishes}
}
local PYTANIA = {
${luaQuiz}
}
local WYZWANIA = {
${luaChallenges}
}
local TACKI = ${TRAYS}
local KLIENCI = ${CUSTOMERS}
local START_MONETY = ${START_COINS}
local MAX_W_RECE = 2        -- ile dań naraz można mieć w ręce / na tacce
local PELNY = 100           -- brzuszek pełny = przerwa od zamawiania
local GLODNY_ZNOWU = 50     -- od tylu można znów zamawiać
local TRAWIENIE = 1         -- tyle brzuszka ubywa co 3 sekundy
local TRAWIENIE_PELNY = 4   -- a tyle w czasie przerwy z pełnym brzuszkiem (przerwa trwa ok. pół minuty)
local KOMENTARZE = { "Mniam! 😋", "Wygląda pysznie!", "Spróbuj ramen! 🍜", "Ale fajny burger 🍔", "Pozdrawiam! 👋", "Smacznego! 🍽", "Wow, ale kolory 🌈", "Ja też chcę! 🍕", "Najlepsze studio 📺", "Brawo! 👏" }

local PO_ID, PO_NAZWIE = {}, {}
for _, d in ipairs(DANIA) do
  PO_ID[d.id] = d
  PO_NAZWIE[d.nazwa] = d
end

local gracze = {}   -- nick -> stan gracza
local tacki = {}    -- numer tacki -> { nick, p, danie, gotowe }
local zyczenia = {} -- klient -> id dania
local widzowie = 0
local rekord = loadGlobal("rekordDan", 0)
local rekordNick = loadGlobal("rekordNick", "")

local function stan(p) return gracze[playerName(p)] end

local function pasek(v)
  local n = math.floor(clamp(v, 0, 100) / 20 + 0.5)
  return string.rep("▰", n) .. string.rep("▱", 5 - n)
end

local function hud(p)
  local s = stan(p)
  if not s then return end
  setGuiText(p, "HUD", "Monety", "🪙 " .. s.monety .. " monet")
  setGuiText(p, "HUD", "Brzuch", (s.pelny and "😴 Pełny! " or "😋 ") .. pasek(s.brzuch))
  setGuiText(p, "HUD", "Zjedzone", "🍽 Zjedzone: " .. s.zjedzone)
  local w = s.wyzwanie
  if w then
    setGuiText(p, "HUD", "Wyzwanie", "🎯 " .. w.zrobione .. "/" .. w.def.ile .. " · ⏱ " .. formatTime(math.max(0, math.floor(w.koniec - time()))))
  else
    setGuiText(p, "HUD", "Wyzwanie", "🎯 Weź wyzwanie!")
  end
end

local function dodajMonety(p, ile)
  local s = stan(p)
  s.monety = math.max(0, s.monety + ile)
  saveData(p, "monety", s.monety)
  hud(p)
end

-- ile dań gracz ma w ręce, na tacce i w kuchni
local function ileDan(p)
  local n = 0
  for _, d in ipairs(DANIA) do
    if hasTool(p, d.nazwa) then n = n + 1 end
  end
  for _, t in pairs(tacki) do
    if t.nick == playerName(p) then n = n + 1 end
  end
  return n
end

local function wolnaTacka()
  for k = 1, TACKI do
    if not tacki[k] then return k end
  end
  return nil
end

-- ---------- zamawianie ----------
local function zamow(p, id)
  local s, d = stan(p), PO_ID[id]
  if not s or not d then return end
  if not cooldown("zamow:" .. playerName(p), 1.5) then
    tell(p, "⏳ Chwilka, kucharz zapisuje poprzednie zamówienie")
    return
  end
  if s.pelny then
    tell(p, "😴 Pełny brzuszek! Odpocznij chwilę - zagraj w quiz albo pomóż klientom. Brzuszek sam zrobi miejsce.")
    return
  end
  if ileDan(p) >= MAX_W_RECE then
    tell(p, "🍽 Masz już " .. MAX_W_RECE .. " dania - najpierw je zjedz albo podaj klientowi!")
    return
  end
  if s.monety < d.cena then
    if s.monety < 5 and cooldown("kieszonkowe:" .. playerName(p), 120) then
      dodajMonety(p, 10)
      tell(p, "🍳 Szef kuchni częstuje: +10 monet na dobry początek!")
    end
    if s.monety < d.cena then
      tell(p, "🪙 Brakuje monet na " .. d.nazwa .. " (" .. d.cena .. "). Zarób je w quizie ❓, wyzwaniach 🎯 albo jako kelner 🛎")
      return
    end
  end
  local k = wolnaTacka()
  if not k then
    tell(p, "⏳ Wszystkie tacki zajęte - za chwilkę coś się zwolni!")
    return
  end
  dodajMonety(p, -d.cena)
  tacki[k] = { nick = playerName(p), p = p, danie = d.id, gotowe = false }
  playSound(p, "kasa")
  setLabel("Tacka " .. k, "🔥 " .. d.emoji .. " dla " .. playerName(p))
  setLabel("Kucharz", "🔥 Robię: " .. d.nazwa .. "!")
  effect("smoke", -6, 5, -7, 10)
  tell(p, "🍳 Zamówione: " .. d.emoji .. " " .. d.nazwa .. "! Będzie gotowe za " .. d.czas .. " s na tacce nr " .. k .. ".")
  after(d.czas, function()
    local t = tacki[k]
    if not t or t.danie ~= d.id or t.nick ~= playerName(p) then return end
    t.gotowe = true
    local nazwa = "Danie" .. k .. "_" .. d.id
    move(nazwa, 0, ${DISH_HIDDEN}, 0)
    setVisible(nazwa, true)
    setCollide(nazwa, false)
    setLabel("Tacka " .. k, "🛎 " .. d.emoji .. " " .. t.nick)
    setLabel("Kucharz", "🍳 Szef Kuchni")
    effect("sparks", ${trayX(1)} + (k - 1) * 5, ${COUNTER_TOP + 2}, ${COUNTER_Z}, 8)
    playSound(t.p, "dzwonek")
    tell(t.p, "🛎 Gotowe! " .. d.emoji .. " " .. d.nazwa .. " czeka na tacce nr " .. k .. " - kliknij je, żeby wziąć.")
  end)
end

local function zwolnijTacke(k)
  local t = tacki[k]
  if not t then return end
  local nazwa = "Danie" .. k .. "_" .. t.danie
  if t.gotowe then move(nazwa, 0, -${DISH_HIDDEN}, 0) end
  setVisible(nazwa, false)
  setCollide(nazwa, false)
  setLabel("Tacka " .. k, "")
  tacki[k] = nil
end

local function odbierz(p, k, id)
  local t = tacki[k]
  if not t or t.danie ~= id or not t.gotowe then return end
  if t.nick ~= playerName(p) then
    tell(p, "🙂 To danie czeka na " .. t.nick .. ". Zamów swoje przy kasie 🛎")
    return
  end
  local d = PO_ID[id]
  if hasTool(p, d.nazwa) then giveTool(p, d.nazwa, d.gryzy) else giveTool(p, d.nazwa) end
  zwolnijTacke(k)
  tell(p, d.emoji .. " Smacznego! Weź " .. d.nazwa .. " do ręki i klikaj, żeby " .. (d.picie and "pić" or "jeść") .. " - " .. d.gryzy .. (d.picie and " łyki." or (d.gryzy < 5 and " gryzy." or " gryzów.")))
end

-- ---------- wyzwania ----------
local function wezWyzwanie(p)
  local s = stan(p)
  if s.wyzwanie then
    tell(p, "🎯 Trwa wyzwanie: " .. s.wyzwanie.def.opis)
    return
  end
  if not cooldown("wyzwanie:" .. playerName(p), 20) then
    tell(p, "⏳ Odpocznij chwilkę przed kolejnym wyzwaniem")
    return
  end
  local w = choice(WYZWANIA)
  s.wyzwanie = { def = w, zrobione = 0, koniec = time() + w.czas }
  tell(p, "🎯 Wyzwanie: " .. w.opis .. "! Zamawiaj przy kasie 🛎 - powodzenia!")
  hud(p)
end

local function postepWyzwania(p, d)
  local s = stan(p)
  local w = s.wyzwanie
  if not w then return end
  if w.def.tylko and not contains(w.def.tylko, d.id) then return end
  w.zrobione = w.zrobione + 1
  if w.zrobione >= w.def.ile then
    s.wyzwanie = nil
    dodajMonety(p, 25)
    playSound(p, "brawo")
    effect("magic", getPlayerPosition(p))
    awardBadge(p, "Mistrz wyzwania")
    say("🏆 " .. playerName(p) .. " ukończył(a) wyzwanie mukbangu! +25 🪙")
  end
  hud(p)
end

-- ---------- studio LIVE ----------
local function czatLive()
  for i = 1, 2 do setLabel("Czat" .. i, getLabel("Czat" .. (i + 1)) or "") end
  setLabel("Czat3", "💬 Widz" .. math.random(10, 999) .. ": " .. choice(KOMENTARZE))
end

local function naScenie(p)
  return getSeat(p) == "Krzesło LIVE"
end

local function liveGryz(p)
  local przed = widzowie
  widzowie = widzowie + 20 + math.random(0, 25)
  czatLive()
  if math.floor(widzowie / 100) > math.floor(przed / 100) then
    dodajMonety(p, 5)
    tell(p, "📺 " .. math.floor(widzowie / 100) * 100 .. " widzów! Widzowie przysłali napiwek: +5 🪙")
  end
  if widzowie >= 500 then awardBadge(p, "Gwiazda transmisji") end
end

-- ---------- jedzenie ----------
local function zjedzone(p, d)
  local s = stan(p)
  s.zjedzone = s.zjedzone + 1
  addScore(p, 1)
  if not s.sprobowane[d.id] then
    s.sprobowane[d.id] = true
    s.ileRodzajow = s.ileRodzajow + 1
    local lista = {}
    for id in pairs(s.sprobowane) do lista[#lista + 1] = id end
    saveData(p, "sprobowane", table.concat(lista, ","))
  end
  saveData(p, "razem", loadData(p, "razem", 0) + 1)
  awardBadge(p, "Pierwszy kęs")
  if s.ileRodzajow >= 8 then awardBadge(p, "Smakosz") end
  if s.sprobowane.cake and s.sprobowane.donut and s.sprobowane.icecream then awardBadge(p, "Słodki ząb") end
  if s.zjedzone > rekord then
    rekord = s.zjedzone
    rekordNick = playerName(p)
    saveGlobal("rekordDan", rekord)
    saveGlobal("rekordNick", rekordNick)
  end
  tell(p, d.emoji .. " Pyszne! " .. choice({ "Mniam! 😋", "Ale smaczne!", "Brzuszek się cieszy 🙂", "Szef kuchni dziękuje 🍳" }))
  postepWyzwania(p, d)
end

onToolUse(function(p, tool, left)
  local d, s = PO_NAZWIE[tool], stan(p)
  if not d or not s then return end
  s.brzuch = math.min(PELNY, s.brzuch + d.syci)
  playSound(p, d.picie and "lyk" or "gryz")
  if naScenie(p) then liveGryz(p) end
  if left == 0 then zjedzone(p, d) end
  if s.brzuch >= PELNY and not s.pelny then
    s.pelny = true
    tell(p, "😴 Pełny brzuszek! Czas na przerwę - nowe zamówienia za chwilkę. Możesz w tym czasie zagrać w quiz ❓ albo pomóc klientom 🛎")
  end
  hud(p)
end)

-- ---------- klienci-NPC ----------
local function noweZyczenie(i)
  local d = choice(DANIA)
  zyczenia[i] = d.id
  setLabel("Klient " .. i, "🙋 Poproszę: " .. d.emoji .. " " .. d.nazwa)
end

local function podaj(p, i)
  local id = zyczenia[i]
  if not id then
    tell(p, "🙂 Ten klient właśnie je - zajrzyj za chwilę")
    return
  end
  if not cooldown("podaj:" .. playerName(p), 1) then return end
  local d = PO_ID[id]
  local ile = getToolUses(p, d.nazwa)
  if ile < d.gryzy then
    tell(p, "🛎 Klient czeka na całe danie: " .. d.emoji .. " " .. d.nazwa .. ". Zamów je przy kasie i przynieś tutaj!")
    return
  end
  setToolUses(p, d.nazwa, ile - d.gryzy)
  zyczenia[i] = nil
  local s = stan(p)
  s.dostawy = s.dostawy + 1
  dodajMonety(p, d.cena + 8)
  playSound(p, "brawo")
  setLabel("Klient " .. i, "😋 Dziękuję!")
  tell(p, "🛎 Klient dziękuje! Zwrot za danie i napiwek: +" .. (d.cena + 8) .. " 🪙")
  if s.dostawy >= 3 then awardBadge(p, "Pomocny kelner") end
  after(12, function() noweZyczenie(i) end)
end

-- ---------- quiz ----------
local function zadajPytanie(p)
  local s = stan(p)
  local wolne = {}
  for i = 1, #PYTANIA do
    if not s.quizZrobione[i] then wolne[#wolne + 1] = i end
  end
  if #wolne == 0 then
    s.pytanie = nil
    setGuiText(p, "Quiz", "Pytanie", "🎉 Znasz już wszystkie pytania szefa! Brawo!")
    for i = 1, 3 do setGuiText(p, "Quiz", "A" .. i, "—") end
    return
  end
  s.pytanie = choice(wolne)
  local q = PYTANIA[s.pytanie]
  setGuiText(p, "Quiz", "Pytanie", q[1])
  for i = 1, 3 do setGuiText(p, "Quiz", "A" .. i, q[2][i]) end
end

local function odpowiedz(p, nr)
  local s = stan(p)
  if not s.pytanie then return end
  if not cooldown("quiz:" .. playerName(p), 1) then return end
  local q = PYTANIA[s.pytanie]
  s.quizZrobione[s.pytanie] = true
  if nr == q[3] then
    s.quizDobre = s.quizDobre + 1
    dodajMonety(p, 4)
    playSound(p, "brawo")
    setGuiText(p, "Quiz", "Wynik", "✅ Dobrze! +4 🪙 (" .. s.quizDobre .. " dobrych)")
    if s.quizDobre >= 5 then awardBadge(p, "Kulinarny mózg") end
  else
    playSound(p, "zle")
    setGuiText(p, "Quiz", "Wynik", "❌ Prawie! Dobra odpowiedź: " .. q[2][q[3]])
  end
  zadajPytanie(p)
end

-- ---------- gracze ----------
onPlayerJoin(function(p)
  local sprob, n = {}, 0
  for id in string.gmatch(loadData(p, "sprobowane", ""), "[^,]+") do
    if PO_ID[id] and not sprob[id] then
      sprob[id] = true
      n = n + 1
    end
  end
  gracze[playerName(p)] = {
    p = p, monety = loadData(p, "monety", START_MONETY), brzuch = 0, pelny = false, zjedzone = 0,
    sprobowane = sprob, ileRodzajow = n, dostawy = 0, quizDobre = 0, quizZrobione = {}, wyzwanie = nil, pytanie = nil,
  }
  hud(p)
  tell(p, "🍜 Witaj w restauracji Mukbang! Kliknij 🍽 Menu albo kasę przy ladzie, zamów coś pysznego i jedz gryz po gryzie. Smacznego! 😋")
end)

onPlayerLeave(function(p)
  local nick = playerName(p)
  for k = 1, TACKI do
    if tacki[k] and tacki[k].nick == nick then zwolnijTacke(k) end
  end
  gracze[nick] = nil
end)

onGuiClick(function(p, gui, button)
  if not stan(p) then return end
  if gui == "HUD" then
    if button == "Menu" then showGui(p, "Menu")
    elseif button == "WyzBtn" then wezWyzwanie(p)
    elseif button == "QuizBtn" then
      zadajPytanie(p)
      setGuiText(p, "Quiz", "Wynik", "")
      showGui(p, "Quiz")
    end
  elseif gui == "Menu" then
    local id = string.match(button, "^D_([%w_]+)$")
    if id and PO_ID[id] then
      hideGui(p, "Menu")
      zamow(p, id)
    end
  elseif gui == "Quiz" then
    local nr = tonumber(string.match(button, "^A(%d)$"))
    if nr then odpowiedz(p, nr) end
  end
end)

onPartClick(function(p, name)
  if not stan(p) then return end
  local k, id = string.match(name, "^Danie(%d+)_([%w_]+)$")
  if k then return odbierz(p, tonumber(k), id) end
  local i = tonumber(string.match(name, "^Stolik klienta (%d+)$"))
  if i then return podaj(p, i) end
  if name == "Kasa" or name == "Ekranik kasy" then return showGui(p, "Menu") end
  if name == "Tablica wyzwań" then return wezWyzwanie(p) end
  if name == "Pulpit quizu" then
    zadajPytanie(p)
    setGuiText(p, "Quiz", "Wynik", "")
    showGui(p, "Quiz")
  end
end)

-- trawienie, czas wyzwań, widzowie, tablica wyników
every(3, function()
  for _, s in pairs(gracze) do
    s.brzuch = math.max(0, s.brzuch - (s.pelny and TRAWIENIE_PELNY or TRAWIENIE))
    if s.pelny and s.brzuch <= GLODNY_ZNOWU then
      s.pelny = false
      tell(s.p, "🙂 Brzuszek zrobił miejsce - możesz znowu zamawiać!")
    end
    hud(s.p)
  end
end)

every(1, function()
  for _, s in pairs(gracze) do
    local w = s.wyzwanie
    if w and time() >= w.koniec then
      s.wyzwanie = nil
      playSound(s.p, "zle")
      tell(s.p, "⏱ Czas minął! Nic nie szkodzi - spróbuj innego wyzwania 💪")
    end
    if w then hud(s.p) end
  end
  if widzowie > 0 then widzowie = math.max(0, math.floor(widzowie * 0.97) - 1) end
  setLabel("Ekran LIVE", "🔴 NA ŻYWO · 👀 " .. formatNumber(widzowie) .. " widzów")
end)

every(5, function()
  local lista = {}
  for nick, s in pairs(gracze) do
    if s.zjedzone > 0 then lista[#lista + 1] = { nick = nick, n = s.zjedzone } end
  end
  table.sort(lista, function(a, b) return a.n > b.n end)
  local txt = ""
  for i = 1, math.min(3, #lista) do
    local wpis = (i > 1 and " · " or "") .. ({ "🥇", "🥈", "🥉" })[i] .. " " .. lista[i].nick .. " " .. lista[i].n
    if i > 1 and #txt + #wpis > 90 then break end
    txt = txt .. wpis
  end
  setLabel("Tablica rekordów", txt ~= "" and txt or "🏆 Jeszcze nikt - bądź pierwszy!")
  setLabel("Rekord", rekord > 0 and ("👑 Rekord: " .. rekordNick .. " - " .. rekord .. " dań") or "👑 Rekord: -")
end)

for i = 1, KLIENCI do noweZyczenie(i) end
`;
