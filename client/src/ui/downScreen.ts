// Ekran "Predator chwilowo nie działa": gdy serwer nie odpowiada albo admin włączył przerwę techniczną.
import { getServerUrl } from "../api.ts";
import { session } from "../state.ts";
import { h } from "./dom.ts";
import "./downScreen.css";

const CHECK_MS = 5000;

type Status = "ok" | "down" | { message: string; update?: boolean };

/** otwarte Studio zgłasza tu swój zapis - przed aktualizacją serwera gra zapisuje się sama */
let studioSave: (() => Promise<boolean>) | null = null;
export function onServerBreak(save: () => Promise<boolean>) {
  studioSave = save;
  return () => {
    if (studioSave === save) studioSave = null;
  };
}

async function check(): Promise<Status> {
  try {
    const r = await fetch(getServerUrl() + "/api/version", { cache: "no-store", signal: AbortSignal.timeout(4000) });
    if (!r.ok) return "down";
    const j = (await r.json()) as { maintenance?: { message?: string; update?: boolean } };
    return j.maintenance ? { message: j.maintenance.message ?? "", update: j.maintenance.update } : "ok";
  } catch {
    return "down";
  }
}

/** moduł sceny 3D pobieramy zawczasu - w czasie awarii serwer go już nie wyśle */
let scene: Promise<typeof import("./downScene.ts")> | null = null;
const preloadScene = () => {
  scene ??= import("./downScene.ts");
  scene.catch(() => (scene = null));
};

function build() {
  preloadScene();
  const title = h("h1", null);
  const text = h("p", null);
  const hint = h("p", { class: "down-hint" }, "Kliknij, żeby włączyć muzykę");
  const canvas = h("canvas", { class: "down-canvas", "aria-hidden": "true" });
  const el = h(
    "div",
    { class: "down-screen", role: "alertdialog" },
    canvas,
    h("div", { class: "down-panel" }, title, text, h("p", { class: "down-wait" }, "Sprawdzamy co kilka sekund, czy serwer wrócił."), hint),
  );
  let stopScene = () => {};
  let closed = false;
  // bez WebGL zostaje samo tło z napisem
  scene
    ?.then((m) => {
      if (!closed) stopScene = m.startDownScene(canvas);
    })
    .catch((e) => console.warn("ekran przerwy: brak sceny 3D", e));

  const music = new Audio(import.meta.env.BASE_URL + "music/poczekalnia.mp3");
  music.loop = true;
  music.volume = 0.5;
  // przeglądarka może nie pozwolić grać przed pierwszym kliknięciem
  const play = () => music.play().then(() => hint.classList.add("hidden"), () => hint.classList.remove("hidden"));
  el.addEventListener("pointerdown", () => void play());
  document.body.append(el);
  void play();

  return {
    show(status: Exclude<Status, "ok">, update: boolean, saved: boolean | null) {
      const planned = status !== "down";
      title.textContent = update ? "Predator teraz nie działa" : planned ? "Przerwa techniczna" : "Predator chwilowo nie działa";
      const note = saved ? " Twoja gra jest zapisana." : saved === false ? " Zapiszemy Twoją grę, gdy serwer wróci." : "";
      text.textContent = (update ? "Wgrywamy aktualizację. Zaraz wracamy!" : (planned && status.message) || (planned ? "Ulepszamy Predatora. Zaraz wracamy!" : "Naprawiamy serwer. Zaraz wracamy!")) + note;
    },
    close() {
      closed = true;
      stopScene();
      music.pause();
      el.remove();
    },
  };
}

/** pilnuje serwera i pokazuje / chowa ekran przerwy */
export function watchServer() {
  let screen: ReturnType<typeof build> | null = null;
  let fails = 0;
  let busy = false;
  // co się działo od pojawienia się ekranu: aktualizacja i czy Studio zdążyło zapisać (null = nie było Studia)
  let update = false;
  let saved: boolean | null = null;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      await step();
    } finally {
      busy = false;
    }
  };
  const step = async () => {
    const status = await check();
    const where = document.body.dataset.screen ?? "";
    const studio = where === "studio" && !!studioSave;
    if (status !== "ok" && status !== "down" && status.update) update = true;
    // offline nie zasłaniamy pracy; admin widzi grę także w czasie przerwy, żeby móc ją wyłączyć
    const skip = where === "offline" || (where === "studio" && !studioSave) || (status !== "ok" && status !== "down" && !!session.user?.admin && !(status.update && studio));
    // pojedyncze potknięcie sieci to jeszcze nie awaria
    fails = status === "down" ? fails + 1 : 0;
    if (status === "ok" || skip) {
      if (!screen) return;
      // serwer wrócił: w Studiu najpierw zapis, a bez zapisu nie przeładowujemy (żeby nie stracić zmian)
      if (!skip && studio && !saved) saved = await studioSave!();
      const reload = !skip && (!studio || saved === true);
      screen.close();
      screen = null;
      update = false;
      saved = null;
      if (reload) location.reload();
      return;
    }
    if (status === "down" && fails < 2 && !screen) return;
    (screen ??= build()).show(status, update, saved);
    // Studio: póki serwer jeszcze żyje, zapisujemy pracę (pod ekranem, żeby nikt już nic nie zmieniał)
    if (studio && saved !== true && status !== "down") {
      saved = await studioSave!();
      screen.show(status, update, saved);
    }
  };
  setTimeout(preloadScene, 1500);
  void tick();
  setInterval(() => void tick(), CHECK_MS);
}
