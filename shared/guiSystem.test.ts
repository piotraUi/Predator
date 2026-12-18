// Nowy system GUI: układ flex / tabela, zachowania, migracja starych GUI, motywy i komponenty, styl, tekst formatowany,
// zapis z opisu zagnieżdżonego, kontrola układu oraz zdarzenia i Lua (Changed, MouseEnter, CreateGui, TweenTo).
import assert from "node:assert/strict";
import { test } from "node:test";
import { guiMsgText, guiTemplate, sanitizeGuis, type GuiDef } from "./gui.ts";
import { layoutTree, sanitizeTree, type GuiNode } from "./guiTree.ts";
import { migrateGui } from "./guiMigrate.ts";
import { applyTheme, THEMES, themeById } from "./guiThemes.ts";
import { buildComponent, COMPONENTS } from "./guiComponents.ts";
import { applyStyles, sanitizeStyles } from "./guiStyle.ts";
import { parseRich, plainRich } from "./guiRich.ts";
import { specToTree, treeToSpec } from "./guiBuild.ts";
import { lintAll, lintGui } from "./guiLint.ts";
import { GUI_TEMPLATES, guiFromTemplate } from "./guiTemplates.ts";
import { ICON_NAMES, iconName, iconSvg } from "./guiIcons.ts";
import { fontOf } from "./guiFonts.ts";
import { guiReference } from "./guiReference.ts";
import { emptyWorld, sanitizeWorld } from "./world.ts";
import { run } from "./sim/simHarness.ts";

const ud = (xs: number, xo: number, ys: number, yo: number) => ({ X: { Scale: xs, Offset: xo }, Y: { Scale: ys, Offset: yo } });
const node = (id: string, cls: string, props: GuiNode["props"] = {}, parent?: string): GuiNode => ({ id, cls, name: id, props, ...(parent ? { parent } : {}) });
const box = (b: { x: number; y: number; w: number; h: number }) => [b.x, b.y, b.w, b.h].map((v) => Math.round(v * 100) / 100);

test("UIFlexItem i flex w UIListLayout: wypełnianie, odstępy i zakładki / suwak z Value", () => {
  const [a] = layoutTree([
    node("a", "Frame", { Size: ud(0, 300, 0, 40) }),
    node("l", "UIListLayout", { FillDirection: "Horizontal", Padding: { Scale: 0, Offset: 10 } }, "a"),
    node("x", "Frame", { Size: ud(0, 50, 1, 0) }, "a"),
    node("y", "Frame", { Size: ud(0, 50, 1, 0) }, "a"),
    node("fy", "UIFlexItem", { FlexMode: "Fill" }, "y"),
  ], 800, 600);
  assert.deepEqual(box(a.children[0]), [0, 0, 50, 40]);
  assert.deepEqual(box(a.children[1]), [60, 0, 240, 40], "Fill zajmuje resztę");
  const [b] = layoutTree([
    node("a", "Frame", { Size: ud(0, 300, 0, 40) }),
    node("l", "UIListLayout", { FillDirection: "Horizontal", HorizontalFlex: "SpaceBetween" }, "a"),
    node("x", "Frame", { Size: ud(0, 50, 1, 0) }, "a"),
    node("y", "Frame", { Size: ud(0, 50, 1, 0) }, "a"),
  ], 800, 600);
  assert.equal(b.children[1].x, 250, "SpaceBetween");
  const [s] = layoutTree([
    node("s", "Frame", { Size: ud(0, 200, 0, 20), Behavior: "Slider", Min: 0, Max: 10, Value: 5 }),
    node("f", "Frame", { Size: ud(0, 0, 1, 0) }, "s"),
    node("Knob", "Frame", { Size: ud(0, 20, 0, 20) }, "s"),
  ], 800, 600);
  s.children[0].node.name === "f" && assert.equal(s.children[1].x, 90);
  const [t] = layoutTree([
    node("t", "Frame", { Size: ud(0, 100, 0, 100), Behavior: "Tabs", Value: 2 }),
    node("p1", "Frame", { Page: 1 }, "t"),
    node("p2", "Frame", { Page: 2 }, "t"),
  ], 800, 600);
  assert.deepEqual(t.children.map((c) => c.visible), [false, true]);
});

