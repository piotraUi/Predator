// Skrypty z drzewa obiektów w prawdziwej symulacji gry (serwer + gracz): Raycast, ProximityPrompt, RemoteEvent, Tween, require,
// Instance.new (klocek pojawia się u gracza), jedna droga dla Touched / kliknięć, PlayerGui, stara ścieżka bez pola studio3.
import assert from "node:assert/strict";
import { test } from "node:test";
import { InstanceTree, worldWithTree } from "../inst/index.ts";
import { LuaEngine, type LuaValue, type ScriptHost } from "../scripting/lua.ts";
import { installObjects, UiTree } from "../scripting/objects.ts";
import { emptyWorld, sanitizeWorld } from "../world.ts";
import type { Part } from "../types.ts";
import { prepareTreeClient, startTreeClient, type TreeClient } from "./treeClient.ts";
import { run } from "./simHarness.ts";

interface Fixture {
  tree: InstanceTree;
  ws: ReturnType<InstanceTree["service"]>;
  server(name: string, source: string): void;
  local(name: string, source: string): void;
  part(name: string, pos: [number, number, number], size?: [number, number, number], extra?: Record<string, unknown>): ReturnType<InstanceTree["create"]>;
}

function fixture(): Fixture {
  const tree = new InstanceTree();
  const ws = tree.service("Workspace");
  return {
    tree,
    ws,
    server: (name, source) => void tree.create("Script", tree.service("ServerScriptService"), { props: { Name: name, Source: source } }),
    local: (name, source) => void tree.create("LocalScript", tree.service("StarterPlayer"), { props: { Name: name, Source: source } }),
    part: (name, pos, size = [4, 1, 4], extra = {}) => tree.create("Part", ws, { props: { Name: name, Position: pos, Size: size, ...extra } }),
  };
}

/** gra z drzewa jak po zapisie w nowym Studiu i wczytaniu przez serwer (sanitizeWorld) */
function gameOf(tree: InstanceTree) {
  const w = worldWithTree(tree);
  assert.ok(w.studio3, "gra ze skryptami niesie drzewo");
  return sanitizeWorld(JSON.parse(JSON.stringify(w)));
}

type Run = ReturnType<typeof run>;

/** gracz w przeglądarce: kopia drzewa z "init", LocalScripty, sieć (fireServer / sev / tev) */
function connect(r: Run, sid: string) {
  const logs: string[] = [];
  const host = new Proxy(
    { log: (t: string) => logs.push(t), say: () => {}, players: () => [], playerName: () => "Gracz_" + sid } as Record<string, unknown>,
    { get: (t, k: string) => t[k] ?? (() => null) },
  ) as unknown as ScriptHost;
  const engine = new LuaEngine(host);
  engine.defineFunctions({
    fireServer: (n, a, b, c) => void r.sim.handle(sid, "cev", { n: String(n), a: [a, b, c].filter((x) => x !== null && x !== undefined) }),
    myName: () => "Gracz_" + sid,
  });
  installObjects(engine, { ui: new UiTree(), moduleSource: () => undefined });
  let seen = 0;
  let client: TreeClient | null = null;
  const mine = () => r.sent.filter((m) => m.sid === sid || m.sid === "*");
  const parts = new Map<string, Part>();
  const pump = () => {
    const list = mine();
    while (seen < list.length) {
      const m = list[seen++];
      const msg = m.msg as never;
      if (m.type === "init") {
        const init = msg as { tree?: { file: never; place?: string }; world: { parts: Part[] } };
        for (const p of init.world.parts) parts.set(p.id, p);
        const prepared = init.tree ? prepareTreeClient(init.tree.file, init.tree.place) : null;
        if (prepared) client = startTreeClient(engine, prepared);
      } else if (m.type === "sev") engine.fireNet((msg as { n: string }).n, (msg as { a: LuaValue[] }).a);
      else if (m.type === "tev") client?.apply(msg);
      else if (m.type === "partAdd") parts.set((msg as Part).id, msg as Part);
      else if (m.type === "partRemove") parts.delete(msg as unknown as string);
      else if (m.type === "part") for (const c of msg as (Partial<Part> & { id: string })[]) Object.assign(parts.get(c.id) ?? {}, c);
    }
  };
  const step = (seconds: number) => {
    for (let i = 0; i < seconds * 20; i++) {
      r.advance(0.05);
      pump();
      engine.tick();
    }
  };
  return { engine, logs, step, pump, parts, get client() { return client; } };
}

