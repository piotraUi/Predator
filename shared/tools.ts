// Gotowe szablony narzędzi i broni, ich ikony oraz wygląd z części (jak Tool z klocków w Roblox Studio).
import type { ToolDef, ToolModel, ToolPart, ToolType } from "./types.ts";

export const TOOL_TYPE_LABELS: Record<ToolType, string> = {
  melee: "Broń wręcz",
  ranged: "Broń strzelająca",
  heal: "Leczenie",
  boost: "Przyspieszenie",
  custom: "Własne (dla skryptów)",
};

export const TOOL_MODELS: Record<ToolModel, { label: string; icon: string }> = {
  sword: { label: "Miecz", icon: "🗡️" },
  axe: { label: "Topór", icon: "🪓" },
  hammer: { label: "Młot", icon: "🔨" },
  pistol: { label: "Pistolet", icon: "🔫" },
  rifle: { label: "Karabin", icon: "🎯" },
  blaster: { label: "Blaster", icon: "⚡" },
  wand: { label: "Różdżka", icon: "🪄" },
  medkit: { label: "Apteczka", icon: "🩹" },
  potion: { label: "Mikstura", icon: "🧪" },
  coffee: { label: "Kawa", icon: "☕" },
  phone: { label: "Telefon", icon: "📱" },
};

type Template = Omit<ToolDef, "id">;

export const TOOL_TEMPLATES: Template[] = [
  { name: "Miecz", type: "melee", model: "sword", color: "#c9d1d9", damage: 25, range: 7, cooldown: 0.6, heal: 0, boost: 0, starter: false },
  { name: "Topór", type: "melee", model: "axe", color: "#8b8f96", damage: 35, range: 6, cooldown: 1, heal: 0, boost: 0, starter: false },
  { name: "Młot", type: "melee", model: "hammer", color: "#6b6f76", damage: 45, range: 6, cooldown: 1.5, heal: 0, boost: 0, starter: false },
  { name: "Pistolet", type: "ranged", model: "pistol", color: "#2b2d31", damage: 15, range: 120, cooldown: 0.4, heal: 0, boost: 0, starter: false },
  { name: "Karabin", type: "ranged", model: "rifle", color: "#3d4a2f", damage: 20, range: 250, cooldown: 0.25, heal: 0, boost: 0, starter: false },
  { name: "Blaster", type: "ranged", model: "blaster", color: "#00d4ff", damage: 30, range: 150, cooldown: 0.8, heal: 0, boost: 0, starter: false },
  { name: "Różdżka", type: "ranged", model: "wand", color: "#b388ff", damage: 20, range: 90, cooldown: 0.5, heal: 0, boost: 0, starter: false },
  { name: "Apteczka", type: "heal", model: "medkit", color: "#ffffff", damage: 0, range: 0, cooldown: 5, heal: 40, boost: 0, starter: false },
  { name: "Mikstura", type: "heal", model: "potion", color: "#ff3b6b", damage: 0, range: 0, cooldown: 8, heal: 100, boost: 0, starter: false },
  { name: "Kawa", type: "boost", model: "coffee", color: "#6f4e37", damage: 0, range: 0, cooldown: 12, heal: 0, boost: 6, starter: false },
];

const tube = (name: string, d: number, h: number, x: number, y: number, z: number, color: string, more: Partial<ToolPart> = {}): ToolPart => ({ name, shape: "cylinder", x, y, z, sx: d, sy: h, sz: d, color, ...more });
const orb = (name: string, d: number, x: number, y: number, z: number, color: string, more: Partial<ToolPart> = {}): ToolPart => ({ name, shape: "sphere", x, y, z, sx: d, sy: d, sz: d, color, ...more });

