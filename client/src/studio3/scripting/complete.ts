// Autouzupełnianie w edytorze skryptów - z prawdziwego API (instApiDesc.ts) i prawdziwego drzewa obiektów.
// Bez DOM: completeAt(źródło, pozycja, kontekst) -> lista podpowiedzi.
import type { Instance, InstanceTree } from "../../../../shared/inst/index.ts";
import { classNames, hasClass, propDef } from "../../../../shared/inst/schema.ts";
import { API_GLOBALS, API_STATICS, apiMembers, EASING_STYLES, ENUM_NAMES, type ApiMember } from "../../../../shared/scripting/instApiDesc.ts";
import { LUA_HELP } from "../../../../shared/luaHelp.ts";
import { KEYWORDS } from "./highlight.ts";

export type CompletionKind = "method" | "property" | "event" | "function" | "class" | "keyword" | "variable" | "child" | "enum" | "service";
export interface Completion {
  label: string;
  kind: CompletionKind;
  /** podpis / krótki opis obok nazwy */
  detail: string;
  doc: string;
}
export interface CompletionResult {
  /** od jakiej pozycji zamieniamy wpisane słowo */
  from: number;
  items: Completion[];
}
export interface CompleteContext {
  tree?: InstanceTree;
  /** skrypt, który edytujemy (script = on) */
  scriptId?: string;
}

const SERVICES = ["Workspace", "Players", "Lighting", "ReplicatedStorage", "ServerStorage", "ServerScriptService", "StarterGui", "StarterPack", "StarterPlayer", "SoundService", "Teams", "TweenService", "RunService", "CollectionService", "PathfindingService", "Debris", "UserInputService", "DataStoreService"];

/** nazwy starych funkcji (setColor, onTouch...) wyciągnięte z listy pomocy */
const LEGACY: { name: string; sig: string; doc: string }[] = (() => {
  const seen = new Map<string, { name: string; sig: string; doc: string }>();
  for (const [code, doc] of LUA_HELP) {
    const m = /^([A-Za-z_]\w*)\(/.exec(code);
    if (m && !seen.has(m[1])) seen.set(m[1], { name: m[1], sig: code, doc });
  }
  return [...seen.values()];
})();

const toItem = (m: ApiMember): Completion => ({
  label: m.name,
  kind: m.kind === "method" ? "method" : m.kind === "event" ? "event" : m.kind === "function" ? "function" : "property",
  detail: m.sig,
  doc: m.doc,
});

// ---------- typy wyrażeń ----------
interface Ty {
  cls: string;
  inst?: Instance;
  /** to tabela statyczna (Instance, Vector3...) a nie obiekt */
  stat?: boolean;
  list?: boolean;
}

/** lokalne zmienne skryptu: nazwa -> wyrażenie, którym zostały zainicjowane */
export function scanLocals(src: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const x of src.matchAll(/\blocal\s+([A-Za-z_]\w*)\s*(?::\s*[\w.?]+\s*)?=\s*([^\n;]+)/g)) m.set(x[1], x[2].trim());
  for (const x of src.matchAll(/\bfor\s+(?:[A-Za-z_]\w*)\s*,\s*([A-Za-z_]\w*)\s+in\s+(?:ipairs|pairs)\(([^)\n]+)\)/g)) m.set(x[1], x[2].trim() + ":each");
  return m;
}

/** czyta łańcuch Nazwa.Pole:Metoda("x").Inne */
function splitChain(expr: string): { head: string; segs: { op: "." | ":"; name: string; arg?: string }[] } | null {
  const m = /^\s*([A-Za-z_]\w*)\s*((?:\s*[.:]\s*[A-Za-z_]\w*\s*(?:\((?:[^()]|\([^()]*\))*\))?)*)\s*$/.exec(expr);
  if (!m) return null;
  const segs: { op: "." | ":"; name: string; arg?: string }[] = [];
  for (const s of m[2].matchAll(/([.:])\s*([A-Za-z_]\w*)\s*(?:\(((?:[^()]|\([^()]*\))*)\))?/g)) {
    const arg = /^\s*["']([^"']*)["']/.exec(s[3] ?? "")?.[1];
    segs.push({ op: s[1] as "." | ":", name: s[2], arg });
  }
  return { head: m[1], segs };
}

