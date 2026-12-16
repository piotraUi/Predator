// Animacje klockowej postaci liczone na bieżąco - wspólne dla obu silników (Babylon: engine/avatar.ts, Apex: apex/avatar.ts).
// Bez zależności od Babylona: tu powstaje tylko poza (kąty stawów i położenie ciała), a każdy silnik ją u siebie rysuje.
//
// Układ postaci (jednostki postaci, przód to -z, stopy w (0,0,0)):
//  - nogi obracają się w biodrach (±0.5, 2, 0), ręce w barkach (±1.5, 4, 0), głowa w szyi (0, 4, 0);
//  - "upper" to górna połowa (tułów, ręce, głowa) zginana w pasie (0, 2, 0) - ukłon, skręt ramion przy chodzie;
//  - "body" to całe ciało: przesunięcie i obrót wokół punktu (0, pivot, 0) - salto, pływanie, bączek;
//  - "bend" to zgięcie łokci i kolan (radiany, 0 = prosto): przedramię zgina się do przodu, goleń do tyłu.
// Wymiary i stawy ciała opisuje shared/rig.ts (BodyDef) - liczby powyżej są dla ciała klasycznego.
// Kąty: dodatnie x = ręka / noga do przodu (tułów i głowa: odchylenie do tyłu), z = lewa kończyna na zewnątrz (prawa: do środka).
//
// Przejścia między stanami są płynne dzięki "inercjalizacji": w chwili zmiany zapamiętujemy różnicę między tym, co było widać,
// a nową animacją (razem z prędkością) i wygaszamy ją sprężyną krytycznie tłumioną - nowa animacja rusza od razu, bez skoków.
import type { ActionAnim, Anim, AnimDef, FaceExprId, Joint, Pose } from "../../../shared/types.ts";
import { JOINTS } from "../../../shared/types.ts";
import { bendSign, CLASSIC_BODY, clampBend, LIMB_JOINT, LIMB_KEYS, mouthLocal, type BodyDef, type LimbKey } from "../../../shared/rig.ts";
import { samplePose } from "../../../shared/anim.ts";
import { ACTION_TIME, clipFace, clipFor, clipReaches, isActionAnim, sampleClip, type ActionClip, type HeldItem } from "../../../shared/toolAnim.ts";

const PI = Math.PI;
const TAU = PI * 2;
const DEG = PI / 180;
/** ręka wyciągnięta do przodu */
export const HOLD = PI / 2;
/** ciało, dla którego liczymy właśnie pozę (środek ciężkości, obniżenie przy siedzeniu) */
let BODY: BodyDef = CLASSIC_BODY;
/** czasy akcji narzędzi (sekundy) - ruchy są zapisane jako dane w shared/toolAnim.ts */
export { ACTION_TIME };

// ---- kanały pozy ----
// 0-11 kończyny (la, ra, ll, rl po x,y,z), 12-14 głowa, 15-17 górna połowa, 18-20 przesunięcie ciała, 21-23 obrót ciała, 24 oś obrotu,
// 25-27 obrót narzędzia w dłoni (picie: przechylenie kubka do ust), 28-31 zgięcie łokci i kolan (la, ra, ll, rl),
// 32-34 obrót przedmiotu w lewej dłoni (względem tułowia), 35-37 sięganie (do ust, do talerza, lewa dłoń na przedmiocie), 38-40 przesunięcie miejsca nabierania,
// 41-43 przesunięcie celu przy ustach (w układzie głowy: przed brodą, nad głową...)
const N = 44;
const LINEAR = new Set([18, 19, 20, 24, 35, 36, 37, 38, 39, 40, 41, 42, 43]);

export interface Rot3 { x: number; y: number; z: number }
/** Poza do pisania animacji (wszystko w radianach i jednostkach postaci) */
export interface RigPose {
  la: Rot3; ra: Rot3; ll: Rot3; rl: Rot3;
  head: Rot3;
  upper: Rot3;
  /** obrót narzędzia w dłoni względem zwykłego trzymania (0 = prosto, jak w pozie trzymania) */
  tool: Rot3;
  body: { x: number; y: number; z: number; rx: number; ry: number; rz: number; pivot: number };
  /** zgięcie łokci (la, ra) i kolan (ll, rl) w radianach, 0 = prosto */
  bend: Record<LimbKey, number>;
  /** obrót przedmiotu w lewej dłoni (talerz, miska) względem tułowia; 0 = poziomo, przodem */
  ltool: Rot3;
  /** sięganie 0-1: kęs do ust, nabieranie z przedmiotu w lewej dłoni, lewa dłoń na przedmiocie z prawej; px/py/pz = przesunięcie miejsca nabierania */
  reach: { mouth: number; pick: number; lhand: number; px: number; py: number; pz: number; mx: number; my: number; mz: number };
}

const r3 = (): Rot3 => ({ x: 0, y: 0, z: 0 });
export function restPose(): RigPose {
  return { la: r3(), ra: r3(), ll: r3(), rl: r3(), head: r3(), upper: r3(), tool: r3(), body: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, pivot: BODY.pivot }, bend: { la: 0, ra: 0, ll: 0, rl: 0 }, ltool: r3(), reach: { mouth: 0, pick: 0, lhand: 0, px: 0, py: 0, pz: 0, mx: 0, my: 0, mz: 0 } };
}
function resetPose(p: RigPose) {
  const r = p.reach;
  r.mouth = r.pick = r.lhand = r.px = r.py = r.pz = r.mx = r.my = r.mz = 0;
  for (const k of ["la", "ra", "ll", "rl", "head", "upper", "tool", "ltool"] as const) {
    p[k].x = 0; p[k].y = 0; p[k].z = 0;
  }
  const b = p.body;
  b.x = b.y = b.z = b.rx = b.ry = b.rz = 0;
  b.pivot = BODY.pivot;
  p.bend.la = p.bend.ra = p.bend.ll = p.bend.rl = 0;
}
function flatten(p: RigPose, o: Float64Array) {
  let i = 0;
  for (const k of ["la", "ra", "ll", "rl", "head", "upper"] as const) {
    o[i++] = p[k].x; o[i++] = p[k].y; o[i++] = p[k].z;
  }
  const b = p.body;
  o[18] = b.x; o[19] = b.y; o[20] = b.z; o[21] = b.rx; o[22] = b.ry; o[23] = b.rz; o[24] = b.pivot;
  o[25] = p.tool.x; o[26] = p.tool.y; o[27] = p.tool.z;
  o[28] = p.bend.la; o[29] = p.bend.ra; o[30] = p.bend.ll; o[31] = p.bend.rl;
  o[32] = p.ltool.x; o[33] = p.ltool.y; o[34] = p.ltool.z;
  const r = p.reach;
  o[35] = r.mouth; o[36] = r.pick; o[37] = r.lhand; o[38] = r.px; o[39] = r.py; o[40] = r.pz; o[41] = r.mx; o[42] = r.my; o[43] = r.mz;
}
function unflatten(o: Float64Array, p: RigPose) {
  let i = 0;
  for (const k of ["la", "ra", "ll", "rl", "head", "upper"] as const) {
    p[k].x = o[i++]; p[k].y = o[i++]; p[k].z = o[i++];
  }
  const b = p.body;
  b.x = o[18]; b.y = o[19]; b.z = o[20]; b.rx = o[21]; b.ry = o[22]; b.rz = o[23]; b.pivot = o[24];
  p.tool.x = o[25]; p.tool.y = o[26]; p.tool.z = o[27];
  p.bend.la = o[28]; p.bend.ra = o[29]; p.bend.ll = o[30]; p.bend.rl = o[31];
  p.ltool.x = o[32]; p.ltool.y = o[33]; p.ltool.z = o[34];
  const r = p.reach;
  r.mouth = o[35]; r.pick = o[36]; r.lhand = o[37]; r.px = o[38]; r.py = o[39]; r.pz = o[40]; r.mx = o[41]; r.my = o[42]; r.mz = o[43];
}
const wrap = (a: number) => a - TAU * Math.round(a / TAU);

// ---- krzywe ----
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (x: number) => x * x * (3 - 2 * x);
const easeOut = (x: number) => 1 - (1 - x) ** 3;
const easeIn = (x: number) => x * x * x;
const easeOutBack = (x: number) => 1 + 2.2 * (x - 1) ** 3 + 1.2 * (x - 1) ** 2;
type Ease = (x: number) => number;
/** wartość z klatek kluczowych [czas, wartość, krzywa dojścia do tej klatki] */
function key(t: number, ks: [number, number, Ease?][]): number {
  if (t <= ks[0][0]) return ks[0][1];
  for (let i = 1; i < ks.length; i++) {
    const [t1, v1, e] = ks[i];
    if (t <= t1) {
      const [t0, v0] = ks[i - 1];
      const k = (e ?? smooth)((t - t0) / (t1 - t0 || 1));
      return v0 + (v1 - v0) * k;
    }
  }
  return ks[ks.length - 1][1];
}
/** okresowy "puls" 0..1 z maksimum w u = 0 (i 1): uderzenie, lądowanie */
const pulse = (u: number, sharp = 4) => Math.max(0, Math.cos(TAU * u)) ** sharp;
/** łuk skoku 0..1..0 dla u w [0,1] */
const arc = (u: number) => 4 * u * (1 - u);

// ---- animacje ----
type Clip = (p: RigPose, t: number, g: number) => void;
const sin = Math.sin, cos = Math.cos;

