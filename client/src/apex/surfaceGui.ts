// Napis i obraz na ścianie klocka (Part.gui) - rysowane jako naklejka silnika Apex (WebGL i WebGPU).
import type { GuiFace, Part, PartGui } from "../../../shared/types.ts";
import type { V3 } from "./math.ts";

/** Do rysowania wystarczy to, co mają oba renderery. */
interface DecalRenderer {
  makeTexture(canvas: HTMLCanvasElement, repeat?: boolean): WebGLTexture;
  deleteTexture(t: WebGLTexture): void;
  drawDecal(tex: WebGLTexture, rot: number[], pos: V3, w: number, h: number): void;
}

/** oś w układzie klocka (0 = X, 1 = Y, 2 = Z) i znak */
type Axis = [number, number];
/** Dla każdej ściany: kierunek na zewnątrz (n), w prawo (u) i w górę (v) obrazu, patrząc na ścianę z zewnątrz (silnik ma osie lewoskrętne, więc u × v = -n) */
const FACES: Record<GuiFace, { n: Axis; u: Axis; v: Axis }> = {
  front: { n: [2, 1], u: [0, -1], v: [1, 1] },
  back: { n: [2, -1], u: [0, 1], v: [1, 1] },
  right: { n: [0, 1], u: [2, 1], v: [1, 1] },
  left: { n: [0, -1], u: [2, -1], v: [1, 1] },
  top: { n: [1, 1], u: [0, -1], v: [2, -1] },
  bottom: { n: [1, -1], u: [0, -1], v: [2, 1] },
};

/**
 * Prostokąt ściany klocka do naklejki: macierz obrotu (dla drawDecal), środek tuż przed ścianą (`gap` od niej)
 * i rozmiar ściany. Używa tego też ekran z filmem (videoScreen.ts).
 */
export function faceFrame(p: Part, face: GuiFace, rot: number[], pos: V3, gap = 0.02): { m: number[]; center: V3; normal: V3; w: number; h: number } {
  const f = FACES[face] ?? FACES.front;
  const size = [Math.abs(p.sx), Math.abs(p.sy), Math.abs(p.sz)];
  const axis = (a: Axis): V3 => [rot[a[0]] * a[1], rot[3 + a[0]] * a[1], rot[6 + a[0]] * a[1]];
  const u = axis(f.u), v = axis(f.v), n = axis(f.n);
  const off = size[f.n[0]] / 2 + gap;
  return { m: [u[0], v[0], n[0], u[1], v[1], n[1], u[2], v[2], n[2]], center: [pos[0] + n[0] * off, pos[1] + n[1] * off, pos[2] + n[2] * off], normal: n, w: size[f.u[0]], h: size[f.v[0]] };
}

const images = new Map<string, HTMLImageElement | "fail">();
let imageVersion = 0;
function imageFor(url: string): HTMLImageElement | "fail" | null {
  const got = images.get(url);
  if (got) return got;
  if (images.size > 64) images.clear();
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.onload = () => {
    images.set(url, img);
    imageVersion++;
  };
  img.onerror = () => {
    images.set(url, "fail");
    imageVersion++;
  };
  img.src = url;
  return null; // jeszcze się wczytuje
}

function paint(g: PartGui, aspect: number): HTMLCanvasElement {
  const long = 512;
  const c = document.createElement("canvas");
  c.width = aspect >= 1 ? long : Math.max(32, Math.round(long * aspect));
  c.height = aspect >= 1 ? Math.max(32, Math.round(long / aspect)) : long;
  const x = c.getContext("2d")!;
  if (g.bg) {
    x.fillStyle = g.bg;
    x.fillRect(0, 0, c.width, c.height);
  }
  if (g.image) {
    const img = imageFor(g.image);
    if (img && img !== "fail") x.drawImage(img, 0, 0, c.width, c.height);
    else if (img === "fail") {
      x.fillStyle = "#00000088";
      x.fillRect(0, 0, c.width, c.height);
      x.fillStyle = "#fff";
      x.font = `${Math.round(c.height * 0.12)}px sans-serif`;
      x.textAlign = "center";
      x.textBaseline = "middle";
      x.fillText("Nie wczytano obrazu", c.width / 2, c.height / 2, c.width - 16);
    }
  }
  if (g.text) {
    const size = Math.max(6, ((g.textSize ?? 20) / 100) * c.height);
    x.font = `bold ${size}px sans-serif`;
    x.textAlign = "center";
    x.textBaseline = "middle";
    // zawijanie słów do szerokości ściany
    const lines: string[] = [];
    for (const para of g.text.split("\n")) {
      let line = "";
      for (const word of para.split(/\s+/)) {
        const next = line ? line + " " + word : word;
        if (line && x.measureText(next).width > c.width * 0.92) {
          lines.push(line);
          line = word;
        } else line = next;
      }
      lines.push(line);
    }
    const lh = size * 1.15;
    let y = c.height / 2 - ((lines.length - 1) * lh) / 2;
    x.lineJoin = "round";
    x.lineWidth = Math.max(2, size * 0.12);
    x.strokeStyle = "#000000aa";
    for (const l of lines) {
      x.strokeText(l, c.width / 2, y, c.width * 0.96);
      x.fillStyle = g.textColor ?? "#ffffff";
      x.fillText(l, c.width / 2, y, c.width * 0.96);
      y += lh;
    }
  }
  return c;
}

export class SurfaceGuis {
  private cache = new Map<string, { key: string; tex: WebGLTexture }>();
  private seen = new Set<string>();

  constructor(private r: DecalRenderer) {}

  /** rysuje napis / obraz klocka (co klatkę, razem z klockiem); rot = macierz obrotu 3x3 klocka */
  draw(p: Part, rot: number[], pos: V3) {
    const g = p.gui;
    if (!g || p.transparency >= 0.999) return;
    const f = FACES[g.face] ?? FACES.front;
    const size = [Math.abs(p.sx), Math.abs(p.sy), Math.abs(p.sz)];
    const w = size[f.u[0]], h = size[f.v[0]];
    if (w < 0.05 || h < 0.05) return;
    this.seen.add(p.id);
    const key = JSON.stringify([g, Math.round((w / h) * 20), imageVersion]);
    let c = this.cache.get(p.id);
    if (!c || c.key !== key) {
      if (c) this.r.deleteTexture(c.tex);
      c = { key, tex: this.r.makeTexture(paint(g, w / h)) };
      this.cache.set(p.id, c);
    }
    const axis = (a: Axis): V3 => [rot[a[0]] * a[1], rot[3 + a[0]] * a[1], rot[6 + a[0]] * a[1]];
    const u = axis(f.u), v = axis(f.v), n = axis(f.n);
    const off = size[f.n[0]] / 2 + 0.02;
    const m = [u[0], v[0], n[0], u[1], v[1], n[1], u[2], v[2], n[2]];
    this.r.drawDecal(c.tex, m, [pos[0] + n[0] * off, pos[1] + n[1] * off, pos[2] + n[2] * off], w, h);
  }

  /** po klatce: usuwa tekstury klocków, które straciły napis albo zniknęły */
  end() {
    for (const [id, c] of this.cache)
      if (!this.seen.has(id)) {
        this.r.deleteTexture(c.tex);
        this.cache.delete(id);
      }
    this.seen.clear();
  }
}
