// Testy API Lua nad drzewem obiektów (instRuntime / instPrelude / instQuery / instScripts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { InstanceTree } from "../inst/index.ts";
import { LuaEngine, type LuaValue, type ScriptHost } from "./lua.ts";
import { installObjects, UiTree } from "./objects.ts";
import { installInstanceApi, type InstRuntimeOptions } from "./instRuntime.ts";
import { collectScripts, parseLuaError, runTreeScripts, scriptSide } from "./instScripts.ts";
import { API_GLOBALS, API_STATICS, API_TYPES, apiMembers, instApiMarkdown } from "./instApiDesc.ts";

function makeHost() {
  const log: string[] = [];
  const host = {
    say: (t: string) => log.push("say:" + t), tell: () => {}, log: (t: string, e?: boolean) => log.push((e ? "err:" : "") + t),
    setPart: () => {}, movePart: () => {}, getPart: () => null, kill: () => {}, teleport: () => {}, playerName: (p: string) => "G_" + p,
    players: () => ["a", "b"], playerPosition: () => ({ x: 0, y: 0, z: 0 }), getScore: () => 0, setScore: () => {}, setSpeed: () => {}, setJump: () => {},
    giveTool: () => true, removeTool: () => {}, hasTool: () => false, damage: () => {}, heal: () => {}, getHealth: () => 100, setHealth: () => {},
    setCharacter: () => {}, playAnimation: () => {}, stopAnimation: () => {}, npcAnimation: () => {}, setSky: () => {},
  } as unknown as ScriptHost;
  return { host, log };
}

function setup(opts: Partial<InstRuntimeOptions> = {}, extra?: (e: LuaEngine) => void) {
  const tree = opts.tree ?? new InstanceTree();
  const { host, log } = makeHost();
  const engine = new LuaEngine(host);
  extra?.(engine);
  installObjects(engine, { ui: new UiTree(), moduleSource: () => undefined });
  const rt = installInstanceApi(engine, { tree, ...opts });
  const run = (src: string, name = "t") => engine.runScript(name, src);
  const tick = (n = 1) => { for (let i = 0; i < n; i++) engine.tick(); };
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const ws = tree.service("Workspace");
  const errors = () => log.filter((l) => l.startsWith("err:"));
  return { tree, engine, rt, log, run, tick, sleep, ws, errors };
}

test("podstawy: workspace, Instance.new, Parent, nawigacja", () => {
  const { tree, run, log, errors } = setup();
  run(`
    local m = Instance.new("Model") m.Name = "Dom" m.Parent = workspace
    local p = Instance.new("Part")
    p.Name = "Cegla"
    p.Position = Vector3.new(1, 2, 3)
    p.Parent = m
    print(workspace.Dom.Cegla.Position.Y, p.Parent == m, p.ClassName, #workspace:GetChildren())
    print(game.Workspace == workspace, game:GetService("Workspace") == workspace, typeof(p), p:IsA("BasePart"), p:IsA("Model"), p:IsA("Instance"))
    print(workspace:FindFirstChild("Cegla"), workspace:FindFirstChild("Cegla", true) == p, #workspace:GetDescendants(), p:GetFullName())
    print(p:IsDescendantOf(workspace), workspace:IsAncestorOf(p), p:FindFirstAncestor("Dom") == m, p:FindFirstAncestorOfClass("Model") == m, m:FindFirstChildWhichIsA("BasePart") == p, m:FindFirstChildOfClass("Part") == p)
  `);
  assert.deepEqual(errors(), []);
  assert.deepEqual(log, ["2 true Part 1", "true true Instance true false true", "nil true 2 Workspace.Dom.Cegla", "true true true true true true"]);
  assert.ok(tree.findByPath("Workspace/Dom/Cegla"));
});

