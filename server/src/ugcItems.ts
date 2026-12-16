// Przedmioty graczy: czapki, włosy, rzeczy na plecy (z klocków w Studio albo z modelu .obj + .mtl z Blendera)
// oraz animacje i tańce (z edytora animacji). Działa jak ubrania graczy (ugc.ts): twórca wysyła dane, nazwę i cenę,
// serwer sprawdza dane (shared/ugcItem.ts - te same limity co w kliencie), moderacja (AI: miniaturka i nazwa,
// bez AI albo przy wątpliwości - człowiek) zatwierdza, potem przedmiot jest w sklepie, a twórca dostaje część ceny.
import express from "express";
import { filterChat, hasProfanity } from "../../shared/chatFilter.ts";
import type { CatalogItem, ItemType } from "../../shared/catalog.ts";
import { UGC_CREATOR_SHARE, UGC_LIMITS, UGC_MAX_PRICE, UGC_NAME_MAX, type UgcStatus } from "../../shared/ugcCloth.ts";
import {
  UGC_ITEM_KINDS,
  UGC_KIND_ICONS,
  parseUgcItemId,
  ugcItemIdOf,
  validateUgcAccessory,
  validateUgcAnim,
  type UgcItemKind,
} from "../../shared/ugcItem.ts";
import { jsonBody } from "./body.ts";
import { requireAuth, userFromToken, type AuthedRequest } from "./auth.ts";
import { alerts, db, isModeratorName, users, type UserRow } from "./db.ts";
import { aiEnabled, checkImages, checkTexts, modLog, moderateName } from "./moderation.ts";
import { pngSize } from "./robloxCore.ts";

db.exec(`
CREATE TABLE IF NOT EXISTS ugc_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,                    -- 'hat' | 'hair' | 'back' | 'anim'
  name TEXT NOT NULL,
  price INTEGER NOT NULL DEFAULT 0,
  listed INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL,                  -- 'pending' | 'flagged' | 'approved' | 'rejected'
  reason TEXT NOT NULL DEFAULT '',
  data TEXT NOT NULL,                    -- JSON: akcesorium (UgcAccessory) albo animacja (AnimDef)
  thumb BLOB,                            -- miniaturka PNG (podgląd na postaci)
  source TEXT NOT NULL DEFAULT 'parts',  -- 'parts' | 'obj' | 'anim'
  sales INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  reviewed_at INTEGER,
  reviewed_by TEXT
);
CREATE INDEX IF NOT EXISTS ugc_items_owner ON ugc_items(owner_id);
CREATE INDEX IF NOT EXISTS ugc_items_status ON ugc_items(status);
`);

/** miniaturka: PNG do 200 KB, od 32 do 512 px */
export const THUMB_MAX_BYTES = 200_000;

interface Meta {
  id: number;
  owner_id: number;
  kind: UgcItemKind;
  name: string;
  price: number;
  listed: number;
  status: UgcStatus;
  reason: string;
  source: string;
  sales: number;
  created_at: number;
  reviewed_at: number | null;
  reviewed_by: string | null;
  owner_name: string;
  has_thumb: number;
}
const META = "c.id, c.owner_id, c.kind, c.name, c.price, c.listed, c.status, c.reason, c.source, c.sales, c.created_at, c.reviewed_at, c.reviewed_by, u.username AS owner_name, (c.thumb IS NOT NULL) AS has_thumb";
const FROM = "FROM ugc_items c JOIN users u ON u.id = c.owner_id";

