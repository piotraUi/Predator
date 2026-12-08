// 🏥 Szpital Puls - szpital roleplay dla jednej osoby albo całego serwera.
// Gracz wybiera rolę: lekarz, pielęgniarka, ratownik, recepcjonista albo pacjent.
// Pacjenci (NPC i gracze) przechodzą prawdziwą ścieżkę: rejestracja -> pomiary -> gabinet (diagnoza)
// -> leczenie (apteka, zabieg, kroplówka albo operacja) -> wypis. Ratownik jeździ karetką do wezwań.
// Gdy jakiejś roli nikt nie gra, jej pracę po chwili robi personel NPC - więc gra działa także w pojedynkę.
// Pensja, doświadczenie, rangi i zakupy w sklepie zapisują się między wizytami.
import { makeAnim } from "../anim.ts";
import { DEFAULT_AVATAR } from "../catalog.ts";
import type { GuiDef } from "../gui.ts";
import type { AnimDef, Avatar, BadgeDef, CharacterDef, Part, WorldData, WorldSound } from "../types.ts";
import { emptyWorld, welcomeBadge } from "../world.ts";
import { synth } from "./candyTycoon.ts";
import { centerWindow, Tree, ud, v2 } from "./guiKit.ts";

// ---------------------------------------------------------------- dane gry

/** choroby: dział (I = internista, C = chirurg), skarga pacjenta, objawy, pomiary i leczenie */
export interface Illness {
  nazwa: string;
  dzial: "I" | "C";
  skarga: string;
  objawy: string;
  wywiad: string;
  temp: [number, number];
  puls: [number, number];
  leczenie: "apteka" | "gips" | "bandaz" | "szycie" | "kroplowka" | "operacja";
  lek?: string;
}

export const ILLNESSES: Illness[] = [
  { nazwa: "Przeziębienie", dzial: "I", skarga: "Mam katar i kaszlę już od trzech dni.", objawy: "katar, kaszel, lekko podwyższona temperatura", wywiad: "W klasie dużo osób jest chorych.", temp: [37.1, 37.6], puls: [72, 90], leczenie: "apteka", lek: "Syrop na kaszel" },
  { nazwa: "Grypa", dzial: "I", skarga: "Wszystko mnie boli i trzęsę się z zimna.", objawy: "wysoka gorączka, bóle mięśni, dreszcze", wywiad: "Zaczęło się nagle wczoraj wieczorem.", temp: [39.1, 39.8], puls: [104, 114], leczenie: "apteka", lek: "Lek na gorączkę" },
  { nazwa: "Alergia", dzial: "I", skarga: "Mam czerwone plamy i wszystko mnie swędzi!", objawy: "wysypka, swędzenie skóry, kichanie", wywiad: "Godzinę temu zjedzone ciastko z orzechami.", temp: [36.5, 36.9], puls: [76, 92], leczenie: "apteka", lek: "Lek na alergię" },
  { nazwa: "Odwodnienie", dzial: "I", skarga: "Kręci mi się w głowie i bardzo chce mi się pić.", objawy: "zawroty głowy, suche usta, zmęczenie", wywiad: "Cały dzień gry w piłkę w upale, bez picia wody.", temp: [37.0, 37.4], puls: [116, 124], leczenie: "kroplowka" },
  { nazwa: "Zatrucie pokarmowe", dzial: "I", skarga: "Boli mnie cały brzuch i wymiotuję.", objawy: "ból całego brzucha, wymioty, osłabienie", wywiad: "Na obiad była sałatka, która długo stała na słońcu.", temp: [37.6, 37.9], puls: [96, 99], leczenie: "kroplowka" },
  { nazwa: "Zapalenie wyrostka", dzial: "I", skarga: "Bardzo boli mnie brzuch po prawej stronie, na dole.", objawy: "ostry ból w prawym dolnym rogu brzucha, gorączka, mdłości", wywiad: "Ból jest coraz mocniejszy od rana.", temp: [38.2, 38.7], puls: [100, 108], leczenie: "operacja" },
  { nazwa: "Złamana ręka", dzial: "C", skarga: "Po upadku z roweru bardzo boli mnie ręka.", objawy: "silny ból ręki, opuchlizna, ręka wygięta w dziwny sposób", wywiad: "Upadek prosto na wyciągniętą rękę.", temp: [36.6, 36.9], puls: [92, 99], leczenie: "gips" },
  { nazwa: "Skręcona kostka", dzial: "C", skarga: "Noga podwinęła mi się na schodach.", objawy: "ból i opuchlizna kostki, palce się ruszają, kość jest prosta", wywiad: "Bieg po schodach w kapciach.", temp: [36.5, 36.8], puls: [80, 94], leczenie: "bandaz" },
  { nazwa: "Rozcięta skóra", dzial: "C", skarga: "Skaleczenie przy krojeniu chleba - mocno krwawi.", objawy: "głęboka rana na dłoni, krwawienie", wywiad: "Nóż ześlizgnął się z bochenka.", temp: [36.5, 36.8], puls: [84, 98], leczenie: "szycie" },
];

/** leczenie do wyboru po diagnozie (klucz, napis) */
export const TREATMENTS: [Illness["leczenie"], string][] = [
  ["apteka", "💊 Recepta do apteki"],
  ["gips", "🦴 Gips"],
  ["bandaz", "🩹 Bandaż i zimny okład"],
  ["szycie", "🧵 Szycie rany"],
  ["kroplowka", "💧 Kroplówka na oddziale"],
  ["operacja", "🔪 Operacja"],
];

/** zabiegi: kroki w dobrej kolejności (w oknie są pomieszane) */
export const PROCEDURES: Record<string, { nazwa: string; kroki: string[] }> = {
  gips: { nazwa: "Zakładanie gipsu", kroki: ["📷 Zrób zdjęcie RTG", "🤲 Delikatnie nastaw kość", "🧶 Owiń rękę miękką watą", "🦴 Nałóż gips"] },
  bandaz: { nazwa: "Opatrunek kostki", kroki: ["👀 Obejrzyj kostkę", "🧊 Przyłóż zimny okład", "🩹 Owiń bandażem elastycznym", "🛋 Połóż nogę wyżej"] },
  szycie: { nazwa: "Szycie rany", kroki: ["🧼 Umyj ręce", "🧴 Zdezynfekuj ranę", "🧵 Zszyj ranę", "🩹 Załóż opatrunek"] },
  operacja: { nazwa: "Operacja wyrostka", kroki: ["🧼 Umyj ręce", "😴 Podaj znieczulenie", "✂ Zrób małe cięcie", "🔍 Usuń chory wyrostek", "🧵 Zszyj ranę", "🩹 Załóż opatrunek"] },
  pomoc: { nazwa: "Pierwsza pomoc", kroki: ["⚠ Sprawdź, czy jest bezpiecznie", "👂 Zapytaj, co się stało, sprawdź oddech", "🩹 Opatrz i usztywnij uraz", "🛏 Połóż ostrożnie na noszach"] },
};

export const MEDS = ["Syrop na kaszel", "Lek na gorączkę", "Lek na alergię", "Witaminy", "Maść na siniaki", "Krople do oczu"];
export const FLUIDS = ["💧 Sól fizjologiczna (płyn do kroplówki)", "🧃 Sok jabłkowy", "☕ Kawa z mlekiem", "🥤 Napój gazowany"];

export const ROLES = [
  { id: "Lekarz", ikona: "🩺", kolor: "#12b5a6", opis: "Diagnozujesz pacjentów w gabinetach, zakładasz gips i operujesz.", pensja: "25-60 zł", ubranie: { shirt: "tshirt-white", pants: "white-pants", neck: "stethoscope" } },
  { id: "Pielęgniarka", ikona: "💉", kolor: "#ff6fae", opis: "Robisz pomiary, podłączasz kroplówki i wydajesz leki w aptece.", pensja: "10-15 zł", ubranie: { shirt: "tshirt-blue", pants: "white-pants" } },
  { id: "Ratownik", ikona: "🚑", kolor: "#ff5a3c", opis: "Jeździsz karetką do wezwań, udzielasz pierwszej pomocy i wieziesz na SOR.", pensja: "40-60 zł", ubranie: { shirt: "sport-red", pants: "black-pants", back: "backpack" } },
  { id: "Recepcjonista", ikona: "📋", kolor: "#8b6cff", opis: "Rejestrujesz pacjentów i odbierasz telefony alarmowe.", pensja: "8 zł", ubranie: { shirt: "tshirt-white", pants: "black-pants", neck: "tie" } },
  { id: "Pacjent", ikona: "🤒", kolor: "#3d9bff", opis: "Chorujesz na niby i przechodzisz przez cały szpital. Inni gracze Cię leczą!", pensja: "15 zł za wizytę", ubranie: { shirt: "stripes", pants: "pajama" } },
] as const;

export const RANKS: [number, string][] = [[0, "Praktykant"], [50, "Stażysta"], [150, "Rezydent"], [350, "Specjalista"], [700, "Ordynator"], [1200, "Dyrektor szpitala"]];

export const SHOP = [
  { id: "kawa", nazwa: "☕ Kawa z automatu", opis: "Przez minutę chodzisz szybciej.", cena: 15 },
  { id: "buty", nazwa: "👟 Wygodne buty", opis: "Zawsze chodzisz trochę szybciej.", cena: 120 },
  { id: "atlas", nazwa: "📘 Atlas chorób", opis: "Podpowiedź przy każdej diagnozie.", cena: 200 },
  { id: "syrena", nazwa: "🚨 Turbo syrena", opis: "+50% pensji za wezwania karetki.", cena: 250 },
  { id: "identyfikator", nazwa: "🪪 Złoty identyfikator", opis: "+25% do każdej pensji.", cena: 350 },
  { id: "fartuch", nazwa: "✨ Złoty mundur", opis: "Błyszczysz w każdej roli.", cena: 500 },
];

/** wezwania karetki: miejsce, co mówi dzwoniący, uraz (indeks w ILLNESSES) */
export const CALLS = [
  { miejsce: "Park", x: -64, z: 126, tekst: "Halo, pogotowie? Mój kolega spadł z huśtawki w parku i trzyma się za rękę!", choroba: 6 },
  { miejsce: "Boisko", x: 52, z: 128, tekst: "Dzień dobry! Na boisku jeden zawodnik upadł i nie może stanąć na nogę!", choroba: 7 },
  { miejsce: "Dom nr 7", x: -150, z: 80, tekst: "Proszę szybko przyjechać pod dom numer 7! Babcia skaleczyła się w kuchni!", choroba: 8 },
  { miejsce: "Skrzyżowanie", x: 110, z: 100, tekst: "Na skrzyżowaniu przy światłach rowerzysta przewrócił się na rękę!", choroba: 6 },
];

// ---------------------------------------------------------------- miejsca w szpitalu

/** wysokość podłogi i środka NPC stojącego na podłodze */
const FLOOR = 0.2;
const NPC_Y = FLOOR + 2.6;
const GX = [-69, -55, -41, -27];
const WARD_X = [28, 40, 52, 64];
const SOR_X = [38, 58];
const CHAIR_TOP = 1.4;
const COUCH_TOP = 2.0;
const BED_TOP = 2.4;
const TABLE_TOP = 2.8;

interface Spot { x: number; z: number; y?: number; ry?: number; anim?: string; strefa: string; via?: { x: number; z: number }; nazwa: string }

export const SPOTS: Record<string, Spot> = {};
for (let i = 0; i < 4; i++) SPOTS["Q" + (i + 1)] = { x: -14, z: 17.5 + i * 3.5, ry: 0, strefa: "lobby", nazwa: "Kolejka do rejestracji (lada po lewej)" };
for (let i = 0; i < 8; i++) {
  const x = i < 4 ? 8 : 15, z = 18 + (i % 4) * 4;
  SPOTS["W" + (i + 1)] = { x, z, y: CHAIR_TOP + 2.6, ry: 90, anim: "Siedzenie", strefa: "lobby", via: { x: 11.5, z }, nazwa: "Poczekalnia (krzesła)" };
}
GX.forEach((gx, i) => (SPOTS["G" + (i + 1)] = { x: gx - 3.5, z: -19, y: COUCH_TOP + 2.6, ry: -90, anim: "Siedzenie", strefa: "g" + (i + 1), nazwa: `Gabinet ${i + 1}` }));
SOR_X.forEach((x, i) => (SPOTS["SOR" + (i + 1)] = { x, z: 26, y: BED_TOP + 2.6, ry: 180, anim: "Leżenie", strefa: "sor", via: { x: 48, z: 10 }, nazwa: `SOR, łóżko ${i + 1}` }));
for (let i = 0; i < 3; i++) SPOTS["A" + (i + 1)] = { x: -34 - i * 4.5, z: 2, ry: 180, strefa: "korytarz", nazwa: "Okienko apteki (korytarz)" };
WARD_X.forEach((x, i) => (SPOTS["L" + (i + 1)] = { x, z: -24, y: BED_TOP + 2.6, ry: 180, anim: "Leżenie", strefa: "oddzial", nazwa: `Oddział, łóżko ${i + 1}` }));
SPOTS.OR = { x: 0, z: -20, y: TABLE_TOP + 2.6, ry: 180, anim: "Leżenie", strefa: "or", nazwa: "Sala operacyjna" };
SPOTS.POZA = { x: 0, z: 64, strefa: "poza", nazwa: "Wyjście" };

/** strefy: rodzic i drzwi do rodzica (NPC chodzą: z pokoju na korytarz, korytarzem, do celu) */
const ZONES: Record<string, { rodzic?: string; drzwi?: { x: number; z: number } }> = {
  korytarz: {},
  lobby: { rodzic: "korytarz", drzwi: { x: 2, z: 3 } },
  poza: { rodzic: "lobby", drzwi: { x: 0, z: 38 } },
  or: { rodzic: "korytarz", drzwi: { x: 0, z: 1 } },
  oddzial: { rodzic: "korytarz", drzwi: { x: 48, z: 1 } },
  sor: { rodzic: "korytarz", drzwi: { x: 48, z: 1 } },
};
GX.forEach((gx, i) => (ZONES["g" + (i + 1)] = { rodzic: "korytarz", drzwi: { x: gx, z: 1 } }));

/** przeszkody szpitala są poza NPC - tylko do testu, że trasy nie wchodzą w ladę */
export const DESK = { x0: -19, x1: -9, z0: 12.5, z1: 14.5 };

// ---------------------------------------------------------------- postacie i animacje

const SKINS = ["#f1c27d", "#e0ac69", "#c68642", "#8d5524", "#ffdbac", "#f5cd30"];
const look = (o: Partial<Avatar>): Avatar => ({ ...DEFAULT_AVATAR, ...o });
const PATIENT_LOOKS: Partial<Avatar>[] = [
  { hair: "hair-ponytail", hairColor: "#4a2f1b", shirt: "tee-daisy", pants: "jeans", face: "af-sunny" },
  { hair: "hair-short", hairColor: "#1a1a1a", shirt: "hoodie-gamer", pants: "black-pants", face: "af-buddy" },
  { hair: "hair-curly", hairColor: "#8b5a2b", shirt: "flannel", pants: "khaki", face: "af-freckles" },
  { hair: "hair-bun", hairColor: "#c0c0c0", shirt: "sweater-argyle", pants: "black-pants", face: "af-sleepy" },
  { hair: "hair-messy", hairColor: "#f0d58c", shirt: "tee-rocket", pants: "shorts-blue", face: "af-chatter" },
  { hair: "hair-bob", hairColor: "#a0522d", shirt: "tshirt-red", pants: "jeans-light", face: "smile" },
  { hair: "hair-spiky", hairColor: "#3b2314", shirt: "jersey", pants: "tracksuit", face: "grin" },
  { hair: "hair-long", hairColor: "#1a1a1a", shirt: "floral-shirt", pants: "white-pants", face: "af-kawaii" },
  { hair: "hair-buzz", hairColor: "#6b4423", shirt: "hoodie-blue", pants: "jeans-dark", face: "af-grumpy" },
  { hair: "hair-pigtails", hairColor: "#ff8fab", shirt: "tee-panda", pants: "joggers-mint", face: "blush" },
];

function characters(): CharacterDef[] {
  const out: CharacterDef[] = PATIENT_LOOKS.map((l, i) => {
    const skin = SKINS[i % SKINS.length];
    return { id: "hs-pac" + (i + 1), name: "Pacjent " + (i + 1), look: look({ head: skin, arms: skin, torso: "#5b7fa6", legs: "#3a3f4b", ...l }), scale: 1, accessories: [] };
  });
  out.push({ id: "hs-basia", name: "Pani Basia", look: look({ head: "#f1c27d", arms: "#f1c27d", hair: "hair-beehive", hairColor: "#b5651d", shirt: "tshirt-white", pants: "black-pants", neck: "pearls", face: "af-sunny" }), scale: 1, accessories: [] });
  out.push({ id: "hs-nowak", name: "Dr Nowak", look: look({ head: "#e0ac69", arms: "#e0ac69", hair: "hair-sidepart", hairColor: "#c0c0c0", shirt: "tshirt-white", pants: "white-pants", neck: "stethoscope", face: "af-mustache" }), scale: 1, accessories: [] });
  out.push({ id: "hs-ania", name: "Siostra Ania", look: look({ head: "#ffdbac", arms: "#ffdbac", hair: "hair-ponytail", hairColor: "#3b2314", shirt: "tshirt-blue", pants: "white-pants", face: "smile" }), scale: 1, accessories: [] });
  out.push({ id: "hs-ranny", name: "Poszkodowany", look: look({ head: "#c68642", arms: "#c68642", hair: "hair-fauxhawk", hairColor: "#1a1a1a", shirt: "sport", pants: "shorts-black", face: "af-grumpy" }), scale: 1, accessories: [] });
  return out;
}

