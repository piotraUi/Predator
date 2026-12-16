// Edytor awatara z podglądem 3D - osobny moduł, żeby menu nie musiało wczytywać Babylona.
import { ApexAvatar } from "../apex/avatar.ts";
import type { V3 } from "../apex/math.ts";
import { apexStage, orbitEye } from "../apex/stage.ts";
import { HAIR_COLORS, ITEM_TYPES, RARITY_LABELS, WEAR_TYPES, type CatalogItem, type ItemType, type WearType } from "../../../shared/catalog.ts";
import type { Anim, Emote } from "../../../shared/types.ts";
import { drawLeg, drawShirtFront } from "../engine/clothes.ts";
import { headshot } from "./headshot.ts";
import { bodyShot3d } from "./headshot3d.ts";
import type { Avatar } from "../../../shared/types.ts";
import { api, type SavedSkin } from "../api.ts";
import { session } from "../state.ts";
import { ask, askText, h, toast } from "./dom.ts";
import { icon } from "./icons.ts";
import { createClothingRoom, MOODS, PODIUM_Y } from "./clothingRoom.ts";
import { drawFace } from "../engine/face.ts";
import { demoTalkLevel, FaceAnimator, voiceLevel, type FaceExpr } from "../engine/faceAnim.ts";
import "./clothingRoom.css";
import { rememberUgcItems, templateThumb } from "../engine/ugcCloth.ts";
import { openClothCreator } from "./clothCreator.ts";
import { openAccessoryCreator } from "./accessoryCreator.ts";
import { openAnimPublisher } from "./animPublisher.ts";
import { BODIES, bodyOf } from "../../../shared/rig.ts";
import { getServerUrl } from "../api.ts";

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
  // kamera: odległość i przesunięcie kadru ustawia layout()
  const FOV = 0.8;
  const cam = { beta: 1.42, radius: 15, shiftX: 0, shiftY: 0 };
  let model: ApexAvatar | null = null;
  /** obrót postaci (przeciąganie) i bieżąca emotka */
  let turn = 0;
  let anim: Anim = "idle";
  // podgląd emotki przez kilka sekund
  let previewUntil = 0;
  const previewEmote = (e: string) => {
    anim = e as Emote;
    previewUntil = performance.now() + 3500;
  };
  // podgląd mówienia twarzy animowanej: udawana mowa albo prawdziwy mikrofon
  let fakeTalk = false;
  let mic: { stop: () => void; level: () => number } | null = null;
  let talkT = 0;
  let view3d: ReturnType<typeof apexStage> | null = null;
  /** samoczynne obracanie postaci na podium i obrót docelowy (przyciski obrotu kręcą płynnie) */
  let spin = false;
  let turnGoal: number | null = null;
  /** nastrój oświetlenia przymierzalni (zapamiętany w przeglądarce) */
  let moodIndex = Math.max(0, Math.min(MOODS.length - 1, Number(localStorage.getItem("dress-mood")) || 0));
  let room: ReturnType<typeof createClothingRoom> | null = null;
  try {
    view3d = apexStage(canvas, (r) => {
      room = createClothingRoom(r);
      room.setMood(moodIndex);
      const scene = room;
      const body = (model = new ApexAvatar(r, avatar));
      body.y = PODIUM_Y;
      return (dt) => {
        if (previewUntil && performance.now() > previewUntil) {
          previewUntil = 0;
          anim = "idle";
        }
        talkT += dt;
        if (spin) turn += dt * 0.7;
        else if (turnGoal !== null) {
          const d = turnGoal - turn;
          turn += d * Math.min(1, dt * 8);
          if (Math.abs(d) < 0.002) turnGoal = null;
        }
        body.anim = anim;
        body.ry = turn;
        body.talk = mic ? mic.level() : fakeTalk ? demoTalkLevel(talkT) : 0;
        body.update(dt);
        // kadr przesunięty w bok i w dół, żeby postać nie chowała się pod panelem
        const target: V3 = [-cam.shiftX, 2.9 + PODIUM_Y - cam.shiftY, 0];
        const eye = orbitEye({ alpha: -Math.PI / 2, beta: cam.beta, radius: cam.radius, target });
        scene.mirror(eye, () => body.draw());
        scene.draw();
        body.draw();
        return { eye, target, fov: FOV, near: 0.5, far: 120 };
      };
    });
  } catch (e) {
    console.warn("podgląd awatara: brak WebGL2", e);
    toast("Podgląd 3D wymaga WebGL2 - tej przeglądarce go brakuje", "error");
  }

  // historia zmian do przycisku "Cofnij" (zapamiętujemy wygląd sprzed zmiany)
  const history: Avatar[] = [];
  let lastMark = 0;
  /** zapamiętuje wygląd przed zmianą; szybkie zmiany pod rząd (suwak koloru) to jeden krok */
  const mark = () => {
    const now = performance.now();
    if (now - lastMark > 700) {
      history.push({ ...avatar });
      if (history.length > 40) history.shift();
    }
    lastMark = now;
    updateUndo();
  };
  let updateUndo = () => {};
  let renderWorn = () => {};
  const save = () => {
    model?.setLook(avatar);
    renderWorn();
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(async () => {
      // podglądy typów ciała w nowych kolorach / ubraniach
      renderBodies();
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
        mark();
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
          mark();
          avatar[partSel] = (e.target as HTMLInputElement).value;
          save();
        },
      }),
    );
  };
  renderColors();
  // typ ciała (shared/rig.ts): kształt i proporcje postaci; każdy jest darmowy. Każdy przycisk ma podgląd
  // całej postaci w tym ciele (render 3D w kolorach i ubraniach gracza; odświeżany po zapisaniu wyglądu)
  const bodyRow = h("div", { class: "dress-skin" });
  const bodyShots = new Map<string, string>();
  const shotKey = (id: string) => [id, avatar.head, avatar.torso, avatar.arms, avatar.legs, avatar.shirt, avatar.pants, avatar.hat, avatar.hair, avatar.hairColor, avatar.face, avatar.back].join("|");
  const bodyShot = (id: string) => {
    const key = shotKey(id);
    let url = bodyShots.get(key);
    if (url === undefined) {
      url = bodyShot3d({ ...avatar, body: id }) ?? "";
      if (bodyShots.size > 60) bodyShots.clear();
      bodyShots.set(key, url);
    }
    return url;
  };
  const renderBodies = () =>
    bodyRow.replaceChildren(
      h("span", { class: "muted small" }, "Typ ciała (wszystkie za darmo):"),
      h(
        "div",
        { class: "body-picks", role: "radiogroup", "aria-label": "Typ ciała" },
        ...BODIES.map((b) => {
          const on = bodyOf(avatar) === b;
          const url = bodyShot(b.id);
          return h(
            "button",
            {
              class: "body-pick" + (on ? " active" : ""),
              role: "radio",
              "aria-checked": String(on),
              title: b.desc ?? b.name,
              "data-body": b.id,
              onClick: () => {
                if (bodyOf(avatar) === b) return;
                mark();
                // "classic" też wysyłamy (serwer go nie zapisuje) - inaczej serwer zostawiłby poprzedni typ
                avatar.body = b.id;
                save();
                renderBodies();
              },
            },
            url ? h("img", { src: url, alt: "", draggable: false }) : h("span", { class: "body-pick-icon" }, b.icon),
            h("span", { class: "body-pick-name" }, b.name),
          );
        }),
      ),
    );
  renderBodies();
  // szybki odcień skóry: głowa i ręce naraz
  const SKIN = ["#f8d9b4", "#f1c27d", "#d6a47a", "#a0694b", "#6b4430", "#f5cd30"];
  const skinRow = h(
    "div",
    { class: "dress-skin" },
    h("span", { class: "muted small" }, "Odcień skóry (głowa i ręce):"),
    h(
      "div",
      { class: "swatches" },
      ...SKIN.map((c) =>
        h("button", {
          class: "swatch",
          style: `background:${c}`,
          title: c,
          "aria-label": "Odcień skóry " + c,
          onClick: () => {
            mark();
            avatar.head = avatar.arms = c;
            save();
            renderColors();
          },
        }),
      ),
    ),
  );

  const shop = h("div", { class: "shop" });
  /** zakładka sklepu: typ przedmiotu albo twarze animowane (też typ "face", ale osobno) */
  type Tab = ItemType | "animface";
  let tab: Tab = "hair";
  const TABS: { type: Tab; label: string }[] = ITEM_TYPES.flatMap((t) => (t.type === "face" ? [t, { type: "animface" as const, label: "Twarze animowane" }] : [t]));

  // ---------- twarze animowane: żywe miniaturki (rysowane tylko, gdy klatka się zmienia) ----------
  interface LiveThumb { canvas: HTMLCanvasElement; id: string; anim: FaceAnimator; offset: number }
  let live: LiveThumb[] = [];
  let liveRaf = 0;
  let liveLast = 0;
  let liveT = 0;
  const faceBuf = Object.assign(document.createElement("canvas"), { width: 128, height: 128 });
  const DEMO_EXPR: [FaceExpr, string][] = [["happy", "cheer"], ["wink", "wave"], ["wow", "flip"], ["zombie", "zombie"], ["calm", "bow"]];
  /** co pokazuje miniaturka w chwili `t`: spokój i mruganie, potem mówienie, potem jedna z min */
  const demoAt = (t: number) => {
    const cycle = 7.5;
    const n = Math.floor(t / cycle);
    const p = t - n * cycle;
    if (p < 2.6) return { anim: "idle", talk: 0 };
    if (p < 5.4) return { anim: "idle", talk: demoTalkLevel(p) };
    return { anim: DEMO_EXPR[n % DEMO_EXPR.length][1], talk: 0 };
  };
  const paintThumb = (th: LiveThumb) => {
    const g = th.canvas.getContext("2d")!;
    const W = th.canvas.width;
    g.clearRect(0, 0, W, W);
    // głowa w kolorze skóry gracza, z lekkim cieniem jak klocek
    const head = avatar.head;
    g.fillStyle = "rgba(0,0,0,.18)";
    g.beginPath();
    g.roundRect(W * 0.1, W * 0.12, W * 0.8, W * 0.8, W * 0.16);
    g.fill();
    g.fillStyle = head;
    g.beginPath();
    g.roundRect(W * 0.1, W * 0.08, W * 0.8, W * 0.8, W * 0.16);
    g.fill();
    drawFace(faceBuf.getContext("2d")!, th.id, th.anim.state);
    g.drawImage(faceBuf, W * 0.12, W * 0.1, W * 0.76, W * 0.76);
  };
  const liveLoop = (now: number) => {
    liveRaf = 0;
    if (!live.length || !shop.isConnected) return;
    const dt = liveLast ? Math.min(0.1, (now - liveLast) / 1000) : 0;
    liveLast = now;
    liveT += dt;
    for (const th of live) {
      const d = demoAt(liveT + th.offset);
      if (th.anim.update(dt, d.anim, d.talk)) paintThumb(th);
    }
    liveRaf = requestAnimationFrame(liveLoop);
  };
  const animThumb = (item: CatalogItem): Node => {
    const c = h("canvas", { class: "item-thumb item-thumb-anim", width: 144, height: 144, "aria-hidden": "true" });
    const th: LiveThumb = { canvas: c, id: item.id, anim: new FaceAnimator({}, live.length * 7919 + 13), offset: live.length * 1.7 };
    live.push(th);
    paintThumb(th);
    if (!liveRaf) {
      liveLast = 0;
      liveRaf = requestAnimationFrame(liveLoop);
    }
    return c;
  };

  // przyciski podglądu na postaci (zakładka twarzy animowanych)
  const stopMic = () => {
    mic?.stop();
    mic = null;
  };
  const startMic = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      const ctx = new AudioContext();
      const an = ctx.createAnalyser();
      an.fftSize = 256;
      ctx.createMediaStreamSource(stream).connect(an);
      const buf = new Uint8Array(an.fftSize);
      mic = {
        level: () => (an.getByteTimeDomainData(buf), voiceLevel(buf)),
        stop: () => {
          stream.getTracks().forEach((t) => t.stop());
          void ctx.close().catch(() => {});
        },
      };
      fakeTalk = false;
    } catch {
      toast("Brak dostępu do mikrofonu - zezwól na mikrofon w ustawieniach.", "error");
    }
  };
  const facePreview = () => {
    const box = h("div", { class: "face-lab" });
    const render = () => {
      const animated = catalogCache?.find((i) => i.id === avatar.face)?.animated;
      box.replaceChildren(
        h("div", { class: "face-lab-head" }, h("b", null, "Podgląd na postaci"), animated ? "" : h("span", { class: "muted small" }, "Załóż twarz animowaną, żeby zobaczyć ją na postaci")),
        h(
          "div",
          { class: "face-lab-row" },
          h("button", { class: "btn small" + (fakeTalk ? " primary" : ""), "aria-pressed": String(fakeTalk), onClick: () => ((fakeTalk = !fakeTalk), fakeTalk && stopMic(), (talkT = 0), render()) }, icon("sound", 14), "Mów"),
          typeof navigator.mediaDevices?.getUserMedia === "function"
            ? h(
                "button",
                {
                  class: "btn small" + (mic ? " primary" : ""),
                  "aria-pressed": String(!!mic),
                  title: "Mów do mikrofonu - usta postaci ruszają się tak jak na czacie głosowym",
                  onClick: async () => {
                    if (mic) stopMic();
                    else await startMic();
                    render();
                  },
                },
                icon(mic ? "micOff" : "mic", 14),
                mic ? "Wyłącz mikrofon" : "Mikrofon",
              )
            : "",
        ),
        h(
          "div",
          { class: "face-lab-row" },
          ...([["Radość", "cheer"], ["Taniec", "dance"], ["Machanie", "wave"], ["Zdziwienie", "flip"], ["Ukłon", "bow"], ["Zombie", "zombie"]] as const).map(([label, e]) =>
            h("button", { class: "btn small", onClick: () => previewEmote(e) }, label),
          ),
        ),
        h("p", { class: "muted small face-lab-info" }, "Twarz sama mruga i rozgląda się. W grze usta ruszają się, gdy mówisz na czacie głosowym, a emotki zmieniają minę."),
      );
    };
    render();
    return box;
  };
  let showOwned = false;
  let query = "";
  const tabs = h("div", { class: "dress-cats", role: "tablist", "aria-label": "Kategorie" });
  const grid = h("div", { class: "items" });
  const worn = h("div", { class: "dress-worn" });
  const search = h("input", {
    type: "search",
    class: "dress-search",
    placeholder: "Szukaj w tej kategorii...",
    "aria-label": "Szukaj przedmiotu",
    onInput: (e: Event) => {
      query = (e.target as HTMLInputElement).value.trim().toLowerCase();
      if (catalogCache) renderGrid(catalogCache);
    },
  }) as HTMLInputElement;
  const ownedToggle = h(
    "label",
    { class: "shop-owned" },
    h("input", { type: "checkbox", checked: showOwned, onChange: (e: Event) => ((showOwned = (e.target as HTMLInputElement).checked), catalogCache && renderGrid(catalogCache)) }),
    "Tylko moje",
  );
  // własne koszulki i spodnie (szablon 585x559 albo własne ubranie z Robloxa)
  const createBtn = h(
    "button",
    {
      class: "btn small",
      title: "Zrób własną koszulkę albo spodnie z szablonu i opublikuj na swoim koncie",
      onClick: () => openClothCreator({ start: "file" }),
    },
    icon("brush", 14),
    "Stwórz ubranie",
  );
  // własne czapki, włosy, plecy (klocki / Blender) i animacje / tańce
  const accBtn = h("button", { class: "btn small", title: "Zrób własną czapkę, włosy albo rzecz na plecy z klocków lub z Blendera", onClick: () => openAccessoryCreator({ kind: tab === "hair" || tab === "back" ? tab : "hat" }) }, icon("brush", 14), "Stwórz akcesorium");
  const animBtn = h("button", { class: "btn small", title: "Zrób własną animację albo taniec i sprzedawaj w sklepie", onClick: () => openAnimPublisher() }, icon("brush", 14), "Stwórz taniec");
  const tools = h("div", { class: "dress-tools" }, search, ownedToggle);
  const thumb = (item: CatalogItem): Node => {
    if (item.animated) return animThumb(item);
    // przedmiot gracza z miniaturką z serwera (czapka, włosy, plecy)
    if (item.thumb) return h("img", { class: "item-thumb", alt: "", loading: "lazy", src: getServerUrl() + item.thumb });
    if (item.creator && item.type === "emote") return h("span", { class: "item-thumb", style: "font-size:30px;display:grid;place-items:center" }, item.icon);
    if (item.type === "hair" || item.type === "hat" || item.type === "face" || item.type === "neck")
      return h("img", { class: "item-thumb", alt: "", src: headshot({ ...user.avatar, ...avatar, shirt: "none", [item.type]: item.id } as Avatar) });
    if (item.cloth?.template !== undefined && (item.type === "shirt" || item.type === "pants")) {
      // ubranie gracza: miniaturka z szablonu
      const c = templateThumb(item.cloth.template, item.type, 64);
      c.className = "item-thumb";
      return c;
    }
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
  const owns = (i: CatalogItem) => session.user!.inventory.includes(i.id) || (i.price === 0 && !i.offsale);
  const tabInfo = (t: Tab) => (t === "animface" ? { label: "Twarze animowane", icon: "✨" } : (ITEM_TYPES.find((x) => x.type === t) ?? { label: t, icon: "?" }));
  /** pasek "Na sobie": co jest założone; klik = przejście do kategorii, krzyżyk = zdjęcie */
  renderWorn = () => {
    const chips = WEAR_TYPES.filter((slot) => avatar[slot] && avatar[slot] !== "none").map((slot) => {
      const item = catalogCache?.find((i) => i.id === avatar[slot]);
      const info = tabInfo(item?.animated ? "animface" : slot);
      return h(
        "span",
        { class: "dress-chip" },
        h(
          "button",
          {
            class: "dress-chip-main",
            title: "Pokaż kategorię: " + info.label,
            onClick: () => {
              tab = item?.animated ? "animface" : slot;
              if (catalogCache) renderShop(catalogCache);
            },
          },
          h("span", { "aria-hidden": "true" }, info.icon),
          item?.name ?? info.label,
        ),
        slot === "face"
          ? null
          : h(
              "button",
              {
                class: "dress-chip-x",
                title: "Zdejmij",
                "aria-label": "Zdejmij " + (item?.name ?? info.label),
                onClick: () => {
                  mark();
                  avatar[slot] = "none";
                  save();
                  if (catalogCache) renderGrid(catalogCache);
                },
              },
              icon("close", 12),
            ),
      );
    });
    worn.replaceChildren(h("span", { class: "dress-worn-label" }, "Na sobie"), ...(chips.length ? chips : [h("span", { class: "muted small" }, "nic - wybierz coś z katalogu")]));
  };
  /** tylko siatka przedmiotów (wyszukiwanie nie przebudowuje reszty panelu) */
  const renderGrid = (catalog: CatalogItem[]) => {
    const u = session.user!;
    live = [];
    const list = catalog
      .filter((i) => (tab === "animface" ? i.type === "face" && i.animated : i.type === tab && !i.animated) && i.id !== "none")
      .filter((i) => (showOwned ? owns(i) : !i.offsale || owns(i)))
      .filter((i) => !query || i.name.toLowerCase().includes(query))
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
            mark();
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
        item.creator ? h("div", { class: "item-rarity" }, "od " + item.creator) : null,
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
      tab !== "face" && tab !== "emote" && tab !== "animface" && !query
        ? h(
            "button",
            { class: "item " + (avatar[slot] === "none" ? "worn" : ""), onClick: () => (avatar[slot] !== "none" && mark(), (avatar[slot] = "none"), save(), renderGrid(catalog)) },
            h("span", { class: "item-thumb emoji" }, icon("ban", 30)),
            h("div", { class: "item-name" }, "Brak"),
            h("div", { class: "item-price" }, avatar[slot] === "none" ? icon("check", 14) : "Zdejmij"),
          )
        : "";
    grid.replaceChildren(
      none,
      ...list.map(card),
      ...(list.length ? [] : [h("div", { class: "dress-empty muted" }, query ? `Nic nie pasuje do „${query}”.` : showOwned ? "Nie masz jeszcze nic w tej kategorii." : "Pusto.")]),
    );
  };
  const renderShop = (catalog: CatalogItem[]) => {
    catalogCache = catalog;
    rememberUgcItems(catalog);
    tabs.replaceChildren(
      ...TABS.map((t) => {
        const info = tabInfo(t.type);
        const count = catalog.filter((i) => (t.type === "animface" ? i.type === "face" && i.animated : i.type === t.type && !i.animated) && i.id !== "none" && owns(i)).length;
        return h(
          "button",
          {
            class: "dress-cat" + (t.type === tab ? " active" : ""),
            role: "tab",
            "aria-selected": String(t.type === tab),
            onClick: () => {
              if (tab !== t.type) (search.value = ""), (query = "");
              tab = t.type;
              renderShop(catalog);
              body.scrollTop = 0;
            },
          },
          h("span", { class: "dress-cat-ic", "aria-hidden": "true" }, info.icon),
          h("span", { class: "dress-cat-label" }, t.label),
          count ? h("span", { class: "dress-cat-count", title: "Masz " + count }, String(count)) : null,
        );
      }),
    );
    search.placeholder = `Szukaj: ${tabInfo(tab).label.toLowerCase()}...`;
    renderWorn();
    renderGrid(catalog);
    if (tab === "shirt" || tab === "pants") tools.append(createBtn);
    else createBtn.remove();
    if (tab === "hat" || tab === "hair" || tab === "back") tools.append(accBtn);
    else accBtn.remove();
    if (tab === "emote") tools.append(animBtn);
    else animBtn.remove();
    shop.replaceChildren(worn, tabs, tools, tab === "hair" ? hairColors : "", tab === "animface" ? facePreview() : "", grid);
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
              const name = await askText("Zapisz skin", "Nazwa skina:", `Skin ${list.length + 1}`);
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
                          mark();
                          Object.assign(avatar, r.user.avatar);
                          renderWorn();
                          model?.setLook(avatar);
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
    { label: "Kolory", node: h("div", null, partBtns, swatches, skinRow, bodyRow) },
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

  // ---------- pasek nad sceną: obrót, przybliżenie, światło, pozy, losowanie i cofanie ----------
  const toolBtn = (ic: Parameters<typeof icon>[0], label: string, onClick: () => void, extra = "") =>
    h("button", { class: "dress-tool " + extra, title: label, "aria-label": label, onClick }, icon(ic, 18));
  const rotateBy = (a: number) => {
    spin = false;
    spinBtn.classList.remove("on");
    turnGoal = (turnGoal ?? turn) + a;
    hint.classList.add("gone");
  };
  const spinBtn = toolBtn("repeat", "Obracaj postać", () => {
    spin = !spin;
    turnGoal = null;
    spinBtn.classList.toggle("on", spin);
    spinBtn.setAttribute("aria-pressed", String(spin));
  });
  const moodLabel = h("span", { class: "dress-tool-text" }, MOODS[moodIndex].name);
  const moodBtn = h(
    "button",
    {
      class: "dress-tool wide",
      title: "Zmień oświetlenie",
      "aria-label": "Zmień oświetlenie",
      onClick: () => {
        moodIndex = (moodIndex + 1) % MOODS.length;
        room?.setMood(moodIndex);
        localStorage.setItem("dress-mood", String(moodIndex));
        moodLabel.textContent = MOODS[moodIndex].name;
      },
    },
    icon("bulb", 18),
    moodLabel,
  );
  const POSES: [string, Emote | "idle"][] = [["Stój", "idle"], ["Machanie", "wave"], ["Taniec", "dance"], ["Radość", "cheer"], ["Ukłon", "bow"]];
  let poseIndex = 0;
  const poseBtn = toolBtn("person", "Następna poza", () => {
    poseIndex = (poseIndex + 1) % POSES.length;
    const [, a] = POSES[poseIndex];
    if (a === "idle") (anim = "idle"), (previewUntil = 0);
    else previewEmote(a);
    poseBtn.title = `Poza: ${POSES[poseIndex][0]} (kliknij, żeby zmienić)`;
  });
  const randomOutfit = () => {
    if (!catalogCache) return;
    mark();
    const pick = (slot: WearType, chanceNone: number) => {
      const mine = catalogCache!.filter((i) => i.type === slot && i.id !== "none" && !i.animated && owns(i));
      avatar[slot] = !mine.length || Math.random() < chanceNone ? "none" : mine[Math.floor(Math.random() * mine.length)].id;
    };
    pick("hair", 0.1);
    pick("shirt", 0.05);
    pick("pants", 0.05);
    pick("hat", 0.6);
    pick("back", 0.7);
    pick("neck", 0.6);
    avatar.hairColor = HAIR_COLORS[Math.floor(Math.random() * HAIR_COLORS.length)];
    save();
    renderShop(catalogCache);
    renderColors();
  };
  const undoBtn = toolBtn("undo", "Cofnij zmianę", () => {
    const prev = history.pop();
    if (!prev) return;
    lastMark = 0;
    Object.assign(avatar, prev);
    save();
    if (catalogCache) renderShop(catalogCache);
    renderColors();
    updateUndo();
  });
  updateUndo = () => {
    (undoBtn as HTMLButtonElement).disabled = !history.length;
  };
  updateUndo();
  const toolbar = h(
    "div",
    { class: "dress-toolbar", role: "toolbar", "aria-label": "Podgląd postaci" },
    toolBtn("rotate", "Obróć w lewo", () => rotateBy(-Math.PI / 4), "flip"),
    toolBtn("rotate", "Obróć w prawo", () => rotateBy(Math.PI / 4)),
    spinBtn,
    toolBtn("front", "Przodem", () => rotateBy(Math.round(turn / (Math.PI * 2)) * Math.PI * 2 - (turnGoal ?? turn))),
    toolBtn("minus", "Oddal", () => setZoom(zoom * 1.12)),
    toolBtn("plus", "Przybliż", () => setZoom(zoom * 0.89)),
    poseBtn,
    toolBtn("dice", "Losuj strój z moich rzeczy", randomOutfit),
    undoBtn,
    moodBtn,
  );
  const stage = h("div", { class: "dress" }, canvas, hint, toolbar, panel);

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
    const tan = 2 * Math.tan(FOV / 2);
    // tyle jednostek świata musi się zmieścić w wolnej części ekranu
    const radius = Math.max(8.6 / (1 - coveredY), 6 / ((1 - coveredX) * (w / ht))) / tan;
    cam.radius = radius * zoom;
    const worldH = cam.radius * tan;
    cam.shiftX = (-coveredX / 2) * worldH * (w / ht);
    cam.shiftY = (coveredY / 2) * worldH;
    hint.style.right = sheet ? "0" : coveredX * 100 + "%";
    hint.style.bottom = coveredY * 100 + "%";
    // pasek narzędzi na górze wolnej części ekranu (na telefonie nad szufladą)
    toolbar.style.right = sheet ? "8px" : `calc(${coveredX * 100}% + 8px)`;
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
      if (dx) (spin = false), (turnGoal = null), spinBtn.classList.remove("on");
      turn -= dx * 0.012;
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

  // klawiatura: strzałki obracają, +/- przybliża (gdy nie piszemy w polu)
  const onKey = (ev: KeyboardEvent) => {
    if (!stage.isConnected || ev.ctrlKey || ev.altKey || ev.metaKey) return;
    const t = ev.target as HTMLElement | null;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
    if (ev.key === "ArrowLeft") rotateBy(-Math.PI / 8);
    else if (ev.key === "ArrowRight") rotateBy(Math.PI / 8);
    else if (ev.key === "+" || ev.key === "=") setZoom(zoom * 0.89);
    else if (ev.key === "-") setZoom(zoom * 1.12);
    else return;
    ev.preventDefault();
  };
  window.addEventListener("keydown", onKey);

  el.append(stage);
  showSection(0);
  const observer = new ResizeObserver(layout);
  observer.observe(stage);
  return () => {
    window.removeEventListener("keydown", onKey);
    clearTimeout(saveTimer);
    stopMic();
    cancelAnimationFrame(liveRaf);
    live = [];
    observer.disconnect();
    model?.dispose();
    view3d?.dispose();
  };
}
