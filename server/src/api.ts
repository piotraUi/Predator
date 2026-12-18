import { jsonBody } from "./body.ts";
import { demoBlocks } from "../../shared/demos/blocks.ts";
import { HTML_STARTER } from "../../shared/htmlGame.ts";
import { parseWnPack, wnProjectInfo } from "./wnPack.ts";
import { wnTool, wnEngineDir } from "./wnServer.ts";
import { giveGamesToCreator } from "./creators.ts";
import { emptyWorld2D, topDownWorld2D } from "../../shared/world2d.ts";
import express, { type Response } from "express";
import { matchMaker } from "colyseus";
import { CATALOG, findItem } from "../../shared/catalog.ts";
import { DEFAULT_AVATAR } from "../../shared/catalog.ts";
import { filterChat, hasProfanity } from "../../shared/chatFilter.ts";
import type { Avatar, ChatMessage, Conversation, FriendInfo, WorldInfo } from "../../shared/types.ts";
import { DEFAULT_MAX_PLAYERS, MAX_PLAYERS_LIMIT } from "../../shared/types.ts";
import { emptyWorld, sanitizeWorld, welcomeBadge } from "../../shared/world.ts";
import {
  checkPassword,
  hashPassword,
  newSession,
  requireAuth,
  validateCredentials,
  type AuthedRequest,
} from "./auth.ts";
import { config } from "./config.ts";
import { live } from "./live.ts";
import { alerts, badges, canEdit, db, editors, friends, isAdminName, isSuperAdmin, models, plugins, purchases, messages, sessions, toPublicUser, users, votes, wnScores, wnVersions, WN_VERSION_GAP_MS, worlds, type MessageRow, type WorldListRow } from "./db.ts";
import { presence } from "./presence.ts";
import { parseThumbnail } from "./thumbnail.ts";
import { blood } from "./gutokid.ts";
import { scary } from "./unknownBot.ts";
import { answerInvite } from "./bigBattle.ts";
import { blocks, mutes, privacy, sanitizePrivacy, stock, trades } from "./social.ts";
import { beforePublish, moderateMessage, moderateName, queueWorldScan } from "./moderation.ts";
import { buyUgc, ugcCatalog, ugcWearError } from "./ugc.ts";
import { buyUgcItem, ugcItemsCatalog, ugcItemWearError } from "./ugcItems.ts";
import { parseUgcItemId } from "../../shared/ugcItem.ts";
import { DEFAULT_BODY, isBodyId } from "../../shared/rig.ts";
import { parseUgcId } from "../../shared/ugcCloth.ts";
import { userFromToken } from "./auth.ts";

export const api = express.Router();
// gry mogą zawierać modele 3D postaci (.glb), więc limit jest duży
api.use(jsonBody("60mb"));

const fail = (res: Response, status: number, error: string) => res.status(status).json({ error });

const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const MAX_WORLDS_PER_USER = 20;

function worldInfo(w: WorldListRow): WorldInfo {
  return {
    id: w.id,
    name: w.name,
    description: w.description,
    ownerId: w.owner_id,
    ownerName: w.owner_name,
    maxPlayers: w.max_players,
    published: !!w.published,
    visits: w.visits,
    playing: presence.worldCount(w.id),
    updatedAt: w.updated_at,
    hasThumbnail: !!w.has_thumb,
    ...(w.thumb_custom ? { customThumbnail: true } : {}),
    likes: w.likes,
    dislikes: w.dislikes,
    ...(w.genre ? { genre: w.genre } : {}),
    ...(w.kind === "html" ? { kind: "html" as const } : w.kind === "wn" ? { kind: "wn" as const } : {}),
  };
}

export const infoById = (id: number) => {
  const row = worlds.listRow(id);
  return row ? worldInfo(row) : undefined;
};

export const parseAvatar = (json: string): Avatar => {
  try {
    return { ...DEFAULT_AVATAR, ...JSON.parse(json) };
  } catch {
    return DEFAULT_AVATAR;
  }
};

// ---------- Konta ----------

api.post("/register", async (req, res) => {
  const { username, password } = req.body ?? {};
  const err = validateCredentials(username, password);
  if (err) return fail(res, 400, err);
  if (hasProfanity(username)) return fail(res, 400, "Ten nick jest niedozwolony - wybierz inny");
  if (users.byName(username)) return fail(res, 409, "Ten nick jest już zajęty");
  // moderacja AI (Groq) - nick sprawdzony też pod kątem obraźliwych treści
  if (!(await moderateName(username, null, "nick")).ok) return fail(res, 400, "Ten nick jest niedozwolony - wybierz inny");
  if (users.byName(username)) return fail(res, 409, "Ten nick jest już zajęty");
  const { hash, salt } = hashPassword(password);
  const user = users.create(username, hash, salt);
  // twórca gry (np. Ludzik 4 -> Fadnmade) dostaje swoją grę, gdy założy konto
  giveGamesToCreator(user);
  res.json({ token: newSession(user.id), user: toPublicUser(user) });
});

api.post("/login", (req, res) => {
  const { username, password } = req.body ?? {};
  const user = typeof username === "string" ? users.byName(username) : undefined;
  if (!user || typeof password !== "string" || !checkPassword(password, user))
    return fail(res, 401, "Zły nick lub hasło");
  const ban = users.activeBan(user);
  if (ban) return void res.status(403).json({ error: "To konto jest zablokowane", ban });
  res.json({ token: newSession(user.id), user: toPublicUser(user), haunt: blood.has(user.id), scary: scary.has(user.id) });
});

api.post("/logout", requireAuth, (req, res) => {
  sessions.remove((req as AuthedRequest).token);
  res.json({ ok: true });
});

/** Dane zalogowanego gracza + codzienny bonus */
api.get("/me", requireAuth, (req, res) => {
  const user = (req as AuthedRequest).user;
  presence.touch(user.id);
  const dailyBonus = users.claimDaily(user.id, config.dailyBonus);
  res.json({ user: toPublicUser(users.byId(user.id)!), haunt: blood.has(user.id), scary: scary.has(user.id), dailyBonus, blocked: blocks.list(user.id), privacy: privacy.get(user.id) });
});

// ---------- blokowanie i prywatność ----------

/** blokada: koniec znajomości, wiadomości, zaproszeń i rozmów głosowych */
api.post("/blocks", requireAuth, (req, res) => {
  const me = (req as AuthedRequest).user;
  const other = users.byId(Number(req.body?.userId)) ?? users.byName(String(req.body?.username ?? ""));
  if (!other || other.id === me.id) return fail(res, 404, "Nie ma takiego gracza");
  blocks.add(me.id, other.id);
  friends.remove(me.id, other.id);
  res.json({ ok: true, blocked: blocks.list(me.id) });
});

api.delete("/blocks/:id", requireAuth, (req, res) => {
  const me = (req as AuthedRequest).user;
  blocks.remove(me.id, Number(req.params.id));
  res.json({ ok: true, blocked: blocks.list(me.id) });
});

