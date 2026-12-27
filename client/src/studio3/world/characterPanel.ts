// Edytor postaci w Studiu 3D v2: wygląd obiektu Postać (CharacterTemplate) z podglądem 3D na żywo - ciało, skala, kolory, twarz, włosy,
// czapka, ubrania, dodatki z klocków i model .glb. Zmiany idą przez drzewo (cofanie, współpraca); rigi z tą Postacią odświeżają się same.
import { JOINTS, type Accessory, type CharacterDef, type Joint, type PartShape } from "../../../../shared/types.ts";
import { JOINT_LABELS } from "../../../../shared/anim.ts";
import { CHAR_EXT, fileNameFor, makeCharacterFile, parseCharacterFile } from "../../../../shared/gamefile.ts";
import { MAX_ACCESSORIES, MAX_MODEL_CHARS, newId } from "../../../../shared/world.ts";
import type { Instance } from "../../../../shared/inst/index.ts";
import { characterFromInst } from "../../../../shared/inst/migrate/data.ts";
import { applyTemplateToRig, createTemplate, createTemplateFromDef, LOOK_PROP, refreshRigsOf, type RigLook } from "../../../../shared/inst/rig.ts";
import { pickDataUrl, pickFile, saveTextFile } from "../../files.ts";
import type { PanelHost, PanelInstance } from "../registry.ts";
import { h } from "./dom.ts";
import { selectedRigs } from "./rigActions.ts";
import { createRigPreview } from "./rigPreview.ts";
import { gesture, lookForm, rigCss, templateFromSelection } from "./rigUi.ts";

const SHAPES: [PartShape, string][] = [["box", "Klocek"], ["sphere", "Kula"], ["cylinder", "Walec"], ["wedge", "Klin"]];
const worldId = (i: Instance) => (typeof i.attributes._oid === "string" ? i.attributes._oid : i.id);