test("właściwości: typy (Vector3, kolor, obrót, CFrame, enum), błędy po polsku", () => {
  const { run, log, errors, tree, ws } = setup();
  const part = tree.create("Part", ws, { props: { Name: "P" } });
  run(`
    local p = workspace.P
    p.Size = Vector3.new(2, 3, 4)
    p.Color = Color3.fromRGB(255, 0, 0)
    p.Transparency = 0.5
    p.Anchored = false
    p.Material = Enum.Material.Neon
    p.Shape = Enum.PartType.Ball
    p.Rotation = Vector3.new(0, 90, 0)
    print(p.Size.X, p.Size.Y, p.Size.Z, p.Color, p.Transparency, p.Anchored, p.Material, p.Shape)
    p.CFrame = CFrame.new(5, 6, 7) * CFrame.Angles(0, math.rad(45), 0)
    print(p.Position.X, p.Position.Y, p.Position.Z, math.floor(p.Rotation.Y + 0.5), math.floor(p.CFrame.Position.X))
    print(pcall(function() p.Nope = 1 end))
    print(pcall(function() p.Size = "x" end))
    print(pcall(function() Instance.new("NieMaTakiej") end))
    print(p.Nope)
  `);
  assert.equal(part.str("Color"), "#ff0000");
  assert.deepEqual(part.vec3("Position"), [5, 6, 7]);
  assert.equal(part.str("Material"), "neon");
  assert.equal(part.str("Shape"), "sphere");
  assert.equal(part.bool("Anchored"), false);
  assert.deepEqual(errors(), []);
  assert.equal(log[0], "2 3 4 #ff0000 0.5 false neon sphere");
  assert.equal(log[1], "5 6 7 45 5");
  assert.match(log[2], /^false\s.*„Nope” nie jest właściwością/);
  assert.match(log[3], /^false/);
  assert.match(log[4], /^false\s.*NieMaTakiej/);
  assert.equal(log[5], "nil");
});

test("Clone, Destroy, ClearAllChildren, ref", () => {
  const { run, log, errors, tree, ws } = setup();
  const m = tree.create("Model", ws, { props: { Name: "M" } });
  tree.create("Part", m, { props: { Name: "A" } });
  tree.create("Part", m, { props: { Name: "B" } });
  run(`
    local copy = workspace.M:Clone()
    print(copy.Parent == nil, #copy:GetChildren(), copy.Name)
    copy.Parent = workspace
    copy.Name = "M2"
    print(#workspace:GetChildren(), workspace.M2.A.Name)
    workspace.M:ClearAllChildren()
    print(#workspace.M:GetChildren())
    copy:Destroy()
    print(workspace:FindFirstChild("M2"))
    local v = Instance.new("ObjectValue") v.Value = workspace.M v.Parent = workspace
    print(workspace.ObjectValue.Value == workspace.M)
  `);
  assert.deepEqual(errors(), []);
  assert.deepEqual(log, ["true 2 M", "2 A", "0", "nil", "true"]);
  assert.equal(tree.findAll((i) => i.name === "M2").length, 0);
});

test("zdarzenia: Changed, ChildAdded, DescendantAdded, Destroying, AncestryChanged, atrybuty", () => {
  const { run, log, errors, tree, ws, tick } = setup();
  const m = tree.create("Model", ws, { props: { Name: "M" } });
  const p = tree.create("Part", m, { props: { Name: "P" } });
  run(`
    local m, p = workspace.M, workspace.M.P
    m.ChildAdded:Connect(function(c) print("child+", c.Name) end)
    m.ChildRemoved:Connect(function(c) print("child-", c.Name) end)
    workspace.DescendantAdded:Connect(function(d) print("desc+", d.Name) end)
    p.Changed:Connect(function(prop) print("changed", prop) end)
    p:GetPropertyChangedSignal("Transparency"):Connect(function() print("transp", p.Transparency) end)
    p:GetAttributeChangedSignal("hp"):Connect(function() print("hp", p:GetAttribute("hp")) end)
    p.AttributeChanged:Connect(function(n) print("attr", n) end)
    p.AncestryChanged:Connect(function(_, parent) print("anc", parent and parent.Name or "nil") end)
    p.Destroying:Connect(function() print("bye") end)
  `);
  tick();
  tree.create("Part", m, { props: { Name: "Q" } });
  tick();
  tree.setProp(p, "Transparency", 0.4);
  tick();
  tree.setProp(p, "Size", [2, 2, 2]);
  tree.setAttr(p, "hp", 7);
  tick();
  tree.setParent(p, ws);
  tick();
  tree.setParent(p, m);
  tick();
  tree.destroy(p);
  tick(2);
  assert.deepEqual(errors(), []);
  assert.deepEqual(log, [
    "child+ Q", "desc+ Q",
    "changed Transparency", "transp 0.4",
    "changed Size", "attr hp", "hp 7",
    "child- P", "anc Workspace",
    "child+ P", "anc M",
    "bye", "child- P",
  ]);
});