api.put("/privacy", requireAuth, (req, res) => {
  const me = (req as AuthedRequest).user;
  privacy.set(me.id, sanitizePrivacy(req.body));
  res.json(privacy.get(me.id));
});

// ---------- Awatar i sklep ----------

api.get("/catalog", (req, res) => {
  const sold = stock.all();
  // ubrania graczy (zatwierdzone): wystawione + moje i kupione; token jest opcjonalny
  const me = userFromToken(req.headers.authorization?.replace(/^Bearer /, ""));
  res.json([...CATALOG.map((i) => (i.limited ? { ...i, stockLeft: Math.max(0, i.limited - (sold[i.id] ?? 0)) } : i)), ...ugcCatalog(me), ...ugcItemsCatalog(me)]);
});

/** sprawdza i składa nowy wygląd (kolory, przedmioty, które gracz ma) - albo zwraca błąd */
function buildAvatar(user: ReturnType<typeof toPublicUser>, a: Partial<Avatar>): { next: Avatar } | { error: string; status: number } {
  const next: Avatar = { ...user.avatar };
  for (const k of ["head", "torso", "arms", "legs", "hairColor"] as const) {
    if (typeof a[k] === "string" && COLOR_RE.test(a[k]!)) next[k] = a[k]!;
  }
  // typ ciała (shared/rig.ts): każdy jest darmowy; zwykłe ciało nie jest zapisywane (stare awatary bez zmian)
  if (a.body !== undefined) {
    if (!isBodyId(a.body)) return { error: "Nieznany typ ciała", status: 400 };
    if (a.body === DEFAULT_BODY) delete next.body;
    else next.body = a.body;
  }
  for (const k of ["hair", "hat", "face", "shirt", "pants", "back", "neck", "acc"] as const) {
    const id = a[k];
    if (typeof id !== "string") continue;
    if (id === "none" && k !== "face") {
      next[k] = "none";
      continue;
    }
    // ubranie gracza ("ugc-shirt-12"): tylko zatwierdzone, własne / kupione / darmowe
    if ((k === "shirt" || k === "pants") && parseUgcId(id)) {
      const err = ugcWearError(user, id, k);
      if (err) return { error: err, status: err === "Nieznany przedmiot" ? 400 : 403 };
      next[k] = id;
      continue;
    }
    // czapka, włosy, plecy zrobione przez gracza ("ugc-hat-3"): zatwierdzone, własne / kupione / darmowe
    if ((k === "hat" || k === "hair" || k === "back") && parseUgcItemId(id)) {
      const err = ugcItemWearError(user, id, k);
      if (err) return { error: err, status: err === "Nieznany przedmiot" ? 400 : 403 };
      next[k] = id;
      continue;
    }
    const item = findItem(id);
    if (!item || item.type !== k) return { error: "Nieznany przedmiot", status: 400 };
    // darmowe rzeczy ma każdy (także konta sprzed dodania nowych przedmiotów)
    if (!user.inventory.includes(id) && (item.price > 0 || item.offsale)) return { error: "Nie masz tego przedmiotu", status: 403 };
    next[k] = id;
  }
  return { next };
}

api.put("/avatar", requireAuth, (req, res) => {
  const user = toPublicUser((req as AuthedRequest).user);
  const r = buildAvatar(user, req.body as Partial<Avatar>);
  if ("error" in r) return fail(res, r.status, r.error);
  users.setAvatar(user.id, r.next);
  res.json({ user: toPublicUser(users.byId(user.id)!) });
});

// ---------- zapisane skiny ----------

const MAX_SKINS = 12;
db.exec(`CREATE TABLE IF NOT EXISTS skins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  avatar TEXT NOT NULL,
  created_at INTEGER NOT NULL
)`);
type SkinRow = { id: number; user_id: number; name: string; avatar: string; created_at: number };
const skinOut = (r: SkinRow) => ({ id: r.id, name: r.name, avatar: { ...DEFAULT_AVATAR, ...(JSON.parse(r.avatar) as Partial<Avatar>) } as Avatar });
api.get("/skins", requireAuth, (req, res) => {
  const u = (req as AuthedRequest).user;
  res.json((db.prepare("SELECT * FROM skins WHERE user_id = ? ORDER BY id DESC").all(u.id) as unknown as SkinRow[]).map(skinOut));
});
/** zapisuje aktualny wygląd pod nazwą */
api.post("/skins", requireAuth, (req, res) => {
  const u = (req as AuthedRequest).user;
  const count = (db.prepare("SELECT COUNT(*) AS c FROM skins WHERE user_id = ?").get(u.id) as { c: number }).c;
  if (count >= MAX_SKINS) return fail(res, 400, `Możesz zapisać maksymalnie ${MAX_SKINS} skinów - usuń któryś`);
  const name = filterChat(String(req.body?.name ?? "").trim()).slice(0, 24) || `Skin ${count + 1}`;
  db.prepare("INSERT INTO skins (user_id, name, avatar, created_at) VALUES (?, ?, ?, ?)").run(u.id, name, JSON.stringify(toPublicUser(u).avatar), Date.now());
  res.json((db.prepare("SELECT * FROM skins WHERE user_id = ? ORDER BY id DESC").all(u.id) as unknown as SkinRow[]).map(skinOut));
});
/** zakłada zapisany skin (przedmioty, których już nie masz, są pomijane) */
api.post("/skins/:id/wear", requireAuth, (req, res) => {
  const u = (req as AuthedRequest).user;
  const row = db.prepare("SELECT * FROM skins WHERE id = ? AND user_id = ?").get(Number(req.params.id), u.id) as SkinRow | undefined;
  if (!row) return fail(res, 404, "Nie ma takiego skina");
  const pub = toPublicUser(u);
  const saved = JSON.parse(row.avatar) as Partial<Avatar>;
  // zostawiamy tylko to, co gracz nadal może nosić
  const ok: Partial<Avatar> = {};
  for (const [k, v] of Object.entries(saved) as [keyof Avatar, string][]) {
    const r = buildAvatar(pub, { [k]: v });
    if (!("error" in r)) ok[k] = v;
  }
  const r = buildAvatar(pub, ok);
  if ("error" in r) return fail(res, r.status, r.error);
  users.setAvatar(u.id, r.next);
  res.json({ user: toPublicUser(users.byId(u.id)!) });
});
api.delete("/skins/:id", requireAuth, (req, res) => {
  const u = (req as AuthedRequest).user;
  db.prepare("DELETE FROM skins WHERE id = ? AND user_id = ?").run(Number(req.params.id), u.id);
  res.json({ ok: true });
});