test("UITableLayout: kolumny mają wspólną szerokość", () => {
  const [t] = layoutTree([
    node("t", "Frame", { Size: ud(0, 400, 0, 200) }),
    node("tl", "UITableLayout", { Padding: ud(0, 10, 0, 10) }, "t"),
    node("r1", "Frame", { Size: ud(1, 0, 0, 30) }, "t"),
    node("c11", "Frame", { Size: ud(0, 100, 0, 30) }, "r1"),
    node("c12", "Frame", { Size: ud(0, 50, 0, 30) }, "r1"),
    node("r2", "Frame", { Size: ud(1, 0, 0, 30) }, "t"),
    node("c21", "Frame", { Size: ud(0, 60, 0, 30) }, "r2"),
    node("c22", "Frame", { Size: ud(0, 80, 0, 30) }, "r2"),
  ], 800, 600);
  assert.equal(t.children[0].y, 0);
  assert.equal(t.children[1].y, 40);
  assert.equal(t.children[0].children[1].x, 110);
  assert.equal(t.children[1].children[1].x, 110, "druga kolumna zaczyna się w tym samym miejscu");
});

test("migracja prostego GUI: nazwy, id i akcje zostają, modalne dostaje tło, wygląd w pikselach wzorca", () => {
  const g = guiTemplate("menu", "Menu");
  const [clean] = sanitizeGuis([g])!;
  assert.equal(clean.elements.length, 0);
  assert.equal(clean.design, true);
  const play = clean.tree!.find((n) => n.name === "Graj")!;
  assert.equal(play.cls, "TextButton");
  assert.equal(play.id, g.elements.find((e) => e.name === "Graj")!.id);
  assert.deepEqual(play.props.Action, { type: "close" });
  assert.equal(play.props.Text, "▶ Graj");
  assert.ok(clean.tree!.some((n) => n.cls === "UICorner" && n.parent === play.id));
  const win = migrateGui({ ...guiTemplate("window", "O"), elements: guiTemplate("window", "O").elements });
  assert.equal(win.tree![0].name, "Tlo", "okno modalne dostaje przyciemnienie");
  // drugi raz nic nie zmienia
  assert.equal(sanitizeGuis([clean])![0].tree!.length, clean.tree!.length);
});

test("motywy i komponenty: każdy komponent buduje się w każdym motywie, przechodzi walidację i zmienia kolory z motywem", () => {
  for (const c of COMPONENTS)
    for (const t of THEMES) {
      const nodes = buildComponent(c.id, t.id);
      assert.ok(nodes.length >= 1, c.id);
      assert.equal(sanitizeTree(nodes)!.length, nodes.length, `${c.id}/${t.id}: wszystkie węzły poprawne`);
      assert.equal(new Set(nodes.map((n) => n.id)).size, nodes.length, "unikalne id");
    }
  const neon = buildComponent("button", "neon");
  const clean = applyTheme(neon, themeById("clean"));
  assert.notEqual(neon[0].props.BackgroundColor3, clean[0].props.BackgroundColor3);
  assert.equal(clean[0].props.BackgroundColor3, themeById("clean").colors.primary);
});

test("arkusz stylów: specyficzność i własne cechy wygrywają", () => {
  const rules = sanitizeStyles([{ sel: "TextButton", props: { TextSize: 20, Font: "Cartoon" } }, { sel: ".duzy", props: { TextSize: 40 } }, { sel: "#Graj", props: { Font: "Pixel" } }, { sel: "zły selektor!", props: {} }])!;
  assert.equal(rules.length, 3);
  const [a, b, c] = applyStyles([node("a", "TextButton", {}), { ...node("b", "TextButton", { Tags: "duzy" }) }, { ...node("Graj", "TextButton", { TextSize: 12 }), name: "Graj" }], rules);
  assert.equal(a.props.TextSize, 20);
  assert.equal(b.props.TextSize, 40);
  assert.equal(c.props.TextSize, 12, "własne wygrywa");
  assert.equal(c.props.Font, "Pixel");
});

