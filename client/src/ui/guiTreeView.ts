// Rysowanie zaawansowanego GUI (drzewo jak w Robloxie) w DOM: układ liczy shared/guiTree.ts, tu są style, animacje i
// zachowania (najechanie, wciśnięcie, przełączniki, suwaki, listy, zakładki, przeciąganie okien, podpowiedzi, dźwięki,
// nawigacja klawiaturą). Elementy zostają w DOM między aktualizacjami (pole tekstowe i przewijanie się nie gubią).
import { backgroundCss, hexColor, isButton, layoutTree, num, type Box, type GuiNode, type Measure, type UDim } from "../../../shared/guiTree.ts";
import { fontOf } from "../../../shared/guiFonts.ts";
import { iconDataUrl, iconName } from "../../../shared/guiIcons.ts";
import { parseRich, plainRich } from "../../../shared/guiRich.ts";
import type { LuaValue } from "../../../shared/scripting/lua.ts";
import { h } from "./dom.ts";
import { playUiSound } from "./uiSounds.ts";

export interface TreeViewEvents {
  click?(node: GuiNode): void;
  focusLost?(node: GuiNode, text: string): void;
  /** gracz zmienił przełącznik / suwak / listę / zakładki: wartość jako tekst ("1" / "0" dla przełącznika) */
  value?(node: GuiNode, value: string): void;
  /** najechanie myszą (tylko elementy z ReportHover) */
  hover?(node: GuiNode, kind: "enter" | "leave"): void;
  /** edytor: wciśnięcie na elemencie (zamiast kliknięć gry) */
  pick?(node: GuiNode, ev: PointerEvent): void;
}

const SAFE_IMAGE = /^(data:image\/(png|jpeg|gif|webp|svg\+xml);base64,|\/game-assets\/[A-Za-z0-9_./-]+$)/;

const EASE: Record<string, string> = {
  Linear: "linear",
  Quad: "cubic-bezier(.25,.46,.45,.94)",
  Sine: "cubic-bezier(.39,.575,.565,1)",
  Cubic: "cubic-bezier(.215,.61,.355,1)",
  Quart: "cubic-bezier(.165,.84,.44,1)",
  Expo: "cubic-bezier(.19,1,.22,1)",
  Back: "cubic-bezier(.34,1.56,.64,1)",
  Spring: "linear(0, .18 6%, .62 14%, 1 24%, 1.12 32%, 1.08 40%, .98 52%, .99 64%, 1.01 78%, 1)",
  Elastic: "linear(0, .4 8%, 1.2 20%, .85 32%, 1.08 46%, .97 60%, 1.02 76%, 1)",
  Bounce: "linear(0, .06 8%, .25 16%, 1 36%, .75 46%, 1 56%, .93 64%, 1 72%, .98 82%, 1)",
};
const ease = (name: unknown) => EASE[String(name ?? "Quad")] ?? EASE.Quad;

type Frames = Keyframe[];
const SHOW: Record<string, Frames> = {
  Fade: [{ opacity: 0 }, { opacity: 1 }],
  Pop: [{ scale: "0.72", opacity: 0 }, { scale: "1", opacity: 1 }],
  Zoom: [{ scale: "1.35", opacity: 0 }, { scale: "1", opacity: 1 }],
  Bounce: [{ scale: "0.3", opacity: 0 }, { scale: "1.08", opacity: 1, offset: 0.55 }, { scale: "0.96", offset: 0.78 }, { scale: "1" }],
  SlideUp: [{ translate: "0 44px", opacity: 0 }, { translate: "0 0", opacity: 1 }],
  SlideDown: [{ translate: "0 -44px", opacity: 0 }, { translate: "0 0", opacity: 1 }],
  SlideLeft: [{ translate: "44px 0", opacity: 0 }, { translate: "0 0", opacity: 1 }],
  SlideRight: [{ translate: "-44px 0", opacity: 0 }, { translate: "0 0", opacity: 1 }],
  Flip: [{ rotate: "-10deg", scale: "0.8", opacity: 0 }, { rotate: "0deg", scale: "1", opacity: 1 }],
};
const LOOP: Record<string, Frames> = {
  Pulse: [{ scale: "1" }, { scale: "1.07" }, { scale: "1" }],
  Breathe: [{ scale: "1", opacity: 1 }, { scale: "1.03", opacity: 0.82 }, { scale: "1", opacity: 1 }],
  Float: [{ translate: "0 0" }, { translate: "0 -8px" }, { translate: "0 0" }],
  Spin: [{ rotate: "0deg" }, { rotate: "360deg" }],
  Wiggle: [{ rotate: "-4deg" }, { rotate: "4deg" }, { rotate: "-4deg" }],
  Shake: [{ translate: "0 0" }, { translate: "-3px 0" }, { translate: "3px 0" }, { translate: "-3px 0" }, { translate: "0 0" }],
  Glow: [{ filter: "brightness(1)" }, { filter: "brightness(1.4)" }, { filter: "brightness(1)" }],
};
/** efekty jednorazowe z Lua: obj:Animate("Pulse") */
const PLAY: Record<string, Frames> = {
  Pulse: [{ scale: "1" }, { scale: "1.16" }, { scale: "1" }],
  Pop: SHOW.Pop,
  Bounce: SHOW.Bounce,
  Shake: [{ translate: "0 0" }, { translate: "-8px 0" }, { translate: "8px 0" }, { translate: "-6px 0" }, { translate: "6px 0" }, { translate: "0 0" }],
  Wiggle: [{ rotate: "0deg" }, { rotate: "-8deg" }, { rotate: "8deg" }, { rotate: "-5deg" }, { rotate: "0deg" }],
  Flash: [{ filter: "brightness(1)" }, { filter: "brightness(2.2)" }, { filter: "brightness(1)" }],
  Fade: SHOW.Fade,
};

const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

