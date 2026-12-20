// Mini-pomocnik do budowania HTML bez frameworka.
import { icon } from "./icons.ts";

type Child = Node | string | number | null | undefined | false;
type Props = Record<string, unknown> & { class?: string; style?: string };

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props | null = null,
  ...children: (Child | Child[])[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith("on") && typeof v === "function") {
        el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
        // klikalne kafelki i wiersze: pad też ma je móc wybrać (tła okien pomijamy)
        if (k === "onClick" && !/^(button|a|input|select|textarea|label)$/.test(tag) && !/(-bg|backdrop)\b/.test(String(props.class ?? ""))) el.setAttribute("data-pad", "");
      } else if (k === "class") el.className = String(v);
      else if (k === "style") el.setAttribute("style", String(v));
      // właściwości DOM (value, checked, maxLength...) ustawiamy bezpośrednio - np. textarea ignoruje atrybut value
      else if (k in el) (el as unknown as Record<string, unknown>)[k] = v;
      else el.setAttribute(k, v === true ? "" : String(v));
    }
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function toast(text: string, kind: "info" | "error" | "good" = "info") {
  let box = document.getElementById("toasts");
  if (!box) {
    box = h("div", { id: "toasts" });
    document.body.append(box);
  }
  const t = h("div", { class: "toast " + kind }, text);
  box.append(t);
  setTimeout(() => t.classList.add("hide"), 3200);
  setTimeout(() => t.remove(), 3700);
}

/** Proste okno dialogowe. Zwraca funkcję zamykającą. */
export function modal(title: string, body: Node, actions: { label: string; kind?: string; onClick: () => void }[] = []) {
  const close = () => overlay.remove();
  const overlay = h(
    "div",
    { class: "modal-bg", onClick: (e: Event) => e.target === overlay && close() },
    h(
      "div",
      { class: "modal" },
      h("div", { class: "modal-head" }, h("h2", null, title), h("button", { class: "icon-btn", title: "Zamknij", onClick: close }, icon("close", 18))),
      h("div", { class: "modal-body" }, body),
      actions.length
        ? h(
            "div",
            { class: "modal-actions" },
            actions.map((a) => h("button", { class: "btn " + (a.kind ?? ""), onClick: a.onClick }, a.label)),
          )
        : null,
    ),
  );
  document.body.append(overlay);
  return close;
}

/** Logo Predatora (obrazek z public/) */
export const logo = (studio = false, cls = "logo-img") =>
  h("img", { class: cls, src: import.meta.env.BASE_URL + (studio ? "logo-studio.png" : "logo.png"), alt: studio ? "Predator Studio" : "Predator", draggable: false });

/** mały ekran (telefon pionowo albo poziomo) - Studio ma wtedy wysuwane panele */
export const COMPACT_Q = "(max-width: 760px), (max-height: 520px)";
export const isCompact = () => matchMedia(COMPACT_Q).matches;
export const isTouch = () => matchMedia("(pointer: coarse)").matches || "ontouchstart" in window;

export function initials(name: string) {
  return name.slice(0, 2).toUpperCase();
}

/** Kolor z nazwy - do miniaturek gier */
export function hashColor(s: string) {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `hsl(${h % 360} 65% 50%)`;
}

/**
 * Pytanie tak/nie w oknie Predatora. Nie używamy window.confirm(), bo w aplikacji .exe (Electron na Windows)
 * po systemowym okienku pola tekstowe przestają przyjmować kliknięcia.
 */
export function ask(question: string, yes = "Tak", no = "Anuluj", danger = false): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v: boolean) => {
      if (done) return;
      done = true;
      close();
      resolve(v);
    };
    const close = modal("Potwierdź", h("p", { style: "margin:4px 0 8px;line-height:1.5" }, question), [
      { label: no, onClick: () => finish(false) },
      { label: yes, kind: danger ? "danger" : "primary", onClick: () => finish(true) },
    ]);
    // zamknięcie krzyżykiem / kliknięciem obok = nie
    const obs = new MutationObserver(() => {
      if (!document.querySelector(".modal-bg")) {
        obs.disconnect();
        if (!done) {
          done = true;
          resolve(false);
        }
      }
    });
    obs.observe(document.body, { childList: true });
  });
}

/**
 * Pytanie o tekst w oknie Predatora (np. nazwa skina). Nie używamy window.prompt(): w aplikacji .exe
 * (Electron) go nie ma i zwraca nic, więc przycisk wyglądałby na zepsuty. Zwraca null po anulowaniu.
 */
export function askText(title: string, label: string, value = "", okLabel = "Zapisz", maxLength = 40): Promise<string | null> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v: string | null) => {
      if (done) return;
      done = true;
      close();
      resolve(v);
    };
    const input = h("input", { type: "text", value, maxLength, style: "width:100%" }) as HTMLInputElement;
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") finish(input.value.trim() || null);
    });
    const close = modal(title, h("label", { style: "display:block" }, h("span", { style: "display:block;margin:4px 0" }, label), input), [
      { label: "Anuluj", onClick: () => finish(null) },
      { label: okLabel, kind: "primary", onClick: () => finish(input.value.trim() || null) },
    ]);
    setTimeout(() => (input.focus(), input.select()), 0);
    // zamknięcie krzyżykiem / kliknięciem obok = anuluj
    const obs = new MutationObserver(() => {
      if (!document.querySelector(".modal-bg")) {
        obs.disconnect();
        if (!done) {
          done = true;
          resolve(null);
        }
      }
    });
    obs.observe(document.body, { childList: true });
  });
}
