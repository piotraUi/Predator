// Migracja starego, prostego GUI (elementy w procentach ekranu) do drzewa jak w Robloxie.
// Nazwy i id elementów zostają, więc skrypty (setGuiText, onGuiClick, StarterGui.Menu.Graj) działają tak samo.
// Wygląd i układ są zachowane: rozmiary w pikselach wzorca 1280x720 (GuiDef.design = true skaluje je z ekranem).
import type { GuiEl, GuiDef } from "./gui.ts";
import type { GuiNode } from "./guiTree.ts";
import type { LuaValue } from "./scripting/lua.ts";

const FONT: Record<string, string> = { cartoon: "Cartoon", fantasy: "Fantasy", impact: "Arcade", mono: "Code" };
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hex = (v: number[]) => "#" + v.map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, "0")).join("");
const luminance = (h: string) => {
  const [r, g, b] = rgb(h);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
};

/** pozycja i rozmiar w jednej osi - tak jak rysował je stary widok (tło na cały ekran, przy krawędzi albo na środku) */
function axis(pos: number, size: number, px: number): { pos: { Scale: number; Offset: number }; size: { Scale: number; Offset: number }; anchor: number } {
  if (size >= 95) return { pos: { Scale: pos / 100, Offset: 0 }, size: { Scale: size / 100, Offset: 0 }, anchor: 0 };
  const real = size * px;
  if (pos <= 2) return { pos: { Scale: pos / 100, Offset: 0 }, size: { Scale: 0, Offset: real }, anchor: 0 };
  if (pos + size >= 98) return { pos: { Scale: (pos + size) / 100, Offset: 0 }, size: { Scale: 0, Offset: real }, anchor: 1 };
  return { pos: { Scale: (pos + size / 2) / 100, Offset: 0 }, size: { Scale: 0, Offset: real }, anchor: 0.5 };
}

export function elementToNodes(e: GuiEl): GuiNode[] {
  const x = axis(e.x, e.w, 12.8);
  const y = axis(e.y, e.h, 7.2);
  const hasImage = !!e.image;
  const cls = e.type === "button" ? (hasImage ? "ImageButton" : "TextButton") : e.type === "text" ? "TextLabel" : e.type === "image" ? "ImageLabel" : "Frame";
  const isText = e.type === "text" || e.type === "button";
  const props: Record<string, LuaValue> = {
    Position: { X: x.pos, Y: y.pos },
    Size: { X: x.size, Y: y.size },
    AnchorPoint: { X: x.anchor, Y: y.anchor },
    BorderSizePixel: 0,
  };
  const base = e.bg ?? (e.type === "button" && !hasImage ? "#3a86ff" : undefined);
  const alpha = e.bgOpacity ?? 1;
  if (base) {
    props.BackgroundColor3 = base;
    props.BackgroundTransparency = 1 - alpha;
  } else props.BackgroundTransparency = 1;
  const out: GuiNode[] = [{ id: e.id, cls, name: e.name, props }];
  const kid = (c: string, name: string, p: Record<string, LuaValue>) => out.push({ id: `${e.id}.${name}`, cls: c, name, parent: e.id, props: p });

  if (e.bg && e.bg2) {
    // gradient mnoży kolor tła: bazą jest jaśniejszy z dwóch kolorów, a stopnie to ich stosunek do bazy
    const a = rgb(e.bg), b = rgb(e.bg2);
    const top = a.map((v, i) => Math.max(v, b[i]));
    props.BackgroundColor3 = hex(top);
    const ratio = (c: number[]) => hex(c.map((v, i) => (top[i] ? (v / top[i]) * 255 : 255)));
    kid("UIGradient", "Gradient", { Color: [{ t: 0, c: ratio(a) }, { t: 1, c: ratio(b) }], Rotation: 90 });
  }
  if (e.radius) kid("UICorner", "Corner", { CornerRadius: { Scale: 0, Offset: e.radius } });
  if (e.border) kid("UIStroke", "Stroke", { Color: e.border, Thickness: e.borderWidth ?? 3, ApplyStrokeMode: "Border" });
  if (isText) {
    props.Text = e.text ?? "";
    props.TextColor3 = e.color ?? "#ffffff";
    props.TextSize = e.fontSize ?? 24;
    props.MinTextPx = 10;
    props.TextWrapped = true;
    props.TextXAlignment = e.align === "left" ? "Left" : e.align === "right" ? "Right" : "Center";
    props.TextYAlignment = "Center";
    props.Font = e.font ? FONT[e.font] : e.bold ? "SourceSansBold" : "SourceSans";
    if (e.bold) props.Bold = true;
    // jasny napis miał cień, ciemny nie
    if (!e.color || luminance(e.color) >= 0.55) props.TextShadow = true;
    if (e.type === "text" || !hasImage) kid("UIPadding", "Padding", { PaddingLeft: { Scale: 0, Offset: 10 }, PaddingRight: { Scale: 0, Offset: 10 } });
  }
  if (hasImage) {
    if (cls === "ImageLabel" || cls === "ImageButton") {
      props.Image = e.image!;
      props.ScaleType = "Fit";
      if (e.pixel) props.Pixelated = true;
      if (e.flip) props.FlipX = true;
    }
    // przycisk z obrazkiem może mieć też napis
    if (cls === "ImageButton" && e.text) {
      out.push({
        id: `${e.id}.Text`, cls: "TextLabel", name: "Napis", parent: e.id,
        props: {
          Size: { X: { Scale: 1, Offset: 0 }, Y: { Scale: 1, Offset: 0 }, } as never, BackgroundTransparency: 1, Text: e.text, TextColor3: e.color ?? "#ffffff", TextSize: e.fontSize ?? 24, MinTextPx: 10, Bold: e.bold === true,
          Font: e.font ? FONT[e.font] : "SourceSans", TextShadow: true, TextWrapped: true,
        },
      });
    }
  }
  if (e.action && e.action.type !== "none") props.Action = { type: e.action.type, ...(e.action.target ? { target: e.action.target } : {}) };
  return out;
}

/** całe stare GUI -> GUI z drzewem (modalne dostaje własne tło, bo drzewo samo rysuje przyciemnienie) */
export function migrateGui(g: GuiDef): GuiDef {
  if (g.tree || !g.elements.length) return g;
  const tree: GuiNode[] = [];
  if (g.modal) {
    tree.push({ id: g.id + ".dim", cls: "Frame", name: "Tlo", props: { Size: { X: { Scale: 1, Offset: 0 }, Y: { Scale: 1, Offset: 0 } }, BackgroundColor3: "#000000", BackgroundTransparency: 0.55, BorderSizePixel: 0, Active: true } });
  }
  for (const e of g.elements) tree.push(...elementToNodes(e));
  return { ...g, tree, elements: [], design: true };
}
