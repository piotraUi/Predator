// WIELKA WALKA (rzadka akcja z panelu admina): boty GutoKid i ??? wchodzą RAZEM do jednej gry, latają, gadają i śmieją się,
// rzucają mołotowami w różne miejsca mapy, ??? otwiera w świecie gry panel (klocek z napisem - widzą go wszyscy), klika,
// zamyka go i z nieba lecą kamienie. Potem wchodzi Predator (serwer zaprasza wtedy moderatorów - onInvite), są pojedynki
// w powietrzu, chwyt moderatora (przygniecenie do podłogi + szybkie klikanie, żeby się uwolnić), kulminacja i finał:
// Ban Hammer, znikanie od stóp do głowy, "(nazwa) opuścił grę", Predator patrzy na graczy, macha i wychodzi.
//
// KONIEC ŚWIATA (shared/sim/worldRuin.ts): walka eskaluje etapami - ogień z mołotowów (rozchodzi się), deszcz meteorytów,
// piekielne niebo, pękająca ziemia z lawą, walące się budynki, pioruny, drugi panel ??? "KONIEC ŚWIATA", podłogi
// rozpadające się w otchłań i pękające niebo; gracze mogą zginąć (i normalnie się odradzają). Po Ban Hammerze świat
// odbudowuje się na oczach graczy. Długość (minuty) i siłę (1-3) ustawia administrator.
//
// BEZPIECZEŃSTWO: zniszczenia są chwilowe - WorldRuin pamięta oryginał każdego zmienionego klocka, a gruz / lawa /
// kratery to tymczasowe klocki "@ruin-…". Sprzątanie (cleanup - zawsze: koniec, przerwanie, limit czasu) przywraca
// świat, niebo i zdrowie graczy; do zapisanej gry nic nie trafia. Bez krwi (klockowy styl). Gracze giną tylko przy
// sile >= 2, nigdy na bezpiecznej wyspie wokół spawnu; moderatorzy w walce i boty nie giną. Nikt nie jest wyrzucany.
// Moderator-gracz bierze udział tylko po kliknięciu "Dołącz" (serwer) - ma Ban Hammer (lewy przycisk), kopnięcie
// (prawy) i latanie; jego ciosy trafiają tylko boty. Chwyt trwa najwyżej PIN_SECS sekund i zawsze kończy się uwolnieniem.
import type { Avatar } from "../types.ts";
import { animeId, BAN_HAMMER, MOLOTOV } from "../animePack.ts";
import type { RuinPower } from "../ruin.ts";
import type { GameSim } from "./gameSim.ts";
import { Choreo, CLASH_GAP, type V3 } from "./choreo.ts";
import { HAMMER_REACH, TRAIL } from "./animeDuel.ts";
import { WorldRuin } from "./worldRuin.ts";

export interface BotInfo { sid: string; userId: number; username: string; avatar: Avatar }

export interface BattleOptions {
  predator: BotInfo;
  guto: BotInfo;
  unknown: BotInfo;
  seed?: number;
  /** jak długo ma trwać cała walka (minuty, BATTLE_MINUTES) - dłuższa = dłuższy etap piekła */
  minutes?: number;
  /** siła: 1 = pokaz bez obrażeń, 2 = wielka (domyślnie), 3 = apokalipsa */
  power?: RuinPower;
  /** Predator wszedł do gry: serwer zaprasza moderatorów (najwyżej 3, tylko online, dobrowolnie) */
  onInvite?(): void;
  /** bot opuścił grę */
  onLeave?(sid: string): void;
  /** koniec i posprzątane (także po przerwaniu) */
  onEnd?(): void;
}

/** długość walki w minutach: domyślna i granice (panel admina) */
export const BATTLE_MINUTES = { def: 3.5, min: 2, max: 8 } as const;
/** twarda granica (s): po tylu sekundach walka zawsze się kończy i wszystko wraca (zwykły limit = długość + 30 s) */
export const MAX_SECS = 600;
/** przytrzymanie: najwyżej tyle sekund, potem gracz i tak jest wolny */
export const PIN_SECS = 5;
/** tyle kliknięć uwalnia od razu */
export const PIN_CLICKS = 14;
/** najwięcej moderatorów w walce */
export const MAX_MODS = 3;
/** zasięg ciosów moderatora */
export const MOD_REACH = { hammer: 8.5, kick: 6 } as const;
/** efekty nie lądują bliżej niż tyle od prawdziwego gracza */
const SAFE_DIST = 8;

/** czat botów: krótko, wesoło, w ich stylu; bez danych osobowych, bez przemocy wobec graczy */
export const BATTLE_LINES = {
  guto: {
    enter: ["siema wszystkim xd", "elo elo, kto tu rządzi? 😎"],
    toUnknown: ["??? patrz ile ludzi 😆", "??? dawaj, robimy show xd"],
    throw: ["łap! 🔥 xd", "ups, wypadło mi 😂", "ognisko gratis xd"],
    laugh: ["HAHAHA 😂", "xddd", "hahaha zobacz to 😂"],
    panel: ["co tam masz? xd", "o nie, znowu ten panel 😂"],
    rocks: ["meteoryty z nieba 😂😂", "HAHA deszcz meteorytów xd"],
    predator: ["o nie, admin xd", "serio? Predator? 😳"],
    grab: ["mam cię! 😆", "nie uciekniesz xd"],
    thrown: ["ej!! 😵", "ałaa xd"],
    hit: ["ała xd", "ej to bolało (nie bolało) xd", "hej!"],
    climax: ["??? RAZEM! 🔥", "teraz na serio xd"],
    hammer: ["nie nie nie, tylko nie młot 😳", "to jest nielegalne xd"],
    fading: ["eee… moje nogi 😳", "czemu ja znikam xd"],
    bye: ["gg… jeszcze wrócę 😤", "dobra, wygraliście… tym razem"],
    hell: ["??? co ty zrobiłeś xd", "NIEBO JEST CZERWONE 😂", "ej to już przesada xd 🔥"],
    rift: ["niebo pęka!! 😱", "o nie, mapa spada xd", "trzymajcie się czegoś 😂"],
  },
  unknown: {
    enter: ["...", "hej."],
    toGuto: ["hehe.", "tak."],
    throw: ["...", "hehe."],
    laugh: ["hehehe.", "heh."],
    panel: ["czekajcie.", "mam coś lepszego."],
    panelClose: ["gotowe.", "patrzcie w górę."],
    rocks: ["hehehe.", "ładnie."],
    predator: ["...", "znowu ty."],
    grab: ["mam cię.", "zostań."],
    thrown: ["...", "hm."],
    hit: ["...", "hm."],
    climax: ["razem.", "teraz."],
    hammer: ["…", "to nic nie da"],
    fading: ["co…", "to jeszcze nie koniec"],
    bye: ["...wrócę.", "do zobaczenia."],
    hell: ["koniec świata.", "patrzcie w niebo."],
    rift: ["hehehe.", "wszystko spada."],
  },
  predator: {
    enter: ["dobra, wy dwaj. dość tego 😤", "co tu się dzieje? 😤"],
    mods: ["moderatorzy, pomożecie? 🛡", "wołam moderatorów 🛡"],
    welcome: ["{v}, dzięki, że jesteś! łap młot 🔨", "{v} wchodzi do walki! 🛡"],
    ready: ["uwaga, lecę! ⚡", "gotowi?"],
    hammer: ["koniec zabawy. BAN HAMMER 🔨", "czas na BAN HAMMER 🔨"],
    outro: ["gg wszystkim! 👋 to był tylko pokaz, grajcie dalej", "dzięki za oglądanie! miłej gry 😄"],
    outroMods: ["gg! dzięki moderatorom za pomoc 🛡 miłej gry!"],
    hell: ["??? wyłącz to natychmiast 😤", "uciekajcie na spawn! tam jest bezpiecznie 🛡"],
    rebuild: ["naprawiam świat ✨", "wszystko wraca na miejsce ✨"],
  },
};

