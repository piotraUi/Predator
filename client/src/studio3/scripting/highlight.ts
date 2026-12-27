// Kolorowanie składni Lua / Luau (bez DOM - testowalne). Zwraca żetony z położeniem; widok zamienia je na <span>.
export type TokKind = "keyword" | "string" | "number" | "comment" | "builtin" | "ident" | "op" | "space";
export interface Tok {
  kind: TokKind;
  from: number;
  to: number;
}

export const KEYWORDS = new Set(["and", "break", "do", "else", "elseif", "end", "false", "for", "function", "goto", "if", "in", "local", "nil", "not", "or", "repeat", "return", "then", "true", "until", "while", "continue", "export", "type"]);
export const BUILTINS = new Set(["game", "workspace", "script", "Instance", "Vector3", "CFrame", "Color3", "UDim2", "UDim", "Enum", "TweenInfo", "RaycastParams", "task", "print", "warn", "wait", "spawn", "delay", "require", "typeof", "tick", "time", "pairs", "ipairs", "next", "select", "pcall", "xpcall", "error", "assert", "tostring", "tonumber", "type", "setmetatable", "getmetatable", "rawget", "rawset", "math", "string", "table", "os", "coroutine", "Players", "StarterGui", "every", "after", "cancel"]);

const isIdStart = (c: string) => /[A-Za-z_\u00c0-\uffff]/.test(c);
const isIdChar = (c: string) => /[A-Za-z0-9_\u00c0-\uffff]/.test(c);

/** czy w `src` od `i` zaczyna się długi nawias [[ / [=[ ; zwraca liczbę znaków = albo -1 */
function longOpen(src: string, i: number): number {
  if (src[i] !== "[") return -1;
  let j = i + 1;
  while (src[j] === "=") j++;
  return src[j] === "[" ? j - i - 1 : -1;
}

export function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  const n = src.length;
  let i = 0;
  const push = (kind: TokKind, from: number, to: number) => out.push({ kind, from, to });
  while (i < n) {
    const c = src[i];
    if (/\s/.test(c)) {
      let j = i + 1;
      while (j < n && /\s/.test(src[j])) j++;
      push("space", i, j);
      i = j;
    } else if (c === "-" && src[i + 1] === "-") {
      const eq = longOpen(src, i + 2);
      if (eq >= 0) {
        const close = "]" + "=".repeat(eq) + "]";
        const end = src.indexOf(close, i + 4 + eq);
        const to = end < 0 ? n : end + close.length;
        push("comment", i, to);
        i = to;
      } else {
        let j = src.indexOf("\n", i);
        if (j < 0) j = n;
        push("comment", i, j);
        i = j;
      }
    } else if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < n && src[j] !== c && src[j] !== "\n") j += src[j] === "\\" ? 2 : 1;
      j = Math.min(n, j + (src[j] === c ? 1 : 0));
      push("string", i, j);
      i = j;
    } else if (c === "[" && longOpen(src, i) >= 0) {
      const eq = longOpen(src, i);
      const close = "]" + "=".repeat(eq) + "]";
      const end = src.indexOf(close, i + 2 + eq);
      const to = end < 0 ? n : end + close.length;
      push("string", i, to);
      i = to;
    } else if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(src[i + 1] ?? ""))) {
      let j = i + 1;
      if (c === "0" && /[xX]/.test(src[i + 1] ?? "")) {
        j = i + 2;
        while (j < n && /[0-9a-fA-F_]/.test(src[j])) j++;
      } else {
        while (j < n && /[0-9_.]/.test(src[j])) j++;
        if (/[eE]/.test(src[j] ?? "") && /[-+0-9]/.test(src[j + 1] ?? "")) j += 2;
        while (j < n && /[0-9]/.test(src[j])) j++;
      }
      push("number", i, j);
      i = j;
    } else if (isIdStart(c)) {
      let j = i + 1;
      while (j < n && isIdChar(src[j])) j++;
      const w = src.slice(i, j);
      push(KEYWORDS.has(w) ? "keyword" : BUILTINS.has(w) ? "builtin" : "ident", i, j);
      i = j;
    } else {
      push("op", i, i + 1);
      i++;
    }
  }
  return out;
}

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;" };
export const escapeHtml = (s: string) => s.replace(/[&<>]/g, (c) => ESC[c]);

/** HTML z kolorami; każdy żeton w <span class="lx-...">. Kończy się znakiem nowej linii, żeby ostatnia pusta linia miała wysokość. */
export function highlightHtml(src: string): string {
  let html = "";
  for (const t of tokenize(src)) {
    const text = escapeHtml(src.slice(t.from, t.to));
    html += t.kind === "space" || t.kind === "ident" || t.kind === "op" ? text : `<span class="lx-${t.kind}">${text}</span>`;
  }
  return html + "\n";
}
