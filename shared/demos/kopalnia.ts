// Kopalnia Iskier - gra 2D: latasz plecakiem odrzutowym pod ziemią, niszczysz bloki wiertłem,
// płomieniem i bombami, zbierasz rudy, sprzedajesz je w bazie i kupujesz ulepszenia. Im głębiej,
// tym twardsza skała i cenniejsze kryształy. Wszystko (grafika, teren, ekonomia) jest własne.
// Z tej definicji powstaje plik games/Kopalnia Iskier.pgame (npm run kopalnia).
import type { WorldData } from "../types.ts";
import type { Asset2D, BlockGrid2D, Character2D, Inst2D, Level2D, Mining2D, Obj2D, World2D } from "../types2d.ts";
import { DEFAULT_PHYSICS_2D } from "../world2d.ts";
import { emptyWorld } from "../world.ts";

export const KOPALNIA_NAME = "Kopalnia Iskier";
export const KOPALNIA_DESCRIPTION =
  "Leć plecakiem odrzutowym w głąb ziemi! Wiertło, miotacz żaru i bomby topią skałę blok po bloku. Zbieraj węgiel, złoto, szafiry i gwiezdne kryształy, sprzedawaj je w bazie i ulepszaj sprzęt. Kopiecie razem z innymi graczami - ten sam teren dla całego serwera. ⛏️🔥";

const b64 = (s: string) => (typeof btoa === "function" ? btoa(unescape(encodeURIComponent(s))) : Buffer.from(s, "utf8").toString("base64"));
const svgUrl = (w: number, h: number, body: string) =>
  "data:image/svg+xml;base64," + b64(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges">${body}</svg>`);

/** pixel art z siatki znaków: każdy znak to kolor z palety ("." = przezroczysty) */
function pixels(rows: string[], pal: Record<string, string>, w = 16): string {
  let out = "";
  rows.forEach((row, y) => {
    const r = row.padEnd(w, ".").slice(0, w);
    let x = 0;
    while (x < w) {
      const ch = r[x];
      let n = 1;
      while (x + n < w && r[x + n] === ch) n++;
      if (ch !== "." && ch !== " " && pal[ch]) out += `<rect x="${x}" y="${y}" width="${n}" height="1" fill="${pal[ch]}"/>`;
      x += n;
    }
  });
  return out;
}

// --- postać: górnik z kaskiem z lampą i plecakiem odrzutowym (patrzy w prawo) ---
const HEAD = [
  "......KKKKK.....",
  ".....KYYYYYK....",
  "....KYYYYYYLK...",
  "....KyyyyyyyK...",
  "....KSSSGGSK....",
  "....KSSSGGSK....",
  ".....KSSSSK.....",
  "..PP.KKKKK......",
  ".PPpKOOOOOK.....",
  ".PPpKOOOOOOK....",
  ".PPpKOOoOOWK....",
  ".PPpKOOoOOWK....",
  ".PPpKOOOOOK.....",
  "..ppKOOOOOK.....",
  "....KooooK......",
];
const LEGS_STAND = [
  "....KOOKOOK.....",
  "....KOOKOOK.....",
  "....KOOKOOK.....",
  "....KOOKOOK.....",
  "....KOOKOOK.....",
  "....KBBKBBK.....",
  "....KBBKBBBK....",
  "....KKKKKKKK....",
  "................",
];
const LEGS_WALK = [
  "....KOOKOOK.....",
  "...KOOK.KOOK....",
  "...KOOK..KOOK...",
  "..KOOK....KOOK..",
  "..KOOK....KOOK..",
  "..KBBK....KBBK..",
  ".KBBBK....KBBBK.",
  ".KKKKK....KKKKK.",
  "................",
];
const FLY = [
  ...HEAD.slice(0, 13),
  ".FRFKooooK......",
  ".RFRKOOKOOK.....",
  "..F.KOOKOOK.....",
  "..R.KOOKOOK.....",
  "....KBBKBBK.....",
  "....KBBKBBK.....",
  "....KKKKKKK.....",
];
const FALL = [...HEAD, ...LEGS_STAND.slice(0, 1), "...KOOK.KOOK....", "...KOOK.KOOK....", "...KBBK.KBBK....", "...KBBK.KBBK....", "...KKKK.KKKK...."];

function minerPalette(suit: string, suitDark: string): Record<string, string> {
  return {
    K: "#1a1420", Y: "#ffcc33", y: "#c79a1a", L: "#fffbe0", S: "#f2c29b", G: "#2ad4ff",
    O: suit, o: suitDark, P: "#8d96a8", p: "#555c6e", B: "#3a2a20", W: "#eeeeee", F: "#ffe066", R: "#ff6a1f",
  };
}

// --- warsztat w bazie: blaszany domek z szyldem, kominem i lampą ---
const WORKSHOP = svgUrl(
  96, 64,
  `<rect x="6" y="20" width="84" height="44" fill="#3b4354"/>` +
    `<rect x="6" y="20" width="84" height="4" fill="#59627a"/>` +
    `<path d="M2 22 L48 4 L94 22 Z" fill="#7a3b2e"/><path d="M8 22 L48 7 L88 22 Z" fill="#a24c35"/>` +
    `<rect x="70" y="2" width="8" height="14" fill="#2b2f3a"/><rect x="69" y="0" width="10" height="3" fill="#444b5c"/>` +
    `<rect x="14" y="34" width="22" height="30" fill="#2a2016"/><rect x="16" y="36" width="18" height="28" fill="#5b3d24"/><rect x="30" y="48" width="2" height="3" fill="#ffcc33"/>` +
    `<rect x="46" y="32" width="34" height="16" fill="#101624"/><rect x="48" y="34" width="30" height="12" fill="#ffb84a"/><rect x="48" y="34" width="30" height="5" fill="#ffd98a"/>` +
    `<rect x="62" y="34" width="2" height="12" fill="#101624"/>` +
    `<rect x="40" y="25" width="44" height="6" fill="#1b2230"/><rect x="42" y="26" width="6" height="4" fill="#ffd23f"/><rect x="50" y="26" width="6" height="4" fill="#4fc3ff"/><rect x="58" y="26" width="6" height="4" fill="#ff3b5c"/><rect x="66" y="26" width="6" height="4" fill="#b6fff2"/><rect x="74" y="26" width="6" height="4" fill="#f6a8ff"/>` +
    `<rect x="86" y="30" width="4" height="4" fill="#fffbe0"/>` +
    `<rect x="0" y="60" width="96" height="4" fill="#20242e"/>`,
);

// --- maszt wiertniczy obok bazy (ozdoba) ---
const RIG = svgUrl(
  32, 80,
  `<path d="M6 80 L14 4 L18 4 L26 80 Z" fill="none" stroke="#7d8699" stroke-width="2"/>` +
    `<path d="M9 60 L23 44 M10 44 L22 28 M12 28 L20 14 M23 60 L9 44 M22 44 L10 28 M20 28 L12 14" stroke="#555c6e" stroke-width="1.5"/>` +
    `<rect x="12" y="0" width="8" height="5" fill="#ff7a2f"/><rect x="15" y="5" width="2" height="60" fill="#c79a1a"/>` +
    `<rect x="4" y="74" width="24" height="6" fill="#3b4354"/>`,
);

/** nocne niebo z gwiazdami (kafelek) - gwiazdy w stałych miejscach */
function starTile(): string {
  let body = "";
  let s = 12345;
  const rnd = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296);
  for (let i = 0; i < 46; i++) {
    const x = Math.floor(rnd() * 128), y = Math.floor(rnd() * 128);
    const c = ["#ffffff", "#9fd8ff", "#ffe9a8", "#c7b8ff"][Math.floor(rnd() * 4)];
    const big = rnd() < 0.15;
    body += `<rect x="${x}" y="${y}" width="${big ? 2 : 1}" height="${big ? 2 : 1}" fill="${c}" opacity="${big ? 1 : 0.7}"/>`;
  }
  return svgUrl(128, 128, body);
}

