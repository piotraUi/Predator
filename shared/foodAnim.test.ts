// Jedzenie po swojemu: ruchy jedzenia jako dane (sięganie do ust / talerza), własny ruch użycia z edytora animacji,
// znikanie kęsów (gryz, nabranie z talerza, kilka porcji), punkty przedmiotu dla animatora i sprawdzanie danych przez serwer.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ACTION_CLIPS, animToClip, clipFace, clipReaches, clipToAnim, FOOD_ANIMS, heldItem, isActionAnim, MAX_USE_TIME, partLook, sampleClip, shrinkPart,
  TOOL_ANIMS, toolActionTime, toolClip, useClipOf,
} from "./toolAnim.ts";
import { sanitizeAnimation, sanitizeTool, sanitizeWorld, emptyWorld } from "./world.ts";
import { samplePose } from "./anim.ts";
import type { ActionAnim, AnimDef, ToolPart } from "./types.ts";

test("14 ruchów jedzenia: w Studio do wyboru, każdy sięga do ust, ma chwilę gryza i minę", () => {
  assert.equal(FOOD_ANIMS.length, 14);
  for (const id of FOOD_ANIMS) {
    const clip = ACTION_CLIPS[id];
    assert.ok(TOOL_ANIMS.some((a) => a.id === id), id + " w Studio");
    assert.ok(isActionAnim(id));
    assert.ok(clipReaches(clip), id + ": sięga do ust");
    assert.ok(clip.bite! > 0.2 && clip.bite! < 0.9, id + " gryz");
    assert.ok(clip.time >= 1.5 && clip.time <= 3, id + " czas");
    // w chwili gryza kęs jest w ustach (waga 1), na początku i końcu ruch niczego nie dosięga
    const at = (q: number, ch: string) => sampleClip(clip, q).find((x) => x.ch === ch)?.v ?? 0;
    assert.ok(at(clip.bite!, "mouth") > 0.99, id + ": przy gryzie w ustach");
    assert.equal(at(0, "mouth") + at(1, "mouth") + at(0, "pick") + at(1, "pick"), 0, id);
    assert.ok(clipFace(clip, clip.bite! + 0.15) !== null, id + ": mina przy jedzeniu");
    if (clip.take !== undefined) assert.ok(at(clip.take, "pick") > 0.99 && clip.take < clip.bite!, id + ": nabranie z talerza przed gryzem");
  }
  // stare ruchy bez sięgania (stare narzędzia działają jak dawniej)
  for (const id of ["swing", "shoot", "use", "drink", "eat"] as ActionAnim[]) assert.ok(!clipReaches(ACTION_CLIPS[id]), id);
});

test("Sushi: pałeczki do deski (nabranie), do sosu sojowego, do ust - po kolei", () => {
  const clip = ACTION_CLIPS.sushi;
  const at = (q: number, ch: string) => sampleClip(clip, q).find((x) => x.ch === ch)?.v ?? 0;
  assert.ok(at(0.26, "pick") > 0.99 && Math.abs(at(0.26, "pick.x")) < 0.05, "deska");
  assert.ok(at(0.46, "pick") > 0.99 && at(0.46, "pick.x") < -0.5, "sos sojowy obok deski");
  assert.ok(at(0.7, "mouth") > 0.99 && at(0.7, "pick") < 0.01, "usta");
  assert.ok(clip.take! < 0.46 && 0.46 < clip.bite!, "kawałek z deski, potem sos, potem gryz");
});

