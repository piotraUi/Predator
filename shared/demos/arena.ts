// Arena: walka w kamiennym koloseum o zachodzie słońca. Rundy po 3 minuty, licznik pokonań i serii,
// tablica wyników na koniec rundy, statystyki zapisywane na koncie gracza i odznaki.
// Mapa: piaskowa arena 116 x 116 w murach z blankami, 4 baszty z pochodniami, środkowe wzgórze z rampami,
// dwie kładki przy murach (wejście po schodach albo trampolinie), skrzynie, beczki i murki jako osłony.
import type { BadgeDef, Part, ToolDef, WorldData, WorldScript } from "../types.ts";
import type { GuiDef, GuiEl } from "../gui.ts";
import { makePart, makeTool, newId, welcomeBadge } from "../world.ts";
import { synth } from "./kit.ts";

/** długość rundy i przerwy (s) */
export const ROUND = 180;
export const BREAK = 10;
/** środki spawnów (rogi areny) */
export const SPAWNS: [number, number][] = [[-46, -46], [46, -46], [-46, 46], [46, 46]];
const HALF = 58;
const WALL_H = 12;

export function buildArena(tools: { rifle: ToolDef; hammer: ToolDef; medkit: ToolDef; coffee: ToolDef }) {
  const parts: Part[] = [];
  const add = (p: Partial<Part>) => {
    const part = makePart(p);
    parts.push(part);
    return part;
  };
  /** klocek stojący na ziemi (y = spód) */
  const block = (name: string, x: number, bottom: number, z: number, sx: number, sy: number, sz: number, color: string, o: Partial<Part> = {}) =>
    add({ name, x, y: bottom + sy / 2, z, sx, sy, sz, color, ...o });
  const FLOOR = 0.5;

  // ---------- ziemia, piasek areny, ścieżka dookoła ----------
  add({ name: "Podłoże", x: 0, y: -0.5, z: 0, sx: 400, sy: 1, sz: 400, color: "#6a994e", texture: "grass" });
  add({ name: "Piasek", x: 0, y: 0.25, z: 0, sx: HALF * 2, sy: 0.5, sz: HALF * 2, color: "#e9c98b", texture: "sand" });
  add({ name: "Ścieżka", x: 0, y: 0.05, z: 0, sx: HALF * 2 + 16, sy: 0.1, sz: HALF * 2 + 16, color: "#b5a48b", texture: "cobble" });
  // znak areny na środku (koło i ring)
  add({ name: "Herb", shape: "cylinder", x: 0, y: 0.52, z: 26, sx: 10, sy: 0.05, sz: 10, color: "#c1121f" });
  add({ name: "Herb", shape: "cylinder", x: 0, y: 0.52, z: -26, sx: 10, sy: 0.05, sz: 10, color: "#1d4e89" });

  // ---------- mury z blankami ----------
  const wall = (x: number, z: number, sx: number, sz: number) => {
    block("Mur", x, 0, z, sx, WALL_H, sz, "#a89f91", { texture: "brick" });
    block("Gzyms", x, WALL_H, z, sx + (sx > sz ? 0 : 1), 0.6, sz + (sz > sx ? 0 : 1), "#8d8478", { texture: "stone" });
    const along = sx > sz;
    const len = along ? sx : sz;
    for (let t = -len / 2 + 2; t <= len / 2 - 2; t += 5) {
      block("Blanka", along ? x + t : x, WALL_H + 0.6, along ? z : z + t, along ? 2.4 : 2, 2, along ? 2 : 2.4, "#9b9285", { texture: "stone" });
    }
  };
  wall(0, -HALF - 1, HALF * 2 + 4, 2);
  wall(0, HALF + 1, HALF * 2 + 4, 2);
  wall(-HALF - 1, 0, 2, HALF * 2);
  wall(HALF + 1, 0, 2, HALF * 2);
  // niewidzialna bariera - nikt nie wyskoczy poza arenę
  for (const [x, z, sx, sz] of [[0, -HALF - 2.5, HALF * 2 + 8, 1], [0, HALF + 2.5, HALF * 2 + 8, 1], [-HALF - 2.5, 0, 1, HALF * 2 + 8], [HALF + 2.5, 0, 1, HALF * 2 + 8]] as const)
    block("Bariera", x, WALL_H, z, sx, 40, sz, "#ffffff", { transparency: 1 });
  // brama (dekoracja na murze północnym i południowym)
  for (const z of [-HALF - 0.4, HALF + 0.4]) {
    block("Brama", 0, FLOOR, z, 10, 8, 0.6, "#5c3d2e", { texture: "planks" });
    block("Łuk bramy", 0, 8.5, z, 12, 1.4, 1, "#8d8478", { texture: "stone" });
  }

  // ---------- baszty w rogach z pochodniami ----------
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    const x = sx * (HALF + 1), z = sz * (HALF + 1);
    block("Baszta", x, 0, z, 10, 18, 10, "#9c9286", { shape: "cylinder", texture: "stone" });
    block("Daszek baszty", x, 18, z, 11, 0.6, 11, "#7a2e2e", { shape: "cylinder" });
    block("Daszek baszty", x, 18.6, z, 7, 3, 7, "#8e3b3b", { shape: "cylinder" });
    block("Iglica", x, 21.6, z, 1.2, 3, 1.2, "#ffd166", { shape: "cylinder", material: "metal" });
    // chorągiew w kolorze drużyny rogu
    const flag = ["#e63946", "#457b9d", "#2a9d8f", "#f4a261"][(sx + 1) + (sz + 1) / 2];
    add({ name: "Chorągiew", x: x + 1.6, y: 23.5, z, sx: 2.6, sy: 1.6, sz: 0.1, color: flag });
  }
  // pochodnie na murach (ogień + światło)
  const torch = (x: number, z: number) => {
    add({ name: "Uchwyt pochodni", shape: "cylinder", x, y: 6.5, z, sx: 0.5, sy: 1.6, sz: 0.5, color: "#3b2a20" });
    add({ name: "Pochodnia", shape: "sphere", x, y: 7.6, z, sx: 0.8, sy: 0.8, sz: 0.8, color: "#ff9f1c", material: "neon", emitter: "fire", collide: false, light: { color: "#ffb347", range: 26, brightness: 1.4 } });
  };
  for (const t of [-36, 0, 36]) {
    torch(t, -HALF + 0.6);
    torch(t, HALF - 0.6);
  }
  // sztandary na murach wschodnim i zachodnim
  for (const s of [-1, 1])
    for (const z of [-30, 30]) {
      add({ name: "Sztandar", x: s * (HALF - 0.1), y: 7, z, sx: 0.1, sy: 7, sz: 3.6, color: s < 0 ? "#c1121f" : "#1d4e89" });
      add({ name: "Sztandar", x: s * (HALF - 0.15), y: 7.5, z, sx: 0.1, sy: 1.6, sz: 1.6, color: "#ffd166", material: "neon" });
    }

  // ---------- spawny w rogach z osłoną w kształcie litery L ----------
  const SPAWN_COLORS = ["#e63946", "#457b9d", "#2a9d8f", "#f4a261"];
  SPAWNS.forEach(([x, z], i) => {
    add({ name: "Spawn", kind: "spawn", x, y: FLOOR + 0.1, z, sx: 7, sy: 0.2, sz: 7, color: SPAWN_COLORS[i], texture: "checker" });
    const sx = Math.sign(x), sz = Math.sign(z);
    block("Osłona spawnu", x - sx * 7, FLOOR, z - sz * 1, 1.5, 3.5, 9, "#8d8478", { texture: "stone" });
    block("Osłona spawnu", x - sx * 1, FLOOR, z - sz * 7, 9, 3.5, 1.5, "#8d8478", { texture: "stone" });
  });

  // ---------- środkowe wzgórze z rampami ----------
  const HILL = 6;
  block("Wzgórze", 0, FLOOR, 0, 18, HILL, 18, "#8d8478", { texture: "stone" });
  block("Szczyt", 0, FLOOR + HILL, 0, 18.4, 0.4, 18.4, "#cfc6b8", { texture: "tiles" });
  // rampy z północy i południa (klin: wysoka strona przy wzgórzu)
  add({ name: "Rampa", shape: "wedge", x: 0, y: FLOOR + HILL / 2, z: -16, sx: 7, sy: HILL, sz: 14, ry: 0, color: "#a89f91", texture: "cobble" });
  add({ name: "Rampa", shape: "wedge", x: 0, y: FLOOR + HILL / 2, z: 16, sx: 7, sy: HILL, sz: 14, ry: 180, color: "#a89f91", texture: "cobble" });
  // schody ze wschodu i zachodu
  for (const s of [-1, 1])
    for (let k = 0; k < 5; k++) block("Schody", s * (9 + 1.2 + (4 - k) * 2), FLOOR, 0, 2.2, (k + 1) * 1.2, 6, "#b5ab9c", { texture: "stone" });
  // kolumny i murki na szczycie (osłona dla strzelca)
  for (const [x, z] of [[-7.5, -7.5], [7.5, -7.5], [-7.5, 7.5], [7.5, 7.5]] as const)
    block("Kolumna", x, FLOOR + HILL + 0.4, z, 1.6, 4, 1.6, "#e0d6c6", { shape: "cylinder", texture: "stone" });
  block("Murek", 0, FLOOR + HILL + 0.4, -6, 6, 1.4, 0.8, "#a89f91", { texture: "brick" });
  block("Murek", 0, FLOOR + HILL + 0.4, 6, 6, 1.4, 0.8, "#a89f91", { texture: "brick" });

  // ---------- kładki przy murach wschodnim i zachodnim ----------
  const DECK = 8;
  for (const s of [-1, 1]) {
    const x = s * (HALF - 3.5);
    block("Kładka", x, DECK - 0.6, 0, 6, 0.6, 44, "#7f5539", { texture: "planks" });
    for (const z of [-20, -6, 6, 20]) block("Podpora", x, FLOOR, z, 0.8, DECK - 1.1, 0.8, "#5c3d2e", { texture: "planks" });
    block("Barierka", x - s * 3, DECK, 0, 0.3, 1.2, 44, "#5c3d2e");
    // schody na kładkę od południa (stopnie co 1,2)
    for (let k = 0; k < 6; k++) block("Stopień", x, FLOOR, 22 + 1.8 + (5 - k) * 1.8 - 0.9, 6, (k + 1) * 1.25, 1.8, "#9c6644", { texture: "planks" });
    // trampolina od północy
    add({ name: "Trampolina", kind: "bounce", x: x - s * 1, y: FLOOR + 0.3, z: -27, sx: 4, sy: 0.6, sz: 4, color: "#ff4dd2", material: "neon" });
  }

  // ---------- osłony: skrzynie, beczki, murki, złamane kolumny ----------
  const crate = (x: number, z: number, n = 1) => {
    for (let k = 0; k < n; k++) block("Skrzynia", x + (k % 2) * 0.4, FLOOR + k * 3, z, 3, 3, 3, "#b07d48", { texture: "planks", ry: k * 15 });
  };
  const barrel = (x: number, z: number) => block("Beczka", x, FLOOR, z, 2, 2.6, 2, "#8b5a2b", { shape: "cylinder", texture: "planks" });
  const lowWall = (x: number, z: number, along: boolean) => block("Murek", x, FLOOR, z, along ? 9 : 1.4, 3, along ? 1.4 : 9, "#a89f91", { texture: "brick" });
  const column = (x: number, z: number, h: number) => block("Kolumna", x, FLOOR, z, 2.4, h, 2.4, "#ddd3c3", { shape: "cylinder", texture: "stone" });
  // układ symetryczny: każdy róg dostaje to samo
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    crate(sx * 28, sz * 14, 2);
    crate(sx * 31.5, sz * 15, 1);
    barrel(sx * 26, sz * 18);
    barrel(sx * 24, sz * 17);
    lowWall(sx * 16, sz * 32, true);
    lowWall(sx * 38, sz * 30, false);
    column(sx * 22, sz * 40, 7);
    column(sx * 30, sz * 40, 3.5);
    crate(sx * 44, sz * 22, 1);
    barrel(sx * 12, sz * 46);
  }
  // przewrócona kolumna na osi wschód-zachód
  for (const s of [-1, 1]) add({ name: "Leżąca kolumna", shape: "cylinder", x: s * 30, y: FLOOR + 1.2, z: 0, sx: 2.4, sy: 10, sz: 2.4, rz: 90, color: "#ddd3c3", texture: "stone" });

  // ---------- pola z broniami ----------
  const pad = (tool: ToolDef, x: number, z: number, top = FLOOR) => {
    block("Cokół", x, top, z, 3.6, 0.3, 3.6, "#5a5a66", { texture: "metal" });
    add({ name: "Narzędzie " + tool.name, kind: "pickup", toolId: tool.id, x, y: top + 0.55, z, sx: 3, sy: 0.4, sz: 3, color: "#ffd24a", material: "neon", collide: false, label: tool.name });
  };
  pad(tools.rifle, 0, 0, FLOOR + HILL + 0.4);
  pad(tools.hammer, -40, 0);
  pad(tools.medkit, 40, 0);
  pad(tools.coffee, 0, -40);
  pad(tools.medkit, 0, 40);

  // ---------- trybuny za murami (widać je z góry, robią klimat) ----------
  for (const s of [-1, 1])
    for (let k = 0; k < 4; k++) {
      const z = s * (HALF + 6 + k * 3);
      block("Trybuna", 0, 0, z, 80, 3 + k * 3, 3, k % 2 ? "#b5ab9c" : "#a89f91", { texture: "stone" });
      for (let i = -36; i <= 36; i += 6) block("Kibic", i + ((k * 7) % 5) - 2, 3 + k * 3, z, 1.2, 1.6, 1.2, ["#e63946", "#457b9d", "#ffd166", "#2a9d8f", "#f4a261"][(i / 6 + k + 6) % 5]);
    }

  // znicze przy wzgórzu (ogień i ciepłe światło nad środkiem areny)
  for (const [x, z] of [[-10, -10], [10, -10], [-10, 10], [10, 10]] as const) {
    block("Misa znicza", x, FLOOR, z, 1.6, 1.4, 1.6, "#5c3d2e", { shape: "cylinder", texture: "stone" });
    add({ name: "Znicz", shape: "sphere", x, y: FLOOR + 1.8, z, sx: 1, sy: 1, sz: 1, color: "#ff9f1c", material: "neon", emitter: "fire", collide: false, light: { color: "#ffb347", range: 22, brightness: 1.1 } });
  }

  return parts;
}

