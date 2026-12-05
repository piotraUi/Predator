// Edytor awatara z podglądem 3D - osobny moduł, żeby menu nie musiało wczytywać Babylona.
import { ArcRotateCamera, Vector2, Vector3 } from "@babylonjs/core";
import { HAIR_COLORS, ITEM_TYPES, RARITY_LABELS, type CatalogItem, type ItemType, type WearType } from "../../../shared/catalog.ts";
import type { Emote } from "../../../shared/types.ts";
import { drawLeg, drawShirtFront } from "../engine/clothes.ts";
import { headshot } from "./headshot.ts";
import type { Avatar } from "../../../shared/types.ts";
import { api, type SavedSkin } from "../api.ts";
import { AvatarModel } from "../engine/avatar.ts";
import { createEngine } from "../engine/world.ts";
import { session } from "../state.ts";
import { ask, h, toast } from "./dom.ts";
import { icon } from "./icons.ts";
import { createClothingRoom } from "./clothingRoom.ts";
import "./clothingRoom.css";

const PALETTE = [
  "#f5cd30", "#f8d9b4", "#d6a47a", "#a0694b", "#6b4430", "#3b2418",
  "#ffffff", "#a3a2a5", "#636363", "#1b1b1b", "#c4281c", "#e63946",
  "#ff8c00", "#ffd700", "#a4bd47", "#2ecc71", "#1e8449", "#0d69ac",
  "#3498db", "#6ad2ff", "#8e44ad", "#ff66cc", "#ff9ecf", "#7f5539",
];

