// Apex: postać złożona z klocków (jak awatar Predatora). Animacje chodu, skoku, pływania i emotek liczone na bieżąco,
// twarz jako naklejka z płótna `drawFace`. Rysowana co klatkę przez renderer (bez własnych obiektów w scenie).
// Części, stawy i wymiary ciała opisuje shared/rig.ts (BodyDef); ręce i nogi mają po dwa segmenty zginane w łokciu i kolanie.
import type { Accessory, ActionAnim, AnimDef, Anim, Avatar, CharacterDef, Joint, Pose } from "../../../shared/types.ts";
import { AvatarAnimator, jointFiller, leftGrip, limbSegments, rigFrames, toolGrip, type PartFrame, type RigFrames } from "../engine/avatarAnim.ts";
import { heldItem, partLook, shrinkPart, type ActionClip, type HeldItem } from "../../../shared/toolAnim.ts";
import { toolParts, toolTipPoint } from "../../../shared/tools.ts";
import { bodyOf, CLASSIC_BODY, extraColor, LIMB_KEYS, visibleExtras, wearScale, type BodyDef, type BodyExtra, type LimbKey } from "../../../shared/rig.ts";
import { limbMidColor, splitLimbCanvas, type LimbLayout } from "../engine/limbSplit.ts";
import { UgcWear } from "./ugcWear.ts";
import { loadGlb, type GlbModel } from "./glb.ts";
import { drawFace } from "../engine/face.ts";
import { faceAnimatorFor, type FaceAnimator } from "../engine/faceAnim.ts";
import { clothCanvas } from "../engine/clothes.ts";
import { pendingTemplates, templateAtlases, whenTemplate } from "../engine/ugcCloth.ts";
import { findItem } from "../../../shared/catalog.ts";
import { rotationMatrix } from "../../../shared/physics.ts";
import { Wear } from "./wear.ts";
import { loadWear, wearReady } from "../engine/wearMesh.ts";
import { apply3, mul3, rotX, rotY, rotZ, type V3 } from "./math.ts";
import { rgb, type Renderer } from "./renderer.ts";
import { drawOutline, type Outline } from "./outline.ts";
import { clipAbove, dissolveLine, type Dissolve } from "./dissolve.ts";
import { cachedToolShape, drawTool, type PartView, type ToolLook } from "./toolModel.ts";
import { blendPose, posePieces, type Piece, type RagPiece } from "../../../shared/ragdollPose.ts";
import { GlbAnimator, pickClip } from "./glbAnim.ts";


type Rgb = [number, number, number];
const ID3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
interface ClothTex { tex: WebGLTexture; mode: number }
/** tekstury segmentów kończyny (ramię / przedramię) i kolor przegubu w zgięciu */
interface LimbTex { upper: ClothTex; lower: ClothTex; mid: Rgb | null }

const DEG = Math.PI / 180;
const euler = (x: number, y: number, z: number) => mul3(rotY(y), mul3(rotX(x), rotZ(z)));
let glbUid = 0;
/** model .glb jest ładowany raz na renderer i współdzielony: 50 postaci z tym samym modelem to jedna paczka instancji, a nie 50 osobnych */
interface SharedModel { uid: number; glb: GlbModel; tex: (WebGLTexture | null)[]; refs: number }
const sharedModels = new WeakMap<object, Map<string, Promise<SharedModel>>>();

/**
 * Tekstury twarzy współdzielone przez wszystkie postacie (klucz: twarz + klatka). Dwudziestu graczy z tą samą twarzą
 * to jedna tekstura, a klatki twarzy animowanych (mrugnięcie, usta...) rysują się raz i potem tylko się je wybiera.
 * Dawno nieużywane klatki są zwalniane.
 */
interface FaceEntry { tex: WebGLTexture; used: number }
const faceCaches = new WeakMap<object, Map<string, FaceEntry>>();
let faceCanvas: HTMLCanvasElement | null = null;
const FACE_CACHE_MAX = 160;
/** ile nowych klatek twarzy wolno narysować w jednej klatce gry (reszta czeka - nie ma zacięć przy wielu graczach) */
const FACE_BUDGET = 6;
let budgetFrame = -1;
let budgetLeft = FACE_BUDGET;

