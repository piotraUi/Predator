// Zestawy stylów GUI (motywy). Gotowe komponenty (guiComponents.ts) zapisują w elementach ROLE (BgRole = "primary",
// TextRole = "text", RadiusRole = "md"...), a applyTheme zamienia je na kolory, rogi, cienie i czcionki wybranego motywu.
// Dzięki temu jedno kliknięcie w edytorze zmienia wygląd całego GUI, a AI wybiera motyw jednym słowem.
import type { GuiNode } from "./guiTree.ts";
import type { LuaValue } from "./scripting/lua.ts";

const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);

export const ROLES = ["bg", "surface", "surface2", "primary", "primaryText", "accent", "text", "muted", "success", "danger", "warn", "stroke", "shadow"] as const;
export type Role = (typeof ROLES)[number];

export type ButtonLook = "flat" | "chunky" | "outline" | "glass" | "neon" | "pixel";

export interface GuiTheme {
  id: string;
  name: string;
  desc: string;
  colors: Record<Role, string>;
  /** przezroczystość paneli (0 = pełne, 0.2 = szkło) */
  panelAlpha: number;
  /** rogi w pikselach (przy ekranie 1280x720): małe, średnie, duże */
  radius: [number, number, number];
  heading: string;
  body: string;
  /** grubość obwódki paneli */
  stroke: number;
  /** cień: rozmycie, przesunięcie w dół, przezroczystość (0-1), poświata zamiast cienia */
  shadow: { blur: number; y: number; alpha: number; glow?: boolean };
  button: ButtonLook;
  /** delikatne przejścia kolorów na panelach i przyciskach */
  gradient: boolean;
  /** rozmycie tła za panelami (szkło) */
  blur: number;
  /** dźwięki interfejsu: "soft" | "arcade" | "pixel" */
  sound: string;
}

const c = (o: Partial<Record<Role, string>> & Pick<Record<Role, string>, "bg" | "surface" | "surface2" | "primary" | "text">): Record<Role, string> => ({
  primaryText: "#ffffff", accent: o.primary, muted: o.text, success: "#3ddc84", danger: "#ff4d5e", warn: "#ffc53d", stroke: o.surface2, shadow: "#000000", ...o,
});