api.post("/buy", requireAuth, (req, res) => {
  const user = toPublicUser((req as AuthedRequest).user);
  if (parseUgcId(String(req.body?.itemId))) {
    const err = buyUgc((req as AuthedRequest).user, String(req.body?.itemId));
    if (err) return fail(res, err.status, err.error);
    return res.json({ user: toPublicUser(users.byId(user.id)!) });
  }
  if (parseUgcItemId(req.body?.itemId)) {
    const err = buyUgcItem((req as AuthedRequest).user, String(req.body?.itemId));
    if (err) return fail(res, err.status, err.error);
    return res.json({ user: toPublicUser(users.byId(user.id)!) });
  }
  const item = findItem(String(req.body?.itemId));
  if (!item) return fail(res, 404, "Nie ma takiego przedmiotu");
  if (user.inventory.includes(item.id)) return fail(res, 400, "Już to masz");
  if (item.offsale) return fail(res, 400, "Tego nie da się kupić");
  if (user.coins < item.price) return fail(res, 400, "Za mało monet");
  // limitowane: ostatnie sztuki - rezerwacja przed zapłatą
  if (item.limited && !stock.take(item.id, item.limited)) return fail(res, 400, "Wyprzedane! Zdobądź go przez wymianę");
  users.addCoins(user.id, -item.price);
  users.setInventory(user.id, [...user.inventory, item.id]);
  res.json({ user: toPublicUser(users.byId(user.id)!) });
});

// ---------- Gry (światy) ----------

/** Lista opublikowanych gier: ?q=szukaj&genre=kategoria&sort=popular|rating|liked|visits|new */
api.get("/worlds", requireAuth, (req, res) => {
  const q = String(req.query.q ?? "").trim().slice(0, 40);
  const genre = String(req.query.genre ?? "").slice(0, 20);
  const list = worlds.published(q.replace(/[%_]/g, ""), genre).map(worldInfo);
  const popularity = (w: WorldInfo) => w.visits + w.likes * 20 - w.dislikes * 10;
  const rating = (w: WorldInfo) => (w.likes + 1) / (w.likes + w.dislikes + 2); // wygładzone, żeby 1 głos nie dawał 100%
  switch (req.query.sort) {
    case "popular":
      // najpierw ile osób gra teraz, potem popularność: wizyty i łapki (w dół odejmują)
      list.sort((a, b) => b.playing - a.playing || popularity(b) - popularity(a));
      break;
    case "liked":
      list.sort((a, b) => b.likes - a.likes || rating(b) - rating(a));
      break;
    case "rating":
      list.sort((a, b) => rating(b) - rating(a) || b.visits - a.visits);
      break;
    case "new":
      list.sort((a, b) => b.updatedAt - a.updatedAt);
      break;
  }
  res.json(list);
});

/**
 * Gra HTML: kod strony (opublikowanej albo własnej / współtworzonej). Moderacja ukrywa grę, jeśli kod jest zły,
 * a ukryta gra nie jest opublikowana - więc tu jej nie dostaną inni gracze.
 */
api.get("/worlds/:id/html", requireAuth, (req, res) => {
  const me = (req as AuthedRequest).user;
  const w = worlds.byId(Number(req.params.id));
  if (!w || w.kind !== "html") return fail(res, 404, "Nie ma takiej gry HTML");
  if (!w.published && !canEdit(w, me.id)) return fail(res, 404, "Nie ma takiej gry HTML");
  const data = sanitizeWorld(JSON.parse(w.data));
  res.json({ id: w.id, name: w.name, html: data.html ?? "", ownerName: users.byId(w.owner_id)?.username ?? "?" });
});

/**
 * Gra 2D Waternelo: paczka projektu do odtwarzacza (opublikowana albo własna / współtworzona).
 * Jak przy grach HTML: ukryta przez moderację gra nie jest opublikowana, więc inni jej tu nie dostaną.
 */
api.get("/worlds/:id/wn", requireAuth, (req, res) => {
  const me = (req as AuthedRequest).user;
  const w = worlds.byId(Number(req.params.id));
  if (!w || w.kind !== "wn") return fail(res, 404, "Nie ma takiej gry");
  if (!w.published && !canEdit(w, me.id)) return fail(res, 404, "Nie ma takiej gry");
  const data = sanitizeWorld(JSON.parse(w.data));
  const project = wnProjectInfo(data.wn?.pack ?? "");
  res.json({ id: w.id, name: w.name, pack: data.wn?.pack ?? "", ownerName: users.byId(w.owner_id)?.username ?? "?", maxPlayers: w.max_players, net: project.net });
});

/**
 * Narzędzia dla asystenta AI i MCP w Studio Waternelo: sprawdzenie projektu ("check") i uruchomienie bez okna ("run": liczba klatek,
 * wejście klawiszy/myszy, zrzut ekranu PNG jako data URL). Silnik działa na serwerze (WebAssembly), paczka musi przejść walidację.
 */
const wnToolRate = new Map<number, number[]>();
api.post("/wn/tool", requireAuth, async (req, res) => {
  const me = (req as AuthedRequest).user;
  const now = Date.now();
  const recent = (wnToolRate.get(me.id) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= 20) return fail(res, 429, "Za dużo uruchomień - poczekaj chwilę (limit 20 na minutę)");
  wnToolRate.set(me.id, [...recent, now]);
  const b = req.body ?? {};
  const pack = typeof b.pack === "string" ? b.pack : "";
  const info = parseWnPack(pack);
  if (!info.ok || !info.files.has("project.json")) return fail(res, 400, info.error ?? "Brak project.json w paczce");
  if (!wnEngineDir()) return fail(res, 503, "Silnik 2D nie jest zbudowany na tym serwerze");
  try {
    const kind = b.tool === "run" ? "run" : "check";
    const result = await wnTool(kind, pack, {
      frames: Math.min(1800, Math.max(1, Math.round(Number(b.frames) || 120))),
      inputs: Array.isArray(b.inputs) ? b.inputs.slice(0, 40) : [],
      scene: typeof b.scene === "string" ? b.scene.slice(0, 120) : "",
      screenshot: b.screenshot !== false,
    });
    const out = result.png ? { ...result, png: "data:image/png;base64," + result.png } : result;
    res.json(out);
  } catch (e) {
    fail(res, 500, (e as Error).message);
  }
});

/** tabele wyników gry Waternelo (score_add / score_set / score_max na serwerze gry) */
api.get("/worlds/:id/scores", requireAuth, (req, res) => {
  const me = (req as AuthedRequest).user;
  const w = worlds.byId(Number(req.params.id));
  if (!w || w.kind !== "wn" || (!w.published && !canEdit(w, me.id))) return fail(res, 404, "Nie ma takiej gry");
  const board = typeof req.query.board === "string" ? req.query.board.slice(0, 30) : "";
  res.json({ boards: wnScores.boards(w.id), ...(board ? { board, top: wnScores.top(w.id, board, 20) } : {}) });
});

