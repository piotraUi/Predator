// Rejestr klas obiektów: właściwości (typ, domyślna wartość, kategoria), dziedziczenie i zasady rodzica.
// Klasy dopisuje się w shared/inst/classes/*.ts przez registerClass (każdy pakiet ma swój plik).
import { coerceValue, type JsonValue, type Limits, type PropType } from "./value.ts";

export interface PropDef extends Limits {
  name: string;
  type: PropType;
  default: JsonValue;
  /** nazwa kategorii w panelu Właściwości, np. "Dane", "Wygląd", "Transformacja", "Fizyka", "Tekst", "Zachowanie" */
  category: string;
  /** nazwa po polsku w panelu (brak = name) */
  label?: string;
  description?: string;
  /** panel pokazuje, ale nie pozwala zmieniać (zmienia je tylko kod) */
  readonly?: boolean;
  /** ukryta w panelu (dane techniczne), nadal się zapisuje */
  hidden?: boolean;
  /** pokazuj tylko, gdy inna właściwość ma tę wartość */
  showIf?: { prop: string; equals: JsonValue };
  /** dawne nazwy tej właściwości (przy wczytywaniu starych zapisów, bez podnoszenia wersji formatu) */
  aliases?: string[];
}

/** kategorie klas w oknie "Wstaw obiekt" i Toolboksie */
export type ClassCategory = "Usługi" | "Zachowanie" | "Obiekty" | "Fizyka" | "GUI" | "Skrypty" | "Efekty" | "Dźwięk" | "Dane" | "Narzędzia";

export interface ClassDef {
  name: string;
  /** klasa bazowa (dziedziczy właściwości i zasady) */
  extends?: string;
  /** nazwa po polsku w Eksploratorze i menu */
  label: string;
  /** id ikony (patrz docs/studio3d-v2.md, rozdział 2.4); brak = ikona klasy bazowej */
  icon?: string;
  category: ClassCategory;
  description?: string;
  props?: PropDef[];
  /** klasy (lub klasy bazowe), pod którymi wolno ją umieścić; domyślnie dziedziczone, a na końcu ["*"] = gdziekolwiek poza DataModel */
  allowedParents?: string[];
  /** klasa nie ma dzieci (liść) */
  leaf?: boolean;
  /** nie da się jej utworzyć (klasa bazowa) */
  abstract?: boolean;
  /** usługa: jedna sztuka bezpośrednio w DataModel, nie da się jej usunąć ani przenieść */
  service?: boolean;
  /** pokazuj w oknie "Wstaw" (domyślnie tak dla nieabstrakcyjnych nie-usług) */
  insertable?: boolean;
  /** akceptuje dowolne dodatkowe właściwości (JSON) bez schematu - na czas, gdy pakiet jeszcze nie opisał klasy */
  open?: boolean;
  /** dawne nazwy klasy */
  aliases?: string[];
}

const classes = new Map<string, ClassDef>();
const aliasToClass = new Map<string, string>();
const propCache = new Map<string, PropDef[]>();

export function registerClass(def: ClassDef): void {
  if (classes.has(def.name)) throw new Error(`klasa ${def.name} jest już zarejestrowana`);
  classes.set(def.name, def);
  for (const a of def.aliases ?? []) aliasToClass.set(a, def.name);
  propCache.clear();
}

/** nazwa kanoniczna klasy (rozwiązuje aliasy) albo undefined */
export function resolveClassName(name: string): string | undefined {
  if (classes.has(name)) return name;
  return aliasToClass.get(name);
}
export const hasClass = (name: string) => resolveClassName(name) !== undefined;
export function getClass(name: string): ClassDef {
  const n = resolveClassName(name);
  const c = n ? classes.get(n) : undefined;
  if (!c) throw new Error(`nie ma klasy „${name}”`);
  return c;
}
export const classNames = () => [...classes.keys()];
export const allClasses = () => [...classes.values()];

/** łańcuch dziedziczenia od klasy do korzenia: ["Part", "BasePart", "Instance"] */
export function ancestry(name: string): string[] {
  const out: string[] = [];
  for (let c: ClassDef | undefined = getClass(name); c; c = c.extends ? getClass(c.extends) : undefined) {
    out.push(c.name);
    if (out.length > 20) throw new Error(`pętla dziedziczenia w ${name}`);
  }
  return out;
}

