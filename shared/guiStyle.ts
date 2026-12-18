// Arkusz stylów GUI (jak StyleSheet w Robloxie, ale prosty): reguły ustawiają właściwości wszystkim pasującym elementom,
// a własne właściwości elementu zawsze wygrywają. Selektory:
//   "TextButton"      klasa            ".glowny"   znacznik (Tags: "glowny duzy")
//   "#Zamknij"        nazwa elementu   "TextButton.glowny"  klasa + znacznik
// Wygrywa dokładniejszy selektor (nazwa > klasa+znacznik > znacznik > klasa), przy remisie późniejsza reguła.
import type { GuiNode } from "./guiTree.ts";
import { cleanLuaValue, type LuaValue } from "./scripting/lua.ts";

export interface StyleRule {
  sel: string;
  props: Record<string, LuaValue>;
}

export const MAX_STYLE_RULES = 80;

export function sanitizeStyles(raw: unknown): StyleRule[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: StyleRule[] = [];
  for (const r of raw.slice(0, MAX_STYLE_RULES)) {
    const o = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
    const sel = typeof o.sel === "string" ? o.sel.trim().slice(0, 60) : "";
    if (!sel || !/^[#.]?[A-Za-z0-9_ąćęłńóśźżĄĆĘŁŃÓŚŹŻ-]+(\.[A-Za-z0-9_-]+)?$/.test(sel)) continue;
    const props: Record<string, LuaValue> = {};
    for (const [k, v] of Object.entries((o.props && typeof o.props === "object" ? o.props : {}) as object).slice(0, 60)) if (k !== "__proto__") props[k.slice(0, 40)] = cleanLuaValue(v, 2000);
    out.push({ sel, props });
  }
  return out.length ? out : undefined;
}

const tagsOf = (n: GuiNode) => String(n.props.Tags ?? "").split(/\s+/).filter(Boolean);

function specificity(sel: string): number {
  if (sel.startsWith("#")) return 4;
  if (sel.startsWith(".")) return 2;
  return sel.includes(".") ? 3 : 1;
}

function matches(sel: string, n: GuiNode): boolean {
  if (sel.startsWith("#")) return n.name === sel.slice(1);
  if (sel.startsWith(".")) return tagsOf(n).includes(sel.slice(1));
  const [cls, tag] = sel.split(".");
  return n.cls === cls && (!tag || tagsOf(n).includes(tag));
}

/** drzewo z nałożonymi regułami (kopie węzłów tylko tam, gdzie coś się zmienia) */
export function applyStyles(nodes: GuiNode[], rules: StyleRule[] | undefined): GuiNode[] {
  if (!rules?.length) return nodes;
  const ordered = rules.map((r, i) => ({ r, i, s: specificity(r.sel) })).sort((a, b) => a.s - b.s || a.i - b.i);
  return nodes.map((n) => {
    let merged: Record<string, LuaValue> | null = null;
    for (const { r } of ordered)
      if (matches(r.sel, n)) merged = { ...(merged ?? {}), ...r.props };
    return merged ? { ...n, props: { ...merged, ...n.props } } : n;
  });
}
