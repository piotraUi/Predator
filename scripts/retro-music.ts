// Generator wbudowanej muzyki retro (shared/music.ts -> client/public/music/*.mp3).
//
// 10 własnych, oryginalnych utworów zapisanych tu jako nuty (stopnie skali + akordy).
// Skrypt zamienia je na MIDI, renderuje SoundFontem GeneralUser GS (FluidSynth),
// wycina idealną pętlę, wyrównuje głośność i koduje do MP3 (ffmpeg).
//
//   npm run music                      - pobiera SoundFont i generuje wszystkie utwory
//   npm run music -- --font X.sf2      - użyj pobranego wcześniej SoundFontu
//   npm run music -- --only plac-zabaw - tylko wybrane utwory (id, po przecinku)
//   npm run music -- --midi DIR        - tylko zapisz pliki .mid (bez renderowania)
//
// Wymaga programów: fluidsynth (2.x) i ffmpeg (z libmp3lame) w PATH.
// SoundFont nie trafia do repozytorium - jest pobierany do katalogu tymczasowego.

import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MUSIC_LIBRARY } from "../shared/music.ts";

const FONT_URL = "https://raw.githubusercontent.com/mrbumpy409/GeneralUser-GS/684543d5e5efaef08d02be50dcda8d552478fa60/GeneralUser-GS.sf2";
const FONT_SHA256 = "9575028c7a1f589f5770fccc8cff2734566af40cd26ed836944e9a5152688cfe";
const OUT_DIR = path.resolve(import.meta.dirname, "..", "client", "public", "music");
const MP3_BITRATE = "64k";
const MP3_RATE = "32000";
const LOUDNESS = -16; // LUFS

// ---------------------------------------------------------------- nuty
//
// Melodia: takty rozdzielone "|", nuty "stopień:długość" (długość w ósemkach).
// Stopień 1 = tonika (song.key), 8 = tonika oktawę wyżej, 0 = septyma pod toniką itd.
// "b" / "#" po stopniu obniża / podwyższa o pół tonu, "r" = pauza.
// Akordy: po jednym na takt ("IV V" = dwa po połowie taktu), cyfry rzymskie w tonacji
// durowej: wielkie = dur, małe = moll, "b" przed = obniżony (bVII), przyrostki
// 7, maj7, 6, sus4.

type Section = { chords: string; melody: string };
type Double = { program: number; shift: number };
type Song = {
  id: string;
  bpm: number;
  meter: 3 | 4;
  /** MIDI nuty stopnia 1 melodii */
  key: number;
  swing?: number;
  lead: number;
  comp: number;
  compStyle: "stab" | "pad" | "piano" | "waltz" | "swing";
  bass: number;
  bassStyle: "octave" | "bounce" | "pump" | "walk" | "waltz" | "chill";
  arp?: number;
  drums: keyof typeof DRUMS;
  kit?: number;
  /** "A*" = sekcja A z melodią zdwojoną drugim instrumentem */
  double: Double;
  sections: Record<string, Section>;
  order: string[];
};

