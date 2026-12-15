// Wyskakujące powiadomienia (na każdym ekranie, także w grze): znajomy online, znajomy gra w…, zaproszenie.
import { api, type LiveEvent } from "../api.ts";
import { settings } from "../settings.ts";
import { session } from "../state.ts";
import { h, toast } from "./dom.ts";
import { icon } from "./icons.ts";

type Go = (screen: string, params?: Record<string, unknown>) => void;

let box: HTMLElement | null = null;
const MAX_CARDS = 3;

function container() {
  if (!box || !box.isConnected) {
    box = h("div", { class: "live-notes" });
    document.body.append(box);
  }
  return box;
}

/**
 * Zaproszenie moderatora do wielkiej walki (od Predatora): okno z wyborem - "Dołącz" (zagrasz sam: Ban Hammer, kopnięcie,
 * latanie) albo "Nie teraz" (walkę dokończy bot). Bez kliknięcia "Dołącz" nic się nie dzieje; po ok. 30 s okno znika.
 */
function showBattle(ev: Extract<LiveEvent, { kind: "battle" }>, go: Go) {
  const left = () => Math.max(0, Math.ceil((ev.expires - ev.at) / 1000 - (performance.now() - shownAt) / 1000));
  const shownAt = performance.now();
  const timer = h("span", { class: "live-battle-time" }, `${left()} s`);
  const close = () => {
    clearInterval(tick);
    card.classList.remove("show");
    setTimeout(() => card.remove(), 350);
  };
  const answer = (join: boolean) => async () => {
    for (const b of card.querySelectorAll("button")) (b as HTMLButtonElement).disabled = true;
    try {
      const r = await api.battleAnswer(ev.inviteId, join);
      close();
      if (!join) return;
      if (r.here) toast("🔨 Masz Ban Hammer! Lewy przycisk - młot, prawy - kopnięcie, spacja - w górę", "good");
      else go("play", { worldId: r.worldId ?? ev.worldId, roomId: r.roomId ?? ev.roomId, back: { screen: "home" } });
    } catch (e) {
      close();
      toast((e as Error).message || "Nie udało się", "error");
    }
  };
  const card: HTMLElement = h(
    "div",
    { class: "live-note battle" },
    h("div", { class: "live-note-ic" }, "🛡"),
    h(
      "div",
      { class: "live-note-text" },
      h("span", null, h("b", null, ev.from), " zaprasza cię do ", h("b", null, "wielkiej walki"), " w ", h("b", null, ev.worldName), "!"),
      h("div", { class: "muted small" }, "Zagrasz sam (Ban Hammer, kopnięcie, latanie) czy zostawisz walkę botowi? ", timer),
      h(
        "div",
        { class: "row", style: "gap:6px;margin-top:6px" },
        h("button", { class: "btn small green", onClick: answer(true) }, "Dołącz"),
        h("button", { class: "btn small", onClick: answer(false) }, "Nie teraz"),
      ),
    ),
  );
  const tick = window.setInterval(() => {
    timer.textContent = `${left()} s`;
    if (left() <= 0) close();
  }, 1000);
  const c = container();
  c.append(card);
  while (c.children.length > MAX_CARDS) c.firstElementChild?.remove();
  requestAnimationFrame(() => card.classList.add("show"));
}

function show(ev: LiveEvent, go: Go) {
  if (ev.kind === "battle") return showBattle(ev, go);
  // w trakcie gry w ten sam świat nie proponujemy "dołącz"
  const here = document.body.dataset.screen === "play";
  const join = (roomId: string, worldId: number, privateCode?: string) => () => {
    card.remove();
    go("play", { worldId, roomId, ...(privateCode ? { privateCode } : {}), back: { screen: "home" } });
  };
  const text =
    ev.kind === "online"
      ? h("span", null, h("b", null, ev.from), " jest teraz online")
      : ev.kind === "playing"
        ? h("span", null, h("b", null, ev.from), " gra w ", h("b", null, ev.worldName))
        : h("span", null, h("b", null, ev.from), " zaprasza cię do gry ", h("b", null, ev.worldName));
  const mark = icon(ev.kind === "online" ? "user" : ev.kind === "playing" ? "gamepad" : "mail", 20);
  const card: HTMLElement = h(
    "div",
    { class: "live-note " + ev.kind },
    h("div", { class: "live-note-ic" }, mark),
    h("div", { class: "live-note-text" }, text),
    ev.kind !== "online"
      ? h("button", { class: "btn small green", onClick: join(ev.roomId, ev.worldId, ev.kind === "invite" ? ev.privateCode : undefined) }, here ? "Przejdź" : "Dołącz")
      : null,
    h("button", { class: "icon-btn", title: "Zamknij", onClick: () => card.remove() }, icon("close", 16)),
  );
  const c = container();
  // zaproszenie od tej osoby zastępuje kartę "gra w…"
  if (ev.kind === "invite") c.querySelector(`.live-note.playing[data-from="${ev.fromId}"]`)?.remove();
  card.dataset.from = String(ev.fromId);
  c.append(card);
  while (c.children.length > MAX_CARDS) c.firstElementChild?.remove();
  requestAnimationFrame(() => card.classList.add("show"));
  setTimeout(() => {
    card.classList.remove("show");
    setTimeout(() => card.remove(), 350);
  }, ev.kind === "invite" ? 30_000 : 9_000);
}

/** co kilka sekund pyta serwer o nowe zdarzenia (gdy ktoś jest zalogowany i okno jest widoczne) */
export function startLiveNotifications(go: Go) {
  let busy = false;
  const poll = async () => {
    if (busy || !session.user || document.hidden) return;
    busy = true;
    try {
      for (const ev of await api.live()) {
        if (ev.kind === "online" && !settings.notifyOnline) continue;
        if (ev.kind === "playing" && !settings.notifyPlaying) continue;
        show(ev, go);
      }
    } catch {
      /* brak sieci - następnym razem */
    } finally {
      busy = false;
    }
  };
  setInterval(poll, 6000);
  setTimeout(poll, 1500);
}