export const THEMES: GuiTheme[] = [
  {
    id: "neon", name: "Neon Arcade", desc: "ciemne tło, różowo-błękitna poświata, arcade",
    colors: c({ bg: "#0b0720", surface: "#16103a", surface2: "#241a56", primary: "#ff2fa8", accent: "#19f2ff", text: "#f4eeff", muted: "#9a8fd1", success: "#3dffa0", danger: "#ff4466", warn: "#ffd23f", stroke: "#19f2ff", shadow: "#ff2fa8" }),
    panelAlpha: 0.04, radius: [8, 14, 22], heading: "GothamBlack", body: "Gotham", stroke: 2, shadow: { blur: 22, y: 0, alpha: 0.55, glow: true }, button: "neon", gradient: true, blur: 0, sound: "arcade",
  },
  {
    id: "candy", name: "Cukierek", desc: "jasne, różowe, grube zaokrąglone przyciski",
    colors: c({ bg: "#ffd9ee", surface: "#fff4fb", surface2: "#ffe0f1", primary: "#ff5fa8", accent: "#7a5cff", text: "#5b2146", muted: "#a0678c", success: "#2fc98a", danger: "#ff4d6d", warn: "#ffb020", stroke: "#ffb3da", shadow: "#a8195e" }),
    panelAlpha: 0, radius: [12, 20, 32], heading: "RoundedBold", body: "Rounded", stroke: 3, shadow: { blur: 0, y: 6, alpha: 0.28 }, button: "chunky", gradient: true, blur: 0, sound: "soft",
  },
  {
    id: "glass", name: "Ciemne szkło", desc: "przezroczyste panele z rozmyciem, nowoczesne",
    colors: c({ bg: "#0a0f1c", surface: "#161d33", surface2: "#242d4a", primary: "#5b8cff", accent: "#9b7bff", text: "#eef2ff", muted: "#9aa6c8", success: "#34d399", danger: "#fb7185", warn: "#fbbf24", stroke: "#ffffff", shadow: "#000000" }),
    panelAlpha: 0.32, radius: [8, 16, 24], heading: "GothamBold", body: "Gotham", stroke: 1, shadow: { blur: 30, y: 12, alpha: 0.5 }, button: "glass", gradient: false, blur: 14, sound: "soft",
  },
  {
    id: "clean", name: "Jasny czysty", desc: "białe karty, niebieski przycisk, jak w aplikacji",
    colors: c({ bg: "#e8edf6", surface: "#ffffff", surface2: "#eef2fa", primary: "#2f6bff", accent: "#ff7a1a", text: "#1b2433", muted: "#6b7794", success: "#16a34a", danger: "#dc2626", warn: "#d97706", stroke: "#d5dcec", shadow: "#1b2a55" }),
    panelAlpha: 0, radius: [8, 14, 22], heading: "GothamBold", body: "SourceSans", stroke: 1, shadow: { blur: 24, y: 8, alpha: 0.22 }, button: "flat", gradient: false, blur: 0, sound: "soft",
  },
  {
    id: "fantasy", name: "Pergamin", desc: "papier, brąz i złoto, gra fantasy / RPG",
    colors: c({ bg: "#2a1a0e", surface: "#f0dfb8", surface2: "#e2cc99", primary: "#8b2f1f", primaryText: "#fff3d6", accent: "#c8921c", text: "#3a2410", muted: "#7a5a32", success: "#3f7a2a", danger: "#a3201a", warn: "#c8921c", stroke: "#6b4616", shadow: "#1a0e04" }),
    panelAlpha: 0, radius: [4, 8, 12], heading: "AntiqueBold", body: "Antique", stroke: 3, shadow: { blur: 14, y: 6, alpha: 0.5 }, button: "chunky", gradient: true, blur: 0, sound: "soft",
  },
  {
    id: "scifi", name: "Sci-Fi HUD", desc: "cienkie błękitne linie, kanciaste ramki, kosmos",
    colors: c({ bg: "#02080d", surface: "#08202c", surface2: "#0d3142", primary: "#00e0ff", primaryText: "#001a22", accent: "#ff9d1a", text: "#d8f6ff", muted: "#6aa6b8", success: "#2dffa0", danger: "#ff4155", warn: "#ffb52e", stroke: "#00e0ff", shadow: "#00e0ff" }),
    panelAlpha: 0.12, radius: [2, 4, 8], heading: "SciFi", body: "SciFi", stroke: 1, shadow: { blur: 18, y: 0, alpha: 0.4, glow: true }, button: "outline", gradient: false, blur: 4, sound: "arcade",
  },
  {
    id: "cartoon", name: "Komiks", desc: "gruba czarna obwódka, żółty przycisk, wesoło",
    colors: c({ bg: "#7fd0ff", surface: "#ffffff", surface2: "#fff3b0", primary: "#ffcf1f", primaryText: "#1a1a1a", accent: "#ff4d6d", text: "#1a1a1a", muted: "#555555", success: "#3ddc84", danger: "#ff4d4d", warn: "#ff9f1c", stroke: "#1a1a1a", shadow: "#1a1a1a" }),
    panelAlpha: 0, radius: [10, 18, 28], heading: "Cartoon", body: "Cartoon", stroke: 4, shadow: { blur: 0, y: 8, alpha: 1 }, button: "chunky", gradient: false, blur: 0, sound: "soft",
  },
  {
    id: "mono", name: "Minimalistyczny", desc: "czerń, biel i jeden akcent, dużo odstępów",
    colors: c({ bg: "#0c0c0e", surface: "#17171a", surface2: "#222226", primary: "#f2f2f4", primaryText: "#111113", accent: "#ff5a36", text: "#f2f2f4", muted: "#8b8b94", success: "#4ade80", danger: "#ff5a36", warn: "#facc15", stroke: "#2c2c31", shadow: "#000000" }),
    panelAlpha: 0, radius: [6, 10, 16], heading: "GothamBold", body: "Gotham", stroke: 1, shadow: { blur: 20, y: 8, alpha: 0.5 }, button: "flat", gradient: false, blur: 0, sound: "soft",
  },
  {
    id: "forest", name: "Las", desc: "zielenie i drewno, gry przyrodnicze i farmy",
    colors: c({ bg: "#10241a", surface: "#25422f", surface2: "#315a3e", primary: "#8ddb5c", primaryText: "#10260c", accent: "#ffd86b", text: "#effbe8", muted: "#9cc7a0", success: "#8ddb5c", danger: "#ee6a4a", warn: "#ffd86b", stroke: "#7a5230", shadow: "#06120b" }),
    panelAlpha: 0, radius: [8, 14, 22], heading: "RoundedBold", body: "Rounded", stroke: 3, shadow: { blur: 0, y: 6, alpha: 0.4 }, button: "chunky", gradient: true, blur: 0, sound: "soft",
  },
  {
    id: "pixel", name: "Retro Piksele", desc: "ostre rogi, gruba ramka, pikselowa czcionka",
    colors: c({ bg: "#1b1b2f", surface: "#3b3a5a", surface2: "#2a2945", primary: "#e63946", accent: "#ffd166", text: "#fdf6e3", muted: "#a8a6c8", success: "#6bd96b", danger: "#e63946", warn: "#ffd166", stroke: "#000000", shadow: "#000000" }),
    panelAlpha: 0, radius: [0, 0, 0], heading: "Pixel", body: "Pixel", stroke: 4, shadow: { blur: 0, y: 6, alpha: 1 }, button: "pixel", gradient: false, blur: 0, sound: "pixel",
  },
];

export const THEME_IDS = THEMES.map((t) => t.id);
export const DEFAULT_THEME = "glass";
export const themeById = (id: unknown): GuiTheme => THEMES.find((t) => t.id === id) ?? THEMES.find((t) => t.id === DEFAULT_THEME)!;

