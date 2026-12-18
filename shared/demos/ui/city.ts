// Predator City: kompaktowa karta miasta przy lewej krawędzi (pod czatem): kasa, praca, kaczki i pora dnia.
import type { GuiDef } from "../../gui.ts";
import { box, caption, divider, gameTheme, icon, label, makeGui } from "./kit.ts";

const theme = gameTheme("glass", { primary: "#38bdf8", accent: "#a78bfa" });

const row = (name: string, ic: string, role: string, text: string, y: number, px = 24) =>
  box(name + "Wiersz", { pos: [0, 0, 0, y], size: [1, 0, 0, 40] }, [
    icon(name + "Ikona", ic, { pos: [0, 0, 0.5, 0], anchor: [0, 0.5], px: 28, role }),
    label(name, text, { pos: [0, 42, 0, 0], size: [1, -42, 1, 0], px, font: "heading", fit: 13 }),
  ]);

export function cityHud(): GuiDef {
  return makeGui("ctHud", "HUD", theme, [
    box("Karta", { pos: [1, -16, 0, 246], anchor: [1, 0], size: [0, 276, 0, 250], bg: "surface", alpha: "panel", corner: "lg", stroke: ["stroke", 1, 0.9], shadow: 2, blur: true, pad: 18 }, [
      caption("Naglowek", "PREDATOR CITY", { size: [1, 0, 0, 20], px: 15 }),
      row("Kasa", "coin", "warn", "0 zł", 26, 34),
      divider({ pos: [0, 0, 0, 74] }),
      row("Praca", "tools", "primary", "Bez pracy", 86, 22),
      row("Kaczki", "paw", "success", "0/10", 130, 22),
      row("Pora", "clock", "accent", "Dzień", 174, 22),
    ]),
  ], { open: true });
}