/** oddech i drobne ruchy w spoczynku (wspólne dla stania, siedzenia...) */
function breathe(p: RigPose, g: number, k = 1) {
  const br = sin((g * TAU) / 3.6);
  p.upper.x += 0.012 * br * k;
  p.head.x += -0.012 * br * k;
  p.la.x += 0.03 * sin((g * TAU) / 3.6 + 0.7) * k;
  p.ra.x += 0.03 * sin((g * TAU) / 3.6 + 0.9) * k;
  p.la.z += 0.015 * br * k;
  p.ra.z -= 0.015 * br * k;
  p.bend.la += 0.03 * br * k;
  p.bend.ra += 0.03 * br * k;
}
/** spokojne rozglądanie się (rozkręca się po chwili, żeby miniaturki i krótkie postoje były na wprost) */
function lookAround(p: RigPose, t: number, g: number, k = 1) {
  const ramp = smooth(clamp01((t - 0.8) / 1.6)) * k;
  p.head.y += ramp * (0.13 * sin(g * 0.61) + 0.05 * sin(g * 1.37 + 1));
  p.head.x += ramp * 0.035 * sin(g * 0.47 + 2);
}

const WALK_W = 10;
const CLIPS: Record<Anim, Clip> = {
  idle(p, t, g) {
    p.la.z = 0.07; p.ra.z = -0.07;
    p.la.x = 0.02; p.ra.x = 0.02;
    // luźno opuszczone ręce są lekko zgięte w łokciach, kolana prawie proste
    p.bend.la = 0.14; p.bend.ra = 0.14;
    p.bend.ll = 0.04; p.bend.rl = 0.04;
    breathe(p, g);
    lookAround(p, t, g);
    // powolne przenoszenie ciężaru z nogi na nogę
    const sway = sin(g * 0.42);
    p.body.rz = 0.012 * sway;
    p.upper.z = -0.01 * sway;
  },
  // chodzenie i skok: klasyczne ruchy sprzed przebudowy animacji
  walk(p, t, g) {
    void t;
    const ph = g * WALK_W;
    const s = sin(ph) * 0.9;
    p.la.x = s; p.ra.x = -s;
    p.ll.x = -s; p.rl.x = s;
    // noga przenoszona do przodu zgina kolano (stopa nie szura), podporowa prawie prosta; łokcie lekko zgięte, mocniej przy wymachu w przód
    p.bend.ll = 0.08 + 0.75 * Math.max(0, -cos(ph)) ** 1.5;
    p.bend.rl = 0.08 + 0.75 * Math.max(0, cos(ph)) ** 1.5;
    p.bend.la = 0.22 + 0.3 * Math.max(0, s);
    p.bend.ra = 0.22 + 0.3 * Math.max(0, -s);
  },
  jump(p) {
    p.la.x = PI * 0.9; p.ra.x = PI * 0.9;
    p.la.z = 0.15; p.ra.z = -0.15;
    p.ll.x = -0.3; p.rl.x = 0.3;
    // wybicie: noga z przodu podkurczona
    p.bend.rl = 0.7; p.bend.ll = 0.25;
    p.bend.la = 0.15; p.bend.ra = 0.15;
  },
  fall(p) {
    p.la.x = PI * 0.9; p.ra.x = PI * 0.9;
    p.la.z = 0.15; p.ra.z = -0.15;
    p.ll.x = 0.2; p.rl.x = -0.2;
    p.bend.ll = 0.45; p.bend.rl = 0.2;
    p.bend.la = 0.2; p.bend.ra = 0.2;
  },
  climb(p, t, g) {
    // wspinanie po kratownicy: ręce na zmianę sięgają w górę (wyciągnięta prosta, niższa zgięta), nogi stają na kolejnych szczeblach
    void g;
    const s = sin(t * 5.5);
    p.la.x = 2.45 + 0.45 * s; p.ra.x = 2.45 - 0.45 * s;
    p.la.z = 0.12; p.ra.z = -0.12;
    p.bend.la = 0.85 - 0.6 * s; p.bend.ra = 0.85 + 0.6 * s;
    p.ll.x = 0.75 - 0.55 * s; p.rl.x = 0.75 + 0.55 * s;
    p.bend.ll = 1.05 - 0.6 * s; p.bend.rl = 1.05 + 0.6 * s;
    p.body.rx = -0.06;
    p.body.y = 0.06 * Math.abs(s);
    p.head.x = 0.22;
  },
  swim(p, t, g) {
    // kraul: ciało poziomo, ręce zataczają pełne koła (wyciągnięta przed głową -> pod brzuchem -> nad plecami)
    const b = p.body;
    b.rx = -1.38; b.y = -0.35;
    b.ry = 0.06 * sin(g * 2.1);
    const a = t * 4.2;
    p.la.x = wrap(PI - a); p.ra.x = wrap(-a);
    p.la.z = 0.12; p.ra.z = -0.12;
    p.upper.y = 0.22 * sin(a);
    p.head.x = 0.75;
    p.head.y = -0.1 * sin(a);
    p.ll.x = 0.3 * sin(t * 11); p.rl.x = -0.3 * sin(t * 11);
    p.bend.ll = 0.25 + 0.25 * sin(t * 11); p.bend.rl = 0.25 - 0.25 * sin(t * 11);
    // ręka idąca pod wodą zgina się (pociągnięcie), nad wodą prostuje
    p.bend.la = 0.5 + 0.4 * sin(a + 0.6); p.bend.ra = 0.5 + 0.4 * sin(a + PI + 0.6);
  },
  tread(p, t, g) {
    // utrzymywanie się na wodzie: ręce zagarniają wodę na boki, nogi pedałują
    void t;
    const a = g * 3.2;
    p.la.x = 0.55 + 0.25 * sin(a); p.ra.x = 0.55 + 0.25 * sin(a + PI);
    p.la.z = 0.95 + 0.25 * cos(a); p.ra.z = -0.95 - 0.25 * cos(a + PI);
    p.ll.x = 0.35 * sin(a * 1.3); p.rl.x = -0.35 * sin(a * 1.3);
    p.ll.z = 0.1; p.rl.z = -0.1;
    p.bend.ll = 0.55 + 0.35 * sin(a * 1.3); p.bend.rl = 0.55 - 0.35 * sin(a * 1.3);
    p.bend.la = 0.45; p.bend.ra = 0.45;
    p.body.y = 0.1 * sin(g * 2.4);
    p.head.x = 0.08;
  },
  ragdoll(p, t, g) {
    CLIPS.dead(p, t, g);
  },
  dead(p, t) {
    // zapasowy upadek na plecy (Babylon rozsypuje postać, Apex ma ragdoll, gdy zna ziemię)
    const k = clamp01(t / 0.55) ** 2;
    const bounce = t > 0.55 ? 0.08 * Math.exp(-(t - 0.55) * 9) * sin((t - 0.55) * 22) : 0;
    p.body.pivot = 0;
    p.body.rx = (PI / 2) * k - bounce;
    p.body.y = 0.5 * k;
    p.la.z = 0.5 * k; p.ra.z = -0.5 * k;
    p.la.x = 0.3 * k; p.ra.x = 0.2 * k;
    p.ll.z = 0.12 * k; p.rl.z = -0.12 * k;
    p.bend.ll = 0.2 * k; p.bend.la = 0.3 * k; p.bend.ra = 0.15 * k;
    p.head.y = 0.3 * k;
  },
  seated(p, t, g) {
    sitBase(p);
    // na krześle: łydki opuszczone w dół, dłonie na udach
    p.bend.ll = 1.1; p.bend.rl = 1.1;
    p.bend.la = 0.55; p.bend.ra = 0.55;
    p.la.x = 0.62; p.ra.x = 0.62;
    p.la.z = -0.04; p.ra.z = 0.04;
    breathe(p, g);
    lookAround(p, t, g);
  },
  drive(p, t, g) {
    sitBase(p);
    // dłonie na kierownicy, delikatnie ją poprawiają
    const st = 0.05 * sin(g * 1.1) + 0.02 * sin(g * 2.7);
    p.la.x = 1.25 + st; p.ra.x = 1.25 - st;
    p.la.z = -0.18; p.ra.z = 0.18;
    p.bend.la = 0.35; p.bend.ra = 0.35;
    p.bend.ll = 0.45; p.bend.rl = 0.45;
    p.upper.x = -0.04;
    breathe(p, g, 0.5);
    lookAround(p, t, g, 0.6);
  },
  skate(p, t, g) {
    // bokiem na desce, nogi w rozkroku, ręce do równowagi, głowa w stronę jazdy
    void t;
    const b = p.body;
    b.ry = PI / 2;
    p.ll.z = 0.3; p.rl.z = -0.3;
    // ugięte kolana na desce (ciało niżej o tyle, ile skracają się nogi)
    p.bend.ll = 0.5; p.bend.rl = 0.5;
    p.ll.x = 0.25; p.rl.x = 0.25;
    b.y = -2 * (1 - cos(0.3)) - 0.28;
    p.bend.la = 0.3; p.bend.ra = 0.3;
    b.rz = 0.035 * sin(g * 1.7);
    p.upper.x = -0.12;
    p.upper.z = -0.04 * sin(g * 1.7);
    p.la.z = 0.95 + 0.1 * sin(g * 2); p.ra.z = -0.95 - 0.1 * sin(g * 2 + 1);
    p.la.x = 0.2; p.ra.x = -0.2;
    p.head.y = -1.2;
    p.head.x = 0.06;
  },
  fly(p, t, g) {
    // lot jak w anime: lekkie pochylenie do przodu, nogi swobodnie z tyłu (jedna bardziej zgięta), ręce luźno, płynne unoszenie
    void t;
    const bob = sin(g * 2.2);
    p.body.y = 0.18 * bob;
    p.body.rx = -0.16;
    p.ll.x = -0.22 + 0.05 * sin(g * 2.2 + 0.6); p.rl.x = -0.5 + 0.06 * sin(g * 2.2 + 1.1);
    p.ll.z = 0.05; p.rl.z = -0.07;
    // jedna noga zgięta mocniej, ręce luźno ugięte
    p.bend.ll = 0.35 + 0.05 * bob; p.bend.rl = 0.95;
    p.bend.la = 0.3; p.bend.ra = 0.3;
    p.la.x = -0.18 + 0.05 * bob; p.ra.x = -0.18 + 0.05 * sin(g * 2.2 + 0.4);
    p.la.z = 0.28; p.ra.z = -0.28;
    p.head.x = 0.12;
    p.upper.x = 0.02 * bob;
  },
  // ---- emotki ----
  wave(p, t, g) {
    const w = smooth(clamp01((t - 0.25) / 0.3));
    p.ra.x = 2.7;
    p.ra.z = -0.4 + 0.33 * sin((t - 0.25) * TAU * 1.6) * w;
    p.bend.ra = 0.35 + 0.25 * sin((t - 0.25) * TAU * 1.6) * w;
    p.la.x = 0.04; p.la.z = 0.08;
    p.upper.z = -0.05;
    p.upper.y = -0.08;
    p.head.z = -0.08 + 0.03 * sin(t * 3);
    p.head.y = 0.05;
    breathe(p, g, 0.5);
  },
  cheer(p, t) {
    const T = 0.62;
    const u = (t % T) / T;
    const land = pulse(u, 5);
    p.body.y = 0.5 * arc(u) - 0.08 * land;
    p.la.x = 2.85 - 0.3 * land; p.ra.x = 2.85 - 0.3 * land;
    p.la.z = 0.45 + 0.1 * sin(u * TAU); p.ra.z = -0.45 - 0.1 * sin(u * TAU);
    p.ll.x = 0.3 * sin(PI * u); p.rl.x = -0.12 * sin(PI * u);
    // ugięcie kolan przy lądowaniu i podkurczona noga w locie
    p.bend.ll = 0.55 * sin(PI * u) + 0.35 * land; p.bend.rl = 0.2 * sin(PI * u) + 0.35 * land;
    p.body.y -= 0.12 * land;
    p.bend.la = 0.15; p.bend.ra = 0.15;
    p.upper.x = -0.12 * land + 0.04;
    p.head.x = 0.16 - 0.12 * land;
  },
  dance(p, t) {
    const b = t * TAU; // 1 takt na sekundę, 2 uderzenia
    const beat = Math.abs(sin(b));
    p.body.y = 0.14 * beat;
    p.body.rz = 0.07 * sin(b);
    p.body.ry = 0.35 * sin(b * 0.5);
    p.upper.z = -0.13 * sin(b);
    p.upper.x = -0.04 - 0.05 * (1 - beat);
    p.la.x = 1.3 + 0.9 * sin(b); p.ra.x = 1.3 - 0.9 * sin(b);
    p.la.z = 0.35 + 0.2 * sin(b + 1); p.ra.z = -0.35 + 0.2 * sin(b + 1);
    p.ll.x = 0.38 * Math.max(0, sin(b)); p.rl.x = 0.38 * Math.max(0, -sin(b));
    // sprężynujące kolana i zgięte łokcie w rytm
    p.bend.ll = 0.12 + 0.7 * Math.max(0, sin(b)); p.bend.rl = 0.12 + 0.7 * Math.max(0, -sin(b));
    p.bend.la = 0.9 + 0.5 * sin(b); p.bend.ra = 0.9 - 0.5 * sin(b);
    p.head.x = 0.1 * sin(2 * b + 0.6);
    p.head.z = 0.1 * sin(b);
  },
  point(p, t, g) {
    // zamach do tyłu, wyrzut ręki z lekkim przestrzeleniem i zatrzymanie
    p.ra.x = key(t, [[0, 0.05], [0.16, -0.35, easeOut], [0.38, HOLD + 0.22, easeIn], [0.62, HOLD, smooth]]);
    p.ra.z = 0.08;
    p.upper.y = key(t, [[0, 0], [0.16, 0.08], [0.4, -0.22, easeIn], [0.7, -0.18]]);
    p.upper.x = key(t, [[0, 0], [0.38, -0.08], [0.7, -0.05]]);
    p.head.y = key(t, [[0, 0], [0.4, 0.14], [0.7, 0.12]]);
    p.la.x = -0.08; p.la.z = 0.3;
    p.bend.ra = key(t, [[0, 0.15], [0.16, 0.9, easeOut], [0.38, 0, easeIn], [0.62, 0.05]]);
    breathe(p, g, 0.6);
  },
  sit(p, t, g) {
    sitBase(p);
    // siad na ziemi: kolana do góry, stopy na podłodze, ręce oparte na kolanach
    p.ll.x = 2.05; p.rl.x = 2.05;
    p.bend.ll = 1.75; p.bend.rl = 1.75;
    p.upper.x = 0.06;
    p.la.x = 0.95; p.ra.x = 0.95;
    p.bend.la = 0.25; p.bend.ra = 0.25;
    p.la.z = -0.02; p.ra.z = 0.02;
    p.ll.z = 0.12; p.rl.z = -0.12;
    breathe(p, g);
    lookAround(p, t, g);
  },
  flip(p, t) {
    // salto w tył: przysiad, wybicie, obrót wokół środka ciężkości, lądowanie z amortyzacją
    const T = 1.7;
    const u = t % T;
    const air = clamp01((u - 0.3) / 0.85);
    const crouch = key(u, [[0, 0], [0.26, 1, smooth], [0.34, 0, easeOut], [1.15, 0], [1.24, 0.8, easeOut], [1.7, 0, smooth]]);
    p.body.y = 3.0 * arc(air) - 0.25 * crouch;
    p.body.rx = TAU * smooth(air);
    p.upper.x = -0.35 * crouch;
    const tuck = Math.sin(PI * air);
    p.ll.x = 1.5 * tuck; p.rl.x = 1.5 * tuck;
    // kulka w powietrzu: kolana mocno zgięte, przy odbiciu i lądowaniu amortyzacja
    p.bend.ll = p.bend.rl = 1.9 * tuck + 0.6 * crouch;
    p.bend.la = p.bend.ra = 0.6 * tuck;
    const armsUp = key(u, [[0, 0], [0.26, -0.7, smooth], [0.42, 2.9, easeOut], [0.9, 1.4], [1.15, 0.6], [1.3, 1.0], [1.7, 0]]);
    p.la.x = armsUp; p.ra.x = armsUp;
    p.la.z = 0.2 + 0.2 * tuck; p.ra.z = -0.2 - 0.2 * tuck;
    p.head.x = -0.2 * crouch + 0.15 * tuck;
  },
  spin(p, t) {
    // bączek: obroty rozpędzają się, ręce szeroko, jedna noga uniesiona
    const ramp = 0.45;
    const w = 11;
    const ang = t < ramp ? (w * t * t) / (2 * ramp) : w * (t - ramp / 2);
    p.body.ry = wrap(ang);
    p.body.y = 0.15;
    const k = smooth(clamp01(t / 0.35));
    p.la.z = 1.35 * k + 0.05 * sin(t * 13); p.ra.z = -1.35 * k - 0.05 * sin(t * 13);
    p.la.x = -0.12 * k; p.ra.x = -0.12 * k;
    p.ll.x = 0.35 * k; p.ll.z = 0.25 * k;
    p.head.x = 0.08;
    p.upper.x = 0.04;
  },
  clap(p, t) {
    const u = (t * 2.5) % 1;
    const apart = Math.sin(PI * u) ** 0.8;
    const hit = 1 - apart;
    p.la.x = 1.3; p.ra.x = 1.3;
    p.la.z = -0.42 + 0.48 * apart; p.ra.z = 0.42 - 0.48 * apart;
    p.bend.la = p.bend.ra = 0.35;
    p.upper.x = -0.04 * hit;
    p.head.x = -0.06 * hit + 0.04;
    p.body.y = 0.04 * apart;
    p.head.y = 0.06 * sin(t * 1.3);
  },
  robotdance(p, t) {
    // ostre przejścia między pozami i drobne "dobicie" na końcu ruchu
    const POSES: number[][] = [
      // la.x, la.z, ra.x, ra.z, upper.y, head.y, body.y, ll.x, rl.x
      [HOLD, 0, 0.05, -0.05, 0.3, -0.3, 0, 0, 0],
      [0.05, 0.05, HOLD, 0, -0.3, 0.3, 0, 0, 0],
      [0, HOLD, 0, -HOLD, 0, 0, -0.08, 0, 0],
      [PI, 0.1, 0, -HOLD, 0, 0.35, 0, 0.25, 0],
      [HOLD, 0, HOLD, 0, 0.3, 0, 0, 0, 0],
      [0, HOLD, PI, -0.1, 0, -0.35, 0, 0, 0.25],
      [0.1, 0.05, 0.1, -0.05, -0.3, 0.3, -0.08, 0.3, 0],
      [HOLD, -0.1, HOLD, 0.1, 0, 0, 0, 0, 0],
    ];
    const step = 0.36;
    const i = Math.floor(t / step);
    const l = t - i * step;
    const a = POSES[(i + POSES.length - 1) % POSES.length], b = POSES[i % POSES.length];
    const k = i === 0 ? smooth(clamp01(l / 0.15)) : easeOutBack(clamp01(l / 0.11));
    const v = (j: number) => a[j] + (b[j] - a[j]) * k;
    p.la.x = v(0); p.la.z = v(1); p.ra.x = v(2); p.ra.z = v(3);
    p.upper.y = v(4); p.head.y = v(5); p.body.y = v(6); p.ll.x = v(7); p.rl.x = v(8);
    // ręka podniesiona do pionu "łamie się" w łokciu pod kątem prostym, jak u robota
    p.bend.la = p.la.x > 2 ? HOLD : 0; p.bend.ra = p.ra.x > 2 ? HOLD : 0;
    p.bend.ll = p.ll.x > 0.1 ? 0.6 : 0; p.bend.rl = p.rl.x > 0.1 ? 0.6 : 0;
  },
  floss(p, t) {
    const ph = t * TAU * 1.35;
    const side = sin(ph);
    // ręce razem na boki (ręka przechodząca przed ciałem jest z przodu), biodra w przeciwną stronę
    p.la.x = -0.5 * side; p.ra.x = 0.5 * side;
    p.la.z = 0.12 + 0.55 * side; p.ra.z = -0.12 + 0.55 * side;
    p.body.x = -0.3 * side;
    p.ll.z = 0.15 * side; p.rl.z = 0.15 * side;
    p.bend.ll = p.bend.rl = 0.12;
    p.upper.z = 0.15 * side;
    p.body.y = -2 * (1 - cos(0.15 * side)) + 0.04 * Math.abs(cos(ph));
    p.head.z = -0.08 * side;
  },
  bow(p, t, g) {
    const u = t % 3.4;
    const bend = key(u, [[0, 0], [0.18, -0.08, easeOut], [0.85, 1, smooth], [1.85, 1], [2.55, 0, smooth], [3.4, 0]]);
    p.upper.x = -0.85 * bend;
    p.head.x = -0.22 * Math.max(0, bend);
    p.ra.x = 0.1 + 0.7 * bend; p.ra.z = 0.55 * bend;
    p.bend.ra = 1.2 * bend;
    p.la.x = -0.35 * bend; p.la.z = 0.05 - 0.12 * bend;
    breathe(p, g, 0.5);
  },
  jumpjacks(p, t) {
    const u = (t % 1.0) / 1.0;
    const open = 0.5 - 0.5 * cos(TAU * u);
    const v = (u * 2) % 1;
    p.la.z = 0.1 + 2.6 * open; p.ra.z = -0.1 - 2.6 * open;
    p.la.x = 0.1 * open; p.ra.x = 0.1 * open;
    p.ll.z = 0.34 * open; p.rl.z = -0.34 * open;
    p.bend.ll = p.bend.rl = 0.3 * pulse(v, 6);
    p.body.y = 0.38 * arc(v) - 2 * (1 - cos(0.34 * open)) - 0.05 * pulse(v, 6);
    p.upper.x = -0.06 * pulse(v, 6);
    p.head.x = 0.04 * open;
  },
  zombie(p, t) {
    const f = TAU * 0.55;
    const w = sin(t * f);
    p.la.x = HOLD - 0.05 + 0.08 * sin(t * f + 1); p.ra.x = HOLD - 0.05 + 0.08 * sin(t * f + 2.5);
    p.la.z = -0.08; p.ra.z = 0.08;
    p.head.z = 0.3 + 0.06 * w;
    p.head.x = -0.15;
    p.upper.x = -0.15;
    p.upper.z = 0.05 * w;
    p.body.ry = 0.18 * sin(t * TAU * 0.3);
    p.body.rz = 0.04 * w;
    p.ll.x = 0.28 * Math.max(0, w); p.rl.x = 0.28 * Math.max(0, -w);
    // powłóczenie nogami i bezwładnie zwisające dłonie
    p.bend.ll = 0.35 * Math.max(0, w); p.bend.rl = 0.35 * Math.max(0, -w);
    p.bend.la = 0.25; p.bend.ra = 0.25;
    p.body.y = -0.06 * Math.abs(w);
  },
};

