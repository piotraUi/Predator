// Okno "Akcesoria" - własne czapki, włosy i rzeczy na plecy:
//  - z klocków (prosty edytor tutaj albo zaznaczone klocki w Studio: "Zrób akcesorium z zaznaczenia"),
//  - z Blendera: plik .obj (+ .mtl z kolorami) - ten sam import co modele w Studio (shared/import/obj.ts),
//  - podgląd 3D na postaci, położenie / skala / obrót, nazwa i cena, publikacja (moderacja, potem sklep, twórca zarabia).
// Dane sprawdzamy tu tymi samymi zasadami co serwer (shared/ugcItem.ts) - błąd widać przed wysłaniem.
import { ApexAvatar } from "../apex/avatar.ts";
import { apexStage, orbitControls, orbitEye, type Orbit } from "../apex/stage.ts";
import { DEFAULT_AVATAR } from "../../../shared/catalog.ts";
import type { Avatar } from "../../../shared/types.ts";
import { parseObj } from "../../../shared/import/obj.ts";
import type { PartMesh } from "../../../shared/meshes.ts";
import { UGC_MAX_PRICE, UGC_NAME_MAX } from "../../../shared/ugcCloth.ts";
import {
  UGC_ACC_LIMITS,
  UGC_DEFAULT_OFFSET,
  UGC_KIND_ICONS,
  UGC_KIND_LABELS,
  validateUgcAccessory,
  type UgcAccessory,
  type UgcPart,
  type UgcShape,
} from "../../../shared/ugcItem.ts";
import { api, ugcItemsApi, type UgcItemInfo } from "../api.ts";
import { session } from "../state.ts";
import { previewUgcItem } from "../engine/ugcItems.ts";
import { pickFiles } from "../files.ts";
import { itemShot3d } from "./headshot3d.ts";
import { ask, h, toast } from "./dom.ts";
import { icon } from "./icons.ts";
import "./clothCreator.css";

type Slot = "hat" | "hair" | "back";
type V3 = [number, number, number];
export interface AccessoryCreatorOpts {
  kind?: Slot;
  /** klocki ze Studia (układ: środek zaznaczenia w 0, jednostki postaci) */
  parts?: UgcPart[];
  look?: Avatar;
  start?: "make" | "mine";
}

const STATUS: Record<UgcItemInfo["status"], [string, string]> = {
  pending: ["Czeka na sprawdzenie", "wait"],
  flagged: ["Sprawdza moderator", "wait"],
  approved: ["Zatwierdzone", "ok"],
  rejected: ["Odrzucone", "bad"],
};
const SHAPES: [UgcShape, string][] = [["box", "Klocek"], ["sphere", "Kula"], ["cylinder", "Walec"], ["wedge", "Klin"]];
const DEG = Math.PI / 180;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** gotowe klocki na start (prosta czapka) - żeby od razu było co oglądać i zmieniać */
const STARTER: Record<Slot, UgcPart[]> = {
  hat: [
    { shape: "cylinder", color: "#2b2d42", p: [0, 0, 0], s: [1.6, 0.12, 1.6], r: [0, 0, 0] },
    { shape: "cylinder", color: "#2b2d42", p: [0, 0.4, 0], s: [1.05, 0.75, 1.05], r: [0, 0, 0] },
    { shape: "cylinder", color: "#e63946", p: [0, 0.12, 0], s: [1.07, 0.16, 1.07], r: [0, 0, 0] },
  ],
  hair: [
    { shape: "box", color: "#4a2f1b", p: [0, 0.12, 0.05], s: [1.3, 0.35, 1.3], r: [0, 0, 0] },
    { shape: "box", color: "#4a2f1b", p: [0, -0.35, 0.55], s: [1.3, 0.9, 0.25], r: [0, 0, 0] },
  ],
  back: [
    { shape: "box", color: "#3a86ff", p: [0, 0, 0], s: [1.4, 1.6, 0.7], r: [0, 0, 0] },
    { shape: "box", color: "#1d4ed8", p: [0, -0.35, 0.38], s: [1.0, 0.6, 0.12], r: [0, 0, 0] },
  ],
};

