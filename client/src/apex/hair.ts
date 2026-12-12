// Fryzury dla klockowej postaci - złożone z prostych brył (kolor włosów wybiera gracz).
// Głowa ma 1.2 jednostki i środek w (0,0,0); przód postaci to -z. Twarz: oczy ok. y = 0.12, brwi do y = 0.27.
//
// Włosy to "skorupa" 0.07 nad głową (zewnętrzny wymiar 0.67) plus elementy fryzury. Czapka zakrywająca
// (cover) ma dolną krawędź na linii HAT_LINE: wtedy wszystko nad tą linią znika, a reszta (boki, tył, kucyki)
// jest przycinana do niej - włosy wychodzą spod czapki i nic nie przebija jej ścianek.
// Czapki-dodatki (uszy, rogi, korony, słuchawki) nie ścinają włosów - dopasowują się do nich wg `hairFit`.
// Kopia engine/hair.ts dla silnika Apex: ten sam kod, graf sceny z sceneShim.ts. Zmiany wprowadzaj w obu plikach.
import { Color3, Mesh, MeshBuilder, Scene, StandardMaterial, TransformNode } from "./sceneShim.ts";

type Mat = (scene: Scene, color: string | Color3, emissive?: boolean) => StandardMaterial;

/** dolna krawędź czapek zakrywających (układ środka głowy) */
export const HAT_LINE = 0.32;
/** jak czapka traktuje włosy: none = włosy całe, cover = ścięte na linii czapki, full = bez włosów (hełm) */
export type HairCut = "none" | "cover" | "full";

/** wymiary fryzury (układ środka głowy) - do dopasowania dodatków na głowie */
export interface HairFit {
  /** najwyższy punkt włosów nad środkiem głowy (kolce, koki, irokezy) */
  top: number;
  /** wierzch "czaszki" z włosów - tu stoją opaski, wianki, korony i kapelusze */
  base: number;
  /** połowa szerokości kwadratu na wierzchu (korony, wianki) */
  sq: number;
  /** boki / przód / tył na wysokości czoła i uszu */
  side: number;
  front: number;
  back: number;
}
export const BALD: HairFit = { top: 0.6, base: 0.6, sq: 0.6, side: 0.6, front: -0.6, back: 0.6 };
const FITS = new WeakMap<object, HairFit>();
/** wymiary fryzury zbudowanej przez buildHair (łysa głowa, gdy brak) */
export function hairFit(node: TransformNode | null | undefined): HairFit {
  return (node && FITS.get(node)) || BALD;
}

/** ciemniejszy / jaśniejszy odcień koloru #rrggbb */
function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return "#" + [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => f(v).toString(16).padStart(2, "0")).join("");
}

const RAINBOW = ["#ff4d6d", "#ff9f1c", "#ffd60a", "#52b788", "#3a86ff", "#8338ec"];
/** zewnętrzny wymiar skorupy włosów */
const S = 0.67;

/**
 * Fryzura na głowie. `hair` to id z katalogu (np. "hair-bob"), `color` kolor włosów gracza (stałe kolory ma tęcza, ogień i galaktyka).
 * `cut`: czy czapka ścina włosy (true = zwykła czapka, jak "cover").
 */
