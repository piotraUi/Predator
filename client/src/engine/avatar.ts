// Klockowa postać gracza: głowa, tułów, ręce i nogi z łokciami i kolanami, czapka i twarz.
// Części, stawy i wymiary ciała opisuje shared/rig.ts (BodyDef) - ten sam opis rysuje Apex (apex/avatar.ts).
import {
  AbstractMesh,
  CreateBoxVertexData,
  AnimationGroup,
  Color3,
  DynamicTexture,
  ImportMeshAsync,
  Mesh,
  MeshBuilder,
  Scene,
  StandardMaterial,
  TransformNode,
  Vector3,
  Vector4,
  VertexBuffer,
  type ShadowGenerator,
} from "@babylonjs/core";
import type { ActionAnim, AnimDef, Anim, Avatar, CharacterDef, Joint, Pose, ToolDef } from "../../../shared/types.ts";
import { AvatarAnimator, HOLD, type Rot3 } from "./avatarAnim.ts";
import { bendSign, bodyOf, extraColor, LIMB_KEYS, visibleExtras, wearScale, type BodyDef, type LimbKey } from "../../../shared/rig.ts";
import { limbMidColor, splitLimbCanvas, type LimbLayout } from "./limbSplit.ts";
import { buildUgcWear } from "./ugcWearBabylon.ts";
import { onUgcItemLoaded } from "./ugcItems.ts";
import { hexColor } from "./color.ts";
import { drawFace } from "./face.ts";
import { faceAnimatorFor, type FaceAnimator } from "./faceAnim.ts";
import { clothCanvas } from "./clothes.ts";
import { pendingTemplates, templateAtlases, whenTemplate } from "./ugcCloth.ts";
import { atlasUV, boxFaceUV } from "../../../shared/ugcCloth.ts";
import { buildAcc, buildBack, buildHat, buildNeck, hatHairCut } from "./wearables.ts";
import { buildHair, hairFit } from "./hair.ts";
import { loadWear, wearReady } from "./wearMesh.ts";
import { babylonHair, babylonHat, babylonItem } from "./wearBabylon.ts";
import { findItem } from "../../../shared/catalog.ts";
import { buildToolModel, type ToolModelNode } from "./toolModels.ts";
import { heldItem, partLook, shrinkPart, type ActionClip, type HeldItem } from "../../../shared/toolAnim.ts";
import { toolParts, toolTipPoint } from "../../../shared/tools.ts";
import { createWedge } from "./world.ts";

const DEG = Math.PI / 180;

/** bryła o kształcie dodatku (klocek, kula, walec, klin) o wymiarach 1 - skalowana przez `scaling` */
function shapeMesh(shape: string, name: string, scene: Scene): Mesh {
  return shape === "sphere"
    ? MeshBuilder.CreateSphere(name, { diameter: 1, segments: 12 }, scene)
    : shape === "cylinder"
      ? MeshBuilder.CreateCylinder(name, { diameter: 1, height: 1, tessellation: 16 }, scene)
      : shape === "wedge"
        ? createWedge(name, scene)
        : MeshBuilder.CreateBox(name, { size: 1 }, scene);
}

function mat(scene: Scene, color: string | Color3, emissive = false) {
  const m = new StandardMaterial("av", scene);
  const c = typeof color === "string" ? hexColor(color) : color;
  m.diffuseColor = c;
  m.specularColor = new Color3(0.15, 0.15, 0.15);
  if (emissive) {
    m.emissiveColor = c;
    m.disableLighting = true;
  }
  return m;
}


/** kończyna: staw u nasady, segment górny, łokieć / kolano z segmentem dolnym, przegub wypełniający zgięcie */
interface Limb {
  pivot: TransformNode;
  upper: Mesh;
  elbow: TransformNode;
  lower: Mesh;
  filler: Mesh;
  /** układ całej prostej kończyny (środek) - dodatki z górnej połowy */
  ref: TransformNode;
  /** to samo za łokciem / kolanem - dodatki z dolnej połowy, dłoń z narzędziem */
  foreRef: TransformNode;
}