function sitBase(p: RigPose) {
  p.body.y = BODY.sitY;
  p.ll.x = HOLD; p.rl.x = HOLD;
  p.ll.z = 0.04; p.rl.z = -0.04;
}

/** stany, w których ręka nie trzyma narzędzia przed sobą */
const NO_HOLD = new Set<Anim>(["sit", "seated", "wave", "drive", "skate", "swim", "dead", "ragdoll", "flip", "spin", "jumpjacks", "floss", "robotdance", "clap", "cheer", "dance", "bow"]);
/** stany, w których lewa dłoń trzyma talerz / miskę (jedzenie z przedmiotem w lewej dłoni) */
const LEFT_HOLD = new Set<Anim>(["idle", "walk", "jump", "fall", "seated", "sit", "point", "drive"]);
/** gdzie lewa dłoń trzyma talerz: względem ust (x w lewo, y w dół, z przed sobą) - talerz pod brodą, bliżej środka ciała */
const LEFT_HOLD_AT: V3 = [0.4, -1.3, -0.95];
const leftHoldCache = new WeakMap<BodyDef, { x: number; y: number; z: number; bend: number }>();
/** lewa ręka z talerzem dla danego ciała (kąty z łokciem; R6 prostuje rękę w to samo miejsce) */
function leftHoldPose(body: BodyDef) {
  let h = leftHoldCache.get(body);
  if (h) return h;
  const p = restPose();
  p.body.pivot = body.pivot;
  p.la.x = 35 * DEG; p.la.y = 25 * DEG; p.bend.la = 62 * DEG;
  const f = rigFrames(p, body);
  const m = mouthPoint(f, body);
  const target: V3 = [LEFT_HOLD_AT[0], m[1] + LEFT_HOLD_AT[1], m[2] + LEFT_HOLD_AT[2]];
  const s = aimBent(armBones(f, body, "la"), target);
  const e = eulerOf(mulM(tr(f.torso.R), s.L));
  h = { x: e.x, y: e.y, z: e.z, bend: s.bend };
  leftHoldCache.set(body, h);
  return h;
}
const AIRBORNE = new Set<Anim>(["jump", "fall"]);

