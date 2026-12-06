// 🏰 Zamek Zagadek - pokój zagadek (escape room) dla jednego gracza albo drużyny.
// Cztery komnaty, każda zamknięta inną zagadką:
//  1. Biblioteka: trzy świecące księgi z cyframi i obraz, który mówi, w jakiej kolejności je czytać -> kod do kłódki.
//  2. Pracownia dźwięków: zapamiętaj kolejność błysków kolorowych guzików i powtórz ją (3 poziomy).
//  3. Sala świateł: kliknięcie lampy przełącza ją i sąsiednie - zapal wszystkie 9.
//  4. Skarbiec: zagadka słowna strzeże skrzyni ze skarbem.
// Zagadki losują się od nowa po każdym otwarciu skarbca. Drużyna gra wspólnie, każdy ma własny czas i rekord.
import type { GuiDef, GuiEl } from "../gui.ts";
import type { BadgeDef, Part, WorldData, WorldSound } from "../types.ts";
import { emptyWorld, welcomeBadge } from "../world.ts";
import { synth } from "./candyTycoon.ts";

/** środki komnat (z) - komnaty idą w głąb zamku (w stronę -z) */
export const ROOM_Z = [-30, -74, -118, -162];
export const ROOM = 40;
const WALL_H = 16;

function buildParts(): Part[] {
  const parts: Part[] = [];
  let id = 0;
  const P = (o: Partial<Part>): Part => {
    const p: Part = { id: "pc" + id++, name: "Klocek", shape: "box", kind: "normal", x: 0, y: 0, z: 0, sx: 1, sy: 1, sz: 1, ry: 0, color: "#cccccc", transparency: 0, collide: true, material: "plastic", ...o };
    parts.push(p);
    return p;
  };
  const stone = "#8a8f99", dark = "#5f6470";
  // trawa i dziedziniec przed zamkiem
  P({ name: "Trawa", x: 0, y: -1, z: -60, sx: 400, sy: 2, sz: 400, color: "#5b9a3c", locked: true });
  P({ name: "Dziedziniec", x: 0, y: 0.1, z: 14, sx: 36, sy: 0.2, sz: 30, color: "#b9b2a5", texture: "stone" });
  P({ name: "Spawn", kind: "spawn", x: 0, y: 0.4, z: 22, sx: 8, sy: 0.4, sz: 8, color: "#ffd23f", material: "neon" });
  P({ name: "Tabliczka", x: -12, y: 4, z: 10, sx: 9, sy: 2.6, sz: 0.5, color: "#5b3a1e", texture: "planks", label: "🏰 ZAMEK ZAGADEK" });
  P({ name: "Słupek", x: -12, y: 1.4, z: 10, sx: 0.5, sy: 2.8, sz: 0.5, color: "#5b3a1e" });
  // komnaty: podłoga, ściany boczne, ściany z drzwiami
  const names = ["Biblioteka", "Pracownia dźwięków", "Sala świateł", "Skarbiec"];
  const floors = ["#7a5230", "#3c4a6b", "#2b2b38", "#6b4f1d"];
  ROOM_Z.forEach((z, k) => {
    P({ name: "Podłoga " + names[k], x: 0, y: 0.1, z, sx: ROOM, sy: 0.2, sz: ROOM + 4, color: floors[k], texture: k === 0 ? "planks" : "stone" });
    for (const s of [-1, 1]) P({ name: "Mur", x: s * (ROOM / 2 + 1), y: WALL_H / 2, z, sx: 2, sy: WALL_H, sz: ROOM + 4, color: stone, texture: "stone" });
    // ściana przednia (z wejściem) - przy pierwszej komnacie to brama zamku
    const wz = z + ROOM / 2 + 2;
    for (const s of [-1, 1]) P({ name: "Mur", x: s * (ROOM / 4 + 3), y: WALL_H / 2, z: wz, sx: ROOM / 2 - 4, sy: WALL_H, sz: 2, color: stone, texture: "stone" });
    P({ name: "Nadproże", x: 0, y: WALL_H - 2.5, z: wz, sx: 12, sy: 5, sz: 2, color: dark, texture: "stone" });
    // blanki na murach
    for (let b = -2; b <= 2; b++) for (const s of [-1, 1]) P({ name: "Blanka", x: s * (ROOM / 2 + 1), y: WALL_H + 1, z: z + b * 9, sx: 2, sy: 2, sz: 4, color: stone, texture: "stone" });
    // pochodnie
    for (const s of [-1, 1]) {
      P({ name: "Pochodnia", x: s * (ROOM / 2 - 0.3), y: 7, z: z + 8, sx: 0.6, sy: 2, sz: 0.6, color: "#5b3a1e", collide: false });
      P({ name: "Płomień", shape: "sphere", x: s * (ROOM / 2 - 0.3), y: 8.4, z: z + 8, sx: 0.9, sy: 1.2, sz: 0.9, color: "#ffb347", material: "neon", collide: false, emitter: "fire", light: { color: "#ffb347", range: 26, brightness: 1.2 } });
    }
    // drzwi do następnej komnaty (zagadka je otwiera)
    if (k < 3) {
      P({ name: "Drzwi_" + (k + 1), x: 0, y: 5.5, z: z - ROOM / 2 - 2, sx: 12, sy: 11, sz: 1.6, color: "#6b4423", texture: "planks" });
      P({ name: "Okucie", x: 0, y: 5.5, z: z - ROOM / 2 - 1.1, sx: 12.2, sy: 0.6, sz: 0.3, color: "#2b2b38", collide: false });
    }
  });
  // tylna ściana skarbca
  P({ name: "Mur", x: 0, y: WALL_H / 2, z: ROOM_Z[3] - ROOM / 2 - 2, sx: ROOM + 4, sy: WALL_H, sz: 2, color: stone, texture: "stone" });
  // wieże w narożnikach zamku
  for (const [x, z] of [[-22, -8], [22, -8], [-22, -184], [22, -184]]) {
    P({ name: "Wieża", shape: "cylinder", x, y: 12, z, sx: 10, sy: 24, sz: 10, color: stone, texture: "stone" });
    P({ name: "Dach wieży", shape: "cylinder", x, y: 25.5, z, sx: 11, sy: 3, sz: 11, color: "#3b4a8f" });
    P({ name: "Flaga", x: x + 1.5, y: 29.5, z, sx: 3, sy: 2, sz: 0.2, color: "#ffd23f", collide: false });
  }

  // ----- 1. Biblioteka -----
  const z1 = ROOM_Z[0];
  for (const s of [-1, 1])
    for (let r = 0; r < 3; r++) {
      P({ name: "Regał", x: s * (ROOM / 2 - 1.5), y: 4 + r * 3.2, z: z1 - 4, sx: 1.2, sy: 0.4, sz: 22, color: "#5b3a1e", texture: "planks" });
      for (let b = 0; b < 14; b++) P({ name: "Książka", x: s * (ROOM / 2 - 1.6), y: 5 + r * 3.2, z: z1 - 14 + b * 1.5 + (r % 2) * 0.5, sx: 1, sy: 1.6 + ((b * 7 + r) % 3) * 0.3, sz: 1.1, color: ["#8e2b2b", "#2b5a8e", "#2b8e4f", "#8e7a2b", "#6b2b8e"][(b + r * 2) % 5], collide: false });
    }
  for (const [nm, x, y, z, c] of [["Księga czerwona", -ROOM / 2 + 2.6, 8.4, z1 - 12, "#ff3b4e"], ["Księga zielona", ROOM / 2 - 2.6, 5.2, z1 + 2, "#28c76f"], ["Księga niebieska", 6, 3.2, z1 + 10, "#2f7dff"]] as [string, number, number, number, string][]) {
    P({ name: nm, x, y, z, sx: 1.4, sy: 2.2, sz: 1.8, color: c, material: "neon", click: { text: "Czytaj", distance: 9 }, emitter: "magic" });
  }
  P({ name: "Stolik", x: 6, y: 1.1, z: z1 + 10, sx: 5, sy: 2, sz: 3, color: "#7a4a24", texture: "planks" });
  // obraz: złota rama, niebo i trzy plamy w kolejności czytania ksiąg (kolory nadaje skrypt)
  P({ name: "Obraz", x: -12, y: 8, z: z1 + ROOM / 2 + 0.6, sx: 8, sy: 5.5, sz: 0.4, color: "#d4af37", material: "metal", click: { text: "Obejrzyj obraz", distance: 12 } });
  P({ name: "Płótno", x: -12, y: 8, z: z1 + ROOM / 2 + 0.35, sx: 7, sy: 4.5, sz: 0.2, color: "#9fd0ff", collide: false });
  P({ name: "Wzgórze obrazu", x: -12, y: 6.4, z: z1 + ROOM / 2 + 0.2, sx: 7, sy: 1.3, sz: 0.15, color: "#5b9a3c", collide: false });
  for (let i = 0; i < 3; i++) P({ name: "Plama_" + (i + 1), x: -14 + i * 2, y: 8.6, z: z1 + ROOM / 2 + 0.15, sx: 1.4, sy: 1.4, sz: 0.15, color: "#ffffff", material: "neon", collide: false });
  P({ name: "Kłódka", x: 4.5, y: 4.5, z: z1 - ROOM / 2 - 0.9, sx: 1.8, sy: 2.2, sz: 0.8, color: "#d4af37", material: "metal", click: { text: "Wpisz kod", distance: 9 } });
  P({ name: "Dywan", x: 0, y: 0.22, z: z1, sx: 14, sy: 0.04, sz: 20, color: "#8e2b4f", collide: false });

  // ----- 2. Pracownia dźwięków -----
  const z2 = ROOM_Z[1];
  const sim = [["#ff3b4e", -9], ["#2f7dff", -3], ["#28c76f", 3], ["#ffd23f", 9]] as [string, number][];
  sim.forEach(([c, x], i) => {
    P({ name: "Cokół", x, y: 1, z: z2 - 6, sx: 4.4, sy: 2, sz: 4.4, color: "#2b2b38" });
    P({ name: "Guzik_" + (i + 1), x, y: 2.5, z: z2 - 6, sx: 3.6, sy: 1, sz: 3.6, color: c, material: "neon", click: { text: "Naciśnij", distance: 7 } });
  });
  P({ name: "Dźwignia", x: 0, y: 2, z: z2 + 6, sx: 1, sy: 4, sz: 1, color: "#d4af37", material: "metal", click: { text: "Zagraj melodię", distance: 7 } });
  P({ name: "Podstawa dźwigni", x: 0, y: 0.5, z: z2 + 6, sx: 3, sy: 1, sz: 3, color: "#2b2b38" });
  P({ name: "Tablica melodii", x: 0, y: 9, z: z2 - ROOM / 2 + 0.2, sx: 20, sy: 3, sz: 0.3, color: "#1b1530", material: "neon", collide: false });
  for (const s of [-1, 1]) P({ name: "Głośnik", x: s * 15, y: 3, z: z2 - 14, sx: 4, sy: 6, sz: 3, color: "#22252c", material: "metal" });

  // ----- 3. Sala świateł -----
  const z3 = ROOM_Z[2];
  for (let i = 0; i < 9; i++) {
    const cx = ((i % 3) - 1) * 5, cy = 9 - Math.floor(i / 3) * 3.6;
    P({ name: "Lampa_" + (i + 1), x: cx, y: cy, z: z3 - ROOM / 2 + 1.2, sx: 4, sy: 3, sz: 1, color: "#3a3a46", material: "neon", click: { text: "Przełącz", distance: 16 } });
  }
  P({ name: "Rama lamp", x: 0, y: 5.4, z: z3 - ROOM / 2 + 0.4, sx: 17, sy: 12.5, sz: 0.4, color: "#1b1b24", collide: false });
  P({ name: "Reset świateł", x: 12, y: 1.5, z: z3 - 8, sx: 1, sy: 3, sz: 1, color: "#e74c3c", material: "metal", click: { text: "Wymieszaj od nowa", distance: 7 } });

  // ----- 4. Skarbiec -----
  const z4 = ROOM_Z[3];
  P({ name: "Podest", x: 0, y: 0.8, z: z4 - 8, sx: 12, sy: 1.6, sz: 8, color: "#d4af37", material: "metal" });
  P({ name: "Skrzynia", x: 0, y: 3, z: z4 - 8, sx: 5, sy: 2.8, sz: 3.2, color: "#7a4a24", texture: "planks", click: { text: "Otwórz skrzynię", distance: 8 } });
  P({ name: "Wieko", x: 0, y: 4.75, z: z4 - 8, sx: 5.2, sy: 0.7, sz: 3.4, color: "#5b3a1e", texture: "planks" });
  P({ name: "Skarb", shape: "sphere", x: 0, y: -20, z: z4 - 8, sx: 3.6, sy: 2, sz: 2.4, color: "#ffd700", material: "neon", collide: false, emitter: "sparks" });
  for (let k = 0; k < 10; k++) P({ name: "Złoto", shape: "cylinder", x: -9 + k * 2, y: 0.4, z: z4 + 6 + (k % 3), sx: 1.4, sy: 0.3, sz: 1.4, color: "#ffd700", material: "metal", collide: false });
  return parts;
}

