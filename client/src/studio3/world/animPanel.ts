// Edytor animacji w Studiu 3D v2: prawdziwa oś czasu (ścieżki stawów, klatki kluczowe z wygładzaniem), odtwarzanie, podgląd na postaci,
// ustawienia animacji (priorytet, siła, maska, szybkość, pętla) i przypisanie do rigów i narzędzi. Dane to obiekty Animacja w drzewie, więc cofanie działa.
// Matematyka osi czasu jest w shared/animTimeline.ts (z testami).
import { animTemplates, JOINT_LABELS, samplePose } from "../../../../shared/anim.ts";
import {
  EASE_LABELS, KEY_EASES, TRACKS, TRACK_LABELS, advance, clearTrackAt, cloneKeys, duplicateKey, fitKeysToDuration, insertKey, keyHasTrack, keyIndexAt,
  moveKey, removeKey, setBendAt, setEase, setHeightAt, setJointAt, snapTime, timeToX, xToTime, type Axis, type TrackId,
} from "../../../../shared/animTimeline.ts";
import { FACE_EXPRS, JOINTS, type AnimDef, type AnimKeyframe, type FaceExprId, type Joint, type JointRot, type KeyEase } from "../../../../shared/types.ts";
import type { Instance } from "../../../../shared/inst/index.ts";
import { characterFromInst } from "../../../../shared/inst/migrate/data.ts";
import { allRigs, animFromInst, createClipFromDef, humanoidOf } from "../../../../shared/inst/rig.ts";
import { parseGameFile } from "../../../../shared/gamefile.ts";
import { sanitizeAnimation } from "../../../../shared/world.ts";
import { pickFile, saveTextFile } from "../../files.ts";
import { MAX_KEYFRAMES } from "../../../../shared/world.ts";
import type { PanelHost, PanelInstance } from "../registry.ts";
import { h } from "./dom.ts";
import { createRigPreview } from "./rigPreview.ts";
import { ensureBottomHeight, gesture, rigCss, templateFromSelection } from "./rigUi.ts";

const FACE_LABELS: Record<FaceExprId, string> = { neutral: "Zwykła", happy: "Radosna", wink: "Oczko", wow: "Zdziwiona", calm: "Spokojna", zombie: "Zombie", ko: "Nokaut" };
const LIMBS = ["leftArm", "rightArm", "leftLeg", "rightLeg"] as const;
const PRIORITIES = ["0 - pod ruchem narzędzia", "1 - pod ruchem narzędzia", "2 - zwykła (nadpisuje narzędzie)", "3 - najwyższa"];
const ROW = 26;

const css = `
.rg .tl{border:1px solid var(--line,#444);border-radius:6px;display:flex;overflow:hidden;background:#171a21}
.rg .tl-names{flex:0 0 112px;border-right:1px solid var(--line,#444)}
.rg .tl-names div{height:${ROW}px;line-height:${ROW}px;padding:0 6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer;border-bottom:1px solid #232733}
.rg .tl-names div.sel{background:var(--sel,#2b4a7a)}
.rg .tl-names .ruler-n{height:24px;line-height:24px;color:var(--muted,#9aa);cursor:default}
.rg .tl-scroll{flex:1;overflow-x:auto;position:relative;touch-action:pan-x}
.rg .tl-in{position:relative}
.rg .tl-ruler{height:24px;border-bottom:1px solid var(--line,#444);cursor:ew-resize;position:relative}
.rg .tl-tick{position:absolute;top:14px;height:10px;border-left:1px solid #556}
.rg .tl-tick.big{top:6px;height:18px}
.rg .tl-tick span{position:absolute;left:3px;top:-2px;font-size:10px;color:var(--muted,#9aa)}
.rg .tl-lane{height:${ROW}px;border-bottom:1px solid #232733;position:relative}
.rg .tl-lane.sel{background:#1d2535}
.rg .tl-key{position:absolute;top:${ROW / 2 - 7}px;width:14px;height:14px;margin-left:-7px;transform:rotate(45deg) scale(.8);background:#f5b942;border:1px solid #6b4b00;cursor:grab;box-sizing:border-box;touch-action:none}
.rg .tl-key.on{background:#fff;border-color:#3b82f6;transform:rotate(45deg) scale(1)}
.rg .tl-key.ease{border-radius:50%}
.rg .tl-head{position:absolute;top:0;bottom:0;width:0;border-left:2px solid #ff5470;pointer-events:none;z-index:3}
.rg .tl-head::before{content:"";position:absolute;top:0;left:-6px;border:5px solid transparent;border-top:8px solid #ff5470}
`;

