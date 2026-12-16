// Ubrania graczy: własne koszulki i spodnie z szablonu PNG 585x559 (jak klasyczne ubrania Robloxa).
// Gracz wgrywa szablon (albo importuje własne ubranie z Robloxa - roblox.ts), nadaje nazwę i cenę, publikuje.
// Każde nowe ubranie najpierw sprawdza moderacja: AI (jak gry: obrazek i nazwa), a gdy AI jest wyłączone
// albo coś znajdzie - administrator / moderator w panelu. Dopiero zatwierdzone widzą inni i można je kupić.
import express from "express";
import crypto from "node:crypto";
import { filterChat, hasProfanity } from "../../shared/chatFilter.ts";
import type { CatalogItem } from "../../shared/catalog.ts";
import {
  UGC_CREATOR_SHARE,
  UGC_LIMITS,
  UGC_MAX_PRICE,
  UGC_NAME_MAX,
  parseUgcId,
  ugcItemId,
  type UgcClothType,
  type UgcStatus,
} from "../../shared/ugcCloth.ts";
import { jsonBody } from "./body.ts";
import { requireAuth, userFromToken, type AuthedRequest } from "./auth.ts";
import { alerts, db, isModeratorName, users, type UserRow } from "./db.ts";
import { aiEnabled, checkImages, checkTexts, modLog, moderateName } from "./moderation.ts";
import { checkTemplatePng, pngFromDataUrl } from "./robloxCore.ts";

db.exec(`
CREATE TABLE IF NOT EXISTS ugc_clothes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,                    -- 'shirt' | 'pants'
  name TEXT NOT NULL,
  price INTEGER NOT NULL DEFAULT 0,
  listed INTEGER NOT NULL DEFAULT 1,     -- 1 = w sklepie, 0 = tylko dla twórcy (np. postać w Studio) albo zdjęte ze sprzedaży
  status TEXT NOT NULL,                  -- 'pending' | 'flagged' | 'approved' | 'rejected'
  reason TEXT NOT NULL DEFAULT '',
  png BLOB NOT NULL,
  source TEXT NOT NULL DEFAULT 'upload', -- 'upload' | 'roblox'
  roblox_asset_id INTEGER,
  sales INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  reviewed_at INTEGER,
  reviewed_by TEXT
);
CREATE INDEX IF NOT EXISTS ugc_clothes_owner ON ugc_clothes(owner_id);
CREATE INDEX IF NOT EXISTS ugc_clothes_status ON ugc_clothes(status);
`);

interface Row {
  id: number;
  owner_id: number;
  type: UgcClothType;
  name: string;
  price: number;
  listed: number;
  status: UgcStatus;
  reason: string;
  png: Uint8Array;
  source: "upload" | "roblox";
  roblox_asset_id: number | null;
  sales: number;
  created_at: number;
  reviewed_at: number | null;
  reviewed_by: string | null;
}
type Meta = Omit<Row, "png"> & { owner_name: string };
const META = "c.id, c.owner_id, c.type, c.name, c.price, c.listed, c.status, c.reason, c.source, c.roblox_asset_id, c.sales, c.created_at, c.reviewed_at, c.reviewed_by, u.username AS owner_name";

