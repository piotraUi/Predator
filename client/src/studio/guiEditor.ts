// Edytor GUI (Studio 2D i 3D) - jak w Robloxie: lista elementów (Explorer), podgląd ekranu z uchwytami i prowadnicami,
// cechy (Properties), biblioteka gotowych komponentów, motywy, szablony, cofanie, kopiuj / wklej, podgląd na telefonie,
// tablecie i komputerze. Wszystkie GUI są drzewami (stare, proste GUI zamieniają się na drzewo przy wczytaniu).
import { ic } from "./glyphs.ts";
import { MAX_GUI_IMAGE, MAX_GUIS, newGuiId, type GuiDef } from "../../../shared/gui.ts";
import { migrateGui } from "../../../shared/guiMigrate.ts";
import { isObject, layoutTree, MAX_TREE_NODES, MODIFIER_CLASSES, num, OBJECT_CLASSES, type Box, type GuiNode } from "../../../shared/guiTree.ts";
import { applyStyles, sanitizeStyles } from "../../../shared/guiStyle.ts";
import { COMPONENTS, buildComponent } from "../../../shared/guiComponents.ts";
import { applyTheme, ROLES, themeById, THEMES } from "../../../shared/guiThemes.ts";
import { GUI_TEMPLATES, guiFromTemplate } from "../../../shared/guiTemplates.ts";
import { GUI_FONTS } from "../../../shared/guiFonts.ts";
import { ICON_NAMES, iconDataUrl } from "../../../shared/guiIcons.ts";
import { lintAll } from "../../../shared/guiLint.ts";
import type { LuaValue } from "../../../shared/scripting/lua.ts";
import { pickFiles } from "../files.ts";
import { guiScale } from "../ui/guiOverlay.ts";
import { GuiTreeView } from "../ui/guiTreeView.ts";
import { h, toast } from "../ui/dom.ts";

export interface GuiEditorOpts {
  /** lista GUI gry (zmieniana w miejscu) */
  guis: GuiDef[];
  /** "2d" - przyciski przenoszą na poziomy, "3d" - do miejsc */
  mode: "2d" | "3d";
  /** gdzie GUI może być widoczne: poziomy 2D albo miejsca 3D [id, nazwa] */
  wheres: [string, string][];
  /** cele przycisków: nazwy poziomów (2D) albo [id, nazwa] miejsc (3D) */
  levels?: string[];
  places?: [string, string][];
  /** coś się zmieniło (zapis gry, współpraca) */
  onChange: () => void;
  onClose?: () => void;
}

// ---------- definicje właściwości ----------

type Kind = "udim2" | "udim" | "vec2" | "color" | "num" | "bool" | "text" | "image" | "colors" | "fades" | "font" | "state" | string[];
type Field = [name: string, kind: Kind, def: LuaValue, hint?: string];
const ud = (xs = 0, xo = 0, ys = 0, yo = 0) => ({ X: { Scale: xs, Offset: xo }, Y: { Scale: ys, Offset: yo } });
const one = (s = 0, o = 0) => ({ Scale: s, Offset: o });
const SOUNDS = ["", "click", "hover", "toggle", "pop", "open", "close", "success", "error", "coin", "pixel"];
const EASINGS = ["Quad", "Linear", "Sine", "Cubic", "Quart", "Expo", "Back", "Spring", "Elastic", "Bounce"];

const LAYOUT: Field[] = [
  ["Position", "udim2", ud()], ["Size", "udim2", ud(0, 200, 0, 100)], ["AnchorPoint", "vec2", { X: 0, Y: 0 }], ["Rotation", "num", 0],
  ["Visible", "bool", true], ["ZIndex", "num", 1], ["LayoutOrder", "num", 0], ["AutomaticSize", ["None", "X", "Y", "XY"], "None"], ["ClipsDescendants", "bool", false],
];
const LOOK: Field[] = [["BackgroundColor3", "color", "#a3a2a5"], ["BackgroundTransparency", "num", 0], ["BorderSizePixel", "num", 0], ["BorderColor3", "color", "#1b2a35"]];
const TEXT: Field[] = [
  ["Text", "text", ""], ["TextColor3", "color", "#1b2a35"], ["TextSize", "num", 14], ["TextScaled", "bool", false], ["TextWrapped", "bool", false],
  ["TextXAlignment", ["Left", "Center", "Right"], "Center"], ["TextYAlignment", ["Top", "Center", "Bottom"], "Center"], ["TextTransparency", "num", 0],
  ["TextStrokeColor3", "color", "#000000"], ["TextStrokeTransparency", "num", 1], ["Font", "font", "SourceSans"], ["Bold", "bool", false], ["Italic", "bool", false],
  ["RichText", "bool", false], ["TextTruncate", ["None", "AtEnd"], "None"],
];
const IMAGE: Field[] = [
  ["Image", "image", ""], ["ImageColor3", "color", "#ffffff"], ["ImageTransparency", "num", 0], ["ScaleType", ["Stretch", "Fit", "Crop", "Tile", "Slice"], "Stretch"],
  ["SliceCenter", "vec2", { X: 16, Y: 16 }, "X = lewy/prawy margines, Y = górny/dolny (9-slice)"], ["Pixelated", "bool", false], ["FlipX", "bool", false],
];
const INTERACT: Field[] = [
  ["Active", "bool", false], ["Interactable", "bool", true], ["Tooltip", "text", ""], ["Behavior", ["", "Toggle", "Slider", "Bar", "Dropdown", "Tabs", "Drag"], ""],
  ["Value", "text", "", "Toggle: true/false, Slider/Bar: liczba, Dropdown: tekst, Tabs: numer"], ["Min", "num", 0], ["Max", "num", 100], ["Step", "num", 0], ["Options", "text", "", "Lista: a|b|c"],
  ["Tags", "text", "", "Znaczniki do arkusza stylów, po spacji"], ["AutoHide", "num", 0, "Sekundy do samoukrycia (0 = nigdy)"], ["ReportHover", "bool", false, "MouseEnter / MouseLeave w skryptach"], ["SelectionColor", "color", "#ffd24a"],
];
const BUTTON: Field[] = [["AutoButtonColor", "bool", true]];
const ALIGN: Field[] = [["HorizontalAlignment", ["Left", "Center", "Right"], "Left"], ["VerticalAlignment", ["Top", "Center", "Bottom"], "Top"], ["SortOrder", ["LayoutOrder", "Name"], "LayoutOrder"]];
const FLEX = ["None", "Fill", "SpaceBetween", "SpaceAround", "SpaceEvenly"];

const GROUPS = (cls: string): [string, Field[]][] => {
  const g: [string, Field[]][] = [["Układ", LAYOUT], ["Wygląd", LOOK]];
  if (cls === "TextLabel" || cls === "TextButton" || cls === "TextBox") g.push(["Napis", TEXT]);
  if (cls === "TextBox") g.push(["Pole", [["PlaceholderText", "text", ""], ["MultiLine", "bool", false], ["TextEditable", "bool", true]]]);
  if (cls === "ImageLabel" || cls === "ImageButton") g.push(["Obrazek", IMAGE]);
  if (cls === "ImageButton") g.push(["Przycisk", [["HoverImage", "image", ""], ["PressedImage", "image", ""], ...BUTTON]]);
  if (cls === "TextButton") g.push(["Przycisk", BUTTON]);
  if (cls === "CanvasGroup") g.push(["Grupa", [["GroupTransparency", "num", 0]]]);
  if (cls === "ScrollingFrame") g.push(["Przewijanie", [["CanvasSize", "udim2", ud(0, 0, 2, 0)], ["AutomaticCanvasSize", ["None", "X", "Y", "XY"], "None"], ["ScrollBarThickness", "num", 12], ["ScrollingEnabled", "bool", true]]]);
  g.push(["Zachowanie", INTERACT]);
  return g;
};

