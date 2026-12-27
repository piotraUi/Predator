// Synchronizacja drzewa z Apexem: każdy obiekt z postacią wizualną (klocki, światła, cząsteczki, teren, niebo, siatki, świat z bloków)
// jest rysowany na podstawie zdarzeń drzewa - przyrostowo (zmiana jednego klocka dotyka tylko jego), z jedną aktualizacją na klatkę.
import { type ChangeEvent, type Instance, type InstanceTree, type NodeJSON } from "../../../../shared/inst/index.ts";
import { findSkybox } from "../../../../shared/skybox.ts";
import { TerrainGrid } from "../../../../shared/terrain.ts";
import type { BlockWorldDef, Part } from "../../../../shared/types.ts";
import { VoxelWorld } from "../../../../shared/voxel.ts";
import { DEFAULT_AVATAR } from "../../../../shared/catalog.ts";
import type { PartMesh } from "../../../../shared/meshes.ts";
import { ApexAvatar } from "../../apex/avatar.ts";
import { buildGrass, scatterTrees } from "../../apex/nature.ts";
import { Particles, type FxKind } from "../../apex/particles.ts";
import { ApexRenderer } from "../../apex/renderer.ts";
import { ChunkView } from "../../apex/voxelApex.ts";
import { registerWorldMeshes } from "../../apex/worldMeshes.ts";
import { registerCustomTextures } from "../../engine/partTextures.ts";
import { isBasePart, isOnStage, partFrom } from "./partData.ts";
import { rotFromDeg, type Mat3, type V3 } from "./vmath.ts";

export interface Entry {
  inst: Instance;
  part: Part;
  rot: Mat3;
  /** promień kuli obejmującej klocek (szybkie odrzucanie przy klikaniu) */
  radius: number;
  light?: { color: string; range: number; brightness: number };
  emitter?: FxKind;
}

const rgb01 = (hex: string): [number, number, number] => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  const n = m ? parseInt(m[1], 16) : 0xffffff;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

export class SceneSync {
  /** klocki na scenie (id obiektu -> wpis); kolejność wstawiania */
  readonly entries = new Map<string, Entry>();
  /** wersja zmieniana przy każdej zmianie klocków - po niej widok wie, że trzeba odświeżyć ramki i obwiednie */
  version = 0;
  private dirty = new Set<string>();
  private spinners = new Set<string>();
  private lighted = new Set<string>();
  private npcs = new Map<string, ApexAvatar>();
  private known = new Set<string>();
  private meshDirty = true;
  private terrainAt = 1;
  private natureAt = 1;
  private envDirty = true;
  private voxDirty = true;
  private grid: TerrainGrid | null = null;
  private vox: ChunkView | null = null;
  private voxWorld: VoxelWorld | null = null;
  private treeIds: string[] = [];
  private envHourSet = 0;
  private off: (() => void)[] = [];
  /** czas w sekundach (do obrotu klocków „Kręci się”) */
  private clock = 0;

  constructor(private tree: InstanceTree, private rend: ApexRenderer, private fx: Particles) {
    this.off.push(tree.on((ev) => this.onChange(ev)));
    this.rebuildAll();
  }

  dispose() {
    this.off.forEach((f) => f());
    this.vox?.dispose();
    for (const n of this.npcs.values()) n.dispose();
    this.npcs.clear();
  }

  /** wszystko od nowa (start, wczytanie gry) */
  rebuildAll() {
    for (const id of this.entries.keys()) this.rend.removePart(id);
    this.entries.clear();
    this.dirty.clear();
    this.spinners.clear();
    this.lighted.clear();
    for (const i of this.tree.descendants(this.tree.service("Workspace"))) {
      if (isBasePart(i) && isOnStage(this.tree, i)) this.dirty.add(i.id);
    }
    this.meshDirty = this.envDirty = this.voxDirty = true;
    this.terrainAt = this.natureAt = 1;
  }

