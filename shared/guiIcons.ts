// Wbudowane ikony wektorowe (siatka 24x24, własne kształty, bez zewnętrznych plików). Użycie: Image = "icon:serce"
// w ImageLabel / ImageButton; kolor ustawia ImageColor3, więc jedna ikona pasuje do każdego motywu.
// "s" = kontur (grubość 2, zaokrąglone końce), "f" = wypełnienie.

type Path = readonly ["s" | "f", string];
const CIRCLE = (cx: number, cy: number, r: number) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;

export const ICONS: Record<string, readonly Path[]> = {
  close: [["s", "M6 6l12 12M18 6L6 18"]],
  check: [["s", "M5 12.5l4.5 4.5L19 7.5"]],
  plus: [["s", "M12 5v14M5 12h14"]],
  minus: [["s", "M5 12h14"]],
  "arrow-left": [["s", "M19 12H5M11 6l-6 6 6 6"]],
  "arrow-right": [["s", "M5 12h14M13 6l6 6-6 6"]],
  "arrow-up": [["s", "M12 19V5M6 11l6-6 6 6"]],
  "arrow-down": [["s", "M12 5v14M6 13l6 6 6-6"]],
  "chevron-left": [["s", "M15 5l-7 7 7 7"]],
  "chevron-right": [["s", "M9 5l7 7-7 7"]],
  "chevron-up": [["s", "M5 15l7-7 7 7"]],
  "chevron-down": [["s", "M5 9l7 7 7-7"]],
  menu: [["s", "M4 7h16M4 12h16M4 17h16"]],
  home: [["s", "M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10"]],
  star: [["f", "M12 2.5l2.9 6.2 6.6.8-4.9 4.6 1.3 6.7L12 17.5l-5.9 3.3 1.3-6.7L2.5 9.5l6.6-.8z"]],
  "star-outline": [["s", "M12 2.5l2.9 6.2 6.6.8-4.9 4.6 1.3 6.7L12 17.5l-5.9 3.3 1.3-6.7L2.5 9.5l6.6-.8z"]],
  heart: [["f", "M12 21S4 15.800 4 10a4.600 4.600 0 0 1 8-3 4.600 4.600 0 0 1 8 3c0 5.800-8 11-8 11z"]],
  "heart-outline": [["s", "M12 21S4 15.800 4 10a4.600 4.600 0 0 1 8-3 4.600 4.600 0 0 1 8 3c0 5.800-8 11-8 11z"]],
  coin: [["s", CIRCLE(12, 12, 9)], ["s", "M12 6.500v11M9 9.800c0-1.200 1.300-1.800 3-1.800s3 .6 3 1.800c0 2.600-6 1.200-6 4 0 1.200 1.300 1.900 3 1.900s3-.7 3-1.900"]],
  gem: [["s", "M6 4h12l4 6-10 11L2 10zM2 10h20M9 4L7 10l5 11 5-11-2-6"]],
  lock: [["s", "M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3"]],
  unlock: [["s", "M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 6.800-1.200"]],
  key: [["s", CIRCLE(8, 15, 4)], ["s", "M11 12l9-9M16 7l3 3M14 9l2 2"]],
  gear: [["s", CIRCLE(12, 12, 3)], ["s", "M12 2v3M12 19v3M2 12h3M19 12h3M4.900 4.900L7 7M17 17l2.100 2.100M4.900 19.100L7 17M17 7l2.100-2.100"]],
  sound: [["s", "M4 9v6h4l5 4V5L8 9zM16 9a4 4 0 0 1 0 6M18.500 6.500a8 8 0 0 1 0 11"]],
  mute: [["s", "M4 9v6h4l5 4V5L8 9zM17 9l5 6M22 9l-5 6"]],
  music: [["s", "M9 18V6l11-2v12"], ["s", CIRCLE(6.500, 18, 2.500)], ["s", CIRCLE(17.500, 16, 2.500)]],
  bell: [["s", "M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"]],
  user: [["s", CIRCLE(12, 8, 4)], ["s", "M4 21a8 8 0 0 1 16 0"]],
  users: [["s", CIRCLE(9, 8, 3.500)], ["s", "M2 20a7 7 0 0 1 14 0M16 5a3 3 0 0 1 0 6M18 14a6 6 0 0 1 4 6"]],
  cart: [["s", "M3 4h3l2.500 11h10l2-8H7"], ["s", CIRCLE(9, 20, 1)], ["s", CIRCLE(17, 20, 1)]],
  bag: [["s", "M5 8h14l1 13H4zM9 8V6a3 3 0 0 1 6 0v2"]],
  gift: [["s", "M4 10h16v10H4zM3 7h18v3H3zM12 7v13M12 7C9 7 8 3.500 10 3.500S12 7 12 7zM12 7c3 0 4-3.500 2-3.500S12 7 12 7z"]],
  sword: [["s", "M21 3l-.8 5.500-8.200 8.200-4-4 8.200-8.200z"], ["s", "M5.500 12l6.500 6.500M8 16l-4.500 4.500"]],
  shield: [["s", "M12 3l8 3v6c0 5-3.500 8-8 9-4.500-1-8-4-8-9V6z"]],
  bolt: [["f", "M13 2L4 14h6l-1 8 9-12h-6z"]],
  fire: [["f", "M12 2c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-6 1-10z"]],
  drop: [["f", "M12 3s6 6.500 6 11a6 6 0 0 1-12 0c0-4.500 6-11 6-11z"]],
  skull: [["s", "M12 3a8 8 0 0 0-8 8c0 3 1.500 4.500 3 5.500V20h10v-3.500c1.500-1 3-2.500 3-5.500a8 8 0 0 0-8-8zM10 20v-3M14 20v-3"], ["f", CIRCLE(9, 12, 1.300)], ["f", CIRCLE(15, 12, 1.300)]],
  trophy: [["s", "M7 4h10v6a5 5 0 0 1-10 0zM7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3M12 15v4M8 21h8"]],
  crown: [["f", "M3 8l4 4 5-7 5 7 4-4-2 11H5z"]],
  flag: [["s", "M5 21V4M5 4h13l-3 4 3 4H5"]],
  pin: [["s", "M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11z"], ["s", CIRCLE(12, 10, 2.500)]],
  clock: [["s", CIRCLE(12, 12, 9)], ["s", "M12 7v5l3 2"]],
  search: [["s", CIRCLE(11, 11, 7)], ["s", "M16 16l5 5"]],
  info: [["s", CIRCLE(12, 12, 9)], ["s", "M12 11v6M12 7.500v.5"]],
  question: [["s", CIRCLE(12, 12, 9)], ["s", "M9.500 9a2.500 2.500 0 1 1 3.500 2.300c-.7.4-1 .9-1 1.700M12 17v.5"]],
  warning: [["s", "M12 3l10 18H2zM12 10v5M12 18v.5"]],
  play: [["f", "M7 4l13 8-13 8z"]],
  pause: [["f", "M6 4h4v16H6zM14 4h4v16h-4z"]],
  refresh: [["s", "M20 12a8 8 0 1 1-2.500-5.800M20 4v5h-5"]],
  trash: [["s", "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"]],
  edit: [["s", "M4 20l1-5L16 4l4 4L9 19zM14 6l4 4"]],
  copy: [["s", "M8 8h12v12H8zM16 8V4H4v12h4"]],
  eye: [["s", "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"], ["s", CIRCLE(12, 12, 2.500)]],
  "eye-off": [["s", "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM4 4l16 16"]],
  chat: [["s", "M4 5h16v11H9l-5 4z"]],
  mail: [["s", "M3 6h18v12H3zM3 7l9 6 9-6"]],
  camera: [["s", "M3 8h4l2-3h6l2 3h4v12H3z"], ["s", CIRCLE(12, 13, 3.500)]],
  sparkle: [["f", "M12 2l2 7 7 3-7 3-2 7-2-7-7-3 7-3z"]],
  circle: [["f", CIRCLE(12, 12, 8)]],
  food: [["f", "M12 7c-2-2-7-1-7 5 0 5 3 9 5 9 1 0 1-1 2-1s1 1 2 1c2 0 5-4 5-9 0-6-5-7-7-5z"], ["s", "M12 7c0-2 1-4 3-5"]],
  backpack: [["s", "M7 8a5 5 0 0 1 10 0v12H7zM9 14h6M10 3h4"]],
  potion: [["s", "M10 3h4M10 3v5l-5 9a3 3 0 0 0 3 4h8a3 3 0 0 0 3-4l-5-9V3M8 15h8"]],
  target: [["s", CIRCLE(12, 12, 9)], ["s", CIRCLE(12, 12, 4)]],
  gamepad: [["s", "M6 8h12a4 4 0 0 1 4 4v3a3 3 0 0 1-5 2l-2-2h-6l-2 2a3 3 0 0 1-5-2v-3a4 4 0 0 1 4-4zM8 10.500v3M6.500 12h3"]],
  map: [["s", "M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14"]],
  tools: [["s", "M14 6a4 4 0 0 0 5 5l-9 9a2.100 2.100 0 0 1-3-3l9-9"]],
  car: [["s", "M4 15v-4l2-5h12l2 5v4zM4 15v3h3v-3M17 15v3h3v-3M6 11h12"]],
  paw: [["f", CIRCLE(7, 10, 2)], ["f", CIRCLE(12, 7, 2)], ["f", CIRCLE(17, 10, 2)], ["f", "M12 12c-3 0-5 3-5 5 0 2 2 2 5 2s5 0 5-2c0-2-2-5-5-5z"]],
  emote: [["s", CIRCLE(12, 12, 9)], ["s", "M8 14a5 5 0 0 0 8 0M9 9.500v.5M15 9.500v.5"]],
};

