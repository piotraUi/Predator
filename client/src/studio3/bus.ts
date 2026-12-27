// Szyna zdarzeń między panelami Studia 3D v2. Panele nie wołają się nawzajem - wysyłają zdarzenia i czytają drzewo.
// Nowe zdarzenia dopisuje się przez rozszerzenie interfejsu StudioEvents w swoim folderze (bez edycji tego pliku):
//   declare module "../bus.ts" { interface StudioEvents { "moje:zdarzenie": { id: string } } }

export interface StudioEvents {
  /** zmieniło się zaznaczenie (ids w kolejności; ostatni = główny) */
  "selection": { ids: string[] };
  /** zmiana w drzewie zebrana w jedną operację (do odświeżania paneli, zapisu, współpracy) */
  "tree:batch": { label: string; origin: "local" | "undo" | "redo" | "remote" | "load"; changes: import("../../../shared/inst/index.ts").ChangeEvent[] };
  /** cofnięto / ponowiono / zmieniła się lista kroków */
  "history": { canUndo: boolean; canRedo: boolean; undoLabel?: string; redoLabel?: string };
  /** aktywne narzędzie widoku (select, move, rotate, scale, ...) */
  "tool": { id: string };
  /** panel pokazany / schowany */
  "panel:visible": { id: string; visible: boolean };
  /** prośba o otwarcie panelu (np. Wyjście po błędzie skryptu) */
  "panel:open": { id: string };
  /** zmiana układu (rozmiary, przeniesienie paneli) */
  "layout": { phone: boolean };
  /** środowisko: telefon / dotyk / pad */
  "env": { phone: boolean; touch: boolean; gamepad: boolean };
  /** usługa została zarejestrowana (ctx.provide) */
  "service": { key: string };
  /** pasek stanu na dole: krótki komunikat */
  "status": { text: string };
  /** prośby do paneli (wysyła je kto chce, obsługuje właściciel) */
  "request:rename": { id: string };
  "request:insert": { className: string; parentId?: string; props?: Record<string, unknown> };
  "request:focus": { ids: string[] };
  "request:script": { id: string; line?: number };
  "request:gui": { id: string };
  "request:properties": { id: string; prop?: string };
  /** wpis do okna Wyjście */
  "output": { level: "info" | "warn" | "error" | "script"; text: string; source?: string; line?: number };
  /** ustawienie zmienione (settings) */
  "settings": { key: string };
  /** dokument: zmiana nazwy / znacznika "niezapisane" */
  "doc": { name: string; dirty: boolean };
  /** test gry: start / stop */
  "play": { state: "idle" | "starting" | "running" | "stopping"; mode?: "play" | "here" | "run" | "server" };
}

type Fn<T> = (payload: T) => void;

export class EventBus<E extends object = StudioEvents> {
  private map = new Map<keyof E, Set<Fn<never>>>();

  on<K extends keyof E>(name: K, fn: Fn<E[K]>): () => void {
    let set = this.map.get(name);
    if (!set) this.map.set(name, (set = new Set()));
    set.add(fn as Fn<never>);
    return () => set!.delete(fn as Fn<never>);
  }
  once<K extends keyof E>(name: K, fn: Fn<E[K]>): () => void {
    const off = this.on(name, (p) => {
      off();
      fn(p);
    });
    return off;
  }
  emit<K extends keyof E>(name: K, payload: E[K]): void {
    const set = this.map.get(name);
    if (!set) return;
    for (const fn of [...set]) {
      try {
        (fn as Fn<E[K]>)(payload);
      } catch (e) {
        console.error(`[studio3] błąd w obsłudze zdarzenia ${String(name)}:`, e);
      }
    }
  }
  clear() {
    this.map.clear();
  }
}