function animations(): AnimDef[] {
  const lie: AnimDef = {
    id: "hs-lezenie", name: "Leżenie", duration: 1, loop: true, smooth: false, emote: false,
    keyframes: [{ t: 0, pose: { joints: { torso: [90, 0, 0], leftArm: [0, 0, 8], rightArm: [0, 0, -8] }, y: 0.5 } }],
  };
  const sick: AnimDef = {
    id: "hs-chory", name: "Ból", duration: 1.6, loop: true, smooth: true, emote: false,
    keyframes: [
      { t: 0, pose: { joints: { head: [18, 0, 0], leftArm: [40, 0, -30], rightArm: [40, 0, 30], torso: [8, 0, 0] }, y: 0 } },
      { t: 0.8, pose: { joints: { head: [24, 0, 0], leftArm: [46, 0, -34], rightArm: [46, 0, 34], torso: [12, 0, 0] }, y: -0.1 } },
    ],
  };
  return [{ ...makeAnim("Siedzenie"), id: "hs-siedzenie" }, { ...makeAnim("Machanie"), id: "hs-machanie" }, lie, sick];
}

// ---------------------------------------------------------------- mapa

function buildParts(): Part[] {
  const parts: Part[] = [];
  let id = 0;
  const P = (o: Partial<Part>): Part => {
    const p: Part = { id: "hs" + id++, name: "Klocek", shape: "box", kind: "normal", x: 0, y: 0, z: 0, sx: 1, sy: 1, sz: 1, ry: 0, color: "#cccccc", transparency: 0, collide: true, material: "plastic", ...o };
    parts.push(p);
    return p;
  };
  const WALL = "#eef3f6", TRIM = "#12b5a6", H = 14, WY = FLOOR + H / 2;
  /** ściana wzdłuż x (od x0 do x1) na z, z otworami [od, do] */
  const wallX = (z: number, x0: number, x1: number, holes: [number, number, number?][] = [], color = WALL, name = "Ściana") => {
    let at = x0;
    for (const [a, b, top] of [...holes].sort((p, q) => p[0] - q[0])) {
      if (a > at) P({ name, x: (at + a) / 2, y: WY, z, sx: a - at, sy: H, sz: 1, color });
      const t = top ?? 9;
      P({ name: "Nadproże", x: (a + b) / 2, y: FLOOR + t + (H - t) / 2, z, sx: b - a, sy: H - t, sz: 1, color });
      at = b;
    }
    if (x1 > at) P({ name, x: (at + x1) / 2, y: WY, z, sx: x1 - at, sy: H, sz: 1, color });
  };
  const wallZ = (x: number, z0: number, z1: number, holes: [number, number, number?][] = [], color = WALL, name = "Ściana") => {
    let at = z0;
    for (const [a, b, top] of [...holes].sort((p, q) => p[0] - q[0])) {
      if (a > at) P({ name, x, y: WY, z: (at + a) / 2, sx: 1, sy: H, sz: a - at, color });
      const t = top ?? 9;
      P({ name: "Nadproże", x, y: FLOOR + t + (H - t) / 2, z: (a + b) / 2, sx: 1, sy: H - t, sz: b - a, color });
      at = b;
    }
    if (z1 > at) P({ name, x, y: WY, z: (at + z1) / 2, sx: 1, sy: H, sz: z1 - at, color });
  };
  /** napis na tabliczce nad drzwiami */
  // napis na samej tabliczce (nie unosi się nad ścianami jak etykieta); front = strona +Z, back = strona -Z
  const sign = (text: string, x: number, y: number, z: number, w: number, color: string, face: "front" | "back" = "front") =>
    P({ name: "Tabliczka", x, y, z, sx: w + 2, sy: 2, sz: 0.3, color, material: "neon", collide: false, gui: { face, text, textColor: "#ffffff", textSize: 40 } });

  // ---------- teren ----------
  P({ name: "Trawa", x: 0, y: -1, z: 40, sx: 520, sy: 2, sz: 420, color: "#6aa84f", texture: "grass", locked: true });
  const road = (x: number, z: number, sx: number, sz: number) => P({ name: "Ulica", x, y: 0.05, z, sx, sy: 0.1, sz, color: "#3a3d44", locked: true });
  road(0, 92, 360, 12);
  road(100, 40, 12, 200);
  road(-150, 90, 12, 1);
  for (let x = -170; x <= 170; x += 10) if (Math.abs(x - 100) > 8) P({ name: "Pasy", x, y: 0.12, z: 92, sx: 4, sy: 0.04, sz: 0.5, color: "#f1e05a", collide: false });
  for (let z = -50; z <= 130; z += 10) if (Math.abs(z - 92) > 8) P({ name: "Pasy", x: 100, y: 0.12, z, sx: 0.5, sy: 0.04, sz: 4, color: "#f1e05a", collide: false });
  // plac przed wejściem, parking i podjazd karetki
  P({ name: "Plac", x: 0, y: 0.08, z: 58, sx: 40, sy: 0.16, sz: 34, color: "#cfd6dc", texture: "tiles" });
  P({ name: "Chodnik", x: 0, y: 0.08, z: 81, sx: 10, sy: 0.16, sz: 12, color: "#b8b2a7" });
  P({ name: "Spawn", kind: "spawn", x: 0, y: 0.3, z: 54, sx: 8, sy: 0.3, sz: 6, color: "#12b5a6", material: "neon" });
  P({ name: "Parking", x: -45, y: 0.07, z: 64, sx: 46, sy: 0.14, sz: 30, color: "#4a4e57", locked: true });
  for (let i = 0; i < 7; i++) P({ name: "Linia", x: -66 + i * 7, y: 0.16, z: 64, sx: 0.3, sy: 0.03, sz: 10, color: "#ffffff", collide: false });
  const carColors = ["#e63946", "#457b9d", "#f4a261", "#2a9d8f"];
  carColors.forEach((c, i) => {
    const x = -62.5 + i * 14, z = 64;
    P({ name: "Auto", x, y: 1.3, z, sx: 4, sy: 1.6, sz: 7.5, color: c, material: "metal" });
    P({ name: "Szyby", x, y: 2.6, z: z + 0.5, sx: 3.6, sy: 1.2, sz: 4, color: "#bfe3ff", material: "glass", transparency: 0.3 });
    for (const [dx, dz] of [[-2, -2.6], [2, -2.6], [-2, 2.6], [2, 2.6]]) P({ name: "Koło", shape: "cylinder", x: x + dx, y: 0.7, z: z + dz, sx: 1.4, sy: 0.7, sz: 1.4, rz: 90, color: "#1b1b1b", collide: false });
  });
  P({ name: "Podjazd", x: 89, y: 0.07, z: 25, sx: 26, sy: 0.14, sz: 30, color: "#4a4e57", locked: true });
  P({ name: "Podjazd SOR", x: 82, y: 0.16, z: 25, sx: 10, sy: 0.04, sz: 14, color: "#ff5a3c", texture: "hazard", collide: false });
  P({ name: "Daszek SOR", x: 82, y: 11, z: 25, sx: 12, sy: 0.6, sz: 18, color: "#ffffff" });
  for (const dz of [-8, 8]) P({ name: "Słup", x: 87.5, y: 5.6, z: 25 + dz, sx: 0.8, sy: 11, sz: 0.8, color: "#c9d3da", material: "metal" });
  P({ name: "Tabliczka SOR", x: 82, y: 12.4, z: 25, sx: 10, sy: 1.8, sz: 0.3, ry: 90, color: "#ff5a3c", material: "neon", collide: false, label: "🚑 SOR - IZBA PRZYJĘĆ" });

  // ---------- budynek: podłoga, ściany zewnętrzne, sufit ----------
  P({ name: "Podłoga", x: 0, y: FLOOR / 2, z: 4, sx: 152, sy: FLOOR, sz: 72, color: "#e3edf1", texture: "tiles" });
  wallX(40, -76, 76, [[-6, 6, 10]], WALL, "Ściana zewnętrzna");
  wallX(-32, -76, 76, [], WALL, "Ściana zewnętrzna");
  wallZ(-76, -32, 40, [], WALL, "Ściana zewnętrzna");
  wallZ(76, -32, 40, [[18, 32, 11]], WALL, "Ściana zewnętrzna");
  // pas koloru szpitala na zewnątrz
  P({ name: "Pas elewacji", x: 0, y: FLOOR + 12.5, z: 40.6, sx: 152, sy: 1.4, sz: 0.3, color: TRIM, collide: false });
  P({ name: "Pas elewacji", x: 76.6, y: FLOOR + 12.5, z: 4, sx: 0.3, sy: 1.4, sz: 72, color: TRIM, collide: false });
  for (let x = -70; x <= 70; x += 9) if (Math.abs(x) > 12) P({ name: "Okno", x, y: FLOOR + 6, z: 40.55, sx: 5, sy: 4, sz: 0.2, color: "#9fd3e8", material: "glass", transparency: 0.2, collide: false });
  P({ name: "Sufit", x: 0, y: FLOOR + H + 0.25, z: 4, sx: 152, sy: 0.5, sz: 72, color: "#ffffff" });
  P({ name: "Dach", x: 0, y: FLOOR + H + 0.9, z: 4, sx: 154, sy: 0.8, sz: 74, color: "#c9d3da" });
  // szyld nad wejściem i daszek
  P({ name: "Daszek", x: 0, y: FLOOR + 10.6, z: 44, sx: 18, sy: 0.6, sz: 8, color: "#ffffff" });
  for (const dx of [-8, 8]) P({ name: "Słup", x: dx, y: FLOOR + 5.2, z: 47.4, sx: 0.7, sy: 10.4, sz: 0.7, color: "#c9d3da", material: "metal" });
  P({ name: "Szyld", x: 0, y: FLOOR + 12.6, z: 40.8, sx: 26, sy: 2.6, sz: 0.5, color: "#0b3954", gui: { face: "front", text: "SZPITAL PULS", textColor: "#ffffff", textSize: 70 } });
  P({ name: "Krzyż", x: 15, y: FLOOR + 12.6, z: 40.9, sx: 2.6, sy: 0.8, sz: 0.4, color: "#ff3b4e", material: "neon", collide: false });
  P({ name: "Krzyż", x: 15, y: FLOOR + 12.6, z: 40.9, sx: 0.8, sy: 2.6, sz: 0.4, color: "#ff3b4e", material: "neon", collide: false });
  // drzwi wejściowe - szklane skrzydła otwarte na boki
  for (const s of [-1, 1]) P({ name: "Drzwi szklane", x: s * 7.5, y: FLOOR + 5, z: 40.3, sx: 3, sy: 10, sz: 0.3, color: "#bfe3ff", material: "glass", transparency: 0.45, collide: false });
  // ławki i zieleń przed szpitalem
  for (const s of [-1, 1]) {
    P({ name: "Ławka", kind: "seat", x: s * 16, y: 1.2, z: 56, sx: 6, sy: 0.4, sz: 1.8, color: "#8d6e63" });
    P({ name: "Oparcie", x: s * 16, y: 2.2, z: 56.9, sx: 6, sy: 1.6, sz: 0.3, color: "#8d6e63" });
    P({ name: "Klomb", x: s * 16, y: 0.5, z: 48, sx: 8, sy: 1, sz: 3, color: "#7a5230" });
    for (let k = 0; k < 4; k++) P({ name: "Kwiaty", shape: "sphere", x: s * 16 - 3 + k * 2, y: 1.3, z: 48, sx: 1.4, sy: 1, sz: 1.4, color: ["#ff6fae", "#ffd23f", "#ffffff", "#ff8c42"][k], collide: false });
  }

  // ---------- ściany wewnętrzne ----------
  // korytarz: północna ściana z drzwiami gabinetów, sali operacyjnej i oddziału
  wallX(-4, -76, 76, [...GX.map((gx) => [gx - 2.5, gx + 2.5] as [number, number]), [-4, 4], [36, 60]]);
  for (const x of [-62, -48, -34, -20, 20]) wallZ(x, -32, -4);
  // południowa ściana korytarza: pokój socjalny, apteka, (hol otwarty), SOR
  wallX(6, -76, -20, [[-64.5, -59.5], [-37, -31, 3.6], [-28, -24]]);
  P({ name: "Lada apteki", x: -34, y: FLOOR + 1.8, z: 6, sx: 6, sy: 3.6, sz: 1.6, color: "#ffffff" });
  wallX(6, 20, 76, [[44, 52]]);
  wallZ(-48, 6, 40);
  wallZ(-20, 6, 40);
  wallZ(20, 6, 40, [[24, 36, 9]], WALL);
  // szyba między holem a SOR (przezroczysta)
  P({ name: "Szyba", x: 20, y: FLOOR + 4.5, z: 30, sx: 0.3, sy: 9, sz: 12, color: "#bfe3ff", material: "glass", transparency: 0.55 });

  // kolorowe linie na podłodze (prowadzą do działów jak w prawdziwym szpitalu)
  const line = (x0: number, z0: number, x1: number, z1: number, color: string) =>
    P({ name: "Linia " + color, x: (x0 + x1) / 2, y: FLOOR + 0.02, z: (z0 + z1) / 2, sx: Math.max(0.6, Math.abs(x1 - x0)), sy: 0.04, sz: Math.max(0.6, Math.abs(z1 - z0)), color, material: "neon", collide: false });
  line(-2.5, 0, -2.5, 36, "#3d9bff");
  line(-74, 0, -2.5, 0, "#3d9bff");
  line(-1, -4, -1, 36, "#8b6cff");
  line(0.5, 2, 0.5, 36, "#28c76f");
  line(0.5, 2, 74, 2, "#28c76f");
  line(2, 3.5, 2, 36, "#ff5a3c");
  line(2, 3.5, 48, 3.5, "#ff5a3c");
  P({ name: "Tablica kierunków", x: 0, y: FLOOR + 9, z: 8, sx: 14, sy: 3.4, sz: 0.3, color: "#0b3954", collide: false, gui: { face: "front", text: "🔵 Gabinety  🟣 Operacje  🟢 Oddział  🔴 SOR", textColor: "#ffffff", textSize: 34 } });

  // ---------- hol: recepcja, poczekalnia, punkt pomiarów ----------
  P({ name: "Lada recepcji", x: -14, y: FLOOR + 1.6, z: 13.5, sx: 10, sy: 3.2, sz: 2, color: "#ffffff" });
  P({ name: "Blat", x: -14, y: FLOOR + 3.3, z: 13.5, sx: 10.4, sy: 0.2, sz: 2.4, color: TRIM });
  P({ name: "Komputer recepcji", x: -12, y: FLOOR + 4.2, z: 13.2, sx: 2.2, sy: 1.6, sz: 0.3, color: "#1d2b3a", material: "neon", click: { text: "Zarejestruj pacjenta", distance: 8 } });
  P({ name: "Telefon", x: -17, y: FLOOR + 3.7, z: 13, sx: 1.2, sy: 0.6, sz: 0.9, color: "#ff5a3c", click: { text: "Odbierz telefon", distance: 8 } });
  sign("📋 REJESTRACJA", -14, FLOOR + 8.5, 13.5, 9, "#8b6cff");
  P({ name: "Krzesło recepcji", kind: "seat", x: -14, y: FLOOR + 1.2, z: 9.5, sx: 2, sy: 0.4, sz: 2, color: "#3a3f4b" });
  P({ name: "Pani Basia", kind: "npc", characterId: "hs-basia", x: -10, y: NPC_Y, z: 10, sx: 2, sy: 5.2, sz: 1, ry: 180, color: "#7fb8ff", collide: false, label: "Pani Basia" });
  // taśmy kolejki
  for (const z of [16, 30]) P({ name: "Słupek kolejki", shape: "cylinder", x: -11.5, y: FLOOR + 1.2, z, sx: 0.5, sy: 2.4, sz: 0.5, color: "#c9d3da", material: "metal" });
  P({ name: "Taśma", x: -11.5, y: FLOOR + 2.2, z: 23, sx: 0.15, sy: 0.3, sz: 14, color: "#8b6cff", collide: false });
  // krzesła w poczekalni (oparcie od wschodu)
  for (let i = 0; i < 8; i++) {
    const s = SPOTS["W" + (i + 1)];
    P({ name: "Krzesło", x: s.x, y: FLOOR + 0.6, z: s.z, sx: 2, sy: CHAIR_TOP - FLOOR, sz: 2, color: "#3d9bff" });
    P({ name: "Oparcie", x: s.x + 1.1, y: FLOOR + 2.2, z: s.z, sx: 0.3, sy: 2.2, sz: 2, color: "#3d9bff" });
  }
  P({ name: "Telewizor", x: 19.2, y: FLOOR + 7, z: 24, sx: 0.4, sy: 3.6, sz: 6, color: "#111418", material: "neon", collide: false, gui: { face: "left", text: "📺 Dziś dyżur ma Szpital Puls!", textColor: "#7ff5e6", textSize: 16 } });
  P({ name: "Roślina", shape: "cylinder", x: 18, y: FLOOR + 0.8, z: 36, sx: 1.6, sy: 1.6, sz: 1.6, color: "#b5651d" });
  P({ name: "Liście", shape: "sphere", x: 18, y: FLOOR + 3, z: 36, sx: 3, sy: 3.4, sz: 3, color: "#3f8f3c", collide: false });
  P({ name: "Punkt pomiarów", x: 16, y: FLOOR + 1.4, z: 10, sx: 4, sy: 2.8, sz: 2.2, color: "#ffffff" });
  P({ name: "Aparat do pomiarów", x: 16, y: FLOOR + 3.4, z: 10, sx: 1.8, sy: 1.2, sz: 1, color: "#ff6fae", material: "neon", click: { text: "Zrób pomiary", distance: 8 } });
  sign("🌡 PUNKT POMIARÓW", 16, FLOOR + 7.5, 8.8, 8, "#ff6fae");
  P({ name: "Siostra Ania", kind: "npc", characterId: "hs-ania", x: 18.5, y: NPC_Y, z: 8.5, sx: 2, sy: 5.2, sz: 1, ry: -135, color: "#7fb8ff", collide: false, label: "Siostra Ania" });
  P({ name: "Automat z wodą", x: -4, y: FLOOR + 2.5, z: 38.6, sx: 2, sy: 5, sz: 1.6, color: "#3d9bff" });

  // ---------- gabinety ----------
  GX.forEach((gx, i) => {
    const k = i + 1;
    const chirurg = k >= 3;
    P({ name: "Podłoga gabinetu", x: gx, y: FLOOR + 0.01, z: -18, sx: 13, sy: 0.02, sz: 27, color: chirurg ? "#e8f0ff" : "#e9fbf7", collide: false });
    P({ name: "Kozetka_" + k, x: gx - 3.5, y: FLOOR + (COUCH_TOP - FLOOR) / 2, z: -19, sx: 3, sy: COUCH_TOP - FLOOR, sz: 7, color: "#c9f2ec" });
    P({ name: "Poduszka", x: gx - 3.5, y: COUCH_TOP + 0.2, z: -22, sx: 2.6, sy: 0.4, sz: 1.4, color: "#ffffff", collide: false });
    P({ name: "Biurko", x: gx + 3.5, y: FLOOR + 1.4, z: -16, sx: 4, sy: 2.8, sz: 6, color: "#d7ccc8" });
    P({ name: "Komputer_" + k, x: gx + 3.5, y: FLOOR + 4, z: -16, sx: 0.3, sy: 1.8, sz: 2.4, color: "#1d2b3a", material: "neon", click: { text: "Zbadaj pacjenta", distance: 9 } });
    P({ name: "Krzesło lekarza", kind: "seat", x: gx + 5.4, y: FLOOR + 1.2, z: -16, sx: 1.8, sy: 0.4, sz: 1.8, color: "#3a3f4b" });
    P({ name: "Szafka", x: gx - 4, y: FLOOR + 3, z: -30.5, sx: 4, sy: 6, sz: 1.6, color: "#ffffff" });
    P({ name: "Plakat", x: gx + 2, y: FLOOR + 6, z: -31.4, sx: 4, sy: 3, sz: 0.1, color: chirurg ? "#3d9bff" : "#12b5a6", collide: false, gui: { face: "front", text: chirurg ? "🦴 Kości i stawy" : "❤ Zdrowe serce", textColor: "#ffffff", textSize: 22 } });
    P({ name: "Lampa", x: gx, y: FLOOR + H - 0.3, z: -18, sx: 4, sy: 0.3, sz: 1.2, color: "#ffffff", material: "neon", collide: false, light: { color: "#ffffff", range: 18, brightness: 0.7 } });
    sign(`${chirurg ? "🦴" : "🩺"} GABINET ${k} · ${chirurg ? "CHIRURG" : "INTERNISTA"}`, gx, FLOOR + 10.5, -3.4, 9, chirurg ? "#3d9bff" : "#12b5a6");
  });

  // ---------- sala operacyjna ----------
  P({ name: "Podłoga sali", x: 0, y: FLOOR + 0.01, z: -18, sx: 39, sy: 0.02, sz: 27, color: "#d6f5ef", collide: false, texture: "tiles" });
  P({ name: "Stół operacyjny", x: 0, y: FLOOR + (TABLE_TOP - FLOOR) / 2, z: -20, sx: 3.4, sy: TABLE_TOP - FLOOR, sz: 7.5, color: "#9fb3c2", material: "metal", click: { text: "Operuj", distance: 9 } });
  P({ name: "Lampa operacyjna", shape: "cylinder", x: 0, y: FLOOR + 10, z: -20, sx: 5, sy: 0.8, sz: 5, color: "#ffffff", material: "neon", collide: false, light: { color: "#e8fbff", range: 26, brightness: 1.3 } });
  P({ name: "Ramię lampy", x: 0, y: FLOOR + 12, z: -20, sx: 0.4, sy: 4, sz: 0.4, color: "#9fb3c2", collide: false });
  P({ name: "Monitor operacyjny", x: 5.5, y: FLOOR + 5, z: -24, sx: 3, sy: 2.4, sz: 0.4, color: "#0d1b24", material: "neon", collide: false, gui: { face: "front", text: "❤ 78", textColor: "#3dff8a", textSize: 50 } });
  P({ name: "Stojak", x: 5.5, y: FLOOR + 2, z: -24, sx: 0.4, sy: 4, sz: 0.4, color: "#9fb3c2", collide: false });
  P({ name: "Stolik z narzędziami", x: -5, y: FLOOR + 2, z: -18, sx: 3, sy: 0.3, sz: 2, color: "#cfd8dc", material: "metal" });
  for (let k = 0; k < 4; k++) P({ name: "Narzędzie", x: -6 + k * 0.7, y: FLOOR + 2.25, z: -18, sx: 0.15, sy: 0.08, sz: 1.2, color: "#eceff1", material: "metal", collide: false });
  P({ name: "Dr Nowak", kind: "npc", characterId: "hs-nowak", x: -14, y: NPC_Y, z: -10, sx: 2, sy: 5.2, sz: 1, ry: 90, color: "#7fb8ff", collide: false, label: "Dr Nowak" });
  P({ name: "Umywalka", x: -16, y: FLOOR + 2, z: -30, sx: 4, sy: 1, sz: 2, color: "#ffffff" });
  sign("🔪 SALA OPERACYJNA", 0, FLOOR + 10.5, -3.4, 10, "#8b6cff");
  P({ name: "Światło: operacja", x: 0, y: FLOOR + 12.2, z: -3.6, sx: 3, sy: 0.8, sz: 0.3, color: "#5a2020", material: "neon", collide: false });

  // ---------- oddział ----------
  WARD_X.forEach((x, i) => {
    const k = i + 1;
    P({ name: "Łóżko_" + k, x, y: FLOOR + (BED_TOP - FLOOR) / 2, z: -24, sx: 3.6, sy: BED_TOP - FLOOR, sz: 7.5, color: "#ffffff" });
    P({ name: "Kołdra", x, y: BED_TOP + 0.1, z: -23, sx: 3.7, sy: 0.25, sz: 4.5, color: "#7fd6cb", collide: false });
    P({ name: "Wezgłowie", x, y: FLOOR + 3, z: -28, sx: 3.8, sy: 3, sz: 0.4, color: "#9fb3c2" });
    P({ name: "Kroplówka_" + k, x: x + 2.8, y: FLOOR + 3.5, z: -22, sx: 0.4, sy: 7, sz: 0.4, color: "#cfd8dc", material: "metal", click: { text: "Kroplówka", distance: 8 } });
    P({ name: "Worek_" + k, x: x + 2.8, y: FLOOR + 6.4, z: -22, sx: 1, sy: 1.4, sz: 0.4, color: "#e3f2fd", material: "glass", transparency: 0.4, collide: false });
    P({ name: "Szafka nocna", x: x - 3, y: FLOOR + 1.2, z: -27, sx: 1.6, sy: 2.4, sz: 1.6, color: "#d7ccc8" });
    P({ name: "Zasłona", x: x + 6, y: FLOOR + 5, z: -24, sx: 0.2, sy: 8, sz: 9, color: "#bde5df", transparency: 0.25, collide: false });
  });
  sign("🛏 ODDZIAŁ", 48, FLOOR + 10.5, -3.4, 8, "#28c76f");

  // ---------- apteka ----------
  P({ name: "Podłoga apteki", x: -34, y: FLOOR + 0.01, z: 23, sx: 27, sy: 0.02, sz: 33, color: "#fff7e0", collide: false });
  P({ name: "Szafa z lekami", x: -34, y: FLOOR + 4, z: 11, sx: 10, sy: 8, sz: 2, color: "#ffffff", click: { text: "Wydaj lek", distance: 9 } });
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) P({ name: "Szuflada", x: -37.75 + c * 2.5, y: FLOOR + 2 + r * 2.3, z: 12.05, sx: 2.2, sy: 1.9, sz: 0.1, color: ["#ffd23f", "#ff6fae", "#3d9bff", "#28c76f"][(r + c) % 4], collide: false });
  for (let k = 0; k < 4; k++) P({ name: "Regał", x: -45, y: FLOOR + 3, z: 16 + k * 6, sx: 2, sy: 6, sz: 5, color: "#f5f0e1" });
  sign("💊 APTEKA", -34, FLOOR + 10.5, 5.4, 8, "#ffb020", "back");

  // ---------- pokój socjalny (zmiana roli, sklep) ----------
  P({ name: "Podłoga socjalna", x: -62, y: FLOOR + 0.01, z: 23, sx: 27, sy: 0.02, sz: 33, color: "#f3e5d8", collide: false, texture: "planks" });
  P({ name: "Szafki", x: -75, y: FLOOR + 4, z: 20, sx: 1.6, sy: 8, sz: 14, color: "#3d9bff", click: { text: "Zmień rolę", distance: 8 } });
  P({ name: "Tablica sklepu", x: -62, y: FLOOR + 5, z: 39.3, sx: 10, sy: 5, sz: 0.4, color: "#0b3954", material: "neon", click: { text: "Sklepik", distance: 10 }, gui: { face: "back", text: "🛒 SKLEPIK PERSONELU", textColor: "#ffd479", textSize: 24 } });
  P({ name: "Automat z kawą", x: -52, y: FLOOR + 3, z: 37.5, sx: 3, sy: 6, sz: 2.4, color: "#6d4c41", click: { text: "Kup kawę (15 zł)", distance: 7 } });
  P({ name: "Kanapa", kind: "seat", x: -64, y: FLOOR + 1.1, z: 12, sx: 10, sy: 1, sz: 3, color: "#ff8c42" });
  P({ name: "Oparcie kanapy", x: -64, y: FLOOR + 2.3, z: 10.8, sx: 10, sy: 2.4, sz: 0.8, color: "#ff8c42" });
  P({ name: "Stolik", x: -64, y: FLOOR + 1, z: 18, sx: 5, sy: 0.4, sz: 3, color: "#8d6e63" });
  sign("☕ POKÓJ PERSONELU", -62, FLOOR + 10.5, 5.4, 9, "#ff8c42", "back");

  // ---------- SOR ----------
  P({ name: "Podłoga SOR", x: 48, y: FLOOR + 0.01, z: 23, sx: 55, sy: 0.02, sz: 33, color: "#ffeceb", collide: false });
  SOR_X.forEach((x, i) => {
    const k = i + 1;
    P({ name: "Łóżko SOR_" + k, x, y: FLOOR + (BED_TOP - FLOOR) / 2, z: 26, sx: 3.6, sy: BED_TOP - FLOOR, sz: 7.5, color: "#ffffff" });
    P({ name: "Wezgłowie", x, y: FLOOR + 3, z: 30, sx: 3.8, sy: 3, sz: 0.4, color: "#ff5a3c" });
    P({ name: "Komputer SOR_" + k, x: x + 4, y: FLOOR + 3.2, z: 22, sx: 2.4, sy: 1.8, sz: 0.3, color: "#1d2b3a", material: "neon", click: { text: "Zbadaj pacjenta", distance: 9 } });
    P({ name: "Wózek", x: x + 4, y: FLOOR + 1, z: 22, sx: 2.4, sy: 2, sz: 1.6, color: "#cfd8dc", material: "metal" });
  });
  sign("🚑 SOR", 48, FLOOR + 10.5, 5.4, 6, "#ff5a3c", "back");
  P({ name: "Lampa SOR", x: 48, y: FLOOR + H - 0.3, z: 24, sx: 20, sy: 0.3, sz: 1.2, color: "#ffffff", material: "neon", collide: false, light: { color: "#fff0f0", range: 30, brightness: 0.8 } });

  // ---------- karetka (można nią jeździć) ----------
  const ax = 90, az = 22, G = "karetka";
  P({ name: "Karetka", group: G, x: ax, y: 2.6, z: az, sx: 6, sy: 4.2, sz: 13, color: "#ffffff", material: "metal" });
  P({ name: "Pas karetki", group: G, x: ax, y: 2.6, z: az, sx: 6.1, sy: 0.8, sz: 13.1, color: "#ff5a3c", collide: false });
  P({ name: "Szyba karetki", group: G, x: ax, y: 3.6, z: az - 6.55, sx: 5, sy: 1.6, sz: 0.1, color: "#bfe3ff", material: "glass", transparency: 0.3, collide: false });
  P({ name: "Koguty", group: G, x: ax - 1.6, y: 5.0, z: az - 5.5, sx: 1.6, sy: 0.6, sz: 0.8, color: "#3d9bff", material: "neon", collide: false });
  P({ name: "Koguty", group: G, x: ax + 1.6, y: 5.0, z: az - 5.5, sx: 1.6, sy: 0.6, sz: 0.8, color: "#ff3b4e", material: "neon", collide: false });
  P({ name: "Krzyż karetki", group: G, x: ax + 3.06, y: 3.2, z: az + 1, sx: 0.1, sy: 0.6, sz: 2, color: "#ff3b4e", collide: false });
  P({ name: "Krzyż karetki", group: G, x: ax + 3.06, y: 3.2, z: az + 1, sx: 0.1, sy: 2, sz: 0.6, color: "#ff3b4e", collide: false });
  for (const [dx, dz] of [[-3, -4.2], [3, -4.2], [-3, 4.2], [3, 4.2]]) P({ name: "Koło", shape: "cylinder", group: G, x: ax + dx, y: 0.9, z: az + dz, sx: 1.8, sy: 0.8, sz: 1.8, rz: 90, color: "#1b1b1b", collide: false });
  P({ name: "Fotel kierowcy karetki", kind: "seat", vehicle: "car", group: G, x: ax - 1.2, y: 4.9, z: az - 3, sx: 2.2, sy: 0.5, sz: 2.2, color: "#2b2b2b", collide: false });
  P({ name: "Sygnał", shape: "cylinder", x: 0, y: -60, z: 0, sx: 3, sy: 60, sz: 3, color: "#ff3b4e", material: "neon", transparency: 0.45, collide: false });

  // ---------- okolica: park, boisko, dom nr 7, skrzyżowanie ----------
  const tree = (x: number, z: number, s = 1) => {
    P({ name: "Pień", shape: "cylinder", x, y: 2 * s, z, sx: 1.2 * s, sy: 4 * s, sz: 1.2 * s, color: "#6b4a2b", collide: false });
    P({ name: "Korona", shape: "sphere", x, y: 5.6 * s, z, sx: 6 * s, sy: 5.4 * s, sz: 6 * s, color: ["#3f8f3c", "#4aa044", "#2f7a35"][Math.abs(Math.round(x + z)) % 3], collide: false });
  };
  // park
  P({ name: "Alejka", x: -70, y: 0.06, z: 126, sx: 60, sy: 0.12, sz: 4, color: "#c2b280" });
  for (const [x, z] of [[-96, 110], [-88, 142], [-50, 142], [-44, 108], [-80, 150], [-100, 130], [-58, 112]]) tree(x, z, 1.2);
  P({ name: "Huśtawka", x: -64, y: 5, z: 134, sx: 8, sy: 0.5, sz: 0.5, color: "#ff6fae", material: "metal" });
  for (const dx of [-4, 4]) P({ name: "Słupek huśtawki", x: -64 + dx, y: 2.5, z: 134, sx: 0.4, sy: 5, sz: 0.4, color: "#ff6fae", material: "metal" });
  for (const dx of [-1.6, 1.6]) P({ name: "Siedzisko", kind: "seat", x: -64 + dx, y: 1.6, z: 134, sx: 1.6, sy: 0.3, sz: 1, color: "#ffd23f" });
  P({ name: "Piaskownica", x: -76, y: 0.3, z: 118, sx: 8, sy: 0.6, sz: 8, color: "#e9d49a" });
  P({ name: "Tablica: Park", x: -70, y: 3, z: 104, sx: 6, sy: 2, sz: 0.3, color: "#2f7a35", label: "🌳 PARK" });
  // boisko
  P({ name: "Boisko", x: 60, y: 0.06, z: 132, sx: 44, sy: 0.12, sz: 26, color: "#3fa34d" });
  P({ name: "Linia boiska", x: 60, y: 0.14, z: 132, sx: 0.4, sy: 0.04, sz: 26, color: "#ffffff", collide: false });
  for (const s of [-1, 1]) {
    P({ name: "Bramka", x: 60 + s * 21, y: 3, z: 132, sx: 0.4, sy: 0.4, sz: 8, color: "#ffffff" });
    for (const dz of [-4, 4]) P({ name: "Słupek bramki", x: 60 + s * 21, y: 1.5, z: 132 + dz, sx: 0.4, sy: 3, sz: 0.4, color: "#ffffff" });
  }
  P({ name: "Tablica: Boisko", x: 60, y: 3, z: 117, sx: 6, sy: 2, sz: 0.3, color: "#1e6b2a", label: "⚽ BOISKO" });
  // dom nr 7
  P({ name: "Dom", x: -150, y: 5, z: 66, sx: 16, sy: 10, sz: 14, color: "#f4d6a0", texture: "brick" });
  P({ name: "Dach domu", shape: "wedge", x: -150, y: 12.5, z: 62.5, sx: 17, sy: 5, sz: 7, color: "#b5462f" });
  P({ name: "Dach domu", shape: "wedge", x: -150, y: 12.5, z: 69.5, sx: 17, sy: 5, sz: 7, ry: 180, color: "#b5462f" });
  P({ name: "Drzwi domu", x: -150, y: 3, z: 73.1, sx: 3, sy: 6, sz: 0.3, color: "#6b4423" });
  P({ name: "Numer 7", x: -146, y: 7.5, z: 73.2, sx: 2, sy: 2, sz: 0.2, color: "#ffffff", label: "🏠 DOM NR 7" });
  tree(-166, 78);
  tree(-134, 80, 0.9);
  // skrzyżowanie: sygnalizator
  for (const [x, z] of [[93, 85], [107, 99]]) {
    P({ name: "Sygnalizator", x, y: 3.5, z, sx: 0.5, sy: 7, sz: 0.5, color: "#2b2b2b" });
    P({ name: "Światła", x, y: 7.5, z, sx: 1, sy: 2.6, sz: 1, color: "#1b1b1b" });
    P({ name: "Czerwone", shape: "sphere", x, y: 8.3, z: z + 0.5, sx: 0.6, sy: 0.6, sz: 0.3, color: "#ff3b4e", material: "neon", collide: false });
    P({ name: "Zielone", shape: "sphere", x, y: 6.9, z: z + 0.5, sx: 0.6, sy: 0.6, sz: 0.3, color: "#28c76f", material: "neon", collide: false });
  }
  // drzewa wokół szpitala
  for (const [x, z] of [[-90, 0], [-90, 30], [-90, -30], [40, 60], [60, 60], [-30, 84], [30, 84], [120, 20], [120, -20], [-120, 100]]) tree(x, z);

  // ---------- NPC: pacjenci (pula), poszkodowany ----------
  for (let i = 0; i < 10; i++)
    P({ name: "Pacjent_" + (i + 1), kind: "npc", characterId: "hs-pac" + (i + 1), x: -20 + i * 4, y: -40, z: 70, sx: 2, sy: 5.2, sz: 1, color: "#7fb8ff", transparency: 1, collide: false });
  P({ name: "Poszkodowany", kind: "npc", characterId: "hs-ranny", x: 0, y: -40, z: 120, sx: 2, sy: 5.2, sz: 1, color: "#7fb8ff", transparency: 1, collide: false, click: { text: "Udziel pomocy", distance: 8 } });
  return parts;
}

