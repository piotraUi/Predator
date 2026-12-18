// Obiekty w skryptach (jak w Robloxie): Instance.new, GUI jako drzewo, klocki w workspace i require.
// Działa na serwerze (gry 3D i 2D) i w skryptach gracza (tylko GUI i require).
import { cleanLuaValue, type LuaEngine, type LuaValue } from "./lua.ts";
import { ROBLOX_PRELUDE } from "./roblox.ts";
import { MODIFIER_CLASSES, OBJECT_CLASSES } from "../guiTree.ts";
import { buildComponent, COMPONENTS, type CompOpts } from "../guiComponents.ts";

export const UI_CLASSES = ["ScreenGui", ...OBJECT_CLASSES, ...MODIFIER_CLASSES] as const;
export const MAX_UI_NODES = 400;

export interface UiNode {
  id: number;
  cls: string;
  /** 0 = bez rodzica (niewidoczny), -1 = StarterGui (wszyscy), -2 = PlayerGui gracza z owner */
  parent: number;
  owner?: string;
  props: Record<string, LuaValue>;
}

/** Drzewo GUI tworzone przez skrypty. Każdy gracz dostaje tylko to, co dla niego widoczne. */
export class UiTree {
  private nodes = new Map<number, UiNode>();
  private next = 1;
  /** coś się zmieniło - trzeba wysłać graczom */
  dirty = false;

  create(cls: string) {
    if (!(UI_CLASSES as readonly string[]).includes(cls)) throw new Error(`nie ma klasy „${cls}”`);
    if (this.nodes.size >= MAX_UI_NODES) throw new Error(`za dużo elementów GUI (maks. ${MAX_UI_NODES}) - usuwaj je przez :Destroy()`);
    const id = this.next++;
    this.nodes.set(id, { id, cls, parent: 0, props: { Name: cls } });
    return id;
  }

  get(id: number) {
    return this.nodes.get(id);
  }

  set(id: number, prop: string, value: LuaValue) {
    const n = this.nodes.get(id);
    if (!n) return;
    n.props[prop] = cleanLuaValue(value, prop === "Image" ? 400_000 : 2000);
    this.dirty = true;
  }

  setParent(id: number, parent: number, owner?: string) {
    const n = this.nodes.get(id);
    if (!n) return;
    // element nie może być swoim własnym przodkiem
    for (let p = this.nodes.get(parent); p; p = this.nodes.get(p.parent)) if (p.id === id) throw new Error("element nie może być w samym sobie");
    n.parent = parent;
    n.owner = parent === -2 ? owner : undefined;
    this.dirty = true;
  }

  children(parent: number, owner?: string) {
    return [...this.nodes.values()].filter((n) => n.parent === parent && (parent !== -2 || n.owner === owner)).map((n) => n.id);
  }

  destroy(id: number) {
    if (!this.nodes.delete(id)) return;
    for (const child of this.children(id)) this.destroy(child);
    this.dirty = true;
  }

  /** elementy widoczne dla gracza (rodzice przed dziećmi nie są wymagani - klient układa drzewo sam) */
  visibleFor(sid: string): UiNode[] {
    const shown = (n: UiNode): boolean => {
      if (n.parent === -1) return true;
      if (n.parent === -2) return n.owner === sid;
      const p = this.nodes.get(n.parent);
      return !!p && shown(p);
    };
    return [...this.nodes.values()].filter(shown);
  }
}

/** Klocki świata dla skryptów (tylko serwer gry 3D) */
export interface PartHost {
  find(name: string): string | null;
  get(id: string, prop: string): LuaValue | undefined;
  set(id: string, prop: string, value: LuaValue): void;
  /** nowy, jeszcze niewidoczny klocek; copyOf = kopia istniejącego */
  create(copyOf?: string): string;
  /** true = wstaw do świata, false = wyjmij */
  setParent(id: string, inWorld: boolean): void;
  destroy(id: string): void;
  /** Union (negate = false) albo wycięcie pozostałych z pierwszego; zwraca id nowego klocka bez rodzica */
  csg(base: string, others: string[], negate: boolean): string;
  /** id klocków będących w świecie */
  list(): string[];
}