test("Raycast w skrypcie serwera trafia w klocek z drzewa", () => {
  const f = fixture();
  f.part("Podloga", [0, 0, 0], [100, 2, 100]);
  f.part("Sciana", [0, 5, 20], [10, 10, 2]);
  f.server("Promien", `
    local r = workspace:Raycast(Vector3.new(0, 30, 0), Vector3.new(0, -100, 0))
    say("w dol:" .. (r and r.Instance.Name or "nic") .. ":" .. (r and math.floor(r.Position.Y + 0.5) or "?"))
    local s = workspace:Raycast(Vector3.new(0, 5, 0), Vector3.new(0, 0, 100))
    say("przod:" .. (s and s.Instance.Name or "nic"))
  `);
  const r = run(gameOf(f.tree));
  r.advance(0.2);
  assert.deepEqual(r.errors, []);
  assert.ok(r.said.includes("w dol:Podloga:1"), r.said.join("|"));
  assert.ok(r.said.includes("przod:Sciana"), r.said.join("|"));
  r.done();
});

test("ProximityPrompt: Triggered po kliknięciu, a przy HoldDuration tylko po przytrzymaniu", () => {
  const f = fixture();
  const a = f.part("Drzwi", [0, 3, 6]);
  f.tree.create("ProximityPrompt", a, { props: { ActionText: "Otworz", ObjectText: "Drzwi", MaxActivationDistance: 12 } });
  const b = f.part("Sejf", [8, 3, 6]);
  f.tree.create("ProximityPrompt", b, { props: { ActionText: "Wlam sie", HoldDuration: 1 } });
  f.server("E", `
    workspace.Drzwi.ProximityPrompt.Triggered:Connect(function(pl) say("drzwi:" .. pl) end)
    workspace.Sejf.ProximityPrompt.Triggered:Connect(function(pl) say("sejf:" .. pl) end)
  `);
  const game = gameOf(f.tree);
  const drzwi = game.parts.find((p) => p.name === "Drzwi")!;
  assert.deepEqual({ prompt: drzwi.click?.prompt, text: drzwi.click?.text, obj: drzwi.click?.obj }, { prompt: true, text: "Otworz", obj: "Drzwi" });
  assert.equal(game.parts.find((p) => p.name === "Sejf")!.click?.hold, 1);
  const r = run(game);
  r.join("a");
  const at = (n: string) => r.part(n);
  r.sim.handle("a", "m", { x: 4, y: 5, z: 6, ry: 0, a: "idle" });
  r.sim.handle("a", "click", at("Drzwi").id);
  r.advance(0.3);
  assert.ok(r.said.includes("drzwi:a"), r.said.join("|"));
  // sejf: samo kliknięcie bez przytrzymania nic nie robi
  r.sim.handle("a", "click", at("Sejf").id);
  r.advance(0.3);
  assert.ok(!r.said.some((s) => s.startsWith("sejf")));
  // przytrzymanie za krótkie
  r.sim.handle("a", "clickStart", at("Sejf").id);
  r.advance(0.3);
  r.sim.handle("a", "click", at("Sejf").id);
  r.advance(0.3);
  assert.ok(!r.said.some((s) => s.startsWith("sejf")));
  // przytrzymanie pełne
  r.sim.handle("a", "clickStart", at("Sejf").id);
  r.advance(1.1);
  r.sim.handle("a", "click", at("Sejf").id);
  r.advance(0.3);
  assert.ok(r.said.includes("sejf:a"), r.said.join("|"));
  assert.deepEqual(r.errors, []);
  r.done();
});

