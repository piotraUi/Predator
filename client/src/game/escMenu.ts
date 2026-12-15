// Menu gry pod Esc, ułożone jak w Robloxie: Osoby, Ustawienia, Galeria, Zgłoś, Pomoc,
// a na dole Opuść (L), Odrodzenie (R) i Wznów (Esc).
import { REPORT_REASONS, type Avatar } from "../../../shared/types.ts";
import { api } from "../api.ts";
import { QUALITY_LABELS, type QualityId } from "../apex/quality.ts";
import { safety } from "../safety.ts";
import { openSettings, settings, updateSettings } from "../settings.ts";
import { h, modal, toast } from "../ui/dom.ts";
import { portrait } from "../ui/headshot.ts";
import { icon, type IconName } from "../ui/icons.ts";
import { setVolume, volume } from "../volume.ts";
import type { GameConnection } from "./connection.ts";
import { openInviteFriends } from "./inviteFriends.ts";
import { openGameReport, type GamePlayer } from "./playersPanel.ts";

export interface MenuPlayer extends GamePlayer {
  avatar: Avatar;
}

export interface EscMenuHost {
  conn: GameConnection;
  offline: boolean;
  privateCode?: string;
  worldId?: number;
  me: { username: string; avatar: Avatar };
  /** pozostali gracze na serwerze */
  players: () => MenuPlayer[];
  leave: () => void;
  respawn: () => void;
  screenshot: () => void;
  /** nagrywanie ekranu gry: zwraca false, gdy ta przeglądarka nie umie */
  record: () => boolean;
  recording: () => boolean;
  /** zrzuty i filmy z tej gry */
  captures: () => { url: string; name: string; video: boolean }[];
  /** konto z cheatami: zakładka Cheaty z przyciskiem "Aktywuj cheaty" (otwiera okno executora) */
  cheats?: { activate: () => void };
  /** dodatkowe przyciski na dole zakładki Ustawienia (VR, statystyki, autorzy dźwięków) */
  extras: (HTMLElement | null)[];
}

type TabId = "people" | "settings" | "gallery" | "report" | "help" | "cheats";
const TABS: [TabId, string, IconName][] = [
  ["people", "Osoby", "users"],
  ["settings", "Ustawienia", "settings"],
  ["gallery", "Galeria", "image"],
  ["report", "Zgłoś", "flag"],
  ["help", "Pomoc", "help"],
];
/** zakładka tylko dla kont z cheatami (GutoKid, ???) */
const CHEAT_TAB: [TabId, string, IconName] = ["cheats", "Cheaty", "terminal"];

const HELP: [string, [string, string][]][] = [
  ["Sterowanie awatarem", [["Chodzenie", "W A S D / strzałki"], ["Skok", "Spacja"], ["Ragdoll (upadek)", "R"], ["Emotki", "/e dance"]]],
  ["Akcesoria", [["Wzięcie / odłożenie narzędzia", "1, 2, 3…"], ["Puste ręce", "0 / `"], ["Użycie narzędzia", "Lewy przycisk myszy"]]],
  ["Różne", [["Czat", "Enter / /"], ["Zrzut ekranu", "F2"], ["Statystyki silnika", "F3"], ["Konsola twórcy", "F9"], ["Pełny ekran", "F11"]]],
  ["Ruch kamery", [["Obrót", "Prawy przycisk myszy"], ["Zbliżenie / oddalenie", "Kółko myszy"]]],
  ["Pozycje menu", [["Menu Predatora", "Esc"], ["Opuść grę (w menu)", "L"], ["Odrodzenie (w menu)", "R"]]],
];

