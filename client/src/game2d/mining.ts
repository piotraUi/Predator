// Kopalnia w grze 2D (poziom z terenem z bloków + ekonomia kopania w świecie gry):
// celowanie myszką / drugim joystickiem / gałką pada, kopanie narzędziami, efekty (płomień, iskry,
// okruchy, wybuchy, światło lampy, ciemność rosnąca z głębokością, winieta), dźwięki generowane w locie,
// pasek narzędzi, plecak, paliwo, sklep z ulepszeniami i ranking. Serwer decyduje o wszystkim, co
// zmienia teren i pieniądze - tu są tylko wygląd, sterowanie i wysyłanie próśb.
import { AIR, type BlockGrid } from "../../../shared/blockGrid.ts";
import { mineStats, upgradeEffect, upgradePrice, type MineStats, type UpgradeId } from "../../../shared/mining2d.ts";
import { newJetpack, type Jetpack2D } from "../../../shared/physics2d.ts";
import type { MineFx, MinerNet } from "../../../shared/sim/miningSim.ts";
import type { DigTool2D, Level2D, Mining2D, World2D } from "../../../shared/types2d.ts";
import type { Input } from "../engine/input.ts";
import type { GameConnection } from "../game/connection.ts";
import { h, isTouch, toast } from "../ui/dom.ts";
import { audio } from "./assets.ts";
import { PK, Particles } from "./particles.ts";
import type { Camera2D, DrawOpts2D, LevelView, Light2D } from "./render.ts";

export interface MinerBody {
  /** środek postaci (px w świecie) */
  cx: number;
  cy: number;
  feetY: number;
  flip: boolean;
}

export interface OtherMiner {
  sid: string;
  cx: number;
  cy: number;
  feetY: number;
  flip: boolean;
  flying: boolean;
}

const TOOL_ICON: Record<DigTool2D["kind"], string> = { drill: "⛏️", flame: "🔥", bomb: "💣" };
const toolIcon = (t: DigTool2D) => (t.kind === "drill" && t.range > 8 ? "⚡" : TOOL_ICON[t.kind]);

/** Dźwięki kopalni z syntezatora (bez plików): wiertło, płomień, wybuch, ruda, sprzedaż, plecak */
class MineSfx {
  private noise: AudioBuffer | null = null;
  private jetGain: GainNode | null = null;
  private last = new Map<string, number>();

