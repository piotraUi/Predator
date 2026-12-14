// Filmy na ekranach w grach 3D (np. Kino): wspólne dla serwera, symulacji gry i klienta.
// Bezpieczeństwo: gra (skrypt Lua) podaje tylko id filmu z biblioteki serwera (biała lista wgrana przez admina
// w panelu "Aplikacje"), nigdy adresu. Klient sam składa adres pliku na NASZYM serwerze: /filmy/<id>.mp4.

/** id filmu: małe litery, cyfry i myślniki (to też nazwa pliku na dysku serwera) */
export const VIDEO_ID_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;
export const isVideoId = (v: unknown): v is string => typeof v === "string" && VIDEO_ID_RE.test(v);

/** film z biblioteki serwera */
export interface VideoInfo {
  id: string;
  title: string;
  /** długość w sekundach (0 = nieznana) */
  duration: number;
  /** serial (show), do którego należy odcinek: id i tytuł; brak = pojedynczy film */
  show?: string;
  showTitle?: string;
}

/** serial (show) w bibliotece serwera: odcinki to filmy z tym samym `show`, w kolejności wgrania */
export interface ShowInfo {
  id: string;
  title: string;
  /** ile odcinków */
  count: number;
}

/** adres pliku filmu względem serwera (aplikacja .exe / APK dokleja adres serwera) */
export const videoPath = (id: string) => (isVideoId(id) ? `/filmy/${id}.mp4` : "");

/** Stan ekranu wysyłany graczom ("video"). `t` = pozycja filmu w sekundach w chwili wysłania - klient dolicza
 *  czas od odebrania, więc nie trzeba porównywać zegarów komputerów. */
export interface ScreenVideoMsg {
  /** nazwa klocka-ekranu */
  part: string;
  /** id filmu; brak = ekran wyłączony */
  video?: string;
  t?: number;
  paused?: boolean;
  /** długość filmu (0 = nieznana) */
  dur?: number;
  loop?: boolean;
}

/** Stan odtwarzania na serwerze: film "zaczął się" w chwili `startAt` (ms, zegar serwera), a pauza zatrzymuje pozycję. */
export interface ScreenVideoState {
  video: string;
  startAt: number;
  /** pozycja zatrzymana pauzą (s); null = gra */
  pausedAt: number | null;
  duration: number;
  loop: boolean;
}

/** pozycja filmu w sekundach w chwili `now` (ms) - z pętlą albo zatrzymana na końcu */
export function videoPosition(s: ScreenVideoState, now: number): number {
  const raw = s.pausedAt ?? Math.max(0, (now - s.startAt) / 1000);
  if (s.duration > 0) return s.loop ? raw % s.duration : Math.min(raw, s.duration);
  return raw;
}

/** czy film się skończył (bez pętli, przy znanej długości) */
export const videoEnded = (s: ScreenVideoState, now: number) => !s.loop && s.duration > 0 && s.pausedAt === null && (now - s.startAt) / 1000 >= s.duration;

/** wiadomość do graczy o stanie ekranu */
export function videoMsg(part: string, s: ScreenVideoState | null, now: number): ScreenVideoMsg {
  if (!s) return { part };
  return { part, video: s.video, t: Math.round(videoPosition(s, now) * 1000) / 1000, paused: s.pausedAt !== null || videoEnded(s, now), dur: s.duration, loop: s.loop };
}

/**
 * Synchronizacja odtwarzacza z serwerem: co zrobić, gdy film gra na pozycji `actual`, a powinien na `expected`.
 * Duża różnica = przeskok (seek); mała = lekkie przyspieszenie / zwolnienie, żeby dogonić bez szarpnięcia obrazu.
 */
export function syncPlayback(actual: number, expected: number, opts: { seekOver?: number; tolerance?: number } = {}): { seek: number | null; rate: number } {
  const seekOver = opts.seekOver ?? 1.0;
  const tol = opts.tolerance ?? 0.08;
  const drift = expected - actual;
  if (!Number.isFinite(drift) || Math.abs(drift) > seekOver) return { seek: Math.max(0, expected), rate: 1 };
  if (Math.abs(drift) <= tol) return { seek: null, rate: 1 };
  // do 5% szybciej / wolniej - niesłyszalne, a 0,5 s nadrabia w ok. 10 s
  return { seek: null, rate: 1 + Math.max(-0.05, Math.min(0.05, drift * 0.1)) };
}

/** głośność filmu w zależności od odległości od ekranu: pełna do `range`, cichnie do zera w 2 * range */
export function videoVolume(dist: number, range: number): number {
  const r = Math.max(1, range);
  if (dist <= r) return 1;
  if (dist >= 2 * r) return 0;
  const k = 1 - (dist - r) / r;
  return k * k;
}

/** dopasowanie obrazu filmu do ekranu bez rozciągania (czarne pasy): szerokość i wysokość obrazu na ścianie */
export function letterbox(screenW: number, screenH: number, videoW: number, videoH: number): [number, number] {
  if (!(videoW > 0 && videoH > 0 && screenW > 0 && screenH > 0)) return [screenW, screenH];
  const va = videoW / videoH, sa = screenW / screenH;
  return va >= sa ? [screenW, screenW / va] : [screenH * va, screenH];
}

/** tytuł filmu -> id (bez polskich znaków, małe litery, myślniki); pusty wynik = "film" */
export function videoIdFrom(title: string): string {
  const map: Record<string, string> = { ą: "a", ć: "c", ę: "e", ł: "l", ń: "n", ó: "o", ś: "s", ź: "z", ż: "z" };
  const s = title
    .toLowerCase()
    .replace(/[ąćęłńóśźż]/g, (c) => map[c] ?? c)
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  return s || "film";
}
