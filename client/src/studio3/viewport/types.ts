// Rozszerzenia usługi widoku (pakiet 2) ponad ViewportService z services.ts - dla innych pakietów: ctx.service("viewport") as ViewportServiceEx.
import type { CameraState, ViewportService } from "../services.ts";

export interface CameraBookmark extends CameraState {
  name: string;
}

export interface ViewportServiceEx extends ViewportService {
  /** zakładki kamery (zapisywane w ustawieniach Studia) */
  bookmarks(): CameraBookmark[];
  addBookmark(name?: string): CameraBookmark;
  gotoBookmark(index: number): void;
  removeBookmark(index: number): void;
  /** pokaż całą scenę */
  frameAll(): void;
  /** punkt na ścianie pod kursorem (do wstawiania obiektów): punkt, normalna, id klocka (brak = teren / podłoże) */
  surfaceAt(x: number, y: number): { point: [number, number, number]; normal: [number, number, number]; id?: string } | undefined;
  /** zaznacza obiekty w prostokącie widoku (px względem widoku) */
  selectInRect(x0: number, y0: number, x1: number, y1: number, add?: boolean): string[];
  /** wymiary widoku w pikselach CSS */
  size(): { w: number; h: number };
  /** pokazuje / chowa wszystkie rysunki pomocnicze (ramki, uchwyty, siatkę) - np. do zrzutu ekranu */
  setHelpersHidden(hidden: boolean): void;
}

/** klucze ustawień (ctx.settings, w localStorage jako studio3.<klucz>) */
export const SETTINGS = {
  grid: "viewport.grid",
  bounds: "viewport.bounds",
  lights: "viewport.lights",
  names: "viewport.names",
  wire: "viewport.wire",
  collide: "viewport.collide",
  snap: "viewport.snap",
  moveStep: "viewport.moveStep",
  rotStep: "viewport.rotStep",
  surface: "viewport.surface",
  space: "viewport.space",
  pivot: "viewport.pivot",
  speed: "viewport.speed",
  camera: "viewport.camera",
  bookmarks: "viewport.bookmarks",
} as const;
