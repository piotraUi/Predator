// Edytor narzędzia / broni / przedmiotu w Studio: statystyki, ruch postaci przy użyciu, zużywanie
// i wygląd - gotowy model albo własny model złożony z części (jak Tool z klocków w Roblox Studio), z podglądem 3D.
// Jedzenie: części w lewej dłoni (talerz, miska), kęsy znikające gryz po gryzie, własny ruch użycia z edytora animacji.
import { ic } from "./glyphs.ts";
import { ApexAvatar } from "../apex/avatar.ts";
import { apexStage, orbitControls, orbitEye, type Orbit } from "../apex/stage.ts";
import { DEFAULT_AVATAR } from "../../../shared/catalog.ts";
import { ITEM_PRESETS, MAX_TOOL_PARTS, modelParts, TOOL_MODELS, TOOL_TEMPLATES, TOOL_TYPE_LABELS, toolIcon } from "../../../shared/tools.ts";
import { clipToAnim, FOOD_ANIMS, TOOL_ANIMS, toolActionTime, toolAction, toolClip } from "../../../shared/toolAnim.ts";
import type { AnimDef, CharacterDef, PartShape, ToolDef, ToolModel, ToolPart, ToolType, ToolUseAnim } from "../../../shared/types.ts";
import type { PartMesh } from "../../../shared/meshes.ts";
import { registerWorldMeshes } from "../apex/worldMeshes.ts";
import { openAnimEditor } from "./animEditor.ts";
import { MAX_TOOL_USES, newId, sanitizeTool } from "../../../shared/world.ts";
import { ask, h, toast } from "../ui/dom.ts";

const SHAPES: [PartShape, string][] = [["box", "Klocek"], ["sphere", "Kula"], ["cylinder", "Walec"], ["wedge", "Klin"]];
const MATERIALS: [NonNullable<ToolPart["material"]>, string][] = [["plastic", "Plastik"], ["metal", "Metal"], ["neon", "Neon (świeci)"], ["glass", "Szkło"]];

/** gra, w której jest narzędzie: animacje (własny ruch użycia), postacie, modele i inne przedmioty (podgląd) */
export interface ToolEditorCtx {
  anims(): AnimDef[];
  characters: CharacterDef[];
  meshes?: Record<string, PartMesh>;
  tools: ToolDef[];
  /** zapisuje animację w grze (nowa albo zmieniona) */
  saveAnim(a: AnimDef): void;
}

