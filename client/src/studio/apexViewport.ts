// Studio na silniku Apex: świat (klocki, teren, niebo, światło, cienie, woda, trawa, cząsteczki) rysuje Apex na płótnie pod spodem,
// a płótno Babylona nad nim jest przezroczyste i zostaje tylko do narzędzi: gizma, ramek, siatki, napisów i postaci NPC.
// Klocki w Babylonie piszą samą głębię - dalej da się je klikać i zasłaniają to, co za nimi, ale nie widać ich koloru.
import { Color3, Color4, CreateScreenshotUsingRenderTargetAsync, Mesh, StandardMaterial, VertexData, type AbstractMesh, type ArcRotateCamera, type Engine, type Scene } from "@babylonjs/core";
import { findSkybox } from "../../../shared/skybox.ts";
import { TerrainGrid } from "../../../shared/terrain.ts";
import { DEFAULT_LIGHT, type Part, type WorldData } from "../../../shared/types.ts";
import { ApexRenderer } from "../apex/renderer.ts";
import { Particles } from "../apex/particles.ts";
import { TIERS, detectTier } from "../apex/quality.ts";
import { buildGrass, scatterTrees } from "../apex/nature.ts";
import type { V3 } from "../apex/math.ts";
import type { WorldView } from "../engine/world.ts";
import { h } from "../ui/dom.ts";

export interface ApexViewportOptions {
  canvas: HTMLCanvasElement;
  engine: Engine;
  scene: Scene;
  camera: ArcRotateCamera;
  view: WorldView;
  /** dane gry (funkcja, bo Studio może je podmienić) */
  data: () => WorldData;
}

export interface ApexViewport {
  /** miniaturka: obraz Apexa + to, co rysuje Babylon (NPC, napisy) */
  thumbnail(width: number, height: number): Promise<string>;
  /** biały obrys klocka pod kursorem (null = brak); false = klocek rysuje sam Babylon */
  outline(mesh: Mesh | null): boolean;
  dispose(): void;
}

