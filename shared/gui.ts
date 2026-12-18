// GUI gier (2D i 3D): okienka, napisy, przyciski i obrazki na ekranie gracza.
// Twórca układa je w Studio (edytor GUI), a skrypty Lua / bloczki je pokazują, chowają i zmieniają napisy.
// Pozycje są w procentach ekranu, więc GUI wygląda tak samo na telefonie i na komputerze.

import { cleanLuaValue, type LuaValue } from "./scripting/lua.ts";
import { UiTree, type UiNode } from "./scripting/objects.ts";
import { cleanProp, isButton, sanitizeTree, type GuiNode } from "./guiTree.ts";
import { migrateGui } from "./guiMigrate.ts";
import { sanitizeStyles, type StyleRule } from "./guiStyle.ts";

export type GuiElType = "frame" | "text" | "button" | "image";
/**
 * Co robi przycisk (bez pisania skryptu):
 *  close - zamyka to GUI
 *  open  - zamyka to GUI i otwiera inne (target = id GUI)
 *  level - gry 2D: przenosi gracza na poziom (target = nazwa poziomu) i zamyka GUI
 *  place - gry 3D: przenosi gracza do innego miejsca (target = id miejsca)
 *  rooms - okno pokoi gry (lista, tworzenie, dołączanie); target = poziom 2D / miejsce 3D, na którym gra się w pokoju
 *  exit  - wyjście z gry (do strony głównej Predatora)
 * Skrypt i tak dostaje onGuiClick(player, gui, przycisk).
 */
export type GuiActionType = "none" | "close" | "open" | "level" | "place" | "rooms" | "exit";

export interface GuiAction {
  type: GuiActionType;
  target?: string;
}

export interface GuiEl {
  id: string;
  /** nazwa dla skryptów (setGuiText, onGuiClick) */
  name: string;
  type: GuiElType;
  /** lewy górny róg i rozmiar w procentach ekranu (0 - 100) */
  x: number;
  y: number;
  w: number;
  h: number;
  text?: string;
  /** kolor napisu */
  color?: string;
  /** tło */
  bg?: string;
  bgOpacity?: number;
  /** zaokrąglenie rogów (px przy ekranie 1280x720) */
  radius?: number;
  /** wielkość napisu (px przy ekranie 1280x720) */
  fontSize?: number;
  bold?: boolean;
  align?: "left" | "center" | "right";
  /** obramowanie (kolor) */
  border?: string;
  /** obrazek (data URL) - w elemencie image albo jako wygląd przycisku */
  image?: string;
  /** obrazek ostry jak pixel-art (bez rozmycia przy powiększaniu) */
  pixel?: boolean;
  /** obrazek odbity w poziomie */
  flip?: boolean;
  /** drugi kolor tła: przejście z góry (bg) w dół (bg2) */
  bg2?: string;
  borderWidth?: number;
  font?: "cartoon" | "fantasy" | "impact" | "mono";
  action?: GuiAction;
}

export interface GuiDef {
  id: string;
  /** nazwa dla skryptów (showGui, hideGui) */
  name: string;
  /** widoczne od wejścia do gry (albo wejścia na poziom / do miejsca z "where") */
  open: boolean;
  /** tylko na tym poziomie 2D / w tym miejscu 3D (id) - brak = wszędzie */
  where?: string;
  /** przyciemnia grę pod spodem (np. menu, sklep) */
  modal?: boolean;
  elements: GuiEl[];
  /** zaawansowane GUI: drzewo elementów jak w Robloxie (shared/guiTree.ts); wtedy elements jest puste */
  tree?: GuiNode[];
  /** kolejność warstw (większa = bliżej gracza) */
  order?: number;
  /** piksele (Offset) skalują się z ekranem jak w starym GUI (wzorzec 1280x720); bez tego 1 px = 1 px ekranu jak w Robloxie */
  design?: boolean;
  /** motyw z którego powstało GUI (guiThemes.ts); zapamiętany, żeby edytor pokazał wybór */
  theme?: string;
  /** arkusz stylów: reguły dla klas / znaczników / nazw (guiStyle.ts) */
  styles?: StyleRule[];
  /** GUI w świecie zamiast na ekranie: tabliczka nad klockiem (billboard) albo na jego ścianie (surface) */
  world?: GuiWorld;
}