/** Postać złożona z klocków. Pozycja = środek stóp. */
export class AvatarModel {
  readonly root: TransformNode;
  /** całe ciało: przesunięcie, obrót wokół środka ciężkości i skala postaci */
  private body: TransformNode;
  /** układ stóp wewnątrz `body` (przesunięty o oś obrotu) */
  private inner: TransformNode;
  /** górna połowa ciała zginana w pasie */
  private upper: TransformNode;
  private neck: TransformNode;
  private animator = new AvatarAnimator(Math.random() * 10);
  private head!: Mesh;
  private torso!: Mesh;
  private limbs!: Record<LimbKey, Limb>;
  private facePlane!: Mesh;
  /** opis ciała (shared/rig.ts) */
  private bodyDef!: BodyDef;
  /** węzły czapek / włosów (przy głowie) i plecaków / szyi (przy tułowiu), przeskalowane do brył tego ciała (shared/rig.ts wearScale) */
  private headWear!: TransformNode;
  private torsoWear!: TransformNode;
  /** stałe elementy ciała (uszy, ogon, antena...) i ich materiały */
  private extraMeshes: Mesh[] = [];
  private extraMats: StandardMaterial[] = [];
  /** materiały przegubów w łokciach i kolanach */
  private fillerMats: StandardMaterial[] = [];
  /** czapki / włosy / plecy graczy (klocki i siatki) */
  private ugcNode: TransformNode | null = null;
  private ugcOff: (() => void) | null = null;
  private allMeshes: Mesh[] = [];
  private hatNode: TransformNode | null = null;
  private hairNode: TransformNode | null = null;
  private backNode: TransformNode | null = null;
  private neckNode: TransformNode | null = null;
  private accNode: TransformNode | null = null;
  private spinning: Mesh[] = [];
  private look: Avatar | null = null;
  private clothTex: DynamicTexture[] = [];
  private faceTex: DynamicTexture;
  /** twarz animowana (null = zwykła, nieruchoma) */
  private faceAnim: FaceAnimator | null = null;
  private faceId = "";
  /** poziom głosu 0..1 - porusza ustami twarzy animowanej (czat głosowy, podgląd w szatni) */
  talk = 0;
  private t = 0;
  private dead = false;
  private debris: { mesh: Mesh; v: Vector3; spin: Vector3 }[] = [];
  private bodyMats: StandardMaterial[] = [];
  /** UV brył: zwykłe (płótna clothCanvas) i atlasu 3x2 szablonu ubrania gracza (shared/ugcCloth.ts) */
  private uvSets = new Map<Mesh, { normal: Float32Array; atlas: Float32Array }>();
  private flashT = 0;
  private tool: ToolModelNode | null = null;
  private accessories: TransformNode[] = [];
  private model: { root: TransformNode; groups: AnimationGroup[]; playing: AnimationGroup | null; data: string } | null = null;
  /** kończy się, gdy model .glb jest wczytany (albo go nie ma) */
  modelReady: Promise<void> = Promise.resolve();
  private modelToken = 0;
  private bodyHidden = false;
  /** poza ustawiona na sztywno (podgląd w edytorze animacji) */
  previewPose: Pose | null = null;
  anim: Anim = "idle";

  constructor(
    private scene: Scene,
    avatar: Avatar,
    private shadows?: ShadowGenerator | null,
    /** czy da się w postać wycelować (inni gracze) */
    private pickable = false,
  ) {
    this.root = new TransformNode("avatar", scene);
    this.body = new TransformNode("body", scene);
    this.body.parent = this.root;
    this.inner = new TransformNode("bodyInner", scene);
    this.inner.parent = this.body;
    this.upper = new TransformNode("upper", scene);
    this.upper.parent = this.inner;
    this.upper.position.y = 2;
    this.neck = new TransformNode("neck", scene);
    this.neck.parent = this.upper;
    this.neck.position.y = 2;

    this.faceTex = new DynamicTexture("face", { width: 128, height: 128 }, scene, true);
    this.faceTex.hasAlpha = true;
    this.buildBody(bodyOf(avatar));
    this.setAvatar(avatar);
  }

