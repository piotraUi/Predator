// Szpital Puls: wybór roli, pacjenci NPC przechodzą przez szpital, lekarz stawia diagnozę i leczy,
// pielęgniarka i recepcjonista pracują razem, ratownik jedzie do wezwania i dowozi pacjenta na SOR.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CALLS, DESK, demoHospital, ILLNESSES, MEDS, PROCEDURES, SPOTS, TREATMENTS } from "../demos/hospital.ts";
import { filterChat } from "../chatFilter.ts";
import type { GuiNode } from "../guiTree.ts";
import { MAX_SCRIPT_LEN } from "../world.ts";
import { run } from "./simHarness.ts";

type GuiMsg = { open: string[]; text: Record<string, string>; props?: Record<string, Record<string, unknown>> };

function setup() {
  const data = demoHospital();
  const r = run(data);
  const pos: Record<string, { x: number; z: number }> = {};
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
  /** gracz idzie (15 j/s, przez ściany - strażnik ruchu sprawdza tylko prędkość) */
  const walk = (sid: string, x: number, z: number) => {
    const at = pos[sid];
    for (let i = 0; i < 2000; i++) {
      const d = Math.hypot(x - at.x, z - at.z);
      const st = Math.min(d, 0.75);
      if (d > 0.01) (at.x += ((x - at.x) / d) * st), (at.z += ((z - at.z) / d) * st);
      r.sim.handle(sid, "m", { x: at.x, y: 0.2, z: at.z, ry: 0, a: "walk" });
      r.advance(0.05);
      if (d < 0.01) break;
    }
  };
  const clickPart = (sid: string, name: string) => {
    const p = data.parts.find((q) => q.name === name)!;
    walk(sid, p.x + (p.x > 60 ? -3 : 3), p.z + 2);
    r.sim.handle(sid, "click", p.id);
    r.advance(0.2);
  };
  const join = (sid: string) => {
    r.join(sid);
    pos[sid] = { x: 0, z: 54 };
    r.advance(0.3);
  };
  const options = (sid: string) => [1, 2, 3, 4, 5, 6].map((i) => (prop(sid, "Zadanie", "Opcja" + i, "Visible") === false ? "" : text(sid, "Zadanie", "Opcja" + i)));
  const pickOption = (sid: string, pred: (t: string) => boolean) => {
    const i = options(sid).findIndex((t) => t && pred(t));
    assert.ok(i >= 0, `brak opcji: ${options(sid).join(" | ")}`);
    clickGui(sid, "Zadanie", "Opcja" + (i + 1));
  };
  /** zabieg krok po kroku: klikamy kroki w kolejności z danych gry */
  const doSequence = (sid: string, key: string) => {
    for (const step of PROCEDURES[key].kroki) pickOption(sid, (t) => t === step);
  };
  const npc = (name: string) => data.parts.find((p) => p.name === name)!;
  const money = (sid: string) => Number(/([\d ]+) zł/.exec(text(sid, "Hud", "Kasa"))![1].replace(/ /g, ""));
  return { data, r, gui, node, text, prop, isOpen, clickGui, walk, clickPart, join, options, pickOption, doSequence, npc, money };
}

test("szpital: skrypty mieszczą się w limicie, a napisy przechodzą przez filtr bez zmian", () => {
  const w = demoHospital();
  for (const s of w.scripts) assert.ok(s.source.length <= MAX_SCRIPT_LEN, `${s.name}: ${s.source.length}`);
  for (const g of w.guis!) for (const n of g.tree ?? []) if (typeof n.props.Text === "string") assert.equal(filterChat(n.props.Text), n.props.Text, `${g.name}/${n.name}`);
  for (const p of w.parts) if (p.label) assert.equal(filterChat(p.label), p.label);
});

test("szpital: trasy NPC nie przechodzą przez ladę recepcji", () => {
  // odcinek z krzeseł / kolejki do drzwi holu (2, 3) nie może przecinać lady
  const crosses = (a: { x: number; z: number }, b: { x: number; z: number }) => {
    for (let k = 0; k <= 100; k++) {
      const x = a.x + ((b.x - a.x) * k) / 100, z = a.z + ((b.z - a.z) * k) / 100;
      if (x > DESK.x0 - 0.5 && x < DESK.x1 + 0.5 && z > DESK.z0 - 0.5 && z < DESK.z1 + 0.5) return true;
    }
    return false;
  };
  for (const [k, s] of Object.entries(SPOTS)) if (k.startsWith("W")) assert.ok(!crosses(s.via!, { x: 2, z: 3 }), k);
  for (const [k, s] of Object.entries(SPOTS)) if (k.startsWith("Q")) for (const w of ["W1", "W4", "W5", "W8"]) assert.ok(!crosses(s, SPOTS[w].via!), `${k}->${w}`);
});

