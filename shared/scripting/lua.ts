// Silnik skryptów Lua (fengari) uruchamiany na serwerze dla każdego świata.
// Skrypty są w piaskownicy: brak dostępu do plików, systemu i sieci,
// a każde wywołanie ma limit instrukcji, więc nieskończona pętla nie zawiesi serwera.
// Ten sam kod działa na serwerze (Node) i w przeglądarce (testowanie offline w Studio).
import fengariModule from "fengari";
import { fromLuau } from "./luau.ts";

// fengari nie ma typów TypeScript
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const fengari: any = fengariModule;
const { lua, lauxlib, lualib, to_luastring, to_jsstring } = fengari;

/** Co skrypt może zrobić ze światem - implementuje to pokój gry. */
export interface ScriptHost {
  say(text: string): void;
  tell(player: string, text: string): void;
  log(text: string, error?: boolean): void;
  setPart(name: string, props: Record<string, unknown>): void;
  movePart(name: string, dx: number, dy: number, dz: number): void;
  getPart(name: string): { x: number; y: number; z: number; sx: number; sy: number; sz: number; color?: string; transparency?: number; ry?: number; label?: string } | null;
  kill(player: string): void;
  teleport(player: string, x: number, y: number, z: number): void;
  playerName(player: string): string;
  players(): string[];
  playerPosition(player: string): { x: number; y: number; z: number } | null;
  getScore(player: string): number;
  setScore(player: string, value: number): void;
  setSpeed(player: string, speed: number): void;
  setJump(player: string, jump: number): void;
  /** count = ile użyć dołożyć (tylko przedmioty zużywalne; także gdy gracz już je ma) */
  giveTool(player: string, toolName: string, count?: number): boolean;
  removeTool(player: string, toolName: string): void;
  hasTool(player: string, toolName: string): boolean;
  damage(player: string, amount: number): void;
  heal(player: string, amount: number): void;
  getHealth(player: string): number;
  setHealth(player: string, hp: number): void;
  setCharacter(player: string, characterName: string): void;
  playAnimation(player: string, animName: string): void;
  stopAnimation(player: string): void;
  npcAnimation(partName: string, animName: string): void;
  npcWalk?(partName: string, x: number, y: number, z: number, speed: number): void;
  npcHealth?(partName: string): number;
  npcStep?(partName: string, x: number, z: number, speed: number, seconds: number): void;
  damageNpc?(partName: string, amount: number, by: string): void;
  setSky(color: string): void;
}

/** Wartość przekazywana między Lua a JS w dodatkowych funkcjach */
export type LuaValue = string | number | boolean | null | undefined | LuaValue[] | { [key: string]: LuaValue };

/** limity tabel przechodzących między Lua a JS (też dla danych od gracza) */
export const TABLE_LIMITS = { depth: 8, entries: 2000, strLen: 2000 };

/**
 * Czyści wartość z niezaufanego źródła (np. wiadomość od gracza): tylko liczby, teksty,
 * true/false i tabele w granicach limitów. Reszta = null.
 */
export function cleanLuaValue(v: unknown, strLen = TABLE_LIMITS.strLen): LuaValue {
  let left = TABLE_LIMITS.entries;
  const walk = (x: unknown, depth: number): LuaValue => {
    if (typeof x === "string") return x.slice(0, strLen);
    if (typeof x === "number") return Number.isFinite(x) ? x : null;
    if (typeof x === "boolean") return x;
    if (!x || typeof x !== "object" || depth >= TABLE_LIMITS.depth) return null;
    if (Array.isArray(x)) {
      const out: LuaValue[] = [];
      for (const item of x) {
        if (left-- <= 0) break;
        out.push(walk(item, depth + 1));
      }
      return out;
    }
    const out: { [key: string]: LuaValue } = {};
    for (const [k, item] of Object.entries(x)) {
      if (left-- <= 0) break;
      if (k !== "__proto__") out[k.slice(0, 100)] = walk(item, depth + 1);
    }
    return out;
  };
  return walk(v, 0);
}

