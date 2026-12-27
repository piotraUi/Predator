// Panel Właściwości - czysta logika (bez DOM): wspólne właściwości zaznaczonych obiektów, wartości zmieszane,
// kategorie, szukanie, showIf, liczenie wyrażeń w polach liczbowych, zapis jako jeden krok cofania. Testy: propsLogic.test.ts.
import { InstError, classProps, cloneValue, getClass, valueEquals, type Instance, type InstanceTree, type JsonValue, type PropDef } from "../../../../shared/inst/index.ts";

export interface PropRow {
  def: PropDef;
  /** wartość pierwszego obiektu (gdy mixed = true, tylko podgląd) */
  value: JsonValue;
  /** obiekty mają różne wartości */
  mixed: boolean;
  /** przynajmniej jeden obiekt ma wartość różną od domyślnej */
  changed: boolean;
  /** pole tylko do odczytu */
  readonly: boolean;
}
export interface PropGroup {
  category: string;
  rows: PropRow[];
}

const CATEGORY_ORDER = ["Dane", "Transformacja", "Wygląd", "Tekst", "Fizyka", "Zachowanie"];
const CATEGORY_TITLE: Record<string, string> = {};

export const categoryTitle = (c: string) => CATEGORY_TITLE[c] ?? c;

/** wartość `name` u wszystkich obiektów: jedna wspólna albo zmieszana */
export function readValue(items: readonly Instance[], name: string): { value: JsonValue; mixed: boolean } {
  const first = items[0]?.get(name) ?? null;
  for (let k = 1; k < items.length; k++) if (!valueEquals(items[k].get(name) ?? null, first)) return { value: first, mixed: true };
  return { value: first, mixed: false };
}

/** Właściwość pokazuje się, gdy wszystkie obiekty mają ją (ta sama nazwa i typ), nie jest ukryta i spełnia showIf u każdego. */
export function groupProps(items: readonly Instance[], search = ""): PropGroup[] {
  if (!items.length) return [];
  const q = fold(search.trim());
  const lists = items.map((i) => classProps(i.className));
  const base = lists[0];
  const groups = new Map<string, PropRow[]>();
  for (const def of base) {
    if (def.hidden) continue;
    if (!lists.every((l) => l.some((d) => d.name === def.name && d.type === def.type))) continue;
    if (def.showIf && !items.every((i) => valueEquals(i.get(def.showIf!.prop) ?? null, def.showIf!.equals))) continue;
    if (q) {
      const hay = fold(`${def.name} ${def.label ?? ""} ${def.category}`);
      if (!q.split(/\s+/).every((w) => hay.includes(w))) continue;
    }
    const r = readValue(items, def.name);
    const row: PropRow = { def, value: r.value, mixed: r.mixed, changed: items.some((i) => i.isSet(def.name)), readonly: !!def.readonly };
    (groups.get(def.category) ?? groups.set(def.category, []).get(def.category)!).push(row);
  }
  const order = [...groups.keys()];
  order.sort((a, b) => {
    const ia = CATEGORY_ORDER.indexOf(a), ib = CATEGORY_ORDER.indexOf(b);
    if (ia >= 0 || ib >= 0) return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    return 0; // reszta zostaje w kolejności klasy (sort jest stabilny)
  });
  return order.map((category) => ({ category, rows: groups.get(category)! }));
}

export function fold(s: string): string {
  return s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ł/g, "l");
}