test("Value: Changed podaje nową wartość; Touched, ClickDetector i ProximityPrompt (stary silnik i nowe API)", () => {
  const { run, log, errors, tree, ws, tick, engine, rt } = setup();
  const door = tree.create("Part", ws, { props: { Name: "Drzwi" } });
  tree.create("ClickDetector", door);
  tree.create("ProximityPrompt", door, { props: { ActionText: "Otworz" } });
  const v = tree.create("NumberValue", ws, { props: { Name: "Licznik" } });
  run(`
    local d = workspace.Drzwi
    d.Touched:Connect(function(hit) print("touch", hit) end)
    d.ClickDetector.MouseClick:Connect(function(pl) print("click", pl) end)
    d.ProximityPrompt.Triggered:Connect(function(pl) print("prompt", pl) end)
    workspace.Licznik.Changed:Connect(function(val) print("val", val) end)
    onTouch("Drzwi", function(p) print("stare onTouch", p) end)
    onPartClick(function(p, name) print("stare onPartClick", p, name) end)
  `);
  tick();
  engine.touched("Drzwi", "gracz1");
  engine.fire("partClick", "gracz2", "Drzwi");
  rt.touched(door.id, "gracz3");
  rt.clicked(door.id, "gracz4");
  tree.setProp(v, "Value", 5);
  tick(2);
  assert.deepEqual(errors(), []);
  // jedna droga: sygnały obiektów (Touched, MouseClick, Triggered) idą tylko z rt.touched / rt.clicked, stare funkcje tylko ze starych zdarzeń silnika
  assert.deepEqual(log.sort(), ["click gracz4", "prompt gracz4", "stare onPartClick gracz2 Drzwi", "stare onTouch gracz1", "touch gracz3", "val 5"]);
});

test("Raycast, obszary, dotykanie i droga", () => {
  const { run, log, errors, tree, ws } = setup();
  tree.create("Part", ws, { props: { Name: "Podloga", Position: [0, -0.5, 0], Size: [100, 1, 100] } });
  tree.create("Part", ws, { props: { Name: "Sciana", Position: [0, 5, 10], Size: [10, 10, 2] } });
  tree.create("Part", ws, { props: { Name: "Obok", Position: [0, 5, 11.5], Size: [2, 2, 2] } });
  run(`
    local r = workspace:Raycast(Vector3.new(0, 5, 0), Vector3.new(0, 0, 50))
    print(r and r.Instance.Name, r and math.floor(r.Distance + 0.5), r and r.Normal.Z)
    local down = workspace:Raycast(Vector3.new(30, 10, 30), Vector3.new(0, -20, 0))
    print(down.Instance.Name, down.Position.Y)
    local params = RaycastParams.new()
    params.FilterDescendantsInstances = { workspace.Sciana }
    local through = workspace:Raycast(Vector3.new(0, 5, 0), Vector3.new(0, 0, 50), params)
    print(through.Instance.Name)
    params.FilterType = Enum.RaycastFilterType.Include
    print(workspace:Raycast(Vector3.new(0, 5, 0), Vector3.new(0, 0, 50), params).Instance.Name)
    print(#workspace:GetPartBoundsInBox(CFrame.new(0, 5, 11), Vector3.new(4, 4, 4)))
    print(#workspace:GetPartBoundsInRadius(Vector3.new(0, 5, 11.5), 0.5), #workspace:GetPartBoundsInRadius(Vector3.new(50, 50, 50), 1))
    print(#workspace.Sciana:GetTouchingParts(), workspace.Sciana:GetTouchingParts()[1].Name, #workspace:GetPartsInPart(workspace.Obok))
    local path = game:GetService("PathfindingService"):CreatePath()
    path:ComputeAsync(Vector3.new(-20, 3, -20), Vector3.new(20, 3, -20))
    print(path.Status == Enum.PathStatus.Success, #path:GetWaypoints() > 2)
  `);
  assert.deepEqual(errors(), []);
  assert.equal(log[0], "Sciana 9 -1");
  assert.equal(log[1], "Podloga 0");
  assert.equal(log[2], "Obok");
  assert.equal(log[3], "Sciana");
  assert.equal(log[4], "2");
  assert.equal(log[5], "2 0");
  assert.match(log[6], /^2 \w+ 1$/);
  assert.equal(log[7], "true true");
});