type Kind = "guto" | "unknown";

export class BigBattle extends Choreo {
  phase = "start";
  /** moderatorzy-gracze w walce (sid) */
  readonly mods = new Set<string>();
  /** przytrzymanie moderatora przez bota */
  pin: { mod: string; bot: string; clicks: number; need: number; until: number; lastClick: number } | null = null;
  private center: V3 = [0, 0, 0];
  private ground = 0;
  private alt = 10;
  private angle = 0;
  private readonly P: string;
  private readonly G: string;
  private readonly U: string;
  private panelId: string | null = null;
  private ending = false;
  private cleaned = false;
  private lastModHit = new Map<string, number>();
  private lastHitLine = 0;
  private lastPinEnd = -100;
  /** niszczenie świata (null = walki nie ma, np. pusta gra) */
  ruin: WorldRuin | null = null;
  /** limit czasu tej walki (s): długość planu + zapas, nie więcej niż MAX_SECS */
  maxSecs = MAX_SECS;
  readonly minutes: number;
  readonly power: RuinPower;

  constructor(sim: GameSim, private o: BattleOptions) {
    super(sim, o.seed);
    this.P = o.predator.sid;
    this.G = o.guto.sid;
    this.U = o.unknown.sid;
    const m = Number(o.minutes);
    this.minutes = Number.isFinite(m) ? Math.max(BATTLE_MINUTES.min, Math.min(BATTLE_MINUTES.max, m)) : BATTLE_MINUTES.def;
    this.power = o.power === 1 || o.power === 3 ? o.power : 2;
    this.plan();
    if (this.done) return;
    this.maxSecs = Math.min(MAX_SECS, this.length + 30);
    this.ruin = new WorldRuin(sim, { power: this.power, seed: (o.seed ?? 1) * 7919 + 13, center: [this.center[0], this.ground, this.center[2]] });
  }

  /** etap zniszczenia świata: niebo, żar, drgania i jak często coś spada (doom 0..1) */
  private doom(doom: number, sky: Parameters<WorldRuin["setSky"]>[0]) {
    if (!this.ruin) return;
    this.ruin.doom = doom;
    this.ruin.setSky(sky);
  }

  private kind(sid: string): Kind {
    return sid === this.U ? "unknown" : "guto";
  }

  private name(sid: string) {
    return this.sim.players.get(sid)?.username ?? "";
  }

  private around(angle: number, r: number, dy = 0): V3 {
    return [this.center[0] + Math.cos(angle) * r, this.center[1] + dy, this.center[2] + Math.sin(angle) * r];
  }

  private humans() {
    return [...this.sim.players.values()].filter((p) => !p.actor);
  }

  private line(sid: string, key: keyof (typeof BATTLE_LINES)["guto"] & keyof (typeof BATTLE_LINES)["unknown"]) {
    this.say(sid, this.pick(BATTLE_LINES[this.kind(sid)][key]));
  }

  private trail(sid: string, on: boolean) {
    const c = sid === this.P ? TRAIL.predator : TRAIL[this.kind(sid)];
    if (this.alive(sid) || !on) this.fx({ k: "trail", sid, on, c });
  }

  /** bot wchodzi do gry (albo przejmujemy go, gdy już w niej jest) i staje stopami na powierzchni */
  private enter(b: BotInfo, at: V3) {
    const had = this.sim.players.get(b.sid);
    if (!had?.actor) {
      if (had) return false;
      if (!this.sim.actorJoin(b.sid, { userId: b.userId, username: b.username, avatar: b.avatar, isOwner: false, admin: false, owned: [] })) return false;
    }
    this.addMover(b.sid, null);
    this.place(b.sid, at[0], at[1], at[2]);
    this.events.push("join:" + b.username);
    return true;
  }

  /** losowe miejsce na mapie na efekt: na powierzchni, z dala od prawdziwych graczy (null = nie ma takiego) */
  private spot(minR = 6, maxR = 26): V3 | null {
    for (let i = 0; i < 16; i++) {
      const a = this.rand() * Math.PI * 2, r = minR + this.rand() * (maxR - minR);
      const x = this.center[0] + Math.cos(a) * r, z = this.center[2] + Math.sin(a) * r;
      const y = this.sim.standHeight(x, z, this.ground);
      if (y === null || Math.abs(y - this.ground) > 25) continue;
      if (this.humans().some((h) => Math.hypot(h.x - x, h.z - z) < SAFE_DIST)) continue;
      // nie na bezpieczną wyspę przy spawnie
      if (this.ruin?.isSafe(x, z, 3)) continue;
      return [x, y, z];
    }
    return null;
  }

  /** małe dekoracje obok wybuchu odlatują (WorldRuin pamięta, gdzie stały - wracają w sprzątaniu) */
  private topple(x: number, z: number, n: number, r = 7) {
    if (!this.ruin) return;
    for (const id of this.sim.decorationsNear(x, z, r, n)) {
      const p = this.sim.partById(id);
      if (p && this.ruin.breakPart(p, [x, p.y - 1, z], 0.7)) this.events.push("topple");
    }
  }

  private face(sid: string, to: V3) {
    const m = this.movers.get(sid);
    const p = this.sim.players.get(sid);
    if (m && p) m.face = Math.atan2(-(to[0] - p.x), -(to[2] - p.z));
  }

  // ---------- plan ----------

