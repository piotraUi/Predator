// GUI jako obiekty (pakiet 4): pełne schematy wszystkich klas GUI.
// Nazwy właściwości są takie same jak w starym formacie shared/guiTree.ts (Roblox: Position, Size, AnchorPoint, BackgroundColor3, Text...),
// więc stare zapisy wczytują się 1:1. Różnica jest tylko w zapisie niektórych wartości (AnchorPoint {X,Y} <-> vec2 [x,y]) - robi to shared/inst/guiMap.ts.
// GuiObject i GuiModifier zostają "open": właściwość spoza schematu (np. z nowszej wersji) nie ginie, tylko zostaje JSON-em.
import { OBJECT_CLASSES, MODIFIER_CLASSES } from "../../guiTree.ts";
import { GUI_FONTS } from "../../guiFonts.ts";
import { ROLES, THEMES } from "../../guiThemes.ts";
import { registerClass, type PropDef } from "../schema.ts";
import { P, ud2 } from "./helpers.ts";

const ud = (scale: number, offset: number) => ({ Scale: scale, Offset: offset });
const WHITE = "#ffffff";

const ALIGN_H = ["Left", "Center", "Right"] as const;
const ALIGN_V = ["Top", "Center", "Bottom"] as const;
const AUTO = ["None", "X", "Y", "XY"] as const;
const FLEX = ["None", "Fill", "SpaceBetween", "SpaceAround", "SpaceEvenly"] as const;
const FILL = ["Horizontal", "Vertical"] as const;
const SORT = ["LayoutOrder", "Name"] as const;
const ROLE_OPTS = ["", ...ROLES] as const;

/** klasy, które mogą być rodzicem elementów GUI */
export const GUI_PARENTS = ["ScreenGui", "SurfaceGui", "BillboardGui", "GuiObject"];

// ---------- kontenery GUI ----------

registerClass({
  name: "LayerCollector",
  extends: "Instance",
  label: "Warstwa GUI",
  icon: "gui",
  category: "GUI",
  abstract: true,
  props: [
    P.bool("Enabled", true, "Zachowanie", { label: "Włączone", description: "Widoczne od wejścia do gry" }),
    P.int("DisplayOrder", 0, "Zachowanie", { label: "Kolejność warstw", min: -1000, max: 1000, description: "Wyższa liczba = na wierzchu" }),
    P.bool("ScaleOffsets", false, "Układ", { label: "Piksele skalują się z ekranem", description: "Wzorzec 1280x720: Offset rośnie i maleje razem z ekranem" }),
    P.bool("Modal", false, "Zachowanie", { label: "Przyciemnia grę pod spodem" }),
    P.enum("Theme", ["", ...THEMES.map((t) => t.id)], "", "Wygląd", { label: "Motyw", description: "Zestaw kolorów i czcionek (role BgRole, TextRole...)" }),
    P.json("Styles", [], "Wygląd", { label: "Arkusz stylów", description: "Reguły [{sel, props}] jak CSS: klasa, .znacznik, #nazwa", hidden: true }),
    P.ref("ShowIn", "", "Zachowanie", { label: "Tylko w miejscu", description: "Place, w którym GUI jest widoczne; brak = wszędzie" }),
    P.bool("LegacyTree", false, "Zachowanie", { hidden: true, description: "Technicznie: GUI miało w starym formacie pustą listę elementów" }),
  ],
});

registerClass({
  name: "ScreenGui",
  extends: "LayerCollector",
  label: "ScreenGui",
  icon: "screen",
  category: "GUI",
  description: "Okno na ekranie gracza",
  allowedParents: ["StarterGui", "PlayerGui", "Folder"],
});

registerClass({
  name: "SurfaceGui",
  extends: "LayerCollector",
  label: "SurfaceGui",
  icon: "surfacegui",
  category: "GUI",
  description: "GUI na ścianie klocka",
  allowedParents: ["BasePart"],
  props: [
    P.enum("Face", ["front", "back", "left", "right", "top", "bottom"], "front", "Dane", { label: "Ściana" }),
    P.num("PixelsPerUnit", 50, "Dane", { label: "Pikseli na jednostkę", min: 1, max: 200 }),
    P.bool("LegacyPartGui", false, "Dane", { hidden: true, description: "Powstało ze starego Part.gui (napis i obraz na ścianie)" }),
  ],
});