  private ctx() {
    const a = audio();
    if (!a || a.state !== "running") return null;
    if (!this.noise) {
      const len = a.sampleRate;
      this.noise = a.createBuffer(1, len, a.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    return a;
  }

  private gap(key: string, ms: number) {
    const now = performance.now();
    if (now - (this.last.get(key) ?? 0) < ms) return false;
    this.last.set(key, now);
    return true;
  }

  private noiseBurst(a: AudioContext, dur: number, freq: number, q: number, vol: number, type: BiquadFilterType = "bandpass") {
    const src = a.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = a.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = a.createGain();
    const t = a.currentTime;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    src.connect(f).connect(g).connect(a.destination);
    src.start(t, Math.random() * 0.5, dur + 0.05);
  }

  private tone(a: AudioContext, freq: number, dur: number, vol: number, type: OscillatorType = "sine", slide = 1) {
    const o = a.createOscillator();
    o.type = type;
    const t = a.currentTime;
    o.frequency.setValueAtTime(freq, t);
    if (slide !== 1) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
    const g = a.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g).connect(a.destination);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  drill(near = 1) {
    const a = this.ctx();
    if (!a || !this.gap("drill", 70)) return;
    this.noiseBurst(a, 0.09, 1800, 2, 0.12 * near);
    this.tone(a, 70 + Math.random() * 20, 0.08, 0.07 * near, "square");
  }
  flame(near = 1) {
    const a = this.ctx();
    if (!a || !this.gap("flame", 90)) return;
    this.noiseBurst(a, 0.18, 600, 0.7, 0.16 * near, "lowpass");
  }
  crumble(near = 1) {
    const a = this.ctx();
    if (!a || !this.gap("crumble", 60)) return;
    this.noiseBurst(a, 0.12, 300, 1.2, 0.18 * near);
  }
  fuse() {
    const a = this.ctx();
    if (!a) return;
    this.noiseBurst(a, 0.4, 5000, 3, 0.05);
  }
  boom(near = 1) {
    const a = this.ctx();
    if (!a) return;
    this.noiseBurst(a, 0.9, 220, 0.6, 0.55 * near, "lowpass");
    this.tone(a, 90, 0.6, 0.35 * near, "sine", 0.35);
  }
  ore(pitch = 1) {
    const a = this.ctx();
    if (!a || !this.gap("ore", 45)) return;
    this.tone(a, 880 * pitch, 0.16, 0.12, "triangle");
    this.tone(a, 1320 * pitch, 0.12, 0.06, "sine");
  }
  sell() {
    const a = this.ctx();
    if (!a) return;
    [660, 880, 1100, 1320].forEach((f, i) => setTimeout(() => this.tone(a, f, 0.18, 0.12, "triangle"), i * 70));
  }
  buy() {
    const a = this.ctx();
    if (!a) return;
    [520, 780, 1040].forEach((f, i) => setTimeout(() => this.tone(a, f, 0.2, 0.12, "square"), i * 60));
  }
  /** syk plecaka (ciągły, głośność co klatkę) */
  jet(on: boolean) {
    const a = this.ctx();
    if (!a) return;
    if (!this.jetGain) {
      const src = a.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const f = a.createBiquadFilter();
      f.type = "bandpass";
      f.frequency.value = 900;
      f.Q.value = 0.8;
      this.jetGain = a.createGain();
      this.jetGain.gain.value = 0;
      src.connect(f).connect(this.jetGain).connect(a.destination);
      src.start();
    }
    this.jetGain.gain.setTargetAtTime(on ? 0.07 : 0, a.currentTime, 0.05);
  }
  dispose() {
    this.jetGain?.disconnect();
    this.jetGain = null;
  }
}

interface FloatText {
  x: number;
  y: number;
  text: string;
  color: string;
  age: number;
}

interface BombView {
  x: number;
  y: number;
  boomAt: number;
}

export class MiningClient {
  readonly cfg: Mining2D;
  readonly jet: Jetpack2D = newJetpack(2.5, 1250, 170);
  stats: MineStats = mineStats({});
  private state: MinerNet | null = null;
  private top: [string, number, number][] = [];
  private level: Level2D | null = null;
  private tool = 0;
  private fireTimer = 0;
  private particles = new Particles(3500);
  private sfx = new MineSfx();
  private floats: FloatText[] = [];
  private bombs: BombView[] = [];
  private flashes: { x: number; y: number; r: number; age: number; life: number }[] = [];
  private shake = 0;
  private time = 0;
  /** celowanie: punkt w świecie i czy narzędzie jest używane */
  private aim = { x: 0, y: 0, firing: false };
  private mouse = { x: 0, y: 0, down: false, inside: false };
  private stick = { x: 0, y: 0, active: false };
  private me: MinerBody = { cx: 0, cy: 0, feetY: 0, flip: false };
  private others: OtherMiner[] = [];
  private cam: Camera2D = { x: 0, y: 0, scale: 1 };
  private W = 1;
  private H = 1;
  private vignette: { w: number; h: number; c: HTMLCanvasElement } | null = null;
  private baseLight: { x: number; y: number } | null = null;
  private cleanup: (() => void)[] = [];
  private hud: HTMLElement;
  private toolbar: HTMLElement;
  private shop: HTMLElement | null = null;
  private shopTab: "up" | "tools" | "top" = "up";
  private els: Record<string, HTMLElement> = {};
  private flameOn = false;
  private depthM = 0;
  /** testy: ile zmian terenu przyszło z serwera */
  private gdStats = { n: 0, cells: 0, fx: {} as Record<string, number> };

  constructor(
    private p: { wrap: HTMLElement; canvas: HTMLCanvasElement; conn: GameConnection; world: World2D; view: LevelView; you: string; input: Input },
  ) {
    this.cfg = p.world.mining!;
    const { wrap, canvas, conn } = p;
    wrap.classList.add("mining");
    // ---------- HUD ----------
    const bar = (cls: string, label: string) => {
      const fill = h("div", { class: "mh-fill" });
      const text = h("span", { class: "mh-text" }, label);
      this.els[cls] = fill;
      this.els[cls + "T"] = text;
      return h("div", { class: "mh-bar " + cls }, fill, text);
    };
    this.els.money = h("b", null, "0");
    this.els.depth = h("span", null, "0 m");
    this.els.best = h("span", { class: "mh-best" }, "");
    const shopBtn = h("button", { class: "mh-btn shop", title: "Sklep (E) - tylko w bazie", onClick: () => this.openShop("up") }, "🛒 Sklep");
    const homeBtn = h("button", { class: "mh-btn", title: "Wróć do bazy (H)", onClick: () => this.goHome() }, "⌂ Baza");
    const topBtn = h("button", { class: "mh-btn", title: "Ranking (R)", onClick: () => this.openShop("top") }, "🏆");
    this.els.shopBtn = shopBtn;
    this.els.homeBtn = homeBtn;
    this.hud = h(
      "div",
      { class: "mine-hud" },
      h("div", { class: "mh-row" }, h("span", { class: "mh-money" }, "💰 ", this.els.money), h("span", { class: "mh-depth" }, "⬇ ", this.els.depth, this.els.best)),
      bar("cargo", "Plecak"),
      bar("fuel", "Paliwo"),
      h("div", { class: "mh-row mh-actions" }, shopBtn, homeBtn, topBtn),
    );
    this.toolbar = h("div", { class: "mine-tools" });
    wrap.append(this.hud, this.toolbar);
    this.renderTools();

    // ---------- celowanie: mysz ----------
    const toCanvas = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      const k = canvas.width / Math.max(1, r.width);
      this.mouse.x = (e.clientX - r.left) * k;
      this.mouse.y = (e.clientY - r.top) * k;
    };
    const down = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      toCanvas(e);
      if (e.button === 0) this.mouse.down = true;
      if (e.button === 2) this.selectTool(this.cfg.tools.findIndex((t) => t.kind === "bomb"), true);
      this.mouse.inside = true;
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      toCanvas(e);
      this.mouse.inside = true;
    };
    const up = (e: PointerEvent) => {
      if (e.button === 0) this.mouse.down = false;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      this.cycleTool(e.deltaY > 0 ? 1 : -1);
    };
    const menu = (e: Event) => e.preventDefault();
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    canvas.addEventListener("wheel", wheel, { passive: false });
    canvas.addEventListener("contextmenu", menu);
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT" || !p.input.enabled) return;
      if (/^Digit[1-9]$/.test(e.code)) this.selectTool(Number(e.code.slice(5)) - 1, true);
      else if (e.code === "KeyE") this.shop ? this.closeShop() : this.openShop("up");
      else if (e.code === "KeyH") this.goHome();
      else if (e.code === "KeyR") this.shop ? this.closeShop() : this.openShop("top");
      else if (e.code === "KeyQ") this.cycleTool(1);
    };
    window.addEventListener("keydown", key);
    this.cleanup.push(() => {
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      canvas.removeEventListener("wheel", wheel);
      canvas.removeEventListener("contextmenu", menu);
      window.removeEventListener("keydown", key);
    });