export function buildHair(scene: Scene, hair: string, color: string, parent: TransformNode, mat: Mat, cut: boolean | HairCut): TransformNode {
  const node = new TransformNode("hair", scene);
  node.parent = parent;
  const mode: HairCut = cut === true ? "cover" : cut === false ? "none" : cut;
  if (!hair || hair === "none" || mode === "full") return node;
  const clip = mode === "cover" ? HAT_LINE : Infinity;
  const c0 = /^#[0-9a-fA-F]{6}$/.test(color) ? color : "#4a2f1b";
  const c = hair === "hair-rainbow" ? RAINBOW[0] : hair === "hair-flame" ? "#ff6b00" : hair === "hair-galaxy" ? "#4b2fb8" : c0;
  const d = shade(c, 0.78);
  const dd = shade(c, 0.62);
  const l = shade(c, 1.18);

  // ---- wymiary do dopasowania dodatków (liczone na końcu z listy brył) ----
  const boxes: number[][] = [];
  const balls: number[][] = [];
  const track = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => void boxes.push([x0, x1, y0, y1, z0, z1]);
  /** elipsoida: środek, promień poziomy i pionowy */
  const trackBall = (x: number, y: number, z: number, r: number, ry: number) => void balls.push([x, y, z, r, ry]);
  const computeFit = (): HairFit => {
    const fit: HairFit = { ...BALD };
    for (const [x0, x1, y0, y1, z0, z1] of boxes) if (x1 > -0.45 && x0 < 0.45 && z1 > -0.45 && z0 < 0.45) fit.top = Math.max(fit.top, y1);
    for (const [x, y, z, r, ry] of balls) if (Math.abs(x) < 0.45 + r && Math.abs(z) < 0.45 + r) fit.top = Math.max(fit.top, y + ry * Math.sqrt(Math.max(0, 1 - (Math.max(0, Math.abs(x) - 0.3) ** 2 + Math.max(0, Math.abs(z) - 0.3) ** 2) / (r * r))));
    /** połowa szerokości kuli na wysokości h */
    const at = (b: number[], h: number) => {
      const [, y, , r, ry] = b;
      const k = 1 - ((h - y) / ry) ** 2;
      return k > 0 ? r * Math.sqrt(k) : -1;
    };
    for (const [x0, x1, , y1, z0, z1] of boxes) if (x1 - x0 >= 0.9 && z1 - z0 >= 0.9) fit.base = Math.max(fit.base, y1);
    // kula: "wierzch" tam, gdzie jest szeroka jak głowa (tam opiera się wianek czy opaska)
    for (const [, y, , r, ry] of balls) if (r >= 0.6) fit.base = Math.max(fit.base, y + ry * Math.sqrt(Math.max(0, 1 - (0.6 / r) ** 2)));
    const ringY = fit.base - 0.1;
    for (const [x0, x1, y0, y1, z0, z1] of boxes) if (y1 > Math.max(0.55, ringY - 0.05) && y0 < fit.base) fit.sq = Math.max(fit.sq, -x0, x1, -z0, z1);
    for (const b of balls) {
      const w = at(b, ringY);
      if (w > 0) fit.sq = Math.max(fit.sq, Math.abs(b[0]) + w, Math.abs(b[2]) + w);
    }
    for (const [x0, x1, y0, y1, z0, z1] of boxes) {
      if (y1 <= 0.12 || y0 >= 0.5) continue;
      if (z0 < 0.3 && z1 > -0.5) fit.side = Math.max(fit.side, -x0, x1);
      if (x1 > -0.4 && x0 < 0.4) {
        fit.front = Math.min(fit.front, z0);
        fit.back = Math.max(fit.back, z1);
      }
    }
    for (const b of balls) {
      const h = Math.min(0.5, Math.max(0.12, b[1]));
      const w = at(b, h);
      if (w <= 0) continue;
      if (b[2] - w < 0.3) fit.side = Math.max(fit.side, Math.abs(b[0]) + w);
      if (Math.abs(b[0]) < 0.4 + w) {
        fit.front = Math.min(fit.front, b[2] - w);
        fit.back = Math.max(fit.back, b[2] + w);
      }
    }
    return fit;
  };
  const add = (m: Mesh, col: string, x: number, y: number, z: number, em = false) => {
    m.parent = node;
    m.material = mat(scene, col, em);
    m.position.set(x, y, z);
    m.isPickable = false;
    return m;
  };
  /** prostopadłościan od-do (przycinany do linii czapki) */
  const vb = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, col = c, em = false): Mesh | null => {
    y1 = Math.min(y1, clip);
    if (y1 - y0 < 0.015) return null;
    track(x0, x1, y0, y1, z0, z1);
    return add(MeshBuilder.CreateBox("h", { width: x1 - x0, height: y1 - y0, depth: z1 - z0 }, scene), col, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, em);
  };
  /** prostopadłościan wg środka (obracany - przycinamy w całości, gdy wystaje nad linię) */
  const box = (w: number, h: number, dd2: number, col: string, x: number, y: number, z: number, em = false): Mesh | null => {
    const r = Math.max(w, h, dd2) / 2;
    if (y + Math.min(r, h / 2 + 0.1) > clip + 0.02) return null;
    track(x - w / 2, x + w / 2, y - h / 2, y + h / 2, z - dd2 / 2, z + dd2 / 2);
    return add(MeshBuilder.CreateBox("h", { width: w, height: h, depth: dd2 }, scene), col, x, y, z, em);
  };
  /** kula (elipsoida) - znika, gdy wystaje nad linię czapki */
  const sph = (dia: number, col: string, x: number, y: number, z: number, sy = 1, em = false): Mesh | null => {
    const ry = (dia / 2) * sy;
    if (y + ry * 0.35 > clip) return null;
    trackBall(x, y, z, dia / 2, ry);
    const m = add(MeshBuilder.CreateSphere("h", { diameter: dia, segments: 10 }, scene), col, x, y, z, em);
    m.scaling.y = sy;
    return m;
  };
  /** kolec / stożek (ostrosłup przy t = 4) */
  const spike = (db: number, h: number, col: string, x: number, y: number, z: number, rx = 0, rz = 0, t = 4, em = false): Mesh | null => {
    if (y > clip - 0.05) return null;
    track(x - db / 2, x + db / 2, y - h / 2, y + h / 2, z - db / 2, z + db / 2);
    const m = add(MeshBuilder.CreateCylinder("h", { diameterTop: 0, diameterBottom: db, height: h, tessellation: t }, scene), col, x, y, z, em);
    m.rotation.set(rx, t === 4 ? Math.PI / 4 : 0, rz);
    return m;
  };

  // ---- elementy wspólne ----
  /** wierzch: skorupa nad głową */
  const cap = (top = 0.74, col = c) => vb(-S, S, 0.55, top, -S, S, col);
  /** tył głowy od `bottom` do góry */
  const back = (bottom: number, out = S, w = S) => vb(-w, w, bottom, 0.62, 0.55, out, d);
  /** boki (skronie) od `bottom` w górę; zf = jak daleko do przodu */
  const sides = (bottom: number, zf = -0.42, out = S) => {
    for (const s of [-1, 1]) vb(s > 0 ? 0.58 : -out, s > 0 ? out : -0.58, bottom, 0.62, zf, S, d);
  };
  /** grzywka nad czołem (dolna krawędź `bottom`, z ząbkami pasm) */
  const fringe = (bottom = 0.38, col = c, teeth = true) => {
    vb(-S, S, bottom, 0.74, -S - 0.01, -0.56, col);
    if (teeth) for (let i = 0; i < 4; i++) vb(-0.55 + i * 0.32, -0.38 + i * 0.32, bottom - 0.07, bottom, -S - 0.005, -0.59, col);
  };
  /** pasemka na wierzchu (rozjaśnienie, żeby było widać kierunek czesania) */
  const streaks = (col = l, n = 3) => {
    for (let i = 0; i < n; i++) vb(-0.45 + i * (0.9 / (n - 1)) - 0.06, -0.45 + i * (0.9 / (n - 1)) + 0.06, 0.74, 0.76, -0.55, 0.45, col);
  };
  /** gumka do włosów */
  const band = (x: number, y: number, z: number, w = 0.3, col = "#e63946") => vb(x - w / 2, x + w / 2, y - 0.06, y + 0.06, z - w / 2, z + w / 2, col);
  /** pasmo zwisające od (x, top, z) w dół */
  const strand = (x: number, top: number, z: number, w: number, len: number, col = c, dz = w) => vb(x - w / 2, x + w / 2, top - len, top, z - dz / 2, z + dz / 2, col);
  /** warkocz z kulek */
  const plait = (x: number, y: number, z: number, len: number, w = 0.28) => {
    const n = Math.round(len / 0.2);
    for (let i = 0; i < n; i++) sph(w * (1 - i * 0.025), i % 2 ? d : c, x, y - i * 0.2, z + (i % 2 ? 0.015 : -0.015), 0.9);
  };
  /** standardowa krótka fryzura: wierzch, grzywka, boki, tył */
  const basic = (bottomBack = -0.1, bottomSides = 0.1, fr = 0.38) => {
    cap();
    fringe(fr);
    sides(bottomSides);
    back(bottomBack);
  };
  /** długie proste włosy do ramion i niżej */
  const longHair = (bottom: number, col = c, sideCol = d) => {
    vb(-0.7, 0.7, bottom, 0.62, 0.52, 0.72, col);
    for (const s of [-1, 1]) vb(s > 0 ? 0.58 : -0.72, s > 0 ? 0.72 : -0.58, bottom + 0.15, 0.62, -0.45, 0.72, sideCol);
  };

  switch (hair) {
    case "hair-short":
    case "hair-curtains":
    case "hair-crop":
      basic();
      streaks(l, 3);
      break;
    case "hair-buzz":
      vb(-0.635, 0.635, 0.56, 0.645, -0.635, 0.635, c);
      vb(-0.635, 0.635, 0.4, 0.645, -0.635, -0.58, c);
      for (const s of [-1, 1]) vb(s > 0 ? 0.58 : -0.635, s > 0 ? 0.635 : -0.58, 0.1, 0.62, -0.3, 0.635, d);
      vb(-0.635, 0.635, -0.15, 0.62, 0.58, 0.635, d);
      break;
    case "hair-sidepart":
      cap();
      vb(-S, 0.2, 0.36, 0.74, -S - 0.01, -0.56, c);
      vb(0.2, S, 0.48, 0.74, -S - 0.01, -0.56, c);
      vb(0.12, 0.2, 0.74, 0.77, -0.68, 0.3, dd);
      vb(-0.55, 0.12, 0.74, 0.8, -0.68, 0.3, l);
      sides(0.1);
      back(-0.1);
      break;
    case "hair-messy":
      basic(-0.15, 0.05, 0.36);
      for (const [x, z, h, r] of [[-0.4, -0.25, 0.32, 0.45], [0.05, -0.4, 0.36, -0.3], [0.4, 0.05, 0.3, -0.55], [-0.25, 0.3, 0.34, 0.35], [0.25, 0.35, 0.3, 0.6], [0, 0, 0.3, 0.1]] as number[][]) {
        const m = box(0.3, h, 0.3, z > 0 ? d : l, x, 0.78, z);
        if (m) m.rotation.set(r * 0.6, r, r);
      }
      break;
    case "hair-spiky":
    case "hair-punkspikes":
      basic();
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        const rr = i === 8 ? 0 : 0.36;
        spike(0.36, 0.52, i % 2 ? c : l, Math.cos(a) * rr, 0.95, Math.sin(a) * rr, Math.sin(a) * 0.45, -Math.cos(a) * 0.45);
      }
      spike(0.4, 0.6, c, 0, 0.98, 0);
      break;
    case "hair-slick":
      cap(0.78);
      vb(-S, S, 0.5, 0.78, -S - 0.01, -0.5, c);
      for (let i = 0; i < 3; i++) vb(-0.42 + i * 0.42 - 0.05, -0.42 + i * 0.42 + 0.05, 0.78, 0.8, -0.62, 0.66, l);
      sides(0.0);
      back(-0.45, 0.72);
      vb(-0.6, 0.6, -0.5, -0.35, 0.6, 0.76, dd);
      break;
    case "hair-pompadour":
      cap();
      sides(0.15);
      back(-0.1);
      vb(-0.6, 0.6, 0.55, 1.05, -0.74, 0.05, c);
      vb(-0.55, 0.55, 1.05, 1.13, -0.7, 0.0, l);
      vb(-0.6, 0.6, 0.6, 1.0, -0.78, -0.72, d);
      break;
    case "hair-quiff":
      cap();
      sides(0.1);
      back(-0.1);
      fringe(0.48, c, false);
      for (const [y, z, w] of [[0.85, -0.55, 0.9], [1.0, -0.66, 0.7], [1.1, -0.74, 0.45]] as number[][]) vb(-w / 2, w / 2, 0.7, y, z - 0.16, z + 0.16, y > 1 ? l : c);
      break;
    case "hair-mohawk":
      vb(-0.62, 0.62, 0.56, 0.63, -0.62, 0.62, dd);
      vb(-0.14, 0.14, 0.6, 1.05, -0.68, 0.7, c);
      vb(-0.1, 0.1, 1.05, 1.12, -0.6, 0.62, l);
      vb(-0.14, 0.14, 0.1, 0.62, 0.6, 0.72, c);
      for (const s of [-1, 1]) vb(s > 0 ? 0.58 : -0.62, s > 0 ? 0.62 : -0.58, 0.15, 0.6, -0.2, 0.6, dd);
      break;
    case "hair-tallmohawk":
      vb(-0.62, 0.62, 0.56, 0.63, -0.62, 0.62, dd);
      for (let i = 0; i < 5; i++) {
        const m = spike(0.42, 1.0 - Math.abs(i - 2) * 0.12, i % 2 ? l : c, 0, 1.05 - Math.abs(i - 2) * 0.06, -0.48 + i * 0.24);
        if (m) m.scaling.x = 0.42;
      }
      vb(-0.13, 0.13, 0.6, 0.85, -0.66, 0.66, c);
      vb(-0.13, 0.13, 0.0, 0.62, 0.6, 0.72, c);
      for (const s of [-1, 1]) vb(s > 0 ? 0.58 : -0.62, s > 0 ? 0.62 : -0.58, 0.15, 0.6, -0.2, 0.6, dd);
      break;
    case "hair-fauxhawk":
      basic(-0.05, 0.2, 0.42);
      vb(-0.3, 0.3, 0.74, 0.92, -0.6, 0.55, c);
      for (let i = 0; i < 4; i++) spike(0.3, 0.32, l, 0, 1.0, -0.45 + i * 0.3, -0.25, 0);
      break;
    case "hair-afro":
    case "hair-bigafro": {
      // bujna kula nad i za głową - twarz zostaje odsłonięta
      const k = hair === "hair-bigafro" ? 1.3 : 1;
      if (clip < 1) {
        // pod czapką: puszysty wałek z boków i z tyłu
        sph(1.5 * k, c, 0, HAT_LINE - 0.26 * k, 0.4 * k, 0.6);
      } else {
        sph(2.0 * k, c, 0, 0.58 + 0.3 * (k - 1), 0.3 * k, 0.8);
        vb(-0.66, 0.66, 0.36, 0.8, -0.67, -0.4, c);
      }
      sph(1.0 * k, d, 0, -0.1, 0.5 * k, 1);
      break;
    }
    case "hair-curly":
    case "hair-fluffy":
      cap(0.7);
      back(-0.05);
      sides(0.1);
      for (let i = 0; i < 5; i++) sph(0.32, i % 2 ? d : c, -0.52 + i * 0.26, 0.42, -0.62);
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        sph(0.42, i % 2 ? d : l, Math.cos(a) * 0.38, 0.8, Math.sin(a) * 0.38);
      }
      sph(0.5, c, 0, 0.86, 0);
      for (let i = 0; i < 9; i++) {
        const a = (i / 8) * Math.PI;
        sph(0.4, i % 2 ? d : c, -Math.cos(a) * 0.62, 0.12 + 0.05 * (i % 2), 0.05 + Math.sin(a) * 0.6);
      }
      break;
    case "hair-wavy":
      cap();
      fringe(0.4);
      streaks(l, 3);
      for (let i = 0; i < 4; i++) {
        const y = 0.42 - i * 0.26;
        for (const s of [-1, 1]) sph(0.38, i % 2 ? d : c, s * (0.66 + (i % 2) * 0.05), y, 0.1 + (i % 2) * 0.08);
        for (let j = 0; j < 3; j++) sph(0.44, (i + j) % 2 ? d : c, -0.4 + j * 0.4, y, 0.66 + ((i + j) % 2) * 0.04);
      }
      break;
    case "hair-bob":
      cap(0.76);
      fringe(0.36);
      vb(-0.78, 0.78, -0.3, 0.62, 0.45, 0.78, c);
      for (const s of [-1, 1]) {
        vb(s > 0 ? 0.58 : -0.78, s > 0 ? 0.78 : -0.58, -0.3, 0.62, -0.5, 0.78, c);
        vb(s > 0 ? 0.6 : -0.79, s > 0 ? 0.79 : -0.6, -0.36, -0.28, -0.52, 0.79, d);
      }
      break;
    case "hair-pixie":
      cap(0.74);
      vb(-S, 0.1, 0.36, 0.74, -S - 0.01, -0.56, c);
      vb(0.1, S, 0.5, 0.74, -S - 0.01, -0.56, c);
      spike(0.3, 0.26, c, -0.5, 0.3, -0.63, 0, Math.PI, 4);
      sides(0.0, -0.3);
      back(-0.05);
      streaks(l, 2);
      break;
    case "hair-long":
    case "hair-grunge":
    case "hair-halfup":
    case "hair-ombre":
    case "hair-splitdye":
    case "hair-wolf":
    case "hair-wolfcut":
    case "hair-elf":
      cap();
      fringe(hair === "hair-wolf" ? 0.34 : 0.4);
      longHair(-1.25);
      streaks(l, 3);
      if (hair === "hair-wolf") {
        for (let i = 0; i < 5; i++) spike(0.3, 0.42, c, -0.56 + i * 0.28, -1.43, 0.62, Math.PI, 0);
        for (let i = 0; i < 5; i++) spike(0.3, 0.38, i % 2 ? l : c, -0.48 + i * 0.24, 0.86, -0.2 + (i % 2) * 0.35, 0.2, 0);
      }
      if (hair === "hair-elf") for (const s of [-1, 1]) strand(s * 0.48, 0.38, -0.66, 0.16, 1.2, l, 0.08);
      break;
    case "hair-longwavy":
      cap();
      fringe(0.4);
      streaks(l, 3);
      for (let i = 0; i < 6; i++) {
        const sw = (i % 2 ? 1 : -1) * 0.05;
        const col = i % 2 ? d : c;
        vb(-0.72 + sw, 0.72 + sw, 0.32 - i * 0.28, 0.62 - i * 0.28, 0.52, 0.74, col);
        for (const s of [-1, 1]) vb(s > 0 ? 0.58 + sw : -0.74 + sw, s > 0 ? 0.74 + sw : -0.58 + sw, 0.32 - i * 0.28, 0.62 - i * 0.28, -0.45, 0.74, col);
      }
      break;
    case "hair-bangs":
      cap();
      vb(-S, S, 0.3, 0.74, -S - 0.01, -0.56, c);
      for (let i = 0; i < 5; i++) vb(-0.6 + i * 0.25, -0.46 + i * 0.25, 0.24, 0.3, -S - 0.005, -0.59, c);
      longHair(-1.1);
      break;
    case "hair-emo":
    case "hair-emostreak":
    case "hair-scene":
    case "hair-sidecut":
    case "hair-skater":
      cap();
      vb(-S, S, 0.42, 0.74, -S - 0.01, -0.56, c);
      {
        const m = box(0.8, 0.62, 0.1, c, -0.2, 0.18, -0.68);
        if (m) m.rotation.z = 0.32;
        vb(-0.66, -0.2, 0.02, 0.45, -0.73, -0.63, d);
      }
      sides(-0.1);
      back(-0.3);
      break;
    case "hair-mullet":
      basic(-0.2, 0.15, 0.4);
      vb(-0.62, 0.62, -0.95, -0.1, 0.55, 0.74, c);
      for (let i = 0; i < 4; i++) vb(-0.55 + i * 0.32, -0.38 + i * 0.32, -1.05, -0.95, 0.56, 0.72, d);
      streaks(l, 3);
      break;
    case "hair-ponytail":
      basic();
      band(0, 0.3, 0.73, 0.3);
      vb(-0.16, 0.16, -0.75, 0.25, 0.72, 0.98, c);
      vb(-0.12, 0.12, -0.95, -0.75, 0.74, 0.96, d);
      break;
    case "hair-highponytail":
    case "hair-bubble":
      basic();
      band(0, 0.84, 0.5, 0.32);
      sph(0.42, c, 0, 0.84, 0.72);
      vb(-0.15, 0.15, -0.2, 0.84, 0.76, 1.02, c);
      vb(-0.11, 0.11, -0.4, -0.2, 0.78, 1.0, d);
      break;
    case "hair-pigtails":
      basic(-0.05);
      for (const s of [-1, 1]) {
        band(s * 0.78, 0.22, 0.25, 0.28);
        vb(s * 0.78 - 0.15, s * 0.78 + 0.15, -0.75, 0.18, 0.1, 0.4, c);
        vb(s * 0.78 - 0.11, s * 0.78 + 0.11, -0.92, -0.75, 0.13, 0.37, d);
      }
      break;
    case "hair-braid":
      basic();
      band(0, 0.28, 0.73, 0.28);
      plait(0, 0.12, 0.8, 1.4);
      band(0, -1.25, 0.8, 0.24);
      break;
    case "hair-twinbraids":
      basic(-0.05);
      for (const s of [-1, 1]) {
        plait(s * 0.74, 0.1, 0.3, 1.4);
        band(s * 0.74, -1.25, 0.3, 0.24, "#ff8fab");
      }
      break;
    case "hair-viking":
      basic(-0.1, 0.1, 0.4);
      vb(-0.69, 0.69, 0.44, 0.52, -0.69, 0.69, "#8b5a2b");
      for (const s of [-1, 1]) {
        plait(s * 0.74, 0.05, 0.2, 1.4, 0.3);
        band(s * 0.74, -1.22, 0.2, 0.26, "#c9a227");
      }
      break;
    case "hair-bun":
      basic();
      sph(0.62, c, 0, 0.98, 0.2);
      vb(-0.2, 0.2, 0.74, 0.8, 0.0, 0.4, d);
      band(0, 0.74, 0.2, 0.36, dd);
      streaks(l, 3);
      break;
    case "hair-topknot":
      cap(0.72);
      fringe(0.45, c, false);
      sides(0.15);
      back(-0.3);
      vb(-0.16, 0.16, 0.72, 1.08, -0.12, 0.2, c);
      band(0, 0.8, 0.04, 0.38, "#e63946");
      sph(0.36, l, 0, 1.12, 0.04);
      break;
    case "hair-doublebuns":
    case "hair-afropuffs":
      basic();
      for (const s of [-1, 1]) {
        sph(0.55, c, s * 0.42, 0.95, 0.12);
        band(s * 0.42, 0.75, 0.12, 0.3, d);
      }
      break;
    case "hair-spacebuns":
      basic(-0.2);
      for (const s of [-1, 1]) {
        sph(0.6, c, s * 0.5, 0.96, 0.08);
        band(s * 0.5, 0.75, 0.08, 0.34, "#ff8fab");
        vb(s * 0.62 - 0.1, s * 0.62 + 0.1, -0.7, 0.3, 0.2, 0.4, c);
      }
      break;
    case "hair-dreads":
    case "hair-boxbraids":
      cap(0.74);
      fringe(0.4, c, false);
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const x = Math.cos(a) * 0.7, z = 0.08 + Math.sin(a) * 0.68;
        if (z < -0.25) continue; // twarz zostaje odsłonięta
        const len = 1.05 + ((i * 37) % 5) * 0.1;
        strand(x, 0.6, z, 0.17, len, i % 3 ? c : d);
        band(x, 0.6 - len + 0.12, z, 0.2, ["#e63946", "#ffd60a", "#52b788"][i % 3]);
      }
      break;
    case "hair-beehive":
      cap(0.7);
      fringe(0.42, c, false);
      sides(0.15);
      back(-0.25);
      vb(-0.6, 0.6, 0.7, 1.2, -0.5, 0.62, c);
      vb(-0.48, 0.48, 1.2, 1.6, -0.38, 0.5, d);
      vb(-0.34, 0.34, 1.6, 1.86, -0.25, 0.38, c);
      vb(-0.2, 0.2, 1.86, 1.98, -0.12, 0.25, l);
      vb(-0.62, 0.62, 0.78, 0.86, -0.52, 0.64, "#e63946");
      break;
    case "hair-anime":
      basic(-0.15, 0.1, 0.36);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 + 0.3;
        spike(0.38, 0.72, i % 2 ? c : l, Math.cos(a) * 0.4, 0.98, Math.sin(a) * 0.4 + 0.05, Math.sin(a) * 0.65, -Math.cos(a) * 0.65);
      }
      spike(0.42, 0.8, c, 0, 1.12, 0.05);
      for (const s of [-1, 1]) strand(s * 0.5, 0.4, -0.66, 0.2, 0.75, c, 0.1);
      {
        const m = box(0.26, 0.55, 0.1, l, 0.05, 0.25, -0.7);
        if (m) m.rotation.z = 0.35;
      }
      break;
    case "hair-rainbow":
      for (let i = 0; i < RAINBOW.length; i++) {
        const w = S - i * 0.06;
        vb(-w, w, 0.55 + i * 0.1, 0.65 + i * 0.1, -w - i * 0.02, w - i * 0.04, RAINBOW[i]);
      }
      vb(-S, S, 0.38, 0.6, -S - 0.01, -0.56, RAINBOW[0]);
      for (let i = 0; i < RAINBOW.length; i++) vb(-S, S, 0.42 - i * 0.22, 0.64 - i * 0.22, 0.55, 0.7, RAINBOW[i]);
      for (const s of [-1, 1]) for (let i = 0; i < 3; i++) vb(s > 0 ? 0.58 : -0.68, s > 0 ? 0.68 : -0.58, 0.4 - i * 0.22, 0.62 - i * 0.22, -0.42, 0.66, RAINBOW[(i + (s > 0 ? 3 : 0)) % 6]);
      break;
    case "hair-flame":
      vb(-0.64, 0.64, 0.55, 0.7, -0.64, 0.64, "#c1121f");
      vb(-0.64, 0.64, 0.42, 0.7, -0.66, -0.56, "#e63946");
      for (const s of [-1, 1]) vb(s > 0 ? 0.58 : -0.64, s > 0 ? 0.64 : -0.58, 0.15, 0.62, -0.35, 0.64, "#c1121f");
      vb(-0.64, 0.64, -0.1, 0.62, 0.58, 0.66, "#c1121f");
      for (let i = 0; i < 7; i++) {
        const col = i % 3 === 0 ? "#ffd60a" : i % 3 === 1 ? "#ff6b00" : "#e63946";
        spike(0.42 - (i % 2) * 0.08, 0.75 + (i % 3) * 0.25, col, (i % 2 ? 1 : -1) * 0.12, 0.98 + (i % 3) * 0.12, -0.5 + i * 0.17, 0, (i % 2 ? -1 : 1) * 0.18, 4, true);
      }
      spike(0.36, 0.6, "#ff6b00", 0, 0.25, 0.7, 0.4, 0, 4, true);
      break;
    case "hair-galaxy":
      cap();
      fringe(0.4);
      longHair(-1.25);
      for (let i = 0; i < 12; i++) sph(0.07 + (i % 3) * 0.03, i % 2 ? "#ffffff" : "#7df9ff", -0.55 + ((i * 0.37) % 1.1), 0.45 - ((i * 0.19) % 1.6), 0.73, 1, true);
      for (let i = 0; i < 5; i++) sph(0.08, "#ffffff", -0.45 + i * 0.22, 0.75, -0.35 + (i % 2) * 0.5, 1, true);
      break;
    default:
      basic();
  }
  FITS.set(node, computeFit());
  return node;
}
