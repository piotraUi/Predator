// Ruchy postaci przy używaniu narzędzi (zamach, strzał, picie, jedzenie...) zapisane jako dane: kluczowe klatki kanałów pozy.
// Liczy je wspólny animator postaci (client/src/engine/avatarAnim.ts) dla obu silników (Apex i Babylon),
// a serwer bierze stąd czasy trwania (zużyty przedmiot znika z ręki dopiero po skończonym ruchu).
//
// Kanały (kąty w STOPNIACH, jak w edytorze animacji): la / ra / ll / rl = lewa / prawa ręka i noga, head = głowa,
// upper = górna połowa zginana w pasie, tool = obrót narzędzia w dłoni (względem zwykłego trzymania), body.y = przesunięcie ciała,
// ra.bend = zgięcie prawego łokcia (picie i jedzenie podnoszą rękę do ust zginając łokieć, jak prawdziwa ręka).
// Dodatnie x: ręka do przodu / w górę; głowa i tułów - odchylenie do tyłu. Ręka trzymająca narzędzie przed sobą ma ra.x = 90.
// `add: true` = dodaj do ruchu bazowego (oddech, chód), inaczej kanał jest ustawiany na wartość z klatek.
//
// Jedzenie "po swojemu" (sushi pałeczkami, burger oburącz, ramen z siorbaniem...) używa kanałów sięgania (0-1):
// mouth = kęs z prawej dłoni do ust, pick = nabierz z przedmiotu w lewej dłoni (talerz, miska), lhand = lewa dłoń na przedmiocie.
// Animator liczy je osobno dla każdego ciała (6 ciał, także R6 bez łokci) - jedzenie zawsze trafia do ust.
// ltool = obrót przedmiotu w lewej dłoni względem tułowia (0 = poziomo), pick.x/y/z = przesunięcie miejsca nabierania (miseczka z sosem),
// mouth.x/y/z = przesunięcie celu przy ustach w układzie głowy (przed brodą, wysoko nad miską) - dłoń zawsze względem ust tego ciała.
import type { ActionAnim, AnimDef, FaceExprId, Joint, ToolDef, ToolPart, ToolUseAnim } from "./types.ts";
import { JOINTS } from "./types.ts";
import { samplePose } from "./anim.ts";

export type Ease = "smooth" | "easeOut" | "easeIn" | "linear";
type Limb = "la" | "ra" | "ll" | "rl" | "head" | "upper" | "tool" | "ltool";
export type ReachChannel = "mouth" | "pick" | "lhand";
/** `.bend` = zgięcie łokcia / kolana (stopnie, 0 = prosto) */
export type ActionChannel = `${Limb}.${"x" | "y" | "z"}` | `${"la" | "ra" | "ll" | "rl"}.bend` | "body.y" | ReachChannel | `${"pick" | "mouth"}.${"x" | "y" | "z"}`;
/** klatka: [chwila 0-1 (ułamek czasu akcji), wartość, krzywa dojścia do tej klatki] */
export type ActionKey = [number, number, Ease?];
export interface ActionTrack {
  ch: ActionChannel;
  add?: boolean;
  keys: ActionKey[];
}
export interface ActionClip {
  /** czas trwania w sekundach */
  time: number;
  tracks: ActionTrack[];
  /** chwila gryza / łyka (0-1): wtedy znika kęs jedzenia; brak = 0.5 */
  bite?: number;
  /** chwila nabrania z lewej dłoni (0-1): wtedy znika kawałek z talerza; brak = jak gryz */
  take?: number;
  /** miny twarzy od chwili q (twarze animowane): otwarte usta przed gryzem, zadowolenie po */
  face?: [number, FaceExprId][];
}

const smooth = (x: number) => x * x * (3 - 2 * x);
const EASES: Record<Ease, (x: number) => number> = {
  smooth,
  linear: (x) => x,
  easeOut: (x) => 1 - (1 - x) ** 3,
  easeIn: (x) => x * x * x,
};

/** kanały w jednostkach (nie w stopniach) */
const LINEAR_CH = new Set<ActionChannel>(["body.y", "mouth", "pick", "lhand", "pick.x", "pick.y", "pick.z", "mouth.x", "mouth.y", "mouth.z"]);

const set = (ch: ActionChannel, keys: ActionKey[]): ActionTrack => ({ ch, keys });
const add = (ch: ActionChannel, keys: ActionKey[]): ActionTrack => ({ ch, add: true, keys });