/** tekstura klatki `key` twarzy `face`; gdy limit rysowania w tej klatce się wyczerpał, poprzednia klatka `prev` (jeśli jeszcze jest) */
function faceTexture(r: Renderer, face: string, anim: FaceAnimator | null, key: string, prev: string): { tex: WebGLTexture; key: string } {
  let cache = faceCaches.get(r);
  if (!cache) faceCaches.set(r, (cache = new Map()));
  const now = performance.now();
  const frame = Math.floor(now / 16);
  if (frame !== budgetFrame) {
    budgetFrame = frame;
    budgetLeft = FACE_BUDGET;
  }
  for (const k of budgetLeft > 0 ? [key] : [key, prev]) {
    const hit = cache.get(k);
    if (hit) {
      hit.used = now;
      return { tex: hit.tex, key: k };
    }
  }
  budgetLeft--;
  faceCanvas ??= Object.assign(document.createElement("canvas"), { width: 128, height: 128 });
  drawFace(faceCanvas.getContext("2d")!, face, anim?.state);
  const tex = r.makeTexture(faceCanvas);
  cache.set(key, { tex, used: now });
  if (cache.size > FACE_CACHE_MAX) {
    // zwalniamy najdawniej używane klatki (nie te z ostatnich 2 s - mogą być w tej klatce na ekranie)
    const old = [...cache.entries()].filter(([, e]) => now - e.used > 2000).sort((a, b) => a[1].used - b[1].used);
    for (const [k, e] of old.slice(0, cache.size - FACE_CACHE_MAX + 24)) {
      r.deleteTexture(e.tex);
      cache.delete(k);
    }
  }
  return { tex, key };
}

export class ApexAvatar {
  x = 0; y = 0; z = 0; ry = 0;
  anim: Anim = "idle";
  /** skala całej postaci (postacie ze Studia) */
  scale = 1;
  visible = true;
  /** pierwsza osoba: bez głowy (twarz, włosy, czapka), reszta ciała widoczna */
  firstPerson = false;
  /** poza ustawiana z edytora animacji (zamiast zwykłej animacji) */
  previewPose: Pose | null = null;
  /** spełnia się, gdy model .glb postaci jest wczytany (od razu, gdy go nie ma) */
  modelReady: Promise<void> = Promise.resolve();
  private t = Math.random() * 10;
  private look!: Avatar;
  private colors: { head: Rgb; torso: Rgb; arms: Rgb; legs: Rgb } = { head: [1, 1, 1], torso: [1, 1, 1], arms: [1, 1, 1], legs: [1, 1, 1] };
  /** klucz klatki twarzy pokazanej ostatnio (tekstury są we wspólnej pamięci - nie zwalniamy ich sami) */
  private faceKey = "";
  /** klucz klatki, którą twarz chce teraz pokazać */
  private faceWant = "";
  private faceAnim: FaceAnimator | null = null;
  private faceId = "";
  /** poziom głosu 0..1 - porusza ustami twarzy animowanej */
  talk = 0;
  private wear: Wear | null = null;
  /**
   * koszulka i spodnie jako tekstury każdej bryły (null = sam kolor) i tryb tekstury w shaderze:
   * -2 tułów / -3 kończyna ze zwykłego ubrania, -5 atlas szablonu ubrania gracza (każda ręka i noga osobno)
   */
  private cloth: { torso: ClothTex | null } & Record<LimbKey, LimbTex | null> = { torso: null, la: null, ra: null, ll: null, rl: null };
  /** opis ciała (shared/rig.ts) */
  private body: BodyDef = CLASSIC_BODY;
  /** skala czapek / włosów (głowa) i plecaków (tułów) dla tego ciała */
  private wk = wearScale(CLASSIC_BODY);
  /** stałe elementy ciała (uszy, ogon, antena...) z kolorem i obrotem */
  private extras: (BodyExtra & { rgb: Rgb; R: number[] })[] = [];
  /** czapki, włosy i rzeczy na plecy zrobione przez graczy */
  private ugcWear: UgcWear | null = null;
  private flashUntil = 0;
  /** animacje ciała (wspólne z Babylonem) i wynikowe położenie brył */
  private animator: AvatarAnimator;
  private rig: RigFrames;
  private accessories: Accessory[] = [];
  /** model .glb postaci ze Studia */
  private modelDef: CharacterDef["model"] | null = null;
  private model: SharedModel | null = null;
  private modelKey = "";
  private modelToken = 0;
  private tool: ToolLook | null = null;
  /** punkty trzymanego przedmiotu (gryzienie, talerz w lewej dłoni) */
  private held: HeldItem | null = null;
  /** ile użyć zostało w trzymanym przedmiocie (jedzenie znika kęs po kęsie); null = nie wiadomo (pełny) */
  toolLeft: number | null = null;

  /** jasny kontur wokół ciała (null = bez), patrz outline.ts */
  outline: Outline | null = null;
  /** znikanie od stóp do głowy (null = cała postać), patrz dissolve.ts; działa dla postaci z klocków (bez modelu .glb) */
  dissolve: Dissolve | null = null;

  constructor(private r: Renderer, avatar: Avatar) {
    this.animator = new AvatarAnimator(this.t);
    this.rig = rigFrames(this.animator.pose);
    this.setLook(avatar);
  }