export function resolveType(expr: string, locals: Map<string, string>, ctx: CompleteContext, depth = 0): Ty | null {
  if (depth > 6) return null;
  const tree = ctx.tree;
  const chain = splitChain(expr);
  if (!chain) return null;
  let cur: Ty | null = null;
  const h = chain.head;
  let segs = chain.segs;
  if (h === "game" && tree) cur = { cls: "DataModel", inst: tree.root };
  else if (h === "workspace" || h === "Workspace") cur = tree ? { cls: "Workspace", inst: tree.service("Workspace") } : { cls: "Workspace" };
  else if (h === "script") cur = ctx.scriptId && tree?.get(ctx.scriptId) ? { cls: tree.get(ctx.scriptId)!.className, inst: tree.get(ctx.scriptId)! } : { cls: "LuaSourceContainer" };
  else if (h === "Instance" && segs[0]?.name === "new") {
    const cn = segs[0].arg;
    cur = { cls: cn && hasClass(cn) ? cn : "Instance" };
    segs = segs.slice(1);
  } else if (API_STATICS.some((t) => t.name === h)) cur = { cls: h, stat: true };
  else if (locals.has(h)) {
    const init = locals.get(h)!;
    if (init.endsWith(":each")) {
      const t = resolveType(init.slice(0, -5), locals, ctx, depth + 1);
      cur = t?.list ? { cls: "Instance", list: false } : null;
    } else cur = resolveType(init, locals, ctx, depth + 1);
  } else return null;
  for (const s of segs) {
    if (!cur) return null;
    const here: Ty = cur;
    if (here.stat) {
      cur = { cls: s.name === "new" && s.arg && hasClass(s.arg) ? s.arg : here.cls };
      continue;
    }
    if (s.name === "GetService" || s.name === "FindService") {
      const svc = s.arg && tree ? tree.root.children.find((c) => c.name === s.arg) : undefined;
      cur = svc ? { cls: svc.className, inst: svc } : { cls: s.arg ?? "Instance" };
    } else if (s.name === "FindFirstChild" || s.name === "WaitForChild") {
      const c = s.arg && here.inst && tree ? tree.findFirstChild(here.inst, s.arg) : undefined;
      cur = c ? { cls: c.className, inst: c } : { cls: "Instance" };
    } else if (s.name === "FindFirstChildOfClass" || s.name === "FindFirstChildWhichIsA") cur = { cls: s.arg && hasClass(s.arg) ? s.arg : "Instance" };
    else if (s.name === "Clone") cur = { cls: here.cls };
    else if (s.name === "GetChildren" || s.name === "GetDescendants") cur = { cls: "Instance", list: true };
    else if (s.name === "Parent") cur = here.inst?.parent ? { cls: here.inst.parent.className, inst: here.inst.parent } : { cls: "Instance" };
    else {
      const child = here.inst && tree ? tree.findFirstChild(here.inst, s.name) : undefined;
      const mem = apiMembers(here.cls).find((m) => m.name === s.name);
      if (mem && mem.kind !== "event") {
        cur = mem.returns ? { cls: mem.returns, list: mem.list } : propDef(here.cls, s.name)?.type === "vec3" ? { cls: "Vector3" } : null;
      } else if (child) cur = { cls: child.className, inst: child };
      else cur = null;
    }
  }
  return cur;
}

// ---------- podpowiedzi ----------
function memberItems(ty: Ty, ctx: CompleteContext): Completion[] {
  if (ty.stat) {
    const t = API_STATICS.find((x) => x.name === ty.cls);
    return (t?.members ?? []).map((m) => ({ label: m.name, kind: m.kind === "constant" ? "property" : "function", detail: m.sig, doc: m.doc }) as Completion);
  }
  if (ty.list) return [];
  const items: Completion[] = apiMembers(ty.cls).map(toItem);
  if (ty.inst && ctx.tree) {
    const have = new Set(items.map((i) => i.label));
    for (const c of ty.inst.children) {
      if (/^[A-Za-z_]\w*$/.test(c.name) && !have.has(c.name)) {
        items.push({ label: c.name, kind: "child", detail: c.className, doc: "obiekt w drzewie: " + ctx.tree.pathOf(c) });
        have.add(c.name);
      }
    }
  }
  return items;
}

