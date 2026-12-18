// Studio - edytor świata: stawianie, przesuwanie i skalowanie klocków, skrypty i ustawienia gry.
import { onServerBreak } from "../ui/downScreen.ts";
import { makeUnion, separateUnion } from "../../../shared/csg.ts";
import { importModel } from "./meshImport.ts";
import type { IconName } from "../ui/icons.ts";
import { ic, modelThumb } from "./glyphs.ts";
import { Vec3 as Vector3 } from "./vec.ts";
import { StudioWorld, type StudioMesh } from "./studioWorld.ts";
import { toolIcon, TOOL_TYPE_LABELS } from "../../../shared/tools.ts";
import { openApexPreview } from "./apexPreview.ts";
import { attachApexViewport } from "./apexViewport.ts";
import { groundBelow, partUnderRay, projectPoint, screenRay } from "./picker.ts";
import type { GuiFace, PartGui, PartScreen, AnimDef, Atmosphere, CharacterDef, Nature, Part, PartKind, PartShape, ToolDef, WeatherId, WorldData, WorldInfo, WorldScript, WorldSound } from "../../../shared/types.ts";
import { MAX_PLAYERS_LIMIT, PART_EMITTERS, PART_TEXTURES, WEATHERS } from "../../../shared/types.ts";
import { MAX_TEXTURES, isImageLink, baseplate, makePart, MAX_PARTS, newId, spawnPart } from "../../../shared/world.ts";
import { allPlaces, findPlace, MAIN_PLACE, MAX_PLACES, placeOf } from "../../../shared/places.ts";
import { openGuiEditor } from "./guiEditor.ts";
import { chatFor, openAssistant, type AiHost } from "./aiAssistant.ts";
import { registerStudioMcp } from "./mcpBridge.ts";
import { tools3d } from "./aiTools3d.ts";
import { api, getServerUrl, type LibraryModel } from "../api.ts";
import { pluginsTab, type PluginHost } from "./plugins.ts";
import { desktop, pickDataUrl, pickFile, saveTextFile } from "../files.ts";
import { session } from "../state.ts";
import { fileNameFor, GAME_EXT, makeGameFile, parseGameFile, type GameMeta } from "../../../shared/gamefile.ts";
import { ask, h, isCompact, isTouch, logo, modal, toast } from "../ui/dom.ts";
import { openScriptEditor } from "./scriptEditor.ts";
import { openToolEditor } from "./toolEditor.ts";
import { openCharacterEditor } from "./characterEditor.ts";
import { openClothCreator } from "../ui/clothCreator.ts";
import { openAccessoryCreator } from "../ui/accessoryCreator.ts";
import { UGC_ACC_LIMITS, type UgcPart, type UgcShape } from "../../../shared/ugcItem.ts";
import { openAnimEditor } from "./animEditor.ts";
import { animTemplates, makeAnim } from "../../../shared/anim.ts";
import { clipToAnim, FOOD_ANIMS, TOOL_ANIMS } from "../../../shared/toolAnim.ts";
import { DEFAULT_AVATAR } from "../../../shared/catalog.ts";
import { CHAR_EXT, parseCharacterFile } from "../../../shared/gamefile.ts";
import { MAX_ANIMATIONS, MAX_CHARACTERS, MAX_MODEL_CHARS } from "../../../shared/world.ts";
import { lookRadPerPx } from "../engine/camera.ts";
import { StudioCamera } from "./studioCamera.ts";
import { StudioGizmo, modelBounds, scaleModel } from "./gizmo.ts";
import type { ApexRenderer } from "../apex/renderer.ts";
import { openSettings, settings } from "../settings.ts";
import { docTab, themeButton, useStudioTheme } from "../studioTheme.ts";
import { badgeEditor } from "./badgeEditor.ts";
import { terrainTool } from "./terrainTool.ts";
import { Collab, type Editor, type RemoteChange } from "./collab.ts";
import { openEditorsDialog } from "./editorsDialog.ts";
import { openThumbnailDialog } from "../ui/thumbnailDialog.ts";
import { TerrainGrid } from "../../../shared/terrain.ts";
import { genreSelect, productEditor } from "./productEditor.ts";
import { soundsLightEditor } from "./soundsEditor.ts";
import { soundProps, soundToolbox, stopPreview } from "./soundObjects.ts";
import { SKYBOXES } from "../../../shared/skybox.ts";
import { skyPreview } from "../engine/skyPaint.ts";
import { VoxelWorld } from "../../../shared/voxel.ts";
import { blocksEditor } from "./blocksEditor.ts";
import {
  behaviorIdOf,
  behaviorsOf,
  behaviorScript,
  BEHAVIORS,
  MODEL_BEHAVIOR,
  openGuide,
  renameInBehaviors,
  shouldShowGuide,
  TOOLBOX,
  TOOLBOX_CATS,
  type Behavior,
  type ToolboxModel,
} from "./toolbox.ts";

type Go = (screen: string, params?: Record<string, unknown>) => void;
type Tool = "select" | "move" | "scale" | "rotate";

/** szybkie kolory w panelu Właściwości */
const QUICK_COLORS = [
  "#f5f5f5", "#a3a2a5", "#1b1b1b", "#e53935", "#ff7043", "#ffb300", "#fdd835", "#7cb342",
  "#2e7d32", "#29b6f6", "#1e88e5", "#3949ab", "#8e24aa", "#ff66cc", "#8d6e63", "#5d4037",
];

const SHAPE_ICONS: Record<PartShape, IconName> = { box: "cube", sphere: "sphere", cylinder: "cylinder", wedge: "wedge", cornerwedge: "wedge", truss: "layers" };
const KIND_LABELS: Record<PartKind, string> = {
  normal: "Zwykły",
  spawn: "Spawn (start)",
  kill: "Zabija (lawa)",
  bounce: "Trampolina",
  pickup: "Narzędzie do podniesienia",
  npc: "Postać (NPC)",
  water: "Woda (pływanie)",
  seat: "Siedzenie / pojazd",
};

const snap = (v: number, step: number) => Math.round(v / step) * step;
const round = (v: number) => Math.round(v * 1000) / 1000;

/** Gra otwarta z pliku .pgame (bez serwera) */
export interface StudioFile {
  meta: GameMeta;
  data: WorldData;
  /** ścieżka pliku na dysku (aplikacja .exe) */
  path?: string;
  fileName?: string;
  dirty?: boolean;
}

/** Skąd pochodzi gra i gdzie ją zapisać */
interface Source {
  online: boolean;
  /** gra na serwerze - wspólna edycja z innymi twórcami */
  worldId?: number;
  /** jestem twórcą gry (nie współtwórcą) */
  owner?: boolean;
  published: boolean;
  save(meta: GameMeta, data: WorldData, published: boolean, thumbnail?: string): Promise<void>;
}

class SaveCancelled extends Error {}