/** Klatki pozy "przy ustach" wyliczone tak, żeby brzeg kubka / puszki trafiał w usta, a pięść nie wchodziła w głowę (patrz toolAnim.test.ts) */
const BASIC_CLIPS: Record<"swing" | "shoot" | "use" | "drink" | "eat", ActionClip> = {
  // zamach w górę z odchyleniem, szybkie cięcie w dół, wybrzmienie i powrót
  swing: {
    time: 0.35,
    tracks: [
      set("ra.x", [[0, 90], [0.32, 161.6, "easeOut"], [0.56, 41.3, "easeIn"], [1, 90]]),
      set("ra.z", [[0, 0], [0.32, -8.6], [0.56, 16, "easeIn"], [1, 0]]),
      add("upper.y", [[0, 0], [0.32, 13.8, "easeOut"], [0.56, -17.2, "easeIn"], [1, 0]]),
      add("upper.x", [[0, 0], [0.32, 3.4], [0.56, -6.9, "easeIn"], [1, 0]]),
      // zamach z ugiętym łokciem, cięcie prostą ręką
      set("ra.bend", [[0, 0], [0.32, 40, "easeOut"], [0.56, 0, "easeIn"], [1, 0]]),
      add("head.x", [[0, 0], [0.32, 2.9], [0.56, -3.4], [1, 0]]),
    ],
  },
  // odrzut: szybkie podbicie ręki i spokojny powrót
  shoot: {
    time: 0.18,
    tracks: [
      set("ra.x", [[0, 90], [0.15, 108.3, "easeOut"], [1, 90]]),
      set("ra.z", [[0, 0]]),
      add("upper.x", [[0, 0], [0.15, 2.9, "easeOut"], [1, 0]]),
      add("upper.y", [[0, 0], [0.15, -2.3, "easeOut"], [1, 0]]),
      add("head.x", [[0, 0], [0.15, 1.7, "easeOut"], [1, 0]]),
    ],
  },
  // do ust / do piersi (apteczka, mikstura), chwila przerwy, powrót
  use: {
    time: 0.6,
    tracks: [
      set("ra.x", [[0, 90], [0.35, 144.4], [0.65, 144.4], [1, 90]]),
      set("ra.z", [[0, 0], [0.35, 35.5], [0.65, 35.5], [1, 0]]),
      set("ra.bend", [[0, 0], [0.35, 30], [0.65, 30], [1, 0]]),
      add("head.x", [[0, 0], [0.35, 10.3], [0.65, 10.3], [1, 0]]),
      add("upper.x", [[0, 0], [0.35, 2.9], [0.65, 2.9], [1, 0]]),
    ],
  },
  // picie: puszka do ust (zgięty łokieć), przechylenie z odchyloną głową, trzy łyki, "aaach" i powrót
  drink: {
    time: 1.7,
    tracks: [
      set("ra.x", [[0, 90], [0.2, 70], [0.36, 75.4, "easeOut"], [0.48, 76.5], [0.6, 74.5], [0.72, 76.5], [0.8, 75.4], [0.88, 70, "easeIn"], [1, 90]]),
      set("ra.y", [[0, 0], [0.2, -30], [0.36, -45.9], [0.8, -45.9], [0.88, -30], [1, 0]]),
      set("ra.z", [[0, 0], [0.2, 8, "easeOut"], [0.36, 0.4], [0.8, 0.4], [0.88, 8], [1, 0]]),
      set("ra.bend", [[0, 0], [0.2, 30, "easeOut"], [0.36, 45.5], [0.48, 48], [0.6, 44], [0.72, 48], [0.8, 45.5], [0.88, 30, "easeIn"], [1, 0]]),
      set("tool.x", [[0, 0], [0.2, 69, "easeOut"], [0.88, 69], [1, 0]]),
      set("tool.z", [[0, 0], [0.2, -64, "easeOut"], [0.88, -64], [1, 0]]),
      add("head.x", [[0, 0], [0.2, 10], [0.36, 25, "easeOut"], [0.48, 21], [0.54, 26], [0.6, 21], [0.66, 26], [0.72, 21], [0.8, 25], [0.88, 6, "easeIn"], [0.94, -4], [1, 0]]),
      add("upper.x", [[0, 0], [0.2, 4], [0.36, 8], [0.8, 8], [0.88, 2], [0.94, -3], [1, 0]]),
      set("la.x", [[0, 0], [0.3, 8], [0.85, 8], [1, 0]]),
      set("la.z", [[0, 4], [0.3, 14], [0.85, 14], [1, 4]]),
    ],
  },
  // jedzenie: do ust (łokieć zgina się przy każdym gryzie), trzy gryzy (głowa i tułów pochylają się do jedzenia), przeżuwanie i powrót
  eat: {
    time: 1.5,
    tracks: [
      set("ra.x", [[0, 90], [0.2, 55, "easeOut"], [0.32, 48.1], [0.42, 52], [0.52, 48.1], [0.62, 52], [0.72, 48.1], [0.84, 55], [1, 90]]),
      set("ra.y", [[0, 0], [0.2, -30, "easeOut"], [0.32, -32.3], [0.84, -30], [1, 0]]),
      set("ra.z", [[0, 0]]),
      set("ra.bend", [[0, 0], [0.2, 45, "easeOut"], [0.32, 64.8], [0.42, 45], [0.52, 64.8], [0.62, 45], [0.72, 64.8], [0.84, 45], [1, 0]]),
      set("tool.x", [[0, 0], [0.2, 79, "easeOut"], [0.84, 79], [1, 0]]),
      set("tool.z", [[0, 0], [0.2, -79, "easeOut"], [0.84, -79], [1, 0]]),
      add("head.x", [[0, 0], [0.2, 2], [0.32, -12, "easeIn"], [0.42, 2], [0.52, -12, "easeIn"], [0.62, 2], [0.72, -12, "easeIn"], [0.84, 0], [1, 0]]),
      add("upper.x", [[0, 0], [0.32, -6, "easeIn"], [0.42, -1], [0.52, -6, "easeIn"], [0.62, -1], [0.72, -6, "easeIn"], [0.84, 0]]),
      // przeżuwanie: głowa lekko na boki
      add("head.z", [[0, 0], [0.42, 0], [0.47, 3], [0.52, -2], [0.62, 0], [0.67, 3], [0.72, -2], [0.84, 2], [0.92, -2], [1, 0]]),
      set("la.x", [[0, 0], [0.25, 25], [0.84, 25], [1, 0]]),
      set("la.z", [[0, 4], [0.25, -12], [0.84, -12], [1, 4]]),
    ],
  },
};

/** R6 (bez łokci): picie i jedzenie jak dawniej, samym barkiem */
const R6_CLIPS: Partial<Record<ActionAnim, ActionClip>> = {
  drink: {
    time: 1.7,
    tracks: [
      set("ra.x", [[0, 90], [0.2, 75], [0.36, 110, "easeOut"], [0.48, 112], [0.6, 108], [0.72, 112], [0.8, 110], [0.88, 75, "easeIn"], [1, 90]]),
      set("ra.y", [[0, 0], [0.2, 10], [0.88, 10], [1, 0]]),
      set("ra.z", [[0, 0], [0.2, 65, "easeOut"], [0.36, 60], [0.8, 60], [0.88, 65], [1, 0]]),
      set("tool.x", [[0, 0], [0.2, 70, "easeOut"], [0.88, 70], [1, 0]]),
      set("tool.z", [[0, 0], [0.2, -40, "easeOut"], [0.88, -40], [1, 0]]),
      add("head.x", [[0, 0], [0.2, 10], [0.36, 25, "easeOut"], [0.48, 21], [0.54, 26], [0.6, 21], [0.66, 26], [0.72, 21], [0.8, 25], [0.88, 6, "easeIn"], [0.94, -4], [1, 0]]),
      add("upper.x", [[0, 0], [0.2, 4], [0.36, 8], [0.8, 8], [0.88, 2], [0.94, -3], [1, 0]]),
      set("la.x", [[0, 0], [0.3, 8], [0.85, 8], [1, 0]]),
      set("la.z", [[0, 4], [0.3, 14], [0.85, 14], [1, 4]]),
    ],
  },
  eat: {
    time: 1.5,
    tracks: [
      set("ra.x", [[0, 90], [0.2, 80, "easeOut"], [0.32, 75], [0.42, 80], [0.52, 75], [0.62, 80], [0.72, 75], [0.84, 80], [1, 90]]),
      set("ra.y", [[0, 0], [0.2, -30, "easeOut"], [0.32, -40], [0.42, -30], [0.52, -40], [0.62, -30], [0.72, -40], [0.84, -30], [1, 0]]),
      set("ra.z", [[0, 0], [0.2, 20, "easeOut"], [0.32, 5], [0.42, 20], [0.52, 5], [0.62, 20], [0.72, 5], [0.84, 20], [1, 0]]),
      set("tool.x", [[0, 0], [0.2, 80, "easeOut"], [0.84, 80], [1, 0]]),
      set("tool.z", [[0, 0], [0.2, -40, "easeOut"], [0.84, -40], [1, 0]]),
      add("head.x", [[0, 0], [0.2, 2], [0.32, -12, "easeIn"], [0.42, 2], [0.52, -12, "easeIn"], [0.62, 2], [0.72, -12, "easeIn"], [0.84, 0], [1, 0]]),
      add("upper.x", [[0, 0], [0.32, -6, "easeIn"], [0.42, -1], [0.52, -6, "easeIn"], [0.62, -1], [0.72, -6, "easeIn"], [0.84, 0]]),
      // przeżuwanie: głowa lekko na boki
      add("head.z", [[0, 0], [0.42, 0], [0.47, 3], [0.52, -2], [0.62, 0], [0.67, 3], [0.72, -2], [0.84, 2], [0.92, -2], [1, 0]]),
      set("la.x", [[0, 0], [0.25, 25], [0.84, 25], [1, 0]]),
      set("la.z", [[0, 4], [0.25, -12], [0.84, -12], [1, 4]]),
    ],
  },
};