export function avatarEditor(el: HTMLElement): () => void {
  const user = session.user!;
  const avatar: Avatar = { ...user.avatar };
  let saveTimer = 0;

  const canvas = h("canvas", { class: "dress-canvas", "aria-label": "Twój awatar w przymierzalni - przeciągnij, aby obrócić" });
  const { engine, dispose } = createEngine(canvas);
  const scene = createClothingRoom(engine);
  const cam = new ArcRotateCamera("c", -Math.PI / 2, 1.42, 15, new Vector3(0, 2.9, 0), scene);
  cam.fov = 0.8;
  const model = new AvatarModel(scene, avatar);
  // podgląd emotki przez kilka sekund
  let previewUntil = 0;
  const previewEmote = (e: string) => {
    model.anim = e as Emote;
    previewUntil = performance.now() + 3500;
  };
  scene.onBeforeRenderObservable.add(() => {
    if (previewUntil && performance.now() > previewUntil) {
      previewUntil = 0;
      model.anim = "idle";
    }
    model.update(engine.getDeltaTime() / 1000);
  });
  engine.runRenderLoop(() => scene.render());

  const save = () => {
    model.setAvatar(avatar);
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(async () => {
      try {
        session.set((await api.saveAvatar(avatar)).user);
      } catch (e) {
        toast((e as Error).message, "error");
      }
    }, 400);
  };

  const parts: [keyof Avatar, string][] = [
    ["head", "Głowa"],
    ["torso", "Tułów"],
    ["arms", "Ręce"],
    ["legs", "Nogi"],
    ["hairColor", "Włosy"],
  ];
  let partSel: keyof Avatar = "torso";
  const swatches = h("div", { class: "swatches" });
  const partBtns = h("div", { class: "seg" });
  const hairColors = h("div", { class: "swatches dress-hair" });
  const swatch = (part: keyof Avatar, c: string) =>
    h("button", {
      class: "swatch " + (avatar[part] === c ? "active" : ""),
      style: `background:${c}`,
      title: c,
      onClick: () => {
        avatar[part] = c;
        save();
        renderColors();
        renderHairColors();
      },
    });
  const renderHairColors = () => hairColors.replaceChildren(...HAIR_COLORS.map((c) => swatch("hairColor", c)));
  const renderColors = () => {
    partBtns.replaceChildren(
      ...parts.map(([k, label]) =>
        h("button", { class: "seg-btn " + (k === partSel ? "active" : ""), onClick: () => ((partSel = k), renderColors()) }, label),
      ),
    );
    swatches.replaceChildren(
      ...(partSel === "hairColor" ? HAIR_COLORS : PALETTE).map((c) => swatch(partSel, c)),
      h("input", {
        type: "color",
        class: "swatch-picker",
        value: avatar[partSel],
        onInput: (e: Event) => {
          avatar[partSel] = (e.target as HTMLInputElement).value;
          save();
        },
      }),
    );
  };
  renderColors();

  const shop = h("div", { class: "shop" });
  let tab: ItemType = "hair";
  let showOwned = false;
  const tabs = h("div", { class: "shop-tabs" });
  const thumb = (item: CatalogItem): Node => {
    if (item.type === "hair" || item.type === "hat" || item.type === "face" || item.type === "neck")
      return h("img", { class: "item-thumb", alt: "", src: headshot({ ...user.avatar, ...avatar, shirt: "none", [item.type]: item.id } as Avatar) });
    if (item.cloth) {
      const c = document.createElement("canvas");
      c.width = c.height = 64;
      const x = c.getContext("2d")!;
      if (item.type === "shirt") drawShirtFront(x, item.cloth, 0, 0, 64, 64);
      else {
        drawLeg(x, item.cloth, avatar.legs, 6, 0, 24, 64);
        drawLeg(x, item.cloth, avatar.legs, 34, 0, 24, 64);
      }
      c.className = "item-thumb";
      return c;
    }
    return h("span", { class: "item-thumb emoji" }, item.icon);
  };
  let catalogCache: CatalogItem[] | null = null;
  const renderShop = (catalog: CatalogItem[]) => {
    catalogCache = catalog;
    const u = session.user!;
    tabs.replaceChildren(
      ...ITEM_TYPES.map((t) =>
        h(
          "button",
          {
            class: "shop-tab" + (t.type === tab ? " active" : ""),
            onClick: () => {
              tab = t.type;
              renderShop(catalog);
              body.scrollTop = 0;
            },
          },
          t.label,
        ),
      ),
      h("label", { class: "shop-owned" }, h("input", { type: "checkbox", checked: showOwned, onChange: (e: Event) => ((showOwned = (e.target as HTMLInputElement).checked), renderShop(catalog)) }), "Tylko moje"),
    );
    const owns = (i: CatalogItem) => u.inventory.includes(i.id) || (i.price === 0 && !i.offsale);
    const list = catalog
      .filter((i) => i.type === tab && i.id !== "none")
      .filter((i) => (showOwned ? owns(i) : !i.offsale || owns(i)))
      .sort((p, q) => Number(owns(q)) - Number(owns(p)) || Number(!!q.limited) - Number(!!p.limited) || p.price - q.price);
    const card = (item: CatalogItem) => {
      const owned = owns(item);
      const isEmote = item.type === "emote";
      const worn = !isEmote && avatar[item.type as WearType] === item.id;
      const soldOut = !!item.limited && item.stockLeft === 0;
      return h(
        "button",
        {
          class: `item ${worn ? "worn" : ""} ${owned ? "owned" : ""} ${item.rarity ?? "common"}`,
          onClick: async () => {
            if (!owned && soldOut) return toast("Wyprzedane! Ten przedmiot zdobędziesz już tylko przez wymianę ze znajomym.", "error");
            if (!owned) {
              if (u.coins < item.price) return toast("Za mało monet - graj, żeby zdobyć więcej!", "error");
              try {
                session.set((await api.buy(item.id)).user);
                toast(`Kupiono: ${item.name}`, "good");
              } catch (e) {
                return toast((e as Error).message, "error");
              }
            }
            if (isEmote) {
              previewEmote(item.id);
              if (!owned) api.catalog().then(renderShop, () => renderShop(catalog));
              else renderShop(catalog);
              return;
            }
            const slot = item.type as WearType;
            // kliknięcie założonej rzeczy ją zdejmuje (twarz zostaje)
            avatar[slot] = worn && slot !== "face" ? "none" : item.id;
            save();
            if (item.limited && !owned) api.catalog().then(renderShop, () => renderShop(catalog));
            else renderShop(catalog);
          },
        },
        item.isNew && !owned ? h("span", { class: "item-new" }, "Nowość") : null,
        thumb(item),
        h("div", { class: "item-name" }, item.name),
        item.rarity && item.rarity !== "common" ? h("div", { class: "item-rarity" }, RARITY_LABELS[item.rarity]) : null,
        item.limited
          ? h("div", { class: "item-limited" + (soldOut ? " out" : "") }, soldOut ? "Wyprzedane" : `Limitowany · ${item.stockLeft ?? item.limited}/${item.limited}`)
          : null,
        h(
          "div",
          { class: "item-price" },
          owned ? (isEmote ? "Pokaż" : worn ? [icon("check", 14), "Założone"] : "Załóż") : soldOut ? "Tylko wymiana" : [icon("coin", 16), String(item.price)],
        ),
      );
    };
    const slot = tab as WearType;
    const none =
      tab !== "face" && tab !== "emote"
        ? h(
            "button",
            { class: "item " + (avatar[slot] === "none" ? "worn" : ""), onClick: () => ((avatar[slot] = "none"), save(), renderShop(catalog)) },
            h("span", { class: "item-thumb emoji" }, icon("ban", 30)),
            h("div", { class: "item-name" }, "Brak"),
            h("div", { class: "item-price" }, avatar[slot] === "none" ? icon("check", 14) : "Zdejmij"),
          )
        : "";
    shop.replaceChildren(tabs, tab === "hair" ? hairColors : "", h("div", { class: "items" }, none, ...list.map(card)));
    renderHairColors();
  };
  api.catalog().then(renderShop).catch((e) => toast(e.message, "error"));

  // zapisane skiny: zapisz aktualny wygląd pod nazwą i zakładaj jednym kliknięciem
  const skinBox = h("div", { class: "skins" });
  const renderSkins = (list: SavedSkin[]) =>
    skinBox.replaceChildren(
      h(
        "div",
        { class: "skins-head" },
        h("h3", null, "Zapisane skiny"),
        h(
          "button",
          {
            class: "btn small",
            onClick: async () => {
              clearTimeout(saveTimer);
              await api.saveAvatar(avatar).catch(() => {});
              const name = prompt("Nazwa skina:", `Skin ${list.length + 1}`);
              if (name === null) return;
              try {
                renderSkins(await api.saveSkin(name));
                toast("Zapisano skin", "good");
              } catch (e) {
                toast((e as Error).message, "error");
              }
            },
          },
          icon("plus", 14), "Zapisz obecny",
        ),
      ),
      list.length
        ? h(
            "div",
            { class: "skin-list" },
            ...list.map((sk) =>
              h(
                "div",
                { class: "skin-card" },
                h("div", { class: "skin-swatch", style: `background: linear-gradient(135deg, ${sk.avatar.head} 0 25%, ${sk.avatar.torso} 25% 60%, ${sk.avatar.legs} 60%)` }),
                h("b", null, sk.name),
                h(
                  "div",
                  { class: "skin-actions" },
                  h(
                    "button",
                    {
                      class: "btn small green",
                      onClick: async () => {
                        try {
                          const r = await api.wearSkin(sk.id);
                          session.set(r.user);
                          Object.assign(avatar, r.user.avatar);
                          model.setAvatar(avatar);
                          renderColors();
                          if (catalogCache) renderShop(catalogCache);
                          toast("Założono skin", "good");
                        } catch (e) {
                          toast((e as Error).message, "error");
                        }
                      },
                    },
                    "Załóż",
                  ),
                  h(
                    "button",
                    {
                      class: "btn small danger",
                      title: "Usuń skin",
                      onClick: async () => {
                        if (!(await ask(`Usunąć skin „${sk.name}”?`, "Usuń", "Anuluj", true))) return;
                        await api.deleteSkin(sk.id).catch(() => {});
                        renderSkins(await api.skins());
                      },
                    },
                    icon("trash", 14),
                  ),
                ),
              ),
            ),
          )
        : h("div", { class: "muted small" }, "Zrób wygląd, który Ci się podoba, i zapisz go - później założysz go jednym kliknięciem."),
    );
  api.skins().then(renderSkins).catch(() => {});

  // ---------- panel nad sceną ----------
  const sections = [
    { label: "Ubrania", node: h("div", null, shop) },
    { label: "Kolory", node: h("div", null, partBtns, swatches) },
    { label: "Skiny", node: h("div", null, skinBox) },
  ];
  const body = h("div", { class: "dress-body" }, ...sections.map((x) => x.node));
  const sectionBtns = sections.map((x, i) => h("button", { class: "seg-btn", onClick: () => showSection(i) }, x.label));
  const showSection = (i: number) => {
    sections.forEach((x, k) => {
      x.node.hidden = k !== i;
      sectionBtns[k].classList.toggle("active", k === i);
    });
    // kolory mogły się zmienić w drugiej zakładce
    renderColors();
    renderHairColors();
    body.scrollTop = 0;
    setCollapsed(false);
  };
  const collapseBtn = h("button", { class: "dress-collapse", onClick: () => setCollapsed(!panel.classList.contains("collapsed")) });
  const panel = h("div", { class: "dress-panel" }, h("div", { class: "dress-head" }, h("div", { class: "seg" }, ...sectionBtns), collapseBtn), body);
  const setCollapsed = (on: boolean) => {
    panel.classList.toggle("collapsed", on);
    collapseBtn.replaceChildren(icon(on ? "chevronUp" : "chevronDown", 18));
    collapseBtn.title = on ? "Pokaż panel" : "Schowaj panel";
    layout();
  };
  const hint = h("div", { class: "dress-hint" }, "Przeciągnij, aby obrócić");
  const stage = h("div", { class: "dress" }, canvas, hint, panel);

  // ---------- kadr: postać ma być na środku miejsca, którego nie zasłania panel ----------
  let zoom = 1;
  const layout = () => {
    const w = stage.clientWidth;
    const ht = stage.clientHeight;
    if (!w || !ht) return;
    const sheet = w < 760 && ht > w * 0.9;
    stage.classList.toggle("sheet", sheet);
    const coveredX = sheet ? 0 : (w - panel.offsetLeft) / w;
    const coveredY = sheet ? (ht - panel.offsetTop) / ht : 0;
    const tan = 2 * Math.tan(cam.fov / 2);
    // tyle jednostek świata musi się zmieścić w wolnej części ekranu
    const radius = Math.max(8.6 / (1 - coveredY), 6 / ((1 - coveredX) * (w / ht))) / tan;
    cam.radius = radius * zoom;
    const worldH = cam.radius * tan;
    cam.targetScreenOffset = new Vector2((-coveredX / 2) * worldH * (w / ht), (coveredY / 2) * worldH);
    hint.style.right = sheet ? "0" : coveredX * 100 + "%";
    hint.style.bottom = coveredY * 100 + "%";
    engine.resize();
  };

  // ---------- obracanie (mysz / palec) i przybliżanie (kółko / szczypanie) ----------
  const pointers = new Map<number, { x: number; y: number }>();
  const setZoom = (z: number) => {
    zoom = Math.min(1.25, Math.max(0.6, z));
    layout();
  };
  const spread = () => {
    const [p, q] = [...pointers.values()];
    return Math.hypot(p.x - q.x, p.y - q.y);
  };
  canvas.addEventListener("pointerdown", (ev) => {
    pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    canvas.setPointerCapture(ev.pointerId);
  });
  canvas.addEventListener("pointermove", (ev) => {
    const p = pointers.get(ev.pointerId);
    if (!p) return;
    const before = pointers.size === 2 ? spread() : 0;
    const dx = ev.clientX - p.x;
    const dy = ev.clientY - p.y;
    p.x = ev.clientX;
    p.y = ev.clientY;
    if (pointers.size === 1) {
      model.root.rotation.y -= dx * 0.012;
      cam.beta = Math.min(1.52, Math.max(1.2, cam.beta - dy * 0.004));
      hint.classList.add("gone");
    } else if (before) {
      const after = spread();
      if (after) setZoom((zoom * before) / after);
    }
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) canvas.addEventListener(type, (ev) => pointers.delete(ev.pointerId));
  canvas.addEventListener(
    "wheel",
    (ev) => {
      ev.preventDefault();
      setZoom(zoom * (ev.deltaY > 0 ? 1.08 : 0.93));
    },
    { passive: false },
  );

  el.append(stage);
  showSection(0);
  const observer = new ResizeObserver(layout);
  observer.observe(stage);
  return () => {
    clearTimeout(saveTimer);
    observer.disconnect();
    scene.dispose();
    dispose();
  };
}
