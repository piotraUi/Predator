// Przykładowe minigry: Pizzeria Tycoon, Chowany, Wyścigi i Wieża Piekieł (jak Tower of Hell).
// Mapy są budowane z kodu (te same klocki, co w Studio), a zasady gry są w skryptach Lua.
import type { BadgeDef, Part, WorldData, WorldScript } from "../types.ts";
import type { GuiDef, GuiEl } from "../gui.ts";
import { makePart, makeTool, newId, spawnPart, welcomeBadge } from "../world.ts";
import { demoCandyTycoon } from "./candyTycoon.ts";
import { demoHardObby } from "./hardObby.ts";
import { stamp, synth } from "./kit.ts";

type Opts = Partial<Part>;

function builder() {
  const parts: Part[] = [];
  const box = (name: string, x: number, y: number, z: number, sx: number, sy: number, sz: number, color: string, o: Opts = {}) => {
    const p = makePart({ name, x, y, z, sx, sy, sz, color, ...o });
    parts.push(p);
    return p;
  };
  return { parts, box };
}

const script = (name: string, source: string): WorldScript => ({ id: newId(), name, type: "lua", enabled: true, source });
const badge = (name: string, icon: string, description: string, reward: number): BadgeDef => ({
  id: newId(),
  name,
  icon,
  description,
  trigger: "script",
  reward,
});
const HIDDEN: Opts = { transparency: 1, collide: false };

// =====================================================================
// Pizzeria Tycoon
// =====================================================================

const TYCOON_ITEMS = ["Ściany", "Piec", "Stoły", "Dach", "Neon", "Fontanna", "Wieża"];
/** ceny ulepszeń (ok. ×2 każde następne) i dochód, który dokładają */
export const TYCOON_COSTS = [10, 30, 70, 140, 260, 450, 800];
const TYCOON_INCOME = [1, 2, 3, 4, 6, 10, 20];