// ---------- jedzenie po swojemu: klatki pisane jak pozy, obrót przedmiotu względem ciała ----------

/** obroty 3x3 (wierszami), kolejność jak eulerM w animatorze: y * x * z */
type M3 = number[];
const D2R = Math.PI / 180;
const mul3 = (a: M3, b: M3): M3 => {
  const o = new Array<number>(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
  return o;
};
const rxm = (a: number): M3 => [1, 0, 0, 0, Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a)];
const rym = (a: number): M3 => [Math.cos(a), 0, Math.sin(a), 0, 1, 0, -Math.sin(a), 0, Math.cos(a)];
const rzm = (a: number): M3 => [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0, 0, 0, 1];
const eul = (x: number, y: number, z: number): M3 => mul3(rym(y * D2R), mul3(rxm(x * D2R), rzm(z * D2R)));
const tr3 = (m: M3): M3 => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
/** kąty (stopnie) macierzy w kolejności y * x * z */
const eulDeg = (m: M3): [number, number, number] => [Math.asin(Math.max(-1, Math.min(1, -m[5]))) / D2R, Math.atan2(m[2], m[8]) / D2R, Math.atan2(m[3], m[4]) / D2R];

/** kanał klatki jedzenia: zwykły kanał albo obrót przedmiotu w prawej dłoni względem tułowia (item.*, 0 = prosto przed sobą) */
type FoodCh = ActionChannel | "item.x" | "item.y" | "item.z";
type FoodFrame = [number, Partial<Record<FoodCh, number>>, Ease?];
/** wartości w spoczynku (poza trzymania): prawa ręka przed sobą, reszta 0 */
const REST: Partial<Record<FoodCh, number>> = { "ra.x": 90 };
const isAdd = (ch: FoodCh, leftAdd: boolean) => ch.startsWith("head.") || ch.startsWith("upper.") || ch === "body.y" || (leftAdd && ch.startsWith("la."));

/**
 * Ruch jedzenia z klatek-póz. Obrót przedmiotu podajemy względem tułowia (item.x/y/z) - zamieniamy go na obrót w dłoni
 * (tool.*) z kątów ręki ciała wzorcowego (klasyczne z łokciem); animator na każdym ciele utrzymuje ten sam obrót względem tułowia.
 * `leftAdd` = lewa ręka trzyma talerz (poza z animatora), klatki tylko ją lekko poprawiają.
 */
function food(time: number, bite: number, frames: FoodFrame[], o: { leftAdd?: boolean; take?: number; face?: [number, FaceExprId][]; extra?: ActionTrack[] } = {}): ActionClip {
  const leftAdd = !!o.leftAdd;
  const chs = new Set<FoodCh>();
  for (const [, v] of frames) for (const k of Object.keys(v) as FoodCh[]) chs.add(k);
  const track = (ch: FoodCh): ActionKey[] => {
    const rest = isAdd(ch, leftAdd) ? 0 : (REST[ch] ?? 0);
    const keys: ActionKey[] = [[0, rest]];
    for (const [q, v, e] of frames) if (v[ch] !== undefined && q > 0 && q < 1) keys.push(e ? [q, v[ch]!, e] : [q, v[ch]!]);
    keys.push([1, rest]);
    return keys;
  };
  const tracks: ActionTrack[] = [];
  for (const ch of chs) if (!ch.startsWith("item.")) tracks.push({ ch: ch as ActionChannel, ...(isAdd(ch, leftAdd) ? { add: true } : {}), keys: track(ch) });
  // obrót przedmiotu: w klatkach z item.* liczymy obrót w dłoni z kątów ręki w tej chwili
  if ([...chs].some((c) => c.startsWith("item."))) {
    const val = (ch: FoodCh, q: number) => sampleKeys(track(ch), q);
    const tool: [ActionKey[], ActionKey[], ActionKey[]] = [[[0, 0]], [[0, 0]], [[0, 0]]];
    for (const [q, v, e] of frames) {
      if (q <= 0 || q >= 1 || (v["item.x"] === undefined && v["item.y"] === undefined && v["item.z"] === undefined)) continue;
      const L2 = mul3(eul(val("ra.x", q), val("ra.y", q), val("ra.z", q)), rxm(val("ra.bend", q) * D2R));
      const deg = eulDeg(mul3(rxm(Math.PI / 2), mul3(tr3(L2), eul(val("item.x", q), val("item.y", q), val("item.z", q)))));
      deg.forEach((d, i) => {
        // ciągłość: ten sam kąt najbliżej poprzedniej klatki (bez obrotu "na około")
        const prev = tool[i][tool[i].length - 1][1];
        const v2 = d + 360 * Math.round((prev - d) / 360);
        tool[i].push(e ? [q, Math.round(v2 * 10) / 10, e] : [q, Math.round(v2 * 10) / 10]);
      });
    }
    (["tool.x", "tool.y", "tool.z"] as const).forEach((ch, i) => {
      const last = tool[i][tool[i].length - 1][1];
      tool[i].push([1, 360 * Math.round(last / 360)]);
      tracks.push({ ch, keys: tool[i] });
    });
  }
  return { time, bite, ...(o.take !== undefined ? { take: o.take } : {}), ...(o.face ? { face: o.face } : {}), tracks: [...tracks, ...(o.extra ?? [])] };
}

// typowe pozy prawej ręki na ciele wzorcowym (stopnie) - podpowiedź kształtu ruchu; dokładne miejsce dłoni liczy animator z sięgania
const MOUTH = { "ra.x": 22, "ra.y": -28, "ra.z": 0, "ra.bend": 118 };
const NEAR = { "ra.x": 32, "ra.y": -30, "ra.z": 0, "ra.bend": 96 };
const PICK = { "ra.x": 42, "ra.y": -42, "ra.z": 0, "ra.bend": 55 };
const BACK = { "ra.x": 65, "ra.bend": 45, mouth: 0, pick: 0 };
// lewa ręka na przedmiocie w prawej dłoni (oburącz)
const L_SUPPORT = { "la.x": 30, "la.y": 30, "la.z": 0, "la.bend": 105 };
// pałeczki / widelec: końcówki do talerza (w dół, w lewo) i do ust (w lewo, do tyłu)
const STICK_PICK = { "item.x": -22, "item.y": -55, "item.z": 0 };
const STICK_MOUTH = { "item.x": 12, "item.y": -118, "item.z": 0 };
/** kęs przy ustach (y, z = przesunięcie w układzie głowy: -y niżej, -z przed twarzą) */
const AT = (y = 0, z = 0, x = 0) => ({ mouth: 1, pick: 0, "mouth.x": x, "mouth.y": y, "mouth.z": z });
/** kęs w miejscu nabierania z przedmiotu w lewej dłoni (przesunięcie w układzie talerza) */
const PICKING = (x = 0, y = 0) => ({ pick: 1, mouth: 0, "pick.x": x, "pick.y": y });
/** przeżuwanie: głowa lekko na boki (od chwili q0 do q1) */
const chew = (q0: number, q1: number): FoodFrame[] => {
  const out: FoodFrame[] = [];
  const n = 4;
  for (let i = 1; i <= n; i++) out.push([q0 + ((q1 - q0) * i) / (n + 1), { "head.z": i % 2 ? 3 : -2.5 }]);
  out.push([q1, { "head.z": 0 }]);
  return out;
};
const byQ = (fs: FoodFrame[]) => fs.sort((a, b) => a[0] - b[0]).reduce<FoodFrame[]>((acc, f) => {
  // klatki z tą samą chwilą łączymy
  const last = acc[acc.length - 1];
  if (last && Math.abs(last[0] - f[0]) < 1e-9) last[1] = { ...last[1], ...f[1] };
  else acc.push([f[0], { ...f[1] }, f[2]]);
  return acc;
}, []);
const smile = (wow: number, bite: number, happy: number): [number, FaceExprId][] => [[0, "neutral"], [wow, "wow"], [bite, "calm"], [happy, "happy"]];