function arenaScript() {
  const spawns = SPAWNS.map(([x, z]) => `{ ${x}, 3, ${z} }`).join(", ");
  return `-- Arena: rundy, pokonania, serie, tablica wyników, zapis statystyk i odznaki.
local RUNDA = ${ROUND}
local PRZERWA = ${BREAK}
local SPAWNY = { ${spawns} }
local stan = {}        -- gracz -> statystyki
local koniecRundy = time() + RUNDA
local przerwa = false

local function zapisz(p)
  local s = stan[p]
  if not s then return end
  saveData(p, "pokonania", s.razem)
  saveData(p, "wygrane", s.wygrane)
  saveData(p, "seria", s.najSeria)
end

local function lider()
  local top = topPlayers(1)
  local p = top[1]
  if p and stan[p] and stan[p].kille > 0 then return p end
  return nil
end

local function hud(p)
  local s = stan[p]
  if not s then return end
  setGuiText(p, "HUD", "Kille", "⚔ " .. s.kille)
  setGuiText(p, "HUD", "Smierci", "💀 " .. s.smierci)
  setGuiText(p, "HUD", "Seria", "🔥 " .. s.seria)
end

local function hudLider()
  local l = lider()
  setGuiText(nil, "HUD", "Lider", l and ("👑 " .. playerName(l) .. " (" .. stan[l].kille .. ")") or "👑 Lider: -")
end

local function feed(tekst)
  setGuiText(nil, "HUD", "Feed", tekst)
  after(4, function() setGuiText(nil, "HUD", "Feed", "") end)
end

local function menu(p)
  local s = stan[p]
  setGuiText(p, "Menu", "Staty", "🏆 Wygrane: " .. s.wygrane .. "   ⚔ Pokonania: " .. s.razem .. "   🔥 Seria: " .. s.najSeria)
  showGui(p, "Menu")
end

local function naSpawn(p)
  local c = choice(SPAWNY)
  teleport(p, c[1], c[2], c[3])
end

onPlayerJoin(function(p)
  stan[p] = {
    kille = 0, smierci = 0, seria = 0,
    razem = loadData(p, "pokonania", 0),
    wygrane = loadData(p, "wygrane", 0),
    najSeria = loadData(p, "seria", 0),
  }
  setScore(p, 0)
  hud(p)
  hudLider()
  menu(p)
end)

onPlayerLeave(function(p)
  zapisz(p)
  stan[p] = nil
  hudLider()
end)

onDied(function(p, killer)
  local s = stan[p]
  if not s then return end
  s.smierci = s.smierci + 1
  if s.seria >= 3 and killer ~= "" and stan[killer] then
    feed("🛡 " .. playerName(killer) .. " przerwał(a) serię " .. playerName(p) .. "!")
  end
  s.seria = 0
  hud(p)
  if przerwa or killer == "" or killer == p or not stan[killer] then return end
  local k = stan[killer]
  k.kille = k.kille + 1
  k.razem = k.razem + 1
  k.seria = k.seria + 1
  if k.seria > k.najSeria then k.najSeria = k.seria end
  addScore(killer, 1)
  playSound(killer, "pokonanie")
  awardBadge(killer, "Pierwsze pokonanie")
  if k.seria == 3 then feed("🔥 " .. playerName(killer) .. " ma serię 3!") end
  if k.seria == 5 then
    feed("⚡ " .. playerName(killer) .. " jest niepowstrzymany! Seria 5!")
    awardBadge(killer, "Niepowstrzymany")
  end
  if k.razem >= 50 then awardBadge(killer, "Weteran areny") end
  zapisz(killer)
  hud(killer)
  hudLider()
end)

onRespawn(function(p)
  if stan[p] then tell(p, "Wracasz do walki! Złote pola dają bronie i apteczki.") end
end)

local function koniec()
  przerwa = true
  playSound(nil, "koniec")
  local top = topPlayers(3)
  local miejsca = { "🥇", "🥈", "🥉" }
  for i = 1, 3 do
    local p = top[i]
    local tekst = "-"
    if p and stan[p] then tekst = miejsca[i] .. " " .. playerName(p) .. " - " .. stan[p].kille .. " ⚔" end
    setGuiText(nil, "Wynik", "Miejsce" .. i, tekst)
  end
  local w = top[1]
  if w and stan[w] and stan[w].kille > 0 then
    stan[w].wygrane = stan[w].wygrane + 1
    zapisz(w)
    awardBadge(w, "Zwycięzca rundy")
    setGuiText(nil, "Wynik", "Zwyciezca", "🏆 Wygrywa " .. playerName(w) .. "!")
    say("🏆 Rundę wygrywa " .. playerName(w) .. "!")
  else
    setGuiText(nil, "Wynik", "Zwyciezca", "Nikt nikogo nie pokonał - remis!")
  end
  for _, p in ipairs(getPlayers()) do
    local s = stan[p]
    if s then setGuiText(p, "Wynik", "Twoje", "Ty: " .. s.kille .. " ⚔  " .. s.smierci .. " 💀") end
  end
  showGui(nil, "Wynik")
end

local function nowaRunda()
  przerwa = false
  koniecRundy = time() + RUNDA
  for _, p in ipairs(getPlayers()) do
    local s = stan[p]
    if s then
      s.kille, s.smierci, s.seria = 0, 0, 0
      setScore(p, 0)
      hud(p)
      setHealth(p, 100)
      naSpawn(p)
    end
  end
  hideGui(nil, "Wynik")
  playSound(nil, "runda")
  hudLider()
  feed("⚔ Nowa runda! Walka trwa " .. formatTime(RUNDA) .. ".")
end

every(1, function()
  local zostalo = math.max(0, math.floor(koniecRundy - time()))
  if przerwa then
    setGuiText(nil, "HUD", "Czas", "⏳ Nowa runda za " .. math.max(0, math.floor(koniecRundy + PRZERWA - time())))
    if time() >= koniecRundy + PRZERWA then nowaRunda() end
  else
    setGuiText(nil, "HUD", "Czas", "⏱ " .. formatTime(zostalo))
    if zostalo == 30 then feed("⏰ Zostało 30 sekund!") end
    if zostalo <= 0 then koniec() end
  end
end)

onGuiClick(function(p, gui, button)
  if gui == "Menu" and button == "Walcz" then
    hideGui(p, "Menu")
    tell(p, "⚔ Masz miecz i pistolet (klawisze 1 i 2). Na wzgórzu leży karabin!")
  elseif gui == "HUD" and button == "Staty" then
    if stan[p] then menu(p) end
  elseif gui == "Wynik" and button == "Ok" then
    hideGui(p, "Wynik")
  end
end)
`;
}

