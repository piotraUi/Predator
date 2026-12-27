// Współpraca na żywo w Studiu 3D v2: pokój "studio" na serwerze (ten sam co w starym Studiu), wiadomości "inst" ze zmianami drzewa,
// obecność współtwórców (kolory, kursory = kamery, zaznaczenia). Rysowanie kulek w widoku należy do pakietu 2 - dostaje dane przez usługę "collab".
import { Client, type Room } from "colyseus.js";
import { getToken, wsUrl } from "../../api.ts";
import type { StudioContext } from "../context.ts";
import { InstBridge } from "./bridge.ts";

export interface CollabEditor {
  sid: string;
  userId: number;
  username: string;
  color: string;
}
export interface RemoteCursor extends CollabEditor {
  /** gdzie jest kamera współtwórcy i na co patrzy (null = jeszcze brak) */
  eye: [number, number, number] | null;
  target: [number, number, number] | null;
  /** jego zaznaczenie */
  selection: string[];
}

/** Usługa dla widoku i paneli: kto edytuje grę i co zaznaczył */
export interface CollabService {
  readonly connected: boolean;
  me(): string;
  remotes(): readonly RemoteCursor[];
  /** kolor współtwórcy, który zaznaczył ten obiekt (do ramki w widoku i znacznika w Eksploratorze) */
  selectedBy(id: string): RemoteCursor[];
}

declare module "../services.ts" {
  interface StudioServices {
    collab?: CollabService;
  }
}
declare module "../bus.ts" {
  interface StudioEvents {
    "collab:presence": { editors: readonly RemoteCursor[]; connected: boolean };
  }
}

export function startCollab(ctx: StudioContext, worldId: number): { dispose(): void } {
  let room: Room | null = null;
  let bridge: InstBridge | null = null;
  let me = "";
  let disposed = false;
  let connected = false;
  let tries = 0;
  const remotes = new Map<string, RemoteCursor>();
  const timers: number[] = [];
  const emit = () => ctx.bus.emit("collab:presence", { editors: [...remotes.values()], connected });

  const service: CollabService = {
    get connected() {
      return connected;
    },
    me: () => me,
    remotes: () => [...remotes.values()],
    selectedBy: (id) => [...remotes.values()].filter((r) => r.selection.includes(id)),
  };
  const offService = ctx.provide("collab", service);

  async function connect() {
    try {
      const r = await new Client(wsUrl()).joinOrCreate("studio", { worldId, token: getToken() });
      if (disposed) return void r.leave();
      room = r;
      tries = 0;
      bridge?.dispose();
      const b = (bridge = new InstBridge(ctx.tree, { send: (t, p) => room?.send(t, p), onConflict: (t) => ctx.notify(t, "error") }));
      for (const t of ["inst:sync", "inst", "inst:conflict"]) r.onMessage(t, (m) => b.receive(t, m));
      r.onMessage("state", (m: { you: string; editors: CollabEditor[] }) => {
        me = m.you;
        remotes.clear();
        for (const e of m.editors) if (e.sid !== me) remotes.set(e.sid, { ...e, eye: null, target: null, selection: [] });
        connected = true;
        // pełna synchronizacja: serwer trzyma aktualne drzewo gry
        const wasDirty = ctx.doc.dirty;
        b.hello();
        // po synchronizacji drzewo równa się stanowi serwera - jeśli nie mieliśmy własnych zmian, nie ma czego zapisywać
        const off = ctx.bus.on("tree:batch", (e) => {
          if (e.origin === "remote" && !wasDirty) queueMicrotask(() => ctx.doc.markClean());
        });
        setTimeout(off, 3000);
        emit();
      });
      r.onMessage("joined", (e: CollabEditor) => {
        remotes.set(e.sid, { ...e, eye: null, target: null, selection: [] });
        ctx.output.log("info", `${e.username} dołączył(a) do edycji`);
        emit();
      });
      r.onMessage("left", (sid: string) => {
        const e = remotes.get(sid);
        if (e) ctx.output.log("info", `${e.username} wyszedł(wyszła) z edycji`);
        remotes.delete(sid);
        emit();
      });
      r.onMessage("cursor", (m: { sid: string; p: [number, number, number]; t: [number, number, number]; sel: string | null }) => {
        const e = remotes.get(m.sid);
        if (!e) return;
        e.eye = m.p;
        e.target = m.t;
        if (m.sel && !e.selection.includes(m.sel)) e.selection = [m.sel];
      });
      r.onMessage("sel", (m: { sid: string; ids: string[] }) => {
        const e = remotes.get(m.sid);
        if (!e) return;
        e.selection = Array.isArray(m.ids) ? m.ids.slice(0, 60) : [];
        emit();
      });
      r.onLeave(() => {
        connected = false;
        bridge?.dispose();
        bridge = null;
        remotes.clear();
        emit();
        if (disposed) return;
        // krótka przerwa łączności: próbujemy wrócić (pełna synchronizacja po powrocie)
        if (tries++ < 5) {
          ctx.notify("Utracono połączenie ze współpracą - łączę ponownie…", "error");
          timers.push(window.setTimeout(() => void connect(), 2000 * tries));
        } else ctx.notify("Współpraca wyłączona (brak połączenia). Zapisz grę i otwórz Studio ponownie.", "error");
      });
    } catch (e) {
      ctx.output.log("warn", "Współpraca niedostępna: " + (e as Error).message);
    }
  }
  void connect();

  // moja kamera i zaznaczenie dla innych
  timers.push(
    window.setInterval(() => {
      const v = ctx.service("viewport");
      if (!room || !connected || !v?.ready) return;
      const c = v.getCamera();
      room.send("cursor", { p: c.eye, t: c.target, sel: ctx.selection.primary?.id.slice(0, 40) ?? null });
    }, 150),
  );
  const offSel = ctx.bus.on("selection", ({ ids }) => {
    if (room && connected) room.send("sel", { ids: ids.slice(0, 60) });
  });

  return {
    dispose() {
      disposed = true;
      timers.forEach((t) => (clearTimeout(t), clearInterval(t)));
      offSel();
      offService();
      bridge?.dispose();
      void room?.leave();
    },
  };
}