const SONGS: Song[] = [
  {
    id: "sloneczna-wyspa",
    bpm: 112, meter: 4, key: 65,
    lead: 114, comp: 12, compStyle: "stab", bass: 33, bassStyle: "bounce", drums: "calypso",
    double: { program: 11, shift: 0 },
    sections: {
      A: {
        chords: "I | vi | IV | V | I | vi | IV V | I",
        melody: "5:2 5:1 6:1 5:2 3:2 | 8:2 6:1 8:1 r:1 6:1 5:1 3:1 | 4:2 6:2 8:3 6:1 | 5:2 7:2 9:4 | 8:2 8:1 9:1 8:2 5:2 | 6:2 8:1 6:1 3:4 | 4:2 6:2 5:2 7:2 | 8:6 r:2",
      },
      B: {
        chords: "IV | I | IV | V | IV | I | ii V | I",
        melody: "6:1 6:1 6:1 8:1 r:1 6:1 4:2 | 5:1 5:1 5:1 8:1 r:1 5:1 3:2 | 4:1 6:1 8:1 11:1 r:1 11:1 8:2 | 9:3 7:1 5:4 | 6:1 6:1 6:1 8:1 r:1 6:1 4:2 | 5:1 5:1 5:1 8:1 r:1 10:1 8:2 | 6:2 4:2 7:2 9:2 | 8:4 r:4",
      },
    },
    order: ["A", "B", "A*"],
  },
  {
    id: "klockowe-miasto",
    bpm: 120, meter: 4, key: 72,
    lead: 80, comp: 0, compStyle: "piano", bass: 33, bassStyle: "pump", drums: "pop",
    double: { program: 9, shift: 0 },
    sections: {
      A: {
        chords: "I | V | vi | IV | I | V | IV | V",
        melody: "3:1 5:1 8:2 7:1 8:1 5:2 | 7:1 9:1 7:2 5:2 r:2 | 6:1 8:1 10:2 8:1 6:1 3:2 | 4:2 6:1 8:1 6:4 | 3:1 5:1 8:2 7:1 8:1 10:2 | 9:2 7:1 9:1 12:4 | 11:2 10:1 8:1 6:2 8:2 | 7:3 9:1 7:2 5:2",
      },
      B: {
        chords: "vi | IV | I | V | vi | IV | ii | V7",
        melody: "3:2 3:1 6:1 8:2 6:2 | 4:2 4:1 6:1 8:2 11:2 | 10:3 8:1 5:2 3:2 | 5:2 7:1 9:1 7:4 | 3:2 3:1 6:1 8:2 10:2 | 11:2 10:1 11:1 13:2 11:2 | 9:2 8:1 6:1 4:2 6:2 | 5:2 7:2 9:2 11:2",
      },
    },
    order: ["A", "B", "A*"],
  },
  {
    id: "wieza-przeszkod",
    bpm: 144, meter: 4, key: 67,
    lead: 81, comp: 62, compStyle: "stab", bass: 38, bassStyle: "octave", drums: "drive", kit: 16,
    double: { program: 13, shift: 0 },
    sections: {
      A: {
        chords: "I | IV | vi | V | I | IV | V | I",
        melody: "1:1 3:1 5:1 8:1 5:1 3:1 5:2 | 6:1 4:1 6:1 8:1 11:2 8:2 | 10:2 8:1 6:1 8:2 10:2 | 9:3 7:1 5:2 r:2 | 1:1 3:1 5:1 8:1 10:1 8:1 10:2 | 11:2 10:1 11:1 13:2 11:2 | 12:2 11:1 9:1 7:2 5:2 | 8:4 r:2 5:1 7:1",
      },
      B: {
        chords: "vi | IV | I | V | vi | IV | bVII | V",
        melody: "6:2 8:2 10:2 8:2 | 11:2 13:2 11:2 8:2 | 5:1 8:1 10:1 12:1 10:2 8:2 | 9:4 7:2 5:2 | 6:2 8:2 10:2 13:2 | 11:2 13:1 11:1 8:4 | 7b:2 9:2 11:2 9:2 | 9:2 7:2 5:2 7:2",
      },
    },
    order: ["A", "B", "A*"],
  },
  {
    id: "plac-zabaw",
    bpm: 116, meter: 4, key: 74,
    lead: 13, comp: 4, compStyle: "stab", bass: 58, bassStyle: "bounce", drums: "bounce",
    double: { program: 71, shift: -12 },
    sections: {
      A: {
        chords: "I | I | IV | I | V | I | ii V | I",
        melody: "1:1 r:1 3:1 r:1 5:1 r:1 3:1 5:1 | 8:2 5:2 3:2 1:2 | 4:1 r:1 6:1 r:1 8:1 r:1 6:1 8:1 | 10:2 8:2 5:4 | 5:1 r:1 7:1 r:1 9:1 r:1 7:1 9:1 | 10:2 12:2 10:2 8:2 | 9:2 6:2 7:2 5:2 | 8:4 r:4",
      },
      B: {
        chords: "IV | I | V | I | IV | I | V | I",
        melody: "6:2 6:1 8:1 6:2 4:2 | 5:2 5:1 8:1 5:2 3:2 | 2:1 4:1 5:1 7:1 9:2 7:2 | 8:2 10:2 8:4 | 6:2 6:1 8:1 11:2 8:2 | 10:2 10:1 12:1 10:2 8:2 | 9:2 11:1 9:1 7:2 5:2 | 8:6 r:2",
      },
    },
    order: ["A", "B", "A*"],
  },
  {
    id: "kosmiczna-baza",
    bpm: 100, meter: 4, key: 76,
    lead: 11, comp: 89, compStyle: "pad", bass: 39, bassStyle: "chill", arp: 8, drums: "chill",
    double: { program: 75, shift: -12 },
    sections: {
      A: {
        chords: "I | bVII | IV | I | I | bVII | IV | V",
        melody: "5:3 3:1 5:2 8:2 | 7b:4 9:2 11:2 | 8:3 6:1 4:4 | 5:6 r:2 | 5:3 3:1 5:2 10:2 | 11:4 9:2 7b:2 | 8:3 6:1 8:2 11:2 | 9:6 r:2",
      },
      B: {
        chords: "vi | IV | I | V | vi | IV | bVII | V",
        melody: "10:2 8:2 6:4 | 8:2 6:2 4:4 | 5:2 8:2 10:4 | 9:4 7:4 | 10:2 12:1 10:1 8:4 | 11:2 13:1 11:1 8:4 | 9:2 11:2 14b:4 | 12:4 9:4",
      },
    },
    order: ["A", "B", "A*"],
  },
  {
    id: "wesoly-sklep",
    bpm: 108, meter: 4, key: 70, swing: 1 / 3,
    lead: 65, comp: 4, compStyle: "swing", bass: 32, bassStyle: "walk", drums: "swing", kit: 32,
    double: { program: 11, shift: 0 },
    sections: {
      A: {
        chords: "Imaj7 | vi7 | ii7 | V7 | Imaj7 | vi7 | ii7 V7 | I6",
        melody: "3:1 5:1 7:1 9:1 8:2 7:2 | 6:3 5:1 3:2 r:2 | 4:1 6:1 8:1 10b:1 9:2 8:2 | 7:2 5:2 4:4 | 3:1 5:1 7:1 9:1 10:2 8:2 | 13:3 12:1 10:2 8:2 | 9:2 11:2 12:1 11:1 9:2 | 8:6 r:2",
      },
      B: {
        chords: "IVmaj7 | iii7 | ii7 | V7 | IVmaj7 | iii7 vi7 | ii7 V7 | Imaj7",
        melody: "6:2 8:1 10:1 r:1 10:1 8:2 | 7:3 5:1 3:4 | 2:1 4:1 6:1 8:1 9:2 8:2 | 7:3 9:1 11:4 | 13:2 12:1 10:1 r:1 10:1 8:2 | 12:2 10:2 8:2 6:2 | 9:1 10:1 11:2 12:2 11:2 | 10:4 r:4",
      },
    },
    order: ["A", "B", "A*"],
  },
  {
    id: "lesna-przygoda",
    bpm: 138, meter: 3, key: 67,
    lead: 73, comp: 24, compStyle: "waltz", bass: 32, bassStyle: "waltz", drums: "waltz",
    double: { program: 40, shift: 0 },
    sections: {
      A: {
        chords: "I | vi | IV | V | I | vi | ii V | I",
        melody: "5:2 8:2 7:1 8:1 | 10:4 8:2 | 6:2 8:2 11:2 | 9:4 7:2 | 5:2 8:2 10:1 12:1 | 13:4 12:2 | 11:2 9:1 7:2 5:1 | 8:6",
      },
      B: {
        chords: "IV | IV | I | I | ii | V | I | V",
        melody: "8:2 6:2 4:2 | 6:4 8:2 | 10:2 8:2 5:2 | 8:4 10:2 | 11:2 9:2 6:2 | 7:2 9:2 12:2 | 10:4 8:2 | 7:2 5:2 7:2",
      },
    },
    order: ["A", "B", "A*", "B*"],
  },
  {
    id: "zimowy-stok",
    bpm: 96, meter: 4, key: 75,
    lead: 8, comp: 48, compStyle: "pad", bass: 32, bassStyle: "bounce", drums: "sleigh",
    double: { program: 9, shift: 0 },
    sections: {
      A: {
        chords: "I | iii | IV | V | I | iii | IV V | I",
        melody: "8:2 7:1 8:1 10:2 8:2 | 7:2 5:2 3:4 | 4:1 5:1 6:2 8:2 6:2 | 5:6 r:2 | 8:2 7:1 8:1 10:2 12:2 | 12:2 10:2 7:4 | 8:2 6:2 9:2 7:2 | 8:6 r:2",
      },
      B: {
        chords: "vi | IV | I | V | vi | IV | ii | V",
        melody: "6:2 8:2 10:3 8:1 | 11:2 13:2 8:4 | 5:2 8:2 10:4 | 9:6 r:2 | 10:2 12:2 13:3 12:1 | 13:2 11:2 8:4 | 9:2 11:2 13:4 | 12:4 9:2 7:2",
      },
    },
    order: ["A", "B", "A*"],
  },
  {
    id: "wyscig-gokartow",
    bpm: 152, meter: 4, key: 69,
    lead: 80, comp: 61, compStyle: "piano", bass: 34, bassStyle: "pump", drums: "rock", kit: 16,
    double: { program: 81, shift: -12 },
    sections: {
      A: {
        chords: "I | bVII | IV | I | I | bVII | IV | V",
        melody: "8:2 8:1 9:1 10:2 8:2 | 7b:2 7b:1 9:1 11:2 9:2 | 8:2 6:1 8:1 11:2 13:2 | 12:4 10:2 8:2 | 8:2 8:1 9:1 10:2 12:2 | 14b:2 12:1 11:1 9:2 11:2 | 13:2 11:2 8:2 6:2 | 7:2 9:2 12:4",
      },
      B: {
        chords: "vi | IV | I | V | vi | IV | bVI bVII | I",
        melody: "13:3 12:1 10:2 8:2 | 11:3 10:1 8:2 6:2 | 8:1 10:1 12:1 15:1 12:2 10:2 | 9:4 7:2 5:2 | 13:3 12:1 10:2 13:2 | 15:3 13:1 11:2 8:2 | 13b:2 15:2 14b:2 16:2 | 15:4 r:4",
      },
    },
    order: ["A", "B", "A*"],
  },
  {
    id: "poczekalnia",
    bpm: 88, meter: 4, key: 72, swing: 0.2,
    lead: 108, comp: 89, compStyle: "pad", bass: 33, bassStyle: "chill", drums: "chill",
    double: { program: 12, shift: 0 },
    sections: {
      A: {
        chords: "Imaj7 | IVmaj7 | Imaj7 | IVmaj7 | vi7 | ii7 | IVmaj7 V | Imaj7",
        melody: "5:1 6:1 8:2 6:1 5:1 3:2 | 6:3 8:1 10:4 | 5:1 6:1 8:2 9:1 8:1 5:2 | 6:6 r:2 | 8:1 9:1 10:2 12:2 10:2 | 9:3 8:1 6:4 | 8:2 6:2 5:2 9:2 | 8:6 r:2",
      },
      B: {
        chords: "vi7 | iii7 | IVmaj7 | Imaj7 | vi7 | iii7 | ii7 | V",
        melody: "10:2 9:1 8:1 6:2 8:2 | 9:2 7:2 5:4 | 6:2 8:2 10:2 13:2 | 12:6 r:2 | 13:2 12:1 10:1 8:2 10:2 | 12:2 10:2 9:4 | 8:2 9:2 6:4 | 5:4 r:4",
      },
    },
    order: ["A", "B", "A*"],
  },
];