export function studioScreen(
  root: HTMLElement,
  params: { worldId?: number; file?: StudioFile; loaded?: { info: WorldInfo; data: WorldData } },
  go: Go,
) {
  const canvas = h("canvas", { class: "studio-canvas" });
  const loading = h("div", { class: "loading" }, h("div", { class: "spinner" }), "Wczytywanie gry…");
  const viewport = h("div", { class: "studio-viewport" }, canvas, loading);
  const el = h("div", { class: "studio" }, viewport);
  root.append(el);
  // telefon: uproszczone Studio (mało przycisków, duże i zależne od tego, co zaznaczono)
  const syncSimple = () => el.classList.toggle("simple", isCompact());
  syncSimple();
  addEventListener("resize", syncSimple);

  let disposed = false;
  const cleanups: (() => void)[] = [];
  cleanups.push(() => removeEventListener("resize", syncSimple));

  const file = params.file;
  const exitScreen = () => (session.user ? go("home", { tab: "create" }) : go("offline"));
  if (file) {
    // gra z pliku - działa bez serwera
    let path = file.path;
    const src: Source = {
      online: false,
      published: false,
      async save(meta, data) {
        const saved = await saveTextFile(file.fileName ?? fileNameFor(meta.name, GAME_EXT), makeGameFile(meta, data), GAME_EXT, path);
        if (!saved) throw new SaveCancelled();
        if (desktop) path = saved;
        file.path = path;
      },
    };
    queueMicrotask(() => start({ ...file.meta }, file.data, src, file.dirty ?? false));
  } else {
    const worldId = params.worldId!;
    (params.loaded ? Promise.resolve(params.loaded) : api.getWorld(worldId))
      .then(({ info, data }) => {
        if (disposed) return;
        const src: Source = {
          online: true,
          worldId,
          owner: info.ownerId === session.user?.id,
          published: info.published,
          async save(meta, d, published, thumbnail) {
            const res = await api.saveWorld(worldId, { ...meta, published, data: d, thumbnail });
            // gra czeka na sprawdzenie przez moderację (serwer publikuje ją sam, gdy wszystko jest dobrze)
            if (res.moderation) toast(res.moderation);
            src.published = res.published;
          },
        };
        start({ name: info.name, description: info.description, maxPlayers: info.maxPlayers }, data, src, false);
      })
      .catch((e) => {
        toast(e.message, "error");
        exitScreen();
      });
  }

  function start(meta: GameMeta, data: WorldData, src: Source, startDirty: boolean) {
    loading.remove();
    let dirty = false;
    let doc: ReturnType<typeof docTab> | null = null;
    let selected: Part | null = null;
    /** zaznaczony dźwięk (obiekt dźwięku w Eksploratorze) - wtedy nie ma zaznaczonego klocka */
    let selSound: WorldSound | null = null;
    /** kilka zaznaczonych naraz (Shift + klik, ramka) - "selected" to główny z nich */
    let multi: Part[] = [];
    /** klocki schowane tylko w Studio (żeby dostać się do środka budynku) - nie zapisują się */
    const hiddenIds = new Set<string>();
    let showGridFloor = false;
    /** telefon: stuknięcie dodaje do zaznaczenia */
    let addMode = false;
    let tool: Tool = "move";
    /** miejsce (place) gry, które teraz edytujemy - na planszy są tylko jego klocki */
    let curPlace = MAIN_PLACE;
    const inPlace = (p: Part) => placeOf(p) === curPlace;
    /** nowy klocek stoi w edytowanym miejscu */
    const tagPlace = (p: Part) => {
      if (curPlace === MAIN_PLACE) delete p.place;
      else p.place = curPlace;
      return p;
    };
    const placeParts = () => data.parts.filter(inPlace);
    let gridStep = 1;
    const undo: string[] = [];
    const redo: string[] = [];

    const view = new StudioWorld({ skyColor: data.skyColor, skybox: data.skybox });
    view.setTools(data.tools);
    view.setCharacters(data.characters, data.animations);
    view.load(data.parts.filter((p) => placeOf(p) === MAIN_PLACE));
    view.setTerrain(TerrainGrid.decode(data.terrain));
    // świat z bloków (podgląd - budują go gracze w grze); rysuje go Apex
    let voxWorld: VoxelWorld | null = null;
    function loadVoxels() {
      voxWorld = data.blocks && curPlace === MAIN_PLACE ? new VoxelWorld(data.blocks) : null;
      apexView?.setVoxels(voxWorld);
    }

    // ---------- kamera ----------
    const camera = new StudioCamera();
    let apexOverlay: ((rend: ApexRenderer) => void) | null = null;
    // świat i strzałki rysuje Apex (jak w grze); płótno nad nim tylko łapie mysz i dotyk
    const apexView = attachApexViewport({ canvas, camera, overlay: (rend) => apexOverlay?.(rend), view, data: () => data, gridStep: () => (showGridFloor ? Math.max(1, gridStep) : 0) });
    if (!apexView) toast("Podgląd 3D wymaga WebGL2 - ta przeglądarka go nie ma", "error");
    cleanups.push(() => apexView?.dispose());
    loadVoxels();
    const vw0 = voxWorld as VoxelWorld | null;
    if (vw0) {
      const sp = vw0.spawn();
      camera.setTarget(new Vector3(sp.x, sp.y, sp.z));
      camera.radius = 90;
    }
    // środkowy przycisk myszy = przesuwanie widoku, kółko = zoom, na dotyku palec obraca, dwa palce przesuwają i przybliżają
    cleanups.push(camera.attach(canvas, { locked: () => gizmo.active }));

    // prawy przycisk: rozglądanie się w miejscu (jak w Roblox Studio) - kamera stoi, obraca się widok
    let looking: number | null = null;
    const onLookDown = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.button !== 2) return;
      looking = e.pointerId;
      canvas.setPointerCapture(e.pointerId);
    };
    const onLookMove = (e: PointerEvent) => {
      if (looking !== e.pointerId) return;
      const r = camera.radius;
      const dir = (a: number, b: number) => new Vector3(Math.cos(a) * Math.sin(b), Math.cos(b), Math.sin(a) * Math.sin(b));
      const eye = camera.target.add(dir(camera.alpha, camera.beta).scale(r));
      const k = lookRadPerPx();
      // mysz w prawo = obrót w prawo, mysz w górę = patrzymy w górę (jak w Roblox Studio)
      camera.alpha -= e.movementX * k;
      camera.beta = Math.min(Math.PI - 0.05, Math.max(0.05, camera.beta - e.movementY * k * (settings.invertY ? -1 : 1)));
      // punkt, na który patrzymy, przesuwa się tak, żeby kamera została w miejscu
      camera.target = eye.subtract(dir(camera.alpha, camera.beta).scale(r));
    };
    const onLookUp = (e: PointerEvent) => {
      if (looking === e.pointerId) looking = null;
    };
    // prędkość lotu kamerą (WASD) - nie zależy od przybliżenia; prawy przycisk + kółko ją zmienia (jak w Roblox Studio)
    let flySpeed = 50;
    const speedTip = h("div", { class: "studio-speed hidden" });
    let speedTipTimer = 0;
    const onWheelCapture = (e: WheelEvent) => {
      if (looking === null) return; // bez prawego przycisku kółko przybliża
      e.preventDefault();
      e.stopImmediatePropagation();
      flySpeed = Math.min(800, Math.max(5, flySpeed * (e.deltaY < 0 ? 1.2 : 1 / 1.2)));
      speedTip.textContent = `Prędkość kamery: ${Math.round(flySpeed)}`;
      speedTip.classList.remove("hidden");
      clearTimeout(speedTipTimer);
      speedTipTimer = window.setTimeout(() => speedTip.classList.add("hidden"), 1200);
    };
    canvas.addEventListener("wheel", onWheelCapture, { capture: true, passive: false });
    cleanups.push(() => canvas.removeEventListener("wheel", onWheelCapture, { capture: true }));
    canvas.addEventListener("pointerdown", onLookDown);
    canvas.addEventListener("pointermove", onLookMove);
    canvas.addEventListener("pointerup", onLookUp);
    canvas.addEventListener("pointercancel", onLookUp);
    cleanups.push(() => {
      canvas.removeEventListener("pointerdown", onLookDown);
      canvas.removeEventListener("pointermove", onLookMove);
      canvas.removeEventListener("pointerup", onLookUp);
      canvas.removeEventListener("pointercancel", onLookUp);
    });

    // ---------- strzałki (przesuwanie, skalowanie, obrót) ----------
    let rotStep = 15;
    const gizmo = new StudioGizmo({
      canvas,
      camera,
      tool: () => tool,
      selected: () => selected,
      members: () => selParts(),
      gridStep: () => gridStep,
      rotStep: () => rotStep,
      begin: () => pushUndo(),
      apply: (p) => view.apply(p),
      done: () => {
        changed();
        renderProps();
      },
    });
    cleanups.push(() => gizmo.dispose());
    /** rysuje strzałki w Apexie (na wierzchu sceny) */
    apexOverlay = (rend) => {
      gizmo.draw(rend);
      terrainPanel.draw(rend);
      const e = camera.globalPosition;
      collab?.draw(rend, [e.x, e.y, e.z]);
    };
    if (localStorage.getItem("predator.debug"))
      (window as unknown as { __studio: unknown }).__studio = { camera, gizmo, selectMany: (names: string[]) => selectMany(names.map((n) => data.parts.find((p) => p.name === n)!)), tool: () => tool, setTool: (x: Tool) => setTool(x), view, data, apexView, partAt: (x: number, y: number) => partAt(x, y)?.name, selNames: () => selParts().map((p) => p.name), addPart: (o: Partial<Part>) => addPart(o), project: (x: number, y: number, z: number) => { const cp = camera.globalPosition, tg = camera.target; return projectPoint([cp.x, cp.y, cp.z], [tg.x, tg.y, tg.z], camera.fov, canvas.clientWidth, canvas.clientHeight, [x, y, z]); }, select: (name: string) => select(data.parts.find((p) => p.name === name) ?? null) };

    // ---------- wybieranie ----------
    /** klocek pod kursorem (bez zablokowanych i schowanych) */
    const pickSkip = (p: Part) => hiddenIds.has(p.id) || !!p.locked;
    /** promień z punktu płótna (piksele CSS) */
    const rayAt = (x: number, y: number) => {
      const e = camera.globalPosition, t = camera.target;
      return screenRay([e.x, e.y, e.z], [t.x, t.y, t.z], camera.fov, canvas.clientWidth, canvas.clientHeight, x, y);
    };
    const partAt = (x: number, y: number) => partUnderRay(placeParts(), rayAt(x, y), pickSkip);
    // stuknięcie: lewy przycisk (albo palec) puszczony blisko miejsca, w którym go wciśnięto
    let tapDown: { id: number; x: number; y: number; t: number } | null = null;
    const onTapDown = (e: PointerEvent) => {
      tapDown = e.button === 0 && e.isPrimary ? { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() } : null;
    };
    const onTapUp = (e: PointerEvent) => {
      const d = tapDown;
      tapDown = null;
      if (!d || d.id !== e.pointerId || e.button !== 0) return;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6 || performance.now() - d.t > 800) return;
      const r = canvas.getBoundingClientRect();
      const p = partAt(e.clientX - r.left, e.clientY - r.top);
      const add = e.shiftKey || e.ctrlKey || e.metaKey || addMode;
      if (add) {
        if (p) select(p, true);
      } else select(p);
    };
    canvas.addEventListener("pointerdown", onTapDown);
    canvas.addEventListener("pointerup", onTapUp);
    cleanups.push(() => {
      canvas.removeEventListener("pointerdown", onTapDown);
      canvas.removeEventListener("pointerup", onTapUp);
    });

    // ramka zaznaczania: lewy przycisk przeciągnięty po pustym miejscu (jak w Roblox Studio)
    const marquee = h("div", { class: "studio-marquee hidden" });
    let box: { x0: number; y0: number; x1: number; y1: number; add: boolean; active: boolean; id: number } | null = null;
    const local = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const onBoxDown = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      if (gizmo.hovered) return;
      const p = local(e);
      if (partAt(p.x, p.y)) return;
      box = { x0: p.x, y0: p.y, x1: p.x, y1: p.y, add: e.shiftKey || e.ctrlKey || e.metaKey, active: false, id: e.pointerId };
    };
    const onBoxMove = (e: PointerEvent) => {
      if (!box || box.id !== e.pointerId) return;
      const p = local(e);
      box.x1 = p.x;
      box.y1 = p.y;
      if (!box.active && Math.hypot(box.x1 - box.x0, box.y1 - box.y0) > 10) box.active = true;
      if (!box.active) return;
      marquee.classList.remove("hidden");
      Object.assign(marquee.style, {
        left: Math.min(box.x0, box.x1) + "px",
        top: Math.min(box.y0, box.y1) + "px",
        width: Math.abs(box.x1 - box.x0) + "px",
        height: Math.abs(box.y1 - box.y0) + "px",
      });
    };
    const onBoxUp = (e: PointerEvent) => {
      if (!box || box.id !== e.pointerId) return;
      const b = box;
      box = null;
      marquee.classList.add("hidden");
      if (!b.active) return;
      const x0 = Math.min(b.x0, b.x1), x1 = Math.max(b.x0, b.x1), y0 = Math.min(b.y0, b.y1), y1 = Math.max(b.y0, b.y1);
      const cw = canvas.clientWidth, ch = canvas.clientHeight;
      const cp = camera.globalPosition, tg = camera.target;
      const eyeV: [number, number, number] = [cp.x, cp.y, cp.z], tgV: [number, number, number] = [tg.x, tg.y, tg.z];
      // zaznaczają się klocki, które w całości mieszczą się w ramce (wielka podłoga się nie łapie)
      const inside = data.parts.filter((p) => {
        if (p.locked || hiddenIds.has(p.id) || !inPlace(p)) return false;
        const b = bounds([p]);
        for (const cx of [b.x0, b.x1])
          for (const cy of [b.y0, b.y1])
            for (const cz of [b.z0, b.z1]) {
              const s2 = projectPoint(eyeV, tgV, camera.fov, cw, ch, [cx, cy, cz]);
              if (s2.z < camera.minZ || s2.z > camera.maxZ) return false;
              const sx = s2.x, sy = s2.y;
              if (sx < x0 || sx > x1 || sy < y0 || sy > y1) return false;
            }
        return true;
      });
      selectMany(b.add ? [...selRoots(), ...inside] : inside);
    };
    canvas.addEventListener("pointerdown", onBoxDown);
    window.addEventListener("pointermove", onBoxMove);
    window.addEventListener("pointerup", onBoxUp);
    cleanups.push(() => {
      canvas.removeEventListener("pointerdown", onBoxDown);
      window.removeEventListener("pointermove", onBoxMove);
      window.removeEventListener("pointerup", onBoxUp);
    });

    // obrys klocka pod kursorem (rysuje go Apex)
    let hovered: Part | null = null;
    const onHoverMove = (ev: PointerEvent) => {
      let next: Part | null = null;
      if (ev.pointerType === "mouse" && ev.buttons === 0 && !box) {
        const r = canvas.getBoundingClientRect();
        const p = partAt(ev.clientX - r.left, ev.clientY - r.top);
        if (p && !selParts().includes(p)) next = p;
      }
      if (next === hovered) return;
      hovered = next;
      // najechanie na część modelu obrysowuje cały model
      apexView?.outline(next ? meshesOf(groupOf(next)) : null);
    };
    canvas.addEventListener("pointermove", onHoverMove);
    cleanups.push(() => canvas.removeEventListener("pointermove", onHoverMove));

    /** części modelu (albo sam klocek) */
    function groupOf(p: Part) {
      return p.group ? data.parts.filter((x) => x.group === p.group) : [p];
    }
    /** zaznaczone "korzenie" (klocek albo jedna część modelu) */
    function selRoots(): Part[] {
      return multi.length ? multi : selected ? [selected] : [];
    }
    /** wszystkie zaznaczone klocki (z całymi modelami) */
    function selParts(): Part[] {
      const out = new Set<Part>();
      for (const r of selRoots()) for (const p of groupOf(r)) out.add(p);
      return [...out];
    }

    /** add = Shift / Ctrl + klik: dodaj albo usuń z zaznaczenia */
    function select(p: Part | null, add = false) {
      if (p) {
        selSound = null;
        stopPreview();
      }
      if (add && p) {
        const roots = selRoots();
        const inSel = roots.find((r) => r === p || (p.group && r.group === p.group));
        const next = inSel ? roots.filter((r) => r !== inSel) : [...roots, p];
        multi = next.length > 1 ? next : [];
        selected = next.at(-1) ?? null;
      } else {
        multi = [];
        selected = p;
      }
      showSelection();
      setTool(tool);
      renderProps();
      renderExplorer();
      updateStatus();
    }
    /** ramki zaznaczonych klocków i gizmo na głównym */
    function showSelection() {
      for (const m of view.meshes.values()) m.showBoundingBox = false;
      // model dostaje jedną ramkę wokół całości, pojedynczy klocek - swoją
      const models: StudioMesh[][] = [];
      for (const r of selRoots()) {
        const meshes = meshesOf(groupOf(r));
        if (meshes.length > 1) models.push(meshes);
        else for (const m of meshes) m.showBoundingBox = true;
      }
      apexView?.frameModels(models);
    }
    function meshesOf(list: Part[]) {
      return list.map((p) => view.meshes.get(p.id)).filter((m): m is StudioMesh => !!m);
    }
    /** zaznacza listę klocków (np. po ramce albo wklejeniu) */
    function selectMany(list: Part[]) {
      const roots: Part[] = [];
      for (const p of list) if (!roots.some((r) => r === p || (p.group && r.group === p.group))) roots.push(p);
      multi = roots.length > 1 ? roots : [];
      selected = roots.at(-1) ?? null;
      showSelection();
      setTool(tool);
      renderProps();
      renderExplorer();
      updateStatus();
    }

    /** podpowiedź na dole widoku - co teraz można zrobić */
    /** własny obraz na ścianach klocka (zmniejszony do 128×128, zapisany w grze) */
    async function uploadTexture(p: Part, upd: (fn: () => void) => void) {
      const f = await pickDataUrl([".png", ".jpg", ".jpeg", ".webp"]);
      if (!f) return;
      try {
        const img = new Image();
        await new Promise<void>((ok, bad) => ((img.onload = () => ok()), (img.onerror = () => bad(new Error("nie da się odczytać obrazu"))), (img.src = f.dataUrl)));
        const c = document.createElement("canvas");
        c.width = c.height = 128;
        c.getContext("2d")!.drawImage(img, 0, 0, 128, 128);
        const url = c.toDataURL("image/webp", 0.85);
        const dataUrl = url.startsWith("data:image/webp") ? url : c.toDataURL("image/png");
        const store = (data.textures ??= {});
        if (Object.keys(store).length >= MAX_TEXTURES) return toast(`Najwyżej ${MAX_TEXTURES} własnych obrazów w grze`, "error");
        const id = newId().replace(/[^a-z0-9]/gi, "").slice(0, 8) || "t" + Date.now().toString(36);
        store[id] = dataUrl;
        upd(() => (p.texture = "img:" + id));
        renderProps();
      } catch (e) {
        toast("Nie udało się wczytać obrazu: " + (e as Error).message, "error");
      }
    }

    /** połączenie klocka z innym (zawias, spaw, lina, sprężyna, przegub) - bez skryptu */
    function linkEditor(p: Part, upd: (fn: () => void) => void) {
      const l = p.link;
      const typeSel = h(
        "select",
        { onChange: (e: Event) => upd(() => ((v) => (v ? (p.link = { ...(p.link ?? { to: "" }), type: v as NonNullable<Part["link"]>["type"] }) : delete p.link))((e.target as HTMLSelectElement).value)) },
        h("option", { value: "" }, "Brak połączenia"),
        ...([["hinge", "Zawias (drzwi, kółko)"], ["weld", "Spaw (przyklejony)"], ["ball", "Przegub kulowy"], ["rope", "Lina"], ["spring", "Sprężyna"]] as const).map(([v, n]) => h("option", { value: v, selected: l?.type === v }, n)),
      );
      if (!l) return h("label", { class: "prop", title: "Łączy ten klocek z innym. Ruchomy musi być przynajmniej jeden (zaznacz „Fizyka”)." }, "Połączenie", typeSel);
      const field = (label: string, key: "length" | "stiffness" | "damping" | "speed", hint: string) =>
        h("label", { class: "prop", title: hint }, label, h("input", { type: "number", step: "1", value: l[key] === undefined ? "" : String(l[key]), onChange: (e: Event) => upd(() => ((v) => (v === "" ? delete l[key] : (l[key] = Number(v))))((e.target as HTMLInputElement).value)) }));
      const pivot = (i: 0 | 1 | 2, name: string) =>
        h("input", { type: "number", step: "0.5", placeholder: name, value: l.pivot ? String(l.pivot[i]) : "", onChange: (e: Event) => upd(() => ((l.pivot ??= [p.x, p.y, p.z])[i] = Number((e.target as HTMLInputElement).value) || 0)) });
      const axisSel = h(
        "select",
        { onChange: (e: Event) => upd(() => ((v) => (v === "y" ? delete l.axis : (l.axis = v === "x" ? [1, 0, 0] : [0, 0, 1])))((e.target as HTMLSelectElement).value)) },
        ...([["y", "Pionowa (drzwi)"], ["x", "Pozioma wzdłuż X"], ["z", "Pozioma wzdłuż Z (kółko)"]] as const).map(([v, n]) =>
          h("option", { value: v, selected: v === "y" ? !l.axis || (l.axis[1] !== 0) : v === "x" ? l.axis?.[0] !== 0 && l.axis?.[1] === 0 : l.axis?.[2] !== 0 && l.axis?.[1] === 0 }, n),
        ),
      );
      return h(
        "div",
        { class: "prop" },
        h("label", { class: "prop" }, "Połączenie", typeSel),
        h("label", { class: "prop", title: "Nazwa (albo id) klocka, do którego to jest przyczepione" }, "Do klocka", h("input", { type: "text", value: l.to, placeholder: "nazwa klocka", onChange: (e: Event) => upd(() => (l.to = (e.target as HTMLInputElement).value.trim().slice(0, 60))) })),
        l.type === "hinge" || l.type === "ball" ? h("div", { class: "prop" }, h("span", null, "Punkt obrotu (x, y, z)"), pivot(0, "x"), pivot(1, "y"), pivot(2, "z")) : "",
        l.type === "hinge" ? h("label", { class: "prop" }, "Oś zawiasu", axisSel) : "",
        l.type === "hinge" ? field("Silnik (stopnie/s)", "speed", "0 = swobodny zawias; dodatnie i ujemne kręcą w różne strony") : "",
        l.type === "rope" || l.type === "spring" ? field(l.type === "rope" ? "Długość liny" : "Długość sprężyny", "length", "puste = obecna odległość") : "",
        l.type === "spring" ? field("Sztywność", "stiffness", "domyślnie 100") : "",
        l.type === "spring" ? field("Tłumienie", "damping", "domyślnie 5") : "",
      );
    }

    function updateHint() {
      const k = (key: string, text: string) => [h("kbd", null, key), " " + text];
      const touch = isTouch();
      const parts: (string | Node)[][] = touch
        ? !selected
          ? [["Stuknij klocek albo ", h("b", null, ic("plus")), " dodaj model"], ["1 palec: obrót"], ["2 palce: przesuń i zoom"]]
          : tool === "scale"
            ? [["Ciągnij kulki, żeby zmienić rozmiar"]]
            : tool === "move"
              ? [["Ciągnij kolorowe strzałki"]]
              : [["Wybrano: ", h("b", null, selected.name)]]
        : !selected
        ? [
            ["Kliknij klocek, żeby go wybrać, albo ", h("b", null, "Dodaj"), " gotowy model"],
            k("Przeciągnij", "ramka"),
            k("Prawy przycisk", "rozglądanie"),
            k("WASD", "lot"),
            k("Kółko", "zoom"),
            k("Prawy + kółko", "prędkość"),
          ]
        : tool === "move"
          ? [[multi.length > 1 ? `Zaznaczono ${multi.length} - ciągnij strzałki, przesuwają się wszystkie` : selected.group ? "Model - ciągnij strzałki, przesuwa się cały" : "Ciągnij kolorowe strzałki, żeby przesunąć"], k("R", "obróć"), k("Ctrl+D", "kopia"), k("Shift+klik", "więcej"), k("?", "skróty")]
          : tool === "scale"
            ? selParts().length > 1
              ? [["Ciągnij kulkę - rośnie cały model"], k("Ctrl", "od środka"), k("2", "przesuwanie"), k("Ctrl+Z", "cofnij")]
              : [["Ciągnij kulkę - rośnie tylko w tę stronę"], k("Ctrl", "obie strony"), k("Shift", "proporcje"), k("2", "przesuwanie"), k("Ctrl+Z", "cofnij")]
            : [["Wybrano: ", h("b", null, selected.name)], k("2", "przesuń"), k("3", "skaluj"), k("R", "obróć")];
      hintBar.replaceChildren(...parts.map((x) => h("span", null, ...x)));
      updateFab();
    }

    function setTool(t: Tool) {
      tool = t;
      for (const b of toolbar.querySelectorAll<HTMLElement>("[data-tool]")) b.classList.toggle("active", b.dataset.tool === t);
      updateHint();
    }

    // ---------- zmiany i cofanie ----------
    // cofanie obejmuje klocki, teren i to, co zmienia asystent AI (skrypty, GUI, miejsca, narzędzia, ustawienia)
    const UNDO_KEYS = ["sounds", "scripts", "guis", "places", "startPlace", "tools", "badges", "skyColor", "skybox", "light", "atmosphere", "nature", "gore", "goreStyle", "textures", "gravity", "pvp", "genre", "playerCharacter"] as const;
    const snapshot = () => JSON.stringify({ parts: data.parts, terrain: data.terrain ?? null, extra: Object.fromEntries(UNDO_KEYS.map((k) => [k, data[k] ?? null])) });
    function pushUndo() {
      undo.push(snapshot());
      if (undo.length > 60) undo.shift();
      redo.length = 0;
    }
    function restore(json: string) {
      const selId = selected?.id;
      const multiIds = multi.map((p) => p.id);
      const snap = JSON.parse(json) as { parts: Part[]; terrain: WorldData["terrain"] | null; extra?: Record<string, unknown> };
      data.parts = snap.parts;
      if (snap.extra) {
        const before = JSON.stringify(UNDO_KEYS.map((k) => data[k] ?? null));
        for (const k of UNDO_KEYS) {
          const v = snap.extra[k];
          if (v === null || v === undefined) delete (data as unknown as Record<string, unknown>)[k];
          else (data as unknown as Record<string, unknown>)[k] = v;
        }
        if (before !== JSON.stringify(UNDO_KEYS.map((k) => data[k] ?? null))) {
          view.setTools(data.tools);
          renderScripts();
          renderTools();
          renderPlaces();
          applyPlaceSky();
          if (!allPlaces(data).some((x) => x.id === curPlace)) curPlace = MAIN_PLACE;
        }
      }
      const terrainChanged = JSON.stringify(snap.terrain ?? null) !== JSON.stringify(data.terrain ?? null);
      if (snap.terrain) data.terrain = snap.terrain;
      else delete data.terrain;
      if (terrainChanged) terrainPanel.reload();
      view.clear();
      view.load(placeParts());
      select(data.parts.find((p) => p.id === selId) ?? null);
      const again = multiIds.map((id) => data.parts.find((p) => p.id === id)).filter((p): p is Part => !!p);
      if (again.length > 1) selectMany(again);
      changed();
    }
    const doUndo = () => {
      const s = undo.pop();
      if (!s) return;
      redo.push(snapshot());
      restore(s);
    };
    const doRedo = () => {
      const s = redo.pop();
      if (!s) return;
      undo.push(snapshot());
      restore(s);
    };
    let collab: Collab | null = null;
    function changed() {
      collab?.changed();
      updateStatus();
      dirty = true;
      desktop?.setDirty(true);
      saveBtn.classList.add("unsaved");
      doc?.update();
    }

    // ---------- operacje na klockach ----------
    /** wysokość górnej powierzchni klocka pod (x, z) - patrząc z góry (teren się nie liczy) */
    function surfaceTop(x: number, z: number): number | null {
      const hit = groundBelow(placeParts(), null, x, z, 1000, (p) => hiddenIds.has(p.id) || p.transparency >= 0.999);
      return hit ? hit.point[1] : null;
    }
    function addPart(preset: Partial<Part>) {
      if (data.parts.length >= MAX_PARTS) return toast(`Maksymalnie ${MAX_PARTS} klocków`, "error");
      pushUndo();
      const t = camera.target;
      const sy = preset.sy ?? 1;
      const p = tagPlace(makePart({ ...preset, x: snap(t.x, 1), y: sy / 2, z: snap(t.z, 1) }));
      // postaw na klocku pod spodem, jeśli jest
      const top = surfaceTop(p.x, p.z);
      if (top !== null) p.y = round(top + sy / 2);
      data.parts.push(p);
      view.add(p);
      changed();
      select(p);
    }

    /** wolna nazwa: "Samochód", "Samochód 2", ... - zachowania działają po nazwie, więc każdy wstawiony model ma własną */
    function uniqueName(base: string) {
      const root = base.replace(/ \d+$/, "");
      if (!data.parts.some((p) => p.name === root)) return root;
      let n = 2;
      while (data.parts.some((p) => p.name === `${root} ${n}`)) n++;
      return `${root} ${n}`;
    }

    /** miejsce na model: przed kamerą, ale nie na innych rzeczach (np. na spawnie) */
    function freeSpot(defs: Partial<Part>[], cx: number, cz: number) {
      const ext = (d: Partial<Part>) => {
        const sx = d.sx ?? 4;
        const sz = d.sz ?? 2;
        const [hx, hz] = (d.ry ?? 0) % 180 ? [sz / 2, sx / 2] : [sx / 2, sz / 2];
        return { x0: (d.x ?? 0) - hx, x1: (d.x ?? 0) + hx, z0: (d.z ?? 0) - hz, z1: (d.z ?? 0) + hz };
      };
      const box = defs.map(ext).reduce((a, b) => ({ x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), z0: Math.min(a.z0, b.z0), z1: Math.max(a.z1, b.z1) }));
      // podłogi i duże płaskie klocki nie przeszkadzają - na nich się stawia
      const blockers = placeParts().filter((p) => p.kind === "spawn" || !(p.sy <= 1.2 && p.sx * p.sz > 150));
      const hits = (x: number, z: number) =>
        blockers.some((p) => {
          const e = ext(p);
          // ext() liczy już od środka klocka (p.x, p.z)
          return x + box.x0 < e.x1 + 1 && x + box.x1 > e.x0 - 1 && z + box.z0 < e.z1 + 1 && z + box.z1 > e.z0 - 1;
        });
      const step = Math.max(4, Math.ceil(Math.max(box.x1 - box.x0, box.z1 - box.z0)) + 2);
      for (let ring = 0; ring <= 8; ring++)
        for (let a = 0; a < (ring ? 8 : 1); a++) {
          const x = snap(cx + Math.round(Math.cos((a * Math.PI) / 4)) * ring * step, 1);
          const z = snap(cz + Math.round(Math.sin((a * Math.PI) / 4)) * ring * step, 1);
          if (!hits(x, z)) return { x, z };
        }
      return { x: snap(cx, 1), z: snap(cz, 1) };
    }

    /** gotowy model z Zestawu (kilka klocków naraz) przed kamerą, postawiony na tym, co jest pod spodem */
    function addModel(m: ToolboxModel) {
      const defs = m.parts();
      if (data.parts.length + defs.length > MAX_PARTS) return toast(`Maksymalnie ${MAX_PARTS} klocków`, "error");
      pushUndo();
      const { x: ox, z: oz } = freeSpot(defs, camera.target.x, camera.target.z);
      const base = surfaceTop(ox, oz) ?? 0;
      // wszystkie części modelu mają jedną nazwę - zachowanie (np. jazda) działa na cały model
      const name = uniqueName(defs.length > 1 ? m.name : (defs[0].name ?? m.name));
      const group = defs.length > 1 ? newId() : undefined;
      const made = defs.map((d) => {
        const sy = d.sy ?? 1;
        const p = tagPlace(makePart({ ...d, name, ...(group ? { group } : {}), x: round(ox + (d.x ?? 0)), y: round(base + (d.y ?? sy / 2)), z: round(oz + (d.z ?? 0)) }));
        data.parts.push(p);
        view.add(p);
        return p;
      });
      changed();
      select(made[0]);
      const behaviorId = MODEL_BEHAVIOR[m.id];
      const b = behaviorId ? BEHAVIORS.find((x) => x.id === behaviorId) : undefined;
      if (b) applyBehavior(b, made[0], false);
      toast(`Wstawiono: ${name}` + (b ? ` (${b.label})` : ""), "good");
    }

    type ToolboxTab = "models" | "sounds" | "plugins";
    const TOOLBOX_TABS: [ToolboxTab, string][] = [["models", "Modele"], ["sounds", "Dźwięki"], ["plugins", "Pluginy"]];
    let toolboxTab: ToolboxTab = "models";
    let modelFilter: "all" | "predator" | "community" | "mine" = "all";
    let modelQuery = "";
    let communityModels: LibraryModel[] | null = null;
    let communityLoading = false;
    function loadCommunityModels() {
      if (communityLoading || !session.user) return;
      communityLoading = true;
      api.models("", false).then((m) => (communityModels = m)).catch(() => (communityModels = [])).finally(() => ((communityLoading = false), renderToolbox()));
    }
    const pluginHost: PluginHost = {
      selection: () => selParts().map((p) => ({ name: p.name, shape: p.shape, x: p.x, y: p.y, z: p.z, sx: p.sx, sy: p.sy, sz: p.sz, color: p.color })),
      partCount: () => data.parts.length,
      addPart: (d) => {
        if (data.parts.length >= MAX_PARTS) return false;
        const p = tagPlace(makePart({ ...d, name: uniqueName(d.name ?? "Klocek") }));
        data.parts.push(p);
        view.add(p);
        return true;
      },
      importCharacter: () => importCharacter(),
      begin: () => pushUndo(),
      end: () => changed(),
    };

    /** wpis Zestawu: wbudowane modele należą do konta Predator, reszta do twórców z Biblioteki */
    function modelEntries() {
      const q = modelQuery.trim().toLowerCase();
      type Entry = { key: string; name: string; owner: string; mine: boolean; tile: () => HTMLElement; sort: string };
      const out: Entry[] = [];
      if (modelFilter === "all" || modelFilter === "predator") {
        for (const m of TOOLBOX)
          out.push({
            key: "b:" + m.cat + m.id, name: m.name, owner: "Predator", mine: false, sort: m.name,
            tile: () => h("button", { class: "tbx-item", title: m.name + " - Predator", onClick: () => (addModel(m), isCompact() && closePanels()) }, h("span", { class: "tbx-ic" }, modelThumb(m.parts())), h("span", { class: "tbx-name" }, m.name), h("span", { class: "tbx-owner official" }, "✔ Predator")),
          });
      }
      if (modelFilter !== "predator")
        for (const m of communityModels ?? []) {
          if (modelFilter === "mine" && !m.mine) continue;
          out.push({
            key: "c:" + m.id, name: m.name, owner: m.ownerName, mine: m.mine, sort: m.name,
            tile: () =>
              h(
                "button",
                {
                  class: "tbx-item",
                  title: `${m.name} - ${m.ownerName} (${m.parts} kl., użyto ${m.uses}×)`,
                  onClick: async () => {
                    try {
                      const d = await api.model(m.id);
                      paste({ v: 1, from: `Biblioteka: ${m.ownerName}`, name: d.name, parts: d.parts, behaviors: d.behaviors, tools: d.tools, characters: d.characters, animations: d.animations });
                      isCompact() && closePanels();
                    } catch (e) {
                      toast((e as Error).message, "error");
                    }
                  },
                },
                h("span", { class: "tbx-ic" }, m.icon),
                h("span", { class: "tbx-name" }, m.name),
                h("span", { class: "tbx-owner" }, m.ownerName),
              ),
          });
        }
      return out.filter((e) => !q || e.name.toLowerCase().includes(q) || e.owner.toLowerCase().includes(q)).sort((a, b) => a.sort.localeCompare(b.sort, "pl"));
    }

    function renderToolbox() {
      const menu = h("div", { class: "tbx-menu hidden" });
      const head = h(
        "div",
        { class: "tbx-tabhead" },
        h("button", { class: "tbx-tabbtn", title: "Zmień zakładkę Zestawu", onClick: () => menu.classList.toggle("hidden") }, TOOLBOX_TABS.find((t) => t[0] === toolboxTab)![1], " ▾"),
        menu,
      );
      for (const [id, label] of TOOLBOX_TABS)
        menu.append(h("button", { class: "tbx-menu-item" + (id === toolboxTab ? " active" : ""), onClick: () => ((toolboxTab = id), renderToolbox()) }, label));
      if (toolboxTab === "sounds") return toolboxBody.replaceChildren(head, ...soundToolbox({ sounds: () => data.sounds ?? [], onAdd: addSound }));
      if (toolboxTab === "plugins") return toolboxBody.replaceChildren(head, pluginsTab(pluginHost, () => renderExplorer()));
      if (communityModels === null) loadCommunityModels();
      const clip = readClip();
      const search = h("input", { type: "search", class: "explorer-search", placeholder: "Szukaj modeli lub twórców…", value: modelQuery }) as HTMLInputElement;
      const grid = h("div", { class: "tbx-grid" });
      const fill = () => {
        const items = modelEntries();
        grid.replaceChildren(
          ...items.map((e) => e.tile()),
          ...(modelFilter === "all" || modelFilter === "predator" ? [h("button", { class: "tbx-item", title: "Złote pole z bronią albo narzędziem", onClick: () => (addPickup(), isCompact() && closePanels()) }, h("span", { class: "tbx-ic" }, ic("sword", 28)), h("span", { class: "tbx-name" }, "Broń do podniesienia"), h("span", { class: "tbx-owner official" }, "✔ Predator"))] : []),
        );
        if (!items.length) grid.append(h("div", { class: "muted" }, communityLoading ? "Ładowanie…" : "Nic nie znaleziono."));
      };
      search.addEventListener("input", () => ((modelQuery = search.value), fill()));
      const chips = h(
        "div",
        { class: "pv-chips" },
        ...([["all", "Wszystko"], ["predator", "Predator"], ["community", "Społeczność"], ["mine", "Moje"]] as const).map(([id, label]) =>
          h("button", { class: "pv-chip" + (modelFilter === id ? " active" : ""), onClick: () => ((modelFilter = id), renderToolbox()) }, label),
        ),
      );
      fill();
      toolboxBody.replaceChildren(
        head,
        search,
        chips,
        h("button", { class: "btn small lib-open", onClick: () => openLibrary() }, ic("book", 14), "Biblioteka modeli"),
        clip
          ? h("button", { class: "btn small clip-paste", title: "Ctrl+V", onClick: () => (paste(), isCompact() && closePanels()) }, `Wklej: ${clip.name}`, clip.from && clip.from !== meta.name ? h("span", { class: "muted" }, ` (z „${clip.from}”)`) : "")
          : "",
        grid,
      );
    }

    /** nowy dźwięk w grze (z biblioteki, własnego pliku albo linku) - od razu zaznaczony do ustawienia */
    function addSound(s: WorldSound) {
      pushUndo();
      (data.sounds ??= []).push(s);
      select(null);
      selSound = s;
      renderProps();
      renderExplorer();
      changed();
      toast(`Dodano dźwięk: ${s.name}. Ustaw „Gra od razu” i „Pętla” we Właściwościach`, "good");
    }
    function removeSound(s: WorldSound) {
      pushUndo();
      data.sounds = (data.sounds ?? []).filter((x) => x !== s);
      if (!data.sounds.length) delete data.sounds;
      if (data.music === s.name) delete data.music;
      if (selSound === s) selSound = null;
      stopPreview();
      renderProps();
      renderExplorer();
      changed();
    }

    /** zachowanie: zmiana typu klocka albo gotowy skrypt Lua */
    function applyBehavior(b: Behavior, p: Part, announce = true) {
      if (b.kind) {
        pushUndo();
        p.kind = b.kind;
        if (b.kind === "water") p.collide = false;
        view.apply(p);
        changed();
        renderProps();
        renderExplorer();
        if (announce) toast(`${p.name}: ${b.label}`, "good");
        return;
      }
      if (behaviorsOf(data.scripts, p.name).some((s) => behaviorIdOf(s) === b.id)) return toast("Ten klocek już to ma", "info");
      let target: string | undefined;
      if (b.id === "teleport") {
        // cel teleportu - nowy klocek obok
        target = p.name + " cel";
        if (!data.parts.some((x) => x.name === target)) {
          const tp = tagPlace(makePart({ name: target, shape: p.shape, x: round(p.x + 20), y: p.y, z: p.z, sx: p.sx, sy: p.sy, sz: p.sz, color: "#b388ff", material: "neon" }));
          data.parts.push(tp);
          view.add(tp);
        }
      }
      data.scripts.push(behaviorScript(b, p.name, target));
      changed();
      renderScripts();
      renderProps();
      renderExplorer();
      if (announce) toast(`${b.label} - gotowe! Sprawdź przyciskiem Testuj`, "good");
    }

    /**
     * Kopie zaznaczonych klocków / modeli przesunięte o (dx, dy, dz). Każda kopia dostaje własną nazwę
     * i własne zachowania (jak przy zwykłym duplikowaniu).
     */
    function cloneRoots(roots: Part[], dx: number, dy: number, dz: number): Part[] {
      const made: Part[] = [];
      for (const root of roots) {
        const members = groupOf(root);
        const name = uniqueName(root.name);
        const group = root.group ? newId() : undefined;
        for (const m of members) {
          const c: Part = { ...m, id: newId(), name, x: round(m.x + dx), y: round(m.y + dy), z: round(m.z + dz) };
          if (group) c.group = group;
          data.parts.push(c);
          view.add(c);
          if (m === root) made.push(c);
        }
        for (const sc of behaviorsOf(data.scripts, root.name)) {
          const b = BEHAVIORS.find((x) => x.id === behaviorIdOf(sc));
          if (b?.lua) data.scripts.push(behaviorScript(b, name, b.id === "teleport" ? root.name + " cel" : undefined));
        }
      }
      return made;
    }
    /** zasięg zaznaczonych klocków (min / max w każdej osi) */
    function bounds(parts: Part[]) {
      const ext = (p: Part) => {
        const [hx, hz] = (p.ry ?? 0) % 180 ? [p.sz / 2, p.sx / 2] : [p.sx / 2, p.sz / 2];
        return { x0: p.x - hx, x1: p.x + hx, y0: p.y - p.sy / 2, y1: p.y + p.sy / 2, z0: p.z - hz, z1: p.z + hz };
      };
      return parts.map(ext).reduce((a, b) => ({
        x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1), z0: Math.min(a.z0, b.z0), z1: Math.max(a.z1, b.z1),
      }));
    }

    function duplicate() {
      if (!selected) return;
      if (multi.length > 1) {
        if (data.parts.length + selParts().length > MAX_PARTS) return toast(`Maksymalnie ${MAX_PARTS} klocków`, "error");
        pushUndo();
        // kopia stoi dokładnie tam, gdzie oryginał (jak w Roblox Studio)
        const made = cloneRoots(multi, 0, 0, 0);
        renderScripts();
        changed();
        return selectMany(made);
      }
      pushUndo();
      const old = selected;
      const members = groupOf(old);
      const name = uniqueName(old.name);
      // kopia stoi dokładnie tam, gdzie oryginał (jak w Roblox Studio)
      const group = old.group ? newId() : undefined;
      const copies = members.map((m) => ({
        ...m,
        id: newId(),
        name,
        ...(group ? { group } : {}),
      }));
      for (const c of copies) {
        data.parts.push(c);
        view.add(c);
      }
      // kopia dostaje te same zachowania (własne skrypty)
      for (const sc of behaviorsOf(data.scripts, old.name)) {
        const b = BEHAVIORS.find((x) => x.id === behaviorIdOf(sc));
        if (b?.lua) data.scripts.push(behaviorScript(b, name, b.id === "teleport" ? old.name + " cel" : undefined));
      }
      renderScripts();
      changed();
      select(copies[members.indexOf(old)] ?? copies[0]);
    }

    // ---------- schowek: kopiowanie klocków i modeli między grami ----------
    const CLIP_KEY = "predator.clipboard";
    interface Clip {
      v: 1;
      from: string;
      name: string;
      parts: Part[];
      behaviors: string[];
      tools: ToolDef[];
      characters: CharacterDef[];
      animations: AnimDef[];
      /** kilka różnych klocków / modeli: każdy zachowuje swoją nazwę (i swoje zachowania) */
      names?: Record<string, string[]>;
    }
    const readClip = (): Clip | null => {
      try {
        const c = JSON.parse(localStorage.getItem(CLIP_KEY) ?? "null") as Clip | null;
        return c && c.v === 1 && Array.isArray(c.parts) && c.parts.length ? c : null;
      } catch {
        return null;
      }
    };
    /** kopiuje zaznaczony klocek / model razem z narzędziami, postaciami, animacjami i zachowaniami */
    function copySelection() {
      if (!selected) return toast("Najpierw zaznacz klocek albo model", "info");
      const members = selParts();
      const many = new Set(members.map((m) => m.name)).size > 1;
      const toolIds = new Set(members.map((m) => m.toolId).filter(Boolean));
      const charIds = new Set(members.map((m) => m.characterId).filter(Boolean));
      const animIds = new Set(members.map((m) => m.animId).filter(Boolean));
      const clip: Clip = {
        v: 1,
        from: meta.name,
        name: many ? `${selRoots().length} obiektów` : selected.name,
        parts: structuredClone(members),
        behaviors: behaviorsOf(data.scripts, selected.name).map((sc) => behaviorIdOf(sc)).filter((x): x is string => !!x),
        ...(many
          ? {
              names: Object.fromEntries(
                [...new Set(members.map((m) => m.name))].map((n) => [n, behaviorsOf(data.scripts, n).map((sc) => behaviorIdOf(sc)).filter((x): x is string => !!x)]),
              ),
            }
          : {}),
        tools: data.tools.filter((t) => toolIds.has(t.id)),
        characters: data.characters.filter((c) => charIds.has(c.id)),
        animations: data.animations.filter((a) => animIds.has(a.id)),
      };
      try {
        localStorage.setItem(CLIP_KEY, JSON.stringify(clip));
      } catch {
        return toast("Za duży model, żeby go skopiować", "error");
      }
      renderToolbox();
      toast(`Skopiowano: ${clip.name}${members.length > 1 ? ` (${members.length} klocków)` : ""}. Wklej w dowolnej grze: Ctrl+V`, "good");
    }
    /** wkleja ze schowka przed kamerą (także model skopiowany w innej grze albo z Biblioteki) */
    function paste(fromLibrary?: Clip) {
      const clip = fromLibrary ?? readClip();
      if (!clip) return toast("Schowek jest pusty - skopiuj coś (Ctrl+C)", "info");
      if (data.parts.length + clip.parts.length > MAX_PARTS) return toast(`Maksymalnie ${MAX_PARTS} klocków`, "error");
      pushUndo();
      // środek modelu -> punkt przed kamerą, na tym, co jest pod spodem
      const cx = clip.parts.reduce((a, p) => a + p.x, 0) / clip.parts.length;
      const cz = clip.parts.reduce((a, p) => a + p.z, 0) / clip.parts.length;
      const minY = Math.min(...clip.parts.map((p) => p.y - p.sy / 2));
      const defs = clip.parts.map((p) => ({ ...p, x: p.x - cx, z: p.z - cz }));
      const { x: ox, z: oz } = freeSpot(defs, camera.target.x, camera.target.z);
      const base = surfaceTop(ox, oz) ?? 0;
      const name = uniqueName(clip.name);
      const group = clip.parts.length > 1 ? newId() : undefined;
      // kilka obiektów: każdy z własną (wolną) nazwą, modele dostają nowe id grup
      const newNames = new Map<string, string>();
      const newGroups = new Map<string, string>();
      // narzędzia, postacie i animacje, których ta gra jeszcze nie ma
      for (const t of clip.tools) if (!data.tools.some((x) => x.id === t.id)) data.tools.push(t);
      for (const c of clip.characters) if (!data.characters.some((x) => x.id === c.id)) data.characters.push(c);
      for (const a of clip.animations) if (!data.animations.some((x) => x.id === a.id)) data.animations.push(a);
      const made = defs.map((d) => {
        const p: Part = tagPlace({ ...d, id: newId(), name, x: round(ox + d.x), y: round(base + (d.y - minY)), z: round(oz + d.z) });
        if (clip.names) {
          if (!newNames.has(d.name)) newNames.set(d.name, uniqueName(d.name));
          p.name = newNames.get(d.name)!;
          if (d.group) {
            if (!newGroups.has(d.group)) newGroups.set(d.group, newId());
            p.group = newGroups.get(d.group)!;
          } else delete p.group;
        } else if (group) p.group = group;
        else delete p.group;
        data.parts.push(p);
        view.add(p);
        return p;
      });
      const behaviorsFor = clip.names ? [...newNames].map(([from, to]) => [to, clip.names![from] ?? []] as const) : [[name, clip.behaviors] as const];
      for (const [n, ids] of behaviorsFor)
        for (const id of ids) {
          const b = BEHAVIORS.find((x) => x.id === id);
          if (b?.lua) data.scripts.push(behaviorScript(b, n));
        }
      view.setTools(data.tools);
      view.setCharacters(data.characters, data.animations);
      renderScripts();
      renderTools();
      renderCharacters();
      renderAnimations();
      changed();
      if (clip.names) selectMany(made);
      else select(made[0]);
      toast(`Wklejono: ${clip.names ? clip.name : name}${clip.from && clip.from !== meta.name ? ` (z gry „${clip.from}”)` : ""}`, "good");
    }

    // ---------- biblioteka modeli (wspólna dla wszystkich twórców) ----------
    const LIB_ICONS = ["📦", "🏠", "🌳", "🚗", "🪑", "🏰", "🗼", "⛲", "🚀", "🐉", "🎡", "🍕", "⚔️", "💎", "🧱", "🌋"];
    function shareModel() {
      if (!selected) return toast("Najpierw zaznacz klocek albo model", "info");
      if (!session.user) return toast("Zaloguj się na serwerze, żeby udostępnić model", "error");
      const members = groupOf(selected);
      const name = h("input", { value: selected.name, maxLength: 40 });
      let icon = members.some((m) => m.vehicle) ? "🚗" : members.some((m) => m.kind === "seat") ? "🪑" : "📦";
      const icons = h("div", { class: "lib-icons" });
      const drawIcons = () =>
        icons.replaceChildren(...LIB_ICONS.map((e) => h("button", { class: "lib-icon" + (e === icon ? " active" : ""), onClick: () => ((icon = e), drawIcons()) }, e)));
      drawIcons();
      const close = modal(
        "Udostępnij w Bibliotece",
        h(
          "div",
          { class: "form" },
          h("p", { class: "muted", style: "margin:0;font-size:13px" }, `Każdy twórca będzie mógł wstawić ten model (${members.length} ${members.length === 1 ? "klocek" : "klocków"}) do swojej gry - razem z narzędziami, postaciami i zachowaniami.`),
          h("label", null, "Nazwa", name),
          h("div", null, "Ikonka", icons),
        ),
        [
          { label: "Anuluj", onClick: () => close() },
          {
            label: "Udostępnij",
            kind: "primary",
            onClick: async () => {
              const toolIds = new Set(members.map((m) => m.toolId).filter(Boolean));
              const charIds = new Set(members.map((m) => m.characterId).filter(Boolean));
              const animIds = new Set(members.map((m) => m.animId).filter(Boolean));
              try {
                await api.shareModel(name.value.trim() || selected!.name, icon, {
                  parts: members,
                  tools: data.tools.filter((t) => toolIds.has(t.id)),
                  characters: data.characters.filter((c) => charIds.has(c.id)),
                  animations: data.animations.filter((a) => animIds.has(a.id)),
                  behaviors: behaviorsOf(data.scripts, selected!.name).map((sc) => behaviorIdOf(sc)).filter(Boolean),
                });
                close();
                toast("Model jest w Bibliotece - inni twórcy mogą go wstawić", "good");
              } catch (e) {
                toast((e as Error).message, "error");
              }
            },
          },
        ],
      );
    }
    function openLibrary() {
      if (!session.user) return toast("Biblioteka działa po zalogowaniu na serwerze", "error");
      const search = h("input", { type: "search", placeholder: "Szukaj modeli (dom, drzewo, auto…)" });
      let mine = false;
      const tabs = h("div", { class: "pv-chips" });
      const list = h("div", { class: "lib-grid" }, h("div", { class: "muted" }, "Ładowanie…"));
      let seq = 0;
      const load = async () => {
        const my = ++seq;
        tabs.replaceChildren(
          h("button", { class: "pv-chip" + (!mine ? " active" : ""), onClick: () => ((mine = false), load()) }, "Wszystkie"),
          h("button", { class: "pv-chip" + (mine ? " active" : ""), onClick: () => ((mine = true), load()) }, "Moje"),
        );
        try {
          const items = await api.models(search.value.trim(), mine);
          if (my !== seq) return;
          list.replaceChildren(
            ...(items.length
              ? items.map((m) =>
                  h(
                    "div",
                    { class: "lib-card" },
                    h("div", { class: "lib-card-ic" }, m.icon),
                    h("b", null, m.name),
                    h("div", { class: "muted small" }, `${m.ownerName} · ${m.parts} kl. · użyto ${m.uses}×`),
                    h(
                      "div",
                      { class: "lib-card-actions" },
                      h(
                        "button",
                        {
                          class: "btn small primary",
                          onClick: async () => {
                            try {
                              const d = await api.model(m.id);
                              close();
                              paste({ v: 1, from: `Biblioteka: ${m.ownerName}`, name: d.name, parts: d.parts, behaviors: d.behaviors, tools: d.tools, characters: d.characters, animations: d.animations });
                            } catch (e) {
                              toast((e as Error).message, "error");
                            }
                          },
                        },
                        "Wstaw",
                      ),
                      m.mine
                        ? h(
                            "button",
                            {
                              class: "btn small danger",
                              title: "Usuń z Biblioteki",
                              onClick: async () => {
                                if (!(await ask(`Usunąć „${m.name}” z Biblioteki?`, "Usuń", "Anuluj", true))) return;
                                await api.deleteModel(m.id).catch(() => {});
                                load();
                              },
                            },
                            ic("trash"),
                          )
                        : "",
                    ),
                  ),
                )
              : [h("div", { class: "muted" }, mine ? "Nie udostępniłeś jeszcze żadnego modelu. Zaznacz model i kliknij „Udostępnij”." : "Nic nie znaleziono.")]),
          );
        } catch (e) {
          if (my === seq) list.replaceChildren(h("div", { class: "form-error" }, (e as Error).message));
        }
      };
      let t = 0;
      search.addEventListener("input", () => (clearTimeout(t), (t = window.setTimeout(load, 300))));
      const close = modal("Biblioteka modeli", h("div", { class: "lib" }, search, tabs, list));
      load();
    }

    function remove() {
      if (!selected) return;
      pushUndo();
      const ids = new Set(selParts().map((p) => p.id));
      data.parts = data.parts.filter((p) => !ids.has(p.id));
      for (const id of ids) view.remove(id);
      changed();
      select(null);
    }

    function rotate() {
      if (!selected) return;
      pushUndo();
      const members = selParts();
      // model obraca się wokół swojego środka (tak jak obraca się klocek: x' = z, z' = -x)
      const cx = members.reduce((a, m) => a + m.x, 0) / members.length;
      const cz = members.reduce((a, m) => a + m.z, 0) / members.length;
      for (const m of members) {
        if (members.length > 1) {
          const dx = m.x - cx;
          const dz = m.z - cz;
          m.x = round(cx + dz);
          m.z = round(cz - dx);
        }
        m.ry = (m.ry + 90) % 360;
        view.apply(m);
      }
      showSelection();
      changed();
      renderProps();
    }

    /** rozdziela model na osobne klocki */
    function ungroup(p: Part) {
      pushUndo();
      for (const m of groupOf(p)) delete m.group;
      changed();
      select(p);
      toast("Model rozdzielony - każdy klocek przesuwasz osobno", "good");
    }

    function focus() {
      if (!selected) return;
      if (multi.length > 1) return frameParts(selParts());
      camera.setTarget(new Vector3(selected.x, selected.y, selected.z));
      camera.radius = Math.max(12, Math.max(selected.sx, selected.sy, selected.sz) * 2.5);
    }
    /** kamera pokazuje wszystkie podane klocki */
    function frameParts(parts: Part[]) {
      if (!parts.length) return;
      const b = bounds(parts);
      camera.setTarget(new Vector3((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2));
      const size = Math.max(b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0);
      camera.radius = Math.min(camera.upperRadiusLimit ?? 600, Math.max(12, size * 1.1));
    }
    /** widok z góry na to, na co patrzymy (do układania mapy) */
    function topView() {
      camera.alpha = -Math.PI / 2;
      camera.beta = 0.05;
    }

    /** po zmianie kilku klocków naraz */
    function editMany(fn: () => void) {
      pushUndo();
      fn();
      for (const p of selParts()) view.apply(p);
      showSelection();
      changed();
      renderProps();
      renderExplorer();
    }

    /** zmiana podanych klocków (np. blokada z Eksploratora) */
    function editManyParts(parts: Part[], fn: () => void) {
      pushUndo();
      fn();
      for (const p of parts) view.apply(p);
      changed();
      renderExplorer();
      renderProps();
    }

    // ---------- miejsca (places) ----------
    /** niebo edytowanego miejsca (albo całej gry) */
    function applyPlaceSky() {
      const pl = findPlace(data, curPlace);
      const sky = pl?.skyColor ?? data.skyColor;
      const box = pl?.skybox !== undefined ? pl.skybox : data.skybox;
      if (box) view.setSkybox(box);
      else view.setSky(sky);
    }
    function switchPlace(id: string) {
      if (!allPlaces(data).some((x) => x.id === id)) id = MAIN_PLACE;
      curPlace = id;
      select(null);
      hiddenIds.clear();
      view.clear();
      view.load(placeParts());
      // teren jest tylko w głównym miejscu
      view.setTerrain(id === MAIN_PLACE ? TerrainGrid.decode(data.terrain) : null);
      loadVoxels();
      applyPlaceSky();
      renderPlaces();
      renderExplorer();
      updateStatus();
      if (id !== MAIN_PLACE) terrainPanel.deactivate();
      const sp = placeParts().find((p) => p.kind === "spawn");
      if (sp) camera.setTarget(new Vector3(sp.x, sp.y, sp.z));
      else frameParts(placeParts());
    }
    const placeSel = h("select", { class: "tb-select", title: "Miejsce gry, które edytujesz" });
    placeSel.addEventListener("change", () => {
      if (placeSel.value === "+") {
        placeSel.value = curPlace;
        return openPlaces(true);
      }
      switchPlace(placeSel.value);
    });
    function renderPlaces() {
      placeSel.replaceChildren(
        ...allPlaces(data).map((pl) =>
          h("option", { value: pl.id, selected: pl.id === curPlace }, (pl.gui ? "" : "") + pl.name + ((data.startPlace ?? MAIN_PLACE) === pl.id ? "" : "")),
        ),
        h("option", { value: "+" }, "Nowe miejsce…"),
      );
    }
    /** okno "Miejsca": dodawanie, nazwy, niebo, miejsce startowe, miejsce tylko na GUI */
    function openPlaces(addNew = false) {
      const body = h("div", { class: "places-dlg" });
      const render = () => {
        const list = allPlaces(data);
        body.replaceChildren(
          h("p", { class: "hint" }, "Miejsca to osobne mapy tej samej gry (np. Menu, Lobby, Arena). Gracz przechodzi skryptem teleportToPlace(player, \"Arena\"), bloczkiem albo przyciskiem GUI. Każde miejsce ma własny serwer."),
          ...list.map((pl) => {
            const main = pl.id === MAIN_PLACE;
            const name = h("input", { value: pl.name, maxLength: 40, disabled: main });
            name.addEventListener("change", () => {
              const v = name.value.trim();
              if (!v || list.some((x) => x !== pl && x.name.toLowerCase() === v.toLowerCase())) return toast("Nazwy miejsc muszą być różne", "error"), (name.value = pl.name);
              pl.name = v;
              changed();
              renderPlaces();
            });
            const count = data.parts.filter((p) => placeOf(p) === pl.id).length;
            const isStart = (data.startPlace ?? MAIN_PLACE) === pl.id;
            return h(
              "div",
              { class: "place-row" + (pl.id === curPlace ? " active" : "") },
              h("div", { class: "place-main" }, name, h("span", { class: "muted" }, `${count} klocków`)),
              h(
                "div",
                { class: "row wrap" },
                h("button", { class: "btn small", onClick: () => (close(), switchPlace(pl.id)) }, ic("edit", 14), "Edytuj"),
                h("button", { class: "btn small" + (isStart ? " primary" : ""), title: "Tu zaczynają nowi gracze", onClick: () => ((main ? delete data.startPlace : (data.startPlace = pl.id)), changed(), renderPlaces(), render()) }, isStart ? "Startowe" : "Ustaw jako startowe"),
                main
                  ? h("span", { class: "muted" }, "teren i niebo z ustawień gry")
                  : h(
                      "label",
                      { class: "prop check" },
                      h("input", { type: "checkbox", checked: !!pl.gui, onChange: (e: Event) => (((e.target as HTMLInputElement).checked ? (pl.gui = true) : delete pl.gui), changed(), renderPlaces()) }),
                      ic("window", 14), "Tylko GUI (menu: bez postaci gracza)",
                    ),
                main ? "" : h("input", { type: "color", title: "Kolor nieba", value: pl.skyColor ?? data.skyColor, onChange: (e: Event) => ((pl.skyColor = (e.target as HTMLInputElement).value), changed(), pl.id === curPlace && applyPlaceSky()) }),
                main
                  ? ""
                  : h(
                      "button",
                      {
                        class: "btn small danger",
                        onClick: async () => {
                          if (!(await ask(`Usunąć miejsce „${pl.name}” razem z jego ${count} klockami?`, "Usuń", "Anuluj", true))) return;
                          pushUndo();
                          data.parts = data.parts.filter((p) => placeOf(p) !== pl.id);
                          data.places = (data.places ?? []).filter((x) => x !== pl);
                          if (!data.places.length) delete data.places;
                          if (data.startPlace === pl.id) delete data.startPlace;
                          for (const sc of data.scripts) if (sc.place === pl.id) delete sc.place;
                          changed();
                          if (curPlace === pl.id) switchPlace(MAIN_PLACE);
                          renderPlaces();
                          renderScripts();
                          render();
                        },
                      },
                      ic("trash"),
                    ),
              ),
            );
          }),
          h("button", { class: "btn primary", onClick: () => addPlace() }, ic("plus", 14), "Nowe miejsce"),
        );
      };
      const addPlace = () => {
        if ((data.places?.length ?? 0) >= MAX_PLACES) return toast(`Maksymalnie ${MAX_PLACES} miejsc`, "error");
        let n = (data.places?.length ?? 0) + 1;
        let name = `Miejsce ${n}`;
        while (allPlaces(data).some((x) => x.name === name)) name = `Miejsce ${++n}`;
        const pl = { id: newId(), name };
        (data.places ??= []).push(pl);
        // nowe miejsce od razu ma podłogę i spawn
        data.parts.push({ ...baseplate(), id: newId(), place: pl.id }, { ...spawnPart(), id: newId(), place: pl.id });
        changed();
        renderPlaces();
        render();
        toast(`Dodano: ${name}. Kliknij „Edytuj”, żeby je budować.`, "good");
      };
      const close = modal("Miejsca gry", body);
      render();
      if (addNew) addPlace();
    }

    /** łączy zaznaczone klocki w jeden model (przesuwają się, obracają i kopiują razem) */
    function groupSel() {
      const parts = selParts();
      if (parts.length < 2) return toast("Zaznacz kilka klocków (Shift + klik albo ramka)", "info");
      const g = newId();
      editMany(() => parts.forEach((p) => (p.group = g)));
      select(selected);
      toast(`Połączono w model: ${parts.length} klocków. Rozdzielisz we właściwościach.`, "good");
    }

    /** podmienia klocki na inne (Union / rozłączenie) */
    function swapParts(old: Part[], next: Part[]) {
      pushUndo();
      const ids = new Set(old.map((p) => p.id));
      data.parts = data.parts.filter((p) => !ids.has(p.id));
      for (const id of ids) view.remove(id);
      for (const p of next) {
        data.parts.push(p);
        view.add(p);
      }
      changed();
      select(null);
      if (next.length > 1) selectMany(next);
      else select(next[0] ?? null);
      renderExplorer();
    }

    /** Union jak w Robloxie: łączy zaznaczone, a te z "Wycina" wycina */
    function unionSel() {
      const parts = selParts();
      const meshes = (data.meshes ??= {});
      const id = "u" + newId();
      try {
        const made = makeUnion(parts.filter((p) => !p.negate), parts.filter((p) => p.negate), meshes, id);
        meshes[id] = made.mesh;
        swapParts(parts, [tagPlace(made.part)]);
        toast("Połączono (Union). Rozłączysz we właściwościach.", "good");
      } catch (e) {
        toast((e as Error).message, "error");
      }
    }

    /** MeshPart: model z pliku .obj (z kolorami z .mtl - zaznacz oba pliki) / .glb */
    function pickModel() {
      const input = h("input", { type: "file", accept: ".obj,.mtl,.glb,.gltf", multiple: true });
      input.addEventListener("change", async () => {
        const files = [...(input.files ?? [])];
        if (!files.length) return;
        try {
          const model = await importModel(files);
          const id = "m" + newId();
          (data.meshes ??= {})[id] = model.mesh;
          const [sx, sy, sz] = model.size.map((v) => Math.max(0.2, Math.round(v * 80) / 10));
          addPart({ name: model.name.slice(0, 40) || "MeshPart", mesh: id, exactMesh: true, sx, sy, sz });
          if (model.mesh.c) toast(`Model z kolorami z pliku (${model.mesh.c.length}) - ${model.tris} trójkątów`, "good");
        } catch (e) {
          toast("Nie udało się wczytać modelu: " + (e as Error).message, "error");
        }
      });
      input.click();
    }

    function lockSel() {
      const parts = selParts();
      if (!parts.length) return;
      editMany(() => parts.forEach((p) => (p.locked = true)));
      select(null);
      toast(`Zablokowano: ${parts.length}. Nie da się ich kliknąć na planszy - odblokujesz w Eksploratorze.`, "good");
    }

    /** chowa / pokazuje klocek tylko w Studio (np. dach, żeby budować w środku) */
    function setHidden(parts: Part[], hide: boolean) {
      for (const p of parts) {
        if (hide) hiddenIds.add(p.id);
        else hiddenIds.delete(p.id);
        const m = view.meshes.get(p.id);
        if (m) m.isVisible = !hide;
      }
      if (hide && selected && parts.includes(selected)) select(null);
      renderExplorer();
      updateStatus();
    }
    function showAllHidden() {
      setHidden(data.parts.filter((p) => hiddenIds.has(p.id)), false);
    }

    /** stawia zaznaczone na tym, co jest pod spodem (klocek, teren albo ziemia y = 0) */
    function dropSel() {
      const parts = selParts();
      if (!parts.length) return;
      const ids = new Set(parts.map((p) => p.id));
      const b = bounds(parts);
      let top = -Infinity;
      const xs = [b.x0 + 0.05, (b.x0 + b.x1) / 2, b.x1 - 0.05], zs = [b.z0 + 0.05, (b.z0 + b.z1) / 2, b.z1 - 0.05];
      for (const x of xs)
        for (const z of zs) {
          const hit = groundBelow(placeParts(), view.terrain.current, x, z, b.y0 - 0.01, (p) => ids.has(p.id) || hiddenIds.has(p.id) || p.transparency >= 0.999);
          if (hit) top = Math.max(top, hit.point[1]);
        }
      if (top === -Infinity) top = 0;
      const dy = round(top - b.y0);
      if (!dy) return toast("Już stoi na ziemi", "info");
      editMany(() => parts.forEach((p) => (p.y = round(p.y + dy))));
    }

    /** powiel w rzędzie: kilka kopii, każda przesunięta o tyle samo (płot, schody, kolumny...) */
    function arrayDialog() {
      const roots = selRoots();
      if (!roots.length) return toast("Najpierw zaznacz klocek albo model", "info");
      const b = bounds(selParts());
      const count = h("input", { type: "number", min: "2", max: "50", value: "5" });
      const ox = h("input", { type: "number", step: "0.5", value: String(round(b.x1 - b.x0)) });
      const oy = h("input", { type: "number", step: "0.5", value: "0" });
      const oz = h("input", { type: "number", step: "0.5", value: "0" });
      const close = modal(
        "Powiel w rzędzie",
        h(
          "div",
          { class: "array-dlg" },
          h("label", { class: "prop" }, h("span", null, "Ile razy razem z oryginałem"), count),
          h("span", { class: "prop-label" }, "Przesunięcie każdej kopii (X / Y / Z)"),
          h("div", { class: "xyz" }, ox, oy, oz),
          h("p", { class: "hint" }, "Np. schody: X = szerokość stopnia, Y = jego wysokość. Płot: X = szerokość deski."),
        ),
        [
          { label: "Anuluj", onClick: () => close() },
          {
            label: "Powiel",
            kind: "primary",
            onClick: () => {
              const n = Math.min(50, Math.max(2, Math.round(Number(count.value) || 2)));
              const d = [Number(ox.value) || 0, Number(oy.value) || 0, Number(oz.value) || 0];
              if (data.parts.length + selParts().length * (n - 1) > MAX_PARTS) return toast(`Maksymalnie ${MAX_PARTS} klocków`, "error");
              close();
              pushUndo();
              const made: Part[] = [...roots];
              for (let k = 1; k < n; k++) made.push(...cloneRoots(roots, d[0] * k, d[1] * k, d[2] * k));
              renderScripts();
              changed();
              selectMany(made);
              toast(`Gotowe: ${n} × ${roots.length > 1 ? "zaznaczone" : roots[0].name}`, "good");
            },
          },
        ],
      );
    }

    /** wyrównanie zaznaczonych w osi (do min / środka / max całego zaznaczenia) */
    function alignSel(axis: "x" | "y" | "z", where: "min" | "mid" | "max") {
      const roots = selRoots();
      if (roots.length < 2) return;
      const all = bounds(selParts());
      const lo = all[`${axis}0`], hi = all[`${axis}1`];
      editMany(() => {
        for (const r of roots) {
          const members = groupOf(r);
          const rb = bounds(members);
          const a = rb[`${axis}0`], c = rb[`${axis}1`];
          const target = where === "min" ? lo : where === "max" ? hi - (c - a) : (lo + hi) / 2 - (c - a) / 2;
          const d = round(target - a);
          for (const m of members) m[axis] = round(m[axis] + d);
        }
      });
    }
    /** równe odstępy między zaznaczonymi w osi */
    function distributeSel(axis: "x" | "z") {
      const roots = selRoots();
      if (roots.length < 3) return toast("Zaznacz przynajmniej 3 obiekty", "info");
      const items = roots.map((r) => ({ r, b: bounds(groupOf(r)) })).sort((p, q) => p.b[`${axis}0`] - q.b[`${axis}0`]);
      const lo = items[0].b[`${axis}0`], hi = items.at(-1)!.b[`${axis}1`];
      const total = items.reduce((n, it) => n + (it.b[`${axis}1`] - it.b[`${axis}0`]), 0);
      const gap = (hi - lo - total) / (items.length - 1);
      editMany(() => {
        let pos = lo;
        for (const it of items) {
          const d = round(pos - it.b[`${axis}0`]);
          for (const m of groupOf(it.r)) m[axis] = round(m[axis] + d);
          pos += it.b[`${axis}1`] - it.b[`${axis}0`] + gap;
        }
      });
    }

    /** strzałki: przesuwanie o krok siatki w kierunku, w którym patrzy kamera */
    function nudge(key: string, fine: boolean) {
      const parts = selParts();
      if (!parts.length) return;
      const step = fine ? Math.min(0.25, gridStep) : gridStep;
      if (key === "PageUp" || key === "PageDown") {
        editMany(() => parts.forEach((p) => (p.y = round(p.y + (key === "PageUp" ? step : -step)))));
        return;
      }
      const f = camera.target.subtract(camera.position);
      // przód kamery przyciągnięty do najbliższej osi świata
      const fwd = Math.abs(f.x) > Math.abs(f.z) ? new Vector3(Math.sign(f.x), 0, 0) : new Vector3(0, 0, Math.sign(f.z));
      const right = new Vector3(fwd.z, 0, -fwd.x);
      const dir = key === "ArrowUp" ? fwd : key === "ArrowDown" ? fwd.scale(-1) : key === "ArrowRight" ? right : right.scale(-1);
      editMany(() => parts.forEach((p) => ((p.x = round(p.x + dir.x * step)), (p.z = round(p.z + dir.z * step)))));
    }

    // ---------- zapisywanie ----------
    /** Miniaturka gry do menu - to, co twórca widzi w edytorze (bez zaznaczenia) */
    async function captureThumbnail(): Promise<string | undefined> {
      if (!apexView) return undefined;
      try {
        // bez zaznaczenia, strzałek i pierścienia pędzla (miniaturka sama je pomija)
        const url = await apexView.thumbnail(640, 360);
        return url.length < 390_000 ? url : undefined;
      } catch {
        return undefined; // bez miniaturki też da się zapisać
      }
    }

    // aktualizacja serwera: gra z serwera zapisuje się sama, zanim serwer się wyłączy
    if (src.online) cleanups.push(onServerBreak(async () => !dirty || (await save(true))));

    async function save(quiet = false) {
      try {
        await src.save(meta, data, src.published, src.online ? await captureThumbnail() : undefined);
        dirty = false;
        desktop?.setDirty(false);
        saveBtn.classList.remove("unsaved");
        doc?.update();
        if (!quiet) toast(src.online ? "Zapisano na serwerze" : "Zapisano plik", "good");
        return true;
      } catch (e) {
        if (!(e instanceof SaveCancelled)) toast((e as Error).message, "error");
        return false;
      }
    }

    /** Stan do przekazania, gdy wychodzimy z edytora pliku (np. na test) i wracamy */
    const fileState = (): StudioFile => ({ meta, data, path: file?.path, fileName: file?.fileName, dirty });

    function testOffline() {
      go("play", {
        offline: { name: meta.name, data },
        ...(curPlace !== MAIN_PLACE || data.startPlace ? { place: curPlace } : {}),
        back: { screen: "studio", params: file ? { file: fileState() } : { worldId: params.worldId } },
      });
    }

    /** Testuj: zawsze osobna, lokalna gra (bez serwera) - nikt inny nie wchodzi do testu i nie psujesz prawdziwego serwera */
    async function test() {
      testOffline();
    }
    /** zapisuje i gra na prawdziwym serwerze (dla zwykłych graczy też) */
    async function testOnline() {
      if (!src.online) return testOffline();
      // test zaczyna się w miejscu, które edytujesz
      if (await save(true)) go("play", { worldId: params.worldId, ...(curPlace !== (data.startPlace ?? MAIN_PLACE) ? { place: curPlace } : {}), back: { screen: "studio", params: { worldId: params.worldId } } });
    }

    async function confirmLeave() {
      if (!dirty) return true;
      if (await ask("Zapisać zmiany?", "Zapisz", "Nie zapisuj")) return save(true);
      return true;
    }

    const fileMenu = h(
      "div",
      { class: "dropdown hidden" },
      h("button", { class: "dd-item", onClick: () => (fileMenu.classList.add("hidden"), exportFile()) }, ic("save", 14), "Zapisz jako plik .pgame"),
      h("button", { class: "dd-item", onClick: () => (fileMenu.classList.add("hidden"), openFile()) }, ic("folder", 14), "Otwórz plik .pgame"),
      h("button", { class: "dd-item", onClick: () => (fileMenu.classList.add("hidden"), testOffline()) }, ic("play", 14), "Testuj bez serwera"),
      src.online ? h("button", { class: "dd-item", onClick: () => (fileMenu.classList.add("hidden"), void testOnline()) }, ic("globe", 14), "Zapisz i zagraj na serwerze") : "",
      h("button", { class: "dd-item", onClick: () => (fileMenu.classList.add("hidden"), openSettings()) }, ic("sliders", 14), "Ustawienia (kamera, czułość)"),
      !src.online
        ? h("button", { class: "dd-item", onClick: () => (fileMenu.classList.add("hidden"), upload()) }, ic("cloud", 14), "Wyślij na serwer")
        : null,
    );

    async function exportFile() {
      const saved = await saveTextFile(fileNameFor(meta.name, GAME_EXT), makeGameFile(meta, data), GAME_EXT);
      if (saved) toast("Zapisano plik " + saved.split(/[\\/]/).pop(), "good");
    }

    async function openFile() {
      if (!(await confirmLeave())) return;
      const f = await pickFile([GAME_EXT], "Gra Predator");
      if (!f) return;
      try {
        const parsed = parseGameFile(f.text);
        const { data: d, ...m } = parsed;
        go("studio", { file: { meta: m, data: d, path: f.path, fileName: f.name } });
      } catch (e) {
        toast((e as Error).message, "error");
      }
    }

    /** Gra z pliku trafia na serwer jako nowa gra (tylko po zalogowaniu) */
    async function upload() {
      if (!session.user) return toast("Zaloguj się na serwerze, żeby wysłać grę", "error");
      try {
        const w = await api.createWorld(meta.name);
        await api.saveWorld(w.id, { ...meta, data });
        toast("Gra wysłana na serwer", "good");
        dirty = false;
        desktop?.setDirty(false);
        go("studio", { worldId: w.id });
      } catch (e) {
        toast((e as Error).message, "error");
      }
    }

    // ---------- pasek narzędzi ----------
    /** menu pod przyciskiem, ale zawsze w granicach ekranu (pasek na telefonie się przewija) */
    function toggleMenu(menu: HTMLElement, e: Event) {
      for (const m of el.querySelectorAll(".dropdown")) if (m !== menu) m.classList.add("hidden");
      menu.classList.toggle("hidden");
      if (menu.classList.contains("hidden")) return;
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      menu.style.left = Math.max(8, Math.min(r.left, innerWidth - menu.offsetWidth - 8)) + "px";
      menu.style.top = r.bottom + 4 + "px";
    }
    const saveBtn = h("button", { class: "tb-btn", onClick: () => save(), title: "Zapisz (Ctrl+S)" }, ic("save"), h("span", null, "Zapisz"));
    const gridSel = h(
      "select",
      { class: "tb-select", title: "Krok siatki", onChange: (e: Event) => ((gridStep = Number((e.target as HTMLSelectElement).value))) },
      [0.25, 0.5, 1, 2, 4].map((v) => h("option", { value: String(v), selected: v === 1 }, `Siatka ${v}`)),
    );
    const rotSel = h(
      "select",
      { class: "tb-select", title: "Krok obracania", onChange: (e: Event) => ((rotStep = Number((e.target as HTMLSelectElement).value))) },
      [
        [1, "Obrót 1°"],
        [5, "Obrót 5°"],
        [15, "Obrót 15°"],
        [45, "Obrót 45°"],
        [90, "Obrót 90°"],
      ].map(([v, l]) => h("option", { value: String(v), selected: v === 15 }, String(l))),
    );
    const aiBtn = h("button", { class: "tb-btn ai", onClick: () => openAi(), title: "Asystent AI - napisz, co zrobić, a zbuduje to sam" }, ic("ai"), h("span", null, "AI"));
    /** kto jeszcze edytuje + zarządzanie współtwórcami */
    const editorsBtn = h("button", { class: "tb-btn editors-btn", title: "Współpraca - kto edytuje i kto może edytować", onClick: () => openEditors() });
    const openEditors = () => src.worldId && openEditorsDialog(src.worldId, !!src.owner, exitScreen, "kolorowe kulki");
    const toolbar = h(
      "div",
      { class: "studio-toolbar" },
      logo(true, "tb-logo"),
      h(
        "button",
        {
          class: "tb-btn",
          onClick: async () => {
            if (await confirmLeave()) {
              desktop?.setDirty(false);
              exitScreen();
            }
          },
        },
        ic("back"),
        h("span", null, "Wyjdź"),
      ),
      saveBtn,
      src.online ? editorsBtn : "",
      h(
        "button",
        { class: "tb-btn play", onClick: () => test(), title: "Zagraj w swoją grę w osobnym teście (bez serwera, tylko Ty)" },
        ic("play"),
        h("span", null, "Testuj"),
      ),
      aiBtn,
      h(
        "div",
        { class: "dd-wrap" },
        h("button", { class: "tb-btn", onClick: (e: Event) => toggleMenu(fileMenu, e) }, ic("folder"), h("span", null, "Plik")),
        fileMenu,
      ),
      h("span", { class: "tb-mode " + (src.online ? "on" : "") , title: src.online ? "Gra na serwerze" : "Gra z pliku - bez serwera" }, src.online ? "serwer" : "plik"),
      placeSel,
      h("div", { class: "tb-sep" }),
      h("button", { class: "tb-btn", "data-tool": "select", onClick: () => setTool("select"), title: "Wybierz (1)" }, ic("cursor"), h("span", null, "Wybierz")),
      h("button", { class: "tb-btn", "data-tool": "move", onClick: () => setTool("move"), title: "Przesuń (2)" }, ic("move"), h("span", null, "Przesuń")),
      h("button", { class: "tb-btn", "data-tool": "scale", onClick: () => setTool("scale"), title: "Skaluj (3)" }, ic("scale"), h("span", null, "Skaluj")),
      h("button", { class: "tb-btn", "data-tool": "rotate", onClick: () => setTool("rotate"), title: "Obracaj o dowolny kąt (4) · R = szybki obrót o 90°" }, "⟳", h("span", null, "Obróć")),
      rotSel,
      gridSel,
      h("div", { class: "tb-sep" }),
      h(
        "div",
        { class: "dd-wrap" },
        h(
          "button",
          {
            class: "tb-btn accent",
            title: "Gotowe modele i klocki",
            onClick: () => showLeftTab("toolbox"),
          },
          ic("plus"),
          h("span", null, "Dodaj"),
        ),
      ),
      h("button", { class: "tb-btn", onClick: () => pickModel(), title: "MeshPart: wgraj model .obj / .glb" }, ic("cube"), h("span", null, "Model 3D")),
      h("button", { class: "tb-btn", onClick: duplicate, title: "Duplikuj (Ctrl+D)" }, ic("copy"), h("span", null, "Duplikuj")),
      h("button", { class: "tb-btn", onClick: remove, title: "Usuń (Delete)" }, ic("trash"), h("span", null, "Usuń")),
      h("button", { class: "tb-btn", onClick: doUndo, title: "Cofnij (Ctrl+Z)" }, ic("undo")),
      h("button", { class: "tb-btn", onClick: doRedo, title: "Ponów (Ctrl+Y)" }, ic("redo")),
      h("div", { class: "tb-sep" }),
      h("button", { class: "tb-btn", onClick: () => openPlaces(), title: "Miejsca gry: osobne mapy (menu, lobby, arena...)" }, ic("map"), h("span", null, "Miejsca")),
      h("button", { class: "tb-btn", onClick: () => openGuis(), title: "GUI: menu, okienka, przyciski i napisy na ekranie gracza" }, ic("window"), h("span", null, "GUI")),
      h("button", { class: "tb-btn", onClick: () => openGameSettings(), title: "Nazwa, opis, niebo, odznaki, publikacja" }, ic("settings"), h("span", null, "Gra")),
      h("button", { class: "tb-btn", onClick: () => openApexView(), title: "Podgląd w silniku Apex: niebo, światło, pora dnia, pogoda, trawa, drzewa i cząsteczki na żywo" }, ic("camera"), h("span", null, "Apex")),
      h("button", { class: "tb-btn", onClick: () => openClothesTool(), title: "Ubrania: własna koszulka / spodnie z szablonu albo twoje ubranie z Robloxa (po linku) - opublikuj na koncie albo załóż postaci" }, ic("bag"), h("span", null, "Ubrania")),
      h("button", { class: "tb-btn", onClick: () => openAccessoryTool(), title: "Akcesorium z zaznaczonych klocków: czapka, włosy albo rzecz na plecy - podgląd na postaci, cena i publikacja w sklepie" }, ic("person"), h("span", null, "Akcesorium")),
      h("button", { class: "tb-btn", onClick: () => openGuide("3d"), title: "Jak zrobić grę - przewodnik i skróty" }, ic("help"), h("span", null, "Pomoc")),
      themeButton(),
      // przyciski widoku (tylko w wyglądzie Roblox: panele jak w Roblox Studio)
      h("button", { class: "tb-btn rb-only", onClick: () => showLeftTab("toolbox"), title: "Zestaw gotowych klocków" }, ic("cube"), h("span", null, "Zestaw")),
      h("button", { class: "tb-btn rb-only", onClick: () => showLeftTab("terrain"), title: "Edytor terenu" }, ic("terrain"), h("span", null, "Teren")),
      h("button", { class: "tb-btn rb-only", onClick: () => showLeftTab("scripts"), title: "Skrypty gry" }, ic("script"), h("span", null, "Skrypty")),
      h("button", { class: "tb-btn rb-only", onClick: () => showLeftTab("tools"), title: "Bronie i narzędzia" }, ic("sword"), h("span", null, "Bronie")),
      h("button", { class: "tb-btn rb-only", onClick: () => showLeftTab("chars"), title: "Postacie i animacje" }, ic("person"), h("span", null, "Postacie")),
    );
    // telefon: na górze zostaje tylko wyjście, zapis, cofnij / ponów, test i AI; reszta jest pod "Więcej"
    for (const c of [toolbar.children[1], saveBtn, aiBtn, ...toolbar.querySelectorAll(".tb-btn.play, [title^='Cofnij'], [title^='Ponów']")]) c?.classList.add("ph-keep");
    const moreBtn = h("button", { class: "tb-btn ph-more ph-keep", title: "Więcej opcji", onClick: () => openMore() }, ic("menu"), h("span", null, "Więcej"));
    toolbar.append(moreBtn);
    function openMore() {
      let close = () => {};
      const item = (icon: IconName, label: string, hint: string, fn: () => void) =>
        h("button", { class: "ph-sheet-btn", onClick: () => (close(), fn()) }, ic(icon, 24), h("span", null, h("b", null, label), h("small", null, hint)));
      close = modal(
        "Więcej",
        h(
          "div",
          { class: "ph-sheet" },
          item("list", "Obiekty w grze", "lista wszystkiego, co jest na mapie", () => showLeftTab("objects")),
          item("cube", "Model 3D", "wgraj własny model .obj / .glb", () => pickModel()),
          item("script", "Skrypty", "zachowania i kod gry", () => showLeftTab("scripts")),
          item("terrain", "Teren", "pagórki, woda, góry", () => showLeftTab("terrain")),
          item("sword", "Bronie", "narzędzia dla graczy", () => showLeftTab("tools")),
          item("person", "Postacie i animacje", "własne postacie", () => showLeftTab("chars")),
          item("map", "Miejsca", "osobne mapy (menu, lobby, arena)", () => openPlaces()),
          item("window", "GUI", "menu, przyciski i napisy na ekranie", () => openGuis()),
          item("settings", "Ustawienia gry", "nazwa, opis, niebo, publikacja", () => openGameSettings()),
          item("camera", "Podgląd Apex", "niebo, światło i pogoda na żywo", () => openApexView()),
          item("play", "Testuj bez serwera", "zagraj tylko Ty", () => testOffline()),
          src.online ? item("globe", "Zapisz i zagraj na serwerze", "z innymi graczami", () => void testOnline()) : null,
          item("save", "Zapisz jako plik .pgame", "kopia na telefonie", () => void exportFile()),
          item("sliders", "Ustawienia Studio", "kamera i czułość", () => openSettings()),
          item("help", "Pomoc", "przewodnik krok po kroku", () => openGuide("3d")),
        ),
      );
    }
    // wygląd jak Roblox Studio: przyciski pogrupowane w karty wstążki (HOME / GRA / WIDOK)
    const RB_ALL = new Set(["Wyjdź", "Zapisz", "Plik", "Testuj"]);
    const RB_GAME = new Set(["Miejsca", "GUI", "Gra", "Współpraca"]);
    const RB_VIEW = new Set(["Pomoc", "Wygląd", "Zestaw", "Teren", "Skrypty", "Bronie", "Postacie"]);
    for (const c of [...toolbar.children] as HTMLElement[]) {
      const label = c.querySelector(".tb-btn span, :scope > span")?.textContent?.trim() ?? "";
      const key = (c.textContent ?? "").replace(/[^\p{L}]/gu, "");
      let g = "home";
      if (c.tagName === "IMG" || c.classList.contains("tb-mode") || RB_ALL.has(label) || RB_ALL.has(key)) g = "all";
      else if (RB_GAME.has(label) || c.classList.contains("editors-btn")) g = "game";
      else if (RB_VIEW.has(label)) g = "view";
      else if (c.classList.contains("tb-sep")) g = "sep";
      c.dataset.rb = g;
    }

    // ---------- panele ----------
    const explorer = h("div", { class: "panel-body" });
    const props = h("div", { class: "panel-body" });
    const scriptsList = h("div", { class: "panel-body" });
    const toolsList = h("div", { class: "panel-body" });
    const charsList = h("div", { class: "panel-body" });
    const animsList = h("div", { class: "panel-body" });
    const toolboxBody = h("div", { class: "panel-body toolbox" });
    const explorerSearch = h("input", { type: "search", class: "explorer-search", placeholder: "Szukaj obiektu…" });
    explorerSearch.addEventListener("input", () => renderExplorer());
    const panelSection = (title: string, actions: Node | null, body: HTMLElement, hint?: string) =>
      h("div", { class: "ltab-page" }, h("div", { class: "panel-title" }, title, actions ?? ""), hint ? h("p", { class: "panel-hint" }, hint) : "", body);
    // teren malowany pędzlem
    const terrainPanel = terrainTool({
      canvas,
      camera,
      view: {
        remove: (id) => view.remove(id),
        setTerrain: (g) => view.setTerrain(g),
        refreshTerrain: () => apexView?.terrainChanged(),
      },
      data,
      pushUndo,
      changed,
    });
    cleanups.push(() => terrainPanel.dispose());
    const LEFT_TABS: { id: string; icon: IconName; label: string; page: HTMLElement }[] = [
      { id: "toolbox", icon: "cube", label: "Zestaw", page: panelSection("Zestaw - kliknij, żeby wstawić", null, toolboxBody) },
      { id: "objects", icon: "list", label: "Obiekty", page: h("div", { class: "ltab-page" }, h("div", { class: "panel-title" }, "Obiekty w grze"), explorerSearch, explorer) },
      { id: "terrain", icon: "terrain", label: "Teren", page: terrainPanel.page },
      {
        id: "scripts",
        icon: "script",
        label: "Skrypty",
        page: panelSection(
          "Skrypty",
          h(
            "span",
            { class: "panel-actions" },
            h("button", { class: "btn small", onClick: () => addScript("lua") }, "+ Lua"),
            h("button", { class: "btn small", onClick: () => addScript("blocks") }, "+ Bloczki"),
          ),
          scriptsList,
          "Najłatwiej: wybierz klocek i kliknij Zachowanie po prawej. Bloczki są jak w Scratchu.",
        ),
      },
      {
        id: "tools",
        icon: "sword",
        label: "Bronie",
        page: panelSection("Narzędzia i bronie", h("span", { class: "panel-actions" }, h("button", { class: "btn small", onClick: () => editTool(null) }, "+ Nowe")), toolsList),
      },
      {
        id: "chars",
        icon: "person",
        label: "Postacie",
        page: h(
          "div",
          { class: "ltab-page" },
          h(
            "div",
            { class: "panel-title" },
            "Postacie",
            h(
              "span",
              { class: "panel-actions" },
              h("button", { class: "btn small", onClick: () => importCharacter(), title: "Plik .pchar albo model .glb" }, ic("download")),
              h("button", { class: "btn small", onClick: () => newCharacter() }, "+ Nowa"),
            ),
          ),
          charsList,
          h("div", { class: "panel-title" }, "Animacje", h("span", { class: "panel-actions" }, h("button", { class: "btn small", onClick: () => newAnimation() }, "+ Nowa"))),
          animsList,
        ),
      },
    ];
    const leftTabs = h(
      "div",
      { class: "ltabs" },
      LEFT_TABS.map((t) => h("button", { class: "ltab", "data-ltab": t.id, title: t.label, onClick: () => showLeftTab(t.id) }, h("span", { class: "ltab-ic" }, ic(t.icon, 18)), h("span", null, t.label))),
    );
    const leftPages = h("div", { class: "ltab-pages" });
    const leftPanel = h("aside", { class: "studio-panel left" }, leftTabs, leftPages);
    function showLeftTab(id: string) {
      // w wyglądzie Roblox lista obiektów jest po prawej (Eksplorator)
      if (id === "objects" && document.documentElement.dataset.studioTheme === "roblox") {
        if (!leftPages.firstChild) return showLeftTab("toolbox");
        if (isCompact()) {
          leftPanel.classList.remove("open");
          rightPanel.classList.add("open");
          syncMobileTabs();
        }
        return;
      }
      const t = LEFT_TABS.find((x) => x.id === id) ?? LEFT_TABS[0];
      if (t.id === "terrain" && curPlace !== MAIN_PLACE) return toast("Teren jest tylko w głównym miejscu - przełącz miejsce na pasku", "info");
      if (t.id !== "terrain") terrainPanel.deactivate();
      leftPages.replaceChildren(t.page);
      for (const b of leftTabs.querySelectorAll<HTMLElement>(".ltab")) b.classList.toggle("active", b.dataset.ltab === t.id);
      // na telefonie panel jest wysuwany
      if (isCompact()) {
        rightPanel.classList.remove("open");
        leftPanel.classList.add("open");
        syncMobileTabs();
      }
    }
    const closeBtn = () => h("button", { class: "panel-close", title: "Zamknij", onClick: () => closePanels() }, ic("close"));
    leftTabs.append(closeBtn());
    const rightPanel = h("aside", { class: "studio-panel right" }, h("div", { class: "panel-title" }, "Właściwości", closeBtn()), props);

    // przełącznik paneli na telefonie
    const mobileTabs = h(
      "div",
      { class: "studio-mtabs" },
      h("button", { onClick: () => togglePanel(leftPanel) }, ic("cube", 14), "Zestaw i obiekty"),
      h("button", { onClick: () => togglePanel(rightPanel) }, ic("sliders", 14), "Właściwości"),
    );
    function togglePanel(p: HTMLElement) {
      const open = !p.classList.contains("open");
      leftPanel.classList.remove("open");
      rightPanel.classList.remove("open");
      if (open) p.classList.add("open");
      syncMobileTabs();
    }
    function closePanels() {
      leftPanel.classList.remove("open");
      rightPanel.classList.remove("open");
      syncMobileTabs();
    }
    function syncMobileTabs() {
      const [a, b] = mobileTabs.children;
      a.classList.toggle("on", leftPanel.classList.contains("open"));
      b.classList.toggle("on", rightPanel.classList.contains("open"));
    }
    // stuknięcie w widok zamyka wysunięty panel
    canvas.addEventListener("pointerdown", () => isCompact() && closePanels());

    // pływający pasek pod palec (telefon): najważniejsze akcje zawsze pod ręką
    const fabBtn = (icon: Node, label: string, onClick: () => void, cls = "") =>
      h("button", { class: cls, title: label, onClick: (e: Event) => (e.stopPropagation(), onClick()) }, icon, h("small", null, label));
    const fab = {
      add: fabBtn(ic("plus"), "Dodaj", () => showLeftTab("toolbox"), "accent"),
      objects: fabBtn(ic("list"), "Obiekty", () => showLeftTab("objects"), "ph-nosel"),
      move: fabBtn(ic("move"), "Przesuń", () => setTool("move"), "ph-sel"),
      scale: fabBtn(ic("scale"), "Rozmiar", () => setTool("scale"), "ph-sel"),
      rotate: fabBtn(ic("rotate"), "Obróć", () => rotate(), "ph-sel"),
      dup: fabBtn(ic("copy"), "Kopia", () => duplicate(), "ph-sel"),
      del: fabBtn(ic("trash"), "Usuń", () => remove(), "ph-sel"),
      props: fabBtn(ic("sliders"), "Cechy", () => togglePanel(rightPanel), "ph-sel"),
      focus: fabBtn(ic("target"), "Pokaż", () => focus(), "ph-off"),
      many: fabBtn(ic("multi", 20), "Wiele", () => {
        addMode = !addMode;
        updateFab();
        if (addMode) toast("Stukaj klocki, żeby zaznaczyć kilka naraz. Jeszcze raz „Wiele” = koniec", "info");
      }),
      undo: fabBtn(ic("undo"), "Cofnij", () => doUndo()),
    };
    const fabBar = h(
      "div",
      { class: "studio-fab" },
      fab.add,
      fab.objects,
      h("div", { class: "fab-sep" }),
      fab.move,
      fab.scale,
      fab.rotate,
      fab.dup,
      fab.del,
      fab.props,
      fab.focus,
      fab.many,
      h("div", { class: "fab-sep" }),
      fab.undo,
    );
    for (const b of [fab.many, fab.undo]) b.classList.add("ph-off");
    function updateFab() {
      fabBar.classList.toggle("has-sel", !!selected);
      for (const b of [fab.move, fab.scale, fab.rotate, fab.dup, fab.del, fab.focus]) (b as HTMLButtonElement).disabled = !selected;
      fab.move.classList.toggle("on", !!selected && tool === "move");
      fab.many.classList.toggle("on", addMode);
      fab.scale.classList.toggle("on", !!selected && tool === "scale");
    }

    const hintBar = h("div", { class: "studio-hint" });
    // pasek stanu: liczba klocków, zaznaczenie i szybkie przyciski widoku
    const stInfo = h("span", { class: "st-info" });
    const stBtn = (label: Node | string, title: string, fn: () => void) => h("button", { class: "st-btn", title, onClick: (e: Event) => (e.stopPropagation(), fn()) }, label);
    const gridFloorBtn = stBtn(ic("grid"), "Siatka na ziemi (G)", () => ((showGridFloor = !showGridFloor), updateStatus()));
    const unhideBtn = stBtn(ic("eye"), "Pokaż schowane klocki", () => showAllHidden());
    const statusBar = h(
      "div",
      { class: "studio-status s3d" },
      stInfo,
      h("span", { class: "st-sep" }),
      stBtn(ic("frame"), "Pokaż całą mapę (Home)", () => frameParts(placeParts())),
      stBtn(ic("topView"), "Widok z góry (T)", () => topView()),
      gridFloorBtn,
      unhideBtn,
      stBtn(ic("keyboard"), "Skróty klawiszowe (?)", () => openShortcuts()),
    );
    function updateStatus() {
      const n = selRoots().length;
      stInfo.textContent = `${placeParts().length} klocków` + (n > 1 ? ` · zaznaczono ${n}` : "") + (hiddenIds.size ? ` · schowane ${hiddenIds.size}` : "");
      gridFloorBtn.classList.toggle("on", showGridFloor);
      unhideBtn.classList.toggle("hidden", !hiddenIds.size);
    }
    function openShortcuts() {
      const rows: [string, string][] = [
        ["Klik", "zaznacz klocek"],
        ["Shift / Ctrl + klik", "dodaj / usuń z zaznaczenia"],
        ["Przeciągnij po pustym", "zaznacz ramką kilka klocków (z Shift - dodaj)"],
        ["Ctrl + A", "zaznacz wszystko (bez zablokowanych)"],
        ["Ctrl + G", "połącz zaznaczone w model"],
        ["Ctrl + C / V", "kopiuj / wklej (także w innej grze)"],
        ["Ctrl + D", "duplikuj"],
        ["Delete", "usuń zaznaczone"],
        ["1 / 2 / 3 / 4", "wybierz / przesuń / skaluj / obracaj"],
        ["R", "obróć o 90°"],
        ["Strzałki", "przesuń o krok siatki (tam, gdzie patrzy kamera); z Shift o 0.25"],
        ["PageUp / PageDown", "w górę / w dół o krok siatki"],
        ["End", "postaw na ziemi (na tym, co pod spodem)"],
        ["L", "zablokuj (nie da się kliknąć - np. podłoga)"],
        ["H", "schowaj w Studio (np. dach); Shift + H - pokaż wszystkie"],
        ["F", "pokaż zaznaczone"],
        ["Home", "pokaż całą mapę"],
        ["T", "widok z góry"],
        ["G", "siatka na ziemi"],
        ["Prawy przycisk", "rozglądanie się"],
        ["WASD / Q E", "lot kamerą, Shift = szybciej; prawy + kółko = prędkość"],
        ["Ctrl + Z / Y", "cofnij / ponów"],
        ["Ctrl + F", "szukaj obiektu"],
        ["Ctrl + S", "zapisz"],
      ];
      modal("Skróty w Studio 3D", h("table", { class: "shortcuts" }, rows.map(([k, v]) => h("tr", null, h("td", null, h("kbd", null, k)), h("td", null, v)))));
    }
    viewport.append(hintBar, fabBar, speedTip, marquee, statusBar);
    // karty wstążki (wygląd Roblox) i karta gry nad widokiem
    const RB_TABS: [string, string][] = [["home", "HOME"], ["game", "GRA"], ["view", "WIDOK"]];
    el.dataset.rb = "home";
    const rbTabs = h(
      "div",
      { class: "rb-tabs" },
      h("button", { class: "rb-tab file", onClick: (e: Event) => toggleMenu(fileMenu, e) }, "PLIK"),
      RB_TABS.map(([id, label]) =>
        h("button", { class: "rb-tab" + (id === "home" ? " on" : ""), "data-rb-tab": id, onClick: () => ((el.dataset.rb = id), rbTabs.querySelectorAll("[data-rb-tab]").forEach((b) => b.classList.toggle("on", (b as HTMLElement).dataset.rbTab === id))) }, label),
      ),
    );
    const leaveStudio = async () => {
      if (await confirmLeave()) {
        desktop?.setDirty(false);
        exitScreen();
      }
    };
    doc = docTab(() => meta.name, () => dirty, () => void leaveStudio());
    // Eksplorator nad Właściwościami (jak w Roblox Studio) - w oryginalnym wyglądzie jest w zakładce "Obiekty"
    const objectsPage = LEFT_TABS.find((t) => t.id === "objects")!.page;
    const explorerTitle = () => h("div", { class: "panel-title" }, "Obiekty");
    const explorerBox = h("div", { class: "rb-explorer" });
    function applyLayout(theme: string) {
      if (theme === "roblox") {
        explorerBox.replaceChildren(explorerTitle(), explorerSearch, explorer);
        rightPanel.insertBefore(explorerBox, rightPanel.firstChild);
        if (leftTabs.querySelector(".ltab.active")?.getAttribute("data-ltab") === "objects") showLeftTab("toolbox");
      } else {
        explorerBox.remove();
        objectsPage.replaceChildren(h("div", { class: "panel-title" }, "Obiekty w grze"), explorerSearch, explorer);
      }
    }
    cleanups.push(useStudioTheme(applyLayout));
    el.append(rbTabs, toolbar, doc.el, h("div", { class: "studio-main" }, leftPanel, viewport, rightPanel), mobileTabs);

    function renderExplorer() {
      const q = explorerSearch.value.trim().toLowerCase();
      const here = placeParts();
      const list = q ? here.filter((p) => p.name.toLowerCase().includes(q)) : here;
      explorer.replaceChildren(
        h("div", { class: "explorer-count" }, `${list.length} z ${here.length} obiektów` + (data.places?.length ? ` · ${allPlaces(data).find((x) => x.id === curPlace)?.name ?? ""}` : "")),
        ...list.filter((p) => !p.group || list.find((x) => x.group === p.group) === p).map((p) => {
          const members = groupOf(p);
          const isSel = selParts().includes(p);
          const hidden = members.every((m) => hiddenIds.has(m.id));
          const locked = members.every((m) => m.locked);
          return h(
            "div",
            { class: "exp-row" + (hidden ? " dim" : "") },
            h(
              "button",
              {
                class: "tree-item " + (isSel ? "active" : ""),
                title: "Klik = zaznacz i pokaż, Shift / Ctrl + klik = dodaj do zaznaczenia",
                onClick: (e: MouseEvent) => {
                  if (e.shiftKey || e.ctrlKey || e.metaKey) return select(p, true);
                  select(p);
                  focus();
                },
              },
              h("span", { class: "tree-icon", style: `color:${p.color}` }, ic(p.group ? "blocks" : SHAPE_ICONS[p.shape], 14)),
              p.name,
              p.group ? h("span", { class: "tree-count" }, `(${members.length})`) : "",
              p.kind !== "normal" ? h("span", { class: "tree-kind" }, KIND_LABELS[p.kind]) : null,
            ),
            h(
              "button",
              { class: "exp-ic" + (locked ? " on" : ""), title: locked ? "Odblokuj" : "Zablokuj (nie da się kliknąć na planszy)", onClick: () => editManyParts(members, () => members.forEach((m) => (locked ? delete m.locked : (m.locked = true)))) },
              locked ? ic("lock") : ic("unlock"),
            ),
            h("button", { class: "exp-ic" + (hidden ? " on" : ""), title: hidden ? "Pokaż w Studio" : "Schowaj w Studio (w grze dalej widać)", onClick: () => setHidden(members, !hidden) }, hidden ? ic("eyeOff") : ic("eye")),
          );
        }),
        ...(data.sounds?.length && !q
          ? [
              h("div", { class: "explorer-count" }, `Dźwięki (${data.sounds.length})`),
              ...data.sounds.map((s) =>
                h(
                  "div",
                  { class: "exp-row" },
                  h(
                    "button",
                    {
                      class: "tree-item " + (selSound === s ? "active" : ""),
                      title: "Kliknij, żeby ustawić: gra od razu, pętla, głośność, link",
                      onClick: () => {
                        select(null);
                        selSound = s;
                        renderProps();
                        renderExplorer();
                      },
                    },
                    h("span", { class: "tree-icon" }, ic("sound", 14)),
                    s.name,
                    s.playing ? h("span", { class: "tree-kind" }, s.looping ? "gra · pętla" : "gra") : null,
                  ),
                ),
              ),
            ]
          : []),
      );
      explorer.querySelector(".active")?.scrollIntoView({ block: "nearest" });
    }

    function field(label: string, input: HTMLElement) {
      return h("label", { class: "prop" }, h("span", null, label), input);
    }

    /** kilka zaznaczonych: wspólne cechy, wyrównanie i równe odstępy */
    function renderMultiProps() {
      const roots = selRoots();
      const parts = selParts();
      const same = <K extends keyof Part>(k: K) => parts.every((x) => x[k] === parts[0][k]);
      const al = (axis: "x" | "y" | "z") =>
        h(
          "div",
          { class: "align-row" },
          h("span", { class: "align-ax" }, axis.toUpperCase()),
          h("button", { class: "btn small", title: `Do najmniejszego ${axis.toUpperCase()}`, onClick: () => alignSel(axis, "min") }, "min"),
          h("button", { class: "btn small", title: "Środki w jednej linii", onClick: () => alignSel(axis, "mid") }, "środek"),
          h("button", { class: "btn small", title: `Do największego ${axis.toUpperCase()}`, onClick: () => alignSel(axis, "max") }, "max"),
        );
      props.replaceChildren(
        h("div", { class: "model-banner" }, h("b", null, `Zaznaczono ${roots.length} obiektów`), h("span", null, `${parts.length} klocków - przesuwasz gizmem wszystkie naraz, R obraca całość`)),
        h(
          "div",
          { class: "prop-actions" },
          h("button", { class: "btn small primary", title: "Ctrl+G", onClick: () => groupSel() }, "Połącz w model"),
          h("button", { class: "btn small primary", title: "Ctrl+Shift+G - sklej w jedną bryłę; klocki z „Wycina” robią dziury", onClick: () => unionSel() }, "Union"),
          h("button", { class: "btn small", title: "Ctrl+D", onClick: () => duplicate() }, "Duplikuj"),
          h("button", { class: "btn small", onClick: () => arrayDialog() }, ic("repeat", 14), "Powiel"),
          h("button", { class: "btn small", title: "Ctrl+C", onClick: () => copySelection() }, "Kopiuj"),
          h("button", { class: "btn small", title: "End", onClick: () => dropSel() }, "Na ziemię"),
          h("button", { class: "btn small", title: "L", onClick: () => lockSel() }, "Zablokuj"),
          h("button", { class: "btn small", title: "H", onClick: () => setHidden(parts, true) }, "Schowaj"),
          h("button", { class: "btn small danger", title: "Delete", onClick: () => remove() }, "Usuń"),
        ),
        h("div", { class: "prop-group" }, "Wyrównaj"),
        al("x"),
        al("y"),
        al("z"),
        h("div", { class: "prop-group" }, "Równe odstępy"),
        h(
          "div",
          { class: "prop-actions" },
          h("button", { class: "btn small", onClick: () => distributeSel("x") }, ic("alignCenterX", 14), "w osi X"),
          h("button", { class: "btn small", onClick: () => distributeSel("z") }, ic("alignCenterY", 14), "w osi Z"),
        ),
        h("div", { class: "prop-group" }, "Wszystkim zaznaczonym"),
        field("Kolor", h("input", { type: "color", value: parts[0].color, onChange: (e: Event) => editMany(() => parts.forEach((x) => (x.color = (e.target as HTMLInputElement).value))) })),
        h(
          "div",
          { class: "quick-colors" },
          QUICK_COLORS.map((c) => h("button", { class: "qc", style: `background:${c}`, title: c, onClick: () => editMany(() => parts.forEach((x) => (x.color = c))) })),
        ),
        field(
          "Materiał",
          h(
            "select",
            { onChange: (e: Event) => editMany(() => parts.forEach((x) => (x.material = (e.target as HTMLSelectElement).value as Part["material"]))) },
            [...(same("material") ? [] : [["", "(różne)"]]), ["plastic", "Plastik"], ["neon", "Neon (świeci)"], ["glass", "Szkło"], ["metal", "Metal"]].map(([v, l]) =>
              h("option", { value: v, selected: same("material") ? (parts[0].material ?? "plastic") === v : v === "" , disabled: v === "" }, l),
            ),
          ),
        ),
        field(
          "Wzór (Apex)",
          h(
            "select",
            { onChange: (e: Event) => editMany(() => parts.forEach((x) => { const v = (e.target as HTMLSelectElement).value; if (v) x.texture = v; else delete x.texture; })) },
            [...(same("texture") ? [] : [["#", "(różne)"]]), ["", "Brak"], ...PART_TEXTURES.map((t) => [t.id, t.name])].map(([v, l]) =>
              h("option", { value: v === "#" ? "" : v, selected: same("texture") ? (parts[0].texture ?? "") === v : v === "#", disabled: v === "#" }, l),
            ),
          ),
        ),
        field(
          "Cząsteczki (Apex)",
          h(
            "select",
            { onChange: (e: Event) => editMany(() => parts.forEach((x) => { const v = (e.target as HTMLSelectElement).value; if (v) x.emitter = v as Part["emitter"]; else delete x.emitter; })) },
            [...(same("emitter") ? [] : [["#", "(różne)"]]), ["", "Brak"], ...PART_EMITTERS.map((t) => [t.id, t.name])].map(([v, l]) =>
              h("option", { value: v === "#" ? "" : v, selected: same("emitter") ? (parts[0].emitter ?? "") === v : v === "#", disabled: v === "#" }, l),
            ),
          ),
        ),
        field(
          "Przezroczystość",
          h("input", { type: "range", min: "0", max: "1", step: "0.05", value: String(parts[0].transparency), onChange: (e: Event) => editMany(() => parts.forEach((x) => (x.transparency = Number((e.target as HTMLInputElement).value)))) }),
        ),
        h(
          "label",
          { class: "prop check" },
          h("input", { type: "checkbox", checked: parts.every((x) => x.collide), onChange: (e: Event) => editMany(() => parts.forEach((x) => (x.collide = (e.target as HTMLInputElement).checked && x.kind !== "water"))) }),
          h("span", null, "Kolizja (nie można przez nie przejść)"),
        ),
      );
    }

    function renderProps() {
      updateFab();
      if (selSound && !selected && multi.length < 2 && data.sounds?.includes(selSound)) {
        const s = selSound;
        props.replaceChildren(
          soundProps(s, {
            edit: (fn) => (pushUndo(), fn(), changed(), renderExplorer()),
            remove: () => removeSound(s),
            rename: (name) => {
              pushUndo();
              if (data.music === s.name) data.music = name;
              s.name = name;
              changed();
              renderProps();
              renderExplorer();
            },
            taken: (name) => !!data.sounds?.some((x) => x !== s && x.name === name),
          }),
        );
        return;
      }
      if (multi.length > 1) return renderMultiProps();
      const p = selected;
      if (!p) {
        props.replaceChildren(h("p", { class: "muted" }, "Kliknij klocek, żeby go wybrać, albo dodaj nowy przyciskiem „Dodaj”."));
        return;
      }
      const upd = (fn: () => void) => {
        pushUndo();
        fn();
        view.apply(p);
        changed();
      };
      // przy modelu pozycja i rozmiar dotyczą całości
      const whole = groupOf(p).length > 1 ? modelBounds(groupOf(p)) : null;
      const numInput = (key: "x" | "y" | "z" | "sx" | "sy" | "sz", min = -5000) =>
        h("input", {
          type: "number",
          step: "0.5",
          value: String(whole ? whole[key] : p[key]),
          onChange: (e: Event) => {
            const v = Number((e.target as HTMLInputElement).value);
            if (!Number.isFinite(v)) return;
            if (!whole) return upd(() => (p[key] = Math.max(min, v)));
            const list = groupOf(p);
            upd(() => {
              if (key === "x" || key === "y" || key === "z") for (const m of list) m[key] += Math.max(min, v) - whole[key];
              else scaleModel(list.map((m) => ({ p: m, from: { ...m } })), Math.max(min, v) / whole[key], [whole.x, whole.y, whole.z]);
              for (const m of list) view.apply(m);
            });
          },
        });
      /** kąt w stopniach (dowolny) - pole puste / 0 usuwa obrót */
      const angleInput = (key: "rx" | "ry" | "rz") =>
        h("input", {
          type: "number",
          step: "15",
          value: String(p[key] ?? 0),
          onChange: (e: Event) => {
            const v = Number((e.target as HTMLInputElement).value);
            if (!Number.isFinite(v)) return;
            const a = Math.round((((v % 360) + 360) % 360) * 100) / 100;
            upd(() => {
              if (key === "ry") p.ry = a;
              else if (a) p[key] = a;
              else delete p[key];
            });
          },
        });
      const select_ = <T extends string>(value: T, options: [T, string][], onPick: (v: T) => void) =>
        h(
          "select",
          { onChange: (e: Event) => onPick((e.target as HTMLSelectElement).value as T) },
          options.map(([v, l]) => h("option", { value: v, selected: v === value }, l)),
        );
      const members = groupOf(p);
      props.replaceChildren(
        members.length > 1
          ? h(
              "div",
              { class: "model-banner" },
              h("b", null, `Model: ${p.name}`),
              h("span", null, `${members.length} części - przesuwają się, obracają i kopiują razem`),
              h("button", { class: "btn small", onClick: () => ungroup(p) }, "Rozdziel na klocki"),
            )
          : "",
        h(
          "div",
          { class: "prop-actions" },
          h("button", { class: "btn small", title: "Ctrl+C - potem wklej w tej albo innej grze (Ctrl+V)", onClick: () => copySelection() }, "Kopiuj"),
          readClip() ? h("button", { class: "btn small", title: "Ctrl+V", onClick: () => paste() }, "Wklej") : "",
          h("button", { class: "btn small", title: "Inni twórcy będą mogli wstawić ten model", onClick: () => shareModel() }, "Udostępnij"),
          h("button", { class: "btn small", title: "Kilka kopii w rzędzie (płot, schody...)", onClick: () => arrayDialog() }, "Powiel"),
          h("button", { class: "btn small", title: "Postaw na tym, co jest pod spodem (End)", onClick: () => dropSel() }, "Na ziemię"),
        ),
        field(
          members.length > 1 ? "Nazwa modelu" : "Nazwa",
          h("input", {
            value: p.name,
            maxLength: 40,
            onChange: (e: Event) =>
              upd(() => {
                const old = p.name;
                p.name = (e.target as HTMLInputElement).value.trim() || "Klocek";
                for (const m of groupOf(p)) m.name = p.name;
                // zachowania idą za nową nazwą (jeśli nie ma już innych klocków o starej nazwie)
                if (old !== p.name && !data.parts.some((x) => x.name === old)) {
                  renameInBehaviors(data.scripts, old, p.name);
                  renderScripts();
                }
              }),
            onBlur: () => (renderExplorer(), renderProps()),
          }),
        ),
        h("p", { class: "hint" }, "Skrypty wskazują klocki po nazwie."),
        field(
          "Kolor",
          h("input", { type: "color", value: p.color, onInput: (e: Event) => ((p.color = (e.target as HTMLInputElement).value), view.apply(p), changed()) }),
        ),
        h(
          "div",
          { class: "quick-colors" },
          QUICK_COLORS.map((c) =>
            h("button", {
              class: "qc" + (p.color.toLowerCase() === c ? " on" : ""),
              style: `background:${c}`,
              title: c,
              onClick: () => (upd(() => (p.color = c)), renderProps()),
            }),
          ),
        ),
        behaviorsBox(p, upd),
        field("Kształt", select_(p.shape, [["box", "Klocek"], ["sphere", "Kula"], ["cylinder", "Walec"], ["wedge", "Klin"], ["cornerwedge", "Klin narożny"], ["truss", "Kratownica"]], (v) => {
          pushUndo();
          p.shape = v;
          view.add(p);
          select(p);
          changed();
        })),
        field(
          "Typ",
          select_(p.kind, Object.entries(KIND_LABELS) as [PartKind, string][], (v) => {
            upd(() => {
              p.kind = v;
              if (v === "water") p.collide = false;
              if (v === "pickup") {
                p.collide = false;
                p.toolId ??= data.tools[0]?.id;
              }
            });
            renderProps();
          }),
        ),
        p.kind === "pickup"
          ? data.tools.length
            ? field(
                "Narzędzie na tym polu",
                select_(p.toolId ?? "", data.tools.map((t) => [t.id, `${toolIcon(t)} ${t.name}`] as [string, string]), (v) =>
                  upd(() => (p.toolId = v)),
                ),
              )
            : h("p", { class: "hint" }, "Najpierw zrób narzędzie w panelu „Narzędzia i bronie”.")
          : "",
        p.kind === "seat"
          ? field(
              "Pojazd (cały model jedzie z graczem)",
              select_(p.vehicle ?? "", [["", "— zwykłe siedzenie —"], ["car", "Samochód"], ["boat", "Łódka (tylko po wodzie)"], ["skate", "Deskorolka"], ["plane", "Samolot (lata)"]] as [string, string][], (v) =>
                upd(() => (p.vehicle = (v || undefined) as Part["vehicle"])),
              ),
            )
          : "",
        p.kind === "seat" && p.vehicle && p.vehicle !== "skate"
          ? h(
              "label",
              { class: "prop check", title: "Przy zderzeniu odpadają części, przy dużej prędkości kierowca wylatuje" },
              h("input", { type: "checkbox", checked: !!p.breakable, onChange: (e: Event) => upd(() => ((e.target as HTMLInputElement).checked ? (p.breakable = true) : delete p.breakable)) }),
              h("span", null, "Rozbija się przy zderzeniu"),
            )
          : "",
        p.kind === "normal"
          ? h(
              "label",
              { class: "prop check", title: "Rozrywa na części pojazdy, które w to wjadą albo wlecą" },
              h("input", { type: "checkbox", checked: !!p.shred, onChange: (e: Event) => upd(() => ((e.target as HTMLInputElement).checked ? (p.shred = true) : delete p.shred)) }),
              h("span", null, "Niszczy pojazdy"),
            )
          : "",
        p.kind === "normal"
          ? h(
              "label",
              { class: "prop check", title: "Pojazd, który w to uderzy, burzy cały model na lecące części (po chwili wraca)" },
              h("input", {
                type: "checkbox",
                checked: !!p.destructible,
                onChange: (e: Event) =>
                  upd(() => {
                    const on = (e.target as HTMLInputElement).checked;
                    for (const m of groupOf(p)) on ? (m.destructible = true) : delete m.destructible;
                  }),
              }),
              h("span", null, "Burzy się, gdy uderzy pojazd"),
            )
          : "",
        p.kind === "normal" ? linkEditor(p, upd) : "",
        p.kind === "npc"
          ? h(
              "div",
              null,
              field(
                "Postać",
                select_(p.characterId ?? "", [["", "Domyślna (żółta)"], ...data.characters.map((c) => [c.id, c.name] as [string, string])], (v) =>
                  upd(() => (p.characterId = v || undefined)),
                ),
              ),
              field(
                "Animacja (w pętli)",
                select_(p.animId ?? "", [["", "— stoi —"], ...data.animations.map((a) => [a.id, a.name] as [string, string])], (v) =>
                  upd(() => (p.animId = v || undefined)),
                ),
              ),
              h("p", { class: "hint" }, "Postać stoi stopami na dole klocka. Nazwa klocka to nazwa NPC dla skryptów (np. npcAnimation)."),
            )
          : "",
        field(
          "Materiał",
          select_(p.material ?? "plastic", [["plastic", "Plastik"], ["neon", "Neon (świeci)"], ["glass", "Szkło"], ["metal", "Metal"]], (v) =>
            upd(() => (p.material = v)),
          ),
        ),
        field(
          "Wzór (Apex)",
          select_(p.texture ?? "", [["", "Brak"], ...PART_TEXTURES.map((t): [string, string] => [t.id, t.name])], (v) =>
            upd(() => (v ? (p.texture = v) : delete p.texture)),
          ),
        ),
        field(
          "Własny obraz na klocku",
          h(
            "span",
            { class: "row" },
            h("button", { class: "btn small", title: "Wgraj obrazek (png, jpg, webp): zostanie zmniejszony do 128×128 i powtórzony na ścianach klocka", onClick: () => void uploadTexture(p, upd) }, "Wgraj obraz…"),
            p.texture?.startsWith("img:") ? h("button", { class: "btn small", onClick: () => (upd(() => delete p.texture), renderProps()) }, "Usuń") : "",
          ),
        ),
        field(
          "Cząsteczki (Apex)",
          select_(p.emitter ?? "", [["", "Brak"], ...PART_EMITTERS.map((t): [string, string] => [t.id, t.name])], (v) =>
            upd(() => (v ? (p.emitter = v as Part["emitter"]) : delete p.emitter)),
          ),
        ),
        h("div", { class: "prop-group" }, "Pozycja"),
        h("div", { class: "xyz" }, field("X", numInput("x")), field("Y", numInput("y")), field("Z", numInput("z"))),
        h("div", { class: "prop-group" }, "Rozmiar"),
        h("div", { class: "xyz" }, field("X", numInput("sx", 0.2)), field("Y", numInput("sy", 0.2)), field("Z", numInput("sz", 0.2))),
        ...(whole
          ? [h("p", { class: "hint" }, "Zmiana rozmiaru skaluje cały model. Obracasz go narzędziem „Obróć” albo klawiszem R.")]
          : [h("div", { class: "prop-group" }, "Obrót (stopnie)"), h("div", { class: "xyz" }, field("X", angleInput("rx")), field("Y", angleInput("ry")), field("Z", angleInput("rz")))]),
        field(
          "Przezroczystość",
          h("input", {
            type: "range",
            min: "0",
            max: "1",
            step: "0.05",
            value: String(p.transparency),
            onChange: (e: Event) => upd(() => (p.transparency = Number((e.target as HTMLInputElement).value))),
          }),
        ),
        h(
          "label",
          { class: "prop check" },
          h("input", { type: "checkbox", checked: p.collide, onChange: (e: Event) => upd(() => (p.collide = (e.target as HTMLInputElement).checked)) }),
          h("span", null, "Kolizja (nie można przez niego przejść)"),
        ),
        h(
          "label",
          { class: "prop check", title: "Jak Negate w Robloxie: przy Union ten klocek wycina dziurę w pozostałych" },
          h("input", { type: "checkbox", checked: !!p.negate, onChange: (e: Event) => upd(() => ((e.target as HTMLInputElement).checked ? (p.negate = true) : delete p.negate)) }),
          h("span", null, "Wycina (Negate) przy Union"),
        ),
        ...(p.mesh && data.meshes?.[p.mesh]?.c
          ? [h(
              "label",
              { class: "prop check", title: "Jak UsePartColor w Robloxie: cały Union w kolorze wybranym wyżej" },
              h("input", { type: "checkbox", checked: !!p.usePartColor, onChange: (e: Event) => upd(() => ((e.target as HTMLInputElement).checked ? (p.usePartColor = true) : delete p.usePartColor)) }),
              h("span", null, "Jeden kolor (UsePartColor)"),
            )]
          : []),
        ...(p.union ? [h("button", { class: "btn small", onClick: () => swapParts([p], separateUnion(p, newId).map(tagPlace)) }, "Rozłącz Union")] : []),
        h(
          "label",
          { class: "prop check" },
          h("input", { type: "checkbox", checked: !!p.spin, onChange: (e: Event) => upd(() => ((e.target as HTMLInputElement).checked ? (p.spin = true) : delete p.spin)) }),
          h("span", null, "Kręci się (np. moneta)"),
        ),
        h(
          "label",
          { class: "prop check", title: "Klocek spada, toczy się (kula) albo ślizga (pudło) i da się go popychać. " },
          h("input", { type: "checkbox", checked: !!p.dynamic, onChange: (e: Event) => upd(() => ((e.target as HTMLInputElement).checked ? ((p.dynamic = true), (p.bounce ??= 0.3)) : (delete p.dynamic, delete p.bounce))) }),
          h("span", null, "Fizyka (spada, toczy się, da się popychać)"),
        ),
        ...(p.dynamic
          ? [h(
              "label",
              { class: "prop" },
              h("span", null, "Sprężystość odbić"),
              h("input", { type: "range", min: "0", max: "1", step: "0.05", value: String(p.bounce ?? 0.3), onInput: (e: Event) => upd(() => (p.bounce = Number((e.target as HTMLInputElement).value))) }),
            )]
          : []),
        h(
          "label",
          { class: "prop check" },
          h("input", {
            type: "checkbox",
            checked: !!p.locked,
            onChange: (e: Event) => {
              const on = (e.target as HTMLInputElement).checked;
              editManyParts(members, () => members.forEach((m) => (on ? (m.locked = true) : delete m.locked)));
            },
          }),
          h("span", null, ic("lock", 14), "Zablokowany w Studio (nie da się kliknąć na planszy)"),
        ),
        field(
          "Napis nad klockiem",
          h("input", {
            value: p.label ?? "",
            maxLength: 60,
            placeholder: "np. Sklep, Start, Kup: 50 💰",
            onChange: (e: Event) => upd(() => ((e.target as HTMLInputElement).value.trim() ? (p.label = (e.target as HTMLInputElement).value.trim()) : delete p.label)),
          }),
        ),
        surfaceGuiBox(p, upd),
        screenBox(p, upd),
      );
    }

    /** "Film na ścianie" - kliknięcie w klocek włącza film z serwera na wybranej ścianie (bez skryptu) */
    function screenBox(p: Part, upd: (fn: () => void) => void) {
      const sc = p.screen;
      const set = (fn: (x: PartScreen) => void) =>
        upd(() => {
          const x: PartScreen = p.screen ?? { face: "front" };
          fn(x);
          if (!x.video) {
            delete x.onClick;
            if (x.range === undefined && x.volume === undefined) return void delete p.screen;
          }
          p.screen = x;
        });
      const faces: [GuiFace, string][] = [["front", "Przód (+Z)"], ["back", "Tył (-Z)"], ["right", "Prawa (+X)"], ["left", "Lewa (-X)"], ["top", "Góra"], ["bottom", "Dół"]];
      const pick = h("select", { onChange: (e: Event) => set((x) => { const v = (e.target as HTMLSelectElement).value; if (v) x.video = v; else delete x.video; }) }, h("option", { value: "" }, "(brak - ładuję listę…)"));
      void fetch(`${getServerUrl()}/api/filmy`)
        .then((r) => r.json() as Promise<{ id: string; title: string; show?: string; showTitle?: string }[]>)
        .then((films) => {
          pick.replaceChildren(
            h("option", { value: "" }, films.length ? "(brak filmu)" : "(serwer nie ma jeszcze filmów)"),
            ...(sc?.video && !films.some((f) => f.id === sc.video) ? [h("option", { value: sc.video, selected: true }, sc.video + " (nie ma na serwerze)")] : []),
            ...films.map((f) => h("option", { value: f.id, selected: sc?.video === f.id }, (f.showTitle ? `📺 ${f.showTitle} · ` : "🎬 ") + f.title)),
          );
        })
        .catch(() => pick.replaceChildren(h("option", { value: "" }, "(nie udało się pobrać listy filmów)")));
      return h(
        "div",
        { class: "surface-gui" },
        h("div", { class: "prop-group" }, "Film na ścianie"),
        field("Film (z serwera)", pick),
        field("Ściana z filmem", h("select", { onChange: (e: Event) => set((x) => (x.face = (e.target as HTMLSelectElement).value as GuiFace)) }, faces.map(([id, label]) => h("option", { value: id, selected: (sc?.face ?? "front") === id }, label)))),
        h(
          "label",
          { class: "prop check", title: "Gracz klika w klocek i film włącza się dla wszystkich; kolejne kliknięcie zatrzymuje i wznawia." },
          h("input", { type: "checkbox", checked: !!sc?.onClick, disabled: !sc?.video, onChange: (e: Event) => set((x) => ((e.target as HTMLInputElement).checked ? (x.onClick = true) : delete x.onClick)) }),
          h("span", null, "Kliknięcie włącza / zatrzymuje film"),
        ),
        field("Zasięg dźwięku", h("input", { type: "range", min: "5", max: "200", step: "5", value: String(sc?.range ?? 60), onInput: (e: Event) => set((x) => (x.range = Number((e.target as HTMLInputElement).value))) })),
        field("Głośność", h("input", { type: "range", min: "0", max: "1", step: "0.05", value: String(sc?.volume ?? 1), onInput: (e: Event) => set((x) => (x.volume = Number((e.target as HTMLInputElement).value))) })),
        h("p", { class: "muted" }, "Filmy wgrywa admin serwera (panel admina → Aplikacje → Filmy i seriale). Film wyświetla się na wybranej ścianie klocka; z klockiem możesz też użyć skryptu: playVideo(\"Nazwa klocka\", id)."),
      );
    }

    /** "Napis i obraz na ścianie" - jak SurfaceGui w Robloxie */
    function surfaceGuiBox(p: Part, upd: (fn: () => void) => void) {
      const g = p.gui;
      /** zmienia pole; pusty napis + obraz + tło = usunięcie */
      const set = (fn: (x: PartGui) => void) =>
        upd(() => {
          const x: PartGui = p.gui ?? { face: "front", textColor: "#ffffff", textSize: 20 };
          fn(x);
          if (!x.text && !x.image && !x.bg) delete p.gui;
          else p.gui = x;
        });
      const faces: [GuiFace, string][] = [["front", "Przód (+Z)"], ["back", "Tył (-Z)"], ["right", "Prawa (+X)"], ["left", "Lewa (-X)"], ["top", "Góra"], ["bottom", "Dół"]];
      return h(
        "div",
        { class: "surface-gui" },
        h("div", { class: "prop-group" }, "Napis i obraz na ścianie"),
        field(
          "Napis",
          h("textarea", {
            rows: "2",
            maxLength: 200,
            placeholder: "np. Witaj w sklepie!",
            value: g?.text ?? "",
            onChange: (e: Event) => set((x) => { const t = (e.target as HTMLTextAreaElement).value.trim(); if (t) x.text = t; else delete x.text; }),
          }),
        ),
        field(
          "Ściana",
          h("select", { onChange: (e: Event) => set((x) => (x.face = (e.target as HTMLSelectElement).value as GuiFace)) }, faces.map(([id, label]) => h("option", { value: id, selected: (g?.face ?? "front") === id }, label))),
        ),
        field("Kolor napisu", h("input", { type: "color", value: g?.textColor ?? "#ffffff", onChange: (e: Event) => set((x) => (x.textColor = (e.target as HTMLInputElement).value)) })),
        field(
          "Wielkość napisu",
          h("input", { type: "range", min: "5", max: "100", step: "1", value: String(g?.textSize ?? 20), onInput: (e: Event) => set((x) => (x.textSize = Number((e.target as HTMLInputElement).value))) }),
        ),
        field(
          "Tło ściany",
          h(
            "span",
            { class: "row" },
            h("input", { type: "color", value: g?.bg ?? "#000000", onChange: (e: Event) => set((x) => (x.bg = (e.target as HTMLInputElement).value)) }),
            g?.bg ? h("button", { class: "btn small", onClick: () => (set((x) => delete x.bg), renderProps()) }, "Bez tła") : "",
          ),
        ),
        field(
          "Obraz (link https)",
          h("input", {
            value: g?.image ?? "",
            maxLength: 600,
            placeholder: "https://i.imgur.com/....png",
            onChange: (e: Event) => {
              const u = (e.target as HTMLInputElement).value.trim();
              if (u && !isImageLink(u)) return void toast("Adres obrazu musi zaczynać się od https://", "error");
              set((x) => { if (u) x.image = u; else delete x.image; });
            },
          }),
        ),
        h("p", { class: "muted" }, "Obraz musi pozwalać na wczytanie z innej strony (np. i.imgur.com). Jeśli się nie wczyta, na ścianie zobaczysz napis „Nie wczytano obrazu”."),
      );
    }

    /** "Zachowania" - gotowe skrypty jednym kliknięciem */
    function behaviorsBox(p: Part, upd: (fn: () => void) => void) {
      const active = behaviorsOf(data.scripts, p.name);
      const activeIds = new Set(active.map(behaviorIdOf));
      const kindB = BEHAVIORS.find((b) => b.kind && b.kind === p.kind);
      return h(
        "div",
        { class: "behaviors" },
        h("div", { class: "prop-group" }, "Zachowania"),
        active.length || kindB
          ? h(
              "div",
              { class: "beh-active" },
              kindB ? h("span", { class: "beh-chip" }, kindB.label, h("button", { title: "Zwykły klocek", onClick: () => (upd(() => (p.kind = "normal")), renderProps(), renderExplorer()) }, ic("close"))) : "",
              active.map((sc) => {
                const b = BEHAVIORS.find((x) => x.id === behaviorIdOf(sc));
                return h(
                  "span",
                  { class: "beh-chip" },
                  h("button", { class: "beh-open", title: "Zobacz / zmień kod", onClick: () => editScript(sc) }, ic("script", 13), b?.label ?? sc.name),
                  h(
                    "button",
                    {
                      title: "Usuń zachowanie",
                      onClick: () => {
                        data.scripts = data.scripts.filter((x) => x !== sc);
                        changed();
                        renderScripts();
                        renderProps();
                      },
                    },
                    ic("close"),
                  ),
                );
              }),
            )
          : h("p", { class: "hint" }, "Kliknij, co ma robić ten klocek:"),
        h(
          "div",
          { class: "beh-grid" },
          BEHAVIORS.filter((b) => !activeIds.has(b.id) && b.kind !== p.kind).map((b) =>
            h("button", { class: "beh-btn", title: b.desc, onClick: () => applyBehavior(b, p) }, b.label),
          ),
        ),
      );
    }

    // ---------- skrypty ----------
    function renderScripts() {
      scriptsList.replaceChildren(
        ...(data.scripts.length
          ? data.scripts.map((s) =>
              h(
                "div",
                { class: "script-item" },
                h("button", { class: "script-open", onClick: () => editScript(s) }, s.type === "lua" ? "" : "", s.name),
                // serwer (zasady gry) albo gracz (efekty, klawisze, zdarzenia onServerEvent / fireServer)
                h(
                  "select",
                  {
                    class: "script-place",
                    title: "Gdzie działa kod: na serwerze (zasady gry) albo w przeglądarce gracza (efekty, klawisze - rozmowa z serwerem przez fireServer / onClientEvent)",
                    onChange: (e: Event) => {
                      if ((e.target as HTMLSelectElement).value === "client") s.side = "client";
                      else delete s.side;
                      changed();
                    },
                  },
                  h("option", { value: "server", selected: s.side !== "client" }, "Serwer"),
                  h("option", { value: "client", selected: s.side === "client" }, "Gracz"),
                ),
                // jak w Robloxie: klocek, w którym "siedzi" skrypt (script.Parent)
                h("input", {
                  class: "script-place",
                  value: s.parent ?? "",
                  placeholder: "W klocku…",
                  title: "Nazwa klocka, w którym jest skrypt - wtedy script.Parent to ten klocek",
                  maxlength: 60,
                  onChange: (e: Event) => {
                    const v = (e.target as HTMLInputElement).value.trim();
                    if (v) s.parent = v;
                    else delete s.parent;
                    changed();
                  },
                }),
                // gra z kilkoma miejscami: gdzie działa skrypt
                data.places?.length
                  ? h(
                      "select",
                      {
                        class: "script-place",
                        title: "Gdzie działa ten skrypt",
                        onChange: (e: Event) => {
                          const v = (e.target as HTMLSelectElement).value;
                          if (v === MAIN_PLACE) delete s.place;
                          else s.place = v;
                          changed();
                        },
                      },
                      [["*", "Wszędzie"], ...allPlaces(data).map((pl): [string, string] => [pl.id, pl.name])].map(([v, l]) =>
                        h("option", { value: v, selected: (s.place ?? MAIN_PLACE) === v }, l),
                      ),
                    )
                  : "",
                h("input", {
                  type: "checkbox",
                  title: "Włączony",
                  checked: s.enabled,
                  onChange: (e: Event) => ((s.enabled = (e.target as HTMLInputElement).checked), changed()),
                }),
                h(
                  "button",
                  {
                    class: "icon-btn",
                    title: "Usuń skrypt",
                    onClick: async () => {
                      if (!(await ask(`Usunąć skrypt „${s.name}”?`, "Usuń", "Anuluj", true))) return;
                      data.scripts = data.scripts.filter((x) => x !== s);
                      changed();
                      renderScripts();
                    },
                  },
                  ic("trash"),
                ),
              ),
            )
          : [h("p", { class: "muted" }, "Brak skryptów. Dodaj skrypt Lua albo z bloczków.")]),
      );
    }
    function addScript(type: "lua" | "blocks") {
      const s: WorldScript = {
        id: newId(),
        name: type === "lua" ? "Skrypt" : "Bloczki",
        type,
        enabled: true,
        source: type === "lua" ? '-- Twój skrypt Lua\nonPlayerJoin(function(player)\n  say("Cześć " .. playerName(player) .. "!")\nend)\n' : "",
        blocks: undefined,
      };
      data.scripts.push(s);
      changed();
      renderScripts();
      editScript(s);
    }
    function editScript(s: WorldScript) {
      openScriptEditor(s, (res) => {
        Object.assign(s, res);
        changed();
        renderScripts();
      });
    }

    // ---------- narzędzia ----------
    function renderTools() {
      toolsList.replaceChildren(
        ...(data.tools.length
          ? data.tools.map((t) =>
              h(
                "div",
                { class: "script-item" },
                h(
                  "button",
                  { class: "script-open", onClick: () => editTool(t), title: TOOL_TYPE_LABELS[t.type] },
                  toolIcon(t) + " ",
                  t.name,
                  t.starter ? h("span", { class: "tree-kind" }, " od startu") : null,
                ),
                h(
                  "button",
                  {
                    class: "icon-btn",
                    title: "Usuń narzędzie",
                    onClick: async () => {
                      if (!(await ask(`Usunąć „${t.name}”?`, "Usuń", "Anuluj", true))) return;
                      data.tools = data.tools.filter((x) => x !== t);
                      view.setTools(data.tools);
    view.setCharacters(data.characters, data.animations);
                      changed();
                      renderTools();
                      renderProps();
                    },
                  },
                  ic("trash"),
                ),
              ),
            )
          : [h("p", { class: "muted" }, "Brak narzędzi. Zrób miecz, pistolet albo apteczkę!")]),
      );
    }
    function editTool(t: ToolDef | null, then?: (t: ToolDef) => void) {
      if (!t && data.tools.length >= 30) return toast("Maksymalnie 30 narzędzi", "error");
      openToolEditor(t, (res) => {
        const i = data.tools.findIndex((x) => x.id === res.id);
        if (i >= 0) data.tools[i] = res;
        else data.tools.push(res);
        view.setTools(data.tools);
    view.setCharacters(data.characters, data.animations);
        changed();
        renderTools();
        renderProps();
        then?.(res);
      }, { anims: () => data.animations, characters: data.characters, meshes: data.meshes, tools: data.tools, saveAnim: saveAnimation });
    }
    function addPickup() {
      const place = (tool: ToolDef) =>
        addPart({ name: "Narzędzie " + tool.name, kind: "pickup", toolId: tool.id, sx: 3, sy: 0.4, sz: 3, color: "#ffd24a", material: "neon", collide: false });
      if (data.tools.length) place(data.tools[0]);
      else editTool(null, place);
    }

    // ---------- postacie ----------
    const itemRow = (icon: Node, label: string, extra: string, onOpen: () => void, onDelete: () => void) =>
      h(
        "div",
        { class: "script-item" },
        h("button", { class: "script-open", onClick: onOpen }, icon, label, extra ? h("span", { class: "tree-kind" }, " " + extra) : null),
        h("button", { class: "icon-btn", title: "Usuń", onClick: onDelete }, ic("trash")),
      );
    function renderCharacters() {
      charsList.replaceChildren(
        ...(data.characters.length
          ? data.characters.map((c) =>
              itemRow(ic("person"), c.name, data.playerCharacter === c.id ? "gracze" : c.model ? "model 3D" : "", () => editCharacter(c), async () => {
                if (!(await ask(`Usunąć postać „${c.name}”?`, "Usuń", "Anuluj", true))) return;
                data.characters = data.characters.filter((x) => x !== c);
                if (data.playerCharacter === c.id) data.playerCharacter = undefined;
                afterCharsChanged();
              }),
            )
          : [h("p", { class: "muted" }, "Brak postaci. Zrób NPC albo wygląd graczy, albo zaimportuj model .glb.")]),
      );
    }
    function afterCharsChanged() {
      view.setCharacters(data.characters, data.animations);
      changed();
      renderCharacters();
      renderAnimations();
      renderProps();
    }
    function saveCharacter(c: CharacterDef) {
      const i = data.characters.findIndex((x) => x.id === c.id);
      if (i >= 0) data.characters[i] = c;
      else data.characters.push(c);
      afterCharsChanged();
    }
    /**
     * Akcesorium z zaznaczonych klocków: środek zaznaczenia staje się środkiem akcesorium (potem przesuwa się je
     * nad głowę / na plecy w oknie). Jednostki świata = jednostki postaci (postać ma 5.2 wysokości).
     */
    function openAccessoryTool() {
      const sel = selParts();
      if (!sel.length) return openAccessoryCreator({ kind: "hat" });
      if (sel.length > UGC_ACC_LIMITS.parts) return toast(`Akcesorium może mieć najwyżej ${UGC_ACC_LIMITS.parts} klocków (zaznaczono ${sel.length})`, "error");
      const b = bounds(sel);
      const c = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2];
      const shapes: UgcShape[] = ["box", "sphere", "cylinder", "wedge"];
      const parts: UgcPart[] = sel.map((p) => ({
        shape: shapes.includes(p.shape as UgcShape) ? (p.shape as UgcShape) : "box",
        color: p.color,
        ...(p.material === "neon" ? { neon: true } : {}),
        p: [p.x - c[0], p.y - c[1], p.z - c[2]],
        s: [p.sx, p.sy, p.sz],
        r: [p.rx ?? 0, p.ry ?? 0, p.rz ?? 0],
      }));
      openAccessoryCreator({ kind: "hat", parts });
    }
    /** okno "Ubrania" (własne / z Robloxa): "Użyj na postaci" pyta, której postaci gry założyć ubranie */
    function openClothesTool() {
      openClothCreator({
        studio: true,
        start: "roblox",
        onApply: (type, itemId) => {
          const wear = (c: CharacterDef) => {
            saveCharacter({ ...c, look: { ...c.look, [type]: itemId } });
            toast(`Założono na postać „${c.name}”`, "good");
          };
          const fresh = () => {
            if (data.characters.length >= MAX_CHARACTERS) return toast(`Maksymalnie ${MAX_CHARACTERS} postaci`, "error");
            wear({ id: newId(), name: "Postać w ubraniu", look: { ...DEFAULT_AVATAR }, scale: 1, accessories: [] });
          };
          if (!data.characters.length) return fresh();
          let close = () => {};
          close = modal(
            "Której postaci założyć ubranie?",
            h(
              "div",
              { class: "ph-sheet" },
              ...data.characters.map((c) => h("button", { class: "ph-sheet-btn", onClick: () => (close(), wear(c)) }, ic("person", 24), h("span", null, h("b", null, c.name)))),
              h("button", { class: "ph-sheet-btn", onClick: () => (close(), fresh()) }, ic("plus", 24), h("span", null, h("b", null, "Nowa postać"))),
            ),
          );
        },
      });
    }
    function editCharacter(c: CharacterDef, opts?: { fitModel?: boolean }) {
      openCharacterEditor(c, data.animations, saveCharacter, opts);
    }
    function newCharacter() {
      if (data.characters.length >= MAX_CHARACTERS) return toast(`Maksymalnie ${MAX_CHARACTERS} postaci`, "error");
      editCharacter({ id: newId(), name: "Nowa postać", look: { ...DEFAULT_AVATAR }, scale: 1, accessories: [] });
    }
    async function importCharacter() {
      if (data.characters.length >= MAX_CHARACTERS) return toast(`Maksymalnie ${MAX_CHARACTERS} postaci`, "error");
      const f = await pickDataUrl([CHAR_EXT, ".glb", ".gltf"]);
      if (!f) return;
      const lower = f.name.toLowerCase();
      if (lower.endsWith(CHAR_EXT)) {
        try {
          const text = new TextDecoder().decode(Uint8Array.from(atob(f.dataUrl.split(",")[1] ?? ""), (ch) => ch.charCodeAt(0)));
          const c = parseCharacterFile(text);
          saveCharacter(c);
          toast(`Zaimportowano postać „${c.name}”`, "good");
          editCharacter(c);
        } catch (e) {
          toast((e as Error).message, "error");
        }
        return;
      }
      const mime = lower.endsWith(".gltf") ? "data:model/gltf+json;base64," : "data:model/gltf-binary;base64,";
      const data64 = f.dataUrl.replace(/^data:[^;]*;base64,/, mime);
      if (data64.length > MAX_MODEL_CHARS) return toast("Model jest za duży (maks. ok. 5 MB)", "error");
      const c: CharacterDef = {
        id: newId(),
        name: f.name.replace(/\.(glb|gltf)$/i, "").slice(0, 30) || "Model",
        look: { ...DEFAULT_AVATAR },
        scale: 1,
        accessories: [],
        model: { data: data64, scale: 1, x: 0, y: 0, z: 0, ry: 0, hideBody: true },
      };
      toast("Zaimportowano model - dopasowuję rozmiar…", "good");
      editCharacter(c, { fitModel: true });
    }

    // ---------- animacje ----------
    function renderAnimations() {
      animsList.replaceChildren(
        ...(data.animations.length
          ? data.animations.map((a) =>
              itemRow(ic("play", 14), a.name, a.emote ? "emotka" : a.loop ? "pętla" : "", () => openAnimEditor(a, data.characters, saveAnimation, { tools: data.tools, tool: data.tools.find((t) => t.useAnim === a.id) ?? null, meshes: data.meshes }), async () => {
                if (!(await ask(`Usunąć animację „${a.name}”?`, "Usuń", "Anuluj", true))) return;
                data.animations = data.animations.filter((x) => x !== a);
                afterCharsChanged();
              }),
            )
          : [h("p", { class: "muted" }, "Brak animacji. Zrób taniec, machanie albo animację dla NPC.")]),
      );
    }
    function saveAnimation(a: AnimDef) {
      const i = data.animations.findIndex((x) => x.id === a.id);
      if (i >= 0) data.animations[i] = a;
      else data.animations.push(a);
      afterCharsChanged();
    }
    function newAnimation() {
      if (data.animations.length >= MAX_ANIMATIONS) return toast(`Maksymalnie ${MAX_ANIMATIONS} animacji`, "error");
      const close = modal(
        "Nowa animacja",
        h(
          "div",
          { class: "templates-grid" },
          animTemplates().map((t) =>
            h(
              "button",
              {
                class: "template",
                onClick: () => {
                  close();
                  openAnimEditor(makeAnim(t.name), data.characters, saveAnimation, { tools: data.tools, meshes: data.meshes });
                },
              },
              h("b", null, t.name),
              h("span", { class: "muted" }, `${t.keyframes.length} klatek · ${t.duration} s${t.loop ? " · pętla" : ""}`),
            ),
          ),
          // ruchy jedzenia / picia jako punkt wyjścia do własnego ruchu użycia przedmiotu (potem: Narzędzie -> Własny ruch)
          ...FOOD_ANIMS.map((id) => {
            const label = TOOL_ANIMS.find((x) => x.id === id)?.label ?? id;
            return h(
              "button",
              {
                class: "template",
                onClick: () => {
                  close();
                  const a = clipToAnim(id, label.replace(/\s*\(.*$/, "").slice(0, 30), newId());
                  openAnimEditor(a, data.characters, saveAnimation, { tools: data.tools, tool: data.tools.find((t) => t.anim === id) ?? null, meshes: data.meshes });
                },
              },
              h("b", null, label.replace(/\s*\(.*$/, "")),
              h("span", { class: "muted" }, "Ruch jedzenia - przypisz go przedmiotowi w edytorze narzędzia"),
            );
          }),
        ),
      );
    }

    // ---------- asystent AI ----------
    let closeAi: (() => void) | null = null;
    let aiHostCache: AiHost | null = null;
    /** narzędzia asystenta na tej grze - wspólne dla okna AI i dla MCP (zewnętrzne programy) */
    function aiHost(): AiHost {
      if (aiHostCache) return aiHostCache;
      const key = src.worldId ? "w" + src.worldId : "f:" + meta.name;
      const tools = tools3d(
        {
          data,
          place: () => curPlace,
          switchPlace,
          focusPoint: () => camera.target,
          selection: () => selParts(),
          showParts: (parts) => (selectMany(parts), frameParts(parts)),
          lookAt: (x, y, z) => camera.setTarget(new Vector3(x, y, z)),
          added: (parts) => parts.forEach((p) => view.add(p)),
          updated: (parts) => {
            for (const p of parts) {
              if (!inPlace(p)) view.remove(p.id);
              else if (view.meshes.has(p.id)) view.apply(p);
              else view.add(p);
            }
            showSelection();
          },
          removed: (ids) => {
            for (const id of ids) view.remove(id);
            const gone = new Set(ids);
            if (selected && gone.has(selected.id)) select(null);
            else if (multi.some((p) => gone.has(p.id))) selectMany(multi.filter((p) => !gone.has(p.id)));
          },
          refresh: () => {
            view.setTools(data.tools);
            renderScripts();
            renderTools();
            renderCharacters();
            renderPlaces();
            applyPlaceSky();
          },
          terrain: (g) => {
            view.setTerrain(g);
            terrainPanel.reload();
            apexView?.terrainChanged();
          },
          changed: () => changed(),
        },
        chatFor(key).att,
      );
      return (aiHostCache = {
        mode: "3d",
        key,
        run: tools.run,
        context: tools.context,
        raw: tools.raw,
        begin: () => pushUndo(),
        end: () => {
          changed();
          renderExplorer();
          renderProps();
        },
      });
    }
    function openAi() {
      if (closeAi) return closeAi();
      aiBtn.classList.add("active");
      closeAi = openAssistant(
        el,
        aiHost(),
        () => {
          closeAi = null;
          aiBtn.classList.remove("active");
        },
      );
    }
    cleanups.push(() => closeAi?.());
    cleanups.push(registerStudioMcp(aiHost, meta.name));

    // ---------- GUI ----------
    function openGuis() {
      data.guis ??= [];
      const places = allPlaces(data).map((pl): [string, string] => [pl.id, (pl.gui ? "" : "") + pl.name]);
      openGuiEditor({ guis: data.guis, mode: "3d", wheres: places, places, onChange: () => changed() });
    }

    // ---------- ustawienia gry ----------
    let closeApex: (() => void) | null = null;
    function openApexView() {
      closeApex?.();
      closeApex = openApexPreview({
        data,
        selected: () => selected,
        mutate: (fn) => {
          pushUndo();
          fn();
          if (data.skybox) view.setSkybox(data.skybox);
          else view.setSky(data.skyColor);
          changed();
        },
      });
    }
    function openGameSettings() {
      const name = h("input", { value: meta.name, maxLength: 40 });
      const desc = h("textarea", { value: meta.description, maxLength: 500, rows: 3 });
      const maxP = h("input", { type: "number", min: "1", max: String(MAX_PLAYERS_LIMIT), value: String(meta.maxPlayers) });
      const sky = h("input", { type: "color", value: data.skyColor });
      // gotowe niebo: kafelki z podglądem, pierwszy = zwykły kolor
      let skybox = data.skybox ?? "";
      const skyGrid = h("div", { class: "sky-grid" });
      const renderSkyGrid = () =>
        skyGrid.replaceChildren(
          h(
            "button",
            { type: "button", class: "sky-tile" + (!skybox ? " on" : ""), onClick: () => ((skybox = ""), renderSkyGrid(), view.setSky(sky.value)) },
            h("span", { class: "sky-plain", style: `background:${sky.value}` }),
            h("span", null, ic("palette", 14), "Kolor"),
          ),
          ...SKYBOXES.map((s) =>
            h(
              "button",
              { type: "button", class: "sky-tile" + (skybox === s.id ? " on" : ""), title: s.name, onClick: () => ((skybox = s.id), renderSkyGrid(), view.setSkybox(s.id)) },
              skyPreview(s, 120, 60),
              h("span", null, s.name),
            ),
          ),
        );
      renderSkyGrid();
      sky.addEventListener("input", () => {
        if (!skybox) view.setSky(sky.value);
        renderSkyGrid();
      });
      // pora dnia i pogoda (silnik Apex): godzina, długość doby, pogoda, wiatr
      const at = data.atmosphere;
      const atOn = h("input", { type: "checkbox", checked: !!at });
      const atHour = h("input", { type: "range", min: "0", max: "24", step: "0.25", value: String(at?.hour ?? 12) });
      const atHourLbl = h("span", null, "");
      const fmtHour = () => ((Number(atHour.value) % 24).toFixed(2).replace(/\.00$/, ":00").replace(/\.25$/, ":15").replace(/\.5$/, ":30").replace(/\.75$/, ":45").replace(/^(\d):/, "0$1:"));
      const atCycle = h("input", { type: "number", min: "0", max: "7200", step: "10", value: String(at?.cycle ?? 0) });
      const atWeather = h("select", null, WEATHERS.map((w) => h("option", { value: w, selected: (at?.weather ?? "clear") === w }, { clear: "Słońce", rain: "Deszcz", snow: "Śnieg", storm: "Burza" }[w])));
      const atWind = h("input", { type: "range", min: "0", max: "1", step: "0.05", value: String(at?.wind ?? 0.15) });
      const atBox = h("div", { class: "form" });
      const syncAt = () => {
        atHourLbl.textContent = "Godzina startu: " + fmtHour();
        atBox.style.display = atOn.checked ? "" : "none";
      };
      atHour.addEventListener("input", syncAt);
      atOn.addEventListener("change", syncAt);
      atBox.append(
        h("label", null, atHourLbl, atHour),
        h("label", null, "Doba trwa (sekundy, 0 = czas stoi; np. 600 = 10 minut)", atCycle),
        h("label", null, "Pogoda na start", atWeather),
        h("label", null, "Wiatr", atWind),
        h("p", { class: "muted", style: "font-size:12px;margin:0" }, "Skrypty mogą to zmieniać: setHour, setDayCycle, setWeather, setWind. Działa w silniku Apex (domyślnym)."),
      );
      syncAt();
      const atEl = h("div", { class: "prop" }, h("label", { class: "check" }, atOn, h("span", null, "Pora dnia i pogoda (Apex)")), atBox);
      // przyroda (Apex): trawa na terenie i drzewa rozsiane masowo
      const natGrass = h("input", { type: "checkbox", checked: data.nature?.grass !== false });
      const natTrees = h("input", { type: "range", min: "0", max: "1", step: "0.05", value: String(data.nature?.trees ?? 0) });
      const natEl = h(
        "div",
        { class: "prop" },
        h("label", { class: "check" }, natGrass, h("span", null, "Trawa na trawiastym terenie (Apex)")),
        h("label", null, "Drzewa rozsiane po terenie (0 = brak, 1 = las)", natTrees),
      );
      const goreBox = h("input", { type: "checkbox", checked: !!data.gore });
      const goreEl = h("label", { class: "check" }, goreBox, h("span", null, "Krew (gore): plamy, kałuże i krwawe cząsteczki po trafieniu i śmierci (Apex)"));
      const goreStyle = h(
        "select",
        { disabled: !data.gore },
        h("option", { value: "" }, "Krew kreskówkowa (jak dotąd)"),
        h("option", { value: "realistic", selected: data.goreStyle === "realistic" }, "Bardzo realistyczna krew (rozbryzgi, kałuże, ściany)"),
      );
      goreBox.addEventListener("change", () => (goreStyle.disabled = !goreBox.checked));
      const goreStyleEl = h("label", { class: "prop" }, "Styl krwi", goreStyle);
      const grav = h("input", { type: "number", min: "10", max: "500", step: "1", value: String(data.gravity) });
      const pub = h("input", { type: "checkbox", checked: src.published });
      const pvp = h("input", { type: "checkbox", checked: data.pvp });
      const playerChar = h(
        "select",
        null,
        h("option", { value: "" }, "Własny awatar gracza"),
        data.characters.map((c) => h("option", { value: c.id, selected: data.playerCharacter === c.id }, c.name)),
      );
      const badges = badgeEditor(data.badges);
      const products = productEditor(data.products);
      const genreSel = genreSelect(data.genre);
      const audioLight = soundsLightEditor(data);
      const blocks = blocksEditor(data.blocks);
      const close = modal(
        "Ustawienia gry",
        h(
          "div",
          { class: "form" },
          h("label", null, "Nazwa", name),
          h("label", null, "Opis", desc),
          src.online && src.owner
            ? h("div", { class: "prop" }, h("span", null, "Miniaturka (obrazek na karcie gry)"), h("button", { type: "button", class: "btn small", onClick: () => openThumbnailDialog(src.worldId!, { capture: captureThumbnail }) }, "Zmień miniaturkę"))
            : null,
          h("label", null, "Kategoria (gracze znajdą grę w Hitach i wyszukiwarce)", genreSel),
          h("label", null, `Maks. graczy na serwer (1–${MAX_PLAYERS_LIMIT})`, maxP),
          h("div", { class: "prop" }, h("span", null, "Niebo (podgląd od razu w Studio)"), skyGrid),
          h("label", null, "Kolor nieba (gdy wybrane „Kolor”)", sky),
          atEl,
          natEl,
          goreEl,
          goreStyleEl,
          h("label", null, "Grawitacja (normalnie 196)", grav),
          h("label", null, "Wygląd graczy", playerChar),
          h("label", { class: "check" }, pvp, h("span", null, "PvP - gracze mogą się ranić broniami")),
          audioLight.el,
          blocks.el,
          badges.el,
          products.el,
          src.online
            ? h("label", { class: "check" }, pub, h("span", null, "Opublikowana - inni mogą w nią grać"))
            : h("p", { class: "muted", style: "font-size:13px;margin:0" }, "Gra z pliku - żeby ją opublikować, wyślij ją na serwer (Plik → Wyślij na serwer)."),
        ),
        [
          { label: "Anuluj", onClick: () => (close(), data.skybox ? view.setSkybox(data.skybox) : view.setSky(data.skyColor)) },
          {
            label: "Zapisz",
            kind: "primary",
            onClick: async () => {
              data.skyColor = sky.value;
              if (skybox) data.skybox = skybox;
              else delete data.skybox;
              if (atOn.checked) {
                const a: Atmosphere = { hour: Number(atHour.value) % 24, wind: Number(atWind.value) };
                const cyc = Number(atCycle.value);
                if (cyc > 0) a.cycle = Math.min(7200, Math.max(20, cyc));
                if (atWeather.value !== "clear") a.weather = atWeather.value as WeatherId;
                data.atmosphere = a;
              } else delete data.atmosphere;
              if (goreBox.checked) data.gore = true;
              else delete data.gore;
              if (goreBox.checked && (goreStyle as HTMLSelectElement).value === "realistic") data.goreStyle = "realistic";
              else delete data.goreStyle;
              {
                const nat: Nature = {};
                if (!natGrass.checked) nat.grass = false;
                if (Number(natTrees.value) > 0) nat.trees = Number(natTrees.value);
                if (Object.keys(nat).length) data.nature = nat;
                else delete data.nature;
              }
              data.gravity = Math.min(500, Math.max(10, Number(grav.value) || 196.2));
              data.pvp = pvp.checked;
              const al = audioLight.read();
              for (const k of ["sounds", "music", "light"] as const) delete data[k];
              Object.assign(data, JSON.parse(JSON.stringify(al)));
              data.badges = badges.read();
              const b = blocks.read();
              if (JSON.stringify(b ?? null) !== JSON.stringify(data.blocks ?? null)) {
                if (b) data.blocks = b;
                else delete data.blocks;
                loadVoxels();
              }
              if (genreSel.value) data.genre = genreSel.value;
              else delete data.genre;
              const prod = products.read();
              if (prod.length) data.products = prod;
              else delete data.products;
              data.playerCharacter = playerChar.value || undefined;
              renderCharacters();
              if (data.skybox) view.setSkybox(data.skybox);
              else view.setSky(data.skyColor);
              meta.name = name.value.trim().slice(0, 40) || meta.name;
              meta.description = desc.value.slice(0, 500);
              meta.maxPlayers = Math.min(MAX_PLAYERS_LIMIT, Math.max(1, Math.round(Number(maxP.value) || 30)));
              src.published = pub.checked;
              close();
              if (src.online) {
                if (await save(true)) toast("Zapisano ustawienia", "good");
              } else changed();
            },
          },
        ],
      );
    }

    // ---------- klawiatura ----------
    const keys = new Set<string>();
    const onKeyDown = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || document.querySelector(".gui-editor")) return;
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && e.key === "s") (e.preventDefault(), save());
      else if (ctrl && e.key === "z") (e.preventDefault(), doUndo());
      else if (ctrl && e.key === "y") (e.preventDefault(), doRedo());
      else if (ctrl && e.key === "d") (e.preventDefault(), duplicate());
      else if (ctrl && e.key === "c") (e.preventDefault(), copySelection());
      else if (ctrl && e.key === "v") (e.preventDefault(), paste());
      else if (ctrl && e.key === "a") (e.preventDefault(), selectMany(placeParts().filter((p) => !p.locked && !hiddenIds.has(p.id))));
      else if (ctrl && e.key.toLowerCase() === "g") (e.preventDefault(), e.shiftKey ? unionSel() : groupSel());
      else if (ctrl && e.key === "f") (e.preventDefault(), showLeftTab("objects"), leftPanel.classList.add("open"), explorerSearch.focus(), explorerSearch.select());
      else if (ctrl) return;
      else if (e.key === "Delete" || e.key === "Backspace") remove();
      else if (e.key.startsWith("Arrow") || e.key === "PageUp" || e.key === "PageDown") (e.preventDefault(), nudge(e.key, e.shiftKey));
      else if (e.key === "End") dropSel();
      else if (e.key === "Home") frameParts(placeParts());
      else if (e.key === "Escape") select(null);
      else if (e.key === "?") openShortcuts();
      else if (e.key === "l" || e.key === "L") lockSel();
      else if (e.key === "h" || e.key === "H") e.shiftKey ? showAllHidden() : setHidden(selParts(), true);
      else if (e.key === "t" || e.key === "T") topView();
      else if (e.key === "g" || e.key === "G") ((showGridFloor = !showGridFloor), updateStatus());
      else if (e.key === "1") setTool("select");
      else if (e.key === "2") setTool("move");
      else if (e.key === "3") setTool("scale");
      else if (e.key === "4") setTool("rotate");
      else if (e.key === "r" || e.key === "R") rotate();
      else if (e.key === "f" || e.key === "F") focus();
      else keys.add(e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => keys.delete(e.code);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    cleanups.push(() => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("beforeunload", onBeforeUnload);
    });

    // WASD przesuwa kamerę (W = do przodu, tam gdzie patrzysz), Q/E w dół/górę
    const flyCamera = (dt: number) => {
      if (keys.size === 0) return;
      const speed = flySpeed * (keys.has("ShiftLeft") || keys.has("ShiftRight") ? 2.5 : 1) * dt;
      // W/S lecą dokładnie tam, gdzie patrzy kamera (też w górę i w dół), jak w Roblox Studio
      const f = camera.target.subtract(camera.position).normalize();
      const l = Math.hypot(f.x, f.z) || 1;
      const r = new Vector3(f.z / l, 0, -f.x / l);
      const move = Vector3.Zero();
      if (keys.has("KeyW")) move.addInPlace(f);
      if (keys.has("KeyS")) move.subtractInPlace(f);
      if (keys.has("KeyD")) move.addInPlace(r);
      if (keys.has("KeyA")) move.subtractInPlace(r);
      if (keys.has("KeyE")) move.y += 1;
      if (keys.has("KeyQ")) move.y -= 1;
      camera.target.addInPlace(move.scale(speed));
    };
    // pętla klatek Studia: lot kamerą (WASD) i rysowanie przez Apex
    let rafId = 0;
    let lastFrame = performance.now();
    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - lastFrame) / 1000);
      lastFrame = now;
      flyCamera(dt);
      apexView?.frame(dt);
    };
    rafId = requestAnimationFrame(tick);
    cleanups.push(() => cancelAnimationFrame(rafId));

    renderToolbox();
    showLeftTab(data.parts.length > 3 ? "objects" : "toolbox");
    leftPanel.classList.remove("open");
    renderExplorer();
    renderProps();
    renderScripts();
    renderTools();
    renderCharacters();
    renderAnimations();
    setTool("move");
    renderPlaces();
    updateStatus();
    if (startDirty) changed();
    if (shouldShowGuide("3d")) setTimeout(() => !disposed && openGuide("3d"), 600);

    // ---------- współpraca: inni twórcy tej gry na żywo ----------
    /** zmiany od innych twórców - widok i panele */
    function applyRemote(c: RemoteChange) {
      const f = new Set(c.fields);
      for (const p of c.parts) {
        // klocek z innego miejsca (albo przeniesiony do innego) - nie na tej planszy
        if (!inPlace(p)) view.remove(p.id);
        else if (view.meshes.has(p.id)) view.apply(p);
        else view.add(p);
      }
      if (f.has("places") && !allPlaces(data).some((x) => x.id === curPlace)) switchPlace(MAIN_PLACE);
      else if (f.has("places")) renderPlaces();
      for (const id of c.del) view.remove(id);
      if (f.has("tools")) view.setTools(data.tools), renderTools();
      if (f.has("characters") || f.has("animations")) view.setCharacters(data.characters, data.animations), renderCharacters(), renderAnimations();
      if (f.has("scripts")) renderScripts();
      if (f.has("skybox") || f.has("skyColor") || f.has("places")) applyPlaceSky();
      if (f.has("terrain")) terrainPanel.reload();
      if (f.has("blocks")) loadVoxels();
      if (selected && c.del.includes(selected.id)) select(null);
      else if (selected && c.parts.includes(selected)) {
        // nie odświeżamy pól, w których ktoś właśnie pisze
        if (!props.contains(document.activeElement)) renderProps();
      }
      renderExplorer();
      collab?.refreshFrames();
    }
    if (src.online && src.worldId && session.user) {
      collab = new Collab({
        worldId: src.worldId,
        data,
        camera,
        selectedId: () => selected?.id ?? null,
        onRemote: applyRemote,
        onEditors: (list) => renderEditors(list),
        onState: (srv) => {
          // ktoś edytował wcześniej - stan z serwera jest aktualny
          const keep = new Set(srv.parts.map((p) => p.id));
          const del = data.parts.filter((p) => !keep.has(p.id)).map((p) => p.id);
          const fields = (["scripts", "tools", "characters", "animations", "skyColor", "skybox", "gravity", "pvp", "playerCharacter", "badges", "products", "sounds", "music", "light", "atmosphere", "nature", "gore", "goreStyle", "textures", "genre", "terrain", "guis", "places", "startPlace", "blocks"] as const).filter(
            (k) => JSON.stringify(srv[k] ?? null) !== JSON.stringify(data[k] ?? null),
          );
          for (const k of fields) {
            if (srv[k] === undefined) delete data[k];
            else (data as unknown as Record<string, unknown>)[k] = srv[k];
          }
          const byId = new Map(data.parts.map((p) => [p.id, p]));
          const parts = srv.parts.map((p) => {
            const cur = byId.get(p.id);
            if (!cur) return p;
            for (const k of Object.keys(cur)) if (!(k in p)) delete (cur as unknown as Record<string, unknown>)[k];
            return Object.assign(cur, p);
          });
          data.parts = parts;
          applyRemote({ parts, del, fields });
        },
      });
      cleanups.push(() => collab?.dispose());
    }
    function renderEditors(list: Editor[]) {
      editorsBtn.replaceChildren(
        ...list.slice(0, 5).map((e) => h("span", { class: "ed-dot", style: `background:${e.color}`, title: e.username }, e.username.slice(0, 1).toUpperCase())),
        h("span", null, list.length ? `${list.length + 1} w Studiu` : "Współpraca"),
      );
    }
    renderEditors([]);
  }

  return () => {
    disposed = true;
    cleanups.forEach((f) => f());
    el.remove();
  };
}
