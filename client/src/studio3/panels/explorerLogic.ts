// Eksplorator - czysta logika (bez DOM): płaska lista wierszy z rozwinięciami i filtrem, reguły przeciągania, zaznaczanie zakresu,
// wybór miejsca dla nowego obiektu. Testy: explorerLogic.test.ts.
import { allowedParents, canParent, getClass, hasClass, isA, isInsertable, isLeaf, resolveClassName, topLevel, type Instance, type InstanceTree } from "../../../../shared/inst/index.ts";

export interface Row {
  inst: Instance;
  depth: number;
  hasKids: boolean;
  open: boolean;
  /** wiersz pasuje do filtra (przodkowie pasujących są tylko pokazani) */
  match: boolean;
}

/** małe litery bez polskich znaków - do szukania */
export function fold(s: string): string {
  return s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ł/g, "l");
}

export interface Filter {
  /** słowa; obiekt pasuje, gdy każde słowo jest w nazwie, klasie albo polskiej nazwie klasy */
  words: string[];
  /** "class:Part" - tylko ta klasa (i dziedziczące) */
  cls?: string;
}

export function parseFilter(text: string): Filter | null {
  const t = fold(text.trim());
  if (!t) return null;
  const f: Filter = { words: [] };
  for (const w of t.split(/\s+/)) {
    const m = /^(class|klasa|is):(.+)$/.exec(w);
    if (m) {
      const real = resolveByFold(m[2]);
      f.cls = real ?? "\u0000";
    } else f.words.push(w);
  }
  return f.words.length || f.cls ? f : null;
}

const classFold = new Map<string, string>();
function resolveByFold(s: string): string | undefined {
  if (!classFold.size) return undefined;
  return classFold.get(s);
}
/** uzupełnia słownik klas (wołane przy starcie panelu, bo klasy rejestrują się po załadowaniu modułów) */
export function indexClasses(names: Iterable<string>) {
  classFold.clear();
  for (const n of names) {
    classFold.set(fold(n), n);
    if (hasClass(n)) classFold.set(fold(getClass(n).label), n);
  }
}

export function matches(i: Instance, f: Filter): boolean {
  if (f.cls && !(hasClass(f.cls) && isA(i.className, f.cls))) return false;
  if (!f.words.length) return true;
  const hay = fold(i.name + " " + i.className + " " + (hasClass(i.className) ? getClass(i.className).label : ""));
  return f.words.every((w) => hay.includes(w));
}

export interface RowOptions {
  filter: Filter | null;
  /** id rozwiniętych obiektów */
  expanded: ReadonlySet<string>;
  /** limit wierszy (ochrona przed ogromnymi mapami przy filtrze) */
  limit?: number;
}

/** Płaska lista widocznych wierszy. Z filtrem: pasujące obiekty i ich przodkowie, wszystko rozwinięte. */
export function flatten(tree: InstanceTree, o: RowOptions): Row[] {
  const out: Row[] = [];
  const limit = o.limit ?? 20000;
  if (!o.filter) {
    const walk = (i: Instance, depth: number) => {
      if (out.length >= limit) return;
      const open = o.expanded.has(i.id) && i.children.length > 0;
      out.push({ inst: i, depth, hasKids: i.children.length > 0, open, match: true });
      if (open) for (const c of i.children) walk(c, depth + 1);
    };
    for (const s of tree.root.children) walk(s, 0);
    return out;
  }
  const f = o.filter;
  // zwraca true, gdy poddrzewo ma dopasowanie; wiersze dopisuje przed dziećmi
  const walk = (i: Instance, depth: number): boolean => {
    const mine = matches(i, f);
    const at = out.length;
    if (out.length < limit) out.push({ inst: i, depth, hasKids: false, open: false, match: mine });
    let any = false;
    for (const c of i.children) if (walk(c, depth + 1)) any = true;
    if (!mine && !any) {
      out.length = Math.min(out.length, at);
      // wycina także dopisane dzieci niedopasowane (nie ma ich: any=false)
      return false;
    }
    const row = out[at];
    if (row && row.inst === i) {
      row.hasKids = any;
      row.open = any;
    }
    return true;
  };
  for (const s of tree.root.children) walk(s, 0);
  return out;
}

/** wszyscy przodkowie obiektu (bez korzenia) - do rozwinięcia drogi do zaznaczonego */
export function pathIds(tree: InstanceTree, i: Instance): string[] {
  return tree.ancestors(i).filter((a) => a !== tree.root).map((a) => a.id);
}

/** zaznaczenie zakresu (Shift) między dwoma wierszami listy */
export function rangeIds(rows: readonly Row[], fromId: string, toId: string): string[] {
  const a = rows.findIndex((r) => r.inst.id === fromId);
  const b = rows.findIndex((r) => r.inst.id === toId);
  if (a < 0 || b < 0) return b >= 0 ? [rows[b].inst.id] : [];
  const [lo, hi] = a < b ? [a, b] : [b, a];
  return rows.slice(lo, hi + 1).map((r) => r.inst.id);
}

