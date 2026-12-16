// Wielka walka: GutoKid i ??? razem w jednej grze, mołotowy, panel ??? i kamienie, wejście Predatora i zaproszenie
// moderatorów, moderator-gracz (młot, kopnięcie, latanie), chwyt i uwolnienie klikaniem, finał i pełne sprzątanie.
// Koniec świata (WorldRuin): niebo, meteoryty, ogień, rozpad mapy - po walce wszystko wraca; gracz na bezpiecznej wyspie
// przy spawnie jest nietknięty, nikt nie jest wyrzucany ani przenoszony. Więcej o zniszczeniach: worldRuin.test.ts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_AVATAR } from "../catalog.ts";
import { filterChat } from "../chatFilter.ts";
import { BAN_HAMMER, FX_LIMITS, MOLOTOV, type AnimeFx } from "../animePack.ts";
import type { Part } from "../types.ts";
import { baseplate, sanitizeWorld } from "../world.ts";
import { BATTLE_LINES, BATTLE_MINUTES, BigBattle, MAX_MODS, MAX_SECS, PIN_CLICKS, PIN_SECS } from "./bigBattle.ts";
import type { RuinState } from "../ruin.ts";
import { bodyGap, MIN_GAP } from "./choreo.ts";
import { run } from "./simHarness.ts";

const bot = (sid: string, userId: number, username: string) => ({ sid, userId, username, avatar: DEFAULT_AVATAR });
const BOTS = { predator: bot("bot-1", 1, "Predator"), guto: bot("bot-2", 2, "GutoKid"), unknown: bot("bot-3", 3, "???") };

/** płyta + dużo małych dekoracji (skrzynki) dookoła - do przewracania */
function world() {
  const deco: Part[] = [];
  for (let x = -40; x <= 40; x += 8)
    for (let z = -40; z <= 40; z += 8)
      deco.push({ id: `d${x}_${z}`, name: "Skrzynka", shape: "box", kind: "normal", x: x + 3, y: 1, z: z + 3, sx: 2, sy: 2, sz: 2, ry: 0, color: "#a0522d", transparency: 0, collide: true });
  return sanitizeWorld({ parts: [baseplate(), ...deco] });
}

function setup() {
  const r = run(world());
  r.join("h");
  r.advance(3);
  return r;
}

/** całość krokami po 0.1 s; `each` po każdym kroku */
function play(r: ReturnType<typeof setup>, b: BigBattle, each?: () => void, maxSecs = MAX_SECS + 10) {
  for (let i = 0; i < maxSecs * 10 && !b.done; i++) {
    b.step(0.1);
    r.advance(0.1);
    each?.();
  }
}

const fxList = (r: ReturnType<typeof setup>) => r.sent.filter((s) => s.type === "afx").map((s) => s.msg as AnimeFx);

