// Łącznik między pokojami Studia a ukrytym podglądem admina (StudioWatchRoom).
// Przepływ jest tylko w jedną stronę: pokój Studia nadaje zdarzenia, a obserwator słucha.
// Obserwator nie jest klientem pokoju Studia, więc nie ma go na żadnej liście, w liczbie miejsc ani w wiadomościach.
import type { WorldData } from "../../shared/types.ts";

export interface StudioEditor {
  sid: string;
  userId: number;
  username: string;
  color: string;
}

/** to, co obserwator może odczytać z działającego pokoju Studia */
export interface StudioSession {
  data(): WorldData;
  editors(): StudioEditor[];
  /** ostatnie znane położenie każdego twórcy (wiadomość "cursor" albo "cursor2d") */
  cursors(): [type: "cursor" | "cursor2d", payload: unknown][];
}

export type StudioListener = (type: string, payload: unknown) => void;

const sessions = new Map<number, Set<StudioSession>>();
const listeners = new Map<number, Set<StudioListener>>();

export const studioHub = {
  open(worldId: number, s: StudioSession) {
    const set = sessions.get(worldId) ?? new Set();
    sessions.set(worldId, set.add(s));
  },
  close(worldId: number, s: StudioSession) {
    const set = sessions.get(worldId);
    set?.delete(s);
    if (set && !set.size) sessions.delete(worldId);
  },
  sessions: (worldId: number) => [...(sessions.get(worldId) ?? [])],
  /** ile osób edytuje teraz grę (obserwatorzy się nie liczą - nie ma ich w pokojach) */
  count: (worldId: number) => studioHub.sessions(worldId).reduce((n, s) => n + s.editors().length, 0),
  listen(worldId: number, fn: StudioListener): () => void {
    const set = listeners.get(worldId) ?? new Set();
    listeners.set(worldId, set.add(fn));
    return () => {
      set.delete(fn);
      if (!set.size && listeners.get(worldId) === set) listeners.delete(worldId);
    };
  },
  /** czy ktoś (ukryty podgląd admina) słucha tej gry */
  watching: (worldId: number) => (listeners.get(worldId)?.size ?? 0) > 0,
  emit(worldId: number, type: string, payload: unknown) {
    for (const fn of listeners.get(worldId) ?? []) {
      // błąd u obserwatora nie może przeszkodzić twórcom
      try {
        fn(type, payload);
      } catch (e) {
        console.warn("Studio: podgląd", e);
      }
    }
  },
};