test("Tween: dowolna właściwość, Completed, Cancel", async () => {
  const { run, log, errors, tree, ws, tick, sleep } = setup();
  const p = tree.create("Part", ws, { props: { Name: "Winda" } });
  run(`
    local p = workspace.Winda
    local tw = game:GetService("TweenService"):Create(p, TweenInfo.new(0.1, Enum.EasingStyle.Linear), { Position = Vector3.new(0, 10, 0), Transparency = 1, Color = Color3.fromRGB(255, 0, 0) })
    tw.Completed:Connect(function(state) print("done", state.Name) end)
    print(tw.PlaybackState.Name)
    tw:Play()
    print(tw.PlaybackState.Name)
  `);
  for (let i = 0; i < 10; i++) {
    await sleep(30);
    tick();
  }
  assert.deepEqual(errors(), []);
  assert.deepEqual(log, ["Begin", "Playing", "done Completed"]);
  assert.deepEqual(p.vec3("Position"), [0, 10, 0]);
  assert.equal(p.num("Transparency"), 1);
  assert.equal(p.str("Color"), "#ff0000");
  run(`
    local tw = game:GetService("TweenService"):Create(workspace.Winda, TweenInfo.new(5), { Position = Vector3.new(100, 0, 0) })
    tw:Play() wait(0.05) tw:Cancel() print(tw.PlaybackState.Name)
  `);
  await sleep(30);
  tick(); await sleep(60); tick();
  assert.ok(log.includes("Cancelled"), log.join("|"));
  assert.ok(p.vec3("Position")[0] < 100);
});

test("CollectionService: znaczniki i zdarzenia", () => {
  const { run, log, errors, tree, ws, tick } = setup();
  tree.create("Part", ws, { props: { Name: "A" } });
  tree.create("Part", ws, { props: { Name: "B" } });
  run(`
    local cs = game:GetService("CollectionService")
    cs:GetInstanceAddedSignal("Moneta"):Connect(function(i) print("add", i.Name) end)
    cs:GetInstanceRemovedSignal("Moneta"):Connect(function(i) print("rem", i.Name) end)
    workspace.A:AddTag("Moneta")
    workspace.B:AddTag("Moneta")
    workspace.B:AddTag("Inny")
    print(#cs:GetTagged("Moneta"), cs:HasTag(workspace.A, "Moneta"), #workspace.B:GetTags())
    workspace.A:RemoveTag("Moneta")
    print(#cs:GetTagged("Moneta"))
    local n = Instance.new("Part") n.Name = "C" n:AddTag("Moneta") n.Parent = workspace
    print(#cs:GetTagged("Moneta"))
  `);
  tick(2);
  assert.deepEqual(errors(), []);
  assert.deepEqual(log.slice(0, 3), ["2 true 2", "1", "2"]);
  assert.deepEqual(log.slice(3).sort(), ["add A", "add B", "add C", "rem A"]);
});

