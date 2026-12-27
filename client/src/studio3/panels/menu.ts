// Menu podręczne (prawy przycisk / długie przytrzymanie / przycisk "⋯") i małe okna Studia 3D v2. Wszystko obsługuje mysz, dotyk i pad (data-pad).
import { h } from "../../ui/dom.ts";

export interface MenuItem {
  label?: string;
  icon?: Node | null;
  shortcut?: string;
  disabled?: boolean;
  checked?: boolean;
  sep?: boolean;
  run?: () => void;
  sub?: MenuItem[];
}

let openMenu: { el: HTMLElement; close: () => void } | null = null;
export function closeMenu() {
  openMenu?.close();
}

/** pokazuje menu w pobliżu punktu (współrzędne ekranu); zwraca funkcję zamykającą */
export function showMenu(items: MenuItem[], x: number, y: number): () => void {
  closeMenu();
  const layers: HTMLElement[] = [];
  const close = () => {
    for (const l of layers) l.remove();
    removeEventListener("pointerdown", away, true);
    removeEventListener("keydown", key, true);
    removeEventListener("blur", close);
    if (openMenu?.close === close) openMenu = null;
  };
  const away = (e: Event) => {
    if (!layers.some((l) => l.contains(e.target as Node))) close();
  };
  const key = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
    }
  };
  const build = (list: MenuItem[], px: number, py: number, level: number) => {
    const box = h("div", { class: "s3-menu", role: "menu" });
    for (const it of list) {
      if (it.sep) {
        box.append(h("div", { class: "s3-menu-sep" }));
        continue;
      }
      const row = h(
        "button",
        {
          class: "s3-menu-item" + (it.disabled ? " disabled" : "") + (it.checked ? " checked" : ""),
          role: "menuitem",
          disabled: it.disabled,
          onClick: () => {
            if (it.sub) return;
            close();
            it.run?.();
          },
        },
        h("span", { class: "mi-ic" }, it.icon ?? (it.checked ? "✓" : "")),
        h("span", { class: "mi-label" }, it.label ?? ""),
        it.shortcut ? h("span", { class: "mi-key" }, it.shortcut) : it.sub ? h("span", { class: "mi-key" }, "▸") : null,
      );
      if (it.sub) {
        const open = () => {
          while (layers.length > level + 1) layers.pop()!.remove();
          const r = row.getBoundingClientRect();
          build(it.sub!, r.right - 2, r.top - 4, level + 1);
        };
        row.addEventListener("click", open);
        row.addEventListener("pointerenter", (e) => e.pointerType === "mouse" && open());
      } else row.addEventListener("pointerenter", (e) => e.pointerType === "mouse" && layers.length > level + 1 && (layers.splice(level + 1).forEach((l) => l.remove())));
      box.append(row);
    }
    document.body.append(box);
    layers[level] = box;
    // mieści się na ekranie
    const r = box.getBoundingClientRect();
    const left = px + r.width > innerWidth - 4 ? Math.max(4, (level ? px - r.width - 120 : innerWidth - r.width - 4)) : px;
    const top = py + r.height > innerHeight - 4 ? Math.max(4, innerHeight - r.height - 4) : py;
    box.style.left = left + "px";
    box.style.top = top + "px";
    box.style.maxHeight = innerHeight - 8 + "px";
  };
  build(items, x, y, 0);
  addEventListener("pointerdown", away, true);
  addEventListener("keydown", key, true);
  addEventListener("blur", close);
  openMenu = { el: layers[0], close };
  return close;
}

/** Małe okno z tytułem (nie modalne wobec Studia, zamykane Esc / klikiem poza). Zwraca { el, close }. */
export function popup(title: string, body: Node, opts: { width?: number; onClose?: () => void } = {}): { el: HTMLElement; close: () => void } {
  const prev = document.activeElement as HTMLElement | null;
  const close = () => {
    bg.remove();
    removeEventListener("keydown", key, true);
    opts.onClose?.();
    prev?.focus?.();
  };
  const key = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
    }
  };
  const bg = h(
    "div",
    { class: "s3-popup-bg", onClick: (e: Event) => e.target === bg && close() },
    h("div", { class: "s3-popup", style: opts.width ? `width:${opts.width}px` : "", role: "dialog" }, h("div", { class: "s3-popup-head" }, h("b", null, title), h("button", { class: "s3-x", title: "Zamknij", onClick: close }, "✕")), h("div", { class: "s3-popup-body" }, body)),
  );
  document.body.append(bg);
  addEventListener("keydown", key, true);
  return { el: bg, close };
}