export const ugc = {
  meta: (id: number) => db.prepare(`SELECT ${META} FROM ugc_clothes c JOIN users u ON u.id = c.owner_id WHERE c.id = ?`).get(id) as Meta | undefined,
  png: (id: number) => (db.prepare("SELECT png FROM ugc_clothes WHERE id = ?").get(id) as { png: Uint8Array } | undefined)?.png,
  mine: (ownerId: number) => db.prepare(`SELECT ${META} FROM ugc_clothes c JOIN users u ON u.id = c.owner_id WHERE c.owner_id = ? ORDER BY c.id DESC`).all(ownerId) as unknown as Meta[],
  approved: () => db.prepare(`SELECT ${META} FROM ugc_clothes c JOIN users u ON u.id = c.owner_id WHERE c.status = 'approved' ORDER BY c.id DESC LIMIT 2000`).all() as unknown as Meta[],
  /** do sprawdzenia (panel admina) */
  review: (status: "review" | "approved" | "rejected") =>
    db
      .prepare(`SELECT ${META} FROM ugc_clothes c JOIN users u ON u.id = c.owner_id WHERE ${status === "review" ? "c.status IN ('pending','flagged')" : "c.status = ?"} ORDER BY c.id ${status === "review" ? "ASC" : "DESC"} LIMIT 200`)
      .all(...(status === "review" ? [] : [status])) as unknown as Meta[],
  reviewCount: () => (db.prepare("SELECT COUNT(*) AS c FROM ugc_clothes WHERE status IN ('pending','flagged')").get() as { c: number }).c,
  counts(ownerId: number, now = Date.now()) {
    const q = (sql: string, ...a: (number | string)[]) => (db.prepare(sql).get(ownerId, ...a) as { c: number }).c;
    return {
      pending: q("SELECT COUNT(*) AS c FROM ugc_clothes WHERE owner_id = ? AND status IN ('pending','flagged')"),
      total: q("SELECT COUNT(*) AS c FROM ugc_clothes WHERE owner_id = ?"),
      today: q("SELECT COUNT(*) AS c FROM ugc_clothes WHERE owner_id = ? AND created_at > ?", now - 86_400_000),
      last: (db.prepare("SELECT MAX(created_at) AS m FROM ugc_clothes WHERE owner_id = ?").get(ownerId) as { m: number | null }).m ?? 0,
    };
  },
  create(o: { ownerId: number; type: UgcClothType; name: string; price: number; listed: boolean; png: Buffer; source: "upload" | "roblox"; robloxAssetId: number | null }) {
    const r = db
      .prepare("INSERT INTO ugc_clothes (owner_id, type, name, price, listed, status, png, source, roblox_asset_id, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)")
      .run(o.ownerId, o.type, o.name, o.price, o.listed ? 1 : 0, o.png, o.source, o.robloxAssetId, Date.now());
    return Number(r.lastInsertRowid);
  },
  setStatus: (id: number, status: UgcStatus, reason: string, by: string | null) =>
    db.prepare("UPDATE ugc_clothes SET status = ?, reason = ?, reviewed_at = ?, reviewed_by = ? WHERE id = ?").run(status, reason.slice(0, 300), Date.now(), by, id),
  setListed: (id: number, listed: boolean) => db.prepare("UPDATE ugc_clothes SET listed = ? WHERE id = ?").run(listed ? 1 : 0, id),
  sold: (id: number) => db.prepare("UPDATE ugc_clothes SET sales = sales + 1 WHERE id = ?").run(id),
  remove: (id: number) => db.prepare("DELETE FROM ugc_clothes WHERE id = ?").run(id),
};

const inventory = (u: UserRow) => JSON.parse(u.inventory) as string[];

/** opis do sklepu (kolor zastępczy: szary, dopóki szablon się nie wczyta) */
export function ugcCatalogItem(m: Meta, offsale = false): CatalogItem {
  return {
    id: ugcItemId(m.type, m.id),
    name: m.name,
    type: m.type,
    price: m.price,
    icon: m.type === "shirt" ? "👕" : "👖",
    color: "#9a9a9a",
    cloth: { color: "#9a9a9a", accent: "#9a9a9a", pattern: "plain", template: m.id },
    creator: m.owner_name,
    ...(offsale || !m.listed ? { offsale: true } : {}),
  };
}

/** zatwierdzone ubrania do /api/catalog: wystawione w sklepie + moje / kupione (nawet zdjęte ze sprzedaży) */
export function ugcCatalog(user: UserRow | undefined): CatalogItem[] {
  const inv = new Set(user ? inventory(user) : []);
  return ugc
    .approved()
    .filter((m) => m.listed || (user && (m.owner_id === user.id || inv.has(ugcItemId(m.type, m.id)))))
    .map((m) => ugcCatalogItem(m));
}

/** czy gracz może założyć to ubranie (null = tak, inaczej komunikat) */
export function ugcWearError(user: { id: number; inventory: string[] }, id: string, slot: string): string | null {
  const p = parseUgcId(id);
  if (!p || p.type !== slot) return "Nieznany przedmiot";
  const m = ugc.meta(p.id);
  if (!m || m.type !== p.type) return "Nieznany przedmiot";
  if (m.status !== "approved") return "To ubranie czeka jeszcze na sprawdzenie przez moderację";
  if (m.owner_id === user.id || user.inventory.includes(id)) return null;
  if (m.listed && m.price === 0) return null;
  return "Nie masz tego przedmiotu";
}

