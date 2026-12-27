// Cała platforma od strony API: prawdziwy serwer na pustej, tymczasowej bazie i zapytania jak z gry.
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "colyseus.js";
import { CATALOG } from "../../shared/catalog.ts";
import { NET_SCRIPT, testPack } from "./wnTestUtil.ts";
import { wnEngineDir } from "./wnServer.ts";
import { GROUP_COLORS, GROUP_ICONS, REPORT_REASONS } from "../../shared/types.ts";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "predator-api-"));
let server: ChildProcess;
let base = "";
let output = "";

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = net.createServer().listen(0, "127.0.0.1", () => {
      const port = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(port));
    });
  });

before(async () => {
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, PORT: String(port), HOST: "127.0.0.1", DATA_DIR: dataDir, GROQ_API_KEY: "", WN_VERSION_GAP_MS: "0" };
  server = spawn(process.execPath, ["--import", "tsx", path.join(import.meta.dirname, "index.ts")], { cwd: path.join(import.meta.dirname, ".."), env });
  server.stdout!.on("data", (d) => (output += d));
  server.stderr!.on("data", (d) => (output += d));
  for (let i = 0; i < 300; i++) {
    if ((await fetch(base + "/health").catch(() => null))?.ok) return;
    if (server.exitCode !== null) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("Serwer nie wystartował:\n" + output);
});

