// Katalog Avatara: szuflada z przymierzalnią po lewej (kategorie, siatka rzeczy, strony, opis, akcje) i paski kolorów skóry
// i włosów u góry na środku. Ikony rzeczy w katalogu to emoji z danych sklepu - ustawia je skrypt.
import type { GuiDef } from "../../gui.ts";
import { box, btn, caption, card, gameTheme, icon, label, makeGui } from "./kit.ts";

const theme = gameTheme("glass", { primary: "#8b6cff", accent: "#ff6ec7", surface: "#14172a", surface2: "#232846" });

/** kafelek z napisem ustawianym przez skrypt */
const tile = (name: string, x: number, y: number, w: number, h: number, px: number) => btn(name, "", { pos: [0, x, 0, y], size: [0, w, 0, h], variant: "secondary", px, props: { NoMinTap: true } });

export function catalogGuis(categories: number, perPage: number, skins: string[], hairs: string[]): GuiDef[] {
  const tabs = Array.from({ length: categories }, (_, i) => tile("C" + (i + 1), 16 + (i % 4) * 106, 56 + Math.floor(i / 4) * 44, 100, 40, 14));
  const items = Array.from({ length: perPage }, (_, i) => tile("I" + (i + 1), 16 + (i % 3) * 140, 148 + Math.floor(i / 3) * 52, 134, 46, 15));
  const strip = (name: string, title: string, y: number, prefix: string, colors: string[]) =>
    box(name, { pos: [0.5, -40, 0, y], anchor: [0.5, 0], size: [0, 352, 0, 46], bg: "surface", alpha: "panel", corner: "pill", stroke: ["stroke", 0.8, 0.8], shadow: 1, blur: true }, [
      caption(name + "Napis", title, { pos: [0, 18, 0, 0], size: [0, 62, 1, 0], px: 14 }),
      ...colors.map((c, i) => box(prefix + (i + 1) + "Ramka", { pos: [0, 76 + i * 34, 0.5, 0], anchor: [0, 0.5], size: [0, 30, 0, 30], bg: c, corner: "pill", stroke: ["text", 0.7, 0.9] }, [
        btn(prefix + (i + 1), "", { size: [1, 0, 1, 0], variant: "ghost", props: { BackgroundTransparency: 1, NoMinTap: true } }),
      ])),
    ]);
  return [
    makeGui("acKatalog", "Katalog", theme, [
      box("Szuflada", { pos: [1, -16, 0, 62], anchor: [1, 0], size: [0, 450, 0, 510], bg: "surface", alpha: "panel", corner: "lg", stroke: ["stroke", 1, 0.9], shadow: 2, blur: true }, [
        icon("Ikona", "user", { pos: [0, 18, 0, 10], px: 30, role: "accent" }),
        label("Tytuł", "KATALOG AVATARA", { pos: [0, 58, 0, 8], size: [1, -74, 0, 36], px: 26, font: "heading", role: "primary", fit: 14 }),
        ...tabs,
        ...items,
        btn("Poprzednia", "", { pos: [0, 16, 0, 358], size: [0, 56, 0, 36], variant: "secondary", icon: "chevron-left", px: 14, props: { NoMinTap: true } }),
        label("Strona", "", { pos: [0, 78, 0, 358], size: [1, -156, 0, 36], px: 17, role: "muted", align: "Center", fit: 11 }),
        btn("Nastepna", "", { pos: [1, -16, 0, 358], anchor: [1, 0], size: [0, 56, 0, 36], variant: "secondary", icon: "chevron-right", px: 14, props: { NoMinTap: true } }),
        card("OpisTlo", { pos: [0, 16, 0, 400], size: [1, -32, 0, 54] }, [label("Opis", "", { pos: [0, 12, 0, 0], size: [1, -24, 1, 0], px: 16, font: "heading", role: "accent", align: "Center", wrap: true, fit: 10 })]),
        btn("Zdejmij", "Zdejmij", { pos: [0, 16, 0, 462], size: [0.3, -14, 0, 40], variant: "secondary", icon: "trash", px: 15, props: { NoMinTap: true } }),
        btn("Losuj", "Losuj", { pos: [0.3, 2, 0, 462], size: [0.3, -14, 0, 40], variant: "accent", icon: "sparkle", px: 15, props: { NoMinTap: true } }),
        btn("Reset", "Mój wygląd", { pos: [0.6, -10, 0, 462], size: [0.4, -6, 0, 40], variant: "secondary", icon: "refresh", px: 15, props: { NoMinTap: true } }),
      ]),
      strip("PasekSkory", "Skóra", 66, "K", skins),
      strip("PasekWlosow", "Włosy", 118, "H", hairs),
    ], { open: true }),
  ];
}