export function demoTycoon(): WorldData {
  const { parts, box } = builder();
  const stand = (name: string, x: number, base: number, z: number, sx: number, sy: number, sz: number, color: string, o: Opts = {}) =>
    box(name, x, base + sy / 2, z, sx, sy, sz, color, o);
  box("Trawa", 0, -0.5, 0, 400, 1, 400, "#62b346", { texture: "grass", locked: true });
  // plac na środku z fontanną, ławkami i latarniami
  stand("Plac", 0, 0, 0, 34, 0.25, 34, "#d7cfc2", { texture: "cobble" });
  stamp(parts, "fountain", 0, 0, 0, { y: 0.25 });
  const fountainTop = parts.filter((p) => p.name === "Tryskająca woda");
  for (const p of fountainTop) p.emitter = "splash";
  for (const [x, z] of [[-11, -11], [11, -11], [-11, 11], [11, 11]]) {
    const s = spawnPart(x, z);
    s.y = 0.35;
    s.sy = 0.2;
    s.color = "#c8bfb0";
    s.texture = "checker";
    parts.push(s);
  }
  stand("Tablica", 0, 0.25, -14.5, 9, 3, 0.4, "#5d4037", { texture: "planks", label: "🍕 Zajmij działkę i buduj pizzerię!" });
  // alejki do działek, z latarniami
  stand("Alejka", 0, 0, 0, 120, 0.2, 6, "#bdb3a4", { texture: "cobble" });
  stand("Alejka", 0, 0, 0, 6, 0.2, 120, "#bdb3a4", { texture: "cobble" });
  for (const t of [-48, -28, 28, 48])
    for (const [x, z] of [[t, 4.2], [4.2, t]]) {
      stand("Słup latarni", x, 0, z, 0.4, 6, 0.4, "#37474f", { shape: "cylinder", material: "metal" });
      box("Latarnia", x, 6.3, z, 0.9, 0.9, 0.9, "#fff3b0", { shape: "sphere", material: "neon", collide: false });
    }
  // drzewa i krzaki między działkami
  [[-22, -95], [22, -95], [-95, -22], [-95, 22], [95, -22], [95, 22], [-22, 95], [22, 95], [-20, -20], [20, 20]].forEach(([x, z], i) =>
    stamp(parts, "tree", x, z, i * 40, { seed: 200 + i, opts: { kind: i % 3 ? "oak" : "pine", h: 12 + (i % 3) * 2 } }),
  );

  const COLORS = ["#e63946", "#3a86ff", "#06d6a0", "#ffb703"];
  const plots: [number, number][] = [[-50, -50], [50, -50], [-50, 50], [50, 50]];
  plots.forEach(([cx, cz], idx) => {
    const i = idx + 1;
    const T = `Tycoon${i}`;
    const c = COLORS[idx];
    // front działki zwrócony do alejki (z = 0); u = w bok, v = w głąb działki (0 = front, 40 = tył)
    const dz = -Math.sign(cz);
    const W = (u: number, v: number): [number, number] => [cx + u, cz + dz * (20 - v)];
    /** klocek w układzie działki: szerokość su (w bok), głębokość sv */
    const P = (name: string, u: number, v: number, base: number, su: number, sy: number, sv: number, color: string, o: Opts = {}) => {
      const [x, z] = W(u, v);
      return stand(name, x, base, z, su, sy, sv, color, o);
    };
    const H = (o: Opts = {}): Opts => ({ ...HIDDEN, ...o });
    // ---- zawsze widać: podłoga, płotek, tabliczka i brama do zajęcia ----
    P(`${T} Podłoga`, 0, 20, 0, 40, 0.5, 40, "#e9e4da", { texture: "tiles" });
    for (const s of [-1, 1]) P("Płotek", s * 19.8, 20, 0.5, 0.4, 1.4, 40, "#ffffff");
    P("Płotek", 0, 39.8, 0.5, 40, 1.4, 0.4, "#ffffff");
    for (const s of [-1, 1]) P("Płotek", s * 14, 0.2, 0.5, 12, 1.4, 0.4, "#ffffff");
    P(`${T} Znak`, -8, -3, 0, 1.2, 7, 1.2, "#9e9e9e", { material: "neon", label: `Pizzeria ${i} - wolna` });
    P(`${T} Brama`, 0, -3, 0, 6, 0.4, 6, c, { material: "neon", label: "🍕 Zajmij działkę" });
    stamp(parts, "scooter", ...W(-15, -8), dz > 0 ? 180 : 0, { seed: i, opts: { colorKey: ["red", "blue", "green", "yellow"][idx] } });
    // ---- rzeczy do kupienia (na starcie niewidoczne) ----
    // Ściany: lokal 30 x 28 z drzwiami i witrynami od frontu
    const WALL = "#f4a261";
    P(`${T} Ściany`, 0, 36, 0.5, 30, 8, 1, WALL, H({ texture: "brick" }));
    for (const s of [-1, 1]) P(`${T} Ściany`, s * 15, 22, 0.5, 1, 8, 27, WALL, H({ texture: "brick" }));
    for (const s of [-1, 1]) {
      P(`${T} Ściany`, s * 13, 8, 0.5, 4, 8, 1, WALL, H({ texture: "brick" }));       // narożnik
      P(`${T} Ściany`, s * 7, 8, 0.5, 8, 2.5, 1, WALL, H({ texture: "brick" }));      // pod witryną
      P(`${T} Ściany`, s * 7, 8, 6.5, 8, 2, 1, WALL, H({ texture: "brick" }));        // nad witryną
      P(`${T} Ściany`, s * 7, 8, 3, 8, 3.5, 0.2, "#bfe6ff", H());                      // witryna
    }
    P(`${T} Ściany`, 0, 8, 6.5, 6, 2, 1, WALL, H({ texture: "brick" }));                // nad drzwiami
    // Piec: ceglana podstawa, kopuła, palenisko i komin
    P(`${T} Piec`, 0, 31, 0.5, 9, 3, 6, "#b5523b", H({ texture: "brick" }));
    P(`${T} Piec`, 0, 31, 3.5, 7, 4.5, 5, "#c0603f", H({ shape: "sphere", texture: "brick" }));
    P(`${T} Piec`, 0, 28.4, 3.6, 2.4, 1.6, 0.4, "#ff7b00", H({ material: "neon" }));
    P(`${T} Piec`, 2.2, 32, 7, 1.4, 6, 1.4, "#6d6875", H({ texture: "brick" }));
    P(`${T} Piec`, -6.5, 31, 0.5, 3, 3.2, 4, "#8d6e63", H({ texture: "planks" }));   // stół z ciastem
    P(`${T} Piec`, -6.5, 31, 3.7, 2, 0.2, 2, "#ffe0a3", H({ shape: "cylinder" }));    // ciasto
    // Stoły z obrusami w kratkę i krzesłami (można siedzieć)
    for (const [u, v] of [[-8, 13], [8, 13], [-8, 21], [8, 21]]) {
      P(`${T} Stoły`, u, v, 2.3, 4, 0.3, 4, "#d62828", H({ texture: "checker" }));
      P(`${T} Stoły`, u, v, 0.5, 0.6, 1.8, 0.6, "#555555", H());
      for (const s of [-1, 1]) P(`${T} Stoły`, u + s * 3, v, 0.5, 1.6, 1.1, 1.6, c, H({ kind: "seat" }));
      P(`${T} Stoły`, u, v, 2.6, 1.6, 0.15, 1.6, "#ffcf70", H({ shape: "cylinder" }));    // pizza na stole
    }
    // Dach i markiza w paski
    P(`${T} Dach`, 0, 22, 8.5, 32, 1, 30, "#8d5524", H({ texture: "planks" }));
    for (let k = 0; k < 8; k++) P(`${T} Dach`, -14 + k * 4, 5.6, 6.8, 4, 0.3, 4, k % 2 ? "#ffffff" : c, H());
    // Neon "PIZZA" nad wejściem
    P(`${T} Neon`, 0, 7.6, 9.5, 14, 3, 0.6, c, H({ material: "neon" }));
    P(`${T} Neon`, 9, 7.2, 9.5, 3, 3, 1, "#ffd166", H({ material: "neon", shape: "sphere" }));
    // Fontanna przed pizzerią (poza działką, przy alejce)
    P(`${T} Fontanna`, 12, -10, 0, 8, 1.2, 8, "#bdbdbd", H({ shape: "cylinder", texture: "stone" }));
    P(`${T} Fontanna`, 12, -10, 1.2, 7, 0.3, 7, "#4cc9f0", H({ shape: "cylinder", material: "neon" }));
    P(`${T} Fontanna`, 12, -10, 1.2, 1.2, 3, 1.2, "#e0e0e0", H({ shape: "cylinder" }));
    P(`${T} Fontanna`, 12, -10, 4.2, 2.2, 1.2, 2.2, "#ffd166", H({ shape: "sphere", material: "neon" }));
    // Wieża z wielką pizzą na szczycie
    P(`${T} Wieża`, 17.5, 35, 0.5, 4, 22, 4, "#6c757d", H({ texture: "stone" }));
    P(`${T} Wieża`, 17.5, 35, 22.5, 6, 1, 6, c, H({ material: "neon" }));
    P(`${T} Wieża`, 17.5, 35, 23.5, 9, 0.6, 9, "#ffcf70", H({ shape: "cylinder" }));
    P(`${T} Wieża`, 17.5, 35, 24.1, 7.5, 0.3, 7.5, "#e63946", H({ shape: "cylinder" }));
    // przyciski zakupów - każdy w innym miejscu (pojawiają się po kolei), z ceną nad głową
    TYCOON_ITEMS.forEach((item, n) => {
      P(`${T} Kup ${item}`, -12 + n * 4, 4, 0.5, 3, 0.4, 3, "#2ecc71", H({ material: "neon" }));
    });
  });

  const tycoon = `-- Pizzeria Tycoon: zajmij działkę, zarabiaj co sekundę i kupuj ulepszenia.
-- Punkty w rankingu to pieniądze 💰. Pieniądze i zbudowane ulepszenia zapisują się na koncie gracza.
local items = {
${TYCOON_ITEMS.map((k, n) => `  { key = "${k}", cost = ${TYCOON_COSTS[n]}, inc = ${TYCOON_INCOME[n]} },`).join("\n")}
}
local colors = { "#e63946", "#3a86ff", "#06d6a0", "#ffb703" }
local plotOwner = {}   -- działka -> gracz
local myPlot = {}      -- gracz -> działka
local step = {}        -- gracz -> który przycisk jest teraz aktywny
local income = {}      -- gracz -> zarobek na sekundę
local saved = {}       -- gracz -> ile ulepszeń kupił (z zapisu)

local function hud(p)
  local money = getScore(p)
  setGuiText(p, "HUD", "Pieniadze", "💰 " .. formatNumber(money))
  setGuiText(p, "HUD", "Dochod", myPlot[p] and ("+" .. income[p] .. " 💰/s") or "Zajmij działkę!")
  local it = myPlot[p] and items[step[p]]
  if it then
    setGuiText(p, "HUD", "Nastepne", "Następne: " .. it.key .. " - " .. it.cost .. " 💰")
  elseif myPlot[p] then
    setGuiText(p, "HUD", "Nastepne", "👑 Pizzeria gotowa!")
  else
    setGuiText(p, "HUD", "Nastepne", "Wejdź na świecący kwadrat przy wolnej działce")
  end
end

local function zapisz(p)
  if not saved[p] then return end
  saveData(p, "pieniadze", getScore(p))
  saveData(p, "kupione", math.max(saved[p], (step[p] or 1) - 1))
end

local function name(i, what) return "Tycoon" .. i .. " " .. what end

-- pokazuje przycisk następnego ulepszenia z ceną nad nim
local function pokazPrzycisk(i, n)
  local it = items[n]
  if not it then return end
  setVisible(name(i, "Kup " .. it.key), true)
  setLabel(name(i, "Kup " .. it.key), it.key .. ": " .. it.cost .. " 💰")
end

local function resetPlot(i)
  for _, it in ipairs(items) do
    setVisible(name(i, it.key), false)
    setVisible(name(i, "Kup " .. it.key), false)
    setLabel(name(i, "Kup " .. it.key), "")
  end
  setVisible(name(i, "Brama"), true)
  setLabel(name(i, "Brama"), "🍕 Zajmij działkę")
  setColor(name(i, "Znak"), "#9e9e9e")
  setLabel(name(i, "Znak"), "Pizzeria " .. i .. " - wolna")
end

for i = 1, 4 do
  resetPlot(i)
  onTouch(name(i, "Brama"), function(p)
    if plotOwner[i] then
      if plotOwner[i] ~= p and cooldown("zajeta_" .. i .. playerName(p), 3) then
        tell(p, "Ta pizzeria należy do " .. playerName(plotOwner[i]) .. " - znajdź wolną!")
      end
      return
    end
    if myPlot[p] then return tell(p, "Masz już swoją pizzerię 🍕") end
    plotOwner[i] = p
    myPlot[p] = i
    -- odbudowa pizzerii z zapisu: wszystko, co gracz kupił wcześniej, stoi od razu
    local kupione = math.min(saved[p] or 0, #items)
    step[p] = kupione + 1
    income[p] = 1
    for n = 1, kupione do
      income[p] = income[p] + items[n].inc
      setVisible(name(i, items[n].key), true)
    end
    setVisible(name(i, "Brama"), false)
    setLabel(name(i, "Brama"), "")
    setColor(name(i, "Znak"), colors[i])
    setLabel(name(i, "Znak"), "🍕 Pizzeria " .. playerName(p))
    pokazPrzycisk(i, step[p])
    playSound(p, "zajmij")
    say("🍕 " .. playerName(p) .. " otworzył(a) pizzerię nr " .. i .. "!")
    if kupione > 0 then
      tell(p, "Witaj z powrotem! Twoja pizzeria stoi tak, jak ją zostawiłeś 🍕")
    else
      tell(p, "Zarabiasz co sekundę. Stań na zielonym przycisku, żeby kupić ulepszenie!")
    end
    hud(p)
  end)
  for n, it in ipairs(items) do
    onTouch(name(i, "Kup " .. it.key), function(p)
      -- ukryty przycisk też da się "dotknąć" - liczy się tylko aktywny
      if myPlot[p] ~= i or step[p] ~= n then return end
      local money = getScore(p)
      if money < it.cost then
        if cooldown("brak_" .. playerName(p), 2) then
          playSound(p, "brak")
          tell(p, it.key .. " kosztuje " .. it.cost .. " 💰 (masz " .. money .. "). Poczekaj chwilę!")
        end
        return
      end
      addScore(p, -it.cost)
      income[p] = income[p] + it.inc
      step[p] = n + 1
      setVisible(name(i, it.key), true)
      setVisible(name(i, "Kup " .. it.key), false)
      setLabel(name(i, "Kup " .. it.key), "")
      saved[p] = math.max(saved[p] or 0, n)
      zapisz(p)
      hud(p)
      playSound(p, "kup")
      tell(p, "Kupiono: " .. it.key .. "! Teraz zarabiasz " .. income[p] .. " 💰 na sekundę")
      if n == 1 then awardBadge(p, "Pierwszy zakup") end
      if n == 4 then awardBadge(p, "Pizzeria pod dachem") end
      if items[n + 1] then
        pokazPrzycisk(i, n + 1)
      else
        say("🏆 " .. playerName(p) .. " zbudował(a) najwspanialszą pizzerię!")
        awardBadge(p, "Król pizzy")
      end
    end)
  end
end

every(1, function()
  for p, _ in pairs(myPlot) do
    addScore(p, income[p])
    hud(p)
  end
end)

-- dźwięk kasy co 10 sekund, żeby słychać było, że pizzeria zarabia
every(10, function()
  for p, _ in pairs(myPlot) do playSound(p, "kasa") end
end)

-- zapis co pół minuty (gdyby serwer się wyłączył)
every(30, function()
  for p, _ in pairs(saved) do zapisz(p) end
end)

onPlayerJoin(function(p)
  saved[p] = loadData(p, "kupione", 0)
  setScore(p, loadData(p, "pieniadze", 0))
  hud(p)
  tell(p, "Witaj w Pizzeria Tycoon! Wejdź na świecący kwadrat przy wolnej działce 🍕")
end)

onPlayerLeave(function(p)
  zapisz(p)
  saved[p] = nil
  local i = myPlot[p]
  if i then
    plotOwner[i] = nil
    myPlot[p] = nil
    resetPlot(i)
  end
end)
`;
  return {
    parts,
    scripts: [script("Tycoon", tycoon)],
    guis: [tycoonHud()],
    skyColor: "#9bd4ff",
    skybox: "day",
    atmosphere: { hour: 13, cycle: 0, wind: 0.2 },
    gravity: 196.2,
    tools: [],
    pvp: false,
    genre: "tycoon",
    characters: [],
    animations: [],
    sounds: [
      { id: "pz-muzyka", name: "Wesoły sklep", url: "/music/wesoly-sklep.mp3", volume: 0.35 },
      { id: "pz-kasa", name: "kasa", volume: 0.5, url: synth([[1320, 0.07, 0.6], [1760, 0.09, 0.6], [2640, 0.2, 0.5]]) },
      { id: "pz-kup", name: "kup", volume: 0.6, url: synth([[523, 0.08, 0.7], [659, 0.08, 0.7], [784, 0.08, 0.7], [1047, 0.22, 0.7]]) },
      { id: "pz-brak", name: "brak", volume: 0.5, url: synth([[220, 0.12, 0.6, "square"], [180, 0.18, 0.6, "square"]]) },
      { id: "pz-zajmij", name: "zajmij", volume: 0.6, url: synth([[392, 0.1, 0.7], [523, 0.1, 0.7], [659, 0.1, 0.7], [784, 0.25, 0.7]]) },
    ],
    music: "Wesoły sklep",
    badges: [
      welcomeBadge(),
      badge("Pierwszy zakup", "🍕", "Kup pierwsze ulepszenie", 5),
      badge("Pizzeria pod dachem", "🏠", "Kup dach swojej pizzerii", 8),
      badge("Król pizzy", "👑", "Kup wszystkie ulepszenia", 25),
    ],
  };
}

