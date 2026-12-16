// Ruchy postaci przy używaniu narzędzi (zamach, strzał, picie, jedzenie...) zapisane jako dane: kluczowe klatki kanałów pozy.
// Liczy je wspólny animator postaci (client/src/engine/avatarAnim.ts) dla obu silników (Apex i Babylon),
// a serwer bierze stąd czasy trwania (zużyty przedmiot znika z ręki dopiero po skończonym ruchu).
//
// Kanały (kąty w STOPNIACH, jak w edytorze animacji): la / ra / ll / rl = lewa / prawa ręka i noga, head = głowa,
// upper = górna połowa zginana w pasie, tool = obrót narzędzia w dłoni (względem zwykłego trzymania), body.y = przesunięcie ciała,
// ra.bend = zgięcie prawego łokcia (picie i jedzenie podnoszą rękę do ust zginając łokieć, jak prawdziwa ręka).
// Dodatnie x: ręka do przodu / w górę; głowa i tułów - odchylenie do tyłu. Ręka trzymająca narzędzie przed sobą ma ra.x = 90.
// `add: true` = dodaj do ruchu bazowego (oddech, chód), inaczej kanał jest ustawiany na wartość z klatek.
import type { ActionAnim, ToolDef, ToolUseAnim } from "./types.ts";

export type Ease = "smooth" | "easeOut" | "easeIn" | "linear";
type Limb = "la" | "ra" | "ll" | "rl" | "head" | "upper" | "tool";
/** `.bend` = zgięcie łokcia / kolana (stopnie, 0 = prosto) */
export type ActionChannel = `${Limb}.${"x" | "y" | "z"}` | `${"la" | "ra" | "ll" | "rl"}.bend` | "body.y";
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
}

const set = (ch: ActionChannel, keys: ActionKey[]): ActionTrack => ({ ch, keys });
const add = (ch: ActionChannel, keys: ActionKey[]): ActionTrack => ({ ch, add: true, keys });

/** Klatki pozy "przy ustach" wyliczone tak, żeby brzeg kubka / puszki trafiał w usta, a pięść nie wchodziła w głowę (patrz toolAnim.test.ts) */
export const ACTION_CLIPS: Record<ActionAnim, ActionClip> = {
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
  { id: "none", label: "Bez ruchu" },
];
export const TOOL_ANIM_IDS = TOOL_ANIMS.map((a) => a.id);

/** Który ruch postaci zagra przy użyciu narzędzia (null = żaden) */
export function toolAction(t: Pick<ToolDef, "type" | "anim">): ActionAnim | null {
  const a = t.anim ?? "auto";
  if (a === "none") return null;
  if (a !== "auto") return a;
  if (t.type === "ranged") return "shoot";
  if (t.type === "melee" || t.type === "custom") return "swing";
  return "use";
}

const smooth = (x: number) => x * x * (3 - 2 * x);
const EASES: Record<Ease, (x: number) => number> = {
  smooth,
  linear: (x) => x,
  easeOut: (x) => 1 - (1 - x) ** 3,
  easeIn: (x) => x * x * x,
};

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

/** Poza akcji w chwili q (0-1): lista kanałów z wartościami (kąty w radianach, body.y w jednostkach postaci) */
export function sampleAction(type: ActionAnim, q: number): { ch: ActionChannel; add: boolean; v: number }[] {
  const clip = ACTION_CLIPS[type];
  if (!clip) return [];
  return clip.tracks.map((t) => {
    const v = sampleKeys(t.keys, q);
    return { ch: t.ch, add: !!t.add, v: t.ch === "body.y" ? v : (v * Math.PI) / 180 };
  });
}