  setLook(a: Avatar) {
    this.look = a;
    this.body = bodyOf(a);
    this.animator.setBody(this.body);
    this.wk = wearScale(this.body);
    this.extras = visibleExtras(this.body, a).map((e) => ({ ...e, rgb: rgb(extraColor(e, a)), R: e.r ? euler(e.r[0] * DEG, e.r[1] * DEG, e.r[2] * DEG) : ID3 }));
    this.colors = { head: rgb(a.head), torso: rgb(a.torso), arms: rgb(a.arms), legs: rgb(a.legs) };
    if (a.face !== this.faceId) {
      this.faceId = a.face;
      this.faceAnim = faceAnimatorFor(a.face);
      this.faceKey = "";
      this.faceWant = this.faceAnim ? a.face + "|" + this.faceAnim.key : a.face;
    }
    this.freeCloth();
    const shirt = findItem(a.shirt ?? "none")?.cloth;
    const pants = findItem(a.pants ?? "none")?.cloth;
    // ubrania graczy (szablony): atlas na każdą bryłę; zwykłe ubrania - wspólne płótna tułowia / rękawa / nogawki
    const tpl = templateAtlases(a, shirt, pants);
    const procShirt = shirt && shirt.template === undefined ? shirt : null;
    const procPants = pants && pants.template === undefined ? pants : null;
    const mk = (c: HTMLCanvasElement, mode: number) => ({ tex: this.r.makeTexture(c), mode });
    // kończyna: płótno całej kończyny dzielimy na segmenty (łokieć / kolano w miejscu z opisu ciała)
    const limbTex = (c: HTMLCanvasElement, layout: LimbLayout, k: LimbKey): LimbTex => {
      const l = this.body.limbs[k];
      const frac = l.upper / l.size[1];
      const mode = layout === "sleeve" ? -3 : -5;
      return { upper: mk(splitLimbCanvas(c, layout, "upper", frac), mode), lower: mk(splitLimbCanvas(c, layout, "lower", frac), mode), mid: limbMidColor(c, layout, frac) };
    };
    const sleeveCv = procShirt ? clothCanvas("sleeve", procShirt, a.arms) : null;
    const legCv = procPants ? clothCanvas("leg", procPants, a.legs) : null;
    // zwykłe ubranie: ta sama tekstura na obie strony (gdy obie kończyny dzielą się w tym samym miejscu)
    const same = (x: LimbKey, y: LimbKey) => this.body.limbs[x].upper / this.body.limbs[x].size[1] === this.body.limbs[y].upper / this.body.limbs[y].size[1];
    const sleeve = sleeveCv ? limbTex(sleeveCv, "sleeve", "la") : null;
    const leg = legCv ? limbTex(legCv, "sleeve", "ll") : null;
    this.cloth = {
      torso: procShirt ? mk(clothCanvas("shirt", procShirt, a.arms), -2) : tpl?.torso ? mk(tpl.torso, -5) : null,
      la: sleeve ?? (tpl?.leftArm ? limbTex(tpl.leftArm, "atlas", "la") : null),
      ra: sleeveCv ? (same("la", "ra") ? sleeve : limbTex(sleeveCv, "sleeve", "ra")) : tpl?.rightArm ? limbTex(tpl.rightArm, "atlas", "ra") : null,
      ll: leg ?? (tpl?.leftLeg ? limbTex(tpl.leftLeg, "atlas", "ll") : null),
      rl: legCv ? (same("ll", "rl") ? leg : limbTex(legCv, "sleeve", "rl")) : tpl?.rightLeg ? limbTex(tpl.rightLeg, "atlas", "rl") : null,
    };
    // szablon jeszcze się wczytuje - po wczytaniu przebudowujemy tekstury (jeśli wygląd się nie zmienił)
    for (const id of pendingTemplates(shirt, pants))
      void whenTemplate(id).then((ok) => {
        if (ok && this.look === a && !this.disposed) this.setLook(a);
      });
    this.wear = new Wear(a);
    this.ugcWear = UgcWear.for(this.r, a, () => !this.disposed && this.look === a);
    if (!wearReady())
      void loadWear().then((ok) => {
        if (ok && this.look === a) this.wear = new Wear(a);
      });
  }

  get avatar() {
    return this.look;
  }

  /** dodatki doczepione do części ciała (postacie ze Studia) */
  setAccessories(list: Accessory[]) {
    this.accessories = list;
  }

  /** model 3D postaci (null = zwykłe klockowe ciało) */
  setModel(def: CharacterDef["model"] | null) {
    if (def && this.modelDef && this.modelDef.data === def.data) {
      this.modelDef = def;
      return;
    }
    this.modelDef = def;
    const token = ++this.modelToken;
    this.freeModel();
    this.modelReady = Promise.resolve();
    if (!def) return;
    let cache = sharedModels.get(this.r);
    if (!cache) sharedModels.set(this.r, (cache = new Map()));
    let pr = cache.get(def.data);
    if (!pr) {
      const loading = loadGlb(def.data).then((glb): SharedModel => {
        const uid = ++glbUid;
        const tex = glb.prims.map((p, i) => {
          if (p.skinned) this.r.registerSkinMesh(`glbs:${uid}:${i}`, p.mesh, p.skinned.joints, p.skinned.weights);
          else this.r.registerMesh(`glb:${uid}:${i}`, p.mesh);
          return p.image ? this.r.makeTexture(p.image) : null;
        });
        return { uid, glb, tex, refs: 0 };
      });
      pr = loading;
      cache.set(def.data, loading);
      loading.catch(() => cache!.delete(def.data));
    }
    const key = def.data;
    this.modelReady = pr.then((m) => {
      if (token !== this.modelToken) return;
      m.refs++;
      this.model = m;
      this.modelKey = key;
      this.glbAnim = m.glb.rig && m.glb.rig.clips.length + m.glb.rig.joints.length > 0 ? new GlbAnimator(m.glb) : null;
    }).catch((e) => console.warn("Nie udało się wczytać modelu postaci", e));
  }

