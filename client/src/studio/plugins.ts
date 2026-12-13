// Pluginy Studia: wbudowane od konta Predator (np. Character Import) i własne pluginy twórców.
// Plugin społeczności to kod JavaScript uruchamiany w odizolowanej ramce (bez sieci, bez dostępu do strony);
// rozmawia z Studiem tylko przez krótką listę poleceń (obiekt `studio`), które Studio samo sprawdza.
import { api, type LibraryPlugin } from "../api.ts";
import { session } from "../state.ts";
import type { Part } from "../../../shared/types.ts";
import { ask, h, modal, toast } from "../ui/dom.ts";

/** to, co Studio pozwala zrobić pluginowi */
export interface PluginHost {
  /** zaznaczone klocki (tylko do odczytu) */
  selection(): Partial<Part>[];
  partCount(): number;
  /** dodaje klocek; zwraca false, gdy limit */
  addPart(def: Partial<Part>): boolean;
  /** otwiera import postaci (.pchar / .glb) */
  importCharacter(): Promise<void>;
  /** przed serią zmian (cofnij) i po niej */
  begin(): void;
  end(): void;
}

interface BuiltinPlugin {
  id: string;
  name: string;
  icon: string;
  description: string;
  run: (host: PluginHost) => void | Promise<void>;
}

/** pluginy od Predatora */
export const BUILTIN_PLUGINS: BuiltinPlugin[] = [
  {
    id: "character-import",
    name: "Character Import",
    icon: "🧍",
    description: "Wczytaj postać z pliku .pchar albo model 3D (.glb) i zrób z niego postać w grze.",
    run: (host) => host.importCharacter(),
  },
];

const SHAPES = new Set(["box", "sphere", "cylinder", "wedge"]);
const MAX_PLUGIN_PARTS = 300;
const RUN_LIMIT_MS = 15_000;

const num = (v: unknown, lo: number, hi: number, def: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def;
};