// ---------------------------------------------------------------- GUI

const C = {
  ink: "#0b2233", muted: "#5d7385", teal: "#12b5a6", cyan: "#38c6e8", mint: "#e6faf6", white: "#ffffff",
  coral: "#ff5a5f", amber: "#ffb020", green: "#22c55e", navy: "#0b3954", paper: "#f6fbfd",
};

/** linia EKG (obrazek SVG rozciągnięty na całe pole) - dekoracja w nagłówkach */
function ecg(t: Tree, parent: string, color: string, alpha = 0) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 60" preserveAspectRatio="none"><polyline points="0,36 62,36 72,36 80,20 88,36 98,36 106,4 116,56 124,36 136,36 146,28 156,36 200,36" fill="none" stroke="${color}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round" opacity="${1 - alpha}"/></svg>`;
  t.add("ImageLabel", "Ekg", parent, { Position: ud(0, 0), Size: ud(1, 1), BackgroundTransparency: 1, Image: "data:image/svg+xml;base64," + btoa(svg), ScaleType: "Stretch" });
}

function hudGui(): GuiDef {
  const t = new Tree("hsh");
  // lewa kolumna: identyfikator + pager
  const col = t.add("Frame", "Lewa", null, { Position: ud(0.012, 0, 0, 62), Size: ud(0.27, 0.8, 0, -70), BackgroundTransparency: 1 });
  t.add("UIListLayout", "Uklad", col, { FillDirection: "Vertical", Padding: { Scale: 0.015, Offset: 0 }, HorizontalAlignment: "Left", SortOrder: "LayoutOrder" });
  // --- identyfikator ---
  const card = t.add("Frame", "Identyfikator", col, { Size: ud(1, 0.3), BackgroundColor3: C.white, BackgroundTransparency: 0.03, LayoutOrder: 1 });
  t.aspect(card, 2.35);
  t.corner(card, 0.16);
  t.stroke(card, "#cfe9e5", 2);
  const band = t.frame("PasRoli", card, 0, 0, 0.035, 1, C.teal);
  t.corner(band, 0.5);
  const avatar = t.frame("Awatar", card, 0.06, 0.11, 0.23, 0.55, C.teal);
  t.corner(avatar, 0.5);
  t.gradient(avatar, [[0, "#ffffff"], [1, "#b9ece6"]], 90);
  t.label("Ikona", avatar, 0.1, 0.1, 0.8, 0.8, "🏥", C.ink, {}, 60);
  t.label("RolaNazwa", card, 0.32, 0.08, 0.64, 0.25, "WYBIERZ ROLĘ", C.ink, { TextXAlignment: "Left", Font: "GothamBlack" }, 30);
  t.label("Ranga", card, 0.32, 0.33, 0.64, 0.16, "Praktykant", C.muted, { TextXAlignment: "Left" }, 20);
  const xpBack = t.frame("XpTlo", card, 0.32, 0.53, 0.42, 0.09, "#e2eef0");
  t.corner(xpBack, 0.5);
  const xp = t.frame("XpPasek", xpBack, 0, 0, 0.05, 1, C.teal);
  t.corner(xp, 0.5);
  t.gradient(xp, [[0, C.teal], [1, C.cyan]]);
  t.label("Xp", card, 0.76, 0.48, 0.21, 0.18, "0 XP", C.muted, { TextXAlignment: "Right" }, 16);
  const cash = t.frame("KasaTlo", card, 0.06, 0.72, 0.5, 0.2, "#fff4d6");
  t.corner(cash, 0.5);
  t.label("Kasa", cash, 0.06, 0.05, 0.88, 0.9, "💰 0 zł", "#8a5a00", {}, 22);
  // --- przyciski pod identyfikatorem ---
  const row = t.add("Frame", "Przyciski", col, { Size: ud(1, 0.1), BackgroundTransparency: 1, LayoutOrder: 2 });
  t.aspect(row, 7);
  const btn = (name: string, x: number, icon: string, bg: string) => {
    const b = t.button(name, row, x, 0, 0.32, 1, icon, bg, C.white, { Font: "GothamBlack" }, 20);
    t.corner(b, 0.5);
    t.stroke(b, "#ffffff", 2);
    return b;
  };
  btn("BtnSklep", 0, "🛒 Sklep", C.amber);
  btn("BtnRola", 0.34, "🔁 Rola", "#8b6cff");
  btn("BtnPodrecznik", 0.68, "📖 Wiedza", C.teal);
  // --- pager z zadaniami ---
  const pager = t.add("Frame", "Pager", col, { Size: ud(1, 0.42), BackgroundColor3: "#0e2a3b", BackgroundTransparency: 0.04, LayoutOrder: 3 });
  t.aspect(pager, 1.75);
  t.corner(pager, 0.1);
  t.stroke(pager, "#1f5a73", 2);
  const ph = t.frame("PagerGora", pager, 0, 0, 1, 0.18, "#12394f");
  t.corner(ph, 0.4);
  t.label("PagerTytul", ph, 0.05, 0.1, 0.6, 0.8, "📟 PAGER · ZADANIA", "#7ff5e6", { TextXAlignment: "Left", Font: "Code" }, 18);
  const dot = t.frame("Dioda", ph, 0.9, 0.3, 0.05, 0.4, "#22c55e");
  t.corner(dot, 0.5);
  t.aspect(dot, 1);
  for (let i = 0; i < 4; i++) {
    const row = t.frame("Wiersz" + (i + 1), pager, 0.04, 0.22 + i * 0.15, 0.92, 0.13, "#163a4f", { BackgroundTransparency: i % 2 ? 0.35 : 0.15 });
    t.corner(row, 0.3);
    t.label("Zad" + (i + 1), row, 0.03, 0.05, 0.94, 0.9, "", "#e6fffb", { TextXAlignment: "Left" }, 18);
  }
  t.label("Cel", pager, 0.05, 0.83, 0.9, 0.15, "Wybierz rolę, żeby zacząć dyżur.", "#ffd479", { TextXAlignment: "Left", Font: "SourceSans" }, 16);
  // --- górny pasek szpitala ---
  const pill = t.add("Frame", "Stan", null, { AnchorPoint: v2(0.5, 0), Position: ud(0.5, 0, 0, 62), Size: ud(0.4, 0.06), BackgroundColor3: C.white, BackgroundTransparency: 0.05 });
  t.aspect(pill, 10);
  t.corner(pill, 0.5);
  t.stroke(pill, "#cfe9e5", 2);
  const live = t.frame("Na zywo", pill, 0.025, 0.2, 0.09, 0.6, C.coral);
  t.corner(live, 0.5);
  t.label("NaZywoTekst", live, 0, 0, 1, 1, "LIVE", C.white, { Font: "GothamBlack" }, 14);
  t.label("StanTekst", pill, 0.12, 0.12, 0.86, 0.76, "⭐ 5.0  ·  🤒 0 w szpitalu  ·  ✅ 0 zdrowych", C.ink, {}, 20);
  // --- powiadomienie ---
  const toast = t.add("Frame", "Powiadomienie", null, { AnchorPoint: v2(0.5, 0), Position: ud(0.5, 0.085, 0, 62), Size: ud(0.42, 0.075), BackgroundColor3: C.navy, BackgroundTransparency: 0.02, Visible: false });
  t.aspect(toast, 8.5);
  t.corner(toast, 0.5);
  t.gradient(toast, [[0, "#0b3954"], [1, "#0f6c74"]]);
  t.stroke(toast, C.cyan, 2);
  t.label("PowiadomienieTekst", toast, 0.04, 0.1, 0.92, 0.8, "", C.white, {}, 22);
  return t.gui("Hud", true, { order: 0 });
}