    // ---------- celowanie: drugi joystick na telefonie (trzymasz = kopiesz) ----------
    if (isTouch()) {
      const knob = h("div", { class: "aim-knob" });
      const stick = h("div", { class: "aim-stick" }, knob, h("span", { class: "aim-label" }, "KOP"));
      wrap.append(stick);
      let id: number | null = null;
      const R = 52;
      const moveStick = (e: PointerEvent) => {
        const r = stick.getBoundingClientRect();
        let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
        const len = Math.hypot(dx, dy);
        if (len > R) (dx = (dx / len) * R), (dy = (dy / len) * R);
        knob.style.transform = `translate(${dx}px, ${dy}px)`;
        if (len > 6) {
          this.stick.x = dx / R;
          this.stick.y = dy / R;
        }
      };
      stick.addEventListener("pointerdown", (e) => {
        id = e.pointerId;
        stick.setPointerCapture(e.pointerId);
        this.stick.active = true;
        // bez przeciągnięcia kopie tam, gdzie patrzy postać
        this.stick.x = this.me.flip ? -1 : 1;
        this.stick.y = 0.2;
        moveStick(e);
        e.preventDefault();
        e.stopPropagation();
      });
      stick.addEventListener("pointermove", (e) => e.pointerId === id && moveStick(e));
      const end = (e: PointerEvent) => {
        if (e.pointerId !== id) return;
        id = null;
        this.stick.active = false;
        knob.style.transform = "";
      };
      stick.addEventListener("pointerup", end);
      stick.addEventListener("pointercancel", end);
      this.cleanup.push(() => stick.remove());
    }