/** licznik pieniędzy pizzerii: przy lewej krawędzi pod czatem, styl ciepłej pizzerii */
function tycoonHud(): GuiDef {
  let id = 0;
  const el = (type: GuiEl["type"], name: string, x: number, y: number, w: number, h: number, o: Partial<GuiEl> = {}): GuiEl => ({ id: `pz${++id}`, type, name, x, y, w, h, ...o });
  return {
    id: "pzHud", name: "HUD", open: true,
    elements: [
      el("frame", "Tlo", 1.5, 34, 24, 19, { bg: "#fff3d6", bg2: "#ffd59e", border: "#b23a1e", borderWidth: 4, radius: 16 }),
      el("text", "Tytul", 2, 34.6, 23, 4.4, { text: "🍕 Pizzeria", fontSize: 18, bold: true, color: "#b23a1e", align: "center", font: "cartoon" }),
      el("text", "Pieniadze", 2, 39, 23, 6, { text: "💰 0", fontSize: 30, bold: true, color: "#3d2a12", align: "center", font: "cartoon" }),
      el("text", "Dochod", 2, 45, 23, 3.6, { text: "Zajmij działkę!", fontSize: 17, bold: true, color: "#2e7d32", align: "center" }),
      el("text", "Nastepne", 2.5, 48.6, 22, 4, { text: "", fontSize: 14, color: "#5a4320", align: "center" }),
    ],
  };
}

// =====================================================================
// Chowany
// =====================================================================

