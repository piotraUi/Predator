import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { MUSIC_LIBRARY, isLibraryMusicUrl, libraryMusicUrl } from "./music.ts";
import { sanitizeAudioLight } from "./world.ts";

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
  assert.equal(out.music, "Plac zabaw");
});