/** Gotowe przedmioty zrobione z części (jedzenie i napoje do zużycia) - do szablonów w Studio i gier demo */
export const ITEM_PRESETS: Template[] = [
  {
    name: "Cola", type: "custom", model: "coffee", color: "#c8102e", damage: 0, range: 0, cooldown: 1.8, heal: 0, boost: 0, starter: false,
    icon: "🥤", anim: "drink", uses: 3, tip: [0, 0.85, -0.28],
    parts: [
      tube("Puszka", 0.55, 0.9, 0, 0.33, -0.28, "#c8102e"),
      tube("Etykieta", 0.565, 0.22, 0, 0.36, -0.28, "#f5f5f5"),
      tube("Wieczko", 0.5, 0.06, 0, 0.8, -0.28, "#c0c4c8", { material: "metal" }),
      tube("Dno", 0.5, 0.05, 0, -0.135, -0.28, "#c0c4c8", { material: "metal" }),
      tube("Słomka", 0.07, 0.5, 0.08, 0.98, -0.3, "#ffffff", { rz: 12 }),
    ],
  },
  {
    name: "Popcorn", type: "custom", model: "coffee", color: "#d62828", damage: 0, range: 0, cooldown: 1.6, heal: 0, boost: 0, starter: false,
    icon: "🍿", anim: "eat", uses: 5, tip: [0, 0.8, -0.35],
    parts: [
      { name: "Kubek", shape: "box", x: 0, y: 0.3, z: -0.35, sx: 0.6, sy: 0.7, sz: 0.6, color: "#d62828" },
      { name: "Pasek", shape: "box", x: -0.15, y: 0.3, z: -0.35, sx: 0.12, sy: 0.701, sz: 0.612, color: "#ffffff" },
      { name: "Pasek", shape: "box", x: 0.15, y: 0.3, z: -0.35, sx: 0.12, sy: 0.701, sz: 0.612, color: "#ffffff" },
      orb("Popcorn", 0.28, -0.15, 0.72, -0.4, "#fff1b8"),
      orb("Popcorn", 0.3, 0.12, 0.74, -0.3, "#fff6cf"),
      orb("Popcorn", 0.26, 0, 0.8, -0.45, "#ffe9a0"),
      orb("Popcorn", 0.24, 0.15, 0.7, -0.52, "#fff1b8"),
      orb("Popcorn", 0.25, -0.12, 0.75, -0.2, "#ffe9a0"),
    ],
  },
  {
    name: "Burger", type: "heal", model: "coffee", color: "#e0a95e", damage: 0, range: 0, cooldown: 1.6, heal: 25, boost: 0, starter: false,
    icon: "🍔", anim: "eat", uses: 2, tip: [0, 0.45, -0.4],
    parts: [
      tube("Bułka", 0.75, 0.16, 0, 0.05, -0.4, "#d9a05b"),
      tube("Kotlet", 0.8, 0.14, 0, 0.18, -0.4, "#5a3418"),
      { name: "Ser", shape: "box", x: 0, y: 0.27, z: -0.4, sx: 0.66, sy: 0.04, sz: 0.66, ry: 45, color: "#ffc928" },
      tube("Sałata", 0.84, 0.05, 0, 0.31, -0.4, "#5dbb46"),
      { name: "Bułka", shape: "sphere", x: 0, y: 0.42, z: -0.4, sx: 0.76, sy: 0.36, sz: 0.76, color: "#e0a95e" },
    ],
  },
];

export const toolIcon =(t: Pick<ToolDef, "model"> & { icon?: string }) => t.icon || (TOOL_MODELS[t.model]?.icon ?? "🔧");

/** najwięcej części w jednym narzędziu */
export const MAX_TOOL_PARTS = 40;
/** części narzędzia mieszczą się w tym sześcianie wokół uchwytu (jednostki postaci) */
export const TOOL_PART_LIMIT = 8;

const WOOD = "#7a4e2d", DARK = "#232323", GOLD = "#d4a017";