/** wejście do gry HTML: wizyta w statystykach i monety dla twórcy (raz na 10 minut od jednego gracza) */
const lastHtmlVisit = new Map<string, number>();
api.post("/worlds/:id/visit", requireAuth, (req, res) => {
  const me = (req as AuthedRequest).user;
  const w = worlds.byId(Number(req.params.id));
  if (!w || (w.kind !== "html" && w.kind !== "wn") || (!w.published && !canEdit(w, me.id))) return fail(res, 404, "Nie ma takiej gry");
  const key = `${me.id}:${w.id}`;
  const now = Date.now();
  if (w.owner_id !== me.id && now - (lastHtmlVisit.get(key) ?? 0) > 10 * 60_000) {
    lastHtmlVisit.set(key, now);
    worlds.addVisit(w.id);
    users.addCoins(w.owner_id, config.creatorCoinsPerVisit);
  }
  res.json({ ok: true });
});

/** Strona gry - dla opublikowanych albo własnych */
api.get("/worlds/:id/info", requireAuth, (req, res) => {
  const me = (req as AuthedRequest).user;
  const info = infoById(Number(req.params.id));
  if (!info || (!info.published && info.ownerId !== me.id)) return fail(res, 404, "Nie ma takiej gry");
  res.json({ ...info, myVote: votes.get(me.id, info.id), badges: badgeInfo(info.id, me.id), products: productInfo(info.id, me.id) });
});

/** sklep gry: produkty i czy je mam */
function productInfo(worldId: number, userId: number): WorldInfo["products"] {
  const w = worlds.byId(worldId);
  const defs = w ? (sanitizeWorld(JSON.parse(w.data)).products ?? []) : [];
  if (!defs.length) return [];
  const mine = new Set(purchases.owned(worldId, userId));
  return defs.map((d) => ({ ...d, owned: d.kind === "pass" && mine.has(d.id) }));
}

/** odznaki gry: ile osób je zdobyło i czy mam je ja */
function badgeInfo(worldId: number, userId: number): WorldInfo["badges"] {
  const w = worlds.byId(worldId);
  if (!w) return [];
  const defs = sanitizeWorld(JSON.parse(w.data)).badges ?? [];
  const counts = new Map(badges.forWorld(worldId).map((r) => [r.badge_id, r.n]));
  const mine = new Set(badges.mine(userId, worldId));
  return defs.map((d) => ({ ...d, earned: counts.get(d.id) ?? 0, mine: mine.has(d.id) }));
}

/** Miniaturka - zwykły obrazek (bez logowania, żeby działał w <img>) */
api.get("/worlds/:id/thumbnail", (req, res) => {
  const thumb = worlds.thumbnail(Number(req.params.id));
  const m = thumb ? /^data:(image\/[a-z]+);base64,(.*)$/.exec(thumb) : null;
  if (!m) return fail(res, 404, "Brak miniaturki");
  res.setHeader("Content-Type", m[1]);
  // adres zawiera ?v=<data zmiany>, więc można trzymać długo
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  res.end(Buffer.from(m[2], "base64"));
});

/** Własna miniaturka (tylko twórca gry, każdy rodzaj gry): obrazek z dysku albo zdjęcie z gry */
function changeThumbnail(req: express.Request, res: Response, thumb: string | null) {
  const w = worlds.byId(Number(req.params.id));
  if (!w) return fail(res, 404, "Nie ma takiej gry");
  if (w.owner_id !== (req as AuthedRequest).user.id) return fail(res, 403, "Tylko twórca gry może zmieniać miniaturkę");
  worlds.setCustomThumbnail(w.id, thumb);
  // opublikowana gra: moderacja sprawdza nowy obrazek
  if (thumb && w.published) queueWorldScan(w.id, 1000);
  res.json(infoById(w.id));
}
api.put("/worlds/:id/thumbnail", requireAuth, (req, res) => {
  const thumb = parseThumbnail(req.body?.image);
  if (!thumb) return fail(res, 400, "Miniaturka musi być obrazkiem JPEG, PNG albo WebP (do 300 KB)");
  changeThumbnail(req, res, thumb);
});
api.delete("/worlds/:id/thumbnail", requireAuth, (req, res) => changeThumbnail(req, res, null));

api.post("/worlds/:id/vote", requireAuth, (req, res) => {
  const me = (req as AuthedRequest).user;
  const info = infoById(Number(req.params.id));
  if (!info || !info.published) return fail(res, 404, "Nie ma takiej gry");
  const v = Number(req.body?.value);
  votes.set(me.id, info.id, v > 0 ? 1 : v < 0 ? -1 : 0);
  res.json({ ...infoById(info.id)!, myVote: votes.get(me.id, info.id) });
});

// ---------- biblioteka modeli ----------
const MAX_MODELS_PER_USER = 100;
const MODEL_ICON_RE = /^\p{Extended_Pictographic}[\u{FE0F}\u{200D}\p{Extended_Pictographic}]{0,6}$/u;

/** model w bibliotece: klocki + to, czego potrzebują (narzędzia, postacie, animacje, zachowania) */
function sanitizeModel(input: unknown) {
  const m = (input ?? {}) as Record<string, unknown>;
  const clean = sanitizeWorld({ parts: m.parts, tools: m.tools, characters: m.characters, animations: m.animations, scripts: [] });
  if (!clean.parts.length) return null;
  const behaviors = Array.isArray(m.behaviors) ? m.behaviors.filter((b): b is string => typeof b === "string" && /^[a-z0-9_-]{1,30}$/i.test(b)).slice(0, 20) : [];
  return { v: 1 as const, parts: clean.parts, tools: clean.tools, characters: clean.characters, animations: clean.animations, behaviors };
}

api.get("/models", requireAuth, (req, res) => {
  const me = (req as AuthedRequest).user;
  const q = String(req.query.q ?? "").trim().replace(/[%_]/g, "").slice(0, 40);
  res.json(models.search(q, req.query.mine ? me.id : null).map((r) => ({ id: r.id, name: r.name, icon: r.icon, parts: r.parts, uses: r.uses, ownerName: r.owner_name, mine: r.owner_id === me.id, createdAt: r.created_at })));
});

api.post("/models", requireAuth, async (req, res) => {
  const me = (req as AuthedRequest).user;
  const name = String(req.body?.name ?? "").trim().slice(0, 40);
  if (!name) return fail(res, 400, "Podaj nazwę modelu");
  if (models.countByOwner(me.id) >= MAX_MODELS_PER_USER) return fail(res, 400, `Możesz udostępnić najwyżej ${MAX_MODELS_PER_USER} modeli`);
  const model = sanitizeModel(req.body?.model);
  if (!model) return fail(res, 400, "Model jest pusty");
  if (model.parts.length > 500) return fail(res, 400, "Model może mieć najwyżej 500 klocków");
  const data = JSON.stringify(model);
  if (data.length > 3_000_000) return fail(res, 400, "Model jest za duży");
  const icon = typeof req.body?.icon === "string" && MODEL_ICON_RE.test(req.body.icon) ? req.body.icon : "📦";
  if (!(await moderateName(name, me.id, "nazwa modelu")).ok) return fail(res, 400, "Ta nazwa jest niedozwolona");
  res.json({ id: models.create(me.id, filterChat(name) || name, icon, model.parts.length, data) });
});