const FOOD_CLIPS: Record<Exclude<ActionAnim, keyof typeof BASIC_CLIPS>, ActionClip> = {
  // sushi: pałeczki do deski w lewej dłoni (nabranie kawałka), maczanie w sosie sojowym, do ust, jeden kęs, przeżuwanie z uśmiechem
  sushi: food(2.6, 0.7, byQ([
    [0.16, { ...PICK, ...STICK_PICK, ...PICKING(0, 0.03), "head.x": -10, "upper.x": -3 }],
    [0.26, { "ra.bend": 60, ...PICKING(0, -0.01) }],
    [0.32, { ...PICKING(0, 0.18) }, "easeOut"],
    // sos sojowy obok deski: zamoczenie
    [0.42, { ...PICK, "ra.y": -30, ...PICKING(-0.62, 0.08) }],
    [0.46, { ...PICKING(-0.62, -0.01) }],
    [0.5, { ...PICKING(-0.62, 0.1) }],
    [0.6, { ...NEAR, ...AT(-0.3, -0.45), "head.x": -4 }],
    [0.7, { ...MOUTH, ...STICK_MOUTH, ...AT(), "head.x": -9, "upper.x": -4 }, "easeOut"],
    [0.78, { ...NEAR, ...AT(-0.35, -0.5), "head.x": 3, "upper.x": 0 }],
    [0.9, { ...BACK, "item.x": -10, "item.y": -40 }],
    ...chew(0.74, 0.96),
  ]), { leftAdd: true, take: 0.32, face: smile(0.62, 0.72, 0.84) }),
  // ramen: miska bliżej brody, pałeczki nabierają makaron, wysoko w górę (makaron się ciągnie), siorbanie z pochyloną głową
  noodles: food(2.8, 0.72, byQ([
    [0.14, { "la.x": 5, "la.bend": 6, "head.x": -10, "upper.x": -3 }],
    [0.18, { ...PICK, ...STICK_PICK, ...PICKING(0, -0.12) }],
    [0.3, { "ra.bend": 62, ...PICKING(0, -0.18) }],
    [0.44, { "ra.x": 52, "ra.y": -30, "ra.bend": 95, "item.x": -20, "item.y": -70, ...AT(0.35, -0.7) }, "easeOut"],
    [0.6, { ...MOUTH, ...STICK_MOUTH, ...AT(), "head.x": -14, "upper.x": -5 }],
    // siorbanie: głowa szarpie lekko w przód i w tył
    [0.64, { "head.x": -8 }],
    [0.68, { "head.x": -15 }],
    [0.72, { "head.x": -7, ...AT() }],
    [0.8, { ...NEAR, ...AT(-0.35, -0.5), "head.x": 2 }],
    [0.9, { ...BACK, "item.x": -10, "item.y": -40, "la.x": 6, "la.bend": 8, "upper.x": 0 }],
    ...chew(0.76, 0.96),
  ]), { leftAdd: true, take: 0.3, face: smile(0.55, 0.76, 0.88) }),
  // spaghetti: widelec do talerza, nawijanie (obrót widelca wokół trzonka), do ust, kęs
  twirl: food(2.7, 0.7, byQ([
    [0.15, { ...PICK, ...STICK_PICK, "item.x": -60, ...PICKING(0, 0.03), "head.x": -10 }],
    [0.44, { ...PICK, "ra.bend": 58, ...PICKING(0, 0.1) }],
    [0.58, { ...NEAR, ...AT(-0.3, -0.45) }],
    [0.7, { ...MOUTH, ...STICK_MOUTH, ...AT(), "head.x": -9 }, "easeOut"],
    [0.8, { ...NEAR, ...AT(-0.35, -0.5), "head.x": 2 }],
    [0.9, { ...BACK, "item.x": -10, "item.y": -40 }],
    ...chew(0.76, 0.96),
  ]), { leftAdd: true, take: 0.44, face: smile(0.6, 0.72, 0.86), extra: [add("tool.z", [[0, 0], [0.18, 0], [0.42, 720, "linear"], [1, 720]])] }),
  // tort: widelczyk wcina się w ciasto (w dół), kawałek do ust, kęs i zadowolona mina
  fork: food(2.4, 0.66, byQ([
    [0.16, { ...PICK, ...STICK_PICK, "item.x": -55, ...PICKING(0, 0.12), "head.x": -9 }],
    [0.3, { "ra.bend": 64, ...PICKING(0, -0.08) }, "easeIn"],
    [0.38, { "ra.bend": 56, ...PICKING(0, 0.12) }],
    [0.54, { ...NEAR, ...AT(-0.3, -0.45) }],
    [0.66, { ...MOUTH, ...STICK_MOUTH, ...AT(), "head.x": -8 }, "easeOut"],
    [0.76, { ...NEAR, ...AT(-0.35, -0.5), "head.x": 3 }],
    [0.88, { ...BACK, "item.x": -10, "item.y": -40 }],
    ...chew(0.72, 0.95),
  ]), { leftAdd: true, take: 0.32, face: smile(0.56, 0.68, 0.82) }),
  // burger / tacos: oburącz do ust, wielki gryz z pochyloną głową, odciągnięcie, przeżuwanie
  burger: food(2.0, 0.5, byQ([
    [0.22, { ...NEAR, ...L_SUPPORT, lhand: 1, "item.x": 10, ...AT(-0.35, -0.55) }],
    [0.4, { ...MOUTH, ...L_SUPPORT, ...AT(0, -0.12), lhand: 1, "item.x": 25, "head.x": -6 }],
    [0.5, { ...AT(), "head.x": -14, "upper.x": -4 }, "easeIn"],
    [0.6, { ...NEAR, ...AT(-0.35, -0.55), lhand: 1, "item.x": 15, "head.x": 4, "upper.x": 1 }, "easeOut"],
    [0.82, { ...BACK, "ra.x": 60, "ra.bend": 60, lhand: 1, "item.x": 5, "la.bend": 90 }],
    [0.94, { lhand: 0 }],
    ...chew(0.6, 0.95),
  ]), { face: smile(0.34, 0.52, 0.7) }),
  // kawałek pizzy: czubkiem do ust, gryz, odciągnięcie z ciągnącym się serem
  slice: food(2.0, 0.48, byQ([
    [0.22, { ...NEAR, "item.x": 20, ...AT(-0.35, -0.55) }],
    [0.4, { ...MOUTH, ...AT(0, -0.1), "item.x": 50, "head.x": -6 }],
    [0.48, { ...AT(), "head.x": -12 }, "easeIn"],
    // ser się ciągnie: ręka odjeżdża w dół i do przodu, głowa w górę
    [0.64, { ...NEAR, "ra.x": 40, ...AT(-0.5, -0.65), "item.x": 35, "head.x": 8 }, "easeOut"],
    [0.82, { ...BACK, "ra.x": 60, "ra.bend": 55, "item.x": 15, "head.x": 0 }],
    ...chew(0.64, 0.95),
  ]), { face: smile(0.32, 0.5, 0.72) }),
  // cała pizza: kawałek z pizzy w lewej dłoni (leży płasko), do ust, gryz z ciągnącym się serem
  pizza: food(2.4, 0.58, byQ([
    [0.16, { ...PICK, "item.x": -80, ...PICKING(0, 0.03), "head.x": -8 }],
    [0.26, { "ra.bend": 70, "item.x": -40, ...PICKING(0, 0.3) }],
    [0.42, { ...NEAR, ...AT(-0.35, -0.55), "item.x": 25 }],
    [0.52, { ...MOUTH, ...AT(0, -0.1), "item.x": 50, "head.x": -6 }],
    [0.58, { ...AT(), "head.x": -12 }, "easeIn"],
    [0.72, { ...NEAR, "ra.x": 40, ...AT(-0.5, -0.65), "item.x": 35, "head.x": 8 }, "easeOut"],
    [0.86, { ...BACK, "ra.x": 60, "ra.bend": 55, "item.x": 15, "head.x": 0 }],
    ...chew(0.72, 0.96),
  ]), { leftAdd: true, take: 0.26, face: smile(0.44, 0.6, 0.8) }),
  // kebab / hot-dog: góra do ust, gryz z przechyloną głową, przeżuwanie
  wrap: food(1.8, 0.48, byQ([
    [0.22, { ...NEAR, "item.x": 25, ...AT(-0.35, -0.55) }],
    [0.4, { ...MOUTH, ...AT(0, -0.08), "item.x": 52, "head.x": -5, "head.z": -6 }],
    [0.48, { ...AT(), "head.x": -13, "head.z": -9 }, "easeIn"],
    [0.6, { ...NEAR, ...AT(-0.35, -0.55), "item.x": 30, "head.x": 3, "head.z": 0 }, "easeOut"],
    [0.82, { ...BACK, "ra.x": 60, "ra.bend": 55, "item.x": 10 }],
    ...chew(0.62, 0.95),
  ]), { face: smile(0.3, 0.5, 0.7) }),
  // udko: gryz i szarpnięcie głową w bok (odrywanie mięsa), zadowolona mina
  drumstick: food(2.0, 0.46, byQ([
    [0.22, { ...NEAR, "item.x": 25, ...AT(-0.35, -0.55) }],
    [0.38, { ...MOUTH, ...AT(0, -0.08), "item.x": 55, "head.x": -6 }],
    [0.46, { ...AT(), "head.x": -12 }, "easeIn"],
    // szarpnięcie: ręka w dół i w bok, głowa w drugą stronę
    [0.56, { ...NEAR, "ra.y": -10, ...AT(-0.45, -0.55, -0.3), "item.x": 30, "item.z": -20, "head.y": 14, "head.x": 2 }, "easeOut"],
    [0.66, { "head.y": 0 }],
    [0.84, { ...BACK, "ra.x": 60, "ra.bend": 55, "item.x": 10, "item.z": 0 }],
    ...chew(0.64, 0.95),
  ]), { face: smile(0.3, 0.48, 0.7) }),
  // frytka z kartonika w lewej dłoni prosto do ust, chrup
  fries: food(1.8, 0.56, byQ([
    [0.18, { ...PICK, "item.x": 0, ...PICKING(0, 0.3), "head.x": -6 }],
    [0.28, { "ra.bend": 70, ...PICKING(0, 0.6) }, "easeOut"],
    [0.44, { ...NEAR, ...AT(-0.3, -0.45), "item.x": 30 }],
    [0.56, { ...MOUTH, ...AT(), "item.x": 45, "head.x": -8 }, "easeIn"],
    [0.68, { ...NEAR, ...AT(-0.35, -0.5), "head.x": 2 }],
    [0.84, { ...BACK, "item.x": 10 }],
    ...chew(0.6, 0.94),
  ]), { leftAdd: true, take: 0.28, face: [[0, "neutral"], [0.48, "wow"], [0.6, "happy"]] }),
  // popcorn: garść z kubełka, wrzucenie do ust z odchyloną głową, chrupanie
  popcorn: food(1.9, 0.52, byQ([
    [0.18, { ...PICK, "item.x": 0, ...PICKING(0, 0.16), "head.x": -6 }],
    [0.28, { "ra.bend": 62, ...PICKING(0, 0.25) }],
    [0.44, { ...MOUTH, "ra.x": 30, ...AT(-0.1, -0.3), "item.x": 60, "head.x": 10, "upper.x": 3 }, "easeOut"],
    [0.52, { ...AT(), "item.x": 60, "head.x": 16 }, "easeIn"],
    [0.64, { ...NEAR, ...AT(-0.35, -0.5), "head.x": 0, "upper.x": 0 }],
    [0.84, { ...BACK, "item.x": 5 }],
    ...chew(0.58, 0.95),
  ]), { leftAdd: true, take: 0.28, face: [[0, "neutral"], [0.38, "wow"], [0.58, "happy"]] }),
  // lody: lizanie od dołu do góry (gałka sunie po ustach, głowa się odchyla), trzy razy
  lick: food(2.2, 0.72, byQ([
    [0.2, { ...MOUTH, ...AT(0.12, -0.02), "item.x": 25, "head.x": -10 }],
    [0.32, { ...AT(-0.14, 0), "head.x": 5 }],
    [0.38, { ...AT(0.12, -0.02), "head.x": -9 }],
    [0.5, { ...AT(-0.14, 0), "head.x": 5 }],
    [0.56, { ...AT(0.12, -0.02), "head.x": -9 }],
    [0.72, { ...AT(-0.14, 0), "head.x": 7 }],
    [0.82, { ...NEAR, ...AT(-0.4, -0.55), "item.x": 10, "head.x": 0 }],
    [0.92, { ...BACK }],
  ]), { face: [[0, "neutral"], [0.16, "wow"], [0.76, "happy"]] }),
  // donut: do ust, jeden porządny gryz z pochyleniem, odciągnięcie, przeżuwanie
  bite: food(1.7, 0.46, byQ([
    [0.24, { ...NEAR, "item.x": 20, ...AT(-0.35, -0.55) }],
    [0.38, { ...MOUTH, ...AT(0, -0.08), "item.x": 40, "head.x": -6 }],
    [0.46, { ...AT(), "head.x": -12 }, "easeIn"],
    [0.6, { ...NEAR, ...AT(-0.35, -0.55), "item.x": 25, "head.x": 3 }, "easeOut"],
    [0.82, { ...BACK, "ra.x": 60, "ra.bend": 55, "item.x": 10 }],
    ...chew(0.6, 0.95),
  ]), { face: smile(0.3, 0.48, 0.68) }),
  // cola przez słomkę: kubek pionowo, słomka w ustach, trzy łyki (bez przechylania), "aaach"
  straw: food(2.0, 0.66, byQ([
    [0.22, { ...MOUTH, "ra.bend": 100, ...AT(), "item.x": 6, "head.x": -6 }],
    [0.36, { "head.x": -9 }],
    [0.46, { "head.x": -6 }],
    [0.56, { "head.x": -9 }],
    [0.66, { ...AT(), "head.x": -6 }],
    [0.76, { ...NEAR, ...AT(-0.4, -0.6), "head.x": 8, "upper.x": -2 }, "easeOut"],
    [0.88, { ...BACK, "head.x": 2, "upper.x": 0 }],
  ]), { face: [[0, "neutral"], [0.2, "calm"], [0.76, "happy"]] }),
};

