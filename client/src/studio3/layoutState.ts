// Stan układu okien Studia 3D v2 - czysta logika (bez DOM): domyślny układ, wczytanie i naprawa zapisu, przenoszenie paneli między dokami.
// Właściciel: pakiet 3. Testy: layoutState.test.ts. Zapis w ustawieniach pod kluczem "layout" (wersja 2; wersja 1 jest przenoszona).

export type Side = "left" | "right" | "bottom";
export const SIDES: Side[] = ["left", "right", "bottom"];

export interface DockGroup {
  /** panele jako zakładki (kolejność = kolejność zakładek) */
  tabs: string[];
  active?: string;
}

export interface LayoutState {
  version: 2;
  /** każdy dok ma do dwóch grup ułożonych jedna nad drugą (po prawej: Eksplorator nad Właściwościami) */
  docks: Record<Side, DockGroup[]>;
  /** szerokość lewego / prawego doku, wysokość dolnego (px) */
  size: Record<Side, number>;
  /** jaką część doku zajmuje pierwsza grupa (0.2-0.8), gdy są dwie */
  split: Record<Side, number>;
  collapsed: Partial<Record<Side, boolean>>;
  ribbonTab?: string;
  ribbonCollapsed?: boolean;
  /** telefon: wysokość otwartego arkusza jako ułamek ekranu */
  sheet?: number;
}

export interface PanelInfo {
  id: string;
  defaultDock: string;
  order?: number;
  hiddenByDefault?: boolean;
}

export const MAX_GROUPS = 2;
const LIMITS: Record<Side, [number, number]> = { left: [160, 560], right: [180, 620], bottom: [90, 600] };
export const DEFAULT_SIZE: Record<Side, number> = { left: 270, right: 310, bottom: 110 };
/** domyślne szerokości jako część ekranu (1920 px: 278 / 317; 1366 px: 198 / 225) */
export const scaledSize = (width: number): Partial<Record<Side, number>> => ({ left: clamp(Math.round(width * 0.145), 190, 280), right: clamp(Math.round(width * 0.165), 220, 320) });

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const byOrder = (a: PanelInfo, b: PanelInfo) => (a.order ?? 50) - (b.order ?? 50);

/** domyślny układ: Toolbox z lewej, Eksplorator nad Właściwościami po prawej, reszta (Wyjście...) na dole */
export function defaultLayout(panels: readonly PanelInfo[], width = 1600): LayoutState {
  const st: LayoutState = {
    version: 2,
    docks: { left: [], right: [], bottom: [] },
    size: { ...DEFAULT_SIZE, ...scaledSize(width) },
    split: { left: 0.5, right: 0.5, bottom: 0.5 },
    collapsed: {},
  };
  const list = [...panels].filter((p) => !p.hiddenByDefault).sort(byOrder);
  for (const p of list) {
    if (p.defaultDock !== "left" && p.defaultDock !== "right" && p.defaultDock !== "bottom") continue;
    place(st, p.id, p.defaultDock);
  }
  return st;
}

/** wkłada panel do doku według zwyczaju: Właściwości w drugiej grupie prawego doku, reszta jako zakładki pierwszej grupy */
function place(st: LayoutState, id: string, side: Side) {
  const groups = st.docks[side];
  if (side === "right" && id === "properties" && groups.length === 1 && groups[0].tabs.length) groups.push({ tabs: [id] });
  else if (side === "right" && id === "properties") groups.push({ tabs: [id] });
  else if (groups.length) groups[0].tabs.push(id);
  else groups.push({ tabs: [id] });
}

export function sideOf(st: LayoutState, id: string): Side | null {
  for (const s of SIDES) if (st.docks[s].some((g) => g.tabs.includes(id))) return s;
  return null;
}
export function groupOf(st: LayoutState, id: string): { side: Side; index: number } | null {
  for (const s of SIDES) {
    const i = st.docks[s].findIndex((g) => g.tabs.includes(id));
    if (i >= 0) return { side: s, index: i };
  }
  return null;
}

/** Naprawia zapis: nieznane panele znikają, powtórzenia też, puste grupy się zwijają, rozmiary mieszczą się w granicach; nowe panele trafiają do swojego doku. */
export function normalizeLayout(raw: unknown, panels: readonly PanelInfo[], width = 1600): LayoutState {
  const known = new Map(panels.map((p) => [p.id, p]));
  const saved = migrate(raw);
  if (!saved) return defaultLayout(panels, width);
  const seen = new Set<string>();
  const st: LayoutState = {
    version: 2,
    docks: { left: [], right: [], bottom: [] },
    size: { ...DEFAULT_SIZE, ...scaledSize(width) },
    split: { left: 0.5, right: 0.5, bottom: 0.5 },
    collapsed: {},
    ribbonTab: typeof saved.ribbonTab === "string" ? saved.ribbonTab : undefined,
    ribbonCollapsed: saved.ribbonCollapsed === true,
    sheet: typeof saved.sheet === "number" ? clamp(saved.sheet, 0.2, 0.85) : undefined,
  };
  for (const s of SIDES) {
    const [lo, hi] = LIMITS[s];
    const sz = saved.size?.[s];
    st.size[s] = typeof sz === "number" && Number.isFinite(sz) ? clamp(sz, lo, hi) : st.size[s];
    const sp = saved.split?.[s];
    st.split[s] = typeof sp === "number" && Number.isFinite(sp) ? clamp(sp, 0.2, 0.8) : 0.5;
    if (saved.collapsed?.[s] === true) st.collapsed[s] = true;
    for (const g of Array.isArray(saved.docks?.[s]) ? saved.docks[s] : []) {
      const tabs = (Array.isArray(g?.tabs) ? g.tabs : []).filter((id): id is string => typeof id === "string" && known.has(id) && known.get(id)!.defaultDock !== "center")
        .filter((id, i, arr) => !seen.has(id) && arr.indexOf(id) === i);
      tabs.forEach((id) => seen.add(id));
      if (!tabs.length || st.docks[s].length >= MAX_GROUPS) {
        // nadmiarowa grupa: panele dołączają do poprzedniej
        if (tabs.length && st.docks[s].length) st.docks[s][st.docks[s].length - 1].tabs.push(...tabs);
        continue;
      }
      st.docks[s].push(typeof g.active === "string" && tabs.includes(g.active) ? { tabs, active: g.active } : { tabs });
    }
  }
  // nowo zarejestrowane panele (np. dodane w nowszej wersji) wchodzą do swojego doku
  for (const p of [...panels].sort(byOrder)) {
    if (seen.has(p.id) || p.hiddenByDefault) continue;
    if (p.defaultDock === "left" || p.defaultDock === "right" || p.defaultDock === "bottom") {
      place(st, p.id, p.defaultDock);
      seen.add(p.id);
    }
  }
  return st;
}

