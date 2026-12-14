// Filmy do Kina (i innych gier z ekranem: playVideo w Lua). Admin wgrywa je w panelu (zakładka "Aplikacje" → Filmy);
// leżą w data/filmy/<id>.mp4, a tytuły i długości w data/filmy/filmy.json. Ta lista to biała lista: gry mogą
// odtwarzać tylko te filmy, a klient pobiera je wyłącznie z naszego serwera (/filmy/<id>.mp4, z obsługą Range).
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { config } from "./config.ts";
import { isVideoId, videoIdFrom, type ShowInfo, type VideoInfo } from "../../shared/video.ts";

/** największy film (bajty) - odcinki mają ok. 50-200 MB */
export const MAX_FILM_BYTES = 700 * 1024 * 1024;
/** "ile się chce" - to tylko bezpiecznik przed zapełnieniem dysku przez pomyłkę */
export const MAX_FILMS = 5000;
export const MAX_SHOWS = 500;
const MAX_TITLE = 80;

const dir = () => path.join(config.dataDir, "filmy");
const metaFile = () => path.join(dir(), "filmy.json");
const FILE_RE = /^([a-z0-9][a-z0-9-]{0,47})\.mp4$/;

interface Meta {
  title: string;
  duration: number;
  at: number;
  /** id serialu (z shows.json); brak = pojedynczy film */
  show?: string;
}
interface ShowMeta {
  title: string;
  at: number;
}
const showsFile = () => path.join(dir(), "shows.json");

function readShows(): Record<string, ShowMeta> {
  try {
    const raw = JSON.parse(fs.readFileSync(showsFile(), "utf8")) as Record<string, Partial<ShowMeta>>;
    const out: Record<string, ShowMeta> = {};
    for (const [id, m] of Object.entries(raw ?? {}))
      if (isVideoId(id) && m && typeof m === "object") out[id] = { title: typeof m.title === "string" && m.title ? m.title.slice(0, MAX_TITLE) : id, at: typeof m.at === "number" ? m.at : 0 };
    return out;
  } catch {
    return {};
  }
}
function writeShows(m: Record<string, ShowMeta>) {
  fs.mkdirSync(dir(), { recursive: true });
  const tmp = showsFile() + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(m, null, 2));
  fs.renameSync(tmp, showsFile());
}
const cleanTitle = (v: unknown) => (typeof v === "string" ? v.replace(/[\u0000-\u001f]/g, "").trim().slice(0, MAX_TITLE) : "");

function readMeta(): Record<string, Meta> {
  try {
    const raw = JSON.parse(fs.readFileSync(metaFile(), "utf8")) as Record<string, Partial<Meta>>;
    const out: Record<string, Meta> = {};
    for (const [id, m] of Object.entries(raw ?? {}))
      if (isVideoId(id) && m && typeof m === "object")
        out[id] = { title: typeof m.title === "string" ? m.title.slice(0, MAX_TITLE) : id, duration: typeof m.duration === "number" && m.duration > 0 ? m.duration : 0, at: typeof m.at === "number" ? m.at : 0, ...(isVideoId(m.show) ? { show: m.show } : {}) };
    return out;
  } catch {
    return {};
  }
}
function writeMeta(m: Record<string, Meta>) {
  fs.mkdirSync(dir(), { recursive: true });
  const tmp = metaFile() + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(m, null, 2));
  fs.renameSync(tmp, metaFile());
}

// ---------- długość filmu z nagłówka MP4 (pudełko moov → mvhd) ----------

