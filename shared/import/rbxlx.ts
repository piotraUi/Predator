// Import miejsca z Robloxa (.rbxlx, XML) do świata Predatora.
// Bierze: klocki (z kształtami i obrotami), światła i cząsteczki, spawny, siedzenia, postacie NPC,
// narzędzia, GUI (ekranowe, na ścianach i tabliczki). Skryptów z pliku NIE przenosi i NIE uruchamia -
// skrypty dla Predatora pisze człowiek i podaje je w opcjach. Brakujące zasoby (obrazki, dźwięki, siatki)
// zostają jako numery rbxassetid:// i trafiają na listę.
import { encodeMesh, MAX_MESHES, type PartMesh } from "../meshes.ts";
import { parseHullData, splitHulls, type Point } from "./hulls.ts";
import { standIn } from "./standIns.ts";
import type { GuiDef, GuiWorld } from "../gui.ts";
import type { GuiNode } from "../guiTree.ts";
import { TREE_CLASSES } from "../guiTree.ts";
import { rotationMatrix } from "../physics.ts";
import type { CharacterDef, Part, ToolDef, WorldData, WorldScript } from "../types.ts";
import type { LuaValue } from "../scripting/lua.ts";

// ---------- XML ----------

export interface RbxItem {
  cls: string;
  ref: string;
  name: string;
  props: Map<string, XmlNode>;
  parent: RbxItem | null;
  children: RbxItem[];
}

export interface XmlNode {
  tag: string;
  attrs: Record<string, string>;
  text: string;
  kids: XmlNode[];
}

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
const decode = (s: string) =>
  s.includes("&")
    ? s.replace(/&(#x?[0-9a-fA-F]+|\w+);/g, (m, e: string) =>
        e[0] === "#" ? String.fromCodePoint(parseInt(e.slice(e[1] === "x" ? 2 : 1), e[1] === "x" ? 16 : 10) || 0) : (ENTITIES[e] ?? m),
      )
    : s;

/** minimalny parser XML (elementy, atrybuty, tekst, CDATA, komentarze) - bez DTD i bez encji z zewnątrz */
export function parseXml(src: string): XmlNode {
  const root: XmlNode = { tag: "", attrs: {}, text: "", kids: [] };
  const stack = [root];
  let i = 0;
  while (i < src.length) {
    const lt = src.indexOf("<", i);
    const top = stack[stack.length - 1];
    if (lt < 0) break;
    if (lt > i && !top.kids.length) top.text += decode(src.slice(i, lt));
    if (src.startsWith("<![CDATA[", lt)) {
      const end = src.indexOf("]]>", lt);
      if (end < 0) break;
      top.text += src.slice(lt + 9, end);
      i = end + 3;
      continue;
    }
    if (src.startsWith("<!--", lt)) {
      const end = src.indexOf("-->", lt);
      i = end < 0 ? src.length : end + 3;
      continue;
    }
    const gt = src.indexOf(">", lt);
    if (gt < 0) break;
    const body = src.slice(lt + 1, gt);
    i = gt + 1;
    if (body[0] === "?" || body[0] === "!") continue;
    if (body[0] === "/") {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const self = body.endsWith("/");
    const m = /^[^\s/]+/.exec(body);
    if (!m) continue;
    const node: XmlNode = { tag: m[0], attrs: {}, text: "", kids: [] };
    for (const a of body.slice(m[0].length).matchAll(/([\w:.-]+)="([^"]*)"/g)) node.attrs[a[1]] = decode(a[2]);
    // wcięcia przed pierwszym dzieckiem to nie treść
    if (!top.kids.length && !top.text.trim()) top.text = "";
    top.kids.push(node);
    if (!self) stack.push(node);
  }
  return root;
}

export function parsePlace(xml: string): RbxItem[] {
  const doc = parseXml(xml).kids.find((k) => k.tag === "roblox");
  if (!doc) throw new Error("To nie jest plik .rbxlx (brak <roblox>)");
  const build = (n: XmlNode, parent: RbxItem | null): RbxItem => {
    const item: RbxItem = { cls: n.attrs.class ?? "", ref: n.attrs.referent ?? "", name: "", props: new Map(), parent, children: [] };
    for (const k of n.kids) {
      if (k.tag === "Properties") for (const p of k.kids) item.props.set(p.attrs.name, p);
      else if (k.tag === "Item") item.children.push(build(k, item));
    }
    item.name = item.props.get("Name")?.text ?? item.cls;
    return item;
  };
  return doc.kids.filter((k) => k.tag === "Item").map((k) => build(k, null));
}

/** napisy wspólne z końca pliku (md5 -> base64) */
function sharedStrings(xml: string) {
  const out = new Map<string, string>();
  const from = xml.lastIndexOf("<SharedStrings>");
  if (from < 0) return out;
  for (const m of xml.slice(from).matchAll(/<SharedString md5="([^"]+)">([^<]*(?:<!\[CDATA\[[^\]]*\]\]>)?[^<]*)<\/SharedString>/g))
    out.set(m[1].trim(), m[2].replace(/<!\[CDATA\[|\]\]>|\s/g, ""));
  return out;
}

// ---------- czytanie właściwości ----------

const prop = (it: RbxItem, ...names: string[]) => {
  for (const n of names) {
    const p = it.props.get(n);
    if (p) return p;
  }
  return undefined;
};
const sub = (p: XmlNode | undefined, tag: string) => p?.kids.find((k) => k.tag === tag);
const subNum = (p: XmlNode | undefined, tag: string) => Number(sub(p, tag)?.text ?? 0) || 0;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const getNum = (it: RbxItem, name: string, def = 0) => {
  const t = prop(it, name)?.text;
  const v = Number(t);
  return t !== undefined && t !== "" && Number.isFinite(v) ? v : def;
};
const getBool = (it: RbxItem, name: string, def = false) => {
  const t = prop(it, name)?.text;
  return t === undefined ? def : t.trim() === "true";
};
const getStr = (it: RbxItem, name: string) => prop(it, name)?.text ?? "";
const vector = (it: RbxItem, ...names: string[]): [number, number, number] | null => {
  const p = prop(it, ...names);
  return p ? [subNum(p, "X"), subNum(p, "Y"), subNum(p, "Z")] : null;
};
const hex2 = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
export function colorOf(p: XmlNode | undefined): string | undefined {
  if (!p) return undefined;
  if (p.kids.length) return "#" + hex2(subNum(p, "R") * 255) + hex2(subNum(p, "G") * 255) + hex2(subNum(p, "B") * 255);
  const v = Number(p.text);
  return Number.isFinite(v) ? "#" + hex2((v >>> 16) & 255) + hex2((v >>> 8) & 255) + hex2(v & 255) : undefined;
}

/** adres zasobu z właściwości Content / ContentId */
export function contentOf(p: XmlNode | undefined): string {
  if (!p) return "";
  const inner = p.kids.find((k) => k.tag === "url" || k.tag === "uri" || k.tag === "Url");
  return (inner?.text ?? (p.kids.length ? "" : p.text)).trim();
}
export const assetId = (url: string) => /^(?:rbxassetid:\/\/|https?:\/\/(?:www\.)?roblox\.com\/asset\/?\?id=|rbxthumb:\/\/.*?[?&]id=)\s*(\d+)/i.exec(url)?.[1];

// ---------- obroty ----------

/** CFrame Robloxa (układ prawoskrętny) -> położenie i macierz obrotu Predatora (odbicie osi z) */
export function cframe(p: XmlNode | undefined): { x: number; y: number; z: number; m: number[] } {
  const m = ["R00", "R01", "R02", "R10", "R11", "R12", "R20", "R21", "R22"].map((t, i) => Number(sub(p, t)?.text ?? (i % 4 === 0 ? 1 : 0)));
  // M' = S M S, S = diag(1, 1, -1)
  for (const i of [2, 5, 6, 7]) m[i] = -m[i];
  return { x: subNum(p, "X"), y: subNum(p, "Y"), z: -subNum(p, "Z"), m };
}

export const mul = (a: number[], b: number[]) => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]));

