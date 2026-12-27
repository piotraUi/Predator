// Dźwięki, muzyka i mowa w grach 3D (skrypty: playSound, setMusic, speak).
import { onVolume, volume } from "../volume.ts";
import type { WorldSound } from "../../../shared/types.ts";
import { getServerUrl } from "../api.ts";

/** pliki z serwera (/game-assets/...) - w aplikacji .exe / APK strona nie jest na serwerze;
 *  wbudowana muzyka (/music/...) jest w paczce klienta, więc gra też bez serwera */
export function assetUrl(url: string) {
  if (url.startsWith("/music/")) return import.meta.env.BASE_URL + url.slice(1);
  if (!url.startsWith("/game-assets/")) return url;
  const base = getServerUrl();
  return base ? base.replace(/\/$/, "") + url : url;
}

export class GameAudio {
  private sounds = new Map<string, WorldSound>();
  private music: HTMLAudioElement | null = null;
  private musicName = "";
  private pendingMusic = false;
  private readonly unlock = () => {
    if (this.pendingMusic) this.music?.play().then(() => (this.pendingMusic = false), () => {});
    if (this.pendingAmbient) {
      this.pendingAmbient = false;
      for (const a of this.ambient) a.play().catch(() => {});
    }
  };

  /** dźwięki z ustawieniem „gra od razu” (muzyka w tle, ambient) */
  private ambient: HTMLAudioElement[] = [];

  constructor(sounds: WorldSound[] = [], music?: string) {
    for (const s of sounds) this.sounds.set(s.name, s);
    window.addEventListener("pointerdown", this.unlock);
    this.offVolume = onVolume(() => {
      for (const a of this.ambient) a.volume = (this.base.get(a) ?? 1) * volume;
      if (this.music) this.music.volume = (this.base.get(this.music) ?? 1) * volume;
    });
    window.addEventListener("keydown", this.unlock);
    // stare gry: pole „music” = dźwięk grający od razu w pętli
    for (const s of sounds) {
      // dźwięk przestrzenny z klocka (Sound w klocku, Studio 3D v2) gra w Apex z miejsca klocka (spatialAudio.ts), nie w tle
      if (s.at) continue;
      if (!(s.playing || (music && s.name === music))) continue;
      const a = this.make(s, s.looping ?? (music === s.name));
      this.ambient.push(a);
      // przeglądarki grają dźwięk dopiero po pierwszym kliknięciu / klawiszu
      a.play().catch(() => (this.pendingAmbient = true));
    }
  }

  private pendingAmbient = false;
  /** głośność dźwięku z gry, przed suwakiem gracza */
  private base = new WeakMap<HTMLAudioElement, number>();
  private offVolume: () => void;

  private make(s: WorldSound, loop: boolean) {
    const a = new Audio(assetUrl(s.url));
    a.loop = loop;
    this.setBase(a, s.volume);
    if (s.speed) a.playbackRate = s.speed;
    return a;
  }

  play(name: string) {
    const s = this.sounds.get(name);
    if (!s) return;
    const a = this.make(s, false);
    a.play().catch(() => {});
  }

  setMusic(name: string) {
    if (name === this.musicName) return;
    this.musicName = name;
    // skrypt przejmuje muzykę: dźwięki grające w pętli od wejścia do gry przestają
    for (const a of this.ambient) if (a.loop) a.pause();
    this.music?.pause();
    this.music = null;
    const s = name ? this.sounds.get(name) : undefined;
    if (!s) return;
    const a = new Audio(assetUrl(s.url));
    a.loop = true;
    this.setBase(a, s.volume * 0.6);
    this.music = a;
    // przeglądarki grają muzykę dopiero po pierwszym kliknięciu / klawiszu
    a.play().catch(() => (this.pendingMusic = true));
  }

  speak(text: string, lang = "pl-PL") {
    if (!("speechSynthesis" in window) || !text) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    u.volume = volume;
    u.rate = 0.8;
    const voice = speechSynthesis.getVoices().find((v) => v.lang.replace("_", "-").toLowerCase().startsWith(lang.toLowerCase().slice(0, 2)));
    if (voice) u.voice = voice;
    speechSynthesis.speak(u);
  }

  private setBase(a: HTMLAudioElement, v: number) {
    const base = Math.min(1, Math.max(0, v));
    this.base.set(a, base);
    a.volume = base * volume;
  }

  dispose() {
    this.offVolume();
    window.removeEventListener("pointerdown", this.unlock);
    window.removeEventListener("keydown", this.unlock);
    this.music?.pause();
    this.music = null;
    for (const a of this.ambient) a.pause();
    this.ambient = [];
    if ("speechSynthesis" in window) speechSynthesis.cancel();
  }
}
