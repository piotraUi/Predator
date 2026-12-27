// Asystent AI i MCP nad drzewem obiektów (docs/studio3d-v2.md, rozdział 11): okno asystenta z istniejącą pętlą agenta (client/src/studio/aiAssistant.ts)
// i narzędzia MCP dla zewnętrznych programów. Stare Studio i jego narzędzia zostają nietknięte - tu działa tryb "tree".
import { groupLuaHelp, LUA_HELP } from "../../../../shared/luaHelp.ts";
import { readSkill } from "../../../../shared/ai/skills.ts";
import { treeMcpTools } from "../../../../shared/ai/mcpTools.ts";
import { runTreeTool, TREE_READ_ONLY, TreeToolError, type TreeToolHost } from "../../../../shared/inst/index.ts";
import { MAIN_PLACE } from "../../../../shared/places.ts";
import { desktopMcp, setTreeMcp } from "../../studio/mcpBridge.ts";
import { openAssistant, type AiHost } from "../../studio/aiAssistant.ts";
import { runTest, ToolError, type Args } from "../../studio/aiCommon.ts";
import { TOOLBOX } from "../../studio/toolbox.ts";
import type { StudioContext } from "../context.ts";
import type { SessionService } from "../services.ts";

function luaReference(topic?: string) {
  const groups = groupLuaHelp(LUA_HELP).filter(([g]) => !topic || g.toLowerCase().includes(topic.toLowerCase()));
  return groups.map(([g, items]) => `## ${g}\n` + items.map(([f, d]) => `- ${f} — ${d}`).join("\n")).join("\n\n");
}

/** Host narzędzi nad drzewem: łączy czyste narzędzia z usługami Studia (Toolbox, widok, test gry) */
export function treeToolHost(ctx: StudioContext, session: () => SessionService | undefined): TreeToolHost {
  return {
    tree: ctx.tree,
    selection: () => [...ctx.selection.list],
    select: (ids) => ctx.selection.set(ids.map((i) => ctx.tree.get(i)).filter((i): i is NonNullable<typeof i> => !!i)),
    focus: (ids) => ctx.service("viewport")?.focus(ids),
    toolbox: {
      list: (search) => {
        const q = (search ?? "").toLowerCase();
        return TOOLBOX.map((m) => ({ id: `${m.cat}/${m.id}`, name: m.name, category: m.cat })).filter((m) => !q || `${m.id} ${m.name}`.toLowerCase().includes(q));
      },
      insert: (id, at) => {
        const tb = ctx.service("toolbox");
        if (!tb) throw new TreeToolError("Toolbox nie jest jeszcze dostępny w tym Studiu");
        const known = TOOLBOX.find((m) => `${m.cat}/${m.id}`.toLowerCase() === id.toLowerCase() || m.id.toLowerCase() === id.toLowerCase() || m.name.toLowerCase() === id.toLowerCase());
        if (!known) throw new TreeToolError(`nie ma modelu „${id}” w Toolboksie (list_toolbox)`);
        const ids = tb.insertModel(known.id, at);
        if (!ids.length) throw new TreeToolError("Toolbox nie wstawił nic");
        return ids;
      },
    },
    screenshot: () => {
      const vp = ctx.service("viewport");
      if (!vp) throw new TreeToolError("widok 3D się jeszcze nie załadował");
      return vp.screenshot(800, 450);
    },
    runTest: (a) => {
      const world = session()?.toWorld();
      if (!world) throw new TreeToolError("test jest niedostępny");
      return runTest("3d", world, world.startPlace ?? MAIN_PLACE, a);
    },
    output: (limit) => ctx.output.lines.slice(-limit).map((l) => ({ level: l.level, text: l.text.slice(0, 300) + (l.source ? ` [${ctx.tree.get(l.source)?.name ?? l.source}${l.line ? ":" + l.line : ""}]` : "") })),
  };
}

/** Wspólna obsługa wywołania narzędzia (okno asystenta i MCP) */
export async function callTool(ctx: StudioContext, host: TreeToolHost, name: string, args: Args): Promise<unknown> {
  if (name === "read_skill") {
    const r = readSkill(String(args.name ?? ""));
    if (!r.ok) throw new ToolError(r.text);
    return { skill: args.name, note: "This guide was written for the older Studio. Ideas and Luau code apply; build with create_instances / set_properties / write_script (objects in the tree) instead of create_parts / save_gui / save_script.", text: r.text };
  }
  if (name === "lua_api_reference") return { reference: luaReference(typeof args.topic === "string" ? args.topic : undefined) };
  try {
    return await runTreeTool(host, name, args);
  } catch (e) {
    if (e instanceof TreeToolError) throw new ToolError(e.message);
    throw e;
  }
}

export function createAiHost(ctx: StudioContext, docKey: string, session: () => SessionService | undefined): AiHost {
  const th = treeToolHost(ctx, session);
  return {
    mode: "tree",
    key: "studio3:" + docKey,
    run: (name, args) => callTool(ctx, th, name, args),
    context: () => {
      const sel = ctx.selection.instances.slice(0, 8).map((i) => `${i.name} (${i.className}, id ${i.id})`);
      return `[Studio: ${ctx.tree.size} objects${sel.length ? "; selected: " + sel.join(", ") : "; nothing selected"}]`;
    },
    // cała prośba do asystenta = jeden krok cofania (zmiany nadal widać na bieżąco)
    begin: () => ctx.history.beginGroup("Asystent AI"),
    end: () => {},
    finish: () => ctx.history.endGroup(),
  };
}

/** MCP (aplikacja na komputer): narzędzia nad drzewem dla zewnętrznych programów. Zwraca sprzątanie. */
export function registerTreeMcpHost(ctx: StudioContext, session: () => SessionService | undefined): () => void {
  const mcp = desktopMcp();
  if (!mcp) return () => {};
  const th = treeToolHost(ctx, session);
  const off = setTreeMcp({
    name: ctx.doc.name,
    tools: treeMcpTools(),
    info: () => ({ mode: "3d-tree", game: ctx.doc.name, state: { objects: ctx.tree.size, selected: ctx.selection.list.slice(0, 20), dirty: ctx.doc.dirty } }),
    async call(name, args) {
      if (name === "save_game") {
        await session()?.save(true);
        return { ok: true };
      }
      const mutating = !TREE_READ_ONLY.has(name);
      if (mutating) ctx.history.beginGroup("MCP: " + name);
      try {
        return await callTool(ctx, th, name, args);
      } finally {
        if (mutating) ctx.history.endGroup();
      }
    },
  });
  return off;
}

export function openTreeAssistant(ctx: StudioContext, parent: HTMLElement, host: AiHost, onClose: () => void): () => void {
  return openAssistant(parent, host, onClose);
}