/** długość filmu MP4 w sekundach (0 = nie udało się odczytać); czyta tylko nagłówki, nie cały plik */
export function mp4Duration(file: string): number {
  let fd: number | null = null;
  try {
    fd = fs.openSync(file, "r");
    const size = fs.fstatSync(fd).size;
    const head = Buffer.alloc(16);
    let pos = 0;
    while (pos + 8 <= size) {
      fs.readSync(fd, head, 0, 16, pos);
      let len = head.readUInt32BE(0);
      const type = head.toString("latin1", 4, 8);
      let hdr = 8;
      if (len === 1) {
        len = Number(head.readBigUInt64BE(8));
        hdr = 16;
      } else if (len === 0) len = size - pos;
      if (len < hdr) return 0;
      if (type === "moov") {
        const n = Math.min(len - hdr, 64 * 1024 * 1024);
        const moov = Buffer.alloc(n);
        fs.readSync(fd, moov, 0, n, pos + hdr);
        return mvhdDuration(moov);
      }
      pos += len;
    }
    return 0;
  } catch {
    return 0;
  } finally {
    if (fd !== null) fs.closeSync(fd);
  }
}

/** długość z pudełka mvhd w treści moov */
export function mvhdDuration(moov: Buffer): number {
  let p = 0;
  while (p + 8 <= moov.length) {
    const len = moov.readUInt32BE(p);
    const type = moov.toString("latin1", p + 4, p + 8);
    if (type === "mvhd" && p + 8 + 32 <= moov.length) {
      const v = moov[p + 8];
      const scale = v === 1 ? moov.readUInt32BE(p + 8 + 20) : moov.readUInt32BE(p + 8 + 12);
      const dur = v === 1 ? Number(moov.readBigUInt64BE(p + 8 + 24)) : moov.readUInt32BE(p + 8 + 16);
      return scale > 0 ? Math.round((dur / scale) * 100) / 100 : 0;
    }
    if (len < 8) return 0;
    p += len;
  }
  return 0;
}

/** czy plik zaczyna się jak MP4 (pudełko ftyp) */
function looksLikeMp4(file: string): boolean {
  const b = Buffer.alloc(12);
  const fd = fs.openSync(file, "r");
  try {
    fs.readSync(fd, b, 0, 12, 0);
  } finally {
    fs.closeSync(fd);
  }
  return b.toString("latin1", 4, 8) === "ftyp";
}

// ---------- biblioteka ----------

type FilmRow = VideoInfo & { size: number; at: number };
let cache: { at: number; list: FilmRow[] } | null = null;
const invalidate = () => (cache = null);

/** filmy, których plik jest na dysku (z tytułami); lista odświeża się co 2 s */
export function listFilms(): FilmRow[] {
  if (cache && Date.now() - cache.at < 2000) return cache.list;
  const meta = readMeta();
  let changed = false;
  const list: FilmRow[] = [];
  const shows = readShows();
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir());
  } catch {
    names = [];
  }
  for (const name of names) {
    const m = FILE_RE.exec(name);
    if (!m) continue;
    const id = m[1];
    const st = fs.statSync(path.join(dir(), name));
    if (!st.isFile() || st.size < 1000) continue;
    let info = meta[id];
    // plik skopiowany ręcznie (bez wpisu): tytuł = id, długość z nagłówka - zapamiętujemy
    if (!info || !info.duration) {
      info = { ...info, title: info?.title ?? id, duration: mp4Duration(path.join(dir(), name)), at: info?.at || st.mtimeMs };
      meta[id] = info;
      changed = true;
    }
    // serial, który został usunięty, nie zostawia odcinków "w próżni" - to znowu pojedyncze filmy
    const show = info.show && shows[info.show] ? info.show : undefined;
    list.push({ id, title: info.title, duration: info.duration, size: st.size, at: info.at, ...(show ? { show, showTitle: shows[show].title } : {}) });
  }
  list.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  if (changed) {
    try {
      writeMeta(meta);
    } catch {
      /* folder tylko do odczytu - trudno */
    }
  }
  cache = { at: Date.now(), list };
  return list;
}

/** biała lista dla gier (playVideo / getVideos) */
export const filmLibrary = (): VideoInfo[] => listFilms().map(({ id, title, duration, show, showTitle }) => ({ id, title, duration, ...(show ? { show, showTitle } : {}) }));