/** czas przejścia (s) między stanami */
function blendTime(from: string, to: string): number {
  const [fa, fact] = from.split("|"), [ta, tact] = to.split("|");
  if (fa === ta) return fact !== tact ? (tact ? 0.06 : 0.14) : 0.18;
  if (ta === "dead" || ta === "ragdoll") return 0.1;
  if (ta === "jump") return 0.12;
  if (ta === "fly" || fa === "fly") return 0.3;
  if (ta === "climb" || fa === "climb") return 0.18;
  if (ta === "fall") return fa === "jump" ? 0.4 : 0.25;
  if (AIRBORNE.has(fa as Anim)) return 0.14;
  if (ta === "walk") return 0.2;
  if (fa === "walk") return 0.28;
  if (ta === "swim" || fa === "swim") return 0.4;
  if (ta === "sit" || ta === "seated" || ta === "drive" || fa === "sit" || fa === "seated" || fa === "drive") return 0.35;
  return 0.3;
}

/** trwający ruch narzędzia: gotowy (type) albo własny z edytora (clip), postęp 0-1 */
interface ActionState { type: ActionAnim | null; clip: ActionClip; t: number; key: string }

/** Liczy pozę postaci klatka po klatce: stan (anim), akcje narzędzi, animacje z edytora i płynne przejścia. */
export class AvatarAnimator {
  /** wynik: poza do narysowania */
  readonly pose: RigPose = restPose();
  private work: RigPose = restPose();
  private target = new Float64Array(N);
  private out = new Float64Array(N);
  private vel = new Float64Array(N);
  private off = new Float64Array(N);
  private offVel = new Float64Array(N);
  private omega = 0;
  private sig = "";
  private cur: Anim = "idle";
  private stateT = 0;
  private g: number;
  private action: ActionState | null = null;
  private custom: { anim: AnimDef; t: number; joints: Set<Joint>; usesY: boolean; seq: number } | null = null;
  private customSeq = 0;
  private started = false;
  /** ciało (shared/rig.ts) - środek ciężkości i wysokość siedzenia */
  private bodyDef: BodyDef = CLASSIC_BODY;
  /** punkty trzymanego przedmiotu (gdzie gryźć, skąd nabierać) - do sięgania do ust i talerza */
  private held: HeldItem | null = null;
  /** podgląd w edytorze: ruch zatrzymany w chwili q (bez upływu czasu) */
  private frozen = false;
  /** mina twarzy z bieżącej klatki animacji z edytora (null = animacja jej nie ustawia) */
  face: FaceExprId | null = null;

  constructor(seed = 0) {
    this.g = seed;
  }

  setBody(b: BodyDef) {
    this.bodyDef = b;
  }

  /** przedmiot w dłoniach (null = zwykłe narzędzie bez sięgania) */
  setHeld(h: HeldItem | null) {
    this.held = h;
  }

  /** ruch narzędzia: gotowy (`type`) albo podany wprost (`clip`, np. własny z edytora animacji) */
  playAction(type: ActionAnim | null | undefined, clip?: ActionClip | null, key?: string) {
    this.frozen = false;
    if (clip) {
      this.action = { type: isActionAnim(type) ? type : null, clip, t: 0, key: key ?? "c" };
      return;
    }
    // nieznany ruch (np. z nowszego serwera) - bez akcji, zamiast psuć pozę
    if (!isActionAnim(type)) return;
    const c = clipFor(type, !!this.bodyDef.stiff);
    if (c) this.action = { type, clip: c, t: 0, key: type };
  }

  /** podgląd ruchu w chwili q (0-1) bez upływu czasu (edytor animacji); null = koniec podglądu */
  previewAction(clip: ActionClip | null, q = 0) {
    if (!clip) {
      if (this.frozen) this.action = null;
      this.frozen = false;
      return;
    }
    this.frozen = true;
    this.action = { type: null, clip, t: Math.max(0, Math.min(1, q)), key: "preview" };
  }

  /** postęp trwającego ruchu (do znikania kęsów): q 0-1 i chwile gryza / nabrania; null = bez ruchu */
  useState(): { q: number; bite: number; take: number } | null {
    const a = this.action;
    if (!a) return null;
    const bite = a.clip.bite ?? 0.5;
    return { q: a.t, bite, take: a.clip.take ?? bite };
  }