export function demoHideSeek(): WorldData {
  const { parts, box } = builder();
  box("Trawa", 0, -0.5, 0, 400, 1, 400, "#6aa84f", { texture: "grass", locked: true });
  // poczekalnia (tu się pojawiają gracze i znalezieni)
  box("Poczekalnia", 0, 0.25, 90, 36, 0.5, 26, "#cfd8dc", { texture: "tiles" });
  box("Tablica", 0, 2.5, 78, 10, 3, 0.4, "#3e2723", { texture: "planks", label: "🙈 Chowany: runda startuje przy 2 graczach" });
  for (const s of [-1, 1]) box("Płot", s * 18, 2, 90, 1, 4, 26, "#a1887f", { texture: "planks" });
  box("Płot", 0, 2, 103, 36, 4, 1, "#a1887f", { texture: "planks" });
  box("Płot", 0, 2, 77, 36, 4, 1, "#a1887f", { texture: "planks" });
  for (const s of [-1, 1]) stamp(parts, "bench", s * 10, 100, 0, { y: 0.5 });
  for (const [x, z] of [[-8, 88], [8, 88], [0, 95]]) {
    const s = spawnPart(x, z);
    s.y = 0.6;
    s.sy = 0.2;
    parts.push(s);
  }
  // klatka szukającego (czeka zamknięty, aż wszyscy się schowają)
  box("Klatka", -40, 0.25, 90, 10, 0.5, 10, "#ffcdd2");
  for (const [x, z, sx, sz] of [[-45, 90, 1, 10], [-35, 90, 1, 10], [-40, 95, 10, 1], [-40, 85, 10, 1]]) box("Kraty", x, 4, z, sx, 8, sz, "#c62828", { transparency: 0.5 });
  box("Kraty", -40, 8.5, 90, 10, 1, 10, "#c62828", { transparency: 0.5 });

  // ---- miasteczko do chowania ----
  box("Rynek", 0, 0.1, 0, 120, 0.2, 120, "#b0a898", { texture: "cobble" });
  const house = (x: number, z: number, w: number, d: number, color: string, roof: string) => {
    const hgt = 9;
    const W: Opts = { texture: "planks" };
    box("Dom", x - w / 2, hgt / 2, z, 1, hgt, d, color, W);
    box("Dom", x + w / 2, hgt / 2, z, 1, hgt, d, color, W);
    box("Dom", x, hgt / 2, z - d / 2, w, hgt, 1, color, W);
    // przód z drzwiami
    box("Dom", x - w / 4 - 1.5, hgt / 2, z + d / 2, w / 2 - 3, hgt, 1, color, W);
    box("Dom", x + w / 4 + 1.5, hgt / 2, z + d / 2, w / 2 - 3, hgt, 1, color, W);
    box("Dom", x, hgt - 1.5, z + d / 2, 6, 3, 1, color, W);
    // dach schodkowy, komin i lampka nad drzwiami
    box("Dach", x, hgt + 0.5, z, w + 2, 1, d + 2, roof);
    box("Dach", x, hgt + 1.5, z, w - 3, 1, d - 3, roof);
    box("Dach", x, hgt + 2.5, z, w - 8, 1, d - 8, roof);
    box("Komin", x + w / 4, hgt + 3, z - d / 4, 2, 4, 2, "#8d6e63", { texture: "brick" });
    box("Lampka", x + 4, hgt - 2, z + d / 2 + 0.7, 0.8, 0.8, 0.4, "#ffe08a", { material: "neon", collide: false, light: { color: "#ffd27a", range: 14, brightness: 0.8 } });
    box("Lampa w domu", x, hgt - 0.3, z, 2, 0.3, 2, "#fffde7", { material: "neon", collide: false, light: { color: "#fff4d6", range: 16, brightness: 0.5 } });
    box("Dywan", x, 0.22, z, w / 2, 0.04, d / 2, "#b71c1c", { collide: false });
    // w środku: szafa i łóżko do chowania się
    box("Szafa", x - w / 2 + 2.5, 3.5, z - d / 2 + 2, 3, 7, 2.5, "#795548");
    box("Łóżko", x + w / 2 - 4, 1, z - d / 2 + 4, 5, 1.5, 7, "#90caf9");
  };
  house(-35, -35, 20, 16, "#ffe0b2", "#d84315");
  house(35, -35, 18, 18, "#e1f5fe", "#1565c0");
  house(-35, 30, 22, 16, "#f3e5f5", "#6a1b9a");
  house(35, 30, 18, 16, "#fff9c4", "#2e7d32");
  // krzaki (można w nie wejść - nie mają kolizji)
  for (const [x, z, s] of [[0, -45, 7], [-12, 10, 6], [14, -8, 6], [50, 0, 8], [-52, 0, 7], [0, 50, 6], [20, 52, 5], [-20, -55, 6]])
    box("Krzak", x, s / 2 - 0.5, z, s, s, s, ["#2e7d32", "#388e3c", "#1b5e20"][Math.round(x + z) & 1 ? 1 : (s | 0) % 3], { shape: "sphere", collide: false });
  // skrzynie, beczki, drzewa
  for (const [x, z] of [[8, 20], [10, 22], [-45, -8], [45, 10], [-8, -20], [25, 5]]) box("Skrzynia", x, 1.7, z, 3, 3, 3, "#a1887f", { texture: "planks" });
  for (const [x, z] of [[-44, -14], [47, 14], [-6, -23]]) box("Beczka", x, 1.5, z, 2, 2.6, 2, "#8b5a2b", { shape: "cylinder", texture: "planks" });
  // stragany na rynku (można się za nimi schować)
  stamp(parts, "stall", -22, -15, 0, { seed: 5, y: 0.2 });
  stamp(parts, "stall", 20, 14, 180, { seed: 6, y: 0.2 });
  for (const [x, z] of [[-25, 5], [28, -12], [0, 30], [-5, -30]]) {
    box("Drzewo", x, 5.2, z, 2, 10, 2, "#6d4c41", { shape: "cylinder" });
    box("Korona", x, 12.2, z, 9, 7, 9, "#43a047", { shape: "sphere" });
  }
  stamp(parts, "well", -10, 40, 0, { seed: 3, y: 0.2 });
  // latarnie na rynku
  for (const [x, z] of [[-15, -45], [15, 45], [-50, 15], [50, -15]]) {
    box("Słup", x, 3.2, z, 0.4, 6, 0.4, "#37474f", { shape: "cylinder", material: "metal" });
    box("Latarnia", x, 6.6, z, 1, 1, 1, "#ffe08a", { shape: "sphere", material: "neon", collide: false, light: { color: "#ffd27a", range: 20, brightness: 0.8 } });
  }
  // mur dookoła miasteczka
  for (const [x, z, sx, sz] of [[0, -60, 120, 1], [0, 60, 120, 1], [-60, 0, 1, 120], [60, 0, 1, 120]]) box("Mur", x, 3, z, sx, 6, sz, "#8d6e63", { texture: "stone" });

  const hammer = makeTool("Młot", { name: "Piankowy młotek", color: "#ff66cc", damage: 100, range: 8, cooldown: 0.8 });
  const src = `-- Chowany: jeden gracz szuka (dostaje piankowy młotek), reszta się chowa.
-- Szukający czeka 15 sekund w klatce. Runda trwa 2 minuty.
local HIDE_TIME = 15
local ROUND_TIME = 120
local seeker = nil
local hiders = {}   -- gracz -> true, dopóki go nie znaleziono
local playing = false
local found = {}

local spots = { {-30, -30}, {30, -30}, {-30, 25}, {30, 25}, {0, 0}, {-10, -40}, {15, 45}, {45, 5}, {-45, 5} }

local function count(t) local n = 0 for _ in pairs(t) do n = n + 1 end return n end

local function endRound(seekerWon)
  if not playing then return end
  playing = false
  playSound(nil, "koniec")
  if seekerWon then
    say("🔎 " .. playerName(seeker) .. " znalazł(a) wszystkich! Wygrywa szukający!")
    if seeker then addScore(seeker, 3) end
  else
    for p, _ in pairs(hiders) do
      addScore(p, 2)
      awardBadge(p, "Mistrz chowania")
    end
    say("🙈 Koniec czasu! Wygrywają schowani: " .. count(hiders))
  end
  if seeker then
    removeTool(seeker, "Piankowy młotek")
    setSpeed(seeker, 16)
    teleport(seeker, 0, 3, 90)
  end
  for p, _ in pairs(hiders) do teleport(p, 0, 3, 90) end
  seeker = nil
  hiders = {}
end

local function startRound()
  local list = getPlayers()
  if #list < 2 then return end
  playing = true
  found = {}
  seeker = list[math.random(1, #list)]
  hiders = {}
  for _, p in ipairs(list) do
    if p ~= seeker then
      hiders[p] = true
      local s = spots[math.random(1, #spots)]
      teleport(p, s[1] + math.random(-3, 3), 3, s[2] + math.random(-3, 3))
    end
  end
  teleport(seeker, -40, 3, 90)
  playSound(nil, "start")
  say("🙈 Nowa runda! Szuka: " .. playerName(seeker) .. ". Reszta - chowajcie się! (" .. HIDE_TIME .. " s)")
  tell(seeker, "Ty szukasz! Za " .. HIDE_TIME .. " sekund wyjdziesz z klatki. Dotknij kogoś młotkiem, żeby go złapać.")
  local mySeeker = seeker
  wait(HIDE_TIME)
  if not playing or seeker ~= mySeeker then return end
  giveTool(seeker, "Piankowy młotek")
  setSpeed(seeker, 19)
  teleport(seeker, 0, 3, 0)
  say("🔎 " .. playerName(seeker) .. " zaczyna szukać!")
  local left = ROUND_TIME
  while playing and left > 0 do
    wait(1)
    left = left - 1
    if left == 60 or left == 30 or left == 10 then say("⏱️ Zostało " .. left .. " s") end
  end
  if playing then endRound(false) end
end

onDied(function(p, killer)
  if playing and hiders[p] and killer == seeker then
    hiders[p] = nil
    found[#found + 1] = p
    addScore(seeker, 1)
    playSound(nil, "znaleziony")
    say("👀 " .. playerName(seeker) .. " znalazł(a) " .. playerName(p) .. "!")
    if #found >= 3 then awardBadge(seeker, "Łowca") end
    if count(hiders) == 0 then endRound(true) end
  end
end)

onPlayerLeave(function(p)
  if not playing then return end
  if p == seeker then
    say("Szukający wyszedł z gry - nowa runda za chwilę")
    seeker = nil
    endRound(false)
  else
    hiders[p] = nil
    if count(hiders) == 0 then endRound(true) end
  end
end)

onPlayerJoin(function(p)
  tell(p, "Witaj w grze w chowanego! Runda zaczyna się, gdy są co najmniej 2 osoby.")
end)

-- pętla rund
spawn(function()
  while true do
    wait(8)
    if not playing then
      if #getPlayers() >= 2 then
        say("Nowa runda za 5 sekund...")
        wait(5)
        startRound()
      end
    end
  end
end)
`;
  return {
    parts,
    scripts: [script("Chowany", src)],
    skyColor: "#ffb57a",
    skybox: "sunset",
    atmosphere: { hour: 17.5, cycle: 0, wind: 0.3 },
    gravity: 196.2,
    genre: "minigames",
    sounds: [
      { id: "hs-muzyka", name: "Plac zabaw", url: "/music/plac-zabaw.mp3", volume: 0.3 },
      { id: "hs-start", name: "start", volume: 0.6, url: synth([[660, 0.1, 0.6], [880, 0.1, 0.6], [1320, 0.25, 0.6]]) },
      { id: "hs-znaleziony", name: "znaleziony", volume: 0.6, url: synth([[988, 0.08, 0.6, "square"], [659, 0.18, 0.6, "square"]]) },
      { id: "hs-koniec", name: "koniec", volume: 0.6, url: synth([[523, 0.12, 0.7], [659, 0.12, 0.7], [784, 0.12, 0.7], [1047, 0.35, 0.7]]) },
    ],
    music: "Plac zabaw",
    tools: [hammer],
    pvp: true,
    characters: [],
    animations: [],
    badges: [welcomeBadge(), badge("Mistrz chowania", "🙈", "Nie daj się znaleźć przez całą rundę", 10), badge("Łowca", "🔎", "Znajdź 3 osoby w jednej rundzie", 10)],
  };
}