/** Przepuszcza tylko znane pola klocka z kodu pluginu */
function cleanPart(d: unknown): Partial<Part> | null {
  if (!d || typeof d !== "object") return null;
  const o = d as Record<string, unknown>;
  const p: Partial<Part> = {
    name: typeof o.name === "string" ? o.name.slice(0, 30) : "Klocek",
    shape: (SHAPES.has(String(o.shape)) ? o.shape : "box") as Part["shape"],
    x: num(o.x, -2000, 2000, 0),
    y: num(o.y, -200, 2000, 1),
    z: num(o.z, -2000, 2000, 0),
    sx: num(o.sx, 0.2, 200, 4),
    sy: num(o.sy, 0.2, 200, 1),
    sz: num(o.sz, 0.2, 200, 2),
  };
  if (typeof o.color === "string" && /^#[0-9a-f]{6}$/i.test(o.color)) p.color = o.color;
  if (o.transparency !== undefined) p.transparency = num(o.transparency, 0, 0.95, 0);
  if (o.collide === false) p.collide = false;
  return p;
}

const SANDBOX_HTML = `<!doctype html><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'">
<script>
(function () {
  var pending = {}, seq = 0;
  function call(method, args) {
    return new Promise(function (res, rej) {
      var id = ++seq;
      pending[id] = { res: res, rej: rej };
      parent.postMessage({ pl: 1, id: id, method: method, args: args }, "*");
    });
  }
  var studio = {
    toast: function (t) { return call("toast", [String(t)]); },
    selection: function () { return call("selection", []); },
    partCount: function () { return call("partCount", []); },
    addPart: function (d) { return call("addPart", [d]); },
  };
  window.addEventListener("message", function (e) {
    var m = e.data;
    if (!m || m.pl !== 1) return;
    if (m.reply) {
      var p = pending[m.id]; delete pending[m.id];
      if (p) m.error ? p.rej(new Error(m.error)) : p.res(m.result);
    } else if (typeof m.code === "string") {
      var fn;
      try { fn = new Function("studio", "return (async function(){" + m.code + "\\n})()"); }
      catch (err) { parent.postMessage({ pl: 1, done: true, error: String(err && err.message || err) }, "*"); return; }
      fn(studio).then(function () { parent.postMessage({ pl: 1, done: true }, "*"); },
        function (err) { parent.postMessage({ pl: 1, done: true, error: String(err && err.message || err) }, "*"); });
    }
  });
  parent.postMessage({ pl: 1, ready: true }, "*");
})();
<\/script>`;

/** Uruchamia kod pluginu w odizolowanej ramce; zwraca komunikat błędu albo null */
export function runSandboxed(code: string, host: PluginHost): Promise<string | null> {
  return new Promise((resolve) => {
    const frame = h("iframe", { sandbox: "allow-scripts", style: "display:none" }) as HTMLIFrameElement;
    frame.srcdoc = SANDBOX_HTML;
    let added = 0;
    let began = false;
    let finished = false;
    const finish = (err: string | null) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      window.removeEventListener("message", onMsg);
      frame.remove();
      if (began) host.end();
      resolve(err);
    };
    const timer = window.setTimeout(() => finish("Plugin działał za długo i został zatrzymany"), RUN_LIMIT_MS);
    const reply = (id: number, result?: unknown, error?: string) => frame.contentWindow?.postMessage({ pl: 1, reply: true, id, result, error }, "*");
    const onMsg = (e: MessageEvent) => {
      if (e.source !== frame.contentWindow) return;
      const m = e.data as { pl?: number; ready?: boolean; done?: boolean; error?: string; id?: number; method?: string; args?: unknown[] };
      if (!m || m.pl !== 1) return;
      if (m.ready) return frame.contentWindow?.postMessage({ pl: 1, code }, "*");
      if (m.done) return finish(m.error ?? null);
      const id = Number(m.id);
      try {
        const a = Array.isArray(m.args) ? m.args : [];
        switch (m.method) {
          case "toast":
            toast(String(a[0] ?? "").slice(0, 200), "info");
            return reply(id, true);
          case "selection":
            return reply(id, host.selection().slice(0, 200));
          case "partCount":
            return reply(id, host.partCount());
          case "addPart": {
            if (added >= MAX_PLUGIN_PARTS) return reply(id, undefined, `Plugin może dodać najwyżej ${MAX_PLUGIN_PARTS} klocków naraz`);
            const p = cleanPart(a[0]);
            if (!p) return reply(id, undefined, "Zły opis klocka");
            if (!began) (host.begin(), (began = true));
            const ok = host.addPart(p);
            if (ok) added++;
            return reply(id, ok);
          }
          default:
            return reply(id, undefined, "Nieznane polecenie: " + String(m.method));
        }
      } catch (err) {
        reply(id, undefined, (err as Error).message);
      }
    };
    window.addEventListener("message", onMsg);
    document.body.append(frame);
  });
}

const TEMPLATE = `// Plugin Predator: dostajesz obiekt "studio".
// studio.toast("tekst")         - komunikat na ekranie
// await studio.selection()      - zaznaczone klocki (x, y, z, sx, sy, sz, color)
// await studio.partCount()      - ile klocków jest w grze
// await studio.addPart({ shape: "box", x: 0, y: 1, z: 0, sx: 4, sy: 1, sz: 4, color: "#ff8800" })
// Przykład: schody z 8 stopni
for (let i = 0; i < 8; i++) {
  await studio.addPart({ name: "Stopień", x: 0, y: 0.5 + i, z: i * 2, sx: 6, sy: 1, sz: 2, color: "#9aa4b2" });
}
studio.toast("Gotowe: schody");
`;