/** kąty (stopnie) takie, że rotationMatrix(rx, ry, rz) = m (kolejność: Ry * Rx * Rz) */
export function eulerOf(m: number[]): { rx: number; ry: number; rz: number } {
  const deg = (r: number) => Math.round((r * 18000) / Math.PI) / 100;
  const sa = Math.max(-1, Math.min(1, -m[5]));
  if (Math.abs(sa) > 0.99999) return { rx: deg(Math.asin(sa)), ry: deg(Math.atan2(-m[6], m[0])), rz: 0 };
  return { rx: deg(Math.asin(sa)), ry: deg(Math.atan2(m[2], m[8])), rz: deg(Math.atan2(m[3], m[4])) };
}

// ---------- opcje i raport ----------

export interface ImportOptions {
  /** ścieżki (np. "StarterGui/exe") pomijane razem z zawartością */
  skip?: RegExp[];
  /** zasób z lokalnego folderu jako data URL (albo undefined, gdy go nie ma) */
  asset?: (id: string) => string | undefined;
  /** nowe nazwy dla skryptów: ścieżka w pliku -> nazwa (przy powtórzonych ścieżkach dostają numery) */
  rename?: Record<string, string>;
  /** ustawienia narzędzi po nazwie */
  tools?: Record<string, Partial<ToolDef>>;
  scripts?: WorldScript[];
  /** kopie szablonów GUI robione przy imporcie (zamiast :Clone() w skryptach): from = ścieżka elementu,
   *  into = ścieżka rodzica, set = właściwości elementów kopii ("" = ona sama, "A/B" = potomek) */
  /** rozpakowanie zstd (bryły unii i MeshPartów są spakowane) */
  zstd?: (data: Uint8Array) => Uint8Array;
  /** własne zamienniki dla siatek, których nie ma w pliku (domyślnie tak) */
  standIns?: boolean;
  clones?: { from: string; into: string; name: string; set?: Record<string, Record<string, LuaValue>> }[];
}

