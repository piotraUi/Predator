// Używanie narzędzi: od razu po wciśnięciu, powtarzanie przy trzymaniu i działanie w trakcie obracania kamery.
import assert from "node:assert/strict";
import { test } from "node:test";
import { toolHold } from "./toolHold.ts";

function setup() {
  const win = new EventTarget();
  (globalThis as { window?: unknown }).window = win;
  const canvas = Object.assign(new EventTarget(), { getBoundingClientRect: () => ({ left: 10, top: 20 }) }) as unknown as HTMLElement;
  let time = 1000;
  const uses: (number | undefined)[][] = [];
  const hold = toolHold(canvas, { holding: () => true, use: (x, y) => uses.push([x, y]), firstPerson: () => false }, () => time);
  const send = (type: string, props: Record<string, unknown>, target: EventTarget = canvas) =>
    target.dispatchEvent(Object.assign(new Event(type), { pointerId: 1, pointerType: "mouse", clientX: 110, clientY: 120, button: 0, buttons: 1, ...props }));
  const frames = (ms: number) => {
    for (let i = 0; i < ms / 50; i++) {
      time += 50;
      hold.tick();
    }
  };
  return { hold, uses, send, frames, win, canvas };
}

test("mysz: użycie przy wciśnięciu, powtarzanie do puszczenia", () => {
  const s = setup();
  s.send("pointerdown", {});
  assert.deepEqual(s.uses, [[100, 100]]);
  s.frames(600);
  assert.ok(s.uses.length >= 4, "trzymanie powtarza: " + s.uses.length);
  s.send("pointerup", { buttons: 0 });
  const n = s.uses.length;
  s.frames(600);
  assert.equal(s.uses.length, n);
});

test("mysz: lewy przycisk działa w trakcie obracania kamery prawym", () => {
  const s = setup();
  s.send("pointerdown", { button: 2, buttons: 2 });
  s.send("pointermove", { button: -1, buttons: 2 });
  assert.equal(s.uses.length, 0, "sam prawy nie używa");
  s.send("pointermove", { button: 0, buttons: 3 }); // lewy dociśnięty
  assert.equal(s.uses.length, 1);
  s.send("pointermove", { button: 0, buttons: 2 }); // lewy puszczony, prawy dalej
  s.frames(600);
  assert.equal(s.uses.length, 1);
});

test("dotyk: tapnięcie raz, trzymanie powtarza, przesuwanie palcem to kamera", () => {
  const s = setup();
  const touch = { pointerType: "touch" };
  s.send("pointerdown", touch);
  s.send("pointerup", touch);
  assert.equal(s.uses.length, 1);
  s.send("pointerdown", { ...touch, pointerId: 2 });
  s.send("pointermove", { ...touch, pointerId: 2, clientX: 200 });
  s.frames(800);
  s.send("pointerup", { ...touch, pointerId: 2, clientX: 200 });
  assert.equal(s.uses.length, 1, "obracanie kamery nie używa");
  s.send("pointerdown", { ...touch, pointerId: 3 });
  s.frames(800);
  assert.ok(s.uses.length >= 4);
  const n = s.uses.length;
  s.send("pointerup", { ...touch, pointerId: 3 });
  assert.equal(s.uses.length, n, "po trzymaniu puszczenie nie dodaje użycia");
});
