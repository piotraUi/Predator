// Tor przeszkód: łatwy, kolorowy tor nad jeziorem lawy w kanionie - dla początkujących.
// 6 etapów (kamienie, tęczowe schody, ruchome platformy, znikające płytki, wirówka z trampoliną, belki),
// 5 punktów kontrolnych, 15 monet do zebrania, sklep z ulepszeniami, rekordy czasu i odznaki.
// Mapa powstaje z kodu. `route` to kolejne klocki, po których się idzie - test shared/sim/obby.test.ts
// sprawdza, że każdy skok jest wykonalny (fizyka: prędkość 16, skok 50 -> ok. 6,4 w górę, ok. 8 w dal).
import type { BadgeDef, CharacterDef, Part, WorldData, WorldScript } from "../types.ts";
import { DEFAULT_AVATAR } from "../catalog.ts";
import type { GuiDef, GuiEl } from "../gui.ts";
import { buildBlueprint } from "../blueprints/catalog.ts";
import { makePart, newId, welcomeBadge } from "../world.ts";
import { synth } from "./kit.ts";

export const STAGES = ["Kamienie nad lawą", "Tęczowe schody", "Ruchome platformy", "Znikające płytki", "Wirówka i trampolina", "Wąskie belki"];
export const COINS = 15;
/** ruchome platformy: oś x, środek, wychylenie, okres (s) */
export const MOVERS = [
  { name: "Platforma_1", x: 0, z: -125, amp: 5, period: 5, phase: 0 },
  { name: "Platforma_2", x: 0, z: -134, amp: 5, period: 5, phase: 0.5 },
  { name: "Platforma_3", x: 0, z: -143, amp: 5, period: 5, phase: 0 },
];
export const TILES = 8;

/** krok trasy: klocek, po którym się idzie (bounce = na następny leci się z trampoliny) */
export interface Step {
  name: string;
  x: number;
  z: number;
  top: number;
  sx: number;
  sz: number;
  round?: boolean;
  bounce?: boolean;
  moving?: boolean;
}

