// Kontekst Studia 3D v2: wszystko, czego potrzebuje panel albo narzędzie. Jeden na otwarte Studio.
// Panele dostają go w PanelHost.ctx; moduły pakietów w funkcji register(ctx).
import { History, InstanceTree, Selection } from "../../../shared/inst/index.ts";
import { EventBus, type StudioEvents } from "./bus.ts";
import { ActionRegistry, PanelRegistry, Settings, ToolRegistry, comboFromEvent } from "./registry.ts";
import type { StudioServices } from "./services.ts";

export interface OutputLine {
  level: "info" | "warn" | "error" | "script";
  text: string;
  source?: string;
  line?: number;
  time: number;
}

export interface StudioEnv {
  phone: boolean;
  touch: boolean;
  gamepad: boolean;
}

export interface StudioDoc {
  name: string;
  /** id gry na serwerze (brak = plik / nowa) */
  worldId?: number;
  dirty: boolean;
  markDirty(): void;
  markClean(): void;
  rename(name: string): void;
}

export interface StudioContext {
  /** korzeń interfejsu Studia (element DOM) */
  readonly root: HTMLElement;
  readonly tree: InstanceTree;
  readonly selection: Selection;
  readonly history: History;
  readonly bus: EventBus<StudioEvents>;
  readonly panels: PanelRegistry;
  readonly actions: ActionRegistry;
  readonly tools: ToolRegistry;
  readonly settings: Settings;
  readonly doc: StudioDoc;
  readonly env: StudioEnv;
  readonly output: {
    log(level: OutputLine["level"], text: string, source?: string, line?: number): void;
    readonly lines: readonly OutputLine[];
    clear(): void;
  };
  /** udostępnia usługę innym pakietom; zwraca funkcję wyrejestrowującą */
  provide<K extends keyof StudioServices>(key: K, impl: NonNullable<StudioServices[K]>): () => void;
  service<K extends keyof StudioServices>(key: K): StudioServices[K];
  /** jak service, ale rzuca błąd, gdy usługi nie ma */
  need<K extends keyof StudioServices>(key: K): NonNullable<StudioServices[K]>;
  /** wykonuje polecenie z ActionRegistry (sprawdza enabled) */
  run(actionId: string, arg?: unknown): Promise<void>;
  /** krótki komunikat dla twórcy (toast) */
  notify(text: string, kind?: "info" | "error" | "good"): void;
  /** sprzątanie przy zamknięciu Studia */
  onDispose(fn: () => void): void;
}

export interface ContextOptions {
  root: HTMLElement;
  tree: InstanceTree;
  docName: string;
  worldId?: number;
  notify?: (text: string, kind?: "info" | "error" | "good") => void;
  /** do testów: bez DOM i localStorage */
  headless?: boolean;
}

export function createContext(o: ContextOptions): { ctx: StudioContext; dispose: () => void } {
  const bus = new EventBus<StudioEvents>();
  const selection = new Selection(o.tree);
  const history = new History(o.tree);
  const disposers: (() => void)[] = [];
  const services: Partial<Record<keyof StudioServices, unknown>> = {};
  const lines: OutputLine[] = [];

  const media = (q: string) => (o.headless || typeof matchMedia === "undefined" ? false : matchMedia(q).matches);
  const env: StudioEnv = {
    phone: media("(max-width: 760px), (max-height: 520px)"),
    touch: media("(pointer: coarse)"),
    gamepad: !o.headless && typeof navigator !== "undefined" && typeof navigator.getGamepads === "function" && [...navigator.getGamepads()].some(Boolean),
  };
  const emitEnv = () => bus.emit("env", { ...env });

  const doc: StudioDoc = {
    name: o.docName,
    worldId: o.worldId,
    dirty: false,
    markDirty() {
      if (!doc.dirty) {
        doc.dirty = true;
        bus.emit("doc", { name: doc.name, dirty: true });
      }
    },
    markClean() {
      doc.dirty = false;
      bus.emit("doc", { name: doc.name, dirty: false });
    },
    rename(name) {
      doc.name = name;
      bus.emit("doc", { name, dirty: doc.dirty });
    },
  };

  const ctx: StudioContext = {
    root: o.root,
    tree: o.tree,
    selection,
    history,
    bus,
    panels: new PanelRegistry(),
    actions: new ActionRegistry(),
    tools: new ToolRegistry(),
    settings: new Settings(bus, o.headless ? null : undefined),
    doc,
    env,
    output: {
      log(level, text, source, line) {
        const l: OutputLine = { level, text, source, line, time: Date.now() };
        lines.push(l);
        if (lines.length > 2000) lines.shift();
        bus.emit("output", { level, text, source, line });
      },
      get lines() {
        return lines;
      },
      clear() {
        lines.length = 0;
        bus.emit("output", { level: "info", text: "" });
      },
    },
    provide(key, impl) {
      services[key] = impl;
      bus.emit("service", { key });
      return () => {
        if (services[key] === impl) delete services[key];
      };
    },
    service: (key) => services[key] as never,
    need(key) {
      const s = services[key];
      if (!s) throw new Error(`usługa „${key}” nie jest jeszcze dostępna`);
      return s as never;
    },
    async run(id, arg) {
      const a = ctx.actions.get(id);
      if (!a) throw new Error(`nie ma polecenia „${id}”`);
      if (a.enabled && !a.enabled(ctx)) return;
      await a.run(ctx, arg);
    },
    notify: (text, kind) => (o.notify ? o.notify(text, kind) : ctx.output.log(kind === "error" ? "error" : "info", text)),
    onDispose: (fn) => void disposers.push(fn),
  };

  // zdarzenia drzewa / zaznaczenia / cofania -> szyna
  disposers.push(
    o.tree.onBatch((b) => {
      bus.emit("tree:batch", { label: b.label, origin: b.origin, changes: b.changes });
      if (b.origin !== "load") doc.markDirty();
    }),
    selection.onChange((c) => bus.emit("selection", { ids: c.ids })),
    history.onChange(() => bus.emit("history", { canUndo: history.canUndo, canRedo: history.canRedo, undoLabel: history.undoLabel, redoLabel: history.redoLabel })),
    ctx.tools.onChange((id) => bus.emit("tool", { id })),
    () => selection.dispose(),
    () => history.dispose(),
  );

  if (!o.headless && typeof window !== "undefined") {
    const onResize = () => {
      const phone = matchMedia("(max-width: 760px), (max-height: 520px)").matches;
      if (phone !== env.phone) {
        env.phone = phone;
        emitEnv();
        bus.emit("layout", { phone });
      }
    };
    const onPad = () => {
      if (!env.gamepad) {
        env.gamepad = true;
        emitEnv();
      }
    };
    // skróty klawiszowe: polecenia z polem shortcut (poza polami tekstowymi i edytorem kodu)
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (t?.closest?.(".cm-editor, .monaco-editor")) return;
      const a = ctx.actions.byShortcut(comboFromEvent(e));
      if (!a) return;
      e.preventDefault();
      void ctx.run(a.id);
    };
    addEventListener("resize", onResize);
    addEventListener("gamepadconnected", onPad);
    addEventListener("keydown", onKey);
    disposers.push(() => {
      removeEventListener("resize", onResize);
      removeEventListener("gamepadconnected", onPad);
      removeEventListener("keydown", onKey);
    });
  }

  return {
    ctx,
    dispose() {
      for (const d of disposers.splice(0).reverse()) {
        try {
          d();
        } catch (e) {
          console.error("[studio3] błąd przy zamykaniu:", e);
        }
      }
      bus.clear();
    },
  };
}