  /** buduje bryły ciała z opisu (shared/rig.ts); przy zmianie typu ciała stare bryły są usuwane */
  private buildBody(def: BodyDef) {
    const scene = this.scene;
    this.bodyDef = def;
    this.animator.setBody(def);
    // głowa zostaje tym samym obiektem (nazwa gracza i pasek życia są do niej przypięte) - zmieniamy tylko jej bryłę
    for (const c of this.head?.getChildren() ?? []) c.dispose();
    for (const m of this.allMeshes) if (m !== this.head) m.dispose();
    if (this.limbs) for (const l of Object.values(this.limbs)) l.pivot.dispose(false, true);
    this.uvSets.clear();
    this.upper.position.set(def.waist[0], def.waist[1], def.waist[2]);
    this.neck.position.set(def.neck[0] - def.waist[0], def.neck[1] - def.waist[1], def.neck[2] - def.waist[2]);
    // układ płótna opisany przy clothCanvas: przód i tył (nadruk), boki, wierzch i spód (ten sam układ co w Apexie)
    // wrap: boki pudełka mają teksturę pionowo (bez tego Babylon obraca ją o 90° i wzór nie pasuje)
    const front = new Vector4(0, 1 / 3, 0.5, 1), side = new Vector4(0.625, 1 / 3, 0.875, 1);
    const top = new Vector4(0.5, 0, 1, 1 / 3), bottom = new Vector4(0, 0, 0.5, 1 / 3);
    const [tw, th, td] = def.torso;
    this.torso = MeshBuilder.CreateBox("torso", { width: tw, height: th, depth: td, wrap: true, faceUV: [front, front, side, side, top, bottom] }, scene);
    this.torso.parent = this.upper;
    this.torso.position.set(def.torsoCenter[0] - def.waist[0], def.torsoCenter[1] - def.waist[1], def.torsoCenter[2] - def.waist[2]);

    if (this.head) CreateBoxVertexData({ width: def.head[0], height: def.head[1], depth: def.head[2] }).applyToMesh(this.head);
    else this.head = MeshBuilder.CreateBox("head", { width: def.head[0], height: def.head[1], depth: def.head[2] }, scene);
    this.head.parent = this.neck;
    this.head.position.y = def.headUp;

    // twarz jako przezroczysta płaszczyzna przed głową (przód postaci = -z)
    const faceMat = new StandardMaterial("faceMat", scene);
    faceMat.diffuseTexture = this.faceTex;
    faceMat.useAlphaFromDiffuseTexture = true;
    faceMat.specularColor = Color3.Black();
    const facePlane = MeshBuilder.CreatePlane("facePlane", { width: def.head[0] * 0.917, height: def.head[1] * 0.917 }, scene);
    facePlane.parent = this.head;
    facePlane.position.z = -(def.head[2] / 2 + 0.01);
    facePlane.material = faceMat;
    facePlane.isPickable = false;
    this.facePlane = facePlane;
    // rzeczy zrobione do klasycznej głowy 1.2³ i tułowia 2×2×1 - skalowane do brył tego ciała
    const wk = wearScale(def);
    this.headWear = new TransformNode("headWear", scene);
    this.headWear.parent = this.head;
    this.headWear.scaling.set(wk.head[0], wk.head[1], wk.head[2]);
    this.torsoWear = new TransformNode("torsoWear", scene);
    this.torsoWear.parent = this.torso;
    this.torsoWear.scaling.set(wk.torso[0], wk.torso[1], wk.torso[2]);
    this.extraMeshes = [];

    // boki: górna połowa płótna rękawa / nogawki, wierzch i spód mają własne pola pod nią (płótno segmentu ma ten sam układ)
    const full = new Vector4(0, 0.5, 1, 1);
    const segUV = [full, full, full, full, new Vector4(0, 0, 1, 0.25), new Vector4(0, 0.25, 1, 0.5)];
    const limb = (k: LimbKey): Limb => {
      const d = def.limbs[k];
      const arm = k === "la" || k === "ra";
      const pivot = new TransformNode(k + "Pivot", scene);
      // ręce wiszą na górnej połowie ciała (barki), nogi w biodrach
      pivot.parent = arm ? this.upper : this.inner;
      pivot.position.set(d.root[0] - (arm ? def.waist[0] : 0), d.root[1] - (arm ? def.waist[1] : 0), d.root[2] - (arm ? def.waist[2] : 0));
      const [w, len, dep] = d.size;
      const lowLen = len - d.upper;
      const upper = MeshBuilder.CreateBox(k + "Upper", { width: w, height: d.upper, depth: dep, wrap: true, faceUV: segUV }, scene);
      upper.parent = pivot;
      upper.position.y = -d.upper / 2;
      const elbow = new TransformNode(k + "Elbow", scene);
      elbow.parent = pivot;
      elbow.position.y = -d.upper;
      const lower = MeshBuilder.CreateBox(k + "Lower", { width: w, height: lowLen, depth: dep, wrap: true, faceUV: segUV }, scene);
      lower.parent = elbow;
      lower.position.y = -lowLen / 2;
      const ref = new TransformNode(k + "Ref", scene);
      ref.parent = pivot;
      ref.position.y = -len / 2;
      const foreRef = new TransformNode(k + "ForeRef", scene);
      foreRef.parent = elbow;
      foreRef.position.y = d.upper - len / 2;
      const filler = MeshBuilder.CreateBox(k + "Joint", { width: w * 0.96, height: Math.min(w, dep) * 0.96, depth: dep * 0.96 }, scene);
      filler.parent = pivot;
      filler.position.y = -d.upper;
      filler.isVisible = false;
      return { pivot, upper, elbow, lower, filler, ref, foreRef };
    };
    // przód postaci to -z, więc prawa strona ciała to -x
    this.limbs = { la: limb("la"), ra: limb("ra"), ll: limb("ll"), rl: limb("rl") };
    const segs = LIMB_KEYS.flatMap((k) => [this.limbs[k].upper, this.limbs[k].lower]);
    this.allMeshes = [this.head, this.torso, facePlane, ...segs, ...LIMB_KEYS.map((k) => this.limbs[k].filler)];
    this.uvSets.set(this.torso, atlasUVs(this.torso, def.torso));
    for (const k of LIMB_KEYS) {
      const d = def.limbs[k];
      this.uvSets.set(this.limbs[k].upper, atlasUVs(this.limbs[k].upper, [d.size[0], d.upper, d.size[2]]));
      this.uvSets.set(this.limbs[k].lower, atlasUVs(this.limbs[k].lower, [d.size[0], d.size[1] - d.upper, d.size[2]]));
    }
    for (const m of this.allMeshes) {
      m.isPickable = this.pickable && m !== facePlane;
      if (m !== facePlane) this.shadows?.addShadowCaster(m);
    }
    if (this.toolDef) this.setTool(this.toolDef);
  }

