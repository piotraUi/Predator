// Asystent AI przez Claude Code: serwer uruchamia program `claude` (tryb -p) i używa go "pod spodem" zamiast Gemini.
// Admin instaluje Claude Code z panelu, loguje się kontem Claude (dostaje link, wchodzi, loguje się i wkleja kod),
// wybiera model i decyduje, kto może używać tego asystenta (wszyscy albo tylko wskazane osoby).
// Studio nadal mówi "po gemini" (functionCall / functionResponse) - tu tłumaczymy rozmowę na tekst i odpowiedź (JSON) z powrotem.
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { TOOLS_2D, TOOLS_3D } from "../../shared/ai/assistantTools.ts";
import { TOOLS_WN } from "../../shared/ai/wnAssistant.ts";
import { TOOLS_TREE } from "../../shared/ai/treeTools.ts";
import { assistantPrompt } from "../../shared/ai/assistantPrompt.ts";
import { validateToolCall } from "../../shared/ai/toolSchema.ts";
import { config } from "./config.ts";
import { db, isAdminName } from "./db.ts";
import { settings } from "./settings.ts";
import type { GeminiContent, GeminiPart } from "./gemini.ts";

const DIR = path.join(config.dataDir, "claude");
const CLI_DIR = path.join(DIR, "cli");
/** osobne konto Claude serwera - nie miesza się z kontem osoby, która akurat uruchomiła serwer */
const CONFIG_DIR = path.join(DIR, "config");
const WORK_DIR = path.join(DIR, "work");
for (const d of [CLI_DIR, CONFIG_DIR, WORK_DIR]) fs.mkdirSync(d, { recursive: true });

db.exec(`CREATE TABLE IF NOT EXISTS claude_users (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  added_at INTEGER NOT NULL
)`);

export class ClaudeError extends Error {
  constructor(message: string, readonly status = 502) {
    super(message);
  }
}

// ---------- ustawienia ----------
export const claudeEnabled = () => settings.get("claude_enabled") === "1";
const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9.\-_\[\]]{0,80}$/;
export const claudeModel = () => settings.get("claude_model") || "sonnet";
export const isModelName = (m: string) => MODEL_RE.test(m);
/** "all" - każdy twórca, "selected" - tylko admin i wskazane osoby */
export const claudeAccess = () => (settings.get("claude_access") === "all" ? "all" : "selected");

export const claudeUsers = {
  list: () => db.prepare("SELECT u.id, u.username FROM claude_users c JOIN users u ON u.id = c.user_id ORDER BY u.username").all() as { id: number; username: string }[],
  has: (id: number) => !!db.prepare("SELECT 1 FROM claude_users WHERE user_id = ?").get(id),
  add: (id: number) => void db.prepare("INSERT OR IGNORE INTO claude_users (user_id, added_at) VALUES (?, ?)").run(id, Date.now()),
  remove: (id: number) => void db.prepare("DELETE FROM claude_users WHERE user_id = ?").run(id),
};

// ---------- uruchamianie programu ----------
const WIN = process.platform === "win32";

/** gdzie leży program: zmienna CLAUDE_BIN, instalacja z panelu albo to, co jest w PATH */
export function claudeBin(): string {
  if (process.env.CLAUDE_BIN) return process.env.CLAUDE_BIN;
  const local = path.join(CLI_DIR, "node_modules", ".bin", WIN ? "claude.cmd" : "claude");
  return fs.existsSync(local) ? local : "claude";
}

const baseEnv = (): NodeJS.ProcessEnv => ({ ...process.env, CLAUDE_CONFIG_DIR: CONFIG_DIR, BROWSER: "none", NO_COLOR: "1", FORCE_COLOR: "0" });