/** kupno ubrania gracza: monety od kupującego, część dla twórcy */
export function buyUgc(user: UserRow, id: string): { error: string; status: number } | null {
  const p = parseUgcId(id);
  const m = p ? ugc.meta(p.id) : undefined;
  if (!p || !m || m.type !== p.type || m.status !== "approved") return { error: "Nie ma takiego przedmiotu", status: 404 };
  const inv = inventory(user);
  if (inv.includes(id) || m.owner_id === user.id) return { error: "Już to masz", status: 400 };
  if (!m.listed) return { error: "Tego nie da się kupić", status: 400 };
  if (user.coins < m.price) return { error: "Za mało monet", status: 400 };
  users.addCoins(user.id, -m.price);
  users.setInventory(user.id, [...inv, id]);
  ugc.sold(m.id);
  const earn = Math.floor(m.price * UGC_CREATOR_SHARE);
  if (earn > 0) {
    users.addCoins(m.owner_id, earn);
    alerts.add(m.owner_id, `🛍️ ${user.username} kupił(a) twoje ubranie „${m.name}” - dostajesz ${earn} monet!`);
  }
  return null;
}

// ---------- import z Robloxa: wynik czeka chwilę na publikację ----------

const imports = new Map<string, { userId: number; type: UgcClothType; name: string; png: Buffer; robloxAssetId: number; until: number }>();
export function rememberImport(userId: number, d: { type: UgcClothType; name: string; png: Buffer; robloxAssetId: number }): string {
  const now = Date.now();
  for (const [k, v] of imports) if (v.until < now || v.userId === userId) imports.delete(k);
  const token = crypto.randomBytes(18).toString("hex");
  imports.set(token, { ...d, userId, until: now + 20 * 60_000 });
  return token;
}
function takeImport(userId: number, token: unknown) {
  const v = typeof token === "string" ? imports.get(token) : undefined;
  if (!v || v.userId !== userId || v.until < Date.now()) return null;
  imports.delete(token as string);
  return v;
}

// ---------- moderacja ----------

/** sprawdzenie nowego ubrania przez AI (w tle). Bez AI albo przy wątpliwości - czeka na administratora. */
export async function moderateUgc(id: number) {
  const m = ugc.meta(id);
  const png = ugc.png(id);
  if (!m || !png || m.status !== "pending") return;
  if (!aiEnabled()) return; // czeka na administratora / moderatora
  try {
    const [img] = await checkImages(["data:image/png;base64," + Buffer.from(png).toString("base64")]);
    const [txt] = await checkTexts([`Nazwa ubrania w sklepie: ${m.name}`], 30_000);
    const cur = ugc.meta(id);
    if (!cur || cur.status !== "pending") return;
    if (img.ok && txt.ok) {
      approveUgc(id, "Moderacja AI");
    } else {
      const reason = (!img.ok ? img.reason : txt.reason) || "niedozwolona treść";
      ugc.setStatus(id, "flagged", reason, "Moderacja AI");
      modLog.add("ubranie", m.owner_id, null, `${m.name} (#${m.id})`, reason);
      alerts.add(m.owner_id, `🛡️ Ubranie „${m.name}” czeka na sprawdzenie przez administratora (moderacja AI: ${reason}).`);
    }
  } catch (e) {
    // AI nie odpowiada - zostaje "pending" do sprawdzenia przez człowieka
    console.warn("Moderacja ubrania:", (e as Error).message);
  }
}

export function approveUgc(id: number, by: string) {
  const m = ugc.meta(id);
  if (!m) return false;
  ugc.setStatus(id, "approved", "", by);
  const owner = users.byId(m.owner_id);
  const itemId = ugcItemId(m.type, m.id);
  if (owner && !inventory(owner).includes(itemId)) users.setInventory(owner.id, [...inventory(owner), itemId]);
  alerts.add(m.owner_id, `✅ Ubranie „${m.name}” zostało zatwierdzone${m.listed ? " i jest w sklepie z awatarami" : " - możesz go używać"}!`);
  return true;
}