after(async () => {
  if (server.exitCode === null) {
    const gone = new Promise((r) => server.once("exit", r));
    server.kill();
    await gone;
  }
  fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Res = { status: number; body: any };
async function call(method: string, url: string, token?: string, body?: unknown): Promise<Res> {
  const r = await fetch(base + url, {
    method,
    headers: { ...(token ? { authorization: "Bearer " + token } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  const text = await r.text();
  let parsed: unknown = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    /* nie JSON */
  }
  return { status: r.status, body: parsed };
}
async function ok(method: string, url: string, token?: string, body?: unknown) {
  const r = await call(method, url, token, body);
  assert.equal(r.status, 200, `${method} ${url} -> ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`);
  return r.body;
}
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Player {
  token: string;
  id: number;
  name: string;
}
async function register(name: string): Promise<Player> {
  const r = await ok("POST", "/api/register", undefined, { username: name, password: "tajne123" });
  return { token: r.token, id: r.user.id, name };
}

let boss: Player; // konto główne
let ala: Player;
let bob: Player;
let eve: Player; // obca osoba
const players = async () => {
  boss ??= await register("piotrek53_3");
  ala ??= await register("Ala_test");
  bob ??= await register("Bob_test");
  eve ??= await register("Eve_test");
};

test("strona, wersja i pliki publiczne", async () => {
  assert.equal((await ok("GET", "/health")).ok, true);
  assert.ok((await ok("GET", "/api/version")).hash);
  assert.equal((await ok("GET", "/api/catalog")).length, CATALOG.length);
  await ok("GET", "/api/app-info");
  const pack = await ok("GET", "/skills/pack.json");
  assert.ok(pack.files.every((f: { content: string }) => !f.content.includes("\r")), "paczka skilli bez CRLF");
  assert.equal((await call("GET", "/game-assets/nie-ma.mp3")).status, 404);
});

test("konta: rejestracja, logowanie, wylogowanie", async () => {
  await players();
  assert.equal((await call("POST", "/api/register", undefined, { username: "ala_TEST", password: "tajne123" })).status, 409);
  assert.equal((await call("POST", "/api/register", undefined, { username: "x", password: "tajne123" })).status, 400);
  assert.equal((await call("POST", "/api/register", undefined, { username: "Krotkie", password: "1" })).status, 400);
  assert.equal((await call("POST", "/api/login", undefined, { username: "Ala_test", password: "zle" })).status, 401);
  const again = await ok("POST", "/api/login", undefined, { username: "ala_test", password: "tajne123" });
  await ok("POST", "/api/logout", again.token);
  assert.equal((await call("GET", "/api/me", again.token)).status, 401);
  assert.equal((await ok("GET", "/api/me", ala.token)).user.username, "Ala_test");
  assert.equal((await call("GET", "/api/me")).status, 401);
});

test("awatar, sklep i zapisane skiny", async () => {
  await players();
  const paid = CATALOG.find((i) => i.type === "hat" && i.price > 0 && !i.offsale && !i.limited)!;
  assert.equal((await call("PUT", "/api/avatar", ala.token, { hat: paid.id })).status, 403);
  assert.equal((await call("PUT", "/api/avatar", ala.token, { hat: "nie-ma" })).status, 400);
  assert.equal((await call("POST", "/api/buy", ala.token, { itemId: "nie-ma" })).status, 404);
  await ok("POST", `/api/admin/users/${ala.id}/coins`, boss.token, { amount: 100_000 });
  await ok("POST", "/api/buy", ala.token, { itemId: paid.id });
  assert.equal((await call("POST", "/api/buy", ala.token, { itemId: paid.id })).status, 400);
  const worn = await ok("PUT", "/api/avatar", ala.token, { hat: paid.id, head: "#112233", torso: "czerwony" });
  assert.equal(worn.user.avatar.hat, paid.id);
  assert.equal(worn.user.avatar.head, "#112233");
  const face = CATALOG.find((i) => i.type === "face" && i.animated && i.price === 0)!;
  assert.equal((await ok("PUT", "/api/avatar", ala.token, { face: face.id })).user.avatar.face, face.id);
  const skins = await ok("POST", "/api/skins", ala.token, { name: "Mój" });
  await ok("PUT", "/api/avatar", ala.token, { hat: "none" });
  assert.equal((await ok("POST", `/api/skins/${skins[0].id}/wear`, ala.token)).user.avatar.hat, paid.id);
  assert.equal((await call("POST", `/api/skins/${skins[0].id}/wear`, bob.token)).status, 404);
  await ok("DELETE", `/api/skins/${skins[0].id}`, bob.token);
  assert.equal((await ok("GET", "/api/skins", ala.token)).length, 1, "obcy nie usunie mojego skina");
  await ok("DELETE", `/api/skins/${skins[0].id}`, ala.token);
});

test("gry: tworzenie, zapis, publikacja, głosy, uprawnienia", async () => {
  await players();
  const list = await ok("GET", "/api/worlds?sort=popular", ala.token);
  assert.ok(list.some((w: { name: string }) => w.name === "Hard Obby"), "gry przykładowe utworzone");
  for (const w of list) {
    const info = await ok("GET", `/api/worlds/${w.id}/info`, ala.token);
    assert.equal(info.id, w.id);
  }
  for (const mode of [undefined, "2d", "2dtop", "blocks", "html"]) {
    const w = await ok("POST", "/api/worlds", ala.token, { name: "Gra " + mode, mode });
    const full = await ok("GET", `/api/worlds/${w.id}`, ala.token);
    await ok("PUT", `/api/worlds/${w.id}`, ala.token, { data: full.data });
  }
  const mine = await ok("GET", "/api/worlds/mine", ala.token);
  const game = mine[0];
  assert.equal((await call("GET", `/api/worlds/${game.id}`, eve.token)).status, 403);
  assert.equal((await call("PUT", `/api/worlds/${game.id}`, eve.token, { name: "ukradzione" })).status, 403);
  assert.equal((await call("DELETE", `/api/worlds/${game.id}`, eve.token)).status, 403);
  assert.equal((await call("GET", `/api/worlds/${game.id}/info`, eve.token)).status, 404);
  assert.equal((await call("POST", `/api/worlds/${game.id}/vote`, eve.token, { value: 1 })).status, 404);
  const thumb = "data:image/png;base64,iVBORw0KGgo=";
  await ok("PUT", `/api/worlds/${game.id}`, ala.token, { published: true, name: "Publiczna", maxPlayers: 9999, thumbnail: thumb });
  assert.equal((await call("GET", `/api/worlds/${game.id}/thumbnail`)).status, 200);
  assert.equal((await ok("POST", `/api/worlds/${game.id}/vote`, eve.token, { value: 5 })).likes, 1);
  assert.equal((await ok("POST", `/api/worlds/${game.id}/favorite`, eve.token)).favorite, true);
  assert.equal((await ok("GET", `/api/worlds/${game.id}/favorite`, eve.token)).favorites, 1);
  assert.ok((await ok("GET", "/api/worlds?q=Publiczn", eve.token)).length);
  await ok("GET", `/api/worlds/${game.id}/rooms`, eve.token);
  assert.equal((await call("GET", `/api/worlds/${game.id}/rooms?code=ZZZZ`, eve.token)).status, 404);
  assert.equal((await ok("GET", `/api/worlds/${game.id}/pick`, eve.token)).roomId, null);

  // prywatne serwery
  const srv = await ok("POST", `/api/worlds/${game.id}/servers`, eve.token, { name: "u mnie" });
  assert.match(srv.code, /^[A-Z2-9]{6}$/);
  assert.equal((await ok("GET", `/api/servers/code/${srv.code.toLowerCase()}`, bob.token)).server.id, srv.id);
  assert.equal((await call("DELETE", `/api/servers/${srv.id}`, bob.token)).status, 404);
  assert.notEqual((await ok("POST", `/api/servers/${srv.id}/code`, eve.token)).code, srv.code);
  await ok("GET", `/api/worlds/${game.id}/servers`, eve.token);
  await ok("DELETE", `/api/servers/${srv.id}`, eve.token);

  // gra HTML
  const html = mine.find((w: { name: string }) => w.name === "Gra html");
  assert.ok((await ok("GET", `/api/worlds/${html.id}/html`, ala.token)).html);
  await ok("POST", `/api/worlds/${html.id}/visit`, ala.token);
  if (html.id !== game.id) assert.equal((await call("GET", `/api/worlds/${html.id}/html`, eve.token)).status, 404);
});

/** minimalna paczka gry Waternelo (format engine2d/): project.json + scena + skrypt */
function wnPack(files: Record<string, string | Buffer> = {}) {
  const base: Record<string, string | Buffer> = {
    "project.json": JSON.stringify({ name: "Test Waternelo", width: 320, height: 180, mainScene: "scenes/main.scene.json" }),
    "scenes/main.scene.json": JSON.stringify({ entities: [{ name: "Napis", text: { value: "Witaj w grze" } }] }),
    "scripts/a.wl": 'print("cześć")\n',
  };
  const all = { ...base, ...files };
  return JSON.stringify({ format: "waternelo-pack", version: 1, files: Object.fromEntries(Object.entries(all).map(([k, v]) => [k, Buffer.from(v).toString("base64")])) });
}

test("gry Waternelo (wn): tworzenie, zapis paczki, walidacja, publikacja, odtwarzanie", async () => {
  await players();
  const w = await ok("POST", "/api/worlds", ala.token, { name: "Gra wn", mode: "wn" });
  assert.equal(w.kind, "wn");
  const full = await ok("GET", `/api/worlds/${w.id}`, ala.token);
  assert.equal(full.data.mode, "wn");
  assert.equal(full.data.wn.pack, "");
  // nie ma czego publikować
  assert.equal((await call("PUT", `/api/worlds/${w.id}`, ala.token, { published: true })).status, 400);
  // złe paczki
  const put = (pack: string) => call("PUT", `/api/worlds/${w.id}`, ala.token, { data: { ...full.data, wn: { pack } } });
  assert.equal((await put("to nie json")).status, 400);
  assert.equal((await put(JSON.stringify({ format: "inny", files: {} }))).status, 400);
  assert.equal((await put(wnPack({ "../poza.json": "{}" }))).status, 400, "ścieżka z .. odrzucona");
  assert.equal((await put(wnPack({ "scripts/zly.exe": "MZ" }))).status, 400, "niedozwolone rozszerzenie");
  assert.equal((await put(wnPack({ "assets/falsz.png": "to nie png" }))).status, 400, "plik .png, który nie jest PNG");
  assert.equal((await put(wnPack({ "scenes/uszkodzona.scene.json": "{" }))).status, 400, "uszkodzony JSON");
  const noProject = JSON.parse(wnPack());
  delete noProject.files["project.json"];
  assert.equal((await put(JSON.stringify(noProject))).status, 400, "brak project.json");
  // dobra paczka
  const good = wnPack();
  const saved = await ok("PUT", `/api/worlds/${w.id}`, ala.token, { data: { ...full.data, wn: { pack: good } } });
  assert.equal(saved.kind, "wn");
  assert.equal((await ok("GET", `/api/worlds/${w.id}`, ala.token)).data.wn.pack, good);
  // klient nie może zmienić rodzaju gry na 3D z paczką w środku
  const sneaky = await ok("PUT", `/api/worlds/${w.id}`, ala.token, { data: { ...full.data, mode: "3d", wn: { pack: good } } });
  assert.notEqual(sneaky.kind, "wn");
  await ok("PUT", `/api/worlds/${w.id}`, ala.token, { data: { ...full.data, mode: "wn", wn: { pack: good } } });
  // odtwarzanie: niepublikowana tylko dla twórcy
  assert.equal((await ok("GET", `/api/worlds/${w.id}/wn`, ala.token)).pack, good);
  assert.equal((await call("GET", `/api/worlds/${w.id}/wn`, eve.token)).status, 404);
  assert.equal((await call("PUT", `/api/worlds/${w.id}`, eve.token, { data: { ...full.data, wn: { pack: good } } })).status, 403);
  await ok("PUT", `/api/worlds/${w.id}`, ala.token, { published: true });
  const played = await ok("GET", `/api/worlds/${w.id}/wn`, eve.token);
  assert.equal(played.pack, good);
  assert.equal(played.name, "Gra wn");
  await ok("POST", `/api/worlds/${w.id}/visit`, eve.token);
  assert.ok((await ok("GET", "/api/worlds?q=Gra wn", eve.token)).some((x: { id: number; kind?: string }) => x.id === w.id && x.kind === "wn"));
  // zwykła gra nie jest grą Waternelo
  const normal = (await ok("GET", "/api/worlds/mine", ala.token)).find((x: { kind?: string }) => !x.kind);
  assert.equal((await call("GET", `/api/worlds/${normal.id}/wn`, ala.token)).status, 404);
  // serwer gry Predatora odmawia wejścia do gry Waternelo
  const client = new Client(base.replace("http", "ws"));
  await assert.rejects(client.joinOrCreate("world", { worldId: w.id, token: eve.token }));
});

test("gry Waternelo: historia wersji - kopie przy zapisie, własne wersje, przywracanie, limit i uprawnienia", async () => {
  await players();
  const w = await ok("POST", "/api/worlds", ala.token, { name: "Gra z historią", mode: "wn" });
  const full = await ok("GET", `/api/worlds/${w.id}`, ala.token);
  const save = (pack: string, token = ala.token) => call("PUT", `/api/worlds/${w.id}`, token, { data: { ...full.data, wn: { pack } } });
  const versions = async (token = ala.token) => (await ok("GET", `/api/worlds/${w.id}/wn/versions`, token)).versions as { id: number; label: string; kind: string; files: number; bytes: number }[];
  assert.deepEqual(await versions(), []);
  const pack = (n: number) => wnPack({ "scripts/a.wl": `// wersja ${n}\n` });
  assert.equal((await save(pack(1))).status, 200);
  assert.deepEqual(await versions(), [], "pierwszy zapis nie ma czego archiwizować");
  assert.equal((await save(pack(2))).status, 200);
  let list = await versions();
  assert.equal(list.length, 1, "stan sprzed zapisu trafia do historii");
  assert.equal(list[0].kind, "auto");
  assert.ok(list[0].files >= 2 && list[0].bytes > 0);
  assert.equal((await save(pack(2))).status, 200);
  assert.equal((await versions()).length, 1, "identyczny zapis nie dubluje wersji");
  // własna, nazwana wersja bieżącego stanu
  list = (await ok("POST", `/api/worlds/${w.id}/wn/versions`, ala.token, { label: "Przed bossem" })).versions;
  assert.equal(list[0].label, "Przed bossem");
  assert.equal(list[0].kind, "manual");
  // przywracanie: wersja 1 wraca, a stan wersji 2 zostaje w historii
  const first = list.find((v) => v.kind === "auto")!;
  const restored = await ok("POST", `/api/worlds/${w.id}/wn/versions/${first.id}/restore`, ala.token);
  assert.equal(restored.pack, pack(1));
  assert.equal((await ok("GET", `/api/worlds/${w.id}`, ala.token)).data.wn.pack, pack(1));
  assert.ok(restored.versions.some((v: { kind: string }) => v.kind === "restore" || v.kind === "manual"), "obecny stan jest zachowany");
  const backToTwo = (await versions()).find((v) => v.label === "Przed bossem")!;
  assert.equal((await ok("POST", `/api/worlds/${w.id}/wn/versions/${backToTwo.id}/restore`, ala.token)).pack, pack(2));
  // uprawnienia: obca osoba nic nie widzi i nie przywraca, nieistniejąca wersja to 404
  assert.equal((await call("GET", `/api/worlds/${w.id}/wn/versions`, eve.token)).status, 403);
  assert.equal((await call("POST", `/api/worlds/${w.id}/wn/versions/${first.id}/restore`, eve.token)).status, 403);
  assert.equal((await call("POST", `/api/worlds/${w.id}/wn/versions/99999/restore`, ala.token)).status, 404);
  // limit: serwer trzyma tylko kilka ostatnich wersji
  for (let i = 10; i < 40; i++) assert.equal((await save(pack(i))).status, 200);
  const many = await versions();
  assert.ok(many.length <= 15 && many.length >= 10, "historia jest ograniczona (jest " + many.length + ")");
  // zwykła gra nie ma historii wersji Waternelo
  const normal = (await ok("GET", "/api/worlds/mine", ala.token)).find((x: { kind?: string }) => !x.kind);
  assert.equal((await call("GET", `/api/worlds/${normal.id}/wn/versions`, ala.token)).status, 400);
});

test("gry Waternelo w sieci: dwóch graczy, stan, wiadomości, ekonomia tylko z serwera, limity", { skip: wnEngineDir() === null && "silnik 2D nie jest zbudowany (npm run build:engine2d)" }, async () => {
  await players();
  const w = await ok("POST", "/api/worlds", ala.token, { name: "Sieciowa 2D", mode: "wn" });
  const full = await ok("GET", `/api/worlds/${w.id}`, ala.token);
  const pack = testPack(NET_SCRIPT, {}, { badges: [{ id: "pierwsza", name: "Pierwsza moneta", description: "Zdobądź monetę", icon: "🪙", reward: 7 }] });
  await ok("PUT", `/api/worlds/${w.id}`, ala.token, { data: { ...full.data, wn: { pack } }, published: true });
  assert.equal((await ok("GET", `/api/worlds/${w.id}/info`, eve.token)).badges[0].name, "Pierwsza moneta", "odznaka z project.json jest na stronie gry");
  assert.equal((await ok("GET", `/api/worlds/${w.id}/wn`, eve.token)).net.enabled, true);

  const client = new Client(base.replace("http", "ws"));
  const join = async (p: Player) => {
    const room = await client.joinOrCreate("wn", { worldId: w.id, token: p.token });
    const got: { hello?: any; msgs: { name: string; data: any }[]; states: any[]; coins: any[]; badges: any[]; chats: any[]; joins: any[]; leaves: any[] } = { msgs: [], states: [], coins: [], badges: [], chats: [], joins: [], leaves: [] };
    room.onMessage("hello", (m) => (got.hello = m));
    room.onMessage("msg", (m) => got.msgs.push(m));
    room.onMessage("state", (m) => got.states.push(m));
    room.onMessage("coins", (m) => got.coins.push(m));
    room.onMessage("badge", (m) => got.badges.push(m));
    room.onMessage("chat", (m) => got.chats.push(m));
    room.onMessage("join", (m) => got.joins.push(m));
    room.onMessage("leave", (m) => got.leaves.push(m));
    return { room, got };
  };
  const coinsOf = async (p: Player) => (await ok("GET", "/api/me", p.token)).user.coins as number;

  const a = await join(ala);
  await pause(400);
  const e = await join(eve);
  await pause(600);
  assert.equal(e.room.roomId, a.room.roomId, "obaj gracze trafiają do tego samego pokoju");
  assert.equal(a.got.hello.me.name, ala.name);
  assert.deepEqual(e.got.hello.players.map((p: { name: string }) => p.name), [ala.name], "drugi gracz widzi pierwszego");
  assert.equal(a.got.joins.length, 1, "pierwszy widzi dołączenie drugiego");
  assert.deepEqual(e.got.msgs.find((m) => m.name === "witaj")?.data, { n: 1 }, "skrypt serwera wita gracza po on_player_join");

  // stan publiczny: eve widzi ruch Ali, a Ala nie dostaje własnego stanu; śmieci są czyszczone
  a.room.send("state", { x: 12.5, y: 40, anim: "run", obj: { zle: 1 }, big: "x".repeat(500) });
  await pause(400);
  const st = e.got.states.find((s) => s.id === a.got.hello.me.id);
  assert.ok(st, "eve dostała stan Ali");
  assert.equal(st.state.x, 12.5);
  assert.equal(st.state.anim, "run");
  assert.equal(st.state.obj, undefined, "obiekty zagnieżdżone są odrzucane");
  assert.equal(st.state.big.length, 64, "napisy są skracane");
  assert.equal(a.got.states.length, 0, "nadawca nie dostaje własnego stanu");

  // uczciwa nagroda: monety przyznaje skrypt serwera
  const before = await coinsOf(eve);
  e.room.send("msg", { name: "moneta", data: { ile: 2 } });
  await pause(500);
  assert.equal((await coinsOf(eve)) - before, 2);
  assert.equal(e.got.coins.at(-1).added, 2);
  // oszustwa: za duża nagroda wołana ze skryptu, zmyślone polecenia platformy i wiadomości udające serwer
  e.room.send("msg", { name: "oszust", data: null });
  e.room.send("msg", { name: "moneta", data: { ile: 999 } });
  e.room.send("coins", { id: 1, amount: 999999 });
  e.room.send("give_coins", { amount: 999999 });
  e.room.send("msg", { name: "x".repeat(60), data: 1 });
  e.room.send("msg", { name: "moneta", data: { ile: "x".repeat(5000) } });
  await pause(500);
  assert.equal((await coinsOf(eve)) - before, 2, "żadna próba oszustwa nie dała monet");
  assert.equal(e.room.connection.isOpen, true, "serwer nie wyrzuca ani nie wywraca się od śmieci");

  // odznaka: raz, z nagrodą w monetach; niezadeklarowana odznaka nic nie daje
  const b0 = await coinsOf(eve);
  e.room.send("msg", { name: "odznaka", data: null });
  await pause(400);
  e.room.send("msg", { name: "odznaka", data: null });
  await pause(400);
  assert.equal(e.got.badges.length, 1, "odznaka tylko raz");
  assert.equal(e.got.badges[0].name, "Pierwsza moneta");
  assert.equal((await coinsOf(eve)) - b0, 7);
  assert.ok((await ok("GET", `/api/worlds/${w.id}/info`, eve.token)).badges[0].mine);

  // dzienny limit monet w jednej grze: 150, bez względu na liczbę zdarzeń
  for (let i = 0; i < 80; i++) {
    e.room.send("msg", { name: "moneta", data: { ile: 3 } });
    if (i % 20 === 19) await pause(1200); // limit wiadomości na sekundę nie powinien być przeszkodą dla uczciwej gry
  }
  await pause(1500);
  const total = (await coinsOf(eve)) - before;
  assert.ok(total <= 150, `limit dzienny na grę: zarobiono ${total}`);
  assert.ok(total >= 100, `uczciwa gra zarabia do limitu: ${total}`);
  assert.ok(e.got.coins.some((c) => c.capped), "gracz dostaje informację o limicie");

  // wyniki
  const board = await ok("GET", `/api/worlds/${w.id}/scores?board=monety`, eve.token);
  assert.equal(board.top[0].name, eve.name);
  assert.ok(board.top[0].score >= 2);

  // czat: filtr i wyciszenie
  a.room.send("chat", "Cześć wszystkim");
  await pause(400);
  assert.ok(e.got.chats.some((c) => c.from === ala.name && c.text === "Cześć wszystkim"));

  // wyjście: dane gracza zostają (kolejne wejście = n 2), pozostali dostają "leave"
  e.room.leave();
  await pause(800);
  assert.equal(a.got.leaves.length, 1);
  const e2 = await join(eve);
  await pause(600);
  assert.deepEqual(e2.got.msgs.find((m) => m.name === "witaj")?.data, { n: 2 }, "zapisane dane gracza wróciły po ponownym wejściu");

  // gra bez trybu sieciowego nie ma pokoju
  const solo = await ok("POST", "/api/worlds", ala.token, { name: "Solo 2D", mode: "wn" });
  const soloFull = await ok("GET", `/api/worlds/${solo.id}`, ala.token);
  await ok("PUT", `/api/worlds/${solo.id}`, ala.token, { data: { ...soloFull.data, wn: { pack: testPack("", {}, { net: { enabled: false } }) } }, published: true });
  await assert.rejects(client.joinOrCreate("wn", { worldId: solo.id, token: eve.token }), /wieloosobowa/);
  // niepublikowana gra: tylko twórca
  const hidden = await ok("POST", "/api/worlds", ala.token, { name: "Ukryta 2D", mode: "wn" });
  const hiddenFull = await ok("GET", `/api/worlds/${hidden.id}`, ala.token);
  await ok("PUT", `/api/worlds/${hidden.id}`, ala.token, { data: { ...hiddenFull.data, wn: { pack } } });
  await assert.rejects(client.joinOrCreate("wn", { worldId: hidden.id, token: eve.token }), /nie jest opublikowana/);
  for (const r of [a.room, e2.room]) await r.leave();
});

test("narzędzia Waternelo dla AI i MCP: check i uruchomienie bez okna ze zrzutem ekranu", { skip: wnEngineDir() === null && "silnik 2D nie jest zbudowany" }, async () => {
  await players();
  const script = `var x = 10\nfunc update(dt) { if key("right") { x += 100 * dt } }\nfunc draw() { draw_rect(x, 80, 20, 20, "#ff0000") }\nfunc stop() { print("x=" + floor(x)) }\n`;
  const good = testPack(script, { "scripts/other.wl": "func f() { return 1 }" });
  const checked = await ok("POST", "/api/wn/tool", ala.token, { tool: "check", pack: good });
  assert.equal(checked.ok, true);
  const bad = await ok("POST", "/api/wn/tool", ala.token, { tool: "check", pack: testPack("func start() { print(literowka) }") });
  assert.equal(bad.ok, false);
  assert.ok(bad.diagnostics.some((d: { message: string }) => d.message.includes("'literowka'")), "niezdefiniowana nazwa jest zgłaszana");
  const ran = await ok("POST", "/api/wn/tool", ala.token, { tool: "run", pack: good, frames: 60, inputs: [{ from: 0, to: 60, keys: ["right"] }] });
  assert.equal(ran.ok, true);
  assert.ok(ran.png.startsWith("data:image/png;base64,"), "zrzut ekranu jest dołączony");
  assert.ok(ran.png.length > 200);
  assert.equal((await call("POST", "/api/wn/tool", ala.token, { tool: "run", pack: "nie paczka" })).status, 400);
  assert.equal((await call("POST", "/api/wn/tool", undefined, { tool: "check", pack: good })).status, 401);
});

test("biblioteka modeli", async () => {
  await players();
  assert.equal((await call("POST", "/api/models", ala.token, { name: "pusty", model: {} })).status, 400);
  const part = { id: "a", name: "k", shape: "box", x: 0, y: 0, z: 0, sx: 1, sy: 1, sz: 1, color: "#ff0000" };
  const { id } = await ok("POST", "/api/models", ala.token, { name: "Domek", model: { parts: [part] } });
  assert.ok((await ok("GET", "/api/models?q=Dom", eve.token)).some((m: { id: number }) => m.id === id));
  assert.equal((await ok("GET", `/api/models/${id}`, eve.token)).parts.length, 1);
  assert.equal((await call("DELETE", `/api/models/${id}`, eve.token)).status, 403);
  await ok("DELETE", `/api/models/${id}`, ala.token);
});

test("pluginy Studia", async () => {
  await players();
  assert.equal((await call("POST", "/api/plugins", ala.token, { name: "pusty", code: "  " })).status, 400);
  assert.equal((await call("POST", "/api/plugins", ala.token, { name: "duży", code: "x".repeat(60_001) })).status, 400);
  const { id } = await ok("POST", "/api/plugins", ala.token, { name: "Schody", description: "8 stopni", code: "await studio.addPart({});" });
  const list = await ok("GET", "/api/plugins?q=Schody", eve.token);
  assert.ok(list.some((p: { id: number; code?: string }) => p.id === id && p.code === undefined), "lista nie wysyła kodu");
  assert.equal((await ok("GET", `/api/plugins/${id}`, eve.token)).code, "await studio.addPart({});");
  assert.equal((await call("DELETE", `/api/plugins/${id}`, eve.token)).status, 403);
  await ok("DELETE", `/api/plugins/${id}`, ala.token);
  assert.equal((await call("GET", `/api/plugins/${id}`, eve.token)).status, 404);
});

test("znajomi, czat, blokady, prywatność, współtwórcy, wymiany", async () => {
  await players();
  assert.equal((await call("POST", "/api/chat/" + bob.id, ala.token, { text: "hej" })).status, 403);
  assert.equal((await call("POST", "/api/friends/request", ala.token, { username: ala.name })).status, 400);
  await ok("POST", "/api/friends/request", ala.token, { username: bob.name });
  assert.equal((await ok("GET", "/api/notifications", bob.token)).friendRequests, 1);
  assert.equal((await call("POST", `/api/friends/${bob.id}/accept`, ala.token)).status, 404);
  await ok("POST", `/api/friends/${ala.id}/accept`, bob.token);
  assert.equal((await ok("GET", "/api/friends", ala.token))[0].status, "accepted");
  await ok("POST", "/api/chat/" + bob.id, ala.token, { text: "cześć" });
  assert.equal((await ok("GET", "/api/chat", bob.token))[0].unread, 1);
  assert.equal((await ok("GET", "/api/chat/" + ala.id, bob.token))[0].text, "cześć");
  await ok("GET", "/api/live", bob.token);
  await ok("POST", "/api/notifications/read", bob.token);
  assert.equal((await call("POST", "/api/invite", ala.token, { friendId: bob.id })).status, 400);
  await ok("GET", `/api/users/${bob.name}/profile`, ala.token);
  // wyszukiwanie wyglądu graczy: tylko id, nazwa i awatar; wymaga logowania; pusta fraza = pusta lista
  const found = await ok("GET", `/api/avatars/search?q=${encodeURIComponent(bob.name.slice(0, 3))}`, ala.token);
  const hit = found.find((u: { username: string }) => u.username === bob.name);
  assert.ok(hit, "znaleziono gracza po początku nazwy");
  assert.deepEqual(Object.keys(hit).sort(), ["avatar", "id", "username"]);
  assert.equal(typeof hit.avatar.torso, "string");
  assert.deepEqual(await ok("GET", "/api/avatars/search?q=", ala.token), []);
  assert.deepEqual(await ok("GET", "/api/avatars/search?q=zzzNieMaTakiego", ala.token), []);
  assert.equal((await call("GET", "/api/avatars/search?q=a")).status, 401);

  const world = (await ok("GET", "/api/worlds/mine", ala.token))[0];
  assert.equal((await call("POST", `/api/worlds/${world.id}/editors`, ala.token, { username: eve.name })).status, 400);
  await ok("POST", `/api/worlds/${world.id}/editors`, ala.token, { username: bob.name });
  await ok("GET", `/api/worlds/${world.id}`, bob.token);
  assert.equal((await call("DELETE", `/api/worlds/${world.id}`, bob.token)).status, 403);
  await ok("GET", `/api/worlds/${world.id}/editors`, bob.token);
  await ok("DELETE", `/api/worlds/${world.id}/editors/${bob.id}`, bob.token);

  const item = CATALOG.find((i) => i.type === "back" && i.price > 0 && !i.offsale && !i.limited)!;
  await ok("POST", `/api/admin/users/${ala.id}/give`, boss.token, { itemId: item.id });
  assert.equal((await call("POST", "/api/trades", ala.token, { to: eve.name, give: [item.id] })).status, 403);
  assert.ok((await ok("GET", `/api/users/${ala.name}/tradeable`, bob.token)).includes(item.id));
  await ok("PUT", "/api/avatar", ala.token, { back: item.id });
  const trade = await ok("POST", "/api/trades", ala.token, { to: bob.name, give: [item.id] });
  assert.equal((await call("POST", `/api/trades/${trade.id}/accept`, ala.token)).status, 400);
  assert.equal((await call("POST", `/api/trades/${trade.id}/accept`, eve.token)).status, 404);
  assert.ok((await ok("POST", `/api/trades/${trade.id}/accept`, bob.token)).user.inventory.includes(item.id));
  assert.equal((await ok("GET", "/api/me", ala.token)).user.avatar.back, "none", "oddana rzecz znika z awatara");
  await ok("GET", "/api/trades", ala.token);

  await ok("PUT", "/api/privacy", bob.token, { messages: "none" });
  await pause(600);
  assert.equal((await call("POST", "/api/chat/" + bob.id, ala.token, { text: "halo" })).status, 403);
  await ok("POST", "/api/blocks", bob.token, { userId: ala.id });
  assert.equal((await ok("GET", "/api/friends", ala.token)).length, 0);
  assert.equal((await call("POST", "/api/friends/request", ala.token, { username: bob.name })).status, 403);
  await ok("DELETE", "/api/blocks/" + ala.id, bob.token);
  await ok("PUT", "/api/privacy", bob.token, {});
});

test("grupy i zgłoszenia", async () => {
  await players();
  await ok("POST", `/api/admin/users/${ala.id}/coins`, boss.token, { amount: 100_000 });
  const spec = { name: "Testerzy", description: "opis", icon: GROUP_ICONS[0], color: GROUP_COLORS[0] };
  const { group } = await ok("POST", "/api/groups", ala.token, spec);
  assert.equal((await call("POST", "/api/groups", ala.token, spec)).status, 409);
  assert.equal((await call("GET", `/api/groups/${group.id}/chat`, eve.token)).status, 403);
  await ok("POST", `/api/groups/${group.id}/join`, eve.token);
  const msg = await ok("POST", `/api/groups/${group.id}/chat`, eve.token, { text: "siema" });
  assert.equal((await ok("GET", `/api/groups/${group.id}/chat`, ala.token)).length, 1);
  assert.equal((await call("DELETE", `/api/groups/${group.id}/chat/${msg.id}`, eve.token)).status, 403);
  await ok("DELETE", `/api/groups/${group.id}/chat/${msg.id}`, ala.token);
  assert.equal((await call("PUT", `/api/groups/${group.id}`, eve.token, { description: "x" })).status, 403);
  await ok("PUT", `/api/groups/${group.id}`, ala.token, { description: "nowy" });
  await ok("POST", `/api/groups/${group.id}/members/${eve.id}`, ala.token, { action: "admin" });
  await ok("POST", `/api/groups/${group.id}/members/${eve.id}`, ala.token, { action: "kick" });
  assert.equal((await call("POST", `/api/groups/${group.id}/leave`, ala.token)).status, 400);
  await ok("GET", "/api/groups?q=Test", eve.token);
  await ok("GET", "/api/groups/mine", ala.token);
  await ok("GET", `/api/groups/${group.id}`, eve.token);

  await ok("POST", "/api/reports", eve.token, { kind: "group", targetId: group.id, reason: REPORT_REASONS[0] });
  assert.equal((await call("POST", "/api/reports", eve.token, { kind: "group", targetId: group.id, reason: REPORT_REASONS[0] })).status, 400);
  const reports = await ok("GET", "/api/admin/reports", boss.token);
  await ok("POST", `/api/admin/reports/${reports[0].id}/close`, boss.token);
  await ok("DELETE", `/api/groups/${group.id}`, ala.token);
});

test("panel admina i role", async () => {
  await players();
  assert.equal((await call("GET", "/api/admin/stats", eve.token)).status, 403);
  for (const url of ["/stats", "/users?q=Ala", "/bans", "/roles", "/worlds", "/maintenance", "/log", "/reports", "/backups", "/update", "/moderation", "/ai", "/media"]) await ok("GET", "/api/admin" + url, boss.token);
  await ok("POST", "/api/admin/maintenance", boss.token, { on: true, message: "test" });
  assert.equal((await ok("GET", "/api/version")).maintenance.message, "test");
  await ok("POST", "/api/admin/maintenance", boss.token, { on: false });
  await ok("POST", "/api/admin/announce", boss.token, { text: "hej wszystkim" });
  const backup = await ok("POST", "/api/admin/backups", boss.token);
  await ok("GET", "/api/admin/backups/" + backup.name, boss.token);
  assert.equal((await call("GET", "/api/admin/backups/..%2Fpredator.db", boss.token)).status, 404);

  // moderator: tylko swoje narzędzia
  await ok("POST", `/api/admin/users/${bob.id}/role`, boss.token, { role: "moderator" });
  await ok("GET", "/api/admin/users", bob.token);
  assert.equal((await call("POST", `/api/admin/users/${bob.id}/coins`, bob.token, { amount: 5 })).status, 403);
  assert.equal((await call("POST", `/api/admin/users/${boss.id}/ban`, bob.token, { reason: "bo tak" })).status, 400);
  await ok("POST", `/api/admin/users/${eve.id}/mute`, bob.token, { minutes: 5 });
  await ok("POST", `/api/admin/users/${eve.id}/mute`, bob.token, { minutes: 0 });
  await ok("POST", `/api/admin/users/${eve.id}/kick`, bob.token);
  await ok("POST", `/api/admin/users/${eve.id}/ban`, bob.token, { reason: "testowy ban", days: 1 });
  assert.equal((await call("GET", "/api/me", eve.token)).status, 403);
  await ok("POST", `/api/admin/users/${eve.id}/ban`, bob.token, { banned: false });
  await ok("GET", "/api/me", eve.token);

  // admin z nadaną rolą nie przejmie konta głównego ani innego admina
  await ok("POST", `/api/admin/users/${bob.id}/role`, boss.token, { role: "admin" });
  assert.equal((await call("POST", `/api/admin/users/${boss.id}/password`, bob.token, { password: "przejete1" })).status, 403);
  await ok("POST", "/api/login", undefined, { username: boss.name, password: "tajne123" });
  assert.equal((await call("POST", `/api/admin/users/${bob.id}/role`, bob.token, { role: "admin" })).status, 403);
  await ok("POST", `/api/admin/users/${bob.id}/role`, boss.token, { role: "" });

  // zmiana hasła przez admina wylogowuje stare sesje (np. kogoś, kto przejął konto)
  const victim = await register("Haslo_test");
  await ok("POST", `/api/admin/users/${victim.id}/password`, boss.token, { password: "nowehaslo1" });
  assert.equal((await call("GET", "/api/me", victim.token)).status, 401);
  await ok("POST", "/api/login", undefined, { username: victim.name, password: "nowehaslo1" });

  const world = (await ok("GET", "/api/admin/worlds?q=Publiczna", boss.token))[0];
  await ok("POST", `/api/admin/worlds/${world.id}/publish`, boss.token, { published: false });
  await ok("POST", `/api/admin/worlds/${world.id}/owner`, boss.token, { username: eve.name });
  await ok("DELETE", `/api/admin/worlds/${world.id}`, boss.token);
});

test("złe dane nie wywracają serwera i nie dają błędu 500", async () => {
  await players();
  const bad = { toString: 1, valueOf: 1 }; // String(...) na tym rzuca wyjątek
  const bodies: unknown[] = [{}, { name: bad, text: bad, username: bad, itemId: bad, kind: bad, reason: bad, action: bad, give: [bad], to: bad, role: bad, password: bad, description: bad, message: bad, key: bad, userId: bad, amount: bad, title: bad, icon: bad, data: 5, model: 5 }, "[1,2]", "{zepsuty json"];
  const posts = [
    "/api/register", "/api/login", "/api/blocks", "/api/avatar", "/api/skins", "/api/buy", "/api/models", "/api/worlds", "/api/friends/request",
    `/api/chat/${bob.id}`, "/api/invite", "/api/reports", "/api/groups", "/api/trades", "/api/worlds/1/servers", "/api/worlds/1/vote",
    "/api/ai/assistant", "/api/ai/image", "/api/ai/video",
    `/api/admin/users/${eve.id}/coins`, `/api/admin/users/${eve.id}/give`, `/api/admin/users/${eve.id}/role`, `/api/admin/announce`, "/api/admin/moderation/test",
  ];
  const failures: string[] = [];
  for (const url of posts) {
    for (const body of bodies) {
      const method = url === "/api/avatar" ? "PUT" : "POST";
      const r = await call(method, url, url.startsWith("/api/admin") ? boss.token : ala.token, body).catch((e) => ({ status: 0, body: String(e) }));
      if (r.status === 0 || r.status === 500) failures.push(`${method} ${url} ${JSON.stringify(body).slice(0, 40)} -> ${r.status}`);
      if (server.exitCode !== null) assert.fail(`serwer się wyłączył po ${method} ${url}\n${output.slice(-1500)}`);
    }
  }
  assert.deepEqual(failures, []);
  await ok("GET", "/health");
});

// ---------- gra przez sieć ----------

/** rodzaje wiadomości, które przyjmuje pokój gry (WorldRoom) */
const MESSAGES = ["m", "chat", "touch", "equip", "use", "anim", "died", "respawned", "char", "goto", "answer", "cev", "sit", "unsit", "gui", "vb", "vp", "vs", "vsw", "vd", "vg", "vc", "ve", "vh", "vf"];

const wsClient = () => new Client(base.replace("http", "ws"));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function join(room: string, p: Player, options: Record<string, unknown>) {
  const r = await wsClient().joinOrCreate<any>(room, { token: p.token, v: 99, ...options });
  const got: [string, unknown][] = [];
  r.onMessage("*", (type, msg) => got.push([String(type), msg]));
  return { r, got };
}

test("każda wbudowana gra: dwóch graczy wchodzi, rusza się i rozmawia bez błędów skryptów", async () => {
  await players();
  const list = (await ok("GET", "/api/worlds", ala.token)) as { id: number; name: string; mode?: string; kind?: string; ownerName: string }[];
  const problems: string[] = [];
  let played = 0;
  for (const w of list.filter((x) => x.ownerName === "Predator" && x.kind !== "html" && x.kind !== "wn")) {
    try {
      const a = await join("world", ala, { worldId: w.id });
      const b = await join("world", bob, { worldId: w.id });
      a.r.send("chat", "cześć wszystkim");
      a.r.send("anim", "wave");
      await pause(700);
      const errors = [...a.got, ...b.got].map(([, m]) => JSON.stringify(m) ?? "").filter((m) => /błąd skryptu|Błąd w skrypcie|attempt to|stack traceback/i.test(m));
      if (errors.length) problems.push(`${w.name}: ${errors[0].slice(0, 200)}`);
      if (!a.got.length) problems.push(`${w.name}: serwer nic nie wysłał`);
      assert.ok(a.r.connection.isOpen && b.r.connection.isOpen, "serwer rozłączył gracza");
      await a.r.leave();
      await b.r.leave();
      played++;
    } catch (e) {
      problems.push(`${w.name}: ${(e as Error).message}`);
    }
  }
  assert.deepEqual(problems, []);
  assert.ok(played >= 10, "zagrano w " + played);
});

test("wspólne Studio: tylko dla twórców gry", async () => {
  await players();
  const w = await ok("POST", "/api/worlds", ala.token, { name: "Studio razem" });
  const a = await join("studio", ala, { worldId: w.id });
  a.r.send("cursor", { p: [0, 1, 2], t: [0, 0, 0] });
  await assert.rejects(join("studio", eve, { worldId: w.id }));
  await assert.rejects(join("world", eve, { worldId: w.id }), "nieopublikowana gra");
  await assert.rejects(wsClient().joinOrCreate("world", { token: "zly", worldId: w.id }));
  await a.r.leave();
});

test("złośliwe wiadomości w grze nie wywracają serwera", async () => {
  await players();
  const list = (await ok("GET", "/api/worlds", ala.token)) as { id: number; name: string }[];
  const bad = { toString: 1, valueOf: 1 };
  const payloads: unknown[] = [undefined, null, 5, "x", [], {}, bad, { id: bad, sid: bad, to: bad, name: bad, action: bad, reason: bad, text: bad, tool: bad, data: bad, x: bad, y: bad, z: bad, minutes: bad, event: bad, element: bad, args: bad }];
  const types = new Set(["chat", "buy", "gadmin", "report", "block", "befriend", "voice", "voicemode", "rtc", ...MESSAGES]);
  for (const name of ["Tor przeszkód", "Arena", "Ludzik 4"]) {
    const w = list.find((x) => x.name === name);
    if (!w) continue;
    const a = await join("world", boss, { worldId: w.id });
    for (const type of types)
      for (const p of payloads) a.r.send(type, p);
    await pause(800);
    assert.equal(server.exitCode, null, `serwer się wyłączył (${name})\n${output.slice(-1500)}`);
    await ok("GET", "/health");
    await a.r.leave().catch(() => {});
  }
  const crashes = output.split("\n").filter((l) => /uncaughtException|unhandledRejection/i.test(l));
  assert.deepEqual([...new Set(crashes)].slice(0, 15), []);
});

/** najmniejszy poprawny plik MP4: ftyp + moov/mvhd (długość) + mdat z wypełnieniem */
function tinyMp4(seconds: number, pad = 4000): Buffer {
  const boxOf = (type: string, body: Buffer) => {
    const h = Buffer.alloc(8);
    h.writeUInt32BE(8 + body.length, 0);
    h.write(type, 4, "latin1");
    return Buffer.concat([h, body]);
  };
  const mvhd = Buffer.alloc(100);
  mvhd.writeUInt32BE(1000, 12); // skala czasu
  mvhd.writeUInt32BE(Math.round(seconds * 1000), 16); // długość
  return Buffer.concat([boxOf("ftyp", Buffer.from("isom\0\0\0\0isomavc1", "latin1")), boxOf("moov", boxOf("mvhd", mvhd)), boxOf("mdat", Buffer.alloc(pad, 7))]);
}
async function putFilm(token: string | undefined, name: string, title: string, body: Buffer, show?: string) {
  const r = await fetch(base + "/api/admin/films", {
    method: "PUT",
    headers: { ...(token ? { authorization: "Bearer " + token } : {}), "x-file-name": encodeURIComponent(name), "x-film-title": encodeURIComponent(title), ...(show ? { "x-film-show": encodeURIComponent(show) } : {}), "content-type": "video/mp4" },
    body: new Uint8Array(body),
    signal: AbortSignal.timeout(10_000),
  });
  return { status: r.status, body: await r.json().catch(() => null) };
}

test("filmy do Kina: wgrywa tylko admin, tylko mp4, lista, Range, zmiana tytułu i usuwanie", async () => {
  await players();
  const mp4 = tinyMp4(90.5);
  assert.equal((await putFilm(ala.token, "a.mp4", "Film", mp4)).status, 403);
  assert.equal((await putFilm(undefined, "a.mp4", "Film", mp4)).status, 401);
  assert.equal((await putFilm(boss.token, "a.exe", "Film", mp4)).status, 400);
  assert.equal((await putFilm(boss.token, "a.mp4", "Zły", Buffer.alloc(5000, 1))).status, 400, "to nie jest mp4");
  const up = await putFilm(boss.token, "odc1.mp4", "Piotr w kosmosie – odc. 1", mp4);
  assert.equal(up.status, 200, JSON.stringify(up.body));
  assert.deepEqual([up.body.film.id, up.body.film.title, up.body.film.duration], ["piotr-w-kosmosie-odc-1", "Piotr w kosmosie – odc. 1", 90.5]);
  // ten sam tytuł = nowy plik z numerem (nic nie nadpisuje)
  assert.equal((await putFilm(boss.token, "x.mp4", "Piotr w kosmosie – odc. 1", mp4)).body.film.id, "piotr-w-kosmosie-odc-1-2");
  // lista publiczna (dla gier) i dla admina
  const pub = await ok("GET", "/api/filmy");
  assert.deepEqual(pub.map((f: { id: string }) => f.id), ["piotr-w-kosmosie-odc-1", "piotr-w-kosmosie-odc-1-2"]);
  assert.equal((await call("GET", "/api/admin/films", ala.token)).status, 403);
  assert.equal((await ok("GET", "/api/admin/films", boss.token)).films.length, 2);
  // plik z obsługą Range (przewijanie / dołączenie w środku seansu)
  const whole = await fetch(base + "/filmy/piotr-w-kosmosie-odc-1.mp4");
  assert.equal(whole.status, 200);
  assert.equal(whole.headers.get("content-type"), "video/mp4");
  assert.equal(Number(whole.headers.get("content-length")), mp4.length);
  await whole.arrayBuffer();
  const part = await fetch(base + "/filmy/piotr-w-kosmosie-odc-1.mp4", { headers: { range: "bytes=100-199" } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get("content-range"), `bytes 100-199/${mp4.length}`);
  assert.equal((await part.arrayBuffer()).byteLength, 100);
  for (const bad of ["/filmy/nie-ma.mp4", "/filmy/..%2Fpredator.db", "/filmy/filmy.json", "/filmy/Piotr.mp4"]) assert.equal((await call("GET", bad)).status, 404, bad);
  // tytuł i usuwanie
  assert.equal((await call("POST", "/api/admin/films/piotr-w-kosmosie-odc-1-2", ala.token, { title: "x" })).status, 403);
  await ok("POST", "/api/admin/films/piotr-w-kosmosie-odc-1-2", boss.token, { title: "Odcinek 2" });
  await pause(2100);
  assert.equal((await ok("GET", "/api/filmy")).find((f: { id: string }) => f.id === "piotr-w-kosmosie-odc-1-2").title, "Odcinek 2");
  await ok("DELETE", "/api/admin/films/piotr-w-kosmosie-odc-1-2", boss.token);
  assert.equal((await call("GET", "/filmy/piotr-w-kosmosie-odc-1-2.mp4")).status, 404);
  assert.equal((await ok("GET", "/api/filmy")).length, 1);
});

test("filmy do Kina: seriale (show) - tworzenie, odcinki, przenoszenie, usuwanie serialu zostawia filmy", async () => {
  await players();
  const mp4 = tinyMp4(30);
  assert.equal((await call("PUT", "/api/admin/shows", ala.token, { title: "Serial" })).status, 403);
  assert.equal((await call("PUT", "/api/admin/shows", boss.token, { title: " " })).status, 400);
  const sh = await ok("PUT", "/api/admin/shows", boss.token, { title: "Piotr w kosmosie" });
  assert.deepEqual(sh.show, { id: "piotr-w-kosmosie", title: "Piotr w kosmosie", count: 0 });
  assert.equal((await ok("PUT", "/api/admin/shows", boss.token, { title: "Piotr w kosmosie" })).show.id, "piotr-w-kosmosie-2");
  // film do nieistniejącego serialu odpada
  assert.equal((await putFilm(boss.token, "a.mp4", "Zły", mp4, "nie-ma")).status, 400);
  // dowolnie dużo odcinków (tu 7 - więcej niż stare 6 miejsc)
  for (let i = 1; i <= 7; i++) assert.equal((await putFilm(boss.token, `o${i}.mp4`, `Serial odc ${i}`, mp4, "piotr-w-kosmosie")).status, 200);
  const lib = await ok("GET", "/api/filmy");
  const eps = lib.filter((f: { show?: string }) => f.show === "piotr-w-kosmosie");
  assert.equal(eps.length, 7);
  assert.equal(eps[0].showTitle, "Piotr w kosmosie");
  assert.deepEqual(eps.map((f: { title: string }) => f.title), [1, 2, 3, 4, 5, 6, 7].map((i) => `Serial odc ${i}`));
  const admin = await ok("GET", "/api/admin/films", boss.token);
  assert.equal(admin.shows.find((x: { id: string }) => x.id === "piotr-w-kosmosie").count, 7);
  // przeniesienie odcinka do pojedynczych i z powrotem
  await ok("POST", "/api/admin/films/serial-odc-1", boss.token, { show: "" });
  assert.equal((await ok("GET", "/api/filmy")).find((f: { id: string }) => f.id === "serial-odc-1").show, undefined);
  await ok("POST", "/api/admin/films/serial-odc-1", boss.token, { show: "piotr-w-kosmosie-2" });
  assert.equal((await ok("GET", "/api/filmy")).find((f: { id: string }) => f.id === "serial-odc-1").showTitle, "Piotr w kosmosie");
  assert.equal((await call("POST", "/api/admin/films/serial-odc-1", boss.token, { show: "nie-ma" })).status, 400);
  // zmiana nazwy serialu widać na odcinkach; usunięcie serialu nie kasuje filmów
  await ok("POST", "/api/admin/shows/piotr-w-kosmosie", boss.token, { title: "Kosmos" });
  assert.equal((await ok("GET", "/api/filmy")).find((f: { id: string }) => f.id === "serial-odc-2").showTitle, "Kosmos");
  assert.equal((await call("DELETE", "/api/admin/shows/piotr-w-kosmosie", ala.token)).status, 403);
  await ok("DELETE", "/api/admin/shows/piotr-w-kosmosie", boss.token);
  const after = await ok("GET", "/api/filmy");
  assert.equal(after.find((f: { id: string }) => f.id === "serial-odc-2").show, undefined);
  assert.equal((await call("GET", "/filmy/serial-odc-2.mp4")).status, 200);
  assert.equal((await call("GET", "/filmy/shows.json")).status, 404);
  for (const f of after) if (f.id.startsWith("serial-")) await ok("DELETE", "/api/admin/films/" + f.id, boss.token);
  await ok("DELETE", "/api/admin/shows/piotr-w-kosmosie-2", boss.token);
});

test("Kino: film z biblioteki gra u wszystkich, dołączający dostaje bieżącą pozycję", async () => {
  await players();
  const list = (await ok("GET", "/api/worlds", ala.token)) as { id: number; name: string; ownerName: string }[];
  const kino = list.find((w) => w.name === "Kino" && w.ownerName === "Predator");
  assert.ok(kino, "brak gry Kino na koncie Predator");
  await pause(2100); // lista filmów odświeża się co 2 s
  const a = await join("world", ala, { worldId: kino.id });
  const b = await join("world", bob, { worldId: kino.id });
  await pause(700);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const init = a.got.find(([t]) => t === "init")![1] as any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const gui = (n: string) => init.world.guis.find((g: any) => g.name === n);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const el = (g: string, e: string) => ({ g: gui(g).id, e: (gui(g).elements.find((x: any) => x.name === e) ?? gui(g).tree.find((x: any) => x.name === e)).id });
  a.r.send("gui", el("Pilot", "Wybierz"));
  await pause(300);
  a.r.send("gui", el("Filmy", "R1"));
  await pause(1200);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const vb = b.got.filter(([t]) => t === "video").map(([, m]) => m as any);
  assert.equal(vb.at(-1)?.video, "piotr-w-kosmosie-odc-1", JSON.stringify(b.got.slice(-5)));
  const c = await join("world", eve, { worldId: kino.id });
  await pause(500);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ci = c.got.find(([t]) => t === "init")![1] as any;
  assert.equal(ci.videos?.[0]?.video, "piotr-w-kosmosie-odc-1");
  assert.ok(ci.videos[0].t > 0.5 && ci.videos[0].t < 10, "pozycja " + ci.videos[0].t);
  for (const x of [a, b, c]) await x.r.leave();
});

test("pokoje gier Waternelo: publiczne i prywatne z kodem, gospodarz, wyrzucanie, powrót po zerwaniu, cofanie oszusta", { skip: wnEngineDir() === null && "silnik 2D nie jest zbudowany" }, async () => {
  await players();
  const w = await ok("POST", "/api/worlds", ala.token, { name: "Pokojowa 2D", mode: "wn" });
  const full = await ok("GET", `/api/worlds/${w.id}`, ala.token);
  const pack = testPack("func update(dt) {}", {}, { net: { enabled: true, maxPlayers: 4, movement: { maxSpeed: 200, teleport: 300 } } });
  await ok("PUT", `/api/worlds/${w.id}`, ala.token, { data: { ...full.data, wn: { pack } }, published: true });
  const client = new Client(base.replace("http", "ws"));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const listen = (room: any) => {
    const got = { hellos: [] as any[], rooms: [] as any[], states: [] as any[], corrects: [] as any[], kicked: [] as any[], joins: [] as any[], leaves: [] as any[] };
    room.onMessage("hello", (m: any) => got.hellos.push(m));
    room.onMessage("room", (m: any) => got.rooms.push(m.room));
    room.onMessage("state", (m: any) => got.states.push(m));
    room.onMessage("correct", (m: any) => got.corrects.push(m));
    room.onMessage("kicked", (m: any) => got.kicked.push(m));
    room.onMessage("join", (m: any) => got.joins.push(m));
    room.onMessage("leave", (m: any) => got.leaves.push(m));
    return { room, got };
  };
  const pub = listen(await client.create("wnlobby", { worldId: w.id, token: ala.token, lobby: { name: "Otwarty", max: 3 } }));
  const priv = listen(await client.create("wnlobby", { worldId: w.id, token: ala.token, lobby: { name: "Tajny", private: true, max: 99 } }));
  await pause(600);
  const code = priv.got.hellos[0].room.code;
  assert.match(code, /^[A-Z0-9]{5}$/);
  assert.equal(priv.got.hellos[0].room.max, 4, "limit graczy nie przekracza limitu gry");
  const list = await ok("GET", `/api/worlds/${w.id}/wn/rooms`, eve.token);
  assert.deepEqual(list.map((r: { name: string; private: boolean }) => [r.name, r.private]), [["Otwarty", false], ["Tajny", true]]);
  assert.ok(!JSON.stringify(list).includes(code), "lista nie zdradza kodu");
  assert.equal((await ok("GET", `/api/worlds/${w.id}/wn/rooms?code=${code.toLowerCase()}`, eve.token)).roomId, priv.room.roomId);
  assert.equal((await call("GET", `/api/worlds/${w.id}/wn/rooms?code=ZZZZZ`, eve.token)).status, 404);
  await assert.rejects(client.joinById(priv.room.roomId, { token: eve.token }), /kod/);
  await assert.rejects(client.joinById(priv.room.roomId, { token: eve.token, code: "ZZZZZ" }), /kod/);
  // "Graj" bez pokoju nigdy nie trafia do pokoju gracza
  const quick = await client.joinOrCreate("wn", { worldId: w.id, token: eve.token });
  assert.ok(quick.roomId !== pub.room.roomId && quick.roomId !== priv.room.roomId);
  await quick.leave();

  const guest = listen(await client.joinById(priv.room.roomId, { token: eve.token, code }));
  await pause(500);
  assert.equal(guest.got.hellos[0].room.host, priv.got.hellos[0].me.id, "gospodarzem jest ten, kto założył");
  // gość nie może wyrzucać
  guest.room.send("kick", { id: priv.got.hellos[0].me.id });
  await pause(300);
  assert.equal(priv.got.kicked.length, 0);

  // oszust: teleport i speedhack - drugi gracz widzi tylko dozwoloną pozycję, oszust dostaje korektę
  guest.room.send("state", { x: 100, y: 100, seq: 1 });
  await pause(300);
  guest.room.send("state", { x: 4000, y: 100, seq: 2 });
  await pause(400);
  assert.equal(guest.got.corrects.at(-1)?.reason, "teleport");
  assert.equal(guest.got.corrects.at(-1)?.x, 100);
  assert.equal(priv.got.states.at(-1)?.state.x, 100, "inni nie widzą teleportu");
  for (let i = 3; i < 12; i++) {
    guest.room.send("state", { x: 100 + (i - 2) * 250, y: 100, seq: i });
    await pause(66);
  }
  await pause(400);
  assert.ok(guest.got.corrects.some((c) => c.reason === "speed"));
  assert.ok(priv.got.states.at(-1)!.state.x < 700, "speedhack przycięty: " + priv.got.states.at(-1)!.state.x);

  // zerwane połączenie: miejsce czeka, gracz wraca z tym samym numerem, inni nie widzą wyjścia
  const token = guest.room.reconnectionToken;
  const myId = guest.got.hellos[0].me.id;
  await guest.room.leave(false);
  await pause(500);
  const back = listen(await client.reconnect(token));
  await pause(600);
  assert.equal(back.got.hellos[0]?.me.id, myId);
  assert.equal(back.got.hellos[0]?.resync, true);
  assert.equal(priv.got.leaves.length, 0);

  // gospodarz wyrzuca: gracz nie wraca do tego pokoju
  priv.room.send("kick", { id: myId });
  await pause(800);
  assert.equal(back.got.kicked.length, 1);
  assert.equal(priv.got.leaves.length, 1);
  await assert.rejects(client.joinById(priv.room.roomId, { token: eve.token, code }), /wyrzucił/);

  // gospodarz wychodzi - rolę przejmuje następny
  const second = listen(await client.joinById(pub.room.roomId, { token: eve.token }));
  await pause(400);
  await pub.room.leave();
  await pause(600);
  assert.equal(second.got.rooms.at(-1).host, second.got.hellos[0].me.id);
  await second.room.leave();
  await priv.room.leave();
});

test("miniaturki: tylko twórca, sprawdzony typ i rozmiar, zdjęcia ze Studia nie nadpisują własnej", async () => {
  await players();
  const w = await ok("POST", "/api/worlds", ala.token, { name: "Z miniaturką", mode: "3d" });
  const jpeg = "data:image/jpeg;base64," + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]).toString("base64");
  const png = "data:image/png;base64," + Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]).toString("base64");
  const url = `/api/worlds/${w.id}/thumbnail`;
  assert.equal((await call("PUT", url, eve.token, { image: jpeg })).status, 403);
  assert.equal((await call("DELETE", url, eve.token)).status, 403);
  assert.equal((await call("PUT", url, undefined, { image: jpeg })).status, 401);
  for (const bad of [undefined, "abc", "data:image/svg+xml;base64,PHN2Zz4=", "data:image/png;base64," + Buffer.from("<html>").toString("base64"), jpeg + "A".repeat(400_000)])
    assert.equal((await call("PUT", url, ala.token, { image: bad })).status, 400);
  assert.equal((await ok("PUT", url, ala.token, { image: jpeg })).customThumbnail, true);
  // automatyczne zdjęcie z zapisu Studia nie nadpisuje własnej miniaturki
  await ok("PUT", `/api/worlds/${w.id}`, ala.token, { thumbnail: png });
  assert.equal((await fetch(base + url)).headers.get("content-type"), "image/jpeg");
  await ok("DELETE", url, ala.token);
  assert.equal((await fetch(base + url)).status, 404);
  await ok("PUT", `/api/worlds/${w.id}`, ala.token, { thumbnail: png });
  assert.equal((await fetch(base + url)).headers.get("content-type"), "image/png");
  // każdy rodzaj gry
  for (const mode of ["2d", "html", "wn"]) {
    const g = await ok("POST", "/api/worlds", ala.token, { name: "Rodzaj " + mode, mode });
    await ok("PUT", `/api/worlds/${g.id}/thumbnail`, ala.token, { image: png });
    assert.equal((await fetch(base + `/api/worlds/${g.id}/thumbnail`)).status, 200);
  }
});

test("Studio: ukryty podgląd admina - twórcy nic nie dostają, a nie-admin jest odrzucany", async () => {
  await players();
  const w = await ok("POST", "/api/worlds", ala.token, { name: "Podglądana", mode: "3d" });
  await ok("POST", "/api/friends/request", ala.token, { username: bob.name });
  await call("POST", `/api/friends/${ala.id}/accept`, bob.token);
  await ok("POST", `/api/worlds/${w.id}/editors`, ala.token, { username: bob.name });
  const client = new Client(base.replace("http", "ws"));
  // drugi admin i moderator
  await ok("POST", `/api/admin/users/${eve.id}/role`, boss.token, { role: "moderator" });
  const otherAdmin = await register("Drugi_admin");
  await ok("POST", `/api/admin/users/${otherAdmin.id}/role`, boss.token, { role: "admin" });

  for (const token of [ala.token, bob.token, eve.token, undefined, "zly"])
    await assert.rejects(client.create("studiowatch", { worldId: w.id, token }), /Brak dostępu/);

  // wszystko, co dostaje twórca (także wiadomości bez własnej obsługi)
  const record = <R extends { onMessage: (t: "*", cb: (type: string | number, m: unknown) => void) => unknown }>(room: R) => {
    const got: { type: string; m: any }[] = [];
    room.onMessage("*", (type, m) => got.push({ type: String(type), m }));
    return { room, got };
  };
  const a = record(await client.joinOrCreate("studio", { worldId: w.id, token: ala.token }));
  await pause(300);
  a.got.length = 0;
  // wyjście serwera od tego miejsca: same wejścia adminów (odrzucone próby innych wcześniej wolno logować)
  const mark = output.length;
  const spy = record(await client.create("studiowatch", { worldId: w.id, token: boss.token }));
  await pause(300);
  assert.equal(spy.got[0].type, "state");
  assert.equal(spy.got[0].m.editors.length, 1);
  // obserwator próbuje nadawać - nic z tego nie wychodzi i nic się nie zmienia
  spy.room.send("cursor", { p: [1, 2, 3], t: [0, 0, 0], sel: "x" });
  spy.room.send("ops", { del: spy.got[0].m.data.parts.map((p: { id: string }) => p.id) });
  spy.room.send("chat", "hej");
  await pause(300);
  assert.deepEqual(a.got, [], "twórca nie dostaje nic, gdy admin wchodzi i próbuje nadawać");

  // drugi twórca wchodzi po obserwatorze: na liście tylko twórcy
  const b = record(await client.joinOrCreate("studio", { worldId: w.id, token: bob.token }));
  await pause(300);
  assert.equal(b.room.roomId, a.room.roomId);
  const state = b.got.find((x) => x.type === "state")!.m;
  assert.deepEqual(state.editors.map((e: { username: string }) => e.username).sort(), [ala.name, bob.name].sort());
  assert.equal(state.data.parts.length, spy.got[0].m.data.parts.length);
  // admin widzi ruchy, zaznaczenia i zmiany
  a.room.send("cursor", { p: [1, 2, 3], t: [0, 0, 0], sel: "abc" });
  b.room.send("ops", { parts: [{ id: "nowy", name: "Klocek Boba", shape: "box", x: 0, y: 1, z: 0, sx: 2, sy: 2, sz: 2, ry: 0, color: "#ff0000" }] });
  await pause(400);
  assert.equal(spy.got.find((x) => x.type === "joined")!.m.username, bob.name);
  assert.equal(spy.got.find((x) => x.type === "cursor")!.m.sel, "abc");
  assert.equal(spy.got.find((x) => x.type === "ops")!.m.parts[0].name, "Klocek Boba");
  // drugi admin dołącza jako drugi obserwator - nie widzi pierwszego, a pierwszy jego
  const before = spy.got.length;
  const spy2 = record(await client.create("studiowatch", { worldId: w.id, token: otherAdmin.token }));
  await pause(300);
  assert.equal(spy.got.length, before);
  assert.equal(spy2.got[0].m.editors.length, 2);
  await assert.rejects(client.joinById(spy.room.roomId, { token: otherAdmin.token }));
  const quiet = output.slice(mark);
  assert.ok(!/studiowatch|StudioWatch|piotrek53_3|Drugi_admin|podgląd/i.test(quiet), quiet.slice(-2000));
  const count = (await ok("GET", "/api/admin/worlds?q=Podgl", boss.token))[0];
  assert.equal(count.studio, 2, "obserwatorzy nie liczą się do osób w Studiu");

  const beforeLeave = { a: a.got.length, b: b.got.length };
  await spy.room.leave();
  await spy2.room.leave();
  await pause(300);
  assert.deepEqual({ a: a.got.length, b: b.got.length }, beforeLeave);
  for (const x of [...a.got, ...b.got]) assert.ok(!JSON.stringify(x.m).includes("piotrek53_3") && !JSON.stringify(x.m).includes("Drugi_admin"), x.type);

  // wejście nie zostawia śladu w historii adminów
  const log = await ok("GET", "/api/admin/log", boss.token);
  assert.ok(log.every((l: { action: string; admin: string }) => !/podgląd/i.test(l.action) && l.admin !== "Drugi_admin"));

  await a.room.leave();
  await b.room.leave();
  await ok("POST", `/api/admin/users/${eve.id}/role`, boss.token, { role: "" });
});