function roleGui(): GuiDef {
  const t = new Tree("hsr");
  const bg = t.frame("Tlo", null, 0, 0, 1, 1, "#04161f", { Active: true, BackgroundTransparency: 0.08 });
  t.gradient(bg, [[0, "#06303a"], [0.55, "#0a1f33"], [1, "#130f2e"]], 35);
  const win = centerWindow(t, "Okno", null, 0.94, 0.9, 1.95, C.white, { BackgroundTransparency: 1 });
  // lewy panel z tytułem
  const left = t.frame("Tytul", win, 0, 0, 0.3, 1, C.teal);
  t.corner(left, 0.08);
  t.gradient(left, [[0, "#12b5a6"], [1, "#1475b5"]], 120);
  t.label("Logo", left, 0.08, 0.06, 0.84, 0.12, "🏥", C.white, {}, 70);
  t.label("Nazwa", left, 0.08, 0.19, 0.84, 0.095, "SZPITAL", C.white, { Font: "GothamBlack" }, 64);
  t.label("Nazwa2", left, 0.08, 0.28, 0.84, 0.095, "PULS", "#d6fff8", { Font: "GothamBlack" }, 64);
  const ek = t.frame("EkgBox", left, 0.08, 0.39, 0.84, 0.09, C.white, { BackgroundTransparency: 1 });
  ecg(t, ek, C.white, 0.05);
  t.label("Opis", left, 0.08, 0.5, 0.84, 0.24, "Wybierz, kim chcesz być na tym dyżurze. Rolę zmienisz w każdej chwili w pokoju personelu albo przyciskiem 🔁.", "#e6fffb", { Font: "SourceSans", TextYAlignment: "Top" }, 22);
  t.label("Postep", left, 0.08, 0.78, 0.84, 0.16, "", "#fff4c2", { TextYAlignment: "Top" }, 20);
  // karty ról
  t.label("Wybierz", win, 0.33, 0.0, 0.66, 0.09, "KIM DZIŚ JESTEŚ?", "#e6fffb", { Font: "GothamBlack", TextXAlignment: "Left" }, 34);
  ROLES.forEach((r, i) => {
    const col = i % 3, row = Math.floor(i / 3);
    const x = 0.33 + col * 0.225, y = 0.11 + row * 0.45;
    t.shadow(win, x, y, 0.21, 0.42, 0.08, 0.012, 0.6);
    const b = t.button("Karta_" + r.id, win, x, y, 0.21, 0.42, "", C.white, C.ink, { AutoButtonColor: true });
    t.corner(b, 0.08);
    const top = t.frame("Gora", b, 0, 0, 1, 0.36, r.kolor);
    t.corner(top, 0.2);
    t.gradient(top, [[0, "#ffffff"], [1, "#d8d8d8"]], 90);
    t.frame("GoraDol", b, 0, 0.26, 1, 0.1, r.kolor);
    t.label("RolaIkona", b, 0.3, 0.04, 0.4, 0.28, r.ikona, C.white, {}, 60);
    t.label("RolaTytul", b, 0.06, 0.39, 0.88, 0.13, r.id.toUpperCase(), C.ink, { Font: "GothamBlack" }, 26);
    t.label("RolaOpis", b, 0.08, 0.53, 0.84, 0.27, r.opis, C.muted, { Font: "SourceSans", TextYAlignment: "Top" }, 18);
    const chip = t.frame("Chip", b, 0.12, 0.83, 0.76, 0.11, "#f1fbf9");
    t.corner(chip, 0.5);
    t.stroke(chip, r.kolor, 2);
    t.label("RolaPensja", chip, 0, 0, 1, 1, "💰 " + r.pensja, C.ink, {}, 18);
  });
  // szósta karta: info
  const info = t.frame("Info", win, 0.33 + 2 * 0.225, 0.56, 0.21, 0.42, "#0f3347", { BackgroundTransparency: 0.1 });
  t.corner(info, 0.08);
  t.stroke(info, "#1f5a73", 2);
  t.label("InfoTytul", info, 0.08, 0.05, 0.84, 0.14, "💡 JAK GRAĆ", "#7ff5e6", { Font: "GothamBlack" }, 22);
  t.label("InfoTekst", info, 0.08, 0.2, 0.84, 0.76, "", "#dff7f3", { Font: "SourceSans", TextXAlignment: "Left", TextYAlignment: "Top" }, 18);
  return t.gui("Role", true, { modal: true, order: 20 });
}

/** jedno okno na wszystkie zadania: karta pacjenta po lewej, wybory po prawej */
function taskGui(): GuiDef {
  const t = new Tree("hst");
  t.frame("Tlo", null, 0, 0, 1, 1, "#03121a", { Active: true, BackgroundTransparency: 0.45 });
  const win = centerWindow(t, "Okno", null, 0.94, 0.86, 1.8, C.paper);
  t.corner(win, 0.05);
  t.stroke(win, "#bfe7e1", 3);
  // nagłówek
  const head = t.frame("Naglowek", win, 0, 0, 1, 0.16, C.teal);
  t.corner(head, 0.3);
  t.gradient(head, [[0, "#12b5a6"], [0.6, "#1593b5"], [1, "#1d5fb0"]]);
  t.frame("NaglowekDol", win, 0, 0.1, 1, 0.06, "#1593b5", { BackgroundTransparency: 1 });
  t.label("Tytul", head, 0.03, 0.08, 0.6, 0.5, "🩺 Diagnoza", C.white, { TextXAlignment: "Left", Font: "GothamBlack" }, 40);
  t.label("Podtytul", head, 0.03, 0.56, 0.6, 0.36, "", "#dcfbff", { TextXAlignment: "Left", Font: "SourceSans" }, 22);
  const ek = t.frame("EkgBox", head, 0.64, 0.2, 0.25, 0.6, C.white, { BackgroundTransparency: 1 });
  ecg(t, ek, "#ffffff", 0.35);
  const x = t.button("Zamknij", head, 0.92, 0.18, 0.06, 0.64, "✕", "#ffffff", C.ink, {}, 30);
  t.corner(x, 0.5);
  t.aspect(x, 1);
  // karta pacjenta
  const card = t.frame("Karta", win, 0.025, 0.2, 0.38, 0.62, C.white);
  t.corner(card, 0.06);
  t.stroke(card, "#d6ecef", 2);
  const tab = t.frame("KartaPasek", card, 0, 0, 1, 0.13, "#e6f7f5");
  t.corner(tab, 0.4);
  t.label("KartaTytul", tab, 0.05, 0.1, 0.9, 0.8, "📄 KARTA PACJENTA", C.teal, { TextXAlignment: "Left", Font: "GothamBlack" }, 20);
  t.label("KartaTekst", card, 0.05, 0.16, 0.9, 0.56, "", C.ink, { TextXAlignment: "Left", TextYAlignment: "Top", Font: "SourceSans" }, 22);
  // pomiary: trzy "monitory"
  const vit = (name: string, i: number, title: string, color: string) => {
    const m = t.frame("Monitor" + name, card, 0.04 + i * 0.315, 0.75, 0.3, 0.21, "#0d1b24");
    t.corner(m, 0.18);
    t.label(name + "Tytul", m, 0.06, 0.04, 0.88, 0.32, title, color, { Font: "Code" }, 14);
    t.label(name, m, 0.06, 0.38, 0.88, 0.56, "--", color, { Font: "Code" }, 26);
  };
  vit("Temp", 0, "TEMP °C", "#ffb020");
  vit("Puls", 1, "PULS", "#ff5a5f");
  vit("Cisn", 2, "CIŚNIENIE", "#38c6e8");
  // prawa strona: pytanie i opcje
  t.label("Pytanie", win, 0.43, 0.19, 0.55, 0.1, "", C.ink, { TextXAlignment: "Left", Font: "GothamBlack" }, 28);
  for (let i = 0; i < 6; i++) {
    const col = i % 2, row = Math.floor(i / 2);
    const b = t.button("Opcja" + (i + 1), win, 0.43 + col * 0.28, 0.31 + row * 0.165, 0.265, 0.145, "", C.white, C.ink, {}, 24);
    t.corner(b, 0.25);
    t.stroke(b, "#9adcd3", 2);
  }
  // pasek stanu na dole
  const bar = t.frame("Pasek", win, 0.025, 0.85, 0.95, 0.12, "#e9f6f8");
  t.corner(bar, 0.4);
  t.label("Status", bar, 0.03, 0.1, 0.72, 0.8, "", C.ink, { TextXAlignment: "Left" }, 22);
  t.label("Postep", bar, 0.76, 0.1, 0.21, 0.8, "", C.teal, { TextXAlignment: "Right", Font: "GothamBlack" }, 24);
  return t.gui("Zadanie", false, { modal: true, order: 30 });
}