  // ---------- zdarzenia drzewa ----------
  private touch(id: string) {
    this.dirty.add(id);
  }
  private touchSubtree(i: Instance) {
    if (isBasePart(i)) this.touch(i.id);
    for (const c of i.children) this.touchSubtree(c);
  }
  private classEffect(className: string, parentId?: string) {
    switch (className) {
      case "PointLight":
      case "ParticleEmitter":
        if (parentId) this.touch(parentId);
        break;
      case "MeshAsset":
        this.meshDirty = true;
        break;
      case "Terrain":
        this.terrainAt ||= performance.now() + 80;
        this.natureAt = performance.now() + 400;
        break;
      case "BlockWorld":
        this.voxDirty = true;
        break;
      case "Lighting":
      case "Workspace":
        this.envDirty = true;
        this.natureAt ||= performance.now() + 100;
        break;
      case "TextureAsset":
        this.touchAllWith((p) => !!p.texture?.startsWith("img:"));
        break;
    }
  }
  private touchAllWith(pred: (p: Part) => boolean) {
    for (const [id, e] of this.entries) if (pred(e.part)) this.dirty.add(id);
  }
  private walkNode(n: NodeJSON, fn: (n: NodeJSON, parent?: NodeJSON) => void, parent?: NodeJSON) {
    fn(n, parent);
    for (const k of n.k ?? []) this.walkNode(k, fn, n);
  }
  private onChange(ev: ChangeEvent) {
    switch (ev.t) {
      case "create": {
        const root = this.tree.get(ev.node.id);
        if (root) this.touchSubtree(root);
        this.walkNode(ev.node, (n, p) => this.classEffect(n.c, p ? p.id : ev.parent));
        break;
      }
      case "destroy":
        this.walkNode(ev.node, (n, p) => {
          if (this.entries.has(n.id) || this.dirty.has(n.id)) this.touch(n.id);
          this.classEffect(n.c, p ? p.id : ev.parent);
        });
        break;
      case "prop": {
        const i = this.tree.get(ev.id);
        if (!i) break;
        if (isBasePart(i)) this.touch(i.id);
        else this.classEffect(i.className, i.parent?.id);
        if (i.className === "MeshAsset") this.touchAllWith((p) => !!p.mesh);
        break;
      }
      case "move": {
        const i = this.tree.get(ev.id);
        if (i) this.touchSubtree(i);
        break;
      }
      default:
        break;
    }
  }

  // ---------- jedna klatka ----------
  /** stosuje zebrane zmiany; wołać raz na klatkę przed rysowaniem */
  flush(now: number, dt: number) {
    this.clock += dt;
    if (this.meshDirty) this.syncMeshes();
    if (this.dirty.size) {
      this.version++;
      for (const id of this.dirty) this.syncPart(id);
      this.dirty.clear();
    }
    // klocki, które się kręcą (tylko wygląd): 2 rad/s
    if (this.spinners.size) {
      const spin = this.clock * 2 * (180 / Math.PI);
      for (const id of this.spinners) {
        const e = this.entries.get(id);
        if (!e) continue;
        const p = { ...e.part, ry: e.part.ry + spin };
        this.rend.updatePart(p, rotFromDeg([e.part.rx ?? 0, p.ry, e.part.rz ?? 0]));
      }
    }
    if (this.envDirty) this.syncEnvironment(now);
    else this.advanceDay(now);
    if (this.voxDirty) this.syncVoxels();
    if (this.terrainAt && now >= this.terrainAt) {
      this.terrainAt = 0;
      this.syncTerrain();
    }
    if (this.natureAt && now >= this.natureAt) {
      this.natureAt = 0;
      this.rebuildNature();
    }
    if (this.vox && this.voxWorld) this.vox.update(this.focusX, this.focusZ);
    for (const n of this.npcs.values()) {
      n.update(dt);
      n.draw();
    }
  }
  /** punkt, wokół którego ładują się bloki świata z bloków (ustawia widok) */
  focusX = 0;
  focusZ = 0;

  /** do 8 najbliższych świateł klocków na tę klatkę */
  addLights(eye: V3) {
    if (!this.lighted.size) return;
    const list: { e: Entry; d: number }[] = [];
    for (const id of this.lighted) {
      const e = this.entries.get(id);
      if (!e?.light) continue;
      list.push({ e, d: Math.hypot(e.part.x - eye[0], e.part.y - eye[1], e.part.z - eye[2]) });
    }
    list.sort((a, b) => a.d - b.d);
    for (const { e } of list.slice(0, 8)) {
      this.rend.addLight({ pos: [e.part.x, e.part.y, e.part.z], color: rgb01(e.light!.color), intensity: e.light!.brightness, range: e.light!.range });
    }
  }

