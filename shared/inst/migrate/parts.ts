// Migracja klocków: Part <-> Part / SpawnLocation / Seat / UnionOperation z dziećmi (światło, cząsteczki, kliknięcie, ekran, napis, połączenie).
// Właściciel po fundamencie: pakiet 6.
import type { EmitterCfg, Part, PartClick, PartLink } from "../../types.ts";
import { rotationMatrix } from "../../physics.ts";
import { ancestry } from "../schema.ts";
import type { Instance, InstanceTree, NodeJSON } from "../instance.ts";
import type { JsonValue } from "../value.ts";
import { partFxFromTree, spatialSoundsFromTree } from "./fx.ts";
import { mk, oid, plain, ancestorOf, type FromTree, type ToTree } from "./ctx.ts";
import { isRig, rigOf, rigToNpcPart } from "../rig.ts";

const LINK_CLASS: Record<PartLink["type"], string> = {
  weld: "Weld", hinge: "HingeConstraint", ball: "BallSocketConstraint", rope: "RopeConstraint", spring: "SpringConstraint",
  rod: "RodConstraint", prismatic: "PrismaticConstraint", servo: "ServoConstraint", motor: "MotorConstraint",
};
const CLASS_LINK = Object.fromEntries(Object.entries(LINK_CLASS).map(([k, v]) => [v, k])) as Record<string, PartLink["type"]>;
CLASS_LINK["WeldConstraint"] = "weld";

/** klasa połączenia (też pochodna, np. WeldConstraint) -> rodzaj w starym formacie */
const linkTypeOf = (i: Instance): PartLink["type"] | undefined => {
  for (const c of ancestry(i.className)) if (CLASS_LINK[c]) return CLASS_LINK[c];
  return undefined;
};

/** pola cząsteczek obiektu <-> EmitterCfg starego formatu (mnożniki względem wzoru) */
const EMITTER_FIELDS: [prop: string, key: keyof EmitterCfg][] = [["ColorStart", "c0"], ["ColorEnd", "c1"], ["Size", "size"], ["Speed", "speed"], ["Life", "life"], ["Rate", "rate"], ["Gravity", "gravity"], ["Spread", "spread"]];
function emitterProps(cfg: EmitterCfg | undefined): Record<string, unknown> {
  const o: Record<string, unknown> = {};
  for (const [prop, key] of EMITTER_FIELDS) o[prop] = cfg?.[key];
  return o;
}
function emitterCfgOf(k: Instance): EmitterCfg | undefined {
  const legacy = k.get("Config");
  const cfg: Record<string, unknown> = legacy && typeof legacy === "object" && !Array.isArray(legacy) ? { ...(legacy as object) } : {};
  for (const [prop, key] of EMITTER_FIELDS) if (k.isSet(prop) && k.get(prop) !== "") cfg[key] = k.get(prop);
  return Object.keys(cfg).length ? (cfg as EmitterCfg) : undefined;
}

/** punkt z Attachment (na klocku `part`) w świecie */
function attachmentWorld(part: Instance, att: Instance): [number, number, number] {
  const m = rotationMatrix(...part.vec3("Rotation"));
  const [x, y, z] = att.vec3("Position");
  const [px, py, pz] = part.vec3("Position");
  return [px + m[0] * x + m[1] * y + m[2] * z, py + m[3] * x + m[4] * y + m[5] * z, pz + m[6] * x + m[7] * y + m[8] * z];
}
/** oś Y punktu zaczepienia w świecie */
function attachmentAxis(part: Instance, att: Instance): [number, number, number] {
  const a = rotationMatrix(...att.vec3("Rotation"));
  const w = rotationMatrix(...part.vec3("Rotation"));
  const l = [a[1], a[4], a[7]];
  return [w[0] * l[0] + w[1] * l[1] + w[2] * l[2], w[3] * l[0] + w[4] * l[1] + w[5] * l[2], w[6] * l[0] + w[7] * l[1] + w[8] * l[2]];
}

