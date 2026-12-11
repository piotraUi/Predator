// API jak w Robloxie dla skryptów: game:GetService, Enum, task, TweenService, Humanoid, leaderstats,
// RemoteEvent, CFrame... Dokładane po PRELUDE z objects.ts (to on udostępnia tabelę __rbx).
export const ROBLOX_PRELUDE = `
local R = __rbx
__rbx = nil
local partMethods, partMeta, playerGet, playerSet, playerMethods, signal, wrapPart = R.partMethods, R.partMeta, R.playerGet, R.playerSet, R.playerMethods, R.signal, R.wrapPart

local function newSignal()
  local list = {}
  local s = {}
  function s:Connect(fn)
    list[#list + 1] = fn
    local c = { Connected = true }
    function c:Disconnect()
      self.Connected = false
      for i, f in ipairs(list) do if f == fn then table.remove(list, i) break end end
    end
    return c
  end
  s.connect = s.Connect
  function s:Once(fn)
    local c
    c = self:Connect(function(...) c:Disconnect() fn(...) end)
    return c
  end
  function s:Wait()
    local done, a, b = false, nil, nil
    self:Once(function(x, y) done, a, b = true, x, y end)
    while not done do wait(0.05) end
    return a, b
  end
  local function fire(...)
    for _, fn in ipairs({ table.unpack(list) }) do spawn(fn, ...) end
  end
  return s, fire
end
local function connector(connect)
  return { Connect = function(_, fn) connect(fn) return { Disconnect = function() end, Connected = true } end }
end

-- ===== czas, task, drobiazgi =====
local yield = wait
function wait(seconds)
  local t = time()
  yield(seconds)
  return time() - t
end
local started = os.time()
function tick() return started + time() end
task = {}
task.wait = wait
function task.spawn(f, ...) if type(f) == "thread" then coroutine.resume(f, ...) else spawn(f, ...) end return f end
task.defer = task.spawn
function task.delay(seconds, fn, ...)
  local args = table.pack(...)
  return after(seconds or 0, function() fn(table.unpack(args, 1, args.n)) end)
end
task.cancel = cancel
delay = task.delay
function warn(...)
  local out = {}
  for i = 1, select("#", ...) do out[#out + 1] = tostring((select(i, ...))) end
  print("⚠ " .. table.concat(out, " "))
end
function typeof(v)
  if type(v) == "table" then
    return rawget(v, "__type") or (rawget(v, "__part") and "Instance") or (rawget(v, "__class") and "Instance") or (v.X and v.Y and v.Z and "Vector3") or "table"
  end
  return type(v)
end
function math.clamp(x, a, b) return clamp(x, a, b) end
function math.sign(x) return sign(x) end
function math.round(x) return math.floor(x + 0.5) end
function math.noise(x, y) local n = math.sin((x or 0) * 12.9898 + (y or 0) * 78.233) * 43758.5453 return (n - math.floor(n)) - 0.5 end
math.pow = function(a, b) return a ^ b end
math.log10 = function(x) return math.log(x, 10) end
function table.find(t, value, from)
  for i = from or 1, #t do if t[i] == value then return i end end
  return nil
end
function table.clear(t) for k in pairs(t) do t[k] = nil end end
function table.clone(t) local c = {} for k, v in pairs(t) do c[k] = v end return setmetatable(c, getmetatable(t)) end
function table.create(n, v) local t = {} for i = 1, n do t[i] = v end return t end
function string.split(s, sep)
  sep = sep or ","
  local out, from = {}, 1
  if sep == "" then for c in s:gmatch(".") do out[#out + 1] = c end return out end
  while true do
    local a, b = s:find(sep, from, true)
    if not a then out[#out + 1] = s:sub(from) return out end
    out[#out + 1] = s:sub(from, a - 1)
    from = b + 1
  end
end
Random = {}
function Random.new(seed)
  if seed then math.randomseed(math.floor(seed)) end
  return {
    NextInteger = function(_, a, b) return math.random(math.floor(a), math.floor(b)) end,
    NextNumber = function(_, a, b) if a then return a + math.random() * (b - a) end return math.random() end,
  }
end

-- ===== Enum =====
local enums = {}
Enum = setmetatable({}, { __index = function(_, kind)
  if not enums[kind] then
    enums[kind] = setmetatable({}, { __index = function(t, name)
      local item = setmetatable({ Name = name, EnumType = kind, __type = "EnumItem" }, { __tostring = function() return "Enum." .. kind .. "." .. name end })
      rawset(t, name, item)
      return item
    end })
  end
  return enums[kind]
end })

-- ===== wektory, CFrame, kolory =====
local vmt = getmetatable(Vector3.new())
local V = Vector3.new
local vmethods = {}
function vmethods.Dot(a, b) return a.X * b.X + a.Y * b.Y + a.Z * b.Z end
function vmethods.Cross(a, b) return V(a.Y * b.Z - a.Z * b.Y, a.Z * b.X - a.X * b.Z, a.X * b.Y - a.Y * b.X) end
function vmethods.Lerp(a, b, t) return V(a.X + (b.X - a.X) * t, a.Y + (b.Y - a.Y) * t, a.Z + (b.Z - a.Z) * t) end
vmt.__index = function(v, k)
  if k == "Magnitude" then return math.sqrt(v.X ^ 2 + v.Y ^ 2 + v.Z ^ 2) end
  if k == "Unit" then local m = v.Magnitude return m > 0 and V(v.X / m, v.Y / m, v.Z / m) or V() end
  if k == "x" then return v.X elseif k == "y" then return v.Y elseif k == "z" then return v.Z end
  return vmethods[k]
end
vmt.__mul = function(a, b)
  if type(a) == "number" then a, b = b, a end
  if type(b) == "number" then return V(a.X * b, a.Y * b, a.Z * b) end
  return V(a.X * b.X, a.Y * b.Y, a.Z * b.Z)
end
vmt.__div = function(a, b)
  if type(b) == "number" then return V(a.X / b, a.Y / b, a.Z / b) end
  if type(a) == "number" then return V(a / b.X, a / b.Y, a / b.Z) end
  return V(a.X / b.X, a.Y / b.Y, a.Z / b.Z)
end
vmt.__unm = function(a) return V(-a.X, -a.Y, -a.Z) end
vmt.__eq = function(a, b) return a.X == b.X and a.Y == b.Y and a.Z == b.Z end
Vector3.zero, Vector3.one = V(0, 0, 0), V(1, 1, 1)
Vector3.xAxis, Vector3.yAxis, Vector3.zAxis = V(1, 0, 0), V(0, 1, 0), V(0, 0, 1)
Vector2 = {}
function Vector2.new(x, y) return { X = x or 0, Y = y or 0, __type = "Vector2" } end

-- CFrame: pozycja i obrót w poziomie (yaw) - klocki Predatora obracają się w skryptach tylko wokół Y
local cmt = {}
local function cf(p, yaw, rx, rz) return setmetatable({ Position = p, __yaw = yaw or 0, __rx = rx or 0, __rz = rz or 0, __type = "CFrame" }, cmt) end
local function turn(v, yaw)
  local c, s = math.cos(yaw), math.sin(yaw)
  return V(v.X * c + v.Z * s, v.Y, -v.X * s + v.Z * c)
end
cmt.__index = function(c, k)
  if k == "X" then return c.Position.X elseif k == "Y" then return c.Position.Y elseif k == "Z" then return c.Position.Z
  elseif k == "p" then return c.Position
  elseif k == "LookVector" then return turn(V(0, 0, -1), c.__yaw)
  elseif k == "RightVector" then return turn(V(1, 0, 0), c.__yaw)
  elseif k == "UpVector" then return V(0, 1, 0)
  elseif k == "Rotation" then return cf(V(), c.__yaw, c.__rx, c.__rz)
  elseif k == "ToOrientation" or k == "ToEulerAnglesXYZ" then return function(a) return a.__rx, a.__yaw, a.__rz end
  elseif k == "Lerp" then return function(a, b, t) return cf(a.Position:Lerp(b.Position, t), a.__yaw + (b.__yaw - a.__yaw) * t, a.__rx + (b.__rx - a.__rx) * t, a.__rz + (b.__rz - a.__rz) * t) end end
end
cmt.__mul = function(a, b)
  if getmetatable(b) == cmt then return cf(a.Position + turn(b.Position, a.__yaw), a.__yaw + b.__yaw, a.__rx + b.__rx, a.__rz + b.__rz) end
  return a.Position + turn(b, a.__yaw)
end
cmt.__add = function(a, v) return cf(a.Position + v, a.__yaw, a.__rx, a.__rz) end
cmt.__sub = function(a, v) return cf(a.Position - v, a.__yaw, a.__rx, a.__rz) end
CFrame = {}
function CFrame.new(a, b, c)
  if type(a) == "table" then
    if b then return CFrame.lookAt(a, b) end
    return cf(V(a.X, a.Y, a.Z))
  end
  return cf(V(a, b, c))
end
function CFrame.lookAt(at, target) local d = target - at return cf(at, math.atan(-d.X, -d.Z)) end
function CFrame.Angles(rx, ry, rz) return cf(V(), ry, rx, rz) end
CFrame.fromEulerAnglesXYZ, CFrame.fromEulerAnglesYXZ, CFrame.fromOrientation = CFrame.Angles, CFrame.Angles, CFrame.Angles
CFrame.identity = cf(V())

local function channels(hexColor)
  return tonumber(hexColor:sub(2, 3), 16), tonumber(hexColor:sub(4, 5), 16), tonumber(hexColor:sub(6, 7), 16)
end
local function lerpColor(a, b, t)
  local ar, ag, ab = channels(a)
  local br, bg, bb = channels(b)
  return Color3.fromRGB(ar + (br - ar) * t, ag + (bg - ag) * t, ab + (bb - ab) * t)
end
function Color3.fromHex(h) return "#" .. h:gsub("#", ""):lower() end
function Color3.fromHSV(h, s, v)
  local i = math.floor(h * 6)
  local f = h * 6 - i
  local p, q, t = v * (1 - s), v * (1 - f * s), v * (1 - (1 - f) * s)
  local c = ({ { v, t, p }, { q, v, p }, { p, v, t }, { p, q, v }, { t, p, v }, { v, p, q } })[i % 6 + 1]
  return Color3.new(c[1], c[2], c[3])
end
local BRICK = { ["White"] = "#f2f3f3", ["Black"] = "#1b2a35", ["Bright red"] = "#c4281c", ["Really red"] = "#ff0000", ["Bright blue"] = "#0d69ac", ["Really blue"] = "#0000ff", ["Bright green"] = "#4b974b", ["Lime green"] = "#00ff00", ["Dark green"] = "#287f47", ["Bright yellow"] = "#f5cd30", ["New Yeller"] = "#ffff00", ["Bright orange"] = "#da8541", ["Bright violet"] = "#6b327c", ["Hot pink"] = "#ff00bf", ["Medium stone grey"] = "#a3a2a5", ["Dark stone grey"] = "#635f62", ["Reddish brown"] = "#694028", ["Institutional white"] = "#f8f8f8", ["Cyan"] = "#04afec", ["Toothpaste"] = "#00ffff" }
BrickColor = {}
function BrickColor.new(name) return { Name = name, Color = BRICK[name] or "#a3a2a5", __type = "BrickColor" } end
function BrickColor.Random()
  local names = {}
  for k in pairs(BRICK) do names[#names + 1] = k end
  table.sort(names)
  return BrickColor.new(choice(names))
end
function BrickColor.random() return BrickColor.Random() end

TweenInfo = {}
function TweenInfo.new(seconds, style, direction, repeats, reverses, delayTime)
  return { Time = seconds or 1, EasingStyle = style, EasingDirection = direction, RepeatCount = repeats or 0, Reverses = reverses or false, DelayTime = delayTime or 0, __type = "TweenInfo" }
end

-- ===== obiekty bez wyglądu: Folder, IntValue, RemoteEvent... =====
local kids = setmetatable({}, { __mode = "k" })
local playerKids = {}
local clickPrompts = {}
local function childrenOf(parent, make)
  local store, key = kids, parent
  if type(parent) == "string" then store, key = playerKids, parent
  elseif rawget(parent, "__part") then store, key = playerKids, "klocek:" .. rawget(parent, "__part") end
  local list = store[key]
  if not list and make then list = {} store[key] = list end
  return list
end
local function findChild(parent, name)
  for _, c in ipairs(childrenOf(parent) or {}) do if c.Name == name then return c end end
  return nil
end
local function findClass(parent, class)
  for _, c in ipairs(childrenOf(parent) or {}) do if c.ClassName == class then return c end end
  return nil
end

local JOINTS = { WeldConstraint = "weld", Weld = "weld", HingeConstraint = "hinge", BallSocketConstraint = "ball", RopeConstraint = "rope", RodConstraint = "rope", SpringConstraint = "spring" }
local jointCount = 0
-- (re)tworzy złącze, gdy obiekt ma rodzica i oba końce: Part0/Part1 albo Attachment0/Attachment1
local function updateJoint(self)
  local kind = JOINTS[rawget(self, "__class")]
  if not kind or not __joint then return end
  local props = rawget(self, "__props")
  local key = rawget(self, "__joint")
  if not key then
    jointCount = jointCount + 1
    key = "j" .. jointCount
    rawset(self, "__joint", key)
  end
  local a0, a1 = props.Attachment0, props.Attachment1
  local p0, p1 = props.Part0 or (a0 and a0.Parent), props.Part1 or (a1 and a1.Parent)
  if rawget(self, "__parent") == nil or props.Enabled == false or not (p0 and p1 and rawget(p0, "__part") and rawget(p1, "__part")) then
    __unjoint(key)
    return
  end
  local function xyz(v) if v then return { v.X, v.Y, v.Z } end return false end
  local motor = props.ActuatorType == Enum.ActuatorType.Motor
  __joint(key, kind, rawget(p0, "__part"), rawget(p1, "__part"), {
    xyz(a0 and a0.Position), xyz(a1 and a1.Position), xyz(a0 and a0.Axis),
    props.Length or false, props.Stiffness or false, props.Damping or false, motor and (props.AngularVelocity or 0) or false })
end

local DEFAULTS = { IntValue = 0, NumberValue = 0, StringValue = "", BoolValue = false }
local GENERIC = { Weld = true, HingeConstraint = true, BallSocketConstraint = true, RopeConstraint = true, RodConstraint = true, SpringConstraint = true, Attachment = true, Folder = true, Model = true, Configuration = true, IntValue = true, NumberValue = true, StringValue = true, BoolValue = true, ObjectValue = true, RemoteEvent = true, BindableEvent = true, Sound = true, ClickDetector = true, ProximityPrompt = true, WeldConstraint = true }

-- pierwsza wartość w player.leaderstats trafia na tablicę wyników
local function showScore(value)
  local folder = rawget(value, "__parent")
  if not setScore or type(folder) ~= "table" or rawget(folder, "__name") ~= "leaderstats" then return end
  local p = rawget(folder, "__parent")
  if type(p) ~= "string" then return end
  local first = (childrenOf(folder) or {})[1]
  if first == value and type(value.Value) == "number" then setScore(p, value.Value) end
end

local methods = {}
function methods.GetChildren(self) return { table.unpack(childrenOf(self) or {}) } end
function methods.GetDescendants(self)
  local out = {}
  for _, c in ipairs(methods.GetChildren(self)) do
    out[#out + 1] = c
    for _, d in ipairs(methods.GetDescendants(c)) do out[#out + 1] = d end
  end
  return out
end
function methods.FindFirstChild(self, name) return findChild(self, name) end
function methods.FindFirstChildOfClass(self, class) return findClass(self, class) end
methods.FindFirstChildWhichIsA = methods.FindFirstChildOfClass
function methods.WaitForChild(self, name, timeout)
  local t = time()
  while not findChild(self, name) and time() - t < (timeout or 5) do
    if not coroutine.isyieldable() then break end
    wait(0.05)
  end
  return findChild(self, name)
end
function methods.IsA(self, class) return self.ClassName == class or class == "Instance" end
function methods.GetPropertyChangedSignal(self, prop)
  local s = rawget(self, "__changed")
  return connector(function(fn) s:Connect(function() fn() end) end)
end
local detach
function methods.Destroy(self)
  detach(self)
  rawset(self, "__parent", nil)
  updateJoint(self)
end
function methods.ClearAllChildren(self)
  for _, c in ipairs(methods.GetChildren(self)) do methods.Destroy(c) end
end
function methods.Clone(self)
  local copy = Instance.new(self.ClassName)
  for k, v in pairs(rawget(self, "__props")) do rawget(copy, "__props")[k] = v end
  copy.Name = self.Name
  for _, c in ipairs(methods.GetChildren(self)) do methods.Clone(c).Parent = copy end
  return copy
end
-- RemoteEvent: skrypt serwera <-> skrypt gracza, po nazwie
function methods.FireClient(self, player, ...) fireClient(player, self.Name, ...) end
function methods.FireAllClients(self, ...) for _, p in ipairs(getPlayers()) do fireClient(p, self.Name, ...) end end
function methods.FireServer(self, ...) fireServer(self.Name, ...) end
-- BindableEvent
function methods.Fire(self, ...) rawget(self, "__fire")(...) end
-- Sound: gra dźwięk z Ustawień gry o tej samej nazwie
function methods.Play(self) if playSound then playSound("", self.Name) end end
function methods.Stop() end

detach = function(self)
  local parent = rawget(self, "__parent")
  if parent == nil then return end
  local list = childrenOf(parent)
  if list then
    for i, c in ipairs(list) do if rawequal(c, self) then table.remove(list, i) break end end
  end
end

local function clickable(obj, part, text, distance)
  if type(part) ~= "table" or not rawget(part, "__part") then return end
  __partSet(rawget(part, "__part"), "Click", { text = text, distance = distance })
  local function listen()
    for _, fn in ipairs(clickPrompts[obj] or {}) do
      onPartClick(function(player, name) if name == part.Name then fn(player) end end)
    end
    clickPrompts[obj] = {}
  end
  rawset(obj, "__listen", listen)
  listen()
end

local imeta = {}
imeta.__index = function(self, k)
  local props = rawget(self, "__props")
  if k == "Name" then return rawget(self, "__name") end
  if k == "ClassName" then return rawget(self, "__class") end
  if k == "Parent" then return rawget(self, "__parent") end
  if props[k] ~= nil then return props[k] end
  if methods[k] then return methods[k] end
  if k == "Changed" then return rawget(self, "__changed") end
  if k == "OnServerEvent" then return connector(function(fn) onClientEvent(self.Name, fn) end) end
  if k == "OnClientEvent" then return connector(function(fn) onServerEvent(self.Name, fn) end) end
  if k == "Event" then return rawget(self, "__event") end
  if k == "MouseClick" or k == "Triggered" then
    return connector(function(fn)
      clickPrompts[self] = clickPrompts[self] or {}
      table.insert(clickPrompts[self], fn)
      if rawget(self, "__listen") then rawget(self, "__listen")() end
    end)
  end
  return findChild(self, k)
end
imeta.__newindex = function(self, k, v)
  if k == "Name" then rawset(self, "__name", tostring(v)) return end
  if k == "Parent" then
    detach(self)
    rawset(self, "__parent", v)
    if v ~= nil then
      local list = childrenOf(v, true)
      list[#list + 1] = self
      local class = self.ClassName
      if class == "ClickDetector" then clickable(self, v, "Kliknij", self.MaxActivationDistance or 16)
      elseif class == "ProximityPrompt" then clickable(self, v, self.ActionText or "Użyj", self.MaxActivationDistance or 10) end
      showScore(self)
    end
    updateJoint(self)
    return
  end
  local props = rawget(self, "__props")
  if props[k] == v then return end
  props[k] = v
  if k == "Value" then showScore(self) end
  updateJoint(self)
  rawget(self, "__fireChanged")(self.ClassName:match("Value$") and v or k)
end
local function generic(class)
  local changed, fireChanged = newSignal()
  local event, fire = newSignal()
  return setmetatable({ __class = class, __name = class, __props = { Value = DEFAULTS[class] }, __changed = changed, __fireChanged = fireChanged, __event = event, __fire = fire }, imeta)
end

local newObject = Instance.new
function Instance.new(class, parent)
  if GENERIC[class] then
    local obj = generic(class)
    if parent then obj.Parent = parent end
    return obj
  end
  if class == "MeshPart" then class = "Part" end
  if class == "WedgePart" or class == "SpawnLocation" or class == "TrussPart" then class = "Part" end
  return newObject(class, parent)
end

-- ===== klocki =====
local get, set = partMeta.__index, partMeta.__newindex
local STORED = { CanTouch = true, CanQuery = true, CastShadow = true, Massless = true, Locked = false, Reflectance = 0 }
local stored = {}
local function own(self, k) local t = stored[rawget(self, "__part")] if t and t[k] ~= nil then return t[k] end return STORED[k] end
partMeta.__index = function(self, k)
  if partMethods[k] then return partMethods[k] end
  if k == "Position" or k == "Size" or k == "Name" or k == "Color" or k == "Transparency" or k == "CanCollide" or k == "Rotation" or k == "Parent" or k == "Touched" then return get(self, k) end
  if k == "CFrame" then local r = __partGet(rawget(self, "__part"), "Angles") return cf(get(self, "Position"), math.rad(r[2]), math.rad(r[1]), math.rad(r[3])) end
  if k == "Orientation" or k == "Rotation" then local r = __partGet(rawget(self, "__part"), "Angles") return V(r[1], r[2], r[3]) end
  if k == "ClassName" then return "Part" end
  if k == "MeshId" or k == "UsePartColor" then return get(self, k) end
  if k == "Anchored" then return get(self, "Anchored") end
  if k == "Velocity" or k == "AssemblyLinearVelocity" then
    local v = __physics and __physics(rawget(self, "__part"), "read") or { 0, 0, 0 }
    return V(v[1], v[2], v[3])
  end
  if k == "Mass" or k == "AssemblyMass" then return __physics and __physics(rawget(self, "__part"), "mass") or 0 end
  if STORED[k] ~= nil or k == "Material" or k == "BrickColor" or k == "Shape" or k == "TopSurface" or k == "BottomSurface" then return own(self, k) end
  if k == "TouchEnded" then return connector(function() end) end
  if k == "Changed" then return connector(function() end) end
  local child = findChild(self, k)
  if child then return child end
  return get(self, k)
end
partMeta.__newindex = function(self, k, v)
  if k == "CFrame" then set(self, "Position", v.Position) __partSet(rawget(self, "__part"), "Angles", { math.deg(v.__rx), math.deg(v.__yaw), math.deg(v.__rz) }) return end
  if k == "Orientation" or (k == "Rotation" and type(v) == "table") then __partSet(rawget(self, "__part"), "Angles", { v.X, v.Y, v.Z }) return end
  if k == "BrickColor" then set(self, "Color", v.Color) end
  if k == "Velocity" or k == "AssemblyLinearVelocity" then if __physics then __physics(rawget(self, "__part"), "velocity", v.X, v.Y, v.Z) end return end
  if k == "AssemblyAngularVelocity" or k == "RotVelocity" then if __physics then __physics(rawget(self, "__part"), "spin", v.X, v.Y, v.Z) end return end
  if k == "Material" then __partSet(rawget(self, "__part"), "Material", tostring(v.Name or v)) end
  if STORED[k] ~= nil or k == "Material" or k == "BrickColor" or k == "Shape" or k == "TopSurface" or k == "BottomSurface" then
    local id = rawget(self, "__part")
    stored[id] = stored[id] or {}
    stored[id][k] = v
    return
  end
  set(self, k, v)
end
function partMethods.IsA(_, class) return class == "Part" or class == "BasePart" or class == "Instance" end
function partMethods.FindFirstChild(self, name) return findChild(self, name) end
function partMethods.WaitForChild(self, name) return findChild(self, name) end
function partMethods.FindFirstChildOfClass(self, class) return findClass(self, class) end
function partMethods.GetChildren(self) return { table.unpack(childrenOf(self) or {}) } end
function partMethods.GetPivot(self) return self.CFrame end
function partMethods.PivotTo(self, c) self.CFrame = c end
function partMethods.MoveTo(self, p) self.Position = p end
function partMethods.GetPropertyChangedSignal() return connector(function() end) end
-- Union i Negate: wynik trzeba jeszcze wstawić (wynik.Parent = workspace)
local function combine(self, others, negate)
  local ids = {}
  for _, p in ipairs(others) do ids[#ids + 1] = rawget(p, "__part") end
  return wrapPart(__csg(rawget(self, "__part"), ids, negate))
end
function partMethods.UnionAsync(self, others) return combine(self, others, false) end
function partMethods.SubtractAsync(self, others) return combine(self, others, true) end
function partMethods.ApplyImpulse(self, v) if __physics then __physics(rawget(self, "__part"), "impulse", v.X, v.Y, v.Z) end end
function partMethods.GetMass(self) return self.Mass end
function partMethods.SetNetworkOwner() end

-- ===== Humanoid postaci NPC: MoveTo i MoveToFinished =====
local npcs = {}
local function npcHumanoid(part)
  local id = rawget(part, "__part")
  if not npcs[id] then
    local finished, fire = newSignal()
    local h = { MoveToFinished = finished, Health = 100, MaxHealth = 100, WalkSpeed = 16, ClassName = "Humanoid", Name = "Humanoid", __type = "Instance" }
    local run = 0
    function h:MoveTo(goal)
      run = run + 1
      local mine = run
      spawn(function()
        local started = time()
        while run == mine and time() - started < 8 do
          local at = part.Position
          if (at.X - goal.X) ^ 2 + (at.Z - goal.Z) ^ 2 < 1 then return fire(true) end
          npcStep(part.Name, goal.X, goal.Z, self.WalkSpeed, 0.1)
          wait(0.1)
        end
        if run == mine then fire(false) end
      end)
    end
    function h:TakeDamage(n) self.Health = math.max(0, self.Health - n) end
    npcs[id] = h
  end
  return npcs[id]
end
function partMethods.FindFirstChild(self, name) if name == "Humanoid" then return npcHumanoid(self) end return findChild(self, name) end
partMethods.WaitForChild = partMethods.FindFirstChild
function partMethods.FindFirstChildOfClass(self, class) if class == "Humanoid" then return npcHumanoid(self) end return findClass(self, class) end

-- ===== promienie =====
RaycastParams = {}
function RaycastParams.new() return { FilterDescendantsInstances = {}, __type = "RaycastParams" } end
function workspace.Raycast(_, origin, direction, params)
  local list, only = {}, false
  if params then
    for _, item in ipairs(params.FilterDescendantsInstances or {}) do
      if type(item) == "string" then list[#list + 1] = item elseif rawget(item, "__part") then list[#list + 1] = rawget(item, "__part") end
    end
    only = params.FilterType == Enum.RaycastFilterType.Include or params.FilterType == Enum.RaycastFilterType.Whitelist
  end
  if not __raycast then return nil end
  local r = __raycast(origin.X, origin.Y, origin.Z, direction.X, direction.Y, direction.Z, list, only)
  if not r then return nil end
  -- trafiona postać: Instance.Parent to gracz, więc hit.Parent:FindFirstChild("Humanoid") działa
  local hit = r[2] and setmetatable({ __type = "Instance" }, { __index = function(_, k) if k == "Parent" then return r[1] elseif k == "Name" then return "HumanoidRootPart" end end }) or wrapPart(r[1])
  return { Instance = hit, Distance = r[3], Position = V(r[4], r[5], r[6]), Normal = V(r[7], r[8], r[9]), Material = Enum.Material.Plastic }
end

-- ===== gracz, postać, Humanoid =====
local humanoids = {}
local function humanoid(p)
  if not humanoids[p] then
    local h = { __class = "Humanoid", __type = "Instance" }
    humanoids[p] = setmetatable(h, {
      __index = function(_, k)
        if k == "Health" then return getHealth(p) elseif k == "MaxHealth" then return 100
        elseif k == "WalkSpeed" then return playerGet.WalkSpeed(p) elseif k == "JumpPower" then return playerGet.JumpPower(p)
        elseif k == "JumpHeight" then return 7.2 elseif k == "Name" or k == "ClassName" then return "Humanoid"
        elseif k == "Parent" then return p
        elseif k == "TakeDamage" then return function(_, n) damage(p, n) end
        elseif k == "Died" then return connector(function(fn) onDied(function(who) if who == p then fn() end end) end)
        elseif k == "IsA" then return function(_, c) return c == "Humanoid" end
        elseif k == "HealthChanged" or k == "Touched" then return connector(function() end) end
        return nil
      end,
      __newindex = function(_, k, v)
        if k == "Health" then if v <= 0 then kill(p) else setHealth(p, v) end
        elseif k == "WalkSpeed" then playerSet.WalkSpeed(p, v)
        elseif k == "JumpPower" then playerSet.JumpPower(p, v)
        elseif k == "JumpHeight" then playerSet.JumpPower(p, v * 7) end
      end,
    })
  end
  return humanoids[p]
end
local function rootPart(p)
  return setmetatable({ __type = "Instance" }, {
    __index = function(_, k)
      if k == "Position" then return playerGet.Position(p) elseif k == "CFrame" then local at = playerGet.Position(p) return at and cf(at) or nil
      elseif k == "Name" then return "HumanoidRootPart" elseif k == "Parent" then return p
      elseif k == "Size" then return V(2, 2, 1) end
      return nil
    end,
    __newindex = function(_, k, v)
      if k == "CFrame" then teleport(p, v.X, v.Y, v.Z) elseif k == "Position" then teleport(p, v.X, v.Y, v.Z) end
    end,
  })
end
-- gracz jest też swoją postacią: hit.Parent:FindFirstChild("Humanoid") działa w Touched
playerGet.Character = function(p) return p end
playerGet.Parent = function(p) return p end
playerGet.ClassName = function() return "Player" end
playerGet.DisplayName = function(p) return playerName(p) end
playerGet.Humanoid = humanoid
playerGet.HumanoidRootPart = rootPart
playerGet.PrimaryPart = rootPart
playerGet.Head = rootPart
playerGet.CharacterAdded = function(p) return connector(function(fn) spawn(fn, p) onRespawn(function(who) if who == p then fn(p) end end) end) end
playerGet.Chatted = function(p) return connector(function(fn) onChat(function(who, text) if who == p then fn(text) end end) end) end
function playerMethods.FindFirstChild(p, name)
  if name == "Humanoid" then return humanoid(p) elseif name == "HumanoidRootPart" or name == "Head" then return rootPart(p) end
  return findChild(p, name)
end
function playerMethods.WaitForChild(p, name) return playerMethods.FindFirstChild(p, name) or (name == "PlayerGui" and PlayerGui(p)) or methods.WaitForChild(p, name) end
function playerMethods.FindFirstChildOfClass(p, class) if class == "Humanoid" then return humanoid(p) end return findClass(p, class) end
playerMethods.FindFirstChildWhichIsA = playerMethods.FindFirstChildOfClass
function playerMethods.GetChildren(p) return { humanoid(p), table.unpack(childrenOf(p) or {}) } end
function playerMethods.IsA(_, class) return class == "Player" or class == "Model" or class == "Instance" end
function playerMethods.LoadCharacter(p) kill(p) end
function playerMethods.BreakJoints(p) kill(p) end
function playerMethods.MoveTo(p, v) teleport(p, v.X, v.Y, v.Z) end
function playerMethods.PivotTo(p, c) teleport(p, c.X, c.Y, c.Z) end
playerMethods.SetPrimaryPartCFrame = playerMethods.PivotTo
function playerMethods.GetPivot(p) return rootPart(p).CFrame end
function playerMethods.Lerp(a, b, t) return lerpColor(a, b, t) end
setmetatable(playerGet, { __index = function(_, k)
  return function(p) return findChild(p, k) end
end })

-- ===== usługi =====
function Players.GetPlayerFromCharacter(_, c) if type(c) == "string" then return c end return nil end
function Players.GetPlayerByUserId(_, id)
  for _, p in ipairs(getPlayers()) do if p.UserId == id then return p end end
  return nil
end
Players.CharacterAutoLoads = true
Players.Name = "Players"

function workspace.GetChildren()
  local out = {}
  if __partList then for _, id in ipairs(__partList()) do out[#out + 1] = wrapPart(id) end end
  return out
end
workspace.GetDescendants = workspace.GetChildren
function workspace.WaitForChild(self, name, timeout)
  local t = time()
  local found = self:FindFirstChild(name)
  while not found and coroutine.isyieldable() and time() - t < (timeout or 5) do
    wait(0.05)
    found = self:FindFirstChild(name)
  end
  return found
end
rawset(workspace, "Name", "Workspace")
rawset(workspace, "Gravity", 196.2)

local function container(name)
  local c = generic("Folder")
  c.Name = name
  return c
end
local storage = container("ReplicatedStorage")
local services = {
  Players = Players, Workspace = workspace, StarterGui = StarterGui,
  ReplicatedStorage = storage, ServerStorage = container("ServerStorage"), ServerScriptService = container("ServerScriptService"),
  Lighting = container("Lighting"), SoundService = container("SoundService"), StarterPack = container("StarterPack"), Teams = container("Teams"),
}
-- require(game.ReplicatedStorage.NazwaSkryptu) i RemoteEvent znaleziony po stronie gracza
local lookup = storage.FindFirstChild
rawget(storage, "__props").FindFirstChild = function(self, name)
  local found = lookup(self, name)
  if found then return found end
  if __hasModule and __hasModule(name) then return { Name = name } end
  return nil
end
rawget(storage, "__props").WaitForChild = function(self, name)
  local found = self:FindFirstChild(name)
  if found then return found end
  if fireServer then
    local remote = generic("RemoteEvent")
    remote.Name = name
    remote.Parent = self
    return remote
  end
  return methods.WaitForChild(self, name)
end
local anyRequire = require
function require(m) if type(m) == "table" then m = m.Name end return anyRequire(m) end

local function ease(info, t)
  local style = info.EasingStyle and info.EasingStyle.Name or "Quad"
  local dir = info.EasingDirection and info.EasingDirection.Name or "Out"
  if style == "Linear" then return t end
  local power = ({ Sine = 1.6, Quad = 2, Cubic = 3, Quart = 4, Quint = 5 })[style] or 2
  if dir == "In" then return t ^ power end
  if dir == "Out" then return 1 - (1 - t) ^ power end
  if t < 0.5 then return (2 * t) ^ power / 2 end
  return 1 - (2 - 2 * t) ^ power / 2
end
local function mix(a, b, t)
  if type(a) == "number" then return a + (b - a) * t end
  if type(a) == "string" and a:sub(1, 1) == "#" then return lerpColor(a, b, t) end
  if getmetatable(a) == vmt or getmetatable(a) == cmt then return a:Lerp(b, t) end
  if type(a) == "table" and a.X and a.X.Scale then
    return UDim2.new(mix(a.X.Scale, b.X.Scale, t), mix(a.X.Offset, b.X.Offset, t), mix(a.Y.Scale, b.Y.Scale, t), mix(a.Y.Offset, b.Y.Offset, t))
  end
  return t >= 1 and b or a
end
local TweenService = {}
function TweenService.Create(_, obj, info, goals)
  local completed, fireCompleted = newSignal()
  local tween = { Completed = completed }
  local run = 0
  function tween:Play()
    run = run + 1
    local mine = run
    local from = {}
    for k, v in pairs(goals) do from[k] = obj[k] or v end
    spawn(function()
      if info.DelayTime > 0 then wait(info.DelayTime) end
      local times = info.RepeatCount < 0 and math.huge or info.RepeatCount + 1
      local n = 0
      while n < times and run == mine do
        for pass = 1, info.Reverses and 2 or 1 do
          local start = time()
          repeat
            wait(0.05)
            if run ~= mine then return end
            local t = info.Time > 0 and math.min(1, (time() - start) / info.Time) or 1
            local at = ease(info, pass == 1 and t or 1 - t)
            for k, v in pairs(goals) do obj[k] = mix(from[k], v, at) end
          until t >= 1
        end
        n = n + 1
      end
      if run == mine then fireCompleted(Enum.PlaybackState.Completed) end
    end)
  end
  function tween:Cancel() run = run + 1 end
  tween.Pause = tween.Cancel
  return tween
end
services.TweenService = TweenService

-- ===== PathfindingService =====
services.PathfindingService = { CreatePath = function()
  local path = { Status = Enum.PathStatus.NoPath }
  local points = {}
  function path:ComputeAsync(a, b)
    local r = __path and __path(a.X, a.Y, a.Z, b.X, b.Y, b.Z)
    points = {}
    for _, p in ipairs(r or {}) do points[#points + 1] = { Position = V(p[1], p[2], p[3]), Action = Enum.PathWaypointAction.Walk } end
    self.Status = r and Enum.PathStatus.Success or Enum.PathStatus.NoPath
  end
  function path:GetWaypoints() return points end
  return path
end }

-- ===== DataStoreService: na naszym saveData / saveGlobal =====
-- klucz z UserId obecnego gracza (np. "Player_123") trafia do zapisu tego gracza
local function slot(store, key)
  key = tostring(key)
  for _, p in ipairs(getPlayers()) do
    local id = tostring(p.UserId)
    if id ~= "0" and key:find(id, 1, true) then
      return p, ("ds:" .. store .. ":" .. key:gsub(id, "#")):sub(1, 60)
    end
  end
  return nil, ("ds:" .. store .. ":" .. key):sub(1, 60)
end
local function dataStore(name)
  local ds = {}
  function ds:GetAsync(key)
    local p, k = slot(name, key)
    if p then return loadData(p, k) end
    return loadGlobal(k)
  end
  function ds:SetAsync(key, value)
    local p, k = slot(name, key)
    if value == nil then return self:RemoveAsync(key) end
    if p then saveData(p, k, value) else saveGlobal(k, value) end
  end
  function ds:UpdateAsync(key, fn)
    local value = fn(self:GetAsync(key))
    if value ~= nil then self:SetAsync(key, value) end
    return value
  end
  function ds:IncrementAsync(key, by) return self:UpdateAsync(key, function(v) return (v or 0) + (by or 1) end) end
  function ds:RemoveAsync(key)
    local p, k = slot(name, key)
    local old = self:GetAsync(key)
    if p then deleteData(p, k) elseif old ~= nil then saveGlobal(k, false) end
    return old
  end
  return ds
end
services.DataStoreService = { GetDataStore = function(_, name) return dataStore(tostring(name)) end, GetGlobalDataStore = function() return dataStore("global") end }

local function frames()
  return { Connect = function(_, fn)
    local c = { Connected = true }
    function c:Disconnect() self.Connected = false end
    spawn(function()
      local last = time()
      while c.Connected do
        wait(0.05)
        local t = time()
        if c.Connected then fn(t - last, t - last) end
        last = t
      end
    end)
    return c
  end }
end
services.RunService = {
  Heartbeat = frames(), Stepped = frames(), RenderStepped = frames(),
  IsServer = function() return fireServer == nil end,
  IsClient = function() return fireServer ~= nil end,
  IsStudio = function() return false end,
}
services.Debris = { AddItem = function(_, obj, seconds)
  after(seconds or 10, function() if obj then obj:Destroy() end end)
end }
services.UserInputService = { InputBegan = connector(function(fn)
  local keys = { "A","B","C","D","E","F","G","H","I","J","K","L","M","N","O","P","Q","R","S","T","U","V","W","X","Y","Z","SPACE","SHIFT" }
  for _, k in ipairs(keys) do
    local name = k == "SPACE" and "Space" or k == "SHIFT" and "LeftShift" or k
    onKey(k, function() fn({ KeyCode = Enum.KeyCode[name], UserInputType = Enum.UserInputType.Keyboard }, false) end)
  end
end), InputEnded = connector(function() end) }

game = setmetatable({}, { __index = function(_, k)
  if k == "GetService" or k == "FindService" then return function(_, name)
    local s = services[name]
    if not s then error("nie ma usługi „" .. tostring(name) .. "” w Predatorze", 2) end
    return s
  end end
  if k == "IsLoaded" then return function() return true end end
  return services[k]
end })
Game, Workspace = game, workspace

-- script.Parent: klocek, w którym "siedzi" skrypt (pole „W klocku” w edytorze skryptów)
function __script(name, parentName)
  local parent = services.ServerScriptService
  if parentName and parentName ~= "" then parent = workspace:FindFirstChild(parentName) or parent end
  return { Name = name, Parent = parent, ClassName = "Script", Disabled = false }
end
`;
