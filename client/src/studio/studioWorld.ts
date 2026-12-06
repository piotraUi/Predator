// Świat Studia bez silnika graficznego: lekka lista klocków, które widzi Apex (apexViewport.ts).
// Ten sam interfejs, którego Studio używało w WorldView (add / apply / remove / clear / load, mapa meshes),
// ale zamiast siatek Babylona trzyma tylko dane gry i dwa znaczniki na klocek (ramka zaznaczenia, schowany).
import type { TerrainGrid } from "../../../shared/terrain.ts";
import type { AnimDef, CharacterDef, Part, ToolDef } from "../../../shared/types.ts";

/** klocek na planszy Studia (to, co dawniej było siatką w Babylonie) */
export interface StudioMesh {
  readonly id: string;
  /** dane klocka (ten sam obiekt, który leży w data.parts) */
  part: Part;
  /** rysuje ramkę zaznaczenia */
  showBoundingBox: boolean;
  /** false = schowany w Studiu (nie rysuje się) */
  isVisible: boolean;
}

export class StudioWorld {
  readonly meshes = new Map<string, StudioMesh>();
  /** teren (siatka wysokości) */
  readonly terrain: { current: TerrainGrid | null } = { current: null };
  /** niebo: zwykły kolor albo gotowe niebo (id) */
  sky: { color: string; skybox: string | null | undefined };
  /** wołane po zmianie terenu / nieba (Apex przebudowuje wtedy swoje kopie) */
  onTerrain?: (g: TerrainGrid | null) => void;
  onSky?: () => void;

  constructor(opts: { skyColor?: string; skybox?: string | null } = {}) {
    this.sky = { color: opts.skyColor ?? "#8ec8ff", skybox: opts.skybox };
  }

  /** narzędzia, postacie i animacje czyta Apex wprost z danych gry */
  setTools(_tools: ToolDef[]) {}
  setCharacters(_chars: CharacterDef[], _anims: AnimDef[]) {}

  setTerrain(grid: TerrainGrid | null) {
    this.terrain.current = grid;
    this.onTerrain?.(grid);
  }
  setSky(color: string) {
    this.sky = { color, skybox: null };
    this.onSky?.();
  }
  setSkybox(id: string | null | undefined) {
    this.sky = { ...this.sky, skybox: id };
    this.onSky?.();
  }

  add(part: Part) {
    const old = this.meshes.get(part.id);
    const m: StudioMesh = old ?? { id: part.id, part, showBoundingBox: false, isVisible: true };
    m.part = part;
    this.meshes.set(part.id, m);
    return m;
  }
  /** klocek zmienił pola (ten sam obiekt albo nowa wersja) */
  apply(part: Part) {
    const m = this.meshes.get(part.id);
    if (m) m.part = part;
  }
  remove(id: string) {
    this.meshes.delete(id);
  }
  load(parts: Part[]) {
    for (const p of parts) this.add(p);
  }
  clear() {
    this.meshes.clear();
  }
}
