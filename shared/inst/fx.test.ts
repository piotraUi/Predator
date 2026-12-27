// Efekty dla Apex: drzewo -> dodatkowe pola WorldData (wiązki, smugi, naklejki, reflektory, Lighting, efekty, dźwięk 3D), czyszczenie pól.
import assert from "node:assert/strict";
import { test } from "node:test";
import { InstanceTree, treeToWorld } from "./index.ts";
import { sanitizeWorld } from "../world.ts";
import { BUDGET, MAX_BEAMS } from "../worldFx.ts";

function scene() {
  const tree = new InstanceTree();
  const ws = tree.service("Workspace");
  const lg = tree.service("Lighting");
  const a = tree.create("Part", ws, { props: { Name: "A", Position: [0, 5, 0], Size: [2, 2, 2] } });
  const b = tree.create("Part", ws, { props: { Name: "B", Position: [10, 5, 0], Size: [2, 2, 2] } });
  const at0 = tree.create("Attachment", a, { props: { Position: [1, 0, 0] } });
  const at1 = tree.create("Attachment", b, { props: { Position: [-1, 0, 0] } });
  return { tree, ws, lg, a, b, at0, at1 };
}

test("Beam: punkty zaczepienia stają się wiązką na klocku z Attachment0", () => {
  const { tree, a, b, at0, at1 } = scene();
  tree.create("Beam", a, { props: { Attachment0: at0.id, Attachment1: at1.id, Color: "#ff0000", Width0: 1, Width1: 2, Transparency: 0.25, LightEmission: 0.5, CurveSize0: 3 } });
  const w = treeToWorld(tree);
  const pa = w.parts.find((p) => p.name === "A")!;
  assert.equal(pa.beams?.length, 1);
  const beam = pa.beams![0];
  assert.deepEqual(beam.a, [1, 0, 0]);
  assert.deepEqual(beam.b, [-1, 0, 0]);
  assert.equal(beam.to, w.parts.find((p) => p.name === "B")!.id);
  assert.equal(beam.color, "#ff0000");
  assert.equal(beam.w1, 2);
  assert.equal(beam.transparency, 0.25);
  assert.equal(beam.glow, 0.5);
  assert.equal(beam.c0, 3);
  assert.ok(beam.n0, "oś wygięcia");
  assert.equal(w.parts.find((p) => p.name === "B")!.beams, undefined);
  void b;
});

test("Trail, Decal, Texture, SpotLight, SurfaceLight, PointLight.Shadows", () => {
  const { tree, a, at0, at1, b } = scene();
  const at2 = tree.create("Attachment", a, { props: { Position: [-1, 0, 0] } });
  tree.create("Trail", a, { props: { Attachment0: at0.id, Attachment1: at2.id, Lifetime: 2, Color: "#00ff00" } });
  tree.create("Decal", a, { props: { Texture: "brick", Face: "top", Transparency: 0.5 } });
  tree.create("Texture", a, { props: { Texture: "img:abc123", Face: "left", StudsPerTileU: 2, StudsPerTileV: 8 } });
  tree.create("Decal", a, { props: { Texture: "rbxassetid://1", Face: "back" } });
  tree.create("SpotLight", a, { props: { Angle: 30, Face: "bottom", Shadows: true } });
  tree.create("SurfaceLight", a, { props: { Face: "top" } });
  tree.create("PointLight", b, { props: { Shadows: true } });
  void at1;
  const w = treeToWorld(tree, { warn: () => {} });
  const pa = w.parts.find((p) => p.name === "A")!;
  assert.equal(pa.trails?.[0].life, 2);
  assert.deepEqual(pa.trails?.[0].b, [-1, 0, 0]);
  assert.equal(pa.decals?.length, 2, "obraz z adresu spoza gry jest pomijany");
  assert.deepEqual(pa.decals?.[1].tile, [2, 8]);
  assert.equal(pa.decals?.[0].transparency, 0.5);
  assert.equal(pa.spots?.length, 2);
  assert.equal(pa.spots?.[0].shadow, true);
  assert.equal(pa.spots?.[1].surface, true);
  assert.equal(w.parts.find((p) => p.name === "B")!.light?.shadow, true);
});

test("Checkpoint i Teleporter zapisują dane zachowania", () => {
  const { tree, ws } = scene();
  const cp = tree.create("Checkpoint", ws, { props: { Name: "CP", Order: 3 } });
  const dest = tree.create("Part", ws, { props: { Name: "Cel" } });
  tree.create("Teleporter", ws, { props: { Name: "Tp", Destination: dest.id } });
  const w = treeToWorld(tree);
  assert.equal(w.parts.find((p) => p.name === "CP")?.checkpoint, 3);
  assert.equal(w.parts.find((p) => p.name === "Tp")?.teleport?.to, w.parts.find((p) => p.name === "Cel")!.id);
  void cp;
});

