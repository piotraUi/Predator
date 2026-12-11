// Luau (Lua z Robloxa) -> Lua 5.3: += i spółka, continue, typy, `tekst {x}`, "if" w wyrażeniu, 1_000 i 0b101.
// Zwykłe Lua przechodzi bez żadnej zmiany; numery linii w błędach zostają takie same.

interface Tok {
  t: "name" | "num" | "str" | "interp" | "sym" | "eof";
  v: string;
  /** spacje i komentarze przed tokenem */
  pre: string;
}

const SYMBOLS = ["...", "..=", "//=", "==", "~=", "<=", ">=", "..", "::", "<<", ">>", "//", "->", "+=", "-=", "*=", "/=", "%=", "^=", "+", "-", "*", "/", "%", "^", "#", "&", "~", "|", "<", ">", "=", "(", ")", "{", "}", "[", "]", ";", ":", ",", ".", "?", "@"];

function longBracket(s: string, i: number): number {
  const m = /^\[(=*)\[/.exec(s.slice(i, i + 40));
  if (!m) return -1;
  const end = s.indexOf("]" + m[1] + "]", i + m[0].length);
  return end < 0 ? s.length : end + m[1].length + 2;
}

/** koniec fragmentu {…} w tekście z `` ` `` (pomija nawiasy w napisach) */
function braceEnd(s: string, i: number): number {
  for (let depth = 1; i < s.length; i++) {
    const c = s[i];
    if (c === '"' || c === "'" || c === "`") {
      for (i++; i < s.length && s[i] !== c; i++) if (s[i] === "\\") i++;
    } else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return i;
  }
  return s.length;
}

function lex(s: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (true) {
    const start = i;
    while (i < s.length) {
      if (/\s/.test(s[i])) i++;
      else if (s.startsWith("--", i)) {
        const l = longBracket(s, i + 2);
        if (l >= 0) i = l;
        else {
          const nl = s.indexOf("\n", i);
          i = nl < 0 ? s.length : nl;
        }
      } else break;
    }
    const pre = s.slice(start, i);
    if (i >= s.length) {
      out.push({ t: "eof", v: "", pre });
      return out;
    }
    const c = s[i];
    const from = i;
    let t: Tok["t"] = "sym";
    if (/[A-Za-z_\u0080-￿]/.test(c)) {
      while (i < s.length && /[A-Za-z0-9_\u0080-￿]/.test(s[i])) i++;
      t = "name";
    } else if (/\d/.test(c) || (c === "." && /\d/.test(s[i + 1] ?? ""))) {
      const m = /^(0[xX][0-9a-fA-F_]+(\.[0-9a-fA-F_]*)?([pP][+-]?\d+)?|0[bB][01_]+|(\d[\d_]*)?\.?\d[\d_]*\.?([eE][+-]?[\d_]+)?|\d[\d_]*\.)/.exec(s.slice(i, i + 80))!;
      i += m[0].length;
      t = "num";
    } else if (c === '"' || c === "'") {
      for (i++; i < s.length && s[i] !== c && s[i] !== "\n"; i++) if (s[i] === "\\") i++;
      i++;
      t = "str";
    } else if (c === "`") {
      for (i++; i < s.length && s[i] !== "`"; i++) {
        if (s[i] === "\\") i++;
        else if (s[i] === "{") i = braceEnd(s, i + 1);
      }
      i++;
      t = "interp";
    } else if (c === "[" && longBracket(s, i) >= 0) {
      i = longBracket(s, i);
      t = "str";
    } else i += (SYMBOLS.find((x) => s.startsWith(x, i)) ?? c).length;
    out.push({ t, v: s.slice(from, i), pre });
  }
}

const COMPOUND = ["+=", "-=", "*=", "/=", "//=", "%=", "^=", "..="];
const BINARY: Record<string, number> = { or: 1, and: 2, "<": 3, ">": 3, "<=": 3, ">=": 3, "~=": 3, "==": 3, "|": 4, "~": 5, "&": 6, "<<": 7, ">>": 7, "..": 8, "+": 9, "-": 9, "*": 10, "/": 10, "//": 10, "%": 10, "^": 12 };

class Transpiler {
  private i = 0;
  private out: string[] = [];
  changed = false;
  private loops: { label: string; used: boolean }[] = [];
  private labels = 0;

  constructor(private toks: Tok[]) {}

  private get cur() {
    return this.toks[this.i];
  }
  private peek(n = 1) {
    return this.toks[Math.min(this.i + n, this.toks.length - 1)];
  }
  private is(v: string) {
    return this.cur.t !== "str" && this.cur.v === v;
  }
  // uwaga: w repeat..until warunek nie widzi zmiennych lokalnych z ciała, jeśli użyto continue
  /** przepisuje bieżący token (albo coś zamiast niego) */
  private take(replace?: string) {
    const t = this.cur;
    if (t.t === "eof" && replace === undefined) throw new Error("eof");
    this.out.push(t.pre + (replace ?? t.v));
    if (replace !== undefined && replace !== t.v) this.changed = true;
    if (t.t !== "eof") this.i++;
    return t;
  }
  private need(v: string) {
    if (!this.is(v)) throw new Error("oczekiwano " + v);
    this.take();
  }
  private accept(v: string) {
    if (!this.is(v)) return false;
    this.take();
    return true;
  }
  /** wyrzuca wszystko od znacznika, zostawiając tylko nowe linie */
  private erase(mark: number) {
    const gone = this.out.splice(mark).join("");
    this.out.push(gone.replace(/[^\n]/g, "") || " ");
    this.changed = true;
  }

  run(): string {
    this.block();
    if (this.cur.t !== "eof") throw new Error("nieoczekiwane " + this.cur.v);
    this.out.push(this.cur.pre);
    return this.out.join("");
  }

  private blockEnd() {
    return this.cur.t === "eof" || (this.cur.t === "name" && ["end", "else", "elseif", "until"].includes(this.cur.v));
  }
  private block() {
    while (!this.blockEnd()) this.statement();
  }

  private loopBody() {
    const loop = { label: "__dalej" + ++this.labels, used: false };
    this.loops.push(loop);
    const mark = this.out.length;
    this.block();
    this.loops.pop();
    // "do ... end" wokół ciała: etykieta może wtedy stać po lokalnych i po "return"
    if (loop.used) {
      this.out.splice(mark, 0, " do");
      this.out.push(` end ::${loop.label}::`);
    }
  }

  private statement() {
    const t = this.cur;
    if (t.t === "sym" && t.v === ";") return void this.take();
    if (t.t === "sym" && t.v === "@") {
      // atrybuty Luau (@native) - pomijamy
      const mark = this.out.length;
      this.take();
      this.take();
      return this.erase(mark);
    }
    if (t.t === "sym" && t.v === "::") {
      this.take();
      this.take();
      return this.need("::");
    }
    if (t.t === "name") {
      const next = this.peek();
      switch (t.v) {
        case "if": {
          this.take();
          this.expr();
          this.need("then");
          this.block();
          while (this.is("elseif")) {
            this.take();
            this.expr();
            this.need("then");
            this.block();
          }
          if (this.accept("else")) this.block();
          return this.need("end");
        }
        case "while":
          this.take();
          this.expr();
          this.need("do");
          this.loopBody();
          return this.need("end");
        case "do":
          this.take();
          this.block();
          return this.need("end");
        case "for":
          this.take();
          do this.binding();
          while (this.accept(","));
          if (this.accept("=") || this.accept("in")) this.exprList();
          this.need("do");
          this.loopBody();
          return this.need("end");
        case "repeat":
          this.take();
          this.loopBody();
          this.need("until");
          return this.expr();
        case "function":
          this.take();
          this.take();
          while (this.accept(".") || this.accept(":")) this.take();
          return this.funcBody();
        case "local":
          this.take();
          if (this.accept("function")) {
            this.take();
            return this.funcBody();
          }
          do this.binding();
          while (this.accept(","));
          if (this.accept("=")) this.exprList();
          return;
        case "return":
          this.take();
          if (!this.blockEnd() && !this.is(";")) this.exprList();
          return void this.accept(";");
        case "break":
          return void this.take();
        case "goto":
          if (next.t === "name") {
            this.take();
            return void this.take();
          }
          break;
        case "continue": {
          const used = !["(", "=", ".", "[", ":", ",", "{", ...COMPOUND].includes(next.v) && next.t !== "str";
          const loop = this.loops.at(-1);
          if (used && loop) {
            loop.used = true;
            this.take("goto " + loop.label);
            return;
          }
          break;
        }
        case "type":
          if (next.t === "name") return this.typeAlias();
          break;
        case "export":
          if (next.v === "type") return this.typeAlias();
          break;
      }
    }
    // przypisanie albo wywołanie
    const mark = this.out.length;
    this.suffixed();
    if (COMPOUND.includes(this.cur.v)) {
      const target = this.out.slice(mark).join("").trim();
      const op = this.cur.v.slice(0, -1);
      this.take(`= ${target} ${op} (`);
      this.expr();
      this.out.push(")");
      return;
    }
    while (this.accept(",")) this.suffixed();
    if (this.accept("=")) this.exprList();
  }

  private typeAlias() {
    const mark = this.out.length;
    this.accept("export");
    this.take(); // type
    this.take(); // nazwa
    if (this.is("<")) this.generics();
    this.need("=");
    this.type();
    this.erase(mark);
  }

  /** nazwa zmiennej z opcjonalnym typem (albo atrybutem <const>) */
  private binding() {
    if (this.is("...")) this.take();
    else this.take();
    if (this.is("<")) this.generics();
    this.annotation();
  }
  private annotation() {
    if (!this.is(":")) return;
    const mark = this.out.length;
    this.take();
    this.type();
    this.erase(mark);
  }

  private generics() {
    let depth = 0;
    do {
      if (this.is("<")) depth++;
      else if (this.is(">")) depth--;
      else if (this.is(">>")) depth -= 2;
      this.take();
    } while (depth > 0);
  }

  private type() {
    if (this.is("|") || this.is("&")) this.take();
    this.singleType();
    while (true) {
      if (this.accept("?")) continue;
      if (this.accept("|") || this.accept("&")) this.singleType();
      else return;
    }
  }
  private singleType() {
    if (this.is("<")) this.generics();
    if (this.accept("(")) {
      while (!this.is(")")) {
        if (this.cur.t === "name" && this.peek().v === ":") (this.take(), this.take());
        this.accept("...");
        this.type();
        if (!this.accept(",")) break;
      }
      this.need(")");
      if (this.accept("->")) this.type();
      return;
    }
    if (this.accept("{")) {
      while (!this.is("}")) {
        if (this.accept("[")) {
          this.type();
          this.need("]");
          this.need(":");
        } else if (this.cur.t === "name" && this.peek().v === ":") (this.take(), this.take());
        this.type();
        if (!this.accept(",") && !this.accept(";")) break;
      }
      return this.need("}");
    }
    if (this.accept("...")) return this.type();
    if (this.is("typeof") && this.peek().v === "(") {
      this.take();
      this.take();
      this.expr();
      return this.need(")");
    }
    this.take();
    while (this.accept(".")) this.take();
    if (this.is("<")) this.generics();
    this.accept("...");
  }

  private funcBody() {
    if (this.is("<")) {
      const mark = this.out.length;
      this.generics();
      this.erase(mark);
    }
    this.need("(");
    while (!this.is(")")) {
      this.binding();
      if (!this.accept(",")) break;
    }
    this.need(")");
    this.annotation();
    // "continue" nie sięga przez funkcję
    const loops = this.loops;
    this.loops = [];
    this.block();
    this.loops = loops;
    this.need("end");
  }

  private exprList() {
    do this.expr();
    while (this.accept(","));
  }

  private expr(limit = 0) {
    if (this.is("not") || this.is("-") || this.is("#") || this.is("~")) {
      this.take();
      this.expr(11);
    } else this.simple();
    while (this.cur.t !== "str") {
      const p = Object.hasOwn(BINARY, this.cur.v) ? BINARY[this.cur.v] : undefined;
      if (p === undefined || p <= limit) return;
      this.take();
      // .. i ^ łączą się w prawo
      this.expr(p === 8 || p === 12 ? p - 1 : p);
    }
  }

  private simple() {
    const t = this.cur;
    if (t.t === "num") {
      const clean = t.v.replace(/_/g, "");
      this.take(/^0[bB]/.test(clean) ? String(parseInt(clean.slice(2), 2)) : clean);
    } else if (t.t === "str") this.take();
    else if (t.t === "interp") this.interpolated();
    else if (t.t === "name" && (t.v === "nil" || t.v === "true" || t.v === "false")) this.take();
    else if (t.v === "..." && t.t === "sym") this.take();
    else if (t.v === "function" && t.t === "name") {
      this.take();
      this.funcBody();
    } else if (t.v === "if" && t.t === "name") this.ifExpr();
    else if (t.v === "{" && t.t === "sym") this.table();
    else this.suffixed();
    while (this.is("::")) {
      const mark = this.out.length;
      this.take();
      this.type();
      this.erase(mark);
    }
  }

  private ifExpr() {
    this.take("(function() if");
    this.expr();
    this.need("then");
    this.out.push(" return");
    this.expr();
    while (this.is("elseif")) {
      this.take();
      this.expr();
      this.need("then");
      this.out.push(" return");
      this.expr();
    }
    this.need("else");
    this.out.push(" return");
    this.expr();
    this.out.push(" end end)()");
  }

  private interpolated() {
    const raw = this.cur.v.slice(1, -1);
    const parts: string[] = [];
    let text = "";
    const flush = () => {
      if (text) parts.push('"' + text.replace(/(?<!\\)((?:\\\\)*)"/g, '$1\\"').replace(/\r?\n/g, "\\n") + '"');
      text = "";
    };
    for (let i = 0; i < raw.length; i++) {
      if (raw[i] === "\\") {
        const next = raw[++i] ?? "";
        text += next === "`" || next === "{" ? next : "\\" + next;
      } else if (raw[i] === "{") {
        const end = braceEnd(raw, i + 1);
        flush();
        const inner = new Transpiler(lex(raw.slice(i + 1, end)));
        inner.expr();
        if (inner.cur.t !== "eof") throw new Error("zły wyraz w {}");
        parts.push(`tostring(${inner.out.join("")})`);
        i = end;
      } else text += raw[i];
    }
    flush();
    this.take(parts.length ? `(${parts.join(" .. ")})` : '""');
  }

  private table() {
    this.take();
    while (!this.is("}")) {
      if (this.accept("[")) {
        this.expr();
        this.need("]");
        this.need("=");
      } else if (this.cur.t === "name" && this.peek().v === "=") {
        this.take();
        this.take();
      }
      this.expr();
      if (!this.accept(",") && !this.accept(";")) break;
    }
    this.need("}");
  }

  private suffixed() {
    if (this.accept("(")) {
      this.expr();
      this.need(")");
    } else if (this.cur.t === "name") this.take();
    else throw new Error("nieoczekiwane " + this.cur.v);
    while (true) {
      if (this.accept(".")) this.take();
      else if (this.accept("[")) {
        this.expr();
        this.need("]");
      } else if (this.accept(":")) {
        this.take();
        this.args();
      } else if (this.is("(") || this.is("{") || this.cur.t === "str" || this.cur.t === "interp") this.args();
      else return;
    }
  }
  private args() {
    if (this.accept("(")) {
      if (!this.is(")")) this.exprList();
      this.need(")");
    } else if (this.is("{")) this.table();
    else if (this.cur.t === "interp") {
      this.out.push("(");
      this.interpolated();
      this.out.push(")");
    } else this.take();
  }
}

/** Tłumaczy Luau na Lua. Gdy się nie da (błąd składni), oddaje źródło bez zmian - błąd zgłosi Lua. */
export function fromLuau(source: string): string {
  // szybkie wyjście: nic, co wyglądałoby na Luau
  if (!/[-+*/%^]=|\.\.=|continue|`|::|\btype\s|:\s*[A-Za-z{(?]|\bif\b[^\n]*\bthen\b[^\n]*\belse\b|\d_|0[bB]|^\s*@/m.test(source)) return source;
  try {
    const t = new Transpiler(lex(source));
    const out = t.run();
    return t.changed ? out : source;
  } catch {
    return source;
  }
}