export function rejectUgc(id: number, reason: string, by: string) {
  const m = ugc.meta(id);
  if (!m) return false;
  ugc.setStatus(id, "rejected", reason, by);
  alerts.add(m.owner_id, `❌ Ubranie „${m.name}” zostało odrzucone przez moderację${reason ? ": " + reason : ""}.`);
  return true;
}

// ---------- API ----------

export const ugcRouter = express.Router();
const fail = (res: express.Response, status: number, error: string) => res.status(status).json({ error });
const metaOut = (m: Meta) => ({
  id: m.id,
  itemId: ugcItemId(m.type, m.id),
  type: m.type,
  name: m.name,
  price: m.price,
  listed: !!m.listed,
  status: m.status,
  reason: m.reason,
  source: m.source,
  robloxAssetId: m.roblox_asset_id,
  sales: m.sales,
  createdAt: m.created_at,
  ownerName: m.owner_name,
});

/** szablon PNG: zatwierdzony - dla każdego (jak miniaturki gier); inny - tylko twórca i moderacja (z tokenem) */
ugcRouter.get("/ugc/clothes/:id/template.png", (req, res) => {
  const id = Number(req.params.id);
  const m = Number.isSafeInteger(id) && id > 0 ? ugc.meta(id) : undefined;
  if (!m) return fail(res, 404, "Nie ma takiego ubrania");
  if (m.status !== "approved") {
    const u = userFromToken(req.headers.authorization?.replace(/^Bearer /, ""));
    if (!u || (u.id !== m.owner_id && !isModeratorName(u.username))) return fail(res, 404, "Nie ma takiego ubrania");
  }
  const png = ugc.png(id)!;
  res.setHeader("Content-Type", "image/png");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", m.status === "approved" ? "public, max-age=3600" : "private, no-store");
  res.end(Buffer.from(png));
});

/** moje ubrania (wszystkie statusy) i limity */
ugcRouter.get("/ugc/clothes/mine", requireAuth, (req, res) => {
  const me = (req as AuthedRequest).user;
  const c = ugc.counts(me.id);
  res.json({ items: ugc.mine(me.id).map(metaOut), limits: { ...UGC_LIMITS, maxPrice: UGC_MAX_PRICE, creatorShare: UGC_CREATOR_SHARE }, used: { pending: c.pending, total: c.total, today: c.today } });
});

/** publikacja jednego ubrania: szablon PNG (data URL) albo wynik importu z Robloxa (importToken) */
ugcRouter.post("/ugc/clothes", jsonBody("2mb"), requireAuth, async (req, res) => {
  const me = (req as AuthedRequest).user;
  const b = (req.body ?? {}) as Record<string, unknown>;
  const c = ugc.counts(me.id);
  if (c.pending >= UGC_LIMITS.pending) return fail(res, 429, `Najwyżej ${UGC_LIMITS.pending} ubrania mogą naraz czekać na sprawdzenie - poczekaj na moderację`);
  if (c.total >= UGC_LIMITS.total) return fail(res, 400, `Możesz mieć najwyżej ${UGC_LIMITS.total} ubrań - usuń któreś`);
  if (c.today >= UGC_LIMITS.perDay) return fail(res, 429, `Dziś opublikowałeś już ${UGC_LIMITS.perDay} ubrań - wróć jutro`);
  if (Date.now() - c.last < UGC_LIMITS.gapMs) return fail(res, 429, "Za szybko - poczekaj chwilę przed następnym ubraniem");

  let type: UgcClothType;
  let png: Buffer;
  let source: "upload" | "roblox" = "upload";
  let robloxAssetId: number | null = null;
  if (b.importToken !== undefined) {
    const imp = takeImport(me.id, b.importToken);
    if (!imp) return fail(res, 400, "Import z Robloxa wygasł - pobierz ubranie jeszcze raz");
    ({ type, png } = imp);
    source = "roblox";
    robloxAssetId = imp.robloxAssetId;
  } else {
    if (b.type !== "shirt" && b.type !== "pants") return fail(res, 400, "Wybierz: koszulka albo spodnie");
    type = b.type;
    const raw = pngFromDataUrl(b.image);
    if (!raw) return fail(res, 400, "Wgraj szablon jako obrazek PNG");
    const check = checkTemplatePng(raw);
    if (!check.ok) return fail(res, 400, check.error);
    png = check.png;
  }
  const rawName = String(b.name ?? "").replace(/\s+/g, " ").trim().slice(0, UGC_NAME_MAX);
  if (rawName.length < 2) return fail(res, 400, "Nazwa musi mieć co najmniej 2 znaki");
  if (hasProfanity(rawName)) return fail(res, 400, "Ta nazwa jest niedozwolona");
  const name = filterChat(rawName) || rawName;
  const price = Math.round(Number(b.price ?? 0));
  if (!Number.isFinite(price) || price < 0 || price > UGC_MAX_PRICE) return fail(res, 400, `Cena: od 0 do ${UGC_MAX_PRICE} monet`);
  const listed = b.listed !== false;
  if (!(await moderateName(name, me.id, "nazwa ubrania")).ok) return fail(res, 400, "Ta nazwa jest niedozwolona");
  const id = ugc.create({ ownerId: me.id, type, name, price: listed ? price : 0, listed, png, source, robloxAssetId });
  void moderateUgc(id);
  const m = ugc.meta(id)!;
  res.json({
    ...metaOut(m),
    message: aiEnabled()
      ? "🛡️ Ubranie jest sprawdzane przez moderację - pojawi się, gdy wszystko będzie w porządku."
      : "🛡️ Ubranie czeka na sprawdzenie przez moderatora - dostaniesz powiadomienie.",
  });
});