test("Lighting: dodatki, Sky, Atmosphere i efekty obrazu trafiają do WorldData.fx; domyślne wartości nic nie dodają", () => {
  const { tree, lg } = scene();
  assert.equal(treeToWorld(tree).fx, undefined, "gra bez efektów nie dostaje pola fx");
  tree.setProp(lg, "Ambient", "#203040");
  tree.setProp(lg, "ExposureCompensation", 1);
  tree.setProp(lg, "FogColor", "#112233");
  tree.setProp(lg, "FogStart", 40);
  tree.setProp(lg, "SunSize", 2);
  tree.create("Sky", lg, { props: { Skybox: "night", StarCount: 1500 } });
  tree.create("Atmosphere", lg, { props: { Density: 0.6 } });
  tree.create("BloomEffect", lg, { props: { Intensity: 1.2 } });
  tree.create("ColorCorrectionEffect", lg, { props: { Contrast: 0.2, TintColor: "#ffeeee" } });
  tree.create("SunRaysEffect", lg, { props: { Intensity: 0.5 } });
  tree.create("DepthOfFieldEffect", lg, { props: { FocusDistance: 15, Enabled: false } });
  const w = treeToWorld(tree);
  assert.equal(w.skybox, "night");
  const f = w.fx!;
  assert.equal(f.ambient, "#203040");
  assert.equal(f.exposure, 1);
  assert.equal(f.fogColor, "#112233");
  assert.equal(f.fogStart, 40);
  assert.equal(f.sunSize, 2);
  assert.equal(f.stars, 0.5);
  assert.equal(f.atmosphere?.density, 0.6);
  assert.equal(f.bloom?.intensity, 1.2);
  assert.equal(f.colorCorrection?.contrast, 0.2);
  assert.equal(f.sunRays?.intensity, 0.5);
  assert.equal(f.dof, undefined, "wyłączony efekt jest pomijany");
});

test("dźwięk w klocku jest przestrzenny, SoundGroup mnoży głośność", () => {
  const { tree, a, ws } = scene();
  const ss = tree.service("SoundService");
  const g = tree.create("SoundGroup", ss, { props: { Volume: 0.5 } });
  tree.create("Sound", a, { props: { Name: "Bzyk", SoundId: "https://example.com/a.mp3", Volume: 0.8, Looping: true, Playing: true, RollOffMinDistance: 5, RollOffMaxDistance: 40, SoundGroup: g.id } });
  tree.create("Sound", ss, { props: { Name: "Tlo", SoundId: "https://example.com/b.mp3", Volume: 0.8, SoundGroup: g.id } });
  void ws;
  const w = treeToWorld(tree);
  const sp = w.sounds?.find((s) => s.name === "Bzyk");
  assert.equal(sp?.at, w.parts.find((p) => p.name === "A")!.id);
  assert.equal(sp?.near, 5);
  assert.equal(sp?.far, 40);
  assert.equal(sp?.volume, 0.4);
  assert.equal(w.sounds?.find((s) => s.name === "Tlo")?.volume, 0.4);
  assert.equal(w.sounds?.find((s) => s.name === "Tlo")?.at, undefined);
});

test("sanitizeWorld: pola efektów są czyszczone i ograniczane", () => {
  const raw = {
    parts: [{ id: "p", name: "P", beams: Array.from({ length: 10 }, () => ({ a: [0, 0, 0], b: [1, 1, 1], color: "zły", w0: 999 })), decals: [{ img: "http://x", face: "top" }, { img: "brick", face: "bogus" }], spots: [{ range: 9999, angle: -5 }], trails: [{ a: [0, 0, 0] }], checkpoint: 5.4 },
    ],
    fx: { ambient: "nie kolor", exposure: 99, bloom: { intensity: 100 }, atmosphere: { density: 5 } },
  };
  const w = sanitizeWorld(raw);
  const p = w.parts[0];
  assert.equal(p.beams?.length, MAX_BEAMS);
  assert.equal(p.beams?.[0].color, "#7ad7ff");
  assert.equal(p.beams?.[0].w0, 50);
  assert.deepEqual(p.decals, [{ img: "brick", face: "front" }]);
  assert.equal(p.spots?.[0].range, 200);
  assert.equal(p.spots?.[0].angle, 1);
  assert.equal(p.trails, undefined, "smuga bez drugiego punktu odpada");
  assert.equal(p.checkpoint, 5);
  assert.equal(w.fx?.ambient, undefined);
  assert.equal(w.fx?.exposure, 3);
  assert.equal(w.fx?.bloom?.intensity, 3);
  assert.equal(w.fx?.atmosphere?.density, 1);
  assert.ok(BUDGET.beams > 0);
});

test("stara gra bez efektów nie dostaje żadnych nowych pól", () => {
  const w = sanitizeWorld({ parts: [{ id: "p", name: "P", click: { text: "Klik", distance: 5 }, light: { color: "#ffffff", range: 10, brightness: 1 } }] });
  const p = w.parts[0];
  for (const k of ["beams", "trails", "decals", "spots", "checkpoint", "teleport"]) assert.ok(!(k in p), k);
  assert.equal(w.fx, undefined);
  assert.deepEqual(p.light, { color: "#ffffff", range: 10, brightness: 1 });
});