// Perkusja: siatka szesnastek (16 kroków w 4/4, 12 w 3/4). x = zwykle, X = akcent, o = cicho.
const DRUMS = {
  calypso: { 36: "x.....x.x.....x.", 37: "....x.......x...", 42: "x.o.x.o.x.o.x.o.", 63: "......o.....o.o.", 70: "..o...o...o...o." },
  pop: { 36: "x.......x.x.....", 38: "....x.......x...", 42: "x.o.x.o.x.o.x.o." },
  drive: { 36: "x...x...x...x...", 38: "....X.......X...", 42: "x...x...x...x...", 46: "..o...o...o...o." },
  bounce: { 36: "x.......x.......", 38: "....x.......x...", 42: "x...x...x...x...", 54: "..o...o...o...o." },
  chill: { 36: "x.........x.....", 37: "....o.......o...", 42: "o.o.o.o.o.o.o.o.", 70: "..o...o...o...o." },
  swing: { 36: "o.......o.......", 44: "....x.......x...", 51: "x...x.o.x...x.o." },
  waltz: { 36: "x...........", 37: "....o...o...", 42: "o.o.o.o.o.o." },
  rock: { 36: "x.....x.x.x.....", 38: "....X.......X...", 42: "x.x.x.x.x.x.x.x." },
  sleigh: { 36: "x.......x.......", 38: "....o.......o...", 54: "x.o.x.o.x.o.x.o." },
} satisfies Record<string, Record<number, string>>;