/** zakładka „Pluginy” w Zestawie */
export function pluginsTab(host: PluginHost, afterClose: () => void): HTMLElement {
  const root = h("div", { class: "plg" });
  const list = h("div", { class: "plg-list" }, h("div", { class: "muted" }, "Ładowanie…"));
  let seq = 0;

  const card = (p: { icon: string; name: string; description: string; owner: string; mine?: boolean; uses?: number }, run: () => void, del?: () => void) =>
    h(
      "div",
      { class: "plg-card" },
      h("div", { class: "plg-ic" }, p.icon),
      h(
        "div",
        { class: "plg-info" },
        h("b", null, p.name),
        h("div", { class: "muted small" }, p.description || "Bez opisu"),
        h("div", { class: "tbx-owner" + (p.owner === "Predator" ? " official" : "") }, p.owner === "Predator" ? "✔ Predator" : p.owner + (p.uses ? ` · użyto ${p.uses}×` : "")),
      ),
      h(
        "div",
        { class: "plg-actions" },
        h("button", { class: "btn small primary", onClick: run }, "Uruchom"),
        del ? h("button", { class: "btn small danger", title: "Usuń z Pluginów", onClick: del }, "Usuń") : "",
      ),
    );

  const runCommunity = async (m: LibraryPlugin) => {
    if (!(await ask(`Plugin „${m.name}” napisał(a) ${m.ownerName}. Uruchomi się w Twojej grze i może dodawać klocki. Uruchomić?`, "Uruchom", "Anuluj"))) return;
    try {
      const d = await api.plugin(m.id);
      const err = await runSandboxed(d.code, host);
      toast(err ? "Plugin: " + err : `Plugin „${m.name}” zakończył pracę`, err ? "error" : "good");
      afterClose();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  const load = async () => {
    const my = ++seq;
    const cards: HTMLElement[] = BUILTIN_PLUGINS.map((b) => card({ icon: b.icon, name: b.name, description: b.description, owner: "Predator" }, () => void b.run(host)));
    list.replaceChildren(...cards, h("div", { class: "muted" }, session.user ? "Ładowanie pluginów społeczności…" : "Zaloguj się, żeby zobaczyć pluginy społeczności."));
    if (!session.user) return;
    try {
      const items = await api.plugins("", false);
      if (my !== seq) return;
      list.replaceChildren(
        ...cards,
        ...items.map((m) =>
          card(
            { icon: m.icon, name: m.name, description: m.description, owner: m.ownerName, uses: m.uses },
            () => void runCommunity(m),
            m.mine
              ? async () => {
                  if (!(await ask(`Usunąć plugin „${m.name}”?`, "Usuń", "Anuluj", true))) return;
                  await api.deletePlugin(m.id).catch(() => {});
                  load();
                }
              : undefined,
          ),
        ),
        items.length ? "" : h("div", { class: "muted" }, "Nikt jeszcze nie udostępnił pluginu. Zrób pierwszy!"),
      );
    } catch (e) {
      if (my === seq) list.replaceChildren(...cards, h("div", { class: "form-error" }, (e as Error).message));
    }
  };

  const openEditor = () => {
    if (!session.user) return toast("Udostępnianie pluginów działa po zalogowaniu", "error");
    const name = h("input", { maxLength: 40, placeholder: "Nazwa pluginu" }) as HTMLInputElement;
    const icon = h("input", { maxLength: 8, value: "🧩", style: "width:56px" }) as HTMLInputElement;
    const desc = h("input", { maxLength: 200, placeholder: "Co robi plugin?" }) as HTMLInputElement;
    const code = h("textarea", { class: "plg-code", spellcheck: "false", rows: "14" }) as HTMLTextAreaElement;
    code.value = TEMPLATE;
    const info = h("div", { class: "muted small" }, "Plugin działa w odizolowanej ramce: nie ma dostępu do internetu ani do Twojego konta.");
    const close = modal("Własny plugin", h("div", { class: "plg-editor" }, h("div", { class: "row" }, icon, name), desc, code, info), [
      {
        label: "Wypróbuj",
        onClick: async () => {
          const err = await runSandboxed(code.value, host);
          toast(err ? "Błąd: " + err : "Plugin zadziałał", err ? "error" : "good");
          afterClose();
        },
      },
      {
        label: "Udostępnij wszystkim",
        kind: "primary",
        onClick: async () => {
          if (!name.value.trim()) return toast("Podaj nazwę pluginu", "error");
          try {
            await api.sharePlugin({ name: name.value.trim(), icon: icon.value.trim() || "🧩", description: desc.value.trim(), code: code.value });
            close();
            toast("Plugin jest udostępniony", "good");
            load();
          } catch (e) {
            toast((e as Error).message, "error");
          }
        },
      },
    ]);
  };

  root.append(h("button", { class: "btn small lib-open", onClick: openEditor }, "+ Zrób własny plugin"), list);
  load();
  return root;
}
