// Walka anime w powietrzu: bot Predator kontra boty GutoKid / ??? (shared/animePack.ts: animacje, Ban Hammer, efekty).
// Wszystko idzie przez symulację gry (GameSim: actorMove / actorAnimation / actorTool / animeFx), więc widzą to wszyscy
// gracze w grze. Bez krwi i bez obrażeń: szybkie dashe, bloki, uniki, fale uderzeniowe, a na końcu Ban Hammer -
// trafiony bot patrzy na ręce i nogi, znika od stóp do głowy (cząsteczki światła) i opuszcza grę; Predator macha i wychodzi.
// Ruch, odstępy między ciałami i stawianie stóp na powierzchni: shared/sim/choreo.ts.
import type { Avatar } from "../types.ts";
import { BAN_HAMMER } from "../animePack.ts";
import type { GameSim } from "./gameSim.ts";
import { Choreo, CLASH_GAP, MIN_GAP, type V3 } from "./choreo.ts";

export interface DuelOptions {
  /** konto Predator - pojedynek sam dołącza je do gry jako bota */
  predator: { sid: string; userId: number; username: string; avatar: Avatar };
  /** boty, które już są w grze (sid-y graczy GutoKid / ???) - najwyżej dwa, po kolei */
  victims: string[];
  /** ziarno losowania (testy) */
  seed?: number;
  /** bot opuścił grę (pokój sprząta swoje dane) */
  onLeave?(sid: string): void;
}

/** linie botów - krótkie, po polsku, w stylu postaci (bez przemocy i bez danych osobowych) */
const LINES = {
  greet: ["{v}! pojedynek w powietrzu? 😎", "hej {v}, czas na mały sparing ⚡", "{v}, znowu straszysz ludzi? to lecimy 😄"],
  ready: ["gotowy?", "uwaga, lecę!", "no to zaczynamy ⚡"],
  hammer: ["czas na BAN HAMMER 🔨", "dobra, koniec zabawy 🔨"],
  next: ["teraz ty, {v}!", "{v}, twoja kolej 😎"],
  outro: ["gg wszystkim! 👋 miłej gry", "to był tylko pokaz, grajcie dalej 😄 pa!"],
  guto: {
    reply: ["o nie, znowu ty xd", "dobra, dawaj! 😤", "serio teraz? ok xd"],
    hammer: ["ej, to jest nielegalne xd", "skąd ty to masz??"],
    fading: ["eee… co się dzieje z moimi nogami 😳", "czemu ja znikam xd"],
    bye: ["gg… jeszcze wrócę 😤", "dobra, wygrałeś… tym razem"],
  },
  unknown: {
    reply: ["...", "nie powinieneś mnie widzieć"],
    hammer: ["…", "to nic nie da"],
    fading: ["co…", "to jeszcze nie koniec"],
    bye: ["...wrócę.", "do zobaczenia."],
  },
};

/** kolory smug: Predator złoty, GutoKid czerwony, ??? fioletowy */
export const TRAIL = { predator: "#ffd54f", guto: "#ff5252", unknown: "#b388ff" };

/** odległość Predatora od trafianego przy zamachu młotem (obuch sięga przeciwnika, ciała się nie stykają) */
export const HAMMER_REACH = MIN_GAP + 0.5;

export class AnimeDuel extends Choreo {
  private center: V3 = [0, 0, 0];
  private ground = 0;
  private alt = 10;
  private angle = 0;
  private readonly P: string;
  private hammerOut = false;

  constructor(sim: GameSim, private o: DuelOptions) {
    super(sim, o.seed);
    this.P = o.predator.sid;
    this.plan();
  }

  private kind(sid: string): "guto" | "unknown" {
    return this.sim.players.get(sid)?.username === "???" ? "unknown" : "guto";
  }

  private around(angle: number, r: number, dy = 0): V3 {
    return [this.center[0] + Math.cos(angle) * r, this.center[1] + dy, this.center[2] + Math.sin(angle) * r];
  }

  private trail(sid: string, on: boolean) {
    const c = sid === this.P ? TRAIL.predator : TRAIL[this.kind(sid)];
    if (this.alive(sid) || !on) this.fx({ k: "trail", sid, on, c });
  }

  private mid(a: string, b: string, dy = 3): V3 {
    const pa = this.pos(a), pb = this.pos(b);
    return [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2 + dy, (pa[2] + pb[2]) / 2];
  }

  // ---------- plan walki ----------

