// Apex: narzędzia "filmowe" dla kamery i obrazu - przechył kamery (roll), głębia ostrości jak w obiektywie (ostrość na
// wybranej odległości i rozmycie przed nią i za nią), korekcja kolorów (ekspozycja, kontrast, nasycenie, cienie/światła),
// płynne przejścia, "kamera z ręki" i tor kamery z klatek kluczowych. Czysta matematyka bez WebGL: używają jej oba
// renderery (WebGL2 i WebGPU) przez pola `Look`, a gry - do przerywników filmowych.
import type { V3 } from "./math.ts";

/** korekcja kolorów obrazu końcowego */
export interface ColorGrade {
  /** mnożnik jasności przed kontrastem (1 = bez zmian) */
  exposure: number;
  contrast: number;
  saturation: number;
  /** przyciemnienie rogów (0 = brak) */
  vignette: number;
  /** mnożnik kolorów całego obrazu */
  tint: V3;
  /** kolor dodawany w cieniach (0,0,0 = bez zmian), np. chłodny niebieski */
  lift: V3;
  /** mnożnik świateł (1,1,1 = bez zmian), np. ciepły pomarańcz */
  gain: V3;
}

export const NEUTRAL_GRADE: ColorGrade = { exposure: 1, contrast: 1, saturation: 1, vignette: 0, tint: [1, 1, 1], lift: [0, 0, 0], gain: [1, 1, 1] };

/** korekcja automatyczna (pora dnia, pogoda) z nadpisanymi wybranymi polami */
export function mergeGrade(auto: Partial<ColorGrade>, over?: Partial<ColorGrade> | null): ColorGrade {
  return { ...NEUTRAL_GRADE, ...auto, ...(over ?? {}) };
}

/** zastosowanie korekcji do jednego koloru liniowego - ta sama kolejność co w shaderach (bez winiety) */
export function applyGrade(c: V3, g: ColorGrade): V3 {
  let r = c[0] * g.exposure, gg = c[1] * g.exposure, b = c[2] * g.exposure;
  // cienie i światła: lift podnosi ciemne miejsca, gain mnoży jasne
  r = r * g.gain[0] + g.lift[0] * (1 - Math.min(1, r));
  gg = gg * g.gain[1] + g.lift[1] * (1 - Math.min(1, gg));
  b = b * g.gain[2] + g.lift[2] * (1 - Math.min(1, b));
  const l = r * 0.299 + gg * 0.587 + b * 0.114;
  const sat = (x: number) => l + (x - l) * g.saturation;
  const con = (x: number) => (x - 0.5) * g.contrast + 0.5;
  return [Math.max(0, con(sat(r)) * g.tint[0]), Math.max(0, con(sat(gg)) * g.tint[1]), Math.max(0, con(sat(b)) * g.tint[2])];
}

/**
 * Kierunek "do góry" kamery patrzącej z `eye` na `target`, przechylonej o `roll` radianów wokół osi patrzenia
 * (dodatni = obraz obraca się zgodnie z ruchem wskazówek zegara, jak przy przechyleniu kamery w lewo).
 */
export function cameraUp(eye: V3, target: V3, roll = 0): V3 {
  if (!roll) return [0, 1, 0];
  let z: V3 = [target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]];
  const lz = Math.hypot(z[0], z[1], z[2]) || 1;
  z = [z[0] / lz, z[1] / lz, z[2] / lz];
  // prawo = up x z (jak w lookAt), góra = z x prawo
  let x: V3 = [z[2], 0, -z[0]];
  const lx = Math.hypot(x[0], x[2]);
  x = lx < 1e-6 ? [1, 0, 0] : [x[0] / lx, 0, x[2] / lx];
  const y: V3 = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
  const c = Math.cos(roll), s = Math.sin(roll);
  return [y[0] * c + x[0] * s, y[1] * c + x[1] * s, y[2] * c + x[2] * s];
}

/**
 * Głębia ostrości jak w obiektywie: promień rozmycia (0..1 z maksymalnego) piksela w odległości `z`
 * przy ostrości na `focus` i przysłonie `aperture` (0 = wszystko ostre, 1 = mocno, 3 = bardzo płytka ostrość).
 * Ten sam wzór jest w shaderach obu rendererów.
 */
export function circleOfConfusion(z: number, focus: number, aperture: number): number {
  if (aperture <= 0) return 0;
  return Math.min(1, (aperture * Math.abs(z - focus)) / Math.max(0.01, z));
}

