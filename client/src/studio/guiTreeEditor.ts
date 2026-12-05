// Edytor zaawansowanego GUI (drzewo elementów jak w Robloxie): lista elementów, podgląd
// z przeciąganiem i cechy każdego elementu (UDim2 = skala + piksele, układy, rogi, obwódki, gradienty).
import { isObject, layoutTree, MAX_TREE_NODES, MODIFIER_CLASSES, num, OBJECT_CLASSES, type Box, type GuiNode } from "../../../shared/guiTree.ts";
import { newGuiId, type GuiDef } from "../../../shared/gui.ts";
import type { LuaValue } from "../../../shared/scripting/lua.ts";
import { pickFiles } from "../files.ts";
import { GuiTreeView } from "../ui/guiTreeView.ts";
import { h, toast } from "../ui/dom.ts";

/** ekran, na którym układa się GUI w podglądzie (piksele jak w grze) */
const SCREEN: [number, number] = [1280, 720];

type Kind = "udim2" | "udim" | "vec2" | "color" | "num" | "bool" | "text" | "image" | "colors" | "fades" | string[];
type Props = GuiNode["props"];

const ud = (xs = 0, xo = 0, ys = 0, yo = 0) => ({ X: { Scale: xs, Offset: xo }, Y: { Scale: ys, Offset: yo } });
const one = (s = 0, o = 0) => ({ Scale: s, Offset: o });

// [nazwa właściwości, rodzaj, wartość domyślna]
type Field = [string, Kind, LuaValue];
const OBJECT: Field[] = [
  ["Position", "udim2", ud()],
  ["Size", "udim2", ud(0, 200, 0, 100)],
  ["AnchorPoint", "vec2", { X: 0, Y: 0 }],
  ["Rotation", "num", 0],
  ["Visible", "bool", true],
  ["ZIndex", "num", 1],
  ["LayoutOrder", "num", 0],
  ["AutomaticSize", ["None", "X", "Y", "XY"], "None"],
  ["ClipsDescendants", "bool", false],
  ["BackgroundColor3", "color", "#a3a2a5"],
  ["BackgroundTransparency", "num", 0],
  ["BorderSizePixel", "num", 0],
  ["BorderColor3", "color", "#1b2a35"],
];
const TEXT: Field[] = [
  ["Text", "text", ""],
  ["TextColor3", "color", "#1b2a35"],
  ["TextSize", "num", 14],
  ["TextScaled", "bool", false],
  ["TextWrapped", "bool", false],
  ["TextXAlignment", ["Left", "Center", "Right"], "Center"],
  ["TextYAlignment", ["Top", "Center", "Bottom"], "Center"],
  ["TextTransparency", "num", 0],
  ["TextStrokeColor3", "color", "#000000"],
  ["TextStrokeTransparency", "num", 1],
  ["Font", ["SourceSans", "SourceSansBold", "GothamBold", "GothamBlack", "Code", "Cartoon", "Antique", "Arcade"], "SourceSans"],
  ["RichText", "bool", false],
];
const IMAGE: Field[] = [
  ["Image", "image", ""],
  ["ImageColor3", "color", "#ffffff"],
  ["ImageTransparency", "num", 0],
  ["ScaleType", ["Stretch", "Fit", "Crop", "Tile"], "Stretch"],
];
const BUTTON: Field[] = [["AutoButtonColor", "bool", true], ["Active", "bool", true]];
const FILL: Field = ["FillDirection", ["Vertical", "Horizontal"], "Vertical"];
const ALIGN: Field[] = [
  ["HorizontalAlignment", ["Left", "Center", "Right"], "Left"],
  ["VerticalAlignment", ["Top", "Center", "Bottom"], "Top"],
  ["SortOrder", ["LayoutOrder", "Name"], "LayoutOrder"],
];

