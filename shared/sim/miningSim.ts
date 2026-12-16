// Kopalnia na serwerze (gry 2D z terenem z bloków): kopanie narzędziami, bomby, plecak na rudy,
// sprzedaż w bazie, ulepszenia, zapis postępu i ranking. Serwer sam liczy, w co trafia narzędzie
// (promień od gracza), więc nie da się kopać przez ściany ani z drugiego końca mapy.
import type { BlockGrid, CellChange } from "../blockGrid.ts";
import { mineStats, upgradePrice, UPGRADE_IDS, type MineStats, type UpgradeId } from "../mining2d.ts";
import type { Mining2D } from "../types2d.ts";
import type { DataValue, PlayerDataStore } from "./playerData.ts";

/** czas do wybuchu bomby (ms) */
export const BOMB_FUSE = 1400;
/** co ile ms można wrócić do bazy */
export const HOME_COOLDOWN = 8000;
const SAVE_KEY = "kopalnia";
const TOP_KEY = "kopalnia_top";
const TOP_SIZE = 10;

export interface MinerHost {
  send(sid: string, type: string, msg: unknown): void;
  toLevel(levelId: string, type: string, msg: unknown): void;
  broadcast(type: string, msg: unknown): void;
  /** środek postaci i stopy gracza (null = nie gra / ukryty) */
  player(sid: string): { level: string; cx: number; cy: number; feetY: number; username: string } | null;
  grid(levelId: string): BlockGrid | null | undefined;
  inShop(sid: string): boolean;
  /** przeniesienie gracza do bazy (start poziomu) */
  home(sid: string): void;
  setScore(sid: string, score: number): void;
  /** strażnik ruchu musi znać prędkość i wznoszenie po ulepszeniach */
  setMove(sid: string, speed: number, rise: number): void;
  data: PlayerDataStore;
}

/** Efekt do pokazania u wszystkich (wiertło, płomień, bomba, wybuch) */
export interface MineFx {
  k: "drill" | "flame" | "bomb" | "boom" | "miss";
  s: string;
  x: number;
  y: number;
  ox?: number;
  oy?: number;
  r?: number;
  /** bomba: za ile ms wybuchnie */
  t?: number;
}

/** Stan gracza w kopalni wysyłany tylko do niego */
export interface MinerNet {
  money: number;
  earned: number;
  cargo: [number, number][];
  cargoN: number;
  up: Record<UpgradeId, number>;
  tools: string[];
  bombs: number;
  /** najgłębiej (m) */
  best: number;
  inShop: boolean;
  homeIn: number;
  note?: string;
  /** właśnie wykopane rudy [materiał, ile] */
  got?: [number, number][];
  sold?: { n: number; total: number };
}

interface Miner {
  sid: string;
  money: number;
  earned: number;
  cargo: Map<number, number>;
  cargoN: number;
  up: Record<UpgradeId, number>;
  tools: Set<string>;
  bombs: number;
  bestRow: number;
  tok: number[];
  tokT: number[];
  inShop: boolean;
  lastHome: number;
  dirty: boolean;
  saveDirty: boolean;
  lastSave: number;
  note: string | null;
  got: Map<number, number>;
  sold: { n: number; total: number } | null;
  fullWarned: number;
}

interface Bomb {
  level: string;
  sid: string;
  x: number;
  y: number;
  at: number;
  power: number;
  radius: number;
}

const r1 = (v: number) => Math.round(v * 10) / 10;

export class MiningSim {
  private miners = new Map<string, Miner>();
  private bombs: Bomb[] = [];
  /** zmiany terenu i efekty czekające na wysłanie (poziom -> ...) */
  private pending = new Map<string, { c: number[]; f: MineFx[] }>();
  private top: [string, number, number][] = [];

  constructor(
    readonly cfg: Mining2D,
    private host: MinerHost,
  ) {
    try {
      const raw = host.data.getGlobal(TOP_KEY);
      if (Array.isArray(raw))
        this.top = raw
          .filter((e): e is DataValue[] => Array.isArray(e) && typeof e[0] === "string" && typeof e[1] === "number")
          .map((e) => [String(e[0]).slice(0, 30), Number(e[1]), Number(e[2]) || 0] as [string, number, number])
          .slice(0, TOP_SIZE);
    } catch {
      this.top = [];
    }
  }

  stats(sid: string): MineStats | null {
    const m = this.miners.get(sid);
    return m ? mineStats(m.up) : null;
  }

