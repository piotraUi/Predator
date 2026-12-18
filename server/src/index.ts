import { settings } from "./settings.ts";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { Server } from "colyseus";
import compression from "compression";
import cors from "cors";
import express from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { WorldData } from "../../shared/types.ts";
import { emptyWorld, sanitizeWorld, welcomeBadge } from "../../shared/world.ts";
import { demoArena } from "../../shared/demos/arena.ts";
import { demoObby } from "../../shared/demos/obby.ts";
import { upgradeAngles, upgradeLudzikCharacters, upgradeLudzikPart2, upgradeOwnMenu } from "../../shared/import/upgrades.ts";
import { demoCity } from "../../shared/demos/city.ts";
import { MINIGAMES } from "../../shared/demos/minigames.ts";
import { demoAvatarCatalog } from "../../shared/demos/avatarCatalog.ts";
import { demoFlightSim } from "../../shared/demos/flightSim.ts";
import { demoColorFloor } from "../../shared/demos/colorFloor.ts";
import { demoPuzzleCastle } from "../../shared/demos/puzzleCastle.ts";
import { demoHospital } from "../../shared/demos/hospital.ts";
import { demoPrisonEscape } from "../../shared/demos/prisonEscape.ts";
import { CATALOG } from "../../shared/catalog.ts";
import { api } from "./api.ts";
import { ugcRouter } from "./ugc.ts";
import { ugcItemsRouter } from "./ugcItems.ts";
import { robloxRouter } from "./roblox.ts";
import { admin } from "./admin.ts";
import { assistantRouter } from "./assistant.ts";
import { initClaude } from "./claudeCode.ts";
import { skillsRouter } from "./skills.ts";
import { mediaRouter } from "./media.ts";
import { social } from "./socialApi.ts";
import { parseGameFile } from "../../shared/gamefile.ts";
import { config } from "./config.ts";
import { sourceHash } from "../../shared/sourceHash.ts";
import { users, worlds } from "./db.ts";
import { StudioRoom } from "./rooms/StudioRoom.ts";
import { StudioWatchRoom } from "./rooms/StudioWatchRoom.ts";
import { WnRoom } from "./rooms/WnRoom.ts";
import { startBackups, updateState } from "./maintenance.ts";
import { appUpdateRouter } from "./appUpdate.ts";
import { downloadsRouter } from "./downloads.ts";
import { filmsRouter } from "./films.ts";
import { demoKino } from "../../shared/demos/kino.ts";
import { demoMukbang } from "../../shared/demos/mukbang.ts";
import { WorldRoom } from "./rooms/WorldRoom.ts";
import { GAME_CREATORS, giveGamesToCreator } from "./creators.ts";
import { initGutoKid } from "./gutokid.ts";
import { initUnknown } from "./unknownBot.ts";
import { initPredatorBot } from "./predatorBot.ts";
import { initBigBattle } from "./bigBattle.ts";
import { setupPredatorAccount } from "./predatorAccount.ts";

const app = express();
// kompresja - gra pobiera się kilka razy szybciej (ważne na telefonach)
app.use(compression());
// aplikacje na telefon / exe łączą się z innego adresu, więc pozwalamy na CORS
app.use(cors());
app.use("/api/admin", admin);
app.use(downloadsRouter());
app.use("/api/ai", assistantRouter);
// paczka skilli dla AI: publiczna, bez logowania (curl | tar)
app.use("/skills", skillsRouter);
app.use("/api/ai", mediaRouter);
// ubrania graczy i konto Roblox (własne limity treści zapytań, więc przed głównym API)
app.use("/api", ugcRouter);
app.use("/api", ugcItemsRouter);
app.use("/api", robloxRouter);
app.use("/api", api);
app.use("/api", social);
app.get("/health", (_req, res) => res.json({ ok: true, name: "Predator" }));
// wersja gry na serwerze - aplikacje porównują ją ze swoją
const SERVER_HASH = sourceHash(config.root);
app.get("/api/version", (_req, res) => {
  // przerwa techniczna włączona w panelu admina (null = brak)
  const message = settings.get("maintenance");
  const maintenance = updateState.restarting ? { message: "", update: true } : message === undefined ? undefined : { message };
  res.json({ name: "Predator", hash: SERVER_HASH, ...(maintenance ? { maintenance } : {}) });
});
// nowa wersja gry dla aplikacji (exe / APK) - pobierana automatycznie
app.use("/app-update", cors(), appUpdateRouter(SERVER_HASH));
// muzyka i dźwięki przykładowych gier (za duże, żeby trzymać je w danych gry)
app.use("/game-assets", express.static(path.join(config.assetsDir, "games"), { maxAge: "7d", fallthrough: false }));
// filmy do Kina wgrane przez admina (data/filmy): lista i pliki z obsługą Range
app.use(filmsRouter());

