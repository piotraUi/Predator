// 🎨 Kolorowy Parkiet - imprezowa minigra dla wielu graczy (i dla jednego).
// Parkiet z kolorowych płytek wisi nad basenem galaretki. Co rundę tablica pokazuje kolor - trzeba
// stanąć na płytce tego koloru, zanim skończy się czas, bo wszystkie inne płytki znikają!
// Rundy są coraz szybsze, dochodzą kolory, a co kilka rund jest niespodzianka (kolor zmienia się
// w ostatniej chwili). Kto spadnie, ląduje miękko w galaretce i kibicuje z trybun.
// Wygrywa ostatni gracz na parkiecie; w pojedynkę bijesz swój rekord rund. Rekordy się zapisują.
import { DEFAULT_AVATAR } from "../catalog.ts";
import type { GuiDef, GuiEl } from "../gui.ts";
import type { Avatar, BadgeDef, Part, WorldData, WorldScript, WorldSound } from "../types.ts";
import { emptyWorld, welcomeBadge } from "../world.ts";
import { synth } from "./candyTycoon.ts";

/** rozmiar parkietu w płytkach i płytki w studs */
export const FLOOR_N = 9;
export const TILE = 8;
/** wierzch płytek */
export const FLOOR_Y = 30;
export const LOBBY = { x: 0, y: FLOOR_Y, z: 80 };

export const COLORS: { name: string; hex: string; icon: string }[] = [
  { name: "CZERWONY", hex: "#ff3b4e", icon: "🟥" },
  { name: "NIEBIESKI", hex: "#2f7dff", icon: "🟦" },
  { name: "ZIELONY", hex: "#28c76f", icon: "🟩" },
  { name: "ŻÓŁTY", hex: "#ffd23f", icon: "🟨" },
  { name: "FIOLETOWY", hex: "#9b5cff", icon: "🟪" },
  { name: "POMARAŃCZOWY", hex: "#ff8a1f", icon: "🟧" },
];

/** boty grają, gdy jesteś sam - każdy ma swój nick i wygląd jak zwykły gracz */
export const BOTS: { nick: string; look: Partial<Avatar> }[] = [
  { nick: "Kuba_Pro", look: { torso: "#e63946", arms: "#f5cd30", legs: "#1d3557", hair: "hair-messy", hairColor: "#3b2314" } },
  { nick: "zuzia2015", look: { torso: "#ff8fab", arms: "#ffd7b5", legs: "#6d4c9f", hair: "hair-ponytail", hairColor: "#b5651d", head: "#ffd7b5" } },
  { nick: "MrKlocek", look: { torso: "#2a9d8f", legs: "#264653", hair: "hair-spiky", hairColor: "#1a1a1a" } },
  { nick: "olek_xd", look: { torso: "#222222", arms: "#e0ac69", head: "#e0ac69", legs: "#457b9d", hair: "hair-wolfcut", hairColor: "#4a2f1b" } },
  { nick: "Maja_Star", look: { torso: "#8338ec", legs: "#222222", hair: "hair-long", hairColor: "#f0d58c" } },
];

