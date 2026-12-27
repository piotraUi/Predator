// Umowy między pakietami: usługi, które jeden pakiet udostępnia (ctx.provide), a inne wołają (ctx.service).
// Pakiety trzymają się TYCH interfejsów; nowe metody dopisuj opcjonalnie (?) w swojej usłudze i opisz w docs/studio3d-v2.md.
// Nowe usługi dopisuje się przez rozszerzenie StudioServices w swoim folderze:
//   declare module "../services.ts" { interface StudioServices { moja?: MojaUsluga } }
import type { WorldData } from "../../../shared/types.ts";

export type V3 = [number, number, number];

export interface CameraState {
  eye: V3;
  target: V3;
  /** pole widzenia w stopniach */
  fov?: number;
}

/** Widok 3D (silnik Apex) - dostarcza pakiet 2 */
export interface ViewportService {
  readonly ready: boolean;
  /** ustaw kamerę na obiekty (klawisz F); brak id = całe zaznaczenie */
  focus(ids?: readonly string[]): void;
  getCamera(): CameraState;
  setCamera(c: CameraState, animate?: boolean): void;
  /** id najbliższego obiektu pod punktem ekranu (współrzędne względem widoku) albo undefined */
  pick(x: number, y: number): string | undefined;
  /** punkt w świecie na wysokości podłoża pod punktem ekranu (do upuszczania z Toolboksu) */
  groundPoint(x: number, y: number): V3 | undefined;
  /** miniaturka widoku jako data URL (do okładki gry) */
  screenshot(width?: number, height?: number): Promise<string>;
  /** pokazuje / chowa pomocnicze rysunki (siatka, ramki, światła) */
  setOverlay(name: "grid" | "bounds" | "lights" | "names", on: boolean): void;
}

/** Test gry w Studiu (Graj / Graj tutaj / Uruchom / Serwer) - dostarcza pakiet 7 */
export interface PlaytestService {
  readonly state: "idle" | "starting" | "running" | "stopping";
  /**
   * play = Graj (okno gry, start w SpawnLocation), here = Graj tutaj (start tam, gdzie patrzy kamera),
   * run = Uruchom (serwer i jeden gracz bez okna gry, wyniki w Wyjściu), server = jak run, ale z kilkoma symulowanymi graczami
   */
  start(mode: "play" | "here" | "run" | "server", opts?: { players?: number }): Promise<void>;
  stop(): Promise<void>;
}

/** Zapis, wczytanie, publikacja, eksport - dostarcza pakiet 7 */
export interface SessionService {
  /** zapisuje grę (serwer albo plik, zależnie skąd pochodzi); quiet = bez komunikatu */
  save(quiet?: boolean): Promise<void>;
  exportFile(): Promise<void>;
  publish(): Promise<void>;
  /** WorldData do gry / testu (stary format + studio3, jeśli potrzebne) */
  toWorld(): WorldData;
}

/** Edytor skryptów - dostarcza pakiet 5 */
export interface ScriptEditorService {
  open(scriptId: string, line?: number): void;
  close(scriptId: string): void;
  /** sprawdza składnię skryptu; zwraca listę błędów */
  check(scriptId: string): { line: number; message: string }[];
}

/** Edytor GUI na ekranie (nakładka na widoku) - dostarcza pakiet 4 */
export interface GuiEditorService {
  /** włącza edycję danego ScreenGui / SurfaceGui / BillboardGui na widoku */
  edit(guiId: string): void;
  stop(): void;
  readonly editing: string | undefined;
}

/** Toolbox - dostarcza pakiet 3 */
export interface ToolboxService {
  /** wstawia model z Toolboksu (id z toolbox*.ts) w punkcie świata (brak = przed kamerą); zwraca utworzone obiekty */
  insertModel(modelId: string, at?: V3): string[];
}

/** Asystent AI i narzędzia MCP - dostarcza pakiet 7 */
export interface AssistantService {
  open(): void;
}

/** Wszystkie usługi (każda opcjonalna: pakiet mógł jeszcze jej nie zarejestrować) */
export interface StudioServices {
  viewport?: ViewportService;
  playtest?: PlaytestService;
  session?: SessionService;
  scripts?: ScriptEditorService;
  guiEditor?: GuiEditorService;
  toolbox?: ToolboxService;
  assistant?: AssistantService;
}