/** wartość z JS na stos Lua (tablica JS = lista od 1, obiekt = tabela z kluczami) */
function pushValue(L: unknown, v: LuaValue | void, depth = 0) {
  if (typeof v === "number") pushNum(L, v);
  else if (typeof v === "string") lua.lua_pushstring(L, to_luastring(v));
  else if (typeof v === "boolean") lua.lua_pushboolean(L, v);
  else if (v && typeof v === "object" && depth < TABLE_LIMITS.depth) {
    lauxlib.luaL_checkstack(L, 4, null);
    lua.lua_createtable(L, 0, 0);
    if (Array.isArray(v)) {
      v.forEach((item, i) => {
        pushValue(L, item, depth + 1);
        lua.lua_rawseti(L, -2, i + 1);
      });
    } else {
      for (const [k, item] of Object.entries(v)) {
        lua.lua_pushstring(L, to_luastring(k));
        pushValue(L, item, depth + 1);
        lua.lua_rawset(L, -3);
      }
    }
  } else lua.lua_pushnil(L);
}

/** wartość ze stosu Lua do JS; funkcje i korutyny = null; za głęboka / za duża tabela = błąd */
function readValue(L: unknown, i: number, depth = 0, budget = { left: TABLE_LIMITS.entries }): LuaValue {
  const t = lua.lua_type(L, i);
  if (t === lua.LUA_TNUMBER) return lua.lua_tonumber(L, i);
  if (t === lua.LUA_TSTRING) return to_jsstring(lua.lua_tostring(L, i));
  if (t === lua.LUA_TBOOLEAN) return lua.lua_toboolean(L, i);
  if (t !== lua.LUA_TTABLE) return null;
  if (depth >= TABLE_LIMITS.depth) throw new Error("tabela jest za głęboka (albo zawiera samą siebie)");
  lauxlib.luaL_checkstack(L, 4, null);
  const index = lua.lua_absindex(L, i);
  const entries: [string | number, LuaValue][] = [];
  lua.lua_pushnil(L);
  while (lua.lua_next(L, index) !== 0) {
    if (--budget.left < 0) throw new Error("tabela jest za duża");
    // klucza nie wolno czytać przez lua_tostring, gdy jest liczbą (popsułoby lua_next)
    const kt = lua.lua_type(L, -2);
    const key = kt === lua.LUA_TNUMBER ? (lua.lua_tonumber(L, -2) as number) : kt === lua.LUA_TSTRING ? (to_jsstring(lua.lua_tostring(L, -2)) as string) : null;
    if (key !== null && key !== "__proto__") entries.push([key, readValue(L, -1, depth + 1, budget)]);
    lua.lua_pop(L, 1);
  }
  const isList = entries.every(([k]) => typeof k === "number" && Number.isInteger(k) && k >= 1 && k <= entries.length);
  if (isList) {
    const out: LuaValue[] = new Array(entries.length);
    for (const [k, v] of entries) out[(k as number) - 1] = v;
    return out;
  }
  return Object.fromEntries(entries.map(([k, v]) => [String(k), v]));
}
export type LuaFn = (...args: LuaValue[]) => LuaValue | void;

/** 1000 instrukcji * 300 = 300 tys. instrukcji na jedno wywołanie */
/** liczby całkowite jako integer Lua - żeby "1" nie wypisywało się jako "1.0" */
function pushNum(L: unknown, v: number) {
  if (Number.isInteger(v) && Math.abs(v) < 2 ** 31) lua.lua_pushinteger(L, v);
  else lua.lua_pushnumber(L, v);
}

const HOOK_EVERY = 1000;
const MAX_HOOKS = 300;