function partNode(c: ToTree, p: Part, placeId: string | undefined): NodeJSON {
  const cls = p.kind === "spawn" ? "SpawnLocation" : p.kind === "seat" ? "Seat" : p.union?.length ? "UnionOperation" : "Part";
  const { id, attrs } = c.claim(p.id);
  const props: Record<string, unknown> = {
    Name: p.name,
    Position: [p.x, p.y, p.z],
    Rotation: [p.rx ?? 0, p.ry, p.rz ?? 0],
    Size: [p.sx, p.sy, p.sz],
    Color: p.color,
    Transparency: p.transparency,
    Material: p.material ?? "plastic",
    Shape: p.shape,
    Texture: p.texture,
    MeshId: p.mesh,
    ExactMesh: p.exactMesh,
    Label: p.label,
    Spin: p.spin,
    CanCollide: p.collide,
    Anchored: p.dynamic ? false : undefined,
    Bounciness: p.dynamic ? p.bounce : undefined,
    Locked: p.locked,
    Destructible: p.destructible,
    Shred: p.shred,
    PistonEnabled: p.piston ? true : undefined,
    Piston: p.piston,
    UsePartColor: p.usePartColor,
    Negate: p.negate,
    Friction: p.friction,
    Density: p.density,
    CollisionGroup: p.cgroup,
    CanTouch: p.canTouch === false ? false : undefined,
    Reflectance: p.reflect,
  };
  if (cls === "Part" || cls === "UnionOperation") {
    props.Kind = p.kind === "spawn" || p.kind === "seat" ? undefined : p.kind;
    props.ToolId = p.toolId;
    props.CharacterId = p.characterId;
    props.AnimId = p.animId;
    props.NpcHealth = p.npcHp;
    props.RespawnTime = p.respawn;
  }
  if (cls === "Seat") {
    props.Vehicle = p.vehicle;
    props.Breakable = p.breakable;
  }
  const kids: NodeJSON[] = [];
  if (p.light) kids.push(mk("PointLight", `${id}.light`, { Color: p.light.color, Range: p.light.range, Brightness: p.light.brightness }));
  if (p.emitter) kids.push(mk("ParticleEmitter", `${id}.fx`, { Preset: p.emitter, ...emitterProps(p.emitterCfg) }));
  if (p.click?.prompt)
    kids.push(mk("ProximityPrompt", `${id}.click`, { ActionText: p.click.text, ObjectText: p.click.obj, MaxActivationDistance: p.click.distance, HoldDuration: p.click.hold, KeyboardKeyCode: p.click.key, RequiresLineOfSight: p.click.los }));
  else if (p.click) kids.push(mk("ClickDetector", `${id}.click`, { ActionText: p.click.text, MaxActivationDistance: p.click.distance }));
  if (p.screen) kids.push(mk("VideoScreen", `${id}.screen`, { Face: p.screen.face, Range: p.screen.range, Volume: p.screen.volume, Video: p.screen.video, OnClick: p.screen.onClick }));
  if (p.gui) {
    const g = p.gui;
    const surface: NodeJSON[] = [];
    if (g.text !== undefined || g.bg) surface.push(mk("TextLabel", `${id}.gui.t`, { Text: g.text ?? "", TextColor3: g.textColor, TextSizePercent: g.textSize, BackgroundColor3: g.bg }, [], undefined));
    if (g.image) surface.push(mk("ImageLabel", `${id}.gui.i`, { Image: g.image }));
    kids.push(mk("SurfaceGui", `${id}.gui`, { Face: g.face, LegacyPartGui: true }, surface));
  }
  if (p.link) {
    const l = p.link;
    const limits = l.min !== undefined || l.max !== undefined;
    const lim = l.type === "prismatic"
      ? { LimitsEnabled: limits || undefined, LowerLimit: l.min ?? -5000, UpperLimit: l.max ?? 5000 }
      : { LimitsEnabled: limits || undefined, LowerAngle: l.min ?? -360, UpperAngle: l.max ?? 360 };
    kids.push(mk(LINK_CLASS[l.type], `${id}.link`, {
      Part1: l.to, Pivot: l.pivot ?? undefined, Axis: l.axis, Length: l.length, Stiffness: l.stiffness, Damping: l.damping, MotorSpeed: l.speed,
      TargetAngle: l.target, ...(l.type === "hinge" || l.type === "motor" || l.type === "servo" || l.type === "prismatic" ? (limits ? lim : {}) : {}),
    }));
  }
  for (const u of p.union ?? []) kids.push(partNode(c, u, placeId));
  const n = mk(cls, id, props, kids, attrs);
  return n;
}