const FIELDS: Record<string, Field[]> = {
  Frame: OBJECT,
  ViewportFrame: OBJECT,
  CanvasGroup: [...OBJECT, ["GroupTransparency", "num", 0]],
  TextLabel: [...OBJECT, ...TEXT],
  TextButton: [...OBJECT, ...TEXT, ...BUTTON],
  TextBox: [...OBJECT, ...TEXT, ["PlaceholderText", "text", ""], ["MultiLine", "bool", false], ["TextEditable", "bool", true]],
  ImageLabel: [...OBJECT, ...IMAGE],
  ImageButton: [...OBJECT, ...IMAGE, ["HoverImage", "image", ""], ["PressedImage", "image", ""], ...BUTTON],
  ScrollingFrame: [
    ...OBJECT,
    ["CanvasSize", "udim2", ud(0, 0, 2, 0)],
    ["AutomaticCanvasSize", ["None", "X", "Y", "XY"], "None"],
    ["ScrollBarThickness", "num", 12],
    ["ScrollingEnabled", "bool", true],
  ],
  UICorner: [["CornerRadius", "udim", one(0, 8)]],
  UIStroke: [["Color", "color", "#000000"], ["Thickness", "num", 1], ["Transparency", "num", 0], ["ApplyStrokeMode", ["Contextual", "Border"], "Contextual"], ["Enabled", "bool", true]],
  UIGradient: [["Color", "colors", [{ t: 0, c: "#ffffff" }, { t: 1, c: "#808080" }]], ["Transparency", "fades", [{ t: 0, v: 0 }, { t: 1, v: 0 }]], ["Rotation", "num", 0], ["Enabled", "bool", true]],
  UIPadding: [["PaddingLeft", "udim", one()], ["PaddingRight", "udim", one()], ["PaddingTop", "udim", one()], ["PaddingBottom", "udim", one()]],
  UIScale: [["Scale", "num", 1]],
  UIListLayout: [FILL, ["Padding", "udim", one()], ["Wraps", "bool", false], ...ALIGN],
  UIGridLayout: [["FillDirection", ["Horizontal", "Vertical"], "Horizontal"], ["CellSize", "udim2", ud(0, 100, 0, 100)], ["CellPadding", "udim2", ud(0, 5, 0, 5)], ["FillDirectionMaxCells", "num", 0], ...ALIGN],
  UIPageLayout: [["FillDirection", ["Horizontal", "Vertical"], "Horizontal"], ["CurrentPage", "num", 0], ["Padding", "udim", one()], ["SortOrder", ["LayoutOrder", "Name"], "LayoutOrder"]],
  UIAspectRatioConstraint: [["AspectRatio", "num", 1], ["AspectType", ["FitWithinMaxSize", "ScaleWithParentSize"], "FitWithinMaxSize"], ["DominantAxis", ["Width", "Height"], "Width"]],
  UISizeConstraint: [["MinSize", "vec2", { X: 0, Y: 0 }], ["MaxSize", "vec2", { X: 10000, Y: 10000 }]],
  UITextSizeConstraint: [["MinTextSize", "num", 1], ["MaxTextSize", "num", 100]],
};

/** właściwości nowego elementu */
function starter(cls: string): Props {
  if (!isObject(cls)) return Object.fromEntries((FIELDS[cls] ?? []).filter(([n]) => n !== "Enabled").slice(0, cls.endsWith("Layout") ? 2 : 4).map(([n, , d]) => [n, structuredClone(d)]));
  const base: Props = { Position: ud(0, 40, 0, 40), Size: ud(0, 200, 0, 60), BackgroundColor3: "#3a86ff" };
  if (cls.startsWith("Text")) Object.assign(base, { Text: cls === "TextBox" ? "" : cls === "TextButton" ? "Przycisk" : "Napis", TextSize: 24, TextColor3: "#ffffff" });
  if (cls === "TextBox") Object.assign(base, { PlaceholderText: "Wpisz tekst", BackgroundColor3: "#2b2f3a" });
  if (cls === "Frame" || cls === "CanvasGroup" || cls === "ScrollingFrame") Object.assign(base, { Size: ud(0, 320, 0, 220), BackgroundColor3: "#1f2127" });
  return base;
}