  private plan() {
    const h = this.humans()[0];
    if (!h) {
      this.done = true;
      return;
    }
    // walka obok graczy (ok. 14 jednostek od pierwszego), nie na nich
    this.angle = this.rand() * Math.PI * 2;
    let cx = h.x + Math.cos(this.angle) * 14, cz = h.z + Math.sin(this.angle) * 14;
    let g = this.sim.standHeight(cx, cz, h.y);
    if (g === null) {
      cx = h.x + Math.cos(this.angle) * 8;
      cz = h.z + Math.sin(this.angle) * 8;
      g = this.sim.standHeight(cx, cz, h.y) ?? h.y;
    }
    this.ground = g;
    this.alt = Math.max(6, Math.min(14, this.sim.clearanceAbove(cx, g, cz, 30) - 4));
    this.center = [cx, g + this.alt, cz];
    let T = this.planWarmup();
    T = this.planPanel(T);
    T = this.planPredator(T);
    T = this.planDuels(T);
    // etap piekła wypełnia resztę zadanej długości (stałe etapy razem trwają ok. 115 s)
    T = this.planHell(T, Math.max(24, this.minutes * 60 - T - 33));
    T = this.planClimax(T);
    T = this.planFinale(T);
    this.planOutro(T);
  }

  /** 1) wejście obu botów, rozmowa, start lotu i mołotowy w różne miejsca mapy */
  private planWarmup() {
    const { G, U } = this;
    const gp = this.around(this.angle + 0.6, 6, -this.alt), up = this.around(this.angle - 0.6, 6, -this.alt);
    this.at(0, () => {
      this.phase = "rozgrzewka";
      if (!this.enter(this.o.guto, gp)) return void this.stop();
      this.fx({ k: "banner", text: "⚡ WIELKA WALKA ⚡", secs: 3, c: "#ffd54f" });
      this.line(G, "enter");
      this.doom(0, { sky: 0.06, stage: "ogień" });
    });
    this.at(1.8, () => {
      if (!this.enter(this.o.unknown, up)) return void this.stop();
      this.face(U, this.pos(G));
      this.face(G, this.pos(U));
      this.line(U, "enter");
    });
    this.at(3.2, () => this.say(G, this.pick(BATTLE_LINES.guto.toUnknown)));
    this.at(4.4, () => {
      this.say(U, this.pick(BATTLE_LINES.unknown.toGuto));
      this.anim(U, "laugh");
    });
    this.at(5.4, () => {
      for (const s of [G, U]) {
        this.anim(s, "fly-start");
        this.trail(s, true);
        const [x, y, z] = this.pos(s);
        this.fx({ k: "wave", x, y: y + 0.2, z, c: TRAIL[this.kind(s)], r: 6 });
      }
      this.events.push("fly");
    });
    this.at(5.9, () => {
      this.go(G, this.around(this.angle + 0.5, 9, 1), 20, "fly", U);
      this.go(U, this.around(this.angle + 0.5 + Math.PI, 9, 2), 20, "fly", G);
    });
    // 6 mołotowów na zmianę, między rzutami krążą i się śmieją
    let T = 7.5;
    for (let i = 0; i < 6; i++) {
      const thrower = i % 2 === 0 ? G : U;
      const other = thrower === G ? U : G;
      this.throwMolotov(thrower, T);
      if (i % 2 === 1) this.at(T + 2.2, () => {
        this.line(other, "laugh");
        this.anim(other, i === 3 ? "point-laugh" : "laugh");
      });
      if (i === 0) this.at(T + 1.0, () => this.say(thrower, this.pick(BATTLE_LINES.guto.throw)));
      this.at(T + 2.6, () => {
        this.angle += 0.7;
        this.go(G, this.around(this.angle, 10, 1 + this.rand() * 2), 16, "fly", U);
        this.go(U, this.around(this.angle + Math.PI, 10, 2 + this.rand() * 2), 16, "fly", G);
      });
      T += 3.3;
    }
    return T + 0.5;
  }

  /** mołotow: butelka w dłoni, zamach, lot po łuku, wybuch; ogień zostaje, wypala mapę i sam się rozchodzi */
  private throwMolotov(sid: string, at: number) {
    this.at(at, () => {
      if (!this.alive(sid) || this.ending) return;
      const s = this.spot();
      if (!s) return;
      this.face(sid, s);
      this.sim.actorTool(sid, MOLOTOV.id);
      this.at(this.t + 0.35, () => this.anim(sid, "throw"));
      this.at(this.t + 0.65, () => {
        if (!this.alive(sid)) return;
        const [x, y, z] = this.pos(sid);
        this.sim.actorTool(sid, null);
        this.fx({ k: "throw", item: "molotov", from: [x, y + 4.6, z], to: s, secs: 1.1, h: 6 });
      });
      this.at(this.t + 1.75, () => {
        this.events.push("molotov");
        this.fx({ k: "boom", x: s[0], y: s[1] + 0.5, z: s[2] });
        this.fx({ k: "quake", x: s[0], z: s[2], r: 16, secs: 0.5 });
        this.ruin?.scorch(s[0], s[1], s[2], 4, 6);
        this.ruin?.ignite(s[0], s[1] + 0.1, s[2], 2.4, 20 + this.rand() * 10);
        this.topple(s[0], s[2], 2, 5);
      });
    });
  }

  /** meteoryt z nieba (krąg ostrzegawczy, lot, uderzenie: krater, ogień, rozbite klocki) */
  private rock(at: number) {
    this.at(at, () => {
      if (this.cleaned || !this.ruin) return;
      const s = this.spot(4, 34);
      if (!s || !this.ruin.meteor(s, 1.4, 3.2 + this.rand() * 1.6)) return;
      this.at(this.t + 1.4, () => {
        this.events.push("rock");
        this.topple(s[0], s[2], 2, 8);
      });
    });
  }

