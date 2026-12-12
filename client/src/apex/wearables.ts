// Czapki, rzeczy na plecy i na szyję dla klockowej postaci - złożone z prostych brył Babylona.
// Głowa ma 1.2 jednostki, tułów 2x2x1; przód postaci to -z.
// Kopia engine/wearables.ts dla silnika Apex: ten sam kod, graf sceny z sceneShim.ts. Zmiany wprowadzaj w obu plikach.
import { Color3, Mesh, MeshBuilder, Scene, StandardMaterial, TransformNode } from "./sceneShim.ts";
import { BALD, HAT_LINE, type HairCut, type HairFit } from "./hair.ts";

type Mat = (scene: Scene, color: string | Color3, emissive?: boolean) => StandardMaterial;

/** pomocnik: dodaje bryłę z kolorem do węzła */
function kit(scene: Scene, node: TransformNode, mat: Mat) {
  const add = (m: Mesh, color: string, x = 0, y = 0, z = 0, emissive = false) => {
    m.parent = node;
    m.material = mat(scene, color, emissive);
    m.position.set(x, y, z);
    m.isPickable = false;
    return m;
  };
  return {
    box: (w: number, h: number, d: number, color: string, x = 0, y = 0, z = 0, em = false) => add(MeshBuilder.CreateBox("w", { width: w, height: h, depth: d }, scene), color, x, y, z, em),
    sphere: (d: number, color: string, x = 0, y = 0, z = 0, em = false, slice = 1) => add(MeshBuilder.CreateSphere("w", { diameter: d, segments: 12, slice }, scene), color, x, y, z, em),
    cyl: (dt: number, db: number, h: number, color: string, x = 0, y = 0, z = 0, em = false, t = 20) =>
      add(MeshBuilder.CreateCylinder("w", { diameterTop: dt, diameterBottom: db, height: h, tessellation: t }, scene), color, x, y, z, em),
    torus: (d: number, th: number, color: string, x = 0, y = 0, z = 0, em = false) => add(MeshBuilder.CreateTorus("w", { diameter: d, thickness: th, tessellation: 28 }, scene), color, x, y, z, em),
    disc: (w: number, h: number, color: string, x = 0, y = 0, z = 0) => {
      const m = add(MeshBuilder.CreatePlane("w", { width: w, height: h, sideOrientation: Mesh.DOUBLESIDE }, scene), color, x, y, z);
      return m;
    },
  };
}

const RAINBOW = ["#ff4d6d", "#ff9f1c", "#ffd60a", "#52b788", "#3a86ff", "#8338ec"];

// ---- czapki ----
// Węzeł czapki stoi na czubku głowy (y = 0 to wierzch głowy, głowa sięga do y = -1.2, boki x, z = ±0.6, przód -z).
// Rodzaje:
//  cover - zwykła czapka: dolna krawędź na linii HAT_LINE (0.28 pod czubkiem), korona to kwadrat 1.38 - obejmuje
//          narożniki głowy i ściętą pod nią fryzurę; ronda i ozdoby wychodzą poza nią;
//  full  - hełm zakrywający całą głowę (bez włosów);
//  perch - stoi na wierzchu włosów (cylinder, korony, lody, aureole);
//  band  - dodatki na opasce / przy głowie (uszy, rogi, słuchawki, wianki): dopasowują się do wymiarów fryzury.
type HatStyle = "cover" | "full" | "perch" | "band";
const HAT_STYLE: Record<string, HatStyle> = {
  cap: "cover", beanie: "cover", frog: "cover", propeller: "cover", chef: "cover", cowboy: "cover", sombrero: "cover", pirate: "cover",
  wizard: "cover", santa: "cover", graduation: "cover", viking: "cover", knight: "full", astronaut: "cover", pumpkin: "cover",
  rainbowcap: "cover", hardhat: "cover", police: "cover", sailor: "cover", bucket: "cover", witch: "cover", jester: "cover",
  mohawk: "cover", afro: "cover", mushroom: "cover", fedora: "cover", beret: "cover", strawhat: "cover",
  party: "perch", tophat: "perch", crown: "perch", predatorcrown: "perch", "ltd-icecrown": "perch", icecream: "perch", halo: "perch",
  "ltd-galaxyhalo": "perch",
  catears: "band", bunny: "band", bear: "band", headphones: "band", flower: "band", tiara: "band", bee: "band", antlers: "band",
  horns: "band", unicorn: "band", dino: "band", ninja: "band", "ltd-goldhorns": "band",
  "cap-back": "cover", snapback: "cover", "beanie-slouch": "cover", "beanie-stripe": "cover", "bucket-black": "cover",
  sweatband: "band", "tennis-visor": "band", "bow-band": "band", hairclips: "band", goggles: "band", "cat-headphones": "band",
};
/** jak czapka obchodzi się z włosami (dla buildHair) */
export function hatHairCut(hat: string | undefined | null): HairCut {
  const st = hat ? HAT_STYLE[hat] : undefined;
  return st === "cover" ? "cover" : st === "full" ? "full" : "none";
}

/** dolna krawędź czapki względem czubka głowy */
const HL = HAT_LINE - 0.6;
/** szerokość korony czapki (głowa 1.2 + włosy pod spodem) */
const CW = 1.38;

/**
 * Czapka na czubku głowy. Zwraca węzeł i (opcjonalnie) część, która się kręci.
 * `fit` = wymiary fryzury (z hairFit) - do niej dopasowują się dodatki typu band / perch.
 */