test("szpital: lekarz w pojedynkę - NPC pacjent przechodzi rejestrację, pomiary i diagnozę, a lekarz go leczy", () => {
  const h = setup();
  const { r } = h;
  h.join("a");
  assert.ok(h.isOpen("a", "Role"), "menu ról na start");
  h.clickGui("a", "Role", "Karta_Lekarz");
  assert.ok(!h.isOpen("a", "Role"));
  assert.equal(h.text("a", "Hud", "RolaNazwa"), "LEKARZ");
  // pacjent NPC przychodzi, rejestruje go automat, mierzy Siostra Ania, idzie do gabinetu
  let cured = 0;
  for (let round = 0; round < 3; round++) {
    let found: string | null = null;
    for (let t = 0; t < 120 && !found; t++) {
      r.advance(1);
      const task = [1, 2, 3, 4].map((i) => h.text("a", "Hud", "Zad" + i)).find((s) => s.startsWith("🩺"));
      if (task) found = task;
      // operacja czeka w sali operacyjnej
      const op = [1, 2, 3, 4].map((i) => h.text("a", "Hud", "Zad" + i)).find((s) => s.startsWith("🔪"));
      if (op) found = op;
    }
    assert.ok(found, "pager pokazuje pacjenta dla lekarza");
    if (found!.startsWith("🔪")) {
      const before = h.money("a");
      h.clickPart("a", "Stół operacyjny");
      assert.ok(h.isOpen("a", "Zadanie"));
      h.doSequence("a", "operacja");
      assert.ok(h.money("a") > before, "zapłata za operację");
      assert.ok(r.badges.includes("a:Złote ręce"));
      cured++;
      continue;
    }
    const m = /Gabinet (\d)|SOR, łóżko (\d)/.exec(found!)!;
    const comp = m[1] ? "Komputer_" + m[1] : "Komputer SOR_" + m[2];
    const before = h.money("a");
    h.clickPart("a", comp);
    assert.ok(h.isOpen("a", "Zadanie"), "okno diagnozy");
    const card = h.text("a", "Zadanie", "KartaTekst");
    const ill = ILLNESSES.find((c) => card.includes(c.objawy))!;
    assert.ok(ill, card);
    // pomiary z punktu pomiarów są na karcie
    assert.notEqual(h.text("a", "Zadanie", "Temp"), "--");
    // zła diagnoza nie przechodzi dalej
    const wrong = h.options("a").find((t) => t && t !== ill.nazwa)!;
    h.pickOption("a", (t) => t === wrong);
    assert.match(h.text("a", "Zadanie", "Status"), /nie pasuje/);
    h.pickOption("a", (t) => t === ill.nazwa);
    assert.equal(h.text("a", "Zadanie", "Pytanie"), "Jak wyleczysz pacjenta?");
    const label = TREATMENTS.find(([k]) => k === ill.leczenie)![1];
    h.pickOption("a", (t) => t === label);
    if (ill.leczenie === "gips" || ill.leczenie === "bandaz" || ill.leczenie === "szycie") {
      assert.ok(h.isOpen("a", "Zadanie"), "zabieg w tym samym oknie");
      // zły krok
      const first = PROCEDURES[ill.leczenie].kroki[0];
      h.pickOption("a", (t) => t !== first && PROCEDURES[ill.leczenie].kroki.includes(t));
      assert.match(h.text("a", "Zadanie", "Status"), /jeszcze nie teraz/);
      h.doSequence("a", ill.leczenie);
    }
    assert.ok(!h.isOpen("a", "Zadanie"), "okno zamknięte po leczeniu");
    assert.ok(h.money("a") > before, "pensja za diagnozę");
    cured++;
  }
  assert.equal(cured, 3);
  assert.ok(r.badges.includes("a:Pierwszy dyżur"));
  // pacjenci w końcu wychodzą zdrowi (apteka / kroplówka robi personel NPC)
  r.advance(80);
  assert.match(h.text("a", "Hud", "StanTekst"), /✅ [1-9]\d* zdrowych/);
  r.done();
  assert.deepEqual(r.errors, []);
});

