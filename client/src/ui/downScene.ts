// Tło ekranu przerwy: nocne miasteczko, spacerujące postacie i mechanik przy serwerach.
// Wszystko powstaje w kodzie. Shadery importujemy na sztywno, bo gdy ekran się pokazuje, serwer może już nie działać.
import { ArcRotateCamera, Color3, Color4, Engine, HemisphericLight, MeshBuilder, PointLight, Scene, StandardMaterial, Vector3, type Mesh } from "@babylonjs/core";
import "@babylonjs/core/Shaders/default.vertex";
import "@babylonjs/core/Shaders/default.fragment";
import { DEFAULT_AVATAR } from "../../../shared/catalog.ts";
import { AvatarModel } from "../engine/avatar.ts";

export function startDownScene(canvas: HTMLCanvasElement): () => void {
  const engine = new Engine(canvas, true, {}, true);
  const scene = new Scene(engine);
  scene.clearColor = Color4.FromHexString("#0b1030ff");
  scene.fogMode = Scene.FOGMODE_LINEAR;
  scene.fogColor = Color3.FromHexString("#0b1030");
  scene.fogStart = 60;
  scene.fogEnd = 150;

  const cam = new ArcRotateCamera("c", -Math.PI / 2, 1.28, 34, new Vector3(1, 2, 2), scene);
  const moonLight = new HemisphericLight("moonLight", new Vector3(-0.4, 1, -0.5), scene);
  moonLight.intensity = 0.5;
  moonLight.diffuse = Color3.FromHexString("#9fb4ff");
  moonLight.groundColor = Color3.FromHexString("#1a1f3a");

  const mats = new Map<string, StandardMaterial>();
  const mat = (hex: string, glow = false) => {
    let m = mats.get(hex + glow);
    if (!m) {
      m = new StandardMaterial(hex, scene);
      m.diffuseColor = Color3.FromHexString(hex);
      m.specularColor = Color3.Black();
      m.maxSimultaneousLights = 6;
      if (glow) {
        m.emissiveColor = m.diffuseColor.clone();
        m.disableLighting = true;
        m.fogEnabled = false;
      }
      mats.set(hex + glow, m);
    }
    return m;
  };
  const box = (w: number, h: number, d: number, color: string, x: number, y: number, z: number, glow = false): Mesh => {
    const m = MeshBuilder.CreateBox("b", { width: w, height: h, depth: d }, scene);
    m.material = mat(color, glow);
    m.position.set(x, y, z);
    return m;
  };
  const light = (color: string, x: number, y: number, z: number, intensity: number, range: number) => {
    const l = new PointLight("p", new Vector3(x, y, z), scene);
    l.diffuse = Color3.FromHexString(color);
    l.intensity = intensity;
    l.range = range;
    return l;
  };

  // ziemia i ulica
  box(220, 1, 220, "#26402f", 0, -0.5, 0);
  box(220, 0.1, 9, "#2b2e38", 0, 0.05, 12);
  for (let x = -60; x <= 60; x += 8) box(3, 0.05, 0.4, "#c9b458", x, 0.12, 12);

  // domy ze świecącymi oknami
  const house = (x: number, z: number, w: number, h: number, wall: string, roof: string) => {
    box(w, h, 7, wall, x, h / 2, z);
    box(w + 1, 1.2, 8, roof, x, h + 0.6, z);
    box(w * 0.6, 1.2, 5, roof, x, h + 1.8, z);
    box(1.8, 3.2, 0.2, "#5a3a22", x, 1.6, z - 3.55);
    for (let y = 2.6; y < h; y += 3.2)
      for (const dx of [-w / 2 + 1.7, w / 2 - 1.7]) box(1.6, 1.6, 0.2, "#ffd977", x + dx, y, z - 3.55, true);
  };
  house(-24, 22, 9, 7, "#8d5a4a", "#4b2d33");
  house(-11, 24, 8, 10, "#5d6f8f", "#2f3a55");
  house(3, 23, 10, 6.5, "#9a8a62", "#5b4630");
  house(17, 25, 8, 12, "#6d5a82", "#3b2f4d");
  house(30, 22, 9, 7, "#4f7d74", "#2c4742");
  for (let i = 0; i < 16; i++) {
    const h = 10 + ((i * 7) % 13);
    box(7, h, 6, "#1b2148", -64 + i * 8.6, h / 2, 48);
    for (let w = 0; w < 4; w++) box(0.8, 0.8, 0.1, "#ffcf6a", -65.5 + i * 8.6 + (w % 2) * 3, 3 + ((i + w * 3) % Math.floor(h - 3)), 44.9, true);
  }

  // drzewa i latarnie
  for (const [x, z] of [[-19, 3], [-27, 8], [20, 4], [27, 9], [-15, -5], [23, -4]]) {
    box(1, 3, 1, "#5a3d25", x, 1.5, z);
    box(4, 3, 4, "#1f5a3a", x, 4.2, z);
    box(2.4, 2, 2.4, "#246b45", x, 6.4, z);
  }
  for (const x of [-14, 12]) {
    box(0.4, 7, 0.4, "#3a3f4a", x, 3.5, 7);
    box(1.2, 0.8, 1.2, "#ffe7a3", x, 7.3, 7, true);
    light("#ffcf80", x, 6.8, 7, 0.9, 22);
  }

  // księżyc i gwiazdy
  const moon = MeshBuilder.CreateSphere("moon", { diameter: 7 }, scene);
  moon.material = mat("#f2f0d8", true);
  moon.position.set(-38, 30, 70);
  for (let i = 0; i < 140; i++) box(0.25, 0.25, 0.25, "#ffffff", ((i * 73) % 197) - 98, 12 + ((i * 37) % 45), 75 + (i % 5), true);

  // serwerownia: szafy na betonowej płycie
  box(13, 0.4, 7, "#555a66", 3, 0.2, 0);
  const leds: Mesh[] = [];
  for (const x of [2.6, 5.4, 8.2]) {
    box(2.4, 6, 2.2, "#2a2d34", x, 3.4, 0.4);
    for (let row = 0; row < 7; row++) {
      box(2, 0.5, 0.1, "#41454f", x, 1.2 + row * 0.75, -0.74);
      for (let k = 0; k < 3; k++) leds.push(box(0.18, 0.18, 0.1, k === 0 ? "#ff4b3e" : "#43e07a", x - 0.7 + k * 0.35, 1.2 + row * 0.75, -0.82, true));
    }
  }
  box(0.2, 2.6, 2, "#6b707c", 1.2, 1.6, -1.6).rotation.y = 0.7;
  const spark = light("#ffb347", 0.9, 3.4, -1.4, 0, 12);
  light("#8fa8ff", 3, 7, -5, 0.5, 20);
  light("#fff1d0", -3, 7, -6, 0.9, 16);
  const sparks = Array.from({ length: 14 }, () => box(0.14, 0.14, 0.14, "#ffd23f", 0, -5, 0, true));
  const velocity = sparks.map(() => new Vector3());

  // mechanik w kasku, z młotkiem, przodem do szaf
  const mechanic = new AvatarModel(scene, { ...DEFAULT_AVATAR, torso: "#e8762d", arms: "#f5cd30", legs: "#2b4c7e" });
  mechanic.root.position.set(-0.8, 0.4, -0.6);
  mechanic.root.rotation.y = -Math.PI / 2;
  mechanic.setTool({ model: "hammer", color: "#b8bcc2" });
  const helmet = MeshBuilder.CreateSphere("helmet", { diameter: 1.7, slice: 0.5 }, scene);
  helmet.material = mat("#ffd21f");
  helmet.parent = mechanic.root;
  helmet.position.y = 5.05;

  // przechodnie chodzą tam i z powrotem
  const walkers = (
    [
      ["#c4281c", "#27303f", -30, 30, 9.5, 3.4],
      ["#4b974b", "#6b4a2b", -26, 34, 14.5, 2.6],
      ["#8e44ad", "#1f2937", -20, 24, 17.5, 3],
      ["#0d69ac", "#a4bd47", -22, -8, -2, 2.2],
      ["#e84393", "#34495e", 13, 26, 1, 2.4],
    ] as const
  ).map(([torso, legs, from, to, z, speed], i) => {
    const model = new AvatarModel(scene, { ...DEFAULT_AVATAR, torso, legs });
    model.anim = "walk";
    return { model, from, to, z, speed, offset: i * 11 };
  });

  let t = 0;
  let nextHit = 0;
  engine.runRenderLoop(() => {
    const dt = Math.min(0.05, engine.getDeltaTime() / 1000);
    t += dt;
    for (const w of walkers) {
      const length = w.to - w.from;
      const d = (t * w.speed + w.offset) % (length * 2);
      const forward = d < length;
      w.model.root.position.set(forward ? w.from + d : w.to - (d - length), 0.1, w.z);
      w.model.root.rotation.y = forward ? -Math.PI / 2 : Math.PI / 2;
      w.model.update(dt);
    }
    if (t >= nextHit) {
      nextHit = t + 0.8;
      mechanic.playAction("swing");
      spark.intensity = 2.2;
      sparks.forEach((s, i) => {
        s.position.set(1.2, 3.2, -1);
        velocity[i].set(-Math.random() * 5, Math.random() * 6, (Math.random() - 0.5) * 6);
      });
    }
    mechanic.update(dt);
    spark.intensity = Math.max(0, spark.intensity - dt * 6);
    sparks.forEach((s, i) => {
      velocity[i].y -= 18 * dt;
      s.position.addInPlace(velocity[i].scale(dt));
    });
    leds.forEach((led, i) => led.setEnabled(Math.sin(t * (2 + (i % 5)) + i * 1.7) > -0.2));
    // pion (telefon): kamera dalej, żeby serwery się zmieściły
    cam.radius = 34 * Math.max(1, 1.25 / engine.getAspectRatio(cam));
    cam.alpha = -Math.PI / 2 + Math.sin(t * 0.12) * 0.22;
    scene.render();
  });
  const resize = () => engine.resize();
  window.addEventListener("resize", resize);
  return () => {
    window.removeEventListener("resize", resize);
    scene.dispose();
    engine.dispose();
  };
}
