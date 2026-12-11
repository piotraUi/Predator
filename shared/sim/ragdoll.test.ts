import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyWorld } from "../world.ts";
import { run } from "./simHarness.ts";

test("ragdoll: inni gracze go widzą, a „dead” nadal ustawia tylko serwer", () => {
  const r = run(emptyWorld());
  r.join("a");
  r.join("b");
  const send = (a: string) => {
    r.sim.handle("a", "m", { x: 0, y: 3, z: 0, ry: 0, a });
    r.sent.length = 0;
    r.advance(0.2);
    const snap = r.sent.filter((m) => m.type === "s").at(-1)!.msg as unknown[][];
    return snap.find((s) => s[0] === "a")![5];
  };
  assert.equal(send("ragdoll"), "ragdoll");
  // pozę liczy serwer i wysyła ją wszystkim
  const poses = () => r.sent.filter((m) => m.type === "rag").map((m) => (m.msg as [string, number[]][])[0]);
  r.sent.length = 0;
  r.advance(2);
  const [sid, pose] = poses().at(-1)!;
  assert.equal(sid, "a");
  assert.equal(pose.length, 42);
  assert.ok(pose[1] < 2.5, `tułów leży na ziemi, y=${pose[1]}`);
  send("idle");
  r.sent.length = 0;
  r.advance(0.2);
  assert.equal(poses().length, 0);
  assert.equal(send("dead"), "idle");
  r.done();
});
