// Tor przeszkód: motyw "Komiks" (cartoon) - żółte plansze z grubą czarną obwódką, wesołe i czytelne.
import type { GuiDef } from "../../gui.ts";
import { bar, box, btn, caption, card, chip, dim, gameTheme, icon, iconBtn, label, makeGui } from "./kit.ts";

const theme = gameTheme("cartoon");

function hud(): GuiDef {
  return makeGui("obHud", "HUD", theme, [
    // lewa krawędź pod czatem: postęp toru
    box("Postep", { pos: [1, -16, 0, 246], anchor: [1, 0], size: [0, 300, 0, 132], bg: "surface", corner: "lg", stroke: ["stroke", 1], shadow: 2, pad: 14 }, [
      icon("FlagaIkona", "flag", { pos: [0, 0, 0, 2], px: 34, role: "danger" }),
      label("Etap", "Etap 1/6", { pos: [0, 44, 0, 0], size: [1, -44, 0, 38], px: 30, font: "heading", fit: 16 }),
      label("Nazwa", "Kamienie nad lawą", { pos: [0, 44, 0, 36], size: [1, -44, 0, 26], px: 20, role: "muted", fit: 12 }),
      bar("Pasek", { pos: [0, 0, 0, 74], size: [1, 0, 0, 26], value: 0, max: 5, role: "success" }),
    ]),
    chip("Monety", "coin", "0", { pos: [1, -172, 0, 388], anchor: [1, 0], w: 144, h: 46, role: "warn" }),
    chip("Zebrane", "sparkle", "0/15", { pos: [1, -16, 0, 388], anchor: [1, 0], w: 148, h: 46, role: "accent" }),
    btn("Wroc", "Do punktu", { pos: [1, -90, 0, 440], anchor: [1, 0], size: [0, 226, 0, 60], variant: "secondary", icon: "refresh", px: 24 }),
    iconBtn("Sklep", "cart", { pos: [1, -16, 0, 440], anchor: [1, 0], variant: "danger", px: 68, tip: "Sklep z ulepszeniami" }),
    // środek u góry: czas, rekord, menu
    box("Zegar", { pos: [0.5, 0, 0, 66], anchor: [0.5, 0], size: [0, 400, 0, 64], bg: "surface", corner: "pill", stroke: ["stroke", 1], shadow: 2 }, [
      icon("ZegarIkona", "clock", { pos: [0, 22, 0.5, 0], anchor: [0, 0.5], px: 32, role: "danger" }),
      label("Czas", "0:00.0", { pos: [0, 66, 0, 0], size: [0, 170, 1, 0], px: 36, font: "heading", fit: 20 }),
      box("Kreska", { pos: [0, 244, 0.5, 0], anchor: [0, 0.5], size: [0, 3, 0, 36], bg: "stroke", alpha: 0.35 }),
      icon("RekordIkona", "trophy", { pos: [0, 262, 0.5, 0], anchor: [0, 0.5], px: 28, role: "warn" }),
      label("Rekord", "--", { pos: [0, 298, 0, 0], size: [1, -310, 1, 0], px: 26, font: "heading", role: "muted", fit: 14 }),
    ]),
    iconBtn("Menu", "menu", { pos: [0.5, 224, 0, 66], anchor: [0, 0], variant: "secondary", px: 68, tip: "Menu" }),
  ], { open: true });
}