function buildParts(): Part[] {
  const parts: Part[] = [];
  let id = 0;
  const P = (o: Partial<Part>): Part => {
    const p: Part = { id: "cf" + id++, name: "Klocek", shape: "box", kind: "normal", x: 0, y: 0, z: 0, sx: 1, sy: 1, sz: 1, ry: 0, color: "#cccccc", transparency: 0, collide: true, material: "plastic", ...o };
    parts.push(p);
    return p;
  };
  const half = (FLOOR_N * TILE) / 2;
  // parkiet: płytki Pole_1..Pole_81 (kolory nadaje skrypt)
  let k = 0;
  for (let j = 0; j < FLOOR_N; j++)
    for (let i = 0; i < FLOOR_N; i++) {
      k++;
      P({ name: "Pole_" + k, x: -half + TILE / 2 + i * TILE, y: FLOOR_Y - 0.5, z: -half + TILE / 2 + j * TILE, sx: TILE - 0.3, sy: 1, sz: TILE - 0.3, color: COLORS[(i + j) % 4].hex, material: "neon", locked: true });
    }
  // rama parkietu (bez podłogi - tylko ozdoba, stoi poniżej płytek, więc nie da się na niej schować)
  for (const s of [-1, 1]) {
    P({ name: "Rama", x: 0, y: FLOOR_Y - 3, z: s * (half + 1.5), sx: FLOOR_N * TILE + 6, sy: 2, sz: 3, color: "#2a2340", material: "metal" });
    P({ name: "Rama", x: s * (half + 1.5), y: FLOOR_Y - 3, z: 0, sx: 3, sy: 2, sz: FLOOR_N * TILE, color: "#2a2340", material: "metal" });
    P({ name: "Neon ramy", x: 0, y: FLOOR_Y - 1.9, z: s * (half + 1.5), sx: FLOOR_N * TILE + 6, sy: 0.25, sz: 0.6, color: "#ff5dd8", material: "neon", collide: false });
    P({ name: "Neon ramy", x: s * (half + 1.5), y: FLOOR_Y - 1.9, z: 0, sx: 0.6, sy: 0.25, sz: FLOOR_N * TILE, color: "#5de4ff", material: "neon", collide: false });
  }
  // filary pod ramą
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) P({ name: "Filar", shape: "cylinder", x: x * (half + 1.5), y: 13, z: z * (half + 1.5), sx: 3, sy: 28, sz: 3, color: "#3a2f5c", material: "metal" });
  // basen galaretki (miękkie lądowanie)
  P({ name: "Galaretka", x: 0, y: 2, z: 0, sx: 200, sy: 4, sz: 200, color: "#ff7ad9", material: "glass", transparency: 0.15 });
  P({ name: "Brzeg basenu", x: 0, y: 0, z: 0, sx: 210, sy: 2, sz: 210, color: "#5a3d8a" });
  for (let b = 0; b < 26; b++) {
    const a = b * 2.4;
    P({ name: "Bąbel", shape: "sphere", x: Math.cos(a) * (20 + b * 2.5), y: 4.3, z: Math.sin(a) * (20 + b * 2.5), sx: 2 + (b % 3), sy: 1.2, sz: 2 + (b % 3), color: "#ffc2ef", material: "glass", transparency: 0.3, collide: false });
  }
  // poczekalnia z trybunami (za szybą - z niej nie wejdzie się na parkiet w trakcie rundy)
  const L = LOBBY;
  P({ name: "Poczekalnia", x: L.x, y: L.y - 1, z: L.z, sx: 70, sy: 2, sz: 36, color: "#3b3160", material: "plastic" });
  P({ name: "Dywan", x: L.x, y: L.y + 0.02, z: L.z + 4, sx: 24, sy: 0.05, sz: 22, color: "#e94e9b", collide: false });
  P({ name: "Spawn", kind: "spawn", x: L.x, y: L.y + 0.2, z: L.z + 8, sx: 8, sy: 0.4, sz: 8, color: "#ffd23f", material: "neon" });
  P({ name: "Szyba", x: L.x, y: L.y + 5, z: L.z - 18, sx: 70, sy: 10, sz: 0.6, color: "#bfe9ff", material: "glass", transparency: 0.7 });
  for (const s of [-1, 1]) P({ name: "Ściana", x: L.x + s * 35, y: L.y + 5, z: L.z, sx: 0.6, sy: 10, sz: 36, color: "#bfe9ff", material: "glass", transparency: 0.7 });
  P({ name: "Ściana", x: L.x, y: L.y + 5, z: L.z + 18, sx: 70, sy: 10, sz: 0.6, color: "#bfe9ff", material: "glass", transparency: 0.7 });
  for (let r = 0; r < 3; r++)
    for (const s of [-1, 1]) P({ name: "Trybuna", x: L.x + s * 24, y: L.y + 0.75 + r * 1.5, z: L.z - 4 + r * 4, sx: 18, sy: 1.5 + r * 3, sz: 4, color: r % 2 ? "#5b4a8f" : "#6d5aa8" });
  // tablica z kolorem nad parkietem (skrypt zmienia jej kolor)
  P({ name: "Tablica tło", x: 0, y: FLOOR_Y + 26, z: -half - 12, sx: 46, sy: 18, sz: 2, color: "#1b1530", material: "metal" });
  P({ name: "Tablica", x: 0, y: FLOOR_Y + 26, z: -half - 10.8, sx: 40, sy: 13, sz: 0.4, color: "#ffffff", material: "neon", collide: false, label: "KOLOROWY PARKIET" });
  for (const s of [-1, 1]) P({ name: "Maszt tablicy", x: s * 20, y: FLOOR_Y + 8, z: -half - 12, sx: 2, sy: 36, sz: 2, color: "#3a2f5c", material: "metal" });
  // reflektory i kule disco
  for (const [x, z, c] of [[-50, -50, "#ff5dd8"], [50, -50, "#5de4ff"], [-50, 40, "#ffd23f"], [50, 40, "#7dff9b"]] as [number, number, string][]) {
    P({ name: "Wieża światła", x, y: 25, z, sx: 2, sy: 50, sz: 2, color: "#3a2f5c", material: "metal" });
    P({ name: "Reflektor", shape: "sphere", x, y: 51, z, sx: 4, sy: 4, sz: 4, color: c, material: "neon", collide: false, light: { color: c, range: 90, brightness: 1.4 } });
  }
  P({ name: "Kula disco", shape: "sphere", x: 0, y: FLOOR_Y + 40, z: 0, sx: 7, sy: 7, sz: 7, color: "#e8e8ff", material: "metal", collide: false, spin: true, emitter: "sparks" });
  P({ name: "Lina kuli", x: 0, y: FLOOR_Y + 52, z: 0, sx: 0.3, sy: 18, sz: 0.3, color: "#888899", collide: false });
  // gwiazdka bonusowa (skrypt stawia ją na płytce)
  P({ name: "Gwiazdka", x: 0, y: -50, z: 0, sx: 3, sy: 3, sz: 3, ry: 45, color: "#ffe14d", material: "neon", collide: false, spin: true, emitter: "magic" });
  // boty (niewidoczne, dopóki skrypt ich nie wpuści)
  BOTS.forEach((b, i) => P({ name: "Bot_" + (i + 1), kind: "npc", characterId: "cf-bot" + (i + 1), label: b.nick, x: -8 + i * 4, y: -60, z: L.z, sx: 2, sy: 5, sz: 1, transparency: 1, collide: false }));
  return parts;
}

