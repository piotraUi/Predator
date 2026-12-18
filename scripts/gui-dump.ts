// Zapisuje GUI wszystkich gier wbudowanych (kod w shared/demos + pliki games/*.pgame) jako JSON - tak, jak trzyma je serwer
// (po sanitizeWorld). Służy do podglądu w przeglądarce (client/gui-preview.html) i do przeglądu zmian.
// Uruchom: npx tsx scripts/gui-dump.ts <folder-wyjściowy> [id gry...]
import fs from "node:fs";
import path from "node:path";
import { parseGameFile } from "../shared/gamefile.ts";
import { sanitizeWorld } from "../shared/world.ts";
import type { WorldData } from "../shared/world.ts";
import { demoArena } from "../shared/demos/arena.ts";
import { demoObby } from "../shared/demos/obby.ts";
import { demoCity } from "../shared/demos/city.ts";
import { demoAvatarCatalog } from "../shared/demos/avatarCatalog.ts";
import { demoFlightSim } from "../shared/demos/flightSim.ts";
import { demoColorFloor } from "../shared/demos/colorFloor.ts";
import { demoPuzzleCastle } from "../shared/demos/puzzleCastle.ts";
import { demoHospital } from "../shared/demos/hospital.ts";
import { demoPrisonEscape } from "../shared/demos/prisonEscape.ts";
import { demoKino } from "../shared/demos/kino.ts";
import { demoMukbang } from "../shared/demos/mukbang.ts";
import { demoKopalnia } from "../shared/demos/kopalnia.ts";
import { MINIGAMES } from "../shared/demos/minigames.ts";

const slug = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ł/g, "l").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const CODE_GAMES: [string, () => WorldData][] = [
  ["Tor przeszkód", demoObby], ["Arena", demoArena], ["Predator City", demoCity], ["Katalog Avatara", demoAvatarCatalog], ["Symulator Latania", demoFlightSim],
  ["Kolorowy Parkiet", demoColorFloor], ["Zamek Zagadek", demoPuzzleCastle], ["Szpital Puls", demoHospital], ["Ucieczka z Więzienia", demoPrisonEscape],
  ["Kino", demoKino], ["Mukbang", demoMukbang], ["Kopalnia Iskier", demoKopalnia], ...MINIGAMES.map((m): [string, () => WorldData] => [m.name, m.make]),
];

const out = path.resolve(process.argv[2] ?? "gui-dump");
const only = process.argv.slice(3);
fs.mkdirSync(out, { recursive: true });
const games = [...CODE_GAMES];
const gdir = path.join(import.meta.dirname, "..", "games");
for (const f of fs.readdirSync(gdir).filter((x) => x.endsWith(".pgame"))) {
  const name = f.replace(/\.pgame$/, "");
  if (!games.some(([n]) => n === name)) games.push([name, () => parseGameFile(fs.readFileSync(path.join(gdir, f), "utf8")).data]);
}
for (const [name, make] of games) {
  if (only.length && !only.includes(slug(name))) continue;
  const w = sanitizeWorld(make());
  const guis = w.guis ?? [];
  fs.writeFileSync(path.join(out, slug(name) + ".json"), JSON.stringify({ name, guis }));
  console.log(slug(name).padEnd(24), String(guis.length).padStart(2), "GUI:", guis.map((g) => `${g.name}${g.open ? "*" : ""}${g.modal ? "M" : ""}${g.world ? "W" : ""}(${g.tree?.length ?? 0})`).join(" "));
}
