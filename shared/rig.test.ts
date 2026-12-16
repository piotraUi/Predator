// Ciało z danych (shared/rig.ts), zapis łokci / kolan i miny w animacjach, sprawdzanie przedmiotów graczy
// (akcesoria z klocków i z .obj, animacje) i emotki-animacje graczy w symulacji gry.
import assert from "node:assert/strict";
import { test } from "node:test";
import { BODIES, bodyOf, CLASSIC_BODY, clampBend, DEFAULT_BODY, isBodyId, segmentOffset, segmentSize } from "./rig.ts";
import { sanitizeAnimation, sanitizeLook } from "./world.ts";
import { clonePose, samplePose } from "./anim.ts";
import { DEFAULT_AVATAR } from "./catalog.ts";
import { parseObj } from "./import/obj.ts";
import { encodeMesh } from "./meshes.ts";
import { isUgcAnimId, parseUgcItemId, UGC_ACC_LIMITS, validateUgcAccessory, validateUgcAnim } from "./ugcItem.ts";
import { run } from "./sim/simHarness.ts";
import type { AnimDef, WorldData } from "./types.ts";

test("ciało nr 1 (klasyczne) ma wymiary dawnej postaci, a nieznane / brak = klasyczne", () => {
  assert.equal(DEFAULT_BODY, "classic");
  assert.equal(BODIES[0], CLASSIC_BODY);
  assert.equal(bodyOf(DEFAULT_AVATAR), CLASSIC_BODY);
  assert.equal(bodyOf({ body: "nie-ma-takiego" }), CLASSIC_BODY);
  assert.equal(bodyOf(null), CLASSIC_BODY);
  assert.ok(isBodyId("classic") && !isBodyId("__proto__") && !isBodyId(5));
  const B = CLASSIC_BODY;
  assert.deepEqual([B.head, B.torso, B.limbs.la.size, B.limbs.ll.size], [[1.2, 1.2, 1.2], [2, 2, 1], [1, 2, 1], [1, 2, 1]]);
  assert.deepEqual([B.limbs.la.root, B.limbs.ra.root, B.limbs.ll.root, B.limbs.rl.root], [[1.5, 4, 0], [-1.5, 4, 0], [0.5, 2, 0], [-0.5, 2, 0]]);
  // segmenty: po połowie kończyny, środki 0.5 nad i pod środkiem całej kończyny
  assert.deepEqual(segmentSize(B.limbs.la, "upper"), [1, 1, 1]);
  assert.equal(segmentOffset(B.limbs.la, "upper"), 0.5);
  assert.equal(segmentOffset(B.limbs.la, "lower"), -0.5);
  // łokieć / kolano nie zgina się w drugą stronę ani nie robi pełnego obrotu
  assert.equal(clampBend(-3), -0.15);
  assert.equal(clampBend(9), 2.6);
  assert.equal(clampBend(Number.NaN), 0);
});

test("zapis postaci: zwykłe ciało nie dopisuje pola (stare zapisy bez zmian), nieznane znika", () => {
  const look = sanitizeLook({ ...DEFAULT_AVATAR });
  assert.ok(!("body" in look));
  assert.ok(!("body" in sanitizeLook({ ...DEFAULT_AVATAR, body: "classic" })));
  assert.ok(!("body" in sanitizeLook({ ...DEFAULT_AVATAR, body: "smok" })));
  // przedmioty graczy przechodzą przez zapis postaci (mieszczą się w limicie długości)
  assert.equal(sanitizeLook({ ...DEFAULT_AVATAR, hat: "ugc-hat-123456789" }).hat, "ugc-hat-123456789");
});

test("animacje: łokcie, kolana i mina zapisują się i interpolują; stare animacje bez nich zostają takie same", () => {
  const raw: Partial<AnimDef> = {
    name: "Test",
    duration: 2,
    loop: false,
    smooth: false,
    emote: true,
    keyframes: [
      { t: 0, pose: { joints: { leftArm: [10, 0, 0] }, y: 0, bend: { leftArm: 0, rightLeg: 20 }, face: "wow" } },
      { t: 1, pose: { joints: { leftArm: [30, 0, 0] }, y: 0, bend: { leftArm: 100 }, face: "happy" } },
      // śmieci: nieznany staw, liczba spoza zakresu, nieznana mina
      { t: 2, pose: { joints: {}, y: 0, bend: { leftArm: 9999, nos: 5 } as never, face: "zła" as never } },
    ],
  };
  const a = sanitizeAnimation(raw);
  assert.deepEqual(a.keyframes[0].pose.bend, { leftArm: 0, rightLeg: 20 });
  assert.equal(a.keyframes[0].pose.face, "wow");
  assert.deepEqual(a.keyframes[2].pose.bend, { leftArm: 150 });
  assert.equal(a.keyframes[2].pose.face, undefined);
  const mid = samplePose(a, 0.5);
  assert.equal(mid.bend!.leftArm, 50);
  assert.equal(mid.bend!.rightLeg, 10);
  assert.equal(mid.face, "wow", "mina zmienia się skokowo (z klatki, od której liczymy)");
  assert.equal(samplePose(a, 1).face, "happy");
  // stara animacja (bez zgięć): ani pola, ani zmian po zapisie
  const old = sanitizeAnimation({ name: "Stara", duration: 1, keyframes: [{ t: 0, pose: { joints: { head: [5, 0, 0] }, y: 0 } }] });
  assert.ok(!("bend" in old.keyframes[0].pose) && !("face" in old.keyframes[0].pose));
  assert.ok(!("bend" in clonePose(old.keyframes[0].pose)));
});

