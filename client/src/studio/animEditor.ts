// Edytor animacji: postać na środku, suwaki obrotu stawów, oś czasu z klatkami kluczowymi.
// Z przedmiotem w ręce (jedzenie, napój) to edytor ruchu użycia: podgląd na postaci trzymającej prawdziwy przedmiot,
// obrót przedmiotów w obu dłoniach, sięganie do ust / talerza / drugą ręką, chwila gryza (kęs znika) - tak samo jak w grze.
import { ic } from "./glyphs.ts";
import { ApexAvatar } from "../apex/avatar.ts";
import { rgb } from "../apex/renderer.ts";
import { apexStage, orbitControls, orbitEye, type Orbit } from "../apex/stage.ts";
import { clonePose, JOINT_LABELS, samplePose } from "../../../shared/anim.ts";
import { DEFAULT_AVATAR } from "../../../shared/catalog.ts";
import type { AnimDef, CharacterDef, FaceExprId, Joint, JointRot, Pose, ToolDef } from "../../../shared/types.ts";
import type { PartMesh } from "../../../shared/meshes.ts";
import { animToClip, type ActionClip } from "../../../shared/toolAnim.ts";
import { registerWorldMeshes } from "../apex/worldMeshes.ts";
import { FACE_EXPRS, JOINTS } from "../../../shared/types.ts";
import type { LimbJoint } from "../../../shared/rig.ts";
import { publishAnimDialog } from "../ui/animPublisher.ts";
import { MAX_KEYFRAMES } from "../../../shared/world.ts";
import { ask, h, toast } from "../ui/dom.ts";

const round = (v: number, d = 100) => Math.round(v * d) / d;

/** miny twarzy do wyboru w klatce (widać je na twarzach animowanych) */
const FACE_LABELS: Record<FaceExprId, string> = { neutral: "Zwykła", happy: "Radosna", wink: "Oczko", wow: "Zdziwiona", calm: "Spokojna (oczy zamknięte)", zombie: "Zombie", ko: "Nokaut" };
const LIMB: Partial<Record<Joint, LimbJoint>> = { leftArm: "leftArm", rightArm: "rightArm", leftLeg: "leftLeg", rightLeg: "rightLeg" };

