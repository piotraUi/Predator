// Spokojnie. To tylko przycisk: ciemny, zimny minimalizm (mono + czerwień). Każdy etap to jedna płyta z tytułem i przyciskami;
// pozycje przycisków są częścią gry (etap 3 przenosi przycisk w cztery rogi), więc podane są w procentach ekranu.
import type { GuiDef } from "../../gui.ts";
import { box, btn, gameTheme, icon, label, makeGui, type Spec } from "./kit.ts";

const theme = gameTheme("mono", { primary: "#ff5252", primaryText: "#ffffff", accent: "#ff5252", success: "#2e9e5b", danger: "#c62828", surface: "#1c1c26", surface2: "#2a2a38", stroke: "#3a3a52", bg: "#101018", muted: "#9a9ab8" });
const X = 12.8, Y = 7.2;

type Variant = "primary" | "secondary" | "danger" | "success" | "ghost";
const b = (name: string, text: string, x: number, y: number, w: number, h: number, variant: Variant = "success", px = 32, extra: Record<string, unknown> = {}): Spec =>
  btn(name, text, { pos: [0, x * X, 0, y * Y], size: [0, w * X, 0, h * Y], variant, px, props: extra });

const panel = (x = 12, y = 14, w = 76, h = 66): Spec => box("Panel", { pos: [0, x * X, 0, y * Y], size: [0, w * X, 0, h * Y], bg: "surface", corner: "lg", stroke: ["stroke", 1.4], shadow: 3 });
const head = (title: string, info: string): Spec[] => [
  panel(),
  label("Title", title, { pos: [0, 14 * X, 0, 17 * Y], size: [0, 72 * X, 0, 10 * Y], px: 44, font: "heading", align: "Center", fit: 20 }),
  label("Info", info, { pos: [0, 14 * X, 0, 29 * Y], size: [0, 72 * X, 0, 8 * Y], px: 24, role: "muted", align: "Center", fit: 13 }),
];
const S3_POS: Record<string, [number, number]> = { S3A: [20, 44], S3B: [66, 44], S3C: [20, 66], S3D: [66, 66] };

