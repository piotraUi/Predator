// Wartości właściwości obiektów Studia 3D v2 (docs/studio3d-v2.md, rozdział 2).
// Wszystko jest zwykłym JSON-em, więc zapis, cofanie i współpraca nie potrzebują osobnych konwerterów.

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];
export interface UDim { Scale: number; Offset: number }
/** jak w shared/guiTree.ts: { X: { Scale, Offset }, Y: { Scale, Offset } } */
export interface UDim2 { X: UDim; Y: UDim }

/**
 * Typy właściwości:
 *  bool, int, number, string (jedna linia), text (wiele linii), color ("#rrggbb"), vec2/vec3 (tablice liczb),
 *  udim / udim2 (jak w GUI Roblox), enum (tekst z listy options), ref (id innego obiektu, "" = brak),
 *  asset (adres https, data URL albo id biblioteki, "" = brak), json (dowolny JSON), strings (lista tekstów)
 */
export type PropType =
  | "bool" | "int" | "number" | "string" | "text" | "color" | "vec2" | "vec3" | "udim" | "udim2"
  | "enum" | "ref" | "asset" | "json" | "strings";

export const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
export const MAX_STRING = 200_000;
export const MAX_ASSET = 12_000_000;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export function cloneValue<T extends JsonValue>(v: T): T {
  return v !== null && typeof v === "object" ? (JSON.parse(JSON.stringify(v)) as T) : v;
}

/** równość głęboka dla wartości JSON (kolejność kluczy nie ma znaczenia) */
export function valueEquals(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === (b as unknown[]).length && a.every((x, i) => valueEquals(x, (b as unknown[])[i]));
  const ka = Object.keys(a as object), kb = Object.keys(b as object);
  return ka.length === kb.length && ka.every((k) => valueEquals((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** czy to czysty JSON (bez NaN, funkcji, undefined, zbyt głęboki) */
export function isJson(v: unknown, depth = 0): v is JsonValue {
  if (depth > 12) return false;
  if (v === null || typeof v === "string" || typeof v === "boolean") return true;
  if (typeof v === "number") return Number.isFinite(v);
  if (Array.isArray(v)) return v.every((x) => isJson(x, depth + 1));
  if (isObj(v)) return Object.entries(v).every(([k, x]) => k !== "__proto__" && isJson(x, depth + 1));
  return false;
}

export interface Limits {
  min?: number;
  max?: number;
  step?: number;
  options?: readonly string[];
  /** "brak wartości" jest dozwolony: pusty tekst (color) albo pusta tablica [] (vec2 / vec3) */
  optional?: boolean;
}

const clamp = (n: number, lo = -Infinity, hi = Infinity) => Math.min(hi, Math.max(lo, n));

/** Sprawdza i poprawia wartość. Zwraca poprawioną wartość albo tekst błędu (po polsku). */
export function coerceValue(type: PropType, v: unknown, lim: Limits = {}): { ok: true; value: JsonValue } | { ok: false; error: string } {
  const bad = (error: string) => ({ ok: false as const, error });
  const good = (value: JsonValue) => ({ ok: true as const, value });
  switch (type) {
    case "bool":
      return typeof v === "boolean" ? good(v) : bad("oczekiwano prawda/fałsz");
    case "int":
    case "number": {
      if (!finite(v)) return bad("oczekiwano liczby");
      let n = clamp(v, lim.min, lim.max);
      if (type === "int") n = Math.round(n);
      return good(n);
    }
    case "string":
    case "text":
      return typeof v === "string" ? good(v.slice(0, MAX_STRING)) : bad("oczekiwano tekstu");
    case "color":
      if (typeof v === "string" && COLOR_RE.test(v)) return good(v.toLowerCase());
      return v === "" && lim.optional ? good("") : bad("kolor ma mieć postać #rrggbb");
    case "vec2":
    case "vec3": {
      const n = type === "vec2" ? 2 : 3;
      if (lim.optional && Array.isArray(v) && v.length === 0) return good([]);
      if (!Array.isArray(v) || v.length !== n || !v.every(finite)) return bad(`oczekiwano ${n} liczb`);
      return good(v.map((x) => clamp(x as number, lim.min, lim.max)));
    }
    case "udim":
      if (!isObj(v) || !finite(v.Scale ?? 0) || !finite(v.Offset ?? 0)) return bad("oczekiwano {Scale, Offset}");
      return good({ Scale: (v.Scale as number) ?? 0, Offset: (v.Offset as number) ?? 0 });
    case "udim2": {
      const ax = (a: unknown) => (isObj(a) && finite(a.Scale ?? 0) && finite(a.Offset ?? 0) ? { Scale: (a.Scale as number) ?? 0, Offset: (a.Offset as number) ?? 0 } : null);
      const x = isObj(v) ? ax(v.X) : null, y = isObj(v) ? ax(v.Y) : null;
      return x && y ? good({ X: x, Y: y }) : bad("oczekiwano {X:{Scale,Offset}, Y:{Scale,Offset}}");
    }
    case "enum":
      return typeof v === "string" && (!lim.options || lim.options.includes(v)) ? good(v) : bad(`dozwolone: ${(lim.options ?? []).join(", ")}`);
    case "ref":
      return typeof v === "string" && v.length <= 80 ? good(v) : bad("oczekiwano id obiektu");
    case "asset":
      return typeof v === "string" && v.length <= MAX_ASSET ? good(v) : bad("oczekiwano adresu albo danych");
    case "strings":
      return Array.isArray(v) && v.every((x) => typeof x === "string") ? good(v.slice(0, 200).map((s) => (s as string).slice(0, 200))) : bad("oczekiwano listy tekstów");
    case "json":
      return isJson(v) && v !== null ? good(cloneValue(v)) : bad("oczekiwano poprawnego JSON");
  }
}
