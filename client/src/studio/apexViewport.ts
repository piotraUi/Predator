// Studio na silniku Apex: cały widoczny obraz (klocki, teren, niebo, światło, NPC, napisy, narzędzia do podniesienia,
// siatka, ramki i obrys) rysuje Apex na płótnie pod spodem. Płótno Babylona nad nim jest przezroczyste i zostaje
// tylko do klikania i gizm. Klocki w Babylonie piszą samą głębię - dalej da się je klikać.
import { registerWorldMeshes } from "../apex/worldMeshes.ts";
import { Color4, CreateScreenshotUsingRenderTargetAsync, StandardMaterial, type AbstractMesh, type ArcRotateCamera, type Engine, type Mesh, type Scene } from "@babylonjs/core";
import { DEFAULT_AVATAR } from "../../../shared/catalog.ts";
import { findSkybox } from "../../../shared/skybox.ts";
import { TerrainGrid } from "../../../shared/terrain.ts";
import { DEFAULT_LIGHT, type Part, type WorldData } from "../../../shared/types.ts";
import { ApexAvatar } from "../apex/avatar.ts";
import { ApexRenderer, MAT, rgb } from "../apex/renderer.ts";
import { Particles } from "../apex/particles.ts";
import { TIERS, detectTier } from "../apex/quality.ts";
import { buildGrass, scatterTrees } from "../apex/nature.ts";
import { apply3, lookRot, rotY, type V3 } from "../apex/math.ts";
import { cachedToolShape, drawTool } from "../apex/toolModel.ts";
import type { WorldView } from "../engine/world.ts";
import { h } from "../ui/dom.ts";
import type { StudioCamera } from "./studioCamera.ts";

export interface ApexViewportOptions {
  canvas: HTMLCanvasElement;
  engine: Engine;
  scene: Scene;
  /** kamera Studia (z niej rysuje Apex) */
  camera: StudioCamera;
  /** rysowanie na wierzchu sceny (strzałki edytora) */
  overlay?: (rend: ApexRenderer) => void;
  /** kopia kamery w Babylonie - tylko do zrzutu ekranu warstwy narzędzi */
  babylonCamera: ArcRotateCamera;
  view: WorldView;
  /** dane gry (funkcja, bo Studio może je podmienić) */
  data: () => WorldData;
  /** bok kratki siatki na ziemi (0 = siatka wyłączona) */
  gridStep: () => number;
}

export interface ApexViewport {
  /** miniaturka gry */
  thumbnail(width: number, height: number): Promise<string>;
  /** biały obrys klocka pod kursorem (null = brak); zawsze true - rysuje go Apex */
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
  registerWorldMeshes(rend, o.data().meshes);

  // ---------- Babylon jako przezroczysta warstwa narzędzi ----------
  const ghost = new StandardMaterial("apex-ghost", scene);
  ghost.disableColorWrite = true;
  // szkło i woda nie zasłaniają tego, co za nimi
  const ghostThin = new StandardMaterial("apex-ghost-thin", scene);
  ghostThin.disableColorWrite = true;
  ghostThin.disableDepthWrite = true;
  view.setOverlay(true);

