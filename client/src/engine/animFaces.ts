// Rysowanie twarzy animowanych na płótnie 128x128 (ten sam układ co zwykłe twarze z face.ts):
// każda twarz to zestaw oczu, ust, brwi i dodatków, a stan (mrugnięcie, otwarcie ust, mina) zmienia ich kształt.
import type { FaceState } from "./faceAnim.ts";

type EyeStyle = "oval" | "dot" | "round" | "anime" | "sleepy" | "cool" | "cat" | "led" | "star" | "alien" | "grumpy" | "vamp";
type MouthStyle = "smile" | "grin" | "wide" | "small" | "cat" | "smirk" | "frown" | "fang" | "gap" | "led" | "mustache";
type BrowStyle = "none" | "soft" | "thick" | "angry" | "raise" | "bushy";
type Extra = "blush" | "freckles" | "whiskers" | "zzz" | "sparkle";

interface Spec {
  eyes: EyeStyle;
  mouth: MouthStyle;
  brows: BrowStyle;
  extras?: Extra[];
  /** kolor tęczówki (oczy anime / kocie / wampira) */
  iris?: string;
}

const SPECS: Record<string, Spec> = {
  "af-buddy": { eyes: "oval", mouth: "smile", brows: "none" },
  "af-chatter": { eyes: "dot", mouth: "wide", brows: "soft" },
  "af-freckles": { eyes: "oval", mouth: "gap", brows: "soft", extras: ["freckles"] },
  "af-sleepy": { eyes: "sleepy", mouth: "small", brows: "none", extras: ["zzz"] },
  "af-grumpy": { eyes: "grumpy", mouth: "frown", brows: "angry" },
  "af-sunny": { eyes: "round", mouth: "grin", brows: "none", extras: ["blush"] },
  "af-cool": { eyes: "cool", mouth: "smirk", brows: "raise" },
  "af-mustache": { eyes: "dot", mouth: "mustache", brows: "bushy" },
  "af-cat": { eyes: "cat", mouth: "cat", brows: "none", extras: ["whiskers"], iris: "#9ee35a" },
  "af-kawaii": { eyes: "anime", mouth: "small", brows: "none", extras: ["blush"], iris: "#7b5cff" },
  "af-vampire": { eyes: "vamp", mouth: "fang", brows: "angry", iris: "#d0142c" },
  "af-alien": { eyes: "alien", mouth: "small", brows: "none" },
  "af-robot": { eyes: "led", mouth: "led", brows: "none" },
  "af-star": { eyes: "star", mouth: "grin", brows: "none", extras: ["sparkle"] },
};

const INK = "#111";
const LED = "#3be8ff";
const INSIDE = "#4a0d1c";
const TONGUE = "#ff6b8a";
const TAU = Math.PI * 2;

/** środki oczu (lewe na obrazku = side -1) */
const EYES: [number, number, -1 | 1][] = [
  [44, 50, -1],
  [84, 50, 1],
];

/** stała przymknięta powieka dla stylu oczu (0..1) i jej skos (wewnętrzny kącik niżej) */
const BASE_LID: Partial<Record<EyeStyle, number>> = { sleepy: 0.48, cool: 0.38, grumpy: 0.22, vamp: 0.15 };
const LID_TILT: Partial<Record<EyeStyle, number>> = { grumpy: 6, vamp: 4 };

export function drawAnimFace(ctx: CanvasRenderingContext2D, id: string, st: FaceState) {
  const spec = SPECS[id] ?? SPECS["af-buddy"];
  ctx.save();
  ctx.clearRect(0, 0, 128, 128);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const led = spec.eyes === "led";
  const ink = led ? LED : INK;
  if (led) visor(ctx);
  else {
    behind(ctx, spec, st);
    brows(ctx, spec, st);
  }
  if (led) glow(ctx, true);
  for (const [cx, cy, side] of EYES) eye(ctx, spec, st, cx, cy, side, ink);
  mouth(ctx, spec, st, ink);
  if (led) glow(ctx, false);
  front(ctx, spec, st);
  ctx.restore();
}

function glow(ctx: CanvasRenderingContext2D, on: boolean) {
  ctx.shadowColor = on ? LED : "transparent";
  ctx.shadowBlur = on ? 7 : 0;
}