export interface ImportReport {
  /** klocki z siatką: z geometrii w pliku, z własnym zamiennikiem, i te, które miały siatkę a zostały klockiem */
  meshes: { fromFile: number; standIn: number; plain: number; unique: number; kinds: Record<string, number> };
  instances: number;
  parts: Record<string, number>;
  npcs: string[];
  guis: { name: string; nodes: number; world: boolean }[];
  tools: string[];
  /** klasy pominięte i ile ich było */
  skipped: Record<string, number>;
  /** ścieżki pominięte przez opcję skip */
  excluded: Record<string, number>;
  scriptsInFile: number;
  /** numer zasobu -> gdzie był użyty (rodzaje) */
  assets: Record<string, string[]>;
  assetsFound: number;
  /** nazwy nadane przez rename */
  renamed: Record<string, string[]>;
}

const PART_CLASSES = ["Part", "WedgePart", "CornerWedgePart", "TrussPart", "MeshPart", "UnionOperation", "NegateOperation", "Seat", "VehicleSeat", "SpawnLocation", "SkateboardPlatform", "FlagStand"];
const SCRIPT_CLASSES = ["Script", "LocalScript", "ModuleScript"];
const MATERIALS: Record<number, { material?: Part["material"]; texture?: string }> = {
  288: { material: "neon" }, 1584: { material: "neon" }, 1568: { material: "glass" }, 1088: { material: "metal" }, 1040: { material: "metal" }, 1056: { texture: "metal", material: "metal" },
  512: { texture: "planks" }, 528: { texture: "planks" }, 848: { texture: "brick" }, 816: { texture: "concrete" }, 880: { texture: "cobble" }, 896: { texture: "cobble" }, 800: { texture: "stone" }, 832: { texture: "stone" }, 1280: { texture: "grass" }, 1284: { texture: "grass" }, 1296: { texture: "sand" }, 1344: { texture: "dirt" },
};

export function pathOf(it: RbxItem): string {
  const out: string[] = [];
  for (let at: RbxItem | null = it; at; at = at.parent) out.unshift(at.name);
  return out.join("/");
}

function* walk(it: RbxItem): Generator<RbxItem> {
  yield it;
  for (const c of it.children) yield* walk(c);
}
const child = (it: RbxItem, cls: string) => it.children.find((c) => c.cls === cls);
const named = (it: RbxItem, name: string) => it.children.find((c) => c.name === name);

// ---------- GUI ----------

const ENUMS: Record<string, string[]> = {
  TextXAlignment: ["Left", "Right", "Center"],
  TextYAlignment: ["Top", "Center", "Bottom"],
  ScaleType: ["Stretch", "Slice", "Tile", "Fit", "Crop"],
  FillDirection: ["Horizontal", "Vertical"],
  HorizontalAlignment: ["Center", "Left", "Right"],
  VerticalAlignment: ["Center", "Top", "Bottom"],
  SortOrder: ["Name", "Custom", "LayoutOrder"],
  AutomaticSize: ["None", "X", "Y", "XY"],
  AutomaticCanvasSize: ["None", "X", "Y", "XY"],
  AspectType: ["FitWithinMaxSize", "ScaleWithParentSize"],
  DominantAxis: ["Width", "Height"],
  ApplyStrokeMode: ["Contextual", "Border"],
};

const GUI_PROPS = new Set([
  "Size", "Position", "AnchorPoint", "ZIndex", "LayoutOrder", "Visible", "Rotation", "ClipsDescendants", "Active", "AutomaticSize",
  "BackgroundColor3", "BackgroundTransparency", "BorderColor3", "BorderSizePixel", "GroupTransparency",
  "Text", "TextColor3", "TextSize", "TextScaled", "TextWrapped", "TextTransparency", "TextStrokeColor3", "TextStrokeTransparency", "TextXAlignment", "TextYAlignment", "RichText",
  "PlaceholderText", "TextEditable", "MultiLine", "AutoButtonColor",
  "ImageColor3", "ImageTransparency", "ScaleType", "TileSize",
  "CanvasSize", "AutomaticCanvasSize", "ScrollBarThickness", "ScrollingEnabled",
  "CornerRadius", "Thickness", "Color", "Transparency", "Enabled", "ApplyStrokeMode", "Offset",
  "PaddingLeft", "PaddingRight", "PaddingTop", "PaddingBottom", "Padding", "Scale",
  "FillDirection", "HorizontalAlignment", "VerticalAlignment", "SortOrder", "Wraps", "CellSize", "CellPadding", "FillDirectionMaxCells",
  "AspectRatio", "AspectType", "DominantAxis", "MinSize", "MaxSize", "MinTextSize", "MaxTextSize",
]);