registerClass({
  name: "BillboardGui",
  extends: "LayerCollector",
  label: "BillboardGui",
  icon: "billboardgui",
  category: "GUI",
  description: "Tabliczka nad klockiem, zawsze zwrócona do gracza",
  allowedParents: ["BasePart"],
  props: [
    P.udim2("Size", ud2(0, 200, 0, 50), "Dane", { label: "Rozmiar" }),
    P.num("StudsOffsetY", 0, "Dane", { label: "Przesunięcie w górę" }),
    P.bool("AlwaysOnTop", false, "Dane", { label: "Zawsze na wierzchu" }),
    P.num("MaxDistance", 500, "Dane", { label: "Największa odległość", min: 0, max: 5000 }),
  ],
});

/** GUI gracza w trakcie gry (nie zapisuje się): kopie ScreenGui z StarterGui */
registerClass({
  name: "PlayerGui",
  extends: "Instance",
  label: "PlayerGui",
  icon: "gui",
  category: "GUI",
  description: "GUI jednego gracza w trakcie gry (kopie ScreenGui z StarterGui)",
  allowedParents: ["Players"],
  insertable: false,
});

// ---------- elementy ----------

const common = (): PropDef[] => [
  P.udim2("Position", ud2(0, 0, 0, 0), "Transformacja", { label: "Położenie", description: "Skala (ułamek rodzica) + piksele" }),
  P.udim2("Size", ud2(0, 0, 0, 0), "Transformacja", { label: "Rozmiar", description: "Skala (ułamek rodzica) + piksele; domyślnie 0 (niewidoczny, jak w starym GUI)" }),
  P.vec2("AnchorPoint", [0, 0], "Transformacja", { label: "Punkt zaczepienia", description: "0,0 = lewy górny róg; 0.5,0.5 = środek; 1,1 = prawy dolny", min: -10, max: 10, step: 0.5 }),
  P.num("Rotation", 0, "Transformacja", { label: "Obrót (stopnie)" }),
  P.int("ZIndex", 1, "Transformacja", { label: "Warstwa (ZIndex)", min: -1000, max: 1000 }),
  P.int("LayoutOrder", 0, "Układ", { label: "Kolejność w układzie", min: -100000, max: 100000 }),
  P.enum("AutomaticSize", AUTO, "None", "Układ", { label: "Rozmiar automatyczny" }),
  P.bool("Visible", true, "Zachowanie", { label: "Widoczny" }),
  P.bool("ClipsDescendants", false, "Zachowanie", { label: "Przycina zawartość" }),
  P.color("BackgroundColor3", "#a3a2a5", "Wygląd", { label: "Kolor tła" }),
  P.num("BackgroundTransparency", 0, "Wygląd", { label: "Przezroczystość tła", min: 0, max: 1, step: 0.05 }),
  P.num("BorderSizePixel", 0, "Wygląd", { label: "Obramowanie (px)", min: 0, max: 50 }),
  P.color("BorderColor3", "#1b2a35", "Wygląd", { label: "Kolor obramowania" }),
  P.bool("Active", false, "Zachowanie", { label: "Blokuje kliknięcia pod spodem" }),
  P.bool("Interactable", true, "Zachowanie", { label: "Reaguje na dotyk i myszkę" }),
  P.str("Tooltip", "", "Zachowanie", { label: "Podpowiedź", description: "Dymek po najechaniu" }),
  P.str("Tags", "", "Zachowanie", { label: "Znaczniki", description: "Oddzielone spacją; dla arkusza stylów (.znacznik)" }),
  P.num("AutoHide", 0, "Zachowanie", { label: "Znika po (s)", min: 0, max: 3600, description: "0 = nie znika" }),
  P.bool("ReportHover", false, "Zachowanie", { label: "Zgłasza najechanie skryptom" }),
  // gotowe zachowania (suwak, pasek, przełącznik, lista, zakładki, przeciąganie)
  P.enum("Behavior", ["", "Bar", "Slider", "Toggle", "Dropdown", "Tabs", "Drag", "ShowValue"], "", "Zachowanie", { label: "Gotowe zachowanie" }),
  P.json("Value", 0, "Zachowanie", { label: "Wartość", description: "Liczba, prawda/fałsz albo tekst - zależnie od zachowania" }),
  P.num("Min", 0, "Zachowanie", { label: "Najmniejsza", showIf: { prop: "Behavior", equals: "Slider" } }),
  P.num("Max", 1, "Zachowanie", { label: "Największa", showIf: { prop: "Behavior", equals: "Slider" } }),
  P.num("Step", 0, "Zachowanie", { label: "Krok", min: 0, showIf: { prop: "Behavior", equals: "Slider" } }),
  P.bool("Vertical", false, "Zachowanie", { label: "Pionowy" }),
  P.str("Options", "", "Zachowanie", { label: "Opcje listy (a|b|c)", showIf: { prop: "Behavior", equals: "Dropdown" } }),
  P.str("DragTarget", "", "Zachowanie", { label: "Co przeciąga (parent/self)", showIf: { prop: "Behavior", equals: "Drag" } }),
  P.num("TabIndex", 0, "Zachowanie", { label: "Numer zakładki" }),
  P.num("Page", 0, "Zachowanie", { label: "Numer strony zakładek" }),
  P.num("SlotIndex", 0, "Zachowanie", { label: "Numer slotu" }),
  P.str("PlayAnim", "", "Zachowanie", { label: "Animacja jednorazowa" }),
  P.bool("Selected", false, "Zachowanie", { label: "Zaznaczony (stan)" }),
  P.json("Action", {}, "Zachowanie", { label: "Akcja po kliknięciu", description: "{type: close|open|level|place|rooms|exit, target}" }),
  // motyw
  P.enum("BgRole", ROLE_OPTS, "", "Motyw", { label: "Rola koloru tła" }),
  P.enum("TextRole", ROLE_OPTS, "", "Motyw", { label: "Rola koloru tekstu" }),
  P.enum("ImageRole", ROLE_OPTS, "", "Motyw", { label: "Rola koloru obrazka" }),
  P.enum("FontRole", ["", "heading", "body"], "", "Motyw", { label: "Rola czcionki" }),
  P.str("Component", "", "Motyw", { label: "Składnik (z biblioteki)", description: "Z jakiego gotowego składnika powstał element" }),
  P.str("Variant", "", "Motyw", { label: "Odmiana składnika" }),
  P.bool("PanelAlpha", false, "Motyw", { label: "Przezroczystość panelu z motywu" }),
];