api.get("/models/:id", requireAuth, (req, res) => {
  const m = models.get(Number(req.params.id));
  if (!m) return fail(res, 404, "Nie ma takiego modelu");
  models.used(m.id);
  res.json({ name: m.name, ...JSON.parse(m.data) });
});

api.delete("/models/:id", requireAuth, (req, res) => {
  const me = (req as AuthedRequest).user;
  const m = models.get(Number(req.params.id));
  if (!m) return fail(res, 404, "Nie ma takiego modelu");
  if (m.owner_id !== me.id && !isAdminName(me.username)) return fail(res, 403, "To nie twój model");
  models.remove(m.id);
  res.json({ ok: true });
});

// ---------- pluginy Studia ----------
const MAX_PLUGINS_PER_USER = 30;
const MAX_PLUGIN_CODE = 60_000;

api.get("/plugins", requireAuth, (req, res) => {
  const me = (req as AuthedRequest).user;
  const q = String(req.query.q ?? "").trim().replace(/[%_]/g, "").slice(0, 40);
  res.json(plugins.search(q, req.query.mine ? me.id : null).map((r) => ({ id: r.id, name: r.name, icon: r.icon, description: r.description, uses: r.uses, ownerName: r.owner_name, mine: r.owner_id === me.id, createdAt: r.created_at })));
});

api.post("/plugins", requireAuth, async (req, res) => {
  const me = (req as AuthedRequest).user;
  const name = String(req.body?.name ?? "").trim().slice(0, 40);
  if (!name) return fail(res, 400, "Podaj nazwę pluginu");
  const description = String(req.body?.description ?? "").trim().slice(0, 200);
  const code = String(req.body?.code ?? "");
  if (!code.trim()) return fail(res, 400, "Plugin jest pusty");
  if (code.length > MAX_PLUGIN_CODE) return fail(res, 400, "Plugin jest za duży (maks. 60 000 znaków)");
  if (plugins.countByOwner(me.id) >= MAX_PLUGINS_PER_USER) return fail(res, 400, `Możesz udostępnić najwyżej ${MAX_PLUGINS_PER_USER} pluginów`);
  const icon = typeof req.body?.icon === "string" && MODEL_ICON_RE.test(req.body.icon) ? req.body.icon : "🧩";
  if (!(await moderateName(name, me.id, "nazwa pluginu")).ok) return fail(res, 400, "Ta nazwa jest niedozwolona");
  res.json({ id: plugins.create(me.id, filterChat(name) || name, icon, filterChat(description) || description, code) });
});

api.get("/plugins/:id", requireAuth, (req, res) => {
  const p = plugins.get(Number(req.params.id));
  if (!p) return fail(res, 404, "Nie ma takiego pluginu");
  plugins.used(p.id);
  res.json({ name: p.name, code: p.code });
});

api.delete("/plugins/:id", requireAuth, (req, res) => {
  const me = (req as AuthedRequest).user;
  const p = plugins.get(Number(req.params.id));
  if (!p) return fail(res, 404, "Nie ma takiego pluginu");
  if (p.owner_id !== me.id && !isAdminName(me.username)) return fail(res, 403, "To nie twój plugin");
  plugins.remove(p.id);
  res.json({ ok: true });
});

api.get("/worlds/mine", requireAuth, (req, res) => {
  const me = (req as AuthedRequest).user.id;
  // własne gry i gry, które współtworzę
  res.json([...worlds.byOwner(me).map(worldInfo), ...editors.worldsOf(me).map((w) => ({ ...worldInfo(w), coEditor: true }))]);
});

// ---------- współtwórcy (Studio razem) ----------
api.get("/worlds/:id/editors", requireAuth, (req, res) => {
  const w = worlds.byId(Number(req.params.id));
  if (!w || !canEdit(w, (req as AuthedRequest).user.id)) return fail(res, 404, "Nie ma takiej gry");
  res.json({ owner: users.byId(w.owner_id)?.username ?? "?", editors: editors.list(w.id) });
});

api.post("/worlds/:id/editors", requireAuth, (req, res) => {
  const me = (req as AuthedRequest).user;
  const w = worlds.byId(Number(req.params.id));
  if (!w) return fail(res, 404, "Nie ma takiej gry");
  if (w.owner_id !== me.id) return fail(res, 403, "Tylko twórca gry może dodawać współtwórców");
  const u = users.byName(String(req.body?.username ?? "").trim());
  if (!u || u.id === me.id) return fail(res, 404, "Nie ma takiego gracza");
  if (friends.get(me.id, u.id)?.status !== "accepted") return fail(res, 400, "Współtwórcą może być tylko znajomy");
  if (editors.list(w.id).length >= 10) return fail(res, 400, "Najwyżej 10 współtwórców");
  editors.add(w.id, u.id);
  alerts.add(u.id, `🛠️ ${me.username} dodał(a) cię jako współtwórcę gry „${w.name}”. Znajdziesz ją w zakładce Twórz.`);
  res.json({ ok: true, editors: editors.list(w.id) });
});

api.delete("/worlds/:id/editors/:userId", requireAuth, (req, res) => {
  const me = (req as AuthedRequest).user;
  const w = worlds.byId(Number(req.params.id));
  if (!w) return fail(res, 404, "Nie ma takiej gry");
  const uid = Number(req.params.userId);
  // twórca usuwa każdego, współtwórca może zrezygnować sam
  if (w.owner_id !== me.id && uid !== me.id) return fail(res, 403, "Tylko twórca gry może usuwać współtwórców");
  editors.remove(w.id, uid);
  res.json({ ok: true, editors: editors.list(w.id) });
});

api.post("/worlds", requireAuth, (req, res) => {
  const user = (req as AuthedRequest).user;
  if (worlds.byOwner(user.id).length >= MAX_WORLDS_PER_USER)
    return fail(res, 400, `Możesz mieć maksymalnie ${MAX_WORLDS_PER_USER} gier`);
  const name = String(req.body?.name ?? "").trim().slice(0, 40) || "Moja gra";
  const mode = req.body?.mode;
  const base =
    mode === "2d" || mode === "2dtop"
      ? { ...emptyWorld(), parts: [], mode: "2d" as const, world2d: mode === "2dtop" ? topDownWorld2D() : emptyWorld2D() }
      : mode === "blocks"
        ? demoBlocks(Math.floor(Math.random() * 1_000_000))
        : mode === "html"
          ? { ...emptyWorld(), parts: [], mode: "html" as const, html: HTML_STARTER }
          : mode === "wn"
            ? { ...emptyWorld(), parts: [], mode: "wn" as const, wn: { pack: "" } }
            : emptyWorld();
  // każda nowa gra ma od razu odznakę za wejście - twórca może ją zmienić w Studio
  const data = mode === "html" || mode === "wn" ? sanitizeWorld(base) : { ...base, badges: base.badges?.length ? base.badges : [welcomeBadge()] };
  const w = worlds.create(user.id, name, data, DEFAULT_MAX_PLAYERS);
  res.json(infoById(w.id));
});