const RIDDLES: [string, string[]][] = [
  ["Co ma klucze, ale nie otwiera żadnych drzwi?", ["pianino", "fortepian", "klawiatura"]],
  ["Im więcej z niej zabierasz, tym większa się robi. Co to?", ["dziura", "dziurą"]],
  ["Ma ręce, ale nie klaszcze. Ma twarz, ale się nie uśmiecha. Co to?", ["zegar", "zegarek"]],
  ["Mama Ani ma pięć córek: Lalę, Lelę, Lilę, Lolę i ...? (imię)", ["ania", "anię", "anie"]],
  ["Co staje się mokre, kiedy wyciera?", ["ręcznik"]],
  ["Ile to jest: połowa z dwóch plus dwa?", ["3", "trzy"]],
];

function gameScript() {
  return `-- 🏰 Zamek Zagadek: cztery komnaty, wspólne zagadki, własny czas każdego gracza.
local ZAGADKI = {
  ${RIDDLES.map(([q, a]) => `{ pytanie = "${q}", odp = { ${a.map((x) => `"${x}"`).join(", ")} } }`).join(",\n  ")}
}
local KOLORY_GUZIKOW = { "#ff3b4e", "#2f7dff", "#28c76f", "#ffd23f" }
local NAZWY = { "Biblioteka", "Pracownia dźwięków", "Sala świateł", "Skarbiec" }
local CELE = {
  "Przeczytaj 3 świecące księgi i obejrzyj obraz. Potem wpisz kod w złotą kłódkę.",
  "Pociągnij dźwignię, zapamiętaj błyski guzików i kliknij je w tej samej kolejności.",
  "Kliknięcie lampy przełącza ją i lampy obok. Zapal wszystkie 9!",
  "Kliknij skrzynię i rozwiąż zagadkę strażnika skarbu.",
}
local PODPOWIEDZI = {
  "💡 Obraz mówi, w jakiej kolejności czytać kolory ksiąg. Cyfry z ksiąg ułożone w tej kolejności to kod (3 cyfry).",
  "💡 Patrz na guziki po pociągnięciu dźwigni - mrugają po kolei. Pomyłka? Pociągnij dźwignię i spróbuj jeszcze raz.",
  "💡 Zacznij od górnego rzędu, a potem klikaj lampy pod tymi, które są zgaszone. Utknąłeś? Czerwona dźwignia miesza od nowa.",
  "💡 Zagadka to gra słów - pomyśl, co jeszcze może mieć klucze, ręce albo twarz!",
}

local otwarte = 0         -- ile drzwi jest otwartych (= numer ukończonej komnaty)
local gracze = {}
local napisy = {}
-- zagadka 1
local cyfry, kolejnosc, kod = {}, {}, ""
-- zagadka 2
local melodia, poziom, krok, gra = {}, 1, 0, false
-- zagadka 3
local lampy = {}
-- zagadka 4
local zagadka = 1
local skarbOtwarty = false

local function napis(p, gui, el, t)
  local k = p .. "|" .. gui .. "|" .. el
  if napisy[k] ~= t then
    napisy[k] = t
    setGuiText(p, gui, el, t)
  end
end

local stanMelodii = ""

local function hud(p)
  local pokoj = math.min(otwarte + 1, 4)
  napis(p, "Hud", "Pokoj", "🔑 Komnata " .. pokoj .. "/4 · " .. NAZWY[pokoj])
  local cel = CELE[pokoj]
  if pokoj == 2 and stanMelodii ~= "" then cel = "🎵 " .. stanMelodii end
  napis(p, "Hud", "Cel", skarbOtwarty and "🎉 Skarb zdobyty! Zamek zaraz zamknie się od nowa." or cel)
end

local function wszyscyHud()
  for _, p in ipairs(getPlayers()) do hud(p) end
end

local function melodiaStatus(t)
  stanMelodii = t
  wszyscyHud()
end

-- ---------- losowanie zagadek ----------
local function nowaBiblioteka()
  cyfry = { math.random(1, 9), math.random(0, 9), math.random(0, 9) }
  local k = { 1, 2, 3 }
  for i = 3, 2, -1 do local j = math.random(1, i) k[i], k[j] = k[j], k[i] end
  kolejnosc = k
  kod = cyfry[k[1]] .. cyfry[k[2]] .. cyfry[k[3]]
  local barwy = { "#ff3b4e", "#28c76f", "#2f7dff" }
  for i = 1, 3 do setColor("Plama_" .. i, barwy[k[i]]) end
end

local KSIEGI = { "Księga czerwona", "Księga zielona", "Księga niebieska" }
local IKONY = { "🔴", "🟢", "🔵" }

local function nowaMelodia()
  poziom, krok, gra = 1, 0, false
  melodiaStatus("Poziom 1/3 - pociągnij dźwignię")
end

local function ustawLampe(i)
  setColor("Lampa_" .. i, lampy[i] and "#ffe066" or "#3a3a46")
end

local function przelacz(i)
  local x, y = (i - 1) % 3, math.floor((i - 1) / 3)
  for _, d in ipairs({ { 0, 0 }, { 1, 0 }, { -1, 0 }, { 0, 1 }, { 0, -1 } }) do
    local nx, ny = x + d[1], y + d[2]
    if nx >= 0 and nx < 3 and ny >= 0 and ny < 3 then
      local j = ny * 3 + nx + 1
      lampy[j] = not lampy[j]
    end
  end
end

local function wszystkieZapalone()
  for i = 1, 9 do if not lampy[i] then return false end end
  return true
end

local function noweLampy()
  -- z zapalonych robimy kilka losowych kliknięć, więc zawsze da się to rozwiązać
  repeat
    for i = 1, 9 do lampy[i] = true end
    for _ = 1, 4 do przelacz(math.random(1, 9)) end
  until not wszystkieZapalone()
  for i = 1, 9 do ustawLampe(i) end
end

local function zamknijDrzwi(n)
  setCollide("Drzwi_" .. n, true)
  setTransparency("Drzwi_" .. n, 0)
  setPosition("Drzwi_" .. n, 0, 5.5, ${ROOM_Z[0]} - ${ROOM / 2 + 2} - (n - 1) * ${ROOM_Z[0] - ROOM_Z[1]})
end

local function resetZamku()
  otwarte = 0
  skarbOtwarty = false
  for n = 1, 3 do zamknijDrzwi(n) end
  setPosition("Skarb", 0, -20, ${ROOM_Z[3] - 8})
  setPosition("Wieko", 0, 4.75, ${ROOM_Z[3] - 8})
  nowaBiblioteka()
  nowaMelodia()
  noweLampy()
  zagadka = math.random(1, #ZAGADKI)
  for _, p in ipairs(getPlayers()) do
    local g = gracze[p]
    if g then
      g.start = time()
      g.koniec = nil
      g.przeczytane = {}
      hideGui(p, "Wygrana")
      teleport(p, math.random(-4, 4), 1, 22)
    end
  end
  wszyscyHud()
end

local function otworz(n)
  if otwarte >= n then return end
  otwarte = n
  setCollide("Drzwi_" .. n, false)
  tweenMove("Drzwi_" .. n, 0, 11, 0, 1.5)
  playSound("", "drzwi")
  say("🚪 Drzwi do komnaty " .. (n + 1) .. " są otwarte: " .. NAZWY[n + 1] .. "!")
  for _, p in ipairs(getPlayers()) do
    if n == 1 then awardBadge(p, "Pierwsza zagadka") end
    addScore(p, 5)
  end
  wszyscyHud()
end

-- ---------- zagadka 2: melodia ----------
local function blysk(i, kiedy)
  after(kiedy, function()
    setColor("Guzik_" .. i, "#ffffff")
    playSound("", "ton" .. i)
  end)
  after(kiedy + 0.42, function() setColor("Guzik_" .. i, KOLORY_GUZIKOW[i]) end)
end

local function zagrajMelodie()
  melodia = {}
  for i = 1, poziom + 2 do melodia[i] = math.random(1, 4) end
  krok, gra = 0, false
  melodiaStatus("Poziom " .. poziom .. "/3 - patrz i słuchaj!")
  for i, g in ipairs(melodia) do blysk(g, 0.3 + (i - 1) * 0.7) end
  after(0.3 + #melodia * 0.7, function()
    gra = true
    melodiaStatus("Poziom " .. poziom .. "/3 - teraz Ty! (" .. #melodia .. " guzików)")
  end)
end

-- ---------- zdarzenia ----------
onPlayerJoin(function(p)
  gracze[p] = { start = time(), rekord = loadData(p, "rekord", 0), przeczytane = {} }
  showGui(p, "Hud")
  showGui(p, "Start")
  local r = gracze[p].rekord
  napis(p, "Start", "Rekord", r > 0 and ("⏱ Twój rekord: " .. formatTime(r)) or "Rozwiąż 4 zagadki i zdobądź skarb!")
  hud(p)
end)

onPlayerLeave(function(p)
  gracze[p] = nil
  for k in pairs(napisy) do
    if string.sub(k, 1, #p + 1) == p .. "|" then napisy[k] = nil end
  end
end)

onGuiClick(function(p, gui, b)
  local g = gracze[p]
  if not g then return end
  if gui == "Start" then
    hideGui(p, "Start")
    g.start = time()
  elseif gui == "Hud" and b == "Podpowiedz" then
    if cooldown("hint_" .. p, 5) then tell(p, PODPOWIEDZI[math.min(otwarte + 1, 4)]) end
  elseif gui == "Wygrana" then
    hideGui(p, "Wygrana")
  end
end)

onPartClick(function(p, nazwa)
  local g = gracze[p]
  if not g then return end
  -- 1. biblioteka
  for i, k in ipairs(KSIEGI) do
    if nazwa == k then
      g.przeczytane[i] = true
      playSound(p, "kartka")
      tell(p, "📖 " .. IKONY[i] .. " Na stronie wielkimi literami napisano cyfrę: " .. cyfry[i])
      return
    end
  end
  if nazwa == "Obraz" then
    tell(p, "🖼 Na obrazie rycerz czyta księgi po kolei: " .. IKONY[kolejnosc[1]] .. " potem " .. IKONY[kolejnosc[2]] .. " potem " .. IKONY[kolejnosc[3]])
  elseif nazwa == "Kłódka" then
    if otwarte >= 1 then tell(p, "🔓 Kłódka jest już otwarta.") return end
    prompt(p, "kod", "🔒 Wpisz 3-cyfrowy kod z ksiąg:")
  -- 2. pracownia dźwięków
  elseif nazwa == "Dźwignia" then
    if otwarte < 1 then return end
    if otwarte >= 2 then tell(p, "🎵 Ta zagadka jest już rozwiązana!") return end
    if cooldown("melodia", 2) then zagrajMelodie() end
  elseif string.sub(nazwa, 1, 6) == "Guzik_" then
    local i = tonumber(string.sub(nazwa, 7))
    playSound("", "ton" .. i)
    if not gra or otwarte ~= 1 then return end
    krok = krok + 1
    if melodia[krok] ~= i then
      gra = false
      playSound("", "zle")
      melodiaStatus("❌ Pomyłka! Pociągnij dźwignię i spróbuj jeszcze raz")
      return
    end
    if krok == #melodia then
      gra = false
      if poziom == 3 then
        melodiaStatus("✅ Brawo! Melodia zagrana!")
        otworz(2)
      else
        poziom = poziom + 1
        playSound("", "dobrze")
        melodiaStatus("✅ Dobrze! Poziom " .. poziom .. "/3 - pociągnij dźwignię")
      end
    end
  -- 3. sala świateł
  elseif string.sub(nazwa, 1, 6) == "Lampa_" then
    if otwarte ~= 2 then return end
    przelacz(tonumber(string.sub(nazwa, 7)))
    for i = 1, 9 do ustawLampe(i) end
    playSound("", "klik")
    if wszystkieZapalone() then otworz(3) end
  elseif nazwa == "Reset świateł" then
    if otwarte == 2 then noweLampy() end
  -- 4. skarbiec
  elseif nazwa == "Skrzynia" then
    if skarbOtwarty or otwarte < 3 then return end
    prompt(p, "zagadka", "🗝 Strażnik skarbu pyta: " .. ZAGADKI[zagadka].pytanie)
  end
end)

onAnswer(function(p, id, tekst)
  local g = gracze[p]
  if not g then return end
  local t = string.lower(tekst or "")
  if id == "kod" then
    if string.gsub(t, "%s", "") == kod then
      otworz(1)
    else
      playSound(p, "zle")
      tell(p, "❌ Kłódka ani drgnie. Sprawdź kolejność ksiąg na obrazie!")
    end
  elseif id == "zagadka" and not skarbOtwarty and otwarte >= 3 then
    for _, o in ipairs(ZAGADKI[zagadka].odp) do
      if string.find(t, o, 1, true) then
        skarbOtwarty = true
        tweenMove("Wieko", 0, 1.2, -1.6, 0.8)
        setPosition("Skarb", 0, 4.6, ${ROOM_Z[3] - 8})
        playSound("", "skarb")
        say("💰 " .. playerName(p) .. " rozwiązał(a) zagadkę strażnika! Skarb zdobyty!")
        for _, q in ipairs(getPlayers()) do
          local h = gracze[q]
          if h and not h.koniec then
            h.koniec = time() - h.start
            awardBadge(q, "Mistrz zagadek")
            addScore(q, 20)
            if h.koniec < 240 then awardBadge(q, "Szybki umysł") end
            local nowy = h.rekord == 0 or h.koniec < h.rekord
            if nowy then h.rekord = h.koniec saveData(q, "rekord", h.koniec) end
            napis(q, "Wygrana", "Czas", "⏱ Czas: " .. formatTime(h.koniec))
            napis(q, "Wygrana", "Rekord", nowy and "⭐ Nowy rekord!" or ("Twój rekord: " .. formatTime(h.rekord)))
            showGui(q, "Wygrana")
          end
        end
        wszyscyHud()
        after(25, resetZamku)
        return
      end
    end
    playSound(p, "zle")
    tell(p, "❌ Strażnik kręci głową. Pomyśl jeszcze raz! (💡 Podpowiedź na górze ekranu)")
  end
end)

every(1, function()
  for _, p in ipairs(getPlayers()) do
    local g = gracze[p]
    if g then napis(p, "Hud", "Czas", "⏱ " .. formatTime(g.koniec or (time() - g.start))) end
  end
end)

resetZamku()
`;
}