/** `tools` = przedmioty gry do podglądu w ręce, `tool` = przedmiot wybrany od razu (ruch użycia z edytora narzędzia), `meshes` = modele gry */
export function openAnimEditor(original: AnimDef, characters: CharacterDef[], onSave: (a: AnimDef) => void, opts: { publish?: boolean; tools?: ToolDef[]; tool?: ToolDef | null; meshes?: Record<string, PartMesh> } = {}) {
  const a: AnimDef = structuredClone(original);
  let dirty = false;
  let time = 0;
  let playing = false;
  let selKey: number | null = a.keyframes.length ? 0 : null;
  let joint: Joint | "y" | "item" = opts.tool ? "item" : "rightArm";
  let clipboard: Pose | null = null;
  // przedmiot w ręce (podgląd ruchu użycia): ruch liczony jak w grze, z sięganiem do ust i talerza
  const tools = opts.tools ?? (opts.tool ? [opts.tool] : []);
  let tool: ToolDef | null = opts.tool ?? null;
  let toolChanged = true;
  let clip: ActionClip | null = null;
  let clipSig = "";

  // ---------- podgląd 3D ----------
  const canvas = h("canvas", { class: "char-canvas" });
  const cam: Orbit = { alpha: -Math.PI / 2 - 0.5, beta: 1.2, radius: 15, target: [0, 2.8, 0], min: 5, max: 40 };
  const currentPose = (): Pose => (selKey !== null && !playing ? a.keyframes[selKey].pose : samplePose(a, time));
  let model!: ApexAvatar;
  const stage = apexStage(canvas, (r) => {
    r.setSky("#1f2129", null);
    r.setSunDir([0.3, 0.8, -0.6]);
    r.setLight(1.1, 0);
    r.extent = 12;
    r.followShadows([0, 2, 0]);
    // twarz animowana - widać miny ustawione w klatkach
    model = new ApexAvatar(r, { ...DEFAULT_AVATAR, face: "af-buddy" });
    // modele z gry (jedzenie z Blendera) używane przez przedmioty
    const used = new Set(tools.flatMap((t) => (t.parts ?? []).map((p) => p.mesh).filter(Boolean)));
    registerWorldMeshes(r, Object.fromEntries(Object.entries(opts.meshes ?? {}).filter(([id]) => used.has(id))));
    return (dt) => {
      if (playing) {
        time += dt;
        if (time >= a.duration) {
          if (a.loop) time %= a.duration;
          else {
            time = a.duration;
            playing = false;
            renderControls();
          }
        }
        renderPlayhead();
      }
      if (toolChanged) {
        toolChanged = false;
        model.setTool(tool);
      }
      if (tool) {
        // ruch użycia: ta sama droga co w grze (sięganie liczone dla ciała), kęs znika w chwili gryza
        const sig = JSON.stringify([a.keyframes, a.duration, a.bite, a.smooth, a.speed]);
        if (sig !== clipSig) ((clip = animToClip(a)), (clipSig = sig));
        model.previewPose = null;
        model.toolLeft = tool.uses ? tool.uses - 1 : null;
        model.previewAction(clip, time / a.duration);
      } else {
        model.previewAction(null);
        model.previewPose = currentPose();
      }
      model.update(dt);
      model.draw();
      // podłoga: płaski krążek
      r.drawBox("cylinder", [1, 0, 0, 0, 1, 0, 0, 0, 1], [0, -0.06, 0], [10, 0.1, 10], rgb("#2a2d35"));
      return { eye: orbitEye(cam), target: cam.target, fov: 0.8, near: 0.5, far: 120 };
    };
  });
  // kliknięcie w część ciała wybiera staw
  orbitControls(canvas, cam, (nx, ny) => {
    const ray = stage.pickRay(nx, ny);
    const j = ray && model.pickJoint(ray.origin, ray.dir);
    if (j) selectJoint(j);
  });

  // ---------- cofanie / ponawianie ----------
  const undoStack: string[] = [];
  const redoStack: string[] = [];
  let lastSnap = 0;
  const snapshot = () => JSON.stringify({ k: a.keyframes, sel: selKey });
  /** zapamiętuje stan przed zmianą; serię szybkich zmian (suwak, przeciąganie) łączy w jedną */
  function remember(force = false) {
    const now = performance.now();
    if (!force && now - lastSnap < 600) return;
    lastSnap = now;
    undoStack.push(snapshot());
    if (undoStack.length > 80) undoStack.shift();
    redoStack.length = 0;
  }
  function restore(from: string[], to: string[]) {
    const prev = from.pop();
    if (!prev) return toast("Nie ma czego cofnąć", "info");
    to.push(snapshot());
    const st = JSON.parse(prev) as { k: typeof a.keyframes; sel: number | null };
    a.keyframes = st.k;
    selKey = st.sel !== null && st.sel < a.keyframes.length ? st.sel : null;
    lastSnap = 0;
    dirty = true;
    renderTimeline();
  }

  // pozowanie myszką: przeciągnij część ciała w podglądzie (góra/dół = przód/tył, boki = na boki, Shift = obrót)
  let drag: { id: number; x: number; y: number; moved: boolean } | null = null;
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      if (e.button !== 0) return;
      const r = canvas.getBoundingClientRect();
      const ray = stage.pickRay((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
      const j = ray && model.pickJoint(ray.origin, ray.dir);
      if (!j) return;
      e.stopImmediatePropagation();
      canvas.setPointerCapture(e.pointerId);
      if (playing) ((playing = false), renderControls());
      selectJoint(j);
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    },
    { capture: true },
  );
  canvas.addEventListener("pointermove", (e) => {
    if (!drag || drag.id !== e.pointerId || typeof joint !== "string" || joint === "y" || joint === "item") return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    drag.x = e.clientX;
    drag.y = e.clientY;
    remember();
    const j = joint;
    editPose((p) => {
      const cur: JointRot = [...(p.joints[j] ?? [0, 0, 0])] as JointRot;
      if (e.shiftKey) cur[1] += dx * 0.7;
      else {
        cur[2] += dx * 0.7;
        cur[0] += dy * 0.7;
      }
      p.joints[j] = cur.map((v) => Math.max(-360, Math.min(360, Math.round(v)))) as JointRot;
    });
    renderJoints();
  });
  const endDrag = (e: PointerEvent) => {
    if (drag && drag.id === e.pointerId) drag = null;
  };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);

  // ---------- górny pasek ----------
  const name = h("input", { class: "script-name", value: a.name, maxLength: 30 });
  name.addEventListener("input", () => ((a.name = name.value.trim() || "Animacja"), (dirty = true)));
  const check = (label: string, get: () => boolean, set: (v: boolean) => void, title: string) => {
    const c = h("input", { type: "checkbox", checked: get() });
    c.addEventListener("change", () => {
      set(c.checked);
      dirty = true;
    });
    return h("label", { class: "top-check", title }, c, h("span", null, label));
  };
  const duration = h("input", { type: "number", min: "0.1", max: "60", step: "0.1", value: String(a.duration), class: "dur" });
  duration.addEventListener("change", () => {
    const d = Math.min(60, Math.max(0.1, Number(duration.value) || 1));
    a.duration = d;
    for (const k of a.keyframes) k.t = Math.min(k.t, d);
    time = Math.min(time, d);
    dirty = true;
    renderTimeline();
  });
  const charSel = h(
    "select",
    { title: "Na jakiej postaci pokazać animację" },
    h("option", { value: "" }, "Postać: domyślna"),
    characters.map((c) => h("option", { value: c.id }, "Postać: " + c.name)),
  );
  charSel.addEventListener("change", () => {
    model.setCharacter(DEFAULT_AVATAR, characters.find((c) => c.id === charSel.value) ?? null);
    toolChanged = true;
  });
  // przedmiot w ręce do podglądu ruchu użycia (jedzenie, napój)
  const toolSel = h(
    "select",
    { title: "Przedmiot w ręce: podgląd ruchu użycia (jedzenia) z prawdziwym przedmiotem", "aria-label": "Przedmiot w ręce" },
    h("option", { value: "" }, "Przedmiot: brak"),
    tools.map((t) => h("option", { value: t.id, selected: t.id === tool?.id }, `Przedmiot: ${t.icon ?? ""} ${t.name}`)),
  );
  toolSel.addEventListener("change", () => {
    tool = tools.find((t) => t.id === toolSel.value) ?? null;
    toolChanged = true;
    renderJoints();
  });

  // ---------- stawy i suwaki ----------
  const jointList = h("div", { class: "joint-list" });
  const sliders = h("div", { class: "joint-sliders" });
  function selectJoint(j: Joint | "y" | "item") {
    joint = j;
    renderJoints();
  }
  function editPose(fn: (p: Pose) => void) {
    remember();
    // edycja poza klatką tworzy nową klatkę w tym miejscu osi czasu
    if (selKey === null || Math.abs(a.keyframes[selKey].t - time) > 0.001) {
      if (a.keyframes.length >= MAX_KEYFRAMES) return toast(`Maksymalnie ${MAX_KEYFRAMES} klatek`, "error");
      const p = clonePose(samplePose(a, time));
      a.keyframes.push({ t: round(time), pose: p });
      a.keyframes.sort((x, y) => x.t - y.t);
      selKey = a.keyframes.findIndex((k) => k.pose === p);
      renderTimeline();
    }
    fn(a.keyframes[selKey!].pose);
    dirty = true;
  }
  /** suwak 0-1 / zakres z liczbą */
  function slider(label: string, value: number, min: number, max: number, step: number, set: (v: number) => void, fmt = (v: number) => v.toFixed(2)) {
    const val = h("b", null, fmt(value));
    const r = h("input", { type: "range", min: String(min), max: String(max), step: String(step), value: String(value) });
    r.addEventListener("input", () => {
      set(Number(r.value));
      val.textContent = fmt(Number(r.value));
    });
    return h("label", { class: "prop" }, h("span", null, label, " ", val), r);
  }
  /** ruch użycia przedmiotu: obroty przedmiotów, sięganie, chwila gryza */
  function itemControls(pose: Pose): (HTMLElement | string)[] {
    const rotRows = (title: string, key: "item" | "itemL") => {
      const cur: JointRot = pose[key] ?? [0, 0, 0];
      return [
        h("div", { class: "prop-group" }, title),
        ...["X (pochylenie)", "Y (obrót w bok)", "Z (przechył)"].map((n, i) =>
          slider(n, cur[i], -180, 180, 1, (v) => editPose((p) => {
            const r: JointRot = [...(p[key] ?? [0, 0, 0])] as JointRot;
            r[i] = v;
            p[key] = r;
          }), (v) => Math.round(v) + "°"),
        ),
      ];
    };
    const reach = pose.reach ?? {};
    const setReach = (k: "mouth" | "pick" | "hold", v: number) => editPose((p) => (p.reach = { ...p.reach, [k]: v }));
    const at = reach.mouthAt ?? [0, 0, 0];
    const setAt = (i: number, v: number) => editPose((p) => {
      const r: [number, number, number] = [...(p.reach?.mouthAt ?? [0, 0, 0])] as [number, number, number];
      r[i] = v;
      p.reach = { ...p.reach, mouthAt: r };
    });
    return [
      tool ? "" : h("p", { class: "muted", style: "font-size:12px;margin:4px 0" }, "Wybierz przedmiot pod podglądem (np. sushi), żeby zobaczyć ruch z prawdziwym jedzeniem."),
      h("div", { class: "prop-group" }, "Sięganie (liczone dla każdego ciała - jedzenie zawsze trafia do ust)"),
      slider("🍽 Do ust", reach.mouth ?? 0, 0, 1, 0.05, (v) => setReach("mouth", v)),
      slider("↕ Przy ustach: wyżej / niżej", at[1], -1, 1, 0.05, (v) => setAt(1, v)),
      slider("↔ Przy ustach: przed twarzą (−) / bliżej", at[2], -1.5, 0.3, 0.05, (v) => setAt(2, v)),
      slider("🥢 Nabierz z lewej dłoni (talerz, miska)", reach.pick ?? 0, 0, 1, 0.05, (v) => setReach("pick", v)),
      slider("🤲 Lewa dłoń na przedmiocie (oburącz)", reach.hold ?? 0, 0, 1, 0.05, (v) => setReach("hold", v)),
      ...rotRows("Obrót przedmiotu w prawej dłoni", "item"),
      ...rotRows("Obrót talerza / miski w lewej dłoni", "itemL"),
      h("div", { class: "row" },
        h("button", { class: "btn small primary", title: "W tej chwili kęs znika (gryz) - na osi czasu czerwona kreska", onClick: () => ((a.bite = Math.round(time * 100) / 100), (dirty = true), renderTimeline()) }, "🦷 Gryz tutaj (" + (a.bite ?? a.duration / 2).toFixed(2) + " s)"),
      ),
      h("p", { class: "muted", style: "font-size:12px;margin:4px 0" }, "W ruchu użycia „Tułów” zgina postać w pasie. Lewa ręka z talerzem trzyma go sama, dopóki nie dasz jej klatek."),
    ];
  }
  function renderJoints() {
    jointList.replaceChildren(
      ...JOINTS.map((j) =>
        h("button", { class: "seg-btn " + (joint === j ? "active" : ""), onClick: () => selectJoint(j) }, JOINT_LABELS[j]),
      ),
      h("button", { class: "seg-btn " + (joint === "y" ? "active" : ""), onClick: () => selectJoint("y") }, "Wysokość ciała"),
      h("button", { class: "seg-btn " + (joint === "item" ? "active" : ""), title: "Ruch użycia przedmiotu: obrót przedmiotów, sięganie do ust i talerza, chwila gryza", onClick: () => selectJoint("item") }, "🍽 Przedmiot"),
    );
    const pose = currentPose();
    if (joint === "item") {
      sliders.replaceChildren(...itemControls(pose));
      return;
    }
    if (joint === "y") {
      const v = pose.y ?? 0;
      const val = h("b", null, v.toFixed(2));
      const r = h("input", { type: "range", min: "-4", max: "4", step: "0.05", value: String(v) });
      r.addEventListener("input", () => {
        editPose((p) => (p.y = Number(r.value)));
        val.textContent = Number(r.value).toFixed(2);
      });
      sliders.replaceChildren(h("label", { class: "prop" }, h("span", null, "Góra / dół: ", val), r));
      return;
    }
    const j = joint;
    const rot: JointRot = pose.joints[j] ?? [0, 0, 0];
    const axisNames = ["X (przód / tył)", "Y (obrót w bok)", "Z (na boki)"];
    // łokieć / kolano: zgięcie w stopniach (0 = prosto)
    const lj = LIMB[j];
    const bendRow = () => {
      if (!lj) return "";
      const cur = pose.bend?.[lj] ?? 0;
      const val = h("b", null, Math.round(cur) + "°");
      const r = h("input", { type: "range", min: "0", max: "150", step: "1", value: String(cur) });
      r.addEventListener("input", () => {
        editPose((p) => (p.bend = { ...p.bend, [lj]: Number(r.value) }));
        val.textContent = r.value + "°";
      });
      return h("label", { class: "prop" }, h("span", null, (j === "leftArm" || j === "rightArm" ? "Zgięcie łokcia: " : "Zgięcie kolana: "), val), r);
    };
    // mina twarzy od tej klatki
    const faceSel = h(
      "select",
      { "aria-label": "Mina twarzy od tej klatki", onChange: (e: Event) => editPose((p) => {
        const v = (e.target as HTMLSelectElement).value as FaceExprId | "";
        if (v) p.face = v;
        else delete p.face;
      }) },
      h("option", { value: "", selected: !pose.face }, "Mina: bez zmian"),
      ...FACE_EXPRS.map((f) => h("option", { value: f, selected: pose.face === f }, "Mina: " + FACE_LABELS[f])),
    );
    sliders.replaceChildren(
      bendRow(),
      ...[0, 1, 2].map((i) => {
        const val = h("input", { type: "number", class: "deg", step: "1", value: String(Math.round(rot[i])) });
        const r = h("input", { type: "range", min: "-180", max: "180", step: "1", value: String(rot[i]) });
        const set = (v: number) =>
          editPose((p) => {
            const cur: JointRot = [...(p.joints[j] ?? [0, 0, 0])] as JointRot;
            cur[i] = v;
            p.joints[j] = cur;
          });
        r.addEventListener("input", () => {
          set(Number(r.value));
          val.value = r.value;
        });
        val.addEventListener("change", () => {
          const v = Math.max(-360, Math.min(360, Number(val.value) || 0));
          set(v);
          r.value = String(v);
        });
        return h("label", { class: "prop" }, h("span", null, axisNames[i]), h("div", { class: "row" }, r, val));
      }),
      h(
        "button",
        {
          class: "btn small",
          onClick: () => {
            editPose((p) => {
              delete p.joints[j];
              if (lj && p.bend) delete p.bend[lj];
            });
            renderJoints();
          },
        },
        "Wyzeruj " + JOINT_LABELS[j].toLowerCase(),
      ),
      h("label", { class: "prop" }, h("span", null, "Twarz (twarze animowane)"), faceSel),
    );
  }

  // ---------- oś czasu ----------
  const track = h("div", { class: "tl-track" });
  const playhead = h("div", { class: "tl-head" });
  const timeLabel = h("span", { class: "tl-time" });
  const keyTime = h("input", { type: "number", class: "dur", step: "0.05", min: "0" });
  keyTime.addEventListener("change", () => {
    if (selKey === null) return;
    const k = a.keyframes[selKey];
    k.t = Math.min(a.duration, Math.max(0, Number(keyTime.value) || 0));
    a.keyframes.sort((x, y) => x.t - y.t);
    selKey = a.keyframes.indexOf(k);
    time = k.t;
    dirty = true;
    renderTimeline();
  });
  const timeAt = (clientX: number) => {
    const r = track.getBoundingClientRect();
    return round(Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * a.duration);
  };
  /** przewijanie: przytrzymaj i przeciągaj po osi czasu */
  track.addEventListener("pointerdown", (e) => {
    if ((e.target as HTMLElement).classList.contains("tl-key")) return;
    track.setPointerCapture(e.pointerId);
    const scrub = (ev: PointerEvent) => {
      time = timeAt(ev.clientX);
      selKey = a.keyframes.findIndex((k) => Math.abs(k.t - time) < a.duration / 100);
      if (selKey < 0) selKey = null;
      playing = false;
      renderTimeline();
    };
    scrub(e);
    const up = () => {
      track.removeEventListener("pointermove", scrub);
      track.removeEventListener("pointerup", up);
    };
    track.addEventListener("pointermove", scrub);
    track.addEventListener("pointerup", up);
  });
  track.addEventListener("dblclick", (e) => {
    if ((e.target as HTMLElement).classList.contains("tl-key")) return;
    time = timeAt(e.clientX);
    if (a.keyframes.some((k) => Math.abs(k.t - time) < 0.001)) return;
    remember(true);
    editPose(() => {});
    renderTimeline();
  });
  function renderPlayhead() {
    playhead.style.left = (time / a.duration) * 100 + "%";
    timeLabel.textContent = time.toFixed(2) + " s / " + a.duration.toFixed(2) + " s";
  }
  function renderTimeline() {
    const ticks: HTMLElement[] = [];
    const step = a.duration <= 2 ? 0.25 : a.duration <= 6 ? 1 : 2;
    for (let t = 0; t <= a.duration + 1e-6; t += step)
      ticks.push(h("span", { class: "tl-tick", style: `left:${(t / a.duration) * 100}%` }, t.toFixed(step < 1 ? 2 : 0)));
    track.replaceChildren(
      ...ticks,
      ...a.keyframes.map((k, i) =>
        h("div", {
          class: "tl-key" + (i === selKey ? " active" : ""),
          style: `left:${(k.t / a.duration) * 100}%`,
          title: `Klatka ${i + 1} (${k.t.toFixed(2)} s)`,
          onPointerdown: (e: PointerEvent) => {
            e.stopPropagation();
            selKey = i;
            time = k.t;
            playing = false;
            renderTimeline();
            // przeciągnij klatkę, żeby zmienić jej czas
            const moving = a.keyframes[i];
            let started = false;
            const move = (ev: PointerEvent) => {
              if (!started) (remember(true), (started = true));
              moving.t = Math.max(0, Math.min(a.duration, timeAt(ev.clientX)));
              time = moving.t;
              dirty = true;
              const el = track.querySelectorAll<HTMLElement>(".tl-key")[a.keyframes.indexOf(moving)];
              if (el) el.style.left = (moving.t / a.duration) * 100 + "%";
              renderPlayhead();
            };
            const up = () => {
              window.removeEventListener("pointermove", move);
              window.removeEventListener("pointerup", up);
              if (!started) return;
              a.keyframes.sort((x, y) => x.t - y.t);
              selKey = a.keyframes.indexOf(moving);
              renderTimeline();
            };
            window.addEventListener("pointermove", move);
            window.addEventListener("pointerup", up);
          },
        }),
      ),
      playhead,
      // chwila gryza (ruch użycia przedmiotu): kęs znika
      tool || a.bite !== undefined
        ? h("div", { class: "tl-bite", title: "Gryz (kęs znika)", style: `position:absolute;top:0;bottom:0;width:3px;margin-left:-1px;background:#ff4d4d;pointer-events:none;left:${((a.bite ?? a.duration / 2) / a.duration) * 100}%` })
        : "",
    );
    keyTime.disabled = selKey === null;
    keyTime.value = selKey === null ? "" : String(a.keyframes[selKey].t);
    renderPlayhead();
    renderJoints();
    renderControls();
  }
  const playBtn = h("button", { class: "btn small" });
  function renderControls() {
    playBtn.textContent = playing ? "Pauza" : "Odtwórz";
  }
  playBtn.addEventListener("click", () => {
    playing = !playing;
    if (playing) {
      selKey = null;
      if (time >= a.duration) time = 0;
    }
    renderTimeline();
  });

  // ---------- okno ----------
  const overlay = h("div", { class: "script-editor anim-editor" });
  const close = async (save: boolean) => {
    if (save) {
      if (a.keyframes.length === 0) return toast("Dodaj co najmniej jedną klatkę", "error");
      onSave(a);
    } else if (dirty && !(await ask("Zamknąć bez zapisywania animacji?", "Zamknij", "Wróć", true))) return;
    window.removeEventListener("keydown", onKey);
    model.dispose();
    stage.dispose();
    overlay.remove();
  };
  overlay.append(
    h(
      "div",
      { class: "script-top" },
      h("span", { class: "badge" }, "Animacja"),
      name,
      h("label", { class: "top-check", title: "Długość animacji w sekundach" }, h("span", null, "Długość"), duration, h("span", null, "s")),
      check("Pętla", () => a.loop, (v) => (a.loop = v), "Animacja powtarza się w kółko"),
      check("Płynnie", () => a.smooth, (v) => (a.smooth = v), "Łagodne przejścia między klatkami"),
      check("Emotka", () => a.emote, (v) => (a.emote = v), "Gracze mogą ją włączyć z menu emotek w grze"),
      h("label", { class: "top-check", title: "Prędkość odtwarzania: 1 = normalnie" }, h("span", null, "Tempo"), h("input", { type: "number", min: "0.25", max: "4", step: "0.25", value: String(a.speed ?? 1), style: "width:54px", onChange: (e: Event) => ((a.speed = Math.min(4, Math.max(0.25, Number((e.target as HTMLInputElement).value) || 1))), a.speed === 1 && delete a.speed, (dirty = true)) })),
      h("label", { class: "top-check", title: "Jak mocno animacja nadpisuje chodzenie / stanie (1 = w pełni, mniej = miesza się z ruchem postaci)" }, h("span", null, "Siła"), h("input", { type: "number", min: "0", max: "1", step: "0.1", value: String(a.weight ?? 1), style: "width:54px", onChange: (e: Event) => ((a.weight = Math.min(1, Math.max(0, Number((e.target as HTMLInputElement).value)))), (a.weight >= 1 || Number.isNaN(a.weight)) && delete a.weight, (dirty = true)) })),
      h(
        "label",
        { class: "top-check", title: "Priorytet: niski = animacja jest pod zamachem i strzałem narzędzia; wysoki = je nadpisuje" },
        h("span", null, "Priorytet"),
        h(
          "select",
          { onChange: (e: Event) => ((a.priority = Number((e.target as HTMLSelectElement).value)), a.priority === 2 && delete a.priority, (dirty = true)) },
          ...([[0, "Niski (pod narzędziem)"], [1, "Średni (pod narzędziem)"], [2, "Zwykły"], [3, "Wysoki"]] as const).map(([v, n]) => h("option", { value: String(v), selected: (a.priority ?? 2) === v }, n)),
        ),
      ),
      h(
        "label",
        { class: "top-check", title: "Które części ciała rusza animacja; reszta zostaje w ruchu bazowym (np. tylko ręce przy chodzeniu)" },
        h("span", null, "Rusza"),
        h(
          "select",
          {
            onChange: (e: Event) => {
              const v = (e.target as HTMLSelectElement).value;
              const sets: Record<string, Joint[] | undefined> = { "": undefined, upper: ["head", "leftArm", "rightArm"], arms: ["leftArm", "rightArm"], legs: ["leftLeg", "rightLeg"] };
              const m = sets[v];
              if (m) a.mask = m;
              else delete a.mask;
              dirty = true;
            },
          },
          ...([["", "Tam, gdzie są klatki"], ["upper", "Górna część (głowa i ręce)"], ["arms", "Tylko ręce"], ["legs", "Tylko nogi"]] as const).map(([v, n]) =>
            h("option", { value: v, selected: v === "" ? !a.mask : v === "upper" ? a.mask?.length === 3 : v === "arms" ? a.mask?.length === 2 && a.mask.includes("leftArm") : a.mask?.length === 2 && a.mask.includes("leftLeg") }, n),
          ),
        ),
      ),
      h("div", { class: "spacer" }),
      opts.publish === false ? "" : h("button", { class: "btn", title: "Sprzedawaj tę animację w sklepie z awatarami (po sprawdzeniu przez moderację)", onClick: () => (a.keyframes.length ? publishAnimDialog(a) : toast("Dodaj klatki", "error")) }, "💃 Opublikuj w sklepie"),
      h("button", { class: "btn", onClick: () => close(false) }, "Anuluj"),
      h("button", { class: "btn primary", onClick: () => close(true) }, ic("check", 14), "Gotowe"),
    ),
    h(
      "div",
      { class: "script-body" },
      h(
        "div",
        { class: "char-preview" },
        canvas,
        h("div", { class: "char-anim" }, charSel, toolSel, h("span", { class: "muted" }, "Przeciągnij część ciała, żeby ją obrócić (Shift = obrót w bok). Spacja = odtwórz, K = klatka, Ctrl+Z = cofnij, dwuklik na osi = nowa klatka")),
      ),
      h("div", { class: "char-panel" }, h("h3", null, "Staw"), jointList, sliders),
    ),
    h(
      "div",
      { class: "timeline" },
      h(
        "div",
        { class: "tl-controls" },
        playBtn,
        h("button", { class: "btn small", onClick: () => ((time = 0), (playing = false), (selKey = a.keyframes.findIndex((k) => k.t === 0)), selKey < 0 && (selKey = null), renderTimeline()) }, "⏮"),
        h(
          "button",
          {
            class: "btn small primary",
            onClick: () => {
              if (a.keyframes.some((k) => Math.abs(k.t - time) < 0.001)) return toast("Tu już jest klatka", "info");
              editPose(() => {});
              renderTimeline();
            },
          },
          "+ Klatka",
        ),
        h(
          "button",
          {
            class: "btn small",
            onClick: () => {
              if (selKey === null) return toast("Wybierz klatkę na osi czasu", "info");
              a.keyframes.splice(selKey, 1);
              selKey = null;
              dirty = true;
              renderTimeline();
            },
          },
          ic("trash", 14), "Usuń klatkę",
        ),
        h("button", { class: "btn small", title: "Ctrl+Z", onClick: () => restore(undoStack, redoStack) }, "↶ Cofnij"),
        h("button", { class: "btn small", title: "Ctrl+Y", onClick: () => restore(redoStack, undoStack) }, "↷ Ponów"),
        h("button", { class: "btn small", onClick: () => ((clipboard = clonePose(currentPose())), toast("Skopiowano pozę", "good")) }, "Kopiuj pozę"),
        h(
          "button",
          {
            class: "btn small",
            title: "Zamienia lewą stronę z prawą (np. machanie lewą ręką zamiast prawą)",
            onClick: () => {
              const src = clonePose(currentPose());
              const swap: Record<string, Joint> = { leftArm: "rightArm", rightArm: "leftArm", leftLeg: "rightLeg", rightLeg: "leftLeg" };
              editPose((p) => {
                const out: Pose["joints"] = {};
                for (const j of JOINTS) {
                  const rot = src.joints[j];
                  if (!rot) continue;
                  const mirrored: JointRot = [rot[0], -rot[1], -rot[2]];
                  out[swap[j] ?? j] = mirrored;
                }
                p.joints = out;
                // łokcie i kolana też na drugą stronę
                if (src.bend) p.bend = Object.fromEntries(Object.entries(src.bend).map(([k, v]) => [swap[k] ?? k, v]));
              });
              renderTimeline();
            },
          },
          "Odbij L↔P",
        ),
        h(
          "button",
          {
            class: "btn small",
            title: "Zeruje wszystkie stawy w tej klatce",
            onClick: () => {
              remember(true);
              editPose((p) => ((p.joints = {}), (p.y = 0), delete p.bend));
              renderTimeline();
            },
          },
          "Wyzeruj pozę",
        ),
        h(
          "button",
          {
            class: "btn small",
            onClick: () => {
              if (!clipboard) return toast("Najpierw skopiuj pozę", "info");
              const c = clonePose(clipboard);
              editPose((p) => ((p.joints = c.joints), (p.y = c.y), c.bend ? (p.bend = c.bend) : delete p.bend, c.face ? (p.face = c.face) : delete p.face));
              renderTimeline();
            },
          },
          "Wklej pozę",
        ),
        h("label", { class: "top-check" }, h("span", null, "Czas klatki"), keyTime),
        timeLabel,
      ),
      track,
    ),
  );
  document.body.append(overlay);
  const onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT") return;
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && e.key.toLowerCase() === "z") (e.preventDefault(), e.shiftKey ? restore(redoStack, undoStack) : restore(undoStack, redoStack));
    else if (ctrl && e.key.toLowerCase() === "y") (e.preventDefault(), restore(redoStack, undoStack));
    else if (ctrl && e.key.toLowerCase() === "c") ((clipboard = clonePose(currentPose())), toast("Skopiowano pozę", "good"));
    else if (ctrl && e.key.toLowerCase() === "v" && clipboard) {
      const c = clonePose(clipboard);
      editPose((p) => ((p.joints = c.joints), (p.y = c.y), c.bend ? (p.bend = c.bend) : delete p.bend, c.face ? (p.face = c.face) : delete p.face));
      renderTimeline();
    } else if (e.key === " ") (e.preventDefault(), playBtn.click());
    else if (e.key.toLowerCase() === "k" && !a.keyframes.some((k) => Math.abs(k.t - time) < 0.001)) (remember(true), editPose(() => {}), renderTimeline());
    else if (e.key === "Delete" && selKey !== null) {
      remember(true);
      a.keyframes.splice(selKey, 1);
      selKey = null;
      dirty = true;
      renderTimeline();
    } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      time = round(Math.max(0, Math.min(a.duration, time + (e.key === "ArrowLeft" ? -0.05 : 0.05) * (e.shiftKey ? 5 : 1))));
      playing = false;
      selKey = a.keyframes.findIndex((k) => Math.abs(k.t - time) < 0.001);
      if (selKey < 0) selKey = null;
      renderTimeline();
    }
  };
  window.addEventListener("keydown", onKey);
  renderTimeline();
}