export const ugcItems = {
  meta: (id: number) => db.prepare(`SELECT ${META} ${FROM} WHERE c.id = ?`).get(id) as Meta | undefined,
  data: (id: number) => (db.prepare("SELECT data FROM ugc_items WHERE id = ?").get(id) as { data: string } | undefined)?.data,
  thumb: (id: number) => (db.prepare("SELECT thumb FROM ugc_items WHERE id = ?").get(id) as { thumb: Uint8Array | null } | undefined)?.thumb ?? null,
  mine: (ownerId: number) => db.prepare(`SELECT ${META} ${FROM} WHERE c.owner_id = ? ORDER BY c.id DESC`).all(ownerId) as unknown as Meta[],
  approved: () => db.prepare(`SELECT ${META} ${FROM} WHERE c.status = 'approved' ORDER BY c.id DESC LIMIT 2000`).all() as unknown as Meta[],
  review: (status: "review" | "approved" | "rejected") =>
    db
      .prepare(`SELECT ${META} ${FROM} WHERE ${status === "review" ? "c.status IN ('pending','flagged')" : "c.status = ?"} ORDER BY c.id ${status === "review" ? "ASC" : "DESC"} LIMIT 200`)
      .all(...(status === "review" ? [] : [status])) as unknown as Meta[],
  reviewCount: () => (db.prepare("SELECT COUNT(*) AS c FROM ugc_items WHERE status IN ('pending','flagged')").get() as { c: number }).c,
  counts(ownerId: number, now = Date.now()) {
    const q = (sql: string, ...a: (number | string)[]) => (db.prepare(sql).get(ownerId, ...a) as { c: number }).c;
    return {
      pending: q("SELECT COUNT(*) AS c FROM ugc_items WHERE owner_id = ? AND status IN ('pending','flagged')"),
      total: q("SELECT COUNT(*) AS c FROM ugc_items WHERE owner_id = ?"),
      today: q("SELECT COUNT(*) AS c FROM ugc_items WHERE owner_id = ? AND created_at > ?", now - 86_400_000),
      last: (db.prepare("SELECT MAX(created_at) AS m FROM ugc_items WHERE owner_id = ?").get(ownerId) as { m: number | null }).m ?? 0,
    };
  },
  create(o: { ownerId: number; kind: UgcItemKind; name: string; price: number; listed: boolean; data: string; thumb: Buffer | null; source: string }) {
    const r = db
      .prepare("INSERT INTO ugc_items (owner_id, kind, name, price, listed, status, data, thumb, source, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)")
      .run(o.ownerId, o.kind, o.name, o.price, o.listed ? 1 : 0, o.data, o.thumb, o.source, Date.now());
    return Number(r.lastInsertRowid);
  },
  setStatus: (id: number, status: UgcStatus, reason: string, by: string | null) =>
    db.prepare("UPDATE ugc_items SET status = ?, reason = ?, reviewed_at = ?, reviewed_by = ? WHERE id = ?").run(status, reason.slice(0, 300), Date.now(), by, id),
  setListed: (id: number, listed: boolean) => db.prepare("UPDATE ugc_items SET listed = ? WHERE id = ?").run(listed ? 1 : 0, id),
  sold: (id: number) => db.prepare("UPDATE ugc_items SET sales = sales + 1 WHERE id = ?").run(id),
  remove: (id: number) => db.prepare("DELETE FROM ugc_items WHERE id = ?").run(id),
};

const inventory = (u: { inventory: string } | UserRow) => JSON.parse(u.inventory) as string[];
/** w sklepie: rodzaj przedmiotu (animacja = emotka) */
const itemType = (k: UgcItemKind): ItemType => (k === "anim" ? "emote" : k);

export function ugcItemCatalogItem(m: Meta): CatalogItem {
  return {
    id: ugcItemIdOf(m.kind, m.id),
    name: m.name,
    type: itemType(m.kind),
    price: m.price,
    icon: UGC_KIND_ICONS[m.kind],
    color: "#9a9a9a",
    creator: m.owner_name,
    ...(m.has_thumb ? { thumb: `/api/ugc/items/${m.id}/thumb.png` } : {}),
    ...(!m.listed ? { offsale: true } : {}),
  };
}

/** zatwierdzone przedmioty do /api/catalog: wystawione + moje i kupione */
export function ugcItemsCatalog(user: UserRow | undefined): CatalogItem[] {
  const inv = new Set(user ? inventory(user) : []);
  return ugcItems
    .approved()
    .filter((m) => m.listed || (user && (m.owner_id === user.id || inv.has(ugcItemIdOf(m.kind, m.id)))))
    .map(ugcItemCatalogItem);
}

/** czy gracz może założyć to akcesorium w miejscu `slot` (null = tak) */
export function ugcItemWearError(user: { id: number; inventory: string[] }, id: string, slot: string): string | null {
  const p = parseUgcItemId(id);
  if (!p || p.kind !== slot || p.kind === "anim") return "Nieznany przedmiot";
  const m = ugcItems.meta(p.id);
  if (!m || m.kind !== p.kind) return "Nieznany przedmiot";
  if (m.status !== "approved") return "Ten przedmiot czeka jeszcze na sprawdzenie przez moderację";
  if (m.owner_id === user.id || user.inventory.includes(id)) return null;
  if (m.listed && m.price === 0) return null;
  return "Nie masz tego przedmiotu";
}

