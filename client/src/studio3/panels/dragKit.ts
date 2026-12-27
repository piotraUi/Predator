// Przeciąganie wskaźnikiem (mysz, pióro i dotyk z przytrzymaniem) - HTML5 drag&drop nie działa na telefonie.
// Jeden zestaw dla Eksploratora (zmiana rodzica) i Toolboksu (upuszczanie modeli na widok).
import { h } from "../../ui/dom.ts";

export interface DragOptions<T> {
  /** co przeciągamy po wciśnięciu na elemencie (null = nic, zwykłe kliknięcie) */
  pick(e: PointerEvent, target: HTMLElement): T | null;
  /** obrazek przy kursorze */
  ghost(payload: T): HTMLElement;
  /** kursor jest nad elementem (null poza oknem) - tu podświetlamy cel */
  over(payload: T, x: number, y: number, el: Element | null): void;
  drop(payload: T, x: number, y: number, el: Element | null): void;
  /** koniec przeciągania (po upuszczeniu albo anulowaniu): sprzątanie podświetleń */
  end(payload: T): void;
  /** pokazuje, że to było tylko kliknięcie (bez przeciągania) - opcjonalnie */
  moved?(): void;
  /** ile ms trzeba przytrzymać palec, zanim zacznie się przeciąganie (mysz: od razu po ruchu o 5 px) */
  holdMs?: number;
}

/** Podpina przeciąganie do elementu (delegacja). Zwraca funkcję odpinającą. Kliknięcie po przeciąganiu jest tłumione. */
export function enableDrag<T>(host: HTMLElement, o: DragOptions<T>): () => void {
  let suppressClick = false;
  const down = (e: PointerEvent) => {
    if (e.button !== 0 || !e.isPrimary) return;
    const target = e.target as HTMLElement;
    const payload = o.pick(e, target);
    if (payload === null) return;
    const sx = e.clientX, sy = e.clientY;
    const touch = e.pointerType === "touch";
    let active = false;
    let ghost: HTMLElement | null = null;
    let holdTimer: ReturnType<typeof setTimeout> | undefined;
    let held = !touch;
    if (touch) holdTimer = setTimeout(() => ((held = true), start(sx, sy)), o.holdMs ?? 350);
    const start = (x: number, y: number) => {
      if (active || !held) return;
      active = true;
      ghost = o.ghost(payload);
      ghost.classList.add("s3-ghost");
      document.body.append(ghost);
      place(x, y);
      document.body.classList.add("s3-dragging");
      navigator.vibrate?.(15);
    };
    const place = (x: number, y: number) => {
      if (ghost) ghost.style.transform = `translate(${x + 12}px, ${y + 12}px)`;
    };
    const elAt = (x: number, y: number) => {
      if (ghost) ghost.style.display = "none";
      const el = document.elementFromPoint(x, y);
      if (ghost) ghost.style.display = "";
      return el;
    };
    const stopScroll = (ev: TouchEvent) => {
      if (active) ev.preventDefault();
    };
    const move = (m: PointerEvent) => {
      if (!active) {
        const far = Math.hypot(m.clientX - sx, m.clientY - sy) > (touch ? 10 : 5);
        if (touch && far && !held) return cleanup(); // palec ruszył przed przytrzymaniem = przewijanie
        if (far) start(m.clientX, m.clientY);
        if (!active) return;
      }
      place(m.clientX, m.clientY);
      o.over(payload, m.clientX, m.clientY, elAt(m.clientX, m.clientY));
    };
    const finish = (u: PointerEvent, cancel: boolean) => {
      const was = active;
      if (was && !cancel) o.drop(payload, u.clientX, u.clientY, elAt(u.clientX, u.clientY));
      cleanup();
      if (was) {
        o.end(payload);
        suppressClick = true;
        setTimeout(() => (suppressClick = false), 0);
        o.moved?.();
      }
    };
    const up = (u: PointerEvent) => finish(u, false);
    const cancel = (u: PointerEvent) => finish(u, true);
    const key = (k: KeyboardEvent) => {
      if (k.key === "Escape" && active) finish(new PointerEvent("pointerup"), true);
    };
    const cleanup = () => {
      clearTimeout(holdTimer);
      ghost?.remove();
      ghost = null;
      active = false;
      document.body.classList.remove("s3-dragging");
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", cancel);
      removeEventListener("keydown", key, true);
      removeEventListener("touchmove", stopScroll);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", cancel);
    addEventListener("keydown", key, true);
    addEventListener("touchmove", stopScroll, { passive: false });
  };
  const click = (e: Event) => {
    if (suppressClick) {
      e.stopPropagation();
      e.preventDefault();
    }
  };
  host.addEventListener("pointerdown", down);
  host.addEventListener("click", click, true);
  return () => {
    host.removeEventListener("pointerdown", down);
    host.removeEventListener("click", click, true);
  };
}

/** prosty "duszek" z tekstem i ikoną do przeciągania */
export function ghostLabel(text: string, icon?: Node): HTMLElement {
  return h("div", null, icon ?? null, " ", text);
}
