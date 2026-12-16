// Twarze animowane - logika bez rysowania (da się testować bez przeglądarki): mruganie, zerkanie,
// ruch ust od poziomu głosu i mina zależna od emotki. Stan jest "skwantowany" (kilka poziomów
// otwarcia ust, trzy fazy mrugnięcia...), więc tekstura twarzy zmienia się tylko wtedy, gdy
// naprawdę zmienia się obrazek - a te same klatki mogą być współdzielone przez wielu graczy.
import { findItem } from "../../../shared/catalog.ts";
import type { FaceExprId } from "../../../shared/types.ts";

/** mina twarzy (lista w shared/types.ts FACE_EXPRS - animacje z edytora mogą ją ustawiać) */
export type FaceExpr = FaceExprId;

export interface FaceState {
  expr: FaceExpr;
  /** 0 = oczy otwarte, 1 = przymknięte, 2 = zamknięte */
  blink: 0 | 1 | 2;
  /** otwarcie ust 0..4 */
  mouth: number;
  /** zerknięcie w bok: -1, 0, 1 */
  look: -1 | 0 | 1;
  /** drobny ruch dla twarzy, które go mają (migotanie gwiazdek, diody robota) */
  flair: 0 | 1;
}

export const NEUTRAL_FACE: FaceState = { expr: "neutral", blink: 0, mouth: 0, look: 0, flair: 0 };

export const MOUTH_LEVELS = 4;

/** czy ta twarz jest animowana (przedmiot z katalogu z flagą `animated`) */
export function isAnimFace(id: string | undefined | null): boolean {
  return !!id && !!findItem(id)?.animated;
}

/** jaką minę robi postać w trakcie animacji / emotki */
export function exprForAnim(anim: string): FaceExpr {
  switch (anim) {
    case "dance":
    case "cheer":
    case "clap":
    case "floss":
    case "robotdance":
    case "jumpjacks":
      return "happy";
    case "wave":
    case "point":
      return "wink";
    case "flip":
    case "spin":
      return "wow";
    case "bow":
      return "calm";
    case "zombie":
      return "zombie";
    case "dead":
    case "ragdoll":
      return "ko";
    default:
      return "neutral";
  }
}

export const faceKey = (s: FaceState) => `${s.expr}${s.blink}${s.mouth}${s.look + 1}${s.flair}`;

/** prosty, deterministyczny generator liczb losowych (żeby każda postać mrugała w innym rytmie) */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

export interface FaceAnimOptions {
  /** mnożnik przerwy między mrugnięciami (śpioch mruga rzadko i powoli) */
  blinkSlow?: number;
  /** zerkanie na boki */
  glance?: boolean;
  /** co ile sekund przełącza się "flair" (0 = nigdy) */
  flairEvery?: number;
}

/** zachowanie poszczególnych twarzy (reszta: zwykłe mruganie i zerkanie) */
const FACE_OPTS: Record<string, FaceAnimOptions> = {
  "af-sleepy": { blinkSlow: 1.8, glance: false, flairEvery: 1.2 },
  "af-star": { flairEvery: 0.45 },
  "af-robot": { blinkSlow: 1.3, flairEvery: 2.2 },
  "af-cool": { blinkSlow: 1.3 },
  "af-alien": { blinkSlow: 1.5 },
};

/** animator dla twarzy `id` albo null, gdy twarz jest zwykła (nieruchoma) */
export function faceAnimatorFor(id: string | undefined | null): FaceAnimator | null {
  return isAnimFace(id) ? new FaceAnimator(FACE_OPTS[id!] ?? {}) : null;
}

export class FaceAnimator {
  private t = 0;
  private rand: () => number;
  private nextBlink: number;
  /** czas od początku mrugnięcia (-1 = nie mruga) */
  private blinkT = -1;
  private doubleBlink = false;
  private nextGlance: number;
  private glanceUntil = 0;
  private lookDir: -1 | 0 | 1 = 0;
  /** wygładzony poziom głosu 0..1 */
  private level = 0;
  private mouthQ = 0;
  readonly state: FaceState = { ...NEUTRAL_FACE };
  private lastKey = faceKey(NEUTRAL_FACE);

  constructor(
    private opts: FaceAnimOptions = {},
    seed = Math.floor(Math.random() * 1e9),
  ) {
    this.rand = rng(seed);
    // pierwsze mrugnięcie nie od razu (miniaturki i podgląd startują z czystą, spokojną twarzą)
    this.nextBlink = 1.6 + this.rand() * 2.5;
    this.nextGlance = 3 + this.rand() * 4;
  }

