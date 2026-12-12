// Koszulki i spodnie rysowane na płótnie (bez Babylona) - tekstury modelu 3D i miniaturki awatarów.
import type { ClothSpec } from "../../../shared/catalog.ts";

type Ctx = CanvasRenderingContext2D;

function star(ctx: Ctx, x: number, y: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.fill();
}
function heart(ctx: Ctx, x: number, y: number, s: number) {
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.9);
  ctx.bezierCurveTo(x - s * 1.3, y, x - s * 0.6, y - s * 0.9, x, y - s * 0.2);
  ctx.bezierCurveTo(x + s * 0.6, y - s * 0.9, x + s * 1.3, y, x, y + s * 0.9);
  ctx.fill();
}
const RAINBOW = ["#ff4d6d", "#ff9f1c", "#ffd60a", "#52b788", "#3a86ff", "#8338ec"];

/** Tło z wzorem (paski, kropki, moro, galaktyka...) na całym prostokącie */
function fillPattern(ctx: Ctx, c: ClothSpec, x: number, y: number, w: number, h: number, seed = 1, s = w / 128) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = c.color;
  ctx.fillRect(x, y, w, h);
  let r = seed * 9301;
  const rnd = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
  switch (c.pattern) {
    case "stripes":
      ctx.fillStyle = c.accent;
      for (let yy = y + 8 * s; yy < y + h; yy += 22 * s) ctx.fillRect(x, yy, w, 10 * s);
      break;
    case "dots":
      ctx.fillStyle = c.accent;
      for (let yy = y + 10 * s; yy < y + h; yy += 24 * s)
        for (let xx = x + ((yy / (24 * s)) % 2 ? 10 : 22) * s; xx < x + w; xx += 24 * s) {
          ctx.beginPath();
          ctx.arc(xx, yy, 6 * s, 0, Math.PI * 2);
          ctx.fill();
        }
      break;
    case "flannel":
      ctx.globalAlpha = 0.45;
      ctx.fillStyle = c.accent;
      for (let xx = x; xx < x + w; xx += 32 * s) ctx.fillRect(xx, y, 12 * s, h);
      for (let yy = y; yy < y + h; yy += 32 * s) ctx.fillRect(x, yy, w, 12 * s);
      ctx.globalAlpha = 1;
      break;
    case "camo":
      for (let i = 0; i < 26; i++) {
        ctx.fillStyle = i % 2 ? c.accent : (c.accent2 ?? c.accent);
        ctx.beginPath();
        ctx.ellipse(x + rnd() * w, y + rnd() * h, (10 + rnd() * 16) * s, (6 + rnd() * 10) * s, rnd() * 3, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    case "rainbow":
      RAINBOW.forEach((col, i) => {
        ctx.fillStyle = col;
        ctx.fillRect(x, y + (h / RAINBOW.length) * i, w, h / RAINBOW.length + 1);
      });
      break;
    case "galaxy": {
      const g = ctx.createLinearGradient(x, y, x + w, y + h);
      g.addColorStop(0, c.color);
      g.addColorStop(0.5, "#3c1a78");
      g.addColorStop(1, "#0b2a5b");
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = "#ffffff";
      for (let i = 0; i < 30; i++) ctx.fillRect(x + rnd() * w, y + rnd() * h, 2 * s, 2 * s);
      ctx.fillStyle = c.accent;
      for (let i = 0; i < 5; i++) star(ctx, x + rnd() * w, y + rnd() * h, 5 * s);
      break;
    }
    case "gold": {
      const g = ctx.createLinearGradient(x, y, x + w, y + h);
      g.addColorStop(0, "#fff3b0");
      g.addColorStop(0.4, c.color);
      g.addColorStop(1, "#a67c00");
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, h);
      break;
    }
    case "star":
      ctx.fillStyle = c.accent;
      for (let i = 0; i < 8; i++) star(ctx, x + rnd() * w, y + rnd() * h, 6 * s);
      break;
    case "sport":
      ctx.fillStyle = c.accent;
      ctx.fillRect(x + 4 * s, y, 8 * s, h);
      ctx.fillRect(x + w - 12 * s, y, 8 * s, h);
      break;
    default:
      fillPattern2(ctx, c, x, y, w, h, s, rnd);
  }
  ctx.restore();
}