/** na Windowsie programy .cmd wymagają powłoki - argumenty cytujemy sami */
const quote = (a: string) => (/^[A-Za-z0-9_\-.:\\/=]+$/.test(a) ? a : '"' + a.replace(/"/g, '\\"') + '"');
function launch(args: string[], opts: { cwd?: string } = {}): ChildProcessWithoutNullStreams {
  const env = baseEnv();
  if (WIN) return spawn([claudeBin(), ...args].map(quote).join(" "), { shell: true, env, cwd: opts.cwd ?? WORK_DIR, windowsHide: true }) as ChildProcessWithoutNullStreams;
  return spawn(claudeBin(), args, { env, cwd: opts.cwd ?? WORK_DIR }) as ChildProcessWithoutNullStreams;
}

/** uruchamia program, zbiera wynik; stdin opcjonalnie */
function runClaude(args: string[], stdin: string | null, timeoutMs: number): Promise<{ code: number | null; out: string; err: string }> {
  return new Promise((resolve, reject) => {
    let p: ChildProcessWithoutNullStreams;
    try {
      p = launch(args);
    } catch (e) {
      return reject(new ClaudeError("Nie da się uruchomić Claude Code: " + (e as Error).message));
    }
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      p.kill();
      reject(new ClaudeError("Claude Code nie odpowiedział w czasie", 504));
    }, timeoutMs);
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("error", (e) => {
      clearTimeout(timer);
      reject(new ClaudeError(/ENOENT/.test(e.message) ? "Claude Code nie jest zainstalowany" : e.message));
    });
    p.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, out, err });
    });
    p.stdin.on("error", () => {});
    if (stdin !== null) p.stdin.end(stdin);
    else p.stdin.end();
  });
}

// ---------- stan: zainstalowany, zalogowany ----------
interface Info {
  installed: boolean;
  version: string;
  loggedIn: boolean;
  authMethod: string;
  email: string;
  checkedAt: number;
}
let info: Info = { installed: false, version: "", loggedIn: false, authMethod: "", email: "", checkedAt: 0 };
let refreshing: Promise<Info> | null = null;

/** sprawdza program i logowanie (wynik trzymany w pamięci, żeby nie uruchamiać programu przy każdym zapytaniu) */
export function refreshClaude(force = false): Promise<Info> {
  if (!force && Date.now() - info.checkedAt < 30_000) return Promise.resolve(info);
  if (refreshing) return refreshing;
  refreshing = (async () => {
    const next: Info = { installed: false, version: "", loggedIn: false, authMethod: "", email: "", checkedAt: Date.now() };
    try {
      const v = await runClaude(["--version"], null, 20_000);
      if (v.code === 0 && /\d+\.\d+/.test(v.out)) {
        next.installed = true;
        next.version = v.out.trim().split(/\r?\n/)[0].slice(0, 80);
        const s = await runClaude(["auth", "status"], null, 20_000);
        try {
          const j = JSON.parse(s.out) as { loggedIn?: boolean; authMethod?: string; email?: string };
          next.loggedIn = j.loggedIn === true;
          next.authMethod = String(j.authMethod ?? "").slice(0, 40);
          next.email = String(j.email ?? "").slice(0, 120);
        } catch {
          /* niezalogowany albo inny format */
        }
      }
    } catch {
      /* program niedostępny */
    }
    info = next;
    refreshing = null;
    return next;
  })();
  return refreshing;
}
/** czy można odpowiadać przez Claude Code (według ostatniego sprawdzenia) */
export const claudeReady = () => claudeEnabled() && info.installed && info.loggedIn;

/** czy ten użytkownik korzysta z asystenta przez Claude Code */
export const claudeAllowed = (user: { id: number; username: string }) =>
  claudeReady() && (isAdminName(user.username) || claudeAccess() === "all" || claudeUsers.has(user.id));

/** wywoływane raz przy starcie serwera */
export const initClaude = () => void refreshClaude(true);

// ---------- instalacja z panelu ----------
export const installState = { running: false, log: "", error: "" };

export function installClaude(): boolean {
  if (installState.running) return false;
  Object.assign(installState, { running: true, log: "", error: "" });
  const args = ["install", "--prefix", CLI_DIR, "--no-audit", "--no-fund", "@anthropic-ai/claude-code"];
  const p = WIN ? spawn(["npm", ...args].map(quote).join(" "), { shell: true, windowsHide: true }) : spawn("npm", args);
  const add = (d: Buffer) => (installState.log = (installState.log + d.toString()).slice(-4000));
  p.stdout.on("data", add);
  p.stderr.on("data", add);
  p.on("error", (e) => {
    installState.running = false;
    installState.error = e.message;
  });
  p.on("close", (code) => {
    installState.running = false;
    if (code !== 0) installState.error = "Instalacja nie udała się (kod " + code + ")";
    void refreshClaude(true);
  });
  return true;
}

