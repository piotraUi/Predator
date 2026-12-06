// Kopuła nieba w Babylonie (rysowanie nieba na płótnie: skyPaint.ts).
import { Color3, DynamicTexture, Mesh, MeshBuilder, Scene, StandardMaterial, Texture } from "@babylonjs/core";
import type { SkyboxDef } from "../../../shared/skybox.ts";
import { drawSky } from "./skyPaint.ts";

export { drawSky, skyPreview } from "./skyPaint.ts";

/** Kopuła nieba wokół kamery */
export class SkyDome {
  private mesh: Mesh;
  private tex: DynamicTexture;
  private mat: StandardMaterial;

  constructor(scene: Scene, s: SkyboxDef) {
    this.tex = new DynamicTexture("skyTex", { width: 2048, height: 1024 }, scene, true);
    this.tex.wrapU = Texture.WRAP_ADDRESSMODE;
    this.tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    this.mat = new StandardMaterial("skyMat", scene);
    this.mat.backFaceCulling = false;
    this.mat.disableLighting = true;
    this.mat.emissiveTexture = this.tex;
    this.mat.diffuseColor = Color3.Black();
    this.mat.specularColor = Color3.Black();
    this.mat.fogEnabled = false;
    this.mesh = MeshBuilder.CreateSphere("skyDome", { diameter: 1600, segments: 32, sideOrientation: Mesh.BACKSIDE }, scene);
    this.mesh.material = this.mat;
    this.mesh.infiniteDistance = true;
    this.mesh.isPickable = false;
    this.mesh.renderingGroupId = 0;
    this.mesh.applyFog = false;
    this.set(s);
  }

  set(s: SkyboxDef) {
    const ctx = this.tex.getContext() as unknown as CanvasRenderingContext2D;
    const { width, height } = this.tex.getSize();
    // kula ma teksturę "do góry nogami" względem płótna - rysujemy odwrócone w pionie
    ctx.save();
    ctx.translate(0, height);
    ctx.scale(1, -1);
    drawSky(ctx, s, width, height);
    ctx.restore();
    this.tex.update();
  }

  dispose() {
    this.mesh.dispose();
    this.mat.dispose();
    this.tex.dispose();
  }
}