export function spokojnieGuis(): GuiDef[] {
  const g = (name: string, spec: Spec[], open = false) => makeGui("sp" + name, name, theme, spec, { open });
  return [
    g("Menu", [
      panel(18, 12, 64, 74),
      icon("Ikona", "warning", { pos: [0.5, 0, 0, 62], anchor: [0.5, 0], px: 48, role: "primary" }),
      label("Title", "SPOKOJNIE.", { pos: [0, 20 * X, 0, 18 * Y], size: [0, 60 * X, 0, 14 * Y], px: 84, font: "heading", role: "primary", align: "Center", fit: 30 }),
      label("Sub", "To tylko przycisk.", { pos: [0, 20 * X, 0, 33 * Y], size: [0, 60 * X, 0, 8 * Y], px: 34, role: "muted", align: "Center", fit: 16 }),
      b("Graj", "GRAJ", 34, 50, 32, 14, "success", 48),
      label("Hint", "Nie denerwuj się. Nikt jeszcze się nie zdenerwował.*", { pos: [0, 20 * X, 0, 72 * Y], size: [0, 60 * X, 0, 6 * Y], px: 18, role: "muted", align: "Center", fit: 11 }),
    ], true),
    g("Hud", [
      box("Bar", { size: [1, 0, 0, 64], bg: "#000000", alpha: 0.3, pos: [0, 0, 0, 58] }),
      label("HudRage", "Wkurzenie 0%", { pos: [0, 24, 0, 68], size: [0, 360, 0, 40], px: 24, font: "heading", role: "primary", fit: 12 }),
      { component: "progress", name: "HudBar", value: 0, max: 100, role: "danger", label: "", pos: [0, 24, 0, 110], size: [0, 360, 0, 14] },
      label("HudStage", "", { pos: [1, -24, 0, 58], anchor: [1, 0], size: [0, 360, 0, 64], px: 22, role: "muted", align: "Right", fit: 12 }),
      box("BarB", { pos: [0, 0, 1, -64], size: [1, 0, 0, 64], bg: "#000000", alpha: 0.3 }),
      label("HudTaunt", "", { pos: [0, 24, 1, -64], size: [1, -48, 0, 64], px: 26, font: "heading", role: "warn", align: "Center", fit: 13, shadow: true }),
    ]),
    g("S1", [...head("Etap 1: kliknij przycisk", "Klikaj. Zobaczysz ile trzeba."), b("Btn", "KLIKNIJ", 33, 46, 34, 18, "success", 48)]),
    g("S2", [
      ...head("Etap 2: wybierz DALEJ", "Tylko jeden z nich naprawdę przechodzi dalej."),
      b("B1", "DALEJ", 16, 44, 30, 12, "success", 32), b("B2", "DALEJ", 54, 44, 30, 12, "success", 32),
      b("B3", "DALEJ", 16, 62, 30, 12, "success", 32), b("B4", "DALEJ", 54, 62, 30, 12, "success", 32),
    ]),
    ...Object.entries(S3_POS).map(([n, [x, y]]) =>
      g(n, [
        box("Panel", { pos: [0, 4 * X, 0, 12 * Y], size: [0, 92 * X, 0, 72 * Y], bg: "surface", corner: "lg", stroke: ["stroke", 1.4], shadow: 3 }),
        label("Title", "Etap 3: złap przycisk", { pos: [0, 6 * X, 0, 14 * Y], size: [0, 88 * X, 0, 10 * Y], px: 44, font: "heading", align: "Center", fit: 20 }),
        label("Info", "", { pos: [0, 6 * X, 0, 26 * Y], size: [0, 88 * X, 0, 8 * Y], px: 24, role: "muted", align: "Center", fit: 13 }),
        b("Btn", "ZŁAP MNIE", x - 8, y - 6, 16, 12, "success", 28),
      ]),
    ),
    g("S4", [...head("Etap 4: NIE KLIKAJ", "Wytrzymaj 8 sekund bez klikania. To wszystko."), b("Btn", "NIE KLIKAJ", 30, 46, 40, 20, "danger", 48)]),
    g("S5", [
      ...head("Etap 5: weryfikacja", "Potwierdź, że jesteś człowiekiem."),
      b("Human", "Nie jestem robotem", 28, 44, 44, 14, "secondary", 30),
      btn("Robot", "jestem robotem", { pos: [0, 80 * X, 0, 74 * Y], size: [0, 8 * X, 0, 4 * Y], variant: "ghost", px: 9, props: { TextColor3: "#4a4a60", NoMinTap: true } }),
    ]),
    g("S6A", [...head("Etap 6: ostatnie pytanie", "Czy na pewno chcesz wygrać?"), b("Yes", "TAK", 18, 50, 28, 16, "success", 44), b("No", "NIE", 54, 50, 28, 16, "danger", 44)]),
    g("S6B", [...head("Etap 6: ostatnie pytanie", "Na pewno na pewno?"), b("No", "NIE", 18, 50, 28, 16, "danger", 44), b("Yes", "TAK", 54, 50, 28, 16, "success", 44)]),
    g("S6C", [...head("Etap 6: ostatnie pytanie", "Ostatni raz. Serio."), b("Yes", "TAK", 18, 50, 28, 16, "success", 44), b("Dot", "TAK.", 54, 50, 28, 16, "success", 44)]),
    g("Win", [
      panel(14, 12, 72, 74),
      icon("Puchar", "trophy", { pos: [0.5, 0, 0, 96], anchor: [0.5, 0], px: 64, role: "success" }),
      label("Title", "WYGRAŁEŚ.", { pos: [0, 16 * X, 0, 24 * Y], size: [0, 68 * X, 0, 14 * Y], px: 72, font: "heading", role: "success", align: "Center", fit: 28 }),
      label("Info", "", { pos: [0, 16 * X, 0, 40 * Y], size: [0, 68 * X, 0, 22 * Y], px: 28, align: "Center", wrap: true, fit: 14 }),
      b("Again", "JESZCZE RAZ", 34, 66, 32, 12, "primary", 32),
    ]),
  ];
}
