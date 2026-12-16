// Kopalnia w grach 2D: narzędzia, ulepszenia i ich ceny. Te same wzory liczy serwer (sprawdzanie)
// i gracz (wygląd sklepu, przewidywanie zasięgu), więc obie strony zawsze się zgadzają.
import type { DigTool2D, MineUpgrade2D, Mining2D } from "./types2d.ts";

export type UpgradeId = MineUpgrade2D["id"];
export const UPGRADE_IDS: UpgradeId[] = ["power", "radius", "fuel", "speed", "cargo"];

/** Statystyki kopacza po ulepszeniach */
export interface MineStats {
  /** mnożnik mocy narzędzi */
  power: number;
  /** dodatkowy promień (bloki) */
  radius: number;
  /** paliwo plecaka (s) */
  fuel: number;
  /** prędkość chodzenia / lotu w bok (px/s) */
  speed: number;
  /** najszybsze wznoszenie (px/s) */
  rise: number;
  /** ciąg plecaka (px/s²) */
  thrust: number;
  /** pojemność plecaka na rudy */
  cargo: number;
}

export function mineStats(levels: Partial<Record<UpgradeId, number>>): MineStats {
  const l = (k: UpgradeId) => Math.max(0, Math.floor(levels[k] ?? 0));
  return {
    power: 1 + 0.6 * l("power"),
    radius: 0.35 * l("radius"),
    fuel: 2.5 + 1.25 * l("fuel"),
    speed: 120 + 16 * l("speed"),
    rise: 170 + 22 * l("speed"),
    thrust: 1250 + 90 * l("speed"),
    cargo: 25 + 25 * l("cargo"),
  };
}

/** cena następnego poziomu (null = już maks.) */
export function upgradePrice(u: MineUpgrade2D, level: number): number | null {
  if (level >= u.max) return null;
  return Math.round(u.price * u.growth ** level);
}

/** Opis efektu ulepszenia dla gracza */
export function upgradeEffect(id: UpgradeId, s: MineStats): string {
  switch (id) {
    case "power": return `moc x${s.power.toFixed(1)}`;
    case "radius": return `+${s.radius.toFixed(2)} bloku zasięgu rażenia`;
    case "fuel": return `${s.fuel.toFixed(1)} s lotu`;
    case "speed": return `${s.speed} px/s`;
    case "cargo": return `${s.cargo} rud w plecaku`;
  }
}

const num = (v: unknown, min: number, max: number, def: number) => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};
const rec = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

export function sanitizeMining(raw: unknown): Mining2D | undefined {
  const m = rec(raw);
  if (!Array.isArray(m.tools)) return undefined;
  const ids = new Set<string>();
  const tools: DigTool2D[] = [];
  for (const r of m.tools.slice(0, 8)) {
    const t = rec(r);
    const id = typeof t.id === "string" ? t.id.slice(0, 30) : "";
    if (!id || ids.has(id)) continue;
    ids.add(id);
    tools.push({
      id,
      name: (typeof t.name === "string" ? t.name : "Narzędzie").slice(0, 30) || "Narzędzie",
      kind: t.kind === "flame" || t.kind === "bomb" ? t.kind : "drill",
      power: num(t.power, 0.1, 1000, 1),
      radius: num(t.radius, 0.5, 12, 1.5),
      range: num(t.range, 1, 30, 3),
      rate: num(t.rate, 0.2, 20, 6),
      price: Math.round(num(t.price, 0, 1e9, 0)),
    });
  }
  if (!tools.length) return undefined;
  const ups: Mining2D["upgrades"] = [];
  for (const r of Array.isArray(m.upgrades) ? m.upgrades.slice(0, 10) : []) {
    const u = rec(r);
    if (!UPGRADE_IDS.includes(u.id as UpgradeId) || ups.some((x) => x.id === u.id)) continue;
    ups.push({
      id: u.id as UpgradeId,
      name: (typeof u.name === "string" ? u.name : String(u.id)).slice(0, 30),
      max: Math.round(num(u.max, 0, 50, 10)),
      price: Math.round(num(u.price, 1, 1e9, 50)),
      growth: num(u.growth, 1, 10, 1.6),
    });
  }
  return {
    tools,
    upgrades: ups,
    bombPrice: Math.round(num(m.bombPrice, 0, 1e9, 20)),
    startBombs: Math.round(num(m.startBombs, 0, 99, 3)),
    metersPerCell: num(m.metersPerCell, 0.01, 100, 0.5),
  };
}