  private freeModel() {
    const m = this.model;
    if (!m) return;
    this.model = null;
    this.glbAnim = null;
    if (--m.refs > 0) return;
    // ostatnia postać z tym modelem zniknęła - zwalniamy siatki i tekstury
    this.r.deleteMeshes(`glb:${m.uid}:`);
    this.r.deleteSkinMeshes(`glbs:${m.uid}:`);
    for (const t of m.tex) if (t) this.r.deleteTexture(t);
    sharedModels.get(this.r)?.delete(this.modelKey);
  }

  /** wygląd postaci ze Studia: kolory, skala, dodatki i model 3D */
  setCharacter(base: Avatar, c: CharacterDef | null) {
    this.setLook(c?.look ?? base);
    this.scale = c?.scale ?? 1;
    this.setAccessories(c?.accessories ?? []);
    this.setModel(c?.model ?? null);
  }

  /** animacja z edytora animacji (null = koniec) */
  playCustom(anim: AnimDef | null) {
    this.animator.playCustom(anim);
  }

  flash() {
    this.flashUntil = performance.now() + 140;
  }

  /** ruch narzędzia: gotowy albo podany wprost (własny ruch z edytora animacji); `left` = ile użyć zostało po tym użyciu */
  playAction(type: ActionAnim | null, clip?: ActionClip | null, key?: string, left?: number | null) {
    this.animator.playAction(type, clip, key);
    if (left !== undefined) this.toolLeft = left;
  }

  /** podgląd ruchu użycia w chwili q (edytor animacji); null = koniec */
  previewAction(clip: ActionClip | null, q = 0) {
    this.animator.previewAction(clip, q);
  }

  /** zakłada narzędzie do prawej ręki (null = puste ręce); części z `hand: "left"` trzyma lewa dłoń */
  setTool(def: ToolLook | null) {
    if (def !== this.tool) this.toolLeft = null;
    this.tool = def;
    this.held = def ? heldItem(toolParts(def), toolTipPoint(def)) : null;
    this.animator.setHeld(this.held);
  }

  /** samolot: pochylenie (nos w górę) i przechył (w prawo) w radianach; h = wysokość stóp nad osią obrotu (środkiem siedzenia) */
  tilt: { pitch: number; roll: number; h: number } | null = null;

  /** obrót całej postaci zwróconej w stronę `ry` */
  private rootRot(ry: number) {
    const t = this.tilt;
    if (!t) return rotY(ry);
    const k = 180 / Math.PI;
    return rotationMatrix(t.pitch * k, ry * k, t.roll * k);
  }

  /** bryła postaci w świecie (układ postaci -> świat: skala, obrót, położenie) */
  private toWorld(f: PartFrame, ry: number): { rot: number[]; pos: V3 } {
    const s = this.scale;
    const root = this.rootRot(ry);
    const h = this.tilt?.h ?? 0;
    const p = apply3(root, [f.p[0] * s, f.p[1] * s + h, f.p[2] * s]);
    return { rot: mul3(root, f.R), pos: [this.x + p[0], this.y - h + p[1], this.z + p[2]] };
  }

  /** jak wygląda każda część przedmiotu teraz: kęsy znikają w chwili gryza, zjadane maleje, kawałek na pałeczkach tylko w ruchu */
  private partView(): PartView {
    const st = this.animator.useState();
    const held = this.held;
    const s = { left: this.toolLeft, uses: this.tool?.uses, q: st ? st.q : null, bite: st?.bite ?? 0.5, take: st?.take ?? 0.5 };
    return (part) => {
      const look = partLook(part, s);
      if (!look.show) return null;
      if (look.k === 1 || !held) return {};
      return shrinkPart(part, look.k, held);
    };
  }

  /** położenie i obrót uchwytu narzędzia w świecie dla obrotu postaci `ry` (do liczenia początku strzału) */
  private toolFrame(ry: number) {
    // rączka w dłoni na końcu prawej ręki (za łokciem), obrót narzędzia z animacji (picie: przechylenie kubka do ust) - engine/avatarAnim.ts toolGrip
    const w = this.toWorld(toolGrip(this.rig.raf, this.animator.pose.tool, this.body), ry);
    return { pos: w.pos, rot: w.rot };
  }

