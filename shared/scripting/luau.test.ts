import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import fengariModule from "fengari";
import { luaSyntaxError } from "./lua.ts";
import { fromLuau } from "./luau.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { lua, lauxlib, lualib, to_luastring, to_jsstring } = fengariModule as any;

/** tłumaczy, uruchamia i zwraca globalną zmienną "wynik" jako tekst */
function run(source: string): string {
  const L = lauxlib.luaL_newstate();
  lualib.luaL_openlibs(L);
  const code = fromLuau(source);
  assert.equal(code.split("\n").length, source.split("\n").length, "numery linii bez zmian:\n" + code);
  assert.equal(lauxlib.luaL_dostring(L, to_luastring(code)), lua.LUA_OK, code + "\n" + (lua.lua_tostring(L, -1) ? to_jsstring(lua.lua_tostring(L, -1)) : ""));
  lua.lua_getglobal(L, to_luastring("wynik"));
  const r = to_jsstring(lauxlib.luaL_tolstring(L, -1));
  lua.lua_close(L);
  return r;
}

test("Luau: przypisania złożone", () => {
  assert.equal(run(`local t = { n = 1 } local x = 10 x += 5 x -= 1 x *= 2 x //= 3 t.n += x t["n"] ^= 2\nlocal s = "a" s ..= "b" wynik = s .. math.floor(t.n)`), "ab100");
  assert.equal(run(`local x = 2 x *= 3 + 1 wynik = x`), "8");
});

test("Luau: continue w pętlach, też po lokalnych i przed return", () => {
  assert.equal(
    run(`local s = 0
for i = 1, 6 do
  local d = i
  if d % 2 == 0 then continue end
  for j = 1, 3 do if j == 2 then continue end s += 1 end
  s += d * 100
end
local k = 0
while k < 3 do k += 1 if k == 1 then continue end s += 1000 end
local r = 0
repeat r += 1 local q = r if q < 3 then continue end until r >= 3
local function f() for i = 1, 3 do if i < 3 then continue end return i end end
wynik = s + r * 10000 + f() * 100000`),
    String(6 + 900 + 2000 + 30000 + 300000),
  );
  assert.equal(run(`local continue = 3 continue = continue + 1 wynik = continue`), "4");
});

test("Luau: typy są wycinane", () => {
  assert.equal(
    run(`type Punkt = { x: number, y: number, tag: string? }
export type Lista<T> = { [number]: T }
type F = (a: number, ...string) -> (boolean, number)
local p: Punkt = { x = 1, y = 2 }
local function dodaj<T>(a: number, b: T?, ...: any): number
  return a + (b :: any)
end
local v: { [string]: number }? = nil
for i: number, w in ipairs({ 5 }) do p.x += w end
wynik = dodaj(p.x, p.y) :: number`),
    "8",
  );
});

test("Luau: tekst z {}, if w wyrażeniu, liczby", () => {
  assert.equal(run('local n = 3 wynik = `masz {n * 2} "monet" \\{x} {if n > 1 then "dużo" else "mało"}`'), 'masz 6 "monet" {x} dużo');
  assert.equal(run(`local a = if false then 1 elseif true then 2 else 3\nwynik = a + 1_000 + 0b101`), "1007");
  assert.equal(run('local t = { a = `x{({1, 2})[2]}` } wynik = t.a'), "x2");
});

test("zwykłe Lua i błędy składni zostają bez zmian", () => {
  const plain = `local t = {} function t:f(a) if a then return self end return nil end say("x: if then else")`;
  assert.equal(fromLuau(plain), plain);
  const bad = "x += ";
  assert.equal(fromLuau(bad), bad);
});

test("wszystkie przykłady ze skilli są poprawne (Luau tłumaczy się na Lua, które się kompiluje)", () => {
  const root = [path.resolve("skills"), path.resolve("..", "skills")].find((d) => fs.existsSync(d))!;
  let n = 0;
  for (const f of fs.readdirSync(root, { recursive: true }).map(String).filter((f) => f.endsWith(".md")))
    for (const m of fs.readFileSync(path.join(root, f), "utf8").matchAll(/```lua\r?\n([\s\S]*?)```/g)) {
      assert.equal(luaSyntaxError(m[1], f), null, f + "\n" + m[1]);
      n++;
    }
  assert.ok(n > 20);
});
