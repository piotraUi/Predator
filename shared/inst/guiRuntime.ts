// GUI w drzewie obiektów: odczyt jako stary zapis (to dostaje gra i podgląd), wstawianie gotowych składników i szablonów,
// zmiana motywu. Czysta logika nad InstanceTree (bez DOM) - korzysta z niej edytor GUI, asystent AI i test gry.
import type { GuiDef } from "../gui.ts";
import type { GuiNode } from "../guiTree.ts";
import { applyStyles } from "../guiStyle.ts";
import { buildComponent, type CompOpts } from "../guiComponents.ts";
import { applyTheme, themeById, DEFAULT_THEME } from "../guiThemes.ts";
import { GUI_TEMPLATES, guiFromTemplate } from "../guiTemplates.ts";
import { Instance, newInstId, type InstanceTree, type NodeJSON } from "./instance.ts";
import { encodeGuiProps, guiNodesOf, guiNodesToJson, type GxExtra } from "./guiMap.ts";
import { layerToDef } from "./migrate/gui.ts";
import { propDef } from "./schema.ts";
import { cloneValue, type JsonValue } from "./value.ts";

export { layerToDef, guiNodesOf, guiNodesToJson };

/** wszystkie GUI w drzewie (ekran i na klockach) */
export const allLayers = (tree: InstanceTree): Instance[] => tree.ofClass("LayerCollector");

/** klasa GUI to element (nie modyfikator) */
export const isGuiObject = (i: Instance) => i.isA("GuiObject");
export const isGuiModifier = (i: Instance) => i.isA("GuiModifier");

/** warstwa GUI (ScreenGui / SurfaceGui / BillboardGui), w której leży obiekt (albo on sam) */
export function layerOf(tree: InstanceTree, i: Instance): Instance | undefined {
  if (i.isA("LayerCollector")) return i;
  return tree.ancestors(i).find((a) => a.isA("LayerCollector"));
}

/** płaska lista węzłów jednego GUI z nałożonym arkuszem stylów - dokładnie to, co rysuje gra */
export function layerNodes(layer: Instance, withStyles = true): GuiNode[] {
  const nodes = guiNodesOf(layer);
  if (!withStyles) return nodes;
  const styles = layer.get("Styles");
  return applyStyles(nodes, Array.isArray(styles) ? (styles as never) : undefined);
}

/** to samo GUI jako stary GuiDef (do podglądu i gry) */
export const layerDef = (layer: Instance): GuiDef | undefined => layerToDef(layer);

// ---------- ustawianie właściwości w starej postaci ----------

/** ustawia właściwość elementu wartością w starym zapisie (np. AnchorPoint {X,Y}); wartości spoza typu trafiają do `_gx.raw` */
export function setGuiProp(tree: InstanceTree, inst: Instance, name: string, oldValue: JsonValue): void {
  const enc = encodeGuiProps(inst.className, { [name]: oldValue });
  const cur = (inst.attributes._gx ?? {}) as GxExtra;
  const raw = { ...(cur.raw ?? {}) };
  const set = new Set(cur.set ?? []);
  if (name in enc.p) {
    delete raw[name];
    set.delete(name);
    tree.setProp(inst, name, enc.p[name]);
  } else if (enc.gx?.raw && name in enc.gx.raw) {
    raw[name] = enc.gx.raw[name];
    if (inst.isSet(name)) tree.resetProp(inst, name);
  } else {
    // wartość równa domyślnej, ale jawna
    delete raw[name];
    set.add(name);
    if (inst.isSet(name)) tree.resetProp(inst, name);
  }
  const next: GxExtra = {};
  if (Object.keys(raw).length) next.raw = raw;
  if (set.size) next.set = [...set];
  const same = JSON.stringify(cur.raw ?? {}) === JSON.stringify(next.raw ?? {}) && JSON.stringify(cur.set ?? []) === JSON.stringify(next.set ?? []);
  if (!same) tree.setAttr(inst, "_gx", next.raw || next.set ? (next as unknown as JsonValue) : null);
}

