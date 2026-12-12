// Studio bez serwera: nowa gra, otwarcie pliku .pgame albo szablon.
import { HTML_STARTER } from "../../../shared/htmlGame.ts";
import { demoBlocks } from "../../../shared/demos/blocks.ts";
import { GAME_EXT, parseGameFile, type GameMeta } from "../../../shared/gamefile.ts";
import type { WorldData } from "../../../shared/types.ts";
import { emptyWorld } from "../../../shared/world.ts";
import { demoArena } from "../../../shared/demos/arena.ts";
import { demoObby } from "../../../shared/demos/obby.ts";
import { demoCity } from "../../../shared/demos/city.ts";
import { demoHardObby } from "../../../shared/demos/hardObby.ts";
import { demoHideSeek, demoRace, demoTower, demoTycoon } from "../../../shared/demos/minigames.ts";
import { emptyWorld2D } from "../../../shared/world2d.ts";
import { pickFile } from "../files.ts";
import { session } from "../state.ts";
import { h, logo, toast } from "./dom.ts";
import { icon, type IconName } from "./icons.ts";

type Go = (screen: string, params?: Record<string, unknown>) => void;

const TEMPLATES: { icon: IconName; name: string; description: string; make: () => WorldData }[] = [
  { icon: "rect", name: "Pusta gra", description: "Podłoże i spawn - zacznij od zera", make: emptyWorld },
  { icon: "gamepad", name: "Gra 2D", description: "Platformówka: gracz, ziemia, monety, kolce", make: () => ({ ...emptyWorld(), parts: [], mode: "2d", world2d: emptyWorld2D() }) },
  { icon: "globe", name: "Gra HTML", description: "Własna strona z grą w ramce (HTML, CSS, JS) - to nie jest gra Predatora", make: () => ({ ...emptyWorld(), parts: [], mode: "html", html: HTML_STARTER }) },
  { icon: "pickaxe", name: "Świat z bloków", description: "Jak Minecraft: kopanie, crafting, noc z potworami", make: () => demoBlocks(Math.floor(Math.random() * 1_000_000)) },
  { icon: "city", name: "Predator City", description: "Miasto do spotkań z ludźmi, prace, kawiarnia, disco", make: demoCity },
  { icon: "sword", name: "Arena", description: "Rundy walki w koloseum: serie, wzgórze, kładki", make: demoArena },
  { icon: "fire", name: "Tor przeszkód", description: "6 etapów nad lawą, monety i sklep ulepszeń", make: demoObby },
  { icon: "counter", name: "Pizzeria Tycoon", description: "Zarabiaj i rozbudowuj pizzerię", make: demoTycoon },
  { icon: "eyeOff", name: "Chowany", description: "Jeden szuka, reszta się chowa", make: demoHideSeek },
  { icon: "car", name: "Wyścigi", description: "Tor z turbo, skocznią i metą", make: demoRace },
  { icon: "layers", name: "Wieża Piekieł", description: "Wespnij się na szczyt, zanim minie czas", make: demoTower },
  { icon: "fire", name: "Hard Obby", description: "Bardzo trudny tor przeszkód: 9 etapów, checkpointy i rekordy", make: demoHardObby },
];

export function offlineScreen(root: HTMLElement, _p: unknown, go: Go) {
  const open = (meta: GameMeta, data: WorldData, extra: Record<string, unknown> = {}) =>
    go("studio", { file: { meta, data, ...extra } });

  const openFile = async () => {
    const f = await pickFile([GAME_EXT], "Gra Predator");
    if (!f) return;
    try {
      const { data, ...meta } = parseGameFile(f.text);
      open(meta, data, { path: f.path, fileName: f.name });
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  const el = h(
    "div",
    { class: "auth" },
    h(
      "div",
      { class: "offline-box" },
      h("div", { class: "logo" }, logo(true)),
      h(
        "p",
        { class: "muted center" },
        "Tryb bez serwera: budujesz i testujesz grę na tym urządzeniu i zapisujesz ją do pliku ",
        h("b", null, GAME_EXT),
        ". Multiplayer, publikowanie i monety działają dopiero po połączeniu z serwerem.",
      ),
      h("button", { class: "btn primary big", onClick: openFile }, icon("folder", 18), "Otwórz plik " + GAME_EXT),
      h("h3", null, "Nowa gra"),
      h(
        "div",
        { class: "templates-grid" },
        TEMPLATES.map((t) =>
          h(
            "button",
            {
              class: "template",
              onClick: () => open({ name: t.name === "Pusta gra" ? "Moja gra" : t.name === "Gra 2D" ? "Moja gra 2D" : t.name, description: t.description, maxPlayers: 30 }, t.make()),
            },
            h("span", { class: "template-icon" }, icon(t.icon, 22)),
            h("b", null, t.name),
            h("span", { class: "muted" }, t.description),
          ),
        ),
      ),
      h(
        "button",
        { class: "link", onClick: () => go(session.user ? "home" : "auth") },
        icon("back", 16),
        session.user ? "Wróć do menu" : "Zaloguj się na serwer",
      ),
    ),
  );
  root.append(el);
  return () => el.remove();
}