  /** 2) ??? otwiera panel w świecie gry, patrzy w niego, klika, zamyka - i lecą kamienie, oba boty się śmieją */
  private planPanel(T: number) {
    const { G, U } = this;
    const uSpot = this.around(this.angle - 1.2, 7, -this.alt);
    this.at(T, () => {
      this.phase = "panel";
      // ??? ląduje obok miejsca walki, GutoKid krąży nad nim
      this.go(U, [uSpot[0], this.surface(uSpot[0], uSpot[2], this.ground, this.ground), uSpot[2]], 14, "fly", null);
      this.go(G, this.around(this.angle - 1.2, 11, 3), 14, "fly", U);
      this.say(U, this.pick(BATTLE_LINES.unknown.panel));
    });
    this.at(T + 1.4, () => this.say(G, this.pick(BATTLE_LINES.guto.panel)));
    this.at(T + 2.6, () => {
      if (!this.alive(U)) return;
      const m = this.movers.get(U);
      if (m) m.anim = "idle";
      this.trail(U, false);
      this.openPanel("☄ METEORY");
    });
    this.at(T + 4.6, () => {
      this.anim(U, "panel-tap");
      this.panelText("??? PANEL\n☄ METEORY\n▶ URUCHAMIANIE…");
    });
    this.at(T + 5.8, () => this.panelText("??? PANEL\n☄ METEORY\n3"));
    this.at(T + 6.4, () => this.panelText("??? PANEL\n☄ METEORY\n2"));
    this.at(T + 7.0, () => this.panelText("??? PANEL\n☄ METEORY\n1"));
    this.at(T + 7.6, () => {
      this.anim(U, "panel-tap");
      this.closePanel();
      this.say(U, this.pick(BATTLE_LINES.unknown.panelClose));
    });
    // deszcz meteorytów - niebo zaczyna czerwienieć, w powietrzu żar
    const R = T + 8.4;
    this.at(R, () => {
      this.phase = "meteory";
      this.fx({ k: "banner", text: "☄ DESZCZ METEORYTÓW ☄", secs: 2.5, c: "#ff7043" });
      this.doom(0.15, { sky: 0.3, embers: 0.3, stage: "meteory" });
    });
    for (let i = 0; i < 10; i++) this.rock(R + i * 0.8 + this.rand() * 0.4);
    this.at(R + 2.0, () => {
      this.line(G, "rocks");
      this.anim(G, "laugh");
    });
    this.at(R + 3.4, () => {
      this.say(U, this.pick(BATTLE_LINES.unknown.laugh));
      this.anim(U, "laugh");
    });
    this.at(R + 5.0, () => {
      // ??? wraca w powietrze
      this.anim(U, "fly-start");
      this.trail(U, true);
      this.go(U, this.around(this.angle + Math.PI, 9, 2), 18, "fly", G);
      this.go(G, this.around(this.angle, 9, 1), 18, "fly", U);
    });
    return R + 8.5;
  }

  /** pływający panel 3D obok ??? (klocek z napisem - prawdziwy obiekt świata, widzą go wszyscy); front do graczy */
  private openPanel(title: string) {
    const u = this.sim.players.get(this.U);
    if (!u) return;
    // obok ??? (po jego prawej), na wysokości oczu
    const fx = -Math.sin(u.ry), fz = -Math.cos(u.ry);
    const rx = -fz, rz = fx;
    const px = u.x + rx * 2.8 + fx * 1.2, pz = u.z + rz * 2.8 + fz * 1.2, py = u.y + 4.2;
    const h = this.humans().sort((a, b) => Math.hypot(a.x - px, a.z - pz) - Math.hypot(b.x - px, b.z - pz))[0];
    const look = h ?? u;
    const ry = (Math.atan2(look.x - px, look.z - pz) * 180) / Math.PI;
    const id = "@battle-panel";
    if (this.sim.partById(id)) this.sim.removeTempPart(id);
    const ok = this.sim.addTempPart({
      id, name: "Panel ???", shape: "box", kind: "normal",
      x: px, y: py, z: pz, sx: 3.6, sy: 2.4, sz: 0.15, ry,
      color: "#12001f", material: "neon", transparency: 0.15, collide: false,
      gui: { face: "front", text: `??? PANEL\n${title}\n[ GOTOWE ]`, textColor: "#d1b3ff", textSize: 16, bg: "#12001f" },
      light: { color: "#b388ff", range: 10, brightness: 1.2 },
    });
    if (!ok) return;
    this.panelId = id;
    this.events.push("panel-open");
    this.fx({ k: "summon", sid: this.U, c: "#b388ff" });
    // ??? patrzy na panel
    this.face(this.U, [px, py, pz]);
    this.anim(this.U, "panel-look");
  }

  private panelText(text: string) {
    if (this.panelId) this.sim.updateTempPart(this.panelId, { gui: { face: "front", text, textColor: "#d1b3ff", textSize: 16, bg: "#12001f" } });
  }

  private closePanel() {
    if (!this.panelId) return;
    const p = this.sim.players.get(this.U);
    this.sim.removeTempPart(this.panelId);
    this.panelId = null;
    this.events.push("panel-close");
    if (p) this.fx({ k: "wave", x: p.x, y: p.y + 4, z: p.z, c: "#b388ff", r: 5 });
  }

  /** 3) wchodzi Predator - i woła moderatorów (zaproszenia wysyła serwer) */
  private planPredator(T: number) {
    const { P, G, U } = this;
    const pp = this.around(this.angle + Math.PI / 2, 12, -this.alt);
    this.at(T, () => {
      this.phase = "predator";
      const pr = this.o.predator;
      const had = this.sim.players.get(P);
      if (!had?.actor && !this.sim.actorJoin(P, { userId: pr.userId, username: pr.username, avatar: pr.avatar, isOwner: false, admin: false, owned: [] })) return void this.stop();
      this.addMover(P, G);
      this.place(P, pp[0], pp[1], pp[2]);
      this.events.push("predator");
      this.fx({ k: "banner", text: "🔨 PREDATOR 🔨", secs: 2.5, c: "#ffd54f" });
      this.fx({ k: "wave", x: pp[0], y: pp[1] + 0.3, z: pp[2], c: TRAIL.predator, r: 10 });
      this.say(P, this.pick(BATTLE_LINES.predator.enter));
      this.go(G, this.around(this.angle + Math.PI / 2, 9, 2), 14, "fly", P);
      this.go(U, this.around(this.angle + Math.PI / 2 + 0.8, 10, 3), 14, "fly", P);
      this.doom(0.2, { sky: 0.38, embers: 0.35, stage: "predator" });
    });
    this.at(T + 1.4, () => this.line(G, "predator"));
    this.at(T + 2.4, () => {
      this.say(P, this.pick(BATTLE_LINES.predator.mods));
      this.events.push("invite");
      this.o.onInvite?.();
    });
    this.at(T + 3.0, () => this.line(U, "predator"));
    this.at(T + 3.8, () => {
      this.anim(P, "pose-start");
      this.fx({ k: "wave", x: pp[0], y: pp[1] + 0.3, z: pp[2], c: "#ffffff", r: 8 });
    });
    this.at(T + 5.0, () => {
      this.anim(P, "fly-start");
      this.trail(P, true);
      this.go(P, this.around(this.angle, 9, 0), 22, "fly", G);
      this.go(G, this.around(this.angle + Math.PI, 9, 0), 22, "fly", P);
      this.go(U, this.around(this.angle + Math.PI / 2, 14, 4), 18, "fly", P);
      this.say(P, this.pick(BATTLE_LINES.predator.ready));
    });
    return T + 7.2;
  }