test("wielka walka: oba boty razem, mołotowy, panel ???, meteoryty, Predator, koniec świata, finał, odbudowa i sprzątanie", () => {
  const data = world();
  const original = JSON.stringify(data.parts);
  const r = run(data);
  r.join("h");
  r.advance(3);
  const h = r.sim.players.get("h")!;
  const hAt = { x: h.x, y: h.y, z: h.z };
  let invites = 0, ended = 0;
  const left: string[] = [];
  const b = new BigBattle(r.sim, { ...BOTS, seed: 4, onInvite: () => invites++, onEnd: () => ended++, onLeave: (s) => left.push(s) });
  assert.ok(Math.abs(b.length - BATTLE_MINUTES.def * 60) <= 20, `długość ${b.length.toFixed(1)} s`);
  assert.ok(b.maxSecs > b.length && b.maxSecs <= MAX_SECS);
  let bothTogether = false;
  play(r, b, () => {
    const actors = [...r.sim.players.values()].filter((p) => p.actor);
    if (actors.some((p) => p.username === "GutoKid") && actors.some((p) => p.username === "???") && !actors.some((p) => p.username === "Predator")) bothTogether = true;
    // ciała się nie przenikają
    const list = [...r.sim.players.values()];
    for (const a of list)
      for (const c of list) {
        if (a.sid >= c.sid || (!a.actor && !c.actor)) continue;
        assert.ok(bodyGap([a.x, a.y, a.z], [c.x, c.y, c.z]) >= MIN_GAP - 0.05, `t=${b.t.toFixed(1)}: ${a.username} i ${c.username} za blisko`);
      }
  });
  assert.ok(b.done && ended === 1 && invites === 1);
  assert.ok(bothTogether, "GutoKid i ??? byli w grze razem");
  const ev = b.events;
  const idx = (e: string) => ev.indexOf(e);
  for (const e of ["join:GutoKid", "join:???", "fly", "panel-open", "panel-close", "predator", "invite", "hell", "rift", "rebuild", "climax", "hammer", "hit:???", "fade:???", "left:???", "hit:GutoKid", "fade:GutoKid", "left:GutoKid", "wave", "left:Predator", "cleanup"]) assert.ok(ev.includes(e), e);
  assert.ok(idx("join:GutoKid") < idx("join:???") && idx("join:???") < idx("panel-open") && idx("panel-close") < idx("predator") && idx("predator") < idx("hell") && idx("hell") < idx("rift") && idx("rift") < idx("climax") && idx("climax") < idx("left:???") && idx("left:GutoKid") < idx("left:Predator"));
  assert.ok(idx("hit:GutoKid") < idx("rebuild") && idx("rebuild") < idx("cleanup"), "świat odbudowuje się po Ban Hammerze");
  assert.ok(ev.filter((e) => e === "molotov").length >= 6, "mołotowy");
  assert.ok(ev.filter((e) => e === "rock").length >= 8, "meteoryty z panelu");
  assert.ok(ev.filter((e) => e === "rock").length && idx("rock") > idx("panel-close"), "meteoryty po zamknięciu panelu");
  assert.ok(ev.includes("topple"), "przewrócone dekoracje");
  assert.ok(!ev.includes("stopped"));
  // komunikaty systemowe: wejścia i "opuścił grę"
  for (const n of ["GutoKid", "???", "Predator"]) {
    assert.ok(r.said.includes(`${n} dołączył do gry`), n);
    assert.ok(r.said.includes(`${n} opuścił grę`), n);
  }
  assert.deepEqual(left, ["bot-3", "bot-2", "bot-1"]);
  // czat botów: rozmawiają i się śmieją, wszystko przechodzi filtr czatu
  const chat = r.sent.filter((s) => s.type === "chat" && (s.msg as { from: string }).from).map((s) => s.msg as { from: string; text: string });
  assert.ok(chat.filter((c) => c.from === "GutoKid").length >= 5 && chat.filter((c) => c.from === "???").length >= 5, "obaj gadają");
  assert.ok(chat.some((c) => /HAHA|xd|😂|hehe/i.test(c.text)), "śmieją się");
  for (const c of chat) assert.equal(filterChat(c.text), c.text, c.text);
  for (const list of [...Object.values(BATTLE_LINES.guto), ...Object.values(BATTLE_LINES.unknown), ...Object.values(BATTLE_LINES.predator)])
    for (const l of list) assert.equal(filterChat(l.replace("{v}", "Ola")), l.replace("{v}", "Ola"), l);
  // panel: prawdziwy klocek z napisem (widzą go wszyscy), potem usunięty
  const add = r.sent.find((s) => s.type === "partAdd" && (s.msg as Part).id === "@battle-panel")?.msg as Part | undefined;
  assert.ok(add?.gui?.text?.includes("PANEL"), "panel w świecie");
  assert.ok(r.sent.some((s) => s.type === "partAdd" && (s.msg as Part).id === "@battle-panel" && /KONIEC ŚWIATA/.test((s.msg as Part).gui?.text ?? "")), "drugi panel: koniec świata");
  assert.ok(r.sent.some((s) => s.type === "part" && (s.msg as { id: string; gui?: { text: string } }[]).some((c) => c.id === "@battle-panel" && /\b1\b/.test(c.gui?.text ?? ""))), "odliczanie na panelu");
  assert.ok(r.sent.some((s) => s.type === "partRemove" && s.msg === "@battle-panel"));
  assert.equal(r.sim.tiltedCount, 0, "dekoracje wróciły na miejsce");
  // przedmioty: mołotow w ręce botów, Ban Hammer u Predatora
  const eq = r.sent.filter((s) => s.type === "eq").map((s) => s.msg as { sid: string; tool: string | null });
  assert.ok(eq.some((e) => e.sid === "bot-2" && e.tool === MOLOTOV.id) && eq.some((e) => e.sid === "bot-3" && e.tool === MOLOTOV.id));
  assert.ok(eq.some((e) => e.sid === "bot-1" && e.tool === BAN_HAMMER.id));
  // efekty: krótkie, kosmetyczne i z dala od gracza
  const fx = fxList(r);
  for (const k of ["throw", "boom", "quake", "banner", "dissolve", "trail", "impact", "meteor", "shock", "bolt", "skycrack"]) assert.ok(fx.some((f) => f.k === k), k);
  assert.ok(fx.some((f) => f.k === "throw" && f.item === "molotov"));
  for (const f of fx) {
    if (f.k === "quake") assert.ok(f.secs <= FX_LIMITS.quakeSecs);
    if (f.k === "meteor") assert.ok(f.secs <= FX_LIMITS.meteorSecs);
    if (f.k === "throw" || f.k === "meteor") assert.ok(Math.hypot(f.to[0] - hAt.x, f.to[2] - hAt.z) >= 8, "mołotow / meteoryt nie spada na bezpieczną wyspę z graczem");
  }
  for (const t of ["⚡ WIELKA WALKA ⚡", "☄ DESZCZ METEORYTÓW ☄", "🔥 KONIEC ŚWIATA 🔥", "⚠ NIEBO PĘKA ⚠", "✨ ŚWIAT WRACA ✨"]) assert.ok(fx.some((f) => f.k === "banner" && f.text === t), t);
  // niebo: coraz bardziej piekielne, pęka, a na końcu wraca do normy
  const ruin = r.sent.filter((s) => s.type === "ruin").map((s) => s.msg as RuinState);
  assert.ok(ruin.some((m) => m.sky >= 0.99 && m.rift >= 0.9), "piekło i pęknięte niebo");
  assert.ok(ruin.some((m) => m.fires.length > 0), "ogień na mapie");
  assert.deepEqual(ruin.at(-1), { on: false, sky: 0, rift: 0, embers: 0, rumble: 0, stage: "", fires: [] }, "niebo wraca");
  assert.ok(r.sent.some((s) => s.type === "partAdd" && (s.msg as Part).id.startsWith("@ruin-")), "gruz i lawa");
  // świat dokładnie taki jak przed walką (nic się nie zapisuje - to tylko pamięć pokoju)
  const norm = (j: string) => (JSON.parse(j) as Part[]).map((p) => ({ ...p, rx: p.rx ?? 0, rz: p.rz ?? 0 }));
  assert.deepEqual(norm(JSON.stringify(data.parts)), norm(original), "świat wrócił");
  assert.ok(![...r.sim.allParts()].some((p) => p.id.startsWith("@")), "bez tymczasowych klocków");
  assert.equal(r.sim.ruinHook, null);
  // gracz na bezpiecznej wyspie przy spawnie nietknięty
  assert.equal(h.hp, h.maxHp);
  assert.deepEqual({ x: h.x, y: h.y, z: h.z }, hAt);
  assert.equal(r.kicked.length, 0);
  assert.ok(!r.sent.some((s) => s.sid === "h" && ["tp", "pin", "battle", "kill"].includes(s.type)), "zwykły gracz: bez przenoszenia, chwytu i trybu walki");
  assert.ok(!r.sent.some((s) => s.type === "fx" && (s.msg as { kind: string }).kind === "blood"));
  assert.ok(![...r.sim.players.values()].some((p) => p.actor), "wszystkie boty wyszły");
  r.done();
});