function shopGui(): GuiDef {
  const t = new Tree("hss");
  t.frame("Tlo", null, 0, 0, 1, 1, "#03121a", { Active: true, BackgroundTransparency: 0.45 });
  const win = centerWindow(t, "Okno", null, 0.9, 0.84, 1.75, "#fffaf0");
  t.corner(win, 0.05);
  t.stroke(win, "#ffd479", 3);
  const head = t.frame("Naglowek", win, 0, 0, 1, 0.15, C.amber);
  t.corner(head, 0.3);
  t.gradient(head, [[0, "#ffb020"], [1, "#ff7a45"]]);
  t.label("SklepTytul", head, 0.03, 0.1, 0.55, 0.8, "🛒 SKLEPIK PERSONELU", C.white, { TextXAlignment: "Left", Font: "GothamBlack" }, 38);
  t.label("SklepKasa", head, 0.55, 0.15, 0.33, 0.7, "💰 0 zł", C.white, { TextXAlignment: "Right" }, 30);
  const x = t.button("ZamknijSklep", head, 0.91, 0.17, 0.065, 0.66, "✕", C.white, C.ink, {}, 30);
  t.corner(x, 0.5);
  t.aspect(x, 1);
  SHOP.forEach((it, i) => {
    const col = i % 3, row = Math.floor(i / 3);
    const cx = 0.03 + col * 0.32, cy = 0.19 + row * 0.4;
    const c = t.frame("Produkt" + (i + 1), win, cx, cy, 0.3, 0.37, C.white);
    t.corner(c, 0.1);
    t.stroke(c, "#ffe3a6", 2);
    t.label("ProduktNazwa" + (i + 1), c, 0.06, 0.06, 0.88, 0.24, it.nazwa, C.ink, { Font: "GothamBlack" }, 24);
    t.label("ProduktOpis" + (i + 1), c, 0.06, 0.31, 0.88, 0.28, it.opis, C.muted, { Font: "SourceSans" }, 18);
    const b = t.button("Kup_" + it.id, c, 0.12, 0.64, 0.76, 0.26, `Kup · ${it.cena} zł`, C.green, C.white, {}, 22);
    t.corner(b, 0.5);
  });
  return t.gui("Sklep", false, { modal: true, order: 30 });
}

function bookGui(): GuiDef {
  const t = new Tree("hsb");
  t.frame("Tlo", null, 0, 0, 1, 1, "#03121a", { Active: true, BackgroundTransparency: 0.45 });
  const win = centerWindow(t, "Okno", null, 0.92, 0.88, 1.7, C.white);
  t.corner(win, 0.05);
  t.stroke(win, "#bfe7e1", 3);
  const head = t.frame("Naglowek", win, 0, 0, 1, 0.13, C.navy);
  t.corner(head, 0.3);
  t.gradient(head, [[0, "#0b3954"], [1, "#12b5a6"]]);
  t.label("KsiazkaTytul", head, 0.03, 0.1, 0.7, 0.8, "📖 PODRĘCZNIK SZPITALA", C.white, { TextXAlignment: "Left", Font: "GothamBlack" }, 34);
  const x = t.button("ZamknijKsiazke", head, 0.92, 0.15, 0.06, 0.7, "✕", C.white, C.ink, {}, 30);
  t.corner(x, 0.5);
  t.aspect(x, 1);
  // tabela chorób
  const table = t.frame("Tabela", win, 0.025, 0.16, 0.62, 0.81, "#f4fbfa");
  t.corner(table, 0.04);
  ILLNESSES.forEach((il, i) => {
    const y = 0.01 + i * 0.11;
    const row = t.frame("Wiersz" + i, table, 0.01, y, 0.98, 0.1, i % 2 ? "#ffffff" : "#e8f6f4");
    t.corner(row, 0.25);
    t.label("Choroba" + i, row, 0.02, 0.05, 0.25, 0.9, (il.dzial === "C" ? "🦴 " : "🩺 ") + il.nazwa, C.ink, { TextXAlignment: "Left", Font: "GothamBlack" }, 18);
    t.label("Objawy" + i, row, 0.28, 0.05, 0.47, 0.9, il.objawy, C.muted, { TextXAlignment: "Left", Font: "SourceSans" }, 16);
    const tr = TREATMENTS.find(([k]) => k === il.leczenie)![1] + (il.lek ? ": " + il.lek : "");
    t.label("Leczenie" + i, row, 0.76, 0.05, 0.23, 0.9, tr, C.teal, { TextXAlignment: "Left" }, 16);
  });
  // ściąga zasad
  const side = t.frame("Zasady", win, 0.66, 0.16, 0.315, 0.81, "#0e2a3b");
  t.corner(side, 0.06);
  t.label("ZasadyTytul", side, 0.06, 0.02, 0.88, 0.08, "📌 ŚCIĄGA", "#7ff5e6", { Font: "GothamBlack" }, 24);
  // długie napisy z nowymi liniami wpisuje skrypt (statyczne napisy GUI są skracane do jednej linii)
  t.label("ZasadyTekst", side, 0.06, 0.11, 0.88, 0.87, "", "#e6fffb", { TextXAlignment: "Left", TextYAlignment: "Top", Font: "SourceSans" }, 18);
  return t.gui("Podrecznik", false, { modal: true, order: 30 });
}

const INFO_TEXT = "• Pager po lewej mówi, co robić.\n• Podejdź i naciśnij E (albo kliknij) przy świecącym sprzęcie.\n• Grasz sam/a? Personel NPC pomaga.\n• Zarabiasz złotówki i awansujesz!";
const RULES_TEXT =
  "📋 REJESTRACJA\n🦴 Chirurg: urazy - upadki, rany, skręcenia.\n🩺 Internista: wszystkie choroby.\n\n🌡 KOLOR PILNOŚCI\n🔴 temp. od 39° albo puls od 115\n🟡 temp. od 38° albo puls od 100\n🟢 cała reszta\n\n🔪 ZABIEGI\nNajpierw bezpieczeństwo i higiena, potem badanie, potem leczenie, na końcu opatrunek.\n\n🚑 KARETKA\nSłuchaj, gdzie jest poszkodowany, i jedź pod czerwony sygnał.";

// ---------------------------------------------------------------- skrypt

const luaStr = (s: string) => JSON.stringify(s);

