// Studio na silniku Apex: cały widoczny obraz (klocki, teren, świat z bloków, niebo, światło, NPC, napisy, narzędzia
// do podniesienia, siatka, ramki i obrys) rysuje Apex na płótnie pod spodem. Płótno nad nim jest przezroczyste i służy
// tylko do klikania (zdarzeń myszy i dotyku). Klocki bierzemy wprost z danych gry (StudioWorld) - bez żadnego silnika siatek.
import { registerWorldMeshes } from "../apex/worldMeshes.ts";
import { registerCustomTextures } from "../engine/partTextures.ts";
import { modelBounds } from "./gizmo.ts";
import { rotationMatrix } from "../../../shared/physics.ts";
import type { VoxelWorld } from "../../../shared/voxel.ts";
import { DEFAULT_AVATAR } from "../../../shared/catalog.ts";
import { findSkybox } from "../../../shared/skybox.ts";
import { TerrainGrid } from "../../../shared/terrain.ts";
import { DEFAULT_LIGHT, type WorldData } from "../../../shared/types.ts";
import { ApexAvatar } from "../apex/avatar.ts";
import { SurfaceGuis } from "../apex/surfaceGui.ts";
import { ApexRenderer } from "../apex/renderer.ts";
import { Particles } from "../apex/particles.ts";
import { TIERS, detectTier } from "../apex/quality.ts";
import { buildGrass, scatterTrees } from "../apex/nature.ts";
import { lookRot, rotY, type V3 } from "../apex/math.ts";
import { cachedToolShape, drawTool } from "../apex/toolModel.ts";
import { ChunkView } from "../apex/voxelApex.ts";
import { h } from "../ui/dom.ts";
import { drawBoxEdges } from "./overlayDraw.ts";
import type { StudioCamera } from "./studioCamera.ts";
import type { StudioMesh, StudioWorld } from "./studioWorld.ts";

export interface ApexViewportOptions {
  canvas: HTMLCanvasElement;
  /** kamera Studia (z niej rysuje Apex) */
  camera: StudioCamera;
  /** rysowanie na wierzchu sceny (strzałki edytora) */
  overlay?: (rend: ApexRenderer) => void;
  view: StudioWorld;
  /** dane gry (funkcja, bo Studio może je podmienić) */
  data: () => WorldData;
  /** bok kratki siatki na ziemi (0 = siatka wyłączona) */
  gridStep: () => number;
}

export interface ApexViewport {
  /** miniaturka gry (z Apexa, bez zaznaczeń, strzałek i innych narzędzi) */
  thumbnail(width: number, height: number): Promise<string>;
  /** chowa narzędzia na wierzchu sceny (ramki, strzałki, pierścień pędzla, kulki innych twórców) */
  overlayHidden: boolean;
  /** biały obrys klocka pod kursorem (null = brak) */
  /** obrys pod kursorem (cały model - kilka siatek) */
  outline(meshes: StudioMesh[] | null): void;
  /** zaznaczone modele: jedna ramka wokół całości */
  frameModels(models: StudioMesh[][]): void;
  /** jedna klatka: synchronizacja z danymi gry i rysowanie (dt w sekundach) */
  frame(dt: number): void;
  /** świat z bloków pod klockami (null = bez) */
  setVoxels(w: VoxelWorld | null): void;
  /** teren zmieniony w miejscu (pędzel) - przebuduj go w Apexie */
  terrainChanged(): void;
  dispose(): void;
}

