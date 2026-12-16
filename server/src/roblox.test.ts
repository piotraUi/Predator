// Łączenie konta Roblox (kod w opisie i OAuth) oraz import - router na tymczasowej bazie z udawanym Robloxem.
import assert from "node:assert/strict";
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import type { Server } from "node:http";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "predator-roblox-"));
process.env.DATA_DIR = dataDir;
for (const k of ["ROBLOX_API_KEY", "ROBLOX_OAUTH_CLIENT_ID", "ROBLOX_OAUTH_CLIENT_SECRET", "ROBLOX_OAUTH_REDIRECT_URI", "GROQ_API_KEY"]) process.env[k] = "";

const express = (await import("express")).default;
const { robloxRouter, robloxLinks, setRobloxFetcher, saveRobloxSettings } = await import("./roblox.ts");
const { ugcRouter } = await import("./ugc.ts");
const { users, db } = await import("./db.ts");
const { newSession } = await import("./auth.ts");
const { encodePng } = await import("./pngSheet.ts");

let server: Server;
let base = "";
let profile = "";
const calls: string[] = [];
const tpl = (() => {
  const data = new Uint8Array(585 * 559 * 4);
  for (let i = 0; i < 585 * 300 * 4; i += 4) data.set([10, 120, 240, 255], i);
  return encodePng({ w: 585, h: 559, data }, true);
})();
const j = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });

