// Ubrania graczy i konto Roblox od strony API: prawdziwy serwer na pustej bazie (bez sieci do Robloxa).
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { decodePng, encodePng } from "./pngSheet.ts";
import { TEMPLATE_H, TEMPLATE_W, UGC_CREATOR_SHARE } from "../../shared/ugcCloth.ts";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "predator-ugc-"));
let server: ChildProcess;
let base = "";
let output = "";
const SECRET_KEY = "SEKRETNY-KLUCZ-" + "q".repeat(30);
const SECRET_OAUTH = "SEKRET-OAUTH-" + "z".repeat(20);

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
    redirect: "manual",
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

/** szablon: przód tułowia na czerwono, reszta przezroczysta (z dodatkowym blokiem tekstowym do wycięcia) */
function template(w = TEMPLATE_W, h = TEMPLATE_H): string {
  const data = new Uint8Array(w * h * 4);
  for (let y = 74; y < Math.min(h, 202); y++) for (let x = 231; x < Math.min(w, 359); x++) data.set([220, 20, 20, 255], (y * w + x) * 4);
  return "data:image/png;base64," + encodePng({ w, h, data }, true).toString("base64");
}

let boss: Player, ala: Player, bob: Player;
let shirtId = "";
let shirtNum = 0;

test("publikacja: walidacja szablonu i nazwy", async () => {
  boss = await register("piotrek53_3");
  ala = await register("Ala_ugc");
  bob = await register("Bob_ugc");
  const bad = async (body: unknown, re: RegExp) => {
    const r = await call("POST", "/api/ugc/clothes", ala.token, body);
    assert.equal(r.status, 400, JSON.stringify(r.body));
    assert.match(r.body.error, re);
  };
  assert.equal((await call("POST", "/api/ugc/clothes", undefined, { type: "shirt" })).status, 401);
  await bad({ type: "hat", name: "X", image: template() }, /koszulka albo spodnie/);
  await bad({ type: "shirt", name: "Test", image: "data:image/jpeg;base64,AAAA" }, /PNG/);
  await bad({ type: "shirt", name: "Test", image: template(128, 128) }, /585x559/);
  await bad({ type: "shirt", name: "T", image: template() }, /2 znaki/);
  await bad({ type: "shirt", name: "Test", price: -5, image: template() }, /Cena/);
  await bad({ type: "shirt", name: "Test", price: 999999, image: template() }, /Cena/);
  await bad({ importToken: "nie-ma-takiego" }, /wygasł/);
  // za duży plik (ponad 1 MB) jest odrzucony
  const big = "data:image/png;base64," + Buffer.alloc(1_200_000, 7).toString("base64");
  assert.ok([400, 413].includes((await call("POST", "/api/ugc/clothes", ala.token, { type: "shirt", name: "Duża", image: big })).status));
});

