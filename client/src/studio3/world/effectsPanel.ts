// Panel „Efekty i światło”: podgląd na żywo cząsteczek zaznaczonego emitera, dodawanie efektów do klocka,
// pora dnia, pogoda, mgła i efekty obrazu (Lighting).
import type { Instance } from "../../../../shared/inst/index.ts";
import type { PanelHost, PanelInstance } from "../registry.ts";
import { PreviewSim, drawPreview, previewParams } from "./effectsPreview.ts";
import { h, injectCss, select, slider } from "./dom.ts";

const EMITTERS: [string, string][] = [["ParticleEmitter", "Cząsteczki"], ["Fire", "Ogień"], ["Smoke", "Dym"], ["Sparkles", "Iskry"]];
const ON_PART: [string, string][] = [["PointLight", "Światło punktowe"], ["SpotLight", "Reflektor"], ["SurfaceLight", "Światło ściany"], ["Beam", "Wiązka"], ["Trail", "Smuga"], ["Decal", "Naklejka"], ["Texture", "Wzór powtarzany"], ["Attachment", "Punkt zaczepienia"], ["Sound", "Dźwięk w klocku"]];
const SCREEN_FX: [string, string][] = [["Sky", "Niebo"], ["Atmosphere", "Atmosfera"], ["BloomEffect", "Poświata"], ["ColorCorrectionEffect", "Korekcja kolorów"], ["SunRaysEffect", "Promienie słońca"], ["DepthOfFieldEffect", "Głębia ostrości"]];
const TIMES: [string, number][] = [["Świt", 6], ["Południe", 12], ["Zachód", 18], ["Noc", 0]];

export function createEffectsPanel(host: PanelHost): PanelInstance {
  const ctx = host.ctx;
  const off = injectCss("w6-css");
  const root = h("div", { class: "w6" });
  host.el.append(root);
  const canvas = h("canvas", { width: 360, height: 180 });
  let sim: PreviewSim | null = null;
  let raf = 0;
  let last = 0;
  let shownId = "";

  const emitterIn = (i: Instance | undefined): Instance | undefined => (i?.isA("ParticleEmitter") ? i : i?.children.find((c) => c.isA("ParticleEmitter")));

  const render = () => {
    root.replaceChildren();
    const sel = ctx.selection.instances[0];
    const em = emitterIn(sel);
    const part = sel?.isA("BasePart") ? sel : sel?.parent?.isA("BasePart") ? sel.parent : undefined;
    root.append(h("h4", {}, "Podgląd cząsteczek"));
    if (em) {
      shownId = em.id;
      sim = new PreviewSim(previewParams(em));
      root.append(canvas, h("div", { class: "hint" }, `Podgląd uproszczony (2D) - „${em.name}”. Suwaki są we Właściwościach; tu widać zmiany na żywo.`));
      for (const [prop, label, min, max, step] of [["Size", "Rozmiar ×", 0.2, 5, 0.1], ["Rate", "Ilość ×", 0.1, 5, 0.1], ["Speed", "Szybkość ×", 0.1, 5, 0.1], ["Life", "Czas życia ×", 0.2, 4, 0.1], ["Gravity", "Grawitacja ×", -3, 3, 0.1], ["Spread", "Rozrzut ×", 0, 2.5, 0.1]] as const)
        root.append(slider(label, em.num(prop, 1), min, max, step, (v) => ctx.tree.setProp(em, prop, v)));
    } else {
      shownId = "";
      sim = null;
      root.append(h("div", { class: "hint" }, "Zaznacz klocek z cząsteczkami (ParticleEmitter, Fire, Smoke, Sparkles), żeby zobaczyć podgląd."));
    }
    root.append(h("h4", {}, "Dodaj do zaznaczonego klocka"));
    if (!part) root.append(h("div", { class: "hint" }, "Zaznacz klocek."));
    else {
      const add = (cls: string) => {
        try {
          const o = ctx.tree.create(cls, part);
          ctx.selection.set([o.id]);
        } catch (e) {
          ctx.notify(e instanceof Error ? e.message : String(e), "error");
        }
      };
      root.append(h("div", { class: "row" }, ...[...EMITTERS, ...ON_PART].map(([cls, label]) => h("button", { onClick: () => add(cls) }, "+ " + label))));
    }

    const lg = ctx.tree.service("Lighting");
    root.append(
      h("h4", {}, "Pora dnia i pogoda"),
      h("div", { class: "row" }, ...TIMES.map(([label, hour]) => h("button", { onClick: () => { ctx.tree.setProp(lg, "ClockTime", hour); render(); } }, label))),
      slider("Godzina (−1 = bez zegara)", lg.num("ClockTime", -1), -1, 24, 0.25, (v) => ctx.tree.setProp(lg, "ClockTime", v)),
      slider("Doba trwa (s, 0 = stoi)", lg.num("DayLength"), 0, 1800, 10, (v) => ctx.tree.setProp(lg, "DayLength", v)),
      select("Pogoda", [["clear", "Pogodnie"], ["rain", "Deszcz"], ["snow", "Śnieg"], ["storm", "Burza"]], lg.str("Weather", "clear"), (v) => ctx.tree.setProp(lg, "Weather", v)),
      slider("Jasność", lg.num("Brightness", 1), 0.02, 1.5, 0.01, (v) => ctx.tree.setProp(lg, "Brightness", v)),
      slider("Mgła (0 = brak)", lg.num("FogEnd"), 0, 1500, 10, (v) => ctx.tree.setProp(lg, "FogEnd", v)),
      h("h4", {}, "Efekty obrazu"),
      h("div", { class: "hint" }, "Zapisują się w grze; ich rysowanie w Apex dojdzie osobno."),
      h("div", { class: "row" }, ...SCREEN_FX.map(([cls, label]) => {
        const have = ctx.tree.findFirstChildWhichIsA(lg, cls);
        return h("button", { class: have ? "on" : "", onClick: () => { if (have) ctx.tree.destroy(have); else ctx.tree.create(cls, lg); render(); } }, (have ? "✓ " : "+ ") + label);
      })),
    );
  };

  const tick = (t: number) => {
    raf = requestAnimationFrame(tick);
    if (!sim || !host.visible()) return;
    const dt = Math.min(0.05, (t - last) / 1000 || 0.016);
    last = t;
    sim.step(dt);
    const c = canvas.getContext("2d");
    if (c) drawPreview(c, canvas.width, canvas.height, sim);
  };
  raf = requestAnimationFrame(tick);

  render();
  const offSel = ctx.bus.on("selection", render);
  const offBatch = ctx.bus.on("tree:batch", (e) => {
    // zmiana właściwości emitera: odśwież parametry podglądu bez przebudowy panelu (suwak nie traci fokusu)
    const em = ctx.tree.get(shownId);
    if (em && sim && e.changes.some((c) => c.t === "prop" && c.id === shownId)) sim.params = previewParams(em);
    else if (e.origin !== "local") render();
  });
  return { dispose() { cancelAnimationFrame(raf); offSel(); offBatch(); off(); root.remove(); }, onShow: render };
}