const PRELUDE = `
local handlers = { join = {}, leave = {}, chat = {}, touch = {}, respawn = {}, died = {}, tool = {}, level = {}, answer = {}, purchase = {}, sit = {}, unsit = {}, crash = {}, videoEnd = {}, gui = {}, blockBreak = {}, blockPlace = {}, npcHit = {}, npcDied = {}, partClick = {} }
local tasks = {}
local now = 0

local function run(co, ...)
  local ok, res = coroutine.resume(co, ...)
  if not ok then
    __error(tostring(res))
    return
  end
  if coroutine.status(co) ~= "dead" then
    tasks[#tasks + 1] = { co = co, wake = now + (tonumber(res) or 0) }
  end
end

function spawn(fn, ...)
  run(coroutine.create(fn), ...)
end

function wait(seconds)
  return coroutine.yield(tonumber(seconds) or 0)
end

function time() return now end

function onPlayerJoin(fn) table.insert(handlers.join, fn) end
function onPlayerLeave(fn) table.insert(handlers.leave, fn) end
function onChat(fn) table.insert(handlers.chat, fn) end
function onRespawn(fn) table.insert(handlers.respawn, fn) end
-- onDied(function(player, killer) ... end) - killer to "" gdy nikt nie zabił (lawa, upadek)
function onDied(fn) table.insert(handlers.died, fn) end
-- onToolUse(function(player, toolName, usesLeft) ... end) - usesLeft: ile użyć zostało (-1 = bez limitu, 0 = właśnie zużyty)
function onToolUse(fn) table.insert(handlers.tool, fn) end
-- onAnswer(function(player, id, text) ... end) - odpowiedź z okienka prompt()
function onAnswer(fn) table.insert(handlers.answer, fn) end
-- siedzenia i pojazdy: onSit(function(player, seatName) ... end), onUnsit(...)
function onSit(fn) table.insert(handlers.sit, fn) end
function onUnsit(fn) table.insert(handlers.unsit, fn) end
-- samolot: onCrash(function(player, reason) ... end) - pilot rozbił samolot ("ground", "wall", "water", "roll")
function onCrash(fn) table.insert(handlers.crash, fn) end
-- filmy: onVideoEnd(function(screenName, videoId) ... end) - film na ekranie dobiegł końca
function onVideoEnd(fn) table.insert(handlers.videoEnd, fn) end
-- sklep: onPurchase(function(player, productName) ... end) - gracz właśnie coś kupił
function onPurchase(fn) table.insert(handlers.purchase, fn) end
-- GUI: onGuiClick(function(player, guiName, buttonName) ... end) - gracz kliknął przycisk w GUI
function onGuiClick(fn) table.insert(handlers.gui, fn) end
-- NPC ze zdrowiem: onNpcHit(function(npcName, player, hp) ... end), onNpcDied(function(npcName, player) ... end)
function onNpcHit(fn) table.insert(handlers.npcHit, fn) end
function onNpcDied(fn) table.insert(handlers.npcDied, fn) end
-- klocki do kliknięcia (pole click): onPartClick(function(player, partName) ... end)
function onPartClick(fn) table.insert(handlers.partClick, fn) end
-- świat z bloków: onBlockBreak(function(player, x, y, z, block) ... end), onBlockPlace tak samo
function onBlockBreak(fn) table.insert(handlers.blockBreak, fn) end
function onBlockPlace(fn) table.insert(handlers.blockPlace, fn) end
-- gry 2D: onLevelEnter(function(player, levelName) ... end)
function onLevelEnter(fn) table.insert(handlers.level, fn) end
function onTouch(partName, fn)
  local list = handlers.touch[partName]
  if not list then
    list = {}
    handlers.touch[partName] = list
  end
  table.insert(list, fn)
end

-- zdarzenia sieciowe między serwerem a skryptami graczy (klient):
--   serwer: onClientEvent("nazwa", function(player, ...) end), fireClient(player, "nazwa", ...)
--   gracz:  onServerEvent("nazwa", function(...) end), fireServer("nazwa", ...), onKey("E", function() end)
local net = {}
function onClientEvent(name, fn)
  local key = tostring(name)
  net[key] = net[key] or {}
  table.insert(net[key], fn)
end
onServerEvent = onClientEvent
function onKey(key, fn) onClientEvent("key:" .. string.upper(tostring(key)), fn) end
function __fireNet(name, a, b, c, d, e, f)
  local list = net[name]
  if list then
    for _, fn in ipairs(list) do spawn(fn, a, b, c, d, e, f) end
  end
end

-- every / after zwracają uchwyt; cancel(uchwyt) kończy powtarzanie
function every(seconds, fn)
  local h = { on = true }
  spawn(function()
    while h.on do
      wait(seconds)
      if h.on then fn() end
    end
  end)
  return h
end

function after(seconds, fn)
  local h = { on = true }
  spawn(function()
    wait(seconds)
    if h.on then fn() end
  end)
  return h
end

function cancel(h)
  if type(h) == "table" then h.on = false end
end

-- ===== pomocnicze funkcje (matematyka, gracze, drużyny, czas) =====
function clamp(x, a, b) if x < a then return a elseif x > b then return b end return x end
function lerp(a, b, t) return a + (b - a) * t end
function round(x, digits)
  local m = 10 ^ (digits or 0)
  return math.floor(x * m + 0.5) / m
end
function sign(x) if x > 0 then return 1 elseif x < 0 then return -1 end return 0 end
function distance(x1, z1, x2, z2) local dx, dz = x2 - x1, z2 - z1 return math.sqrt(dx * dx + dz * dz) end
function distance3(x1, y1, z1, x2, y2, z2) local dx, dy, dz = x2 - x1, y2 - y1, z2 - z1 return math.sqrt(dx * dx + dy * dy + dz * dz) end
function choice(list) if #list == 0 then return nil end return list[math.random(1, #list)] end
function shuffle(list)
  for i = #list, 2, -1 do
    local j = math.random(1, i)
    list[i], list[j] = list[j], list[i]
  end
  return list
end
function contains(list, value) for _, v in ipairs(list) do if v == value then return true end end return false end
function formatTime(seconds)
  seconds = math.max(0, math.floor(seconds))
  return string.format("%d:%02d", seconds // 60, seconds % 60)
end
function formatNumber(n)
  local s = tostring(math.floor(n + 0.5))
  local out = s:reverse():gsub("(%d%d%d)", "%1 "):reverse()
  return (out:gsub("^ ", ""))
end
local cooldowns = {}
-- cooldown("klucz", 3) - true, jeśli minęły 3 s od ostatniego razu (i od razu zaczyna odliczanie)
function cooldown(key, seconds)
  local t = now
  if cooldowns[key] and t - cooldowns[key] < seconds then return false end
  cooldowns[key] = t
  return true
end
function playerCount() return #getPlayers() end
function findPlayer(name)
  local want = string.lower(tostring(name))
  for _, p in ipairs(getPlayers()) do
    if string.lower(playerName(p)) == want then return p end
  end
  return nil
end
function playersNear(x, y, z, radius)
  local list = {}
  for _, p in ipairs(getPlayers()) do
    local px, py, pz = getPlayerPosition(p)
    if px and distance3(x, y, z, px, py, pz) <= radius then list[#list + 1] = p end
  end
  return list
end
function nearestPlayer(x, y, z, maxDistance)
  local best, bd = nil, maxDistance or 1e9
  for _, p in ipairs(getPlayers()) do
    local px, py, pz = getPlayerPosition(p)
    if px then
      local d = distance3(x, y, z, px, py, pz)
      if d < bd then best, bd = p, d end
    end
  end
  return best, bd
end
function topPlayers(n)
  local list = getPlayers()
  table.sort(list, function(a, b) return getScore(a) > getScore(b) end)
  local out = {}
  for i = 1, math.min(n or 3, #list) do out[i] = list[i] end
  return out
end
function tellAll(text) for _, p in ipairs(getPlayers()) do tell(p, text) end end
-- drużyny: setTeam(player, "Czerwoni"), getTeam(player), teamPlayers("Czerwoni"), teamCount("Czerwoni")
local teams = {}
function setTeam(p, team) teams[p] = team end
function getTeam(p) return teams[p] end
function teamPlayers(team)
  local list = {}
  for _, p in ipairs(getPlayers()) do if teams[p] == team then list[#list + 1] = p end end
  return list
end
function teamCount(team) return #teamPlayers(team) end
function clearTeams() teams = {} end
-- dostęp do części (po nazwie)
function partExists(name) return getPosition(name) ~= nil end

function __fire(kind, a, b, c, d, e)
  for _, fn in ipairs(handlers[kind]) do spawn(fn, a, b, c, d, e) end
end

function __fireTouch(partName, player)
  local list = handlers.touch[partName]
  if list then
    for _, fn in ipairs(list) do spawn(fn, player) end
  end
end

function __hasTouch(partName)
  return handlers.touch[partName] ~= nil
end

function __tick(t)
  now = t
  local due, keep = {}, {}
  for _, task in ipairs(tasks) do
    if task.wake <= now then due[#due + 1] = task else keep[#keep + 1] = task end
  end
  tasks = keep
  for _, task in ipairs(due) do run(task.co) end
end

-- zabezpieczenia
local rep = string.rep
string.rep = function(s, n, sep)
  if #s * (tonumber(n) or 0) > 100000 then error("string.rep: za długi tekst") end
  return rep(s, n, sep)
end
os = { time = os.time, clock = os.clock, date = os.date }
io, package, require, dofile, loadfile, load, loadstring, debug, collectgarbage = nil
`;

