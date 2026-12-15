// Kino: filmy z biblioteki serwera, wspólny seans dla wszystkich (także dołączających w trakcie), pauza, od nowa,
// koniec filmu, ściemnianie sali, fotele i bezpieczeństwo (tylko filmy z białej listy, pilot z przerwą).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "./simHarness.ts";
import { demoKino, KINO_BOARD, ROWS } from "../demos/kino.ts";
import { sanitizeWorld } from "../world.ts";
import type { ScreenVideoMsg, VideoInfo } from "../video.ts";
import type { WorldData } from "../types.ts";

const LIB: VideoInfo[] = [
  { id: "piotr-w-kosmosie-1", title: "Piotr w kosmosie – odc. 1", duration: 120 },
  { id: "predator-film-1", title: "Predator – film, część 1", duration: 600 },
];

function setup(lib: VideoInfo[] = LIB) {
  const data = demoKino();
  const r = run(data, undefined, () => lib);
  const gui = (name: string) => data.guis!.find((g) => g.name === name)!;
  const node = (g: string, e: string) => gui(g).elements.find((x) => x.name === e) ?? gui(g).tree!.find((x) => x.name === e)!;
  const click = (sid: string, g: string, e: string) => r.sim.handle(sid, "gui", { g: gui(g).id, e: node(g, e).id });
  const videoMsgs = () => r.sent.filter((m) => m.type === "video").map((m) => m.msg as ScreenVideoMsg);
  const lastVideo = () => videoMsgs().at(-1);
  /** gracz podchodzi i klika klocek */
  const clickPart = (sid: string, name: string) => {
    const p = r.part(name);
    r.sim.handle(sid, "m", { x: p.x + (p.x < 0 ? 3 : -3), y: p.y - 3, z: p.z, ry: 0, a: "idle" });
    r.sim.handle(sid, "click", p.id);
  };
  return { data, r, click, clickPart, videoMsgs, lastVideo, gui };
}

test("Kino: mapa - ekran, fotele w rzędach przodem do ekranu, tablica i przejście przez serwer", () => {
  const data = demoKino();
  const clean = sanitizeWorld(data);
  const screen = clean.parts.find((p) => p.name === "Ekran")!;
  assert.deepEqual(screen.screen, { face: "front", range: 72 });
  const seats = data.parts.filter((p) => p.kind === "seat" && p.name.startsWith("Fotel"));
  assert.equal(seats.length, ROWS * 10);
  // fotel patrzy w -z (ry = 0), a ekran jest przed nimi
  for (const s of seats) assert.ok(s.ry === 0 && s.z > screen.z + 25);
  // rzędy idą w górę (amfiteatr) - z tyłu widać ponad głowami
  const ys = [...new Set(seats.map((s) => s.y))].sort((a, b) => a - b);
  assert.equal(ys.length, ROWS);
  for (let i = 1; i < KINO_BOARD; i++) assert.ok(data.parts.some((p) => p.name === "Film" + i && p.click));
  // stopnie da się przejść bez skakania (podejście < 1.1)
  for (let i = 1; i < ys.length; i++) assert.ok(ys[i] - ys[i - 1] <= 1);
});

test("Kino: film dla całej sali, dołączający widzi ten sam moment, pauza i od nowa", () => {
  const { r, click, lastVideo, clickPart } = setup();
  r.join("a");
  r.join("b");
  r.advance(1);
  // tablica pokazuje tylko wgrane filmy
  assert.equal(r.part("Film1").label, "🎬 " + LIB[0].title);
  assert.equal(r.part("Film3").transparency, 1);
  click("a", "Pilot", "Wybierz");
  click("a", "Filmy", "R2");
  r.advance(0.2);
  const m = lastVideo()!;
  assert.equal(m.part, "Ekran");
  assert.equal(m.video, "predator-film-1");
  assert.equal(m.paused, false);
  assert.ok(r.said.some((t) => t.includes("włącza film „Predator – film, część 1”")));
  r.advance(30);
  // ktoś dołącza w środku seansu - dostaje pozycję ok. 30 s
  r.join("c");
  const init = r.sent.filter((s) => s.sid === "c" && s.type === "init").at(-1)!.msg as { videos?: ScreenVideoMsg[] };
  assert.equal(init.videos?.[0].video, "predator-film-1");
  assert.ok(Math.abs((init.videos?.[0].t ?? 0) - 30.2) < 0.3, "pozycja " + init.videos?.[0].t);
  // pauza (inny gracz) zatrzymuje dla wszystkich
  r.advance(4);
  click("b", "Pilot", "Pauza");
  assert.equal(lastVideo()!.paused, true);
  const at = lastVideo()!.t!;
  r.advance(10);
  // od nowa
  clickPart("a", "Przycisk od nowa");
  assert.equal(lastVideo()!.t, 0);
  assert.equal(lastVideo()!.paused, false);
  r.done();
  assert.ok(at > 30);
  assert.deepEqual(r.errors, []);
});