test("moderator: dołącza, lata z Ban Hammerem, młot (LPM) i kopnięcie (PPM) trafiają boty, chwyt i uwolnienie klikaniem", () => {
  const r = setup();
  let b!: BigBattle;
  b = new BigBattle(r.sim, {
    ...BOTS,
    seed: 2,
    onInvite: () => {
      // moderator kliknął "Dołącz" - wchodzi do tej gry
      r.sim.join("m1", { userId: 50, username: "kebab2", avatar: DEFAULT_AVATAR, isOwner: false });
      assert.ok(b.addModerator("m1"));
      // w walce: młot zostaje w ręce, zwykłe przedmioty z gry nie działają (nikogo nie zrani)
      r.sim.handle("m1", "equip", null);
      assert.equal(r.sim.players.get("m1")!.tool, BAN_HAMMER.id);
    },
  });
  // zwykły gracz nie jest moderatorem walki
  assert.equal(b.modAttack("h", "hammer"), null);
  let pinnedAt = -1;
  let freed = "";
  const hits: string[] = [];
  play(r, b, () => {
    const m = r.sim.players.get("m1");
    if (!m) return;
    if (b.pin && pinnedAt < 0) pinnedAt = b.t;
    // przytrzymany: klika (co 0.1 s - zegar walki)
    if (b.pin?.mod === "m1" && !freed) b.mash("m1");
    if (!freed) freed = b.events.find((e) => e.startsWith("freed:kebab2")) ?? "";
    // po uwolnieniu: podlatuje do bota i bije (młot / kopnięcie na zmianę)
    if (freed && hits.length < 4 && b.phase === "pojedynki") {
      const g = r.sim.players.get("bot-2") ?? r.sim.players.get("bot-3");
      if (!g) return;
      const ry = Math.atan2(-(g.x - (g.x + 5)), 0);
      r.sim.handle("m1", "m", { x: g.x + 5, y: g.y, z: g.z, ry, a: "fly" });
      const hit = b.modAttack("m1", hits.length % 2 ? "kick" : "hammer");
      if (hit) hits.push(hit);
    }
  });
  assert.ok(b.done);
  const sentTo = (type: string) => r.sent.filter((s) => s.sid === "m1" && s.type === type).map((s) => s.msg as Record<string, unknown>);
  // tryb walki: Ban Hammer w ręce (wszyscy widzą), latanie bez cofania przez strażnika ruchu
  assert.deepEqual(sentTo("battle")[0], { on: true, tool: BAN_HAMMER.id });
  assert.ok(r.sent.some((s) => s.type === "eq" && (s.msg as { sid: string; tool: string }).sid === "m1" && (s.msg as { tool: string }).tool === BAN_HAMMER.id));
  assert.equal(sentTo("tp").length, 0, "latanie dozwolone w walce");
  // chwyt: leży, klika, pasek postępu, uwolnienie kliknięciami
  assert.ok(pinnedAt > 0, "bot złapał moderatora");
  const pins = sentTo("pin");
  assert.equal(pins[0].on, true);
  assert.equal(pins[0].need, PIN_CLICKS);
  assert.ok(pins.some((p) => p.on === true && Number(p.n) > 0), "postęp klikania");
  assert.match(freed, /^freed:kebab2:klik$/);
  assert.ok(pins.some((p) => p.on === false && p.freed === true));
  assert.ok(r.sent.some((s) => s.type === "panim" && (s.msg as { sid: string; anim: string }).sid === "m1" && (s.msg as { anim: string }).anim === "@anime-pinned"));
  // ciosy moderatora: tylko boty, z animacją młota i kopnięcia
  assert.ok(hits.length >= 2, `trafienia: ${hits.join(", ")}`);
  for (const a of ["@anime-hammer-swing", "@anime-kick"]) assert.ok(r.sent.some((s) => s.type === "panim" && (s.msg as { sid: string; anim: string }).sid === "m1" && (s.msg as { anim: string }).anim === a), a);
  assert.ok(b.events.some((e) => e.startsWith("modhit:") && e.endsWith(":hammer")) && b.events.some((e) => e.startsWith("modhit:") && e.endsWith(":kick")));
  // po walce: zwykła gra (bez młota z walki, bez latania)
  assert.deepEqual(sentTo("battle").at(-1), { on: false, tool: null });
  assert.equal(r.sim.players.get("m1")!.tool, null);
  const m = r.sim.players.get("m1")!;
  assert.equal(m.hp, m.maxHp, "moderator bez obrażeń");
  assert.ok(r.said.some((t) => /kebab2/.test(t) && /młot|walki/.test(t)), "Predator wita moderatora");
  r.done();
});