/** elementy GUI z edytora Studia (tylko serwer) */
export interface EditorGuiHost {
  /** [id GUI, id elementu] po nazwie; gui = null szuka samego GUI */
  find(gui: string | null, name: string, parent?: string | null): [string] | [string, string] | null;
  children?(gui: string, parent: string | null): string[];
  get(gui: string, el: string | null, player: string | null, prop: string): LuaValue | undefined;
  set(gui: string, el: string | null, player: string | null, prop: string, value: LuaValue): void;
}

export interface ObjectOptions {
  editor?: EditorGuiHost;
  ui: UiTree;
  parts?: PartHost;
  /** źródło skryptu o tej nazwie (require) */
  moduleSource(name: string): string | undefined;
}

const PRELUDE = `
local vmt = {}
Vector3 = {}
function Vector3.new(x, y, z) return setmetatable({ X = x or 0, Y = y or 0, Z = z or 0 }, vmt) end
vmt.__add = function(a, b) return Vector3.new(a.X + b.X, a.Y + b.Y, a.Z + b.Z) end
vmt.__sub = function(a, b) return Vector3.new(a.X - b.X, a.Y - b.Y, a.Z - b.Z) end
vmt.__mul = function(a, b)
  if type(a) == "number" then a, b = b, a end
  return Vector3.new(a.X * b, a.Y * b, a.Z * b)
end
vmt.__tostring = function(v) return v.X .. ", " .. v.Y .. ", " .. v.Z end
vmt.__index = function(v, k) if k == "Magnitude" then return math.sqrt(v.X ^ 2 + v.Y ^ 2 + v.Z ^ 2) end end

Color3 = {}
local function hex(r, g, b)
  local function c(v) return math.floor(math.max(0, math.min(255, v)) + 0.5) end
  return string.format("#%02x%02x%02x", c(r), c(g), c(b))
end
function Color3.fromRGB(r, g, b) return hex(r, g, b) end
function Color3.new(r, g, b) return hex((r or 0) * 255, (g or 0) * 255, (b or 0) * 255) end

UDim = {}
function UDim.new(scale, offset) return { Scale = scale or 0, Offset = offset or 0 } end
UDim2 = {}
function UDim2.new(xs, xo, ys, yo) return { X = UDim.new(xs, xo), Y = UDim.new(ys, yo) } end
function UDim2.fromScale(x, y) return UDim2.new(x, 0, y, 0) end
function UDim2.fromOffset(x, y) return UDim2.new(0, x, 0, y) end

-- zdarzenia obiektów: obiekt.Zdarzenie:Connect(function(...) end)
local signals = {}
local function signal(key)
  return {
    Connect = function(_, fn)
      local list = signals[key]
      if not list then list = {} signals[key] = list end
      list[#list + 1] = fn
      return { Disconnect = function()
        for i, f in ipairs(list) do if f == fn then table.remove(list, i) break end end
      end }
    end,
  }
end
function __uiEvent(id, event, a, b)
  for _, fn in ipairs(signals["ui" .. math.floor(id) .. event] or {}) do spawn(fn, a, b) end
end

local cache = setmetatable({}, { __mode = "v" })
local wrapUi, wrapPart

local UI_EVENTS = { Activated = true, FocusLost = true, Changed = true }
local uiMethods = {}
function uiMethods.Destroy(self) __uiDestroy(self.__id) end
function uiMethods.TweenTo(self, goals, seconds, easing)
  __uiSet(self.__id, "Transition", { Time = seconds or 0.3, Easing = easing or "Quad" })
  for k, v in pairs(goals or {}) do __uiSet(self.__id, k, v) end
end
uiMethods.Tween = uiMethods.TweenTo
local uiAnim = 0
function uiMethods.Animate(self, name)
  uiAnim = uiAnim + 1
  __uiSet(self.__id, "PlayAnim", tostring(name or "Pulse") .. ":" .. uiAnim)
end
uiMethods.Play = uiMethods.Animate
function uiMethods.GetChildren(self)
  local out = {}
  for _, id in ipairs(__uiChildren(self.__id, rawget(self, "__owner")) or {}) do out[#out + 1] = wrapUi(id) end
  return out
end
function uiMethods.FindFirstChild(self, name)
  for _, child in ipairs(uiMethods.GetChildren(self)) do if child.Name == name then return child end end
  return nil
end

-- GUI z edytora Studia: StarterGui.Menu.Graj (wszyscy) albo player.PlayerGui.Menu.Graj (jeden gracz)
local wrapEditor
local editorMethods = {}
function editorMethods.FindFirstChild(self, name, recursive)
  if not __edFind then return nil end
  local gui, el = __edFind(rawget(self, "__gui"), name, rawget(self, "__el"))
  if gui then return wrapEditor(gui, el, rawget(self, "__owner")) end
  if recursive then
    for _, child in ipairs(editorMethods.GetChildren(self)) do
      local found = editorMethods.FindFirstChild(child, name, true)
      if found then return found end
    end
  end
  return nil
end
editorMethods.WaitForChild = function(self, name) return editorMethods.FindFirstChild(self, name) end
-- animacja z klienta (płynna, 60 klatek): obj:TweenTo({ Position = UDim2.new(...), BackgroundTransparency = 0 }, 0.4, "Back")
function editorMethods.TweenTo(self, goals, seconds, easing)
  local gui, el, owner = rawget(self, "__gui"), rawget(self, "__el"), rawget(self, "__owner")
  __edSet(gui, el, owner, "Transition", { Time = seconds or 0.3, Easing = easing or "Quad" })
  for k, v in pairs(goals or {}) do __edSet(gui, el, owner, k, v) end
end
editorMethods.Tween = editorMethods.TweenTo
-- efekt: obj:Animate("Pulse" | "Shake" | "Pop" | "Flash" | "Bounce" | "Wiggle")
local animCount = 0
function editorMethods.Animate(self, name)
  animCount = animCount + 1
  __edSet(rawget(self, "__gui"), rawget(self, "__el"), rawget(self, "__owner"), "PlayAnim", tostring(name or "Pulse") .. ":" .. animCount)
end
editorMethods.Play = editorMethods.Animate
function editorMethods.GetChildren(self)
  local out = {}
  if not __edChildren then return out end
  for _, id in ipairs(__edChildren(rawget(self, "__gui"), rawget(self, "__el")) or {}) do
    out[#out + 1] = wrapEditor(rawget(self, "__gui"), id, rawget(self, "__owner"))
  end
  return out
end
local editorMeta = {
  __index = function(self, k)
    if editorMethods[k] then return editorMethods[k] end
    local gui, el, owner = rawget(self, "__gui"), rawget(self, "__el"), rawget(self, "__owner")
    if (k == "Activated" or k == "MouseButton1Click") and el then return signal("ed" .. gui .. "/" .. el) end
    if k == "FocusLost" and el then return signal("fl" .. gui .. "/" .. el) end
    if k == "MouseEnter" and el then return signal("me" .. gui .. "/" .. el) end
    if k == "MouseLeave" and el then return signal("ml" .. gui .. "/" .. el) end
    if (k == "Changed" or k == "ValueChanged") and el then return signal("vc" .. gui .. "/" .. el) end
    local v = __edGet(gui, el, owner, k)
    if v ~= nil then return v end
    return editorMethods.FindFirstChild(self, k)
  end,
  __newindex = function(self, k, v) __edSet(rawget(self, "__gui"), rawget(self, "__el"), rawget(self, "__owner"), k, v) end,
}
wrapEditor = function(gui, el, owner)
  return setmetatable({ __gui = gui, __el = el, __owner = owner }, editorMeta)
end
function __edEvent(gui, el, player, text)
  local mark = text ~= nil and text:sub(1, 1) or ""
  if mark == "\\2" then
    for _, fn in ipairs(signals[(text:sub(2) == "enter" and "me" or "ml") .. gui .. "/" .. el] or {}) do spawn(fn, player) end
    return
  end
  if mark == "\\1" then
    local value = __edGet(gui, el, player, "Value")
    for _, fn in ipairs(signals["vc" .. gui .. "/" .. el] or {}) do spawn(fn, player, value) end
    return
  end
  for _, fn in ipairs(signals["ed" .. gui .. "/" .. el] or {}) do spawn(fn, player) end
  if text ~= nil then for _, fn in ipairs(signals["fl" .. gui .. "/" .. el] or {}) do spawn(fn, player, text) end end
end
local function findInRoot(self, name)
  local made = uiMethods.FindFirstChild(self, name)
  if made then return made end
  if not __edFind then return nil end
  local gui = __edFind(nil, name)
  return gui and wrapEditor(gui, nil, rawget(self, "__owner")) or nil
end

local uiMeta = {
  __index = function(self, k)
    if uiMethods[k] then return uiMethods[k] end
    if UI_EVENTS[k] then return signal("ui" .. self.__id .. k) end
    if k == "Parent" then local p = __uiParent(self.__id) return p and wrapUi(p) or nil end
    local v = __uiGet(self.__id, k)
    if v ~= nil then return v end
    return uiMethods.FindFirstChild(self, k)
  end,
  __newindex = function(self, k, v)
    if k == "Parent" then
      if v == nil then __uiSetParent(self.__id, 0)
      else __uiSetParent(self.__id, v.__id, rawget(v, "__owner")) end
    else __uiSet(self.__id, k, v) end
  end,
}
wrapUi = function(id)
  local key = "ui" .. math.floor(id)
  if not cache[key] then cache[key] = setmetatable({ __id = math.floor(id) }, uiMeta) end
  return cache[key]
end

-- korzenie drzewa: StarterGui (widzą wszyscy) i PlayerGui(player)
local rootMeta = {
  __index = function(self, k)
    if k == "FindFirstChild" or k == "WaitForChild" then return findInRoot end
    if uiMethods[k] then return uiMethods[k] end
    return findInRoot(self, k)
  end,
}
StarterGui = setmetatable({ __id = -1 }, rootMeta)
function PlayerGui(player) return setmetatable({ __id = -2, __owner = player }, rootMeta) end

local partMethods = {}
function partMethods.Destroy(self) __partDestroy(self.__part) end
function partMethods.Clone(self) return wrapPart(__partCreate(self.__part)) end
local partMeta = {
  __index = function(self, k)
    if partMethods[k] then return partMethods[k] end
    if k == "Touched" then
      return { Connect = function(_, fn) onTouch(self.Name, fn) end }
    end
    if k == "Parent" then return __partGet(self.__part, "InWorld") and workspace or nil end
    local v = __partGet(self.__part, k)
    if (k == "Position" or k == "Size") and v then return Vector3.new(v[1], v[2], v[3]) end
    return v
  end,
  __newindex = function(self, k, v)
    if k == "Parent" then __partSetParent(self.__part, v ~= nil)
    elseif k == "Position" or k == "Size" then __partSet(self.__part, k, { v.X, v.Y, v.Z })
    else __partSet(self.__part, k, v) end
  end,
}
wrapPart = function(id)
  if not id then return nil end
  local key = "p" .. id
  if not cache[key] then cache[key] = setmetatable({ __part = id }, partMeta) end
  return cache[key]
end

local function findPart(_, name) return __partFind and wrapPart(__partFind(name)) or nil end
workspace = setmetatable({ FindFirstChild = findPart }, { __index = findPart })

-- gotowy komponent ze skryptu: CreateGui("toast", { text = "Brawo!", theme = "neon" }, StarterGui)
function CreateGui(kind, opts, parent)
  opts = opts or {}
  local id = __uiComponent(kind, opts.theme or "glass", opts)
  if not id then error("nie ma komponentu GUI „" .. tostring(kind) .. "”") end
  local obj = wrapUi(id)
  obj.Parent = parent or StarterGui
  return obj
end

Instance = {}
function Instance.new(class, parent)
  local obj
  if class == "Part" then
    if not __partCreate then error("Instance.new(\\"Part\\") działa tylko w skryptach serwera gry 3D") end
    obj = wrapPart(__partCreate())
  else
    obj = wrapUi(__uiCreate(class))
  end
  if parent then obj.Parent = parent end
  return obj
end

-- gracz: nadal jest tekstem (stare skrypty działają), ale ma właściwości i metody jak obiekt
local walk, jump = {}, {}
local playerGet = {
  Name = function(p) return playerName(p) end,
  UserId = function(p) return getUserId and getUserId(p) or 0 end,
  Health = function(p) return getHealth(p) end,
  Score = function(p) return getScore(p) end,
  WalkSpeed = function(p) return walk[p] or 16 end,
  JumpPower = function(p) return jump[p] or 50 end,
  Position = function(p)
    local x, y, z = getPlayerPosition(p)
    return x and Vector3.new(x, y, z) or nil
  end,
  PlayerGui = function(p) return PlayerGui(p) end,
  Team = function(p) return getTeam(p) end,
}
local playerSet = {
  Health = function(p, v) setHealth(p, v) end,
  Score = function(p, v) setScore(p, v) end,
  WalkSpeed = function(p, v) walk[p] = v setSpeed(p, v) end,
  JumpPower = function(p, v) jump[p] = v setJump(p, v) end,
  Position = function(p, v) teleport(p, v.X, v.Y, v.Z) end,
  Team = function(p, v) setTeam(p, v) end,
}
local playerMethods = {
  Kick = function(p, reason) kick(p, reason) end,
  Kill = function(p) kill(p) end,
  TakeDamage = function(p, n) damage(p, n) end,
  Heal = function(p, n) heal(p, n) end,
  GiveTool = function(p, name, count) return giveTool(p, name, count) end,
  RemoveTool = function(p, name) removeTool(p, name) end,
  Tell = function(p, text) tell(p, text) end,
}
local textMeta = getmetatable("")
textMeta.__index = function(s, k)
  local f = string[k]
  if f ~= nil then return f end
  if playerMethods[k] then return playerMethods[k] end
  if playerGet[k] then return playerGet[k](s) end
  return nil
end
textMeta.__newindex = function(s, k, v)
  if not playerSet[k] then error("gracz nie ma właściwości do zmiany: " .. tostring(k), 2) end
  playerSet[k](s, v)
end

Players = {
  GetPlayers = function() return getPlayers() end,
  PlayerAdded = { Connect = function(_, fn) onPlayerJoin(fn) end },
  PlayerRemoving = { Connect = function(_, fn) onPlayerLeave(fn) end },
}
setmetatable(Players, { __index = function(_, k)
  if k == "LocalPlayer" and myName then return myName() end
  return nil
end })

-- require("NazwaSkryptu"): skrypt kończy się "return tabela"; wykonuje się raz, wynik jest zapamiętany
local modules, loading = {}, {}
function require(name)
  if modules[name] ~= nil then return modules[name] end
  if loading[name] then error("require: skrypty wymagają się nawzajem: " .. tostring(name)) end
  local chunk = __loadModule(name)
  loading[name] = true
  local ok, res = pcall(chunk)
  loading[name] = nil
  if not ok then error(res, 0) end
  if res == nil then res = true end
  modules[name] = res
  return res
end

__rbx = { partMethods = partMethods, partMeta = partMeta, playerGet = playerGet, playerSet = playerSet, playerMethods = playerMethods, signal = signal, wrapPart = wrapPart }
`;

