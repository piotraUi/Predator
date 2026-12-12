// Ukryta gra bota ???: ciemny świat, zdjęcie na każdej ścianie każdego klocka i niski ambient.
// Nie ma jej na liście gier - serwer przenosi tam gracza sam (patrz server/src/unknownBot.ts).
import type { Part, WorldData, WorldSound } from "../types.ts";
import { makePart, newId, spawnPart } from "../world.ts";
import { drone } from "./hauntWorld.ts";
import { SCARY_TEXTURE } from "./scaryTexture.ts";

/** nazwa ukrytej gry */
export const SCARY_NAME = "???";

export function demoScary(): WorldData {
  const tex = (p: Partial<Part>) => makePart({ color: "#ffffff", texture: "img:scary", ...p });
  const ground = tex({ name: "Podłoże", x: 0, y: -0.5, z: 0, sx: 512, sy: 1, sz: 512 });
  const spawn = spawnPart(0, 0);
  spawn.texture = "img:scary";
  spawn.color = "#ffffff";
  // ściany i słupy dookoła - każdy klocek ma zdjęcie na wszystkich stronach
  const walls = [
    tex({ name: "Ściana", x: 0, y: 15, z: -120, sx: 240, sy: 30, sz: 3 }),
    tex({ name: "Ściana", x: 0, y: 15, z: 120, sx: 240, sy: 30, sz: 3 }),
    tex({ name: "Ściana", x: -120, y: 15, z: 0, sx: 3, sy: 30, sz: 240 }),
    tex({ name: "Ściana", x: 120, y: 15, z: 0, sx: 3, sy: 30, sz: 240 }),
  ];
  const pillars = [[-40, -30], [45, -25], [-30, 50], [55, 45], [0, -70], [-75, 10], [80, 5]].map(([x, z]) => tex({ name: "Słup", x, y: 10, z, sx: 8, sy: 20, sz: 8 }));
  const sound: WorldSound = { id: newId(), name: "ambient", url: drone(), volume: 0.8, playing: true, looping: true, speed: 0.8 };
  return {
    parts: [ground, spawn, ...walls, ...pillars],
    scripts: [],
    skyColor: "#030303",
    gravity: 196.2,
    tools: [],
    pvp: false,
    characters: [],
    animations: [],
    sounds: [sound],
    textures: { scary: SCARY_TEXTURE },
    light: { brightness: 0.35, fog: 140, flashlight: false },
  };
}
