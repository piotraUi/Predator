// Połączenie gry 2D Waternelo z pokojem serwera (WnRoom): most między odtwarzaczem w ramce (wiadomości net-in / net-out)
// a Colyseus, plus panel graczy i czatu nad grą. Szczegóły protokołu: docs/engine2d-net.md.
import { Client, type Room } from "colyseus.js";
import { getToken, wsUrl } from "../api.ts";
import { session } from "../state.ts";
import { showBadge, type BadgeMsg } from "../ui/badgePopup.ts";
import { h, toast } from "../ui/dom.ts";
import { icon } from "../ui/icons.ts";
import type { WnFrame } from "./frame.ts";

/** jak wejść do gry: nowy pokój, istniejący pokój albo (bez tego) zwykłe "Graj" */
export interface WnLobby {
  create?: { name: string; private: boolean; max: number };
  roomId?: string;
  code?: string;
}

interface RoomInfo {
  name: string;
  code: string;
  max: number;
  private: boolean;
  lobby: boolean;
  host: number;
}

export interface WnNet {
  /** przycisk do paska (liczba graczy) i panel nad grą */
  button: HTMLElement;
  panel: HTMLElement;
  leave(): void;
}

interface Hello {
  me: { id: number; name: string };
  coins: number;
  players: { id: number; name: string; state: unknown }[];
  room?: RoomInfo;
  resync?: boolean;
}

