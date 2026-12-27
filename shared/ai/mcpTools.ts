// Narzędzia Studia wystawione przez MCP (aplikacja na komputer): to samo, czym steruje się asystent AI w Studio,
// plus dwa narzędzia pomocnicze. Wynik trafia do zewnętrznych programów (Claude Code, Codex, opencode...).
import { TOOLS_2D, TOOLS_3D } from "./assistantTools.ts";
import { TOOLS_TREE } from "./treeTools.ts";

export interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

type Schema = Record<string, unknown>;

/** schematy narzędzi asystenta są w stylu Vertex AI (typy wielkimi literami) - MCP chce JSON Schema */
export function toJsonSchema(s: unknown): unknown {
  if (Array.isArray(s)) return s.map(toJsonSchema);
  if (!s || typeof s !== "object") return s;
  const out: Schema = {};
  for (const [k, v] of Object.entries(s as Schema)) out[k] = k === "type" && typeof v === "string" ? v.toLowerCase() : k === "properties" ? mapProps(v as Schema) : toJsonSchema(v);
  return out;
}
const mapProps = (p: Schema) => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, toJsonSchema(v)]));

interface Decl {
  name: string;
  description: string;
  parameters?: unknown;
}

/** meta-narzędzia obsługiwane przez samo Studio (nie przez narzędzia asystenta) */
export const META_TOOLS: McpTool[] = [
  {
    name: "studio_info",
    description:
      "Tells what is open in Predator Studio right now: mode (3d or 2d), game name, and the current state (selection, camera focus, counts). Call this FIRST. If nothing is open it says so - ask the user to open a game in Studio.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "lua_api_reference",
    description:
      "Returns the complete list of Lua functions available to game scripts, grouped by topic (events, players, parts, GUI, sound, saving, voxels...). Use mode '3d' or '2d'. ALWAYS check it before writing a script - functions that are not listed do not exist.",
    inputSchema: { type: "object", properties: { mode: { type: "string", enum: ["3d", "2d"] }, topic: { type: "string", description: "Optional: only this group, e.g. 'Gracze' or 'Okienka (GUI)'" } } },
  },
  {
    name: "world_get",
    description:
      "Escape hatch: read ANY part of the raw game data (the world JSON) by path, e.g. 'terrain', 'sounds', 'products', 'characters', 'animations', 'badges', 'world2d.physics', 'guis.0.elements'. Dotted path or array; numbers index arrays. Without a path returns the top-level keys with sizes. Big arrays/long strings are shortened (use limit/offset/depth). Use the dedicated tools when one exists.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Dotted path, e.g. 'world2d.levels.0.instances'" },
        depth: { type: "integer", description: "How deep to expand objects (default 3)" },
        limit: { type: "integer", description: "Max array items (default 40)" },
        offset: { type: "integer", description: "Array start index (default 0)" },
      },
    },
  },
  {
    name: "world_patch",
    description:
      "Escape hatch: change ANY part of the raw game data. Ops are applied in order on a copy, validated, then applied to the open game (undoable with Ctrl+Z). op: set (value at path), delete (remove key / array item), push (append value to an array). Use this for things that have no dedicated tool (sounds, products, terrain, characters, animations, physics...). Parts/instances/scripts/GUIs: prefer the dedicated tools - direct edits of 'parts' do not redraw the 3D view until the game is reopened.",
    inputSchema: {
      type: "object",
      properties: {
        ops: {
          type: "array",
          items: {
            type: "object",
            properties: { op: { type: "string", enum: ["set", "delete", "push"] }, path: { type: "string" }, value: {} },
            required: ["op", "path"],
          },
        },
      },
      required: ["ops"],
    },
  },
  {
    name: "save_game",
    description: "Marks the game as changed and saves it (autosave / write to the file or server the game was opened from).",
    inputSchema: { type: "object", properties: {} },
  },
];
/**
 * Narzędzia silnika 2D Waternelo (Studio gry 2D "Gra 2D"): działają na paczce projektu otwartej gry, nie na starych grach Lua.
 * Wykonuje je client/src/wn/mcpTools.ts; check i run idą przez serwer (POST /api/wn/tool).
 */
