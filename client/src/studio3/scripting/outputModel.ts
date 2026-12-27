// Model okna Wyjście: filtrowanie, rozpoznawanie błędów skryptów ("Nazwa:linia: komunikat") i skoki do kodu.
import type { OutputLine } from "../context.ts";
import { parseLuaError } from "../../../../shared/scripting/instScripts.ts";
import type { InstanceTree } from "../../../../shared/inst/index.ts";

export type OutLevel = OutputLine["level"];
export interface OutputFilter {
  levels: ReadonlySet<OutLevel>;
  text: string;
}

export const ALL_LEVELS: OutLevel[] = ["info", "script", "warn", "error"];
export const LEVEL_LABELS: Record<OutLevel, string> = { info: "Informacje", script: "Skrypty", warn: "Ostrzeżenia", error: "Błędy" };

export function filterLines(lines: readonly OutputLine[], f: OutputFilter): OutputLine[] {
  const q = f.text.trim().toLowerCase();
  return lines.filter((l) => f.levels.has(l.level) && (!q || l.text.toLowerCase().includes(q) || (l.source ?? "").toLowerCase().includes(q)));
}

export function countByLevel(lines: readonly OutputLine[]): Record<OutLevel, number> {
  const c: Record<OutLevel, number> = { info: 0, script: 0, warn: 0, error: 0 };
  for (const l of lines) c[l.level]++;
  return c;
}

/** do jakiego skryptu i linii prowadzi wpis (po `source`/`line` albo po tekście błędu Lua) */
export function lineTarget(tree: InstanceTree, l: OutputLine): { id: string; line?: number } | null {
  const byName = (name: string) => tree.findAll((i) => i.isA("LuaSourceContainer") && i.name === name)[0];
  if (l.source) {
    const direct = tree.get(l.source) ?? byName(l.source);
    if (direct) return { id: direct.id, line: l.line };
  }
  const p = parseLuaError(l.text);
  if (p) {
    // fragment "Nazwa#abcd" = skrypt o powtórzonej nazwie (końcówka id)
    const [name, tail] = p.chunk.split("#");
    const hit = tail ? tree.findAll((i) => i.isA("LuaSourceContainer") && i.name === name && i.id.endsWith(tail))[0] : byName(p.chunk);
    if (hit) return { id: hit.id, line: p.line };
  }
  return null;
}