/** powtarzalne liczby losowe 0..1 z ziarna (mulberry32) - np. dla `new Particles(seededRandom(7))` */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------- płynne przejścia ----------------

export type Ease = "linear" | "in" | "out" | "inOut" | "outBack";
export function ease(kind: Ease, x: number): number {
  const t = x < 0 ? 0 : x > 1 ? 1 : x;
  switch (kind) {
    case "in":
      return t * t * t;
    case "out":
      return 1 - (1 - t) ** 3;
    case "inOut":
      return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
    case "outBack":
      return 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2;
    default:
      return t;
  }
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const lerpV3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** punkt na okręgu wokół `center` (kąt w radianach, 0 = +x, rośnie w stronę +z) na wysokości `height` nad środkiem */
export function orbitPoint(center: V3, radius: number, height: number, angle: number): V3 {
  return [center[0] + Math.cos(angle) * radius, center[1] + height, center[2] + Math.sin(angle) * radius];
}

/**
 * "Kamera z ręki": płynne, niepowtarzalne bujanie (suma sinusów) w chwili `t` sekund. `amount` w jednostkach świata,
 * `seed` zmienia wzór. Zwraca przesunięcie oka, celu i przechył - deterministycznie (ta sama chwila = ten sam wynik).
 */
export function handheld(t: number, amount: number, seed = 0): { eye: V3; target: V3; roll: number } {
  const s = seed * 1.7;
  const w = (a: number, b: number, c: number) => Math.sin(t * a + s + c) + 0.5 * Math.sin(t * b + s * 1.3 + c * 2.1);
  return {
    eye: [w(1.1, 2.9, 0.4) * amount * 0.5, w(0.9, 2.3, 1.9) * amount * 0.35, w(1.3, 3.1, 2.7) * amount * 0.5],
    target: [w(1.7, 4.6, 3.3) * amount, w(1.5, 3.7, 0.8) * amount * 0.8, w(1.2, 5.1, 4.4) * amount],
    roll: w(0.8, 2.2, 5.5) * amount * 0.012,
  };
}

// ---------------- tor kamery ----------------

/** stan kamery w chwili - pola jak w `Look` renderera */
export interface CameraState {
  eye: V3;
  target: V3;
  fov: number;
  roll: number;
  /** odległość ostrości (undefined = odległość do celu) */
  focus?: number;
  aperture: number;
}

export interface CameraKey {
  /** czas w sekundach */
  t: number;
  eye: V3;
  target: V3;
  fov?: number;
  roll?: number;
  focus?: number;
  aperture?: number;
  /** krzywa dojścia do tej klatki z poprzedniej */
  ease?: Ease;
}

/** kamera jadąca po klatkach kluczowych (najazd, odjazd, żuraw, przelot) - np. przerywniki filmowe w grze */
export class CameraTrack {
  readonly keys: CameraKey[];
  constructor(keys: CameraKey[], readonly defaultFov = 0.8) {
    if (!keys.length) throw new Error("CameraTrack: brak klatek kluczowych");
    this.keys = [...keys].sort((a, b) => a.t - b.t);
  }

  get duration() {
    return this.keys[this.keys.length - 1].t - this.keys[0].t;
  }

  at(t: number): CameraState {
    const ks = this.keys;
    const state = (k: CameraKey): CameraState => ({ eye: [...k.eye], target: [...k.target], fov: k.fov ?? this.defaultFov, roll: k.roll ?? 0, focus: k.focus, aperture: k.aperture ?? 0 });
    if (t <= ks[0].t) return state(ks[0]);
    const last = ks[ks.length - 1];
    if (t >= last.t) return state(last);
    let i = 1;
    while (ks[i].t < t) i++;
    const a = state(ks[i - 1]), bk = ks[i], b = state(bk);
    const u = ease(bk.ease ?? "inOut", (t - ks[i - 1].t) / Math.max(1e-6, bk.t - ks[i - 1].t));
    const focus = a.focus !== undefined && b.focus !== undefined ? lerp(a.focus, b.focus, u) : (b.focus ?? a.focus);
    return { eye: lerpV3(a.eye, b.eye, u), target: lerpV3(a.target, b.target, u), fov: lerp(a.fov, b.fov, u), roll: lerp(a.roll, b.roll, u), focus, aperture: lerp(a.aperture, b.aperture, u) };
  }
}