/** Teren: 7 stref coraz twardszej skały i 10 rud (od węgla po pradiament) */
export function kopalniaGrid(): BlockGrid2D {
  return {
    x: 0, y: 0, cols: 300, rows: 640, cell: 8, seed: 20261216, caves: 0.42, hills: 3, border: 31,
    mats: [
      { id: 1, name: "Ziemia", color: "#6b4a2b", hp: 1 },
      { id: 2, name: "Glina", color: "#8a5a3c", hp: 2 },
      { id: 3, name: "Kamień", color: "#545c6b", hp: 4 },
      { id: 4, name: "Lodowa skała", color: "#2f5fbf", hp: 9 },
      { id: 5, name: "Fioletowy łupek", color: "#4b2f7a", hp: 18 },
      { id: 6, name: "Magmowa skała", color: "#6e2219", hp: 32 },
      { id: 7, name: "Gwiezdny rdzeń", color: "#0f3b3b", hp: 55 },
      { id: 10, name: "Węgiel", color: "#26262b", hp: 1.5, value: 3 },
      { id: 11, name: "Miedź", color: "#d9824b", hp: 3, value: 8, glow: true },
      { id: 12, name: "Żelazo", color: "#c9b8a6", hp: 5, value: 15, glow: true },
      { id: 13, name: "Srebro", color: "#e8eef5", hp: 8, value: 35, glow: true },
      { id: 14, name: "Złoto", color: "#ffd23f", hp: 12, value: 80, glow: true },
      { id: 15, name: "Szafir", color: "#4fc3ff", hp: 18, value: 160, glow: true },
      { id: 16, name: "Rubin", color: "#ff3b5c", hp: 28, value: 320, glow: true },
      { id: 17, name: "Żarit", color: "#ff9a1f", hp: 40, value: 650, glow: true },
      { id: 18, name: "Gwiazdyt", color: "#b6fff2", hp: 60, value: 1500, glow: true },
      { id: 19, name: "Pradiament", color: "#f6a8ff", hp: 90, value: 4000, glow: true },
      { id: 30, name: "Płyta bazy", color: "#3d4452", hp: 0 },
      { id: 31, name: "Skała macierzysta", color: "#121218", hp: 0 },
    ],
    layers: [
      { from: 0, mat: 1 }, { from: 35, mat: 2 }, { from: 90, mat: 3 }, { from: 200, mat: 4 },
      { from: 330, mat: 5 }, { from: 460, mat: 6 }, { from: 560, mat: 7 },
    ],
    ores: [
      { mat: 10, from: 3, to: 140, chance: 0.035 },
      { mat: 11, from: 20, to: 200, chance: 0.025 },
      { mat: 12, from: 80, to: 280, chance: 0.022 },
      { mat: 13, from: 150, to: 350, chance: 0.018 },
      { mat: 14, from: 220, to: 420, chance: 0.015 },
      { mat: 15, from: 300, to: 480, chance: 0.012 },
      { mat: 16, from: 400, to: 560, chance: 0.011 },
      { mat: 17, from: 470, to: 620, chance: 0.01 },
      { mat: 18, from: 540, to: 640, chance: 0.008 },
      { mat: 19, from: 600, to: 640, chance: 0.005 },
    ],
    // niezniszczalna płyta pod bazą (żeby nikt nie podkopał warsztatu) i równy teren wokół
    stamps: [{ c: 128, r: 0, w: 44, h: 3, mat: 30 }],
  };
}