test("chwyt zawsze kończy się uwolnieniem - bez klikania po kilku sekundach", () => {
  const r = setup();
  let b!: BigBattle;
  b = new BigBattle(r.sim, { ...BOTS, seed: 9, onInvite: () => (r.sim.join("m1", { userId: 50, username: "Moder", avatar: DEFAULT_AVATAR, isOwner: false }), b.addModerator("m1")) });
  let start = -1, end = -1;
  play(r, b, () => {
    if (b.pin && start < 0) start = b.t;
    if (start > 0 && end < 0 && !b.pin) end = b.t;
  });
  assert.ok(start > 0 && end > start);
  assert.ok(end - start <= PIN_SECS + 0.25, `przytrzymanie ${(end - start).toFixed(1)} s`);
  assert.ok(b.events.some((e) => e === "freed:Moder:czas"));
  r.done();
});

test("przerwanie w trakcie: panel znika, dekoracje wracają, boty i Predator wychodzą, moderator wraca do zwykłej gry", () => {
  const r = setup();
  let b!: BigBattle;
  b = new BigBattle(r.sim, { ...BOTS, seed: 4, onInvite: () => (r.sim.join("m1", { userId: 50, username: "Moder", avatar: DEFAULT_AVATAR, isOwner: false }), b.addModerator("m1")) });
  // do chwili, gdy panel jest otwarty i coś jest przewrócone
  for (let i = 0; i < 900 && !(b.events.includes("panel-open") && !b.events.includes("panel-close") && r.sim.tiltedCount > 0); i++) {
    b.step(0.1);
    r.advance(0.1);
  }
  assert.ok(b.events.includes("panel-open"));
  b.stop();
  assert.ok(b.done && b.events.includes("cleanup") && b.events.includes("stopped"));
  assert.ok(r.sent.some((s) => s.type === "partRemove" && s.msg === "@battle-panel"));
  assert.equal(r.sim.tiltedCount, 0);
  assert.ok(![...r.sim.players.values()].some((p) => p.actor));
  // dalej do chwili z moderatorem i chwytem - nowa walka, przerwana w trakcie chwytu
  b = new BigBattle(r.sim, { ...BOTS, seed: 2, onInvite: () => (r.sim.join("m1", { userId: 50, username: "Moder", avatar: DEFAULT_AVATAR, isOwner: false }), b.addModerator("m1")) });
  for (let i = 0; i < 1500 && !b.pin; i++) {
    b.step(0.1);
    r.advance(0.1);
  }
  assert.ok(b.pin, "chwyt trwa");
  b.stop();
  const toM = r.sent.filter((s) => s.sid === "m1");
  const lastPin = toM.filter((s) => s.type === "pin").at(-1)?.msg as { on: boolean; freed: boolean };
  assert.ok(lastPin.on === false && lastPin.freed === true, "przerwanie uwalnia przytrzymanego");
  assert.deepEqual(toM.filter((s) => s.type === "battle").at(-1)?.msg, { on: false, tool: null });
  assert.equal(r.sim.players.get("m1")!.tool, null);
  r.done();
});

