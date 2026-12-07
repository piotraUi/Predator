// Paczka skilli dla AI (skills/): każdy skill ma poprawny nagłówek, a każdy blok Lua przechodzi sprawdzenie składni.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { ASSISTANT_SKILLS, readSkill } from "./ai/skills.ts";
import { SKILL_DOCS } from "./ai/skillDocs.ts";
import { luaSyntaxError } from "./scripting/lua.ts";

const root = [path.resolve("skills"), path.resolve("..", "skills")].find((d) => fs.existsSync(d)) ?? "";
const read = (f: string) => fs.readFileSync(f, "utf8").replace(/\r\n/g, "\n");
const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));

test("Skille: każdy folder ma SKILL.md z nazwą zgodną z folderem i opisem", { skip: !root }, () => {
  const dirs = fs.readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory());
  assert.ok(dirs.length >= 9, "paczka ma co najmniej 9 skilli");
  for (const d of dirs) {
    const t = read(path.join(root, d.name, "SKILL.md"));
    const fm = /^---\nname: (.+)\ndescription: (.+)\n---\n/.exec(t);
    assert.ok(fm, d.name + ": brak nagłówka");
    assert.equal(fm![1], d.name, "nazwa = folder");
    assert.ok(fm![2].length > 60 && fm![2].length < 1024, d.name + ": opis 60-1024 znaków");
  }
});

test("Skille: bloki Lua mają poprawną składnię", { skip: !root }, () => {
  let n = 0;
  const bad: string[] = [];
  for (const f of walk(root).filter((x) => x.endsWith(".md"))) {
    const text = read(f);
    for (const m of text.matchAll(/```lua\n([\s\S]*?)```/g)) {
      n++;
      const err = luaSyntaxError(m[1], path.basename(f));
      if (err) bad.push(`${path.relative(root, f)}: ${err}\n${m[1].slice(0, 80)}`);
    }
  }
  assert.deepEqual(bad, []);
  assert.ok(n >= 20, "jest sporo przykładów: " + n);
});

test("Skille: linki do plików w skillach istnieją", { skip: !root }, () => {
  for (const f of walk(root).filter((x) => x.endsWith(".md"))) {
    for (const m of fs.readFileSync(f, "utf8").matchAll(/\]\((?!https?:)([^)#]+\.md)\)/g)) assert.ok(fs.existsSync(path.resolve(path.dirname(f), m[1])), `${path.relative(root, f)} → ${m[1]}`);
  }
});

test("Skille asystenta: skillDocs.ts jest aktualny (npx tsx scripts/build-skills.ts), a read_skill je czyta", { skip: !root }, () => {
  for (const [name] of ASSISTANT_SKILLS) {
    assert.equal(SKILL_DOCS[name], read(path.join(root, name, "SKILL.md")), name + ": uruchom scripts/build-skills.ts");
    const r = readSkill(name, 0);
    assert.ok(r.ok && !r.text.startsWith("---") && r.text.length > 500, name);
  }
  assert.ok(Object.keys(SKILL_DOCS).length === ASSISTANT_SKILLS.length);
  assert.match(readSkill("gui-design", 0).text, /use the "Drewno" style/);
  assert.equal(readSkill("nie-ma").ok, false);
});