// ---------- dodatki ----------

function visor(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = "#10141b";
  ctx.beginPath();
  ctx.roundRect(16, 24, 96, 88, 18);
  ctx.fill();
  ctx.strokeStyle = "#3d4757";
  ctx.lineWidth = 4;
  ctx.stroke();
  // odblask szybki
  ctx.strokeStyle = "rgba(255,255,255,.12)";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(26, 40);
  ctx.quadraticCurveTo(28, 30, 40, 30);
  ctx.stroke();
}

function behind(ctx: CanvasRenderingContext2D, spec: Spec, st: FaceState) {
  const ex = spec.extras ?? [];
  if (ex.includes("blush") || st.expr === "happy") {
    const a = ex.includes("blush") ? (st.expr === "happy" ? 0.7 : 0.5) : 0.35;
    ctx.fillStyle = `rgba(255,100,120,${a})`;
    ctx.beginPath();
    ctx.ellipse(28, 72, 10, 6, 0, 0, TAU);
    ctx.ellipse(100, 72, 10, 6, 0, 0, TAU);
    ctx.fill();
  }
  if (ex.includes("freckles")) {
    ctx.fillStyle = "rgba(150,80,30,.75)";
    for (const [x, y] of [[26, 66], [33, 70], [27, 74], [36, 64], [102, 66], [95, 70], [101, 74], [92, 64]]) {
      ctx.beginPath();
      ctx.arc(x, y, 1.9, 0, TAU);
      ctx.fill();
    }
  }
  if (st.expr === "zombie") {
    // sińce pod oczami
    ctx.strokeStyle = "rgba(90,130,70,.6)";
    ctx.lineWidth = 3;
    for (const [cx, cy] of EYES) {
      ctx.beginPath();
      ctx.arc(cx, cy + 4, 10, 0.2 * Math.PI, 0.8 * Math.PI);
      ctx.stroke();
    }
  }
}

function front(ctx: CanvasRenderingContext2D, spec: Spec, st: FaceState) {
  const ex = spec.extras ?? [];
  if (ex.includes("whiskers")) {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5;
    const w = st.mouth > 1 ? 2 : 0;
    for (const s of [-1, 1]) {
      const x0 = 64 + s * 30, x1 = 64 + s * 54;
      line(ctx, x0, 74, x1, 68 - w);
      line(ctx, x0, 79, x1, 79);
      line(ctx, x0, 84, x1, 90 + w);
    }
  }
  if (ex.includes("zzz") && st.expr !== "wow" && st.expr !== "happy") {
    ctx.fillStyle = INK;
    ctx.font = "bold 20px sans-serif";
    const up = st.flair ? 4 : 0;
    ctx.fillText("z", 100, 30 - up);
    ctx.font = "bold 14px sans-serif";
    ctx.fillText("z", 112, 16 - up);
  }
  if (ex.includes("sparkle") && (st.flair || st.expr === "happy")) {
    ctx.fillStyle = "#fff6b0";
    sparkle(ctx, st.flair ? 106 : 22, st.flair ? 30 : 34, 6);
    sparkle(ctx, st.flair ? 20 : 104, st.flair ? 72 : 70, 4);
  }
}

function sparkle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.quadraticCurveTo(x, y, x, y + r);
  ctx.quadraticCurveTo(x, y, x - r, y);
  ctx.quadraticCurveTo(x, y, x, y - r);
  ctx.fill();
}