// ---------- logowanie kontem Claude ----------
export interface LoginState {
  state: "idle" | "waiting" | "done" | "error";
  url: string;
  error: string;
}
let login: LoginState = { state: "idle", url: "", error: "" };
let loginProc: ChildProcessWithoutNullStreams | null = null;
let loginTimer: NodeJS.Timeout | null = null;
export const loginState = (): LoginState => login;

/** adres logowania w tekście z programu (zwykły albo w hiperłączu terminala) */
export const findLoginUrl = (text: string): string => /https:\/\/[^\s\x1b\x07\]]*oauth\/authorize[^\s\x1b\x07\]]*/.exec(text)?.[0] ?? "";

export function startLogin(): LoginState {
  cancelLogin();
  login = { state: "waiting", url: "", error: "" };
  let text = "";
  try {
    loginProc = launch(["auth", "login", "--claudeai"]);
  } catch (e) {
    login = { state: "error", url: "", error: (e as Error).message };
    return login;
  }
  const p = loginProc;
  const feed = (d: Buffer) => {
    text += d.toString();
    if (!login.url) login.url = findLoginUrl(text);
  };
  p.stdout.on("data", feed);
  p.stderr.on("data", feed);
  p.stdin.on("error", () => {});
  p.on("error", (e) => {
    login = { state: "error", url: "", error: /ENOENT/.test(e.message) ? "Claude Code nie jest zainstalowany" : e.message };
  });
  p.on("close", (code) => {
    if (loginProc !== p) return;
    loginProc = null;
    if (loginTimer) clearTimeout(loginTimer);
    if (code === 0) login = { state: "done", url: "", error: "" };
    else if (login.state === "waiting") login = { state: "error", url: "", error: "Logowanie nie udało się: " + text.replace(/\x1b\[[0-9;]*m/g, "").slice(-300).trim() };
    void refreshClaude(true);
  });
  loginTimer = setTimeout(() => cancelLogin("Logowanie trwało za długo - zacznij od nowa"), 10 * 60_000);
  return login;
}

/** kod, który pokazuje strona claude.ai po zalogowaniu */
export function submitLoginCode(code: string): boolean {
  if (!loginProc || login.state !== "waiting") return false;
  loginProc.stdin.write(code.trim() + "\n");
  return true;
}

export function cancelLogin(error = "") {
  if (loginTimer) clearTimeout(loginTimer);
  loginTimer = null;
  const p = loginProc;
  loginProc = null;
  p?.kill();
  login = error ? { state: "error", url: "", error } : { state: "idle", url: "", error: "" };
}

export async function logoutClaude() {
  cancelLogin();
  await runClaude(["auth", "logout"], null, 20_000).catch(() => {});
  await refreshClaude(true);
}

// ---------- rozmowa ----------
/** opis narzędzia z formatu Gemini (typy wielkimi literami) w zwartej postaci */
const lower = (s: unknown): unknown => {
  if (Array.isArray(s)) return s.map(lower);
  if (s && typeof s === "object")
    return Object.fromEntries(Object.entries(s as Record<string, unknown>).map(([k, v]) => [k, k === "type" && typeof v === "string" ? v.toLowerCase() : lower(v)]));
  return s;
};
const toolDocs = (mode: "2d" | "3d" | "wn" | "tree") =>
  (mode === "tree" ? TOOLS_TREE : mode === "wn" ? TOOLS_WN : mode === "2d" ? TOOLS_2D : TOOLS_3D)
    .map((t) => `### ${t.name}\n${t.description}${"parameters" in t && t.parameters ? "\nparametry: " + JSON.stringify(lower(t.parameters)) : "\nbez parametrów"}`)
    .join("\n\n");

const MAX_RESULT_CHARS = 8000;
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) + "…[ucięto]" : s);

/** rozmowa w formacie Gemini -> zwykły tekst dla Claude Code */
export function transcript(contents: GeminiContent[]): string {
  const lines: string[] = [];
  for (const c of contents) {
    if (c.role === "user") {
      for (const p of c.parts) {
        if (p.functionResponse) lines.push(`[WYNIK NARZĘDZIA ${p.functionResponse.name}]\n${clip(JSON.stringify(p.functionResponse.response), MAX_RESULT_CHARS)}`);
        else if (typeof p.text === "string" && !p.thought) lines.push(`[UŻYTKOWNIK]\n${p.text}`);
        else if (p.inlineData) lines.push("[UŻYTKOWNIK dołączył obrazek - tego asystenta nie możesz go zobaczyć, powiedz o tym, jeśli jest potrzebny]");
      }
    } else {
      for (const p of c.parts) {
        if (p.thought) continue;
        if (typeof p.text === "string" && p.text) lines.push(`[ASYSTENT]\n${p.text}`);
        if (p.functionCall) lines.push(`[ASYSTENT wywołał ${p.functionCall.name}]\n${clip(JSON.stringify(p.functionCall.args ?? {}), MAX_RESULT_CHARS)}`);
      }
    }
  }
  return lines.join("\n\n");
}