  setAvatar(a: Avatar) {
    const s = this.scene;
    // inny typ ciała: nowe bryły (stawy, wymiary) z opisu
    const def = bodyOf(a);
    if (def !== this.bodyDef) this.buildBody(def);
    for (const m of this.bodyMats) m.dispose();
    for (const t of this.clothTex) t.dispose();
    this.clothTex = [];
    const texMat = (canvas: HTMLCanvasElement) => {
      const t = new DynamicTexture("cloth", canvas, s, false);
      t.update();
      this.clothTex.push(t);
      const m = new StandardMaterial("clothMat", s);
      m.diffuseTexture = t;
      m.specularColor = new Color3(0.1, 0.1, 0.1);
      return m;
    };
    const shirt = findItem(a.shirt ?? "none")?.cloth;
    const pants = findItem(a.pants ?? "none")?.cloth;
    const procShirt = shirt && shirt.template === undefined ? shirt : null;
    const procPants = pants && pants.template === undefined ? pants : null;
    // ubrania graczy (szablony): osobny atlas na każdą bryłę i UV atlasu; zwykłe ubrania - płótna clothCanvas
    const tpl = templateAtlases(a, shirt, pants);
    const head = mat(s, a.head);
    const torso = procShirt ? texMat(clothCanvas("shirt", procShirt, a.arms)) : tpl?.torso ? texMat(tpl.torso) : mat(s, a.torso);
    const armMat = mat(s, a.arms), legMat = mat(s, a.legs);
    const useUV = (m: Mesh, atlas: boolean) => {
      const set = this.uvSets.get(m);
      if (set) m.setVerticesData(VertexBuffer.UVKind, atlas ? set.atlas : set.normal);
    };
    for (const m of this.fillerMats) m.dispose();
    this.fillerMats = [];
    const sleeveCv = procShirt ? clothCanvas("sleeve", procShirt, a.arms) : null;
    const legCv = procPants ? clothCanvas("leg", procPants, a.legs) : null;
    const TPL: Record<LimbKey, HTMLCanvasElement | null | undefined> = { la: tpl?.leftArm, ra: tpl?.rightArm, ll: tpl?.leftLeg, rl: tpl?.rightLeg };
    const limbMats: StandardMaterial[] = [];
    for (const k of LIMB_KEYS) {
      const L = this.limbs[k];
      const arm = k === "la" || k === "ra";
      const d = this.bodyDef.limbs[k];
      const frac = d.upper / d.size[1];
      const atlas = TPL[k];
      const src = arm ? sleeveCv : legCv;
      const cv = src ?? atlas ?? null;
      const layout: LimbLayout = src ? "sleeve" : "atlas";
      let up: StandardMaterial, lo: StandardMaterial;
      if (cv) {
        // płótno całej kończyny dzielone na segmenty (shared układ - engine/limbSplit.ts)
        up = texMat(splitLimbCanvas(cv, layout, "upper", frac));
        lo = texMat(splitLimbCanvas(cv, layout, "lower", frac));
      } else up = lo = arm ? armMat : legMat;
      L.upper.material = up;
      L.lower.material = lo;
      useUV(L.upper, !src && !!atlas);
      useUV(L.lower, !src && !!atlas);
      const mid = cv ? limbMidColor(cv, layout, frac) : null;
      const fm = mid ? mat(s, new Color3(mid[0], mid[1], mid[2])) : arm ? armMat : legMat;
      if (mid) this.fillerMats.push(fm);
      L.filler.material = fm;
      limbMats.push(up, lo);
    }
    this.bodyMats = [...new Set([head, torso, armMat, legMat, ...limbMats, ...this.fillerMats])];
    this.head.material = head;
    this.torso.material = torso;
    useUV(this.torso, !procShirt && !!tpl?.torso);
    // szablon jeszcze się wczytuje - po wczytaniu przebudowujemy wygląd (jeśli się nie zmienił)
    for (const id of pendingTemplates(shirt, pants))
      void whenTemplate(id).then((ok) => {
        if (ok && this.look === a && !this.root.isDisposed()) this.setAvatar(a);
      });
    if (a.face !== this.faceId) {
      this.faceId = a.face;
      this.faceAnim = faceAnimatorFor(a.face);
      this.drawFaceTex();
    }
    this.buildExtras(a);
    this.buildWear(a);
  }

  /** stałe elementy ciała (uszy, antena, rogi przy głowie; ogon, kolce przy tułowiu) w kolorach awatara */
  private buildExtras(a: Avatar) {
    for (const m of this.extraMeshes) m.dispose();
    for (const m of this.extraMats) m.dispose();
    this.extraMeshes = [];
    this.extraMats = [];
    for (const e of visibleExtras(this.bodyDef, a)) {
      const m = shapeMesh(e.shape, "bodyExtra", this.scene);
      m.parent = e.at === "head" ? this.head : this.torso;
      m.position.set(e.p[0], e.p[1], e.p[2]);
      m.scaling.set(e.s[0], e.s[1], e.s[2]);
      if (e.r) m.rotation.set(e.r[0] * DEG, e.r[1] * DEG, e.r[2] * DEG);
      const mt = mat(this.scene, extraColor(e, a), !!e.neon);
      m.material = mt;
      m.isPickable = false;
      m.isVisible = !this.bodyHidden;
      this.shadows?.addShadowCaster(m);
      this.extraMeshes.push(m);
      this.extraMats.push(mt);
    }
  }