  private plan() {
    const victims = this.o.victims.filter((s) => this.sim.players.get(s)?.actor).slice(0, 2);
    const first = victims[0];
    if (!first) {
      this.done = true;
      return;
    }
    const [vx, vy, vz] = this.pos(first);
    this.ground = this.surface(vx, vz, vy, vy);
    // walka nad głowami: do 14 jednostek w górę, niżej pod dachem
    this.alt = Math.max(5, Math.min(14, this.sim.clearanceAbove(vx, this.ground, vz, 30) - 4));
    this.center = [vx, this.ground + this.alt, vz];
    this.angle = this.rand() * Math.PI * 2;

    const pr = this.o.predator;
    const P = this.P;
    const two = victims.length > 1;
    let T = 0;
    this.at(0, () => {
      const p = this.sim.actorJoin(P, { userId: pr.userId, username: pr.username, avatar: pr.avatar, isOwner: false, admin: false, owned: [] });
      if (!p) return void (this.done = true);
      this.addMover(P, first);
      // pierwsze ustawienie: stopy na wierzchu tego, co jest pod Predatorem (nie na wysokości ziemi pod GutoKidem)
      this.place(P, vx + Math.cos(this.angle) * 16, this.ground, vz + Math.sin(this.angle) * 16);
      for (const v of victims) {
        this.addMover(v, P);
        const [x, y, z] = this.pos(v);
        this.place(v, x, y, z, this.sim.players.get(v)!.ry);
      }
      this.events.push("join");
      this.say(P, this.pick(LINES.greet), this.sim.players.get(first)?.username);
    });
    this.at(1.6, () => this.say(first, this.pick(LINES[this.kind(first)].reply)));
    // pozy startowe i start lotu
    this.at(2.8, () => {
      for (const s of [P, ...victims]) this.anim(s, "pose-start");
      this.fx({ k: "wave", x: vx, y: this.ground + 0.3, z: vz, c: "#ffffff", r: 10 });
    });
    this.at(4.2, () => {
      this.events.push("fly");
      for (const s of [P, ...victims]) {
        this.anim(s, "fly-start");
        this.trail(s, true);
        const [x, y, z] = this.pos(s);
        this.fx({ k: "wave", x, y: y + 0.2, z, c: s === P ? TRAIL.predator : TRAIL[this.kind(s)], r: 6 });
      }
    });
    this.at(4.6, () => {
      this.go(P, this.around(this.angle, 8, 0), 22, "fly", first);
      this.go(first, this.around(this.angle + Math.PI, 8, 0), 22, "fly", P);
      // drugi bot czeka z boku i patrzy
      if (two) this.go(victims[1], this.around(this.angle + Math.PI / 2, 15, 3), 18, "fly", first);
    });
    this.at(7.0, () => {
      this.anim(P, "ready");
      this.anim(first, "ready");
      if (two) this.anim(victims[1], "ready");
      this.say(P, this.pick(LINES.ready));
    });
    T = 7.2;
    victims.forEach((v, i) => {
      if (i > 0) T = this.planNext(v, T);
      // dwa boty: krótsze wymiany, żeby cały pokaz zmieścił się w ok. minucie
      T = this.planExchanges(v, T, i === 0 ? (two ? 4 : 5) : 1);
      T = this.planHammer(v, T, i === 0 ? 3 : 2);
    });
    this.planOutro(T);
  }

  /** drugi bot podlatuje na miejsce pierwszego */
  private planNext(v: string, T: number) {
    this.at(T, () => {
      if (!this.alive(v)) return;
      this.angle += Math.PI / 3;
      this.go(this.P, this.around(this.angle, 8, 0), 20, "fly", v);
      this.go(v, this.around(this.angle + Math.PI, 8, 0), 20, "fly", this.P);
      this.say(this.P, this.pick(LINES.next), this.sim.players.get(v)?.username);
      this.anim(this.P, null);
    });
    this.at(T + 1.6, () => {
      this.anim(v, "ready");
      this.say(v, this.pick(LINES[this.kind(v)].reply));
    });
    return T + 2.4;
  }

