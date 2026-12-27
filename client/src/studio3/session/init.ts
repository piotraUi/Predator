// Dane startowe sesji Studia (skąd pochodzi gra, gdzie ją zapisać). Wypełnia je studio3.ts przed załadowaniem modułów.
import type { GameMeta } from "../../../../shared/gamefile.ts";
import type { WorldData } from "../../../../shared/types.ts";
import type { StudioContext } from "../context.ts";

export interface SessionInit {
  meta: GameMeta;
  /** gra z serwera */
  worldId?: number;
  owner?: boolean;
  published?: boolean;
  /** gra z pliku .pgame */
  file?: { path?: string; fileName?: string };
  /** otwarcie innego ekranu aplikacji (home, studio, play...) */
  go: (screen: string, params?: Record<string, unknown>) => void;
  /** dane wczytane przy starcie - do wykrycia kopii zapasowej */
  initial?: WorldData;
}

const inits = new WeakMap<StudioContext, SessionInit>();
export const setSessionInit = (ctx: StudioContext, init: SessionInit) => void inits.set(ctx, init);
export const getSessionInit = (ctx: StudioContext): SessionInit | undefined => inits.get(ctx);