  private syncPart(id: string) {
    const i = this.tree.get(id);
    if (!i || !isBasePart(i) || !isOnStage(this.tree, i)) {
      if (this.entries.delete(id)) this.removeVisual(id);
      return;
    }
    const part = partFrom(i);
    const rot = rotFromDeg(i.vec3("Rotation"));
    let e = this.entries.get(id);
    if (!e) this.entries.set(id, (e = { inst: i, part, rot, radius: 0 }));
    e.inst = i;
    e.part = part;
    e.rot = rot;
    e.radius = Math.hypot(part.sx, part.sy, part.sz) / 2;
    // dzieci: światło i cząsteczki
    e.light = undefined;
    e.emitter = undefined;
    let cfg: Part["emitterCfg"];
    for (const k of i.children) {
      if (k.className === "PointLight" && !e.light) e.light = { color: k.str("Color", "#ffffff"), range: k.num("Range", 12), brightness: k.num("Brightness", 1) };
      else if (k.className === "ParticleEmitter" && !e.emitter) {
        e.emitter = k.str("Preset", "fire") as FxKind;
        const c = k.get("Config");
        if (c && typeof c === "object" && !Array.isArray(c) && Object.keys(c).length) cfg = c as Part["emitterCfg"];
      }
    }
    if (e.light) this.lighted.add(id);
    else this.lighted.delete(id);
    if (part.spin) this.spinners.add(id);
    else this.spinners.delete(id);
    const pos: V3 = [part.x, part.y, part.z];
    this.fx.setEmitter(id, e.emitter ?? null, pos, [part.sx, part.sy, part.sz], cfg);

    const npc = part.kind === "npc";
    if (npc) {
      let n = this.npcs.get(id);
      if (!n) {
        try {
          this.npcs.set(id, (n = new ApexAvatar(this.rend, DEFAULT_AVATAR)));
        } catch {
          n = undefined;
        }
      }
      if (n) {
        n.x = part.x;
        n.y = part.y - part.sy / 2;
        n.z = part.z;
        n.ry = Math.atan2(rot[2], rot[8]);
      }
    } else if (this.npcs.has(id)) {
      this.npcs.get(id)!.dispose();
      this.npcs.delete(id);
    }
    // klocek „Wycina” jak Negate w Robloxie: czerwony i półprzezroczysty; klocek postaci to tylko uchwyt - widać postać
    const shown: Part = part.negate ? { ...part, color: "#ff3b3b", transparency: 0.55 } : npc ? { ...part, transparency: 1 } : part;
    this.rend.updatePart(shown, rot);
  }
  private removeVisual(id: string) {
    this.rend.removePart(id);
    this.fx.setEmitter(id, null);
    this.spinners.delete(id);
    this.lighted.delete(id);
    const n = this.npcs.get(id);
    if (n) {
      n.dispose();
      this.npcs.delete(id);
    }
  }

  // ---------- siatki i obrazy ----------
  private syncMeshes() {
    this.meshDirty = false;
    const meshes: Record<string, PartMesh> = {};
    for (const m of this.tree.ofClass("MeshAsset")) {
      const key = m.str("Key") || m.name;
      if (!key || !m.str("Positions")) continue;
      const col = m.get("Colors");
      meshes[key] = { p: m.str("Positions"), t: m.str("Triangles"), ...(Array.isArray(col) && col.length ? { c: col as [string, number][] } : {}) };
    }
    const fresh: Record<string, PartMesh> = {};
    for (const k in meshes) {
      const sig = k + "|" + meshes[k].p.length + "|" + meshes[k].t.length + "|" + (meshes[k].c ? JSON.stringify(meshes[k].c) : "");
      if (!this.known.has(sig)) {
        this.known.add(sig);
        fresh[k] = meshes[k];
      }
    }
    if (Object.keys(fresh).length) {
      try {
        registerWorldMeshes(this.rend, fresh);
      } catch (e) {
        console.warn("[studio3] siatka nie wczytała się:", e);
      }
      this.touchAllWith((p) => !!p.mesh);
    }
    const textures: Record<string, string> = {};
    for (const t of this.tree.ofClass("TextureAsset")) textures[t.str("Key") || t.name] = t.str("Data");
    registerCustomTextures(textures, () => this.touchAllWith((p) => !!p.texture?.startsWith("img:")));
  }