test("RemoteEvent i RemoteFunction między serwerem a graczem (po nazwie)", async () => {
  const stree = new InstanceTree();
  const ctree = new InstanceTree();
  for (const t of [stree, ctree]) {
    t.create("RemoteEvent", t.service("ReplicatedStorage"), { props: { Name: "Kup" } });
    t.create("RemoteFunction", t.service("ReplicatedStorage"), { props: { Name: "Pytaj" } });
  }
  const server = setup({ tree: stree, side: "server" });
  const clientHost = makeHost();
  const clientEngine = new LuaEngine(clientHost.host);
  // klient: fireServer / myName jak w prawdziwej grze; wysyła do silnika serwera jako (gracz, ...args)
  clientEngine.defineFunctions({ fireServer: (name, ...a) => void server.engine.fireNet(String(name), ["gracz1", ...a]), myName: () => "gracz1" });
  server.engine.defineFunctions({ fireClient: (p, name, ...a) => void clientEngine.fireNet(String(name), a as LuaValue[]) });
  installObjects(clientEngine, { ui: new UiTree(), moduleSource: () => undefined });
  installInstanceApi(clientEngine, { tree: ctree, side: "client" });
  server.run(`
    local remote = game.ReplicatedStorage.Kup
    remote.OnServerEvent:Connect(function(player, what, n) print("serwer dostal", player, what, n) remote:FireClient(player, "ok", n * 2) end)
    game.ReplicatedStorage.Pytaj.OnServerInvoke = function(player, a, b) return a + b end
  `);
  clientEngine.runScript("c", `
    local remote = game.ReplicatedStorage.Kup
    remote.OnClientEvent:Connect(function(msg, n) print("klient dostal", msg, n) end)
    remote:FireServer("miecz", 21)
    spawn(function() print("odp", game.ReplicatedStorage.Pytaj:InvokeServer(2, 3)) end)
  `);
  for (let i = 0; i < 8; i++) {
    await server.sleep(20);
    server.tick();
    clientEngine.tick();
  }
  assert.deepEqual(server.errors(), []);
  assert.deepEqual(clientHost.log.filter((l) => l.startsWith("err")), []);
  assert.deepEqual(server.log, ["serwer dostal gracz1 miecz 21"]);
  assert.deepEqual(clientHost.log, ["klient dostal ok 42", "odp 5"]);
});

test("require: ModuleScript jako obiekt, po nazwie i ze starego formatu; moduł wykonuje się raz; script.Parent", () => {
  const tree = new InstanceTree();
  const rs = tree.service("ReplicatedStorage");
  tree.create("ModuleScript", rs, { props: { Name: "Sklep", Source: `print("start modulu", script.Name) local M = {} M.cena = 7 return M` } });
  const old = tree.create("Script", tree.service("ServerScriptService"), { props: { Name: "Stary", Enabled: false, Source: "return { x = 1 }" } });
  const { run, log, errors } = setup({ tree, legacyModuleSource: (n) => (n === "Dawny" ? "return { z = 9 }" : undefined) });
  run(`
    local a = require(game.ReplicatedStorage.Sklep)
    local b = require("Sklep")
    print(a.cena, a == b, require("Stary").x, require("Dawny").z)
    print(pcall(require, workspace))
  `);
  assert.equal(errors().length, 0, errors().join("|"));
  assert.equal(log[0], "start modulu Sklep");
  assert.equal(log[1], "7 true 1 9");
  assert.match(log[2], /^false/);
  void old;
});