export function kopalniaMining(): Mining2D {
  return {
    tools: [
      { id: "wiertlo", name: "Wiertło", kind: "drill", power: 2.2, radius: 1.7, range: 3.2, rate: 7, price: 0 },
      { id: "bomba", name: "Bomba-iskra", kind: "bomb", power: 14, radius: 4.5, range: 9, rate: 1.5, price: 250 },
      { id: "zar", name: "Miotacz żaru", kind: "flame", power: 1.1, radius: 2.8, range: 9, rate: 10, price: 900 },
      { id: "lanca", name: "Lanca plazmowa", kind: "drill", power: 5, radius: 1.3, range: 14, rate: 6, price: 7000 },
    ],
    upgrades: [
      { id: "power", name: "Moc narzędzi", max: 15, price: 60, growth: 1.55 },
      { id: "radius", name: "Zasięg rażenia", max: 8, price: 120, growth: 1.7 },
      { id: "fuel", name: "Zbiornik paliwa", max: 10, price: 50, growth: 1.5 },
      { id: "speed", name: "Silnik plecaka", max: 10, price: 70, growth: 1.5 },
      { id: "cargo", name: "Plecak na rudy", max: 12, price: 40, growth: 1.55 },
    ],
    bombPrice: 15,
    startBombs: 3,
    metersPerCell: 0.5,
  };
}

const LUA = `-- Kopalnia Iskier: powitanie (kopanie, sklep i ranking działają w silniku gry)
onPlayerJoin(function(player)
  tell(player, "⛏️ Witaj w Kopalni Iskier! Leć w dół (spacja / W albo joystick w górę = plecak odrzutowy).")
  tell(player, "Myszką celujesz i kopiesz (przytrzymaj). Rudy sprzedasz w bazie na powierzchni, tam też są ulepszenia.")
end)
`;