// ---------- liczby ----------
/** Liczy proste wyrażenie z pola liczbowego: 12, -3.5, 2*4, (1+2)/3, 1,5. Zwraca null, gdy to nie liczba. */
export function evalNumber(text: string): number | null {
  const t = text.trim().replace(/,/g, ".").replace(/\s+/g, "");
  if (!t || !/^[0-9+\-*/().eE]+$/.test(t)) return null;
  let p = 0;
  const peek = () => t[p];
  const num = (): number => {
    if (peek() === "(") {
      p++;
      const v = expr();
      if (peek() !== ")") throw new Error("nawias");
      p++;
      return v;
    }
    if (peek() === "-") return p++, -num();
    if (peek() === "+") return p++, num();
    const m = /^[0-9]*\.?[0-9]+(?:[eE][+-]?[0-9]+)?|^[0-9]+\.?/.exec(t.slice(p));
    if (!m) throw new Error("liczba");
    p += m[0].length;
    return parseFloat(m[0]);
  };
  const term = (): number => {
    let v = num();
    while (peek() === "*" || peek() === "/") {
      const op = t[p++];
      const r = num();
      v = op === "*" ? v * r : v / r;
    }
    return v;
  };
  const expr = (): number => {
    let v = term();
    while (peek() === "+" || peek() === "-") {
      const op = t[p++];
      const r = term();
      v = op === "+" ? v + r : v - r;
    }
    return v;
  };
  try {
    const v = expr();
    return p === t.length && Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}

/** ładny zapis liczby w polu (bez długich ogonów) */
export function fmtNumber(n: number, step?: number): string {
  if (!Number.isFinite(n)) return "0";
  const digits = step && step >= 1 ? 0 : 4;
  const s = n.toFixed(digits);
  return s.includes(".") ? s.replace(/0+$/, "").replace(/\.$/, "") : s;
}

// ---------- zapis ----------
/** Zapisuje wartość u wszystkich obiektów jako jeden krok cofania. Zwraca tekst błędu (po polsku) albo null. */
export function setValue(tree: InstanceTree, items: readonly Instance[], name: string, value: JsonValue, label?: string): string | null {
  let err: string | null = null;
  tree.batch(label ?? `Zmień ${name}`, () => {
    for (const i of items) {
      const e = tree.trySetProp(i, name, cloneValue(value));
      if (e && !err) err = e;
    }
  });
  return err;
}

/** zmienia jedną składową wektora (np. tylko X), zostawiając pozostałe wartości każdego obiektu */
export function setComponent(tree: InstanceTree, items: readonly Instance[], name: string, index: number, n: number, label?: string): string | null {
  let err: string | null = null;
  tree.batch(label ?? `Zmień ${name}`, () => {
    for (const i of items) {
      const cur = i.get(name);
      if (!Array.isArray(cur)) continue;
      const next = [...cur] as JsonValue[];
      next[index] = n;
      const e = tree.trySetProp(i, name, next);
      if (e && !err) err = e;
    }
  });
  return err;
}

/** zmienia jedno pole obiektu {Scale,Offset} / udim2 u wszystkich (np. "X.Scale") */
export function setPath(tree: InstanceTree, items: readonly Instance[], name: string, path: string[], n: number): string | null {
  let err: string | null = null;
  tree.batch(`Zmień ${name}`, () => {
    for (const i of items) {
      const cur = cloneValue((i.get(name) ?? {}) as JsonValue) as Record<string, JsonValue>;
      let o: Record<string, JsonValue> = cur;
      for (let k = 0; k < path.length - 1; k++) {
        const nx = o[path[k]];
        o = (o[path[k]] = typeof nx === "object" && nx && !Array.isArray(nx) ? nx : {}) as Record<string, JsonValue>;
      }
      o[path[path.length - 1]] = n;
      const e = tree.trySetProp(i, name, cur);
      if (e && !err) err = e;
    }
  });
  return err;
}

export function resetValue(tree: InstanceTree, items: readonly Instance[], name: string): void {
  tree.batch(`Przywróć ${name}`, () => {
    for (const i of items) if (i.isSet(name)) tree.resetProp(i, name);
  });
}

// ---------- atrybuty ----------
export interface AttrRow {
  name: string;
  value: JsonValue;
  mixed: boolean;
  /** liczba obiektów, które mają ten atrybut */
  count: number;
}
const isTech = (n: string) => n.startsWith("_");

/** atrybuty wspólne wszystkim (nazwa + typ); wartość zmieszana, gdy się różnią */
export function listAttributes(items: readonly Instance[]): AttrRow[] {
  if (!items.length) return [];
  const names = Object.keys(items[0].attributes).filter((n) => !isTech(n));
  const out: AttrRow[] = [];
  for (const name of names) {
    if (!items.every((i) => name in i.attributes && kindOf(i.attributes[name]) === kindOf(items[0].attributes[name]))) continue;
    const first = items[0].attributes[name];
    out.push({ name, value: first, mixed: items.some((i) => !valueEquals(i.attributes[name], first)), count: items.length });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, "pl"));
}

export type AttrKind = "bool" | "number" | "string" | "color" | "vec3" | "json";
export function kindOf(v: JsonValue | undefined): AttrKind {
  if (typeof v === "boolean") return "bool";
  if (typeof v === "number") return "number";
  if (typeof v === "string") return /^#[0-9a-fA-F]{6}$/.test(v) ? "color" : "string";
  if (Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === "number")) return "vec3";
  return "json";
}
export const ATTR_DEFAULTS: Record<Exclude<AttrKind, "json">, JsonValue> = { bool: false, number: 0, string: "", color: "#ffffff", vec3: [0, 0, 0] };

export function validAttrName(tree: InstanceTree, items: readonly Instance[], name: string): string | null {
  void tree;
  if (!name.trim()) return "podaj nazwę atrybutu";
  if (name.startsWith("_")) return "nazwy zaczynające się od _ są techniczne";
  if (name.length > 60) return "nazwa jest za długa";
  if (items.some((i) => name in i.attributes)) return "taki atrybut już jest";
  return null;
}

export function setAttribute(tree: InstanceTree, items: readonly Instance[], name: string, value: JsonValue): string | null {
  try {
    tree.batch(`Atrybut ${name}`, () => items.forEach((i) => tree.setAttr(i, name, value)));
    return null;
  } catch (e) {
    if (e instanceof InstError) return e.message;
    throw e;
  }
}

/** nagłówek panelu: "Klocek" albo "3 obiekty (Klocek, Model)" */
export function selectionTitle(items: readonly Instance[]): string {
  if (!items.length) return "";
  if (items.length === 1) return items[0].name;
  const classes = [...new Set(items.map((i) => getClass(i.className).label))];
  const n = items.length;
  const noun = n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14) ? "obiekty" : "obiektów";
  return `${n} ${noun} (${classes.slice(0, 3).join(", ")}${classes.length > 3 ? "…" : ""})`;
}
