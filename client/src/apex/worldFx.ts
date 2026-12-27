// Apex (oba silniki): dodatki oświetlenia i efekty obrazu ze Studia 3D v2 (WorldData.fx) - światło otoczenia, ekspozycja, mgła, atmosfera, rozmiar słońca,
// gwiazdy, korekcja kolorów, poświata (bloom), promienie słońca i głębia ostrości. Ten moduł liczy tylko wartości (bez DOM i WebGL);
// renderery (renderer.ts, gpuRenderer.ts) pytają o nie przez `setWorldFx`. Bez `fx` (stare gry) nic się nie zmienia.
import type { WorldFx } from "../../../shared/types.ts";
import { hexRgb } from "../../../shared/worldFx.ts";
import type { ColorGrade } from "./cinema.ts";
import type { SkyLike } from "./skyOverride.ts";

type V3 = [number, number, number];
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const mix = (a: number[], b: number[], t: number): number[] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** wartości domyślne Lighting w Studiu (jasność otoczenia, od której liczymy mnożnik) */
const AMBIENT_REF = [0x70 / 255, 0x70 / 255, 0x70 / 255];
const OUTDOOR_REF = [0x80 / 255, 0x80 / 255, 0x80 / 255];

export interface FxState {
  /** mnożnik światła otoczenia (nieba i ziemi) */
  ambMul: V3;
  /** rozmiar tarczy słońca (1 = zwykły) */
  sunSize: number;
  /** mnożnik gwiazd */
  stars: number;
  fogColor: V3 | null;
  fogStart: number;
  /** 0..1: o ile atmosfera skraca widoczność */
  density: number;
  horizonTint: V3 | null;
  horizonK: number;
  /** korekcja kolorów mnożona z automatyczną (pora dnia, pogoda) */
  grade: { exposure: number; contrast: number; saturation: number; tint: V3 } | null;
  bloom: { amount: number; threshold: number } | null;
  /** mnożnik siły promieni słońca (1 = jak w grach bez efektu) */
  rays: number | null;
  dof: { aperture: number; focus: number; band: number } | null;
}

export function buildFxState(fx: WorldFx | undefined | null): FxState | null {
  if (!fx) return null;
  const amb = fx.ambient ? hexRgb(fx.ambient) : AMBIENT_REF;
  const out = fx.outdoorAmbient ? hexRgb(fx.outdoorAmbient) : OUTDOOR_REF;
  const ambMul: V3 = [0, 1, 2].map((i) => clamp((((amb[i] + out[i]) / 2) / ((AMBIENT_REF[i] + OUTDOOR_REF[i]) / 2)), 0.1, 3)) as V3;
  const a = fx.atmosphere;
  const st: FxState = {
    ambMul,
    sunSize: clamp(fx.sunSize ?? 1, 0, 5),
    stars: clamp(fx.stars ?? 1, 0, 2),
    fogColor: fx.fogColor ? (hexRgb(fx.fogColor) as V3) : a ? (hexRgb(a.color) as V3) : null,
    fogStart: fx.fogStart ?? 0,
    density: a ? clamp(a.density, 0, 1) : 0,
    horizonTint: a ? (hexRgb(a.decay) as V3) : null,
    horizonK: a ? clamp(a.haze * 0.08 + a.density * 0.25 + a.offset * 0.2, 0, 0.6) : 0,
    grade: null,
    bloom: null,
    rays: null,
    dof: null,
  };
  const cc = fx.colorCorrection;
  // ekspozycja w stopniach przysłony (EV): +1 = dwa razy jaśniej
  const ev = Math.pow(2, clamp(fx.exposure ?? 0, -3, 3));
  if (cc || fx.exposure) {
    const t = cc ? hexRgb(cc.tint) : [1, 1, 1];
    st.grade = {
      exposure: ev * (cc ? 1 + clamp(cc.brightness, -1, 1) : 1),
      contrast: cc ? 1 + clamp(cc.contrast, -1, 1) : 1,
      saturation: cc ? 1 + clamp(cc.saturation, -1, 1) : 1,
      tint: t as V3,
    };
  }
  if (fx.bloom) st.bloom = { amount: clamp(fx.bloom.intensity, 0, 3), threshold: clamp(1.75 * (fx.bloom.threshold / 0.9), 0.5, 5) };
  if (fx.sunRays) st.rays = clamp(fx.sunRays.intensity / 0.25, 0, 4);
  if (fx.dof) st.dof = { aperture: clamp(fx.dof.farIntensity * 2.2, 0.05, 3), focus: Math.max(0.5, fx.dof.focusDistance), band: Math.max(0, fx.dof.inFocusRadius * 0.5) };
  return st;
}

/** mgła i niebo (po policzeniu atmosfery): kolor mgły, zamglony horyzont, gwiazdy; zwraca światło bez zmian */
export function applyFxSky(sky: SkyLike, st: FxState, light: number): number {
  if (st.fogColor) {
    const k = st.density > 0 ? 0.55 + 0.4 * st.density : 0.95;
    sky.fog = mix(sky.fog, st.fogColor, k);
  }
  if (st.horizonTint && st.horizonK > 0) sky.hor = mix(sky.hor, st.horizonTint, st.horizonK);
  if (st.stars !== 1) sky.stars = sky.stars * st.stars;
  return light;
}

/** początek i koniec mgły po uwzględnieniu FogStart i gęstości atmosfery */
export function fxFog(st: FxState, start: number, end: number): [number, number] {
  let e = end;
  let s = start;
  if (st.density > 0) e = end / (1 + st.density * 3);
  if (st.fogStart > 0) s = st.fogStart;
  else if (st.density > 0) s = Math.min(start, e * 0.3);
  s = Math.min(s, e - 1);
  return [Math.max(0, s), Math.max(2, e)];
}

/** korekcja kolorów obrazu: automatyczna (pora dnia) razem z efektem Studia */
export function fxGrade(g: ColorGrade, st: FxState | null): ColorGrade {
  const f = st?.grade;
  if (!f) return g;
  return {
    ...g,
    exposure: g.exposure * f.exposure,
    contrast: g.contrast * f.contrast,
    saturation: g.saturation * f.saturation,
    tint: [g.tint[0] * f.tint[0], g.tint[1] * f.tint[1], g.tint[2] * f.tint[2]],
  };
}