export function partsToTree(c: ToTree) {
  const groups = new Map<string, NodeJSON>();
  for (const p of c.world.parts) {
    const placeKey = p.place;
    const container = c.place(placeKey);
    const n = partNode(c, p, placeKey);
    c.partNodes.set(p.id, n);
    c.partPlace.set(p.id, placeKey);
    const list = c.partsByName.get(p.name) ?? [];
    list.push({ node: n, place: placeKey });
    c.partsByName.set(p.name, list);
    if (p.group) {
      const key = `${placeKey ?? ""}|${p.group}`;
      let m = groups.get(key);
      if (!m) {
        m = mk("Model", c.claim("grp:" + p.group).id, { Name: "Model", GroupId: p.group });
        groups.set(key, m);
        (container.k ??= []).push(m);
      }
      (m.k ??= []).push(n);
    } else (container.k ??= []).push(n);
  }
}

// ---------- drzewo -> klocki ----------
const isPartInst = (i: Instance) => i.isA("BasePart");

function instToPart(c: FromTree, i: Instance, placeOf: string | undefined, groupOf: string | undefined): Part {
  const [x, y, z] = i.vec3("Position");
  const rot = i.vec3("Rotation");
  const [sx, sy, sz] = i.vec3("Size");
  const kind = i.className === "SpawnLocation" ? "spawn" : i.className === "Seat" ? "seat" : (i.str("Kind", "normal") as Part["kind"]);
  const p: Part = {
    id: oid(i), name: i.name, shape: i.str("Shape", "box") as Part["shape"], kind,
    x, y, z, sx, sy, sz, ry: rot[1],
    color: i.str("Color", "#a3a2a5"), transparency: i.num("Transparency"), collide: i.bool("CanCollide", true),
    material: i.str("Material", "plastic") as Part["material"],
  };
  if (rot[0]) p.rx = rot[0];
  if (rot[2]) p.rz = rot[2];
  const s = (k: string) => i.str(k);
  if (s("Texture")) p.texture = s("Texture");
  if (s("MeshId")) p.mesh = s("MeshId");
  if (i.bool("ExactMesh")) p.exactMesh = true;
  if (s("Label")) p.label = s("Label");
  if (i.bool("Spin")) p.spin = true;
  if (!i.bool("Anchored", true)) {
    p.dynamic = true;
    p.bounce = i.num("Bounciness", 0.3);
  }
  if (i.bool("Locked")) p.locked = true;
  if (i.bool("Destructible")) p.destructible = true;
  if (i.bool("Shred")) p.shred = true;
  if (i.bool("PistonEnabled")) p.piston = i.vec3("Piston");
  if (i.bool("UsePartColor")) p.usePartColor = true;
  if (i.bool("Negate")) p.negate = true;
  if (i.isSet("Friction")) p.friction = i.num("Friction");
  if (i.num("Density") > 0) p.density = i.num("Density");
  if (i.num("CollisionGroup") > 0) p.cgroup = i.num("CollisionGroup");
  if (!i.bool("CanTouch", true)) p.canTouch = false;
  if (i.num("Reflectance") > 0) p.reflect = i.num("Reflectance");
  if (s("ToolId")) p.toolId = s("ToolId");
  if (s("CharacterId")) p.characterId = s("CharacterId");
  if (s("AnimId")) p.animId = s("AnimId");
  if (i.num("NpcHealth") > 0) {
    p.npcHp = i.num("NpcHealth");
    p.respawn = i.num("RespawnTime", 5);
  }
  if (i.className === "Seat") {
    const v = s("Vehicle");
    if (v && v !== "none") p.vehicle = v as Part["vehicle"];
    if (i.bool("Breakable")) p.breakable = true;
  }
  if (placeOf) p.place = placeOf;
  if (groupOf) p.group = groupOf;
  for (const k of i.children) {
    if (k.className === "PointLight" && !p.light) p.light = { color: k.str("Color", "#ffffff"), range: k.num("Range", 12), brightness: k.num("Brightness", 1) };
    else if (k.isA("ParticleEmitter") && !p.emitter) {
      p.emitter = k.str("Preset", "fire") as Part["emitter"];
      const cfg = emitterCfgOf(k);
      if (cfg) p.emitterCfg = cfg;
    } else if (k.className === "ClickDetector" && !p.click) p.click = { text: k.str("ActionText"), distance: k.num("MaxActivationDistance", 12) };
    else if (k.className === "ProximityPrompt" && k.bool("Enabled", true)) p.click = promptClick(k);
    else if (k.className === "VideoScreen" && !p.screen) {
      p.screen = { face: k.str("Face", "front") as never };
      if (k.isSet("Range")) p.screen.range = k.num("Range");
      if (k.isSet("Volume")) p.screen.volume = k.num("Volume");
      if (k.str("Video")) p.screen.video = k.str("Video");
      if (k.bool("OnClick")) p.screen.onClick = true;
    } else if (k.className === "SurfaceGui" && k.bool("LegacyPartGui") && !p.gui) {
      const t = k.children.find((x) => x.className === "TextLabel");
      const im = k.children.find((x) => x.className === "ImageLabel");
      const tp = t?.ownProps() ?? {};
      p.gui = { face: k.str("Face", "front") as never };
      if (t) {
        p.gui.text = String(tp.Text ?? "");
        if (typeof tp.TextColor3 === "string") p.gui.textColor = tp.TextColor3;
        if (typeof tp.TextSizePercent === "number") p.gui.textSize = tp.TextSizePercent;
        if (typeof tp.BackgroundColor3 === "string") p.gui.bg = tp.BackgroundColor3;
      }
      if (im && typeof im.ownProps().Image === "string") p.gui.image = im.ownProps().Image as string;
    } else if (linkTypeOf(k) && !p.link) {
      const type = linkTypeOf(k)!;
      const att0 = k.str("Attachment0") ? c.tree.get(k.str("Attachment0")) : undefined;
      const att1 = k.str("Attachment1") ? c.tree.get(k.str("Attachment1")) : undefined;
      const to = k.str("Part1") || (att1?.parent && att1.parent.isA("BasePart") ? oid(att1.parent) : "");
      const l: PartLink = { type, to };
      const pivot = k.get("Pivot");
      if (Array.isArray(pivot) && pivot.length === 3) l.pivot = pivot as [number, number, number];
      else if (att0 && att0.parent === i) l.pivot = attachmentWorld(i, att0);
      const axis = k.get("Axis");
      if (Array.isArray(axis) && axis.length === 3) l.axis = axis as [number, number, number];
      else if (att0 && att0.parent === i && type !== "weld") {
        const ax = attachmentAxis(i, att0);
        if (Math.abs(ax[0]) + Math.abs(ax[2]) > 1e-6 || Math.abs(ax[1] - 1) > 1e-6) l.axis = ax;
      }
      for (const [prop, key] of [["Length", "length"], ["Stiffness", "stiffness"], ["Damping", "damping"], ["MotorSpeed", "speed"]] as const) {
        if (k.isSet(prop) && k.num(prop)) (l as unknown as Record<string, number>)[key] = k.num(prop);
      }
      if (type === "servo" && k.isSet("TargetAngle")) l.target = k.num("TargetAngle");
      if (k.bool("LimitsEnabled")) {
        if (type === "prismatic") (l.min = k.num("LowerLimit", -5), (l.max = k.num("UpperLimit", 5)));
        else (l.min = k.num("LowerAngle", -90), (l.max = k.num("UpperAngle", 90)));
      }
      if (l.to) p.link = l;
    }
  }
  const unions = i.children.filter(isPartInst);
  if (unions.length) p.union = unions.map((u) => instToPart(c, u, undefined, undefined));
  return p;
}