test("publikacja -> moderacja -> sklep, kupno i zarobek twórcy", async () => {
  const pub = await ok("POST", "/api/ugc/clothes", ala.token, { type: "shirt", name: "Czerwona bluza", price: 100, listed: true, image: template() });
  assert.equal(pub.status, "pending");
  assert.match(pub.message, /sprawdz/);
  shirtId = pub.itemId;
  shirtNum = pub.id;
  assert.equal(shirtId, `ugc-shirt-${pub.id}`);
  // zaraz potem drugie - za szybko
  assert.equal((await call("POST", "/api/ugc/clothes", ala.token, { type: "pants", name: "Spodnie", image: template() })).status, 429);

  // przed zatwierdzeniem: nie ma w sklepie, szablon widzi tylko twórca i moderacja, nie da się założyć
  const cat = await ok("GET", "/api/catalog");
  assert.ok(!cat.some((i: { id: string }) => i.id === shirtId));
  assert.equal((await call("GET", `/api/ugc/clothes/${pub.id}/template.png`)).status, 404);
  assert.equal((await call("GET", `/api/ugc/clothes/${pub.id}/template.png`, bob.token)).status, 404);
  const own = await call("GET", `/api/ugc/clothes/${pub.id}/template.png`, ala.token);
  assert.equal(own.status, 200);
  assert.equal(own.type, "image/png");
  const img = decodePng(own.raw)!;
  assert.deepEqual([img.w, img.h], [TEMPLATE_W, TEMPLATE_H]);
  // przezroczystość zachowana, kolor przodu tułowia też
  assert.equal(img.data[(10 * TEMPLATE_W + 10) * 4 + 3], 0);
  assert.deepEqual([...img.data.subarray((100 * TEMPLATE_W + 300) * 4, (100 * TEMPLATE_W + 300) * 4 + 4)], [220, 20, 20, 255]);
  assert.equal((await call("GET", `/api/ugc/clothes/${pub.id}/template.png`, boss.token)).status, 200);
  assert.equal((await call("PUT", "/api/avatar", ala.token, { shirt: shirtId })).status, 403);
  const mine = await ok("GET", "/api/ugc/clothes/mine", ala.token);
  assert.equal(mine.items.length, 1);
  assert.equal(mine.used.pending, 1);

  // moderacja: gracz nie ma dostępu, admin widzi i zatwierdza
  assert.equal((await call("GET", "/api/admin/ugc-clothes", bob.token)).status, 403);
  const review = await ok("GET", "/api/admin/ugc-clothes", boss.token);
  assert.ok(review.items.some((i: { id: number }) => i.id === pub.id));
  assert.equal(review.waiting, 1);
  await ok("POST", `/api/admin/ugc-clothes/${pub.id}/approve`, boss.token);

  // po zatwierdzeniu: w sklepie (z twórcą), szablon publiczny, twórca ma je w ekwipunku i może założyć
  const cat2 = await ok("GET", "/api/catalog");
  const item = cat2.find((i: { id: string }) => i.id === shirtId);
  assert.ok(item);
  assert.equal(item.type, "shirt");
  assert.equal(item.price, 100);
  assert.equal(item.creator, "Ala_ugc");
  assert.equal(item.cloth.template, pub.id);
  const pubImg = await call("GET", `/api/ugc/clothes/${pub.id}/template.png`);
  assert.equal(pubImg.status, 200);
  assert.match(pubImg.type, /image\/png/);
  const me = await ok("PUT", "/api/avatar", ala.token, { shirt: shirtId });
  assert.equal(me.user.avatar.shirt, shirtId);
  assert.ok(me.user.inventory.includes(shirtId));

  // inny gracz: nie ma -> nie założy; za mało monet -> nie kupi; z monetami kupuje, twórca zarabia
  assert.equal((await call("PUT", "/api/avatar", bob.token, { shirt: shirtId })).status, 403);
  // spodni-numer koszulki w złym miejscu
  assert.equal((await call("PUT", "/api/avatar", ala.token, { pants: shirtId })).status, 400);
  const coinsBob = (await ok("GET", "/api/me", bob.token)).user.coins;
  if (coinsBob >= 100) await ok("POST", `/api/admin/users/${bob.id}/coins`, boss.token, { amount: 0, set: true });
  assert.match((await call("POST", "/api/buy", bob.token, { itemId: shirtId })).body.error, /Za mało monet/);
  await ok("POST", `/api/admin/users/${bob.id}/coins`, boss.token, { amount: 500, set: true });
  const alaBefore = (await ok("GET", "/api/me", ala.token)).user.coins;
  const bought = await ok("POST", "/api/buy", bob.token, { itemId: shirtId });
  assert.equal(bought.user.coins, 400);
  assert.ok(bought.user.inventory.includes(shirtId));
  assert.equal((await ok("GET", "/api/me", ala.token)).user.coins, alaBefore + Math.floor(100 * UGC_CREATOR_SHARE));
  assert.match((await call("POST", "/api/buy", bob.token, { itemId: shirtId })).body.error, /Już to masz/);
  assert.match((await call("POST", "/api/buy", ala.token, { itemId: shirtId })).body.error, /Już to masz/);
  assert.equal((await ok("PUT", "/api/avatar", bob.token, { shirt: shirtId })).user.avatar.shirt, shirtId);
  assert.equal((await call("POST", "/api/buy", bob.token, { itemId: "ugc-shirt-99999" })).status, 404);
  assert.equal((await call("PUT", "/api/avatar", bob.token, { shirt: "ugc-shirt-99999" })).status, 400);
});

test("usuwanie: sprzedane ubranie znika tylko ze sklepu, kupujący je zachowują", async () => {
  const r = await ok("DELETE", `/api/ugc/clothes/${shirtNum}`, ala.token);
  assert.equal(r.removed, false);
  const cat = await ok("GET", "/api/catalog");
  assert.ok(!cat.some((i: { id: string }) => i.id === shirtId));
  // kupujący nadal widzi je w swoim katalogu (poza sprzedażą) i nosi
  const catBob = await ok("GET", "/api/catalog", bob.token);
  assert.equal(catBob.find((i: { id: string }) => i.id === shirtId)?.offsale, true);
  assert.equal((await ok("PUT", "/api/avatar", bob.token, { shirt: shirtId })).user.avatar.shirt, shirtId);
  assert.equal((await call("DELETE", `/api/ugc/clothes/${shirtNum}`, bob.token)).status, 404);
  // odrzucenie przez moderację chowa szablon i blokuje zakładanie
  await ok("POST", `/api/admin/ugc-clothes/${shirtNum}/reject`, boss.token, { reason: "test" });
  assert.equal((await call("GET", `/api/ugc/clothes/${shirtNum}/template.png`)).status, 404);
  assert.equal((await call("PUT", "/api/avatar", bob.token, { shirt: shirtId })).status, 403);
  // niezatwierdzone bez sprzedaży - usuwane naprawdę
  const p = await ok("POST", "/api/ugc/clothes", bob.token, { type: "pants", name: "Moje spodnie", image: template() });
  assert.equal((await ok("DELETE", `/api/ugc/clothes/${p.id}`, bob.token)).removed, true);
  assert.equal((await call("GET", `/api/ugc/clothes/${p.id}/template.png`, bob.token)).status, 404);
});

