// Mukbang: różowy, wesoły motyw "candy". HUD: pasek stanu u góry (monety, brzuszek, zjedzone) + wyzwanie, przyciski przy prawej krawędzi.
// Menu restauracji: siatka kart z daniami (emoji dań to grafika gry), quiz szefa kuchni.
import type { GuiDef } from "../../gui.ts";
import { bar, box, btn, caption, chip, dim, gameTheme, icon, iconBtn, label, makeGui } from "./kit.ts";

const theme = gameTheme("candy", { primary: "#ff4f9a", accent: "#7c4dff", warn: "#ffb020", success: "#00a884", text: "#5a1a44", muted: "#a0527f", stroke: "#ffb3da" });

export interface DishInfo { id: string; name: string; emoji: string; price: number; bites: number; drink?: boolean }

function hud(): GuiDef {
  return makeGui("mhHud", "HUD", theme, [
    // pasek stanu u góry na środku
    box("Stan", { pos: [0.5, 0, 0, 66], anchor: [0.5, 0], size: [0, 660, 0, 66], bg: "surface", alpha: "panel", corner: "pill", stroke: ["stroke", 1], shadow: 2, blur: true }, [
      icon("MonetaIkona", "coin", { pos: [0, 20, 0.5, 0], anchor: [0, 0.5], px: 34, role: "warn" }),
      label("Monety", "30 monet", { pos: [0, 62, 0, 0], size: [0, 150, 1, 0], px: 26, font: "heading", fit: 14 }),
      box("Kreska1", { pos: [0, 224, 0.5, 0], anchor: [0, 0.5], size: [0, 2, 0, 34], bg: "stroke", alpha: 0.4 }),
      caption("BrzuchNapis", "BRZUSZEK", { pos: [0, 244, 0, 10], size: [0, 120, 0, 16], px: 13 }),
      label("Brzuch", "Głodny", { pos: [0, 244, 0, 24], size: [0, 120, 0, 28], px: 20, font: "heading", fit: 11 }),
      bar("BrzuchPasek", { pos: [0, 372, 0.5, 0], anchor: [0, 0.5], size: [0, 120, 0, 18], value: 0, max: 100, role: "success" }),
      box("Kreska2", { pos: [0, 512, 0.5, 0], anchor: [0, 0.5], size: [0, 2, 0, 34], bg: "stroke", alpha: 0.4 }),
      icon("TalerzIkona", "food", { pos: [0, 530, 0.5, 0], anchor: [0, 0.5], px: 30, role: "primary" }),
      label("Zjedzone", "0", { pos: [0, 568, 0, 0], size: [1, -580, 1, 0], px: 28, font: "heading", fit: 14 }),
    ]),
    box("WyzwaniePigulka", { pos: [0.5, 0, 0, 142], anchor: [0.5, 0], size: [0, 470, 0, 44], bg: "accent", corner: "pill", shadow: 1 }, [
      icon("CelIkona", "target", { pos: [0, 16, 0.5, 0], anchor: [0, 0.5], px: 26, role: "primaryText" }),
      label("Wyzwanie", "Weź wyzwanie!", { pos: [0, 52, 0, 0], size: [1, -68, 1, 0], px: 21, font: "heading", role: "primaryText", fit: 11 }),
    ]),
    // przyciski przy prawej krawędzi, pod rankingiem
    btn("Menu", "Menu", { pos: [1, -16, 0, 252], anchor: [1, 0], size: [0, 188, 0, 56], icon: "food", px: 22 }),
    btn("WyzBtn", "Wyzwanie", { pos: [1, -16, 0, 316], anchor: [1, 0], size: [0, 188, 0, 56], variant: "accent", icon: "target", px: 20 }),
    btn("QuizBtn", "Quiz", { pos: [1, -16, 0, 380], anchor: [1, 0], size: [0, 188, 0, 56], variant: "success", icon: "question", px: 22 }),
  ], { open: true });
}