    // ---------- wiadomości serwera ----------
    conn.onMessage("kst", (s: MinerNet) => this.onState(s));
    conn.onMessage("ktop", (t: [string, number, number][]) => {
      this.top = Array.isArray(t) ? t : [];
      if (this.shop && this.shopTab === "top") this.renderShop();
    });
    conn.onMessage("gd", (m: { c?: number[]; f?: MineFx[] }) => this.onGrid(m));
  }

  get grid(): BlockGrid | null {
    return this.p.view.grid?.grid ?? null;
  }

  /** nowy poziom (z terenem albo bez) */
  setLevel(level: Level2D) {
    this.level = level;
    const on = !!level.grid;
    this.hud.classList.toggle("hidden", !on);
    this.toolbar.classList.toggle("hidden", !on);
    this.p.wrap.classList.toggle("mining", on);
    this.particles.clear();
    this.bombs = [];
    this.floats = [];
    // światło przy warsztacie (baza)
    const shop = level.instances.find((i) => this.p.world.objects.find((o) => o.id === i.obj)?.role === "shop");
    this.baseLight = shop ? { x: shop.x + shop.w / 2, y: shop.y + shop.h * 0.5 } : null;
    this.jet.fuel = this.jet.maxFuel;
  }

  get active() {
    return !!this.level?.grid;
  }

  // ---------- stan gracza ----------

  private onState(s: MinerNet) {
    const prev = this.state;
    this.state = s;
    this.stats = mineStats(s.up);
    this.jet.maxFuel = this.stats.fuel;
    this.jet.refill = this.stats.fuel * 0.9;
    this.jet.thrust = this.stats.thrust;
    this.jet.maxRise = this.stats.rise;
    if (s.note) toast(s.note, s.note.startsWith("Brak") || s.note.includes("pełny") || s.note.includes("tylko") ? "error" : "good");
    if (s.got) {
      const g = this.grid;
      let k = 0;
      for (const [mat, n] of s.got) {
        const def = g?.matDef(mat);
        this.floats.push({ x: this.me.cx, y: this.me.cy - 18 - k * 9, text: `+${n} ${def?.name ?? "ruda"}`, color: def?.color ?? "#fff", age: 0 });
        this.sfx.ore(1 + Math.min(0.8, (def?.value ?? 1) / 2000));
        k++;
      }
    }
    if (s.sold && s.sold.total > 0) {
      this.sfx.sell();
      this.floats.push({ x: this.me.cx, y: this.me.cy - 24, text: `+${s.sold.total} 💰`, color: "#ffd23f", age: -0.2 });
    }
    if (prev && (s.money < prev.money || s.tools.length > prev.tools.length || s.bombs > prev.bombs)) this.sfx.buy();
    // narzędzie zablokowane (np. po wczytaniu) - wracamy do pierwszego
    if (!s.tools.includes(this.cfg.tools[this.tool]?.id)) this.tool = 0;
    this.renderHud();
    this.renderTools();
    if (this.shop) this.renderShop();
  }

  private renderHud() {
    const s = this.state;
    if (!s) return;
    this.els.money.textContent = s.money.toLocaleString("pl-PL");
    this.els.best.textContent = ` · rekord ${Math.max(s.best, this.depthM)} m`;
    const cap = this.stats.cargo;
    (this.els.cargo as HTMLElement).style.width = `${Math.min(100, (s.cargoN / cap) * 100)}%`;
    this.els.cargoT.textContent = `🎒 Plecak ${s.cargoN}/${cap}`;
    this.els.cargo.parentElement!.classList.toggle("full", s.cargoN >= cap);
    this.els.shopBtn.classList.toggle("ready", s.inShop);
  }

  private renderTools() {
    const s = this.state;
    this.toolbar.replaceChildren(
      ...this.cfg.tools.map((t, i) => {
        const owned = !!s?.tools.includes(t.id);
        return h(
          "button",
          {
            class: "mt-slot" + (i === this.tool ? " active" : "") + (owned ? "" : " locked"),
            title: owned ? `${t.name} (${i + 1})` : `${t.name} - odblokuj w bazie za ${t.price} 💰`,
            onClick: () => (owned ? this.selectTool(i, true) : this.openShop("tools")),
          },
          h("span", { class: "mt-icon" }, owned ? toolIcon(t) : "🔒"),
          h("span", { class: "mt-name" }, t.name),
          t.kind === "bomb" && owned ? h("span", { class: "mt-count" }, String(s?.bombs ?? 0)) : "",
          isTouch() ? "" : h("span", { class: "mt-key" }, String(i + 1)),
        );
      }),
    );
  }

  private selectTool(i: number, user = false) {
    const t = this.cfg.tools[i];
    if (!t) return;
    if (!this.state?.tools.includes(t.id)) {
      if (user) toast(`${t.name}: odblokujesz w bazie za ${t.price} 💰`, "error");
      return;
    }
    if (this.tool !== i) {
      this.tool = i;
      this.fireTimer = 0;
      this.renderTools();
    }
  }

  private cycleTool(d: number) {
    const n = this.cfg.tools.length;
    for (let k = 1; k <= n; k++) {
      const i = (this.tool + d * k + n * 10) % n;
      if (this.state?.tools.includes(this.cfg.tools[i].id)) return this.selectTool(i);
    }
  }

  private goHome() {
    this.p.conn.send("khome");
  }

  // ---------- sklep i ranking ----------

  private openShop(tab: "up" | "tools" | "top") {
    this.shopTab = tab;
    if (!this.shop) {
      this.shop = h("div", { class: "mine-shop" });
      this.p.wrap.append(this.shop);
    }
    this.renderShop();
  }

  private closeShop() {
    this.shop?.remove();
    this.shop = null;
  }

  private renderShop() {
    const box = this.shop;
    const s = this.state;
    if (!box || !s) return;
    const tab = (id: typeof this.shopTab, label: string) =>
      h("button", { class: "ms-tab" + (this.shopTab === id ? " active" : ""), onClick: () => ((this.shopTab = id), this.renderShop()) }, label);
    const buy = (msg: Record<string, unknown>) => this.p.conn.send("kbuy", msg);
    const canBuy = s.inShop;
    let body: HTMLElement;
    if (this.shopTab === "up") {
      body = h(
        "div",
        { class: "ms-list" },
        ...this.cfg.upgrades.map((u) => {
          const lv = s.up[u.id as UpgradeId] ?? 0;
          const price = upgradePrice(u, lv);
          const next = mineStats({ ...s.up, [u.id]: lv + 1 });
          return h(
            "div",
            { class: "ms-item" },
            h("div", { class: "ms-info" }, h("b", null, u.name), h("span", { class: "muted" }, ` poz. ${lv}/${u.max}`), h("div", { class: "ms-eff" }, upgradeEffect(u.id, this.stats), price !== null ? ` → ${upgradeEffect(u.id, next)}` : "")),
            price === null
              ? h("span", { class: "ms-max" }, "MAKS.")
              : h("button", { class: "btn small primary", disabled: !canBuy || s.money < price, onClick: () => buy({ k: "up", id: u.id }) }, `${price.toLocaleString("pl-PL")} 💰`),
          );
        }),
        h(
          "div",
          { class: "ms-item" },
          h("div", { class: "ms-info" }, h("b", null, "Bomby-iskry"), h("span", { class: "muted" }, ` masz ${s.bombs}`), h("div", { class: "ms-eff" }, "wybuch niszczy duży obszar")),
          h("button", { class: "btn small", disabled: !canBuy || s.money < this.cfg.bombPrice, onClick: () => buy({ k: "bomb", n: 1 }) }, `+1 za ${this.cfg.bombPrice} 💰`),
          h("button", { class: "btn small", disabled: !canBuy || s.money < this.cfg.bombPrice * 5, onClick: () => buy({ k: "bomb", n: 5 }) }, `+5 za ${this.cfg.bombPrice * 5} 💰`),
        ),
      );
    } else if (this.shopTab === "tools") {
      body = h(
        "div",
        { class: "ms-list" },
        ...this.cfg.tools.map((t) => {
          const owned = s.tools.includes(t.id);
          return h(
            "div",
            { class: "ms-item" },
            h("div", { class: "ms-info" }, h("b", null, `${toolIcon(t)} ${t.name}`), h("div", { class: "ms-eff" }, `moc ${t.power}, promień ${t.radius} bl., zasięg ${t.range} bl., ${t.rate}/s`)),
            owned
              ? h("span", { class: "ms-max" }, "MASZ")
              : h("button", { class: "btn small primary", disabled: !canBuy || s.money < t.price, onClick: () => buy({ k: "tool", id: t.id }) }, `${t.price.toLocaleString("pl-PL")} 💰`),
          );
        }),
      );
    } else {
      body = h(
        "div",
        { class: "ms-list" },
        this.top.length
          ? h(
              "table",
              { class: "ms-top" },
              h("tr", null, h("th", null, "#"), h("th", null, "Gracz"), h("th", null, "Zarobione"), h("th", null, "Najgłębiej")),
              ...this.top.map(([name, earned, depth], i) => h("tr", null, h("td", null, String(i + 1)), h("td", null, name), h("td", null, `${earned.toLocaleString("pl-PL")} 💰`), h("td", null, `${depth} m`))),
            )
          : h("p", { class: "muted" }, "Nikt jeszcze nic nie sprzedał - bądź pierwszy!"),
        h("p", { class: "muted small" }, `Ty: zarobione ${s.earned.toLocaleString("pl-PL")} 💰, najgłębiej ${s.best} m`),
      );
    }
    box.replaceChildren(
      h(
        "div",
        { class: "ms-panel" },
        h("div", { class: "ms-head" }, h("b", null, "⛏️ Warsztat"), h("span", { class: "ms-money" }, `💰 ${s.money.toLocaleString("pl-PL")}`), h("button", { class: "ms-close", title: "Zamknij", onClick: () => this.closeShop() }, "✕")),
        h("div", { class: "ms-tabs" }, tab("up", "Ulepszenia"), tab("tools", "Narzędzia"), tab("top", "Ranking")),
        this.shopTab !== "top" && !canBuy ? h("p", { class: "ms-warn" }, "Kupować można tylko w bazie na powierzchni (⌂ Baza)") : "",
        body,
      ),
    );
  }

  // ---------- zmiany terenu i efekty od serwera ----------

  private onGrid(m: { c?: number[]; f?: MineFx[] }) {
    const g = this.grid;
    if (!g) return;
    const c = Array.isArray(m.c) ? m.c : [];
    this.gdStats.n++;
    this.gdStats.cells += c.length / 2;
    for (const f of Array.isArray(m.f) ? m.f : []) this.gdStats.fx[f.k] = (this.gdStats.fx[f.k] ?? 0) + 1;
    let debris = 0;
    let broke = false;
    for (let k = 0; k + 1 < c.length; k += 2) {
      const i = c[k], hp = c[k + 1];
      const mat = g.mat[i];
      if (mat === AIR) continue;
      g.applyChange(i, hp);
      if (hp > 0 || debris > 160) continue;
      broke = true;
      // okruchy w kolorze bloku, rudy dodatkowo błyszczą
      const col = i % g.cols, row = (i - col) / g.cols;
      const x = g.x + (col + 0.5) * g.cell, y = g.y + (row + 0.5) * g.cell;
      const def = g.matDef(mat);
      this.particles.emit({ x, y, vx: 0, vy: -40, spread: 70, life: 0.7, size: 1.6, kind: PK.Debris, color: def?.color, n: 2 });
      if (def?.value) this.particles.emit({ x, y, spread: 60, life: 0.8, size: 1.2, kind: PK.Spark, color: def.color, n: 4 });
      debris++;
    }
    if (broke) this.sfx.crumble(this.near(this.me.cx, this.me.cy));
    for (const f of Array.isArray(m.f) ? m.f : []) this.fx(f);
  }

  /** głośność zależna od odległości od gracza */
  private near(x: number, y: number) {
    const d = Math.hypot(x - this.me.cx, y - this.me.cy);
    return Math.max(0, 1 - d / 500);
  }

  private fx(f: MineFx) {
    const mine = f.s === this.p.you;
    if (f.k === "bomb") {
      this.bombs.push({ x: f.x, y: f.y, boomAt: this.time + (f.t ?? 1400) / 1000 });
      this.sfx.fuse();
      return;
    }
    if (f.k === "boom") {
      this.bombs = this.bombs.filter((b) => Math.hypot(b.x - f.x, b.y - f.y) > 4);
      const r = f.r ?? 30;
      this.particles.emit({ x: f.x, y: f.y, spread: r * 4, life: 0.9, size: 4, kind: PK.Fire, n: 260 });
      this.particles.emit({ x: f.x, y: f.y, spread: r * 9, life: 0.9, size: 1.4, kind: PK.Spark, color: "#fff3c4", n: 60 });
      this.particles.emit({ x: f.x, y: f.y, spread: r * 3, life: 1.6, size: 4, kind: PK.Smoke, n: 30 });
      this.flashes.push({ x: f.x, y: f.y, r: r * 4, age: 0, life: 0.55 });
      const near = this.near(f.x, f.y);
      this.shake = Math.max(this.shake, 0.5 * near + 0.1);
      this.sfx.boom(Math.max(0.15, near));
      return;
    }
    // własne wiertło i płomień rysujemy od razu u siebie (bez czekania na serwer)
    if (mine) return;
    const near = this.near(f.x, f.y);
    if (f.k === "flame") {
      const ox = f.ox ?? f.x, oy = f.oy ?? f.y;
      const dx = f.x - ox, dy = f.y - oy, len = Math.hypot(dx, dy) || 1;
      for (let k = 0; k < 10; k++) {
        const t = k / 10;
        this.particles.emit({ x: ox + dx * t, y: oy + dy * t, vx: (dx / len) * 160, vy: (dy / len) * 160, spread: 40, life: 0.45, size: 2.2, kind: PK.Fire, n: 2 });
      }
      this.flashes.push({ x: f.x, y: f.y, r: 70, age: 0, life: 0.15 });
      this.sfx.flame(near);
    } else if (f.k === "drill") {
      this.particles.emit({ x: f.x, y: f.y, spread: 90, life: 0.3, size: 1.2, kind: PK.Spark, color: "#ffd38a", n: 5 });
      this.sfx.drill(near);
    }
  }

  // ---------- klatka ----------

  /**
   * Celowanie i kopanie. `controls` = gracz może sterować (nie czat, nie menu, nie śmierć).
   */
  update(dt: number, me: MinerBody, others: OtherMiner[], cam: Camera2D, W: number, H: number, controls: boolean) {
    this.time += dt;
    this.me = me;
    this.others = others;
    this.cam = cam;
    this.W = W;
    this.H = H;
    this.shake = Math.max(0, this.shake - dt * 1.6);
    if (!this.active) return;
    const tool = this.cfg.tools[this.tool];
    const g = this.grid;
    // skąd celujemy: mysz, joystick celowania, prawa gałka pada
    const pad = this.p.input.pad;
    let firing = false;
    if (this.stick.active) {
      const range = (tool?.range ?? 3) * (g?.cell ?? 8);
      this.aim.x = me.cx + this.stick.x * range;
      this.aim.y = me.cy + this.stick.y * range;
      firing = true;
    } else if (pad.connected && Math.hypot(pad.rx, pad.ry) > 0.3) {
      const range = (tool?.range ?? 3) * (g?.cell ?? 8);
      const l = Math.hypot(pad.rx, pad.ry);
      this.aim.x = me.cx + (pad.rx / l) * range;
      this.aim.y = me.cy + (pad.ry / l) * range;
      firing = pad.rt > 0.3 || l > 0.75;
    } else if (this.mouse.inside) {
      this.aim.x = (this.mouse.x - W / 2) / cam.scale + cam.x;
      this.aim.y = (this.mouse.y - H / 2) / cam.scale + cam.y;
      firing = this.mouse.down;
    } else {
      this.aim.x = me.cx + (me.flip ? -40 : 40);
      this.aim.y = me.cy;
    }
    if (pad.connected) {
      if (pad.pressed.rb) this.cycleTool(1);
      if (pad.pressed.lb) this.cycleTool(-1);
      if (pad.pressed.y) this.shop ? this.closeShop() : this.openShop("up");
    }
    if (this.shop) firing = false;
    this.aim.firing = firing && controls && !!tool && !!this.state?.tools.includes(tool.id);
    // płomień leci ciągle, wiertło i bomba w tempie narzędzia
    this.flameOn = this.aim.firing && tool?.kind === "flame";
    if (this.aim.firing && tool) {
      this.fireTimer -= dt;
      if (this.fireTimer <= 0) {
        this.fireTimer = 1 / tool.rate;
        this.p.conn.send("dig", { t: this.tool, x: Math.round(this.aim.x * 10) / 10, y: Math.round(this.aim.y * 10) / 10 });
        this.localDig(tool);
      }
    } else this.fireTimer = Math.min(this.fireTimer, 0);
    if (this.flameOn) this.flameStream(dt);
    // plecak: płomień z dyszy i syk
    if (this.jet.flying) this.jetFlame(me.cx + (me.flip ? 4 : -4), me.cy + 4);
    for (const o of others) if (o.flying) this.jetFlame(o.cx + (o.flip ? 4 : -4), o.cy + 4);
    this.sfx.jet(this.jet.flying && controls);
    // paliwo na pasku (co klatkę, bez serwera)
    if (this.els.fuel) {
      this.els.fuel.style.width = `${(this.jet.fuel / Math.max(0.1, this.jet.maxFuel)) * 100}%`;
      this.els.fuel.parentElement!.classList.toggle("low", this.jet.fuel < this.jet.maxFuel * 0.25);
      this.els.fuelT.textContent = `🚀 Paliwo ${this.jet.fuel.toFixed(1)} s`;
    }
    if (g) {
      const meters = Math.max(0, Math.round(((me.feetY - g.y) / g.cell) * this.cfg.metersPerCell));
      if (this.els.depth.textContent !== `${meters} m`) {
        this.els.depth.textContent = `${meters} m`;
        this.depthM = meters;
        if (this.state && meters > this.state.best) this.els.best.textContent = ` · rekord ${meters} m`;
      }
    }
    this.particles.update(dt);
    for (const f of this.floats) (f.age += dt), (f.y -= 14 * dt);
    this.floats = this.floats.filter((f) => f.age < 1.6);
    for (const f of this.flashes) f.age += dt;
    this.flashes = this.flashes.filter((f) => f.age < f.life);
    this.bombs = this.bombs.filter((b) => this.time < b.boomAt + 0.5);
  }

  /** przesunięcie kamery przy wybuchu */
  shakeOffset(): { x: number; y: number } {
    if (this.shake <= 0) return { x: 0, y: 0 };
    const k = this.shake * this.shake * 10;
    return { x: (Math.random() - 0.5) * k, y: (Math.random() - 0.5) * k };
  }

  private dir() {
    const dx = this.aim.x - this.me.cx, dy = this.aim.y - this.me.cy;
    const l = Math.hypot(dx, dy) || 1;
    return { dx: dx / l, dy: dy / l, len: l };
  }

  /** gdzie trafi narzędzie (ten sam promień co na serwerze) */
  private hitPoint(tool: DigTool2D) {
    const g = this.grid;
    const { dx, dy } = this.dir();
    const range = tool.range * (g?.cell ?? 8) + (g?.cell ?? 8);
    const hit = g?.raycast(this.me.cx, this.me.cy, dx, dy, range) ?? null;
    return { hit, x: hit ? hit.x : this.me.cx + dx * range, y: hit ? hit.y : this.me.cy + dy * range, dx, dy };
  }

  private localDig(tool: DigTool2D) {
    const g = this.grid;
    if (tool.kind === "bomb") return;
    const hp = this.hitPoint(tool);
    if (tool.kind === "drill") {
      const mat = hp.hit && g ? g.matDef(g.at(hp.hit.c, hp.hit.r)) : undefined;
      if (hp.hit) {
        this.particles.emit({ x: hp.x, y: hp.y, vx: -hp.dx * 60, vy: -hp.dy * 60, spread: 80, life: 0.35, size: 1.3, kind: PK.Spark, color: Math.random() < 0.5 ? "#ffd38a" : "#e8fbff", n: 6 });
        this.particles.emit({ x: hp.x, y: hp.y, vx: -hp.dx * 50, vy: -hp.dy * 50 - 30, spread: 50, life: 0.5, size: 1.4, kind: PK.Debris, color: mat?.color, n: 3 });
        this.sfx.drill();
      }
      // promień lancy plazmowej
      if (tool.range > 8) this.flashes.push({ x: hp.x, y: hp.y, r: 50, age: 0, life: 0.12 });
    } else if (tool.kind === "flame") {
      this.sfx.flame();
      if (hp.hit) this.particles.emit({ x: hp.x, y: hp.y, spread: 60, life: 0.6, size: 1.1, kind: PK.Spark, color: "#bff6ff", n: 3 });
    }
  }

  /** ciągły strumień ognia z dyszy do miejsca trafienia (wygląda jak w prawdziwym miotaczu) */
  private flameStream(dt: number) {
    const tool = this.cfg.tools[this.tool];
    const hp = this.hitPoint(tool);
    const nx = this.me.cx + hp.dx * 6, ny = this.me.cy + hp.dy * 6;
    const dist = Math.hypot(hp.x - nx, hp.y - ny);
    const speed = Math.max(120, dist / 0.35);
    const n = Math.max(1, Math.round(dt * 600));
    this.particles.emit({ x: nx, y: ny, vx: hp.dx * speed, vy: hp.dy * speed, spread: speed * 0.25, life: 0.55, size: 2.6, kind: PK.Fire, n });
    // kula ognia tam, gdzie płomień topi skałę
    if (hp.hit) this.particles.emit({ x: hp.x, y: hp.y, vx: hp.dx * 30, vy: hp.dy * 30, spread: 70, life: 0.7, size: 3.4, kind: PK.Fire, n });
    if (Math.random() < dt * 30) this.particles.emit({ x: hp.x, y: hp.y, vx: -hp.dx * 30, vy: -60, spread: 40, life: 1.1, size: 2.5, kind: PK.Smoke, n: 1 });
  }

  private jetFlame(x: number, y: number) {
    this.particles.emit({ x, y, vx: 0, vy: 120, spread: 25, life: 0.22, size: 1.5, kind: PK.Fire, n: 2 });
    if (Math.random() < 0.15) this.particles.emit({ x, y: y + 4, vx: 0, vy: 30, spread: 15, life: 0.8, size: 2, kind: PK.Smoke, n: 1 });
  }

  // ---------- rysowanie ----------

  /** ustawienia rysowania poziomu: ciemność wg głębokości, światła, efekty po ciemności */
  drawOpts(): DrawOpts2D {
    if (!this.active) return {};
    const g = this.grid!;
    const depth = (this.me.feetY - g.y) / g.cell;
    // im głębiej, tym ciemniej (ale skała zawsze trochę widoczna - jak w kopalni z lampą)
    const k = Math.max(0, Math.min(1, depth / 70));
    const lerp = (a: number, b: number) => Math.round(a + (b - a) * k);
    const ambient = `rgb(${lerp(150, 44)},${lerp(160, 46)},${lerp(205, 74)})`;
    const lights: Light2D[] = [
      { x: this.me.cx + (this.me.flip ? -6 : 6), y: this.me.cy - 6, radius: 175, color: "#fff1da" },
      { x: this.me.cx, y: this.me.cy, radius: 340, color: "#4a4562" },
    ];
    for (const o of this.others) lights.push({ x: o.cx, y: o.cy - 6, radius: 95, color: "#d9d2ff" });
    if (this.baseLight) lights.push({ x: this.baseLight.x, y: this.baseLight.y, radius: 260, color: "#ffcf8a" });
    if (this.flameOn) {
      const hp = this.hitPoint(this.cfg.tools[this.tool]);
      lights.push({ x: hp.x, y: hp.y, radius: 150, color: "#ff8a2a" }, { x: this.me.cx, y: this.me.cy, radius: 90, color: "#ff9a3a" });
    }
    for (const f of this.flashes) {
      const a = 1 - f.age / f.life;
      lights.push({ x: f.x, y: f.y, radius: f.r * (0.6 + a * 0.6), color: `rgba(255,${Math.round(170 + 60 * a)},${Math.round(90 * a)},${a})` });
    }
    for (const b of this.bombs) {
      const blink = Math.sin(this.time * (b.boomAt - this.time < 0.5 ? 40 : 16)) > 0;
      if (blink) lights.push({ x: b.x, y: b.y, radius: 40, color: "#ff3030" });
    }
    return { ambient, lights, before: (ctx) => this.drawUnder(ctx), after: (ctx) => this.drawAfter(ctx) };
  }

  /** przed ciemnością: okruchy, dym, bomby */
  drawUnder(ctx: CanvasRenderingContext2D) {
    if (!this.active) return;
    const cam = this.cam, W = this.W, H = this.H;
    this.particles.draw(ctx, W, H, cam, "solid");
    for (const b of this.bombs) {
      const x = (b.x - cam.x) * cam.scale + W / 2, y = (b.y - cam.y) * cam.scale + H / 2;
      const r = 3.5 * cam.scale;
      ctx.fillStyle = "#1b1b22";
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ff3b3b";
      if (Math.sin(this.time * 16) > 0) ctx.fillRect(Math.round(x - cam.scale), Math.round(y - cam.scale), Math.ceil(cam.scale * 2), Math.ceil(cam.scale * 2));
    }
  }

  private drawAfter(ctx: CanvasRenderingContext2D) {
    const cam = this.cam, W = this.W, H = this.H;
    this.particles.draw(ctx, W, H, cam, "glow");
    // celownik i zasięg narzędzia
    const tool = this.cfg.tools[this.tool];
    if (tool && this.state?.tools.includes(tool.id) && (this.mouse.inside || this.stick.active || this.aim.firing)) {
      const hp = this.hitPoint(tool);
      const x = (hp.x - cam.x) * cam.scale + W / 2, y = (hp.y - cam.y) * cam.scale + H / 2;
      const s = Math.max(4, 3 * cam.scale);
      ctx.save();
      ctx.strokeStyle = hp.hit ? "rgba(255,240,200,.85)" : "rgba(255,255,255,.35)";
      ctx.lineWidth = Math.max(1, cam.scale * 0.6);
      ctx.strokeRect(Math.round(x - s), Math.round(y - s), Math.round(s * 2), Math.round(s * 2));
      ctx.restore();
    }
    // napisy "+1 Złoto" nad graczem
    if (this.floats.length) {
      ctx.save();
      ctx.font = `bold ${Math.max(11, Math.round(6 * cam.scale))}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      for (const f of this.floats) {
        if (f.age < 0) continue;
        const x = (f.x - cam.x) * cam.scale + W / 2, y = (f.y - cam.y) * cam.scale + H / 2;
        ctx.globalAlpha = Math.min(1, 2 * (1.6 - f.age));
        ctx.lineWidth = 3;
        ctx.strokeStyle = "rgba(0,0,0,.7)";
        ctx.strokeText(f.text, x, y);
        ctx.fillStyle = f.color;
        ctx.fillText(f.text, x, y);
      }
      ctx.restore();
    }
    // winieta: ciemne brzegi ekranu
    if (!this.vignette || this.vignette.w !== W || this.vignette.h !== H) {
      const c = document.createElement("canvas");
      c.width = W;
      c.height = H;
      const v = c.getContext("2d")!;
      const g = v.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) * 0.6);
      g.addColorStop(0, "rgba(0,0,0,0)");
      g.addColorStop(1, "rgba(0,0,0,.78)");
      v.fillStyle = g;
      v.fillRect(0, 0, W, H);
      this.vignette = { w: W, h: H, c };
    }
    ctx.drawImage(this.vignette.c, 0, 0);
  }

  /** testy automatyczne */
  debug() {
    return { gd: this.gdStats, state: this.state, tool: this.tool, particles: this.particles.count, fuel: this.jet.fuel, aim: { ...this.aim }, bombs: this.bombs.length, top: this.top };
  }

  dispose() {
    this.cleanup.forEach((f) => f());
    this.sfx.dispose();
    this.hud.remove();
    this.toolbar.remove();
    this.closeShop();
  }
}
