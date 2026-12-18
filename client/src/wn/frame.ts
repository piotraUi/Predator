// Ramka z silnikiem 2D Waternelo (engine2d/): edytor albo odtwarzacz działają w <iframe> pod /engine2d/
// i rozmawiają ze stroną Predatora wiadomościami postMessage {wn:1, type, payload(tekst)} - patrz engine2d/web/wn-host.js.
import { h } from "../ui/dom.ts";

export type WnPage = "editor" | "player";

export interface WnFrame {
  el: HTMLIFrameElement;
  /** wysyła wiadomość do silnika */
  send(type: string, payload?: string): void;
  /** nasłuch wiadomości z silnika (zwraca funkcję odpinającą) */
  on(type: string, fn: (payload: string) => void): () => void;
  /** pierwsza wiadomość danego typu (np. "ready"); odrzuca po czasie */
  once(type: string, timeoutMs?: number): Promise<string>;
  /** prosi edytor o paczkę projektu (z niezapisanymi zmianami) */
  getPack(timeoutMs?: number): Promise<string>;
  destroy(): void;
}

/** adres strony silnika; parametr v odświeża pamięć podręczną po przebudowie silnika */
export const wnPageUrl = (page: WnPage, extra = "") => `${import.meta.env.BASE_URL}engine2d/${page}.html?host=1${extra}`;

export function wnFrame(page: WnPage, title: string): WnFrame {
  const el = h("iframe", { class: "wn-frame", title }) as HTMLIFrameElement;
  el.setAttribute("allow", "fullscreen; gamepad; autoplay; clipboard-write");
  el.setAttribute("allowfullscreen", "");
  el.src = wnPageUrl(page);
  const listeners = new Map<string, Set<(payload: string) => void>>();
  const seen = new Map<string, string>();
  // wiadomości wysłane, zanim strona w ramce się załaduje, przepadłyby - czekają, aż ramka odezwie się pierwszy raz
  let alive = false;
  const queued: { type: string; payload: string }[] = [];
  const onMessage = (e: MessageEvent) => {
    if (e.source !== el.contentWindow || e.origin !== location.origin) return;
    const m = e.data as { wn?: number; type?: unknown; payload?: unknown };
    if (!m || m.wn !== 1 || typeof m.type !== "string") return;
    if (!alive) {
      alive = true;
      queued.splice(0).forEach((q) => el.contentWindow?.postMessage({ wn: 1, ...q }, location.origin));
    }
    const payload = typeof m.payload === "string" ? m.payload : "";
    seen.set(m.type, payload);
    listeners.get(m.type)?.forEach((fn) => fn(payload));
  };
  window.addEventListener("message", onMessage);
  const send = (type: string, payload = "") => {
    if (alive) el.contentWindow?.postMessage({ wn: 1, type, payload }, location.origin);
    else if (queued.length < 2000) queued.push({ type, payload });
  };
  const on = (type: string, fn: (payload: string) => void) => {
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type)!.add(fn);
    return () => listeners.get(type)?.delete(fn);
  };
  const once = (type: string, timeoutMs = 30_000) =>
    new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => (off(), reject(new Error("Silnik 2D nie odpowiada"))), timeoutMs);
      const off = on(type, (p) => (clearTimeout(timer), off(), resolve(p)));
    });
  let nextId = 1;
  const getPack = (timeoutMs = 20_000) =>
    new Promise<string>((resolve, reject) => {
      const id = String(nextId++);
      const timer = setTimeout(() => (offA(), offB(), reject(new Error("Edytor nie odpowiedział - spróbuj zapisać jeszcze raz"))), timeoutMs);
      const finish = () => (clearTimeout(timer), offA(), offB());
      const offA = on("pack", (p) => {
        const nl = p.indexOf("\n");
        if (p.slice(0, nl) !== id) return;
        finish();
        resolve(p.slice(nl + 1));
      });
      const offB = on("pack-error", (p) => {
        const nl = p.indexOf("\n");
        if (p.slice(0, nl) !== id) return;
        finish();
        reject(new Error(p.slice(nl + 1) || "Nie udało się spakować projektu"));
      });
      send("get-pack", id);
    });
  void seen;
  return {
    el,
    send,
    on,
    once,
    getPack,
    destroy() {
      window.removeEventListener("message", onMessage);
      el.src = "about:blank";
      el.remove();
    },
  };
}