function guiValue(name: string, p: XmlNode): LuaValue | undefined {
  const tag = p.tag;
  if (tag === "UDim2") return { X: { Scale: r3(subNum(p, "XS")), Offset: subNum(p, "XO") }, Y: { Scale: r3(subNum(p, "YS")), Offset: subNum(p, "YO") } };
  if (tag === "UDim") return { Scale: r3(subNum(p, "S")), Offset: subNum(p, "O") };
  if (tag === "Vector2") return { X: r3(Number(sub(p, "X")?.text)) || 0, Y: r3(Number(sub(p, "Y")?.text)) || 0 };
  if (tag === "Color3" || tag === "Color3uint8") return colorOf(p);
  if (tag === "bool") return p.text.trim() === "true";
  if (tag === "token") return ENUMS[name]?.[Number(p.text)];
  if (tag === "float" || tag === "double" || tag === "int" || tag === "int64") return Number.isFinite(Number(p.text)) ? r3(Number(p.text)) : undefined;
  if (tag === "string") return p.text;
  if (tag === "ColorSequence" || tag === "NumberSequence") {
    const n = p.text.trim().split(/\s+/).map(Number);
    const step = tag === "ColorSequence" ? 5 : 3;
    const stops: LuaValue[] = [];
    for (let i = 0; i + step <= n.length; i += step)
      stops.push(tag === "ColorSequence" ? { t: r3(n[i]), c: "#" + hex2(n[i + 1] * 255) + hex2(n[i + 2] * 255) + hex2(n[i + 3] * 255) } : { t: r3(n[i]), v: r3(n[i + 1]) });
    return stops;
  }
  return undefined;
}

// ---------- import ----------