test("jedna droga: stare onTouch i Touched / kliknięcie obiektu odpalają się po razie", () => {
  const f = fixture();
  const meta = f.part("Meta", [0, 1, 0]);
  f.tree.create("ClickDetector", meta);
  f.server("Dotyk", `
    onTouch("Meta", function(p) say("stare:" .. p) end)
    workspace.Meta.Touched:Connect(function(hit) say("nowe:" .. tostring(hit)) end)
    onPartClick(function(p, name) say("stareKlik:" .. name) end)
    workspace.Meta.ClickDetector.MouseClick:Connect(function(p) say("noweKlik:" .. p) end)
  `);
  const r = run(gameOf(f.tree));
  r.join("a");
  r.touch("a", "Meta");
  r.sim.handle("a", "click", r.part("Meta").id);
  r.advance(0.5);
  const count = (s: string) => r.said.filter((x) => x === s).length;
  assert.equal(count("stare:a"), 1, r.said.join("|"));
  assert.equal(count("nowe:a"), 1, r.said.join("|"));
  assert.equal(count("stareKlik:Meta"), 1, r.said.join("|"));
  assert.equal(count("noweKlik:a"), 1, r.said.join("|"));
  r.done();
});

test("RemoteEvent między skryptem serwera a LocalScriptem gracza (i bez kodu serwera u gracza)", () => {
  const f = fixture();
  f.part("Podloga", [0, 0, 0], [20, 1, 20]);
  f.tree.create("RemoteEvent", f.tree.service("ReplicatedStorage"), { props: { Name: "Kup" } });
  f.server("Sklep", `
    local kup = game.ReplicatedStorage.Kup
    kup.OnServerEvent:Connect(function(player, ile)
      say("kupno:" .. ile)
      kup:FireClient(player, ile * 2)
    end)
    -- TAJNY_KOD_SERWERA
  `);
  f.local("Gracz", `
    local kup = game.ReplicatedStorage:WaitForChild("Kup")
    kup.OnClientEvent:Connect(function(x) print("odp:" .. x) end)
    wait(0.2)
    kup:FireServer(5)
  `);
  const r = run(gameOf(f.tree));
  r.join("a");
  const c = connect(r, "a");
  c.pump();
  assert.ok(c.client, "gracz dostał drzewo z LocalScriptem");
  const init = r.sent.find((m) => m.type === "init")!.msg as { world: { studio3?: unknown; scripts?: unknown }; tree: { file: unknown } };
  assert.equal(init.world.studio3, undefined);
  assert.ok(!JSON.stringify(init.tree.file).includes("TAJNY_KOD_SERWERA"), "kod serwera nie może trafić do gracza");
  c.step(1);
  assert.deepEqual(r.errors, []);
  assert.ok(r.said.includes("kupno:5"), r.said.join("|"));
  assert.ok(c.logs.includes("odp:10"), c.logs.join("|"));
  r.done();
});

test("TweenService na serwerze przesuwa klocek w grze i u gracza", () => {
  const f = fixture();
  f.part("Winda", [0, 1, 0], [4, 1, 4]);
  f.server("Winda", `
    local t = game:GetService("TweenService"):Create(workspace.Winda, TweenInfo.new(0.6), { Position = Vector3.new(0, 11, 0) })
    t:Play()
  `);
  const r = run(gameOf(f.tree));
  r.join("a");
  const c = connect(r, "a");
  c.step(1.5);
  assert.deepEqual(r.errors, []);
  assert.ok(Math.abs(r.sim.allParts && [...r.sim.allParts()].find((p) => p.name === "Winda")!.y - 11) < 0.01);
  assert.ok(Math.abs([...c.parts.values()].find((p) => p.name === "Winda")!.y - 11) < 0.01, "gracz widzi klocek na nowym miejscu");
  r.done();
});