export function buildHat(scene: Scene, hat: string, parent: TransformNode, mat: Mat, fit: HairFit = BALD): { node: TransformNode; spin?: Mesh } {
  const node = new TransformNode("hat", scene);
  node.parent = parent;
  node.position.y = 0.6; // czubek głowy
  let spin: Mesh | undefined;
  const k = kit(scene, node, mat);
  /** prostopadłościan od y0 do y1 (szerokość w, głębokość dd) */
  const slab = (w: number, y0: number, y1: number, color: string, dd = w, x = 0, z = 0) => k.box(w, y1 - y0, dd, color, x, (y0 + y1) / 2, z);
  /** kopuła: półkula o średnicy d i wysokości h stojąca na y */
  const dome = (d: number, h: number, color: string, y: number, x = 0, z = 0) => {
    const m = k.sphere(d, color, x, y, z, false, 0.5);
    m.scaling.y = (2 * h) / d;
    return m;
  };
  /** stożek / walec od y0 w górę */
  const cone = (db: number, dt: number, h: number, color: string, y0: number, x = 0, z = 0, t = 20, em = false) => k.cyl(dt, db, h, color, x, y0 + h / 2, z, em, t);
  /** wygięty stożek z odcinków: każdy kolejny obrócony o (rx, rz) względem poprzedniego */
  const bent = (start: TransformNode, segs: [number, number, number, number, number, string][]) => {
    let at = start;
    for (const [db, dt, h, rx, rz, color] of segs) {
      const j = new TransformNode("seg", scene);
      j.parent = at;
      j.rotation.set(rx, 0, rz);
      const kk = kit(scene, j, mat);
      kk.cyl(dt, db, h, color, 0, h / 2, 0, false, 20);
      const next = new TransformNode("seg", scene);
      next.parent = j;
      next.position.y = h;
      at = next;
    }
    return at;
  };
  const pivot = (x: number, y: number, z: number, rx = 0, rz = 0) => {
    const n = new TransformNode("p", scene);
    n.parent = node;
    n.position.set(x, y, z);
    n.rotation.set(rx, 0, rz);
    return n;
  };
  /** okrągła płaska tarcza zwrócona do przodu (naszywki, plakietki) */
  const badge = (d: number, color: string, x: number, y: number, z: number, em = false) => {
    const m = k.cyl(d, d, 0.04, color, x, y, z, em, 20);
    m.rotation.x = Math.PI / 2;
    return m;
  };
  // wymiary fryzury względem czubka głowy
  const L = fit.base - 0.6;
  /** najwyższy punkt fryzury (aureole unoszą się nad nim) */
  const TOP = fit.top - 0.6;
  const SQ = Math.max(0.6, fit.sq);
  const SIDE = Math.max(0.6, fit.side);
  /** opaska przez czubek głowy (nad włosami) z bokami do wysokości skroni */
  const headband = (color: string, z = -0.05) => {
    // przy dużych fryzurach opaska ginie we włosach - zostaje tylko pałąk na wierzchu
    const small = L < 0.25 && SIDE < 0.75;
    const w = small ? Math.max(SQ, SIDE) + 0.04 : Math.min(SQ, 0.7);
    slab(2 * w + (small ? 0.1 : 0), L - (small ? 0.01 : 0.05), L + 0.07, color, 0.14, 0, z);
    if (small) for (const sd of [-1, 1]) slab(0.06, -0.48, L + 0.07, color, 0.14, sd * (w + 0.03), z);
  };

  switch (hat) {
    case "cap":
    case "cap-back":
    case "snapback": {
      slab(CW, HL, 0.08, "#d62828");
      slab(1.24, 0.08, 0.15, "#d62828");
      dome(1.12, 0.2, "#d62828", 0.15);
      k.sphere(0.14, "#a4161a", 0, 0.36, 0);
      const v = k.box(1.22, 0.07, 0.62, "#a4161a", 0, HL + 0.03, -CW / 2 - 0.27);
      v.rotation.x = -0.12;
      badge(0.34, "#ffffff", 0, -0.08, -CW / 2 - 0.01);
      badge(0.2, "#d62828", 0, -0.08, -CW / 2 - 0.03);
      break;
    }
    case "beanie":
    case "beanie-slouch":
    case "beanie-stripe":
      slab(1.42, HL - 0.02, -0.08, "#21867a");
      for (let i = 0; i < 7; i++) for (const zz of [-1, 1]) slab(0.06, HL - 0.02, -0.08, "#1b6f65", 0.02, -0.6 + i * 0.2, zz * 0.715);
      slab(1.36, -0.08, 0.2, "#2a9d8f");
      slab(1.37, 0.03, 0.1, "#f1faee");
      slab(1.22, 0.2, 0.28, "#2a9d8f");
      dome(1.12, 0.26, "#2a9d8f", 0.28);
      k.sphere(0.42, "#f1faee", 0, 0.62, 0);
      break;
    case "frog":
      slab(CW, HL, 0.08, "#5cb85c");
      slab(1.26, 0.08, 0.16, "#5cb85c");
      dome(1.18, 0.24, "#5cb85c", 0.16);
      for (const sd of [-1, 1]) {
        k.sphere(0.48, "#5cb85c", sd * 0.34, 0.36, -0.3);
        k.sphere(0.32, "#ffffff", sd * 0.34, 0.4, -0.44);
        k.sphere(0.15, "#111111", sd * 0.34, 0.41, -0.58);
        badge(0.18, "#ff8fab", sd * 0.48, -0.12, -CW / 2 - 0.01);
      }
      k.box(0.7, 0.05, 0.03, "#2d6a2d", 0, -0.08, -CW / 2 - 0.01);
      break;
    case "propeller": {
      const Q: [number, number, string][] = [[-1, -1, "#3a86ff"], [1, -1, "#ffd60a"], [1, 1, "#3a86ff"], [-1, 1, "#ffd60a"]];
      for (const [qx, qz, col] of Q) slab(CW / 2, HL, 0.08, col, CW / 2, (qx * CW) / 4, (qz * CW) / 4);
      slab(1.24, 0.08, 0.15, "#e63946");
      dome(1.12, 0.2, "#e63946", 0.15);
      const v = k.box(1.0, 0.06, 0.42, "#3a86ff", 0, HL + 0.03, -CW / 2 - 0.18);
      v.rotation.x = -0.12;
      k.cyl(0.08, 0.08, 0.3, "#ffd60a", 0, 0.48, 0);
      spin = k.box(1.5, 0.04, 0.2, "#e63946", 0, 0.66, 0);
      k.box(0.2, 0.04, 1.5, "#52b788", 0, 0, 0).parent = spin;
      k.sphere(0.16, "#ffd60a", 0, 0.68, 0);
      break;
    }
    case "chef":
      slab(1.42, HL, -0.02, "#e9ecef");
      slab(1.32, -0.02, 0.5, "#ffffff");
      for (const zz of [-1, 1]) for (let i = 0; i < 3; i++) slab(0.05, -0.02, 0.5, "#dee2e6", 0.02, -0.4 + i * 0.4, zz * 0.665);
      for (const xx of [-1, 1]) for (let i = 0; i < 3; i++) slab(0.02, -0.02, 0.5, "#dee2e6", 0.05, xx * 0.665, -0.4 + i * 0.4);
      k.sphere(1.62, "#ffffff", 0, 0.62, 0).scaling.y = 0.42;
      for (const [x, z] of [[-0.35, -0.2], [0.35, -0.15], [0, 0.3]]) k.sphere(0.8, "#ffffff", x, 0.82, z).scaling.y = 0.6;
      break;
    case "cowboy": {
      slab(CW, HL, 0.3, "#8b5a2b");
      slab(1.4, -0.21, -0.06, "#3d2314");
      k.box(0.22, 0.16, 0.03, "#e9c46a", 0, -0.135, -0.71);
      slab(1.22, 0.3, 0.36, "#8b5a2b");
      for (const sd of [-1, 1]) slab(0.42, 0.36, 0.42, "#7a4e25", 1.0, sd * 0.32);
      const b = k.cyl(2.4, 2.4, 0.07, "#8b5a2b", 0, -0.21, 0, false, 32);
      b.scaling.z = 0.85;
      const rim = k.torus(2.36, 0.09, "#6f4520", 0, -0.18, 0);
      rim.scaling.z = 0.85;
      break;
    }
    case "sombrero":
      slab(CW, HL, 0.02, "#e9c46a");
      k.cyl(3.0, 3.0, 0.07, "#e9c46a", 0, -0.17, 0, false, 36);
      k.torus(2.95, 0.16, "#e63946", 0, -0.12, 0);
      k.torus(2.1, 0.07, "#52b788", 0, -0.12, 0);
      cone(1.38, 0.55, 0.82, "#e9c46a", 0.0);
      cone(1.36, 1.22, 0.18, "#e63946", 0.06);
      cone(1.12, 1.0, 0.12, "#52b788", 0.3);
      k.sphere(0.56, "#e9c46a", 0, 0.82, 0).scaling.y = 0.35;
      break;
    case "pirate": {
      slab(CW, HL, 0.06, "#1b1b1b");
      const gold = k.sphere(1, "#d4a017", 0, -0.04, 0, false, 0.5);
      gold.scaling.set(2.16, 1.26, 0.5);
      const hatS = k.sphere(1, "#1b1b1b", 0, -0.04, 0, false, 0.5);
      hatS.scaling.set(2.08, 1.18, 0.62);
      k.sphere(0.24, "#f1faee", 0, 0.26, -0.27);
      for (const sd of [-1, 1]) k.box(0.42, 0.06, 0.04, "#f1faee", 0, 0.16, -0.27).rotation.z = sd * 0.6;
      for (const sd of [-1, 1]) k.sphere(0.06, "#111111", sd * 0.05, 0.27, -0.38);
      break;
    }
    case "wizard": {
      k.cyl(2.15, 2.15, 0.06, "#4b2991", 0, -0.2, 0, false, 32);
      slab(CW, HL, 0.02, "#4b2991");
      cone(1.36, 1.28, 0.18, "#ffd60a", 0.02);
      const tip = bent(pivot(0, 0.02, 0), [
        [1.34, 1.0, 0.55, 0, 0, "#4b2991"],
        [1.0, 0.68, 0.5, -0.12, 0.12, "#4b2991"],
        [0.68, 0.38, 0.45, -0.14, 0.2, "#4b2991"],
        [0.38, 0.0, 0.45, -0.12, 0.3, "#4b2991"],
      ]);
      void tip;
      for (const [x, y, z, sz] of [[0.32, 0.32, -0.5, 0.16], [-0.3, 0.55, -0.42, 0.12], [0.1, 0.85, -0.36, 0.13], [-0.4, 0.2, 0.4, 0.12]]) k.sphere(sz, "#ffd60a", x, y, z, true);
      break;
    }
    case "santa": {
      slab(CW, HL, 0.06, "#d62828");
      slab(1.46, HL - 0.03, -0.06, "#ffffff");
      const tip = bent(pivot(0, 0.06, 0), [
        [1.3, 0.95, 0.42, 0, 0, "#d62828"],
        [0.95, 0.6, 0.4, 0.15, -0.45, "#d62828"],
        [0.6, 0.24, 0.38, 0.1, -0.6, "#d62828"],
      ]);
      kit(scene, tip, mat).sphere(0.38, "#ffffff", 0, 0.08, 0);
      break;
    }
    case "graduation": {
      slab(CW, HL, 0.12, "#1b1b1b");
      slab(1.95, 0.12, 0.19, "#1b1b1b");
      k.sphere(0.14, "#ffd60a", 0, 0.21, 0);
      const cord = k.box(0.04, 0.03, 1.2, "#ffd60a", 0.42, 0.205, -0.42);
      cord.rotation.y = Math.PI / 4;
      k.cyl(0.04, 0.04, 0.3, "#ffd60a", 0.86, 0.04, -0.86);
      k.cyl(0.08, 0.16, 0.3, "#ffd60a", 0.86, -0.22, -0.86);
      break;
    }
    case "viking": {
      slab(CW, HL, 0.04, "#9aa3ad");
      dome(1.3, 0.42, "#9aa3ad", 0.04);
      slab(1.42, HL - 0.02, HL + 0.12, "#b08d57");
      k.box(0.14, 0.12, 1.32, "#b08d57", 0, 0.38, 0);
      slab(0.14, HL - 0.18, HL + 0.12, "#b08d57", 0.06, 0, -0.71);
      for (const sd of [-1, 1]) {
        for (let i = 0; i < 3; i++) k.sphere(0.07, "#b08d57", sd * 0.69, HL + 0.06, -0.4 + i * 0.4);
        bent(pivot(sd * 0.62, 0.02, 0, 0, -sd * 1.15), [
          [0.36, 0.28, 0.35, 0, 0, "#f1e9d2"],
          [0.28, 0.17, 0.32, 0, sd * 0.55, "#f1e9d2"],
          [0.17, 0.0, 0.32, 0, sd * 0.55, "#e6dcc0"],
        ]);
      }
      break;
    }
    case "knight": {
      slab(1.36, -1.3, 0.06, "#b8c0c8");
      slab(1.42, -1.3, -1.18, "#9aa3ad");
      slab(1.42, -0.06, 0.06, "#9aa3ad");
      k.box(0.14, 0.1, 1.38, "#9aa3ad", 0, 0.1, 0);
      slab(1.02, -0.56, -0.48, "#1b1b1b", 0.04, 0, -0.68);
      slab(0.08, -0.78, -0.3, "#1b1b1b", 0.04, 0, -0.68);
      for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) slab(0.06, -0.92 + j * 0.12, -0.86 + j * 0.12, "#3a3a3a", 0.04, 0.3 + i * 0.1, -0.68);
      bent(pivot(0, 0.12, 0.1, 0.5, 0), [
        [0.22, 0.3, 0.3, 0, 0, "#d62828"],
        [0.3, 0.26, 0.3, 0.5, 0, "#d62828"],
        [0.26, 0.0, 0.4, 0.5, 0, "#b71c1c"],
      ]);
      break;
    }
    case "astronaut": {
      slab(1.32, HL, 0.04, "#f4f1ea");
      slab(0.6, -0.1, 0.06, "#3a3a3a", 1.34);
      dome(1.2, 0.14, "#f4f1ea", 0.04);
      for (const sd of [-1, 1]) badge(0.3, "#3a3a3a", sd * 0.68, -0.45, 0).rotation.set(0, 0, Math.PI / 2);
      const glass = k.sphere(2.3, "#bde0fe", 0, -0.62, 0);
      (glass.material as StandardMaterial).alpha = 0.22;
      k.torus(1.75, 0.24, "#e8eef5", 0, -1.4, 0);
      k.cyl(0.05, 0.05, 0.4, "#9aa3ad", 0.55, 0.6, 0.1);
      k.sphere(0.12, "#e63946", 0.55, 0.82, 0.1, true);
      break;
    }
    case "pumpkin":
      slab(CW, HL, 0.02, "#f28c28");
      k.sphere(1.62, "#f28c28", 0, 0.08, 0).scaling.y = 0.55;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        k.sphere(0.9, "#e07b1d", Math.cos(a) * 0.42, 0.06, Math.sin(a) * 0.42).scaling.y = 0.85;
      }
      k.cyl(0.13, 0.18, 0.32, "#386641", 0, 0.52, 0);
      k.box(0.3, 0.04, 0.16, "#52b788", 0.15, 0.5, 0).rotation.z = -0.4;
      for (const sd of [-1, 1]) {
        const e = k.cyl(0, 0.24, 0.05, "#3b1f0b", sd * 0.26, 0.05, -0.8, false, 3);
        e.rotation.x = -Math.PI / 2;
      }
      break;
    case "rainbowcap": {
      RAINBOW.forEach((col, i) => slab(CW, HL + (i * (0.36 / 6)), HL + ((i + 1) * 0.36) / 6, col));
      slab(1.24, 0.08, 0.15, RAINBOW[5]);
      dome(1.12, 0.2, RAINBOW[5], 0.15);
      k.sphere(0.14, "#ffffff", 0, 0.36, 0);
      const v = k.box(1.22, 0.07, 0.62, RAINBOW[0], 0, HL + 0.03, -CW / 2 - 0.27);
      v.rotation.x = -0.12;
      break;
    }
    case "hardhat": {
      slab(CW, HL + 0.04, 0.04, "#ffc300");
      dome(1.36, 0.42, "#ffc300", 0.04);
      k.box(0.22, 0.1, 1.3, "#ffd84d", 0, 0.4, 0);
      slab(1.62, HL, HL + 0.06, "#e0a800");
      const p = k.box(1.2, 0.06, 0.36, "#e0a800", 0, HL + 0.03, -0.92);
      p.rotation.x = -0.1;
      badge(0.3, "#ffffff", 0, -0.05, -0.7);
      break;
    }
    case "police": {
      slab(CW, HL, 0.04, "#1d3557");
      slab(1.42, HL - 0.01, HL + 0.14, "#111111");
      slab(1.6, 0.04, 0.2, "#1d3557");
      slab(1.62, 0.04, 0.07, "#14263f");
      const v = k.box(1.22, 0.06, 0.5, "#111111", 0, HL + 0.02, -0.92);
      v.rotation.x = -0.18;
      badge(0.3, "#ffd60a", 0, -0.04, -0.74, false);
      badge(0.16, "#c9a227", 0, -0.04, -0.76, false);
      break;
    }
    case "sailor":
      slab(1.48, HL, HL + 0.2, "#f1f1f1");
      slab(1.5, HL + 0.17, HL + 0.22, "#dee2e6");
      slab(CW, HL + 0.2, 0.08, "#f1f1f1");
      slab(1.4, -0.02, 0.06, "#1d3557");
      slab(1.24, 0.08, 0.14, "#f1f1f1");
      dome(1.1, 0.16, "#f1f1f1", 0.14);
      break;
    case "bucket":
    case "bucket-black":
      slab(CW, HL, 0.18, "#7a8450");
      slab(1.4, -0.22, -0.08, "#4a5230");
      slab(1.24, 0.18, 0.26, "#7a8450");
      k.cyl(1.7, 2.3, 0.2, "#6b7445", 0, HL - 0.04, 0, false, 32);
      for (const sd of [-1, 1]) badge(0.08, "#c9d1d9", sd * 0.705, 0.05, 0).rotation.set(0, 0, Math.PI / 2);
      break;
    case "witch": {
      k.cyl(2.3, 2.3, 0.06, "#2b1b3d", 0, -0.2, 0, false, 32);
      slab(CW, HL, 0.02, "#2b1b3d");
      cone(1.36, 1.3, 0.18, "#8e44ad", 0.02);
      for (const [x, w] of [[0, 0.3]] as const) {
        for (const sd of [-1, 1]) k.box(0.06, 0.26, 0.04, "#ffd60a", x + sd * (w / 2), 0.11, -0.69);
        for (const sd of [-1, 1]) k.box(w, 0.06, 0.04, "#ffd60a", x, 0.11 + sd * 0.1, -0.69);
      }
      bent(pivot(0, 0.02, 0), [
        [1.34, 0.95, 0.55, 0, 0, "#2b1b3d"],
        [0.95, 0.62, 0.5, 0.25, 0.05, "#2b1b3d"],
        [0.62, 0.32, 0.45, 0.35, 0.05, "#2b1b3d"],
        [0.32, 0.0, 0.42, 0.45, 0.05, "#2b1b3d"],
      ]);
      break;
    }
    case "jester": {
      slab(CW / 2, HL, 0.06, "#d62828", CW, -CW / 4);
      slab(CW / 2, HL, 0.06, "#3a86ff", CW, CW / 4);
      slab(1.42, HL - 0.02, HL + 0.1, "#ffd60a");
      for (const [sd, c1, c2] of [[-1, "#d62828", "#3a86ff"], [1, "#3a86ff", "#d62828"]] as const) {
        const tip = bent(pivot(sd * 0.32, 0.04, 0, 0, -sd * 0.5), [
          [0.6, 0.45, 0.42, 0, 0, c1],
          [0.45, 0.32, 0.4, 0, -sd * 0.55, c2],
          [0.32, 0.14, 0.38, 0, -sd * 0.7, c1],
        ]);
        kit(scene, tip, mat).sphere(0.22, "#ffd60a", 0, 0.06, 0);
      }
      k.sphere(0.22, "#ffd60a", 0, 0.12, 0);
      break;
    }
    case "mohawk":
      slab(1.36, HL, 0.03, "#3b2a22", 1.36);
      slab(1.24, 0.03, 0.06, "#3b2a22", 1.24);
      for (let i = 0; i < 6; i++) {
        const sp = cone(0.46, 0, 0.95 - Math.abs(i - 2.5) * 0.12, i % 2 ? "#ff5cb0" : "#ff2d95", 0.04, 0, -0.55 + i * 0.22, 4);
        sp.rotation.y = Math.PI / 4;
        sp.scaling.x = 0.4;
      }
      slab(0.22, 0.04, 0.16, "#ff2d95", 1.36);
      break;
    case "afro":
      slab(CW, HL, 0.1, "#3b2418");
      k.sphere(2.1, "#3b2418", 0, 0.4, 0.22).scaling.y = 0.82;
      for (const sd of [-1, 1]) k.sphere(0.8, "#2e1b11", sd * 0.72, -0.32, 0.32);
      k.sphere(1.0, "#2e1b11", 0, -0.35, 0.7);
      break;
    case "mushroom": {
      slab(CW, HL, 0.0, "#f5e6c8");
      k.cyl(2.0, 2.0, 0.08, "#efdcb4", 0, -0.07, 0, false, 32);
      dome(2.15, 0.82, "#e63946", -0.04);
      for (const [th, ph, sz] of [[0.4, 0.95, 0.4], [2.1, 0.7, 0.34], [3.4, 0.85, 0.36], [4.6, 0.55, 0.3], [5.6, 0.75, 0.32], [1.2, 0.3, 0.28], [2.9, 0.3, 0.3], [4.0, 1.25, 0.3], [0, 1.45, 0.3]] as number[][]) {
        const r = Math.cos(ph);
        const m = k.sphere(sz, "#ffffff", 1.06 * r * Math.cos(th), -0.04 + 0.8 * Math.sin(ph), 1.06 * r * Math.sin(th));
        m.scaling.y = 0.55;
      }
      break;
    }
    case "fedora": {
      slab(CW, HL, 0.3, "#5c4033");
      slab(1.4, -0.21, -0.07, "#2b2b2b");
      slab(1.2, 0.3, 0.36, "#5c4033");
      k.box(0.14, 0.04, 0.9, "#3e2a20", 0, 0.37, 0.05);
      for (const sd of [-1, 1]) k.box(0.2, 0.05, 0.2, "#3e2a20", sd * 0.38, 0.36, -0.45);
      const b = k.cyl(2.05, 2.05, 0.06, "#5c4033", 0, -0.21, 0, false, 32);
      b.scaling.z = 0.92;
      break;
    }
    case "beret": {
      slab(1.4, HL, -0.12, "#9d0208");
      const top = k.sphere(1.8, "#c1121f", 0.14, -0.06, 0.02);
      top.scaling.y = 0.3;
      top.rotation.z = -0.14;
      k.cyl(0.08, 0.08, 0.16, "#9d0208", 0.12, 0.24, 0.02);
      break;
    }
    case "strawhat":
      slab(CW, HL, 0.16, "#e9c46a");
      slab(1.24, 0.16, 0.22, "#e9c46a");
      slab(1.4, -0.21, -0.06, "#d62828");
      k.cyl(2.55, 2.55, 0.06, "#e9c46a", 0, -0.21, 0, false, 36);
      for (const d of [1.75, 2.15]) k.torus(d, 0.035, "#d4a94a", 0, -0.18, 0);
      k.torus(2.52, 0.06, "#d4a94a", 0, -0.2, 0);
      break;
    case "icecream": {
      cone(0.16, 0.95, 0.85, "#e9b872", L - 0.28);
      for (const y of [0.25, 0.5]) k.torus(0.16 + 0.79 * y + 0.08, 0.05, "#c98f4a", 0, L - 0.28 + y * 0.85, 0);
      k.sphere(1.0, "#ffb3d9", 0, L + 0.79, 0);
      for (const [x, z] of [[0.35, -0.3], [-0.4, -0.15], [0.1, 0.42]]) k.sphere(0.24, "#ffb3d9", x, L + 0.5, z).scaling.y = 1.4;
      k.sphere(0.8, "#8fe3ff", 0, L + 1.39, 0);
      k.sphere(0.24, "#d62828", 0, L + 1.84, 0, true);
      k.cyl(0.03, 0.03, 0.22, "#386641", 0.04, L + 2.02, 0).rotation.z = -0.3;
      break;
    }
    case "party": {
      const y0 = L - 0.04;
      const cols = ["#ff4fa3", "#ffd60a", "#ff4fa3", "#3a86ff"];
      for (let i = 0; i < 4; i++) cone(0.88 * (1 - i / 4), 0.88 * (1 - (i + 1) / 4), 0.3, cols[i], y0 + i * 0.3, 0.1, 0);
      k.sphere(0.28, "#ffd60a", 0.1, y0 + 1.22, 0);
      break;
    }
    case "tophat": {
      const y0 = L - 0.02;
      k.cyl(1.75, 1.75, 0.07, "#1b1b1b", 0, y0 + 0.035, 0, false, 32);
      cone(1.02, 1.02, 1.08, "#1b1b1b", y0 + 0.06, 0, 0, 28);
      cone(1.05, 1.05, 0.18, "#b00020", y0 + 0.1, 0, 0, 28);
      k.torus(1.72, 0.06, "#111111", 0, y0 + 0.08, 0);
      break;
    }
    case "crown":
    case "predatorcrown":
    case "ltd-icecrown": {
      const R = SQ + 0.02;
      const y0 = L - 0.03;
      const ice = hat === "ltd-icecrown", pred = hat === "predatorcrown";
      const metal = ice ? "#bdefff" : pred ? "#1b1b1b" : "#ffc300";
      const pts = ice ? 8 : pred ? 5 : 8;
      // obręcz to ośmiokąt opisany na kwadracie włosów (nie wchodzi w narożniki)
      const band = k.cyl(R * 2.17, R * 2.17, 0.32, metal, 0, y0 + 0.16, 0, ice, 8);
      band.rotation.y = Math.PI / 8;
      const vel = dome(R * 2.0, 0.34, pred ? "#e63946" : ice ? "#e8fbff" : "#9d0208", y0 + 0.28);
      vel.rotation.y = Math.PI / 8;
      for (let i = 0; i < pts; i++) {
        const a = (i / pts) * Math.PI * 2 + Math.PI / 2;
        const r = R * 1.05;
        const tall = ice ? (i % 2 ? 0.45 : 0.78) : pred ? 0.62 : 0.42;
        const pt = cone(ice ? 0.24 : 0.3, 0, tall, pred ? "#e63946" : ice ? "#8fe3ff" : metal, y0 + 0.3, Math.cos(a) * r, Math.sin(a) * r, ice ? 4 : 6, ice || pred);
        pt.rotation.y = Math.PI / 4;
        if (!ice && !pred) k.sphere(0.12, "#fff1b8", Math.cos(a) * r, y0 + 0.75, Math.sin(a) * r);
        if (!pred) k.sphere(0.13, ice ? "#ffffff" : i % 2 ? "#e0115f" : "#1e90ff", Math.cos(a) * R * 1.09, y0 + 0.16, Math.sin(a) * R * 1.09, true);
      }
      if (pred) {
        const g = k.box(0.3, 0.3, 0.06, "#e63946", 0, y0 + 0.16, -R * 1.09, true);
        g.rotation.z = Math.PI / 4;
      }
      break;
    }
    case "halo":
      k.torus(1.15, 0.1, "#fff5a0", 0, Math.max(L + 0.42, TOP + 0.2), 0, true);
      break;
    case "ltd-galaxyhalo": {
      const t1 = k.torus(1.25, 0.12, "#9d4edd", 0, Math.max(L + 0.48, TOP + 0.25), 0, true);
      spin = t1;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        k.sphere(0.13, i % 2 ? "#ffd6ff" : "#4cc9f0", Math.cos(a) * 0.625, 0, Math.sin(a) * 0.625, true).parent = t1;
      }
      break;
    }
    case "catears":
      headband("#2b2b2b");
      for (const sd of [-1, 1]) {
        const x = sd * Math.min(0.5, SQ * 0.62);
        const e = cone(0.46, 0, 0.5, "#2b2b2b", L - 0.04, x, -0.05, 4);
        e.rotation.y = Math.PI / 4;
        e.scaling.z = 0.4;
        const i2 = cone(0.28, 0, 0.32, "#ff8fab", L + 0.02, x, -0.1, 4);
        i2.rotation.y = Math.PI / 4;
        i2.scaling.z = 0.3;
      }
      break;
    case "bunny":
      headband("#f1f1f1");
      for (const sd of [-1, 1]) {
        const p = pivot(sd * 0.3, L + 0.02, -0.05, 0, -sd * 0.12);
        const kk = kit(scene, p, mat);
        kk.box(0.3, 0.75, 0.12, "#ffffff", 0, 0.375, 0);
        kk.box(0.16, 0.6, 0.02, "#ffb3c6", 0, 0.35, -0.065);
        const top = new TransformNode("ear", scene);
        top.parent = p;
        top.position.y = 0.75;
        top.rotation.x = sd > 0 ? -0.9 : -0.15;
        const kt = kit(scene, top, mat);
        kt.box(0.3, 0.42, 0.12, "#ffffff", 0, 0.2, 0);
        kt.box(0.16, 0.32, 0.02, "#ffb3c6", 0, 0.18, -0.065);
        kt.sphere(0.3, "#ffffff", 0, 0.4, 0).scaling.z = 0.4;
      }
      break;
    case "bear":
      headband("#5c3a1e");
      for (const sd of [-1, 1]) {
        const x = sd * Math.min(0.55, SQ * 0.72);
        badge(0.5, "#8b5a2b", x, L + 0.16, -0.05).scaling.y = 3.5;
        badge(0.28, "#d4a373", x, L + 0.14, -0.13);
      }
      break;
    case "headphones":
    case "cat-headphones": {
      const R = SIDE + 0.06;
      const H = Math.max(0.12, L + 0.12);
      const n = 9;
      // pałąk: łuk elipsy od jednej muszli do drugiej
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI, a1 = ((i + 1) / n) * Math.PI;
        const p0 = [Math.cos(a0) * R, -0.42 + Math.sin(a0) * (H + 0.42)], p1 = [Math.cos(a1) * R, -0.42 + Math.sin(a1) * (H + 0.42)];
        const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
        const seg = k.box(len + 0.04, 0.09, 0.2, i === 4 ? "#3a3a3a" : "#1f1f1f", (p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, 0);
        seg.rotation.z = Math.atan2(p1[1] - p0[1], p1[0] - p0[0]);
      }
      for (const sd of [-1, 1]) {
        const cup = k.cyl(0.62, 0.62, 0.22, "#1f1f1f", sd * (R + 0.08), -0.62, 0);
        cup.rotation.z = Math.PI / 2;
        const out = k.cyl(0.46, 0.46, 0.06, "#e63946", sd * (R + 0.2), -0.62, 0);
        out.rotation.z = Math.PI / 2;
      }
      break;
    }
    case "flower": {
      const R = SQ + 0.03, y = L - 0.04;
      for (const sd of [-1, 1]) {
        slab(2 * R, y - 0.04, y + 0.04, "#52b788", 0.08, 0, sd * R);
        slab(0.08, y - 0.04, y + 0.04, "#52b788", 2 * R, sd * R, 0);
      }
      const cols = ["#ff9ecf", "#ffffff", "#c77dff", "#ff6b6b"];
      let i = 0;
      for (const [fx, fz] of [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]]) {
        const x = fx * R, z = fz * R;
        for (let j = 0; j < 5; j++) {
          const a = (j / 5) * Math.PI * 2;
          k.sphere(0.17, cols[i % 4], x + Math.cos(a) * 0.1, y + 0.05, z + Math.sin(a) * 0.1).scaling.y = 0.6;
        }
        k.sphere(0.11, "#ffd60a", x, y + 0.09, z);
        i++;
      }
      break;
    }
    case "tiara": {
      const R = SQ + 0.03, y = L - 0.06;
      slab(2 * R + 0.06, y, y + 0.08, "#dfe7ff", 0.06, 0, -R);
      for (const sd of [-1, 1]) slab(0.06, y, y + 0.08, "#dfe7ff", R * 1.4, sd * (R + 0.03), -R * 0.3);
      for (let i = -2; i <= 2; i++) {
        const p = cone(0.18, 0, 0.36 - Math.abs(i) * 0.08, "#dfe7ff", y + 0.06, i * 0.2, -R, 4);
        p.rotation.y = Math.PI / 4;
        p.scaling.z = 0.4;
        if (i !== 0) k.sphere(0.07, "#bde0fe", i * 0.2, y + 0.1, -R - 0.03, true);
      }
      k.sphere(0.17, "#ff4d8d", 0, y + 0.14, -R - 0.04, true);
      break;
    }
    case "bee":
      headband("#222222");
      for (const sd of [-1, 1]) {
        const p = pivot(sd * 0.25, L + 0.05, -0.05, 0, -sd * 0.35);
        const kk = kit(scene, p, mat);
        kk.cyl(0.05, 0.05, 0.55, "#222222", 0, 0.27, 0);
        kk.sphere(0.24, "#ffd60a", 0, 0.58, 0);
        kk.box(0.25, 0.06, 0.25, "#222222", 0, 0.58, 0);
      }
      break;
    case "antlers":
      for (const sd of [-1, 1]) {
        const p = pivot(sd * Math.min(0.42, SQ * 0.6), L - 0.06, 0.05, 0, -sd * 0.35);
        const kk = kit(scene, p, mat);
        kk.cyl(0.1, 0.16, 0.65, "#8b5a2b", 0, 0.32, 0);
        const b1 = kk.cyl(0.06, 0.1, 0.35, "#8b5a2b", sd * 0.12, 0.42, 0);
        b1.rotation.z = -sd * 0.9;
        const b2 = kk.cyl(0.05, 0.1, 0.3, "#8b5a2b", -sd * 0.08, 0.6, 0);
        b2.rotation.z = sd * 0.7;
        const tip = kk.cyl(0.04, 0.1, 0.3, "#8b5a2b", sd * 0.08, 0.75, 0);
        tip.rotation.z = -sd * 0.5;
      }
      k.sphere(0.24, "#e63946", 0, -0.66, -0.66, true);
      break;
    case "horns":
      for (const sd of [-1, 1])
        bent(pivot(sd * Math.min(0.4, SQ * 0.6), L - 0.08, -0.05, 0, -sd * 0.45), [
          [0.3, 0.22, 0.28, 0, 0, "#8b0000"],
          [0.22, 0.0, 0.32, 0, sd * 0.6, "#a4161a"],
        ]);
      break;
    case "ltd-goldhorns":
      for (const sd of [-1, 1])
        bent(pivot(sd * (Math.min(SIDE, 0.75) - 0.08), Math.min(L, 0.2) - 0.2, 0, 0, -sd * 1.35), [
          [0.36, 0.3, 0.42, 0, 0, "#ffc300"],
          [0.3, 0.2, 0.4, 0, sd * 0.6, "#ffd23f"],
          [0.2, 0.0, 0.42, 0, sd * 0.6, "#ffe066"],
        ]);
      break;
    case "unicorn": {
      const p = pivot(0, L - 0.05, Math.max(-0.4, fit.front + 0.25), -0.35, 0);
      const kk = kit(scene, p, mat);
      kk.cyl(0, 0.3, 0.9, "#ffd60a", 0, 0.45, 0, true, 16);
      for (let i = 0; i < 3; i++) kk.torus(0.26 - i * 0.07, 0.04, "#fff1b8", 0, 0.18 + i * 0.22, 0);
      // grzywa: od czubka przez tył głowy
      for (let i = 0; i < 6; i++) {
        const a = (i / 5) * (Math.PI / 2);
        k.sphere(0.3, RAINBOW[i], 0, L - 0.05 - (1 - Math.cos(a)) * (L + 0.75), 0.05 + Math.sin(a) * (fit.back + 0.03));
      }
      for (const sd of [-1, 1]) {
        const e = cone(0.26, 0, 0.32, "#ffffff", L - 0.06, sd * Math.min(0.45, SQ * 0.65), 0.05, 4);
        e.rotation.y = Math.PI / 4;
        e.scaling.z = 0.45;
      }
      break;
    }
    case "dino": {
      const n = 4;
      for (let i = 0; i < n; i++) {
        const sp = cone(0.34, 0, 0.42 - Math.abs(i - 1.5) * 0.05, i % 2 ? "#52b788" : "#43aa8b", L - 0.06, 0, -0.42 + i * 0.28, 4);
        sp.rotation.y = Math.PI / 4;
        sp.scaling.x = 0.4;
      }
      for (let i = 0; i < 3; i++) {
        const y = -0.05 - i * 0.32;
        const sp = k.cyl(0, 0.3, 0.36, i % 2 ? "#52b788" : "#43aa8b", 0, y, fit.back + 0.14);
        sp.rotation.set(Math.PI / 2, 0, 0);
        sp.scaling.x = 0.4;
      }
      break;
    }
    case "ninja": {
      const y0 = -0.36, y1 = -0.16;
      // przy bujnych fryzurach opaska idzie pod włosami (widać ją na czole)
      const xs = Math.min(SIDE, 0.8) + 0.03, zf = Math.max(fit.front, -0.72) - 0.03, zb = Math.min(fit.back, 0.82) + 0.03;
      slab(2 * xs + 0.06, y0, y1, "#c1121f", 0.06, 0, zf);
      slab(2 * xs + 0.06, y0, y1, "#c1121f", 0.06, 0, zb);
      for (const sd of [-1, 1]) slab(0.06, y0, y1, "#c1121f", zb - zf, sd * xs, (zf + zb) / 2);
      slab(0.5, y0 + 0.02, y1 - 0.02, "#9aa3ad", 0.03, 0, zf - 0.04);
      slab(0.3, (y0 + y1) / 2 - 0.01, (y0 + y1) / 2 + 0.01, "#495057", 0.02, 0, zf - 0.06);
      k.box(0.18, 0.18, 0.12, "#9d0208", 0, (y0 + y1) / 2, zb + 0.06);
      for (const sd of [-1, 1]) {
        const t = k.box(0.12, 0.6, 0.05, "#c1121f", sd * 0.12, y0 - 0.25, zb + 0.12);
        t.rotation.set(0.45, 0, sd * 0.25);
      }
      break;
    }
    default:
      break;
  }
  return { node, spin };
}