  /** koniec lufy / ostrza w świecie, gdyby postać stała zwrócona w stronę `ry` (null = brak narzędzia) */
  toolTip(ry = this.ry): V3 | null {
    if (!this.tool) return null;
    const f = this.toolFrame(ry);
    const shape = cachedToolShape(this.tool);
    const t = apply3(f.rot, [shape.tip[0] * this.scale, shape.tip[1] * this.scale, shape.tip[2] * this.scale]);
    return [f.pos[0] + t[0], f.pos[1] + t[1], f.pos[2] + t[2]];
  }

  /** kolor skóry rąk (do rąk widocznych z pierwszej osoby) */
  armColor(): Rgb {
    return this.colors.arms;
  }

  /** punkt nad głową do nazwy gracza */
  headPoint(): V3 {
    // w ragdollu nick idzie za leżącą głową
    const h = this.rag?.head.p;
    if (h) return [h[0], h[1] + 1.4 * this.scale, h[2]];
    return [this.x, this.y + (this.body.height + 0.9) * this.scale, this.z];
  }

  private disposed = false;
  /** zwalnia tekstury ubrań (rękaw / nogawka zwykłego ubrania jest wspólna dla obu stron - usuwamy raz) */
  private freeCloth() {
    const seen = new Set<WebGLTexture>();
    const free = (c: ClothTex | null | undefined) => c && !seen.has(c.tex) && (seen.add(c.tex), this.r.deleteTexture(c.tex));
    free(this.cloth.torso);
    for (const k of LIMB_KEYS) (free(this.cloth[k]?.upper), free(this.cloth[k]?.lower));
    this.cloth = { torso: null, la: null, ra: null, ll: null, rl: null };
  }

  dispose() {
    this.disposed = true;
    this.freeCloth();
    this.modelToken++;
    this.freeModel();
  }

  /** skala i przesunięcie, przy których model ma wysokość zwykłej postaci i stoi na ziemi */
  fitModel(targetHeight = 5.2): { scale: number; y: number } | null {
    const g = this.model?.glb;
    if (!g) return null;
    const h = g.max[1] - g.min[1];
    if (!isFinite(h) || h <= 0) return null;
    const scale = targetHeight / h;
    return { scale, y: -g.min[1] * scale };
  }

  /** nazwy animacji zapisanych w zaimportowanym modelu (.glb) */
  get modelAnimations(): string[] {
    return this.model?.glb.rig?.clips.map((c) => c.name) ?? [];
  }