/** zdjęcie ze sprzedaży / usunięcie (sprzedane zostają u kupujących, więc tylko znikają ze sklepu) */
ugcRouter.delete("/ugc/clothes/:id", requireAuth, (req, res) => {
  const me = (req as AuthedRequest).user;
  const m = ugc.meta(Number(req.params.id));
  if (!m || m.owner_id !== me.id) return fail(res, 404, "Nie ma takiego ubrania");
  if (m.sales > 0) {
    ugc.setListed(m.id, false);
    return res.json({ ok: true, removed: false, message: "Ktoś już kupił to ubranie - zniknęło ze sklepu, ale kupujący je zachowają." });
  }
  ugc.remove(m.id);
  const itemId = ugcItemId(m.type, m.id);
  const inv = inventory(me).filter((x) => x !== itemId);
  users.setInventory(me.id, inv);
  res.json({ ok: true, removed: true });
});

/** panel admina / moderatora: przegląd ubrań */
export function mountUgcAdmin(admin: express.Router, log: (req: express.Request, action: string, target?: string, details?: string) => void) {
  admin.get("/ugc-clothes", (req, res) => {
    const s = req.query.status === "approved" || req.query.status === "rejected" ? req.query.status : "review";
    res.json({ items: ugc.review(s).map(metaOut), waiting: ugc.reviewCount() });
  });
  admin.post("/ugc-clothes/:id/approve", (req, res) => {
    const id = Number(req.params.id);
    const name = (req as unknown as AuthedRequest).user.username;
    if (!approveUgc(id, name)) return fail(res, 404, "Nie ma takiego ubrania");
    log(req, "Zatwierdził ubranie", `#${id}`, ugc.meta(id)?.name ?? "");
    res.json({ ok: true });
  });
  admin.post("/ugc-clothes/:id/reject", (req, res) => {
    const id = Number(req.params.id);
    const reason = String(req.body?.reason ?? "").trim().slice(0, 200);
    const name = (req as unknown as AuthedRequest).user.username;
    if (!rejectUgc(id, reason, name)) return fail(res, 404, "Nie ma takiego ubrania");
    log(req, "Odrzucił ubranie", `#${id}`, reason);
    res.json({ ok: true });
  });
}

// po restarcie: ubrania czekające na AI sprawdzamy jeszcze raz
setTimeout(() => {
  const rows = db.prepare("SELECT id FROM ugc_clothes WHERE status = 'pending'").all() as { id: number }[];
  rows.forEach((r, i) => setTimeout(() => void moderateUgc(r.id), 25_000 + i * 4000).unref());
}, 5000).unref();
