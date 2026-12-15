// Apex: moderator w wielkiej walce (server/src/bigBattle.ts, shared/sim/bigBattle.ts). Włącza się tylko wiadomością
// "battle" od serwera - czyli wyłącznie u moderatora, który sam kliknął "Dołącz" w zaproszeniu:
//  - Ban Hammer w ręce, latanie (spacja w górę, kucanie w dół - jak latanie w Cheatach),
//  - lewy przycisk myszy (krótkie kliknięcie) = uderzenie młotem, prawy (krótkie kliknięcie) = kopnięcie;
//    przeciągnięcie prawym dalej obraca kamerę; na telefonie przyciski 🔨 i 🦶,
//  - przytrzymanie przez bota ("pin"): postać leży, nie może się ruszać, a gracz klika jak najszybciej (pasek postępu);
//    serwer i tak uwalnia po kilku sekundach.
// Do tego duże napisy na środku ekranu (AnimeFx "banner") u wszystkich graczy.
import type { CheatState } from "../game/cheats.ts";
import { h, toast } from "../ui/dom.ts";

export interface BattleRoom {
  send(type: string, msg?: unknown): void;
  onMessage(type: string, cb: (m: never) => void): unknown;
}

export interface BattleHost {
  room: BattleRoom;
  wrap: HTMLElement;
  canvas: HTMLCanvasElement;
  cheat: CheatState;
  /** przedmiot z walki w ręce własnej postaci (null = puste ręce) */
  setTool(id: string | null): void;
  /** ciało gracza (przy przytrzymaniu spada na ziemię) */
  body(): { vy: number };
  touch: boolean;
}

/** krótkie kliknięcie (nie przeciągnięcie kamery): najwyżej tyle pikseli i milisekund */
export const CLICK = { px: 6, ms: 350 };
/** czy wciśnięcie i puszczenie przycisku to kliknięcie */
export const isClick = (dx: number, dy: number, ms: number) => Math.hypot(dx, dy) <= CLICK.px && ms <= CLICK.ms;

