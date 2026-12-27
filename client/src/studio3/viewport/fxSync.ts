// Widok Studia 3D v2: te same efekty co w grze (Apex) - wiązki, smugi, naklejki, reflektory oraz dodatki Lighting i efekty obrazu.
// Dane liczy ta sama migracja drzewo -> świat (shared/inst/migrate/fx.ts), rysuje ten sam kod (apex/partFx.ts, apex/worldFx.ts).
// Przeliczenie jest odroczone (co najwyżej raz na pół sekundy) i tylko po zmianie obiektu, którego dotyczą efekty.
import type { InstanceTree } from "../../../../shared/inst/index.ts";
import { oid } from "../../../../shared/inst/migrate/ctx.ts";
import { partFxFromTree, worldFxFromTree } from "../../../../shared/inst/migrate/fx.ts";
import type { Part, WorldData } from "../../../../shared/types.ts";
import { sanitizeFx } from "../../../../shared/worldFx.ts";
import { partTextureCanvas } from "../../engine/partTextures.ts";
import { PartFx } from "../../apex/partFx.ts";
import type { ApexRenderer } from "../../apex/renderer.ts";
import type { Entry } from "./sceneSync.ts";
import type { V3 } from "./vmath.ts";

/** klasy, których zmiana wymaga przeliczenia efektów */
const RELEVANT = new Set([
  "Beam", "Trail", "Decal", "Texture", "SpotLight", "SurfaceLight", "PointLight", "Attachment",
  "Lighting", "Sky", "Atmosphere", "BloomEffect", "ColorCorrectionEffect", "SunRaysEffect", "DepthOfFieldEffect",
]);

export class ViewportFx {
  readonly partFx: PartFx;
  private parts = new Map<string, Part>();
  private dirty = true;
  private last = 0;
  private off: () => void;
  private any = false;

  constructor(private tree: InstanceTree, private rend: ApexRenderer, private entry: (id: string) => Entry | undefined) {
    this.partFx = new PartFx(rend);
    this.partFx.canvasFor = partTextureCanvas;
    this.off = tree.on((ev) => {
      const cls = ev.t === "create" || ev.t === "destroy" ? ev.node.c : tree.get(ev.id)?.className;
      if (cls && RELEVANT.has(cls)) this.dirty = true;
    });
  }

  dispose() {
    this.off();
    this.partFx.dispose();
  }

  /** przelicza dane efektów, jeśli coś się zmieniło */
  private refresh(now: number) {
    if (!this.dirty || now - this.last < 500) return;
    this.dirty = false;
    this.last = now;
    // klocki do wypełnienia: kopie wpisów sceny (migracja dopisuje do nich pola efektów)
    const list: Part[] = [];
    for (const e of this.tree.descendants(this.tree.service("Workspace"))) {
      const en = this.entry(e.id);
      if (en) list.push({ ...en.part, id: oid(e), beams: undefined, trails: undefined, decals: undefined, spots: undefined });
    }
    const out = {} as WorldData;
    const c = { tree: this.tree, out, warn: () => {} };
    partFxFromTree(c as never, list);
    worldFxFromTree(c as never);
    this.rend.setWorldFx(sanitizeFx(out.fx));
    const had = this.any;
    for (const id of [...this.parts.keys()]) this.partFx.remove(id);
    this.parts.clear();
    this.any = false;
    for (const p of list) {
      if (!p.beams && !p.trails && !p.decals && !p.spots) continue;
      this.parts.set(p.id, p);
      this.partFx.set(p);
      this.any = true;
    }
    void had;
  }

  /** wywołuj raz na klatkę przed `rend.render` */
  frame(eye: V3, now: number, dt: number) {
    this.refresh(now);
    if (!this.any) return;
    // pozycja i obrót na żywo z widoku (przeciąganie klocka)
    const live = (p: Part) => this.entry(p.id)?.part ?? p;
    const f = {
      eye, now, dt, parts: this.parts,
      pos: (p: Part): V3 => { const q = live(p); return [q.x, q.y, q.z]; },
      rot: (p: Part) => this.entry(p.id)?.rot ?? [1, 0, 0, 0, 1, 0, 0, 0, 1],
      maxDist: 400,
    };
    for (const s of this.partFx.spotLights(f)) this.rend.addLight(s.light);
    this.partFx.draw(f);
  }
}