export const ACTION_CLIPS: Record<ActionAnim, ActionClip> = { ...BASIC_CLIPS, ...FOOD_CLIPS };
/** ruchy jedzenia po swojemu (z sięganiem do ust / talerza liczonym dla każdego ciała) */
export const FOOD_ANIMS = Object.keys(FOOD_CLIPS) as ActionAnim[];

/** czasy akcji (sekundy) */
export const ACTION_TIME = Object.fromEntries(Object.entries(ACTION_CLIPS).map(([k, c]) => [k, c.time])) as Record<ActionAnim, number>;

export const isActionAnim = (v: unknown): v is ActionAnim => typeof v === "string" && Object.hasOwn(ACTION_CLIPS, v);

/** Ruchy do wyboru w Studio */
export const TOOL_ANIMS: { id: ToolUseAnim; label: string }[] = [
  { id: "auto", label: "Według rodzaju (miecz - zamach, broń - strzał, leczenie - do ust)" },
  { id: "swing", label: "Zamach / cios" },
  { id: "shoot", label: "Strzał (odrzut)" },
  { id: "use", label: "Do ust / do piersi (mikstura, apteczka)" },
  { id: "drink", label: "Picie (kubek, puszka, butelka)" },
  { id: "eat", label: "Jedzenie (gryzienie)" },
  { id: "sushi", label: "🍣 Sushi pałeczkami (z deski w lewej dłoni, sos sojowy)" },
  { id: "noodles", label: "🍜 Ramen pałeczkami z siorbaniem (miska w lewej dłoni)" },
  { id: "twirl", label: "🍝 Makaron nawijany na widelec (talerz w lewej dłoni)" },
  { id: "fork", label: "🎂 Ciasto widelczykiem (talerzyk w lewej dłoni)" },
  { id: "burger", label: "🍔 Oburącz: burger, tacos" },
  { id: "slice", label: "🍕 Kawałek pizzy z ciągnącym się serem" },
  { id: "pizza", label: "🍕 Kawałek z całej pizzy (pizza w lewej dłoni)" },
  { id: "wrap", label: "🌯 Kebab, hot-dog (gryz z przechyloną głową)" },
  { id: "drumstick", label: "🍗 Udko: gryz i szarpnięcie" },
  { id: "fries", label: "🍟 Frytka z kartonika (kartonik w lewej dłoni)" },
  { id: "popcorn", label: "🍿 Garść popcornu do ust (kubełek w lewej dłoni)" },
  { id: "lick", label: "🍦 Lizanie (lody)" },
  { id: "bite", label: "🍩 Jeden duży gryz (donut, jabłko)" },
  { id: "straw", label: "🥤 Picie przez słomkę" },
  { id: "none", label: "Bez ruchu" },
];
export const TOOL_ANIM_IDS = TOOL_ANIMS.map((a) => a.id);

