import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { MUSIC_LIBRARY, isLibraryMusicUrl, libraryMusicUrl } from "./music.ts";
import { isSoundLink, sanitizeAudioLight } from "./world.ts";
import { LINK_LIBRARY, SOUND_LIBRARY } from "./soundLibrary.ts";

test("biblioteka muzyki: 10 utworów, pliki są w paczce klienta", () => {
  assert.equal(MUSIC_LIBRARY.length, 10);
  assert.equal(new Set(MUSIC_LIBRARY.map((t) => t.id)).size, 10);
  assert.equal(new Set(MUSIC_LIBRARY.map((t) => t.name)).size, 10);
  const dir = [path.resolve("client", "public"), path.resolve("..", "client", "public")].find((d) => fs.existsSync(d)) ?? "";
  for (const t of MUSIC_LIBRARY) {
    assert.ok(t.name.length <= 40, t.name);
    const file = path.join(dir, libraryMusicUrl(t.id));
    assert.ok(fs.existsSync(file), file);
    assert.ok(fs.statSync(file).size > 50_000, file);
  }
});

test("biblioteka muzyki: utwór przechodzi przez sanitizeAudioLight i może być muzyką w tle", () => {
  const url = libraryMusicUrl("plac-zabaw");
  assert.ok(isLibraryMusicUrl(url));
  assert.ok(!isLibraryMusicUrl("/music/nie-ma.mp3"));
  assert.ok(!isLibraryMusicUrl("/music/../secret.mp3"));
  assert.ok(!isLibraryMusicUrl("https://example.com/music/plac-zabaw.mp3"));
  const out = sanitizeAudioLight({
    sounds: [
      { id: "a", name: "Plac zabaw", url, volume: 0.7 },
      { id: "b", name: "zły", url: "/music/nie-ma.mp3", volume: 0.7 },
    ],
    music: "Plac zabaw",
  });
  assert.deepEqual(out.sounds?.map((s) => s.url), [url]);
  // stara „muzyka w tle” jest teraz dźwiękiem, który gra od razu w pętli
  assert.equal(out.music, undefined);
  assert.equal(out.sounds?.[0].playing, true);
  assert.equal(out.sounds?.[0].looping, true);
});

test("dźwięk z linku: tylko https, właściwości playing / looping / speed przechodzą", () => {
  assert.ok(isSoundLink("https://incompetech.com/music/royalty-free/mp3-royaltyfree/Sneaky%20Snitch.mp3"));
  for (const bad of ["http://example.com/a.mp3", "javascript:alert(1)", "https://exa mple.com/a.mp3", "https://x.com/a\"b.mp3", "https://" + "a".repeat(700) + ".com/x.mp3", "ftp://x.com/a.mp3"]) assert.ok(!isSoundLink(bad), bad);
  const out = sanitizeAudioLight({
    sounds: [
      { id: "a", name: "Muzyka", url: "https://example.com/a.mp3", volume: 0.5, playing: true, looping: true, speed: 9, credit: "Autor, CC BY" },
      { id: "b", name: "zły", url: "http://example.com/a.mp3", volume: 0.5 },
    ],
  });
  assert.equal(out.sounds?.length, 1);
  assert.deepEqual({ p: out.sounds?.[0].playing, l: out.sounds?.[0].looping, s: out.sounds?.[0].speed, c: out.sounds?.[0].credit }, { p: true, l: true, s: 4, c: "Autor, CC BY" });
});

test("katalog dźwięków: unikalne id i nazwy, linki są https, utwory z linków mają autora", () => {
  assert.equal(new Set(SOUND_LIBRARY.map((t) => t.id)).size, SOUND_LIBRARY.length);
  assert.equal(new Set(SOUND_LIBRARY.map((t) => t.name)).size, SOUND_LIBRARY.length);
  for (const t of LINK_LIBRARY) {
    assert.ok(isSoundLink(t.url), t.url);
    assert.ok(t.credit && t.credit.includes("CC BY 4.0"), t.name);
    assert.ok(t.name.length <= 40);
  }
});