/** wersja 1 (jedna lista paneli na dok) -> wersja 2 (grupy) */
function migrate(raw: unknown): LayoutState | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (r.version === 2) return raw as LayoutState;
  if (r.version === 1) {
    const old = r as { docks?: Record<string, string[]>; active?: Record<string, string>; size?: Record<string, number>; collapsed?: Record<string, boolean>; ribbonTab?: string };
    const docks = { left: [], right: [], bottom: [] } as LayoutState["docks"];
    for (const s of SIDES) {
      const tabs = Array.isArray(old.docks?.[s]) ? old.docks![s] : [];
      if (s === "right" && tabs.includes("properties") && tabs.some((t) => t !== "properties")) {
        docks.right = [{ tabs: tabs.filter((t) => t !== "properties"), ...(old.active?.[s] ? { active: old.active[s] } : {}) }, { tabs: ["properties"] }];
      } else if (tabs.length) docks[s] = [{ tabs: [...tabs], ...(old.active?.[s] ? { active: old.active[s] } : {}) }];
    }
    return { version: 2, docks, size: { ...DEFAULT_SIZE, ...(old.size as Partial<Record<Side, number>>) }, split: { left: 0.5, right: 0.5, bottom: 0.5 }, collapsed: (old.collapsed ?? {}) as LayoutState["collapsed"], ribbonTab: old.ribbonTab };
  }
  return null;
}

// ---------- zmiany układu (czyste: zwracają nowy stan) ----------
const copy = (st: LayoutState): LayoutState => JSON.parse(JSON.stringify(st)) as LayoutState;

function detach(st: LayoutState, id: string) {
  for (const s of SIDES) {
    for (const g of st.docks[s]) {
      const i = g.tabs.indexOf(id);
      if (i < 0) continue;
      g.tabs.splice(i, 1);
      if (g.active === id) g.active = g.tabs[Math.min(i, g.tabs.length - 1)];
    }
    st.docks[s] = st.docks[s].filter((g) => g.tabs.length);
  }
}

/** Przenosi panel do doku. group: numer istniejącej grupy, "new" = nowa grupa (jeśli jest miejsce), brak = pierwsza / jedyna. before: przed którą zakładką. */
export function movePanel(st0: LayoutState, id: string, side: Side, group?: number | "new", before?: string): LayoutState {
  const st = copy(st0);
  detach(st, id);
  const groups = st.docks[side];
  let g: DockGroup;
  if (group === "new" && groups.length < MAX_GROUPS) {
    g = { tabs: [] };
    groups.push(g);
  } else if (typeof group === "number" && groups[group]) g = groups[group];
  else if (groups.length) g = groups[groups.length - 1];
  else {
    g = { tabs: [] };
    groups.push(g);
  }
  const at = before ? g.tabs.indexOf(before) : -1;
  if (at >= 0) g.tabs.splice(at, 0, id);
  else g.tabs.push(id);
  g.active = id;
  st.collapsed[side] = false;
  return st;
}

export function closePanel(st0: LayoutState, id: string): LayoutState {
  const st = copy(st0);
  detach(st, id);
  return st;
}

export function setActive(st0: LayoutState, id: string): LayoutState {
  const st = copy(st0);
  for (const s of SIDES) for (const g of st.docks[s]) if (g.tabs.includes(id)) ((g.active = id), (st.collapsed[s] = false));
  return st;
}

/** aktywny panel grupy (pierwszy, gdy zapis nie wskazuje albo wskazuje nieobecny) */
export const activeOf = (g: DockGroup): string | undefined => (g.active && g.tabs.includes(g.active) ? g.active : g.tabs[0]);

export function setSize(st0: LayoutState, side: Side, px: number): LayoutState {
  const st = copy(st0);
  st.size[side] = clamp(px, ...LIMITS[side]);
  return st;
}
export function setSplit(st0: LayoutState, side: Side, f: number): LayoutState {
  const st = copy(st0);
  st.split[side] = clamp(f, 0.2, 0.8);
  return st;
}
export const sizeLimits = (side: Side) => LIMITS[side];

/** wszystkie panele w dokach */
export function openIds(st: LayoutState): string[] {
  return SIDES.flatMap((s) => st.docks[s].flatMap((g) => g.tabs));
}