// ---------------------------------------------------------------- teoria

const SCALE = [0, 2, 4, 5, 7, 9, 11];
const ROMAN: Record<string, number> = { I: 0, II: 2, III: 4, IV: 5, V: 7, VI: 9, VII: 11 };
const mod = (a: number, n: number) => ((a % n) + n) % n;

/** stopień skali -> półtony od toniki */
function degree(tok: string): number {
  const m = /^(-?\d+)([b#]?)$/.exec(tok);
  if (!m) throw new Error(`zły stopień „${tok}”`);
  const idx = Number(m[1]) - 1;
  return SCALE[mod(idx, 7)] + 12 * Math.floor(idx / 7) + (m[2] === "b" ? -1 : m[2] === "#" ? 1 : 0);
}

type Chord = { root: number; tones: number[] };
/** akord -> pc względem toniki (root i składniki 0..11) */
function chord(sym: string): Chord {
  const m = /^(b?)([IViv]+)(maj7|7|6|sus4)?$/.exec(sym);
  if (!m) throw new Error(`zły akord „${sym}”`);
  const minor = m[2] === m[2].toLowerCase();
  const root = mod(ROMAN[m[2].toUpperCase()] - (m[1] ? 1 : 0), 12);
  if (ROMAN[m[2].toUpperCase()] === undefined) throw new Error(`zły akord „${sym}”`);
  let iv = minor ? [0, 3, 7] : [0, 4, 7];
  if (m[3] === "7") iv.push(10);
  if (m[3] === "maj7") iv.push(11);
  if (m[3] === "6") iv.push(9);
  if (m[3] === "sus4") iv = [0, 5, 7];
  return { root, tones: iv.map((i) => mod(root + i, 12)) };
}

// ---------------------------------------------------------------- aranżacja

type Note = { ch: number; t: number; d: number; n: number; v: number };
type Seg = { t: number; d: number; c: Chord; bar: number; first: boolean };

function arrange(song: Song, passes: number) {
  const bar = song.meter * 2; // ósemki w takcie
  const notes: Note[] = [];
  const segs: Seg[] = [];
  const warnings: string[] = [];
  let seed = [...song.id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) >>> 0;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const vel = (v: number) => Math.max(1, Math.min(127, Math.round(v + (rnd() - 0.5) * 12)));
  const tonic = mod(song.key, 12);
  let barNo = 0;
  const sectionStarts: { bar: number; bars: number }[] = [];

  for (let p = 0; p < passes; p++) {
    for (const entry of song.order) {
      const sec = song.sections[entry.replace("*", "")];
      if (!sec) throw new Error(`${song.id}: brak sekcji ${entry}`);
      const doubled = entry.endsWith("*");
      const chordBars = sec.chords.split("|").map((b) => b.trim().split(/\s+/));
      const melBars = sec.melody.split("|").map((b) => b.trim().split(/\s+/));
      if (chordBars.length !== melBars.length) throw new Error(`${song.id} ${entry}: ${chordBars.length} taktów akordów, ${melBars.length} melodii`);
      sectionStarts.push({ bar: barNo, bars: chordBars.length });
      for (let b = 0; b < chordBars.length; b++) {
        const t0 = (barNo + b) * bar;
        const syms = chordBars[b];
        syms.forEach((s, i) => segs.push({ t: t0 + (i * bar) / syms.length, d: bar / syms.length, c: chord(s), bar: barNo + b, first: i === 0 }));
        let pos = 0;
        for (const tok of melBars[b]) {
          const [dt, dur] = tok.split(":");
          const d = Number(dur);
          if (!(d > 0)) throw new Error(`${song.id} ${entry} takt ${b + 1}: zła długość „${tok}”`);
          if (dt !== "r") {
            const n = song.key + degree(dt);
            const strong = pos % (song.meter === 4 ? 4 : 6) === 0;
            notes.push({ ch: 0, t: t0 + pos, d: d * 0.95, n, v: vel(strong ? 100 : 88) });
            if (doubled) notes.push({ ch: 4, t: t0 + pos, d: d * 0.95, n: n + song.double.shift, v: vel(80) });
            // kontrola harmonii: długa nuta na mocnej części taktu powinna należeć do akordu
            // a każda długa nuta nie powinna tworzyć z akordem małej sekundy
            if (p === 0 && d >= 2) {
              const c = chord(syms[Math.min(syms.length - 1, Math.floor((pos / bar) * syms.length))]);
              const pc = mod(n - tonic, 12);
              if (!c.tones.includes(pc)) {
                if (strong) warnings.push(`${entry} takt ${b + 1}: nuta ${dt} poza akordem`);
                else if (c.tones.some((x) => mod(x - pc, 12) === 1 || mod(pc - x, 12) === 1)) warnings.push(`${entry} takt ${b + 1}: nuta ${dt} ociera się o akord`);
              }
            }
          }
          pos += d;
        }
        if (Math.abs(pos - bar) > 1e-9) throw new Error(`${song.id} ${entry} takt ${b + 1}: ${pos} ósemek zamiast ${bar}`);
      }
      barNo += chordBars.length;
    }
  }
  const total = barNo * bar;
  const segAt = (t: number) => segs.find((s) => t >= s.t - 1e-9 && t < s.t + s.d - 1e-9) ?? segs[segs.length - 1];
  const place = (pc: number, lo: number) => lo + mod(pc + tonic - lo, 12);

  // akompaniament (kanał 1)
  const compHits: Record<Song["compStyle"], [number, number][]> = {
    stab: [[1, 0.6], [3, 0.6], [5, 0.6], [7, 0.6]],
    piano: [[0, 1.5], [3, 1], [6, 1.8]],
    swing: [[0, 1.2], [3, 0.9]],
    waltz: [[2, 1.6], [4, 1.6]],
    pad: [],
  };
  const voicing = (c: Chord) => c.tones.map((pc) => place(pc, 57)).sort((a, b) => a - b);
  for (const s of segs) {
    if (song.compStyle === "pad") {
      for (const n of voicing(s.c)) notes.push({ ch: 1, t: s.t, d: s.d * 0.98, n, v: vel(64) });
      continue;
    }
    const barT = s.bar * bar;
    const hits = compHits[song.compStyle].map(([p, d]) => [barT + p, d]).filter(([t]) => t >= s.t - 1e-9 && t < s.t + s.d - 1e-9);
    if (!s.first && !hits.some(([t]) => Math.abs(t - s.t) < 1e-9)) hits.unshift([s.t, 1]);
    for (const [t, d] of hits) for (const n of voicing(s.c)) notes.push({ ch: 1, t, d, n, v: vel(t === barT ? 78 : 70) });
  }

  // bas (kanał 2)
  type K = "r" | "8" | "5" | "3" | "a" | "alt";
  const bassPat: Record<Song["bassStyle"], [number, number, K][]> = {
    octave: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i, 0.8, i % 2 ? "8" : "r"]),
    pump: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i, 0.85, i === 7 ? "5" : "r"]),
    bounce: [[0, 1.5, "r"], [1.5, 0.5, "r"], [2, 1, "5"], [3, 1, "r"], [4, 1.5, "r"], [5.5, 0.5, "8"], [6, 1, "5"], [7, 1, "a"]],
    walk: [[0, 1.9, "r"], [2, 1.9, "3"], [4, 1.9, "5"], [6, 1.9, "a"]],
    chill: [[0, 2.8, "r"], [3, 1, "r"], [6, 1.8, "5"]],
    waltz: [[0, 1.8, "alt"]],
  };
  const bassFor = (s: Seg, k: K, t: number): number => {
    const root = place(s.c.root, 36);
    const forceRoot = Math.abs(t - s.t) < 1e-9;
    if (forceRoot && k !== "alt") return root;
    switch (k) {
      case "8": return root + 12;
      case "5": return root + 7 > 50 ? root - 5 : root + 7;
      case "3": return place(s.c.tones[1], root);
      case "alt": return s.bar % 2 ? root - 5 : root;
      case "a": {
        const next = segAt(mod(t + 1, total));
        const nr = place(next.c.root, 36);
        return nr === root ? root + 7 : nr > root ? nr - 1 : nr + 1;
      }
      default: return root;
    }
  };
  for (let b = 0; b < barNo; b++) {
    for (const [p, d, k] of bassPat[song.bassStyle]) {
      const t = b * bar + p;
      notes.push({ ch: 2, t, d, n: bassFor(segAt(t), k, t), v: vel(p === 0 ? 100 : 88) });
    }
    // przy zmianie akordu w połowie taktu bas zawsze gra jego prymę
    for (const s of segs) if (s.bar === b && !s.first && !bassPat[song.bassStyle].some(([p]) => Math.abs(b * bar + p - s.t) < 1e-9)) {
      notes.push({ ch: 2, t: s.t, d: 1, n: place(s.c.root, 36), v: vel(92) });
    }
  }

  // arpeggio (kanał 3)
  if (song.arp !== undefined) {
    for (let i = 0; i < total * 2; i++) {
      const t = i / 2;
      const s = segAt(t);
      const base = voicing(s.c).map((n) => n + 12);
      const seq = [...base, ...base.map((n) => n + 12)];
      const cyc = seq.length * 2 - 2;
      const k = mod(i, cyc);
      notes.push({ ch: 3, t, d: 0.45, n: seq[k < seq.length ? k : cyc - k], v: vel(i % 4 === 0 ? 62 : 50) });
    }
  }

  // perkusja (kanał 9)
  const steps = song.meter * 4;
  const pat = DRUMS[song.drums] as Record<number, string>;
  const soft = song.drums === "chill" || song.drums === "swing" || song.drums === "waltz";
  for (let b = 0; b < barNo; b++) {
    const sec = sectionStarts.find((s) => b >= s.bar && b < s.bar + s.bars)!;
    const fill = b === sec.bar + sec.bars - 1;
    const fillFrom = steps - 4;
    for (const [note, row] of Object.entries(pat)) {
      if (row.length !== steps) throw new Error(`${song.id}: rytm ${song.drums}/${note} ma ${row.length} kroków`);
      for (let i = 0; i < steps; i++) {
        const c = row[i];
        if (c === "." || (fill && i >= fillFrom)) continue;
        notes.push({ ch: 9, t: b * bar + i / 2, d: 0.4, n: Number(note), v: vel(c === "X" ? 118 : c === "o" ? 58 : 92) });
      }
    }
    if (b === sec.bar && !soft) notes.push({ ch: 9, t: b * bar, d: 1, n: 49, v: vel(96) });
    if (fill) {
      [50, 48, 45, 43].forEach((n, i) => notes.push({ ch: 9, t: b * bar + (fillFrom + i) / 2, d: 0.4, n, v: vel(soft ? 62 : 96 + i * 4) }));
      notes.push({ ch: 9, t: b * bar + fillFrom / 2, d: 0.4, n: 36, v: vel(soft ? 60 : 96) });
    }
  }

  return { notes, total, bars: barNo, warnings };
}