  // ramki zaznaczenia rysuje Apex; Babylon tylko pamięta, które klocki je mają (showBoundingBox)
  scene.getBoundingBoxRenderer().enabled = false;
  let outlined: Mesh | null = null;
  const outline = (mesh: Mesh | null) => {
    outlined = mesh;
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
  const npcs = new Map<string, { model: ApexAvatar; char: unknown; anim: unknown; seen: number }>();
  /** to, co trzeba dorysować w każdej klatce (kamera jest już wtedy na miejscu) */
  let tools: { id: string; pos: V3 }[] = [];
  let labels: { text: string; pos: V3 }[] = [];
  let boxes: { rot: number[]; pos: V3; size: V3 }[] = [];
  let frameNo = 0;
  const syncParts = () => {
    frameNo++;
    tools = [];
    labels = [];
    boxes = [];
    const data = o.data();
    const byId = new Map(data.parts.map((p) => [p.id, p]));
    for (const [id, mesh] of view.meshes) {
      const p = byId.get(id);
      if (!p) continue;
      const npc = p.kind === "npc";
      const thin = npc || p.transparency > 0.001 || p.material === "glass" || p.kind === "water";
      const want = thin ? ghostThin : ghost;
      if (mesh.material !== want) mesh.material = want;
      if (!mesh.isVisible) continue;
      const m = (mesh as AbstractMesh).computeWorldMatrix().m;
      const sx = Math.abs(mesh.scaling.x), sy = Math.abs(mesh.scaling.y), sz = Math.abs(mesh.scaling.z);
      const kx = Math.hypot(m[0], m[1], m[2]) || 1, ky = Math.hypot(m[4], m[5], m[6]) || 1, kz = Math.hypot(m[8], m[9], m[10]) || 1;
      const rot = [m[0] / kx, m[4] / ky, m[8] / kz, m[1] / kx, m[5] / ky, m[9] / kz, m[2] / kx, m[6] / ky, m[10] / kz];
      const pos: V3 = [m[12], m[13], m[14]];
      if (mesh.showBoundingBox || mesh === outlined) boxes.push({ rot, pos, size: [sx, sy, sz] });
      if (p.kind === "pickup" && p.toolId && p.transparency < 0.999) tools.push({ id: p.toolId, pos: [pos[0], pos[1] + sy / 2 + 1.6, pos[2]] });
      if (p.label && !npc && p.transparency < 0.999) labels.push({ text: p.label, pos: [pos[0], pos[1] + sy / 2 + 1.6, pos[2]] });
      if (npc && p.transparency < 0.999) {
        const char = p.characterId ? data.characters.find((c) => c.id === p.characterId) : undefined;
        const anim = p.animId ? data.animations.find((a) => a.id === p.animId) : undefined;
        let n = npcs.get(id);
        if (!n) npcs.set(id, (n = { model: new ApexAvatar(rend, DEFAULT_AVATAR), char: null, anim: null, seen: 0 }));
        // edytory oddają nowy obiekt po każdej zmianie, więc wystarczy porównać odwołania (bez składania napisów co klatkę)
        if (n.char !== char || n.anim !== anim) {
          n.char = char;
          n.anim = anim;
          n.model.setCharacter(DEFAULT_AVATAR, char ?? null);
          n.model.playCustom(anim ?? null);
        }
        n.seen = frameNo;
        // postać stoi stopami na dole klocka
        n.model.x = pos[0];
        n.model.y = pos[1] - sy / 2;
        n.model.z = pos[2];
        n.model.ry = Math.atan2(rot[2], rot[8]);
      }
      // klocek postaci to tylko uchwyt do klikania - widać samą postać
      if (npc) continue;
      const sig = `${m[0]},${m[1]},${m[2]},${m[4]},${m[5]},${m[6]},${m[12]},${m[13]},${m[14]},${sx},${sy},${sz},${p.shape},${p.color},${p.material},${p.transparency},${p.kind},${p.texture?.length},${p.emitter},${p.emitterCfg ? JSON.stringify(p.emitterCfg) : ""}`;
      let s = shown.get(id);
      if (!s) shown.set(id, (s = { sig: "", seen: 0, emitter: false }));
      s.seen = frameNo;
      if (s.sig === sig) continue;
      s.sig = sig;
      rend.updatePart({ ...p, x: m[12], y: m[13], z: m[14], sx, sy, sz }, rot);
      if (p.emitter || s.emitter) {
        s.emitter = !!p.emitter;
        fx.setEmitter(id, p.emitter ?? null, pos, [sx, sy, sz], p.emitterCfg);
      }
    }
    for (const [id, s] of shown) {
      if (s.seen === frameNo) continue;
      rend.removePart(id);
      if (s.emitter) fx.setEmitter(id, null, [0, 0, 0], [1, 1, 1]);
      shown.delete(id);
    }
    for (const [id, n] of npcs) {
      if (n.seen === frameNo) continue;
      n.model.dispose();
      npcs.delete(id);
    }
    // teren w Babylonie też tylko do klikania pędzlem
    const t = view.terrain;
    if (t.mesh && t.mesh.material !== ghost) t.mesh.material = ghost;
    if (t.water && t.water.material !== ghostThin) t.water.material = ghostThin;
  };

  // ---------- napisy, siatka, ramki ----------
  const labelTex = new Map<string, { tex: WebGLTexture; w: number }>();
  const labelFor = (text: string) => {
    let l = labelTex.get(text);
    if (l) return l;
    const font = "bold 44px system-ui, sans-serif";
    const c = document.createElement("canvas");
    const probe = c.getContext("2d")!;
    probe.font = font;
    c.width = Math.min(1024, Math.ceil(probe.measureText(text).width) + 48);
    c.height = 72;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "rgba(10, 12, 20, 0.72)";
    ctx.beginPath();
    ctx.roundRect(2, 2, c.width - 4, c.height - 4, 22);
    ctx.fill();
    ctx.font = font;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ffffff";
    ctx.fillText(text, c.width / 2, c.height / 2 + 2);
    l = { tex: rend.makeTexture(c), w: c.width };
    labelTex.set(text, l);
    // przy edycji napisu powstaje tekstura na każdą wersję - stare zwalniamy
    if (labelTex.size > 200)
      for (const [k, v] of [...labelTex].slice(0, 50)) {
        rend.deleteTexture(v.tex);
        labelTex.delete(k);
      }
    return l;
  };

  /** siatka: kafel 10 x 10 kratek jako przezroczysta naklejka na ziemi */
  const FLAT = [1, 0, 0, 0, 0, -1, 0, 1, 0];
  let gridTex: WebGLTexture | null = null;
  const drawGrid = (at: V3) => {
    const step = o.gridStep();
    if (!step) return;
    if (!gridTex) {
      const c = h("canvas", { width: "512", height: "512" });
      const g = c.getContext("2d")!;
      g.fillStyle = "rgba(255,255,255,0.28)";
      for (let i = 0; i <= 10; i++) {
        const v = Math.min(510, Math.round(i * 51.2));
        g.fillRect(v, 0, 2, 512);
        g.fillRect(0, v, 512, 2);
      }
      gridTex = rend.makeTexture(c);
    }
    const tile = step * 10;
    const cx = Math.round(at[0] / tile) * tile, cz = Math.round(at[2] / tile) * tile;
    for (let i = -6; i < 6; i++) for (let k = -6; k < 6; k++) rend.drawDecal(gridTex, FLAT, [cx + (i + 0.5) * tile, 0.03, cz + (k + 0.5) * tile], tile, tile);
  };

  /** 12 krawędzi prostopadłościanu jako cienkie świecące listwy; grubość rośnie z odległością */
  const drawBoxEdges = (b: { rot: number[]; pos: V3; size: V3 }, eye: V3) => {
    const t = Math.max(0.03, Math.hypot(b.pos[0] - eye[0], b.pos[1] - eye[1], b.pos[2] - eye[2]) * 0.0016);
    for (let axis = 0; axis < 3; axis++) {
      const u = (axis + 1) % 3, v = (axis + 2) % 3;
      for (const su of [-0.5, 0.5])
        for (const sv of [-0.5, 0.5]) {
          const local: V3 = [0, 0, 0];
          local[u] = su * b.size[u];
          local[v] = sv * b.size[v];
          const size: V3 = [t, t, t];
          size[axis] = b.size[axis] + t;
          const p = apply3(b.rot, local);
          rend.drawBox("box", b.rot, [b.pos[0] + p[0], b.pos[1] + p[1], b.pos[2] + p[2]], size, [1, 1, 1], 1, MAT.neon);
        }
    }
  };

  const drawExtras = (eye: V3, target: V3, dt: number) => {
    for (const n of npcs.values()) {
      n.model.update(dt);
      n.model.draw();
    }
    const secs = performance.now() / 1000;
    for (const p of tools) {
      const def = o.data().tools.find((t) => t.id === p.id);
      if (def) drawTool(rend, cachedToolShape(def), rotY(secs * 1.6), [p.pos[0], p.pos[1] + Math.sin(secs * 2.5) * 0.25, p.pos[2]], 1.3);
    }
    for (const l of labels) {
      const { tex, w } = labelFor(l.text);
      // długie napisy mniejsze (najwyżej ~14 jednostek szerokości); tabliczka zawsze przodem do kamery
      const k = Math.min(0.028, 14 / w);
      rend.drawDecal(tex, lookRot([l.pos[0] - eye[0], l.pos[1] - eye[1], l.pos[2] - eye[2]]), l.pos, w * k, 72 * k);
    }
    drawGrid(target);
    for (const b of boxes) drawBoxEdges(b, eye);
    o.overlay?.(rend);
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
  const draw = (dt = 0) => {
    const e = camera.globalPosition, at = camera.target;
    const eye: V3 = [e.x, e.y, e.z], target: V3 = [at.x, at.y, at.z];
    fx.draw(rend);
    drawExtras(eye, target, dt);
    rend.followShadows(target);
    rend.render({ eye, target, fov: camera.fov, near: camera.minZ, far: camera.maxZ });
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
    draw(dt);
  });

  return {
    outline,
    async thumbnail(width, height) {
      const front = await CreateScreenshotUsingRenderTargetAsync(engine, o.babylonCamera, { width, height }, "image/png", 1, true);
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
      for (const n of npcs.values()) n.model.dispose();
      rend.dispose();
      under.remove();
    },
  };
}
