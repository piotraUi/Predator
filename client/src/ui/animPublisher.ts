// Publikacja animacji / tańca gracza w sklepie z awatarami: z edytora animacji (Studio albo prosto ze sklepu).
// Serwer sprawdza dane (shared/ugcItem.ts validateUgcAnim), potem moderacja; kupiona animacja jest w menu emotek w każdej grze.
import type { AnimDef } from "../../../shared/types.ts";
import { makeAnim } from "../../../shared/anim.ts";
import { UGC_MAX_PRICE, UGC_NAME_MAX } from "../../../shared/ugcCloth.ts";
import { validateUgcAnim } from "../../../shared/ugcItem.ts";
import { ugcItemsApi } from "../api.ts";
import { h, toast } from "./dom.ts";

/** okienko: nazwa, cena, sprzedaż - i wysłanie animacji */
export function publishAnimDialog(a: AnimDef) {
  const v = validateUgcAnim(a);
  if (!v.ok) return toast(v.error, "error");
  const bg = h("div", { class: "modal-bg" });
  const name = h("input", { value: a.name.slice(0, UGC_NAME_MAX), maxLength: UGC_NAME_MAX, "aria-label": "Nazwa w sklepie" });
  const price = h("input", { type: "number", min: "0", max: String(UGC_MAX_PRICE), value: "25", class: "dur", "aria-label": "Cena w monetach" });
  const listed = h("input", { type: "checkbox", checked: true });
  const send = h("button", { class: "btn primary" }, "Opublikuj");
  send.addEventListener("click", async () => {
    send.disabled = true;
    try {
      const r = await ugcItemsApi.publish({
        kind: "anim",
        name: name.value.trim(),
        price: Math.max(0, Math.min(UGC_MAX_PRICE, Math.round(Number(price.value) || 0))),
        listed: listed.checked,
        data: v.data,
      });
      toast(r.message, "good");
      bg.remove();
    } catch (e) {
      toast((e as Error).message, "error");
      send.disabled = false;
    }
  });
  bg.append(
    h(
      "div",
      { class: "modal", role: "dialog", "aria-label": "Opublikuj animację w sklepie" },
      h("h2", null, "💃 Opublikuj w sklepie"),
      h("p", { class: "muted small" }, "Animacja trafi do sklepu z awatarami (zakładka Emotki) po sprawdzeniu przez moderację. Kupujący włączą ją z menu emotek albo komendą /e nazwa w każdej grze. Dostajesz 70% ceny."),
      h("label", { class: "prop" }, h("span", null, "Nazwa"), name),
      h("label", { class: "top-check" }, h("span", null, "Cena"), price, h("span", null, "monet")),
      h("label", { class: "top-check" }, listed, h("span", null, "Sprzedawaj w sklepie (inaczej tylko dla ciebie)")),
      h("div", { class: "row" }, h("button", { class: "btn", onClick: () => bg.remove() }, "Anuluj"), send),
    ),
  );
  document.body.append(bg);
}

/** ze sklepu: edytor animacji (szablon tańca), po "Gotowe" - publikacja */
export async function openAnimPublisher(start?: AnimDef) {
  const { openAnimEditor } = await import("../studio/animEditor.ts");
  openAnimEditor(start ?? { ...makeAnim("Taniec (łokcie i kolana)"), name: "Mój taniec" }, [], (a) => publishAnimDialog(a), { publish: false });
}
