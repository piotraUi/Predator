// Schowek Studia 3D v2 dla menu Eksploratora (kopiuj / wytnij / wklej DO wybranego obiektu).
// Używa tego samego formatu "predator-clip" co coreActions (działa też przez schowek systemowy, więc Ctrl+C z klawiatury i menu się uzupełniają).
import { InstError, copyInstances, deleteInstances, pasteInstances, type Instance } from "../../../../shared/inst/index.ts";
import type { StudioContext } from "../context.ts";

let local = "";

/** tekst schowka: systemowy (jeśli zawiera predator-clip i jest dostępny), inaczej własny */
async function readText(): Promise<string> {
  try {
    const sys = await navigator.clipboard?.readText();
    if (sys && sys.includes("predator-clip")) return sys;
  } catch {
    /* brak zgody na schowek systemowy */
  }
  return local;
}

export async function copyToClipboard(ctx: StudioContext, items: readonly Instance[]): Promise<boolean> {
  if (!items.length) return false;
  local = copyInstances(ctx.tree, items);
  try {
    await navigator.clipboard?.writeText(local);
  } catch {
    /* wystarczy własny */
  }
  return true;
}

export async function cutToClipboard(ctx: StudioContext, items: readonly Instance[]): Promise<void> {
  if (await copyToClipboard(ctx, items)) {
    try {
      deleteInstances(ctx.tree, items);
    } catch (e) {
      if (e instanceof InstError) ctx.notify(e.message, "error");
      else throw e;
    }
  }
}

/** wkleja pod wskazany obiekt (a gdy nie przyjmie - pod jego rodzica); zaznacza wklejone */
export async function pasteInto(ctx: StudioContext, target: Instance): Promise<Instance[]> {
  const text = await readText();
  if (!text) {
    ctx.notify("Schowek jest pusty - najpierw skopiuj obiekty", "info");
    return [];
  }
  const tryParents = [target, target.parent].filter((p): p is Instance => !!p && p !== ctx.tree.root);
  for (const parent of tryParents) {
    const made = pasteInstances(ctx.tree, text, parent);
    if (made.length) {
      ctx.selection.set(made);
      return made;
    }
  }
  ctx.notify("Tego nie da się tu wkleić", "error");
  return [];
}

export const hasClipboard = () => local.length > 0;
