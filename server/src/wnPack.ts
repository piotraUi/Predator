// Walidacja paczki gry Waternelo po stronie serwera i wyciąganie treści do moderacji (patrz shared/wnGame.ts).
import type { BadgeDef } from "../../shared/types.ts";
import { sanitizeBadges } from "../../shared/world.ts";
import { MAX_WN_FILE_BYTES, MAX_WN_FILES, MAX_WN_PACK_CHARS, MAX_WN_TOTAL_BYTES, safePackPath, WN_ALLOWED_EXT, WN_PACK_FORMAT, wnScriptStrings } from "../../shared/wnGame.ts";

export interface WnPackInfo {
  ok: boolean;
  error?: string;
  /** ścieżka -> zawartość (bajty) */
  files: Map<string, Buffer>;
  name?: string;
  width?: number;
  height?: number;
}

export interface WnContent {
  texts: string[];
  /** obrazy PNG jako data URL (do sprawdzenia przez AI) */
  images: { where: string; url: string }[];
  sounds: { where: string; url: string }[];
}

const TEXT_KEYS = new Set(["value", "text", "label", "placeholder", "title", "caption", "message", "description"]);

function collectJsonStrings(v: unknown, out: string[], depth = 0) {
  if (depth > 12 || out.length > 4000) return;
  if (Array.isArray(v)) return v.forEach((x) => collectJsonStrings(x, out, depth + 1));
  if (v && typeof v === "object") {
    for (const [k, x] of Object.entries(v)) {
      if (typeof x === "string" && TEXT_KEYS.has(k)) {
        if (x.trim().length > 1) out.push(x);
      } else collectJsonStrings(x, out, depth + 1);
    }
  }
}

/** Sprawdza paczkę przesłaną z edytora. Pusta paczka (nowa gra) jest poprawna. */
export function parseWnPack(pack: string): WnPackInfo {
  const bad = (error: string): WnPackInfo => ({ ok: false, error, files: new Map() });
  if (!pack) return { ok: true, files: new Map() };
  if (pack.length > MAX_WN_PACK_CHARS) return bad("Gra jest za duża (najwyżej ok. 12 MB).");
  let j: unknown;
  try {
    j = JSON.parse(pack);
  } catch {
    return bad("Paczka gry jest uszkodzona (to nie jest poprawny plik).");
  }
  const o = j as { format?: unknown; files?: unknown };
  if (!o || o.format !== WN_PACK_FORMAT || typeof o.files !== "object" || o.files === null || Array.isArray(o.files)) return bad("To nie jest paczka gry Waternelo.");
  const entries = Object.entries(o.files as Record<string, unknown>);
  if (entries.length > MAX_WN_FILES) return bad(`Za dużo plików w grze (najwyżej ${MAX_WN_FILES}).`);
  const files = new Map<string, Buffer>();
  let total = 0;
  for (const [path, value] of entries) {
    if (!safePackPath(path)) return bad(`Niedozwolona nazwa pliku: ${path.slice(0, 60)}`);
    if (!WN_ALLOWED_EXT.some((e) => path.toLowerCase().endsWith(e))) return bad(`Niedozwolony typ pliku: ${path.slice(0, 60)}`);
    if (typeof value !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) return bad(`Uszkodzony plik: ${path.slice(0, 60)}`);
    const buf = Buffer.from(value, "base64");
    if (buf.length > MAX_WN_FILE_BYTES) return bad(`Plik ${path.slice(0, 60)} jest za duży (najwyżej 3 MB).`);
    total += buf.length;
    if (total > MAX_WN_TOTAL_BYTES) return bad("Gra jest za duża (najwyżej ok. 12 MB).");
    // PNG musi być PNG-iem (nie wolno podszywać się pod obrazek)
    if (path.toLowerCase().endsWith(".png") && !(buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47)) return bad(`Plik ${path.slice(0, 60)} nie jest obrazem PNG.`);
    files.set(path, buf);
  }
  const project = files.get("project.json");
  if (!project) return bad("W grze brakuje pliku project.json.");
  let cfg: Record<string, unknown>;
  try {
    cfg = JSON.parse(project.toString("utf8"));
  } catch {
    return bad("Plik project.json jest uszkodzony.");
  }
  // wszystkie pliki JSON muszą się parsować (sceny)
  for (const [p, b] of files) if (p.endsWith(".json")) {
    try {
      JSON.parse(b.toString("utf8"));
    } catch {
      return bad(`Plik ${p.slice(0, 60)} jest uszkodzony.`);
    }
  }
  return { ok: true, files, name: typeof cfg.name === "string" ? cfg.name.slice(0, 60) : undefined, width: Number(cfg.width) || undefined, height: Number(cfg.height) || undefined };
}