export const WN_TOOLS: McpTool[] = [
  {
    name: "wn_docs",
    description:
      "Documentation of the NEW 2D engine (Waternelo, WaterScript .wl). topic: 'overview', 'format' (project.json, scenes, entities, tilemaps, clips) or 'script' (language, game API, network, effects). READ 'script' and 'format' before writing files - functions that are not listed do not exist.",
    inputSchema: { type: "object", properties: { topic: { type: "string", enum: ["overview", "format", "script"] } }, required: ["topic"] },
  },
  {
    name: "wn_list_files",
    description: "Lists the files of the open Waternelo (2D engine) game: project.json, scenes/*.scene.json, scripts/*.wl, assets. Call it first for a Waternelo game.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "wn_read_file",
    description: "Reads one file of the open Waternelo game. Text files (.wl, .json) come back as text; PNG images come back as an attached image.",
    inputSchema: { type: "object", properties: { path: { type: "string", description: "e.g. 'scripts/player.wl' or 'scenes/main.scene.json'" } }, required: ["path"] },
  },
  {
    name: "wn_write_file",
    description:
      "Creates or replaces a file in the open Waternelo game (the editor reloads the project, the user can keep editing; changes autosave). Text files by default (.wl, .json - JSON is validated). For PNG/audio/fonts pass encoding 'base64'. Always run wn_check afterwards.",
    inputSchema: {
      type: "object",
      properties: { path: { type: "string" }, content: { type: "string" }, encoding: { type: "string", enum: ["utf8", "base64"] } },
      required: ["path", "content"],
    },
  },
  {
    name: "wn_delete_file",
    description: "Deletes a file from the open Waternelo game (not project.json).",
    inputSchema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
  },
  {
    name: "wn_check",
    description:
      "Checks the open Waternelo project without running it: JSON and scene errors, missing files and assets, script syntax and names that are not defined anywhere (typos). Returns diagnostics with file and line. Run it after every batch of changes and fix every error.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "wn_run",
    description:
      "Runs the open Waternelo game headless for N frames (60 per second) with scripted input and returns the log (print output and script errors), the final scene state and a SCREENSHOT of the last frame. inputs: [{from, to, keys: ['right','space'], mouse: [x, y], down: true}] - frames from..to hold these keys. Use it to verify movement, collisions, scoring and how the game looks.",
    inputSchema: {
      type: "object",
      properties: {
        frames: { type: "integer", description: "How many frames to run (default 120, max 1800)" },
        inputs: { type: "array", items: { type: "object", properties: { from: { type: "integer" }, to: { type: "integer" }, keys: { type: "array", items: { type: "string" } }, mouse: { type: "array", items: { type: "number" } }, down: { type: "boolean" } } } },
        scene: { type: "string", description: "Scene to start in (default: the start scene)" },
        screenshot: { type: "boolean", description: "Attach a screenshot (default true)" },
      },
    },
  },
];
export const WN_NAMES = new Set(WN_TOOLS.map((t) => t.name));
export const META_NAMES = new Set(META_TOOLS.map((t) => t.name));

/** wszystkie narzędzia: wspólne nazwy 3D i 2D (get_overview, run_test, show_to_user) łączymy w jeden schemat */
export function mcpTools(): McpTool[] {
  const map = new Map<string, McpTool>();
  const add = (d: Decl, tag: string) => {
    const schema = (d.parameters ? toJsonSchema(d.parameters) : { type: "object", properties: {} }) as Schema;
    const prev = map.get(d.name);
    if (!prev) {
      map.set(d.name, { name: d.name, description: d.description, inputSchema: schema });
      return;
    }
    if (JSON.stringify(prev.inputSchema) === JSON.stringify(schema) && prev.description === d.description) return;
    const a = prev.inputSchema.properties as Schema | undefined;
    const b = schema.properties as Schema | undefined;
    map.set(d.name, {
      name: d.name,
      description: `[3D game] ${prev.description}\n[2D game] ${d.description}`,
      inputSchema: { type: "object", properties: { ...(a ?? {}), ...(b ?? {}) } },
    });
    void tag;
  };
  for (const d of TOOLS_3D as Decl[]) add(d, "3d");
  for (const d of TOOLS_2D as Decl[]) add(d, "2d");
  return [...META_TOOLS, ...WN_TOOLS, ...map.values()];
}

/** Studio 3D v2: narzędzia nad drzewem obiektów (te same co w asystencie w oknie) + meta-narzędzia Studia */
export function treeMcpTools(): McpTool[] {
  const meta = META_TOOLS.filter((t) => ["studio_info", "lua_api_reference", "save_game"].includes(t.name));
  const own = (TOOLS_TREE as Decl[]).map((d) => ({ name: d.name, description: d.description, inputSchema: (d.parameters ? toJsonSchema(d.parameters) : { type: "object", properties: {} }) as Schema }));
  return [...meta, ...own];
}
