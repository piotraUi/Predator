// Kopalnia Iskier na serwerze: dwóch graczy widzi ten sam teren, kopanie jest sprawdzane
// (zasięg, tempo, ściany), rudy trafiają do plecaka, sprzedaż w bazie, ulepszenia, zapis i ranking.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Sim2D, type Init2D } from "./sim2d.ts";
import { demoKopalnia, KOPALNIA_NAME } from "../demos/kopalnia.ts";
import { parseGameFile } from "../gamefile.ts";
import { sanitizeWorld } from "../world.ts";
import type { BlockGrid } from "../blockGrid.ts";
import type { MinerNet } from "./miningSim.ts";
import type { PlayerData } from "./playerData.ts";

function setup(store = new Map<number, PlayerData>()) {
  const sent: { sid: string; type: string; msg: unknown }[] = [];
  const data = sanitizeWorld(demoKopalnia());
  const sim = new Sim2D(
    data,
    {
      send: (sid, type, msg) => sent.push({ sid, type, msg }),
      broadcast: (type, msg) => sent.push({ sid: "*", type, msg }),
      storage: { load: (id) => store.get(id) ?? {}, save: (id, d) => void store.set(id, structuredClone(d)) },
    },
    { id: 1, name: KOPALNIA_NAME, ownerName: "Predator" },
  );
  const join = (sid: string, userId: number, name: string) => sim.join(sid, { userId, username: name, avatar: {} as never, isOwner: false });
  const msgs = (sid: string, type: string) => sent.filter((m) => (m.sid === sid || m.sid === "*") && m.type === type).map((m) => m.msg);
  const last = <T>(sid: string, type: string) => msgs(sid, type).at(-1) as T;
  const grid = () => (sim as unknown as { levels: Map<string, { grid: BlockGrid }> }).levels.get("kop-level-1")!.grid;
  /** postać 16x24: lewy górny róg sprite'a */
  const move = (sid: string, x: number, y: number) => sim.handle(sid, "m", { x, y, anim: "Stoi", flip: false });
  return { sim, sent, join, msgs, last, grid, move, store };
}

/** najwyższy blok w kolumnie (wiersz) */
const topRow = (g: BlockGrid, c: number) => {
  for (let r = 0; r < g.rows; r++) if (g.at(c, r)) return r;
  return g.rows;
};

test("kopalnia: dwóch graczy dostaje ten sam teren, kopanie widzą obaj, ruda trafia do plecaka", () => {
  const t = setup();
  t.join("a", 1, "Ania");
  t.join("b", 2, "Bartek");
  const init = t.last<Init2D>("a", "init2d");
  assert.ok(init.sync.grid, "stan terenu w wejściu do gry");
  assert.ok(init.world.mining && init.world.levels[0].grid && init.world.levels[0].jetpack);
  // start nad bazą, stopy na płycie (y = 0)
  assert.equal(init.sync.y + 24, 0);
  const g = t.grid();
  // poza płytą bazy: kolumna 200, stajemy na powierzchni
  const c = 200, r = topRow(g, c);
  const x = c * 8 - 4, y = r * 8 - 24;
  t.move("a", x, y);
  // pod stopami węgiel (wytrzymałość 1.5 - wiertło niszczy go w środku uderzenia)
  for (let dc = -1; dc <= 1; dc++) for (let dr = 0; dr <= 1; dr++) {
    const i = g.index(c + dc, r + dr);
    g.mat[i] = 10;
    g.hp[i] = g.fullHp(10);
  }
  t.sim.handle("a", "dig", { t: 0, x: c * 8 + 4, y: r * 8 + 40 });
  t.sim.tick();
  const gdA = t.last<{ c: number[]; f: { k: string }[] }>("a", "gd");
  assert.ok(gdA && gdA.c.length >= 2, "zmiany terenu");
  assert.deepEqual(t.last("b", "gd"), gdA, "drugi gracz dostaje te same zmiany");
  assert.equal(gdA.f[0].k, "drill");
  const st = t.last<MinerNet>("a", "kst");
  assert.ok(st.cargoN > 0, "węgiel w plecaku: " + st.cargoN);
  assert.ok(st.got?.some(([m]) => m === 10));
  // nowy gracz widzi wykopaną dziurę
  t.join("c", 3, "Celina");
  const initC = t.last<Init2D>("c", "init2d");
  assert.ok(initC.sync.grid!.runs.length >= 2);
});

