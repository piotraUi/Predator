// Rozmowa z publicznymi API Robloxa (bez bazy danych - testowane osobno, z podstawionym fetch).
// Bezpieczeństwo:
//  - adresy budujemy sami ze stałych hostów i NUMERU przedmiotu / gracza (nigdy z tekstu od gracza) - brak SSRF,
//  - przekierowania i adresy "location" z asset delivery przyjmujemy tylko do CDN Robloxa (*.rbxcdn.com, https),
//  - odpowiedzi mają limit rozmiaru i czasu,
//  - klucz API / sekret OAuth idą tylko w nagłówkach do apis.roblox.com, nigdy do logów ani do przeglądarki.
// Nigdy nie prosimy o hasło ani ciasteczko Robloxa.
import crypto from "node:crypto";
import zlib from "node:zlib";
import { decodePng, encodePng } from "./pngSheet.ts";
import { MAX_TEMPLATE_BYTES, TEMPLATE_H, TEMPLATE_W, type UgcClothType } from "../../shared/ugcCloth.ts";

export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

/** błąd z komunikatem dla gracza (po polsku) */
export class RobloxError extends Error {
  constructor(
    message: string,
    public status = 400,
    /** brak klucza API (asset delivery wymaga logowania) - okno pokazuje wtedy "wgraj plik szablonu" */
    public needsKey = false,
  ) {
    super(message);
  }
}

/** jedyne hosty API, z którymi rozmawia serwer */
export const API_HOSTS = new Set(["users.roblox.com", "economy.roblox.com", "groups.roblox.com", "assetdelivery.roblox.com", "apis.roblox.com"]);
/** CDN z plikami przedmiotów (np. fts.rbxcdn.com, c3.rbxcdn.com, t5.rbxcdn.com) */
export const isRobloxCdn = (url: string) => {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !u.username && !u.password && !u.port && /^[a-z0-9-]{1,30}\.rbxcdn\.com$/.test(u.hostname);
  } catch {
    return false;
  }
};
const isApiUrl = (url: string) => {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !u.username && !u.password && !u.port && API_HOSTS.has(u.hostname);
  } catch {
    return false;
  }
};

interface GetOpts {
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
  maxBytes?: number;
  timeoutMs?: number;
}
export interface Got {
  status: number;
  body: Buffer;
  type: string;
}

/** zapytanie do API Robloxa albo CDN; przekierowania tylko do CDN Robloxa (najwyżej 3) */
export async function safeFetch(f: Fetcher, url: string, o: GetOpts = {}): Promise<Got> {
  if (!isApiUrl(url) && !isRobloxCdn(url)) throw new RobloxError("Niedozwolony adres", 500);
  const max = o.maxBytes ?? 200_000;
  let cur = url;
  let headers = o.headers ?? {};
  for (let hop = 0; hop < 4; hop++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), o.timeoutMs ?? 10_000);
    let res: Response;
    try {
      res = await f(cur, { method: hop ? "GET" : (o.method ?? "GET"), headers: { accept: "*/*", "user-agent": "Predator-Server", ...headers }, body: hop ? undefined : o.body, redirect: "manual", signal: ctrl.signal });
    } catch {
      clearTimeout(timer);
      throw new RobloxError("Roblox nie odpowiada - spróbuj za chwilę", 502);
    }
    try {
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location") ?? "";
        let next = "";
        try {
          next = new URL(loc, cur).toString();
        } catch {
          /* zły adres */
        }
        await res.body?.cancel().catch(() => {});
        if (!next || !isRobloxCdn(next)) throw new RobloxError("Roblox przekierował w nieznane miejsce - przerwano", 502);
        cur = next;
        // klucz API nigdy nie idzie dalej niż do apis.roblox.com
        headers = {};
        continue;
      }
      const len = Number(res.headers.get("content-length") ?? 0);
      if (len > max) {
        await res.body?.cancel().catch(() => {});
        throw new RobloxError("Plik z Robloxa jest za duży", 413);
      }
      const chunks: Buffer[] = [];
      let total = 0;
      if (res.body) {
        const reader = res.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > max) {
            await reader.cancel().catch(() => {});
            throw new RobloxError("Plik z Robloxa jest za duży", 413);
          }
          chunks.push(Buffer.from(value));
        }
      }
      return { status: res.status, body: Buffer.concat(chunks), type: res.headers.get("content-type") ?? "" };
    } catch (e) {
      if (e instanceof RobloxError) throw e;
      throw new RobloxError("Roblox nie odpowiada - spróbuj za chwilę", 502);
    } finally {
      clearTimeout(timer);
    }
  }
  throw new RobloxError("Za dużo przekierowań", 502);
}

