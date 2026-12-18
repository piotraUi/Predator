// Arena: GUI w stylu "Pergamin" (motyw fantasy): czerwony sztandar z czasem, pergaminowe tabliczki ze statystykami,
// menu w dwóch kolumnach (zasady i wyniki gracza) oraz tabela wyników rundy z podium.
import type { GuiDef } from "../../gui.ts";
import { badge, box, btn, caption, card, dim, divider, gameTheme, icon, iconBtn, label, makeGui } from "./kit.ts";

const theme = gameTheme("fantasy");

/** jeden wiersz statystyki: ikona, wartość (napis ustawia skrypt) i podpis */
const stat = (name: string, ic: string, role: string, text: string, cap: string, y: number) =>
  box(name + "Wiersz", { pos: [0, 0, 0, y], size: [1, 0, 0, 46] }, [
    box(name + "Znak", { pos: [0, 0, 0.5, 0], anchor: [0, 0.5], size: [0, 40, 0, 40], bg: role, corner: "pill", stroke: ["stroke", 0.7] }, [icon(name + "Ikona", ic, { pos: [0.5, 0, 0.5, 0], anchor: [0.5, 0.5], px: 24, role: "primaryText" })]),
    label(name, text, { pos: [0, 52, 0, 0], size: [0, 62, 1, 0], px: 32, font: "heading", fit: 18 }),
    caption(name + "Podpis", cap, { pos: [0, 114, 0, 0], size: [1, -114, 1, 0], px: 15 }),
  ]);

function hud(): GuiDef {
  return makeGui("arHud", "HUD", theme, [
    // sztandar z czasem rundy i liderem - środek u góry, pod paskiem gry
    box("Sztandar", { pos: [0.5, 0, 0, 66], anchor: [0.5, 0], size: [0, 360, 0, 92], bg: "primary", corner: "md", stroke: ["accent", 1.2], shadow: 2, gradient: 1 }, [
      icon("ZegarIkona", "clock", { pos: [0, 22, 0, 30], px: 36, role: "accent" }),
      label("Czas", "3:00", { pos: [0, 70, 0, 8], size: [1, -90, 0, 58], px: 48, font: "heading", role: "primaryText", fit: 22, align: "Center", shadow: true }),
      box("Pas", { pos: [0.5, 0, 1, -34], anchor: [0.5, 0], size: [1, -36, 0, 2], bg: "accent", alpha: 0.5 }),
      icon("KoronaIkona", "crown", { pos: [0, 22, 1, -30], px: 22, role: "accent" }),
      label("Lider", "Lider: -", { pos: [0, 54, 1, -34], size: [1, -70, 0, 30], px: 20, font: "heading", role: "accent", fit: 12 }),
    ]),
    label("Feed", "", { pos: [0.5, 0, 0, 170], anchor: [0.5, 0], size: [0, 760, 0, 40], px: 26, font: "heading", align: "Center", shadow: true, outline: 0.9, role: "primaryText", props: { TextColor3: "#ffffff" } }),
    // tabliczka ze statystykami pod czatem
    box("Tabliczka", { pos: [1, -16, 0, 246], anchor: [1, 0], size: [0, 252, 0, 250], bg: "surface", corner: "md", stroke: ["stroke", 1.2], shadow: 2, gradient: 1, pad: 14 }, [
      caption("Naglowek", "TWOJA WALKA", { size: [1, 0, 0, 22], px: 16, align: "Left" }),
      box("Wiersze", { pos: [0, 0, 0, 26], size: [1, 0, 0, 140] }, [stat("Kille", "sword", "danger", "0", "pokonania", 0), stat("Smierci", "skull", "muted", "0", "porażki", 46), stat("Seria", "fire", "warn", "0", "seria", 92)]),
      btn("Staty", "Statystyki", { pos: [0, 0, 1, 0], anchor: [0, 1], size: [1, 0, 0, 56], variant: "secondary", icon: "trophy", px: 22 }),
    ]),
  ], { open: true });
}