function gameScript() {
  return `-- 🎨 Kolorowy Parkiet: rundy, znikające płytki, eliminacje i rekordy.
local N = ${FLOOR_N}
local ILE = N * N
local TILE = ${TILE}
local POL = ${(FLOOR_N * TILE) / 2}
local Y = ${FLOOR_Y}
local LOBBY = { x = ${LOBBY.x}, y = ${LOBBY.y + 1}, z = ${LOBBY.z + 6} }
local KOLORY = {
  ${COLORS.map((c) => `{ nazwa = "${c.name}", hex = "${c.hex}", ikona = "${c.icon}" }`).join(",\n  ")}
}
local MAX_RUND = 25

local faza = "czekanie"   -- czekanie | odliczanie | kolor | znika | koniec
local czas = 0            -- sekundy do końca fazy
local czasFazy = 1
local runda = 0
local cel = 1             -- indeks koloru do zapamiętania
local pola = {}           -- kolor każdej płytki
local gracze = {}         -- p -> { gra = true/false, rundy = n, rekord = n }
local startowalo = 0
local gwiazdka = nil
local niespodzianka = false

local napisy = {}          -- ostatnio wysłane napisy (nie wysyłamy drugi raz tego samego)
local paski = {}
local takt = 0

local function kto() return getPlayers() end

-- ---------- boty ----------
local NICKI = { ${BOTS.map((b) => `"${b.nick}"`).join(", ")} }
local boty = {}
for i, nick in ipairs(NICKI) do
  boty[i] = { part = "Bot_" .. i, nick = nick, jest = false, gra = false, spada = 0, czeka = 0, tx = 0, tz = 0, szybkosc = 13 + math.random() * 4, spryt = math.random() }
end
local czatPauza = 0
local bezLudzi = 0

local function chetniGracze()
  local n = 0
  for _, p in ipairs(kto()) do if gracze[p] and not gracze[p].ogladam then n = n + 1 end end
  return n
end

local function gadaj(b, teksty, szansa)
  if czatPauza <= 0 and math.random() < szansa then
    czatPauza = 5
    say("💬 " .. b.nick .. ": " .. teksty[math.random(1, #teksty)])
  end
end

local function doPoczekalni(b)
  b.spada = 0
  b.czeka = math.random() * 2
  b.tx, b.tz = LOBBY.x + math.random(-26, 26), LOBBY.z + math.random(-6, 8)
  setPosition(b.part, b.tx, LOBBY.y + 1.5, b.tz)
end

local function pokazBota(b, tak)
  if b.jest == tak then return end
  b.jest = tak
  b.gra = false
  if tak then
    setTransparency(b.part, 0)
    doPoczekalni(b)
  else
    setTransparency(b.part, 1)
    setPosition(b.part, 0, -60, LOBBY.z)
  end
end

local function botyZywe()
  local n = 0
  for _, b in ipairs(boty) do if b.gra then n = n + 1 end end
  return n
end

local function pole(x, z)
  local i = math.floor((x + POL) / TILE)
  local j = math.floor((z + POL) / TILE)
  if i < 0 or i >= N or j < 0 or j >= N then return nil end
  return j * N + i + 1
end

local function napis(p, gui, el, tekst)
  local k = p .. "|" .. gui .. "|" .. el
  if napisy[k] ~= tekst then
    napisy[k] = tekst
    setGuiText(p, gui, el, tekst)
  end
end

local function wszystkim(gui, el, tekst)
  for _, p in ipairs(kto()) do napis(p, gui, el, tekst) end
end

local function ludzieWGrze()
  local n = 0
  for _, p in ipairs(kto()) do if gracze[p] and gracze[p].gra then n = n + 1 end end
  return n
end

local function srodek(i)
  local x = (i - 1) % N
  local z = math.floor((i - 1) / N)
  return -POL + TILE / 2 + x * TILE, -POL + TILE / 2 + z * TILE
end

local function zywi() return ludzieWGrze() + botyZywe() end

-- bot wybiera płytkę: jedną z bliskich w danym kolorze (czasem się myli, im dalej w grę, tym częściej)
local function wybierzCel(b, kolor, moznaPomylka)
  local bx, _, bz = getPosition(b.part)
  local pomylka = moznaPomylka and runda > 3 and math.random() < math.min(0.45, (runda - 3) * 0.04 + (1 - b.spryt) * 0.15)
  local lista = {}
  for i = 1, ILE do
    if (pola[i] == kolor) ~= pomylka then
      local x, z = srodek(i)
      lista[#lista + 1] = { x = x, z = z, d = (x - bx) ^ 2 + (z - bz) ^ 2 + math.random() * 60 }
    end
  end
  table.sort(lista, function(a, c) return a.d < c.d end)
  local w = lista[1]
  if not w then return end
  b.tx, b.tz = w.x + math.random(-22, 22) / 10, w.z + math.random(-22, 22) / 10
  -- czas reakcji jak u człowieka
  b.czeka = 0.2 + (1 - b.spryt) * 0.4 + math.random() * 0.4
end

local function pokazTablice(nazwa, kolor)
  setColor("Tablica", kolor)
  setLabel("Tablica", nazwa)
end

local function pasek(ulamek)
  local v = math.floor(clamp(ulamek, 0, 1) * 24 + 0.5)
  for _, p in ipairs(kto()) do
    if paski[p] ~= v then
      paski[p] = v
      PlayerGui(p).Runda.Pasek.Size = UDim2.new(0.36 * v / 24 + 0.002, 0, 0.012, 0)
    end
  end
end

local function odswiezLiczniki()
  local z = zywi()
  wszystkim("Runda", "Info", "Runda " .. runda .. "   ·   🧍 Na parkiecie: " .. z)
end

-- nowe kolory płytek: im dalej, tym więcej kolorów i mniej bezpiecznych płytek
local function losujPola()
  local ileKolorow = math.min(#KOLORY, 3 + math.floor(runda / 3))
  cel = math.random(1, ileKolorow)
  local bezpiecznych = math.max(4, 14 - runda)
  local wolne = {}
  for i = 1, ILE do wolne[i] = i end
  for i = 1, ILE do
    local inny = math.random(1, ileKolorow - 1)
    if inny >= cel then inny = inny + 1 end
    pola[i] = inny
  end
  for n = 1, bezpiecznych do
    local k = math.random(n, ILE)
    wolne[n], wolne[k] = wolne[k], wolne[n]
    pola[wolne[n]] = cel
  end
  for i = 1, ILE do
    setColor("Pole_" .. i, KOLORY[pola[i]].hex)
    setCollide("Pole_" .. i, true)
    setTransparency("Pole_" .. i, 0)
  end
  -- gwiazdka bonusowa na jednej z bezpiecznych płytek (od 3. rundy)
  gwiazdka = nil
  if runda >= 3 and math.random() < 0.6 then
    gwiazdka = wolne[math.random(1, bezpiecznych)]
    local x, z = srodek(gwiazdka)
    setPosition("Gwiazdka", x, Y + 2.5, z)
  else
    setPosition("Gwiazdka", 0, -50, 0)
  end
end

local function ogloszenie(tekst, kolor)
  wszystkim("Runda", "Kolor", tekst)
  for _, p in ipairs(kto()) do PlayerGui(p).Runda.Swatch.BackgroundColor3 = kolor end
end

local function nowaRunda()
  runda = runda + 1
  losujPola()
  niespodzianka = runda >= 4 and runda % 4 == 0
  czasFazy = math.max(1.6, 4.6 - runda * 0.2)
  czas = czasFazy
  faza = "kolor"
  local k = KOLORY[cel]
  if niespodzianka then
    -- najpierw fałszywy kolor; prawdziwy pojawi się w połowie czasu
    local falsz = cel % #KOLORY + 1
    ogloszenie(KOLORY[falsz].nazwa .. "?", KOLORY[falsz].hex)
    pokazTablice(KOLORY[falsz].nazwa .. "?", KOLORY[falsz].hex)
    wszystkim("Runda", "Rada", "🌀 NIESPODZIANKA! Uważaj - kolor może się zmienić!")
  else
    ogloszenie(k.nazwa, k.hex)
    pokazTablice(k.nazwa, k.hex)
    wszystkim("Runda", "Rada", "Stań na płytce w kolorze: " .. string.lower(k.nazwa))
  end
  for _, b in ipairs(boty) do
    if b.gra then wybierzCel(b, niespodzianka and (cel % #KOLORY + 1) or cel, not niespodzianka) end
  end
  playSound("", "runda")
  odswiezLiczniki()
end

local function znikaj()
  faza = "znika"
  czas = 2.4
  for i = 1, ILE do
    if pola[i] ~= cel then
      setCollide("Pole_" .. i, false)
      setTransparency("Pole_" .. i, 0.85)
    end
  end
  setPosition("Gwiazdka", 0, -50, 0)
  for _, b in ipairs(boty) do
    if b.gra then
      local x, _, z = getPosition(b.part)
      local i = pole(x, z)
      if not i or pola[i] ~= cel then
        b.gra = false
        b.spada = 2.2
        npcWalk(b.part, x, 5, z, 30)
        gadaj(b, { "nieee", "aaa!", "no nie xd", "lag!!", "ugh" }, 0.6)
      end
    end
  end
  playSound("", "znika")
  wszystkim("Runda", "Rada", "⬇ Płytki znikają!")
end

local function zapiszWynik(p)
  local g = gracze[p]
  if g.rundy > g.rekord then
    g.rekord = g.rundy
    saveData(p, "rekord", g.rekord)
  end
  local glob = loadGlobal("rekordParkietu", 0)
  if g.rundy > glob then
    saveGlobal("rekordParkietu", g.rundy)
    saveGlobal("rekordParkietuNick", playerName(p))
  end
end

local function koniecGracza(p, wygral)
  local g = gracze[p]
  if not g or not g.gra then return end
  g.gra = false
  zapiszWynik(p)
  if g.rundy >= 10 then awardBadge(p, "10 rund na parkiecie") end
  napis(p, "Koniec", "Tytul", wygral and "🏆 WYGRANA!" or "🍮 PLUM! Galaretka!")
  napis(p, "Koniec", "Wynik", "Przetrwane rundy: " .. g.rundy)
  local glob = loadGlobal("rekordParkietu", 0)
  napis(p, "Koniec", "Rekord", "Twój rekord: " .. g.rekord .. "   ·   🏆 Rekord gry: " .. (glob > 0 and (glob .. " (" .. loadGlobal("rekordParkietuNick", "-") .. ")") or "--"))
  showGui(p, "Koniec")
  hideGui(p, "Runda")
  teleport(p, LOBBY.x + math.random(-8, 8), LOBBY.y, LOBBY.z)
  if not wygral then
    playSound(p, "plum")
    say("🍮 " .. playerName(p) .. " wpada do galaretki po " .. g.rundy .. " rundach!")
  end
end

local function koniecGry()
  faza = "koniec"
  czas = 4
  local zBotami = false
  for _, b in ipairs(boty) do if b.jest then zBotami = true end end
  local zwyciezca = nil
  if ludzieWGrze() == 0 and botyZywe() > 0 then
    for _, b in ipairs(boty) do if b.gra then zwyciezca = b break end end
    say("🏆 " .. zwyciezca.nick .. " wygrywa Kolorowy Parkiet!")
    gadaj(zwyciezca, { "ez", "gg", "udalo sie!!", "jeszcze raz?" }, 1)
  end
  for _, b in ipairs(boty) do
    if b.gra then b.gra = false doPoczekalni(b) end
  end
  for _, p in ipairs(kto()) do
    local g = gracze[p]
    if g and g.gra then
      if startowalo > 1 and not zBotami then
        awardBadge(p, "Mistrz parkietu")
        addScore(p, 10)
        say("🏆 " .. playerName(p) .. " wygrywa Kolorowy Parkiet!")
      elseif startowalo > 1 and g.rundy < MAX_RUND then
        addScore(p, 3)
        say("🏆 " .. playerName(p) .. " wygrywa Kolorowy Parkiet!")
      elseif g.rundy >= MAX_RUND then
        awardBadge(p, "Mistrz parkietu")
      end
      playSound(p, "wygrana")
      koniecGracza(p, true)
    end
  end
  for i = 1, ILE do setCollide("Pole_" .. i, true) setTransparency("Pole_" .. i, 0) end
  pokazTablice("KOLOROWY PARKIET", "#ffffff")
end

local function startGry()
  startowalo = 0
  runda = 0
  for _, p in ipairs(kto()) do
    local g = gracze[p]
    if g and not g.ogladam then
      g.gra = true
      g.rundy = 0
      startowalo = startowalo + 1
      hideGui(p, "Koniec")
      hideGui(p, "Lobby")
      showGui(p, "Runda")
      local x, z = srodek(math.random(1, ILE))
      teleport(p, x, Y + 1, z)
    end
  end
  if startowalo == 0 then faza = "czekanie" return end
  for i = 1, ILE do setCollide("Pole_" .. i, true) setTransparency("Pole_" .. i, 0) end
  bezLudzi = 0
  -- sam na parkiecie: wchodzą boty
  local samotny = startowalo == 1 and chetniGracze() == 1
  for _, b in ipairs(boty) do
    pokazBota(b, samotny)
    if samotny then
      b.gra = true
      b.spada = 0
      local x, z = srodek(math.random(1, ILE))
      setPosition(b.part, x, Y + 2.5, z)
      startowalo = startowalo + 1
    end
  end
  if samotny then gadaj(boty[math.random(1, #boty)], { "powodzenia!", "hej", "tym razem wygram", "gl hf" }, 0.9) end
  nowaRunda()
end

local function lobbyTekst()
  for _, p in ipairs(kto()) do
    local g = gracze[p]
    if g and not g.gra then
      if faza == "odliczanie" then
        napis(p, "Lobby", "Status", g.ogladam and "👀 Oglądasz - kliknij Graj, żeby dołączyć" or ("🎉 Start za " .. math.ceil(czas) .. " s - przygotuj się!"))
      elseif faza == "kolor" or faza == "znika" then
        napis(p, "Lobby", "Status", "⏳ Trwa runda " .. runda .. " - na parkiecie: " .. zywi() .. ". Zaraz następna gra!")
      else
        napis(p, "Lobby", "Status", "⏳ Czekamy na graczy...")
      end
      napis(p, "Lobby", "Graj", g.ogladam and "▶ Graj" or "👀 Tylko oglądam")
    end
  end
end

onPlayerJoin(function(p)
  gracze[p] = { gra = false, rundy = 0, rekord = loadData(p, "rekord", 0), ogladam = false }
  napis(p, "Lobby", "Rekord", "⭐ Twój rekord: " .. gracze[p].rekord .. " rund   ·   🏆 Rekord gry: " .. loadGlobal("rekordParkietu", 0))
  showGui(p, "Lobby")
end)

onPlayerLeave(function(p)
  gracze[p] = nil
  paski[p] = nil
  for k in pairs(napisy) do
    if string.sub(k, 1, #p + 1) == p .. "|" then napisy[k] = nil end
  end
end)

onGuiClick(function(p, gui, b)
  local g = gracze[p]
  if not g then return end
  if gui == "Lobby" and b == "Graj" then
    g.ogladam = not g.ogladam
    lobbyTekst()
  elseif gui == "Koniec" then
    hideGui(p, "Koniec")
    showGui(p, "Lobby")
    napis(p, "Lobby", "Rekord", "⭐ Twój rekord: " .. g.rekord .. " rund   ·   🏆 Rekord gry: " .. loadGlobal("rekordParkietu", 0))
  end
end)

onTouch("Galaretka", function(p)
  if gracze[p] and gracze[p].gra then koniecGracza(p, false) end
end)

onTouch("Gwiazdka", function(p)
  local g = gracze[p]
  if g and g.gra and gwiazdka then
    gwiazdka = nil
    setPosition("Gwiazdka", 0, -50, 0)
    addScore(p, 2)
    playSound(p, "gwiazdka")
    tell(p, "⭐ Gwiazdka! +2 punkty")
  end
end)

onDied(function(p)
  if gracze[p] and gracze[p].gra then koniecGracza(p, false) end
end)

-- ruch botów: na parkiecie biegną do płytki, w poczekalni kręcą się i czasem podskakują
every(0.1, function()
  czatPauza = czatPauza - 0.1
  local samotny = chetniGracze() == 1
  for _, b in ipairs(boty) do
    -- w poczekalni boty czekają razem z samotnym graczem; gdy przyjdzie drugi człowiek, wychodzą
    if faza == "czekanie" or faza == "odliczanie" then pokazBota(b, samotny) end
    if b.jest then
      if b.spada > 0 then
        b.spada = b.spada - 0.1
        if b.spada <= 0 then doPoczekalni(b) end
      elseif b.czeka > 0 then
        b.czeka = b.czeka - 0.1
      elseif b.gra then
        if faza == "kolor" then npcStep(b.part, b.tx, b.tz, b.szybkosc, 0.12) end
      else
        local x, y, z = getPosition(b.part)
        if (x - b.tx) ^ 2 + (z - b.tz) ^ 2 > 1 then
          npcStep(b.part, b.tx, b.tz, 9, 0.12)
        elseif math.random() < 0.04 then
          if math.random() < 0.3 then
            npcWalk(b.part, x, y + 3, z, 18)
            after(0.2, function() if b.jest and not b.gra then npcWalk(b.part, x, y, z, 18) end end)
          else
            b.tx, b.tz = LOBBY.x + math.random(-26, 26), LOBBY.z + math.random(-6, 8)
          end
        end
      end
    end
  end
end)

every(0.1, function()
  czas = czas - 0.1
  -- kto spadł z parkietu, ten odpada (nawet jeśli nie dotknął galaretki)
  if faza == "kolor" or faza == "znika" then
    for _, p in ipairs(kto()) do
      local g = gracze[p]
      if g and g.gra then
        local x, y, z = getPlayerPosition(p)
        if y and y < Y - 6 then koniecGracza(p, false) end
      end
    end
  end
  if faza == "czekanie" then
    local chetni = 0
    for _, p in ipairs(kto()) do if gracze[p] and not gracze[p].ogladam then chetni = chetni + 1 end end
    if chetni > 0 then faza = "odliczanie" czas = 8 end
  elseif faza == "odliczanie" then
    if czas <= 0 then startGry() end
  elseif faza == "kolor" then
    pasek(czas / czasFazy)
    wszystkim("Runda", "Czas", "⏱ " .. math.max(0, math.ceil(czas)) .. " s")
    if niespodzianka and czas <= czasFazy / 2 then
      niespodzianka = false
      local k = KOLORY[cel]
      ogloszenie("🌀 " .. k.nazwa .. "!", k.hex)
      pokazTablice(k.nazwa .. "!", k.hex)
      wszystkim("Runda", "Rada", "🌀 Zmiana! Teraz: " .. string.lower(k.nazwa) .. " - szybko!")
      for _, b in ipairs(boty) do if b.gra then wybierzCel(b, cel, true) end end
      playSound("", "runda")
    end
    if czas <= 0 then znikaj() end
  elseif faza == "znika" then
    pasek(0)
    if czas <= 0 then
      -- runda przetrwana
      for _, p in ipairs(kto()) do
        local g = gracze[p]
        if g and g.gra then
          g.rundy = runda
          addScore(p, 1)
          if runda == 1 then awardBadge(p, "Pierwsza runda") end
        end
      end
      local z = zywi()
      -- gdy odpadli wszyscy ludzie, boty grają jeszcze najwyżej 2 rundy
      if ludzieWGrze() == 0 then bezLudzi = bezLudzi + 1 end
      if z == 0 or (startowalo > 1 and z <= 1) or bezLudzi > 2 or runda >= MAX_RUND then koniecGry()
      else nowaRunda() end
    end
  elseif faza == "koniec" then
    if czas <= 0 then faza = "czekanie" end
  end
  takt = takt + 1
  if takt % 5 == 0 then lobbyTekst() end
  if faza == "kolor" or faza == "znika" then odswiezLiczniki() end
end)
`;
}

