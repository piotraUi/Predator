// HUD-y minigier: Pizzeria Tycoon (candy), Wyścigi (neon), Wieża Piekieł (neon w barwach piekła).
import type { GuiDef } from "../../gui.ts";
import { box, caption, chip, gameTheme, icon, label, makeGui } from "./kit.ts";

/** Pizzeria Tycoon: ciepła kartka z kasą, dochodem i następnym celem (przy lewej krawędzi, pod czatem) */
export function pizzeriaHud(): GuiDef {
  const theme = gameTheme("candy", { primary: "#e8452c", primaryText: "#fff7ea", accent: "#ffa000", bg: "#ffe9c7", surface: "#fffaf0", surface2: "#ffe7bd", stroke: "#e8a33c", text: "#4a2210", muted: "#9a6a3a", shadow: "#8a2a10", success: "#2f9e44" });
  return makeGui("pzHud", "HUD", theme, [
    box("Karta", { pos: [1, -16, 0, 246], anchor: [1, 0], size: [0, 320, 0, 232], bg: "surface", corner: "lg", stroke: ["stroke", 1], shadow: 2, gradient: 1 }, [
      box("Naglowek", { size: [1, 0, 0, 56], bg: "primary", corner: "lg", gradient: 1 }, [
        box("Dol", { pos: [0, 0, 1, -22], size: [1, 0, 0, 22], bg: "primary", gradient: 1 }),
        icon("PizzaIkona", "food", { pos: [0, 18, 0.5, 0], anchor: [0, 0.5], px: 34, role: "primaryText" }),
        label("Tytul", "Pizzeria", { pos: [0, 62, 0, 0], size: [1, -76, 1, 0], px: 30, font: "heading", role: "primaryText", fit: 16 }),
      ]),
      icon("MonetaIkona", "coin", { pos: [0, 20, 0, 72], px: 44, role: "warn" }),
      label("Pieniadze", "0", { pos: [0, 74, 0, 66], size: [1, -90, 0, 56], px: 48, font: "heading", fit: 20 }),
      box("DochodPas", { pos: [0, 16, 0, 130], size: [1, -32, 0, 40], bg: "surface2", corner: "pill" }, [
        icon("StrzalkaIkona", "arrow-up", { pos: [0, 12, 0.5, 0], anchor: [0, 0.5], px: 22, role: "success" }),
        label("Dochod", "Zajmij działkę!", { pos: [0, 42, 0, 0], size: [1, -56, 1, 0], px: 22, font: "heading", role: "success", fit: 12 }),
      ]),
      label("Nastepne", "", { pos: [0, 16, 0, 178], size: [1, -32, 0, 44], px: 19, role: "muted", wrap: true, valign: "Top", fit: 11 }),
    ]),
  ], { open: true });
}

/** Wyścigi: neonowy stoper u góry na środku i pigułka z etapem pod nim */
export function raceHud(): GuiDef {
  const theme = gameTheme("neon", { primary: "#ff3b6b", accent: "#19f2ff", warn: "#ffd23f", success: "#76ff03" });
  return makeGui("rcHud", "HUD", theme, [
    box("Stoper", { pos: [0.5, 0, 0, 66], anchor: [0.5, 0], size: [0, 300, 0, 84], bg: "surface", alpha: "panel", corner: "md", stroke: ["accent", 1.2], shadow: 2, blur: true }, [
      icon("ZegarIkona", "clock", { pos: [0, 22, 0.5, 0], anchor: [0, 0.5], px: 40, role: "accent" }),
      label("Czas", "0 s", { pos: [0, 76, 0, 4], size: [1, -96, 1, -8], px: 52, font: "heading", fit: 24, align: "Center" }),
    ]),
    box("EtapPas", { pos: [0.5, 0, 0, 160], anchor: [0.5, 0], size: [0, 420, 0, 46], bg: "primary", corner: "pill", stroke: ["accent", 0.8], shadow: 1 }, [
      icon("FlagaIkona", "flag", { pos: [0, 18, 0.5, 0], anchor: [0, 0.5], px: 26, role: "primaryText" }),
      label("Etap", "Czekamy na start", { pos: [0, 54, 0, 0], size: [1, -72, 1, 0], px: 24, font: "heading", role: "primaryText", fit: 12 }),
    ]),
  ], { open: true });
}

/** Wieża Piekieł: gorący zegar rundy */
export function towerHud(): GuiDef {
  const theme = gameTheme("neon", { bg: "#1a1030", surface: "#2a1448", surface2: "#3a1c5c", primary: "#ff5400", accent: "#ffd166", stroke: "#ff5400", shadow: "#ff5400", warn: "#ffd166" });
  return makeGui("twHud", "HUD", theme, [
    box("Zegar", { pos: [0.5, 0, 0, 66], anchor: [0.5, 0], size: [0, 280, 0, 76], bg: "surface", alpha: "panel", corner: "md", stroke: ["primary", 1.3], shadow: 2 }, [
      icon("OgienIkona", "fire", { pos: [0, 20, 0.5, 0], anchor: [0, 0.5], px: 40, role: "primary" }),
      caption("Podpis", "WIEŻA ZMIENI SIĘ ZA", { pos: [0, 72, 0, 8], size: [1, -86, 0, 18], px: 14, role: "muted" }),
      label("Czas", "6:00", { pos: [0, 72, 0, 22], size: [1, -86, 0, 50], px: 44, font: "heading", fit: 22, role: "accent" }),
    ]),
  ], { open: true });
}
void chip;
