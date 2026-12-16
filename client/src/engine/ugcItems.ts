// Przedmioty graczy po stronie klienta: czapki, włosy, plecy (akcesoria z klocków / modelu .obj) i animacje.
//  - opis do sklepu (findItem rozpoznaje "ugc-hat-12"),
//  - dane wczytywane z serwera raz i zapamiętywane (twórca widzi też niezatwierdzone - z tokenem),
//  - podgląd w kreatorze: dane jeszcze bez numeru na serwerze ("ugc-hat-p1").
import type { CatalogItem, ItemType } from "../../../shared/catalog.ts";
import type { AnimDef } from "../../../shared/types.ts";
import { parseUgcItemId, UGC_KIND_ICONS, UGC_KIND_LABELS, type UgcAccessory, type UgcItemKind } from "../../../shared/ugcItem.ts";
import { getServerUrl, getToken } from "../api.ts";

type Data = UgcAccessory | AnimDef;
interface Entry { kind: UgcItemKind; name: string; creator?: string; data: Data }

const known = new Map<string, CatalogItem>();
const loaded = new Map<string, Entry | "loading" | "missing">();
const waiting = new Map<string, ((e: Entry | null) => void)[]>();
const listeners = new Set<() => void>();
let version = 0;

const PREVIEW_RE = /^ugc-(hat|hair|back|anim)-p(\d{1,6})$/;
let previewSeq = 0;

/** przedmiot (zwykły numer albo podgląd) -> rodzaj */
export function ugcKindOf(id: string): UgcItemKind | null {
  const pv = PREVIEW_RE.exec(id);
  if (pv) return pv[1] as UgcItemKind;
  return parseUgcItemId(id)?.kind ?? null;
}
export const isUgcItem = (id: string | undefined | null): id is string => !!id && ugcKindOf(id) !== null;

/** opisy z katalogu (nazwa, twórca, miniaturka) */
export function rememberUgcItemEntries(items: CatalogItem[]) {
  for (const i of items) if (parseUgcItemId(i.id)) known.set(i.id, i);
}

/** opis do findItem (gdy katalog nie był wczytany - z numeru) */
export function resolveUgcItem(id: string): CatalogItem | undefined {
  const k = known.get(id);
  if (k) return k;
  const kind = ugcKindOf(id);
  if (!kind) return undefined;
  const e = loaded.get(id);
  const type: ItemType = kind === "anim" ? "emote" : kind;
  return { id, name: e && typeof e === "object" ? e.name : UGC_KIND_LABELS[kind] + " gracza", type, price: 0, icon: UGC_KIND_ICONS[kind], color: "#9a9a9a", ...(e && typeof e === "object" && e.creator ? { creator: e.creator } : {}) };
}

/** podgląd w kreatorze (bez serwera): zwraca id, które można założyć na postać w podglądzie */
export function previewUgcItem(kind: UgcItemKind, name: string, data: Data, reuse?: string): string {
  // to samo id tylko dla tego samego rodzaju (rodzaj jest w id - od niego zależy, gdzie się mocuje)
  const id = reuse && PREVIEW_RE.exec(reuse)?.[1] === kind ? reuse : `ugc-${kind}-p${++previewSeq}`;
  loaded.set(id, { kind, name, data });
  bump(id);
  return id;
}

function bump(id: string) {
  version++;
  const e = loaded.get(id);
  for (const fn of waiting.get(id) ?? []) fn(e && typeof e === "object" ? e : null);
  waiting.delete(id);
  for (const fn of listeners) fn();
}
export const ugcItemsVersion = () => version;
export function onUgcItemLoaded(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

async function load(id: string) {
  const p = parseUgcItemId(id);
  if (!p) return;
  loaded.set(id, "loading");
  try {
    const token = getToken();
    const r = await fetch(`${getServerUrl()}/api/ugc/items/${p.id}/data`, { headers: token ? { authorization: "Bearer " + token } : {} });
    if (!r.ok) throw new Error(String(r.status));
    const j = (await r.json()) as { kind: UgcItemKind; name: string; creator?: string; data: Data };
    if (j.kind !== p.kind || !j.data) throw new Error("zły rodzaj");
    loaded.set(id, { kind: j.kind, name: j.name, creator: j.creator, data: j.data });
  } catch {
    loaded.set(id, "missing");
  }
  bump(id);
}

/** dane gotowe do rysowania (null = jeszcze się wczytują albo ich nie ma - wtedy zaczyna wczytywać) */
export function ugcItemEntry(id: string): Entry | null {
  const v = loaded.get(id);
  if (v && typeof v === "object") return v;
  if (!v && parseUgcItemId(id)) void load(id);
  return null;
}

/** czeka na dane (null = nie ma) */
export function whenUgcItem(id: string): Promise<Entry | null> {
  const e = ugcItemEntry(id);
  if (e) return Promise.resolve(e);
  if (loaded.get(id) === "missing" || !ugcKindOf(id)) return Promise.resolve(null);
  return new Promise((res) => {
    const list = waiting.get(id) ?? [];
    list.push(res);
    waiting.set(id, list);
  });
}

/** akcesorium (czapka / włosy / plecy) albo null */
export function ugcAccessory(id: string | undefined | null): UgcAccessory | null {
  if (!isUgcItem(id) || ugcKindOf(id) === "anim") return null;
  const e = ugcItemEntry(id);
  return e && e.kind !== "anim" ? (e.data as UgcAccessory) : null;
}

/** animacja gracza (id "ugc-anim-7") gotowa do odtworzenia; id animacji = id przedmiotu */
export async function loadUgcAnim(id: string): Promise<AnimDef | null> {
  const e = await whenUgcItem(id);
  return e && e.kind === "anim" ? { ...(e.data as AnimDef), id, name: e.name } : null;
}

/** nazwa przedmiotu (do menu emotek), gdy już znana */
export function ugcItemName(id: string): string {
  const e = loaded.get(id);
  return (e && typeof e === "object" ? e.name : known.get(id)?.name) ?? UGC_KIND_LABELS[ugcKindOf(id) ?? "anim"];
}

/** zapomina dane (po usunięciu / ponownym sprawdzeniu) */
export function forgetUgcItem(id: string) {
  loaded.delete(id);
}