// ---------------------------------------------------------------- MIDI

function writeMidi(song: Song, passes: number) {
  const { notes, total, bars, warnings } = arrange(song, passes);
  const PPQ = 480;
  const sw = song.swing ?? 0;
  // swing: ósemki na „i” przesunięte w stronę triol
  const ticks = (t: number) => {
    const beat = Math.floor(t / 2);
    const f = t - beat * 2;
    const g = f < 1 ? f * (1 + sw) : 1 + sw + (f - 1) * (1 - sw);
    return Math.round((beat * 2 + g) * (PPQ / 2));
  };
  const ev: { tick: number; order: number; bytes: number[] }[] = [];
  const tempo = Math.round(60_000_000 / song.bpm);
  ev.push({ tick: 0, order: 0, bytes: [0xff, 0x51, 3, (tempo >> 16) & 255, (tempo >> 8) & 255, tempo & 255] });
  ev.push({ tick: 0, order: 0, bytes: [0xff, 0x58, 4, song.meter, 2, 24, 8] });
  const setup = (ch: number, program: number, volume: number, pan: number, reverb: number, chorus = 0) => {
    ev.push({ tick: 0, order: 1, bytes: [0xb0 | ch, 0, 0] });
    ev.push({ tick: 0, order: 1, bytes: [0xc0 | ch, program] });
    ev.push({ tick: 0, order: 1, bytes: [0xb0 | ch, 7, volume] });
    ev.push({ tick: 0, order: 1, bytes: [0xb0 | ch, 10, pan] });
    ev.push({ tick: 0, order: 1, bytes: [0xb0 | ch, 91, reverb] });
    ev.push({ tick: 0, order: 1, bytes: [0xb0 | ch, 93, chorus] });
  };
  setup(0, song.lead, 104, 64, 40, 10);
  setup(1, song.comp, song.compStyle === "pad" ? 72 : 80, 46, 45, 20);
  setup(2, song.bass, 100, 64, 15);
  if (song.arp !== undefined) setup(3, song.arp, 64, 86, 55, 10);
  setup(4, song.double.program, 78, 82, 45, 10);
  ev.push({ tick: 0, order: 1, bytes: [0xc9, song.kit ?? 0] });
  ev.push({ tick: 0, order: 1, bytes: [0xb9, 7, 96] });
  ev.push({ tick: 0, order: 1, bytes: [0xb9, 91, 30] });
  for (const n of notes) {
    const on = ticks(n.t);
    const off = Math.max(on + 1, ticks(n.t + n.d));
    ev.push({ tick: on, order: 3, bytes: [0x90 | n.ch, n.n, n.v] });
    ev.push({ tick: off, order: 2, bytes: [0x80 | n.ch, n.n, 0] });
  }
  // koniec utworu 2 takty po ostatniej nucie (wybrzmienie)
  ev.push({ tick: ticks(total + song.meter * 4), order: 9, bytes: [0xff, 0x2f, 0] });
  ev.sort((a, b) => a.tick - b.tick || a.order - b.order);
  const body: number[] = [];
  let last = 0;
  for (const e of ev) {
    let d = e.tick - last;
    last = e.tick;
    const vl = [d & 0x7f];
    while ((d >>= 7)) vl.unshift((d & 0x7f) | 0x80);
    body.push(...vl, ...e.bytes);
  }
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const file = Buffer.from([
    ...Buffer.from("MThd"), ...u32(6), 0, 0, 0, 1, PPQ >> 8, PPQ & 255,
    ...Buffer.from("MTrk"), ...u32(body.length), ...body,
  ]);
  const loopSeconds = ((bars / passes) * song.meter * 60) / song.bpm;
  return { file, loopSeconds, warnings };
}

