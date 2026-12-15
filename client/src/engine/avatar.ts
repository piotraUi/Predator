// Klockowa postać gracza (w stylu R6): głowa, tułów, ręce, nogi, czapka i twarz.
import {
  AbstractMesh,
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
  type ShadowGenerator,
} from "@babylonjs/core";
import type { ActionAnim, AnimDef, Anim, Avatar, CharacterDef, Joint, Pose, ToolDef } from "../../../shared/types.ts";
import { AvatarAnimator, HOLD, type Rot3 } from "./avatarAnim.ts";
import { hexColor } from "./color.ts";
import { drawFace } from "./face.ts";
import { faceAnimatorFor, type FaceAnimator } from "./faceAnim.ts";
import { clothCanvas } from "./clothes.ts";
import { buildAcc, buildBack, buildHat, buildNeck, hatHairCut } from "./wearables.ts";
import { buildHair, hairFit } from "./hair.ts";
import { loadWear, wearReady } from "./wearMesh.ts";
import { babylonHair, babylonHat, babylonItem } from "./wearBabylon.ts";
import { findItem } from "../../../shared/catalog.ts";
import { buildToolModel, type ToolModelNode } from "./toolModels.ts";
import { createWedge } from "./world.ts";

const DEG = Math.PI / 180;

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


interface Limb {
  pivot: TransformNode;
  mesh: Mesh;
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
  private head: Mesh;
  private torso: Mesh;
  private limbs: { la: Limb; ra: Limb; ll: Limb; rl: Limb };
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

    // układ płótna opisany przy clothCanvas: przód i tył (nadruk), boki, wierzch i spód (ten sam układ co w Apexie)
    // wrap: boki pudełka mają teksturę pionowo (bez tego Babylon obraca ją o 90° i wzór nie pasuje)
    const front = new Vector4(0, 1 / 3, 0.5, 1), side = new Vector4(0.625, 1 / 3, 0.875, 1);
    const top = new Vector4(0.5, 0, 1, 1 / 3), bottom = new Vector4(0, 0, 0.5, 1 / 3);
    this.torso = MeshBuilder.CreateBox("torso", { width: 2, height: 2, depth: 1, wrap: true, faceUV: [front, front, side, side, top, bottom] }, scene);
    this.torso.parent = this.upper;
    this.torso.position.y = 1;

    this.head = MeshBuilder.CreateBox("head", { width: 1.2, height: 1.2, depth: 1.2 }, scene);
    this.head.parent = this.neck;
    this.head.position.y = 0.6;

    // twarz jako przezroczysta płaszczyzna przed głową (przód postaci = -z)
    this.faceTex = new DynamicTexture("face", { width: 128, height: 128 }, scene, true);
    this.faceTex.hasAlpha = true;
    const faceMat = new StandardMaterial("faceMat", scene);
    faceMat.diffuseTexture = this.faceTex;
    faceMat.useAlphaFromDiffuseTexture = true;
    faceMat.specularColor = Color3.Black();
    const facePlane = MeshBuilder.CreatePlane("facePlane", { size: 1.1 }, scene);
    facePlane.parent = this.head;
    facePlane.position.z = -0.61;
    facePlane.material = faceMat;
    facePlane.isPickable = false;

