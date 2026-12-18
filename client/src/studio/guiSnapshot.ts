// Zrzut GUI do obrazka: ten sam rysownik co w grze (GuiTreeView) w ukrytym kontenerze, potem DOM -> SVG (foreignObject) -> PNG.
// Dzięki temu asystent AI widzi dokładnie to, co gracz, i może poprawiać układ.
import type { GuiDef } from "../../../shared/gui.ts";
import { applyStyles } from "../../../shared/guiStyle.ts";
import { GuiTreeView } from "../ui/guiTreeView.ts";
import { guiScale } from "../ui/guiOverlay.ts";
import { h } from "../ui/dom.ts";

export const DEVICES = { phone: [844, 390], tablet: [1024, 768], desktop: [1280, 720] } as const;
export type Backdrop = "game" | "dark" | "light";

const BACKDROP: Record<Backdrop, string> = {
  game: "linear-gradient(180deg,#7fc4ff 0%,#cfeaff 52%,#78c25a 53%,#4a9a3a 100%)",
  dark: "linear-gradient(160deg,#10131c,#262b3a)",
  light: "linear-gradient(160deg,#f4f6fb,#dfe6f3)",
};

/** pliki CSS gry są potrzebne tylko do ramki fokusu; wszystko inne jest w stylach elementów */
export async function renderGuiPng(def: GuiDef, width: number, height: number, backdrop: Backdrop = "game"): Promise<{ image: string; width: number; height: number }> {
  const stage = h("div", { class: "gui-tree gui-snapshot" });
  stage.style.cssText = `position:fixed;left:-20000px;top:0;width:${width}px;height:${height}px;overflow:hidden;background:${BACKDROP[backdrop]};isolation:isolate`;
  document.body.append(stage);
  const layer = h("div", { class: "gui-tree" });
  layer.style.cssText = "position:absolute;inset:0;overflow:hidden";
  stage.append(layer);
  try {
    const view = new GuiTreeView(layer, {}, { still: true });
    view.render(applyStyles(def.tree ?? [], def.styles), width, height, def.design ? guiScale(width, height) : 1);
    // fonty i dwie klatki, ale z limitem czasu (karta w tle nie dostaje requestAnimationFrame)
    const wait = (p: Promise<unknown>, ms: number) => Promise.race([p, new Promise((r) => setTimeout(r, ms))]);
    await wait(document.fonts?.ready ?? Promise.resolve(), 1500);
    view.refresh();
    await wait(new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))), 150);
    const xml = new XMLSerializer().serializeToString(stage);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject x="0" y="0" width="${width}" height="${height}">${xml.replace(/left:\s*-20000px/, "left:0")}</foreignObject></svg>`;
    const img = new Image();
    img.decoding = "sync";
    const loaded = new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error("render failed"));
    });
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    await loaded;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    let out = canvas.toDataURL("image/png");
    if (out.length > 1_300_000) out = canvas.toDataURL("image/jpeg", 0.85);
    return { image: out, width, height };
  } finally {
    stage.remove();
  }
}
