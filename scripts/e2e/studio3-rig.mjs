// E2E Rig Buildera w Studiu 3D v2: wstawienie postaci, edytor postaci z podglądem, edytor animacji z osią czasu, gra (NPC), zrzuty ekranu.
// Użycie (Vite dev na wolnym porcie):  BASE=http://127.0.0.1:5391 SHOTS=folder node scripts/e2e/studio3-rig.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launch, sleep } from "./cdp.mjs";

const base = process.env.BASE ?? "http://127.0.0.1:5391";
const out = process.env.SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), "predator-rig-"));
fs.mkdirSync(out, { recursive: true });
const b = await launch({ width: 1500, height: 900 });
let fails = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails++; };
const waitFor = async (expr, ms = 30000) => { for (let t = 0; t < ms; t += 250) { if (await b.ev(expr).catch(() => false)) return true; await sleep(250); } return false; };
const S = (e) => b.ev(`(async () => { const { ctx } = window.__studio3; ${e} })()`);
try {
  await b.goto(base + "/studionew");
  check(await waitFor(`!!window.__studio3 && window.__studio3.ctx.tree.size > 5 && window.__studio3.ctx.actions.get("rig.insert")`), "Studio startuje, jest polecenie „Wstaw postać”");
  await sleep(1500);
  // 1. polecenie z argumentem wstawia rig i zaznacza go
  const r1 = await S(`
    await ctx.run("rig.insert", { name: "Strażnik", behavior: "patrol", look: { body: "robot", torso: "#c0392b" } });
    await ctx.run("rig.insert", { name: "Barman", behavior: "idle", look: { body: "slim", hair: "hair-short" } });
    const rigs = ctx.tree.ofClass("Model").filter((m) => m.children.some((c) => c.className === "Humanoid"));
    return { n: rigs.length, names: rigs.map((m) => m.name), sel: ctx.selection.instances.map((i) => i.name), tpl: ctx.tree.ofClass("CharacterTemplate").length };`);
  check(r1.n === 2 && r1.sel[0] === "Barman" && r1.tpl === 2, "Wstaw postać: 2 rigi, zaznaczony ostatni, 2 Postacie " + JSON.stringify(r1));
  await b.ev(`window.__studio3.ctx.bus.emit("panel:open", { id: "rigs" })`);
  await sleep(1200);
  await b.shot(path.join(out, "1-rigi-w-widoku-i-panel.png"));
  // 1b. przeciągnięcie kafelka z panelu Postacie na widok
  const tilePos = await S(`const t = [...document.querySelectorAll(".rg .tile")].find((x) => x.dataset.kind === "body" && x.dataset.key === "monster"); t.scrollIntoView({ block: "center" }); const r = t.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 };`);
  const nBefore = await S(`return ctx.tree.ofClass("Humanoid").length`);
  await b.mouse("mouseMoved", tilePos.x, tilePos.y, { button: "none" });
  await b.mouse("mousePressed", tilePos.x, tilePos.y);
  for (const [x, y] of [[tilePos.x - 40, tilePos.y - 20], [600, 450], [700, 520]]) { await b.mouse("mouseMoved", x, y, { buttons: 1 }); await sleep(80); }
  await b.mouse("mouseReleased", 700, 520);
  await sleep(500);
  const dropped = await S(`const hs = ctx.tree.ofClass("Humanoid"); const m = hs[hs.length - 1].parent; return { n: hs.length, name: m.name, body: ctx.tree.get(hs[hs.length - 1].str("Character")).str("Body"), pos: m.children.find((c) => c.name === "Torso").vec3("Position") };`);
  check(dropped.n === nBefore + 1 && dropped.body === "monster", "Przeciągnięcie kafelka z panelu na widok stawia postać " + JSON.stringify(dropped));
  await S(`ctx.history.undo();`);
  // 2. cofanie jednym krokiem
  const r2 = await S(`
    const before = ctx.tree.ofClass("Model").filter((m) => m.children.some((c) => c.className === "Humanoid")).length;
    ctx.history.undo();
    const after = ctx.tree.ofClass("Model").filter((m) => m.children.some((c) => c.className === "Humanoid")).length;
    ctx.history.redo();
    const again = ctx.tree.ofClass("Model").filter((m) => m.children.some((c) => c.className === "Humanoid")).length;
    return { before, after, again };`);
  check(r2.before === 2 && r2.after === 1 && r2.again === 2, "Cofnij / ponów usuwa i przywraca cały rig " + JSON.stringify(r2));
  await S(`const h = ctx.tree.ofClass("Humanoid")[0]; ctx.selection.set([h.id]); ctx.bus.emit("request:properties", { id: h.id });`);
  await sleep(800);
  await b.shot(path.join(out, "1b-humanoid-we-wlasciwosciach.png"));
  // 3. edytor postaci
  await S(`ctx.selection.set([ctx.tree.ofClass("CharacterTemplate")[0].id]); ctx.bus.emit("panel:open", { id: "character" });`);
  await sleep(2500);
  await b.shot(path.join(out, "2-edytor-postaci.png"));
  const r3 = await S(`
    const t = ctx.tree.ofClass("CharacterTemplate")[0];
    const rig = ctx.tree.ofClass("Model").find((m) => m.name === "Strażnik");
    const torso = rig.children.find((c) => c.name === "Torso");
    const sel = document.querySelector(".rg select");
    // zmiana koloru przez formularz
    const colors = [...document.querySelectorAll(".rg input[type=color]")];
    colors[1].value = "#00aa00"; colors[1].dispatchEvent(new Event("input", { bubbles: true })); colors[1].dispatchEvent(new Event("change", { bubbles: true }));
    return { tpl: t.name, torsoColor: torso.str("Color"), tplColor: t.str("TorsoColor"), hasCanvas: !!document.querySelector(".rg canvas") };`);
  check(r3.tplColor === "#00aa00" && r3.torsoColor === "#00aa00" && r3.hasCanvas, "Edytor postaci: kolor z formularza zmienia Postać i odświeża rig " + JSON.stringify(r3));
  // 4. zastosuj do wszystkich graczy
  const r4 = await S(`
    const t = ctx.tree.ofClass("CharacterTemplate")[0];
    [...document.querySelectorAll(".rg button")].find((x) => x.textContent.startsWith("Zastosuj do wszystkich graczy")).click();
    return { pc: ctx.tree.service("StarterPlayer").str("CharacterTemplate") === t.id, world: ctx.service("session").toWorld().playerCharacter === t.id };`);
  check(r4.pc && r4.world, "Zastosuj do wszystkich graczy ustawia playerCharacter " + JSON.stringify(r4));
  // 5. edytor animacji
  const r5 = await S(`
    const rs = ctx.tree.service("ReplicatedStorage");
    const sel = [...document.querySelectorAll(".rg")].length;
    ctx.bus.emit("panel:open", { id: "animation" });
    return sel;`);
  check(await waitFor(`[...document.querySelectorAll(".rg select")].some((s) => [...s.options].some((o) => o.textContent.includes("Nowa z szablonu")))`), "Panel animacji się otwiera");
  await S(`
    const root = [...document.querySelectorAll(".rg")].find((e) => e.querySelector(".tl, select option[value='']"));
    const tpl = [...document.querySelectorAll(".rg select")].find((s) => [...s.options].some((o) => o.textContent.includes("Nowa z szablonu")));
    tpl.value = "Machanie"; tpl.dispatchEvent(new Event("change", { bubbles: true }));`);
  await sleep(2500);
  const r6 = await S(`
    const clip = ctx.tree.ofClass("AnimationClip")[0];
    return { name: clip?.name, keys: clip ? (clip.get("Keyframes") || []).length : 0, tl: !!document.querySelector(".tl"), lanes: document.querySelectorAll(".tl-lane").length, diamonds: document.querySelectorAll(".tl-key").length };`);
  check(r6.name === "Machanie" && r6.keys > 1 && r6.tl && r6.lanes === 7 && r6.diamonds > 0, "Edytor animacji: oś czasu ze ścieżkami i klatkami " + JSON.stringify(r6));
  await b.shot(path.join(out, "3-edytor-animacji.png"));
  // 6. dodanie klatki, ease, cofnięcie
  const r7 = await S(`
    const clip = ctx.tree.ofClass("AnimationClip")[0];
    const n0 = clip.get("Keyframes").length;
    const lane = document.querySelectorAll(".tl-lane")[0];
    const r = lane.getBoundingClientRect();
    lane.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, clientX: r.left + 70, clientY: r.top + 10 }));
    const n1 = clip.get("Keyframes").length;
    ctx.history.undo();
    const n2 = clip.get("Keyframes").length;
    return { n0, n1, n2 };`);
  check(r7.n1 === r7.n0 + 1 && r7.n2 === r7.n0, "Podwójne kliknięcie dodaje klatkę, cofnij ją usuwa " + JSON.stringify(r7));
  // przeciągnięcie klatki myszą
  const pos = await S(`const k = document.querySelectorAll(".tl-key")[1]; const r = k.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 };`);
  const before = await S(`return JSON.stringify(ctx.tree.ofClass("AnimationClip")[0].get("Keyframes").map((k) => k.t));`);
  await b.mouse("mouseMoved", pos.x, pos.y, { button: "none" });
  await b.mouse("mousePressed", pos.x, pos.y);
  await b.mouse("mouseMoved", pos.x + 25, pos.y, { buttons: 1 });
  await b.mouse("mouseMoved", pos.x + 40, pos.y, { buttons: 1 });
  await b.mouse("mouseReleased", pos.x + 40, pos.y);
  await sleep(300);
  const after = await S(`return JSON.stringify(ctx.tree.ofClass("AnimationClip")[0].get("Keyframes").map((k) => k.t));`);
  check(before !== after, "Przeciągnięcie klatki zmienia jej czas " + before + " -> " + after);
  const r8 = await S(`
    const clip = ctx.tree.ofClass("AnimationClip")[0];
    const k0 = JSON.stringify(clip.get("Keyframes").map((k) => k.t));
    ctx.history.undo();
    return { undone: JSON.stringify(clip.get("Keyframes").map((k) => k.t)) !== k0 };`);
  check(r8.undone, "Cofnięcie przeciągnięcia to jeden krok");
  await S(`ctx.history.redo();`);
  // odtwarzanie
  const r9 = await S(`
    const btn = [...document.querySelectorAll(".rg button")].find((x) => x.textContent.includes("Odtwórz"));
    btn.click();
    await new Promise((r) => setTimeout(r, 700));
    const label = [...document.querySelectorAll(".rg .hint")].map((e) => e.textContent).find((t) => /\\/ /.test(t) && /s$/.test(t));
    return label;`);
  check(!!r9 && !r9.startsWith("0.00"), "Odtwarzanie przesuwa czas: " + r9);
  await b.shot(path.join(out, "4-odtwarzanie.png"));
  // 7. przypisanie do rigu i gra
  const r10 = await S(`
    const clip = ctx.tree.ofClass("AnimationClip")[0];
    const rig = ctx.tree.ofClass("Model").find((m) => m.name === "Strażnik");
    const hum = rig.children.find((c) => c.className === "Humanoid");
    ctx.tree.setProp(hum, "WalkAnim", clip.id);
    ctx.tree.setProp(hum, "IdleAnim", clip.id);
    const w = ctx.service("session").toWorld();
    const npc = w.parts.find((p) => p.kind === "npc" && p.name === "Strażnik");
    return { npc: !!npc, anim: npc?.animId === clip.id, hp: npc?.npcHp, char: !!w.characters.find((c) => c.id === npc?.characterId), scripts: w.scripts.filter((s) => s.name.startsWith("Ruch:")).length, ease: JSON.stringify(w.animations[0].keyframes.map((k) => k.ease)) };`);
  check(r10.npc && r10.anim && r10.char && r10.scripts === 1, "Świat gry: rig = NPC z postacią, animacją i skryptem ruchu " + JSON.stringify(r10));
  const play = await S(`
    await ctx.run("play.server");
    await new Promise((r) => setTimeout(r, 2500));
    const running = ctx.service("playtest").state;
    const errs = ctx.output.lines.filter((l) => l.level === "error").map((l) => l.text);
    await b_shot();
    return { running, errs };`.replace("await b_shot();", ""));
  check(play.running === "running" && play.errs.length === 0, "Uruchom grę z rigami (serwer + gracz) bez błędów " + JSON.stringify(play));
  await sleep(1500);
  await b.shot(path.join(out, "5-gra-uruchomiona.png"));
  await S(`await ctx.run("play.stop");`);
  check(!b.logs.some((l) => l.startsWith("WYJATEK")), "Brak wyjątków w konsoli strony" + (b.logs.filter((l) => l.startsWith("WYJATEK")).slice(0, 3).join(" | ")));
} catch (e) {
  console.log("BŁĄD: " + e.stack);
  fails++;
} finally {
  b.close();
}
console.log(`zrzuty: ${out}`);
process.exit(fails ? 1 : 0);