/**
 * Pokoje gry (multiplayer) założone przez graczy: nazwa, ilu graczy, czy prywatny.
 * ?code=ABCD - pokój o tym kodzie (prywatne pokoje nie zdradzają kodu na liście).
 */
api.get("/worlds/:id/rooms", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const rooms = (await matchMaker.query({ name: "lobby" })).filter((r) => r.metadata?.worldId === id);
  const code = String(req.query.code ?? "").toUpperCase().trim();
  if (code) {
    const r = rooms.find((x) => x.metadata?.lobbyCode && x.metadata.lobbyCode === code);
    if (!r) return fail(res, 404, "Nie ma pokoju z takim kodem");
    return res.json({ roomId: r.roomId, name: r.metadata.lobby, players: r.clients, max: r.maxClients, private: true });
  }
  res.json(
    rooms
      .sort((a, b) => (a.metadata?.lobbyStarted ?? 0) - (b.metadata?.lobbyStarted ?? 0))
      .map((r) => ({ roomId: r.roomId, name: r.metadata?.lobby ?? "Pokój", players: r.clients, max: r.maxClients, private: !!r.metadata?.lobbyCode, full: r.clients >= r.maxClients || r.locked })),
  );
});

/** Pokoje gry 2D Waternelo (wnlobby). ?code=ABCDE - pokój o tym kodzie; kodów nie ma na liście. */
const codeLookups = new Map<number, { at: number; n: number }>();
api.get("/worlds/:id/wn/rooms", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const me = (req as AuthedRequest).user;
  const w = worlds.byId(id);
  if (!w || w.kind !== "wn" || (!w.published && !canEdit(w, me.id))) return fail(res, 404, "Nie ma takiej gry");
  const rooms = (await matchMaker.query({ name: "wnlobby" })).filter((r) => r.metadata?.worldId === id);
  const info = (r: (typeof rooms)[number]) => ({
    roomId: r.roomId,
    name: String(r.metadata?.lobby ?? "Pokój"),
    players: r.clients,
    max: r.maxClients,
    private: !!r.metadata?.lobbyCode,
    full: r.clients >= r.maxClients || r.locked,
  });
  const code = String(req.query.code ?? "").toUpperCase().trim();
  if (code) {
    // zgadywanie kodów: najwyżej 15 prób na minutę
    const now = Date.now();
    const seen = codeLookups.get(me.id);
    const cur = seen && now - seen.at < 60_000 ? seen : { at: now, n: 0 };
    if (++cur.n > 15) return fail(res, 429, "Za dużo prób - poczekaj chwilę");
    codeLookups.set(me.id, cur);
    const r = rooms.find((x) => x.metadata?.lobbyCode === code);
    return r ? res.json(info(r)) : fail(res, 404, "Nie ma pokoju z takim kodem");
  }
  res.json(rooms.sort((a, b) => (a.metadata?.lobbyStarted ?? 0) - (b.metadata?.lobbyStarted ?? 0)).map(info));
});

/** Lista działających serwerów gry (publicznych): ilu graczy, czy pełny, które miejsce i od kiedy działa */
api.get("/worlds/:id/servers", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const rooms = (await matchMaker.query({ name: "world" })).filter((r) => r.metadata?.worldId === id && !r.locked);
  rooms.sort((a, b) => b.clients - a.clients);
  res.json(
    rooms.slice(0, 50).map((r) => ({
      roomId: r.roomId,
      players: r.clients,
      max: r.maxClients,
      full: r.clients >= r.maxClients,
      place: String(r.metadata?.place ?? ""),
      since: r.createdAt ? +new Date(r.createdAt) : 0,
    })),
  );
});

/**
 * Wybór serwera dla przycisku "Graj": zamiast napełniać jeden serwer do pełna i dopiero potem zakładać
 * następny, gracz trafia na najmniej zapełniony serwer, który ma jeszcze zapas miejsca (miękki limit ~60%).
 * Gdy wszystkie są powyżej limitu - zakładamy nowy, więc na każdym serwerze zawsze zostaje trochę miejsc
 * (na znajomych i na tych, którzy dołączą po chwili).
 */
export const softCap = (max: number) => (max <= 3 ? max : Math.max(2, Math.ceil(max * 0.6)));
api.get("/worlds/:id/pick", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const place = typeof req.query.place === "string" ? req.query.place : "";
  const rooms = (await matchMaker.query({ name: "world" })).filter(
    (r) => r.metadata?.worldId === id && (r.metadata?.placeId ?? "") === place && !r.locked && r.clients < r.maxClients && r.clients < softCap(r.maxClients),
  );
  rooms.sort((a, b) => a.clients - b.clients || (a.createdAt ? +new Date(a.createdAt) : 0) - (b.createdAt ? +new Date(b.createdAt) : 0));
  res.json({ roomId: rooms[0]?.roomId ?? null });
});

/** Pełne dane świata do edytora (właściciel i współtwórcy) */
api.get("/worlds/:id", requireAuth, (req, res) => {
  const w = worlds.byId(Number(req.params.id));
  if (!w) return fail(res, 404, "Nie ma takiej gry");
  if (!canEdit(w, (req as AuthedRequest).user.id)) return fail(res, 403, "To nie twoja gra");
  res.json({ info: infoById(w.id), data: sanitizeWorld(JSON.parse(w.data)) });
});

api.put("/worlds/:id", requireAuth, (req, res) => {
  const w = worlds.byId(Number(req.params.id));
  if (!w) return fail(res, 404, "Nie ma takiej gry");
  const meId = (req as AuthedRequest).user.id;
  if (!canEdit(w, meId)) return fail(res, 403, "To nie twoja gra");
  const b = req.body ?? {};
  // publikować / ukrywać może tylko twórca
  if (w.owner_id !== meId) b.published = undefined;
  const maxPlayers = Math.round(Number(b.maxPlayers) || DEFAULT_MAX_PLAYERS);
  const wantPublish = b.published === undefined ? !!w.published : !!b.published;
  const nextData = sanitizeWorld(b.data === undefined ? JSON.parse(w.data) : b.data);
  // gra Waternelo: paczka musi być poprawna (pliki, rozmiary, bezpieczne ścieżki), a publikowana - niepusta
  if (nextData.mode === "wn") {
    const packInfo = parseWnPack(nextData.wn?.pack ?? "");
    if (!packInfo.ok) return fail(res, 400, packInfo.error ?? "Niepoprawna paczka gry");
    if (wantPublish && !packInfo.files.has("project.json")) return fail(res, 400, "Nie ma czego publikować - gra jest pusta");
    // odznaki gry zadeklarowane w project.json trafiają do strony gry (przyznaje je tylko skrypt serwera: give_badge)
    nextData.badges = wnProjectInfo(nextData.wn?.pack ?? "").badges;
  }
  // historia wersji: stan sprzed zapisu trafia do wersji, ale najwyżej raz na kilka minut (autozapis działa co kilka sekund)
  if (nextData.mode === "wn") {
    const before = (JSON.parse(w.data) as { wn?: { pack?: string } }).wn?.pack ?? "";
    if (before && before !== (nextData.wn?.pack ?? "")) {
      const last = wnVersions.latest(w.id);
      if (!last || Date.now() - last.created_at >= WN_VERSION_GAP_MS) wnVersions.add(w.id, before, "", "auto", parseWnPack(before).files.size);
    }
  }
  // gra zatrzymana przez moderację czeka na ponowne sprawdzenie, zanim znów będzie widoczna
  const mod = beforePublish(w.id, wantPublish, !!w.published);
  worlds.update(w.id, {
    name: String(b.name ?? w.name).trim().slice(0, 40) || w.name,
    description: String(b.description ?? w.description).slice(0, 500),
    maxPlayers: Math.min(MAX_PLAYERS_LIMIT, Math.max(1, maxPlayers)),
    published: mod.publish,
    data: nextData,
  });
  const thumb = parseThumbnail(b.thumbnail);
  if (thumb) {
    // studia HTML i Waternelo wysyłają tylko obrazek wybrany ręcznie; 3D i 2D - automatyczne zdjęcie widoku
    if (w.kind && w.owner_id === meId) worlds.setCustomThumbnail(w.id, thumb);
    else if (!worlds.isCustomThumbnail(w.id)) worlds.setThumbnail(w.id, thumb);
  }
  // opublikowane gry sprawdza moderacja AI (teksty, obrazki, dźwięki) - w tle
  if (wantPublish) queueWorldScan(w.id, mod.message ? 1000 : 8000);
  res.json({ ...infoById(w.id), moderation: mod.message });
});

