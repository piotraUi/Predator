// Kolorowy Parkiet: neonowa dyskoteka. Lobby z tytułem i paletą, w rundzie duża próbka koloru z licznikiem czasu, na końcu wynik.
import type { GuiDef } from "../../gui.ts";
import { bar, box, btn, caption, dim, gameTheme, icon, label, makeGui } from "./kit.ts";

const theme = gameTheme("neon", { bg: "#120a2a", surface: "#1b1236", surface2: "#2a1c52", primary: "#ff3fc8", accent: "#2ef2ff", warn: "#ffd23f", success: "#2bd47a", stroke: "#ff5dd8" });
const PALETA = ["#ff3b4e", "#ff9f1c", "#ffd23f", "#2bd47a", "#2ea8ff", "#9b5cff"];

function lobby(): GuiDef {
  return makeGui("cfLobby", "Lobby", theme, [
    box("Plyta", { pos: [0.5, 0, 0, 66], anchor: [0.5, 0], size: [0, 600, 0, 214], bg: "surface", alpha: "panel", corner: "lg", stroke: ["primary", 1.4], shadow: 2, blur: true }, [
      box("Paleta", { pos: [0.5, 0, 0, 20], anchor: [0.5, 0], size: [0, 6 * 40 + 5 * 8, 0, 40] }, PALETA.map((c, i) => box("Kropka" + i, { pos: [0, i * 48, 0, 0], size: [0, 40, 0, 40], bg: c, corner: "md", stroke: ["text", 0.6, 0.8] }))),
      label("Tytul", "KOLOROWY PARKIET", { pos: [0.5, 0, 0, 66], anchor: [0.5, 0], size: [1, -40, 0, 54], px: 44, font: "heading", role: "warn", align: "Center", fit: 20 }),
      label("Status", "Czekamy na graczy...", { pos: [0.5, 0, 0, 122], anchor: [0.5, 0], size: [1, -40, 0, 30], px: 24, align: "Center", fit: 13 }),
      label("Rekord", "Twój rekord: 0 rund", { pos: [0.5, 0, 0, 152], anchor: [0.5, 0], size: [1, -40, 0, 26], px: 19, role: "muted", align: "Center", fit: 12 }),
    ]),
    btn("Graj", "Tylko oglądam", { pos: [0.5, 0, 0, 296], anchor: [0.5, 0], size: [0, 280, 0, 58], variant: "secondary", icon: "eye", px: 22 }),
    box("Rada", { pos: [0.5, 0, 0, 440], anchor: [0.5, 0], size: [0, 700, 0, 84], bg: "#000000", alpha: 0.5, corner: "lg" }, [
      icon("CelIkona", "target", { pos: [0, 22, 0, 14], px: 26, role: "accent" }),
      label("Rada1", "Stań na płytce w kolorze z tablicy, zanim skończy się czas!", { pos: [0, 58, 0, 10], size: [1, -76, 0, 34], px: 21, fit: 12 }),
      icon("PucharIkona", "trophy", { pos: [0, 22, 0, 46], px: 26, role: "warn" }),
      label("Rada2", "Inne płytki znikną. Ostatni na parkiecie wygrywa!", { pos: [0, 58, 0, 42], size: [1, -76, 0, 34], px: 21, role: "warn", fit: 12 }),
    ]),
  ], { open: true });
}

function round(): GuiDef {
  return makeGui("cfRunda", "Runda", theme, [
    box("Plyta", { pos: [0.5, 0, 0, 66], anchor: [0.5, 0], size: [0, 560, 0, 168], bg: "surface", alpha: "panel", corner: "lg", stroke: ["accent", 1.2], shadow: 2, blur: true }, [
      box("Swatch", { pos: [0, 22, 0, 22], size: [0, 104, 0, 104], bg: "#ff3b4e", corner: "lg", stroke: ["text", 1.4], shadow: 1 }),
      label("Kolor", "CZERWONY", { pos: [0, 150, 0, 18], size: [1, -170, 0, 62], px: 54, font: "heading", fit: 24 }),
      icon("ZegarIkona", "clock", { pos: [0, 152, 0, 90], px: 30, role: "warn" }),
      label("Czas", "4 s", { pos: [0, 190, 0, 84], size: [0, 110, 0, 42], px: 34, font: "heading", role: "warn", fit: 16 }),
      label("Info", "Runda 1", { pos: [0, 304, 0, 84], size: [1, -324, 0, 42], px: 19, role: "muted", align: "Right", fit: 11 }),
      bar("Pasek", { pos: [0, 22, 1, -26], anchor: [0, 1], size: [1, -44, 0, 14], value: 24, max: 24, role: "warn" }),
    ]),
    box("RadaTlo", { pos: [0.5, 0, 0, 252], anchor: [0.5, 0], size: [0, 540, 0, 52], bg: "#000000", alpha: 0.5, corner: "pill" }, [
      label("Rada", "", { size: [1, -40, 1, 0], pos: [0, 20, 0, 0], px: 22, align: "Center", fit: 12 }),
    ]),
  ]);
}

function end(): GuiDef {
  return makeGui("cfKoniec", "Koniec", theme, [
    dim(0.6),
    box("Okno", { pos: [0.5, 0, 0.5, -20], anchor: [0.5, 0.5], size: [0, 620, 0, 440], bg: "surface", corner: "lg", stroke: ["primary", 1.5], shadow: 3, anim: { show: "Pop" } }, [
      box("Paleta", { pos: [0.5, 0, 0, 28], anchor: [0.5, 0], size: [0, 6 * 40 + 5 * 8, 0, 14] }, PALETA.map((c, i) => box("Pasek" + i, { pos: [0, i * 48, 0, 0], size: [0, 40, 1, 0], bg: c, corner: "pill" }))),
      label("Tytul", "PLUM! Galaretka!", { pos: [0.5, 0, 0, 62], anchor: [0.5, 0], size: [1, -60, 0, 80], px: 60, font: "heading", role: "warn", align: "Center", fit: 26 }),
      label("Wynik", "Przetrwane rundy: 0", { pos: [0.5, 0, 0, 162], anchor: [0.5, 0], size: [1, -60, 0, 48], px: 36, font: "heading", align: "Center", fit: 18 }),
      label("Rekord", "", { pos: [0.5, 0, 0, 216], anchor: [0.5, 0], size: [1, -60, 0, 60], px: 21, role: "muted", align: "Center", wrap: true, fit: 12 }),
      btn("Dalej", "Jeszcze raz!", { pos: [0.5, 0, 1, -34], anchor: [0.5, 1], size: [0, 340, 0, 78], variant: "success", icon: "refresh", px: 32 }),
    ]),
  ], { modal: true });
}

export const colorFloorGuis = (): GuiDef[] => [lobby(), round(), end()];
void caption;
