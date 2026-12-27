// Wspólne klocki interfejsu Rig Buildera: style, formularz wyglądu postaci, gest cofania i wybór aktualnej Postaci / animacji.
import { CATALOG, type WearType } from "../../../../shared/catalog.ts";
import { BODIES } from "../../../../shared/rig.ts";
import { rigOf, humanoidOf, type RigLook } from "../../../../shared/inst/rig.ts";
import type { Instance, InstanceTree } from "../../../../shared/inst/index.ts";
import type { StudioContext } from "../context.ts";
import { h } from "./dom.ts";

export const RIG_CSS = `
.rg{padding:8px;font-size:12px;color:var(--text,#ddd);display:flex;flex-direction:column;gap:8px;overflow:auto;height:100%;box-sizing:border-box}
.rg h4{margin:4px 0 2px;font-size:12px;color:var(--muted,#9aa);text-transform:uppercase;letter-spacing:.04em}
.rg .row{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.rg label{display:flex;gap:6px;align-items:center;min-width:0}
.rg label>span{min-width:86px;color:var(--muted,#9aa)}
.rg input[type=range]{flex:1;min-width:70px}
.rg select{width:auto;max-width:100%;flex:0 1 auto}
.rg input[type=text]{width:auto;flex:1 1 120px}
.rg input[type=number]{width:84px}
.rg input[type=number],.rg select,.rg input[type=text]{background:var(--bg3,#222);color:inherit;border:1px solid var(--line,#444);border-radius:4px;padding:4px 6px;min-height:34px;box-sizing:border-box;min-width:0}
.rg input[type=color]{width:38px;height:34px;padding:0;border:1px solid var(--line,#444);border-radius:4px;background:none}
.rg button{background:var(--bg3,#2a2d38);color:inherit;border:1px solid var(--line,#444);border-radius:4px;padding:6px 10px;min-height:38px;cursor:pointer}
.rg button:hover{background:var(--hover,#353947)}
.rg button.on,.rg button.primary{background:var(--accent,#3b82f6);border-color:var(--accent,#3b82f6);color:#fff}
.rg .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(88px,1fr));gap:6px}
.rg .tile{display:flex;flex-direction:column;align-items:center;gap:2px;padding:8px 4px;border:1px solid var(--line,#444);border-radius:6px;cursor:grab;background:var(--bg3,#2a2d38);user-select:none;touch-action:none}
.rg .tile:hover{background:var(--hover,#353947)}
.rg .tile.sel{outline:2px solid var(--accent,#3b82f6)}
.rg .tile .ic{font-size:22px}
.rg .hint{color:var(--muted,#9aa);font-size:11px}
.rg .box{border:1px solid var(--line,#444);border-radius:6px;padding:6px;display:flex;flex-direction:column;gap:6px}
.rg .colors{display:flex;gap:6px;flex-wrap:wrap}
.rg .colors label>span{min-width:0}
.rg .list{display:flex;flex-direction:column;gap:2px;max-height:160px;overflow:auto;border:1px solid var(--line,#444);border-radius:4px}
.rg .item{padding:6px 8px;cursor:pointer;display:flex;justify-content:space-between;gap:6px}
.rg .item:hover{background:var(--hover,#353947)}
.rg .item.sel{background:var(--sel,#2b4a7a)}
.rg-split{display:flex;gap:8px;flex-wrap:wrap}
.rg-split>*{flex:1 1 220px;min-width:0}
`;

/** wstrzykuje style (zwraca sprzątanie); id wspólne, więc kilka paneli używa jednego <style> */
export function rigCss(): () => void {
  const el = document.getElementById("rg-css");
  if (el) return () => {};
  const s = h("style", { id: "rg-css" });
  s.textContent = RIG_CSS;
  document.head.append(s);
  return () => s.remove();
}

/** zwykłe ciała do wyboru (z ikonami) */
export const BODY_CHOICES = BODIES.map((b) => ({ id: b.id, label: b.name, icon: b.icon, desc: b.desc ?? "" }));

const WEAR_LABEL: Record<string, string> = { face: "Twarz", hat: "Czapka", hair: "Włosy", shirt: "Koszulka", pants: "Spodnie", back: "Plecy", neck: "Szyja", acc: "Dodatki (okulary...)" };

export interface LookBinding {
  get(key: keyof RigLook): string;
  set(key: keyof RigLook, value: string): void;
}

