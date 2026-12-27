// Edytor skryptów (DOM): zakładki, kolorowanie, numery linii, znaczniki błędów, autouzupełnianie, pomoc API.
// Tekst żyje w drzewie (właściwość Source) - zapisujemy go krótko po pisaniu jako jeden krok cofania.
import { h } from "../../ui/dom.ts";
import type { PanelHost, PanelInstance } from "../registry.ts";
import type { Instance } from "../../../../shared/inst/index.ts";
import { LUA_HELP, groupLuaHelp } from "../../../../shared/luaHelp.ts";
import { INST_LUA_HELP } from "../../../../shared/scripting/instApiDesc.ts";
import { highlightHtml } from "./highlight.ts";
import { checkSource, type ScriptProblem } from "./check.ts";
import { completeAt, type Completion } from "./complete.ts";
import { indentAfterEnter, lineOf, lineStart, ScriptTabs, toggleComment } from "./editorModel.ts";

const KIND_ICON: Record<string, string> = { method: "ƒ", function: "ƒ", property: "●", event: "⚡", class: "C", keyword: "k", variable: "x", child: "▸", enum: "#", service: "S" };

export interface EditorHandle extends PanelInstance {
  tabs: ScriptTabs;
  /** pokazuje edytor (po prośbie request:script) */
  reveal(): void;
  problems(id: string): ScriptProblem[];
}