const FORMAT = `FORMAT ODPOWIEDZI (bardzo ważne): odpowiedz WYŁĄCZNIE jednym obiektem JSON, bez żadnego tekstu przed ani po nim i bez bloków \`\`\`:
{"text": "krótka wiadomość dla użytkownika po polsku (albo pusty tekst)", "calls": [{"name": "nazwa_narzędzia", "args": { ... }}]}
- "calls" to narzędzia, które chcesz teraz wykonać (możesz kilka naraz; kolejność ma znaczenie). Wyniki dostaniesz w następnej wiadomości.
- Gdy zadanie jest skończone albo musisz o coś zapytać, ustaw "calls": [] i napisz odpowiedź w "text".
- Używaj tylko narzędzi z listy poniżej i dokładnie ich parametrów. Nie masz żadnych innych narzędzi (ani plików, ani internetu).`;

const SCHEMA = JSON.stringify({
  type: "object",
  properties: { text: { type: "string" }, calls: { type: "array", items: { type: "object", properties: { name: { type: "string" }, args: { type: "object" } }, required: ["name", "args"] } } },
  required: ["text", "calls"],
});

export function buildPrompt(contents: GeminiContent[], mode: "2d" | "3d" | "wn" | "tree", userName: string, retryNote = ""): string {
  return [
    assistantPrompt(mode, userName, false),
    FORMAT,
    "# NARZĘDZIA\n" + toolDocs(mode),
    "# ROZMOWA\n" + transcript(contents),
    retryNote,
    "Podaj teraz następny krok jako JSON zgodny z formatem.",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** wyciąga obiekt JSON z odpowiedzi (także gdy model dopisał tekst albo blok kodu) */
export function extractJson(raw: string): unknown {
  const t = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(t);
  } catch {
    const a = t.indexOf("{");
    const b = t.lastIndexOf("}");
    if (a >= 0 && b > a) return JSON.parse(t.slice(a, b + 1));
    throw new Error("brak JSON");
  }
}

/** poprawna odpowiedź -> części w formacie Gemini + lista błędów wywołań narzędzi */
export function toParts(j: unknown): { parts: GeminiPart[]; errors: string[] } {
  const o = (j && typeof j === "object" ? j : {}) as { text?: unknown; calls?: unknown };
  const parts: GeminiPart[] = [];
  const errors: string[] = [];
  const text = typeof o.text === "string" ? o.text.trim() : "";
  if (text) parts.push({ text });
  const calls = Array.isArray(o.calls) ? o.calls.slice(0, 24) : [];
  for (const c of calls as { name?: unknown; args?: unknown }[]) {
    const name = typeof c?.name === "string" ? c.name : "";
    const args = c?.args && typeof c.args === "object" && !Array.isArray(c.args) ? (c.args as Record<string, unknown>) : {};
    const errs = validateToolCall(name, args);
    if (errs.length) errors.push(...errs);
    else parts.push({ functionCall: { name, args } });
  }
  if (!parts.length && !errors.length) parts.push({ text: "..." });
  return { parts, errors };
}

// kolejka: Claude Code jest ciężki, więc najwyżej kilka zapytań naraz
const MAX_PARALLEL = 3;
let active = 0;
const waiting: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= MAX_PARALLEL) await new Promise<void>((r) => waiting.push(r));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    waiting.shift()?.();
  }
}

