// Edytory pól panelu Właściwości - po jednym na każdy PropType ze schematu. Każdy edytor dostaje bieżącą wartość (albo "zmieszane")
// i zgłasza zmianę przez commit(); sam nie dotyka drzewa. Zmiany ciągłe (suwak, kolor, przeciąganie) zamyka end() - wtedy to jeden krok cofania.
import { SOUND_LIBRARY } from "../../../../shared/soundLibrary.ts";
import { MAX_ASSET, getClass, hasClass, type Instance, type InstanceTree, type JsonValue, type PropDef } from "../../../../shared/inst/index.ts";
import { h } from "../../ui/dom.ts";
import { classIcon } from "./classIcons.ts";
import { popup } from "./menu.ts";
import { evalNumber, fmtNumber, fold } from "./propsLogic.ts";

export interface EditorEnv {
  def: PropDef;
  tree: InstanceTree;
  /** zmiana wartości (jeden krok cofania, chyba że trwa seria live) */
  commit(value: JsonValue): void;
  /** zmiana jednej składowej (wektor X/Y/Z, udim...) bez ruszania reszty u każdego obiektu */
  commitPart(path: (string | number)[], n: number): void;
  /** seria zmian ciągłych (suwak, przeciąganie, paleta kolorów): jeden krok cofania */
  begin(): void;
  end(): void;
  error(msg: string | null): void;
  /** obiekty, których dotyczy edycja */
  items(): readonly Instance[];
  /** zaznacza obiekt w Eksploratorze */
  reveal(id: string): void;
  /** zaznaczony obiekt (do "użyj zaznaczonego" przy referencjach) */
  pickRef(done: (id: string) => void, def: PropDef): void;
  touch: boolean;
}

export interface Editor {
  el: HTMLElement;
  update(value: JsonValue, mixed: boolean): void;
  /** pole ma teraz fokus (nie nadpisujemy tego, co ktoś wpisuje) */
  busy(): boolean;
  focus(): void;
}

const num = (v: JsonValue): number => (typeof v === "number" ? v : 0);
const isBusy = (el: HTMLElement) => el.contains(document.activeElement) && document.activeElement !== document.body;

/** pole liczbowe z wyrażeniami, strzałkami góra/dół i przeciąganiem po uchwycie */
function numberField(env: EditorEnv, get: () => number, set: (n: number) => void, opts: { step: number; int: boolean; min?: number; max?: number; label?: string; cls?: string }) {
  const input = h("input", { type: "text", class: "pe-in pe-num " + (opts.cls ?? ""), inputMode: "decimal", "aria-label": opts.label ?? env.def.label ?? env.def.name, autocomplete: "off" }) as HTMLInputElement;
  let lastShown = "";
  const show = (n: number, mixed: boolean) => {
    lastShown = mixed ? "" : fmtNumber(n, opts.int ? 1 : opts.step);
    input.value = lastShown;
    input.placeholder = mixed ? "—" : "";
    input.classList.toggle("mixed", mixed);
  };
  const apply = (n: number) => {
    const c = Math.min(opts.max ?? Infinity, Math.max(opts.min ?? -Infinity, n));
    set(opts.int ? Math.round(c) : c);
  };
  const commitText = () => {
    if (input.value === lastShown) return;
    if (input.value.trim() === "" && input.classList.contains("mixed")) return;
    const v = evalNumber(input.value);
    if (v === null) {
      env.error("To nie jest liczba");
      input.value = lastShown;
      return;
    }
    env.error(null);
    apply(v);
  };
  input.addEventListener("change", commitText);
  input.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") (commitText(), input.blur());
    else if (e.key === "Escape") ((input.value = lastShown), input.blur());
    else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const base = evalNumber(input.value) ?? get();
      const d = (e.key === "ArrowUp" ? 1 : -1) * opts.step * (e.shiftKey ? 10 : e.altKey ? 0.1 : 1);
      apply(Math.round((base + d) / (opts.step / 100)) * (opts.step / 100));
    }
  });
  input.addEventListener("focus", () => input.select());
  return { input, show };
}

