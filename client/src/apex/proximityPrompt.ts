// Apex: podpowiedź ProximityPrompt („Naciśnij E”) - napis nad klockiem z klawiszem, akcją i nazwą obiektu, pasek przytrzymania (HoldDuration),
// działa na komputerze (klawisz z Part.click.key, domyślnie E), padzie (X / □, a także A / ✕) i telefonie (dotknięcie napisu).
// Dane z drzewa: Part.click { prompt: true, text, distance, hold, key, obj, los } (shared/types.ts PartClick).
import type { Part } from "../../../shared/types.ts";
import type { PadKind } from "../engine/gamepad.ts";
import type { V3 } from "./math.ts";

/** pas pokazywany, gdy gracz jest bliżej niż zasięg klocka: najbliższy klocek z podpowiedzią (czysta funkcja, testy: proximityPrompt.test.ts) */
export function pickPrompt(parts: Iterable<Part>, body: V3, visible: (p: Part) => boolean = () => true): Part | null {
  let best: Part | null = null;
  let bestD = Infinity;
  for (const p of parts) {
    const c = p.click;
    if (!c || !c.prompt || p.transparency >= 0.999) continue;
    const d = Math.hypot(p.x - body[0], p.y - body[1] - 3, p.z - body[2]);
    if (d > c.distance + Math.max(p.sx, p.sy, p.sz) / 2 || d >= bestD) continue;
    if (c.los && !visible(p)) continue;
    best = p;
    bestD = d;
  }
  return best;
}

/** przytrzymanie: od momentu wciśnięcia do `hold` sekund; po zakończeniu trzeba puścić klawisz, żeby zacząć od nowa */
export class HoldTracker {
  private t0: number | null = null;
  private fired = false;
  held = false;

  press(now: number) {
    if (this.held) return;
    this.held = true;
    this.fired = false;
    this.t0 = now;
  }
  release() {
    this.held = false;
    this.t0 = null;
    this.fired = false;
  }
  /** 0..1 (bez przytrzymania zawsze 0, bo akcja idzie od razu) */
  progress(now: number, hold: number) {
    if (!this.held || this.t0 === null || hold <= 0) return 0;
    return Math.min(1, (now - this.t0) / (hold * 1000));
  }
  /** czy akcja ma teraz zostać wykonana (raz na przytrzymanie) */
  due(now: number, hold: number): boolean {
    if (!this.held || this.fired || this.t0 === null) return false;
    if (hold > 0 && now - this.t0 < hold * 1000) return false;
    this.fired = true;
    return true;
  }
}

/** podpis klawisza dla pada: Xbox X, PlayStation □ */
const PAD_LABEL: Record<PadKind, string> = { xbox: "X", ps: "□", generic: "X" };

export class ProximityPromptUi {
  readonly el: HTMLElement;
  private key: HTMLElement;
  private action: HTMLElement;
  private obj: HTMLElement;
  private ring: HTMLElement;
  private hold = new HoldTracker();
  private target: Part | null = null;
  private padKind: PadKind | null = null;

  /** send = wykonanie akcji (klik), start = początek przytrzymania (serwer pilnuje, żeby czas faktycznie minął) */
  constructor(private send: (partId: string) => void, private start: (partId: string) => void = () => {}) {
    const d = (cls: string, parent?: HTMLElement) => {
      const e = document.createElement("div");
      e.className = cls;
      parent?.append(e);
      return e;
    };
    this.el = d("apex-prompt hidden");
    this.ring = d("apex-prompt-ring", this.el);
    this.key = d("apex-prompt-key", this.ring);
    const text = d("apex-prompt-text", this.el);
    this.action = d("apex-prompt-action", text);
    this.obj = d("apex-prompt-obj", text);
    // dotyk: przytrzymanie napisu (albo zwykłe dotknięcie, gdy podpowiedź nie wymaga przytrzymania)
    this.el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      this.el.setPointerCapture?.(e.pointerId);
      this.press();
    });
    const up = () => this.releaseKey();
    this.el.addEventListener("pointerup", up);
    this.el.addEventListener("pointercancel", up);
    this.el.addEventListener("pointerleave", up);
    this.el.setAttribute("data-testid", "proximity-prompt");
  }

  get current() {
    return this.target;
  }

  /** wywołuj po wyborze najbliższego klocka (co ~150 ms) */
  setTarget(p: Part | null, pad: PadKind | null) {
    this.padKind = pad;
    if (p?.id !== this.target?.id) this.hold.release();
    this.target = p;
    this.el.classList.toggle("hidden", !p);
    if (!p?.click) return;
    const c = p.click;
    const key = (c.key ?? "E").toUpperCase();
    this.key.textContent = pad ? PAD_LABEL[pad] : key;
    this.action.textContent = c.text || "Użyj";
    this.obj.textContent = c.obj ?? "";
    this.obj.style.display = c.obj ? "" : "none";
    this.el.classList.toggle("hold", (c.hold ?? 0) > 0);
  }

  /** klawisz wciśnięty: zwraca true, gdy należał do podpowiedzi (wtedy nie przekazujemy go dalej) */
  keyDown(code: string, repeat: boolean): boolean {
    const c = this.target?.click;
    if (!c) return false;
    const want = "Key" + (c.key ?? "E").toUpperCase();
    const digit = "Digit" + (c.key ?? "");
    if (code !== want && code !== digit) return false;
    if (!repeat) this.press();
    return true;
  }
  keyUp(code: string) {
    const c = this.target?.click;
    if (!c) return;
    if (code === "Key" + (c.key ?? "E").toUpperCase() || code === "Digit" + (c.key ?? "")) this.releaseKey();
  }
  /** pad: X / □ (A / ✕ też) */
  private padWas = false;
  padDown(down: boolean) {
    if (down === this.padWas) return;
    this.padWas = down;
    if (!this.target) return void this.hold.release();
    if (down) this.press();
    else this.releaseKey();
  }

  private press() {
    const p = this.target;
    if (!p || this.hold.held) return;
    this.hold.press(performance.now());
    if ((p.click?.hold ?? 0) > 0) this.start(p.id);
  }
  private releaseKey() {
    this.hold.release();
    this.ring.style.setProperty("--p", "0");
  }

  /** co klatkę: pasek postępu, wykonanie akcji i położenie na ekranie (anchor = punkt nad klockiem w świecie) */
  tick(now: number, project: (p: V3) => [number, number] | null, anchor: V3 | null) {
    const p = this.target;
    if (!p?.click) return;
    const hold = p.click.hold ?? 0;
    this.ring.style.setProperty("--p", String(this.hold.progress(now, hold)));
    this.el.classList.toggle("holding", this.hold.held && hold > 0);
    if (this.hold.due(now, hold)) this.send(p.id);
    const s = anchor ? project(anchor) : null;
    if (s) {
      this.el.style.left = s[0] + "px";
      this.el.style.top = s[1] + "px";
      this.el.classList.remove("docked");
    } else this.el.classList.add("docked");
  }

  dispose() {
    this.el.remove();
  }
}