test("require: ModuleScript z ReplicatedStorage i po nazwie", () => {
  const f = fixture();
  f.tree.create("ModuleScript", f.tree.service("ReplicatedStorage"), { props: { Name: "Narzedzia", Source: "local M = {} function M.dwa(x) return x * 2 end return M" } });
  f.server("Uzycie", `
    local N = require(game.ReplicatedStorage.Narzedzia)
    local N2 = require("Narzedzia")
    say("mod:" .. N.dwa(21) .. ":" .. tostring(N == N2))
  `);
  const r = run(gameOf(f.tree));
  r.advance(0.2);
  assert.deepEqual(r.errors, []);
  assert.ok(r.said.includes("mod:42:true"), r.said.join("|"));
  r.done();
});

test("Instance.new w workspace: klocek trafia do gry, do połączonego gracza i do jego drzewa; Destroy go usuwa", () => {
  const f = fixture();
  f.part("Podloga", [0, 0, 0], [20, 1, 20]);
  f.server("Tworca", `
    wait(0.3)
    local p = Instance.new("Part")
    p.Name = "Nowy"
    p.Size = Vector3.new(2, 2, 2)
    p.Position = Vector3.new(3, 4, 5)
    p.Color = Color3.fromRGB(255, 0, 0)
    p.Parent = workspace
    wait(0.5)
    p.Color = Color3.fromRGB(0, 0, 255)
    p.Transparency = 0.5
    wait(0.5)
    p:Destroy()
    say("zniknal")
  `);
  f.local("Podglad", `
    workspace.ChildAdded:Connect(function(c) print("dziecko:" .. c.Name) end)
  `);
  const r = run(gameOf(f.tree));
  r.join("a");
  const c = connect(r, "a");
  c.step(0.6);
  const added = r.sent.find((m) => m.type === "partAdd" && (m.msg as Part).name === "Nowy");
  assert.ok(added, "serwer rozesłał nowy klocek");
  assert.deepEqual([(added!.msg as Part).x, (added!.msg as Part).y, (added!.msg as Part).z, (added!.msg as Part).color], [3, 4, 5, "#ff0000"]);
  const mine = [...c.parts.values()].find((p) => p.name === "Nowy");
  assert.ok(mine, "gracz ma nowy klocek");
  assert.ok(c.client!.tree.findFirstChild(c.client!.tree.service("Workspace"), "Nowy"), "i w swoim drzewie");
  assert.ok(c.logs.includes("dziecko:Nowy"), "LocalScript widzi ChildAdded: " + c.logs.join("|"));
  assert.ok([...r.sim.allParts()].some((p) => p.name === "Nowy"));
  c.step(0.6);
  assert.equal(mine!.color, "#0000ff");
  assert.equal(mine!.transparency, 0.5);
  c.step(0.6);
  assert.ok(r.said.includes("zniknal"), r.said.join("|"));
  assert.ok(![...c.parts.values()].some((p) => p.name === "Nowy"), "klocek usunięty u gracza");
  assert.ok(![...r.sim.allParts()].some((p) => p.name === "Nowy"));
  assert.deepEqual(r.errors, []);
  r.done();
});

test("połączenia ze skryptu: Part0 / Part1 trafiają do pola link klocka w grze", () => {
  const f = fixture();
  f.part("A", [0, 3, 0], [2, 2, 2], { Anchored: false });
  f.part("B", [3, 3, 0], [2, 2, 2], { Anchored: false });
  f.server("Spaw", `
    local w = Instance.new("Weld")
    w.Part0 = workspace.A
    w.Part1 = workspace.B
    w.Parent = workspace
    say("rodzic:" .. w.Parent.Name .. ":" .. w.Part0.Name .. ":" .. w.Part1.Name)
  `);
  const game = gameOf(f.tree);
  const r = run(game);
  r.advance(0.3);
  assert.deepEqual(r.errors, []);
  assert.ok(r.said.includes("rodzic:A:A:B"), r.said.join("|"));
  const a = [...r.sim.allParts()].find((p) => p.name === "A")!;
  const b = [...r.sim.allParts()].find((p) => p.name === "B")!;
  assert.equal(a.link?.type, "weld");
  assert.equal(a.link?.to, b.id);
  r.done();
});

