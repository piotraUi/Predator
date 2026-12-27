// Moduł "scripting" - pakiet 5: skrypty jako obiekty, edytor skryptów, okno Wyjście, pasek poleceń i usługa `scripts`.
import { h } from "../../ui/dom.ts";
import type { Register } from "../modules.ts";
import type { InstanceTree } from "../../../../shared/inst/index.ts";
import { createScriptEditor, type EditorHandle } from "./editorView.ts";
import { checkSource } from "./check.ts";
import { StudioConsole } from "./console.ts";
import { ALL_LEVELS, countByLevel, filterLines, LEVEL_LABELS, lineTarget, type OutLevel } from "./outputModel.ts";
import "./scripting.css";

export const register: Register = (ctx) => {
  let editor: EditorHandle | null = null;
  let con: StudioConsole | null = null;
  let pendingReq: { id: string; line?: number } | null = null;
  const getConsole = () => (con ??= new StudioConsole(ctx.tree as InstanceTree, (lv, t, s, l) => ctx.output.log(lv, t, s, l)));

  // ---------- edytor ----------
  ctx.panels.register({
    id: "scripts",
    title: "Skrypty",
    defaultDock: "center",
    order: 2,
    create: (host) => {
      editor = createScriptEditor(host);
      if (pendingReq) editor.tabs.openScript(pendingReq.id, pendingReq.line), editor.reveal();
      pendingReq = null;
      return editor;
    },
  });

  // ---------- Wyjście ----------
  ctx.panels.register({
    id: "output",
    title: "Wyjście",
    defaultDock: "bottom",
    order: 1,
    phone: "output",
    create: (host) => {
      const levels = new Set<OutLevel>(ALL_LEVELS);
      let text = "";
      let stick = true;
      const bar = h("div", { class: "so-bar" });
      const list = h("div", { class: "so-list", role: "log" });
      const search = h("input", { type: "text", placeholder: "Filtruj…", "aria-label": "Filtruj wyjście", spellcheck: false }) as HTMLInputElement;
      host.el.append(h("div", { class: "so-wrap" }, bar, list));
      const draw = () => {
        const counts = countByLevel(ctx.output.lines);
        bar.replaceChildren(
          ...ALL_LEVELS.map((lv) =>
            h("button", { class: levels.has(lv) ? "on" : "", title: LEVEL_LABELS[lv], onClick: () => { levels.has(lv) ? levels.delete(lv) : levels.add(lv); draw(); } }, `${LEVEL_LABELS[lv]} ${counts[lv]}`),
          ),
          search,
          h("button", { class: "on", onClick: () => ctx.output.clear() }, "Wyczyść"),
        );
        const rows = filterLines(ctx.output.lines, { levels, text }).slice(-500);
        list.replaceChildren(
          ...rows.map((l) => {
            const tgt = l.level === "error" || l.level === "warn" ? lineTarget(ctx.tree, l) : null;
            const t = new Date(l.time);
            const stamp = [t.getHours(), t.getMinutes(), t.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":");
            return h("div", { class: `so-row ${l.level}` + (tgt ? " link" : ""), title: tgt ? "Kliknij, aby otworzyć skrypt" : "", onClick: tgt ? () => ctx.bus.emit("request:script", tgt) : null }, h("small", null, stamp), l.text);
          }),
        );
        if (stick) list.scrollTop = list.scrollHeight;
      };
      search.addEventListener("input", () => { text = search.value; draw(); search.focus(); });
      list.addEventListener("scroll", () => { stick = list.scrollTop + list.clientHeight >= list.scrollHeight - 8; });
      draw();
      let pending = 0;
      const offOut = ctx.bus.on("output", () => {
        if (pending) return;
        pending = window.setTimeout(() => { pending = 0; draw(); }, 50);
      });
      return {
        dispose() {
          offOut();
          clearTimeout(pending);
        },
        onShow: draw,
      };
    },
  });

  // ---------- usługa `scripts` ----------
  const service = {
    open(id: string, line?: number) {
      ctx.bus.emit("request:script", { id, line });
    },
    close(id: string) {
      editor?.tabs.close(id);
    },
    check(id: string) {
      const i = ctx.tree.get(id);
      return i && i.isA("LuaSourceContainer") ? checkSource(i.str("Source")) : [];
    },
  };
  const offProvide = ctx.provide("scripts", service);

  // otwieranie edytora po prośbie (panel jest w środku; sam się odsłoni po utworzeniu)
  const offReq = ctx.bus.on("request:script", (r) => {
    if (!editor) pendingReq = r;
    ctx.bus.emit("panel:open", { id: "scripts" });
  });

  // ---------- pasek poleceń: linia Lua na drzewie ----------
  const offCmd = ctx.bus.on("command:run", ({ text }) => {
    const t = text.trim();
    if (!t) return;
    const m = /^run-script\s+(\S+)$/.exec(t);
    if (m) {
      const s = ctx.tree.get(m[1]);
      if (!s || !s.isA("LuaSourceContainer")) return ctx.output.log("error", "Nie ma takiego skryptu");
      const problems = checkSource(s.str("Source"));
      if (problems.length) return ctx.output.log("error", `${s.name}:${problems[0].line}: ${problems[0].message}`, s.id, problems[0].line);
      ctx.output.log("info", `Uruchomiono „${s.name}” w Studiu (na żywo w drzewie)`);
      getConsole().run(s.str("Source"), s.name);
      return;
    }
    // polecenie bez znaku "=" i bez nawiasu, które jest nazwą polecenia Studia, wykonuje się jako polecenie
    const act = /^[\w.-]+$/.test(t) ? ctx.actions.get(t) : undefined;
    if (act) return void ctx.run(t).catch((e: Error) => ctx.output.log("error", e.message));
    if (t === "clear" || t === "cls") return ctx.output.clear();
    getConsole().run(t);
  });

  ctx.actions.register({ id: "scripts.new", label: "Nowy skrypt", ribbon: { tab: "Strona główna", section: "Wstaw", order: 40 }, run: () => ctx.bus.emit("request:insert", { className: "Script" }) });

  return () => {
    offProvide();
    offReq();
    offCmd();
    con?.dispose();
  };
};