/** Rzecz na plecach (tułów: środek 0,0,0; plecy to +z) */
export function buildBack(scene: Scene, id: string, torso: TransformNode, mat: Mat): { node: TransformNode; spin?: Mesh } {
  const node = new TransformNode("back", scene);
  node.parent = torso;
  node.position.z = 0.5;
  const k = kit(scene, node, mat);
  const wings = (color: string, edge: string, shape: "angel" | "bat" | "butterfly" | "dragon" | "rainbow") => {
    for (const s of [-1, 1]) {
      const w = new TransformNode("wing", scene);
      w.parent = node;
      w.position.set(s * 0.4, 0.3, 0.15);
      w.rotation.y = s * 0.35;
      const kw = kit(scene, w, mat);
      if (shape === "butterfly") {
        kw.sphere(1.3, color, s * 0.6, 0.35, 0).scaling.z = 0.08;
        kw.sphere(0.9, edge, s * 0.5, -0.5, 0).scaling.z = 0.08;
      } else if (shape === "rainbow") {
        RAINBOW.forEach((c, i) => {
          const f = kw.box(0.25, 1.6 - i * 0.15, 0.08, c, s * (0.2 + i * 0.22), 0.2 + i * 0.05, 0);
          f.rotation.z = -s * (0.3 + i * 0.12);
        });
      } else {
        for (let i = 0; i < 4; i++) {
          const f = kw.box(0.3, 1.4 - i * 0.22, 0.08, i === 3 ? edge : color, s * (0.25 + i * 0.28), 0.1 + i * 0.05, 0);
          f.rotation.z = -s * (0.35 + i * 0.15);
          if (shape === "bat" || shape === "dragon") f.scaling.x = 0.7;
        }
      }
    }
  };
  let spin: Mesh | undefined;
  switch (id) {
    case "backpack":
    case "backpack-mini":
    case "backpack-studs":
    case "ballnet":
      k.box(1.3, 1.4, 0.5, "#e76f51", 0, -0.1, 0.25);
      k.box(1.0, 0.5, 0.15, "#f4a261", 0, -0.35, 0.55);
      break;
    case "teddy":
      k.sphere(0.9, "#b5835a", 0, -0.3, 0.45);
      k.sphere(0.65, "#b5835a", 0, 0.45, 0.45);
      for (const s of [-1, 1]) k.sphere(0.25, "#b5835a", s * 0.25, 0.75, 0.45);
      k.sphere(0.2, "#e9c46a", 0, 0.38, 0.75);
      break;
    case "guitar":
    case "guitar-case": {
      const g = k.cyl(0.9, 0.9, 0.2, "#d62828", 0.2, -0.3, 0.2);
      g.rotation.x = Math.PI / 2;
      g.rotation.z = 0.5;
      const n = k.box(0.15, 1.3, 0.1, "#6b4430", -0.2, 0.55, 0.2);
      n.rotation.z = 0.5;
      break;
    }
    case "sword-back": {
      const b = k.box(0.18, 2.2, 0.06, "#c9d1d9", 0, 0.2, 0.1);
      b.rotation.z = 0.6;
      const g = k.box(0.6, 0.12, 0.12, "#8d6e63", -0.45, -0.55, 0.1);
      g.rotation.z = 0.6;
      break;
    }
    case "turtle":
      k.sphere(1.8, "#2d6a4f", 0, 0, 0.1, false).scaling.z = 0.45;
      for (const [x, y] of [[0, 0], [-0.45, 0.35], [0.45, 0.35], [-0.45, -0.35], [0.45, -0.35]]) k.sphere(0.45, "#95d5b2", x, y, 0.45).scaling.z = 0.3;
      break;
    case "cape-red":
    case "cape-purple": {
      const c = k.box(1.8, 2.6, 0.06, id === "cape-red" ? "#d62828" : "#7b2cbf", 0, -0.45, 0.12);
      c.rotation.x = 0.12;
      k.box(1.9, 0.2, 0.3, "#ffd60a", 0, 0.9, 0);
      break;
    }
    case "wings-angel":
      wings("#ffffff", "#e0e7ff", "angel");
      break;
    case "wings-bat":
      wings("#2b2b2b", "#6d0f1b", "bat");
      break;
    case "wings-butterfly":
      wings("#ff70a6", "#70d6ff", "butterfly");
      break;
    case "wings-dragon":
      wings("#2a9d8f", "#e9c46a", "dragon");
      break;
    case "rainbow-wings":
      wings("#ff4d6d", "#8338ec", "rainbow");
      break;
    case "predator-wings":
      wings("#1b1b1b", "#e63946", "dragon");
      break;
    case "ltd-firewings":
      wings("#ff6b00", "#ffd000", "dragon");
      break;
    case "ltd-diamondwings":
      wings("#b9f2ff", "#ffffff", "angel");
      break;
    case "surfboard":
    case "skateboard": {
      const b = k.sphere(1.2, "#00b4d8", 0, 0.1, 0.2);
      b.scaling.set(0.45, 1.9, 0.12);
      k.box(0.12, 1.8, 0.04, "#ffffff", 0, 0.1, 0.34);
      break;
    }
    case "quiver": {
      const q = k.cyl(0.4, 0.4, 1.5, "#6b4430", 0.2, 0, 0.25);
      q.rotation.z = 0.35;
      for (let i = 0; i < 3; i++) {
        const a = k.box(0.05, 0.6, 0.05, "#c9d1d9", 0.1 + i * 0.12, 0.9 + i * 0.05, 0.25);
        a.rotation.z = 0.35;
        k.cyl(0, 0.16, 0.16, "#d62828", 0.1 + i * 0.12 - 0.12, 1.25 + i * 0.05, 0.25);
      }
      break;
    }
    case "balloons":
      for (const [x, y, c] of [[-0.5, 2.2, "#ff4d6d"], [0.1, 2.7, "#ffd60a"], [0.6, 2.1, "#3a86ff"]] as const) {
        k.sphere(0.8, c, x, y, 0.3).scaling.y = 1.15;
        k.cyl(0.015, 0.015, y, "#dddddd", x * 0.5, y / 2 - 0.2, 0.3);
      }
      break;
    case "shield-back":
      k.cyl(1.4, 1.4, 0.12, "#3a86ff", 0, 0, 0.1).rotation.x = Math.PI / 2;
      k.cyl(0.8, 0.8, 0.14, "#ffd60a", 0, 0, 0.12).rotation.x = Math.PI / 2;
      k.sphere(0.3, "#c9d1d9", 0, 0, 0.22);
      break;
    case "scooter-back": {
      const d = k.box(0.35, 0.1, 1.8, "#111111", 0.3, -0.1, 0.35);
      d.rotation.x = 1.2;
      k.box(0.06, 1.6, 0.06, "#263238", 0.3, 0.55, 0.15);
      k.box(0.7, 0.07, 0.07, "#263238", 0.3, 1.35, 0.15);
      k.cyl(0.38, 0.38, 0.16, "#212121", 0.3, -0.9, 0.35).rotation.z = Math.PI / 2;
      k.box(0.3, 0.08, 0.4, "#00e676", 0.3, -0.05, 0.4, true);
      break;
    }
    case "wings-fairy":
      for (const s of [-1, 1]) {
        k.sphere(1.0, "#c8f4ff", s * 0.7, 0.55, 0.2).scaling.set(1, 1.5, 0.06);
        k.sphere(0.7, "#ffc8f0", s * 0.55, -0.35, 0.2).scaling.set(1, 1.4, 0.06);
      }
      break;
    case "jetpack":
      for (const s of [-1, 1]) {
        k.cyl(0.55, 0.55, 1.5, "#9aa3ad", s * 0.35, -0.05, 0.35);
        k.cyl(0.4, 0.2, 0.3, "#495057", s * 0.35, -0.95, 0.35);
        const f = k.cyl(0.3, 0, 0.5, "#ff9f1c", s * 0.35, -1.35, 0.35, true);
        if (s === 1) spin = f;
      }
      k.box(0.3, 0.9, 0.3, "#e63946", 0, 0.1, 0.3);
      break;
    default:
      break;
  }
  return { node, spin };
}