test("kopalnia: serwer pilnuje zasięgu, tempa narzędzia, ścian i posiadanych narzędzi", () => {
  const t = setup();
  t.join("a", 1, "Ania");
  const g = t.grid();
  const c = 200, r = topRow(g, c);
  // wysoko w powietrzu: ziemia za daleko dla wiertła
  t.move("a", c * 8 - 4, r * 8 - 300);
  t.sim.handle("a", "dig", { t: 0, x: c * 8, y: r * 8 + 50 });
  t.sim.tick();
  const gd = t.last<{ c: number[]; f: { k: string }[] }>("a", "gd");
  assert.deepEqual(gd.c, []);
  assert.equal(gd.f[0].k, "miss");
  // na ziemi: 50 próśb naraz, ale tempo narzędzia pozwala tylko na kilka
  t.move("a", c * 8 - 4, r * 8 - 24);
  for (let i = 0; i < 50; i++) t.sim.handle("a", "dig", { t: 0, x: c * 8, y: r * 8 + 50 });
  t.sim.tick();
  const burst = t.last<{ f: unknown[] }>("a", "gd");
  assert.ok(burst.f.length <= 4, "kopnięć: " + burst.f.length);
  // narzędzie, którego gracz nie ma (miotacz żaru), nic nie robi
  const before = t.msgs("a", "gd").length;
  t.sim.handle("a", "dig", { t: 2, x: c * 8, y: r * 8 + 50 });
  t.sim.handle("a", "dig", { t: 99, x: "zło", y: null });
  t.sim.tick();
  assert.equal(t.msgs("a", "gd").length, before);
  // wejście w skałę = serwer cofa (przechodzenie przez ściany)
  const deep = topRow(g, 150) + 40;
  t.move("a", 150 * 8, deep * 8);
  const cmd = t.last<{ teleport?: { x: number; y: number } }>("a", "cmd");
  assert.ok(cmd.teleport, "cofnięty");
  assert.equal(cmd.teleport!.y, r * 8 - 24);
});

test("kopalnia: bomba wybucha po chwili i robi dużą dziurę", async () => {
  const t = setup();
  t.join("a", 1, "Ania");
  const g = t.grid();
  const c = 220, r = topRow(g, c);
  t.move("a", c * 8 - 4, r * 8 - 24);
  const st0 = t.last<MinerNet>("a", "kst") ?? (t.sim.tick(), t.last<MinerNet>("a", "kst"));
  assert.equal(st0.bombs, 3);
  // bomba jest zablokowana na starcie (trzeba ją kupić) - dajemy pieniądze i kupujemy w bazie
  t.sim.mining!.addMoney("a", 10_000);
  t.move("a", 1244 + 8, -24);
  t.sim.tick();
  t.sim.handle("a", "kbuy", { k: "tool", id: "bomba" });
  assert.ok(t.sim.mining!.debug("a")!.tools.includes("bomba"));
  t.move("a", c * 8 - 4, r * 8 - 24);
  t.sim.handle("a", "dig", { t: 1, x: c * 8, y: r * 8 + 30 });
  t.sim.tick();
  assert.equal(t.sim.mining!.debug("a")!.bombs, 2);
  assert.equal(t.last<{ f: { k: string }[] }>("a", "gd").f[0].k, "bomb");
  await new Promise((res) => setTimeout(res, 1500));
  t.sim.tick();
  const boom = t.last<{ c: number[]; f: { k: string }[] }>("a", "gd");
  assert.equal(boom.f[0].k, "boom");
  assert.ok(boom.c.filter((_, i) => i % 2 === 1 && boom.c[i] === 0).length > 30, "dużo zniszczonych bloków");
});

