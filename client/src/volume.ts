// Głośność całej gry (menu Esc → Ustawienia), zapisana na tym urządzeniu. Osobny plik bez zależności,
// bo korzystają z niego wszystkie silniki dźwięku.
const KEY = "predator.volume";
const listeners = new Set<() => void>();

function load() {
  try {
    const v = Number(localStorage.getItem(KEY) ?? 1);
    return v >= 0 && v <= 1 ? v : 1;
  } catch {
    return 1;
  }
}

/** 0..1 */
export let volume = load();

export function setVolume(v: number) {
  volume = Math.max(0, Math.min(1, Math.round(v * 10) / 10));
  try {
    localStorage.setItem(KEY, String(volume));
  } catch {
    /* prywatne okno */
  }
  listeners.forEach((fn) => fn());
}

export function onVolume(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