test("tekst formatowany: znaczniki bezpieczne, zły HTML to zwykły tekst", () => {
  const runs = parseRich('Ala <b>ma</b> <font color="#ff0000" size="30">kota</font><br/><script>x</script> &amp; <font color="javascript:1">y</font>');
  assert.equal(runs.find((r) => r.text === "ma")?.b, true);
  assert.equal(runs.find((r) => r.text === "kota")?.color, "#ff0000");
  assert.equal(runs.find((r) => r.text === "kota")?.size, 30);
  assert.ok(plainRich("a<b>b</b>").length === 2);
  assert.ok(!runs.some((r) => r.color === "javascript:1"));
});

test("specToTree i treeToSpec: skróty, komponenty z dziećmi, motyw i obieg tam i z powrotem", () => {
  const tree = specToTree([{ component: "window", name: "Okno", title: "Sklep", children: [{ cls: "TextLabel", name: "Opis", text: "Hej", fg: "muted", corner: 6, shadow: true, hover: { Brightness: 1.2 }, pos: [0, 0, 0, 0], size: [1, 0, 0, 30] }] }], { theme: "neon" });
  const win = tree.find((n) => n.name === "Okno")!;
  assert.equal(win.cls, "Frame");
  const opis = tree.find((n) => n.name === "Opis")!;
  const body = tree.find((n) => n.name === "Tresc")!;
  assert.equal(opis.parent, body.id, "dziecko okna trafia do jego treści");
  assert.equal(opis.props.TextColor3, themeById("neon").colors.muted);
  assert.ok(tree.some((n) => n.parent === opis.id && n.cls === "UIState"));
  assert.ok(tree.some((n) => n.parent === opis.id && n.cls === "UIShadow"));
  const spec = treeToSpec(tree);
  assert.equal(spec.length, 1);
  assert.ok(JSON.stringify(spec).includes("Opis"));
  const again = sanitizeGuis([{ id: "g", name: "G", open: true, elements: [], tree }])![0];
  assert.equal(again.tree!.length, tree.length);
});

test("szablony: każdy szablon daje poprawne GUI w każdym motywie", () => {
  for (const t of GUI_TEMPLATES)
    for (const th of ["neon", "pixel", "clean"]) {
      const g = guiFromTemplate(t.id, "T", th);
      assert.equal(sanitizeGuis([g])?.[0].tree?.length ?? 0, g.tree!.length, t.id);
    }
});

test("kontrola układu znajduje element poza ekranem, mały przycisk i za szeroki napis", () => {
  const nodes = [
    node("b", "TextButton", { Position: ud(0, 10, 0, 100), Size: ud(0, 30, 0, 20), Text: "OK", TextSize: 14 }),
    node("o", "Frame", { Position: ud(0.9, 0, 0.5, 0), Size: ud(0.3, 0, 0, 50) }),
    node("t", "TextLabel", { Position: ud(0, 10, 0, 200), Size: ud(0, 60, 0, 20), Text: "Bardzo długi napis który się nie mieści", TextSize: 20 }),
  ];
  const text = lintGui(nodes, { width: 844, height: 390 }).map((i) => i.name + ": " + i.problem).join("\n");
  assert.match(text, /b: button .* too small/);
  assert.match(text, /o: sticks out/);
  assert.match(text, /t: text is about/);
  assert.equal(lintAll(buildComponent("window", "glass"), {}).filter((l) => l.includes("sticks out")).length, 0);
});

test("ikony, czcionki i opis dla AI", () => {
  assert.ok(ICON_NAMES.length >= 60);
  assert.equal(iconName("icon:serce"), "heart");
  assert.equal(iconName("icon:nie-ma"), null);
  assert.ok(iconSvg("coin").includes("<svg"));
  assert.equal(fontOf("GothamBold").weight, 700);
  assert.equal(fontOf("Nieznana").id, "SourceSans");
  assert.ok(Object.keys(guiReference()).includes("components"));
});

const guiWorld = (guis: GuiDef[], source: string) =>
  sanitizeWorld({ ...emptyWorld(), guis, scripts: [{ id: "s", name: "s", type: "lua", enabled: true, source }] });

