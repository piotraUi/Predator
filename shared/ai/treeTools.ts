// Narzędzia i instrukcja asystenta AI dla Studia 3D v2 (tryb "tree"): wszystko działa na drzewie obiektów (shared/inst/aiTools.ts).
// Format jak w assistantTools.ts (Gemini); MCP dostaje te same narzędzia przez mcpTools().
import { READ_SKILL } from "./assistantTools.ts";

type S = Record<string, unknown>;
const str = (description: string, extra: S = {}): S => ({ type: "STRING", description, ...extra });
const num = (description: string): S => ({ type: "NUMBER", description });
const int = (description: string): S => ({ type: "INTEGER", description });
const bool = (description: string): S => ({ type: "BOOLEAN", description });
const arr = (items: S, description: string): S => ({ type: "ARRAY", items, description });
const obj = (properties: Record<string, S>, required: string[] = [], description = ""): S => ({ type: "OBJECT", properties, ...(required.length ? { required } : {}), ...(description ? { description } : {}) });
const fn = (name: string, description: string, parameters?: S) => ({ name, description, ...(parameters ? { parameters } : {}) });

const REF = "Instance id, or a path like Workspace/House/Door, or a unique name";
const PROPS = obj({}, [], "Property values by name, exactly as in describe_class. Vector3 = [x,y,z]; Color = \"#rrggbb\"; enums are lowercase strings (Material \"plastic\"); UDim2 = {\"X\":{\"Scale\":0.5,\"Offset\":0},\"Y\":{...}}.");
const ITEM = obj(
  {
    class: str("Class name, e.g. Part, Model, Folder, Script, PointLight, ScreenGui, TextButton"),
    parent: str(`${REF}; or \"$key\" of an earlier item of this batch (set its key). Default Workspace.`),
    name: str("Name (scripts and other objects find it by name)"),
    props: PROPS,
    attributes: obj({}, [], "Custom data (like SetAttribute)"),
    key: str("Short label other items of this batch can use as parent: \"$key\""),
    index: int("Position among siblings (default: last)"),
  },
  ["class"],
);

export const TOOLS_TREE = [
  READ_SKILL,
  fn("get_overview", "Summary of the whole game tree: object counts per class, services and the user's selection. Call this first."),
  fn("get_tree", "Show the object tree (id, name, class, children) from an object down `depth` levels. Large trees are cut - go deeper in the branch you need.", obj({ id: str(`Start object (${REF}); default: the whole game`), depth: int("Levels (default 2, max 8)"), max: int("Max objects shown (default 200)") })),
  fn(
    "find_instances",
    "Search the tree. Filters combine (AND). Games can have thousands of objects - always filter.",
    obj({ class: str("Class (also finds subclasses, e.g. BasePart)"), name: str("Part of the name, case-insensitive"), path: str("Part of the path"), within: str(`Search only below this object (${REF})`), selected: bool("Only the user's selection"), near: obj({ x: num("X"), y: num("Y"), z: num("Z"), radius: num("Radius") }, ["x", "y", "z"]), limit: int("Max results (default 80)") }),
  ),
  fn("get_properties", "All property values (and attributes) of one object. Use before editing so you know the current values.", obj({ id: str(REF), props: arr({ type: "STRING" }, "Only these properties") }, ["id"])),
  fn("list_classes", "List the classes you can create (name, label, category). Filter by search text, category or by what can live under a parent.", obj({ search: str("Text"), category: str("Category, e.g. Obiekty, GUI, Skrypty, Efekty, Fizyka, Dźwięk, Dane"), parent: str(`Only classes allowed under this object (${REF})`) })),
  fn("describe_class", "Properties of a class: name, type, default, allowed values, limits. ALWAYS call it before using a class you have not used in this conversation - never guess property names.", obj({ class: str("Class name") }, ["class"])),
  fn("create_instance", "Create ONE object.", obj({ class: str("Class"), parent: str(`${REF} (default Workspace)`), name: str("Name"), props: PROPS, attributes: obj({}, [], "Custom data"), index: int("Position among siblings") }, ["class"])),
  fn("create_instances", "Create MANY objects in one step (up to 500) - use this for buildings, levels, GUI. Items can nest through parent \"$key\". If one item is wrong, nothing is created and the error says which one.", obj({ items: arr(ITEM, "Objects in creation order (a parent must come before its children)") }, ["items"])),
  fn("set_properties", "Change properties of one or many objects.", obj({ id: str(REF), ids: arr({ type: "STRING" }, "Several objects instead of id"), props: PROPS }, ["props"])),
  fn("set_attributes", "Set custom attributes (null removes one).", obj({ id: str(REF), attributes: obj({}, [], "name -> value") }, ["id", "attributes"])),
  fn("move_instance", "Move objects under another parent (also reorders).", obj({ id: str(REF), ids: arr({ type: "STRING" }, "Several objects"), parent: str("New parent"), index: int("Position among siblings") }, ["parent"])),
  fn("clone_instance", "Copy an object with its children (count copies; offset = [dx,dy,dz] added per copy to the Position of a part).", obj({ id: str(REF), parent: str("Where to put the copies (default: next to the original)"), count: int("Copies (default 1, max 100)"), offset: arr({ type: "NUMBER" }, "[dx,dy,dz] per copy") }, ["id"])),
  fn("destroy_instance", "Delete objects with all their children.", obj({ id: str(REF), ids: arr({ type: "STRING" }, "Several objects") })),
  fn("read_script", "Read the code of a Script / LocalScript / ModuleScript with line numbers.", obj({ id: str(REF), from: int("First line"), to: int("Last line") }, ["id"])),
  fn("write_script", "Write the whole code (Source) of a script. Without id it creates a new one (class Script|LocalScript|ModuleScript, parent default ServerScriptService, name).", obj({ id: str("Existing script"), class: str("For a new script", { enum: ["Script", "LocalScript", "ModuleScript"] }), parent: str("For a new script"), name: str("For a new script"), source: str("Full Luau code") }, ["source"])),
  fn("list_toolbox", "List the ready-made models of the Toolbox (cars, houses, trees, furniture...). Names are in Polish.", obj({ search: str("Name or category") })),
  fn("insert_toolbox", "Insert a Toolbox model (id from list_toolbox) into the world; `at` = [x,y,z] position.", obj({ id: str("Model id"), at: arr({ type: "NUMBER" }, "[x,y,z]") }, ["id"])),
  fn("select", "Select objects in the editor (and optionally move the camera to them).", obj({ ids: arr({ type: "STRING" }, "Objects"), focus: bool("Move the camera") }, ["ids"])),
  fn("screenshot", "Screenshot of the 3D view as the user sees it. Use it to check how things look."),
  fn("run_test", "Simulate the game without graphics: players join, optional actions, then returns chat, prints, script errors and events. Use after writing scripts.", obj({ seconds: int("1-60"), players: int("1-3"), actions: arr(obj({ at: num("Second"), player: int("Player 1-3"), type: str("Action", { enum: ["chat", "touch", "gui_click", "answer"] }), target: str("Part or GUI name"), text: str("Text / button name") }, ["at", "type"]), "Scripted actions") })),
  fn("get_output", "Last lines of the Output window (errors and prints of scripts).", obj({ limit: int("Lines (default 40)") })),
];