const MOD_FIELDS: Record<string, Field[]> = {
  UICorner: [["CornerRadius", "udim", one(0, 8)]],
  UIStroke: [["Color", "color", "#000000"], ["Thickness", "num", 1], ["Transparency", "num", 0], ["ApplyStrokeMode", ["Contextual", "Border"], "Contextual"], ["Enabled", "bool", true]],
  UIGradient: [["Color", "colors", [{ t: 0, c: "#ffffff" }, { t: 1, c: "#808080" }]], ["Transparency", "fades", [{ t: 0, v: 0 }, { t: 1, v: 0 }]], ["Rotation", "num", 0], ["ApplyTo", ["Background", "Text"], "Background"], ["Enabled", "bool", true]],
  UIPadding: [["PaddingLeft", "udim", one()], ["PaddingRight", "udim", one()], ["PaddingTop", "udim", one()], ["PaddingBottom", "udim", one()]],
  UIScale: [["Scale", "num", 1]],
  UIListLayout: [["FillDirection", ["Vertical", "Horizontal"], "Vertical"], ["Padding", "udim", one()], ["Wraps", "bool", false], ["HorizontalFlex", FLEX, "None"], ["VerticalFlex", FLEX, "None"], ...ALIGN],
  UIFlexItem: [["FlexMode", ["None", "Grow", "Shrink", "Fill"], "Fill"], ["GrowRatio", "num", 1], ["ShrinkRatio", "num", 1], ["ItemLineAlignment", ["Automatic", "Start", "Center", "End"], "Automatic"]],
  UIGridLayout: [["FillDirection", ["Horizontal", "Vertical"], "Horizontal"], ["CellSize", "udim2", ud(0, 100, 0, 100)], ["CellPadding", "udim2", ud(0, 5, 0, 5)], ["FillDirectionMaxCells", "num", 0], ...ALIGN],
  UIPageLayout: [["FillDirection", ["Horizontal", "Vertical"], "Horizontal"], ["CurrentPage", "num", 0], ["Padding", "udim", one()], ["SortOrder", ["LayoutOrder", "Name"], "LayoutOrder"]],
  UITableLayout: [["Padding", "udim2", ud(0, 4, 0, 4)], ["FillEmptySpaceColumns", "bool", false]],
  UIAspectRatioConstraint: [["AspectRatio", "num", 1], ["AspectType", ["FitWithinMaxSize", "ScaleWithParentSize"], "FitWithinMaxSize"], ["DominantAxis", ["Width", "Height"], "Width"]],
  UISizeConstraint: [["MinSize", "vec2", { X: 0, Y: 0 }], ["MaxSize", "vec2", { X: 10000, Y: 10000 }]],
  UITextSizeConstraint: [["MinTextSize", "num", 1], ["MaxTextSize", "num", 100]],
  UIShadow: [["Color", "color", "#000000"], ["Transparency", "num", 0.5], ["Blur", "num", 16], ["OffsetX", "num", 0], ["OffsetY", "num", 6], ["Spread", "num", 0], ["Inset", "bool", false], ["Enabled", "bool", true]],
  UIBlur: [["Radius", "num", 12], ["Enabled", "bool", true]],
  UIPattern: [["Kind", ["Stripes", "Dots", "Grid", "Checker", "Diagonal"], "Stripes"], ["Color", "color", "#ffffff"], ["Transparency", "num", 0.85], ["Size", "num", 16], ["Angle", "num", 0], ["Enabled", "bool", true]],
  UIState: [["State", ["Hover", "Pressed", "Focus", "Selected", "Disabled"], "Hover"], ["Props", "state", {}]],
  UIAnimation: [
    ["Show", ["", "Fade", "Pop", "Zoom", "Bounce", "SlideUp", "SlideDown", "SlideLeft", "SlideRight", "Flip"], ""], ["Duration", "num", 0.3], ["Delay", "num", 0], ["Easing", EASINGS, "Quad"],
    ["Loop", ["", "Pulse", "Breathe", "Float", "Spin", "Wiggle", "Shake", "Glow"], ""], ["LoopDuration", "num", 1.6], ["Transition", "num", 0.15, "Sekundy płynnych zmian (stany, TweenTo)"],
  ],
  UISound: [["Click", SOUNDS, "click"], ["Hover", SOUNDS, ""], ["Volume", "num", 1]],
};

const COLOR_ROLE: Record<string, string> = { BackgroundColor3: "BgRole", TextColor3: "TextRole", ImageColor3: "ImageRole", Color: "ColorRole" };
const STATE_KEYS: [string, "color" | "num"][] = [["BackgroundColor3", "color"], ["BackgroundTransparency", "num"], ["TextColor3", "color"], ["ImageColor3", "color"], ["StrokeColor", "color"], ["Scale", "num"], ["Rotation", "num"], ["OffsetX", "num"], ["OffsetY", "num"], ["Brightness", "num"]];

/** właściwości nowego elementu */
function starter(cls: string): GuiNode["props"] {
  if (!isObject(cls)) return Object.fromEntries((MOD_FIELDS[cls] ?? []).filter(([n]) => n !== "Enabled").map(([n, , d]) => [n, structuredClone(d)]));
  const base: GuiNode["props"] = { Position: ud(0, 40, 0, 40), Size: ud(0, 200, 0, 60), BackgroundColor3: "#3a86ff", BorderSizePixel: 0 };
  if (cls.startsWith("Text")) Object.assign(base, { Text: cls === "TextBox" ? "" : cls === "TextButton" ? "Przycisk" : "Napis", TextSize: 24, TextColor3: "#ffffff", Font: "SourceSansBold" });
  if (cls === "TextLabel") base.BackgroundTransparency = 1;
  if (cls === "TextBox") Object.assign(base, { PlaceholderText: "Wpisz tekst", BackgroundColor3: "#2b2f3a" });
  if (cls === "ImageLabel" || cls === "ImageButton") Object.assign(base, { Size: ud(0, 64, 0, 64), Image: "icon:star", BackgroundTransparency: 1, ImageColor3: "#ffd24a" });
  if (cls === "Frame" || cls === "CanvasGroup" || cls === "ScrollingFrame") Object.assign(base, { Size: ud(0, 320, 0, 220), BackgroundColor3: "#1f2127" });
  return base;
}

/** obrazek z dysku jako data URL (zmniejszony, żeby zmieścił się w grze) */
async function pickGuiImage(): Promise<string | null> {
  const [f] = await pickFiles(["image/png", "image/jpeg", "image/gif", "image/webp"], false);
  if (!f) return null;
  const url = URL.createObjectURL(f);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    for (const max of [640, 420, 280]) {
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.naturalWidth * k));
      c.height = Math.max(1, Math.round(img.naturalHeight * k));
      c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
      for (const data of [c.toDataURL("image/png"), c.toDataURL("image/webp", 0.85)]) if (data.length <= MAX_GUI_IMAGE) return data;
    }
    toast("Obrazek jest za duży", "error");
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const DEVICES: [string, number, number][] = [
  ["Komputer 1280x720", 1280, 720],
  ["Telefon poziomo 844x390", 844, 390],
  ["Telefon pionowo 390x844", 390, 844],
  ["Tablet 1024x768", 1024, 768],
  ["Szeroki 1920x1080", 1920, 1080],
];

/** schowek między GUI (kopiowanie elementów) */
let clipboard: GuiNode[] = [];

interface Snapshot {
  tree: GuiNode[];
  name: string;
  open: boolean;
  modal: boolean;
  design: boolean;
  theme: string;
  styles: GuiDef["styles"];
}