const text = (): PropDef[] => [
  P.text("Text", "", "Tekst", { label: "Tekst" }),
  P.color("TextColor3", "#1b2a35", "Tekst", { label: "Kolor tekstu" }),
  P.num("TextSize", 14, "Tekst", { label: "Rozmiar (px)", min: 1, max: 400 }),
  P.bool("TextScaled", false, "Tekst", { label: "Dopasuj do pola" }),
  P.bool("TextWrapped", false, "Tekst", { label: "Zawijaj wiersze" }),
  P.enum("TextXAlignment", ALIGN_H, "Center", "Tekst", { label: "Poziomo" }),
  P.enum("TextYAlignment", ALIGN_V, "Center", "Tekst", { label: "Pionowo" }),
  P.enum("Font", GUI_FONTS.map((f) => f.id), "SourceSans", "Tekst", { label: "Czcionka" }),
  P.bool("Bold", false, "Tekst", { label: "Pogrubiony" }),
  P.bool("Italic", false, "Tekst", { label: "Pochylony" }),
  P.bool("RichText", false, "Tekst", { label: "Bogaty tekst (<b> <i> <font>)" }),
  P.num("TextTransparency", 0, "Tekst", { label: "Przezroczystość tekstu", min: 0, max: 1, step: 0.05 }),
  P.num("TextStrokeTransparency", 1, "Tekst", { label: "Przezroczystość obrysu", min: 0, max: 1, step: 0.05 }),
  P.color("TextStrokeColor3", "#000000", "Tekst", { label: "Kolor obrysu" }),
  P.bool("TextShadow", false, "Tekst", { label: "Cień tekstu" }),
  P.enum("TextTruncate", ["None", "AtEnd"], "None", "Tekst", { label: "Skracanie" }),
  P.num("LineHeight", 1.1, "Tekst", { label: "Wysokość wiersza", min: 0.5, max: 5, step: 0.05 }),
  P.num("MinTextPx", 0, "Tekst", { label: "Najmniejszy rozmiar (px)", min: 0, max: 100 }),
  P.bool("NoMinTap", false, "Zachowanie", { label: "Bez powiększania pod dotyk" }),
];