let ctx2d: CanvasRenderingContext2D | null = null;
/** rozmiar tekstu w pikselach (z zawijaniem, gdy maxWidth jest skończone) */
function textSize(text: string, size: number, p: GuiNode["props"], maxWidth: number): [number, number] {
  ctx2d ??= document.createElement("canvas").getContext("2d")!;
  const f = fontOf(p.Font, p.Bold === true, p.Italic === true);
  ctx2d.font = `${f.italic ? "italic" : "normal"} ${f.weight} ${size}px ${f.family}`;
  const plain = p.RichText === true ? plainRich(text) : text;
  let width = 0;
  let lines = 0;
  for (const raw of plain.split("\n")) {
    let line = "";
    for (const word of raw.split(" ")) {
      const next = line ? line + " " + word : word;
      if (line && ctx2d.measureText(next).width > maxWidth) {
        width = Math.max(width, ctx2d.measureText(line).width);
        lines++;
        line = word;
      } else line = next;
    }
    width = Math.max(width, ctx2d.measureText(line).width);
    lines++;
  }
  return [width, lines * size * 1.1];
}

/** TextScaled: największy rozmiar, przy którym napis mieści się w polu */
function fitText(text: string, w: number, h: number, p: GuiNode["props"], min: number, max: number) {
  let lo = min, hi = Math.max(min, Math.min(max, Math.floor(h)));
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const [tw, th] = textSize(text, mid, p, p.TextWrapped === false ? Infinity : w);
    if (tw <= w + 0.5 && th <= h + 0.5) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

interface View {
  el: HTMLElement;
  node: GuiNode;
  key: string;
  /** warstwy wewnątrz: obrazek, obwódka z gradientem, tekst, dzieci */
  img?: HTMLElement;
  stroke?: HTMLElement;
  text?: HTMLElement | HTMLInputElement;
  kids: HTMLElement;
  sizer?: HTMLElement;
  hover: boolean;
  pressed: boolean;
  focus: boolean;
  box?: Box;
  wasShown: boolean;
  playSeen?: string;
  loopKey?: string;
  loop?: Animation;
  autoTimer?: number;
  tipTimer?: number;
}

const BEHAVIOR_ONLY = new Set(["Bar", "ShowValue", "Drag"]);

export class GuiTreeView {
  private views = new Map<string, View>();
  private nodes: GuiNode[] = [];
  /** węzły takie, jakie przyszły z zewnątrz (bez zmian lokalnych) */
  private incoming = new Map<string, GuiNode>();
  private w = 0;
  private h = 0;
  private k = 1;
  /** zmiany lokalne (wartości przełączników, suwaków; ukryte przez AutoHide) do czasu, aż serwer ustawi inną wartość */
  private local = new Map<string, Record<string, LuaValue>>();
  private seen = new Map<string, string>();
  private drags = new Map<string, { x: number; y: number }>();
  private popup: HTMLElement | null = null;
  private tip: HTMLElement | null = null;
  private raf = 0;
  private readonly editorMode: boolean;

  constructor(
    readonly root: HTMLElement,
    private events: TreeViewEvents = {},
    /** still: zrzut do obrazka - bez animacji, przejść i dźwięków */
    private opts: { still?: boolean } = {},
  ) {
    this.editorMode = !!events.pick;
    if (!this.editorMode) {
      root.addEventListener("keydown", (e) => this.key(e));
      document.addEventListener("pointerdown", (e) => {
        if (this.popup && !this.popup.contains(e.target as Node)) this.closePopup();
      }, true);
    }
  }

  /** nowa treść albo nowy rozmiar ekranu */
  render(input: GuiNode[], width: number, height: number, k = 1) {
    this.w = width;
    this.h = height;
    this.k = k;
    this.incoming = new Map(input.map((n) => [n.id, n]));
    // zmiany lokalne obowiązują do chwili, gdy serwer przyśle inną wartość
    for (const n of input) {
      const sig = JSON.stringify([n.props.Value, n.props.Visible, n.props.Text, n.props.Selected]);
      if (this.seen.get(n.id) !== sig) {
        this.seen.set(n.id, sig);
        this.local.delete(n.id);
      }
    }
    const nodes = this.local.size ? input.map((n) => (this.local.has(n.id) ? { ...n, props: { ...n.props, ...this.local.get(n.id) } } : n)) : input;
    this.nodes = nodes;
    const measure: Measure = (n, maxWidth) => textSize(String(n.props.Text ?? ""), num(n.props.TextSize, 14) * k, n.props, maxWidth);
    const boxes = layoutTree(nodes, width, height, { k, measure });
    const used = new Set<string>();
    const walk = (list: Box[], parent: HTMLElement) => {
      for (const box of list) {
        const id = box.node.id;
        used.add(id);
        let v = this.views.get(id);
        if (!v || v.node.cls !== box.node.cls) {
          v?.el.remove();
          this.views.set(id, (v = this.make(box.node)));
        }
        v.node = box.node;
        v.box = box;
        if (v.el.parentElement !== parent) parent.append(v.el);
        this.style(v, box);
        walk(box.children, v.kids);
      }
    };
    walk(boxes, this.root);
    for (const [id, v] of this.views)
      if (!used.has(id)) {
        this.dropView(v);
        this.views.delete(id);
        this.drags.delete(id);
      }
    for (const id of [...this.seen.keys()]) if (!used.has(id)) (this.seen.delete(id), this.local.delete(id));
  }

  private dropView(v: View) {
    v.loop?.cancel();
    clearTimeout(v.autoTimer);
    clearTimeout(v.tipTimer);
    v.el.remove();
  }

  element(id: string) {
    return this.views.get(id)?.el;
  }

  /** zwalnia nasłuchiwanie (gdy widok znika) */
  dispose() {
    for (const v of this.views.values()) this.dropView(v);
    this.views.clear();
    this.closePopup();
    cancelAnimationFrame(this.raf);
  }

  private rerender() {
    this.render([...this.incoming.values()], this.w, this.h, this.k);
  }

  /** przerysowanie po zmianie lokalnej (raz na klatkę, żeby przeciąganie suwaka nie męczyło układu) */
  private later() {
    this.raf ||= requestAnimationFrame(() => {
      this.raf = 0;
      this.rerender();
    });
  }

  private restyle(v: View) {
    v.key = "";
    if (v.box) this.style(v, v.box);
  }

  private setLocal(n: GuiNode, props: Record<string, LuaValue>) {
    this.local.set(n.id, { ...this.local.get(n.id), ...props });
    // wartość z serwera, którą już widzieliśmy, ma nie kasować tej zmiany przy następnym renderze
    const src = this.incoming.get(n.id) ?? n;
    this.seen.set(n.id, JSON.stringify([src.props.Value, src.props.Visible, src.props.Text, src.props.Selected]));
    this.later();
  }

  private setValue(n: GuiNode, value: LuaValue, send = true) {
    this.setLocal(n, { Value: value, ...(n.props.Behavior === "Dropdown" ? { Text: String(value) } : {}) });
    if (send) this.events.value?.(n, typeof value === "boolean" ? (value ? "1" : "0") : String(value));
  }

  // ---------- tworzenie elementu i zdarzenia ----------

  private make(n: GuiNode): View {
    const el: HTMLElement = h(isButton(n.cls) ? "button" : "div", { "data-gui": n.id });
    if (isButton(n.cls)) (el as HTMLButtonElement).type = "button";
    const kids = h("div", null);
    const v: View = { el, node: n, key: "", kids, hover: false, pressed: false, focus: false, wasShown: false };
    if (this.events.pick) {
      el.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
        this.events.pick!(v.node, e);
      });
      return v;
    }
    const interactive = () => v.node.props.Interactable !== false;
    el.addEventListener("click", (e) => {
      if (!interactive()) return;
      const p = v.node.props;
      if (isButton(v.node.cls) || p.Behavior) e.stopPropagation();
      this.activate(v);
    });
    const state = (hover: boolean, pressed: boolean) => {
      if (v.hover === hover && v.pressed === pressed) return;
      const entered = hover && !v.hover;
      v.hover = hover;
      v.pressed = pressed;
      if (entered && interactive()) this.entered(v);
      if (!hover && !pressed) this.left(v);
      this.restyle(v);
    };
    el.addEventListener("pointerenter", () => state(true, v.pressed));
    el.addEventListener("pointerleave", () => state(false, false));
    el.addEventListener("pointerdown", (e) => {
      state(true, true);
      this.pointerDown(v, e);
    });
    el.addEventListener("pointerup", () => state(v.hover, false));
    el.addEventListener("pointercancel", () => state(false, false));
    el.addEventListener("keydown", (e) => {
      if ((e.key === "Enter" || e.key === " ") && el.tagName !== "BUTTON" && el.hasAttribute("data-pad")) {
        e.preventDefault();
        el.click();
      }
    });
    el.addEventListener("focus", () => ((v.focus = true), this.restyle(v)));
    el.addEventListener("blur", () => ((v.focus = false), this.restyle(v)));
    return v;
  }

  private entered(v: View) {
    const p = v.node.props;
    const sound = this.mod(v.node, "UISound");
    if (sound?.props.Hover) playUiSound(String(sound.props.Hover), num(sound.props.Volume, 1));
    if (p.ReportHover === true) this.events.hover?.(v.node, "enter");
    if (typeof p.Tooltip === "string" && p.Tooltip) {
      clearTimeout(v.tipTimer);
      v.tipTimer = window.setTimeout(() => this.showTip(v, String(p.Tooltip)), 350);
    }
  }

  private left(v: View) {
    clearTimeout(v.tipTimer);
    this.tip?.remove();
    this.tip = null;
    if (v.node.props.ReportHover === true) this.events.hover?.(v.node, "leave");
  }

  private mod(n: GuiNode, cls: string) {
    return this.nodes.find((c) => c.parent === n.id && c.cls === cls && c.props.Enabled !== false);
  }

  private activate(v: View) {
    const n = v.node;
    const p = n.props;
    const sound = this.mod(n, "UISound");
    if (sound?.props.Click) playUiSound(String(sound.props.Click), num(sound.props.Volume, 1));
    if (p.Behavior === "Toggle") this.setValue(n, p.Value !== true);
    else if (p.Behavior === "Dropdown") this.openDropdown(v);
    if (p.TabIndex !== undefined) {
      for (let at: GuiNode | undefined = n; at; at = this.nodes.find((x) => x.id === at!.parent))
        if (at.props.Behavior === "Tabs") {
          this.setValue(at, Math.round(num(p.TabIndex)));
          break;
        }
    }
    if (isButton(n.cls)) this.events.click?.(n);
  }

  private pointerDown(v: View, e: PointerEvent) {
    const n = v.node;
    const p = n.props;
    if (p.Interactable === false) return;
    if (p.Behavior === "Slider") {
      const move = (ev: PointerEvent) => {
        const r = v.el.getBoundingClientRect();
        const vertical = p.Vertical === true;
        const frac = Math.min(1, Math.max(0, vertical ? 1 - (ev.clientY - r.top) / Math.max(1, r.height) : (ev.clientX - r.left) / Math.max(1, r.width)));
        const min = num(p.Min, 0), max = num(p.Max, 1), step = num(p.Step, 0);
        let val = min + frac * (max - min);
        if (step > 0) val = min + Math.round((val - min) / step) * step;
        val = Math.round(Math.min(max, Math.max(min, val)) * 1e6) / 1e6;
        if (val !== num(this.local.get(n.id)?.Value, num(v.node.props.Value, NaN))) this.setValue(v.node, val, false);
      };
      let sent = 0;
      const tick = (ev: PointerEvent) => {
        move(ev);
        const now = performance.now();
        if (now - sent > 150) (sent = now), this.events.value?.(v.node, String(this.local.get(n.id)?.Value ?? p.Value));
      };
      move(e);
      v.el.setPointerCapture(e.pointerId);
      v.el.addEventListener("pointermove", tick as EventListener);
      const done = () => {
        v.el.removeEventListener("pointermove", tick as EventListener);
        this.events.value?.(v.node, String(this.local.get(n.id)?.Value ?? p.Value));
        playUiSound("click", 0.6);
      };
      v.el.addEventListener("pointerup", done, { once: true });
      v.el.addEventListener("pointercancel", done, { once: true });
      e.preventDefault();
    } else if (p.Behavior === "Drag") {
      const targetId = p.DragTarget === "self" ? n.id : (n.parent ?? n.id);
      const target = this.views.get(targetId);
      if (!target) return;
      const start = { x: e.clientX, y: e.clientY, ox: this.drags.get(targetId)?.x ?? 0, oy: this.drags.get(targetId)?.y ?? 0 };
      v.el.setPointerCapture(e.pointerId);
      const move = (ev: PointerEvent) => {
        let x = start.ox + ev.clientX - start.x;
        let y = start.oy + ev.clientY - start.y;
        // okno zostaje na ekranie
        const rr = this.root.getBoundingClientRect();
        const tr = target.el.getBoundingClientRect();
        const cur = this.drags.get(targetId) ?? { x: 0, y: 0 };
        const dx = x - cur.x, dy = y - cur.y;
        if (tr.left + dx < rr.left - tr.width + 60) x = cur.x + (rr.left - tr.width + 60 - tr.left);
        if (tr.right + dx > rr.right + tr.width - 60) x = cur.x + (rr.right + tr.width - 60 - tr.right);
        if (tr.top + dy < rr.top) y = cur.y + (rr.top - tr.top);
        if (tr.top + dy > rr.bottom - 40) y = cur.y + (rr.bottom - 40 - tr.top);
        this.drags.set(targetId, { x, y });
        this.restyle(target);
      };
      const up = () => v.el.removeEventListener("pointermove", move as EventListener);
      v.el.addEventListener("pointermove", move as EventListener);
      v.el.addEventListener("pointerup", up, { once: true });
      v.el.addEventListener("pointercancel", up, { once: true });
      e.preventDefault();
    }
  }

  private openDropdown(v: View) {
    this.closePopup();
    const p = v.node.props;
    const options = String(p.Options ?? "").split("|").filter(Boolean);
    if (!options.length) return;
    const r = v.el.getBoundingClientRect();
    const rr = this.root.getBoundingClientRect();
    const k = this.k;
    const bg = hexColor(p.BackgroundColor3, "#2b2f3a");
    const color = hexColor(p.TextColor3, "#ffffff");
    const pop = h("div", { class: "gt-popup", role: "listbox" });
    pop.style.cssText = `position:absolute;left:${r.left - rr.left}px;top:${r.bottom - rr.top + 4}px;min-width:${r.width}px;max-height:${Math.max(120, rr.bottom - r.bottom - 16)}px;overflow:auto;z-index:100000;background:${bg};color:${color};border-radius:${10 * k}px;box-shadow:0 10px 30px rgba(0,0,0,.45),0 0 0 1px rgba(255,255,255,.12);padding:${4 * k}px;font:${num(p.TextSize, 18) * k}px ${fontOf(p.Font).family}`;
    for (const o of options) {
      const item = h("button", { type: "button", class: "gt-opt" }, o);
      item.style.cssText = `display:block;width:100%;text-align:left;border:0;background:${o === String(p.Value) ? "rgba(255,255,255,.18)" : "transparent"};color:inherit;font:inherit;padding:${8 * k}px ${12 * k}px;border-radius:${7 * k}px;cursor:pointer`;
      item.addEventListener("pointerenter", () => (item.style.background = "rgba(255,255,255,.22)"));
      item.addEventListener("pointerleave", () => (item.style.background = o === String(v.node.props.Value) ? "rgba(255,255,255,.18)" : "transparent"));
      item.addEventListener("click", (e) => {
        e.stopPropagation();
        playUiSound("click", 0.7);
        this.setValue(v.node, o);
        this.closePopup();
      });
      pop.append(item);
    }
    this.root.append(pop);
    this.popup = pop;
  }

  private closePopup() {
    this.popup?.remove();
    this.popup = null;
  }

  private showTip(v: View, text: string) {
    this.tip?.remove();
    const r = v.el.getBoundingClientRect();
    const rr = this.root.getBoundingClientRect();
    const k = this.k;
    const tip = h("div", { class: "gt-tip" }, text);
    tip.style.cssText = `position:absolute;left:${r.left - rr.left + r.width / 2}px;top:${r.top - rr.top - 8}px;transform:translate(-50%,-100%);max-width:${260 * k}px;z-index:100001;pointer-events:none;background:rgba(18,20,28,.95);color:#fff;font:${15 * k}px/1.25 system-ui,sans-serif;padding:${6 * k}px ${10 * k}px;border-radius:${8 * k}px;box-shadow:0 4px 14px rgba(0,0,0,.4);white-space:pre-wrap`;
    this.root.append(tip);
    // pod elementem, gdy nie mieści się nad
    if (tip.getBoundingClientRect().top < rr.top) (tip.style.top = `${r.bottom - rr.top + 8}px`), (tip.style.transform = "translate(-50%,0)");
    this.tip = tip;
  }

  /** klawiatura: strzałki przechodzą między przyciskami (Enter i spacja klikają natywnie) */
  private key(e: KeyboardEvent) {
    const dirs: Record<string, "up" | "down" | "left" | "right"> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };
    const dir = dirs[e.key];
    const from = document.activeElement as HTMLElement | null;
    if (!dir || !from || !this.root.contains(from) || from.tagName === "INPUT" || from.tagName === "TEXTAREA") return;
    const items = [...this.root.querySelectorAll<HTMLElement>("button, [data-pad]")].filter((x) => x.offsetWidth > 0 && x.getBoundingClientRect().height > 0);
    const a = from.getBoundingClientRect();
    let best: HTMLElement | null = null;
    let bestScore = Infinity;
    for (const x of items) {
      if (x === from) continue;
      const r = x.getBoundingClientRect();
      const dx = r.left + r.width / 2 - (a.left + a.width / 2), dy = r.top + r.height / 2 - (a.top + a.height / 2);
      const main = dir === "up" ? -dy : dir === "down" ? dy : dir === "left" ? -dx : dx;
      if (main <= 2) continue;
      const score = main + (dir === "up" || dir === "down" ? Math.abs(dx) : Math.abs(dy)) * 2;
      if (score < bestScore) (bestScore = score), (best = x);
    }
    if (best) {
      e.preventDefault();
      e.stopPropagation();
      best.focus();
      playUiSound("hover", 0.8);
    }
  }

  // ---------- wygląd ----------

  /** właściwości elementu z nałożonym stanem (najechanie, wciśnięcie, fokus, zaznaczenie, wyłączenie) */
  private effective(v: View, box: Box): Record<string, LuaValue> {
    const p = box.node.props;
    if (!box.states.length) return p;
    const active = new Set<string>();
    if (v.hover) active.add("Hover");
    if (p.Selected === true) active.add("Selected");
    if (v.focus) active.add("Focus");
    if (v.pressed) active.add("Pressed");
    if (p.Interactable === false) active.add("Disabled");
    let out = p;
    for (const name of ["Hover", "Selected", "Focus", "Pressed", "Disabled"]) {
      if (!active.has(name)) continue;
      for (const s of box.states) if (s.props.State === name && s.props.Props && typeof s.props.Props === "object") out = { ...out, ...(s.props.Props as Record<string, LuaValue>) };
    }
    return out;
  }

  private style(v: View, box: Box) {
    const { node, mods } = box;
    const base = node.props;
    const k = this.k;
    const drag = this.drags.get(node.id);
    const key = JSON.stringify([box.x, box.y, box.w, box.h, box.visible, box.z, box.scale, box.corner, box.canvas, base, box.strokes.map((s) => s.props), box.strokeGradients.map((g) => g?.props), box.shadows.map((s) => s.props), box.states.map((s) => s.props), mods.UIGradient?.props, mods.UITextSizeConstraint?.props, mods.UIBlur?.props, mods.UIPattern?.props, mods.UIAnimation?.props, mods.UIPadding?.props, v.hover, v.pressed, v.focus, drag]);
    if (v.key === key) return;
    v.key = key;
    const p = this.effective(v, box);
    const st = v.el.style;
    const anim = mods.UIAnimation?.props;
    const tween = base.Transition && typeof base.Transition === "object" ? (base.Transition as Record<string, LuaValue>) : null;
    const tTime = tween ? num(tween.Time, 0.3) : anim?.Transition !== undefined ? num(anim.Transition) : 0;
    const tEase = tween ? ease(tween.Easing) : ease(anim?.Easing);
    let css = `position:absolute;box-sizing:border-box;left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${box.h}px;z-index:${Math.round(box.z)}`;
    if (tTime > 0 && !this.editorMode && !this.opts.still && !reduced()) css += `;transition:left ${tTime}s ${tEase},top ${tTime}s ${tEase},width ${tTime}s ${tEase},height ${tTime}s ${tEase},background-color ${tTime}s ${tEase},color ${tTime}s ${tEase},opacity ${tTime}s ${tEase},filter ${tTime}s ${tEase},box-shadow ${tTime}s ${tEase},transform ${tTime}s ${tEase},border-radius ${tTime}s ${tEase}`;
    st.cssText = css;
    if (!box.visible) {
      v.wasShown = false;
      v.loop?.cancel();
      v.loop = undefined;
      v.loopKey = undefined;
      clearTimeout(v.autoTimer);
      v.autoTimer = undefined;
      return void (st.display = "none");
    }
    if (isButton(node.cls)) st.cssText += ";margin:0;padding:0;border:0;font:inherit;text-align:inherit;appearance:none;-webkit-appearance:none;-webkit-tap-highlight-color:transparent;touch-action:manipulation";

    // transformacje: skala z UIScale i stanu, obrót, przesunięcie stanu i przeciągnięcia
    const transform: string[] = [];
    const ox = num(p.OffsetX) * k + (drag?.x ?? 0);
    const oy = num(p.OffsetY) * k + (drag?.y ?? 0);
    if (ox || oy) transform.push(`translate(${ox}px,${oy}px)`);
    const sc = box.scale * num(p.Scale, 1);
    if (sc !== 1) {
      st.transformOrigin = `${box.originX}px ${box.originY}px`;
      transform.push(`scale(${sc})`);
    } else if (num(p.Rotation)) st.transformOrigin = "50% 50%";
    if (num(p.Rotation)) transform.push(`rotate(${num(p.Rotation)}deg)`);
    if (transform.length) st.transform = transform.join(" ");
    if (box.corner) st.borderRadius = box.corner + "px";
    if (node.cls === "CanvasGroup") st.opacity = String(1 - Math.min(1, Math.max(0, num(p.GroupTransparency))));

    const gradient = mods.UIGradient;
    const button = isButton(node.cls);
    const behavior = typeof base.Behavior === "string" && !BEHAVIOR_ONLY.has(base.Behavior);
    const live = box.states.length > 0 || typeof base.Tooltip === "string" || base.ReportHover === true || base.Behavior !== undefined || base.TabIndex !== undefined;
    st.pointerEvents = this.editorMode || button || live || behavior || node.cls === "TextBox" || node.cls === "ScrollingFrame" || base.Active === true ? "auto" : "none";
    if (base.Interactable === false) st.pointerEvents = this.editorMode ? "auto" : "none";
    if (!this.editorMode && (button || base.Behavior === "Toggle" || base.Behavior === "Dropdown" || base.TabIndex !== undefined)) st.cursor = "pointer";
    else if (base.Behavior === "Slider") st.cursor = "ew-resize";
    else if (base.Behavior === "Drag") st.cursor = "grab";
    if (base.Behavior && base.Behavior !== "Bar" && base.Behavior !== "ShowValue" && base.Behavior !== "Drag") {
      v.el.setAttribute("data-pad", "1");
      if (!button) v.el.tabIndex = 0;
    } else v.el.removeAttribute("data-pad");
    if (base.Behavior === "Slider" || base.Behavior === "Drag") st.touchAction = "none";
    v.el.classList.toggle("gt-btn", button);
    v.el.style.setProperty("--sel", hexColor(base.SelectionColor, "#ffd24a"));
    // przyciski bez własnych stanów same przyciemniają się pod kursorem (AutoButtonColor)
    const filters: string[] = [];
    if (button && base.AutoButtonColor !== false && !box.states.length && (v.hover || v.pressed)) filters.push(`brightness(${v.pressed ? 0.7 : 0.85})`);
    if (typeof p.Brightness === "number" && p.Brightness !== 1) filters.push(`brightness(${p.Brightness})`);
    if (filters.length) st.filter = filters.join(" ");
    if (base.Interactable === false) st.filter = (st.filter ? st.filter + " " : "") + "grayscale(.7) brightness(.8)";

    const bgColor = hexColor(p.BackgroundColor3, "#a3a2a5");
    const textGradient = gradient?.props.ApplyTo === "Text";
    const background = backgroundCss(bgColor, num(p.BackgroundTransparency), textGradient ? undefined : gradient);
    const pattern = mods.UIPattern && mods.UIPattern.props.Enabled !== false ? patternCss(mods.UIPattern.props, k) : "";
    st.background = pattern ? pattern + "," + background : background;
    if (mods.UIBlur && mods.UIBlur.props.Enabled !== false) {
      const r = num(mods.UIBlur.props.Radius, 12) * k;
      if (r > 0) (st.backdropFilter = `blur(${r}px) saturate(1.2)`), ((st as unknown as Record<string, string>).webkitBackdropFilter = `blur(${r}px) saturate(1.2)`);
    }

    // UIStroke: obwódka elementu, a na napisach (domyślnie) obwódka liter
    const isText = node.cls === "TextLabel" || node.cls === "TextButton" || node.cls === "TextBox";
    const shadows: string[] = [];
    let textStroke: { color: string; px: number; alpha: number } | null = null;
    let gradStroke: { px: number; g: GuiNode; alpha: number } | null = null;
    box.strokes.forEach((s, i) => {
      const alpha = 1 - num(s.props.Transparency);
      const px = num(s.props.Thickness, 1) * k;
      const stateColor = typeof p.StrokeColor === "string" && i === 0 ? p.StrokeColor : null;
      const color = hexColor(stateColor ?? s.props.Color, "#000000");
      if (px <= 0 || alpha <= 0) return;
      if (isText && s.props.ApplyStrokeMode !== "Border") textStroke = { color, px, alpha };
      else if (box.strokeGradients[i] && !stateColor) gradStroke = { px, g: box.strokeGradients[i]!, alpha };
      else shadows.push(`0 0 0 ${px}px ${backgroundCss(color, 1 - alpha)}`);
    });
    if (num(p.BorderSizePixel) > 0 && !box.corner) shadows.push(`0 0 0 ${num(p.BorderSizePixel) * k}px ${backgroundCss(hexColor(p.BorderColor3, "#1b2a35"), num(p.BackgroundTransparency))}`);
    // UIShadow: cień i poświata (kilka naraz)
    for (const s of box.shadows) {
      if (s.props.Enabled === false) continue;
      const a = 1 - num(s.props.Transparency, 0.5);
      if (a <= 0) continue;
      shadows.push(`${s.props.Inset === true ? "inset " : ""}${num(s.props.OffsetX) * k}px ${num(s.props.OffsetY, 4) * k}px ${num(s.props.Blur, 12) * k}px ${num(s.props.Spread) * k}px ${backgroundCss(hexColor(s.props.Color, "#000000"), 1 - a)}`);
    }
    if (shadows.length) st.boxShadow = shadows.join(", ");
    if (!textStroke && isText && num(p.TextStrokeTransparency, 1) < 1) textStroke = { color: hexColor(p.TextStrokeColor3, "#000000"), px: k, alpha: 1 - num(p.TextStrokeTransparency, 1) };

    const scrolling = node.cls === "ScrollingFrame";
    const clips = p.ClipsDescendants === true || scrolling || node.cls === "CanvasGroup";

    if (node.cls === "ImageLabel" || node.cls === "ImageButton" || node.cls === "ViewportFrame") this.image(v, box, p);
    else if (v.img) (v.img.remove(), (v.img = undefined));
    this.strokeLayer(v, box, gradStroke);
    if (isText) this.text(v, box, p, textStroke, textGradient ? gradient : undefined);

    // warstwa dzieci (ostatnia, żeby była nad tłem i napisem)
    const kids = v.kids.style;
    kids.cssText = "position:absolute;inset:0;pointer-events:none;isolation:isolate";
    if (scrolling) {
      const barW = p.ScrollingEnabled === false ? 0 : num(p.ScrollBarThickness, 12) * k;
      kids.overflow = p.ScrollingEnabled === false ? "hidden" : "auto";
      kids.pointerEvents = "auto";
      kids.scrollbarWidth = barW === 0 ? "none" : barW < 8 ? "thin" : "auto";
      v.sizer ??= v.kids.appendChild(h("div", null));
      v.sizer.style.cssText = `position:absolute;left:0;top:0;width:${box.canvas![0] <= box.w + 0.5 ? "100%" : box.canvas![0] + "px"};height:${box.canvas![1]}px;pointer-events:none`;
    } else if (clips) {
      kids.overflow = "hidden";
      if (box.corner) kids.borderRadius = box.corner + "px";
    }
    if (v.kids.parentElement !== v.el) v.el.append(v.kids);
    this.motion(v, box, anim);
  }

  /** wejście, pętla, efekt z Lua (PlayAnim) i samoukrywanie (AutoHide) */
  private motion(v: View, box: Box, anim: GuiNode["props"] | undefined) {
    if (this.editorMode || this.opts.still) return;
    const p = box.node.props;
    const animate = (frames: Frames, o: KeyframeAnimationOptions) => {
      if (reduced() || typeof v.el.animate !== "function") return undefined;
      try {
        return v.el.animate(frames, o);
      } catch {
        return undefined;
      }
    };
    if (!v.wasShown) {
      const show = anim?.Show && SHOW[String(anim.Show)];
      if (show) animate(show, { duration: num(anim?.Duration, 0.3) * 1000, delay: num(anim?.Delay) * 1000, easing: ease(anim?.Easing), fill: "backwards" });
      v.wasShown = true;
    }
    const loop = anim?.Loop ? String(anim.Loop) : "";
    const loopKey = loop + ":" + num(anim?.LoopDuration, 1.6);
    if (loopKey !== (v.loopKey ?? "")) {
      v.loop?.cancel();
      v.loop = loop && LOOP[loop] ? animate(LOOP[loop], { duration: num(anim?.LoopDuration, loop === "Spin" ? 6 : 1.6) * 1000, iterations: Infinity, easing: loop === "Spin" ? "linear" : "ease-in-out" }) : undefined;
      v.loopKey = loopKey;
    }
    const play = typeof p.PlayAnim === "string" ? p.PlayAnim : "";
    if (play && play !== v.playSeen) {
      const first = v.playSeen === undefined;
      v.playSeen = play;
      const frames = PLAY[play.split(":")[0]];
      if (!first && frames) animate(frames, { duration: 450, easing: "ease-out" });
    } else if (v.playSeen === undefined) v.playSeen = play;
    const sec = num(p.AutoHide);
    if (sec > 0 && v.autoTimer === undefined) {
      v.autoTimer = window.setTimeout(() => {
        const out = v.el.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: 250, fill: "forwards" });
        const done = () => this.setLocal(v.node, { Visible: false });
        if (out && !reduced()) out.onfinish = done;
        else done();
      }, sec * 1000);
    }
  }

  private image(v: View, box: Box, p: GuiNode["props"]) {
    let src = String(p.Image ?? "");
    if (v.hover && p.HoverImage) src = String(p.HoverImage);
    if (v.pressed && p.PressedImage) src = String(p.PressedImage);
    const icon = iconName(src);
    if (!src && box.node.cls !== "ViewportFrame") {
      v.img?.remove();
      v.img = undefined;
      return;
    }
    if (!v.img) v.el.prepend((v.img = h("div", null)));
    const img = v.img;
    const k = this.k;
    const alpha = 1 - num(p.ImageTransparency);
    let css = `position:absolute;inset:0;pointer-events:none;opacity:${alpha};overflow:hidden;border-radius:${box.corner}px`;
    if (p.FlipX === true) css += ";transform:scaleX(-1)";
    if (p.Pixelated === true) css += ";image-rendering:pixelated";
    img.textContent = "";
    const type = String(p.ScaleType ?? "Stretch");
    if (icon) {
      // ikona wektorowa: kształt jako maska, kolor z ImageColor3
      const url = `url("${iconDataUrl(icon)}")`;
      const pad = type === "Stretch" || type === "Fit" ? 0 : 0;
      css += `;background-color:${hexColor(p.ImageColor3, "#ffffff")};-webkit-mask:${url} center / contain no-repeat;mask:${url} center / contain no-repeat;margin:${pad}px`;
    } else if (SAFE_IMAGE.test(src)) {
      const url = `url("${src}")`;
      if (type === "Slice") {
        const s = (p.SliceCenter ?? {}) as Record<string, number>;
        const [l, t, r, b] = [num(s.L, 16), num(s.T, 16), num(s.R, 16), num(s.B, 16)];
        const sc = num(p.SliceScale, 1) * k;
        css += `;border:solid transparent;border-width:${t * sc}px ${r * sc}px ${b * sc}px ${l * sc}px;border-image:${url} ${t} ${r} ${b} ${l} fill / ${t * sc}px ${r * sc}px ${b * sc}px ${l * sc}px stretch;box-sizing:border-box`;
      } else {
        const size = type === "Fit" ? "contain" : type === "Crop" ? "cover" : type === "Tile" ? tile(p.TileSize, box, k) : "100% 100%";
        css += `;background:${url} center / ${size} ${type === "Tile" ? "repeat" : "no-repeat"}`;
        const tint = hexColor(p.ImageColor3, "#ffffff");
        if (tint !== "#ffffff") css += `;background-color:${tint};background-blend-mode:multiply;mask:${url} center / ${size} no-repeat`;
      }
    } else {
      // brakujący plik: widoczne pole zastępcze z numerem zasobu
      const id = /\d{3,}/.exec(src)?.[0] ?? "";
      css += ";background:repeating-conic-gradient(rgba(150,90,190,.55) 0 25%,rgba(70,40,100,.55) 0 50%) 0 0 / 16px 16px;display:flex;align-items:center;justify-content:center;color:#fff;font:10px monospace;text-align:center;word-break:break-all";
      img.textContent = box.w > 40 && box.h > 14 ? id : "";
    }
    img.style.cssText = css;
  }

  /** obwódka z gradientem: ramka z maską wycinającą środek */
  private strokeLayer(v: View, box: Box, g: { px: number; g: GuiNode; alpha: number } | null) {
    if (!g) {
      v.stroke?.remove();
      v.stroke = undefined;
      return;
    }
    if (!v.stroke) v.el.prepend((v.stroke = h("div", null)));
    const bg = backgroundCss("#ffffff", 1 - g.alpha, g.g);
    v.stroke.style.cssText = `position:absolute;inset:${-g.px}px;pointer-events:none;border:${g.px}px solid transparent;border-radius:${box.corner ? box.corner + g.px : 0}px;background:${bg} border-box;-webkit-mask:linear-gradient(#000 0 0) padding-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask:linear-gradient(#000 0 0) padding-box exclude,linear-gradient(#000 0 0)`;
  }

  private text(v: View, box: Box, p: GuiNode["props"], stroke: { color: string; px: number; alpha: number } | null, textGradient?: GuiNode) {
    const { node, mods } = box;
    const k = this.k;
    const input = node.cls === "TextBox";
    if (!v.text) {
      v.text = input ? h(node.props.MultiLine === true ? "textarea" : "input", null) : h("div", null);
      v.el.append(v.text);
      if (input) {
        const field = v.text as HTMLInputElement;
        field.maxLength = 200;
        // klawisze w polu nie sterują postacią
        field.addEventListener("keydown", (e) => {
          e.stopPropagation();
          if (e.key === "Enter" && v.node.props.MultiLine !== true) field.blur();
        });
        field.addEventListener("focus", () => ((v.focus = true), this.restyle(v)));
        field.addEventListener("blur", () => {
          v.focus = false;
          this.restyle(v);
          this.events.focusLost?.(v.node, field.value);
        });
      }
    }
    // padding elementu przesuwa także jego własny napis
    const pad = mods.UIPadding?.props ?? {};
    const side = (d: unknown, base: number) => num((d as UDim | undefined)?.Scale) * base + num((d as UDim | undefined)?.Offset) * k;
    const [pl, pr, pt, pb] = [side(pad.PaddingLeft, box.w), side(pad.PaddingRight, box.w), side(pad.PaddingTop, box.h), side(pad.PaddingBottom, box.h)];
    const w = Math.max(0, box.w - pl - pr);
    const ht = Math.max(0, box.h - pt - pb);
    const raw = String(p.Text ?? "");
    const rich = p.RichText === true;
    const text = rich ? plainRich(raw) : raw;
    const lim = mods.UITextSizeConstraint?.props;
    const size =
      p.TextScaled === true
        ? fitText(text || String(p.PlaceholderText ?? "") || " ", w, ht, p, num(lim?.MinTextSize, 1), num(lim?.MaxTextSize, 100) * k)
        : Math.max(num(p.MinTextPx, 0), num(p.TextSize, 14) * k);
    const f = fontOf(p.Font, p.Bold === true, p.Italic === true);
    const color = backgroundCss(hexColor(p.TextColor3, "#1b2a35"), num(p.TextTransparency));
    const x = p.TextXAlignment === "Left" ? "left" : p.TextXAlignment === "Right" ? "right" : "center";
    const y = p.TextYAlignment === "Top" ? "flex-start" : p.TextYAlignment === "Bottom" ? "flex-end" : "center";
    let css = `position:absolute;left:${pl}px;top:${pt}px;width:${w}px;height:${ht}px;margin:0;padding:0;border:0;outline:0;background:none;color:${color};font:${f.italic ? "italic" : "normal"} ${f.weight} ${size}px/1.1 ${f.family};text-align:${x}`;
    if (f.spacing) css += `;letter-spacing:${f.spacing}em`;
    if (f.upper) css += ";text-transform:uppercase";
    if (p.LineHeight !== undefined) css += `;line-height:${num(p.LineHeight, 1.1)}`;
    if (stroke && stroke.alpha > 0) {
      const c = backgroundCss(stroke.color, 1 - stroke.alpha);
      const d = Math.max(0.5, stroke.px);
      css += `;text-shadow:${[[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]].map(([a, b]) => `${a * d}px ${b * d}px 0 ${c}`).join(",")}`;
    } else if (p.TextShadow === true) css += `;text-shadow:0 ${k}px ${3 * k}px rgba(0,0,0,.6)`;
    if (textGradient) css += `;background:${backgroundCss("#ffffff", 0, textGradient)};-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent`;
    if (input) {
      const field = v.text as HTMLInputElement;
      field.style.cssText = css + `;pointer-events:${p.TextEditable === false || this.editorMode ? "none" : "auto"};resize:none`;
      field.placeholder = String(p.PlaceholderText ?? "");
      field.readOnly = p.TextEditable === false;
      if (document.activeElement !== field) field.value = raw;
    } else {
      const wrapped = p.TextWrapped === true || p.TextScaled === true;
      css += `;display:flex;flex-direction:column;justify-content:${y};pointer-events:none;overflow:${p.TextTruncate === "AtEnd" ? "hidden" : "visible"};white-space:${wrapped ? "pre-wrap" : "pre"}`;
      v.text.style.cssText = css;
      // napis szerszy niż pole ma zostać wyrównany jak w polu
      v.text.style.alignItems = x === "left" ? "flex-start" : x === "right" ? "flex-end" : "center";
      v.text.textContent = "";
      const line = h("div", { style: "max-width:100%" + (p.TextTruncate === "AtEnd" && !wrapped ? ";overflow:hidden;text-overflow:ellipsis;width:100%" : "") });
      if (rich) {
        for (const run of parseRich(raw)) {
          const span = h("span", null, run.text);
          const s = span.style;
          if (run.b) s.fontWeight = "800";
          if (run.i) s.fontStyle = "italic";
          if (run.u || run.s) s.textDecoration = [run.u ? "underline" : "", run.s ? "line-through" : ""].join(" ").trim();
          if (run.color) s.color = run.color;
          if (run.size) s.fontSize = run.size * k + "px";
          if (run.face) s.fontFamily = fontOf(run.face).family;
          if (run.mark) (s.background = run.mark), (s.color = run.color ?? "#111111");
          if (run.stroke) s.textShadow = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => `${a * run.stroke!.px}px ${b * run.stroke!.px}px 0 ${run.stroke!.color}`).join(",");
          line.append(span);
        }
      } else line.textContent = text;
      v.text.append(line);
    }
  }

  /** ponowne przeliczenie (np. po załadowaniu czcionek) */
  refresh() {
    for (const v of this.views.values()) v.key = "";
    this.rerender();
  }
}