export const GUI_FACES = ["Front", "Back", "Left", "Right", "Top", "Bottom"] as const;
export interface GuiWorld {
  type: "billboard" | "surface";
  /** id klocka */
  part: string;
  /** surface: ściana klocka */
  face?: (typeof GUI_FACES)[number];
  /** billboard: rozmiar w studach i pikselach (jak UDim2) */
  size?: { sw: number; ow: number; sh: number; oh: number };
  /** surface: ile pikseli GUI na jednostkę świata */
  ppu?: number;
  /** przesunięcie w górę (billboard) */
  up?: number;
  alwaysOnTop?: boolean;
  maxDistance?: number;
}

/** zmiany wyglądu elementu z edytora zrobione przez skrypt (nazwy jak w Robloxie) */
export type GuiProps = Record<string, LuaValue>;

const COLOR_PROPS = ["TextColor3", "BackgroundColor3"];
export const EDITOR_PROPS = ["Text", "Visible", "Position", "Size", "BackgroundTransparency", "Image", ...COLOR_PROPS];

/** element z nałożonymi zmianami skryptu (null = ukryty); UDim2: offset to piksele ekranu 1280x720 */
export function applyGuiProps(el: GuiEl, p: GuiProps | undefined): GuiEl | null {
  if (!p) return el;
  if (p.Visible === false) return null;
  const out = { ...el };
  type D = { Scale?: number; Offset?: number };
  const pct = (d: unknown, base: number) => {
    const v = (d ?? {}) as D;
    return num(num(v.Scale, -10, 10, 0) * 100 + num(v.Offset, -20000, 20000, 0) / base, -200, 300, 0);
  };
  const pos = p.Position as { X?: D; Y?: D } | undefined;
  if (pos) [out.x, out.y] = [pct(pos.X, 12.8), pct(pos.Y, 7.2)];
  const size = p.Size as { X?: D; Y?: D } | undefined;
  if (size) [out.w, out.h] = [pct(size.X, 12.8), pct(size.Y, 7.2)];
  if (color(p.TextColor3)) out.color = color(p.TextColor3);
  if (color(p.BackgroundColor3)) out.bg = color(p.BackgroundColor3);
  if (typeof p.BackgroundTransparency === "number") out.bgOpacity = 1 - num(p.BackgroundTransparency, 0, 1, 0);
  if (typeof p.Image === "string" && IMAGE_RE.test(p.Image)) out.image = p.Image;
  return out;
}