const json = (g: Got): Record<string, unknown> => {
  try {
    return JSON.parse(g.body.toString("utf8")) as Record<string, unknown>;
  } catch {
    return {};
  }
};
const num = (v: unknown) => (typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : 0);

// ---------- gracze ----------

export const ROBLOX_NAME_RE = /^[A-Za-z0-9_]{3,20}$/;

/** konto Roblox po nazwie (bez logowania) */
export async function userByName(f: Fetcher, name: string): Promise<{ id: number; name: string } | null> {
  if (!ROBLOX_NAME_RE.test(name)) return null;
  const g = await safeFetch(f, "https://users.roblox.com/v1/usernames/users", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ usernames: [name], excludeBannedUsers: true }),
  });
  if (g.status !== 200) throw new RobloxError("Roblox nie odpowiada - spróbuj za chwilę", 502);
  const d = (json(g).data as { id?: unknown; name?: unknown }[] | undefined)?.[0];
  const id = num(d?.id);
  return id ? { id, name: String(d?.name ?? name).slice(0, 20) } : null;
}

/**
 * Opis profilu. Stary publiczny adres (users.roblox.com/v1/users/{id}) ma w dokumentacji pole "description",
 * ale w praktyce (grudzień 2026) go nie zwraca - wtedy, gdy jest klucz API, pytamy Open Cloud (pole "about").
 * Zwraca null, gdy opisu nie da się odczytać wcale (brak pola i brak klucza / odmowa).
 */
export async function userDescription(f: Fetcher, id: number, apiKey = ""): Promise<string | null> {
  const g = await safeFetch(f, `https://users.roblox.com/v1/users/${id}`);
  if (g.status === 404 || g.status === 400) throw new RobloxError("Nie ma takiego konta Roblox", 404);
  if (g.status !== 200) throw new RobloxError("Roblox nie odpowiada - spróbuj za chwilę", 502);
  const d = json(g);
  if (typeof d.description === "string" && d.description) return d.description;
  if (apiKey) {
    const c = await safeFetch(f, `https://apis.roblox.com/cloud/v2/users/${id}`, { headers: { "x-api-key": apiKey } });
    if (c.status === 200) {
      const about = json(c).about;
      // Open Cloud pomija puste "about"
      return typeof about === "string" ? about : "";
    }
  }
  return typeof d.description === "string" ? d.description : null;
}

// ---------- przedmioty ----------

/** typy przedmiotów Robloxa: 2 = T-Shirt (naklejka), 11 = koszulka, 12 = spodnie, 1 = obrazek */
export const ASSET_TYPE = { image: 1, tshirt: 2, shirt: 11, pants: 12 } as const;

export interface AssetDetails {
  name: string;
  type: UgcClothType | null;
  assetTypeId: number;
  creatorType: "User" | "Group" | "";
  creatorId: number;
}
export async function assetDetails(f: Fetcher, id: number): Promise<AssetDetails> {
  const g = await safeFetch(f, `https://economy.roblox.com/v2/assets/${id}/details`);
  if (g.status === 400 || g.status === 404) throw new RobloxError("Nie ma takiego przedmiotu na Robloxie", 404);
  if (g.status === 429) throw new RobloxError("Roblox prosi o chwilę przerwy - spróbuj za minutę", 429);
  if (g.status !== 200) throw new RobloxError("Roblox nie odpowiada - spróbuj za chwilę", 502);
  const d = json(g);
  const c = (d.Creator ?? {}) as Record<string, unknown>;
  const assetTypeId = num(d.AssetTypeId);
  return {
    name: String(d.Name ?? "").slice(0, 60),
    assetTypeId,
    type: assetTypeId === ASSET_TYPE.shirt ? "shirt" : assetTypeId === ASSET_TYPE.pants ? "pants" : null,
    creatorType: c.CreatorType === "User" || c.CreatorType === "Group" ? c.CreatorType : "",
    creatorId: num(c.CreatorTargetId) || num(c.Id),
  };
}

