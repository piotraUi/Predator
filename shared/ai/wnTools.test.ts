import assert from "node:assert/strict";
import { test } from "node:test";
import { mcpTools, WN_NAMES } from "./mcpTools.ts";
import { ASSISTANT_SKILLS, readSkill } from "./skills.ts";
import { WN_DOCS } from "./wnDocs.ts";

test("narzędzia MCP silnika 2D są wystawione z poprawnymi schematami", () => {
  const tools = mcpTools();
  for (const name of WN_NAMES) {
    const t = tools.find((x) => x.name === name);
    assert.ok(t, name);
    assert.equal(t!.inputSchema.type, "object");
    assert.ok(t!.description.length > 40);
  }
  assert.ok(WN_NAMES.has("wn_run") && WN_NAMES.has("wn_check") && WN_NAMES.has("wn_write_file"));
});

test("asystent zna skille silnika 2D i dokumentację WaterScript (sieć, kafelki, efekty)", () => {
  for (const n of ["predator-waternelo", "predator-waternelo-script", "predator-waternelo-scenes", "predator-waternelo-testing"]) {
    assert.ok(ASSISTANT_SKILLS.some(([id]) => id === n), n);
    const r = readSkill(n);
    assert.ok(r.ok && r.text.length > 500, n);
  }
  assert.match(readSkill("predator-waternelo").text, /wn_check/);
  for (const word of ["give_coins", "tile_dig", "camera_follow", "burst", "t(\"klucz\"", "sound("]) assert.ok(WN_DOCS.script.includes(word), word);
  assert.ok(WN_DOCS.format.includes("net") && WN_DOCS.format.includes("touch"));
});

test("asystent w edytorze 2D: narzędzia wn_* w formacie Gemini, read_skill i instrukcja", async () => {
  const { TOOLS_WN, PROMPT_WN } = await import("./wnAssistant.ts");
  const { assistantPrompt } = await import("./assistantPrompt.ts");
  const names = TOOLS_WN.map((t) => t.name);
  for (const n of ["read_skill", "wn_docs", "wn_list_files", "wn_read_file", "wn_write_file", "wn_delete_file", "wn_check", "wn_run"]) assert.ok(names.includes(n), n);
  const write = TOOLS_WN.find((t) => t.name === "wn_write_file")! as { parameters?: { type: string; properties: Record<string, { type: string }> } };
  assert.equal(write.parameters?.type, "OBJECT");
  assert.equal(write.parameters?.properties.path.type, "STRING");
  const run = TOOLS_WN.find((t) => t.name === "wn_run")! as { parameters?: { properties: { inputs: { type: string; items: { properties: { keys: { items: { type: string } } } } } } } };
  assert.equal(run.parameters?.properties.inputs.type, "ARRAY");
  assert.equal(run.parameters?.properties.inputs.items.properties.keys.items.type, "STRING");
  // narzędzie bez parametrów nie ma pustego schematu (Gemini go odrzuca)
  assert.ok(!("parameters" in TOOLS_WN.find((t) => t.name === "wn_check")!));
  assert.match(assistantPrompt("wn", "Ala"), /Waternelo/);
  assert.match(PROMPT_WN, /wn_run/);
});