function stepOf(def: PropDef, type: "int" | "number" | "vec") {
  return def.step ?? (type === "int" ? 1 : def.max !== undefined && def.min !== undefined && def.max - def.min <= 2 ? 0.05 : 0.1);
}

export function makeEditor(env: EditorEnv): Editor {
  const d = env.def;
  const ro = !!d.readonly;
  switch (d.type) {
    case "bool": {
      const cb = h("input", { type: "checkbox", class: "pe-check", "aria-label": d.label ?? d.name, disabled: ro }) as HTMLInputElement;
      cb.addEventListener("change", () => env.commit(cb.checked));
      return { el: h("div", { class: "pe-field" }, cb), update: (v, mixed) => ((cb.indeterminate = mixed), (cb.checked = v === true && !mixed)), busy: () => false, focus: () => cb.focus() };
    }
    case "int":
    case "number": {
      const int = d.type === "int";
      const step = stepOf(d, int ? "int" : "number");
      let cur = 0;
      const f = numberField(env, () => cur, (n) => env.commit(n), { step, int, min: d.min, max: d.max });
      f.input.disabled = ro;
      const kids: HTMLElement[] = [f.input];
      let range: HTMLInputElement | null = null;
      if (d.min !== undefined && d.max !== undefined && d.max - d.min <= 1000 && !ro) {
        range = h("input", { type: "range", class: "pe-range", min: d.min, max: d.max, step, "aria-label": (d.label ?? d.name) + " (suwak)" }) as HTMLInputElement;
        range.addEventListener("pointerdown", () => env.begin());
        range.addEventListener("input", () => env.commit(parseFloat(range!.value)));
        const stop = () => env.end();
        range.addEventListener("change", stop);
        range.addEventListener("pointerup", stop);
        range.addEventListener("blur", stop);
        kids.push(range);
      }
      return {
        el: h("div", { class: "pe-field" }, kids),
        update: (v, mixed) => {
          cur = num(v);
          f.show(cur, mixed);
          if (range) range.value = String(cur);
        },
        busy: () => document.activeElement === f.input,
        focus: () => f.input.focus(),
      };
    }
    case "string": {
      const input = h("input", { type: "text", class: "pe-in", "aria-label": d.label ?? d.name, disabled: ro, maxLength: 4000, autocomplete: "off" }) as HTMLInputElement;
      let shown = "";
      const commit = () => input.value !== shown && env.commit(input.value);
      input.addEventListener("change", commit);
      input.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter") (commit(), input.blur());
        else if (e.key === "Escape") ((input.value = shown), input.blur());
      });
      return {
        el: h("div", { class: "pe-field" }, input),
        update: (v, mixed) => {
          shown = mixed ? "" : String(v ?? "");
          input.value = shown;
          input.placeholder = mixed ? "—" : "";
        },
        busy: () => document.activeElement === input,
        focus: () => input.focus(),
      };
    }
    case "text": {
      const ta = h("textarea", { class: "pe-in pe-area", rows: 3, "aria-label": d.label ?? d.name, disabled: ro, spellcheck: false }) as HTMLTextAreaElement;
      let shown = "";
      ta.addEventListener("change", () => ta.value !== shown && env.commit(ta.value));
      ta.addEventListener("keydown", (e) => e.stopPropagation());
      return { el: h("div", { class: "pe-field" }, ta), update: (v, m) => ((shown = m ? "" : String(v ?? "")), (ta.value = shown), (ta.placeholder = m ? "—" : "")), busy: () => document.activeElement === ta, focus: () => ta.focus() };
    }
    case "color": {
      const pick = h("input", { type: "color", class: "pe-color", "aria-label": d.label ?? d.name, disabled: ro }) as HTMLInputElement;
      const hex = h("input", { type: "text", class: "pe-in pe-hex", maxLength: 7, "aria-label": (d.label ?? d.name) + " (hex)", disabled: ro, spellcheck: false }) as HTMLInputElement;
      let shown = "";
      pick.addEventListener("pointerdown", () => env.begin());
      pick.addEventListener("input", () => env.commit(pick.value));
      pick.addEventListener("change", () => env.end());
      pick.addEventListener("blur", () => env.end());
      const commitHex = () => {
        let t = hex.value.trim();
        if (t === "" && d.optional) return t === shown ? undefined : env.commit("");
        if (/^[0-9a-fA-F]{6}$/.test(t)) t = "#" + t;
        if (/^#[0-9a-fA-F]{3}$/.test(t)) t = "#" + [...t.slice(1)].map((c) => c + c).join("");
        if (!/^#[0-9a-fA-F]{6}$/.test(t)) {
          env.error("Kolor ma mieć postać #rrggbb");
          hex.value = shown;
          return;
        }
        if (t.toLowerCase() !== shown) env.commit(t);
      };
      hex.addEventListener("change", commitHex);
      hex.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter") (commitHex(), hex.blur());
      });
      const kids: HTMLElement[] = [pick, hex];
      return {
        el: h("div", { class: "pe-field" }, kids),
        update: (v, mixed) => {
          shown = mixed ? "" : String(v ?? "");
          hex.value = shown;
          hex.placeholder = mixed ? "—" : d.optional ? "auto" : "";
          pick.value = /^#[0-9a-fA-F]{6}$/.test(shown) ? shown : "#808080";
          pick.classList.toggle("empty", !shown);
        },
        busy: () => document.activeElement === hex,
        focus: () => hex.focus(),
      };
    }
    case "vec2":
    case "vec3": {
      const n = d.type === "vec2" ? 2 : 3;
      let vals: number[] = new Array(n).fill(0);
      let empty = false;
      const fields = Array.from({ length: n }, (_, k) => {
        const f = numberField(
          env,
          () => vals[k],
          (x) => env.commitPart([k], x),
          { step: stepOf(d, "vec"), int: false, min: d.min, max: d.max, label: `${d.label ?? d.name} ${"XYZ"[k]}`, cls: "axis-" + "xyz"[k] },
        );
        f.input.disabled = ro;
        return f;
      });
      const auto = h("button", { class: "pe-btn", title: "Ustaw wartość (zamiast automatycznej)", onClick: () => env.commit(new Array(n).fill(0)) }, "auto · ustaw");
      const wrap = h("div", { class: "pe-field pe-vec" }, fields.map((f, k) => h("label", { class: "pe-axis" }, h("span", { class: "ax ax-" + "xyz"[k] }, "XYZ"[k]), f.input)), auto);
      return {
        el: wrap,
        update: (v, mixed) => {
          empty = Array.isArray(v) && v.length === 0 && !mixed;
          vals = Array.isArray(v) && v.length === n ? v.map(num) : new Array(n).fill(0);
          // składowe zmieszane: porównaj wartości obiektów osobno
          const items = env.items();
          fields.forEach((f, k) => {
            const same = items.every((i) => {
              const a = i.get(d.name);
              return Array.isArray(a) && a[k] === (Array.isArray(items[0].get(d.name)) ? (items[0].get(d.name) as number[])[k] : 0);
            });
            f.show(vals[k], !same && items.length > 1);
          });
          wrap.classList.toggle("is-empty", empty);
        },
        busy: () => fields.some((f) => document.activeElement === f.input),
        focus: () => fields[0].input.focus(),
      };
    }
    case "udim":
    case "udim2": {
      const two = d.type === "udim2";
      const axes: [string, string[]][] = two ? [["X", ["X"]], ["Y", ["Y"]]] : [["", []]];
      let value: Record<string, unknown> = {};
      const read = (path: string[], k: "Scale" | "Offset"): number => {
        let o: unknown = value;
        for (const p of path) o = (o as Record<string, unknown> | undefined)?.[p];
        const n = (o as Record<string, unknown> | undefined)?.[k];
        return typeof n === "number" ? n : 0;
      };
      const rows: { f: ReturnType<typeof numberField>; path: string[]; k: "Scale" | "Offset" }[] = [];
      const box = h("div", { class: "pe-field pe-udim" });
      for (const [lab, path] of axes) {
        const line = h("div", { class: "pe-udim-row" }, lab ? h("span", { class: "ax ax-" + lab.toLowerCase() }, lab) : null);
        for (const k of ["Scale", "Offset"] as const) {
          const f = numberField(env, () => read(path, k), (x) => env.commitPart([...path, k], x), { step: k === "Scale" ? 0.05 : 1, int: false, label: `${d.label ?? d.name} ${lab} ${k === "Scale" ? "skala" : "piksele"}` });
          f.input.disabled = ro;
          f.input.title = k === "Scale" ? "Skala (0-1 = część rodzica)" : "Przesunięcie w pikselach";
          rows.push({ f, path, k });
          line.append(h("label", { class: "pe-axis" }, h("span", { class: "ax2" }, k === "Scale" ? "%" : "px"), f.input));
        }
        box.append(line);
      }
      return {
        el: box,
        update: (v) => {
          value = (v && typeof v === "object" && !Array.isArray(v) ? v : {}) as Record<string, unknown>;
          const items = env.items();
          for (const r of rows) {
            const mixed = items.length > 1 && items.some((i) => {
              let o: unknown = i.get(d.name);
              for (const p of r.path) o = (o as Record<string, unknown> | undefined)?.[p];
              return ((o as Record<string, unknown> | undefined)?.[r.k] ?? 0) !== read(r.path, r.k);
            });
            r.f.show(read(r.path, r.k), mixed);
          }
        },
        busy: () => rows.some((r) => document.activeElement === r.f.input),
        focus: () => rows[0].f.input.focus(),
      };
    }
    case "enum": {
      const sel = h("select", { class: "pe-in pe-select", "aria-label": d.label ?? d.name, disabled: ro }) as HTMLSelectElement;
      for (const o of d.options ?? []) sel.append(h("option", { value: o }, ENUM_LABEL[o] ?? o));
      const blank = h("option", { value: "\u0000", hidden: true }, "—");
      sel.append(blank);
      sel.addEventListener("change", () => sel.value !== "\u0000" && env.commit(sel.value));
      return {
        el: h("div", { class: "pe-field" }, sel),
        update: (v, mixed) => {
          if (!mixed && typeof v === "string" && !(d.options ?? []).includes(v)) {
            // wartość spoza listy (np. z nowszej wersji): pokaż, ale nie psuj
            sel.insertBefore(h("option", { value: v }, v), blank);
          }
          sel.value = mixed ? "\u0000" : String(v);
        },
        busy: () => document.activeElement === sel,
        focus: () => sel.focus(),
      };
    }
    case "ref": {
      const label = h("span", { class: "pe-ref-name" });
      const btn = h("button", { class: "pe-in pe-ref", title: "Wybierz obiekt", disabled: ro, onClick: () => env.pickRef((id) => env.commit(id), d) }, label);
      const go = h("button", { class: "pe-btn", title: "Zaznacz ten obiekt w Eksploratorze", onClick: () => cur && env.reveal(cur) }, "⌖");
      const clr = h("button", { class: "pe-btn", title: "Wyczyść", disabled: ro, onClick: () => env.commit("") }, "✕");
      let cur = "";
      return {
        el: h("div", { class: "pe-field pe-reffield" }, btn, go, clr),
        update: (v, mixed) => {
          cur = mixed ? "" : String(v ?? "");
          const t = cur ? env.tree.get(cur) : undefined;
          label.replaceChildren();
          if (mixed) label.append("—");
          else if (!cur) label.append(h("i", null, "brak"));
          else if (!t) label.append(h("i", { class: "bad" }, "⚠ nie ma takiego obiektu"));
          else label.append(classIcon(t.className, 14), " ", t.name);
          go.classList.toggle("hidden", !t);
          clr.classList.toggle("hidden", !cur && !mixed);
        },
        busy: () => false,
        focus: () => btn.focus(),
      };
    }
    case "asset": {
      const input = h("input", { type: "text", class: "pe-in", placeholder: "adres https://… lub klucz", "aria-label": d.label ?? d.name, disabled: ro, spellcheck: false, autocomplete: "off" }) as HTMLInputElement;
      let shown = "";
      const isSound = /sound|audio|music|dzwiek/i.test(d.name);
      const isMesh = /mesh/i.test(d.name);
      const thumb = h("div", { class: "pe-thumb hidden" });
      const file = h("input", { type: "file", class: "hidden", accept: isSound ? "audio/*,.mp3,.ogg,.wav,.m4a" : isMesh ? ".glb,.gltf,.obj" : "image/*" }) as HTMLInputElement;
      file.addEventListener("change", () => {
        const f = file.files?.[0];
        file.value = "";
        if (!f) return;
        const rd = new FileReader();
        rd.onload = () => {
          const data = String(rd.result ?? "");
          if (data.length > MAX_ASSET) return env.error("Plik jest za duży (maks. 12 MB) - użyj linku");
          env.error(null);
          env.commit(data);
        };
        rd.onerror = () => env.error("Nie udało się wczytać pliku");
        rd.readAsDataURL(f);
      });
      const commit = () => input.value !== shown && env.commit(input.value.trim());
      input.addEventListener("change", commit);
      input.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter") (commit(), input.blur());
      });
      const lib = isSound ? h("button", { class: "pe-btn", title: "Wybierz z biblioteki dźwięków", onClick: () => soundLibrary((u) => env.commit(u)) }, "♫") : null;
      return {
        el: h("div", { class: "pe-field pe-asset" }, input, h("button", { class: "pe-btn", title: "Wczytaj plik z urządzenia", disabled: ro, onClick: () => file.click() }, "📁"), lib, file, thumb),
        update: (v, mixed) => {
          shown = mixed ? "" : String(v ?? "");
          input.value = shown.startsWith("data:") ? `(plik wczytany, ${Math.round(shown.length / 1365) / 1} kB)` : shown;
          input.readOnly = shown.startsWith("data:");
          input.placeholder = mixed ? "—" : "adres https://… lub klucz";
          const img = /^data:image\/|^https?:\/\/.+\.(png|jpe?g|gif|webp|svg)(\?|$)/i.test(shown);
          thumb.classList.toggle("hidden", !img);
          thumb.style.backgroundImage = img ? `url("${shown.replace(/"/g, "%22")}")` : "";
        },
        busy: () => document.activeElement === input,
        focus: () => input.focus(),
      };
    }
    case "strings": {
      const ta = h("textarea", { class: "pe-in pe-area", rows: 3, placeholder: "po jednym w linii", "aria-label": d.label ?? d.name, disabled: ro }) as HTMLTextAreaElement;
      let shown = "";
      ta.addEventListener("change", () => ta.value !== shown && env.commit(ta.value.split("\n").map((s) => s.trim()).filter(Boolean)));
      ta.addEventListener("keydown", (e) => e.stopPropagation());
      return { el: h("div", { class: "pe-field" }, ta), update: (v, m) => ((shown = m ? "" : Array.isArray(v) ? v.join("\n") : ""), (ta.value = shown)), busy: () => document.activeElement === ta, focus: () => ta.focus() };
    }
    case "json":
    default: {
      const ta = h("textarea", { class: "pe-in pe-area pe-mono", rows: 4, "aria-label": d.label ?? d.name, disabled: ro, spellcheck: false }) as HTMLTextAreaElement;
      let shown = "";
      const commit = () => {
        if (ta.value === shown) return;
        try {
          env.error(null);
          env.commit(ta.value.trim() ? (JSON.parse(ta.value) as JsonValue) : {});
        } catch {
          env.error("To nie jest poprawny JSON");
        }
      };
      ta.addEventListener("change", commit);
      ta.addEventListener("keydown", (e) => e.stopPropagation());
      return {
        el: h("div", { class: "pe-field" }, ta),
        update: (v, m) => {
          shown = m ? "" : JSON.stringify(v, null, 1);
          ta.value = shown;
          ta.placeholder = m ? "—" : "";
        },
        busy: () => document.activeElement === ta,
        focus: () => ta.focus(),
      };
    }
  }
}