/** Formularz wyglądu: ciało, cztery kolory, włosy, twarz, czapka, ubrania, dodatki - wszystko z katalogu awatara. */
export function lookForm(b: LookBinding): { el: HTMLElement; refresh(): void } {
  const el = h("div", { class: "box" });
  const refreshers: (() => void)[] = [];
  const color = (key: keyof RigLook, label: string) => {
    const inp = h("input", { type: "color", value: b.get(key), onInput: (e) => b.set(key, (e.target as HTMLInputElement).value) });
    refreshers.push(() => (inp.value = b.get(key)));
    return h("label", {}, h("span", {}, label), inp);
  };
  const wear = (type: WearType) => {
    const sel = h("select", { onChange: (e) => b.set(type as keyof RigLook, (e.target as HTMLSelectElement).value) });
    const fill = () => {
      const cur = b.get(type as keyof RigLook);
      const items = CATALOG.filter((i) => i.type === type);
      sel.replaceChildren(
        ...(type !== "hat" && type !== "face" ? [h("option", { value: "none" }, "Brak")] : []),
        ...(!items.some((i) => i.id === cur) && cur !== "none" ? [h("option", { value: cur }, "Własne: " + cur.slice(0, 18))] : []),
        ...items.map((i) => h("option", { value: i.id }, `${i.icon} ${i.name}`)),
      );
      sel.value = cur;
    };
    fill();
    refreshers.push(fill);
    return h("label", {}, h("span", {}, WEAR_LABEL[type] ?? type), sel);
  };
  const body = h("select", { onChange: (e) => b.set("body", (e.target as HTMLSelectElement).value) }, ...BODY_CHOICES.map((c) => h("option", { value: c.id, title: c.desc }, `${c.icon} ${c.label}`)));
  body.value = b.get("body");
  refreshers.push(() => (body.value = b.get("body")));
  el.append(
    h("label", {}, h("span", {}, "Typ ciała"), body),
    h("div", { class: "colors" }, color("head", "Głowa"), color("torso", "Tułów"), color("arms", "Ręce"), color("legs", "Nogi")),
    h("div", { class: "colors" }, color("hairColor", "Kolor włosów")),
    wear("face"), wear("hat"), wear("hair"), wear("shirt"), wear("pants"), wear("back"), wear("neck"), wear("acc"),
  );
  return { el, refresh: () => refreshers.forEach((f) => f()) };
}

/**
 * Gest = jeden krok cofania: operacja drzewa otwarta od wciśnięcia do puszczenia (suwaki, przeciąganie).
 * Zwraca funkcję zmieniającą wartość w ramach bieżącego gestu (poza gestem - osobny krok z etykietą).
 */
export function gesture(tree: InstanceTree, el: HTMLElement, label: string) {
  let open = false;
  const start = () => {
    if (open) return;
    open = true;
    tree.begin(label);
  };
  const stop = () => {
    if (!open) return;
    open = false;
    tree.end();
  };
  el.addEventListener("pointerdown", start);
  el.addEventListener("keydown", start);
  for (const t of ["pointerup", "pointercancel", "change", "blur", "keyup"]) el.addEventListener(t, stop);
  return stop;
}

/** Postać wskazana zaznaczeniem: sam obiekt Postać, Postać rigu zaznaczonego Modelu albo (kolejność) ostatnio używana */
export function templateFromSelection(ctx: StudioContext, last?: string): Instance | undefined {
  for (const i of [...ctx.selection.instances].reverse()) {
    if (i.className === "CharacterTemplate") return i;
    const hum = humanoidOf(rigOf(i) ?? i) ?? (i.className === "Humanoid" ? i : undefined);
    const t = hum?.str("Character") ? ctx.tree.get(hum.str("Character")) : undefined;
    if (t?.className === "CharacterTemplate") return t;
    if (i.className === "Part" && i.str("CharacterId")) {
      const p = ctx.tree.ofClass("CharacterTemplate").find((c) => c.id === i.str("CharacterId") || c.attributes._oid === i.str("CharacterId"));
      if (p) return p;
    }
  }
  const l = last ? ctx.tree.get(last) : undefined;
  return l?.className === "CharacterTemplate" ? l : ctx.tree.ofClass("CharacterTemplate")[0];
}


/** Powiększa dolny dok do `px` (raz, gdy jest niższy) - oś czasu potrzebuje miejsca. Robi to tak, jak twórca: przeciągnięciem uchwytu docka. */
export function ensureBottomHeight(root: HTMLElement, px: number): void {
  const dock = root.querySelector<HTMLElement>(".s3-dock.bottom");
  const grip = dock?.querySelector<HTMLElement>(".s3-grip.bottom");
  if (!dock || !grip) return;
  const now = dock.getBoundingClientRect().height;
  if (now <= 0 || now >= px) return;
  const y = grip.getBoundingClientRect().top + 2;
  const ev = (type: string, clientY: number) => new PointerEvent(type, { bubbles: true, cancelable: true, clientX: 10, clientY, button: 0, pointerId: 99, isPrimary: true });
  grip.dispatchEvent(ev("pointerdown", y));
  window.dispatchEvent(ev("pointermove", y - (px - now)));
  window.dispatchEvent(ev("pointerup", y - (px - now)));
}
