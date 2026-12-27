// Skrypty z drzewa obiektów (Studio 3D v2) w prawdziwej grze: serwer trzyma KOPIĘ drzewa z `WorldData.studio3`,
// skrypty (instRuntime / runTreeScripts) pracują na tej kopii, a ten moduł zgrywa kopię ze światem gry:
//   drzewo -> świat: klocki stworzone / zmienione / usunięte przez skrypty trafiają do `partsById` serwera i do graczy ("partAdd" / "part" / "partRemove");
//   świat -> drzewo: ruch z fizyki, tweenPart, stare funkcje (setPart...) wracają do właściwości obiektów (skrypty czytają aktualne Position);
//   drzewo -> klienci: zmiany z drzewa (bez tajnych skryptów serwera) idą wiadomością "tev" do kopii drzewa w LocalScriptach.
// Opis umowy: docs/studio3d-v2.md, rozdział 15 (pakiet A: skrypty drzewa w grze).
import { loadTree, serializeTree, type TreeFile } from "../inst/serialize.ts";
import { treeToWorld } from "../inst/migrate.ts";
import { worldPartOf } from "../inst/migrate/parts.ts";
import { addRigScripts } from "../inst/rig.ts";
import type { ChangeEvent, Instance, InstanceTree, NodeJSON } from "../inst/instance.ts";
import { isA } from "../inst/schema.ts";
import { placeData, MAIN_PLACE } from "../places.ts";
import { inWorldScope } from "../scripting/instQuery.ts";
import type { InstRuntime } from "../scripting/instRuntime.ts";
import type { Part, WorldData } from "../types.ts";

export interface TreeSimHost {
  /** klocki świata gry (żywa mapa serwera) */
  parts: Map<string, Part>;
  add(part: Part): void;
  remove(part: Part): void;
  /** zmiana klocka z drzewa; null = pole usunięte */
  change(part: Part, props: Record<string, unknown>): void;
  broadcast(type: string, msg: unknown): void;
}

/** usługi, których zawartość nie idzie do graczy (kod serwera, magazyn serwera) */
const SERVER_ONLY = new Set(["ServerScriptService", "ServerStorage"]);
/** ciężkie dane, których skrypty gracza nie potrzebują */
const CLIENT_SKIP = new Set(["MeshAsset", "TextureAsset", "AnimationClip", "Terrain", "BlockWorld"]);

const isServerScript = (c: string, runContext: unknown) => c === "Script" && runContext !== "client";

/** czy drzewo ma jakikolwiek skrypt (wtedy gra może działać na skryptach z drzewa) */
export const treeHasScripts = (file: TreeFile | undefined): boolean => {
  const walk = (n: NodeJSON): boolean => n.c === "Script" || n.c === "LocalScript" || n.c === "ModuleScript" || (n.k ?? []).some(walk);
  return !!file && file.nodes.some(walk);
};

/** stan klocka widziany przez zgodność: reszta się nie liczy (id, miejsce i grupa nie zmieniają się w trakcie gry) */
const fingerprint = (data: Pick<WorldData, "parts" | "scripts">) => {
  const r = (v: number) => Math.round(v * 100) / 100;
  const parts = data.parts.filter((p) => !p.debris).map((p) => `${p.id}|${p.name}|${r(p.x)},${r(p.y)},${r(p.z)}|${r(p.sx)},${r(p.sy)},${r(p.sz)}`).sort().join(";");
  const scripts = data.scripts.map((s) => `${s.name}|${s.enabled ? 1 : 0}|${s.side ?? ""}|${s.source}`).sort().join(";");
  return parts + "#" + scripts;
};

/**
 * Drzewo do uruchomienia w grze albo null (gra bez pola studio3, uszkodzone pole albo gra zmieniona w starym Studiu po zapisie drzewa:
 * wtedy stare pola są ważniejsze i gra działa starą ścieżką).
 */
export function treeForGame(data: WorldData): InstanceTree | null {
  if (!data.studio3 || data.mode === "2d" || !treeHasScripts(data.studio3)) return null;
  try {
    const tree = loadTree(data.studio3);
    const legacy = treeToWorld(tree);
    const view = data.currentPlace ? placeData(legacy, data.currentPlace.id) : legacy;
    if (fingerprint(view) !== fingerprint(data)) return null;
    // skrypty ruchu rigów postaci (Humanoid: spacer / patrol) działają też, gdy gra ma własne skrypty z drzewa
    addRigScripts(tree);
    return tree;
  } catch {
    return null;
  }
}

export class TreeSim {
  readonly place: string | undefined;
  private dirty = new Set<string>();
  /** ostatni stan klocka wyliczony z drzewa (id klocka -> Part): różnica względem niego to zmiana ze skryptu */
  private last = new Map<string, Part>();
  private byInst = new Map<string, string>();
  private byPart = new Map<string, string>();
  private rep: ChangeEvent[] = [];
  private mirroring = false;
  private off: () => void;
  rt: InstRuntime | null = null;