async function ask(prompt: string, timeoutMs: number): Promise<{ text: string; tokens: number }> {
  const args = ["-p", "--output-format", "json", "--tools", "", "--no-session-persistence", "--setting-sources", "", "--model", claudeModel(), "--system-prompt", "Jesteś asystentem budowy gier w Predatorze. Odpowiadasz wyłącznie obiektem JSON w formacie z wiadomości."];
  if (!WIN) args.push("--json-schema", SCHEMA);
  const r = await slot(() => runClaude(args, prompt, timeoutMs));
  let j: { is_error?: boolean; result?: unknown; structured_output?: unknown; usage?: Record<string, number>; subtype?: string };
  try {
    j = JSON.parse(r.out);
  } catch {
    const msg = (r.err || r.out).replace(/\x1b\[[0-9;]*m/g, "").trim().slice(0, 300);
    if (/log ?in|auth|credential|401/i.test(msg)) {
      info.loggedIn = false;
      throw new ClaudeError("Claude Code nie jest zalogowany (admin musi zalogować się w panelu, zakładka AI)", 503);
    }
    throw new ClaudeError("Claude Code zwrócił błąd: " + (msg || "kod " + r.code));
  }
  const u = j.usage ?? {};
  const tokens = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.output_tokens ?? 0);
  if (j.is_error) {
    const msg = String(j.result ?? j.subtype ?? "błąd").slice(0, 300);
    if (/limit|usage|rate/i.test(msg)) throw new ClaudeError("Limit konta Claude został wyczerpany: " + msg, 429);
    if (/log ?in|auth|credential/i.test(msg)) {
      info.loggedIn = false;
      throw new ClaudeError("Claude Code nie jest zalogowany (admin musi zalogować się w panelu, zakładka AI)", 503);
    }
    throw new ClaudeError("Claude Code: " + msg);
  }
  const body = j.structured_output ?? j.result;
  return { text: typeof body === "string" ? body : JSON.stringify(body ?? {}), tokens };
}

/** jeden krok asystenta przez Claude Code */
export async function claudeChat(contents: GeminiContent[], mode: "2d" | "3d" | "wn" | "tree", userName: string, timeoutMs = 240_000): Promise<{ parts: GeminiPart[]; tokens: number }> {
  if (!claudeReady()) throw new ClaudeError("Claude Code nie jest gotowy (zainstaluj go i zaloguj w panelu admina, zakładka AI)", 503);
  let tokens = 0;
  let note = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const a = await ask(buildPrompt(contents, mode, userName, note), timeoutMs);
    tokens += a.tokens;
    let parsed: { parts: GeminiPart[]; errors: string[] };
    try {
      parsed = toParts(extractJson(a.text));
    } catch {
      note = "Poprzednia odpowiedź nie była poprawnym JSON. Odpowiedz DOKŁADNIE jednym obiektem JSON w podanym formacie.";
      if (attempt === 1) return { parts: [{ text: a.text.trim().slice(0, 4000) || "..." }], tokens };
      continue;
    }
    if (!parsed.errors.length) return { parts: parsed.parts, tokens };
    note = "Poprzednia odpowiedź miała błędne wywołania narzędzi, popraw je:\n- " + parsed.errors.slice(0, 8).join("\n- ");
    if (attempt === 1) {
      const parts = parsed.parts.length ? parsed.parts : [{ text: "(Nie udało mi się poprawnie zapisać polecenia - spróbuj jeszcze raz albo opisz to inaczej.)" }];
      return { parts, tokens };
    }
  }
  return { parts: [{ text: "..." }], tokens };
}

/** krótka próba (panel admina) */
export async function claudePing(): Promise<{ ok: boolean; reply?: string; ms?: number; error?: string }> {
  const t0 = Date.now();
  try {
    await refreshClaude(true);
    if (!info.installed) return { ok: false, error: "Claude Code nie jest zainstalowany" };
    if (!info.loggedIn) return { ok: false, error: "Claude Code nie jest zalogowany" };
    const r = await slot(() =>
      runClaude(["-p", "--output-format", "json", "--tools", "", "--no-session-persistence", "--setting-sources", "", "--model", claudeModel()], "Odpowiedz jednym zdaniem po polsku: kim jesteś?", 90_000),
    );
    const j = JSON.parse(r.out) as { result?: string; is_error?: boolean };
    if (j.is_error) return { ok: false, error: String(j.result ?? "błąd").slice(0, 300) };
    return { ok: true, reply: String(j.result ?? "").slice(0, 300), ms: Date.now() - t0 };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export function claudeStatus() {
  return {
    installed: info.installed,
    version: info.version,
    loggedIn: info.loggedIn,
    authMethod: info.authMethod,
    email: info.email,
    enabled: claudeEnabled(),
    ready: claudeReady(),
    model: claudeModel(),
    access: claudeAccess(),
    users: claudeUsers.list(),
    login: loginState(),
    install: { ...installState },
  };
}
