// Pad w całej aplikacji. Gry 3D i 2D (ekran "play") obsługują pada same - tu jest reszta:
// menu i okna (krzyżak / gałka + A), pisanie (klawiatura ekranowa), Studio (kursor sterowany gałką)
// i gry silnika Waternelo (pad udaje klawiaturę i mysz w ramce gry).
import "./padUi.css";
import { Gamepads, PadMenuNav, btn, type PadButton, type PadKind, type PadState } from "../engine/gamepad.ts";
import { h, toast } from "./dom.ts";

type Mode = "nav" | "cursor" | "game";

const TEXT_INPUT = /^(|text|password|email|search|url|tel|number)$/;
const OVERLAYS = ".pad-kb, .modal-bg, .ban-screen, [role=dialog]";

const visible = (e: Element) => {
  const r = e.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden";
};
const topOverlay = () => [...document.querySelectorAll<HTMLElement>(OVERLAYS)].filter(visible).pop() ?? null;
const screenName = () => document.body.dataset.screen ?? "";

let kind: PadKind = "generic";

// ---------- klawiatura ekranowa ----------
type Field = HTMLInputElement | HTMLTextAreaElement;
let keyboard: { el: HTMLElement; close: (submit: boolean) => void; erase: () => void } | null = null;

/** ustawia wartość tak, żeby strona zauważyła zmianę */
function setValue(field: Field, value: string) {
  const proto = Object.getPrototypeOf(field) as object;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

function openKeyboard(field: Field) {
  keyboard?.close(false);
  let shift = false;
  const preview = h("div", { class: "pad-kb-preview" });
  const show = () => (preview.textContent = (field.type === "password" ? "•".repeat(field.value.length) : field.value) || field.placeholder || " ");
  const type = (ch: string) => {
    if (field.maxLength > 0 && field.value.length >= field.maxLength) return;
    setValue(field, field.value + ch);
    show();
  };
  const erase = () => (setValue(field, field.value.slice(0, -1)), show());
  const close = (submit: boolean) => {
    el.remove();
    keyboard = null;
    field.dispatchEvent(new Event("change", { bubbles: true }));
    if (!submit || field instanceof HTMLTextAreaElement) return;
    const enter = { key: "Enter", code: "Enter", keyCode: 13, bubbles: true, cancelable: true };
    if (field.dispatchEvent(new KeyboardEvent("keydown", enter))) field.form?.requestSubmit();
  };
  const key = (label: string, fn: () => void, cls = "") => h("button", { type: "button", class: "pad-kb-key " + cls, onClick: fn }, label);
  const rows = h("div", { class: "pad-kb-rows" });
  const draw = () =>
    rows.replaceChildren(
      ...["1234567890", "qwertyuiop", "asdfghjkl", "zxcvbnm", "ąćęłńóśźż", ".,!?-_@:/"].map((line) =>
        h("div", { class: "pad-kb-row" }, [...line].map((c) => key(shift ? c.toUpperCase() : c, () => type(shift ? c.toUpperCase() : c)))),
      ),
      h(
        "div",
        { class: "pad-kb-row" },
        key("Wielkie", () => ((shift = !shift), draw()), shift ? "wide on" : "wide"),
        key("Spacja", () => type(" "), "space"),
        key("Usuń", erase, "wide"),
        key("Gotowe", () => close(true), "wide ok"),
      ),
    );
  const el = h("div", { class: "pad-kb" }, h("div", { class: "pad-kb-box" }, preview, rows, h("small", null, `${btn(kind, "x")} usuń · ${btn(kind, "start")} gotowe · ${btn(kind, "b")} zamknij`)));
  keyboard = { el, close, erase };
  draw();
  show();
  document.body.append(el);
}

// ---------- A / ✕ na polach formularza ----------
function activate(e: HTMLElement) {
  if (e instanceof HTMLTextAreaElement || (e instanceof HTMLInputElement && TEXT_INPUT.test(e.getAttribute("type") ?? ""))) openKeyboard(e);
  else if (e instanceof HTMLSelectElement) stepSelect(e, 1, true);
  else e.click();
}

function stepSelect(e: HTMLSelectElement, dir: number, wrap = false) {
  const n = e.options.length;
  if (!n) return;
  const i = e.selectedIndex + dir;
  e.selectedIndex = wrap ? (i + n) % n : Math.max(0, Math.min(n - 1, i));
  e.dispatchEvent(new Event("input", { bubbles: true }));
  e.dispatchEvent(new Event("change", { bubbles: true }));
}

/** B / ○: zamyka okno na wierzchu, a bez okna wciska przycisk powrotu */
function goBack() {
  if (keyboard) return keyboard.close(false);
  const over = topOverlay();
  if (over) {
    const x = over.querySelector<HTMLElement>('.modal-head .icon-btn, [title="Zamknij"], [title="Zamknij okno"]');
    if (x) x.click();
    else if (over.classList.contains("modal-bg")) over.remove();
    return;
  }
  [...document.querySelectorAll<HTMLElement>('[title^="Wróć"], [title^="Wyjdź"], [title^="Wstecz"], [data-back]')].find(visible)?.click();
}

/** LB / RB: poprzednia i następna zakładka */
function switchTab(dir: number) {
  const scope: ParentNode = topOverlay() ?? document;
  const bar = [...scope.querySelectorAll<HTMLElement>('[role=tablist], .shop-tabs, .cc-tabs, .pv-bottom, .tabs')].find(visible);
  const side = bar ?? [...scope.querySelectorAll<HTMLElement>(".pv-side")].find(visible);
  if (!side) return;
  const items = [...side.querySelectorAll<HTMLElement>("button, [role=tab], [data-v]")].filter(visible);
  const at = items.findIndex((e) => e.matches(".active, .on, .selected, [aria-selected=true], [aria-current]"));
  if (items.length) items[(Math.max(0, at) + dir + items.length) % items.length].click();
}

/** prawa gałka: przewijanie listy pod zaznaczeniem */
function scrollFrom(e: Element | null, dx: number, dy: number) {
  for (let n = e; n; n = n.parentElement) {
    const s = getComputedStyle(n);
    const y = n.scrollHeight > n.clientHeight + 2 && /auto|scroll/.test(s.overflowY);
    const x = n.scrollWidth > n.clientWidth + 2 && /auto|scroll/.test(s.overflowX);
    if ((y && dy) || (x && dx)) return n.scrollBy(x ? dx : 0, y ? dy : 0);
  }
  window.scrollBy(dx, dy);
}

// ---------- kursor i klawisze (Studio, gry w ramce) ----------
interface Hit {
  el: Element;
  win: Window & typeof globalThis;
  x: number;
  y: number;
}

const patched = new WeakSet<Window>();
/** sztuczne zdarzenia nie mają prawdziwego wskaźnika - setPointerCapture nie może przez to przerywać obsługi */
function patchCapture(win: Window & typeof globalThis) {
  if (patched.has(win)) return;
  patched.add(win);
  for (const name of ["setPointerCapture", "releasePointerCapture"] as const) {
    const orig = win.Element.prototype[name];
    win.Element.prototype[name] = function (this: Element, id: number) {
      try {
        orig.call(this, id);
      } catch {
        /* wskaźnik z pada */
      }
    };
  }
}

/** element pod punktem - także w ramce z naszej strony (edytor i odtwarzacz Waternelo) */
function hitAt(x: number, y: number): Hit | null {
  let win = window as Window & typeof globalThis;
  let el = document.elementFromPoint(x, y);
  while (el?.tagName === "IFRAME") {
    const frame = el as HTMLIFrameElement;
    const inner = frame.contentDocument && (frame.contentWindow as (Window & typeof globalThis) | null);
    if (!inner) break;
    const r = frame.getBoundingClientRect();
    x -= r.left;
    y -= r.top;
    win = inner;
    el = inner.document.elementFromPoint(x, y);
  }
  return el ? { el, win, x, y } : null;
}

const held = [false, false, false];
const BUTTON_BIT = [1, 4, 2];

function mouse(hit: Hit, type: string, button = 0) {
  patchCapture(hit.win);
  const init = { bubbles: true, cancelable: true, composed: true, view: hit.win, clientX: hit.x, clientY: hit.y, button, buttons: held.reduce((s, on, i) => s | (on ? BUTTON_BIT[i] : 0), 0) };
  const pointer = type.startsWith("pointer");
  hit.el.dispatchEvent(pointer ? new hit.win.PointerEvent(type, { ...init, pointerId: 1, pointerType: "mouse", isPrimary: true }) : new hit.win.MouseEvent(type, init));
}

function keyEvent(win: Window & typeof globalThis, down: boolean, code: string) {
  const key = code === "Space" ? " " : code.startsWith("Key") ? code.slice(3).toLowerCase() : code;
  const target = win.document.activeElement ?? win.document.body;
  target.dispatchEvent(new win.KeyboardEvent(down ? "keydown" : "keyup", { key, code, bubbles: true, cancelable: true }));
}

const heldKeys = new Map<string, Window & typeof globalThis>();
function setKey(win: Window & typeof globalThis, code: string, on: boolean) {
  if (on === heldKeys.has(code)) return;
  if (on) heldKeys.set(code, win);
  else heldKeys.delete(code);
  keyEvent(win, on, code);
}
const releaseKeys = () => [...heldKeys].forEach(([code, win]) => setKey(win, code, false));

export function initPadUi() {
  if (!navigator.getGamepads) return;
  const pads = new Gamepads(undefined, true);
  const nav = new PadMenuNav(activate);
  const dot = h("div", { class: "pad-cursor hidden" });
  document.body.append(dot);
  let x = innerWidth / 2;
  let y = innerHeight / 2;
  let last = performance.now();
  let lastScreen = "";
  let chosen: Mode | null = null;
  let downOn: Element | null = null;
  let aiming = false;

  window.addEventListener("gamepadconnected", () => {
    if (screenName() === "play") return; // gra pokazuje własną podpowiedź
    toast("Pad w menu: krzyżak wybiera, A / ✕ zatwierdza, B / ○ wraca, LB / RB zakładki, wciśnięta lewa gałka włącza kursor", "good");
  });

  const release = (button: number, hit: Hit | null) => {
    if (!held[button]) return;
    held[button] = false;
    if (!hit) return;
    mouse(hit, "pointerup", button);
    mouse(hit, "mouseup", button);
    if (button === 0 && downOn === hit.el) {
      mouse(hit, "click", 0);
      const t = hit.el as HTMLElement;
      if (hit.win === window && t.matches("input, textarea, select")) activate(t);
    }
    if (button === 2) mouse(hit, "contextmenu", 2);
  };
  const press = (button: number, hit: Hit) => {
    held[button] = true;
    if (button === 0) downOn = hit.el;
    (hit.el as HTMLElement).focus?.();
    mouse(hit, "pointerdown", button);
    mouse(hit, "mousedown", button);
  };
  const stopCursor = () => {
    dot.classList.add("hidden");
    const hit = hitAt(x, y);
    release(0, hit);
    release(2, hit);
    releaseKeys();
  };

  function cursor(pad: PadState, dt: number) {
    dot.classList.remove("hidden");
    // im mocniej wychylona gałka, tym szybciej
    const speed = 900 * dt;
    const dx = pad.lx * Math.abs(pad.lx) * speed;
    const dy = pad.ly * Math.abs(pad.ly) * speed;
    x = Math.max(1, Math.min(innerWidth - 2, x + dx));
    y = Math.max(1, Math.min(innerHeight - 2, y + dy));
    dot.style.transform = `translate(${x}px, ${y}px)`;
    const hit = hitAt(x, y);
    if (!hit) return;
    if (dx || dy) {
      mouse(hit, "pointermove");
      mouse(hit, "mousemove");
    }
    // A / RT = lewy przycisk myszy, X / LT = prawy (obracanie kamery, menu)
    for (const [button, on] of [[0, pad.down.a || pad.down.rt], [2, pad.down.x || pad.down.lt]] as const) {
      if (on && !held[button]) press(button, hit);
      else if (!on) release(button, hit);
    }
    if (pad.rx || pad.ry) hit.el.dispatchEvent(new hit.win.WheelEvent("wheel", { bubbles: true, cancelable: true, clientX: hit.x, clientY: hit.y, deltaX: pad.rx * 900 * dt, deltaY: pad.ry * 900 * dt }));
    if (pad.rx || pad.ry) scrollFrom(hit.el, pad.rx * 900 * dt, pad.ry * 900 * dt);
    // krzyżak w Studiu rusza kamerą (WASD)
    setKey(hit.win, "KeyW", pad.down.up);
    setKey(hit.win, "KeyS", pad.down.down);
    setKey(hit.win, "KeyA", pad.down.left);
    setKey(hit.win, "KeyD", pad.down.right);
    if (pad.pressed.b) goBack();
  }

  /** gra Waternelo: pad jako klawiatura i mysz w ramce */
  function game(pad: PadState, frame: HTMLIFrameElement) {
    const win = frame.contentWindow as (Window & typeof globalThis) | null;
    const canvas = frame.contentDocument?.querySelector("canvas");
    if (!win || !canvas) return;
    // zasłona "Kliknij, aby grać" / "Pauza": A albo Start
    const start = frame.contentDocument?.getElementById("start");
    if (start && !start.hidden) {
      releaseKeys();
      if (pad.pressed.a || pad.pressed.start) start.click();
      return;
    }
    const map: [string, boolean][] = [
      ["ArrowLeft", pad.lx < -0.4 || pad.down.left],
      ["ArrowRight", pad.lx > 0.4 || pad.down.right],
      ["ArrowUp", pad.ly < -0.5 || pad.down.up],
      ["ArrowDown", pad.ly > 0.5 || pad.down.down],
      ["Space", pad.down.a],
      ["Escape", pad.down.b],
      ["KeyE", pad.down.x],
      ["KeyR", pad.down.y],
      ["KeyH", pad.down.back],
      ["Enter", pad.down.start],
    ];
    for (const [code, on] of map) setKey(win, code, on);
    const r = canvas.getBoundingClientRect();
    // prawa gałka celuje wokół środka ekranu (tam stoi postać) i od razu używa narzędzia; RT klika
    const aim = Math.hypot(pad.rx, pad.ry) > 0.25;
    const reach = Math.min(r.width, r.height) * 0.22;
    if (aim || aiming || pad.down.rt) {
      const at: Hit = { el: canvas, win, x: r.left + r.width / 2 + pad.rx * reach, y: r.top + r.height / 2 + pad.ry * reach };
      mouse(at, "mousemove");
      const on = aim || pad.down.rt;
      if (on && !held[0]) press(0, at);
      else if (!on) release(0, at);
      aiming = on;
    }
    const wheel = (pad.pressed.rb ? 100 : 0) - (pad.pressed.lb ? 100 : 0);
    if (wheel) canvas.dispatchEvent(new win.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: wheel }));
  }

  function tick(now: number) {
    requestAnimationFrame(tick);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const pad = pads.poll();
    const screen = screenName();
    if (screen !== lastScreen) {
      lastScreen = screen;
      chosen = null;
      nav.clear();
      stopCursor();
    }
    if (!pad.connected || document.hidden || screen === "play") {
      nav.clear();
      return stopCursor();
    }
    kind = pad.kind;
    const overlay = keyboard?.el ?? topOverlay();
    const inGame = screen === "wnplay" || screen === "htmlplay";
    // w grze w ramce: Back/Create + Start przełącza między grą a paskiem Predatora
    const chord = (a: PadButton, b: PadButton) => (pad.down[a] && pad.pressed[b]) || (pad.down[b] && pad.pressed[a]);
    if (inGame && chord("back", "start")) {
      chosen = chosen === "nav" ? "game" : "nav";
      toast(chosen === "nav" ? "Pad steruje paskiem Predatora" : "Pad steruje grą");
    } else if (!inGame && pad.pressed.ls) chosen = (chosen ?? (screen === "studio" ? "cursor" : "nav")) === "cursor" ? "nav" : "cursor";
    let mode: Mode = chosen ?? (inGame ? "game" : screen === "studio" ? "cursor" : "nav");
    if (overlay && mode === "game") mode = "nav";

    if (mode !== "cursor" && !dot.classList.contains("hidden")) stopCursor();
    if (mode === "cursor") {
      nav.clear();
      return cursor(pad, dt);
    }
    if (mode === "game") {
      nav.clear();
      // gry HTML czytają pada same, w swojej ramce
      const frame = document.querySelector<HTMLIFrameElement>("iframe.wn-frame");
      if (screen === "wnplay" && frame) game(pad, frame);
      return;
    }
    releaseKeys();
    if (keyboard) {
      if (pad.pressed.x) keyboard.erase();
      if (pad.pressed.start) return keyboard.close(true);
    }
    if (pad.pressed.lb) switchTab(-1);
    if (pad.pressed.rb) switchTab(1);
    const focused = nav.current;
    // na suwaku i liście wyboru lewo / prawo zmienia wartość zamiast przechodzić dalej
    const side = (pad.pressed.right ? 1 : 0) - (pad.pressed.left ? 1 : 0);
    let view = pad;
    if (focused instanceof HTMLSelectElement || (focused instanceof HTMLInputElement && focused.type === "range")) {
      if (side && focused instanceof HTMLSelectElement) stepSelect(focused, side);
      else if (side) {
        const range = focused as HTMLInputElement;
        if (side > 0) range.stepUp();
        else range.stepDown();
        focused.dispatchEvent(new Event("input", { bubbles: true }));
        focused.dispatchEvent(new Event("change", { bubbles: true }));
      }
      view = { ...pad, lx: 0, down: { ...pad.down, left: false, right: false }, pressed: { ...pad.pressed, left: false, right: false } };
    }
    if (pad.rx || pad.ry) scrollFrom(focused ?? overlay, pad.rx * 1100 * dt, pad.ry * 1100 * dt);
    nav.update(view, overlay ?? document.body, goBack);
  }
  requestAnimationFrame(tick);
}