  /** animacja z edytora (null = stop) */
  playCustom(anim: AnimDef | null) {
    if (!anim) {
      this.custom = null;
      return;
    }
    const joints = new Set<Joint>();
    let usesY = false;
    for (const k of anim.keyframes) {
      for (const j of JOINTS) if (k.pose.joints[j]) joints.add(j);
      if (k.pose.y) usesY = true;
    }
    if (anim.mask?.length) for (const j of [...joints]) if (!anim.mask.includes(j)) joints.delete(j);
    if (anim.mask?.length) for (const j of anim.mask) joints.add(j);
    // klatki z samym zgięciem łokcia / kolana też ruszają tę kończynę
    if (!anim.mask?.length) for (const k of anim.keyframes) for (const j of Object.keys(k.pose.bend ?? {})) if ((JOINTS as string[]).includes(j)) joints.add(j as Joint);
    this.custom = { anim, t: 0, joints, usesY, seq: ++this.customSeq };
  }

  /** Jeden krok animacji. `tool` = postać trzyma narzędzie, `still` = poza na sztywno z edytora (bez przejść) */
  update(dt: number, anim: Anim, tool: boolean, still: Pose | null = null): RigPose {
    dt = Math.max(0, Math.min(dt, 0.1));
    BODY = this.bodyDef;
    this.face = still?.face ?? null;
    this.g += dt;
    if (anim !== this.cur) {
      this.cur = anim;
      this.stateT = 0;
    } else this.stateT += dt;
    const a = this.action;
    if (a && !this.frozen) {
      a.t += dt / Math.max(0.05, a.clip.time);
      if (a.t >= 1) this.action = null;
    }
    const c = this.custom;
    if (c) {
      c.t += dt * (c.anim.speed ?? 1);
      if (!c.anim.loop && c.t >= c.anim.duration) this.custom = null;
    }
    if (this.custom && !still) this.face = samplePose(this.custom.anim, this.custom.t).face ?? null;
    // mina z ruchu jedzenia (otwarte usta przed gryzem, zadowolenie po)
    if (this.action?.clip.face && !still) this.face = clipFace(this.action.clip, this.action.t) ?? this.face;
    const hold = tool && !NO_HOLD.has(anim);
    const holdLeft = tool && !!this.held?.pick && LEFT_HOLD.has(anim);
    const sig = still ? "still" : `${anim}|${this.action?.key ?? ""}|${hold ? 1 : 0}${holdLeft ? "L" : ""}|${this.custom ? this.custom.seq : ""}`;

    this.evalTarget(this.target, anim, this.stateT, this.g, hold, holdLeft, still);
    if (!this.started || still) {
      // pierwsza klatka albo poza z edytora: dokładnie to, co trzeba, bez przejścia
      this.started = true;
      this.out.set(this.target);
      this.vel.fill(0);
      this.off.fill(0);
      this.offVel.fill(0);
      this.sig = sig;
      unflatten(this.out, this.pose);
      if (this.bodyDef.stiff) for (const k of LIMB_KEYS) this.pose.bend[k] = 0;
      return this.pose;
    }
    if (sig !== this.sig) {
      const T = blendTime(this.sig, sig);
      this.sig = sig;
      this.omega = 6 / T;
      // prędkość nowej animacji w chwili przejścia (żeby nie wytracać ruchu, który już trwa)
      const ahead = new Float64Array(N);
      this.evalTarget(ahead, anim, this.stateT + 1 / 60, this.g + 1 / 60, hold, holdLeft, null, 1 / 60);
      for (let i = 0; i < N; i++) {
        let d = this.out[i] - this.target[i];
        let tv = (ahead[i] - this.target[i]) * 60;
        if (!LINEAR.has(i)) {
          d = wrap(d);
          tv = wrap(tv / 60) * 60;
        }
        this.off[i] = d;
        this.offVel[i] = Math.max(-20, Math.min(20, this.vel[i] - tv));
      }
    }
    // wygaszanie różnicy: sprężyna krytycznie tłumiona (ciągła pozycja i prędkość)
    const w = this.omega;
    const e = Math.exp(-w * dt);
    for (let i = 0; i < N; i++) {
      const x0 = this.off[i], v0 = this.offVel[i];
      if (x0 === 0 && v0 === 0) continue;
      const j1 = v0 + x0 * w;
      this.off[i] = e * (x0 + j1 * dt);
      this.offVel[i] = e * (v0 - j1 * w * dt);
      if (Math.abs(this.off[i]) < 1e-5 && Math.abs(this.offVel[i]) < 1e-4) this.off[i] = this.offVel[i] = 0;
    }
    for (let i = 0; i < N; i++) {
      const v = this.target[i] + this.off[i];
      if (dt > 0) {
        const d = LINEAR.has(i) ? v - this.out[i] : wrap(v - this.out[i]);
        this.vel[i] = d / dt;
      }
      this.out[i] = v;
    }
    unflatten(this.out, this.pose);
    const p = this.pose, body = this.bodyDef, held = tool ? this.held : null;
    const act = this.action;
    const r = p.reach;
    const reaching = !!held && (r.mouth > 1e-3 || r.pick > 1e-3 || r.lhand > 1e-3 || (!!act && clipReaches(act.clip)));
    if (body.stiff) {
      // R6 bez łokci: ręka zgięta w ruchu jedzenia prostuje się i celuje w to samo miejsce (przedmiot zostaje obrócony tak samo)
      if (reaching) stiffenArm(p, body, "ra");
      if (holdLeft || r.lhand > 1e-3) stiffenArm(p, body, "la");
      for (const k of LIMB_KEYS) p.bend[k] = 0;
    } else {
      // łokieć i kolano nie zginają się w drugą stronę (także w trakcie przejścia sprężyną)
      for (const k of LIMB_KEYS) p.bend[k] = clampBend(p.bend[k]);
    }
    // picie / jedzenie na innym ciele niż klasyczne: dłoń dosięga ust tego ciała (płynnie na początku i końcu ruchu)
    if (act && act.type && tool && body !== CLASSIC_BODY && MOUTH_ACTIONS.has(act.type) && act.key === act.type) {
      const k = Math.max(0, Math.min(1, act.t / 0.15, (1 - act.t) / 0.15));
      reachMouth(p, body, k * k * (3 - 2 * k));
    }
    // jedzenie po swojemu: kęs do ust / nabieranie z talerza / lewa dłoń na przedmiocie - dokładnie dla tego ciała
    if (held && reaching) solveReach(p, body, held);
    return p;
  }

  /** poza docelowa (bez przejść) w chwili t stanu i czasie globalnym g */
  private evalTarget(o: Float64Array, anim: Anim, t: number, g: number, hold: boolean, holdLeft: boolean, still: Pose | null, ahead = 0) {
    const p = this.work;
    resetPose(p);
    if (still) {
      applyEditorPose(p, still, null, true);
      flatten(p, o);
      return;
    }
    (CLIPS[anim] ?? CLIPS.idle)(p, t, g);
    // R6 bez kolan siada jak dawniej: nogi wyciągnięte przed siebie
    if (anim === "sit") this.bodyDef.stiff ? stiffSit(p) : feetOnFloor(p, this.bodyDef);
    if (hold) {
      // narzędzie w prawej ręce: ręka przed sobą (prosto - celowanie i chwyt jak dawniej), lekko kołysze się w rytm kroków
      const bob = anim === "walk" ? 0 : 0.02 * sin(g * 1.8);
      p.ra.x = HOLD + bob;
      p.ra.y = 0;
      p.ra.z = 0;
      p.bend.ra = 0;
    }
    if (holdLeft) {
      // talerz / miska w lewej dłoni: przedramię poziomo przed piersią, lekko kołysze się w rytm oddechu
      const bob = anim === "walk" ? 0.03 * sin(g * WALK_W) : 0.015 * sin(g * 1.7);
      const lh = leftHoldPose(this.bodyDef);
      p.la.x = lh.x + bob;
      p.la.y = lh.y;
      p.la.z = lh.z;
      p.bend.la = lh.bend;
    }
    // animacja o niskim priorytecie jest pod ruchem narzędzia (zamach, strzał), reszta go nadpisuje
    const under = (this.custom?.anim.priority ?? 2) < 2;
    if (under) this.applyCustom(p, ahead);
    const a = this.action;
    if (a) applyClip(p, a.clip, clamp01(a.t + (this.frozen ? 0 : ahead / Math.max(0.05, a.clip.time))));
    if (!under) this.applyCustom(p, ahead);
    flatten(p, o);
  }

  /** animacja z edytora na wierzchu ruchu bazowego, z wagą (0 = tylko ruch bazowy, 1 = tylko animacja) */
  private applyCustom(p: RigPose, ahead: number) {
    const c = this.custom;
    if (!c) return;
    const w = c.anim.weight ?? 1;
    if (w >= 1) return applyEditorPose(p, samplePose(c.anim, c.t + ahead), c.joints, c.usesY);
    const base = new Float64Array(N);
    flatten(p, base);
    applyEditorPose(p, samplePose(c.anim, c.t + ahead), c.joints, c.usesY);
    const mixed = new Float64Array(N);
    flatten(p, mixed);
    for (let i = 0; i < N; i++) mixed[i] = base[i] + (LINEAR.has(i) ? mixed[i] - base[i] : wrap(mixed[i] - base[i])) * w;
    unflatten(mixed, p);
  }
}

/** siad na ziemi na ciele z długimi nogami: podnosi postać tak, żeby stopy nie wchodziły pod podłogę */
function feetOnFloor(p: RigPose, body: BodyDef) {
  let low = 0;
  for (const s of limbSegments(rigFrames(p, body), body)) {
    if (s.limb !== "ll" && s.limb !== "rl") continue;
    const half = (Math.abs(s.R[3]) * s.size[0] + Math.abs(s.R[4]) * s.size[1] + Math.abs(s.R[5]) * s.size[2]) / 2;
    low = Math.min(low, s.p[1] - half);
  }
  if (low < -0.25) p.body.y += -0.25 - low;
}

