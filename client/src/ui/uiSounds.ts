// Dźwięki interfejsu (kliknięcie, najechanie, przełącznik, nagroda...) syntezowane na bieżąco - bez plików.
// Używa UISound w elementach GUI; w Studio (edytor) i przy prefers-reduced-motion milczy.
let ctx: AudioContext | null = null;
let enabled = true;

export const setUiSounds = (on: boolean) => (enabled = on);

interface Note {
  f: number;
  /** częstotliwość końcowa (glissando) */
  to?: number;
  at: number;
  len: number;
  type?: OscillatorType;
  vol?: number;
}

const SOUNDS: Record<string, Note[]> = {
  click: [{ f: 520, to: 360, at: 0, len: 0.07, type: "triangle", vol: 0.5 }],
  hover: [{ f: 880, at: 0, len: 0.03, type: "sine", vol: 0.18 }],
  toggle: [{ f: 420, to: 640, at: 0, len: 0.09, type: "sine", vol: 0.5 }],
  pop: [{ f: 300, to: 700, at: 0, len: 0.1, type: "sine", vol: 0.6 }],
  open: [{ f: 360, to: 520, at: 0, len: 0.08, type: "triangle" }, { f: 520, to: 780, at: 0.06, len: 0.1, type: "triangle" }],
  close: [{ f: 620, to: 380, at: 0, len: 0.1, type: "triangle", vol: 0.5 }],
  success: [{ f: 523, at: 0, len: 0.1, type: "triangle" }, { f: 659, at: 0.09, len: 0.1, type: "triangle" }, { f: 784, at: 0.18, len: 0.22, type: "triangle" }],
  error: [{ f: 220, to: 160, at: 0, len: 0.18, type: "square", vol: 0.35 }],
  coin: [{ f: 988, at: 0, len: 0.07, type: "square", vol: 0.3 }, { f: 1319, at: 0.07, len: 0.18, type: "square", vol: 0.3 }],
  pixel: [{ f: 440, at: 0, len: 0.05, type: "square", vol: 0.28 }],
};

export function playUiSound(name: string, volume = 1) {
  if (!enabled || !SOUNDS[name] || typeof AudioContext === "undefined") return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
    const t0 = ctx.currentTime;
    for (const n of SOUNDS[name]) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = n.type ?? "sine";
      o.frequency.setValueAtTime(n.f, t0 + n.at);
      if (n.to) o.frequency.exponentialRampToValueAtTime(n.to, t0 + n.at + n.len);
      const peak = 0.12 * (n.vol ?? 1) * Math.min(1, Math.max(0, volume));
      g.gain.setValueAtTime(0.0001, t0 + n.at);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + n.at + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + n.at + n.len);
      o.connect(g).connect(ctx.destination);
      o.start(t0 + n.at);
      o.stop(t0 + n.at + n.len + 0.02);
    }
  } catch {
    /* brak dźwięku nie przeszkadza w GUI */
  }
}

export const UI_SOUND_NAMES = Object.keys(SOUNDS);