// =====================================================================
// Wyścigi
// =====================================================================

export function demoRace(): WorldData {
  const { parts, box } = builder();
  box("Trawa", 0, -0.5, 0, 500, 1, 500, "#7cb342", { texture: "grass", locked: true });
  // poczekalnia z ławkami i tablicą zasad
  box("Trybuny", 0, 0.25, 40, 30, 0.5, 20, "#cfd8dc", { texture: "tiles" });
  for (const [x, z] of [[-8, 42], [8, 42], [0, 46]]) {
    const s = spawnPart(x, z);
    s.y = 0.6;
    s.sy = 0.2;
    s.texture = "checker";
    parts.push(s);
  }
  box("Tablica zasad", 0, 2.5, 49.6, 12, 3, 0.4, "#263238", { label: "🏎 Turbo = szybciej · błoto = wolniej · woda = cofka" });
  for (const s of [-1, 1]) stamp(parts, "bench", s * 10, 47, 180, { y: 0.5 });
  // ---- trasa: prosta, zakręt, skocznia nad wodą, slalom, meta ----
  const ROAD = "#37474f";
  const wall = (x: number, z: number, sx: number, sz: number) => {
    box("Barierka", x, 1.2, z, sx, 2.4, sz, "#ff5252");
    // biało-czerwone pasy na barierce
    box("Pas barierki", x, 2.5, z, sx + 0.04, 0.2, sz + 0.04, "#ffffff", { collide: false });
  };
  // start
  box("Start", 0, 0.15, 10, 18, 0.3, 14, "#eceff1", { texture: "checker" });
  box("Bramka Startowa", 0, 3, 3, 18, 6, 1, "#ffeb3b", { material: "neon", transparency: 0.3 });
  for (const s of [-1, 1]) box("Łuk startu", s * 11, 5, 6, 1, 10, 1, "#263238", { material: "metal" });
  box("Łuk startu", 0, 10.5, 6, 23, 1.6, 1.2, "#263238", { material: "metal", label: "START" });
  // światła startowe (skrypt zapala je po kolei)
  for (let k = 1; k <= 3; k++) box(`Światło ${k}`, -4 + k * 2, 9.2, 5.3, 1.2, 1.2, 0.4, "#424242", { shape: "sphere", material: "neon", collide: false });
  // odcinek 1 (na północ)
  box("Droga", 0, 0.1, -60, 18, 0.2, 140, ROAD, { texture: "concrete" });
  for (let z = -125; z <= 0; z += 10) box("Linia", 0, 0.21, z, 0.4, 0.02, 4, "#ffffff", { collide: false });
  wall(-9.5, -60, 1, 140);
  wall(9.5, -60, 1, 140);
  for (const z of [-25, -75]) box("Turbo", 0, 0.3, z, 8, 0.2, 5, "#00e5ff", { material: "neon", collide: false });
  box("Błoto", -4, 0.25, -50, 9, 0.1, 10, "#6d4c41", { collide: false, texture: "dirt" });
  box("Checkpoint1", 0, 0.3, -110, 18, 0.2, 3, "#76ff03", { material: "neon", collide: false });
  // zakręt w prawo (na wschód)
  box("Droga", 30, 0.1, -139, 78, 0.2, 18, ROAD, { texture: "concrete" });
  wall(30, -148.5, 78, 1);
  wall(39, -129.5, 60, 1);
  // opony w zewnętrznym rogu zakrętu
  for (let k = 0; k < 6; k++) box("Opony", -14 + (k % 3) * 2.2, 0.5 + Math.floor(k / 3) * 1, -151, 2, 1, 2, "#212121", { shape: "cylinder" });
  // skocznia nad wodą
  box("Skocznia", 46, 1.5, -139, 10, 3, 18, "#ffa000", { shape: "wedge", ry: 90, texture: "hazard" });
  box("Woda", 60, 0.1, -139, 14, 0.2, 18, "#1e88e5", { kind: "kill", material: "neon" });
  box("Fala", 60, 0.3, -139, 10, 0.2, 14, "#64b5f6", { collide: false, emitter: "splash" });
  wall(60, -148.5, 14, 1);
  wall(60, -129.5, 14, 1);
  box("Droga", 90, 0.1, -139, 46, 0.2, 18, ROAD, { texture: "concrete" });
  wall(90, -148.5, 46, 1);
  box("Checkpoint2", 80, 0.3, -139, 3, 0.2, 18, "#76ff03", { material: "neon", collide: false });
  // odcinek 3 (na południe) - slalom i ruchome przeszkody
  box("Droga", 104, 0.1, -60, 18, 0.2, 140, ROAD, { texture: "concrete" });
  wall(113.5, -70, 1, 158);
  wall(94.5, -55, 1, 130);
  for (let k = 0; k < 5; k++) box("Pachołek", 104 + (k % 2 ? 4 : -4), 1.7, -110 + k * 14, 2, 3, 2, "#ff6d00", { shape: "cylinder", texture: "hazard" });
  box("Spychacz", 104, 2.2, -40, 6, 4, 2, "#d50000", { material: "neon" });
  box("Spychacz2", 104, 2.2, -20, 6, 4, 2, "#d50000", { material: "neon" });
  box("Turbo", 104, 0.3, -5, 8, 0.2, 5, "#00e5ff", { material: "neon", collide: false });
  box("Checkpoint3", 104, 0.3, -30, 18, 0.2, 3, "#76ff03", { material: "neon", collide: false });
  // meta
  box("Droga", 104, 0.1, 18, 18, 0.2, 16, ROAD, { texture: "concrete" });
  box("Meta", 104, 0.3, 22, 18, 0.2, 4, "#ffffff", { material: "neon", collide: false });
  for (let k = 0; k < 9; k++) box("Szachownica", 96 + k * 2, 0.35, 22, 1, 0.1, 4, k % 2 ? "#111111" : "#ffffff", { collide: false });
  box("Łuk mety", 95, 6, 22, 1, 12, 1, "#111111");
  box("Łuk mety", 113, 6, 22, 1, 12, 1, "#111111");
  box("Łuk mety", 104, 12, 22, 19, 2, 1, "#ffd600", { material: "neon", label: "🏁 META" });
  for (const s of [-1, 1]) box("Fajerwerk", 104 + s * 9.5, 13.5, 22, 1, 1, 1, s < 0 ? "#ff4dd2" : "#4cc9f0", { shape: "sphere", material: "neon", collide: false, emitter: "sparks" });
  // podium dla trzech pierwszych
  box("Podium", 104, 1, 34, 4, 2, 6, "#ffd600");
  box("Podium", 100, 0.7, 34, 4, 1.4, 6, "#cfd8dc");
  box("Podium", 108, 0.45, 34, 4, 0.9, 6, "#d7a86e");

  // ---- trybuny z kibicami wzdłuż prostej startowej (poza barierką) ----
  for (let k = 0; k < 3; k++) {
    box("Trybuna", -14 - k * 2.5, 0.6 + k * 0.6, -55, 2.5, 1.2 + k * 1.2, 50, ["#90a4ae", "#b0bec5", "#cfd8dc"][k], { texture: "concrete" });
    for (let z = -78; z <= -32; z += 4) box("Kibic", -14 - k * 2.5, 1.2 + k * 1.2 + 0.8, z + ((k * 3) % 4) - 1.5, 1.1, 1.6, 1.1, ["#e63946", "#457b9d", "#ffd166", "#2a9d8f", "#f4a261"][(z / 4 + k + 40) % 5], { collide: false });
  }
  box("Dach trybuny", -16.5, 7.5, -55, 8, 0.4, 52, "#ff5252");
  for (const z of [-80, -55, -30]) box("Słup trybuny", -20.5, 3.8, z, 0.5, 7.4, 0.5, "#37474f", { material: "metal" });
  // drzewa w środku pętli i dookoła toru
  [[30, -20], [70, -15], [25, -100], [80, -105], [45, -70], [-35, -120], [-35, -10], [140, -60], [140, -130], [60, 40]].forEach(([x, z], i) =>
    stamp(parts, "tree", x, z, i * 50, { seed: 300 + i, opts: { kind: i % 3 === 1 ? "pine" : "oak", h: 12 + (i % 3) * 2 } }),
  );
  stamp(parts, "pond", 55, -45, 0, { seed: 9 });

  const src = `-- Wyścigi: wszyscy startują razem. Turbo przyspiesza, błoto spowalnia, woda cofa do checkpointu.
local racing = false
local place = 0
local cp = {}        -- gracz -> numer checkpointu
local finished = {}
local racers = {}
local CPS = { {0, 3, -110}, {80, 3, -139}, {104, 3, -30} }
local POINTS = { 5, 3, 2 }
local startTime = 0

local function count(t) local n = 0 for _ in pairs(t) do n = n + 1 end return n end
local function hud(p, etap) setGuiText(p, "HUD", "Etap", etap) end

for i = 1, 3 do
  onTouch("Checkpoint" .. i, function(p)
    if racing and racers[p] and (cp[p] or 0) < i then
      cp[p] = i
      playSound(p, "checkpoint")
      hud(p, "✅ Checkpoint " .. i .. "/3")
      tell(p, "✅ Checkpoint " .. i .. "/3")
    end
  end)
end

onTouch("Turbo", function(p)
  if cooldown("turbo_" .. playerName(p), 1) then playSound(p, "turbo") end
  setSpeed(p, 38)
  after(2, function() setSpeed(p, 16) end)
end)

onTouch("Błoto", function(p)
  setSpeed(p, 8)
  after(1.5, function() setSpeed(p, 16) end)
end)

onTouch("Spychacz", function(p) if racing then teleport(p, 104, 3, -48) end end)
onTouch("Spychacz2", function(p) if racing then teleport(p, 104, 3, -28) end end)

onRespawn(function(p)
  if racing and racers[p] and not finished[p] then
    local c = CPS[cp[p] or 0]
    if c then teleport(p, c[1], c[2], c[3]) else teleport(p, 0, 3, 10) end
  end
end)

onTouch("Meta", function(p)
  if not racing or not racers[p] or finished[p] then return end
  if (cp[p] or 0) < 3 then return tell(p, "Najpierw przejedź wszystkie checkpointy!") end
  place = place + 1
  finished[p] = place
  local sec = math.floor((time() - startTime) * 10) / 10
  addScore(p, POINTS[place] or 1)
  playSound(p, "meta")
  hud(p, "🏁 " .. place .. ". miejsce!")
  say("🏁 " .. place .. ". miejsce: " .. playerName(p) .. " (" .. sec .. " s)")
  if place == 1 then awardBadge(p, "Zwycięzca wyścigu") end
  if sec < 45 then awardBadge(p, "Błyskawica") end
  local rekord = loadGlobal("rekord", 0)
  if rekord == 0 or sec < rekord then
    saveGlobal("rekord", sec)
    saveGlobal("rekordNick", playerName(p))
    say("⭐ Nowy rekord toru: " .. sec .. " s!")
  end
  teleport(p, 104, 5, 34)
  if count(finished) >= count(racers) then racing = false end
end)

-- ruchome spychacze
local dir = 1
every(0.1, function()
  local x = getPosition("Spychacz")
  if x and (x > 110 or x < 98) then dir = -dir end
  move("Spychacz", dir * 0.8, 0, 0)
  move("Spychacz2", -dir * 0.8, 0, 0)
end)

-- czas wyścigu na ekranie
every(0.5, function()
  for p in pairs(racers) do
    if racing and not finished[p] then setGuiText(p, "HUD", "Czas", "⏱ " .. math.floor(time() - startTime) .. " s") end
  end
end)

onPlayerJoin(function(p)
  tell(p, "Witaj na torze! Wyścig startuje co chwilę - wszyscy razem. Zbieraj turbo! 🏎️")
  local r = loadGlobal("rekord", 0)
  hud(p, r > 0 and ("⭐ Rekord: " .. r .. " s (" .. loadGlobal("rekordNick", "-") .. ")") or "⭐ Rekord: --")
end)
onPlayerLeave(function(p) racers[p] = nil end)

local function swiatla(kolor)
  for k = 1, 3 do setColor("Światło " .. k, kolor) end
end

spawn(function()
  while true do
    wait(3)
    if not racing and #getPlayers() >= 1 then
      say("🏎️ Wyścig za 10 sekund! Wszyscy na start!")
      wait(7)
      racers, cp, finished, place = {}, {}, {}, 0
      setVisible("Bramka Startowa", true)
      swiatla("#424242")
      for i, p in ipairs(getPlayers()) do
        racers[p] = true
        setSpeed(p, 16)
        hud(p, "🚦 Przygotuj się!")
        teleport(p, -6 + ((i - 1) % 4) * 4, 3, 12 + math.floor((i - 1) / 4) * 4)
      end
      for n = 3, 1, -1 do
        say(n .. "...")
        setColor("Światło " .. (4 - n), "#ff1744")
        playSound(nil, "odliczanie")
        wait(1)
      end
      swiatla("#00e676")
      playSound(nil, "start")
      say("START! 🚦")
      for p in pairs(racers) do hud(p, "Checkpoint 0/3") end
      setVisible("Bramka Startowa", false)
      racing = true
      startTime = time()
      local left = 120
      while racing and left > 0 do wait(1) left = left - 1 end
      if racing then say("⏱️ Koniec czasu wyścigu!") end
      racing = false
      wait(4)
    end
  end
end)
`;
  let gid = 0;
  const el = (type: GuiEl["type"], name: string, x: number, y: number, w: number, h: number, o: Partial<GuiEl> = {}): GuiEl => ({ id: `rc${++gid}`, type, name, x, y, w, h, ...o });
  const hud: GuiDef = {
    id: "rcHud", name: "HUD", open: true,
    elements: [
      el("frame", "Tlo", 36, 11, 28, 10, { bg: "#111111", bgOpacity: 0.6, radius: 12, border: "#ff5252", borderWidth: 3 }),
      el("text", "Czas", 36, 11.3, 28, 5, { text: "⏱ 0 s", fontSize: 26, bold: true, color: "#ffffff", align: "center", font: "impact" }),
      el("text", "Etap", 36, 16, 28, 4.5, { text: "Czekamy na start", fontSize: 18, bold: true, color: "#76ff03", align: "center" }),
    ],
  };
  return {
    parts,
    scripts: [script("Wyścig", src)],
    guis: [hud],
    skyColor: "#87ceeb",
    skybox: "day",
    atmosphere: { hour: 12, cycle: 0, wind: 0.35 },
    gravity: 196.2,
    tools: [],
    pvp: false,
    genre: "race",
    characters: [],
    animations: [],
    sounds: [
      { id: "rc-muzyka", name: "Wyścig gokartów", url: "/music/wyscig-gokartow.mp3", volume: 0.35 },
      { id: "rc-odliczanie", name: "odliczanie", volume: 0.6, url: synth([[440, 0.25, 0.6, "square"]]) },
      { id: "rc-start", name: "start", volume: 0.7, url: synth([[880, 0.5, 0.6, "square"]]) },
      { id: "rc-turbo", name: "turbo", volume: 0.6, url: synth([[300, 0.1, 0.5, "noise"], [600, 0.2, 0.4, "noise"]]) },
      { id: "rc-checkpoint", name: "checkpoint", volume: 0.6, url: synth([[784, 0.08, 0.6], [1047, 0.15, 0.6]]) },
      { id: "rc-meta", name: "meta", volume: 0.7, url: synth([[523, 0.12, 0.7], [659, 0.12, 0.7], [784, 0.12, 0.7], [1047, 0.4, 0.7]]) },
    ],
    music: "Wyścig gokartów",
    badges: [welcomeBadge(), badge("Zwycięzca wyścigu", "🏆", "Wygraj wyścig", 10), badge("Błyskawica", "⚡", "Ukończ trasę w mniej niż 45 sekund", 15)],
  };
}