function guis(): GuiDef[] {
  let id = 0;
  const el = (type: GuiEl["type"], name: string, x: number, y: number, w: number, h: number, o: Partial<GuiEl> = {}): GuiEl => ({ id: `ar${++id}`, type, name, x, y, w, h, ...o });
  // styl "Pergamin": jasne okna z brązową ramką, czerwone przyciski, czcionka fantasy
  const TXT = "#3d2a12";
  const text = (name: string, x: number, y: number, w: number, h: number, t: string, size: number, color = TXT, o: Partial<GuiEl> = {}) =>
    el("text", name, x, y, w, h, { text: t, fontSize: size, color, align: "center", bold: true, font: "fantasy", ...o });
  const button = (name: string, x: number, y: number, w: number, h: number, t: string, bg: string, size = 28, o: Partial<GuiEl> = {}) =>
    el("button", name, x, y, w, h, { text: t, fontSize: size, bold: true, color: "#fff3d6", bg, bg2: "#5e1f18", radius: 6, border: "#7a5527", borderWidth: 4, font: "fantasy", ...o });
  const window = (x: number, y: number, w: number, h: number) => el("frame", "Okno", x, y, w, h, { bg: "#f4e3b5", bg2: "#d9bd82", border: "#7a5527", borderWidth: 6, radius: 6 });
  const tag = (name: string, x: number, y: number, w: number, h: number) => el("frame", name, x, y, w, h, { bg: "#1a120b", bgOpacity: 0.6, radius: 10, border: "#7a5527", borderWidth: 2 });
  return [
    {
      id: "arHud", name: "HUD", open: true,
      elements: [
        // u góry na środku: czas rundy i lider
        tag("TloCzas", 37, 11, 26, 9),
        text("Czas", 37, 11.3, 26, 5, "⏱ 3:00", 28, "#ffe8b0"),
        text("Lider", 37, 16, 26, 4, "👑 Lider: -", 16, "#ffd166", { font: undefined }),
        text("Feed", 25, 21, 50, 5, "", 20, "#ffffff", { font: undefined }),
        // lewa krawędź pod czatem: moje statystyki
        tag("TloStaty", 1.5, 34, 14, 17),
        text("Kille", 2, 34.5, 13, 5, "⚔ 0", 24, "#ffffff"),
        text("Smierci", 2, 39.5, 13, 5, "💀 0", 24, "#ff9b9b"),
        text("Seria", 2, 44.5, 13, 5, "🔥 0", 24, "#ffd166"),
        button("Staty", 1.5, 52.5, 14, 7, "📜 Statystyki", "#8c2f24", 16, { borderWidth: 3 }),
      ],
    },
    {
      id: "arMenu", name: "Menu", open: true, modal: true,
      elements: [
        window(20, 12, 60, 74),
        el("frame", "Deska", 32, 8, 36, 12, { bg: "#8c2f24", bg2: "#5e1f18", border: "#7a5527", borderWidth: 5, radius: 6 }),
        text("Tytul", 32, 8, 36, 12, "⚔ ARENA ⚔", 52, "#fff3d6"),
        text("Opis", 23, 24, 54, 6, "Walcz w koloseum! Runda trwa 3 minuty.", 24),
        text("Zasada1", 23, 31, 54, 5, "🗡 Miecz i pistolet masz od startu (1 i 2)", 20, TXT, { font: undefined }),
        text("Zasada2", 23, 36, 54, 5, "🟨 Złote pola: karabin, młot, apteczka, kawa", 20, TXT, { font: undefined }),
        text("Zasada3", 23, 41, 54, 5, "👑 Najwięcej pokonań na koniec rundy = zwycięstwo", 20, TXT, { font: undefined }),
        text("Staty", 23, 49, 54, 6, "", 20, "#8c2f24"),
        button("Walcz", 36, 59, 28, 12, "▶ Walcz!", "#8c2f24", 38),
        button("Zamknij", 42, 74, 16, 8, "✖", "#555a70", 22, { bg2: "#33364a", action: { type: "close" } }),
      ],
    },
    {
      id: "arWynik", name: "Wynik", open: false, modal: false,
      elements: [
        window(26, 20, 48, 58),
        text("Tytul", 26, 22, 48, 10, "🏁 Koniec rundy", 44),
        text("Zwyciezca", 28, 32, 44, 7, "", 26, "#8c2f24"),
        text("Miejsce1", 30, 40, 40, 6, "-", 24),
        text("Miejsce2", 30, 46, 40, 6, "-", 22),
        text("Miejsce3", 30, 52, 40, 6, "-", 22),
        text("Twoje", 30, 59, 40, 5, "", 20, "#5a4320", { font: undefined }),
        button("Ok", 40, 66, 20, 9, "OK", "#8c2f24", 26),
      ],
    },
  ];
}

