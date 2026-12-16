// Import ubrań z Robloxa i logowanie OAuth - z podstawionym fetch (bez prawdziwej sieci).
import assert from "node:assert/strict";
import { test } from "node:test";
import { encodePng } from "./pngSheet.ts";
import {
  authorizeUrl,
  checkTemplatePng,
  descriptionHasCode,
  importClothing,
  isRobloxCdn,
  lz4Block,
  newVerifyCode,
  oauthIdentity,
  pkcePair,
  RateLimit,
  RobloxError,
  safeFetch,
  templateIdFromModel,
  userDescription,
  type Fetcher,
} from "./robloxCore.ts";
import { TEMPLATE_H, TEMPLATE_W, VERIFY_CODE_RE } from "../../shared/ugcCloth.ts";
import crypto from "node:crypto";

/** szablon PNG: kolorowe pole przodu tułowia, reszta przezroczysta */
function templatePng(w = TEMPLATE_W, h = TEMPLATE_H, fill = true): Buffer {
  const data = new Uint8Array(w * h * 4);
  if (fill) for (let y = 74; y < Math.min(h, 202); y++) for (let x = 231; x < Math.min(w, 359); x++) data.set([200, 30, 30, 255], (y * w + x) * 4);
  return encodePng({ w, h, data }, true);
}

const SHIRT_XML = `<roblox xmlns:xmime="http://www.w3.org/2005/05/xmlmime" version="4">
  <Item class="Shirt" referent="RBX0"><Properties>
    <Content name="ShirtTemplate"><url>http://www.roblox.com/asset/?id=5550001</url></Content>
    <string name="Name">Shirt</string>
  </Properties></Item></roblox>`;

interface Call { url: string; init: RequestInit }
/** udawany Roblox: mapa adres -> odpowiedź */
function fakeRoblox(routes: Record<string, () => Response>): { f: Fetcher; calls: Call[] } {
  const calls: Call[] = [];
  const f: Fetcher = async (url, init) => {
    calls.push({ url, init });
    const key = url.split("?")[0];
    const r = routes[key] ?? routes[url];
    if (!r) return new Response("not found", { status: 404 });
    return r();
  };
  return { f, calls };
}
const json = (o: unknown, status = 200) => () => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
const bin = (b: Buffer | string) => () => new Response(typeof b === "string" ? b : new Uint8Array(b), { status: 200 });

const CDN1 = "https://fts.rbxcdn.com/v2/sc5/aaa";
const CDN2 = "https://c3.rbxcdn.com/bbb";
const baseRoutes = (creator: Record<string, unknown>, extra: Record<string, () => Response> = {}) => ({
  "https://economy.roblox.com/v2/assets/111/details": json({ Name: "Moja kurtka", AssetTypeId: 11, Creator: creator }),
  "https://assetdelivery.roblox.com/v1/assetId/111": json({ location: CDN1, assetTypeId: 11 }),
  "https://assetdelivery.roblox.com/v1/assetId/5550001": json({ location: CDN2, assetTypeId: 1 }),
  [CDN1]: bin(SHIRT_XML),
  [CDN2]: bin(templatePng()),
  ...extra,
});