/** Rzecz na szyi (tuż pod głową, na przodzie tułowia) */
export function buildNeck(scene: Scene, id: string, torso: TransformNode, mat: Mat): TransformNode {
  const node = new TransformNode("neck", scene);
  node.parent = torso;
  node.position.y = 0.95;
  const k = kit(scene, node, mat);
  switch (id) {
    case "bowtie":
      for (const s of [-1, 1]) k.cyl(0, 0.35, 0.35, "#d62828", s * 0.18, -0.12, -0.54, false, 3).rotation.z = (s * Math.PI) / 2;
      k.box(0.14, 0.14, 0.1, "#9d0208", 0, -0.12, -0.55);
      break;
    case "tie":
      k.box(0.22, 0.2, 0.08, "#1d3557", 0, -0.1, -0.54);
      k.box(0.26, 0.9, 0.06, "#1d3557", 0, -0.62, -0.53);
      break;
    case "scarf":
    case "scarf-stripe":
      k.box(1.4, 0.3, 1.1, "#e76f51", 0, -0.02, 0);
      k.box(0.3, 0.9, 0.12, "#e76f51", 0.35, -0.5, -0.56);
      break;
    case "necklace":
    case "chain-silver":
    case "star-necklace":
    case "lock-chain": {
      const t = k.torus(1.0, 0.07, "#ffc300", 0, -0.05, -0.1, true);
      t.scaling.z = 1.2;
      k.box(0.2, 0.28, 0.08, "#ffc300", 0, -0.45, -0.55, true);
      break;
    }
    case "medal":
      k.box(0.12, 0.6, 0.05, "#1d4ed8", -0.12, -0.3, -0.53).rotation.z = 0.25;
      k.box(0.12, 0.6, 0.05, "#d62828", 0.12, -0.3, -0.53).rotation.z = -0.25;
      k.cyl(0.4, 0.4, 0.08, "#ffc300", 0, -0.7, -0.56, true).rotation.x = Math.PI / 2;
      break;
    case "bandana": {
      const b = k.cyl(0, 0.9, 0.5, "#c1121f", 0, -0.2, -0.52, false, 3);
      b.rotation.x = Math.PI / 2;
      b.rotation.y = Math.PI;
      b.scaling.y = 0.1;
      break;
    }
    case "pearls":
      for (let i = 0; i < 9; i++) {
        const a = (i / 8) * Math.PI - Math.PI / 2;
        k.sphere(0.14, "#f8f4ec", Math.sin(a) * 0.5, -0.1 - Math.cos(a) * 0.3 + 0.2, -0.55, true);
      }
      break;
    case "lei":
      for (let i = 0; i < 10; i++) {
        const a = (i / 9) * Math.PI - Math.PI / 2;
        k.sphere(0.2, ["#ff6b9d", "#ffd60a", "#ffffff", "#ff9f1c"][i % 4], Math.sin(a) * 0.62, -0.12 - Math.cos(a) * 0.32 + 0.2, -0.56);
      }
      break;
    case "bellcollar":
      k.torus(1.05, 0.1, "#e63946", 0, -0.04, -0.05).scaling.z = 1.1;
      k.sphere(0.28, "#ffc300", 0, -0.3, -0.56, true);
      break;
    case "stethoscope":
      k.torus(0.95, 0.06, "#3a3a3a", 0, -0.25, -0.5).scaling.z = 0.3;
      k.cyl(0.3, 0.3, 0.08, "#b0bec5", 0, -0.95, -0.55).rotation.x = Math.PI / 2;
      break;
    case "scarf-blue":
      k.box(1.4, 0.3, 1.1, "#3a86ff", 0, -0.02, 0);
      k.box(0.3, 0.9, 0.12, "#3a86ff", -0.35, -0.5, -0.56);
      break;
    case "headphones-neck":
      k.torus(1.2, 0.12, "#1f1f1f", 0, -0.05, 0);
      for (const s of [-1, 1]) k.cyl(0.4, 0.4, 0.28, "#d62828", s * 0.62, -0.1, 0).rotation.z = Math.PI / 2;
      break;
    default:
      break;
  }
  return node;
}

