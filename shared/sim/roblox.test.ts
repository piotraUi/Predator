// Skrypty pisane jak w Robloxie działają w prawdziwej symulacji gry.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { LuaEngine, type ScriptHost } from "../scripting/lua.ts";
import { installObjects, UiTree } from "../scripting/objects.ts";
import { emptyWorld, makePart } from "../world.ts";
import { run } from "./simHarness.ts";

function game(source: string, extra: { parent?: string } = {}) {
  const w = emptyWorld();
  w.scripts = [{ id: "s", name: "Skrypt", type: "lua", enabled: true, source, ...extra }];
  w.parts.push(
    makePart({ name: "Moneta", x: 10, y: 2, z: 0, sx: 2, sy: 2, sz: 2 }),
    makePart({ name: "Lawa", x: -10, y: 1, z: 0, sx: 4, sy: 1, sz: 4 }),
    makePart({ name: "Drzwi", x: 0, y: 5, z: 20, sx: 6, sy: 10, sz: 1 }),
  );
  const r = run(w);
  r.join("a", true);
  const part = (name: string) => w.parts.find((p) => p.name === name)!;
  return { ...r, w, find: part };
}

test("przykłady Luau ze skilla asystenta działają w grze", () => {
  const skill = ["skills", "../skills"].map((d) => d + "/predator-lua-scripting/SKILL.md").find((f) => fs.existsSync(f))!;
  const blocks = [...fs.readFileSync(skill, "utf8").split("## Canonical patterns")[1].split("**Death")[0].matchAll(/```lua\r?\n([\s\S]*?)```/g)].map((m) => m[1]);
  assert.equal(blocks.length, 5);
  const w = emptyWorld();
  w.parts.push(makePart({ name: "Moneta_1", x: 10, y: 2 }), makePart({ name: "Lawa", x: -10, y: 1 }), makePart({ name: "Drzwi", x: 0, y: 5, z: 20 }));
  w.scripts = blocks.map((source, i) => ({ id: "s" + i, name: "S" + i, type: "lua" as const, enabled: true, source }));
  const r = run(w);
  r.join("a", true);
  r.advance(0.5);
  r.touch("a", "Moneta_1");
  r.touch("a", "Drzwi");
  r.advance(1);
  // brak GUI "HUD" w tym świecie to jedyny spodziewany komunikat
  assert.deepEqual(r.errors.filter((e) => !/HUD|Menu/.test(e)), []);
  assert.equal(r.score("a"), 1);
  assert.equal(Math.round(w.parts.find((p) => p.name === "Drzwi")!.y), 13);
  r.done();
});

test("Roblox: leaderstats, Touched + Humanoid, debounce i +=", () => {
  const g = game(`
local Players = game:GetService("Players")
Players.PlayerAdded:Connect(function(player: Player)
  local stats = Instance.new("Folder")
  stats.Name = "leaderstats"
  stats.Parent = player
  local coins = Instance.new("IntValue")
  coins.Name = "Monety"
  coins.Parent = stats
end)
local busy = {}
workspace.Moneta.Touched:Connect(function(hit)
  local hum = hit.Parent:FindFirstChild("Humanoid")
  if not hum then return end
  local player = Players:GetPlayerFromCharacter(hit.Parent)
  if busy[player] then return end
  busy[player] = true
  player.leaderstats.Monety.Value += 5
  print(\`{player.Name} ma {player.leaderstats.Monety.Value}\`)
  task.wait(1)
  busy[player] = false
end)
workspace:WaitForChild("Lawa").Touched:Connect(function(hit)
  local hum = hit.Parent:FindFirstChildOfClass("Humanoid")
  if hum then hum.Health = 0 end
end)
`);
  g.advance(0.5);
  g.touch("a", "Moneta");
  g.advance(0.2);
  g.touch("a", "Moneta");
  g.advance(0.2);
  assert.deepEqual(g.errors, []);
  assert.equal(g.score("a"), 5);
  g.done();
});