/** null = brak WebGL2; Studio zostaje wtedy przy samym Babylonie */
export function attachApexViewport(o: ApexViewportOptions): ApexViewport | null {
  const { canvas, engine, scene, camera, view } = o;
  const under = h("canvas", { class: "studio-apex", "aria-hidden": "true", style: "position:absolute;inset:0;width:100%;height:100%;display:block" });
  let rend: ApexRenderer;
  try {
    rend = new ApexRenderer(under);
  } catch (e) {
    console.warn("Studio: Apex niedostępny, zostaje Babylon", e);
    return null;
  }
  canvas.before(under);
  canvas.style.position = "relative";
  canvas.style.background = "transparent";
  rend.setQuality(TIERS[detectTier(rend.gl).start], true);
  const fx = new Particles();

  // ---------- Babylon jako przezroczysta warstwa narzędzi ----------
  const ghost = new StandardMaterial("apex-ghost", scene);
  ghost.disableColorWrite = true;
  // szkło i woda nie zasłaniają tego, co za nimi
  const ghostThin = new StandardMaterial("apex-ghost-thin", scene);
  ghostThin.disableColorWrite = true;
  ghostThin.disableDepthWrite = true;
  view.setOverlay(true);

  // Obrys pod kursorem. renderOutline Babylona zalałby cały klocek bielą (klocek nie rysuje koloru),
  // więc rysujemy tylne ściany trochę większej kopii - głębia klocka zostawia z niej tylko brzeg.
  const rim = new StandardMaterial("apex-rim", scene);
  rim.disableLighting = true;
  rim.emissiveColor = new Color3(1, 1, 1);
  rim.cullBackFaces = false;
  rim.alpha = 0.999; // rysowany po klockach, które zapisują głębię
  let hull: Mesh | null = null;
  let outlined: Mesh | null = null;
  const outline = (mesh: Mesh | null) => {
    hull?.dispose();
    hull = null;
    outlined = null;
    if (!mesh) return true;
    if (mesh.material !== ghost && mesh.material !== ghostThin) return false;
    outlined = mesh;
    mesh.material = ghost;
    hull = new Mesh("apex-outline", scene);
    VertexData.ExtractFromMesh(mesh).applyToMesh(hull);
    hull.parent = mesh;
    hull.material = rim;
    hull.isPickable = false;
    const e = mesh.getBoundingInfo().boundingBox.extendSize;
    const k = (half: number, s: number) => 1 + 0.06 / Math.max(0.01, half * Math.abs(s));
    hull.scaling.set(k(e.x, mesh.scaling.x), k(e.y, mesh.scaling.y), k(e.z, mesh.scaling.z));
    return true;
  };

  // ---------- teren, trawa i drzewa ----------
  let grid: TerrainGrid | null = view.terrain.current;
  let terrainAt = 1; // kiedy przebudować teren (0 = nie trzeba)
  let natureAt = 1;
  let natureSig = "";
  const treeIds: string[] = [];
  const rebuildNature = () => {
    for (const id of treeIds) rend.removePart(id);
    treeIds.length = 0;
    const nat = o.data().nature;
    rend.setGrass(grid && nat?.grass !== false ? buildGrass(grid, 120_000) : []);
    if (grid && nat?.trees)
      for (const t of scatterTrees(grid, nat.trees, () => false)) {
        rend.addPart(t, [1, 0, 0, 0, 1, 0, 0, 0, 1]);
        treeIds.push(t.id);
      }
  };

  // ---------- niebo i światło (Studio zmienia je przez WorldView) ----------
  const d0 = o.data();
  let skyColor = d0.skyColor;
  let skyId: string | null | undefined = d0.skybox;
  const applySky = () => rend.setSky(skyColor, findSkybox(skyId));
  const orig = { setTerrain: view.setTerrain, setSky: view.setSky, setSkybox: view.setSkybox };
  view.setTerrain = (g) => {
    orig.setTerrain.call(view, g);
    grid = g;
    const now = performance.now();
    // przy malowaniu terenu przebudowa najwyżej co 100 ms, przyroda dopiero po chwili spokoju
    terrainAt ||= now + 100;
    natureAt = now + 400;
  };
  view.setSky = (color) => {
    orig.setSky.call(view, color);
    skyColor = color;
    skyId = null;
    applySky();
  };
  view.setSkybox = (id) => {
    orig.setSkybox.call(view, id);
    skyId = id;
    applySky();
  };
  applySky();

  let envSig = "";
  let envHourSet = 0;
  const syncEnvironment = (now: number) => {
    const data = o.data();
    const l = { ...DEFAULT_LIGHT, ...(data.light ?? {}) };
    const a = data.atmosphere;
    const sig = `${l.brightness}|${l.fog}|${a ? `${a.hour}|${a.weather}|${a.wind}` : ""}`;
    if (sig !== envSig) {
      envSig = sig;
      envHourSet = now;
      rend.setLight(l.brightness, l.fog);
      rend.setAtmosphere(a ? { hour: a.hour ?? 12, weather: a.weather ?? "clear", wind: a.wind ?? 0.15 } : null);
    } else if (a?.cycle) {
      const hour = ((((a.hour ?? 12) + ((now - envHourSet) / 1000 / a.cycle) * 24) % 24) + 24) % 24;
      rend.setAtmosphere({ hour, weather: a.weather ?? "clear", wind: a.wind ?? 0.15 });
    }
    const nat = `${data.nature?.grass}|${data.nature?.trees}`;
    if (nat !== natureSig) {
      natureSig = nat;
      natureAt ||= now;
    }
  };

  // ---------- klocki: Apex pokazuje dokładnie to, gdzie stoją siatki (także w trakcie przeciągania) ----------
  const shown = new Map<string, { sig: string; seen: number; emitter: boolean }>();
  let frameNo = 0;
  const syncParts = () => {
    frameNo++;
    const byId = new Map(o.data().parts.map((p) => [p.id, p]));
    for (const [id, mesh] of view.meshes) {
      const p = byId.get(id);
      // NPC i pola z narzędziami zostają w Babylonie (razem z modelami)
      if (!p || p.kind === "npc" || p.kind === "pickup") continue;
      const thin = p.transparency > 0.001 || p.material === "glass" || p.kind === "water";
      const want = thin && mesh !== outlined ? ghostThin : ghost;
      if (mesh.material !== want) mesh.material = want;
      if (!mesh.isVisible) continue;
      const m = (mesh as AbstractMesh).computeWorldMatrix().m;
      const sx = Math.abs(mesh.scaling.x), sy = Math.abs(mesh.scaling.y), sz = Math.abs(mesh.scaling.z);
      const sig = `${m[0]},${m[1]},${m[2]},${m[4]},${m[5]},${m[6]},${m[12]},${m[13]},${m[14]},${sx},${sy},${sz},${p.shape},${p.color},${p.material},${p.transparency},${p.kind},${p.texture?.length},${p.emitter},${p.emitterCfg ? JSON.stringify(p.emitterCfg) : ""}`;
      let s = shown.get(id);
      if (!s) shown.set(id, (s = { sig: "", seen: 0, emitter: false }));
      s.seen = frameNo;
      if (s.sig === sig) continue;
      s.sig = sig;
      const kx = Math.hypot(m[0], m[1], m[2]) || 1, ky = Math.hypot(m[4], m[5], m[6]) || 1, kz = Math.hypot(m[8], m[9], m[10]) || 1;
      const rot = [m[0] / kx, m[4] / ky, m[8] / kz, m[1] / kx, m[5] / ky, m[9] / kz, m[2] / kx, m[6] / ky, m[10] / kz];
      rend.updatePart({ ...p, x: m[12], y: m[13], z: m[14], sx, sy, sz }, rot);
      if (p.emitter || s.emitter) {
        s.emitter = !!p.emitter;
        fx.setEmitter(id, p.emitter ?? null, [m[12], m[13], m[14]], [sx, sy, sz], p.emitterCfg);
      }
    }
    for (const [id, s] of shown) {
      if (s.seen === frameNo) continue;
      rend.removePart(id);
      if (s.emitter) fx.setEmitter(id, null, [0, 0, 0], [1, 1, 1]);
      shown.delete(id);
    }
    // teren w Babylonie też tylko do klikania pędzlem
    const t = view.terrain;
    if (t.mesh && t.mesh.material !== ghost) t.mesh.material = ghost;
    if (t.water && t.water.material !== ghostThin) t.water.material = ghostThin;
  };

  // ---------- klatka ----------
  let size = "";
  const fit = () => {
    const w = canvas.clientWidth, hgt = canvas.clientHeight;
    const dpr = Math.min(devicePixelRatio || 1, 1.5);
    const key = `${w}x${hgt}x${dpr}`;
    if (!w || !hgt || key === size) return;
    size = key;
    rend.resize(w, hgt, dpr);
  };
  const draw = () => {
    const eye = camera.globalPosition, at = camera.target;
    const target: V3 = [at.x, at.y, at.z];
    rend.followShadows(target);
    rend.render({ eye: [eye.x, eye.y, eye.z], target, fov: camera.fov, near: camera.minZ, far: camera.maxZ });
  };
  let last = performance.now();
  // przed rysowaniem: siatki w Babylonie dostają materiał "sama głębia"
  const before = scene.onBeforeRenderObservable.add(() => {
    scene.clearColor = new Color4(0, 0, 0, 0);
    syncParts();
  });
  // po rysowaniu Babylona kamera ma już aktualne położenie
  const after = scene.onAfterRenderObservable.add(() => {
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    fit();
    syncEnvironment(now);
    if (terrainAt && now >= terrainAt) {
      terrainAt = 0;
      rend.setTerrain(grid);
    }
    if (natureAt && now >= natureAt) {
      natureAt = 0;
      rebuildNature();
    }
    rend.time += dt;
    fx.update(dt);
    fx.draw(rend);
    draw();
  });

  return {
    outline,
    async thumbnail(width, height) {
      const front = await CreateScreenshotUsingRenderTargetAsync(engine, camera, { width, height }, "image/png", 1, true);
      const img = new Image();
      img.src = front;
      await img.decode();
      const out = h("canvas", { width: String(width), height: String(height) });
      const g = out.getContext("2d")!;
      // Apex rysuje w proporcjach miniaturki, żeby obie warstwy się pokrywały;
      // płótno WebGL trzeba skopiować w tym samym zadaniu, w którym zostało narysowane
      rend.resize(width, height, 1);
      draw();
      g.drawImage(under, 0, 0, width, height);
      size = "";
      fit();
      draw();
      g.drawImage(img, 0, 0, width, height);
      return out.toDataURL("image/jpeg", 0.85);
    },
    dispose() {
      scene.onBeforeRenderObservable.remove(before);
      scene.onAfterRenderObservable.remove(after);
      rend.dispose();
      under.remove();
    },
  };
}
