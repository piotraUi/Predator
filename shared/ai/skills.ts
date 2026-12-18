// Skille asystenta AI w Studio: te same pliki co w folderze skills/ (kopię w skillDocs.ts generuje
// `npx tsx scripts/build-skills.ts`). Asystent czyta je narzędziem read_skill przed robotą.
import { SKILL_DOCS } from "./skillDocs.ts";

/** skille dostępne w Studio (studio-mcp jest tylko dla zewnętrznych programów) */
export const ASSISTANT_SKILLS: [string, string][] = [
  ["predator-game-design", "planning a whole game or making it more fun"],
  ["predator-3d-building", "building anything from parts"],
  ["predator-map-design", "maps, areas, sky and atmosphere"],
  ["predator-gui-design", "menus, HUD, shops, windows: Roblox-style UI tree, theme kits, components, render_gui review"],
  ["predator-characters-animations", "custom characters, animations and emotes, music and sounds, shop products, terrain, weather"],
  ["predator-lua-scripting", "writing or fixing Lua scripts, NPCs and bots"],
  ["predator-game-templates", "ready, tested scripts for common mechanics (obby, tycoon, rounds...)"],
  ["predator-testing-debugging", "testing with run_test and fixing errors"],
  ["predator-2d-games", "2D games in the OLD Lua 2D engine (existing games)"],
  ["predator-waternelo", "NEW 2D engine (Waternelo, WaterScript .wl): entry point and workflow - use for every new 2D game"],
  ["predator-waternelo-script", "writing and fixing WaterScript (.wl) scripts"],
  ["predator-waternelo-scenes", "Waternelo scenes, objects, physics, GUI, recipes for platformer / top-down / shooter / menu"],
  ["predator-waternelo-testing", "testing Waternelo games: wn_check, wn_run with scripted input and screenshots"],
];

/** losowy styl dopisywany do skilla o GUI, żeby okna bez narzuconego tematu nie wychodziły wszystkie tak samo */
export const STYLE_NAMES = ["neon", "candy", "glass", "clean", "fantasy", "scifi", "cartoon", "mono", "forest", "pixel"];

export function readSkill(name: string, pick = Math.random()): { ok: boolean; text: string } {
  const id = ASSISTANT_SKILLS.find(([n]) => n === name || n === "predator-" + name)?.[0];
  const doc = id ? SKILL_DOCS[id] : undefined;
  if (!id || !doc) return { ok: false, text: `No skill "${name}". Skills: ${ASSISTANT_SKILLS.map(([n]) => n).join(", ")}` };
  // linki do plików pomocniczych nic tu nie dadzą - pełne listy funkcji i przykładów asystent ma w instrukcji i narzędziach
  let text = doc.replace(/^---\n[\s\S]*?\n---\n/, "").replace(/\[([^\]]+)\]\((?!https?:)[^)]+\.md\)/g, "$1");
  if (id === "predator-gui-design") text += `\n\n**Theme for this request:** if the game's theme does not dictate a look, use the "${STYLE_NAMES[Math.floor(pick * STYLE_NAMES.length) % STYLE_NAMES.length]}" theme.`;
  return { ok: true, text };
}