/** animacje graczy, których może używać gracz (z ekwipunku; tylko zatwierdzone) */
export function ownedUgcAnims(inv: string[]): string[] {
  return inv.filter((id) => {
    const p = parseUgcItemId(id);
    return p?.kind === "anim" && ugcItems.meta(p.id)?.status === "approved";
  });
}

export function buyUgcItem(user: UserRow, id: string): { error: string; status: number } | null {
  const p = parseUgcItemId(id);
  const m = p ? ugcItems.meta(p.id) : undefined;
  if (!p || !m || m.kind !== p.kind || m.status !== "approved") return { error: "Nie ma takiego przedmiotu", status: 404 };
  const inv = inventory(user);
  if (inv.includes(id) || m.owner_id === user.id) return { error: "Już to masz", status: 400 };
  if (!m.listed) return { error: "Tego nie da się kupić", status: 400 };
  if (user.coins < m.price) return { error: "Za mało monet", status: 400 };
  users.addCoins(user.id, -m.price);
  users.setInventory(user.id, [...inv, id]);
  ugcItems.sold(m.id);
  const earn = Math.floor(m.price * UGC_CREATOR_SHARE);
  if (earn > 0) {
    users.addCoins(m.owner_id, earn);
    alerts.add(m.owner_id, `🛍️ ${user.username} kupił(a) twój przedmiot „${m.name}” - dostajesz ${earn} monet!`);
  }
  return null;
}

// ---------- moderacja ----------

export async function moderateUgcItem(id: number) {
  const m = ugcItems.meta(id);
  if (!m || m.status !== "pending") return;
  if (!aiEnabled()) return;
  try {
    const thumb = ugcItems.thumb(id);
    const img = thumb ? (await checkImages(["data:image/png;base64," + Buffer.from(thumb).toString("base64")]))[0] : { ok: true, reason: "" };
    const [txt] = await checkTexts([`Nazwa przedmiotu w sklepie z awatarami: ${m.name}`], 30_000);
    const cur = ugcItems.meta(id);
    if (!cur || cur.status !== "pending") return;
    // animacje i modele bez miniaturki AI nie widzi w całości - wtedy decyduje człowiek
    if (img.ok && txt.ok && thumb) approveUgcItem(id, "Moderacja AI");
    else if (!img.ok || !txt.ok) {
      const reason = (!img.ok ? img.reason : txt.reason) || "niedozwolona treść";
      ugcItems.setStatus(id, "flagged", reason, "Moderacja AI");
      modLog.add("przedmiot gracza", m.owner_id, null, `${m.name} (#${m.id})`, reason);
      alerts.add(m.owner_id, `🛡️ Przedmiot „${m.name}” czeka na sprawdzenie przez administratora (moderacja AI: ${reason}).`);
    }
  } catch (e) {
    console.warn("Moderacja przedmiotu:", (e as Error).message);
  }
}

export function approveUgcItem(id: number, by: string) {
  const m = ugcItems.meta(id);
  if (!m) return false;
  ugcItems.setStatus(id, "approved", "", by);
  const owner = users.byId(m.owner_id);
  const itemId = ugcItemIdOf(m.kind, m.id);
  if (owner && !inventory(owner).includes(itemId)) users.setInventory(owner.id, [...inventory(owner), itemId]);
  alerts.add(m.owner_id, `✅ Przedmiot „${m.name}” został zatwierdzony${m.listed ? " i jest w sklepie z awatarami" : " - możesz go używać"}!`);
  return true;
}

export function rejectUgcItem(id: number, reason: string, by: string) {
  const m = ugcItems.meta(id);
  if (!m) return false;
  ugcItems.setStatus(id, "rejected", reason, by);
  alerts.add(m.owner_id, `❌ Przedmiot „${m.name}” został odrzucony przez moderację${reason ? ": " + reason : ""}.`);
  return true;
}

// ---------- API ----------

export const ugcItemsRouter = express.Router();
const fail = (res: express.Response, status: number, error: string) => res.status(status).json({ error });
const metaOut = (m: Meta) => ({
  id: m.id,
  itemId: ugcItemIdOf(m.kind, m.id),
  kind: m.kind,
  name: m.name,
  price: m.price,
  listed: !!m.listed,
  status: m.status,
  reason: m.reason,
  source: m.source,
  sales: m.sales,
  createdAt: m.created_at,
  ownerName: m.owner_name,
  thumb: !!m.has_thumb,
});

