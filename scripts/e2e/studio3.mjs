// E2E nowego Studia 3D v2: każda gra demo otwiera się w Studiu, przesunięcie klocka + cofnięcie, test (Uruchom), zapis i ponowne wczytanie.
// Uruchom po `npm run build`:  node --import tsx scripts/e2e/studio3.mjs [phone]   (zrzuty: SHOTS=folder)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launch, sleep } from "./cdp.mjs";
import { startServer } from "./server.mjs";
import { MINIGAMES } from "../../shared/demos/minigames.ts";
import { demoObby } from "../../shared/demos/obby.ts";
import { demoCity } from "../../shared/demos/city.ts";
import { demoArena } from "../../shared/demos/arena.ts";
import { demoKopalnia } from "../../shared/demos/kopalnia.ts";
import { demoApexShowcase } from "../../shared/demos/apexShowcase.ts";

const phone = process.argv.includes("phone");
const out = process.env.SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), "predator-studio3-"));
const DEMOS = [["Tor przeszkód", demoObby], ["Predator City", demoCity], ["Arena", demoArena], ["Kopalnia Iskier", demoKopalnia], ["Apex", demoApexShowcase], ...MINIGAMES.map((m) => [m.name, m.make])].filter(([, mk]) => { const m = mk().mode; return m === undefined || m === "3d"; });
const srv = await startServer();
const b = phone ? await launch({ width: 390, height: 844, dpr: 3, mobile: true }) : await launch();
let fails = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails++; };
const waitFor = async (expr, ms = 20000) => { for (let t = 0; t < ms; t += 250) { if (await b.ev(expr).catch(() => false)) return true; await sleep(250); } return false; };

try {
  await b.goto(srv.base + "/studionew");
  check(await waitFor(`!!window.__studio3`), "Studio startuje (/studionew)");
  for (const [name, make] of DEMOS) {
    const data = make();
    const meta = { name, description: "", maxPlayers: 8 };
    await b.ev(`(() => { const s = window.__studio3; s.go("studio", { file: { meta: ${JSON.stringify(meta)}, data: ${JSON.stringify(data)} } }); })()`);
    await sleep(500);
    const ok = await waitFor(`!!window.__studio3 && window.__studio3.ctx.doc.name === ${JSON.stringify(name)} && window.__studio3.ctx.tree.size > 20`);
    check(ok, `${name}: otwiera się w Studiu`);
    if (!ok) continue;
    const r = await b.ev(`(() => {
      const { ctx } = window.__studio3;
      const p = ctx.tree.ofClass("Part")[0];
      const before = JSON.stringify(p.vec3("Position"));
      ctx.tree.setProp(p, "Position", [p.vec3("Position")[0] + 5, p.vec3("Position")[1], p.vec3("Position")[2]]);
      const moved = JSON.stringify(p.vec3("Position")) !== before;
      const dirty = ctx.doc.dirty;
      ctx.history.undo();
      const back = JSON.stringify(ctx.tree.get(p.id).vec3("Position")) === before;
      return { moved, dirty, back };
    })()`);
    check(r.moved && r.dirty && r.back, `${name}: przesunięcie klocka, cofnięcie`);
    const play = await b.ev(`(async () => {
      const { ctx } = window.__studio3;
      const before = JSON.stringify(ctx.service("session").toWorld().parts.length);
      await ctx.run("play.server");
      await new Promise((r) => setTimeout(r, 1200));
      const running = ctx.service("playtest").state === "running";
      await ctx.run("play.stop");
      return { running, idle: ctx.service("playtest").state === "idle", same: before === JSON.stringify(ctx.service("session").toWorld().parts.length) };
    })()`);
    check(play.running && play.idle && play.same, `${name}: test z graczami (start, stop, drzewo bez zmian)`);
    const parts = await b.ev(`window.__studio3.ctx.service("session").toWorld().parts.length`);
    await b.ev(`(() => { const s = window.__studio3; const d = s.ctx.service("session").toWorld(); s.go("studio", { file: { meta: { name: "${name} (po zapisie)", description: "", maxPlayers: 8 }, data: d } }); })()`);
    const again = await waitFor(`window.__studio3 && window.__studio3.ctx.doc.name.endsWith("(po zapisie)")`);
    const parts2 = again ? await b.ev(`window.__studio3.ctx.service("session").toWorld().parts.length`) : -1;
    check(again && parts === parts2, `${name}: zapis i ponowne wczytanie (${parts} klocków)`);
    if (name === DEMOS[0][0]) await b.shot(path.join(out, (phone ? "phone-" : "pc-") + "1-obby.png"));
  }
  if (phone) check(await b.ev(`document.body.classList.contains("s3-phone")`), "układ telefonu włączony (s3-phone)");
  await b.shot(path.join(out, (phone ? "phone" : "pc") + "-koniec.png"));
  console.log("zrzuty:", out);
} finally { b.close(); await srv.stop(); }
process.exit(fails ? 1 : 0);
