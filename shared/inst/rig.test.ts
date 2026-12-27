// Rig Builder: budowa rigu z drzewa, odwzorowanie na NPC starego formatu, skrypt ruchu, odświeżanie po zmianie Postaci.
import assert from "node:assert/strict";
import { test } from "node:test";
import { BODIES } from "../rig.ts";
import { emptyWorld } from "../world.ts";
import { treeToWorld, worldToTree } from "./migrate.ts";
import { allRigs, applyTemplateToRig, bodyExtent, bodyLayout, createRig, findTemplate, humanoidOf, isRig, refreshRigsOf, rigBox, rigFeet, rigParts, rigScript, rigToNpcPart } from "./rig.ts";

const fresh = () => worldToTree(emptyWorld());

test("układ ciała: sześć części, stopy na zerze, wysokość ciała się zgadza dla każdego typu", () => {
  for (const b of BODIES) {
    const lay = bodyLayout(b.id, 1);
    assert.equal(lay.length, 6, b.id);
    const ext = bodyExtent(b.id, 1);
    assert.ok(Math.abs(ext[1] - b.height) < 0.51, `${b.id}: wysokość ${ext[1]} vs ${b.height}`);
    const low = Math.min(...lay.map((p) => p.center[1] - p.size[1] / 2));
    assert.ok(Math.abs(low) < 0.01, `${b.id}: stopy ${low}`);
  }
  const x2 = bodyExtent("classic", 2);
  assert.ok(Math.abs(x2[1] - 2 * bodyExtent("classic", 1)[1]) < 0.05);
});

test("createRig: Model z częściami, stawami i Humanoid, postawiony w punkcie, jeden krok cofania", () => {
  const tree = fresh();
  const { model, character } = createRig(tree, { name: "Strażnik", behavior: "patrol", health: 150, look: { torso: "#aa0000", body: "robot" } }, [10, 2, -5]);
  assert.ok(isRig(model));
  assert.equal(model.name, "Strażnik");
  assert.equal(character.className, "CharacterTemplate");
  assert.equal(character.str("Body"), "robot");
  const parts = rigParts(model);
  assert.equal(Object.keys(parts).length, 6);
  assert.equal(parts.Torso!.str("Color"), "#aa0000");
  assert.deepEqual(model.children.filter((c) => c.className === "RigJoint").map((j) => j.str("Joint")).sort(), ["head", "leftArm", "leftLeg", "rightArm", "rightLeg", "torso"]);
  const hum = humanoidOf(model)!;
  assert.equal(hum.num("Health"), 150);
  assert.equal(hum.str("Character"), character.id);
  const feet = rigFeet(model);
  assert.deepEqual([feet[0], feet[1], feet[2]], [10, 2, -5]);
  assert.equal(model.str("PrimaryPart"), parts.Torso!.id);
});

test("kolejny rig o tym samym wyglądzie używa tej samej Postaci", () => {
  const tree = fresh();
  const a = createRig(tree, { name: "Manekin", look: { body: "slim" } }, [0, 0, 0]);
  const b = createRig(tree, { name: "Manekin", look: { body: "slim" } }, [5, 0, 0]);
  assert.equal(a.character.id, b.character.id);
  assert.notEqual(a.model.name, b.model.name);
  assert.equal(tree.ofClass("CharacterTemplate").length, 1);
  assert.ok(findTemplate(tree, { body: "slim" }, 1));
  assert.equal(findTemplate(tree, { body: "chibi" }, 1), undefined);
});

test("rig w grze to jeden NPC z zdrowiem, postacią i animacją, a części ciała nie są klockami", () => {
  const tree = fresh();
  const idle = tree.create("AnimationClip", tree.service("ReplicatedStorage"), { props: { Name: "Stanie" } });
  const { model, character } = createRig(tree, { name: "Barman", behavior: "idle", health: 80, displayName: "Barman Bob", idleAnim: "" }, [4, 1, 6]);
  tree.setProp(humanoidOf(model)!, "IdleAnim", idle.id);
  const w = treeToWorld(tree);
  const base = emptyWorld().parts.length;
  assert.equal(w.parts.length, base + 1);
  const npc = w.parts.find((p) => p.kind === "npc")!;
  assert.equal(npc.kind, "npc");
  assert.equal(npc.name, "Barman");
  assert.equal(npc.characterId, character.id);
  assert.equal(npc.animId, idle.id);
  assert.equal(npc.npcHp, 80);
  assert.equal(npc.label, "Barman Bob");
  assert.ok(Math.abs(npc.x - 4) < 0.6 && Math.abs(npc.z - 6) < 0.6);
  // stopy NPC-a na punkcie postawienia: y środka = stopy + połowa wysokości
  assert.ok(Math.abs(npc.y - npc.sy / 2 - 1) < 0.05);
  assert.equal(w.characters.length, 1);
  assert.equal(w.animations.length, 1);
  assert.equal(w.scripts.length, 0);
  const box = rigBox(model)!;
  assert.equal(box.sy, npc.sy);
});