/** seriale (też puste - admin dopiero je zaczyna), od najstarszego */
export function listShows(): ShowInfo[] {
  const films = listFilms();
  return Object.entries(readShows())
    .sort(([a, x], [b, y]) => x.at - y.at || a.localeCompare(b))
    .map(([id, m]) => ({ id, title: m.title, count: films.filter((f) => f.show === id).length }));
}

/** publiczne: lista filmów i same pliki (Range - przewijanie i dołączanie w środku seansu) */
export function filmsRouter() {
  const r = express.Router();
  r.get("/api/filmy", (_req, res) => {
    res.setHeader("Cache-Control", "no-cache");
    res.json(filmLibrary());
  });
  r.get("/filmy/:file", (req, res) => {
    const m = FILE_RE.exec(req.params.file);
    const file = m && path.join(dir(), m[1] + ".mp4");
    if (!file || !fs.existsSync(file)) return void res.status(404).end();
    res.setHeader("Content-Type", "video/mp4");
    res.setHeader("Cache-Control", "public, max-age=86400");
    // obraz filmu trafia do tekstury WebGL - przeglądarka musi móc go odczytać z innego adresu (aplikacja .exe / APK)
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.sendFile(file, { dotfiles: "deny", acceptRanges: true });
  });
  return r;
}