/** właściciel grupy Roblox (0 = brak / nieznany) */
export async function groupOwner(f: Fetcher, groupId: number): Promise<number> {
  const g = await safeFetch(f, `https://groups.roblox.com/v1/groups/${groupId}`);
  if (g.status !== 200) return 0;
  return num((json(g).owner as Record<string, unknown> | null)?.userId);
}

/** czy przedmiot należy do konta (twórca = to konto albo grupa, której jest właścicielem) */
export async function ownsAsset(f: Fetcher, d: AssetDetails, robloxUserId: number): Promise<boolean> {
  if (!robloxUserId || !d.creatorId) return false;
  if (d.creatorType === "User") return d.creatorId === robloxUserId;
  if (d.creatorType === "Group") return (await groupOwner(f, d.creatorId)) === robloxUserId;
  return false;
}

/**
 * Plik przedmiotu z asset delivery. Z kluczem API - Open Cloud (apis.roblox.com, nagłówek x-api-key);
 * bez klucza - publiczny adres (Roblox może go zamknąć: wtedy błąd z needsKey).
 */
export async function deliverAsset(f: Fetcher, id: number, apiKey: string, maxBytes: number): Promise<{ body: Buffer; assetTypeId: number }> {
  let meta: Got | null = null;
  if (apiKey) {
    meta = await safeFetch(f, `https://apis.roblox.com/asset-delivery-api/v1/assetId/${id}`, { headers: { "x-api-key": apiKey } });
    if (meta.status === 401 || meta.status === 403)
      throw new RobloxError("Klucz API Robloxa jest zły albo nie ma uprawnienia legacy-asset:manage (asset delivery) - admin musi to poprawić w panelu", 502, true);
  } else {
    meta = await safeFetch(f, `https://assetdelivery.roblox.com/v1/assetId/${id}`);
    if (meta.status === 401 || meta.status === 403)
      throw new RobloxError("Roblox wymaga teraz klucza API do pobierania ubrań, a serwer go nie ma. Poproś admina o ustawienie klucza albo wgraj plik szablonu (PNG 585x559) sam.", 503, true);
  }
  if (meta.status === 404) throw new RobloxError("Roblox nie ma tego pliku (usunięty albo prywatny)", 404);
  if (meta.status === 429) throw new RobloxError("Roblox prosi o chwilę przerwy - spróbuj za minutę", 429);
  if (meta.status !== 200) throw new RobloxError("Roblox nie odpowiada - spróbuj za chwilę", 502);
  const d = json(meta);
  const errs = d.errors as { message?: string }[] | undefined;
  if (errs?.length) throw new RobloxError("Roblox nie oddał tego pliku (usunięty albo niedostępny)", 404);
  const loc = String(d.location ?? "");
  if (!isRobloxCdn(loc)) throw new RobloxError("Roblox podał nieznany adres pliku - przerwano", 502);
  const file = await safeFetch(f, loc, { maxBytes });
  if (file.status !== 200) throw new RobloxError("Nie udało się pobrać pliku z Robloxa", 502);
  return { body: file.body, assetTypeId: num(d.assetTypeId) };
}

// ---------- plik koszulki / spodni (Shirt / Pants) -> numer obrazka szablonu ----------

