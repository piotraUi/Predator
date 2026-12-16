// Ubrania graczy (koszulki i spodnie) w formacie klasycznego szablonu Robloxa 585x559.
// Wspólne dla serwera i klienta: wymiary szablonu, pola ścian (tułów, ręce, nogi), atlas 3x2 dla brył ciała,
// numery przedmiotów ("ugc-shirt-12") i odczyt linku do przedmiotu z katalogu Robloxa.

/** wymiary klasycznego szablonu koszulki / spodni Robloxa */
export const TEMPLATE_W = 585;
export const TEMPLATE_H = 559;
/** największy plik PNG szablonu (serwer sprawdza też wymiary i dekoduje obrazek) */
export const MAX_TEMPLATE_BYTES = 1_000_000;

export type UgcClothType = "shirt" | "pants";
export type UgcStatus = "pending" | "flagged" | "approved" | "rejected";

/** cena w monetach (0 = za darmo) */
export const UGC_MAX_PRICE = 5000;
/** twórca dostaje taki ułamek ceny przy każdej sprzedaży (reszta znika z gry, jak prowizja w sklepie) */
export const UGC_CREATOR_SHARE = 0.7;
/** limity na gracza */
export const UGC_LIMITS = {
  /** ile ubrań może czekać na sprawdzenie naraz */
  pending: 3,
  /** ile ubrań w ogóle może mieć jedno konto */
  total: 50,
  /** ile nowych ubrań na dobę */
  perDay: 10,
  /** odstęp między publikacjami (ms) */
  gapMs: 20_000,
};

export const UGC_ID_RE = /^ugc-(shirt|pants)-(\d{1,9})$/;
export const ugcItemId = (type: UgcClothType, id: number) => `ugc-${type}-${id}`;
export function parseUgcId(id: string): { type: UgcClothType; id: number } | null {
  const m = UGC_ID_RE.exec(id);
  if (!m) return null;
  const n = Number(m[2]);
  return n > 0 ? { type: m[1] as UgcClothType, id: n } : null;
}

export const UGC_NAME_MAX = 40;

// ---------- szablon ----------

export type Rect = readonly [x: number, y: number, w: number, h: number];
/** ściany bryły w szablonie (widziane z zewnątrz, w pionie); left/right = lewa/prawa strona postaci */
export interface BoxFaces {
  front: Rect;
  back: Rect;
  left: Rect;
  right: Rect;
  up: Rect;
  down: Rect;
}

/** tułów: w koszulce górna część ciała, w spodniach biodra (koszulka jest rysowana na spodniach) */
export const TORSO: BoxFaces = {
  front: [231, 74, 128, 128],
  back: [427, 74, 128, 128],
  left: [361, 74, 64, 128],
  right: [165, 74, 64, 128],
  up: [231, 8, 128, 64],
  down: [231, 204, 128, 64],
};
/** prawa ręka (koszulka) / prawa noga (spodnie) - lewy dolny blok szablonu */
export const RIGHT_LIMB: BoxFaces = {
  left: [19, 355, 64, 128],
  back: [85, 355, 64, 128],
  right: [151, 355, 64, 128],
  front: [217, 355, 64, 128],
  up: [217, 289, 64, 64],
  down: [217, 485, 64, 64],
};
/** lewa ręka / lewa noga - prawy dolny blok szablonu */
export const LEFT_LIMB: BoxFaces = {
  front: [308, 355, 64, 128],
  left: [374, 355, 64, 128],
  back: [440, 355, 64, 128],
  right: [506, 355, 64, 128],
  up: [308, 289, 64, 64],
  down: [308, 485, 64, 64],
};

// ---------- atlas 3x2 bryły ciała ----------
// Każda bryła (tułów, ręka, noga) ma własną teksturę: 6 kratek po ATLAS_CELL px (z marginesem ATLAS_GUTTER, żeby
// mipmapy nie mieszały sąsiednich ścian). Kratka zależy od normalnej ściany - tak samo w Apexie (shader, tryb -5),
// w Babylonie (UV liczone z wierzchołków) i w testach. Przód postaci to -z, prawa strona postaci to -x.
export const ATLAS_CELL = 136;
export const ATLAS_GUTTER = 4;
export const ATLAS_W = ATLAS_CELL * 3;
export const ATLAS_H = ATLAS_CELL * 2;
/** kolejność kratek: +x (lewy bok postaci), -x (prawy bok), +y (wierzch), -y (spód), +z (tył), -z (przód) */
export const ATLAS_FACES = ["left", "right", "up", "down", "back", "front"] as const satisfies readonly (keyof BoxFaces)[];
/** oś u (w prawo) i v (w górę) ściany widzianej z zewnątrz, w układzie lewoskrętnym - jak boxMesh w Apexie */
export const FACE_AXES: { n: readonly number[]; u: readonly number[]; v: readonly number[] }[] = [
  { n: [1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
  { n: [-1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] },
  { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, 1] },
  { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, -1] },
  { n: [0, 0, 1], u: [-1, 0, 0], v: [0, 1, 0] },
  { n: [0, 0, -1], u: [1, 0, 0], v: [0, 1, 0] },
];

