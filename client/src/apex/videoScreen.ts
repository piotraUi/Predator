// Ekrany z filmem w grach 3D (Apex, WebGL2 i WebGPU): obraz filmu na ścianie klocka (Part.screen) i jego dźwięk.
// Serwer mówi, co gra i na której sekundzie (wiadomość "video", shared/video.ts); tu odtwarzacz goni tę pozycję,
// więc wszyscy gracze widzą ten sam moment. Adres filmu składamy sami: tylko pliki z naszego serwera (/filmy/<id>.mp4).
import type { Part } from "../../../shared/types.ts";
import { letterbox, syncPlayback, videoPath, videoVolume, type ScreenVideoMsg } from "../../../shared/video.ts";
import { faceFrame } from "./surfaceGui.ts";
import type { V3 } from "./math.ts";

/** to, czego ekran potrzebuje od renderera (oba je mają) */
export interface VideoRenderer {
  makeTexture(canvas: HTMLCanvasElement, repeat?: boolean): WebGLTexture;
  streamTexture(t: WebGLTexture | null, src: TexImageSource, w: number, h: number): WebGLTexture;
  deleteTexture(t: WebGLTexture): void;
  drawDecal(tex: WebGLTexture, rot: number[], pos: V3, w: number, h: number): void;
  inView(x: number, y: number, z: number, r: number, far?: number): boolean;
}

interface Screen {
  msg: ScreenVideoMsg;
  /** chwila odebrania wiadomości (performance.now) - od niej liczymy upływ filmu */
  at: number;
  el: HTMLVideoElement;
  tex: WebGLTexture | null;
  /** czas filmu w ostatnio wysłanej do karty klatce */
  shown: number;
  partId: string | null;
  nextSync: number;
}

export interface VideoScreenOptions {
  /** adres serwera (aplikacja .exe / APK); pusty = ten sam adres co strona */
  server: () => string;
  /** głośność gry 0-1 (Ustawienia) */
  volume: () => number;
  /** przeglądarka nie pozwoliła grać z dźwiękiem, dopóki gracz czegoś nie kliknie */
  onMuted?: () => void;
}

/** pozycja, na której film powinien być teraz (s) */
export function expectedTime(m: ScreenVideoMsg, sinceMs: number): number {
  let t = (m.t ?? 0) + (m.paused ? 0 : Math.max(0, sinceMs) / 1000);
  const d = m.dur ?? 0;
  if (d > 0) t = m.loop ? t % d : Math.min(t, d);
  return t;
}

export class VideoScreens {
  private screens = new Map<string, Screen>();
  private black: WebGLTexture | null = null;
  private loading: WebGLTexture | null = null;
  private mutedByPolicy = false;
  private readonly unlock = () => {
    if (!this.mutedByPolicy) return;
    this.mutedByPolicy = false;
    for (const s of this.screens.values()) {
      s.el.muted = false;
      if (!s.msg.paused) s.el.play().catch(() => {});
    }
  };

  constructor(
    private r: VideoRenderer,
    private opts: VideoScreenOptions,
  ) {
    window.addEventListener("pointerdown", this.unlock);
    window.addEventListener("keydown", this.unlock);
  }

  /** wiadomość z serwera: włącz / zmień / wyłącz film na ekranie */
  set(msg: ScreenVideoMsg) {
    if (!msg || typeof msg.part !== "string") return;
    const old = this.screens.get(msg.part);
    const path = msg.video ? videoPath(msg.video) : "";
    if (!path) {
      if (old) this.drop(msg.part, old);
      return;
    }
    let s = old;
    if (!s || s.msg.video !== msg.video) {
      if (s) this.drop(msg.part, s);
      const el = document.createElement("video");
      // obraz trafia do tekstury: plik z serwera musi być odczytywalny także z aplikacji (.exe / APK = inny adres)
      el.crossOrigin = "anonymous";
      el.playsInline = true;
      el.preload = "auto";
      el.muted = this.mutedByPolicy;
      el.setAttribute("playsinline", "");
      el.src = this.opts.server().replace(/\/$/, "") + path;
      s = { msg, at: performance.now(), el, tex: null, shown: -1, partId: null, nextSync: 0 };
      this.screens.set(msg.part, s);
    }
    s.msg = msg;
    s.at = performance.now();
    s.nextSync = 0;
  }

  private drop(name: string, s: Screen) {
    s.el.pause();
    s.el.removeAttribute("src");
    s.el.load();
    if (s.tex) this.r.deleteTexture(s.tex);
    this.screens.delete(name);
  }

  /** stan odtwarzaczy (diagnostyka / testy): pozycja, pauza, głośność, wyciszenie */
  debug() {
    return [...this.screens].map(([part, s]) => ({ part, video: s.msg.video, time: s.el.currentTime, want: expectedTime(s.msg, performance.now() - s.at), paused: s.el.paused, ready: s.el.readyState, volume: s.el.volume, muted: s.el.muted, w: s.el.videoWidth, h: s.el.videoHeight }));
  }

  /** filmy grają? (np. żeby ściszyć muzykę gry) */
  get active() {
    return this.screens.size > 0;
  }

