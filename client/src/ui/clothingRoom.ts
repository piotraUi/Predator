// Przymierzalnia na ekranie awatara - cały pokój powstaje w kodzie (klocki + tekstury z canvas),
// bez zewnętrznych modeli i obrazków, więc działa offline i nic nie dokłada do rozmiaru aplikacji.
// Rysuje ją silnik Apex: pokój jest dorysowywany co klatkę (jak awatar).
import { CATALOG } from "../../../shared/catalog.ts";
import { clothCanvas } from "../engine/clothes.ts";
import { MAT, rgb, type ApexRenderer, type Look } from "../apex/renderer.ts";
import { apply3, mul3, rotX, rotY, rotZ, type V3 } from "../apex/math.ts";

const ID = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const WALL_Z = 6;
const SIDE_X = 13;
/** lustro: środek szyby, obrót stojaka i kierunek, w który patrzy */
const MIRROR_ROT = rotY(-0.4);
const MIRROR: V3 = [-3.7, 3.4, 4.9];
const MIRROR_N: V3 = apply3(MIRROR_ROT, [0, 0, -1]);

function canvas2d(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  return c;
}

/** Tworzy pokój. Podłoga jest na y = 0, środek (miejsce gracza) w (0, 0, 0), przód to -z. */
export function createClothingRoom(r: ApexRenderer) {
  r.setSky("#3b2f45", null);
  r.setSunDir([0.3, 0.75, -0.6]);
  r.setLight(1.05, 0);
  r.extent = 20;
  r.followShadows([0, 2, 1]);

  const tex = (w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, repeat = false) => r.makeTexture(canvas2d(w, h, draw), repeat);
  const planks = tex(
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
    true,
  );
  const stripes = tex(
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
    true,
  );
  const rug = tex(256, 256, (c) => {
    for (const [radius, color] of [[128, "#6d2f52"], [112, "#f0d8a8"], [104, "#8e3f66"], [60, "#a85078"]] as const) {
      c.fillStyle = color;
      c.beginPath();
      c.arc(128, 128, radius, 0, Math.PI * 2);
      c.fill();
    }
  });
  const shade = tex(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 8, 64, 64, 64);
    g.addColorStop(0, "rgba(0,0,0,0.55)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
  const sign = tex(512, 128, (c) => {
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
  // wieszak z ubraniami z katalogu: przód koszulki to lewa góra płótna (układ przy clothCanvas)
  const hung = CATALOG.filter((i) => i.type === "shirt" && i.cloth)
    .slice(0, 7)
    .map((item) => {
      const full = clothCanvas("shirt", item.cloth!, "#d9c3b0");
      return tex(full.width / 2, (full.height * 2) / 3, (c) => c.drawImage(full, 0, 0));
    });

  const box = (w: number, h: number, d: number, color: string, x: number, y: number, z: number, rot = ID) =>
    r.drawBox("box", rot, [x, y, z], [w, h, d], rgb(color));
  const cyl = (dia: number, h: number, color: string, x: number, y: number, z: number, rot = ID, top = 1) =>
    r.drawBox(top === 1 ? "cylinder" : `frustum:${top}`, rot, [x, y, z], [dia, h, dia], rgb(color));
  const ball = (dia: number, color: string, x: number, y: number, z: number, material: number = MAT.plastic) =>
    r.drawBox("sphere", ID, [x, y, z], [dia, dia, dia], rgb(color), 1, material);
  /** grupa przesunięta i obrócona wokół pionu: punkt lokalny -> świat */
  const group = (x: number, z: number, ry: number) => {
    const rot = rotY(ry);
    return {
      rot,
      at: (lx: number, ly: number, lz: number): V3 => {
        const p = apply3(rot, [lx, ly, lz]);
        return [x + p[0], ly, z + p[2]];
      },
    };
  };

  const PANEL = "#7b5168", TRIM = "#f4ece4", METAL = "#c9ccd4", WOOD = "#8a5a3c";

  /** `inMirror` = rysujemy odbicie: bez tylnej ściany i rzeczy przy niej (są za plecami lustra) */
  function draw(inMirror = false) {
    // ---------- podłoga i ściany ----------
    r.drawBox("box", ID, [0, -0.2, WALL_Z - 20], [SIDE_X * 2, 0.4, 40], [1, 1, 1], 1, MAT.plastic, planks, 8.6);
    const wall = (width: number, x: number, z: number, ry: number) => {
      const g = group(x, z, ry);
      r.drawBox("box", g.rot, g.at(0, 10, 0.2), [width, 20, 0.4], [1, 1, 1], 1, MAT.plastic, stripes, 1.9);
      for (const [h, d, color, y, lz] of [[2.2, 0.2, PANEL, 1.1, -0.05], [0.22, 0.32, TRIM, 2.3, -0.08], [0.3, 0.34, TRIM, 0.15, -0.09], [0.3, 0.34, TRIM, 10.2, -0.09]] as const) {
        const p = g.at(0, y, lz);
        box(width, h, d, color, p[0], p[1], p[2], g.rot);
      }
    };
    if (!inMirror) wall(SIDE_X * 2, 0, WALL_Z, 0);
    wall(40, -SIDE_X, WALL_Z - 20, -Math.PI / 2);
    wall(40, SIDE_X, WALL_Z - 20, Math.PI / 2);
    // ściana za kamerą - widać ją tylko w lustrze
    if (inMirror) box(SIDE_X * 2, 20, 0.2, "#e9c9c4", 0, 10, -13);

    // ---------- dywan i miękki cień pod graczem ----------
    r.drawDecal(rug, rotX(Math.PI / 2), [0, 0.012, 0], 7.2, 7.2);
    r.drawDecal(shade, rotX(Math.PI / 2), [0, 0.025, 0], 3.6, 3.6);

    if (!inMirror) {
      // ---------- stojące lustro (rama i żarówki; szybę dorysowuje mirror) ----------
      const g = group(MIRROR[0], MIRROR[2], -0.4);
      const frame = g.at(0, 3.4, 0.15);
      box(3.4, 6.4, 0.2, "#d8ab4e", frame[0], frame[1], frame[2], g.rot);
      for (let i = 0; i < 6; i++)
        for (const side of [-1.6, 1.6]) {
          const p = g.at(side, 0.9 + i * 1.05, 0);
          ball(0.24, "#fff3c4", p[0], p[1], p[2], MAT.neon);
        }

      // ---------- przymierzalnia z zasłoną ----------
      const BX = -7.6;
      box(0.2, 7.2, 3, WOOD, BX - 2.1, 3.6, 4.5);
      box(0.2, 7.2, 3, WOOD, BX + 2.1, 3.6, 4.5);
      box(4.4, 0.2, 3, WOOD, BX, 7.3, 4.5);
      box(4, 7, 0.05, "#4a3140", BX, 3.5, 5.9);
      cyl(0.14, 4.2, METAL, BX, 6.9, 3.15, rotZ(Math.PI / 2));
      // fałdy zasłony
      for (let i = 0; i < 8; i++) cyl(0.34, 6.6, i % 2 ? "#9c2237" : "#b1283f", BX - 1.85 + i * 0.27, 3.55, 3.15 + (i % 2 ? 0.1 : -0.06));

      // ---------- półki z pudełkami, kapelusze ----------
      const colors = ["#3a86ff", "#f5cd30", "#2ecc71", "#e63946", "#8e44ad", "#ff8c00"];
      [4.7, 6.4].forEach((y, row) => {
        box(4.6, 0.16, 0.9, WOOD, 3.4, y + 1, WALL_Z - 0.5);
        for (let i = 0; i < 4; i++) {
          const h = 0.45 + ((i + row) % 3) * 0.18;
          box(0.8, h, 0.65, colors[(i + row * 4) % colors.length], 1.8 + i * 1.08, y + 1.08 + h / 2, WALL_Z - 0.5);
          box(0.88, 0.12, 0.72, TRIM, 1.8 + i * 1.08, y + 1.08 + h, WALL_Z - 0.5);
        }
      });
      cyl(1, 0.12, "#2b2b33", -6.2, 8.2, WALL_Z - 0.5);
      cyl(0.65, 0.75, "#2b2b33", -6.2, 8.6, WALL_Z - 0.5);
      box(3, 0.16, 0.9, WOOD, -6.8, 8.05, WALL_Z - 0.5);
      cyl(0.8, 0.5, "#e63946", -7.5, 8.4, WALL_Z - 0.5, ID, 0.2);

      // szyld
      r.drawDecal(sign, ID, [MIRROR[0], 7.5, WALL_Z - 0.15], 4.4, 1.1);
    }

    // ---------- wieszak ----------
    const rack = group(5.6, 3.6, 0.25);
    for (const x of [-2.3, 2.3]) {
      const p = rack.at(x, 2.6, 0);
      cyl(0.16, 5.2, METAL, p[0], p[1], p[2]);
      box(0.25, 0.16, 1.6, METAL, p[0], 0.1, p[2], rack.rot);
    }
    const bar = rack.at(0, 5.2, 0);
    cyl(0.14, 4.8, METAL, bar[0], bar[1], bar[2], mul3(rack.rot, rotZ(Math.PI / 2)));
    // ubrania wiszą pod kątem, żeby było widać przody
    const turn = mul3(rack.rot, rotY(1));
    hung.forEach((t, i) => {
      const x = -1.95 + i * 0.65;
      const hook = rack.at(x, 5, 0), wood = rack.at(x, 4.77, 0), cloth = rack.at(x, 3.82, 0);
      cyl(0.05, 0.4, METAL, hook[0], hook[1], hook[2]);
      box(1.35, 0.1, 0.12, WOOD, wood[0], wood[1], wood[2], turn);
      r.drawBox("box", turn, cloth, [1.5, 1.8, 0.14], [1, 1, 1], 1, MAT.plastic, t, -1);
    });

    // ---------- kwiat w donicy i pufa ----------
    cyl(0.9, 1, "#c4663f", 9.6, 0.5, 4.2, ID, 1.33);
    ball(1.5, "#2f8f57", 9.6, 1.7, 4.2);
    ball(1.1, "#2f8f57", 9.2, 2.5, 4.3);
    ball(0.9, "#2f8f57", 10, 2.8, 4.1);
    cyl(1.7, 0.7, "#2f6f7a", 4.6, 0.55, 1.2);
    cyl(1.8, 0.2, "#3d8b96", 4.6, 0.98, 1.2);
    cyl(1.3, 0.22, WOOD, 4.6, 0.11, 1.2);
  }

  // ---------- odbicie w lustrze ----------
  // druga kamera po drugiej stronie szyby; jej obraz (odwrócony w poziomie) nakładamy na lustro
  const reflection = canvas2d(256, 512, (c) => ((c.fillStyle = "#3b2f45"), c.fillRect(0, 0, 256, 512)));
  let glass = r.makeTexture(reflection);
  let tick = 0;

  /** co klatkę przed `draw`: odświeża obraz w lustrze (co drugą klatkę); `drawOthers` rysuje postać */
  function mirror(eye: V3, drawOthers: () => void) {
    if (tick++ % 2 === 0) {
      const side = (eye[0] - MIRROR[0]) * MIRROR_N[0] + (eye[2] - MIRROR[2]) * MIRROR_N[2];
      const from: V3 = [eye[0] - 2 * side * MIRROR_N[0], eye[1], eye[2] - 2 * side * MIRROR_N[2]];
      const dist = Math.hypot(MIRROR[0] - from[0], MIRROR[1] - from[1], MIRROR[2] - from[2]);
      const look: Look = { eye: from, target: MIRROR, fov: 2 * Math.atan(3 / dist), near: 0.5, far: 80 };
      draw(true);
      drawOthers();
      // bez cieni i poświaty: inaczej przebieg lustra (bez szafy i tylnej ściany) nadpisywał mapę cieni
      // głównego widoku i światło przy przymierzalni migało; przy okazji odbicie jest dużo tańsze
      const { shadows, bloom } = r;
      r.shadows = r.bloom = false;
      r.render(look);
      r.shadows = shadows;
      r.bloom = bloom;
      const ctx = reflection.getContext("2d")!;
      const sw = Math.min(r.canvas.width, r.canvas.height / 2);
      ctx.setTransform(-1, 0, 0, 1, 256, 0);
      ctx.drawImage(r.canvas, (r.canvas.width - sw) / 2, 0, sw, r.canvas.height, 0, 0, 256, 512);
      r.deleteTexture(glass);
      glass = r.makeTexture(reflection);
    }
    r.drawDecal(glass, MIRROR_ROT, [MIRROR[0] + MIRROR_N[0] * 0.01, MIRROR[1], MIRROR[2] + MIRROR_N[2] * 0.01], 3, 6);
  }

  return { draw: () => draw(), mirror };
}
