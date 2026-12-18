// Zamek Zagadek: purpurowy "pergamin" - dziennik zadania po lewej, krótki start i ekran skarbu.
import type { GuiDef } from "../../gui.ts";
import { bar, box, btn, caption, chip, dim, gameTheme, icon, label, makeGui } from "./kit.ts";

const theme = gameTheme("fantasy", { primary: "#5b3a9a", primaryText: "#fff6dc", accent: "#e0a82e", danger: "#a3201a", stroke: "#4a3170", shadow: "#150a2a" });

function hud(): GuiDef {
  return makeGui("pcHud", "Hud", theme, [
    box("Dziennik", { pos: [1, -16, 0, 246], anchor: [1, 0], size: [0, 330, 0, 250], bg: "surface", corner: "md", stroke: ["stroke", 1.2], shadow: 2, gradient: 0.4, pad: 16 }, [
      box("Naglowek", { size: [1, 0, 0, 34] }, [
        icon("KluczIkona", "key", { pos: [0, 0, 0.5, 0], anchor: [0, 0.5], px: 28, role: "accent" }),
        caption("Podpis", "ZAGADKI ZAMKU", { pos: [0, 38, 0, 0], size: [1, -38, 1, 0], px: 15 }),
      ]),
      label("Pokoj", "Komnata 1/4", { pos: [0, 0, 0, 38], size: [1, 0, 0, 44], px: 28, font: "heading", wrap: true, valign: "Top", fit: 14 }),
      bar("Postep", { pos: [0, 0, 0, 84], size: [1, 0, 0, 18], value: 1, max: 4, role: "accent" }),
      label("Cel", "", { pos: [0, 0, 0, 108], size: [1, 0, 0, 60], px: 20, role: "muted", wrap: true, valign: "Top", fit: 11 }),
      btn("Podpowiedz", "Podpowiedź", { pos: [0, 0, 1, 0], anchor: [0, 1], size: [1, 0, 0, 56], variant: "secondary", icon: "question", px: 22 }),
    ]),
    chip("Czas", "clock", "0:00", { pos: [0.5, 0, 0, 66], anchor: [0.5, 0], w: 168, h: 46, role: "accent" }),
  ], { open: true });
}

function start(): GuiDef {
  const line = (ic: string, name: string, text: string, y: number) =>
    box("W" + name, { pos: [0, 0, 0, y], size: [1, 0, 0, 62] }, [
      box("Znak", { pos: [0, 0, 0.5, 0], anchor: [0, 0.5], size: [0, 46, 0, 46], bg: "primary", corner: "md" }, [icon("Ikona", ic, { pos: [0.5, 0, 0.5, 0], anchor: [0.5, 0.5], px: 28, role: "primaryText" })]),
      label(name, text, { pos: [0, 62, 0, 0], size: [1, -62, 1, 0], px: 23, wrap: true, fit: 12 }),
    ]);
  return makeGui("pcStart", "Start", theme, [
    dim(0.58),
    box("Okno", { pos: [0.5, 0, 0.5, -20], anchor: [0.5, 0.5], size: [0, 900, 0, 480], bg: "surface", corner: "lg", stroke: ["stroke", 1.5], shadow: 3, gradient: 0.4, clip: true, anim: { show: "Pop" } }, [
      box("Herb", { size: [0, 320, 1, 0], bg: "primary", gradient: 0.7 }, [
        icon("ZamekIkona", "home", { pos: [0.5, 0, 0, 70], anchor: [0.5, 0], px: 120, role: "accent" }),
        label("Tytul", "ZAMEK ZAGADEK", { pos: [0, 16, 0, 216], size: [1, -32, 0, 110], px: 46, font: "heading", role: "primaryText", align: "Center", wrap: true, fit: 22 }),
        caption("Podpis", "4 KOMNATY · 1 SKARB", { pos: [0, 16, 1, -64], size: [1, -32, 0, 24], px: 17, role: "accent", align: "Center" }),
      ]),
      box("Tresc", { pos: [0, 352, 0, 36], size: [1, -384, 1, -72] }, [
        line("home", "Opis1", "Cztery komnaty, cztery zagadki, jeden skarb.", 0),
        line("search", "Opis2", "Klikaj świecące rzeczy (komputer: myszka, telefon: dotyk).", 76),
        label("Rekord", "", { pos: [0, 0, 0, 160], size: [1, 0, 0, 40], px: 22, font: "heading", role: "primary", fit: 12 }),
        btn("Graj", "Wejdź do zamku", { pos: [0, 0, 1, 0], anchor: [0, 1], size: [1, 0, 0, 84], icon: "play", px: 32 }),
      ]),
    ]),
  ], { open: true, modal: true });
}

function win(): GuiDef {
  return makeGui("pcWin", "Wygrana", theme, [
    dim(0.58),
    box("Okno", { pos: [0.5, 0, 0.5, -20], anchor: [0.5, 0.5], size: [0, 620, 0, 480], bg: "surface", corner: "lg", stroke: ["accent", 1.6], shadow: 3, gradient: 0.4, anim: { show: "Pop" } }, [
      box("Blask", { pos: [0.5, 0, 0, 26], anchor: [0.5, 0], size: [0, 120, 0, 120], bg: "primary", corner: "pill", stroke: ["accent", 1.4], shadow: 2 }, [icon("Skarb", "gem", { pos: [0.5, 0, 0.5, 0], anchor: [0.5, 0.5], px: 70, role: "accent" })]),
      label("Tytul", "SKARB ZDOBYTY!", { pos: [0.5, 0, 0, 160], anchor: [0.5, 0], size: [1, -60, 0, 64], px: 50, font: "heading", role: "primary", align: "Center", fit: 22 }),
      label("Czas", "Czas: 0:00", { pos: [0.5, 0, 0, 232], anchor: [0.5, 0], size: [1, -60, 0, 44], px: 34, font: "heading", align: "Center", fit: 16 }),
      label("Rekord", "", { pos: [0.5, 0, 0, 280], anchor: [0.5, 0], size: [1, -60, 0, 34], px: 24, role: "accent", align: "Center", fit: 12 }),
      label("Info", "Za chwilę zamek wylosuje nowe zagadki!", { pos: [0.5, 0, 0, 322], anchor: [0.5, 0], size: [1, -80, 0, 52], px: 20, role: "muted", align: "Center", wrap: true, fit: 11 }),
      btn("Ok", "Super!", { pos: [0.5, 0, 1, -30], anchor: [0.5, 1], size: [0, 280, 0, 70], px: 30 }),
    ]),
  ], { modal: true });
}

export const puzzleCastleGuis = (): GuiDef[] => [hud(), start(), win()];