function stiffSit(p: RigPose) {
  const base = restPose();
  sitBase(base);
  p.ll.x = base.ll.x; p.rl.x = base.rl.x;
  p.ll.z = 0.08; p.rl.z = -0.08;
  p.la.x = 0.42; p.ra.x = 0.42;
}

/** Ruch narzędzia (zamach, strzał, picie...) z danych shared/toolAnim.ts w chwili q (0-1) na wierzchu pozy */
export function applyAction(p: RigPose, type: ActionAnim, q: number, stiff = false) {
  const clip = clipFor(type, stiff);
  if (clip) applyClip(p, clip, q);
}

/** Ruch z klatek (gotowy albo własny z edytora) w chwili q (0-1) na wierzchu pozy */
export function applyClip(p: RigPose, clip: ActionClip, q: number) {
  for (const { ch, add, v } of sampleClip(clip, q)) {
    if (ch === "body.y") {
      p.body.y = add ? p.body.y + v : v;
      continue;
    }
    if (ch === "mouth" || ch === "pick" || ch === "lhand") {
      p.reach[ch] = Math.max(0, Math.min(1, add ? p.reach[ch] + v : v));
      continue;
    }
    if (ch === "pick.x" || ch === "pick.y" || ch === "pick.z" || ch === "mouth.x" || ch === "mouth.y" || ch === "mouth.z") {
      const k = ((ch[0] === "p" ? "p" : "m") + ch[ch.length - 1]) as "px" | "py" | "pz" | "mx" | "my" | "mz";
      p.reach[k] = add ? p.reach[k] + v : v;
      continue;
    }
    const [k, axis] = ch.split(".") as ["la" | "ra" | "ll" | "rl" | "head" | "upper" | "tool" | "ltool", "x" | "y" | "z" | "bend"];
    if (axis === "bend") {
      const l = k as LimbKey;
      p.bend[l] = add ? p.bend[l] + v : v;
      continue;
    }
    p[k][axis] = add ? p[k][axis] + v : v;
  }
}

/** Poza z edytora animacji (stopnie). "Tułów" obraca całą postać wokół stóp, tak jak w edytorze. */
export function applyEditorPose(p: RigPose, pose: Pose, only: Set<Joint> | null, useY: boolean) {
  const has = (j: Joint) => !only || only.has(j);
  const set = (r: Rot3, j: Joint) => {
    if (!has(j)) return;
    const v = pose.joints[j] ?? [0, 0, 0];
    r.x = v[0] * DEG; r.y = v[1] * DEG; r.z = v[2] * DEG;
  };
  set(p.head, "head");
  set(p.la, "leftArm");
  set(p.ra, "rightArm");
  set(p.ll, "leftLeg");
  set(p.rl, "rightLeg");
  // łokcie i kolana: stara animacja bez zgięć trzyma kończyny prosto - jak dawniej
  for (const k of LIMB_KEYS) if (has(LIMB_JOINT[k])) p.bend[k] = clampBend((pose.bend?.[LIMB_JOINT[k]] ?? 0) * DEG);
  if (has("torso")) {
    const v = pose.joints.torso ?? [0, 0, 0];
    const b = p.body;
    b.rx = v[0] * DEG; b.ry = v[1] * DEG; b.rz = v[2] * DEG;
    b.pivot = 0;
    b.x = 0; b.z = 0;
    if (!useY) b.y = 0;
    p.upper.x = p.upper.y = p.upper.z = 0;
  }
  if (useY) p.body.y = pose.y ?? 0;
}