test("konto Roblox: bez połączenia nie ma importu, OAuth wyłączone bez konfiguracji", async () => {
  const l = await ok("GET", "/api/roblox/link", ala.token);
  assert.deepEqual([l.linked, l.oauth, l.apiKey], [null, false, false]);
  const imp = await call("POST", "/api/roblox/import", ala.token, { url: "https://www.roblox.com/catalog/607785314/ROBLOX-Jacket" });
  assert.equal(imp.status, 403);
  assert.match(imp.body.error, /połącz/i);
  const o = await call("POST", "/api/roblox/oauth/start", ala.token);
  assert.equal(o.status, 400);
  assert.match(o.body.error, /nie jest włączone/);
  assert.equal((await call("POST", "/api/roblox/verify/start", ala.token, { username: "zła nazwa!" })).status, 400);
  assert.equal((await call("POST", "/api/roblox/verify/check", ala.token)).status, 400);
  const cb = await call("GET", "/api/roblox/oauth/callback?state=zly&code=abc");
  assert.equal(cb.status, 400);
  assert.match(String(cb.body), /wygasł albo jest nieważny/);
});

test("ustawienia Robloxa w panelu admina: klucze nigdy nie wracają, OAuth z PKCE i jednorazowym stanem", async () => {
  assert.equal((await call("GET", "/api/admin/roblox", ala.token)).status, 403);
  let s = await ok("PUT", "/api/admin/roblox", boss.token, { apiKey: SECRET_KEY });
  assert.equal(s.apiKey, true);
  assert.equal((await call("PUT", "/api/admin/roblox", boss.token, { oauthClientId: "abc" })).status, 400);
  assert.equal((await call("PUT", "/api/admin/roblox", boss.token, { oauthRedirect: "https://evil.example.com/x" })).status, 400);
  s = await ok("PUT", "/api/admin/roblox", boss.token, { oauthClientId: "1234567890123", oauthSecret: SECRET_OAUTH, oauthRedirect: "https://gra.example.org/api/roblox/oauth/callback" });
  assert.equal(s.oauthReady, true);
  const all = JSON.stringify([s, await ok("GET", "/api/admin/roblox", boss.token), await ok("GET", "/api/admin/log", boss.token), await ok("GET", "/api/roblox/link", ala.token)]);
  assert.ok(!all.includes(SECRET_KEY) && !all.includes(SECRET_OAUTH), "klucz albo sekret wyciekł w odpowiedzi");
  assert.ok(!output.includes(SECRET_KEY) && !output.includes(SECRET_OAUTH), "klucz albo sekret jest w logach serwera");

  const start = await ok("POST", "/api/roblox/oauth/start", ala.token);
  const u = new URL(start.url);
  assert.equal(u.origin + u.pathname, "https://apis.roblox.com/oauth/v1/authorize");
  assert.equal(u.searchParams.get("client_id"), "1234567890123");
  assert.equal(u.searchParams.get("redirect_uri"), "https://gra.example.org/api/roblox/oauth/callback");
  assert.equal(u.searchParams.get("code_challenge_method"), "S256");
  assert.ok(!start.url.includes(SECRET_OAUTH));
  const state = u.searchParams.get("state")!;
  assert.ok(state.length >= 30);
  // odmowa na stronie Robloxa: stan zużyty, drugi raz nie zadziała
  const denied = await call("GET", `/api/roblox/oauth/callback?state=${state}&error=access_denied`);
  assert.equal(denied.status, 400);
  assert.match(String(denied.body), /przerwane/);
  const again = await call("GET", `/api/roblox/oauth/callback?state=${state}&code=abc`);
  assert.match(String(again.body), /wygasł albo jest nieważny/);
  // wyłączenie
  s = await ok("PUT", "/api/admin/roblox", boss.token, { apiKey: "", oauthClientId: "", oauthSecret: "", oauthRedirect: "" });
  assert.deepEqual([s.apiKey, s.oauthReady], [false, false]);
});
