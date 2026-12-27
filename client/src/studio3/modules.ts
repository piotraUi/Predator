// Lista modułów Studia 3D v2: każdy pakiet ma swój folder i funkcję register(ctx) w folder/index.ts.
// Ten plik się nie zmienia - pakiety nie edytują cudzych folderów ani tej listy.
import type { StudioContext } from "./context.ts";

/** zwraca (opcjonalnie) funkcję sprzątającą wołaną przy zamknięciu Studia */
export type Register = (ctx: StudioContext) => void | (() => void) | Promise<void | (() => void)>;

export interface ModuleEntry {
  id: string;
  /** pakiet-właściciel (docs/studio3d-v2.md, rozdział 12) */
  owner: number;
  load: () => Promise<{ register: Register }>;
}

/** kolejność ma znaczenie tylko przy rejestracji paneli i poleceń o tym samym order */
export const MODULES: ModuleEntry[] = [
  { id: "viewport", owner: 2, load: () => import("./viewport/index.ts") },
  { id: "panels", owner: 3, load: () => import("./panels/index.ts") },
  { id: "gui", owner: 4, load: () => import("./gui/index.ts") },
  { id: "scripting", owner: 5, load: () => import("./scripting/index.ts") },
  { id: "world", owner: 6, load: () => import("./world/index.ts") },
  { id: "session", owner: 7, load: () => import("./session/index.ts") },
];