test("zachowania i Lua: przełącznik / suwak / lista (Changed, Value), MouseEnter, TweenTo i Animate", () => {
  const tree = specToTree([{ component: "window", name: "Okno", children: [
    { component: "toggle", name: "Muzyka", label: "Muzyka", value: false },
    { component: "slider", name: "Glosnosc", label: "Głośność", value: 20 },
    { component: "dropdown", name: "Jakosc", options: ["Niska", "Wysoka"], value: "Niska" },
    { cls: "TextButton", name: "Najazd", text: "x", props_json: '{"ReportHover":true}' },
  ] }], { theme: "glass" });
  const g: GuiDef = { id: "gg", name: "Ust", open: true, elements: [], tree };
  const data = guiWorld([g], `local ui = StarterGui.Ust.Okno.Tresc
ui.Muzyka.Przelacznik.Changed:Connect(function(p, v) say("muzyka " .. tostring(v)) end)
ui.Glosnosc.Suwak.Changed:Connect(function(p, v) say("glos " .. v) end)
ui.Jakosc.Changed:Connect(function(p, v) say("jakosc " .. v) end)
ui.Najazd.MouseEnter:Connect(function(p) say("wjechal") end)
ui.Najazd.MouseLeave:Connect(function(p) say("zjechal") end)
onPlayerJoin(function(p)
  ui.Najazd:TweenTo({ BackgroundTransparency = 0.5 }, 0.3, "Back")
  ui.Najazd:Animate("Pulse")
end)`);
  const r = run(data);
  r.join("a");
  r.advance(0.2);
  const gui = data.guis![0];
  const id = (name: string) => gui.tree!.find((n) => n.name === name)!.id;
  const send = (name: string, t: string) => r.sim.handle("a", "gui", { g: gui.id, e: id(name), t });
  send("Przelacznik", "\u00011");
  send("Suwak", "\u000172.4");
  send("Suwak", "\u00019999");
  send("Jakosc", "\u0001Wysoka");
  send("Jakosc", "\u0001Hack");
  send("Najazd", "\u0002enter");
  send("Najazd", "\u0002leave");
  r.advance(0.2);
  assert.deepEqual(r.errors, []);
  for (const want of ["muzyka true", "glos 72", "glos 100", "jakosc Wysoka"]) assert.ok(r.said.includes(want), want + " w: " + r.said.join("|"));
  assert.ok(!r.said.some((s) => s === "jakosc Hack"), "nieznana opcja odrzucona");
  assert.ok(r.said.includes("wjechal") && r.said.includes("zjechal"));
  const props = (r.sent.filter((m) => m.type === "gui").at(-1)!.msg as { props: Record<string, Record<string, unknown>> }).props;
  assert.equal(props[gui.id + "/" + id("Najazd")].BackgroundTransparency, 0.5);
  assert.deepEqual(props[gui.id + "/" + id("Najazd")].Transition, { Time: 0.3, Easing: "Back" });
  assert.ok(String(props[gui.id + "/" + id("Najazd")].PlayAnim).startsWith("Pulse:"));
  assert.equal(props[gui.id + "/" + id("Glosnosc")]?.Value ?? props[gui.id + "/" + id("Suwak")].Value, 100);
  r.done();
});

test("hover bez ReportHover jest ignorowany, a CreateGui buduje komponent ze skryptu", () => {
  const tree = specToTree([{ cls: "TextButton", name: "Btn", text: "x" }], { theme: "glass" });
  const data = guiWorld([{ id: "gg", name: "H", open: true, elements: [], tree }], `StarterGui.H.Btn.MouseEnter:Connect(function() say("nie powinno") end)
onPlayerJoin(function(p)
  local t = CreateGui("toast", { text = "Brawo", kind = "success" }, StarterGui)
  say("toast " .. t.ClassName .. " " .. #t:GetChildren())
end)`);
  const r = run(data);
  r.join("a");
  r.advance(0.1);
  r.sim.handle("a", "gui", { g: "gg", e: data.guis![0].tree![0].id, t: "\u0002enter" });
  r.advance(0.1);
  assert.ok(!r.said.includes("nie powinno"));
  assert.deepEqual(r.errors, []);
  assert.ok(r.said.some((s) => s.startsWith("toast ")), r.said.join("|"));
  const ui = (r.sent.filter((m) => m.type === "gui").at(-1)!.msg as { ui?: { cls: string; props: Record<string, unknown> }[] }).ui ?? [];
  assert.ok(ui.some((n) => n.props.Text === "Brawo"), "komponent trafia do graczy");
  assert.equal(guiMsgText(undefined, data.guis![0], "Btn"), undefined);
  r.done();
});
