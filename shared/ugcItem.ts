// Przedmioty graczy poza ubraniami: czapki, włosy i rzeczy na plecy (z klocków ze Studia albo z modelu .obj z Blendera)
// oraz animacje / tańce (z edytora animacji). Wspólne dla serwera i klienta: format danych, numery przedmiotów
// ("ugc-hat-12", "ugc-anim-7"), limity i sprawdzanie danych (serwer przyjmuje tylko to, co przejdzie validate*).
import { decodeMesh, sanitizeMeshes, type PartMesh } from "./meshes.ts";
import { sanitizeAnimation } from "./world.ts";
import type { AnimDef } from "./types.ts";

export type UgcItemKind = "hat" | "hair" | "back" | "anim";
export const UGC_ITEM_KINDS: UgcItemKind[] = ["hat", "hair", "back", "anim"];
/** gdzie się mocuje akcesorium: przy głowie (czapka, włosy) albo na plecach (środek tułowia) */
export const UGC_ATTACH: Record<Exclude<UgcItemKind, "anim">, "head" | "torso"> = { hat: "head", hair: "head", back: "torso" };
export const UGC_KIND_LABELS: Record<UgcItemKind, string> = { hat: "Czapka", hair: "Włosy", back: "Na plecy", anim: "Animacja / taniec" };
export const UGC_KIND_ICONS: Record<UgcItemKind, string> = { hat: "🎩", hair: "💇", back: "🎒", anim: "💃" };

export const UGC_ITEM_RE = /^ugc-(hat|hair|back|anim)-(\d{1,9})$/;
export const ugcItemIdOf = (kind: UgcItemKind, id: number) => `ugc-${kind}-${id}`;
export function parseUgcItemId(id: unknown): { kind: UgcItemKind; id: number } | null {
  if (typeof id !== "string") return null;
  const m = UGC_ITEM_RE.exec(id);
  if (!m) return null;
  const n = Number(m[2]);
  return n > 0 ? { kind: m[1] as UgcItemKind, id: n } : null;
}
export const isUgcAnimId = (id: unknown): id is string => parseUgcItemId(id)?.kind === "anim";

/** limity jednego akcesorium (serwer sprawdza dokładnie te same) */
export const UGC_ACC_LIMITS = {
  /** ile klocków */
  parts: 40,
  /** siatka z Blendera: najwięcej wierzchołków i trójkątów */
  meshPoints: 8000,
  meshTris: 6000,
  /** każdy punkt akcesorium najwyżej tyle jednostek od punktu mocowania (głowa ma 1.2) */
  extent: 4,
  /** najmniejszy i największy wymiar klocka */
  minSize: 0.02,
  maxSize: 6,
  /** cały zapis JSON */
  bytes: 400_000,
};
/** limity animacji gracza */
export const UGC_ANIM_LIMITS = { duration: 20, keyframes: 120, y: 3, bytes: 200_000 };

export type UgcShape = "box" | "sphere" | "cylinder" | "wedge";
const SHAPES: UgcShape[] = ["box", "sphere", "cylinder", "wedge"];
type V3 = [number, number, number];
/** klocek akcesorium: położenie i obrót (stopnie) względem punktu mocowania, wymiary w jednostkach postaci */
export interface UgcPart {
  shape: UgcShape;
  color: string;
  neon?: boolean;
  p: V3;
  s: V3;
  r: V3;
}
/** akcesorium: klocki i / albo jedna siatka (.obj z kolorami z .mtl) */
export interface UgcAccessory {
  v: 1;
  parts: UgcPart[];
  mesh?: { m: PartMesh; p: V3; s: V3; r: V3; color: string };
}

const COLOR = /^#[0-9a-fA-F]{6}$/;
const fin = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const vec = (v: unknown): V3 | null => (Array.isArray(v) && v.length === 3 && v.every(fin) ? [v[0], v[1], v[2]] : null);
const r3 = (v: number) => Math.round(v * 1000) / 1000;

type Result<T> = { ok: true; data: T } | { ok: false; error: string };

/** najdalszy punkt prostopadłościanu o środku p i wymiarach s (dowolnie obróconego) od punktu mocowania */
const reach = (p: V3, s: V3) => Math.hypot(...p) + Math.hypot(...s) / 2;

