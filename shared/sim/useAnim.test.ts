// Własny ruch użycia przedmiotu (animacja z edytora przypisana do narzędzia): serwer wysyła go innym graczom razem z tym,
// ile jedzenia zostało, a zjedzony przedmiot zabiera dopiero po skończonym (własnym) ruchu.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { WorldData } from "../types.ts";
import { emptyWorld, sanitizeWorld } from "../world.ts";
import { clipToAnim } from "../toolAnim.ts";
import { DISHES, dishTool } from "../demos/mukbang.ts";
import { run } from "./simHarness.ts";

function world(): WorldData {
  const w = emptyWorld();
  const sushi = { ...dishTool(DISHES.find((d) => d.id === "sushi")!), starter: true, cooldown: 0.5 };
  const anim = { ...clipToAnim("sushi", "Moje sushi", "moje-sushi"), duration: 4 };
  w.tools = [{ ...sushi, useAnim: anim.id }, { ...sushi, id: "zwykle", name: "Zwykłe sushi" }];
  w.animations = [anim];
  return sanitizeWorld(w);
}

test("Własny ruch użycia: inni dostają id animacji i ile zostało; przedmiot znika po końcu własnego ruchu", () => {
  const w = world();
  const own = w.tools[0], plain = w.tools[1];
  assert.equal(own.useAnim, "moje-sushi");
  const r = run(w);
  r.join("a");
  r.join("b");
  r.advance(0.3);
  const acts = () => r.sent.filter((m) => m.type === "act").map((m) => m.msg as { sid: string; type: string; tool: string; anim?: string; left?: number });
  r.sim.handle("a", "use", { id: own.id, ry: 0 });
  const first = acts().at(-1)!;
  // starsza aplikacja gra gotowe sushi, nowa - własny ruch; obie widzą, ile kawałków zostało
  assert.deepEqual([first.sid, first.type, first.tool, first.anim, first.left], ["a", "sushi", own.id, "moje-sushi", 4]);
  r.sim.handle("a", "use", { id: plain.id, ry: 0 });
  const second = acts().at(-1)!;
  assert.equal(second.anim, undefined, "zwykłe sushi bez własnego ruchu");
  assert.equal(second.left, 4);
  // zjadamy do końca: ostatni kawałek - przedmiot zostaje w ręce przez cały własny ruch (4 s), potem znika
  for (let i = 0; i < 4; i++) {
    r.advance(0.7);
    r.sim.handle("a", "use", { id: own.id, ry: 0 });
  }
  assert.deepEqual(acts().filter((a) => a.tool === own.id).map((a) => a.left), [4, 3, 2, 1, 0]);
  // ekwipunek startowy jest w wiadomości wejścia - zmiana przychodzi jako "inv"
  const invs = () => r.sent.filter((m) => m.type === "inv" && (m.sid === "a" || m.sid === "*")).map((m) => m.msg as string[]);
  r.advance(3);
  assert.equal(invs().length, 0, "jeszcze je ostatni kawałek");
  r.advance(1.3);
  assert.ok(invs().length > 0 && !invs().at(-1)!.includes(own.id) && invs().at(-1)!.includes(plain.id), "zjedzone");
  r.done();
  assert.deepEqual(r.errors, []);
});