function gameScripts(): [string, string] {
  const ill = ILLNESSES.map(
    (c) =>
      `{ nazwa = ${luaStr(c.nazwa)}, dzial = "${c.dzial}", skarga = ${luaStr(c.skarga)}, objawy = ${luaStr(c.objawy)}, wywiad = ${luaStr(c.wywiad)}, t1 = ${c.temp[0]}, t2 = ${c.temp[1]}, p1 = ${c.puls[0]}, p2 = ${c.puls[1]}, lecz = "${c.leczenie}", lek = ${c.lek ? luaStr(c.lek) : "nil"} }`,
  ).join(",\n  ");
  const spots = Object.entries(SPOTS)
    .map(([k, s]) => `${k} = { x = ${s.x}, z = ${s.z}, y = ${s.y ?? NPC_Y}, ry = ${s.ry ?? "nil"}, anim = ${s.anim ? luaStr(s.anim) : "nil"}, strefa = "${s.strefa}", via = ${s.via ? `{ x = ${s.via.x}, z = ${s.via.z} }` : "nil"}, nazwa = ${luaStr(s.nazwa)} }`)
    .join(",\n  ");
  const zones = Object.entries(ZONES)
    .map(([k, z]) => `["${k}"] = { rodzic = ${z.rodzic ? `"${z.rodzic}"` : "nil"}, drzwi = ${z.drzwi ? `{ x = ${z.drzwi.x}, z = ${z.drzwi.z} }` : "nil"} }`)
    .join(",\n  ");
  const procs = Object.entries(PROCEDURES)
    .map(([k, p]) => `${k} = { nazwa = ${luaStr(p.nazwa)}, kroki = { ${p.kroki.map(luaStr).join(", ")} } }`)
    .join(",\n  ");
  const roles = ROLES.map((r) => {
    const ub = Object.entries(r.ubranie).map(([s, v]) => `${s} = "${v}"`).join(", ");
    return `["${r.id}"] = { ikona = "${r.ikona}", kolor = "${r.kolor}", duze = ${luaStr(r.id.toUpperCase())}, ubranie = { ${ub} } }`;
  }).join(",\n  ");
  const calls = CALLS.map((c) => `{ miejsce = ${luaStr(c.miejsce)}, x = ${c.x}, z = ${c.z}, tekst = ${luaStr(c.tekst)}, choroba = ${c.choroba + 1} }`).join(",\n  ");
  // dane w osobnym skrypcie (jeden skrypt może mieć najwyżej 50 000 znaków); skrypty dzielą zmienne globalne
  const data = `-- 🏥 Szpital Puls: dane gry (choroby, miejsca, role, zabiegi). Logika jest w skrypcie "Szpital".
SZPITAL = {}
SZPITAL.CH = {
  ${ill}
}
SZPITAL.M = {
  ${spots}
}
SZPITAL.STREFY = {
  ${zones}
}
SZPITAL.ZABIEGI = {
  ${procs}
}
SZPITAL.ROLE = {
  ${roles}
}
SZPITAL.WEZWANIA = {
  ${calls}
}
SZPITAL.LECZENIA = { ${TREATMENTS.map(([k, n]) => `{ "${k}", ${luaStr(n)} }`).join(", ")} }
SZPITAL.LEKI = { ${MEDS.map(luaStr).join(", ")} }
SZPITAL.PLYNY = { ${FLUIDS.map(luaStr).join(", ")} }
SZPITAL.RANGI = { ${RANKS.map(([x, n]) => `{ ${x}, ${luaStr(n)} }`).join(", ")} }
SZPITAL.SKLEP = { ${SHOP.map((s) => `{ id = "${s.id}", nazwa = ${luaStr(s.nazwa)}, cena = ${s.cena} }`).join(", ")} }
-- imię pasuje do wyglądu pacjenta: PLEC[nr] odpowiada kolejności PATIENT_LOOKS
SZPITAL.PLEC = { "K", "M", "M", "S", "M", "K", "M", "K", "M", "K" }
SZPITAL.IMIONA = { K = { "Ola", "Zosia", "Lena", "Maja", "Hania", "Julka", "Nina" }, M = { "Kuba", "Antek", "Franek", "Staś", "Tymek", "Igor", "Pan Józek", "Pan Marek" }, S = { "Pani Ela", "Pani Halina", "Pani Krysia" } }
SZPITAL.INFO = ${luaStr(INFO_TEXT)}
SZPITAL.ZASADY = ${luaStr(RULES_TEXT)}
`;
  return [data, `-- 🏥 Szpital Puls: role, pacjenci NPC i gracze, zadania, karetka, pensja i rangi (dane: skrypt "Szpital dane").
local D = SZPITAL
local CH, M, STREFY, ZABIEGI, ROLE, WEZWANIA = D.CH, D.M, D.STREFY, D.ZABIEGI, D.ROLE, D.WEZWANIA
local LECZENIA, LEKI, PLYNY, RANGI, SKLEP, IMIONA = D.LECZENIA, D.LEKI, D.PLYNY, D.RANGI, D.SKLEP, D.IMIONA
local NPC_Y = ${NPC_Y}
local SZYBKO = 9            -- prędkość chodzenia pacjentów NPC
local MAX_NPC = 10          -- tyle jest NPC-pacjentów w puli
-- po ilu sekundach personel NPC zrobi zadanie, gdy nikt nie gra tą rolą (i gdy gracz z rolą długo nie przychodzi)
local AUTO = { rejestracja = 6, pomiary = 10, diagnoza = 16, apteka = 8, kroplowka = 10, operacja = 18, telefon = 5 }
local AUTO_MAX = 90
-- pensja (zł) i doświadczenie za zadania
local PLACA = { rejestracja = { 8, 5 }, pomiary = { 10, 6 }, diagnoza = { 25, 15 }, zabieg = { 20, 12 }, operacja = { 60, 35 }, apteka = { 10, 6 }, kroplowka = { 12, 8 }, telefon = { 8, 5 }, karetka = { 40, 25 }, wizyta = { 15, 10 } }

local G = {}              -- gracze
local pacjenci = {}       -- aktywni pacjenci
local npcWolny = {}
for i = 1, MAX_NPC do npcWolny[i] = true end
local nrKarty = 100
local oceny = {}
local wyleczeni = 0
local wezwanie = { stan = "brak", od = 0, nastepne = 40 }

-- ---------------------------------------------------------------- narzędzia GUI
local napisy = {}
local function txt(p, gui, el, t)
  local k = p .. "|" .. gui .. "|" .. el
  if napisy[k] ~= t then
    napisy[k] = t
    setGuiText(p, gui, el, t)
  end
end
local elementy = {}
local function E(p, gui, name)
  local k = p .. "|" .. gui .. "|" .. name
  local e = elementy[k]
  if not e then
    e = PlayerGui(p)[gui]:FindFirstChild(name, true)
    elementy[k] = e
  end
  return e
end
local cechy = {}
-- ustaw właściwość elementu GUI (klucz = tekst do porównania, żeby nie wysyłać tego samego)
local function cecha(p, gui, name, prop, value, klucz)
  local k = p .. "|" .. gui .. "|" .. name .. "|" .. prop
  local v = klucz or tostring(value)
  if cechy[k] == v then return end
  cechy[k] = v
  local e = E(p, gui, name)
  if e then e[prop] = value end
end

local function rola(p) return G[p] and G[p].rola end
local function ktosJest(r)
  for _, p in ipairs(getPlayers()) do if rola(p) == r then return true end end
  return false
end

local toastDo = {}
local function toast(p, t, sek)
  txt(p, "Hud", "PowiadomienieTekst", t)
  cecha(p, "Hud", "Powiadomienie", "Visible", true)
  toastDo[p] = time() + (sek or 4)
end

local function ranga(xp)
  local nr, nazwa = 1, RANGI[1][2]
  for i, r in ipairs(RANGI) do if xp >= r[1] then nr, nazwa = i, r[2] end end
  return nr, nazwa
end

-- ---------------------------------------------------------------- pieniądze i postęp
local function zapisz(p)
  local g = G[p]
  saveData(p, "kasa", g.kasa)
  saveData(p, "xp", g.xp)
  saveData(p, "leczeni", g.leczeni)
  saveData(p, "diagnozy", g.diagnozy)
end

local function karta(p)
  local g = G[p]
  if not g then return end
  local nr, nazwa = ranga(g.xp)
  local nast = RANGI[nr + 1]
  txt(p, "Hud", "Ranga", "⭐ " .. nazwa .. (nast and "" or " (najwyższa!)"))
  txt(p, "Hud", "Xp", g.xp .. " XP")
  local f = 1
  if nast then f = (g.xp - RANGI[nr][1]) / (nast[1] - RANGI[nr][1]) end
  f = clamp(f, 0.04, 1)
  cecha(p, "Hud", "XpPasek", "Size", UDim2.new(f, 0, 1, 0), string.format("%.3f", f))
  txt(p, "Hud", "Kasa", "💰 " .. formatNumber(g.kasa) .. " zł")
  txt(p, "Sklep", "SklepKasa", "💰 " .. formatNumber(g.kasa) .. " zł")
  txt(p, "Role", "Postep", "⭐ " .. nazwa .. "\\n💰 " .. formatNumber(g.kasa) .. " zł  ·  ✅ " .. g.leczeni .. " wyleczonych")
end

local function zaplac(p, co, mnoznik, opis)
  local g = G[p]
  if not g then return end
  local stawka = PLACA[co]
  local m = (mnoznik or 1) * (1 + 0.1 * (ranga(g.xp) - 1))
  if g.kupione.identyfikator then m = m * 1.25 end
  if co == "karetka" and g.kupione.syrena then m = m * 1.5 end
  local zl = math.floor(stawka[1] * m + 0.5)
  local xp = math.floor(stawka[2] * (mnoznik or 1) + 0.5)
  local przed = ranga(g.xp)
  g.kasa = g.kasa + zl
  g.xp = g.xp + xp
  addScore(p, xp)
  playSound(p, "kasa")
  toast(p, "✅ " .. (opis or "Zrobione!") .. "  +" .. zl .. " zł  +" .. xp .. " XP")
  awardBadge(p, "Pierwszy dyżur")
  local po, nazwa = ranga(g.xp)
  if po > przed then
    say("🎉 " .. playerName(p) .. " awansuje: " .. nazwa .. "!")
    playSound(p, "awans")
    if po >= 5 then awardBadge(p, "Ordynator") end
  end
  zapisz(p)
  karta(p)
end

-- ---------------------------------------------------------------- pacjenci: chodzenie
local function zajete(klucz)
  for _, r in ipairs(pacjenci) do if r.miejsce == klucz then return true end end
  return false
end
local function wolne(prefiks, ile)
  for i = 1, ile do if not zajete(prefiks .. i) then return prefiks .. i end end
  return nil
end

local function przodkowie(s)
  local t = {}
  while s do t[#t + 1] = s s = STREFY[s].rodzic end
  return t
end

-- trasa przez drzwi stref: z pokoju na korytarz, korytarzem do drzwi celu, do celu
local function trasa(a, b)
  local pa, pb = przodkowie(M[a].strefa), przodkowie(M[b].strefa)
  local wspolna = nil
  for _, s in ipairs(pa) do if contains(pb, s) then wspolna = s break end end
  local pts = {}
  if M[a].via then pts[#pts + 1] = M[a].via end
  for _, s in ipairs(pa) do
    if s == wspolna then break end
    pts[#pts + 1] = STREFY[s].drzwi
  end
  local dol = {}
  for _, s in ipairs(pb) do
    if s == wspolna then break end
    table.insert(dol, 1, STREFY[s].drzwi)
  end
  for _, d in ipairs(dol) do pts[#pts + 1] = d end
  if M[b].via then pts[#pts + 1] = M[b].via end
  pts[#pts + 1] = M[b]
  return pts
end

local function etykieta(r)
  if not r.npc then return end
  local ikony = { kolejka = "📋", poczekalnia = "🪑", czeka = "🪑", gabinet = "🩺", apteka = "💊", oddzial = "🛏", kroplowka = "💧", operacja = "🔪", regeneracja = "😴", wypis = "😊", idzie = "🚶" }
  local t = (ikony[r.stan] or "🤒") .. " " .. r.imie
  if r.kolor then t = r.kolor .. " " .. t end
  if r.stan == "kroplowka" then
    local f = clamp((time() - r.od) / 15, 0, 1)
    local n = math.floor(f * 6)
    t = "💧 " .. r.imie .. " " .. string.rep("▮", n) .. string.rep("▯", 6 - n)
  elseif r.stan == "wypis" then
    t = "😊 " .. r.imie .. " " .. string.rep("⭐", r.gwiazdki or 5)
  end
  setLabel(r.npc, t)
end

local function idz(r, b, potem)
  local a = r.miejsce
  r.miejsce = b
  r.przybyl = false
  if r.gracz then
    if potem then r.poPrzyjsciu = potem end
    return
  end
  local pts = trasa(a, b)
  local x, _, z = getPosition(r.npc)
  r.ruch = (r.ruch or 0) + 1
  local moj = r.ruch
  npcAnimation(r.npc, "")
  local t = 0
  for _, pt in ipairs(pts) do
    local px, pz = pt.x, pt.z
    local py = NPC_Y
    if pt == M[b] then py = M[b].y end
    local d = math.sqrt((px - x) ^ 2 + (pz - z) ^ 2)
    after(t, function()
      if r.ruch == moj and r.aktywny then npcWalk(r.npc, px, py, pz, SZYBKO) end
    end)
    t = t + d / SZYBKO
    x, z = px, pz
  end
  after(t + 0.05, function()
    if r.ruch ~= moj or not r.aktywny then return end
    local m = M[b]
    if m.ry then setRotation(r.npc, m.ry) end
    if m.anim then npcAnimation(r.npc, m.anim) end
    r.przybyl = true
    r.od = time()
    if potem then potem() end
    etykieta(r)
  end)
end

local function ustaw(r, stan)
  r.stan = stan
  r.od = time()
  r.zajety = nil
  etykieta(r)
end

-- ---------------------------------------------------------------- pacjenci: przebieg wizyty
local function nowyPacjent(ch, opcje)
  nrKarty = nrKarty + 1
  local c = CH[ch]
  local r = {
    id = nrKarty, ch = ch, imie = opcje.imie or choice(IMIONA[D.PLEC[opcje.npcNr] or "M"]), aktywny = true, bledy = 0, start = time(), od = time(),
    temp = round(c.t1 + math.random() * (c.t2 - c.t1), 1), puls = math.random(c.p1, c.p2),
    cisn = math.random(105, 135) .. "/" .. math.random(65, 88), stan = "nowy", przybyl = false,
    gracz = opcje.gracz, npc = opcje.npc, npcNr = opcje.npcNr, sor = opcje.sor, miejsce = opcje.miejsce,
  }
  pacjenci[#pacjenci + 1] = r
  return r
end

local function kolorPilnosci(r)
  if r.temp >= 39 or r.puls >= 115 then return "🔴" end
  if r.temp >= 38 or r.puls >= 100 then return "🟡" end
  return "🟢"
end

local function usun(r)
  r.aktywny = false
  for i, x in ipairs(pacjenci) do if x == r then table.remove(pacjenci, i) break end end
  if r.npc then
    npcAnimation(r.npc, "")
    setLabel(r.npc, "")
    setTransparency(r.npc, 1)
    setPosition(r.npc, 0, -40, 70)
    npcWolny[r.npcNr] = true
  end
end

local hudWszystkich

local function wypisz(r)
  local czekal = time() - r.start
  r.gwiazdki = clamp(5 - math.floor(czekal / 150) - r.bledy, 1, 5)
  table.insert(oceny, 1, r.gwiazdki)
  if #oceny > 12 then table.remove(oceny) end
  wyleczeni = wyleczeni + 1
  ustaw(r, "wypis")
  for p, g in pairs(G) do
    if r.pomocnicy and r.pomocnicy[p] then
      g.leczeni = g.leczeni + 1
      saveData(p, "leczeni", g.leczeni)
    end
  end
  if r.gracz then
    local p = r.gracz
    local g = G[p]
    if g then
      zaplac(p, "wizyta", 1, "Jesteś zdrowy/a! Ocena szpitala: " .. string.rep("⭐", r.gwiazdki))
      awardBadge(p, "Dzielny pacjent")
      g.pac = nil
      after(3, function() if G[p] and rola(p) == "Pacjent" and not G[p].pac then showGui(p, "Role") end end)
    end
    usun(r)
  else
    playSound("", "wypis")
    idz(r, "POZA", function() usun(r) end)
  end
  hudWszystkich()
end

local function doGabinetu(r)
  -- chirurg: gabinety 3-4, internista: 1-2
  local od = r.dzial == "C" and 3 or 1
  for k = od, od + 1 do
    if not zajete("G" .. k) then
      ustaw(r, "gabinet")
      r.przybyl = false
      idz(r, "G" .. k)
      if r.gracz then tell(r.gracz, "📣 Zapraszamy do: Gabinet " .. k .. " (niebieska linia na podłodze)") end
      return true
    end
  end
  return false
end

local function poRejestracji(r, dzial)
  r.dzial = dzial
  local w = wolne("W", 8)
  ustaw(r, "poczekalnia")
  if w then idz(r, w) else r.czekaNaMiejsce = "W" end
  if r.gracz then tell(r.gracz, "🪑 Usiądź w poczekalni i poczekaj na pomiary.") end
end

local function poPomiarach(r)
  r.kolor = kolorPilnosci(r)
  ustaw(r, "czeka")
end

local function leczenieStart(r)
  local c = CH[r.ch]
  if c.lecz == "apteka" then
    r.lek = c.lek
    local a = wolne("A", 3)
    ustaw(r, "apteka")
    if a then idz(r, a) else r.czekaNaMiejsce = "A" end
    if r.gracz then tell(r.gracz, "💊 Odbierz lek w okienku apteki (korytarz, lewo).") end
  elseif c.lecz == "kroplowka" then
    local l = wolne("L", 4)
    ustaw(r, "oddzial")
    if l then idz(r, l) else r.czekaNaMiejsce = "L" end
    if r.gracz then tell(r.gracz, "🛏 Idź na oddział (zielona linia) - dostaniesz kroplówkę.") end
  elseif c.lecz == "operacja" then
    ustaw(r, "operacja")
    if not zajete("OR") then idz(r, "OR") else r.czekaNaMiejsce = "OR" end
    if r.gracz then tell(r.gracz, "🔪 Idź do sali operacyjnej (fioletowa linia). Nie bój się!") end
  else
    wypisz(r)
  end
end

local function pomocnik(r, p) r.pomocnicy = r.pomocnicy or {} r.pomocnicy[p] = true end

-- ---------------------------------------------------------------- okno zadania
local function okno(p, o)
  local g = G[p]
  g.ctx = o
  txt(p, "Zadanie", "Tytul", o.tytul)
  txt(p, "Zadanie", "Podtytul", o.podtytul or "")
  txt(p, "Zadanie", "KartaTekst", o.karta or "")
  txt(p, "Zadanie", "Temp", o.temp or "--")
  txt(p, "Zadanie", "Puls", o.puls or "--")
  txt(p, "Zadanie", "Cisn", o.cisn or "--")
  txt(p, "Zadanie", "Pytanie", o.pytanie or "")
  txt(p, "Zadanie", "Status", o.status or "")
  txt(p, "Zadanie", "Postep", o.postep or "")
  for i = 1, 6 do
    local t = o.opcje[i]
    cecha(p, "Zadanie", "Opcja" .. i, "Visible", t ~= nil)
    cecha(p, "Zadanie", "Opcja" .. i, "BackgroundColor3", "#ffffff")
    cecha(p, "Zadanie", "Opcja" .. i, "TextColor3", "#0b2233")
    if t then txt(p, "Zadanie", "Opcja" .. i, t) end
  end
  showGui(p, "Zadanie")
end

local function status(p, t) txt(p, "Zadanie", "Status", t) end
local function kolorOpcji(p, i, bg, fg)
  cecha(p, "Zadanie", "Opcja" .. i, "BackgroundColor3", bg)
  cecha(p, "Zadanie", "Opcja" .. i, "TextColor3", fg or "#ffffff")
end

local function zamknij(p)
  local g = G[p]
  if g and g.ctx and g.ctx.r and g.ctx.r.zajety == p then g.ctx.r.zajety = nil end
  if g then g.ctx = nil end
  hideGui(p, "Zadanie")
end

local function opisKarty(r, pelna)
  local c = CH[r.ch]
  local t = "👤 " .. r.imie .. "   ·   karta nr " .. r.id .. "\\n💬 „" .. c.skarga .. "”"
  if pelna then
    t = t .. "\\n\\n🔎 Objawy: " .. c.objawy .. "\\n📝 Wywiad: " .. c.wywiad
  end
  return t
end

local function pomiaryKarty(r, o)
  if r.kolor then
    o.temp = string.format("%.1f", r.temp)
    o.puls = tostring(r.puls)
    o.cisn = r.cisn
  end
  return o
end

-- tasowanie, które na pewno zmienia kolejność
local function pomieszane(n)
  local t = {}
  for i = 1, n do t[i] = i end
  repeat shuffle(t) local ok = false for i = 1, n do if t[i] ~= i then ok = true end end until ok
  return t
end

local function krokiPostep(c)
  local s = ""
  for i = 1, #c.kroki do s = s .. (i < c.nr and "●" or "○") end
  return s
end

-- zabieg krok po kroku (gips, bandaż, szycie, operacja, pierwsza pomoc)
local function sekwencja(p, r, typ, tytul, koniec, maxBledow)
  local z = ZABIEGI[typ]
  local kol = pomieszane(#z.kroki)
  local opcje = {}
  for i, k in ipairs(kol) do opcje[i] = z.kroki[k] end
  local c = { typ = "sekwencja", r = r, kroki = z.kroki, kol = kol, nr = 1, bledy = 0, zrobione = {}, koniec = koniec, max = maxBledow, zabieg = typ }
  okno(p, pomiaryKarty(r, {
    tytul = tytul, podtytul = z.nazwa .. " · " .. r.imie, karta = opisKarty(r, true),
    pytanie = "Kliknij kroki w dobrej kolejności:", opcje = opcje, status = "Pomyśl, co robi się najpierw.", postep = krokiPostep(c),
  }))
  G[p].ctx = c
end

local function otworzRejestracje(p, r)
  r.zajety = p
  okno(p, { tytul = "📋 Rejestracja", podtytul = "Lada recepcji · kolejka: " .. (#pacjenci), r = r, typ = "rejestracja",
    karta = opisKarty(r, false) .. "\\n\\n🦴 Chirurg leczy urazy: upadki, rany, skręcenia.\\n🩺 Internista leczy wszystkie choroby.",
    pytanie = "Do którego lekarza skierujesz pacjenta?", opcje = { "🩺 Internista", "🦴 Chirurg" }, status = "Posłuchaj, co mówi pacjent." })
end

local function otworzPomiary(p, r)
  r.zajety = p
  r.zmierzone = {}
  okno(p, { tytul = "🌡 Pomiary", podtytul = "Punkt pomiarów · " .. r.imie, r = r, typ = "pomiary",
    karta = opisKarty(r, false) .. "\\n\\n📌 Kolor pilności:\\n🔴 temp. od 39° albo puls od 115\\n🟡 temp. od 38° albo puls od 100\\n🟢 cała reszta",
    pytanie = "Zmierz wszystko, potem wybierz kolor:", opcje = { "🌡 Zmierz temperaturę", "❤ Zmierz puls", "🩸 Zmierz ciśnienie" }, status = "Zrób trzy pomiary." })
end

local function opcjeDiagnozy(r)
  local c = CH[r.ch]
  local inne = {}
  for i, x in ipairs(CH) do if i ~= r.ch then inne[#inne + 1] = i end end
  shuffle(inne)
  -- najpierw choroby z tego samego działu (trudniej, ale wciąż uczciwie)
  table.sort(inne, function(a, b)
    local sa, sb = CH[a].dzial == c.dzial and 0 or 1, CH[b].dzial == c.dzial and 0 or 1
    if sa ~= sb then return sa < sb end
    return a < b
  end)
  local lista = { r.ch, inne[1], inne[2], inne[3] }
  shuffle(lista)
  return lista
end

local function otworzDiagnoze(p, r)
  r.zajety = p
  local lista = opcjeDiagnozy(r)
  local opcje = {}
  for i, k in ipairs(lista) do opcje[i] = CH[k].nazwa end
  local karta = opisKarty(r, true)
  if G[p].kupione.atlas then karta = karta .. "\\n\\n📘 Atlas: szukaj choroby, która ma „" .. string.match(CH[r.ch].objawy, "^[^,]+") .. "”." end
  okno(p, pomiaryKarty(r, { tytul = "🩺 Diagnoza", podtytul = M[r.miejsce].nazwa .. " · " .. r.imie, r = r, typ = "diagnoza", lista = lista,
    karta = karta, pytanie = "Co dolega pacjentowi?", opcje = opcje, status = "Porównaj objawy z podręcznikiem (📖).", postep = "1 / 2" }))
end

local function otworzLeczenie(p, r)
  local opcje = {}
  for i, l in ipairs(LECZENIA) do opcje[i] = l[2] end
  okno(p, pomiaryKarty(r, { tytul = "🩺 Leczenie", podtytul = CH[r.ch].nazwa .. " · " .. r.imie, r = r, typ = "leczenie",
    karta = opisKarty(r, true) .. "\\n\\n✅ Rozpoznanie: " .. CH[r.ch].nazwa, pytanie = "Jak wyleczysz pacjenta?", opcje = opcje, status = "Wybierz leczenie.", postep = "2 / 2" }))
end

local function otworzApteke(p, r)
  r.zajety = p
  local opcje = {}
  for i, l in ipairs(LEKI) do opcje[i] = "💊 " .. l end
  okno(p, { tytul = "💊 Apteka", podtytul = "Okienko apteki · " .. r.imie, r = r, typ = "apteka",
    karta = "👤 " .. r.imie .. "\\n\\n📝 RECEPTA\\n" .. r.lek .. "\\n\\n✍ podpis: lekarz Szpitala Puls", pytanie = "Który lek wydasz?", opcje = opcje, status = "Przeczytaj receptę." })
end

local function otworzKroplowke(p, r)
  r.zajety = p
  local opcje = {}
  local kol = pomieszane(#PLYNY)
  for i, k in ipairs(kol) do opcje[i] = PLYNY[k] end
  okno(p, pomiaryKarty(r, { tytul = "💧 Kroplówka", podtytul = M[r.miejsce].nazwa .. " · " .. r.imie, r = r, typ = "kroplowka", kol = kol,
    karta = opisKarty(r, true), pytanie = "Co podłączysz do kroplówki?", opcje = opcje, status = "Do żyły podaje się tylko specjalny płyn." }))
end

local function otworzTelefon(p)
  local w = WEZWANIA[wezwanie.nr]
  local lista = { wezwanie.nr }
  local inne = {}
  for i = 1, #WEZWANIA do if i ~= wezwanie.nr then inne[#inne + 1] = i end end
  shuffle(inne)
  lista[2], lista[3] = inne[1], inne[2]
  shuffle(lista)
  local opcje = {}
  for i, k in ipairs(lista) do opcje[i] = "📍 " .. WEZWANIA[k].miejsce end
  okno(p, { tytul = "📞 Telefon alarmowy", podtytul = "Dzwoni ktoś z miasta", typ = "telefon", lista = lista,
    karta = "📞 „" .. w.tekst .. "”", pytanie = "Gdzie wysłać karetkę?", opcje = opcje, status = "Słuchaj uważnie, gdzie to się stało." })
end

-- ---------------------------------------------------------------- akcje zadań
local function zarejestruj(r, p)
  if p then zaplac(p, "rejestracja", 1, "Pacjent zarejestrowany") pomocnik(r, p) end
  poRejestracji(r, CH[r.ch].dzial)
  -- kolejka przesuwa się do przodu
  for i = 2, 4 do
    for _, x in ipairs(pacjenci) do
      if x.miejsce == "Q" .. i and x.stan == "kolejka" and not zajete("Q" .. (i - 1)) then idz(x, "Q" .. (i - 1)) end
    end
  end
end

local function zbadany(r) poPomiarach(r) end

local function wyslijKaretke()
  wezwanie.stan = "jedz"
  wezwanie.od = time()
  local w = WEZWANIA[wezwanie.nr]
  setTransparency("Poszkodowany", 0)
  setPosition("Poszkodowany", w.x, NPC_Y, w.z)
  npcAnimation("Poszkodowany", "Machanie")
  setLabel("Poszkodowany", "🆘 Pomocy!")
  setPosition("Sygnał", w.x, 30, w.z)
  playSound("", "syrena")
  for _, p in ipairs(getPlayers()) do
    if rola(p) == "Ratownik" then toast(p, "🚑 Wezwanie: " .. w.miejsce .. "! Jedź pod czerwony sygnał.", 6) end
  end
end

local function koniecWezwania()
  wezwanie.stan = "brak"
  wezwanie.nastepne = time() + math.random(35, 55)
  setTransparency("Poszkodowany", 1)
  setPosition("Poszkodowany", 0, -40, 120)
  setLabel("Poszkodowany", "")
  setPosition("Sygnał", 0, -60, 0)
  -- pusta karetka wraca sama pod SOR
  local ktos = false
  for _, p in ipairs(getPlayers()) do if getSeat(p) == "Fotel kierowcy karetki" then ktos = true end end
  if not ktos then resetVehicle("Fotel kierowcy karetki") end
end

local function wybor(p, i)
  local g = G[p]
  local c = g.ctx
  if not c then return end
  local r = c.r
  if c.typ == "rejestracja" then
    local dz = i == 1 and "I" or "C"
    if dz ~= CH[r.ch].dzial then
      playSound(p, "blad")
      kolorOpcji(p, i, "#ff5a5f")
      status(p, "🤔 Hmm, to chyba nie ten lekarz. Uraz czy choroba?")
      return
    end
    zamknij(p)
    zarejestruj(r, p)
  elseif c.typ == "pomiary" then
    if i <= 3 then
      r.zmierzone[i] = true
      kolorOpcji(p, i, "#22c55e")
      if i == 1 then txt(p, "Zadanie", "Temp", string.format("%.1f", r.temp)) end
      if i == 2 then txt(p, "Zadanie", "Puls", tostring(r.puls)) end
      if i == 3 then txt(p, "Zadanie", "Cisn", r.cisn) end
      playSound(p, "pik")
      if r.zmierzone[1] and r.zmierzone[2] and r.zmierzone[3] then
        for k, t in ipairs({ "🟢 Zielony", "🟡 Żółty", "🔴 Czerwony" }) do
          cecha(p, "Zadanie", "Opcja" .. (k + 3), "Visible", true)
          cecha(p, "Zadanie", "Opcja" .. (k + 3), "BackgroundColor3", "#ffffff")
          cecha(p, "Zadanie", "Opcja" .. (k + 3), "TextColor3", "#0b2233")
          txt(p, "Zadanie", "Opcja" .. (k + 3), t)
        end
        txt(p, "Zadanie", "Pytanie", "Jaki kolor pilności?")
        status(p, "Sprawdź zasadę na karcie i wybierz kolor.")
      end
    elseif r.zmierzone[1] and r.zmierzone[2] and r.zmierzone[3] then
      local kolory = { "🟢", "🟡", "🔴" }
      if kolory[i - 3] ~= kolorPilnosci(r) then
        playSound(p, "blad")
        kolorOpcji(p, i, "#ff5a5f")
        status(p, "❌ Spójrz jeszcze raz na temperaturę i puls.")
        return
      end
      zamknij(p)
      pomocnik(r, p)
      zaplac(p, "pomiary", rola(p) == "Pielęgniarka" and 1 or 0.6, "Pomiary gotowe: " .. kolorPilnosci(r))
      zbadany(r)
    end
  elseif c.typ == "diagnoza" then
    if c.lista[i] ~= r.ch then
      r.bledy = r.bledy + 1
      playSound(p, "blad")
      kolorOpcji(p, i, "#ff5a5f")
      status(p, "❌ To nie pasuje do objawów. Zajrzyj do podręcznika 📖.")
      return
    end
    playSound(p, "dobrze")
    c.trafna = r.bledy == 0
    otworzLeczenie(p, r)
    G[p].ctx.trafna = c.trafna
  elseif c.typ == "leczenie" then
    local klucz = LECZENIA[i][1]
    if klucz ~= CH[r.ch].lecz then
      r.bledy = r.bledy + 1
      playSound(p, "blad")
      kolorOpcji(p, i, "#ff5a5f")
      status(p, "❌ To leczenie nie pomoże przy tej chorobie.")
      return
    end
    pomocnik(r, p)
    g.diagnozy = g.diagnozy + 1
    if g.diagnozy >= 10 then awardBadge(p, "Trafna diagnoza") end
    zaplac(p, "diagnoza", c.trafna and 1 or 0.6, "Diagnoza: " .. CH[r.ch].nazwa)
    if klucz == "gips" or klucz == "bandaz" or klucz == "szycie" then
      sekwencja(p, r, klucz, "🩹 Zabieg", function(bledy)
        zaplac(p, "zabieg", bledy == 0 and 1 or 0.7, ZABIEGI[klucz].nazwa .. " - gotowe!")
        wypisz(r)
      end)
    else
      zamknij(p)
      leczenieStart(r)
    end
  elseif c.typ == "sekwencja" then
    if c.zrobione[i] then return end
    local krok = c.kol[i]
    if krok == c.nr then
      c.zrobione[i] = true
      c.nr = c.nr + 1
      kolorOpcji(p, i, "#22c55e")
      playSound(p, "pik")
      txt(p, "Zadanie", "Postep", krokiPostep(c))
      status(p, c.zabieg == "operacja" and ("👍 Dobrze! Puls pacjenta: " .. (78 + c.bledy * 14) .. ". Co dalej?") or "👍 Dobrze! Co dalej?")
      if c.nr > #c.kroki then
        local koniec = c.koniec
        zamknij(p)
        koniec(c.bledy)
      end
    else
      c.bledy = c.bledy + 1
      playSound(p, "blad")
      kolorOpcji(p, i, "#ff5a5f")
      after(0.6, function() if G[p] and G[p].ctx == c and not c.zrobione[i] then kolorOpcji(p, i, "#ffffff", "#0b2233") end end)
      if c.max and c.bledy >= c.max then
        status(p, "⚠ Puls skacze! Spokojnie - zaczynamy od nowa.")
        playSound(p, "alarm")
        after(1.2, function()
          if G[p] and G[p].ctx == c then sekwencja(p, r, c.zabieg, "🔪 Operacja", c.koniec, c.max) end
        end)
      else
        status(p, "🤔 To jeszcze nie teraz. Co robi się wcześniej?")
      end
    end
  elseif c.typ == "apteka" then
    if LEKI[i] ~= r.lek then
      playSound(p, "blad")
      kolorOpcji(p, i, "#ff5a5f")
      status(p, "❌ To nie ten lek! Przeczytaj receptę jeszcze raz.")
      return
    end
    zamknij(p)
    pomocnik(r, p)
    zaplac(p, "apteka", rola(p) == "Pielęgniarka" and 1 or 0.6, "Wydano: " .. r.lek)
    wypisz(r)
  elseif c.typ == "kroplowka" then
    if c.kol[i] ~= 1 then
      playSound(p, "blad")
      kolorOpcji(p, i, "#ff5a5f")
      status(p, "❌ Tego nie wolno podawać do żyły!")
      return
    end
    zamknij(p)
    pomocnik(r, p)
    zaplac(p, "kroplowka", rola(p) == "Pielęgniarka" and 1 or 0.6, "Kroplówka podłączona")
    ustaw(r, "kroplowka")
  elseif c.typ == "telefon" then
    if c.lista[i] ~= wezwanie.nr then
      playSound(p, "blad")
      kolorOpcji(p, i, "#ff5a5f")
      status(p, "📞 „Nie, nie tam! Proszę słuchać!”")
      return
    end
    zamknij(p)
    zaplac(p, "telefon", 1, "Karetka wysłana: " .. WEZWANIA[wezwanie.nr].miejsce)
    wyslijKaretke()
  end
  hudWszystkich()
end

-- ---------------------------------------------------------------- automatyczny personel
local function autoPersonel()
  local t = time()
  for _, r in ipairs(pacjenci) do
    if r.aktywny and r.przybyl and not r.zajety then
      local czeka = t - r.od
      if r.stan == "kolejka" and r.miejsce == "Q1" then
        if czeka > (ktosJest("Recepcjonista") and AUTO_MAX or AUTO.rejestracja) then zarejestruj(r, nil) end
      elseif r.stan == "poczekalnia" and string.sub(r.miejsce, 1, 1) == "W" then
        if czeka > (ktosJest("Pielęgniarka") and AUTO_MAX or AUTO.pomiary) then zbadany(r) end
      elseif r.stan == "gabinet" then
        if czeka > (ktosJest("Lekarz") and AUTO_MAX or AUTO.diagnoza) then
          local c = CH[r.ch]
          if r.npc then setLabel(r.npc, "🩺 Dr Nowak bada: " .. r.imie) end
          leczenieStart(r)
        end
      elseif r.stan == "apteka" and r.miejsce == "A1" then
        if czeka > (ktosJest("Pielęgniarka") and AUTO_MAX or AUTO.apteka) then wypisz(r) end
      elseif r.stan == "oddzial" and string.sub(r.miejsce, 1, 1) == "L" then
        if czeka > (ktosJest("Pielęgniarka") and AUTO_MAX or AUTO.kroplowka) then ustaw(r, "kroplowka") end
      elseif r.stan == "operacja" and r.miejsce == "OR" then
        if czeka > (ktosJest("Lekarz") and AUTO_MAX or AUTO.operacja) then ustaw(r, "regeneracja") end
      end
    end
    -- kroplówka i odpoczynek po operacji kończą się same
    if r.aktywny and r.przybyl and (r.stan == "kroplowka" and t - r.od >= 15 or r.stan == "regeneracja" and t - r.od >= 12) then
      if r.stan == "regeneracja" and r.miejsce == "OR" then
        local l = wolne("L", 4)
        if l then
          r.stan = "regeneracja"
          idz(r, l, function() r.od = time() - 4 end)
        elseif t - r.od >= 30 then wypisz(r) end
      else
        wypisz(r)
      end
    elseif r.aktywny and r.stan == "kroplowka" then
      etykieta(r)
    end
  end
  -- przydział gabinetów: najpierw czerwoni, potem żółci, potem najdłużej czekający
  local czekajacy = {}
  for _, r in ipairs(pacjenci) do if r.aktywny and r.stan == "czeka" then czekajacy[#czekajacy + 1] = r end end
  local waga = { ["🔴"] = 0, ["🟡"] = 1, ["🟢"] = 2 }
  table.sort(czekajacy, function(a, b)
    local wa, wb = waga[a.kolor] or 2, waga[b.kolor] or 2
    if wa ~= wb then return wa < wb end
    return a.id < b.id
  end)
  for _, r in ipairs(czekajacy) do doGabinetu(r) end
  -- pacjenci czekający na wolne łóżko / okienko / salę
  for _, r in ipairs(pacjenci) do
    if r.aktywny and r.czekaNaMiejsce then
      local ile = { A = 3, L = 4, W = 8 }
      local cel = nil
      if r.czekaNaMiejsce == "OR" then
        if not zajete("OR") then cel = "OR" end
      else
        cel = wolne(r.czekaNaMiejsce, ile[r.czekaNaMiejsce])
      end
      if cel then r.czekaNaMiejsce = nil idz(r, cel) end
    end
  end
  -- kolejka do apteki przesuwa się
  for i = 2, 3 do
    for _, x in ipairs(pacjenci) do
      if x.aktywny and x.stan == "apteka" and x.miejsce == "A" .. i and x.przybyl and not zajete("A" .. (i - 1)) then idz(x, "A" .. (i - 1)) end
    end
  end
end

-- ---------------------------------------------------------------- nowi pacjenci (NPC)
local nastepnyPacjent = 3
local function ilePracownikow()
  local n = 0
  for _, p in ipairs(getPlayers()) do if rola(p) and rola(p) ~= "Pacjent" then n = n + 1 end end
  return n
end
local function przyjdzPacjent()
  local npcow = 0
  for _, r in ipairs(pacjenci) do if r.npc then npcow = npcow + 1 end end
  if npcow >= math.min(MAX_NPC - 1, 4 + ilePracownikow() * 2) then return end
  local q = nil
  for i = 1, 4 do
    if not zajete("Q" .. i) then q = "Q" .. i break end
  end
  if not q then return end
  local nr = nil
  for i = 1, MAX_NPC do if npcWolny[i] then nr = i break end end
  if not nr then return end
  npcWolny[nr] = false
  local name = "Pacjent_" .. nr
  -- chirurgiczne urazy przychodzą rzadziej niż choroby
  local ch = math.random(1, 100) <= 30 and math.random(7, 9) or math.random(1, 6)
  local r = nowyPacjent(ch, { npc = name, npcNr = nr, miejsce = "POZA" })
  setPosition(name, M.POZA.x + math.random(-3, 3), NPC_Y, M.POZA.z)
  setTransparency(name, 0)
  ustaw(r, "kolejka")
  idz(r, q)
end

-- ---------------------------------------------------------------- HUD i pager
local function zadaniaDla(p)
  local g = G[p]
  local r0 = g.rola
  local out = {}
  local function add(t) out[#out + 1] = t end
  local t = time()
  if r0 == "Recepcjonista" then
    if wezwanie.stan == "dzwoni" then add("📞 Telefon dzwoni! Odbierz przy ladzie") end
    local q = 0
    for _, r in ipairs(pacjenci) do if r.stan == "kolejka" then q = q + 1 end end
    if q > 0 then add("📋 Rejestracja: " .. q .. " os. w kolejce") end
  elseif r0 == "Lekarz" or r0 == "Pielęgniarka" then
    for _, r in ipairs(pacjenci) do
      if r.aktywny and r.przybyl then
        if r0 == "Lekarz" and r.stan == "gabinet" then add("🩺 " .. M[r.miejsce].nazwa .. ": " .. r.imie .. " · " .. formatTime(t - r.od)) end
        if r0 == "Lekarz" and r.stan == "operacja" and r.miejsce == "OR" then add("🔪 Sala operacyjna: " .. r.imie .. " czeka!") end
        if r.stan == "poczekalnia" and string.sub(r.miejsce, 1, 1) == "W" then add("🌡 Pomiary: " .. r.imie .. " · Punkt pomiarów") end
        if r.stan == "apteka" and r.miejsce == "A1" then add("💊 Apteka: " .. r.imie .. " · Szafa z lekami") end
        if r.stan == "oddzial" and string.sub(r.miejsce, 1, 1) == "L" then add("💧 Kroplówka: " .. r.imie .. " · " .. M[r.miejsce].nazwa) end
      end
    end
  elseif r0 == "Ratownik" then
    if wezwanie.stan == "jedz" then add("🚑 Wezwanie: " .. WEZWANIA[wezwanie.nr].miejsce .. " - jedź pod czerwony sygnał!") end
    if wezwanie.stan == "dzwoni" then add("📞 Ktoś dzwoni na pogotowie...") end
    if g.wiezie then add("🏥 Wieziesz pacjenta: jedź na SOR (podjazd od wschodu)") end
    if wezwanie.stan == "brak" and not g.wiezie then add("⏳ Czekaj na wezwanie przy karetce") end
  elseif r0 == "Pacjent" and g.pac then
    local r = g.pac
    if r.przybyl then
      local co = { kolejka = "📋 Czekasz na rejestrację", poczekalnia = "🪑 Czekasz na pomiary", czeka = "🪑 Czekasz na wolny gabinet", gabinet = "🩺 Lekarz zaraz Cię zbada", apteka = "💊 Czekasz na lek", oddzial = "🛏 Czekasz na kroplówkę", kroplowka = "💧 Kroplówka działa...", operacja = "🔪 Zaraz operacja!", regeneracja = "😴 Odpoczywasz po operacji" }
      add(co[r.stan] or "🤒 Leczenie trwa")
      add("📍 " .. M[r.miejsce].nazwa)
    else
      add("➡ Idź do: " .. M[r.miejsce].nazwa)
    end
    add("🤒 Dolegliwość: " .. CH[r.ch].skarga)
  end
  if #out == 0 then
    local nic = { Lekarz = "☕ Spokojnie... czekaj na pacjentów", ["Pielęgniarka"] = "☕ Brak zadań - za chwilę ktoś przyjdzie", Recepcjonista = "☕ Kolejka pusta", Pacjent = "🤒 Kliknij 🔁 Rola, żeby zachorować", Ratownik = "⏳ Czekaj na wezwanie" }
    add(nic[r0] or "🔁 Wybierz rolę")
  end
  return out
end

local CELE = {
  Lekarz = "Badaj pacjentów przy komputerach w gabinetach (E).",
  ["Pielęgniarka"] = "Pomiary, kroplówki i apteka - podejdź i naciśnij E.",
  Ratownik = "Karetka stoi przy SOR. Wsiądź i jedź do wezwania!",
  Recepcjonista = "Rejestruj pacjentów przy komputerze w recepcji.",
  Pacjent = "Idź tam, gdzie mówi pager. Lekarze Cię wyleczą!",
}

local function hud(p)
  local g = G[p]
  if not g then return end
  local lista = zadaniaDla(p)
  for i = 1, 4 do
    local t = lista[i] or ""
    if i == 4 and #lista > 4 then t = "… i jeszcze " .. (#lista - 3) .. " zadań" end
    txt(p, "Hud", "Zad" .. i, t)
    cecha(p, "Hud", "Wiersz" .. i, "Visible", t ~= "")
  end
  txt(p, "Hud", "Cel", g.rola and ("💡 " .. CELE[g.rola]) or "💡 Wybierz rolę, żeby zacząć dyżur.")
  local suma = 0
  for _, o in ipairs(oceny) do suma = suma + o end
  local sr = #oceny > 0 and suma / #oceny or 5
  local ilu = 0
  for _, r in ipairs(pacjenci) do if r.stan ~= "wypis" then ilu = ilu + 1 end end
  txt(p, "Hud", "StanTekst", string.format("⭐ %.1f  ·  🤒 %d w szpitalu  ·  ✅ %d zdrowych", sr, ilu, wyleczeni))
  if toastDo[p] and time() > toastDo[p] then
    toastDo[p] = nil
    cecha(p, "Hud", "Powiadomienie", "Visible", false)
  end
end
hudWszystkich = function() for _, p in ipairs(getPlayers()) do hud(p) end end

-- ---------------------------------------------------------------- role
local function ubierz(p, r)
  resetAvatar(p)
  for slot, id in pairs(ROLE[r].ubranie) do tryOn(p, id) end
  if G[p].kupione.fartuch then setAvatarColor(p, "torso", "#d4af37") end
  setSpeed(p, G[p].kupione.buty and 20 or 16)
end

local function porzucPacjenta(p)
  local g = G[p]
  if g and g.pac then
    local r = g.pac
    g.pac = nil
    usun(r)
  end
end

local function wybierzRole(p, r)
  local g = G[p]
  if not ROLE[r] then return end
  zamknij(p)
  if g.rola == "Pacjent" and r ~= "Pacjent" then porzucPacjenta(p) end
  if g.wiezie and r ~= "Ratownik" then
    g.wiezie = false
    if wezwanie.stan == "wiezie" then koniecWezwania() end
  end
  g.rola = r
  saveData(p, "rola", r)
  hideGui(p, "Role")
  setTeam(p, r)
  ubierz(p, r)
  txt(p, "Hud", "RolaNazwa", ROLE[r].duze)
  txt(p, "Hud", "Ikona", ROLE[r].ikona)
  cecha(p, "Hud", "PasRoli", "BackgroundColor3", ROLE[r].kolor)
  cecha(p, "Hud", "Awatar", "BackgroundColor3", ROLE[r].kolor)
  if r == "Pacjent" and not g.pac then
    local ch = math.random(1, #CH)
    local q = nil
    for i = 1, 4 do if not zajete("Q" .. i) then q = "Q" .. i break end end
    local pr = nowyPacjent(ch, { gracz = p, imie = playerName(p), miejsce = q or "Q4" })
    ustaw(pr, "kolejka")
    pr.przybyl = false
    g.pac = pr
    toast(p, "🤒 " .. CH[ch].skarga .. " Idź do rejestracji!", 6)
  else
    toast(p, ROLE[r].ikona .. " Zaczynasz dyżur: " .. r .. "!")
  end
  if r == "Ratownik" and wezwanie.stan == "brak" then wezwanie.nastepne = math.min(wezwanie.nastepne, time() + 12) end
  hud(p)
end

-- ---------------------------------------------------------------- zdarzenia
onPlayerJoin(function(p)
  local kupione = {}
  for _, s in ipairs(SKLEP) do if s.id ~= "kawa" and loadData(p, "sklep_" .. s.id, false) then kupione[s.id] = true end end
  G[p] = { kasa = loadData(p, "kasa", 0), xp = loadData(p, "xp", 0), leczeni = loadData(p, "leczeni", 0), diagnozy = loadData(p, "diagnozy", 0), kupione = kupione }
  setScore(p, G[p].xp)
  showGui(p, "Hud")
  showGui(p, "Role")
  txt(p, "Role", "InfoTekst", D.INFO)
  txt(p, "Podrecznik", "ZasadyTekst", D.ZASADY)
  karta(p)
  hud(p)
  local ostatnia = loadData(p, "rola", "")
  if ostatnia ~= "" then toast(p, "👋 Witaj znowu! Ostatnio grałeś/aś: " .. ostatnia .. ".", 5) end
end)

onPlayerLeave(function(p)
  porzucPacjenta(p)
  for _, r in ipairs(pacjenci) do if r.zajety == p then r.zajety = nil end end
  G[p] = nil
  toastDo[p] = nil
  for _, tab in ipairs({ napisy, elementy, cechy }) do
    for k in pairs(tab) do if string.sub(k, 1, #p + 1) == p .. "|" then tab[k] = nil end end
  end
end)

local function potrzebaRoli(p, ...)
  local r = rola(p)
  if not r then showGui(p, "Role") return false end
  for _, x in ipairs({ ... }) do if r == x then return true end end
  local lista = table.concat({ ... }, " / ")
  toast(p, "🔒 To zadanie dla: " .. lista .. ". Zmień rolę przyciskiem 🔁.")
  return false
end

local function pacjentW(klucz, stan)
  for _, r in ipairs(pacjenci) do
    if r.aktywny and r.miejsce == klucz and (not stan or r.stan == stan) then return r end
  end
  return nil
end

local function gotowy(p, r)
  if not r then toast(p, "🙂 Tu nikt teraz nie czeka.") return false end
  if r.zajety and r.zajety ~= p then toast(p, "⏳ Ktoś inny już zajmuje się tym pacjentem.") return false end
  if not r.przybyl then toast(p, "🚶 Pacjent " .. r.imie .. " jeszcze idzie...") return false end
  if r.gracz == p then toast(p, "🤒 Nie możesz leczyć sam/a siebie!") return false end
  return true
end

onPartClick(function(p, nazwa)
  local g = G[p]
  if not g then return end
  if nazwa == "Szafki" then showGui(p, "Role") return end
  if nazwa == "Tablica sklepu" then karta(p) showGui(p, "Sklep") return end
  if nazwa == "Automat z kawą" then
    if g.kasa < 15 then toast(p, "💸 Kawa kosztuje 15 zł - najpierw popracuj!") return end
    g.kasa = g.kasa - 15
    zapisz(p)
    karta(p)
    setSpeed(p, 24)
    playSound(p, "kasa")
    toast(p, "☕ Pyszna kawa! Przez minutę chodzisz szybciej.")
    g.kawaDo = time() + 60
    return
  end
  if nazwa == "Komputer recepcji" then
    if not potrzebaRoli(p, "Recepcjonista") then return end
    local r = pacjentW("Q1", "kolejka")
    if gotowy(p, r) then otworzRejestracje(p, r) end
  elseif nazwa == "Telefon" then
    if not potrzebaRoli(p, "Recepcjonista") then return end
    if wezwanie.stan ~= "dzwoni" then toast(p, "☎ Telefon milczy.") return end
    otworzTelefon(p)
  elseif nazwa == "Aparat do pomiarów" then
    if not potrzebaRoli(p, "Pielęgniarka", "Lekarz") then return end
    local wybrany = nil
    for _, r in ipairs(pacjenci) do
      if r.aktywny and r.stan == "poczekalnia" and r.przybyl and not r.zajety and r.gracz ~= p and string.sub(r.miejsce, 1, 1) == "W" then
        if not wybrany or r.od < wybrany.od then wybrany = r end
      end
    end
    if gotowy(p, wybrany) then otworzPomiary(p, wybrany) end
  elseif string.sub(nazwa, 1, 9) == "Komputer_" or string.sub(nazwa, 1, 13) == "Komputer SOR_" then
    if not potrzebaRoli(p, "Lekarz") then return end
    local klucz = string.sub(nazwa, 1, 9) == "Komputer_" and ("G" .. string.sub(nazwa, 10)) or ("SOR" .. string.sub(nazwa, 14))
    local r = pacjentW(klucz, "gabinet")
    if gotowy(p, r) then otworzDiagnoze(p, r) end
  elseif nazwa == "Szafa z lekami" then
    if not potrzebaRoli(p, "Pielęgniarka", "Lekarz") then return end
    local r = pacjentW("A1", "apteka")
    if gotowy(p, r) then otworzApteke(p, r) end
  elseif string.sub(nazwa, 1, 11) == "Kroplówka_" then
    if not potrzebaRoli(p, "Pielęgniarka", "Lekarz") then return end
    local r = pacjentW("L" .. string.sub(nazwa, 12), "oddzial")
    if gotowy(p, r) then otworzKroplowke(p, r) end
  elseif nazwa == "Stół operacyjny" then
    if not potrzebaRoli(p, "Lekarz") then return end
    local r = pacjentW("OR", "operacja")
    if gotowy(p, r) then
      r.zajety = p
      sekwencja(p, r, "operacja", "🔪 Operacja", function(bledy)
        pomocnik(r, p)
        zaplac(p, "operacja", bledy == 0 and 1 or 0.7, "Operacja udana!")
        if bledy == 0 then awardBadge(p, "Złote ręce") end
        ustaw(r, "regeneracja")
      end, 3)
    end
  elseif nazwa == "Poszkodowany" then
    if not potrzebaRoli(p, "Ratownik") then return end
    if wezwanie.stan ~= "jedz" then return end
    local w = WEZWANIA[wezwanie.nr]
    local fake = { imie = "Poszkodowany", ch = w.choroba, id = 0, temp = 36.7, puls = 96, cisn = "125/80" }
    sekwencja(p, fake, "pomoc", "🚑 Pierwsza pomoc", function(bledy)
      wezwanie.stan = "wiezie"
      g.wiezie = true
      g.wiezieOd = time()
      setTransparency("Poszkodowany", 1)
      setPosition("Poszkodowany", 0, -40, 120)
      setLabel("Poszkodowany", "")
      setPosition("Sygnał", 82, 30, 25)
      toast(p, "🚑 Pacjent na noszach! Zawieź go na SOR (czerwony sygnał przy szpitalu).", 6)
      hud(p)
    end)
  end
end)

onGuiClick(function(p, gui, b)
  local g = G[p]
  if not g then return end
  if gui == "Role" and string.sub(b, 1, 6) == "Karta_" then
    wybierzRole(p, string.sub(b, 7))
  elseif gui == "Hud" then
    if b == "BtnSklep" then karta(p) showGui(p, "Sklep")
    elseif b == "BtnRola" then showGui(p, "Role")
    elseif b == "BtnPodrecznik" then showGui(p, "Podrecznik") end
  elseif gui == "Zadanie" then
    if b == "Zamknij" then zamknij(p)
    elseif string.sub(b, 1, 5) == "Opcja" then wybor(p, tonumber(string.sub(b, 6))) end
  elseif gui == "Sklep" then
    if b == "ZamknijSklep" then hideGui(p, "Sklep") return end
    local id = string.sub(b, 5)
    for _, s in ipairs(SKLEP) do
      if s.id == id then
        if s.id ~= "kawa" and g.kupione[s.id] then toast(p, "✅ Już to masz!") return end
        if g.kasa < s.cena then playSound(p, "blad") toast(p, "💸 Brakuje " .. (s.cena - g.kasa) .. " zł. Popracuj jeszcze trochę!") return end
        g.kasa = g.kasa - s.cena
        if s.id == "kawa" then
          setSpeed(p, 24)
          g.kawaDo = time() + 60
        else
          g.kupione[s.id] = true
          saveData(p, "sklep_" .. s.id, true)
          if g.rola then ubierz(p, g.rola) end
        end
        zapisz(p)
        karta(p)
        playSound(p, "kasa")
        toast(p, "🛍 Kupiono: " .. s.nazwa)
      end
    end
  elseif gui == "Podrecznik" and b == "ZamknijKsiazke" then
    hideGui(p, "Podrecznik")
  end
end)

onChat(function(p, m)
  if m == "/rola" then showGui(p, "Role") end
  if m == "/sklep" then showGui(p, "Sklep") end
end)

-- ---------------------------------------------------------------- pętla
every(1, function()
  local t = time()
  if t >= nastepnyPacjent then
    przyjdzPacjent()
    nastepnyPacjent = t + math.max(8, 20 - ilePracownikow() * 3)
  end
  -- gracze-pacjenci: czy doszli na miejsce
  for p, g in pairs(G) do
    if g.pac and not g.pac.przybyl then
      local m = M[g.pac.miejsce]
      local x, _, z = getPlayerPosition(p)
      if x and distance(x, z, m.x, m.z) < 7 then
        g.pac.przybyl = true
        g.pac.od = t
        playSound(p, "pik")
        toast(p, "✅ Jesteś na miejscu: " .. m.nazwa)
        if g.pac.poPrzyjsciu then local f = g.pac.poPrzyjsciu g.pac.poPrzyjsciu = nil f() end
      end
    end
    if g.kawaDo and t > g.kawaDo then
      g.kawaDo = nil
      setSpeed(p, g.kupione.buty and 20 or 16)
    end
  end
  autoPersonel()
  -- wezwania karetki (tylko gdy jest jakiś ratownik)
  if wezwanie.stan == "brak" and ktosJest("Ratownik") and t >= wezwanie.nastepne then
    wezwanie.nr = math.random(1, #WEZWANIA)
    wezwanie.stan = "dzwoni"
    wezwanie.od = t
    playSound("", "telefon")
    setLabel("Telefon", "📞 DZWONI!")
  elseif wezwanie.stan == "dzwoni" then
    if t - wezwanie.od > (ktosJest("Recepcjonista") and 40 or AUTO.telefon) then
      setLabel("Telefon", "")
      wyslijKaretke()
    end
  elseif wezwanie.stan ~= "brak" and wezwanie.stan ~= "dzwoni" and not ktosJest("Ratownik") then
    koniecWezwania()
  end
  if wezwanie.stan ~= "dzwoni" then setLabel("Telefon", "") end
  -- ratownik dowiózł pacjenta na SOR
  for p, g in pairs(G) do
    if g.wiezie then
      local x, _, z = getPlayerPosition(p)
      if x and (distance(x, z, 82, 25) < 14 or (x > 20 and x < 76 and z > 6 and z < 40)) then
        local wolneSor = wolne("SOR", 2)
        local nr = nil
        for i = 1, MAX_NPC do if npcWolny[i] then nr = i break end end
        if wolneSor and nr then
          g.wiezie = false
          npcWolny[nr] = false
          local w = WEZWANIA[wezwanie.nr]
          local r = nowyPacjent(w.choroba, { npc = "Pacjent_" .. nr, npcNr = nr, sor = true, miejsce = wolneSor })
          r.dzial = "C"
          r.temp, r.puls = 36.8, math.random(92, 104)
          r.kolor = "🟡"
          local m = M[wolneSor]
          setPosition(r.npc, m.x, m.y, m.z)
          setRotation(r.npc, m.ry)
          npcAnimation(r.npc, m.anim)
          setTransparency(r.npc, 0)
          ustaw(r, "gabinet")
          r.przybyl = true
          pomocnik(r, p)
          zaplac(p, "karetka", 1, "Pacjent dowieziony na SOR!")
          awardBadge(p, "Na sygnale")
          say("🚑 " .. playerName(p) .. " przywiózł/przywiozła pacjenta na SOR!")
          koniecWezwania()
        elseif cooldown("sorPelny_" .. p, 8) then
          toast(p, "⏳ SOR jest pełny - poczekaj chwilę, lekarze już działają!")
        end
      end
    end
  end
  hudWszystkich()
end)

every(0.5, function()
  -- miganie koguta karetki i diody pagera
  local on = math.floor(time() * 2) % 2 == 0
  if wezwanie.stan == "jedz" or wezwanie.stan == "wiezie" then
    setColor("Koguty", on and "#3d9bff" or "#ff3b4e")
  end
  setColor("Światło: operacja", zajete("OR") and (on and "#ff3b4e" or "#7a1a1a") or "#5a2020")
end)
`];
}