export function buildObby() {
  const parts: Part[] = [];
  const route: Step[] = [];
  const coins: [number, number, number][] = [];
  const add = (p: Partial<Part>) => {
    const part = makePart(p);
    parts.push(part);
    return part;
  };
  /** platforma o górze na wysokości `top` */
  const plat = (name: string, x: number, top: number, z: number, sx: number, sz: number, color: string, o: Partial<Part> = {}, step: Partial<Step> | false = {}) => {
    const sy = o.sy ?? 1;
    add({ name, x, y: top - sy / 2, z, sx, sy, sz, color, ...o });
    if (step !== false) route.push({ name, x, z, top, sx, sz, round: o.shape === "cylinder", ...step });
  };
  /** kamienny filar od lawy do spodu platformy */
  const pillar = (x: number, z: number, top: number, w: number) => {
    if (top < 3) return;
    add({ name: "Filar", shape: "cylinder", x, y: top / 2, z, sx: w, sy: top, sz: w, color: "#6d6875", texture: "stone" });
  };
  /** punkt kontrolny: zielona płyta z flagą i napisem etapu */
  const checkpoint = (i: number, z: number, top: number, sx = 12, sz = 10) => {
    plat("Podest", 0, top - 0.4, z, sx + 1, sz + 1, "#5a5a66", { texture: "concrete", sy: 1.2 }, false);
    plat(`Punkt_${i}`, 0, top, z, sx, sz, "#3ddc84", { texture: "tiles", sy: 0.4 });
    pillar(0, z, top - 1, 5);
    add({ name: "Maszt", shape: "cylinder", x: sx / 2 - 1, y: top + 3, z: z + sz / 2 - 1, sx: 0.3, sy: 6, sz: 0.3, color: "#e0e0e0", material: "metal" });
    add({ name: "Flaga", x: sx / 2 - 2.1, y: top + 5.2, z: z + sz / 2 - 1, sx: 2, sy: 1.3, sz: 0.1, color: "#3ddc84", material: "neon" });
    add({ name: "Tabliczka", x: -sx / 2 + 1.5, y: top + 1.6, z: z + sz / 2 - 0.8, sx: 2.6, sy: 1.6, sz: 0.3, color: "#2b2d42", label: `Etap ${i + 1}: ${STAGES[i]}` });
  };
  const coin = (x: number, top: number, z: number) => coins.push([x, top + 2, z]);

  // ---------- wyspa startowa ----------
  plat("Wyspa startowa", 0, 1, 0, 26, 24, "#5fb548", { texture: "grass", sy: 3 }, { name: "Wyspa startowa" });
  add({ name: "Spawn", kind: "spawn", x: 0, y: 1.1, z: 5, sx: 6, sy: 0.2, sz: 6, color: "#ffd24a", texture: "checker" });
  add({ name: "Ziemia wyspy", x: 0, y: -3, z: 0, sx: 24, sy: 5, sz: 22, color: "#7a5a3a", texture: "dirt" });
  // brama START
  for (const s of [-1, 1]) add({ name: "Brama", x: s * 6, y: 5, z: -9, sx: 1.6, sy: 8, sz: 1.6, color: "#ff6b6b", texture: "brick" });
  add({ name: "Brama", x: 0, y: 9.6, z: -9, sx: 13.6, sy: 1.6, sz: 1.8, color: "#ff6b6b", texture: "brick" });
  add({ name: "Napis START", x: 0, y: 9.6, z: -9.95, sx: 8, sy: 1.1, sz: 0.1, color: "#fff3b0", material: "neon", label: "START ▶" });
  add({ name: "Tablica", x: -8, y: 3.5, z: 2, sx: 5, sy: 3, sz: 0.4, ry: 30, color: "#3a2e2a", label: "Dojdź do złotej mety! Zielone płyty zapisują postęp" });
  add({ name: "Nogi tablicy", x: -8, y: 1.5, z: 2.2, sx: 4.4, sy: 1.2, sz: 0.3, ry: 30, color: "#6d4c41" });
  for (const [x, z, seed] of [[-10, 9, 3], [10, 8, 7], [10.5, -4, 11]] as const) {
    const t = buildBlueprint("tree", { size: "small" }, seed);
    for (const p of t?.parts ?? []) add({ ...(p as Partial<Part>), x: (p.x ?? 0) + x, y: (p.y ?? 0) + 1, z: (p.z ?? 0) + z });
  }
  for (const [x, z, seed] of [[-5, 10, 2], [6, 11, 5], [-11, -6, 9]] as const) {
    const f = buildBlueprint("flowers", {}, seed);
    for (const p of f?.parts ?? []) add({ ...(p as Partial<Part>), x: (p.x ?? 0) + x, y: (p.y ?? 0) + 1, z: (p.z ?? 0) + z });
  }

  // ---------- 1. Kamienie nad lawą ----------
  for (let i = 0; i < 6; i++) {
    const x = i % 2 ? 2 : -2;
    const z = -14 - 6.5 * i;
    const top = 1.5 + 0.5 * i;
    plat(`Kamień_${i + 1}`, x, top, z, 4, 4, ["#a1887f", "#8d6e63", "#bcaaa4"][i % 3], { shape: "cylinder", texture: "stone", sy: top + 0.5 });
    if (i === 2 || i === 5) coin(x, top, z);
  }
  checkpoint(1, -55, 4.5);

  // ---------- 2. Tęczowe schody ----------
  const RAINBOW = ["#ff595e", "#ff924c", "#ffca3a", "#8ac926", "#52a675", "#1982c4", "#6a4c93"];
  for (let i = 0; i < 7; i++) {
    const x = i % 2 ? -3 : 3;
    const z = -64 - 7 * i;
    const top = 6 + 1.5 * i;
    plat(`Schodek_${i + 1}`, x, top, z, 5, 5, RAINBOW[i], { material: i % 2 ? "plastic" : "neon" });
    if (i % 3 !== 2) coin(x, top, z);
  }
  checkpoint(2, -115, 15.5);

  // ---------- 3. Ruchome platformy ----------
  for (const m of MOVERS) {
    plat(m.name, m.x + m.amp * Math.sin(m.phase * 2 * Math.PI), 15.5, m.z, 6, 6, "#4cc9f0", { texture: "hazard" }, { moving: true, x: m.x });
    // szyny pokazują, gdzie jeździ platforma
    add({ name: "Szyna", x: m.x, y: 13.2, z: m.z, sx: m.amp * 2 + 6, sy: 0.3, sz: 0.4, color: "#adb5bd", material: "metal" });
  }
  coin(0, 15.5, -134);
  checkpoint(3, -155, 15.5);

  // ---------- 4. Znikające płytki ----------
  for (let i = 0; i < TILES; i++) {
    const x = [0, 1.5, -1, 1, -1.5, 0.5, -0.5, 1][i];
    const z = -162 - 5.5 * i;
    plat(`Płytka_${i + 1}`, x, 15.5, z, 4, 4, "#f8f9fa", { sy: 0.6, texture: "tiles" });
    if (i === 3 || i === 6) coin(x, 15.5, z);
  }
  checkpoint(4, -209, 15.5);

  // ---------- 5. Wirówka i trampolina ----------
  plat("Wirówka", 0, 15.5, -224, 16, 16, "#9b5de5", { shape: "cylinder" });
  pillar(0, -224, 14.5, 4);
  add({ name: "Oś", shape: "cylinder", x: 0, y: 16.5, z: -224, sx: 1.6, sy: 2, sz: 1.6, color: "#2b2d42", material: "metal" });
  add({ name: "Wirnik", kind: "kill", x: 0, y: 16.05, z: -224, sx: 13, sy: 0.5, sz: 0.5, color: "#ff2d55", material: "neon" });
  coin(-5, 15.5, -224);
  plat("Trampolina", 0, 15.5, -238, 5, 5, "#ff4dd2", { kind: "bounce", material: "neon" }, { bounce: true });
  plat("Półka", 0, 29, -247, 8, 8, "#ffd166");
  pillar(0, -247, 28, 3);
  coin(0, 29, -247);
  checkpoint(5, -258, 29.5);

  // ---------- 6. Wąskie belki ----------
  for (let i = 0; i < 3; i++) {
    const x = [0, 2.5, -1][i];
    const z = -269 - 12 * i;
    plat(`Belka_${i + 1}`, x, 29.5 + i, z, 2.4, 10, "#c08552", { texture: "planks" });
    coin(x, 29.5 + i, z);
  }

  // ---------- meta ----------
  const mt = 32, mz = -309;
  plat("Meta", 0, mt, mz, 18, 16, "#ffd700", { texture: "checker", material: "metal" });
  pillar(0, mz, mt - 1, 8);
  for (const s of [-1, 1]) add({ name: "Brama mety", x: s * 7, y: mt + 4, z: mz + 6, sx: 1.4, sy: 8, sz: 1.4, color: "#ffd700", material: "metal" });
  add({ name: "Brama mety", x: 0, y: mt + 8.5, z: mz + 6, sx: 15.4, sy: 1.4, sz: 1.6, color: "#ffd700", material: "metal" });
  add({ name: "Napis META", x: 0, y: mt + 8.5, z: mz + 5.1, sx: 8, sy: 1, sz: 0.1, color: "#ffffff", material: "neon", label: "🏆 META" });
  add({ name: "Podium", x: 0, y: mt + 1, z: mz - 3, sx: 4, sy: 2, sz: 4, color: "#f1faee" });
  add({ name: "Podium", x: -4, y: mt + 0.6, z: mz - 3, sx: 4, sy: 1.2, sz: 4, color: "#dee2e6" });
  add({ name: "Podium", x: 4, y: mt + 0.4, z: mz - 3, sx: 4, sy: 0.8, sz: 4, color: "#ced4da" });
  add({ name: "Puchar", shape: "cylinder", x: 0, y: mt + 3.2, z: mz - 3, sx: 1.6, sy: 2.4, sz: 1.6, color: "#ffd700", material: "metal", emitter: "sparks" });
  for (const s of [-1, 1]) add({ name: "Fajerwerk", shape: "sphere", x: s * 7.5, y: mt + 0.8, z: mz - 6, sx: 1.4, sy: 1.4, sz: 1.4, color: s < 0 ? "#ff4dd2" : "#4cc9f0", material: "neon", emitter: "magic" });

  // ---------- kanion i jezioro lawy ----------
  const z0 = 12, z1 = mz - 14;
  add({ name: "Lawa", kind: "kill", x: 0, y: -0.3, z: (z0 - 14 + z1) / 2, sx: 64, sy: 1, sz: z0 - 14 - z1, color: "#ff5400", material: "neon" });
  add({ name: "Dno", x: 0, y: -3, z: 0, sx: 64, sy: 4, sz: 40, color: "#5c4033", texture: "dirt" });
  for (const s of [-1, 1]) {
    // ściany kanionu w kilku odcieniach, z wnękami
    for (let z = z0 + 10; z > z1 - 20; z -= 24) {
      const hgt = 40 + ((Math.abs(z) * 7) % 13);
      add({ name: "Skała", x: s * (33 + ((Math.abs(z) * 3) % 4)), y: hgt / 2 - 1, z: z - 12, sx: 6, sy: hgt, sz: 24.5, color: ["#8d5524", "#a0522d", "#7f4f24"][Math.abs(z / 24) % 3 | 0], texture: "stone" });
    }
    // ognie przy brzegach lawy
    for (let z = -30; z > z1; z -= 46) add({ name: "Ognisko lawy", shape: "sphere", x: s * 24, y: 0.4, z, sx: 3, sy: 1.2, sz: 3, color: "#ff8800", material: "neon", emitter: "fire", light: { color: "#ff7a1a", range: 30, brightness: 1.1 } });
    // bąble lawy i dym przy ścianach kanionu
    for (let z = -60; z > z1; z -= 70) add({ name: "Bąbel lawy", shape: "sphere", x: s * 16, y: 0.3, z: z + s * 9, sx: 2, sy: 0.8, sz: 2, color: "#ffb703", material: "neon", collide: false, emitter: "smoke" });
  }
  // ściana za startem i za metą
  add({ name: "Skała", x: 0, y: 20, z: z0 + 14, sx: 72, sy: 42, sz: 6, color: "#8d5524", texture: "stone" });
  add({ name: "Skała", x: 0, y: 20, z: z1 - 20, sx: 72, sy: 42, sz: 6, color: "#8d5524", texture: "stone" });
  // podłoże pod całością (gdyby ktoś wypadł poza lawę)
  add({ name: "Podłoże", kind: "kill", x: 0, y: -12, z: -150, sx: 400, sy: 1, sz: 700, color: "#3b2414" });

  // ---------- monety ----------
  coins.forEach(([x, y, z], i) => add({ name: `Moneta_${i + 1}`, shape: "cylinder", x, y, z, sx: 1.4, sy: 0.25, sz: 1.4, rx: 90, color: "#ffd24a", material: "neon", collide: false, spin: true }));

  return { parts, route, coins };
}