/** wariant motywu z podmienionymi kolorami (np. własny akcent gry); id zostaje bazowy, więc edytor dalej rozpoznaje motyw */
export const themeWith = (id: string, colors: Partial<Record<Role, string>>, extra: Partial<Omit<GuiTheme, "id" | "colors">> = {}): GuiTheme => {
  const base = themeById(id);
  return { ...base, ...extra, colors: { ...base.colors, ...colors } };
};

// ---------- kolory ----------
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (v: number[]) => "#" + v.map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, "0")).join("");
/** rozjaśnienie (amt > 0) albo przyciemnienie (amt < 0), -1..1 */
export const shade = (hex: string, amt: number) => toHex(rgb(hex).map((x) => (amt >= 0 ? x + (255 - x) * amt : x * (1 + amt))));
export const mixColors = (a: string, b: string, t: number) => {
  const [x, y] = [rgb(a), rgb(b)];
  return toHex(x.map((v, i) => v + (y[i] - v) * t));
};
const luma = (hex: string) => {
  const [r, g, b] = rgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
};
/** czytelny kolor napisu na danym tle */
export const onColor = (bg: string, light = "#ffffff", dark = "#111111") => (luma(bg) > 0.6 ? dark : light);

export const roleColor = (t: GuiTheme, role: unknown): string | undefined => (typeof role === "string" && (ROLES as readonly string[]).includes(role) ? t.colors[role as Role] : undefined);

const RADIUS: Record<string, (t: GuiTheme) => number> = {
  none: () => 0,
  sm: (t) => t.radius[0],
  md: (t) => t.radius[1],
  lg: (t) => t.radius[2],
  pill: () => 999,
};

/**
 * Nakłada motyw: elementy z BgRole / TextRole / ImageRole, UICorner z RadiusRole, UIStroke z ColorRole, UIShadow z ShadowRole,
 * UIGradient z GradRole, napisy z FontRole. Reszta zostaje nietknięta (zwraca nowe węzły tylko tam, gdzie coś się zmienia).
 */
export function applyTheme(nodes: GuiNode[], theme: GuiTheme): GuiNode[] {
  return nodes.map((n) => {
    const p = n.props;
    const set: Record<string, LuaValue> = {};
    const bg = roleColor(theme, p.BgRole);
    if (bg) {
      set.BackgroundColor3 = bg;
      if (p.PanelAlpha === true) set.BackgroundTransparency = theme.panelAlpha;
    }
    const tx = roleColor(theme, p.TextRole);
    if (tx) set.TextColor3 = tx;
    const im = roleColor(theme, p.ImageRole);
    if (im) set.ImageColor3 = im;
    if (p.FontRole === "heading" || p.FontRole === "body") set.Font = p.FontRole === "heading" ? theme.heading : theme.body;
    if (n.cls === "UICorner" && typeof p.RadiusRole === "string" && RADIUS[p.RadiusRole]) set.CornerRadius = p.RadiusRole === "pill" ? { Scale: 0.5, Offset: 0 } : { Scale: 0, Offset: RADIUS[p.RadiusRole](theme) };
    if (n.cls === "UIStroke") {
      const sc = roleColor(theme, p.ColorRole);
      const dark = roleColor(theme, p.ShadeOf);
      if (dark) set.Color = shade(dark, num(p.Shade));
      else if (sc) set.Color = sc;
      if (typeof p.ThicknessMul === "number") set.Thickness = Math.max(0, theme.stroke * p.ThicknessMul);
      if (typeof p.StrokeAlpha === "number") set.Transparency = 1 - p.StrokeAlpha * (theme.id === "glass" ? 0.18 : 1);
    }
    if (n.cls === "UIShadow" && typeof p.Elevation === "number") {
      const e = p.Elevation;
      const col = theme.shadow.glow ? roleColor(theme, p.ColorRole ?? "primary") : theme.colors.shadow;
      Object.assign(set, {
        Color: col ?? theme.colors.shadow,
        Blur: Math.round(theme.shadow.blur * (0.6 + e * 0.4)),
        OffsetY: Math.round(theme.shadow.y * e),
        OffsetX: 0,
        Transparency: 1 - Math.min(1, theme.shadow.alpha * (theme.shadow.glow ? 1 : 0.8)),
        Enabled: e > 0,
      });
    }
    if (n.cls === "UIBlur") set.Radius = theme.blur, (set.Enabled = theme.blur > 0 && p.Always !== false);
    if (n.cls === "UIGradient" && typeof p.GradRole === "string") {
      // gradient MNOŻY kolor tła elementu: biały = bez zmian, szary = ciemniej (więc góra jasna, dół ciemniejszy)
      const dark = toHex([1, 1, 1].map(() => 255 * (1 - 0.32 * (typeof p.GradStrength === "number" ? p.GradStrength : 1))));
      set.Enabled = theme.gradient;
      set.Color = [{ t: 0, c: "#ffffff" }, { t: 1, c: dark }];
      set.Rotation = 90;
    }
    return Object.keys(set).length ? { ...n, props: { ...p, ...set } } : n;
  });
}