// ---- położenie części ciała (dla silników bez grafu sceny - Apex) ----
export type M3 = number[];
export type V3 = [number, number, number];
const rx3 = (a: number): M3 => [1, 0, 0, 0, cos(a), -sin(a), 0, sin(a), cos(a)];
const ry3 = (a: number): M3 => [cos(a), 0, sin(a), 0, 1, 0, -sin(a), 0, cos(a)];
const rz3 = (a: number): M3 => [cos(a), -sin(a), 0, sin(a), cos(a), 0, 0, 0, 1];
export function mulM(a: M3, b: M3): M3 {
  const o = new Array<number>(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
  return o;
}
const app = (m: M3, v: V3): V3 => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
/** obrót jak `rotation` w Babylonie: najpierw z, potem x, na końcu y */
export const eulerM = (r: Rot3): M3 => mulM(ry3(r.y), mulM(rx3(r.x), rz3(r.z)));

export interface PartFrame { R: M3; p: V3 }
/**
 * body = układ stóp (dla modeli .glb), reszta to środki brył.
 * la / ra / ll / rl = układ całej (wyprostowanej) kończyny: obrót w barku / biodrze, środek w połowie długości -
 * ten sam co przed dodaniem łokci, więc dodatki i stare obliczenia działają bez zmian.
 * laf / raf / llf / rlf = to samo dla części za łokciem / kolanem: obrót po zgięciu, środek tam, gdzie byłby środek
 * prostej kończyny o tym obrocie (dla ciała klasycznego to dokładnie łokieć / kolano); dłoń i stopa leżą w nim tak,
 * jak w prostej kończynie (HAND_GRIP).
 */
export interface RigFrames {
  body: PartFrame; torso: PartFrame; head: PartFrame;
  la: PartFrame; ra: PartFrame; ll: PartFrame; rl: PartFrame;
  laf: PartFrame; raf: PartFrame; llf: PartFrame; rlf: PartFrame;
}

/** Środki i obroty brył postaci w układzie postaci (stopy w 0, bez skali i obrotu całej postaci) */
export function rigFrames(p: RigPose, body: BodyDef = CLASSIC_BODY): RigFrames {
  const b = p.body;
  const Rb = eulerM({ x: b.rx, y: b.ry, z: b.rz });
  const base: V3 = [b.x, b.y + b.pivot, b.z];
  const inBody = (q: V3): V3 => add(base, app(Rb, [q[0], q[1] - b.pivot, q[2]]));
  const wy = body.waist[1];
  const Ru = mulM(Rb, eulerM(p.upper));
  const waist = inBody(body.waist);
  const inUpper = (q: V3): V3 => add(waist, app(Ru, [q[0] - body.waist[0], q[1] - wy, q[2] - body.waist[2]]));
  const Rh = mulM(Ru, eulerM(p.head));
  const neck = inUpper(body.neck);
  /** kończyna: obrót w nasadzie, zgięcie w łokciu / kolanie */
  const limb = (k: LimbKey): [PartFrame, PartFrame] => {
    const d = body.limbs[k];
    const arm = k === "la" || k === "ra";
    const R0 = arm ? Ru : Rb;
    const root = arm ? inUpper(d.root) : inBody(d.root);
    const L = mulM(R0, eulerM(p[k]));
    const half = d.size[1] / 2;
    const whole: PartFrame = { R: L, p: add(root, app(L, [0, -half, 0])) };
    const bend = p.bend[k];
    if (!bend) return [whole, whole];
    const L2 = mulM(L, rx3(bendSign(k) * bend));
    const elbow = add(root, app(L, [0, -d.upper, 0]));
    return [whole, { R: L2, p: add(elbow, app(L2, [0, d.upper - half, 0])) }];
  };
  const [la, laf] = limb("la"), [ra, raf] = limb("ra"), [ll, llf] = limb("ll"), [rl, rlf] = limb("rl");
  return {
    body: { R: Rb, p: inBody([0, 0, 0]) },
    torso: { R: Ru, p: inUpper(body.torsoCenter) },
    head: { R: Rh, p: add(neck, app(Rh, [0, body.headUp, 0])) },
    la, ra, ll, rl, laf, raf, llf, rlf,
  };
}

/** Bryły ciała do narysowania: segmenty kończyn z pozy (wspólne dla Apexa, obrysu, wybierania myszką i testów) */
export interface SegmentBox { limb: LimbKey; seg: "upper" | "lower"; R: M3; p: V3; size: V3 }
export function limbSegments(f: RigFrames, body: BodyDef = CLASSIC_BODY): SegmentBox[] {
  const out: SegmentBox[] = [];
  for (const k of LIMB_KEYS) {
    const d = body.limbs[k];
    const whole = f[k], fore = f[(k + "f") as "laf"];
    const len = d.size[1];
    const upCenter = len / 2 - d.upper / 2;
    const loCenter = len / 2 - d.upper - (len - d.upper) / 2;
    out.push({ limb: k, seg: "upper", R: whole.R, p: add(whole.p, app(whole.R, [0, upCenter, 0])), size: [d.size[0], d.upper, d.size[2]] });
    out.push({ limb: k, seg: "lower", R: fore.R, p: add(fore.p, app(fore.R, [0, loCenter, 0])), size: [d.size[0], len - d.upper, d.size[2]] });
  }
  return out;
}

/** "Przegub" w łokciu / kolanie: klocek obrócony o pół kąta zgięcia - wypełnia szczelinę po zewnętrznej stronie zgięcia */
export function jointFiller(f: RigFrames, k: LimbKey, bend: number, body: BodyDef = CLASSIC_BODY): PartFrame | null {
  if (Math.abs(bend) < 0.04) return null;
  const d = body.limbs[k];
  const whole = f[k];
  const elbow = add(whole.p, app(whole.R, [0, d.size[1] / 2 - d.upper, 0]));
  return { R: mulM(whole.R, rx3((bendSign(k) * bend) / 2)), p: elbow };
}

/** gdzie w układzie prawej ręki jest dłoń trzymająca narzędzie (koniec ręki, lekko z przodu) - ten sam punkt w obu silnikach */
export const HAND_GRIP: V3 = [0, -1, -0.1];

/**
 * Uchwyt narzędzia w układzie postaci: punkt (0,0,0) narzędzia (rączka, ToolPart "Handle") leży w dłoni na końcu prawej ręki
 * (podaj `raf` - część ręki za łokciem; przy prostej ręce to to samo co `ra`),
 * narzędzie jest wyprostowane względem ręki (-HOLD: przy ręce wyciągniętej przed siebie stoi pionowo) i obrócone
 * o obrót z animacji (`tool`, np. przechylenie kubka przy piciu). Apex rysuje narzędzie dokładnie tak (apex/avatar.ts).
 */
export function toolGrip(ra: PartFrame, tool: Rot3, body: BodyDef = CLASSIC_BODY): PartFrame {
  const p = add(ra.p, app(ra.R, body === CLASSIC_BODY ? HAND_GRIP : body.attach.grip));
  const R = mulM(ra.R, rx3(-HOLD));
  return { p, R: tool.x || tool.y || tool.z ? mulM(R, eulerM(tool)) : R };
}

// ---- sięganie do ust na innych ciałach (picie, jedzenie, mikstura) ----

/** ruchy, w których dłoń z przedmiotem idzie do ust */
export const MOUTH_ACTIONS: ReadonlySet<ActionAnim> = new Set<ActionAnim>(["drink", "eat", "use"]);
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scl = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len3 = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const norm = (a: V3): V3 => scl(a, 1 / (len3(a) || 1));
const tr = (m: M3): M3 => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
/** kąty (x, y, z) dla macierzy obrotu w kolejności jak eulerM (y * x * z) */
export function eulerOf(m: M3): Rot3 {
  const x = Math.asin(Math.max(-1, Math.min(1, -m[5])));
  return { x, y: Math.atan2(m[2], m[8]), z: Math.atan2(m[3], m[4]) };
}
/** usta w układzie postaci */
export function mouthPoint(f: RigFrames, body: BodyDef): V3 {
  return add(f.head.p, app(f.head.R, mouthLocal(body)));
}

/**
 * Ruchy picia i jedzenia są zapisane dla ciała klasycznego (kąty ręki). Na innym ciele (krótsze ręce, większa głowa, szersze barki)
 * ta sama ręka minęłaby usta - więc liczymy, gdzie przy ciele klasycznym jest dłoń względem ust (w układzie głowy) i jak jest
 * obrócony przedmiot, a potem ustawiamy prawą rękę tego ciała (bark + łokieć, dwa segmenty) tak, żeby dłoń była w tym samym
 * miejscu przy jego ustach, i obracamy przedmiot w dłoni tak, jak przy ciele klasycznym. `w` = waga (0 = bez zmian, 1 = całkiem).
 */
export function reachMouth(p: RigPose, body: BodyDef, w: number) {
  if (body === CLASSIC_BODY || w <= 0) return;
  const fc = rigFrames(p, CLASSIC_BODY);
  const gc = toolGrip(fc.raf, p.tool, CLASSIC_BODY);
  const headT = tr(fc.head.R);
  const off = app(headT, sub(gc.p, mouthPoint(fc, CLASSIC_BODY)));
  const fb = rigFrames(p, body);
  // cel dłoni i obrót przedmiotu względem głowy tego ciała
  const target = add(mouthPoint(fb, body), app(fb.head.R, off));
  const toolR = mulM(fb.head.R, mulM(headT, gc.R));
  const d = body.limbs.ra;
  const a = d.upper, b = d.size[1] - d.upper;
  const Ru = fb.torso.R;
  const shoulder = add(fb.ra.p, app(fb.ra.R, [0, d.size[1] / 2, 0]));
  // oś zgięcia łokcia: jak w obecnej pozie ręki (żeby łokieć szedł w tę samą stronę)
  const hinge0: V3 = [fb.ra.R[0], fb.ra.R[3], fb.ra.R[6]];
  const grip = body.attach.grip;
  let aim = target;
  let best: { L: M3; bend: number } | null = null;
  for (let it = 0; it < 3; it++) {
    const D = sub(aim, shoulder);
    const dh = norm(D);
    const reach = Math.max(Math.abs(a - b) + 1e-3, Math.min(a + b - 1e-3, len3(D)));
    const inner = Math.acos(Math.max(-1, Math.min(1, (a * a + b * b - reach * reach) / (2 * a * b))));
    const bend = Math.min(PI - inner, 2.6);
    const alpha = Math.acos(Math.max(-1, Math.min(1, (a * a + reach * reach - b * b) / (2 * a * reach))));
    let x = sub(hinge0, scl(dh, dot(hinge0, dh)));
    if (len3(x) < 1e-4) x = norm(cross(dh, [0, 1, 0]));
    x = norm(x);
    const perp = cross(x, dh);
    let bestErr = Infinity;
    for (const sgn of [1, -1]) {
      const u = add(scl(dh, Math.cos(alpha)), scl(perp, sgn * Math.sin(alpha)));
      const y = scl(u, -1);
      const z = cross(x, y);
      const L: M3 = [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
      const L2 = mulM(L, rx3(bend));
      const elbow = add(shoulder, scl(u, a));
      const end = add(elbow, app(L2, [0, -b, 0]));
      const err = len3(sub(end, aim));
      if (err < bestErr) {
        bestErr = err;
        best = { L, bend };
      }
    }
    // dłoń jest lekko przed osią przedramienia (grip z) - poprawiamy cel o tę różnicę i liczymy jeszcze raz
    const L2 = mulM(best!.L, rx3(best!.bend));
    const elbow = add(shoulder, app(best!.L, [0, -a, 0]));
    const hand = add(elbow, app(L2, [0, -b + (grip[1] + d.size[1] / 2), grip[2]]));
    const miss = sub(target, hand);
    if (len3(miss) < 1e-3) break;
    aim = add(aim, miss);
  }
  if (!best) return;
  const ra = eulerOf(mulM(tr(Ru), best.L));
  const L2 = mulM(best.L, rx3(best.bend));
  const tool = eulerOf(mulM(rx3(HOLD), mulM(tr(L2), toolR)));
  const mix = (from: number, to: number) => from + wrapAngle(to - from) * w;
  p.ra.x = mix(p.ra.x, ra.x);
  p.ra.y = mix(p.ra.y, ra.y);
  p.ra.z = mix(p.ra.z, ra.z);
  p.bend.ra = clampBend(p.bend.ra + (best.bend - p.bend.ra) * w);
  p.tool.x = mix(p.tool.x, tool.x);
  p.tool.y = mix(p.tool.y, tool.y);
  p.tool.z = mix(p.tool.z, tool.z);
}
const wrapAngle = (a: number) => a - TAU * Math.round(a / TAU);

// ---- jedzenie po swojemu: sięganie do ust, nabieranie z talerza, druga dłoń na przedmiocie - dla każdego ciała ----

/** jak daleko przed ustami ląduje kęs (żeby jedzenie dotykało ust, a nie wchodziło w głowę) */
export const MOUTH_GAP = 0.06;
/** dłoń w układzie przedramienia (część za łokciem) */
function gripOf(body: BodyDef, k: "la" | "ra"): V3 {
  const g = body === CLASSIC_BODY ? HAND_GRIP : body.attach.grip;
  return k === "la" ? [-g[0], g[1], g[2]] : g;
}

/**
 * Uchwyt przedmiotu w LEWEJ dłoni (talerz, miska) w układzie postaci: punkt w dłoni na końcu lewej ręki (`laf`),
 * obrót względem tułowia (talerz zostaje poziomo, gdy ręka się rusza) i obrót z animacji (`ltool`, np. miska przechylona do ust).
 */
export function leftGrip(f: RigFrames, ltool: Rot3, body: BodyDef = CLASSIC_BODY): PartFrame {
  const p = add(f.laf.p, app(f.laf.R, gripOf(body, "la")));
  return { p, R: ltool.x || ltool.y || ltool.z ? mulM(f.torso.R, eulerM(ltool)) : f.torso.R };
}

/** obrót najkrótszą drogą przenoszący kierunek a na kierunek b */
function rotBetween(a: V3, b: V3): M3 {
  const u = norm(a), v = norm(b);
  const c = Math.max(-1, Math.min(1, dot(u, v)));
  let ax = cross(u, v);
  const s = len3(ax);
  if (s < 1e-6) return c > 0 ? [1, 0, 0, 0, 1, 0, 0, 0, 1] : rotAxis(norm(Math.abs(u[0]) < 0.9 ? cross(u, [1, 0, 0]) : cross(u, [0, 1, 0])), PI);
  ax = scl(ax, 1 / s);
  return rotAxis(ax, Math.atan2(s, c));
}
function rotAxis(k: V3, a: number): M3 {
  const c = Math.cos(a), s = Math.sin(a), t = 1 - c;
  const [x, y, z] = k;
  return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
}

/** kości ręki k: bark, długości, oś zgięcia łokcia z obecnej pozy */
function armBones(f: RigFrames, body: BodyDef, k: "la" | "ra") {
  const d = body.limbs[k];
  const whole = f[k];
  const shoulder = add(whole.p, app(whole.R, [0, d.size[1] / 2, 0]));
  const g = gripOf(body, k);
  return {
    d, shoulder, g,
    a: d.upper,
    b: d.size[1] - d.upper,
    /** dłoń względem barku w układzie prostej ręki */
    v: [g[0], g[1] - d.size[1] / 2, g[2]] as V3,
    hinge: [whole.R[0], whole.R[3], whole.R[6]] as V3,
  };
}

/** układ kończyny, której oś -y idzie w kierunku dir, a oś zgięcia (x) jak najbliżej `hinge` */
function frameAlong(dir: V3, hinge: V3): M3 {
  const dh = norm(dir);
  let x = sub(hinge, scl(dh, dot(hinge, dh)));
  if (len3(x) < 1e-4) x = cross(dh, [0, 1, 0]);
  if (len3(x) < 1e-4) x = [1, 0, 0];
  x = norm(x);
  const y = scl(dh, -1);
  const z = cross(x, y);
  return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
}

/** prosta ręka (R6) celująca dłonią w punkt: zwraca układ ręki i położenie dłoni */
function aimStraight(bn: ReturnType<typeof armBones>, target: V3): { L: M3; hand: V3 } {
  // dłoń leży lekko przed osią ręki (grip z) - poprawka kąta
  const delta = Math.atan2(-bn.v[2], -bn.v[1]);
  const L0 = frameAlong(sub(target, bn.shoulder), bn.hinge);
  const L = mulM(L0, rx3(-delta));
  return { L, hand: add(bn.shoulder, app(L, bn.v)) };
}

/** ręka z łokciem: bark + łokieć tak, żeby dłoń była w punkcie (jak przy piciu na innych ciałach) */
function aimBent(bn: ReturnType<typeof armBones>, target: V3): { L: M3; bend: number; hand: V3 } {
  const { a, b, d, g } = bn;
  let aim = target;
  let best: { L: M3; bend: number } = { L: frameAlong(sub(target, bn.shoulder), bn.hinge), bend: 0 };
  let hand = target;
  for (let it = 0; it < 3; it++) {
    const D = sub(aim, bn.shoulder);
    const dh = norm(D);
    const reach = Math.max(Math.abs(a - b) + 1e-3, Math.min(a + b - 1e-3, len3(D)));
    const inner = Math.acos(Math.max(-1, Math.min(1, (a * a + b * b - reach * reach) / (2 * a * b))));
    const bend = Math.min(PI - inner, 2.6);
    const alpha = Math.acos(Math.max(-1, Math.min(1, (a * a + reach * reach - b * b) / (2 * a * reach))));
    let x = sub(bn.hinge, scl(dh, dot(bn.hinge, dh)));
    if (len3(x) < 1e-4) x = norm(cross(dh, [0, 1, 0]));
    x = norm(x);
    const perp = cross(x, dh);
    let bestErr = Infinity;
    for (const sgn of [1, -1]) {
      const u = add(scl(dh, Math.cos(alpha)), scl(perp, sgn * Math.sin(alpha)));
      const y = scl(u, -1);
      const z = cross(x, y);
      const L: M3 = [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
      const end = add(add(bn.shoulder, scl(u, a)), app(mulM(L, rx3(bend)), [0, -b, 0]));
      const err = len3(sub(end, aim));
      if (err < bestErr) {
        bestErr = err;
        best = { L, bend };
      }
    }
    // dłoń jest lekko przed osią przedramienia (grip z) - poprawiamy cel o tę różnicę i liczymy jeszcze raz
    const L2 = mulM(best.L, rx3(best.bend));
    const elbow = add(bn.shoulder, app(best.L, [0, -a, 0]));
    hand = add(elbow, app(L2, [0, -b + (g[1] + d.size[1] / 2), g[2]]));
    const miss = sub(target, hand);
    if (len3(miss) < 1e-3) break;
    aim = add(aim, miss);
  }
  return { ...best, hand };
}

/** wpisuje układ ręki (w układzie postaci) do pozy jako kąty względem górnej połowy ciała, z wagą w */
function setArm(p: RigPose, f: RigFrames, k: "la" | "ra", L: M3, bend: number, w: number) {
  const e = eulerOf(mulM(tr(f.torso.R), L));
  const mix = (from: number, to: number) => from + wrapAngle(to - from) * w;
  p[k].x = mix(p[k].x, e.x);
  p[k].y = mix(p[k].y, e.y);
  p[k].z = mix(p[k].z, e.z);
  p.bend[k] = p.bend[k] + (bend - p.bend[k]) * w;
}

/**
 * R6 (bez łokci): ręka, którą ruch zgina w łokciu, prostuje się i celuje dłonią tam, gdzie byłaby zgięta dłoń.
 * Przedmiot w prawej dłoni zostaje obrócony tak samo jak przy zgiętej ręce.
 */
export function stiffenArm(p: RigPose, body: BodyDef, k: "la" | "ra") {
  if (Math.abs(p.bend[k]) < 0.02) return;
  const f = rigFrames(p, body);
  const fore = k === "la" ? f.laf : f.raf;
  const bentHand = add(fore.p, app(fore.R, gripOf(body, k)));
  const itemR = k === "ra" ? toolGrip(f.raf, p.tool, body).R : null;
  const bn = armBones(f, body, k);
  const { L } = aimStraight(bn, bentHand);
  setArm(p, f, k, L, 0, 1);
  p.bend[k] = 0;
  if (itemR) {
    const t = eulerOf(mulM(rx3(HOLD), mulM(tr(L), itemR)));
    p.tool.x = t.x; p.tool.y = t.y; p.tool.z = t.z;
  }
}

/**
 * Sięganie w ruchu jedzenia, liczone dla tego ciała (wagi z kanałów pozy, płynnie 0-1):
 *  - mouth: kęs (punkt gryzienia przedmiotu z prawej dłoni) w ustach - dłoń tam, gdzie trzeba, przedmiot obrócony jak w ruchu,
 *  - pick: kęs w miejscu nabierania z przedmiotu w lewej dłoni (talerz, miska, sos),
 *  - lhand: lewa dłoń trzyma przedmiot z prawej (burger oburącz).
 * Na R6 (prosta ręka) dłoń wybiera miejsce na kole, z którego przedmiot sięga ust, a przedmiot obraca się do ust.
 */
export function solveReach(p: RigPose, body: BodyDef, held: HeldItem) {
  const r = p.reach;
  const stiff = !!body.stiff;
  const wm = Math.max(0, r.mouth), wp = held.pick ? Math.max(0, r.pick) : 0;
  const w = Math.min(1, Math.max(wm, wp));
  if (w > 1e-3) {
    const f = rigFrames(p, body);
    const g = toolGrip(f.raf, p.tool, body);
    const o = app(g.R, held.bite);
    const mouth = add(mouthPoint(f, body), app(f.head.R, [r.mx, r.my, r.mz - MOUTH_GAP]));
    let T = mouth;
    if (wp > 0 && held.pick) {
      // nabieranie ma pierwszeństwo: przy pick = 1 cel jest na talerzu, przy przejściu talerz -> usta płynnie między nimi
      const lg = leftGrip(f, p.ltool, body);
      const K = add(lg.p, app(lg.R, [held.pick[0] + r.px, held.pick[1] + r.py, held.pick[2] + r.pz]));
      // bez sięgania do ust cały cel na talerzu; przy pick = 1 też (nabieranie ma pierwszeństwo); pomiędzy płynnie
      const k = Math.min(1, wp / (wp + wm * (1 - Math.min(1, wp)) || 1));
      T = add(scl(mouth, 1 - k), scl(K, k));
    }
    const G0 = sub(T, o);
    const bn = armBones(f, body, "ra");
    let L: M3, bend = 0, hand: V3;
    if (!stiff) {
      const s = aimBent(bn, G0);
      L = s.L; bend = s.bend; hand = s.hand;
    } else {
      // prosta ręka: dłoń na sferze wokół barku; wybieramy punkt, z którego przedmiot sięga celu (sfera wokół celu), najbliżej G0
      const rr = len3(bn.v), ro = len3(o);
      const st = sub(T, bn.shoulder);
      const dd = len3(st);
      let want = G0;
      if (dd > 1e-6 && dd <= rr + ro && dd >= Math.abs(rr - ro)) {
        const u = scl(st, 1 / dd);
        const aa = (rr * rr - ro * ro + dd * dd) / (2 * dd);
        const hh = Math.sqrt(Math.max(0, rr * rr - aa * aa));
        const c = add(bn.shoulder, scl(u, aa));
        let v = sub(G0, c);
        v = sub(v, scl(u, dot(v, u)));
        if (len3(v) < 1e-6) v = cross(u, [0, 1, 0]);
        want = add(c, scl(norm(v), hh));
      }
      const s = aimStraight(bn, want);
      L = s.L; hand = s.hand;
    }
    // przedmiot obrócony jak w ruchu; gdy dłoń nie mogła stanąć dokładnie (R6, za daleko), obracamy go w stronę celu
    let R = g.R;
    const want = sub(T, hand);
    if (len3(want) > 1e-4 && len3(o) > 1e-4 && len3(sub(add(hand, o), T)) > 1e-3) R = mulM(rotBetween(o, want), g.R);
    const L2 = mulM(L, rx3(bend));
    const t = eulerOf(mulM(rx3(HOLD), mulM(tr(L2), R)));
    setArm(p, f, "ra", L, bend, w);
    const mix = (from: number, to: number) => from + wrapAngle(to - from) * w;
    p.tool.x = mix(p.tool.x, t.x);
    p.tool.y = mix(p.tool.y, t.y);
    p.tool.z = mix(p.tool.z, t.z);
    if (stiff) p.bend.ra = 0;
    else p.bend.ra = clampBend(p.bend.ra);
  }
  const wl = Math.min(1, Math.max(0, r.lhand));
  if (wl > 1e-3) {
    const f = rigFrames(p, body);
    const g = toolGrip(f.raf, p.tool, body);
    const S = add(g.p, app(g.R, held.support));
    const bn = armBones(f, body, "la");
    if (!stiff) {
      const s = aimBent(bn, S);
      setArm(p, f, "la", s.L, s.bend, wl);
      p.bend.la = clampBend(p.bend.la);
    } else {
      setArm(p, f, "la", aimStraight(bn, S).L, 0, wl);
      p.bend.la = 0;
    }
  }
}