function menu(): GuiDef {
  const rule = (ic: string, role: string, text: string, x: number) =>
    box("Znak" + ic, { pos: [x, 0, 0, 0], size: [1 / 3, -12, 1, 0], bg: "surface2", corner: "md", stroke: ["stroke", 0.7, 0.7] }, [
      icon("Ikona", ic, { pos: [0.5, 0, 0, 14], anchor: [0.5, 0], px: 34, role }),
      label("Opis", text, { pos: [0, 8, 1, -34], size: [1, -16, 0, 28], px: 20, font: "heading", align: "Center", fit: 12 }),
    ]);
  return makeGui("obMenu", "Menu", theme, [
    dim(0.5),
    box("Okno", { pos: [0.5, 0, 0.5, -20], anchor: [0.5, 0.5], size: [0, 860, 0, 540], bg: "surface", corner: "lg", stroke: ["stroke", 1.2], shadow: 3, anim: { show: "Pop" } }, [
      // żółty nagłówek z nazwą gry
      box("Naglowek", { size: [1, 0, 0, 170], bg: "primary", corner: "lg", gradient: 0.6 }, [
        box("Dol", { pos: [0, 0, 1, -30], size: [1, 0, 0, 30], bg: "primary", gradient: 0.6 }),
        icon("LawaIkona", "fire", { pos: [0, 44, 0.5, -6], anchor: [0, 0.5], px: 64, role: "danger" }),
        icon("FlagaIkona", "flag", { pos: [1, -44, 0.5, -6], anchor: [1, 0.5], px: 64, role: "success" }),
        label("Tytul", "TOR PRZESZKÓD", { pos: [0.5, 0, 0, 22], anchor: [0.5, 0], size: [1, -230, 0, 92], px: 74, font: "heading", role: "primaryText", align: "Center", fit: 32 }),
        label("Opis", "Skacz po platformach nad lawą i dojdź do złotej mety!", { pos: [0.5, 0, 0, 112], anchor: [0.5, 0], size: [1, -150, 0, 36], px: 24, role: "primaryText", align: "Center", fit: 14 }),
      ]),
      box("Zasady", { pos: [0, 40, 0, 194], size: [1, -80, 0, 112] }, [rule("flag", "success", "zielone = zapis", 0), rule("coin", "warn", "monety = sklep", 1 / 3), rule("warning", "danger", "czerwone = uwaga", 2 / 3)]),
      label("Postep", "6 etapów, 15 monet. Dasz radę?", { pos: [0.5, 0, 0, 322], anchor: [0.5, 0], size: [1, -80, 0, 36], px: 26, font: "heading", align: "Center", role: "danger", fit: 14 }),
      btn("Graj", "Graj", { pos: [0, 40, 0, 366], size: [0.6, -50, 0, 80], variant: "success", icon: "play", px: 44, iconLeft: true }),
      btn("OdNowa", "Od nowa", { pos: [0.6, 10, 0, 366], size: [0.4, -50, 0, 80], variant: "secondary", icon: "refresh", px: 28 }),
      box("Rekord", { pos: [0.5, 0, 1, -22], anchor: [0.5, 1], size: [1, -80, 0, 54], bg: "surface2", corner: "pill", stroke: ["stroke", 0.7, 0.6] }, [
        icon("PucharIkona", "trophy", { pos: [0, 22, 0.5, 0], anchor: [0, 0.5], px: 30, role: "warn" }),
        label("Rekordy", "Rekord gry: --", { pos: [0, 64, 0, 0], size: [1, -84, 1, 0], px: 24, font: "heading", fit: 14 }),
      ]),
    ]),
  ], { open: true, modal: true });
}

