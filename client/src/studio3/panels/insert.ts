// Wstawianie nowych obiektów (z Eksploratora, wstążki, okna "Wstaw obiekt" i prośby request:insert).
import { InstError, allClasses, getClass, hasClass, isA, propDef, resolveClassName, type Instance } from "../../../../shared/inst/index.ts";
import { h } from "../../ui/dom.ts";
import type { StudioContext } from "../context.ts";
import { classIcon, iconColorOf } from "./classIcons.ts";
import { defaultParentFor, fold, insertChoices } from "./explorerLogic.ts";
import { popup } from "./menu.ts";
import { groundTop, round1, worldBoxes } from "./placement.ts";

export interface InsertOptions {
  parent?: Instance | string | null;
  props?: Record<string, unknown>;
  /** zaznacz po wstawieniu (domyślnie tak) */
  select?: boolean;
  /** punkt na podłożu (np. z upuszczenia na widok); brak = przed kamerą */
  at?: [number, number, number];
}

/** punkt na podłożu przed kamerą (albo 0,0 bez widoku) */
function cameraSpot(ctx: StudioContext): { x: number; z: number } {
  try {
    const t = ctx.service("viewport")?.getCamera().target;
    if (t) return { x: Math.round(t[0]), z: Math.round(t[2]) };
  } catch {
    /* widok jeszcze nie gotowy */
  }
  return { x: 0, z: 0 };
}

/** Tworzy obiekt wybranej klasy (jeden krok cofania), klocki ustawia przed kamerą na podłożu. Zwraca obiekt albo null (błąd pokazuje toastem). */
export function insertObject(ctx: StudioContext, className: string, o: InsertOptions = {}): Instance | null {
  const cn = resolveClassName(className);
  if (!cn) {
    ctx.notify(`Nie ma klasy „${className}”`, "error");
    return null;
  }
  const tree = ctx.tree;
  const explicit = typeof o.parent === "string" ? tree.get(o.parent) : o.parent ?? undefined;
  const parent = explicit ?? defaultParentFor(tree, cn, ctx.selection.instances);
  if (!parent) {
    ctx.notify(`Nie ma gdzie wstawić: ${getClass(cn).label}`, "error");
    return null;
  }
  try {
    const props: Record<string, unknown> = { ...(o.props ?? {}) };
    if (isA(cn, "BasePart") && !("Position" in props)) {
      const { x, z } = o.at ? { x: Math.round(o.at[0]), z: Math.round(o.at[2]) } : cameraSpot(ctx);
      const size = (props.Size as number[] | undefined) ?? (propDef(cn, "Size")?.default as number[] | undefined) ?? [4, 1, 2];
      const top = o.at ? o.at[1] : groundTop(worldBoxes(tree), x, z);
      props.Position = [x, round1(top + size[1] / 2), z];
    }
    const made = tree.create(cn, parent, { props });
    if (o.select !== false) ctx.selection.set([made]);
    ctx.bus.emit("request:focus", { ids: [made.id] });
    ctx.bus.emit("status", { text: `Dodano: ${getClass(cn).label}` });
    return made;
  } catch (e) {
    if (e instanceof InstError) ctx.notify(e.message, "error");
    else throw e;
    return null;
  }
}

/** okno "Wstaw obiekt": szukanie i lista klas pasujących do wybranego rodzica */
export function openInsertDialog(ctx: StudioContext, parent?: Instance | null): void {
  const sel = ctx.selection.instances;
  const target = parent ?? sel[0] ?? ctx.tree.service("Workspace");
  const search = h("input", { type: "search", class: "s3-input", placeholder: "Szukaj klasy… (np. klocek, skrypt, światło)", autofocus: true }) as HTMLInputElement;
  const list = h("div", { class: "s3-insert-list" });
  const where = h("div", { class: "s3-insert-where" });
  let host = target;
  const all = allClasses().map((c) => ({ name: c.name, label: c.label, category: c.category }));
  const draw = () => {
    const q = fold(search.value.trim());
    where.replaceChildren("Wstaw do: ", h("b", null, ctx.tree.pathOf(host) || host.name));
    list.replaceChildren();
    const groups = insertChoices(host.className, all);
    let any = false;
    for (const [cat, items] of groups) {
      const shown = items.filter((c) => !q || fold(c.label + " " + c.name + " " + (hasClass(c.name) ? getClass(c.name).description ?? "" : "")).includes(q));
      if (!shown.length) continue;
      any = true;
      list.append(h("div", { class: "s3-insert-cat" }, cat));
      const grid = h("div", { class: "s3-insert-grid" });
      for (const c of shown)
        grid.append(
          h(
            "button",
            {
              class: "s3-insert-item",
              title: (getClass(c.name).description ?? c.label) + ` (${c.name})`,
              onClick: () => {
                if (insertObject(ctx, c.name, { parent: host })) win.close();
              },
            },
            h("span", { class: "s3-insert-ic", style: `--c:${iconColorOf(c.name)}` }, classIcon(c.name, 22)),
            h("span", { class: "s3-insert-name" }, c.label),
            c.label !== c.name ? h("small", null, c.name) : null,
          ),
        );
      list.append(grid);
    }
    if (!any) list.append(h("div", { class: "s3-placeholder" }, "Nic nie pasuje do tego miejsca"));
  };
  search.addEventListener("input", draw);
  const win = popup("Wstaw obiekt", h("div", { class: "s3-insert" }, where, search, list), { width: 560 });
  draw();
  search.focus();
}
