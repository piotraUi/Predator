// Kolorowy Parkiet: gracz przechodzi rundy, stając na płytkach w kolorze z tablicy; kto spadnie, odpada.
import { guiEl, guiMsgText } from "../gui.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { COLORS, demoColorFloor, FLOOR_Y } from "../demos/colorFloor.ts";
import { run } from "./simHarness.ts";

function setup() {
  const data = demoColorFloor();
  const r = run(data);
  const gui = (name: string) => data.guis!.find((g) => g.name === name)!;
  const el = (g: string, e: string) => guiEl(gui(g), e)!;
  const last = (sid: string) => [...r.sent].reverse().find((m) => m.sid === sid && m.type === "gui")?.msg as { open: string[]; text: Record<string, string> } | undefined;
  const text = (sid: string, g: string, e: string) => guiMsgText(last(sid) as never, gui(g), e) ?? "";
  const isOpen = (sid: string, g: string) => !!last(sid)?.open.includes(gui(g).id);
  const click = (sid: string, g: string, e: string) => r.sim.handle(sid, "gui", { g: gui(g).id, e: el(g, e).id });
  const pos = new Map<string, { x: number; z: number }>();
  /** pozycja z ostatniego teleportu serwera */
  const syncTp = (sid: string) => {
    const tp = [...r.sent].reverse().find((m) => m.sid === sid && m.type === "tp")?.msg as { x: number; z: number } | undefined;
    if (tp) pos.set(sid, { x: tp.x, z: tp.z });
  };
  const tiles = () => data.parts.filter((p) => p.name.startsWith("Pole_"));
  /** kolor z tablicy (bez znaku zapytania niespodzianki) */
  const target = () => COLORS.find((c) => text("a", "Runda", "Kolor").includes(c.name) && !text("a", "Runda", "Kolor").endsWith("?"));
  /** gracze idą (15 studs/s) do najbliższej płytki w danym kolorze, albo stoją */
  const walk = (sids: string[], goal: (sid: string) => { x: number; z: number } | null, secs: number) => {
    for (let t = 0; t < secs * 20; t++) {
      for (const sid of sids) {
        const p = pos.get(sid)!;
        const g = goal(sid);
        if (g) {
          const d = Math.hypot(g.x - p.x, g.z - p.z);
          const s = Math.min(d, 0.75);
          if (d > 0.01) (p.x += ((g.x - p.x) / d) * s), (p.z += ((g.z - p.z) / d) * s);
        }
        r.sim.handle(sid, "m", { x: p.x, y: FLOOR_Y, z: p.z, ry: 0, a: "walk" });
      }
      r.advance(0.05);
    }
  };
  const nearest = (sid: string, hex: string, same = true) => {
    const p = pos.get(sid)!;
    let best: { x: number; z: number } | null = null, bd = Infinity;
    for (const t of tiles()) {
      if ((t.color === hex) !== same) continue;
      const d = Math.hypot(t.x - p.x, t.z - p.z);
      if (d < bd) (bd = d), (best = { x: t.x, z: t.z });
    }
    return best;
  };
  return { data, r, text, isOpen, click, syncTp, target, walk, nearest, pos, tiles };
}