test("Własny ruch z edytora animacji: klatki -> ruch użycia (stawy, przedmioty, sięganie, gryz) i z powrotem", () => {
  const a: AnimDef = {
    id: "jem", name: "Jem", duration: 2, loop: false, smooth: true, emote: false, bite: 1.2,
    keyframes: [
      { t: 0, pose: { joints: { rightArm: [90, 0, 0] } } },
      { t: 1, pose: { joints: { rightArm: [20, -30, 0], torso: [-10, 0, 0] }, bend: { rightArm: 110 }, item: [10, -90, 0], itemL: [0, 0, 20], reach: { mouth: 1, mouthAt: [0, -0.2, -0.3] }, face: "wow" } },
      { t: 2, pose: { joints: { rightArm: [90, 0, 0] } } },
    ],
  };
  const clip = animToClip(a);
  assert.equal(clip.time, 2);
  assert.equal(clip.bite, 0.6);
  const at = (q: number, ch: string) => sampleClip(clip, q).find((x) => x.ch === ch);
  const deg = (q: number, ch: string) => (at(q, ch)!.v * 180) / Math.PI;
  assert.ok(Math.abs(deg(0.5, "ra.x") - 20) < 1e-6 && Math.abs(deg(0.5, "ra.bend") - 110) < 1e-6);
  assert.ok(Math.abs(deg(0.5, "tool.y") + 90) < 1e-6 && Math.abs(deg(0.5, "ltool.z") - 20) < 1e-6);
  assert.ok(Math.abs(at(0.5, "mouth")!.v - 1) < 1e-9 && Math.abs(at(0.5, "mouth.y")!.v + 0.2) < 1e-9);
  // tułów w ruchu użycia zgina się w pasie (dodaje się do ruchu bazowego)
  assert.ok(at(0.5, "upper.x")!.add && Math.abs(deg(0.5, "upper.x") + 10) < 1e-6);
  // lewa ręka bez klatek zostaje z ruchu bazowego (talerz trzyma animator)
  assert.ok(!at(0.5, "la.x"));
  assert.equal(clipFace(clip, 0.55), "wow");
  // tempo skraca ruch, ale nie dłużej niż MAX_USE_TIME
  assert.equal(animToClip({ ...a, speed: 2 }).time, 1);
  assert.equal(animToClip({ ...a, duration: 60 }).time, MAX_USE_TIME);
  // ta sama animacja = ten sam ruch (bez liczenia od nowa przy każdym gryzie)
  assert.equal(useClipOf(a), useClipOf(a));

  // gotowy ruch jako punkt wyjścia w edytorze: po zamianie z powrotem wygląda tak samo
  for (const id of FOOD_ANIMS) {
    const back = animToClip(clipToAnim(id, "x", "x"));
    const orig = ACTION_CLIPS[id];
    assert.ok(Math.abs(back.time - orig.time) < 1e-9 && Math.abs(back.bite! - orig.bite!) < 0.01, id);
    // w chwilach klatek (tam edytor ma klatki) poza jest ta sama; między nimi edytor ma jedną krzywą (płynnie) zamiast kilku
    const keyQs = [...new Set(orig.tracks.flatMap((t) => t.keys.map((k) => k[0])))];
    for (const q of keyQs) {
      for (const ch of ["ra.x", "ra.y", "ra.bend", "mouth", "pick", "mouth.y", "head.x"]) {
        const o = sampleClip(orig, q).find((x) => x.ch === ch);
        const b = sampleClip(back, q).find((x) => x.ch === ch);
        if (!o) continue;
        // klatki edytora są w chwilach kluczowych - między nimi krzywa może się minimalnie różnić
        // kanał z samymi zerami nie trafia do klatek edytora (brak = 0)
        assert.ok(Math.abs(o.v - (b?.v ?? 0)) < 0.01, `${id} q=${q} ${ch}: ${o.v} vs ${b?.v}`);
      }
    }
  }
});

test("Narzędzie z własnym ruchem: gra go zamiast gotowego, czas z animacji; brak animacji = gotowy ruch", () => {
  const a = { ...clipToAnim("burger", "Mój burger", "mb1"), duration: 3 };
  const tool = { type: "custom" as const, anim: "eat" as const, useAnim: "mb1" };
  const u = toolClip(tool, [a]);
  assert.equal(u.custom, "mb1");
  assert.equal(u.type, "eat", "starsza aplikacja gra zwykłe jedzenie");
  assert.equal(toolActionTime(tool, [a]), 3);
  const none = toolClip(tool, []);
  assert.equal(none.custom, null);
  assert.equal(none.clip, ACTION_CLIPS.eat);
  assert.equal(toolActionTime(tool, []), ACTION_CLIPS.eat.time);
  assert.equal(toolActionTime({ type: "melee", anim: "none" }, []), 0);
});

test("Kęsy: znikają w chwili gryza (z talerza - przy nabraniu), maleją, kilka porcji, części tylko w ruchu", () => {
  const piece: ToolPart = { shape: "box", x: 0, y: 0, z: 0, sx: 1, sy: 1, sz: 1, color: "#fff", hand: "left", bite: 2 };
  const burger: ToolPart = { shape: "box", x: 0, y: 0.3, z: 0, sx: 1, sy: 1, sz: 1, color: "#fff", shrink: true };
  const onSticks: ToolPart = { shape: "box", x: 0, y: 0, z: -1, sx: 0.2, sy: 0.2, sz: 0.2, color: "#fff", during: [0.3, 0.7] };
  const S = (left: number | null, q: number | null) => ({ left, uses: 5, q, bite: 0.7, take: 0.32 });
  // nie wiadomo ile zostało (inny gracz dopiero dołączył) - cały przedmiot
  assert.deepEqual(partLook(piece, S(null, null)), { show: true, k: 1 });
  assert.ok(partLook(piece, S(4, null)).show, "zjedzony 1 kawałek, drugi jeszcze jest");
  assert.ok(!partLook(piece, S(3, null)).show, "drugi kawałek zjedzony");
  // w trakcie ruchu: serwer już odjął użycie, ale kawałek znika z deski dopiero przy nabraniu pałeczkami
  assert.ok(partLook(piece, S(3, 0.2)).show && !partLook(piece, S(3, 0.4)).show);
  // burger maleje przy gryzie, ostatni gryz = najmniejszy
  assert.equal(partLook(burger, S(5, null)).k, 1);
  assert.ok(partLook(burger, S(4, 0.5)).k === 1 && partLook(burger, S(4, 0.8)).k < 1);
  assert.ok(partLook(burger, S(0, null)).k < partLook(burger, S(1, null)).k);
  // dwie porcje (dwie cole): widać tę, którą się je
  assert.equal(partLook(burger, S(10, null)).k, 1);
  assert.equal(partLook(burger, S(9, null)).k, partLook(burger, S(4, null)).k);
  // kawałek na pałeczkach: tylko między nabraniem a gryzem
  assert.ok(!partLook(onSticks, S(4, null)).show && !partLook(onSticks, S(4, 0.2)).show && partLook(onSticks, S(4, 0.5)).show && !partLook(onSticks, S(4, 0.8)).show);
  // maleje w stronę ust (punkt gryzienia zostaje w ustach), talerz w stronę dłoni
  const held = heldItem([burger, piece], [0, 0.8, 0]);
  const sh = shrinkPart(burger, 0.5, held);
  assert.deepEqual(sh.size, [0.5, 0.5, 0.5]);
  assert.ok(Math.abs(sh.pos[1] - 0.55) < 1e-9);
});