function line(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

// ---------- brwi ----------

function brows(ctx: CanvasRenderingContext2D, spec: Spec, st: FaceState) {
  let style = spec.brows;
  // zdziwienie: brwi wysoko (też u twarzy, które zwykle ich nie mają)
  if (st.expr === "wow" && style === "none") style = "soft";
  if (style === "none" || st.expr === "ko") return;
  const by = spec.eyes === "anime" ? 29 : spec.eyes === "round" || spec.eyes === "vamp" ? 30 : style === "bushy" || style === "angry" ? 34 : 31;
  const dy = st.expr === "wow" ? -7 : st.expr === "happy" ? -3 : 0;
  ctx.strokeStyle = INK;
  for (const [cx, , side] of EYES) {
    let y = by + dy;
    let s = style;
    if (st.expr === "zombie") y += side < 0 ? 3 : -3;
    // radość łagodzi złe brwi
    if (s === "angry" && (st.expr === "happy" || st.expr === "wow" || st.expr === "calm")) s = "thick";
    const ox = side; // na zewnątrz
    switch (s) {
      case "soft":
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.moveTo(cx - 9, y + 2);
        ctx.quadraticCurveTo(cx, y - 4, cx + 9, y + 2);
        ctx.stroke();
        break;
      case "thick":
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(cx - 10, y + 1);
        ctx.quadraticCurveTo(cx, y - 3, cx + 10, y + 1);
        ctx.stroke();
        break;
      case "angry":
        ctx.lineWidth = 6;
        line(ctx, cx + ox * 11, y - 4, cx - ox * 9, y + 5);
        break;
      case "raise": {
        ctx.lineWidth = 5;
        const up = side > 0 ? -5 : 1;
        ctx.beginPath();
        ctx.moveTo(cx - 10, y + 2 + up * 0.4);
        ctx.quadraticCurveTo(cx, y - 3 + up, cx + 10, y + 2 + up * 0.4);
        ctx.stroke();
        break;
      }
      case "bushy":
        ctx.fillStyle = INK;
        ctx.beginPath();
        ctx.moveTo(cx - 12, y + 4);
        ctx.quadraticCurveTo(cx - 4, y - 7, cx + 12, y + 1);
        ctx.quadraticCurveTo(cx + 2, y - 1, cx - 12, y + 4);
        ctx.fill();
        ctx.lineWidth = 5;
        ctx.stroke();
        break;
    }
  }
}

// ---------- oczy ----------

function eye(ctx: CanvasRenderingContext2D, spec: Spec, st: FaceState, cx: number, cy: number, side: -1 | 1, ink: string) {
  const e = st.expr;
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  if (e === "ko") return xEye(ctx, cx, cy);
  if (e === "happy" && spec.eyes !== "star") return caret(ctx, cx, cy);
  if (e === "calm") return calmEye(ctx, cx, cy);
  if (e === "wink" && side > 0) return caret(ctx, cx, cy);
  let base = BASE_LID[spec.eyes] ?? 0;
  let tilt = LID_TILT[spec.eyes] ?? 0;
  let k = 1;
  if (e === "wow") {
    base = 0;
    tilt = 0;
    k = 1.2;
  } else if (e === "zombie") {
    base = side < 0 ? 0.5 : 0.2;
    tilt = 0;
    k = side < 0 ? 0.95 : 1.12;
  } else if (e === "happy") {
    // gwiazdy w oczach: większe i bez powiek
    base = 0;
    k = 1.25;
  }
  const b = st.blink === 2 ? 1 : st.blink === 1 ? 0.5 : 0;
  const lid = base + (1 - base) * b;
  if (lid >= 0.95) return closedEye(ctx, cx, cy, spec.eyes === "led");
  const look = st.look;
  const fl = st.flair;
  switch (spec.eyes) {
    case "oval":
    case "sleepy":
    case "cool":
    case "grumpy": {
      const rx = (spec.eyes === "sleepy" ? 7 : 6.5) * k, ry = 9 * k;
      const x = cx + look * 2.5;
      lidded(ctx, x, cy, rx, ry, lid, tilt, side, ink, () => {
        ctx.fillStyle = ink;
        ctx.beginPath();
        ctx.ellipse(x, cy, rx, ry, 0, 0, TAU);
        ctx.fill();
        shine(ctx, x - 2.2 * k, cy - 3.5 * k, 2.3 * k);
      });
      break;
    }
    case "dot": {
      const r = 6 * k;
      const x = cx + look * 2.5;
      lidded(ctx, x, cy + 1, r, r, lid, tilt, side, ink, () => {
        ctx.fillStyle = ink;
        ctx.beginPath();
        ctx.arc(x, cy + 1, r, 0, TAU);
        ctx.fill();
        shine(ctx, x - 2 * k, cy - 1.5 * k, 1.9 * k);
      });
      break;
    }
    case "round":
    case "vamp": {
      const rx = 11 * k, ry = 12 * k;
      lidded(ctx, cx, cy, rx, ry, lid, tilt, side, ink, () => {
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, TAU);
        ctx.fill();
        const px = cx + look * 3.5, py = cy + 1.5;
        ctx.fillStyle = spec.iris ?? ink;
        ctx.beginPath();
        ctx.arc(px, py, (spec.eyes === "vamp" ? 5.5 : 6) * (e === "wow" ? 0.8 : 1), 0, TAU);
        ctx.fill();
        if (spec.eyes === "vamp") {
          ctx.fillStyle = INK;
          ctx.beginPath();
          ctx.ellipse(px, py, 1.6, 4, 0, 0, TAU);
          ctx.fill();
        }
        shine(ctx, px - 2.2, py - 2.4, 2);
        ctx.strokeStyle = ink;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, TAU);
        ctx.stroke();
      });
      break;
    }
    case "anime": {
      const rx = 10 * k, ry = 13.5 * k;
      const y = cy + 1;
      lidded(ctx, cx, y, rx, ry, lid, 0, side, ink, () => {
        ctx.fillStyle = "#1c1636";
        ctx.beginPath();
        ctx.ellipse(cx, y, rx, ry, 0, 0, TAU);
        ctx.fill();
        const ix = cx + look * 2;
        const g = ctx.createLinearGradient(0, y - ry, 0, y + ry);
        g.addColorStop(0, "#1c1636");
        g.addColorStop(1, spec.iris ?? "#7b5cff");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(ix, y + 2 * k, rx * 0.78, ry * 0.75, 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = "#0b0818";
        ctx.beginPath();
        ctx.ellipse(ix, y + 2 * k, rx * 0.36, ry * 0.4, 0, 0, TAU);
        ctx.fill();
        shine(ctx, ix - 3.5 * k, y - 5 * k, 3.8 * k);
        shine(ctx, ix + 3.5 * k, y + 5.5 * k, 1.7 * k);
      });
      // rzęsy w zewnętrznym kąciku
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      const top = y - ry + lid * 2 * ry;
      line(ctx, cx + side * rx * 0.75, top + 3, cx + side * (rx + 5), top - 2);
      break;
    }
    case "cat": {
      const w = 11 * k, h = 9 * k;
      lidded(ctx, cx, cy, w, h, lid, 0, side, ink, () => {
        const almond = () => {
          ctx.beginPath();
          ctx.moveTo(cx - w, cy + 1);
          ctx.quadraticCurveTo(cx, cy - h * 1.9, cx + w, cy - 1 * side);
          ctx.quadraticCurveTo(cx, cy + h * 1.9, cx - w, cy + 1);
          ctx.closePath();
        };
        almond();
        ctx.fillStyle = spec.iris ?? "#9ee35a";
        ctx.fill();
        ctx.fillStyle = INK;
        ctx.beginPath();
        ctx.ellipse(cx + look * 3, cy, e === "wow" ? 3.6 : 2.3, h * 0.82, 0, 0, TAU);
        ctx.fill();
        shine(ctx, cx + look * 3 - 3.5, cy - 3, 1.8);
        almond();
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3.2;
        ctx.stroke();
      });
      break;
    }
    case "led": {
      const w = 10 * k, h = 8 * k;
      const x = cx + look * 3;
      lidded(ctx, x, cy, w, h, lid, 0, side, ink, () => {
        ctx.fillStyle = LED;
        ctx.beginPath();
        ctx.roundRect(x - w, cy - h, w * 2, h * 2, 4);
        ctx.fill();
        // piksele diod (lekka siatka)
        ctx.fillStyle = "rgba(16,20,27,.35)";
        for (let yy = cy - h + 3 + (fl ? 1 : 0); yy < cy + h; yy += 4) ctx.fillRect(x - w, yy, w * 2, 1.2);
      }, false);
      break;
    }
    case "star": {
      const x = cx + look * 2;
      const r = (fl ? 12.5 : 11.5) * k;
      lidded(ctx, x, cy, r, r, lid, 0, side, ink, () => {
        ctx.fillStyle = "#ffc83d";
        ctx.beginPath();
        for (let i = 0; i < 10; i++) {
          const a = -Math.PI / 2 + (i * Math.PI) / 5 + (fl ? 0.08 * side : 0);
          const rr = i % 2 ? r * 0.48 : r;
          ctx.lineTo(x + Math.cos(a) * rr, cy + Math.sin(a) * rr);
        }
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = "#b86e00";
        ctx.lineWidth = 2.5;
        ctx.stroke();
        shine(ctx, x - 2.5, cy - 3, 2.2);
      });
      break;
    }
    case "alien": {
      const rx = 12 * k, ry = 7.5 * k;
      const x = cx + side * -2;
      lidded(ctx, x, cy + 1, rx, ry + 3, lid, 0, side, ink, () => {
        ctx.fillStyle = INK;
        ctx.beginPath();
        ctx.ellipse(x, cy + 1, rx, ry, side * 0.42, 0, TAU);
        ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,.85)";
        ctx.beginPath();
        ctx.ellipse(x + look * 3 - side * 3, cy - 1, 3.2, 1.8, side * 0.42, 0, TAU);
        ctx.fill();
      });
      break;
    }
  }
}

