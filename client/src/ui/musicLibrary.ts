// Wybór utworu z wbudowanej biblioteki muzyki retro (Ustawienia gry -> Dźwięki).
// Dodany utwór to zwykły dźwięk gry z adresem /music/..., więc działa z playSound,
// setMusic i polem „Muzyka w tle” - na serwerze, w aplikacji i w teście offline.
import type { WorldSound } from "../../../shared/types.ts";
import { MUSIC_LIBRARY, libraryMusicUrl } from "../../../shared/music.ts";
import { newId } from "../../../shared/world.ts";
import { assetUrl } from "../game/audio3d.ts";
import { h, toast } from "./dom.ts";
import { icon } from "./icons.ts";

export function musicLibraryPicker(opts: {
  /** aktualna lista dźwięków gry (do sprawdzenia nazw i limitu) */
  sounds: () => WorldSound[];
  max: number;
  onAdd: (s: WorldSound) => void;
}) {
  let preview: HTMLAudioElement | null = null;
  const sel = h(
    "select",
    { title: "Wbudowana muzyka retro" },
    MUSIC_LIBRARY.map((t) => h("option", { value: t.id }, `${t.name} - ${t.mood}`)),
  );
  const stop = () => {
    preview?.pause();
    preview = null;
    play.replaceChildren(icon("play", 16));
  };
  const play = h(
    "button",
    {
      class: "btn small",
      title: "Posłuchaj",
      onClick: () => {
        if (preview) return stop();
        preview = new Audio(assetUrl(libraryMusicUrl(sel.value)));
        preview.volume = 0.6;
        preview.addEventListener("ended", stop);
        preview.play().catch(() => (stop(), toast("Nie da się odtworzyć tego utworu", "error")));
        play.replaceChildren(icon("close", 16));
      },
    },
    icon("play", 16),
  );
  sel.addEventListener("change", stop);
  const add = h(
    "button",
    {
      class: "btn small",
      onClick: () => {
        const t = MUSIC_LIBRARY.find((x) => x.id === sel.value);
        if (!t) return;
        const sounds = opts.sounds();
        const url = libraryMusicUrl(t.id);
        if (sounds.some((s) => s.url === url)) return toast(`„${t.name}” już jest w grze`, "error");
        if (sounds.length >= opts.max) return toast(`Maksymalnie ${opts.max} dźwięków`, "error");
        let name = t.name;
        while (sounds.some((s) => s.name === name)) name += "2";
        stop();
        opts.onAdd({ id: newId(), name, url, volume: 0.7 });
      },
    },
    "+ Dodaj",
  );
  return {
    el: h(
      "div",
      { class: "snd-lib" },
      h("label", null, "Muzyka z biblioteki (10 utworów retro)", h("div", { class: "snd-row" }, play, sel, add)),
    ),
    /** zatrzymaj odsłuch (np. przy zamykaniu ustawień) */
    stop,
  };
}
