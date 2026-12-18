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