  /**
   * Co klatkę: pilnuje pozycji filmu i głośności (odległość od ekranu), a widoczne ekrany rysuje jako naklejki.
   * `find` = klocek po nazwie, `listener` = skąd słuchamy (kamera).
   */
  update(find: (name: string, cachedId: string | null) => Part | null, rot: (p: Part) => number[], pos: (p: Part) => V3, listener: V3) {
    const now = performance.now();
    for (const [name, s] of this.screens) {
      const p = find(name, s.partId);
      s.partId = p?.id ?? null;
      const el = s.el;
      // synchronizacja kilka razy na sekundę
      if (now >= s.nextSync) {
        s.nextSync = now + 250;
        const want = expectedTime(s.msg, now - s.at);
        if (s.msg.paused) {
          if (!el.paused) el.pause();
          if (el.readyState >= 1 && Math.abs(el.currentTime - want) > 0.25) el.currentTime = want;
        } else if (el.readyState >= 1) {
          // tuż po starcie / wznowieniu / przewinięciu przeskakujemy już przy 0,3 s różnicy (z małym zapasem na
          // doczytanie), potem tylko łagodnie przyspieszamy lub zwalniamy - żeby obraz nie skakał w trakcie seansu
          const fresh = now - s.at < 6000;
          const sync = syncPlayback(el.currentTime, want, { seekOver: fresh ? 0.3 : 1 });
          if (sync.seek !== null) el.currentTime = fresh && s.msg.dur ? Math.min(s.msg.dur, sync.seek + 0.15) : sync.seek;
          el.playbackRate = sync.rate;
          if (el.paused && !(s.msg.dur && want >= s.msg.dur - 0.05)) this.play(el);
        } else if (el.paused) this.play(el);
        // dźwięk: pełny w sali, cichnie dalej od ekranu
        const range = p?.screen?.range ?? 60;
        const dist = p ? Math.hypot(listener[0] - p.x, listener[1] - p.y, listener[2] - p.z) : Infinity;
        el.volume = Math.max(0, Math.min(1, this.opts.volume() * (p?.screen?.volume ?? 1) * videoVolume(dist, range)));
      }
      if (!p || p.transparency >= 0.999) continue;
      if (!this.r.inView(p.x, p.y, p.z, Math.max(p.sx, p.sy, p.sz), 400)) continue;
      const f = faceFrame(p, p.screen?.face ?? "front", rot(p), pos(p), 0.04);
      // czarne tło ekranu (zasłania napis ekranu i robi pasy przy innym kształcie filmu)
      this.r.drawDecal((this.black ??= this.r.makeTexture(solid("#000000"))), f.m, f.center, f.w, f.h);
      const vw = el.videoWidth, vh = el.videoHeight;
      // przy doczytywaniu (np. po przewinięciu) zostaje ostatnia klatka zamiast napisu "Wczytywanie"
      if ((el.readyState >= 2 || s.tex) && vw > 0 && vh > 0) {
        if (el.readyState >= 2 && (el.currentTime !== s.shown || !s.tex)) {
          s.tex = this.r.streamTexture(s.tex, el, vw, vh);
          s.shown = el.currentTime;
        }
        const [w, h] = letterbox(f.w, f.h, vw, vh);
        const c: V3 = [f.center[0] + f.normal[0] * 0.02, f.center[1] + f.normal[1] * 0.02, f.center[2] + f.normal[2] * 0.02];
        if (s.tex) this.r.drawDecal(s.tex, f.m, c, w, h);
      } else {
        const [w, h] = letterbox(f.w, f.h, 16, 9);
        this.r.drawDecal((this.loading ??= this.r.makeTexture(loadingCanvas())), f.m, [f.center[0] + f.normal[0] * 0.02, f.center[1] + f.normal[1] * 0.02, f.center[2] + f.normal[2] * 0.02], w, h);
      }
    }
  }

  private play(el: HTMLVideoElement) {
    el.play().catch((e: Error) => {
      // przeglądarka blokuje dźwięk bez kliknięcia: gramy bez dźwięku i czekamy na kliknięcie / klawisz
      if (e?.name === "NotAllowedError" && !el.muted) {
        el.muted = true;
        if (!this.mutedByPolicy) {
          this.mutedByPolicy = true;
          this.opts.onMuted?.();
        }
        el.play().catch(() => {});
      }
    });
  }

  dispose() {
    window.removeEventListener("pointerdown", this.unlock);
    window.removeEventListener("keydown", this.unlock);
    for (const [name, s] of [...this.screens]) this.drop(name, s);
    if (this.black) this.r.deleteTexture(this.black);
    if (this.loading) this.r.deleteTexture(this.loading);
    this.black = this.loading = null;
  }
}

function solid(color: string): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = 4;
  const x = c.getContext("2d")!;
  x.fillStyle = color;
  x.fillRect(0, 0, 4, 4);
  return c;
}

function loadingCanvas(): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 288;
  const x = c.getContext("2d")!;
  x.fillStyle = "#07070b";
  x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = "#d4a017";
  x.font = "bold 30px sans-serif";
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillText("⏳ Wczytywanie filmu…", c.width / 2, c.height / 2);
  return c;
}
