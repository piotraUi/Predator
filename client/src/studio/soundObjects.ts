// Dźwięki jako obiekty gry w Studio: biblioteka w Zestawie (posłuchaj, kliknij = dodaj do gry)
// i panel Właściwości dźwięku (gra od razu, pętla, głośność, szybkość, link).
import { ic } from "./glyphs.ts";
import type { WorldSound } from "../../../shared/types.ts";
import { SOUND_LIBRARY, type LibrarySound } from "../../../shared/soundLibrary.ts";
import { MAX_SOUNDS, MAX_SOUND_CHARS, isSoundLink, newId } from "../../../shared/world.ts";
import { assetUrl } from "../game/audio3d.ts";
import { pickDataUrl } from "../files.ts";
import { h, toast } from "../ui/dom.ts";

/** jeden wspólny odsłuch: tylko jeden dźwięk gra naraz */
let preview: { audio: HTMLAudioElement; key: string; stop: () => void } | null = null;
export function stopPreview() {
  preview?.stop();
  preview = null;
}
function togglePreview(key: string, url: string, volume: number, btn: HTMLElement, speed = 1, loop = false) {
  const was = preview?.key === key;
  stopPreview();
  if (was) return;
  const audio = new Audio(assetUrl(url));
  audio.volume = Math.min(1, Math.max(0, volume));
  audio.playbackRate = speed;
  audio.loop = loop;
  const stop = () => {
    audio.pause();
    btn.replaceChildren(ic("play", 14));
    btn.title = "Posłuchaj";
  };
  audio.addEventListener("ended", () => {
    stop();
    if (preview?.audio === audio) preview = null;
  });
  btn.replaceChildren(ic("close", 14));
  btn.title = "Zatrzymaj";
  audio.play().catch(() => {
    stop();
    preview = null;
    toast("Nie da się odtworzyć tego dźwięku (sprawdź link i internet)", "error");
  });
  preview = { audio, key, stop };
}

/** nazwa niewystępująca jeszcze w grze */
function freeName(sounds: WorldSound[], base: string) {
  let name = base.slice(0, 40);
  let n = 2;
  while (sounds.some((s) => s.name === name)) name = `${base.slice(0, 36)} ${n++}`;
  return name;
}

/** Sekcja „Dźwięki” na dole Zestawu */
export function soundToolbox(opts: { sounds: () => WorldSound[]; onAdd: (s: WorldSound) => void }) {
  const tile = (t: LibrarySound) => {
    const play = h("button", { class: "tbx-snd-play", title: "Posłuchaj", onClick: (e: MouseEvent) => (e.stopPropagation(), togglePreview(t.id, t.url, 0.7, play)) }, ic("play", 14));
    return h(
      "div",
      {
        class: "tbx-item tbx-snd",
        role: "button",
        tabIndex: 0,
        title: `${t.name} - ${t.mood}${t.source === "link" ? "\nPobiera się z internetu przy odtwarzaniu" : ""}\nKliknij, żeby dodać do gry`,
        onClick: () => {
          if (opts.sounds().length >= MAX_SOUNDS) return toast(`Maksymalnie ${MAX_SOUNDS} dźwięków`, "error");
          stopPreview();
          opts.onAdd({
            id: newId(),
            name: freeName(opts.sounds(), t.name),
            url: t.url,
            volume: 0.7,
            ...(t.music ? { looping: true } : {}),
            ...(t.credit ? { credit: t.credit } : {}),
          });
        },
      },
      h("span", { class: "tbx-ic" }, ic("sound", 28)),
      h("span", { class: "tbx-name" }, t.name),
      t.source === "link" ? h("span", { class: "tbx-snd-tag" }, "z linku") : "",
      play,
    );
  };
  const own = h(
    "button",
    {
      class: "tbx-item",
      title: "Dodaj własny plik (mp3, ogg, wav) albo wklej link https",
      onClick: async () => {
        if (opts.sounds().length >= MAX_SOUNDS) return toast(`Maksymalnie ${MAX_SOUNDS} dźwięków`, "error");
        const f = await pickDataUrl([".mp3", ".ogg", ".wav", ".m4a"]);
        if (!f) return;
        if (f.dataUrl.length > MAX_SOUND_CHARS) return toast("Plik jest za duży (maks. ok. 3 MB). Większy dodaj jako link.", "error");
        const lower = f.name.toLowerCase();
        const mime = lower.endsWith(".ogg") ? "audio/ogg" : lower.endsWith(".wav") ? "audio/wav" : "audio/mpeg";
        opts.onAdd({ id: newId(), name: freeName(opts.sounds(), f.name.replace(/\.[a-z0-9]+$/i, "") || "dźwięk"), url: f.dataUrl.replace(/^data:[^;]*;/, `data:${mime};`), volume: 0.8 });
      },
    },
    h("span", { class: "tbx-ic" }, ic("plus", 28)),
    h("span", { class: "tbx-name" }, "Własny plik"),
  );
  const linkIn = h("input", { placeholder: "https://… link do pliku audio", maxLength: 600 });
  const addLink = () => {
    if (opts.sounds().length >= MAX_SOUNDS) return toast(`Maksymalnie ${MAX_SOUNDS} dźwięków`, "error");
    const u = linkIn.value.trim();
    if (!u) return;
    if (!isSoundLink(u)) return toast("To musi być link zaczynający się od https:// (bez spacji)", "error");
    let base = "dźwięk";
    try {
      base = decodeURIComponent(u.split("/").pop()?.split("?")[0]?.replace(/\.[a-z0-9]+$/i, "") || base);
    } catch {
      /* zostaje „dźwięk” */
    }
    linkIn.value = "";
    opts.onAdd({ id: newId(), name: freeName(opts.sounds(), base), url: u, volume: 0.8 });
  };
  linkIn.addEventListener("keydown", (e) => e.key === "Enter" && addLink());
  return [
    h("div", { class: "tbx-cat" }, "Dźwięki"),
    h("p", { class: "muted small", style: "margin:0 2px 6px" }, "▶ posłuchaj, kliknij kafelek = dodaj do gry. Utwory „z linku” nie są w paczce - pobierają się z internetu przy odtwarzaniu."),
    h("div", { class: "tbx-grid" }, SOUND_LIBRARY.map(tile), own),
    h("div", { class: "snd-row", style: "margin-top:6px" }, linkIn, h("button", { class: "btn small", onClick: addLink }, "Dodaj z linku")),
  ];
}