/** null = brak WebGL2 (Apex wymaga WebGL2) */
export function attachApexViewport(o: ApexViewportOptions): ApexViewport | null {
  const { canvas, camera, view } = o;
  const under = h("canvas", { class: "studio-apex", "aria-hidden": "true", style: "position:absolute;inset:0;width:100%;height:100%;display:block" });
  let rend: ApexRenderer;
  try {
    rend = new ApexRenderer(under);
  } catch (e) {
    console.warn("Studio: Apex niedostępny", e);
    return null;
  }
  const surfaceGuis = new SurfaceGuis(rend);
  canvas.before(under);
  canvas.style.position = "relative";
  canvas.style.background = "transparent";
  rend.setQuality(TIERS[detectTier(rend.gl).start], true);
  const fx = new Particles();
  registerWorldMeshes(rend, o.data().meshes);
  registerCustomTextures(o.data().textures, () => {});
  const known = new Set(Object.keys(o.data().meshes ?? {}));

  // ramki zaznaczenia (showBoundingBox) i obrys pod kursorem rysuje Apex
  let outlined: StudioMesh[] | null = null;
  const outline = (meshes: StudioMesh[] | null) => {
    outlined = meshes;
  };
  let models: StudioMesh[][] = [];
  const frameModels = (list: StudioMesh[][]) => {
    models = list;
  };
  const modelBox = (meshes: StudioMesh[]) => {
    const b = modelBounds(meshes.map((m) => m.part));
    return { rot: rotationMatrix(0, 0, 0), pos: [b.x, b.y, b.z] as V3, size: [b.sx, b.sy, b.sz] as V3 };
  };

  // ---------- świat z bloków ----------
  let vox: ChunkView | null = null;
  let voxWorld: VoxelWorld | null = null;
  const setVoxels = (w: VoxelWorld | null) => {
    vox?.dispose();
    vox = null;
    voxWorld = w;
    if (w) vox = new ChunkView(rend, w);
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

  // ---------- niebo i światło ----------
  const applySky = () => rend.setSky(view.sky.color, findSkybox(view.sky.skybox));
  view.onTerrain = (g) => {
    grid = g;
    const now = performance.now();
    // przy malowaniu terenu przebudowa najwyżej co 100 ms, przyroda dopiero po chwili spokoju
    terrainAt ||= now + 100;
    natureAt = now + 400;
  };
  view.onSky = applySky;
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
  let overlayHidden = false;
  let frameNo = 0;
  const syncParts = () => {
    frameNo++;
    tools = [];
    labels = [];
    surfaceGuis.end();
    boxes = [];
    const data = o.data();
    registerCustomTextures(data.textures, () => {});
    // nowe siatki (Union, wgrany model)
    for (const id in data.meshes)
      if (!known.has(id)) {
        known.add(id);
        registerWorldMeshes(rend, { [id]: data.meshes[id] });
      }
    // klocki, które się kręcą (tylko wygląd), obracają się o 2 rad/s
    const spin = ((performance.now() / 1000) * 2 * 180) / Math.PI;
    for (const [id, mesh] of view.meshes) {
      // klocek „Wycina” pokazujemy jak Negate w Robloxie: czerwony i półprzezroczysty
      const p = mesh.part.negate ? { ...mesh.part, color: "#ff3b3b", transparency: 0.55 } : mesh.part;
      if (!mesh.isVisible || p.transparency >= 0.999) continue;
      const npc = p.kind === "npc";
      const sx = Math.abs(p.sx), sy = Math.abs(p.sy), sz = Math.abs(p.sz);
      const rx = p.rx ?? 0, rz = p.rz ?? 0, ry = p.spin ? p.ry + spin : p.ry;
      const rot = rotationMatrix(rx, ry, rz);
      const pos: V3 = [p.x, p.y, p.z];
      if (mesh.showBoundingBox || (outlined?.length === 1 && mesh === outlined[0])) boxes.push({ rot, pos, size: [sx, sy, sz] });
      if (p.kind === "pickup" && p.toolId) tools.push({ id: p.toolId, pos: [pos[0], pos[1] + sy / 2 + 1.6, pos[2]] });
      if (p.gui && !npc) surfaceGuis.draw(p, rot, pos);
      if (p.label && !npc) labels.push({ text: p.label, pos: [pos[0], pos[1] + sy / 2 + 1.6, pos[2]] });
      if (npc) {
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
      const sig = `${rot[0]},${rot[1]},${rot[2]},${rot[3]},${rot[4]},${rot[5]},${rot[6]},${rot[7]},${rot[8]},${p.x},${p.y},${p.z},${sx},${sy},${sz},${p.shape},${p.color},${p.material},${p.transparency},${p.kind},${p.texture?.length},${p.emitter},${p.emitterCfg ? JSON.stringify(p.emitterCfg) : ""}`;
      let s = shown.get(id);
      if (!s) shown.set(id, (s = { sig: "", seen: 0, emitter: false }));
      s.seen = frameNo;
      if (s.sig === sig) continue;
      s.sig = sig;
      rend.updatePart({ ...p, sx, sy, sz }, rot);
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
    if (overlayHidden) return;
    for (const b of boxes) drawBoxEdges(rend, b, eye);
    for (const m of models) drawBoxEdges(rend, modelBox(m), eye);
    if (outlined && outlined.length > 1) drawBoxEdges(rend, modelBox(outlined), eye);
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
  const frame = (dtIn?: number) => {
    const now = performance.now();
    const dt = dtIn ?? Math.min(0.1, (now - last) / 1000);
    last = now;
    syncParts();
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
    if (vox && voxWorld) vox.update(camera.target.x, camera.target.z);
    rend.time += dt;
    fx.update(dt);
    draw(dt);
  };

  return {
    outline,
    frameModels,
    frame,
    setVoxels,
    terrainChanged() {
      const now = performance.now();
      terrainAt ||= now + 100;
      natureAt = now + 400;
    },
    get overlayHidden() {
      return overlayHidden;
    },
    set overlayHidden(v: boolean) {
      overlayHidden = v;
    },
    async thumbnail(width, height) {
      const out = h("canvas", { width: String(width), height: String(height) });
      const g = out.getContext("2d")!;
      const was = overlayHidden;
      overlayHidden = true;
      try {
        // Apex rysuje w proporcjach miniaturki; płótno WebGL trzeba skopiować w tym samym zadaniu, w którym zostało narysowane
        rend.resize(width, height, 1);
        draw();
        g.drawImage(under, 0, 0, width, height);
      } finally {
        overlayHidden = was;
        size = "";
        fit();
        draw();
      }
      return out.toDataURL("image/jpeg", 0.85);
    },
    dispose() {
      vox?.dispose();
      view.onTerrain = view.onSky = undefined;
      for (const n of npcs.values()) n.model.dispose();
      rend.dispose();
      under.remove();
    },
  };
}
