// Panel „Teren”: generatory, pędzel (rozmiar, kształt, siła, materiał, woda) i usługa `terrain` dla widoku 3D.
import type { StudioContext } from "../context.ts";
import type { PanelHost, PanelInstance } from "../registry.ts";
import { h, injectCss, select, slider } from "./dom.ts";
import { BRUSH_TOOLS, TERRAIN_MATERIALS, TERRAIN_STYLES, TerrainStroke, defaultBrush, generateInto, readGrid, removeTerrain, terrainOf, type BrushOptions, type TerrainStyle } from "./terrainTools.ts";

declare module "../services.ts" {
  interface StudioServices {
    /** Pędzel terenu - widok 3D (pakiet 2) woła go przy aktywnym narzędziu "terrain" */
    terrain?: TerrainService;
  }
}

export interface TerrainService {
  readonly brush: BrushOptions;
  /** czy w drzewie jest teren, na którym można malować */
  readonly ready: boolean;
  /** początek pociągnięcia (wciśnięcie przycisku myszy / dotknięcie); jedna operacja cofania do endStroke */
  beginStroke(): void;
  /** przyłożenie pędzla w punkcie świata (x, z) */
  strokeAt(x: number, z: number): boolean;
  endStroke(): void;
  /** wysokość terenu w punkcie (do rysowania kółka pędzla na terenie); brak terenu = undefined */
  heightAt(x: number, z: number): number | undefined;
}

export function createTerrainService(ctx: StudioContext): TerrainService {
  const brush = defaultBrush();
  let stroke: TerrainStroke | null = null;
  return {
    brush,
    get ready() {
      return !!readGrid(terrainOf(ctx.tree));
    },
    beginStroke() {
      const t = terrainOf(ctx.tree);
      if (!t || stroke?.active) return;
      stroke = new TerrainStroke(ctx.tree, t, () => brush);
      stroke.start();
    },
    strokeAt(x, z) {
      return stroke?.active ? stroke.at(x, z) : false;
    },
    endStroke() {
      stroke?.finish();
      stroke = null;
    },
    heightAt(x, z) {
      const g = readGrid(terrainOf(ctx.tree));
      return g && g.inside(x, z) ? g.heightAt(x, z) : undefined;
    },
  };
}

export function createTerrainPanel(host: PanelHost, svc: TerrainService): PanelInstance {
  const ctx = host.ctx;
  const off = injectCss("w6-css");
  const root = h("div", { class: "w6" });
  host.el.append(root);
  const gen = { style: "hills" as TerrainStyle, n: 96, cell: 4, height: 40, seed: 1, water: undefined as number | undefined };

  const render = () => {
    root.replaceChildren();
    const has = svc.ready;
    root.append(
      h("h4", {}, "Teren"),
      h("div", { class: "hint" }, has ? "Wybierz pędzel i maluj po terenie w widoku 3D (narzędzie „Teren”) albo użyj przycisków poniżej." : "W grze nie ma jeszcze terenu. Wygeneruj go albo zrób płaski."),
      select("Rodzaj", TERRAIN_STYLES.map((s) => [s, STYLE_NAMES[s] ?? s]), gen.style, (v) => (gen.style = v as TerrainStyle)),
      slider("Szerokość (kratki)", gen.n, 8, 256, 8, (v) => (gen.n = v)),
      slider("Rozmiar kratki", gen.cell, 1, 16, 1, (v) => (gen.cell = v)),
      slider("Wysokość", gen.height, 1, 400, 1, (v) => (gen.height = v)),
      slider("Ziarno", gen.seed, 1, 9999, 1, (v) => (gen.seed = v)),
      h("div", { class: "row" },
        h("button", { onClick: () => { generateInto(ctx.tree, gen); ctx.notify("Teren wygenerowany (Ctrl+Z cofa)", "good"); render(); } }, has ? "Wygeneruj od nowa" : "Wygeneruj teren"),
        has && h("button", { onClick: () => { removeTerrain(ctx.tree); render(); } }, "Usuń teren"),
      ),
    );
    if (!has) return;
    const b = svc.brush;
    root.append(
      h("h4", {}, "Pędzel"),
      h("div", { class: "row" }, ...BRUSH_TOOLS.map((t) => h("button", { class: b.tool === t.id ? "on" : "", title: t.hint, onClick: () => { b.tool = t.id; ctx.tools.set("terrain"); render(); } }, t.label))),
      h("div", { class: "hint" }, BRUSH_TOOLS.find((t) => t.id === b.tool)?.hint),
      slider("Rozmiar", b.radius, 2, 120, 1, (v) => (b.radius = v)),
      slider("Siła", b.strength, 0.05, 1, 0.05, (v) => (b.strength = v)),
      select("Kształt", [["circle", "Koło"], ["square", "Kwadrat"]], b.shape, (v) => (b.shape = v as BrushOptions["shape"])),
    );
    if (b.tool === "paint") root.append(h("div", { class: "row" }, ...TERRAIN_MATERIALS.map((m) => h("button", { class: b.material === m.id ? "on" : "", onClick: () => { b.material = m.id; render(); } }, `${m.icon} ${m.name}`))));
    if (b.tool === "water") root.append(slider("Poziom wody", b.waterLevel, -50, 400, 0.5, (v) => (b.waterLevel = v)));
    if (b.tool === "flatten") root.append(slider("Wysokość (0 = pierwszy punkt)", b.height ?? 0, -50, 400, 0.5, (v) => (b.height = v === 0 ? undefined : v)));
    root.append(
      h("h4", {}, "Maluj bez myszy"),
      h("div", { class: "hint" }, "Przyłóż pędzel w punkcie, na który patrzy kamera (przydatne na telefonie i padzie)."),
      h("div", { class: "row" },
        h("button", { onClick: () => paintAtCamera() }, "Przyłóż pędzel pod kamerą"),
        h("button", { onClick: () => { ctx.tools.set("terrain"); ctx.notify("Narzędzie Teren włączone: maluj w widoku 3D"); } }, "Włącz narzędzie w widoku"),
      ),
    );
  };

  function paintAtCamera() {
    const cam = ctx.service("viewport")?.getCamera();
    if (!cam) return ctx.notify("Widok 3D jeszcze się nie załadował", "error");
    svc.beginStroke();
    const hit = svc.strokeAt(cam.target[0], cam.target[2]);
    svc.endStroke();
    if (!hit) ctx.notify("Nic się nie zmieniło (kamera poza terenem albo pędzel nic tu nie robi)", "info");
  }

  render();
  const offBatch = ctx.bus.on("tree:batch", (e) => {
    if (e.origin !== "local" && e.changes.some((c) => c.t === "create" || c.t === "destroy")) render();
  });
  return { dispose() { offBatch(); off(); root.remove(); }, onShow: render };
}

const STYLE_NAMES: Record<string, string> = { hills: "Wzgórza", mountains: "Góry", island: "Wyspa", canyon: "Kanion", lava: "Lawa", flat: "Płaski" };