const box = (o: Record<string, unknown> = {}) => ({ shape: "box", color: "#ff0000", p: [0, 0.8, 0], s: [1, 0.4, 1], r: [0, 0, 0], ...o });

test("akcesoria graczy: dobre przechodzą, liczby i rozmiary sprawdzane jak na serwerze", () => {
  const good = validateUgcAccessory({ v: 1, parts: [box(), box({ shape: "sphere", neon: true, r: [370, -10, 0] })] });
  assert.ok(good.ok);
  if (good.ok) {
    assert.equal(good.data.parts[1].neon, true);
    assert.deepEqual(good.data.parts[1].r, [10, 350, 0], "kąty sprowadzone do 0-360");
  }
  const err = (v: unknown) => (validateUgcAccessory(v) as { error: string }).error;
  assert.match(err(null), /Brak/);
  assert.match(err({ v: 1, parts: [] }), /puste/);
  assert.match(err({ v: 1, parts: [box({ p: [0, Infinity, 0] })] }), /liczby/);
  assert.match(err({ v: 1, parts: [box({ p: [0, "1", 0] })] }), /liczby/);
  assert.match(err({ v: 1, parts: [box({ color: "red" })] }), /kolor/);
  assert.match(err({ v: 1, parts: [box({ s: [0.001, 1, 1] })] }), /wymiary/);
  assert.match(err({ v: 1, parts: [box({ p: [3.9, 0, 0] })] }), /za daleko/);
  assert.match(err({ v: 1, parts: Array.from({ length: UGC_ACC_LIMITS.parts + 1 }, () => box()) }), /klocków/);
  // model z Blendera (.obj + .mtl)
  const obj = parseObj("v 0 0 0\nv 1 0 0\nv 0 1 0\nv 0 0 1\nusemtl A\nf 1 3 2\nf 1 2 4\nusemtl B\nf 1 4 3\nf 2 3 4\n", "newmtl A\nKd 1 0 0\nnewmtl B\nKd 0 0 1\n");
  const withMesh = validateUgcAccessory({ v: 1, parts: [], mesh: { m: obj.mesh, p: [0, 0.6, 0], s: obj.size, r: [0, 0, 0], color: "#123456" } });
  assert.ok(withMesh.ok);
  if (withMesh.ok) assert.equal(withMesh.data.mesh!.m.c!.length, 2);
  assert.match(err({ v: 1, parts: [], mesh: { m: { p: "%%%", t: "AAAA" }, p: [0, 0, 0], s: [1, 1, 1], r: [0, 0, 0] } }), /siatka/);
  // kolory nie pasują do liczby ścian
  assert.match(err({ v: 1, parts: [], mesh: { m: { ...obj.mesh, c: [["#ff0000", 99]] }, p: [0, 0, 0], s: [1, 1, 1], r: [0, 0, 0] } }), /kolory/);
  // za dużo trójkątów
  const pts: [number, number, number][] = [[0, 0, 0], [0.1, 0, 0], [0, 0.1, 0]];
  const many = encodeMesh(pts, Array.from({ length: (UGC_ACC_LIMITS.meshTris + 1) * 3 }, (_, i) => i % 3));
  assert.match(err({ v: 1, parts: [], mesh: { m: many, p: [0, 0, 0], s: [1, 1, 1], r: [0, 0, 0] } }), /za dużo ścian/);
});

test("animacje graczy: przycinanie do limitów sklepu, id i numery przedmiotów", () => {
  const v = validateUgcAnim({ name: "X", duration: 1, keyframes: [{ t: 0, pose: { joints: {}, y: -8 } }, { t: 1, pose: { joints: {}, y: 2 } }] });
  assert.ok(v.ok);
  if (v.ok) {
    assert.equal(v.data.keyframes[0].pose.y, -3);
    assert.equal(v.data.emote, true);
  }
  assert.deepEqual(parseUgcItemId("ugc-anim-7"), { kind: "anim", id: 7 });
  assert.equal(parseUgcItemId("ugc-anim-0"), null);
  assert.equal(parseUgcItemId("ugc-shirt-3"), null, "ubrania mają własne numery (shared/ugcCloth.ts)");
  assert.ok(isUgcAnimId("ugc-anim-12") && !isUgcAnimId("ugc-hat-12") && !isUgcAnimId(undefined));
});

test("symulacja: animację gracza ze sklepu włącza tylko ten, kto ją ma; inni widzą ją przez panim", () => {
  const data = { parts: [], scripts: [], tools: [], characters: [], animations: [], spawn: { x: 0, y: 3, z: 0 } } as unknown as WorldData;
  const r = run(data);
  r.sim.join("a", { userId: 1, username: "Ala", avatar: DEFAULT_AVATAR, isOwner: false, emotes: ["ugc-anim-5"] });
  r.sim.join("b", { userId: 2, username: "Bob", avatar: DEFAULT_AVATAR, isOwner: false, emotes: [] });
  r.sim.handle("a", "anim", "ugc-anim-5");
  r.sim.handle("b", "anim", "ugc-anim-5");
  r.sim.handle("b", "anim", "ugc-anim-6");
  const panim = r.sent.filter((s) => s.type === "panim").map((s) => s.msg as { sid: string; anim: string | null });
  assert.deepEqual(panim, [{ sid: "a", anim: "ugc-anim-5" }]);
  // animacja "climb" (wspinanie) przechodzi jak inne ruchy postaci
  r.sim.handle("a", "m", { x: 0, y: 3, z: 0, ry: 0, a: "climb" });
  r.done();
});