function shine(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

/** oko przycięte powieką (`lid` 0 = otwarte, 1 = zamknięte), z kreską powieki */
function lidded(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  w: number,
  h: number,
  lid: number,
  tilt: number,
  side: number,
  ink: string,
  draw: () => void,
  lidLine = true,
) {
  if (lid <= 0.02 && !tilt) {
    draw();
    return;
  }
  const top = cy - h;
  const yAt = (x: number) => top + lid * 2 * h + (tilt * ((x - cx) * -side)) / w;
  const x0 = cx - w - 3, x1 = cx + w + 3;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x0, yAt(x0));
  ctx.lineTo(x1, yAt(x1));
  ctx.lineTo(x1, cy + h + 6);
  ctx.lineTo(x0, cy + h + 6);
  ctx.closePath();
  ctx.clip();
  draw();
  ctx.restore();
  if (!lidLine) return;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 4;
  line(ctx, cx - w - 1, yAt(cx - w - 1), cx + w + 1, yAt(cx + w + 1));
}

function closedEye(ctx: CanvasRenderingContext2D, cx: number, cy: number, led: boolean) {
  ctx.lineWidth = led ? 5 : 4.5;
  ctx.beginPath();
  if (led) {
    ctx.moveTo(cx - 10, cy + 2);
    ctx.lineTo(cx + 10, cy + 2);
  } else {
    ctx.moveTo(cx - 9, cy + 1);
    ctx.quadraticCurveTo(cx, cy + 6, cx + 9, cy + 1);
  }
  ctx.stroke();
}

