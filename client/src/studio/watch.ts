// Ukryty podgląd Studia (tylko admin): latająca kulka, podgląd na żywo tego, co robią twórcy.
// Tylko odczyt - nic nie wysyłamy, a serwer i tak ignoruje wiadomości obserwatora.
import { Client, type Room } from "colyseus.js";
import { applyOps2d } from "../../../shared/collab2d.ts";
import { rotationMatrix } from "../../../shared/physics.ts";
import { allPlaces, MAIN_PLACE, placeOf } from "../../../shared/places.ts";
import { TerrainGrid } from "../../../shared/terrain.ts";
import type { Part, WorldData } from "../../../shared/types.ts";
import type { Asset2D } from "../../../shared/types2d.ts";
import { VoxelWorld } from "../../../shared/voxel.ts";
import { lookRot, type V3 } from "../apex/math.ts";
import { MAT, rgb, type ApexRenderer } from "../apex/renderer.ts";
import { getToken, wsUrl } from "../api.ts";
import { AssetStore } from "../game2d/assets.ts";
import { fitScale, LevelView, type Camera2D } from "../game2d/render.ts";
import { h } from "../ui/dom.ts";
import { attachApexViewport, type ApexViewport } from "./apexViewport.ts";
import type { Editor } from "./collab.ts";
import { drawBoxEdges } from "./overlayDraw.ts";
import { StudioCamera } from "./studioCamera.ts";
import { StudioWorld } from "./studioWorld.ts";
import { Vec3 } from "./vec.ts";

interface Watched extends Editor {
  /** 3D: kamera i punkt, na który patrzy */
  p?: V3;
  t?: V3;
  /** 2D: kursor */
  x?: number;
  y?: number;
  level?: string;
  sel: string | null;
}

const FIELD_NAMES: Record<string, string> = {
  scripts: "skrypty", tools: "narzędzia", characters: "postacie", animations: "animacje", skyColor: "kolor nieba", skybox: "niebo",
  gravity: "grawitację", pvp: "PvP", playerCharacter: "wygląd graczy", badges: "odznaki", products: "sklep gry", sounds: "dźwięki",
  music: "muzykę", light: "światło", atmosphere: "pogodę", nature: "przyrodę", gore: "krew", goreStyle: "styl krwi", textures: "tekstury",
  genre: "kategorię", terrain: "teren", guis: "GUI", places: "miejsca", startPlace: "miejsce startowe", blocks: "świat z bloków", meshes: "modele",
};

