// Wstawianie i zmiany rigów postaci w Studiu: miejsce przed kamerą, zaznaczenie, polecenia.
import { InstError, type Instance } from "../../../../shared/inst/index.ts";
import { createRig, humanoidOf, isRig, rigOf, type RigSpec, type V3 } from "../../../../shared/inst/rig.ts";
import { groundTop, round1, worldBoxes } from "../panels/placement.ts";
import type { StudioContext } from "../context.ts";

/** punkt, gdzie patrzy kamera, na podłożu (wysokość z klocków pod nim) */
export function focusSpot(ctx: StudioContext): V3 {
  let x = 0, z = 0;
  try {
    const t = ctx.service("viewport")?.getCamera().target;
    if (t) [x, z] = [Math.round(t[0]), Math.round(t[2])];
  } catch {
    /* widok jeszcze nie gotowy */
  }
  // rigi stoją obok siebie, a nie jeden w drugim
  const boxes = worldBoxes(ctx.tree, (i) => !!rigOf(i));
  return [x, round1(groundTop(boxes, x, z)), z];
}

/** Wstawia rig w punkcie `at` (brak = środek widoku), zaznacza go. Zwraca Model albo null (błąd pokazany twórcy). */
export function insertRig(ctx: StudioContext, spec: RigSpec, at?: V3): Instance | null {
  try {
    let p = at ?? focusSpot(ctx);
    if (!at) {
      // przesuń o szerokość postaci, jeśli w tym miejscu już stoi rig
      const taken = ctx.tree.ofClass("Model", ctx.tree.service("Workspace")).filter(isRig);
      while (taken.some((m) => Math.hypot(rigPos(m)[0] - p[0], rigPos(m)[1] - p[2]) < 2.5)) p = [p[0] + 4, p[1], p[2]];
    }
    const { model } = createRig(ctx.tree, spec, p);
    ctx.selection.set([model.id]);
    ctx.bus.emit("request:focus", { ids: [model.id] });
    ctx.bus.emit("status", { text: `Wstawiono postać: ${model.name}` });
    return model;
  } catch (e) {
    ctx.notify(e instanceof InstError ? e.message : "Nie udało się wstawić postaci: " + (e as Error).message, "error");
    return null;
  }
}

const rigPos = (m: Instance): [number, number] => {
  const t = m.children.find((c) => c.name === "Torso");
  const v = t?.vec3("Position") ?? [0, 0, 0];
  return [v[0], v[2]];
};

/** zaznaczone rigi (Model z Humanoid, także przez zaznaczenie jego części) */
export function selectedRigs(ctx: StudioContext): Instance[] {
  const out = new Set<Instance>();
  for (const i of ctx.selection.instances) {
    const r = rigOf(i);
    if (r) out.add(r);
  }
  return [...out];
}

export { humanoidOf };
