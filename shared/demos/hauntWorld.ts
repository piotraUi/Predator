// Ukryta gra bota GutoKid: czerwone niebo, zwykły baseplate i niski, strasznie brzmiący ambient.
// Nie ma jej na liście gier - serwer przenosi tam gracza sam (patrz server/src/gutokid.ts).
import type { WorldData, WorldSound } from "../types.ts";
import { baseplate, makePart, newId, spawnPart } from "../world.ts";

/** nazwa ukrytej gry */
export const HAUNT_NAME = "@$_-&(???.exe";

/** zapętlony, niski dźwięk w tle (syntezowany - cały mieści się w grze, bez plików) */
export function drone(): string {
  const rate = 8000;
  const secs = 12; // pełna liczba okresów każdej fali mieści się w 12 s, więc pętla nie trzaska
  const total = rate * secs;
  const data = new Uint8Array(44 + total * 2);
  const v = new DataView(data.buffer);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + total * 2, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, total * 2, true);
  const TAU = Math.PI * 2;
  for (let i = 0; i < total; i++) {
    const t = i / rate;
    // dwa niskie dźwięki o prawie tej samej wysokości (dudnienie) + zgrzyt tercji zmniejszonej
    const low = Math.sin(TAU * 55 * t) + Math.sin(TAU * (55 + 5 / secs) * t) * 0.9;
    const dark = Math.sin(TAU * (82.5 + 1 / secs) * t) * 0.35 * (0.5 + 0.5 * Math.sin(TAU * (2 / secs) * t));
    const whine = Math.sin(TAU * (660 + 1 / secs) * t) * 0.07 * Math.max(0, Math.sin(TAU * (3 / secs) * t));
    const swell = 0.65 + 0.35 * Math.sin(TAU * (1 / secs) * t);
    const s = (low * 0.38 + dark + whine) * swell;
    v.setInt16(44 + i * 2, Math.max(-32767, Math.min(32767, s * 14000)), true);
  }
  let bin = "";
  for (let i = 0; i < data.length; i += 0x8000) bin += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return "data:audio/wav;base64," + btoa(bin);
}

export function demoHaunt(): WorldData {
  const sound: WorldSound = { id: newId(), name: "ambient", url: drone(), volume: 0.7, playing: true, looping: true };
  const ground = baseplate();
  ground.color = "#6e6e6e";
  const spawn = spawnPart(0, 0);
  spawn.color = "#3a3a3a";
  // słupy na horyzoncie - żeby było widać, że świat się kończy
  const posts = [[-70, -60], [80, -40], [-40, 90], [60, 85], [0, -110]].map(([x, z]) =>
    makePart({ name: "Słup", x, y: 12, z, sx: 3, sy: 24, sz: 3, color: "#2a0000" }),
  );
  return {
    parts: [ground, spawn, ...posts],
    scripts: [],
    skyColor: "#b00000",
    gravity: 196.2,
    tools: [],
    pvp: false,
    characters: [],
    animations: [],
    sounds: [sound],
    light: { brightness: 0.55, fog: 320, flashlight: false },
  };
}