  get key() {
    return this.lastKey;
  }

  /**
   * Krok animacji. `anim` - bieżąca animacja postaci (emotka zmienia minę), `talk` - poziom głosu 0..1,
   * `override` - mina z klatki animacji z edytora (null = według animacji).
   * Zwraca true, gdy obrazek twarzy trzeba narysować od nowa.
   */
  update(dt: number, anim: string, talk: number, override: FaceExpr | null = null): boolean {
    dt = Math.min(Math.max(dt, 0), 0.25);
    this.t += dt;
    // mina z animacji z edytora (klatka z ustawioną miną) ma pierwszeństwo przed miną emotki
    const expr = override ?? exprForAnim(anim);
    const slow = this.opts.blinkSlow ?? 1;

    // mruganie: przymknięcie - zamknięcie - przymknięcie (czasem dwa razy pod rząd)
    let blink: 0 | 1 | 2 = 0;
    if (this.blinkT < 0 && this.t >= this.nextBlink) {
      this.blinkT = 0;
      this.doubleBlink = this.rand() < 0.2;
    }
    if (this.blinkT >= 0) {
      this.blinkT += dt;
      const p = this.blinkT / (0.17 * Math.sqrt(slow));
      if (p >= 1) {
        this.blinkT = -1;
        if (this.doubleBlink) {
          // krótka przerwa i drugie mrugnięcie
          this.doubleBlink = false;
          this.nextBlink = this.t + 0.12;
        } else this.nextBlink = this.t + (2.2 + this.rand() * 3.6) * slow;
      } else blink = p < 0.25 || p > 0.75 ? 1 : 2;
    }

    // zerkanie w bok
    if (this.opts.glance !== false) {
      if (this.lookDir !== 0 && this.t >= this.glanceUntil) {
        this.lookDir = 0;
        this.nextGlance = this.t + 2.5 + this.rand() * 5;
      } else if (this.lookDir === 0 && this.t >= this.nextGlance) {
        this.lookDir = this.rand() < 0.5 ? -1 : 1;
        this.glanceUntil = this.t + 0.6 + this.rand() * 1.1;
      }
    }

    // usta: szybko się otwierają, wolniej zamykają; poziomy z małą histerezą, żeby nie migały
    const target = Math.max(0, Math.min(1, talk || 0));
    const k = 1 - Math.exp(-dt * (target > this.level ? 28 : 12));
    this.level += (target - this.level) * k;
    const lv = this.level * MOUTH_LEVELS;
    if (this.level < 0.05) this.mouthQ = 0;
    else if (Math.abs(lv - this.mouthQ) > 0.6) this.mouthQ = Math.max(1, Math.min(MOUTH_LEVELS, Math.round(lv)));

    const flairEvery = this.opts.flairEvery ?? 0;
    const flair: 0 | 1 = flairEvery > 0 && Math.floor(this.t / flairEvery) % 2 === 1 ? 1 : 0;

    const s = this.state;
    s.expr = expr;
    // emotki z zamkniętymi oczami / KO nie mrugają, przy uśmiechu "^^" też nie widać mrugnięcia
    s.blink = expr === "calm" || expr === "ko" || expr === "happy" ? 0 : blink;
    s.mouth = this.mouthQ;
    s.look = expr === "neutral" || expr === "zombie" ? this.lookDir : 0;
    s.flair = flair;
    const key = faceKey(s);
    if (key === this.lastKey) return false;
    this.lastKey = key;
    return true;
  }
}

/** udawana mowa (podgląd w szatni): sylaby z krótkimi przerwami, 0..1 */
export function demoTalkLevel(t: number): number {
  const word = Math.floor(t / 1.15);
  const inWord = t - word * 1.15;
  if (inWord > 0.85 + ((word * 37) % 5) * 0.04) return 0;
  const syl = Math.abs(Math.sin(t * 11.5 + word)) * (0.55 + 0.45 * Math.abs(Math.sin(t * 3.1 + word * 1.7)));
  return Math.max(0, Math.min(1, syl * 1.15 - 0.05));
}

/** poziom głosu z próbek (wartości 0..255 jak z AnalyserNode.getByteTimeDomainData) -> 0..1 dla ust */
export function voiceLevel(samples: ArrayLike<number>): number {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i] - 128));
  const p = peak / 128;
  return Math.max(0, Math.min(1, (p - 0.06) / 0.4));
}