function menu(dishes: DishInfo[]): GuiDef {
  const cards = dishes.map((d, i) => {
    const col = i % 4, row = Math.floor(i / 4);
    const unit = d.drink ? "łyki" : d.bites < 5 ? "gryzy" : "gryzów";
    return btn("D_" + d.id, "", { pos: [0, 24 + col * 236, 0, 100 + row * 104], size: [0, 224, 0, 100], variant: "secondary", px: 20 }, [
      label("Emoji", d.emoji, { pos: [0, 12, 0, 0], size: [0, 66, 1, 0], px: 48, align: "Center" }),
      label("Nazwa", d.name, { pos: [0, 82, 0, 14], size: [1, -90, 0, 34], px: 24, font: "heading", fit: 13 }),
      icon("Moneta", "coin", { pos: [0, 82, 0, 58], px: 22, role: "warn" }),
      label("Cena", `${d.price} · ${d.bites} ${unit}`, { pos: [0, 108, 0, 54], size: [1, -112, 0, 30], px: 17, role: "muted", fit: 10 }),
    ]);
  });
  return makeGui("mhMenu", "Menu", theme, [
    dim(0.5),
    box("Okno", { pos: [0.5, 0, 0.5, -20], anchor: [0.5, 0.5], size: [0, 988, 0, 536], bg: "surface", corner: "lg", stroke: ["stroke", 1.6], shadow: 3, anim: { show: "Pop" } }, [
      box("Naglowek", { size: [1, 0, 0, 84], bg: "primary", corner: "lg", gradient: 0.5 }, [
        box("Dol", { pos: [0, 0, 1, -24], size: [1, 0, 0, 24], bg: "primary", gradient: 0.5 }),
        icon("TalerzIkona", "food", { pos: [0, 28, 0.5, 0], anchor: [0, 0.5], px: 42, role: "primaryText" }),
        label("Tytul", "Menu restauracji Mukbang", { pos: [0, 84, 0, 8], size: [1, -170, 0, 40], px: 36, font: "heading", role: "primaryText", fit: 18 }),
        label("Info", "Kliknij danie - kucharz je przygotuje, a odbierzesz je na tacce przy ladzie", { pos: [0, 84, 0, 48], size: [1, -170, 0, 28], px: 18, role: "primaryText", fit: 10 }),
        iconBtn("Zamknij", "close", { pos: [1, -18, 0.5, 0], anchor: [1, 0.5], variant: "danger", px: 52, action: { type: "close" } }),
      ]),
      ...cards,
    ]),
  ], { modal: true });
}

function quiz(): GuiDef {
  return makeGui("mqQuiz", "Quiz", theme, [
    dim(0.5),
    box("Okno", { pos: [0.5, 0, 0.5, -20], anchor: [0.5, 0.5], size: [0, 760, 0, 540], bg: "surface", corner: "lg", stroke: ["warn", 1.6], shadow: 3, anim: { show: "Pop" } }, [
      box("Naglowek", { size: [1, 0, 0, 80], bg: "warn", corner: "lg", gradient: 0.5 }, [
        box("Dol", { pos: [0, 0, 1, -24], size: [1, 0, 0, 24], bg: "warn", gradient: 0.5 }),
        icon("PytanieIkona", "question", { pos: [0, 28, 0.5, 0], anchor: [0, 0.5], px: 42, role: "primaryText" }),
        label("Tytul", "Quiz Szefa Kuchni", { pos: [0, 84, 0, 0], size: [1, -170, 1, 0], px: 38, font: "heading", role: "primaryText", fit: 18 }),
        iconBtn("Zamknij", "close", { pos: [1, -16, 0.5, 0], anchor: [1, 0.5], variant: "danger", px: 50, action: { type: "close" } }),
      ]),
      label("Pytanie", "...", { pos: [0.5, 0, 0, 104], anchor: [0.5, 0], size: [1, -80, 0, 100], px: 34, font: "heading", align: "Center", wrap: true, fit: 16 }),
      ...[1, 2, 3].map((i) => btn("A" + i, "...", { pos: [0.5, 0, 0, 220 + (i - 1) * 80], anchor: [0.5, 0], size: [1, -120, 0, 68], variant: i === 1 ? "primary" : i === 2 ? "accent" : "success", px: 28 })),
      label("Wynik", "", { pos: [0.5, 0, 1, -18], anchor: [0.5, 1], size: [1, -80, 0, 44], px: 24, font: "heading", role: "primary", align: "Center", fit: 12 }),
    ]),
  ], { modal: true });
}

export const mukbangGuis = (dishes: DishInfo[]): GuiDef[] => [hud(), menu(dishes), quiz()];
void chip;