test("kolorowy parkiet: gra startuje sama, płytki w złym kolorze znikają, przetrwane rundy dają punkty", () => {
  const env = setup();
  const { r, text, isOpen, syncTp, target, walk, nearest, tiles } = env;
  r.join("a");
  r.advance(0.5);
  assert.ok(isOpen("a", "Lobby"));
  r.advance(4);
  assert.match(text("a", "Lobby", "Status"), /Start za \d s/);
  r.advance(5);
  assert.ok(isOpen("a", "Runda") && !isOpen("a", "Lobby"), "runda trwa");
  syncTp("a");
  // 3 rundy: idziemy na płytkę w kolorze z tablicy (przy niespodziance czekamy na prawdziwy kolor)
  for (let round = 1; round <= 3; round++) {
    assert.match(text("a", "Runda", "Info"), new RegExp(`Runda ${round}`));
    let gone = false;
    for (let t = 0; t < 120 && !gone; t++) {
      const c = target();
      walk(["a"], () => (c ? nearest("a", c.hex) : null), 0.05);
      gone = tiles().some((p) => !p.collide);
    }
    // zniknęły dokładnie płytki w innych kolorach
    const c = target()!;
    assert.ok(tiles().every((p) => p.collide === (p.color === c.hex)), "znikają tylko złe kolory");
    for (let t = 0; t < 80 && tiles().some((p) => !p.collide); t++) walk(["a"], () => null, 0.05);
  }
  assert.ok(r.badges.includes("a:Pierwsza runda"));
  assert.ok(r.score("a") >= 3, `punkty ${r.score("a")}`);
  assert.ok(isOpen("a", "Runda"));
  // teraz stoimy na złej płytce i spadamy do galaretki
  const c = () => target();
  for (let t = 0; t < 120 && !tiles().some((p) => !p.collide); t++) walk(["a"], () => (c() ? nearest("a", c()!.hex, false) : null), 0.05);
  r.sim.handle("a", "m", { x: env.pos.get("a")!.x, y: FLOOR_Y - 10, z: env.pos.get("a")!.z, ry: 0, a: "fall" });
  r.advance(0.3);
  assert.ok(isOpen("a", "Koniec"));
  assert.match(text("a", "Koniec", "Wynik"), /Przetrwane rundy: 3/);
  r.done();
  assert.deepEqual(r.errors, []);
});

test("kolorowy parkiet: z dwoma graczami wygrywa ostatni na parkiecie, a pokonany wraca do poczekalni", () => {
  const env = setup();
  const { r, text, isOpen, syncTp, target, walk, nearest, tiles } = env;
  r.join("a");
  r.join("b");
  r.advance(9.5);
  syncTp("a");
  syncTp("b");
  assert.ok(isOpen("a", "Runda") && isOpen("b", "Runda"));
  // b stoi w miejscu na złej płytce i odpada, a idzie na dobrą
  for (let t = 0; t < 120 && !tiles().some((p) => !p.collide); t++) {
    const c = target();
    walk(["a", "b"], (sid) => (sid === "a" && c ? nearest("a", c.hex) : sid === "b" && c ? nearest("b", c.hex, false) : null), 0.05);
  }
  // b spada do galaretki
  r.sim.handle("b", "m", { x: env.pos.get("b")!.x, y: 4.2, z: env.pos.get("b")!.z, ry: 0, a: "fall" });
  r.sim.handle("b", "touch", env.data.parts.find((p) => p.name === "Galaretka")!.id);
  for (let t = 0; t < 80 && tiles().some((p) => !p.collide); t++) walk(["a"], () => null, 0.05);
  r.advance(0.2);
  assert.ok(isOpen("b", "Koniec"));
  assert.ok(isOpen("a", "Koniec"), "a wygrywa po rundzie");
  assert.match(text("a", "Koniec", "Tytul"), /WYGRANA/);
  assert.ok(r.badges.includes("a:Mistrz parkietu"));
  assert.ok(r.said.some((t) => t.includes("wygrywa Kolorowy Parkiet")));
  r.done();
  assert.deepEqual(r.errors, []);
});

test("kolorowy parkiet: samotnemu graczowi dołączają boty, biegają po płytkach, a drugi człowiek je wypiera", () => {
  const env = setup();
  const { r, text, isOpen, data } = env;
  const bots = () => data.parts.filter((p) => p.kind === "npc");
  const visible = () => bots().filter((p) => p.transparency < 0.5);
  r.join("a");
  r.advance(0.5);
  assert.equal(visible().length, 5, "boty czekają w poczekalni");
  r.advance(9);
  assert.ok(isOpen("a", "Runda"));
  assert.match(text("a", "Runda", "Info"), /Na parkiecie: 6/);
  // przez pierwsze 3 rundy boty nie popełniają błędów - po rundzie stoją na parkiecie
  const start = visible().map((p) => `${p.x.toFixed(1)},${p.z.toFixed(1)}`).join(";");
  r.advance(5);
  assert.notEqual(visible().map((p) => `${p.x.toFixed(1)},${p.z.toFixed(1)}`).join(";"), start, "boty się ruszają");
  r.join("b");
  r.advance(150);
  assert.equal(visible().length, 0, "przy dwóch ludziach botów nie ma");
  r.done();
  assert.deepEqual(r.errors, []);
});
