// Pakiet 6: klasy fizyki, świata i danych - schematy, migracja w obie strony, dodatek studio3.
import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyWorld, makePart, sanitizeWorld } from "../world.ts";
import type { AnimDef, CharacterDef, ToolDef, WorldData } from "../types.ts";
import { canMigrate, loadWorldTree, needsTreeExtension, treeToWorld, worldToTree } from "./migrate.ts";
import { InstanceTree } from "./instance.ts";
import { serializeTree } from "./serialize.ts";
import { canParent, classProps, hasClass } from "./schema.ts";
import { BODY_IDS, TOOL_ANIM_IDS_COPY, TOOL_MODEL_IDS } from "./classes/data.ts";
import { TOOL_ANIM_IDS } from "../toolAnim.ts";
import { TOOL_MODELS } from "../tools.ts";
import { BODIES } from "../rig.ts";

test("listy wyborów w klasach danych zgadzają się z silnikiem (kopie, bo importy dałyby zależność kołową)", () => {
  assert.deepEqual(TOOL_ANIM_IDS_COPY, TOOL_ANIM_IDS);
  assert.deepEqual(TOOL_MODEL_IDS, Object.keys(TOOL_MODELS));
  assert.deepEqual(BODY_IDS, BODIES.map((b) => b.id));
});

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const canon = (w: WorldData) => clone(sanitizeWorld(w));

test("wszystkie klasy pakietu 6 są zarejestrowane i mają polskie nazwy", () => {
  for (const c of ["Attachment", "WeldConstraint", "MotorConstraint", "ServoConstraint", "PrismaticConstraint", "RodConstraint", "SpotLight", "SurfaceLight", "Beam", "Trail", "Decal", "Texture", "Fire", "Smoke", "Sparkles", "SoundGroup", "Sky", "Atmosphere", "BloomEffect", "ColorCorrectionEffect", "SunRaysEffect", "DepthOfFieldEffect", "Checkpoint", "Teleporter"])
    assert.ok(hasClass(c), c);
  assert.ok(canParent("Part", "Attachment"));
  assert.ok(canParent("Lighting", "BloomEffect"));
  assert.ok(!canParent("Workspace", "BloomEffect"));
  assert.ok(canParent("SoundService", "SoundGroup"));
  assert.ok(canParent("SoundGroup", "Sound"));
  assert.ok(canParent("Part", "Fire"));
  assert.ok(classProps("Tool").some((p) => p.name === "Damage"));
  assert.ok(classProps("Fire").find((p) => p.name === "Preset")?.default === "fire");
});

test("połączenia: każdy rodzaj starego formatu wraca bez zmian", () => {
  const w = emptyWorld();
  const types = ["weld", "hinge", "ball", "rope", "spring", "rod", "prismatic", "servo", "motor"] as const;
  w.parts.push(makePart({ id: "base", name: "Baza", x: 0, y: 10, z: 0 }));
  types.forEach((t, i) => w.parts.push(makePart({
    id: "p" + i, name: "K" + i, x: i * 5, y: 10, z: 5, dynamic: true,
    link: { type: t, to: "base", ...(t === "hinge" ? { pivot: [1, 10, 0] as [number, number, number], axis: [0, 0, 1] as [number, number, number], speed: 45, min: -30, max: 60 } : {}),
      ...(t === "servo" ? { target: 40, stiffness: 300, damping: 30, min: -90, max: 90 } : {}),
      ...(t === "prismatic" ? { axis: [1, 0, 0] as [number, number, number], min: -2, max: 8 } : {}),
      ...(t === "rod" || t === "rope" ? { length: 7 } : {}), ...(t === "motor" ? { speed: 120 } : {}) },
  })));
  const tree = worldToTree(w);
  assert.deepEqual(tree.warnings, []);
  assert.ok(tree.ofClass("ServoConstraint").length === 1 && tree.ofClass("PrismaticConstraint").length === 1);
  assert.deepEqual(canon(treeToWorld(tree)).parts, canon(w).parts);
  assert.equal(needsTreeExtension(tree), false);
});