function guis(): GuiDef[] {
  let n = 0;
  const el = (type: GuiEl["type"], name: string, x: number, y: number, w: number, h: number, o: Partial<GuiEl> = {}): GuiEl => ({ id: `cf${++n}`, type, name, x, y, w, h, ...o });
  const text = (name: string, x: number, y: number, w: number, h: number, t: string, size: number, color = "#ffffff", o: Partial<GuiEl> = {}) =>
    el("text", name, x, y, w, h, { text: t, fontSize: size, color, align: "center", bold: true, ...o });
  return [
    {
      id: "cfLobby", name: "Lobby", open: true,
      elements: [
        el("frame", "Tlo", 30, 9, 40, 17, { bg: "#1b1530", bgOpacity: 0.92, radius: 20, border: "#ff5dd8" }),
        text("Tytul", 30, 9.8, 40, 6.5, "🎨 KOLOROWY PARKIET", 34, "#ffd23f"),
        text("Status", 31, 16.3, 38, 4.4, "⏳ Czekamy na graczy...", 19, "#ffffff", { bold: false }),
        text("Rekord", 31, 20.6, 38, 4, "⭐ Twój rekord: 0 rund", 16, "#c9b8ff", { bold: false }),
        el("button", "Graj", 41, 27.5, 18, 6, { text: "👀 Tylko oglądam", fontSize: 18, bold: true, color: "#ffffff", bg: "#5b4a8f", radius: 14, align: "center", border: "#ffffff40" }),
        el("frame", "Rada", 27, 72, 46, 9, { bg: "#000000", bgOpacity: 0.45, radius: 16 }),
        text("Rada1", 28, 72.5, 44, 4.2, "Stań na płytce w kolorze z tablicy, zanim skończy się czas!", 17, "#ffffff", { bold: false }),
        text("Rada2", 28, 76.4, 44, 4.2, "Inne płytki znikną. Ostatni na parkiecie wygrywa 🏆", 17, "#ffd23f", { bold: false }),
      ],
    },
    {
      id: "cfRunda", name: "Runda", open: false,
      elements: [
        el("frame", "Tlo", 30, 8.5, 40, 19.5, { bg: "#1b1530", bgOpacity: 0.9, radius: 20, border: "#ffffff55" }),
        el("frame", "Swatch", 32, 10.5, 7, 12, { bg: "#ff3b4e", radius: 14, border: "#ffffff" }),
        text("Kolor", 40, 10, 29, 8, "CZERWONY", 40, "#ffffff"),
        text("Czas", 40, 17.6, 14, 5, "⏱ 4 s", 26, "#ffd23f", { align: "left" }),
        text("Info", 52, 17.8, 17, 4.6, "Runda 1", 15, "#c9b8ff", { align: "right", bold: false }),
        el("frame", "PasekTlo", 32, 24.5, 36, 1.2, { bg: "#ffffff", bgOpacity: 0.15, radius: 6 }),
        el("frame", "Pasek", 32, 24.5, 36, 1.2, { bg: "#ffd23f", radius: 6 }),
        el("frame", "RadaTlo", 31, 29.5, 38, 5, { bg: "#000000", bgOpacity: 0.5, radius: 14 }),
        text("Rada", 31, 29.5, 38, 5, "", 18, "#ffffff", { bold: false }),
      ],
    },
    {
      id: "cfKoniec", name: "Koniec", open: false, modal: true,
      elements: [
        el("frame", "Okno", 28, 22, 44, 52, { bg: "#1b1530", bgOpacity: 0.96, radius: 26, border: "#ff5dd8" }),
        text("Tytul", 28, 26, 44, 11, "🍮 PLUM!", 46, "#ffd23f"),
        text("Wynik", 30, 38, 40, 7, "Przetrwane rundy: 0", 30),
        text("Rekord", 30, 46, 40, 6, "", 18, "#c9b8ff", { bold: false }),
        el("button", "Dalej", 38, 57, 24, 10.5, { text: "🎉 Jeszcze raz!", fontSize: 26, bold: true, color: "#ffffff", bg: "#22b562", radius: 18, align: "center", border: "#ffffff40" }),
      ],
    },
  ];
}

