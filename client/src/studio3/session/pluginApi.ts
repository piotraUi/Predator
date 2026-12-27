// API wtyczek Studia 3D v2 (docs/studio3d-v2.md, rozdział 9). Wtyczka działa w odizolowanej ramce i wysyła tu polecenia;
// każde sprawdza Studio i wykonuje WYŁĄCZNIE przez InstanceTree (schemat, zasady rodziców, limity), więc wtyczka nie zepsuje drzewa.
import { InstError, resolveClassName, type InstanceTree, type NodeJSON } from "../../../../shared/inst/index.ts";

export const MAX_PLUGIN_CREATES = 300;
export const MAX_PLUGIN_MS = 15_000;

export interface PluginApiHost {
  tree: InstanceTree;
  selection(): string[];
  log(text: string): void;
  toast(text: string): void;
}

const lc = (v: unknown, max = 200) => (typeof v === "string" ? v.slice(0, max) : "");

/** Jedna sesja uruchomienia wtyczki: liczy limity i pilnuje, żeby begin/end się zgadzały */
export class PluginSession {
  created = 0;
  private open = 0;
  constructor(private h: PluginApiHost) {}

  private inst(id: unknown) {
    const i = this.h.tree.get(lc(id, 100));
    if (!i) throw new InstError("nie ma takiego obiektu");
    return i;
  }

  /** wywołanie polecenia z wtyczki; zwraca wynik (JSON) albo rzuca błąd po polsku */
  call(method: string, args: unknown[]): unknown {
    const t = this.h.tree;
    switch (method) {
      case "selection":
        return this.h.selection().map((id) => t.get(id)).filter((i) => !!i).slice(0, 200).map((i) => t.toNode(i!));
      case "find": {
        const q = (args[0] ?? {}) as { class?: string; name?: string; path?: string };
        if (typeof args[0] === "string") return this.call("find", [{ name: args[0] }]);
        const cls = q.class ? resolveClassName(lc(q.class)) : undefined;
        const name = lc(q.name).toLowerCase();
        const path = lc(q.path).toLowerCase();
        const out: NodeJSON[] = [];
        for (const i of t.descendants()) {
          if (cls && !i.isA(cls)) continue;
          if (name && !i.name.toLowerCase().includes(name)) continue;
          if (path && !t.pathOf(i).toLowerCase().includes(path)) continue;
          out.push({ ...t.toNode(i), k: undefined });
          if (out.length >= 200) break;
        }
        return out;
      }
      case "create": {
        if (this.created >= MAX_PLUGIN_CREATES) throw new InstError(`Wtyczka może utworzyć najwyżej ${MAX_PLUGIN_CREATES} obiektów naraz`);
        const props = args[2] && typeof args[2] === "object" && !Array.isArray(args[2]) ? (args[2] as Record<string, unknown>) : {};
        const i = t.create(lc(args[0]), this.inst(args[1]), { props });
        this.created++;
        return i.id;
      }
      case "set":
        t.setProp(this.inst(args[0]), lc(args[1], 60), args[2]);
        return true;
      case "move":
        t.setParent(this.inst(args[0]), this.inst(args[1]), typeof args[2] === "number" ? args[2] : undefined);
        return true;
      case "destroy":
        t.destroy(this.inst(args[0]));
        return true;
      case "begin":
        t.begin(lc(args[0], 60) || "Wtyczka");
        this.open++;
        return true;
      case "end":
        if (this.open > 0) {
          this.open--;
          t.end();
        }
        return true;
      case "log":
        this.h.log(lc(args[0], 500));
        return true;
      case "toast":
        this.h.toast(lc(args[0], 200));
        return true;
      // ----- zgodność ze starymi wtyczkami (Studio 3D v1): klocki jako płaskie opisy -----
      case "partCount":
        return t.ofClass("BasePart").length;
      case "addPart": {
        if (this.created >= MAX_PLUGIN_CREATES) throw new InstError(`Wtyczka może dodać najwyżej ${MAX_PLUGIN_CREATES} klocków naraz`);
        const o = (args[0] ?? {}) as Record<string, unknown>;
        const n = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);
        const props: Record<string, unknown> = {
          Name: typeof o.name === "string" ? o.name.slice(0, 30) : "Klocek",
          Position: [n(o.x, 0), n(o.y, 1), n(o.z, 0)],
          Size: [n(o.sx, 4), n(o.sy, 1), n(o.sz, 2)],
        };
        if (typeof o.color === "string" && /^#[0-9a-f]{6}$/i.test(o.color)) props.Color = o.color;
        if (typeof o.shape === "string") props.Shape = o.shape;
        if (o.transparency !== undefined) props.Transparency = n(o.transparency, 0);
        if (o.collide === false) props.CanCollide = false;
        t.create("Part", t.service("Workspace"), { props });
        this.created++;
        return true;
      }
      default:
        throw new InstError("Nieznane polecenie: " + method);
    }
  }

  /** zamyka niedomknięte begin (wtyczka padła w środku serii) */
  finish() {
    while (this.open > 0) {
      this.open--;
      this.h.tree.end();
    }
  }
}

/** Plugin od Predatora: prosty przykład używający API drzewa (schody z klocków w grupie, jeden krok cofania) */
export const EXAMPLE_PLUGIN = {
  id: "stairs",
  name: "Schody",
  icon: "🪜",
  description: "Przykładowa wtyczka: buduje schody (Model z klocków) przed kamerą. Pokazuje studio.create / begin / end.",
  code: `// Wtyczka Studia 3D: dostajesz obiekt "studio".
// studio.create(klasa, rodzic, właściwości) -> id    studio.set(id, właściwość, wartość)
// studio.find({class, name}) -> lista    studio.selection() -> lista    studio.begin("opis") / studio.end()
const ws = (await studio.find({ class: "Workspace" }))[0].id;
studio.begin("Schody");
const model = await studio.create("Model", ws, { Name: "Schody" });
for (let i = 0; i < 8; i++) {
  await studio.create("Part", model, { Name: "Stopień " + (i + 1), Position: [0, 0.5 + i, i * 2], Size: [6, 1, 2], Color: "#9aa4b2" });
}
studio.end();
studio.toast("Gotowe: schody");
`,
};