  /** która część ciała (albo dodatek na niej) leży pod promieniem; null = żadna */
  pickJoint(origin: V3, dir: V3): Joint | null {
    const s = this.scale;
    const B = this.body;
    const JOINT_OF: Record<LimbKey, Joint> = { la: "leftArm", ra: "rightArm", ll: "leftLeg", rl: "rightLeg" };
    /** [staw, układ, bryła (puste = tylko dodatki), które dodatki w tym układzie] */
    const parts: [Joint, PartFrame, V3 | null, (a: Accessory) => boolean][] = [
      ["head", this.rig.head, B.head, (a) => a.joint === "head"],
      ["torso", this.rig.torso, B.torso, (a) => a.joint === "torso"],
      ...limbSegments(this.rig, B).map((g): [Joint, PartFrame, V3, (a: Accessory) => boolean] => [JOINT_OF[g.limb], { R: g.R, p: g.p }, g.size, () => false]),
      ...LIMB_KEYS.flatMap((k): [Joint, PartFrame, null, (a: Accessory) => boolean][] => [
        [JOINT_OF[k], this.rig[k], null, (a) => a.joint === JOINT_OF[k] && a.y >= 0],
        [JOINT_OF[k], this.rig[(k + "f") as "laf"], null, (a) => a.joint === JOINT_OF[k] && a.y < 0],
      ]),
    ];
    let best: Joint | null = null;
    let bestT = Infinity;
    for (const [joint, f, size, accOk] of parts) {
      const w = this.toWorld(f, this.ry);
      // promień w układzie bryły (obrót odwracamy transpozycją)
      const m = w.rot;
      const inv = [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
      const o = apply3(inv, [origin[0] - w.pos[0], origin[1] - w.pos[1], origin[2] - w.pos[2]]);
      const d = apply3(inv, dir);
      const boxes: [V3, V3][] = size ? [[[0, 0, 0], size]] : [];
      for (const acc of this.accessories) if (accOk(acc)) boxes.push([[acc.x, acc.y, acc.z], [acc.sx, acc.sy, acc.sz]]);
      for (const [c, b] of boxes) {
        let near = 0, far = Infinity;
        for (let i = 0; i < 3; i++) {
          const half = (b[i] * s) / 2;
          const t0 = (c[i] * s - half - o[i]) / d[i], t1 = (c[i] * s + half - o[i]) / d[i];
          near = Math.max(near, Math.min(t0, t1));
          far = Math.min(far, Math.max(t0, t1));
        }
        if (near <= far && near < bestT) {
          bestT = near;
          best = joint;
        }
      }
    }
    return best;
  }

  /**
   * Układ, do którego są doczepione dodatki kończyny (postacie ze Studia): dodatek w górnej połowie jedzie z ramieniem / udem,
   * w dolnej - z przedramieniem / goleniem. Układ jest taki jak dawnej całej kończyny, więc stare dodatki są tam, gdzie były.
   */
  private accFrame(k: LimbKey, y: number, rig: Pick<RigFrames, LimbKey | "laf" | "raf" | "llf" | "rlf"> = this.rig): PartFrame {
    return y < 0 ? rig[(k + "f") as "laf"] : rig[k];
  }

  /** ostatnia poza ragdolla z serwera */
  ragTarget: number[] | null = null;
  private ragShown: number[] | null = null;
  private rag: Record<Piece, RagPiece> | null = null;
  /** gdzie leży ragdoll (głowa i tułów) - kamera idzie za nim; null = brak ragdolla */
  ragFocus(): { head: V3; torso: V3 } | null {
    return this.rag ? { head: this.rag.head.p, torso: this.rag.torso.p } : null;
  }
  /** animacje szkieletowe modelu .glb tej postaci (null = model bez szkieletu) */
  private glbAnim: GlbAnimator | null = null;

  update(dt: number) {
    this.t += dt;
    if (this.anim !== "dead" && this.anim !== "ragdoll") {
      this.ragTarget = this.ragShown = this.rag = null;
    } else if (this.ragTarget) {
      if (this.ragShown) blendPose(this.ragShown, this.ragTarget, 1 - Math.exp(-dt * 30));
      else this.ragShown = [...this.ragTarget];
      this.rag = posePieces(this.ragShown);
    }
    if (this.glbAnim) {
      this.glbAnim.play(pickClip(this.glbAnim.rig, this.anim));
      this.glbAnim.update(dt, this.anim === "walk" ? 1.15 : 1);
    }
    this.rig = rigFrames(this.animator.update(dt, this.anim, !!this.tool, this.previewPose), this.body);
    if (this.faceAnim?.update(dt, this.anim, this.talk, this.animator.face)) this.faceWant = this.faceId + "|" + this.faceAnim.key;
  }

  draw() {
    if (!this.visible) return;
    const r = this.r;
    const s = this.scale;
    const B = this.body;
    const flash = performance.now() < this.flashUntil;
    const tint = (c: Rgb): Rgb => (flash ? [Math.min(1, c[0] + 0.5), c[1] * 0.5, c[2] * 0.5] : c);
    const g = this.rig;
    const W = (f: PartFrame) => this.toWorld(f, this.ry);
    /** punkt w układzie stóp postaci (model .glb) */
    const bodyW = W(g.body);
    const place = (lx: number, ly: number, lz: number): V3 => {
      const p = apply3(bodyW.rot, [lx * s, ly * s, lz * s]);
      return [bodyW.pos[0] + p[0], bodyW.pos[1] + p[1], bodyW.pos[2] + p[2]];
    };
    const c = this.colors;
    const C = this.cloth;
    const fpv = this.firstPerson && !this.rag;
    const hidden = !!(this.modelDef?.hideBody && this.model) || (fpv && !!this.model);
    type WF = { rot: number[]; pos: V3 };
    const head = W(g.head), torso = W(g.torso);
    /** kończyny: układ całej kończyny i części za łokciem / kolanem (w świecie) */
    const limbs = {} as Record<LimbKey, { whole: PartFrame; fore: PartFrame }>;
    for (const k of LIMB_KEYS) limbs[k] = { whole: g[k], fore: g[(k + "f") as "laf"] };
    let headF: WF = head, torsoF: WF = torso;
    const rag = this.rag;
    /** w ragdollu kończyny są proste (fizyka zna całe kończyny), układy są już w świecie */
    let worldLimbs: Record<LimbKey, { whole: WF; fore: WF }> | null = null;
    if (rag) {
      torsoF = { rot: rag.torso.R, pos: rag.torso.p };
      headF = { rot: rag.head.R, pos: rag.head.p };
      worldLimbs = {} as Record<LimbKey, { whole: WF; fore: WF }>;
      for (const k of LIMB_KEYS) {
        const f = { rot: rag[k].R, pos: rag[k].p };
        worldLimbs[k] = { whole: f, fore: f };
      }
    }
    /** segment kończyny w świecie: środek przesunięty wzdłuż kończyny z jej układu */
    const segW = (k: LimbKey, seg: "upper" | "lower"): WF & { size: V3 } => {
      const d = B.limbs[k];
      const len = d.size[1];
      const off = seg === "upper" ? len / 2 - d.upper / 2 : len / 2 - d.upper - (len - d.upper) / 2;
      const f = worldLimbs ? worldLimbs[k][seg === "upper" ? "whole" : "fore"] : W(limbs[k][seg === "upper" ? "whole" : "fore"]);
      const o = apply3(f.rot, [0, off * s, 0]);
      return { rot: f.rot, pos: [f.pos[0] + o[0], f.pos[1] + o[1], f.pos[2] + o[2]], size: [d.size[0] * s, (seg === "upper" ? d.upper : len - d.upper) * s, d.size[2] * s] };
    };
    const segs = LIMB_KEYS.flatMap((k) => (["upper", "lower"] as const).map((seg) => ({ k, seg, ...segW(k, seg) })));
    const hr = headF.rot;
    // znikanie od stóp do głowy: linia cięcia od spodu nóg do czubka głowy, klocki przycinane w `box`
    const dis = this.dissolve && this.dissolve.k > 0 ? this.dissolve : null;
    if (dis && dis.k >= 1) return;
    const footY = Math.min(...segs.filter((x) => x.k === "ll" || x.k === "rl").map((x) => x.pos[1])) - 0.5 * s;
    const cutY = dis ? dissolveLine(footY, headF.pos[1] + (B.head[1] / 2) * s, dis.k) : -Infinity;
    const edgeCol = dis?.edge ? rgb(dis.edge) : null;
    const box = (shape: string, rot: number[], pos: V3, size: V3, color: Rgb, alpha = 1, mat = 0, tex: WebGLTexture | null = null, tile = 0) => {
      if (!dis) return r.drawBox(shape, rot, pos, size, color, alpha, mat, tex, tile);
      const cl = clipAbove(rot, pos, size, cutY);
      if (!cl) return;
      r.drawBox(shape, rot, cl.pos, cl.size, color, alpha, mat, tex, tile);
      if (cl.edge && edgeCol) r.drawBox("box", rot, cl.edge.pos, cl.edge.size, edgeCol, 1, 1);
    };
    /** głowa (twarz, włosy, czapka) jeszcze nad linią cięcia */
    const headOn = cutY < headF.pos[1] - 0.3 * s;
    const hs: V3 = [B.head[0] * s, B.head[1] * s, B.head[2] * s];
    const ts: V3 = [B.torso[0] * s, B.torso[1] * s, B.torso[2] * s];
    if (!hidden && this.outline && !fpv) {
      const part = (f: WF, size: V3) => {
        const cl = clipAbove(f.rot, f.pos, size, cutY);
        return cl ? [{ shape: "box", rot: f.rot, pos: cl.pos, size: cl.size }] : [];
      };
      drawOutline(
        r.drawOutlineBox && ((shape, rot, pos, size, color) => r.drawOutlineBox!(shape, rot, pos, size, rgb(color))),
        [...part(torsoF, ts), ...part(headF, hs), ...segs.flatMap((x) => part(x, x.size))],
        this.outline,
        s,
      );
    }
    if (!hidden) {
      box("box", torsoF.rot, torsoF.pos, ts, tint(C.torso ? [1, 1, 1] : c.torso), 1, 0, C.torso?.tex ?? null, C.torso?.mode ?? -2);
      if (!fpv) box("box", hr, headF.pos, hs, tint(c.head));
      if (!fpv && headOn) {
        // klatka twarzy ze wspólnej pamięci (gdy nowej nie zdążyliśmy narysować - zostaje poprzednia)
        const f = faceTexture(r, this.faceId, this.faceAnim, this.faceWant, this.faceKey);
        this.faceKey = f.key;
        const fo = apply3(hr, [0, 0, -(B.head[2] / 2 + 0.01) * s]);
        r.drawDecal(f.tex, hr, [headF.pos[0] + fo[0], headF.pos[1] + fo[1], headF.pos[2] + fo[2]], B.head[0] * 0.917 * s, B.head[1] * 0.917 * s);
      }
      for (const x of segs) {
        const ct = C[x.k];
        const t = ct?.[x.seg];
        const col = x.k === "la" || x.k === "ra" ? c.arms : c.legs;
        box("box", x.rot, x.pos, x.size, tint(t ? [1, 1, 1] : col), 1, 0, t?.tex ?? null, t?.mode ?? -3);
      }
      // przeguby w zgiętych łokciach i kolanach (bez ragdolla - tam kończyny są proste)
      if (!rag)
        for (const k of LIMB_KEYS) {
          const jf = jointFiller(g, k, this.animator.pose.bend[k], B);
          if (!jf) continue;
          const w = W(jf);
          const d = B.limbs[k].size;
          const col = this.cloth[k]?.mid ?? (k === "la" || k === "ra" ? c.arms : c.legs);
          box("box", w.rot, w.pos, [d[0] * 0.96 * s, Math.min(d[0], d[2]) * 0.96 * s, d[2] * 0.96 * s], tint(col));
        }
      // stałe elementy ciała: uszy, antena, rogi (przy głowie), ogon, kolce, szyja robota (przy tułowiu)
      for (const e of this.extras) {
        if (e.at === "head" && (fpv || !headOn)) continue;
        const f = e.at === "head" ? headF : torsoF;
        const o = apply3(f.rot, [e.p[0] * s, e.p[1] * s, e.p[2] * s]);
        box(e.shape, mul3(f.rot, e.R), [f.pos[0] + o[0], f.pos[1] + o[1], f.pos[2] + o[2]], [e.s[0] * s, e.s[1] * s, e.s[2] * s], tint(e.rgb), 1, e.neon ? 1 : 0);
      }
    }
    if (!hidden) {
      const wf = { headRot: hr, headPos: headF.pos, torsoRot: torsoF.rot, torsoPos: torsoF.pos, s, tint, time: this.t, hk: this.wk.head, tk: this.wk.torso };
      if (!fpv && headOn) this.wear?.draw(r, wf);
      // rzeczy zrobione przez graczy (czapka i włosy przy głowie, plecy przy tułowiu)
      this.ugcWear?.draw(r, wf, !fpv && headOn, box);
      const JOINT_LIMB: Partial<Record<Joint, LimbKey>> = { leftArm: "la", rightArm: "ra", leftLeg: "ll", rightLeg: "rl" };
      for (const a of this.accessories) {
        if (fpv && a.joint === "head") continue;
        const lk = JOINT_LIMB[a.joint];
        const f: WF = lk ? (worldLimbs ? worldLimbs[lk].whole : W(this.accFrame(lk, a.y))) : a.joint === "head" ? headF : torsoF;
        const lp = apply3(f.rot, [a.x * s, a.y * s, a.z * s]);
        box(a.shape, mul3(f.rot, euler(a.rx * DEG, a.ry * DEG, a.rz * DEG)), [f.pos[0] + lp[0], f.pos[1] + lp[1], f.pos[2] + lp[2]], [a.sx * s, a.sy * s, a.sz * s], tint(rgb(a.color)), 1, a.material === "neon" ? 1 : 0);
      }
    }
    const md = this.modelDef, mdl = this.model;
    if (md && mdl) {
      // model .glb: doczepiony do tułowia, przesunięty / obrócony / przeskalowany wg ustawień postaci
      const mr = mul3(bodyW.rot, rotY(md.ry * DEG));
      const base = place(md.x, md.y, md.z);
      const k = md.scale * s;
      const an = this.glbAnim;
      mdl.glb.prims.forEach((p, i) => {
        if (p.skinned && an) {
          // siatka ze skórą: macierz modelu (obrót * skala, położenie) i macierze kości
          const m = new Float32Array(16);
          m[0] = mr[0] * k; m[1] = mr[3] * k; m[2] = mr[6] * k;
          m[4] = mr[1] * k; m[5] = mr[4] * k; m[6] = mr[7] * k;
          m[8] = mr[2] * k; m[9] = mr[5] * k; m[10] = mr[8] * k;
          m[12] = base[0]; m[13] = base[1]; m[14] = base[2]; m[15] = 1;
          r.drawSkinned(`glbs:${mdl.uid}:${i}`, an.joints, m, tint(p.color), p.alpha, mdl.tex[i]);
          return;
        }
        if (an && !p.skinned) {
          // sztywna część przyczepiona do (animowanego) węzła: świat węzła -> układ lewoskrętny
          const W = an.world, o16 = p.node * 16;
          const Z = (a: number) => a;
          const w = [W[o16], W[o16 + 1], -W[o16 + 2], 0, W[o16 + 4], W[o16 + 5], -W[o16 + 6], 0, -W[o16 + 8], -W[o16 + 9], W[o16 + 10], 0, W[o16 + 12], W[o16 + 13], -W[o16 + 14], 1].map(Z);
          const sx = Math.hypot(w[0], w[1], w[2]) || 1, sy = Math.hypot(w[4], w[5], w[6]) || 1, sz = Math.hypot(w[8], w[9], w[10]) || 1;
          const rot = [w[0] / sx, w[4] / sy, w[8] / sz, w[1] / sx, w[5] / sy, w[9] / sz, w[2] / sx, w[6] / sy, w[10] / sz];
          const o = apply3(mr, [w[12] * k, w[13] * k, w[14] * k]);
          r.drawBox(`glb:${mdl.uid}:${i}`, mul3(mr, rot), [base[0] + o[0], base[1] + o[1], base[2] + o[2]], [sx * k, sy * k, sz * k], tint(p.color), p.alpha, 0, mdl.tex[i], -4);
          return;
        }
        const o = apply3(mr, [p.pos[0] * k, p.pos[1] * k, p.pos[2] * k]);
        r.drawBox(`glb:${mdl.uid}:${i}`, mul3(mr, p.rot), [base[0] + o[0], base[1] + o[1], base[2] + o[2]], [p.scale[0] * k, p.scale[1] * k, p.scale[2] * k], tint(p.color), p.alpha, 0, mdl.tex[i], -4);
      });
    }
    if (this.tool && !rag && !dis) {
      const f = this.toolFrame(this.ry);
      const shape = cachedToolShape(this.tool);
      const view = this.partView();
      drawTool(r, shape, f.rot, f.pos, s, (c) => tint(c), "right", view);
      // talerz / miska / kubełek w lewej dłoni (poziomo względem tułowia)
      if (this.held?.pick) {
        const lf = this.toWorld(leftGrip(this.rig, this.animator.pose.ltool, this.body), this.ry);
        drawTool(r, shape, lf.rot, lf.pos, s, (c) => tint(c), "left", view);
      }
    }
  }
}
