import { test } from "node:test";
import assert from "node:assert/strict";
import { isVideoId, letterbox, syncPlayback, videoEnded, videoIdFrom, videoMsg, videoPath, videoPosition, videoVolume, type ScreenVideoState } from "./video.ts";

test("film: tylko bezpieczne id i adres na naszym serwerze", () => {
  for (const ok of ["film4", "piotr-w-kosmosie-1", "a"]) assert.ok(isVideoId(ok), ok);
  for (const bad of ["", "../data", "https://zly.pl/x.mp4", "Film", "a/b", "-x", "a.mp4", "x".repeat(49), 5, null]) assert.ok(!isVideoId(bad), String(bad));
  assert.equal(videoPath("film4"), "/filmy/film4.mp4");
  assert.equal(videoPath("//zly.pl/x"), "");
});

test("film: pozycja, pauza, pętla i koniec", () => {
  const s: ScreenVideoState = { video: "f", startAt: 1000, pausedAt: null, duration: 100, loop: false };
  assert.equal(videoPosition(s, 11_000), 10);
  assert.equal(videoPosition(s, 500), 0);
  assert.equal(videoPosition(s, 1_000_000), 100);
  assert.ok(videoEnded(s, 101_000 + 1));
  assert.ok(!videoEnded(s, 50_000));
  assert.equal(videoPosition({ ...s, loop: true }, 111_000), 10);
  assert.equal(videoPosition({ ...s, pausedAt: 42 }, 999_999), 42);
  const m = videoMsg("Ekran", { ...s, pausedAt: 42 }, 0);
  assert.deepEqual(m, { part: "Ekran", video: "f", t: 42, paused: true, dur: 100, loop: false });
  assert.deepEqual(videoMsg("Ekran", null, 0), { part: "Ekran" });
  // skończony film jest zatrzymany na końcu
  assert.equal(videoMsg("E", s, 200_000).paused, true);
});

test("film: synchronizacja - duży rozjazd przeskakuje, mały dogania tempem", () => {
  assert.deepEqual(syncPlayback(10, 10.03), { seek: null, rate: 1 });
  assert.deepEqual(syncPlayback(10, 14), { seek: 14, rate: 1 });
  assert.deepEqual(syncPlayback(NaN, 3), { seek: 3, rate: 1 });
  const ahead = syncPlayback(10.5, 10);
  assert.equal(ahead.seek, null);
  assert.ok(ahead.rate < 1 && ahead.rate >= 0.95);
  const behind = syncPlayback(10, 10.6);
  assert.ok(behind.rate > 1 && behind.rate <= 1.05);
});

test("film: głośność z odległością i obraz bez rozciągania", () => {
  assert.equal(videoVolume(10, 60), 1);
  assert.equal(videoVolume(130, 60), 0);
  const mid = videoVolume(90, 60);
  assert.ok(mid > 0 && mid < 1);
  assert.deepEqual(letterbox(32, 18, 1920, 1080), [32, 18]);
  assert.deepEqual(letterbox(32, 18, 1000, 1000), [18, 18]);
  assert.deepEqual(letterbox(32, 10, 1920, 1080), [10 * (1920 / 1080), 10]);
  assert.deepEqual(letterbox(32, 18, 0, 0), [32, 18]);
});

test("film: id z tytułu", () => {
  assert.equal(videoIdFrom("Piotr w kosmosie – odc. 1"), "piotr-w-kosmosie-odc-1");
  assert.equal(videoIdFrom("Predator – część 2!"), "predator-czesc-2");
  assert.equal(videoIdFrom("???"), "film");
  assert.ok(isVideoId(videoIdFrom("Żółć " + "x".repeat(80))));
});