  /** wymiany ciosów Predatora z botem `v` (odstęp CLASH_GAP, dash z daleka) */
  private exchanges(v: string, T: number, n: number) {
    const P = this.P;
    for (let i = 0; i < n; i++) {
      const [att, def] = i % 2 === 0 ? [P, v] : [v, P];
      const t0 = T + i * 3.1;
      this.at(t0, () => {
        if (!this.alive(v) || this.ending) return;
        const dy = (this.rand() - 0.4) * 3;
        this.go(P, this.around(this.angle, CLASH_GAP / 2, dy), 55, "fly", v);
        this.go(v, this.around(this.angle + Math.PI, CLASH_GAP / 2, dy), 55, "fly", P);
        this.anim(P, "dash");
        this.anim(v, "dash");
        this.events.push("clash");
      });
      this.at(t0 + 0.45, () => {
        if (!this.alive(v)) return;
        this.anim(att, i % 3 === 2 ? "kick" : "combo");
        this.anim(def, "block");
        const pa = this.pos(P), pb = this.pos(v);
        const [x, y, z] = [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2 + 3, (pa[2] + pb[2]) / 2];
        this.fx({ k: "impact", x, y, z });
        this.fx({ k: "wave", x, y, z, c: "#ffffff", r: 5 });
      });
      this.at(t0 + 1.25, () => {
        if (!this.alive(v)) return;
        this.anim(P, "clash");
        this.anim(v, "clash");
      });
      this.at(t0 + 1.7, () => {
        if (!this.alive(v)) return;
        this.angle += (this.rand() < 0.5 ? -1 : 1) * (1.2 + this.rand() * 0.7);
        const dy = (this.rand() - 0.4) * 4;
        this.go(P, this.around(this.angle, 9, dy), 40, "fly", v);
        this.go(v, this.around(this.angle + Math.PI, 9, dy), 40, "fly", P);
        this.anim(def, "dodge");
        this.anim(att, "ready");
      });
      this.at(t0 + 2.5, () => {
        this.anim(P, "ready");
        this.anim(v, "ready");
      });
    }
    return T + n * 3.1;
  }

  /** 4) pojedynki w powietrzu; drugi bot w tym czasie przygniata moderatora (jeśli jest) albo rzuca mołotowem */
  private planDuels(T: number) {
    const { G, U } = this;
    this.at(T, () => {
      this.phase = "pojedynki";
      // ziemia zaczyna pękać, częściej spadają meteoryty
      this.doom(0.4, { sky: 0.55, embers: 0.55, rumble: 0.2, stage: "pęknięcia" });
    });
    // Predator - GutoKid, a ??? próbuje złapać moderatora
    let E = this.exchanges(G, T, 3);
    this.grabOrThrow(U, T + 1.0);
    // Predator - ???, a GutoKid łapie moderatora
    this.at(E, () => {
      this.angle += Math.PI / 3;
      this.go(this.P, this.around(this.angle, 9, 0), 22, "fly", U);
      this.go(U, this.around(this.angle + Math.PI, 9, 0), 22, "fly", this.P);
      this.go(G, this.around(this.angle + Math.PI / 2, 14, 4), 18, "fly", this.P);
    });
    E = this.exchanges(U, E + 1.6, 3);
    this.grabOrThrow(G, E - 8.4);
    // jeszcze jedna wymiana z GutoKidem
    this.at(E, () => {
      this.angle += Math.PI / 3;
      this.go(this.P, this.around(this.angle, 9, 0), 22, "fly", G);
      this.go(G, this.around(this.angle + Math.PI, 9, 0), 22, "fly", this.P);
    });
    return this.exchanges(G, E + 1.4, 2) + 0.4;
  }

  /**
   * 5) KONIEC ŚWIATA (trwa `secs`): ??? jeszcze raz otwiera panel, niebo robi się piekielne, ziemia pęka, budynki się walą,
   * pioruny, podłogi rozpadają się w otchłań, a w połowie pęka niebo. Walka w powietrzu trwa dalej (wymiany, chwyty, mołotowy).
   */
  private planHell(T: number, secs: number) {
    const { P, G, U } = this;
    this.at(T, () => {
      this.phase = "koniec świata";
      this.angle += Math.PI / 2;
      this.go(U, this.around(this.angle, 8, 1), 18, "fly", null);
      this.go(G, this.around(this.angle + 0.9, 11, 3), 18, "fly", U);
      this.go(P, this.around(this.angle + Math.PI, 12, 2), 18, "fly", U);
      this.say(U, this.pick(BATTLE_LINES.unknown.panel));
    });
    this.at(T + 1.6, () => {
      if (!this.alive(U)) return;
      const m = this.movers.get(U);
      if (m) m.anim = "idle";
      this.openPanel("☠ KONIEC ŚWIATA");
    });
    this.at(T + 2.6, () => this.say(P, this.pick(BATTLE_LINES.predator.hell)));
    this.at(T + 3.4, () => {
      this.anim(U, "panel-tap");
      this.panelText("??? PANEL\n☠ KONIEC ŚWIATA\n3");
    });
    this.at(T + 4.2, () => this.panelText("??? PANEL\n☠ KONIEC ŚWIATA\n2"));
    this.at(T + 5.0, () => this.panelText("??? PANEL\n☠ KONIEC ŚWIATA\n1"));
    this.at(T + 5.8, () => {
      this.anim(U, "panel-tap");
      this.closePanel();
      this.line(U, "hell");
      this.events.push("hell");
      this.fx({ k: "banner", text: "🔥 KONIEC ŚWIATA 🔥", secs: 3.5, c: "#ff3d00" });
      this.doom(0.7, { sky: 1, embers: 0.9, rumble: 0.45, rift: 0.15, stage: "piekło" });
      this.ruin?.shock(this.center[0], this.center[2], 70);
    });
    this.at(T + 7.0, () => {
      this.line(G, "hell");
      this.anim(G, "laugh");
      this.anim(U, "fly-start");
      this.trail(U, true);
    });
    // niebo pęka w połowie, potem coraz bardziej
    this.at(T + secs * 0.5, () => {
      this.events.push("rift");
      this.fx({ k: "banner", text: "⚠ NIEBO PĘKA ⚠", secs: 2.5, c: "#ffb347" });
      this.doom(0.85, { rift: 0.5, rumble: 0.6, stage: "rozpad" });
      this.line(G, "rift");
    });
    this.at(T + secs * 0.5 + 1.5, () => this.line(U, "rift"));
    this.at(T + secs * 0.8, () => this.doom(0.9, { rift: 0.7 }));
    // walka w powietrzu przez cały etap: na zmianę z GutoKidem i z ???, drugi bot psoci (chwyt albo mołotow)
    let E = T + 8.5;
    let k = 0;
    while (E + 9 < T + secs) {
      const v = k % 2 === 0 ? G : U, other = v === G ? U : G;
      this.at(E, () => {
        this.angle += Math.PI / 3;
        this.go(P, this.around(this.angle, 9, 0), 22, "fly", v);
        this.go(v, this.around(this.angle + Math.PI, 9, 0), 22, "fly", P);
        this.go(other, this.around(this.angle + Math.PI / 2, 14, 4), 18, "fly", P);
      });
      const end = this.exchanges(v, E + 1.4, 2);
      if (k % 2 === 1) this.grabOrThrow(other, E + 2);
      else this.throwMolotov(other, E + 2.5);
      E = end + 0.6;
      k++;
    }
    return T + secs;
  }

