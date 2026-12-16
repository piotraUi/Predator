// Połączenie konta Predator z kontem Roblox i import WŁASNYCH ubrań z Robloxa (okno "Ubrania z Robloxa" w Studio).
// Dwa sposoby potwierdzenia, że konto Roblox jest twoje (wybiera gracz):
//  1) kod w opisie profilu Roblox (serwer czyta publiczny opis),
//  2) "Połącz z Robloxem" - oficjalne OAuth 2.0 Robloxa (kod autoryzacji + PKCE, zakresy openid profile).
// Połączenie zostaje na stałe (można je rozłączyć); jedno konto Roblox = jedno konto Predator.
// Nigdy nie pytamy o hasło ani ciasteczko Robloxa. Tokeny OAuth nie są zapisywane (unieważniane od razu).
// Klucz API Open Cloud i dane aplikacji OAuth ustawia właściciel serwera (panel admina albo zmienne środowiskowe);
// nie trafiają do przeglądarki ani do logów.
import express from "express";
import { jsonBody } from "./body.ts";
import { requireAuth, type AuthedRequest } from "./auth.ts";
import { db, users } from "./db.ts";
import { settings } from "./settings.ts";
import { parseRobloxAssetUrl } from "../../shared/ugcCloth.ts";
import {
  authorizeUrl,
  descriptionHasCode,
  importClothing,
  newState,
  newVerifyCode,
  oauthIdentity,
  pkcePair,
  RateLimit,
  RobloxError,
  ROBLOX_NAME_RE,
  userByName,
  userDescription,
  type Fetcher,
  type OAuthConfig,
} from "./robloxCore.ts";
import { rememberImport } from "./ugc.ts";

db.exec(`
CREATE TABLE IF NOT EXISTS roblox_links (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  roblox_id INTEGER NOT NULL UNIQUE,
  roblox_name TEXT NOT NULL,
  method TEXT NOT NULL,          -- 'code' | 'oauth'
  linked_at INTEGER NOT NULL
);
`);

interface LinkRow {
  user_id: number;
  roblox_id: number;
  roblox_name: string;
  method: "code" | "oauth";
  linked_at: number;
}
export const robloxLinks = {
  of: (userId: number) => db.prepare("SELECT * FROM roblox_links WHERE user_id = ?").get(userId) as LinkRow | undefined,
  byRobloxId: (robloxId: number) => db.prepare("SELECT * FROM roblox_links WHERE roblox_id = ?").get(robloxId) as LinkRow | undefined,
  /** null = połączono, inaczej komunikat */
  link(userId: number, robloxId: number, name: string, method: "code" | "oauth"): string | null {
    const other = robloxLinks.byRobloxId(robloxId);
    if (other && other.user_id !== userId) return "To konto Roblox jest już połączone z innym kontem Predator";
    db.prepare(
      "INSERT INTO roblox_links (user_id, roblox_id, roblox_name, method, linked_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET roblox_id = excluded.roblox_id, roblox_name = excluded.roblox_name, method = excluded.method, linked_at = excluded.linked_at",
    ).run(userId, robloxId, name, method, Date.now());
    return null;
  },
  unlink: (userId: number) => db.prepare("DELETE FROM roblox_links WHERE user_id = ?").run(userId),
};

// ---------- ustawienia właściciela serwera ----------

