// Panel „Dane gry”: narzędzia, postacie, animacje, odznaki i produkty jako obiekty z prawdziwymi polami (Właściwości),
// z szablonami do tworzenia i prostym edytorem klatek animacji.
import { JOINTS, type Joint } from "../../../../shared/types.ts";
import type { Instance } from "../../../../shared/inst/index.ts";
import type { PanelHost, PanelInstance } from "../registry.ts";
import { DATA_KINDS, addKeyframe, createData, keyframesOf, kindOf, listData, removeKeyframe, setJointRotation, setKeyframeTime, setToolStarter, type DataKind } from "./dataTemplates.ts";
import { h, injectCss, slider } from "./dom.ts";

const JOINT_NAMES: Record<Joint, string> = { head: "Głowa", torso: "Tułów", leftArm: "Lewa ręka", rightArm: "Prawa ręka", leftLeg: "Lewa noga", rightLeg: "Prawa noga" };

export function createDataPanel(host: PanelHost): PanelInstance {
  const ctx = host.ctx;
  const off = injectCss("w6-css");
  const root = h("div", { class: "w6" });
  host.el.append(root);
  let kind: DataKind["id"] = "tool";
  let frame = 0;
  let joint: Joint = "rightArm";

  const render = () => {
    root.replaceChildren();
    const k = kindOf(kind);
    root.append(h("div", { class: "row" }, ...DATA_KINDS.map((d) => h("button", { class: d.id === kind ? "on" : "", onClick: () => { kind = d.id; frame = 0; render(); } }, d.label))));
    const items = listData(ctx.tree, k);
    const sel = ctx.selection.instances[0];
    root.append(
      h("h4", {}, `${k.label} (${items.length})`),
      h("div", { class: "list" }, ...(items.length ? items : []).map((i) => h("div", { class: "item" + (sel === i ? " sel" : ""), onClick: () => { ctx.selection.set([i.id]); ctx.bus.emit("request:properties", { id: i.id }); } },
        h("span", {}, i.name), h("span", { class: "hint" }, i.className === "Tool" ? (i.parent?.className === "StarterPack" ? "na start" : "do podniesienia") : "")))),
      h("div", { class: "hint" }, items.length ? "" : "Brak. Dodaj z szablonu poniżej."),
      h("h4", {}, "Nowy z szablonu"),
      h("div", { class: "row" }, ...k.templates.map((t, i) => h("button", { onClick: () => { const o = createData(ctx.tree, k, i); ctx.selection.set([o.id]); ctx.bus.emit("request:properties", { id: o.id }); render(); } }, "+ " + t.label))),
    );
    if (sel && items.includes(sel)) {
      root.append(
        h("h4", {}, `Wybrany: ${sel.name}`),
        h("div", { class: "row" },
          h("button", { onClick: () => { const c = ctx.tree.clone(sel); ctx.selection.set([c.id]); render(); } }, "Powiel"),
          h("button", { onClick: () => { ctx.tree.destroy(sel); render(); } }, "Usuń"),
          sel.className === "Tool" && h("button", { onClick: () => { setToolStarter(ctx.tree, sel, sel.parent?.className !== "StarterPack"); render(); } }, sel.parent?.className === "StarterPack" ? "Zamień na „do podniesienia”" : "Dawaj od startu"),
        ),
        h("div", { class: "hint" }, "Wszystkie pola (obrażenia, kolory, czas...) edytujesz we Właściwościach."),
      );
      if (sel.className === "AnimationClip") animationEditor(sel);
    }
  };

  function animationEditor(anim: Instance) {
    const frames = keyframesOf(anim);
    if (frame >= frames.length) frame = Math.max(0, frames.length - 1);
    const cur = frames[frame];
    root.append(
      h("h4", {}, "Klatki animacji"),
      h("div", { class: "list" }, ...frames.map((f, i) => h("div", { class: "item" + (i === frame ? " sel" : ""), onClick: () => { frame = i; render(); } }, h("span", {}, `Klatka ${i + 1}`), h("span", { class: "hint" }, `${f.t} s`)))),
      h("div", { class: "row" },
        h("button", { onClick: () => { frame = addKeyframe(ctx.tree, anim, (cur?.t ?? 0) + anim.num("Duration", 1) / 4); render(); } }, "+ Klatka"),
        h("button", { onClick: () => { removeKeyframe(ctx.tree, anim, frame); render(); } }, "Usuń klatkę"),
      ),
    );
    if (!cur) return;
    root.append(
      slider("Czas klatki (s)", cur.t, 0, anim.num("Duration", 1), 0.05, (v) => { frame = setKeyframeTime(ctx.tree, anim, frame, v); }),
      h("div", { class: "row" }, ...JOINTS.map((j) => h("button", { class: j === joint ? "on" : "", onClick: () => { joint = j; render(); } }, JOINT_NAMES[j]))),
    );
    const rot = cur.pose.joints[joint] ?? [0, 0, 0];
    (["X", "Y", "Z"] as const).forEach((axis, a) =>
      root.append(slider(`${JOINT_NAMES[joint]} ${axis} (°)`, rot[a], -180, 180, 1, (v) => {
        const now = (keyframesOf(anim)[frame]?.pose.joints[joint] ?? [0, 0, 0]).slice() as [number, number, number];
        now[a] = v;
        setJointRotation(ctx.tree, anim, frame, joint, now);
      })),
    );
    root.append(h("button", { onClick: () => { setJointRotation(ctx.tree, anim, frame, joint, null); render(); } }, "Zerwij ruch tego stawu"));
  }

  render();
  const offSel = ctx.bus.on("selection", render);
  const offBatch = ctx.bus.on("tree:batch", (e) => {
    if (e.origin !== "local" && e.changes.some((c) => c.t === "create" || c.t === "destroy" || c.t === "move")) render();
  });
  return { dispose() { offSel(); offBatch(); off(); root.remove(); }, onShow: render };
}
