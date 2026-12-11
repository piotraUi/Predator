import assert from "node:assert/strict";
import { test } from "node:test";
import { UiTree, installObjects, type PartHost } from "../scripting/objects.ts";
import { partHost } from "../scripting/partHost.ts";
import { LuaEngine, type ScriptHost } from "../scripting/lua.ts";
import { GuiRuntime, parseUiEvent } from "../gui.ts";
import { makePart } from "../world.ts";
import type { Part } from "../types.ts";

function setup(modules: Record<string, string> = {}) {
  const log: string[] = [];
  const host = new Proxy({ log: (t: string, e?: boolean) => log.push((e ? "err:" : "") + t) } as Record<string, unknown>, {
    get: (t, k: string) => t[k] ?? (() => null),
  }) as unknown as ScriptHost;
  const engine = new LuaEngine(host);
  const ui = new UiTree();
  const world = new Map<string, Part>([["d", makePart({ id: "d", name: "Drzwi" })]]);
  const parts: PartHost = partHost({
    parts: world,
    change: (p, props) => void Object.assign(p, props),
    meshes: {},
    addMesh: () => {},
    clean: (props) => props as Partial<Part>,
    add: (p) => void world.set(p.id, p),
    remove: (p) => void world.delete(p.id),
  });
  installObjects(engine, { ui, parts, moduleSource: (n) => modules[n] });
  return { engine, ui, world, log };
}

test("przycisk z Instance.new: widoczność, właściwości i Activated", () => {
  const { engine, ui, log } = setup();
  engine.runScript("t", `
    local gui = Instance.new("ScreenGui", PlayerGui("ala"))
    local btn = Instance.new("TextButton", gui)
    btn.Text = "Kup"
    btn.Position = UDim2.new(0.4, 0, 0.5, 0)
    btn.Activated:Connect(function(player) print("klik", player, btn.Text) end)
  `);
  assert.equal(ui.visibleFor("ola").length, 0);
  const seen = ui.visibleFor("ala");
  const btn = seen.find((n) => n.cls === "TextButton")!;
  assert.equal(btn.props.Text, "Kup");
  const raw = JSON.stringify([btn.id, "Activated", ""]);
  assert.equal(parseUiEvent(ui.visibleFor("ola"), raw), null, "cudzego przycisku nie da się kliknąć");
  const ev = parseUiEvent(seen, raw)!;
  engine.uiEvent(ev.id, ev.event, "ala");
  assert.ok(log.includes("klik ala Kup"), log.join("|"));
  engine.close();
});

test("klocki jako obiekty: workspace, Clone, Destroy", () => {
  const { engine, world, log } = setup();
  engine.runScript("t", `
    local door = workspace.Drzwi
    door.Color = Color3.fromRGB(255, 0, 0)
    local copy = door:Clone()
    copy.Name = "Kopia"
    copy.Position = door.Position + Vector3.new(0, 5, 0)
    copy.Parent = workspace
    door:Destroy()
    print(workspace.Drzwi == nil, workspace.Kopia.Color)
  `);
  assert.ok(log.includes("true #ff0000"), log.join("|"));
  assert.deepEqual([...world.values()].map((p) => p.name), ["Kopia"]);
  engine.close();
});

test("require: moduł wykonuje się raz, a pętla zależności daje błąd", () => {
  const { engine, log } = setup({ M: `print("start") return { dwa = 2 }`, A: `return require("B")`, B: `return require("A")` });
  engine.runScript("t", `print(require("M").dwa + require("M").dwa)`);
  assert.deepEqual(log, ["start", "4"]);
  engine.runScript("u", `require("A")`);
  assert.ok(log.some((l) => l.startsWith("err:") && l.includes("nawzajem")), log.join("|"));
  engine.close();
});

test("gracz jak obiekt, a stare funkcje na tekstach dalej działają", () => {
  const { engine, log } = setup();
  engine.defineFunctions({ playerName: () => "Ala", setSpeed: (p, v) => void log.push(`speed ${p} ${v}`), getPlayers: () => ["s1"] });
  engine.runScript("t", `
    for _, player in ipairs(Players:GetPlayers()) do
      player.WalkSpeed = 30
      print(player.Name, player.WalkSpeed, player:upper(), ("a%d"):format(1))
    end
  `);
  assert.deepEqual(log, ["speed s1 30", "Ala 30 S1 a1"]);
  engine.close();
});

test("GUI z edytora jako obiekty: dla wszystkich i dla jednego gracza, Activated", () => {
  const log: string[] = [];
  const host = new Proxy({ log: (t: string) => log.push(t) } as Record<string, unknown>, { get: (t, k: string) => t[k] ?? (() => null) }) as unknown as ScriptHost;
  const engine = new LuaEngine(host);
  let last: Record<string, { text: Record<string, string>; props?: Record<string, Record<string, unknown>> }> = {};
  const rt = new GuiRuntime([{ id: "g", name: "Menu", open: true, elements: [{ id: "b", name: "Graj", type: "button", x: 1, y: 1, w: 10, h: 10, text: "Graj" }] }], (sid, msg) => (last[sid] = msg));
  installObjects(engine, { ui: rt.ui, editor: rt.editorHost(), moduleSource: () => undefined });
  rt.enter("a", "main");
  engine.runScript("t", `
    StarterGui.Menu.Graj.Text = "Start"
    local mine = PlayerGui("a").Menu.Graj
    mine.BackgroundColor3 = Color3.fromRGB(0, 255, 0)
    StarterGui.Menu.Graj.Activated:Connect(function(player) print("klik", player, mine.Text) end)
  `);
  rt.enter("later", "main");
  assert.equal(last.a.text["g/b"], "Start");
  assert.equal(last.later.text["g/b"], "Start", "nowy gracz też widzi zmianę");
  assert.equal(last.a.props?.["g/b"].BackgroundColor3, "#00ff00");
  assert.equal(last.later.props, undefined);
  engine.editorClick("g", "b", "a");
  assert.ok(log.includes("klik a Start"), log.join("|"));
  engine.close();
});
