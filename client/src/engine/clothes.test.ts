import assert from "node:assert/strict";
import { test } from "node:test";
import { CATALOG, CLOTH_PRINTS, type ClothSpec } from "../../../shared/catalog.ts";
import { clothCanvas, drawLeg, drawShirtFront } from "./clothes.ts";

/** Udawane płótno 2D: zapisuje wywołania i kolory, sprawdza, że współrzędne są liczbami */
function fakeCtx() {
  const calls: string[] = [];
  const colors = new Set<string>();
  const ctx: Record<string | symbol, unknown> = {};
  const proxy: unknown = new Proxy(ctx, {
    get(t, k) {
      if (k in t) return t[k];
      return (...args: unknown[]) => {
        for (const a of args) if (typeof a === "number") assert.ok(Number.isFinite(a), `${String(k)}: zła liczba`);
        calls.push(String(k));
        if (k === "createLinearGradient" || k === "createRadialGradient") return { addColorStop: (_o: number, c: string) => colors.add(c) };
        return undefined;
      };
    },
    set(t, k, v) {
      if ((k === "fillStyle" || k === "strokeStyle") && typeof v === "string") colors.add(v.toLowerCase());
      t[k] = v;
      return true;
    },
  });
  return { ctx: proxy as CanvasRenderingContext2D, calls, colors };
}

function withFakeDocument<T>(fn: (made: ReturnType<typeof fakeCtx>[]) => T): T {
  const made: ReturnType<typeof fakeCtx>[] = [];
  const g = globalThis as { document?: unknown };
  const old = g.document;
  g.document = {
    createElement: () => ({
      width: 0,
      height: 0,
      getContext: () => {
        const f = fakeCtx();
        made.push(f);
        return f.ctx;
      },
    }),
  };
  try {
    return fn(made);
  } finally {
    g.document = old;
  }
}

test("ubrania: każda koszulka i spodnie z katalogu rysują się na płótnie modelu i miniaturce", () => {
  withFakeDocument(() => {
    for (const item of CATALOG.filter((i) => i.cloth)) {
      const c = item.cloth!;
      if (item.type === "shirt") {
        const shirt = clothCanvas("shirt", c, "#f5cd30");
        assert.equal(shirt.width, 256, item.id);
        assert.equal(shirt.height, 192, item.id);
        clothCanvas("sleeve", c, "#f5cd30");
        drawShirtFront(fakeCtx().ctx, c, 0, 0, 64, 64);
      } else {
        clothCanvas("leg", c, "#a4bd47");
        drawLeg(fakeCtx().ctx, c, "#a4bd47", 6, 0, 24, 64);
      }
    }
  });
});

test("ubrania: nadruk dokłada rysunek z przodu, a bez nadruku przód się nie zmienia", () => {
  const base: ClothSpec = { color: "#123456", accent: "#abcdef", pattern: "plain", short: true };
  const plain = fakeCtx();
  drawShirtFront(plain.ctx, base, 0, 0, 128, 128);
  const plainAgain = fakeCtx();
  drawShirtFront(plainAgain.ctx, { ...base, print: undefined, trim: undefined, sleeveColor: undefined }, 0, 0, 128, 128);
  assert.deepEqual(plainAgain.calls, plain.calls);
  for (const print of CLOTH_PRINTS) {
    const f = fakeCtx();
    drawShirtFront(f.ctx, { ...base, print }, 0, 0, 128, 128);
    assert.ok(f.calls.length > plain.calls.length + 1, print);
  }
});

test("ubrania: lamówka i rękawy w innym kolorze trafiają na tułów, rękawy i nogawki", () => {
  const spec: ClothSpec = { color: "#ffffff", accent: "#000000", pattern: "plain", trim: "#ff0000", sleeveColor: "#00ff00" };
  withFakeDocument((made) => {
    clothCanvas("shirt", spec, "#f5cd30");
    clothCanvas("sleeve", spec, "#f5cd30");
    clothCanvas("leg", { color: "#222222", accent: "#333333", pattern: "checker", trim: "#0000ff" }, "#a4bd47");
    const [torso, sleeve, leg] = made;
    assert.ok(torso.colors.has("#ff0000"));
    assert.ok(!torso.colors.has("#00ff00"));
    assert.ok(sleeve.colors.has("#00ff00") && sleeve.colors.has("#ff0000"));
    assert.ok(leg.colors.has("#0000ff"));
  });
  // krótki rękaw: dół w kolorze skóry, lamówka nad nim
  withFakeDocument((made) => {
    clothCanvas("sleeve", { ...spec, short: true }, "#f5cd30");
    assert.ok(made[0].colors.has("#f5cd30") && made[0].colors.has("#ff0000"));
  });
});

test("ubrania: rozpięta kurtka pokazuje koszulkę pod spodem, zamek ma swój kolor, spódniczka i podarte dżinsy pokazują nogi", () => {
  const jacket = fakeCtx();
  drawShirtFront(jacket.ctx, { color: "#1e1e1e", accent: "#3a3a3a", pattern: "leather", under: "#abcdef", zip: "#fedcba", print: "skate" }, 0, 0, 128, 128);
  assert.ok(jacket.colors.has("#abcdef") && jacket.colors.has("#fedcba"));
  const bomber = fakeCtx();
  drawShirtFront(bomber.ctx, { color: "#4b5320", accent: "#3a4119", pattern: "plain", zip: "#c0c6cc" }, 0, 0, 128, 128);
  assert.ok(bomber.colors.has("#c0c6cc"));
  withFakeDocument((made) => {
    clothCanvas("leg", { color: "#b71c1c", accent: "#1b1b1b", pattern: "tartan", skirt: true, tights: "#123123" }, "#a4bd47");
    clothCanvas("leg", { color: "#1b1b1b", accent: "#333333", pattern: "plain", skirt: true }, "#a4bd47");
    clothCanvas("leg", { color: "#5b7fb3", accent: "#41618f", pattern: "ripped" }, "#a4bd47");
    const [tights, bare, ripped] = made;
    assert.ok(tights.colors.has("#123123") && !tights.colors.has("#a4bd47"));
    assert.ok(bare.colors.has("#a4bd47"));
    assert.ok(ripped.colors.has("#a4bd47"));
  });
});
