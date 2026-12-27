// Oś czasu edytora animacji (Studio 3D v2): czysta matematyka bez DOM - ścieżki stawów, klatki kluczowe, wygładzanie, odtwarzanie.
// Dane to zwykłe AnimKeyframe[] z shared/types.ts (ten sam zapis co w grze), więc każda zmiana tutaj działa w grze bez konwersji.
import { applyEase, clonePose, samplePose } from "./anim.ts";
import { JOINTS, KEY_EASES, type AnimDef, type AnimKeyframe, type Joint, type JointRot, type KeyEase } from "./types.ts";

export { applyEase, KEY_EASES };
export type { KeyEase };

export const EASE_LABELS: Record<KeyEase, string> = {
  linear: "Liniowo",
  smooth: "Płynnie",
  in: "Wolny start",
  out: "Wolny koniec",
  inout: "Wolny start i koniec",
  step: "Skok (bez przejścia)",
};

/** ścieżki osi czasu: sześć stawów i wysokość ciała */
export type TrackId = Joint | "y";
export const TRACKS: TrackId[] = [...JOINTS, "y"];
export const TRACK_LABELS: Record<TrackId, string> = {
  head: "Głowa", torso: "Tułów", leftArm: "Lewa ręka", rightArm: "Prawa ręka", leftLeg: "Lewa noga", rightLeg: "Prawa noga", y: "Wysokość ciała",
};

/** najmniejszy odstęp klatek (s); klatki bliżej niż to uznajemy za tę samą */
export const MIN_GAP = 0.02;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** czy klatka ma wartość na ścieżce (stawy: obrót albo zgięcie łokcia / kolana; y: wysokość różna od zera) */
export function keyHasTrack(k: AnimKeyframe, track: TrackId): boolean {
  if (track === "y") return typeof k.pose.y === "number" && k.pose.y !== 0;
  if (k.pose.joints[track]) return true;
  return track === "leftArm" || track === "rightArm" || track === "leftLeg" || track === "rightLeg" ? k.pose.bend?.[track] !== undefined : false;
}

/** klatki ścieżki (indeksy w liście klatek) */
export const trackKeys = (keys: readonly AnimKeyframe[], track: TrackId): number[] => keys.flatMap((k, i) => (keyHasTrack(k, track) ? [i] : []));

/** indeks klatki w chwili t (z tolerancją), albo -1 */
export const keyIndexAt = (keys: readonly AnimKeyframe[], t: number, eps = MIN_GAP / 2): number => keys.findIndex((k) => Math.abs(k.t - t) <= eps);

const sorted = (keys: AnimKeyframe[]) => keys.sort((a, b) => a.t - b.t);

/** kopia listy klatek (głęboka) */
export const cloneKeys = (keys: readonly AnimKeyframe[]): AnimKeyframe[] => keys.map((k) => ({ t: k.t, pose: clonePose(k.pose), ...(k.ease ? { ease: k.ease } : {}) }));

/**
 * Wstawia klatkę w chwili t z pozą, jaką animacja ma w tym miejscu (inne stawy nie skaczą). Gdy klatka już jest, zwraca ją.
 * Zwraca nową listę i indeks klatki.
 */
export function insertKey(anim: Pick<AnimDef, "keyframes" | "duration" | "loop" | "smooth">, t: number): { keys: AnimKeyframe[]; index: number } {
  const keys = cloneKeys(anim.keyframes);
  const tt = r3(Math.min(Math.max(t, 0), anim.duration));
  const at = keyIndexAt(keys, tt);
  if (at >= 0) return { keys, index: at };
  const pose = samplePose({ ...anim, keyframes: anim.keyframes } as AnimDef, tt);
  // pusta animacja: pusta poza, nie „zero na wszystkich stawach”
  keys.push({ t: tt, pose: anim.keyframes.length ? pose : { joints: {}, y: 0 } });
  sorted(keys);
  return { keys, index: keyIndexAt(keys, tt) };
}

/** ustawia obrót stawu w klatce (w chwili t; klatka powstaje, gdy jej nie ma) */
export function setJointAt(anim: Pick<AnimDef, "keyframes" | "duration" | "loop" | "smooth">, t: number, joint: Joint, rot: JointRot): { keys: AnimKeyframe[]; index: number } {
  const r = insertKey(anim, t);
  r.keys[r.index].pose.joints[joint] = [r3(rot[0]), r3(rot[1]), r3(rot[2])];
  return r;
}

/** ustawia zgięcie łokcia / kolana (stopnie) w klatce */
export function setBendAt(anim: Pick<AnimDef, "keyframes" | "duration" | "loop" | "smooth">, t: number, joint: "leftArm" | "rightArm" | "leftLeg" | "rightLeg", deg: number): { keys: AnimKeyframe[]; index: number } {
  const r = insertKey(anim, t);
  const pose = r.keys[r.index].pose;
  pose.bend = { ...(pose.bend ?? {}), [joint]: r3(deg) };
  return r;
}

