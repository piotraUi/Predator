// Lua nad drzewem obiektów (Studio 3D v2): proxy obiektów, zdarzenia, Tween, Raycast, ClickDetector, RemoteEvent, drużyny...
// Ładowane po preludiach objects.ts i roblox.ts przez installInstanceApi (instRuntime.ts) i nadpisuje:
// game, workspace, Instance.new, require, TweenService. Stare funkcje (setColor, onTouch...) zostają.
// Funkcje JS (__iXxx) są chowane w tabeli J, żeby skrypty gracza nie widziały ich w globalnych.
export const INST_PRELUDE = String.raw`
local J = {}
for _, n in ipairs({ "info", "get", "set", "setParent", "new", "destroy", "clone", "children", "desc", "find", "findClass", "anc", "isa", "full", "descOf",
  "attrGet", "attrSet", "attrs", "tags", "tagSet", "tagged", "service", "watch", "watchTag", "drain", "ray", "box", "radius", "touching", "path",
  "bounds", "shift", "pivot", "pt", "hasClass", "uiClasses", "expand", "clear", "moduleKey" }) do
  J[n] = _G["__i" .. n]
  _G["__i" .. n] = nil
end

local legacyGame, legacyNew, legacyRequire, legacySetTeam = game, Instance.new, require, setTeam
local yield = wait
local V = Vector3.new
local UI = {}
for _, c in ipairs(J.uiClasses()) do UI[c] = true end

local function clean(e)
  e = tostring(e):gsub("^__i%w+: ", "")
  return e
end
local function try(fn, ...)
  local ok, r1, r2, r3, r4, r5, r6 = pcall(fn, ...)
  if not ok then error(clean(r1), 3) end
  return r1, r2, r3, r4, r5, r6
end

-- ===== wartości =====
local ENUM_MAP = {
  PartType = { Ball = "sphere", Block = "box", Cylinder = "cylinder", Wedge = "wedge", CornerWedge = "cornerwedge" },
  Material = { Neon = "neon", Metal = "metal", DiamondPlate = "metal", CorrodedMetal = "metal", Foil = "metal", Glass = "glass", ForceField = "glass", Ice = "glass" },
}
local function enumToken(v)
  if type(v) == "table" and v.Name then
    local map = v.EnumType and ENUM_MAP[v.EnumType]
    if map then return map[v.Name] or (v.EnumType == "Material" and "plastic") or string.lower(v.Name) end
    return string.lower(v.Name)
  end
  return v
end

local wrap
local function toJson(t, v)
  if t == "vec3" then
    if type(v) == "table" then return { v.X or v[1] or 0, v.Y or v[2] or 0, v.Z or v[3] or 0 } end
    return v
  elseif t == "vec2" then
    if type(v) == "table" then return { v.X or v[1] or 0, v.Y or v[2] or 0 } end
    return v
  elseif t == "ref" then
    if v == nil then return "" end
    if type(v) == "table" and rawget(v, "__id") then return rawget(v, "__id") end
    return tostring(v)
  elseif t == "color" then
    if type(v) == "table" and v.Color then return v.Color end
    return v
  elseif t == "enum" then
    return enumToken(v)
  end
  return v
end
local function fromJson(t, v)
  if v == nil then return nil end
  if t == "vec3" then
    if type(v) == "table" and #v == 3 then return V(v[1], v[2], v[3]) end
    return V()
  elseif t == "vec2" then
    return Vector2.new(v[1] or 0, v[2] or 0)
  elseif t == "ref" then
    if v == "" then return nil end
    return wrap(v)
  elseif t == "udim2" then
    if type(v) == "table" and v.X then return UDim2.new(v.X.Scale or 0, v.X.Offset or 0, v.Y.Scale or 0, v.Y.Offset or 0) end
  end
  return v
end
local ptCache = {}
local function ptype(cls, name)
  local t = ptCache[cls]
  if not t then t = {} ptCache[cls] = t end
  local r = t[name]
  if r == nil then r = J.pt(cls, name) or false t[name] = r end
  return r
end
local isaCache = {}
local function isa(cls, other)
  local t = isaCache[cls]
  if not t then t = {} isaCache[cls] = t end
  local r = t[other]
  if r == nil then r = J.isa(cls, other) and true or false t[other] = r end
  return r
end

-- ===== zdarzenia =====
local sigs = {}
local HOOKS = {}
local function makeSignal()
  local list = {}
  local s = {}
  function s.Connect(_, fn)
    if type(fn) ~= "function" then error("Connect: podaj funkcję", 2) end
    local entry = { fn = fn }
    list[#list + 1] = entry
    local c = { Connected = true }
    function c.Disconnect(self)
      self.Connected = false
      for i, e in ipairs(list) do if e == entry then table.remove(list, i) break end end
    end
    c.disconnect = c.Disconnect
    return c
  end
  s.connect = s.Connect
  function s.Once(self, fn)
    local c
    c = self:Connect(function(...) c:Disconnect() fn(...) end)
    return c
  end
  function s.Wait(self)
    local done, a, b, c = false
    self:Once(function(x, y, z) done, a, b, c = true, x, y, z end)
    while not done and coroutine.isyieldable() do yield(0.03) end
    return a, b, c
  end
  function s.Fire(_, ...)
    for _, e in ipairs({ table.unpack(list) }) do spawn(e.fn, ...) end
  end
  return s
end
local function getSignal(id, event)
  local per = sigs[id]
  if not per then per = {} sigs[id] = per end
  local s = per[event]
  if not s then
    s = makeSignal()
    per[event] = s
    J.watch(id, event)
    local hook = HOOKS[event]
    if hook then hook(id, s) end
  end
  return s
end
local function fire(id, event, ...)
  local per = sigs[id]
  local s = per and per[event]
  if s then s:Fire(...) end
end

-- ===== proxy obiektów =====
local cache = setmetatable({}, { __mode = "v" })
local imeta = {}
local common, groups = {}, {}
wrap = function(id, cls, name)
  if id == nil or id == "" then return nil end
  local p = cache[id]
  if p then return p end
  if not cls then cls = J.info(id) end
  if not cls then return nil end
  p = setmetatable({ __id = id, __cls = cls, __type = "Instance", __name = name }, imeta)
  cache[id] = p
  return p
end
local function idOf(o, what)
  if type(o) ~= "table" or not rawget(o, "__id") then error((what or "argument") .. ": oczekiwano obiektu", 3) end
  return rawget(o, "__id")
end
local function list(ids)
  local out = {}
  for i, id in ipairs(ids or {}) do out[i] = wrap(id) end
  return out
end

function common.Destroy(self) J.destroy(rawget(self, "__id")) end
function common.Clone(self) return wrap(try(J.clone, rawget(self, "__id"))) end
function common.ClearAllChildren(self) J.clear(rawget(self, "__id")) end
function common.GetChildren(self) return list(J.children(rawget(self, "__id"))) end
function common.GetDescendants(self) return list(J.desc(rawget(self, "__id"))) end
function common.FindFirstChild(self, name, rec) return wrap(J.find(rawget(self, "__id"), tostring(name), rec == true)) end
function common.FindFirstChildOfClass(self, cls) return wrap(J.findClass(rawget(self, "__id"), tostring(cls), false, true)) end
function common.FindFirstChildWhichIsA(self, cls, rec) return wrap(J.findClass(rawget(self, "__id"), tostring(cls), rec == true, false)) end
function common.GetChildrenOfClass(self, cls)
  local out = {}
  for _, c in ipairs(common.GetChildren(self)) do if c.ClassName == cls then out[#out + 1] = c end end
  return out
end
function common.FindFirstAncestor(self, name) return wrap(J.anc(rawget(self, "__id"), "name", tostring(name))) end
function common.FindFirstAncestorOfClass(self, cls) return wrap(J.anc(rawget(self, "__id"), "class", tostring(cls))) end
function common.FindFirstAncestorWhichIsA(self, cls) return wrap(J.anc(rawget(self, "__id"), "isa", tostring(cls))) end
function common.WaitForChild(self, name, timeout)
  local id = rawget(self, "__id")
  local t = time()
  local found = J.find(id, tostring(name), false)
  while not found and coroutine.isyieldable() and time() - t < (timeout or 5) do
    yield(0.05)
    found = J.find(id, tostring(name), false)
  end
  return wrap(found)
end
function common.IsA(self, cls) return cls == "Instance" or isa(rawget(self, "__cls"), tostring(cls)) end
function common.IsDescendantOf(self, other) return J.descOf(rawget(self, "__id"), idOf(other, "IsDescendantOf")) end
function common.IsAncestorOf(self, other) return J.descOf(idOf(other, "IsAncestorOf"), rawget(self, "__id")) end
function common.GetFullName(self) return J.full(rawget(self, "__id")) end
function common.GetAttribute(self, name) return J.attrGet(rawget(self, "__id"), tostring(name)) end
function common.SetAttribute(self, name, value) try(J.attrSet, rawget(self, "__id"), tostring(name), value) end
function common.GetAttributes(self) return J.attrs(rawget(self, "__id")) end
function common.GetAttributeChangedSignal(self, name) return getSignal(rawget(self, "__id"), "attr:" .. tostring(name)) end
function common.GetPropertyChangedSignal(self, prop) return getSignal(rawget(self, "__id"), "prop:" .. tostring(prop)) end
function common.AddTag(self, tag) try(J.tagSet, rawget(self, "__id"), tostring(tag), true) end
function common.RemoveTag(self, tag) try(J.tagSet, rawget(self, "__id"), tostring(tag), false) end
function common.HasTag(self, tag)
  for _, t in ipairs(J.tags(rawget(self, "__id"))) do if t == tag then return true end end
  return false
end
function common.GetTags(self) return J.tags(rawget(self, "__id")) end

-- zdarzenia: [nazwa] = funkcja sprawdzająca klasę (nil = każda)
local EVENTS = {
  Changed = true, ChildAdded = true, ChildRemoved = true, DescendantAdded = true, DescendantRemoving = true, AncestryChanged = true, Destroying = true, AttributeChanged = true,
  Touched = "BasePart", TouchEnded = "BasePart", MouseClick = { "ClickDetector", "ProximityPrompt" }, Activated = "ClickDetector", Triggered = "ProximityPrompt",
  OnServerEvent = "RemoteEvent", OnClientEvent = "RemoteEvent", Event = "BindableEvent", PlayerAdded = "Team", PlayerRemoved = "Team",
}
local function eventApplies(cls, name)
  local need = EVENTS[name]
  if need == nil then return false end
  if need == true then return true end
  if type(need) == "table" then
    for _, c in ipairs(need) do if isa(cls, c) then return true end end
    return false
  end
  return isa(cls, need)
end

-- ===== klocki: CFrame i inne =====
local PART_IGNORED = { CanTouch = true, CanQuery = true, CastShadow = true, Massless = true, Locked = true, Reflectance = 0, TopSurface = true, BottomSurface = true, CollisionGroup = true, CollisionGroupId = true }
local ignored = setmetatable({}, { __mode = "k" })
local function partCFrame(self)
  local id = rawget(self, "__id")
  local pos, rot = J.get(id, "Position"), J.get(id, "Rotation")
  return CFrame.new(V(pos[1], pos[2], pos[3])) * CFrame.Angles(math.rad(rot[1]), math.rad(rot[2]), math.rad(rot[3]))
end
local function setPartCFrame(self, cf)
  local id = rawget(self, "__id")
  J.set(id, "Position", { cf.Position.X, cf.Position.Y, cf.Position.Z })
  J.set(id, "Rotation", { math.deg(cf.__rx or 0), math.deg(cf.__yaw or 0), math.deg(cf.__rz or 0) })
end

local gm = {}
groups.BasePart = gm
function gm.GetPivot(self) return partCFrame(self) end
function gm.PivotTo(self, cf) setPartCFrame(self, cf) end
function gm.MoveTo(self, p) J.set(rawget(self, "__id"), "Position", { p.X, p.Y, p.Z }) end
function gm.GetTouchingParts(self) return list(J.touching(rawget(self, "__id"))) end
function gm.ApplyImpulse(self, v) if __physics then __physics(rawget(self, "__id"), "impulse", v.X, v.Y, v.Z) end end
function gm.GetMass(self) return self.Mass end
function gm.SetNetworkOwner() end
function gm.GetNetworkOwner() return nil end
function gm.UnionAsync() error("UnionAsync: w nowym Studiu jeszcze niedostępne (użyj narzędzia Unia w Studiu)", 2) end
gm.SubtractAsync = gm.UnionAsync

local mm = {}
groups.Model = mm
local function boundsOf(self)
  local b = { J.bounds(rawget(self, "__id")) }
  if b[1] == nil then return V(), V() end
  return V(b[1], b[2], b[3]), V(b[4], b[5], b[6])
end
function mm.GetPivot(self) local c = boundsOf(self) return CFrame.new(c) end
function mm.GetBoundingBox(self) local c, s = boundsOf(self) return CFrame.new(c), s end
function mm.GetExtentsSize(self) local _, s = boundsOf(self) return s end
function mm.PivotTo(self, cf)
  local c = boundsOf(self)
  local rx, ry, rz = math.deg(cf.__rx or 0), math.deg(cf.__yaw or 0), math.deg(cf.__rz or 0)
  if rx == 0 and ry == 0 and rz == 0 then
    J.shift(rawget(self, "__id"), cf.Position.X - c.X, cf.Position.Y - c.Y, cf.Position.Z - c.Z)
  else
    -- obrót wokół środka modelu (kąty jak w CFrame.Angles), potem przesunięcie środka do cf.Position
    J.pivot(rawget(self, "__id"), cf.Position.X, cf.Position.Y, cf.Position.Z, rx, ry, rz)
  end
end
function mm.MoveTo(self, p)
  local c = boundsOf(self)
  J.shift(rawget(self, "__id"), p.X - c.X, p.Y - c.Y, p.Z - c.Z)
end

-- ===== promień i zapytania o obszar =====
local function filterOf(params)
  local ids, only, respect = {}, false, false
  if params then
    for _, item in ipairs(params.FilterDescendantsInstances or {}) do
      if type(item) == "string" then ids[#ids + 1] = item
      elseif type(item) == "table" and rawget(item, "__id") then ids[#ids + 1] = rawget(item, "__id") end
    end
    ids = J.expand(ids)
    only = params.FilterType == Enum.RaycastFilterType.Include or params.FilterType == Enum.RaycastFilterType.Whitelist
    respect = params.RespectCanCollide == true
  end
  return ids, only, respect
end
local function rayHit(r)
  if not r then return nil end
  local hit
  if r[2] then
    local pid = r[1]
    hit = setmetatable({ __type = "Instance" }, { __index = function(_, k) if k == "Parent" then return pid elseif k == "Name" then return "HumanoidRootPart" end end })
  else hit = wrap(r[1]) end
  return { Instance = hit, Distance = r[3], Position = V(r[4], r[5], r[6]), Normal = V(r[7], r[8], r[9]), Material = Enum.Material.Plastic }
end
local wm = {}
groups.Workspace = wm
function wm.Raycast(_, origin, direction, params)
  local ids, only, respect = filterOf(params)
  local r
  if __raycast then r = __raycast(origin.X, origin.Y, origin.Z, direction.X, direction.Y, direction.Z, ids, only)
  else r = J.ray(origin.X, origin.Y, origin.Z, direction.X, direction.Y, direction.Z, ids, only, respect) end
  return rayHit(r)
end
function wm.FindPartOnRay(self, origin, direction)
  local r = wm.Raycast(self, origin, direction)
  if not r then return nil, origin + direction end
  return r.Instance, r.Position, r.Normal
end
function wm.GetPartBoundsInBox(_, cf, size, params)
  local ids, only, respect = filterOf(params)
  return list(J.box(cf.Position.X, cf.Position.Y, cf.Position.Z, math.deg(cf.__rx or 0), math.deg(cf.__yaw or 0), math.deg(cf.__rz or 0), size.X, size.Y, size.Z, ids, only, respect))
end
function wm.GetPartBoundsInRadius(_, pos, radius, params)
  local ids, only, respect = filterOf(params)
  return list(J.radius(pos.X, pos.Y, pos.Z, radius, ids, only, respect))
end
function wm.GetPartsInPart(_, part, params)
  local ids, only = filterOf(params)
  local set = {}
  for _, id in ipairs(ids) do set[id] = true end
  local out = {}
  for _, p in ipairs(list(J.touching(idOf(part, "GetPartsInPart")))) do
    if (set[rawget(p, "__id")] == true) == only then out[#out + 1] = p end
  end
  return out
end

-- ===== ClickDetector, ProximityPrompt, Touched: zdarzenia z gry =====
-- Jedna droga: gra woła rt.touched / rt.clicked (po id obiektu). Stare onTouch / onPartClick działają osobno i nie zasilają tych sygnałów.

-- ===== sieć: RemoteEvent / RemoteFunction (po nazwie, jak stare fireClient / onClientEvent) =====
local isClient = fireServer ~= nil
local rate = {}
local function netHook(event)
  return function(id)
    local name = (select(2, J.info(id)))
    local handler = function(...) fire(id, event, ...) end
    if event == "OnServerEvent" then
      handler = function(player, ...)
        local key = tostring(player) .. "|" .. name
        local w = rate[key]
        local now = time()
        if not w or now - w.t >= 1 then w = { t = now, n = 0 } rate[key] = w end
        w.n = w.n + 1
        if w.n > 60 then
          if w.n == 61 then warn("RemoteEvent „" .. name .. "”: za dużo zdarzeń od jednego gracza (maks. 60 na sekundę)") end
          return
        end
        fire(id, event, player, ...)
      end
      onClientEvent(name, handler)
    else
      onServerEvent(name, handler)
    end
  end
end
HOOKS.OnServerEvent = netHook("OnServerEvent")
HOOKS.OnClientEvent = netHook("OnClientEvent")

local rem = {}
groups.RemoteEvent = rem
function rem.FireServer(self, ...)
  if not fireServer then error("FireServer działa tylko w skrypcie gracza (LocalScript)", 2) end
  fireServer(self.Name, ...)
end
function rem.FireClient(self, player, ...)
  if fireServer then error("FireClient działa tylko w skrypcie serwera", 2) end
  fireClient(player, self.Name, ...)
end
function rem.FireAllClients(self, ...)
  if fireServer then error("FireAllClients działa tylko w skrypcie serwera", 2) end
  for _, p in ipairs(getPlayers()) do fireClient(p, self.Name, ...) end
end

local rfCounter = 0
local rfReply = {}
local rfHandlers = {}
local rfHooked = {}
local function ensureReplyListener(key)
  if rfHooked[key] then return end
  rfHooked[key] = true
  local function got(a, b, c, d)
    -- klient: (req, ok, wynik); serwer: (player, req, ok, wynik)
    if isClient then rfReply[a] = { ok = b, value = c } else rfReply[b] = { ok = c, value = d } end
  end
  if isClient then onServerEvent(key, got) else onClientEvent(key, got) end
end
local function awaitReply(req)
  local t = time()
  while not rfReply[req] and time() - t < 10 do
    if not coroutine.isyieldable() then error("Invoke: wywołuj z funkcji, która może czekać (spawn / zdarzenie)", 3) end
    yield(0.03)
  end
  local r = rfReply[req]
  rfReply[req] = nil
  if not r then error("Invoke: brak odpowiedzi (10 s)", 3) end
  if not r.ok then error(tostring(r.value), 3) end
  return r.value
end
local rf = {}
groups.RemoteFunction = rf
function rf.InvokeServer(self, ...)
  if not fireServer then error("InvokeServer działa tylko w skrypcie gracza", 2) end
  local name = self.Name
  rfCounter = rfCounter + 1
  local req = (myName and myName() or "c") .. "#" .. rfCounter
  ensureReplyListener("\1rfr:" .. name)
  fireServer("\1rf:" .. name, req, ...)
  return awaitReply(req)
end
function rf.InvokeClient(self, player, ...)
  if fireServer then error("InvokeClient działa tylko w skrypcie serwera", 2) end
  local name = self.Name
  rfCounter = rfCounter + 1
  local req = "s#" .. rfCounter
  ensureReplyListener("\1rfcr:" .. name)
  fireClient(player, "\1rfc:" .. name, req, ...)
  return awaitReply(req)
end
local function installInvoke(self, side, fn)
  local id, name = rawget(self, "__id"), self.Name
  rfHandlers[id .. side] = fn
  local key = id .. side .. "hook"
  if rfHooked[key] then return end
  rfHooked[key] = true
  if side == "server" then
    onClientEvent("\1rf:" .. name, function(player, req, ...)
      local h = rfHandlers[id .. "server"]
      local ok, res = pcall(h or function() error("brak OnServerInvoke") end, player, ...)
      fireClient(player, "\1rfr:" .. name, req, ok, ok and res or tostring(res))
    end)
  else
    onServerEvent("\1rfc:" .. name, function(req, ...)
      local h = rfHandlers[id .. "client"]
      local ok, res = pcall(h or function() error("brak OnClientInvoke") end, ...)
      fireServer("\1rfcr:" .. name, req, ok, ok and res or tostring(res))
    end)
  end
end

local bind = {}
groups.BindableEvent = bind
function bind.Fire(self, ...) fire(rawget(self, "__id"), "Event", ...) end
local bf = {}
groups.BindableFunction = bf
function bf.Invoke(self, ...)
  local h = rfHandlers[rawget(self, "__id") .. "bind"]
  if not h then error("Invoke: brak OnInvoke", 2) end
  return h(...)
end

-- ===== drużyny =====
local function teamByName(name)
  local teams = wrap(J.service("Teams"))
  if not teams or name == nil then return nil end
  return teams:FindFirstChild(name)
end
local tm = {}
groups.Team = tm
function tm.GetPlayers(self) return teamPlayers(self.Name) end
local tsvc = {}
groups.Teams = tsvc
function tsvc.GetTeams(self)
  local out = {}
  for _, c in ipairs(self:GetChildren()) do if c.ClassName == "Team" then out[#out + 1] = c end end
  return out
end
function tsvc.GetTeamFromPlayer(_, player) return teamByName(getTeam(player)) end
function tsvc.SetTeam(_, player, team) setTeam(player, team) end
function setTeam(p, team)
  if type(team) == "table" then team = team.Name end
  local old = getTeam(p)
  legacySetTeam(p, team)
  if old ~= team then
    local o, n = teamByName(old), teamByName(team)
    if o then fire(rawget(o, "__id"), "PlayerRemoved", p) end
    if n then fire(rawget(n, "__id"), "PlayerAdded", p) end
  end
end
onPlayerJoin(function(p)
  if getTeam(p) then return end
  local best, bestN
  local teams = wrap(J.service("Teams"))
  for _, t in ipairs(teams and tsvc.GetTeams(teams) or {}) do
    if t.AutoAssignable then
      local n = teamCount(t.Name)
      if not best or n < bestN then best, bestN = t, n end
    end
  end
  if best then setTeam(p, best) end
end)

-- ===== DataModel =====
local dm = {}
groups.DataModel = dm
local LEGACY_FIRST = { Players = true, StarterGui = true }
local services = {}
local function getService(_, name)
  name = tostring(name)
  if services[name] then return services[name] end
  if not LEGACY_FIRST[name] then
    local id = J.service(name)
    if id then return wrap(id) end
  end
  return legacyGame:GetService(name)
end
dm.GetService = getService
function dm.FindService(_, name)
  local ok, s = pcall(getService, nil, name)
  return ok and s or nil
end
function dm.IsLoaded() return true end

-- ===== __index / __newindex =====
imeta.__index = function(self, k)
  local id, cls = rawget(self, "__id"), rawget(self, "__cls")
  if k == "ClassName" then return cls end
  if k == "Name" then
    local n = select(2, J.info(id))
    if n then rawset(self, "__name", n) return n end
    return rawget(self, "__name")
  end
  if k == "Parent" then
    local _, _, p = J.info(id)
    return p and wrap(p) or nil
  end
  if k == "Part0" and isa(cls, "Constraint") then
    local _, _, p = J.info(id)
    local par = p and wrap(p) or nil
    if par and isa(rawget(par, "__cls"), "BasePart") then return par end
    return part0[self]
  end
  local m = common[k]
  if m then return m end
  if EVENTS[k] ~= nil and eventApplies(cls, k) then
    if k == "OnServerEvent" or k == "OnClientEvent" then return getSignal(id, k) end
    return getSignal(id, k)
  end
  for g, methods in pairs(groups) do
    if methods[k] and isa(cls, g) then return methods[k] end
  end
  if cls == "DataModel" and LEGACY_FIRST[k] then return legacyGame[k] end
  if (k == "OnServerInvoke" or k == "OnClientInvoke") and cls == "RemoteFunction" then return rfHandlers[id .. (k == "OnServerInvoke" and "server" or "client")] end
  if k == "OnInvoke" and cls == "BindableFunction" then return rfHandlers[id .. "bind"] end
  if isa(cls, "BasePart") then
    if k == "CFrame" then return partCFrame(self) end
    if k == "Orientation" then local r = J.get(id, "Rotation") return V(r[1], r[2], r[3]) end
    if k == "Velocity" or k == "AssemblyLinearVelocity" then
      local v = __physics and __physics(id, "read") or { 0, 0, 0 }
      return V(v[1], v[2], v[3])
    end
    if k == "Mass" or k == "AssemblyMass" then return __physics and __physics(id, "mass") or 0 end
    local ig = PART_IGNORED[k]
    if ig ~= nil then
      local t = ignored[self]
      if t and t[k] ~= nil then return t[k] end
      return ig
    end
  end
  if k == "Disabled" and isa(cls, "LuaSourceContainer") then return J.get(id, "Enabled") == false end
  local t = ptype(cls, k)
  if t then return fromJson(t, J.get(id, k)) end
  return wrap(J.find(id, tostring(k), false))
end
local part0 = setmetatable({}, { __mode = "k" })
imeta.__newindex = function(self, k, v)
  local id, cls = rawget(self, "__id"), rawget(self, "__cls")
  -- połączenia (Weld, Hinge...): Part0 = pierwszy koniec = rodzic połączenia; Part1 to zwykła właściwość
  if k == "Part0" and isa(cls, "Constraint") then
    if v ~= nil and (type(v) ~= "table" or not isa(rawget(v, "__cls") or "", "BasePart")) then error("Part0: oczekiwano klocka (albo nil)", 2) end
    part0[self] = v
    if v ~= nil then try(J.setParent, id, rawget(v, "__id")) end
    return
  end
  if k == "Parent" then
    local pid
    if v ~= nil then
      if type(v) ~= "table" or not rawget(v, "__id") then error("Parent: oczekiwano obiektu (albo nil)", 2) end
      if type(rawget(v, "__id")) ~= "string" then error("Parent: ten obiekt (GUI ze starego systemu) nie przyjmuje obiektów drzewa", 2) end
      -- weld.Parent = workspace po ustawieniu Part0: połączenie i tak ląduje w Part0
      if part0[self] ~= nil and isa(cls, "Constraint") and not isa(rawget(v, "__cls") or "", "BasePart") then v = part0[self] end
      pid = rawget(v, "__id")
    end
    try(J.setParent, id, pid)
    return
  end
  if k == "OnServerInvoke" or k == "OnClientInvoke" then installInvoke(self, k == "OnServerInvoke" and "server" or "client", v) return end
  if k == "OnInvoke" and cls == "BindableFunction" then rfHandlers[id .. "bind"] = v return end
  if isa(cls, "BasePart") then
    if k == "CFrame" then try(setPartCFrame, self, v) return end
    if k == "Orientation" then try(J.set, id, "Rotation", { v.X, v.Y, v.Z }) return end
    if k == "Velocity" or k == "AssemblyLinearVelocity" then if __physics then __physics(id, "velocity", v.X, v.Y, v.Z) end return end
    if k == "AssemblyAngularVelocity" or k == "RotVelocity" then if __physics then __physics(id, "spin", v.X, v.Y, v.Z) end return end
    if k == "BrickColor" then try(J.set, id, "Color", v.Color) return end
    if PART_IGNORED[k] ~= nil then
      local t = ignored[self]
      if not t then t = {} ignored[self] = t end
      t[k] = v
      return
    end
  end
  if k == "Disabled" and isa(cls, "LuaSourceContainer") then try(J.set, id, "Enabled", not v) return end
  local t = ptype(cls, k)
  if not t then error("„" .. tostring(k) .. "” nie jest właściwością obiektu " .. cls .. " (" .. tostring(self.Name) .. ")", 2) end
  try(J.set, id, k, toJson(t, v))
end
imeta.__tostring = function(self) return tostring(self.Name) end
imeta.__eq = nil

-- ===== korzenie =====
game = wrap("game")
Game = game
workspace = wrap("Workspace")
Workspace = workspace
function __iScript(id) return wrap(id) end

function Instance.new(class, parent)
  class = tostring(class)
  if UI[class] then return legacyNew(class, parent) end
  local map = { IntValue = "NumberValue", MeshPart = "Part", WedgePart = "Part", TrussPart = "Part", WeldConstraint = "Weld", Configuration = "Folder" }
  local c = map[class] or class
  if not J.hasClass(c) then return legacyNew(class, parent) end
  local obj = wrap(try(J.new, c))
  if class == "WedgePart" then obj.Shape = "wedge" elseif class == "TrussPart" then obj.Shape = "truss" end
  if parent ~= nil then obj.Parent = parent end
  return obj
end

function require(m)
  if type(m) == "table" and rawget(m, "__id") then
    if not isa(rawget(m, "__cls"), "LuaSourceContainer") then error("require: to nie jest ModuleScript (" .. tostring(rawget(m, "__cls")) .. ")", 2) end
    return legacyRequire("~" .. rawget(m, "__id"))
  end
  if type(m) == "string" then
    local key = J.moduleKey(m)
    if key then return legacyRequire(key) end
  end
  return legacyRequire(m)
end

-- ===== CollectionService =====
local tagSigs = {}
local function tagSignal(tag, which)
  local key = tag .. "|" .. which
  local s = tagSigs[key]
  if not s then
    s = makeSignal()
    tagSigs[key] = s
    J.watchTag(tag)
  end
  return s
end
services.CollectionService = {
  AddTag = function(_, o, tag) o:AddTag(tag) end,
  RemoveTag = function(_, o, tag) o:RemoveTag(tag) end,
  HasTag = function(_, o, tag) return o:HasTag(tag) end,
  GetTags = function(_, o) return o:GetTags() end,
  GetTagged = function(_, tag) return list(J.tagged(tostring(tag))) end,
  GetInstanceAddedSignal = function(_, tag) return tagSignal(tostring(tag), "added") end,
  GetInstanceRemovedSignal = function(_, tag) return tagSignal(tostring(tag), "removed") end,
}

-- ===== PathfindingService =====
services.PathfindingService = { CreatePath = function()
  local path = { Status = Enum.PathStatus.NoPath }
  local points = {}
  function path.ComputeAsync(self, a, b)
    local r
    if __path then r = __path(a.X, a.Y, a.Z, b.X, b.Y, b.Z) else r = J.path(a.X, a.Y, a.Z, b.X, b.Y, b.Z) end
    points = {}
    for _, p in ipairs(r or {}) do points[#points + 1] = { Position = V(p[1], p[2], p[3]), Action = Enum.PathWaypointAction.Walk } end
    self.Status = r and Enum.PathStatus.Success or Enum.PathStatus.NoPath
  end
  function path.GetWaypoints() return points end
  return path
end }

-- ===== TweenService: dowolna właściwość =====
local PI = math.pi
local EASE = {
  Linear = function(t) return t end,
  Sine = function(t) return 1 - math.cos(t * PI / 2) end,
  Quad = function(t) return t * t end,
  Cubic = function(t) return t ^ 3 end,
  Quart = function(t) return t ^ 4 end,
  Quint = function(t) return t ^ 5 end,
  Exponential = function(t) return t == 0 and 0 or 2 ^ (10 * t - 10) end,
  Circular = function(t) return 1 - math.sqrt(1 - t * t) end,
  Back = function(t) local c1 = 1.70158 return (c1 + 1) * t ^ 3 - c1 * t * t end,
  Elastic = function(t)
    if t == 0 or t == 1 then return t end
    return -(2 ^ (10 * t - 10)) * math.sin((t * 10 - 10.75) * (2 * PI) / 3)
  end,
}
EASE.Bounce = function(t)
  local function out(x)
    local n1, d1 = 7.5625, 2.75
    if x < 1 / d1 then return n1 * x * x
    elseif x < 2 / d1 then x = x - 1.5 / d1 return n1 * x * x + 0.75
    elseif x < 2.5 / d1 then x = x - 2.25 / d1 return n1 * x * x + 0.9375 end
    x = x - 2.625 / d1
    return n1 * x * x + 0.984375
  end
  return 1 - out(1 - t)
end
local function easing(info)
  local style = info.EasingStyle and info.EasingStyle.Name or "Quad"
  local dir = info.EasingDirection and info.EasingDirection.Name or "Out"
  local base = EASE[style] or EASE.Quad
  if dir == "In" then return base end
  if dir == "Out" then return function(t) return 1 - base(1 - t) end end
  return function(t)
    if t < 0.5 then return base(t * 2) / 2 end
    return 1 - base(2 - 2 * t) / 2
  end
end
local vmt = getmetatable(V())
local function color(h) return tonumber(h:sub(2, 3), 16), tonumber(h:sub(4, 5), 16), tonumber(h:sub(6, 7), 16) end
local function mix(a, b, t)
  if type(a) == "number" and type(b) == "number" then return a + (b - a) * t end
  if type(a) == "string" and type(b) == "string" and a:sub(1, 1) == "#" and b:sub(1, 1) == "#" then
    local ar, ag, ab = color(a)
    local br, bg, bb = color(b)
    return Color3.fromRGB(ar + (br - ar) * t, ag + (bg - ag) * t, ab + (bb - ab) * t)
  end
  if type(a) == "table" and type(b) == "table" then
    if getmetatable(a) == vmt then return a:Lerp(b, t) end
    if a.__type == "CFrame" then return a:Lerp(b, t) end
    if a.X and type(a.X) == "table" and a.X.Scale then
      return UDim2.new(mix(a.X.Scale, b.X.Scale, t), mix(a.X.Offset, b.X.Offset, t), mix(a.Y.Scale, b.Y.Scale, t), mix(a.Y.Offset, b.Y.Offset, t))
    end
  end
  if t >= 1 then return b end
  return a
end
local activeTweens = {}
local TweenService = {}
function TweenService.Create(_, obj, info, goals)
  if type(obj) ~= "table" or not rawget(obj, "__id") then error("TweenService:Create: podaj obiekt", 2) end
  info = info or TweenInfo.new()
  local tween = { PlaybackState = Enum.PlaybackState.Begin, Instance = obj, TweenInfo = info }
  local completed = makeSignal()
  tween.Completed = completed
  local ease = easing(info)
  local from, started, pausedAt, pass, loops = nil, 0, nil, 1, 0
  local function apply(t)
    local at = ease(t)
    for k, v in pairs(goals) do obj[k] = mix(from[k], v, at) end
  end
  local function finish(state)
    activeTweens[tween] = nil
    tween.PlaybackState = state
    completed:Fire(state)
  end
  function tween.Play(self)
    if self.PlaybackState == Enum.PlaybackState.Playing then return end
    if self.PlaybackState == Enum.PlaybackState.Paused and pausedAt then
      started = started + (time() - pausedAt)
      pausedAt = nil
    else
      from = {}
      for k in pairs(goals) do
        local cur = obj[k]
        if cur == nil then error("TweenService: obiekt nie ma właściwości „" .. tostring(k) .. "”", 2) end
        from[k] = cur
      end
      started, pass, loops = time() + (info.DelayTime or 0), 1, 0
    end
    self.PlaybackState = Enum.PlaybackState.Playing
    activeTweens[self] = function(now)
      if now < started then return end
      local dur = math.max(info.Time or 1, 0.0001)
      local t = (now - started) / dur
      if t >= 1 then
        apply(pass == 1 and 1 or 0)
        loops = loops + 1
        local total = (info.RepeatCount or 0) < 0 and math.huge or (info.RepeatCount or 0) + 1
        if loops >= total then return finish(Enum.PlaybackState.Completed) end
        if info.Reverses then pass = 3 - pass end
        started = now
        return
      end
      apply(pass == 1 and t or 1 - t)
    end
  end
  function tween.Pause(self)
    if self.PlaybackState ~= Enum.PlaybackState.Playing then return end
    activeTweens[self] = nil
    pausedAt = time()
    self.PlaybackState = Enum.PlaybackState.Paused
  end
  function tween.Cancel(self)
    if self.PlaybackState == Enum.PlaybackState.Playing or self.PlaybackState == Enum.PlaybackState.Paused then finish(Enum.PlaybackState.Cancelled) end
  end
  return tween
end
services.TweenService = TweenService

-- ===== pompa: zdarzenia z JS + animacje (raz na tyk silnika) =====
local function dispatch(ev)
  local kind, id, a, b, c = ev[1], ev[2], ev[3], ev[4], ev[5]
  if kind == "prop" then
    local cls = J.info(id)
    if cls and a == "Value" and cls:match("Value$") then fire(id, "Changed", fromJson(ptype(cls, "Value"), c)) else fire(id, "Changed", a) end
    fire(id, "prop:" .. tostring(a))
  elseif kind == "attr" then fire(id, "AttributeChanged", a) fire(id, "attr:" .. tostring(a))
  elseif kind == "childAdded" then fire(id, "ChildAdded", wrap(a, b))
  elseif kind == "childRemoved" then fire(id, "ChildRemoved", wrap(a, b, c))
  elseif kind == "descAdded" then fire(id, "DescendantAdded", wrap(a, b))
  elseif kind == "descRemoving" then fire(id, "DescendantRemoving", wrap(a, b, c))
  elseif kind == "ancestry" then fire(id, "AncestryChanged", wrap(id), a and wrap(a) or nil)
  elseif kind == "destroying" then fire(id, "Destroying")
  elseif kind == "gone" then sigs[id] = nil
  elseif kind == "touched" then fire(id, "Touched", a)
  elseif kind == "touchEnded" then fire(id, "TouchEnded", a)
  elseif kind == "click" then
    local cls = J.info(id)
    if cls == "ProximityPrompt" then fire(id, "Triggered", a) fire(id, "MouseClick", a)
    elseif cls == "ClickDetector" then fire(id, "MouseClick", a) fire(id, "Activated", a) end
  elseif kind == "tagAdded" then
    local s = tagSigs[id .. "|added"]
    if s then s:Fire(wrap(a, b)) end
  elseif kind == "tagRemoved" then
    local s = tagSigs[id .. "|removed"]
    if s then s:Fire(wrap(a, b)) end
  end
end
spawn(function()
  while true do
    yield(0)
    local evs = J.drain()
    for _, ev in ipairs(evs or {}) do dispatch(ev) end
    local now = time()
    local steps = {}
    for t, step in pairs(activeTweens) do steps[#steps + 1] = { t, step } end
    for _, e in ipairs(steps) do if activeTweens[e[1]] == e[2] then e[2](now) end end
  end
end)
`;