const script = (name: string, source: string): WorldScript => ({ id: newId(), name, type: "lua", enabled: true, source });
const badge = (name: string, icon: string, description: string, reward: number): BadgeDef => ({ id: newId(), name, icon, description, trigger: "script", reward });

/** Arena - przykładowa gra walki: miecz i pistolet od startu, reszta broni na złotych polach */
export function demoArena(): WorldData {
  const sword = makeTool("Miecz", { starter: true });
  const pistol = makeTool("Pistolet", { starter: true });
  const rifle = makeTool("Karabin");
  const hammer = makeTool("Młot");
  const medkit = makeTool("Apteczka");
  const coffee = makeTool("Kawa");
  return {
    parts: buildArena({ rifle, hammer, medkit, coffee }),
    scripts: [script("Arena", arenaScript())],
    guis: guis(),
    skyColor: "#ffb57a",
    skybox: "sunset",
    atmosphere: { hour: 18.4, cycle: 0, wind: 0.25 },
    light: { brightness: 0.9, fog: 600, flashlight: false },
    gravity: 196.2,
    tools: [sword, pistol, rifle, hammer, medkit, coffee],
    pvp: true,
    genre: "fight",
    characters: [],
    animations: [],
    sounds: [
      { id: "ar-muzyka", name: "Wyścig gokartów", url: "/music/wyscig-gokartow.mp3", volume: 0.3 },
      { id: "ar-pokonanie", name: "pokonanie", volume: 0.6, url: synth([[784, 0.06, 0.6, "square"], [1175, 0.14, 0.6, "square"]]) },
      { id: "ar-runda", name: "runda", volume: 0.7, url: synth([[392, 0.15, 0.7], [523, 0.15, 0.7], [784, 0.35, 0.7]]) },
      { id: "ar-koniec", name: "koniec", volume: 0.7, url: synth([[784, 0.15, 0.7], [659, 0.15, 0.7], [523, 0.15, 0.7], [1047, 0.5, 0.7]]) },
    ],
    music: "Wyścig gokartów",
    badges: [
      welcomeBadge(),
      badge("Pierwsze pokonanie", "🗡", "Pokonaj pierwszego przeciwnika", 3),
      badge("Niepowstrzymany", "⚡", "Pokonaj 5 przeciwników bez śmierci", 10),
      badge("Zwycięzca rundy", "🏆", "Wygraj rundę na arenie", 15),
      badge("Weteran areny", "🛡", "Pokonaj łącznie 50 przeciwników", 25),
    ],
  };
}
