// Logika widoku 3D bez przeglądarki: przyciąganie, trafianie promieniem, obroty, kamera, uchwyty i przeciąganie (z cofaniem).
import { test } from "node:test";
import assert from "node:assert/strict";
import { History, InstanceTree } from "../../../../shared/inst/index.ts";
import { rayPart } from "../../../../shared/pick.ts";
import type { Part } from "../../../../shared/types.ts";
import { CameraTween, ViewCamera } from "./camera.ts";
import { Gizmo, SurfaceDrag, frameFor } from "./gizmo.ts";
import { clickChain, membersOf, partFrom, pickFromChain } from "./partData.ts";
import * as M from "./vmath.ts";

const near = (a: number, b: number, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} != ${b}`);
const nearV = (a: M.V3, b: M.V3, e = 1e-6) => a.forEach((v, i) => near(v, b[i], e));

test("przyciąganie do siatki i czyszczenie liczb", () => {
  assert.equal(M.snap(2.4, 1), 2);
  assert.equal(M.snap(2.6, 0.5), 2.5);
  assert.equal(M.snap(2.4, 0), 2.4);
  assert.equal(M.tidy(0.30000000000000004), 0.3);
  assert.deepEqual(M.snapV([1.2, 2.7, -0.6], 1), [1, 3, -1]);
});

test("obroty: kąty <-> macierz, oś-kąt zgadza się z rotationMatrix", () => {
  for (const deg of [[0, 0, 0], [30, 45, 10], [0, 90, 0], [10, 200, 300], [-20, 120, 5]] as M.V3[]) {
    const back = M.eulerDeg(M.rotFromDeg(deg));
    const m1 = M.rotFromDeg(deg), m2 = M.rotFromDeg(back);
    m1.forEach((v, i) => near(v, m2[i], 1e-5));
  }
  nearV([0, 0, 0], [0, 0, 0]);
  const ax = M.axisAngle([1, 0, 0], Math.PI / 6), ay = M.axisAngle([0, 1, 0], Math.PI / 6), az = M.axisAngle([0, 0, 1], Math.PI / 6);
  M.rotFromDeg([30, 0, 0]).forEach((v, i) => near(v, ax[i]));
  M.rotFromDeg([0, 30, 0]).forEach((v, i) => near(v, ay[i]));
  M.rotFromDeg([0, 0, 30]).forEach((v, i) => near(v, az[i]));
});

test("obrót członka wokół osi pionowej przez punkt: położenie i kąty", () => {
  const dq = M.axisAngle([0, 1, 0], Math.PI / 2);
  const r = M.rotateMember([10, 5, 0], M.IDENTITY, dq, [0, 5, 0]);
  nearV(r.pos, [0, 5, -10], 1e-3);
  near(r.deg[1], 90, 0.01);
});

test("promień z ekranu i rzut punktu są odwrotne", () => {
  const v: M.View = { eye: [0, 10, -30], target: [0, 5, 0], fov: 1.2, w: 800, h: 600 };
  for (const [x, y] of [[400, 300], [100, 80], [700, 500]]) {
    const ray = M.screenRay(v, x, y);
    const p = M.add(ray.o, ray.d, 40);
    const s = M.projectPoint(v, p);
    near(s.x, x, 1e-3);
    near(s.y, y, 1e-3);
    assert.ok(s.z > 0);
  }
  // środek ekranu patrzy na cel
  const c = M.screenRay(v, 400, 300);
  nearV(c.d, M.norm(M.sub(v.target, v.eye)), 1e-9);
  // punkt za kamerą ma z <= 0
  assert.ok(M.projectPoint(v, [0, 10, -60]).z <= 0);
});

test("trafienie klocka promieniem (też obróconego) i odrzucanie kulą", () => {
  const p = { id: "a", name: "a", shape: "box", kind: "normal", x: 0, y: 0, z: 10, sx: 4, sy: 4, sz: 4, ry: 45, color: "#fff", transparency: 0, collide: true } as Part;
  const t = rayPart(p, 0, 0, 0, 0, 0, 1);
  assert.ok(t !== null && t > 6 && t < 8.5);
  assert.equal(rayPart(p, 0, 20, 0, 0, 0, 1), null);
  assert.ok(M.rayHitsSphere([0, 0, 0], [0, 0, 1], [0, 1, 10], 3));
  assert.ok(!M.rayHitsSphere([0, 0, 0], [0, 0, 1], [0, 20, 10], 3));
  assert.ok(!M.rayHitsSphere([0, 0, 0], [0, 0, 1], [0, 0, -10], 3));
});

test("normalna ściany pudełka (również obróconego)", () => {
  nearV(M.boxFaceNormal([0, 0, 0], [4, 2, 4], M.IDENTITY, [0, 1, 0.5]), [0, 1, 0]);
  nearV(M.boxFaceNormal([0, 0, 0], [4, 2, 4], M.IDENTITY, [-2, 0.2, 0]), [-1, 0, 0]);
  const rot = M.rotFromDeg([0, 90, 0]);
  const n = M.boxFaceNormal([0, 0, 0], [4, 2, 8], rot, [0, 0, 0].map((_, i) => [4, 0, 0][i]) as M.V3);
  near(Math.abs(n[0]), 1, 1e-6); // po obrocie o 90 stopni lokalna oś Z (rozmiar 8) leży wzdłuż osi X świata
});

test("przyciąganie do powierzchni: klocek leży na ścianie, reszta po siatce", () => {
  // na górnej ścianie y=0: klocek o wysokości 2 ma środek na y=1, x i z po siatce 1
  const c = M.surfaceSnapCenter([3.4, 0, 7.6], [0, 1, 0], [2, 1, 2], [0, 0, 0], 1);
  nearV(c, [3, 1, 8]);
  // na ścianie bocznej x=10 (normalna +x) klocek szeroki 4 dotyka jej bokiem
  const w = M.surfaceSnapCenter([10, 3.2, 5.1], [1, 0, 0], [2, 1, 1], [0, 0, 0], 0.5);
  near(w[0], 12);
  near(w[1], 3);
  near(w[2], 5);
  assert.equal(M.supportExtent([0, 1, 0], M.rotFromDeg([0, 0, 0]), [4, 6, 2]), 3);
});

test("granice grupy, prostokąt zaznaczenia, płaszczyzna i oś", () => {
  const b = M.boundsOf([
    { pos: [0, 0, 0], size: [2, 2, 2], rot: M.IDENTITY },
    { pos: [10, 0, 0], size: [2, 4, 2], rot: M.IDENTITY },
  ])!;
  nearV(b.center, [5, 0, 0]);
  nearV(b.size, [12, 4, 2]);
  assert.equal(M.boundsOf([]), null);
  // obrócony o 45 stopni sześcian ma szerszą obwiednię
  const r = M.boundsOf([{ pos: [0, 0, 0], size: [2, 2, 2], rot: M.rotFromDeg([0, 45, 0]) }])!;
  near(r.size[0], 2 * Math.SQRT2, 1e-6);
  assert.ok(M.inRect(5, 5, { x0: 10, y0: 10, x1: 0, y1: 0 }));
  assert.ok(!M.inRect(11, 5, { x0: 0, y0: 0, x1: 10, y1: 10 }));
  near(M.rayPlane([0, 10, 0], [0, -1, 0], [0, 0, 0], [0, 1, 0])!, 10);
  assert.equal(M.rayPlane([0, 10, 0], [1, 0, 0], [0, 0, 0], [0, 1, 0]), null);
  // oś X: promień z góry w punkt (3, 0, 0) -> s = 3
  near(M.axisParam({ o: [3, 10, 0], d: [0, -1, 0.0001] }, [0, 0, 0], [1, 0, 0])!, 3, 1e-3);
  near(M.angleDiff(Math.PI * 1.9, 0), -Math.PI * 0.1, 1e-9);
});

test("skalowanie: przeciwna ściana stoi, siatka, Ctrl na obie strony, Shift proporcjonalnie, minimum", () => {
  const r = M.scaleResult([4, 2, 2], 0, 1, 3.2, 1);
  assert.deepEqual(r.size, [7, 2, 2]);
  near(r.shift, 1.5);
  const minus = M.scaleResult([4, 2, 2], 0, -1, 2, 1);
  assert.deepEqual(minus.size, [6, 2, 2]);
  near(minus.shift, -1);
  assert.deepEqual(M.scaleResult([4, 2, 2], 1, 1, 2, 1, true).size, [4, 6, 2]);
  assert.equal(M.scaleResult([4, 2, 2], 1, 1, 2, 1, true).shift, 0);
  assert.deepEqual(M.scaleResult([4, 2, 2], 0, 1, 4, 1, false, true).size, [8, 4, 4]);
  assert.equal(M.scaleResult([4, 2, 2], 0, 1, -100, 1).size[0], 1);
  const g = M.scaleGroup([{ pos: [2, 0, 0], size: [2, 2, 2] }, { pos: [6, 0, 0], size: [2, 2, 2] }], 2, [0, 0, 0]);
  assert.deepEqual(g.out[1].pos, [12, 0, 0]);
  assert.deepEqual(g.out[1].size, [4, 4, 4]);
});

test("kamera: orbita zachowuje punkt, rozglądanie zachowuje oko, lot, skupianie, zapis i odczyt", () => {
  const c = new ViewCamera();
  c.pivot = [0, 0, 0];
  c.dist = 50;
  const eye0 = c.eye;
  c.orbit(100, 20);
  nearV(c.pivot, [0, 0, 0]);
  near(M.len(c.eye), 50, 1e-9);
  c.load({ eye: eye0, target: [0, 0, 0] });
  const e1 = c.eye;
  c.lookAround(80, -30);
  nearV(c.eye, e1, 1e-9);
  const before = c.eye;
  c.fly(1, [1, 0, 0], 10);
  near(M.len(M.sub(c.eye, before)), 10, 1e-9);
  // lot do przodu zbliża do punktu zainteresowania, oko przesuwa się wzdłuż patrzenia
  nearV(M.norm(M.sub(c.eye, before)), c.forward(), 1e-9);
  // skupianie: kula mieści się w polu widzenia
  c.frame([10, 5, 10], 8);
  nearV(c.pivot, [10, 5, 10]);
  assert.ok(c.dist > 8);
  // zapis i odczyt stanu
  const snap = c.snapshot();
  const d = new ViewCamera();
  d.load(snap);
  nearV(d.eye, snap.eye, 1e-6);
  nearV(d.pivot, snap.target, 1e-6);
  // pionowo patrzeć nie wolno (pitch ograniczony)
  c.lookAround(0, -100000);
  assert.ok(Math.abs(c.pitch) < Math.PI / 2);
  // przesuwanie: świat idzie za kursorem (ruch w prawo przesuwa cel w lewo względem kamery)
  const p = new ViewCamera();
  const x0 = M.dot(p.pivot, p.basis().r);
  p.pan(100, 0, 600);
  assert.ok(M.dot(p.pivot, p.basis().r) < x0);
  // zbliżanie ma granice
  p.zoom(1e-9);
  assert.ok(p.dist >= 0.5);
});

test("przelot kamery dochodzi do celu najkrótszą drogą obrotu", () => {
  const c = new ViewCamera();
  c.yaw = 3;
  const tw = new CameraTween(c, 0.5);
  tw.start({ pivot: [10, 0, 0], yaw: -3, pitch: 0, dist: 20 });
  assert.ok(tw.running);
  tw.tick(0.25);
  assert.ok(c.yaw > 3, "yaw rośnie przez granicę pi, a nie cofa się przez zero");
  tw.tick(1);
  assert.ok(!tw.running);
  near(c.dist, 20);
  near(Math.cos(c.yaw), Math.cos(-3), 1e-9);
  nearV(c.pivot, [10, 0, 0]);
});

// ---------- drzewo: klocki, łańcuch kliknięcia, uchwyty i przeciąganie ----------
function setup() {
  const tree = new InstanceTree();
  const hist = new History(tree);
  const ws = tree.service("Workspace");
  const a = tree.create("Part", ws, { props: { Name: "A", Position: [0, 5, 0], Size: [4, 2, 2] } });
  const b = tree.create("Part", ws, { props: { Name: "B", Position: [10, 5, 0], Size: [2, 2, 2] } });
  hist.clear();
  return { tree, hist, ws, a, b };
}
const view: M.View = { eye: [5, 12, -40], target: [5, 5, 0], fov: 1.2, w: 1000, h: 700 };
const host = (tree: InstanceTree, members: () => import("../../../../shared/inst/index.ts").Instance[], tool: string, extra: Partial<Record<string, unknown>> = {}) => ({
  tree, view: () => view, tool: () => tool, space: () => "world" as const, pivot: () => "center" as const, moveStep: () => 1, rotStep: () => 15, members, primary: () => members()[members().length - 1] ?? null, ...extra,
});

test("klocek z drzewa -> dane dla Apexa", () => {
  const { a, tree } = setup();
  tree.setProp(a, "Rotation", [10, 30, 0]);
  tree.setProp(a, "Shape", "sphere");
  tree.setProp(a, "Anchored", false);
  const p = partFrom(a);
  assert.equal(p.id, a.id);
  assert.equal(p.shape, "sphere");
  assert.equal(p.rx, 10);
  assert.equal(p.ry, 30);
  assert.equal(p.rz, undefined);
  assert.equal(p.dynamic, true);
  assert.deepEqual([p.x, p.y, p.z, p.sx, p.sy, p.sz], [0, 5, 0, 4, 2, 2]);
});

test("zaznaczenie -> klocki do ruszania; łańcuch kliknięcia i wejście do modelu", () => {
  const { tree, ws, a, b } = setup();
  const outer = tree.create("Model", ws, { props: { Name: "Dom" } });
  const inner = tree.create("Model", outer, { props: { Name: "Pokój" } });
  const c = tree.create("Part", inner, { props: { Position: [0, 0, 0] } });
  tree.setParent(a, outer);
  assert.deepEqual(clickChain(c).map((i) => i.name), ["Dom", "Pokój", "Part"]);
  assert.deepEqual(clickChain(b).map((i) => i.name), ["B"]);
  const chain = clickChain(c);
  assert.equal(pickFromChain(chain, () => false, false), outer);
  assert.equal(pickFromChain(chain, (i) => i === outer, false), inner);
  assert.equal(pickFromChain(chain, (i) => i === inner, false), c);
  // model + jego potomek: klocki bez powtórzeń
  const ids = membersOf(tree, [outer, c, b]).map((i) => i.id).sort();
  assert.deepEqual(ids, [a.id, b.id, c.id].sort());
});

test("układ uchwytów: jeden klocek, grupa, lokalnie, oś obrotu", () => {
  const one = { pos: [1, 2, 3] as M.V3, size: [2, 2, 2] as M.V3, rot: M.rotFromDeg([0, 90, 0]) };
  const two = { pos: [11, 2, 3] as M.V3, size: [2, 4, 2] as M.V3, rot: M.IDENTITY };
  const f1 = frameFor([one], one, "move", "world", "center")!;
  assert.deepEqual(f1.center, [1, 2, 3]);
  nearV(f1.axes[0], [1, 0, 0]);
  const f1l = frameFor([one], one, "move", "local", "center")!;
  nearV(f1l.axes[0], M.rotAxis(one.rot, 0));
  const fs = frameFor([one], one, "scale", "world", "center")!;
  assert.ok(fs.single);
  nearV(fs.axes[2], M.rotAxis(one.rot, 2));
  const g = frameFor([one, two], two, "move", "world", "center")!;
  nearV(g.center, [6, 2, 3]);
  assert.ok(!g.single);
  nearV(frameFor([one, two], two, "move", "world", "origin")!.center, [11, 2, 3]);
  assert.equal(frameFor([], null, "move", "world", "center"), null);
});

test("przeciągnięcie strzałki przesuwa po siatce, jedno cofnięcie wraca wszystko", () => {
  const { tree, hist, a, b } = setup();
  const sel = [a, b];
  const g = new Gizmo(host(tree, () => sel, "move"));
  const h = g.handleScreen("move", 0, 1)!;
  assert.ok(h);
  assert.ok(g.pointerDown(h.x, h.y, false), "uchwyt złapany");
  assert.ok(g.active);
  // przeciągamy w prawo o kilka pikseli
  for (const dx of [10, 25, 40, 55]) g.pointerMove(h.x + dx, h.y, { ctrl: false, shift: false });
  g.pointerUp();
  const moved = a.vec3("Position")[0];
  assert.ok(moved > 0 && Number.isInteger(moved), `przesunięcie o całą kratkę: ${moved}`);
  assert.equal(b.vec3("Position")[0], 10 + moved);
  assert.equal(a.vec3("Position")[1], 5);
  assert.equal(hist.depth, 1, "całe przeciągnięcie to jeden krok");
  hist.undo();
  assert.deepEqual(a.vec3("Position"), [0, 5, 0]);
  assert.deepEqual(b.vec3("Position"), [10, 5, 0]);
});

test("kliknięcie obok uchwytu nic nie łapie, a bez narzędzia uchwytów nie ma", () => {
  const { tree, a } = setup();
  const g = new Gizmo(host(tree, () => [a], "move"));
  assert.equal(g.pointerDown(5, 5, false), false);
  const s = new Gizmo(host(tree, () => [a], "select"));
  assert.equal(s.handleScreen("move", 0), null);
  assert.equal(s.pointerDown(500, 350, false), false);
});

test("skalowanie jednego klocka: przeciwna ściana stoi w miejscu", () => {
  const { tree, hist, a } = setup();
  const g = new Gizmo(host(tree, () => [a], "scale"));
  const h = g.handleScreen("scale", 0, 1)!;
  assert.ok(g.pointerDown(h.x, h.y, false));
  for (const dx of [20, 40, 60, 80]) g.pointerMove(h.x + dx, h.y, { ctrl: false, shift: false });
  g.pointerUp();
  const size = a.vec3("Size"), pos = a.vec3("Position");
  assert.ok(size[0] > 4, `szerszy: ${size[0]}`);
  near(pos[0] - size[0] / 2, -2, 1e-6); // lewa ściana (x = -2) stoi
  assert.equal(hist.depth, 1);
});

test("obrót strzałką o krok kąta wokół osi Y", () => {
  const { tree, hist, a } = setup();
  const g = new Gizmo(host(tree, () => [a], "rotate"));
  const h = g.handleScreen("rotate", 1, 1, 9)!; // 45 stopni na obręczy: tylko ta obręcz tam leży
  assert.ok(h);
  assert.ok(g.pointerDown(h.x, h.y, false));
  const to = g.handleScreen("rotate", 1, 1, 15)!; // 30 stopni dalej
  g.pointerMove(to.x, to.y, { ctrl: false, shift: false });
  g.pointerUp();
  const deg = a.vec3("Rotation")[1];
  assert.ok(deg % 15 === 0 && deg !== 0, `obrót o wielokrotność 15: ${deg}`);
  assert.equal(hist.depth, 1);
});

test("przeciąganie po powierzchni: klocek ląduje na podłodze, jeden krok cofania", () => {
  const { tree, hist, ws, a } = setup();
  const floor = tree.create("Part", ws, { props: { Name: "Podłoga", Position: [0, -1, 0], Size: [100, 2, 100] } });
  hist.clear();
  const cast = () => ({ point: [7.3, 0, 4.6] as M.V3, normal: [0, 1, 0] as M.V3 });
  const d = new SurfaceDrag(tree, [a], [0, 5, 0], () => 1, cast, () => true);
  d.update({ o: [0, 10, 0], d: [0, -1, 0] });
  d.update({ o: [0, 10, 0], d: [0, -1, 0.1] });
  d.end();
  const p = a.vec3("Position");
  assert.equal(p[1], 1, "dół klocka (wysokość 2) leży na y = 0");
  assert.equal(p[0], 7);
  assert.equal(p[2], 5);
  assert.equal(hist.depth, 1);
  hist.undo();
  assert.deepEqual(a.vec3("Position"), [0, 5, 0]);
  void floor;
});

test("przeciąganie bez powierzchni idzie poziomo na wysokości chwytu", () => {
  const { tree, a } = setup();
  const d = new SurfaceDrag(tree, [a], [0, 5, 0], () => 2, () => null, () => true);
  d.update({ o: [0, 15, 0], d: M.norm([0.3, -1, 0.2]) });
  d.end();
  const p = a.vec3("Position");
  assert.equal(p[1], 5);
  assert.ok(p[0] % 2 === 0 && p[2] % 2 === 0 && p[0] > 0);
});