// ---------------------------------------------------------------- renderowanie

function run(cmd: string, args: string[]) {
  const r = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw new Error(`${cmd}: ${r.error.message} (czy jest w PATH?)`);
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")}\n${r.stderr.slice(-2000)}`);
  return r.stderr + r.stdout;
}

async function getFont(arg?: string) {
  if (arg) return path.resolve(arg);
  const dir = path.join(os.tmpdir(), "predator-soundfont");
  const file = path.join(dir, "GeneralUser-GS.sf2");
  const ok = () => fs.existsSync(file) && createHash("sha256").update(fs.readFileSync(file)).digest("hex") === FONT_SHA256;
  if (ok()) return file;
  fs.mkdirSync(dir, { recursive: true });
  console.log(`Pobieram SoundFont: ${FONT_URL}`);
  const res = await fetch(FONT_URL);
  if (!res.ok) throw new Error(`pobieranie SoundFontu: HTTP ${res.status}`);
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  if (!ok()) throw new Error("SoundFont ma inną sumę SHA-256 niż oczekiwana");
  return file;
}

async function main() {
  const argv = process.argv.slice(2);
  const opt = (name: string) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const only = opt("--only")?.split(",");
  const midiDir = opt("--midi");

  for (const t of MUSIC_LIBRARY) if (!SONGS.some((s) => s.id === t.id)) throw new Error(`brak nut dla ${t.id}`);
  const songs = SONGS.filter((s) => MUSIC_LIBRARY.some((t) => t.id === s.id) && (!only || only.includes(s.id)));

  if (midiDir) {
    fs.mkdirSync(midiDir, { recursive: true });
    for (const s of songs) {
      const { file, loopSeconds, warnings } = writeMidi(s, 1);
      fs.writeFileSync(path.join(midiDir, s.id + ".mid"), file);
      console.log(`${s.id}.mid  pętla ${loopSeconds.toFixed(1)} s${warnings.length ? "  UWAGA: " + warnings.join("; ") : ""}`);
    }
    return;
  }

  const font = await getFont(opt("--font"));
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "predator-music-"));
  fs.mkdirSync(OUT_DIR, { recursive: true });
  let totalBytes = 0;
  try {
    for (const s of songs) {
      // dwa przebiegi: bierzemy drugi, więc początek pętli zawiera pogłos z jej końca
      const { file, loopSeconds: L, warnings } = writeMidi(s, 2);
      const mid = path.join(work, s.id + ".mid");
      const wav = path.join(work, s.id + ".wav");
      const seg = path.join(work, s.id + "-loop.wav");
      fs.writeFileSync(mid, file);
      run("fluidsynth", ["-ni", "-q", "-g", "0.5", "-r", "44100", "-F", wav, font, mid]);
      run("ffmpeg", ["-v", "error", "-y", "-i", wav, "-ss", L.toFixed(6), "-t", L.toFixed(6), "-c:a", "pcm_s16le", seg]);
      const target = `I=${LOUDNESS}:TP=-1.5:LRA=11`;
      const log = run("ffmpeg", ["-hide_banner", "-nostats", "-i", seg, "-af", `loudnorm=${target}:print_format=json`, "-f", "null", "-"]);
      const m = JSON.parse(log.slice(log.lastIndexOf("{"), log.lastIndexOf("}") + 1));
      const norm = `loudnorm=${target}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`;
      const out = path.join(OUT_DIR, s.id + ".mp3");
      run("ffmpeg", ["-v", "error", "-y", "-i", seg, "-af", norm, "-ar", MP3_RATE, "-ac", "2", "-c:a", "libmp3lame", "-b:a", MP3_BITRATE, "-map_metadata", "-1", out]);
      const size = fs.statSync(out).size;
      totalBytes += size;
      console.log(`${s.id}.mp3  ${L.toFixed(1)} s  ${(size / 1024).toFixed(0)} KB  (głośność wejścia ${m.input_i} LUFS)${warnings.length ? "  UWAGA: " + warnings.join("; ") : ""}`);
    }
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
  console.log(`Razem ${(totalBytes / 1024 / 1024).toFixed(2)} MB -> ${OUT_DIR}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