// ---------- Historia wersji projektu gry Waternelo ----------

const versionInfo = (v: { id: number; created_at: number; label: string; kind: string; bytes: number; files: number }) => ({ id: v.id, at: v.created_at, label: v.label, kind: v.kind, bytes: v.bytes, files: v.files });
function wnVersionWorld(req: express.Request, res: Response) {
  const w = worlds.byId(Number(req.params.id));
  if (!w) return void fail(res, 404, "Nie ma takiej gry");
  if (!canEdit(w, (req as AuthedRequest).user.id)) return void fail(res, 403, "To nie twoja gra");
  if (JSON.parse(w.data).mode !== "wn") return void fail(res, 400, "To nie jest gra 2D silnika Waternelo");
  return w;
}
const currentWnPack = (w: { data: string }) => (JSON.parse(w.data) as { wn?: { pack?: string } }).wn?.pack ?? "";

api.get("/worlds/:id/wn/versions", requireAuth, (req, res) => {
  const w = wnVersionWorld(req, res);
  if (w) res.json({ versions: wnVersions.list(w.id).map(versionInfo) });
});

/** zapisuje bieżący (zapisany na serwerze) stan projektu jako nazwaną wersję */
api.post("/worlds/:id/wn/versions", requireAuth, (req, res) => {
  const w = wnVersionWorld(req, res);
  if (!w) return;
  const pack = currentWnPack(w);
  if (!pack) return fail(res, 400, "Projekt jest jeszcze pusty");
  const label = String(req.body?.label ?? "").trim().slice(0, 60) || "Moja wersja";
  const v = wnVersions.add(w.id, pack, label, "manual", parseWnPack(pack).files.size);
  if (!v) {
    // taki stan już jest zapisany: nadajemy mu nazwę (ale nie zamazujemy nazwy nadanej wcześniej przez twórcę)
    const last = wnVersions.latest(w.id)!;
    if (last.kind !== "manual" || !last.label) db.prepare("UPDATE wn_versions SET label = ?, kind = 'manual' WHERE id = ?").run(label, last.id);
  }
  res.json({ versions: wnVersions.list(w.id).map(versionInfo) });
});

/** przywraca wersję: obecny stan trafia najpierw do historii, więc przywrócenie też można cofnąć */
api.post("/worlds/:id/wn/versions/:vid/restore", requireAuth, (req, res) => {
  const w = wnVersionWorld(req, res);
  if (!w) return;
  const pack = wnVersions.pack(w.id, Number(req.params.vid));
  if (pack === null) return fail(res, 404, "Nie ma takiej wersji");
  const checked = parseWnPack(pack);
  if (!checked.ok) return fail(res, 400, checked.error ?? "Wersja jest uszkodzona");
  const current = currentWnPack(w);
  if (current && current !== pack) wnVersions.add(w.id, current, "Przed przywróceniem wersji", "restore", parseWnPack(current).files.size);
  const data = JSON.parse(w.data);
  data.wn = { ...(data.wn ?? {}), pack };
  data.badges = wnProjectInfo(pack).badges;
  worlds.update(w.id, { name: w.name, description: w.description, maxPlayers: w.max_players, published: !!w.published, data: sanitizeWorld(data) });
  if (w.published) queueWorldScan(w.id, 8000);
  res.json({ pack, versions: wnVersions.list(w.id).map(versionInfo) });
});

api.delete("/worlds/:id/wn/versions/:vid", requireAuth, (req, res) => {
  const w = wnVersionWorld(req, res);
  if (!w) return;
  wnVersions.remove(w.id, Number(req.params.vid));
  res.json({ versions: wnVersions.list(w.id).map(versionInfo) });
});

api.delete("/worlds/:id", requireAuth, (req, res) => {
  const w = worlds.byId(Number(req.params.id));
  if (!w) return fail(res, 404, "Nie ma takiej gry");
  if (w.owner_id !== (req as AuthedRequest).user.id) return fail(res, 403, "To nie twoja gra");
  worlds.remove(w.id);
  res.json({ ok: true });
});

// ---------- Znajomi ----------

api.get("/friends", requireAuth, (req, res) => {
  const me = (req as AuthedRequest).user;
  presence.touch(me.id);
  const list: FriendInfo[] = friends.list(me.id).map((f) => {
    const status: FriendInfo["status"] =
      f.status === "accepted" ? "accepted" : f.user_id === me.id ? "outgoing" : "incoming";
    const p = status === "accepted" ? presence.get(f.other_id) : { online: false, playing: null };
    // ktoś ukrył, w co gra - znajomi widzą tylko "online"
    const playing = p.playing && privacy.get(f.other_id).showPlaying !== "none" ? p.playing : null;
    return { id: f.other_id, username: f.username, avatar: parseAvatar(f.avatar), status, online: p.online, playing };
  });
  list.sort((a, b) => Number(b.online) - Number(a.online) || a.username.localeCompare(b.username));
  res.json(list);
});