export function openGuiEditor(o: GuiEditorOpts) {
  // stare GUI (elementy w procentach) zamieniamy na drzewo przy otwarciu
  o.guis.forEach((g, i) => (o.guis[i] = migrateGui(g)));
  o.guis.forEach((g) => (g.tree ??= []));
  let gui: GuiDef | null = o.guis[0] ?? null;
  let selected = "";
  let device = 0;
  let preview = false;
  let snap = true;
  let safe = false;
  let backdrop: "game" | "dark" | "light" = "game";
  let zoom = 1;
  let tab: "left" | "center" | "right" = "center";
  const undo: string[] = [];
  const redo: string[] = [];
  let lastPush = 0;
  let lastKey = "";
  const changed = () => o.onChange();

  const nodes = () => gui!.tree!;
  const node = () => (gui ? nodes().find((n) => n.id === selected) : undefined);

  // ---------- struktura ----------
  const list = h("div", { class: "ge-list" });
  const outline = h("div", { class: "ge-list ge-tree" });
  const guiProps = h("div", { class: "ge-guiprops" });
  const stage = h("div", { class: "ge-stage" });
  const stageWrap = h("div", { class: "ge-stage-wrap" }, stage);
  const elProps = h("div", { class: "ge-props" });
  const toolbar = h("div", { class: "ge-addbar" });
  const status = h("div", { class: "ge-status" });
  const screen = h("div", { class: "ge-screen" });
  const layer = h("div", { class: "gui-tree" });
  const overlay = h("div", { class: "ge-overlay" });
  const marker = h("div", { class: "ge-marker" });
  const guides = h("div", { class: "ge-guides" });
  const safeLayer = h("div", { class: "ge-safe" });
  marker.style.display = "none";
  const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
  for (const hd of HANDLES) {
    const el = h("div", { class: "ge-h ge-h-" + hd });
    el.addEventListener("pointerdown", (ev) => {
      const n = node();
      if (n) startDrag(n, ev, "resize", hd);
    });
    marker.append(el);
  }
  overlay.append(safeLayer, guides, marker);
  screen.append(layer, overlay);
  stage.append(screen);
  let view = newView();

  function newView() {
    layer.replaceChildren();
    return new GuiTreeView(layer, preview ? {} : { pick: (n, ev) => startDrag(nodes().find((x) => x.id === n.id) ?? n, ev, "move") });
  }

  // ---------- cofanie ----------
  const capture = (): string => JSON.stringify({ tree: gui!.tree ?? [], name: gui!.name, open: gui!.open, modal: !!gui!.modal, design: !!gui!.design, theme: gui!.theme ?? "", styles: gui!.styles } satisfies Snapshot);
  function restore(s: string) {
    const d = JSON.parse(s) as Snapshot;
    gui!.tree = d.tree;
    gui!.name = d.name;
    gui!.open = d.open;
    gui!.modal = d.modal || undefined;
    gui!.design = d.design || undefined;
    gui!.theme = d.theme || undefined;
    gui!.styles = d.styles;
    if (!nodes().some((n) => n.id === selected)) selected = "";
    changed();
    renderAll();
  }
  /** zmiana z zapisem do cofania; key łączy szybkie, kolejne zmiany tego samego pola w jedno cofnięcie */
  function mutate(fn: () => void, key = "") {
    if (!gui) return;
    const before = capture();
    fn();
    const now = Date.now();
    if (!(key && key === lastKey && now - lastPush < 800)) {
      undo.push(before);
      if (undo.length > 100) undo.shift();
      redo.length = 0;
    }
    lastKey = key;
    lastPush = now;
    changed();
    draw();
  }
  const doUndo = () => {
    const s = undo.pop();
    if (!s || !gui) return;
    redo.push(capture());
    restore(s);
  };
  const doRedo = () => {
    const s = redo.pop();
    if (!s || !gui) return;
    undo.push(capture());
    restore(s);
  };

  // ---------- geometria ----------
  const dims = (): [number, number] => {
    const w = gui?.world;
    if (w) return w.type === "surface" ? [800, 600] : [Math.max(200, (w.size?.ow ?? 0) || (w.size?.sw ?? 4) * 50), Math.max(80, (w.size?.oh ?? 0) || (w.size?.sh ?? 1) * 50)];
    return [DEVICES[device][1], DEVICES[device][2]];
  };
  const kOf = () => (gui?.design ? guiScale(...dims()) : 1);
  let boxes = new Map<string, { x: number; y: number; w: number; h: number; box: Box }>();
  function computeBoxes() {
    boxes = new Map();
    const [w, ht] = dims();
    const walk = (list: Box[], ox: number, oy: number) => {
      for (const b of list) {
        boxes.set(b.node.id, { x: ox + b.x, y: oy + b.y, w: b.w, h: b.h, box: b });
        walk(b.children, ox + b.x, oy + b.y);
      }
    };
    walk(layoutTree(applyStyles(nodes(), gui!.styles), w, ht, { k: kOf() }), 0, 0);
  }
  const scaleNow = () => (parseFloat(screen.style.transform.replace(/.*scale\(([\d.]+)\).*/, "$1")) || 1);

  function fit() {
    if (!gui) return;
    const [w, ht] = dims();
    const r = stageWrap.getBoundingClientRect();
    const s = Math.max(0.1, Math.min((r.width - 24) / w, (r.height - 24) / ht)) * zoom;
    stage.style.width = w * s + "px";
    stage.style.height = ht * s + "px";
    screen.style.cssText = `position:absolute;left:0;top:0;width:${w}px;height:${ht}px;transform:scale(${s});transform-origin:0 0`;
    stage.classList.toggle("ge-dark", backdrop === "dark");
    stage.classList.toggle("ge-light", backdrop === "light");
  }
  const ro = new ResizeObserver(() => draw());
  ro.observe(stageWrap);

  function draw() {
    if (!gui) return;
    fit();
    const [w, ht] = dims();
    view.render(applyStyles(nodes(), gui.styles), w, ht, kOf());
    computeBoxes();
    drawSafe(w, ht);
    drawMarker();
    const issues = lintAll(applyStyles(nodes(), gui.styles), { design: gui.design, modal: gui.modal });
    status.textContent = `${nodes().filter((n) => isObject(n.cls)).length} elementów, ${nodes().length} razem` + (issues.length ? ` | uwagi: ${issues.slice(0, 2).join("; ")}${issues.length > 2 ? ` (+${issues.length - 2})` : ""}` : " | układ bez uwag");
    status.classList.toggle("warn", issues.length > 0);
  }

  function drawSafe(w: number, ht: number) {
    safeLayer.replaceChildren();
    safeLayer.style.display = safe && !gui?.world ? "" : "none";
    if (!safe || gui?.world) return;
    const z = (l: string, x: number, y: number, ww: number, hh: number) => {
      const el = h("div", { class: "ge-safe-zone" }, l);
      el.style.cssText = `left:${x}px;top:${y}px;width:${ww}px;height:${hh}px`;
      safeLayer.append(el);
    };
    z("pasek gry", 0, 0, w, 56);
    z("czat", 0, 56, w * 0.34, ht * 0.18);
    z("tabela", w * 0.78, 56, w * 0.22, ht * 0.24);
    z("skróty i życie", w * 0.25, ht * 0.84, w * 0.5, ht * 0.16);
    if (w < 900) {
      z("drążek", 0, ht * 0.65, w * 0.25, ht * 0.35);
      z("skok", w * 0.8, ht * 0.7, w * 0.2, ht * 0.3);
    }
  }

  function drawMarker() {
    const b = selected ? boxes.get(selected) : undefined;
    if (!b || preview) return void (marker.style.display = "none");
    marker.style.cssText = `display:block;left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px`;
    const s = 1 / scaleNow();
    marker.style.setProperty("--hs", 10 * s + "px");
    marker.style.setProperty("--ho", -5 * s + "px");
    marker.style.outlineWidth = 2 * s + "px";
  }

  // ---------- przeciąganie ----------
  let drag: { n: GuiNode; mode: "move" | "resize"; hd: string; x: number; y: number; id: number; start: { pos: ReturnType<typeof ud>; size: ReturnType<typeof ud>; abs: { x: number; y: number; w: number; h: number } }; before: string; moved: boolean } | null = null;
  function startDrag(n: GuiNode, ev: PointerEvent, mode: "move" | "resize", hd = "") {
    ev.preventDefault();
    ev.stopPropagation();
    if (selected !== n.id) select(n.id);
    if (!isObject(n.cls)) return;
    const b = boxes.get(n.id);
    if (!b) return;
    const parent = nodes().find((x) => x.id === n.parent);
    const managed = !!parent && nodes().some((m) => m.parent === parent.id && ["UIListLayout", "UIGridLayout", "UIPageLayout", "UITableLayout"].includes(m.cls));
    if (managed && mode === "move") return void toast("Ten element ustawia układ (lista / siatka). Zmień kolejność w liście albo LayoutOrder.", "info");
    drag = {
      n, mode, hd, x: ev.clientX, y: ev.clientY, id: ev.pointerId, before: capture(), moved: false,
      start: { pos: structuredClone((n.props.Position ?? ud()) as ReturnType<typeof ud>), size: structuredClone((n.props.Size ?? ud(0, b.w, 0, b.h)) as ReturnType<typeof ud>), abs: { x: b.x, y: b.y, w: b.w, h: b.h } },
    };
    try {
      stage.setPointerCapture(ev.pointerId);
    } catch {
      /* zdarzenie bez prawdziwego wskaźnika */
    }
  }
  /** najbliższe linie prowadzące (krawędzie i środki rodzica oraz rodzeństwa) */
  function snapLines(n: GuiNode) {
    const xs: number[] = [], ys: number[] = [];
    const [sw, sh] = dims();
    const add = (b: { x: number; y: number; w: number; h: number }) => {
      xs.push(b.x, b.x + b.w / 2, b.x + b.w);
      ys.push(b.y, b.y + b.h / 2, b.y + b.h);
    };
    const parent = n.parent ? boxes.get(n.parent) : { x: 0, y: 0, w: sw, h: sh };
    if (parent) add(parent);
    for (const m of nodes()) if (m.id !== n.id && m.parent === n.parent && isObject(m.cls) && m.props.Visible !== false) { const b = boxes.get(m.id); if (b) add(b); }
    return { xs, ys };
  }
  stage.addEventListener("pointermove", (ev) => {
    if (!drag || ev.pointerId !== drag.id) return;
    const s = scaleNow();
    let dx = (ev.clientX - drag.x) / s;
    let dy = (ev.clientY - drag.y) / s;
    if (!drag.moved && Math.hypot(dx, dy) < 2) return;
    drag.moved = true;
    const { n, start, hd } = drag;
    const a = (n.props.AnchorPoint ?? { X: 0, Y: 0 }) as { X?: number; Y?: number };
    const ax = num(a.X), ay = num(a.Y);
    const lines = snap && !ev.altKey ? snapLines(n) : null;
    const thr = 6 / s;
    const gx: number[] = [], gy: number[] = [];
    // przyciąganie: wybiera najbliższą linię dla podanych współrzędnych krawędzi / środka
    const pull = (vals: number[], cands: number[] | undefined, out: number[]) => {
      if (!cands) return 0;
      let best = 0, bd = thr + 1;
      for (const v of vals) for (const c of cands) if (Math.abs(c - v) < bd) { bd = Math.abs(c - v); best = c - v; }
      if (bd <= thr) for (const v of vals) for (const c of cands) if (Math.abs(c - (v + best)) < 0.01) out.push(c);
      return bd <= thr ? best : 0;
    };
    const ab = start.abs;
    if (drag.mode === "move") {
      dx += pull([ab.x + dx, ab.x + dx + ab.w / 2, ab.x + dx + ab.w], lines?.xs, gx);
      dy += pull([ab.y + dy, ab.y + dy + ab.h / 2, ab.y + dy + ab.h], lines?.ys, gy);
      dx = Math.round(dx);
      dy = Math.round(dy);
      n.props.Position = { X: { Scale: num(start.pos.X?.Scale), Offset: num(start.pos.X?.Offset) + dx }, Y: { Scale: num(start.pos.Y?.Scale), Offset: num(start.pos.Y?.Offset) + dy } };
    } else {
      // uchwyt zmienia krawędzie: lewa / górna przesuwa też pozycję (zależnie od AnchorPoint)
      let dl = 0, dr = 0, dt = 0, db = 0;
      if (hd.includes("w")) dl = dx + pull([ab.x + dx], lines?.xs, gx);
      if (hd.includes("e")) dr = dx + pull([ab.x + ab.w + dx], lines?.xs, gx);
      if (hd.includes("n")) dt = dy + pull([ab.y + dy], lines?.ys, gy);
      if (hd.includes("s")) db = dy + pull([ab.y + ab.h + dy], lines?.ys, gy);
      [dl, dr, dt, db] = [dl, dr, dt, db].map(Math.round);
      const px = dl * (1 - ax) + dr * ax, py = dt * (1 - ay) + db * ay;
      n.props.Position = { X: { Scale: num(start.pos.X?.Scale), Offset: num(start.pos.X?.Offset) + px }, Y: { Scale: num(start.pos.Y?.Scale), Offset: num(start.pos.Y?.Offset) + py } };
      n.props.Size = { X: { Scale: num(start.size.X?.Scale), Offset: Math.max(-2000, num(start.size.X?.Offset) + dr - dl) }, Y: { Scale: num(start.size.Y?.Scale), Offset: Math.max(-2000, num(start.size.Y?.Offset) + db - dt) } };
    }
    draw();
    guides.replaceChildren(
      ...[...new Set(gx)].map((x) => Object.assign(h("div", { class: "ge-guide v" }), { style: `left:${x}px` })),
      ...[...new Set(gy)].map((y) => Object.assign(h("div", { class: "ge-guide hz" }), { style: `top:${y}px` })),
    );
  });
  const stop = (ev: PointerEvent) => {
    if (!drag || ev.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    guides.replaceChildren();
    if (d.moved) {
      undo.push(d.before);
      redo.length = 0;
      changed();
      renderProps();
    }
  };
  stage.addEventListener("pointerup", stop);
  stage.addEventListener("pointercancel", stop);
  // kliknięcie w puste miejsce odznacza
  stage.addEventListener("pointerdown", (ev) => {
    if (ev.target === stage || ev.target === screen || ev.target === overlay) select("");
  });

  // ---------- operacje na drzewie ----------
  const subtree = (id: string) => {
    const ids = new Set([id]);
    for (const n of nodes()) if (n.parent && ids.has(n.parent)) ids.add(n.id);
    return nodes().filter((n) => ids.has(n.id));
  };
  const uniqueName = (cls: string, base: string, parent?: string) => {
    let name = base || cls, k = 2;
    while (nodes().some((n) => n.parent === parent && n.name === name)) name = `${base || cls} ${k++}`;
    return name;
  };

  function select(id: string) {
    selected = id;
    drawMarker();
    renderOutline();
    renderProps();
  }

  /** kontener dla nowego elementu: zaznaczony obiekt albo jego rodzic (dla modyfikatora) */
  const containerFor = () => {
    const sel = node();
    return sel ? (isObject(sel.cls) ? sel.id : sel.parent) : undefined;
  };

  function add(cls: string) {
    if (!gui) return;
    if (nodes().length >= MAX_TREE_NODES) return toast(`Maksymalnie ${MAX_TREE_NODES} elementów`, "error");
    const parent = containerFor();
    if (!isObject(cls) && !parent) return toast("Najpierw zaznacz element, do którego dodać " + cls, "info");
    const created: GuiNode = { id: newGuiId(), cls, name: uniqueName(cls, cls, parent), props: starter(cls), ...(parent ? { parent } : {}) };
    mutate(() => nodes().push(created));
    select(created.id);
  }

  /** wstawia gotowy komponent (z wybranego motywu) do zaznaczonego kontenera albo na ekran */
  function addComponent(id: string) {
    if (!gui) return;
    const theme = gui.theme ?? "glass";
    const fresh = buildComponent(id, theme);
    if (!fresh.length) return;
    if (nodes().length + fresh.length > MAX_TREE_NODES) return toast(`Maksymalnie ${MAX_TREE_NODES} elementów`, "error");
    const parent = containerFor();
    const ids = new Map(fresh.map((n) => [n.id, newGuiId()]));
    const copy = fresh.map((n) => ({ ...n, id: ids.get(n.id)!, ...(n.parent ? { parent: ids.get(n.parent)! } : parent ? { parent } : {}) }));
    copy[0].name = uniqueName(copy[0].cls, copy[0].name, parent);
    // komponent wstawiony do układu zachowuje swój rozmiar, ale nie ma stałej pozycji
    mutate(() => nodes().push(...copy));
    select(copy[0].id);
  }

  function remove() {
    const sel = node();
    if (!sel) return;
    const gone = new Set(subtree(sel.id).map((n) => n.id));
    mutate(() => (gui!.tree = nodes().filter((n) => !gone.has(n.id))));
    select(sel.parent ?? "");
  }

  function cloneNodes(part: GuiNode[], parent: string | undefined, rename: boolean): GuiNode[] {
    const ids = new Map(part.map((n) => [n.id, newGuiId()]));
    const copy = part.map((n) => ({ ...structuredClone(n), id: ids.get(n.id)!, ...(n.parent && ids.has(n.parent) ? { parent: ids.get(n.parent)! } : parent ? { parent } : {}) }));
    if (!part[0].parent || !ids.has(part[0].parent)) {
      if (parent) copy[0].parent = parent;
      else delete copy[0].parent;
    }
    if (rename) copy[0].name = uniqueName(copy[0].cls, copy[0].name, copy[0].parent);
    return copy;
  }
  function duplicate() {
    const sel = node();
    if (!sel) return;
    const part = subtree(sel.id);
    if (nodes().length + part.length > MAX_TREE_NODES) return toast(`Maksymalnie ${MAX_TREE_NODES} elementów`, "error");
    const copy = cloneNodes(part, sel.parent, true);
    if (isObject(copy[0].cls) && copy[0].props.Position && !nodes().some((m) => m.parent === sel.parent && ["UIListLayout", "UIGridLayout"].includes(m.cls))) {
      const p = copy[0].props.Position as ReturnType<typeof ud>;
      copy[0].props.Position = { X: { ...p.X, Offset: num(p.X?.Offset) + 16 }, Y: { ...p.Y, Offset: num(p.Y?.Offset) + 16 } };
    }
    mutate(() => nodes().push(...copy));
    select(copy[0].id);
  }
  function copy() {
    const sel = node();
    if (sel) (clipboard = structuredClone(subtree(sel.id)), toast("Skopiowano " + sel.name, "good"));
  }
  function paste() {
    if (!gui || !clipboard.length) return;
    const parent = containerFor();
    if (!isObject(clipboard[0].cls) && !parent) return toast("Modyfikator wklejasz do zaznaczonego elementu", "info");
    const fresh = cloneNodes(clipboard, parent, true);
    if (nodes().length + fresh.length > MAX_TREE_NODES) return toast(`Maksymalnie ${MAX_TREE_NODES} elementów`, "error");
    mutate(() => nodes().push(...fresh));
    select(fresh[0].id);
  }

  /** przenosi element (z potomkami) do wnętrza celu albo przed / za nim */
  function move(id: string, targetId: string, where: "into" | "before" | "after") {
    const n = nodes().find((x) => x.id === id);
    const t = nodes().find((x) => x.id === targetId);
    if (!n || !t || id === targetId) return;
    const part = subtree(id);
    if (part.some((x) => x.id === targetId)) return toast("Nie można wstawić elementu w samego siebie", "error");
    if (where === "into" && !isObject(t.cls)) return;
    if (!isObject(n.cls) && where !== "into") return toast("Modyfikator musi być wewnątrz elementu", "info");
    if (!isObject(n.cls) && !isObject(t.cls)) return;
    mutate(() => {
      const rest = nodes().filter((x) => !part.includes(x));
      const tIds = new Set(rest.filter((x) => x.id === targetId || subtree2(rest, targetId).includes(x.id)).map((x) => x.id));
      const lastIdx = Math.max(...rest.map((x, i) => (tIds.has(x.id) ? i : -1)));
      const firstIdx = rest.findIndex((x) => x.id === targetId);
      const at = where === "before" ? firstIdx : lastIdx + 1;
      if (where === "into") n.parent = t.id;
      else if (t.parent) n.parent = t.parent;
      else delete n.parent;
      rest.splice(at, 0, ...part);
      gui!.tree = rest;
    });
    select(id);
  }
  const subtree2 = (all: GuiNode[], id: string) => {
    const ids = new Set([id]);
    for (const n of all) if (n.parent && ids.has(n.parent)) ids.add(n.id);
    return [...ids];
  };

  /** zamienia piksele na skalę względem rodzica (Position i Size) */
  function toScale() {
    const n = node();
    const b = n ? boxes.get(n.id) : undefined;
    if (!n || !b) return;
    const parent = n.parent ? boxes.get(n.parent) : { x: 0, y: 0, w: dims()[0], h: dims()[1] };
    if (!parent || parent.w <= 0 || parent.h <= 0) return;
    const a = (n.props.AnchorPoint ?? { X: 0, Y: 0 }) as { X?: number; Y?: number };
    mutate(() => {
      n.props.Size = ud(b.w / parent.w, 0, b.h / parent.h, 0);
      n.props.Position = ud((b.x - parent.x + num(a.X) * b.w) / parent.w, 0, (b.y - parent.y + num(a.Y) * b.h) / parent.h, 0);
    });
    renderProps();
  }
  function fill() {
    const n = node();
    if (!n) return;
    mutate(() => ((n.props.Position = ud()), (n.props.Size = ud(1, 0, 1, 0)), (n.props.AnchorPoint = { X: 0, Y: 0 })));
    renderProps();
  }
  function center() {
    const n = node();
    if (!n) return;
    mutate(() => {
      const s = (n.props.Size ?? ud(0, 200, 0, 100)) as ReturnType<typeof ud>;
      n.props.AnchorPoint = { X: 0.5, Y: 0.5 };
      n.props.Position = ud(0.5, 0, 0.5, 0);
      n.props.Size = s;
    });
    renderProps();
  }

  // ---------- lista elementów (Explorer) ----------
  function renderOutline() {
    if (!gui) return outline.replaceChildren();
    const rows: HTMLElement[] = [];
    const kids = new Map<string, GuiNode[]>();
    for (const n of nodes()) (kids.get(n.parent ?? "") ?? kids.set(n.parent ?? "", []).get(n.parent ?? "")!).push(n);
    const walk = (parent: string, depth: number) => {
      for (const n of kids.get(parent) ?? []) {
        const obj = isObject(n.cls);
        const hidden = n.props.Visible === false || n.props.Enabled === false;
        const row = h("div", { class: "ge-row" + (n.id === selected ? " active" : "") + (obj ? "" : " mod"), draggable: true, style: `padding-left:${6 + depth * 14}px` });
        const label = h("button", { class: "ge-row-main", onClick: () => select(n.id) }, h("span", { class: "ge-cls" }, obj ? n.cls.replace(/^(Text|Image)/, "$1").slice(0, 2) : "ui"), h("span", { class: "ge-name" + (hidden ? " dim" : "") }, n.name), h("span", { class: "tree-kind" }, n.cls));
        const eye = h("button", { class: "ge-eye" + (hidden ? " off" : ""), title: obj ? "Pokaż / ukryj" : "Włącz / wyłącz", onClick: (e: Event) => { e.stopPropagation(); mutate(() => (obj ? (n.props.Visible = hidden) : (n.props.Enabled = hidden))); renderOutline(); } }, hidden ? "○" : "●");
        const up = h("button", { class: "ge-mv", title: "Wyżej", onClick: (e: Event) => { e.stopPropagation(); shift(n, -1); } }, "↑");
        const down = h("button", { class: "ge-mv", title: "Niżej", onClick: (e: Event) => { e.stopPropagation(); shift(n, 1); } }, "↓");
        row.append(label, up, down, eye);
        row.addEventListener("dragstart", (e) => (e.dataTransfer?.setData("text/plain", n.id), (e.dataTransfer!.effectAllowed = "move")));
        row.addEventListener("dragover", (e) => { e.preventDefault(); const r = row.getBoundingClientRect(); const f = (e.clientY - r.top) / r.height; row.dataset.drop = f < 0.25 ? "before" : f > 0.75 ? "after" : "into"; });
        row.addEventListener("dragleave", () => delete row.dataset.drop);
        row.addEventListener("drop", (e) => { e.preventDefault(); const w = (row.dataset.drop as "into" | "before" | "after") || "into"; delete row.dataset.drop; const id = e.dataTransfer?.getData("text/plain"); if (id) move(id, n.id, w); });
        rows.push(row);
        walk(n.id, depth + 1);
      }
    };
    walk("", 0);
    outline.replaceChildren(
      h("div", { class: "panel-title" }, "Elementy", h("span", { class: "panel-actions" }, h("button", { class: "btn small", onClick: duplicate, title: "Ctrl+D" }, "Kopia"), h("button", { class: "btn small danger", onClick: remove, title: "Delete" }, "Usuń"))),
      ...(rows.length ? rows : [h("p", { class: "panel-hint" }, "Pusto. Dodaj element z paska nad podglądem albo wstaw gotowy komponent.")]),
    );
    outline.querySelector(".active")?.scrollIntoView({ block: "nearest" });
  }
  /** przesuwa element o jedno miejsce wśród rodzeństwa */
  function shift(n: GuiNode, dir: -1 | 1) {
    const sibs = nodes().filter((x) => x.parent === n.parent && isObject(x.cls) === isObject(n.cls));
    const i = sibs.indexOf(n);
    const other = sibs[i + dir];
    if (!other) return;
    move(n.id, other.id, dir < 0 ? "before" : "after");
  }

  // ---------- cechy (Properties) ----------
  function textInput(value: string, set: (v: string) => void, key: string, type = "text") {
    const i = h("input", { type, value });
    i.addEventListener("input", () => mutate(() => set(i.value), key));
    return i;
  }
  const numInput = (value: number, set: (v: number) => void, key: string) => {
    const i = h("input", { type: "number", step: "any", value: String(Math.round(value * 1000) / 1000) });
    i.addEventListener("input", () => Number.isFinite(i.valueAsNumber) && mutate(() => set(i.valueAsNumber), key));
    return i;
  };

  function editor(n: GuiNode, [name, kind, def]: Field): HTMLElement {
    const value = n.props[name] ?? def;
    const key = n.id + name;
    const set = (v: LuaValue) => (n.props[name] = v);
    const row = (...kids: HTMLElement[]) => h("div", { class: "xy" }, ...kids);
    if (Array.isArray(kind)) {
      const opts = kind.includes(String(value)) ? kind : [...kind, String(value)];
      const s = h("select", null, opts.map((v) => h("option", { value: v, selected: v === value }, v || "(brak)")));
      s.addEventListener("change", () => (mutate(() => set(s.value), key), name === "Behavior" && renderProps()));
      return s;
    }
    switch (kind) {
      case "bool": {
        const i = h("input", { type: "checkbox", checked: value === true });
        i.addEventListener("change", () => mutate(() => set(i.checked), key));
        return i;
      }
      case "num":
        return numInput(num(value), (v) => set(v), key);
      case "color": {
        const c = h("input", { type: "color", value: /^#[0-9a-f]{6}$/i.test(String(value)) ? String(value) : "#ffffff" });
        const roleProp = COLOR_ROLE[name];
        c.addEventListener("input", () => mutate(() => (set(c.value), roleProp && delete n.props[roleProp]), key));
        if (!roleProp) return c;
        const role = h("select", { class: "ge-role", title: "Rola motywu: kolor zmienia się z motywem" }, [h("option", { value: "" }, "własny"), ...ROLES.map((r) => h("option", { value: r, selected: n.props[roleProp] === r }, r))]);
        role.addEventListener("change", () => mutate(() => {
          if (role.value) {
            n.props[roleProp] = role.value;
            set(themeById(gui!.theme).colors[role.value as keyof ReturnType<typeof themeById>["colors"]]);
          } else delete n.props[roleProp];
        }));
        return row(c, role);
      }
      case "text": {
        const t = h("textarea", { rows: name === "Text" ? 2 : 1, maxLength: 2000 });
        t.value = String(value);
        t.addEventListener("input", () => mutate(() => set(name === "Value" && /^-?\d+(\.\d+)?$/.test(t.value) ? Number(t.value) : name === "Value" && (t.value === "true" || t.value === "false") ? t.value === "true" : t.value), key));
        return t;
      }
      case "font": {
        const s = h("select", null, GUI_FONTS.map((f) => h("option", { value: f.id, selected: f.id === value }, f.label)));
        s.addEventListener("change", () => mutate(() => set(s.value), key));
        s.style.fontFamily = "inherit";
        return s;
      }
      case "image": {
        const cur = String(value);
        const t = textInput(cur.startsWith("data:") ? "(plik z dysku)" : cur, (v) => !v.startsWith("(") && set(v), key);
        const file = h("button", { class: "btn small", title: "Plik z dysku", onClick: async () => { const url = await pickGuiImage(); if (url) (mutate(() => set(url)), renderProps()); } }, "Plik");
        const icons = h("button", { class: "btn small", title: "Ikona wektorowa", onClick: () => iconDialog((name_) => (mutate(() => set("icon:" + name_)), renderProps())) }, "Ikona");
        return row(t, h("div", { class: "row" }, file, icons));
      }
      case "udim": {
        const u = structuredClone(value) as { Scale?: number; Offset?: number };
        const put = (k: "Scale" | "Offset") => (v: number) => ((u[k] = v), set({ Scale: num(u.Scale), Offset: num(u.Offset) }));
        return row(numInput(num(u.Scale), put("Scale"), key + "s"), numInput(num(u.Offset), put("Offset"), key + "o"));
      }
      case "udim2": {
        const u = structuredClone(value) as ReturnType<typeof ud>;
        const cell = (axis: "X" | "Y", k: "Scale" | "Offset") => numInput(num(u[axis]?.[k]), (v) => ((u[axis] = { ...(u[axis] ?? one()), [k]: v }), set(structuredClone(u))), key + axis + k);
        return h("div", null, h("div", { class: "ge-udim-h" }, h("span", null, "skala"), h("span", null, "piksele")), row(cell("X", "Scale"), cell("X", "Offset")), row(cell("Y", "Scale"), cell("Y", "Offset")));
      }
      case "vec2": {
        const p = structuredClone(value) as { X?: number; Y?: number };
        const put = (k: "X" | "Y") => (v: number) => ((p[k] = v), set({ X: num(p.X), Y: num(p.Y) }));
        return row(numInput(num(p.X), put("X"), key + "x"), numInput(num(p.Y), put("Y"), key + "y"));
      }
      case "state": {
        const props = { ...((value ?? {}) as Record<string, LuaValue>) };
        const box = h("div", { class: "ge-state" });
        for (const [k, type] of STATE_KEYS) {
          const on = k in props;
          const chk = h("input", { type: "checkbox", checked: on });
          const input = type === "color" ? h("input", { type: "color", value: typeof props[k] === "string" ? String(props[k]) : "#ffffff" }) : h("input", { type: "number", step: "any", value: String(typeof props[k] === "number" ? props[k] : k === "Scale" || k === "Brightness" ? 1 : 0) });
          const apply = () => mutate(() => {
            const next = { ...props };
            if (chk.checked) next[k] = type === "color" ? input.value : Number(input.value);
            else delete next[k];
            set(next);
          }, key + k);
          chk.addEventListener("change", apply);
          input.addEventListener("input", () => chk.checked && apply());
          box.append(h("label", { class: "ge-state-row" }, chk, h("span", null, k), input));
        }
        return box;
      }
      default: {
        // gradient: lista punktów (kolor albo przezroczystość)
        const stops = structuredClone(value) as unknown as { t: number; c?: string; v?: number }[];
        const put = () => set(structuredClone(stops) as unknown as LuaValue);
        const wrap = h("div", { class: "ge-stops" });
        stops.forEach((s, i) => {
          const r = h("div", { class: "ge-stop" }, numInput(s.t, (v) => ((s.t = Math.min(1, Math.max(0, v))), put()), key + "t" + i),
            kind === "colors" ? textInput(s.c ?? "#ffffff", (v) => ((s.c = v), put()), key + "c" + i, "color") : numInput(num(s.v), (v) => ((s.v = v), put()), key + "v" + i),
            h("button", { class: "ge-mv", onClick: () => { if (stops.length > 2) { stops.splice(i, 1); mutate(put); renderProps(); } } }, "×"));
          wrap.append(r);
        });
        wrap.append(h("button", { class: "btn small", onClick: () => { stops.push(kind === "colors" ? { t: 1, c: "#ffffff" } : { t: 1, v: 0 }); stops.sort((a, b) => a.t - b.t); mutate(put); renderProps(); } }, "+ punkt"));
        return wrap;
      }
    }
  }

  function renderProps() {
    const n = node();
    if (!n) {
      elProps.replaceChildren(h("div", { class: "prop-group" }, "Element"), h("p", { class: "panel-hint" }, "Kliknij element na podglądzie albo na liście. Pary liczb w UDim2 to: skala (część rodzica) i piksele. Strzałki przesuwają o 1 px (Shift: 10), Alt wyłącza przyciąganie."));
      return;
    }
    const groups: [string, Field[]][] = isObject(n.cls) ? GROUPS(n.cls) : [["Cechy", MOD_FIELDS[n.cls] ?? []]];
    const name = textInput(n.name, (v) => (n.name = v.trim().slice(0, 60) || n.name), n.id + "name");
    name.addEventListener("change", renderOutline);
    const own = new Set(subtree(n.id).map((x) => x.id));
    const parent = h("select", null, [h("option", { value: "", selected: !n.parent }, "(ekran)"), ...nodes().filter((x) => isObject(x.cls) && !own.has(x.id)).map((x) => h("option", { value: x.id, selected: x.id === n.parent }, x.name))]);
    parent.addEventListener("change", () => parent.value ? move(n.id, parent.value, "into") : (isObject(n.cls) ? moveToRoot(n) : null));
    const body: HTMLElement[] = [h("div", { class: "prop-group" }, n.cls), h("label", { class: "prop" }, "Name", name), h("label", { class: "prop" }, "Parent", parent)];
    if (isObject(n.cls)) body.push(h("div", { class: "row wrap ge-quick" }, h("button", { class: "btn small", onClick: fill, title: "Position 0, Size 100%" }, "Wypełnij rodzica"), h("button", { class: "btn small", onClick: center }, "Środek"), h("button", { class: "btn small", onClick: toScale, title: "Zamień piksele na skalę rodzica" }, "Piksele → skala"), anchorPicker(n)));
    for (const [title, fields] of groups) {
      const shown = fields.filter(([f]) => !(f === "Value" || f === "Min" || f === "Max" || f === "Step" || f === "Options") || n.props.Behavior);
      const visible = shown.filter(([f]) => {
        if (f === "Options") return n.props.Behavior === "Dropdown";
        if (f === "Min" || f === "Max" || f === "Step") return n.props.Behavior === "Slider" || n.props.Behavior === "Bar";
        return true;
      });
      if (!visible.length) continue;
      body.push(h("div", { class: "prop-group" }, title), ...visible.map((f) => h("label", { class: "prop", title: f[3] ?? "" }, f[0], editor(n, f), f[3] ? h("span", { class: "hint" }, f[3]) : null)));
    }
    if (isObject(n.cls)) body.push(h("div", { class: "prop-group" }, "Dodaj wygląd"), modifierBar());
    body.push(h("div", { class: "row wrap" }, h("button", { class: "btn small", onClick: duplicate }, "Kopia"), h("button", { class: "btn small", onClick: copy }, "Kopiuj"), h("button", { class: "btn small", onClick: paste }, "Wklej"), h("button", { class: "btn small danger", onClick: remove }, "Usuń")));
    elProps.replaceChildren(...body);
  }
  function moveToRoot(n: GuiNode) {
    mutate(() => {
      const part = subtree(n.id);
      gui!.tree = [...nodes().filter((x) => !part.includes(x)), ...part];
      delete n.parent;
    });
    renderOutline();
  }
  function anchorPicker(n: GuiNode) {
    const a = (n.props.AnchorPoint ?? { X: 0, Y: 0 }) as { X?: number; Y?: number };
    const grid = h("div", { class: "ge-anchor", title: "AnchorPoint" });
    for (const y of [0, 0.5, 1]) for (const x of [0, 0.5, 1]) {
      const on = num(a.X) === x && num(a.Y) === y;
      grid.append(h("button", { class: on ? "on" : "", onClick: () => { mutate(() => (n.props.AnchorPoint = { X: x, Y: y })); renderProps(); } }));
    }
    return grid;
  }
  /** pasek dodawania modyfikatorów do zaznaczonego elementu */
  function modifierBar() {
    const s = h("select", { class: "ge-add" }, [h("option", { value: "" }, "+ modyfikator…"), ...MODIFIER_CLASSES.map((c) => h("option", { value: c }, c))]);
    s.addEventListener("change", () => (s.value && add(s.value), (s.value = "")));
    return s;
  }

  // ---------- okna dialogowe ----------
  function dialog(title: string, body: HTMLElement) {
    const dlg = h("div", { class: "modal-bg", onClick: (e: Event) => e.target === dlg && dlg.remove() }, h("div", { class: "modal ge-modal" }, h("div", { class: "modal-head" }, h("h2", null, title), h("button", { class: "icon-btn", onClick: () => dlg.remove() }, ic("close"))), body));
    document.body.append(dlg);
    return dlg;
  }
  function iconDialog(pick: (name: string) => void) {
    const grid = h("div", { class: "modal-body ge-icons" });
    const dlg = dialog("Ikony", grid);
    for (const name of ICON_NAMES) {
      const b = h("button", { class: "ge-icon", title: name, onClick: () => (pick(name), dlg.remove()) });
      const i = h("span", null);
      i.style.cssText = `display:block;width:28px;height:28px;background:currentColor;-webkit-mask:url("${iconDataUrl(name)}") center/contain no-repeat;mask:url("${iconDataUrl(name)}") center/contain no-repeat`;
      b.append(i, h("small", null, name));
      grid.append(b);
    }
  }
  function componentDialog() {
    if (!gui) return;
    const theme = gui.theme ?? "glass";
    const body = h("div", { class: "modal-body" });
    const dlg = dialog("Gotowe komponenty", body);
    body.append(h("p", { class: "panel-hint" }, `Motyw: ${themeById(theme).name}. Komponent trafia do zaznaczonego elementu (albo na ekran).`));
    for (const cat of ["Okna", "Przyciski", "Pola", "Paski", "Gra", "Układ"] as const) {
      const items = COMPONENTS.filter((c) => c.category === cat);
      body.append(h("div", { class: "prop-group" }, cat), h("div", { class: "ge-templates" }, ...items.map((c) => h("button", { class: "ge-template", onClick: () => (addComponent(c.id), dlg.remove()) }, h("b", null, c.name), h("span", null, c.desc)))));
    }
  }
  function themeDialog() {
    if (!gui) return;
    const g = gui;
    const body = h("div", { class: "modal-body ge-templates" });
    const dlg = dialog("Motyw", body);
    for (const t of THEMES) {
      const sw = h("div", { class: "ge-swatch" }, ...(["bg", "surface", "primary", "accent", "text"] as const).map((r) => Object.assign(h("i", null), { style: `background:${t.colors[r]}` })));
      body.append(h("button", { class: "ge-template" + (g.theme === t.id ? " on" : ""), onClick: () => { mutate(() => { g.tree = applyTheme(nodes(), t); g.theme = t.id; }); renderAll(); dlg.remove(); } }, sw, h("b", null, t.name), h("span", null, t.desc)));
    }
    body.append(h("p", { class: "panel-hint" }, "Motyw przekolorowuje elementy zrobione z komponentów i elementy z rolami kolorów (pole „rola” przy kolorze)."));
  }
  function newGuiDialog() {
    if (o.guis.length >= MAX_GUIS) return toast(`Maksymalnie ${MAX_GUIS} GUI`, "error");
    const body = h("div", { class: "modal-body ge-templates" });
    const dlg = dialog("Nowe GUI", body);
    const themeSel = h("select", { class: "ge-theme-sel" }, THEMES.map((t) => h("option", { value: t.id, selected: t.id === "glass" }, t.name)));
    const pick = (id: string, label: string) => {
      let nm = label, k = 2;
      while (o.guis.some((g) => g.name === nm)) nm = `${label} ${k++}`;
      const g = guiFromTemplate(id, nm, themeSel.value);
      o.guis.push(g);
      gui = g;
      selected = "";
      changed();
      renderAll();
      dlg.remove();
    };
    body.before(h("div", { class: "ge-themebar" }, h("span", null, "Motyw:"), themeSel));
    for (const t of GUI_TEMPLATES) body.append(h("button", { class: "ge-template", onClick: () => pick(t.id, t.name) }, h("b", null, t.name), h("span", null, t.desc)));
  }

  // ---------- lista GUI i ustawienia GUI ----------
  function renderList() {
    list.replaceChildren(
      h("div", { class: "panel-title" }, "GUI w grze", h("span", { class: "panel-actions" }, h("button", { class: "btn small", onClick: newGuiDialog }, "+ Nowe"))),
      ...(o.guis.length
        ? o.guis.map((g) => h("button", { class: "tree-item " + (g === gui ? "active" : ""), onClick: () => ((gui = g), (selected = ""), (view = newView()), (undo.length = 0), (redo.length = 0), renderAll()) }, h("span", { class: "tree-icon" }, g.modal ? ic("window") : ic("rect")), g.name, g.open ? h("span", { class: "tree-kind" }, "od startu") : ""))
        : [h("p", { class: "panel-hint" }, "Nie ma jeszcze GUI. Kliknij „+ Nowe” i wybierz szablon - np. menu z przyciskiem Graj.")]),
    );
  }
  function renderGuiProps() {
    if (!gui) return guiProps.replaceChildren();
    const g = gui;
    const field = (label: string, input: HTMLElement, hint?: string) => h("label", { class: "prop" }, label, input, hint ? h("span", { class: "hint" }, hint) : null);
    const name = textInput(g.name, (v) => (g.name = v.trim() || g.name), "guiname");
    name.addEventListener("change", renderList);
    const where = h("select", null, [["", o.mode === "2d" ? "Na każdym poziomie" : "W każdym miejscu"], ...o.wheres].map(([v, l]) => h("option", { value: v, selected: (g.where ?? "") === v }, l)));
    where.addEventListener("change", () => mutate(() => (g.where = where.value || undefined)));
    const check = (label: string, value: boolean, set: (v: boolean) => void, hint?: string) => {
      const i = h("input", { type: "checkbox", checked: value });
      i.addEventListener("change", () => (mutate(() => set(i.checked)), renderList()));
      return h("label", { class: "prop check", title: hint ?? "" }, i, label);
    };
    const styles = h("textarea", { rows: 4, class: "ge-json", placeholder: '[{"sel":"TextButton","props":{"TextSize":22}}]' });
    styles.value = g.styles ? JSON.stringify(g.styles) : "";
    styles.addEventListener("change", () => {
      let parsed: unknown;
      try {
        parsed = styles.value.trim() ? JSON.parse(styles.value) : [];
      } catch {
        return toast("To nie jest poprawny JSON", "error");
      }
      mutate(() => (g.styles = sanitizeStyles(parsed)));
    });
    guiProps.replaceChildren(
      h("div", { class: "prop-group" }, "To GUI"),
      field("Nazwa (dla skryptów)", name),
      check("Widoczne od startu", g.open, (v) => (g.open = v)),
      check("Zatrzymuje grę pod spodem (menu)", !!g.modal, (v) => (g.modal = v || undefined), "Dodaj też półprzezroczyste tło na cały ekran"),
      check("Piksele skalują się z ekranem (jak stare GUI)", !!g.design, (v) => (g.design = v || undefined), "Bez tego 1 piksel = 1 piksel ekranu, jak w Robloxie"),
      field("Gdzie", where, o.mode === "2d" ? "Np. tylko na poziomie menu" : "Np. tylko w miejscu menu"),
      h("div", { class: "row wrap" }, h("button", { class: "btn small", onClick: themeDialog }, "Motyw: " + themeById(g.theme).name), h("button", { class: "btn small", onClick: componentDialog }, "+ Komponent")),
      h("details", { class: "ge-styles" }, h("summary", null, "Arkusz stylów"), styles, h("span", { class: "hint" }, "Reguły: Klasa, .znacznik, #Nazwa; własne cechy elementu zawsze wygrywają.")),
      h("div", { class: "row wrap" },
        h("button", { class: "btn small", onClick: () => { if (o.guis.length >= MAX_GUIS) return; const c: GuiDef = { ...structuredClone(g), id: newGuiId(), name: g.name + " kopia" }; o.guis.push(c); gui = c; changed(); renderAll(); } }, ic("copy", 14), "Kopia"),
        h("button", { class: "btn small danger", onClick: () => { o.guis.splice(o.guis.indexOf(g), 1); gui = o.guis[0] ?? null; selected = ""; changed(); renderAll(); } }, "Usuń GUI"),
      ),
    );
  }

  // ---------- pasek narzędzi nad podglądem ----------
  function renderToolbar() {
    const choose = (label: string, items: readonly string[], on: (v: string) => void) => {
      const s = h("select", { class: "ge-add" }, [h("option", { value: "" }, label), ...items.map((c) => h("option", { value: c }, c))]);
      s.addEventListener("change", () => (s.value && on(s.value), (s.value = "")));
      return s;
    };
    const toggle = (label: string, on: boolean, fn: () => void, title = "") => h("button", { class: "btn small" + (on ? " primary" : ""), title, onClick: fn }, label);
    const dev = h("select", { class: "ge-add", title: "Rozmiar ekranu podglądu" }, DEVICES.map(([l], i) => h("option", { value: String(i), selected: i === device }, l)));
    dev.addEventListener("change", () => ((device = Number(dev.value)), draw()));
    toolbar.replaceChildren(
      choose("+ Element", OBJECT_CLASSES, add),
      h("button", { class: "btn small", onClick: componentDialog }, "+ Komponent"),
      h("span", { class: "ge-sep" }),
      h("button", { class: "btn small", onClick: doUndo, title: "Ctrl+Z" }, "↶"),
      h("button", { class: "btn small", onClick: doRedo, title: "Ctrl+Y" }, "↷"),
      toggle("Przyciąganie", snap, () => ((snap = !snap), renderToolbar()), "Alt przy przeciąganiu wyłącza"),
      toggle("Strefy gry", safe, () => ((safe = !safe), renderToolbar(), draw()), "Pokazuje, gdzie Predator rysuje swój interfejs"),
      toggle("Test", preview, () => ((preview = !preview), (view = newView()), renderToolbar(), draw()), "Wyłącza uchwyty: najechanie, kliknięcia, animacje i suwaki działają jak w grze"),
      dev,
      h("select", { class: "ge-add", title: "Tło podglądu", onChange: (e: Event) => ((backdrop = (e.target as HTMLSelectElement).value as typeof backdrop), draw()) }, [["game", "Tło: gra"], ["dark", "Tło: ciemne"], ["light", "Tło: jasne"]].map(([v, l]) => h("option", { value: v, selected: v === backdrop }, l))),
      h("button", { class: "btn small", onClick: () => ((zoom = Math.max(0.4, zoom - 0.2)), draw()) }, "−"),
      h("button", { class: "btn small", onClick: () => ((zoom = Math.min(3, zoom + 0.2)), draw()) }, "+"),
    );
  }

  function renderAll() {
    renderList();
    renderGuiProps();
    renderToolbar();
    renderOutline();
    renderProps();
    stage.style.display = gui ? "" : "none";
    if (gui) draw();
    else status.textContent = "Utwórz GUI (+ Nowe), żeby zacząć.";
  }

  // ---------- klawisze ----------
  function onKey(ev: KeyboardEvent) {
    const t = ev.target as HTMLElement;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT")) return;
    if (!document.body.contains(root) || document.querySelector(".ge-modal")) return;
    const ctrl = ev.ctrlKey || ev.metaKey;
    const done = () => (ev.preventDefault(), ev.stopPropagation());
    if (ctrl && ev.key.toLowerCase() === "z") return done(), ev.shiftKey ? doRedo() : doUndo();
    if (ctrl && ev.key.toLowerCase() === "y") return done(), doRedo();
    if (ctrl && ev.key.toLowerCase() === "c") return done(), copy();
    if (ctrl && ev.key.toLowerCase() === "v") return done(), paste();
    if (ctrl && ev.key.toLowerCase() === "d") return done(), duplicate();
    if (ev.key === "Escape") return select("");
    const n = node();
    if (!gui || !n) return;
    if (ev.key === "Delete" || ev.key === "Backspace") return done(), remove();
    if (ev.key.startsWith("Arrow") && isObject(n.cls)) {
      done();
      const s = ev.shiftKey ? 10 : 1;
      const dx = ev.key === "ArrowLeft" ? -s : ev.key === "ArrowRight" ? s : 0;
      const dy = ev.key === "ArrowUp" ? -s : ev.key === "ArrowDown" ? s : 0;
      mutate(() => {
        const p = (n.props.Position ?? ud()) as ReturnType<typeof ud>;
        n.props.Position = { X: { Scale: num(p.X?.Scale), Offset: num(p.X?.Offset) + dx }, Y: { Scale: num(p.Y?.Scale), Offset: num(p.Y?.Offset) + dy } };
      }, n.id + "nudge");
      renderProps();
    }
  }
  window.addEventListener("keydown", onKey, true);

  const close = () => {
    window.removeEventListener("keydown", onKey, true);
    ro.disconnect();
    view.dispose();
    root.remove();
    o.onClose?.();
  };
  const tabBtn = (id: typeof tab, label: string) => h("button", { class: "btn small ge-tab", "data-tab": id, onClick: () => ((tab = id), root.setAttribute("data-tab", id), draw()) }, label);
  const root = h(
    "div",
    { class: "gui-editor ge2", "data-tab": tab },
    h("div", { class: "script-top" }, h("b", null, ic("window", 14), "Edytor GUI"), h("span", { class: "muted ge-tip" }, "Przeciągnij element, uchwyty zmieniają rozmiar. Skrypty: showGui, hideGui, setGuiText, StarterGui.Menu.Przycisk.Activated."), h("button", { class: "btn primary", style: "margin-left:auto", onClick: close }, "Gotowe")),
    h("div", { class: "ge-tabs" }, tabBtn("left", "Elementy"), tabBtn("center", "Podgląd"), tabBtn("right", "Cechy")),
    h("div", { class: "ge-body" }, h("aside", { class: "ge-left" }, list, outline, guiProps), h("div", { class: "ge-center" }, toolbar, stageWrap, status), h("aside", { class: "ge-right" }, elProps)),
  );
  document.body.append(root);
  renderAll();
}