function shop(): GuiDef {
  const item = (id: string, ic: string, role: string, name: string, desc: string, i: number) =>
    box("Karta" + id, { pos: [i / 3, i === 0 ? 0 : 8, 0, 0], size: [1 / 3, i === 1 ? -16 : -8, 1, 0], bg: "surface2", corner: "lg", stroke: ["stroke", 1, 0.8], shadow: 1 }, [
      box("Miniatura", { pos: [0.5, 0, 0, 16], anchor: [0.5, 0], size: [1, -32, 0, 112], bg: role, corner: "md", stroke: ["stroke", 0.7], gradient: 0.7 }, [icon("Ikona" + id, ic, { pos: [0.5, 0, 0.5, 0], anchor: [0.5, 0.5], px: 68, role: "primaryText" })]),
      label("Nazwa" + id, name, { pos: [0, 16, 0, 140], size: [1, -32, 0, 34], px: 26, font: "heading", align: "Center", fit: 14 }),
      label("Opis" + id, desc, { pos: [0, 16, 0, 174], size: [1, -32, 0, 28], px: 19, role: "muted", align: "Center", fit: 12 }),
      btn("Kup" + id, "0 monet", { pos: [0.5, 0, 1, -16], anchor: [0.5, 1], size: [1, -32, 0, 58], variant: "danger", px: 26 }),
    ]);
  return makeGui("obSklep", "Sklep", theme, [
    dim(0.5),
    box("Okno", { pos: [0.5, 0, 0.5, -20], anchor: [0.5, 0.5], size: [0, 940, 0, 520], bg: "surface", corner: "lg", stroke: ["stroke", 1.2], shadow: 3, anim: { show: "Pop" } }, [
      box("Naglowek", { size: [1, 0, 0, 84], bg: "primary", corner: "lg", gradient: 0.6 }, [
        box("Dol", { pos: [0, 0, 1, -24], size: [1, 0, 0, 24], bg: "primary", gradient: 0.6 }),
        icon("KoszykIkona", "cart", { pos: [0, 28, 0.5, 0], anchor: [0, 0.5], px: 44, role: "primaryText" }),
        label("Tytul", "Sklep ulepszeń", { pos: [0, 84, 0, 0], size: [0.5, 0, 1, 0], px: 42, font: "heading", role: "primaryText", fit: 20 }),
        box("SaldoTlo", { pos: [1, -84, 0.5, 0], anchor: [1, 0.5], size: [0, 190, 0, 52], bg: "surface", corner: "pill", stroke: ["stroke", 0.9] }, [
          icon("MonetaIkona", "coin", { pos: [0, 16, 0.5, 0], anchor: [0, 0.5], px: 30, role: "warn" }),
          label("Saldo", "0", { pos: [0, 56, 0, 0], size: [1, -70, 1, 0], px: 32, font: "heading", fit: 16 }),
        ]),
        iconBtn("Zamknij", "close", { pos: [1, -16, 0.5, 0], anchor: [1, 0.5], variant: "danger", px: 52, action: { type: "close" } }),
      ]),
      box("Lista", { pos: [0, 28, 0, 112], size: [1, -56, 0, 400] }, [
        item("Buty", "bolt", "accent", "Szybkie buty", "biegasz szybciej", 0),
        item("Sprezyny", "arrow-up", "success", "Sprężyste buty", "skaczesz wyżej", 1),
        item("Zloty", "sparkle", "warn", "Złoty strój", "świecisz jak puchar", 2),
      ]),
    ]),
  ], { modal: true });
}

function win(): GuiDef {
  return makeGui("obWin", "Wygrana", theme, [
    dim(0.5),
    box("Okno", { pos: [0.5, 0, 0.5, -20], anchor: [0.5, 0.5], size: [0, 700, 0, 520], bg: "surface", corner: "lg", stroke: ["stroke", 1.2], shadow: 3, anim: { show: "Pop" } }, [
      box("Naglowek", { size: [1, 0, 0, 190], bg: "primary", corner: "lg", gradient: 0.6 }, [
        box("Dol", { pos: [0, 0, 1, -30], size: [1, 0, 0, 30], bg: "primary", gradient: 0.6 }),
        icon("Puchar", "trophy", { pos: [0.5, 0, 0, 14], anchor: [0.5, 0], px: 84, role: "primaryText", props: { Rotation: 0 } }),
        label("Tytul", "META!", { pos: [0.5, 0, 0, 98], anchor: [0.5, 0], size: [1, -80, 0, 76], px: 64, font: "heading", role: "primaryText", align: "Center", fit: 28 }),
      ]),
      label("Podtytul", "Ukończyłeś Tor przeszkód!", { pos: [0.5, 0, 0, 212], anchor: [0.5, 0], size: [1, -60, 0, 40], px: 30, font: "heading", align: "Center", fit: 16 }),
      card("Wyniki", { pos: [0.5, 0, 0, 262], anchor: [0.5, 0], size: [1, -80, 0, 112], bg: "surface2" }, [
        label("Wynik", "Czas: 0:00.0", { pos: [0, 16, 0, 12], size: [1, -32, 0, 44], px: 34, font: "heading", align: "Center", fit: 18 }),
        label("Nowy", "", { pos: [0, 16, 0, 60], size: [1, -32, 0, 36], px: 24, role: "danger", align: "Center", fit: 14 }),
      ]),
      btn("Jeszcze", "Jeszcze raz", { pos: [0, 40, 1, -40], anchor: [0, 1], size: [0.55, -50, 0, 78], variant: "success", icon: "refresh", px: 32 }),
      btn("Zostan", "Zostań", { pos: [0.55, 10, 1, -40], anchor: [0, 1], size: [0.45, -50, 0, 78], variant: "secondary", px: 26, action: { type: "close" } }),
    ]),
  ], { modal: true });
}

export const obbyGuis = (): GuiDef[] => [hud(), menu(), shop(), win()];