  /** moderator w walce, którego teraz można złapać (nie trzymany, nie świeżo uwolniony) */
  private freeModerator(): string | null {
    if (this.pin || this.t - this.lastPinEnd < 3) return null;
    for (const sid of this.mods) if (this.alive(sid)) return sid;
    return null;
  }

  private grabOrThrow(bot: string, at: number) {
    this.at(at, () => {
      if (!this.alive(bot) || this.ending) return;
      const mod = this.freeModerator();
      if (!mod) {
        // bez moderatora: dalej psoci mołotowami
        this.throwMolotov(bot, this.t);
        this.throwMolotov(bot, this.t + 3.2);
        return;
      }
      const mp = this.pos(mod);
      this.line(bot, "grab");
      this.anim(bot, "dash");
      this.go(bot, [mp[0] + 4, mp[1] + 1, mp[2]], 45, "fly", mod);
      this.at(this.t + 0.9, () => {
        this.anim(bot, "grab");
        this.pinStart(bot, mod);
      });
    });
  }

  /** chwyt: bot przygniata moderatora do podłogi (moderator leży i nie może się ruszać, klika, żeby się uwolnić) */
  private pinStart(bot: string, mod: string) {
    if (!this.mods.has(mod) || !this.alive(mod) || !this.alive(bot) || this.pin || this.ending) return;
    const p = this.sim.players.get(mod)!;
    const gy = this.surface(p.x, p.z, p.y, this.ground);
    // gracz leży na plecach: ciało od stóp do tyłu; bot staje z boku, nad tułowiem
    const bx = Math.sin(p.ry), bz = Math.cos(p.ry);
    const sx = Math.cos(p.ry), sz = -Math.sin(p.ry);
    const torso: V3 = [p.x + bx * 2.6, gy, p.z + bz * 2.6];
    const at: V3 = [torso[0] + sx * 2.4, 0, torso[2] + sz * 2.4];
    at[1] = this.surface(at[0], at[2], gy, gy);
    this.go(bot, at, 30, "idle", null);
    this.face(bot, torso);
    this.anim(bot, "pin-down");
    this.trail(bot, false);
    this.sim.builtinAnim(mod, animeId("pinned"));
    this.pin = { mod, bot, clicks: 0, need: PIN_CLICKS, until: this.t + PIN_SECS, lastClick: -1 };
    this.sim.sendTo(mod, "pin", { on: true, by: this.name(bot), n: 0, need: PIN_CLICKS, secs: PIN_SECS, y: gy });
    this.fx({ k: "impact", x: torso[0], y: gy + 0.5, z: torso[2] });
    this.fx({ k: "wave", x: torso[0], y: gy + 0.2, z: torso[2], c: TRAIL[this.kind(bot)], r: 5 });
    this.events.push("pin:" + this.name(mod));
  }

  /** moderator klika, żeby się uwolnić; true = kliknięcie się liczy */
  mash(sid: string): boolean {
    const pin = this.pin;
    if (!pin || pin.mod !== sid || this.t - pin.lastClick < 0.05) return false;
    pin.lastClick = this.t;
    pin.clicks++;
    if (pin.clicks >= pin.need) this.unpin("klik");
    else this.sim.sendTo(sid, "pin", { on: true, by: this.name(pin.bot), n: pin.clicks, need: pin.need, secs: Math.max(0, pin.until - this.t) });
    return true;
  }

  /** koniec przytrzymania (kliknięcia, czas albo sprzątanie): gracz wolny, bot odrzucony */
  private unpin(why: "klik" | "czas" | "koniec") {
    const pin = this.pin;
    if (!pin) return;
    this.pin = null;
    this.lastPinEnd = this.t;
    if (this.alive(pin.mod)) {
      this.sim.sendTo(pin.mod, "pin", { on: false, freed: true, by: this.name(pin.bot) });
      this.sim.builtinAnim(pin.mod, null);
    }
    this.events.push(`freed:${this.name(pin.mod)}:${why}`);
    if (why === "koniec" || !this.alive(pin.bot)) return;
    const b = this.pos(pin.bot), m = this.pos(pin.mod);
    const dx = b[0] - m[0], dz = b[2] - m[2];
    const d = Math.hypot(dx, dz) || 1;
    this.anim(pin.bot, "thrown");
    this.go(pin.bot, [b[0] + (dx / d) * 9, b[1] + 4, b[2] + (dz / d) * 9], 35, "fly", pin.mod);
    this.fx({ k: "impact", x: b[0], y: b[1] + 2.5, z: b[2], big: true });
    this.fx({ k: "wave", x: m[0], y: m[1] + 0.5, z: m[2], c: "#80d8ff", r: 7 });
    this.line(pin.bot, "thrown");
    this.at(this.t + 1.0, () => {
      this.anim(pin.bot, "fly-start");
      this.trail(pin.bot, true);
    });
  }

  /** cios moderatora (lewy przycisk = młot, prawy = kopnięcie): trafia tylko boty, tylko wygląd. Zwraca trafionego bota albo null */
  modAttack(sid: string, kind: "hammer" | "kick"): string | null {
    if (!this.mods.has(sid) || this.done || this.pin?.mod === sid) return null;
    const p = this.sim.players.get(sid);
    if (!p) return null;
    if (this.t - (this.lastModHit.get(sid) ?? -9) < (kind === "hammer" ? 0.35 : 0.45)) return null;
    this.lastModHit.set(sid, this.t);
    this.sim.builtinAnim(sid, animeId(kind === "kick" ? "kick" : "hammer-swing"));
    const fx = -Math.sin(p.ry), fz = -Math.cos(p.ry);
    let best: string | null = null, bestD = Infinity;
    for (const b of [this.G, this.U]) {
      const q = this.sim.players.get(b);
      if (!q || this.pin?.bot === b) continue;
      const dx = q.x - p.x, dy = q.y - p.y, dz = q.z - p.z;
      const d = Math.hypot(dx, dy, dz);
      // przed sobą (albo tuż obok) i w zasięgu
      if (d > MOD_REACH[kind] || (d > 2 && (dx * fx + dz * fz) / Math.hypot(dx, dz || 1e-9) < 0.2)) continue;
      if (d < bestD) (best = b), (bestD = d);
    }
    if (!best) return null;
    const q = this.sim.players.get(best)!;
    this.anim(best, kind === "kick" ? "thrown" : "hit-react");
    const dx = q.x - p.x, dz = q.z - p.z;
    const d = Math.hypot(dx, dz) || 1;
    this.go(best, [q.x + (dx / d) * (kind === "kick" ? 7 : 4), q.y + (kind === "kick" ? 2 : 1), q.z + (dz / d) * (kind === "kick" ? 7 : 4)], 30, "fly", sid);
    this.fx({ k: "impact", x: q.x, y: q.y + 3, z: q.z, big: kind === "hammer" });
    this.fx({ k: "wave", x: q.x, y: q.y + 3, z: q.z, c: kind === "hammer" ? "#ff1744" : "#80d8ff", r: kind === "hammer" ? 6 : 4 });
    this.events.push(`modhit:${this.name(best)}:${kind}`);
    if (this.t - this.lastHitLine > 6) {
      this.lastHitLine = this.t;
      this.line(best, "hit");
    }
    return this.name(best);
  }

