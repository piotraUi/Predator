// Uruchamianie skryptów z drzewa obiektów: które skrypty działają, w jakiej kolejności i z jakim `script`.
// Zasady (docs/studio3d-v2.md, rozdział 4): miejsce w drzewie decyduje o zakresie; Script = serwer, LocalScript = gracz,
// ModuleScript tylko przez require; skrypt w Place działa tylko w tym miejscu (chyba że AllPlaces); Enabled = false nie startuje.
import type { Instance, InstanceTree } from "../inst/instance.ts";
import type { LuaEngine } from "./lua.ts";
import { scriptPrefix, type InstRuntime } from "./instRuntime.ts";

export type ScriptSide = "server" | "client";

/** magazyny i miejsca, w których skrypty tylko leżą (nie działają same) */
const INERT_SERVICES = new Set(["ReplicatedStorage", "ServerStorage", "StarterGui", "StarterPack"]);

/** po której stronie działa skrypt (null = w ogóle nie działa sam: moduł albo leży w magazynie) */
export function scriptSide(tree: InstanceTree, s: Instance): ScriptSide | null {
  if (s.className === "ModuleScript") return null;
  const svc = tree.ancestors(s).find((a) => a.parent === tree.root);
  if (!svc || INERT_SERVICES.has(svc.className)) return null;
  if (s.className === "LocalScript") return svc.className === "ServerScriptService" ? null : "client";
  if (s.className === "Script") return s.str("RunContext") === "client" ? "client" : svc.className === "StarterPlayer" ? null : "server";
  return null;
}

/** czy skrypt jest w miejscu, które jest teraz aktywne */
export function scriptInPlace(tree: InstanceTree, s: Instance, place: string | undefined): boolean {
  if (s.bool("AllPlaces")) return true;
  const p = tree.ancestors(s).find((a) => a.className === "Place");
  return (p?.id ?? undefined) === place;
}

/** Skrypty do uruchomienia po tej stronie, w kolejności: najpierw stara kolejność (_order), potem kolejność drzewa */
export function collectScripts(tree: InstanceTree, side: ScriptSide, place?: string): Instance[] {
  const all = tree.ofClass("LuaSourceContainer");
  const ordered = all
    .map((s, i) => ({ s, i, o: typeof s.attributes._order === "number" ? (s.attributes._order as number) : Infinity }))
    .sort((a, b) => (a.o === b.o ? a.i - b.i : a.o - b.o))
    .map((x) => x.s);
  return ordered.filter((s) => s.bool("Enabled", true) && scriptSide(tree, s) === side && scriptInPlace(tree, s, place));
}

export interface RunningScripts {
  readonly started: ReadonlySet<string>;
  /** obiekt skryptu, z którego pochodzi komunikat błędu "nazwa:linia: ..." (albo undefined) */
  scriptOfChunk(chunk: string): string | undefined;
  stop(): void;
}

/**
 * Uruchamia skrypty z drzewa w silniku, który ma już zainstalowane API obiektów (installInstanceApi).
 * Nowe skrypty (wstawione do gry, włączone `Enabled = true`) startują same - jak w Robloxie.
 */
export function runTreeScripts(engine: LuaEngine, rt: InstRuntime): RunningScripts {
  const tree = rt.tree;
  const started = new Set<string>();
  const used = new Map<string, string>();

  const chunkName = (s: Instance) => {
    let name = s.name.replace(/[^\p{L}\p{N}_ .-]/gu, "_") || s.className;
    if (used.has(name) && used.get(name) !== s.id) name = `${name}#${s.id.slice(-4)}`;
    used.set(name, s.id);
    rt.chunks.set(name, s.id);
    return name;
  };
  const start = (s: Instance) => {
    if (started.has(s.id)) return;
    started.add(s.id);
    const parent = s.parent && s.parent.parent && s.parent.isA("BasePart") ? s.parent.name : "";
    engine.runScript(chunkName(s), scriptPrefix(s.id) + s.str("Source"), parent);
  };
  const eligible = (s: Instance) => s.isA("LuaSourceContainer") && s.bool("Enabled", true) && scriptSide(tree, s) === rt.side && scriptInPlace(tree, s, rt.place);

  for (const s of collectScripts(tree, rt.side, rt.place)) start(s);

  const off = rt.onTreeChange((ev, origin) => {
    void origin;
    if (ev.t === "create") {
      const root = tree.get(ev.node.id);
      if (!root) return;
      for (const i of [root, ...tree.descendants(root)]) if (eligible(i)) start(i);
    } else if (ev.t === "move") {
      const i = tree.get(ev.id);
      if (!i) return;
      for (const d of [i, ...tree.descendants(i)]) if (eligible(d)) start(d);
    } else if (ev.t === "prop" && ev.name === "Enabled") {
      const i = tree.get(ev.id);
      if (i && eligible(i)) start(i);
    }
  });

  return {
    started,
    scriptOfChunk: (chunk) => rt.chunks.get(chunk),
    stop: off,
  };
}

/** wyciąga z komunikatu błędu Lua "nazwa:linia: tekst" nazwę fragmentu kodu i numer linii */
export function parseLuaError(text: string): { chunk: string; line: number; message: string } | null {
  const m = /^(?:err:)?(.{1,120}?):(\d+): ([\s\S]*)$/.exec(text.trim());
  if (!m) return null;
  return { chunk: m[1], line: parseInt(m[2], 10), message: m[3] };
}