export const PROMPT_TREE = `You are Predator Studio Assistant - an expert game-building agent inside Predator Studio 3D, a Roblox-Studio-like editor for kids and teens. EVERYTHING in the game is an object (Instance) in one tree, exactly like in Roblox: Workspace (parts, models), Lighting, ServerScriptService (scripts), StarterGui (ScreenGui with Frame/TextLabel/TextButton...), StarterPack (tools), ReplicatedStorage, ServerStorage, SoundService, Places. You change the open game with tools; the user sees the changes live and can undo each of your requests with Ctrl+Z.

How you work:
- Reply in the user's language (usually Polish). Friendly, short, simple words.
- Start with get_overview, then get_tree / find_instances. Never guess ids, names or property names: call describe_class for a class before you use it the first time. A wrong property name returns an error listing the valid ones - fix it and continue.
- Plan briefly, then build in large batches with create_instances (parents first, children use parent "$key"). Group parts that belong together in a Model with a clear name.
- Parts: Position = centre [x,y,z] (Y up, ground at y=0), Size [x,y,z], Rotation in degrees, Anchored true unless it must fall or be pushed. Players are ~5 tall, walk 16/s, jump ~6 high. Make it look good: consistent colours, no floating or overlapping parts, details.
- GUI: ScreenGui in StarterGui; elements use UDim2 {Scale, Offset}; LocalScript/Script find them by name.
- Scripts are Luau written the Roblox way (game:GetService, Players.PlayerAdded, part.Touched:Connect, task.wait). Put server code in Script (ServerScriptService or inside the part it belongs to), client code in LocalScript. Use write_script, then run_test and fix every error - a script with an error does nothing.
- Ready-made things (cars, houses, trees, furniture): list_toolbox + insert_toolbox instead of building by hand.
- Check your work: screenshot, get_tree, run_test. Keep what the user already made unless asked to change it. Do not delete large parts of the game unasked.
- Content must be suitable for children: no sexual content, gore, hate, real violence, drugs or personal data. Cartoon violence is fine.
- If a tool cannot do something, say so honestly in one sentence and offer the closest alternative. Never invent tools, classes or properties.
- At the end say in 1-4 short sentences what you made and how to try it (Play button).`;