function stringItems(call: string, ctx: CompleteContext): Completion[] | null {
  const cls = (names: string[]) => names.map((n) => ({ label: n, kind: "class", detail: "klasa", doc: "" }) as Completion);
  if (/GetService\($/.test(call)) return SERVICES.map((n) => ({ label: n, kind: "service", detail: "usługa", doc: "" }) as Completion);
  if (/Instance\.new\($/.test(call)) return cls(classNames().filter((n) => hasClass(n) && !["DataModel", "LuaSourceContainer", "UnknownInstance"].includes(n)));
  if (/(?:IsA|FindFirstChildOfClass|FindFirstChildWhichIsA|FindFirstAncestorOfClass|FindFirstAncestorWhichIsA|GetChildrenOfClass)\($/.test(call)) return cls(classNames());
  if (/(?:FindFirstChild|WaitForChild|FindFirstAncestor)\($/.test(call) && ctx.tree) {
    const names = new Set<string>();
    for (const i of ctx.tree.descendants()) if (i.parent && i.name.length < 40) names.add(i.name);
    return [...names].slice(0, 400).map((n) => ({ label: n, kind: "child", detail: "obiekt", doc: "" }) as Completion);
  }
  if (/require\($/.test(call) && ctx.tree) return ctx.tree.ofClass("ModuleScript").map((i) => ({ label: i.name, kind: "child", detail: "ModuleScript", doc: "" }) as Completion);
  return null;
}

function globalItems(src: string): Completion[] {
  const out: Completion[] = [];
  const seen = new Set<string>();
  const add = (c: Completion) => {
    if (!seen.has(c.label)) {
      seen.add(c.label);
      out.push(c);
    }
  };
  for (const k of KEYWORDS) add({ label: k, kind: "keyword", detail: "słowo kluczowe", doc: "" });
  for (const [name] of scanLocals(src)) add({ label: name, kind: "variable", detail: "zmienna", doc: "" });
  for (const x of src.matchAll(/\bfunction\s+([A-Za-z_]\w*)\s*\(/g)) add({ label: x[1], kind: "function", detail: "funkcja z tego skryptu", doc: "" });
  for (const g of API_GLOBALS) add({ label: g.name, kind: g.kind === "constant" ? "variable" : "function", detail: g.sig, doc: g.doc });
  for (const t of API_STATICS) add({ label: t.name, kind: "class", detail: t.doc, doc: "" });
  add({ label: "Enum", kind: "class", detail: "Enum.Nazwa.Wartość", doc: "listy wyboru" });
  for (const l of LEGACY) add({ label: l.name, kind: "function", detail: l.sig, doc: l.doc });
  for (const n of ["math", "string", "table", "os", "coroutine", "pairs", "ipairs", "tostring", "tonumber", "pcall", "type", "select", "setmetatable", "getmetatable", "assert", "error"]) add({ label: n, kind: "function", detail: "Lua", doc: "" });
  return out;
}

const score = (label: string, q: string) => {
  const l = label.toLowerCase(), s = q.toLowerCase();
  if (!s) return 1;
  if (l.startsWith(s)) return 3;
  if (l.includes(s)) return 2;
  let i = 0;
  for (const c of l) if (c === s[i]) i++;
  return i === s.length ? 1 : 0;
};
const rank = (items: Completion[], q: string) =>
  items
    .map((c) => ({ c, s: score(c.label, q) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.c.label.localeCompare(b.c.label))
    .map((x) => x.c);

const ENUM_VALUES: Record<string, string[]> = {
  EasingStyle: EASING_STYLES,
  EasingDirection: ["In", "Out", "InOut"],
  PlaybackState: ["Begin", "Playing", "Paused", "Completed", "Cancelled"],
  RaycastFilterType: ["Exclude", "Include"],
  PathStatus: ["Success", "NoPath"],
  Material: ["Plastic", "Neon", "Metal", "Glass", "Ice", "Wood", "Concrete"],
};

/** podpowiedzi dla kursora w `pos` */
export function completeAt(src: string, pos: number, ctx: CompleteContext = {}): CompletionResult {
  const before = src.slice(0, pos);
  const word = /[A-Za-z_\u00c0-\uffff][\w\u00c0-\uffff]*$/.exec(before)?.[0] ?? "";
  const from = pos - word.length;
  const lead = before.slice(0, from);
  // w tekście: GetService(" / Instance.new(" ...
  const str = /([\w.:]+\(\s*)(["'])([^"'\n]*)$/.exec(before);
  if (str) {
    const items = stringItems(str[1].replace(/\s+$/, ""), ctx);
    return { from: pos - str[3].length, items: items ? rank(items, str[3]).slice(0, 60) : [] };
  }
  if (/\bEnum\.$/.test(lead)) return { from, items: rank(ENUM_NAMES.map((n) => ({ label: n, kind: "enum", detail: "Enum", doc: "" }) as Completion), word) };
  const enm = /\bEnum\.([A-Za-z]+)\.$/.exec(lead);
  if (enm) return { from, items: rank((ENUM_VALUES[enm[1]] ?? []).map((n) => ({ label: n, kind: "enum", detail: `Enum.${enm[1]}`, doc: "" }) as Completion), word) };
  // po kropce / dwukropku
  const dot = /([.:])\s*$/.exec(lead);
  if (dot) {
    const exprText = lead.slice(0, lead.length - dot[0].length);
    const exprMatch = /([A-Za-z_]\w*(?:\s*[.:]\s*[A-Za-z_]\w*(?:\((?:[^()\n]|\([^()\n]*\))*\))?)*)\s*$/.exec(exprText);
    const ty = exprMatch ? resolveType(exprMatch[1], scanLocals(src), ctx) : null;
    if (!ty) return { from, items: [] };
    let items = memberItems(ty, ctx);
    if (dot[1] === ":") items = items.filter((i) => i.kind === "method" || i.kind === "function");
    else items = items.filter((i) => i.kind !== "method");
    return { from, items: rank(items, word).slice(0, 80) };
  }
  if (!word) return { from, items: [] };
  return { from, items: rank(globalItems(src), word).filter((c) => c.label !== word).slice(0, 60) };
}

/** opis elementu pod kursorem */
export function describeWord(word: string, cls?: string): string | null {
  if (cls && hasClass(cls)) {
    const m = apiMembers(cls).find((x) => x.name === word);
    if (m) return `${m.sig}\n${m.doc}`;
  }
  const g = API_GLOBALS.find((x) => x.name === word);
  if (g) return `${g.sig}\n${g.doc}`;
  const l = LEGACY.find((x) => x.name === word);
  return l ? `${l.sig}\n${l.doc}` : null;
}