function guis(): GuiDef[] {
  let n = 0;
  const el = (type: GuiEl["type"], name: string, x: number, y: number, w: number, h: number, o: Partial<GuiEl> = {}): GuiEl => ({ id: `pc${++n}`, type, name, x, y, w, h, ...o });
  const text = (name: string, x: number, y: number, w: number, h: number, t: string, size: number, color = "#ffffff", o: Partial<GuiEl> = {}) =>
    el("text", name, x, y, w, h, { text: t, fontSize: size, color, align: "center", bold: true, ...o });
  const button = (name: string, x: number, y: number, w: number, h: number, t: string, bg: string, size = 24) =>
    el("button", name, x, y, w, h, { text: t, fontSize: size, bold: true, color: "#ffffff", bg, radius: 16, align: "center", border: "#ffffff40" });
  return [
    {
      id: "pcHud", name: "Hud", open: true,
      elements: [
        el("frame", "Tlo", 30.5, 8.5, 45, 14, { bg: "#1e1a14", bgOpacity: 0.88, radius: 18, border: "#d4af37" }),
        text("Pokoj", 32, 9.3, 29, 4.8, "🔑 Komnata 1/4 · Biblioteka", 22, "#ffd76a", { align: "left" }),
        text("Czas", 61, 9.3, 13, 4.8, "⏱ 0:00", 22, "#ffffff", { align: "right" }),
        text("Cel", 32, 14.3, 42, 7.6, "", 17, "#f3ead8", { align: "left", bold: false }),
        button("Podpowiedz", 1.5, 24, 15, 7.5, "💡 Podpowiedź", "#8a6d1f", 18),
      ],
    },
    {
      id: "pcStart", name: "Start", open: true, modal: true,
      elements: [
        el("frame", "Okno", 26, 14, 48, 70, { bg: "#1e1a14", bgOpacity: 0.96, radius: 26, border: "#d4af37" }),
        text("Tytul", 26, 18, 48, 10, "🏰 ZAMEK ZAGADEK", 46, "#ffd76a"),
        text("Opis1", 29, 30, 42, 6, "Cztery komnaty, cztery zagadki, jeden skarb.", 22),
        text("Opis2", 29, 37, 42, 10, "Klikaj świecące rzeczy (komputer: myszka albo E, telefon: przycisk na ekranie). Grajcie razem - zagadki są wspólne!", 18, "#e8dcc4", { bold: false }),
        text("Rekord", 29, 50, 42, 6, "", 20, "#9fe0a8"),
        button("Graj", 37, 62, 26, 12, "▶ Wejdź do zamku", "#2f9e57", 28),
      ],
    },
    {
      id: "pcWygrana", name: "Wygrana", open: false, modal: true,
      elements: [
        el("frame", "Okno", 28, 18, 44, 60, { bg: "#1e1a14", bgOpacity: 0.96, radius: 26, border: "#ffd700" }),
        text("Tytul", 28, 22, 44, 11, "💰 SKARB ZDOBYTY!", 44, "#ffd700"),
        text("Czas", 30, 35, 40, 8, "⏱ Czas: 0:00", 32),
        text("Rekord", 30, 44, 40, 6, "", 22, "#9fe0a8"),
        text("Info", 30, 51, 40, 6, "Za chwilę zamek wylosuje nowe zagadki!", 17, "#e8dcc4", { bold: false }),
        button("Ok", 39, 62, 22, 10, "🎉 Super!", "#2f9e57", 26),
      ],
    },
  ];
}