/** zamknięte z radości: ^ */
function caret(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
  ctx.lineWidth = 5.5;
  ctx.beginPath();
  ctx.moveTo(cx - 9, cy + 4);
  ctx.quadraticCurveTo(cx, cy - 10, cx + 9, cy + 4);
  ctx.stroke();
}

/** spokojnie zamknięte: ‿ */
function calmEye(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(cx - 9, cy - 1);
  ctx.quadraticCurveTo(cx, cy + 10, cx + 9, cy - 1);
  ctx.stroke();
}

function xEye(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
  ctx.lineWidth = 5;
  line(ctx, cx - 7, cy - 7, cx + 7, cy + 7);
  line(ctx, cx + 7, cy - 7, cx - 7, cy + 7);
}

// ---------- usta ----------

interface MouthOpts {
  teeth?: boolean | "gap";
  fangs?: boolean;
  tongue?: boolean;
  ink: string;
}

/** otwarte usta: kąciki (lx,ly) i (rx,ry), środek górnej wargi na topY, dolnej na botY */
function openMouth(ctx: CanvasRenderingContext2D, lx: number, ly: number, rx: number, ry: number, topY: number, botY: number, o: MouthOpts) {
  const mx = (lx + rx) / 2, base = (ly + ry) / 2;
  const path = () => {
    ctx.beginPath();
    ctx.moveTo(lx, ly);
    ctx.quadraticCurveTo(mx, 2 * topY - base, rx, ry);
    ctx.quadraticCurveTo(mx, 2 * botY - base, lx, ly);
    ctx.closePath();
  };
  path();
  ctx.fillStyle = INSIDE;
  ctx.fill();
  ctx.save();
  path();
  ctx.clip();
  const h = botY - topY;
  if (o.tongue && h > 7) {
    ctx.fillStyle = TONGUE;
    ctx.beginPath();
    ctx.ellipse(mx + 1, botY - 1, (rx - lx) * 0.27, Math.max(4, h * 0.38), 0, 0, TAU);
    ctx.fill();
  }
  if (o.teeth && h > 5) {
    const th = Math.max(3, Math.min(6.5, h * 0.3));
    const top = Math.min(ly, ry, topY) - 2;
    ctx.fillStyle = "#fff";
    ctx.fillRect(lx, top, rx - lx, topY - top + th);
    if (o.teeth === "gap") {
      ctx.fillStyle = INSIDE;
      ctx.fillRect(mx - 1.5, top, 3, topY - top + th + 1);
    }
  }
  ctx.restore();
  if (o.fangs) fangs(ctx, mx, (x) => quadY(lx, ly, mx, 2 * topY - base, rx, ry, x), 8);
  path();
  ctx.strokeStyle = o.ink;
  ctx.lineWidth = 4;
  ctx.stroke();
}

