// Ubrania graczy (szablon 585x559 jak w Robloxie) po stronie klienta:
//  - rozpoznawanie przedmiotów "ugc-shirt-12" w findItem (renderery wiedzą, że to szablon),
//  - wczytywanie szablonów z serwera (z tokenem - twórca widzi też niezatwierdzone),
//  - atlasy 3x2 dla brył ciała (tułów, ręce, nogi) - te same w Apexie (tryb -5) i w Babylonie.
import { setItemResolver, type CatalogItem } from "../../../shared/catalog.ts";
import type { Avatar } from "../../../shared/types.ts";
import {
  ATLAS_CELL,
  ATLAS_FACES,
  ATLAS_H,
  ATLAS_W,
  PART_FACES,
  TORSO,
  atlasCell,
  parseUgcId,
  type BoxFaces,
} from "../../../shared/ugcCloth.ts";
import { getServerUrl, getToken } from "../api.ts";
import { rememberUgcItemEntries, resolveUgcItem } from "./ugcItems.ts";

/** opisy znane z katalogu (nazwa, twórca); reszta jest dorabiana z numeru */
const known = new Map<string, CatalogItem>();
export function rememberUgcItems(items: CatalogItem[]) {
  for (const i of items) if (parseUgcId(i.id)) known.set(i.id, i);
  rememberUgcItemEntries(items);
}
/** podgląd w edytorze: szablon z pliku, jeszcze bez numeru na serwerze (numer ujemny) */
const local = new Map<number, CanvasImageSource>();
let localSeq = 0;
export function localTemplate(img: CanvasImageSource): number {
  const id = -++localSeq;
  local.set(id, img);
  if (local.size > 20) local.delete(Math.max(...local.keys()));
  bump(id);
  return id;
}
/** przedmiot podglądu (nie trafia na serwer) */
export const previewItemId = (type: "shirt" | "pants", localId: number) => `ugc-${type}-p${-localId}`;
const PREVIEW_RE = /^ugc-(shirt|pants)-p(\d{1,6})$/;

setItemResolver((id) => {
  const k = known.get(id);
  if (k) return k;
  // czapki, włosy, plecy i animacje graczy ("ugc-hat-3") - engine/ugcItems.ts
  const item = resolveUgcItem(id);
  if (item) return item;
  const pv = PREVIEW_RE.exec(id);
  const p = pv ? { type: pv[1] as "shirt" | "pants", id: -Number(pv[2]) } : parseUgcId(id);
  if (!p) return undefined;
  return {
    id,
    name: p.type === "shirt" ? "Koszulka gracza" : "Spodnie gracza",
    type: p.type,
    price: 0,
    icon: p.type === "shirt" ? "👕" : "👖",
    color: "#9a9a9a",
    cloth: { color: "#9a9a9a", accent: "#9a9a9a", pattern: "plain", template: p.id },
  };
});

export const templateUrl = (id: number) => `${getServerUrl()}/api/ugc/clothes/${id}/template.png`;

const images = new Map<number, CanvasImageSource | "loading" | "missing">();
const waiting = new Map<number, (() => void)[]>();
/** zmienia się przy każdym nowo wczytanym szablonie (renderery mogą odświeżyć postacie) */
let version = 0;
const listeners = new Set<() => void>();
function bump(id: number) {
  version++;
  for (const fn of waiting.get(id) ?? []) fn();
  waiting.delete(id);
  for (const fn of listeners) fn();
}
export const templatesVersion = () => version;

/** szablon gotowy do rysowania (null = jeszcze się wczytuje albo go nie ma) */
export function templateImage(id: number): CanvasImageSource | null {
  if (id < 0) return local.get(id) ?? null;
  const v = images.get(id);
  if (v && v !== "loading" && v !== "missing") return v;
  if (!v) void load(id);
  return null;
}
/** czeka na szablon (true = wczytany) */
export function whenTemplate(id: number): Promise<boolean> {
  if (templateImage(id)) return Promise.resolve(true);
  if (images.get(id) === "missing") return Promise.resolve(false);
  return new Promise((res) => {
    const list = waiting.get(id) ?? [];
    list.push(() => res(!!templateImage(id)));
    waiting.set(id, list);
  });
}
/** zapomina szablon (np. po zatwierdzeniu - może już się wczytać innym) */
export function forgetTemplate(id: number) {
  if (images.get(id) === "missing") images.delete(id);
}

async function load(id: number) {
  images.set(id, "loading");
  try {
    const token = getToken();
    const r = await fetch(templateUrl(id), { headers: token ? { authorization: "Bearer " + token } : {} });
    if (!r.ok) throw new Error(String(r.status));
    const blob = await r.blob();
    const img = await createImageBitmap(blob);
    images.set(id, img);
  } catch {
    images.set(id, "missing");
  }
  bump(id);
}

/** szablon ubrania z awatara (koszulka albo spodnie), null = zwykłe ubranie albo nie ma */
export function avatarTemplateId(itemCloth: { template?: number } | undefined): number | null {
  return typeof itemCloth?.template === "number" && itemCloth.template !== 0 ? itemCloth.template : null;
}

/** rysuje jedną ścianę szablonu w kratkę atlasu (najpierw rozciągniętą na margines, żeby mipmapy nie brały sąsiadów) */
function drawFace(ctx: CanvasRenderingContext2D, img: CanvasImageSource, faces: BoxFaces, i: number) {
  const [sx, sy, sw, sh] = faces[ATLAS_FACES[i]];
  const [x, y, w, hgt] = atlasCell(i);
  const g = (ATLAS_CELL - w) / 2;
  ctx.drawImage(img, sx, sy, sw, sh, x - g, y - g, w + 2 * g, hgt + 2 * g);
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, hgt);
}

