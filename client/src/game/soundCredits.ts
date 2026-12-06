// Napisy muzyki: licencje typu CC BY wymagają podania autora, więc w menu gry jest przycisk z listą.
import type { WorldSound } from "../../../shared/types.ts";
import { h, modal } from "../ui/dom.ts";

/** unikalne wpisy „Autor” dźwięków gry (puste, gdy żaden dźwięk nie ma autora) */
export function soundCredits(sounds: readonly WorldSound[] | undefined): string[] {
  return [...new Set((sounds ?? []).map((s) => s.credit?.trim() ?? "").filter(Boolean))];
}

/** przycisk „Napisy (muzyka)” do menu gry; null, gdy nie ma czego pokazać */
export function soundCreditsButton(sounds: readonly WorldSound[] | undefined): HTMLElement | null {
  const list = soundCredits(sounds);
  if (!list.length) return null;
  return h(
    "button",
    {
      class: "btn",
      onClick: () =>
        modal("Napisy - muzyka i dźwięki", h("div", null, h("p", { class: "muted" }, "Muzyka i dźwięki użyte w tej grze:"), h("ul", null, list.map((c) => h("li", null, c))))),
    },
    "Napisy (muzyka)",
  );
}