function gameScript(w: ReturnType<typeof buildObby>) {
  const punkty = [w.parts.find((p) => p.name === "Spawn")!, ...[1, 2, 3, 4, 5].map((i) => w.parts.find((p) => p.name === `Punkt_${i}`)!)];
  const cp = punkty.map((p, i) => `  [${i}] = { ${p.x}, ${Math.round((p.y + p.sy / 2 + 2) * 100) / 100}, ${p.z} },`).join("\n");
  return `-- Tor przeszkód: punkty kontrolne, monety, sklep z ulepszeniami, czas, rekordy i odznaki.
local ETAPY = { ${STAGES.map((s) => `"${s}"`).join(", ")} }
local ILE = #ETAPY          -- etapów (punktów kontrolnych jest ILE - 1)
local MONET = ${COINS}
local PUNKTY = {
${cp}
}
local SKLEP = {
  Buty = { nazwa = "Szybkie buty", cena = 30, klucz = "buty" },
  Sprezyny = { nazwa = "Sprężyste buty", cena = 40, klucz = "sprezyny" },
  Zloty = { nazwa = "Złoty strój", cena = 60, klucz = "zloty" },
}
local stan = {}

local function czas(s)
  if not s.start then return s.czas end
  return s.czas + (time() - s.start)
end

local function ladnyCzas(t)
  local m = math.floor(t / 60)
  return string.format("%d:%04.1f", m, t - m * 60)
end

local function ileZebranych(s)
  local n = 0
  for _ in pairs(s.zebrane) do n = n + 1 end
  return n
end

local function zapisz(p)
  local s = stan[p]
  if not s then return end
  saveData(p, "punkt", s.punkt)
  saveData(p, "monety", s.monety)
  saveData(p, "czas", czas(s))
  local lista = {}
  for i in pairs(s.zebrane) do table.insert(lista, i) end
  saveData(p, "zebrane", lista)
end

-- ulepszenia ze sklepu działają po każdym odrodzeniu
local function ulepszenia(p)
  local s = stan[p]
  setSpeed(p, s.buty and 20 or 16)
  setJump(p, s.sprezyny and 56 or 50)
  if s.zloty then
    setAvatarColor(p, "torso", "#ffd700")
    setAvatarColor(p, "arms", "#ffd700")
    setAvatarColor(p, "legs", "#ffd700")
  end
end

local function hud(p)
  local s = stan[p]
  if not s then return end
  local etap = math.min(s.punkt + 1, ILE)
  setGuiText(p, "HUD", "Etap", s.meta and "🏆 Meta!" or ("🚩 Etap " .. etap .. "/" .. ILE))
  setGuiText(p, "HUD", "Nazwa", s.meta and "Brawo!" or ETAPY[etap])
  setGuiText(p, "HUD", "Pasek", string.rep("■", s.punkt) .. string.rep("□", ILE - 1 - s.punkt))
  setGuiText(p, "HUD", "Monety", "🪙 " .. s.monety)
  setGuiText(p, "HUD", "Zebrane", "✨ " .. ileZebranych(s) .. "/" .. MONET)
  setGuiText(p, "HUD", "Czas", "⏱ " .. ladnyCzas(czas(s)))
  setGuiText(p, "HUD", "Rekord", s.rekord > 0 and ("⭐ " .. ladnyCzas(s.rekord)) or "⭐ --")
end

local function sklep(p)
  local s = stan[p]
  setGuiText(p, "Sklep", "Saldo", "Masz: 🪙 " .. s.monety)
  for id, item in pairs(SKLEP) do
    setGuiText(p, "Sklep", "Kup" .. id, s[item.klucz] and "✔ Masz" or ("🪙 " .. item.cena))
  end
  showGui(p, "Sklep")
end

local function menu(p)
  local s = stan[p]
  local rek = loadGlobal("rekord", 0)
  local kto = loadGlobal("rekordNick", "")
  setGuiText(p, "Menu", "Postep", s.punkt > 0 and ("Twój zapis: etap " .. (s.punkt + 1) .. "/" .. ILE) or "6 etapów, 15 monet. Dasz radę?")
  setGuiText(p, "Menu", "Rekordy", rek > 0 and ("🏆 Rekord gry: " .. ladnyCzas(rek) .. " (" .. kto .. ")") or "🏆 Rekord gry: bądź pierwszy!")
  setGuiText(p, "Menu", "Graj", s.punkt > 0 and "▶ Kontynuuj" or "▶ Graj")
  showGui(p, "Menu")
end

local function naPunkt(p)
  local c = PUNKTY[stan[p].punkt]
  teleport(p, c[1], c[2], c[3])
end

local function pokazMonety(p, widac)
  for i = 1, MONET do setVisibleFor(p, "Moneta_" .. i, widac) end
end

local function odNowa(p)
  local s = stan[p]
  s.punkt, s.czas, s.meta, s.start = 0, 0, false, time()
  s.zebrane = {}
  pokazMonety(p, true)
  zapisz(p)
  naPunkt(p)
  hud(p)
end

onPlayerJoin(function(p)
  local s = {
    punkt = loadData(p, "punkt", 0),
    monety = loadData(p, "monety", 0),
    czas = loadData(p, "czas", 0),
    rekord = loadData(p, "rekord", 0),
    buty = loadData(p, "buty", false),
    sprezyny = loadData(p, "sprezyny", false),
    zloty = loadData(p, "zloty", false),
    zebrane = {},
    meta = false,
  }
  for _, i in ipairs(loadData(p, "zebrane", {})) do
    s.zebrane[i] = true
    setVisibleFor(p, "Moneta_" .. i, false)
  end
  stan[p] = s
  setScore(p, s.punkt)
  ulepszenia(p)
  hud(p)
  menu(p)
end)

onPlayerLeave(function(p)
  zapisz(p)
  stan[p] = nil
end)

onRespawn(function(p)
  if not stan[p] then return end
  ulepszenia(p)
  naPunkt(p)
end)

for i = 1, ILE - 1 do
  onTouch("Punkt_" .. i, function(p)
    local s = stan[p]
    if not s or s.meta or i ~= s.punkt + 1 then return end
    s.punkt = i
    setScore(p, i)
    zapisz(p)
    hud(p)
    playSound(p, "punkt")
    tell(p, "✅ Punkt kontrolny! Teraz etap " .. (i + 1) .. ": " .. ETAPY[i + 1])
    if i == 1 then awardBadge(p, "Pierwszy punkt") end
    if i == 3 then awardBadge(p, "Połowa toru") end
  end)
end

for i = 1, MONET do
  onTouch("Moneta_" .. i, function(p)
    local s = stan[p]
    if not s or s.zebrane[i] then return end
    s.zebrane[i] = true
    s.monety = s.monety + 1
    setVisibleFor(p, "Moneta_" .. i, false)
    playSound(p, "moneta")
    hud(p)
    if ileZebranych(s) == MONET then
      awardBadge(p, "Zbieracz monet")
      tell(p, "✨ Wszystkie monety na tym biegu!")
    end
  end)
end

onTouch("Meta", function(p)
  local s = stan[p]
  if not s or s.meta or s.punkt < ILE - 1 then return end
  local t = czas(s)
  s.meta, s.czas, s.start = true, t, nil
  addScore(p, 1)
  -- nagroda za ukończenie
  s.monety = s.monety + 10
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
  -- następne wejście zaczyna nowy bieg (monety w portfelu zostają)
  s.punkt, s.czas = 0, 0
  s.zebrane = {}
  zapisz(p)
  playSound(p, "meta")
  awardBadge(p, "Mistrz toru")
  if t < 90 then awardBadge(p, "Błyskawica") end
  setGuiText(p, "Wygrana", "Wynik", "Czas: " .. ladnyCzas(t) .. "   +10 🪙")
  setGuiText(p, "Wygrana", "Nowy", nowy and "⭐ Nowy rekord osobisty!" or ("Twój rekord: " .. ladnyCzas(s.rekord)))
  showGui(p, "Wygrana")
  hud(p)
  say("🏆 " .. playerName(p) .. " ukończył(a) tor w " .. ladnyCzas(t) .. "!")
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
  elseif gui == "HUD" and button == "Menu" then
    menu(p)
  elseif gui == "HUD" and button == "Sklep" then
    sklep(p)
  elseif gui == "Sklep" and string.sub(button, 1, 3) == "Kup" then
    local item = SKLEP[string.sub(button, 4)]
    if not item then return end
    if s[item.klucz] then
      tell(p, "Już masz: " .. item.nazwa)
    elseif s.monety < item.cena then
      playSound(p, "brak")
      tell(p, "Za mało monet! Brakuje " .. (item.cena - s.monety) .. " 🪙 - zbieraj je na torze.")
    else
      s.monety = s.monety - item.cena
      s[item.klucz] = true
      saveData(p, item.klucz, true)
      zapisz(p)
      ulepszenia(p)
      awardBadge(p, "Pierwszy zakup")
      playSound(p, "kup")
      tell(p, "🛒 Kupiono: " .. item.nazwa .. "!")
      hud(p)
      sklep(p)
    end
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

-- przewodnik na wyspie startowej podpowiada, co robić
local RADY = {
  "Cześć! Skacz po kamieniach - lawa jest gorąca, ale zielone płyty zapisują postęp 🟩",
  "Ruchome platformy jeżdżą w kółko - poczekaj, aż podjadą bliżej!",
  "Białe płytki znikają chwilę po nadepnięciu. Nie zatrzymuj się! ⚡",
  "Za monety kupisz w sklepie szybsze albo sprężyste buty 🛒",
}
onTouch("Przewodnik", function(p)
  if not cooldown("rada_" .. playerName(p), 6) then return end
  tell(p, "💬 Przewodnik: " .. choice(RADY))
end)
`;
}