/**
 * Atlas jednej bryły: kolor ciała, na nim warstwy szablonów (np. tułów: spodnie, potem koszulka - jak w Robloxie,
 * przezroczyste miejsca pokazują kolor ciała).
 */
export function partAtlas(base: string, layers: { img: CanvasImageSource; faces: BoxFaces }[]): HTMLCanvasElement {
  const cv = document.createElement("canvas");
  cv.width = ATLAS_W;
  cv.height = ATLAS_H;
  const ctx = cv.getContext("2d")!;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, ATLAS_W, ATLAS_H);
  ctx.imageSmoothingEnabled = true;
  for (const l of layers) for (let i = 0; i < 6; i++) drawFace(ctx, l.img, l.faces, i);
  return cv;
}

export type BodyPart = keyof typeof PART_FACES;
/**
 * Atlasy szablonów dla awatara: dla każdej bryły - płótno (gdy szablon ją pokrywa) albo null (zostaje zwykłe
 * ubranie albo kolor). Koszulka-szablon zakrywa tułów i ręce, spodnie-szablon - biodra (tułów pod koszulką) i nogi.
 * `proc` = czy koszulka / spodnie są zwykłe (rysowane z wzoru) - wtedy szablon spodni nie wchodzi na tułów.
 */
export function templateAtlases(
  a: Avatar,
  shirt: { template?: number } | undefined,
  pants: { template?: number } | undefined,
): Record<BodyPart, HTMLCanvasElement | null> | null {
  const sId = avatarTemplateId(shirt), pId = avatarTemplateId(pants);
  if (sId === null && pId === null) return null;
  const sImg = sId !== null ? templateImage(sId) : null;
  const pImg = pId !== null ? templateImage(pId) : null;
  const shirtProcedural = !!shirt && sId === null;
  const out: Record<BodyPart, HTMLCanvasElement | null> = { torso: null, rightArm: null, leftArm: null, rightLeg: null, leftLeg: null };
  if (!shirtProcedural && (sImg || pImg)) {
    const layers = [pImg && { img: pImg, faces: TORSO }, sImg && { img: sImg, faces: TORSO }].filter((l): l is { img: CanvasImageSource; faces: BoxFaces } => !!l);
    out.torso = partAtlas(a.torso, layers);
  }
  if (sImg) {
    out.rightArm = partAtlas(a.arms, [{ img: sImg, faces: PART_FACES.rightArm }]);
    out.leftArm = partAtlas(a.arms, [{ img: sImg, faces: PART_FACES.leftArm }]);
  }
  if (pImg) {
    out.rightLeg = partAtlas(a.legs, [{ img: pImg, faces: PART_FACES.rightLeg }]);
    out.leftLeg = partAtlas(a.legs, [{ img: pImg, faces: PART_FACES.leftLeg }]);
  }
  return out;
}

/** czy awatar ma szablon, który jeszcze się wczytuje (po wczytaniu trzeba przebudować tekstury) */
export function pendingTemplates(shirt: { template?: number } | undefined, pants: { template?: number } | undefined): number[] {
  return [avatarTemplateId(shirt), avatarTemplateId(pants)].filter((id): id is number => id !== null && !templateImage(id) && images.get(id) !== "missing");
}

/**
 * Miniaturka szablonu: postać z przodu (tułów i ręce koszulki albo biodra i nogi spodni) - do sklepu i list.
 * Rysuje się, gdy szablon się wczyta.
 */
export function templateThumb(id: number, type: "shirt" | "pants", size = 128): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const paint = () => {
    const img = templateImage(id);
    if (!img) return;
    const g = c.getContext("2d")!;
    g.clearRect(0, 0, size, size);
    const u = size / 5;
    const [tx, ty, tw, th] = TORSO.front;
    const ra = PART_FACES.rightArm.front, la = PART_FACES.leftArm.front;
    const rl = PART_FACES.rightLeg.front, ll = PART_FACES.leftLeg.front;
    g.imageSmoothingEnabled = true;
    if (type === "shirt") {
      // ręce po bokach tułowia (prawa ręka postaci po lewej stronie obrazka)
      g.drawImage(img, ra[0], ra[1], ra[2], ra[3], u * 0.5, u * 0.5, u, u * 2);
      g.drawImage(img, tx, ty, tw, th, u * 1.5, u * 0.5, u * 2, u * 2);
      g.drawImage(img, la[0], la[1], la[2], la[3], u * 3.5, u * 0.5, u, u * 2);
      g.globalAlpha = 0.35;
      g.drawImage(img, rl[0], rl[1], rl[2], rl[3], u * 1.5, u * 2.5, u, u * 2);
      g.drawImage(img, ll[0], ll[1], ll[2], ll[3], u * 2.5, u * 2.5, u, u * 2);
      g.globalAlpha = 1;
    } else {
      g.drawImage(img, tx, ty, tw, th, u * 1.5, u * 0.2, u * 2, u * 2 * 0.6);
      g.drawImage(img, rl[0], rl[1], rl[2], rl[3], u * 1.5, u * 1.4, u, u * 2.6);
      g.drawImage(img, ll[0], ll[1], ll[2], ll[3], u * 2.5, u * 1.4, u, u * 2.6);
    }
  };
  if (templateImage(id)) paint();
  else void whenTemplate(id).then(paint);
  return c;
}

/** wczytuje obrazek z pliku / data URL (podgląd przed publikacją) */
export function imageFromDataUrl(url: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error("Nie da się odczytać obrazka"));
    img.src = url;
  });
}

export const onTemplateLoaded = (fn: () => void) => (listeners.add(fn), () => listeners.delete(fn));