  private drawFaceTex() {
    const ctx = this.faceTex.getContext() as unknown as CanvasRenderingContext2D;
    drawFace(ctx, this.faceId, this.faceAnim?.state);
    this.faceTex.update();
  }

  /** włosy, czapka, plecy i szyja; modele są doczytywane w tle (do tego czasu stare, klockowe) */
  private buildWear(a: Avatar) {
    const s = this.scene;
    this.look = a;
    if (!wearReady())
      void loadWear().then((ok) => {
        if (ok && !this.root.isDisposed() && this.look === a) this.buildWear(a);
      });
    this.hatNode?.dispose();
    this.hairNode?.dispose();
    this.backNode?.dispose();
    this.neckNode?.dispose();
    this.accNode?.dispose();
    this.ugcNode?.dispose();
    this.ugcNode = null;
    this.spinning = [];
    // czapki / włosy / plecy graczy: dane w tle - po wczytaniu przebudowa (jeśli wygląd się nie zmienił)
    const ugc = buildUgcWear(s, a, this.headWear, this.torsoWear);
    this.ugcNode = ugc.node;
    this.ugcOff?.();
    this.ugcOff = ugc.pending ? onUgcItemLoaded(() => !this.root.isDisposed() && this.look === a && this.buildWear(a)) : null;
    // najpierw włosy (czapka ścina je albo dopasowuje się do ich wymiarów)
    if (wearReady()) {
      const style = hatHairCut(a.hat);
      const hair = babylonHair(s, a.hair ?? "none", a.hairColor ?? "#4a2f1b", this.headWear, a.hat, style)!;
      const hat = babylonHat(s, a.hat, this.headWear, style, hair.fit);
      const back = babylonItem(s, "back", a.back ?? "none", this.torsoWear);
      const neck = babylonItem(s, "neck", a.neck ?? "none", this.torsoWear);
      this.accNode = babylonItem(s, "acc", a.acc ?? "none", this.headWear).node;
      this.hairNode = hair.node;
      this.hatNode = hat.node;
      this.backNode = back.node;
      this.neckNode = neck.node;
      this.spinning.push(...hat.spins, ...back.spins);
    } else {
      this.hairNode = buildHair(s, a.hair ?? "none", a.hairColor ?? "#4a2f1b", this.headWear, mat, hatHairCut(a.hat));
      const hat = buildHat(s, a.hat, this.headWear, mat, hairFit(this.hairNode));
      const back = buildBack(s, a.back ?? "none", this.torsoWear, mat);
      this.hatNode = hat.node;
      this.backNode = back.node;
      this.neckNode = buildNeck(s, a.neck ?? "none", this.torsoWear, mat);
      this.accNode = buildAcc(s, a.acc ?? "none", this.headWear, mat);
      if (hat.spin) this.spinning.push(hat.spin);
      if (back.spin) this.spinning.push(back.spin);
    }
    for (const n of [this.hatNode, this.backNode, this.neckNode, this.accNode, this.hairNode, ...this.ugcParts()])
      for (const m of n?.getChildMeshes() ?? []) {
        m.isPickable = false;
        this.shadows?.addShadowCaster(m);
        if (this.bodyHidden) m.isVisible = false;
      }
  }

  /** węzły rzeczy graczy (doczepione do głowy / tułowia) */
  private ugcParts(): TransformNode[] {
    return (this.ugcNode?.metadata as TransformNode[] | undefined) ?? [];
  }

  get headNode() {
    return this.head;
  }

  /** Wygląd: awatar gracza albo postać zrobiona w Studio (kolory, skala, dodatki, model 3D) */
  setLook(avatar: Avatar, character?: CharacterDef | null) {
    this.setAvatar(character?.look ?? avatar);
    this.body.scaling.setAll(character?.scale ?? 1);
    for (const n of this.accessories) n.dispose();
    this.accessories = [];
    for (const a of character?.accessories ?? []) {
      const s = this.scene;
      const m = shapeMesh(a.shape, "acc", s);
      m.parent = this.jointNode(a.joint, a.y);
      m.position.set(a.x, a.y, a.z);
      m.scaling.set(a.sx, a.sy, a.sz);
      m.rotation.set(a.rx * DEG, a.ry * DEG, a.rz * DEG);
      m.material = mat(s, a.color, a.material === "neon");
      m.isPickable = this.pickable;
      this.shadows?.addShadowCaster(m);
      this.accessories.push(m);
    }
    this.setModel(character?.model ?? null);
  }

  /**
   * Węzeł części ciała, do którego doczepiamy dodatki: dla kończyny układ całej kończyny (jak dawniej), a dodatek z dolnej
   * połowy (y < 0) jedzie z przedramieniem / goleniem - zgięty łokieć zabiera np. bransoletkę ze sobą.
   */
  jointNode(j: Joint, y = 0): TransformNode {
    const k: LimbKey | null = j === "leftArm" ? "la" : j === "rightArm" ? "ra" : j === "leftLeg" ? "ll" : j === "rightLeg" ? "rl" : null;
    if (!k) return j === "head" ? this.head : this.torso;
    return y < 0 ? this.limbs[k].foreRef : this.limbs[k].ref;
  }

