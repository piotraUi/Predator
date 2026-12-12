import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { buildPrompt, claudeAccess, claudeAllowed, claudeChat, claudePing, claudeReady, claudeUsers, extractJson, findLoginUrl, refreshClaude, toParts, transcript } from "./claudeCode.ts";
import { db, users } from "./db.ts";
import { settings } from "./settings.ts";

test("adres logowania z tekstu programu (także w hiperłączu terminala)", () => {
  const plain = "Opening browser to sign in…\nIf the browser didn't open, visit: https://claude.ai/oauth/authorize?code=true&client_id=x&state=y\nPaste code here >";
  assert.equal(findLoginUrl(plain), "https://claude.ai/oauth/authorize?code=true&client_id=x&state=y");
  const link = "visit:\n\x1b]8;;https://claude.ai/oauth/authorize?a=1\x07https://claude.ai/oauth/authorize?a=1\x1b]8;;\x07\nPaste";
  assert.equal(findLoginUrl(link), "https://claude.ai/oauth/authorize?a=1");
  assert.equal(findLoginUrl("nic tu nie ma"), "");
});

test("JSON z odpowiedzi: także w bloku kodu albo z dopiskiem", () => {
  assert.deepEqual(extractJson('{"text":"a","calls":[]}'), { text: "a", calls: [] });
  assert.deepEqual(extractJson('```json\n{"text":"a","calls":[]}\n```'), { text: "a", calls: [] });
  assert.deepEqual(extractJson('Proszę: {"text":"b","calls":[]} gotowe'), { text: "b", calls: [] });
  assert.throws(() => extractJson("sam tekst"));
});

test("odpowiedź -> części Gemini; błędne narzędzia są zgłaszane", () => {
  const ok = toParts({ text: "Buduję", calls: [{ name: "get_overview", args: {} }] });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.parts[0].text, "Buduję");
  assert.equal(ok.parts[1].functionCall!.name, "get_overview");
  const bad = toParts({ text: "", calls: [{ name: "nie_ma_takiego", args: {} }] });
  assert.equal(bad.parts.length, 0);
  assert.match(bad.errors[0], /nieznane narzędzie/);
  assert.equal(toParts({}).parts[0].text, "...");
});

test("rozmowa i prompt zawierają polecenie, wyniki i listę narzędzi", () => {
  const convo = [
    { role: "user" as const, parts: [{ text: "Zbuduj dom" }] },
    { role: "model" as const, parts: [{ text: "Sprawdzam." }, { functionCall: { name: "get_overview", args: {} } }] },
    { role: "user" as const, parts: [{ functionResponse: { name: "get_overview", response: { parts: 3 } } }] },
  ];
  const t = transcript(convo);
  assert.match(t, /\[UŻYTKOWNIK\]\nZbuduj dom/);
  assert.match(t, /\[ASYSTENT wywołał get_overview\]/);
  assert.match(t, /\[WYNIK NARZĘDZIA get_overview\]\n\{"parts":3\}/);
  const p = buildPrompt(convo, "3d", "Ola");
  assert.match(p, /### create_parts/);
  assert.match(p, /FORMAT ODPOWIEDZI/);
  assert.ok(buildPrompt(convo, "3d", "Ola", "POPRAW TO").includes("POPRAW TO"));
});

test("Claude Code przez program: gotowość, dostęp wskazanych osób, krok asystenta", async () => {
  // udawany program `claude`
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fake-claude-"));
  const js = path.join(dir, "fake.mjs");
  fs.writeFileSync(
    js,
    `const a = process.argv.slice(2);
if (a[0] === "--version") console.log("9.9.9 (Claude Code)");
else if (a[0] === "auth" && a[1] === "status") console.log(JSON.stringify({ loggedIn: true, authMethod: "claude.ai", email: "a@b.c" }));
else if (a.includes("-p")) {
  let s = ""; process.stdin.on("data", (d) => (s += d)); process.stdin.on("end", () => {
    const calls = s.includes("[WYNIK NARZĘDZIA") ? [] : [{ name: "get_overview", args: {} }, { name: "zmyslone", args: {} }];
    const out = /popraw je/.test(s) ? { text: "Gotowe", calls: [{ name: "get_overview", args: {} }] } : { text: "Patrzę", calls };
    console.log(JSON.stringify({ is_error: false, result: JSON.stringify(out), structured_output: out, usage: { input_tokens: 10, output_tokens: 5 } }));
  });
}`,
  );
  const bin = path.join(dir, process.platform === "win32" ? "claude.cmd" : "claude");
  fs.writeFileSync(bin, process.platform === "win32" ? `@node "${js}" %*\r\n` : `#!/bin/sh\nexec node "${js}" "$@"\n`, { mode: 0o755 });
  const prev = process.env.CLAUDE_BIN;
  process.env.CLAUDE_BIN = bin;
  const created: number[] = [];
  const mk = (name: string) => {
    const u = users.create(name, "x", "y");
    created.push(u.id);
    return { id: u.id, username: name };
  };
  try {
    settings.set("claude_enabled", "0");
    const info = await refreshClaude(true);
    assert.equal(info.installed, true);
    assert.equal(info.loggedIn, true);
    assert.equal(claudeReady(), false, "wyłączony przez admina");

    settings.set("claude_enabled", "1");
    assert.equal(claudeReady(), true);
    const kuba = mk("kuba_claude_test");
    const ola = mk("ola_claude_test");
    settings.set("claude_access", "selected");
    assert.equal(claudeAccess(), "selected");
    assert.equal(claudeAllowed(kuba), false, "tylko wskazane osoby");
    claudeUsers.add(kuba.id);
    assert.equal(claudeAllowed(kuba), true);
    assert.equal(claudeAllowed(ola), false);
    settings.set("claude_access", "all");
    assert.equal(claudeAllowed(ola), true);
    claudeUsers.remove(kuba.id);

    // błędne narzędzie "zmyslone" -> program dostaje prośbę o poprawkę i odpowiada poprawnie
    const r = await claudeChat([{ role: "user", parts: [{ text: "Zbuduj dom" }] }], "3d", "Kuba");
    assert.equal(r.tokens, 30);
    assert.deepEqual(r.parts.map((p) => p.functionCall?.name ?? p.text), ["Gotowe", "get_overview"]);

    const ping = await claudePing();
    assert.equal(ping.ok, true, ping.error ?? "");
  } finally {
    settings.set("claude_enabled", null);
    settings.set("claude_access", null);
    for (const id of created) db.prepare("DELETE FROM users WHERE id = ?").run(id);
    if (prev === undefined) delete process.env.CLAUDE_BIN;
    else process.env.CLAUDE_BIN = prev;
    await refreshClaude(true);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