/** y krzywej kwadratowej (x rośnie liniowo z parametrem) */
function quadY(x0: number, y0: number, _x1: number, y1: number, x2: number, y2: number, x: number) {
  const t = Math.max(0, Math.min(1, (x - x0) / (x2 - x0)));
  return (1 - t) * (1 - t) * y0 + 2 * t * (1 - t) * y1 + t * t * y2;
}

function fangs(ctx: CanvasRenderingContext2D, mx: number, yAt: (x: number) => number, len: number) {
  ctx.fillStyle = "#fff";
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  for (const fx of [mx - 10, mx + 10]) {
    const y = yAt(fx) - 1;
    ctx.beginPath();
    ctx.moveTo(fx - 3.5, y);
    ctx.lineTo(fx + 3.5, y);
    ctx.lineTo(fx, y + len);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

/** zamknięty uśmiech: kąciki na wysokości `y`, środek na `mid` */
function smileLine(ctx: CanvasRenderingContext2D, lx: number, rx: number, y: number, mid: number, w = 6) {
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.moveTo(lx, y);
  ctx.quadraticCurveTo((lx + rx) / 2, 2 * mid - y, rx, y);
  ctx.stroke();
}

function mouth(ctx: CanvasRenderingContext2D, spec: Spec, st: FaceState, ink: string) {
  const o = st.mouth / 4;
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  if (spec.mouth === "led") return ledMouth(ctx, st, o);
  const e = st.expr;
  let style = spec.mouth;
  if (e === "ko") {
    wavy(ctx, ink);
    ctx.fillStyle = TONGUE;
    ctx.beginPath();
    ctx.ellipse(73, 99, 6, 8, 0, 0, Math.PI);
    ctx.fill();
    if (style === "mustache") mustache(ctx, 0);
    return;
  }
  if (e === "zombie") {
    const oo = Math.max(o, 0.35);
    openMouth(ctx, 46, 90, 82, 84, 88 - oo * 2, 97 + oo * 14, { ink, teeth: style === "fang" ? false : undefined, fangs: style === "fang" });
    ctx.fillStyle = "rgba(150,220,110,.9)";
    ctx.beginPath();
    ctx.ellipse(49, 96 + oo * 4, 2.6, 4, 0, 0, TAU);
    ctx.fill();
    if (style === "mustache") mustache(ctx, oo);
    return;
  }
  if (e === "wow") {
    const rx = 8 + o * 2.5, ry = 10 + o * 6;
    const y = style === "mustache" ? 98 : 92;
    ctx.fillStyle = INSIDE;
    ctx.beginPath();
    ctx.ellipse(64, y, rx, ry, 0, 0, TAU);
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = TONGUE;
    ctx.beginPath();
    ctx.ellipse(64, y + ry, rx * 0.7, ry * 0.45, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(64, y, rx, ry, 0, 0, TAU);
    ctx.stroke();
    if (style === "mustache") mustache(ctx, 0.6);
    return;
  }
  if (e === "happy") {
    if (style === "frown") style = "smile"; // maruda uśmiecha się niechętnie
    else if (style === "smile" || style === "wide" || style === "gap" || style === "smirk" || style === "fang") {
      const oo = Math.max(o, 0.5);
      openMouth(ctx, 38, 82, 90, 82, 86 - oo * 3, 99 + oo * 8, { ink, teeth: style === "gap" ? "gap" : true, tongue: true, fangs: style === "fang" });
      return;
    }
  }
  if (e === "calm" && (style === "frown" || style === "smirk" || style === "grin" || style === "wide")) style = "smile";
  if (e === "wink" && (style === "smile" || style === "gap" || style === "frown")) style = "smirk";
  const tongueOut = e === "wink" && o === 0;

  switch (style) {
    case "smile":
    case "gap":
    case "fang": {
      if (o === 0) {
        smileLine(ctx, 44, 84, 84, 93);
        if (style === "gap") {
          ctx.fillStyle = "#fff";
          ctx.strokeStyle = INK;
          ctx.lineWidth = 2;
          for (const x of [56.5, 64.5]) {
            ctx.beginPath();
            ctx.rect(x, 92.5, 7, 8);
            ctx.fill();
            ctx.stroke();
          }
        }
        if (style === "fang") fangs(ctx, 64, (x) => quadY(44, 84, 64, 102, 84, 84, x) + 2, 9);
      } else {
        const w = 20 - o * 3;
        openMouth(ctx, 64 - w, 84, 64 + w, 84, 92 - o * 4, 95 + o * 16, { ink, teeth: style === "gap" ? "gap" : o >= 0.5, tongue: o >= 0.5, fangs: style === "fang" });
      }
      break;
    }
    case "grin": {
      openMouth(ctx, 38, 82, 90, 82, 86 - o * 3, 100 + o * 8, { ink, teeth: true, tongue: true });
      break;
    }
    case "wide": {
      if (o === 0) smileLine(ctx, 36, 92, 82, 93);
      else openMouth(ctx, 37, 82, 91, 82, 90 - o * 6, 95 + o * 22, { ink, teeth: true, tongue: o > 0.3 });
      break;
    }
    case "small": {
      const y = 90;
      if (o === 0) {
        if (e === "happy") {
          ctx.fillStyle = INSIDE;
          ctx.beginPath();
          ctx.moveTo(56, y - 2);
          ctx.quadraticCurveTo(64, y + 14, 72, y - 2);
          ctx.closePath();
          ctx.fill();
          ctx.lineWidth = 4;
          ctx.stroke();
        } else smileLine(ctx, 57, 71, y, y + 4, 4.5);
      } else {
        const rx = 4.5 + o * 2.5, ry = 2.5 + o * 7.5;
        ctx.fillStyle = INSIDE;
        ctx.beginPath();
        ctx.ellipse(64, y + 2, rx, ry, 0, 0, TAU);
        ctx.fill();
        if (o > 0.4) {
          ctx.save();
          ctx.clip();
          ctx.fillStyle = TONGUE;
          ctx.beginPath();
          ctx.ellipse(64, y + 2 + ry, rx * 0.8, ry * 0.5, 0, 0, TAU);
          ctx.fill();
          ctx.restore();
        }
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.ellipse(64, y + 2, rx, ry, 0, 0, TAU);
        ctx.stroke();
      }
      break;
    }
    case "cat": {
      const oo = e === "happy" ? Math.max(o, 0.5) : o;
      if (oo > 0) {
        ctx.fillStyle = INSIDE;
        ctx.beginPath();
        ctx.ellipse(64, 87 + oo * 3, 5 + oo * 3, 2 + oo * 8, 0, 0, TAU);
        ctx.fill();
        ctx.save();
        ctx.clip();
        ctx.fillStyle = TONGUE;
        ctx.beginPath();
        ctx.ellipse(64, 89 + oo * 10, 5 + oo * 2, 3 + oo * 4, 0, 0, TAU);
        ctx.fill();
        ctx.restore();
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(64, 87 + oo * 3, 5 + oo * 3, 2 + oo * 8, 0, 0, TAU);
        ctx.stroke();
      }
      ctx.strokeStyle = INK;
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(50, 81);
      ctx.quadraticCurveTo(57, 91, 64, 81);
      ctx.quadraticCurveTo(71, 91, 78, 81);
      ctx.stroke();
      ctx.lineWidth = 3;
      line(ctx, 64, 76, 64, 81);
      ctx.fillStyle = "#ff8fab";
      ctx.beginPath();
      ctx.moveTo(58, 71);
      ctx.lineTo(70, 71);
      ctx.lineTo(64, 77);
      ctx.closePath();
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.stroke();
      break;
    }
    case "smirk": {
      if (o === 0) {
        ctx.lineWidth = 5.5;
        ctx.beginPath();
        ctx.moveTo(46, 91);
        ctx.quadraticCurveTo(68, 99, 84, 82);
        ctx.stroke();
      } else openMouth(ctx, 47, 90, 84, 83, 91 - o * 3, 95 + o * 13, { ink, teeth: o >= 0.5, tongue: o >= 0.5 });
      break;
    }
    case "frown": {
      if (o === 0) smileLine(ctx, 48, 80, 97, 89);
      else openMouth(ctx, 48, 97, 80, 97, 89 - o * 4, 94 + o * 10, { ink, teeth: o >= 0.75 });
      break;
    }
    case "mustache": {
      if (o === 0) smileLine(ctx, 52, 76, 93, 98, 5);
      else openMouth(ctx, 52, 93, 76, 93, 96 - o * 2, 99 + o * 14, { ink, teeth: o >= 0.5, tongue: o >= 0.5 });
      mustache(ctx, o);
      break;
    }
  }
  if (tongueOut) {
    ctx.fillStyle = TONGUE;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(73, 93, 5.5, 7, -0.3, 0, Math.PI);
    ctx.fill();
    ctx.stroke();
  }
}

function mustache(ctx: CanvasRenderingContext2D, o: number) {
  ctx.save();
  // przy mówieniu wąs podskakuje do góry
  ctx.translate(0, -2 - o * 5);
  ctx.fillStyle = "#2a1a10";
  ctx.beginPath();
  ctx.moveTo(64, 78);
  ctx.bezierCurveTo(50, 66, 28, 74, 25, 88);
  ctx.bezierCurveTo(38, 83, 52, 88, 64, 84);
  ctx.bezierCurveTo(76, 88, 90, 83, 103, 88);
  ctx.bezierCurveTo(100, 74, 78, 66, 64, 78);
  ctx.fill();
  ctx.restore();
}

function wavy(ctx: CanvasRenderingContext2D, ink: string) {
  ctx.strokeStyle = ink;
  ctx.lineWidth = 5;
  ctx.beginPath();
  for (let x = 44; x <= 84; x += 2) {
    const y = 92 + Math.sin(((x - 44) / 40) * Math.PI * 3) * 3.5;
    if (x === 44) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
}

/** usta robota: słupki jak w korektorze, wysokość z głosu */
function ledMouth(ctx: CanvasRenderingContext2D, st: FaceState, o: number) {
  const e = st.expr;
  ctx.fillStyle = LED;
  ctx.strokeStyle = LED;
  if (e === "ko") return wavy(ctx, LED);
  if (e === "wow" && o === 0) {
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.roundRect(55, 82, 18, 18, 5);
    ctx.stroke();
    return;
  }
  const N = 7;
  const pat = st.mouth % 2 ? [0.55, 0.9, 0.65, 1, 0.6, 0.85, 0.45] : [0.35, 0.7, 1, 0.8, 1, 0.65, 0.3];
  const curve = e === "happy" || e === "calm" || e === "wink" ? 1 : e === "zombie" ? -0.4 : 0;
  for (let i = 0; i < N; i++) {
    const x = 37 + i * 9;
    const u = (i - (N - 1) / 2) / ((N - 1) / 2);
    let y = 91 - curve * (u * u * 9 - 4);
    if (e === "zombie") y += (i % 2 ? 3 : -2);
    const h = 4 + o * 24 * pat[i] + (st.flair && o === 0 && i === 3 ? 2 : 0);
    ctx.beginPath();
    ctx.roundRect(x - 3, y - h / 2, 6, h, 2.5);
    ctx.fill();
  }
}