test("zdrowie 0 = nieśmiertelny NPC; zachowanie walk/patrol daje skrypt ruchu", () => {
  const tree = fresh();
  const { model } = createRig(tree, { name: "Patrol", behavior: "patrol", health: 0, walkSpeed: 6 }, [0, 0, 0]);
  const w = treeToWorld(tree);
  assert.equal(w.parts.find((p) => p.kind === "npc")!.npcHp, undefined);
  assert.equal(w.scripts.length, 1);
  assert.match(w.scripts[0].source, /npcStep\(NAZWA, c\[1\], c\[2\], SZYBKOSC/);
  assert.match(w.scripts[0].source, /local NAZWA = "Patrol"/);
  assert.match(w.scripts[0].source, /local SZYBKOSC = 6/);
  const hum = humanoidOf(model)!;
  tree.setProp(hum, "Behavior", "walk");
  assert.ok(rigScript(tree, model));
  tree.setProp(hum, "Behavior", "idle");
  assert.equal(rigScript(tree, model), undefined);
  tree.setProp(hum, "Behavior", "patrol");
  tree.setProp(hum, "Waypoints", [[1, 2], [3, 4]]);
  assert.match(rigScript(tree, model)!.source, /TRASA = \{ \{ 1, 2 \}, \{ 3, 4 \} \}/);
});

test("nazwa z cudzysłowem nie psuje skryptu Lua", () => {
  const tree = fresh();
  createRig(tree, { name: 'Pan "X"', behavior: "walk" }, [0, 0, 0]);
  const s = treeToWorld(tree).scripts[0];
  assert.match(s.source, /local NAZWA = "Pan \\"X\\""/);
});

test("zmiana Postaci przestawia rig (ciało, skala, kolory), stopy zostają w miejscu", () => {
  const tree = fresh();
  const { model, character } = createRig(tree, { name: "Zmiennik" }, [3, 0, 3]);
  const before = rigBox(model)!;
  tree.batch("test", () => tree.setProps(character, { Body: "chibi", Scale: 2, TorsoColor: "#00ff00" }));
  assert.equal(refreshRigsOf(tree, character), 1);
  const after = rigBox(model)!;
  assert.notEqual(after.sy, before.sy);
  assert.ok(Math.abs(after.sy - bodyExtent("chibi", 2)[1]) < 0.05);
  assert.ok(Math.abs(rigFeet(model)[1]) < 0.01);
  assert.equal(rigParts(model).Torso!.str("Color"), "#00ff00");
  const other = tree.create("CharacterTemplate", tree.service("ReplicatedStorage"), { props: { Name: "Inna", Body: "monster" } });
  applyTemplateToRig(tree, model, other);
  assert.equal(humanoidOf(model)!.str("Character"), other.id);
  assert.ok(Math.abs(rigBox(model)!.sy - bodyExtent("monster", 1)[1]) < 0.05);
});

test("cofnięcie wstawienia rigu usuwa wszystko naraz; zapis i wczytanie zachowują rig przez studio3", () => {
  const tree = fresh();
  const n0 = tree.size;
  // history jest w studiu; tu sprawdzamy, że to jedna operacja
  let batches = 0;
  const off = tree.onBatch(() => batches++);
  createRig(tree, { name: "A" }, [0, 0, 0]);
  off();
  assert.equal(batches, 1);
  assert.ok(tree.size > n0 + 8);
  assert.equal(allRigs(tree).length, 1);
  assert.ok(rigToNpcPart(tree, allRigs(tree)[0]));
});

test("rig w zagnieżdżonym Modelu i w Place nie gubi miejsca", () => {
  const tree = fresh();
  const place = tree.create("Place", tree.service("Places"), { props: { Name: "Drugie" } });
  const folder = tree.create("Model", place, { props: { Name: "Grupa" } });
  createRig(tree, { name: "W miejscu" }, [0, 0, 0], folder);
  const w = treeToWorld(tree);
  assert.equal(w.parts.length, emptyWorld().parts.length + 1);
  assert.equal(w.parts.find((p) => p.kind === "npc")!.place, place.id);
});

test("Postać z pliku (CharacterDef) trafia do drzewa i wraca w tej samej postaci", async () => {
  const { characterFromInst } = await import("./migrate/data.ts");
  const { createTemplateFromDef } = await import("./rig.ts");
  const tree = fresh();
  const def = {
    id: "x", name: "Z pliku", scale: 1.5,
    look: { head: "#111111", torso: "#222222", arms: "#333333", legs: "#444444", face: "smile", hair: "hair-short", hairColor: "#555555", hat: "none", shirt: "none", pants: "none", back: "none", neck: "none", acc: "none", body: "robot" },
    accessories: [{ id: "a1", joint: "head", shape: "box", color: "#ff0000", x: 0, y: 1, z: 0, sx: 1, sy: 1, sz: 1, rx: 0, ry: 0, rz: 0 }],
  } as never;
  const t = createTemplateFromDef(tree, def);
  const back = characterFromInst(t);
  assert.equal(back.scale, 1.5);
  assert.equal(back.look.body, "robot");
  assert.equal(back.look.hair, "hair-short");
  assert.equal(back.look.legs, "#444444");
  assert.equal(back.accessories.length, 1);
  assert.equal(back.name, "Z pliku");
});

test("animFromInst daje to samo, co zapis gry (klatki, ease, ustawienia)", async () => {
  const { animFromInst } = await import("./rig.ts");
  const tree = fresh();
  const rs = tree.service("ReplicatedStorage");
  const keys = [{ t: 0, pose: { joints: { head: [0, 0, 0] }, y: 0 }, ease: "in" }, { t: 1, pose: { joints: { head: [30, 0, 0] }, y: 0 } }];
  const clip = tree.create("AnimationClip", rs, { props: { Name: "Kiwanie", Duration: 1, Loop: true, Speed: 2, Priority: 3, Weight: 0.5, Mask: ["head"], Keyframes: keys } as never });
  const a = animFromInst(clip);
  const w = treeToWorld(tree).animations.find((x) => x.id === clip.id)!;
  assert.equal(a.keyframes[0].ease, "in");
  assert.deepEqual({ ...a, keyframes: undefined }, { ...w, keyframes: undefined });
  assert.deepEqual(w.keyframes[0].ease, "in");
});

test("zapis gry z rigiem: studio3 zachowuje cały rig, a stare pola mają NPC", async () => {
  const { worldWithTree } = await import("./index.ts");
  const { loadWorldTree } = await import("./migrate.ts");
  const tree = fresh();
  createRig(tree, { name: "Wart", behavior: "patrol", health: 70 }, [2, 0, 2]);
  const w = worldWithTree(tree) as { studio3?: unknown; parts: { kind: string }[] };
  assert.ok(w.studio3, "rig wymaga dodatku studio3");
  assert.equal(w.parts.filter((p) => p.kind === "npc").length, 1);
  const back = loadWorldTree(JSON.parse(JSON.stringify(w)));
  assert.equal(allRigs(back).length, 1);
  assert.equal(humanoidOf(allRigs(back)[0])!.num("Health"), 70);
  assert.equal(Object.keys(rigParts(allRigs(back)[0])).length, 6);
});

test("animacja z pliku (AnimDef) trafia do drzewa i do świata gry bez zmian", async () => {
  const { createClipFromDef } = await import("./rig.ts");
  const { sanitizeAnimation } = await import("../world.ts");
  const tree = fresh();
  const def = sanitizeAnimation({ id: "z", name: "Skok", duration: 1.5, loop: true, smooth: false, emote: true, speed: 1.5, priority: 3, weight: 0.8, mask: ["head", "torso"],
    keyframes: [{ t: 0, pose: { joints: { head: [0, 0, 0] }, y: 0 }, ease: "out" }, { t: 1, pose: { joints: { head: [20, 0, 0] }, y: 0.5 } }] });
  const clip = createClipFromDef(tree, def);
  const out = treeToWorld(tree).animations.find((a) => a.id === clip.id)!;
  assert.deepEqual({ ...out, id: "z" }, def);
});

test("import gracza Predatora: awatar -> Postać + rig w jednym kroku, brakujące pola domyślne, nieznane ciało = klasyczne", async () => {
  const { lookOfAvatar } = await import("./rig.ts");
  const look = lookOfAvatar({ head: "#111111", torso: "#222222", hair: "hair-short", body: "nieznane", hat: "" } as never);
  assert.equal(look.body, "classic");
  assert.equal(look.head, "#111111");
  assert.equal(look.hat, "none");
  assert.equal(look.face, "smile");
  const tree = fresh();
  let batches = 0;
  const off = tree.onBatch(() => batches++);
  const { model, character } = createRig(tree, { name: "Ala", look: lookOfAvatar({ head: "#111111", body: "robot", shirt: "shirt-x" } as never) }, [0, 0, 0]);
  off();
  assert.equal(batches, 1);
  assert.equal(character.str("Shirt"), "shirt-x");
  assert.equal(character.str("Body"), "robot");
  assert.equal(model.name, "Ala");
  assert.equal(lookOfAvatar(null).torso, "#0d69ac");
});