test("fizyka klocka (tarcie, gęstość, grupa, dotyk, połysk) przechodzi przez drzewo", () => {
  const w = emptyWorld();
  w.parts.push(makePart({ id: "a", name: "A", dynamic: true, friction: 0.1, density: 4, cgroup: 3, canTouch: false, reflect: 0.5 }));
  const tree = worldToTree(w);
  const a = tree.get("a")!;
  assert.deepEqual([a.get("Friction"), a.get("Density"), a.get("CollisionGroup"), a.get("CanTouch"), a.get("Reflectance")], [0.1, 4, 3, false, 0.5]);
  assert.deepEqual(canon(treeToWorld(tree)).parts, canon(w).parts);
});

test("cząsteczki: EmitterCfg <-> pola obiektu, Fire jako rodzaj ognia", () => {
  const w = emptyWorld();
  w.parts.push(makePart({ id: "e", name: "E", emitter: "magic", emitterCfg: { c0: "#ff0000", c1: "#0000ff", size: 2, rate: 0.5, gravity: -1 } }));
  const tree = worldToTree(w);
  const em = tree.ofClass("ParticleEmitter")[0];
  assert.equal(em.get("ColorStart"), "#ff0000");
  assert.equal(em.get("Size"), 2);
  assert.deepEqual(canon(treeToWorld(tree)).parts, canon(w).parts);
  // Fire dodany w Studiu staje się emiterem ognia w grze
  const t2 = new InstanceTree();
  const part = t2.create("Part", t2.service("Workspace"), { props: { Name: "Pochodnia" } });
  t2.create("Fire", part, { props: { Size: 1.5 } });
  const back = treeToWorld(t2);
  const p = back.parts.find((x) => x.name === "Pochodnia")!;
  assert.equal(p.emitter, "fire");
  assert.equal(p.emitterCfg?.size, 1.5);
  // stary zapis z Config nadal się wczytuje
  const t3 = new InstanceTree();
  const q = t3.create("Part", t3.service("Workspace"), { props: { Name: "Stary" } });
  t3.create("ParticleEmitter", q, { props: { Preset: "smoke", Config: { size: 3 } } });
  assert.equal(treeToWorld(t3).parts.find((x) => x.name === "Stary")!.emitterCfg?.size, 3);
});

test("punkty zaczepienia wyznaczają drugi klocek, punkt obrotu i oś", () => {
  const t = new InstanceTree();
  const ws = t.service("Workspace");
  const a = t.create("Part", ws, { props: { Name: "Slup", Position: [0, 10, 0], Anchored: true } });
  const b = t.create("Part", ws, { props: { Name: "Drzwi", Position: [4, 10, 0], Anchored: false } });
  const a0 = t.create("Attachment", b, { props: { Position: [-4, 0, 0], Rotation: [90, 0, 0] } });
  const a1 = t.create("Attachment", a, { props: { Position: [0, 0, 0] } });
  t.create("HingeConstraint", b, { props: { Attachment0: a0.id, Attachment1: a1.id } });
  const l = treeToWorld(t).parts.find((p) => p.name === "Drzwi")!.link!;
  assert.equal(l.type, "hinge");
  assert.equal(l.to, a.id);
  assert.ok(Math.abs(l.pivot![0]) < 1e-6 && Math.abs(l.pivot![1] - 10) < 1e-6);
  // oś Y punktu obrócona o 90° wokół X leży wzdłuż Z
  assert.ok(Math.abs(Math.abs(l.axis![2]) - 1) < 1e-6, "oś policzona");
  assert.ok(needsTreeExtension(t), "Attachment wymaga dodatku studio3");
});

