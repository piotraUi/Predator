// Kopalnia Iskier na silniku Waternelo: składa projekt (project.json, scena, skrypt, obrazki) i zapisuje
// games/Kopalnia Iskier (Waternelo).pgame. Teren jest ten sam co w starej wersji (shared/blockGrid.ts),
// wszystkie obrazki powstają tutaj z prostych kształtów. Uruchomienie: npm run kopalnia:wn
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { generateGrid, hash3 } from "../shared/blockGrid.ts";
import { KOPALNIA_DESCRIPTION, KOPALNIA_NAME, kopalniaGrid } from "../shared/demos/kopalnia.ts";
import { makeGameFile } from "../shared/gamefile.ts";
import { emptyWorld } from "../shared/world.ts";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const KOPALNIA_WN_FILE = "Kopalnia Iskier (Waternelo).pgame";

// ---------- obrazki ----------

class Picture {
  readonly px: Uint8Array;
  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.px = new Uint8Array(w * h * 4);
  }
  dot(x: number, y: number, color: string) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const n = parseInt(color.slice(1), 16);
    this.px.set([(n >> 16) & 255, (n >> 8) & 255, n & 255, 255], (y * this.w + x) * 4);
  }
  rect(x: number, y: number, w: number, h: number, color: string) {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.dot(i, j, color);
  }
  /** wypełniony trójkąt / wielokąt wypukły */
  poly(points: [number, number][], color: string) {
    for (let y = 0; y < this.h; y++) {
      const xs: number[] = [];
      for (let i = 0; i < points.length; i++) {
        const [x1, y1] = points[i], [x2, y2] = points[(i + 1) % points.length];
        const cy = y + 0.5;
        if (y1 <= cy !== y2 <= cy) xs.push(x1 + ((cy - y1) / (y2 - y1)) * (x2 - x1));
      }
      if (xs.length < 2) continue;
      for (let x = Math.round(Math.min(...xs)); x < Math.round(Math.max(...xs)); x++) this.dot(x, y, color);
    }
  }
  line(x1: number, y1: number, x2: number, y2: number, color: string) {
    const n = Math.ceil(Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1))) || 1;
    for (let k = 0; k <= n; k++) this.dot(Math.round(x1 + ((x2 - x1) * k) / n), Math.round(y1 + ((y2 - y1) * k) / n), color);
  }
  png(): Buffer {
    const raw = Buffer.alloc((this.w * 4 + 1) * this.h);
    for (let y = 0; y < this.h; y++) raw.set(this.px.subarray(y * this.w * 4, (y + 1) * this.w * 4), y * (this.w * 4 + 1) + 1);
    const chunk = (type: string, data: Buffer) => {
      const body = Buffer.concat([Buffer.from(type), data]);
      const out = Buffer.alloc(body.length + 8);
      out.writeUInt32BE(data.length, 0);
      body.copy(out, 4);
      out.writeUInt32BE(zlib.crc32(body) >>> 0, body.length + 4);
      return out;
    };
    const head = Buffer.alloc(13);
    head.writeUInt32BE(this.w, 0);
    head.writeUInt32BE(this.h, 4);
    head.set([8, 6, 0, 0, 0], 8);
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
  }
}

const shade = (color: string, k: number) => {
  const n = parseInt(color.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(k >= 0 ? v + (255 - v) * k : v * (1 + k)))));
  return "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
};