/** Panel Właściwości wybranego dźwięku */
export function soundProps(s: WorldSound, opts: { edit: (fn: () => void) => void; remove: () => void; rename: (name: string) => void; taken: (name: string) => boolean }) {
  const play = h("button", { class: "btn small", title: "Posłuchaj", onClick: () => togglePreview("obj:" + s.id, s.url, s.volume, play, s.speed ?? 1, !!s.looping) }, ic("play", 14));
  const isLink = s.url.startsWith("https://");
  const check = (label: string, hint: string, get: () => boolean, set: (v: boolean) => void) =>
    h("label", { class: "prop check", title: hint }, h("input", { type: "checkbox", checked: get(), onChange: (e: Event) => opts.edit(() => set((e.target as HTMLInputElement).checked)) }), h("span", null, label));
  const name = h("input", {
    value: s.name,
    maxLength: 40,
    onChange: (e: Event) => {
      const v = (e.target as HTMLInputElement).value.trim();
      if (!v || v === s.name) return ((e.target as HTMLInputElement).value = s.name);
      if (opts.taken(v)) {
        toast("Dźwięk o tej nazwie już jest", "error");
        return ((e.target as HTMLInputElement).value = s.name);
      }
      opts.rename(v);
    },
  });
  const vol = h("input", { type: "range", min: "0", max: "1", step: "0.05", value: String(s.volume), onChange: (e: Event) => opts.edit(() => (s.volume = Number((e.target as HTMLInputElement).value))) });
  const speed = h("input", {
    type: "number",
    min: "0.25",
    max: "4",
    step: "0.05",
    value: String(s.speed ?? 1),
    onChange: (e: Event) => {
      const v = Math.min(4, Math.max(0.25, Number((e.target as HTMLInputElement).value) || 1));
      opts.edit(() => (v === 1 ? delete s.speed : (s.speed = v)));
    },
  });
  const url = h("input", {
    value: isLink ? s.url : "",
    placeholder: isLink ? "https://..." : "(plik jest w grze - wklej https://..., żeby użyć linku)",
    maxLength: 600,
    onChange: (e: Event) => {
      const el = e.target as HTMLInputElement;
      const v = el.value.trim();
      if (!v) return (el.value = isLink ? s.url : "");
      if (!isSoundLink(v)) {
        toast("Link musi zaczynać się od https:// i nie może mieć spacji", "error");
        return (el.value = isLink ? s.url : "");
      }
      opts.edit(() => (s.url = v));
    },
  });
  const credit = h("input", { value: s.credit ?? "", maxLength: 120, placeholder: "np. Autor - tytuł, licencja", onChange: (e: Event) => opts.edit(() => {
    const v = (e.target as HTMLInputElement).value.trim();
    if (v) s.credit = v;
    else delete s.credit;
  }) });
  return h(
    "div",
    null,
    h("div", { class: "model-banner" }, h("b", null, `Dźwięk: ${s.name}`), h("span", null, isLink ? "z linku (pobiera się z internetu)" : s.url.startsWith("/music/") ? "z biblioteki gry" : "plik w grze")),
    h("div", { class: "prop-actions" }, play, h("button", { class: "btn small danger", onClick: opts.remove }, "Usuń")),
    h("label", { class: "prop" }, h("span", null, "Nazwa (jej używają skrypty)"), name),
    check("Gra od razu (Playing)", "Dźwięk zaczyna grać, gdy gracz wejdzie do gry", () => !!s.playing, (v) => (v ? (s.playing = true) : delete s.playing)),
    check("Pętla (Looping)", "Po końcu zaczyna od nowa", () => !!s.looping, (v) => (v ? (s.looping = true) : delete s.looping)),
    h("label", { class: "prop" }, h("span", null, "Głośność"), vol),
    h("label", { class: "prop" }, h("span", null, "Szybkość (1 = normalnie)"), speed),
    h("div", { class: "prop-group" }, "Źródło"),
    h("label", { class: "prop" }, h("span", null, "Link https do pliku audio"), url),
    h("label", { class: "prop" }, h("span", null, "Autor / licencja (do napisów)"), credit),
    h("p", { class: "muted small" }, 'W skryptach: playSound(player, "' + s.name + '"). Sprawdź licencję utworu - odpowiadasz za nią w swojej grze.'),
  );
}
