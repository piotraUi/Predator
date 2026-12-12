// Przymierzalnia na ekranie awatara - butik z podium, łukiem ze świetlną obręczą, lustrem, wieszakami,
// manekinami i lampami. Cały pokój powstaje w kodzie (klocki + tekstury z canvas), bez zewnętrznych modeli
// i obrazków, więc działa offline i nic nie dokłada do rozmiaru aplikacji. Rysuje ją silnik Apex: pokój jest
// dorysowywany co klatkę (jak awatar). Trzy nastroje oświetlenia: dzień, wieczór i jasne studio.
import { CATALOG } from "../../../shared/catalog.ts";
import { clothCanvas } from "../engine/clothes.ts";
import { MAT, rgb, type ApexRenderer, type Look } from "../apex/renderer.ts";
import { apply3, mul3, rotX, rotY, rotZ, type V3 } from "../apex/math.ts";

const ID = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const WALL_Z = 6;
const SIDE_X = 13;
const WALL_H = 14;
/** wysokość blatu podium - na nim stoi postać */
export const PODIUM_Y = 0.5;
/** lustro: środek szyby, obrót stojaka i kierunek, w który patrzy */
const MIRROR_RY = -0.55;
const MIRROR_ROT = rotY(MIRROR_RY);
const MIRROR: V3 = [-6.4, 3.6, 3.2];
const MIRROR_N: V3 = apply3(MIRROR_ROT, [0, 0, -1]);

/** nastrój oświetlenia: kolory ścian, podłogi, neonu i lamp */
export interface Mood {
  name: string;
  sky: string;
  light: number;
  wall: string;
  niche: string;
  slat: string;
  floor: string;
  podium: string;
  neon: string;
  lamp: string;
  accent: string;
  /** siła reflektora nad podium i lamp */
  spot: number;
  glow: number;
}
export const MOODS: Mood[] = [
  {
    name: "Dzień",
    sky: "#3a3240", light: 1.05,
    wall: "#efe4d8", niche: "#d7c0ad", slat: "#b98a62", floor: "#f2ece4", podium: "#f7f3ee",
    neon: "#ffd9a0", lamp: "#fff1d6", accent: "#c7835a", spot: 1.1, glow: 0.45,
  },
  {
    name: "Wieczór",
    sky: "#1b1424", light: 0.62,
    wall: "#4a3a5e", niche: "#2a2038", slat: "#7a5238", floor: "#b9aab8", podium: "#3b2f4a",
    neon: "#ff5fb0", lamp: "#ffc46b", accent: "#6fd6ff", spot: 1.8, glow: 1.0,
  },
  {
    name: "Studio",
    sky: "#c9d2dc", light: 1.2,
    wall: "#eef2f6", niche: "#d5dee8", slat: "#c8ccd2", floor: "#ffffff", podium: "#ffffff",
    neon: "#8fd8ff", lamp: "#ffffff", accent: "#5b8def", spot: 0.8, glow: 0.3,
  },
];

function canvas2d(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  return c;
}