/** kto może zobaczyć niezatwierdzony przedmiot: twórca i moderacja */
function canSee(req: express.Request, m: Meta) {
  if (m.status === "approved") return true;
  const u = userFromToken(req.headers.authorization?.replace(/^Bearer /, ""));
  return !!u && (u.id === m.owner_id || isModeratorName(u.username));
}

/** dane przedmiotu (akcesorium albo animacja) - zatwierdzone dla każdego, inne dla twórcy i moderacji */
ugcItemsRouter.get("/ugc/items/:id/data", (req, res) => {
  const id = Number(req.params.id);
  const m = Number.isSafeInteger(id) && id > 0 ? ugcItems.meta(id) : undefined;
  if (!m || !canSee(req, m)) return fail(res, 404, "Nie ma takiego przedmiotu");
  res.setHeader("Cache-Control", m.status === "approved" ? "public, max-age=600" : "private, no-store");
  res.json({ id: m.id, itemId: ugcItemIdOf(m.kind, m.id), kind: m.kind, name: m.name, creator: m.owner_name, data: JSON.parse(ugcItems.data(id) ?? "null") });
});

ugcItemsRouter.get("/ugc/items/:id/thumb.png", (req, res) => {
  const id = Number(req.params.id);
  const m = Number.isSafeInteger(id) && id > 0 ? ugcItems.meta(id) : undefined;
  const png = m && canSee(req, m) ? ugcItems.thumb(id) : null;
  if (!m || !png) return fail(res, 404, "Brak miniaturki");
  res.setHeader("Content-Type", "image/png");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", m.status === "approved" ? "public, max-age=3600" : "private, no-store");
  res.end(Buffer.from(png));
});

ugcItemsRouter.get("/ugc/items/mine", requireAuth, (req, res) => {
  const me = (req as AuthedRequest).user;
  const c = ugcItems.counts(me.id);
  res.json({ items: ugcItems.mine(me.id).map(metaOut), limits: { ...UGC_LIMITS, maxPrice: UGC_MAX_PRICE, creatorShare: UGC_CREATOR_SHARE }, used: { pending: c.pending, total: c.total, today: c.today } });
});

/** sprawdza miniaturkę PNG (data URL) - null gdy brak, string = błąd */
export function checkThumb(raw: unknown): Buffer | null | string {
  if (raw === undefined || raw === null || raw === "") return null;
  if (typeof raw !== "string" || raw.length > THUMB_MAX_BYTES * 1.4 + 100) return "Miniaturka jest za duża";
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(raw);
  if (!m) return "Miniaturka musi być obrazkiem PNG";
  const buf = Buffer.from(m[1], "base64");
  const size = pngSize(buf);
  if (!size || size.w < 32 || size.h < 32 || size.w > 512 || size.h > 512) return "Miniaturka: PNG od 32 do 512 pikseli";
  return buf;
}

