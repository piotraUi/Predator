// Most współpracy: wysyła lokalne zmiany drzewa do serwera (wiadomość "inst") i stosuje cudze. Bez DOM i bez Colyseusa -
// nadajnik jest wstrzykiwany, więc całość testuje się z serwerem udawanym przez RemoteTree.
import { syncTree, type ChangeEvent, type InstanceTree, type TreeFile } from "../../../../shared/inst/index.ts";

export const MAX_CHUNK = 300;

export interface BridgeOpts {
  send(type: string, payload: unknown): void;
  /** po nieudanym zastosowaniu cudzej zmiany prosimy o pełny stan (opóźnione, żeby nie zalać serwera) */
  schedule?: (fn: () => void, ms: number) => () => void;
  flushMs?: number;
  onConflict?(text: string): void;
}

export class InstBridge {
  private queue: ChangeEvent[] = [];
  private cancelFlush: (() => void) | null = null;
  private flushing = false;
  private cancelResync: (() => void) | null = null;
  private off: () => void;
  private schedule: NonNullable<BridgeOpts["schedule"]>;
  seq = 0;
  /** ile zmian od współpracowników nie dało się zastosować (np. obiekt już usunięty) */
  skipped = 0;
  synced = false;

  constructor(private tree: InstanceTree, private o: BridgeOpts) {
    this.schedule = o.schedule ?? ((fn, ms) => {
      const id = setTimeout(fn, ms);
      return () => clearTimeout(id);
    });
    // lokalne zmiany, także cofanie i ponawianie (inni muszą zobaczyć to samo); cudze i wczytywanie nie wracają do serwera
    this.off = tree.onBatch((b) => {
      if (b.origin === "remote" || b.origin === "load" || !this.synced) return;
      this.queue.push(...b.changes);
      if (!this.flushing) {
        this.flushing = true;
        this.cancelFlush = this.schedule(() => this.flush(), o.flushMs ?? 30);
      }
    });
  }

  /** wysyła zebrane zmiany (w paczkach do MAX_CHUNK) */
  flush() {
    this.cancelFlush?.();
    this.cancelFlush = null;
    this.flushing = false;
    while (this.queue.length) this.o.send("inst", { changes: this.queue.splice(0, MAX_CHUNK) });
  }

  hello() {
    this.o.send("inst:hello", {});
  }

  /** wiadomość z serwera */
  receive(type: string, m: unknown) {
    const p = m as Record<string, unknown>;
    if (type === "inst:sync") {
      // pełny stan z serwera: lokalne niewysłane zmiany przepadają (ostatnia zmiana serwera wygrywa)
      this.queue = [];
      syncTree(this.tree, p.file as TreeFile, "remote");
      this.seq = Number(p.seq) || 0;
      this.synced = true;
    } else if (type === "inst") {
      const changes = Array.isArray(p.changes) ? (p.changes as ChangeEvent[]) : [];
      let failed = 0;
      this.tree.batch("Współpraca", () => {
        for (const c of changes) {
          try {
            this.tree.applyChange(c, "remote");
          } catch {
            failed++;
          }
        }
      }, "remote");
      this.seq = Number(p.seq) || this.seq + 1;
      if (failed) {
        this.skipped += failed;
        this.cancelResync ??= this.schedule(() => {
          this.cancelResync = null;
          this.hello();
        }, 400);
      }
    } else if (type === "inst:conflict") this.o.onConflict?.(String(p.text ?? "Konflikt zmian"));
  }

  dispose() {
    this.off();
    this.cancelFlush?.();
    this.cancelResync?.();
  }
}