/** numer kratki atlasu dla normalnej ściany */
export function atlasFace(nx: number, ny: number, nz: number): number {
  if (nx > 0.5) return 0;
  if (nx < -0.5) return 1;
  if (ny > 0.5) return 2;
  if (ny < -0.5) return 3;
  return nz > 0.5 ? 4 : 5;
}
/** prostokąt kratki na płótnie atlasu (bez marginesu), y w dół */
export function atlasCell(face: number): Rect {
  return [(face % 3) * ATLAS_CELL + ATLAS_GUTTER, Math.floor(face / 3) * ATLAS_CELL + ATLAS_GUTTER, ATLAS_CELL - 2 * ATLAS_GUTTER, ATLAS_CELL - 2 * ATLAS_GUTTER];
}
/** punkt (u w prawo, v w górę, 0..1) ściany -> współrzędne tekstury atlasu (0..1, y w dół jak na płótnie) */
export function atlasUV(face: number, u: number, v: number): [number, number] {
  const [x, y, w, h] = atlasCell(face);
  return [(x + u * w) / ATLAS_W, (y + (1 - v) * h) / ATLAS_H];
}
/**
 * UV ściany bryły z położenia wierzchołka (bryła o środku w 0 i wymiarach size) - dla siatek, które mają własne UV
 * (Babylon). Zwraca kratkę i (u, v) w 0..1.
 */
export function boxFaceUV(pos: readonly number[], nrm: readonly number[], size: readonly number[]): { face: number; u: number; v: number } {
  const face = atlasFace(nrm[0], nrm[1], nrm[2]);
  const ax = FACE_AXES[face];
  const along = (a: readonly number[]) => {
    const k = a[0] !== 0 ? 0 : a[1] !== 0 ? 1 : 2;
    return (pos[k] * a[k]) / Math.max(1e-6, size[k]) + 0.5;
  };
  return { face, u: Math.min(1, Math.max(0, along(ax.u))), v: Math.min(1, Math.max(0, along(ax.v))) };
}

/** które części szablonu trafiają na którą bryłę */
export const PART_FACES = {
  torso: TORSO,
  rightArm: RIGHT_LIMB,
  leftArm: LEFT_LIMB,
  rightLeg: RIGHT_LIMB,
  leftLeg: LEFT_LIMB,
} as const;

// ---------- link do przedmiotu z Robloxa ----------

const ROBLOX_LINK_HOSTS = new Set(["roblox.com", "www.roblox.com", "web.roblox.com", "m.roblox.com", "create.roblox.com"]);
/**
 * Numer przedmiotu z linku katalogu Robloxa (np. https://www.roblox.com/catalog/607785314/ROBLOX-Jacket)
 * albo sam numer. Tylko adresy roblox.com - inne linki są odrzucane.
 */
export function parseRobloxAssetUrl(input: string): number | null {
  const s = String(input ?? "").trim();
  if (/^\d{1,15}$/.test(s)) return validId(Number(s));
  if (s.length > 500) return null;
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(s) ? s : "https://" + s);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password || u.port) return null;
  const host = u.hostname.toLowerCase();
  // np. pl.roblox.com, www.roblox.com
  if (!ROBLOX_LINK_HOSTS.has(host) && !/^[a-z]{2}\.roblox\.com$/.test(host)) return null;
  const m = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:catalog|library|bundles?|store\/asset|marketplace\/asset|item)\/(\d{1,15})(?:\/|$)/i.exec(u.pathname);
  if (m) return validId(Number(m[1]));
  // stary link: /item.aspx?id=123 albo /asset/?id=123
  if (/^\/(item\.aspx|asset\/?)$/i.test(u.pathname)) {
    const id = u.searchParams.get("id") ?? "";
    return /^\d{1,15}$/.test(id) ? validId(Number(id)) : null;
  }
  return null;
}
const validId = (n: number) => (Number.isSafeInteger(n) && n > 0 ? n : null);

/** kod do opisu profilu Roblox: PREDATOR- i 8 znaków bez mylących liter */
export const VERIFY_CODE_RE = /^PREDATOR-[A-HJ-NP-Z2-9]{8}$/;