test("kopalnia: sprzedaż w bazie, ulepszenia tylko w bazie, zapis postępu i ranking", () => {
  const store = new Map<number, PlayerData>();
  const t = setup(store);
  t.join("a", 1, "Ania");
  t.join("b", 2, "Bartek");
  const g = t.grid();
  const c = 210, r = topRow(g, c);
  t.move("a", c * 8 - 4, r * 8 - 24);
  for (let dc = -2; dc <= 2; dc++) for (let dr = 0; dr <= 2; dr++) {
    const i = g.index(c + dc, r + dr);
    g.mat[i] = 14; // złoto
    g.hp[i] = 1;
  }
  t.sim.handle("a", "dig", { t: 0, x: c * 8 + 4, y: r * 8 + 40 });
  t.sim.tick();
  const cargo = t.sim.mining!.debug("a")!.cargoN;
  assert.ok(cargo >= 3, "złoto w plecaku: " + cargo);
  // zakup poza bazą - odmowa
  t.sim.mining!.addMoney("a", 1000);
  t.sim.handle("a", "kbuy", { k: "up", id: "power" });
  assert.equal(t.sim.mining!.debug("a")!.up.power, 0);
  // baza: sprzedaż sama, potem ulepszenie
  t.move("a", 1244 + 8, -24);
  t.sim.tick();
  const st = t.last<MinerNet>("a", "kst");
  assert.equal(st.cargoN, 0);
  assert.equal(st.sold?.total, cargo * 80);
  assert.equal(st.money, 1000 + cargo * 80);
  assert.ok(st.inShop);
  t.sim.handle("a", "kbuy", { k: "up", id: "power" });
  t.sim.handle("a", "kbuy", { k: "up", id: "nie-ma" });
  t.sim.handle("a", "kbuy", { k: "bomb", n: 500 });
  const d = t.sim.mining!.debug("a")!;
  assert.equal(d.up.power, 1);
  assert.equal(d.money, 1000 + cargo * 80 - 60 - 15 * 10);
  assert.equal(d.bombs, 13);
  // ranking dla wszystkich na serwerze
  const top = t.last<[string, number, number][]>("b", "ktop");
  assert.equal(top[0][0], "Ania");
  assert.equal(top[0][1], cargo * 80);
  // wyjście i powrót: pieniądze, ulepszenia i bomby zostają
  t.sim.leave("a");
  assert.ok(store.get(1)?.kopalnia);
  const t2 = setup(store);
  t2.join("a", 1, "Ania");
  const d2 = t2.sim.mining!.debug("a")!;
  assert.equal(d2.money, d.money);
  assert.equal(d2.up.power, 1);
  assert.equal(d2.bombs, 13);
  assert.equal(t2.last<[string, number, number][]>("a", "ktop")[0][0], "Ania", "ranking zapisany w grze");
});

test("kopalnia: plik games/Kopalnia Iskier.pgame jest aktualny (npm run kopalnia) i przechodzi sprawdzanie", () => {
  const file = [path.resolve("games", KOPALNIA_NAME + ".pgame"), path.resolve("..", "games", KOPALNIA_NAME + ".pgame")].find((f) => fs.existsSync(f));
  assert.ok(file, "brak pliku .pgame");
  const parsed = parseGameFile(fs.readFileSync(file, "utf8"));
  assert.equal(parsed.name, KOPALNIA_NAME);
  assert.deepEqual(parsed.data, sanitizeWorld(demoKopalnia()), "plik .pgame różni się od shared/demos/kopalnia.ts - uruchom npm run kopalnia");
  const w = parsed.data.world2d!;
  assert.equal(w.mining?.tools.length, 4);
  assert.ok(w.levels[0].grid && w.levels[0].jetpack);
  assert.ok(w.objects.some((o) => o.role === "shop") && w.objects.some((o) => o.role === "spawn"));
});