// gra w przeglądarce - serwujemy zbudowanego klienta
if (fs.existsSync(config.clientDist)) {
  // pliki z hashem w nazwie (assets/) mogą leżeć w pamięci przeglądarki na zawsze,
  // a index.html zawsze sprawdzamy na nowo - inaczej po aktualizacji telefon ładuje starą wersję
  app.use(
    "/assets",
    express.static(path.join(config.clientDist, "assets"), { immutable: true, maxAge: "1y", fallthrough: false }),
  );
  app.use(
    express.static(config.clientDist, {
      setHeaders: (res, file) => {
        if (file.endsWith(".html") || file.endsWith(".webmanifest")) res.setHeader("Cache-Control", "no-cache");
      },
    }),
  );
  app.get(/^(?!\/api|\/matchmake|\/assets).*/, (_req, res) => {
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(path.join(config.clientDist, "index.html"));
  });
} else {
  app.get("/", (_req, res) =>
    res.send("Serwer Predator działa. Zbuduj klienta (npm run build), żeby grać pod tym adresem."),
  );
}

const server = http.createServer(app);
const gameServer = new Server({ greet: false, transport: new WebSocketTransport({ server, maxPayload: 16 * 1024 * 1024 }) });
gameServer.define("world", WorldRoom).filterBy(["worldId", "placeId"]);
// prywatne serwery - osobna nazwa, żeby zwykłe "Graj" nigdy do nich nie trafiło
gameServer.define("private", WorldRoom).filterBy(["worldId", "privateCode", "placeId"]);
// wspólna edycja w Studiu - jeden pokój na grę
gameServer.define("studio", StudioRoom).filterBy(["worldId"]);
// ukryty podgląd Studia dla admina - zawsze nowy, prywatny pokój (dołącza się przez "create")
gameServer.define("studiowatch", StudioWatchRoom);
// gry 2D silnika Waternelo (wieloosobowe): jeden pokój na grę, dopóki są wolne miejsca
gameServer.define("wn", WnRoom).filterBy(["worldId"]);
// pokoje gier 2D zakładane przez graczy (publiczne i prywatne z kodem) - zawsze nowy pokój, dołącza się po id
gameServer.define("wnlobby", WnRoom);
// pokoje gier (multiplayer) zakładane przez graczy z okna "Pokoje" - zawsze nowy pokój, dołącza się po id
gameServer.define("lobby", WorldRoom);

// przykładowe gry - tworzone, jeśli ich jeszcze nie ma
/** gra z pliku .pgame w folderze games/ (np. przeniesiona z GDevelopa) */
const fromFile = (file: string) => () => parseGameFile(fs.readFileSync(path.join(config.gamesDir, file), "utf8")).data;
const demos: [string, string, () => WorldData, string][] = [
  ["Tor przeszkód", "Kolorowy tor nad lawą dla każdego: 6 etapów z punktami kontrolnymi, ruchome i znikające platformy, trampolina, 15 monet i sklep z ulepszeniami. Pobij rekord czasu! 🏃", demoObby, "obby"],
  ["Arena", "Walka w koloseum! Rundy po 3 minuty, serie pokonań, karabin na środkowym wzgórzu i kładki przy murach. Kto wygra rundę? ⚔️", demoArena, "arena"],
  ["Predator City", "Miasto do spotkań: prace, kawiarnia, park, klub disco i domy. Zarabiaj, tańcz i poznawaj ludzi!", demoCity, "city"],
];
if (fs.existsSync(path.join(config.gamesDir, "Ludzik 4.pgame")))
  demos.push([
    "Ludzik 4",
    "Platformówka 2D: zbieraj monety, uważaj na ogień i potwora, wspinaj się po drabinach i graj z psem. Mapa multiplayer dla drużyny!",
    fromFile("Ludzik 4.pgame"),
    "ludzik",
  ]);
