// Czcionki GUI. Żadnych plików z internetu: każda nazwa to zestaw czcionek systemowych (Windows, macOS, Android, iOS, Linux),
// więc nie ma kłopotu z licencjami, a napisy wyglądają podobnie wszędzie. Nazwy z Robloxa (SourceSans, GothamBold, Arcade...) działają dalej.

export interface GuiFont {
  id: string;
  label: string;
  family: string;
  weight: number;
  italic?: boolean;
  /** odstęp między literami (em) */
  spacing?: number;
  /** wielkie litery (np. styl pikselowy) */
  upper?: boolean;
}

const SANS = "'Source Sans 3', 'Source Sans Pro', 'Segoe UI', Roboto, 'Helvetica Neue', system-ui, sans-serif";
const ROUND = "ui-rounded, 'SF Pro Rounded', 'Nunito', 'Varela Round', 'Segoe UI Variable Display', 'Segoe UI', system-ui, sans-serif";
const GEO = "'Montserrat', 'Gotham', 'Century Gothic', 'Avenir Next', 'Trebuchet MS', 'Segoe UI', system-ui, sans-serif";
const SERIF = "Georgia, 'Palatino Linotype', 'Book Antiqua', 'Times New Roman', serif";
const MONO = "ui-monospace, 'Cascadia Code', Consolas, Menlo, 'Courier New', monospace";
const HAND = "'Segoe Print', 'Bradley Hand', 'Comic Neue', 'Comic Sans MS', cursive";
const COMIC = "'Comic Sans MS', 'Comic Neue', 'Chalkboard SE', cursive";
const IMPACT = "Impact, 'Arial Narrow Bold', 'Haettenschweiler', 'Arial Black', sans-serif";
const BLACK = "'Arial Black', 'Segoe UI Black', 'Helvetica Neue', Impact, sans-serif";
const SCIFI = "'Eurostile', 'Bank Gothic', 'Orbitron', 'Segoe UI', 'Trebuchet MS', sans-serif";
const PIXEL = "'Press Start 2P', 'Courier New', 'Lucida Console', monospace";

export const GUI_FONTS: GuiFont[] = [
  { id: "SourceSans", label: "Zwykła", family: SANS, weight: 400 },
  { id: "SourceSansBold", label: "Zwykła gruba", family: SANS, weight: 700 },
  { id: "SourceSansItalic", label: "Zwykła pochyła", family: SANS, weight: 400, italic: true },
  { id: "Gotham", label: "Geometryczna", family: GEO, weight: 500 },
  { id: "GothamBold", label: "Geometryczna gruba", family: GEO, weight: 700 },
  { id: "GothamBlack", label: "Geometryczna czarna", family: GEO, weight: 900 },
  { id: "Rounded", label: "Zaokrąglona", family: ROUND, weight: 600 },
  { id: "RoundedBold", label: "Zaokrąglona gruba", family: ROUND, weight: 800 },
  { id: "Cartoon", label: "Komiks", family: COMIC, weight: 700 },
  { id: "Handwritten", label: "Odręczna", family: HAND, weight: 500 },
  { id: "Antique", label: "Z szeryfami", family: SERIF, weight: 400 },
  { id: "AntiqueBold", label: "Z szeryfami gruba", family: SERIF, weight: 700 },
  { id: "Fantasy", label: "Fantasy", family: SERIF, weight: 700, italic: true, spacing: 0.03 },
  { id: "Arcade", label: "Plakat", family: IMPACT, weight: 400, spacing: 0.02 },
  { id: "Heavy", label: "Ciężka", family: BLACK, weight: 900 },
  { id: "SciFi", label: "Kosmiczna", family: SCIFI, weight: 600, spacing: 0.08, upper: true },
  { id: "Pixel", label: "Pikselowa", family: PIXEL, weight: 400, spacing: 0.04 },
  { id: "Code", label: "Kod", family: MONO, weight: 400 },
  { id: "CodeBold", label: "Kod gruby", family: MONO, weight: 700 },
];

const BY_ID = new Map(GUI_FONTS.map((f) => [f.id, f]));
/** stare i robloxowe nazwy -> nasze */
const ALIAS: [RegExp, string][] = [
  [/^(Code|Mono|Inconsolata|RobotoMono|Ubuntu.*Mono)/i, "Code"],
  [/^(Cartoon|Comic|FredokaOne|Bubblegum|PatrickHand|Indie)/i, "Cartoon"],
  [/^(Antique|Garamond|Merriweather|Bodoni|Legacy|Grenze)/i, "Antique"],
  [/^(Fantasy|Creepster)/i, "Fantasy"],
  [/^(Arcade|PressStart|Bangers|Luckiest|Permanent|Oswald)/i, "Arcade"],
  [/^(Michroma|SciFi|Orbitron)/i, "SciFi"],
  [/^(Nunito|Fredoka|Quicksand|Baloo)/i, "Rounded"],
  [/^(Gotham|Montserrat|Jura|Highway)/i, "GothamBold"],
  [/^(Heavy|Black)/i, "Heavy"],
];

/** czcionka po nazwie; Bold / Italic z elementu dokładają grubość i pochylenie */
export function fontOf(name: unknown, bold = false, italic = false): GuiFont {
  const raw = typeof name === "string" && name ? name : "SourceSans";
  let f = BY_ID.get(raw);
  if (!f) {
    const alias = ALIAS.find(([re]) => re.test(raw));
    f = alias ? BY_ID.get(alias[1]) : undefined;
    if (!f) f = BY_ID.get("SourceSans")!;
    // dawne nazwy z "Bold" w środku
    if (/Bold/.test(raw) && f.weight < 700) f = { ...f, weight: 700 };
    if (/Black|Heavy/.test(raw) && f.weight < 900) f = { ...f, weight: 900 };
  }
  if (bold && f.weight < 700) f = { ...f, weight: 700 };
  if (italic) f = { ...f, italic: true };
  return f;
}

export const FONT_IDS = GUI_FONTS.map((f) => f.id);