/** Gotowy model rozłożony na części - te same kształty, które rysuje silnik. `tip` = koniec lufy / ostrza. */
export function modelParts(model: ToolModel, color: string): { parts: ToolPart[]; tip: [number, number, number] } {
  const parts: ToolPart[] = [];
  const c = color;
  const box = (name: string, w: number, h: number, d: number, [x, y, z]: number[], col: string, material: ToolPart["material"] = "plastic") =>
    parts.push({ name, shape: "box", x, y, z, sx: w, sy: h, sz: d, color: col, material });
  const cyl = (name: string, dia: number, h: number, [x, y, z]: number[], col: string, o: { along?: boolean; material?: ToolPart["material"]; transparency?: number } = {}) =>
    parts.push({ name, shape: "cylinder", x, y, z, sx: dia, sy: h, sz: dia, ...(o.along ? { rx: 90 } : {}), color: col, material: o.material ?? "plastic", ...(o.transparency ? { transparency: o.transparency } : {}) });
  const ball = (name: string, dia: number, [x, y, z]: number[], col: string, material: ToolPart["material"] = "plastic", transparency = 0) =>
    parts.push({ name, shape: "sphere", x, y, z, sx: dia, sy: dia, sz: dia, color: col, material, ...(transparency ? { transparency } : {}) });
  let tip: [number, number, number] = [0, 0, 0];
  switch (model) {
    case "sword":
      cyl("Handle", 0.22, 0.7, [0, 0, 0], WOOD);
      box("Jelec", 0.9, 0.14, 0.22, [0, 0.35, 0], GOLD, "metal");
      box("Ostrze", 0.12, 2.8, 0.34, [0, 1.8, 0], c, "metal");
      cyl("Głowica", 0.3, 0.2, [0, -0.4, 0], GOLD, { material: "metal" });
      tip = [0, 3.2, 0];
      break;
    case "axe":
      cyl("Handle", 0.18, 2.4, [0, 0.7, 0], WOOD);
      box("Ostrze", 0.14, 0.8, 0.9, [0, 1.6, -0.45], c, "metal");
      tip = [0, 1.6, -0.9];
      break;
    case "hammer":
      cyl("Handle", 0.18, 2.4, [0, 0.7, 0], WOOD);
      box("Obuch", 0.6, 0.6, 1.3, [0, 1.9, 0], c, "metal");
      tip = [0, 1.9, -0.65];
      break;
    case "pistol":
      box("Handle", 0.26, 0.7, 0.4, [0, 0, 0.05], DARK);
      box("Zamek", 0.3, 0.38, 1.2, [0, 0.42, -0.3], c);
      cyl("Lufa", 0.14, 0.3, [0, 0.45, -1.0], DARK, { along: true });
      tip = [0, 0.45, -1.15];
      break;
    case "rifle":
      box("Handle", 0.24, 0.6, 0.35, [0, 0, 0], DARK);
      box("Korpus", 0.3, 0.42, 2.4, [0, 0.38, -0.5], c);
      box("Kolba", 0.26, 0.5, 0.9, [0, 0.3, 1.1], WOOD);
      cyl("Lufa", 0.12, 0.9, [0, 0.45, -2.1], DARK, { along: true });
      box("Celownik", 0.12, 0.2, 0.5, [0, 0.7, -0.4], DARK);
      tip = [0, 0.45, -2.55];
      break;
    case "blaster":
      box("Handle", 0.26, 0.6, 0.4, [0, 0, 0], DARK);
      cyl("Korpus", 0.45, 1.3, [0, 0.45, -0.5], "#e8e8e8", { along: true, material: "metal" });
      cyl("Wylot", 0.3, 0.3, [0, 0.45, -1.2], c, { along: true, material: "neon" });
      box("Listwa", 0.1, 0.1, 0.9, [0, 0.72, -0.5], c, "neon");
      tip = [0, 0.45, -1.4];
      break;
    case "wand":
      cyl("Handle", 0.1, 1.6, [0, 0.15, -0.6], WOOD, { along: true });
      ball("Kula", 0.3, [0, 0.15, -1.45], c, "neon");
      tip = [0, 0.15, -1.5];
      break;
    case "medkit":
      box("Handle", 0.9, 0.7, 0.4, [0, 0.2, -0.3], c);
      box("Krzyż", 0.5, 0.14, 0.42, [0, 0.2, -0.3], "#e53935", "neon");
      box("Krzyż", 0.14, 0.5, 0.42, [0, 0.2, -0.3], "#e53935", "neon");
      box("Rączka", 0.4, 0.1, 0.1, [0, 0.6, -0.3], DARK);
      tip = [0, 0.2, -0.6];
      break;
    case "potion":
      ball("Handle", 0.7, [0, 0.3, -0.2], c, "neon", 0.15);
      cyl("Szyjka", 0.22, 0.4, [0, 0.75, -0.2], "#dfe7ef", { transparency: 0.4 });
      cyl("Korek", 0.26, 0.14, [0, 0.98, -0.2], WOOD);
      tip = [0, 1, -0.2];
      break;
    case "phone":
      box("Handle", 0.42, 0.8, 0.08, [0, 0.35, -0.25], c);
      box("Ekran", 0.34, 0.66, 0.02, [0, 0.37, -0.3], "#4fc3f7", "neon");
      tip = [0, 0.8, -0.25];
      break;
    case "coffee":
      cyl("Handle", 0.58, 0.7, [0, 0.25, -0.25], "#fafafa");
      cyl("Kawa", 0.5, 0.05, [0, 0.58, -0.25], c);
      box("Ucho", 0.1, 0.34, 0.1, [0.33, 0.25, -0.25], "#fafafa");
      tip = [0, 0.7, -0.25];
      break;
  }
  return { parts, tip };
}

/** Części, z których rysuje się narzędzie: własne (`parts`) albo gotowy model */
export function toolParts(t: Pick<ToolDef, "model" | "color" | "parts">): ToolPart[] {
  return t.parts?.length ? t.parts : modelParts(t.model, t.color).parts;
}

/** Koniec lufy / ostrza: ustawiony ręcznie, z gotowego modelu albo przód (najdalsze -Z) części na wysokości ich środka (bez obrotów części) */
export function toolTipPoint(t: Pick<ToolDef, "model" | "color" | "parts" | "tip">): [number, number, number] {
  if (t.tip) return t.tip;
  if (!t.parts?.length) return modelParts(t.model, t.color).tip;
  let minZ = Infinity, minY = Infinity, maxY = -Infinity, sx = 0;
  // przedmiot w prawej dłoni (talerz w lewej i części widoczne tylko w ruchu się nie liczą)
  const right = t.parts.filter((p) => p.hand !== "left" && !p.during);
  for (const p of right.length ? right : t.parts) {
    if (p.z - p.sz / 2 < minZ) {
      minZ = p.z - p.sz / 2;
      sx = p.x;
    }
    minY = Math.min(minY, p.y - p.sy / 2);
    maxY = Math.max(maxY, p.y + p.sy / 2);
  }
  return [sx, (minY + maxY) / 2, minZ];
}
