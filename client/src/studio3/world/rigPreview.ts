// Mały podgląd 3D postaci (silnik Apex) dla edytora postaci i edytora animacji: obracanie myszą / palcem, poza z osi czasu.
// Apex ładuje się dopiero przy pierwszym podglądzie (testy i telefon bez WebGL nie płacą za to przy starcie Studia).
import type { ApexAvatar } from "../../apex/avatar.ts";
import { DEFAULT_AVATAR } from "../../../../shared/catalog.ts";
import type { CharacterDef, Pose } from "../../../../shared/types.ts";
import { h } from "./dom.ts";

export interface RigPreview {
  readonly canvas: HTMLCanvasElement;
  /** wygląd; null = domyślny awatar */
  setCharacter(c: CharacterDef | null): void;
  /** poza z animacji (null = zwykłe stanie) */
  setPose(p: Pose | null): void;
  /** ten sam model, gdy jest gotowy (do dopasowania modelu .glb) */
  avatar(): ApexAvatar | undefined;
  /** czy scena wystartowała (WebGL2 jest) */
  readonly ok: boolean;
  dispose(): void;
}

export function createRigPreview(height = 220): RigPreview {
  const canvas = h("canvas", { class: "rp-canvas", style: `width:100%;height:${height}px;border:1px solid var(--line,#444);border-radius:4px;background:#1f2129;touch-action:none` });
  let model: ApexAvatar | undefined;
  let pendingChar: CharacterDef | null = null;
  let pendingPose: Pose | null = null;
  let stage: { dispose(): void } | undefined;
  let dead = false;
  let ok = false;
  const apply = () => {
    if (!model) return;
    model.setCharacter(DEFAULT_AVATAR, pendingChar);
    model.previewPose = pendingPose;
  };
  void (async () => {
    try {
      const [{ ApexAvatar }, { apexStage, orbitControls, orbitEye }] = await Promise.all([import("../../apex/avatar.ts"), import("../../apex/stage.ts")]);
      if (dead) return;
      const cam = { alpha: -Math.PI / 2 - 0.35, beta: 1.3, radius: 15, target: [0, 2.7, 0] as [number, number, number], min: 5, max: 50 };
      stage = apexStage(canvas, (r) => {
        r.setSky("#1f2129", null);
        r.setSunDir([0.3, 0.8, -0.6]);
        r.setLight(1.1, 0);
        model = new ApexAvatar(r, { ...DEFAULT_AVATAR, face: "af-buddy" });
        apply();
        return (dt) => {
          model!.update(dt);
          model!.draw();
          return { eye: orbitEye(cam), target: cam.target, fov: 0.8, near: 0.5, far: 200 };
        };
      });
      orbitControls(canvas, cam);
      ok = true;
    } catch {
      canvas.replaceWith(h("div", { class: "hint" }, "Podgląd 3D wymaga WebGL2"));
    }
  })();
  return {
    canvas,
    setCharacter(c) {
      pendingChar = c;
      apply();
    },
    setPose(p) {
      pendingPose = p;
      if (model) model.previewPose = p;
    },
    avatar: () => model,
    get ok() {
      return ok;
    },
    dispose() {
      dead = true;
      model?.dispose();
      stage?.dispose();
    },
  };
}