/** dokłada obiekty do silnika Lua; wywołać przed uruchomieniem skryptów gry */
export function installObjects(engine: LuaEngine, o: ObjectOptions) {
  const { ui, parts } = o;
  const n = (v: LuaValue) => (typeof v === "number" ? v : 0);
  const s = (v: LuaValue) => String(v ?? "");
  engine.defineFunctions({
    __uiCreate: (cls) => ui.create(s(cls)),
    __uiGet: (id, prop) => (s(prop) === "ClassName" ? (ui.get(n(id))?.cls ?? null) : (ui.get(n(id))?.props[s(prop)] ?? null)),
    __uiSet: (id, prop, value) => ui.set(n(id), s(prop), value),
    __uiParent: (id) => {
      const p = ui.get(n(id))?.parent ?? 0;
      return p > 0 ? p : null;
    },
    __uiSetParent: (id, parent, owner) => ui.setParent(n(id), n(parent), typeof owner === "string" ? owner : undefined),
    __uiChildren: (id, owner) => ui.children(n(id), typeof owner === "string" ? owner : undefined),
    __uiDestroy: (id) => ui.destroy(n(id)),
    // komponent z guiComponents.ts jako zwykłe węzły ui (korzeń bez rodzica; skrypt ustawia Parent)
    __uiComponent: (kind, theme, opts) => {
      if (!COMPONENTS.some((c) => c.id === kind)) return null;
      const raw = (opts && typeof opts === "object" && !Array.isArray(opts) ? opts : {}) as Record<string, unknown>;
      const co: CompOpts = {};
      for (const k of ["text", "title", "message", "label", "icon", "variant", "kind", "price", "role", "name"] as const) if (typeof raw[k] === "string") (co as Record<string, unknown>)[k] = (raw[k] as string).slice(0, 200);
      if (typeof raw.value === "number" || typeof raw.value === "string" || typeof raw.value === "boolean") co.value = raw.value;
      if (typeof raw.max === "number") co.max = raw.max;
      if (Array.isArray(raw.options)) co.options = raw.options.map((x) => String(x).slice(0, 60)).slice(0, 12);
      const nodes = buildComponent(s(kind), s(theme), co);
      if (!nodes.length || nodes.length + ui.children(-1).length > MAX_UI_NODES) return null;
      const map = new Map<string, number>();
      for (const gn of nodes) {
        if (!(UI_CLASSES as readonly string[]).includes(gn.cls)) continue;
        const id = ui.create(gn.cls);
        map.set(gn.id, id);
        ui.set(id, "Name", gn.name);
        for (const [k, v] of Object.entries(gn.props)) ui.set(id, k, v);
        if (gn.parent && map.has(gn.parent)) ui.setParent(id, map.get(gn.parent)!);
      }
      return map.get(nodes[0].id) ?? null;
    },
  });
  if (parts)
    engine.defineFunctions({
      __partFind: (name) => parts.find(s(name)),
      __partGet: (id, prop) => parts.get(s(id), s(prop)) ?? null,
      __partSet: (id, prop, value) => parts.set(s(id), s(prop), value),
      __partCreate: (copyOf) => parts.create(typeof copyOf === "string" ? copyOf : undefined),
      __partSetParent: (id, inWorld) => parts.setParent(s(id), inWorld === true),
      __partDestroy: (id) => parts.destroy(s(id)),
      __partList: () => parts.list(),
      __csg: (base, others, negate) => parts.csg(s(base), Array.isArray(others) ? others.map(s) : [], negate === true),
    });
  const editor = o.editor;
  if (editor) {
    const opt = (v: LuaValue) => (typeof v === "string" ? v : null);
    engine.defineFunctions({
      __edGet: (gui, el, player, prop) => editor.get(s(gui), opt(el), opt(player), s(prop)) ?? null,
      __edSet: (gui, el, player, prop, value) => editor.set(s(gui), opt(el), opt(player), s(prop), value),
    });
    engine.defineMulti("__edFind", (gui, name, parent) => editor.find(opt(gui), s(name), opt(parent)) ?? [null]);
    engine.defineFunctions({ __edChildren: (gui, parent) => editor.children?.(s(gui), opt(parent)) ?? [] });
  }
  engine.defineModuleLoader(o.moduleSource);
  engine.defineFunctions({ __hasModule: (name) => o.moduleSource(s(name)) !== undefined });
  engine.runScript("obiekty", PRELUDE);
  engine.runScript("roblox", ROBLOX_PRELUDE);
}