test("Roblox: TweenService, CFrame, Vector3, Enum, task, BrickColor, script.Parent", () => {
  const g = game(
    `
local TweenService = game:GetService("TweenService")
local door = script.Parent
assert(door.Name == "Drzwi")
assert((Vector3.new(3, 0, 4)).Unit.Magnitude > 0.99)
assert(Enum.Material.Neon.Name == "Neon")
door.Material = Enum.Material.Neon
door.BrickColor = BrickColor.new("Bright red")
door.Anchored = true
local info = TweenInfo.new(0.5, Enum.EasingStyle.Linear)
local tween = TweenService:Create(door, info, { Position = door.Position + Vector3.new(0, 10, 0), Transparency = 0.5 })
tween.Completed:Connect(function() print("gotowe") end)
tween:Play()
task.delay(1, function()
  door.CFrame = door.CFrame * CFrame.new(2, 0, 0)
  workspace.Moneta.CFrame = CFrame.new(1, 2, 3)
end)
`,
    { parent: "Drzwi" },
  );
  g.advance(2);
  assert.deepEqual(g.errors, []);
  const d = g.find("Drzwi");
  assert.equal(d.y, 15);
  assert.equal(d.x, 2);
  assert.equal(d.transparency, 0.5);
  assert.equal(d.material, "neon");
  assert.equal(d.color, "#c4281c");
  assert.deepEqual([g.find("Moneta").x, g.find("Moneta").y, g.find("Moneta").z], [1, 2, 3]);
  g.done();
});

test("Roblox: CharacterAdded, Heartbeat, ModuleScript z ReplicatedStorage, RemoteEvent, ClickDetector, Debris", () => {
  const w = emptyWorld();
  w.parts.push(makePart({ name: "Guzik", x: 0, y: 1, z: 5, sx: 2, sy: 2, sz: 2 }));
  w.scripts = [
    { id: "m", name: "Ustawienia", type: "lua", enabled: false, source: "return { predkosc = 30 }" },
    {
      id: "s",
      name: "Skrypt",
      type: "lua",
      enabled: true,
      source: `
local RS = game:GetService("ReplicatedStorage")
local remote = Instance.new("RemoteEvent")
remote.Name = "Powitanie"
remote.Parent = RS
remote.OnServerEvent:Connect(function(player, text) print("od gracza " .. text) end)
game.Players.PlayerAdded:Connect(function(player)
  player.CharacterAdded:Connect(function(char)
    char.Humanoid.WalkSpeed = 24
    char:WaitForChild("Humanoid").JumpPower = 70
  end)
  remote:FireClient(player, "czesc")
end)
local n = 0
local c
c = game:GetService("RunService").Heartbeat:Connect(function(dt)
  n += 1
  if n == 5 then c:Disconnect() print("5 klatek") end
end)
local cd = Instance.new("ClickDetector", workspace.Guzik)
cd.MouseClick:Connect(function(player) print("klik " .. player.Name) end)
local p = Instance.new("Part")
p.Name = "Chwilowy"
p.Parent = workspace
game.Debris:AddItem(p, 0.5)
`,
    },
  ];
  const r = run(w);
  r.join("a", true);
  r.advance(1);
  assert.deepEqual(r.errors, []);
  assert.ok(w.parts.find((p) => p.name === "Guzik")!.click, "ClickDetector robi klocek klikalnym");
  assert.ok(r.sent.some((m) => m.type === "cev" || JSON.stringify(m.msg ?? "").includes("Powitanie")), "FireClient wysłał zdarzenie");
  assert.ok(r.sent.some((m) => m.type === "partRemove"), "Debris usunął klocek");
  r.done();
});

test("Roblox po stronie gracza: UserInputService i RemoteEvent:FireServer", () => {
  const sent: unknown[][] = [];
  const logs: string[] = [];
  const engine = new LuaEngine({ log: (t: string, error?: boolean) => error && logs.push(t) } as unknown as ScriptHost);
  engine.defineFunctions({ fireServer: (...a) => void sent.push(a), myName: () => "Ala" });
  installObjects(engine, { ui: new UiTree(), moduleSource: () => undefined });
  engine.runScript(
    "klient",
    `local remote = game:GetService("ReplicatedStorage"):WaitForChild("Skok")
game:GetService("UserInputService").InputBegan:Connect(function(input, typing)
  if input.KeyCode == Enum.KeyCode.E then remote:FireServer(game.Players.LocalPlayer, 5) end
end)`,
  );
  engine.fireNet("key:E");
  assert.deepEqual(logs, []);
  assert.deepEqual(sent, [["Skok", "Ala", 5]]);
  engine.close();
});

