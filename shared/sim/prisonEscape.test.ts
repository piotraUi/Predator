// Ucieczka z Więzienia: cała ucieczka od celi do wolności, tylko na podstawie wskazówek z gry
// (gracz czyta plan dnia i kreski, kod z kartki, zasady kabli), plus zapis postępu i zagadki kabli.
import assert from "node:assert/strict";
import { test } from "node:test";
import { filterChat } from "../chatFilter.ts";
import type { GuiNode } from "../guiTree.ts";
import { MAX_SCRIPT_LEN } from "../world.ts";
import { clueText, demoPrisonEscape, FANS, mazeXZ, OX, SEARCHLIGHTS, wireSolutions, WIRE_PUZZLES } from "../demos/prisonEscape.ts";
import { run } from "./simHarness.ts";

type GuiMsg = { open: string[]; text: Record<string, string>; props?: Record<string, Record<string, unknown>> };

test("ucieczka: skrypt mieści się w limicie, a napisy przechodzą przez filtr bez zmian", () => {
  const w = demoPrisonEscape();
  for (const s of w.scripts) assert.ok(s.source.length <= MAX_SCRIPT_LEN, `${s.name}: ${s.source.length}`);
  for (const g of w.guis!) for (const n of g.tree ?? []) if (typeof n.props.Text === "string") assert.equal(filterChat(n.props.Text), n.props.Text, `${g.name}/${n.name}`);
  for (const p of w.parts) if (p.label) assert.equal(filterChat(p.label), p.label);
});

test("ucieczka: każda zagadka z kablami ma dokładnie jedno rozwiązanie", () => {
  assert.ok(WIRE_PUZZLES.length >= 8);
  for (const p of WIRE_PUZZLES) {
    const sol = wireSolutions(p.clues);
    assert.equal(sol.length, 1, p.clues.map(clueText).join(" | "));
    assert.deepEqual(sol[0], p.perm);
    assert.ok(p.clues.length <= 6);
  }
});

function setup() {
  const data = demoPrisonEscape();
  const r = run(data);
  const players = (r.sim as unknown as { players: Map<string, { x: number; y: number; z: number }> }).players;
  // zapis w pamięci (jak baza na serwerze), żeby sprawdzić wyjście i powrót do gry
  const saved = new Map<number, unknown>();
  (r.sim as unknown as { dataStore: { storage: unknown } }).dataStore.storage = {
    load: (id: number) => saved.get(id),
    save: (id: number, d: unknown) => void saved.set(id, d),
  };
  const gui = (name: string) => data.guis!.find((g) => g.name === name)!;
  const node = (g: string, n: string): GuiNode => {
    const found = gui(g).tree!.find((x) => x.name === n);
    assert.ok(found, `brak elementu ${g}/${n}`);
    return found;
  };
  const last = (sid: string) => [...r.sent].reverse().find((m) => m.sid === sid && m.type === "gui")?.msg as GuiMsg | undefined;
  const prop = (sid: string, g: string, n: string, key: string) => {
    const nd = node(g, n);
    const v = last(sid)?.props?.[gui(g).id + "/" + nd.id]?.[key];
    return v !== undefined ? v : nd.props[key];
  };
  const text = (sid: string, g: string, n: string) => String(prop(sid, g, n, "Text") ?? "");
  const isOpen = (sid: string, g: string) => !!last(sid)?.open.includes(gui(g).id);
  const clickGui = (sid: string, g: string, n: string) => {
    r.sim.handle(sid, "gui", { g: gui(g).id, e: node(g, n).id });
    r.advance(0.1);
  };
  const tps = (sid: string) => r.sent.filter((m) => m.sid === sid && m.type === "tp").length;
  /** idzie po prostej 15 kratek/s; false = po drodze gra przeniosła gracza (złapany / zdmuchnięty) */
  const walk = (sid: string, x: number, z: number) => {
    const p = players.get(sid)!;
    const at = { x: p.x, z: p.z };
    const before = tps(sid);
    for (let i = 0; i < 4000; i++) {
      const d = Math.hypot(x - at.x, z - at.z);
      if (d < 0.01) break;
      const st = Math.min(d, 0.75);
      at.x += ((x - at.x) / d) * st;
      at.z += ((z - at.z) / d) * st;
      r.sim.handle(sid, "m", { x: at.x, y: 0, z: at.z, ry: 0, a: "walk" });
      r.advance(0.05);
      if (tps(sid) !== before) return false;
    }
    return true;
  };
  const click = (sid: string, name: string) => {
    const part = data.parts.find((q) => q.name === name)!;
    r.sim.handle(sid, "click", part.id);
    r.advance(0.3);
  };
  const part = (name: string) => data.parts.find((q) => q.name === name)!;
  const typeCode = (sid: string, code: string) => {
    for (const ch of code) clickGui(sid, "Klawiatura", "K" + ch);
    clickGui(sid, "Klawiatura", "KOK");
  };
  const digitFromNote = (sid: string) => Number(/cyfra: (\d)/.exec(text(sid, "Notatka", "NotatkaTekst"))![1]);
  const stage = (sid: string) => Number(/ETAP (\d)/.exec(text(sid, "Hud", "EtapNazwa"))![1]);
  return { data, r, players, gui, text, isOpen, clickGui, walk, click, part, typeCode, digitFromNote, stage, tps };
}