  /** Model .glb zaimportowany do postaci (ładuje się w tle) */
  private setModel(model: CharacterDef["model"] | null) {
    // ten sam plik - tylko przesuwamy / skalujemy, bez ponownego wczytywania
    if (model && this.model && this.model.data === model.data) {
      const r = this.model.root;
      r.position.set(model.x, model.y, model.z);
      r.rotation.y = model.ry * DEG;
      r.scaling.setAll(model.scale);
      this.setBodyHidden(model.hideBody);
      return;
    }
    this.modelReady = this.loadModel(model);
  }

  private async loadModel(model: CharacterDef["model"] | null) {
    const token = ++this.modelToken;
    this.model?.root.dispose(false, true);
    for (const g of this.model?.groups ?? []) g.dispose();
    this.model = null;
    this.setBodyHidden(false);
    if (!model) return;
    try {
      await import("@babylonjs/loaders/glTF");
      const res = await ImportMeshAsync(model.data, this.scene, { pluginExtension: model.data.includes("gltf+json") ? ".gltf" : ".glb" });
      if (token !== this.modelToken || this.root.isDisposed()) {
        res.meshes.forEach((m) => m.dispose());
        res.animationGroups.forEach((g) => g.dispose());
        return;
      }
      const root = new TransformNode("model", this.scene);
      root.parent = this.inner;
      root.position.set(model.x, model.y, model.z);
      root.rotation.y = model.ry * DEG;
      root.scaling.setAll(model.scale);
      for (const m of res.meshes) {
        if (!m.parent) m.parent = root;
        m.isPickable = this.pickable;
        this.shadows?.addShadowCaster(m as AbstractMesh);
      }
      res.animationGroups.forEach((g) => g.stop());
      this.model = { root, groups: res.animationGroups, playing: null, data: model.data };
      this.setBodyHidden(model.hideBody);
    } catch (e) {
      console.warn("Nie udało się wczytać modelu postaci", e);
    }
  }

  private setBodyHidden(hidden: boolean) {
    this.bodyHidden = hidden;
    for (const m of this.allMeshes) m.isVisible = !hidden;
    for (const n of [this.hatNode, this.backNode, this.neckNode, this.accNode, this.hairNode, ...this.ugcParts()]) for (const m of n?.getChildMeshes() ?? []) m.isVisible = !hidden;
    for (const m of this.accessories) (m as Mesh).isVisible = !hidden;
    for (const m of this.extraMeshes) m.isVisible = !hidden;
  }

  /** Skala i przesunięcie, przy których model ma wysokość zwykłej postaci i stoi na ziemi */
  fitModel(targetHeight = 5.2): { scale: number; y: number } | null {
    const m = this.model;
    if (!m) return null;
    const saved = { s: m.root.scaling.x, y: m.root.position.y };
    m.root.scaling.setAll(1);
    m.root.position.y = 0;
    this.root.computeWorldMatrix(true);
    const meshes = m.root.getChildMeshes();
    let min = Infinity;
    let max = -Infinity;
    const bodyScale = this.body.scaling.y || 1;
    for (const mesh of meshes) {
      mesh.computeWorldMatrix(true);
      const bb = mesh.getBoundingInfo().boundingBox;
      min = Math.min(min, bb.minimumWorld.y);
      max = Math.max(max, bb.maximumWorld.y);
    }
    m.root.scaling.setAll(saved.s);
    m.root.position.y = saved.y;
    const rootY = this.root.getAbsolutePosition().y;
    const h = (max - min) / bodyScale;
    if (!isFinite(h) || h <= 0) return null;
    const scale = targetHeight / h;
    return { scale, y: -((min - rootY) / bodyScale) * scale };
  }

  /** Nazwy animacji zapisanych w zaimportowanym modelu (.glb) */
  get modelAnimations(): string[] {
    return this.model?.groups.map((g) => g.name) ?? [];
  }

  /** Odtwarza animację z edytora animacji (null = stop) */
  playCustom(anim: AnimDef | null) {
    this.animator.playCustom(anim);
  }

  /** Ustawia pozę z animatora na węzłach postaci */
  private applyRig() {
    const p = this.animator.pose;
    const rot = (n: TransformNode, r: Rot3) => n.rotation.set(r.x, r.y, r.z);
    for (const k of LIMB_KEYS) {
      const L = this.limbs[k];
      rot(L.pivot, p[k]);
      // łokieć / kolano i przegub obrócony o pół kąta (wypełnia szczelinę po zewnętrznej stronie zgięcia)
      const a = bendSign(k) * p.bend[k];
      L.elbow.rotation.x = a;
      L.filler.rotation.x = a / 2;
      L.filler.isVisible = !this.bodyHidden && Math.abs(a) > 0.04;
    }
    rot(this.neck, p.head);
    rot(this.upper, p.upper);
    const b = p.body;
    const s = this.body.scaling.y || 1;
    this.body.position.set(b.x * s, (b.y + b.pivot) * s, b.z * s);
    this.body.rotation.set(b.rx, b.ry, b.rz);
    this.inner.position.y = -b.pivot;
  }