test("Roblox: Raycast, PathfindingService + NPC MoveTo, DataStoreService, obrót X/Z", () => {
  const w = emptyWorld();
  w.parts.push(
    makePart({ name: "Cel", x: 20, y: 3, z: 0, sx: 2, sy: 6, sz: 6 }),
    makePart({ name: "Mur", x: 0, y: 4, z: 20, sx: 12, sy: 8, sz: 2 }),
    makePart({ name: "Bot", kind: "npc", x: 0, y: 2.6, z: 30, sx: 2, sy: 5, sz: 1 }),
    makePart({ name: "Klapa", x: 30, y: 5, z: 30 }),
  );
  w.scripts = [
    {
      id: "s",
      name: "Skrypt",
      type: "lua",
      enabled: true,
      source: `
local hit = workspace:Raycast(Vector3.new(0, 3, 0), Vector3.new(100, 0, 0))
print(hit.Instance.Name, math.floor(hit.Distance), hit.Normal.X)
assert(hit.Instance.Name == "Cel" and math.floor(hit.Distance) == 19 and hit.Normal.X < -0.9)
local params = RaycastParams.new()
params.FilterDescendantsInstances = { workspace.Cel }
assert(workspace:Raycast(Vector3.new(0, 3, 0), Vector3.new(100, 0, 0), params) == nil)

local path = game:GetService("PathfindingService"):CreatePath()
path:ComputeAsync(Vector3.new(0, 0, 30), Vector3.new(0, 0, 10))
assert(path.Status == Enum.PathStatus.Success)
local wide = 0
for _, p in ipairs(path:GetWaypoints()) do wide = math.max(wide, math.abs(p.Position.X)) end
assert(wide > 6, "droga omija mur, a nie idzie przez niego: " .. wide)

workspace.Klapa.CFrame = workspace.Klapa.CFrame * CFrame.Angles(math.rad(30), 0, math.rad(15))

game.Players.PlayerAdded:Connect(function(player)
  local store = game:GetService("DataStoreService"):GetDataStore("Monety")
  assert(store:GetAsync("rekord") == nil)
  store:SetAsync("Player_" .. player.UserId, { monety = 7 })
  assert(store:GetAsync("Player_" .. player.UserId).monety == 7)
  assert(store:IncrementAsync("rekord", 3) == 3)
end)

local bot = workspace.Bot
local hum = bot:FindFirstChild("Humanoid")
hum.MoveToFinished:Connect(function(ok) print("doszedł") end)
hum:MoveTo(Vector3.new(8, 0, 30))
`,
    },
  ];
  const r = run(w);
  r.join("a", true);
  r.advance(2);
  assert.deepEqual(r.errors, []);
  const bot = w.parts.find((p) => p.name === "Bot")!;
  assert.ok(Math.abs(bot.x - 8) < 1.5, "NPC doszedł: x=" + bot.x);
  const flap = w.parts.find((p) => p.name === "Klapa")!;
  assert.equal(Math.round(flap.rx!), 30);
  assert.equal(Math.round(flap.rz!), 15);
  r.done();
});

