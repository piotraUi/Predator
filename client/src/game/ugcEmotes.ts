// Animacje i tańce graczy ze sklepu ("ugc-anim-7") w grze: lista posiadanych do menu emotek i odtwarzanie
// (dane wczytują się w tle - wspólne dla Apexa i Babylona). Serwer sam sprawdza, czy gracz ma animację.
import { findAnimation } from "../../../shared/animePack.ts";
import { isUgcAnimId } from "../../../shared/ugcItem.ts";
import type { AnimDef } from "../../../shared/types.ts";
import { loadUgcAnim, ugcItemName, whenUgcItem } from "../engine/ugcItems.ts";

/** posiadane animacje graczy z ekwipunku */
export const ownedUgcAnims = (inventory: readonly string[]) => inventory.filter((id) => isUgcAnimId(id));

/** ostatnia prośba o animację dla danej postaci (wolniejsze wczytanie nie nadpisze nowszej) */
const tokens = new WeakMap<object, number>();
let seq = 0;

/**
 * Odtwarza animację po id: ze świata / wbudowaną od razu, animację gracza po wczytaniu danych.
 * `lookup` = własne szukanie w świecie (Babylon ma mapę animacji), domyślnie findAnimation.
 */
export function playAnimId(target: { playCustom(a: AnimDef | null): void }, list: readonly AnimDef[], id: string | null, lookup?: (id: string) => AnimDef | null) {
  const tok = ++seq;
  tokens.set(target, tok);
  if (id && isUgcAnimId(id)) {
    void loadUgcAnim(id).then((a) => {
      if (tokens.get(target) === tok) target.playCustom(a);
    });
    return;
  }
  target.playCustom(id ? (lookup ? lookup(id) : findAnimation(list, id)) : null);
}

/** przycisk menu emotek z nazwą animacji (nazwa dochodzi, gdy dane się wczytają) */
export function ugcEmoteLabel(id: string, set: (label: string) => void) {
  set("💃 " + ugcItemName(id));
  void whenUgcItem(id).then((e) => e && set("💃 " + e.name));
}
