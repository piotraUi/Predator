// Ekran "Predator chwilowo nie działa": gdy serwer nie odpowiada albo admin włączył przerwę techniczną.
import { getServerUrl } from "../api.ts";
import { session } from "../state.ts";
import { h } from "./dom.ts";
import "./downScreen.css";

const CHECK_MS = 5000;

type Status = "ok" | "down" | { message: string };

async function check(): Promise<Status> {
  try {
    const r = await fetch(getServerUrl() + "/api/version", { cache: "no-store", signal: AbortSignal.timeout(4000) });
    if (!r.ok) return "down";
    const j = (await r.json()) as { maintenance?: { message?: string } };
    return j.maintenance ? { message: j.maintenance.message ?? "" } : "ok";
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
    show(status: Exclude<Status, "ok">) {
      const planned = status !== "down";
      title.textContent = planned ? "Przerwa techniczna" : "Predator chwilowo nie działa";
      text.textContent = (planned && status.message) || (planned ? "Ulepszamy Predatora. Zaraz wracamy!" : "Naprawiamy serwer. Zaraz wracamy!");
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
  const tick = async () => {
    if (busy) return;
    busy = true;
    const status = await check();
    busy = false;
    const where = document.body.dataset.screen ?? "";
    // w Studiu i offline nie zasłaniamy pracy; admin widzi grę także w czasie przerwy, żeby móc ją wyłączyć
    const skip = where === "studio" || where === "offline" || (status !== "ok" && status !== "down" && !!session.user?.admin);
    // pojedyncze potknięcie sieci to jeszcze nie awaria
    fails = status === "down" ? fails + 1 : 0;
    if (status === "ok" || skip) {
      if (!screen) return;
      screen.close();
      screen = null;
      // serwer wrócił: wczytujemy grę od nowa (w Studiu nigdy, żeby nie stracić zmian)
      if (!skip) location.reload();
      return;
    }
    if (status === "down" && fails < 2 && !screen) return;
    (screen ??= build()).show(status);
  };
  setTimeout(preloadScene, 1500);
  void tick();
  setInterval(() => void tick(), CHECK_MS);
}