  constructor(readonly tree: InstanceTree, private host: TreeSimHost, currentPlace?: string) {
    this.place = currentPlace && currentPlace !== MAIN_PLACE ? currentPlace : undefined;
    for (const i of this.topParts()) {
      const p = worldPartOf(tree, i);
      if (host.parts.has(p.id)) this.register(i.id, p);
    }
    this.off = tree.on((ev) => this.onEvent(ev));
  }

  dispose() {
    this.off();
  }

  attach(rt: InstRuntime) {
    this.rt = rt;
  }

  /** id obiektu klocka w drzewie (dla zdarzeń Touched / MouseClick) */
  instOf(partId: string): string | undefined {
    return this.byPart.get(partId);
  }

  private register(instId: string, p: Part) {
    this.byInst.set(instId, p.id);
    this.byPart.set(p.id, instId);
    this.last.set(p.id, structuredClone(p));
  }

  private topParts(): Instance[] {
    return this.tree.findAll((i) => this.isTopPart(i) && inWorldScope(this.tree, i, this.place));
  }

  private isTopPart(i: Instance) {
    return i.isA("BasePart") && !this.tree.ancestors(i).some((a) => a !== i && a.isA("BasePart"));
  }

  // ---------- zdarzenia drzewa ----------
  private markFrom(i: Instance | undefined) {
    let top: Instance | undefined;
    for (let p: Instance | null | undefined = i; p; p = p.parent) if (p.isA("BasePart")) top = p;
    if (top) this.dirty.add(top.id);
  }

  private markNode(n: NodeJSON, schemaIsA: (c: string) => boolean) {
    if (schemaIsA(n.c)) this.dirty.add(n.id);
    for (const k of n.k ?? []) this.markNode(k, schemaIsA);
  }

  private onEvent(ev: ChangeEvent) {
    if (this.mirroring) return;
    this.replicate(ev);
    switch (ev.t) {
      case "prop":
      case "attr":
        return this.markFrom(this.tree.get(ev.id));
      case "create":
      case "destroy": {
        this.markNode(ev.node, (c) => isA(c, "BasePart"));
        return this.markFrom(this.tree.get(ev.parent));
      }
      case "move": {
        const i = this.tree.get(ev.id);
        if (i) {
          this.markFrom(i);
          for (const d of this.tree.descendants(i)) if (d.isA("BasePart")) this.dirty.add(d.id);
        }
        return this.markFrom(this.tree.get(ev.from));
      }
    }
  }


  // ---------- drzewo -> świat ----------
  /** po tyku skryptów: zgrywa zmiany drzewa ze światem gry i rozsyła zmiany do kopii drzewa u graczy */
  flush() {
    if (this.dirty.size) {
      const ids = [...this.dirty];
      this.dirty.clear();
      for (const id of ids) this.syncOne(id);
    }
    while (this.rep.length) this.host.broadcast("tev", this.rep.splice(0, 400));
  }

  private syncOne(id: string) {
    const i = this.tree.get(id);
    const known = this.byInst.get(id);
    if (!i || !this.isTopPart(i) || !inWorldScope(this.tree, i, this.place)) {
      if (known) this.drop(id, known);
      return;
    }
    const next = worldPartOf(this.tree, i);
    if (known && known !== next.id) this.drop(id, known);
    const cur = this.host.parts.get(next.id);
    if (!cur) {
      if (this.byPart.has(next.id)) return;
      this.host.add(structuredClone(next));
      this.register(id, next);
      return;
    }
    if (!this.byInst.has(id)) {
      // klocek świata, który nie był jeszcze powiązany z obiektem (np. wrak, szczątki) - nie ruszamy cudzych id
      if (this.byPart.has(next.id)) return;
      this.register(id, next);
      return;
    }
    const prev = this.last.get(next.id) ?? next;
    const diff = diffPart(prev, next);
    this.last.set(next.id, structuredClone(next));
    if (Object.keys(diff).length) this.host.change(cur, diff);
  }

  private drop(instId: string, partId: string) {
    this.byInst.delete(instId);
    this.byPart.delete(partId);
    this.last.delete(partId);
    const p = this.host.parts.get(partId);
    if (p) this.host.remove(p);
  }