export interface TreeEditor {
  /** lista elementów (lewy panel) */
  outline: HTMLElement;
  /** pokazuje drzewo tego GUI w podglądzie, pasku dodawania i panelu cech */
  show(gui: GuiDef): void;
  /** chowa elementy tego edytora (wybrano zwykłe GUI) */
  hide(): void;
  fit(): void;
  /** true = klawisz obsłużony */
  key(ev: KeyboardEvent): boolean;
}

export function createTreeEditor(o: { stage: HTMLElement; addBar: HTMLElement; props: HTMLElement; changed: () => void }): TreeEditor {
  const outline = h("div", { class: "ge-list ge-tree" });
  const screen = h("div", { class: "ge-screen" });
  const layer = h("div", { class: "gui-tree" });
  const marker = h("div", { class: "ge-marker" });
  const handle = h("div", { class: "ge-handle" });
  marker.append(handle);
  screen.append(layer, marker);
  let gui: GuiDef | null = null;
  let selected = "";
  let view = new GuiTreeView(layer);
  let boxes = new Map<string, Box>();

  const nodes = () => gui!.tree!;
  const node = () => (gui ? nodes().find((n) => n.id === selected) : undefined);
  const size = (): [number, number] => {
    const w = gui?.world;
    if (!w) return SCREEN;
    return w.type === "surface" ? [800, 600] : [Math.max(200, (w.size?.ow ?? 0) || (w.size?.sw ?? 4) * 50), Math.max(80, (w.size?.oh ?? 0) || (w.size?.sh ?? 1) * 50)];
  };
  const scale = () => (parseFloat(o.stage.style.width) || SCREEN[0]) / size()[0];

  function fit() {
    if (!gui) return;
    const [w, ht] = size();
    const s = Math.min((parseFloat(o.stage.style.width) || w) / w, (parseFloat(o.stage.style.height) || ht) / ht);
    screen.style.cssText = `position:absolute;left:0;top:0;width:${w}px;height:${ht}px;transform:scale(${s});transform-origin:0 0`;
  }

  function draw() {
    if (!gui) return;
    const [w, ht] = size();
    fit();
    view.render(nodes(), w, ht);
    boxes = new Map();
    const walk = (list: Box[]) => list.forEach((b) => (boxes.set(b.node.id, b), walk(b.children)));
    walk(layoutTree(nodes(), w, ht));
    // ramka zaznaczenia w miejscu, w którym element jest naprawdę na ekranie
    const el = selected ? view.element(selected) : undefined;
    marker.style.display = "none";
    if (el?.isConnected) {
      const a = el.getBoundingClientRect();
      const b = screen.getBoundingClientRect();
      const s = b.width / w || 1;
      marker.style.cssText = `position:absolute;left:${(a.left - b.left) / s}px;top:${(a.top - b.top) / s}px;width:${a.width / s}px;height:${a.height / s}px`;
    }
  }

  const subtree = (id: string) => {
    const ids = new Set([id]);
    for (const n of nodes()) if (n.parent && ids.has(n.parent)) ids.add(n.id);
    return nodes().filter((n) => ids.has(n.id));
  };

  function change(full = true) {
    o.changed();
    draw();
    if (full) {
      renderOutline();
      renderProps();
    }
  }

  function select(id: string) {
    selected = id;
    draw();
    renderOutline();
    renderProps();
  }

  function add(cls: string) {
    if (!gui) return;
    if (nodes().length >= MAX_TREE_NODES) return toast(`Maksymalnie ${MAX_TREE_NODES} elementów`, "error");
    const sel = node();
    // element trafia do zaznaczonego (albo obok, gdy zaznaczony jest modyfikator)
    const parent = sel ? (isObject(sel.cls) ? sel.id : sel.parent) : undefined;
    if (!isObject(cls) && !parent) return toast("Najpierw zaznacz element, do którego dodać " + cls, "info");
    const same = nodes().filter((n) => n.cls === cls).length;
    const created: GuiNode = { id: newGuiId(), cls, name: same ? `${cls} ${same + 1}` : cls, props: starter(cls), ...(parent ? { parent } : {}) };
    nodes().push(created);
    selected = created.id;
    change();
  }

  function remove() {
    const sel = node();
    if (!sel) return;
    const gone = new Set(subtree(sel.id).map((n) => n.id));
    gui!.tree = nodes().filter((n) => !gone.has(n.id));
    selected = sel.parent ?? "";
    change();
  }

  function duplicate() {
    const sel = node();
    if (!sel) return;
    const part = subtree(sel.id);
    if (nodes().length + part.length > MAX_TREE_NODES) return toast(`Maksymalnie ${MAX_TREE_NODES} elementów`, "error");
    const ids = new Map(part.map((n) => [n.id, newGuiId()]));
    const copy = part.map((n) => ({ ...structuredClone(n), id: ids.get(n.id)!, ...(n.parent ? { parent: ids.get(n.parent) ?? n.parent } : {}) }));
    copy[0].name = sel.name + " 2";
    nodes().push(...copy);
    selected = copy[0].id;
    change();
  }

  /** przeniesienie do innego rodzica (poddrzewo ląduje na końcu, więc rodzic zostaje przed dziećmi) */
  function reparent(parent: string) {
    const sel = node();
    if (!sel) return;
    const part = subtree(sel.id);
    gui!.tree = [...nodes().filter((n) => !part.includes(n)), ...part];
    if (parent) sel.parent = parent;
    else delete sel.parent;
    change();
  }

  // ---------- przeciąganie w podglądzie (zmienia Offset w Position i Size) ----------
  let drag: { n: GuiNode; mode: "move" | "size"; x: number; y: number; start: Props; id: number } | null = null;
  function startDrag(n: GuiNode, ev: PointerEvent, mode: "move" | "size") {
    ev.preventDefault();
    ev.stopPropagation();
    if (selected !== n.id) select(n.id);
    const box = boxes.get(n.id);
    drag = {
      n, mode, x: ev.clientX, y: ev.clientY, id: ev.pointerId,
      start: structuredClone({ Position: n.props.Position ?? ud(), Size: n.props.Size ?? ud(0, box?.w ?? 100, 0, box?.h ?? 100) }),
    };
    try {
      o.stage.setPointerCapture(ev.pointerId);
    } catch {
      /* zdarzenie bez prawdziwego wskaźnika */
    }
  }
  handle.addEventListener("pointerdown", (ev) => {
    const n = node();
    if (n) startDrag(n, ev, "size");
  });
  o.stage.addEventListener("pointermove", (ev) => {
    if (!drag || ev.pointerId !== drag.id) return;
    const dx = Math.round((ev.clientX - drag.x) / scale());
    const dy = Math.round((ev.clientY - drag.y) / scale());
    const key = drag.mode === "move" ? "Position" : "Size";
    const from = drag.start[key] as ReturnType<typeof ud>;
    drag.n.props[key] = { X: { Scale: num(from.X?.Scale), Offset: num(from.X?.Offset) + dx }, Y: { Scale: num(from.Y?.Scale), Offset: num(from.Y?.Offset) + dy } };
    draw();
  });
  const stop = (ev: PointerEvent) => {
    if (!drag || ev.pointerId !== drag.id) return;
    drag = null;
    change();
  };
  o.stage.addEventListener("pointerup", stop);
  o.stage.addEventListener("pointercancel", stop);

  // ---------- lista elementów ----------
  function renderOutline() {
    if (!gui) return outline.replaceChildren();
    const rows: HTMLElement[] = [];
    const walk = (parent: string | undefined, depth: number) => {
      for (const n of nodes().filter((x) => x.parent === parent)) {
        rows.push(
          h(
            "button",
            { class: "tree-item " + (n.id === selected ? "active" : ""), style: `padding-left:${8 + depth * 14}px`, onClick: () => select(n.id) },
            n.name,
            h("span", { class: "tree-kind" }, n.cls),
          ),
        );
        walk(n.id, depth + 1);
      }
    };
    walk(undefined, 0);
    outline.replaceChildren(h("div", { class: "panel-title" }, "Elementy"), ...rows);
    outline.querySelector(".active")?.scrollIntoView({ block: "nearest" });
  }

  // ---------- cechy ----------
  function input(value: string | number, type: string, set: (v: string) => void) {
    const i = h("input", { type, value: String(value), ...(type === "number" ? { step: "any" } : {}) });
    i.addEventListener("change", () => (set(i.value), change(false)));
    return i;
  }
  const numberInput = (value: number, set: (v: number) => void) => input(Math.round(value * 1000) / 1000, "number", (v) => Number.isFinite(Number(v)) && set(Number(v)));

  function editor(n: GuiNode, [name, kind, def]: Field): HTMLElement {
    const value = n.props[name] ?? def;
    const set = (v: LuaValue) => (n.props[name] = v);
    const row = (...kids: HTMLElement[]) => h("div", { class: "xy" }, ...kids);
    if (Array.isArray(kind)) {
      const opts = kind.includes(String(value)) ? kind : [...kind, String(value)];
      const s = h("select", null, opts.map((v) => h("option", { value: v, selected: v === value }, v)));
      s.addEventListener("change", () => (set(s.value), change(false)));
      return s;
    }
    if (kind === "bool") {
      const i = h("input", { type: "checkbox", checked: value === true });
      i.addEventListener("change", () => (set(i.checked), change(false)));
      return i;
    }
    if (kind === "num") return numberInput(num(value), set);
    if (kind === "color") return input(String(value), "color", set);
    if (kind === "text") {
      const t = h("textarea", { rows: 2, maxLength: 2000 });
      t.value = String(value);
      t.addEventListener("input", () => (set(t.value), change(false)));
      return t;
    }
    if (kind === "image") {
      const t = input(String(value).startsWith("data:") ? "(plik z dysku)" : String(value), "text", set);
      const file = h("button", {
        class: "btn small",
        onClick: async () => {
          const [f] = await pickFiles(["image/png", "image/jpeg", "image/gif", "image/webp"], false);
          if (!f) return;
          const reader = new FileReader();
          reader.onload = () => {
            const url = String(reader.result);
            if (url.length > 400_000) return toast("Obrazek jest za duży (do ok. 290 KB)", "error");
            set(url);
            change();
          };
          reader.readAsDataURL(f);
        },
      }, "Plik");
      return row(t, file);
    }
    if (kind === "udim") {
      const u = structuredClone(value) as { Scale?: number; Offset?: number };
      const put = (k: "Scale" | "Offset") => (v: number) => ((u[k] = v), set({ Scale: num(u.Scale), Offset: num(u.Offset) }));
      return row(numberInput(num(u.Scale), put("Scale")), numberInput(num(u.Offset), put("Offset")));
    }
    if (kind === "udim2") {
      const u = structuredClone(value) as ReturnType<typeof ud>;
      const cell = (axis: "X" | "Y", k: "Scale" | "Offset") =>
        numberInput(num(u[axis]?.[k]), (v) => {
          u[axis] = { ...(u[axis] ?? one()), [k]: v };
          set(structuredClone(u));
        });
      return h("div", null, row(cell("X", "Scale"), cell("X", "Offset")), row(cell("Y", "Scale"), cell("Y", "Offset")));
    }
    if (kind === "vec2") {
      const p = structuredClone(value) as { X?: number; Y?: number };
      const put = (k: "X" | "Y") => (v: number) => ((p[k] = v), set({ X: num(p.X), Y: num(p.Y) }));
      return row(numberInput(num(p.X), put("X")), numberInput(num(p.Y), put("Y")));
    }
    // gradient: kolor / przezroczystość na początku i na końcu
    const stops = structuredClone(value) as unknown as { t: number; c?: string; v?: number }[];
    const ends = [stops[0], stops[stops.length - 1]];
    const put = () => set(structuredClone(stops) as unknown as LuaValue);
    return row(...ends.map((s) => (kind === "colors" ? input(s.c ?? "#ffffff", "color", (v) => ((s.c = v), put())) : numberInput(num(s.v), (v) => ((s.v = v), put())))));
  }

  function renderProps() {
    const n = node();
    if (!n) {
      o.props.replaceChildren(h("div", { class: "prop-group" }, "Element"), h("p", { class: "panel-hint" }, "Kliknij element na podglądzie albo na liście. Pary liczb w UDim2 to: skala (część rodzica) i piksele."));
      return;
    }
    const name = input(n.name, "text", (v) => (n.name = v.trim().slice(0, 60) || n.name));
    name.addEventListener("change", renderOutline);
    const own = new Set(subtree(n.id).map((x) => x.id));
    const parent = h("select", null, [h("option", { value: "", selected: !n.parent }, "(ekran)"), ...nodes().filter((x) => isObject(x.cls) && !own.has(x.id)).map((x) => h("option", { value: x.id, selected: x.id === n.parent }, x.name))]);
    parent.addEventListener("change", () => reparent(parent.value));
    o.props.replaceChildren(
      h("div", { class: "prop-group" }, n.cls),
      h("label", { class: "prop" }, "Name", name),
      h("label", { class: "prop" }, "Parent", parent),
      ...(FIELDS[n.cls] ?? []).map((f) => h("label", { class: "prop" }, f[0], editor(n, f))),
      h("div", { class: "row wrap" }, h("button", { class: "btn small", onClick: duplicate }, "Kopia"), h("button", { class: "btn small danger", onClick: remove }, "Usuń")),
    );
  }

  function renderAddBar() {
    const choose = (label: string, list: readonly string[]) => {
      const s = h("select", { class: "ge-add" }, [h("option", { value: "" }, label), ...list.map((c) => h("option", { value: c }, c))]);
      s.addEventListener("change", () => {
        if (s.value) add(s.value);
        s.value = "";
      });
      return s;
    };
    o.addBar.replaceChildren(choose("+ Element", OBJECT_CLASSES), choose("+ Wygląd i układ", MODIFIER_CLASSES));
  }

  return {
    outline,
    show(next) {
      if (next !== gui) {
        gui = next;
        selected = "";
        layer.replaceChildren();
        view = new GuiTreeView(layer, { pick: (n, ev) => startDrag(nodes().find((x) => x.id === n.id) ?? n, ev, "move") });
      }
      outline.style.display = "";
      o.stage.replaceChildren(screen);
      renderAddBar();
      renderOutline();
      renderProps();
      draw();
    },
    hide() {
      gui = null;
      selected = "";
      outline.style.display = "none";
      outline.replaceChildren();
    },
    fit: draw,
    key(ev) {
      const n = node();
      if (!gui || !n) return false;
      if (ev.key === "Delete" || ev.key === "Backspace") remove();
      else if (ev.key.startsWith("Arrow") && isObject(n.cls)) {
        const s = ev.shiftKey ? 10 : 1;
        const p = (n.props.Position ?? ud()) as ReturnType<typeof ud>;
        const dx = ev.key === "ArrowLeft" ? -s : ev.key === "ArrowRight" ? s : 0;
        const dy = ev.key === "ArrowUp" ? -s : ev.key === "ArrowDown" ? s : 0;
        n.props.Position = { X: { Scale: num(p.X?.Scale), Offset: num(p.X?.Offset) + dx }, Y: { Scale: num(p.Y?.Scale), Offset: num(p.Y?.Offset) + dy } };
        change();
      } else return false;
      return true;
    },
  };
}