/**
 * Dodatek przy twarzy (okulary, kolczyki) - prosta wersja z klocków, zanim wczytają się gładkie modele.
 * Węzeł w środku głowy (głowa ±0.6, przód -z).
 */
export function buildAcc(scene: Scene, id: string, head: TransformNode, mat: Mat): TransformNode {
  const node = new TransformNode("acc", scene);
  node.parent = head;
  const k = kit(scene, node, mat);
  if (/glasses|shades/.test(id)) {
    const frame = id === "glasses-round" ? "#c9a227" : id === "shades-heart" ? "#ff4d8d" : id === "glasses-sport" ? "#ff7b00" : "#1b1b1b";
    const lens = id === "glasses-round" || id === "glasses-thick" ? "#cfe8ff" : "#111111";
    for (const s of [-1, 1]) {
      k.box(0.3, 0.22, 0.04, frame, s * 0.2, 0.12, -0.64);
      k.box(0.24, 0.16, 0.02, lens, s * 0.2, 0.12, -0.665);
      k.box(0.04, 0.05, 0.6, frame, s * 0.62, 0.15, -0.34);
    }
    k.box(0.12, 0.04, 0.04, frame, 0, 0.16, -0.64);
  } else if (id === "bandaid") {
    k.box(0.32, 0.08, 0.02, "#f2c79b", 0, 0.0, -0.61);
  } else {
    const color = id === "hoops" ? "#ffc300" : id === "earrings-star" ? "#ffd60a" : id === "earbuds" ? "#f5f5f5" : "#d9dee4";
    for (const s of [-1, 1]) {
      if (id === "hoops") k.torus(0.22, 0.04, color, s * 0.63, -0.2, 0.05).rotation.z = Math.PI / 2;
      else k.sphere(id === "earbuds" ? 0.14 : 0.08, color, s * 0.62, -0.05, 0.05, id !== "earbuds");
    }
  }
  return node;
}
