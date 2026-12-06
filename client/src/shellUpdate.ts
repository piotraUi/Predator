// Nowa wersja aplikacji Predator na komputer: powiadomienie z przyciskiem „Pobierz i zainstaluj”.
// - Aplikacja z funkcją installUpdate (0.2.0+): sama pobiera instalator z serwera, zamyka Predatora,
//   instaluje i uruchamia go od nowa.
// - Starsza aplikacja nie umie uruchomić instalatora (to kod programu, nie strony), więc strona tylko
//   pobiera plik i mówi, co zrobić; dopiero po tej instalacji aktualizacje są już automatyczne.
import { shouldOfferShellUpdate } from "../../shared/version.ts";
import { h, modal, toast } from "./ui/dom.ts";
import { icon } from "./ui/icons.ts";

declare const __APP_MODE__: boolean;

interface InstallResult {
  ok: boolean;
  canceled?: boolean;
  dirty?: boolean;
  busy?: boolean;
  portable?: boolean;
  unsupported?: boolean;
  path?: string;
}
interface ShellApi {
  shellVersion?: () => Promise<string>;
  installUpdate?: (url: string) => Promise<InstallResult>;
  onUpdateProgress?: (cb: (p: { done: number; total: number }) => void) => void;
}
const shellApi = () => (window as unknown as { predator?: ShellApi }).predator;

const HIDDEN = "predator.shellUpdateHidden";
let lastCheck = 0;

/** pokazuje powiadomienie, gdy serwer ma nowszy instalator niż ta aplikacja (wywoływane co jakiś czas) */
export async function checkShellUpdate(server: string): Promise<void> {
  const api = shellApi();
  if (!__APP_MODE__ || !api || !server) return;
  // tylko na ekranie głównym albo logowania - w grze i w Studio nie przeszkadzamy
  const screen = document.body.dataset.screen;
  if (screen && screen !== "home" && screen !== "auth") return;
  if (document.querySelector(".shell-update-banner")) return;
  if (Date.now() - lastCheck < 60_000) return;
  lastCheck = Date.now();
  try {
    const base = server.replace(/\/+$/, "");
    const info = (await (await fetch(base + "/api/app-info", { cache: "no-store" })).json()) as { setup?: { version?: string | null } | null };
    const available = info.setup?.version ?? null;
    let installed: string | null = null;
    try {
      installed = api.shellVersion ? await api.shellVersion() : null;
    } catch {
      installed = null;
    }
    if (!available || !shouldOfferShellUpdate(installed, available)) return;
    try {
      if (sessionStorage.getItem(HIDDEN) === available) return;
    } catch {
      /* brak */
    }
    show(base + "/download/predator-setup.exe", available, installed);
  } catch {
    /* brak połączenia - spróbujemy przy następnym sprawdzeniu */
  }
}

function show(url: string, available: string, installed: string | null) {
  const bar = h(
    "div",
    { class: "update-banner shell-update-banner", style: "top:56px" },
    h("span", null, `Jest nowa wersja aplikacji Predator na komputer (${available})${installed ? `, masz ${installed}` : ""}.`),
    h("button", { class: "btn small primary", onClick: () => void install(url, bar) }, "Pobierz i zainstaluj"),
    h(
      "button",
      {
        class: "icon-btn",
        title: "Przypomnij później",
        onClick: () => {
          bar.remove();
          try {
            sessionStorage.setItem(HIDDEN, available);
          } catch {
            /* brak */
          }
        },
      },
      icon("close", 16),
    ),
  );
  document.body.append(bar);
}

async function install(url: string, bar: HTMLElement) {
  const api = shellApi();
  if (api?.installUpdate) {
    const label = h("span", null, "Pobieram instalator…");
    const ui = h("div", { class: "update-overlay" }, h("div", { class: "spinner" }), h("b", null, "Aktualizacja Predatora"), label);
    document.body.append(ui);
    api.onUpdateProgress?.((p) => {
      if (p.total > 0) label.textContent = `Pobieram instalator… ${Math.round((p.done / p.total) * 100)}% (${(p.done / 1048576).toFixed(0)} z ${(p.total / 1048576).toFixed(0)} MB)`;
    });
    try {
      const r = await api.installUpdate(url);
      if (r.ok && !r.portable) {
        label.textContent = "Predator zamknie się, zainstaluje nową wersję i uruchomi się sam…";
        return; // aplikacja zaraz się zamknie
      }
      ui.remove();
      if (r.ok && r.portable) toast("Instalator pobrany do folderu Pobrane. Uruchom go, żeby zastąpić tę wersję.", "good");
      else if (r.dirty) toast("Najpierw zapisz zmiany w Studio, potem spróbuj jeszcze raz.", "info");
      else if (r.unsupported) toast("Ta aktualizacja jest tylko dla Windows.", "info");
      else if (!r.canceled) toast("Nie udało się zaktualizować.", "error");
      else bar.remove();
    } catch (e) {
      ui.remove();
      toast((e as Error).message?.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") || "Nie udało się pobrać instalatora", "error");
    }
    return;
  }
  // stara aplikacja: zwykłe pobranie pliku i prośba, żeby uruchomić go ręcznie
  const a = document.createElement("a");
  a.href = url;
  a.download = "Predator-Setup.exe";
  document.body.append(a);
  a.click();
  a.remove();
  bar.remove();
  modal(
    "Pobieranie nowej wersji",
    h(
      "div",
      null,
      h("p", null, "Instalator się pobiera. Gdy skończy:"),
      h("ol", null, h("li", null, "Zamknij Predatora."), h("li", null, "Uruchom pobrany plik Predator-Setup.exe i przejdź instalację.")),
      h("p", { class: "muted" }, "Ta stara wersja aplikacji nie umie zrobić tego sama. Po tej instalacji kolejne aktualizacje będą już automatyczne."),
    ),
    [{ label: "OK", kind: "primary", onClick: () => {} }],
  );
}
