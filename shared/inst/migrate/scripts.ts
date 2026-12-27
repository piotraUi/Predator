// Migracja skryptów: WorldScript <-> Script / LocalScript (ModuleScript trafia do starego formatu jako wyłączony skrypt).
// Właściciel po fundamencie: pakiet 5.
import type { WorldScript } from "../../types.ts";
import { promptClick } from "./parts.ts";
import { rigScripts } from "../rig.ts";
import { byOrder, mk, oid, plain, ancestorOf, withOrder, type FromTree, type ToTree } from "./ctx.ts";

export function scriptsToTree(c: ToTree) {
  for (const [index, s] of c.world.scripts.entries()) {
    const { id, attrs: a0 } = c.claim(s.id);
    const attrs = withOrder(a0, index);
    const cls = s.side === "client" ? "LocalScript" : "Script";
    const n = mk(cls, id, {
      Name: s.name, Source: s.source, Enabled: s.enabled, Language: s.type, Blocks: s.blocks === undefined ? undefined : plain(s.blocks), AllPlaces: s.place === "*" ? true : undefined,
    }, [], attrs);
    let host: ReturnType<ToTree["svc"]> | undefined;
    if (s.parent) {
      const cands = c.partsByName.get(s.parent) ?? [];
      const wantPlace = s.place === "*" ? undefined : s.place;
      host = (cands.find((p) => p.place === wantPlace) ?? cands[0])?.node;
    }
    if (!host) host = s.place && s.place !== "*" ? c.place(s.place) : s.side === "client" ? c.svc("StarterPlayer") : c.svc("ServerScriptService");
    (host.k ??= []).push(n);
  }
}

export function scriptsFromTree(c: FromTree) {
  const { tree, out } = c;
  const list: WorldScript[] = [];
  for (const i of tree.ofClass("LuaSourceContainer").sort(byOrder)) {
    const place = ancestorOf(tree, i, "Place");
    const host = i.parent && i.parent.isA("BasePart") ? i.parent : undefined;
    const s: WorldScript = {
      id: oid(i), name: i.name, type: i.str("Language", "lua") as WorldScript["type"], source: i.str("Source"),
      enabled: i.className === "ModuleScript" ? false : i.bool("Enabled", true),
    };
    const blocks = i.get("Blocks");
    if (s.type === "blocks" && blocks && Object.keys(blocks as object).length) s.blocks = blocks;
    if (i.bool("AllPlaces")) s.place = "*";
    else if (place) s.place = oid(place);
    if (i.className === "LocalScript" || (i.className === "Script" && i.str("RunContext") === "client")) s.side = "client";
    if (host) s.parent = host.name;
    list.push(s);
  }
  list.push(...rigScripts(tree));
  out.scripts = list;
  // ProximityPrompt (obiekt) = klocek z włączonym kliknięciem / klawiszem E w starym formacie (to on pokazuje napis graczowi)
  for (const pp of tree.ofClass("ProximityPrompt")) {
    const host = pp.parent && pp.parent.isA("BasePart") ? pp.parent : undefined;
    if (!host || !pp.bool("Enabled", true)) continue;
    const part = out.parts.find((x) => x.id === oid(host));
    if (part && !part.click) part.click = promptClick(pp);
  }
}
