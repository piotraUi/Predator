// Tło ekranu przerwy: nocne miasteczko, spacerujące postacie i mechanik przy serwerach.
// Wszystko powstaje w kodzie i jest rysowane silnikiem Apex (moduł pobierany zawczasu, bo w czasie awarii serwer już nie działa).
import { DEFAULT_AVATAR } from "../../../shared/catalog.ts";
import { ApexAvatar } from "../apex/avatar.ts";
import { MAT, rgb } from "../apex/renderer.ts";
import { rotY, type V3 } from "../apex/math.ts";
import { apexStage, orbitEye } from "../apex/stage.ts";
import { loadWear } from "../engine/wearMesh.ts";

void loadWear();

const ID = [1, 0, 0, 0, 1, 0, 0, 0, 1];
type Box = [size: V3, color: string, pos: V3, glow: boolean];

/** nieruchome klocki miasteczka (liczone raz) */
function town(): Box[] {
  const list: Box[] = [];
  const box = (w: number, h: number, d: number, color: string, x: number, y: number, z: number, glow = false) => list.push([[w, h, d], color, [x, y, z], glow]);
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
    for (let y = 2.6; y < h; y += 3.2) for (const dx of [-w / 2 + 1.7, w / 2 - 1.7]) box(1.6, 1.6, 0.2, "#ffd977", x + dx, y, z - 3.55, true);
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
  }
  // gwiazdy
  for (let i = 0; i < 140; i++) box(0.25, 0.25, 0.25, "#ffffff", ((i * 73) % 197) - 98, 12 + ((i * 37) % 45), 75 + (i % 5), true);
  // serwerownia: szafy na betonowej płycie
  box(13, 0.4, 7, "#555a66", 3, 0.2, 0);
  for (const x of [2.6, 5.4, 8.2]) {
    box(2.4, 6, 2.2, "#2a2d34", x, 3.4, 0.4);
    for (let row = 0; row < 7; row++) box(2, 0.5, 0.1, "#41454f", x, 1.2 + row * 0.75, -0.74);
  }
  return list;
}

export function startDownScene(canvas: HTMLCanvasElement): () => void {
  const stage = apexStage(canvas, (r) => {
    r.setSky("#0b1030", { top: "#070a22", horizon: "#16204a", bottom: "#0b1030", fog: "#0b1030", tint: "#9fb4ff", ground: "#1a1f3a", light: 0.75, stars: false } as never);
    r.setLight(1, 260);
    r.extent = 40;
    r.followShadows([0, 0, 4]);
    const still = town();

    // mechanik w kasku, z młotkiem, przodem do szaf
    const mechanic = new ApexAvatar(r, { ...DEFAULT_AVATAR, torso: "#e8762d", arms: "#f5cd30", legs: "#2b4c7e" });
    mechanic.x = -0.8;
    mechanic.y = 0.4;
    mechanic.z = -0.6;
    mechanic.ry = -Math.PI / 2;
    mechanic.setTool({ model: "hammer", color: "#b8bcc2" });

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
      const model = new ApexAvatar(r, { ...DEFAULT_AVATAR, torso, legs });
      model.anim = "walk";
      return { model, from, to, z, speed, offset: i * 11 };
    });

    const sparks = Array.from({ length: 14 }, () => ({ p: [0, -5, 0] as V3, v: [0, 0, 0] as V3 }));
    let t = 0;
    let nextHit = 0;
    let flash = 0;

    return (dt) => {
      t += dt;
      for (const [size, color, pos, glow] of still) r.drawBox("box", ID, pos, size, rgb(color), 1, glow ? MAT.neon : MAT.plastic);
      r.drawBox("sphere", ID, [-26, 25, 50], [5.5, 5.5, 5.5], rgb("#f2f0d8"), 1, MAT.neon);
      r.drawBox("box", rotY(0.7), [1.2, 1.6, -1.6], [0.2, 2.6, 2], rgb("#6b707c"));

      for (const w of walkers) {
        const length = w.to - w.from;
        const d = (t * w.speed + w.offset) % (length * 2);
        const forward = d < length;
        w.model.x = forward ? w.from + d : w.to - (d - length);
        w.model.y = 0.1;
        w.model.z = w.z;
        w.model.ry = forward ? -Math.PI / 2 : Math.PI / 2;
        w.model.update(dt);
        w.model.draw();
      }
      if (t >= nextHit) {
        nextHit = t + 0.8;
        mechanic.playAction("swing");
        flash = 2.2;
        for (const s of sparks) {
          s.p = [1.2, 3.2, -1];
          s.v = [-Math.random() * 5, Math.random() * 6, (Math.random() - 0.5) * 6];
        }
      }
      mechanic.update(dt);
      mechanic.draw();
      r.drawBox("hemi", ID, [mechanic.x, mechanic.y + 5.35, mechanic.z], [1.7, 1, 1.7], rgb("#ffd21f"));
      flash = Math.max(0, flash - dt * 6);
      for (const s of sparks) {
        s.v[1] -= 18 * dt;
        for (let i = 0; i < 3; i++) s.p[i] += s.v[i] * dt;
        r.drawBox("box", ID, [s.p[0], s.p[1], s.p[2]], [0.14, 0.14, 0.14], rgb("#ffd23f"), 1, MAT.neon);
      }
      // diody szaf mrugają
      let led = 0;
      for (const x of [2.6, 5.4, 8.2])
        for (let row = 0; row < 7; row++)
          for (let k = 0; k < 3; k++, led++)
            if (Math.sin(t * (2 + (led % 5)) + led * 1.7) > -0.2)
              r.drawBox("box", ID, [x - 0.7 + k * 0.35, 1.2 + row * 0.75, -0.82], [0.18, 0.18, 0.1], rgb(k === 0 ? "#ff4b3e" : "#43e07a"), 1, MAT.neon);

      for (const x of [-14, 12]) r.addLight({ pos: [x, 6.8, 7], color: rgb("#ffcf80"), intensity: 0.9, range: 22 });
      r.addLight({ pos: [3, 7, -5], color: rgb("#8fa8ff"), intensity: 0.5, range: 20 });
      r.addLight({ pos: [-3, 7, -6], color: rgb("#fff1d0"), intensity: 0.9, range: 16 });
      if (flash > 0) r.addLight({ pos: [0.9, 3.4, -1.4], color: rgb("#ffb347"), intensity: flash, range: 12 });

      // pion (telefon): kamera dalej, żeby serwery się zmieściły
      const radius = 34 * Math.max(1, (1.25 * canvas.height) / canvas.width);
      const target: V3 = [1, 2, 2];
      return { eye: orbitEye({ alpha: -Math.PI / 2 + Math.sin(t * 0.12) * 0.22, beta: 1.28, radius, target }), target, fov: 0.8, near: 0.5, far: 300 };
    };
  });
  return () => stage.dispose();
}