// ---------------------------------------------------------------- świat

const badge = (name: string, icon: string, description: string, reward: number): BadgeDef => ({ id: "hsb-" + name, name, icon, description, trigger: "script", reward });

const SOUNDS: WorldSound[] = [
  { id: "hs-muzyka", name: "Poczekalnia", url: "/music/poczekalnia.mp3", volume: 0.25 },
  { id: "hs-kasa", name: "kasa", volume: 0.55, url: synth([[988, 0.06, 0.5], [1319, 0.14, 0.5]]) },
  { id: "hs-pik", name: "pik", volume: 0.45, url: synth([[1568, 0.07, 0.4]]) },
  { id: "hs-dobrze", name: "dobrze", volume: 0.55, url: synth([[659, 0.08, 0.5], [880, 0.16, 0.5]]) },
  { id: "hs-blad", name: "blad", volume: 0.5, url: synth([[262, 0.1, 0.45, "square"], [220, 0.18, 0.45, "square"]]) },
  { id: "hs-alarm", name: "alarm", volume: 0.5, url: synth([[880, 0.12, 0.5, "square"], [660, 0.12, 0.5, "square"], [880, 0.12, 0.5, "square"]]) },
  { id: "hs-telefon", name: "telefon", volume: 0.6, url: synth([[1046, 0.08, 0.5], [1318, 0.08, 0.5], [1046, 0.08, 0.5], [1318, 0.08, 0.5], [0, 0.2, 0], [1046, 0.08, 0.5], [1318, 0.08, 0.5]]) },
  { id: "hs-syrena", name: "syrena", volume: 0.5, url: synth([[660, 0.3, 0.45], [880, 0.3, 0.45], [660, 0.3, 0.45], [880, 0.3, 0.45]]) },
  { id: "hs-wypis", name: "wypis", volume: 0.4, url: synth([[784, 0.08, 0.4], [988, 0.08, 0.4], [1175, 0.16, 0.4]]) },
  { id: "hs-awans", name: "awans", volume: 0.65, url: synth([[523, 0.1, 0.6], [659, 0.1, 0.6], [784, 0.1, 0.6], [1047, 0.35, 0.6]]) },
];

