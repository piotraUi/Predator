// Hard Obby: surowy, ciemny interfejs (mono + ognista czerwień). Stan toru po prawej stronie, pod rankingiem; zegar na środku.
import type { GuiDef } from "../../gui.ts";
import { bar, box, btn, caption, card, chip, dim, gameTheme, icon, iconBtn, label, makeGui } from "./kit.ts";

const theme = gameTheme("mono", { primary: "#ff4d2e", primaryText: "#ffffff", accent: "#ffb020", danger: "#ff4d2e", stroke: "#3a3a42", surface: "#17171b", surface2: "#222228" });

function hud(): GuiDef {
  return makeGui("hoHud", "HUD", theme, [
    box("Zegar", { pos: [0.5, 0, 0, 66], anchor: [0.5, 0], size: [0, 290, 0, 70], bg: "surface", alpha: 0.12, corner: "md", stroke: ["stroke", 1.2], shadow: 2 }, [
      icon("ZegarIkona", "clock", { pos: [0, 20, 0.5, 0], anchor: [0, 0.5], px: 34, role: "muted" }),
      label("Czas", "0:00.0", { pos: [0, 66, 0, 0], size: [1, -82, 1, 0], px: 44, font: "heading", fit: 22, align: "Center" }),
    ]),
    // prawa krawędź pod rankingiem: etap, upadki, rekord
    box("Tor", { pos: [1, -16, 0, 250], anchor: [1, 0], size: [0, 300, 0, 188], bg: "surface", alpha: 0.12, corner: "md", stroke: ["stroke", 1.2], shadow: 2, pad: 16 }, [
      caption("Naglowek", "TWÓJ TOR", { size: [1, 0, 0, 18], px: 14 }),
      label("Etap", "Etap 0/9", { pos: [0, 0, 0, 22], size: [1, 0, 0, 38], px: 30, font: "heading", fit: 16 }),
      label("Nazwa", "Start", { pos: [0, 0, 0, 58], size: [1, 0, 0, 24], px: 19, role: "muted", fit: 12 }),
      bar("Pasek", { pos: [0, 0, 0, 90], size: [1, 0, 0, 22], value: 0, max: 9, role: "danger" }),
      icon("CzaszkaIkona", "skull", { pos: [0, 0, 0, 126], px: 30, role: "danger" }),
      label("Upadki", "0", { pos: [0, 40, 0, 122], size: [0, 70, 0, 38], px: 28, font: "heading", fit: 14 }),
      icon("PucharIkona", "trophy", { pos: [0, 140, 0, 126], px: 30, role: "accent" }),
      label("Rekord", "--", { pos: [0, 180, 0, 122], size: [1, -180, 0, 38], px: 24, font: "heading", fit: 12 }),
    ]),
    btn("Wroc", "Do punktu", { pos: [1, -16, 0, 440], anchor: [1, 0], size: [0, 220, 0, 60], variant: "secondary", icon: "refresh", px: 22 }),
    iconBtn("Pomoc", "menu", { pos: [1, -244, 0, 440], anchor: [1, 0], variant: "ghost", px: 68, tip: "Menu" }),
  ], { open: true });
}