/** publikacja: { kind, name, price, listed, data, thumb?, source? } */
ugcItemsRouter.post("/ugc/items", jsonBody("1mb"), requireAuth, async (req, res) => {
  const me = (req as AuthedRequest).user;
  const b = (req.body ?? {}) as Record<string, unknown>;
  const c = ugcItems.counts(me.id);
  if (c.pending >= UGC_LIMITS.pending) return fail(res, 429, `Najwyżej ${UGC_LIMITS.pending} przedmioty mogą naraz czekać na sprawdzenie - poczekaj na moderację`);
  if (c.total >= UGC_LIMITS.total) return fail(res, 400, `Możesz mieć najwyżej ${UGC_LIMITS.total} przedmiotów - usuń któryś`);
  if (c.today >= UGC_LIMITS.perDay) return fail(res, 429, `Dziś opublikowałeś już ${UGC_LIMITS.perDay} przedmiotów - wróć jutro`);
  if (Date.now() - c.last < UGC_LIMITS.gapMs) return fail(res, 429, "Za szybko - poczekaj chwilę przed następnym przedmiotem");
  const kind = b.kind as UgcItemKind;
  if (!UGC_ITEM_KINDS.includes(kind)) return fail(res, 400, "Wybierz rodzaj: czapka, włosy, plecy albo animacja");
  const v = kind === "anim" ? validateUgcAnim(b.data) : validateUgcAccessory(b.data);
  if (!v.ok) return fail(res, 400, v.error);
  const thumb = checkThumb(b.thumb);
  if (typeof thumb === "string") return fail(res, 400, thumb);
  const rawName = String(b.name ?? "").replace(/\s+/g, " ").trim().slice(0, UGC_NAME_MAX);
  if (rawName.length < 2) return fail(res, 400, "Nazwa musi mieć co najmniej 2 znaki");
  if (hasProfanity(rawName)) return fail(res, 400, "Ta nazwa jest niedozwolona");
  const name = filterChat(rawName) || rawName;
  const price = Math.round(Number(b.price ?? 0));
  if (!Number.isFinite(price) || price < 0 || price > UGC_MAX_PRICE) return fail(res, 400, `Cena: od 0 do ${UGC_MAX_PRICE} monet`);
  const listed = b.listed !== false;
  if (!(await moderateName(name, me.id, "nazwa przedmiotu")).ok) return fail(res, 400, "Ta nazwa jest niedozwolona");
  const source = kind === "anim" ? "anim" : b.source === "obj" ? "obj" : "parts";
  const id = ugcItems.create({ ownerId: me.id, kind, name, price: listed ? price : 0, listed, data: JSON.stringify(v.data), thumb, source });
  void moderateUgcItem(id);
  res.json({
    ...metaOut(ugcItems.meta(id)!),
    message: aiEnabled()
      ? "🛡️ Przedmiot jest sprawdzany przez moderację - pojawi się, gdy wszystko będzie w porządku."
      : "🛡️ Przedmiot czeka na sprawdzenie przez moderatora - dostaniesz powiadomienie.",
  });
});

ugcItemsRouter.delete("/ugc/items/:id", requireAuth, (req, res) => {
  const me = (req as AuthedRequest).user;
  const m = ugcItems.meta(Number(req.params.id));
  if (!m || m.owner_id !== me.id) return fail(res, 404, "Nie ma takiego przedmiotu");
  if (m.sales > 0) {
    ugcItems.setListed(m.id, false);
    return res.json({ ok: true, removed: false, message: "Ktoś już kupił ten przedmiot - zniknął ze sklepu, ale kupujący go zachowają." });
  }
  ugcItems.remove(m.id);
  const itemId = ugcItemIdOf(m.kind, m.id);
  users.setInventory(me.id, inventory(me).filter((x) => x !== itemId));
  // zdjęty z postaci twórcy (gdyby go nosił)
  const pub = JSON.parse(me.avatar) as Record<string, unknown>;
  if (Object.values(pub).includes(itemId)) {
    for (const k of Object.keys(pub)) if (pub[k] === itemId) pub[k] = "none";
    users.setAvatar(me.id, pub as unknown as Parameters<typeof users.setAvatar>[1]);
  }
  res.json({ ok: true, removed: true });
});

export function mountUgcItemsAdmin(admin: express.Router, log: (req: express.Request, action: string, target?: string, details?: string) => void) {
  admin.get("/ugc-items", (req, res) => {
    const s = req.query.status === "approved" || req.query.status === "rejected" ? req.query.status : "review";
    res.json({ items: ugcItems.review(s).map(metaOut), waiting: ugcItems.reviewCount() });
  });
  admin.post("/ugc-items/:id/approve", (req, res) => {
    const id = Number(req.params.id);
    if (!approveUgcItem(id, (req as unknown as AuthedRequest).user.username)) return fail(res, 404, "Nie ma takiego przedmiotu");
    log(req, "Zatwierdził przedmiot gracza", `#${id}`, ugcItems.meta(id)?.name ?? "");
    res.json({ ok: true });
  });
  admin.post("/ugc-items/:id/reject", (req, res) => {
    const id = Number(req.params.id);
    const reason = String(req.body?.reason ?? "").trim().slice(0, 200);
    if (!rejectUgcItem(id, reason, (req as unknown as AuthedRequest).user.username)) return fail(res, 404, "Nie ma takiego przedmiotu");
    log(req, "Odrzucił przedmiot gracza", `#${id}`, reason);
    res.json({ ok: true });
  });
}

setTimeout(() => {
  const rows = db.prepare("SELECT id FROM ugc_items WHERE status = 'pending'").all() as { id: number }[];
  rows.forEach((r, i) => setTimeout(() => void moderateUgcItem(r.id), 30_000 + i * 4000).unref());
}, 5000).unref();