const badge = (name: string, icon: string, description: string, reward: number): BadgeDef => ({ id: "pcb-" + name, name, icon, description, trigger: "script", reward });

const SOUNDS: WorldSound[] = [
  { id: "pc-muzyka", name: "Leśna przygoda", url: "/music/lesna-przygoda.mp3", volume: 0.3 },
  { id: "pc-ton1", name: "ton1", volume: 0.6, url: synth([[523, 0.3, 0.6]]) },
  { id: "pc-ton2", name: "ton2", volume: 0.6, url: synth([[659, 0.3, 0.6]]) },
  { id: "pc-ton3", name: "ton3", volume: 0.6, url: synth([[784, 0.3, 0.6]]) },
  { id: "pc-ton4", name: "ton4", volume: 0.6, url: synth([[988, 0.3, 0.6]]) },
  { id: "pc-dobrze", name: "dobrze", volume: 0.6, url: synth([[784, 0.08, 0.6], [1047, 0.18, 0.6]]) },
  { id: "pc-zle", name: "zle", volume: 0.6, url: synth([[220, 0.12, 0.5, "square"], [180, 0.22, 0.5, "square"]]) },
  { id: "pc-klik", name: "klik", volume: 0.5, url: synth([[1200, 0.04, 0.4]]) },
  { id: "pc-kartka", name: "kartka", volume: 0.5, url: synth([[300, 0.12, 0.3, "noise"]]) },
  { id: "pc-drzwi", name: "drzwi", volume: 0.7, url: synth([[110, 0.4, 0.5, "noise"], [523, 0.1, 0.6], [784, 0.25, 0.6]]) },
  { id: "pc-skarb", name: "skarb", volume: 0.7, url: synth([[523, 0.12, 0.7], [659, 0.12, 0.7], [784, 0.12, 0.7], [1047, 0.12, 0.7], [1319, 0.5, 0.7]]) },
];

export function demoPuzzleCastle(): WorldData {
  const w = emptyWorld();
  return {
    ...w,
    parts: buildParts(),
    scripts: [{ id: "pc-gra", name: "Zagadki", type: "lua", enabled: true, source: gameScript() }],
    guis: guis(),
    skyColor: "#9fd0ff",
    skybox: "day",
    atmosphere: { hour: 16, cycle: 0 },
    gravity: 196.2,
    tools: [],
    pvp: false,
    genre: "puzzle",
    sounds: SOUNDS,
    music: "Leśna przygoda",
    badges: [
      welcomeBadge(),
      badge("Pierwsza zagadka", "📖", "Otwórz kłódkę kodem z ksiąg", 5),
      badge("Mistrz zagadek", "💰", "Zdobądź skarb z Zamku Zagadek", 20),
      badge("Szybki umysł", "⚡", "Zdobądź skarb w mniej niż 4 minuty", 25),
    ],
  };
}