// =====================================================================
// Wieża Piekieł (jak Tower of Hell)
// =====================================================================

export function demoTower(): WorldData {
  const { parts, box } = builder();
  box("Podłoże", 0, -0.5, 0, 300, 1, 300, "#263238");
  box("Parter", 0, 0.25, 0, 30, 0.5, 30, "#546e7a");
  for (const [x, z] of [[-8, -8], [8, -8], [-8, 8], [8, 8]]) {
    const s = spawnPart(x, z);
    s.y = 0.6;
    s.sy = 0.2;
    parts.push(s);
  }
  const colors = ["#ff5252", "#ffab40", "#ffee58", "#69f0ae", "#40c4ff", "#7c4dff", "#ff4081", "#eeff41"];
  const LAVA: Opts = { kind: "kill", material: "neon" };
  // wysokość etapu tak dobrana, że każdy stopień jest wyżej niż auto-wchodzenie (1,1) - trzeba skakać
  const STAGE_H = 18;
  const STEPS = 9;
  const R = 10;
  const rad = (a: number) => (a * Math.PI) / 180;
  // Każdy etap to spirala 270° wokół środka wieży. Kończy się pod dziurą w następnym piętrze
  // (dziura = ćwiartka, w której jest koniec spirali). Kolejny etap zaczyna się tam, gdzie skończył poprzedni.
  let endAngle = 170; // q * 90 + 80
  let yB = 0;
  const stageNames = ["Schodki", "Lawowe kafle", "Wąskie belki", "Bujające się", "Znikające", "Lawa na płytkach"];
  stageNames.forEach((_, k) => {
    const stage = k + 1;
    const startAngle = endAngle - 270;
    const yN = yB + STAGE_H;
    const split = 190 / 270;
    for (let i = 0; i <= STEPS; i++) {
      const f = i / STEPS;
      const a = startAngle + 270 * f;
      const hgt = f <= split ? yB + 1.5 + (f / split) * (yN - 7.5 - yB - 1.5) : yN - 7.5 + ((f - split) / (1 - split)) * 5.5;
      const x = Math.cos(rad(a)) * R;
      const z = Math.sin(rad(a)) * R;
      const c = colors[(i + stage) % colors.length];
      // start prosto z podłogi (nad końcem poprzedniej spirali musi być wolne miejsce na skok)
      if (i === 0) continue;
      // stopnie to słupki od podłogi - żadnych nawisów, o które gracz uderzałby głową;
      // odstępy między słupkami > 1,8 (szerokość gracza), żeby nie dało się między nimi utknąć
      const floorTop = yB + 0.5;
      const pillar = (name: string, px: number, pz: number, top: number, w: number, d: number, color: string, o: Opts = {}) =>
        box(name, px, (floorTop + top) / 2, pz, w, top - floorTop, d, color, { shape: w === d ? "cylinder" : "box", ...o });
      const top = hgt + 0.5;
      if (stage === 1) pillar("Stopień", x, z, top, 3, 3, c);
      else if (stage === 2) {
        pillar("Stopień", x, z, top, 3, 3, c);
        // czerwona pułapka obok - wygląda jak stopień, ale to lawa
        if (i % 2) pillar("Lawa", Math.cos(rad(a + 14)) * (R - 4.5), Math.sin(rad(a + 14)) * (R - 4.5), top, 2.5, 2.5, "#ff1744", LAVA);
      } else if (stage === 3) {
        // belka ułożona wzdłuż spirali
        const along = Math.abs(Math.cos(rad(a))) > Math.abs(Math.sin(rad(a)));
        pillar("Belka", x, z, top, along ? 1.4 : 4.5, along ? 4.5 : 1.4, "#ffffff");
      } else if (stage === 4) pillar(i % 2 ? "Bujająca" : "Stopień", x, z, top, 3, 3, i % 2 ? "#00e5ff" : c, i % 2 ? { material: "neon" } : {});
      else if (stage === 5) pillar(i === STEPS ? "Stopień" : `Znikająca ${i % 2 ? "B" : "A"}`, x, z, top, 3, 3, i % 2 ? "#b388ff" : "#ea80fc");
      else {
        pillar("Stopień", x, z, top, 3.2, 3.2, c);
        if (i % 2 && i < STEPS) box("Lawa", x, top + 0.4, z, 1, 0.8, 1, "#ff1744", LAVA);
      }
    }
    // piętro z dziurą nad końcem spirali
    const hole = Math.floor((((endAngle % 360) + 360) % 360) / 90);
    for (let q = 0; q < 4; q++) {
      if (q === hole) continue;
      const qa = q * 90 + 45;
      box(stage === stageNames.length ? "Szczyt" : `Piętro ${stage}`, Math.sign(Math.cos(rad(qa))) * 8, yN, Math.sign(Math.sin(rad(qa))) * 8, 14, 1, 14, stage === stageNames.length ? "#ffd600" : "#455a64", stage === stageNames.length ? { material: "neon" } : {});
    }
    endAngle -= 90;
    yB = yN;
  });
  // meta na szczycie (w ćwiartce naprzeciw ostatniej dziury)
  const lastHole = Math.floor(((((endAngle + 90) % 360) + 360) % 360) / 90);
  const mq = (lastHole + 2) % 4;
  const ma = mq * 90 + 45;
  box("Meta", Math.sign(Math.cos(rad(ma))) * 8, yB + 0.7, Math.sign(Math.sin(rad(ma))) * 8, 8, 0.4, 8, "#ffffff", { material: "neon", collide: false });
  // przezroczyste ściany wieży
  const H = yB + 20;
  for (const [x, z, sx, sz] of [[-15.5, 0, 1, 32], [15.5, 0, 1, 32], [0, -15.5, 32, 1], [0, 15.5, 32, 1]])
    box("Szyba", x, H / 2, z, sx, H, sz, "#b3e5fc", { material: "glass", transparency: 0.85 });
  // narożne kolumny z neonowymi pasami (widać z daleka, jak wysoko jest szczyt)
  for (const [x, z] of [[-16, -16], [16, -16], [-16, 16], [16, 16]]) {
    box("Kolumna wieży", x, H / 2, z, 2, H, 2, "#37474f", { material: "metal" });
    for (let k = 1; k <= stageNames.length; k++) box("Pas piętra", x, k * STAGE_H, z, 2.3, 0.5, 2.3, colors[k % colors.length], { material: "neon", collide: false });
  }
  // jezioro lawy dookoła (dekoracja za płotem) i pochodnie
  box("Lawa dookoła", 0, 0.04, 0, 120, 0.08, 120, "#ff5400", { material: "neon", collide: false });
  for (const [x, z, sx, sz] of [[0, -22, 44, 1], [0, 22, 44, 1], [-22, 0, 1, 44], [22, 0, 1, 44]]) box("Płot", x, 1.5, z, sx, 3, sz, "#3e2723", { texture: "stone" });
  box("Wyspa", 0, 0.1, 0, 44, 0.2, 44, "#455a64", { texture: "stone" });
  for (const [x, z] of [[-20, -20], [20, -20], [-20, 20], [20, 20]]) {
    box("Pochodnia", x, 1.5, z, 0.6, 3, 0.6, "#3b2a20", { shape: "cylinder" });
    box("Ogień", x, 3.4, z, 1, 1, 1, "#ff9f1c", { shape: "sphere", material: "neon", collide: false, emitter: "fire", light: { color: "#ff8a3d", range: 24, brightness: 1.2 } });
  }
  box("Tablica", 0, 2.5, -21.2, 10, 3, 0.4, "#1a1030", { label: "🔥 Wieża Piekieł: wejdź na złoty szczyt!" });

  const src = `-- Wieża Piekieł: wespnij się na szczyt, zanim skończy się czas! Nie ma checkpointów.
local ROUND = 360
local left = ROUND
local done = {}

onTouch("Meta", function(p)
  if done[p] then return end
  done[p] = true
  addScore(p, 1)
  local sec = ROUND - left
  playSound(p, "meta")
  say("🏆 " .. playerName(p) .. " zdobył(a) szczyt wieży w " .. sec .. " s!")
  awardBadge(p, "Szczyt Wieży")
  if sec < 120 then awardBadge(p, "Speedrunner") end
  teleport(p, 0, 3, 0)
end)

onPlayerJoin(function(p)
  tell(p, "Wieża Piekieł 🔥 Wespnij się na złoty szczyt! Czerwone = lawa. Nie ma checkpointów!")
end)

-- bujające się płytki (góra-dół)
local prev = 0
every(0.1, function()
  local off = math.sin(time() * 2) * 1.5
  move("Bujająca", 0, off - prev, 0)
  prev = off
end)

-- znikające płytki: na zmianę A i B
local showA = true
every(2, function()
  showA = not showA
  setVisible("Znikająca A", showA)
  setVisible("Znikająca B", not showA)
end)

-- licznik rundy (na ekranie u góry)
every(1, function()
  left = left - 1
  setGuiText(nil, "HUD", "Czas", "⏱ " .. formatTime(math.max(0, left)))
  if left == 60 or left == 30 or left == 10 then say("⏱️ Wieża zmieni się za " .. left .. " s!") end
  if left <= 0 then
    playSound(nil, "reset")
    say("💥 Czas minął! Wszyscy wracają na dół. Nowa runda!")
    for _, p in ipairs(getPlayers()) do teleport(p, math.random(-6, 6), 3, math.random(-6, 6)) end
    done = {}
    left = ROUND
  end
end)
`;
  return {
    parts,
    scripts: [script("Wieża", src)],
    guis: [{
      id: "twHud", name: "HUD", open: true,
      elements: [
        { id: "tw1", type: "frame", name: "Tlo", x: 40, y: 11, w: 20, h: 7, bg: "#1a1030", bgOpacity: 0.7, radius: 12, border: "#ff5400", borderWidth: 3 },
        { id: "tw2", type: "text", name: "Czas", x: 40, y: 11.5, w: 20, h: 6, text: "⏱ 6:00", fontSize: 28, bold: true, color: "#ffd166", align: "center", font: "impact" },
      ],
    }],
    skyColor: "#1a1030",
    skybox: "hell",
    light: { brightness: 0.8, fog: 420, flashlight: false },
    gravity: 196.2,
    genre: "obby",
    sounds: [
      { id: "tw-muzyka", name: "Wieża przeszkód", url: "/music/wieza-przeszkod.mp3", volume: 0.4 },
      { id: "tw-meta", name: "meta", volume: 0.7, url: synth([[523, 0.12, 0.7], [659, 0.12, 0.7], [784, 0.12, 0.7], [1047, 0.4, 0.7]]) },
      { id: "tw-reset", name: "reset", volume: 0.6, url: synth([[300, 0.2, 0.6, "square"], [200, 0.2, 0.6, "square"], [120, 0.4, 0.6, "square"]]) },
    ],
    music: "Wieża przeszkód",
    tools: [],
    pvp: false,
    characters: [],
    animations: [],
    badges: [welcomeBadge(), badge("Szczyt Wieży", "🗼", "Wejdź na szczyt Wieży Piekieł", 15), badge("Speedrunner", "⚡", "Szczyt w mniej niż 2 minuty", 25)],
  };
}

