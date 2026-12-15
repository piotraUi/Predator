// Okno "Cheaty" (wygląd jak executor) dla kont GutoKid i ??? - otwiera się z zakładki Cheaty w menu gry.
// Wszystko działa tylko na ekranie tego gracza: latanie, szybkość, skok, ESP (ramki przez ściany), niebo ze zdjęcia,
// niebo z listy, muzyka z linku i teleport do gracza. Serwer dopuszcza takie ruchy tylko tym kontom (shared/cheats.ts).
import { SKYBOXES } from "../../../shared/skybox.ts";
import { isSoundLink } from "../../../shared/world.ts";
import { h, toast } from "../ui/dom.ts";

export interface CheatState {
  fly: boolean;
  /** mnożnik prędkości chodzenia */
  speed: number;
  /** mnożnik siły skoku */
  jump: number;
  esp: boolean;
  /** zamrożenie postaci w miejscu (np. do kadru) */
  noFall: boolean;
}
export const newCheatState = (): CheatState => ({ fly: false, speed: 1, jump: 1, esp: false, noFall: false });

export interface CheatHost {
  state: CheatState;
  players: () => { sid: string; username: string }[];
  teleportTo: (sid: string) => void;
  /** niebo z listy (id) albo null = jak w grze */
  setSkybox: (id: string | null) => void;
  /** niebo na podstawie zdjęcia (kolory z góry, środka i dołu obrazu) */
  setSkyFromColors: (top: string, horizon: string, bottom: string) => void;
}

const hex = (r: number, g: number, b: number) => "#" + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");

/** średnie kolory trzech pasów zdjęcia (góra, środek, dół); wymaga linku https, który pozwala na wczytanie z innej strony */
export async function skyColorsFromImage(url: string): Promise<[string, string, string]> {
  if (!/^https:\/\/[^\s"'<>\\]{3,500}$/.test(url)) throw new Error("Link musi zaczynać się od https://");
  const img = new Image();
  img.crossOrigin = "anonymous";
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("Nie udało się wczytać zdjęcia (link nie działa albo strona go nie udostępnia)"));
    img.src = url;
  });
  const c = document.createElement("canvas");
  c.width = 32;
  c.height = 32;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, 32, 32);
  let data: Uint8ClampedArray;
  try {
    data = g.getImageData(0, 0, 32, 32).data;
  } catch {
    throw new Error("Ta strona nie pozwala użyć zdjęcia (np. imgur.com pozwala)");
  }
  const band = (y0: number, y1: number) => {
    let r = 0, gr = 0, b = 0, n = 0;
    for (let y = y0; y < y1; y++)
      for (let x = 0; x < 32; x++) {
        const i = (y * 32 + x) * 4;
        r += data[i]; gr += data[i + 1]; b += data[i + 2]; n++;
      }
    return hex(r / n, gr / n, b / n);
  };
  return [band(0, 10), band(11, 21), band(22, 32)];
}