export const MAX_GUIS = 160;
export const MAX_TOTAL_GUI_NODES = 6000;
export const MAX_GUI_ELEMENTS = 60;
export const MAX_GUI_IMAGE = 400_000;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const IMAGE_RE = /^data:image\/(png|jpeg|gif|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/;
const TYPES: GuiElType[] = ["frame", "text", "button", "image"];
const ACTIONS: GuiActionType[] = ["none", "close", "open", "level", "place", "rooms", "exit"];

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const str = (v: unknown, max: number, def = "") => (typeof v === "string" ? v.slice(0, max) : def);
const num = (v: unknown, min: number, max: number, def: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def);
const color = (v: unknown) => (typeof v === "string" && COLOR_RE.test(v) ? v : undefined);
let counter = 0;
export const newGuiId = () => "g" + Date.now().toString(36) + (counter++).toString(36) + Math.random().toString(36).slice(2, 5);

function sanitizeEl(raw: unknown): GuiEl {
  const e = obj(raw);
  const type = TYPES.includes(e.type as GuiElType) ? (e.type as GuiElType) : "text";
  const out: GuiEl = {
    id: str(e.id, 40) || newGuiId(),
    name: str(e.name, 40).trim() || "Element",
    type,
    x: num(e.x, -50, 150, 10),
    y: num(e.y, -50, 150, 10),
    w: num(e.w, 0.5, 200, 20),
    h: num(e.h, 0.5, 200, 10),
  };
  if (typeof e.text === "string") out.text = e.text.slice(0, 300);
  const c = color(e.color);
  if (c) out.color = c;
  const bg = color(e.bg);
  if (bg) out.bg = bg;
  if (e.bgOpacity !== undefined) out.bgOpacity = num(e.bgOpacity, 0, 1, 1);
  if (e.radius !== undefined) out.radius = num(e.radius, 0, 200, 0);
  if (e.fontSize !== undefined) out.fontSize = num(e.fontSize, 6, 200, 24);
  if (e.bold === true) out.bold = true;
  if (e.align === "left" || e.align === "right" || e.align === "center") out.align = e.align;
  const border = color(e.border);
  if (border) out.border = border;
  if (typeof e.image === "string" && e.image.length <= MAX_GUI_IMAGE && IMAGE_RE.test(e.image)) out.image = e.image;
  if (e.pixel === true) out.pixel = true;
  if (e.flip === true) out.flip = true;
  const bg2 = color(e.bg2);
  if (bg2) out.bg2 = bg2;
  if (e.borderWidth !== undefined) out.borderWidth = num(e.borderWidth, 1, 12, 3);
  if (e.font === "cartoon" || e.font === "fantasy" || e.font === "impact" || e.font === "mono") out.font = e.font;
  const a = obj(e.action);
  if (ACTIONS.includes(a.type as GuiActionType) && a.type !== "none") {
    out.action = { type: a.type as GuiActionType };
    if (typeof a.target === "string" && a.target) out.action.target = a.target.slice(0, 40);
  }
  return out;
}

export function sanitizeGuis(raw: unknown): GuiDef[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  let images = 0;
  let nodes = 0;
  const out = raw.slice(0, MAX_GUIS).map((r): GuiDef => {
    const g = obj(r);
    const elements = (Array.isArray(g.elements) ? g.elements.slice(0, MAX_GUI_ELEMENTS) : []).map(sanitizeEl);
    // obrazki razem nie więcej niż ok. 3 MB
    for (const el of elements) {
      if (!el.image) continue;
      images += el.image.length;
      if (images > 3_000_000) delete el.image;
    }
    const def: GuiDef = { id: str(g.id, 40) || newGuiId(), name: str(g.name, 40).trim() || "GUI", open: g.open === true, elements };
    if (typeof g.where === "string" && g.where) def.where = g.where.slice(0, 40);
    if (g.modal === true) def.modal = true;
    const tree = sanitizeTree(g.tree);
    if (tree) {
      def.tree = tree.slice(0, Math.max(0, MAX_TOTAL_GUI_NODES - nodes));
      nodes += def.tree.length;
    }
    if (typeof g.order === "number") def.order = Math.round(num(g.order, -1000, 1000, 0));
    if (g.design === true) def.design = true;
    if (typeof g.theme === "string" && /^[a-z0-9-]{1,20}$/.test(g.theme)) def.theme = g.theme;
    const styles = sanitizeStyles(g.styles);
    if (styles) def.styles = styles;
    const w = obj(g.world);
    if ((w.type === "billboard" || w.type === "surface") && typeof w.part === "string") {
      const s = obj(w.size);
      def.world = {
        type: w.type,
        part: w.part.slice(0, 40),
        ...(GUI_FACES.includes(w.face as never) ? { face: w.face as GuiWorld["face"] } : {}),
        ...(w.size ? { size: { sw: num(s.sw, 0, 500, 0), ow: num(s.ow, -2000, 2000, 0), sh: num(s.sh, 0, 500, 0), oh: num(s.oh, -2000, 2000, 0) } } : {}),
        ...(w.ppu !== undefined ? { ppu: num(w.ppu, 1, 200, 50) } : {}),
        ...(w.up !== undefined ? { up: num(w.up, -100, 100, 0) } : {}),
        ...(w.alwaysOnTop === true ? { alwaysOnTop: true } : {}),
        ...(w.maxDistance !== undefined ? { maxDistance: num(w.maxDistance, 0, 5000, 500) } : {}),
      };
    }
    // stare proste GUI (elementy w procentach) zamieniamy na drzewo: wygląd i nazwy zostają
    const migrated = migrateGui(def);
    if (migrated.tree && migrated !== def) {
      migrated.tree = sanitizeTree(migrated.tree)?.slice(0, Math.max(0, MAX_TOTAL_GUI_NODES - nodes));
      nodes += migrated.tree?.length ?? 0;
    }
    return migrated;
  });
  return out.length ? out : undefined;
}

/** gotowe szablony w edytorze GUI */
export function guiTemplate(kind: "empty" | "menu" | "window" | "counter" | "advanced", name: string): GuiDef {
  const el = (e: Partial<GuiEl> & Pick<GuiEl, "type" | "name">): GuiEl => ({ id: newGuiId(), x: 10, y: 10, w: 20, h: 10, ...e });
  const g: GuiDef = { id: newGuiId(), name, open: false, elements: [] };
  if (kind === "advanced") {
    const ud = (xs: number, xo: number, ys: number, yo: number) => ({ X: { Scale: xs, Offset: xo }, Y: { Scale: ys, Offset: yo } });
    const win = newGuiId();
    g.open = true;
    g.tree = [
      { id: win, cls: "Frame", name: "Okno", props: { AnchorPoint: { X: 0.5, Y: 0.5 }, Position: ud(0.5, 0, 0.5, 0), Size: ud(0.4, 0, 0.4, 0), BackgroundColor3: "#1f2127" } },
      { id: newGuiId(), cls: "UICorner", name: "UICorner", parent: win, props: { CornerRadius: { Scale: 0, Offset: 16 } } },
      { id: newGuiId(), cls: "TextButton", name: "Przycisk", parent: win, props: { AnchorPoint: { X: 0.5, Y: 1 }, Position: ud(0.5, 0, 1, -16), Size: ud(0.5, 0, 0, 48), Text: "OK", TextSize: 24, TextColor3: "#ffffff", BackgroundColor3: "#3a86ff" } },
    ];
    return g;
  }
  if (kind === "menu") {
    g.open = true;
    g.modal = true;
    g.elements = [
      el({ type: "text", name: "Tytuł", x: 15, y: 14, w: 70, h: 18, text: "Moja gra", fontSize: 72, bold: true, color: "#ffffff", align: "center" }),
      el({ type: "button", name: "Graj", x: 37.5, y: 46, w: 25, h: 11, text: "▶ Graj", fontSize: 36, bold: true, color: "#ffffff", bg: "#2ecc71", radius: 16, action: { type: "close" } }),
      el({ type: "text", name: "Podpis", x: 25, y: 84, w: 50, h: 6, text: "Zrobione w Predatorze", fontSize: 20, color: "#dddddd", align: "center" }),
    ];
  } else if (kind === "window") {
    g.modal = true;
    g.elements = [
      el({ type: "frame", name: "Okno", x: 30, y: 25, w: 40, h: 50, bg: "#1f2127", bgOpacity: 0.95, radius: 18, border: "#3a86ff" }),
      el({ type: "text", name: "Tytuł", x: 32, y: 28, w: 36, h: 9, text: "Okienko", fontSize: 34, bold: true, color: "#ffffff", align: "center" }),
      el({ type: "text", name: "Treść", x: 33, y: 39, w: 34, h: 20, text: "Tu wpisz tekst albo zmień go skryptem setGuiText.", fontSize: 20, color: "#dddddd", align: "center" }),
      el({ type: "button", name: "Zamknij", x: 42, y: 63, w: 16, h: 8, text: "OK", fontSize: 24, bold: true, color: "#ffffff", bg: "#3a86ff", radius: 12, action: { type: "close" } }),
    ];
  } else if (kind === "counter") {
    g.open = true;
    g.elements = [
      el({ type: "frame", name: "Tło", x: 41, y: 11, w: 18, h: 8, bg: "#000000", bgOpacity: 0.45, radius: 12 }),
      el({ type: "text", name: "Licznik", x: 42, y: 11.5, w: 16, h: 7, text: "⭐ 0", fontSize: 30, bold: true, color: "#ffd24a", align: "center" }),
    ];
  }
  return g;
}

/** element (stary) albo węzeł drzewa po nazwie - dla testów i narzędzi, które nie wiedzą, w jakim formacie jest GUI */
export const guiEl = (g: GuiDef, name: string): GuiEl | undefined => g.elements.find((e) => e.name === name) ?? (g.tree?.find((n) => n.name === name) as unknown as GuiEl | undefined);

/** napis ustawiony skryptem w wiadomości "gui": stary mechanizm (text) albo właściwość Text nowego GUI (props) */
export const guiMsgText = (msg: { text?: Record<string, string>; props?: Record<string, GuiProps> } | undefined, g: GuiDef, el: string): string | undefined => {
  const id = guiEl(g, el)?.id;
  if (!id) return undefined;
  const key = g.id + "/" + id;
  const t = msg?.props?.[key]?.Text;
  return msg?.text?.[key] ?? (typeof t === "string" ? t : undefined);
};

/** Stan GUI graczy na serwerze: które są otwarte i jakie napisy ustawiły skrypty. */
export class GuiRuntime {
  private open = new Map<string, Set<string>>();
  private texts = new Map<string, Record<string, string>>();
  private everUi = false;

  /** GUI tworzone przez skrypty (Instance.new) */
  readonly ui = new UiTree();
  /** najechanie myszą na element z ReportHover (podłącza serwer gry do zdarzeń MouseEnter / MouseLeave) */
  onHover: ((sid: string, gui: string, el: string, kind: "enter" | "leave") => void) | null = null;

  constructor(
    readonly guis: GuiDef[],
    private send: (sid: string, msg: { open: string[]; text: Record<string, string>; ui?: UiNode[]; props?: Record<string, GuiProps> }) => void,
  ) {}

  /** wysyła graczom zmiany w GUI ze skryptów (raz na klatkę serwera) */
  flush() {
    if (!this.ui.dirty) return;
    this.ui.dirty = false;
    for (const sid of this.open.keys()) this.push(sid);
  }

  /** kliknięcie / wpisany tekst w GUI ze skryptów: msg = { g: "@ui", e: [id, zdarzenie, tekst] } po JSON */
  uiEvent(sid: string, msg: unknown): { id: number; event: string; text: string } | null {
    const m = obj(msg);
    if (!this.open.has(sid) || typeof m.e !== "string") return null;
    const ev = parseUiEvent(this.ui.visibleFor(sid), m.e);
    if (ev?.event === "Changed") {
      // zmiana przełącznika / suwaka / listy w GUI ze skryptu: zapamiętujemy Value
      const node = this.ui.get(ev.id);
      const value = node ? cleanBehaviorValue({ id: String(node.id), cls: node.cls, name: String(node.props.Name ?? ""), props: node.props }, ev.text) : undefined;
      if (value === undefined) return null;
      this.ui.set(ev.id, "Value", value);
      return { ...ev, text: String(value) };
    }
    return ev;
  }

  /** zmiany dla wszystkich i dla pojedynczych graczy: klucz "idGui/idElementu" */
  private allProps: Record<string, GuiProps> = {};
  private allText: Record<string, string> = {};
  private ownProps = new Map<string, Record<string, GuiProps>>();

  /** dostęp skryptów (obiektów) do GUI z edytora; player = null znaczy "wszyscy" */
  editorHost() {
    const element = (gui: string, el: string | null) => this.guis.find((g) => g.id === gui)?.elements.find((e) => e.id === el);
    return {
      find: (gui: string | null, name: string, parent: string | null = null): [string] | [string, string] | null => {
        if (gui === null) {
          const g = this.guis.find((x) => x.name === name);
          return g ? [g.id] : null;
        }
        const g = this.guis.find((x) => x.id === gui);
        if (g?.tree) {
          const n = g.tree.find((x) => x.name === name && (x.parent ?? null) === parent);
          return n ? [gui, n.id] : null;
        }
        const e = parent ? undefined : g?.elements.find((x) => x.name === name);
        return e ? [gui, e.id] : null;
      },
      children: (gui: string, parent: string | null): string[] => {
        const g = this.guis.find((x) => x.id === gui);
        if (g?.tree) return g.tree.filter((x) => (x.parent ?? null) === parent).map((x) => x.id);
        return parent ? [] : (g?.elements.map((e) => e.id) ?? []);
      },
      get: (gui: string, el: string | null, player: string | null, prop: string): LuaValue | undefined => {
        const g = this.guis.find((x) => x.id === gui);
        if (!g) return undefined;
        const node = g.tree?.find((n) => n.id === el);
        if (node) {
          if (prop === "Name") return node.name;
          if (prop === "ClassName") return node.cls;
          const key = gui + "/" + node.id;
          const set = (player ? this.ownProps.get(player)?.[key]?.[prop] : undefined) ?? this.allProps[key]?.[prop] ?? node.props[prop];
          if (set !== undefined) return set;
          return prop === "Visible" ? true : prop === "Text" ? "" : undefined;
        }
        const e = element(gui, el);
        if (prop === "Name") return e ? e.name : g.name;
        if (!e) return prop === "Enabled" ? (player ? !!this.open.get(player)?.has(g.id) : g.open) : undefined;
        const key = gui + "/" + e.id;
        const own = player ? this.ownProps.get(player)?.[key] : undefined;
        if (prop === "Text") return (player ? this.texts.get(player)?.[key] : undefined) ?? this.allText[key] ?? e.text ?? "";
        if (!EDITOR_PROPS.includes(prop)) return undefined;
        const set = own?.[prop] ?? this.allProps[key]?.[prop];
        if (set !== undefined) return set;
        if (prop === "Visible") return true;
        if (prop === "TextColor3") return e.color ?? "#ffffff";
        if (prop === "BackgroundColor3") return e.bg;
        return undefined;
      },
      set: (gui: string, el: string | null, player: string | null, prop: string, value: LuaValue) => {
        const targets = player ? [player] : [...this.open.keys()];
        if (el === null) {
          if (prop !== "Enabled") throw new Error(`GUI nie ma właściwości „${prop}”`);
          const g = this.guis.find((x) => x.id === gui);
          // dla wszystkich: także dla tych, którzy dopiero wejdą
          if (g && !player) g.open = value === true;
          for (const sid of targets) this.setOpen(sid, gui, value === true);
          return;
        }
        const node = this.guis.find((x) => x.id === gui)?.tree?.find((n) => n.id === el);
        const e = node ?? element(gui, el);
        if (!e) return;
        if (!node && !EDITOR_PROPS.includes(prop)) throw new Error(`tej właściwości elementu z edytora nie można zmienić: ${prop} (można: ${EDITOR_PROPS.join(", ")})`);
        const key = gui + "/" + e.id;
        if (prop === "Text" && !node) {
          const text = String(value ?? "").slice(0, 300);
          if (!player) this.allText[key] = text;
          for (const sid of targets) this.setText(sid, gui, e.id, text);
          return;
        }
        const clean = node ? cleanProp(prop, value) : cleanLuaValue(value, prop === "Image" ? 400_000 : 100);
        if (player) {
          let own = this.ownProps.get(player);
          if (!own) this.ownProps.set(player, (own = {}));
          own[key] = { ...own[key], [prop]: clean };
        } else {
          this.allProps[key] = { ...this.allProps[key], [prop]: clean };
          for (const own of this.ownProps.values()) delete own[key]?.[prop];
        }
        for (const sid of targets) if (this.open.has(sid)) this.push(sid);
      },
    };
  }

  private propsFor(sid: string) {
    const out: Record<string, GuiProps> = { ...this.allProps };
    for (const [key, p] of Object.entries(this.ownProps.get(sid) ?? {})) out[key] = { ...out[key], ...p };
    return out;
  }

  /** GUI po nazwie albo id */
  find(name: string) {
    return this.guis.find((g) => g.name === name) ?? this.guis.find((g) => g.id === name) ?? this.guis.find((g) => g.name.toLowerCase() === name.toLowerCase());
  }

  /** gracz wszedł do gry / na poziom / do miejsca - otwierają się GUI widoczne od startu */
  enter(sid: string, where: string) {
    let set = this.open.get(sid);
    if (!set) this.open.set(sid, (set = new Set()));
    for (const g of this.guis) if (g.open && (!g.where || g.where === where)) set.add(g.id);
    this.texts.set(sid, { ...this.allText, ...this.texts.get(sid) });
    this.push(sid);
  }

  leave(sid: string) {
    this.open.delete(sid);
    this.texts.delete(sid);
    this.ownProps.delete(sid);
  }

  isOpen(sid: string, name: string) {
    const g = this.find(name);
    return !!g && !!this.open.get(sid)?.has(g.id);
  }

  setOpen(sid: string, name: string, on: boolean) {
    const g = this.find(name);
    const set = this.open.get(sid);
    if (!g || !set) return false;
    if (on === set.has(g.id)) return true;
    if (on) set.add(g.id);
    else set.delete(g.id);
    this.push(sid);
    return true;
  }

  setText(sid: string, guiName: string, elName: string, text: string) {
    const g = this.find(guiName);
    const node = g?.tree?.find((n) => n.name === elName && n.props.Text !== undefined) ?? g?.tree?.find((n) => n.id === elName);
    if (g && node) {
      if (!this.open.has(sid)) return false;
      this.editorHost().set(g.id, node.id, sid, "Text", text.slice(0, 2000));
      return true;
    }
    const el = g?.elements.find((e) => e.name === elName) ?? g?.elements.find((e) => e.id === elName);
    if (!g || !el || !this.open.has(sid)) return false;
    let t = this.texts.get(sid);
    if (!t) this.texts.set(sid, (t = {}));
    t[g.id + "/" + el.id] = text.slice(0, 300);
    this.push(sid);
    return true;
  }

  /** kliknięcie przycisku: tylko w otwartym GUI i tylko przycisk */
  click(sid: string, msg: unknown): { gui: GuiDef; el: Pick<GuiEl, "id" | "name" | "action">; text?: string } | null {
    const m = obj(msg);
    const g = typeof m.g === "string" ? this.guis.find((x) => x.id === m.g) : undefined;
    if (!g || !this.open.get(sid)?.has(g.id)) return null;
    const node = g.tree?.find((n) => n.id === m.e);
    if (node) {
      const raw = typeof m.t === "string" ? m.t : undefined;
      // element (albo jego przodek) ukryty = nie dało się go kliknąć
      const host = this.editorHost();
      for (let n: GuiNode | undefined = node; n; n = g.tree!.find((x) => x.id === n!.parent))
        if (host.get(g.id, n.id, sid, "Visible") === false) return null;
      // \u0002enter / \u0002leave: najechanie myszą (tylko elementy z ReportHover)
      if (raw?.startsWith("\u0002")) {
        const kind = raw.slice(1);
        if ((kind === "enter" || kind === "leave") && node.props.ReportHover === true) this.onHover?.(sid, g.id, node.id, kind);
        return null;
      }
      // \u0001wartość: zmiana przełącznika, suwaka, listy albo zakładki (Value)
      if (raw?.startsWith("\u0001")) {
        const value = cleanBehaviorValue(node, raw.slice(1));
        if (value === undefined) return null;
        host.set(g.id, node.id, sid, "Value", value);
        return { gui: g, el: { id: node.id, name: node.name }, text: "\u0001" + String(value) };
      }
      const text = raw !== undefined && node.cls === "TextBox" ? raw.replace(/[\u0000-\u001f]/g, "").slice(0, 200) : undefined;
      if (!isButton(node.cls) && text === undefined) return null;
      if (text !== undefined) host.set(g.id, node.id, sid, "Text", text);
      const action = node.props.Action as unknown as GuiAction | undefined;
      return { gui: g, el: { id: node.id, name: node.name, ...(action && ACTIONS.includes(action.type) ? { action } : {}) }, text };
    }
    const el = typeof m.e === "string" ? g.elements.find((x) => x.id === m.e) : undefined;
    if (!el || el.type !== "button") return null;
    return { gui: g, el };
  }

  private push(sid: string) {
    const ui = this.ui.visibleFor(sid);
    const props = this.propsFor(sid);
    this.send(sid, {
      open: [...(this.open.get(sid) ?? [])],
      text: { ...(this.texts.get(sid) ?? {}) },
      ...(this.everUi || ui.length ? { ui } : {}),
      ...(Object.keys(props).length ? { props } : {}),
    });
    if (ui.length) this.everUi = true;
  }
}

type LuaArg = LuaValue;

/** wartość zmieniona przez gracza w przełączniku / suwaku / liście / zakładkach - sprawdzona i zaokrąglona */
export function cleanBehaviorValue(node: GuiNode, raw: string): LuaValue | undefined {
  const p = node.props;
  switch (p.Behavior) {
    case "Toggle":
      return raw === "1" || raw === "true";
    case "Slider": {
      const v = Number(raw);
      if (!Number.isFinite(v)) return undefined;
      const min = typeof p.Min === "number" ? p.Min : 0;
      const max = typeof p.Max === "number" ? p.Max : 1;
      const step = typeof p.Step === "number" && p.Step > 0 ? p.Step : 0;
      const stepped = step ? min + Math.round((v - min) / step) * step : v;
      return Math.round(Math.min(max, Math.max(min, stepped)) * 1e6) / 1e6;
    }
    case "Dropdown": {
      const options = String(p.Options ?? "").split("|");
      return options.includes(raw) ? raw : undefined;
    }
    case "Tabs": {
      const v = Math.round(Number(raw));
      return Number.isFinite(v) && v >= 1 && v <= 30 ? v : undefined;
    }
    default:
      return undefined;
  }
}

/** zdarzenie od gracza przyjmujemy tylko dla elementu, który naprawdę widzi */
export function parseUiEvent(visible: UiNode[], raw: string) {
  let data: unknown;
  try {
    data = JSON.parse(raw.slice(0, 2000));
  } catch {
    return null;
  }
  if (!Array.isArray(data)) return null;
  const [id, event, text] = data;
  const node = visible.find((n) => n.id === id);
  if (!node || node.props.Visible === false) return null;
  const ok = event === "Activated" ? node.cls === "TextButton" || node.cls === "ImageButton" : event === "FocusLost" ? node.cls === "TextBox" : event === "Changed" && typeof node.props.Behavior === "string";
  if (!ok) return null;
  return { id: node.id, event: event as string, text: typeof text === "string" ? text.replace(/[\u0000-\u001f]/g, "").slice(0, 200) : "" };
}

/**
 * Funkcje Lua dla GUI (te same w grach 2D i 3D). player = nil / "" - wszyscy gracze.
 *   showGui(player, "Menu"), hideGui(player, "Menu"), toggleGui(player, "Menu"), isGuiOpen(player, "Menu"),
 *   setGuiText(player, "Licznik", "Napis", "⭐ 5")
 */
/** pokój (multiplayer), w którym działa serwer - pokazywany graczom, czytany przez skrypty */
export interface RoomInfo {
  name: string;
  /** kod prywatnego pokoju */
  code?: string;
  maxPlayers: number;
}

/**
 * Wbudowane akcje przycisków, które działają po stronie gracza: okno pokoi i wyjście z gry.
 * Zwraca true, gdy przycisk ich użył (GUI zostaje wtedy otwarte - np. menu pod oknem pokoi).
 */
export function clientGuiAction(action: GuiAction | undefined, send: (type: string, msg: unknown) => void) {
  if (action?.type === "rooms") return send("rooms", { target: action.target ?? "" }), true;
  if (action?.type === "exit") return send("exit", {}), true;
  return false;
}

/** Lua: pokoje gry i wyjście (openRooms, exitGame, getRoom) */
export function roomLuaFunctions(send: (sid: string, type: string, msg: unknown) => void, room: RoomInfo | undefined) {
  return {
    openRooms: (p: LuaArg, target: LuaArg, max: LuaArg) => {
      if (typeof p === "string") send(p, "rooms", { target: typeof target === "string" ? target.slice(0, 40) : "", ...(typeof max === "number" ? { max: Math.min(30, Math.max(2, Math.round(max))) } : {}) });
    },
    /** przeniesienie gracza do innej gry (id gry widać w jej adresie / na stronie gry) */
    teleportToGame: (p: LuaArg, worldId: LuaArg) => {
      if (typeof p === "string" && typeof worldId === "number" && Number.isInteger(worldId) && worldId > 0) send(p, "travel", { worldId });
    },
    exitGame: (p: LuaArg) => {
      if (typeof p === "string") send(p, "exit", {});
    },
    /** nazwa pokoju ("" = zwykły serwer gry) */
    getRoom: () => room?.name ?? "",
  };
}

export function guiLuaFunctions(rt: GuiRuntime, players: () => string[], log: (text: string) => void) {
  const targets = (p: LuaArg) => (typeof p === "string" && p ? [p] : players());
  const known = (name: LuaArg) => {
    const ok = typeof name === "string" && !!rt.find(name);
    if (!ok) log(`nie ma GUI „${String(name ?? "")}” (Studio → GUI)`);
    return ok;
  };
  return {
    showGui: (p: LuaArg, name: LuaArg) => {
      if (known(name)) for (const sid of targets(p)) rt.setOpen(sid, String(name), true);
    },
    hideGui: (p: LuaArg, name: LuaArg) => {
      if (known(name)) for (const sid of targets(p)) rt.setOpen(sid, String(name), false);
    },
    toggleGui: (p: LuaArg, name: LuaArg) => {
      if (known(name)) for (const sid of targets(p)) rt.setOpen(sid, String(name), !rt.isOpen(sid, String(name)));
    },
    isGuiOpen: (p: LuaArg, name: LuaArg) => typeof p === "string" && typeof name === "string" && rt.isOpen(p, name),
    setGuiText: (p: LuaArg, gui: LuaArg, el: LuaArg, text: LuaArg) => {
      if (!known(gui)) return;
      for (const sid of targets(p)) rt.setText(sid, String(gui), String(el ?? ""), String(text ?? ""));
    },
  };
}