export function connectWnNet(frame: WnFrame, worldId: number, onDisconnect: () => void, lobby?: WnLobby): WnNet {
  let info: RoomInfo | null = null;
  const players = new Map<number, string>();
  let me = 0;
  let room: Room | null = null;
  let closed = false;
  const toGame = (m: Record<string, unknown>) => frame.send("net-in", JSON.stringify(m));

  const count = h("span", null, "1");
  const button = h("button", { class: "hud-btn wn-net-btn", title: "Gracze i czat", onClick: () => panel.classList.toggle("open") }, icon("users", 18), count);
  const list = h("div", { class: "wn-net-list" });
  const log = h("div", { class: "wn-net-log" });
  const input = h("input", { class: "wn-net-input", placeholder: "Napisz do graczy…", maxLength: 200 }) as HTMLInputElement;
  input.addEventListener("keydown", (e) => {
    e.stopPropagation(); // klawisze czatu nie sterują grą
    if (e.key === "Enter" && input.value.trim()) {
      room?.send("chat", input.value);
      input.value = "";
    }
  });
  const roomLine = h("div", { class: "wn-net-room hidden" });
  const panel = h("div", { class: "wn-net-panel" }, roomLine, h("div", { class: "wn-net-title" }, "Gracze"), list, h("div", { class: "wn-net-title" }, "Czat"), log, input);
  const render = () => {
    count.textContent = String(players.size);
    roomLine.classList.toggle("hidden", !info?.lobby);
    if (info?.lobby) {
      roomLine.replaceChildren(
        h("b", null, info.name),
        h("span", { class: "muted small" }, ` ${players.size}/${info.max}`),
        ...(info.code ? [h("div", { class: "wn-net-code" }, "Kod pokoju: ", h("b", null, info.code))] : []),
      );
    }
    const iAmHost = !!info?.lobby && info.host === me;
    list.replaceChildren(
      ...[...players].map(([id, name]) =>
        h(
          "div",
          { class: "wn-net-player" + (id === me ? " me" : "") },
          h("span", null, (info?.lobby && info.host === id ? "👑 " : "") + name + (id === me ? " (ty)" : "")),
          iAmHost && id !== me ? h("button", { class: "btn small wn-net-kick", title: "Wyrzuć z pokoju", onClick: () => room?.send("kick", { id }) }, "Wyrzuć") : null,
        ),
      ),
    );
  };
  const say = (from: string, text: string, system = false) => {
    log.append(h("div", { class: "wn-net-line" + (system ? " system" : "") }, from ? h("b", null, from + ": ") : null, text));
    while (log.children.length > 60) log.firstElementChild?.remove();
    log.scrollTop = log.scrollHeight;
  };

  // gra -> serwer
  const offOut = frame.on("net-out", (payload) => {
    if (!room) return;
    try {
      const m = JSON.parse(payload) as { k?: string; name?: unknown; data?: unknown; state?: unknown };
      if (m.k === "msg" && typeof m.name === "string") room.send("msg", { name: m.name, data: m.data ?? null });
      else if (m.k === "state") room.send("state", m.state);
    } catch {
      /* uszkodzona wiadomość z gry */
    }
  });

  const client = new Client(wsUrl());
  let kicked = false;
  const join = () => {
    const token = getToken();
    if (lobby?.create && !lobby.roomId) return client.create("wnlobby", { worldId, token, lobby: lobby.create });
    if (lobby?.roomId) return client.joinById(lobby.roomId, { token, code: lobby.code });
    return client.joinOrCreate("wn", { worldId, token });
  };
  const gone = () => {
    room = null;
    toGame({ k: "disconnected" });
    toast("Rozłączono z serwerem gry", "error");
    onDisconnect();
  };
  /** zerwane połączenie: serwer trzyma miejsce przez 30 s - wracamy do tej samej gry */
  const reconnect = async (token: string) => {
    toast("Połączenie zerwane - łączę ponownie…", "info");
    room = null;
    for (const wait of [500, 1000, 2000, 3000, 4000, 5000, 5000, 5000]) {
      await new Promise((r) => setTimeout(r, wait));
      if (closed) return;
      try {
        const r = await client.reconnect(token);
        if (closed) return void r.leave();
        attach(r);
        toast("Połączono ponownie", "info");
        return;
      } catch {
        /* jeszcze nie - próbujemy dalej */
      }
    }
    if (!closed) gone();
  };
  const attach = (r: Room) => {
      room = r;
      // identyfikator pokoju: przyda się, gdy ktoś chce wejść drugi raz (np. po wygaśnięciu miejsca)
      if (lobby) lobby = { ...lobby, roomId: r.roomId };
      r.onMessage("room", (m: { room: RoomInfo }) => {
        info = m.room;
        if (lobby && info.code) lobby = { ...lobby, code: info.code };
        render();
        toGame({ k: "room", room: m.room });
      });
      r.onMessage("correct", (m: Record<string, unknown>) => toGame({ ...m, k: "correct" }));
      r.onMessage("hello", (m: Hello) => {
        me = m.me.id;
        info = m.room ?? null;
        if (lobby && info?.code) lobby = { ...lobby, code: info.code };
        players.clear();
        players.set(m.me.id, m.me.name);
        for (const p of m.players) players.set(p.id, p.name);
        render();
        toGame({ k: "hello", ...m });
        if (session.user) session.set({ ...session.user, coins: m.coins });
      });
      r.onMessage("join", (m: { id: number; name: string }) => {
        players.set(m.id, m.name);
        render();
        say("", `${m.name} dołączył(a)`, true);
        toGame({ k: "join", id: m.id, name: m.name });
      });
      r.onMessage("leave", (m: { id: number }) => {
        say("", `${players.get(m.id) ?? "Gracz"} wyszedł(-ła)`, true);
        players.delete(m.id);
        render();
        toGame({ k: "leave", id: m.id });
      });
      r.onMessage("state", (m: { id: number; state: unknown }) => toGame({ k: "state", id: m.id, state: m.state }));
      r.onMessage("msg", (m: { name: string; data: unknown }) => toGame({ k: "msg", name: m.name, data: m.data }));
      r.onMessage("chat", (m: { from: string; text: string; system?: boolean }) => say(m.from, m.text, !!m.system));
      r.onMessage("coins", (m: { coins: number; added: number; capped?: boolean }) => {
        if (session.user) session.set({ ...session.user, coins: m.coins });
        if (m.capped) toast("Dzienny limit monet z tej gry został osiągnięty", "info");
      });
      r.onMessage("badge", (b: BadgeMsg) => {
        showBadge(b);
        if (session.user && typeof b.coins === "number") session.set({ ...session.user, coins: b.coins });
      });
      r.onMessage("kicked", (m: { reason?: string }) => {
        kicked = true;
        toast("Wyrzucono cię z gry" + (m.reason ? ": " + m.reason : ""), "error");
      });
      r.onLeave((code) => {
        if (closed) return;
        if (kicked || code === 4000 || code === 1000) return gone();
        void reconnect(r.reconnectionToken);
      });
  };
  join()
    .then((r) => {
      if (closed) return void r.leave();
      attach(r);
    })
    .catch((e: Error) => {
      if (closed) return;
      toast("Nie udało się dołączyć do gry wieloosobowej: " + e.message, "error");
    });

  return {
    button,
    panel,
    leave() {
      closed = true;
      offOut();
      void room?.leave();
    },
  };
}
