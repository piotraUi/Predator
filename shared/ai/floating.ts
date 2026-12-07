// Wykrywanie wiszących klocków: asystent AI dostaje ostrzeżenie po budowaniu i sam je poprawia.
// Klocek stoi, gdy dotyka podłoża albo (przez inne klocki) czegoś, co już stało w grze.
import type { Part } from "../types.ts";

type Box = [number, number, number, number, number, number];
/** szczelina, którą jeszcze uznajemy za dotyk */
const GAP = 0.25;

/** prostopadłościan opisany na klocku (z obrotami) */
function box(p: Part): Box {
  const [a, b, c] = [p.rx ?? 0, p.ry ?? 0, p.rz ?? 0].map((d) => (d * Math.PI) / 180);
  const [ca, sa, cb, sb, cc, sc] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(c), Math.sin(c)];
  // R = Ry * Rx * Rz
  const m = [
    [cb * cc + sb * sa * sc, -cb * sc + sb * sa * cc, sb * ca],
    [ca * sc, ca * cc, -sa],
    [-sb * cc + cb * sa * sc, sb * sc + cb * sa * cc, cb * ca],
  ];
  const h = [p.sx / 2, p.sy / 2, p.sz / 2];
  const [ex, ey, ez] = m.map((row) => Math.abs(row[0]) * h[0] + Math.abs(row[1]) * h[1] + Math.abs(row[2]) * h[2]);
  return [p.x - ex, p.x + ex, p.y - ey, p.y + ey, p.z - ez, p.z + ez];
}

const touches = (a: Box, b: Box) => a[0] <= b[1] + GAP && b[0] <= a[1] + GAP && a[2] <= b[3] + GAP && b[2] <= a[3] + GAP && a[4] <= b[5] + GAP && b[4] <= a[5] + GAP;

/** to, co może unosić się celowo: kręcące się monety, niewidzialne strefy, broń do podniesienia */
const mayFloat = (p: Part) => p.spin === true || (p.transparency ?? 0) >= 0.95 || p.kind === "pickup" || p.kind === "water";

export interface Floating {
  part: Part;
  /** y, na którym klocek by stanął (na tym, co jest pod nim, albo na ziemi) */
  restY: number;
}

/** które z `made` wiszą w powietrzu; `others` to klocki, które już były (uznajemy je za stojące) */
export function floatingParts(made: Part[], others: Part[]): Floating[] {
  const boxes = new Map<Part, Box>([...others, ...made].map((p) => [p, box(p)]));
  const held: Box[] = others.map((p) => boxes.get(p)!);
  let loose: Part[] = [];
  for (const p of made) (boxes.get(p)![2] <= GAP ? held.push(boxes.get(p)!) : loose.push(p));
  for (let again = true; again; ) {
    again = false;
    loose = loose.filter((p) => {
      const b = boxes.get(p)!;
      if (!held.some((q) => touches(b, q))) return true;
      held.push(b);
      again = true;
      return false;
    });
  }
  return loose
    .filter((p) => !mayFloat(p))
    .map((part) => {
      const b = boxes.get(part)!;
      let top = 0;
      for (const q of held) if (q[0] < b[1] && b[0] < q[1] && q[4] < b[5] && b[4] < q[5] && q[3] <= b[2] && q[3] > top) top = q[3];
      return { part, restY: Math.round((top + (b[3] - b[2]) / 2) * 100) / 100 };
    });
}

/** komunikat dla modelu (po angielsku, jak reszta wyników narzędzi) */
export function floatingWarning(list: Floating[]): string | undefined {
  if (!list.length) return undefined;
  const r = (v: number) => Math.round(v * 100) / 100;
  const lines = list.slice(0, 15).map((f) => `${f.part.name} (id ${f.part.id}) at x=${r(f.part.x)} y=${r(f.part.y)} z=${r(f.part.z)} - would rest at y=${f.restY}`);
  return `${list.length} part(s) are FLOATING (they touch nothing that stands on the ground). Fix them now with update_parts (move them down or so that they touch the building), unless they are meant to fly:\n${lines.join("\n")}${list.length > 15 ? `\n... and ${list.length - 15} more` : ""}`;
}