const badge = (name: string, icon: string, description: string, reward: number): BadgeDef => ({ id: "cfb-" + name, name, icon, description, trigger: "script", reward });

const SOUNDS: WorldSound[] = [
  { id: "cf-muzyka", name: "Plac zabaw", url: "/music/plac-zabaw.mp3", volume: 0.35 },
  { id: "cf-runda", name: "runda", volume: 0.6, url: synth([[660, 0.08, 0.6], [990, 0.14, 0.6]]) },
  { id: "cf-znika", name: "znika", volume: 0.6, url: synth([[700, 0.08, 0.5, "square"], [500, 0.08, 0.5, "square"], [300, 0.18, 0.5, "square"]]) },
  { id: "cf-plum", name: "plum", volume: 0.7, url: synth([[200, 0.08, 0.7], [140, 0.25, 0.6]]) },
  { id: "cf-gwiazdka", name: "gwiazdka", volume: 0.7, url: synth([[1568, 0.06, 0.6], [2093, 0.06, 0.6], [2637, 0.2, 0.5]]) },
  { id: "cf-wygrana", name: "wygrana", volume: 0.7, url: synth([[523, 0.12, 0.7], [659, 0.12, 0.7], [784, 0.12, 0.7], [1047, 0.4, 0.7]]) },
];

export function demoColorFloor(): WorldData {
  const w = emptyWorld();
  return {
    ...w,
    parts: buildParts(),
    scripts: [{ id: "cf-gra", name: "Parkiet", type: "lua", enabled: true, source: gameScript() } satisfies WorldScript],
    guis: guis(),
    characters: BOTS.map((b, i) => ({ id: "cf-bot" + (i + 1), name: b.nick, look: { ...DEFAULT_AVATAR, ...b.look }, scale: 1, accessories: [] })),
    skyColor: "#3a2466",
    skybox: "sunset",
    atmosphere: { hour: 18.5, cycle: 0 },
    gravity: 196.2,
    tools: [],
    pvp: false,
    genre: "minigames",
    sounds: SOUNDS,
    music: "Plac zabaw",
    badges: [
      welcomeBadge(),
      badge("Pierwsza runda", "🎨", "Przetrwaj pierwszą rundę", 5),
      badge("10 rund na parkiecie", "🔟", "Przetrwaj 10 rund w jednej grze", 15),
      badge("Mistrz parkietu", "🏆", "Wygraj z innymi graczami albo przetrwaj wszystkie 25 rund", 25),
    ],
  };
}