  /** 6) kulminacja: oba boty razem - niebo rozpada się, deszcz meteorytów i mołotowy, fala przez całą mapę; Predator wyciąga Ban Hammer */
  private planClimax(T: number) {
    const { P, G, U } = this;
    this.at(T, () => {
      this.phase = "kulminacja";
      this.events.push("climax");
      this.line(G, "climax");
      this.go(G, this.around(this.angle + 2.4, 12, 6), 18, "fly", P);
      this.go(U, this.around(this.angle - 2.4, 12, 6), 18, "fly", P);
      this.go(P, this.around(this.angle, 4, 0), 14, "fly", G);
      this.doom(1, { sky: 1, rift: 0.95, embers: 1, rumble: 0.8, stage: "rozpad nieba" });
    });
    this.at(T + 1.0, () => {
      this.say(U, this.pick(BATTLE_LINES.unknown.climax));
      this.fx({ k: "quake", x: this.center[0], z: this.center[2], r: 120, secs: 3, p: 2.5 });
      this.ruin?.shock(this.center[0], this.center[2], 85);
    });
    for (let i = 0; i < 8; i++) this.rock(T + 1.2 + i * 0.5);
    this.throwMolotov(G, T + 1.6);
    this.throwMolotov(U, T + 2.4);
    this.at(T + 4.6, () => {
      this.anim(G, "laugh");
      this.anim(U, "laugh");
      this.say(G, this.pick(BATTLE_LINES.guto.laugh));
    });
    // Ban Hammer
    this.at(T + 6.0, () => {
      this.go(P, this.around(this.angle, 11, 1), 25, "fly", U);
      this.anim(P, "hammer-draw");
      this.events.push("hammer");
    });
    this.at(T + 6.4, () => {
      this.sim.actorTool(P, BAN_HAMMER.id);
      this.fx({ k: "summon", sid: P, c: "#ff1744" });
    });
    this.at(T + 7.0, () => this.say(P, this.pick(BATTLE_LINES.predator.hammer)));
    this.at(T + 7.8, () => this.line(U, "hammer"));
    this.at(T + 8.6, () => this.line(G, "hammer"));
    return T + 9.4;
  }

  /** uderzenie Ban Hammerem w bota `v`: trafienie, upadek na powierzchnię, znikanie od stóp i wyjście z gry */
  private smash(v: string, T: number) {
    const P = this.P;
    const near = (): V3 => {
      const pv = this.pos(v), pp = this.pos(P);
      const dx = pp[0] - pv[0], dz = pp[2] - pv[2];
      const d = Math.hypot(dx, dz) || 1;
      return [pv[0] + (dx / d) * HAMMER_REACH, pv[1], pv[2] + (dz / d) * HAMMER_REACH];
    };
    this.at(T, () => {
      if (!this.alive(v)) return;
      this.go(P, near(), 50, "fly", v);
      this.go(v, this.pos(v), 0, "fly", P);
      this.anim(P, null);
      this.sim.actorTool(P, BAN_HAMMER.id, true);
    });
    this.at(T + 0.3, () => {
      this.anim(P, "hammer-smash");
      this.sim.actorAct(P, "swing");
    });
    this.at(T + 0.62, () => {
      if (!this.alive(v)) return;
      this.events.push("hit:" + this.name(v));
      const pv = this.pos(v), pp = this.pos(P);
      this.fx({ k: "impact", x: pv[0], y: pv[1] + 3, z: pv[2], big: true });
      this.fx({ k: "wave", x: pv[0], y: pv[1] + 3, z: pv[2], c: "#ff1744", r: 12 });
      this.anim(v, "hit-react");
      const dx = pv[0] - pp[0], dz = pv[2] - pp[2];
      const d = Math.hypot(dx, dz) || 1;
      this.go(v, [pv[0] + (dx / d) * 7, pv[1] - 2, pv[2] + (dz / d) * 7], 30, "fly", P);
    });
    this.at(T + 1.5, () => {
      if (!this.alive(v)) return;
      const pv = this.pos(v);
      this.go(v, [pv[0], this.surface(pv[0], pv[2], pv[1] - 2, this.ground), pv[2]], 7, "fly", P);
      this.trail(v, false);
    });
    const D = T + 3.2;
    this.at(D - 0.2, () => {
      const m = this.movers.get(v);
      if (m) m.anim = "idle";
    });
    this.at(D, () => this.anim(v, "look-hands"));
    this.at(D + 0.8, () => {
      if (!this.alive(v)) return;
      this.events.push("fade:" + this.name(v));
      this.fx({ k: "dissolve", sid: v, secs: 6 });
      this.line(v, "fading");
    });
    this.at(D + 3.4, () => this.anim(v, this.kind(v) === "unknown" ? "bow" : "salute"));
    this.at(D + 3.9, () => this.line(v, "bye"));
    this.at(D + 6.9, () => this.botLeaves(v));
    return D + 7.0;
  }

  private botLeaves(sid: string) {
    if (!this.alive(sid)) return;
    const name = this.name(sid);
    this.movers.delete(sid);
    if (this.pin?.bot === sid) this.unpin("koniec");
    this.trail(sid, false);
    this.sim.actorLeave(sid);
    this.o.onLeave?.(sid);
    this.events.push("left:" + name);
  }