  /** wymiany ciosów: dash do siebie (na odległość CLASH_GAP - bez wchodzenia w siebie), seria ciosów / blok, zderzenie, odskok */
  private planExchanges(v: string, T: number, n: number) {
    const P = this.P;
    for (let i = 0; i < n; i++) {
      const [att, def] = i % 2 === 0 ? [P, v] : [v, P];
      const t0 = T + i * 3.1;
      this.at(t0, () => {
        if (!this.alive(v)) return;
        const dy = (this.rand() - 0.4) * 3;
        this.go(P, this.around(this.angle, CLASH_GAP / 2, dy), 55, "fly", v);
        this.go(v, this.around(this.angle + Math.PI, CLASH_GAP / 2, dy), 55, "fly", P);
        this.anim(P, "dash");
        this.anim(v, "dash");
        if (i === 0) this.events.push("clash");
      });
      this.at(t0 + 0.45, () => {
        if (!this.alive(v)) return;
        this.anim(att, "combo");
        this.anim(def, "block");
        const [x, y, z] = this.mid(P, v);
        this.fx({ k: "impact", x, y, z });
        this.fx({ k: "wave", x, y, z, c: "#ffffff", r: 5 });
      });
      this.at(t0 + 1.25, () => {
        if (!this.alive(v)) return;
        this.anim(P, "clash");
        this.anim(v, "clash");
        const [x, y, z] = this.mid(P, v);
        this.fx({ k: "impact", x, y, z });
      });
      this.at(t0 + 1.7, () => {
        if (!this.alive(v)) return;
        // odskok: nowe miejsce na okręgu i trochę inna wysokość
        this.angle += (this.rand() < 0.5 ? -1 : 1) * (1.2 + this.rand() * 0.7);
        const dy = (this.rand() - 0.4) * 4;
        this.go(P, this.around(this.angle, 9, dy), 40, "fly", v);
        this.go(v, this.around(this.angle + Math.PI, 9, dy + (this.rand() - 0.5) * 2), 40, "fly", P);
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

  /** Ban Hammer: wyciągnięcie (młot pojawia się w uniesionej dłoni), zamachy (uniki), trafienie, znikanie i wyjście z gry */
  private planHammer(v: string, T: number, swings: number) {
    const P = this.P;
    const draw = !this.hammerOut;
    this.hammerOut = true;
    if (draw) {
      this.at(T, () => {
        if (!this.alive(v)) return;
        this.go(P, this.around(this.angle, 11, 1), 25, "fly", v);
        this.anim(P, "hammer-draw");
        this.events.push("hammer");
      });
      // dłoń jest wtedy w górze (klatka 0.4 animacji) - młot zjawia się w niej i razem z ręką schodzi do trzymania
      this.at(T + 0.4, () => {
        this.sim.actorTool(P, BAN_HAMMER.id);
        this.fx({ k: "summon", sid: P, c: "#ff1744" });
      });
      this.at(T + 1.0, () => this.say(P, this.pick(LINES.hammer)));
      this.at(T + 1.6, () => this.say(v, this.pick(LINES[this.kind(v)].hammer)));
      T += 2.2;
    } else T += 1.0;
    const near = (): V3 => {
      // HAMMER_REACH przed trafianym, od strony Predatora
      const pv = this.pos(v), pp = this.pos(P);
      const dx = pp[0] - pv[0], dz = pp[2] - pv[2];
      const d = Math.hypot(dx, dz) || 1;
      return [pv[0] + (dx / d) * HAMMER_REACH, pv[1], pv[2] + (dz / d) * HAMMER_REACH];
    };
    let hitAt = T;
    for (let i = 0; i < swings; i++) {
      const S = T + i * 1.8;
      const last = i === swings - 1;
      this.at(S, () => {
        if (!this.alive(v)) return;
        this.go(P, near(), 50, "fly", v);
        this.anim(P, null);
        // młot ciągle w dłoni (także u gracza, który wszedł w trakcie walki)
        this.sim.actorTool(P, BAN_HAMMER.id, true);
      });
      this.at(S + 0.3, () => {
        this.anim(P, last ? "hammer-smash" : "hammer-swing");
        this.sim.actorAct(P, "swing");
      });
      if (!last) {
        this.at(S + 0.35, () => {
          if (!this.alive(v)) return;
          // unik w bok (drugi raz w górę)
          const pv = this.pos(v), pp = this.pos(P);
          const dx = pv[0] - pp[0], dz = pv[2] - pp[2];
          const d = Math.hypot(dx, dz) || 1;
          const side = i % 2 === 0 ? 1 : -1;
          this.go(v, [pv[0] + (-dz / d) * 6 * side, pv[1] + (i % 2 ? 3 : 0.5), pv[2] + (dx / d) * 6 * side], 45, "fly", P);
          this.anim(v, "dodge");
        });
        this.at(S + 0.62, () => {
          const [x, y, z] = near();
          this.fx({ k: "wave", x, y: y + 3, z, c: "#ff8a80", r: 4 });
        });
      } else {
        hitAt = S + 0.62;
        this.at(hitAt, () => {
          if (!this.alive(v)) return;
          const name = this.sim.players.get(v)?.username ?? "";
          this.events.push("hit:" + name);
          const pv = this.pos(v), pp = this.pos(P);
          this.fx({ k: "impact", x: pv[0], y: pv[1] + 3, z: pv[2], big: true });
          this.fx({ k: "wave", x: pv[0], y: pv[1] + 3, z: pv[2], c: "#ff1744", r: 12 });
          this.anim(v, "hit-react");
          const dx = pv[0] - pp[0], dz = pv[2] - pp[2];
          const d = Math.hypot(dx, dz) || 1;
          this.go(v, [pv[0] + (dx / d) * 7, pv[1] - 2, pv[2] + (dz / d) * 7], 30, "fly", P);
        });
        this.at(hitAt + 0.9, () => {
          if (!this.alive(v)) return;
          // powolne opadanie: lądowanie stopami na wierzchu tego, co jest pod spodem
          const pv = this.pos(v);
          this.go(v, [pv[0], this.surface(pv[0], pv[2], pv[1] - 2, this.ground), pv[2]], 7, "fly", P);
          this.trail(v, false);
          this.go(P, this.around(this.angle, 10, 2), 15, "fly", v);
        });
      }
    }
    const D = hitAt + 2.6;
    this.at(D - 0.2, () => {
      const m = this.movers.get(v);
      if (m) m.anim = "idle";
      this.anim(P, null);
    });
    this.at(D, () => this.anim(v, "look-hands"));
    this.at(D + 0.8, () => {
      if (!this.alive(v)) return;
      this.events.push("fade:" + (this.sim.players.get(v)?.username ?? ""));
      this.fx({ k: "dissolve", sid: v, secs: 6 });
      this.say(v, this.pick(LINES[this.kind(v)].fading));
    });
    this.at(D + 3.4, () => this.anim(v, this.kind(v) === "unknown" ? "bow" : "salute"));
    this.at(D + 3.7, () => this.say(v, this.pick(LINES[this.kind(v)].bye)));
    this.at(D + 6.9, () => {
      if (!this.alive(v)) return;
      const name = this.sim.players.get(v)?.username ?? "";
      this.movers.delete(v);
      this.sim.actorLeave(v);
      this.o.onLeave?.(v);
      this.events.push("left:" + name);
    });
    return D + 7.4;
  }

  /** Predator patrzy na graczy, macha i wychodzi */
  private planOutro(T: number) {
    const P = this.P;
    const humans = () => [...this.sim.players.values()].filter((p) => !p.actor);
    this.at(T, () => {
      this.trail(P, false);
      const h = humans()[0];
      const target: V3 = h ? [h.x + (this.center[0] - h.x) * 0.25, h.y + 4, h.z + (this.center[2] - h.z) * 0.25] : this.around(this.angle, 6, -this.alt + 4);
      // nie za blisko gracza: zostaje kawałek przed nim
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
    this.at(T + 0.6, () => this.say(P, this.pick(LINES.outro)));
    this.at(T + 1.0, () => {
      this.anim(P, "wave");
      this.events.push("wave");
    });
    // rozgląda się po kolei po wszystkich graczach
    for (let i = 0; i < 3; i++)
      this.at(T + 1.4 + i * 0.9, () => {
        const list = humans();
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
    this.at(T + 4.3, () => (this.done = true));
  }

  // ---------- krok ----------

  protected tick() {
    // Predator zniknął z gry (np. wyrzucony skryptem) - koniec pokazu
    if (this.t > 0.1 && !this.alive(this.P) && !this.events.includes("left:Predator")) this.stop();
  }

  /** przerwanie (bot wyłączony w panelu, pokój się zamyka): Predator wychodzi, boty wracają na ziemię (stopy na powierzchni) */
  stop() {
    if (this.done) return;
    this.done = true;
    for (const sid of this.movers.keys()) {
      if (sid === this.P) continue;
      const p = this.sim.players.get(sid);
      if (!p) continue;
      this.trail(sid, false);
      this.sim.actorAnimation(sid, null);
      this.sim.actorMove(sid, p.x, this.surface(p.x, p.z, p.y, this.ground), p.z, p.ry, "idle");
    }
    this.movers.clear();
    if (this.alive(this.P)) {
      this.trail(this.P, false);
      this.sim.actorLeave(this.P);
      this.o.onLeave?.(this.P);
    }
  }
}
