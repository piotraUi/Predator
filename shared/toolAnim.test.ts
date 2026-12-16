// Ruchy narzędzi jako dane: wybór ruchu, ciągłość (start i koniec w pozie trzymania), czasy.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ACTION_CLIPS, ACTION_TIME, isActionAnim, sampleAction, sampleKeys, TOOL_ANIMS, toolAction } from "./toolAnim.ts";
import type { ActionAnim } from "./types.ts";

test("Który ruch gra narzędzie: według rodzaju (jak dawniej) albo wybrany w Studio", () => {
  assert.equal(toolAction({ type: "melee" }), "swing");
  assert.equal(toolAction({ type: "ranged" }), "shoot");
  assert.equal(toolAction({ type: "heal" }), "use");
  assert.equal(toolAction({ type: "boost" }), "use");
  assert.equal(toolAction({ type: "custom" }), "swing");
  assert.equal(toolAction({ type: "custom", anim: "drink" }), "drink");
  assert.equal(toolAction({ type: "heal", anim: "eat" }), "eat");
  assert.equal(toolAction({ type: "melee", anim: "auto" }), "swing");
  assert.equal(toolAction({ type: "melee", anim: "none" }), null);
  for (const a of TOOL_ANIMS) if (a.id !== "auto" && a.id !== "none") assert.ok(isActionAnim(a.id), a.id);
  assert.ok(!isActionAnim("toString") && !isActionAnim(null) && !isActionAnim("taniec"));
});

test("Klatki: krzywe, zakres i kolejność czasu", () => {
  assert.equal(sampleKeys([[0, 0], [1, 10, "linear"]], 0.5), 5);
  assert.equal(sampleKeys([[0, 0], [1, 10]], 0.5), 5);
  assert.equal(sampleKeys([[0.2, 3], [1, 10]], 0), 3);
  assert.equal(sampleKeys([[0, 3], [0.5, 10]], 1), 10);
  for (const [name, clip] of Object.entries(ACTION_CLIPS)) {
    assert.ok(clip.time > 0 && clip.time <= 3, name);
    assert.equal(ACTION_TIME[name as ActionAnim], clip.time);
    for (const tr of clip.tracks) {
      for (let i = 1; i < tr.keys.length; i++) assert.ok(tr.keys[i][0] > tr.keys[i - 1][0], `${name} ${tr.ch}: czasy rosną`);
      for (const k of tr.keys) assert.ok(k[0] >= 0 && k[0] <= 1 && Number.isFinite(k[1]), `${name} ${tr.ch}`);
    }
  }
});

test("Każdy ruch zaczyna się i kończy w pozie trzymania narzędzia (bez skoku na początku i końcu)", () => {
  const HOLD = Math.PI / 2;
  // poza trzymania: prawa ręka przed sobą, narzędzie prosto; dodatki (oddech) = 0
  const rest = (ch: string, add: boolean) => (add ? 0 : ch === "ra.x" ? HOLD : ch === "la.z" ? null : 0);
  for (const type of Object.keys(ACTION_CLIPS) as ActionAnim[]) {
    for (const q of [0, 1]) {
      for (const { ch, add, v } of sampleAction(type, q)) {
        const want = rest(ch, add);
        if (want === null) continue; // lewa ręka: lekko odchylona jak w spoczynku
        // obrót przedmiotu w dłoni: pełne obroty (nawijanie makaronu) to ta sama poza
        const d = ch.startsWith("tool.") ? Math.abs(Math.atan2(Math.sin(v - want), Math.cos(v - want))) : Math.abs(v - want);
        assert.ok(d < 1e-6, `${type} q=${q} ${ch} = ${v}`);
      }
    }
  }
});

test("Picie przechyla puszkę do ust, a głowa odchyla się do tyłu; jedzenie pochyla głowę do gryzienia", () => {
  const at = (type: ActionAnim, q: number, ch: string) => sampleAction(type, q).find((x) => x.ch === ch)!.v * (180 / Math.PI);
  assert.ok(at("drink", 0.5, "tool.x") > 60);
  assert.ok(at("drink", 0.5, "head.x") > 15);
  // ręka uniesiona do ust i zgięta w łokciu (dawniej sam bark: ra.x > 100)
  assert.ok(at("drink", 0.5, "ra.x") > 60 && at("drink", 0.5, "ra.bend") > 30, "ręka przy ustach zgięta w łokciu");
  assert.ok(at("eat", 0.32, "ra.bend") > at("eat", 0.42, "ra.bend"), "przy gryzie łokieć zgina się mocniej");
  assert.ok(at("eat", 0.32, "head.x") < -8, "gryz: głowa do przodu");
  assert.ok(at("eat", 0.42, "head.x") > at("eat", 0.32, "head.x"), "między gryzami głowa wraca");
});
