// Studio gier 2D silnika Waternelo: edytor (WebAssembly, engine2d/) działa w ramce na całym ekranie Studia,
// a Predator zajmuje się resztą: wczytaniem i zapisem projektu na serwerze (to samo API, uprawnienia i współtwórcy
// co dla innych gier), autozapisem, ustawieniami gry, miniaturką, publikacją i moderacją.
import { onServerBreak } from "../ui/downScreen.ts";
import { MAX_PLAYERS_LIMIT } from "../../../shared/types.ts";
import type { WorldData, WorldInfo } from "../../../shared/types.ts";
import { MAX_WN_PACK_CHARS } from "../../../shared/wnGame.ts";
import { api } from "../api.ts";
import { session } from "../state.ts";
import { docTab, themeButton, useStudioTheme } from "../studioTheme.ts";
import { genreSelect } from "../studio/productEditor.ts";
import { toThumbnail } from "../studio/thumbnail.ts";
import { pickDataUrl } from "../files.ts";
import { wnFrame, type WnFrame } from "../wn/frame.ts";
import { registerWnMcp } from "../studio/mcpBridge.ts";
import { ask, h, logo, modal, toast } from "../ui/dom.ts";

type Go = (screen: string, params?: Record<string, unknown>) => void;

export function studioWnScreen(root: HTMLElement, params: { worldId?: number; loaded?: { info: WorldInfo; data: WorldData } }, go: Go) {
  const loading = h("div", { class: "loading" }, h("div", { class: "spinner" }), "Wczytywanie edytora 2D…");
  root.append(loading);
  let disposed = false;
  const cleanups: (() => void)[] = [];
  const exitScreen = () => go("home", { tab: "create" });
  const worldId = params.worldId!;

  (params.loaded ? Promise.resolve(params.loaded) : api.getWorld(worldId))
    .then(({ info, data }) => {
      if (!disposed) start(info, data);
    })
    .catch((e: Error) => {
      toast(e.message, "error");
      exitScreen();
    });

  function start(info: WorldInfo, data: WorldData) {
    loading.remove();
    data.mode = "wn";
    const meta = { name: info.name, description: info.description, maxPlayers: info.maxPlayers };
    const owner = info.ownerId === session.user?.id;
    let published = info.published;
    let pack = data.wn?.pack ?? "";
    let dirty = false;
    let saving = false;
    let thumb: string | undefined;
    let thumbPreview: string | undefined;
    let autosaveTimer = 0;

    const el = h("div", { class: "studio wn-studio" });
    root.append(el);
    cleanups.push(() => el.remove());
    const frame: WnFrame = wnFrame("editor", "Edytor gry 2D");
    cleanups.push(() => frame.destroy());

    // ---------- zapis ----------
    const status = h("span", { class: "wn-status muted small" }, "");
    const setStatus = (t: string) => (status.textContent = t);
    const markDirty = () => {
      dirty = true;
      saveBtn.classList.add("unsaved");
      doc.update();
    };
    async function save(quiet = false): Promise<boolean> {
      if (saving) return false;
      saving = true;
      setStatus("Zapisywanie…");
      try {
        const latest = await frame.getPack();
        if (latest.length > MAX_WN_PACK_CHARS) throw new Error("Gra jest za duża (najwyżej ok. 12 MB). Usuń część obrazów lub dźwięków.");
        const res = await api.saveWorld(worldId, { ...meta, published, data: { ...data, wn: { pack: latest } }, ...(thumb ? { thumbnail: thumb } : {}) });
        pack = latest;
        thumb = undefined;
        dirty = false;
        saveBtn.classList.remove("unsaved");
        doc.update();
        if (res.moderation) toast(res.moderation);
        published = res.published;
        setStatus("Zapisano na serwerze " + new Date().toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" }));
        if (!quiet) toast("Zapisano na serwerze ✔", "good");
        return true;
      } catch (e) {
        setStatus("Nie zapisano!");
        toast((e as Error).message, "error");
        return false;
      } finally {
        saving = false;
      }
    }
    cleanups.push(onServerBreak(async () => !dirty || (await save(true))));
    // autozapis: edytor zgłasza zmiany, zapisujemy po chwili ciszy i co jakiś czas
    const scheduleSave = () => {
      markDirty();
      clearTimeout(autosaveTimer);
      autosaveTimer = window.setTimeout(() => dirty && void save(true), 4000);
    };
    cleanups.push(() => clearTimeout(autosaveTimer));
    cleanups.push(frame.on("changed", scheduleSave));
    cleanups.push(frame.on("save-now", () => (markDirty(), void save(true))));
    cleanups.push(frame.on("dirty", (d) => d === "1" && markDirty()));
    cleanups.push(frame.on("error", (t) => toast("Edytor 2D: " + t, "error")));
    const interval = window.setInterval(() => dirty && !saving && void save(true), 30_000);
    cleanups.push(() => clearInterval(interval));

    async function confirmLeave() {
      if (!dirty) return true;
      if (await ask("Zapisać zmiany?", "Zapisz", "Nie zapisuj")) return save(true);
      return true;
    }
    const leave = async () => {
      if (await confirmLeave()) exitScreen();
    };

    async function test() {
      if (!(await save(true))) return;
      go("wnplay", { offline: { name: meta.name, pack, maxPlayers: meta.maxPlayers, worldId }, back: { screen: "studio", params: { worldId } } });
    }

    // ---------- ustawienia gry ----------
    function openGameSettings() {
      const name = h("input", { value: meta.name, maxLength: 40 });
      const desc = h("textarea", { value: meta.description, maxLength: 500, rows: 3 });
      const genre = genreSelect(data.genre);
      const pub = h("input", { type: "checkbox", checked: published, disabled: !owner });
      const preview = h("img", { alt: "", src: thumbPreview ?? `/api/worlds/${worldId}/thumbnail?v=${Date.now()}` }) as HTMLImageElement;
      preview.onerror = () => (preview.style.visibility = "hidden");
      preview.onload = () => (preview.style.visibility = "visible");
      const pickThumb = async () => {
        const f = await pickDataUrl([".png", ".jpg", ".jpeg", ".webp"]);
        if (!f) return;
        try {
          thumb = await toThumbnail(f.dataUrl);
          thumbPreview = thumb;
          preview.src = thumb;
          preview.style.visibility = "visible";
        } catch (e) {
          toast((e as Error).message, "error");
        }
      };
      const close = modal(
        "Ustawienia gry 2D",
        h(
          "div",
          { class: "form" },
          h("label", null, "Nazwa", name),
          h("label", null, "Opis", desc),
          h("label", null, "Kategoria", genre),
          h("div", { class: "prop" }, h("span", null, "Miniaturka (obrazek na karcie gry)"), h("div", { class: "html-thumb-pick" }, preview, h("button", { type: "button", class: "btn small", onClick: pickThumb }, "🖼 Wybierz obrazek"))),
          owner
            ? h("label", { class: "check" }, pub, h("span", null, "Opublikowana - inni mogą w nią grać"))
            : h("p", { class: "muted", style: "font-size:13px;margin:0" }, "Publikować może tylko twórca gry."),
          h("p", { class: "muted small", style: "margin:0" }, "🛡️ Moderacja AI sprawdza opublikowane gry: napisy, obrazy i dźwięki. Gra z problemem jest ukrywana, a ty dostajesz powiadomienie z powodem."),
        ),
        [
          { label: "Anuluj", onClick: () => close() },
          {
            label: "Zapisz",
            kind: "primary",
            onClick: async () => {
              meta.name = name.value.trim().slice(0, 40) || meta.name;
              meta.description = desc.value.slice(0, 500);
              meta.maxPlayers = Math.min(MAX_PLAYERS_LIMIT, Math.max(1, meta.maxPlayers || 30));
              if (genre.value) data.genre = genre.value;
              else delete data.genre;
              if (owner) published = pub.checked;
              close();
              markDirty();
              if (await save(true)) toast("Zapisano ustawienia", "good");
            },
          },
        ],
      );
    }

    // ---------- pasek narzędzi ----------
    const saveBtn = h("button", { class: "tb-btn", onClick: () => void save(), title: "Zapisz na serwerze (Ctrl+S)" }, "💾", h("span", null, "Zapisz"));
    const toolbar = h(
      "div",
      { class: "studio-toolbar" },
      logo(true, "tb-logo"),
      h("button", { class: "tb-btn", onClick: () => void leave() }, "←", h("span", null, "Wyjdź")),
      saveBtn,
      h("button", { class: "tb-btn play", onClick: () => void test(), title: "Zagraj tak jak gracz (pełny ekran)" }, "▶", h("span", null, "Testuj")),
      h("span", { class: "tb-mode on", title: "Gra na serwerze" }, "☁ serwer"),
      h("span", { class: "html-tag", title: "Gra 2D silnika Waternelo" }, "🌊 Silnik 2D"),
      status,
      h("div", { class: "tb-sep" }),
      h("button", { class: "tb-btn", onClick: openGameSettings, title: "Nazwa, opis, miniaturka, publikacja" }, "⚙", h("span", null, "Gra")),
      themeButton(),
    );
    const doc = docTab(() => meta.name, () => dirty, () => void leave());
    cleanups.push(useStudioTheme());
    el.append(toolbar, doc.el, h("div", { class: "wn-editor" }, frame.el));

    // asystent AI / MCP (aplikacja na komputer): narzędzia wn_* pracują na tym projekcie
    cleanups.push(
      registerWnMcp(
        {
          getPack: () => frame.getPack(),
          setPack: async (next) => {
            frame.send("open", next);
            markDirty();
            await new Promise((r) => setTimeout(r, 400));
            await save(true);
          },
        },
        meta.name,
      ),
    );

    // pierwszy projekt albo istniejący: edytor zgłasza "ready", wtedy wysyłamy paczkę
    frame.once("ready", 60_000).then(
      () => {
        if (pack) frame.send("open", pack);
        else frame.send("new", meta.name);
      },
      () => toast("Edytor 2D nie wystartował. Odśwież stronę.", "error"),
    );

    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "s") (e.preventDefault(), void save());
    };
    window.addEventListener("keydown", onKey);
    cleanups.push(() => window.removeEventListener("keydown", onKey));
    // zamknięcie karty z niezapisanymi zmianami
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", beforeUnload);
    cleanups.push(() => window.removeEventListener("beforeunload", beforeUnload));
  }

  return () => {
    disposed = true;
    cleanups.forEach((f) => f());
    loading.remove();
  };
}
