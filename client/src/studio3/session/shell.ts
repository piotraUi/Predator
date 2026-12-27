// Powłoka na telefonie i padzie: duże przyciski szybkiego dostępu na telefonie, polecenia przypisane do przycisków pada (ActionDef.pad).
// Kursor sterowany gałką i klawiatura ekranowa to ui/padUi.ts (działa na każdym ekranie Studia).
import { Gamepads, type PadButton } from "../../engine/gamepad.ts";
import { h } from "../../ui/dom.ts";
import type { StudioContext } from "../context.ts";

/** "LB+X" -> { mods: ["lb"], key: "x" }; kilka kombinacji po przecinku */
export function parsePad(spec: string | undefined): { mods: PadButton[]; key: PadButton }[] {
  if (!spec) return [];
  return spec
    .split(",")
    .map((s) => s.trim().toLowerCase().split("+").filter(Boolean))
    .filter((p) => p.length)
    .map((p) => ({ mods: p.slice(0, -1) as PadButton[], key: p[p.length - 1] as PadButton }));
}

/**
 * Które polecenie wywołać po zdarzeniu pada. Przyciski A, B, X, LT, RT i krzyżak są zajęte przez kursor (klik, prawy klik, menu),
 * więc samodzielnie działają tylko Y, Start, Back oraz LB / RB (te dwa dopiero po puszczeniu, jeśli nie posłużyły jako modyfikator).
 */
export function padAction(actions: { id: string; pad?: string }[], ev: { pressed: PadButton; held: readonly PadButton[] }): string | undefined {
  const held: PadButton[] = ev.held.filter((b) => b === "lb" || b === "rb");
  for (const a of actions)
    for (const c of parsePad(a.pad)) {
      if (c.key !== ev.pressed) continue;
      if (c.mods.length === held.filter((m) => m !== ev.pressed).length && c.mods.every((m) => held.includes(m))) return a.id;
    }
  return undefined;
}

const SOLO_OK = new Set<PadButton>(["y", "start", "back"]);

export function startPadActions(ctx: StudioContext): () => void {
  if (typeof navigator === "undefined" || !navigator.getGamepads) return () => {};
  const pads = new Gamepads(undefined, true);
  let raf = 0;
  const heldMod = new Set<PadButton>();
  let usedAsModifier = false;
  const tick = () => {
    raf = requestAnimationFrame(tick);
    const s = pads.poll();
    if (!s.connected) return;
    const list = ctx.actions.all().filter((a) => a.pad);
    for (const b of ["lb", "rb"] as const satisfies readonly PadButton[]) {
      if (s.pressed[b]) {
        heldMod.add(b);
        usedAsModifier = false;
      }
      if (!s.down[b] && heldMod.has(b)) {
        heldMod.delete(b);
        // LB / RB puszczone bez użycia jako modyfikator = samodzielne polecenie (cofnij / ponów)
        if (!usedAsModifier) {
          const id = padAction(list, { pressed: b, held: [] });
          if (id) void ctx.run(id);
        }
      }
    }
    for (const b of ["y", "start", "back", "x", "a", "b"] as const) {
      if (!s.pressed[b]) continue;
      const held: PadButton[] = [...heldMod];
      if (held.length) usedAsModifier = true;
      else if (!SOLO_OK.has(b)) continue;
      const id = padAction(list, { pressed: b, held });
      if (id) void ctx.run(id);
    }
  };
  raf = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(raf);
}

/** Telefon: pływający pasek szybkich przycisków nad widokiem (Graj, cofnij, ponów, zapisz) - bez klawiatury i myszy */
export function mountPhoneBar(ctx: StudioContext): () => void {
  const btn = (label: string, action: string, title: string) => h("button", { class: "s3-fab", title, onClick: () => void ctx.run(action) }, label);
  const bar = h("div", { class: "s3-fabs hidden" }, btn("▶", "play.play", "Graj"), btn("↶", "edit.undo", "Cofnij"), btn("↷", "edit.redo", "Ponów"), btn("💾", "file.save", "Zapisz"), btn("✦", "ai.open", "Asystent AI"));
  document.body.append(bar);
  const sync = () => {
    document.body.classList.toggle("s3-phone", ctx.env.phone);
    bar.classList.toggle("hidden", !ctx.env.phone || (ctx.service("playtest")?.state ?? "idle") !== "idle");
  };
  sync();
  const offs = [ctx.bus.on("env", sync), ctx.bus.on("layout", sync), ctx.bus.on("play", sync)];
  return () => {
    offs.forEach((o) => o());
    bar.remove();
    document.body.classList.remove("s3-phone");
  };
}
