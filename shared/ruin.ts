// KONIEC ŚWIATA w wielkiej walce (shared/sim/bigBattle.ts + shared/sim/worldRuin.ts): wspólne dla serwera i klientów
// - stan zniszczenia wysyłany graczom (wiadomość "ruin": niebo, pęknięcia nieba, żar, płonące miejsca),
// - piekielna paleta nieba i mieszanie kolorów (Apex: nakładka na niebo w obu silnikach, Babylon: odcień nieba),
// - limity (telefony: ile ognia, klocków gruzu, lawy).
// Wszystko jest chwilowe: koniec walki / przerwanie / restart serwera = świat, niebo i gracze wracają do normy,
// a do zapisanej gry nic nie trafia (zmiany żyją tylko w pamięci pokoju).
import type { SkyboxDef } from "./skybox.ts";

/** stan zniszczenia u graczy (także dla wchodzących w trakcie) */
export interface RuinState {
  on: boolean;
  /** jak bardzo piekielne jest niebo 0..1 */
  sky: number;
  /** pęknięcia nieba 0..1 (powyżej ~0.6 niebo się rozpada na kawałki) */
  rift: number;
  /** żar i popiół w powietrzu 0..1 */
  embers: number;
  /** stałe drganie ziemi 0..1 */
  rumble: number;
  /** nazwa etapu (do napisów i testów) */
  stage: string;
  /** płonące miejsca [x, y, z, promień] */
  fires: [number, number, number, number][];
}

export const RUIN_OFF: RuinState = { on: false, sky: 0, rift: 0, embers: 0, rumble: 0, stage: "", fires: [] };

/** siła akcji (panel admina): 1 = pokaz bez obrażeń, 2 = wielka (domyślnie), 3 = apokalipsa */
export type RuinPower = 1 | 2 | 3;

/** limity zniszczenia na jedną walkę (rosną z siłą) - serwer pilnuje ich zawsze */
export function ruinLimits(power: RuinPower) {
  const k = power === 3 ? 1.4 : power === 2 ? 1 : 0.6;
  return {
    /** tymczasowe klocki (gruz, kawałki podłogi, kratery, lawa) */
    temps: Math.round(170 * k),
    /** klocki świata zmienione naraz (spalone, rozbite, zawalone) */
    touched: Math.round(420 * k),
    /** płonące miejsca naraz */
    fires: Math.round(26 * k),
    /** pęknięcia z lawą */
    cracks: Math.round(30 * k),
    /** kawałki, na które pęka jedna duża podłoga (bok siatki) */
    grid: power === 1 ? 3 : 4,
    /** meteoryty w powietrzu naraz */
    meteors: power === 3 ? 7 : 5,
    /** zmian klocków na jeden krok serwera (płynność sieci) */
    perTick: 40,
  };
}

/** promień bezpiecznej wyspy wokół miejsc startowych (tam nic się nie rozpada - odrodzeni gracze mają gdzie stanąć) */
export const SAFE_SPAWN_R = 14;

/** piekielne niebo (z gotowego nieba "Piekło", jaśniejszy horyzont od lawy) */
export const HELL = {
  top: "#1a0000",
  horizon: "#e2410f",
  bottom: "#ff7a1a",
  fog: "#7a1a06",
  tint: "#ff9a66",
  ground: "#6a2010",
  light: 0.72,
  clouds: "#2a0905",
  /** kolor pęknięć nieba */
  rift: "#ffb347",
} as const;

export type RGB = [number, number, number];

export function hexRgb(hex: string): RGB {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? parseInt(m[1], 16) : 0;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function rgbHex(c: RGB): string {
  return "#" + c.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0")).join("");
}

export const mix3 = (a: readonly number[], b: readonly number[], k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

/** kolor w stronę piekła (k = 0..1) - dla prostych silników (Babylon, kolor tła) */
export const hellMix = (hex: string, k: number, to: string = HELL.horizon) => rgbHex(mix3(hexRgb(hex), hexRgb(to), Math.max(0, Math.min(1, k))));

/** krzywa przejścia nieba: najpierw powoli czerwienieje, potem szybko robi się piekielne */
export const skyCurve = (k: number) => {
  const t = Math.max(0, Math.min(1, k));
  return t * t * (3 - 2 * t);
};

/** liczba z zakresu albo domyślna */
const num = (v: unknown, a: number, b: number, d = a) => (typeof v === "number" && Number.isFinite(v) ? Math.max(a, Math.min(b, v)) : d);

/** stan od serwera z sensownymi wartościami (klient nie ufa liczbom z sieci) */
export function cleanRuin(m: unknown): RuinState {
  if (!m || typeof m !== "object") return { ...RUIN_OFF, fires: [] };
  const v = m as Record<string, unknown>;
  const fires: RuinState["fires"] = [];
  if (Array.isArray(v.fires))
    for (const f of v.fires.slice(0, 64))
      if (Array.isArray(f) && f.length === 4 && f.every((n) => typeof n === "number" && Number.isFinite(n))) fires.push([f[0], f[1], f[2], Math.max(0.5, Math.min(8, f[3]))]);
  return {
    on: v.on === true,
    sky: num(v.sky, 0, 1),
    rift: num(v.rift, 0, 1),
    embers: num(v.embers, 0, 1),
    rumble: num(v.rumble, 0, 1),
    stage: typeof v.stage === "string" ? v.stage.slice(0, 24) : "",
    fires,
  };
}

/**
 * Gotowe niebo (SkyboxDef) wymieszane z piekłem - dla prostszych silników (Babylon), które rysują niebo z definicji.
 * `base` = niebo gry (null = zwykły kolor `color`), k = 0..1.
 */
export function hellSkyDef(base: SkyboxDef | null, color: string, k: number): SkyboxDef {
  const t = Math.max(0, Math.min(1, k));
  const b: SkyboxDef = base ?? { id: "custom", name: "", icon: "", top: color, horizon: color, bottom: color, fog: color, light: 1, tint: "#ffffff", ground: "#8c8c99" };
  const m = (a: string, h: string) => rgbHex(mix3(hexRgb(a), hexRgb(h), t));
  return {
    ...b,
    id: "hell-mix",
    top: m(b.top, HELL.top),
    horizon: m(b.horizon, HELL.horizon),
    bottom: m(b.bottom, HELL.bottom),
    fog: m(b.fog, HELL.fog),
    tint: m(b.tint, HELL.tint),
    ground: m(b.ground, HELL.ground),
    light: b.light + (HELL.light - b.light) * t,
    clouds: { count: Math.max(b.clouds?.count ?? 0, Math.round(24 * t)), color: m(b.clouds?.color ?? "#ffffff", HELL.clouds), alpha: Math.max(b.clouds?.alpha ?? 0, 0.8 * t) },
    stars: t > 0.5 ? 0 : b.stars,
  };
}