/** dekoder bloków LZ4 (pliki .rbxm binarne) */
export function lz4Block(src: Buffer, outLen: number): Buffer {
  const out = Buffer.alloc(outLen);
  let i = 0, o = 0;
  while (i < src.length) {
    const token = src[i++];
    let lit = token >> 4;
    if (lit === 15) for (let b = 255; b === 255 && i < src.length; ) (b = src[i++]), (lit += b);
    if (o + lit > outLen || i + lit > src.length) throw new Error("lz4");
    src.copy(out, o, i, i + lit);
    i += lit;
    o += lit;
    if (i >= src.length) break;
    const off = src[i] | (src[i + 1] << 8);
    i += 2;
    let len = (token & 15) + 4;
    if ((token & 15) === 15) for (let b = 255; b === 255 && i < src.length; ) (b = src[i++]), (len += b);
    if (!off || off > o || o + len > outLen) throw new Error("lz4");
    for (let k = 0; k < len; k++, o++) out[o] = out[o - off];
  }
  return out.subarray(0, o);
}

/** tekst pliku modelu (XML albo binarny .rbxm z rozpakowanymi blokami) */
function modelText(buf: Buffer): string {
  if (buf[0] === 0x1f && buf[1] === 0x8b) {
    try {
      buf = zlib.gunzipSync(buf, { maxOutputLength: 2_000_000 });
    } catch {
      return "";
    }
  }
  if (buf.subarray(0, 8).toString("latin1") !== "<roblox!") return buf.toString("utf8");
  // binarny: nagłówek 32 bajty, potem bloki: nazwa(4) skompresowane(4) rozpakowane(4) zarezerwowane(4) dane
  const parts: string[] = [];
  let p = 32;
  while (p + 16 <= buf.length && parts.length < 200) {
    const name = buf.toString("latin1", p, p + 4);
    const clen = buf.readUInt32LE(p + 4), ulen = buf.readUInt32LE(p + 8);
    p += 16;
    if (ulen > 2_000_000) break;
    const raw = clen ? buf.subarray(p, p + clen) : buf.subarray(p, p + ulen);
    p += clen || ulen;
    try {
      if (!clen) parts.push(raw.toString("latin1"));
      else if (raw.readUInt32LE(0) === 0xfd2fb528) {
        const z = (zlib as unknown as { zstdDecompressSync?: (b: Buffer, o?: object) => Buffer }).zstdDecompressSync;
        if (z) parts.push(z(raw, { maxOutputLength: 2_000_000 }).toString("latin1"));
      } else parts.push(lz4Block(raw, ulen).toString("latin1"));
    } catch {
      /* uszkodzony blok - pomijamy */
    }
    if (name === "END\0") break;
  }
  return parts.join("\n");
}

/** numer obrazka szablonu z pliku przedmiotu Shirt / Pants (XML: <Content name="ShirtTemplate"><url>...?id=123</url>) */
export function templateIdFromModel(buf: Buffer, type: UgcClothType): number {
  const text = modelText(buf);
  const prop = type === "shirt" ? "ShirtTemplate" : "PantsTemplate";
  const xml = new RegExp(`name="${prop}"[^>]*>\\s*<(?:url|uri)>([^<]{1,300})<`, "i").exec(text);
  const ref = xml ? xml[1] : text;
  const m = /rbxassetid:\/\/(\d{1,15})/i.exec(ref) ?? /[?&]id=(\d{1,15})/i.exec(ref) ?? /\/asset\/(\d{1,15})/i.exec(ref);
  const id = m ? Number(m[1]) : 0;
  return Number.isSafeInteger(id) && id > 0 ? id : 0;
}

// ---------- szablon PNG ----------