const image = (): PropDef[] => [
  P.asset("Image", "", "Obraz", { label: "Obraz", description: "icon:nazwa (wbudowana ikona), adres albo załączony obrazek" }),
  P.color("ImageColor3", WHITE, "Obraz", { label: "Barwa obrazu" }),
  P.num("ImageTransparency", 0, "Obraz", { label: "Przezroczystość obrazu", min: 0, max: 1, step: 0.05 }),
  P.enum("ScaleType", ["Stretch", "Fit", "Crop", "Tile", "Slice"], "Stretch", "Obraz", { label: "Dopasowanie" }),
  P.json("SliceCenter", { L: 0, T: 0, R: 0, B: 0 }, "Obraz", { label: "Ramka 9-częściowa {L,T,R,B}", showIf: { prop: "ScaleType", equals: "Slice" } }),
  P.num("SliceScale", 1, "Obraz", { label: "Skala ramki", min: 0, showIf: { prop: "ScaleType", equals: "Slice" } }),
  P.json("TileSize", {}, "Obraz", { label: "Rozmiar kafelka", showIf: { prop: "ScaleType", equals: "Tile" } }),
  P.bool("Pixelated", false, "Obraz", { label: "Piksele bez wygładzania" }),
  P.bool("FlipX", false, "Obraz", { label: "Odbicie poziome" }),
];

const button = (): PropDef[] => [P.bool("AutoButtonColor", true, "Wygląd", { label: "Przyciemnia przy wciśnięciu" })];

const OBJECT_DEFS: Record<string, { label: string; icon: string; description: string; props: PropDef[] }> = {
  Frame: { label: "Frame", icon: "frame", description: "Prostokątny panel", props: [] },
  TextLabel: { label: "TextLabel", icon: "text", description: "Napis", props: text() },
  TextButton: {
    label: "TextButton", icon: "button", description: "Przycisk z napisem",
    props: [...text(), ...button()],
  },
  TextBox: {
    label: "TextBox", icon: "text", description: "Pole do wpisywania tekstu",
    props: [
      ...text(),
      P.str("PlaceholderText", "", "Tekst", { label: "Podpowiedź w polu" }),
      P.bool("MultiLine", false, "Tekst", { label: "Wiele wierszy" }),
      P.bool("TextEditable", true, "Tekst", { label: "Można edytować" }),
      P.bool("ClearTextOnFocus", true, "Tekst", { label: "Czyści przy kliknięciu" }),
    ],
  },
  ImageLabel: { label: "ImageLabel", icon: "image", description: "Obrazek albo ikona", props: image() },
  ImageButton: {
    label: "ImageButton", icon: "button", description: "Przycisk z obrazkiem",
    props: [...image(), ...button(), P.asset("HoverImage", "", "Obraz", { label: "Obraz po najechaniu" }), P.asset("PressedImage", "", "Obraz", { label: "Obraz po wciśnięciu" }), ...text()],
  },
  ScrollingFrame: {
    label: "ScrollingFrame", icon: "scrolling", description: "Panel z przewijaniem",
    props: [
      P.udim2("CanvasSize", ud2(0, 0, 2, 0), "Układ", { label: "Rozmiar zawartości" }),
      P.enum("AutomaticCanvasSize", AUTO, "None", "Układ", { label: "Rozmiar zawartości automatycznie" }),
      P.num("ScrollBarThickness", 12, "Wygląd", { label: "Grubość paska", min: 0, max: 100 }),
      P.bool("ScrollingEnabled", true, "Zachowanie", { label: "Przewijanie włączone" }),
    ],
  },
  CanvasGroup: {
    label: "CanvasGroup", icon: "frame", description: "Grupa, którą można przyciemnić lub rozjaśnić razem",
    props: [P.num("GroupTransparency", 0, "Wygląd", { label: "Przezroczystość grupy", min: 0, max: 1, step: 0.05 })],
  },
  ViewportFrame: { label: "ViewportFrame", icon: "frame", description: "Okno na model 3D w GUI (w przygotowaniu)", props: [] },
};

registerClass({
  name: "GuiObject",
  extends: "Instance",
  label: "Element GUI",
  icon: "frame",
  category: "GUI",
  abstract: true,
  open: true,
  allowedParents: GUI_PARENTS,
  props: common(),
});
for (const cls of OBJECT_CLASSES) {
  const d = OBJECT_DEFS[cls];
  registerClass({ name: cls, extends: "GuiObject", label: d.label, icon: d.icon, category: "GUI", description: d.description, props: d.props });
}

// ---------- modyfikatory (układ i wygląd) ----------

