// Aktualizacja samej aplikacji na komputer (nowy instalator), gdy serwer ma nowszą wersję.
// Strona (okno gry) pyta o wersję aplikacji i prosi o instalację; tu pobieramy instalator z serwera,
// zamykamy Predatora, instalujemy po cichu i uruchamiamy Predatora od nowa.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

/** instalator leży na serwerze zawsze pod tym adresem - nic innego nie pobieramy ani nie uruchamiamy */
const SETUP_PATH = "/download/predator-setup.exe";

function setupSelfUpdate({ app, ipcMain, dialog, net, shell, getWindow, isDirty }) {
  ipcMain.handle("shell:version", () => app.getVersion());

  let busy = false;
  ipcMain.handle("shell:install-update", async (_e, { url }) => {
    if (busy) return { ok: false, busy: true };
    let u;
    try {
      u = new URL(String(url));
    } catch {
      throw new Error("Zły adres instalatora");
    }
    if (!/^https?:$/.test(u.protocol) || u.pathname !== SETUP_PATH) throw new Error("Zły adres instalatora");
    if (process.platform !== "win32") return { ok: false, unsupported: true };
    const win = getWindow();
    if (isDirty()) {
      dialog.showMessageBoxSync(win, {
        type: "info",
        buttons: ["OK"],
        message: "Najpierw zapisz zmiany w Studio",
        detail: "Aktualizacja zamyka Predatora, więc niezapisane zmiany by zniknęły. Zapisz grę i spróbuj jeszcze raz.",
      });
      return { ok: false, dirty: true };
    }
    const portable = !!process.env.PORTABLE_EXECUTABLE_FILE;
    const choice = dialog.showMessageBoxSync(win, {
      type: "question",
      buttons: [portable ? "Pobierz" : "Zainstaluj", "Anuluj"],
      defaultId: 0,
      cancelId: 1,
      message: "Nowa wersja Predatora",
      detail: portable
        ? `Instalator zostanie pobrany z ${u.host} do folderu Pobrane. To wersja przenośna - uruchom go sam, żeby ją zastąpić.`
        : `Instalator zostanie pobrany z ${u.host}. Potem Predator zamknie się, zainstaluje i uruchomi od nowa.`,
    });
    if (choice !== 0) return { ok: false, canceled: true };

    busy = true;
    try {
      const dir = path.join(os.tmpdir(), "predator-update");
      fs.mkdirSync(dir, { recursive: true });
      const file = portable ? path.join(app.getPath("downloads"), "Predator-Setup.exe") : path.join(dir, "Predator-Setup.exe");
      const part = file + ".part";
      fs.rmSync(part, { force: true });
      const res = await net.fetch(u.href, { cache: "no-store" });
      if (!res.ok || !res.body) throw new Error("Serwer nie ma instalatora (wgraj go w Panelu admina → Aplikacje)");
      const total = Number(res.headers.get("content-length")) || 0;
      const out = fs.createWriteStream(part);
      const reader = res.body.getReader();
      let done = 0;
      let lastSent = 0;
      try {
        for (;;) {
          const { value, done: end } = await reader.read();
          if (end) break;
          if (!out.write(value)) await new Promise((r) => out.once("drain", r));
          done += value.length;
          if (Date.now() - lastSent > 200) {
            lastSent = Date.now();
            win?.webContents.send("shell:update-progress", { done, total });
          }
        }
      } finally {
        await new Promise((r) => out.end(r));
      }
      // to musi być prawdziwy program Windows (nagłówek "MZ") i nie może być pusty
      const head = Buffer.alloc(2);
      const fd = fs.openSync(part, "r");
      fs.readSync(fd, head, 0, 2, 0);
      fs.closeSync(fd);
      if (done < 1_000_000 || head.toString("latin1") !== "MZ") {
        fs.rmSync(part, { force: true });
        throw new Error("Pobrany plik to nie jest instalator");
      }
      fs.rmSync(file, { force: true });
      fs.renameSync(part, file);
      if (portable) {
        shell.showItemInFolder(file);
        return { ok: true, portable: true, path: file };
      }
      // po zamknięciu Predatora: cicha instalacja, potem uruchomienie zainstalowanej aplikacji
      const script = path.join(dir, "update.cmd");
      fs.writeFileSync(script, ["@echo off", "ping -n 4 127.0.0.1 >nul", `start /wait "" "${file}" /S`, `start "" "${process.execPath}"`, ""].join("\r\n"));
      spawn("cmd.exe", ["/c", script], { detached: true, stdio: "ignore", windowsHide: true }).unref();
      setTimeout(() => app.quit(), 300);
      return { ok: true };
    } finally {
      busy = false;
    }
  });
}

module.exports = { setupSelfUpdate, SETUP_PATH };