// ---------- treści do moderacji ----------

/** wszystko, co gracze zobaczą w grze Waternelo (napisy z projektu, scen i skryptów, obrazy PNG) */
export function wnContent(pack: string): WnContent {
  const info = parseWnPack(pack);
  const texts: string[] = [];
  const images: { where: string; url: string }[] = [];
  const sounds: { where: string; url: string }[] = [];
  if (!info.ok) return { texts, images, sounds };
  if (info.name) texts.push(info.name);
  for (const [path, buf] of info.files) {
    const lower = path.toLowerCase();
    if (lower.endsWith(".json")) {
      const found: string[] = [];
      try {
        collectJsonStrings(JSON.parse(buf.toString("utf8")), found);
      } catch {
        /* sprawdzone w parseWnPack */
      }
      for (let i = 0; i < found.length; i += 30) texts.push(found.slice(i, i + 30).join(" | "));
    } else if (lower.endsWith(".wl")) {
      const strings = wnScriptStrings(buf.toString("utf8"));
      for (let i = 0; i < strings.length; i += 30) texts.push(strings.slice(i, i + 30).join(" | "));
    } else if (lower.endsWith(".png")) images.push({ where: `obraz ${path}`, url: `data:image/png;base64,${buf.toString("base64")}` });
    else if (/\.(ogg|wav|mp3)$/.test(lower)) {
      const mime = lower.endsWith(".ogg") ? "audio/ogg" : lower.endsWith(".mp3") ? "audio/mpeg" : "audio/wav";
      sounds.push({ where: `dźwięk ${path}`, url: `data:${mime};base64,${buf.toString("base64")}` });
    }
  }
  return { texts: texts.filter((t) => t.trim().length > 2), images, sounds };
}

// ---------- ustawienia projektu ważne dla serwera ----------

export interface WnProjectInfo {
  /** gra wieloosobowa: pokój serwera z autorytatywnymi skryptami */
  net: { enabled: boolean; maxPlayers: number };
  badges: BadgeDef[];
}

/** project.json: "net": {"enabled": true, "maxPlayers": 8}, "badges": [{"id","name","description","icon","reward"}] */
export function wnProjectInfo(pack: string): WnProjectInfo {
  const none: WnProjectInfo = { net: { enabled: false, maxPlayers: 1 }, badges: [] };
  const info = parseWnPack(pack);
  const raw = info.files.get("project.json");
  if (!info.ok || !raw) return none;
  let cfg: { net?: { enabled?: unknown; maxPlayers?: unknown }; badges?: unknown };
  try {
    cfg = JSON.parse(raw.toString("utf8"));
  } catch {
    return none;
  }
  const max = Math.round(Number(cfg.net?.maxPlayers));
  return {
    net: { enabled: cfg.net?.enabled === true, maxPlayers: Number.isFinite(max) ? Math.min(30, Math.max(1, max)) : 8 },
    // odznaki tylko ze skryptu serwera (give_badge); trigger "join" nie ma tu sensu
    badges: sanitizeBadges((Array.isArray(cfg.badges) ? cfg.badges : []).map((b) => ({ ...(b as object), trigger: "script" }))),
  };
}
