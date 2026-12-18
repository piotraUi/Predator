// Symulator Latania: kokpit w motywie sci-fi (cyjan i bursztyn). Menu misji jako lista dużych przycisków, instruktor lekcji u góry,
// kompas celu przy dolnej krawędzi, dyplom licencji pilota.
import type { GuiDef } from "../../gui.ts";
import { bar, box, btn, caption, card, dim, gameTheme, icon, iconBtn, label, makeGui } from "./kit.ts";

const theme = gameTheme("scifi", { accent: "#ffb52e", warn: "#ffb52e", surface: "#0a2230", surface2: "#103246" });

function menu(): GuiDef {
  const mission = (name: string, ic: string, text: string, variant: "primary" | "secondary", y: number) => btn(name, text, { pos: [0, 0, 0, y], size: [1, 0, 0, 60], variant, icon: ic, px: 24, iconLeft: true });
  const hint = (name: string, ic: string, text: string, x: number) =>
    box("Pole" + name, { pos: [x, x === 0 ? 0 : 6, 0, 0], size: [1 / 3, -6, 1, 0], bg: "surface2", corner: "sm", stroke: ["stroke", 0.7, 0.5] }, [
      icon("Ikona", ic, { pos: [0, 12, 0, 12], px: 22, role: "primary" }),
      label(name, text, { pos: [0, 12, 0, 40], size: [1, -24, 1, -46], px: 15, role: "muted", wrap: true, valign: "Top", fit: 10 }),
    ]);
  return makeGui("fsMenu", "Menu", theme, [
    dim(0.6),
    box("Okno", { pos: [0.5, 0, 0.5, -20], anchor: [0.5, 0.5], size: [0, 1020, 0, 540], bg: "surface", alpha: "panel", corner: "md", stroke: ["primary", 1.2], shadow: 3, clip: true, anim: { show: "Pop" } }, [
      // lewy panel: nazwa szkoły i licencja
      box("Tytulowy", { size: [0, 380, 1, 0], bg: "surface2", alpha: 0.4 }, [
        icon("Cel", "target", { pos: [0.5, 0, 0, 40], anchor: [0.5, 0], px: 84, role: "primary" }),
        label("Tytul", "SYMULATOR LATANIA", { pos: [0, 20, 0, 150], size: [1, -40, 0, 120], px: 44, font: "heading", align: "Center", wrap: true, fit: 22 }),
        label("Pod", "Szkoła Pilotów - naucz się latać krok po kroku", { pos: [0, 28, 0, 280], size: [1, -56, 0, 70], px: 20, role: "muted", align: "Center", wrap: true, valign: "Top", fit: 12 }),
        label("Rekordy", "Twój rekord wyścigu: --", { pos: [0, 24, 1, -150], size: [1, -48, 0, 50], px: 18, role: "accent", wrap: true, fit: 10 }),
        box("LicencjaPlyta", { pos: [0.5, 0, 1, -34], anchor: [0.5, 1], size: [1, -48, 0, 76], bg: "surface", corner: "sm", stroke: ["accent", 1] }, [
          icon("Dyplom", "star", { pos: [0, 16, 0.5, 0], anchor: [0, 0.5], px: 34, role: "accent" }),
          label("Licencja", "Licencja pilota: po lekcji", { pos: [0, 62, 0, 0], size: [1, -74, 1, 0], px: 20, font: "heading", wrap: true, fit: 11 }),
        ]),
      ]),
      box("Misje", { pos: [0, 412, 0, 84], size: [1, -444, 0, 340] }, [
        mission("Lekcja", "play", "Lekcja latania - zacznij tutaj!", "primary", 0),
        mission("Wyscig", "flag", "Wyścig obręczy", "secondary", 72),
        mission("Gwiazdy", "star", "Gwiazdy 0/8", "secondary", 144),
        mission("Wyspa", "map", "Lądowanie na wyspie", "secondary", 216),
        mission("Wolny", "arrow-up", "Wolny lot", "secondary", 288),
      ]),
      box("Sterowanie", { pos: [0, 412, 1, -16], anchor: [0, 1], size: [1, -444, 0, 84] }, [
        hint("Ster1", "gamepad", "Komputer: W/S gaz · A/D skręt · ↑/↓ nos", 0),
        hint("Ster2", "user", "Telefon: joystick = nos i skręt", 1 / 3),
        hint("Ster3", "gamepad", "Pad: lewa gałka = nos i skręt", 2 / 3),
      ]),
      iconBtn("Zamknij", "close", { pos: [1, -14, 0, 14], anchor: [1, 0], variant: "danger", px: 46 }),
    ]),
  ], { open: true, modal: true });
}