export class LuaEngine {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private L: any;
  private hooks = 0;
  private startTime = Date.now();
  private closed = false;

  constructor(private host: ScriptHost) {
    const L = (this.L = lauxlib.luaL_newstate());
    lualib.luaL_openlibs(L);
    lua.lua_sethook(
      L,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (T: any) => {
        // T to aktualnie działająca korutyna - błąd trzeba rzucić w niej
        if (++this.hooks > MAX_HOOKS) {
          lauxlib.luaL_error(T, to_luastring("Skrypt działa za długo (nieskończona pętla?) - użyj wait()"));
        }
      },
      lua.LUA_MASKCOUNT,
      HOOK_EVERY,
    );
    this.registerApi();
    if (lauxlib.luaL_dostring(L, to_luastring(PRELUDE)) !== lua.LUA_OK) {
      throw new Error("Błąd preludium Lua: " + this.popString());
    }
  }

  private popString(): string {
    const s = lua.lua_isstring(this.L, -1) ? lua.lua_tojsstring(this.L, -1) : String(lua.lua_type(this.L, -1));
    lua.lua_pop(this.L, 1);
    return s;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private str(L: any, i: number): string {
    return to_jsstring(lauxlib.luaL_checklstring(L, i));
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private numOpt(L: any, i: number, def: number): number {
    return lua.lua_isnoneornil(L, i) ? def : lauxlib.luaL_checknumber(L, i);
  }

  private registerApi() {
    const L = this.L;
    const h = this.host;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const def = (name: string, fn: (L: any) => number) => {
      lua.lua_pushjsfunction(L, fn);
      lua.lua_setglobal(L, to_luastring(name));
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const tostr = (L: any, i: number) => to_jsstring(lauxlib.luaL_tolstring(L, i));

    def("__error", (L) => {
      h.log(tostr(L, 1), true);
      return 0;
    });
    def("print", (L) => {
      const n = lua.lua_gettop(L);
      const parts: string[] = [];
      for (let i = 1; i <= n; i++) {
        parts.push(tostr(L, i));
        lua.lua_pop(L, 1);
      }
      h.log(parts.join(" "));
      return 0;
    });
    def("say", (L) => {
      h.say(tostr(L, 1));
      return 0;
    });
    def("tell", (L) => {
      h.tell(this.str(L, 1), tostr(L, 2));
      return 0;
    });
    def("setColor", (L) => {
      h.setPart(this.str(L, 1), { color: this.str(L, 2) });
      return 0;
    });
    def("setTransparency", (L) => {
      h.setPart(this.str(L, 1), { transparency: lauxlib.luaL_checknumber(L, 2) });
      return 0;
    });
    def("setCollide", (L) => {
      h.setPart(this.str(L, 1), { collide: lua.lua_toboolean(L, 2) });
      return 0;
    });
    def("setVisible", (L) => {
      const v = lua.lua_toboolean(L, 2);
      h.setPart(this.str(L, 1), { transparency: v ? 0 : 1, collide: v });
      return 0;
    });
    def("setPosition", (L) => {
      h.setPart(this.str(L, 1), {
        x: lauxlib.luaL_checknumber(L, 2),
        y: lauxlib.luaL_checknumber(L, 3),
        z: lauxlib.luaL_checknumber(L, 4),
      });
      return 0;
    });
    def("setSize", (L) => {
      h.setPart(this.str(L, 1), {
        sx: lauxlib.luaL_checknumber(L, 2),
        sy: lauxlib.luaL_checknumber(L, 3),
        sz: lauxlib.luaL_checknumber(L, 4),
      });
      return 0;
    });
    def("move", (L) => {
      h.movePart(
        this.str(L, 1),
        this.numOpt(L, 2, 0),
        this.numOpt(L, 3, 0),
        this.numOpt(L, 4, 0),
      );
      return 0;
    });
    def("getPosition", (L) => {
      const p = h.getPart(this.str(L, 1));
      if (!p) {
        lua.lua_pushnil(L);
        return 1;
      }
      lua.lua_pushnumber(L, p.x);
      lua.lua_pushnumber(L, p.y);
      lua.lua_pushnumber(L, p.z);
      return 3;
    });
    // rozmiar, kolor, przezroczystość, obrót i napis klocka (po nazwie)
    def("getSize", (L) => {
      const p = h.getPart(this.str(L, 1));
      if (!p) return lua.lua_pushnil(L), 1;
      lua.lua_pushnumber(L, p.sx);
      lua.lua_pushnumber(L, p.sy);
      lua.lua_pushnumber(L, p.sz);
      return 3;
    });
    def("getColor", (L) => {
      const p = h.getPart(this.str(L, 1));
      if (!p) return lua.lua_pushnil(L), 1;
      lua.lua_pushstring(L, to_luastring(p.color ?? "#ffffff"));
      return 1;
    });
    def("getTransparency", (L) => {
      const p = h.getPart(this.str(L, 1));
      if (!p) return lua.lua_pushnil(L), 1;
      lua.lua_pushnumber(L, p.transparency ?? 0);
      return 1;
    });
    def("getRotation", (L) => {
      const p = h.getPart(this.str(L, 1));
      if (!p) return lua.lua_pushnil(L), 1;
      lua.lua_pushnumber(L, p.ry ?? 0);
      return 1;
    });
    def("getLabel", (L) => {
      const p = h.getPart(this.str(L, 1));
      if (!p) return lua.lua_pushnil(L), 1;
      lua.lua_pushstring(L, to_luastring(p.label ?? ""));
      return 1;
    });
    def("kill", (L) => {
      h.kill(this.str(L, 1));
      return 0;
    });
    def("teleport", (L) => {
      // z jest opcjonalne - w grach 2D teleport(player, x, y)
      h.teleport(this.str(L, 1), lauxlib.luaL_checknumber(L, 2), lauxlib.luaL_checknumber(L, 3), lauxlib.luaL_optnumber(L, 4, 0));
      return 0;
    });
    def("playerName", (L) => {
      lua.lua_pushstring(L, to_luastring(h.playerName(this.str(L, 1))));
      return 1;
    });
    def("getPlayers", (L) => {
      const list = h.players();
      lua.lua_createtable(L, list.length, 0);
      list.forEach((p, i) => {
        lua.lua_pushstring(L, to_luastring(p));
        lua.lua_rawseti(L, -2, i + 1);
      });
      return 1;
    });
    def("getPlayerPosition", (L) => {
      const p = h.playerPosition(this.str(L, 1));
      if (!p) {
        lua.lua_pushnil(L);
        return 1;
      }
      lua.lua_pushnumber(L, p.x);
      lua.lua_pushnumber(L, p.y);
      lua.lua_pushnumber(L, p.z);
      return 3;
    });
    def("getScore", (L) => {
      lua.lua_pushnumber(L, h.getScore(this.str(L, 1)));
      return 1;
    });
    def("setScore", (L) => {
      h.setScore(this.str(L, 1), lauxlib.luaL_checknumber(L, 2));
      return 0;
    });
    def("addScore", (L) => {
      const p = this.str(L, 1);
      h.setScore(p, h.getScore(p) + this.numOpt(L, 2, 1));
      return 0;
    });
    def("setSpeed", (L) => {
      h.setSpeed(this.str(L, 1), lauxlib.luaL_checknumber(L, 2));
      return 0;
    });
    def("setJump", (L) => {
      h.setJump(this.str(L, 1), lauxlib.luaL_checknumber(L, 2));
      return 0;
    });
    def("giveTool", (L) => {
      lua.lua_pushboolean(L, h.giveTool(this.str(L, 1), this.str(L, 2), lua.lua_type(L, 3) === lua.LUA_TNUMBER ? lua.lua_tonumber(L, 3) : undefined));
      return 1;
    });
    def("removeTool", (L) => {
      h.removeTool(this.str(L, 1), this.str(L, 2));
      return 0;
    });
    def("hasTool", (L) => {
      lua.lua_pushboolean(L, h.hasTool(this.str(L, 1), this.str(L, 2)));
      return 1;
    });
    def("damage", (L) => {
      h.damage(this.str(L, 1), lauxlib.luaL_checknumber(L, 2));
      return 0;
    });
    def("heal", (L) => {
      h.heal(this.str(L, 1), lauxlib.luaL_checknumber(L, 2));
      return 0;
    });
    def("getHealth", (L) => {
      lua.lua_pushnumber(L, h.getHealth(this.str(L, 1)));
      return 1;
    });
    def("setCharacter", (L) => {
      h.setCharacter(this.str(L, 1), lua.lua_isnoneornil(L, 2) ? "" : this.str(L, 2));
      return 0;
    });
    def("playAnimation", (L) => {
      h.playAnimation(this.str(L, 1), this.str(L, 2));
      return 0;
    });
    def("stopAnimation", (L) => {
      h.stopAnimation(this.str(L, 1));
      return 0;
    });
    def("npcAnimation", (L) => {
      h.npcAnimation(this.str(L, 1), lua.lua_isnoneornil(L, 2) ? "" : this.str(L, 2));
      return 0;
    });
    def("npcWalk", (L) => {
      h.npcWalk?.(this.str(L, 1), lauxlib.luaL_checknumber(L, 2), lauxlib.luaL_checknumber(L, 3), lauxlib.luaL_checknumber(L, 4), this.numOpt(L, 5, 16));
      return 0;
    });
    def("npcStep", (L) => {
      h.npcStep?.(this.str(L, 1), lauxlib.luaL_checknumber(L, 2), lauxlib.luaL_checknumber(L, 3), this.numOpt(L, 4, 16), this.numOpt(L, 5, 0.25));
      return 0;
    });
    def("npcHealth", (L) => {
      lua.lua_pushnumber(L, h.npcHealth?.(this.str(L, 1)) ?? 0);
      return 1;
    });
    def("damageNpc", (L) => {
      h.damageNpc?.(this.str(L, 1), lauxlib.luaL_checknumber(L, 2), lua.lua_isnoneornil(L, 3) ? "" : this.str(L, 3));
      return 0;
    });
    def("setSky", (L) => {
      h.setSky(this.str(L, 1));
      return 0;
    });
    def("setHealth", (L) => {
      h.setHealth(this.str(L, 1), lauxlib.luaL_checknumber(L, 2));
      return 0;
    });
  }

  /**
   * Dodatkowe funkcje dla skryptów (np. gry 2D). Argumenty: liczby, teksty, true/false, nil.
   * Tablica jako wynik = tablica Lua (lista).
   */
  defineFunctions(fns: Record<string, LuaFn>) {
    const L = this.L;
    for (const [name, fn] of Object.entries(fns)) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      lua.lua_pushjsfunction(L, (L: any) => {
        const n = lua.lua_gettop(L);
        const args: LuaValue[] = [];
        let res: LuaValue | void;
        try {
          for (let i = 1; i <= n; i++) args.push(readValue(L, i));
          res = fn(...args);
        } catch (e) {
          return lauxlib.luaL_error(L, to_luastring(name + ": " + ((e as Error).message ?? e)));
        }
        if (res === undefined) return 0;
        pushValue(L, res);
        return 1;
      });
      lua.lua_setglobal(L, to_luastring(name));
    }
  }

  /** __loadModule(nazwa) dla require: kompiluje skrypt o tej nazwie i zwraca go jako funkcję */
  defineModuleLoader(source: (name: string) => string | undefined) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    lua.lua_pushjsfunction(this.L, (L: any) => {
      const name = this.str(L, 1);
      const code = source(name);
      if (code === undefined) return lauxlib.luaL_error(L, to_luastring("require: nie ma skryptu " + name));
      if (lauxlib.luaL_loadbuffer(L, to_luastring(fromLuau(code)), null, to_luastring("=" + name)) !== lua.LUA_OK) return lua.lua_error(L);
      return 1;
    });
    lua.lua_setglobal(this.L, to_luastring("__loadModule"));
  }

  /** zdarzenie obiektu GUI (Activated / FocusLost) */
  uiEvent(id: number, event: string, a: string, b = "") {
    this.call("__uiEvent", id, event, a, b);
  }

  /** funkcja zwracająca kilka wartości naraz (nie tabelę) */
  defineMulti(name: string, fn: (...args: LuaValue[]) => LuaValue[]) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    lua.lua_pushjsfunction(this.L, (L: any) => {
      const args: LuaValue[] = [];
      for (let i = 1; i <= lua.lua_gettop(L); i++) args.push(readValue(L, i));
      const res = fn(...args);
      for (const v of res) pushValue(L, v);
      return res.length;
    });
    lua.lua_setglobal(this.L, to_luastring(name));
  }