/** Który ruch postaci zagra przy użyciu narzędzia (null = żaden). Własny ruch (useAnim) gra zamiast niego - to zapas dla starszych aplikacji. */
export function toolAction(t: Pick<ToolDef, "type" | "anim">): ActionAnim | null {
  const a = t.anim ?? "auto";
  if (a === "none") return null;
  if (a !== "auto") return a;
  if (t.type === "ranged") return "shoot";
  if (t.type === "melee" || t.type === "custom") return "swing";
  return "use";
}

/** wartość ścieżki w chwili q (0-1) */
export function sampleKeys(keys: ActionKey[], q: number): number {
  if (!keys.length) return 0;
  if (q <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [t1, v1, e] = keys[i];
    if (q <= t1) {
      const [t0, v0] = keys[i - 1];
      return v0 + (v1 - v0) * EASES[e ?? "smooth"]((q - t0) / (t1 - t0 || 1));
    }
  }
  return keys[keys.length - 1][1];
}

/** czy ruch sięga do ust / talerza / drugą ręką (wtedy animator dopasowuje rękę do ciała) */
export function clipReaches(clip: ActionClip): boolean {
  return clip.tracks.some((t) => t.ch === "mouth" || t.ch === "pick" || t.ch === "lhand");
}

/** ruch dla danego ciała: R6 (bez łokci) ma swoje stare picie i jedzenie */
export function clipFor(type: ActionAnim, stiff = false): ActionClip | undefined {
  return (stiff && R6_CLIPS[type]) || ACTION_CLIPS[type];
}

/** Poza z klatek ruchu w chwili q (0-1): lista kanałów z wartościami (kąty w radianach, body.y, sięganie i pick.* w jednostkach) */
export function sampleClip(clip: ActionClip, q: number): { ch: ActionChannel; add: boolean; v: number }[] {
  return clip.tracks.map((t) => {
    const v = sampleKeys(t.keys, q);
    return { ch: t.ch, add: !!t.add, v: LINEAR_CH.has(t.ch) ? v : (v * Math.PI) / 180 };
  });
}

/** Poza akcji w chwili q (0-1): lista kanałów z wartościami (kąty w radianach, body.y w jednostkach postaci) */
export function sampleAction(type: ActionAnim, q: number, stiff = false): { ch: ActionChannel; add: boolean; v: number }[] {
  const clip = clipFor(type, stiff);
  return clip ? sampleClip(clip, q) : [];
}

/** mina twarzy ruchu w chwili q (null = ruch jej nie ustawia) */
export function clipFace(clip: ActionClip, q: number): FaceExprId | null {
  let f: FaceExprId | null = null;
  for (const [t, e] of clip.face ?? []) if (q >= t) f = e;
  return f;
}