/** wymiary z nagłówka PNG (bez dekodowania) */
export function pngSize(buf: Buffer): { w: number; h: number } | null {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (buf.length < 33 || sig.some((b, i) => buf[i] !== b) || buf.toString("latin1", 12, 16) !== "IHDR") return null;
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

/**
 * Sprawdza szablon ubrania: PNG, dokładnie 585x559, nie za duży, da się zdekodować. Zwraca czysty PNG
 * (zakodowany od nowa - bez metadanych i dodatkowych bloków) albo komunikat błędu po polsku.
 */
export function checkTemplatePng(buf: Buffer): { ok: true; png: Buffer } | { ok: false; error: string } {
  if (!buf.length) return { ok: false, error: "Pusty plik" };
  if (buf.length > MAX_TEMPLATE_BYTES) return { ok: false, error: `Plik jest za duży (maks. ${Math.round(MAX_TEMPLATE_BYTES / 1000)} KB)` };
  const size = pngSize(buf);
  if (!size) return { ok: false, error: "To nie jest obrazek PNG - szablon musi być w formacie PNG" };
  if (size.w !== TEMPLATE_W || size.h !== TEMPLATE_H)
    return { ok: false, error: `Szablon musi mieć dokładnie ${TEMPLATE_W}x${TEMPLATE_H} pikseli (ten ma ${size.w}x${size.h})` };
  const img = decodePng(buf);
  if (!img || img.w !== TEMPLATE_W || img.h !== TEMPLATE_H) return { ok: false, error: "Nie da się odczytać tego PNG (np. z przeplotem) - zapisz go jeszcze raz w programie graficznym" };
  // czy jest cokolwiek widocznego
  let visible = 0;
  for (let i = 3; i < img.data.length; i += 4) if (img.data[i] > 8) visible++;
  if (visible < 200) return { ok: false, error: "Szablon jest pusty (cały przezroczysty)" };
  return { ok: true, png: encodePng(img, true) };
}

/** PNG jako data URL -> bajty (null = zły format) */
export function pngFromDataUrl(s: unknown): Buffer | null {
  if (typeof s !== "string" || s.length > MAX_TEMPLATE_BYTES * 1.4 + 100) return null;
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(s);
  return m ? Buffer.from(m[1], "base64") : null;
}

/**
 * Cały import: szczegóły przedmiotu, sprawdzenie twórcy (konto Roblox gracza albo jego grupa), plik Shirt/Pants,
 * obrazek szablonu i jego sprawdzenie.
 */
export async function importClothing(
  f: Fetcher,
  opts: { assetId: number; robloxUserId: number; apiKey: string },
): Promise<{ type: UgcClothType; name: string; png: Buffer; templateId: number }> {
  const d = await assetDetails(f, opts.assetId);
  if (d.assetTypeId === ASSET_TYPE.tshirt) throw new RobloxError("To T-shirt (naklejka na tułów), a nie klasyczna koszulka - obsługujemy tylko koszulki (Shirt) i spodnie (Pants)");
  if (!d.type) throw new RobloxError("To nie jest klasyczna koszulka ani spodnie z Robloxa");
  if (!(await ownsAsset(f, d, opts.robloxUserId)))
    throw new RobloxError("To ubranie nie jest twoje: jego twórcą na Robloxie nie jest twoje połączone konto (ani grupa, której jesteś właścicielem)", 403);
  const model = await deliverAsset(f, opts.assetId, opts.apiKey, 300_000);
  if (model.assetTypeId && model.assetTypeId !== (d.type === "shirt" ? ASSET_TYPE.shirt : ASSET_TYPE.pants)) throw new RobloxError("Roblox oddał inny typ pliku niż ubranie", 502);
  const templateId = templateIdFromModel(model.body, d.type);
  if (!templateId) throw new RobloxError("W pliku ubrania nie ma szablonu - wgraj plik szablonu sam", 422);
  const img = await deliverAsset(f, templateId, opts.apiKey, MAX_TEMPLATE_BYTES);
  if (img.assetTypeId && img.assetTypeId !== ASSET_TYPE.image) throw new RobloxError("Szablon tego ubrania nie jest obrazkiem", 422);
  const check = checkTemplatePng(img.body);
  if (!check.ok) throw new RobloxError("Szablon z Robloxa: " + check.error, 422);
  return { type: d.type, name: d.name || (d.type === "shirt" ? "Koszulka" : "Spodnie"), png: check.png, templateId };
}

// ---------- weryfikacja kodem w opisie ----------

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function newVerifyCode(): string {
  const b = crypto.randomBytes(8);
  return "PREDATOR-" + [...b].map((x) => CODE_CHARS[x % CODE_CHARS.length]).join("");
}
/** czy opis zawiera kod (spacje i wielkość liter bez znaczenia) */
export const descriptionHasCode = (description: string, code: string) => description.toUpperCase().replace(/\s+/g, "").includes(code.toUpperCase());

// ---------- OAuth 2.0 (Open Cloud): kod autoryzacji + PKCE ----------

export interface OAuthConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}
export const OAUTH_AUTHORIZE = "https://apis.roblox.com/oauth/v1/authorize";
const OAUTH_TOKEN = "https://apis.roblox.com/oauth/v1/token";
const OAUTH_REVOKE = "https://apis.roblox.com/oauth/v1/token/revoke";
const OAUTH_USERINFO = "https://apis.roblox.com/oauth/v1/userinfo";