  /** kliknięcie przycisku z edytora GUI (Activated:Connect) */
  editorClick(gui: string, el: string, player: string, text?: string) {
    this.call("__edEvent", gui, el, player, text ?? null);
  }

  /** Wywołuje zdarzenie ze skryptów (np. "level" dla onLevelEnter) */
  fire(kind: string, a: string | number, b: string | number = "", c: string | number = "", d: string | number = "", e: string | number = "") {
    this.call("__fire", kind, a, b, c, d, e);
  }

  /** Wywołuje globalną funkcję Lua z argumentami (tekst lub liczba) z limitem instrukcji. */
  private call(fn: string, ...args: LuaValue[]): unknown {
    if (this.closed) return undefined;
    const L = this.L;
    this.hooks = 0;
    lua.lua_getglobal(L, to_luastring(fn));
    if (lua.lua_type(L, -1) !== lua.LUA_TFUNCTION) {
      lua.lua_pop(L, 1);
      return undefined;
    }
    for (const a of args) {
      pushValue(L, a);
    }
    if (lua.lua_pcall(L, args.length, 1, 0) !== lua.LUA_OK) {
      this.host.log(this.popString(), true);
      return undefined;
    }
    const result = lua.lua_toboolean(L, -1);
    lua.lua_pop(L, 1);
    return result;
  }