  join(sid: string) {
    const saved = this.host.data.get(sid, SAVE_KEY);
    const s = saved && typeof saved === "object" && !Array.isArray(saved) ? (saved as Record<string, DataValue>) : {};
    const n = (v: unknown, max = 1e12) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.floor(v))) : 0);
    const up = {} as Record<UpgradeId, number>;
    const savedUp = s.u && typeof s.u === "object" && !Array.isArray(s.u) ? (s.u as Record<string, unknown>) : {};
    for (const id of UPGRADE_IDS) up[id] = Math.min(this.cfg.upgrades.find((u) => u.id === id)?.max ?? 0, n(savedUp[id], 100));
    const tools = new Set<string>(this.cfg.tools.filter((t) => t.price === 0).map((t) => t.id));
    if (Array.isArray(s.t)) for (const id of s.t) if (typeof id === "string" && this.cfg.tools.some((t) => t.id === id)) tools.add(id);
    const cargo = new Map<number, number>();
    let cargoN = 0;
    if (Array.isArray(s.c))
      for (const e of s.c)
        if (Array.isArray(e) && typeof e[0] === "number" && typeof e[1] === "number" && e[1] > 0) {
          cargo.set(e[0], Math.floor(e[1]));
          cargoN += Math.floor(e[1]);
        }
    const m: Miner = {
      sid,
      money: n(s.m),
      earned: n(s.e),
      cargo,
      cargoN,
      up,
      tools,
      bombs: saved === undefined ? this.cfg.startBombs : n(s.b, 999),
      bestRow: n(s.d, 1e6),
      tok: this.cfg.tools.map(() => 1),
      tokT: this.cfg.tools.map(() => Date.now()),
      inShop: false,
      lastHome: 0,
      dirty: true,
      saveDirty: false,
      lastSave: Date.now(),
      note: null,
      got: new Map(),
      sold: null,
      fullWarned: 0,
    };
    this.miners.set(sid, m);
    this.applyMove(m);
    this.host.setScore(sid, m.earned);
    this.host.send(sid, "ktop", this.top);
  }

  leave(sid: string) {
    const m = this.miners.get(sid);
    if (!m) return;
    this.save(m);
    this.miners.delete(sid);
  }

  private applyMove(m: Miner) {
    const st = mineStats(m.up);
    this.host.setMove(m.sid, st.speed, st.rise);
  }

  private save(m: Miner) {
    m.saveDirty = false;
    m.lastSave = Date.now();
    try {
      this.host.data.set(m.sid, SAVE_KEY, {
        m: m.money,
        e: m.earned,
        u: { ...m.up },
        t: [...m.tools],
        b: m.bombs,
        d: m.bestRow,
        c: [...m.cargo.entries()].map(([k, v]) => [k, v]),
      });
    } catch {
      /* gość albo brak miejsca - gra działa dalej bez zapisu */
    }
  }

  private queue(level: string) {
    let q = this.pending.get(level);
    if (!q) this.pending.set(level, (q = { c: [], f: [] }));
    return q;
  }

  // ---------- wiadomości od gracza ----------

  handle(sid: string, type: string, msg: unknown): boolean {
    switch (type) {
      case "dig":
        this.dig(sid, msg);
        return true;
      case "kbuy":
        this.buy(sid, msg);
        return true;
      case "khome": {
        const m = this.miners.get(sid);
        if (!m) return true;
        const now = Date.now();
        if (now - m.lastHome < HOME_COOLDOWN) {
          m.note = "Powrót do bazy za chwilę";
          m.dirty = true;
          return true;
        }
        m.lastHome = now;
        this.host.home(sid);
        m.dirty = true;
        return true;
      }
    }
    return false;
  }

  private dig(sid: string, msg: unknown) {
    const m = this.miners.get(sid);
    const p = this.host.player(sid);
    if (!m || !p) return;
    const g = this.host.grid(p.level);
    if (!g) return;
    const v = (msg ?? {}) as Record<string, unknown>;
    const ti = typeof v.t === "number" ? Math.floor(v.t) : -1;
    const tool = this.cfg.tools[ti];
    if (!tool || !m.tools.has(tool.id)) return;
    const ax = Number(v.x), ay = Number(v.y);
    if (!Number.isFinite(ax) || !Number.isFinite(ay)) return;
    // tempo narzędzia: "żetony" odnawiane w czasie (mały zapas na nierówne wysyłanie)
    const now = Date.now();
    m.tok[ti] = Math.min(1 + tool.rate * 0.3, m.tok[ti] + ((now - m.tokT[ti]) / 1000) * tool.rate);
    m.tokT[ti] = now;
    if (m.tok[ti] < 1) return;
    m.tok[ti] -= 1;
    let dx = ax - p.cx, dy = ay - p.cy;
    const len = Math.hypot(dx, dy);
    if (len < 0.01) return;
    dx /= len;
    dy /= len;
    const st = mineStats(m.up);
    const cell = g.cell;
    const range = tool.range * cell + cell;
    if (tool.kind === "bomb") {
      if (m.bombs <= 0) {
        m.note = "Nie masz bomb - kup je w bazie";
        m.dirty = true;
        return;
      }
      const dist = Math.min(len, range);
      const hit = g.raycast(p.cx, p.cy, dx, dy, dist);
      // bomba wbija się w ścianę (pół bloku w głąb) albo leży tam, gdzie celujesz
      const bx = hit ? hit.x + dx * cell * 0.5 : p.cx + dx * dist;
      const by = hit ? hit.y + dy * cell * 0.5 : p.cy + dy * dist;
      m.bombs--;
      m.dirty = true;
      m.saveDirty = true;
      this.bombs.push({ level: p.level, sid, x: bx, y: by, at: now + BOMB_FUSE, power: tool.power * st.power, radius: (tool.radius + st.radius * 1.5) * cell });
      this.queue(p.level).f.push({ k: "bomb", s: sid, x: r1(bx), y: r1(by), t: BOMB_FUSE });
      return;
    }
    const hit = g.raycast(p.cx, p.cy, dx, dy, range);
    const radius = (tool.radius + st.radius * (tool.kind === "flame" ? 1.5 : 1)) * cell;
    const q = this.queue(p.level);
    const fx = (k: MineFx["k"], x: number, y: number): MineFx => ({ k, s: sid, x: r1(x), y: r1(y), ox: r1(p.cx), oy: r1(p.cy), r: r1(radius) });
    if (!hit) {
      q.f.push(fx("miss", p.cx + dx * range, p.cy + dy * range));
      return;
    }
    // płomień topi kawałek przed miejscem trafienia, wiertło kopie tuż przy nim
    const push = tool.kind === "flame" ? radius * 0.45 : radius * 0.3;
    const x = hit.x + dx * push, y = hit.y + dy * push;
    q.f.push(fx(tool.kind, x, y));
    this.applyChanges(p.level, m, g, g.damageCircle(x, y, radius, tool.power * st.power));
  }

  private applyChanges(level: string, m: Miner | undefined, g: BlockGrid, changes: CellChange[]) {
    if (!changes.length) return;
    const q = this.queue(level);
    const cap = m ? mineStats(m.up).cargo : 0;
    for (const ch of changes) {
      q.c.push(ch.i, ch.hp);
      if (ch.hp !== 0 || !m) continue;
      const value = g.matDef(ch.mat)?.value ?? 0;
      if (value <= 0) continue;
      if (m.cargoN >= cap) {
        // pełny plecak: ruda przepada (gracz dostaje ostrzeżenie co kilka sekund)
        if (Date.now() - m.fullWarned > 4000) {
          m.fullWarned = Date.now();
          m.note = "Plecak pełny! Wróć do bazy sprzedać rudy";
          m.dirty = true;
        }
        continue;
      }
      m.cargo.set(ch.mat, (m.cargo.get(ch.mat) ?? 0) + 1);
      m.cargoN++;
      m.got.set(ch.mat, (m.got.get(ch.mat) ?? 0) + 1);
      m.dirty = true;
      m.saveDirty = true;
    }
  }

  private buy(sid: string, msg: unknown) {
    const m = this.miners.get(sid);
    if (!m) return;
    const v = (msg ?? {}) as Record<string, unknown>;
    m.dirty = true;
    if (!this.host.inShop(sid)) {
      m.note = "Ulepszenia kupisz tylko w bazie";
      return;
    }
    const pay = (price: number) => {
      if (m.money < price) {
        m.note = `Brakuje ${price - m.money} 💰`;
        return false;
      }
      m.money -= price;
      m.saveDirty = true;
      return true;
    };
    if (v.k === "up") {
      const u = this.cfg.upgrades.find((x) => x.id === v.id);
      if (!u) return;
      const price = upgradePrice(u, m.up[u.id]);
      if (price === null) return void (m.note = "To już najwyższy poziom");
      if (!pay(price)) return;
      m.up[u.id]++;
      m.note = `${u.name}: poziom ${m.up[u.id]}!`;
      this.applyMove(m);
    } else if (v.k === "tool") {
      const t = this.cfg.tools.find((x) => x.id === v.id);
      if (!t || m.tools.has(t.id)) return;
      if (!pay(t.price)) return;
      m.tools.add(t.id);
      m.note = `Nowe narzędzie: ${t.name}!`;
    } else if (v.k === "bomb") {
      const n = Math.max(1, Math.min(10, Math.floor(Number(v.n) || 1)));
      if (m.bombs + n > 99) return void (m.note = "Więcej bomb się nie zmieści");
      if (!pay(this.cfg.bombPrice * n)) return;
      m.bombs += n;
      m.note = `+${n} bomb`;
    }
    this.save(m);
  }

  // ---------- pętla ----------

  tick(now = Date.now()) {
    // wybuchy bomb
    if (this.bombs.length) {
      const left: Bomb[] = [];
      for (const b of this.bombs) {
        if (now < b.at) {
          left.push(b);
          continue;
        }
        const g = this.host.grid(b.level);
        this.queue(b.level).f.push({ k: "boom", s: b.sid, x: r1(b.x), y: r1(b.y), r: r1(b.radius) });
        if (g) this.applyChanges(b.level, this.miners.get(b.sid), g, g.damageCircle(b.x, b.y, b.radius, b.power));
      }
      this.bombs = left;
    }
    for (const m of this.miners.values()) {
      const p = this.host.player(m.sid);
      const g = p ? this.host.grid(p.level) : null;
      if (p && g) {
        const row = Math.floor((p.feetY - g.y) / g.cell);
        if (row > m.bestRow) {
          m.bestRow = row;
          m.saveDirty = true;
          // głębokość co 10 m na ekranie
          if (Math.floor(row * this.cfg.metersPerCell) % 10 === 0) m.dirty = true;
        }
      }
      const inShop = !!p && this.host.inShop(m.sid);
      if (inShop !== m.inShop) {
        m.inShop = inShop;
        m.dirty = true;
      }
      if (inShop && g && m.cargoN > 0) this.sell(m, g);
      if (m.dirty) this.sendState(m);
      if (m.saveDirty && now - m.lastSave > 4000) this.save(m);
    }
    for (const [level, q] of this.pending) {
      if (!q.c.length && !q.f.length) continue;
      this.host.toLevel(level, "gd", q);
      this.pending.set(level, { c: [], f: [] });
    }
  }

  private sell(m: Miner, g: BlockGrid) {
    let total = 0;
    let n = 0;
    for (const [mat, count] of m.cargo) {
      const value = g.matDef(mat)?.value ?? 0;
      total += Math.round(value * count);
      n += count;
    }
    m.cargo.clear();
    m.cargoN = 0;
    m.money += total;
    m.earned += total;
    m.sold = { n, total };
    m.note = `Sprzedano ${n} rud za ${total} 💰`;
    m.dirty = true;
    this.save(m);
    this.host.setScore(m.sid, m.earned);
    this.updateTop(m);
  }

  private updateTop(m: Miner) {
    const p = this.host.player(m.sid);
    if (!p || m.earned <= 0) return;
    const meters = Math.round(m.bestRow * this.cfg.metersPerCell);
    const list = this.top.filter((e) => e[0] !== p.username);
    list.push([p.username, m.earned, meters]);
    list.sort((a, b) => b[1] - a[1]);
    const next = list.slice(0, TOP_SIZE);
    if (JSON.stringify(next) === JSON.stringify(this.top)) return;
    this.top = next;
    try {
      this.host.data.setGlobal(TOP_KEY, this.top.map((e) => [...e]));
    } catch {
      /* zapis rankingu się nie udał - zostaje w pamięci */
    }
    this.host.broadcast("ktop", this.top);
  }

  private sendState(m: Miner) {
    m.dirty = false;
    const now = Date.now();
    const net: MinerNet = {
      money: m.money,
      earned: m.earned,
      cargo: [...m.cargo.entries()],
      cargoN: m.cargoN,
      up: { ...m.up },
      tools: [...m.tools],
      bombs: m.bombs,
      best: Math.round(m.bestRow * this.cfg.metersPerCell),
      inShop: m.inShop,
      homeIn: Math.max(0, HOME_COOLDOWN - (now - m.lastHome)),
    };
    if (m.note) net.note = m.note;
    if (m.got.size) net.got = [...m.got.entries()];
    if (m.sold) net.sold = m.sold;
    m.note = null;
    m.got.clear();
    m.sold = null;
    this.host.send(m.sid, "kst", net);
  }

  /** testy: stan gracza */
  debug(sid: string) {
    const m = this.miners.get(sid);
    return m ? { money: m.money, earned: m.earned, cargoN: m.cargoN, bombs: m.bombs, up: { ...m.up }, tools: [...m.tools], bestRow: m.bestRow } : null;
  }

  /** testy / skrypty: dodaj pieniądze */
  addMoney(sid: string, n: number) {
    const m = this.miners.get(sid);
    if (!m) return;
    m.money = Math.max(0, m.money + Math.round(n));
    m.dirty = true;
    m.saveDirty = true;
  }
}
