import assert from "node:assert/strict";
import { test } from "node:test";
import { CATALOG } from "../../../shared/catalog.ts";
import { WEAR_META } from "./wearData.ts";

test("modele dodatków: każda fryzura, czapka, rzecz na plecy, na szyję i przy twarzy ma gładki model z Blendera", () => {
  const missing = CATALOG.filter((i) => ["hair", "hat", "back", "neck", "acc"].includes(i.type) && i.id !== "none")
    .map((i) => `${i.type}:${i.id}`)
    .filter((key) => !WEAR_META[key]?.length);
  assert.deepEqual(missing, [], "brak modeli - uruchom art/avatar/build_wearables.py w Blenderze");
  // każda część ma wierzchołki i trójkąty, a kolor to "hair" albo #rrggbb
  for (const [key, parts] of Object.entries(WEAR_META))
    for (const p of parts) {
      assert.ok(p.v[1] > 0 && p.i[1] > 0 && p.i[1] % 3 === 0, key);
      assert.ok(p.c === "hair" || /^#[0-9a-f]{6}$/i.test(p.c), `${key}: ${p.c}`);
    }
});