  // ---------- niebo, światło, pogoda ----------
  private syncEnvironment(now: number) {
    this.envDirty = false;
    this.envHourSet = now;
    const l = this.tree.service("Lighting");
    this.rend.setSky(l.str("SkyColor", "#8ec8ff"), findSkybox(l.str("Skybox")));
    this.rend.setLight(l.num("Brightness", 1), l.num("FogEnd"));
    const hour = l.num("ClockTime", -1);
    this.rend.setAtmosphere(hour >= 0 ? { hour, weather: l.str("Weather", "clear") as never, wind: l.num("Wind", 0.15) } : null);
  }
  private advanceDay(now: number) {
    const l = this.tree.service("Lighting");
    const cycle = l.num("DayLength");
    const hour0 = l.num("ClockTime", -1);
    if (cycle > 0 && hour0 >= 0) {
      const hour = ((((hour0 + ((now - this.envHourSet) / 1000 / cycle) * 24) % 24) + 24) % 24);
      this.rend.setAtmosphere({ hour, weather: l.str("Weather", "clear") as never, wind: l.num("Wind", 0.15) });
    }
  }

  // ---------- teren, trawa, drzewa ----------
  private syncTerrain() {
    const t = this.tree.findFirstChildWhichIsA(this.tree.service("Workspace"), "Terrain");
    let g: TerrainGrid | null = null;
    if (t && t.num("N") > 0 && t.str("Heights")) {
      try {
        g = TerrainGrid.decode({ n: t.num("N"), cell: t.num("Cell", 4), x: t.num("X"), z: t.num("Z"), h: t.str("Heights"), m: t.str("Materials"), ...(t.str("Water") ? { w: t.str("Water") } : {}) });
      } catch {
        g = null;
      }
    }
    this.grid = g;
    this.rend.setTerrain(g);
  }
  /** teren do liczenia trafień (promień) */
  get terrain() {
    return this.grid;
  }
  private rebuildNature() {
    for (const id of this.treeIds) this.rend.removePart(id);
    this.treeIds = [];
    const ws = this.tree.service("Workspace");
    const g = this.grid;
    this.rend.setGrass(g && ws.bool("Grass", true) ? buildGrass(g, 120_000) : []);
    const dens = ws.num("TreeDensity");
    if (g && dens > 0) {
      for (const t of scatterTrees(g, dens, () => false)) {
        this.rend.addPart(t, [1, 0, 0, 0, 1, 0, 0, 0, 1]);
        this.treeIds.push(t.id);
      }
    }
  }

  // ---------- świat z bloków ----------
  private syncVoxels() {
    this.voxDirty = false;
    this.vox?.dispose();
    this.vox = null;
    this.voxWorld = null;
    const bw = this.tree.findFirstChildWhichIsA(this.tree.service("Workspace"), "BlockWorld");
    if (!bw) return;
    const def: BlockWorldDef = {
      sx: bw.num("Sx", 128), sy: bw.num("Sy", 48), sz: bw.num("Sz", 128), size: bw.num("BlockSize", 5), seed: bw.num("Seed", 1),
      gen: bw.str("Gen", "hills") as BlockWorldDef["gen"], mode: bw.str("Mode", "survival") as BlockWorldDef["mode"], day: bw.num("DayLength"),
      mobs: bw.bool("Mobs", true), caves: bw.bool("Caves", true), trees: bw.bool("Trees", true),
    };
    if (bw.str("Edits")) def.edits = bw.str("Edits");
    try {
      this.voxWorld = new VoxelWorld(def);
      this.vox = new ChunkView(this.rend, this.voxWorld);
    } catch (e) {
      console.warn("[studio3] świat z bloków nie wczytał się:", e);
    }
  }
}