export function createAnimPanel(host: PanelHost): PanelInstance {
  const ctx = host.ctx;
  const tree = ctx.tree;
  const offCss = rigCss();
  const style = h("style", {});
  style.textContent = css;
  document.head.append(style);
  const root = h("div", { class: "rg", tabindex: "0" });
  host.el.append(root);
  const preview = createRigPreview(190);

  let currentId: string | undefined;
  let t = 0;
  let playing = false;
  let rate = 1;
  let zoom = 1;
  let selKey = -1;
  let selTrack: TrackId = "rightArm";
  let previewChar: string | undefined;
  let snap = 0.05;
  let raf = 0;
  let last = 0;

  const clip = (): Instance | undefined => {
    const c = currentId ? tree.get(currentId) : undefined;
    return c?.className === "AnimationClip" ? c : undefined;
  };
  const def = (): AnimDef | undefined => (clip() ? animFromInst(clip()!) : undefined);
  /** cała animacja mieści się w szerokości osi przy powiększeniu 1 (zoom ją rozciąga) */
  const axis = (a: AnimDef): Axis => ({ duration: a.duration, width: Math.max(160, (tlBox.clientWidth || 640) - 140, a.duration * 40), zoom });
  const keysOf = (c: Instance): AnimKeyframe[] => cloneKeys(animFromInst(c).keyframes);
  const commit = (c: Instance, keys: AnimKeyframe[], label = "Klatki animacji") => {
    tree.batch(label, () => tree.setProp(c, "Keyframes", keys as never));
  };

  // ---------- podgląd ----------
  const previewDef = () => {
    const tmpl = previewChar ? tree.get(previewChar) : templateFromSelection(ctx);
    return tmpl?.className === "CharacterTemplate" ? characterFromInst(tmpl) : null;
  };
  const applyPreview = () => {
    const a = def();
    preview.setCharacter(previewDef());
    preview.setPose(a ? samplePose(a, t) : null);
  };

  // ---------- główne rysowanie ----------
  const top = h("div", {});
  const tlBox = h("div", {});
  const inspector = h("div", {});
  const head = h("div", { class: "tl-head" });
  let timeLabel!: HTMLElement;
  let playBtn!: HTMLElement;

  function renderTop() {
    const all = tree.ofClass("AnimationClip");
    const c = clip();
    const pick = h("select", { onChange: (e) => { currentId = (e.target as HTMLSelectElement).value; ctx.selection.set([currentId]); t = 0; selKey = -1; renderAll(); } },
      ...(all.length ? all : []).map((a) => h("option", { value: a.id }, a.name)));
    if (c) pick.value = c.id;
    const tpl = h("select", { onChange: (e) => { const n = (e.target as HTMLSelectElement).value; if (n) newClip(n); (e.target as HTMLSelectElement).value = ""; } },
      h("option", { value: "" }, "+ Nowa z szablonu…"), ...animTemplates().map((x) => h("option", { value: x.name }, x.name)));
    const chars = tree.ofClass("CharacterTemplate");
    const pv = h("select", { onChange: (e) => { previewChar = (e.target as HTMLSelectElement).value || undefined; applyPreview(); } },
      h("option", { value: "" }, "Podgląd: postać z zaznaczenia"), ...chars.map((x) => h("option", { value: x.id }, "Podgląd: " + x.name)));
    pv.value = previewChar ?? "";
    top.replaceChildren(
      h("div", { class: "row" }, pick, tpl,
        c && h("button", { onClick: () => { const n = tree.clone(c); currentId = n.id; ctx.selection.set([n.id]); renderAll(); } }, "Powiel"),
        c && h("button", { onClick: () => { tree.destroy(c); currentId = undefined; renderAll(); } }, "Usuń")),
      h("div", { class: "row" }, pv,
        h("button", { title: "Wczytaj animacje z innej gry (.pgame) albo z pliku animacji (.json)", onClick: () => void importFile() }, "Importuj z pliku"),
        c && h("button", { onClick: () => void saveTextFile((c.name || "animacja") + ".json", JSON.stringify(def(), null, 1), ".json") }, "Zapisz do pliku")),
    );
  }

  /** import: wszystkie animacje z gry (.pgame) albo jedna / lista z pliku JSON; ruch trafia do tej gry jako obiekty Animacja */
  async function importFile() {
    const f = await pickFile([".pgame", ".json"], "Animacje (gra .pgame albo .json)");
    if (!f) return;
    try {
      let list: unknown[];
      if (/\.pgame$/i.test(f.name)) list = parseGameFile(f.text).data.animations;
      else {
        const raw = JSON.parse(f.text) as { animations?: unknown[] };
        list = Array.isArray(raw) ? raw : Array.isArray(raw.animations) ? raw.animations : [raw];
      }
      const made = tree.batch("Importuj animacje", () => list.slice(0, 50).map((x) => createClipFromDef(tree, sanitizeAnimation(x))));
      if (!made.length) return ctx.notify("W pliku nie ma animacji", "info");
      currentId = made[0].id;
      ctx.selection.set([currentId]);
      ctx.notify(`Zaimportowano animacje: ${made.length}`, "good");
      renderAll();
    } catch (e) {
      ctx.notify("Nie udało się wczytać: " + (e as Error).message, "error");
    }
  }

  function newClip(templateName: string) {
    const tmpl = animTemplates().find((x) => x.name === templateName);
    if (!tmpl) return;
    const rs = tree.service("ReplicatedStorage");
    const n = tree.batch("Nowa animacja", () => tree.create("AnimationClip", rs, {
      props: { Name: tmpl.name, Duration: tmpl.duration, Loop: tmpl.loop, Smooth: tmpl.smooth, Emote: tmpl.emote, Speed: tmpl.speed ?? 1, Priority: tmpl.priority ?? 2, Weight: tmpl.weight ?? 1, Keyframes: JSON.parse(JSON.stringify(tmpl.keyframes)) } as never,
    }));
    currentId = n.id;
    ctx.selection.set([n.id]);
    t = 0;
    selKey = tmpl.keyframes.length ? 0 : -1;
    renderAll();
  }

  function renderTransport(a: AnimDef, c: Instance): HTMLElement {
    timeLabel = h("span", { class: "hint", style: "min-width:96px" }, "");
    playBtn = h("button", { class: playing ? "on" : "", onClick: () => { setPlaying(!playing); } }, playing ? "⏸ Pauza" : "▶ Odtwórz");
    const loop = h("input", { type: "checkbox", checked: a.loop, onChange: (e) => tree.setProp(c, "Loop", (e.target as HTMLInputElement).checked) });
    const rateIn = h("input", { type: "number", min: 0.1, max: 4, step: 0.1, value: rate, style: "width:64px", onChange: (e) => { rate = Math.min(4, Math.max(0.1, Number((e.target as HTMLInputElement).value) || 1)); } });
    const snapSel = h("select", { onChange: (e) => (snap = Number((e.target as HTMLSelectElement).value)) },
      ...[["0.05", "Przyciąganie 0,05 s"], ["0.1", "0,1 s"], ["0.25", "0,25 s"], ["0", "Bez przyciągania"]].map(([v, l]) => h("option", { value: v }, l)));
    snapSel.value = String(snap);
    updateTimeLabel();
    return h("div", { class: "row" },
      h("button", { onClick: () => { setPlaying(false); t = 0; refreshTime(); } }, "⏮"),
      playBtn,
      h("button", { onClick: () => { setPlaying(false); t = 0; refreshTime(); } }, "⏹"),
      h("label", {}, loop, h("span", {}, "Pętla")),
      h("label", {}, h("span", {}, "Tempo ×"), rateIn),
      snapSel,
      h("button", { onClick: () => { zoom = Math.max(0.5, zoom / 1.5); renderTimeline(); } }, "−"),
      h("button", { onClick: () => { zoom = Math.min(8, zoom * 1.5); renderTimeline(); } }, "+"),
      timeLabel,
    );
  }

  function updateTimeLabel() {
    const a = def();
    if (timeLabel && a) timeLabel.textContent = `${t.toFixed(2)} / ${a.duration.toFixed(2)} s`;
  }

  /** zmienił się czas: przesuń znacznik, napis i poza podglądu */
  function refreshTime() {
    const a = def();
    if (!a) return;
    head.style.left = timeToX(t, axis(a)) + "px";
    updateTimeLabel();
    preview.setPose(samplePose(a, t));
    if (playBtn) {
      playBtn.textContent = playing ? "⏸ Pauza" : "▶ Odtwórz";
      playBtn.classList.toggle("on", playing);
    }
  }

  function setPlaying(on: boolean) {
    const a = def();
    if (!a) return;
    playing = on;
    if (on && !a.loop && t >= a.duration) t = 0;
    last = performance.now();
    cancelAnimationFrame(raf);
    if (on) raf = requestAnimationFrame(tick);
    refreshTime();
  }
  function tick(now: number) {
    const a = def();
    if (!a || !playing) return;
    const p = advance({ t, playing }, Math.min(0.05, (now - last) / 1000), a, rate);
    last = now;
    t = p.t;
    playing = p.playing;
    refreshTime();
    if (playing) raf = requestAnimationFrame(tick);
  }

  // ---------- oś czasu ----------
  function renderTimeline() {
    tlBox.replaceChildren();
    const c = clip(), a = def();
    if (!c || !a) return;
    const ax = axis(a);
    const W = timeToX(a.duration, ax);
    const inner = h("div", { class: "tl-in", style: `width:${Math.ceil(W) + 24}px` });
    const ruler = h("div", { class: "tl-ruler" });
    const step = zoom >= 2 ? 0.1 : zoom >= 1 ? 0.25 : 0.5;
    for (let s = 0; s <= a.duration + 1e-6; s += step) {
      const big = Math.abs(s - Math.round(s)) < 1e-6;
      ruler.append(h("div", { class: "tl-tick" + (big ? " big" : ""), style: `left:${timeToX(s, ax)}px` }, big ? h("span", {}, String(Math.round(s))) : null));
    }
    inner.append(ruler);
    const names = h("div", { class: "tl-names" }, h("div", { class: "ruler-n" }, "Czas (s)"));
    const scrub = (e: PointerEvent, el: HTMLElement) => {
      const r = el.getBoundingClientRect();
      setPlaying(false);
      t = snapTime(xToTime(e.clientX - r.left, ax), a.duration, snap);
      refreshTime();
    };
    const drag = (el: HTMLElement, onMove: (e: PointerEvent) => void, onDown?: (e: PointerEvent) => void, onEnd?: () => void) => {
      el.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        el.setPointerCapture(e.pointerId);
        onDown?.(e);
        const move = (m: PointerEvent) => onMove(m);
        const up = () => {
          el.removeEventListener("pointermove", move);
          el.removeEventListener("pointerup", up);
          el.removeEventListener("pointercancel", up);
          onEnd?.();
        };
        el.addEventListener("pointermove", move);
        el.addEventListener("pointerup", up);
        el.addEventListener("pointercancel", up);
      });
    };
    drag(ruler, (e) => scrub(e, ruler), (e) => scrub(e, ruler));
    for (const tr of TRACKS) {
      names.append(h("div", { class: tr === selTrack ? "sel" : "", onClick: () => { selTrack = tr; renderTimeline(); renderInspector(); } }, TRACK_LABELS[tr]));
      const lane = h("div", { class: "tl-lane" + (tr === selTrack ? " sel" : "") });
      a.keyframes.forEach((k, i) => {
        if (!keyHasTrack(k, tr)) return;
        const kd = h("div", { class: "tl-key" + (i === selKey && tr === selTrack ? " on" : "") + (k.ease ? " ease" : ""), title: `${k.t.toFixed(2)} s${k.ease ? " · " + EASE_LABELS[k.ease] : ""}`, style: `left:${timeToX(k.t, ax)}px` });
        let idx = i;
        let open = false;
        drag(kd, (e) => {
          const cur = keysOf(c);
          const r = lane.getBoundingClientRect();
          const m = moveKey(cur, idx, snapTime(xToTime(e.clientX - r.left, ax), a.duration, snap), a.duration);
          commitQuiet(c, m.keys);
          idx = m.index;
          selKey = idx;
          t = m.keys[idx].t;
          kd.style.left = timeToX(t, ax) + "px";
          refreshTime();
        }, () => {
          setPlaying(false);
          selKey = i;
          selTrack = tr;
          t = k.t;
          open = true;
          tree.begin("Przesuń klatkę");
          refreshTime();
        }, () => {
          if (open) tree.end();
          renderTimeline();
          renderInspector();
        });
        lane.append(kd);
      });
      // podwójne kliknięcie na pustym miejscu ścieżki = klatka z tym, co ścieżka ma w tej chwili
      lane.addEventListener("dblclick", (e) => {
        if ((e.target as HTMLElement).classList.contains("tl-key")) return;
        const r = lane.getBoundingClientRect();
        t = snapTime(xToTime(e.clientX - r.left, ax), a.duration, snap);
        selTrack = tr;
        addTrackKey(c, a, tr);
      });
      lane.addEventListener("pointerdown", (e) => {
        if ((e.target as HTMLElement).classList.contains("tl-key")) return;
        selTrack = tr;
        scrub(e, lane);
      });
      inner.append(lane);
    }
    inner.append(head);
    head.style.left = timeToX(t, ax) + "px";
    const scroll = h("div", { class: "tl-scroll" }, inner);
    tlBox.append(h("div", { class: "tl" }, names, scroll));
    updateTimeLabel();
  }

  /** zmiana klatek bez nowego kroku cofania (jesteśmy w gescie przeciągania) */
  const commitQuiet = (c: Instance, keys: AnimKeyframe[]) => tree.setProp(c, "Keyframes", keys as never);

  function addTrackKey(c: Instance, a: AnimDef, tr: TrackId) {
    if (a.keyframes.length >= MAX_KEYFRAMES) return ctx.notify(`Maksymalnie ${MAX_KEYFRAMES} klatek`, "error");
    const cur = samplePose(a, t);
    const r = tr === "y" ? setHeightAt(a, t, cur.y ?? 0) : setJointAt(a, t, tr, (cur.joints[tr] ?? [0, 0, 0]) as JointRot);
    commit(c, r.keys, "Dodaj klatkę");
    selKey = r.index;
    renderTimeline();
    renderInspector();
  }

  // ---------- inspektor klatki i ustawienia ----------
  function slider(label: string, value: number, min: number, max: number, step: number, set: (v: number) => void): HTMLElement {
    const num = h("input", { type: "number", min, max, step, value, style: "width:68px" });
    const rng = h("input", { type: "range", min, max, step, value });
    const apply = (v: number) => {
      if (!Number.isFinite(v)) return;
      v = Math.min(max, Math.max(min, v));
      num.value = String(v);
      rng.value = String(v);
      set(v);
    };
    rng.addEventListener("input", () => apply(Number(rng.value)));
    num.addEventListener("change", () => apply(Number(num.value)));
    gesture(tree, rng, "Zmień ruch");
    return h("label", {}, h("span", {}, label), rng, num);
  }

  function renderInspector() {
    inspector.replaceChildren();
    const c = clip(), a = def();
    if (!c || !a) return;
    const k = a.keyframes[selKey];
    const pose = samplePose(a, t);
    const here = keyIndexAt(a.keyframes, t);
    const edit = (fn: (a: AnimDef) => { keys: AnimKeyframe[]; index: number }) => {
      const cur = def()!;
      const r = fn(cur);
      commitQuiet(c, r.keys);
      selKey = r.index;
      preview.setPose(samplePose(def()!, t));
      renderTimeline();
    };
    const ease = h("select", { onChange: (e) => { const v = (e.target as HTMLSelectElement).value as KeyEase | ""; commit(c, setEase(keysOf(c), selKey, v || undefined), "Wygładzanie klatki"); renderTimeline(); } },
      h("option", { value: "" }, "Jak ustawienie „Płynnie” animacji"), ...KEY_EASES.map((x) => h("option", { value: x }, EASE_LABELS[x])));
    ease.value = k?.ease ?? "";
    const rows: (Node | false)[] = [
      h("h4", {}, `Klatka ${k ? `${selKey + 1} (${k.t.toFixed(2)} s)` : "-"} · ścieżka: ${TRACK_LABELS[selTrack]}`),
      h("div", { class: "row" },
        h("button", { onClick: () => { const r = insertKey(a, t); commit(c, r.keys, "Dodaj klatkę"); selKey = r.index; renderTimeline(); renderInspector(); } }, here >= 0 ? "Klatka jest tu" : "+ Klatka tutaj"),
        h("button", { onClick: () => { if (selKey < 0) return; const r = duplicateKey(a, selKey, Math.min(a.duration, t + 0.25)); if (!r) return ctx.notify("W tym miejscu jest już klatka", "info"); commit(c, r.keys, "Powiel klatkę"); selKey = r.index; t = r.keys[r.index].t; renderTimeline(); renderInspector(); refreshTime(); } }, "Powiel klatkę"),
        h("button", { onClick: () => { if (selKey < 0) return; commit(c, removeKey(keysOf(c), selKey), "Usuń klatkę"); selKey = -1; renderTimeline(); renderInspector(); } }, "Usuń klatkę"),
        h("button", { onClick: () => { if (selKey < 0) return; commit(c, clearTrackAt(keysOf(c), selKey, selTrack), "Zerwij ruch ścieżki"); renderTimeline(); renderInspector(); } }, "Zerwij ruch ścieżki"),
      ),
      k && h("label", {}, h("span", {}, "Wygładzanie"), ease),
      h("div", { class: "hint" }, "Podwójne kliknięcie na ścieżce dodaje klatkę. Suwaki ustawiają pozę w chwili ze znacznika (jeśli nie ma tam klatki, powstaje)."),
    ];
    if (selTrack === "y") rows.push(slider("Wysokość ciała", pose.y ?? 0, -3, 3, 0.05, (v) => edit((cur) => setHeightAt(cur, t, v))));
    else {
      const j = selTrack as Joint;
      const rot = (pose.joints[j] ?? [0, 0, 0]) as JointRot;
      (["X (pochyl)", "Y (obrót)", "Z (przechył)"] as const).forEach((lab, ax) =>
        rows.push(slider(`${JOINT_LABELS[j]} ${lab}`, Math.round(rot[ax]), -180, 180, 1, (v) => edit((cur) => {
          const now = (samplePose(cur, t).joints[j] ?? [0, 0, 0]).slice() as JointRot;
          now[ax] = v;
          return setJointAt(cur, t, j, now);
        }))));
      if ((LIMBS as readonly string[]).includes(j)) rows.push(slider("Zgięcie łokcia / kolana", pose.bend?.[j as (typeof LIMBS)[number]] ?? 0, -10, 150, 1, (v) => edit((cur) => setBendAt(cur, t, j as (typeof LIMBS)[number], v))));
    }
    const face = h("select", { onChange: (e) => { const v = (e.target as HTMLSelectElement).value; const r = insertKey(a, t); if (v) r.keys[r.index].pose.face = v as FaceExprId; else delete r.keys[r.index].pose.face; commit(c, r.keys, "Mina twarzy"); selKey = r.index; renderTimeline(); } },
      h("option", { value: "" }, "Bez zmiany miny"), ...FACE_EXPRS.map((f) => h("option", { value: f }, FACE_LABELS[f])));
    face.value = a.keyframes[here]?.pose.face ?? "";
    rows.push(h("label", {}, h("span", {}, "Mina (klatka)"), face));
    inspector.append(h("div", { class: "box" }, ...rows));
    }

  function renderSettings(a: AnimDef, c: Instance): HTMLElement {
    const set = (prop: string, v: unknown) => tree.setProp(c, prop, v as never);
    const nameIn = h("input", { type: "text", value: c.name, maxlength: 30, onChange: (e) => { const v = (e.target as HTMLInputElement).value.trim(); if (v) { tree.setName(c, v); renderTop(); } } });
    const dur = h("input", { type: "number", min: 0.1, max: 60, step: 0.1, value: a.duration, style: "width:80px", onChange: (e) => { const v = Math.min(60, Math.max(0.1, Number((e.target as HTMLInputElement).value) || 1)); tree.batch("Długość animacji", () => { set("Duration", v); commitQuiet(c, fitKeysToDuration(keysOf(c), v)); }); t = Math.min(t, v); renderTimeline(); refreshTime(); } });
    const speed = h("input", { type: "number", min: 0.25, max: 4, step: 0.05, value: a.speed ?? 1, style: "width:80px", onChange: (e) => set("Speed", Math.min(4, Math.max(0.25, Number((e.target as HTMLInputElement).value) || 1))) });
    const prio = h("select", { onChange: (e) => set("Priority", Number((e.target as HTMLSelectElement).value)) }, ...PRIORITIES.map((l, i) => h("option", { value: i }, l)));
    prio.value = String(a.priority ?? 2);
    const mask = new Set<string>(a.mask ?? []);
    const maskBox = h("div", { class: "row" }, ...JOINTS.map((j) => h("label", {}, h("input", { type: "checkbox", checked: mask.has(j), onChange: (e) => { const on = (e.target as HTMLInputElement).checked; if (on) mask.add(j); else mask.delete(j); set("Mask", JOINTS.filter((x) => mask.has(x))); } }), h("span", { style: "min-width:0" }, JOINT_LABELS[j]))));
    const check = (label: string, prop: string, val: boolean) => h("label", {}, h("input", { type: "checkbox", checked: val, onChange: (e) => set(prop, (e.target as HTMLInputElement).checked) }), h("span", {}, label));
    const weight = slider("Siła nadpisania", a.weight ?? 1, 0, 1, 0.05, (v) => set("Weight", v));
    return h("div", { class: "box" },
      h("label", {}, h("span", {}, "Nazwa"), nameIn),
      h("div", { class: "row" }, h("label", {}, h("span", {}, "Długość (s)"), dur), h("label", {}, h("span", {}, "Szybkość ×"), speed)),
      h("div", { class: "row" }, check("Płynnie (domyślne wygładzanie)", "Smooth", a.smooth), check("W menu emotek", "Emote", a.emote)),
      h("label", {}, h("span", {}, "Priorytet"), prio),
      weight,
      h("div", { class: "hint" }, "Maska: stawy, które animacja rusza (żaden zaznaczony = wszystkie z klatkami)"),
      maskBox,
    );
  }

  function renderAssign(c: Instance): HTMLElement {
    const rigs = allRigs(tree);
    const tools = tree.ofClass("Tool");
    const sel = ctx.selection.instances;
    const selRig = rigs.find((r) => sel.some((s) => s === r || tree.isDescendantOf(s, r)));
    const rigSel = h("select", {}, ...rigs.map((r) => h("option", { value: r.id }, r.name)));
    if (selRig) rigSel.value = selRig.id;
    const toolSel = h("select", {}, ...tools.map((x) => h("option", { value: x.id }, x.name)));
    const setRig = (prop: "IdleAnim" | "WalkAnim") => {
      const r = tree.get(rigSel.value);
      const hum = r && humanoidOf(r);
      if (!hum) return ctx.notify("Wstaw najpierw postać (panel „Postacie”)", "info");
      tree.setProp(hum, prop, c.id);
      ctx.notify(`„${c.name}” to teraz ${prop === "IdleAnim" ? "animacja stania" : "animacja chodzenia"} postaci ${r!.name}`, "good");
    };
    return h("div", { class: "box" },
      h("h4", {}, "Przypisz animację"),
      rigs.length ? h("div", { class: "row" }, rigSel, h("button", { onClick: () => setRig("IdleAnim") }, "Stanie"), h("button", { onClick: () => setRig("WalkAnim") }, "Chodzenie")) : h("div", { class: "hint" }, "Brak postaci w świecie"),
      tools.length ? h("div", { class: "row" }, toolSel, h("button", { onClick: () => { const x = tree.get(toolSel.value); if (x) { tree.setProp(x, "UseAnim", c.id); ctx.notify(`„${c.name}” to teraz ruch użycia narzędzia ${x.name}`, "good"); } } }, "Ruch użycia narzędzia")) : h("div", { class: "hint" }, "Brak narzędzi w grze"),
    );
  }

  function renderAll() {
    renderTop();
    const c = clip(), a = def();
    root.replaceChildren(top);
    if (!c || !a) {
      currentId = undefined;
      root.append(h("div", { class: "hint" }, "Wybierz animację albo utwórz nową z szablonu („Nowa animacja” to pusta). Animacje trafiają do ReplicatedStorage i działają w grze."), preview.canvas);
      applyPreview();
      return;
    }
    const left = h("div", {}, preview.canvas, renderSettings(a, c));
    const right = h("div", { style: "display:flex;flex-direction:column;gap:8px;min-width:0" }, renderTransport(a, c), tlBox, inspector, renderAssign(c));
    root.append(h("div", { class: "rg-split", style: "align-items:flex-start" }, left, right));
    renderTimeline();
    renderInspector();
    applyPreview();
    refreshTime();
  }

  // ---------- klawisze ----------
  root.addEventListener("keydown", (e) => {
    if ((e.target as HTMLElement).closest("input,select,textarea")) return;
    const c = clip();
    if (e.code === "Space") { e.preventDefault(); setPlaying(!playing); }
    else if ((e.code === "Delete" || e.code === "Backspace") && c && selKey >= 0) { commit(c, removeKey(keysOf(c), selKey), "Usuń klatkę"); selKey = -1; renderTimeline(); renderInspector(); }
  });

  // ---------- życie panelu ----------
  let grown = false;
  const sel0 = ctx.selection.instances.find((i) => i.className === "AnimationClip");
  currentId = sel0?.id ?? tree.ofClass("AnimationClip")[0]?.id;
  renderAll();
  const offSel = ctx.bus.on("selection", () => {
    const s = ctx.selection.instances.find((i) => i.className === "AnimationClip");
    if (s && s.id !== currentId) { currentId = s.id; t = 0; selKey = -1; renderAll(); }
    else if (!s) applyPreview();
  });
  const offBatch = ctx.bus.on("tree:batch", (e) => {
    if (e.origin === "local" && !e.changes.some((c) => c.t === "create" || c.t === "destroy")) return;
    if (e.changes.some((c) => c.t === "create" || c.t === "destroy" || c.t === "prop")) {
      if (currentId && !clip()) currentId = undefined;
      if (e.origin !== "local") renderAll();
    }
  });
  return {
    dispose() { cancelAnimationFrame(raf); offSel(); offBatch(); preview.dispose(); style.remove(); offCss(); root.remove(); },
    onShow() { if (!clip()) currentId = tree.ofClass("AnimationClip")[0]?.id; renderAll(); if (!grown) { grown = true; setTimeout(() => ensureBottomHeight(ctx.root, 440), 50); } },
  };
}