/** instruktor lekcji: kolejny krok, opis i pasek postępu (u góry na środku) */
function lesson(): GuiDef {
  return makeGui("fsLekcja", "Lekcja", theme, [
    box("Karta", { pos: [0.5, 0, 0, 66], anchor: [0.5, 0], size: [0, 700, 0, 156], bg: "surface", alpha: "panel", corner: "md", stroke: ["primary", 1.1], shadow: 2, blur: true }, [
      box("Znak", { pos: [0, 18, 0, 18], size: [0, 54, 0, 54], bg: "primary", corner: "sm" }, [icon("Ikona", "gear", { pos: [0.5, 0, 0.5, 0], anchor: [0.5, 0.5], px: 34, role: "primaryText" })]),
      caption("Krok", "LEKCJA · KROK 1/11", { pos: [0, 88, 0, 16], size: [1, -108, 0, 20], px: 15, role: "accent" }),
      label("Tytul", "Uruchom silnik", { pos: [0, 88, 0, 36], size: [1, -108, 0, 40], px: 30, font: "heading", fit: 16 }),
      label("Opis", "", { pos: [0, 24, 0, 80], size: [1, -48, 0, 46], px: 19, role: "muted", wrap: true, valign: "Top", fit: 11 }),
      bar("Pasek", { pos: [0, 24, 1, -18], anchor: [0, 1], size: [1, -48, 0, 10], value: 0, max: 40, role: "success" }),
    ]),
    label("Postep", "", { pos: [0.5, 0, 0, 230], anchor: [0.5, 0], size: [0, 420, 0, 34], px: 22, font: "heading", role: "warn", align: "Center", shadow: true, outline: 0.8, props: { TextColor3: "#ffb52e" } }),
  ]);
}

function target(): GuiDef {
  return makeGui("fsCel", "Cel", theme, [
    box("Pigulka", { pos: [0.5, 0, 0, 540], anchor: [0.5, 0], size: [0, 520, 0, 50], bg: "surface", alpha: "panel", corner: "pill", stroke: ["accent", 1], shadow: 1, blur: true }, [
      icon("Kompas", "target", { pos: [0, 16, 0.5, 0], anchor: [0, 0.5], px: 28, role: "accent" }),
      label("Kierunek", "", { pos: [0, 56, 0, 0], size: [1, -72, 1, 0], px: 22, font: "heading", fit: 12 }),
    ]),
  ]);
}

function cheer(): GuiDef {
  return makeGui("fsBrawo", "Brawo", theme, [
    box("Pigulka", { pos: [0.5, 0, 0, 290], anchor: [0.5, 0], size: [0, 360, 0, 70], bg: "success", corner: "pill", shadow: 2, anim: { show: "Pop" } }, [
      icon("Ptaszek", "check", { pos: [0, 24, 0.5, 0], anchor: [0, 0.5], px: 36, role: "primaryText" }),
      label("Napis", "Świetnie!", { pos: [0, 72, 0, 0], size: [1, -90, 1, 0], px: 34, font: "heading", role: "primaryText", fit: 16 }),
    ]),
  ]);
}

function mission(): GuiDef {
  return makeGui("fsMisja", "Misja", theme, [
    box("Karta", { pos: [0.5, 0, 0, 66], anchor: [0.5, 0], size: [0, 560, 0, 92], bg: "surface", alpha: "panel", corner: "md", stroke: ["accent", 1.1], shadow: 2, blur: true }, [
      icon("FlagaIkona", "flag", { pos: [0, 22, 0, 18], px: 28, role: "accent" }),
      label("Nazwa", "WYŚCIG OBRĘCZY", { pos: [0, 62, 0, 10], size: [1, -80, 0, 38], px: 28, font: "heading", role: "accent", fit: 14 }),
      label("Info", "", { pos: [0, 24, 0, 50], size: [1, -48, 0, 34], px: 22, fit: 12 }),
    ]),
  ]);
}