test("drużyny jako obiekty i automatyczne przydzielanie", () => {
  const tree = new InstanceTree();
  tree.create("Team", tree.service("Teams"), { props: { Name: "Czerwoni", TeamColor: "#ff0000" } });
  tree.create("Team", tree.service("Teams"), { props: { Name: "Niebiescy", AutoAssignable: false } });
  const { run, log, errors, engine, tick } = setup({ tree });
  run(`
    local teams = game.Teams
    print(#teams:GetTeams(), teams.Czerwoni.TeamColor)
    teams.Czerwoni.PlayerAdded:Connect(function(p) print("dolaczyl", p) end)
    onPlayerJoin(function(p) print("team", p.Team) end)
    teams.Niebiescy.PlayerAdded:Connect(function(p) print("niebieski", p) end)
  `);
  tick();
  engine.playerJoined("p1");
  run(`local p = getPlayers()[2] p.Team = game.Teams.Niebiescy print(p.Team, game.Teams:GetTeamFromPlayer(p).Name, #game.Teams.Niebiescy:GetPlayers())`);
  tick(2);
  assert.deepEqual(errors(), []);
  assert.deepEqual(log, ["2 #ff0000", "dolaczyl p1", "team Czerwoni", "niebieski b", "Niebiescy Niebiescy 1"]);
});

test("limity: za dużo obiektów, za dużo zmian, zapis Source, nazwy danych", () => {
  const { run, log, tree, ws, tick, rt } = setup({ limits: { maxCreated: 5, maxWritesPerTick: 30 } });
  tree.create("Script", ws, { props: { Name: "Obcy", Source: "x" } });
  run(`
    held = {}
    for i = 1, 8 do local ok, e = pcall(Instance.new, "Part") if not ok then print("limit", i, e) break end held[#held + 1] = e end
    for _, h in ipairs(held) do h:Destroy() end
    print(pcall(function() workspace.Obcy.Source = "print(1)" end))
    print(pcall(function() workspace:SetAttribute("_ukryte", 1) end))
  `);
  tick();
  assert.match(log[0], /^limit 6 .*za dużo obiektów/);
  assert.match(log[1], /^false.*Source/);
  assert.match(log[2], /^false.*zarezerwowane/);
  run(`local p = Instance.new("Part") p.Parent = workspace for i = 1, 100 do p.Position = Vector3.new(i, 0, 0) end`);
  assert.ok(log.some((l) => l.startsWith("err:") && l.includes("za dużo zmian")), log.join("|"));
  assert.ok(rt.throttled > 0);
  tick();
  run(`workspace.Part.Position = Vector3.new(1, 2, 3) print("po ticku znowu mozna")`);
  assert.equal(log.at(-1), "po ticku znowu mozna");
});

test("stare funkcje i obiekty zostają (zgodność wsteczna po zainstalowaniu API obiektów)", () => {
  const { engine, run, log, errors } = setup();
  run(`
    onPlayerJoin(function(p) say("Hej " .. playerName(p)) end)
    onTouch("Meta", function(p) setColor("Meta", "#ff0000") addScore(p, 1) end)
    print(Players.PlayerAdded ~= nil, game:GetService("Players") == Players, game.Players == Players, type(StarterGui), task.wait ~= nil, game:GetService("RunService"):IsServer())
    every(1, function() end)
    local rs = game:GetService("ReplicatedStorage")
    print(rs.Name, rs.ClassName)
  `);
  engine.playerJoined("a");
  engine.touched("Meta", "a");
  assert.deepEqual(errors(), []);
  assert.deepEqual(log, ["true true true table true true", "ReplicatedStorage ReplicatedStorage", "say:Hej G_a"]);
});