/** okno executora; zwraca funkcje otwierającą i sprzątającą (muzyka) */
export function createCheatWindow(host: CheatHost) {
  let audio: HTMLAudioElement | null = null;
  const stopMusic = () => {
    audio?.pause();
    audio = null;
  };
  const log = h("div", { class: "cx-log" });
  const say = (t: string, bad = false) => {
    log.append(h("div", { class: bad ? "bad" : "" }, `> ${t}`));
    log.scrollTop = log.scrollHeight;
  };
  const toggle = (label: string, key: "fly" | "esp" | "noFall", info: string) => {
    const b = h("button", { class: "cx-btn" }) as HTMLButtonElement;
    const draw = () => {
      b.classList.toggle("on", host.state[key]);
      b.textContent = `${label}: ${host.state[key] ? "WŁ" : "WYŁ"}`;
    };
    b.title = info;
    b.addEventListener("click", () => {
      host.state[key] = !host.state[key];
      draw();
      say(`${label} ${host.state[key] ? "włączone" : "wyłączone"}`);
    });
    draw();
    return b;
  };
  const slider = (label: string, key: "speed" | "jump", min: number, max: number, step: number) => {
    const val = h("span", { class: "cx-val" }, `x${host.state[key]}`);
    const input = h("input", { type: "range", min: String(min), max: String(max), step: String(step), value: String(host.state[key]) }) as HTMLInputElement;
    input.addEventListener("input", () => {
      host.state[key] = Number(input.value);
      val.textContent = `x${host.state[key]}`;
    });
    return h("label", { class: "cx-row" }, h("span", null, label), input, val);
  };

  const skyUrl = h("input", { class: "cx-in", placeholder: "https://… link do zdjęcia", maxLength: 500 }) as HTMLInputElement;
  const skySel = h("select", { class: "cx-in" }, h("option", { value: "" }, "(niebo z gry)"), ...SKYBOXES.map((s) => h("option", { value: s.id }, `${s.icon} ${s.name}`))) as HTMLSelectElement;
  skySel.addEventListener("change", () => {
    host.setSkybox(skySel.value || null);
    say(skySel.value ? `niebo: ${skySel.selectedOptions[0].textContent}` : "niebo z gry");
  });
  const musicUrl = h("input", { class: "cx-in", placeholder: "https://… link do mp3 / ogg / wav", maxLength: 600 }) as HTMLInputElement;
  const musicVol = h("input", { type: "range", min: "0", max: "1", step: "0.05", value: "0.6" }) as HTMLInputElement;
  musicVol.addEventListener("input", () => audio && (audio.volume = Number(musicVol.value)));
  const players = h("select", { class: "cx-in" }) as HTMLSelectElement;
  const fillPlayers = () => {
    const list = host.players();
    players.replaceChildren(...(list.length ? list.map((p) => h("option", { value: p.sid }, p.username)) : [h("option", { value: "" }, "(nikogo nie ma)")]));
  };

  const body = h(
    "div",
    { class: "cx-body" },
    h("div", { class: "cx-sec" }, "RUCH"),
    h("div", { class: "cx-grid" }, toggle("Latanie", "fly", "Spacja w górę, kamera kieruje lotem"), toggle("Bez upadków", "noFall", "Nie spadasz poniżej mapy")),
    slider("Szybkość", "speed", 1, 6, 0.5),
    slider("Skok", "jump", 1, 5, 0.5),
    h("div", { class: "cx-sec" }, "WIDOK"),
    h("div", { class: "cx-grid" }, toggle("ESP (gracze przez ściany)", "esp", "Ramki i nicki innych graczy widać przez ściany")),
    h("div", { class: "cx-sec" }, "NIEBO"),
    skySel,
    h(
      "div",
      { class: "cx-line" },
      skyUrl,
      h(
        "button",
        {
          class: "cx-btn",
          onClick: async () => {
            try {
              const [t, m, b] = await skyColorsFromImage(skyUrl.value.trim());
              host.setSkyFromColors(t, m, b);
              say(`niebo ze zdjęcia (${t} / ${m} / ${b})`);
            } catch (e) {
              say((e as Error).message, true);
              toast((e as Error).message, "error");
            }
          },
        },
        "Zmień niebo",
      ),
    ),
    h("div", { class: "cx-sec" }, "MUZYKA"),
    h(
      "div",
      { class: "cx-line" },
      musicUrl,
      h(
        "button",
        {
          class: "cx-btn",
          onClick: () => {
            const u = musicUrl.value.trim();
            if (!isSoundLink(u)) return say("Link musi zaczynać się od https://", true);
            stopMusic();
            audio = new Audio(u);
            audio.loop = true;
            audio.volume = Number(musicVol.value);
            audio.play().then(() => say("muzyka gra")).catch(() => {
              say("Nie udało się odtworzyć (zły link albo format)", true);
              stopMusic();
            });
          },
        },
        "▶ Graj",
      ),
      h("button", { class: "cx-btn", onClick: () => (stopMusic(), say("muzyka zatrzymana")) }, "⏹"),
    ),
    h("label", { class: "cx-row" }, h("span", null, "Głośność"), musicVol),
    h("div", { class: "cx-sec" }, "GRACZE"),
    h(
      "div",
      { class: "cx-line" },
      players,
      h(
        "button",
        {
          class: "cx-btn",
          onClick: () => {
            if (!players.value) return say("Nie ma do kogo", true);
            host.teleportTo(players.value);
            say(`teleport do ${players.selectedOptions[0].textContent}`);
          },
        },
        "Teleport",
      ),
      h("button", { class: "cx-btn", onClick: fillPlayers }, "↻"),
    ),
    log,
  );

  const el = h("div", { class: "cx-win hidden" });
  const bar = h(
    "div",
    { class: "cx-bar" },
    h("span", { class: "cx-title" }, "▣ Predator Executor"),
    h("span", { class: "cx-state" }, "podłączono"),
    h("button", { class: "cx-x", title: "Zamknij okno", onClick: () => el.classList.add("hidden") }, "✕"),
  );
  el.append(bar, body);

  // przeciąganie za pasek
  let drag: { dx: number; dy: number } | null = null;
  bar.addEventListener("pointerdown", (e) => {
    if ((e.target as HTMLElement).closest("button")) return;
    const r = el.getBoundingClientRect();
    drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    bar.setPointerCapture(e.pointerId);
  });
  bar.addEventListener("pointermove", (e) => {
    if (!drag) return;
    el.style.left = Math.max(0, Math.min(innerWidth - 120, e.clientX - drag.dx)) + "px";
    el.style.top = Math.max(0, Math.min(innerHeight - 40, e.clientY - drag.dy)) + "px";
    el.style.right = "auto";
  });
  bar.addEventListener("pointerup", () => (drag = null));

  say("Predator Executor załadowany");
  return {
    el,
    open() {
      fillPlayers();
      el.classList.remove("hidden");
      say("cheaty aktywowane");
    },
    dispose() {
      stopMusic();
      el.remove();
    },
  };
}