export function setupBattleMode(host: BattleHost) {
  const { room, wrap, canvas, cheat } = host;
  let active = false;
  let pinned = false;
  let saved: Pick<CheatState, "fly" | "speed" | "jump"> | null = null;
  let lastHit = 0;
  const cleanups: (() => void)[] = [];

  const hud = h("div", { class: "battle-hud hidden" }, "🔨 Wielka walka: lewy przycisk - młot · prawy - kopnięcie · spacja - w górę");
  const btns = h(
    "div",
    { class: "battle-btns hidden" },
    h("button", { title: "Młot", onPointerdown: (e: PointerEvent) => (e.preventDefault(), hit("hammer")) }, "🔨"),
    h("button", { title: "Kopnięcie", onPointerdown: (e: PointerEvent) => (e.preventDefault(), hit("kick")) }, "🦶"),
  );
  const pinTitle = h("div", { class: "battle-pin-title" });
  const pinFill = h("div", { class: "battle-pin-fill" });
  const pinTime = h("div", { class: "muted small" });
  const pinBtn = h("button", { class: "btn primary battle-pin-btn" }, "UWOLNIJ SIĘ! 💪") as HTMLButtonElement;
  const pinBox = h(
    "div",
    { class: "battle-pin hidden" },
    h("div", { class: "battle-pin-box" }, pinTitle, h("div", null, "Klikaj jak najszybciej (albo spacja), żeby się wyrwać!"), h("div", { class: "battle-pin-bar" }, pinFill), pinTime, pinBtn),
  );
  wrap.append(hud, btns, pinBox);
  cleanups.push(() => (hud.remove(), btns.remove(), pinBox.remove()));

  const hit = (kind: "hammer" | "kick") => {
    const now = performance.now();
    if (!active || pinned || now - lastHit < 300) return;
    lastHit = now;
    room.send("bhit", { kind });
  };

  // ---------- przytrzymanie ----------
  let pinN = 0, pinNeed = 1, pinUntil = 0;
  const drawPin = () => {
    pinFill.style.width = `${Math.min(100, (pinN / Math.max(1, pinNeed)) * 100).toFixed(0)}%`;
    pinTime.textContent = `${Math.max(0, Math.ceil((pinUntil - performance.now()) / 1000))} s`;
  };
  const mash = () => {
    if (!pinned) return;
    pinN = Math.min(pinNeed, pinN + 1);
    drawPin();
    room.send("mash");
  };
  pinBtn.addEventListener("pointerdown", (e) => (e.preventDefault(), mash()));
  const pinTimer = window.setInterval(() => pinned && drawPin(), 250);
  cleanups.push(() => clearInterval(pinTimer));

  const setPinned = (on: boolean) => {
    pinned = on;
    pinBox.classList.toggle("hidden", !on);
    if (on) {
      // leży na podłodze: bez ruchu, skoku i latania - spada na ziemię
      cheat.fly = false;
      cheat.speed = 0;
      cheat.jump = 0;
      const b = host.body();
      b.vy = Math.min(b.vy, -25);
    } else if (active) {
      cheat.fly = true;
      cheat.speed = saved?.speed ?? 1;
      cheat.jump = saved?.jump ?? 1;
    } else if (saved) Object.assign(cheat, saved);
  };

  room.onMessage("pin", ((m: { on?: boolean; by?: string; n?: number; need?: number; secs?: number; freed?: boolean }) => {
    if (m.on) {
      if (!pinned) {
        pinTitle.textContent = `😆 ${String(m.by ?? "Bot").slice(0, 20)} cię trzyma!`;
        pinUntil = performance.now() + Math.max(0, Math.min(10, Number(m.secs) || 5)) * 1000;
        pinN = 0;
      }
      pinNeed = Math.max(1, Number(m.need) || 1);
      pinN = Math.max(pinN, Number(m.n) || 0);
      setPinned(true);
      drawPin();
    } else {
      if (pinned && m.freed) toast("💪 Uwolniony! Oddaj mu!", "good");
      setPinned(false);
    }
  }) as (m: never) => void);

  // ---------- tryb walki ----------
  room.onMessage("battle", ((m: { on?: boolean; tool?: string | null }) => {
    if (m.on && !active) {
      active = true;
      saved = { fly: cheat.fly, speed: cheat.speed, jump: cheat.jump };
      cheat.fly = true;
      host.setTool(typeof m.tool === "string" ? m.tool : null);
      hud.classList.remove("hidden");
      btns.classList.toggle("hidden", !host.touch);
      toast("🛡 Jesteś w walce! Lewy przycisk - młot, prawy - kopnięcie, spacja - w górę", "good");
    } else if (!m.on && active) {
      active = false;
      setPinned(false);
      if (saved) Object.assign(cheat, saved);
      saved = null;
      host.setTool(null);
      hud.classList.add("hidden");
      btns.classList.add("hidden");
    }
  }) as (m: never) => void);

  // ---------- myszka: krótkie kliknięcia (przeciąganie dalej obraca kamerę) ----------
  let down: { b: number; x: number; y: number; t: number } | null = null;
  const onDown = (e: PointerEvent) => {
    if (pinned) {
      if (e.button === 0) mash();
      return;
    }
    down = { b: e.button, x: e.clientX, y: e.clientY, t: performance.now() };
  };
  const onUp = (e: PointerEvent) => {
    const d = down;
    down = null;
    if (!active || pinned || !d || d.b !== e.button || !isClick(e.clientX - d.x, e.clientY - d.y, performance.now() - d.t)) return;
    if (e.button === 0) hit("hammer");
    else if (e.button === 2) hit("kick");
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.repeat) return;
    if (pinned && (e.code === "Space" || e.code === "Enter")) {
      e.preventDefault();
      mash();
    } else if (active && e.code === "KeyF") hit("kick");
  };
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointerup", onUp);
  window.addEventListener("keydown", onKey, true);
  cleanups.push(() => {
    canvas.removeEventListener("pointerdown", onDown);
    canvas.removeEventListener("pointerup", onUp);
    window.removeEventListener("keydown", onKey, true);
  });

  // ---------- duży napis (u wszystkich) ----------
  const banner = (text: string, secs: number, color?: string) => {
    const el = h("div", { class: "battle-banner" }, text);
    if (color && /^#[0-9a-fA-F]{6}$/.test(color)) el.style.color = color;
    wrap.append(el);
    requestAnimationFrame(() => el.classList.add("show"));
    setTimeout(() => {
      el.classList.remove("show");
      setTimeout(() => el.remove(), 400);
    }, secs * 1000);
  };

  return {
    /** moderator lata w walce (postać ma animację lotu) */
    flying: () => active && !pinned,
    pinned: () => pinned,
    active: () => active,
    banner,
    dispose() {
      if (saved) Object.assign(cheat, saved);
      for (const c of cleanups) c();
    },
  };
}