test("opis API (instApiDesc) zgadza się z prawdziwym środowiskiem Lua: każdy opisany element istnieje", () => {
  const { run, log, tree, ws } = setup();
  const part = tree.create("Part", ws, { props: { Name: "P" } });
  tree.create("Model", ws, { props: { Name: "M" } });
  tree.create("ClickDetector", part);
  tree.create("ProximityPrompt", part);
  const rs = tree.service("ReplicatedStorage");
  for (const c of ["RemoteEvent", "RemoteFunction", "BindableEvent", "BindableFunction"]) tree.create(c, rs, { props: { Name: c } });
  tree.create("Team", tree.service("Teams"), { props: { Name: "T" } });
  tree.create("Script", ws, { props: { Name: "S" } });
  const samples: Record<string, string> = {
    Instance: "workspace.P", BasePart: "workspace.P", Model: "workspace.M", DataModel: "game", Workspace: "workspace",
    ClickDetector: "workspace.P.ClickDetector", ProximityPrompt: "workspace.P.ProximityPrompt",
    RemoteEvent: "game.ReplicatedStorage.RemoteEvent", RemoteFunction: "game.ReplicatedStorage.RemoteFunction",
    BindableEvent: "game.ReplicatedStorage.BindableEvent", BindableFunction: "game.ReplicatedStorage.BindableFunction",
    Team: "game.Teams.T", Teams: "game.Teams", LuaSourceContainer: "workspace.S",
    RaycastResult: 'workspace:Raycast(Vector3.new(0, 5, 0), Vector3.new(0, -50, 0))',
    RaycastParams: "RaycastParams.new()", Signal: "workspace.Changed", Connection: "workspace.Changed:Connect(function() end)",
    Path: 'game:GetService("PathfindingService"):CreatePath()',
    Tween: 'game:GetService("TweenService"):Create(workspace.P, TweenInfo.new(1), { Transparency = 1 })',
    TweenService: 'game:GetService("TweenService")', CollectionService: 'game:GetService("CollectionService")',
    PathfindingService: 'game:GetService("PathfindingService")', Debris: 'game:GetService("Debris")', RunService: 'game:GetService("RunService")',
    Vector3: "Vector3.new(1, 2, 3)", CFrame: "CFrame.new(1, 2, 3)",
  };
  const skipProps = new Set(["BrickColor", "Material", "OnServerInvoke", "OnClientInvoke", "OnInvoke", "FilterDescendantsInstances", "FilterType", "IgnoreWater", "RespectCanCollide", "Instance", "Status", "PlaybackState"]);
  const missing: string[] = [];
  for (const t of API_TYPES) {
    const expr = samples[t.name];
    assert.ok(expr, "brak przykładu dla typu " + t.name);
    for (const m of t.members) {
      if (skipProps.has(m.name) && m.kind === "property") continue;
      const probe = m.kind === "method" ? `type(o.${m.name}) == "function"` : m.kind === "event" ? `o.${m.name} ~= nil and type(o.${m.name}.Connect) == "function"` : `o.${m.name} ~= nil`;
      log.length = 0;
      run(`local o = ${expr}\nif o == nil then print("NOOBJ") else print(${probe}) end`, "probe");
      if (log[0] !== "true") missing.push(`${t.name}.${m.name} -> ${log[0]}`);
    }
  }
  for (const g of API_GLOBALS) {
    log.length = 0;
    run(`print(${g.name} ~= nil)`, "probe");
    if (log[0] !== "true") missing.push("globalne " + g.name);
  }
  for (const t of API_STATICS) {
    for (const m of t.members) {
      log.length = 0;
      run(`print(${t.name}.${m.name} ~= nil)`, "probe");
      if (log[0] !== "true") missing.push(`${t.name}.${m.name}`);
    }
  }
  assert.deepEqual(missing, []);
  assert.ok(apiMembers("Part").some((m) => m.name === "Position" && m.kind === "property"));
  assert.ok(apiMembers("Part").some((m) => m.name === "Touched" && m.kind === "event"));
  assert.ok(instApiMarkdown().includes("Raycast"));
});