/** przykładowe minigry: nazwa, opis, generator i nazwa miniaturki */
export const MINIGAMES: { name: string; description: string; make: () => WorldData; thumb: string }[] = [
  {
    name: "Fabryka Słodyczy Tycoon",
    description: "Zbuduj własną fabrykę słodyczy! Dropery zrzucają cukierki na taśmę, ulepszacze mnożą ich wartość, a Ty rozbudowujesz fabrykę aż do cukierkowej rakiety. Postęp się zapisuje. 🍭",
    make: demoCandyTycoon,
    thumb: "candy",
  },
  { name: "Pizzeria Tycoon", description: "Zajmij działkę i zbuduj najlepszą pizzerię! Zarabiasz co sekundę, kupujesz piec, stoły, neon i wieżę. 🍕", make: demoTycoon, thumb: "tycoon" },
  { name: "Chowany", description: "Jeden gracz szuka z piankowym młotkiem, reszta chowa się w miasteczku: w szafach, krzakach i domach. 🙈", make: demoHideSeek, thumb: "hideseek" },
  { name: "Wyścigi", description: "Wyścig na torze: turbo, błoto, skocznia nad wodą, ruchome przeszkody i checkpointy. Kto pierwszy na mecie? 🏎️", make: demoRace, thumb: "race" },
  { name: "Wieża Piekieł", description: "Wespnij się na szczyt wieży bez checkpointów, zanim skończy się czas! Lawa, belki i znikające płytki. 🗼", make: demoTower, thumb: "tower" },
  { name: "Hard Obby", description: "Bardzo trudny tor przeszkód: 9 etapów z punktami kontrolnymi, lawa, belki, ruchome i znikające platformy, wirniki, trampoliny i lasery. Pobij swój rekord czasu! 🔥", make: demoHardObby, thumb: "obby" },
];
