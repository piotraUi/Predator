import { test } from "node:test";
import assert from "node:assert/strict";
import { canUseCheats } from "./cheats.ts";
import { run } from "./sim/simHarness.ts";
import { DEFAULT_AVATAR } from "./catalog.ts";
import { baseplate, sanitizeWorld } from "./world.ts";

test("Cheaty: tylko konta GutoKid i ???, nikt inny", () => {
  for (const ok of ["GutoKid", "gutokid", " GUTOKID ", "???"]) assert.equal(canUseCheats(ok), true, ok);
  for (const bad of ["Gutokid2", "Predator", "Kiti_9", "", "??", "GutoKid_", undefined, null, 5]) assert.equal(canUseCheats(bad), false, String(bad));
});

test("Cheaty: konto z cheatami dostaje init.cheats i serwer nie cofa jego lotu, zwykły gracz jest cofany", () => {
  const r = run(sanitizeWorld({ parts: [baseplate()] }));
  r.sim.join("g", { userId: 1, username: "GutoKid", avatar: DEFAULT_AVATAR, isOwner: false, cheats: true });
  r.sim.join("n", { userId: 2, username: "Zwykly", avatar: DEFAULT_AVATAR, isOwner: false });
  const init = (sid: string) => r.sent.find((s) => s.sid === sid && s.type === "init")!.msg as { cheats?: boolean };
  assert.equal(init("g").cheats, true);
  assert.equal(init("n").cheats, undefined);
  r.advance(5);
  // daleki skok w jednym kroku: zwykły gracz dostaje "tp" (cofnięcie), konto z cheatami nie
  const far = { x: 150, y: 120, z: 150, ry: 0, a: "idle" };
  r.sim.handle("g", "m", far);
  r.sim.handle("n", "m", far);
  const tp = (sid: string) => r.sent.filter((s) => s.sid === sid && s.type === "tp").length;
  assert.equal(tp("g"), 0);
  assert.ok(tp("n") > 0);
  r.done();
});