// ---------- własne ruchy użycia z edytora animacji ----------

/** najdłuższy własny ruch użycia (s) - przedmiot znika po skończonym ruchu, więc nie może trwać w nieskończoność */
export const MAX_USE_TIME = 8;
const JOINT_CH: Record<Joint, "head" | "upper" | "la" | "ra" | "ll" | "rl"> = { head: "head", torso: "upper", leftArm: "la", rightArm: "ra", leftLeg: "ll", rightLeg: "rl" };
const BEND_CH = { leftArm: "la.bend", rightArm: "ra.bend", leftLeg: "ll.bend", rightLeg: "rl.bend" } as const;

/** czas trwania animacji użytej jako ruch użycia (z tempem), w granicach */
export const useAnimTime = (a: Pick<AnimDef, "duration" | "speed">) => Math.max(0.2, Math.min(MAX_USE_TIME, a.duration / (a.speed ?? 1)));

/**
 * Animacja z edytora animacji jako ruch użycia przedmiotu. Klatki edytora (stopnie) idą wprost do kanałów:
 * stawy -> ręce / nogi / głowa, tułów -> zgięcie w pasie, item / itemL -> obrót przedmiotów, reach -> sięganie do ust / talerza.
 * Ruszane są tylko te stawy, które animacja ma w klatkach (reszta zostaje z ruchu bazowego), prawa ręka zawsze.
 */
export function animToClip(a: AnimDef): ActionClip {
  const d = a.duration || 1;
  const ks = a.keyframes.length ? a.keyframes : [{ t: 0, pose: { joints: {} } }];
  // te same chwile co klatki (i płynność jak w edytorze); próbkujemy pozę przez samplePose, więc wartości są takie jak w podglądzie
  const times = [...new Set([0, ...ks.map((k) => Math.max(0, Math.min(1, k.t / d))), 1])].sort((x, y) => x - y);
  const poses = times.map((q) => samplePose({ ...a, loop: false }, q * d));
  const ease: Ease = a.smooth ? "smooth" : "linear";
  const tracks: ActionTrack[] = [];
  const used = new Set<Joint>(["rightArm"]);
  for (const k of ks) for (const j of JOINTS) if (k.pose.joints[j] || (j !== "head" && j !== "torso" && k.pose.bend?.[j as keyof typeof BEND_CH] !== undefined)) used.add(j);
  const track = (ch: ActionChannel, get: (i: number) => number, isAdd = false) =>
    tracks.push({ ch, ...(isAdd ? { add: true } : {}), keys: times.map((q, i): ActionKey => [q, Math.round(get(i) * 1000) / 1000, ...(i ? [ease] : [])] as ActionKey) });
  for (const j of used) {
    const c = JOINT_CH[j];
    (["x", "y", "z"] as const).forEach((ax, n) => track(`${c}.${ax}`, (i) => poses[i].joints[j]?.[n] ?? 0, c === "upper" || c === "head"));
    if (j in BEND_CH) track(BEND_CH[j as keyof typeof BEND_CH], (i) => poses[i].bend?.[j as keyof typeof BEND_CH] ?? 0);
  }
  if (ks.some((k) => k.pose.y)) track("body.y", (i) => poses[i].y ?? 0, true);
  if (ks.some((k) => k.pose.item)) (["x", "y", "z"] as const).forEach((ax, n) => track(`tool.${ax}`, (i) => poses[i].item?.[n] ?? 0));
  if (ks.some((k) => k.pose.itemL)) (["x", "y", "z"] as const).forEach((ax, n) => track(`ltool.${ax}`, (i) => poses[i].itemL?.[n] ?? 0));
  for (const r of ["mouth", "pick", "hold"] as const) if (ks.some((k) => k.pose.reach?.[r])) track(r === "hold" ? "lhand" : r, (i) => Math.max(0, Math.min(1, poses[i].reach?.[r] ?? 0)));
  for (const [r, ch] of [["mouthAt", "mouth"], ["pickAt", "pick"]] as const)
    if (ks.some((k) => k.pose.reach?.[r])) (["x", "y", "z"] as const).forEach((ax, n) => track(`${ch}.${ax}`, (i) => poses[i].reach?.[r]?.[n] ?? 0));
  const faces: [number, FaceExprId][] = [];
  for (const k of ks) if (k.pose.face) faces.push([Math.max(0, Math.min(1, k.t / d)), k.pose.face]);
  return {
    time: useAnimTime(a),
    tracks,
    bite: a.bite !== undefined ? Math.max(0, Math.min(1, a.bite / d)) : 0.5,
    ...(faces.length ? { face: faces } : {}),
  };
}

/** Gotowy ruch zapisany jako animacja do edytora (punkt wyjścia do własnej): klatki w chwilach kluczowych, wszystkie kanały */
export function clipToAnim(type: ActionAnim, name: string, id: string): AnimDef {
  const clip = ACTION_CLIPS[type];
  const times = [...new Set(clip.tracks.flatMap((t) => t.keys.map((k) => k[0])))].sort((a, b) => a - b);
  const at = (ch: ActionChannel, q: number) => {
    const t = clip.tracks.find((x) => x.ch === ch);
    return t ? sampleKeys(t.keys, q) : null;
  };
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const rot = (c: string, q: number, def: [number, number, number] = [0, 0, 0]): [number, number, number] | undefined => {
    const v = (["x", "y", "z"] as const).map((ax, i) => at(`${c}.${ax}` as ActionChannel, q) ?? def[i]);
    return v.some((x) => Math.abs(x) > 0.05) ? (v.map(r1) as [number, number, number]) : undefined;
  };
  const keyframes = times.slice(0, 120).map((q) => {
    const joints: AnimDef["keyframes"][number]["pose"]["joints"] = {};
    const put = (j: Joint, c: string, def?: [number, number, number]) => {
      const r = rot(c, q, def);
      if (r) joints[j] = r;
    };
    put("rightArm", "ra", [90, 0, 0]);
    // lewa ręka z talerzem trzyma go sama (animator) - drobne poprawki (add) pomijamy, chwyt oburącz zostaje
    if (clip.tracks.some((t) => t.ch.startsWith("la.") && !t.add)) put("leftArm", "la");
    put("head", "head");
    put("torso", "upper");
    const bend: Record<string, number> = {};
    for (const [j, ch] of Object.entries(BEND_CH)) {
      if (clip.tracks.find((t) => t.ch === ch)?.add) continue;
      const v = at(ch, q);
      if (v) bend[j] = r1(v);
    }
    const item = rot("tool", q);
    const itemL = rot("ltool", q);
    const reach: NonNullable<AnimDef["keyframes"][number]["pose"]["reach"]> = {};
    for (const [k, ch] of [["mouth", "mouth"], ["pick", "pick"], ["hold", "lhand"]] as const) {
      const v = at(ch, q);
      if (v) reach[k] = Math.round(v * 100) / 100;
    }
    for (const [k, ch] of [["mouthAt", "mouth"], ["pickAt", "pick"]] as const) {
      const v = (["x", "y", "z"] as const).map((ax) => Math.round((at(`${ch}.${ax}`, q) ?? 0) * 100) / 100) as [number, number, number];
      if (v.some((x) => x)) reach[k] = v;
    }
    return {
      t: Math.round(q * clip.time * 100) / 100,
      pose: {
        joints, y: 0,
        ...(Object.keys(bend).length ? { bend } : {}),
        ...(item ? { item } : {}),
        ...(itemL ? { itemL } : {}),
        ...(Object.keys(reach).length ? { reach } : {}),
        ...((): { face?: FaceExprId } => {
          const f = clipFace(clip, q);
          return f && f !== "neutral" ? { face: f } : {};
        })(),
      },
    };
  });
  return { id, name, duration: clip.time, loop: false, smooth: true, emote: false, keyframes, bite: Math.round((clip.bite ?? 0.5) * clip.time * 100) / 100 };
}