export function openToolEditor(existing: ToolDef | null, onSave: (t: ToolDef) => void, ctx?: ToolEditorCtx) {
  const t: ToolDef = existing ? structuredClone(existing) : { ...structuredClone(TOOL_TEMPLATES[0]), id: newId() };
  let dirty = !existing;

  // ---------- podgląd 3D: postać trzyma narzędzie ----------
  const canvas = h("canvas", { class: "char-canvas" });
  const cam: Orbit = { alpha: -2.25, beta: 1.25, radius: 11, target: [-0.8, 3.8, -1.2], min: 2, max: 40 };
  let model!: ApexAvatar;
  let loop = false;
  let nextPlay = 0;
  let time = 0;
  const stage = apexStage(canvas, (r) => {
    r.setSky("#1f2129", null);
    r.setSunDir([0.3, 0.8, -0.6]);
    r.setLight(1.1, 0);
    model = new ApexAvatar(r, DEFAULT_AVATAR);
    // modele z gry (jedzenie z Blendera) w częściach przedmiotów
    if (ctx?.meshes) registerWorldMeshes(r, ctx.meshes);
    return (dt) => {
      time += dt;
      if (loop && time >= nextPlay) playOnce();
      model.update(dt);
      model.draw();
      // koniec lufy / ostrza (stąd lecą strzały)
      const tip = showTip.checked ? model.toolTip() : null;
      if (tip) r.drawBox("sphere", [1, 0, 0, 0, 1, 0, 0, 0, 1], tip, [0.18, 0.18, 0.18], [1, 0.2, 0.2], 1, 1);
      return { eye: orbitEye(cam), target: cam.target, fov: 0.8, near: 0.2, far: 200 };
    };
  });
  orbitControls(canvas, cam);
  /** podgląd zużywania: każde pokazanie użycia zjada kęs, po ostatnim przedmiot jest znowu pełny */
  let previewLeft = 0;
  const playOnce = () => {
    const u = toolClip(t, ctx?.anims());
    previewLeft = t.uses ? (previewLeft <= 1 ? t.uses : previewLeft - 1) : 0;
    model.playAction(u.type, u.custom ? u.clip : null, u.custom ? "c:" + u.custom : undefined, t.uses ? previewLeft - 1 : null);
    nextPlay = time + (u.clip ? toolActionTime(t, ctx?.anims()) : 0.5) + 0.6;
  };
  /** własny ruch użycia: nowy (z gotowego ruchu jako punktu wyjścia) albo edycja - w edytorze animacji z tym przedmiotem w ręce */
  const editUseAnim = (fresh: boolean) => {
    if (!ctx) return;
    const own = !fresh && t.useAnim ? ctx.anims().find((a) => a.id === t.useAnim) : undefined;
    const base = toolAction(t);
    const start = own ?? clipToAnim(base && FOOD_ANIMS.includes(base) ? base : "eat", ("Ruch: " + (t.name || "przedmiot")).slice(0, 30), newId());
    const snapshot = sanitizeTool({ ...t, name: t.name.trim() || "Narzędzie" });
    openAnimEditor(start, ctx.characters, (saved) => {
      ctx.saveAnim(saved);
      t.useAnim = saved.id;
      dirty = true;
      render();
      refresh();
      playOnce();
    }, { publish: false, tools: [snapshot, ...ctx.tools.filter((x) => x.id !== t.id)], tool: snapshot, meshes: ctx.meshes });
  };
  /** nowy obiekt przy każdej zmianie - silnik trzyma gotowe kształty według tablicy części */
  const refresh = () => {
    dirty = true;
    model.setTool({ ...t, ...(t.parts ? { parts: t.parts.map((p) => ({ ...p })) } : {}) });
  };

  // ---------- pola ----------
  const numInput = (value: number, step: number, onSet: (v: number) => void, attrs: Record<string, string> = {}) => {
    const inp = h("input", { type: "number", step: String(step), value: String(Math.round(value * 1000) / 1000), ...attrs });
    inp.addEventListener("change", () => {
      const v = Number(inp.value);
      if (inp.value !== "" && Number.isFinite(v)) {
        onSet(v);
        refresh();
      }
    });
    return inp;
  };
  const prop = (label: string, el: HTMLElement) => h("label", { class: "prop" }, h("span", null, label), el);
  const select = <T extends string>(options: [T, string][], value: T, onSet: (v: T) => void) => {
    const sel = h("select", null, options.map(([v, l]) => h("option", { value: v, selected: v === value }, l)));
    sel.addEventListener("change", () => {
      onSet(sel.value as T);
      refresh();
    });
    return sel;
  };

  const name = h("input", { class: "script-name", value: t.name, maxLength: 30 });
  name.addEventListener("input", () => ((t.name = name.value), (dirty = true)));

  const panel = h("div", { class: "char-panel" });
  const render = () => {
    const custom = !!t.parts;
    const ty = t.type;
    const starter = h("input", { type: "checkbox", checked: t.starter });
    starter.addEventListener("change", () => ((t.starter = starter.checked), (dirty = true)));
    const icon = h("input", { value: t.icon ?? "", maxLength: 8, placeholder: toolIcon({ model: t.model }) });
    icon.addEventListener("change", () => {
      t.icon = icon.value.trim() || undefined;
      dirty = true;
    });
    const stats = h(
      "div",
      null,
      ty === "melee" || ty === "ranged"
        ? h("div", { class: "xyz2" }, prop("Obrażenia (0–100)", numInput(t.damage, 1, (v) => (t.damage = v), { min: "0", max: "100" })), prop("Zasięg", numInput(t.range, 1, (v) => (t.range = v), { min: "1", max: "500" })))
        : null,
      ty === "heal" ? prop("Ile zdrowia leczy", numInput(t.heal, 1, (v) => (t.heal = v), { min: "0", max: "100" })) : null,
      ty === "boost" ? prop("Ile sekund trwa przyspieszenie", numInput(t.boost, 1, (v) => (t.boost = v), { min: "0", max: "30" })) : null,
    );
    const looks = h(
      "div",
      { class: "row" },
      h("button", { class: "btn small" + (custom ? "" : " primary"), type: "button", onClick: () => ((t.parts = undefined), (t.tip = undefined), render(), refresh()) }, "Gotowy model"),
      h("button", { class: "btn small" + (custom ? " primary" : ""), type: "button", onClick: () => (custom ? null : decompose()) }, ic("cube", 14), "Własny z części"),
    );
    panel.replaceChildren(
      existing
        ? ""
        : h(
            "div",
            null,
            h("h3", null, "Zacznij od gotowego"),
            h(
              "div",
              { class: "templates" },
              [...TOOL_TEMPLATES, ...ITEM_PRESETS].map((tpl) =>
                h("button", { class: "btn small", type: "button", onClick: () => applyTemplate(tpl) }, `${toolIcon(tpl)} ${tpl.name}`),
              ),
            ),
          ),
      h("h3", null, "Działanie"),
      prop("Rodzaj", select(Object.entries(TOOL_TYPE_LABELS) as [ToolType, string][], t.type, (v) => ((t.type = v), render()))),
      stats,
      h("div", { class: "xyz2" }, prop("Odnowienie (s)", numInput(t.cooldown, 0.1, (v) => (t.cooldown = v), { min: "0.1", max: "30" })), prop("Ikona (emoji)", icon)),
      prop("Ruch postaci przy użyciu", select(TOOL_ANIMS.map((a) => [a.id, a.label]) as [ToolUseAnim, string][], t.anim ?? "auto", (v) => (t.anim = v === "auto" ? undefined : v))),
      ctx ? useAnimRow() : "",
      prop(
        "Ile razy można użyć (0 = bez limitu, potem przedmiot znika)",
        numInput(t.uses ?? 0, 1, (v) => (t.uses = v >= 1 ? Math.min(MAX_TOOL_USES, Math.round(v)) : undefined), { min: "0", max: String(MAX_TOOL_USES) }),
      ),
      h("label", { class: "prop check" }, starter, h("span", null, "Gracze mają je od startu (w ekwipunku)")),
      h("p", { class: "muted", style: "font-size:12px;margin:4px 0 0" }, "Skrypt: onToolUse(function(player, nazwa, zostalo) ... end), giveTool(player, nazwa, ile). Żeby leżało do podniesienia, dodaj w świecie „Narzędzie do podniesienia”."),
      h("h3", null, "Wygląd"),
      looks,
      custom ? partsEditor() : h("div", null, prop("Model", select(Object.entries(TOOL_MODELS).map(([v, m]) => [v, `${m.icon} ${m.label}`]) as [ToolModel, string][], t.model, (v) => (t.model = v))), colorProp()),
    );
  };
  /** własny ruch użycia z edytora animacji (gra zamiast gotowego; starsze aplikacje widzą gotowy) */
  const useAnimRow = () => {
    const anims = ctx!.anims();
    const sel = h(
      "select",
      { "aria-label": "Własny ruch użycia" },
      h("option", { value: "" }, "Gotowy ruch (wybrany wyżej)"),
      anims.map((a) => h("option", { value: a.id, selected: a.id === t.useAnim }, "🎬 " + a.name)),
    );
    sel.addEventListener("change", () => {
      t.useAnim = sel.value || undefined;
      dirty = true;
      render();
      playOnce();
    });
    return h(
      "div",
      null,
      prop("Własny ruch (z edytora animacji)", sel),
      h(
        "div",
        { class: "row" },
        h("button", { class: "btn small", type: "button", title: "Nowa animacja z gotowego ruchu jako punktu wyjścia - z tym przedmiotem w ręce", onClick: () => editUseAnim(true) }, "🎬 Zrób własny ruch"),
        t.useAnim ? h("button", { class: "btn small", type: "button", onClick: () => editUseAnim(false) }, "✏️ Edytuj ruch") : "",
      ),
    );
  };
  const colorProp = () => {
    const col = h("input", { type: "color", value: t.color });
    col.addEventListener("input", () => ((t.color = col.value), refresh()));
    return prop("Kolor", col);
  };
  const applyTemplate = (tpl: Omit<ToolDef, "id">) => {
    const keep = { id: t.id, starter: t.starter };
    for (const k of Object.keys(t) as (keyof ToolDef)[]) delete t[k];
    Object.assign(t, structuredClone(tpl), keep);
    name.value = t.name;
    render();
    refresh();
    playOnce();
  };
  /** gotowy model rozłożony na części - punkt wyjścia do własnego */
  const decompose = () => {
    const m = modelParts(t.model, t.color);
    t.parts = m.parts;
    t.tip = m.tip;
    render();
    refresh();
  };

  // ---------- części własnego modelu ----------
  const partsEditor = () => {
    const parts = (t.parts ??= []);
    const list = parts.map((p, i) => {
      const nm = h("input", { value: p.name ?? "", maxLength: 30, placeholder: i === 0 ? "Handle" : "Część" });
      nm.addEventListener("change", () => ((p.name = nm.value.trim() || undefined), (dirty = true)));
      const col = h("input", { type: "color", value: p.color });
      col.addEventListener("input", () => ((p.color = col.value), refresh()));
      const tr = h("input", { type: "range", min: "0", max: "0.95", step: "0.05", value: String(p.transparency ?? 0) });
      tr.addEventListener("input", () => ((p.transparency = Number(tr.value) || undefined), refresh()));
      return h(
        "div",
        { class: "acc" },
        h(
          "div",
          { class: "row between" },
          h("b", null, `${i + 1}.`),
          nm,
          h("button", { class: "icon-btn", title: "Powiel", type: "button", onClick: () => addPart({ ...p, x: p.x + 0.2 }) }, ic("copy")),
          h("button", { class: "icon-btn", title: "Usuń", type: "button", onClick: () => (parts.splice(i, 1), render(), refresh()) }, ic("trash")),
        ),
        h("div", { class: "xyz2" }, prop("Kształt", select(SHAPES, p.shape, (v) => (p.shape = v))), prop("Materiał", select(MATERIALS, p.material ?? "plastic", (v) => (p.material = v)))),
        h("div", { class: "xyz2" }, prop("Kolor", col), prop("Przezroczystość", tr)),
        h("div", { class: "prop-group" }, "Pozycja względem dłoni (x lewo, y góra, -z przód)"),
        h("div", { class: "xyz" }, numInput(p.x, 0.05, (v) => (p.x = v)), numInput(p.y, 0.05, (v) => (p.y = v)), numInput(p.z, 0.05, (v) => (p.z = v))),
        h("div", { class: "prop-group" }, "Rozmiar"),
        h("div", { class: "xyz" }, numInput(p.sx, 0.05, (v) => (p.sx = Math.max(0.02, v))), numInput(p.sy, 0.05, (v) => (p.sy = Math.max(0.02, v))), numInput(p.sz, 0.05, (v) => (p.sz = Math.max(0.02, v)))),
        h("div", { class: "prop-group" }, "Obrót (stopnie)"),
        h("div", { class: "xyz" }, numInput(p.rx ?? 0, 5, (v) => (p.rx = v)), numInput(p.ry ?? 0, 5, (v) => (p.ry = v)), numInput(p.rz ?? 0, 5, (v) => (p.rz = v))),
        eatingRow(p),
      );
    });
    const tipAuto = h("input", { type: "checkbox", checked: !t.tip });
    tipAuto.addEventListener("change", () => {
      t.tip = tipAuto.checked ? undefined : [0, 0.5, -1];
      render();
      refresh();
    });
    const tip = t.tip;
    return h(
      "div",
      null,
      h("p", { class: "muted", style: "font-size:12px;margin:6px 0" }, "Punkt (0, 0, 0) to uchwyt (Handle) - tam jest dłoń. Ręka ma rozmiar 1 × 2 × 1, puszka ok. 0,55 × 0,9. Przy trzymaniu przód narzędzia (-z) jest skierowany przed postać."),
      h("div", { class: "row" }, colorProp(), h("button", { class: "btn small", type: "button", onClick: decompose, title: "Zamienia części na wybrany gotowy model" }, "Wczytaj gotowy model")),
      prop("Model do wczytania", select(Object.entries(TOOL_MODELS).map(([v, m]) => [v, `${m.icon} ${m.label}`]) as [ToolModel, string][], t.model, (v) => (t.model = v))),
      h("div", { class: "row between" }, h("h3", null, `Części (${parts.length}/${MAX_TOOL_PARTS})`), h("button", { class: "btn small", type: "button", onClick: () => addPart() }, "+ Część")),
      ...list,
      h("label", { class: "prop check" }, tipAuto, h("span", null, "Koniec lufy / ostrza: automatycznie (przód modelu)")),
      tip
        ? h("div", { class: "xyz" }, numInput(tip[0], 0.05, (v) => (tip[0] = v)), numInput(tip[1], 0.05, (v) => (tip[1] = v)), numInput(tip[2], 0.05, (v) => (tip[2] = v)))
        : "",
    );
  };
  /** jedzenie: w której dłoni, który kęs (znika po tylu użyciach), maleje z gryzami, widoczna tylko w części ruchu */
  const eatingRow = (p: ToolPart) => {
    const shrink = h("input", { type: "checkbox", checked: !!p.shrink });
    shrink.addEventListener("change", () => ((p.shrink = shrink.checked || undefined), refresh()));
    const during = p.during;
    const dur = h("input", { type: "checkbox", checked: !!during });
    dur.addEventListener("change", () => ((p.during = dur.checked ? [0.3, 0.7] : undefined), render(), refresh()));
    return h(
      "details",
      { class: "prop-group", open: !!(p.hand || p.bite || p.shrink || p.during) },
      h("summary", null, "🍽 Jedzenie (dłoń, kęsy)"),
      h("div", { class: "xyz2" },
        prop("Dłoń", select([["right", "Prawa (z pałeczkami, widelcem)"], ["left", "Lewa (talerz, miska)"]], p.hand === "left" ? "left" : "right", (v) => (p.hand = v === "left" ? "left" : undefined))),
        prop("Kęs nr (znika po tylu użyciach, 0 = nie)", numInput(p.bite ?? 0, 1, (v) => (p.bite = v >= 1 ? Math.min(MAX_TOOL_USES, Math.round(v)) : undefined), { min: "0", max: String(MAX_TOOL_USES) })),
      ),
      h("label", { class: "prop check" }, shrink, h("span", null, "Maleje z każdym gryzem")),
      h("label", { class: "prop check" }, dur, h("span", null, "Widoczna tylko w części ruchu (kawałek na pałeczkach)")),
      during
        ? h("div", { class: "xyz2" },
            prop("Od (0-1)", numInput(during[0], 0.05, (v) => (during[0] = Math.max(0, Math.min(during[1] - 0.01, v))), { min: "0", max: "1" })),
            prop("Do (0-1)", numInput(during[1], 0.05, (v) => (during[1] = Math.min(1, Math.max(during[0] + 0.01, v))), { min: "0", max: "1" })))
        : "",
    );
  };
  const addPart = (p?: ToolPart) => {
    const parts = (t.parts ??= []);
    if (parts.length >= MAX_TOOL_PARTS) return toast(`Maksymalnie ${MAX_TOOL_PARTS} części`, "error");
    parts.push(p ? structuredClone(p) : { name: parts.length ? "Część" : "Handle", shape: "box", x: 0, y: 0.3, z: -0.3, sx: 0.4, sy: 0.4, sz: 0.4, color: t.color, material: "plastic" });
    render();
    refresh();
  };

  // ---------- okno ----------
  const showTip = h("input", { type: "checkbox" });
  const loopBox = h("input", { type: "checkbox" });
  loopBox.addEventListener("change", () => (loop = loopBox.checked));
  const overlay = h("div", { class: "script-editor" });
  const close = async (save: boolean) => {
    if (save) {
      const res = sanitizeTool({ ...t, name: t.name.trim() || "Narzędzie" });
      onSave(res);
    } else if (dirty && existing && !(await ask("Zamknąć bez zapisywania zmian w narzędziu?", "Zamknij", "Wróć", true))) return;
    model.dispose();
    stage.dispose();
    overlay.remove();
  };
  overlay.append(
    h(
      "div",
      { class: "script-top" },
      h("span", { class: "badge" }, "Narzędzie"),
      name,
      h("div", { class: "spacer" }),
      h("button", { class: "btn", onClick: () => close(false) }, "Anuluj"),
      h("button", { class: "btn primary", onClick: () => close(true) }, ic("check", 14), "Zapisz"),
    ),
    h(
      "div",
      { class: "script-body" },
      h(
        "div",
        { class: "char-preview" },
        canvas,
        h(
          "div",
          { class: "char-anim" },
          h("button", { class: "btn small", type: "button", onClick: playOnce }, ic("play", 14), "Pokaż użycie"),
          h("label", { class: "prop check" }, loopBox, h("span", null, "W pętli")),
          h("label", { class: "prop check" }, showTip, h("span", null, "Koniec lufy")),
        ),
      ),
      panel,
    ),
  );
  document.body.append(overlay);
  render();
  refresh();
  dirty = !existing;
}