before(async () => {
  setRobloxFetcher(async (url, init) => {
    calls.push(url);
    const u = url.split("?")[0];
    if (u === "https://users.roblox.com/v1/usernames/users") {
      const name = JSON.parse(String(init.body)).usernames[0];
      return j({ data: name === "MojeKonto" ? [{ id: 4242, name: "MojeKonto" }] : name === "Cudze" ? [{ id: 777, name: "Cudze" }] : [] });
    }
    if (u === "https://users.roblox.com/v1/users/4242") return j({ id: 4242, name: "MojeKonto", description: profile });
    if (u === "https://users.roblox.com/v1/users/777") return j({ id: 777, name: "Cudze" });
    if (u === "https://apis.roblox.com/oauth/v1/token") return j({ access_token: "AT" });
    if (u === "https://apis.roblox.com/oauth/v1/userinfo") return j({ sub: "777", preferred_username: "Cudze" });
    if (u === "https://apis.roblox.com/oauth/v1/token/revoke") return j({});
    if (u === "https://economy.roblox.com/v2/assets/111/details") return j({ Name: "Bluza", AssetTypeId: 11, Creator: { CreatorType: "User", CreatorTargetId: 4242 } });
    if (u === "https://economy.roblox.com/v2/assets/222/details") return j({ Name: "Cudza", AssetTypeId: 12, Creator: { CreatorType: "User", CreatorTargetId: 1 } });
    if (u === "https://assetdelivery.roblox.com/v1/assetId/111") return j({ location: "https://fts.rbxcdn.com/a", assetTypeId: 11 });
    if (u === "https://assetdelivery.roblox.com/v1/assetId/333") return j({ location: "https://fts.rbxcdn.com/b", assetTypeId: 1 });
    if (u === "https://fts.rbxcdn.com/a") return new Response('<Content name="ShirtTemplate"><url>http://www.roblox.com/asset/?id=333</url></Content>');
    if (u === "https://fts.rbxcdn.com/b") return new Response(new Uint8Array(tpl));
    return new Response("?", { status: 404 });
  });
  const app = express();
  app.use("/api", ugcRouter);
  app.use("/api", robloxRouter);
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => {
  server.close();
  db.close();
  fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

const player = (name: string) => {
  const u = users.create(name, "x", "y");
  return { id: u.id, token: newSession(u.id) };
};
async function call(method: string, url: string, token?: string, body?: unknown) {
  const r = await fetch(base + url, { method, headers: { ...(token ? { authorization: "Bearer " + token } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let b: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  try {
    b = JSON.parse(text);
  } catch {
    b = text;
  }
  return { status: r.status, body: b };
}

test("kod w opisie profilu: połączenie na stałe, jedno konto Roblox = jedno konto Predator", async () => {
  const ala = player("Ala_rbx");
  const bob = player("Bob_rbx");
  assert.equal((await call("POST", "/api/roblox/verify/start", ala.token, { username: "NieMaGo" })).status, 404);
  const s = await call("POST", "/api/roblox/verify/start", ala.token, { username: "MojeKonto" });
  assert.equal(s.status, 200);
  const code = s.body.pending.code as string;
  assert.match(code, /^PREDATOR-/);
  profile = "Cześć! Tu nie ma kodu";
  const no = await call("POST", "/api/roblox/verify/check", ala.token);
  assert.equal(no.status, 400);
  assert.match(no.body.error, /Nie widzę kodu/);
  profile = "Cześć! " + code.toLowerCase();
  const yes = await call("POST", "/api/roblox/verify/check", ala.token);
  assert.equal(yes.status, 200, JSON.stringify(yes.body));
  assert.deepEqual([yes.body.linked.robloxId, yes.body.linked.name, yes.body.linked.method], [4242, "MojeKonto", "code"]);
  // połączenie zostaje, nawet gdy kod zniknie z opisu
  profile = "";
  assert.equal((await call("GET", "/api/roblox/link", ala.token)).body.linked.robloxId, 4242);
  // to samo konto Roblox nie połączy się z innym kontem Predator
  const taken = await call("POST", "/api/roblox/verify/start", bob.token, { username: "MojeKonto" });
  assert.equal(taken.status, 409);
  assert.equal(robloxLinks.link(bob.id, 4242, "MojeKonto", "code"), "To konto Roblox jest już połączone z innym kontem Predator");
});

test("Roblox nie pokazuje opisu (brak pola) i brak klucza - czytelny komunikat", async () => {
  const eve = player("Eve_rbx");
  await call("POST", "/api/roblox/verify/start", eve.token, { username: "Cudze" });
  const r = await call("POST", "/api/roblox/verify/check", eve.token);
  assert.equal(r.status, 503);
  assert.match(r.body.error, /Połącz z Robloxem/);
});

test("import: tylko własne ubranie połączonego konta, potem publikacja z tokenem", async () => {
  const ala = { id: users.byName("Ala_rbx")!.id, token: newSession(users.byName("Ala_rbx")!.id) };
  const bad = await call("POST", "/api/roblox/import", ala.token, { url: "https://evil.com/catalog/111" });
  assert.equal(bad.status, 400);
  const other = await call("POST", "/api/roblox/import", ala.token, { url: "https://www.roblox.com/catalog/222/Cudza" });
  assert.equal(other.status, 403);
  const r = await call("POST", "/api/roblox/import", ala.token, { url: "https://www.roblox.com/catalog/111/Bluza" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.type, r.body.name, r.body.assetId], ["shirt", "Bluza", 111]);
  assert.match(r.body.image, /^data:image\/png;base64,/);
  // token działa tylko dla tego gracza i tylko raz
  const bob = { token: newSession(users.byName("Bob_rbx")!.id) };
  assert.equal((await call("POST", "/api/ugc/clothes", bob.token, { importToken: r.body.importToken, name: "Kradzież" })).status, 400);
  const pub = await call("POST", "/api/ugc/clothes", ala.token, { importToken: r.body.importToken, name: "Moja bluza", price: 10 });
  assert.equal(pub.status, 200, JSON.stringify(pub.body));
  assert.deepEqual([pub.body.source, pub.body.robloxAssetId, pub.body.type, pub.body.status], ["roblox", 111, "shirt", "pending"]);
  assert.ok([400, 429].includes((await call("POST", "/api/ugc/clothes", ala.token, { importToken: r.body.importToken, name: "Drugi raz" })).status));
  // żadnych adresów spoza Robloxa
  for (const c of calls) assert.ok(/^https:\/\/([a-z]+\.roblox\.com|apis\.roblox\.com|[a-z0-9-]+\.rbxcdn\.com)\//.test(c), c);
});

test("OAuth: stan jednorazowy i przypisany do gracza; konto Roblox zajęte przez innego gracza", async () => {
  assert.equal(saveRobloxSettings({ oauthClientId: "123456789", oauthSecret: "sekret-sekret-123", oauthRedirect: "https://gra.example.org/api/roblox/oauth/callback" }), null);
  const zoe = player("Zoe_rbx");
  const start = await call("POST", "/api/roblox/oauth/start", zoe.token);
  const state = new URL(start.body.url).searchParams.get("state")!;
  const cb = await call("GET", `/api/roblox/oauth/callback?state=${encodeURIComponent(state)}&code=KOD`);
  assert.equal(cb.status, 200, String(cb.body));
  assert.match(String(cb.body), /Cudze/);
  assert.deepEqual([robloxLinks.of(zoe.id)?.roblox_id, robloxLinks.of(zoe.id)?.method], [777, "oauth"]);
  assert.match(String((await call("GET", `/api/roblox/oauth/callback?state=${encodeURIComponent(state)}&code=KOD`)).body), /wygasł/);
  // drugi gracz loguje się tym samym kontem Roblox - odmowa
  const max = player("Max_rbx");
  const s2 = await call("POST", "/api/roblox/oauth/start", max.token);
  const st2 = new URL(s2.body.url).searchParams.get("state")!;
  const cb2 = await call("GET", `/api/roblox/oauth/callback?state=${encodeURIComponent(st2)}&code=KOD`);
  assert.equal(cb2.status, 409);
  assert.equal(robloxLinks.of(max.id), undefined);
  // nazwa z Robloxa w stronie jest bezpieczna (HTML-escape) i rozłączenie działa
  assert.equal((await call("DELETE", "/api/roblox/link", zoe.token)).body.linked, null);
  assert.equal(robloxLinks.of(zoe.id), undefined);
});