    const limb = (name: string, x: number, y: number): Limb => {
      const pivot = new TransformNode(name + "Pivot", scene);
      // ręce wiszą na górnej połowie ciała (barki), nogi w biodrach
      pivot.parent = y > 3 ? this.upper : this.inner;
      pivot.position.set(x, y > 3 ? y - 2 : y, 0);
      // boki: górna połowa płótna rękawa / nogawki, wierzch i spód mają własne pola pod nią
      const full = new Vector4(0, 0.5, 1, 1);
      const mesh = MeshBuilder.CreateBox(
        name,
        { width: 1, height: 2, depth: 1, wrap: true, faceUV: [full, full, full, full, new Vector4(0, 0, 1, 0.25), new Vector4(0, 0.25, 1, 0.5)] },
        scene,
      );
      mesh.parent = pivot;
      mesh.position.y = -1;
      return { pivot, mesh };
    };
    this.limbs = {
      // przód postaci to -z, więc prawa strona ciała to -x
      la: limb("leftArm", 1.5, 4),
      ra: limb("rightArm", -1.5, 4),
      ll: limb("leftLeg", 0.5, 2),
      rl: limb("rightLeg", -0.5, 2),
    };
    this.allMeshes = [this.head, this.torso, facePlane, ...Object.values(this.limbs).map((l) => l.mesh)];
    for (const m of this.allMeshes) {
      m.isPickable = pickable && m !== facePlane;
      if (m !== facePlane) shadows?.addShadowCaster(m);
    }
    this.setAvatar(avatar);
  }

  setAvatar(a: Avatar) {
    const s = this.scene;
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
    const head = mat(s, a.head);
    const torso = shirt ? texMat(clothCanvas("shirt", shirt, a.arms)) : mat(s, a.torso);
    const arms = shirt ? texMat(clothCanvas("sleeve", shirt, a.arms)) : mat(s, a.arms);
    const legs = pants ? texMat(clothCanvas("leg", pants, a.legs)) : mat(s, a.legs);
    this.bodyMats = [head, torso, arms, legs];
    this.head.material = head;
    this.torso.material = torso;
    this.limbs.la.mesh.material = this.limbs.ra.mesh.material = arms;
    this.limbs.ll.mesh.material = this.limbs.rl.mesh.material = legs;
    if (a.face !== this.faceId) {
      this.faceId = a.face;
      this.faceAnim = faceAnimatorFor(a.face);
      this.drawFaceTex();
    }
    this.buildWear(a);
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
    this.spinning = [];
    // najpierw włosy (czapka ścina je albo dopasowuje się do ich wymiarów)
    if (wearReady()) {
      const style = hatHairCut(a.hat);
      const hair = babylonHair(s, a.hair ?? "none", a.hairColor ?? "#4a2f1b", this.head, a.hat, style)!;
      const hat = babylonHat(s, a.hat, this.head, style, hair.fit);
      const back = babylonItem(s, "back", a.back ?? "none", this.torso);
      const neck = babylonItem(s, "neck", a.neck ?? "none", this.torso);
      this.accNode = babylonItem(s, "acc", a.acc ?? "none", this.head).node;
      this.hairNode = hair.node;
      this.hatNode = hat.node;
      this.backNode = back.node;
      this.neckNode = neck.node;
      this.spinning.push(...hat.spins, ...back.spins);
    } else {
      this.hairNode = buildHair(s, a.hair ?? "none", a.hairColor ?? "#4a2f1b", this.head, mat, hatHairCut(a.hat));
      const hat = buildHat(s, a.hat, this.head, mat, hairFit(this.hairNode));
      const back = buildBack(s, a.back ?? "none", this.torso, mat);
      this.hatNode = hat.node;
      this.backNode = back.node;
      this.neckNode = buildNeck(s, a.neck ?? "none", this.torso, mat);
      this.accNode = buildAcc(s, a.acc ?? "none", this.head, mat);
      if (hat.spin) this.spinning.push(hat.spin);
      if (back.spin) this.spinning.push(back.spin);
    }
    for (const n of [this.hatNode, this.backNode, this.neckNode, this.accNode, this.hairNode])
      for (const m of n.getChildMeshes()) {
        m.isPickable = false;
        this.shadows?.addShadowCaster(m);
        if (this.bodyHidden) m.isVisible = false;
      }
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
      const m =
        a.shape === "sphere"
          ? MeshBuilder.CreateSphere("acc", { diameter: 1, segments: 12 }, s)
          : a.shape === "cylinder"
            ? MeshBuilder.CreateCylinder("acc", { diameter: 1, height: 1, tessellation: 16 }, s)
            : a.shape === "wedge"
              ? createWedge("acc", s)
              : MeshBuilder.CreateBox("acc", { size: 1 }, s);
      m.parent = this.jointMesh(a.joint);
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

  /** Mesh części ciała, do której doczepiamy dodatki */
  jointMesh(j: Joint): Mesh {
    switch (j) {
      case "head":
        return this.head;
      case "torso":
        return this.torso;
      case "leftArm":
        return this.limbs.la.mesh;
      case "rightArm":
        return this.limbs.ra.mesh;
      case "leftLeg":
        return this.limbs.ll.mesh;
      default:
        return this.limbs.rl.mesh;
    }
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
    for (const n of [this.hatNode, this.backNode, this.neckNode, this.accNode, this.hairNode]) for (const m of n?.getChildMeshes() ?? []) m.isVisible = !hidden;
    for (const m of this.accessories) (m as Mesh).isVisible = !hidden;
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
    rot(this.limbs.la.pivot, p.la);
    rot(this.limbs.ra.pivot, p.ra);
    rot(this.limbs.ll.pivot, p.ll);
    rot(this.limbs.rl.pivot, p.rl);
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

  /** Zakłada narzędzie do prawej ręki (albo chowa, gdy null) */
  setTool(def: (Pick<ToolDef, "model" | "color"> & Partial<Pick<ToolDef, "parts" | "tip">>) | null) {
    this.toolGrip?.dispose();
    this.toolGrip = null;
    this.tool = null;
    if (!def) return;
    const t = buildToolModel(this.scene, def);
    // uchwyt w dłoni: ramię jest obrócone do przodu - narzędzie prostujemy z powrotem,
    // a w nim obrót z animacji (picie: przechylenie kubka do ust), ta sama kolejność co w Apeksie
    const grip = new TransformNode("toolGrip", this.scene);
    grip.parent = this.limbs.ra.mesh;
    grip.position.set(0, -1, -0.1);
    grip.rotation.x = -HOLD;
    t.root.parent = grip;
    for (const m of t.meshes) this.shadows?.addShadowCaster(m);
    this.tool = t;
    this.toolGrip = grip;
  }
  private toolGrip: TransformNode | null = null;

  /** Pozycja końca lufy / ostrza w świecie */
  toolTip(): Vector3 | null {
    return this.tool ? this.tool.tip.getAbsolutePosition().clone() : null;
  }

  /** Jednorazowa animacja: cios, strzał albo użycie (picie / leczenie) */
  playAction(type: ActionAnim | null) {
    this.animator.playAction(type);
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
    if (this.faceAnim?.update(dt, this.anim, this.talk) && !this.firstPerson) this.drawFaceTex();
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
    }
    this.updateModelAnim();
  }

  /** Postać rozpada się na kawałki (jak w Robloxie) */
  private explode() {
    this.dead = true;
    this.debris = [this.head, this.torso, ...Object.values(this.limbs).map((l) => l.mesh)].map((mesh) => ({
      mesh,
      v: new Vector3((Math.random() - 0.5) * 20, 10 + Math.random() * 12, (Math.random() - 0.5) * 20),
      spin: new Vector3(Math.random() * 6, Math.random() * 6, Math.random() * 6),
    }));
  }

  private reassemble() {
    this.dead = false;
    this.debris = [];
    this.head.position.set(0, 0.6, 0);
    this.head.rotation.setAll(0);
    this.torso.position.set(0, 1, 0);
    this.torso.rotation.setAll(0);
    for (const l of Object.values(this.limbs)) {
      l.mesh.position.set(0, -1, 0);
      l.mesh.rotation.setAll(0);
    }
  }

  dispose() {
    this.modelToken++;
    for (const g of this.model?.groups ?? []) g.dispose();
    for (const m of this.bodyMats) m.dispose();
    this.root.dispose(false, true);
    this.faceTex.dispose();
  }
}