  // ---------- świat -> drzewo ----------
  /** zmiany klocków po stronie gry (fizyka, tweenPart, stare funkcje) wracają do właściwości obiektów */
  mirror(changes: Iterable<[string, Record<string, unknown>]>) {
    if (!this.byPart.size) return;
    this.mirroring = true;
    try {
      for (const [pid, props] of changes) {
        const iid = this.byPart.get(pid);
        const inst = iid ? this.tree.get(iid) : undefined;
        const part = this.host.parts.get(pid);
        const last = this.last.get(pid);
        if (!inst || !part || !last) continue;
        const set = (name: string, value: unknown, keys: Partial<Part>) => {
          try {
            this.tree.setProp(inst, name, value);
            Object.assign(last, keys);
          } catch {
            /* wartość spoza zakresu - zostaje stara */
          }
        };
        if ("x" in props || "y" in props || "z" in props) set("Position", [part.x, part.y, part.z], { x: part.x, y: part.y, z: part.z });
        if ("rx" in props || "ry" in props || "rz" in props) set("Rotation", [part.rx ?? 0, part.ry, part.rz ?? 0], { rx: part.rx, ry: part.ry, rz: part.rz });
        if ("sx" in props || "sy" in props || "sz" in props) set("Size", [part.sx, part.sy, part.sz], { sx: part.sx, sy: part.sy, sz: part.sz });
        if ("transparency" in props) set("Transparency", part.transparency, { transparency: part.transparency });
        if ("collide" in props) set("CanCollide", part.collide, { collide: part.collide });
        if ("color" in props) set("Color", part.color, { color: part.color });
        if ("label" in props) set("Label", part.label ?? "", { label: part.label });
      }
    } finally {
      this.mirroring = false;
    }
  }

  // ---------- gracze ----------
  /** PlayerGui gracza: kopie ScreenGui z StarterGui (jak w Robloxie); skrypty widzą je w game.Players[nazwa].PlayerGui */
  playerJoined(sid: string, username: string) {
    try {
      const players = this.tree.service("Players");
      const pg = this.tree.create("PlayerGui", players, { props: { Name: username }, attrs: { _sid: sid } });
      for (const sg of this.tree.service("StarterGui").children) {
        if (!sg.isA("LayerCollector") || sg.className !== "ScreenGui") continue;
        try {
          this.tree.importNode(this.tree.freshNode(this.tree.toNode(sg)), pg);
        } catch {
          /* ten ekran nie da się skopiować - pomijamy */
        }
      }
    } catch {
      /* gra bez usługi Players w drzewie */
    }
  }

  playerLeft(sid: string) {
    try {
      for (const pg of this.tree.service("Players").children) if (pg.attributes._sid === sid) this.tree.destroy(pg);
    } catch {
      /* już usunięty */
    }
  }

  // ---------- drzewo -> gracze ----------
  private serverOnly(i: Instance | undefined): boolean {
    if (!i) return true;
    return this.tree.ancestors(i).some((a) => SERVER_ONLY.has(a.className));
  }

  private replicate(ev: ChangeEvent) {
    switch (ev.t) {
      case "create": {
        if (this.serverOnly(this.tree.get(ev.parent))) return;
        const node = stripNode(ev.node);
        if (node) this.rep.push({ ...ev, node });
        return;
      }
      case "destroy":
        if (!this.serverOnly(this.tree.get(ev.parent))) this.rep.push({ ...ev, node: { id: ev.node.id, c: ev.node.c } });
        return;
      case "prop":
      case "attr": {
        const i = this.tree.get(ev.id);
        if (!i || this.serverOnly(i)) return;
        if (ev.t === "prop" && ev.name === "Source" && i.isA("LuaSourceContainer") && i.className !== "LocalScript" && i.className !== "ModuleScript") return;
        this.rep.push(ev);
        return;
      }
      case "move": {
        const i = this.tree.get(ev.id);
        if (i && !this.serverOnly(i)) this.rep.push(ev);
        return;
      }
    }
  }

  /** drzewo dla nowego gracza: aktualny stan bez kodu serwera i ciężkich danych */
  clientTree(): TreeFile {
    const f = serializeTree(this.tree);
    const walk = (n: NodeJSON): NodeJSON | null => {
      if (CLIENT_SKIP.has(n.c)) return null;
      return stripNode(n) ?? null;
    };
    return { ...f, nodes: f.nodes.map((s) => (SERVER_ONLY.has(s.c) ? { id: s.id, c: s.c } : (walk(s) ?? { id: s.id, c: s.c }))) };
  }
}

/** kopia węzła bez kodu skryptów serwera (Script bez RunContext = client) */
function stripNode(n: NodeJSON): NodeJSON | null {
  if (CLIENT_SKIP.has(n.c)) return null;
  const out: NodeJSON = { ...n };
  if (isServerScript(n.c, n.p?.RunContext) && n.p && "Source" in n.p) {
    const { Source: _s, ...rest } = n.p;
    out.p = rest;
  }
  if (n.k) out.k = n.k.map(stripNode).filter((x): x is NodeJSON => !!x);
  return out;
}

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** różnice między dwoma stanami klocka z drzewa; pola, które zniknęły, mają wartość null (rx / rz: 0) */
export function diffPart(prev: Part, next: Part): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const a = prev as unknown as Record<string, unknown>;
  const b = next as unknown as Record<string, unknown>;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (k === "id" || k === "place" || k === "group") continue;
    if (same(a[k], b[k])) continue;
    out[k] = b[k] === undefined ? (k === "rx" || k === "rz" ? 0 : null) : b[k];
  }
  return out;
}