test("PlayerGui: gracz dostaje kopię ScreenGui z StarterGui", () => {
  const f = fixture();
  const sg = f.tree.create("ScreenGui", f.tree.service("StarterGui"), { props: { Name: "HUD" } });
  f.tree.create("TextLabel", sg, { props: { Name: "Monety", Text: "0" } });
  f.server("Nic", `say("start")`);
  const r = run(gameOf(f.tree));
  r.join("a");
  const sim = r.sim as unknown as { treeSim: { tree: InstanceTree } };
  const pg = sim.treeSim.tree.service("Players").children.find((c) => c.name === "Gracz_a");
  assert.ok(pg && pg.className === "PlayerGui");
  const hud = pg!.children.find((c) => c.name === "HUD");
  assert.ok(hud, "ScreenGui skopiowany");
  assert.equal(hud!.children[0].str("Text"), "0");
  assert.notEqual(hud!.id, sg.id, "kopia ma własne id");
  r.sim.leave("a");
  assert.equal(sim.treeSim.tree.service("Players").children.length, 0, "po wyjściu PlayerGui znika");
  r.done();
});

test("gra bez pola studio3 działa starą ścieżką (stare skrypty, klient dostaje clientScripts)", () => {
  const w = emptyWorld();
  w.scripts.push({ id: "s", name: "serwer", type: "lua", enabled: true, source: `say("stary")` });
  w.scripts.push({ id: "c", name: "gracz", type: "lua", enabled: true, source: `print("k")`, side: "client" });
  const r = run(sanitizeWorld(JSON.parse(JSON.stringify(w))));
  r.join("a");
  assert.ok(r.said.includes("stary"));
  const init = r.sent.find((m) => m.type === "init")!.msg as { clientScripts: unknown[]; tree?: unknown };
  assert.equal(init.clientScripts.length, 1);
  assert.equal(init.tree, undefined);
  assert.equal((r.sim as unknown as { treeSim: unknown }).treeSim, null);
  r.done();
});

test("gra z nieaktualnym studio3 (stare pola zmienione w starym Studiu) działa starą ścieżką", () => {
  const f = fixture();
  f.part("Podloga", [0, 0, 0], [20, 1, 20]);
  f.server("Tekst", `say("z drzewa")`);
  const game = gameOf(f.tree);
  game.scripts[0].source = `say("ze starych pól")`;
  const r = run(game);
  r.advance(0.1);
  assert.ok(r.said.includes("ze starych pól"), r.said.join("|"));
  assert.ok(!r.said.includes("z drzewa"));
  r.done();
});

test("błąd skryptu z drzewa wskazuje skrypt i linię (okno Wyjście)", () => {
  const f = fixture();
  f.server("Zepsuty", `local x = 1\nlocal y = nil + 1`);
  const r = run(gameOf(f.tree));
  r.join("a", true);
  r.advance(0.2);
  const log = r.sent.find((m) => m.type === "log" && (m.msg as { error?: boolean }).error)?.msg as { script?: string; line?: number } | undefined;
  assert.ok(log, "jest błąd");
  assert.equal(log!.line, 2);
  assert.equal(f.tree.get(log!.script!)?.name, "Zepsuty");
  r.done();
});

test("Raycast od razu po Instance.new widzi nowy klocek (bez czekania na tyk)", () => {
  const f = fixture();
  f.part("Podloga", [0, 0, 0], [50, 2, 50]);
  f.server("Od razu", `
    local p = Instance.new("Part") p.Name = "Wysoko" p.Position = Vector3.new(0, 40, 0) p.Size = Vector3.new(4, 1, 4) p.Parent = workspace
    local r = workspace:Raycast(Vector3.new(0, 100, 0), Vector3.new(0, -200, 0))
    say("od razu:" .. (r and r.Instance.Name or "nic"))
  `);
  const r = run(gameOf(f.tree));
  assert.ok(r.said.includes("od razu:Wysoko"), r.said.join("|"));
  r.done();
});