test("szpital: recepcjonistka, pielęgniarka i pacjent-gracz - pełna wizyta z pomocą graczy", () => {
  const h = setup();
  const { r } = h;
  h.join("rec");
  h.join("pie");
  h.join("pac");
  h.clickGui("rec", "Role", "Karta_Recepcjonista");
  h.clickGui("pie", "Role", "Karta_Pielęgniarka");
  h.clickGui("pac", "Role", "Karta_Pacjent");
  assert.match(h.text("pac", "Hud", "Zad1"), /Idź do: Kolejka/);
  // pacjent idzie do kolejki
  const q = SPOTS.Q1;
  h.walk("pac", q.x, q.z);
  r.advance(1.2);
  assert.match(h.text("pac", "Hud", "Zad1"), /rejestrację/);
  // recepcjonistka rejestruje (pacjent-gracz stoi pierwszy)
  h.walk("rec", -14, 10);
  h.clickPart("rec", "Komputer recepcji");
  assert.ok(h.isOpen("rec", "Zadanie"));
  const card = h.text("rec", "Zadanie", "KartaTekst");
  const ill = ILLNESSES.find((c) => card.includes(c.skarga))!;
  assert.ok(ill, card);
  const before = h.money("rec");
  h.pickOption("rec", (t) => t.includes(ill.dzial === "C" ? "Chirurg" : "Internista"));
  assert.ok(h.money("rec") > before, "pensja recepcji");
  // pacjent idzie do poczekalni
  r.advance(1.2);
  const chair = /Idź do: (.*)/.exec(h.text("pac", "Hud", "Zad1"));
  assert.ok(chair, h.text("pac", "Hud", "Zad1"));
  const w = Object.values(SPOTS).find((s) => s.nazwa === chair![1])!;
  const wKey = Object.entries(SPOTS).find(([k, s]) => s === w && k.startsWith("W"));
  assert.ok(wKey);
  // najbliższe wolne krzesło: idziemy na każde po kolei, aż pager powie, że jesteśmy na miejscu
  for (const k of ["W1", "W2", "W3", "W4", "W5", "W6", "W7", "W8"]) {
    h.walk("pac", SPOTS[k].x, SPOTS[k].z);
    r.advance(1.2);
    if (!/Idź do/.test(h.text("pac", "Hud", "Zad1"))) break;
  }
  assert.match(h.text("pac", "Hud", "Zad1"), /pomiary/);
  // pielęgniarka robi pomiary - wybieramy pacjenta-gracza (najdłużej czekający może być NPC, więc powtarzamy)
  let measured = false;
  for (let k = 0; k < 6 && !measured; k++) {
    h.clickPart("pie", "Aparat do pomiarów");
    if (!h.isOpen("pie", "Zadanie")) {
      r.advance(1);
      continue;
    }
    const kt = h.text("pie", "Zadanie", "KartaTekst");
    h.pickOption("pie", (t) => t.includes("temperaturę"));
    h.pickOption("pie", (t) => t.includes("puls"));
    h.pickOption("pie", (t) => t.includes("ciśnienie"));
    const temp = Number(h.text("pie", "Zadanie", "Temp"));
    const puls = Number(h.text("pie", "Zadanie", "Puls"));
    const color = temp >= 39 || puls >= 115 ? "Czerwony" : temp >= 38 || puls >= 100 ? "Żółty" : "Zielony";
    const wrongColor = color === "Zielony" ? "Czerwony" : "Zielony";
    h.pickOption("pie", (t) => t.includes(wrongColor));
    assert.ok(h.isOpen("pie", "Zadanie"), "zły kolor nie zamyka okna");
    h.pickOption("pie", (t) => t.includes(color));
    assert.ok(!h.isOpen("pie", "Zadanie"));
    if (kt.includes("Gracz_pac")) measured = true;
  }
  assert.ok(measured, "pielęgniarka zmierzyła pacjenta-gracza");
  // bez lekarza: Dr Nowak (NPC) bada po chwili, pacjent idzie do gabinetu, potem dalej
  let healed = false;
  for (let t = 0; t < 200 && !healed; t++) {
    r.advance(1);
    const z1 = h.text("pac", "Hud", "Zad1");
    const go = /Idź do: (.*)/.exec(z1);
    if (go) {
      const s = Object.values(SPOTS).find((x) => x.nazwa === go[1])!;
      h.walk("pac", s.x, s.z);
    }
    // pielęgniarka obsługuje aptekę i kroplówkę pacjenta-gracza
    const tasks = [1, 2, 3, 4].map((i) => h.text("pie", "Hud", "Zad" + i));
    if (tasks.some((s) => s.startsWith("💊 Apteka: Gracz_pac"))) {
      h.clickPart("pie", "Szafa z lekami");
      const kt = h.text("pie", "Zadanie", "KartaTekst");
      const med = MEDS.find((m) => kt.includes(m))!;
      h.pickOption("pie", (o) => o !== "💊 " + med && o.startsWith("💊"));
      assert.match(h.text("pie", "Zadanie", "Status"), /nie ten lek/);
      h.pickOption("pie", (o) => o === "💊 " + med);
    }
    const drip = tasks.find((s) => s.startsWith("💧 Kroplówka: Gracz_pac"));
    if (drip) {
      h.clickPart("pie", "Kroplówka_" + /łóżko (\d)/.exec(drip)![1]);
      h.pickOption("pie", (o) => o.includes("Sok"));
      assert.match(h.text("pie", "Zadanie", "Status"), /nie wolno/);
      h.pickOption("pie", (o) => o.includes("Sól"));
    }
    if (r.badges.includes("pac:Dzielny pacjent")) healed = true;
  }
  assert.ok(healed, "pacjent-gracz wyleczony i wypisany");
  assert.ok(h.money("pac") >= 15);
  r.done();
  assert.deepEqual(r.errors, []);
});