/** Sprawdza akcesorium od gracza: liczby skończone, limity klocków i trójkątów, rozmiar wokół punktu mocowania. */
export function validateUgcAccessory(raw: unknown): Result<UgcAccessory> {
  if (!raw || typeof raw !== "object") return { ok: false, error: "Brak danych akcesorium" };
  let json: string;
  try {
    json = JSON.stringify(raw);
  } catch {
    return { ok: false, error: "Nieprawidłowe dane akcesorium" };
  }
  if (json.length > UGC_ACC_LIMITS.bytes) return { ok: false, error: "Akcesorium jest za duże - uprość model" };
  const a = raw as Record<string, unknown>;
  const L = UGC_ACC_LIMITS;
  const partsIn = Array.isArray(a.parts) ? a.parts : [];
  if (partsIn.length > L.parts) return { ok: false, error: `Najwyżej ${L.parts} klocków w jednym akcesorium` };
  const parts: UgcPart[] = [];
  for (const [i, raw] of partsIn.entries()) {
    const q = (raw ?? {}) as Record<string, unknown>;
    const p = vec(q.p), s = vec(q.s), r = vec(q.r);
    if (!p || !s || !r) return { ok: false, error: `Klocek ${i + 1}: nieprawidłowe liczby` };
    if (!SHAPES.includes(q.shape as UgcShape)) return { ok: false, error: `Klocek ${i + 1}: nieznany kształt` };
    if (!COLOR.test(String(q.color))) return { ok: false, error: `Klocek ${i + 1}: nieprawidłowy kolor` };
    if (s.some((v) => v < L.minSize || v > L.maxSize)) return { ok: false, error: `Klocek ${i + 1}: wymiary od ${L.minSize} do ${L.maxSize}` };
    if (reach(p, s) > L.extent) return { ok: false, error: `Klocek ${i + 1} wystaje za daleko od postaci` };
    parts.push({ shape: q.shape as UgcShape, color: String(q.color).toLowerCase(), ...(q.neon === true ? { neon: true } : {}), p: p.map(r3) as V3, s: s.map(r3) as V3, r: r.map((v) => r3(((v % 360) + 360) % 360)) as V3 });
  }
  let mesh: UgcAccessory["mesh"];
  if (a.mesh !== undefined && a.mesh !== null) {
    const m = a.mesh as Record<string, unknown>;
    const p = vec(m.p), s = vec(m.s), r = vec(m.r);
    if (!p || !s || !r) return { ok: false, error: "Model: nieprawidłowe liczby" };
    if (s.some((v) => v < L.minSize || v > L.maxSize)) return { ok: false, error: `Model: wymiary od ${L.minSize} do ${L.maxSize}` };
    if (reach(p, s) > L.extent) return { ok: false, error: "Model wystaje za daleko od postaci - zmniejsz go albo przesuń bliżej" };
    const clean = sanitizeMeshes({ m: m.m })?.m;
    if (!clean) return { ok: false, error: "Model: nieprawidłowa siatka" };
    // liczba punktów i trójkątów z długości danych (bez dekodowania ogromnych plików)
    const points = Math.floor((clean.p.length * 3) / 4 / 6);
    const tris = Math.floor((clean.t.length * 3) / 4 / 6);
    if (points > L.meshPoints || tris > L.meshTris) return { ok: false, error: `Model ma za dużo ścian (najwyżej ${L.meshTris} trójkątów) - uprość go w Blenderze (Decimate)` };
    const dec = decodeMesh(clean);
    if (dec.tris.length < 3) return { ok: false, error: "Model nie ma żadnych ścian" };
    for (const v of dec.points) if (!Number.isFinite(v)) return { ok: false, error: "Model: nieprawidłowe punkty" };
    if (clean.c) {
      const total = clean.c.reduce((n, g) => n + g[1], 0);
      if (total * 3 !== dec.tris.length) return { ok: false, error: "Model: kolory nie pasują do ścian" };
    }
    mesh = { m: clean, p: p.map(r3) as V3, s: s.map(r3) as V3, r: r.map((v) => r3(((v % 360) + 360) % 360)) as V3, color: COLOR.test(String(m.color)) ? String(m.color).toLowerCase() : "#a3a2a5" };
  }
  if (!parts.length && !mesh) return { ok: false, error: "Akcesorium jest puste - dodaj klocki albo model" };
  return { ok: true, data: { v: 1, parts, ...(mesh ? { mesh } : {}) } };
}

/** Sprawdza animację od gracza (jak w zapisie gry) i przycina do limitów sklepu: długość, klatki, przesunięcie ciała. */
export function validateUgcAnim(raw: unknown): Result<AnimDef> {
  if (!raw || typeof raw !== "object") return { ok: false, error: "Brak danych animacji" };
  let json: string;
  try {
    json = JSON.stringify(raw);
  } catch {
    return { ok: false, error: "Nieprawidłowe dane animacji" };
  }
  if (json.length > UGC_ANIM_LIMITS.bytes) return { ok: false, error: "Animacja jest za duża" };
  const a = sanitizeAnimation(raw);
  if (a.keyframes.length < 2) return { ok: false, error: "Animacja musi mieć co najmniej 2 klatki" };
  if (a.duration > UGC_ANIM_LIMITS.duration) return { ok: false, error: `Animacja może trwać najwyżej ${UGC_ANIM_LIMITS.duration} s` };
  const Y = UGC_ANIM_LIMITS.y;
  for (const k of a.keyframes) k.pose.y = Math.max(-Y, Math.min(Y, k.pose.y ?? 0));
  // w sklepie zawsze jako emotka (id nadaje serwer: "ugc-anim-12")
  return { ok: true, data: { ...a, id: "ugc", emote: true } };
}

/** domyślne położenie nowego akcesorium względem punktu mocowania */
export const UGC_DEFAULT_OFFSET: Record<Exclude<UgcItemKind, "anim">, V3> = { hat: [0, 0.85, 0], hair: [0, 0.45, 0.05], back: [0, 0, 0.95] };