/** panel admina (zakładka "Aplikacje"): wgrywanie (strumieniowo na dysk), zmiana tytułu i usuwanie filmów */
export function mountFilmsAdmin(admin: express.Router, log: (req: express.Request, action: string, target?: string, details?: string) => void) {
  admin.get("/films", (_req, res) => res.json({ films: listFilms(), shows: listShows(), max: MAX_FILM_BYTES }));
  // seriale (show): nazwa + odcinki wgrywane do niego
  admin.put("/shows", (req, res) => {
    const title = cleanTitle(req.body?.title);
    if (!title) return void res.status(400).json({ error: "Podaj nazwę serialu" });
    const shows = readShows();
    if (Object.keys(shows).length >= MAX_SHOWS) return void res.status(400).json({ error: `Najwyżej ${MAX_SHOWS} seriali` });
    const base = videoIdFrom(title);
    let id = base;
    for (let i = 2; shows[id]; i++) id = `${base}-${i}`;
    shows[id] = { title, at: Date.now() };
    writeShows(shows);
    invalidate();
    log(req, "Dodano serial do Kina", title);
    res.json({ ok: true, show: { id, title, count: 0 } });
  });
  admin.post("/shows/:id", (req, res) => {
    const id = req.params.id;
    const title = cleanTitle(req.body?.title);
    const shows = readShows();
    if (!isVideoId(id) || !shows[id]) return void res.status(404).json({ error: "Nie ma takiego serialu" });
    if (!title) return void res.status(400).json({ error: "Podaj nazwę" });
    shows[id].title = title;
    writeShows(shows);
    invalidate();
    log(req, "Zmieniono nazwę serialu", id, title);
    res.json({ ok: true });
  });
  // usunięcie serialu NIE kasuje filmów - zostają jako pojedyncze (bezpieczniej; film usuwa się osobno)
  admin.delete("/shows/:id", (req, res) => {
    const id = req.params.id;
    const shows = readShows();
    if (!isVideoId(id) || !shows[id]) return void res.status(404).json({ error: "Nie ma takiego serialu" });
    const title = shows[id].title;
    delete shows[id];
    writeShows(shows);
    invalidate();
    log(req, "Usunięto serial z Kina", title);
    res.json({ ok: true });
  });
  admin.put("/films", async (req, res) => {
    const name = safeDecode(req.headers["x-file-name"]);
    const title = safeDecode(req.headers["x-film-title"]).replace(/[\u0000-\u001f]/g, "").trim().slice(0, MAX_TITLE) || name.replace(/\.mp4$/i, "").slice(0, MAX_TITLE);
    const showId = safeDecode(req.headers["x-film-show"]);
    if (showId && !readShows()[showId]) return void res.status(400).json({ error: "Nie ma takiego serialu" });
    if (!/\.mp4$/i.test(name)) return void res.status(400).json({ error: "Film musi być plikiem .mp4" });
    const len = Number(req.headers["content-length"] ?? 0);
    if (len > MAX_FILM_BYTES) return void res.status(413).json({ error: `Film jest za duży (najwyżej ${MAX_FILM_BYTES / 1048576} MB)` });
    if (listFilms().length >= MAX_FILMS) return void res.status(400).json({ error: `Najwyżej ${MAX_FILMS} filmów - usuń jakiś stary` });
    // bezpieczna nazwa pliku z tytułu; ten sam tytuł drugi raz = nowy plik z numerem
    const base = videoIdFrom(title).slice(0, 40).replace(/-+$/, "") || "film";
    const taken = new Set(listFilms().map((f) => f.id));
    let id = base;
    for (let i = 2; taken.has(id) || fs.existsSync(path.join(dir(), id + ".mp4")); i++) id = `${base}-${i}`;
    if (!isVideoId(id)) return void res.status(400).json({ error: "Zły tytuł" });
    fs.mkdirSync(dir(), { recursive: true });
    const tmp = path.join(dir(), id + ".mp4.part");
    let bytes = 0;
    req.on("data", (c: Buffer) => {
      bytes += c.length;
      if (bytes > MAX_FILM_BYTES) req.destroy(new Error("Film jest za duży"));
    });
    try {
      await pipeline(req, fs.createWriteStream(tmp));
      if (bytes < 1000) throw new Error("pusty plik");
      if (!looksLikeMp4(tmp)) throw new Error("to nie jest plik MP4");
      const final = path.join(dir(), id + ".mp4");
      fs.renameSync(tmp, final);
      const meta = readMeta();
      meta[id] = { title, duration: mp4Duration(final), at: Date.now(), ...(showId ? { show: showId } : {}) };
      writeMeta(meta);
      invalidate();
      log(req, "Wgrano film do Kina", title, `${(bytes / 1048576).toFixed(1)} MB`);
      res.json({ ok: true, film: listFilms().find((f) => f.id === id) });
    } catch (e) {
      fs.rmSync(tmp, { force: true });
      if (!res.headersSent) res.status(400).json({ error: "Nie udało się zapisać filmu: " + (e as Error).message });
    }
  });
  admin.post("/films/:id", (req, res) => {
    const id = req.params.id;
    const title = cleanTitle(req.body?.title);
    // show: id serialu albo "" (pojedynczy film); brak pola = bez zmian
    const moveShow = typeof req.body?.show === "string";
    if (!isVideoId(id) || !listFilms().some((f) => f.id === id)) return void res.status(404).json({ error: "Nie ma takiego filmu" });
    if (!title && !moveShow) return void res.status(400).json({ error: "Podaj tytuł" });
    if (moveShow && req.body.show && !readShows()[req.body.show]) return void res.status(400).json({ error: "Nie ma takiego serialu" });
    const meta = readMeta();
    const next: Meta = { ...(meta[id] ?? { title: id, duration: 0, at: Date.now() }), ...(title ? { title } : {}) };
    if (moveShow) {
      if (req.body.show) next.show = req.body.show;
      else delete next.show;
    }
    meta[id] = next;
    writeMeta(meta);
    invalidate();
    log(req, moveShow ? "Zmieniono film w Kinie" : "Zmieniono tytuł filmu", id, title || String(req.body.show || "pojedynczy"));
    res.json({ ok: true });
  });
  admin.delete("/films/:id", (req, res) => {
    const id = req.params.id;
    if (!isVideoId(id)) return void res.status(404).json({ error: "Nie ma takiego filmu" });
    fs.rmSync(path.join(dir(), id + ".mp4"), { force: true });
    const meta = readMeta();
    const title = meta[id]?.title ?? id;
    delete meta[id];
    writeMeta(meta);
    invalidate();
    log(req, "Usunięto film z Kina", title);
    res.json({ ok: true });
  });
}

function safeDecode(v: unknown): string {
  try {
    return decodeURIComponent(String(v ?? "")).slice(0, 300);
  } catch {
    return "";
  }
}