const lua = (v: number) => String(Math.round(v * 1000) / 1000);

function obstacleScript() {
  const movers = MOVERS.map((m) => `  { n = "${m.name}", x = ${lua(m.x)}, z = ${lua(m.z)}, amp = ${m.amp}, T = ${m.period}, f = ${m.phase} },`).join("\n");
  return `-- Przeszkody: ruchome platformy, wirówka i znikające płytki.
local RUCHOME = {
${movers}
}
local Y = 15

every(0.1, function()
  local t = time()
  for _, m in ipairs(RUCHOME) do
    tweenPart(m.n, m.x + m.amp * math.sin((t / m.T + m.f) * 2 * math.pi), Y, m.z, 0.12)
  end
  -- wirówka: czerwona belka kręci się powoli - przeskocz ją
  setRotation("Wirnik", (t * 45) % 360)
end)

-- znikające płytki: po nadepnięciu migają na żółto, znikają i po chwili wracają
local zajeta = {}
for i = 1, ${TILES} do
  local n = "Płytka_" .. i
  onTouch(n, function(p)
    if zajeta[i] then return end
    zajeta[i] = true
    setColor(n, "#ffd60a")
    after(0.7, function()
      setVisible(n, false)
      after(2.5, function()
        setVisible(n, true)
        setColor(n, "#f8f9fa")
        zajeta[i] = false
      end)
    end)
  end)
end
`;
}

