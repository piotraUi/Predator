// Przymierzalnia na ekranie awatara - cały pokój powstaje w kodzie (klocki + tekstury z canvas),
// bez zewnętrznych modeli i obrazków, więc działa offline i nic nie dokłada do rozmiaru aplikacji.
import {
  Color3,
  Color4,
  DirectionalLight,
  DynamicTexture,
  HemisphericLight,
  Mesh,
  MeshBuilder,
  MirrorTexture,
  Plane,
  Scene,
  StandardMaterial,
  Texture,
  TransformNode,
  Vector3,
  type Engine,
} from "@babylonjs/core";
import { CATALOG } from "../../../shared/catalog.ts";
import { clothCanvas } from "../engine/clothes.ts";

/** Tworzy scenę z pokojem. Podłoga jest na y = 0, środek (miejsce gracza) w (0, 0, 0), przód to -z. */
export function createClothingRoom(engine: Engine): Scene {
  const scene = new Scene(engine);
  scene.clearColor = Color4.FromHexString("#3b2f45ff");

  const hemi = new HemisphericLight("hemi", new Vector3(0.3, 1, -0.6), scene);
  hemi.intensity = 0.85;
  hemi.groundColor = new Color3(0.35, 0.3, 0.32);
  const sun = new DirectionalLight("sun", new Vector3(-0.35, -0.7, 0.6), scene);
  sun.intensity = 0.35;

  const colors = new Map<string, StandardMaterial>();
  const flat = (hex: string, glow = 0) => {
    const key = hex + glow;
    let m = colors.get(key);
    if (!m) {
      m = new StandardMaterial("room" + key, scene);
      m.diffuseColor = Color3.FromHexString(hex);
      m.specularColor = new Color3(0.06, 0.06, 0.06);
      if (glow) m.emissiveColor = m.diffuseColor.scale(glow);
      colors.set(key, m);
    }
    return m;
  };
  const textured = (name: string, w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, uScale = 1, vScale = 1) => {
    const t = new DynamicTexture(name, { width: w, height: h }, scene, true);
    draw(t.getContext() as unknown as CanvasRenderingContext2D);
    t.update();
    t.wrapU = t.wrapV = Texture.WRAP_ADDRESSMODE;
    t.uScale = uScale;
    t.vScale = vScale;
    t.anisotropicFilteringLevel = 4;
    const m = new StandardMaterial(name, scene);
    m.diffuseTexture = t;
    m.specularColor = new Color3(0.05, 0.05, 0.05);
    return m;
  };
  const place = (m: Mesh, mat: StandardMaterial, x: number, y: number, z: number, parent?: TransformNode) => {
    m.material = mat;
    m.position.set(x, y, z);
    if (parent) m.parent = parent;
    m.isPickable = false;
    return m;
  };
  const box = (w: number, h: number, d: number, mat: StandardMaterial, x: number, y: number, z: number, parent?: TransformNode) =>
    place(MeshBuilder.CreateBox("b", { width: w, height: h, depth: d }, scene), mat, x, y, z, parent);
  const cyl = (dia: number, h: number, mat: StandardMaterial, x: number, y: number, z: number, parent?: TransformNode, top = dia) =>
    place(MeshBuilder.CreateCylinder("c", { diameterBottom: dia, diameterTop: top, height: h, tessellation: 24 }, scene), mat, x, y, z, parent);
  const ball = (dia: number, mat: StandardMaterial, x: number, y: number, z: number) =>
    place(MeshBuilder.CreateSphere("s", { diameter: dia, segments: 10 }, scene), mat, x, y, z);

  // ---------- podłoga i ściany ----------
  const WALL_Z = 6;
  const SIDE_X = 13;
  const planks = textured(
    "planks",
    256,
    256,
    (c) => {
      const tones = ["#b9854f", "#c4915a", "#ad7a47", "#be8a53"];
      for (let i = 0; i < 8; i++) {
        c.fillStyle = tones[(i * 3) % 4];
        c.fillRect(i * 32, 0, 32, 256);
        c.fillStyle = "rgba(60,30,10,0.35)";
        c.fillRect(i * 32, 0, 2, 256);
        c.fillRect(i * 32, (i * 97) % 256, 32, 2);
      }
    },
    3,
    4,
  );
  box(SIDE_X * 2, 0.4, 40, planks, 0, -0.2, WALL_Z - 20);
  const stripes = (name: string, repeat: number) =>
    textured(
      name,
      128,
      128,
      (c) => {
        c.fillStyle = "#e9c9c4";
        c.fillRect(0, 0, 128, 128);
        c.fillStyle = "#f2dad3";
        c.fillRect(0, 0, 64, 128);
        c.fillStyle = "#d9aeb0";
        c.fillRect(62, 0, 4, 128);
      },
      repeat,
      1,
    );
  const panel = flat("#7b5168");
  const trim = flat("#f4ece4");
  const wall = (width: number, mat: StandardMaterial, x: number, z: number, ry: number) => {
    const n = new TransformNode("wall", scene);
    n.position.set(x, 0, z);
    n.rotation.y = ry;
    box(width, 20, 0.4, mat, 0, 10, 0.2, n);
    box(width, 2.2, 0.2, panel, 0, 1.1, -0.05, n);
    box(width, 0.22, 0.32, trim, 0, 2.3, -0.08, n);
    box(width, 0.3, 0.34, trim, 0, 0.15, -0.09, n);
    box(width, 0.3, 0.34, trim, 0, 10.2, -0.09, n);
  };
  wall(SIDE_X * 2, stripes("backWall", 14), 0, WALL_Z, 0);
  wall(40, stripes("leftWall", 20), -SIDE_X, WALL_Z - 20, -Math.PI / 2);
  wall(40, stripes("rightWall", 20), SIDE_X, WALL_Z - 20, Math.PI / 2);

  // ---------- podest i dywan pod graczem ----------
  const rug = textured("rug", 256, 256, (c) => {
    const ring = (r: number, color: string) => {
      c.fillStyle = color;
      c.beginPath();
      c.arc(128, 128, r, 0, Math.PI * 2);
      c.fill();
    };
    ring(128, "#6d2f52");
    ring(112, "#f0d8a8");
    ring(104, "#8e3f66");
    ring(60, "#a85078");
  });
  const disc = MeshBuilder.CreateDisc("rugDisc", { radius: 3.6, tessellation: 48 }, scene);
  disc.rotation.x = Math.PI / 2;
  place(disc, rug, 0, 0.012, 0);
  // miękki cień pod stopami
  const shade = textured("shade", 128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 8, 64, 64, 64);
    g.addColorStop(0, "rgba(0,0,0,0.55)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    c.clearRect(0, 0, 128, 128);
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
  shade.diffuseTexture!.hasAlpha = true;
  shade.useAlphaFromDiffuseTexture = true;
  const shadeDisc = MeshBuilder.CreatePlane("shadePlane", { size: 3.6 }, scene);
  shadeDisc.rotation.x = Math.PI / 2;
  place(shadeDisc, shade, 0, 0.025, 0);

  // ---------- stojące lustro ----------
  // obrócone tak, żeby kamera widziała w nim odbicie gracza (a nie schowane za nim)
  const MX = -3.7;
  const stand = new TransformNode("mirrorStand", scene);
  stand.position.set(MX, 0, 4.9);
  stand.rotation.y = -0.4;
  const gold = flat("#d8ab4e", 0.15);
  box(3.4, 6.4, 0.2, gold, 0, 3.4, 0.15, stand);
  const glass = MeshBuilder.CreatePlane("mirror", { width: 3, height: 6 }, scene);
  const glassMat = new StandardMaterial("mirrorMat", scene);
  glassMat.diffuseColor = Color3.Black();
  glassMat.specularColor = Color3.Black();
  place(glass, glassMat, 0, 3.4, 0, stand);
  const mirror = new MirrorTexture("mirrorTex", 512, scene, true);
  stand.computeWorldMatrix(true);
  glass.computeWorldMatrix(true);
  const back = Vector3.TransformNormal(new Vector3(0, 0, 1), stand.getWorldMatrix()).normalize();
  mirror.mirrorPlane = Plane.FromPositionAndNormal(glass.getAbsolutePosition(), back);
  mirror.level = 0.85;
  // predykat zamiast listy: części awatara powstają na nowo przy każdej zmianie ubrania
  mirror.renderListPredicate = (m) => m !== glass;
  glassMat.reflectionTexture = mirror;
  // żarówki wokół lustra
  const bulb = flat("#fff3c4", 0.95);
  for (let i = 0; i < 6; i++)
    for (const side of [-1.6, 1.6]) place(MeshBuilder.CreateSphere("bulb", { diameter: 0.24, segments: 8 }, scene), bulb, side, 0.9 + i * 1.05, 0, stand);

  // ściana za kamerą: jednostronna, więc kamera jej nie widzi, a lustro ma co odbijać
  const front = MeshBuilder.CreatePlane("frontWall", { width: SIDE_X * 2, height: 20 }, scene);
  front.rotation.y = Math.PI;
  place(front, flat("#e9c9c4", 0.1), 0, 10, -12);

  // ---------- przymierzalnia z zasłoną ----------
  const metal = flat("#c9ccd4", 0.1);
  const BX = -7.6;
  box(0.2, 7.2, 3, flat("#8a5a3c"), BX - 2.1, 3.6, 4.5);
  box(0.2, 7.2, 3, flat("#8a5a3c"), BX + 2.1, 3.6, 4.5);
  box(4.4, 0.2, 3, flat("#8a5a3c"), BX, 7.3, 4.5);
  box(4, 7, 0.05, flat("#4a3140"), BX, 3.5, 5.9);
  const rail = cyl(0.14, 4.2, metal, BX, 6.9, 3.15);
  rail.rotation.z = Math.PI / 2;
  const curtain = (from: number, width: number) => {
    const edge = (y: number, squeeze: number) =>
      Array.from({ length: 33 }, (_, i) => new Vector3(from + (i / 32) * width * squeeze, y, 3.15 + Math.sin((i / 32) * Math.PI * 10) * 0.16));
    const m = MeshBuilder.CreateRibbon("curtain", { pathArray: [edge(0.25, 1), edge(3.5, 0.8), edge(6.85, 1)], sideOrientation: Mesh.DOUBLESIDE }, scene);
    place(m, flat("#b1283f", 0.12), 0, 0, 0);
  };
  curtain(BX - 2, 2.2);

  // ---------- wieszak z ubraniami z katalogu ----------
  const rack = new TransformNode("rack", scene);
  rack.position.set(5.6, 0, 3.6);
  rack.rotation.y = 0.25;
  for (const x of [-2.3, 2.3]) {
    cyl(0.16, 5.2, metal, x, 2.6, 0, rack);
    box(0.25, 0.16, 1.6, metal, x, 0.1, 0, rack);
  }
  cyl(0.14, 4.8, metal, 0, 5.2, 0, rack).rotation.z = Math.PI / 2;
  const shirts = CATALOG.filter((i) => i.type === "shirt" && i.cloth).slice(0, 7);
  shirts.forEach((item, i) => {
    const tex = new DynamicTexture("hung" + i, clothCanvas("shirt", item.cloth!, "#d9c3b0"), scene, false);
    tex.update();
    // przód koszulki to lewa góra płótna (układ przy clothCanvas)
    tex.uScale = 0.5;
    tex.vScale = 2 / 3;
    tex.vOffset = 1 / 3;
    const m = new StandardMaterial("hungMat" + i, scene);
    m.diffuseTexture = tex;
    m.specularColor = Color3.Black();
    const hanger = new TransformNode("hanger", scene);
    hanger.parent = rack;
    hanger.position.set(-1.95 + i * 0.65, 5.1, 0);
    // ubrania wiszą pod kątem, żeby było widać przody
    hanger.rotation.y = 1.0;
    cyl(0.05, 0.4, metal, 0, -0.1, 0, hanger);
    box(1.35, 0.1, 0.12, flat("#8a5a3c"), 0, -0.33, 0, hanger);
    box(1.5, 1.8, 0.14, m, 0, -1.28, 0, hanger);
  });

  // ---------- półki z pudełkami, kapelusze, kwiat, ławka, lampy ----------
  const wood = flat("#8a5a3c");
  const boxes = ["#3a86ff", "#f5cd30", "#2ecc71", "#e63946", "#8e44ad", "#ff8c00"];
  [4.7, 6.4].forEach((y, row) => {
    box(4.6, 0.16, 0.9, wood, 3.4, y + 1, WALL_Z - 0.5);
    for (let i = 0; i < 4; i++) {
      const h = 0.45 + ((i + row) % 3) * 0.18;
      const color = flat(boxes[(i + row * 4) % boxes.length]);
      box(0.8, h, 0.65, color, 1.8 + i * 1.08, y + 1.08 + h / 2, WALL_Z - 0.5);
      box(0.88, 0.12, 0.72, trim, 1.8 + i * 1.08, y + 1.08 + h, WALL_Z - 0.5);
    }
  });
  cyl(1, 0.12, flat("#2b2b33"), -6.2, 8.2, WALL_Z - 0.5);
  cyl(0.65, 0.75, flat("#2b2b33"), -6.2, 8.6, WALL_Z - 0.5);
  box(3, 0.16, 0.9, wood, -6.8, 8.05, WALL_Z - 0.5);
  cyl(0.8, 0.5, flat("#e63946"), -7.5, 8.4, WALL_Z - 0.5, undefined, 0.15);

  // kwiat w donicy
  cyl(0.9, 1, flat("#c4663f"), 9.6, 0.5, 4.2, undefined, 1.2);
  const leaf = flat("#2f8f57");
  ball(1.5, leaf, 9.6, 1.7, 4.2);
  ball(1.1, leaf, 9.2, 2.5, 4.3);
  ball(0.9, leaf, 10, 2.8, 4.1);

  // pufa
  cyl(1.7, 0.7, flat("#2f6f7a"), 4.6, 0.55, 1.2);
  cyl(1.8, 0.2, flat("#3d8b96"), 4.6, 0.98, 1.2);
  cyl(1.3, 0.22, wood, 4.6, 0.11, 1.2);

  // szyld
  const sign = textured("sign", 512, 128, (c) => {
    c.fillStyle = "#4a2c45";
    c.fillRect(0, 0, 512, 128);
    c.strokeStyle = "#f0d8a8";
    c.lineWidth = 8;
    c.strokeRect(10, 10, 492, 108);
    c.fillStyle = "#f9e7c0";
    c.font = "bold 54px sans-serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText("PRZYMIERZALNIA", 256, 66, 460);
  });
  sign.emissiveColor = new Color3(0.2, 0.2, 0.2);
  place(MeshBuilder.CreatePlane("sign", { width: 4.4, height: 1.1 }, scene), sign, MX, 7.5, WALL_Z - 0.15);

  return scene;
}
