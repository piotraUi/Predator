// Używanie trzymanego narzędzia myszką i palcem (wspólne dla Apexa i Babylona).
// Mysz: lewy przycisk działa od razu po wciśnięciu, a trzymany powtarza użycie po każdym odnowieniu -
// także gdy prawy przycisk właśnie obraca kamerę.
// Dotyk: krótkie tapnięcie = jedno użycie, przytrzymanie w miejscu = powtarzanie; przesunięcie palca to kamera.

const MOVE_PX = 8;
const TAP_MS = 400;
const HOLD_MS = 300;
/** najkrótszy odstęp powtórek (dla narzędzi bez czasu odnowienia) */
const REPEAT_MS = 150;

export interface ToolHoldHost {
  /** czy gracz trzyma jakieś narzędzie */
  holding(): boolean;
  /** użycie w punkt płótna (px CSS); bez współrzędnych = środek ekranu. Samo pilnuje czasu odnowienia. */
  use(x?: number, y?: number): void;
  /** w pierwszej osobie celujemy zawsze w kropkę na środku */
  firstPerson(): boolean;
}

type Touch = { x: number; y: number; sx: number; sy: number; t: number; moved: boolean; used: boolean };

export function toolHold(canvas: HTMLElement, host: ToolHoldHost, now: () => number = () => performance.now()) {
  let mouse: { x: number; y: number } | null = null;
  const touches = new Map<number, Touch>();
  const buttons = new Set<number>(); // przycisk akcji na ekranie dotykowym
  let last = 0;

  const fire = (p?: { x: number; y: number }) => {
    if (!host.holding()) return;
    last = now();
    if (!p || host.firstPerson()) return host.use();
    const r = canvas.getBoundingClientRect();
    host.use(p.x - r.left, p.y - r.top);
  };

  const onPointer = (e: PointerEvent) => {
    if (e.pointerType === "mouse") {
      // drugi przycisk wciśnięty w trakcie trzymania pierwszego przychodzi jako "pointermove", nie "pointerdown"
      const left = e.type !== "pointercancel" && (e.buttons & 1) !== 0;
      if (!left) mouse = null;
      else if (mouse) mouse = { x: e.clientX, y: e.clientY };
      else if (e.button === 0) {
        mouse = { x: e.clientX, y: e.clientY };
        fire(mouse);
      }
      return;
    }
    if (e.type === "pointerdown") {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: now(), moved: false, used: false });
      return;
    }
    const t = touches.get(e.pointerId);
    if (!t) return;
    t.x = e.clientX;
    t.y = e.clientY;
    if (Math.hypot(t.x - t.sx, t.y - t.sy) > MOVE_PX) t.moved = true;
    if (e.type === "pointermove") return;
    touches.delete(e.pointerId);
    if (e.type === "pointerup" && !t.moved && !t.used && now() - t.t < TAP_MS) fire(t);
  };

  const release = (e?: Event) => {
    const id = (e as PointerEvent | undefined)?.pointerId;
    if (id === undefined) {
      mouse = null;
      touches.clear();
      buttons.clear();
      return;
    }
    if ((e as PointerEvent).pointerType === "mouse") mouse = null;
    buttons.delete(id);
  };

  const types = ["pointerdown", "pointermove", "pointerup", "pointercancel"] as const;
  for (const type of types) canvas.addEventListener(type, onPointer);
  // puszczenie poza grą albo przełączenie okna
  window.addEventListener("pointerup", release);
  window.addEventListener("pointercancel", release);
  window.addEventListener("blur", release);

  return {
    /** przycisk akcji (telefon): działa od razu, trzymany powtarza */
    button(el: HTMLElement) {
      el.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        // bez przechwycenia puszczenie palca obok przycisku i tak trafia do okna
        buttons.add(e.pointerId);
        fire();
      });
    },
    /** co klatkę: powtarza użycie, dopóki przycisk jest trzymany */
    tick() {
      const t = now();
      if (t - last < REPEAT_MS) return;
      if (buttons.size) return fire();
      if (mouse) return fire(mouse);
      for (const touch of touches.values())
        if (!touch.moved && t - touch.t >= HOLD_MS) {
          touch.used = true;
          return fire(touch);
        }
    },
    dispose() {
      for (const type of types) canvas.removeEventListener(type, onPointer);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
      window.removeEventListener("blur", release);
    },
  };
}