test("ucieczka: cała droga z celi na wolność, tylko ze wskazówek w grze", () => {
  const h = setup();
  const { r } = h;
  const sid = "a";
  r.join(sid);
  r.advance(0.5);
  assert.ok(h.isOpen(sid, "Start"));
  h.clickGui(sid, "Start", "Nowa");
  r.advance(0.5);
  assert.ok(!h.isOpen(sid, "Start"));
  assert.equal(h.stage(sid), 1);
  const gate: number[] = [];

  // ---------- etap 1: cela
  h.walk(sid, 1, -6);
  h.click(sid, "Plan dnia");
  assert.ok(h.isOpen(sid, "Notatka"));
  const order = [...h.text(sid, "Notatka", "NotatkaTekst").matchAll(/\d\.\s+(☀|☾|★)/g)].map((m) => m[1]);
  assert.equal(order.length, 3);
  h.clickGui(sid, "Notatka", "NotatkaZamknij");
  h.walk(sid, 6, -1);
  h.click(sid, "Kreski na ścianie");
  const counts: Record<string, number> = {};
  for (const line of h.text(sid, "Notatka", "NotatkaTekst").split("\n")) {
    const m = /^(☀|☾|★)\s+([| ]+)$/.exec(line.trim());
    if (m) counts[m[1]] = [...m[2]].filter((c) => c === "|").length;
  }
  assert.equal(Object.keys(counts).length, 3, h.text(sid, "Notatka", "NotatkaTekst"));
  h.clickGui(sid, "Notatka", "NotatkaZamknij");
  // kratki bez łyżki nie da się odkręcić
  h.walk(sid, -6, 5);
  h.click(sid, "Kratka wentylacyjna");
  assert.ok(!h.isOpen(sid, "Kratka"));
  h.walk(sid, 5, -4);
  h.click(sid, "Szafka");
  assert.ok(h.isOpen(sid, "Klawiatura"));
  const code = order.map((s) => counts[s]).join("");
  h.typeCode(sid, code === "999" ? "111" : "999");
  assert.match(h.text(sid, "Klawiatura", "KlawInfo"), /Zły kod/);
  h.typeCode(sid, code);
  assert.ok(!h.isOpen(sid, "Klawiatura"), "szafka otwarta");
  gate.push(h.digitFromNote(sid));
  r.advance(1.1);
  assert.match(h.text(sid, "Hud", "Kieszen"), /Łyżka/);
  h.clickGui(sid, "Notatka", "NotatkaZamknij");
  h.walk(sid, -6, 5);
  h.click(sid, "Kratka wentylacyjna");
  assert.ok(h.isOpen(sid, "Kratka"));
  for (let i = 1; i <= 4; i++) for (let k = 0; k < 3; k++) h.clickGui(sid, "Kratka", "Sruba" + i);
  r.advance(0.6);
  assert.equal(h.stage(sid), 2);
  assert.ok(r.badges.includes("a:Pierwszy krok"));

  // ---------- zapis: wyjście i powrót do gry
  r.sim.leave(sid);
  r.advance(0.5);
  r.join(sid);
  r.advance(0.5);
  assert.ok(h.isOpen(sid, "Start"));
  assert.match(h.text(sid, "Start", "Kontynuuj"), /ETAP 2/);
  h.clickGui(sid, "Start", "Kontynuuj");
  r.advance(0.5);
  assert.equal(h.stage(sid), 2);
  assert.equal(h.text(sid, "Hud", "Kod1"), String(gate[0]), "cyfra z etapu 1 zapamiętana");

  // ---------- etap 2: szyb wentylacyjny
  const fanAt = (rr: number, c: number) => FANS.findIndex((f) => f.r === rr && f.c === c);
  const goCells = (cells: [number, number][]) => {
    for (const [rr, c] of cells) {
      const fi = fanAt(rr, c);
      const { x, z } = mazeXZ(rr, c);
      if (fi >= 0) {
        // czekamy, aż lampka zrobi się zielona (świeżo), potem przebiegamy przez pole wiatraka
        const lamp = h.part("Lampka_" + (fi + 1));
        let prev = lamp.color;
        for (let t = 0; t < 200; t++) {
          r.advance(0.05);
          if (lamp.color === "#22ff66" && prev !== "#22ff66") break;
          prev = lamp.color;
        }
      }
      assert.ok(h.walk(sid, x, z), `zdmuchnięty przy polu ${rr},${c}`);
    }
  };
  // wejście w działający wiatrak = powrót na początek szybu
  goCells([[1, 2], [1, 3], [2, 3], [3, 3]]);
  const lamp1 = h.part("Lampka_" + (fanAt(3, 4) + 1));
  for (let t = 0; t < 200 && lamp1.color !== "#ff2d2d"; t++) r.advance(0.05);
  const fan1 = mazeXZ(3, 4);
  assert.equal(h.walk(sid, fan1.x, fan1.z), false, "wiatrak zdmuchuje");
  r.advance(0.3);
  assert.equal(h.players.get(sid)!.x, mazeXZ(1, 1).x);
  assert.equal(h.stage(sid), 2);
  r.advance(1.6);
  goCells([[1, 2], [1, 3], [2, 3], [3, 3], [3, 4], [3, 5], [2, 5], [1, 5], [1, 6], [1, 7], [2, 7], [3, 7]]);
  h.click(sid, "Śrubokręt");
  gate.push(h.digitFromNote(sid));
  h.clickGui(sid, "Notatka", "NotatkaZamknij");
  goCells([[4, 7], [5, 7], [5, 6], [5, 5], [6, 5], [7, 5], [7, 4], [7, 3], [7, 2], [7, 1]]);
  h.click(sid, "Kratka wyjściowa");
  for (let i = 1; i <= 4; i++) for (let k = 0; k < 3; k++) h.clickGui(sid, "Kratka", "Sruba" + i);
  r.advance(0.6);
  assert.equal(h.stage(sid), 3);

  // ---------- etap 3: pralnia ze strażnikami
  const L = OX.pralnia;
  const guard = (name: string) => {
    const g = h.part(name);
    const x0 = g.x;
    r.advance(0.4);
    return { x: g.x, dir: Math.sign(g.x - x0) };
  };
  const waitFor = (ok: () => boolean) => {
    for (let t = 0; t < 400; t++) if (ok()) return;
    assert.fail("strażnicy nie dali szansy");
  };
  // wejście prosto przed latarkę strażnika = złapany, powrót na start pralni
  r.advance(1.6);
  waitFor(() => {
    const g1 = guard("Strażnik_1");
    return g1.dir > 0 && g1.x < L - 8;
  });
  const tpBefore = h.tps(sid);
  // stajemy na drodze strażnika, kilka kroków przed nim (on idzie, gdy my idziemy)
  h.walk(sid, Math.min(h.part("Strażnik_1").x + 20, L + 16), 0);
  r.advance(1);
  assert.equal(h.tps(sid), tpBefore + 1, "strażnik widzi gracza");
  assert.match(h.text(sid, "Plansza", "PlanszaNr"), /ZŁAPANY/);
  assert.equal(h.players.get(sid)!.z, 20);
  r.advance(1.6);
  let done = false;
  for (let attempt = 0; attempt < 6 && !done; attempt++) {
    if (!h.walk(sid, L - 26, 16)) continue;
    waitFor(() => {
      const g1 = guard("Strażnik_1"), g2 = guard("Strażnik_2");
      return g1.dir > 0 && g1.x < L - 10 && g2.dir > 0 && g2.x < L;
    });
    if (!h.walk(sid, L - 26, -20)) continue;
    h.click(sid, "Karta dostępu");
    if (!h.isOpen(sid, "Notatka")) continue;
    const d3 = h.digitFromNote(sid);
    h.clickGui(sid, "Notatka", "NotatkaZamknij");
    if (!h.walk(sid, L - 26, 16)) continue;
    if (!h.walk(sid, L + 26, 16)) continue;
    waitFor(() => {
      const g1 = guard("Strażnik_1"), g2 = guard("Strażnik_2");
      return g1.dir < 0 && g1.x > L + 10 && g2.dir < 0 && g2.x > L;
    });
    if (!h.walk(sid, L + 24, -20)) continue;
    h.click(sid, "Czytnik");
    r.advance(0.6);
    if (h.stage(sid) === 4) {
      gate.push(d3);
      done = true;
    }
  }
  assert.ok(done, "przejście przez pralnię");

  // ---------- etap 4: rozdzielnia
  const R = OX.rozdzielnia;
  h.walk(sid, R, -8);
  h.click(sid, "Skrzynka z kablami");
  assert.ok(!h.isOpen(sid, "Kable"), "po ciemku nie widać skrzynki");
  h.walk(sid, R - 12, 8);
  h.click(sid, "Włącznik światła");
  h.walk(sid, R, -8);
  h.click(sid, "Skrzynka z kablami");
  assert.ok(h.isOpen(sid, "Kable"));
  const rules = h.text(sid, "Kable", "KableZasady");
  const puzzle = WIRE_PUZZLES.find((p) => p.clues.every((c) => rules.includes(clueText(c))) && rules.split("\n").filter((l) => /^\d\./.test(l)).length === p.clues.length)!;
  assert.ok(puzzle, rules);
  const [sol] = wireSolutions(puzzle.clues);
  sol.forEach((n, i) => {
    for (let k = 0; k < n; k++) h.clickGui(sid, "Kable", "Kabel" + (i + 1));
  });
  h.clickGui(sid, "Kable", "Polacz");
  assert.ok(!h.isOpen(sid, "Kable"), h.text(sid, "Kable", "KableInfo"));
  gate.push(h.digitFromNote(sid));
  assert.ok(r.badges.includes("a:Elektryk"));
  h.clickGui(sid, "Notatka", "NotatkaZamknij");
  h.walk(sid, R + 10, -8);
  h.click(sid, "Dźwignia alarmu");
  r.advance(0.5);
  assert.equal(h.stage(sid), 5);
  assert.equal([1, 2, 3, 4].map((i) => h.text(sid, "Hud", "Kod" + i)).join(""), gate.join(""), "kod bramy w panelu");

  // ---------- etap 5: dziedziniec z reflektorami
  const D = OX.dziedziniec;
  let escaped = false;
  for (let attempt = 0; attempt < 6 && !escaped; attempt++) {
    if (!h.walk(sid, D - 22, 34)) continue;
    let ok = true;
    for (const s of SEARCHLIGHTS) {
      // czekamy, aż reflektor zawróci przy przeciwnej (wschodniej) ścianie, i biegniemy po zachodniej stronie
      const spot = h.part(s.nazwa);
      let prevX = spot.x, prevDir = 0;
      for (let t = 0; t < 400; t++) {
        r.advance(0.1);
        const dir = Math.sign(spot.x - prevX);
        if (prevDir > 0 && dir < 0 && spot.x > D + 15) break;
        if (dir !== 0) prevDir = dir;
        prevX = spot.x;
      }
      if (!h.walk(sid, D - 22, s.z - 10)) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    escaped = true;
  }
  assert.ok(escaped, "przejście przez dziedziniec");
  h.walk(sid, D + 4, -46);
  h.click(sid, "Panel bramy");
  assert.ok(h.isOpen(sid, "Klawiatura"));
  h.typeCode(sid, gate.join(""));
  assert.ok(!h.isOpen(sid, "Klawiatura"), h.text(sid, "Klawiatura", "KlawInfo"));
  h.walk(sid, D, -60);
  r.advance(0.5);
  assert.ok(h.isOpen(sid, "Wolnosc"), "ekran wolności");
  assert.ok(r.badges.includes("a:Wolność!"));
  assert.match(h.text(sid, "Wolnosc", "WynikRanking"), /Gracz_a/);
  assert.ok(r.said.some((s) => s.includes("uciekł(a)")));
  // jeszcze raz od początku
  h.clickGui(sid, "Wolnosc", "Znowu");
  r.advance(0.5);
  assert.equal(h.stage(sid), 1);
  assert.equal(h.text(sid, "Hud", "Kod1"), "?");
  r.done();
  assert.deepEqual(r.errors, []);
});

test("ucieczka: podpowiedzi co 15 s (trzecia zdradza cyfrę), menu zatrzymuje czas", () => {
  const h = setup();
  const { r } = h;
  r.join("b");
  r.advance(0.3);
  h.clickGui("b", "Start", "Nowa");
  h.clickGui("b", "Hud", "BtnPodpowiedz");
  assert.ok(h.isOpen("b", "Notatka"));
  assert.match(h.text("b", "Notatka", "NotatkaTytul"), /Podpowiedź 1\/3/);
  h.clickGui("b", "Notatka", "NotatkaZamknij");
  h.clickGui("b", "Hud", "BtnPodpowiedz");
  assert.ok(!h.isOpen("b", "Notatka"), "podpowiedzi nie częściej niż co 15 s");
  r.advance(16);
  h.clickGui("b", "Hud", "BtnPodpowiedz");
  h.clickGui("b", "Notatka", "NotatkaZamknij");
  r.advance(16);
  h.clickGui("b", "Hud", "BtnPodpowiedz");
  assert.match(h.text("b", "Notatka", "NotatkaTekst"), /Pierwsza cyfra kodu szafki to \d/);
  assert.match(h.text("b", "Hud", "Czas"), /00:3\d/);
  // menu zatrzymuje czas
  h.clickGui("b", "Notatka", "NotatkaZamknij");
  h.clickGui("b", "Hud", "BtnMenu");
  assert.ok(h.isOpen("b", "Start"));
  const t0 = h.text("b", "Hud", "Czas");
  r.advance(5);
  assert.equal(h.text("b", "Hud", "Czas"), t0);
  r.done();
  assert.deepEqual(r.errors, []);
});
