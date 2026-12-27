// Szablony obiektów-danych (narzędzia, postacie, animacje, odznaki, produkty) i edycja klatek animacji. Czysta logika bez DOM.
import type { Instance, InstanceTree } from "../../../../shared/inst/index.ts";
import { JOINTS, type Joint, type JointRot, type AnimKeyframe } from "../../../../shared/types.ts";

export interface DataKind {
  id: "tool" | "character" | "animation" | "badge" | "product";
  label: string;
  className: string;
  /** usługa, w której leży obiekt (dla narzędzi - wybierana przy tworzeniu) */
  service: string;
  templates: { label: string; props: Record<string, unknown> }[];
}

export const DATA_KINDS: DataKind[] = [
  {
    id: "tool", label: "Narzędzia", className: "Tool", service: "StarterPack",
    templates: [
      { label: "Miecz", props: { Name: "Miecz", Type: "melee", Model: "sword", Damage: 20, Range: 6, Cooldown: 0.6 } },
      { label: "Pistolet", props: { Name: "Pistolet", Type: "ranged", Model: "pistol", Damage: 12, Range: 80, Cooldown: 0.35 } },
      { label: "Apteczka", props: { Name: "Apteczka", Type: "heal", Model: "medkit", Heal: 40, Uses: 2, Cooldown: 1 } },
      { label: "Napój szybkości", props: { Name: "Napój szybkości", Type: "boost", Model: "potion", Boost: 8, Uses: 1, Cooldown: 1 } },
      { label: "Własne (skrypt)", props: { Name: "Narzędzie", Type: "custom", Model: "hammer" } },
    ],
  },
  {
    id: "character", label: "Postacie", className: "CharacterTemplate", service: "ReplicatedStorage",
    templates: [
      { label: "Zwykła postać", props: { Name: "Postać" } },
      { label: "Robot", props: { Name: "Robot", Body: "robot", TorsoColor: "#8a94a6", HeadColor: "#b8c0cc", ArmsColor: "#8a94a6", LegsColor: "#6d7686" } },
      { label: "Maluch (chibi)", props: { Name: "Maluch", Body: "chibi", Scale: 0.8 } },
    ],
  },
  {
    id: "animation", label: "Animacje", className: "AnimationClip", service: "ReplicatedStorage",
    templates: [
      { label: "Pusta (1 s)", props: { Name: "Animacja", Duration: 1, Keyframes: [{ t: 0, pose: { joints: {} } }, { t: 1, pose: { joints: {} } }] } },
      { label: "Machanie ręką (pętla)", props: { Name: "Machanie", Duration: 1, Loop: true, Emote: true, Keyframes: [{ t: 0, pose: { joints: { rightArm: [0, 0, -150] } } }, { t: 0.5, pose: { joints: { rightArm: [0, 0, -110] } } }, { t: 1, pose: { joints: { rightArm: [0, 0, -150] } } }] } },
    ],
  },
  { id: "badge", label: "Odznaki", className: "Badge", service: "BadgeService", templates: [{ label: "Za wejście do gry", props: { Name: "Witaj w grze", Trigger: "join", Icon: "👋" } }, { label: "Z skryptu", props: { Name: "Odznaka", Trigger: "script" } }] },
  { id: "product", label: "Produkty", className: "Product", service: "MarketplaceService", templates: [{ label: "Przedmiot (wiele razy)", props: { Name: "Przedmiot", Kind: "item", Price: 10 } }, { label: "Przepustka (raz)", props: { Name: "Przepustka", Kind: "pass", Price: 50, Icon: "🎟️" } }] },
];

export const kindOf = (id: DataKind["id"]) => DATA_KINDS.find((k) => k.id === id)!;

/** obiekty danego rodzaju w całej grze */
export const listData = (tree: InstanceTree, kind: DataKind): Instance[] => tree.ofClass(kind.className);

/** tworzy obiekt z szablonu w usłudze rodzaju (narzędzie: `starter` = StarterPack, inaczej ServerStorage); jedna operacja */
export function createData(tree: InstanceTree, kind: DataKind, templateIndex = 0, opts: { starter?: boolean } = {}): Instance {
  const tpl = kind.templates[templateIndex] ?? kind.templates[0];
  const svc = kind.id === "tool" ? (opts.starter === false ? "ServerStorage" : "StarterPack") : kind.service;
  let out!: Instance;
  tree.batch(`Nowy obiekt: ${kind.label}`, () => {
    out = tree.create(kind.className, tree.service(svc), { props: JSON.parse(JSON.stringify(tpl.props)) });
  });
  return out;
}

/** narzędzie na start (StarterPack) albo do podniesienia (ServerStorage) */
export function setToolStarter(tree: InstanceTree, tool: Instance, starter: boolean) {
  tree.setParent(tool, tree.service(starter ? "StarterPack" : "ServerStorage"));
}

// ---------- klatki animacji ----------
export const keyframesOf = (anim: Instance): AnimKeyframe[] => {
  const v = anim.get("Keyframes");
  return Array.isArray(v) ? (JSON.parse(JSON.stringify(v)) as AnimKeyframe[]) : [];
};
const save = (tree: InstanceTree, anim: Instance, frames: AnimKeyframe[], label: string) => {
  frames.sort((a, b) => a.t - b.t);
  tree.setProps(anim, { Keyframes: frames }, label);
};

/** nowa klatka w chwili t (kopia pozy z najbliższej wcześniejszej klatki) */
export function addKeyframe(tree: InstanceTree, anim: Instance, t: number): number {
  const frames = keyframesOf(anim);
  const dur = anim.num("Duration", 1);
  const time = Math.max(0, Math.min(dur, Math.round(t * 100) / 100));
  const prev = [...frames].reverse().find((f) => f.t <= time) ?? frames[0];
  frames.push({ t: time, pose: JSON.parse(JSON.stringify(prev?.pose ?? { joints: {} })) });
  save(tree, anim, frames, "Dodaj klatkę");
  return keyframesOf(anim).findIndex((f) => f.t === time);
}
export function removeKeyframe(tree: InstanceTree, anim: Instance, index: number) {
  const frames = keyframesOf(anim);
  if (index < 0 || index >= frames.length) return;
  frames.splice(index, 1);
  save(tree, anim, frames, "Usuń klatkę");
}
export function setKeyframeTime(tree: InstanceTree, anim: Instance, index: number, t: number): number {
  const frames = keyframesOf(anim);
  if (!frames[index]) return index;
  const f = frames[index];
  f.t = Math.max(0, Math.min(anim.num("Duration", 1), Math.round(t * 100) / 100));
  save(tree, anim, frames, "Czas klatki");
  return keyframesOf(anim).findIndex((x) => x.t === f.t);
}
export function setJointRotation(tree: InstanceTree, anim: Instance, index: number, joint: Joint, rot: JointRot | null) {
  if (!JOINTS.includes(joint)) return;
  const frames = keyframesOf(anim);
  const f = frames[index];
  if (!f) return;
  if (rot) f.pose.joints[joint] = rot.map((n) => Math.max(-360, Math.min(360, n))) as JointRot;
  else delete f.pose.joints[joint];
  save(tree, anim, frames, "Poza klatki");
}