/** Wzory materiału dodane razem z nadrukami (tło już wypełnione kolorem głównym, obszar przycięty) */
function fillPattern2(ctx: Ctx, c: ClothSpec, x: number, y: number, w: number, h: number, s: number, rnd: () => number) {
  const a2 = c.accent2 ?? c.accent;
  switch (c.pattern) {
    case "zigzag": {
      ctx.lineWidth = 6 * s;
      ctx.lineJoin = "miter";
      let i = 0;
      for (let yy = y + 12 * s; yy < y + h + 12 * s; yy += 24 * s, i++) {
        ctx.strokeStyle = i % 2 ? a2 : c.accent;
        ctx.beginPath();
        let k = 0;
        for (let xx = x - 12 * s; xx <= x + w + 12 * s; xx += 12 * s, k++) ctx.lineTo(xx, yy + (k % 2 ? 6 : -6) * s);
        ctx.stroke();
      }
      break;
    }
    case "checker": {
      const q = 16 * s;
      ctx.fillStyle = c.accent;
      for (let j = 0; y + j * q < y + h; j++) for (let i = j % 2; x + i * q < x + w; i += 2) ctx.fillRect(x + i * q, y + j * q, q, q);
      break;
    }
    case "tiedye": {
      // farbowanie: miękkie kręgi od środka, na nich trzy skręcone smugi kolorów i jaśniejsze plamki
      const cx = x + w / 2, cy = y + h / 2;
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.hypot(w, h) / 2);
      const cols = [c.color, c.accent, a2];
      for (let i = 0; i <= 5; i++) g.addColorStop(i / 5, cols[i % 3]);
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, h);
      ctx.lineCap = "round";
      ctx.lineWidth = 11 * s;
      ctx.globalAlpha = 0.6;
      for (let arm = 0; arm < 3; arm++) {
        ctx.strokeStyle = cols[(arm + 1) % 3];
        ctx.beginPath();
        for (let t = 0.3; t < 16; t += 0.15) {
          const a = t + (arm * Math.PI * 2) / 3;
          ctx.lineTo(cx + Math.cos(a) * t * 6 * s, cy + Math.sin(a) * t * 6 * s);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 0.18;
      ctx.fillStyle = "#ffffff";
      for (let i = 0; i < 10; i++) {
        ctx.beginPath();
        ctx.ellipse(x + rnd() * w, y + rnd() * h, (8 + rnd() * 14) * s, (3 + rnd() * 5) * s, rnd() * 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      break;
    }
    case "ombre": {
      const g = ctx.createLinearGradient(x, y, x, y + h);
      g.addColorStop(0, c.color);
      if (c.accent2) g.addColorStop(0.5, c.accent2);
      g.addColorStop(1, c.accent);
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, h);
      break;
    }
    case "floral": {
      const q = 32 * s;
      for (let j = 0; y + j * q < y + h + q; j++)
        for (let i = 0; x + i * q < x + w + q; i++) {
          const px = x + (i + (j % 2) * 0.5) * q + (rnd() - 0.5) * 10 * s;
          const py = y + j * q + (rnd() - 0.5) * 10 * s;
          flower(ctx, px, py, (6 + rnd() * 3) * s, (i + j) % 2 ? c.accent : a2, c.accent2 && c.accent2 !== c.accent ? "#fff3b0" : "#ffd166");
        }
      break;
    }
    case "waves": {
      ctx.lineWidth = 5 * s;
      ctx.lineCap = "round";
      let i = 0;
      for (let yy = y + 8 * s; yy < y + h + 10 * s; yy += 20 * s, i++) {
        ctx.strokeStyle = i % 2 ? a2 : c.accent;
        ctx.beginPath();
        for (let xx = x - 4 * s; xx <= x + w + 4 * s; xx += 2 * s) ctx.lineTo(xx, yy + Math.sin((xx - x) / (8 * s) + i) * 5 * s);
        ctx.stroke();
      }
      break;
    }
    case "argyle": {
      const dw = 32 * s, dh = 40 * s;
      ctx.fillStyle = c.accent;
      for (let j = 0; y + (j - 1) * dh < y + h; j++)
        for (let i = j % 2; x + (i - 1) * dw < x + w; i += 2) {
          const px = x + i * dw, py = y + j * dh;
          ctx.beginPath();
          ctx.moveTo(px, py - dh / 2);
          ctx.lineTo(px + dw / 2, py);
          ctx.lineTo(px, py + dh / 2);
          ctx.lineTo(px - dw / 2, py);
          ctx.fill();
        }
      // cienkie przeszycia po skosie
      ctx.strokeStyle = c.accent2 ?? "#ffffff";
      ctx.lineWidth = 1.5 * s;
      ctx.setLineDash([4 * s, 3 * s]);
      ctx.beginPath();
      for (let k = -Math.ceil(h / dh) - 1; k * dw < w + dw; k++) {
        const bx = x + k * dw + dw / 2;
        ctx.moveTo(bx, y);
        ctx.lineTo(bx + (h / dh) * dw, y + h);
        ctx.moveTo(bx + dw, y);
        ctx.lineTo(bx + dw - (h / dh) * dw, y + h);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      break;
    }
    case "pixel": {
      // moro z kwadratowych pikseli
      const q = 8 * s;
      const cols = Math.ceil(w / q), rows = Math.ceil(h / q);
      for (let i = 0; i < (cols * rows) / 3; i++) {
        ctx.fillStyle = i % 3 === 2 ? a2 : c.accent;
        ctx.fillRect(x + Math.floor(rnd() * cols) * q, y + Math.floor(rnd() * rows) * q, q * (1 + Math.floor(rnd() * 3)), q * (1 + Math.floor(rnd() * 2)));
      }
      break;
    }
    case "spots": {
      const q = 30 * s;
      for (let j = 0; y + j * q < y + h + q; j++)
        for (let i = 0; x + i * q < x + w + q; i++) {
          const px = x + (i + (j % 2) * 0.5) * q + (rnd() - 0.5) * 12 * s;
          const py = y + j * q + (rnd() - 0.5) * 12 * s;
          const r = (6 + rnd() * 3) * s;
          ctx.fillStyle = c.accent;
          ctx.beginPath();
          ctx.ellipse(px, py, r * 1.2, r, rnd() * 3, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = c.accent2 ?? c.color;
          ctx.beginPath();
          ctx.ellipse(px, py, r * 0.65, r * 0.5, rnd() * 3, 0, Math.PI * 2);
          ctx.fill();
        }
      break;
    }
    case "clouds": {
      const q = 40 * s;
      ctx.fillStyle = c.accent;
      for (let j = 0; y + j * q < y + h + q; j++)
        for (let i = 0; x + i * q < x + w + q; i++) cloud(ctx, x + (i + (j % 2) * 0.5) * q + (rnd() - 0.5) * 8 * s, y + j * q + 10 * s, (0.8 + rnd() * 0.4) * s);
      break;
    }
    case "denim":
    case "ripped":
      denim(ctx, c, x, y, w, h, s, rnd);
      break;
    case "tartan": {
      // szkocka krata: szerokie pasy w obie strony (na skrzyżowaniu ciemniej) i cienkie jasne linie
      const q = 44 * s;
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = c.accent;
      for (let xx = x + 6 * s; xx < x + w; xx += q) ctx.fillRect(xx, y, 16 * s, h);
      for (let yy = y + 6 * s; yy < y + h; yy += q) ctx.fillRect(x, yy, w, 16 * s);
      ctx.globalAlpha = 0.35;
      for (let xx = x + 30 * s; xx < x + w; xx += q) ctx.fillRect(xx, y, 5 * s, h);
      for (let yy = y + 30 * s; yy < y + h; yy += q) ctx.fillRect(x, yy, w, 5 * s);
      ctx.globalAlpha = 1;
      ctx.fillStyle = a2;
      for (let xx = x + 38 * s; xx < x + w; xx += q) ctx.fillRect(xx, y, 2 * s, h);
      for (let yy = y + 38 * s; yy < y + h; yy += q) ctx.fillRect(x, yy, w, 2 * s);
      break;
    }
    case "flames": {
      // płomienie od dołu: zewnętrzne języki w kolorze dodatków, w środku jaśniejsze
      for (const [col, k] of [[c.accent, 1], [a2, 0.62]] as const) {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(x - 4 * s, y + h + 2);
        const step = 22 * s;
        for (let xx = x - 4 * s; xx < x + w + step; xx += step) {
          const tip = y + h - (h * 0.32 + rnd() * h * 0.3) * k;
          ctx.quadraticCurveTo(xx + step * 0.1, y + h - h * 0.12 * k, xx + step * 0.45 + (rnd() - 0.5) * 6 * s, tip);
          ctx.quadraticCurveTo(xx + step * 0.55, y + h - h * 0.16 * k, xx + step, y + h - h * 0.1 * k);
        }
        ctx.lineTo(x + w + 4 * s, y + h + 2);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case "leather": {
      // skóra: miękkie odblaski po skosie i kilka zagnieceń
      const g = ctx.createLinearGradient(x, y, x + w, y + h);
      g.addColorStop(0, "rgba(255,255,255,0.0)");
      g.addColorStop(0.35, "rgba(255,255,255,0.13)");
      g.addColorStop(0.5, "rgba(255,255,255,0.0)");
      g.addColorStop(0.75, "rgba(255,255,255,0.09)");
      g.addColorStop(1, "rgba(255,255,255,0.0)");
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = c.accent;
      ctx.lineWidth = 1.5 * s;
      ctx.lineCap = "round";
      for (let i = 0; i < 7; i++) {
        const px = x + rnd() * w, py = y + rnd() * h;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.quadraticCurveTo(px + 8 * s, py + (rnd() - 0.5) * 6 * s, px + (10 + rnd() * 14) * s, py + (rnd() - 0.5) * 8 * s);
        ctx.stroke();
      }
      break;
    }
    case "cargo": {
      // gruby materiał w drobny prążek (kieszenie dorysowuje nogawka)
      ctx.globalAlpha = 0.25;
      ctx.fillStyle = c.accent;
      for (let xx = x; xx < x + w; xx += 4 * s) ctx.fillRect(xx, y, 1.5 * s, h);
      ctx.globalAlpha = 1;
      break;
    }
  }
}

/** dżins: ukośny splot, przetarcia i ciemniejsze brzegi */
function denim(ctx: Ctx, c: ClothSpec, x: number, y: number, w: number, h: number, s: number, rnd: () => number) {
  ctx.strokeStyle = c.accent;
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = 1.2 * s;
  ctx.beginPath();
  for (let k = -h; k < w; k += 4 * s) {
    ctx.moveTo(x + k, y + h);
    ctx.lineTo(x + k + h, y);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
  // miękkie przetarcia (jaśniejsze plamy)
  for (let i = 0; i < 2; i++) {
    const px = x + (0.25 + rnd() * 0.5) * w, py = y + (0.2 + rnd() * 0.6) * h, r = (30 + rnd() * 20) * s;
    const g = ctx.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, "rgba(255,255,255,0.16)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
  }
}

function flower(ctx: Ctx, x: number, y: number, r: number, petal: string, middle: string) {
  ctx.fillStyle = petal;
  ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    const a = (i * Math.PI * 2) / 5 - Math.PI / 2;
    ctx.moveTo(x + Math.cos(a) * r * 0.75 + r * 0.55, y + Math.sin(a) * r * 0.75);
    ctx.arc(x + Math.cos(a) * r * 0.75, y + Math.sin(a) * r * 0.75, r * 0.55, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.fillStyle = middle;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.42, 0, Math.PI * 2);
  ctx.fill();
}
/** chmurka z kółek (szerokość ok. 36 * k) */
function cloud(ctx: Ctx, x: number, y: number, k: number) {
  ctx.beginPath();
  for (const [dx, dy, r] of [[-11, 2, 7], [-3, -4, 9], [7, -2, 8], [13, 3, 6], [0, 4, 7]]) {
    ctx.moveTo(x + (dx + r) * k, y + dy * k);
    ctx.arc(x + dx * k, y + dy * k, r * k, 0, Math.PI * 2);
  }
  ctx.fill();
}
const circle = (ctx: Ctx, x: number, y: number, r: number) => {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
};
const oval = (ctx: Ctx, x: number, y: number, rx: number, ry: number, rot = 0) => {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
  ctx.fill();
};
const poly = (ctx: Ctx, pts: number[], u: number, fill = true) => {
  ctx.beginPath();
  for (let i = 0; i < pts.length; i += 2) ctx.lineTo(pts[i] * u, pts[i + 1] * u);
  ctx.closePath();
  if (fill) ctx.fill();
};

/**
 * Nadruk na środku (cx, cy) w polu o promieniu ok. 34 * u. Rysowany w układzie przesuniętym do środka,
 * więc współrzędne poniżej są w jednostkach u względem środka obrazka.
 */
export function drawPrint(ctx: Ctx, c: ClothSpec, cx: number, cy: number, u: number) {
  if (!c.print) return;
  const a2 = c.accent2;
  const dark = "#1b1b1b";
  ctx.save();
  ctx.translate(cx, cy);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  switch (c.print) {
    case "rocket": {
      ctx.fillStyle = "#ffffff";
      star(ctx, -26 * u, -24 * u, 4 * u);
      star(ctx, 26 * u, 20 * u, 3 * u);
      star(ctx, 22 * u, -28 * u, 3 * u);
      ctx.rotate(0.55);
      ctx.fillStyle = "#ff9f1c";
      ctx.beginPath();
      ctx.moveTo(-9 * u, 20 * u);
      ctx.quadraticCurveTo(0, 50 * u, 9 * u, 20 * u);
      ctx.fill();
      ctx.fillStyle = "#ffd60a";
      ctx.beginPath();
      ctx.moveTo(-5 * u, 20 * u);
      ctx.quadraticCurveTo(0, 38 * u, 5 * u, 20 * u);
      ctx.fill();
      ctx.fillStyle = c.accent;
      poly(ctx, [-9, 4, -21, 24, -9, 20], u);
      poly(ctx, [9, 4, 21, 24, 9, 20], u);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(0, -36 * u);
      ctx.bezierCurveTo(16 * u, -24 * u, 13 * u, 8 * u, 10 * u, 22 * u);
      ctx.lineTo(-10 * u, 22 * u);
      ctx.bezierCurveTo(-13 * u, 8 * u, -16 * u, -24 * u, 0, -36 * u);
      ctx.fillStyle = a2 ?? "#f1f3f5";
      ctx.fill();
      ctx.clip();
      ctx.fillStyle = c.accent;
      ctx.fillRect(-16 * u, -38 * u, 32 * u, 16 * u);
      ctx.restore();
      ctx.fillStyle = "#cfd8e3";
      circle(ctx, 0, -6 * u, 7.5 * u);
      ctx.fillStyle = "#4cc9f0";
      circle(ctx, 0, -6 * u, 5.5 * u);
      ctx.fillStyle = "#ffffff";
      circle(ctx, -2 * u, -8 * u, 1.8 * u);
      break;
    }
    case "planet": {
      ctx.fillStyle = "#ffffff";
      for (const [px, py] of [[-28, -26], [24, -30], [30, 24], [-30, 22]]) circle(ctx, px * u, py * u, 1.6 * u);
      ctx.rotate(-0.35);
      ctx.strokeStyle = a2 ?? "#ffd60a";
      ctx.lineWidth = 5 * u;
      ctx.beginPath();
      ctx.ellipse(0, 0, 36 * u, 10 * u, 0, Math.PI, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = c.accent;
      circle(ctx, 0, 0, 21 * u);
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, 21 * u, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = "rgba(0,0,0,0.18)";
      ctx.fillRect(-22 * u, 4 * u, 44 * u, 6 * u);
      circle(ctx, 9 * u, 9 * u, 16 * u);
      ctx.fillStyle = "rgba(255,255,255,0.3)";
      oval(ctx, -8 * u, -10 * u, 8 * u, 4 * u, -0.5);
      ctx.restore();
      ctx.beginPath();
      ctx.ellipse(0, 0, 36 * u, 10 * u, 0, 0, Math.PI);
      ctx.stroke();
      break;
    }
    case "sunset": {
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 2 * u, 30 * u, 0, Math.PI * 2);
      ctx.clip();
      const g = ctx.createLinearGradient(0, -28 * u, 0, 32 * u);
      g.addColorStop(0, c.accent);
      g.addColorStop(1, a2 ?? "#ff4d8d");
      ctx.fillStyle = g;
      ctx.fillRect(-32 * u, -30 * u, 64 * u, 64 * u);
      // przerwy w dolnej połowie słońca (kolor koszulki)
      ctx.fillStyle = c.color;
      for (let i = 0; i < 5; i++) ctx.fillRect(-32 * u, (6 + i * 6) * u, 64 * u, (1.4 + i * 0.9) * u);
      ctx.restore();
      break;
    }
    case "paw":
      ctx.fillStyle = c.accent;
      oval(ctx, 0, 12 * u, 17 * u, 14 * u);
      oval(ctx, -19 * u, -8 * u, 6.5 * u, 8.5 * u, -0.35);
      oval(ctx, -7 * u, -19 * u, 6.5 * u, 8.5 * u, -0.1);
      oval(ctx, 7 * u, -19 * u, 6.5 * u, 8.5 * u, 0.1);
      oval(ctx, 19 * u, -8 * u, 6.5 * u, 8.5 * u, 0.35);
      break;
    case "note":
      ctx.fillStyle = c.accent;
      oval(ctx, -15 * u, 20 * u, 9 * u, 6.5 * u, -0.4);
      oval(ctx, 17 * u, 14 * u, 9 * u, 6.5 * u, -0.4);
      ctx.fillRect(-8.5 * u, -22 * u, 4 * u, 42 * u);
      ctx.fillRect(23.5 * u, -28 * u, 4 * u, 42 * u);
      poly(ctx, [-8.5, -22, 27.5, -30, 27.5, -21, -8.5, -13], u);
      ctx.fillStyle = a2 ?? c.accent;
      oval(ctx, -28 * u, -14 * u, 5 * u, 3.6 * u, -0.4);
      ctx.fillRect(-24.6 * u, -34 * u, 2.4 * u, 20 * u);
      break;
    case "ghost": {
      ctx.fillStyle = a2 ?? "#ffffff";
      ctx.beginPath();
      ctx.moveTo(-22 * u, 24 * u);
      ctx.lineTo(-22 * u, -6 * u);
      ctx.arc(0, -6 * u, 22 * u, Math.PI, 0);
      ctx.lineTo(22 * u, 24 * u);
      for (let i = 0; i < 3; i++) ctx.arc((14.67 - i * 14.67) * u, 24 * u, 7.33 * u, 0, Math.PI);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = c.accent;
      oval(ctx, -8 * u, -6 * u, 3.5 * u, 5 * u);
      oval(ctx, 8 * u, -6 * u, 3.5 * u, 5 * u);
      ctx.fillStyle = "rgba(255,120,160,0.6)";
      circle(ctx, -14 * u, 3 * u, 3.2 * u);
      circle(ctx, 14 * u, 3 * u, 3.2 * u);
      ctx.strokeStyle = c.accent;
      ctx.lineWidth = 2.2 * u;
      ctx.beginPath();
      ctx.arc(0, 2 * u, 4 * u, 0.3, Math.PI - 0.3);
      ctx.stroke();
      break;
    }
    case "fox": {
      ctx.fillStyle = c.accent;
      poly(ctx, [-27, -8, -20, -36, -4, -18], u);
      poly(ctx, [27, -8, 20, -36, 4, -18], u);
      ctx.fillStyle = dark;
      poly(ctx, [-22, -14, -19, -29, -10, -18], u);
      poly(ctx, [22, -14, 19, -29, 10, -18], u);
      ctx.fillStyle = c.accent;
      oval(ctx, 0, -12 * u, 28 * u, 10 * u);
      poly(ctx, [-28, -14, 28, -14, 15, 10, 0, 26, -15, 10], u);
      ctx.fillStyle = a2 ?? "#ffffff";
      poly(ctx, [-29, -10, -7, 4, 0, 27, -15, 11], u);
      poly(ctx, [29, -10, 7, 4, 0, 27, 15, 11], u);
      ctx.fillStyle = dark;
      oval(ctx, -10 * u, -5 * u, 3 * u, 4 * u);
      oval(ctx, 10 * u, -5 * u, 3 * u, 4 * u);
      oval(ctx, 0, 23 * u, 4.5 * u, 3.5 * u);
      break;
    }
    case "panda": {
      ctx.fillStyle = dark;
      circle(ctx, -20 * u, -20 * u, 9 * u);
      circle(ctx, 20 * u, -20 * u, 9 * u);
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = dark;
      ctx.lineWidth = 2 * u;
      ctx.beginPath();
      ctx.ellipse(0, 0, 28 * u, 25 * u, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = dark;
      oval(ctx, -11 * u, -2 * u, 6.5 * u, 9 * u, 0.6);
      oval(ctx, 11 * u, -2 * u, 6.5 * u, 9 * u, -0.6);
      oval(ctx, 0, 9 * u, 4.5 * u, 3.2 * u);
      ctx.fillStyle = "#ffffff";
      circle(ctx, -10 * u, -4 * u, 2.4 * u);
      circle(ctx, 10 * u, -4 * u, 2.4 * u);
      ctx.fillStyle = c.accent;
      circle(ctx, -19 * u, 9 * u, 3.4 * u);
      circle(ctx, 19 * u, 9 * u, 3.4 * u);
      ctx.beginPath();
      ctx.moveTo(-5 * u, 14 * u);
      ctx.quadraticCurveTo(-2.5 * u, 18 * u, 0, 14 * u);
      ctx.quadraticCurveTo(2.5 * u, 18 * u, 5 * u, 14 * u);
      ctx.stroke();
      break;
    }
    case "bee": {
      ctx.fillStyle = "rgba(255,255,255,0.9)";
      ctx.strokeStyle = dark;
      ctx.lineWidth = 1.8 * u;
      for (const [wx, rot] of [[-4, -0.5], [9, 0.4]]) {
        ctx.beginPath();
        ctx.ellipse(wx * u, -18 * u, 9 * u, 14 * u, rot, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = dark;
      poly(ctx, [24, 2, 36, 6, 24, 11], u);
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(2 * u, 6 * u, 25 * u, 17 * u, 0, 0, Math.PI * 2);
      ctx.fillStyle = c.accent;
      ctx.fill();
      ctx.stroke();
      ctx.clip();
      ctx.fillStyle = dark;
      for (const bx of [-8, 4, 16]) ctx.fillRect(bx * u, -12 * u, 6 * u, 36 * u);
      ctx.restore();
      ctx.fillStyle = dark;
      circle(ctx, -26 * u, 4 * u, 11 * u);
      ctx.strokeStyle = dark;
      ctx.lineWidth = 2 * u;
      ctx.beginPath();
      ctx.moveTo(-30 * u, -6 * u);
      ctx.quadraticCurveTo(-34 * u, -16 * u, -28 * u, -20 * u);
      ctx.moveTo(-23 * u, -6 * u);
      ctx.quadraticCurveTo(-22 * u, -16 * u, -15 * u, -19 * u);
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      circle(ctx, -29 * u, 2 * u, 2.6 * u);
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.6 * u;
      ctx.beginPath();
      ctx.arc(-26 * u, 7 * u, 4 * u, 0.6, Math.PI - 0.6);
      ctx.stroke();
      break;
    }
    case "daisy":
      daisy(ctx, -6 * u, -6 * u, 22 * u, c.accent, a2 ?? "#ffd60a");
      daisy(ctx, 22 * u, 20 * u, 11 * u, c.accent, a2 ?? "#ffd60a");
      daisy(ctx, -25 * u, 23 * u, 8 * u, c.accent, a2 ?? "#ffd60a");
      break;
    case "icecream": {
      ctx.save();
      poly(ctx, [-14, 6, 14, 6, 0, 40], u, false);
      ctx.fillStyle = "#e0a96d";
      ctx.fill();
      ctx.clip();
      ctx.strokeStyle = "#b5793f";
      ctx.lineWidth = 1.6 * u;
      ctx.beginPath();
      for (let k = -30; k <= 30; k += 7) {
        ctx.moveTo(k * u, 4 * u);
        ctx.lineTo((k + 30) * u, 42 * u);
        ctx.moveTo(k * u, 4 * u);
        ctx.lineTo((k - 30) * u, 42 * u);
      }
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = a2 ?? "#ff8fab";
      circle(ctx, 0, -1 * u, 15 * u);
      for (const dx of [-10, 0, 10]) oval(ctx, dx * u, 8 * u, 4.5 * u, 5 * u);
      ctx.fillStyle = c.accent;
      circle(ctx, 0, -19 * u, 13 * u);
      ctx.fillStyle = "rgba(255,255,255,0.35)";
      oval(ctx, -5 * u, -24 * u, 4 * u, 2.5 * u, -0.5);
      ctx.strokeStyle = "#2d6a4f";
      ctx.lineWidth = 1.6 * u;
      ctx.beginPath();
      ctx.moveTo(1 * u, -33 * u);
      ctx.quadraticCurveTo(3 * u, -40 * u, 8 * u, -41 * u);
      ctx.stroke();
      ctx.fillStyle = "#e63946";
      circle(ctx, 1 * u, -32 * u, 4.5 * u);
      break;
    }
    case "bolt":
      ctx.strokeStyle = a2 ?? dark;
      ctx.lineWidth = 6 * u;
      ctx.fillStyle = c.accent;
      poly(ctx, [5, -36, -17, 3, -2, 3, -9, 36, 19, -8, 4, -8, 15, -36], u, false);
      ctx.stroke();
      ctx.fill();
      break;
    case "mountains": {
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, 32 * u, 0, Math.PI * 2);
      ctx.clip();
      const g = ctx.createLinearGradient(0, -32 * u, 0, 32 * u);
      g.addColorStop(0, a2 ?? "#8ecae6");
      g.addColorStop(1, "#ffe5b4");
      ctx.fillStyle = g;
      ctx.fillRect(-32 * u, -32 * u, 64 * u, 64 * u);
      ctx.fillStyle = "#ffd166";
      circle(ctx, 13 * u, -14 * u, 7 * u);
      ctx.fillStyle = c.accent;
      ctx.globalAlpha = 0.6;
      poly(ctx, [-40, 30, -13, -14, 14, 30], u);
      ctx.globalAlpha = 1;
      poly(ctx, [-8, 30, 15, -4, 40, 30], u);
      ctx.fillStyle = "#ffffff";
      poly(ctx, [-13, -14, -19.5, -3.5, -15, -6, -12, -2, -7.5, -5], u);
      poly(ctx, [15, -4, 9.6, 4, 13, 2, 16, 5, 19.8, 3], u);
      ctx.fillStyle = "#2d6a4f";
      ctx.fillRect(-32 * u, 22 * u, 64 * u, 12 * u);
      ctx.restore();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 3 * u;
      ctx.beginPath();
      ctx.arc(0, 0, 32 * u, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case "whale": {
      ctx.fillStyle = "#cdeffd";
      for (const [px, py, r] of [[2, -24, 2.6], [8, -31, 2.2], [14, -24, 2.6], [8, -22, 2]]) circle(ctx, px * u, py * u, r * u);
      ctx.fillStyle = c.accent;
      poly(ctx, [-22, 4, -38, -10, -33, 6, -38, 20], u);
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(0, 6 * u, 26 * u, 16 * u, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.clip();
      ctx.fillStyle = a2 ?? "#d9ecff";
      oval(ctx, 2 * u, 18 * u, 22 * u, 8 * u);
      ctx.restore();
      ctx.fillStyle = dark;
      circle(ctx, 13 * u, 2 * u, 2.6 * u);
      ctx.strokeStyle = dark;
      ctx.lineWidth = 1.8 * u;
      ctx.beginPath();
      ctx.arc(14 * u, 6 * u, 6 * u, 0.4, 1.6);
      ctx.stroke();
      ctx.fillStyle = "rgba(255,120,160,0.55)";
      circle(ctx, 19 * u, 7 * u, 2.5 * u);
      break;
    }
    case "gamepad": {
      ctx.fillStyle = c.accent;
      circle(ctx, -19 * u, 9 * u, 11 * u);
      circle(ctx, 19 * u, 9 * u, 11 * u);
      ctx.beginPath();
      ctx.roundRect(-31 * u, -14 * u, 62 * u, 28 * u, 13 * u);
      ctx.fill();
      ctx.fillStyle = a2 ?? "#ffffff";
      ctx.fillRect(-25 * u, -2 * u, 13 * u, 4.4 * u);
      ctx.fillRect(-20.7 * u, -6.5 * u, 4.4 * u, 13 * u);
      for (const [bx, by, col] of [[17, -6, "#ff4d6d"], [23, 0, "#3a86ff"], [17, 6, "#52b788"], [11, 0, "#ffd60a"]] as const) {
        ctx.fillStyle = col;
        circle(ctx, bx * u, by * u, 3 * u);
      }
      ctx.fillStyle = "rgba(255,255,255,0.45)";
      ctx.fillRect(-5 * u, -7 * u, 4 * u, 2 * u);
      ctx.fillRect(2 * u, -7 * u, 4 * u, 2 * u);
      break;
    }
    case "rainbowcloud": {
      ctx.lineWidth = 4.2 * u;
      RAINBOW.forEach((col, i) => {
        ctx.strokeStyle = col;
        ctx.beginPath();
        ctx.arc(0, 14 * u, (30 - i * 4) * u, Math.PI, Math.PI * 2);
        ctx.stroke();
      });
      ctx.fillStyle = a2 ?? "#ffffff";
      cloud(ctx, -24 * u, 16 * u, 0.75 * u);
      cloud(ctx, 24 * u, 16 * u, 0.75 * u);
      break;
    }
    case "watermelon": {
      ctx.translate(0, -6 * u);
      ctx.fillStyle = "#2d9d4a";
      ctx.beginPath();
      ctx.arc(0, 0, 32 * u, 0, Math.PI);
      ctx.fill();
      ctx.fillStyle = "#d8f3dc";
      ctx.beginPath();
      ctx.arc(0, 0, 28 * u, 0, Math.PI);
      ctx.fill();
      ctx.fillStyle = c.accent;
      ctx.beginPath();
      ctx.arc(0, 0, 25 * u, 0, Math.PI);
      ctx.fill();
      ctx.fillStyle = dark;
      for (const [px, py] of [[-14, 6], [-4, 9], [6, 7], [15, 5], [-8, 17], [3, 18], [12, 14]]) oval(ctx, px * u, py * u, 1.6 * u, 2.6 * u, px * 0.03);
      break;
    }
    case "smile":
      ctx.fillStyle = c.accent;
      ctx.strokeStyle = a2 ?? dark;
      ctx.lineWidth = 2.5 * u;
      ctx.beginPath();
      ctx.arc(0, 0, 27 * u, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = a2 ?? dark;
      oval(ctx, -9 * u, -8 * u, 3.4 * u, 6 * u);
      oval(ctx, 9 * u, -8 * u, 3.4 * u, 6 * u);
      ctx.lineWidth = 4 * u;
      ctx.beginPath();
      ctx.arc(0, 2 * u, 15 * u, 0.35, Math.PI - 0.35);
      ctx.stroke();
      break;
    default:
      drawPrint2(ctx, c, u);
  }
  ctx.restore();
}

/** Nadruki dla nastolatków (deskorolka, gitara, kaseta...) - układ jak w drawPrint, środek w (0, 0) */
function drawPrint2(ctx: Ctx, c: ClothSpec, u: number) {
  const a2 = c.accent2;
  const dark = "#1b1b1b";
  switch (c.print) {
    case "skate": {
      // deskorolka z boku: deska z podgiętymi końcami, osie i kółka, kreski ruchu
      ctx.strokeStyle = c.accent;
      ctx.lineWidth = 2.4 * u;
      ctx.beginPath();
      for (const yy of [-16, -8]) {
        ctx.moveTo(-36 * u, yy * u);
        ctx.lineTo(-22 * u, yy * u);
      }
      ctx.stroke();
      ctx.rotate(-0.28);
      ctx.fillStyle = a2 ?? dark;
      ctx.beginPath();
      ctx.moveTo(-34 * u, -10 * u);
      ctx.quadraticCurveTo(-30 * u, -2 * u, -24 * u, -2 * u);
      ctx.lineTo(24 * u, -2 * u);
      ctx.quadraticCurveTo(30 * u, -2 * u, 34 * u, -10 * u);
      ctx.lineTo(36 * u, -8 * u);
      ctx.quadraticCurveTo(32 * u, 4 * u, 24 * u, 4 * u);
      ctx.lineTo(-24 * u, 4 * u);
      ctx.quadraticCurveTo(-32 * u, 4 * u, -36 * u, -8 * u);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = c.accent;
      ctx.fillRect(-22 * u, 0, 44 * u, 2.4 * u);
      ctx.fillStyle = "#9aa3ad";
      for (const tx of [-18, 18]) ctx.fillRect((tx - 5) * u, 4 * u, 10 * u, 4 * u);
      for (const tx of [-18, 18]) {
        ctx.fillStyle = c.accent;
        circle(ctx, tx * u, 12 * u, 6 * u);
        ctx.fillStyle = "#ffffff";
        circle(ctx, tx * u, 12 * u, 2.4 * u);
      }
      break;
    }
    case "guitar": {
      // gitara elektryczna po skosie
      ctx.fillStyle = c.accent;
      star(ctx, -24 * u, -24 * u, 4 * u);
      star(ctx, 26 * u, 22 * u, 3.5 * u);
      ctx.rotate(0.6);
      ctx.fillStyle = "#6b4430";
      ctx.fillRect(-3 * u, -40 * u, 6 * u, 36 * u);
      ctx.fillStyle = dark;
      ctx.beginPath();
      ctx.roundRect(-5 * u, -46 * u, 10 * u, 9 * u, 2 * u);
      ctx.fill();
      ctx.fillStyle = a2 ?? "#c1121f";
      circle(ctx, 0, 6 * u, 15 * u);
      circle(ctx, 0, 22 * u, 18 * u);
      ctx.fillStyle = "#f5f0e6";
      oval(ctx, 4 * u, 16 * u, 8 * u, 12 * u, 0.3);
      ctx.fillStyle = dark;
      ctx.fillRect(-7 * u, 8 * u, 14 * u, 3 * u);
      ctx.fillRect(-7 * u, 18 * u, 14 * u, 3 * u);
      ctx.fillStyle = "#9aa3ad";
      ctx.fillRect(-6 * u, 28 * u, 12 * u, 3 * u);
      ctx.strokeStyle = "#e8eef5";
      ctx.lineWidth = 0.7 * u;
      ctx.beginPath();
      for (const sx of [-1.5, 0, 1.5]) {
        ctx.moveTo(sx * u, -38 * u);
        ctx.lineTo(sx * u, 29 * u);
      }
      ctx.stroke();
      break;
    }
    case "cassette": {
      ctx.fillStyle = c.accent;
      ctx.beginPath();
      ctx.roundRect(-34 * u, -22 * u, 68 * u, 44 * u, 5 * u);
      ctx.fill();
      ctx.fillStyle = a2 ?? "#ff70a6";
      ctx.beginPath();
      ctx.roundRect(-28 * u, -17 * u, 56 * u, 24 * u, 3 * u);
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      ctx.fillRect(-24 * u, -13 * u, 30 * u, 2 * u);
      ctx.fillStyle = dark;
      ctx.beginPath();
      ctx.roundRect(-17 * u, -9 * u, 34 * u, 11 * u, 5 * u);
      ctx.fill();
      for (const rx of [-10, 10]) {
        ctx.fillStyle = "#ffffff";
        circle(ctx, rx * u, -3.5 * u, 4 * u);
        ctx.fillStyle = dark;
        circle(ctx, rx * u, -3.5 * u, 1.6 * u);
      }
      ctx.fillStyle = "#9aa3ad";
      poly(ctx, [-20, 22, -15, 12, 15, 12, 20, 22], u);
      ctx.fillStyle = dark;
      for (const hx of [-8, 8]) circle(ctx, hx * u, 17 * u, 1.6 * u);
      break;
    }
    case "stitchheart": {
      // serce zszyte grubym ściegiem
      ctx.fillStyle = c.accent;
      heart(ctx, 0, -2 * u, 25 * u);
      ctx.strokeStyle = a2 ?? "#ffffff";
      ctx.lineWidth = 2.6 * u;
      ctx.beginPath();
      const pts = [[-12, -22], [-4, -10], [-10, 2], [0, 12], [-4, 24]];
      ctx.moveTo(pts[0][0] * u, pts[0][1] * u);
      for (const [px, py] of pts.slice(1)) ctx.lineTo(px * u, py * u);
      ctx.stroke();
      ctx.lineWidth = 2 * u;
      ctx.beginPath();
      for (let i = 0; i < pts.length - 1; i++) {
        const mx = ((pts[i][0] + pts[i + 1][0]) / 2) * u, my = ((pts[i][1] + pts[i + 1][1]) / 2) * u;
        ctx.moveTo(mx - 5 * u, my - 2 * u);
        ctx.lineTo(mx + 5 * u, my + 2 * u);
      }
      ctx.stroke();
      break;
    }
    case "spray": {
      // kleks farby z zaciekami i drugi kolor w środku (graffiti)
      for (const [col, r] of [[c.accent, 26], [a2 ?? "#3a86ff", 15]] as const) {
        ctx.fillStyle = col;
        ctx.beginPath();
        for (let i = 0; i <= 18; i++) {
          const a = (i / 18) * Math.PI * 2;
          const rr = r * (i % 2 ? 0.78 : 1) * (1 + 0.12 * Math.sin(i * 2.3));
          ctx.lineTo(Math.cos(a) * rr * u, Math.sin(a) * rr * 0.85 * u - 4 * u);
        }
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = c.accent;
      for (const [dx, len] of [[-14, 18], [-2, 26], [11, 14]]) {
        ctx.fillRect((dx - 2) * u, 12 * u, 4 * u, len * u);
        circle(ctx, dx * u, (12 + len) * u, 3 * u);
      }
      ctx.fillStyle = "rgba(255,255,255,0.7)";
      oval(ctx, -8 * u, -12 * u, 5 * u, 2.5 * u, -0.5);
      for (const [sx, sy] of [[-32, -20], [30, -18], [33, 8], [-31, 14]]) circle(ctx, sx * u, sy * u, 2 * u);
      break;
    }
    case "basketball": {
      ctx.fillStyle = "#ff8c1a";
      circle(ctx, 0, 0, 26 * u);
      ctx.strokeStyle = dark;
      ctx.lineWidth = 2.4 * u;
      ctx.beginPath();
      ctx.arc(0, 0, 26 * u, 0, Math.PI * 2);
      ctx.moveTo(0, -26 * u);
      ctx.lineTo(0, 26 * u);
      ctx.moveTo(-26 * u, 0);
      ctx.lineTo(26 * u, 0);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(-34 * u, 0, 22 * u, -0.86, 0.86);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(34 * u, 0, 22 * u, Math.PI - 0.86, Math.PI + 0.86);
      ctx.stroke();
      ctx.strokeStyle = c.accent;
      ctx.lineWidth = 2.4 * u;
      ctx.beginPath();
      for (const [lx, ly] of [[-36, -18], [-34, -8], [-36, 2]]) {
        ctx.moveTo(lx * u, ly * u);
        ctx.lineTo((lx + 6) * u, ly * u);
      }
      ctx.stroke();
      break;
    }
    case "moon": {
      // sierp księżyca i gwiazdki
      ctx.fillStyle = c.accent;
      circle(ctx, -4 * u, 0, 24 * u);
      ctx.fillStyle = c.color;
      circle(ctx, 8 * u, -7 * u, 21 * u);
      ctx.fillStyle = a2 ?? "#ffffff";
      star(ctx, 22 * u, 14 * u, 6 * u);
      star(ctx, 14 * u, -26 * u, 4 * u);
      star(ctx, 30 * u, -6 * u, 3 * u);
      for (const [px, py] of [[-30, -24], [-26, 26], [4, 28]]) circle(ctx, px * u, py * u, 1.6 * u);
      break;
    }
  }
}

function daisy(ctx: Ctx, x: number, y: number, r: number, petal: string, middle: string) {
  ctx.fillStyle = petal;
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5;
    oval(ctx, x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55, r * 0.45, r * 0.2, a);
  }
  ctx.fillStyle = middle;
  circle(ctx, x, y, r * 0.32);
}

/** lamówka koszulki: kołnierzyk (tylko przód) i ściągacz na dole */
function torsoTrim(ctx: Ctx, c: ClothSpec, x: number, y: number, w: number, h: number, collar: boolean) {
  if (!c.trim) return;
  const s = w / 128;
  ctx.fillStyle = c.trim;
  ctx.fillRect(x, y + h - 7 * s, w, 7 * s);
  if (collar && c.pattern !== "hoodie") {
    ctx.strokeStyle = c.trim;
    ctx.lineWidth = 6 * s;
    ctx.beginPath();
    ctx.arc(x + w / 2, y, 17 * s, 0, Math.PI);
    ctx.stroke();
  }
}

/**
 * Góra albo dół bryły (ramiona, dłoń, stopa): ten sam wzór w tej samej skali co boki, a nie rozciągnięty skrawek ścianki.
 * Pasy i tęcza biegną poziomo dookoła ciała, więc na poziomej ściance są jednolite.
 */
function fillCap(ctx: Ctx, c: ClothSpec, x: number, y: number, w: number, h: number, s: number, bottom: boolean) {
  if (c.pattern === "ombre" || c.pattern === "zigzag" || c.pattern === "waves") {
    ctx.fillStyle = c.pattern === "ombre" && bottom ? c.accent : c.color;
    ctx.fillRect(x, y, w, h);
  } else if (c.pattern === "stripes" || c.pattern === "sport" || c.pattern === "rainbow") {
    ctx.fillStyle = c.pattern === "rainbow" ? RAINBOW[bottom ? RAINBOW.length - 1 : 0] : c.color;
    ctx.fillRect(x, y, w, h);
  } else fillPattern(ctx, c, x, y, w, h, bottom ? 13 : 17, s);
}

/** Przód koszulki na prostokącie (x, y, w, h) */
export function drawShirtFront(ctx: Ctx, c: ClothSpec, x: number, y: number, w: number, h: number) {
  const s = w / 128;
  const cx = x + w / 2, cy = y + h / 2;
  fillPattern(ctx, c, x, y, w, h, 3);
  ctx.fillStyle = c.accent;
  switch (c.pattern) {
    case "heart":
      ctx.fillStyle = c.accent;
      heart(ctx, cx, cy, 30 * s);
      break;
    case "star":
      if (c.short) star(ctx, cx, cy, 36 * s);
      break;
    case "cat":
      ctx.beginPath();
      ctx.arc(cx, cy + 6 * s, 28 * s, 0, Math.PI * 2);
      ctx.moveTo(cx - 26 * s, cy - 6 * s);
      ctx.lineTo(cx - 20 * s, cy - 36 * s);
      ctx.lineTo(cx - 4 * s, cy - 18 * s);
      ctx.moveTo(cx + 26 * s, cy - 6 * s);
      ctx.lineTo(cx + 20 * s, cy - 36 * s);
      ctx.lineTo(cx + 4 * s, cy - 18 * s);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(cx - 10 * s, cy + 2 * s, 5 * s, 0, Math.PI * 2);
      ctx.arc(cx + 10 * s, cy + 2 * s, 5 * s, 0, Math.PI * 2);
      ctx.fill();
      break;
    case "dino":
      ctx.beginPath();
      ctx.ellipse(cx, cy + 10 * s, 34 * s, 20 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(cx + 34 * s, cy - 14 * s, 14 * s, 10 * s, -0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(cx + 20 * s, cy - 10 * s, 10 * s, 20 * s);
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(cx - 24 * s + i * 14 * s, cy - 6 * s);
        ctx.lineTo(cx - 17 * s + i * 14 * s, cy - 20 * s);
        ctx.lineTo(cx - 10 * s + i * 14 * s, cy - 6 * s);
        ctx.fill();
      }
      ctx.fillRect(cx - 22 * s, cy + 24 * s, 8 * s, 14 * s);
      ctx.fillRect(cx + 10 * s, cy + 24 * s, 8 * s, 14 * s);
      break;
    case "pizza":
      ctx.fillStyle = c.accent2 ?? "#f4a261";
      ctx.beginPath();
      ctx.moveTo(cx - 34 * s, cy - 30 * s);
      ctx.lineTo(cx + 34 * s, cy - 30 * s);
      ctx.lineTo(cx, cy + 40 * s);
      ctx.fill();
      ctx.fillStyle = "#ffd166";
      ctx.beginPath();
      ctx.moveTo(cx - 26 * s, cy - 22 * s);
      ctx.lineTo(cx + 26 * s, cy - 22 * s);
      ctx.lineTo(cx, cy + 30 * s);
      ctx.fill();
      ctx.fillStyle = c.accent;
      for (const [dx, dy] of [[-10, -12], [8, -8], [0, 8]]) {
        ctx.beginPath();
        ctx.arc(cx + dx * s, cy + dy * s, 6 * s, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    case "jersey":
      ctx.fillRect(x, y, w, 14 * s);
      ctx.font = `bold ${56 * s}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("10", cx, cy + 6 * s);
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      break;
    case "hoodie":
      // przy nadruku kieszeń i sznurki mają kolor ściągaczy, a nie nadruku
      ctx.fillStyle = c.trim ?? c.accent;
      ctx.fillRect(cx - 34 * s, cy + 16 * s, 68 * s, 30 * s);
      ctx.strokeStyle = c.trim ?? c.accent;
      ctx.lineWidth = 4 * s;
      ctx.beginPath();
      ctx.moveTo(cx - 10 * s, y);
      ctx.lineTo(cx - 10 * s, y + 40 * s);
      ctx.moveTo(cx + 10 * s, y);
      ctx.lineTo(cx + 10 * s, y + 40 * s);
      ctx.stroke();
      break;
    case "sport":
      ctx.fillRect(cx - 3 * s, y, 6 * s, h);
      break;
    case "tuxedo":
      ctx.fillStyle = c.accent;
      ctx.beginPath();
      ctx.moveTo(cx - 26 * s, y);
      ctx.lineTo(cx + 26 * s, y);
      ctx.lineTo(cx, y + h * 0.75);
      ctx.fill();
      ctx.fillStyle = c.accent2 ?? "#d62828";
      ctx.beginPath();
      ctx.moveTo(cx, y + 18 * s);
      ctx.lineTo(cx - 14 * s, y + 10 * s);
      ctx.lineTo(cx - 14 * s, y + 26 * s);
      ctx.moveTo(cx, y + 18 * s);
      ctx.lineTo(cx + 14 * s, y + 10 * s);
      ctx.lineTo(cx + 14 * s, y + 26 * s);
      ctx.fill();
      ctx.fillStyle = "#1b1b1b";
      for (const dy of [44, 62, 80]) {
        ctx.beginPath();
        ctx.arc(cx, y + dy * s, 3 * s, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    case "robot":
      ctx.fillStyle = "#6c757d";
      ctx.fillRect(cx - 36 * s, cy - 30 * s, 72 * s, 60 * s);
      ctx.fillStyle = c.accent;
      ctx.beginPath();
      ctx.arc(cx, cy, 16 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#e63946";
      ctx.fillRect(cx - 30 * s, cy + 20 * s, 10 * s, 6 * s);
      ctx.fillStyle = "#52b788";
      ctx.fillRect(cx + 20 * s, cy + 20 * s, 10 * s, 6 * s);
      break;
    case "unicorn":
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.ellipse(cx, cy + 8 * s, 26 * s, 30 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffd60a";
      ctx.beginPath();
      ctx.moveTo(cx - 6 * s, cy - 20 * s);
      ctx.lineTo(cx + 6 * s, cy - 20 * s);
      ctx.lineTo(cx, cy - 50 * s);
      ctx.fill();
      RAINBOW.forEach((col, i) => {
        ctx.fillStyle = col;
        ctx.fillRect(cx - 34 * s + i * 4 * s, cy - 20 * s + i * 6 * s, 10 * s, 20 * s);
      });
      ctx.fillStyle = "#111";
      ctx.beginPath();
      ctx.arc(cx + 8 * s, cy, 3 * s, 0, Math.PI * 2);
      ctx.fill();
      break;
    case "hero":
      ctx.fillStyle = c.accent2 ?? "#ffd60a";
      ctx.beginPath();
      ctx.moveTo(cx, cy - 34 * s);
      ctx.lineTo(cx + 34 * s, cy - 14 * s);
      ctx.lineTo(cx, cy + 34 * s);
      ctx.lineTo(cx - 34 * s, cy - 14 * s);
      ctx.fill();
      ctx.fillStyle = c.accent;
      ctx.font = `bold ${44 * s}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("P", cx, cy);
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      ctx.fillStyle = c.accent;
      ctx.fillRect(x, y + h - 14 * s, w, 8 * s);
      break;
    case "predator":
      ctx.fillStyle = c.accent;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(0.2);
      ctx.fillRect(-26 * s, -26 * s, 52 * s, 52 * s);
      ctx.fillStyle = c.color;
      ctx.fillRect(-11 * s, -11 * s, 22 * s, 22 * s);
      ctx.restore();
      break;
    case "gold":
      ctx.strokeStyle = "#a67c00";
      ctx.lineWidth = 4 * s;
      ctx.strokeRect(x + 12 * s, y + 12 * s, w - 24 * s, h - 24 * s);
      ctx.fillStyle = "#fff3b0";
      star(ctx, cx, cy, 22 * s);
      break;
    case "galaxy":
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(cx, cy, 14 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = c.accent;
      ctx.lineWidth = 4 * s;
      ctx.beginPath();
      ctx.ellipse(cx, cy, 30 * s, 9 * s, -0.3, 0, Math.PI * 2);
      ctx.stroke();
      break;
  }
  torsoTrim(ctx, c, x, y, w, h, !c.under && !c.zip);
  if (c.under) openFront(ctx, c, x, y, w, h);
  else if (c.zip) zipper(ctx, c.zip, cx, y + 6 * s, y + h, s);
  // na bluzie z kapturem nadruk jest mniejszy i wyżej, nad kieszenią
  if (c.under) return;
  if (c.pattern === "hoodie") drawPrint(ctx, c, cx, cy - 6 * s, 0.68 * s);
  else drawPrint(ctx, c, cx, cy + (c.trim ? 3 * s : 0), s);
}

/** zamek błyskawiczny: taśma z ząbkami i suwak u góry */
function zipper(ctx: Ctx, color: string, x: number, y0: number, y1: number, s: number) {
  ctx.fillStyle = "rgba(0,0,0,0.28)";
  ctx.fillRect(x - 3 * s, y0, 6 * s, y1 - y0);
  ctx.fillStyle = color;
  ctx.fillRect(x - 1 * s, y0, 2 * s, y1 - y0);
  for (let yy = y0 + 2 * s; yy < y1; yy += 4 * s) ctx.fillRect(x - 2.5 * s, yy, 5 * s, 1.5 * s);
  ctx.beginPath();
  ctx.roundRect(x - 3 * s, y0 + 4 * s, 6 * s, 11 * s, 2 * s);
  ctx.fill();
}

/** rozpięta kurtka / koszula: pod spodem koszulka (z nadrukiem), po bokach poły z wyłożonym kołnierzem */
function openFront(ctx: Ctx, c: ClothSpec, x: number, y: number, w: number, h: number) {
  const s = w / 128;
  const cx = x + w / 2;
  const half = 24 * s;
  const tee: ClothSpec = { color: c.under!, accent: c.accent, accent2: c.accent2, pattern: "plain", print: c.print };
  ctx.save();
  ctx.beginPath();
  ctx.rect(cx - half, y, half * 2, h);
  ctx.clip();
  ctx.fillStyle = c.under!;
  ctx.fillRect(cx - half, y, half * 2, h);
  drawPrint(ctx, tee, cx, y + h * 0.56, 0.62 * s);
  ctx.restore();
  // cień pół na koszulce
  ctx.fillStyle = "rgba(0,0,0,0.22)";
  ctx.fillRect(cx - half, y, 4 * s, h);
  ctx.fillRect(cx + half - 4 * s, y, 4 * s, h);
  // kołnierz / klapy wyłożone na boki
  ctx.fillStyle = c.trim ?? c.accent;
  poly(ctx, [(cx - half) / s, y / s, (cx - half - 16 * s) / s, y / s, (cx - half) / s, (y + 46 * s) / s], s);
  poly(ctx, [(cx + half) / s, y / s, (cx + half + 16 * s) / s, y / s, (cx + half) / s, (y + 46 * s) / s], s);
  if (c.zip) {
    for (const ex of [cx - half - 1 * s, cx + half - 2 * s]) {
      ctx.fillStyle = c.zip;
      for (let yy = y + 48 * s; yy < y + h; yy += 4 * s) ctx.fillRect(ex, yy, 3 * s, 1.5 * s);
    }
    ctx.beginPath();
    ctx.roundRect(cx - half - 2 * s, y + h * 0.7, 5 * s, 10 * s, 2 * s);
    ctx.fill();
  } else {
    // guziki na poli
    ctx.fillStyle = "#e8e1d3";
    for (let yy = y + 56 * s; yy < y + h - 8 * s; yy += 20 * s) circle(ctx, cx - half - 6 * s, yy, 2.4 * s);
  }
  if (c.trim) {
    ctx.fillStyle = c.trim;
    ctx.fillRect(x, y + h - 7 * s, cx - half - x, 7 * s);
    ctx.fillRect(cx + half, y + h - 7 * s, x + w - cx - half, 7 * s);
  }
}

/** materiał rękawa: wzór koszulki albo jednolity kolor rękawów */
const sleeveSpec = (c: ClothSpec): ClothSpec => (c.sleeveColor ? { ...c, color: c.sleeveColor, pattern: "plain" } : c);
/** kolor mankietu długiego rękawa (widać go też od spodu ręki) */
const cuffColor = (c: ClothSpec) => c.trim ?? (c.pattern === "tuxedo" ? "#ffffff" : c.accent);

/** Rękaw (cały bok ręki); krótki rękaw = dół w kolorze skóry */
export function drawSleeve(ctx: Ctx, c: ClothSpec, skin: string, x: number, y: number, w: number, h: number) {
  fillPattern(ctx, sleeveSpec(c), x, y, w, h, 5);
  if (c.pattern === "sport") {
    ctx.fillStyle = c.accent;
    ctx.fillRect(x + w / 2 - 3, y, 6, h);
  }
  if (c.short) {
    ctx.fillStyle = skin;
    ctx.fillRect(x, y + h * 0.35, w, h * 0.65);
    if (c.trim) {
      ctx.fillStyle = c.trim;
      ctx.fillRect(x, y + h * 0.3, w, h * 0.05);
    }
  } else {
    ctx.fillStyle = cuffColor(c);
    ctx.fillRect(x, y + h * 0.9, w, h * 0.1);
  }
}

/** Nogawka spodni; szorty = dół w kolorze nóg */
export function drawLeg(ctx: Ctx, c: ClothSpec, skin: string, x: number, y: number, w: number, h: number) {
  fillPattern(ctx, c, x, y, w, h, 7);
  if (c.pattern === "overalls") {
    ctx.fillStyle = c.accent;
    ctx.fillRect(x + w * 0.2, y + h * 0.12, w * 0.6, h * 0.12);
  }
  if ((c.pattern === "plain" || c.pattern === "denim" || c.pattern === "ripped") && !c.short && !c.skirt) {
    // szew dżinsów
    ctx.fillStyle = c.accent;
    ctx.globalAlpha = 0.6;
    ctx.fillRect(x + w / 2 - 1, y, 2, h);
    ctx.globalAlpha = 1;
  }
  if (c.pattern === "cargo") {
    // kieszeń bojówek z klapką i guzikiem
    const top = y + h * (c.short ? 0.12 : 0.3);
    ctx.fillStyle = c.accent;
    ctx.fillRect(x + w * 0.18, top, w * 0.64, h * 0.17);
    ctx.fillStyle = "rgba(0,0,0,0.3)";
    ctx.fillRect(x + w * 0.18, top + h * 0.045, w * 0.64, h * 0.012);
    ctx.fillStyle = "rgba(255,255,255,0.35)";
    circle(ctx, x + w / 2, top + h * 0.028, Math.max(1, w * 0.035));
  }
  if (c.pattern === "ripped" && !c.short) {
    // dziury na kolanie i udzie: skóra i białe nitki
    for (const [fy, fw] of [[0.58, 0.5], [0.3, 0.32]]) {
      const cyy = y + h * fy;
      ctx.fillStyle = "rgba(255,255,255,0.3)";
      oval(ctx, x + w / 2, cyy, w * fw * 0.62, h * 0.05);
      ctx.fillStyle = skin;
      oval(ctx, x + w / 2, cyy, w * fw * 0.45, h * 0.028);
      ctx.fillStyle = "#eeeeee";
      for (let k = -1; k <= 1; k++) ctx.fillRect(x + w / 2 - w * fw * 0.45, cyy + k * h * 0.012, w * fw * 0.9, Math.max(0.6, h * 0.004));
    }
  }
  if (c.skirt) {
    // spódniczka: materiał do połowy uda, niżej rajstopy albo nogi; ciemniejsze zakładki plis i obszycie
    const hem = y + h * 0.44;
    ctx.fillStyle = c.tights ?? skin;
    ctx.fillRect(x, hem, w, y + h - hem);
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    for (let i = 1; i < 4; i++) ctx.fillRect(x + (w * i) / 4 - Math.max(0.5, w * 0.015), y + h * 0.08, Math.max(1, w * 0.03), hem - y - h * 0.08);
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.fillRect(x, hem - h * 0.02, w, h * 0.02);
  } else if (c.short) {
    ctx.fillStyle = skin;
    ctx.fillRect(x, y + h * 0.45, w, h * 0.55);
  }
  if (c.trim) {
    // pas u góry i ściągacz na dole nogawki (dresy, joggery) albo obszycie szortów
    ctx.fillStyle = c.trim;
    ctx.fillRect(x, y, w, h * 0.06);
    if (c.short) ctx.fillRect(x, y + h * 0.4, w, h * 0.05);
    else if (!c.skirt) ctx.fillRect(x, y + h * 0.9, w, h * 0.1);
  }
}

/**
 * Płótno z teksturą. Układ musi zgadzać się z UV w engine/avatar.ts i w shaderach Apexa (tryby -2 i -3).
 * Koszulka 256x192: u góry przód (0-128) i bok (160-224 z pola 128-256), na dole spód (0-128) i wierzch (128-256).
 * Rękaw / nogawka 64x256: bok (0-128), spód (128-192), wierzch (192-256) - spód ma kolor dolnej krawędzi boku.
 */
export function clothCanvas(kind: "shirt" | "sleeve" | "leg", c: ClothSpec, skin: string): HTMLCanvasElement {
  const cv = document.createElement("canvas");
  if (kind === "shirt") {
    cv.width = 256;
    cv.height = 192;
    const ctx = cv.getContext("2d")!;
    drawShirtFront(ctx, c, 0, 0, 128, 128);
    fillPattern(ctx, c, 128, 0, 128, 128, 11);
    // bok tułowia widzi tylko środek pola, więc lampasy rysujemy w jego granicach
    if (c.pattern === "sport") fillPattern(ctx, c, 160, 0, 64, 128, 11, 1);
    torsoTrim(ctx, c, 128, 0, 128, 128, false);
    fillCap(ctx, c, 0, 128, 128, 64, 1, true);
    // wierzch: lampasy przechodzą przez ramiona
    if (c.pattern === "sport") fillPattern(ctx, c, 128, 128, 128, 64, 17, 1);
    else fillCap(ctx, c, 128, 128, 128, 64, 1, false);
  } else {
    cv.width = 64;
    cv.height = 256;
    const ctx = cv.getContext("2d")!;
    if (kind === "sleeve") drawSleeve(ctx, c, skin, 0, 0, 64, 128);
    else drawLeg(ctx, c, skin, 0, 0, 64, 128);
    // dół: skóra przy krótkim rękawie / szortach, mankiet przy długim rękawie, materiał przy długiej nogawce
    if (c.skirt) {
      ctx.fillStyle = c.tights ?? skin;
      ctx.fillRect(0, 128, 64, 64);
    } else if (c.short || kind === "sleeve") {
      ctx.fillStyle = c.short ? skin : cuffColor(c);
      ctx.fillRect(0, 128, 64, 64);
    } else if (c.trim) {
      ctx.fillStyle = c.trim;
      ctx.fillRect(0, 128, 64, 64);
    } else fillCap(ctx, c, 0, 128, 64, 64, 0.5, true);
    fillCap(ctx, kind === "sleeve" ? sleeveSpec(c) : c, 0, 192, 64, 64, 0.5, false);
  }
  return cv;
}
