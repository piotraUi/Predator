// Aktualizacja gry w aplikacji (exe / APK / iOS) prosto z serwera - bez instalowania nowej wersji.
// Serwer udostępnia grę zbudowaną dla aplikacji (/app-update). Na komputerze pobiera ją Electron,
// na telefonie wtyczka Capgo (aktualizacje "na żywo"). Gdy się nie uda - zostaje stary komunikat.
import { Capacitor } from "@capacitor/core";
import { h } from "./ui/dom.ts";
import { nextTry, readTries } from "./updateRetry.ts";

declare const __APP_MODE__: boolean;

interface DesktopApi {
  updateGame?: (server: string, hash: string) => Promise<boolean>;
}

const TRIED = "predator.updateTried";
const desktopApi = () => (window as unknown as { predator?: DesktopApi }).predator;

/** czy ta aplikacja umie się sama zaktualizować */
export const canAutoUpdate = () => __APP_MODE__ && (!!desktopApi()?.updateGame || Capacitor.isNativePlatform());

/** po starcie w telefonie: "nowa wersja działa" (inaczej wtyczka po chwili wróci do poprzedniej) */
export async function confirmAppStarted() {
  if (!__APP_MODE__ || !Capacitor.isNativePlatform()) return;
  try {
    const { CapacitorUpdater } = await import("@capgo/capacitor-updater");
    await CapacitorUpdater.notifyAppReady();
  } catch {
    /* brak wtyczki - stara aplikacja */
  }
}

function overlay(text: string) {
  const el = h("div", { class: "update-overlay" }, h("div", { class: "spinner" }), h("b", null, "Aktualizacja Predatora"), h("span", null, text));
  document.body.append(el);
  return el;
}

/** ostatni powód nieudanej aktualizacji (pokazywany w pasku na górze, żeby było widać, co się dzieje na telefonie) */
export let lastUpdateError = "";

/** trwa pobieranie - kolejne sprawdzenie wersji nie może uruchomić drugiego */
let busy = false;

/**
 * Pobiera nową wersję gry i uruchamia ją. Zwraca true, gdy aplikacja się tym zajmuje (pobiera albo spróbuje
 * za chwilę), a false, gdy się nie da - wtedy pokazujemy komunikat. Liczbę prób pilnuje updateRetry.ts.
 */
export async function autoUpdate(server: string, hash: string): Promise<boolean> {
  if (!canAutoUpdate()) {
    lastUpdateError = "ta aplikacja nie umie się sama aktualizować (stara wersja APK?)";
    return false;
  }
  if (busy) return true;
  try {
    const tries = readTries(localStorage.getItem(TRIED), hash);
    const step = nextTry(tries, Date.now());
    if (step !== "go") return step === "wait";
    localStorage.setItem(TRIED, JSON.stringify({ hash, n: tries.n + 1, at: Date.now() }));
  } catch {
    return false;
  }
  busy = true;
  const ui = overlay("Pobieram nową wersję gry…");
  try {
    const d = desktopApi();
    if (d?.updateGame) {
      await d.updateGame(server, hash);
      ui.querySelector("span")!.textContent = "Uruchamiam nową wersję…";
      location.reload();
      return true;
    }
    const { CapacitorUpdater } = await import("@capgo/capacitor-updater");
    const bundle = await CapacitorUpdater.download({ url: server.replace(/\/+$/, "") + "/app-update/bundle.zip", version: hash });
    ui.querySelector("span")!.textContent = "Uruchamiam nową wersję…";
    await CapacitorUpdater.set({ id: bundle.id });
    return true;
  } catch (e) {
    console.warn("Aktualizacja nie udała się:", e);
    lastUpdateError = String((e as Error)?.message ?? e).slice(0, 140);
    ui.remove();
    // następne sprawdzenie wersji spróbuje jeszcze raz (do limitu prób)
    return nextTry(readTries(localStorage.getItem(TRIED), hash), Date.now()) !== "stop";
  } finally {
    busy = false;
  }
}
