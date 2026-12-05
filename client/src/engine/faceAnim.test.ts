import assert from "node:assert/strict";
import { test } from "node:test";
import { CATALOG, FREE_ITEMS } from "../../../shared/catalog.ts";
import { demoTalkLevel, exprForAnim, FaceAnimator, faceAnimatorFor, isAnimFace, MOUTH_LEVELS, voiceLevel } from "./faceAnim.ts";

test("twarze animowane: w katalogu jako twarze, co najmniej 10, jedna darmowa", () => {
  const anim = CATALOG.filter((i) => i.animated);
  assert.ok(anim.length >= 10);
  for (const i of anim) {
    assert.equal(i.type, "face", i.id);
    assert.ok(i.id.length <= 20, i.id); // limit długości id twarzy w postaciach ze Studia
    assert.ok(isAnimFace(i.id));
  }
  assert.ok(anim.some((i) => FREE_ITEMS.includes(i.id)));
  assert.ok(!isAnimFace("smile") && !isAnimFace("none") && !isAnimFace(undefined));
  assert.equal(faceAnimatorFor("smile"), null);
  assert.ok(faceAnimatorFor("af-buddy"));
});

test("twarze animowane: emotki zmieniają minę", () => {
  assert.equal(exprForAnim("idle"), "neutral");
  assert.equal(exprForAnim("walk"), "neutral");
  assert.equal(exprForAnim("cheer"), "happy");
  assert.equal(exprForAnim("dance"), "happy");
  assert.equal(exprForAnim("zombie"), "zombie");
  assert.equal(exprForAnim("bow"), "calm");
  assert.equal(exprForAnim("wave"), "wink");
  assert.equal(exprForAnim("dead"), "ko");
});

test("twarze animowane: mruganie i spokojny start", () => {
  const a = new FaceAnimator({}, 42);
  // pierwsze ułamki sekundy (miniaturki) - spokojna twarz, bez przerysowań
  for (let i = 0; i < 4; i++) assert.equal(a.update(0.05, "idle", 0), false);
  assert.equal(a.state.blink, 0);
  let blinks = 0;
  let changes = 0;
  let prev: number = 0;
  for (let i = 0; i < 60 * 30; i++) {
    if (a.update(1 / 60, "idle", 0)) changes++;
    const b: number = a.state.blink; // (assert wyżej zawęża typ do 0)
    if (b === 2 && prev !== 2) blinks++;
    prev = b;
  }
  // w 30 sekund kilka mrugnięć, a klatek do narysowania tylko kilkadziesiąt (nie 1800)
  assert.ok(blinks >= 4 && blinks <= 16, `mrugnięcia: ${blinks}`);
  assert.ok(changes < 200, `zmiany: ${changes}`);
});

test("twarze animowane: usta za głosem, zamknięte w ciszy", () => {
  const a = new FaceAnimator({ glance: false }, 7);
  for (let i = 0; i < 10; i++) a.update(1 / 60, "idle", 1);
  assert.equal(a.state.mouth, MOUTH_LEVELS);
  for (let i = 0; i < 60; i++) a.update(1 / 60, "idle", 0);
  assert.equal(a.state.mouth, 0);
  // udawana mowa daje różne poziomy otwarcia i przerwy
  const seen = new Set<number>();
  for (let i = 0; i < 60 * 6; i++) {
    a.update(1 / 60, "idle", demoTalkLevel(i / 60));
    seen.add(a.state.mouth);
  }
  assert.ok(seen.has(0) && seen.size >= 4, [...seen].join(","));
  // emotka podczas mówienia: mina z emotki, usta dalej z głosu
  for (let i = 0; i < 10; i++) a.update(1 / 60, "cheer", 1);
  assert.equal(a.state.expr, "happy");
  assert.ok(a.state.mouth > 0);
});

test("twarze animowane: poziom głosu z próbek", () => {
  assert.equal(voiceLevel(new Uint8Array(128).fill(128)), 0);
  assert.equal(voiceLevel(new Uint8Array(128).fill(130)), 0); // szum
  const loud = new Uint8Array(128).map((_, i) => (i % 2 ? 250 : 6));
  assert.equal(voiceLevel(loud), 1);
});