function tile(size: unknown, box: Box, k: number) {
  const s = (size ?? {}) as { X?: UDim; Y?: UDim };
  const side = (d: UDim | undefined, base: number) => (d ? num(d.Scale) * base + num(d.Offset) * k : base);
  return `${side(s.X, box.w)}px ${side(s.Y, box.h)}px`;
}

/** UIPattern: paski, kropki, siatka, szachownica jako warstwa tła */
function patternCss(p: GuiNode["props"], k: number): string {
  const c = backgroundCss(hexColor(p.Color, "#ffffff"), num(p.Transparency, 0.85));
  const s = Math.max(2, num(p.Size, 16)) * k;
  switch (String(p.Kind ?? "Stripes")) {
    case "Dots":
      return `radial-gradient(${c} ${s * 0.12}px, transparent ${s * 0.14}px) 0 0 / ${s}px ${s}px`;
    case "Grid":
      return `linear-gradient(${c} 1px, transparent 1px) 0 0 / ${s}px ${s}px, linear-gradient(90deg, ${c} 1px, transparent 1px) 0 0 / ${s}px ${s}px`;
    case "Checker":
      return `conic-gradient(${c} 25%, transparent 0 50%, ${c} 0 75%, transparent 0) 0 0 / ${s * 2}px ${s * 2}px`;
    case "Diagonal":
      return `repeating-linear-gradient(45deg, ${c} 0 ${s * 0.25}px, transparent ${s * 0.25}px ${s * 0.5}px)`;
    default:
      return `repeating-linear-gradient(${num(p.Angle, 0)}deg, ${c} 0 ${s / 2}px, transparent ${s / 2}px ${s}px)`;
  }
}