test("import: własne ubranie (twórca = połączone konto)", async () => {
  const { f, calls } = fakeRoblox(baseRoutes({ CreatorType: "User", CreatorTargetId: 42, Id: 42 }));
  const r = await importClothing(f, { assetId: 111, robloxUserId: 42, apiKey: "" });
  assert.equal(r.type, "shirt");
  assert.equal(r.name, "Moja kurtka");
  assert.equal(r.templateId, 5550001);
  assert.ok(checkTemplatePng(r.png).ok);
  // tylko stałe hosty Robloxa, przekierowania wyłączone (sami sprawdzamy dokąd)
  for (const c of calls) {
    assert.ok(/^https:\/\/(economy|assetdelivery)\.roblox\.com\/|^https:\/\/[a-z0-9-]+\.rbxcdn\.com\//.test(c.url), c.url);
    assert.equal(c.init.redirect, "manual");
  }
});

test("import: cudze ubranie jest odrzucane, ubranie grupy - tylko dla właściciela grupy", async () => {
  const other = fakeRoblox(baseRoutes({ CreatorType: "User", CreatorTargetId: 7 }));
  await assert.rejects(importClothing(other.f, { assetId: 111, robloxUserId: 42, apiKey: "" }), (e: RobloxError) => e.status === 403 && /nie jest twoje/.test(e.message));
  // nic nie zostało pobrane z asset delivery
  assert.ok(!other.calls.some((c) => c.url.includes("assetdelivery")));
  const group = fakeRoblox(baseRoutes({ CreatorType: "Group", CreatorTargetId: 900 }, { "https://groups.roblox.com/v1/groups/900": json({ id: 900, owner: { userId: 42 } }) }));
  assert.equal((await importClothing(group.f, { assetId: 111, robloxUserId: 42, apiKey: "" })).type, "shirt");
  const notOwner = fakeRoblox(baseRoutes({ CreatorType: "Group", CreatorTargetId: 900 }, { "https://groups.roblox.com/v1/groups/900": json({ id: 900, owner: { userId: 5 } }) }));
  await assert.rejects(importClothing(notOwner.f, { assetId: 111, robloxUserId: 42, apiKey: "" }), (e: RobloxError) => e.status === 403);
});

test("import: inne typy przedmiotów, brak przedmiotu", async () => {
  const tshirt = fakeRoblox({ "https://economy.roblox.com/v2/assets/111/details": json({ Name: "T", AssetTypeId: 2, Creator: { CreatorType: "User", CreatorTargetId: 42 } }) });
  await assert.rejects(importClothing(tshirt.f, { assetId: 111, robloxUserId: 42, apiKey: "" }), /T-shirt/);
  const hat = fakeRoblox({ "https://economy.roblox.com/v2/assets/111/details": json({ Name: "Czapka", AssetTypeId: 8, Creator: { CreatorType: "User", CreatorTargetId: 42 } }) });
  await assert.rejects(importClothing(hat.f, { assetId: 111, robloxUserId: 42, apiKey: "" }), /nie jest klasyczna koszulka/);
  const none = fakeRoblox({});
  await assert.rejects(importClothing(none.f, { assetId: 111, robloxUserId: 42, apiKey: "" }), (e: RobloxError) => e.status === 404);
});

test("import: asset delivery wymaga logowania - bez klucza czytelny komunikat, z kluczem Open Cloud", async () => {
  const locked = fakeRoblox(baseRoutes({ CreatorType: "User", CreatorTargetId: 42 }, { "https://assetdelivery.roblox.com/v1/assetId/111": json({ errors: [{ message: "Authentication required" }] }, 401) }));
  await assert.rejects(importClothing(locked.f, { assetId: 111, robloxUserId: 42, apiKey: "" }), (e: RobloxError) => e.needsKey && /klucza API/.test(e.message) && /wgraj plik szablonu/.test(e.message));
  const KEY = "test-key-" + "x".repeat(30);
  const keyed = fakeRoblox({
    ...baseRoutes({ CreatorType: "User", CreatorTargetId: 42 }),
    "https://apis.roblox.com/asset-delivery-api/v1/assetId/111": json({ location: CDN1, assetTypeId: 11 }),
    "https://apis.roblox.com/asset-delivery-api/v1/assetId/5550001": json({ location: CDN2, assetTypeId: 1 }),
  });
  await importClothing(keyed.f, { assetId: 111, robloxUserId: 42, apiKey: KEY });
  for (const c of keyed.calls) {
    const h = (c.init.headers ?? {}) as Record<string, string>;
    // klucz tylko do apis.roblox.com, nigdy do CDN ani innych hostów
    if (c.url.startsWith("https://apis.roblox.com/")) assert.equal(h["x-api-key"], KEY);
    else assert.equal(h["x-api-key"], undefined, c.url);
  }
  const badKey = fakeRoblox({ ...baseRoutes({ CreatorType: "User", CreatorTargetId: 42 }), "https://apis.roblox.com/asset-delivery-api/v1/assetId/111": json({}, 403) });
  await assert.rejects(importClothing(badKey.f, { assetId: 111, robloxUserId: 42, apiKey: KEY }), (e: RobloxError) => e.needsKey && /legacy-asset/.test(e.message));
});

test("import: adres pliku spoza CDN Robloxa i przekierowania w obce miejsca są odrzucane", async () => {
  const evilLoc = fakeRoblox(baseRoutes({ CreatorType: "User", CreatorTargetId: 42 }, { "https://assetdelivery.roblox.com/v1/assetId/111": json({ location: "http://169.254.169.254/latest/meta-data" }) }));
  await assert.rejects(importClothing(evilLoc.f, { assetId: 111, robloxUserId: 42, apiKey: "" }), /nieznany adres/);
  assert.ok(!evilLoc.calls.some((c) => c.url.includes("169.254")));
  const redirect = fakeRoblox(
    baseRoutes({ CreatorType: "User", CreatorTargetId: 42 }, { [CDN1]: () => new Response(null, { status: 302, headers: { location: "https://evil.example.com/x" } }) }),
  );
  await assert.rejects(importClothing(redirect.f, { assetId: 111, robloxUserId: 42, apiKey: "" }), /przekierował/);
  assert.ok(!redirect.calls.some((c) => c.url.includes("evil")));
  // przekierowanie do innego serwera CDN Robloxa jest w porządku
  const cdnHop = fakeRoblox(baseRoutes({ CreatorType: "User", CreatorTargetId: 42 }, { [CDN1]: () => new Response(null, { status: 302, headers: { location: "https://t1.rbxcdn.com/zzz" } }), "https://t1.rbxcdn.com/zzz": bin(SHIRT_XML) }));
  assert.equal((await importClothing(cdnHop.f, { assetId: 111, robloxUserId: 42, apiKey: "" })).templateId, 5550001);
  await assert.rejects(safeFetch(async () => new Response("x"), "https://example.com/"), /Niedozwolony/);
  await assert.rejects(safeFetch(async () => new Response("x"), "http://users.roblox.com/v1/users/1"), /Niedozwolony/);
  assert.ok(isRobloxCdn("https://c0.rbxcdn.com/a") && !isRobloxCdn("https://rbxcdn.com.evil.io/a") && !isRobloxCdn("http://c0.rbxcdn.com/a") && !isRobloxCdn("https://a.b.rbxcdn.com/x"));
});

test("import: zły szablon (wymiary, rozmiar pliku)", async () => {
  const small = fakeRoblox(baseRoutes({ CreatorType: "User", CreatorTargetId: 42 }, { [CDN2]: bin(templatePng(128, 128)) }));
  await assert.rejects(importClothing(small.f, { assetId: 111, robloxUserId: 42, apiKey: "" }), /585x559/);
  const huge = fakeRoblox(baseRoutes({ CreatorType: "User", CreatorTargetId: 42 }, { [CDN2]: bin(Buffer.alloc(1_100_000, 1)) }));
  await assert.rejects(importClothing(huge.f, { assetId: 111, robloxUserId: 42, apiKey: "" }), /za duży/);
});

test("szablon PNG: sprawdzanie i czysty plik", () => {
  assert.ok(checkTemplatePng(templatePng()).ok);
  assert.match((checkTemplatePng(templatePng(586, 559)) as { error: string }).error, /585x559/);
  assert.match((checkTemplatePng(Buffer.from("GIF89a....")) as { error: string }).error, /PNG/);
  assert.match((checkTemplatePng(templatePng(TEMPLATE_W, TEMPLATE_H, false)) as { error: string }).error, /pusty/);
  assert.match((checkTemplatePng(Buffer.alloc(0)) as { error: string }).error, /Pusty/);
  // dodatkowe bloki (np. tekst) znikają - serwer zapisuje obrazek zakodowany od nowa
  const png = templatePng();
  const withText = Buffer.concat([png.subarray(0, 33), Buffer.from([0, 0, 0, 4]), Buffer.from("tEXtabcd"), Buffer.from([0, 0, 0, 0]), png.subarray(33)]);
  const r = checkTemplatePng(withText);
  assert.ok(r.ok && !r.png.includes(Buffer.from("tEXt")));
});

test("plik ubrania: numer szablonu z XML i z binarnego .rbxm (LZ4)", () => {
  assert.equal(templateIdFromModel(Buffer.from(SHIRT_XML), "shirt"), 5550001);
  assert.equal(templateIdFromModel(Buffer.from(SHIRT_XML.replace("ShirtTemplate", "PantsTemplate").replace("Shirt", "Pants")), "pants"), 5550001);
  assert.equal(templateIdFromModel(Buffer.from(`<Content name="ShirtTemplate"><url>rbxassetid://98765</url></Content>`), "shirt"), 98765);
  assert.equal(templateIdFromModel(Buffer.from("<roblox></roblox>"), "shirt"), 0);
  assert.equal(lz4Block(Buffer.from([0x50, ...Buffer.from("hello")]), 5).toString(), "hello");
  assert.equal(lz4Block(Buffer.from([0x32, ...Buffer.from("abc"), 3, 0]), 9).toString(), "abcabcabc");
  // binarny: nagłówek 32 bajty, blok PROP skompresowany LZ4 (same literały)
  const text = Buffer.from("ShirtTemplate\0rbxassetid://424242");
  const lz = Buffer.concat([Buffer.from([0xf0, text.length - 15]), text]);
  const head = Buffer.alloc(16);
  head.write("PROP", 0, "latin1");
  head.writeUInt32LE(lz.length, 4);
  head.writeUInt32LE(text.length, 8);
  const end = Buffer.alloc(16);
  end.write("END\0", 0, "latin1");
  const file = Buffer.concat([Buffer.from("<roblox!"), Buffer.alloc(24), head, lz, end]);
  assert.equal(templateIdFromModel(file, "shirt"), 424242);
});

test("opis profilu: kod weryfikacji", async () => {
  for (let i = 0; i < 20; i++) assert.match(newVerifyCode(), VERIFY_CODE_RE);
  assert.ok(descriptionHasCode("Hej! predator-abcd efgh mój kod", "PREDATOR-ABCDEFGH"));
  assert.ok(!descriptionHasCode("PREDATOR-ABCDEFGX", "PREDATOR-ABCDEFGH"));
  const { f } = fakeRoblox({ "https://users.roblox.com/v1/users/42": json({ id: 42, name: "a", description: "kod PREDATOR-ABCDEFGH" }) });
  assert.match(String(await userDescription(f, 42)), /PREDATOR-ABCDEFGH/);
  // stary adres bez opisu -> Open Cloud z kluczem (pole about)
  const cloud = fakeRoblox({ "https://users.roblox.com/v1/users/42": json({ id: 42 }), "https://apis.roblox.com/cloud/v2/users/42": json({ about: "PREDATOR-ABCDEFGH" }) });
  assert.match(String(await userDescription(cloud.f, 42, "key-" + "x".repeat(30))), /PREDATOR/);
  // bez pola description i bez klucza - nie da się odczytać (null), a nie "pusty opis"
  assert.equal(await userDescription(cloud.f, 42), null);
  const empty = fakeRoblox({ "https://users.roblox.com/v1/users/42": json({ id: 42 }), "https://apis.roblox.com/cloud/v2/users/42": json({ id: "42" }) });
  assert.equal(await userDescription(empty.f, 42, "key-" + "x".repeat(30)), "");
});

test("OAuth: adres logowania z PKCE i stanem, wymiana kodu, token unieważniony od razu", async () => {
  const cfg = { clientId: "1234567890", clientSecret: "sekret-sekret", redirectUri: "https://example.org/api/roblox/oauth/callback" };
  const { verifier, challenge } = pkcePair();
  assert.equal(challenge, crypto.createHash("sha256").update(verifier).digest("base64url"));
  const u = new URL(authorizeUrl(cfg, "STATE1", challenge));
  assert.equal(u.origin + u.pathname, "https://apis.roblox.com/oauth/v1/authorize");
  assert.equal(u.searchParams.get("client_id"), cfg.clientId);
  assert.equal(u.searchParams.get("redirect_uri"), cfg.redirectUri);
  assert.equal(u.searchParams.get("scope"), "openid profile");
  assert.equal(u.searchParams.get("response_type"), "code");
  assert.equal(u.searchParams.get("state"), "STATE1");
  assert.equal(u.searchParams.get("code_challenge_method"), "S256");
  assert.ok(!u.toString().includes(cfg.clientSecret));

  const { f, calls } = fakeRoblox({
    "https://apis.roblox.com/oauth/v1/token": json({ access_token: "AT", refresh_token: "RT", token_type: "Bearer" }),
    "https://apis.roblox.com/oauth/v1/userinfo": json({ sub: "4242", preferred_username: "Gracz_1", name: "Gracz" }),
    "https://apis.roblox.com/oauth/v1/token/revoke": json({}),
  });
  assert.deepEqual(await oauthIdentity(f, cfg, "CODE", verifier), { id: 4242, name: "Gracz_1" });
  const tok = calls.find((c) => c.url.endsWith("/oauth/v1/token"))!;
  const body = new URLSearchParams(String(tok.init.body));
  assert.equal(body.get("grant_type"), "authorization_code");
  assert.equal(body.get("code"), "CODE");
  assert.equal(body.get("code_verifier"), verifier);
  assert.equal((tok.init.headers as Record<string, string>).authorization, "Basic " + Buffer.from("1234567890:sekret-sekret").toString("base64"));
  assert.equal((calls.find((c) => c.url.endsWith("/userinfo"))!.init.headers as Record<string, string>).authorization, "Bearer AT");
  await new Promise((r) => setTimeout(r, 20));
  const revoked = calls.filter((c) => c.url.endsWith("/revoke")).map((c) => new URLSearchParams(String(c.init.body)).get("token"));
  assert.deepEqual(revoked.sort(), ["AT", "RT"]);

  const bad = fakeRoblox({ "https://apis.roblox.com/oauth/v1/token": json({ error: "invalid_grant" }, 400) });
  await assert.rejects(oauthIdentity(bad.f, cfg, "OLD", verifier), /kod wygasł/);
});

test("limit zapytań", () => {
  const l = new RateLimit(2, 1000);
  assert.ok(l.take("a", 0) && l.take("a", 10));
  assert.ok(!l.take("a", 20));
  assert.ok(l.take("b", 20));
  assert.ok(l.take("a", 1500));
});
