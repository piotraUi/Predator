// Układ okien: domyślny, naprawa zapisu, migracja z wersji 1, przenoszenie paneli, rozmiary.
import { test } from "node:test";
import assert from "node:assert/strict";
import { activeOf, closePanel, defaultLayout, movePanel, normalizeLayout, openIds, setActive, setSize, setSplit, sideOf, type PanelInfo } from "../layoutState.ts";

const PANELS: PanelInfo[] = [
  { id: "viewport", defaultDock: "center", order: 0 },
  { id: "toolbox", defaultDock: "left", order: 1 },
  { id: "explorer", defaultDock: "right", order: 1 },
  { id: "properties", defaultDock: "right", order: 2 },
  { id: "output", defaultDock: "bottom", order: 5 },
  { id: "hidden", defaultDock: "bottom", order: 6, hiddenByDefault: true },
];

test("układ domyślny: Toolbox z lewej, Eksplorator nad Właściwościami, Wyjście na dole", () => {
  const st = defaultLayout(PANELS);
  assert.deepEqual(st.docks.left.map((g) => g.tabs), [["toolbox"]]);
  assert.deepEqual(st.docks.right.map((g) => g.tabs), [["explorer"], ["properties"]]);
  assert.deepEqual(st.docks.bottom.map((g) => g.tabs), [["output"]]);
  assert.equal(sideOf(st, "hidden"), null);
  assert.equal(sideOf(st, "viewport"), null);
});

test("zapis i odczyt: ten sam układ po przejściu przez JSON", () => {
  let st = defaultLayout(PANELS);
  st = movePanel(st, "toolbox", "right", 0);
  st = setSize(st, "right", 400);
  st = setSplit(st, "right", 0.3);
  const back = normalizeLayout(JSON.parse(JSON.stringify(st)), PANELS);
  assert.deepEqual(back.docks, st.docks);
  assert.equal(back.size.right, 400);
  assert.equal(back.split.right, 0.3);
  assert.deepEqual(back.docks.right[0].tabs, ["explorer", "toolbox"]);
});

test("naprawa: nieznane panele, powtórzenia, wstawione śmieci, rozmiary poza zakresem, nowy panel", () => {
  const raw = {
    version: 2,
    docks: { left: [{ tabs: ["nie-ma", "toolbox", "toolbox"] }, { tabs: [] }], right: [{ tabs: ["explorer"] }, { tabs: ["properties"] }, { tabs: ["output"] }], bottom: "bzdura" },
    size: { left: 99999, right: -5, bottom: NaN },
    split: { right: 5 },
    collapsed: { left: true },
  };
  const st = normalizeLayout(raw, PANELS);
  assert.deepEqual(st.docks.left.map((g) => g.tabs), [["toolbox"]]);
  assert.equal(st.docks.right.length, 2, "najwyżej dwie grupy");
  assert.ok(st.docks.right[1].tabs.includes("output"), "nadmiarowa grupa dołącza do poprzedniej");
  assert.deepEqual(openIds(st).sort(), ["explorer", "output", "properties", "toolbox"]);
  assert.ok(st.size.left <= 560 && st.size.right >= 180 && Number.isFinite(st.size.bottom));
  assert.equal(st.split.right, 0.8);
  assert.equal(st.collapsed.left, true);
  // zupełne śmieci = układ domyślny
  assert.deepEqual(normalizeLayout("x", PANELS), defaultLayout(PANELS));
  assert.deepEqual(normalizeLayout(null, PANELS), defaultLayout(PANELS));
  // panel dodany po zapisie wchodzi do swojego doku
  const more = [...PANELS, { id: "nowy", defaultDock: "left", order: 9 }];
  assert.ok(normalizeLayout(JSON.parse(JSON.stringify(st)), more).docks.left[0].tabs.includes("nowy"));
});

test("migracja z wersji 1", () => {
  const v1 = { version: 1, docks: { left: [], right: ["explorer", "properties"], bottom: ["output"] }, active: { right: "explorer" }, size: { left: 260, right: 330, bottom: 150 }, collapsed: { bottom: true }, ribbonTab: "Model" };
  const st = normalizeLayout(v1, PANELS);
  assert.equal(st.version, 2);
  assert.deepEqual(st.docks.right.map((g) => g.tabs), [["explorer"], ["properties"]]);
  assert.equal(st.size.right, 330);
  assert.equal(st.collapsed.bottom, true);
  assert.equal(st.ribbonTab, "Model");
  assert.ok(st.docks.left[0].tabs.includes("toolbox"), "brakujący Toolbox wraca na lewo");
});

test("przenoszenie i zamykanie paneli, aktywna zakładka", () => {
  let st = defaultLayout(PANELS);
  st = movePanel(st, "output", "right", "new");
  assert.equal(sideOf(st, "output"), "right");
  assert.equal(st.docks.bottom.length, 0, "pusty dok znika");
  assert.equal(st.docks.right.length, 2, "nie powstaje trzecia grupa - dołącza");
  st = movePanel(st, "properties", "left", 0, "toolbox");
  assert.deepEqual(st.docks.left[0].tabs, ["properties", "toolbox"]);
  assert.equal(activeOf(st.docks.left[0]), "properties");
  st = setActive(st, "toolbox");
  assert.equal(activeOf(st.docks.left[0]), "toolbox");
  st = closePanel(st, "toolbox");
  assert.deepEqual(st.docks.left[0].tabs, ["properties"]);
  assert.equal(activeOf(st.docks.left[0]), "properties");
  const orig = defaultLayout(PANELS);
  movePanel(orig, "toolbox", "bottom");
  assert.deepEqual(orig.docks.left[0].tabs, ["toolbox"], "funkcje nie zmieniają starego stanu");
});
