// Tekst formatowany (RichText = true) jak w Robloxie, ale bezpieczny: parser zwraca tylko kawałki z cechami,
// a rysowanie robi się przez textContent (żadnego HTML od gracza).
//   <b> <i> <u> <s>   <br/>   <font color="#ff0000" size="30" face="Cartoon">   <mark color="#ffee00">   <stroke color="#000000" thickness="2">
export interface RichRun {
  text: string;
  b?: boolean;
  i?: boolean;
  u?: boolean;
  s?: boolean;
  color?: string;
  /** rozmiar w pikselach (przy skali 1) */
  size?: number;
  face?: string;
  mark?: string;
  stroke?: { color: string; px: number };
}

const HEX = /^#[0-9a-f]{6}$/i;
const NAMED: Record<string, string> = { red: "#ff4d4d", green: "#3ddc84", blue: "#4d8dff", yellow: "#ffd24a", orange: "#ff9f43", white: "#ffffff", black: "#000000", gray: "#a0a0a0", pink: "#ff7ac8", purple: "#a06bff", cyan: "#37d6ff" };
function color(v: string | undefined): string | undefined {
  if (!v) return undefined;
  const t = v.trim().toLowerCase();
  if (HEX.test(t)) return t;
  const rgb = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/.exec(t);
  if (rgb) return "#" + [1, 2, 3].map((i) => Math.min(255, Number(rgb[i])).toString(16).padStart(2, "0")).join("");
  return NAMED[t];
}

function attrs(src: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of src.matchAll(/([a-z]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) out[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? "";
  return out;
}

const decode = (t: string) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

/** zamienia tekst ze znacznikami na kawałki; zła składnia = zwykły tekst */
export function parseRich(text: string): RichRun[] {
  const runs: RichRun[] = [];
  const stack: Omit<RichRun, "text">[] = [{}];
  let at = 0;
  const push = (t: string) => {
    if (t) runs.push({ text: decode(t), ...stack[stack.length - 1] });
  };
  const tag = /<(\/?)([a-z]+)([^<>]*?)(\/?)>/gi;
  for (let m = tag.exec(text); m; m = tag.exec(text)) {
    const [whole, closing, name, rest, selfClose] = m;
    const lower = name.toLowerCase();
    if (!["b", "i", "u", "s", "br", "font", "mark", "stroke"].includes(lower)) continue;
    push(text.slice(at, m.index));
    at = m.index + whole.length;
    if (lower === "br") {
      push("\n");
      continue;
    }
    if (closing) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    if (selfClose) continue;
    const top = { ...stack[stack.length - 1] };
    const a = attrs(rest);
    if (lower === "b") top.b = true;
    else if (lower === "i") top.i = true;
    else if (lower === "u") top.u = true;
    else if (lower === "s") top.s = true;
    else if (lower === "font") {
      const c = color(a.color);
      if (c) top.color = c;
      const size = Number(a.size);
      if (Number.isFinite(size) && size >= 4 && size <= 200) top.size = size;
      if (a.face) top.face = a.face.slice(0, 30);
    } else if (lower === "mark") top.mark = color(a.color) ?? "#ffee00";
    else if (lower === "stroke") top.stroke = { color: color(a.color) ?? "#000000", px: Math.min(8, Math.max(0.5, Number(a.thickness) || 1)) };
    stack.push(top);
  }
  push(text.slice(at));
  return runs;
}

/** tekst bez znaczników (do pomiaru i AutomaticSize) */
export const plainRich = (text: string) => parseRich(text).map((r) => r.text).join("");
