// Narzędzie dla twórców gier wbudowanych: pokazuje GUI (GuiDef[]) tak, jak rysuje je gra, razem z ramkami stref,
// które zajmuje interfejs samego Predatora. Używane przez scripts/gui-preview.mjs (zrzuty ekranu w Edge).
// Otwórz: npm run dev -w client, potem /gui-preview.html (JSON z GUI wstawia się wywołaniem window.previewGuis(...)).
import { GuiOverlay } from "./ui/guiOverlay.ts";
import type { GuiDef } from "../../shared/gui.ts";

declare global {
  interface Window {
    previewGuis: (guis: GuiDef[], open: string[], opts?: { zones?: boolean; backdrop?: string; text?: Record<string, string>; where?: string }) => Promise<number>;
  }
}

const ZONES: [string, string, string, string, string, boolean][] = [
  // nazwa, left, top, width, height, tylko telefon
  ["pasek gry", "0", "0", "100%", "56px", false],
  ["czat (log do 285 px)", "0", "8%", "34%", "32%", false],
  ["ranking", "78%", "8%", "22%", "24%", false],
  ["narzędzia i życie", "25%", "84%", "50%", "16%", false],
  ["joystick", "0", "65%", "25%", "35%", true],
  ["skok", "80%", "70%", "20%", "30%", true],
];

window.previewGuis = async (guis, open, opts = {}) => {
  const stage = document.getElementById("stage")!;
  stage.className = opts.backdrop ?? "sky";
  stage.innerHTML = "";
  const layer = document.createElement("div");
  layer.style.cssText = "position:absolute;inset:0";
  stage.append(layer);
  const clicks: string[] = [];
  const overlay = new GuiOverlay(layer, guis, (g, e) => clicks.push(g + "/" + e));
  overlay.setWhere(opts.where ?? "");
  const ids = guis.filter((g) => open.includes(g.name) || open.includes(g.id)).map((g) => g.id);
  const text: Record<string, string> = {};
  overlay.setState({ open: ids, text });
  if (opts.zones) {
    const phone = innerWidth < 900;
    for (const [name, l, t, w, h, onlyPhone] of ZONES) {
      if (onlyPhone && !phone) continue;
      const z = document.createElement("div");
      z.className = "zone";
      z.textContent = name;
      z.style.cssText = `left:${l};top:${t};width:${w};height:${h}`;
      stage.append(z);
    }
  }
  try {
    await document.fonts?.ready;
  } catch {}
  await new Promise((r) => setTimeout(r, 700));
  return ids.length;
};
(window as unknown as { previewReady: boolean }).previewReady = true;
