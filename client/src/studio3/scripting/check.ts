// Sprawdzanie składni skryptu (te same reguły co w grze: Lua 5.3 + składnia Luau przez fromLuau).
import { luaSyntaxError } from "../../../../shared/scripting/lua.ts";

export interface ScriptProblem {
  line: number;
  message: string;
}

/** błędy składni jako lista (Lua zgłasza pierwszy błąd) */
export function checkSource(source: string): ScriptProblem[] {
  if (!source.trim()) return [];
  const e = luaSyntaxError(source, "skrypt");
  if (!e) return [];
  const m = /^skrypt:(\d+): ([\s\S]*)$/.exec(e);
  return [{ line: m ? parseInt(m[1], 10) : 1, message: (m ? m[2] : e).replace(/near '<\\\d+>'/, "przy nieznanym znaku") }];
}