const clipCache = new WeakMap<AnimDef, ActionClip>();
/** ruch użycia z animacji (zapamiętany - ta sama animacja to ten sam ruch) */
export function useClipOf(a: AnimDef): ActionClip {
  let c = clipCache.get(a);
  if (!c) clipCache.set(a, (c = animToClip(a)));
  return c;
}

/** Ruch użycia przedmiotu: własna animacja (useAnim) albo gotowy ruch. `custom` = id animacji (do wysłania innym graczom). */
export function toolClip(t: Pick<ToolDef, "type" | "anim" | "useAnim">, animations: AnimDef[] | undefined, stiff = false): { type: ActionAnim | null; clip: ActionClip | null; custom: string | null } {
  const own = t.useAnim ? animations?.find((a) => a.id === t.useAnim) : undefined;
  const type = toolAction(t);
  if (own) return { type, clip: useClipOf(own), custom: own.id };
  return { type, clip: type ? (clipFor(type, stiff) ?? null) : null, custom: null };
}

/** ile trwa ruch użycia (s) - serwer zabiera zużyty przedmiot dopiero po nim */
export function toolActionTime(t: Pick<ToolDef, "type" | "anim" | "useAnim">, animations: AnimDef[] | undefined): number {
  const own = t.useAnim ? animations?.find((a) => a.id === t.useAnim) : undefined;
  if (own) return useAnimTime(own);
  const a = toolAction(t);
  return a ? ACTION_TIME[a] : 0;
}

// ---------- przedmiot w dłoniach: punkty dla animatora i widoczność kęsów ----------

/** Punkty przedmiotu (w układzie dłoni) potrzebne do sięgania: gdzie gryźć, skąd nabierać, gdzie łapie lewa dłoń */
export interface HeldItem {
  /** punkt gryzienia / picia w układzie przedmiotu w prawej dłoni (koniec pałeczek, brzeg burgera, słomka) */
  bite: [number, number, number];
  /** środek góry przedmiotu w lewej dłoni (talerz, miska) - stąd nabieramy; null = brak przedmiotu w lewej dłoni */
  pick: [number, number, number] | null;
  /** gdzie lewa dłoń łapie przedmiot z prawej (lewy bok), w układzie przedmiotu w prawej dłoni */
  support: [number, number, number];
  /** spód przedmiotu w lewej dłoni (na dłoni) - do niego maleje zjadany talerz / kubełek */
  base: [number, number, number] | null;
}

const box3 = (parts: ToolPart[]) => {
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const p of parts) {
    const c = [p.x, p.y, p.z], s = [p.sx, p.sy, p.sz];
    for (let i = 0; i < 3; i++) {
      mn[i] = Math.min(mn[i], c[i] - s[i] / 2);
      mx[i] = Math.max(mx[i], c[i] + s[i] / 2);
    }
  }
  return { mn, mx };
};

/** punkty przedmiotu dla animatora (null = brak przedmiotu); `tip` = punkt gryzienia (koniec lufy / ToolDef.tip) */
export function heldItem(parts: ToolPart[] | undefined, tip: [number, number, number]): HeldItem {
  const right = (parts ?? []).filter((p) => p.hand !== "left" && !p.during);
  const left = (parts ?? []).filter((p) => p.hand === "left" && !p.during);
  let pick: HeldItem["pick"] = null;
  let base: HeldItem["base"] = null;
  if (left.length) {
    const b = box3(left);
    pick = [(b.mn[0] + b.mx[0]) / 2, b.mx[1], (b.mn[2] + b.mx[2]) / 2];
    base = [pick[0], b.mn[1], pick[2]];
  }
  let support: HeldItem["support"] = [0.45, 0.3, 0];
  if (right.length) {
    const b = box3(right);
    support = [b.mx[0], (b.mn[1] + b.mx[1]) / 2, (b.mn[2] + b.mx[2]) / 2];
  }
  return { bite: tip, pick, support, base };
}

/** część po zmaleniu o k: maleje w stronę ust (prawa dłoń, punkt gryzienia) albo dłoni (lewa: spód talerza) */
export function shrinkPart(part: ToolPart, k: number, held: HeldItem): { pos: [number, number, number]; size: [number, number, number] } {
  const A = (part.hand === "left" ? held.base : held.bite) ?? held.bite;
  return {
    pos: [A[0] + (part.x - A[0]) * k, A[1] + (part.y - A[1]) * k, A[2] + (part.z - A[2]) * k],
    size: [part.sx * k, part.sy * k, part.sz * k],
  };
}

/** najmniejszy rozmiar zjadanej części (ułamek) przy ostatnim gryzie */
export const SHRINK_MIN = 0.45;

/**
 * Jak wygląda część przedmiotu w tej chwili: widoczna? jaka skala (maleje z gryzami)?
 * `left` = ile użyć zostało (null = nie wiadomo - pełny przedmiot), `uses` = ile użyć ma jedna porcja,
 * `q` = postęp ruchu użycia (null = bez ruchu), `bite` / `take` = chwile gryza i nabrania z talerza w tym ruchu.
 * Kęs znika w chwili gryza (część z prawej dłoni) albo nabrania (z talerza w lewej) - do tej chwili liczymy jeszcze poprzednią porcję.
 */
export function partLook(part: ToolPart, s: { left: number | null; uses: number | undefined; q: number | null; bite: number; take: number }): { show: boolean; k: number } {
  if (part.during && (s.q === null || s.q < part.during[0] || s.q > part.during[1])) return { show: false, k: 1 };
  if (!s.uses || s.left === null) return { show: true, k: 1 };
  const moment = part.hand === "left" ? s.take : s.bite;
  // w trakcie ruchu, przed chwilą gryza: jeszcze nie zjedzone (serwer już odjął to użycie)
  const left = s.q !== null && s.q < moment ? s.left + 1 : s.left;
  // kilka porcji (np. dwie cole) - widać tę, którą się właśnie je
  const serving = left <= 0 ? 0 : ((left - 1) % s.uses) + 1;
  const eaten = s.uses - serving;
  if (part.bite && eaten >= part.bite) return { show: false, k: 1 };
  return { show: true, k: part.shrink ? SHRINK_MIN + (1 - SHRINK_MIN) * (serving / s.uses) : 1 };
}