test("zasady: walka tylko przy człowieku, moderatorów najwyżej trzech, boty nie są moderatorami, czas ograniczony", () => {
  const empty = run(world());
  const b0 = new BigBattle(empty.sim, { ...BOTS });
  assert.ok(b0.done, "pusta gra - bez walki");
  empty.done();
  const r = setup();
  const b = new BigBattle(r.sim, { ...BOTS, seed: 1 });
  for (let i = 0; i < 520; i++) {
    b.step(0.1);
    r.advance(0.1);
  }
  for (let i = 0; i < 5; i++) r.sim.join("m" + i, { userId: 60 + i, username: "Mod" + i, avatar: DEFAULT_AVATAR, isOwner: false });
  const added = [0, 1, 2, 3, 4].map((i) => b.addModerator("m" + i));
  assert.deepEqual(added, [true, true, true, false, false]);
  assert.equal(b.mods.size, MAX_MODS);
  assert.equal(b.addModerator("bot-2"), false, "bot nie jest moderatorem");
  assert.ok(b.maxSecs <= MAX_SECS && MAX_SECS <= 600, "czas ograniczony");
  // moderator wychodzi z gry - znika z walki
  r.sim.leave("m0");
  b.removeModerator("m0");
  assert.equal(b.mods.size, 2);
  b.stop();
  r.done();
});