test("Punkty przedmiotu: gryz, nabieranie z talerza w lewej dłoni (środek góry), chwyt lewą dłonią (lewy bok)", () => {
  const parts: ToolPart[] = [
    { shape: "box", x: 0, y: 0.3, z: 0, sx: 0.8, sy: 0.6, sz: 0.8, color: "#fff" },
    { shape: "box", x: -0.2, y: 0.05, z: -0.25, sx: 1, sy: 0.1, sz: 0.5, color: "#fff", hand: "left" },
    { shape: "box", x: 0, y: 0, z: -2, sx: 0.1, sy: 0.1, sz: 0.1, color: "#fff", during: [0, 1] },
  ];
  const h = heldItem(parts, [0, 0.5, 0.3]);
  const near = (x: number[] | null, y: number[]) => assert.ok(x && x.every((v, i) => Math.abs(v - y[i]) < 1e-9), JSON.stringify(x));
  near(h.bite, [0, 0.5, 0.3]);
  near(h.pick, [-0.2, 0.1, -0.25]);
  near(h.base, [-0.2, 0, -0.25]);
  near(h.support, [0.4, 0.3, 0]);
  assert.equal(heldItem([parts[0]], [0, 0, 0]).pick, null, "bez talerza w lewej dłoni");
});

test("Serwer: części jedzenia i własny ruch użycia sprawdzone (granice, zła animacja odpada)", () => {
  const t = sanitizeTool({
    name: "Sushi", type: "custom", useAnim: "abc",
    parts: [
      { shape: "box", x: 0, y: 0, z: 0, sx: 1, sy: 1, sz: 1, color: "#ffffff", hand: "left", bite: 3.4, shrink: true, during: [0.2, 0.9] },
      { shape: "box", x: 0, y: 0, z: 0, sx: 1, sy: 1, sz: 1, color: "#ffffff", hand: "right", bite: -2, shrink: "tak", during: [0.9, 0.2] },
      { shape: "box", x: 0, y: 0, z: 0, sx: 1, sy: 1, sz: 1, color: "#ffffff", bite: 1e9, during: [-5, 50, 3] },
    ],
  });
  assert.equal(t.useAnim, "abc");
  const [a, b, c] = t.parts!;
  assert.deepEqual([a.hand, a.bite, a.shrink, a.during], ["left", 3, true, [0.2, 0.9]]);
  assert.deepEqual([b.hand, b.bite, b.shrink, b.during], [undefined, undefined, undefined, undefined]);
  assert.equal(c.bite, 999);
  assert.equal(c.during, undefined);
  assert.equal(sanitizeTool({ useAnim: "../../zle id" }).useAnim, undefined);
  // animacja ruchu użycia: obroty przedmiotów, sięganie 0-1, przesunięcia w granicach, gryz w czasie animacji
  const anim = sanitizeAnimation({
    id: "abc", duration: 2, bite: 9,
    keyframes: [{ t: 0.5, pose: { joints: {}, item: [10, 400, -20], itemL: "zle", reach: { mouth: 7, pick: -1, hold: 0.333, mouthAt: [0, -9, 0.5], pickAt: [1] } } }],
  });
  const p = anim.keyframes[0].pose;
  assert.deepEqual(p.item, [10, 360, -20]);
  assert.equal(p.itemL, undefined);
  assert.deepEqual(p.reach, { mouth: 1, pick: 0, hold: 0.33, mouthAt: [0, -3, 0.5] });
  assert.equal(anim.bite, 2);
  // samplePose przenosi nowe pola (podgląd w edytorze = to samo co w grze)
  assert.deepEqual(samplePose(anim, 0.5).reach?.mouthAt, [0, -3, 0.5]);
  // własny ruch wskazujący nieistniejącą animację - zostaje gotowy ruch
  const w = emptyWorld();
  w.tools = [t, { ...t, id: "drugi", useAnim: "nie-ma" }];
  w.animations = [anim];
  const clean = sanitizeWorld(w);
  assert.equal(clean.tools[0].useAnim, "abc");
  assert.equal(clean.tools[1].useAnim, undefined);
});