/** kafelki 8x8: 40 w rzędzie (numer = materiał), rzędy 2 i 3 to te same bloki coraz bardziej popękane */
function tileSheet(): Picture {
  const grid = kopalniaGrid();
  const pic = new Picture(40 * 8, 3 * 8);
  const cracks: [number, number][][] = [
    [],
    [[3, 1], [3, 2], [4, 3], [4, 4], [5, 5]],
    [[3, 1], [3, 2], [4, 3], [4, 4], [5, 5], [6, 5], [1, 4], [2, 4], [3, 5], [2, 6], [6, 2], [5, 3]],
  ];
  for (const m of grid.mats) {
    const ore = m.id >= 10 && m.id <= 19;
    const base = ore ? "#3b3f4a" : m.color;
    for (let stage = 0; stage < 3; stage++) {
      const x0 = (m.id - 1) * 8, y0 = stage * 8;
      for (let y = 0; y < 8; y++)
        for (let x = 0; x < 8; x++) {
          const r = hash3(x, y, m.id);
          let k = r < 0.16 ? -0.16 : r > 0.88 ? 0.12 : 0;
          if (y === 0 || x === 0) k += 0.07;
          if (y === 7 || x === 7) k -= 0.14;
          pic.dot(x0 + x, y0 + y, shade(base, k));
        }
      if (ore) {
        for (const [x, y, w, h] of [[1, 1, 3, 2], [4, 4, 3, 3], [2, 5, 2, 2]]) {
          pic.rect(x0 + x, y0 + y, w, h, m.color);
          pic.dot(x0 + x, y0 + y, shade(m.color, 0.55));
          pic.dot(x0 + x + w - 1, y0 + y + h - 1, shade(m.color, -0.35));
        }
      }
      if (m.id === 30) pic.rect(x0 + 1, y0 + 1, 2, 2, "#59627a");
      for (const [x, y] of cracks[stage]) pic.dot(x0 + x, y0 + y, "#0b0a0e");
    }
  }
  return pic;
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
const LEGS_STAND = ["....KOOKOOK.....", "....KOOKOOK.....", "....KOOKOOK.....", "....KOOKOOK.....", "....KOOKOOK.....", "....KBBKBBK.....", "....KBBKBBBK....", "....KKKKKKKK....", "................"];
const LEGS_WALK = ["....KOOKOOK.....", "...KOOK.KOOK....", "...KOOK..KOOK...", "..KOOK....KOOK..", "..KOOK....KOOK..", "..KBBK....KBBK..", ".KBBBK....KBBBK.", ".KKKKK....KKKKK.", "................"];
const FLY = [...HEAD.slice(0, 13), ".FRFKooooK......", ".RFRKOOKOOK.....", "..F.KOOKOOK.....", "..R.KOOKOOK.....", "....KBBKBBK.....", "....KBBKBBK.....", "....KKKKKKK....."];
const FALL = [...HEAD, LEGS_STAND[0], "...KOOK.KOOK....", "...KOOK.KOOK....", "...KBBK.KBBK....", "...KBBK.KBBK....", "...KKKK.KKKK...."];

/** arkusz 4 klatek 16x24: stoi, krok, leci, spada */
function miner(suit: string, suitDark: string): Picture {
  const pal: Record<string, string> = { K: "#1a1420", Y: "#ffcc33", y: "#c79a1a", L: "#fffbe0", S: "#f2c29b", G: "#2ad4ff", O: suit, o: suitDark, P: "#8d96a8", p: "#555c6e", B: "#3a2a20", W: "#eeeeee", F: "#ffe066", R: "#ff6a1f" };
  const pic = new Picture(64, 24);
  [[...HEAD, ...LEGS_STAND], [...HEAD, ...LEGS_WALK], FLY, FALL].forEach((rows, f) =>
    rows.slice(0, 24).forEach((row, y) => [...row.slice(0, 16)].forEach((ch, x) => pal[ch] && pic.dot(f * 16 + x, y, pal[ch]))),
  );
  return pic;
}

/** warsztat w bazie: blaszany domek z szyldem, kominem i lampą */
function workshop(): Picture {
  const p = new Picture(96, 64);
  p.rect(6, 20, 84, 44, "#3b4354");
  p.rect(6, 20, 84, 4, "#59627a");
  p.poly([[2, 22], [48, 4], [94, 22]], "#7a3b2e");
  p.poly([[8, 22], [48, 7], [88, 22]], "#a24c35");
  p.rect(70, 2, 8, 14, "#2b2f3a");
  p.rect(69, 0, 10, 3, "#444b5c");
  p.rect(14, 34, 22, 30, "#2a2016");
  p.rect(16, 36, 18, 28, "#5b3d24");
  p.rect(30, 48, 2, 3, "#ffcc33");
  p.rect(46, 32, 34, 16, "#101624");
  p.rect(48, 34, 30, 12, "#ffb84a");
  p.rect(48, 34, 30, 5, "#ffd98a");
  p.rect(62, 34, 2, 12, "#101624");
  p.rect(40, 25, 44, 6, "#1b2230");
  ["#ffd23f", "#4fc3ff", "#ff3b5c", "#b6fff2", "#f6a8ff"].forEach((c, i) => p.rect(42 + i * 8, 26, 6, 4, c));
  p.rect(86, 30, 4, 4, "#fffbe0");
  p.rect(0, 60, 96, 4, "#20242e");
  return p;
}

/** maszt wiertniczy obok bazy (ozdoba) */
function rig(): Picture {
  const p = new Picture(32, 80);
  for (const d of [0, 1]) {
    p.line(6 + d, 79, 14 + d, 4, "#7d8699");
    p.line(18 + d, 4, 26 + d, 79, "#7d8699");
  }
  for (const [a, b, c, d] of [[9, 60, 23, 44], [10, 44, 22, 28], [12, 28, 20, 14], [23, 60, 9, 44], [22, 44, 10, 28], [20, 28, 12, 14]]) p.line(a, b, c, d, "#555c6e");
  p.rect(12, 0, 8, 5, "#ff7a2f");
  p.rect(15, 5, 2, 60, "#c79a1a");
  p.rect(4, 74, 24, 6, "#3b4354");
  return p;
}

// ---------- projekt ----------

function kopalniaWnFiles(): Record<string, Buffer> {
  const grid = kopalniaGrid();
  const cells = new Uint8Array(grid.cols * grid.rows);
  generateGrid(grid, cells);
  const project = {
    name: KOPALNIA_NAME,
    width: 640,
    height: 360,
    mainScene: "scenes/main.scene.json",
    font: "nunito",
    net: { enabled: true, maxPlayers: 20, movement: { maxSpeed: 560, burst: 0.8, tolerance: 24, bounds: [0, -1400, grid.cols * grid.cell, grid.rows * grid.cell], entity: "Gracz" } },
    touch: {
      mode: "auto",
      stick: { x: 0.13, y: 0.72, radius: 0.19 },
      buttons: [],
      aim: { label: "KOP", x: 0.87, y: 0.72, radius: 0.19 },
    },
  };
  const solid = [...Array(120)].map((_, i) => i + 1);
  const wall = (name: string, x: number, y: number, w: number, h: number) => ({ name, x, y, w, h, body: { type: "static" } });
  const W = grid.cols * grid.cell;
  const scene = {
    background: "#0a1026",
    gravity: [0, 620],
    script: "scripts/kopalnia.wl",
    entities: [
      // prostokąt kolizji górnika; rysuje go skrypt (draw_image), żeby był 16x24 przy wąskiej kolizji
      { name: "Gracz", x: 1260, y: -20, w: 8, h: 22, body: { type: "dynamic", step: 9 } },
      wall("Sufit", W / 2, -1432, W + 128, 64),
      wall("Ściana lewa", -32, -700, 64, 1416),
      wall("Ściana prawa", W + 32, -700, 64, 1416),
    ],
    tilemaps: [{ name: "teren", x: 0, y: 0, tileWidth: grid.cell, tileHeight: grid.cell, image: "assets/tiles.png", cols: grid.cols, solid, data: "@DATA@" }],
  };
  const sceneText = JSON.stringify(scene, null, 1).replace('"@DATA@"', "[" + cells.join(",") + "]");
  return {
    "project.json": Buffer.from(JSON.stringify(project, null, 2)),
    "scenes/main.scene.json": Buffer.from(sceneText),
    "scripts/kopalnia.wl": Buffer.from(fs.readFileSync(path.join(root, "scripts", "kopalnia-wn", "kopalnia.wl"), "utf8").replace(/\r\n/g, "\n")),
    "assets/tiles.png": tileSheet().png(),
    "assets/miner0.png": miner("#ff7a2f", "#c4521b").png(),
    "assets/miner1.png": miner("#36a3ff", "#1f6bb8").png(),
    "assets/miner2.png": miner("#5fd36a", "#2f9a3d").png(),
    "assets/workshop.png": workshop().png(),
    "assets/rig.png": rig().png(),
  };
}

function kopalniaWnGameFile(): string {
  const files = Object.fromEntries(Object.entries(kopalniaWnFiles()).map(([name, data]) => [name, data.toString("base64")]));
  const pack = JSON.stringify({ format: "waternelo-pack", version: 1, files });
  return makeGameFile(
    { name: KOPALNIA_NAME, description: KOPALNIA_DESCRIPTION, maxPlayers: 20 },
    { ...emptyWorld(), parts: [], scripts: [], mode: "wn", wn: { pack }, genre: "adventure" },
  );
}

if (process.argv.includes("--stdout")) process.stdout.write(kopalniaWnGameFile());
else {
  const out = path.join(root, "games", KOPALNIA_WN_FILE);
  const text = kopalniaWnGameFile();
  fs.writeFileSync(out, text);
  console.log(`Zapisano ${out} (${(text.length / 1024).toFixed(0)} KB)`);
}