export function openStudioWatch(worldId: number, worldName: string) {
  let room: Room | null = null;
  let closed = false;
  let raf = 0;
  let data: WorldData | null = null;
  const people = new Map<string, Watched>();
  /** kogo śledzi kamera */
  let following: string | null = null;
  const cleanups: (() => void)[] = [];

  const canvas = h("canvas", { style: "position:absolute;inset:0;width:100%;height:100%;touch-action:none" });
  const stage = h("div", { style: "position:relative;flex:1 1 300px;min-width:0;min-height:240px" }, canvas);
  const listEl = h("div", { class: "watch-people" });
  const logEl = h("div", { class: "watch-log", style: "flex:1;overflow:auto;font-size:12px;display:flex;flex-direction:column;gap:3px" });
  const placeSel = h("select", { class: "input hidden", title: "Miejsce / poziom" }) as HTMLSelectElement;
  const status = h("div", { class: "muted small" }, "Łączenie…");
  const close = () => {
    if (closed) return;
    closed = true;
    cancelAnimationFrame(raf);
    cleanups.forEach((f) => f());
    void room?.leave();
    overlay.remove();
  };
  const overlay = h(
    "div",
    { class: "studio-watch", style: "position:fixed;inset:0;z-index:450;background:var(--bg);display:flex;flex-direction:column" },
    h(
      "div",
      { style: "display:flex;flex-wrap:wrap;gap:10px;align-items:center;padding:8px 12px;border-bottom:1px solid var(--line)" },
      h("b", null, `Ukryty podgląd: ${worldName}`),
      h("span", { class: "muted small" }, "Nikt Cię nie widzi. Tylko podgląd. Lot: WASD, Q/E, Shift; rozglądanie: przeciągnij myszką."),
      h("div", { style: "flex:1" }),
      placeSel,
      h("button", { class: "btn small", onClick: close }, "Wyjdź"),
    ),
    h(
      "div",
      { style: "display:flex;flex-wrap:wrap;flex:1;min-height:0" },
      stage,
      h(
        "div",
        { style: "flex:0 1 300px;display:flex;flex-direction:column;gap:8px;padding:10px;min-height:0;max-height:100%;border-left:1px solid var(--line)" },
        status,
        listEl,
        h("b", null, "Co się dzieje"),
        logEl,
      ),
    ),
  );
  document.body.append(overlay);

  // ---------- dziennik i lista osób ----------
  let lastText = "";
  let lastAt = 0;
  function note(text: string) {
    const now = Date.now();
    // przeciąganie klocka to dziesiątki takich samych zmian - jeden wpis
    if (text === lastText && now - lastAt < 4000) return void (lastAt = now);
    lastText = text;
    lastAt = now;
    logEl.prepend(h("div", null, h("span", { class: "muted" }, new Date(now).toLocaleTimeString("pl-PL") + " "), text));
    while (logEl.childElementCount > 200) logEl.lastElementChild!.remove();
  }
  const who = (sid: string) => people.get(sid)?.username ?? "Ktoś";
  function selName(sel: string | null | undefined): string {
    if (!sel || !data) return "";
    if (data.mode !== "2d") return data.parts.find((p) => p.id === sel)?.name ?? "";
    for (const l of data.world2d?.levels ?? []) {
      const i = l.instances.find((x) => x.id === sel);
      if (i) return data.world2d!.objects.find((o) => o.id === i.obj)?.name ?? "obiekt";
    }
    return "";
  }
  function renderPeople() {
    listEl.replaceChildren(
      ...(people.size
        ? [...people.values()].map((p) =>
            h(
              "div",
              { style: "display:flex;gap:8px;align-items:center;margin-bottom:6px" },
              h("span", { class: "ed-dot", style: `background:${p.color}` }, p.username.slice(0, 1).toUpperCase()),
              h("div", { style: "flex:1;min-width:0" }, h("b", null, p.username), h("div", { class: "muted small" }, selName(p.sel) ? "zaznaczył(a): " + selName(p.sel) : "nic nie zaznaczone")),
              h("button", { class: "btn small" + (following === p.sid ? " primary" : ""), onClick: () => ((following = following === p.sid ? null : p.sid), renderPeople()) }, following === p.sid ? "Śledzę" : "Śledź"),
            ),
          )
        : [h("div", { class: "muted small" }, "Nikt teraz nie edytuje tej gry. Zobaczysz, gdy ktoś wejdzie.")]),
    );
  }
  function addPerson(e: Editor) {
    people.set(e.sid, { ...e, sel: null });
  }
  function onSelect(p: Watched, sel: string | null) {
    if (p.sel === sel) return;
    p.sel = sel;
    const name = selName(sel);
    if (name) note(`${p.username} zaznaczył(a) „${name}”`);
    renderPeople();
  }

  // ---------- sterowanie ----------
  const keys = new Set<string>();
  const onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).tagName === "SELECT") return;
    if (e.type === "keyup") keys.delete(e.code);
    else {
      keys.add(e.code);
      if (/^(Key[WASDQE]|Arrow)/.test(e.code)) following = null;
    }
    // klawisze nie trafiają do ekranu pod spodem
    e.stopPropagation();
  };
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("keyup", onKey, true);
  cleanups.push(() => {
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("keyup", onKey, true);
  });

  // ---------- 3D ----------
  const camera = new StudioCamera();
  const view = new StudioWorld();
  let apex: ApexViewport | null = null;
  let place = MAIN_PLACE;

  const shownParts = () => (data?.parts ?? []).filter((p) => placeOf(p) === place);
  function reload3d() {
    view.clear();
    view.load(shownParts());
    view.setTerrain(place === MAIN_PLACE ? TerrainGrid.decode(data!.terrain) : null);
    apex?.setVoxels(data!.blocks && place === MAIN_PLACE ? new VoxelWorld(data!.blocks) : null);
  }
  function sky() {
    const pl = data!.places?.find((x) => x.id === place);
    const box = pl?.skybox ?? data!.skybox;
    if (box) view.setSkybox(box);
    else view.setSky(pl?.skyColor ?? data!.skyColor);
  }
  function overlay3d(rend: ApexRenderer) {
    const eye = camera.globalPosition;
    const e: V3 = [eye.x, eye.y, eye.z];
    const ID3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    // moja kulka (widzę ją tylko ja)
    const t = camera.target;
    if (!following) rend.drawBox("sphere", ID3, [t.x, t.y, t.z], [1.2, 1.2, 1.2], [1, 1, 1], 0.6, MAT.neon);
    for (const p of people.values()) {
      if (!p.p || !p.t) continue;
      const col = rgb(p.color);
      const sel = p.sel ? shownParts().find((x) => x.id === p.sel) : undefined;
      if (sel) drawBoxEdges(rend, { rot: rotationMatrix(sel.rx ?? 0, sel.ry, sel.rz ?? 0), pos: [sel.x, sel.y, sel.z], size: [sel.sx + 0.3, sel.sy + 0.3, sel.sz + 0.3] }, e, col);
      // patrzę jego oczami - jego kulka zasłaniałaby widok
      if (following === p.sid) continue;
      rend.drawBox("sphere", ID3, p.p, [1.6, 1.6, 1.6], col, 1, MAT.neon);
      // kropki w kierunku, w którym patrzy
      const d: V3 = [p.t[0] - p.p[0], p.t[1] - p.p[1], p.t[2] - p.p[2]];
      const len = Math.hypot(...d) || 1;
      for (let i = 1; i <= 4; i++) rend.drawBox("sphere", ID3, [p.p[0] + (d[0] / len) * i * 1.4, p.p[1] + (d[1] / len) * i * 1.4, p.p[2] + (d[2] / len) * i * 1.4], [0.4, 0.4, 0.4], col, 1, MAT.neon);
      let tex = tags.get(p.sid);
      if (!tex) tags.set(p.sid, (tex = nameTag(rend, p)));
      const at: V3 = [p.p[0], p.p[1] + 1.8, p.p[2]];
      rend.drawDecal(tex, lookRot([at[0] - e[0], at[1] - e[1], at[2] - e[2]]), at, 4, 1);
    }
  }
  const tags = new Map<string, WebGLTexture>();
  function nameTag(rend: ApexRenderer, p: Watched) {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 128;
    const x = c.getContext("2d")!;
    x.font = "bold 64px sans-serif";
    x.textAlign = "center";
    x.textBaseline = "middle";
    x.fillStyle = "rgba(0,0,0,0.6)";
    x.fillRect(0, 20, 512, 88);
    x.fillStyle = p.color;
    x.fillText(p.username, 256, 66, 500);
    return rend.makeTexture(c);
  }
  function start3d() {
    view.sky = { color: data!.skyColor, skybox: data!.skybox };
    view.setTools(data!.tools);
    view.setCharacters(data!.characters, data!.animations);
    apex = attachApexViewport({ canvas, camera, overlay: overlay3d, view, data: () => data!, gridStep: () => 0 });
    if (!apex) return void (status.textContent = "Ta przeglądarka nie obsługuje WebGL2.");
    cleanups.push(() => apex?.dispose());
    reload3d();
    sky();
    const parts = shownParts();
    if (parts.length) camera.setTarget({ x: parts.reduce((s, p) => s + p.x, 0) / parts.length, y: 5, z: parts.reduce((s, p) => s + p.z, 0) / parts.length });
    cleanups.push(camera.attach(canvas));
    // przeciąganie myszką = rozglądanie z miejsca
    let drag: number | null = null;
    canvas.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "mouse" || e.button === 1) return;
      drag = e.pointerId;
      following = null;
      renderPeople();
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", (e) => {
      if (drag !== e.pointerId) return;
      const eye = camera.position;
      camera.alpha -= e.movementX * 0.005;
      camera.beta -= e.movementY * 0.005;
      const d = camera.position.subtract(camera.target);
      camera.target = eye.subtract(d);
    });
    canvas.addEventListener("pointerup", () => (drag = null));
    let last = performance.now();
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const f = following ? people.get(following) : null;
      if (f?.p && f.t) {
        // patrzę jego oczami (płynnie)
        const k = Math.min(1, dt * 8);
        const d = [f.p[0] - f.t[0], f.p[1] - f.t[1], f.p[2] - f.t[2]];
        const r = Math.hypot(d[0], d[1], d[2]) || 1;
        const c = camera.target;
        camera.setTarget({ x: c.x + (f.t[0] - c.x) * k, y: c.y + (f.t[1] - c.y) * k, z: c.z + (f.t[2] - c.z) * k });
        camera.radius = r;
        camera.alpha = Math.atan2(d[2], d[0]);
        camera.beta = Math.acos(Math.max(-1, Math.min(1, d[1] / r)));
      } else if (keys.size) {
        const speed = 50 * (keys.has("ShiftLeft") || keys.has("ShiftRight") ? 2.5 : 1) * dt;
        const fw = camera.target.subtract(camera.position).normalize();
        const l = Math.hypot(fw.x, fw.z) || 1;
        const right = new Vec3(fw.z / l, 0, -fw.x / l);
        const move = Vec3.Zero();
        if (keys.has("KeyW")) move.addInPlace(fw);
        if (keys.has("KeyS")) move.subtractInPlace(fw);
        if (keys.has("KeyD")) move.addInPlace(right);
        if (keys.has("KeyA")) move.subtractInPlace(right);
        if (keys.has("KeyE")) move.y += 1;
        if (keys.has("KeyQ")) move.y -= 1;
        camera.target.addInPlace(move.scale(speed));
      }
      apex!.frame(dt);
    };
    raf = requestAnimationFrame(tick);
  }

  // ---------- 2D ----------
  let view2d: LevelView | null = null;
  let level = "";
  const cam: Camera2D = { x: 320, y: 240, scale: 1 };
  let assets: AssetStore | null = null;
  function reload2d() {
    const w = data!.world2d!;
    view2d = new LevelView(w, assets!);
    const l = w.levels.find((x) => x.id === level) ?? w.levels.find((x) => x.id === w.startLevel) ?? w.levels[0];
    level = l?.id ?? "";
    if (l) view2d.setLevel(l);
    fillPlaces();
  }
  function start2d() {
    assets = AssetStore.forWorld(data!.world2d!);
    reload2d();
    const first = view2d?.level?.instances.find((i) => i.layer === "main");
    if (first) Object.assign(cam, { x: first.x, y: first.y });
    cam.scale = fitScale(stage.clientWidth, stage.clientHeight, view2d?.level?.zoom ?? 1) || 1;
    const ctx = canvas.getContext("2d")!;
    let drag: number | null = null;
    canvas.addEventListener("pointerdown", (e) => ((drag = e.pointerId), (following = null), renderPeople(), canvas.setPointerCapture(e.pointerId)));
    canvas.addEventListener("pointermove", (e) => {
      if (drag !== e.pointerId) return;
      cam.x -= e.movementX / cam.scale;
      cam.y -= e.movementY / cam.scale;
    });
    canvas.addEventListener("pointerup", () => (drag = null));
    canvas.addEventListener("wheel", (e) => (e.preventDefault(), (cam.scale = Math.max(0.05, Math.min(20, cam.scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15))))), { passive: false });
    let last = performance.now();
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const speed = (700 * dt) / cam.scale;
      if (keys.has("KeyA") || keys.has("ArrowLeft")) cam.x -= speed;
      if (keys.has("KeyD") || keys.has("ArrowRight")) cam.x += speed;
      if (keys.has("KeyW") || keys.has("ArrowUp")) cam.y -= speed;
      if (keys.has("KeyS") || keys.has("ArrowDown")) cam.y += speed;
      const f = following ? people.get(following) : null;
      if (f?.x !== undefined) {
        if (f.level && f.level !== level) ((level = f.level), reload2d());
        cam.x += (f.x - cam.x) * Math.min(1, dt * 8);
        cam.y += (f.y! - cam.y) * Math.min(1, dt * 8);
      }
      const W = stage.clientWidth, H = stage.clientHeight;
      if (canvas.width !== W || canvas.height !== H) ((canvas.width = W), (canvas.height = H));
      if (!view2d?.level) return;
      view2d.draw(ctx, W, H, cam, now / 1000, [], { editor: true });
      const sx = (x: number) => (x - cam.x) * cam.scale + W / 2;
      const sy = (y: number) => (y - cam.y) * cam.scale + H / 2;
      // moja kulka na środku
      ctx.fillStyle = "rgba(255,255,255,0.6)";
      ctx.beginPath();
      ctx.arc(W / 2, H / 2, 6, 0, Math.PI * 2);
      ctx.fill();
      for (const p of people.values()) {
        if (p.x === undefined || p.level !== level) continue;
        const i = p.sel ? view2d.level.instances.find((x) => x.id === p.sel) : undefined;
        if (i) {
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 2;
          ctx.strokeRect(sx(i.x) - 2, sy(i.y) - 2, i.w * cam.scale + 4, i.h * cam.scale + 4);
        }
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(sx(p.x), sy(p.y!), 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = "bold 12px system-ui";
        ctx.fillText(p.username, sx(p.x) + 10, sy(p.y!) - 8);
      }
    };
    raf = requestAnimationFrame(tick);
  }

  // ---------- miejsca (3D) / poziomy (2D) ----------
  function fillPlaces() {
    const list = data!.mode === "2d" ? (data!.world2d?.levels ?? []) : allPlaces(data!);
    const cur = data!.mode === "2d" ? level : place;
    placeSel.replaceChildren(...list.map((x) => h("option", { value: x.id, selected: x.id === cur }, x.name)));
    placeSel.classList.toggle("hidden", list.length < 2);
  }
  placeSel.addEventListener("change", () => {
    following = null;
    if (data!.mode === "2d") ((level = placeSel.value), reload2d());
    else ((place = placeSel.value), reload3d(), sky());
    placeSel.blur();
    renderPeople();
  });

  // ---------- zmiany od twórców ----------
  function onOps(m: { from: string; parts?: Part[]; del?: string[]; fields?: Record<string, unknown> }) {
    const d = data!;
    const name = who(m.from);
    const names = (list: Part[]) => (list.length === 1 ? `„${list[0].name}”` : `${list.length} klocków`);
    if (m.parts) {
      const byId = new Map(d.parts.map((p, i) => [p.id, i]));
      const added = m.parts.filter((p) => !byId.has(p.id));
      const changed = m.parts.filter((p) => byId.has(p.id));
      for (const p of m.parts) {
        const i = byId.get(p.id);
        if (i === undefined) d.parts.push(p);
        else d.parts[i] = p;
        if (placeOf(p) !== place) view.remove(p.id);
        else view.add(p);
      }
      if (added.length) note(`${name} dodał(a) ${names(added)}`);
      if (changed.length) note(`${name} zmienił(a) ${names(changed)}`);
    }
    if (m.del) {
      const del = new Set(m.del);
      const gone = d.parts.filter((p) => del.has(p.id));
      d.parts = d.parts.filter((p) => !del.has(p.id));
      for (const id of del) view.remove(id);
      if (gone.length) note(`${name} usunął(ęła) ${names(gone)}`);
    }
    for (const [k, v] of Object.entries(m.fields ?? {})) {
      const rec = d as unknown as Record<string, unknown>;
      let detail = "";
      if (k === "scripts") {
        const before = new Map(d.scripts.map((s) => [s.id, JSON.stringify(s)]));
        detail = ((v ?? []) as WorldData["scripts"]).filter((s) => before.get(s.id) !== JSON.stringify(s)).map((s) => `„${s.name}”`).join(", ");
      }
      if (v === null) delete rec[k];
      else rec[k] = v;
      note(`${name} zmienił(a) ${FIELD_NAMES[k] ?? k}${detail ? ": " + detail : ""}`);
    }
    const f = m.fields ?? {};
    if ("terrain" in f || "blocks" in f || "places" in f) (reload3d(), fillPlaces());
    if ("skybox" in f || "skyColor" in f || "places" in f) sky();
    if ("tools" in f) view.setTools(d.tools);
    if ("characters" in f || "animations" in f) view.setCharacters(d.characters, d.animations);
  }
  function onOps2d(m: { from: string; set: Record<string, unknown> }) {
    data = applyOps2d(data!, m.set);
    for (const [k, v] of Object.entries(m.set)) if (k.startsWith("asset:") && v) void assets?.add(v as Asset2D);
    reload2d();
    const kinds: Record<string, string> = { inst: "elementy na poziomie", obj: "obiekty", asset: "obrazki lub dźwięki", level: "poziom", char: "postacie", world: "ustawienia świata", f: "ustawienia gry" };
    for (const k of new Set(Object.keys(m.set).map((k) => k.split(":")[0]))) note(`${who(m.from)} zmienił(a): ${kinds[k] ?? k}`);
  }

  async function connect() {
    try {
      // "create": zawsze własny, prywatny pokój
      const r = await new Client(wsUrl()).create("studiowatch", { worldId, token: getToken() });
      if (closed) return void r.leave();
      room = r;
      r.onMessage("state", (m: { data: WorldData; editors: Editor[] }) => {
        data = m.data;
        status.textContent = "Połączono (ukryty).";
        m.editors.forEach(addPerson);
        if (data.mode === "2d") start2d();
        else (start3d(), fillPlaces());
        renderPeople();
      });
      r.onMessage("joined", (e: Editor) => {
        addPerson(e);
        note(`${e.username} wszedł(weszła) do Studia`);
        renderPeople();
      });
      r.onMessage("left", (sid: string) => {
        if (people.has(sid)) note(`${who(sid)} wyszedł(wyszła) ze Studia`);
        people.delete(sid);
        tags.delete(sid);
        if (following === sid) following = null;
        renderPeople();
      });
      r.onMessage("cursor", (m: { sid: string; p: V3; t: V3; sel: string | null }) => {
        const p = people.get(m.sid);
        if (!p) return;
        p.p = m.p;
        p.t = m.t;
        onSelect(p, m.sel);
      });
      r.onMessage("cursor2d", (m: { sid: string; x: number; y: number; level: string; sel: string | null }) => {
        const p = people.get(m.sid);
        if (!p) return;
        Object.assign(p, { x: m.x, y: m.y, level: m.level });
        onSelect(p, m.sel);
      });
      // nowe Studio 3D v2: serwer co chwilę przysyła cały stan gry w starym formacie
      r.onMessage("inst", (m: { from: string; data: WorldData }) => {
        if (!m?.data || !data || data.mode === "2d") return;
        data = m.data;
        reload3d();
        sky();
        fillPlaces();
        view.setTools(data.tools);
        view.setCharacters(data.characters, data.animations);
        note(`${who(m.from)} zmienił(a) obiekty w nowym Studiu`);
      });
      r.onMessage("ops", onOps);
      r.onMessage("ops2d", onOps2d);
      r.onLeave(() => {
        if (!closed) status.textContent = "Połączenie przerwane. Wyjdź i wejdź jeszcze raz.";
      });
    } catch (e) {
      status.textContent = "Nie udało się wejść: " + (e as Error).message;
    }
  }
  renderPeople();
  void connect();
  return close;
}