export function demoKopalnia(): WorldData {
  let n = 0;
  const id = (p: string) => `kop-${p}-${++n}`;
  const assets: Asset2D[] = [];
  const img = (name: string, data: string, w: number, h: number): Asset2D => {
    const a: Asset2D = { id: id("img"), name, type: "image", data, w, h, pixel: true };
    assets.push(a);
    return a;
  };
  const minerFrames = (who: string, suit: string, dark: string) => {
    const pal = minerPalette(suit, dark);
    const f = (name: string, rows: string[]) => img(`${who}-${name}`, svgUrl(16, 24, pixels(rows, pal)), 16, 24);
    return {
      stand: f("stoi", [...HEAD, ...LEGS_STAND]),
      walk: f("krok", [...HEAD, ...LEGS_WALK]),
      fly: f("leci", FLY),
      fall: f("spada", FALL),
    };
  };
  const anim = (name: string, frames: Asset2D[], frameTime = 0.15, loop = true) => ({ name, frames: frames.map((a) => a.id), frameTime, loop });
  const minerObj = (name: string, fr: ReturnType<typeof minerFrames>): Obj2D => ({
    id: id("obj"), name, kind: "sprite", w: 16, h: 24, hitbox: [0.25, 0.08, 0.5, 0.9], solid: "none", role: "none",
    anims: [anim("Stoi", [fr.stand], 0.5), anim("Idzie", [fr.walk, fr.stand], 0.14), anim("Leci", [fr.fly], 0.5), anim("Spada", [fr.fall], 0.5)],
  });
  const iskra = minerObj("Iskra", minerFrames("iskra", "#ff7a2f", "#c4521b"));
  const wolt = minerObj("Wolt", minerFrames("wolt", "#36a3ff", "#1f6bb8"));
  const rosa = minerObj("Rosa", minerFrames("rosa", "#5fd36a", "#2f9a3d"));
  const workshop = img("warsztat", WORKSHOP, 96, 64);
  const rig = img("maszt", RIG, 32, 80);
  const stars = img("gwiazdy", starTile(), 128, 128);

  const o = (name: string, extra: Partial<Obj2D>): Obj2D => ({
    id: id("obj"), name, kind: "sprite", anims: [], w: 32, h: 32, hitbox: [0, 0, 1, 1], solid: "none", role: "none", ...extra,
  });
  const objWorkshop = o("Warsztat", { anims: [anim("Stoi", [workshop])], w: 96, h: 64 });
  const objRig = o("Maszt wiertniczy", { anims: [anim("Stoi", [rig])], w: 32, h: 80 });
  const objBase = o("Baza", { role: "shop", hidden: true, w: 200, h: 90 });
  const objSpawn = o("Start", { role: "spawn", hidden: true, w: 32, h: 48 });
  const objWall = o("Ściana świata", { kind: "tiled", solid: "solid", hidden: true });
  const objSky = o("Niebo", { kind: "tiled", anims: [anim("Stoi", [stars])], w: 128, h: 128 });
  const objSign = o("Napis bazy", { kind: "text", text: "BAZA · skup rud i ulepszenia", color: "#ffd98a", fontSize: 9, w: 160, h: 12 });

  const grid = kopalniaGrid();
  const W = grid.cols * grid.cell;
  const baseX = 128 * grid.cell; // płyta bazy zaczyna się w kolumnie 128
  const inst = (ob: Obj2D, x: number, y: number, w = ob.w, h = ob.h, extra: Partial<Inst2D> = {}): Inst2D => ({
    id: id("inst"), obj: ob.id, x, y, w, h, z: 0, layer: "main", ...extra,
  });
  const level: Level2D = {
    id: "kop-level-1",
    name: "Kopalnia",
    background: "#0a1026",
    zoom: 1.5,
    killY: null,
    cameraBottom: null,
    jetpack: true,
    grid,
    instances: [
      inst(objSky, -800, -1400, W + 1600, 1400, { layer: "bg", parallax: 0.2, z: -10 }),
      inst(objWorkshop, baseX + 120, -64, 96, 64, { z: 1 }),
      inst(objRig, baseX + 40, -80, 32, 80, { z: 1 }),
      inst(objSign, baseX + 96, -86, 160, 12, { z: 2 }),
      inst(objBase, baseX + 80, -90, 200, 90),
      inst(objSpawn, baseX + 220, -48),
      // granice nad ziemią: sufit i ściany (pod ziemią pilnuje ich niezniszczalna ramka terenu)
      inst(objWall, -64, -1400, W + 128, 64),
      inst(objWall, -64, -1400, 64, 1400 + 16),
      inst(objWall, W, -1400, 64, 1400 + 16),
    ],
  };
  const chars: Character2D[] = [iskra, wolt, rosa].map((ob) => ({
    id: "kop-char-" + ob.name.toLowerCase(),
    name: ob.name,
    obj: ob.id,
    w: 16,
    h: 24,
    anims: { idle: "Stoi", walk: "Idzie", jump: "Leci", fall: "Spada", climb: "Idzie", dead: "Spada" },
  }));
  const world2d: World2D = {
    assets,
    objects: [iskra, wolt, rosa, objWorkshop, objRig, objBase, objSpawn, objWall, objSky, objSign],
    levels: [level],
    characters: chars,
    startLevel: level.id,
    physics: { ...DEFAULT_PHYSICS_2D, gravity: 620, maxSpeed: 120, acceleration: 900, deceleration: 1100, maxFallSpeed: 420 },
    sounds: {},
    mining: kopalniaMining(),
  };
  return {
    ...emptyWorld(),
    parts: [],
    mode: "2d",
    world2d,
    genre: "adventure",
    scripts: [{ id: "kop-script-1", name: "Powitanie", type: "lua", source: LUA, enabled: true }],
  };
}