/** nazwy z polskimi i angielskimi synonimami (dla AI i edytora) */
const ALIASES: Record<string, string> = {
  serce: "heart", gwiazda: "star", gwiazdka: "star", moneta: "coin", monety: "coin", diament: "gem", klejnot: "gem", klucz: "key", kłódka: "lock",
  ustawienia: "gear", settings: "gear", dźwięk: "sound", głośnik: "sound", muzyka: "music", dzwonek: "bell", gracz: "user", gracze: "users", sklep: "cart",
  torba: "bag", plecak: "backpack", prezent: "gift", miecz: "sword", tarcza: "shield", błyskawica: "bolt", ogień: "fire", kropla: "drop", czaszka: "skull",
  puchar: "trophy", korona: "crown", flaga: "flag", mapa: "map", zegar: "clock", szukaj: "search", zamknij: "close", ok: "check", plus: "plus", minus: "minus",
  dom: "home", strzałka: "arrow-right", odtwórz: "play", pauza: "pause", kosz: "trash", edytuj: "edit", kopiuj: "copy", oko: "eye", czat: "chat", poczta: "mail",
  aparat: "camera", iskra: "sparkle", jedzenie: "food", mikstura: "potion", cel: "target", pad: "gamepad", narzędzia: "tools", auto: "car", łapa: "paw", emotka: "emote",
  gear2: "gear", shop: "cart", coins: "coin", money: "coin", close_x: "close", x: "close", tick: "check", hp: "heart", life: "heart", health: "heart", bag2: "bag",
};

export const ICON_NAMES = Object.keys(ICONS);

export function iconName(src: unknown): string | null {
  if (typeof src !== "string" || !src.startsWith("icon:")) return null;
  const raw = src.slice(5).trim().toLowerCase();
  const name = ICONS[raw] ? raw : ALIASES[raw];
  return name && ICONS[name] ? name : null;
}

/** SVG (czarne kształty) - w DOM używany jako maska, więc kolor daje ImageColor3 */
export function iconSvg(name: string): string {
  const parts = (ICONS[name] ?? ICONS.circle).map(([kind, d]) => (kind === "f" ? `<path d="${d}" fill="#000"/>` : `<path d="${d}" fill="none" stroke="#000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${parts.join("")}</svg>`;
}

export const iconDataUrl = (name: string) => "data:image/svg+xml;utf8," + encodeURIComponent(iconSvg(name));
