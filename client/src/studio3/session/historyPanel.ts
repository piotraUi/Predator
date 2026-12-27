// Panel „Historia”: lista kroków cofania (kliknięcie cofa do tego miejsca), ponów z listy, liczba zmian w kroku.
import { h } from "../../ui/dom.ts";
import type { StudioContext } from "../context.ts";
import type { PanelDef } from "../registry.ts";

export const historyPanel = (ctx: StudioContext): PanelDef => ({
  id: "history",
  title: "Historia",
  icon: "clock",
  defaultDock: "right",
  order: 8,
  hiddenByDefault: true,
  create(host) {
    const list = h("div", { class: "s3-list s3-history" });
    host.el.append(list);
    const draw = () => {
      const done = ctx.history.entries();
      const redo = ctx.history.redoEntries();
      list.replaceChildren(
        h("div", { class: "s3-row", style: "opacity:.7" }, done.length ? "Początek (stan po wczytaniu)" : "Nic jeszcze nie zmieniono"),
        ...done.map((e, i) =>
          h(
            "div",
            { class: "s3-row" + (i === done.length - 1 ? " on" : ""), title: "Cofnij do tego kroku", onClick: () => ctx.history.undoTo(i + 1) },
            `${i + 1}. ${e.label} `,
            h("small", null, e.changes > 1 ? `(${e.changes} zmian)` : ""),
          ),
        ),
        ...[...redo].reverse().map((e) => h("div", { class: "s3-row", style: "opacity:.45", title: "Ponów (Ctrl+Y)", onClick: () => void ctx.run("edit.redo") }, `↷ ${e.label}`)),
        h(
          "div",
          { class: "s3-row", style: "display:flex;gap:6px;padding-top:8px" },
          h("button", { class: "s3-btn", disabled: !ctx.history.canUndo, onClick: () => void ctx.run("edit.undo") }, "Cofnij"),
          h("button", { class: "s3-btn", disabled: !ctx.history.canRedo, onClick: () => void ctx.run("edit.redo") }, "Ponów"),
        ),
      );
      list.scrollTop = list.scrollHeight;
    };
    draw();
    const off = ctx.bus.on("history", draw);
    return { dispose: () => (off(), list.remove()), onShow: draw };
  },
});
