// Czapki, włosy, plecy i animacje graczy od strony API: prawdziwy serwer na pustej bazie.
// Publikacja (walidacja danych, limity), moderacja, sklep, kupno z zarobkiem twórcy, zakładanie i typ ciała.
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { encodePng } from "./pngSheet.ts";
import { UGC_CREATOR_SHARE } from "../../shared/ugcCloth.ts";
import { parseObj } from "../../shared/import/obj.ts";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "predator-ugcitems-"));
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
  const env = { ...process.env, PORT: String(port), HOST: "127.0.0.1", DATA_DIR: dataDir, GROQ_API_KEY: "", ROBLOX_API_KEY: "", ROBLOX_OAUTH_CLIENT_ID: "", ROBLOX_OAUTH_CLIENT_SECRET: "", ROBLOX_OAUTH_REDIRECT_URI: "" };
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
type Res = { status: number; body: any; raw: Buffer; type: string };
async function call(method: string, url: string, token?: string, body?: unknown): Promise<Res> {
  const r = await fetch(base + url, {
    method,
    headers: { ...(token ? { authorization: "Bearer " + token } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const raw = Buffer.from(await r.arrayBuffer());
  let parsed: unknown = raw.toString("utf8");
  try {
    parsed = JSON.parse(raw.toString("utf8"));
  } catch {
    /* nie JSON */
  }
  return { status: r.status, body: parsed, raw, type: r.headers.get("content-type") ?? "" };
}
async function ok(method: string, url: string, token?: string, body?: unknown) {
  const r = await call(method, url, token, body);
  assert.equal(r.status, 200, `${method} ${url} -> ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`);
  return r.body;
}
interface Player { token: string; id: number }
async function register(name: string): Promise<Player> {
  const r = await ok("POST", "/api/register", undefined, { username: name, password: "tajne123" });
  return { token: r.token, id: r.user.id };
}
const thumb = (n = 64) => "data:image/png;base64," + encodePng({ w: n, h: n, data: new Uint8Array(n * n * 4).fill(200) }, true).toString("base64");
const hat = { v: 1, parts: [{ shape: "cylinder", color: "#d62828", p: [0, 0.9, 0], s: [1.3, 0.6, 1.3], r: [0, 0, 0] }, { shape: "box", color: "#ffffff", neon: true, p: [0, 1.3, 0], s: [0.3, 0.3, 0.3], r: [0, 45, 0] }] };
const dance = {
  name: "Mój taniec",
  duration: 1.2,
  loop: true,
  smooth: true,
  emote: false,
  keyframes: [
    { t: 0, pose: { joints: { leftArm: [120, 0, 20] }, y: 0, bend: { leftArm: 90, leftLeg: 40 }, face: "happy" } },
    { t: 0.6, pose: { joints: { rightArm: [120, 0, -20] }, y: 9, bend: { rightArm: 70 } } },
  ],
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

let boss: Player, ala: Player, bob: Player;

test("publikacja akcesorium i animacji: walidacja danych po stronie serwera", async () => {
  boss = await register("piotrek53_3");
  ala = await register("Ala_items");
  bob = await register("Bob_items");
  const bad = async (body: Record<string, unknown>, re: RegExp) => {
    const r = await call("POST", "/api/ugc/items", ala.token, { name: "Test", price: 10, ...body });
    assert.equal(r.status, 400, JSON.stringify(r.body));
    assert.match(r.body.error, re);
  };
  assert.equal((await call("POST", "/api/ugc/items", undefined, { kind: "hat" })).status, 401);
  await bad({ kind: "shoes", data: hat }, /rodzaj/);
  await bad({ kind: "hat", data: { v: 1, parts: [] } }, /puste/);
  await bad({ kind: "hat", data: { v: 1, parts: [{ ...hat.parts[0], p: [0, Number.NaN, 0] }] } }, /liczby/);
  await bad({ kind: "hat", data: { v: 1, parts: [{ ...hat.parts[0], p: [0, 30, 0] }] } }, /za daleko/);
  await bad({ kind: "hat", data: { v: 1, parts: [{ ...hat.parts[0], s: [50, 1, 1] }] } }, /wymiary/);
  await bad({ kind: "hat", data: { v: 1, parts: Array.from({ length: 41 }, () => hat.parts[0]) } }, /40 klocków/);
  await bad({ kind: "hat", data: { v: 1, parts: [{ ...hat.parts[0], shape: "teapot" }] } }, /kształt/);
  await bad({ kind: "hat", data: hat, thumb: "data:image/jpeg;base64,AAAA" }, /PNG/);
  await bad({ kind: "hat", data: hat, thumb: thumb(8) }, /32 do 512/);
  await bad({ kind: "hat", data: hat, name: "X" }, /2 znaki/);
  await bad({ kind: "hat", data: hat, price: 999999 }, /Cena/);
  await bad({ kind: "anim", data: { ...dance, keyframes: [dance.keyframes[0]] } }, /2 klatki/);
  await bad({ kind: "anim", data: { ...dance, duration: 50 } }, /20 s/);
});

let hatId = "", animId = "", hatNum = 0;

test("akcesorium z Blendera (OBJ) i czapka z klocków: moderacja, sklep, kupno, zarobek twórcy i zakładanie", async () => {
  // model .obj z kolorami z .mtl (jak z Blendera) - siatka przechodzi przez te same limity
  const obj = parseObj("v -1 0 -1\nv 1 0 -1\nv 1 0 1\nv -1 0 1\nv 0 2 0\nusemtl R\nf 1 2 5\nf 2 3 5\nusemtl G\nf 3 4 5\nf 4 1 5\nf 1 4 3 2\n", "newmtl R\nKd 1 0 0\nnewmtl G\nKd 0 1 0\n");
  const pub0 = await ok("POST", "/api/ugc/items", ala.token, {
    kind: "back",
    name: "Piramida",
    price: 0,
    source: "obj",
    data: { v: 1, parts: [], mesh: { m: obj.mesh, p: [0, 0, 0.9], s: [1, 0.8, 1], r: [0, 0, 0], color: "#888888" } },
  });
  assert.equal(pub0.kind, "back");
  assert.equal(pub0.source, "obj");
  await wait(20_500); // odstęp między publikacjami (UGC_LIMITS.gapMs)
  const pub = await ok("POST", "/api/ugc/items", ala.token, { kind: "hat", name: "Czerwony cylinder", price: 100, data: hat, thumb: thumb() });
  assert.equal(pub.status, "pending");
  hatId = pub.itemId;
  hatNum = pub.id;
  assert.equal(hatId, `ugc-hat-${pub.id}`);
  // przed zatwierdzeniem: nie ma w sklepie, danych nie widzi obcy, nie da się założyć
  assert.ok(!(await ok("GET", "/api/catalog")).some((i: { id: string }) => i.id === hatId));
  assert.equal((await call("GET", `/api/ugc/items/${pub.id}/data`, bob.token)).status, 404);
  assert.equal((await ok("GET", `/api/ugc/items/${pub.id}/data`, ala.token)).data.parts.length, 2);
  assert.equal((await call("PUT", "/api/avatar", ala.token, { hat: hatId })).status, 403);
  // moderacja
  assert.equal((await call("GET", "/api/admin/ugc-items", bob.token)).status, 403);
  const review = await ok("GET", "/api/admin/ugc-items", boss.token);
  assert.ok(review.items.some((i: { id: number }) => i.id === pub.id));
  await ok("POST", `/api/admin/ugc-items/${pub.id}/approve`, boss.token);
  await ok("POST", `/api/admin/ugc-items/${pub0.id}/approve`, boss.token);
  // w sklepie z twórcą i miniaturką; dane publiczne
  const item = (await ok("GET", "/api/catalog")).find((i: { id: string }) => i.id === hatId);
  assert.equal(item.type, "hat");
  assert.equal(item.creator, "Ala_items");
  assert.equal(item.price, 100);
  assert.match(item.thumb, /thumb\.png$/);
  assert.equal((await call("GET", item.thumb)).type, "image/png");
  const data = await ok("GET", `/api/ugc/items/${pub.id}/data`);
  assert.equal(data.data.parts[1].neon, true);
  // twórca ma ją w ekwipunku i zakłada (razem z rzeczą na plecy z Blendera)
  const worn = await ok("PUT", "/api/avatar", ala.token, { hat: hatId, back: pub0.itemId });
  assert.equal(worn.user.avatar.hat, hatId);
  assert.equal(worn.user.avatar.back, pub0.itemId);
  // obcy nie założy, zanim kupi; zła kategoria też nie przejdzie
  assert.equal((await call("PUT", "/api/avatar", bob.token, { hat: hatId })).status, 403);
  assert.equal((await call("PUT", "/api/avatar", bob.token, { back: hatId })).status, 400);
  // kupno: monety od kupującego, część dla twórcy
  await ok("POST", `/api/admin/users/${bob.id}/coins`, boss.token, { amount: 500, set: true });
  const alaBefore = (await ok("GET", "/api/me", ala.token)).user.coins;
  const bought = await ok("POST", "/api/buy", bob.token, { itemId: hatId });
  assert.equal(bought.user.coins, 400);
  assert.ok(bought.user.inventory.includes(hatId));
  assert.equal((await ok("GET", "/api/me", ala.token)).user.coins, alaBefore + Math.floor(100 * UGC_CREATOR_SHARE));
  assert.equal((await call("POST", "/api/buy", bob.token, { itemId: hatId })).status, 400);
  assert.equal((await ok("PUT", "/api/avatar", bob.token, { hat: hatId })).user.avatar.hat, hatId);
  // darmowa rzecz z Blendera: każdy może założyć bez kupowania
  assert.equal((await ok("PUT", "/api/avatar", bob.token, { back: pub0.itemId })).user.avatar.back, pub0.itemId);
});

test("animacja gracza: publikacja, łokcie / kolana i mina zachowane, sklep jako emotka", async () => {
  await wait(20_500);
  const pub = await ok("POST", "/api/ugc/items", bob.token, { kind: "anim", name: "Taniec Boba", price: 30, data: dance });
  animId = pub.itemId;
  assert.match(animId, /^ugc-anim-\d+$/);
  await ok("POST", `/api/admin/ugc-items/${pub.id}/approve`, boss.token);
  const d = (await ok("GET", `/api/ugc/items/${pub.id}/data`)).data;
  assert.equal(d.emote, true);
  assert.deepEqual(d.keyframes[0].pose.bend, { leftArm: 90, leftLeg: 40 });
  assert.equal(d.keyframes[0].pose.face, "happy");
  // przesunięcie ciała przycięte do limitu sklepu
  assert.equal(d.keyframes[1].pose.y, 3);
  const item = (await ok("GET", "/api/catalog")).find((i: { id: string }) => i.id === animId);
  assert.equal(item.type, "emote");
  // nie da się "założyć" animacji jako czapki
  assert.equal((await call("PUT", "/api/avatar", bob.token, { hat: animId })).status, 400);
});

test("typ ciała: zwykłe ciało nie zmienia zapisu, nieznane odrzucone; usunięcie zdejmuje przedmiot z postaci", async () => {
  const me = await ok("PUT", "/api/avatar", ala.token, { body: "classic" });
  assert.equal(me.user.avatar.body, undefined);
  assert.equal((await call("PUT", "/api/avatar", ala.token, { body: "smok" })).status, 400);
  // kupiona czapka zostaje u kupującego, u twórcy znika ze sklepu
  const del = await ok("DELETE", `/api/ugc/items/${hatNum}`, ala.token);
  assert.equal(del.removed, false);
  assert.ok((await ok("GET", "/api/me", bob.token)).user.inventory.includes(hatId));
  assert.ok(!(await ok("GET", "/api/catalog")).some((i: { id: string; offsale?: boolean }) => i.id === hatId && !i.offsale));
});
