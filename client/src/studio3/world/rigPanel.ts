// Panel „Postacie” (Rig Builder): wybór ciała i wyglądu, wstawienie rigu w środku widoku albo przeciągnięciem na widok,
// szybkie ustawienia zaznaczonego rigu (NPC / manekin / ragdoll, zdrowie, szybkość).
import { BODIES } from "../../../../shared/rig.ts";
import { DEFAULT_AVATAR } from "../../../../shared/catalog.ts";
import { humanoidOf, lookOfAvatar, lookOfTemplate, type RigBehavior, type RigLook, type RigSpec } from "../../../../shared/inst/rig.ts";
import { RIG_BEHAVIORS } from "../../../../shared/inst/classes/rig.ts";
import { enableDrag, ghostLabel } from "../panels/dragKit.ts";
import type { PanelHost, PanelInstance } from "../registry.ts";
import type { Avatar } from "../../../../shared/types.ts";
import { api, getToken } from "../../api.ts";
import { session } from "../../state.ts";
import { h } from "./dom.ts";
import { insertRig, selectedRigs } from "./rigActions.ts";
import { lookForm, rigCss } from "./rigUi.ts";

const BEHAVIOR_LABEL: Record<RigBehavior, string> = {
  dummy: "Manekin (stoi, można go bić)",
  idle: "Stoi z animacją",
  walk: "Spaceruje wokół miejsca",
  patrol: "Patroluje po punktach",
  ragdoll: "Bezwładna lalka (ragdoll)",
};