test("Kino: przerwa pilota, koniec filmu, ściemnianie sali i odznaka za oglądanie", () => {
  const { r, click, lastVideo, videoMsgs } = setup();
  r.join("a");
  r.advance(1);
  click("a", "Filmy", "R1"); // okno zamknięte - kliknięcie się nie liczy
  assert.equal(videoMsgs().length, 0);
  click("a", "Pilot", "Wybierz");
  click("a", "Filmy", "R1");
  const n = videoMsgs().length;
  click("a", "Pilot", "Stop"); // za szybko po poprzednim poleceniu
  assert.equal(videoMsgs().length, n);
  assert.ok(r.sent.some((s) => s.type === "chat" && String((s.msg as { text: string }).text).includes("pilot odpoczywa")));
  // gracz siada w fotelu w sali - światło gaśnie
  const seat = r.part("Fotel 3-5");
  r.sim.handle("a", "m", { x: seat.x, y: seat.y + 1, z: seat.z + 2, ry: 0, a: "idle" });
  r.sim.handle("a", "sit", seat.id);
  r.advance(1);
  const lights = r.sent.filter((s) => s.sid === "a" && s.type === "light").map((s) => (s.msg as { brightness: number }).brightness);
  assert.equal(lights.at(-1), 0.12);
  // film ma 120 s: koniec - zatrzymany na końcu, napis w czacie
  r.advance(121);
  assert.equal(lastVideo()!.paused, true);
  assert.ok(r.said.some((t) => t.startsWith("🎬 Koniec filmu")));
  r.done();
  assert.deepEqual(r.errors, []);
});

test("Kino: 5 minut na fotelu = odznaka Kinomaniak", () => {
  const { r, click } = setup();
  r.join("a");
  r.advance(1);
  click("a", "Pilot", "Wybierz");
  click("a", "Filmy", "R2");
  const seat = r.part("Fotel 1-1");
  r.sim.handle("a", "m", { x: seat.x, y: seat.y + 1, z: seat.z + 2, ry: 0, a: "idle" });
  r.sim.handle("a", "sit", seat.id);
  r.advance(302);
  r.done();
  assert.ok(r.badges.includes("a:Kinomaniak"));
  assert.deepEqual(r.errors, []);
});

test("Kino: tylko filmy z biblioteki serwera (biała lista), pusta biblioteka nie psuje gry", () => {
  const { r } = setup([]);
  r.join("a");
  r.advance(2);
  for (let i = 1; i <= KINO_BOARD; i++) assert.equal(r.part("Film" + i).transparency, 1);
  r.done();
  assert.deepEqual(r.errors, []);
  // skrypt innej gry nie odtworzy niczego spoza listy ani adresu z internetu
  const data: WorldData = { ...demoKino(), scripts: [{ id: "s", name: "Zly", type: "lua", enabled: true, source: 'r1 = playVideo("Ekran", "https://zly.pl/x.mp4")\nr2 = playVideo("Ekran", "nie-ma-takiego")\nr3 = playVideo("Nie ma ekranu", "predator-film-1")\nr4 = playVideo("Ekran", "predator-film-1", 9999)\nprint(tostring(r1) .. tostring(r2) .. tostring(r3) .. tostring(r4))' }] };
  const r2 = run(data, undefined, () => LIB);
  r2.join("x", true);
  const logs = r2.sent.filter((s) => s.type === "log").map((s) => String((s.msg as { text: string }).text));
  r2.done();
  assert.ok(logs.some((l) => l.includes("falsefalsefalsetrue")), logs.join(" | "));
  assert.ok(logs.some((l) => l.includes("nie ma filmu")));
  // start dalej niż długość filmu = koniec filmu
  const v = r2.sent.filter((s) => s.type === "video").at(-1)!.msg as ScreenVideoMsg;
  assert.equal(v.t, 600);
});

