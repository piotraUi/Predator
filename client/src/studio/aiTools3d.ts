// Narzędzia asystenta AI dla Studia 3D - wykonywane na otwartej grze (klocki, miejsca, skrypty, GUI, test).
import type { BadgeDef, Part, ProductDef, ToolDef, WorldData } from "../../../shared/types.ts";
import { DEFAULT_LIGHT, WEATHERS } from "../../../shared/types.ts";
import { baseplate, MAX_ANIMATIONS, MAX_CHARACTERS, MAX_PARTS, MAX_PRODUCTS, MAX_SOUNDS, newId, sanitizeAnimation, sanitizeAudioLight, sanitizeCharacter, sanitizeProducts, sanitizeWorld, spawnPart } from "../../../shared/world.ts";
import { DEFAULT_AVATAR } from "../../../shared/catalog.ts";
import { SOUND_LIBRARY } from "../../../shared/soundLibrary.ts";
import { TerrainGrid } from "../../../shared/terrain.ts";
import { generateTerrain, TERRAIN_STYLES, type TerrainStyle } from "../../../shared/terrainGen.ts";
import { JOINTS } from "../../../shared/types.ts";
import { allPlaces, findPlace, MAIN_PLACE, MAX_PLACES, placeOf } from "../../../shared/places.ts";
import { SKYBOXES } from "../../../shared/skybox.ts";
import { exampleOf, listBlueprints } from "../../../shared/blueprints/catalog.ts";
import { placeParts, type PartLike } from "../../../shared/ai/localFormat.ts";
import { floatingParts, floatingWarning } from "../../../shared/ai/floating.ts";
import { readSkill } from "../../../shared/ai/skills.ts";
import { makeUnion } from "../../../shared/csg.ts";
import { behaviorScript, BEHAVIORS, MODEL_BEHAVIOR, TOOLBOX } from "./toolbox.ts";
import { modelBounds, scaleModel } from "./gizmo.ts";
import { guisSummary, guiTool, list, n, r2, runTest, s, same, scriptsSummary, scriptTool, ToolError, type AiAttachments, type Args } from "./aiCommon.ts";
import { renderGuiTool } from "./aiGuiRender.ts";

/** to, czego narzędzia potrzebują od Studia 3D */
export interface Studio3DHooks {
  data: WorldData;
  place(): string;
  switchPlace(id: string): void;
  focusPoint(): { x: number; y: number; z: number };
  selection(): Part[];
  showParts(parts: Part[]): void;
  lookAt(x: number, y: number, z: number): void;
  /** klocki dodane / zmienione / usunięte (widok na planszy) */
  added(parts: Part[]): void;
  updated(parts: Part[]): void;
  removed(ids: string[]): void;
  /** panele: skrypty, narzędzia, miejsca, niebo, eksplorator */
  refresh(): void;
  /** teren w danych się zmienił (null = usunięty): odśwież widok i panel terenu */
  terrain?(grid: TerrainGrid | null): void;
  changed(): void;
}

const PART_KEYS = ["name", "shape", "kind", "x", "y", "z", "sx", "sy", "sz", "rx", "ry", "rz", "color", "material", "transparency", "collide", "spin", "label", "vehicle", "breakable", "shred", "destructible", "link", "piston", "npcHp", "respawn", "locked", "light", "click", "dynamic", "bounce", "negate", "texture", "emitter"] as const;