const b64url = (b: Buffer) => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export function pkcePair() {
  const verifier = b64url(crypto.randomBytes(48));
  return { verifier, challenge: b64url(crypto.createHash("sha256").update(verifier).digest()) };
}
export const newState = () => b64url(crypto.randomBytes(24));

export function authorizeUrl(c: OAuthConfig, state: string, challenge: string): string {
  const u = new URL(OAUTH_AUTHORIZE);
  u.searchParams.set("client_id", c.clientId);
  u.searchParams.set("redirect_uri", c.redirectUri);
  u.searchParams.set("scope", "openid profile");
  u.searchParams.set("response_type", "code");
  u.searchParams.set("state", state);
  u.searchParams.set("code_challenge", challenge);
  u.searchParams.set("code_challenge_method", "S256");
  return u.toString();
}

const basic = (c: OAuthConfig) => "Basic " + Buffer.from(`${c.clientId}:${c.clientSecret}`).toString("base64");

/** kod z przekierowania -> konto Roblox (sub = numer, preferred_username = nazwa). Token nie jest nigdzie zapisywany. */
export async function oauthIdentity(f: Fetcher, c: OAuthConfig, code: string, verifier: string): Promise<{ id: number; name: string }> {
  const tok = await safeFetch(f, OAUTH_TOKEN, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", authorization: basic(c) },
    body: new URLSearchParams({ grant_type: "authorization_code", code, code_verifier: verifier }).toString(),
  });
  const t = json(tok);
  const access = typeof t.access_token === "string" ? t.access_token : "";
  if (tok.status !== 200 || !access) throw new RobloxError("Roblox nie potwierdził logowania (kod wygasł albo jest zły) - spróbuj jeszcze raz", 400);
  try {
    const info = await safeFetch(f, OAUTH_USERINFO, { headers: { authorization: "Bearer " + access } });
    const u = json(info);
    const id = Number(u.sub);
    if (info.status !== 200 || !Number.isSafeInteger(id) || id <= 0) throw new RobloxError("Roblox nie podał numeru konta", 502);
    const name = typeof u.preferred_username === "string" && ROBLOX_NAME_RE.test(u.preferred_username) ? u.preferred_username : String(id);
    return { id, name };
  } finally {
    // token nie jest już potrzebny - unieważniamy go od razu (refresh token też, jeśli przyszedł)
    for (const token of [access, typeof t.refresh_token === "string" ? t.refresh_token : ""].filter(Boolean))
      void safeFetch(f, OAUTH_REVOKE, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", authorization: basic(c) },
        body: new URLSearchParams({ token }).toString(),
      }).catch(() => {});
  }
}

// ---------- limity ----------

/** prosty limit: najwyżej `max` zdarzeń w oknie `ms` na klucz */
export class RateLimit {
  private hits = new Map<string, number[]>();
  constructor(
    private max: number,
    private ms: number,
  ) {}
  /** true = wolno (i liczy to zdarzenie) */
  take(key: string, now = Date.now()): boolean {
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < this.ms);
    if (list.length >= this.max) {
      this.hits.set(key, list);
      return false;
    }
    list.push(now);
    this.hits.set(key, list);
    if (this.hits.size > 5000) for (const [k, v] of this.hits) if (!v.some((t) => now - t < this.ms)) this.hits.delete(k);
    return true;
  }
}