  /** Ładuje i uruchamia skrypt (jako korutynę, więc można w nim używać wait()). */
  runScript(name: string, source: string, parent = "") {
    if (this.closed) return;
    const L = this.L;
    this.hooks = 0;
    // skrypt może być pisany w Luau; "script" jak w Robloxie (ta sama linia, żeby numery w błędach się zgadzały)
    let code = fromLuau(source);
    if (/\bscript\b/.test(code)) code = `local script = __script and __script(${luaQuote(name)}, ${luaQuote(parent)}) ${code}`;
    if (lauxlib.luaL_loadbuffer(L, to_luastring(code), null, to_luastring("=" + name)) !== lua.LUA_OK) {
      this.host.log(this.popString(), true);
      return;
    }
    lua.lua_getglobal(L, to_luastring("spawn"));
    lua.lua_insert(L, -2);
    if (lua.lua_pcall(L, 1, 0, 0) !== lua.LUA_OK) this.host.log(this.popString(), true);
  }

  /** zdarzenie sieciowe (fireServer / fireClient / klawisz) - do 6 argumentów */
  fireNet(name: string, args: LuaValue[] = []) {
    this.call("__fireNet", name, ...args.slice(0, 6));
  }

  playerJoined(player: string) {
    this.call("__fire", "join", player);
  }
  playerLeft(player: string) {
    this.call("__fire", "leave", player);
  }
  playerRespawned(player: string) {
    this.call("__fire", "respawn", player);
  }
  died(player: string, killer: string) {
    this.call("__fire", "died", player, killer);
  }
  toolUsed(player: string, toolName: string, usesLeft = -1) {
    this.call("__fire", "tool", player, toolName, usesLeft);
  }
  answered(player: string, id: string, text: string) {
    this.call("__fire", "answer", player, id, text);
  }
  purchased(player: string, productName: string) {
    this.call("__fire", "purchase", player, productName);
  }
  chat(player: string, text: string) {
    this.call("__fire", "chat", player, text);
  }
  touched(partName: string, player: string) {
    this.call("__fireTouch", partName, player);
  }
  hasTouchHandler(partName: string): boolean {
    return this.call("__hasTouch", partName) === true;
  }
  tick() {
    this.call("__tick", (Date.now() - this.startTime) / 1000);
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    lua.lua_close(this.L);
  }
}

const luaQuote = (s: string) => JSON.stringify(s.replace(/[^ -\uffff]/g, " "));

/** błąd składni skryptu Lua (null = w porządku) - np. asystent AI sprawdza kod przed zapisem */
export function luaSyntaxError(source: string, name = "skrypt"): string | null {
  const L = lauxlib.luaL_newstate();
  try {
    if (lauxlib.luaL_loadbuffer(L, to_luastring(fromLuau(source)), null, to_luastring("=" + name)) === lua.LUA_OK) return null;
    return to_jsstring(lua.lua_tostring(L, -1)) as string;
  } finally {
    lua.lua_close(L);
  }
}