  /** 7) finał: najpierw ???, chwilę później GutoKid; po drugim trafieniu świat się odbudowuje */
  private planFinale(T: number) {
    this.at(T, () => {
      this.phase = "finał";
      this.ending = true;
      if (this.pin) this.unpin("koniec");
      this.doom(0.6, { rumble: 0.5 });
    });
    // ??? trafiony: zagłada słabnie
    this.at(T + 0.7, () => this.doom(0.25, { rift: 0.6, embers: 0.6, rumble: 0.3, stage: "słabnie" }));
    this.at(T + 5.7, () => this.doom(0, { rumble: 0 }));
    // GutoKid trafiony: świat wraca na oczach graczy (klocki wylatują z otchłani na miejsca, niebo jaśnieje)
    this.at(T + 6.8, () => {
      this.events.push("rebuild");
      this.fx({ k: "banner", text: "✨ ŚWIAT WRACA ✨", secs: 3, c: "#80d8ff" });
      this.say(this.P, this.pick(BATTLE_LINES.predator.rebuild));
      this.ruin?.rebuild(5);
    });
    const afterU = this.smash(this.U, T);
    this.at(T + 4.0, () => {
      // GutoKid podlatuje bliżej - jego kolej
      if (!this.alive(this.G)) return;
      this.angle += Math.PI / 3;
      this.go(this.G, this.around(this.angle + Math.PI, 7, 0), 16, "fly", this.P);
      this.go(this.P, this.around(this.angle, 6, 1), 16, "fly", this.G);
    });
    const afterG = this.smash(this.G, T + 5.0);
    return Math.max(afterU, afterG);
  }

  /** Predator patrzy na graczy, macha i wychodzi */
  private planOutro(T: number) {
    const P = this.P;
    this.at(T, () => {
      this.phase = "koniec";
      this.trail(P, false);
      const h = this.humans()[0];
      const target: V3 = h ? [h.x + (this.center[0] - h.x) * 0.25, h.y + 4, h.z + (this.center[2] - h.z) * 0.25] : this.around(this.angle, 6, -this.alt + 4);
      if (h) {
        const dx = target[0] - h.x, dz = target[2] - h.z;
        const d = Math.hypot(dx, dz);
        if (d < 7) {
          const k = d > 0.1 ? 7 / d : 0;
          target[0] = h.x + (d > 0.1 ? dx * k : 7);
          target[2] = h.z + (d > 0.1 ? dz * k : 0);
        }
      }
      this.go(P, target, 14, "fly", h?.sid ?? null);
    });
    this.at(T + 0.6, () => this.say(P, this.pick(this.mods.size ? BATTLE_LINES.predator.outroMods : BATTLE_LINES.predator.outro)));
    this.at(T + 1.0, () => {
      this.anim(P, "wave");
      this.events.push("wave");
    });
    for (let i = 0; i < 3; i++)
      this.at(T + 1.4 + i * 0.9, () => {
        const list = this.humans();
        const m = this.movers.get(P);
        if (m && list.length) m.face = list[i % list.length].sid;
      });
    this.at(T + 4.2, () => {
      const [x, y, z] = this.pos(P);
      this.fx({ k: "wave", x, y: y + 2, z, c: TRAIL.predator, r: 6 });
      this.movers.delete(P);
      this.sim.actorLeave(P);
      this.o.onLeave?.(P);
      this.events.push("left:Predator");
    });
    this.at(T + 4.4, () => this.finish());
  }

  // ---------- moderatorzy ----------

  /** moderator dołączył do gry (po swoim kliknięciu "Dołącz"): Ban Hammer w ręce, latanie; false = za późno / komplet */
  addModerator(sid: string): boolean {
    if (this.done || this.ending || this.mods.has(sid) || this.mods.size >= MAX_MODS) return false;
    const p = this.sim.players.get(sid);
    if (!p || p.actor) return false;
    if (!this.sim.battleGear(sid, true, BAN_HAMMER.id)) return false;
    this.mods.add(sid);
    this.events.push("mod:" + p.username);
    this.at(this.t + 1.2, () => this.say(this.P, this.pick(BATTLE_LINES.predator.welcome), p.username));
    return true;
  }

  /** moderator wyszedł z gry */
  removeModerator(sid: string) {
    if (!this.mods.delete(sid)) return;
    if (this.pin?.mod === sid) this.unpin("koniec");
  }

  // ---------- krok, koniec, sprzątanie ----------

  protected tick(dt: number) {
    if (this.pin && (this.t >= this.pin.until || !this.alive(this.pin.mod) || !this.alive(this.pin.bot))) this.unpin(this.t >= this.pin.until ? "czas" : "koniec");
    // limit czasu: przerwanie z pełnym sprzątaniem
    if (this.t > this.maxSecs) return this.stop();
    // Predator zniknął z gry (np. wyrzucony skryptem) po wejściu - koniec pokazu
    if (this.events.includes("predator") && !this.alive(this.P) && !this.events.includes("left:Predator")) return this.stop();
    // nikt z ludzi nie został - nie ma dla kogo niszczyć świata
    if (this.t > 3 && !this.humans().length) return this.stop();
    this.ruin?.step(dt);
  }

  status() {
    const r = this.ruin;
    return {
      t: Math.round(this.t),
      length: Math.round(this.length),
      phase: this.phase,
      mods: [...this.mods].map((s) => this.name(s)).filter(Boolean),
      pinned: this.pin ? this.name(this.pin.mod) : null,
      power: this.power,
      stage: r?.state.stage ?? "",
      doom: r ? Math.round(r.doom * 100) / 100 : 0,
      deaths: r?.stats.deaths ?? 0,
    };
  }

  /** wszystko, co walka zmieniła, wraca: świat (WorldRuin), niebo, zdrowie graczy, panel, przytrzymanie, moderatorzy, smugi */
  private cleanup() {
    if (this.cleaned) return;
    this.cleaned = true;
    if (this.pin) this.unpin("koniec");
    this.closePanel();
    // najpierw zniszczenia (przywraca oryginalne ustawienie klocków), potem ewentualne przechylenia
    this.ruin?.restore();
    this.sim.restoreTilts();
    for (const sid of this.mods) if (this.alive(sid)) this.sim.battleGear(sid, false);
    this.mods.clear();
    for (const sid of [this.P, this.G, this.U]) this.fx({ k: "trail", sid, on: false });
    this.events.push("cleanup");
  }

  private finish() {
    this.cleanup();
    this.done = true;
    this.o.onEnd?.();
  }

  /** przerwanie (panel admina, limit czasu, pokój się zamyka): boty i Predator wychodzą, wszystko posprzątane */
  stop() {
    if (this.done) return;
    this.ending = true;
    this.cleanup();
    this.done = true;
    for (const sid of [this.U, this.G, this.P]) {
      if (!this.sim.players.get(sid)?.actor) continue;
      this.sim.actorAnimation(sid, null);
      this.sim.actorLeave(sid);
      this.o.onLeave?.(sid);
    }
    this.movers.clear();
    this.events.push("stopped");
    this.o.onEnd?.();
  }
}