api.post("/friends/request", requireAuth, (req, res) => {
  const me = (req as AuthedRequest).user;
  const other = users.byName(String(req.body?.username ?? ""));
  if (!other) return fail(res, 404, "Nie ma takiego gracza");
  if (other.id === me.id) return fail(res, 400, "Nie możesz dodać siebie 🙂");
  if (blocks.between(me.id, other.id)) return fail(res, 403, "Nie możesz zaprosić tej osoby");
  const existing = friends.get(me.id, other.id);
  if (existing?.status === "accepted") return fail(res, 400, "Już jesteście znajomymi");
  if (existing && existing.user_id === other.id) {
    // ta osoba już nas zaprosiła - akceptujemy
    friends.accept(other.id, me.id);
    return res.json({ ok: true, accepted: true });
  }
  if (existing) return fail(res, 400, "Zaproszenie już wysłane");
  if (privacy.get(other.id).friendRequests === "none") return fail(res, 403, "Ta osoba nie przyjmuje zaproszeń do znajomych");
  friends.request(me.id, other.id);
  res.json({ ok: true });
});

api.post("/friends/:id/accept", requireAuth, (req, res) => {
  const me = (req as AuthedRequest).user;
  const f = friends.get(me.id, Number(req.params.id));
  if (!f || f.status !== "pending" || f.friend_id !== me.id) return fail(res, 404, "Brak zaproszenia");
  friends.accept(f.user_id, me.id);
  res.json({ ok: true });
});

api.delete("/friends/:id", requireAuth, (req, res) => {
  friends.remove((req as AuthedRequest).user.id, Number(req.params.id));
  res.json({ ok: true });
});

// ---------- Czat ze znajomymi ----------

const toMsg = (m: MessageRow, me: number): ChatMessage => ({ id: m.id, fromMe: m.from_id === me, text: m.text, at: m.created_at });
const areFriends = (a: number, b: number) => friends.get(a, b)?.status === "accepted";
const lastSent = new Map<number, number>();

api.get("/chat", requireAuth, (req, res) => {
  const me = (req as AuthedRequest).user;
  presence.touch(me.id);
  const list: Conversation[] = [];
  for (const m of messages.conversations(me.id)) {
    const otherId = m.from_id === me.id ? m.to_id : m.from_id;
    const other = users.byId(otherId);
    if (!other) continue;
    list.push({
      friend: { id: other.id, username: other.username, avatar: parseAvatar(other.avatar), online: presence.get(other.id).online },
      last: toMsg(m, me.id),
      unread: m.unread,
    });
  }
  res.json(list);
});

api.get("/chat/:id", requireAuth, (req, res) => {
  const me = (req as AuthedRequest).user;
  const other = Number(req.params.id);
  if (!areFriends(me.id, other)) return fail(res, 403, "Możesz pisać tylko ze znajomymi");
  const after = Number(req.query.after) || 0;
  const list = messages.between(me.id, other, after).map((m) => toMsg(m, me.id));
  messages.markRead(me.id, other);
  res.json(list);
});

api.post("/chat/:id", requireAuth, async (req, res) => {
  const me = (req as AuthedRequest).user;
  const other = Number(req.params.id);
  if (!areFriends(me.id, other)) return fail(res, 403, "Możesz pisać tylko ze znajomymi");
  const now = Date.now();
  if (now - (lastSent.get(me.id) ?? 0) < 500) return fail(res, 429, "Za szybko - chwilę poczekaj");
  lastSent.set(me.id, now);
  const muted = mutes.message(me.id);
  if (muted) return fail(res, 403, muted);
  if (blocks.between(me.id, other)) return fail(res, 403, "Nie możesz pisać do tej osoby");
  if (privacy.get(other).messages === "none") return fail(res, 403, "Ta osoba wyłączyła wiadomości");
  const text = isSuperAdmin(me.username) ? String(req.body?.text ?? "").trim().slice(0, 300) : filterChat(String(req.body?.text ?? ""));
  if (!text) return fail(res, 400, "Pusta wiadomość");
  const mod = await moderateMessage(String(req.body?.text ?? ""), me.id, "wiadomość prywatna");
  if (!mod.ok) return fail(res, 400, "🛡️ Wiadomość zablokowana przez moderację: " + mod.reason);
  const id = messages.send(me.id, other, text);
  res.json({ id, fromMe: true, text, at: now } satisfies ChatMessage);
});

/** Liczniki do czerwonych kropek: zaproszenia i nieprzeczytane wiadomości */
api.get("/notifications", requireAuth, (req, res) => {
  const me = (req as AuthedRequest).user;
  presence.touch(me.id);
  const requests = friends.list(me.id).filter((f) => f.status === "pending" && f.friend_id === me.id).length;
  res.json({
    friendRequests: requests,
    unreadMessages: messages.unreadCount(me.id),
    coins: users.byId(me.id)?.coins ?? 0,
    trades: trades.incoming(me.id),
    alerts: alerts.unread(me.id).map((a) => ({ id: a.id, text: a.text, at: a.created_at })),
  });
});

/** powiadomienia na żywo (znajomy online / gra w… / zaproszenie) - znikają po odebraniu */
api.get("/live", requireAuth, (req, res) => {
  const me = (req as AuthedRequest).user;
  presence.touch(me.id);
  res.json(live.drain(me.id));
});

/** zaproszenie moderatora do wielkiej walki: "Dołącz" (join = true) albo "Nie teraz" - tylko adresat, tylko przez 30 s */
api.post("/battle/answer", requireAuth, async (req, res) => {
  const me = (req as AuthedRequest).user;
  const r = await answerInvite(me.id, String(req.body?.id ?? "").slice(0, 40), req.body?.join === true);
  if (!r.ok) return fail(res, 400, r.message ?? "Nie udało się");
  res.json(r);
});

/** zaproszenie znajomego do gry, w której właśnie jestem */
api.post("/invite", requireAuth, (req, res) => {
  const me = (req as AuthedRequest).user;
  const friendId = Number(req.body?.friendId);
  if (!areFriends(me.id, friendId)) return fail(res, 400, "Możesz zapraszać tylko znajomych");
  if (blocks.between(me.id, friendId) || privacy.get(friendId).invites === "none") return fail(res, 403, "Ta osoba nie przyjmuje zaproszeń do gier");
  const playing = presence.get(me.id).playing;
  if (!playing) return fail(res, 400, "Zapraszać możesz tylko w trakcie gry");
  const code = typeof req.body?.privateCode === "string" ? req.body.privateCode.slice(0, 20) : undefined;
  const sent = live.push(friendId, {
    kind: "invite",
    fromId: me.id,
    from: me.username,
    worldId: playing.worldId,
    worldName: playing.worldName,
    roomId: playing.roomId,
    ...(playing.private && code ? { privateCode: code } : {}),
  });
  if (!sent) return fail(res, 429, "Już zaprosiłeś tę osobę - poczekaj chwilę");
  // znajomy nie jest w Predatorze - zostawiamy wiadomość na czacie
  if (!presence.get(friendId).online) messages.send(me.id, friendId, `🎮 Zapraszam cię do gry „${playing.worldName}”! Wejdź, pogramy razem.`);
  res.json({ ok: true, online: presence.get(friendId).online });
});

api.post("/notifications/read", requireAuth, (req, res) => {
  alerts.markRead((req as AuthedRequest).user.id);
  res.json({ ok: true });
});