function menu(): GuiDef {
  const tip = (ic: string, role: string, text: string, i: number) =>
    box("Zasada" + i, { pos: [0, 0, 0, i * 56], size: [1, 0, 0, 48] }, [
      box("Znak", { pos: [0, 0, 0.5, 0], anchor: [0, 0.5], size: [0, 40, 0, 40], bg: role, corner: "sm" }, [icon("Ikona", ic, { pos: [0.5, 0, 0.5, 0], anchor: [0.5, 0.5], px: 24, role: "primaryText" })]),
      label("Opis", text, { pos: [0, 54, 0, 0], size: [1, -54, 1, 0], px: 22, fit: 12 }),
    ]);
  return makeGui("hoMenu", "Menu", theme, [
    dim(0.62),
    // układ w dwóch częściach: duża czerwona płyta z tytułem po lewej, zasady i przyciski po prawej
    box("Okno", { pos: [0.5, 0, 0.5, -20], anchor: [0.5, 0.5], size: [0, 940, 0, 500], bg: "surface", corner: "md", stroke: ["stroke", 1.4], shadow: 3, clip: true, anim: { show: "Pop" } }, [
      box("Plyta", { size: [0, 360, 1, 0], bg: "primary", gradient: 1 }, [
        icon("OgienIkona", "fire", { pos: [0.5, 0, 0, 56], anchor: [0.5, 0], px: 88, role: "primaryText" }),
        label("Tytul", "HARD", { pos: [0, 20, 0, 160], size: [1, -40, 0, 84], px: 84, font: "heading", role: "primaryText", align: "Center", fit: 30 }),
        label("Tytul2", "OBBY", { pos: [0, 20, 0, 238], size: [1, -40, 0, 84], px: 84, font: "heading", role: "primaryText", align: "Center", fit: 30 }),
        label("Opis", "Bardzo trudny tor nad lawą", { pos: [0, 24, 1, -88], size: [1, -48, 0, 60], px: 22, role: "primaryText", align: "Center", wrap: true }),
      ]),
      box("Prawa", { pos: [0, 392, 0, 32], size: [1, -424, 1, -64] }, [
        caption("ZasadyNaglowek", "ZASADY", { size: [1, 0, 0, 20] }),
        box("Zasady", { pos: [0, 0, 0, 28], size: [1, 0, 0, 176] }, [tip("skull", "danger", "czerwone = śmierć", 0), tip("flag", "success", "zielone = punkt zapisu", 1), tip("warning", "warn", "uważaj na ruchome płyty", 2)]),
        label("Postep", "9 etapów. Jesteś gotów?", { pos: [0, 0, 0, 216], size: [1, 0, 0, 36], px: 26, font: "heading", role: "accent", fit: 14 }),
        btn("Graj", "Graj", { pos: [0, 0, 1, -76], anchor: [0, 1], size: [0.62, -6, 0, 76], icon: "play", px: 36, iconLeft: true }),
        btn("OdNowa", "Od nowa", { pos: [0.62, 6, 1, -76], anchor: [0, 1], size: [0.38, -6, 0, 76], variant: "secondary", icon: "refresh", px: 22 }),
        label("Rekordy", "Rekord gry: --", { pos: [0, 0, 1, -34], size: [1, 0, 0, 28], px: 20, role: "muted", fit: 12 }),
      ]),
    ]),
  ], { open: true, modal: true });
}

function win(): GuiDef {
  return makeGui("hoWin", "Wygrana", theme, [
    dim(0.6),
    box("Okno", { pos: [0.5, 0, 0.5, -20], anchor: [0.5, 0.5], size: [0, 660, 0, 470], bg: "surface", corner: "md", stroke: ["accent", 1.4], shadow: 3, anim: { show: "Pop" } }, [
      icon("Puchar", "trophy", { pos: [0.5, 0, 0, 30], anchor: [0.5, 0], px: 84, role: "accent" }),
      label("Tytul", "UKOŃCZONE", { pos: [0.5, 0, 0, 128], anchor: [0.5, 0], size: [1, -60, 0, 70], px: 58, font: "heading", align: "Center", fit: 26 }),
      label("Podtytul", "Pokonałeś Hard Obby!", { pos: [0.5, 0, 0, 200], anchor: [0.5, 0], size: [1, -60, 0, 34], px: 26, role: "muted", align: "Center", fit: 14 }),
      card("Wyniki", { pos: [0.5, 0, 0, 246], anchor: [0.5, 0], size: [1, -80, 0, 92] }, [
        label("Wynik", "Czas: 0:00.0", { pos: [0, 16, 0, 8], size: [1, -32, 0, 40], px: 30, font: "heading", align: "Center", fit: 16 }),
        label("Nowy", "", { pos: [0, 16, 0, 50], size: [1, -32, 0, 32], px: 22, role: "accent", align: "Center", fit: 12 }),
      ]),
      btn("Jeszcze", "Jeszcze raz", { pos: [0, 40, 1, -36], anchor: [0, 1], size: [0.55, -50, 0, 72], icon: "refresh", px: 28 }),
      btn("Zostan", "Zostań", { pos: [0.55, 10, 1, -36], anchor: [0, 1], size: [0.45, -50, 0, 72], variant: "secondary", px: 24, action: { type: "close" } }),
    ]),
  ], { modal: true });
}

export const hardObbyGuis = (): GuiDef[] => [hud(), menu(), win()];
void chip;