/** klucz API Open Cloud (asset delivery) - zmienna ROBLOX_API_KEY albo panel admina */
export const robloxApiKey = () => process.env.ROBLOX_API_KEY || settings.get("roblox_api_key") || "";
export function oauthConfig(): OAuthConfig | null {
  const clientId = process.env.ROBLOX_OAUTH_CLIENT_ID || settings.get("roblox_oauth_client_id") || "";
  const clientSecret = process.env.ROBLOX_OAUTH_CLIENT_SECRET || settings.get("roblox_oauth_client_secret") || "";
  const redirectUri = process.env.ROBLOX_OAUTH_REDIRECT_URI || settings.get("roblox_oauth_redirect") || "";
  return clientId && clientSecret && redirectUri ? { clientId, clientSecret, redirectUri } : null;
}
/** stan dla panelu admina - bez wartości kluczy */
export function robloxStatus() {
  const key = robloxApiKey();
  return {
    apiKey: !!key,
    apiKeyFromEnv: !!process.env.ROBLOX_API_KEY,
    oauthClientId: process.env.ROBLOX_OAUTH_CLIENT_ID || settings.get("roblox_oauth_client_id") || "",
    oauthSecret: !!(process.env.ROBLOX_OAUTH_CLIENT_SECRET || settings.get("roblox_oauth_client_secret")),
    oauthRedirect: process.env.ROBLOX_OAUTH_REDIRECT_URI || settings.get("roblox_oauth_redirect") || "",
    oauthFromEnv: !!(process.env.ROBLOX_OAUTH_CLIENT_ID || process.env.ROBLOX_OAUTH_CLIENT_SECRET || process.env.ROBLOX_OAUTH_REDIRECT_URI),
    oauthReady: !!oauthConfig(),
    links: (db.prepare("SELECT COUNT(*) AS c FROM roblox_links").get() as { c: number }).c,
  };
}
/** zapis ustawień z panelu admina; zwraca komunikat błędu albo null */
export function saveRobloxSettings(b: Record<string, unknown>): string | null {
  if (typeof b.apiKey === "string") {
    const k = b.apiKey.trim();
    if (k && !/^[A-Za-z0-9+/=_.\-]{20,2000}$/.test(k)) return "To nie wygląda na klucz API Robloxa";
    settings.set("roblox_api_key", k || null);
  }
  if (typeof b.oauthClientId === "string") {
    const v = b.oauthClientId.trim();
    if (v && !/^\d{5,30}$/.test(v)) return "Client ID aplikacji OAuth Robloxa to sama liczba";
    settings.set("roblox_oauth_client_id", v || null);
  }
  if (typeof b.oauthSecret === "string") {
    const v = b.oauthSecret.trim();
    if (v && !/^[A-Za-z0-9+/=_.\-]{10,500}$/.test(v)) return "To nie wygląda na sekret aplikacji OAuth";
    settings.set("roblox_oauth_client_secret", v || null);
  }
  if (typeof b.oauthRedirect === "string") {
    const v = b.oauthRedirect.trim();
    if (v && !/^https:\/\/[^\s?#]{3,240}\/api\/roblox\/oauth\/callback$/.test(v) && !/^http:\/\/localhost(:\d+)?\/api\/roblox\/oauth\/callback$/.test(v))
      return "Adres przekierowania musi wyglądać tak: https://twoj-serwer/api/roblox/oauth/callback";
    settings.set("roblox_oauth_redirect", v || null);
  }
  return null;
}

// ---------- API ----------

export const robloxRouter = express.Router();
const fail = (res: express.Response, status: number, error: string) => res.status(status).json({ error });
/** fetch do Robloxa (podmieniany w testach) */
let fetcher: Fetcher = (url, init) => fetch(url, init);
export const setRobloxFetcher = (f: Fetcher) => (fetcher = f);

// limity: na gracza i dla całego serwera (Roblox też ma limity zapytań)
const verifyLimit = new RateLimit(8, 10 * 60_000);
const importLimit = new RateLimit(6, 10 * 60_000);
const importDaily = new RateLimit(30, 86_400_000);
const oauthLimit = new RateLimit(10, 10 * 60_000);
const globalLimit = new RateLimit(120, 60_000);
const busy = new Set<number>();

const handle = (res: express.Response, e: unknown) => {
  if (e instanceof RobloxError) return res.status(e.status).json({ error: e.message, needsKey: e.needsKey || undefined });
  console.warn("Roblox:", (e as Error)?.message);
  fail(res, 500, "Coś poszło nie tak - spróbuj jeszcze raz");
};

/** oczekujące weryfikacje kodem w opisie (30 minut) */
const pendingCodes = new Map<number, { robloxId: number; name: string; code: string; until: number }>();
/** oczekujące logowania OAuth: stan -> gracz i weryfikator PKCE (10 minut, jednorazowe) */
const pendingOauth = new Map<string, { userId: number; verifier: string; until: number }>();

const linkOut = (userId: number) => {
  const l = robloxLinks.of(userId);
  const p = pendingCodes.get(userId);
  return {
    linked: l ? { robloxId: l.roblox_id, name: l.roblox_name, method: l.method, linkedAt: l.linked_at } : null,
    pending: p && p.until > Date.now() ? { name: p.name, code: p.code, until: p.until } : null,
    oauth: !!oauthConfig(),
    apiKey: !!robloxApiKey(),
  };
};

robloxRouter.get("/roblox/link", requireAuth, (req, res) => res.json(linkOut((req as AuthedRequest).user.id)));

/** krok 1 (kod w opisie): nazwa konta Roblox -> kod do wklejenia w opis profilu */
robloxRouter.post("/roblox/verify/start", jsonBody("10kb"), requireAuth, async (req, res) => {
  const me = (req as AuthedRequest).user;
  const name = String(req.body?.username ?? "").trim();
  if (!ROBLOX_NAME_RE.test(name)) return fail(res, 400, "Wpisz nazwę konta Roblox (3-20 znaków: litery, cyfry, _)");
  if (!verifyLimit.take("u" + me.id) || !globalLimit.take("all")) return fail(res, 429, "Za dużo prób - poczekaj kilka minut");
  try {
    const u = await userByName(fetcher, name);
    if (!u) return fail(res, 404, "Nie ma takiego konta Roblox");
    const other = robloxLinks.byRobloxId(u.id);
    if (other && other.user_id !== me.id) return fail(res, 409, "To konto Roblox jest już połączone z innym kontem Predator");
    const code = newVerifyCode();
    pendingCodes.set(me.id, { robloxId: u.id, name: u.name, code, until: Date.now() + 30 * 60_000 });
    res.json(linkOut(me.id));
  } catch (e) {
    handle(res, e);
  }
});

/** krok 2: serwer czyta publiczny opis profilu i szuka kodu */
robloxRouter.post("/roblox/verify/check", requireAuth, async (req, res) => {
  const me = (req as AuthedRequest).user;
  const p = pendingCodes.get(me.id);
  if (!p || p.until < Date.now()) return fail(res, 400, "Kod wygasł - zacznij jeszcze raz");
  if (!verifyLimit.take("u" + me.id) || !globalLimit.take("all")) return fail(res, 429, "Za dużo prób - poczekaj kilka minut");
  try {
    const desc = await userDescription(fetcher, p.robloxId, robloxApiKey());
    if (desc === null)
      return fail(res, 503, "Roblox nie pokazuje publicznie opisów profili, a serwer nie ma klucza API Robloxa, którym mógłby go odczytać. Użyj „Połącz z Robloxem” albo poproś admina o klucz API.");
    if (!descriptionHasCode(desc, p.code))
      return fail(res, 400, `Nie widzę kodu ${p.code} w opisie konta ${p.name}. Zapisz opis na Robloxie (może być widoczny po minucie) i spróbuj znowu.`);
    const err = robloxLinks.link(me.id, p.robloxId, p.name, "code");
    if (err) return fail(res, 409, err);
    pendingCodes.delete(me.id);
    res.json({ ...linkOut(me.id), message: `Połączono z kontem Roblox ${p.name}. Kod możesz już usunąć z opisu.` });
  } catch (e) {
    handle(res, e);
  }
});

/** "Połącz z Robloxem" (OAuth 2.0): adres strony logowania Robloxa */
robloxRouter.post("/roblox/oauth/start", requireAuth, (req, res) => {
  const me = (req as AuthedRequest).user;
  const cfg = oauthConfig();
  if (!cfg) return fail(res, 400, "Logowanie przez Robloxa nie jest włączone na tym serwerze - użyj kodu w opisie profilu");
  if (!oauthLimit.take("u" + me.id)) return fail(res, 429, "Za dużo prób - poczekaj kilka minut");
  const now = Date.now();
  for (const [k, v] of pendingOauth) if (v.until < now || v.userId === me.id) pendingOauth.delete(k);
  const state = newState();
  const { verifier, challenge } = pkcePair();
  pendingOauth.set(state, { userId: me.id, verifier, until: now + 10 * 60_000 });
  res.json({ url: authorizeUrl(cfg, state, challenge) });
});

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const page = (ok: boolean, text: string) =>
  `<!doctype html><html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Predator - konto Roblox</title>` +
  `<style>body{font-family:system-ui,sans-serif;background:#16171d;color:#eee;display:grid;place-items:center;min-height:100vh;margin:0}main{max-width:420px;padding:28px;border-radius:14px;background:#22242c;text-align:center}h1{font-size:22px;color:${ok ? "#6fdc8c" : "#ff7b7b"}}button{margin-top:14px;padding:10px 18px;border:0;border-radius:8px;background:#3a86ff;color:#fff;font-size:15px}</style></head>` +
  `<body><main><h1>${ok ? "✅ Połączono" : "❌ Nie udało się"}</h1><p>${esc(text)}</p><p>Możesz zamknąć to okno i wrócić do Predatora.</p><button onclick="window.close()">Zamknij</button></main></body></html>`;

/** powrót z Robloxa: sprawdzenie stanu (jednorazowy, 10 minut), wymiana kodu, numer konta, połączenie */
robloxRouter.get("/roblox/oauth/callback", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'");
  const state = typeof req.query.state === "string" ? req.query.state : "";
  const code = typeof req.query.code === "string" ? req.query.code : "";
  const p = state ? pendingOauth.get(state) : undefined;
  if (p) pendingOauth.delete(state);
  if (!p || p.until < Date.now()) return res.status(400).send(page(false, "Ten link logowania wygasł albo jest nieważny. Zacznij jeszcze raz w Predatorze."));
  if (req.query.error || !code || code.length > 2000) return res.status(400).send(page(false, "Logowanie na Robloxie zostało przerwane albo nie dano zgody."));
  const cfg = oauthConfig();
  if (!cfg) return res.status(400).send(page(false, "Logowanie przez Robloxa jest wyłączone na tym serwerze."));
  if (!users.byId(p.userId)) return res.status(400).send(page(false, "Nie ma takiego konta Predator."));
  try {
    const who = await oauthIdentity(fetcher, cfg, code, p.verifier);
    const err = robloxLinks.link(p.userId, who.id, who.name, "oauth");
    if (err) return res.status(409).send(page(false, err));
    pendingCodes.delete(p.userId);
    res.send(page(true, `Konto Roblox ${who.name} jest połączone z twoim kontem Predator.`));
  } catch (e) {
    res.status(400).send(page(false, e instanceof RobloxError ? e.message : "Coś poszło nie tak - spróbuj jeszcze raz."));
  }
});

robloxRouter.delete("/roblox/link", requireAuth, (req, res) => {
  const me = (req as AuthedRequest).user;
  robloxLinks.unlink(me.id);
  pendingCodes.delete(me.id);
  res.json(linkOut(me.id));
});

/**
 * Import jednego ubrania z linku katalogu Robloxa. Tylko gdy konto Roblox jest połączone i jest twórcą
 * ubrania (albo właścicielem grupy, która je stworzyła). Zwraca podgląd szablonu i jednorazowy token do publikacji.
 */
robloxRouter.post("/roblox/import", jsonBody("10kb"), requireAuth, async (req, res) => {
  const me = (req as AuthedRequest).user;
  const link = robloxLinks.of(me.id);
  if (!link) return fail(res, 403, "Najpierw połącz swoje konto Roblox - import działa tylko dla twoich ubrań");
  const assetId = parseRobloxAssetUrl(String(req.body?.url ?? ""));
  if (!assetId) return fail(res, 400, "Wklej link do koszulki albo spodni z katalogu roblox.com (np. https://www.roblox.com/catalog/123456/Nazwa)");
  if (busy.has(me.id)) return fail(res, 429, "Poprzedni import jeszcze trwa");
  if (!importLimit.take("u" + me.id) || !importDaily.take("u" + me.id)) return fail(res, 429, "Za dużo importów - poczekaj chwilę");
  if (!globalLimit.take("all")) return fail(res, 429, "Serwer pobiera teraz dużo ubrań - spróbuj za minutę");
  busy.add(me.id);
  try {
    const r = await importClothing(fetcher, { assetId, robloxUserId: link.roblox_id, apiKey: robloxApiKey() });
    const importToken = rememberImport(me.id, { type: r.type, name: r.name, png: r.png, robloxAssetId: assetId });
    res.json({ importToken, type: r.type, name: r.name, assetId, image: "data:image/png;base64," + r.png.toString("base64") });
  } catch (e) {
    handle(res, e);
  } finally {
    busy.delete(me.id);
  }
});