export function openAccessoryCreator(opts: AccessoryCreatorOpts = {}) {
  const base: Avatar = { ...(opts.look ?? session.user?.avatar ?? DEFAULT_AVATAR) };
  let kind: Slot = opts.kind ?? "hat";
  let tab: "make" | "mine" = opts.start ?? "make";
  let parts: UgcPart[] = structuredClone(opts.parts ?? STARTER[kind]);
  let source: "parts" | "obj" = "parts";
  /** model z Blendera: siatka, proporcje (największy wymiar = 1) i kolor zastępczy */
  let mesh: { m: PartMesh; size: V3; color: string; tris: number } | null = null;
  /** położenie całości względem punktu mocowania, skala i obrót wokół pionu */
  let offset: V3 = [...UGC_DEFAULT_OFFSET[kind]];
  let scale = 1;
  let rotY = 0;
  let sel = 0;
  let name = "";
  let price = 0;
  let listed = true;
  let previewId = "";
  let mine: Awaited<ReturnType<typeof ugcItemsApi.mine>> | null = null;
  let busy = false;

  /** dane akcesorium do wysłania (klocki i model przesunięte, przeskalowane i obrócone jako całość) */
  const build = (): unknown => {
    const c = Math.cos(rotY * DEG), s = Math.sin(rotY * DEG);
    const place = (p: V3): V3 => [r3(offset[0] + (c * p[0] + s * p[2]) * scale), r3(offset[1] + p[1] * scale), r3(offset[2] + (-s * p[0] + c * p[2]) * scale)];
    const out: UgcAccessory = {
      v: 1,
      parts: parts.map((q) => ({ ...q, p: place(q.p), s: q.s.map((v) => r3(v * scale)) as V3, r: [q.r[0], (q.r[1] + rotY + 360) % 360, q.r[2]] })),
    };
    if (mesh) out.mesh = { m: mesh.m, p: place([0, 0, 0]), s: mesh.size.map((v) => r3(v * 1.4 * scale)) as V3, r: [0, (rotY + 360) % 360, 0], color: mesh.color };
    return out;
  };

  // ---------- podgląd 3D ----------
  const errorLine = h("p", { class: "form-error small", role: "alert" });
  const canvas = h("canvas", { class: "char-canvas", "aria-label": "Podgląd akcesorium na postaci - przeciągnij, aby obrócić" });
  const cam: Orbit = { alpha: -Math.PI / 2 - 0.6, beta: 1.25, radius: 11, target: [0, 4.2, 0], min: 4, max: 30 };
  let model: ApexAvatar | null = null;
  let stage: ReturnType<typeof apexStage> | null = null;
  try {
    stage = apexStage(canvas, (r) => {
      r.setSky("#23252e", null);
      r.setSunDir([0.3, 0.8, -0.6]);
      r.setLight(1.15, 0);
      model = new ApexAvatar(r, base);
      updatePreview();
      return (dt) => {
        model!.update(dt);
        model!.draw();
        r.drawBox("cylinder", [1, 0, 0, 0, 1, 0, 0, 0, 1], [0, -0.06, 0], [8, 0.1, 8], [0.17, 0.18, 0.21]);
        return { eye: orbitEye(cam), target: cam.target, fov: 0.8, near: 0.3, far: 200 };
      };
    });
    orbitControls(canvas, cam);
  } catch {
    toast("Podgląd 3D wymaga WebGL2", "error");
  }
  function updatePreview() {
    const v = validateUgcAccessory(build());
    errorLine.textContent = v.ok ? "" : v.error;
    if (!v.ok) return;
    // nowy model z Blendera = nowe id podglądu (siatka w rendererze jest zapamiętana pod id) - patrz importObj
    previewId = previewUgcItem(kind, name || UGC_KIND_LABELS[kind], v.data, previewId);
    const look: Avatar = { ...base, [kind]: previewId };
    // czapka gracza zastępuje czapkę z katalogu, włosy - włosy; plecy - rzecz na plecach
    model?.setLook(look);
    cam.target = kind === "back" ? [0, 3.4, 0] : [0, 4.6, 0];
  }

  // ---------- okno ----------
  const overlay = h("div", { class: "script-editor cloth-creator" });
  const panel = h("div", { class: "char-panel cc-panel" });
  const close = () => {
    model?.dispose();
    stage?.dispose();
    overlay.remove();
    removeEventListener("keydown", onKey);
  };
  const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
  addEventListener("keydown", onKey);

  const num = (label: string, value: number, step: number, min: number, max: number, set: (v: number) => void) => {
    const inp = h("input", { type: "number", step: String(step), min: String(min), max: String(max), value: String(r3(value)), class: "dur", "aria-label": label });
    inp.addEventListener("change", () => {
      const v = Math.max(min, Math.min(max, Number(inp.value)));
      if (!Number.isFinite(v)) return;
      set(v);
      updatePreview();
    });
    return h("label", { class: "top-check" }, h("span", null, label), inp);
  };
  const vec3 = (label: string, v: V3, step: number, min: number, max: number, set: (v: V3) => void) =>
    h("div", { class: "row wrap" }, h("span", { class: "muted small", style: "min-width:72px" }, label), ...(["X", "Y", "Z"] as const).map((ax, i) => num(ax, v[i], step, min, max, (x) => {
      const n = [...v] as V3;
      n[i] = x;
      set(n);
    })));

  const kindSeg = () =>
    h(
      "div",
      { class: "seg", role: "radiogroup", "aria-label": "Rodzaj akcesorium" },
      ...(["hat", "hair", "back"] as const).map((k) =>
        h("button", {
          class: "seg-btn" + (kind === k ? " active" : ""),
          role: "radio",
          "aria-checked": String(kind === k),
          onClick: () => {
            kind = k;
            offset = [...UGC_DEFAULT_OFFSET[k]];
            if (source === "parts" && !opts.parts) parts = structuredClone(STARTER[k]);
            render();
            updatePreview();
          },
        }, UGC_KIND_ICONS[k] + " " + UGC_KIND_LABELS[k]),
      ),
    );

  const importObj = async () => {
    const files = await pickFiles([".obj", ".mtl"], true);
    const obj = files.find((f) => /\.obj$/i.test(f.name));
    if (!obj) return files.length ? toast("Wybierz plik .obj (i opcjonalnie .mtl z kolorami)", "error") : undefined;
    if (obj.size > 8_000_000) return toast("Plik .obj jest za duży - uprość model w Blenderze (Decimate)", "error");
    const mtl = files.find((f) => /\.mtl$/i.test(f.name));
    try {
      const im = parseObj(await obj.text(), mtl ? await mtl.text() : undefined);
      if (im.tris > UGC_ACC_LIMITS.meshTris) return toast(`Model ma ${im.tris} trójkątów - najwyżej ${UGC_ACC_LIMITS.meshTris}. Uprość go w Blenderze (Decimate).`, "error");
      mesh = { m: im.mesh, size: im.size, color: "#a3a2a5", tris: im.tris };
      previewId = "";
      source = "obj";
      parts = [];
      if (!name) name = obj.name.replace(/\.obj$/i, "").slice(0, UGC_NAME_MAX);
      toast(`Wczytano model: ${im.tris} trójkątów${mtl ? ", kolory z .mtl" : ""}`, "good");
      render();
      updatePreview();
    } catch (e) {
      toast("Nie udało się wczytać modelu: " + (e as Error).message, "error");
    }
  };

  const partsEditor = () => {
    const q = parts[sel];
    return h(
      "div",
      { class: "cc-section" },
      h("h3", null, "Klocki"),
      h("p", { class: "muted small" }, "Położenie względem środka głowy (czapka, włosy) albo tułowia (plecy). Jednostki jak postać: głowa ma 1.2. Większe projekty zrób w Studio z klocków, zaznacz je i wybierz „Akcesorium z zaznaczenia”."),
      h(
        "div",
        { class: "row wrap" },
        ...parts.map((p, i) => h("button", { class: "btn small" + (i === sel ? " primary" : ""), onClick: () => ((sel = i), render()) }, `${i + 1}. ${SHAPES.find((x) => x[0] === p.shape)![1]}`)),
        ...SHAPES.map(([shape, label]) =>
          h("button", {
            class: "btn small",
            disabled: parts.length >= UGC_ACC_LIMITS.parts,
            onClick: () => {
              parts.push({ shape, color: "#ffd60a", p: [0, 0.3, 0], s: [0.5, 0.5, 0.5], r: [0, 0, 0] });
              sel = parts.length - 1;
              render();
              updatePreview();
            },
          }, "+ " + label),
        ),
      ),
      q
        ? h(
            "div",
            { class: "cc-section" },
            h(
              "div",
              { class: "row wrap" },
              h("label", { class: "top-check" }, h("span", null, "Kolor"), h("input", { type: "color", value: q.color, onInput: (e: Event) => ((q.color = (e.target as HTMLInputElement).value), updatePreview()) })),
              h("label", { class: "top-check" }, h("input", { type: "checkbox", checked: !!q.neon, onChange: (e: Event) => ((e.target as HTMLInputElement).checked ? (q.neon = true) : delete q.neon, updatePreview()) }), h("span", null, "Świeci (neon)")),
              h("button", { class: "btn small", onClick: () => (parts.splice(sel, 1), (sel = Math.max(0, sel - 1)), render(), updatePreview()) }, icon("trash", 14), "Usuń klocek"),
            ),
            vec3("Położenie", q.p, 0.05, -4, 4, (v) => (q.p = v)),
            vec3("Wymiary", q.s, 0.05, UGC_ACC_LIMITS.minSize, UGC_ACC_LIMITS.maxSize, (v) => (q.s = v)),
            vec3("Obrót (°)", q.r, 5, -360, 360, (v) => (q.r = v)),
          )
        : "",
    );
  };

  const makeTab = () =>
    h(
      "div",
      null,
      h("div", { class: "cc-section" }, h("h3", null, "Co robisz?"), kindSeg()),
      h(
        "div",
        { class: "cc-section" },
        h("h3", null, "Z czego?"),
        h(
          "div",
          { class: "row wrap" },
          h("button", { class: "btn small" + (source === "parts" ? " primary" : ""), onClick: () => ((source = "parts"), (mesh = null), parts.length || (parts = structuredClone(STARTER[kind])), render(), updatePreview()) }, "🧱 Z klocków"),
          h("button", { class: "btn small" + (source === "obj" ? " primary" : ""), onClick: importObj }, icon("upload", 14), "Model z Blendera (.obj + .mtl)"),
        ),
        source === "obj"
          ? h("p", { class: "muted small" }, mesh ? `Model: ${mesh.tris} trójkątów, ${mesh.m.c?.length ?? 1} kolorów.` : "Wybierz plik .obj (i .mtl z kolorami). W Blenderze: File → Export → Wavefront (.obj), zaznacz „Materials”.")
          : "",
      ),
      source === "parts" ? partsEditor() : "",
      h(
        "div",
        { class: "cc-section" },
        h("h3", null, "Na postaci"),
        vec3("Przesunięcie", offset, 0.05, -4, 4, (v) => (offset = v)),
        h("div", { class: "row wrap" }, num("Skala", scale, 0.05, 0.1, 4, (v) => (scale = v)), num("Obrót (°)", rotY, 5, -360, 360, (v) => (rotY = v))),
        errorLine,
      ),
      publishBox(),
    );

  const publishBox = () => {
    const nameIn = h("input", { value: name, maxLength: UGC_NAME_MAX, placeholder: "Nazwa w sklepie", "aria-label": "Nazwa", onInput: (e: Event) => (name = (e.target as HTMLInputElement).value) });
    const priceIn = h("input", { type: "number", min: "0", max: String(UGC_MAX_PRICE), value: String(price), class: "dur", "aria-label": "Cena w monetach", onChange: (e: Event) => (price = Math.max(0, Math.min(UGC_MAX_PRICE, Math.round(Number((e.target as HTMLInputElement).value) || 0)))) });
    return h(
      "div",
      { class: "cc-section cc-publish" },
      h("h3", null, "Opublikuj"),
      h("div", { class: "row wrap" }, nameIn, h("label", { class: "top-check" }, h("span", null, "Cena"), priceIn, h("span", null, "monet"))),
      h("label", { class: "top-check" }, h("input", { type: "checkbox", checked: listed, onChange: (e: Event) => (listed = (e.target as HTMLInputElement).checked) }), h("span", null, "Sprzedawaj w sklepie (inaczej tylko dla ciebie)")),
      h("p", { class: "muted small" }, "Każdy przedmiot najpierw sprawdza moderacja. Za każdą sprzedaż dostajesz 70% ceny."),
      h(
        "button",
        {
          class: "btn primary",
          disabled: busy,
          onClick: async () => {
            const v = validateUgcAccessory(build());
            if (!v.ok) return toast(v.error, "error");
            if (name.trim().length < 2) return toast("Nadaj nazwę (co najmniej 2 znaki)", "error");
            busy = true;
            render();
            try {
              const thumb = itemShot3d({ ...base, [kind]: previewId }, kind === "back") ?? undefined;
              const r = await ugcItemsApi.publish({ kind, name: name.trim(), price, listed, data: v.data, thumb, source });
              toast(r.message, "good");
              tab = "mine";
              mine = await ugcItemsApi.mine();
            } catch (e) {
              toast((e as Error).message, "error");
            } finally {
              busy = false;
              render();
            }
          },
        },
        icon("upload", 14),
        busy ? "Wysyłanie…" : "Opublikuj na moim koncie",
      ),
    );
  };

  const mineTab = () => {
    const box = h("div", { class: "cc-section" });
    if (!mine) {
      box.append(h("p", { class: "muted" }, "Wczytywanie…"));
      void ugcItemsApi.mine().then((m) => ((mine = m), render())).catch((e) => toast((e as Error).message, "error"));
      return box;
    }
    box.append(h("p", { class: "muted small" }, `Czeka na sprawdzenie: ${mine.used.pending}/${mine.limits.pending} · dziś: ${mine.used.today}/${mine.limits.perDay} · razem: ${mine.used.total}/${mine.limits.total}`));
    if (!mine.items.length) box.append(h("p", { class: "muted" }, "Nie masz jeszcze własnych przedmiotów."));
    for (const it of mine.items) {
      const [label, cls] = STATUS[it.status];
      box.append(
        h(
          "div",
          { class: "cc-item" },
          h("span", { class: "cc-thumb", style: "font-size:28px;display:grid;place-items:center" }, UGC_KIND_ICONS[it.kind]),
          h(
            "div",
            { class: "cc-item-info" },
            h("b", null, it.name),
            h("span", { class: "cc-status " + cls }, label),
            h("span", { class: "muted small" }, `${UGC_KIND_LABELS[it.kind]} · ${it.listed ? it.price + " monet" : "tylko dla mnie"} · sprzedano: ${it.sales}`),
            it.reason ? h("span", { class: "muted small" }, "Powód: " + it.reason) : "",
          ),
          h(
            "div",
            { class: "cc-item-actions" },
            it.status === "approved" && it.kind !== "anim"
              ? h("button", { class: "btn small", onClick: async () => {
                  try {
                    const r = await api.saveAvatar({ ...(session.user?.avatar ?? base), [it.kind]: it.itemId } as Avatar);
                    session.user = r.user;
                    toast("Założono!", "good");
                  } catch (e) {
                    toast((e as Error).message, "error");
                  }
                } }, "Załóż")
              : "",
            h("button", { class: "icon-btn", title: "Usuń", "aria-label": "Usuń " + it.name, onClick: async () => {
              if (!(await ask(`Usunąć „${it.name}”?`, "Usuń", "Anuluj", true))) return;
              try {
                const r = await ugcItemsApi.remove(it.id);
                if (r.message) toast(r.message, "info");
                mine = await ugcItemsApi.mine();
                render();
              } catch (e) {
                toast((e as Error).message, "error");
              }
            } }, icon("trash", 16)),
          ),
        ),
      );
    }
    return box;
  };

  const render = () => {
    panel.replaceChildren(
      h("div", { class: "row wrap cc-tabs" }, h("button", { class: "btn small" + (tab === "make" ? " primary" : ""), onClick: () => ((tab = "make"), render()) }, "Zrób akcesorium"), h("button", { class: "btn small" + (tab === "mine" ? " primary" : ""), onClick: () => ((tab = "mine"), render()) }, "Moje przedmioty")),
      tab === "make" ? makeTab() : mineTab(),
    );
  };

  overlay.append(
    h("div", { class: "script-top" }, h("span", { class: "badge" }, "Sklep"), h("b", null, "🎩 Akcesoria - czapki, włosy, plecy"), h("div", { class: "spacer" }), h("button", { class: "btn", onClick: close }, "Zamknij")),
    h("div", { class: "script-body" }, h("div", { class: "char-preview" }, canvas), panel),
  );
  document.body.append(overlay);
  render();
  updatePreview();
  return { close };
}