/** prosty pseudolosowy ciąg - te same żyłki marmuru przy każdym otwarciu */
function rand(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

/** Tworzy pokój. Podłoga jest na y = 0, środek (miejsce gracza) w (0, 0, 0), przód to -z. */
export function createClothingRoom(r: ApexRenderer) {
  let mood = MOODS[0];
  const applyMood = () => {
    r.setSky(mood.sky, null);
    r.setLight(mood.light, 0);
  };
  r.setSunDir([0.15, 0.85, -0.5]);
  applyMood();
  r.extent = 22;
  r.followShadows([0, 2, 1]);

  const tex = (w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, repeat = false) => r.makeTexture(canvas2d(w, h, draw), repeat);
  // jasne, prawie szare tekstury - kolor nadaje nastrój (tekstura x kolor)
  const marble = tex(
    256,
    256,
    (c) => {
      c.fillStyle = "#f4f2ef";
      c.fillRect(0, 0, 256, 256);
      const rnd = rand(7);
      c.strokeStyle = "rgba(120,110,105,0.16)";
      for (let i = 0; i < 9; i++) {
        c.lineWidth = 1 + rnd() * 2;
        c.beginPath();
        let x = rnd() * 256, y = rnd() * 256;
        c.moveTo(x, y);
        for (let k = 0; k < 6; k++) c.lineTo((x += (rnd() - 0.3) * 60), (y += (rnd() - 0.5) * 60));
        c.stroke();
      }
      // fugi płyt 2x2
      c.fillStyle = "rgba(90,80,75,0.35)";
      c.fillRect(0, 0, 256, 2);
      c.fillRect(0, 0, 2, 256);
      c.fillRect(0, 127, 256, 2);
      c.fillRect(127, 0, 2, 256);
    },
    true,
  );
  const plaster = tex(
    128,
    128,
    (c) => {
      c.fillStyle = "#f7f6f4";
      c.fillRect(0, 0, 128, 128);
      const rnd = rand(3);
      for (let i = 0; i < 260; i++) {
        c.fillStyle = `rgba(${rnd() > 0.5 ? "255,255,255" : "120,110,100"},0.07)`;
        c.fillRect(rnd() * 128, rnd() * 128, 2 + rnd() * 4, 2 + rnd() * 4);
      }
    },
    true,
  );
  const wood = tex(
    64,
    256,
    (c) => {
      c.fillStyle = "#e8e2dc";
      c.fillRect(0, 0, 64, 256);
      c.strokeStyle = "rgba(80,50,30,0.18)";
      for (let x = 4; x < 64; x += 7) {
        c.lineWidth = 1 + (x % 3);
        c.beginPath();
        c.moveTo(x, 0);
        c.bezierCurveTo(x + 4, 80, x - 4, 170, x + 2, 256);
        c.stroke();
      }
    },
    true,
  );
  const rug = tex(256, 256, (c) => {
    for (const [radius, color] of [[128, "#2d2735"], [120, "#e8d3a8"], [114, "#3d3348"], [80, "#4b3f5a"], [76, "#e8d3a8"], [72, "#463a55"]] as const) {
      c.fillStyle = color;
      c.beginPath();
      c.arc(128, 128, radius, 0, Math.PI * 2);
      c.fill();
    }
    c.strokeStyle = "rgba(232,211,168,0.55)";
    c.lineWidth = 3;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      c.beginPath();
      c.moveTo(128 + Math.cos(a) * 84, 128 + Math.sin(a) * 84);
      c.lineTo(128 + Math.cos(a) * 110, 128 + Math.sin(a) * 110);
      c.stroke();
    }
  });
  const shade = tex(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 8, 64, 64, 64);
    g.addColorStop(0, "rgba(0,0,0,0.5)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
  const signTex = (bg: string, fg: string) =>
    tex(512, 128, (c) => {
      c.fillStyle = bg;
      c.fillRect(0, 0, 512, 128);
      c.fillStyle = fg;
      c.font = "bold 60px sans-serif";
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText("PRZYMIERZALNIA", 256, 58, 470);
      c.fillRect(150, 102, 212, 4);
    });
  const signs = [signTex("#3a2e2a", "#f6e3c2"), signTex("#1d1628", "#ff9bd0"), signTex("#ffffff", "#2b3440")];
  // plakat na ścianie za kamerą (widać go tylko w lustrze)
  const poster = tex(256, 384, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 384);
    g.addColorStop(0, "#ff8fb1");
    g.addColorStop(1, "#7a5cff");
    c.fillStyle = g;
    c.fillRect(0, 0, 256, 384);
    c.fillStyle = "#ffffff";
    c.font = "bold 44px sans-serif";
    c.textAlign = "center";
    c.fillText("NOWA", 128, 150);
    c.fillText("KOLEKCJA", 128, 205, 230);
    c.fillRect(70, 230, 116, 6);
  });
  // wieszaki z ubraniami z katalogu: przód koszulki to lewa góra płótna (układ przy clothCanvas)
  const shirts = CATALOG.filter((i) => i.type === "shirt" && i.cloth);
  const hung = shirts.slice(0, 12).map((item) => {
    const full = clothCanvas("shirt", item.cloth!, "#d9c3b0");
    return tex(full.width / 2, (full.height * 2) / 3, (c) => c.drawImage(full, 0, 0));
  });

  const box = (w: number, h: number, d: number, color: string, x: number, y: number, z: number, rot = ID, material: number = MAT.plastic) =>
    r.drawBox("box", rot, [x, y, z], [w, h, d], rgb(color), 1, material);
  const cyl = (dia: number, h: number, color: string, x: number, y: number, z: number, rot = ID, top = 1, material: number = MAT.plastic) =>
    r.drawBox(top === 1 ? "cylinder" : `frustum:${top}`, rot, [x, y, z], [dia, h, dia], rgb(color), 1, material);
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

  const METAL = "#c9ccd4", GOLD = "#d8ab4e", DARK = "#2b2b33";
  const FACING = rotX(Math.PI / 2);

  /** wieszak na kółkach z koszulkami; `from` = od której koszulki z listy */
  function rack(x: number, z: number, ry: number, from: number, count: number) {
    const g = group(x, z, ry);
    for (const lx of [-2.2, 2.2]) {
      const p = g.at(lx, 2.6, 0);
      cyl(0.16, 5.2, METAL, p[0], p[1], p[2], ID, 1, MAT.metal);
      const foot = g.at(lx, 0.12, 0);
      box(0.25, 0.14, 1.6, METAL, foot[0], foot[1], foot[2], g.rot, MAT.metal);
    }
    const bar = g.at(0, 5.2, 0);
    cyl(0.14, 4.7, METAL, bar[0], bar[1], bar[2], mul3(g.rot, rotZ(Math.PI / 2)), 1, MAT.metal);
    // ubrania wiszą pod kątem, żeby było widać przody
    const turn = mul3(g.rot, rotY(1));
    for (let i = 0; i < count && hung.length; i++) {
      const t = hung[(from + i) % hung.length];
      const lx = -1.85 + i * (3.7 / Math.max(1, count - 1));
      const hook = g.at(lx, 5.02, 0), hanger = g.at(lx, 4.78, 0), cloth = g.at(lx, 3.84, 0);
      cyl(0.05, 0.4, METAL, hook[0], hook[1], hook[2]);
      box(1.35, 0.1, 0.12, mood.slat, hanger[0], hanger[1], hanger[2], turn);
      r.drawBox("box", turn, cloth, [1.5, 1.8, 0.14], [1, 1, 1], 1, MAT.plastic, t, -1);
    }
  }

  /** manekin w ubraniu z katalogu (głowa-kula, tułów z koszulką, stojak) */
  function mannequin(x: number, z: number, ry: number, shirt: number, pants: string) {
    const g = group(x, z, ry);
    const base = g.at(0, 0.08, 0);
    cyl(1.4, 0.16, DARK, base[0], base[1], base[2]);
    const pole = g.at(0, 1.3, 0);
    cyl(0.12, 2.4, METAL, pole[0], pole[1], pole[2], ID, 1, MAT.metal);
    const hips = g.at(0, 2.7, 0);
    box(1.9, 0.9, 0.95, pants, hips[0], hips[1], hips[2], g.rot);
    const torso = g.at(0, 3.95, 0);
    const t = hung[shirt % Math.max(1, hung.length)];
    if (t) r.drawBox("box", g.rot, torso, [2, 1.9, 1], [1, 1, 1], 1, MAT.plastic, t, -1);
    else box(2, 1.9, 1, "#e0e0e0", torso[0], torso[1], torso[2], g.rot);
    const neck = g.at(0, 5.05, 0);
    cyl(0.4, 0.3, "#efe6dc", neck[0], neck[1], neck[2]);
    const head = g.at(0, 5.75, 0);
    ball(1.15, "#efe6dc", head[0], head[1], head[2]);
  }

  /** roślina w donicy */
  function plant(x: number, z: number, s = 1) {
    cyl(1.1 * s, 1.2 * s, mood.accent, x, 0.6 * s, z, ID, 1.25);
    cyl(1.25 * s, 0.12 * s, "#ffffff", x, 1.22 * s, z);
    for (const [dx, dy, dz, d] of [[0, 2, 0, 1.6], [-0.5, 2.8, 0.1, 1.2], [0.5, 3.1, -0.1, 1], [0.1, 3.7, 0, 0.8]] as const)
      ball(d * s, "#3d8b57", x + dx * s, dy * s, z + dz * s);
  }

  /** lampa wisząca: przewód, klosz i świecąca żarówka */
  function pendant(x: number, y: number, z: number) {
    cyl(0.04, WALL_H - y, DARK, x, (WALL_H + y) / 2, z);
    cyl(1.3, 0.9, mood.accent, x, y, z, ID, 0.35);
    ball(0.5, mood.lamp, x, y - 0.4, z, MAT.neon);
  }

  /** `inMirror` = rysujemy odbicie: bez tylnej ściany i rzeczy przy niej (są za plecami lustra) */
  function draw(inMirror = false) {
    const t = performance.now() / 1000;
    // ---------- podłoga i ściany ----------
    r.drawBox("box", ID, [0, -0.2, WALL_Z - 20], [SIDE_X * 2, 0.4, 40], rgb(mood.floor), 1, MAT.plastic, marble, 4);
    const wall = (width: number, x: number, z: number, ry: number) => {
      const g = group(x, z, ry);
      r.drawBox("box", g.rot, g.at(0, WALL_H / 2, 0.2), [width, WALL_H, 0.4], rgb(mood.wall), 1, MAT.plastic, plaster, 3);
      const skirt = g.at(0, 0.2, -0.04);
      box(width, 0.4, 0.3, mood.niche, skirt[0], skirt[1], skirt[2], g.rot);
      const crown = g.at(0, WALL_H - 0.2, -0.05);
      box(width, 0.4, 0.34, "#ffffff", crown[0], crown[1], crown[2], g.rot);
    };
    if (!inMirror) wall(SIDE_X * 2, 0, WALL_Z, 0);
    wall(40, -SIDE_X, WALL_Z - 20, -Math.PI / 2);
    wall(40, SIDE_X, WALL_Z - 20, Math.PI / 2);
    // ściana za kamerą - widać ją tylko w lustrze: drzwi i plakaty
    if (inMirror) {
      box(SIDE_X * 2, WALL_H, 0.2, mood.wall, 0, WALL_H / 2, -14);
      box(3.6, 7.2, 0.3, mood.slat, 4, 3.6, -13.8);
      ball(0.3, GOLD, 5.2, 3.5, -13.6, MAT.metal);
      r.drawDecal(poster, rotY(Math.PI), [-4, 5, -13.85], 2.6, 3.9);
      r.drawDecal(poster, rotY(Math.PI), [-8, 5, -13.85], 2.6, 3.9);
    }

    if (!inMirror) {
      // ---------- łuk za podium ze świetlną obręczą ----------
      box(8.4, 9.4, 0.12, mood.niche, 0, 4.7, WALL_Z - 0.08);
      r.drawBox("cylinder", FACING, [0, 9.4, WALL_Z - 0.08], [8.4, 0.12, 8.4], rgb(mood.niche));
      // obręcz pulsuje delikatnie
      const pulse = 0.85 + 0.15 * Math.sin(t * 1.6);
      const neon = rgb(mood.neon);
      r.drawBox("torus:0.035", FACING, [0, 6.3, WALL_Z - 0.3], [7.6, 7.6, 7.6], [neon[0] * pulse, neon[1] * pulse, neon[2] * pulse], 1, MAT.neon);
      // szyld nad łukiem
      r.drawDecal(signs[MOODS.indexOf(mood)] ?? signs[0], ID, [0, 12.2, WALL_Z - 0.15], 5.6, 1.4);

      // ---------- drewniane listwy po bokach łuku ----------
      for (const side of [-1, 1])
        for (let i = 0; i < 12; i++) {
          const x = side * (5 + i * 0.62);
          r.drawBox("box", ID, [x, WALL_H / 2, WALL_Z - 0.12], [0.34, WALL_H - 0.8, 0.2], rgb(mood.slat), 1, MAT.plastic, wood, 2);
        }

      // ---------- półki na prawej ścianie: pudełka i czapki ----------
      const colors = ["#3a86ff", "#f5cd30", "#2ecc71", "#e63946", "#8e44ad", "#ff8c00"];
      [3.4, 5.6, 7.8].forEach((y, row) => {
        box(4.8, 0.16, 1.1, "#ffffff", 9.4, y, WALL_Z - 0.75);
        for (let i = 0; i < 4; i++) {
          const x = 7.6 + i * 1.2;
          if ((i + row) % 3 === 2) {
            // czapka na główce
            ball(0.7, "#efe6dc", x, y + 0.45, WALL_Z - 0.75);
            cyl(0.78, 0.36, colors[(i + row * 2) % colors.length], x, y + 0.75, WALL_Z - 0.75, ID, 0.8);
            box(0.5, 0.06, 0.5, colors[(i + row * 2) % colors.length], x, y + 0.6, WALL_Z - 1.15);
          } else {
            const h = 0.45 + ((i + row) % 3) * 0.2;
            box(0.9, h, 0.75, colors[(i + row * 4) % colors.length], x, y + 0.08 + h / 2, WALL_Z - 0.75);
            box(0.96, 0.1, 0.8, "#ffffff", x, y + 0.08 + h, WALL_Z - 0.75);
          }
        }
      });

      // ---------- przymierzalnia z zasłoną w lewym rogu ----------
      const BX = -10.2;
      box(0.2, 8, 3, mood.slat, BX - 2.1, 4, WALL_Z - 1.5);
      box(0.2, 8, 3, mood.slat, BX + 2.1, 4, WALL_Z - 1.5);
      box(4.4, 0.3, 3, mood.slat, BX, 8.1, WALL_Z - 1.5);
      cyl(0.14, 4.2, METAL, BX, 7.6, WALL_Z - 2.9, rotZ(Math.PI / 2), 1, MAT.metal);
      // fałdy zasłony (lekko falują)
      for (let i = 0; i < 9; i++)
        cyl(0.34, 7.2, i % 2 ? "#7c2340" : "#93294c", BX - 1.9 + i * 0.47, 3.85, WALL_Z - 2.9 + (i % 2 ? 0.1 : -0.06) + Math.sin(t * 0.8 + i) * 0.03);
    }

    // ---------- podium z dywanem i świecącą krawędzią ----------
    cyl(6.6, 0.06, mood.neon, 0, 0.27, 0, ID, 1, MAT.neon);
    cyl(6.4, 0.3, mood.podium, 0, 0.15, 0);
    cyl(5.4, 0.2, mood.podium, 0, 0.4, 0);
    r.drawDecal(rug, FACING, [0, PODIUM_Y + 0.008, 0], 5.1, 5.1);
    r.drawDecal(shade, FACING, [0, PODIUM_Y + 0.02, 0], 3.4, 3.4);

    // ---------- stojące lustro w złotej ramie (szybę dorysowuje mirror) ----------
    if (!inMirror) {
      const g = group(MIRROR[0], MIRROR[2], MIRROR_RY);
      const frame = g.at(0, 3.6, 0.15);
      box(3.6, 6.8, 0.2, GOLD, frame[0], frame[1], frame[2], g.rot, MAT.metal);
      const top = g.at(0, 7.1, 0.15);
      r.drawBox("cylinder", mul3(g.rot, FACING), top, [3.6, 0.2, 1.4], rgb(GOLD), 1, MAT.metal);
      for (const side of [-1.3, 1.3]) {
        const leg = g.at(side, 0.25, 0.4);
        box(0.3, 0.5, 1.2, GOLD, leg[0], leg[1], leg[2], g.rot, MAT.metal);
      }
      // żarówki wzdłuż ramy
      for (let i = 0; i < 6; i++)
        for (const side of [-1.62, 1.62]) {
          const p = g.at(side, 1 + i * 1.05, -0.02);
          ball(0.22, mood.lamp, p[0], p[1], p[2], MAT.neon);
        }
    }

    // ---------- wieszaki, manekiny, pufa, rośliny ----------
    rack(8.2, 1.4, 0.35, 0, 6);
    rack(10.4, -4.2, 1.15, 6, 5);
    mannequin(-9.6, -2.2, 0.6, 3, "#2f3e5c");
    mannequin(5.2, 3.8, -0.3, 8, "#5a3a2a");
    // pufa w kształcie bębna
    cyl(2.2, 0.9, mood.accent, -4.6, 0.55, -3, ID, 1);
    cyl(2.3, 0.18, "#ffffff", -4.6, 1.05, -3);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      cyl(0.12, 0.2, GOLD, -4.6 + Math.cos(a) * 0.8, 0.1, -3 + Math.sin(a) * 0.8, ID, 1, MAT.metal);
    }
    plant(11.4, 4.4, 1);
    plant(-11.6, -6, 1.1);
    plant(3.2, -9, 0.8);

    // ---------- lampy wiszące ----------
    for (const [x, z] of [[-3.6, 1.6], [3.6, 1.6], [0, -4]] as const) pendant(x, 9.8, z);

    // ---------- światło: reflektor nad podium, ciepłe lampy i poświata łuku ----------
    r.addLight({ pos: [0, 12.5, -3.5], color: rgb(mood.lamp), intensity: mood.spot, range: 26, dir: [0, -0.96, 0.27], cone: 0.42 });
    r.addLight({ pos: [0, 6.3, WALL_Z - 1.4], color: rgb(mood.neon), intensity: mood.glow, range: 9 });
    for (const [x, z] of [[-3.6, 1.6], [3.6, 1.6], [0, -4]] as const) r.addLight({ pos: [x, 10, z], color: rgb(mood.lamp), intensity: mood.glow * 0.8, range: 13 });
    r.addLight({ pos: [-6, 2.5, 1], color: rgb(mood.accent), intensity: mood.glow * 0.5, range: 9 });
  }

  // ---------- odbicie w lustrze ----------
  // druga kamera po drugiej stronie szyby; jej obraz (odwrócony w poziomie) nakładamy na lustro
  // odbicie zostaje na karcie: bez pobierania obrazu i bez tworzenia tekstury od nowa co chwilę
  const glass = r.makeGrabTexture();
  let tick = 0;

  /** co klatkę przed `draw`: odświeża obraz w lustrze (co drugą klatkę); `drawOthers` rysuje postać */
  function mirror(eye: V3, drawOthers: () => void) {
    if (tick++ % 2 === 0) {
      const side = (eye[0] - MIRROR[0]) * MIRROR_N[0] + (eye[2] - MIRROR[2]) * MIRROR_N[2];
      const from: V3 = [eye[0] - 2 * side * MIRROR_N[0], eye[1], eye[2] - 2 * side * MIRROR_N[2]];
      const dist = Math.hypot(MIRROR[0] - from[0], MIRROR[1] - from[1], MIRROR[2] - from[2]);
      const look: Look = { eye: from, target: MIRROR, fov: 2 * Math.atan(3.2 / dist), near: 0.5, far: 80 };
      draw(true);
      drawOthers();
      // bez cieni i poświaty: inaczej przebieg lustra (bez szafy i tylnej ściany) nadpisywał mapę cieni
      // głównego widoku i światło przy przymierzalni migało; przy okazji odbicie jest dużo tańsze
      const { shadows, bloom } = r;
      r.shadows = r.bloom = false;
      r.render(look);
      r.shadows = shadows;
      r.bloom = bloom;
      const sw = Math.min(r.canvas.width, r.canvas.height / 2);
      r.grabCanvas(glass, Math.floor((r.canvas.width - sw) / 2), sw);
    }
    r.drawDecal(glass, MIRROR_ROT, [MIRROR[0] + MIRROR_N[0] * 0.01, MIRROR[1], MIRROR[2] + MIRROR_N[2] * 0.01], -3.2, -6.4);
  }

  return {
    draw: () => draw(),
    mirror,
    /** zmienia nastrój oświetlenia (indeks w MOODS) */
    setMood(i: number) {
      mood = MOODS[((i % MOODS.length) + MOODS.length) % MOODS.length];
      applyMood();
    },
  };
}