  /** Animacje zapisane w modelu .glb: chodzenie / stanie, jeśli są */
  private updateModelAnim() {
    const m = this.model;
    if (!m || m.groups.length === 0) return;
    const find = (re: RegExp) => m.groups.find((g) => re.test(g.name));
    const want =
      this.anim === "walk"
        ? (find(/walk|run|chod|bieg/i) ?? m.groups[0])
        : this.anim === "jump" || this.anim === "fall"
          ? (find(/jump|skok|fall/i) ?? find(/idle|stand|stoi/i) ?? m.groups[0])
          : (find(/idle|stand|stoi/i) ?? m.groups[0]);
    if (m.playing === want) return;
    m.playing?.stop();
    want.start(true);
    m.playing = want;
  }

  setVisible(v: boolean) {
    this.root.setEnabled(v);
  }

  /**
   * Pierwsza osoba: chowamy głowę (z twarzą, czapką i dodatkami na głowie), a reszta ciała zostaje -
   * patrząc w dół widać swój tułów, ręce i nogi. Model .glb nie ma osobnej głowy, więc chowamy go całego.
   */
  setFirstPerson(on: boolean) {
    if (this.firstPerson === on) return;
    this.firstPerson = on;
    this.head.setEnabled(!on);
    this.model?.root.setEnabled(!on);
  }
  private firstPerson = false;

  /** Zakłada narzędzie do prawej ręki (albo chowa, gdy null); części z `hand: "left"` (talerz, miska) trzyma lewa dłoń */
  setTool(def: (Pick<ToolDef, "model" | "color"> & Partial<Pick<ToolDef, "parts" | "tip" | "uses">>) | null) {
    this.toolGrip?.dispose();
    this.tool?.left?.dispose();
    this.toolGrip = null;
    this.tool = null;
    if (def !== this.toolDef) this.toolLeft = null;
    this.toolDef = def;
    this.held = def ? heldItem(toolParts(def), toolTipPoint(def)) : null;
    this.animator.setHeld(this.held);
    if (!def) return;
    const t = buildToolModel(this.scene, def, true);
    // lewa dłoń: węzeł w górnej połowie ciała (talerz poziomo względem tułowia), położenie dłoni ustawiane co klatkę
    if (t.left) t.left.parent = this.upper;
    // uchwyt w dłoni: ramię jest obrócone do przodu - narzędzie prostujemy z powrotem,
    // a w nim obrót z animacji (picie: przechylenie kubka do ust), ta sama kolejność co w Apeksie
    const grip = new TransformNode("toolGrip", this.scene);
    // dłoń na końcu prawej ręki, za łokciem (ten sam punkt co toolGrip w Apeksie)
    grip.parent = this.limbs.ra.foreRef;
    const g = this.bodyDef.attach.grip;
    grip.position.set(g[0], g[1], g[2]);
    grip.rotation.x = -HOLD;
    t.root.parent = grip;
    for (const m of t.meshes) this.shadows?.addShadowCaster(m);
    this.tool = t;
    this.toolGrip = grip;
  }
  private toolGrip: TransformNode | null = null;
  private toolDef: (Pick<ToolDef, "model" | "color"> & Partial<Pick<ToolDef, "parts" | "tip" | "uses">>) | null = null;
  /** punkty trzymanego przedmiotu (gryzienie, talerz w lewej dłoni) */
  private held: HeldItem | null = null;
  /** ile użyć zostało w trzymanym przedmiocie (jedzenie znika kęs po kęsie); null = nie wiadomo (pełny) */
  toolLeft: number | null = null;

  /** Pozycja końca lufy / ostrza w świecie */
  toolTip(): Vector3 | null {
    return this.tool ? this.tool.tip.getAbsolutePosition().clone() : null;
  }

  /** Jednorazowa animacja: cios, strzał albo użycie (picie / leczenie); `clip` = własny ruch, `left` = ile użyć zostało po tym użyciu */
  playAction(type: ActionAnim | null, clip?: ActionClip | null, key?: string, left?: number | null) {
    this.animator.playAction(type, clip, key);
    if (left !== undefined) this.toolLeft = left;
  }