function guis(): GuiDef[] {
  let id = 0;
  const el = (type: GuiEl["type"], name: string, x: number, y: number, w: number, h: number, o: Partial<GuiEl> = {}): GuiEl => ({ id: `ob${++id}`, type, name, x, y, w, h, ...o });
  // styl "Komiks": żółte okna, gruba czarna ramka, czerwone przyciski
  const INK = "#111111";
  const text = (name: string, x: number, y: number, w: number, h: number, t: string, size: number, color = INK, o: Partial<GuiEl> = {}) =>
    el("text", name, x, y, w, h, { text: t, fontSize: size, color, align: "center", bold: true, font: "impact", ...o });
  const button = (name: string, x: number, y: number, w: number, h: number, t: string, bg: string, size = 28, o: Partial<GuiEl> = {}) =>
    el("button", name, x, y, w, h, { text: t, fontSize: size, bold: true, color: "#ffffff", bg, radius: 10, border: INK, borderWidth: 4, font: "impact", ...o });
  const window = (x: number, y: number, w: number, h: number) =>
    el("frame", "Okno", x, y, w, h, { bg: "#ffe14a", bg2: "#ffb81f", border: INK, borderWidth: 8, radius: 8 });
  const tag = (name: string, x: number, y: number, w: number, h: number) => el("frame", name, x, y, w, h, { bg: "#000000", bgOpacity: 0.55, radius: 14 });
  return [
    {
      id: "obHud", name: "HUD", open: true,
      elements: [
        // lewa krawędź (pod czatem): etap, monety, przyciski
        tag("TloEtap", 1.5, 34, 22, 14),
        text("Etap", 2, 34.5, 21, 6, "🚩 Etap 1/6", 26, "#ffd24a"),
        text("Nazwa", 2, 40, 21, 4, "Kamienie nad lawą", 17, "#e9ecef", { font: undefined }),
        text("Pasek", 2, 43.5, 21, 4, "□□□□□", 20, "#3ddc84"),
        tag("TloMonety", 1.5, 49, 22, 6),
        text("Monety", 2, 49.5, 10, 5, "🪙 0", 22, "#ffe27a"),
        text("Zebrane", 12, 49.5, 11, 5, "✨ 0/15", 20, "#ffffff"),
        button("Wroc", 1.5, 56.5, 14, 7, "↩ Do punktu", "#3a86ff", 18, { borderWidth: 3 }),
        button("Sklep", 16, 56.5, 7.5, 7, "🛒", "#e8332a", 22, { borderWidth: 3 }),
        // u góry na środku: czas i rekord
        tag("TloCzas", 38, 11, 24, 8),
        text("Czas", 38, 11.3, 13, 7.4, "⏱ 0:00.0", 26, "#ffffff"),
        text("Rekord", 51, 11.3, 11, 7.4, "⭐ --", 20, "#ffe27a"),
        button("Menu", 63, 11, 6, 8, "☰", "#555a70", 22, { borderWidth: 3 }),
      ],
    },
    {
      id: "obMenu", name: "Menu", open: true, modal: true,
      elements: [
        window(22, 12, 56, 74),
        text("Tytul", 22, 15, 56, 13, "TOR PRZESZKÓD", 64, "#e8332a"),
        text("Opis", 24, 29, 52, 6, "Skacz po platformach nad lawą i dojdź do złotej mety!", 22),
        text("Zasady", 24, 36, 52, 6, "🟩 zielone = zapis   🪙 monety = sklep   🔴 czerwone = uwaga", 18),
        text("Postep", 24, 43, 52, 6, "6 etapów, 15 monet. Dasz radę?", 22, "#7a1f00"),
        button("Graj", 35, 51, 30, 12, "▶ Graj", "#2ecc71", 36),
        button("OdNowa", 39.5, 65.5, 21, 8, "↺ Od nowa", "#6c5b7b", 22),
        text("Rekordy", 24, 76, 52, 6, "🏆 Rekord gry: --", 20),
      ],
    },
    {
      id: "obSklep", name: "Sklep", open: false, modal: true,
      elements: [
        window(16, 12, 68, 74),
        text("Tytul", 16, 14, 68, 10, "🛒 SKLEP ULEPSZEŃ", 44, INK),
        text("Saldo", 16, 24, 68, 6, "Masz: 🪙 0", 24, "#7a1f00"),
        ...([
          ["Buty", "👟", "Szybkie buty", "Biegasz szybciej", 19],
          ["Sprezyny", "🦘", "Sprężyste buty", "Skaczesz wyżej", 40],
          ["Zloty", "✨", "Złoty strój", "Świecisz jak puchar", 61],
        ] as const).flatMap(([idName, ic, name, desc, x]) => [
          el("frame", "Karta" + idName, x, 31, 20, 42, { bg: "#fff7d6", border: INK, borderWidth: 4, radius: 8 }),
          text("Ikona" + idName, x, 32, 20, 13, ic, 64),
          text("Nazwa" + idName, x, 46, 20, 6, name, 22),
          text("Opis" + idName, x, 52, 20, 5, desc, 16, "#5a4a00", { font: undefined }),
          button("Kup" + idName, x + 2, 60, 16, 10, "🪙", "#e8332a", 24),
        ]),
        button("Zamknij", 40, 76, 20, 8, "✖ Zamknij", "#555a70", 22, { action: { type: "close" } }),
      ],
    },
    {
      id: "obWin", name: "Wygrana", open: false, modal: true,
      elements: [
        window(24, 18, 52, 62),
        text("Tytul", 24, 22, 52, 13, "🏆 META!", 64, "#e8332a"),
        text("Podtytul", 26, 36, 48, 7, "Ukończyłeś Tor przeszkód!", 26),
        text("Wynik", 26, 45, 48, 7, "", 26, "#7a1f00"),
        text("Nowy", 26, 53, 48, 6, "", 22),
        button("Jeszcze", 29, 65, 20, 10, "↺ Jeszcze raz", "#2ecc71", 24),
        button("Zostan", 51, 65, 20, 10, "✖ Zostań", "#555a70", 22, { action: { type: "close" } }),
      ],
    },
  ];
}

