// Okno "Miniaturka gry": obrazek z dysku, zdjęcie z gry (w Studiu) albo powrót do automatycznej. Zmienia twórca gry.
import type { WorldInfo } from "../../../shared/types.ts";
import { api, getServerUrl } from "../api.ts";
import { pickDataUrl } from "../files.ts";
import { toThumbnail } from "../studio/thumbnail.ts";
import { h, modal, toast } from "./dom.ts";

export function openThumbnailDialog(worldId: number, opts: { capture?: () => string | undefined | Promise<string | undefined>; onChange?: (w: WorldInfo) => void } = {}) {
  const preview = h("img", { alt: "Miniaturka", style: "width:100%;max-width:420px;aspect-ratio:16/9;object-fit:cover;border-radius:10px;background:var(--bg3)" }) as HTMLImageElement;
  const empty = h("p", { class: "muted small" }, "Ta gra nie ma jeszcze miniaturki.");
  const show = () => (preview.src = `${getServerUrl()}/api/worlds/${worldId}/thumbnail?v=${Date.now()}`);
  preview.onload = () => ((preview.style.display = ""), (empty.style.display = "none"));
  preview.onerror = () => ((preview.style.display = "none"), (empty.style.display = ""));
  show();

  let busy = false;
  const run = async (work: () => Promise<WorldInfo | null>, done: string) => {
    if (busy) return;
    busy = true;
    try {
      const w = await work();
      if (w) {
        show();
        toast(done, "good");
        opts.onChange?.(w);
      }
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      busy = false;
    }
  };
  const upload = () =>
    run(async () => {
      const f = await pickDataUrl([".png", ".jpg", ".jpeg", ".webp"]);
      return f ? api.setThumbnail(worldId, await toThumbnail(f.dataUrl)) : null;
    }, "Ustawiono miniaturkę");
  const capture = () =>
    run(async () => {
      const shot = await opts.capture!();
      if (!shot) throw new Error("Nie udało się zrobić zdjęcia gry");
      return api.setThumbnail(worldId, await toThumbnail(shot));
    }, "Ustawiono zdjęcie z gry jako miniaturkę");

  modal(
    "Miniaturka gry",
    h(
      "div",
      { class: "form" },
      preview,
      empty,
      h(
        "div",
        { style: "display:flex;flex-wrap:wrap;gap:8px" },
        h("button", { type: "button", class: "btn primary", onClick: upload }, "Wgraj obrazek"),
        opts.capture ? h("button", { type: "button", class: "btn", onClick: capture }, "Zrób zdjęcie z gry") : null,
        h("button", { type: "button", class: "btn ghost", onClick: () => run(() => api.removeThumbnail(worldId), "Usunięto własną miniaturkę") }, "Usuń własną"),
      ),
      h("p", { class: "muted small" }, "Obrazek zostanie przycięty do 16:9. Po usunięciu własnej miniaturki gry 3D i 2D dostaną automatyczne zdjęcie przy następnym zapisie w Studiu."),
    ),
  );
}