export function tools3d(hk: Studio3DHooks, att: AiAttachments) {
  const data = () => hk.data;
  const d0 = data;
  const placeName = (id: string | undefined) => (id === "*" ? "*" : (findPlace(data(), id || MAIN_PLACE)?.name ?? id ?? ""));
  const resolvePlace = (v: string) => (v === "*" ? "*" : findPlace(data(), v)?.id);
  const placeArg = (v: unknown) => {
    if (typeof v !== "string" || !v) return hk.place();
    const id = findPlace(data(), v)?.id;
    if (!id) throw new ToolError(`No place "${v}". Places: ${allPlaces(data()).map((p) => p.name).join(", ")}`);
    return id;
  };
  const inPlace = (pl: string) => data().parts.filter((p) => placeOf(p) === pl);

  /** pola od modelu -> pola klocka (narzędzie i postać po nazwie) */
  function partFields(spec: Args): Partial<Part> {
    const out: Record<string, unknown> = {};
    for (const k of PART_KEYS) if (spec[k] !== undefined && spec[k] !== null) out[k] = spec[k];
    if (typeof spec.tool === "string") {
      const t = data().tools.find((x) => same(x.name, spec.tool as string));
      if (!t) throw new ToolError(`No tool "${spec.tool}" - create it first with save_tool`);
      out.toolId = t.id;
      out.kind ??= "pickup";
    }
    if (typeof spec.character === "string") {
      const c = data().characters.find((x) => same(x.name, spec.character as string));
      if (!c) throw new ToolError(`No character "${spec.character}". Characters: ${data().characters.map((x) => x.name).join(", ") || "none"}`);
      out.characterId = c.id;
      out.kind ??= "npc";
    }
    return out as Partial<Part>;
  }
  /** klocek przez sanitizeWorld (te same zasady co zapis na serwerze) */
  const clean = (p: Partial<Part>): Part => sanitizeWorld({ parts: [p], places: data().places }).parts[0];
  const brief = (p: Part) => {
    const o: Record<string, unknown> = { id: p.id, name: p.name, kind: p.kind, shape: p.shape, pos: [r2(p.x), r2(p.y), r2(p.z)], size: [r2(p.sx), r2(p.sy), r2(p.sz)], color: p.color };
    if (p.ry || p.rx || p.rz) o.rot = [p.rx ?? 0, p.ry, p.rz ?? 0];
    if (p.material && p.material !== "plastic") o.material = p.material;
    if (p.transparency) o.transparency = p.transparency;
    if (!p.collide) o.collide = false;
    if (p.group) o.model = p.group;
    if (p.label) o.label = p.label;
    if (p.spin) o.spin = true;
    if (p.locked) o.locked = true;
    if (p.vehicle) o.vehicle = p.vehicle;
    return o;
  };
  function targets(c: Args): Part[] {
    if (typeof c.id === "string") {
      const p = data().parts.find((x) => x.id === c.id);
      if (!p) throw new ToolError(`No part with id ${c.id}`);
      return [p];
    }
    if (typeof c.name === "string") {
      const list = inPlace(hk.place()).filter((x) => x.name === c.name);
      if (!list.length) throw new ToolError(`No part named "${c.name}" in this place`);
      return list;
    }
    throw new ToolError("Give id or name");
  }

  /** klocki wskazane przez ids / names / model (nazwa lub id grupy); wskazany klocek ciągnie za sobą cały swój model */
  function pick(c: Args): Part[] {
    const ids = new Set(list<string>(c.ids));
    const names = new Set(list<string>(c.names));
    const pl = hk.place();
    const model = typeof c.model === "string" && c.model ? c.model : undefined;
    const hit = d0().parts.filter((p) => ids.has(p.id) || (placeOf(p) === pl && (names.has(p.name) || (model !== undefined && (p.name === model || p.group === model)))));
    const groups = new Set(hit.map((p) => p.group).filter(Boolean));
    return d0().parts.filter((p) => hit.includes(p) || (p.group && groups.has(p.group)));
  }

  function overview() {
    const d = data();
    const pl = hk.place();
    const parts = inPlace(pl);
    const ext = parts.length
      ? parts.reduce(
          (a, p) => ({ minX: Math.min(a.minX, p.x - p.sx / 2), maxX: Math.max(a.maxX, p.x + p.sx / 2), minY: Math.min(a.minY, p.y - p.sy / 2), maxY: Math.max(a.maxY, p.y + p.sy / 2), minZ: Math.min(a.minZ, p.z - p.sz / 2), maxZ: Math.max(a.maxZ, p.z + p.sz / 2) }),
          { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity },
        )
      : null;
    const names = new Map<string, { count: number; kind: string }>();
    for (const p of parts) {
      const e = names.get(p.name) ?? { count: 0, kind: p.kind };
      e.count++;
      names.set(p.name, e);
    }
    const f = hk.focusPoint();
    return {
      editing_place: placeName(pl),
      places: allPlaces(d).map((p) => ({ name: p.name, parts: inPlace(p.id).length, ...(p.gui ? { gui_only: true } : {}), ...((d.startPlace ?? MAIN_PLACE) === p.id ? { start: true } : {}) })),
      parts_in_place: parts.length,
      parts_total: d.parts.length,
      max_parts: MAX_PARTS,
      extents: ext && Object.fromEntries(Object.entries(ext).map(([k, v]) => [k, r2(v)])),
      spawns: parts.filter((p) => p.kind === "spawn").map((p) => ({ id: p.id, pos: [r2(p.x), r2(p.y), r2(p.z)] })),
      part_names: [...names.entries()]
        .sort((a, b) => b[1].count - a[1].count)
        .slice(0, 80)
        .map(([nm, e]) => `${nm} ×${e.count}${e.kind !== "normal" ? ` (${e.kind})` : ""}`),
      camera_focus: { x: r2(f.x), y: r2(f.y), z: r2(f.z) },
      selection: hk.selection().slice(0, 30).map(brief),
      scripts: scriptsSummary(d, d.places?.length ? placeName : undefined),
      guis: guisSummary({ mode: "3d", data: d, att }),
      tools: d.tools.map((t) => `${t.name} (${t.type}, ${t.model}${t.starter ? ", starter" : ""})`),
      characters: d.characters.map((c) => c.name),
      animations: d.animations.map((a) => a.name),
      sounds: (d.sounds ?? []).map((x) => x.name),
      music: d.music ?? "",
      badges: (d.badges ?? []).map((b) => `${b.icon} ${b.name} (${b.trigger})`),
      products: (d.products ?? []).map((p) => p.name),
      settings: { skyColor: d.skyColor, skybox: d.skybox ?? "", gravity: d.gravity, pvp: d.pvp, genre: d.genre ?? "", light: d.light ?? DEFAULT_LIGHT, terrain: !!d.terrain },
      attached_images: att.images.length,
    };
  }

  async function run(name: string, a: Args): Promise<unknown> {
    const d = data();
    switch (name) {
      case "get_overview":
        return overview();
      case "find_parts": {
        const pl = placeArg(a.place);
        let res = a.selected ? hk.selection() : inPlace(pl);
        const nm = s(a.name)?.toLowerCase();
        if (nm) res = res.filter((p) => p.name.toLowerCase().includes(nm));
        if (typeof a.kind === "string") res = res.filter((p) => p.kind === a.kind);
        const near = a.near as Args | undefined;
        if (near && n(near.radius) !== undefined) {
          const [x, y, z, rad] = [n(near.x) ?? 0, n(near.y) ?? 0, n(near.z) ?? 0, n(near.radius)!];
          res = res.filter((p) => Math.hypot(p.x - x, p.y - y, p.z - z) <= rad);
        }
        const limit = Math.min(300, Math.max(1, n(a.limit) ?? 80));
        return { total: res.length, parts: res.slice(0, limit).map(brief), ...(res.length > limit ? { note: `showing ${limit} of ${res.length} - narrow the filter` } : {}) };
      }
      case "read_skill": {
        const r = readSkill(String(a.name ?? ""));
        if (!r.ok) throw new ToolError(r.text);
        return { skill: r.text };
      }
      case "list_examples":
        return { count: listBlueprints().length, examples: listBlueprints().map((b) => ({ id: b.id, name: `${b.pl} / ${b.en}`, footprint: `${b.foot[0]}x${b.foot[1]}`, parts: b.parts, ...(b.options ? { options: b.options } : {}) })) };
      case "get_example": {
        const ids = list<string>(a.ids).slice(0, 3);
        if (!ids.length) throw new ToolError("Give 1-3 example ids (see list_examples)");
        const seed = n(a.seed);
        const out = ids.map((id) => exampleOf(String(id), {}, seed === undefined ? 1 : seed));
        const bad = ids.filter((_, i) => !out[i]);
        if (bad.length) throw new ToolError(`Unknown example id: ${bad.join(", ")}. Use list_examples.`);
        return { format: "Each parts line: shape|name|x|y|z|sx|sy|sz|#color|options (shape letters: b box, s sphere, c cylinder, w wedge; omitted options mean defaults). x,y,z = part CENTER. Local coordinates: building center x=0,z=0, ground y=0, front faces -Z.", examples: out };
      }
      case "list_toolbox": {
        const q = s(a.search)?.toLowerCase();
        const found = TOOLBOX.map((m) => ({ id: `${m.cat}/${m.id}`, name: m.name, category: m.cat })).filter((m, i, all) => all.findIndex((x) => x.id === m.id) === i && (!q || `${m.id} ${m.name}`.toLowerCase().includes(q)));
        return { count: found.length, models: found };
      }
      case "insert_model": {
        const wanted = String(a.model ?? "").trim().toLowerCase();
        const m = TOOLBOX.find((x) => `${x.cat}/${x.id}`.toLowerCase() === wanted) ?? TOOLBOX.find((x) => x.name.toLowerCase() === wanted || x.id.toLowerCase() === wanted);
        if (!m) throw new ToolError(`No Toolbox model "${a.model}". Use list_toolbox.`);
        const x = n(a.x), z = n(a.z);
        if (x === undefined || z === undefined) throw new ToolError("Give x and z");
        const defs = m.parts().map((p) => ({ ...p, x: p.x ?? 0, y: p.y ?? (p.sy ?? 1) / 2, z: p.z ?? 0 }));
        if (d.parts.length + defs.length > MAX_PARTS) throw new ToolError(`Too many parts: the game has ${d.parts.length}, max ${MAX_PARTS}`);
        const pl = placeArg(a.place);
        const k = Math.min(20, Math.max(0.1, n(a.scale) ?? 1));
        const base = defs.length > 1 ? m.name : (defs[0].name ?? m.name);
        // wolna nazwa - zachowania działają po nazwie
        const root = (s(a.name) || base).slice(0, 36);
        let name = root;
        for (let i = 2; d.parts.some((p) => p.name === name); i++) name = `${root} ${i}`;
        const group = defs.length > 1 ? newId() : undefined;
        const made = placeParts(
          defs.map((p) => ({ ...p, x: p.x * k, y: p.y * k, z: p.z * k, sx: (p.sx ?? 4) * k, sy: (p.sy ?? 1) * k, sz: (p.sz ?? 2) * k })) as PartLike[],
          { at: [x, z], yaw: n(a.yaw) ?? 0, y: n(a.y) ?? 0 },
        ).map((p) => clean({ ...(p as unknown as Partial<Part>), name, id: newId(), ...(group ? { group } : {}), ...(pl !== MAIN_PLACE ? { place: pl } : {}) }));
        const behavior = BEHAVIORS.find((b) => b.id === MODEL_BEHAVIOR[m.id]);
        if (behavior?.kind) for (const p of made) p.kind = behavior.kind;
        d.parts.push(...made);
        hk.added(made.filter((p) => placeOf(p) === hk.place()));
        if (behavior?.lua) {
          const target = behavior.id === "teleport" ? `${name} cel` : undefined;
          if (target) {
            const goal = clean({ ...made[0], id: newId(), group: undefined, name: target, x: made[0].x + 20, color: "#b388ff", material: "neon" });
            d.parts.push(goal);
            hk.added(placeOf(goal) === hk.place() ? [goal] : []);
          }
          d.scripts.push(behaviorScript(behavior, name, target));
          hk.refresh();
        }
        return { inserted: name, parts: made.length, ...(behavior ? { behavior: behavior.id } : {}), size: modelBounds(made) };
      }
      case "create_parts": {
        const origin = a.origin as Args | undefined;
        if (origin && Array.isArray(a.parts)) {
          a = { ...a, parts: placeParts(a.parts as never[], { at: [n(origin.x) ?? 0, n(origin.z) ?? 0], yaw: n(origin.yaw) ?? 0, y: n(origin.y) ?? 0 }) };
        }
        const specs = list(a.parts).slice(0, 400);
        if (!specs.length) throw new ToolError("No parts given");
        if (d.parts.length + specs.length > MAX_PARTS) throw new ToolError(`Too many parts: the game has ${d.parts.length}, max ${MAX_PARTS}`);
        const pl = placeArg(a.place);
        const group = typeof a.model_name === "string" && a.model_name && specs.length > 1 ? newId() : undefined;
        const made = specs.map((sp) => {
          const p = clean({ ...partFields(sp), id: newId(), ...(group ? { group } : {}), ...(pl !== MAIN_PLACE ? { place: pl } : {}) });
          if (group && !sp.name) p.name = String(a.model_name).slice(0, 40);
          return p;
        });
        const warning = floatingWarning(floatingParts(made, inPlace(pl)));
        d.parts.push(...made);
        hk.added(made.filter((p) => placeOf(p) === hk.place()));
        // ostrzeżenie na początku, żeby długa lista id go nie zasłoniła
        return { ...(warning ? { warning } : {}), created: made.length, ids: made.map((p) => ({ id: p.id, name: p.name })), ...(pl !== hk.place() ? { note: `Created in place "${placeName(pl)}" (not the one open in the editor)` } : {}) };
      }
      case "update_parts": {
        const changed: Part[] = [];
        for (const c of list(a.changes)) {
          for (const p of targets(c)) {
            const set = c.set ? partFields(c.set as Args) : {};
            const mv = (c.move ?? {}) as Args;
            const next = clean({ ...p, ...set, x: p.x + (n(mv.dx) ?? 0) + 0, y: p.y + (n(mv.dy) ?? 0), z: p.z + (n(mv.dz) ?? 0), ...(set.x !== undefined ? { x: set.x } : {}), ...(set.y !== undefined ? { y: set.y } : {}), ...(set.z !== undefined ? { z: set.z } : {}) });
            for (const k of Object.keys(p)) if (!(k in next)) delete (p as unknown as Args)[k];
            Object.assign(p, next);
            changed.push(p);
          }
        }
        hk.updated(changed);
        const moved = new Set(changed);
        const warning = floatingWarning(floatingParts(changed, changed.length ? inPlace(placeOf(changed[0])).filter((p) => !moved.has(p)) : []));
        return { updated: changed.length, ...(warning ? { warning } : {}) };
      }
      case "union_parts": {
        const ids = new Set(list<string>(a.ids));
        const names = new Set(list<string>(a.names));
        const pl = hk.place();
        const parts = d.parts.filter((p) => ids.has(p.id) || (names.has(p.name) && placeOf(p) === pl));
        const meshes = (d.meshes ??= {});
        const id = "u" + newId();
        let made;
        try {
          made = makeUnion(parts.filter((p) => !p.negate), parts.filter((p) => p.negate), meshes, id);
        } catch (e) {
          throw new ToolError((e as Error).message);
        }
        meshes[id] = made.mesh;
        if (typeof a.name === "string" && a.name) made.part.name = a.name.slice(0, 60);
        const del = new Set(parts.map((p) => p.id));
        d.parts = d.parts.filter((p) => !del.has(p.id));
        hk.removed([...del]);
        d.parts.push(made.part);
        hk.added([made.part]);
        return { id, name: made.part.name, size: [made.part.sx, made.part.sy, made.part.sz], from: parts.length };
      }
      case "delete_parts": {
        const ids = new Set(list<string>(a.ids));
        const names = new Set(list<string>(a.names));
        const pl = hk.place();
        const gone = d.parts.filter((p) => ids.has(p.id) || (names.has(p.name) && placeOf(p) === pl));
        if (!gone.length) throw new ToolError("Nothing matched");
        const del = new Set(gone.map((p) => p.id));
        d.parts = d.parts.filter((p) => !del.has(p.id));
        hk.removed([...del]);
        return { deleted: del.size };
      }
      case "game_settings": {
        const raw: Args = {};
        if (typeof a.skyColor === "string") raw.skyColor = a.skyColor;
        if (typeof a.skybox === "string") {
          if (a.skybox && !SKYBOXES.some((x) => x.id === a.skybox)) throw new ToolError(`Unknown skybox. Use: ${SKYBOXES.map((x) => x.id).join(", ")}`);
          if (a.skybox) d.skybox = a.skybox;
          else delete d.skybox;
        }
        if (n(a.gravity) !== undefined) d.gravity = Math.min(500, Math.max(10, n(a.gravity)!));
        if (typeof a.pvp === "boolean") d.pvp = a.pvp;
        if (typeof a.genre === "string") d.genre = a.genre;
        if (/^#[0-9a-fA-F]{6}$/.test(String(raw.skyColor ?? ""))) d.skyColor = raw.skyColor as string;
        if (a.brightness !== undefined || a.fog !== undefined || a.flashlight !== undefined) {
          const l = { ...DEFAULT_LIGHT, ...d.light };
          if (n(a.brightness) !== undefined) l.brightness = Math.min(1, Math.max(0.05, n(a.brightness)!));
          if (n(a.fog) !== undefined) l.fog = Math.max(0, n(a.fog)!);
          if (typeof a.flashlight === "boolean") l.flashlight = a.flashlight;
          d.light = l;
        }
        if (n(a.hour) !== undefined || n(a.cycle) !== undefined || typeof a.weather === "string" || n(a.wind) !== undefined) {
          const at = { ...d.atmosphere };
          if (n(a.hour) !== undefined) at.hour = Math.min(24, Math.max(0, n(a.hour)!));
          if (n(a.cycle) !== undefined) at.cycle = Math.min(3600, Math.max(0, n(a.cycle)!));
          if (typeof a.weather === "string") {
            if (!(WEATHERS as readonly string[]).includes(a.weather)) throw new ToolError(`Weather: ${WEATHERS.join(", ")}`);
            at.weather = a.weather as (typeof WEATHERS)[number];
          }
          if (n(a.wind) !== undefined) at.wind = Math.min(1, Math.max(0, n(a.wind)!));
          d.atmosphere = at;
        }
        if (n(a.trees) !== undefined || typeof a.grass === "boolean") {
          const nat = { ...d.nature };
          if (n(a.trees) !== undefined) nat.trees = Math.min(1, Math.max(0, n(a.trees)!));
          if (typeof a.grass === "boolean") nat.grass = a.grass;
          d.nature = nat;
        }
        if (typeof a.flicker === "boolean") d.light = { ...DEFAULT_LIGHT, ...d.light, flicker: a.flicker };
        if (typeof a.gore === "boolean") a.gore ? (d.gore = true) : (delete d.gore, delete d.goreStyle);
        if (a.gore_style === "realistic" || a.gore_style === "cartoon") {
          if (a.gore_style === "realistic") (d.gore = true, (d.goreStyle = "realistic"));
          else delete d.goreStyle;
        }
        if (typeof a.player_character === "string") {
          if (!a.player_character) delete d.playerCharacter;
          else {
            const c = d.characters.find((x) => same(x.name, a.player_character as string));
            if (!c) throw new ToolError(`No character "${a.player_character}"`);
            d.playerCharacter = c.id;
          }
        }
        hk.refresh();
        return { ok: true };
      }
      case "manage_place": {
        const action = s(a.action);
        const nm = (s(a.name, 40) ?? "").trim();
        if (action === "create") {
          if ((d.places?.length ?? 0) >= MAX_PLACES) throw new ToolError(`Max ${MAX_PLACES} places`);
          if (findPlace(d, nm)) throw new ToolError(`Place "${nm}" already exists`);
          const pl = { id: newId(), name: nm || "Miejsce", ...(a.gui_only ? { gui: true } : {}), ...(typeof a.skyColor === "string" && /^#[0-9a-fA-F]{6}$/.test(a.skyColor) ? { skyColor: a.skyColor } : {}) };
          (d.places ??= []).push(pl);
          d.parts.push({ ...baseplate(), id: newId(), place: pl.id }, { ...spawnPart(), id: newId(), place: pl.id });
          if (a.start) d.startPlace = pl.id;
          hk.refresh();
          return { created: pl.name, note: "It has a floor (Podłoże) and a Spawn. Use place parameter of create_parts or open_in_editor to build there." };
        }
        const pl = findPlace(d, nm);
        if (!pl) throw new ToolError(`No place "${nm}". Places: ${allPlaces(d).map((p) => p.name).join(", ")}`);
        if (action === "open_in_editor") {
          hk.switchPlace(pl.id);
          return { editing: pl.name };
        }
        if (action === "delete") {
          if (pl.id === MAIN_PLACE) throw new ToolError("The main place cannot be deleted");
          d.parts = d.parts.filter((p) => placeOf(p) !== pl.id);
          d.places = (d.places ?? []).filter((x) => x.id !== pl.id);
          if (!d.places.length) delete d.places;
          if (d.startPlace === pl.id) delete d.startPlace;
          for (const sc of d.scripts) if (sc.place === pl.id) delete sc.place;
          if (hk.place() === pl.id) hk.switchPlace(MAIN_PLACE);
          hk.refresh();
          return { deleted: pl.name };
        }
        // update
        const real = d.places?.find((x) => x.id === pl.id);
        if (typeof a.new_name === "string" && a.new_name.trim()) {
          if (!real) throw new ToolError("The main place cannot be renamed");
          if (findPlace(d, a.new_name) && findPlace(d, a.new_name) !== real) throw new ToolError("Name already used");
          real.name = a.new_name.trim().slice(0, 40);
        }
        if (real && typeof a.gui_only === "boolean") a.gui_only ? (real.gui = true) : delete real.gui;
        if (real && typeof a.skyColor === "string" && /^#[0-9a-fA-F]{6}$/.test(a.skyColor)) real.skyColor = a.skyColor;
        if (a.start === true) pl.id === MAIN_PLACE ? delete d.startPlace : (d.startPlace = pl.id);
        hk.refresh();
        return { updated: (real ?? pl).name };
      }
      case "save_tool": {
        const nm = (s(a.name, 30) ?? "").trim();
        const old = d.tools.find((t) => same(t.name, nm));
        const merged = { ...(old ?? { id: newId(), type: "melee", model: "sword", color: "#c9d1d9", damage: 10, range: 8, cooldown: 1, heal: 0, boost: 0, starter: false }), ...a, name: nm };
        // uses: 0 = bez limitu, parts: [] = z powrotem gotowy model
        const [t] = sanitizeWorld({ tools: [merged] }).tools as ToolDef[];
        if (old) {
          for (const k of ["parts", "tip", "anim", "uses", "icon"] as const) if (!(k in t)) delete old[k];
          Object.assign(old, t);
        } else d.tools.push(t);
        hk.refresh();
        return {
          saved: t.name,
          look: t.parts ? `${t.parts.length} own parts` : t.model,
          ...(t.uses ? { uses: t.uses } : {}),
          note: old ? "updated" : "created - place it with a part kind=pickup tool=name, set starter, or giveTool(player, name)",
        };
      }
      case "save_badge": {
        const nm = (s(a.name, 40) ?? "").trim();
        const badges = (d.badges ??= []);
        const old = badges.find((b) => same(b.name, nm));
        const merged = { ...(old ?? { id: newId(), description: "", icon: "🏅", trigger: "script", reward: 0 }), ...a, name: nm };
        const [b] = (sanitizeWorld({ badges: [merged] }).badges ?? []) as BadgeDef[];
        if (!b) throw new ToolError("Invalid badge");
        if (old) Object.assign(old, b);
        else badges.push(b);
        return { saved: b.name };
      }
      case "save_character": {
        const nm = (s(a.name, 30) ?? "").trim();
        if (!nm) throw new ToolError("Give a name");
        const old = d.characters.find((c) => same(c.name, nm));
        if (!old && d.characters.length >= MAX_CHARACTERS) throw new ToolError(`Max ${MAX_CHARACTERS} characters`);
        const base = old ?? { id: newId(), name: nm, look: { ...DEFAULT_AVATAR }, scale: 1, accessories: [] };
        const c = sanitizeCharacter({
          ...base,
          name: nm,
          scale: n(a.scale) ?? base.scale,
          look: { ...base.look, ...((a.look ?? {}) as object) },
          accessories: Array.isArray(a.accessories) ? a.accessories.map((x) => ({ ...(x as object), id: newId() })) : base.accessories,
        });
        if (old) Object.assign(old, c, { id: old.id });
        else d.characters.push(c);
        hk.refresh();
        return { saved: c.name, scale: c.scale, accessories: c.accessories.length, note: old ? "updated" : "created - put it on an NPC part (kind=npc, character=name), game_settings player_character, or setCharacter in a script" };
      }
      case "delete_character": {
        const c = d.characters.find((x) => same(x.name, s(a.name) ?? ""));
        if (!c) throw new ToolError(`No character "${a.name}". Characters: ${d.characters.map((x) => x.name).join(", ") || "none"}`);
        d.characters = d.characters.filter((x) => x !== c);
        if (d.playerCharacter === c.id) delete d.playerCharacter;
        for (const p of d.parts) if (p.characterId === c.id) delete p.characterId;
        hk.refresh();
        return { deleted: c.name };
      }
      case "save_animation": {
        const nm = (s(a.name, 30) ?? "").trim();
        if (!nm) throw new ToolError("Give a name");
        const old = d.animations.find((x) => same(x.name, nm));
        if (!old && d.animations.length >= MAX_ANIMATIONS) throw new ToolError(`Max ${MAX_ANIMATIONS} animations`);
        const keyframes = list(a.keyframes).map((k) => ({
          t: n(k.t) ?? 0,
          pose: { y: n(k.y) ?? 0, joints: Object.fromEntries(JOINTS.filter((j) => Array.isArray(k[j])).map((j) => [j, k[j]])) },
        }));
        if (!keyframes.length) throw new ToolError("Give at least one keyframe");
        const merged = { ...(old ?? { id: newId(), duration: 1, loop: false, smooth: true, emote: false }), name: nm, keyframes } as Record<string, unknown>;
        for (const key of ["duration", "loop", "smooth", "emote", "priority", "speed", "weight", "mask"]) if (a[key] !== undefined) merged[key] = a[key];
        const an = sanitizeAnimation(merged);
        if (old) {
          for (const k of ["priority", "speed", "weight", "mask"] as const) delete old[k];
          Object.assign(old, an, { id: old.id });
        }
        else d.animations.push(an);
        hk.refresh();
        return { saved: an.name, duration: an.duration, keyframes: an.keyframes.length, play: `playAnimation(player, "${an.name}")`, ...(an.emote ? { emote: "appears in the emote menu" } : {}) };
      }
      case "delete_animation": {
        const an = d.animations.find((x) => same(x.name, s(a.name) ?? ""));
        if (!an) throw new ToolError(`No animation "${a.name}". Animations: ${d.animations.map((x) => x.name).join(", ") || "none"}`);
        d.animations = d.animations.filter((x) => x !== an);
        hk.refresh();
        return { deleted: an.name };
      }
      case "list_sound_library": {
        const q = (s(a.search, 40) ?? "").toLowerCase();
        const found = SOUND_LIBRARY.filter((x) => !q || `${x.name} ${x.mood} ${x.id}`.toLowerCase().includes(q));
        return { count: found.length, sounds: found.slice(0, 60).map((x) => ({ id: x.id, name: x.name, mood: x.mood, music: x.music, ...(x.credit ? { credit: x.credit } : {}) })) };
      }
      case "save_sound": {
        const nm = (s(a.name, 40) ?? "").trim();
        if (!nm) throw new ToolError("Give a name");
        const lib = typeof a.library === "string" ? SOUND_LIBRARY.find((x) => x.id === a.library) : undefined;
        if (typeof a.library === "string" && !lib) throw new ToolError("Unknown library id - use list_sound_library");
        const sounds = (d.sounds ??= []);
        const old = sounds.find((x) => same(x.name, nm));
        if (!old && sounds.length >= MAX_SOUNDS) throw new ToolError(`Max ${MAX_SOUNDS} sounds`);
        const url = lib?.url ?? s(a.url, 700) ?? old?.url;
        if (!url) throw new ToolError("Give library (from list_sound_library) or an https url");
        const merged: Record<string, unknown> = { ...(old ?? { id: newId(), volume: 0.8 }), name: nm, url };
        if (lib?.credit && !old?.credit) merged.credit = lib.credit;
        if (lib?.music && !old) Object.assign(merged, { playing: a.playing ?? true, looping: a.looping ?? true });
        for (const key of ["volume", "playing", "looping", "speed", "credit"]) if (a[key] !== undefined) merged[key] = a[key];
        const clean = sanitizeAudioLight({ sounds: [merged] }).sounds?.[0];
        if (!clean) throw new ToolError("That sound link is not allowed (https links to audio files only)");
        if (old) Object.assign(old, clean, { id: old.id });
        else sounds.push(clean);
        hk.refresh();
        return { saved: clean.name, ...(clean.playing ? { plays_from_start: true } : {}), ...(clean.credit ? { credit: clean.credit } : {}) };
      }
      case "delete_sound": {
        const x = (d.sounds ?? []).find((q) => same(q.name, s(a.name) ?? ""));
        if (!x) throw new ToolError(`No sound "${a.name}"`);
        d.sounds = (d.sounds ?? []).filter((q) => q !== x);
        if (!d.sounds.length) delete d.sounds;
        hk.refresh();
        return { deleted: x.name };
      }
      case "save_product": {
        const nm = (s(a.name, 40) ?? "").trim();
        if (!nm) throw new ToolError("Give a name");
        const products = (d.products ??= []);
        const old = products.find((x) => same(x.name, nm));
        if (!old && products.length >= MAX_PRODUCTS) throw new ToolError(`Max ${MAX_PRODUCTS} products`);
        const merged = { ...(old ?? { id: newId(), description: "", icon: "🛍️", price: 10, kind: "pass" }), ...a, name: nm };
        const [pr] = sanitizeProducts([merged]) as ProductDef[];
        if (old) Object.assign(old, pr, { id: old.id });
        else products.push(pr);
        hk.refresh();
        return { saved: pr.name, price: pr.price, kind: pr.kind, note: `sell it with promptPurchase(player, "${pr.name}")` };
      }
      case "delete_product": {
        const x = (d.products ?? []).find((q) => same(q.name, s(a.name) ?? ""));
        if (!x) throw new ToolError(`No product "${a.name}"`);
        d.products = (d.products ?? []).filter((q) => q !== x);
        if (!d.products.length) delete d.products;
        hk.refresh();
        return { deleted: x.name };
      }
      case "delete_tool": {
        const x = d.tools.find((q) => same(q.name, s(a.name) ?? ""));
        if (!x) throw new ToolError(`No tool "${a.name}". Tools: ${d.tools.map((q) => q.name).join(", ") || "none"}`);
        d.tools = d.tools.filter((q) => q !== x);
        for (const p of d.parts) if (p.toolId === x.id) delete p.toolId;
        hk.refresh();
        return { deleted: x.name };
      }
      case "delete_badge": {
        const x = (d.badges ?? []).find((q) => same(q.name, s(a.name) ?? ""));
        if (!x) throw new ToolError(`No badge "${a.name}"`);
        d.badges = (d.badges ?? []).filter((q) => q !== x);
        hk.refresh();
        return { deleted: x.name };
      }
      case "generate_terrain": {
        if (hk.place() !== MAIN_PLACE) throw new ToolError("Terrain exists only in the main place - open it with manage_place open_in_editor");
        const style = String(a.style ?? "hills") as TerrainStyle;
        if (!TERRAIN_STYLES.includes(style)) throw new ToolError(`style: ${TERRAIN_STYLES.join(", ")}`);
        const t = generateTerrain({ style, n: n(a.size), cell: n(a.cell), height: n(a.height), seed: n(a.seed), water: n(a.water), cx: n(a.center_x), cz: n(a.center_z) });
        const grid = TerrainGrid.decode(t)!;
        d.terrain = t;
        // płaskie podłoże pod terenem tylko by migotało
        const base = d.parts.find((p) => !p.place && p.name === "Podłoże" && p.sx >= 200 && p.sz >= 200 && Math.abs(p.y + p.sy / 2) < 0.01);
        if (base) {
          d.parts = d.parts.filter((p) => p !== base);
          hk.removed([base.id]);
        }
        // start gracza na ziemi (nie pod terenem i nie w wodzie)
        const moved: Part[] = [];
        for (const sp of d.parts.filter((p) => p.kind === "spawn" && !p.place)) {
          let h = grid.heightAt(sp.x, sp.z);
          if (!Number.isFinite(h) || grid.waterAt(sp.x, h + 0.1, sp.z) !== null) {
            sp.x = grid.cx;
            sp.z = grid.cz;
            h = grid.heightAt(sp.x, sp.z);
          }
          if (Number.isFinite(h)) sp.y = Math.round((h + sp.sy / 2) * 100) / 100;
          moved.push(sp);
        }
        hk.updated(moved);
        hk.terrain?.(grid);
        hk.refresh();
        return { style, width: grid.size, center: [grid.cx, grid.cz], height_at_center: r2(grid.heightAt(grid.cx, grid.cz)), ...(base ? { note: "The flat floor was replaced by the terrain" } : {}), spawn_moved: moved.length };
      }
      case "clear_terrain": {
        if (!d.terrain) throw new ToolError("There is no terrain");
        delete d.terrain;
        hk.terrain?.(null);
        const floor = { ...baseplate(), id: newId() };
        d.parts.push(floor);
        hk.added([floor]);
        hk.refresh();
        return { cleared: true, note: "A flat floor was added back" };
      }
      case "clone_parts": {
        const src = pick(a);
        const count = Math.min(100, Math.max(1, Math.round(n(a.count) ?? 1)));
        if (!src.length) throw new ToolError("Nothing matched - give ids, names or model");
        if (d.parts.length + src.length * count > MAX_PARTS) throw new ToolError(`Too many parts: ${d.parts.length} + ${src.length * count} > ${MAX_PARTS}`);
        const cx = n((a.pivot as Args | undefined)?.x) ?? src.reduce((q, p) => q + p.x, 0) / src.length;
        const cz = n((a.pivot as Args | undefined)?.z) ?? src.reduce((q, p) => q + p.z, 0) / src.length;
        const made: Part[] = [];
        for (let k = 1; k <= count; k++) {
          const turn = ((n(a.yaw_step) ?? 0) * k * Math.PI) / 180;
          const cos = Math.cos(turn), sin = Math.sin(turn);
          const groups = new Map<string, string>();
          for (const p of src) {
            const dx = p.x - cx, dz = p.z - cz;
            const copy = clean({
              ...p,
              id: newId(),
              x: cx + dx * cos + dz * sin + (n(a.dx) ?? 0) * k,
              y: p.y + (n(a.dy) ?? 0) * k,
              z: cz - dx * sin + dz * cos + (n(a.dz) ?? 0) * k,
              ry: (((p.ry + (turn * 180) / Math.PI) % 360) + 360) % 360,
              ...(p.group ? { group: groups.get(p.group) ?? (groups.set(p.group, newId()), groups.get(p.group)!) } : {}),
            });
            made.push(copy);
          }
        }
        d.parts.push(...made);
        hk.added(made.filter((p) => placeOf(p) === hk.place()));
        return { created: made.length, copies: count };
      }
      case "group_parts": {
        if (a.ungroup === true) {
          const src = pick(a);
          for (const p of src) delete p.group;
          hk.updated(src);
          return { ungrouped: src.length };
        }
        const ids = new Set(list<string>(a.ids));
        const names = new Set(list<string>(a.names));
        const pl = hk.place();
        const src = d.parts.filter((p) => ids.has(p.id) || (names.has(p.name) && placeOf(p) === pl));
        if (src.length < 2) throw new ToolError("Give at least two parts");
        const g = newId();
        for (const p of src) p.group = g;
        hk.updated(src);
        return { grouped: src.length };
      }
      case "move_model": {
        const src = pick(a);
        if (!src.length) throw new ToolError("Nothing matched - give ids, names or model");
        const b = modelBounds(src);
        const cx = b.x, cz = b.z, bottom = b.y - b.sy / 2;
        const k = n(a.scale);
        if (k !== undefined && k > 0 && k !== 1)
          scaleModel(src.map((p) => ({ p, from: { x: p.x, y: p.y, z: p.z, sx: p.sx, sy: p.sy, sz: p.sz, piston: p.piston } })), Math.min(20, k), [cx, bottom, cz]);
        const turn = ((n(a.yaw) ?? 0) * Math.PI) / 180;
        const cos = Math.cos(turn), sin = Math.sin(turn);
        for (const p of src) {
          const dx = p.x - cx, dz = p.z - cz;
          p.x = Math.round((cx + dx * cos + dz * sin + (n(a.dx) ?? 0)) * 1000) / 1000;
          p.z = Math.round((cz - dx * sin + dz * cos + (n(a.dz) ?? 0)) * 1000) / 1000;
          p.y = Math.round((p.y + (n(a.dy) ?? 0)) * 1000) / 1000;
          if (turn) p.ry = (((p.ry + (turn * 180) / Math.PI) % 360) + 360) % 360;
        }
        hk.updated(src);
        return { moved: src.length, size: modelBounds(src) };
      }
      case "read_script":
      case "write_script":
      case "delete_script": {
        const r = scriptTool(d, name, a, resolvePlace);
        hk.refresh();
        return r;
      }
      case "get_gui":
      case "save_gui":
      case "list_gui_components":
      case "delete_gui": {
        const r = guiTool({ mode: "3d", data: d, att }, name, a);
        hk.changed();
        return r;
      }
      case "render_gui":
        return renderGuiTool({ mode: "3d", data: d, att }, a);
      case "run_test":
        return runTest("3d", sanitizeWorld(structuredClone(d)), hk.place(), a);
      case "show_to_user": {
        let parts: Part[] = [];
        if (list(a.ids).length) parts = d.parts.filter((p) => list<string>(a.ids).includes(p.id));
        else if (typeof a.name === "string") parts = inPlace(hk.place()).filter((p) => p.name === a.name);
        if (parts.length) {
          const pl = placeOf(parts[0]);
          if (pl !== hk.place()) hk.switchPlace(pl);
          hk.showParts(parts.filter((p) => placeOf(p) === pl));
          return { shown: parts.length };
        }
        if (n(a.x) !== undefined && n(a.z) !== undefined) {
          hk.lookAt(n(a.x)!, n(a.y) ?? 0, n(a.z)!);
          return { shown: "point" };
        }
        throw new ToolError("Nothing to show");
      }
    }
    throw new ToolError(`Unknown tool ${name}`);
  }

  /** krótki stan Studia doklejany do każdej wiadomości twórcy */
  const context = () => {
    const f = hk.focusPoint();
    const sel = hk.selection();
    return `[Studio 3D] editing place: ${placeName(hk.place())}; camera focus: (${r2(f.x)}, ${r2(f.y)}, ${r2(f.z)}); selected: ${sel.length ? sel.slice(0, 8).map((p) => `${p.name} (${p.id})`).join(", ") + (sel.length > 8 ? ` +${sel.length - 8}` : "") : "nothing"}; parts: ${d0().parts.length}; scripts: ${d0().scripts.length}`;
  };
  /** dostęp do surowych danych gry (MCP: world_get / world_patch) */
  const raw = { data: (): unknown => hk.data, refresh: () => hk.refresh(), validate: (clone: unknown) => void sanitizeWorld(clone as WorldData) };
  return { run, context, raw };
}
