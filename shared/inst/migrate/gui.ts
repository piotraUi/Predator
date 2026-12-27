// Migracja GUI: GuiDef (drzewo elementów) <-> ScreenGui / SurfaceGui / BillboardGui z elementami jako obiektami. Właściciel: pakiet 4.
// Właściwości elementów przechodzą przez shared/inst/guiMap.ts (typowane właściwości + dodatek `_gx` dla wartości, których typ nie wyrazi) -
// obieg jest bez strat.
import type { GuiDef, GuiWorld } from "../../gui.ts";
import type { GuiNode } from "../../guiTree.ts";
import type { Instance } from "../instance.ts";
import type { JsonValue } from "../value.ts";
import { decodeGuiProps, encodeGuiProps, guiNodesOf, guiNodesToJson, withGx } from "../guiMap.ts";
import { mk, plain, withOrder, byOrder, oid, type FromTree, type ToTree } from "./ctx.ts";

export function guiToTree(c: ToTree) {
  const guis = c.world.guis ?? [];
  for (const [index, g] of guis.entries()) {
    const { id, attrs: a0 } = c.claim(g.id);
    const attrs = withOrder(a0, index);
    const w = g.world;
    const host = w ? c.partNodes.get(w.part) : undefined;
    const placed = !!(w && host);
    const cls = placed ? (w!.type === "billboard" ? "BillboardGui" : "SurfaceGui") : "ScreenGui";
    const sz = w?.size;
    const worldProps = !placed
      ? {}
      : w!.type === "billboard"
        ? { Size: sz ? { X: { Scale: sz.sw, Offset: sz.ow }, Y: { Scale: sz.sh, Offset: sz.oh } } : undefined, StudsOffsetY: w!.up, AlwaysOnTop: w!.alwaysOnTop, MaxDistance: w!.maxDistance }
        : { Face: w!.face?.toLowerCase(), PixelsPerUnit: w!.ppu };
    const enc = encodeGuiProps(cls, {
      Enabled: g.open, Modal: g.modal, DisplayOrder: g.order, ScaleOffsets: g.design, Theme: g.theme,
      Styles: g.styles ? plain(g.styles) : undefined, ShowIn: g.where, LegacyTree: g.tree ? true : undefined,
      ...worldProps,
    });
    // wartości jawnie domyślne nie wymagają śladu (czytamy je jawnie), a niewyrażalne wracają z `raw`
    const layerAttrs = withGx(attrs, enc.gx?.raw ? { raw: enc.gx.raw } : undefined) ?? attrs;
    const props = { ...enc.p, Name: g.name };
    // elementy
    const top = guiNodesToJson(g.tree ?? [], (oldId) => c.claim(oldId));
    if (placed) {
      (host!.k ??= []).push(mk(cls, id, props, top, layerAttrs));
    } else {
      const a: Record<string, JsonValue> = { ...layerAttrs };
      if (w) a._world = plain(w); // klocek, na którym wisiało, zniknął - zapamiętujemy, gdzie miało być
      (c.svc("StarterGui").k ??= []).push(mk("ScreenGui", id, props, top, a));
    }
  }
}

const FACE_NAMES: Record<string, GuiWorld["face"]> = { front: "Front", back: "Back", left: "Left", right: "Right", top: "Top", bottom: "Bottom" };

/** właściwości warstwy zapisane w `_gx.raw` (nie mieściły się w typie) */
function rawOf(g: Instance): Record<string, JsonValue> {
  const gx = g.attributes._gx as { raw?: Record<string, JsonValue> } | undefined;
  return gx && typeof gx === "object" && gx.raw && typeof gx.raw === "object" ? gx.raw : {};
}

/** jedno GUI (ScreenGui / SurfaceGui / BillboardGui z elementami) -> stary zapis GuiDef; to dostaje gra i podgląd w edytorze */
export function layerToDef(g: Instance): GuiDef | undefined {
  {
    if (g.className === "SurfaceGui" && g.bool("LegacyPartGui")) return undefined; // to stary napis na ścianie klocka - robi go migracja klocków
    const raw = rawOf(g);
    const val = (name: string) => (g.isSet(name) || !(name in raw) ? g.get(name) : raw[name]);
    const nodes: GuiNode[] = guiNodesOf(g, oid);
    const def: GuiDef = { id: oid(g), name: g.name, open: val("Enabled") !== false, elements: [] };
    if (nodes.length || g.bool("LegacyTree")) def.tree = nodes;
    if (val("Modal") === true) def.modal = true;
    if (g.isSet("DisplayOrder") || "DisplayOrder" in raw) def.order = Number(val("DisplayOrder"));
    if (val("ScaleOffsets") === true) def.design = true;
    const theme = val("Theme");
    if (typeof theme === "string" && theme) def.theme = theme;
    const styles = val("Styles");
    if (Array.isArray(styles) && styles.length) def.styles = styles as never;
    const where = val("ShowIn");
    if (typeof where === "string" && where) def.where = where;
    const host = g.parent && g.parent.isA("BasePart") ? g.parent : undefined;
    if (host && (g.className === "SurfaceGui" || g.className === "BillboardGui")) {
      const w: GuiWorld = { type: g.className === "SurfaceGui" ? "surface" : "billboard", part: oid(host) };
      if (g.className === "SurfaceGui") {
        const face = FACE_NAMES[String(val("Face") ?? "front")];
        if ((g.isSet("Face") || "Face" in raw) && face) w.face = face;
        if (g.isSet("PixelsPerUnit") || "PixelsPerUnit" in raw) w.ppu = Number(val("PixelsPerUnit"));
      } else {
        if (g.isSet("Size") || "Size" in raw) {
          const s = val("Size") as { X: { Scale: number; Offset: number }; Y: { Scale: number; Offset: number } };
          w.size = { sw: s.X.Scale, ow: s.X.Offset, sh: s.Y.Scale, oh: s.Y.Offset };
        }
        if (g.isSet("StudsOffsetY") || "StudsOffsetY" in raw) w.up = Number(val("StudsOffsetY"));
        if (val("AlwaysOnTop") === true) w.alwaysOnTop = true;
        if (g.isSet("MaxDistance") || "MaxDistance" in raw) w.maxDistance = Number(val("MaxDistance"));
      }
      def.world = w;
    } else if (g.attributes._world) def.world = g.attributes._world as unknown as GuiWorld;
    return def;
  }
}

export function guiFromTree(c: FromTree) {
  const { tree, out } = c;
  const defs: GuiDef[] = [];
  for (const g of tree.ofClass("LayerCollector").sort(byOrder)) {
    const def = layerToDef(g);
    if (def) defs.push(def);
  }
  if (defs.length) out.guis = defs;
}

export { decodeGuiProps };
