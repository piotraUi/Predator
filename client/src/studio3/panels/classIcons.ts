// Ikony klas obiektów (jedno miejsce - Eksplorator, Toolbox, okno "Wstaw obiekt"). Identyfikatory z docs/studio3d-v2.md, rozdział 2.4.
// Brak ikony klasy = ikona klasy bazowej. Ikony to małe rysunki SVG 16x16 w kolorach kategorii (jak w Roblox Studio).
import { ancestry, getClass, hasClass } from "../../../../shared/inst/index.ts";

interface IconArt {
  /** kolor wiodący */
  c: string;
  /** wnętrze SVG (viewBox 0 0 16 16); "currentColor" = kolor wiodący */
  svg: string;
}

const F = (c: string) => `fill="${c}"`;
const S = (c: string, w = 1.4) => `fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;

const ART: Record<string, IconArt> = {
  datamodel: { c: "#8fb4ff", svg: `<circle cx="8" cy="8" r="6" ${S("#8fb4ff")}/><path d="M2 8h12M8 2c2.500 2 2.500 10 0 12M8 2c-2.500 2-2.500 10 0 12" ${S("#8fb4ff", 1)}/>` },
  workspace: { c: "#6cc3ff", svg: `<path d="M8 1.500 14 5v6l-6 3.500L2 11V5z" ${S("#6cc3ff")}/><path d="M2 5l6 3.500L14 5M8 8.500v6" ${S("#6cc3ff", 1)}/>` },
  players: { c: "#7ed89a", svg: `<circle cx="6" cy="5" r="2.300" ${F("#7ed89a")}/><path d="M1.500 13c0-3 2-4.500 4.500-4.500S10.500 10 10.500 13z" ${F("#7ed89a")}/><circle cx="11.500" cy="6" r="1.800" ${F("#4fb872")}/><path d="M11 9c2.500 0 3.800 1.500 3.800 4H11.500z" ${F("#4fb872")}/>` },
  lighting: { c: "#ffd54f", svg: `<circle cx="8" cy="8" r="3" ${F("#ffd54f")}/><path d="M8 1.500v2M8 12.500v2M1.500 8h2M12.500 8h2M3.400 3.400l1.400 1.400M11.200 11.200l1.400 1.400M12.600 3.400l-1.400 1.400M4.800 11.200l-1.400 1.400" ${S("#ffd54f", 1.2)}/>` },
  storage: { c: "#b0a090", svg: `<path d="M2 5h12v9H2z" ${F("#8d7b6a")}/><path d="M1.500 2.500h13V5h-13z" ${F("#b0a090")}/><path d="M6 8h4" ${S("#2b2118", 1.400)}/>` },
  script: { c: "#6ea8ff", svg: `<path d="M3 1.500h7l3 3v10H3z" ${F("#3e6fd0")}/><path d="M10 1.500v3h3" ${F("#8db4ff")}/><path d="M5 8h6M5 10.500h6M5 13h4" ${S("#dce8ff", 1)}/>` },
  localscript: { c: "#6ee0a0", svg: `<path d="M3 1.500h7l3 3v10H3z" ${F("#2f9a62")}/><path d="M10 1.500v3h3" ${F("#8be6b4")}/><path d="M5 8h6M5 10.500h6M5 13h4" ${S("#e0fbea", 1)}/>` },
  modulescript: { c: "#c7a0ff", svg: `<path d="M3 1.500h7l3 3v10H3z" ${F("#7b4fc4")}/><path d="M10 1.500v3h3" ${F("#cfb0ff")}/><path d="M5 8h6M5 10.500h6M5 13h4" ${S("#f0e6ff", 1)}/>` },
  folder: { c: "#e8c46a", svg: `<path d="M1.500 4h4.500l1.500 1.500h7v8h-13z" ${F("#e8c46a")}/><path d="M1.500 6.500h13" ${S("#b8913a", 1)}/>` },
  model: { c: "#5ec8c0", svg: `<path d="M8 1.500 14 4.800v6.400L8 14.500 2 11.200V4.800z" ${F("#2d9a93")}/><path d="M2 4.800 8 8l6-3.200M8 8v6.500" ${S("#b2f1ec", 1)}/>` },
  part: { c: "#9fb2c8", svg: `<path d="M8 2 14 5v6l-6 3-6-3V5z" ${F("#7d92aa")}/><path d="M2 5l6 3 6-3" ${S("#cfdaea", 1)}/><path d="M8 8v6" ${S("#4d5d70", 1)}/>` },
  spawn: { c: "#ffb74d", svg: `<rect x="2" y="10" width="12" height="3.500" rx=".6" ${F("#ffb74d")}/><path d="M8 2.500v6M5.500 6 8 8.500 10.500 6" ${S("#ffe0b2", 1.500)}/>` },
  seat: { c: "#c08a5c", svg: `<path d="M4 2h3.500v7H12v2H4z" ${F("#c08a5c")}/><path d="M5 11v3M11 11v3" ${S("#7c5636", 1.500)}/>` },
  union: { c: "#e07a7a", svg: `<rect x="1.500" y="1.500" width="8" height="8" rx="1" ${F("#e07a7a")}/><rect x="6.500" y="6.500" width="8" height="8" rx="1" ${F("#7ab0e0")}/>` },
  light: { c: "#ffe082", svg: `<path d="M8 1.500a4.500 4.500 0 0 0-2.500 8.200V11h5V9.700A4.500 4.500 0 0 0 8 1.500z" ${F("#ffe082")}/><path d="M6 12.800h4M6.800 14.500h2.400" ${S("#b9a560", 1.200)}/>` },
  particles: { c: "#ff9e6b", svg: `<circle cx="5" cy="11" r="2" ${F("#ff9e6b")}/><circle cx="10.500" cy="8" r="1.500" ${F("#ffcf6b")}/><circle cx="7" cy="4" r="1.200" ${F("#ffd9a0")}/><circle cx="12" cy="3.500" r=".9" ${F("#ff9e6b")}/><circle cx="12.500" cy="12" r="1" ${F("#ffcf6b")}/>` },
  click: { c: "#9ad0ff", svg: `<path d="M4 2v10l2.600-2.200 1.800 4 1.600-.7-1.800-3.900H12z" ${F("#9ad0ff")}/>` },
  screen: { c: "#c5b3ff", svg: `<rect x="1.500" y="3" width="13" height="8.500" rx="1" ${F("#4a3b7c")}/><path d="M6.500 5.500v3.500l3-1.750z" ${F("#e4dcff")}/><path d="M5 13.500h6" ${S("#c5b3ff", 1.300)}/>` },
  weld: { c: "#b0bec5", svg: `<circle cx="5" cy="8" r="2.800" ${S("#b0bec5", 1.600)}/><circle cx="11" cy="8" r="2.800" ${S("#b0bec5", 1.600)}/>` },
  hinge: { c: "#b0bec5", svg: `<path d="M2 3h5v10H2zM9 3h5v10H9z" ${F("#78909c")}/><circle cx="8" cy="8" r="1.500" ${F("#eceff1")}/>` },
  rope: { c: "#d7b98a", svg: `<path d="M2 3c4 0 2 5 6 5s2 5 6 5" ${S("#d7b98a", 1.800)}/>` },
  spring: { c: "#b0bec5", svg: `<path d="M8 1.500 4 3.300 12 5.500 4 7.700 12 9.900 4 12.100l4 1.800" ${S("#b0bec5", 1.500)}/>` },
  sound: { c: "#f48fb1", svg: `<path d="M2 6h3l4-3.500v11L5 10H2z" ${F("#f48fb1")}/><path d="M11 5.500a3.500 3.500 0 0 1 0 5M12.800 3.800a6 6 0 0 1 0 8.400" ${S("#f48fb1", 1.200)}/>` },
  tool: { c: "#ff8a65", svg: `<path d="M3 13 9.500 6.500" ${S("#ff8a65", 2.200)}/><path d="M9 3.500a3.500 3.500 0 0 1 4.800 4.200L11.500 6 10 7.500 8.300 5.700z" ${F("#ffccbc")}/>` },
  terrain: { c: "#8bc34a", svg: `<path d="M1 13 5.500 5l3 5 2-3L15 13z" ${F("#6a9a3a")}/><path d="M1 13h14" ${S("#c9e49a", 1)}/>` },
  gui: { c: "#7ee0d6", svg: `<rect x="1.500" y="2.500" width="13" height="11" rx="1.200" ${S("#7ee0d6", 1.300)}/><path d="M1.500 5.500h13" ${S("#7ee0d6", 1.300)}/>` },
  frame: { c: "#a9b8c8", svg: `<rect x="2" y="3" width="12" height="10" rx="1" ${S("#a9b8c8", 1.400)}/>` },
  text: { c: "#e0e0e0", svg: `<path d="M3 4V3h10v1M8 3v10M6 13h4" ${S("#e0e0e0", 1.600)}/>` },
  button: { c: "#8fd18f", svg: `<rect x="1.500" y="4" width="13" height="8" rx="2" ${F("#4f9a4f")}/><path d="M5 8h6" ${S("#dff5df", 1.500)}/>` },
  image: { c: "#9ad0ff", svg: `<rect x="1.500" y="3" width="13" height="10" rx="1" ${S("#9ad0ff", 1.300)}/><circle cx="5.500" cy="6.500" r="1.200" ${F("#9ad0ff")}/><path d="m2.500 12 3.500-3.500 2.500 2.500 2-2 3 3" ${S("#9ad0ff", 1.200)}/>` },
  scrolling: { c: "#a9b8c8", svg: `<rect x="2" y="2.500" width="10" height="11" rx="1" ${S("#a9b8c8", 1.300)}/><path d="M14 4v8" ${S("#a9b8c8", 2)}/>` },
  surfacegui: { c: "#7ee0d6", svg: `<path d="M2 11 4 3h10l-2 8z" ${S("#7ee0d6", 1.300)}/><path d="M5 6h6" ${S("#7ee0d6", 1.200)}/>` },
  billboardgui: { c: "#7ee0d6", svg: `<rect x="2" y="2" width="12" height="7" rx="1" ${S("#7ee0d6", 1.300)}/><path d="M8 9v5M5.500 14h5" ${S("#7ee0d6", 1.300)}/>` },
  screen_gui: { c: "#7ee0d6", svg: `<rect x="1.500" y="2.500" width="13" height="9" rx="1" ${S("#7ee0d6", 1.300)}/><path d="M5 14h6" ${S("#7ee0d6", 1.300)}/>` },
  uimod: { c: "#b9a7ff", svg: `<rect x="2" y="2" width="12" height="12" rx="4" ${S("#b9a7ff", 1.400)}/><path d="M5.500 8h5M8 5.500v5" ${S("#b9a7ff", 1.200)}/>` },
  starter: { c: "#b39ddb", svg: `<path d="M8 1.500 9.900 6l4.600.4-3.500 3 1.100 4.600L8 11.700 3.900 14l1.100-4.600-3.500-3L6.100 6z" ${F("#b39ddb")}/>` },
  team: { c: "#7ed89a", svg: `<circle cx="5" cy="5" r="2" ${F("#7ed89a")}/><circle cx="11" cy="5" r="2" ${F("#6cc3ff")}/><path d="M1.500 13c0-3 1.500-4.500 3.500-4.500S8.500 10 8.500 13zM7.500 13c0-3 1.500-4.500 3.500-4.500s3.500 1.500 3.500 4.500z" ${F("#9a9aa5")}/>` },
  place: { c: "#80cbc4", svg: `<path d="M8 14.500c-3-3.500-5-5.800-5-8.300a5 5 0 0 1 10 0c0 2.500-2 4.800-5 8.300z" ${F("#4db6ac")}/><circle cx="8" cy="6.200" r="1.800" ${F("#e0f2f1")}/>` },
  badge: { c: "#ffd54f", svg: `<circle cx="8" cy="6.500" r="4.500" ${F("#ffd54f")}/><path d="M5.500 10.500 4.500 15 8 13l3.500 2-1-4.500" ${F("#e0a800")}/>` },
  product: { c: "#ffb74d", svg: `<path d="M2 5h12l-1 9H3z" ${F("#ef9a2f")}/><path d="M5.500 5V4a2.500 2.500 0 0 1 5 0v1" ${S("#ffe0b2", 1.300)}/>` },
  character: { c: "#ffcc80", svg: `<circle cx="8" cy="4.500" r="2.500" ${F("#ffcc80")}/><path d="M3.500 14c0-3.500 1.800-5.500 4.500-5.500s4.500 2 4.500 5.500z" ${F("#6cc3ff")}/>` },
  animation: { c: "#ce93d8", svg: `<circle cx="8" cy="3.500" r="1.800" ${F("#ce93d8")}/><path d="M8 5.500v4.500M4 7.500l4-1.500 4 1.500M8 10l-2.500 4.500M8 10l2.500 4.500" ${S("#ce93d8", 1.400)}/>` },
  mesh: { c: "#90caf9", svg: `<path d="M8 1.500 14 5v6l-6 3.500L2 11V5z" ${S("#90caf9", 1.200)}/><path d="M8 1.500v13M2 5l12 6M14 5 2 11" ${S("#90caf9", .9)}/>` },
  texture: { c: "#ffab91", svg: `<rect x="2" y="2" width="12" height="12" rx="1" ${F("#8d6e63")}/><path d="M2 8h12M8 2v12M2 5h6M8 11h6" ${S("#ffab91", 1)}/>` },
  value: { c: "#cfd8dc", svg: `<rect x="2" y="3.500" width="12" height="9" rx="1.300" ${S("#cfd8dc", 1.300)}/><path d="M5 8h6" ${S("#cfd8dc", 1.500)}/>` },
  unknown: { c: "#ef9a9a", svg: `<path d="M6 6a2 2 0 1 1 3 1.700c-.7.500-1 .9-1 1.800" ${S("#ef9a9a", 1.600)}/><circle cx="8" cy="12.500" r=".9" ${F("#ef9a9a")}/><rect x="1.500" y="1.500" width="13" height="13" rx="2" ${S("#ef9a9a", 1)}/>` },
};

export const ICON_IDS = Object.keys(ART);

/** id ikony klasy: własne `icon`, a gdy brak - klasy bazowej; "unknown" gdy klasa nieznana */
export function iconIdOf(className: string): string {
  if (!hasClass(className)) return "unknown";
  for (const cn of ancestry(className)) {
    const ic = getClass(cn).icon;
    if (ic && ic in ART && !(ic === "frame" && /^UI[A-Z]/.test(className))) return ic;
    if (/^UI[A-Z]/.test(cn) && !getClass(cn).icon) return "uimod";
  }
  return "unknown";
}

/** kolor wiodący ikony klasy (do kafelków, nagłówków) */
export function iconColorOf(className: string): string {
  return ART[iconIdOf(className)]?.c ?? "#9fb2c8";
}

/** gotowy element SVG ikony klasy */
export function classIcon(className: string, size = 16): SVGSVGElement {
  return svgIcon(iconIdOf(className), size);
}

export function svgIcon(id: string, size = 16): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("class", "s3-cicon");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = (ART[id] ?? ART.unknown).svg;
  return svg;
}
