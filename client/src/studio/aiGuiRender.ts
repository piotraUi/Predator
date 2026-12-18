// Narzędzie asystenta render_gui: zrzut GUI jak widzi je gracz (telefon / tablet / komputer) + lista uwag o układzie.
import { applyStyles } from "../../../shared/guiStyle.ts";
import { lintAll } from "../../../shared/guiLint.ts";
import { findGui, n, s, ToolError, type Args, type GuiCtx } from "./aiCommon.ts";
import { DEVICES, renderGuiPng, type Backdrop } from "./guiSnapshot.ts";

export async function renderGuiTool(c: GuiCtx, a: Args) {
  const g = findGui(c, s(a.name) ?? "");
  if (!g) throw new ToolError(`No GUI "${a.name}"`);
  if (!g.tree?.length) throw new ToolError(`GUI "${g.name}" is empty`);
  const device = (s(a.device) as keyof typeof DEVICES | undefined) ?? "desktop";
  const [dw, dh] = DEVICES[device] ?? DEVICES.desktop;
  const width = Math.round(Math.min(2000, Math.max(200, n(a.width) ?? dw)));
  const height = Math.round(Math.min(1200, Math.max(200, n(a.height) ?? dh)));
  const backdrop = (["game", "dark", "light"].includes(String(a.backdrop)) ? a.backdrop : "game") as Backdrop;
  const shot = await renderGuiPng(g, width, height, backdrop);
  const layout = lintAll(applyStyles(g.tree, g.styles), { design: g.design, modal: g.modal });
  return { image: shot.image, width: shot.width, height: shot.height, device, theme: g.theme, ...(layout.length ? { layout_warnings: layout } : { layout_warnings: "none found" }), note: "Look at the picture: spacing, alignment, contrast, overlaps, empty space. Fix and render again until it looks polished." };
}