export function createRigPanel(host: PanelHost): PanelInstance {
  const ctx = host.ctx;
  const off = rigCss();
  const root = h("div", { class: "rg" });
  host.el.append(root);

  // ustawienia nowej postaci (zostają między wstawieniami)
  const look: RigLook = { ...DEFAULT_AVATAR, body: "classic", hair: DEFAULT_AVATAR.hair, acc: DEFAULT_AVATAR.acc } as RigLook;
  let name = "";
  let behavior: RigBehavior = "dummy";
  let health = 100;
  let walkSpeed = 8;
  let scale = 1;
  let templateId = ""; // "" = nowa z wyglądu poniżej
  let showLook = false;

  // ---------- import graczy Predatora ----------
  interface Person { id: number; username: string; avatar: Avatar }
  const people = new Map<string, Person>();
  let query = "";
  let found: Person[] = [];
  let friendList: Person[] | null = null;
  let playersMsg = "";
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  let searchSeq = 0;
  const playersBox = h("div", { class: "box" });
  const personTile = (p: Person) => {
    const key = "p:" + p.id;
    people.set(key, p);
    const a = lookOfAvatar(p.avatar as never);
    const fig = h("div", { style: "display:flex;flex-direction:column;align-items:center;gap:1px", title: "Podgląd wyglądu" },
      h("div", { style: `width:12px;height:12px;background:${a.head}` }),
      h("div", { style: "display:flex;gap:1px" }, h("div", { style: `width:5px;height:14px;background:${a.arms}` }), h("div", { style: `width:12px;height:14px;background:${a.torso}` }), h("div", { style: `width:5px;height:14px;background:${a.arms}` })),
      h("div", { style: `width:12px;height:12px;background:${a.legs}` }));
    return h("div", { class: "tile", "data-kind": "player", "data-key": key, title: "Przeciągnij na widok albo kliknij Importuj" },
      fig, h("span", {}, p.username), h("button", { class: "import", style: "min-height:30px;padding:2px 8px" }, "Importuj"));
  };
  const renderPlayers = () => {
    playersBox.replaceChildren(h("h4", {}, "Osoby z Predatora"));
    if (!getToken()) {
      playersBox.append(h("div", { class: "hint" }, "Import osób z Predatora wymaga zalogowania (ten Edytor działa bez serwera)."));
      return;
    }
    const input = h("input", { type: "text", placeholder: "Szukaj gracza po nazwie…", value: query, maxlength: 30, style: "width:100%;height:28px;min-height:0;box-sizing:border-box", onInput: (e) => {
      query = (e.target as HTMLInputElement).value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => void doSearch(), 300);
    } });
    playersBox.append(input);
    const grid = (title: string, list: Person[]) => list.length ? [h("div", { class: "hint" }, title), h("div", { class: "grid" }, ...list.map(personTile))] : [];
    const me = session.user ? [{ id: session.user.id, username: session.user.username, avatar: session.user.avatar }] : [];
    playersBox.append(
      ...(query.trim() ? [...grid("Wyniki", found), ...(found.length ? [] : [h("div", { class: "hint" }, playersMsg || "Brak wyników")])] : []),
      ...grid("Ja", me),
      ...grid("Znajomi", friendList ?? []),
      ...(playersMsg && !query.trim() ? [h("div", { class: "hint" }, playersMsg)] : []),
    );
  };
  async function doSearch() {
    const seq = ++searchSeq;
    const q = query.trim();
    if (!q) { found = []; playersMsg = ""; return renderPlayers(); }
    try {
      const r = await api.searchAvatars(q);
      if (seq !== searchSeq) return;
      found = r;
      playersMsg = "";
    } catch (e) {
      if (seq !== searchSeq) return;
      found = [];
      playersMsg = (e as Error).message || "Nie udało się wyszukać";
    }
    const caret = (playersBox.querySelector("input") as HTMLInputElement | null)?.selectionStart;
    renderPlayers();
    const inp = playersBox.querySelector("input");
    if (inp) { inp.focus(); if (caret != null) inp.setSelectionRange(caret, caret); }
  }
  const loadFriends = async () => {
    if (!getToken() || friendList) return;
    try {
      friendList = (await api.friends()).filter((f) => f.status === "accepted").map((f) => ({ id: f.id, username: f.username, avatar: f.avatar }));
    } catch {
      friendList = [];
    }
    renderPlayers();
  };

  const spec = (): RigSpec => ({ name: name || (templateId ? ctx.tree.get(templateId)?.name : BODIES.find((b) => b.id === look.body)?.name) || "Postać", ...(templateId ? { character: templateId } : { look, scale }), behavior, health, walkSpeed });

  const render = () => {
    root.replaceChildren();
    const templates = ctx.tree.ofClass("CharacterTemplate");
    if (templateId && !ctx.tree.get(templateId)) templateId = "";

    // ---- galeria: przeciągnij na widok albo kliknij ----
    const tiles = h("div", { class: "grid" });
    for (const b of BODIES) tiles.append(h("div", { class: "tile" + (!templateId && look.body === b.id ? " sel" : ""), "data-kind": "body", "data-key": b.id, title: b.desc ?? "" }, h("span", { class: "ic" }, b.icon), h("span", {}, b.name)));
    for (const t of templates) tiles.append(h("div", { class: "tile" + (templateId === t.id ? " sel" : ""), "data-kind": "template", "data-key": t.id, title: "Gotowa postać" }, h("span", { class: "ic" }, "🧑"), h("span", {}, t.name)));
    root.append(
      h("h4", {}, "Postacie - kliknij, żeby wybrać; przeciągnij na widok, żeby postawić"),
      tiles,
    );
    renderPlayers();
    root.append(playersBox);

    // ---- ustawienia wstawianej postaci ----
    const nameIn = h("input", { type: "text", value: name, placeholder: "Nazwa (puste = z ciała)", maxlength: 30, onInput: (e) => (name = (e.target as HTMLInputElement).value) });
    const beh = h("select", { onChange: (e) => (behavior = (e.target as HTMLSelectElement).value as RigBehavior) }, ...RIG_BEHAVIORS.map((b) => h("option", { value: b }, BEHAVIOR_LABEL[b])));
    beh.value = behavior;
    const num = (label: string, v: number, min: number, max: number, step: number, set: (n: number) => void) =>
      h("label", {}, h("span", {}, label), h("input", { type: "number", value: v, min, max, step, style: "width:80px", onChange: (e) => { const n = Number((e.target as HTMLInputElement).value); if (Number.isFinite(n)) set(Math.min(max, Math.max(min, n))); } }));
    const lf = lookForm({ get: (k) => look[k], set: (k, v) => { look[k] = v; templateId = ""; } });
    root.append(
      h("div", { class: "box" },
        h("label", {}, h("span", {}, "Nazwa"), nameIn),
        h("label", {}, h("span", {}, "Zachowanie"), beh),
        h("div", { class: "row" }, num("Zdrowie", health, 0, 100000, 10, (n) => (health = n)), num("Szybkość", walkSpeed, 0, 60, 0.5, (n) => (walkSpeed = n))),
        templateId ? h("div", { class: "hint" }, `Wygląd: gotowa postać „${ctx.tree.get(templateId)?.name}”. Zmienisz ją w edytorze postaci.`) : num("Skala", scale, 0.3, 3, 0.05, (n) => (scale = n)),
      ),
      h("div", { class: "row" },
        h("button", { onClick: () => { showLook = !showLook; render(); } }, showLook ? "Ukryj wygląd" : "Wygląd (kolory, twarz, ubrania)…"),
        templateId && h("button", { onClick: () => { templateId = ""; render(); } }, "Zrób nową postać"),
      ),
    );
    if (showLook && !templateId) root.append(lf.el);
    root.append(h("div", { class: "row" },
      h("button", { class: "primary", onClick: () => { insertRig(ctx, spec()); render(); } }, "Wstaw postać w środku widoku"),
      h("button", { onClick: () => ctx.bus.emit("panel:open", { id: "character" }) }, "Edytor postaci"),
      h("button", { onClick: () => ctx.bus.emit("panel:open", { id: "animation" }) }, "Edytor animacji"),
    ));

    // ---- zaznaczony rig ----
    const rigs = selectedRigs(ctx);
    if (rigs.length) {
      const rig = rigs[0];
      const hum = humanoidOf(rig)!;
      const set = (prop: string, v: unknown) => ctx.tree.setProp(hum, prop, v as never);
      const tpl = hum.str("Character") ? ctx.tree.get(hum.str("Character")) : undefined;
      const b2 = h("select", { onChange: (e) => set("Behavior", (e.target as HTMLSelectElement).value) }, ...RIG_BEHAVIORS.map((b) => h("option", { value: b }, BEHAVIOR_LABEL[b])));
      b2.value = hum.str("Behavior", "dummy");
      root.append(
        h("h4", {}, `Zaznaczony rig: ${rig.name}${rigs.length > 1 ? ` (+${rigs.length - 1})` : ""}`),
        h("div", { class: "box" },
          h("div", { class: "hint" }, tpl ? `Wygląd: ${tpl.name} (${lookOfTemplate(tpl).body})` : "Bez wyglądu - w grze zwykły awatar"),
          h("label", {}, h("span", {}, "Zachowanie"), b2),
          h("div", { class: "row" },
            num("Zdrowie", hum.num("Health", 100), 0, 100000, 10, (n) => set("Health", n)),
            num("Szybkość", hum.num("WalkSpeed", 8), 0, 60, 0.5, (n) => set("WalkSpeed", n)),
            num("Skok", hum.num("JumpPower", 50), 0, 200, 5, (n) => set("JumpPower", n)),
          ),
          h("div", { class: "row" },
            h("button", { onClick: () => { ctx.tree.batch("Powiel rig", () => { const c = ctx.tree.clone(rig); ctx.selection.set([c.id]); }); } }, "Powiel"),
            h("button", { onClick: () => { if (tpl) ctx.selection.set([tpl.id]); ctx.bus.emit("panel:open", { id: "character" }); } }, "Edytuj wygląd"),
            h("button", { onClick: () => ctx.bus.emit("request:properties", { id: hum.id }) }, "Wszystkie właściwości"),
          ),
          h("div", { class: "hint" }, "W grze rig staje się NPC (zdrowie, napis, animacje, spacer / patrol). „Ragdoll” w grze działa jak manekin."),
        ),
      );
    }
  };

  // klik = wybór; przeciągnięcie = postawienie
  const pickKind = (el: HTMLElement) => ({ kind: el.dataset.kind as "body" | "template", key: el.dataset.key!, label: el.querySelector("span:last-child")?.textContent ?? "" });
  const choose = (p: { kind: string; key: string }) => {
    if (p.kind === "template") templateId = p.key;
    else {
      templateId = "";
      look.body = p.key;
    }
  };
  const specFor = (p: { kind: string; key: string }): RigSpec => p.kind === "player" ? { ...spec(), character: undefined, look: lookOfAvatar(people.get(p.key)?.avatar as never), scale: 1, name: people.get(p.key)?.username } : (p.kind === "template" ? { ...spec(), character: p.key, look: undefined, name: name || ctx.tree.get(p.key)?.name } : { ...spec(), character: undefined, look: { ...look, body: p.key }, scale, name: name || BODIES.find((b) => b.id === p.key)?.name });
  root.addEventListener("click", (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>(".tile");
    if (!t) return;
    if (t.dataset.kind === "player") {
      if ((e.target as HTMLElement).closest(".import")) insertRig(ctx, specFor(pickKind(t)));
      return;
    }
    choose(pickKind(t));
    render();
  });
  const centerEl = () => ctx.root.querySelector<HTMLElement>(".s3-center");
  const offDrag = enableDrag<{ kind: string; key: string; label: string }>(root, {
    pick: (_e, t) => {
      const el = t.closest<HTMLElement>(".tile");
      return el ? pickKind(el) : null;
    },
    ghost: (p) => ghostLabel(p.label),
    over: (_p, _x, _y, el) => {
      const c = centerEl();
      c?.classList.toggle("drop-target", !!(c && el && c.contains(el)));
    },
    drop: (p, x, y, el) => {
      const c = centerEl();
      if (!c || !el || !c.contains(el)) return;
      const r = c.getBoundingClientRect();
      let at: [number, number, number] | undefined;
      try {
        at = ctx.service("viewport")?.groundPoint(x - r.left, y - r.top);
      } catch {
        at = undefined;
      }
      insertRig(ctx, specFor(p), at);
    },
    end: () => centerEl()?.classList.remove("drop-target"),
  });

  render();
  void loadFriends();
  const offSel = ctx.bus.on("selection", render);
  const offBatch = ctx.bus.on("tree:batch", (e) => {
    if (e.changes.some((c) => c.t === "create" || c.t === "destroy" || (c.t === "prop" && /^(Health|WalkSpeed|JumpPower|Behavior|Character|Name)$/.test(c.name)))) render();
  });
  return { dispose() { offSel(); offBatch(); offDrag(); off(); root.remove(); }, onShow: render };
}