test("szpital: ratownik dostaje wezwanie, udziela pierwszej pomocy i dowozi pacjenta na SOR", () => {
  const h = setup();
  const { r } = h;
  h.join("rat");
  h.clickGui("rat", "Role", "Karta_Ratownik");
  let call: (typeof CALLS)[number] | undefined;
  for (let t = 0; t < 60 && !call; t++) {
    r.advance(1);
    const z = [1, 2, 3, 4].map((i) => h.text("rat", "Hud", "Zad" + i)).find((s) => s.startsWith("🚑 Wezwanie"));
    if (z) call = CALLS.find((c) => z.includes(c.miejsce));
  }
  assert.ok(call, "wezwanie przyszło (telefon odebrał automat)");
  const victim = h.npc("Poszkodowany");
  assert.equal(victim.transparency, 0);
  assert.equal(victim.x, call!.x);
  h.clickPart("rat", "Poszkodowany");
  assert.ok(h.isOpen("rat", "Zadanie"));
  h.doSequence("rat", "pomoc");
  assert.match(h.text("rat", "Hud", "Zad1"), /Wieziesz pacjenta/);
  const before = h.money("rat");
  h.walk("rat", 82, 25);
  r.advance(1.5);
  assert.ok(h.money("rat") > before, "zapłata za dowiezienie");
  assert.ok(r.badges.includes("rat:Na sygnale"));
  // pacjent leży na SOR
  const sor = h.data.parts.filter((p) => p.name.startsWith("Pacjent_") && p.transparency === 0 && p.x > 20 && p.z > 6);
  assert.ok(sor.length >= 1, "pacjent na SOR");
  r.done();
  assert.deepEqual(r.errors, []);
});

test("szpital: zakupy w sklepie zapisują się, a pieniądze nie schodzą poniżej zera", () => {
  const h = setup();
  const { r } = h;
  h.join("a");
  h.clickGui("a", "Role", "Karta_Lekarz");
  h.clickGui("a", "Hud", "BtnSklep");
  assert.ok(h.isOpen("a", "Sklep"));
  h.clickGui("a", "Sklep", "Kup_buty");
  assert.equal(h.money("a"), 0, "za mało pieniędzy");
  h.clickGui("a", "Sklep", "ZamknijSklep");
  assert.ok(!h.isOpen("a", "Sklep"));
  h.clickGui("a", "Hud", "BtnPodrecznik");
  assert.ok(h.isOpen("a", "Podrecznik"));
  h.clickGui("a", "Podrecznik", "ZamknijKsiazke");
  r.done();
  assert.deepEqual(r.errors, []);
});