test("skrypty z drzewa: kto je uruchamia, kolejność, script.Parent, włączanie później, błędy", () => {
  const tree = new InstanceTree();
  const ws = tree.service("Workspace");
  const sss = tree.service("ServerScriptService");
  const part = tree.create("Part", ws, { props: { Name: "Klocek" } });
  tree.create("Script", sss, { props: { Name: "B", Source: 'print("B", script.Parent.Name)' } });
  tree.create("Script", sss, { props: { Name: "A", Source: 'print("A")' }, attrs: { _order: 0 } });
  tree.create("Script", part, { props: { Name: "W", Source: 'print("W", script.Parent.Name, script.Name)' } });
  tree.create("Script", sss, { props: { Name: "Off", Enabled: false, Source: 'print("Off")' } });
  tree.create("LocalScript", tree.service("StarterPlayer"), { props: { Name: "L", Source: 'print("L")' } });
  tree.create("Script", tree.service("StarterPlayer"), { props: { Name: "Zly", Source: 'print("Zly")' } });
  tree.create("ModuleScript", tree.service("ReplicatedStorage"), { props: { Name: "Mod", Source: "return 1" } });
  tree.create("Script", tree.service("ServerStorage"), { props: { Name: "Magazyn", Source: 'print("M")' } });
  const placeSvc = tree.service("Places");
  const place = tree.create("Place", placeSvc, { props: { Name: "Lobby" } });
  tree.create("Script", place, { props: { Name: "PL", Source: 'print("PL")' } });
  tree.create("Script", place, { props: { Name: "PA", AllPlaces: true, Source: 'print("PA")' } });
  assert.deepEqual(collectScripts(tree, "server").map((s) => s.name), ["A", "W", "B", "PA"]);
  assert.deepEqual(collectScripts(tree, "client").map((s) => s.name), ["L"]);
  assert.deepEqual(collectScripts(tree, "server", place.id).map((s) => s.name), ["PL", "PA"]);
  assert.equal(scriptSide(tree, tree.findAll((i) => i.name === "Mod")[0]), null);

  const { engine, rt, log, tick, errors } = setup({ tree });
  const running = runTreeScripts(engine, rt);
  tick();
  assert.deepEqual(log, ["A", "W Klocek W", "B ServerScriptService", "PA"]);
  // włączenie później i nowy skrypt
  tree.setProp(tree.findAll((i) => i.name === "Off")[0], "Enabled", true);
  tree.create("Script", ws, { props: { Name: "Nowy", Source: 'print("Nowy")' } });
  tree.create("Script", sss, { props: { Name: "Blad", Source: 'local x = nil\nprint(x.pole)' } });
  tick();
  assert.deepEqual(log.slice(4, 6), ["Off", "Nowy"]);
  const err = errors()[0];
  const parsed = parseLuaError(err);
  assert.equal(parsed?.line, 2);
  assert.equal(running.scriptOfChunk(parsed!.chunk), tree.findAll((i) => i.name === "Blad")[0].id);
});

test("Model:PivotTo z obrotem obraca model wokół środka; Weld: Part0 / Part1", () => {
  const { run, errors, tree, ws, log } = setup();
  const m = tree.create("Model", ws, { props: { Name: "M" } });
  const a = tree.create("Part", m, { props: { Name: "A", Position: [-5, 0, 0], Size: [2, 2, 2] } });
  const b = tree.create("Part", m, { props: { Name: "B", Position: [5, 0, 0], Size: [2, 2, 2] } });
  run(`
    workspace.M:PivotTo(CFrame.new(100, 0, 0) * CFrame.Angles(0, math.rad(90), 0))
    local w = Instance.new("Weld")
    w.Part0 = workspace.M.A
    w.Part1 = workspace.M.B
    w.Parent = workspace
    print(w.Parent.Name, w.Part0.Name, w.Part1.Name, w.ClassName)
  `);
  assert.deepEqual(errors(), []);
  // obrót o 90° wokół Y: x -> z, z -> -x (jak w rotationMatrix); środek modelu w (100, 0, 0)
  const near = (v: number[], e: number[]) => v.every((x, i) => Math.abs(x - e[i]) < 1e-6);
  assert.ok(near(a.vec3("Position"), [100, 0, 5]), a.vec3("Position").join());
  assert.ok(near(b.vec3("Position"), [100, 0, -5]), b.vec3("Position").join());
  assert.ok(Math.abs(a.vec3("Rotation")[1] - 90) < 1e-4);
  assert.equal(log[0], "A A B Weld");
  assert.equal(a.children.find((c) => c.className === "Weld")?.str("Part1"), b.id);
});
