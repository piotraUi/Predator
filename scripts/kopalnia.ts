// Zapisuje grę "Kopalnia Iskier" (shared/demos/kopalnia.ts) jako games/Kopalnia Iskier.pgame.
// Uruchom: npm run kopalnia  (serwer wczytuje ten plik jako przykładową grę, Studio 2D otwiera go przez "Otwórz plik .pgame")
import fs from "node:fs";
import path from "node:path";
import { demoKopalnia, KOPALNIA_DESCRIPTION, KOPALNIA_NAME } from "../shared/demos/kopalnia.ts";
import { makeGameFile } from "../shared/gamefile.ts";

const out = path.join(import.meta.dirname, "..", "games", KOPALNIA_NAME + ".pgame");
fs.writeFileSync(out, makeGameFile({ name: KOPALNIA_NAME, description: KOPALNIA_DESCRIPTION, maxPlayers: 20 }, demoKopalnia()));
console.log("Zapisano " + path.relative(process.cwd(), out));