export function createScriptEditor(host: PanelHost): EditorHandle {
  const ctx = host.ctx;
  const tree = ctx.tree;
  const tabs = new ScriptTabs(tree);
  tabs.restore(ctx.settings.get("scripts.tabs", undefined as never));

  const root = h("div", { class: "sc-editor" });
  const tabBar = h("div", { class: "sc-tabs" });
  const tools = h("div", { class: "sc-tools" });
  const scroll = h("div", { class: "sc-scroll" });
  const gutter = h("div", { class: "sc-gutter" });
  const hl = h("pre", { class: "sc-hl" });
  const marks = h("div", { class: "sc-lines" });
  const ta = h("textarea", { class: "sc-ta", spellcheck: false, autocapitalize: "off", autocomplete: "off", "aria-label": "Kod skryptu" }) as HTMLTextAreaElement;
  const code = h("div", { class: "sc-code" }, marks, hl, ta);
  scroll.append(gutter, code);
  const status = h("div", { class: "sc-status" });
  const empty = h("div", { class: "sc-empty" }, "Otwórz skrypt: kliknij go dwa razy w Eksploratorze albo wybierz „Edytuj skrypt”.");
  const pop = h("div", { class: "sc-pop" });
  pop.style.display = "none";
  root.append(tabBar, tools, scroll, status, pop, empty);
  host.el.append(root);
  const wrap = host.el.closest<HTMLElement>(".s3-panel") ?? host.el;

  let visibleEditor = true;
  let cur: Instance | null = null;
  let problems: ScriptProblem[] = [];
  const probCache = new Map<string, ScriptProblem[]>();
  let commitTimer = 0, checkTimer = 0;
  let dirtyText: string | null = null;
  let lastCommitted = "";
  let docPanel: HTMLElement | null = null;

  const source = () => ta.value;

  // ---------- zapis i sprawdzanie ----------
  const commit = () => {
    clearTimeout(commitTimer);
    if (!cur || dirtyText === null || !tree.get(cur.id)) return void (dirtyText = null);
    const text = dirtyText;
    dirtyText = null;
    if (text === cur.str("Source")) return;
    lastCommitted = text;
    tree.batch("Edytuj skrypt", () => {
      if (cur!.str("Language") === "blocks") tree.setProp(cur!, "Language", "lua");
      tree.setProp(cur!, "Source", text);
    });
  };
  const runCheck = () => {
    if (!cur) return;
    problems = checkSource(source());
    probCache.set(cur.id, problems);
    drawStatus();
    drawMarks();
    drawTabs();
  };

  // ---------- rysowanie ----------
  const lineCount = () => source().split("\n").length;
  function drawText() {
    const s = source();
    hl.innerHTML = highlightHtml(s);
    const n = lineCount();
    if (gutter.childElementCount !== n) {
      gutter.replaceChildren(...Array.from({ length: n }, (_, i) => h("div", null, String(i + 1))));
    }
    drawMarks();
  }
  function drawMarks() {
    const n = lineCount();
    const curLine = lineOf(source(), ta.selectionStart);
    const bad = new Set(problems.map((p) => p.line));
    marks.replaceChildren(...[...bad].filter((l) => l <= n).map((l) => { const d = h("div", { class: "err" }); d.style.top = (l - 1) * 18 + "px"; return d; }));
    if (document.activeElement === ta) {
      const d = h("div", { class: "cur" });
      d.style.top = (curLine - 1) * 18 + "px";
      marks.append(d);
    }
    [...gutter.children].forEach((el, i) => {
      el.className = bad.has(i + 1) ? "err" : i + 1 === curLine && document.activeElement === ta ? "cur" : "";
    });
  }
  function drawStatus() {
    if (!cur) return void status.replaceChildren();
    const pos = ta.selectionStart;
    const line = lineOf(source(), pos);
    const col = pos - (source().lastIndexOf("\n", pos - 1) + 1) + 1;
    const kind = cur.className === "ModuleScript" ? "moduł" : cur.className === "LocalScript" ? "skrypt gracza" : "skrypt serwera";
    status.replaceChildren(
      h("span", null, `Linia ${line}, kol. ${col}`),
      h("span", null, kind + (cur.bool("Enabled", true) ? "" : " (wyłączony)")),
      h("span", { class: "grow" }),
      problems.length ? h("span", { class: "bad", title: "Kliknij, aby przejść", style: "cursor:pointer", onClick: () => gotoLine(problems[0].line) }, `Błąd w linii ${problems[0].line}: ${problems[0].message}`) : h("span", { class: "ok" }, source().trim() ? "Składnia poprawna" : "Pusty skrypt"),
    );
  }
  function drawTabs() {
    const view = h("div", { class: "sc-tab view", title: "Pokaż widok 3D (zakładki zostają)", onClick: () => setShown(false) }, "▣ Widok 3D");
    tabBar.replaceChildren(
      view,
      ...tabs.open.map((id) => {
        const i = tree.get(id);
        const bad = (probCache.get(id)?.length ?? 0) > 0;
        return h(
          "div",
          { class: "sc-tab" + (id === tabs.active ? " on" : "") + (bad ? " bad" : ""), onClick: () => { setShown(true); tabs.activate(id); } },
          h("span", { class: "sc-name" }, i?.name ?? "?"),
          h("button", { class: "sc-x", title: "Zamknij", "aria-label": "Zamknij zakładkę", onClick: (e: Event) => { e.stopPropagation(); closeTab(id); } }, "×"),
        );
      }),
    );
  }
  function drawTools() {
    tools.replaceChildren(
      h("button", { title: "Sprawdź składnię", onClick: () => { runCheck(); ctx.output.log(problems.length ? "error" : "info", problems.length ? `${cur?.name}:${problems[0].line}: ${problems[0].message}` : `Skrypt „${cur?.name}”: składnia poprawna`, cur?.id, problems[0]?.line); } }, "Sprawdź"),
      h("button", { class: "sc-run", title: "Uruchom ten skrypt w Studiu (na żywo w drzewie)", onClick: () => ctx.bus.emit("command:run", { text: "run-script " + (cur?.id ?? "") }) }, "▶ Uruchom"),
      h("button", { title: "Komentuj / odkomentuj (Ctrl+/)", onClick: () => comment() }, "--"),
      h("button", { title: "Włącz lub wyłącz skrypt", onClick: () => cur && tree.setProp(cur, "Enabled", !cur.bool("Enabled", true)) }, cur?.bool("Enabled", true) ? "Wyłącz" : "Włącz"),
      h("span", { class: "grow" }),
      h("button", { title: "Lista funkcji Lua i API obiektów", onClick: toggleDocs }, "? API"),
    );
  }

  function toggleDocs() {
    if (docPanel) {
      docPanel.remove();
      docPanel = null;
      return;
    }
    const input = h("input", { type: "text", placeholder: "Szukaj w API (np. Raycast, Touched, Tween)", "aria-label": "Szukaj w API" }) as HTMLInputElement;
    const list = h("div", { class: "list" });
    const entries = [...INST_LUA_HELP, ...LUA_HELP];
    void groupLuaHelp;
    const draw = () => {
      const q = input.value.trim().toLowerCase();
      list.replaceChildren(
        ...entries
          .filter(([c, d]) => !q || c.toLowerCase().includes(q) || d.toLowerCase().includes(q))
          .slice(0, 80)
          .flatMap(([c, d]) => [h("code", { title: "Wstaw w kod", onClick: () => insertText(c.split("  ")[0] + "\n") }, c), h("p", null, d)]),
      );
    };
    input.addEventListener("input", draw);
    draw();
    docPanel = h("div", { class: "sc-doc" }, input, list);
    root.append(docPanel);
    input.focus();
  }

  // ---------- zakładki i ładowanie ----------
  function setShown(on: boolean) {
    visibleEditor = on;
    root.classList.toggle("hidden", !on);
    wrap.style.display = on ? "" : "none";
    if (on) setTimeout(() => ta.focus(), 0);
  }
  function closeTab(id: string) {
    if (id === cur?.id) commit();
    tabs.close(id);
    if (!tabs.open.length) setShown(false);
  }
  function load() {
    commit();
    tabs.prune();
    cur = tabs.active ? (tree.get(tabs.active) ?? null) : null;
    empty.style.display = cur ? "none" : "";
    scroll.style.display = cur ? "" : "none";
    tools.style.display = cur ? "" : "none";
    status.style.display = cur ? "" : "none";
    hidePop();
    if (cur) {
      ta.value = lastCommitted = cur.str("Source");
      problems = probCache.get(cur.id) ?? checkSource(ta.value);
      probCache.set(cur.id, problems);
      drawText();
      if (tabs.pendingLine) {
        gotoLine(tabs.pendingLine);
        tabs.pendingLine = undefined;
      }
    } else {
      ta.value = "";
      problems = [];
    }
    drawTabs();
    drawTools();
    drawStatus();
    ctx.settings.set("scripts.tabs", tabs.save());
    host.setTitle(cur ? "Skrypt: " + cur.name : "Skrypty");
  }
  function gotoLine(line: number) {
    const at = lineStart(source(), line);
    ta.focus();
    ta.setSelectionRange(at, at);
    scroll.scrollTop = Math.max(0, (line - 1) * 18 - scroll.clientHeight / 3);
    drawMarks();
    drawStatus();
  }

  // ---------- edycja ----------
  function replace(from: number, to: number, text: string, caret = from + text.length) {
    ta.focus();
    ta.setSelectionRange(from, to);
    // execCommand zachowuje cofanie przeglądarki (Ctrl+Z w polu)
    if (!document.execCommand?.("insertText", false, text)) {
      ta.setRangeText(text, from, to, "end");
      ta.dispatchEvent(new Event("input"));
    }
    ta.setSelectionRange(caret, caret);
  }
  const insertText = (t: string) => replace(ta.selectionStart, ta.selectionEnd, t);
  function comment() {
    if (!cur) return;
    const r = toggleComment(source(), ta.selectionStart, ta.selectionEnd);
    replace(0, source().length, r.text, r.to);
    ta.setSelectionRange(r.from, r.to);
  }
  function onInput() {
    dirtyText = ta.value;
    drawText();
    clearTimeout(commitTimer);
    commitTimer = window.setTimeout(commit, 600);
    clearTimeout(checkTimer);
    checkTimer = window.setTimeout(runCheck, 500);
    drawStatus();
    suggest(false);
  }

  // ---------- autouzupełnianie ----------
  let items: Completion[] = [];
  let sel = 0;
  let from = 0;
  function hidePop() {
    pop.style.display = "none";
    items = [];
  }
  function suggest(force: boolean) {
    if (!cur) return hidePop();
    const pos = ta.selectionStart;
    const before = source().slice(0, pos);
    const trigger = force || /[.:]\s*[\w\u00c0-\uffff]*$/.test(before) || /[\w\u00c0-\uffff]{2,}$/.test(before) || /\(\s*["'][^"'\n]*$/.test(before);
    if (!trigger) return hidePop();
    const r = completeAt(source(), pos, { tree, scriptId: cur.id });
    items = r.items;
    from = r.from;
    sel = 0;
    if (!items.length || (items.length === 1 && items[0].label === before.slice(from))) return hidePop();
    drawPop();
  }
  function drawPop() {
    const pos = ta.selectionStart;
    const line = lineOf(source(), pos);
    const col = pos - (source().lastIndexOf("\n", pos - 1) + 1);
    pop.replaceChildren(
      ...items.slice(0, 40).map((c, i) =>
        h("div", { class: i === sel ? "on" : "", title: c.doc || c.detail, onPointerdown: (e: Event) => { e.preventDefault(); accept(i); } }, h("i", null, KIND_ICON[c.kind] ?? "·"), h("b", null, c.label), h("small", null, c.detail)),
      ),
    );
    pop.style.display = "block";
    const rootBox = root.getBoundingClientRect();
    const scrollBox = scroll.getBoundingClientRect();
    const x = scrollBox.left - rootBox.left + gutter.offsetWidth + 8 + col * 7.8 - scroll.scrollLeft;
    const y = scrollBox.top - rootBox.top + 6 + line * 18 - scroll.scrollTop;
    pop.style.left = Math.max(4, Math.min(x, rootBox.width - pop.offsetWidth - 4)) + "px";
    pop.style.top = (y + pop.offsetHeight > rootBox.height - 24 ? Math.max(0, y - 18 - pop.offsetHeight) : y) + "px";
    pop.children[sel]?.scrollIntoView({ block: "nearest" });
  }
  function accept(i: number) {
    const c = items[i];
    if (!c) return;
    const pos = ta.selectionStart;
    replace(from, pos, c.label);
    hidePop();
  }

  ta.addEventListener("input", onInput);
  ta.addEventListener("keydown", (e) => {
    e.stopPropagation();
    const open = pop.style.display !== "none" && items.length > 0;
    if (open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      sel = (sel + (e.key === "ArrowDown" ? 1 : items.length - 1)) % Math.min(items.length, 40);
      return drawPop();
    }
    if (open && (e.key === "Enter" || e.key === "Tab")) {
      e.preventDefault();
      return accept(sel);
    }
    if (e.key === "Escape") return hidePop();
    if ((e.ctrlKey || e.metaKey) && e.key === " ") {
      e.preventDefault();
      return suggest(true);
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "/") {
      e.preventDefault();
      return comment();
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      commit();
      void ctx.run("file.save").catch(() => {});
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      const a = ta.selectionStart, b = ta.selectionEnd;
      if (a === b && !e.shiftKey) return insertText("  ");
      // wcięcie zaznaczonych linii
      const s = source();
      const start = s.lastIndexOf("\n", a - 1) + 1;
      const block = s.slice(start, b).split("\n").map((l) => (e.shiftKey ? l.replace(/^ {1,2}/, "") : "  " + l)).join("\n");
      replace(start, b, block);
      ta.setSelectionRange(start, start + block.length);
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey) {
      e.preventDefault();
      const pos = ta.selectionStart;
      const base = indentAfterEnter(source(), pos);
      const s = source();
      // "end" od razu po otwarciu bloku, gdy brakuje domknięcia
      insertText("\n" + base);
      void s;
    }
  });
  ta.addEventListener("keyup", (e) => {
    if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) hidePop();
    drawMarks();
    drawStatus();
  });
  ta.addEventListener("click", () => { hidePop(); drawMarks(); drawStatus(); });
  ta.addEventListener("focus", drawMarks);
  ta.addEventListener("blur", () => { commit(); setTimeout(hidePop, 150); drawMarks(); });
  scroll.addEventListener("scroll", () => { if (pop.style.display !== "none") drawPop(); });
  root.addEventListener("pointerdown", (e) => { if (e.target === scroll || e.target === code) setTimeout(() => ta.focus(), 0); });

  // zmiany z zewnątrz: właściwości otwartego skryptu, usunięcie, zmiana nazwy
  const offBatch = ctx.bus.on("tree:batch", (b) => {
    if (b.changes.some((c) => c.t === "destroy" || c.t === "create" && false)) {
      const before = tabs.open.length;
      tabs.prune();
      if (tabs.open.length !== before) return;
    }
    if (!cur) return;
    for (const c of b.changes) {
      if (c.t === "prop" && c.id === cur.id) {
        if (c.name === "Source" && cur.str("Source") !== source() && dirtyText === null && cur.str("Source") !== lastCommitted) {
          const keep = ta.selectionStart;
          ta.value = lastCommitted = cur.str("Source");
          ta.setSelectionRange(Math.min(keep, ta.value.length), Math.min(keep, ta.value.length));
          problems = checkSource(ta.value);
          probCache.set(cur.id, problems);
          drawText();
          drawStatus();
        }
        if (c.name === "Name" || c.name === "Enabled") {
          drawTabs();
          drawTools();
          drawStatus();
        }
      }
      if (c.t === "prop" && c.name === "Name") drawTabs();
    }
  });
  const offTabs = tabs.onChange(load);
  load();
  if (!tabs.open.length) setShown(false);
  const offReq = ctx.bus.on("request:script", (r) => {
    if (tabs.openScript(r.id, r.line)) setShown(true);
  });

  return {
    tabs,
    reveal: () => setShown(true),
    problems: (id) => probCache.get(id) ?? checkSource(tree.get(id)?.str("Source") ?? ""),
    focus: () => ta.focus(),
    onShow: () => { if (visibleEditor) wrap.style.display = ""; },
    dispose() {
      commit();
      offBatch();
      offTabs();
      offReq();
      clearTimeout(checkTimer);
      clearTimeout(commitTimer);
    },
  };
}