test("narzędzie, postać i animacja: typowane pola wracają do starej definicji", () => {
  const w = emptyWorld();
  const tool: ToolDef = { id: "t1", name: "Miecz", type: "melee", model: "sword", color: "#ff0000", damage: 33, range: 5, cooldown: 0.5, heal: 0, boost: 0, starter: true, uses: 3, icon: "⚔", tip: [0, 1, 2], parts: [{ shape: "box", x: 0, y: 0, z: 0, sx: 1, sy: 2, sz: 1, color: "#fff" }] };
  const ch: CharacterDef = { id: "c1", name: "Robot", scale: 1.4, accessories: [], look: { head: "#111111", torso: "#222222", arms: "#333333", legs: "#444444", hair: "none", hairColor: "#4a2f1b", hat: "none", face: "smile", shirt: "none", pants: "none", back: "none", neck: "none", acc: "none", body: "robot" } };
  const an: AnimDef = { id: "a1", name: "Machanie", duration: 2, loop: true, smooth: false, emote: true, priority: 1, speed: 2, weight: 0.5, mask: ["rightArm"], bite: 1, keyframes: [{ t: 0, pose: { joints: { rightArm: [0, 0, -90] }, y: 0 } }] };
  w.tools.push(tool);
  w.characters.push(ch);
  w.animations.push(an);
  const tree = worldToTree(w);
  const ti = tree.get("t1")!;
  assert.deepEqual([ti.get("Damage"), ti.get("Uses"), ti.get("Icon")], [33, 3, "⚔"]);
  assert.deepEqual(ti.get("Def"), {}, "nic nie zostaje w Def");
  assert.equal(tree.get("c1")!.get("TorsoColor"), "#222222");
  assert.equal(tree.get("a1")!.get("Duration"), 2);
  const back = canon(treeToWorld(tree));
  const orig = canon(w);
  assert.deepEqual(back.tools, orig.tools);
  assert.deepEqual(back.characters, orig.characters);
  assert.deepEqual(back.animations, orig.animations);
  // zmiana typowanego pola w Studiu trafia do gry
  tree.setProp("t1", "Damage", 77);
  assert.equal(treeToWorld(tree).tools[0].damage, 77);
});

test("stare zapisy narzędzi z polem Def nadal się wczytują", () => {
  const t = new InstanceTree();
  t.create("Tool", t.service("ServerStorage"), { props: { Name: "Stary", Def: { type: "ranged", damage: 21, color: "#00ff00", someFutureField: 1 } } });
  const tool = treeToWorld(t, { sanitize: false }).tools[0] as unknown as Record<string, unknown>;
  assert.equal(tool.type, "ranged");
  assert.equal(tool.damage, 21);
  assert.equal(tool.someFutureField, 1);
});

test("dźwięki: tylko z SoundService wchodzą do starego formatu, dźwięk w klocku to dźwięk przestrzenny Apexa (at/near/far)", () => {
  const t = new InstanceTree();
  const url = "https://example.com/a.mp3";
  t.create("Sound", t.service("SoundService"), { props: { Name: "Muzyka", SoundId: url, Playing: true } });
  const g = t.create("SoundGroup", t.service("SoundService"), { props: { Volume: 0.5 } });
  t.create("Sound", g, { props: { Name: "WGrupie", SoundId: url } });
  const part = t.create("Part", t.service("Workspace"));
  t.create("Sound", part, { props: { Name: "Przestrzenny", SoundId: url, RollOffMaxDistance: 30 } });
  const w = treeToWorld(t);
  assert.deepEqual(w.sounds?.map((s) => s.name).sort(), ["Muzyka", "Przestrzenny", "WGrupie"]);
  assert.ok(w.sounds?.find((s) => s.name === "Przestrzenny")?.at, "dźwięk w klocku to dźwięk przestrzenny (pole at)");
  assert.equal(w.sounds?.find((s) => s.name === "WGrupie")?.volume, 0.4, "głośność SoundGroup mnoży się z głośnością dźwięku");
  assert.ok(needsTreeExtension(t));
  const ext = { ...w, studio3: serializeTree(t) };
  const loaded = loadWorldTree(sanitizeWorld(ext));
  assert.equal(loaded.ofClass("Sound").length, 3);
  assert.equal(canMigrate(w), true);
});

test("Lighting: efekty i ustawienia nie psują zapisu i wracają z dodatku studio3", () => {
  const t = new InstanceTree();
  const lg = t.service("Lighting");
  t.setProp(lg, "ClockTime", 18);
  t.setProp(lg, "FogColor", "#112233");
  t.create("BloomEffect", lg, { props: { Intensity: 1.2 } });
  t.create("ColorCorrectionEffect", lg, { props: { Saturation: 0.3 } });
  const w = treeToWorld(t);
  assert.equal(w.atmosphere?.hour, 18);
  const loaded = loadWorldTree(sanitizeWorld({ ...w, studio3: serializeTree(t) }));
  assert.equal(loaded.service("Lighting").get("FogColor"), "#112233");
  assert.equal(loaded.ofClass("BloomEffect")[0].get("Intensity"), 1.2);
});
