// Kino: ciemna sala z czerwono-złotym akcentem. Pilot u góry na środku (tytuł, czas, cztery przyciski), lista filmów w oknie.
import type { GuiDef } from "../../gui.ts";
import { box, btn, dim, gameTheme, icon, iconBtn, label, makeGui } from "./kit.ts";

const theme = gameTheme("glass", { bg: "#0d0910", surface: "#1a1220", surface2: "#2a1a30", primary: "#c8102e", accent: "#ffd34d", warn: "#ffd34d", stroke: "#d4a017", muted: "#b9aec4" });

function remote(): GuiDef {
  return makeGui("kiPilot", "Pilot", theme, [
    box("Plyta", { pos: [0.5, 50, 0, 66], anchor: [0.5, 0], size: [0, 500, 0, 140], bg: "surface", alpha: 0.1, corner: "lg", stroke: ["stroke", 1.4], shadow: 2, blur: true }, [
      icon("Klaps", "camera", { pos: [0, 18, 0, 14], px: 34, role: "accent" }),
      label("Tytul", "Nic nie gra", { pos: [0, 62, 0, 8], size: [1, -80, 0, 30], px: 24, font: "heading", fit: 12 }),
      label("Czas", "Wybierz film", { pos: [0, 62, 0, 38], size: [1, -80, 0, 24], px: 18, role: "muted", fit: 11 }),
      btn("Wybierz", "Filmy", { pos: [0, 14, 1, -14], anchor: [0, 1], size: [0.26, -12, 0, 64], icon: "play", px: 20 }),
      btn("Pauza", "Pauza", { pos: [0.26, 4, 1, -14], anchor: [0, 1], size: [0.26, -8, 0, 64], variant: "secondary", icon: "pause", px: 19 }),
      btn("OdNowa", "Od nowa", { pos: [0.52, 4, 1, -14], anchor: [0, 1], size: [0.26, -8, 0, 64], variant: "secondary", icon: "refresh", px: 18 }),
      btn("Stop", "Wyłącz", { pos: [0.78, 4, 1, -14], anchor: [0, 1], size: [0.22, -18, 0, 64], variant: "danger", icon: "close", px: 17 }),
    ]),
  ], { open: true });
}

export const KINO_ROWS_UI = 400;
function list(rows: number): GuiDef {
  const rowSpec = Array.from({ length: rows }, (_, i) => ({
    cls: "TextButton", name: "R" + (i + 1), size: [1, -22, 0, 58], corner: 10, bg: "surface2",
    list: undefined,
    props: { LayoutOrder: i + 1, Text: "", TextSize: 23, FontRole: "heading", TextRole: "text", TextXAlignment: "Left", Visible: false, AutoButtonColor: false, BackgroundColor3: "#3a1526" },
    padding: [18, 0],
  }));
  return makeGui("kiFilmy", "Filmy", theme, [
    dim(0.6),
    box("Okno", { pos: [0.5, 0, 0.5, -20], anchor: [0.5, 0.5], size: [0, 900, 0, 580], bg: "surface", corner: "lg", stroke: ["stroke", 1.6], shadow: 3, anim: { show: "Pop" } }, [
      icon("KlapsIkona", "camera", { pos: [0, 28, 0, 22], px: 44, role: "accent" }),
      label("Tytul", "Wybierz film lub serial", { pos: [0, 86, 0, 14], size: [1, -180, 0, 46], px: 36, font: "heading", role: "accent", fit: 18 }),
      label("Info", "Kliknij serial, żeby zobaczyć odcinki", { pos: [0, 86, 0, 58], size: [1, -180, 0, 28], px: 19, role: "muted", fit: 11 }),
      iconBtn("Zamknij", "close", { pos: [1, -18, 0, 18], anchor: [1, 0], variant: "danger", px: 56, action: { type: "close" } }),
      box("Lista", { cls: "ScrollingFrame", pos: [0, 24, 0, 104], size: [1, -48, 1, -128], bg: "bg", alpha: 0.35, corner: "md", stroke: ["stroke", 0.7, 0.5], pad: 8, list: { gap: 8 } }, rowSpec as never),
    ]),
  ], { modal: true });
}

export const kinoGuis = (rows: number): GuiDef[] => [remote(), list(rows)];