/** ProximityPrompt -> pole click klocka (to rysuje klient: napis „E + akcja”, przytrzymanie HoldDuration) */
export function promptClick(pp: Instance): PartClick {
  const c: PartClick = { text: pp.str("ActionText", "Użyj"), distance: pp.num("MaxActivationDistance", 10), prompt: true };
  if (pp.num("HoldDuration") > 0) c.hold = pp.num("HoldDuration");
  const key = pp.str("KeyboardKeyCode", "E");
  if (key && key.toUpperCase() !== "E") c.key = key.toUpperCase();
  if (pp.str("ObjectText")) c.obj = pp.str("ObjectText");
  if (pp.bool("RequiresLineOfSight")) c.los = true;
  return c;
}

/** Klocek najwyższego poziomu (bez klocka-przodka) jako stary Part - to samo, co robi treeToWorld. Do synchronizacji gry z drzewem. */
export function worldPartOf(tree: InstanceTree, i: Instance): Part {
  const place = ancestorOf(tree, i, "Place");
  const model = ancestorOf(tree, i, "Model");
  return instToPart({ tree, out: undefined as never, warn: () => {} }, i, place ? oid(place) : undefined, model ? (model.str("GroupId") || model.id) : undefined);
}

export function partsFromTree(c: FromTree) {
  const { tree } = c;
  const parts: Part[] = [];
  const roots = [tree.service("Workspace"), ...tree.service("Places").children];
  for (const root of roots) {
    for (const i of tree.descendants(root)) {
      if (!isPartInst(i)) continue;
      // części unii są w union[] swojego Part, nie na liście klocków
      if (tree.ancestors(i).some((a) => a.isA("BasePart"))) continue;
      // części ciała rigu postaci nie są klockami gry: cały rig to jeden NPC (niżej)
      if (rigOf(i)) continue;
      const place = ancestorOf(tree, i, "Place");
      const model = ancestorOf(tree, i, "Model");
      const group = model ? (model.str("GroupId") || model.id) : undefined;
      parts.push(instToPart(c, i, place ? oid(place) : undefined, group));
    }
  }
  // rigi postaci (Model z Humanoid) -> NPC starego formatu
  for (const root of roots) {
    for (const m of tree.descendants(root)) {
      if (!isRig(m) || rigOf(m.parent ?? undefined)) continue;
      const npc = rigToNpcPart(tree, m);
      if (!npc) continue;
      const place = ancestorOf(tree, m, "Place");
      if (place) npc.place = oid(place);
      parts.push(npc);
    }
  }
  for (const s of ["ReplicatedStorage", "ServerStorage"]) {
    const n = tree.findAll(isPartInst, tree.service(s)).length;
    if (n) c.warn(`${n} klocków w ${s} nie ma odpowiednika w starym formacie gry i nie trafi do zapisu gry`);
  }
  c.out.parts = parts;
  // dodatki dla Apex (shared/inst/migrate/fx.ts): wiązki, smugi, naklejki, reflektory, punkt kontrolny, teleport, dźwięki w klockach
  partFxFromTree(c, parts);
  const spatial = spatialSoundsFromTree(c, parts);
  if (spatial.length) c.out.sounds = [...(c.out.sounds ?? []), ...spatial];
}

export type { JsonValue };