/** odczyt wartości w starej postaci (AnchorPoint -> {X, Y}) */
export function getGuiProp(inst: Instance, name: string): JsonValue | undefined {
  const def = propDef(inst.className, name);
  const gx = inst.attributes._gx as GxExtra | undefined;
  if (!inst.isSet(name) && gx?.raw && name in gx.raw) return gx.raw[name];
  const v = inst.get(name);
  if (v === undefined) return undefined;
  if (def?.type === "vec2" && Array.isArray(v) && v.length === 2) return { X: v[0], Y: v[1] };
  return v;
}

// ---------- wstawianie ----------

/** wstawia płaską listę węzłów (składnik, szablon, schowek) pod rodzica; zwraca id korzeni */
export function insertGuiNodes(tree: InstanceTree, nodes: readonly GuiNode[], parent: Instance, index?: number, label = "Wstaw GUI"): string[] {
  const json = guiNodesToJson(nodes, () => ({ id: newInstId() }));
  const ids: string[] = [];
  tree.batch(label, () => {
    json.forEach((n, i) => ids.push(tree.importNode(n as NodeJSON, parent, index === undefined ? undefined : index + i).id));
  });
  return ids;
}

/** motyw GUI: motyw warstwy albo domyślny */
export const themeOfLayer = (layer: Instance | undefined) => (layer && layer.str("Theme")) || DEFAULT_THEME;

/** gotowy składnik (przycisk, okno, pasek, ekwipunek...) w motywie warstwy; jego korzeń trafia na środek rodzica, gdy nie ma położenia */
export function insertComponent(tree: InstanceTree, componentId: string, parent: Instance, o: CompOpts = {}, index?: number): string[] {
  const layer = layerOf(tree, parent);
  const nodes = buildComponent(componentId, themeOfLayer(layer), o);
  if (!nodes.length) return [];
  const root = nodes.find((n) => !n.parent);
  if (root && !root.props.Position) {
    root.props.Position = { X: { Scale: 0.5, Offset: 0 }, Y: { Scale: 0.5, Offset: 0 } };
    if (!root.props.AnchorPoint) root.props.AnchorPoint = { X: 0.5, Y: 0.5 };
  }
  return insertGuiNodes(tree, nodes, parent, index, "Wstaw składnik");
}

/** nowe GUI z gotowego szablonu pod StarterGui; zwraca id ScreenGui */
export function createGuiFromTemplate(tree: InstanceTree, templateId: string, name: string, themeId = DEFAULT_THEME): string {
  const def = guiFromTemplate(templateId, name, themeId);
  let id = "";
  tree.batch("Nowe GUI z szablonu", () => {
    const g = tree.create("ScreenGui", tree.service("StarterGui"), { props: { Name: name, Enabled: def.open, Modal: def.modal ?? false, Theme: themeId } });
    id = g.id;
    insertGuiNodes(tree, def.tree ?? [], g, undefined, "Wstaw elementy");
  });
  return id;
}
export const GUI_TEMPLATE_LIST = GUI_TEMPLATES.map((t) => ({ id: t.id, name: t.name, desc: t.desc }));

/** nowe puste GUI pod StarterGui */
export function createEmptyGui(tree: InstanceTree, name = "Nowe GUI", themeId = DEFAULT_THEME): string {
  return tree.create("ScreenGui", tree.service("StarterGui"), { props: { Name: name, Theme: themeId } }).id;
}

// ---------- motyw ----------

/** zmienia motyw GUI: nakłada role kolorów, czcionek i rogów na wszystkie elementy (jedna operacja do cofnięcia) */
export function applyThemeToLayer(tree: InstanceTree, layer: Instance, themeId: string): number {
  const theme = themeById(themeId);
  const before = guiNodesOf(layer);
  const after = applyTheme(before, theme);
  let changed = 0;
  tree.batch("Zmień motyw GUI", () => {
    tree.setProp(layer, "Theme", themeId);
    const byId = new Map<string, Instance>();
    for (const i of tree.descendants(layer)) byId.set(i.id, i);
    after.forEach((n, idx) => {
      if (n === before[idx]) return;
      const inst = byId.get(n.id);
      if (!inst) return;
      for (const [k, v] of Object.entries(n.props)) {
        if (JSON.stringify(v) !== JSON.stringify(before[idx].props[k])) {
          setGuiProp(tree, inst, k, cloneValue(v as JsonValue));
          changed++;
        }
      }
    });
  });
  return changed;
}

export { newInstId };
