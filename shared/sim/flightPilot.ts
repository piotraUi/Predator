// Autopilot do testów: "gracz", który lata samolotem według poleceń samouczka (gaz, start, wznoszenie,
// zakręty, przeloty przez obręcze, podejście i lądowanie). Steruje tylko tym, co ma gracz (FlightInput).
import { FLIGHT, heightAboveGround, type FlightInput, type FlightState } from "../flight.ts";
import type { CollisionWorld } from "../physics.ts";

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** kurs na punkt (taki jak heading samolotu) */
export const headingTo = (st: FlightState, x: number, z: number) => Math.atan2(-(x - st.vb.x), -(z - st.vb.z));

/** lot do punktu na danej wysokości (y świata) z daną prędkością */
export function steer(st: FlightState, x: number, y: number, z: number, speed = 70): FlightInput {
  const err = wrap(headingTo(st, x, z) - st.heading);
  const roll = clamp(err * 2.2, -1, 1);
  const dist = Math.hypot(x - st.vb.x, z - st.vb.z);
  // wznoszenie / opadanie potrzebne, żeby dolecieć na wysokość punktu
  const climb = clamp(((y - st.vb.y) / Math.max(1, dist / Math.max(st.speed, 20))) * 0.9, -22, 26);
  const want = Math.asin(clamp(climb / Math.max(st.speed, 25), -0.55, 0.5));
  // w ostrym zakręcie mniej pochylamy (prędkość ważniejsza)
  const pitch = clamp((want - st.pitch) * 4, -1, 1);
  const throttle = clamp((speed - st.speed) * 0.15 + (want > 0.15 ? 0.5 : 0), -1, 1);
  return { pitch, roll, throttle };
}

/** start z pasa: pełny gaz, a nos w górę dopiero przy prędkości oderwania */
export function takeoff(st: FlightState): FlightInput {
  const fast = st.speed >= FLIGHT.rotateSpeed + 4;
  return { throttle: 1, roll: 0, pitch: fast && st.pitch < 0.3 ? 1 : 0 };
}

/**
 * Podejście do lądowania na pasie od (ax, az) w stronę (bx, bz), wysokość pasa groundY.
 * Ścieżka schodzenia ok. 5°, wyrównanie (flara) tuż nad ziemią, po przyziemieniu gaz na zero.
 */
export function land(st: FlightState, world: CollisionWorld, ax: number, az: number, bx: number, bz: number, groundY: number): FlightInput {
  if (!st.airborne) return { pitch: 0, roll: clamp(wrap(Math.atan2(-(bx - ax), -(bz - az)) - st.heading) * 2, -1, 1), throttle: -1, brake: true };
  const dx = bx - ax, dz = bz - az;
  const len = Math.hypot(dx, dz);
  const ux = dx / len, uz = dz / len;
  // punkt przyziemienia: 1/4 pasa; celujemy w punkt na osi pasa trochę przed samolotem
  const tdx = ax + ux * len * 0.25, tdz = az + uz * len * 0.25;
  const along = (st.vb.x - tdx) * ux + (st.vb.z - tdz) * uz;
  const side = (st.vb.x - tdx) * -uz + (st.vb.z - tdz) * ux;
  const ahead = Math.max(along + 60, along * 0.5 + 60);
  const aimX = tdx + ux * ahead - -uz * side * 0.2, aimZ = tdz + uz * ahead - ux * side * 0.2;
  const err = wrap(Math.atan2(-(aimX - st.vb.x), -(aimZ - st.vb.z)) - st.heading);
  const agl = heightAboveGround(world, st.vb.x, st.vb.y, st.vb.z, 400) ?? st.vb.y - groundY;
  // ścieżka: ok. 6% wysokości na odległość do przyziemienia
  const glideY = groundY + Math.max(0, -along) * 0.09;
  let wantClimb = clamp((glideY - st.vb.y) * 0.6, -9, 6);
  if (agl < 7) wantClimb = -2.5; // wyrównanie tuż nad pasem
  const want = Math.asin(clamp(wantClimb / Math.max(st.speed, 25), -0.3, 0.3));
  const speed = agl < 7 ? 40 : 50;
  return {
    roll: clamp(err * 2.2, -1, 1) * (agl < 4 ? 0.3 : 1),
    pitch: clamp((want - st.pitch) * 4, -1, 1),
    throttle: clamp((speed - st.speed) * 0.12, -1, 1),
  };
}