registerClass({
  name: "GuiModifier",
  extends: "Instance",
  label: "Modyfikator GUI",
  icon: "frame",
  category: "GUI",
  abstract: true,
  open: true,
  allowedParents: ["GuiObject", "ScreenGui", "SurfaceGui", "BillboardGui"],
  props: [P.bool("Enabled", true, "Zachowanie", { label: "Włączony" })],
});

const MOD: Record<string, { description: string; props: PropDef[]; allowedParents?: string[]; leaf?: boolean }> = {
  UICorner: { description: "Zaokrągla rogi (Scale 0.5 = pastylka)", leaf: true, props: [P.udim("CornerRadius", ud(0, 0), "Wygląd", { label: "Promień" }), P.enum("RadiusRole", ["", "none", "sm", "md", "lg", "pill"], "", "Motyw", { label: "Rola promienia" })] },
  UIStroke: {
    description: "Obwódka elementu albo liter. UIGradient w środku daje obwódkę z gradientem.",
    props: [
      P.color("Color", "#000000", "Wygląd", { label: "Kolor" }),
      P.num("Thickness", 1, "Wygląd", { label: "Grubość", min: 0, max: 100 }),
      P.num("Transparency", 0, "Wygląd", { label: "Przezroczystość", min: 0, max: 1, step: 0.05 }),
      P.enum("ApplyStrokeMode", ["Border", "Contextual"], "Border", "Wygląd", { label: "Gdzie", description: "Border = ramka elementu, Contextual = litery" }),
      P.enum("ColorRole", ROLE_OPTS, "", "Motyw", { label: "Rola koloru" }),
      P.enum("ShadeOf", ROLE_OPTS, "", "Motyw", { label: "Odcień roli" }),
      P.num("Shade", 0, "Motyw", { label: "Odcień (-1..1)", min: -1, max: 1, step: 0.05 }),
      P.num("ThicknessMul", 1, "Motyw", { label: "Mnożnik grubości", min: 0 }),
      P.num("StrokeAlpha", 1, "Motyw", { label: "Siła obwódki", min: 0, max: 1, step: 0.05 }),
    ],
  },
  UIGradient: {
    description: "Gradient mnożony przez kolor tła (biały -> szary daje połysk)",
    allowedParents: ["GuiObject", "ScreenGui", "SurfaceGui", "BillboardGui", "UIStroke"],
    leaf: true,
    props: [
      P.json("Color", [{ t: 0, c: WHITE }, { t: 1, c: WHITE }], "Wygląd", { label: "Kolory [{t, c}]" }),
      P.json("Transparency", [], "Wygląd", { label: "Przezroczystość [{t, v}]" }),
      P.num("Rotation", 0, "Wygląd", { label: "Obrót (90 = z góry na dół)" }),
      P.enum("ApplyTo", ["Background", "Text"], "Background", "Wygląd", { label: "Dotyczy" }),
      P.enum("GradRole", ROLE_OPTS, "", "Motyw", { label: "Rola koloru" }),
      P.num("GradStrength", 0, "Motyw", { label: "Siła gradientu", min: 0, max: 1, step: 0.05 }),
    ],
  },
  UIPadding: {
    description: "Odstęp zawartości od brzegu", leaf: true,
    props: [
      P.udim("PaddingLeft", ud(0, 0), "Układ", { label: "Lewy" }),
      P.udim("PaddingRight", ud(0, 0), "Układ", { label: "Prawy" }),
      P.udim("PaddingTop", ud(0, 0), "Układ", { label: "Górny" }),
      P.udim("PaddingBottom", ud(0, 0), "Układ", { label: "Dolny" }),
    ],
  },
  UIScale: { description: "Skaluje element razem z zawartością", leaf: true, props: [P.num("Scale", 1, "Układ", { label: "Skala", min: 0, max: 20, step: 0.05 })] },
  UIListLayout: {
    description: "Układa dzieci w rząd albo kolumnę", leaf: true,
    props: [
      P.enum("FillDirection", FILL, "Vertical", "Układ", { label: "Kierunek" }),
      P.udim("Padding", ud(0, 0), "Układ", { label: "Odstęp" }),
      P.enum("HorizontalAlignment", ALIGN_H, "Left", "Układ", { label: "Poziomo" }),
      P.enum("VerticalAlignment", ALIGN_V, "Top", "Układ", { label: "Pionowo" }),
      P.enum("SortOrder", SORT, "LayoutOrder", "Układ", { label: "Kolejność wg" }),
      P.bool("Wraps", false, "Układ", { label: "Zawijaj do następnego wiersza" }),
      P.enum("HorizontalFlex", FLEX, "None", "Układ", { label: "Rozciąganie poziome" }),
      P.enum("VerticalFlex", FLEX, "None", "Układ", { label: "Rozciąganie pionowe" }),
    ],
  },
  UIGridLayout: {
    description: "Siatka równych komórek (ekwipunek, sklep)", leaf: true,
    props: [
      P.udim2("CellSize", ud2(0, 100, 0, 100), "Układ", { label: "Rozmiar komórki" }),
      P.udim2("CellPadding", ud2(0, 5, 0, 5), "Układ", { label: "Odstępy" }),
      P.enum("FillDirection", FILL, "Horizontal", "Układ", { label: "Kierunek" }),
      P.int("FillDirectionMaxCells", 0, "Układ", { label: "Najwięcej komórek w rzędzie (0 = bez limitu)", min: 0, max: 1000 }),
      P.enum("HorizontalAlignment", ALIGN_H, "Left", "Układ", { label: "Poziomo" }),
      P.enum("VerticalAlignment", ALIGN_V, "Top", "Układ", { label: "Pionowo" }),
      P.enum("SortOrder", SORT, "LayoutOrder", "Układ", { label: "Kolejność wg" }),
    ],
  },
  UIPageLayout: {
    description: "Pokazuje jedną stronę naraz", leaf: true,
    props: [
      P.int("CurrentPage", 0, "Układ", { label: "Bieżąca strona", min: 0, max: 1000 }),
      P.enum("FillDirection", FILL, "Horizontal", "Układ", { label: "Kierunek" }),
      P.udim("Padding", ud(0, 0), "Układ", { label: "Odstęp" }),
      P.enum("SortOrder", SORT, "LayoutOrder", "Układ", { label: "Kolejność wg" }),
    ],
  },
  UITableLayout: {
    description: "Wiersze z komórkami w wspólnych kolumnach", leaf: true,
    props: [
      P.udim2("Padding", ud2(0, 0, 0, 0), "Układ", { label: "Odstępy" }),
      P.bool("FillEmptySpaceColumns", false, "Układ", { label: "Rozciągnij kolumny" }),
      P.enum("SortOrder", SORT, "LayoutOrder", "Układ", { label: "Kolejność wg" }),
    ],
  },
  UIFlexItem: {
    description: "Jak element zachowuje się w UIListLayout (rośnie / kurczy się)", leaf: true,
    props: [
      P.enum("FlexMode", ["None", "Grow", "Shrink", "Fill", "Custom"], "None", "Układ", { label: "Tryb" }),
      P.num("GrowRatio", 1, "Układ", { label: "Udział we wzroście", min: 0 }),
      P.num("ShrinkRatio", 1, "Układ", { label: "Udział w kurczeniu", min: 0 }),
      P.enum("ItemLineAlignment", ["Automatic", "Start", "Center", "End"], "Automatic", "Układ", { label: "Wyrównanie w wierszu" }),
    ],
  },
  UIAspectRatioConstraint: {
    description: "Trzyma kształt (np. kwadrat) na każdym ekranie", leaf: true,
    props: [
      P.num("AspectRatio", 1, "Układ", { label: "Szerokość / wysokość", min: 0.01, max: 100, step: 0.05 }),
      P.enum("AspectType", ["FitWithinMaxSize", "ScaleWithParentSize"], "FitWithinMaxSize", "Układ", { label: "Typ" }),
      P.enum("DominantAxis", ["Width", "Height"], "Width", "Układ", { label: "Oś wiodąca" }),
    ],
  },
  UISizeConstraint: {
    description: "Najmniejszy i największy rozmiar w pikselach", leaf: true,
    props: [P.vec2("MinSize", [0, 0], "Układ", { label: "Najmniejszy", min: 0 }), P.vec2("MaxSize", [100000, 100000], "Układ", { label: "Największy", min: 0 })],
  },
  UITextSizeConstraint: {
    description: "Granice rozmiaru tekstu dla TextScaled", leaf: true,
    props: [P.num("MinTextSize", 1, "Układ", { label: "Najmniejszy", min: 1, max: 400 }), P.num("MaxTextSize", 100, "Układ", { label: "Największy", min: 1, max: 400 })],
  },
  UIShadow: {
    description: "Cień albo poświata", leaf: true,
    props: [
      P.color("Color", "#000000", "Wygląd", { label: "Kolor" }),
      P.num("Transparency", 0.5, "Wygląd", { label: "Przezroczystość", min: 0, max: 1, step: 0.05 }),
      P.num("Blur", 12, "Wygląd", { label: "Rozmycie", min: 0, max: 200 }),
      P.num("OffsetX", 0, "Wygląd", { label: "Przesunięcie X" }),
      P.num("OffsetY", 4, "Wygląd", { label: "Przesunięcie Y" }),
      P.num("Spread", 0, "Wygląd", { label: "Rozszerzenie" }),
      P.bool("Inset", false, "Wygląd", { label: "Wewnątrz" }),
      P.enum("ColorRole", ROLE_OPTS, "", "Motyw", { label: "Rola koloru" }),
      P.num("Elevation", 0, "Motyw", { label: "Wysokość (motyw)", min: 0, max: 10 }),
    ],
  },
  UIBlur: { description: "Rozmywa grę za półprzezroczystym panelem", leaf: true, props: [P.num("Radius", 12, "Wygląd", { label: "Promień", min: 0, max: 100 })] },
  UIPattern: {
    description: "Wzór na tle", leaf: true,
    props: [
      P.enum("Kind", ["Stripes", "Dots", "Grid", "Checker", "Diagonal"], "Stripes", "Wygląd", { label: "Wzór" }),
      P.color("Color", WHITE, "Wygląd", { label: "Kolor" }),
      P.num("Transparency", 0.85, "Wygląd", { label: "Przezroczystość", min: 0, max: 1, step: 0.05 }),
      P.num("Size", 16, "Wygląd", { label: "Rozmiar", min: 2, max: 400 }),
      P.num("Angle", 0, "Wygląd", { label: "Kąt" }),
    ],
  },
  UIState: {
    description: "Wygląd elementu w danym stanie (najechanie, wciśnięcie...)", leaf: true,
    props: [
      P.enum("State", ["Hover", "Pressed", "Focus", "Selected", "Disabled"], "Hover", "Dane", { label: "Stan" }),
      P.json("Props", {}, "Dane", { label: "Właściwości w tym stanie", description: "np. {Brightness, Scale, BackgroundColor3, OffsetY}" }),
    ],
  },
  UIAnimation: {
    description: "Animacja wejścia i pętla", leaf: true,
    props: [
      P.enum("Show", ["", "Fade", "Pop", "Zoom", "Bounce", "SlideUp", "SlideDown", "SlideLeft", "SlideRight", "Flip"], "", "Animacja", { label: "Pojawienie" }),
      P.num("Duration", 0.3, "Animacja", { label: "Czas (s)", min: 0, max: 20 }),
      P.num("Delay", 0, "Animacja", { label: "Opóźnienie (s)", min: 0, max: 20 }),
      P.enum("Easing", ["Linear", "Quad", "Cubic", "Sine", "Quart", "Expo", "Back", "Spring", "Elastic", "Bounce"], "Quad", "Animacja", { label: "Przebieg" }),
      P.enum("Loop", ["", "Pulse", "Breathe", "Float", "Spin", "Wiggle", "Shake", "Glow"], "", "Animacja", { label: "Pętla" }),
      P.num("LoopDuration", 1.6, "Animacja", { label: "Czas pętli (s)", min: 0.1, max: 60 }),
      P.num("Transition", 0, "Animacja", { label: "Płynne zmiany (s)", min: 0, max: 5 }),
    ],
  },
  UISound: {
    description: "Dźwięk kliknięcia i najechania", leaf: true,
    props: [
      P.str("Click", "", "Dźwięk", { label: "Kliknięcie", description: "click, hover, toggle, pop, open, close, success, error, coin, pixel" }),
      P.str("Hover", "", "Dźwięk", { label: "Najechanie" }),
      P.num("Volume", 1, "Dźwięk", { label: "Głośność", min: 0, max: 2, step: 0.05 }),
    ],
  },
};

for (const cls of MODIFIER_CLASSES) {
  const d = MOD[cls];
  registerClass({ name: cls, extends: "GuiModifier", label: cls, icon: "frame", category: "GUI", description: d.description, props: d.props, ...(d.allowedParents ? { allowedParents: d.allowedParents } : {}), ...(d.leaf ? { leaf: true } : {}) });
}
