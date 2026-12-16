// Okno "Ubrania" - własne koszulki i spodnie z szablonu 585x559 (jak klasyczne ubrania Robloxa):
//  - wgranie pliku szablonu albo pobranie WŁASNEGO ubrania z Robloxa po linku (konto Roblox połączone kodem
//    w opisie profilu albo przez "Połącz z Robloxem"),
//  - podgląd 3D na postaci, nazwa, cena, publikacja na koncie Predator (po sprawdzeniu przez moderację - w sklepie),
//  - w Studio: "Użyj na postaci" zakłada ubranie postaci w edytorze.
import { ApexAvatar } from "../apex/avatar.ts";
import { apexStage, orbitControls, orbitEye, type Orbit } from "../apex/stage.ts";
import { DEFAULT_AVATAR } from "../../../shared/catalog.ts";
import type { Avatar } from "../../../shared/types.ts";
import { MAX_TEMPLATE_BYTES, PART_FACES, TEMPLATE_H, TEMPLATE_W, TORSO, UGC_MAX_PRICE, UGC_NAME_MAX, type BoxFaces, type UgcClothType } from "../../../shared/ugcCloth.ts";
import { api, ApiError, ugcApi, type RobloxLink, type UgcCloth, type UgcMine } from "../api.ts";
import { session } from "../state.ts";
import { imageFromDataUrl, localTemplate, previewItemId, templateThumb } from "../engine/ugcCloth.ts";
import { pickDataUrl } from "../files.ts";
import { ask, h, toast } from "./dom.ts";
import { icon } from "./icons.ts";
import "./clothCreator.css";

export interface ClothCreatorOpts {
  /** okno w Studio: przycisk "Użyj na postaci" */
  studio?: boolean;
  /** wygląd postaci do podglądu (domyślnie mój awatar) */
  look?: Avatar;
  /** zakłada ubranie (numer przedmiotu "ugc-shirt-12") na postać w edytorze */
  onApply?: (type: UgcClothType, itemId: string) => void;
  /** od której zakładki zacząć */
  start?: "file" | "roblox" | "mine";
}

const STATUS: Record<UgcCloth["status"], [string, string]> = {
  pending: ["Czeka na sprawdzenie", "wait"],
  flagged: ["Sprawdza moderator", "wait"],
  approved: ["Zatwierdzone", "ok"],
  rejected: ["Odrzucone", "bad"],
};

/** pusty szablon z opisanymi polami - do pobrania i rysowania w programie graficznym */
export function templateGuide(type: UgcClothType): string {
  const c = document.createElement("canvas");
  c.width = TEMPLATE_W;
  c.height = TEMPLATE_H;
  const g = c.getContext("2d")!;
  const label: Record<keyof BoxFaces, string> = { front: "PRZÓD", back: "TYŁ", left: "L", right: "P", up: "GÓRA", down: "DÓŁ" };
  const draw = (faces: BoxFaces, title: string, color: string) => {
    for (const k of Object.keys(faces) as (keyof BoxFaces)[]) {
      const [x, y, w, hh] = faces[k];
      g.fillStyle = color;
      g.fillRect(x, y, w, hh);
      g.strokeStyle = "#333";
      g.lineWidth = 1;
      g.strokeRect(x + 0.5, y + 0.5, w - 1, hh - 1);
      g.fillStyle = "#222";
      g.font = "bold 12px sans-serif";
      g.textAlign = "center";
      g.fillText(label[k], x + w / 2, y + hh / 2 + 4);
    }
    const [fx, fy, fw] = faces.front;
    g.fillStyle = "#fff";
    g.font = "bold 13px sans-serif";
    g.fillText(title, fx + fw / 2, faces === TORSO ? fy + 150 : fy + 150);
  };
  draw(TORSO, type === "shirt" ? "TUŁÓW" : "BIODRA", "#c9e4ff");
  draw(PART_FACES.rightArm, type === "shirt" ? "PRAWA RĘKA" : "PRAWA NOGA", "#ffd9b3");
  draw(PART_FACES.leftArm, type === "shirt" ? "LEWA RĘKA" : "LEWA NOGA", "#d6f5c9");
  return c.toDataURL("image/png");
}

