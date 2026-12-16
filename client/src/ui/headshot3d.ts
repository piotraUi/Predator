// Miniaturki awatarów jako prawdziwy render 3D (ten sam silnik Apex co w grze): głowa i ramiona pod lekkim kątem, przezroczyste tło.
// Jeden współdzielony, ukryty renderer; gdy WebGL2 nie działa, wywołujący używa płaskiego rysunku.
import type { Avatar } from "../../../shared/types.ts";
import { ApexAvatar } from "../apex/avatar.ts";
import { TIERS } from "../apex/quality.ts";
import { ApexRenderer } from "../apex/renderer.ts";
import { bodyOf, CLASSIC_BODY, type BodyDef } from "../../../shared/rig.ts";

const SIZE = 192;
let rend: ApexRenderer | null | undefined;

function renderer(): ApexRenderer | null {
  if (rend !== undefined) return rend;
  try {
    const c = document.createElement("canvas");
    const r = new ApexRenderer(c, { alpha: true });
    r.setQuality({ ...TIERS.low, shadows: false, bloom: false, msaa: 0, cull: false }, false);
    r.resize(SIZE, SIZE, 1);
    r.setSky("#bfe3ff", null);
    r.setLight(1.9, 0);
    c.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      rend = null;
    });
    rend = r;
  } catch {
    rend = null;
  }
  return rend;
}

interface View { yaw: number; pitch: number; dist: number; target: [number, number, number]; fov: number }
/** głowa i ramiona (miniatury ubrań i akcesoriów w edytorze) */
const BUST: View = { yaw: -0.45, pitch: 0.1, dist: 7.4, target: [0, 4.05, 0], fov: 0.62 };
/** zbliżenie na głowę pod kątem 3/4, jak awatary w Robloxie */
const PORTRAIT: View = { yaw: -0.6, pitch: 0.05, dist: 5.4, target: [0, 4.85, 0], fov: 0.5 };

/** środek głowy ciała nad stopami (klasyczne: 4.6) */
const headY = (b: BodyDef) => b.neck[1] + b.headUp;
/**
 * Kadr ustawiony dla klasycznej postaci przeniesiony na inne ciało: cel kamery w tym samym miejscu względem głowy,
 * odległość w proporcji do wielkości głowy (portret) albo głowy z barkami (popiersie).
 */
function forBody(v: View, b: BodyDef, bust = false): View {
  if (b === CLASSIC_BODY) return v;
  const C = CLASSIC_BODY;
  const size = (x: BodyDef) => (bust ? Math.max(x.head[1] + x.headUp, (x.limbs.la.root[0] + x.limbs.la.size[0] / 2) / 1.25) : Math.max(...x.head));
  const k = size(b) / size(C);
  return { ...v, dist: v.dist * k, target: [v.target[0], headY(b) + (v.target[1] - headY(C)) * k, v.target[2]] };
}

/** pastelowe tła portretów; wybór zależy od awatara, więc ten sam gracz ma zawsze to samo tło */
const BACKGROUNDS: [string, string][] = [
  ["#f4f5f7", "#cfd4dc"], ["#fde9dc", "#f5b9a0"], ["#ece4fb", "#b9a6ee"], ["#dff5ea", "#9fd8b8"],
  ["#e1f0fd", "#9cc8ee"], ["#fff3d1", "#f2cf72"], ["#fbe3ee", "#eea5c6"], ["#e5e8ff", "#a4aef0"],
];
function hash(a: Avatar) {
  let h = 2166136261;
  for (const ch of [a.head, a.hair, a.hairColor, a.face, a.shirt, a.hat].join("|")) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return (h >>> 0) % BACKGROUNDS.length;
}

/** portret w stylu Robloxa: zbliżenie na głowę, kolorowe tło (data URL PNG) albo null */
export function portrait3d(a: Avatar): string | null {
  const shot = renderView(a, forBody(PORTRAIT, bodyOf(a)));
  if (!shot) return null;
  const c = document.createElement("canvas");
  c.width = c.height = SIZE;
  const ctx = c.getContext("2d")!;
  const [c0, c1] = BACKGROUNDS[hash(a)];
  const g = ctx.createRadialGradient(SIZE * 0.4, SIZE * 0.3, SIZE * 0.05, SIZE / 2, SIZE / 2, SIZE * 0.75);
  g.addColorStop(0, c0);
  g.addColorStop(1, c1);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.drawImage(shot, 0, 0);
  return c.toDataURL("image/png");
}

/** miniaturka przedmiotu gracza na postaci: czapka / włosy z przodu pod kątem, rzecz na plecy - od tyłu (data URL PNG) */
export function itemShot3d(a: Avatar, back: boolean): string | null {
  const v: View = back ? { yaw: Math.PI - 0.55, pitch: 0.12, dist: 9.5, target: [0, 3.6, 0], fov: 0.62 } : { ...PORTRAIT, dist: 6.4, target: [0, 5.1, 0] };
  return renderView(a, forBody(v, bodyOf(a), back))?.toDataURL("image/png") ?? null;
}

/** render 3D głowy i ramion (data URL PNG) albo null, gdy się nie da */
export function headshot3d(a: Avatar): string | null {
  return renderView(a, forBody(BUST, bodyOf(a), true))?.toDataURL("image/png") ?? null;
}

/** cała postać od przodu pod kątem (miniaturka typu ciała w edytorze awatara) - data URL PNG albo null */
export function bodyShot3d(a: Avatar): string | null {
  const b = bodyOf(a);
  const top = b.height;
  return renderView(a, { yaw: -0.5, pitch: 0.12, dist: 1.5 + top * 1.6, target: [0, top / 2, 0], fov: 0.62 })?.toDataURL("image/png") ?? null;
}

function renderView(a: Avatar, v: View): HTMLCanvasElement | null {
  const r = renderer();
  if (!r) return null;
  let av: ApexAvatar | null = null;
  try {
    av = new ApexAvatar(r, a);
    av.anim = "idle";
    for (let i = 0; i < 4; i++) av.update(0.05);
    av.x = 0; av.y = 0; av.z = 0;
    // postać patrzy w stronę -z; kamera z przodu, trochę z boku i z góry
    av.ry = 0;
    av.draw();
    const { yaw, pitch, dist, target } = v;
    const eye: [number, number, number] = [
      target[0] + Math.sin(yaw) * Math.cos(pitch) * dist,
      target[1] + Math.sin(pitch) * dist,
      target[2] - Math.cos(yaw) * Math.cos(pitch) * dist,
    ];
    r.followShadows(target);
    r.render({ eye, target, fov: v.fov, near: 0.5, far: 60 });
    return r.canvas;
  } catch {
    return null;
  } finally {
    av?.dispose();
  }
}