// ---------- przeciąganie ----------
export type DropPos = "before" | "inside" | "after";
export interface DropPlan {
  ok: boolean;
  /** nowy rodzic */
  parent?: Instance;
  /** miejsce wśród dzieci nowego rodzica (jak w tree.setParent: PO przeniesieniu liczy tree) */
  index?: number;
  reason?: string;
}

/** Sprawdza, czy zaznaczone obiekty wolno upuścić w tym miejscu. Nie zmienia drzewa. */
export function planDrop(tree: InstanceTree, dragged: readonly Instance[], target: Instance, pos: DropPos): DropPlan {
  const items = topLevel(tree, dragged);
  if (!items.length) return { ok: false, reason: "nic do przeniesienia" };
  if (items.some((i) => getClass(i.className).service)) return { ok: false, reason: "usług nie da się przenosić" };
  let parent: Instance;
  let index: number | undefined;
  if (pos === "inside") {
    parent = target;
  } else {
    if (!target.parent || target.parent === tree.root) return { ok: false, reason: "usługi są na stałe w grze" };
    parent = target.parent;
    index = tree.indexOf(target) + (pos === "after" ? 1 : 0);
  }
  if (items.some((i) => i === parent || tree.isDescendantOf(parent, i))) return { ok: false, reason: "obiekt nie może być w samym sobie" };
  for (const i of items) {
    if (!canParent(parent.className, i.className)) return { ok: false, reason: `${getClass(i.className).label} nie może być w obiekcie ${getClass(parent.className).label}` };
  }
  return { ok: true, parent, index };
}

/** Wykonuje plan jako jedną operację (jeden krok cofania). Zachowuje kolejność zaznaczonych jak w drzewie. */
export function applyDrop(tree: InstanceTree, dragged: readonly Instance[], plan: DropPlan): number {
  if (!plan.ok || !plan.parent) return 0;
  const items = topLevel(tree, dragged);
  // kolejność w drzewie (po ścieżce indeksów)
  const key = (i: Instance) => tree.ancestors(i).reverse().concat(i).map((x) => String(tree.indexOf(x)).padStart(6, "0")).join(".");
  items.sort((a, b) => (key(a) < key(b) ? -1 : 1));
  tree.batch(items.length === 1 ? `Przenieś ${items[0].name}` : `Przenieś ${items.length} obiektów`, () => {
    let at = plan.index;
    for (const i of items) {
      // index = miejsce PO przeniesieniu; gdy obiekt jest wcześniej w tym samym rodzicu, miejsce przesuwa się o 1
      if (at !== undefined && i.parent === plan.parent && tree.indexOf(i) < at) at--;
      tree.setParent(i, plan.parent!, at);
      if (at !== undefined) at++;
    }
  });
  return items.length;
}

// ---------- wstawianie ----------
/** Rodzic dla nowego obiektu klasy `cls`: zaznaczony (albo jego przodek), który go przyjmie; w ostateczności typowa usługa. */
export function defaultParentFor(tree: InstanceTree, cls: string, selected: readonly Instance[]): Instance | null {
  const name = resolveClassName(cls);
  if (!name) return null;
  for (const s of selected) {
    for (let p: Instance | null = s; p && p !== tree.root; p = p.parent) {
      if (!isLeaf(p.className) && canParent(p.className, name)) return p;
    }
  }
  const first = isA(name, "LocalScript") ? "StarterPlayer" : isA(name, "BaseScript") || isA(name, "Script") || isA(name, "ModuleScript") ? "ServerScriptService" : isA(name, "LayerCollector") || isA(name, "ScreenGui") ? "StarterGui" : "";
  if (first && canParent(first, name)) return tree.service(first);
  const prefer = ["Workspace", "ServerScriptService", "StarterGui", "ReplicatedStorage", "ServerStorage", "StarterPack", "SoundService", "StarterPlayer", "Places"];
  for (const s of prefer) if (canParent(s, name)) return tree.service(s);
  for (const s of tree.root.children) if (canParent(s.className, name)) return s;
  return null;
}

/** klasy do menu "Wstaw obiekt" pod rodzicem, pogrupowane po kategorii */
export function insertChoices(parentClass: string, all: readonly { name: string; label: string; category: string }[]): Map<string, { name: string; label: string }[]> {
  const out = new Map<string, { name: string; label: string }[]>();
  for (const c of all) {
    if (!hasClass(c.name) || !isInsertable(c.name) || !canParent(parentClass, c.name)) continue;
    (out.get(c.category) ?? out.set(c.category, []).get(c.category)!).push({ name: c.name, label: c.label });
  }
  for (const list of out.values()) list.sort((a, b) => a.label.localeCompare(b.label, "pl"));
  return out;
}

/** czy dziecko wolno wstawić gdziekolwiek (do ukrywania pustych pozycji menu) */
export const hasAnyParent = (cls: string) => hasClass(cls) && allowedParents(cls).length > 0;

/** unikalna nazwa wśród rodzeństwa: "Klocek", "Klocek 2"... */
export function uniqueSiblingName(parent: Instance, base: string): string {
  const taken = new Set(parent.children.map((c) => c.name));
  if (!taken.has(base)) return base;
  const stem = base.replace(/\s\d+$/, "");
  for (let n = 2; ; n++) if (!taken.has(`${stem} ${n}`)) return `${stem} ${n}`;
}
