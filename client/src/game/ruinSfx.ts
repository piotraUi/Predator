// Dźwięki końca świata w wielkiej walce (oba silniki: Apex i Babylon) - syntezowane w przeglądarce, bez plików:
// stały pomruk ziemi i trzask ognia (głośność z poziomu zniszczenia), gwizd meteorytu, wybuch, grzmot pioruna,
// trzask pękającego nieba i fala uderzeniowa. Dalekie rzeczy są cichsze. Głośność gry (Ustawienia) działa jak wszędzie.
import { onVolume, volume } from "../volume.ts";

/** głośność dźwięku z odległości (pełna do ~15 jednostek, cicho od ~180) */
export const distGain = (d: number) => Math.max(0.08, Math.min(1, 1 - (d - 15) / 170));

export class RuinSound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private rumbleGain: GainNode | null = null;
  private fireGain: GainNode | null = null;
  private offVol: (() => void) | null = null;
  private last = new Map<string, number>();
  private readonly resume = () => void this.ctx?.resume().catch(() => {});

  constructor() {
    window.addEventListener("pointerdown", this.resume);
    window.addEventListener("keydown", this.resume);
  }

  private init(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    try {
      const ctx = (this.ctx = new AC());
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      let b = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b = b * 0.98 + w * 0.02;
        d[i] = w * 0.5 + b * 5;
      }
      this.noise = buf;
      const master = (this.master = ctx.createGain());
      master.gain.value = volume * 0.8;
      this.offVol = onVolume(() => (master.gain.value = volume * 0.8));
      master.connect(ctx.destination);
      const loop = (lp: number, hp: number) => {
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        const l = ctx.createBiquadFilter();
        l.type = "lowpass";
        l.frequency.value = lp;
        const h = ctx.createBiquadFilter();
        h.type = "highpass";
        h.frequency.value = hp;
        const g = ctx.createGain();
        g.gain.value = 0;
        src.connect(h).connect(l).connect(g).connect(master);
        src.start();
        return g;
      };
      this.rumbleGain = loop(90, 20);
      this.fireGain = loop(3200, 900);
      return ctx;
    } catch {
      return null;
    }
  }

  /** nie częściej niż co `ms` dla jednego rodzaju (przy deszczu meteorytów dźwięk nie może się zlewać w szum) */
  private gate(kind: string, ms: number) {
    const now = performance.now();
    if (now - (this.last.get(kind) ?? -1e9) < ms) return false;
    this.last.set(kind, now);
    return true;
  }

  /** stały pomruk ziemi (0..1) i trzask ognia w pobliżu (0..1) */
  ambient(rumble: number, fire: number) {
    if (rumble <= 0.001 && fire <= 0.001 && !this.ctx) return;
    const ctx = this.init();
    if (!ctx || !this.rumbleGain || !this.fireGain) return;
    const t = ctx.currentTime;
    this.rumbleGain.gain.setTargetAtTime(Math.min(1.6, rumble * 1.6), t, 0.4);
    this.fireGain.gain.setTargetAtTime(Math.min(0.35, fire * 0.35), t, 0.3);
  }

  private burst(dur: number, lp: number, vol: number, hp = 20, delay = 0) {
    const ctx = this.init();
    if (!ctx || !this.noise || !this.master) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const l = ctx.createBiquadFilter();
    l.type = "lowpass";
    l.frequency.setValueAtTime(lp, t);
    l.frequency.exponentialRampToValueAtTime(Math.max(40, lp * 0.25), t + dur);
    const h = ctx.createBiquadFilter();
    h.type = "highpass";
    h.frequency.value = hp;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(h).connect(l).connect(g).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
  }

  private tone(f0: number, f1: number, dur: number, vol: number, type: OscillatorType = "sine", delay = 0) {
    const ctx = this.init();
    if (!ctx || !this.master) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.7);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /** gwizd spadającego meteorytu (tyle sekund lotu) */
  meteor(secs: number, dist: number) {
    if (!this.gate("meteor", 250)) return;
    this.tone(1500, 260, Math.max(0.4, Math.min(3.5, secs)), 0.12 * distGain(dist), "sawtooth");
  }

  /** wybuch (meteoryt, mołotow) */
  boom(dist: number, big = true) {
    if (!this.gate("boom", 90)) return;
    const k = distGain(dist);
    this.burst(big ? 1.6 : 0.8, big ? 900 : 1400, 0.9 * k);
    this.burst(big ? 2.2 : 1, 140, 1.2 * k);
  }

  /** piorun: trzask i długi grzmot */
  thunder(dist: number) {
    if (!this.gate("thunder", 200)) return;
    const k = distGain(dist);
    this.burst(0.25, 6000, 0.7 * k, 1200);
    this.burst(2.6, 260, 1.1 * k, 20, 0.08);
  }

  /** pękające niebo: szklany trzask i niski jęk */
  skyCrack() {
    if (!this.gate("crack", 400)) return;
    for (let i = 0; i < 5; i++) this.burst(0.12, 7000, 0.35, 2500, i * 0.07 + Math.random() * 0.05);
    this.tone(90, 40, 2.5, 0.35, "triangle", 0.1);
  }

  /** fala uderzeniowa */
  shock(dist: number) {
    if (!this.gate("shock", 300)) return;
    const k = distGain(dist);
    this.burst(1.8, 200, 1.3 * k);
    this.tone(70, 30, 1.6, 0.4 * k, "sine");
  }

  dispose() {
    window.removeEventListener("pointerdown", this.resume);
    window.removeEventListener("keydown", this.resume);
    this.offVol?.();
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
  }
}