export function importPlace(xml: string, o: ImportOptions = {}): { data: Partial<WorldData>; report: ImportReport } {
  const services = parsePlace(xml);
  const service = (cls: string) => services.find((s) => s.cls === cls);
  const report: ImportReport = { meshes: { fromFile: 0, standIn: 0, plain: 0, unique: 0, kinds: {} }, instances: 0, parts: {}, npcs: [], guis: [], tools: [], skipped: {}, excluded: {}, scriptsInFile: 0, assets: {}, assetsFound: 0, renamed: {} };
  const byRef = new Map<string, RbxItem>();
  const bump = (rec: Record<string, number>, key: string) => (rec[key] = (rec[key] ?? 0) + 1);
  const excluded = new Set<RbxItem>();

  // ---------- siatki ----------
  const shared = o.zstd ? sharedStrings(xml) : new Map<string, string>();
  const meshes: Record<string, PartMesh> = {};
  const meshIds = new Map<string, string>();
  const store = (points: Point[], tris: number[]) => {
    if (points.length > 65535 || !tris.length || Object.keys(meshes).length >= MAX_MESHES) return undefined;
    const def = encodeMesh(points, tris);
    const key = def.p + "|" + def.t;
    let id = meshIds.get(key);
    if (!id) {
      meshIds.set(key, (id = "m" + meshIds.size.toString(36)));
      meshes[id] = def;
    }
    return id;
  };
  const fromHulls = new Map<string, string | undefined>();
  /** bryła kolizji zapisana w pliku jako siatka (undefined = brak) */
  const hullMesh = (it: RbxItem) => {
    const key = (prop(it, "PhysicalConfigData")?.text ?? "").trim();
    if (!o.zstd || !shared.has(key)) return undefined;
    if (fromHulls.has(key)) return fromHulls.get(key);
    let id: string | undefined;
    const raw = Uint8Array.from(atob(shared.get(key)!), (c) => c.charCodeAt(0));
    const at = raw.findIndex((b, i) => b === 0x28 && raw[i + 1] === 0xb5 && raw[i + 2] === 0x2f && raw[i + 3] === 0xfd);
    const head = String.fromCharCode(...raw.subarray(0, 6));
    if (head === "CSGPHS" && at > 0) {
      try {
        const data = o.zstd(raw.subarray(at));
        const m = parseHullData(data);
        // bardzo duże zestawy dzieliłyby się godzinami - zostają klockami
        if (m && (m.count === 1 || m.points.length * m.maxVerts <= 20_000)) {
          const span = [0, 1, 2].map((i) => Math.max(1e-6, m.max[i] - m.min[i]));
          // sześcian -0.5..0.5; oś z odwrócona jak w całym świecie
          const points = m.points.map((p) => p.map((c, i) => ((c - (m.min[i] + m.max[i]) / 2) / span[i]) * (i === 2 ? -1 : 1)) as Point);
          const unit = m.points.map((p) => p.map((c, i) => (c - m.min[i]) / span[i]) as Point);
          const tris: number[] = [];
          const hulls = splitHulls(unit, m.count, m.maxVerts);
          // plik mówi, ile trójkątów mają bryły: przy dużej różnicy podział jest zły
          const expected = new DataView(data.buffer, data.byteOffset).getUint32(8, true);
          const got = hulls.reduce((a, h) => a + h.tris.length / 3, 0);
          for (const h of got >= expected * 0.9 ? hulls : [])
            for (let t = 0; t < h.tris.length; t += 3) tris.push(h.tris[t], h.tris[t + 2], h.tris[t + 1]);
          // odbicie osi z odwraca ściany, stąd zamiana dwóch indeksów wyżej
          id = store(points, tris);
        }
      } catch {
        id = undefined;
      }
    }
    fromHulls.set(key, id);
    return id;
  };

  const found = new Set<string>();
  /** adres zasobu: data URL z lokalnego folderu albo rbxassetid:// (i wpis na listę potrzebnych) */
  const asset = (url: string, kind: string): string => {
    const id = assetId(url);
    if (!id || id === "0") return "";
    const kinds = (report.assets[id] ??= []);
    if (!kinds.includes(kind)) kinds.push(kind);
    const data = o.asset?.(id);
    if (data) found.add(id);
    return data ?? `rbxassetid://${id}`;
  };

  for (const s of services)
    for (const it of walk(s)) {
      report.instances++;
      byRef.set(it.ref, it);
      if (SCRIPT_CLASSES.includes(it.cls)) report.scriptsInFile++;
      const path = pathOf(it);
      if ((it.parent && excluded.has(it.parent)) || o.skip?.some((re) => re.test(path))) {
        excluded.add(it);
        let top = it;
        while (top.parent && excluded.has(top.parent)) top = top.parent;
        bump(report.excluded, pathOf(top));
        continue;
      }
      // spis wszystkich zasobów (także tych, których silnik jeszcze nie pokazuje)
      for (const [name, p] of it.props) if ((p.tag === "Content" || p.tag === "ContentId") && name !== "LinkedSource") asset(contentOf(p), `${it.cls}.${name}`);
    }

  let nextId = 0;
  const newId = (prefix: string) => prefix + (++nextId).toString(36);
  const renameCount = new Map<string, number>();
  const nameFor = (it: RbxItem) => {
    const path = pathOf(it);
    const base = o.rename?.[path];
    if (!base) return it.name.slice(0, 40) || it.cls;
    const n = (renameCount.get(base) ?? 0) + 1;
    renameCount.set(base, n);
    const name = base.includes("#") ? base.replace("#", String(n)) : base;
    (report.renamed[base] ??= []).push(name);
    return name;
  };

  const parts: Part[] = [];
  const partIds = new Map<RbxItem, string>();
  const characters: CharacterDef[] = [];
  const used = new Set<RbxItem>();

  const makeNpc = (model: RbxItem) => {
    const humanoid = child(model, "Humanoid")!;
    const body = (n: string) => named(model, n);
    const root = body("HumanoidRootPart") ?? body("Torso") ?? body("UpperTorso");
    if (!root || !PART_CLASSES.includes(root.cls)) return false;
    const at = cframe(prop(root, "CFrame"));
    const torso = body("Torso") ?? body("UpperTorso");
    const scale = torso ? Math.max(0.3, Math.min(3, (vector(torso, "size", "Size")?.[1] ?? 2) / (torso.name === "Torso" ? 2 : 1.6))) : 1;
    const colour = (names: string[], def: string) => {
      for (const n of names) {
        const c = body(n);
        if (c) return colorOf(prop(c, "Color3uint8", "Color")) ?? def;
      }
      return def;
    };
    const look = {
      head: colour(["Head"], "#f5cd30"), torso: colour(["Torso", "UpperTorso"], "#0d69ac"), arms: colour(["Left Arm", "LeftUpperArm"], "#f5cd30"), legs: colour(["Left Leg", "LeftUpperLeg"], "#287f47"),
      hair: "none", hairColor: "#3b2a1a", hat: "none", face: "smile", shirt: "none", pants: "none", back: "none", neck: "none",
    };
    const key = JSON.stringify([look, Math.round(scale * 10)]);
    let character = characters.find((c) => JSON.stringify([c.look, Math.round(c.scale * 10)]) === key);
    if (!character && characters.length < 20) characters.push((character = { id: newId("c"), name: `Postać ${characters.length + 1}`, look, scale, accessories: [] }));
    const maxHp = getNum(humanoid, "MaxHealth", 100);
    const height = 6 * scale;
    // stopy 3 study pod HumanoidRootPart; model w Robloxie patrzy w swoje -z (u nas po odbiciu +z)
    const name = nameFor(model);
    parts.push({
      id: newId("r"), name, shape: "box", kind: "npc",
      x: r3(at.x), y: r3(at.y - 3 * scale + height / 2), z: r3(at.z), sx: 2, sy: r3(height), sz: 1,
      ry: eulerOf(mul(at.m, rotationMatrix(0, 180, 0))).ry,
      color: look.torso, transparency: 0, collide: false, material: "plastic",
      ...(character ? { characterId: character.id } : {}),
      ...(maxHp > 0 && maxHp < 100000 ? { npcHp: maxHp, respawn: 2 } : {}),
    });
    report.npcs.push(name);
    for (const d of walk(model)) used.add(d);
    return true;
  };

  const makePart = (it: RbxItem, group: string | undefined) => {
    const size = vector(it, "size", "Size");
    const cfNode = prop(it, "CFrame");
    if (!size || !cfNode) return bump(report.skipped, it.cls);
    const cf = cframe(cfNode);
    let [sx, sy, sz] = size;
    let shape: Part["shape"] = "box";
    let { x, y, z, m } = cf;
    let kind: Part["kind"] = "normal";
    let label = it.cls;
    if (it.cls === "WedgePart") {
      shape = "wedge";
      m = mul(m, rotationMatrix(0, 180, 0));
    } else if (it.cls === "CornerWedgePart") shape = "cornerwedge";
    else if (it.cls === "TrussPart") shape = "truss";
    else if (it.cls === "SpawnLocation") kind = "spawn";
    else if (it.cls === "Seat" || it.cls === "VehicleSeat") kind = "seat";
    const mesh = child(it, "SpecialMesh") ?? child(it, "CylinderMesh") ?? child(it, "BlockMesh");
    const token = getNum(it, "shape", 1);
    if (it.cls === "Part" || it.cls === "SpawnLocation") {
      if (token === 0) {
        shape = "sphere";
        sx = sy = sz = Math.min(sx, sy, sz);
      } else if (token === 2) {
        // walec Robloxa leży wzdłuż osi x, nasz stoi wzdłuż y
        shape = "cylinder";
        m = mul(m, rotationMatrix(0, 0, 90));
        [sx, sy] = [Math.min(sy, sz), sx];
        sz = sx;
      }
    }
    if (mesh) {
      const scale = vector(mesh, "Scale") ?? [1, 1, 1];
      const off = vector(mesh, "Offset") ?? [0, 0, 0];
      const type = mesh.cls === "SpecialMesh" ? getNum(mesh, "MeshType", 5) : -1;
      if (mesh.cls === "CylinderMesh" || type === 4 || type === 0) shape = "cylinder";
      else if (type === 3) shape = "sphere";
      else if (type === 2) shape = "wedge";
      if (type === 5) {
        // siatka z pliku, którego nie mamy: pudełko o rozmiarze klocka
        label = "SpecialMesh(plik)";
      } else {
        if (type === 0) (sx = Math.min(sx, sz) * 1.25), (sz = sx), (sy *= 1.25);
        [sx, sy, sz] = [sx * Math.abs(scale[0]), sy * Math.abs(scale[1]), sz * Math.abs(scale[2])];
      }
      const o2 = [off[0], off[1], -off[2]];
      x += m[0] * o2[0] + m[1] * o2[1] + m[2] * o2[2];
      y += m[3] * o2[0] + m[4] * o2[1] + m[5] * o2[2];
      z += m[6] * o2[0] + m[7] * o2[1] + m[8] * o2[2];
    }
    if (Math.abs(x) > 2000 || Math.abs(z) > 2000 || y < -500 || y > 2000) return bump(report.skipped, "poza granicami świata");
    const mat = MATERIALS[getNum(it, "Material", 256)] ?? {};
    const rot = eulerOf(m);
    let light: Part["light"];
    let emitter: Part["emitter"];
    for (const c of it.children) {
      if (!getBool(c, "Enabled", true)) continue;
      if (c.cls === "PointLight" || c.cls === "SpotLight" || c.cls === "SurfaceLight") light = { color: colorOf(prop(c, "Color")) ?? "#ffffff", range: getNum(c, "Range", 8), brightness: getNum(c, "Brightness", 1) };
      else if (c.cls === "Fire") emitter = "fire";
      else if (c.cls === "Smoke") emitter = "smoke";
      else if (c.cls === "Sparkles") emitter = "magic";
      else if (c.cls === "ParticleEmitter") emitter ??= "sparks";
      else continue;
      used.add(c);
    }
    const clicker = it.children.find((c) => c.cls === "ClickDetector" || c.cls === "ProximityPrompt");
    if (clicker) used.add(clicker);
    const click = clicker
      ? { text: getStr(clicker, "ActionText").slice(0, 40), distance: Math.max(2, Math.min(64, getNum(clicker, "MaxActivationDistance", 12))) }
      : undefined;
    let meshRef: string | undefined;
    const fileMesh = it.cls === "MeshPart" || it.cls === "UnionOperation" || label === "SpecialMesh(plik)";
    if (fileMesh && getNum(it, "Transparency") < 0.999) {
      if (label !== "SpecialMesh(plik)") meshRef = hullMesh(it);
      if (meshRef) report.meshes.fromFile++;
      else if (o.standIns !== false) {
        const alt = standIn(pathOf(it), [sx, sy, sz]);
        if (alt) meshRef = store(alt.shape.points, alt.shape.tris);
        if (meshRef) (report.meshes.standIn++, bump(report.meshes.kinds, alt!.kind));
      }
      if (!meshRef) report.meshes.plain++;
    }
    const part: Part = {
      id: newId("r"), name: nameFor(it), shape, kind,
      ...(meshRef ? { mesh: meshRef } : {}),
      x: r3(x), y: r3(y), z: r3(z),
      sx: r3(Math.max(0.1, sx)), sy: r3(Math.max(0.1, sy)), sz: r3(Math.max(0.1, sz)),
      ry: rot.ry, ...(rot.rx ? { rx: rot.rx } : {}), ...(rot.rz ? { rz: rot.rz } : {}),
      color: colorOf(prop(it, "Color3uint8", "Color")) ?? "#a3a2a5",
      transparency: r3(Math.max(0, Math.min(1, getNum(it, "Transparency")))),
      collide: getBool(it, "CanCollide", true),
      material: mat.material ?? "plastic",
      ...(mat.texture ? { texture: mat.texture } : {}),
      ...(group ? { group } : {}),
      ...(light ? { light } : {}),
      ...(emitter ? { emitter } : {}),
      ...(click ? { click } : {}),
      ...(it.cls === "VehicleSeat" ? { vehicle: /boat|yacht|grady/i.test(pathOf(it)) ? ("boat" as const) : ("car" as const) } : {}),
    };
    parts.push(part);
    partIds.set(it, part.id);
    bump(report.parts, label);
    used.add(it);
    if (mesh) used.add(mesh);
  };

  const workspace = service("Workspace");
  const visit = (it: RbxItem, group: string | undefined) => {
    if (excluded.has(it)) return;
    if (it.cls === "Tool" || it.cls === "Accessory" || it.cls === "Hat") return void bump(report.skipped, `${it.cls} w Workspace`);
    if (it.cls === "Model" && child(it, "Humanoid") && makeNpc(it)) return;
    if (PART_CLASSES.includes(it.cls)) makePart(it, group);
    const inner = it.cls === "Model" && !group ? newId("m") : group;
    for (const c of it.children) visit(c, inner);
  };
  for (const c of workspace?.children ?? []) visit(c, undefined);

  // ---------- GUI ----------
  const guis: GuiDef[] = [];
  const byPath = new Map<string, RbxItem>();
  for (const s of services) for (const it of walk(s)) if (!byPath.has(pathOf(it))) byPath.set(pathOf(it), it);
  const buildTree = (gui: RbxItem): GuiNode[] => {
    const nodes: GuiNode[] = [];
    const add = (it: RbxItem, parent: string | undefined) => {
      if (excluded.has(it)) return;
      if (!TREE_CLASSES.includes(it.cls)) {
        // foldery i inne kontenery są przezroczyste dla układu
        if (it.cls === "Folder") for (const c of it.children) add(c, parent);
        return;
      }
      const props: Record<string, LuaValue> = {};
      for (const [name, p] of it.props) {
        if (!GUI_PROPS.has(name)) continue;
        const v = guiValue(name, p);
        if (v !== undefined) props[name] = v;
      }
      for (const [name, sources] of [["Image", ["Image", "ImageContent"]], ["HoverImage", ["HoverImage", "HoverImageContent"]], ["PressedImage", ["PressedImage", "PressedImageContent"]]] as const) {
        const url = contentOf(prop(it, ...sources));
        if (url) {
          const v = asset(url, `${it.cls}.${name}`);
          if (v) props[name] = v;
        }
      }
      if (it.cls === "UICorner" && !props.CornerRadius) {
        const corner = prop(it, "TopLeftRadius");
        if (corner) props.CornerRadius = guiValue("CornerRadius", corner)!;
      }
      const face = prop(it, "FontFace");
      if (face) {
        const family = /families\/([\w-]+)/.exec(contentOf(sub(face, "Family")))?.[1] ?? "SourceSans";
        const weight = Number(sub(face, "Weight")?.text ?? 400);
        props.Font = family + (weight >= 800 ? "Black" : weight >= 600 ? "Bold" : weight >= 500 ? "Medium" : "");
        if (sub(face, "Style")?.text === "Italic") props.Italic = true;
      }
      // gotowe style przycisków Robloxa (Style) - przybliżone kolorem i rogami
      const style = it.cls === "TextButton" ? getNum(it, "Style") : 0;
      if (style) props.BackgroundColor3 = style === 4 || style === 1 ? "#00a2ff" : "#e3e3e3";
      const id = newId("n");
      nodes.push({ id, cls: it.cls, name: it.name.slice(0, 60), props, ...(parent ? { parent } : {}) });
      used.add(it);
      if (style) nodes.push({ id: newId("n"), cls: "UICorner", name: "UICorner", parent: id, props: { CornerRadius: { Scale: 0, Offset: 8 } } });
      for (const c of it.children) add(c, id);
      for (const clone of o.clones ?? []) {
        if (clone.into !== pathOf(it)) continue;
        const template = byPath.get(clone.from);
        if (!template) continue;
        const first = nodes.length;
        add(template, id);
        const copy = nodes[first];
        if (!copy) continue;
        copy.name = clone.name;
        for (const [path, values] of Object.entries(clone.set ?? {})) {
          let at: GuiNode | undefined = copy;
          for (const part of path ? path.split("/") : []) at = nodes.find((n) => n.parent === at?.id && n.name === part);
          if (at) Object.assign(at.props, values);
        }
      }
    };
    for (const c of gui.children) add(c, undefined);
    return nodes;
  };

  const names = new Set<string>();
  const addGui = (it: RbxItem, open: boolean, world?: GuiWorld) => {
    const tree = buildTree(it);
    if (!tree.length) return;
    let name = it.name.slice(0, 36) || "GUI";
    for (let n = 2; names.has(name); n++) name = `${it.name.slice(0, 36)} ${n}`;
    names.add(name);
    const order = getNum(it, "DisplayOrder");
    guis.push({ id: newId("g"), name, open, elements: [], tree, ...(order ? { order } : {}), ...(world ? { world } : {}) });
    report.guis.push({ name, nodes: tree.length, world: !!world });
    used.add(it);
  };

  /** NormalId Robloxa -> ściana u nas (po odbiciu z przód i tył zamieniają się miejscami) */
  const FACE = ["Right", "Top", "Front", "Left", "Bottom", "Back"] as const;
  const worldGui = (it: RbxItem) => {
    const adorneeRef = getStr(it, "Adornee");
    let host: RbxItem | null | undefined = byRef.get(adorneeRef) ?? it.parent;
    while (host && !partIds.has(host)) host = host.cls === "Attachment" || host.cls === "Model" ? host.parent : null;
    if (!host) return bump(report.skipped, `${it.cls} bez klocka`);
    const part = partIds.get(host)!;
    const open = getBool(it, "Enabled", true);
    if (it.cls === "SurfaceGui") {
      const ppu = getNum(it, "SizingMode") === 1 ? getNum(it, "PixelsPerStud", 50) : undefined;
      let fixed = ppu;
      if (!fixed) {
        const canvas = prop(it, "CanvasSize");
        const size = vector(host, "size", "Size")!;
        const face = getNum(it, "Face", 5);
        const width = face === 0 || face === 3 ? size[2] : size[0];
        fixed = canvas ? subNum(canvas, "X") / Math.max(0.1, width) : 50;
      }
      addGui(it, open, { type: "surface", part, face: FACE[getNum(it, "Face", 5)] ?? "Back", ppu: Math.max(1, Math.min(200, r3(fixed))) });
    } else {
      const size = prop(it, "Size");
      const up = (vector(it, "StudsOffset")?.[1] ?? 0) + (vector(it, "StudsOffsetWorldSpace")?.[1] ?? 0) + (vector(it, "ExtentsOffsetWorldSpace")?.[1] ?? 0);
      addGui(it, open, {
        type: "billboard", part, up: r3(up),
        size: { sw: subNum(size, "XS"), ow: subNum(size, "XO"), sh: subNum(size, "YS"), oh: subNum(size, "YO") },
        ...(getBool(it, "AlwaysOnTop") ? { alwaysOnTop: true } : {}),
        maxDistance: Math.min(5000, getNum(it, "MaxDistance", 200) || 200),
      });
    }
  };

  for (const s of services) {
    if (s.cls !== "Workspace" && s.cls !== "StarterGui") continue;
    for (const it of walk(s)) {
      if (excluded.has(it)) continue;
      if (it.cls === "ScreenGui" && s.cls === "StarterGui") addGui(it, getBool(it, "Enabled", true));
      else if (it.cls === "SurfaceGui" || it.cls === "BillboardGui") worldGui(it);
    }
  }

  // ---------- narzędzia ----------
  const tools: ToolDef[] = [];
  const addTool = (it: RbxItem, starter: boolean) => {
    if (excluded.has(it) || tools.some((t) => t.name === it.name.slice(0, 30))) return;
    const name = it.name.slice(0, 30);
    const gun = /gun|pistol|rifle|ak|mp5|glock|magnum|shotgun|laser|sniper/i.test(name);
    const melee = /sword|axe|knife|katana|hammer/i.test(name);
    tools.push({
      id: newId("t"), name,
      type: gun ? "ranged" : melee ? "melee" : "custom",
      model: gun ? (/rifle|ak|mp5|mini|shotgun|tommy|sniper/i.test(name) ? "rifle" : "pistol") : /axe/i.test(name) ? "axe" : melee ? "sword" : "wand",
      color: "#4b4f57", damage: 10, range: gun ? 300 : 8, cooldown: gun ? 0.3 : 0.6, heal: 0, boost: 0, starter,
      ...o.tools?.[name],
    });
    report.tools.push(name);
    asset(getStr(it, "TextureId") || contentOf(prop(it, "TextureId", "TextureContent")), "Tool.TextureId");
  };
  // startowe i z magazynu najpierw, potem te rozdawane z map (givery)
  for (const where of ["StarterPack", "ReplicatedStorage", "Workspace"])
    for (const s of services)
      if (s.cls === where) for (const it of walk(s)) if (it.cls === "Tool") addTool(it, where === "StarterPack");

  // co zostało pominięte (wszystko, czego nie użyliśmy, w częściach pliku, które widać w grze)
  for (const s of services)
    if (s.cls === "Workspace" || s.cls === "StarterGui")
      for (const it of walk(s)) if (it !== s && !used.has(it) && !excluded.has(it) && !["Model", "Folder", "ScreenGui"].includes(it.cls) && !SCRIPT_CLASSES.includes(it.cls)) bump(report.skipped, it.cls);

  report.assetsFound = found.size;
  const lighting = service("Lighting");
  const hour = lighting ? Number(/^(\d+):(\d+)/.exec(getStr(lighting, "TimeOfDay"))?.[1] ?? NaN) : NaN;
  report.meshes.unique = Object.keys(meshes).length;
  return {
    data: {
      parts, characters, tools, animations: [], scripts: o.scripts ?? [], guis,
      ...(Object.keys(meshes).length ? { meshes } : {}),
      gravity: workspace ? getNum(workspace, "Gravity", 196.2) : 196.2,
      pvp: true, skyColor: "#8ec8ff", skybox: "day",
      ...(Number.isFinite(hour) ? { atmosphere: { hour } } : {}),
    },
    report,
  };
}