const script = (name: string, source: string): WorldScript => ({ id: newId(), name, type: "lua", enabled: true, source });
const badge = (name: string, icon: string, description: string, reward: number): BadgeDef => ({ id: newId(), name, icon, description, trigger: "script", reward });

/** Tor przeszkód - przykładowa gra tworzona przy pierwszym uruchomieniu serwera */
export function demoObby(): WorldData {
  const w = buildObby();
  // przewodnik na wyspie startowej (postać NPC z napisem)
  const guide: CharacterDef = {
    id: "ob-przewodnik",
    name: "Przewodnik",
    look: { ...DEFAULT_AVATAR, head: "#f8d9b4", arms: "#f8d9b4", torso: "#3ddc84", legs: "#2b2d42", face: "grin", hat: "cap" },
    scale: 1,
    accessories: [],
  };
  const npc = makePart({ name: "Przewodnik", kind: "npc", characterId: guide.id, x: 7, y: 1 + 2.6, z: -3, sx: 2, sy: 5.2, sz: 1, ry: 200, color: "#7fb8ff", label: "Przewodnik 💬" });
  return {
    parts: [...w.parts, npc],
    scripts: [script("Gra", gameScript(w)), script("Przeszkody", obstacleScript())],
    guis: guis(),
    skyColor: "#ffb57a",
    skybox: "sunset",
    atmosphere: { hour: 18.2, cycle: 0, wind: 0.2 },
    light: { brightness: 0.95, fog: 520, flashlight: false },
    gravity: 196.2,
    tools: [],
    pvp: false,
    genre: "obby",
    characters: [guide],
    animations: [],
    sounds: [
      { id: "ob-muzyka", name: "Wieża przeszkód", url: "/music/wieza-przeszkod.mp3", volume: 0.45 },
      { id: "ob-punkt", name: "punkt", volume: 0.6, url: synth([[523, 0.08, 0.6], [784, 0.08, 0.6], [1047, 0.22, 0.6]]) },
      { id: "ob-moneta", name: "moneta", volume: 0.5, url: synth([[1568, 0.06, 0.6], [2093, 0.15, 0.5]]) },
      { id: "ob-meta", name: "meta", volume: 0.7, url: synth([[523, 0.12, 0.7], [659, 0.12, 0.7], [784, 0.12, 0.7], [1047, 0.45, 0.7]]) },
      { id: "ob-kup", name: "kup", volume: 0.6, url: synth([[659, 0.08, 0.6], [880, 0.08, 0.6], [1319, 0.2, 0.6]]) },
      { id: "ob-brak", name: "brak", volume: 0.5, url: synth([[220, 0.12, 0.6, "square"], [180, 0.18, 0.6, "square"]]) },
    ],
    music: "Wieża przeszkód",
    badges: [
      welcomeBadge(),
      badge("Pierwszy punkt", "🚩", "Dotrzyj do pierwszego punktu kontrolnego", 2),
      badge("Połowa toru", "🥈", "Dotrzyj do etapu 4", 5),
      badge("Mistrz toru", "🏆", "Ukończ cały tor", 10),
      badge("Zbieracz monet", "🪙", "Zbierz wszystkie 15 monet w jednym biegu", 10),
      badge("Błyskawica", "⚡", "Ukończ tor w mniej niż 1:30", 15),
      badge("Pierwszy zakup", "🛒", "Kup ulepszenie w sklepie", 3),
    ],
  };
}
