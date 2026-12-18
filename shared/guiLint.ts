// Kontrola układu GUI bez rysowania: wylicza pudełka tak jak gra i szuka typowych błędów (poza ekranem, napis większy niż pole,
// za małe przyciski na telefonie, nachodzące przyciski, miejsce zajęte przez interfejs Predatora). Używa AI po zapisie GUI.
import { isButton, layoutTree, num, type Box, type GuiNode } from "./guiTree.ts";
import { fontOf } from "./guiFonts.ts";
import { plainRich } from "./guiRich.ts";

export interface LintOptions {
  width: number;
  height: number;
  /** skala pikseli (GuiDef.design) */
  k?: number;
  /** okno przyciemniające (modal) może zasłaniać górny pasek */
  modal?: boolean;
}

export interface LintIssue {
  name: string;
  problem: string;
}

/** przybliżona szerokość tekstu w pikselach (bez przeglądarki) */
export function textWidth(text: string, size: number, font: unknown): number {
  const f = fontOf(font);
  const factor = /Pixel|Code/.test(String(font)) ? 0.62 : f.weight >= 700 ? 0.56 : 0.5;
  return [...text].length * size * (factor + (f.spacing ?? 0)) * (f.upper ? 1.22 : 1);
}

export function lintGui(nodes: GuiNode[], o: LintOptions): LintIssue[] {
  const k = o.k ?? 1;
  const issues: LintIssue[] = [];
  const add = (name: string, problem: string) => issues.length < 30 && !issues.some((i) => i.name === name && i.problem === problem) && issues.push({ name, problem });
  const phone = o.width < 900;
  const measure = (n: GuiNode, maxWidth: number): [number, number] => {
    const size = num(n.props.TextSize, 14) * k;
    const text = n.props.RichText === true ? plainRich(String(n.props.Text ?? "")) : String(n.props.Text ?? "");
    const w = Math.max(0, ...text.split("\n").map((l) => textWidth(l, size, n.props.Font)));
    if (!Number.isFinite(maxWidth) || w <= maxWidth) return [w, size * 1.1 * text.split("\n").length];
    const lines = text.split("\n").reduce((a, l) => a + Math.max(1, Math.ceil(textWidth(l, size, n.props.Font) / Math.max(1, maxWidth))), 0);
    return [maxWidth, size * 1.1 * lines];
  };
  const roots = layoutTree(nodes, o.width, o.height, { k, measure });
  const walk = (list: Box[], ox: number, oy: number, clipped: boolean) => {
    const interactive: { box: Box; x: number; y: number }[] = [];
    for (const b of list) {
      if (!b.visible) continue;
      const x = ox + b.x, y = oy + b.y;
      const n = b.node;
      const name = n.name;
      const full = b.w >= o.width * 0.97 && b.h >= o.height * 0.97;
      if (!clipped && !full && b.w > 0 && b.h > 0) {
        if (x < -2 || y < -2 || x + b.w > o.width + 2 || y + b.h > o.height + 2) add(name, `sticks out of the ${o.width}x${o.height} screen (x ${Math.round(x)}..${Math.round(x + b.w)}, y ${Math.round(y)}..${Math.round(y + b.h)})`);
      }
      if (isButton(n.cls) && n.props.Interactable !== false) {
        interactive.push({ box: b, x, y });
        if (phone && Math.min(b.w, b.h) < 36 && b.w > 0) add(name, `button ${Math.round(b.w)}x${Math.round(b.h)} px is too small to tap on a phone (min 44)`);
      }
      if ((n.cls === "TextLabel" || n.cls === "TextButton") && n.props.Text && n.props.TextScaled !== true && n.props.TextTruncate !== "AtEnd") {
        const size = num(n.props.TextSize, 14) * k;
        const text = n.props.RichText === true ? plainRich(String(n.props.Text)) : String(n.props.Text);
        if (size < 12 && !n.props.MinTextPx) add(name, `text ${Math.round(size)} px is hard to read (use 14+)`);
        const pad = b.mods.UIPadding?.props ?? {};
        const side = (d: unknown, base: number) => num((d as { Scale?: number } | undefined)?.Scale) * base + num((d as { Offset?: number } | undefined)?.Offset) * k;
        const avail = b.w - side(pad.PaddingLeft, b.w) - side(pad.PaddingRight, b.w);
        if (n.props.TextWrapped === true) {
          const [, th] = measure(n, avail);
          if (th > b.h - side(pad.PaddingTop, b.h) - side(pad.PaddingBottom, b.h) + 2 && n.props.AutomaticSize === undefined) add(name, `wrapped text needs about ${Math.round(th)} px height but the box is ${Math.round(b.h)} px`);
        } else if (n.props.AutomaticSize === undefined || n.props.AutomaticSize === "None") {
          const tw = Math.max(0, ...text.split("\n").map((l) => textWidth(l, size, n.props.Font)));
          if (tw > avail + 4 && b.w > 0) add(name, `text is about ${Math.round(tw)} px wide but the box is ${Math.round(avail)} px (shorten it, lower TextSize, use TextScaled or TextWrapped)`);
        }
      }
      if (!o.modal && !full && y + b.h < 52 * Math.max(1, k) && (isButton(n.cls) || n.cls === "TextLabel") && b.h > 0 && !b.node.parent) add(name, "sits in the top 52 px where Predator's own top bar is drawn (move it below y 56)");
      walk(b.children, x - (n.cls === "ScrollingFrame" ? 0 : 0), y, clipped || n.props.ClipsDescendants === true || n.cls === "ScrollingFrame" || n.cls === "CanvasGroup");
    }
    for (let i = 0; i < interactive.length; i++)
      for (let j = i + 1; j < interactive.length; j++) {
        const a = interactive[i], c = interactive[j];
        const ox2 = Math.min(a.x + a.box.w, c.x + c.box.w) - Math.max(a.x, c.x);
        const oy2 = Math.min(a.y + a.box.h, c.y + c.box.h) - Math.max(a.y, c.y);
        if (ox2 <= 0 || oy2 <= 0) continue;
        const small = Math.min(a.box.w * a.box.h, c.box.w * c.box.h);
        if ((ox2 * oy2) / Math.max(1, small) > 0.3) add(a.box.node.name, `overlaps button "${c.box.node.name}"`);
      }
  };
  walk(roots, 0, 0, false);
  return issues;
}

/** sprawdza GUI na telefonie i komputerze; wynik = krótka lista uwag dla modelu */
export function lintAll(nodes: GuiNode[], opts: { design?: boolean; modal?: boolean }): string[] {
  const out: string[] = [];
  for (const [label, w, h] of [["phone 844x390", 844, 390], ["desktop 1280x720", 1280, 720]] as const) {
    const k = opts.design ? Math.max(0.2, Math.min(w / 1280, h / 720)) : 1;
    for (const i of lintGui(nodes, { width: w, height: h, k, modal: opts.modal })) out.push(`${label}: "${i.name}" ${i.problem}`);
  }
  return out.slice(0, 20);
}