/** ustawia wysokość ciała w klatce */
export function setHeightAt(anim: Pick<AnimDef, "keyframes" | "duration" | "loop" | "smooth">, t: number, y: number): { keys: AnimKeyframe[]; index: number } {
  const r = insertKey(anim, t);
  r.keys[r.index].pose.y = r3(y);
  return r;
}

/** usuwa wartość ścieżki z klatki; klatka bez żadnego ruchu znika (z wyjątkiem ostatniej) */
export function clearTrackAt(keys: readonly AnimKeyframe[], index: number, track: TrackId): AnimKeyframe[] {
  const out = cloneKeys(keys);
  const k = out[index];
  if (!k) return out;
  if (track === "y") k.pose.y = 0;
  else {
    delete k.pose.joints[track];
    if (k.pose.bend && track !== "head" && track !== "torso") {
      delete k.pose.bend[track];
      if (!Object.keys(k.pose.bend).length) delete k.pose.bend;
    }
  }
  return out;
}

export function removeKey(keys: readonly AnimKeyframe[], index: number): AnimKeyframe[] {
  const out = cloneKeys(keys);
  out.splice(index, 1);
  return out;
}

/** przesuwa klatkę w czasie (nie przeskakuje sąsiadów i nie wychodzi poza animację); zwraca listę i nowy indeks */
export function moveKey(keys: readonly AnimKeyframe[], index: number, t: number, duration: number): { keys: AnimKeyframe[]; index: number } {
  const out = cloneKeys(keys);
  if (!out[index]) return { keys: out, index };
  const lo = index > 0 ? out[index - 1].t + MIN_GAP : 0;
  const hi = index < out.length - 1 ? out[index + 1].t - MIN_GAP : duration;
  out[index].t = r3(Math.min(Math.max(t, lo), Math.max(lo, hi)));
  return { keys: out, index };
}

/** zmiana długości animacji: klatki za nowym końcem zostają przycięte do niego (ostatnie możliwe miejsce) */
export function fitKeysToDuration(keys: readonly AnimKeyframe[], duration: number): AnimKeyframe[] {
  const out = cloneKeys(keys).map((k) => ({ ...k, t: Math.min(k.t, duration) }));
  for (let i = out.length - 2; i >= 0; i--) if (out[i].t > out[i + 1].t - MIN_GAP) out[i].t = Math.max(0, r3(out[i + 1].t - MIN_GAP));
  return out;
}

export function setEase(keys: readonly AnimKeyframe[], index: number, ease: KeyEase | undefined): AnimKeyframe[] {
  const out = cloneKeys(keys);
  if (!out[index]) return out;
  if (ease) out[index].ease = ease;
  else delete out[index].ease;
  return out;
}

/** kopiuje klatkę w nowe miejsce (powielenie pozy) */
export function duplicateKey(anim: Pick<AnimDef, "keyframes" | "duration">, index: number, t: number): { keys: AnimKeyframe[]; index: number } | undefined {
  const src = anim.keyframes[index];
  if (!src) return undefined;
  const keys = cloneKeys(anim.keyframes);
  const tt = r3(Math.min(Math.max(t, 0), anim.duration));
  if (keyIndexAt(keys, tt) >= 0) return undefined;
  keys.push({ t: tt, pose: clonePose(src.pose), ...(src.ease ? { ease: src.ease } : {}) });
  sorted(keys);
  return { keys, index: keyIndexAt(keys, tt) };
}

// ---------- oś czasu na ekranie ----------
export interface Axis {
  /** długość animacji w sekundach */
  duration: number;
  /** szerokość osi w pikselach */
  width: number;
  /** powiększenie (1 = cała animacja mieści się w szerokości) */
  zoom?: number;
}
export const timeToX = (t: number, a: Axis) => (t / a.duration) * a.width * (a.zoom ?? 1);
export const xToTime = (x: number, a: Axis) => (x / (a.width * (a.zoom ?? 1))) * a.duration;
/** przyciąga czas do siatki (step <= 0 = bez przyciągania) i do zakresu animacji */
export const snapTime = (t: number, duration: number, step = 0.05) => r3(Math.min(Math.max(step > 0 ? Math.round(t / step) * step : t, 0), duration));

// ---------- odtwarzanie ----------
export interface Playback {
  t: number;
  playing: boolean;
}
/** krok odtwarzania: czas rośnie o dt * szybkość animacji * tempo podglądu; pętla zawija, bez pętli staje na końcu */
export function advance(p: Playback, dt: number, anim: Pick<AnimDef, "duration" | "loop" | "speed">, rate = 1): Playback {
  if (!p.playing) return p;
  let t = p.t + dt * (anim.speed ?? 1) * rate;
  if (t >= anim.duration) {
    if (anim.loop) t %= anim.duration;
    else return { t: anim.duration, playing: false };
  }
  return { t: Math.max(0, t), playing: true };
}

/** czas animacji w grze (sekundy ścienne) -> czas w klatkach; szybkość skraca albo wydłuża odtwarzanie */
export const wallDuration = (anim: Pick<AnimDef, "duration" | "speed">) => anim.duration / (anim.speed ?? 1);
