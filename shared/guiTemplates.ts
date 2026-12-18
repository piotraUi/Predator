// Gotowe szablony całych GUI (menu, okno, HUD, sklep, ustawienia, ekwipunek, dialog). Zapisane jako zagnieżdżony opis,
// więc ten sam kod robi je w edytorze, w narzędziach AI i w grach wbudowanych.
import type { GuiDef } from "./gui.ts";
import { newGuiId } from "./gui.ts";
import { specToTree, type Spec } from "./guiBuild.ts";
import { DEFAULT_THEME } from "./guiThemes.ts";

export interface GuiTemplateInfo {
  id: string;
  name: string;
  desc: string;
  open: boolean;
  modal: boolean;
  spec: (name: string) => Spec[];
}

export const GUI_TEMPLATES: GuiTemplateInfo[] = [
  {
    id: "menu", name: "Menu gry", desc: "tytuł i przyciski Graj / Sklep / Ustawienia", open: true, modal: false,
    spec: () => [{ component: "menu", title: "Moja gra", message: "wybierz, co dalej", options: ["Graj", "Sklep", "Ustawienia"] }],
  },
  {
    id: "window", name: "Okno", desc: "okno z paskiem tytułu, tekstem i przyciskiem OK", open: false, modal: true,
    spec: () => [
      { cls: "Frame", name: "Tlo", size: [1, 0, 1, 0], bg: "bg", props: { BackgroundTransparency: 0.45, Active: true } },
      { component: "window", name: "Okno", title: "Okienko", children: [
        { cls: "TextLabel", name: "Tresc", text: "Tu wpisz tekst albo zmień go skryptem (setGuiText).", fg: "text", size: [1, 0, 1, -64], props: { BackgroundTransparency: 1, TextSize: 20, TextWrapped: true, TextXAlignment: "Left", TextYAlignment: "Top" } },
        { component: "button", name: "OK", text: "OK", pos: [1, 0, 1, 0], anchor: [1, 1], size: [0, 140, 0, 48], props: { Action: { type: "close" } } },
      ] },
    ],
  },
  {
    id: "menu2", name: "Menu w dwóch kolumnach", desc: "kolorowa płyta z tytułem po lewej, przyciski i rekord po prawej", open: true, modal: true,
    spec: () => [
      { cls: "Frame", name: "Tlo", size: [1, 0, 1, 0], bg: "bg", props: { BackgroundTransparency: 0.45, Active: true } },
      { cls: "Frame", name: "Okno", pos: [0.5, 0, 0.5, 0], anchor: [0.5, 0.5], size: [0.8, 0, 0.7, 0], bg: "surface", corner: 18, stroke: { role: "stroke", mul: 1.2 }, shadow: true, props: { ClipsDescendants: true }, children: [
        { cls: "UISizeConstraint", name: "Limit", props: { MinSize: { X: 460, Y: 300 }, MaxSize: { X: 940, Y: 520 } } },
        { cls: "Frame", name: "Plyta", size: [0.4, 0, 1, 0], bg: "primary", children: [
          { cls: "ImageLabel", name: "Ikona", icon: "star", pos: [0.5, 0, 0.2, 0], anchor: [0.5, 0.5], size: [0, 72, 0, 72], props: { BackgroundTransparency: 1, ImageRole: "primaryText" } },
          { cls: "TextLabel", name: "Tytul", text: "Moja gra", fg: "primaryText", pos: [0, 12, 0.38, 0], size: [1, -24, 0, 90], props: { BackgroundTransparency: 1, TextSize: 52, FontRole: "heading", TextWrapped: true } },
        ] },
        { cls: "Frame", name: "Prawa", pos: [0.4, 28, 0, 28], size: [0.6, -56, 1, -56], list: { gap: 12 }, children: [
          { component: "button", name: "Graj", text: "Graj", icon: "play", size: [1, 0, 0, 72], px: 30 },
          { component: "button", name: "Sklep", text: "Sklep", icon: "cart", variant: "secondary", size: [1, 0, 0, 68], px: 24 },
          { component: "button", name: "Ustawienia", text: "Ustawienia", icon: "gear", variant: "secondary", size: [1, 0, 0, 68], px: 24 },
          { cls: "TextLabel", name: "Rekord", text: "Rekord: 0", fg: "muted", size: [1, 0, 0, 32], props: { BackgroundTransparency: 1, TextSize: 22, TextXAlignment: "Left" } },
        ] },
      ] },
    ],
  },
  {
    id: "scoreboard", name: "Tabela wyników", desc: "baner z wynikiem i podium z medalami", open: false, modal: true,
    spec: () => [
      { cls: "Frame", name: "Tlo", size: [1, 0, 1, 0], bg: "bg", props: { BackgroundTransparency: 0.45, Active: true } },
      { cls: "Frame", name: "Okno", pos: [0.5, 0, 0.5, 0], anchor: [0.5, 0.5], size: [0.5, 0, 0.75, 0], bg: "surface", corner: 18, stroke: { role: "stroke", mul: 1.2 }, shadow: true, children: [
        { cls: "UISizeConstraint", name: "Limit", props: { MinSize: { X: 380, Y: 360 }, MaxSize: { X: 620, Y: 480 } } },
        { cls: "Frame", name: "Baner", pos: [0.5, 0, 0, -24], anchor: [0.5, 0], size: [0.7, 0, 0, 64], bg: "primary", corner: 12, shadow: true, children: [
          { cls: "TextLabel", name: "Tytul", text: "Koniec rundy", fg: "primaryText", size: [1, 0, 1, 0], props: { BackgroundTransparency: 1, TextSize: 34, FontRole: "heading" } },
        ] },
        { cls: "Frame", name: "Podium", pos: [0.5, 0, 0, 62], anchor: [0.5, 0], size: [1, -48, 0, 216], list: { gap: 8 }, children: [
          { cls: "Frame", name: "Miejsce1", size: [1, 0, 0, 66], bg: "surface2", corner: 12, children: [
            { cls: "ImageLabel", name: "Medal", icon: "trophy", pos: [0, 16, 0.5, 0], anchor: [0, 0.5], size: [0, 36, 0, 36], props: { BackgroundTransparency: 1, ImageColor3: "#f2b500" } },
            { cls: "TextLabel", name: "Gracz1", text: "Gracz 1 - 12", fg: "text", pos: [0, 70, 0, 0], size: [1, -84, 1, 0], props: { BackgroundTransparency: 1, TextSize: 28, FontRole: "heading", TextXAlignment: "Left" } },
          ] },
          { cls: "Frame", name: "Miejsce2", size: [1, 0, 0, 66], bg: "surface2", corner: 12, children: [
            { cls: "ImageLabel", name: "Medal", icon: "trophy", pos: [0, 16, 0.5, 0], anchor: [0, 0.5], size: [0, 36, 0, 36], props: { BackgroundTransparency: 1, ImageColor3: "#b8bcc6" } },
            { cls: "TextLabel", name: "Gracz2", text: "Gracz 2 - 9", fg: "text", pos: [0, 70, 0, 0], size: [1, -84, 1, 0], props: { BackgroundTransparency: 1, TextSize: 28, FontRole: "heading", TextXAlignment: "Left" } },
          ] },
          { cls: "Frame", name: "Miejsce3", size: [1, 0, 0, 66], bg: "surface2", corner: 12, children: [
            { cls: "ImageLabel", name: "Medal", icon: "trophy", pos: [0, 16, 0.5, 0], anchor: [0, 0.5], size: [0, 36, 0, 36], props: { BackgroundTransparency: 1, ImageColor3: "#c97a3a" } },
            { cls: "TextLabel", name: "Gracz3", text: "Gracz 3 - 7", fg: "text", pos: [0, 70, 0, 0], size: [1, -84, 1, 0], props: { BackgroundTransparency: 1, TextSize: 28, FontRole: "heading", TextXAlignment: "Left" } },
          ] },
        ] },
        { component: "button", name: "Dalej", text: "Dalej", pos: [0.5, 0, 1, -24], anchor: [0.5, 1], size: [0, 240, 0, 68], px: 28 },
      ] },
    ],
  },
  {
    id: "quest", name: "Dziennik zadania", desc: "panel pod czatem: zadanie, pasek postępu i przycisk podpowiedzi", open: true, modal: false,
    spec: () => [
      { cls: "Frame", name: "Dziennik", pos: [0, 16, 0, 200], size: [0, 300, 0, 190], bg: "surface", corner: 14, stroke: { role: "stroke", mul: 1 }, shadow: true, padding: 16, children: [
        { cls: "TextLabel", name: "Tytul", text: "ZADANIE", fg: "muted", size: [1, 0, 0, 22], props: { BackgroundTransparency: 1, TextSize: 15, FontRole: "heading", TextXAlignment: "Left" } },
        { cls: "TextLabel", name: "Cel", text: "Zbierz 10 monet", fg: "text", pos: [0, 0, 0, 24], size: [1, 0, 0, 56], props: { BackgroundTransparency: 1, TextSize: 24, FontRole: "heading", TextWrapped: true, TextXAlignment: "Left", TextYAlignment: "Top" } },
        { component: "progress", name: "Postep", value: 3, max: 10, role: "success", label: "", pos: [0, 0, 0, 86], size: [1, 0, 0, 22] },
        { component: "button", name: "Podpowiedz", text: "Podpowiedź", icon: "question", variant: "secondary", pos: [0, 0, 1, 0], anchor: [0, 1], size: [1, 0, 0, 56], px: 20 },
      ] },
    ],
  },
  {
    id: "hud", name: "HUD z życiem i monetami", desc: "pasek życia, licznik monet i pasek skrótów", open: true, modal: false,
    spec: () => [
      { component: "health", name: "Zdrowie", value: 80, max: 100, props: { Position: [0, 16, 0, 72] } },
      { component: "counter", name: "Monety", text: "0", icon: "coin", props: { Position: [1, -16, 0, 72], AnchorPoint: [1, 0] } },
      { component: "hotbar", name: "Skroty", slots: 5 },
    ],
  },
  {
    id: "shop", name: "Sklep", desc: "okno z kartami produktów w siatce", open: false, modal: true,
    spec: () => [
      { cls: "Frame", name: "Tlo", size: [1, 0, 1, 0], bg: "bg", props: { BackgroundTransparency: 0.45, Active: true } },
      { component: "window", name: "Sklep", title: "Sklep", size: [0.7, 0, 0.75, 0], children: [
        { cls: "ScrollingFrame", name: "Lista", size: [1, 0, 1, 0], props: { BackgroundTransparency: 1, BorderSizePixel: 0, CanvasSize: [0, 0, 0, 0], AutomaticCanvasSize: "Y", ScrollBarThickness: 6 }, grid: { cell: [0, 190, 0, 250], gap: 14, h: "Center" }, children: [
          { component: "shop-card", name: "Miecz", title: "Miecz", price: "120", icon: "sword", message: "+10 obrażeń" },
          { component: "shop-card", name: "Tarcza", title: "Tarcza", price: "90", icon: "shield", message: "+20 obrony" },
          { component: "shop-card", name: "Mikstura", title: "Mikstura", price: "30", icon: "potion", message: "leczy 50" },
          { component: "shop-card", name: "Klucz", title: "Klucz", price: "250", icon: "key", message: "otwiera skrzynie" },
        ] },
      ] },
    ],
  },
  {
    id: "settings", name: "Ustawienia", desc: "przełączniki, suwaki i lista wyboru", open: false, modal: true,
    spec: () => [
      { cls: "Frame", name: "Tlo", size: [1, 0, 1, 0], bg: "bg", props: { BackgroundTransparency: 0.45, Active: true } },
      { component: "window", name: "Ustawienia", title: "Ustawienia", size: [0.5, 0, 0.8, 0], children: [
        { cls: "ScrollingFrame", name: "Kolumna", size: [1, 0, 1, 0], props: { BackgroundTransparency: 1, BorderSizePixel: 0, CanvasSize: [0, 0, 0, 0], AutomaticCanvasSize: "Y", ScrollBarThickness: 4 }, list: { gap: 12 }, children: [
          { component: "slider", name: "Glosnosc", label: "Głośność", value: 70 },
          { component: "toggle", name: "Muzyka", label: "Muzyka", value: true },
          { component: "toggle", name: "Wibracje", label: "Wibracje", value: false },
          { component: "dropdown", name: "Jakosc", options: ["Niska", "Średnia", "Wysoka"], value: "Średnia" },
        ] },
      ] },
    ],
  },
  {
    id: "inventory", name: "Ekwipunek", desc: "okno z zakładkami i siatką slotów", open: false, modal: true,
    spec: () => [
      { cls: "Frame", name: "Tlo", size: [1, 0, 1, 0], bg: "bg", props: { BackgroundTransparency: 0.45, Active: true } },
      { component: "window", name: "Ekwipunek", title: "Ekwipunek", size: [0.6, 0, 0.75, 0], children: [
        { component: "tabs", name: "Zakladki", names: ["Przedmioty", "Zbroja"], size: [1, 0, 1, 0], children: [
          { component: "inventory", name: "Przedmioty", size: [1, 0, 1, 0], slots: 16, items: [{ icon: "sword" }, { icon: "potion", count: 3 }, { icon: "gem", count: 12, role: "accent" }, { icon: "key" }] },
          { component: "inventory", name: "Zbroja", size: [1, 0, 1, 0], slots: 6, items: [{ icon: "shield" }] },
        ] },
      ] },
    ],
  },
  {
    id: "dialog", name: "Pytanie tak / nie", desc: "przyciemnione tło i okno z dwoma przyciskami", open: false, modal: true,
    spec: () => [{ component: "dialog", name: "Dialog", title: "Na pewno?", message: "Tej zmiany nie da się cofnąć.", options: ["Anuluj", "Potwierdź"] }],
  },
  {
    id: "toast", name: "Powiadomienie", desc: "dymek u góry ekranu, znika sam", open: false, modal: false,
    spec: () => [{ component: "toast", name: "Powiadomienie", text: "Zdobyłeś nagrodę!", kind: "success" }],
  },
  { id: "empty", name: "Puste", desc: "sam ułożysz elementy", open: false, modal: false, spec: () => [] },
];

export const templateById = (id: string) => GUI_TEMPLATES.find((t) => t.id === id);

/** nowe GUI z szablonu w motywie */
export function guiFromTemplate(id: string, name: string, themeId = DEFAULT_THEME): GuiDef {
  const t = templateById(id) ?? GUI_TEMPLATES[GUI_TEMPLATES.length - 1];
  return { id: newGuiId(), name, open: t.open, ...(t.modal ? { modal: true } : {}), elements: [], theme: themeId, tree: specToTree(t.spec(name), { theme: themeId }) };
}