test("Kino: seriale - lista z przewijaniem, rozwijanie odcinków, tablica otwiera serial", () => {
  const lib: VideoInfo[] = [
    { id: "s-1", title: "Odcinek 1", duration: 60, show: "serial", showTitle: "Piotr w kosmosie" },
    { id: "s-2", title: "Odcinek 2", duration: 70, show: "serial", showTitle: "Piotr w kosmosie" },
    { id: "pf", title: "Predator – film", duration: 600 },
  ];
  const { r, click, lastVideo, clickPart, gui } = setup(lib);
  r.join("a");
  r.advance(1);
  // tablica: serial i pojedynczy film
  assert.ok(r.part("Film1").label?.includes("Piotr w kosmosie"));
  assert.equal(r.part("Film2").label, "🎬 Predator – film");
  // lista jest przewijana (ScrollingFrame) i ma dużo wierszy
  const scroll = gui("Filmy").tree!.find((n) => n.cls === "ScrollingFrame")!;
  assert.equal(scroll.props.AutomaticCanvasSize, "Y");
  assert.ok(gui("Filmy").tree!.filter((n) => /^R\d+$/.test(n.name)).length >= 400);
  // klik w serial na tablicy otwiera okno z rozwiniętym serialem (nic jeszcze nie gra)
  clickPart("a", "Film1");
  assert.equal(lastVideo(), undefined);
  assert.ok(r.sent.some((s) => s.sid === "a" && s.type === "gui"));
  // R1 = serial (nagłówek), R2/R3 = odcinki, R4 = pojedynczy film
  click("a", "Filmy", "R2");
  r.advance(0.2);
  assert.equal(lastVideo()!.video, "s-1");
  r.advance(4);
  clickPart("a", "Przycisk stop");
  // zwinięcie serialu: R1 zwija, więc R2 to już pojedynczy film
  click("a", "Pilot", "Wybierz");
  click("a", "Filmy", "R1");
  r.advance(4);
  click("a", "Filmy", "R2");
  r.advance(0.2);
  assert.equal(lastVideo()!.video, "pf");
  r.done();
  assert.deepEqual(r.errors, []);
});

test("Part.screen: klocek z filmem włącza się kliknięciem (bez skryptu), wybrana ściana, zatrzymanie i wznowienie", async () => {
  const { sanitizeWorld, makePart } = await import("../world.ts");
  const screen = makePart({ name: "Telewizor", x: 0, y: 3, z: 0, sx: 8, sy: 5, sz: 0.5, screen: { face: "back", video: "piotr-w-kosmosie-1", onClick: true } });
  const clean = sanitizeWorld({ parts: [screen] });
  const part = clean.parts.find((p) => p.name === "Telewizor")!;
  assert.deepEqual(part.screen, { face: "back", video: "piotr-w-kosmosie-1", onClick: true });
  assert.ok(part.click, "klocek da się kliknąć");
  // zły id filmu / onClick bez filmu nic nie włączają
  const bad = sanitizeWorld({ parts: [{ ...screen, name: "Zly", screen: { face: "front", video: "../x", onClick: true } }] }).parts.find((p) => p.name === "Zly")!;
  assert.deepEqual(bad.screen, { face: "front" });
  assert.equal(bad.click, undefined);
  const r = run({ ...clean, scripts: [] }, undefined, () => LIB);
  r.join("a");
  r.advance(1);
  const click = () => {
    r.sim.handle("a", "m", { x: part.x + 3, y: part.y - 2, z: part.z + 3, ry: 0, a: "idle" });
    r.sim.handle("a", "click", r.part("Telewizor").id);
    r.advance(0.5);
  };
  const last = () => r.sent.filter((m) => m.type === "video").at(-1)?.msg as ScreenVideoMsg | undefined;
  click();
  assert.equal(last()?.part, "Telewizor");
  assert.equal(last()?.video, "piotr-w-kosmosie-1");
  assert.equal(last()?.paused, false);
  click();
  assert.equal(last()?.paused, true);
  click();
  assert.equal(last()?.paused, false);
  r.done();
  assert.deepEqual(r.errors, []);
});