/** skrót pliku gry - gdy się zmieni (nowa wersja), gra na koncie Predator jest podmieniana */
const fileHashes = new Map<string, string>();
if (fs.existsSync(path.join(config.gamesDir, "Ludzik 3 & Nero.pgame"))) {
  // nowa wersja pliku (np. poprawiony port) podmienia grę, póki jest na koncie Predator
  fileHashes.set("Ludzik 3 & Nero", crypto.createHash("sha1").update(fs.readFileSync(path.join(config.gamesDir, "Ludzik 3 & Nero.pgame"))).digest("hex"));
  demos.push([
    "Ludzik 3 & Nero",
    "Platformówka 2D w stylu pixel-art: 10 poziomów z trampolinami, beczkami i lodem, lot przez kosmos i dwie walki z Gigantem. Graj jako Ludzik, Nero albo Pies!",
    fromFile("Ludzik 3 & Nero.pgame"),
    "ludzik3",
  ]);
}
for (const m of MINIGAMES) demos.push([m.name, m.description, m.make, m.thumb]);
// gry zbudowane w kodzie (shared/demos): nowa wersja kodu podmienia grę, póki jest na koncie Predator
for (const [name, description, make, thumb] of [
  ["Symulator Latania", "Szkoła pilotów w klockowym świecie! Lekcja krok po kroku: gaz, rozbieg, start, zakręty, obręcze i lądowanie. Potem licencja pilota, wyścig obręczy, 8 gwiazd do znalezienia i lądowanie na wyspie. ✈️", demoFlightSim, "flight"],
  ["Kolorowy Parkiet", "Stań na płytce w kolorze z tablicy, zanim inne znikną! Coraz szybsze rundy, nowe kolory i niespodzianki. Ostatni na parkiecie wygrywa - a kto spadnie, ląduje w galaretce. 🎨", demoColorFloor, "parkiet"],
  ["Zamek Zagadek", "Pokój zagadek dla Ciebie albo całej drużyny: kod z tajemniczych ksiąg, melodia świecących guzików, sala świateł i zagadka strażnika skarbu. Zagadki losują się za każdym razem! 🏰", demoPuzzleCastle, "zamek"],
  ["Szpital Puls", "Zagraj w szpital! Bądź lekarzem, pielęgniarką, ratownikiem, recepcjonistą albo pacjentem. Stawiaj diagnozy, zakładaj gips, operuj, jeździj karetką na sygnale. Zarabiaj, awansuj i kupuj ulepszenia - sam albo z całym serwerem. 🏥", demoHospital, "szpital"],
  ["Ucieczka z Więzienia", "Uciekaj z celi przez szyb wentylacyjny, pralnię pełną strażników i rozdzielnię prądu aż do bramy. Rozwiązuj zagadki, zbieraj cyfry kodu i omijaj reflektory. Zmierz się z rankingiem najszybszych ucieczek! 🔓", demoPrisonEscape, "wiezienie"],
] as [string, string, () => WorldData, string][]) {
  const d = make();
  fileHashes.set(name, crypto.createHash("sha1").update(JSON.stringify([d.parts, d.scripts, d.guis, d.terrain ?? null, d.sounds?.length])).digest("hex"));
  demos.push([name, description, make, thumb]);
}
// przebudowane podstawowe gry (Tor przeszkód, Arena): nowa wersja podmienia starą, póki gra jest na koncie Predator.
// Skrót bez losowych id klocków, skryptów i narzędzi - zmienia się tylko, gdy zmieni się sama gra.
for (const [name, make] of [["Tor przeszkód", demoObby], ["Arena", demoArena]] as const) {
  const d = make();
  const stable = JSON.stringify([d.parts, d.scripts, d.guis, d.tools, d.badges], (k, v) => (k === "id" || k === "toolId" ? undefined : v));
  fileHashes.set(name, crypto.createHash("sha1").update("v2:" + stable).digest("hex"));
}
// Predator City i minigry (Pizzeria, Wyścigi, Chowany, Wieża Piekieł, Hard Obby...): nowa wersja kodu podmienia grę na koncie Predator
for (const [name, make] of [["Predator City", demoCity] as const, ...MINIGAMES.map((m) => [m.name, m.make] as const)]) {
  const d = make();
  const stable = JSON.stringify([d.parts, d.scripts, d.guis, d.tools, d.badges, d.sounds], (k, v) => (k === "id" || k === "toolId" || k === "group" || k === "characterId" || k === "animId" ? undefined : v));
  fileHashes.set(name, crypto.createHash("sha1").update("v3:" + stable).digest("hex"));
}
// Kino: wspólne oglądanie filmów wgranych przez admina (panel → Aplikacje → Filmy); nowa wersja kodu podmienia grę na koncie Predator
{
  const d = demoKino();
  // tools: cola i popcorn z części (picie / jedzenie, zużywalne) - zmiana przedmiotów też podmienia grę
  const stable = JSON.stringify([d.parts, d.scripts, d.guis, d.sounds, d.light, d.tools], (k, v) => (k === "id" || k === "group" ? undefined : v));
  fileHashes.set("Kino", crypto.createHash("sha1").update("kino1:" + stable).digest("hex"));
  demos.push(["Kino", "Kino Predator: kup popcorn, zajmij fotel i oglądaj filmy razem ze znajomymi! Wszyscy widzą i słyszą to samo w tej samej chwili - wybierz film na tablicy albo pilotem, pauza i od nowa dla całej sali. 🍿🎬", demoKino, "kino"]);
}
// Mukbang: restauracja z jedzeniem z Blendera (modele w meshes); nowa wersja kodu albo modeli podmienia grę na koncie Predator
{
  const d = demoMukbang();
  const stable = JSON.stringify([d.parts, d.scripts, d.guis, d.sounds, d.light, d.tools, d.meshes, d.badges], (k, v) => (k === "id" ? undefined : v));
  fileHashes.set("Mukbang", crypto.createHash("sha1").update("mukbang1:" + stable).digest("hex"));
  demos.push(["Mukbang", "Restauracja Mukbang: zamów burgera, ramen, sushi albo tort, odbierz danie z tacki i jedz gryz po gryzie! Studio LIVE z widzami, wyzwania na czas, quiz szefa kuchni i klienci czekający na zamówienia. Smacznego! 🍜🍔", demoMukbang, "mukbang"]);
}
// gry przeniesione z paczki GamesToadd (npm run port-games)
// Kopalnia Iskier: port na silnik 2D Waternelo (npm run kopalnia:wn). Stary plik games/Kopalnia Iskier.pgame zostaje w repo.
for (const [file, thumb, name = file] of [["Tacos World", "tacos"], ["Tunnel Escape", "tunnel"], ["Spelling Bee", "spelling"], ["Apex Showcase", "apex"], ["Spokojnie", "ragebait"], ["Kopalnia Iskier (Waternelo)", "kopalnia", "Kopalnia Iskier"]]) {
  const f = path.join(config.gamesDir, file + ".pgame");
  if (!fs.existsSync(f)) continue;
  const text = fs.readFileSync(f, "utf8");
  fileHashes.set(name, crypto.createHash("sha1").update(text).digest("hex"));
  demos.push([name, parseGameFile(text).description, fromFile(file + ".pgame"), thumb]);
}
// Katalog Avatara: natywna gra 3D z całym katalogiem (przymierzalnia); aktualizuje się, gdy zmieni się katalog
fileHashes.set("Katalog Avatara", crypto.createHash("sha1").update("v2:" + CATALOG.map((i) => i.id).join(",") + JSON.stringify(demoAvatarCatalog().guis)).digest("hex"));
demos.push([
  "Katalog Avatara",
  "Przymierzalnia wszystkich rzeczy ze sklepu: czapki, twarze, koszulki, spodnie, plecy i szyja. Klikaj w katalog, zakładaj na siebie, sprawdzaj w lustrze i losuj stylizacje.",
  demoAvatarCatalog,
  "katalog",
]);
const versionsFile = path.join(config.dataDir, "demo-versions.json");
const versions: Record<string, string> = (() => {
  try {
    return JSON.parse(fs.readFileSync(versionsFile, "utf8"));
  } catch {
    return {};
  }
})();
/** kategorie przykładowych gier */
const DEMO_GENRES: Record<string, string> = {
  "Tor przeszkód": "obby", "Katalog Avatara": "roleplay", Arena: "fight", "Predator City": "roleplay", "Ludzik 4": "platform", "Ludzik 3 & Nero": "platform",
  "Pizzeria Tycoon": "tycoon", "Fabryka Słodyczy Tycoon": "tycoon", Chowany: "minigames", "Wyścigi": "race", "Wieża Piekieł": "obby", "Hard Obby": "obby",
  "Tacos World": "adventure", "Tunnel Escape": "horror", "Spelling Bee": "puzzle",
  "Symulator Latania": "adventure", "Kolorowy Parkiet": "minigames", "Zamek Zagadek": "puzzle",
  "Szpital Puls": "roleplay", "Ucieczka z Więzienia": "puzzle", Kino: "hangout", Mukbang: "hangout", "Kopalnia Iskier": "adventure",
};
// konto Predator: zawsze jest, ma swój wygląd, wszystkie przedmioty i jest adminem
const owner = setupPredatorAccount();
for (const [name, description, make, thumb] of demos) {
  // gra z przypisanym twórcą może już być na jego koncie
  const creator = GAME_CREATORS[name] ? users.byName(GAME_CREATORS[name]) : undefined;
  let id = worlds.byOwner(owner.id).find((w) => w.name === name)?.id ?? (creator && worlds.byOwner(creator.id).find((w) => w.name === name)?.id);
  if (!id) {
    const made = make();
    // odznaka za wejście + odznaki samej gry (np. za pokonanie bossa)
    const data = { ...made, badges: [welcomeBadge(), ...(made.badges ?? [])] };
    id = worlds.create(owner.id, name, data, 30).id;
    worlds.update(id, { name, description, maxPlayers: 30, published: true, data });
    console.log(`Utworzono przykładową grę '${name}'`);
  }
  // Ludzik 4 zapisany starszą wersją serwera: wybór postaci na mapie multiplayer
  if (name === "Ludzik 4") {
    const r = worlds.byId(id);
    const fresh = make();
    let cur = r ? (JSON.parse(r.data) as WorldData) : null;
    const chars = cur && upgradeLudzikCharacters(cur, fresh);
    if (chars) (cur = chars), console.log("Ludzik 4: dodano wybór postaci na mapie multiplayer");
    const angles = cur && upgradeAngles(cur, fresh);
    if (angles) (cur = angles), console.log("Ludzik 4: latarnie w Level 1 Cz2 stoją pionowo");
    const part2 = cur && upgradeLudzikPart2(cur, fresh);
    if (part2) (cur = part2), console.log("Ludzik 4: nowa część 2 (sprężyna, kolce, beczka, monety)");
    if (cur && (chars || angles || part2)) worlds.setData(id, sanitizeWorld(cur));
  }
  // gry z GDevelopa zapisane starszą wersją: oryginalne menu (sceny UI), wybór postaci i pokoje multiplayer
  if (name === "Ludzik 4" || name === "Ludzik 3 & Nero") {
    const r = worlds.byId(id);
    const menu = r && upgradeOwnMenu(JSON.parse(r.data) as WorldData, make());
    if (menu) {
      worlds.setData(id, sanitizeWorld(menu));
      console.log(`${name}: oryginalne menu z GDevelopa (wybór postaci, poziomów, pokoje)`);
    }
  }
  // nowa wersja gry z pliku (np. straszniejszy Tunnel Escape) - podmieniamy, póki gra jest na koncie Predator
  const hash = fileHashes.get(name);
  if (hash && versions[name] !== hash) {
    const r = worlds.byId(id);
    if (r && r.owner_id === owner.id) {
      const fresh = make();
      // odznaka za wejście zostaje, nawet gdy gra ma własne (np. za pokonanie bossa)
      const own = fresh.badges ?? [];
      const badges = own.some((b) => b.trigger === "join") ? own : [welcomeBadge(), ...own];
      worlds.setData(id, sanitizeWorld({ ...fresh, badges }));
      console.log(`Zaktualizowano grę '${name}' do nowej wersji`);
    }
    versions[name] = hash;
    fs.writeFileSync(versionsFile, JSON.stringify(versions, null, 2));
  }
  // starsze zapisy przykładowych gier dostają odznakę za wejście (raz - potem decyduje twórca)
  const row = worlds.byId(id);
  if (row) {
    const raw = JSON.parse(row.data) as WorldData;
    if (raw.badges === undefined) worlds.setData(id, { ...raw, badges: [welcomeBadge()] });
  }
  // kategoria przykładowej gry (raz - potem decyduje twórca)
  const genre = DEMO_GENRES[name];
  const cur = worlds.byId(id);
  if (genre && cur && !cur.genre) {
    const raw = JSON.parse(cur.data) as WorldData;
    if (!raw.genre) worlds.setData(id, { ...raw, genre });
  }
  // gotowa miniaturka do menu (dopóki twórca nie zapisze własnej ze Studia)
  const file = path.join(config.assetsDir, "thumbs", thumb + ".jpg");
  if (id && !worlds.thumbnail(id) && fs.existsSync(file))
    worlds.setThumbnail(id, "data:image/jpeg;base64," + fs.readFileSync(file).toString("base64"));
  if (creator) giveGamesToCreator(creator);
}

await gameServer.listen(config.port, config.host);
initClaude();
initGutoKid();
initUnknown();
// bot Predator (domyślnie wyłączony - włącza się w panelu admina)
initPredatorBot();
initBigBattle();
// codzienne kopie zapasowe bazy (data/backups)
startBackups();

const addrs = Object.values(os.networkInterfaces())
  .flat()
  .filter((a) => a && a.family === "IPv4" && !a.internal)
  .map((a) => a!.address);
console.log(`\n  🎮 Serwer Predator działa!`);
console.log(`     Na tym komputerze:  http://localhost:${config.port}`);
for (const a of addrs) console.log(`     W sieci lokalnej:   http://${a}:${config.port}`);
console.log(`     Dane zapisywane w:  ${config.dataDir}\n`);