  /** talerz w lewej dłoni i kęsy jedzenia: położenie, widoczność i zmniejszanie części w tej klatce */
  private updateToolParts() {
    const t = this.tool, held = this.held;
    if (!t || !held) return;
    const pose = this.animator.pose;
    if (t.left) {
      const g = this.bodyDef.attach.grip;
      const fore = this.limbs.la.foreRef;
      fore.computeWorldMatrix(true);
      const world = Vector3.TransformCoordinates(new Vector3(-g[0], g[1], g[2]), fore.getWorldMatrix());
      this.upper.computeWorldMatrix(true);
      const inv = this.upper.getWorldMatrix().clone().invert();
      t.left.position.copyFrom(Vector3.TransformCoordinates(world, inv));
      t.left.rotation.set(pose.ltool.x, pose.ltool.y, pose.ltool.z);
    }
    const st = this.animator.useState();
    const s = { left: this.toolLeft, uses: this.toolDef?.uses, q: st ? st.q : null, bite: st?.bite ?? 0.5, take: st?.take ?? 0.5 };
    for (const { part, mesh } of t.partMeshes) {
      const look = partLook(part, s);
      mesh.isVisible = look.show;
      if (!look.show) continue;
      if (look.k === 1) {
        mesh.position.set(part.x, part.y, part.z);
        mesh.scaling.set(part.sx, part.sy, part.sz);
      } else {
        const v = shrinkPart(part, look.k, held);
        mesh.position.set(...v.pos);
        mesh.scaling.set(...v.size);
      }
    }
  }

  /** Mignięcie na czerwono po otrzymaniu obrażeń */
  flash() {
    this.flashT = 0.3;
  }

  update(dt: number) {
    this.t += dt;
    // śmigło czapki / płomień plecaka odrzutowego
    for (const m of this.spinning) {
      if (m.parent?.name === "back") m.scaling.y = 0.8 + Math.sin(this.t * 30) * 0.2;
      else m.rotation.y += dt * 12;
    }
    if (this.flashT > 0 || this.bodyMats[0]?.emissiveColor.r) {
      this.flashT = Math.max(0, this.flashT - dt);
      const k = this.flashT / 0.3;
      for (const m of this.bodyMats) m.emissiveColor.set(k * 0.8, 0, 0);
    }
    // twarz animowana: nowa klatka tylko wtedy, gdy obrazek naprawdę się zmienia
    if (this.faceAnim?.update(dt, this.anim, this.talk, this.animator.face) && !this.firstPerson) this.drawFaceTex();
    if (this.anim === "dead") {
      if (!this.dead) this.explode();
      for (const d of this.debris) {
        d.v.y -= 60 * dt;
        d.mesh.position.addInPlace(d.v.scale(dt));
        d.mesh.rotation.addInPlace(d.spin.scale(dt));
      }
      return;
    }
    if (this.dead) this.reassemble();
    this.animator.update(dt, this.anim, !!this.tool, this.previewPose);
    this.applyRig();
    if (this.tool) {
      const tr = this.animator.pose.tool;
      this.tool.root.rotation.set(tr.x, tr.y, tr.z);
      this.updateToolParts();
    }
    this.updateModelAnim();
  }

  /** Postać rozpada się na kawałki (jak w Robloxie) */
  private explode() {
    this.dead = true;
    for (const l of Object.values(this.limbs)) l.filler.isVisible = false;
    this.debris = [this.head, this.torso, ...Object.values(this.limbs).flatMap((l) => [l.upper, l.lower])].map((mesh) => ({
      mesh,
      v: new Vector3((Math.random() - 0.5) * 20, 10 + Math.random() * 12, (Math.random() - 0.5) * 20),
      spin: new Vector3(Math.random() * 6, Math.random() * 6, Math.random() * 6),
    }));
  }

  private reassemble() {
    this.dead = false;
    this.debris = [];
    const def = this.bodyDef;
    this.head.position.set(0, def.headUp, 0);
    this.head.rotation.setAll(0);
    this.torso.position.set(def.torsoCenter[0] - def.waist[0], def.torsoCenter[1] - def.waist[1], def.torsoCenter[2] - def.waist[2]);
    this.torso.rotation.setAll(0);
    for (const k of LIMB_KEYS) {
      const l = this.limbs[k], d = def.limbs[k];
      l.upper.position.set(0, -d.upper / 2, 0);
      l.upper.rotation.setAll(0);
      l.lower.position.set(0, -(d.size[1] - d.upper) / 2, 0);
      l.lower.rotation.setAll(0);
    }
  }

  dispose() {
    this.modelToken++;
    this.ugcOff?.();
    for (const m of this.fillerMats) m.dispose();
    for (const m of this.extraMats) m.dispose();
    for (const g of this.model?.groups ?? []) g.dispose();
    for (const m of this.bodyMats) m.dispose();
    this.root.dispose(false, true);
    this.faceTex.dispose();
  }
}

/** UV bryły ciała: zapamiętane zwykłe i policzone z wierzchołków UV atlasu 3x2 (v w górę, jak w Babylonie) */
function atlasUVs(m: Mesh, size: readonly number[]): { normal: Float32Array; atlas: Float32Array } {
  const pos = m.getVerticesData(VertexBuffer.PositionKind)!;
  const nrm = m.getVerticesData(VertexBuffer.NormalKind)!;
  const normal = new Float32Array(m.getVerticesData(VertexBuffer.UVKind)!);
  const atlas = new Float32Array((pos.length / 3) * 2);
  for (let i = 0; i < pos.length / 3; i++) {
    const f = boxFaceUV([pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]], [nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]], size);
    const [u, v] = atlasUV(f.face, f.u, f.v);
    atlas[i * 2] = u;
    atlas[i * 2 + 1] = 1 - v;
  }
  return { normal, atlas };
}