export function openClothCreator(opts: ClothCreatorOpts = {}) {
  const base: Avatar = { ...DEFAULT_AVATAR, ...(opts.look ?? session.user?.avatar ?? {}) } as Avatar;
  /** szablon w podglądzie: z pliku albo z Robloxa */
  let current: { type: UgcClothType; dataUrl: string; localId: number; importToken?: string; name: string } | null = null;
  let type: UgcClothType = "shirt";
  let tab: "file" | "roblox" | "mine" = opts.start ?? "file";
  let mine: UgcMine | null = null;
  let link: RobloxLink | null = null;
  let poll = 0;

  // ---------- podgląd 3D ----------
  const canvas = h("canvas", { class: "char-canvas", "aria-label": "Podgląd ubrania na postaci - przeciągnij, aby obrócić" });
  const cam: Orbit = { alpha: -Math.PI / 2, beta: 1.35, radius: 15, target: [0, 2.9, 0], min: 5, max: 40 };
  let model: ApexAvatar | null = null;
  let spin = true;
  let stage: ReturnType<typeof apexStage> | null = null;
  try {
    stage = apexStage(canvas, (r) => {
      r.setSky("#23252e", null);
      r.setSunDir([0.3, 0.8, -0.6]);
      r.setLight(1.15, 0);
      model = new ApexAvatar(r, base);
      return (dt) => {
        if (spin) cam.alpha += dt * 0.5;
        model!.update(dt);
        model!.draw();
        return { eye: orbitEye(cam), target: cam.target, fov: 0.8, near: 0.5, far: 200 };
      };
    });
    orbitControls(canvas, cam);
    canvas.addEventListener("pointerdown", () => (spin = false));
  } catch {
    toast("Podgląd 3D wymaga WebGL2", "error");
  }
  const updatePreview = () => {
    const look: Avatar = { ...base };
    if (current) look[current.type] = previewItemId(current.type, current.localId);
    model?.setLook(look);
  };

  // ---------- okno ----------
  const overlay = h("div", { class: "script-editor cloth-creator" });
  const panel = h("div", { class: "char-panel cc-panel" });
  const close = () => {
    clearInterval(poll);
    model?.dispose();
    stage?.dispose();
    overlay.remove();
    removeEventListener("keydown", onKey);
  };
  const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
  addEventListener("keydown", onKey);
  const tabBtn = (t: typeof tab, label: string) =>
    h("button", { class: "btn small" + (tab === t ? " primary" : ""), "aria-pressed": String(tab === t), onClick: () => ((tab = t), render()) }, label);

  // ---------- szablon z pliku ----------
  const typeSeg = () =>
    h(
      "div",
      { class: "seg", role: "radiogroup", "aria-label": "Rodzaj ubrania" },
      ...(["shirt", "pants"] as const).map((t) =>
        h("button", { class: "seg-btn" + (type === t ? " active" : ""), role: "radio", "aria-checked": String(type === t), onClick: () => ((type = t), current && !current.importToken && (current.type = t), updatePreview(), render()) }, t === "shirt" ? "👕 Koszulka" : "👖 Spodnie"),
      ),
    );
  const useTemplate = async (dataUrl: string, t: UgcClothType, name: string, importToken?: string) => {
    const img = await imageFromDataUrl(dataUrl);
    if (img.naturalWidth !== TEMPLATE_W || img.naturalHeight !== TEMPLATE_H) throw new Error(`Szablon musi mieć dokładnie ${TEMPLATE_W}x${TEMPLATE_H} pikseli (ten ma ${img.naturalWidth}x${img.naturalHeight})`);
    type = t;
    current = { type: t, dataUrl, localId: localTemplate(img), importToken, name };
    updatePreview();
  };
  const pickFile = async () => {
    const f = await pickDataUrl([".png", "image/png"]);
    if (!f) return;
    if (!f.dataUrl.startsWith("data:image/png")) return toast("Szablon musi być obrazkiem PNG", "error");
    if (f.size > MAX_TEMPLATE_BYTES) return toast(`Plik jest za duży (maks. ${Math.round(MAX_TEMPLATE_BYTES / 1000)} KB)`, "error");
    try {
      await useTemplate(f.dataUrl, type, f.name.replace(/\.png$/i, "").slice(0, UGC_NAME_MAX));
      render();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  const fileTab = () =>
    h(
      "div",
      { class: "cc-section" },
      h("p", { class: "muted small" }, `Narysuj ubranie na szablonie ${TEMPLATE_W}x${TEMPLATE_H} PNG (taki sam jak klasyczne ubrania Robloxa: tułów, prawa i lewa ręka albo noga). Przezroczyste miejsca pokażą kolor ciała.`),
      typeSeg(),
      h(
        "div",
        { class: "row wrap" },
        h("button", { class: "btn primary", onClick: pickFile }, icon("upload", 16), "Wgraj szablon PNG"),
        h("a", { class: "btn small", href: templateGuide(type), download: type === "shirt" ? "szablon-koszulki.png" : "szablon-spodni.png" }, icon("download", 14), "Pusty szablon"),
      ),
    );

  // ---------- z Robloxa ----------
  const loadLink = async () => {
    try {
      link = await ugcApi.robloxLink();
    } catch (e) {
      toast((e as Error).message, "error");
    }
    render();
  };
  const robloxTab = () => {
    const box = h("div", { class: "cc-section" });
    if (!link) {
      box.append(h("p", { class: "muted" }, "Wczytywanie..."));
      void loadLink();
      return box;
    }
    box.append(h("p", { class: "muted small" }, "Pobierzesz tylko WŁASNE ubrania: takie, których twórcą na Robloxie jest twoje konto (albo grupa, której jesteś właścicielem). Predator nigdy nie pyta o hasło do Robloxa."));
    if (!link.linked) {
      const oauthBtn = h(
        "button",
        {
          class: "btn primary",
          disabled: !link.oauth,
          onClick: async () => {
            try {
              const { url } = await ugcApi.oauthStart();
              window.open(url, "_blank", "noopener");
              toast("Zaloguj się na stronie Robloxa i zgódź się na połączenie - potem wróć tutaj.", "info");
              clearInterval(poll);
              const until = Date.now() + 5 * 60_000;
              poll = window.setInterval(async () => {
                if (!overlay.isConnected || Date.now() > until) return clearInterval(poll);
                const l = await ugcApi.robloxLink().catch(() => null);
                if (l?.linked) {
                  clearInterval(poll);
                  link = l;
                  toast(`Połączono z kontem Roblox ${l.linked.name}`, "good");
                  render();
                }
              }, 3000);
            } catch (e) {
              toast((e as Error).message, "error");
            }
          },
        },
        icon("key", 16),
        "Połącz z Robloxem",
      );
      const nameIn = h("input", { placeholder: "Nazwa konta Roblox", maxLength: 20, autocomplete: "off", value: link.pending?.name ?? "" });
      box.append(
        h("h3", null, "1. Połącz konto Roblox"),
        h("div", { class: "cc-option" }, h("b", null, "Sposób 1: logowanie Robloxa"), h("p", { class: "muted small" }, "Otworzy się oficjalna strona Robloxa - logujesz się TAM i zgadzasz na połączenie. Predator dostaje tylko numer i nazwę konta."), oauthBtn, link.oauth ? "" : h("p", { class: "form-error small" }, "Logowanie przez Robloxa nie jest włączone na tym serwerze (właściciel serwera musi dodać aplikację OAuth). Użyj sposobu 2.")),
        h(
          "div",
          { class: "cc-option" },
          h("b", null, "Sposób 2: kod w opisie profilu"),
          link.apiKey ? "" : h("p", { class: "muted small" }, "Uwaga: Roblox nie pokazuje już publicznie opisów profili - bez klucza API na serwerze ten sposób może nie zadziałać."),
          link.pending
            ? h(
                "div",
                { class: "cc-code" },
                h("p", { class: "small" }, `Konto: ${link.pending.name}. Wklej ten kod do opisu (O mnie) swojego profilu na roblox.com i zapisz:`),
                h("div", { class: "row" }, h("code", { class: "cc-code-text" }, link.pending.code), h("button", { class: "btn small", onClick: () => navigator.clipboard?.writeText(link!.pending!.code).then(() => toast("Skopiowano", "good")) }, icon("copy", 14), "Kopiuj")),
                h("div", { class: "row wrap" },
                  h("button", { class: "btn primary", onClick: async () => {
                    try {
                      link = await ugcApi.verifyCheck();
                      toast(link.message ?? "Połączono", "good");
                    } catch (e) {
                      toast((e as Error).message, "error");
                    }
                    render();
                  } }, icon("check", 16), "Sprawdź opis"),
                  h("button", { class: "btn small ghost", onClick: () => ((link = { ...link!, pending: null }), render()) }, "Inne konto")),
                h("p", { class: "muted small" }, "Po połączeniu kod możesz usunąć z opisu - połączenie zostaje na stałe."),
              )
            : h(
                "div",
                { class: "row" },
                nameIn,
                h("button", { class: "btn", onClick: async () => {
                  try {
                    link = await ugcApi.verifyStart(nameIn.value.trim());
                  } catch (e) {
                    toast((e as Error).message, "error");
                  }
                  render();
                } }, "Daj kod"),
              ),
        ),
      );
      return box;
    }
    // połączone: link do ubrania
    const urlIn = h("input", { placeholder: "https://www.roblox.com/catalog/123456789/Moja-koszulka", autocomplete: "off", inputMode: "url" });
    const out = h("div", { class: "cc-import-out" });
    const go = h("button", { class: "btn primary" }, icon("download", 16), "Pobierz");
    go.addEventListener("click", async () => {
      go.setAttribute("disabled", "");
      out.replaceChildren(h("p", { class: "muted small" }, "Pobieram z Robloxa..."));
      try {
        const r = await ugcApi.importFromRoblox(urlIn.value);
        await useTemplate(r.image, r.type, r.name.slice(0, UGC_NAME_MAX), r.importToken);
        toast(`Pobrano: ${r.name}`, "good");
        render();
      } catch (e) {
        const needsKey = e instanceof ApiError && !!e.data.needsKey;
        out.replaceChildren(
          h("p", { class: "form-error small" }, (e as Error).message),
          needsKey ? h("button", { class: "btn small", onClick: () => ((tab = "file"), render()) }, icon("upload", 14), "Wgraj plik szablonu sam") : "",
        );
      } finally {
        go.removeAttribute("disabled");
      }
    });
    box.append(
      h(
        "div",
        { class: "cc-linked" },
        h("span", null, icon("check", 16), ` Konto Roblox: `, h("b", null, link.linked.name), h("span", { class: "muted small" }, link.linked.method === "oauth" ? " (logowanie Robloxa)" : " (kod w opisie)")),
        h("button", { class: "btn small ghost", onClick: async () => {
          if (!(await ask(`Rozłączyć konto Roblox ${link!.linked!.name}?`, "Rozłącz", "Anuluj", true))) return;
          link = await ugcApi.unlink().catch(() => link);
          render();
        } }, "Rozłącz"),
      ),
      h("h3", null, "2. Link do twojej koszulki albo spodni"),
      h("div", { class: "row" }, urlIn, go),
      link.apiKey ? "" : h("p", { class: "muted small" }, "Uwaga: serwer nie ma klucza API Robloxa - jeśli Roblox wymaga logowania do plików, pobieranie nie zadziała. Zawsze możesz wgrać plik szablonu sam."),
      out,
    );
    return box;
  };

  // ---------- publikacja ----------
  const publishBox = () => {
    if (!current) return h("div", { class: "cc-section muted small" }, "Wgraj szablon albo pobierz ubranie z Robloxa - zobaczysz je na postaci po lewej.");
    const cur = current;
    const nameIn = h("input", { value: cur.name, maxLength: UGC_NAME_MAX, placeholder: "Nazwa ubrania" });
    const priceIn = h("input", { type: "number", min: "0", max: String(UGC_MAX_PRICE), step: "1", value: "0" });
    const listedIn = h("input", { type: "checkbox", checked: true });
    const share = mine ? Math.round(mine.limits.creatorShare * 100) : 70;
    const publish = async (listed: boolean) => {
      const name = nameIn.value.trim();
      if (name.length < 2) return toast("Nazwa musi mieć co najmniej 2 znaki", "error"), null;
      const price = Math.max(0, Math.min(UGC_MAX_PRICE, Math.round(Number(priceIn.value) || 0)));
      try {
        const r = await ugcApi.publish(cur.importToken ? { name, price, listed, importToken: cur.importToken } : { type: cur.type, name, price, listed, image: cur.dataUrl });
        toast(r.message, "good");
        current = null;
        updatePreview();
        mine = await ugcApi.mine().catch(() => mine);
        tab = "mine";
        render();
        return r;
      } catch (e) {
        toast((e as Error).message, "error");
        return null;
      }
    };
    return h(
      "div",
      { class: "cc-section cc-publish" },
      h("h3", null, cur.type === "shirt" ? "👕 Koszulka" : "👖 Spodnie", cur.importToken ? h("span", { class: "badge" }, "z Robloxa") : ""),
      h("label", { class: "prop" }, h("span", null, "Nazwa"), nameIn),
      h("label", { class: "prop" }, h("span", null, `Cena w monetach (0 = za darmo; dostajesz ${share}% ceny)`), priceIn),
      h("label", { class: "prop check" }, listedIn, h("span", null, "Pokaż w sklepie z awatarami")),
      h("p", { class: "muted small" }, "Każde ubranie najpierw sprawdza moderacja - w sklepie i na postaci dla innych graczy pojawi się po zatwierdzeniu."),
      h(
        "div",
        { class: "row wrap" },
        h("button", { class: "btn primary", onClick: () => publish(listedIn.checked) }, icon("upload", 16), "Opublikuj na moim koncie"),
        opts.studio && opts.onApply
          ? h(
              "button",
              {
                class: "btn",
                title: "Zapisuje ubranie na twoim koncie (bez sklepu) i zakłada je postaci w edytorze",
                onClick: async () => {
                  const r = await publish(false);
                  if (r) opts.onApply!(r.type, r.itemId);
                },
              },
              icon("check", 16),
              "Użyj na postaci",
            )
          : "",
        h("button", { class: "btn small ghost", onClick: () => ((current = null), updatePreview(), render()) }, "Wyczyść"),
      ),
    );
  };

  // ---------- moje ubrania ----------
  const mineTab = () => {
    const box = h("div", { class: "cc-section" });
    if (!mine) {
      box.append(h("p", { class: "muted" }, "Wczytywanie..."));
      ugcApi.mine().then((m) => ((mine = m), render())).catch((e) => toast(e.message, "error"));
      return box;
    }
    const m = mine;
    box.append(h("p", { class: "muted small" }, `Czeka na sprawdzenie: ${m.used.pending}/${m.limits.pending} · dziś: ${m.used.today}/${m.limits.perDay} · wszystkich: ${m.used.total}/${m.limits.total}`));
    if (!m.items.length) box.append(h("p", { class: "muted" }, "Nie masz jeszcze żadnych ubrań."));
    for (const it of m.items) {
      const [label, cls] = STATUS[it.status];
      const thumb = templateThumb(it.id, it.type, 64);
      thumb.className = "cc-thumb";
      box.append(
        h(
          "div",
          { class: "cc-item" },
          thumb,
          h(
            "div",
            { class: "cc-item-info" },
            h("b", null, it.name),
            h("span", { class: "cc-status " + cls }, label),
            it.status === "rejected" && it.reason ? h("span", { class: "muted small" }, "Powód: " + it.reason) : "",
            h("span", { class: "muted small" }, `${it.type === "shirt" ? "Koszulka" : "Spodnie"} · ${it.listed ? (it.price ? it.price + " monet" : "za darmo") : "poza sklepem"} · sprzedane: ${it.sales}`),
          ),
          h(
            "div",
            { class: "cc-item-actions" },
            opts.studio && opts.onApply && it.status !== "rejected"
              ? h("button", { class: "btn small", onClick: () => (opts.onApply!(it.type, it.itemId), toast("Założono na postać", "good")) }, "Użyj")
              : "",
            !opts.studio && it.status === "approved"
              ? h("button", { class: "btn small", onClick: async () => {
                  try {
                    session.set((await api.saveAvatar({ [it.type]: it.itemId })).user);
                    base[it.type] = it.itemId;
                    updatePreview();
                    toast("Założono", "good");
                  } catch (e) {
                    toast((e as Error).message, "error");
                  }
                } }, "Załóż")
              : "",
            h("button", { class: "icon-btn", title: "Usuń", "aria-label": "Usuń " + it.name, onClick: async () => {
              if (!(await ask(`Usunąć ubranie „${it.name}”?`, "Usuń", "Anuluj", true))) return;
              try {
                const r = await ugcApi.remove(it.id);
                if (r.message) toast(r.message, "info");
                mine = await ugcApi.mine();
                render();
              } catch (e) {
                toast((e as Error).message, "error");
              }
            } }, icon("trash", 16)),
          ),
        ),
      );
    }
    return box;
  };

  const render = () => {
    panel.replaceChildren(
      h("div", { class: "row wrap cc-tabs" }, tabBtn("file", "Plik szablonu"), tabBtn("roblox", "Z Robloxa"), tabBtn("mine", "Moje ubrania")),
      tab === "file" ? fileTab() : tab === "roblox" ? robloxTab() : mineTab(),
      tab === "mine" ? "" : publishBox(),
    );
  };

  overlay.append(
    h(
      "div",
      { class: "script-top" },
      h("span", { class: "badge" }, opts.studio ? "Studio" : "Sklep"),
      h("b", null, "👕 Ubrania - własne i z Robloxa"),
      h("div", { class: "spacer" }),
      h("button", { class: "btn", onClick: close }, "Zamknij"),
    ),
    h("div", { class: "script-body" }, h("div", { class: "char-preview" }, canvas), panel),
  );
  document.body.append(overlay);
  render();
  return { close };
}
