// Wtyczki Studia 3D v2: uruchamianie w odizolowanej ramce (bez sieci i dostępu do strony) + okno „Wtyczki”.
import { InstError } from "../../../../shared/inst/index.ts";
import { api, type LibraryPlugin } from "../../api.ts";
import { session } from "../../state.ts";
import { ask, h, modal, toast } from "../../ui/dom.ts";
import type { StudioContext } from "../context.ts";
import { EXAMPLE_PLUGIN, MAX_PLUGIN_MS, PluginSession } from "./pluginApi.ts";

const SANDBOX_HTML = `<!doctype html><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'">
<script>
(function () {
  var pending = {}, seq = 0;
  function call(method, args) {
    return new Promise(function (res, rej) {
      var id = ++seq;
      pending[id] = { res: res, rej: rej };
      parent.postMessage({ pl: 2, id: id, method: method, args: args }, "*");
    });
  }
  var studio = {};
  ["selection","find","create","set","move","destroy","begin","end","log","toast","partCount","addPart"].forEach(function (m) {
    studio[m] = function () { return call(m, Array.prototype.slice.call(arguments)); };
  });
  window.addEventListener("message", function (e) {
    var m = e.data;
    if (!m || m.pl !== 2) return;
    if (m.reply) {
      var p = pending[m.id]; delete pending[m.id];
      if (p) m.error ? p.rej(new Error(m.error)) : p.res(m.result);
    } else if (typeof m.code === "string") {
      var fn;
      try { fn = new Function("studio", "return (async function(){" + m.code + "\\n})()"); }
      catch (err) { parent.postMessage({ pl: 2, done: true, error: String(err && err.message || err) }, "*"); return; }
      fn(studio).then(function () { parent.postMessage({ pl: 2, done: true }, "*"); },
        function (err) { parent.postMessage({ pl: 2, done: true, error: String(err && err.message || err) }, "*"); });
    }
  });
  parent.postMessage({ pl: 2, ready: true }, "*");
})();
<\/script>`;

/** Uruchamia kod wtyczki; zwraca komunikat błędu albo null */
export function runPlugin(ctx: StudioContext, code: string): Promise<string | null> {
  return new Promise((resolve) => {
    const frame = h("iframe", { sandbox: "allow-scripts", style: "display:none" }) as HTMLIFrameElement;
    frame.srcdoc = SANDBOX_HTML;
    const run = new PluginSession({
      tree: ctx.tree,
      selection: () => [...ctx.selection.list],
      log: (t) => ctx.output.log("script", t, "wtyczka"),
      toast: (t) => ctx.notify(t),
    });
    let finished = false;
    const finish = (err: string | null) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      removeEventListener("message", onMsg);
      frame.remove();
      run.finish();
      resolve(err);
    };
    const timer = window.setTimeout(() => finish("Wtyczka działała za długo i została zatrzymana"), MAX_PLUGIN_MS);
    const reply = (id: number, result?: unknown, error?: string) => frame.contentWindow?.postMessage({ pl: 2, reply: true, id, result, error }, "*");
    const onMsg = (e: MessageEvent) => {
      if (e.source !== frame.contentWindow) return;
      const m = e.data as { pl?: number; ready?: boolean; done?: boolean; error?: string; id?: number; method?: string; args?: unknown[] };
      if (!m || m.pl !== 2) return;
      if (m.ready) return frame.contentWindow?.postMessage({ pl: 2, code }, "*");
      if (m.done) return finish(m.error ?? null);
      try {
        reply(Number(m.id), run.call(String(m.method), Array.isArray(m.args) ? m.args : []));
      } catch (err) {
        reply(Number(m.id), undefined, err instanceof InstError ? err.message : (err as Error).message);
      }
    };
    addEventListener("message", onMsg);
    document.body.append(frame);
  });
}

export function openPluginsDialog(ctx: StudioContext): void {
  const list = h("div", { class: "plg-list" });
  const card = (icon: string, name: string, desc: string, owner: string, onRun: () => void) =>
    h("div", { class: "plg-card" }, h("div", { class: "plg-ic" }, icon), h("div", { class: "plg-info" }, h("b", null, name), h("div", { class: "muted small" }, desc || "Bez opisu"), h("div", { class: "muted small" }, owner)), h("div", { class: "plg-actions" }, h("button", { class: "btn small primary", onClick: onRun }, "Uruchom")));
  const exec = async (code: string, name: string) => {
    const err = await runPlugin(ctx, code);
    ctx.notify(err ? `Wtyczka „${name}”: ${err}` : `Wtyczka „${name}” zakończyła pracę`, err ? "error" : "good");
  };
  const render = (community: LibraryPlugin[] = [], msg = "") => {
    list.replaceChildren(
      card(EXAMPLE_PLUGIN.icon, EXAMPLE_PLUGIN.name, EXAMPLE_PLUGIN.description, "✔ Predator (przykład)", () => void exec(EXAMPLE_PLUGIN.code, EXAMPLE_PLUGIN.name)),
      ...community.map((m) =>
        card(m.icon, m.name, m.description, m.ownerName, async () => {
          if (!(await ask(`Wtyczkę „${m.name}” napisał(a) ${m.ownerName}. Uruchomi się w Twojej grze i może zmieniać drzewo obiektów (cofniesz to Ctrl+Z). Uruchomić?`, "Uruchom", "Anuluj"))) return;
          try {
            await exec((await api.plugin(m.id)).code, m.name);
          } catch (e) {
            ctx.notify((e as Error).message, "error");
          }
        }),
      ),
      msg ? h("div", { class: "muted" }, msg) : "",
    );
  };
  render([], session.user ? "Ładowanie wtyczek społeczności…" : "Zaloguj się, żeby zobaczyć wtyczki społeczności.");
  if (session.user) api.plugins("", false).then((items) => render(items, items.length ? "" : "Nikt jeszcze nie udostępnił wtyczki."), (e) => render([], (e as Error).message));
  const editor = () => {
    const code = h("textarea", { class: "plg-code", spellcheck: "false", rows: "14", style: "width:100%;font-family:monospace" }) as HTMLTextAreaElement;
    code.value = EXAMPLE_PLUGIN.code;
    const name = h("input", { maxLength: 40, placeholder: "Nazwa wtyczki" }) as HTMLInputElement;
    const close = modal("Własna wtyczka", h("div", { class: "plg-editor" }, name, code, h("div", { class: "muted small" }, "Wtyczka działa w odizolowanej ramce: bez internetu i bez dostępu do konta. Zmienia grę tylko przez obiekt „studio”.")), [
      { label: "Wypróbuj", onClick: () => void exec(code.value, name.value || "własna") },
      {
        label: "Udostępnij wszystkim",
        kind: "primary",
        onClick: async () => {
          if (!session.user) return toast("Udostępnianie wtyczek działa po zalogowaniu", "error");
          if (!name.value.trim()) return toast("Podaj nazwę wtyczki", "error");
          try {
            await api.sharePlugin({ name: name.value.trim(), icon: "🧩", description: "Wtyczka Studia 3D", code: code.value });
            close();
            toast("Wtyczka jest udostępniona", "good");
          } catch (e) {
            toast((e as Error).message, "error");
          }
        },
      },
    ]);
  };
  modal("Wtyczki", h("div", { class: "plg" }, h("button", { class: "btn small", onClick: editor }, "+ Napisz własną wtyczkę"), list), []);
}