export function createEscMenu(host: EscMenuHost) {
  let tab: TabId = "people";
  const tabs = h("div", { class: "esc-tabs", role: "tablist" });
  const page = h("div", { class: "esc-page" });
  const close = () => el.classList.add("hidden");
  const foot = (key: string, label: string, onClick: () => void, cls = "") => h("button", { class: "esc-btn " + cls, onClick }, h("kbd", null, key), h("span", null, label));
  const panel = h(
    "div",
    { class: "esc-panel" },
    tabs,
    page,
    h(
      "div",
      { class: "esc-foot" },
      foot("L", "Opuść", () => host.leave()),
      foot("R", "Odrodzenie", () => (close(), host.respawn())),
      foot("ESC", "Wznów", close, "primary"),
    ),
  );
  // klasę "hidden" przełącza też gra (klawisz Esc, przycisk menu, pad)
  const el = h("div", { class: "game-menu esc-menu hidden" }, panel);

  // ---------- Osoby ----------
  function people() {
    const card = (p: MenuPlayer | EscMenuHost["me"], sid?: string) => {
      const blocked = !!sid && safety.isBlockedName(p.username);
      const act = (title: string, ic: IconName, fn: () => void) => h("button", { class: "esc-mini", title, onClick: fn }, icon(ic, 16));
      return h(
        "div",
        { class: "esc-card" },
        h("img", { src: portrait(p.avatar), alt: "" }),
        h("b", null, p.username),
        h(
          "div",
          { class: "esc-card-actions" },
          !sid
            ? h("span", { class: "muted small" }, "To Ty")
            : blocked
              ? h("span", { class: "muted small" }, "zablokowany")
              : [
                  act("Dodaj do znajomych", "userPlus", () => host.conn.send("befriend", { sid })),
                  act("Zablokuj", "ban", () => (host.conn.send("block", { sid }), setTimeout(render, 400))),
                  act("Zgłoś", "flag", () => (close(), openGameReport(host.conn, { sid, username: p.username }))),
                ],
        ),
      );
    };
    return [
      host.offline
        ? null
        : h("button", { class: "esc-wide", onClick: () => (close(), openInviteFriends(host.privateCode)) }, icon("userPlus", 20), "Dołącz lub zaproś"),
      h("h4", null, "Na tym serwerze"),
      h("div", { class: "esc-grid" }, card(host.me), host.players().map((p) => card(p, p.sid))),
    ];
  }

  // ---------- Ustawienia ----------
  const row = (label: string, hint: string, control: HTMLElement) => h("div", { class: "esc-row" }, h("div", null, h("span", null, label), hint ? h("small", null, hint) : null), control);
  /** przełącznik jak w Robloxie: strzałka, wartość, strzałka */
  function stepper<T>(values: [T, string][], current: T, onPick: (v: T) => void) {
    let i = Math.max(0, values.findIndex(([v]) => v === current));
    const text = h("span", null, values[i][1]);
    const go = (d: number) => {
      i = (i + d + values.length) % values.length;
      text.textContent = values[i][1];
      onPick(values[i][0]);
    };
    return h("div", { class: "esc-stepper" }, h("button", { title: "Poprzednie", onClick: () => go(-1) }, "‹"), text, h("button", { title: "Następne", onClick: () => go(1) }, "›"));
  }
  /** dziesięć klocków z minusem i plusem (głośność, czułość) */
  function bars(value: number, onPick: (v: number) => void) {
    let at = Math.round(value);
    const list = h("div", { class: "esc-bars" });
    const draw = () => list.replaceChildren(...Array.from({ length: 10 }, (_, i) => h("button", { class: i < at ? "on" : "", "aria-label": String(i + 1), onClick: () => set(i + 1) })));
    const set = (v: number) => {
      at = Math.max(0, Math.min(10, v));
      draw();
      onPick(at);
    };
    draw();
    return h("div", { class: "esc-level" }, h("button", { class: "esc-round", title: "Mniej", onClick: () => set(at - 1) }, "−"), list, h("button", { class: "esc-round", title: "Więcej", onClick: () => set(at + 1) }, "+"));
  }
  const onOff: [boolean, string][] = [[false, "Wył."], [true, "Wł."]];
  function settingsPage() {
    return [
      h("h3", null, "Dźwięk"),
      row("Głośność", "", bars(volume * 10, (v) => setVolume(v / 10))),
      h("h3", null, "Kamera"),
      row("Czułość kamery", "", bars(settings.sensitivity * 5, (v) => updateSettings({ sensitivity: Math.max(1, v) / 5 }))),
      row("Odwrócona oś Y", "", stepper(onOff, settings.invertY, (v) => updateSettings({ invertY: v }))),
      h("h3", null, "Grafika"),
      row("Poziom grafiki", "Automatyczny sam obniża jakość, gdy gra zwalnia.", stepper(Object.entries(QUALITY_LABELS) as [QualityId, string][], settings.quality, (v) => updateSettings({ quality: v }))),
      row("Poświata (bloom)", "", stepper(onOff, settings.apexBloom, (v) => updateSettings({ apexBloom: v }))),
      row(
        "Pełny ekran",
        "",
        stepper(onOff, !!document.fullscreenElement, (v) => void (v ? document.documentElement.requestFullscreen() : document.exitFullscreen()).catch(() => toast("Nie udało się przełączyć pełnego ekranu", "error"))),
      ),
      h("div", { class: "esc-extras" }, h("button", { class: "btn", onClick: () => openSettings() }, "Więcej ustawień"), host.extras),
    ];
  }

  // ---------- Galeria ----------
  function gallery() {
    const list = host.captures();
    return [
      h(
        "div",
        { class: "esc-box esc-capture" },
        h("div", null, h("h4", null, "Zdjęcia i filmy"), h("small", null, "Nagrywanie zamyka menu. Zatrzymasz je przyciskiem na górze ekranu.")),
        h("button", { class: "btn", onClick: () => (close(), host.screenshot()) }, "Zrób zdjęcie"),
        h("button", { class: "btn", disabled: host.recording(), onClick: () => (host.record() ? close() : toast("Ta przeglądarka nie umie nagrywać ekranu", "error")) }, host.recording() ? "Nagrywam…" : "Nagraj film"),
      ),
      list.length
        ? h(
            "div",
            { class: "esc-grid wide" },
            list.map((c) =>
              h("div", { class: "esc-card" }, c.video ? h("video", { src: c.url, controls: true, muted: true }) : h("img", { src: c.url, alt: c.name }), h("a", { class: "btn small", href: c.url, download: c.name }, "Pobierz")),
            ),
          )
        : h("p", { class: "esc-empty" }, "Na razie niczego tutaj nie ma. Zrób zdjęcie albo nagraj film, a potem pobierz je stąd."),
    ];
  }

  // ---------- Zgłoś ----------
  function reportWorld() {
    const reason = h("select", null, h("option", { value: "" }, "— wybierz powód —"), REPORT_REASONS.map((r) => h("option", { value: r }, r)));
    const text = h("textarea", { rows: 3, maxLength: 300, placeholder: "Co jest nie tak? (nieobowiązkowe)" });
    const done = modal("Zgłoś grę", h("div", { class: "form" }, h("label", null, "Powód", reason), h("label", null, "Opis", text)), [
      { label: "Anuluj", onClick: () => done() },
      {
        label: "Wyślij zgłoszenie",
        kind: "danger",
        onClick: async () => {
          if (!reason.value) return toast("Wybierz powód", "error");
          try {
            await api.report("world", host.worldId!, reason.value, text.value);
            toast("Dziękujemy! Administrator sprawdzi zgłoszenie.", "good");
            done();
          } catch (e) {
            toast((e as Error).message, "error");
          }
        },
      },
    ]);
  }
  /** zgłoszenie osoby (albo jej wiadomości): najpierw wybór, kogo */
  function pickPlayer() {
    const list = host.players();
    if (!list.length) return toast("Jesteś tu sam(a) - nie ma kogo zgłosić", "info");
    page.replaceChildren(
      h("h4", null, "Kogo chcesz zgłosić?"),
      ...list.map((p) => h("button", { class: "esc-choice", onClick: () => (close(), openGameReport(host.conn, p)) }, h("img", { src: portrait(p.avatar), alt: "" }), h("b", null, p.username))),
    );
  }
  function report() {
    const choice = (ic: IconName, title: string, sub: string, onClick: () => void) =>
      h("button", { class: "esc-choice", onClick }, icon(ic, 26), h("div", null, h("b", null, title), h("small", null, sub)), h("span", { class: "esc-arrow" }, "›"));
    return [
      h("h4", null, "Co chcesz zgłosić?"),
      host.offline ? h("p", { class: "esc-empty" }, "W grze bez serwera nie ma czego zgłaszać.") : null,
      host.offline ? null : choice("chat", "Czat tekstowy", "Wiadomości z czatu tej gry", pickPlayer),
      host.offline ? null : choice("users", "Osobę grającą", "Nazwę, awatar albo zachowanie tej osoby", pickPlayer),
      host.offline || host.worldId === undefined ? null : choice("gamepad", "Grę lub projekt", "Rzeczy, dźwięki albo całą grę", reportWorld),
    ];
  }

  // ---------- Pomoc ----------
  const help = () => [
    h(
      "div",
      { class: "esc-help" },
      HELP.map(([title, rows]) => h("section", null, h("h4", null, title), rows.map(([k, v]) => h("div", null, h("b", null, k), h("span", null, v))))),
    ),
  ];

  // ---------- Cheaty (tylko GutoKid i ???) ----------
  const cheatsPage = () => [
    h(
      "div",
      { class: "esc-help" },
      h("section", null, h("h4", null, "Cheaty"), h("div", null, h("span", null, "Okno z przyciskami: latanie, szybkość, skok, ESP, zmiana nieba ze zdjęcia, muzyka i teleport. Działa tylko na Twoim ekranie."))),
      h("button", { class: "btn primary", onClick: () => (close(), host.cheats?.activate()) }, "Aktywuj cheaty"),
    ),
  ];

  const PAGES: Record<TabId, () => (HTMLElement | null)[]> = { people, settings: settingsPage, gallery, report, help, cheats: cheatsPage };
  const allTabs = () => (host.cheats ? [...TABS, CHEAT_TAB] : TABS);
  function render() {
    tabs.replaceChildren(
      ...allTabs().map(([id, name, ic]) => h("button", { role: "tab", class: id === tab ? "active" : "", "aria-selected": String(id === tab), onClick: () => ((tab = id), render()) }, icon(ic, 20), h("span", null, name))),
    );
    page.replaceChildren(...PAGES[tab]().filter((x): x is HTMLElement => !!x));
    page.scrollTop = 0;
  }

  // świeża zawartość przy każdym otwarciu (nowi gracze, nowe zdjęcia)
  let open = false;
  new MutationObserver(() => {
    const now = !el.classList.contains("hidden");
    if (now && !open) {
      if (document.pointerLockElement) document.exitPointerLock();
      render();
    }
    open = now;
  }).observe(el, { attributes: true, attributeFilter: ["class"] });

  return {
    el,
    /** klawisze działające tylko przy otwartym menu; true = zużyty */
    key(e: KeyboardEvent) {
      if (el.classList.contains("hidden")) return false;
      if (e.code === "KeyL") host.leave();
      else if (e.code === "KeyR") (close(), host.respawn());
      else if (e.key === "Escape") close();
      else return false;
      e.preventDefault();
      return true;
    },
  };
}