/** czy klasa `name` to `ancestor` albo po niej dziedziczy (jak IsA) */
export function isA(name: string, ancestor: string): boolean {
  const a = resolveClassName(ancestor);
  return a !== undefined && hasClass(name) && ancestry(name).includes(a);
}

/** wszystkie właściwości klasy: najpierw klasy bazowe, potem własne (własne zasłaniają bazowe o tej samej nazwie) */
export function classProps(name: string): PropDef[] {
  const key = resolveClassName(name) ?? name;
  const hit = propCache.get(key);
  if (hit) return hit;
  const byName = new Map<string, PropDef>();
  for (const cn of ancestry(key).reverse()) for (const p of getClass(cn).props ?? []) byName.set(p.name, p);
  const out = [...byName.values()];
  propCache.set(key, out);
  return out;
}

export function propDef(className: string, prop: string): PropDef | undefined {
  const direct = classProps(className).find((p) => p.name === prop);
  if (direct) return direct;
  return classProps(className).find((p) => p.aliases?.includes(prop));
}

export function defaultValue(className: string, prop: string): JsonValue | undefined {
  return propDef(className, prop)?.default;
}

export const isService = (name: string) => getClass(name).service === true;
export const isInsertable = (name: string) => {
  const c = getClass(name);
  return !c.abstract && !c.service && c.insertable !== false;
};

/** efektywna lista rodziców klasy: własna albo odziedziczona; ["*"] gdy nigdzie nie ograniczona */
export function allowedParents(name: string): string[] {
  for (const cn of ancestry(name)) {
    const ap = getClass(cn).allowedParents;
    if (ap) return ap;
  }
  return ["*"];
}

/** czy obiekt klasy `child` wolno wstawić pod obiekt klasy `parent` */
export function canParent(parent: string, child: string): boolean {
  const pc = getClass(parent), cc = getClass(child);
  if (cc.service) return parent === "DataModel";
  if (parent === "DataModel") return false;
  if (isLeaf(parent)) return false;
  void pc;
  return allowedParents(child).some((a) => a === "*" || isA(parent, a));
}

export function isLeaf(name: string): boolean {
  return ancestry(name).some((c) => getClass(c).leaf === true);
}

/** sprawdza wartość właściwości według schematu klasy; klasy "open" przyjmują dowolny JSON dla nieznanych nazw */
export function coerceProp(className: string, prop: string, value: unknown): { ok: true; value: JsonValue } | { ok: false; error: string } {
  const def = propDef(className, prop);
  if (!def) {
    if (ancestry(className).some((c) => getClass(c).open)) return coerceValue("json", value);
    return { ok: false, error: `klasa ${className} nie ma właściwości „${prop}”` };
  }
  if (def.readonly) return { ok: false, error: `właściwość „${prop}” jest tylko do odczytu` };
  return coerceValue(def.type, value, def);
}

/** klasy, które wolno wstawić pod `parentClass` (dla menu "Wstaw") */
export function insertableUnder(parentClass: string): ClassDef[] {
  return allClasses().filter((c) => isInsertable(c.name) && canParent(parentClass, c.name));
}

/** Dopisuje właściwości do już zarejestrowanej klasy (np. pakiet fizyki dodaje pola do BasePart w swoim pliku). */
export function extendClass(name: string, props: PropDef[]): void {
  const c = getClass(name);
  for (const p of props) {
    if ((c.props ?? []).some((x) => x.name === p.name)) throw new Error(`${name}.${p.name} już istnieje - użyj patchProp`);
  }
  c.props = [...(c.props ?? []), ...props];
  propCache.clear();
}

/** Zmienia opis istniejącej właściwości (np. dodaje opcje do enum Material). Nie zmienia nazwy ani typu. */
export function patchProp(className: string, prop: string, patch: Partial<Omit<PropDef, "name" | "type">>): void {
  const c = getClass(className);
  const i = (c.props ?? []).findIndex((x) => x.name === prop);
  if (i < 0) throw new Error(`${className}.${prop} nie istnieje w tej klasie (zmień w klasie, która ją definiuje)`);
  c.props![i] = { ...c.props![i], ...patch };
  propCache.clear();
}