function menu(): GuiDef {
  const rule = (ic: string, role: string, title: string, desc: string, y: number) =>
    box("Zasada" + ic, { pos: [0, 0, 0, y], size: [1, 0, 0, 74] }, [
      box("Znak", { pos: [0, 0, 0.5, 0], anchor: [0, 0.5], size: [0, 56, 0, 56], bg: role, corner: "md", stroke: ["stroke", 0.8] }, [icon("Ikona", ic, { pos: [0.5, 0, 0.5, 0], anchor: [0.5, 0.5], px: 32, role: "primaryText" })]),
      label("Tytul", title, { pos: [0, 72, 0, 4], size: [1, -72, 0, 30], px: 24, font: "heading" }),
      label("Opis", desc, { pos: [0, 72, 0, 36], size: [1, -72, 0, 30], px: 19, role: "muted", fit: 12 }),
    ]);
  return makeGui("arMenu", "Menu", theme, [
    dim(0.55),
    box("Okno", { pos: [0.5, 0, 0.5, 0], anchor: [0.5, 0.5], size: [0, 980, 0, 520], bg: "surface", corner: "lg", stroke: ["stroke", 1.6], shadow: 3, gradient: 1, anim: { show: "Pop" } }, [
      // lewa kolumna: sztandar z nazwą gry i przycisk walki
      box("Sztandar", { pos: [0, 24, 0, -26], size: [0, 400, 0, 150], bg: "primary", corner: "md", stroke: ["accent", 1.4], shadow: 2, gradient: 1 }, [
        icon("Miecze", "sword", { pos: [0.5, 0, 0, 22], anchor: [0.5, 0], px: 42, role: "accent" }),
        label("Tytul", "ARENA", { pos: [0, 0, 0, 62], size: [1, 0, 0, 80], px: 74, font: "heading", role: "primaryText", align: "Center", fit: 30, shadow: true }),
      ]),
      label("Opis", "Walcz w koloseum! Runda trwa 3 minuty.", { pos: [0, 24, 0, 144], size: [0, 400, 0, 60], px: 26, font: "heading", wrap: true, role: "primary" }),
      btn("Walcz", "Walcz!", { pos: [0, 24, 1, -30], anchor: [0, 1], size: [0, 400, 0, 80], px: 38, icon: "play" }),
      // prawa kolumna: zasady i wyniki gracza
      box("Prawa", { pos: [0, 452, 0, 28], size: [1, -480, 1, -56] }, [
        caption("ZasadyNaglowek", "ZASADY", { size: [1, 0, 0, 22] }),
        box("Zasady", { pos: [0, 0, 0, 28], size: [1, 0, 0, 230] }, [
          box("Lista", { size: [1, 0, 1, 0] }, [
            { ...rule("sword", "danger", "Miecz i pistolet", "masz je od startu (klawisze 1 i 2)", 0) },
            { ...rule("gem", "warn", "Złote pola", "karabin, młot, apteczka i kawa", 78) },
            { ...rule("crown", "primary", "Najwięcej pokonań", "wygrywa rundę", 156) },
          ]),
        ]),
        card("Wyniki", { pos: [0, 0, 1, 0], anchor: [0, 1], size: [1, 0, 0, 150], bg: "surface2" }, [
          caption("WynikiNaglowek", "TWOJE WYNIKI", { pos: [0, 18, 0, 12], size: [1, -36, 0, 20] }),
          ...(["Wygrane|trophy|warn", "Pokonania|sword|danger", "NajSeria|fire|warn"] as const).map((s, i) => {
            const [n, ic, role] = s.split("|");
            return box("Kol" + n, { pos: [i / 3, i === 0 ? 18 : 6, 0, 42], size: [1 / 3, i === 1 ? -12 : -18, 0, 92] }, [
              icon("Ikona", ic, { pos: [0, 0, 0, 0], px: 30, role }),
              label(n, "0", { pos: [0, 40, 0, -2], size: [1, -40, 0, 42], px: 36, font: "heading", fit: 16 }),
              caption("Podpis", n === "NajSeria" ? "najdłuższa seria" : n === "Wygrane" ? "wygrane rundy" : "pokonania razem", { pos: [0, 0, 0, 48], size: [1, 0, 0, 36], px: 16, wrap: true }),
            ]);
          }),
        ]),
      ]),
      iconBtn("Zamknij", "close", { pos: [1, -16, 0, 16], anchor: [1, 0], variant: "danger", px: 48, action: { type: "close" } }),
    ]),
  ], { open: true, modal: true });
}

function result(): GuiDef {
  const place = (i: number, medal: string, y: number) =>
    box("Podium" + i, { pos: [0, 0, 0, y], size: [1, 0, 0, 60], bg: "surface2", corner: "md", stroke: ["stroke", 0.7, 0.6] }, [
      icon("Medal", "trophy", { pos: [0, 16, 0.5, 0], anchor: [0, 0.5], px: 34, color: medal }),
      label("Miejsce" + i, "-", { pos: [0, 66, 0, 0], size: [1, -80, 1, 0], px: 28, font: "heading", fit: 14, truncate: false }),
    ]);
  return makeGui("arWynik", "Wynik", theme, [
    dim(0.5),
    box("Okno", { pos: [0.5, 0, 0.5, -20], anchor: [0.5, 0.5], size: [0, 640, 0, 560], bg: "surface", corner: "lg", stroke: ["stroke", 1.6], shadow: 3, gradient: 1, anim: { show: "Pop" } }, [
      box("Sztandar", { pos: [0.5, 0, 0, -28], anchor: [0.5, 0], size: [0, 400, 0, 72], bg: "primary", corner: "md", stroke: ["accent", 1.4], shadow: 2, gradient: 1 }, [
        label("Tytul", "Koniec rundy", { size: [1, 0, 1, 0], px: 40, font: "heading", role: "primaryText", align: "Center", fit: 20, shadow: true }),
      ]),
      icon("Korona", "crown", { pos: [0.5, -150, 0, 78], anchor: [0.5, 0], px: 44, role: "warn" }),
      label("Zwyciezca", "", { pos: [0.5, 14, 0, 76], anchor: [0.5, 0], size: [0, 400, 0, 52], px: 34, font: "heading", role: "primary", align: "Center", fit: 16 }),
      box("Tabela", { pos: [0.5, 0, 0, 148], anchor: [0.5, 0], size: [1, -80, 0, 196] }, [place(1, "#f2b500", 0), place(2, "#b8bcc6", 68), place(3, "#c97a3a", 136)]),
      label("Twoje", "", { pos: [0.5, 0, 0, 356], anchor: [0.5, 0], size: [1, -80, 0, 34], px: 24, role: "muted", align: "Center", fit: 14 }),
      btn("Ok", "Dalej", { pos: [0.5, 0, 1, -32], anchor: [0.5, 1], size: [0, 280, 0, 72], px: 32 }),
    ]),
  ]);
}

export const arenaGuis = (): GuiDef[] => [hud(), menu(), result()];
void badge;
void divider;
