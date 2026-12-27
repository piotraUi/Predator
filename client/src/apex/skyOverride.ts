// Apex (oba silniki: WebGL2 i WebGPU): nakładka na niebo - "piekielne niebo" z wielkiej walki (shared/ruin.ts).
// Silnik trzyma swoje zwykłe niebo (skybox, pora dnia, pogoda); co klatkę, po policzeniu atmosfery, kopiuje je na bok,
// miesza z piekielną paletą (k = 0..1) i rysuje; na początku następnej klatki przywraca kopię. Dzięki temu skrypt gry,
// pora dnia czy zmiana skyboxa w trakcie działają dalej, a po k = 0 niebo jest dokładnie takie jak przed walką.
// Pęknięcia nieba (rift) liczy shader nieba (krawędzie komórek na kopule świecą, przy dużym rift kawałki znikają w pustkę).
import { HELL, hexRgb, mix3 } from "../../../shared/ruin.ts";

export interface SkyLike {
  top: number[];
  hor: number[];
  bot: number[];
  fog: number[];
  tint: number[];
  ground: number[];
  stars: number;
  clouds: number[];
  sunDisc: number[];
  sunDir: number[];
}

/** głęboka kopia nieba (tablice też) */
export function snapshotSky<T extends SkyLike>(s: T): T {
  return { ...s, top: [...s.top], hor: [...s.hor], bot: [...s.bot], fog: [...s.fog], tint: [...s.tint], ground: [...s.ground], clouds: [...s.clouds], sunDisc: [...s.sunDisc], sunDir: [...s.sunDir] };
}

/** przywraca niebo z kopii (do tego samego obiektu - silnik trzyma do niego referencje) */
export function restoreSky(dst: SkyLike, src: SkyLike) {
  Object.assign(dst, snapshotSky(src));
}

const H = {
  top: hexRgb(HELL.top),
  hor: hexRgb(HELL.horizon),
  bot: hexRgb(HELL.bottom),
  fog: hexRgb(HELL.fog),
  tint: hexRgb(HELL.tint),
  ground: hexRgb(HELL.ground),
  clouds: hexRgb(HELL.clouds),
  rift: hexRgb(HELL.rift),
  sun: [1, 0.32, 0.08] as const,
};

/** kolor pęknięć nieba */
export const RIFT_COLOR: readonly number[] = H.rift;

/** miesza niebo z piekłem (k = 0..1, zmienia `s`); zwraca nowe światło nieba */
export function hellSky(s: SkyLike, light: number, k: number): number {
  const t = Math.max(0, Math.min(1, k));
  if (t <= 0) return light;
  s.top = mix3(s.top, H.top, t);
  s.hor = mix3(s.hor, H.hor, t);
  s.bot = mix3(s.bot, H.bot, t);
  s.fog = mix3(s.fog, H.fog, t);
  s.tint = mix3(s.tint, H.tint, t);
  s.ground = mix3(s.ground, H.ground, t);
  // ciemne chmury popiołu
  s.clouds = [...mix3(s.clouds, H.clouds, t), Math.max(s.clouds[3] ?? 0, 0.85 * t)];
  // słońce czerwienieje i przygasa, gwiazdy znikają za dymem
  s.sunDisc = [...mix3(s.sunDisc, H.sun, t), (s.sunDisc[3] ?? 0) * (1 - 0.4 * t)];
  s.stars = s.stars * (1 - t);
  return light + (HELL.light - light) * t;
}

/** stan nakładki w silniku: k (piekło), rift (pęknięcia) i kopia zwykłego nieba na czas klatki */
export class SkyOverrideState {
  k = 0;
  rift = 0;
  private base: { sky: SkyLike; light: number } | null = null;

  set(k: number, rift: number) {
    this.k = Number.isFinite(k) ? Math.max(0, Math.min(1, k)) : 0;
    this.rift = Number.isFinite(rift) ? Math.max(0, Math.min(1, rift)) : 0;
  }

  /** niebo zmieniono z zewnątrz (setSky, kierunek słońca): to jest nowa podstawa */
  invalidate() {
    this.base = null;
  }

  /** początek klatki: wraca zwykłe niebo; zwraca jego światło (albo `light`, gdy nakładki nie było) */
  begin(sky: SkyLike, light: number): number {
    if (!this.base) return light;
    restoreSky(sky, this.base.sky);
    const l = this.base.light;
    this.base = null;
    return l;
  }

  /** po policzeniu atmosfery: kopia na bok i mieszanie z piekłem; zwraca światło do rysowania */
  apply(sky: SkyLike, light: number): number {
    const hell = this.k > 0.001 || this.rift > 0.001;
    if (!hell && !this.fx) return light;
    this.base = { sky: snapshotSky(sky), light };
    const l = hell ? hellSky(sky, light, this.k) : light;
    return this.fx ? this.fx(sky, l) : l;
  }

  /** dodatki Studia 3D v2 (mgła, atmosfera, gwiazdy - patrz worldFx.ts): stosowane po policzeniu nieba, cofane razem z nakładką */
  fx: ((sky: SkyLike, light: number) => number) | null = null;
}