test("Roblox: fizyka ze skryptu - Anchored, Velocity, ApplyImpulse, WeldConstraint, HingeConstraint z silnikiem", () => {
  const w = emptyWorld();
  w.parts.push(
    makePart({ name: "Skrzynia", x: 0, y: 20, z: 10, sx: 2, sy: 2, sz: 2 }),
    makePart({ name: "Doczepka", x: 2, y: 20, z: 10, sx: 2, sy: 2, sz: 2 }),
    makePart({ name: "Pocisk", x: 30, y: 1, z: 0, sx: 2, sy: 2, sz: 2 }),
    makePart({ name: "Os", x: -30, y: 10, z: 0, sx: 1, sy: 1, sz: 1 }),
    makePart({ name: "Smiglo", x: -30, y: 12, z: 0, sx: 10, sy: 1, sz: 1 }),
  );
  w.scripts = [
    {
      id: "s",
      name: "Skrypt",
      type: "lua",
      enabled: true,
      source: `
local a, b = workspace.Skrzynia, workspace.Doczepka
local weld = Instance.new("WeldConstraint")
weld.Part0 = a
weld.Part1 = b
weld.Parent = a
a.Anchored = false
b.Anchored = false

local p = workspace.Pocisk
p.Anchored = false
assert(p.Mass > 0)
p.AssemblyLinearVelocity = Vector3.new(0, 80, 0)
p:ApplyImpulse(Vector3.new(0, 0, p.Mass * 10))
assert(p.Velocity.Y > 70)

local blade = workspace.Smiglo
local hinge = Instance.new("HingeConstraint")
local a0, a1 = Instance.new("Attachment", workspace.Os), Instance.new("Attachment", blade)
a0.Position, a1.Position = Vector3.new(0, 2, 0), Vector3.new(0, 0, 0)
hinge.Attachment0, hinge.Attachment1 = a0, a1
hinge.ActuatorType = Enum.ActuatorType.Motor
hinge.AngularVelocity = 3
hinge.Parent = blade
blade.Anchored = false
`,
    },
  ];
  const r = run(w);
  r.join("a", true);
  r.advance(0.3);
  const get = (name: string) => w.parts.find((p) => p.name === name)!;
  assert.deepEqual(r.errors, []);
  assert.ok(get("Pocisk").y > 8, "poleciał w górę: " + get("Pocisk").y);
  r.advance(3);
  assert.deepEqual(r.errors, []);
  const [a, b] = [get("Skrzynia"), get("Doczepka")];
  assert.ok(a.y < 2, "spadła: " + a.y);
  assert.ok(Math.abs(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) - 2) < 0.1, "spaw trzyma odległość");
  assert.ok(Math.abs(get("Smiglo").y - 12) < 0.5, "śmigło wisi: " + get("Smiglo").y);
  assert.ok(Math.abs(get("Smiglo").ry) > 5, "silnik obraca śmigło: " + get("Smiglo").ry);
  r.done();
});

test("Roblox: SubtractAsync wycina dziurę (przechodzi przez nią promień), UnionAsync łączy, MeshId kopiuje kształt", () => {
  const w = emptyWorld();
  w.parts.push(
    makePart({ name: "Mur", x: 0, y: 5, z: 20, sx: 12, sy: 10, sz: 2 }),
    makePart({ name: "Dziura", x: 0, y: 3, z: 20, sx: 4, sy: 6, sz: 6 }),
    makePart({ name: "A", x: 30, y: 2, z: 0, sx: 4, sy: 4, sz: 4 }),
    makePart({ name: "B", x: 32, y: 4, z: 0, sx: 4, sy: 4, sz: 4, shape: "sphere" }),
  );
  w.scripts = [
    {
      id: "s",
      name: "Skrypt",
      type: "lua",
      enabled: true,
      source: `
local wall = workspace.Mur
local door = wall:SubtractAsync({ workspace.Dziura })
door.Name = "Brama"
door.Parent = workspace
workspace.Dziura:Destroy()
wall:Destroy()
local function ray(x) return workspace:Raycast(Vector3.new(x, 3, 0), Vector3.new(0, 0, 40)) end
assert(ray(0) == nil, "przez dziurę")
assert(ray(4) and ray(4).Instance.Name == "Brama", "w mur obok dziury")

local blob = workspace.A:UnionAsync({ workspace.B })
blob.Parent = workspace
assert(blob.Size.X > 4.5 and blob.Size.Y > 5.5, "obwiednia obu")
local copy = Instance.new("MeshPart")
copy.MeshId = blob.MeshId
copy.Parent = workspace
`,
    },
  ];
  const r = run(w);
  r.join("a", true);
  r.advance(0.3);
  assert.deepEqual(r.errors, []);
  assert.equal(r.sent.filter((m) => m.type === "meshAdd").length, 2);
  const gate = [...(r.sim as unknown as { partsById: Map<string, { name: string; union?: unknown[] }> }).partsById.values()].find((p) => p.name === "Brama")!;
  assert.equal(gate.union?.length, 2);
  r.done();
});