export function demoHospital(): WorldData {
  const w = emptyWorld();
  return {
    ...w,
    parts: buildParts(),
    scripts: (() => {
      const [data, main] = gameScripts();
      return [
        { id: "hs-dane", name: "Szpital dane", type: "lua" as const, enabled: true, source: data },
        { id: "hs-gra", name: "Szpital", type: "lua" as const, enabled: true, source: main },
      ];
    })(),
    guis: [hudGui(), roleGui(), taskGui(), shopGui(), bookGui()],
    characters: characters(),
    animations: animations(),
    skyColor: "#9fd0ff",
    skybox: "day",
    atmosphere: { hour: 11, cycle: 0 },
    gravity: 196.2,
    tools: [],
    pvp: false,
    genre: "roleplay",
    sounds: SOUNDS,
    music: "Poczekalnia",
    badges: [
      welcomeBadge(),
      badge("Pierwszy dyżur", "🩺", "Wykonaj pierwsze zadanie w szpitalu", 5),
      badge("Trafna diagnoza", "🔎", "Postaw 10 dobrych diagnoz", 15),
      badge("Złote ręce", "🔪", "Przeprowadź operację bez żadnego błędu", 20),
      badge("Na sygnale", "🚑", "Dowieź karetką pacjenta na SOR", 15),
      badge("Dzielny pacjent", "🤒", "Przejdź całe leczenie jako pacjent", 10),
      badge("Ordynator", "👑", "Zdobądź rangę Ordynatora", 40),
    ],
  };
}
