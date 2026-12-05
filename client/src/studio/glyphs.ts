// Grafiki paneli Studia: ikony liniowe i miniaturki liczone z samych klocków modelu (rzut izometryczny),
// więc Zestaw pokazuje to, co naprawdę wstawi się na mapę.
import type { Part } from "../../../shared/types.ts";
import { icon, type IconName } from "../ui/icons.ts";

export const ic = (name: IconName, size = 16) => icon(name, size);

const NS = "http://www.w3.org/2000/svg";
const COS = 0.866;

function shade(hex: string, f: number) {
  const n = parseInt(hex.slice(1), 16);
  if (hex.length !== 7 || Number.isNaN(n)) return hex;
  return `rgb(${[n >> 16, (n >> 8) & 255, n & 255].map((c) => Math.min(255, Math.round(c * f))).join(",")})`;
}

/** miniaturka modelu: klocki widziane z góry i z boku, rysowane od najdalszego */
export function modelThumb(parts: Partial<Part>[]): SVGSVGElement {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  const iso = (x: number, y: number, z: number) => {
    const px = (x - z) * COS;
    const py = (x + z) * 0.5 - y;
    minX = Math.min(minX, px);
    maxX = Math.max(maxX, px);
    minY = Math.min(minY, py);
    maxY = Math.max(maxY, py);
    return `${px.toFixed(2)},${py.toFixed(2)}`;
  };
  const boxes = parts.map((p) => {
    const turned = Math.abs(Math.round((p.ry ?? 0) / 90)) % 2 === 1;
    const sx = (turned ? p.sz : p.sx) ?? 1;
    const sz = (turned ? p.sx : p.sz) ?? 1;
    const sy = p.sy ?? 1;
    const x = p.x ?? 0,
      y = p.y ?? sy / 2,
      z = p.z ?? 0;
    return { p, x, y, z, sx, sy, sz };
  });
  boxes.sort((a, b) => a.x + a.sx / 4 + a.y + a.z + a.sz / 4 - (b.x + b.sx / 4 + b.y + b.z + b.sz / 4));
  let body = "";
  for (const { p, x, y, z, sx, sy, sz } of boxes) {
    const color = p.color ?? "#a9adb3";
    const x0 = x - sx / 2,
      x1 = x + sx / 2,
      y0 = y - sy / 2,
      y1 = y + sy / 2,
      z0 = z - sz / 2,
      z1 = z + sz / 2;
    const face = (pts: string[], f: number) => `<polygon points="${pts.join(" ")}" fill="${shade(color, f)}"/>`;
    if (p.shape === "sphere") {
      const r = Math.max(sx, sy, sz) / 2;
      const [cx, cy] = iso(x, y, z).split(",").map(Number);
      minX = Math.min(minX, cx - r);
      maxX = Math.max(maxX, cx + r);
      minY = Math.min(minY, cy - r);
      maxY = Math.max(maxY, cy + r);
      body += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${shade(color, 0.9)}"/>`;
    } else if (p.shape === "wedge") {
      body +=
        face([iso(x0, y0, z1), iso(x1, y0, z1), iso(x1, y1, z0), iso(x0, y1, z0)], 1.1) +
        face([iso(x1, y0, z1), iso(x1, y0, z0), iso(x1, y1, z0)], 0.72);
    } else {
      body +=
        face([iso(x0, y1, z0), iso(x1, y1, z0), iso(x1, y1, z1), iso(x0, y1, z1)], 1.12) +
        face([iso(x1, y0, z0), iso(x1, y0, z1), iso(x1, y1, z1), iso(x1, y1, z0)], 0.72) +
        face([iso(x0, y0, z1), iso(x1, y0, z1), iso(x1, y1, z1), iso(x0, y1, z1)], 0.9);
    }
  }
  const el = document.createElementNS(NS, "svg");
  const size = Math.max(maxX - minX, maxY - minY) * 1.08 || 1;
  el.setAttribute("viewBox", `${(minX + maxX - size) / 2} ${(minY + maxY - size) / 2} ${size} ${size}`);
  el.setAttribute("class", "tbx-thumb");
  el.setAttribute("aria-hidden", "true");
  el.innerHTML = body;
  return el;
}