export function createCharacterPanel(host: PanelHost): PanelInstance {
  const ctx = host.ctx;
  const tree = ctx.tree;
  const off = rigCss();
  const root = h("div", { class: "rg" });
  host.el.append(root);
  const preview = createRigPreview(230);
  let current: string | undefined;
  const cur = () => {
    const t = current ? tree.get(current) : undefined;
    return t?.className === "CharacterTemplate" ? t : undefined;
  };
  const def = (): CharacterDef | null => (cur() ? characterFromInst(cur()!) : null);

  /** zapis jednej zmiany wyglądu: Postać + odświeżenie rigów w jednym kroku cofania */
  const edit = (label: string, fn: (t: Instance) => void) => {
    const t = cur();
    if (!t) return;
    tree.batch(label, () => {
      fn(t);
      refreshRigsOf(tree, t);
    });
  };
  const setLook = (key: keyof RigLook, value: string) => edit("Zmień wygląd postaci", (t) => tree.setProp(t, LOOK_PROP[key], value));

  let lf = lookForm({ get: () => "", set: setLook });

  const updatePreview = () => preview.setCharacter(def());

  const render = () => {
    const t = cur();
    const all = tree.ofClass("CharacterTemplate");
    root.replaceChildren();
    const pick = h("select", { onChange: (e) => { current = (e.target as HTMLSelectElement).value; ctx.selection.set([current]); render(); } },
      ...all.map((c) => h("option", { value: c.id }, c.name)));
    if (t) pick.value = t.id;
    root.append(
      h("div", { class: "row" },
        h("label", {}, h("span", {}, "Postać"), pick),
        h("button", { onClick: () => { const n = tree.batch("Nowa postać", () => createTemplate(tree, "Nowa postać", {})); current = n.id; ctx.selection.set([n.id]); render(); } }, "+ Nowa"),
        t && h("button", { onClick: () => { const c = tree.clone(t); current = c.id; ctx.selection.set([c.id]); render(); } }, "Powiel"),
        t && h("button", { onClick: () => { tree.destroy(t); current = undefined; render(); } }, "Usuń"),
      ),
      h("div", { class: "row" },
        h("button", { onClick: () => void importFile() }, "Wczytaj z pliku (.pchar)"),
        t && h("button", { onClick: () => void saveTextFile(fileNameFor(t.name, CHAR_EXT), makeCharacterFile(def()!), CHAR_EXT) }, "Zapisz do pliku"),
      ),
    );
    if (!t) {
      root.append(h("div", { class: "hint" }, "Brak postaci. Dodaj nową, wczytaj z pliku albo wstaw rig w panelu „Postacie”."));
      return;
    }
    const name = h("input", { type: "text", value: t.name, maxlength: 30, onChange: (e) => { const v = (e.target as HTMLInputElement).value.trim(); if (v) tree.setName(t, v); } });
    const scale = h("input", { type: "range", min: 0.3, max: 3, step: 0.05, value: t.num("Scale", 1) });
    const sv = h("b", {}, t.num("Scale", 1).toFixed(2) + "×");
    scale.addEventListener("input", () => { sv.textContent = Number(scale.value).toFixed(2) + "×"; edit("Skala postaci", (x) => tree.setProp(x, "Scale", Number(scale.value))); });
    gesture(tree, scale, "Skala postaci");
    lf = lookForm({ get: (k) => t.get(LOOK_PROP[k]) as string, set: setLook });
    gesture(tree, lf.el, "Zmień wygląd postaci");
    root.append(
      preview.canvas,
      h("label", {}, h("span", {}, "Nazwa"), name),
      h("label", {}, h("span", {}, "Skala"), scale, sv),
      lf.el,
      h("h4", {}, "Model 3D (.glb)"), modelBox(t),
      h("div", { class: "row" }, h("h4", {}, "Dodatki z klocków"), h("button", { onClick: () => addAcc(t) }, "+ Dodatek")),
      accBox(t),
      h("h4", {}, "Użyj tej postaci"),
      h("div", { class: "row" },
        h("button", { class: "primary", onClick: () => applyToSelection(t) }, "Zastosuj do zaznaczonej postaci / NPC"),
        h("button", { onClick: () => applyToPlayers(t) }, tree.service("StarterPlayer").str("CharacterTemplate") === t.id ? "✔ To wygląd wszystkich graczy (kliknij, by cofnąć)" : "Zastosuj do wszystkich graczy"),
      ),
      h("div", { class: "hint" }, "Rigi, które mają tę postać, odświeżają się przy każdej zmianie. NPC i gracze dostają wygląd w grze."),
    );
    updatePreview();
  };

  // ---------- model .glb ----------
  function modelBox(t: Instance): HTMLElement {
    const box = h("div", { class: "box" });
    const data = t.get("ModelData");
    if (!data) {
      box.append(h("div", { class: "hint" }, "Zaimportuj postać z pliku .glb (Blender, Sketchfab, Mixamo). Animacje z pliku (idle / walk) zagrają same."), h("button", { onClick: () => void importModel(t) }, "Importuj model .glb"));
      return box;
    }
    const num = (label: string, prop: string, min: number, max: number, step: number) => {
      const inp = h("input", { type: "number", value: t.num(prop), min, max, step, style: "width:80px", onChange: (e) => edit("Model postaci", (x) => tree.setProp(x, prop, Number((e.target as HTMLInputElement).value))) });
      return h("label", {}, h("span", {}, label), inp);
    };
    const off3 = t.vec3("ModelOffset");
    const offY = h("input", { type: "number", value: off3[1], step: 0.1, style: "width:80px", onChange: (e) => edit("Model postaci", (x) => tree.setProp(x, "ModelOffset", [off3[0], Number((e.target as HTMLInputElement).value), off3[2]])) });
    const hide = h("input", { type: "checkbox", checked: t.bool("HideBody", true), onChange: (e) => edit("Model postaci", (x) => tree.setProp(x, "HideBody", (e.target as HTMLInputElement).checked)) });
    box.append(
      h("div", { class: "hint" }, `Model wczytany (${Math.round(String(data).length / 1365)} KB)`),
      num("Skala modelu", "ModelScale", 0.001, 100, 0.01),
      h("label", {}, h("span", {}, "Wysokość (y)"), offY),
      num("Obrót (°)", "ModelRotationY", -360, 360, 15),
      h("label", {}, hide, h("span", {}, "Ukryj klockowe ciało")),
      h("div", { class: "row" },
        h("button", { onClick: () => void fitModel(t) }, "Dopasuj rozmiar"),
        h("button", { onClick: () => void importModel(t) }, "Zmień plik"),
        h("button", { onClick: () => edit("Usuń model postaci", (x) => { tree.resetProp(x, "ModelData"); }) }, "Usuń model"),
      ),
    );
    return box;
  }
  async function importModel(t: Instance) {
    const f = await pickDataUrl([".glb", ".gltf"]);
    if (!f) return;
    const data = f.dataUrl.replace(/^data:[^;]*;base64,/, f.name.toLowerCase().endsWith(".gltf") ? "data:model/gltf+json;base64," : "data:model/gltf-binary;base64,");
    if (data.length > MAX_MODEL_CHARS) return ctx.notify(`Model jest za duży (maks. ok. ${Math.round(MAX_MODEL_CHARS / 1365 / 1024)} MB)`, "error");
    edit("Importuj model postaci", (x) => { tree.setProps(x, { ModelData: data, ModelScale: 1, ModelOffset: [0, 0, 0], ModelRotationY: 0, HideBody: true }); });
    render();
    await preview.avatar()?.modelReady;
    await fitModel(t);
  }
  async function fitModel(t: Instance) {
    const av = preview.avatar();
    await av?.modelReady;
    const r = av?.fitModel();
    if (!r) return ctx.notify("Nie udało się zmierzyć modelu (poczekaj, aż się wczyta)", "error");
    edit("Dopasuj model postaci", (x) => tree.setProps(x, { ModelScale: Math.round(r.scale * 1000) / 1000, ModelOffset: [t.vec3("ModelOffset")[0], Math.round(r.y * 100) / 100, t.vec3("ModelOffset")[2]] }));
    render();
  }

  // ---------- dodatki ----------
  const accs = (t: Instance) => (Array.isArray(t.get("Accessories")) ? (t.get("Accessories") as unknown as Accessory[]) : []);
  const saveAccs = (t: Instance, list: Accessory[], rerender = false) => {
    edit("Dodatki postaci", (x) => tree.setProp(x, "Accessories", list as never));
    updatePreview();
    if (rerender) render();
  };
  function addAcc(t: Instance) {
    const list = accs(t);
    if (list.length >= MAX_ACCESSORIES) return ctx.notify(`Maksymalnie ${MAX_ACCESSORIES} dodatków`, "error");
    saveAccs(t, [...list, { id: newId(), joint: "head", shape: "box", color: "#e63946", material: "plastic", x: 0, y: 0.9, z: 0, sx: 1.4, sy: 0.4, sz: 1.4, rx: 0, ry: 0, rz: 0 }], true);
  }
  function accBox(t: Instance): HTMLElement {
    const box = h("div", { class: "list", style: "max-height:none;border:0;gap:6px" });
    accs(t).forEach((a, i) => {
      const set = (patch: Partial<Accessory>) => saveAccs(t, accs(t).map((x, j) => (j === i ? { ...x, ...patch } : x)));
      const n = (key: keyof Accessory, step = 0.1) => h("input", { type: "number", step, value: a[key] as number, style: "width:62px", onChange: (e) => { const v = Number((e.target as HTMLInputElement).value); if (Number.isFinite(v)) set({ [key]: /^s[xyz]$/.test(key) ? Math.max(0.05, v) : v }); } });
      const joint = h("select", { onChange: (e) => set({ joint: (e.target as HTMLSelectElement).value as Joint }) }, ...JOINTS.map((j) => h("option", { value: j }, JOINT_LABELS[j])));
      joint.value = a.joint;
      const shape = h("select", { onChange: (e) => set({ shape: (e.target as HTMLSelectElement).value as PartShape }) }, ...SHAPES.map(([v, l]) => h("option", { value: v }, l)));
      shape.value = a.shape;
      const color = h("input", { type: "color", value: a.color, onChange: (e) => set({ color: (e.target as HTMLInputElement).value }) });
      const neon = h("input", { type: "checkbox", checked: a.material === "neon", onChange: (e) => set({ material: (e.target as HTMLInputElement).checked ? "neon" : "plastic" }) });
      box.append(h("div", { class: "box" },
        h("div", { class: "row" }, h("b", {}, `Dodatek ${i + 1}`), joint, shape, color, h("label", {}, neon, h("span", {}, "Świeci")), h("button", { onClick: () => saveAccs(t, accs(t).filter((_, j) => j !== i), true) }, "Usuń")),
        h("div", { class: "row" }, h("span", { class: "hint" }, "Poz."), n("x"), n("y"), n("z"), h("span", { class: "hint" }, "Rozm."), n("sx"), n("sy"), n("sz")),
        h("div", { class: "row" }, h("span", { class: "hint" }, "Obrót °"), n("rx", 5), n("ry", 5), n("rz", 5)),
      ));
    });
    return box;
  }

  // ---------- użycie ----------
  function applyToSelection(t: Instance) {
    let n = 0;
    tree.batch("Zastosuj postać", () => {
      for (const rig of selectedRigs(ctx)) (applyTemplateToRig(tree, rig, t), n++);
      for (const i of ctx.selection.instances) {
        if (i.className === "Part" && i.str("Kind") === "npc") (tree.setProp(i, "CharacterId", worldId(t)), n++);
      }
    });
    ctx.notify(n ? `Zastosowano „${t.name}” do ${n} ${n === 1 ? "postaci" : "postaci"}` : "Zaznacz najpierw postać (rig) albo NPC w widoku lub Eksploratorze", n ? "good" : "info");
  }
  function applyToPlayers(t: Instance) {
    const sp = tree.service("StarterPlayer");
    const same = sp.str("CharacterTemplate") === t.id;
    tree.setProp(sp, "CharacterTemplate", same ? "" : t.id);
    ctx.notify(same ? "Gracze znów mają własne awatary" : `Wszyscy gracze będą wyglądać jak „${t.name}”`, "good");
    render();
  }
  async function importFile() {
    const f = await pickFile([".pchar"], "Postać Predator");
    if (!f) return;
    try {
      const d = parseCharacterFile(f.text);
      const t = createTemplateFromDef(tree, d);
      current = t.id;
      ctx.selection.set([t.id]);
      render();
    } catch (e) {
      ctx.notify((e as Error).message, "error");
    }
  }

  current = templateFromSelection(ctx)?.id;
  render();
  const offSel = ctx.bus.on("selection", () => {
    const t = templateFromSelection(ctx, current);
    if (t && t.id !== current && ctx.selection.instances.length) {
      current = t.id;
      render();
    }
  });
  const offBatch = ctx.bus.on("tree:batch", (e) => {
    if (e.origin === "local" && !e.changes.some((c) => c.t === "create" || c.t === "destroy")) {
      updatePreview();
      return;
    }
    if (e.changes.some((c) => (c.t === "create" || c.t === "destroy" || c.t === "prop" || c.t === "move") && (e.origin !== "local" || c.t === "create" || c.t === "destroy"))) render();
  });
  return {
    dispose() { offSel(); offBatch(); preview.dispose(); off(); root.remove(); },
    onShow() { current = templateFromSelection(ctx, current)?.id; render(); },
  };
}