/** polskie nazwy popularnych żetonów enum (reszta pokazuje się tak, jak w schemacie) */
const ENUM_LABEL: Record<string, string> = {
  plastic: "plastik", neon: "neon", glass: "szkło", metal: "metal",
  box: "prostopadłościan", sphere: "kula", cylinder: "walec", wedge: "klin", cornerwedge: "klin narożny", truss: "kratownica",
  normal: "zwykły", kill: "zabija", bounce: "trampolina", pickup: "do podniesienia", npc: "postać NPC", water: "woda",
  front: "przód", back: "tył", left: "lewo", right: "prawo", top: "góra", bottom: "dół",
  none: "brak", car: "auto", boat: "łódź", skate: "deskorolka", plane: "samolot",
};

// ---------- okna pomocnicze ----------
/** wybór obiektu dla właściwości typu ref */
export function openRefPicker(tree: InstanceTree, selected: readonly Instance[], onPick: (id: string) => void, hint?: string): void {
  const search = h("input", { type: "search", class: "s3-input", placeholder: "Szukaj obiektu…", autofocus: true }) as HTMLInputElement;
  const list = h("div", { class: "s3-ref-list" });
  const use = selected[0];
  const draw = () => {
    const q = fold(search.value.trim());
    list.replaceChildren();
    let n = 0;
    const walk = (i: Instance) => {
      if (n >= 400) return;
      if (i !== tree.root) {
        const label = hasClass(i.className) ? getClass(i.className).label : i.className;
        if (!q || fold(`${i.name} ${i.className} ${label}`).includes(q)) {
          n++;
          list.append(
            h("button", { class: "s3-ref-item", onClick: () => (win.close(), onPick(i.id)) }, h("span", { style: `padding-left:${Math.min(8, tree.ancestors(i).length) * 8}px` }, classIcon(i.className, 14), " ", i.name), h("small", null, " " + label)),
          );
        }
      }
      i.children.forEach(walk);
    };
    walk(tree.root);
    if (!n) list.append(h("div", { class: "s3-placeholder" }, "Nic nie pasuje"));
  };
  search.addEventListener("input", draw);
  const useSel = use ? h("button", { class: "btn small", onClick: () => (win.close(), onPick(use.id)) }, `Użyj zaznaczonego: ${use.name}`) : null;
  const win = popup(hint ?? "Wybierz obiekt", h("div", { class: "s3-ref" }, search, useSel, list), { width: 420 });
  draw();
  search.focus();
}

function soundLibrary(onPick: (url: string) => void) {
  const search = h("input", { type: "search", class: "s3-input", placeholder: "Szukaj dźwięku…" }) as HTMLInputElement;
  const list = h("div", { class: "s3-ref-list" });
  const draw = () => {
    const q = fold(search.value.trim());
    list.replaceChildren(
      ...SOUND_LIBRARY.filter((s) => !q || fold(s.name + " " + s.mood).includes(q)).map((s) =>
        h("button", { class: "s3-ref-item", title: s.mood, onClick: () => (win.close(), onPick(s.url)) }, "♫ " + s.name, h("small", null, " " + s.mood)),
      ),
    );
  };
  search.addEventListener("input", draw);
  const win = popup("Biblioteka dźwięków", h("div", { class: "s3-ref" }, search, list), { width: 420 });
  draw();
}