function buttons(): GuiDef {
  return makeGui("fsPrzyciski", "Przyciski", theme, [
    btn("Menu", "Menu", { pos: [1, -16, 0, 250], anchor: [1, 0], size: [0, 168, 0, 58], variant: "secondary", icon: "menu", px: 22 }),
    btn("Restart", "Na pas", { pos: [1, -16, 0, 318], anchor: [1, 0], size: [0, 168, 0, 58], variant: "secondary", icon: "refresh", px: 22 }),
  ]);
}

function license(): GuiDef {
  return makeGui("fsLicencja", "Licencja", theme, [
    dim(0.62),
    box("Okno", { pos: [0.5, 0, 0.5, -20], anchor: [0.5, 0.5], size: [0, 720, 0, 520], bg: "surface", alpha: "panel", corner: "md", stroke: ["accent", 1.6], shadow: 3, anim: { show: "Pop" } }, [
      box("Odznaka", { pos: [0.5, 0, 0, 28], anchor: [0.5, 0], size: [0, 104, 0, 104], bg: "surface2", corner: "pill", stroke: ["accent", 1.6], shadow: 2 }, [icon("Gwiazda", "star", { pos: [0.5, 0, 0.5, 0], anchor: [0.5, 0.5], px: 62, role: "accent" })]),
      label("Tytul", "LICENCJA PILOTA", { pos: [0.5, 0, 0, 148], anchor: [0.5, 0], size: [1, -60, 0, 60], px: 46, font: "heading", role: "accent", align: "Center", fit: 22 }),
      label("Pilot", "Pilot:", { pos: [0.5, 0, 0, 214], anchor: [0.5, 0], size: [1, -60, 0, 44], px: 34, font: "heading", align: "Center", fit: 16 }),
      label("Wynik", "", { pos: [0.5, 0, 0, 262], anchor: [0.5, 0], size: [1, -60, 0, 32], px: 21, role: "muted", align: "Center", fit: 11 }),
      card("Odblokowane", { pos: [0.5, 0, 0, 308], anchor: [0.5, 0], size: [1, -80, 0, 82] }, [
        caption("Odbl1", "ODBLOKOWANO", { pos: [0, 0, 0, 10], size: [1, 0, 0, 18], px: 14, align: "Center" }),
        label("Odbl2", "Wyścig · Gwiazdy · Wyspa", { pos: [0, 16, 0, 32], size: [1, -32, 0, 38], px: 26, font: "heading", align: "Center", fit: 14 }),
      ]),
      btn("Misje", "Misje", { pos: [0, 40, 1, -32], anchor: [0, 1], size: [0.5, -50, 0, 70], icon: "flag", px: 26 }),
      btn("Dalej", "Lataj dalej", { pos: [0.5, 10, 1, -32], anchor: [0, 1], size: [0.5, -50, 0, 70], variant: "secondary", px: 24 }),
    ]),
  ], { modal: true });
}

function result(): GuiDef {
  return makeGui("fsWynik", "Wynik", theme, [
    dim(0.62),
    box("Okno", { pos: [0.5, 0, 0.5, -20], anchor: [0.5, 0.5], size: [0, 640, 0, 440], bg: "surface", alpha: "panel", corner: "md", stroke: ["primary", 1.4], shadow: 3, anim: { show: "Pop" } }, [
      icon("Flaga", "flag", { pos: [0.5, 0, 0, 28], anchor: [0.5, 0], px: 64, role: "primary" }),
      label("Tytul", "META!", { pos: [0.5, 0, 0, 108], anchor: [0.5, 0], size: [1, -60, 0, 70], px: 56, font: "heading", align: "Center", fit: 24 }),
      label("Linia1", "", { pos: [0.5, 0, 0, 186], anchor: [0.5, 0], size: [1, -60, 0, 44], px: 32, font: "heading", role: "accent", align: "Center", fit: 15 }),
      label("Linia2", "", { pos: [0.5, 0, 0, 234], anchor: [0.5, 0], size: [1, -60, 0, 36], px: 24, role: "muted", align: "Center", fit: 12 }),
      btn("Jeszcze", "Jeszcze raz", { pos: [0, 40, 1, -32], anchor: [0, 1], size: [0.5, -50, 0, 70], icon: "refresh", px: 26 }),
      btn("Menu", "Menu", { pos: [0.5, 10, 1, -32], anchor: [0, 1], size: [0.5, -50, 0, 70], variant: "secondary", icon: "menu", px: 24 }),
    ]),
  ], { modal: true });
}

export const flightSimGuis = (): GuiDef[] => [menu(), lesson(), target(), cheer(), mission(), buttons(), license(), result()];
