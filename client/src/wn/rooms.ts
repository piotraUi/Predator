// Pokoje gry 2D Waternelo: lista, tworzenie (też prywatnych z kodem od serwera) i dołączanie.
import { wnRoomsApi, type RoomListItem } from "../api.ts";
import { session } from "../state.ts";
import { h, modal, toast } from "../ui/dom.ts";
import { icon } from "../ui/icons.ts";
import type { WnLobby } from "./net.ts";

type Go = (screen: string, params?: Record<string, unknown>) => void;

export function openWnRooms(opts: { worldId: number; go: Go; back?: { screen: string; params?: Record<string, unknown> } }) {
  const { worldId } = opts;
  const list = h("div", { class: "rooms-list" }, h("p", { class: "muted" }, "Wczytywanie pokoi…"));
  let timer = 0;
  const stop = () => clearInterval(timer);
  const play = (lobby?: WnLobby) => {
    stop();
    close();
    opts.go("wnplay", { worldId, lobby, back: opts.back });
  };
  const render = (rooms: RoomListItem[]) =>
    list.replaceChildren(
      ...(rooms.length
        ? rooms.map((r) =>
            h(
              "div",
              { class: "room-row" },
              h("div", { class: "room-main" }, h("b", null, icon(r.private ? "lock" : "globe", 14), r.name), h("span", { class: "muted small" }, `${r.players}/${r.max} graczy`)),
              r.private
                ? h("span", { class: "muted small" }, "z kodem")
                : h("button", { class: "btn small primary", "data-pad": "1", disabled: r.full, onClick: () => play({ roomId: r.roomId }) }, r.full ? "Pełny" : "Dołącz"),
            ),
          )
        : [h("p", { class: "muted" }, "Nie ma jeszcze pokoi. Utwórz pierwszy!")]),
    );
  const refresh = () => {
    if (timer && !list.isConnected) return stop();
    return wnRoomsApi.list(worldId)
      .then(render)
      .catch((e) => list.replaceChildren(h("p", { class: "form-error" }, (e as Error).message)));
  };

  const name = h("input", { class: "wn-room-name", value: `Pokój ${session.user?.username ?? "gracza"}`, maxLength: 30 }) as HTMLInputElement;
  const max = h("input", { class: "wn-room-max", type: "number", min: "2", max: "30", value: "4" }) as HTMLInputElement;
  const priv = h("input", { class: "wn-room-private", type: "checkbox" }) as HTMLInputElement;
  const create = () =>
    play({ create: { name: name.value.trim() || "Pokój", private: priv.checked, max: Math.min(30, Math.max(2, Math.round(Number(max.value) || 4))) } });
  const codeIn = h("input", { class: "wn-room-code", placeholder: "KOD", maxLength: 8, style: "text-transform:uppercase;width:7em" }) as HTMLInputElement;
  const joinCode = async () => {
    const code = codeIn.value.trim().toUpperCase();
    if (!code) return;
    try {
      const r = await wnRoomsApi.byCode(worldId, code);
      play({ roomId: r.roomId, code });
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  codeIn.addEventListener("keydown", (e) => e.key === "Enter" && void joinCode());
  // klawisze w polach nie sterują grą
  const dlg = h(
    "div",
    { class: "rooms-dlg", onKeydown: (e: Event) => e.stopPropagation() },
    list,
    h("div", { class: "prop-group" }, "Utwórz pokój"),
    h("label", { class: "field" }, h("span", null, "Nazwa"), name),
    h("div", { class: "row wrap" }, h("label", { class: "field" }, h("span", null, "Maks. graczy"), max), h("label", { class: "check" }, priv, h("span", null, "Prywatny (wejście tylko z kodem)"))),
    h("button", { class: "btn primary wn-room-create", "data-pad": "1", onClick: create }, "Utwórz pokój"),
    h("div", { class: "prop-group" }, "Masz kod pokoju?"),
    h("div", { class: "row" }, codeIn, h("button", { class: "btn wn-room-join", "data-pad": "1", onClick: () => void joinCode() }, "Dołącz kodem")),
    h("button", { class: "btn small wn-room-quick", "data-pad": "1", onClick: () => play() }, "Zwykła gra (bez pokoju)"),
  );
  const close = modal("Pokoje", dlg, [{ label: "Zamknij", onClick: () => (stop(), close()) }]);
  void refresh();
  timer = window.setInterval(refresh, 3000);
}
