// Wbudowany pakiet "anime": animacje walki w powietrzu, Ban Hammer i mołotow (przedmioty z części) i efekty (smugi, fale,
// znikanie, a dla wielkiej walki: lot mołotowa / kamienia, ogień, wybuch, krater, drgania ziemi, napis - tylko wygląd, krótko).
// Nie są zapisane w żadnej grze - silnik zna je zawsze (id zaczyna się od "@"), więc działają w każdej grze 3D:
// używa ich bot Predator w walce z GutoKid / ???, a skrypty mogą je włączyć przez playAnimation(player, "Anime: Dash").
// Kąty w stopniach jak w edytorze animacji: ręce / nogi x+ = do przodu (90 = poziomo przed sobą, 180 = w górę),
// lewa ręka z+ = na zewnątrz (prawa z-), tułów x- = pochylenie do przodu (obrót całej postaci wokół stóp), głowa x+ = w górę.
import type { AnimDef, AnimKeyframe, Joint, JointRot, Pose, ToolDef } from "./types.ts";
import { JOINTS } from "./types.ts";

type J = Partial<Record<Joint, JointRot>>;
const pose = (joints: J, y = 0): Pose => ({ joints, y });

/** klatki uzupełnione: staw, którego nie ma w klatce, trzyma ustawienie z poprzedniej (albo pierwszej, która go ma) */
function frames(list: [number, Pose][]): AnimKeyframe[] {
  const used = new Set<Joint>();
  for (const [, p] of list) for (const j of JOINTS) if (p.joints[j]) used.add(j);
  const last: J = {};
  for (const j of used) last[j] = list.find(([, p]) => p.joints[j])![1].joints[j];
  return list.map(([t, p]) => {
    const joints: J = {};
    for (const j of used) {
      if (p.joints[j]) last[j] = p.joints[j];
      joints[j] = [...last[j]!] as JointRot;
    }
    return { t, pose: { joints, y: p.y ?? 0 } };
  });
}

const make = (id: string, name: string, duration: number, loop: boolean, list: [number, Pose][], more: Partial<AnimDef> = {}): AnimDef => ({
  id: "@anime-" + id,
  name: "Anime: " + name,
  duration,
  loop,
  smooth: true,
  emote: false,
  keyframes: frames(list),
  ...more,
});

/** poza bojowa (gardę) - punkt wyjścia wielu animacji */
const READY: J = { leftArm: [75, 0, -20], rightArm: [60, 0, 22], leftLeg: [20, 0, 4], rightLeg: [-30, 0, -4], torso: [-8, -12, 0], head: [6, 12, 0] };
const NEUTRAL: J = { leftArm: [0, 0, 0], rightArm: [0, 0, 0], leftLeg: [0, 0, 0], rightLeg: [0, 0, 0], torso: [0, 0, 0], head: [0, 0, 0] };
const HAMMER_HOLD: J = { rightArm: [100, 0, 0], leftArm: [60, 0, -25], torso: [-6, 0, 0], head: [4, 0, 0] };
/**
 * leżenie na plecach: tułów obrócony o 90° wokół stóp kładzie ciało na wysokości stóp (środek grubości 1 jednostki),
 * więc całe ciało podnosimy o pół grubości - plecy leżą NA podłodze, a nie w niej
 */
export const PINNED_Y = 0.5;

export const ANIME_ANIMS: AnimDef[] = [
  make("pose-start", "poza startowa", 1.8, false, [
    [0, pose(NEUTRAL)],
    [0.4, pose({ leftLeg: [-10, 0, 25], rightLeg: [-10, 0, -25], torso: [-10, 0, 0], leftArm: [30, 0, 35], rightArm: [30, 0, -35], head: [-10, 0, 0] }, -0.5)],
    [1.0, pose({ leftArm: [20, 0, 60], rightArm: [20, 0, -60], head: [20, 0, 0], torso: [5, 0, 0] }, -0.4)],
    [1.4, pose({ rightArm: [90, 0, 5], leftArm: [60, 0, -25], torso: [-8, -20, 0], head: [5, 20, 0] }, -0.3)],
    [1.8, pose({}, -0.3)],
  ]),
  make("fly-start", "start lotu", 1.2, false, [
    [0, pose(NEUTRAL)],
    [0.35, pose({ leftLeg: [50, 0, 5], rightLeg: [50, 0, -5], torso: [-15, 0, 0], leftArm: [-35, 0, 15], rightArm: [-35, 0, -15], head: [10, 0, 0] }, -0.7)],
    [0.6, pose({ leftLeg: [-15, 0, 0], rightLeg: [-25, 0, 0], torso: [-5, 0, 0], rightArm: [175, 0, -10], leftArm: [-20, 0, 20], head: [25, 0, 0] }, 0.8)],
    [1.2, pose({ leftLeg: [-20, 0, 0], rightLeg: [-35, 0, 0], rightArm: [160, 0, -15], leftArm: [-15, 0, 25], head: [15, 0, 0] }, 0.4)],
  ]),
  make("ready", "gotowość do walki", 1.6, true, [
    [0, pose(READY)],
    [0.8, pose({ leftArm: [80, 0, -18], rightArm: [65, 0, 20], leftLeg: [26, 0, 4], rightLeg: [-24, 0, -4], torso: [-10, -14, 0], head: [8, 14, 0] }, 0.25)],
  ]),
  make("dash", "dash", 0.6, true, [
    [0, pose({ torso: [-62, 0, 0], leftArm: [-45, 0, 18], rightArm: [-45, 0, -18], leftLeg: [-12, 0, 4], rightLeg: [-22, 0, -4], head: [55, 0, 0] }, 1.6)],
    [0.3, pose({ torso: [-64, 0, 0], leftArm: [-50, 0, 20], rightArm: [-50, 0, -20], leftLeg: [-18, 0, 4], rightLeg: [-14, 0, -4], head: [57, 0, 0] }, 1.7)],
  ]),
  make("combo", "seria ciosów", 1.2, false, [
    [0, pose(READY)],
    [0.12, pose({ rightArm: [92, 0, 6], leftArm: [70, 0, -25], torso: [-12, -25, 0], head: [8, 25, 0] })],
    [0.24, pose({ rightArm: [60, 0, 22], leftArm: [92, 0, -6], torso: [-12, 15, 0], head: [8, -15, 0] })],
    [0.36, pose({ rightArm: [92, 0, 6], leftArm: [70, 0, -25], torso: [-12, -25, 0], head: [8, 25, 0] })],
    [0.48, pose({ rightArm: [60, 0, 22], leftArm: [92, 0, -6], torso: [-12, 15, 0], head: [8, -15, 0] })],
    [0.62, pose({ rightLeg: [95, 0, 0], leftLeg: [-15, 0, 0], torso: [8, -20, 0], rightArm: [40, 0, -30], leftArm: [60, 0, 30], head: [0, 20, 0] }, 0.3)],
    [0.85, pose({ rightLeg: [70, 0, 0] }, 0.3)],
    [1.2, pose(READY)],
  ]),
  make("block", "blok", 1.0, false, [
    [0, pose(READY)],
    [0.15, pose({ leftArm: [120, 0, -38], rightArm: [125, 0, 38], head: [-12, 0, 0], torso: [8, 0, 0], leftLeg: [30, 0, 4], rightLeg: [10, 0, -4] }, 0.2)],
    [0.7, pose({ torso: [12, 0, 0] }, 0.1)],
    [1.0, pose(READY)],
  ]),
  make("dodge", "unik", 0.7, false, [
    [0, pose(READY)],
    [0.15, pose({ torso: [-5, 0, 32], head: [0, 0, -20], leftArm: [40, 0, 50], rightArm: [60, 0, 10], leftLeg: [40, 0, 20], rightLeg: [10, 0, -10] }, 0.6)],
    [0.45, pose({ torso: [-5, 0, -10], head: [0, 0, 5] }, 0.3)],
    [0.7, pose(READY)],
  ]),
  make("clash", "wymiana ciosów", 0.8, false, [
    [0, pose(READY)],
    [0.2, pose({ rightArm: [20, 0, -30], torso: [-6, 25, 0], head: [6, -25, 0] })],
    [0.35, pose({ rightArm: [95, 0, 4], leftArm: [40, 0, 30], torso: [-18, -30, 0], head: [10, 30, 0] })],
    [0.6, pose({})],
    [0.8, pose(READY)],
  ]),
  make("hammer-draw", "wyciągnięcie młota", 1.4, false, [
    [0, pose({ ...READY, rightArm: [20, 0, -10] })],
    [0.4, pose({ rightArm: [205, 0, -10], head: [10, -25, 0], torso: [5, 15, 0] })],
    [0.8, pose({ rightArm: [150, 0, -10], head: [15, -10, 0] })],
    [1.1, pose(HAMMER_HOLD)],
    [1.4, pose({})],
  ]),
  make("hammer-swing", "zamach młotem", 1.0, false, [
    [0, pose(HAMMER_HOLD)],
    [0.35, pose({ rightArm: [210, 0, -5], leftArm: [140, 0, -15], torso: [12, 0, 0], head: [20, 0, 0] })],
    [0.55, pose({ rightArm: [45, 0, 0], leftArm: [45, 0, -20], torso: [-28, 0, 0], head: [-5, 0, 0] })],
    [0.75, pose({ rightArm: [20, 0, 5], torso: [-32, 0, 0] })],
    [1.0, pose(HAMMER_HOLD)],
  ], { priority: 3 }),
  make("hammer-smash", "uderzenie młotem", 1.3, false, [
    [0, pose({ ...HAMMER_HOLD, leftLeg: [20, 0, 4], rightLeg: [-25, 0, -4] })],
    [0.3, pose({ rightArm: [220, 0, -5], leftArm: [200, 0, 5], torso: [18, 0, 0], head: [25, 0, 0], leftLeg: [-30, 0, 4], rightLeg: [-40, 0, -4] }, 1.2)],
    [0.5, pose({ rightArm: [235, 0, -5], leftArm: [215, 0, 5], torso: [22, 0, 0] }, 1.6)],
    [0.72, pose({ rightArm: [30, 0, 0], leftArm: [30, 0, -10], torso: [-40, 0, 0], head: [-5, 0, 0], leftLeg: [40, 0, 4], rightLeg: [-20, 0, -4] }, 0.4)],
    [1.0, pose({}, 0.4)],
    [1.3, pose({ rightArm: [90, 0, 0], leftArm: [40, 0, -15], torso: [-10, 0, 0], head: [4, 0, 0], leftLeg: [20, 0, 4], rightLeg: [-25, 0, -4] })],
  ], { priority: 3 }),
  make("hit-react", "reakcja na trafienie", 1.2, false, [
    [0, pose(READY)],
    [0.1, pose({ torso: [38, 0, 0], head: [30, 0, 0], leftArm: [40, 0, 75], rightArm: [40, 0, -75], leftLeg: [45, 0, 10], rightLeg: [30, 0, -10] }, 0.5)],
    [0.5, pose({ torso: [55, 0, 15], head: [25, 0, 10], leftArm: [60, 0, 85], rightArm: [20, 0, -85], leftLeg: [55, 0, 10], rightLeg: [40, 0, -10] }, 0.8)],
    [1.2, pose({ torso: [15, 0, 0], head: [5, 0, 0], leftArm: [20, 0, 30], rightArm: [20, 0, -30], leftLeg: [15, 0, 4], rightLeg: [5, 0, -4] }, 0.2)],
  ]),
  make("look-hands", "patrzy na ręce i nogi", 3.2, false, [
    [0, pose(NEUTRAL)],
    [0.5, pose({ leftArm: [80, 0, -15], rightArm: [80, 0, 15], head: [-35, 0, 0] })],
    [1.2, pose({ leftArm: [70, 0, -5], rightArm: [95, 0, 20], head: [-30, 10, 0] })],
    [1.8, pose({ head: [-55, 0, 0], torso: [-15, 0, 0], leftArm: [30, 0, 20], rightArm: [30, 0, -20], leftLeg: [15, 0, 0] })],
    [2.6, pose({ head: [-50, -8, 0], leftLeg: [5, 0, 0], rightLeg: [15, 0, 0] })],
    [3.2, pose({ head: [-20, 0, 0], leftArm: [15, 0, 10], rightArm: [15, 0, -10], torso: [-5, 0, 0], leftLeg: [0, 0, 0], rightLeg: [0, 0, 0] })],
  ]),
  make("salute", "salut na pożegnanie", 1.8, false, [
    [0, pose({ rightArm: [0, 0, 0], head: [0, 0, 0] })],
    [0.4, pose({ rightArm: [140, 0, 45], head: [5, 0, 0] })],
    [0.9, pose({ rightArm: [140, 0, 30] })],
    [1.2, pose({ rightArm: [150, 0, -30], head: [8, 0, 0] })],
    [1.8, pose({})],
  ]),
  make("bow", "ukłon na pożegnanie", 2.0, false, [
    [0, pose(NEUTRAL)],
    [0.8, pose({ torso: [-28, 0, 0], head: [-15, 0, 0], rightArm: [25, 0, 25], leftArm: [-10, 0, 10] })],
    [1.6, pose({})],
    [2.0, pose(NEUTRAL)],
  ]),
  make("wave", "machanie (wolna ręka)", 1.0, true, [
    [0, pose({ leftArm: [170, 0, 20], head: [5, -10, 0] })],
    [0.25, pose({ leftArm: [170, 0, 50] })],
    [0.5, pose({ leftArm: [170, 0, 20] })],
    [0.75, pose({ leftArm: [170, 0, 50] })],
  ]),
  // ---- wielka walka (shared/sim/bigBattle.ts) ----
  make("kick", "kopnięcie", 0.8, false, [
    [0, pose(READY)],
    [0.14, pose({ rightLeg: [35, 0, -4], leftLeg: [-8, 0, 4], torso: [-6, -10, 0], leftArm: [70, 0, -30], rightArm: [50, 0, 25], head: [6, 10, 0] })],
    [0.3, pose({ rightLeg: [105, 0, -4], leftLeg: [-15, 0, 4], torso: [12, -15, 0], leftArm: [55, 0, -40], rightArm: [-15, 0, 30], head: [-6, 15, 0] }, 0.2)],
    [0.5, pose({ rightLeg: [98, 0, -4] }, 0.2)],
    [0.8, pose(READY)],
  ], { priority: 3 }),
  make("throw", "rzut (mołotow)", 1.0, false, [
    [0, pose({ ...READY, rightArm: [40, 0, -10] })],
    [0.3, pose({ rightArm: [200, 0, -15], leftArm: [75, 0, -20], torso: [10, -25, 0], head: [8, 20, 0], leftLeg: [25, 0, 4], rightLeg: [-30, 0, -4] })],
    [0.5, pose({ rightArm: [85, 0, 5], leftArm: [30, 0, -25], torso: [-16, 22, 0], head: [2, -12, 0], leftLeg: [-10, 0, 4], rightLeg: [20, 0, -4] })],
    [0.7, pose({ rightArm: [55, 0, 12] })],
    [1.0, pose(READY)],
  ], { priority: 3 }),
  make("laugh", "śmiech", 1.6, false, [
    [0, pose(NEUTRAL)],
    [0.2, pose({ torso: [12, 0, 0], head: [28, 0, 0], leftArm: [35, 0, -32], rightArm: [35, 0, 32] }, 0.1)],
    [0.4, pose({ torso: [4, 0, 0], head: [14, 0, 0] })],
    [0.6, pose({ torso: [12, 0, 0], head: [28, 0, 0] }, 0.1)],
    [0.8, pose({ torso: [4, 0, 0], head: [14, 0, 0] })],
    [1.0, pose({ torso: [12, 0, 0], head: [28, 0, 0] }, 0.1)],
    [1.3, pose({ torso: [-14, 0, 0], head: [-4, 0, 0], leftArm: [45, 0, -28], rightArm: [45, 0, 28] })],
    [1.6, pose(NEUTRAL)],
  ]),
  make("point-laugh", "pokazuje palcem i się śmieje", 1.4, false, [
    [0, pose(NEUTRAL)],
    [0.25, pose({ rightArm: [95, 0, 4], leftArm: [35, 0, -32], torso: [8, 0, 0], head: [16, 0, 0] })],
    [0.5, pose({ torso: [2, 0, 0], head: [6, 0, 0] })],
    [0.75, pose({ torso: [9, 0, 0], head: [18, 0, 0] })],
    [1.0, pose({ torso: [2, 0, 0], head: [6, 0, 0] })],
    [1.4, pose(NEUTRAL)],
  ]),
  make("panel-look", "patrzy w panel", 2.0, true, [
    [0, pose({ head: [-12, 0, 0], leftArm: [25, 0, -8], rightArm: [40, 0, 8], torso: [-4, 0, 0] })],
    [1.0, pose({ head: [-8, 6, 0], rightArm: [44, 0, 10] })],
  ]),
  make("panel-tap", "klika w panel", 1.2, false, [
    [0, pose({ head: [-10, 0, 0], rightArm: [60, 0, 6], leftArm: [20, 0, -8] })],
    [0.25, pose({ rightArm: [88, 0, 8] })],
    [0.4, pose({ rightArm: [96, 0, 8], torso: [-6, 0, 0] })],
    [0.6, pose({ rightArm: [86, 0, 8], torso: [-2, 0, 0] })],
    [0.8, pose({ rightArm: [97, 0, 4], torso: [-6, 0, 0] })],
    [1.2, pose({ rightArm: [40, 0, 6], torso: [0, 0, 0], head: [-4, 0, 0] })],
  ]),
  make("grab", "łapie", 0.6, false, [
    [0, pose(READY)],
    [0.3, pose({ leftArm: [100, 0, -18], rightArm: [100, 0, 18], torso: [-22, 0, 0], head: [20, 0, 0], leftLeg: [-20, 0, 4], rightLeg: [10, 0, -4] })],
    [0.6, pose({ leftArm: [92, 0, -8], rightArm: [92, 0, 8] })],
  ]),
  make("pin-down", "przytrzymuje na podłodze", 1.0, true, [
    [0, pose({ torso: [-55, 0, 0], head: [38, 0, 0], leftArm: [55, 0, -10], rightArm: [55, 0, 10], leftLeg: [35, 0, 4], rightLeg: [-30, 0, -4] })],
    [0.5, pose({ torso: [-58, 0, 0], leftArm: [50, 0, -12], rightArm: [60, 0, 12] })],
  ]),
  make("pinned", "przytrzymany - leży i się wyrywa", 0.8, true, [
    [0, pose({ torso: [90, 0, 0], head: [-25, 18, 0], leftArm: [60, 0, 55], rightArm: [40, 0, -55], leftLeg: [18, 0, 8], rightLeg: [-4, 0, -8] }, PINNED_Y)],
    [0.4, pose({ head: [-25, -18, 0], leftArm: [40, 0, 55], rightArm: [60, 0, -55], leftLeg: [-4, 0, 8], rightLeg: [18, 0, -8] }, PINNED_Y)],
  ]),
  make("thrown", "odrzucony", 1.0, false, [
    [0, pose(READY)],
    [0.12, pose({ torso: [45, 0, 18], head: [30, 0, 12], leftArm: [70, 0, 85], rightArm: [50, 0, -85], leftLeg: [50, 0, 12], rightLeg: [35, 0, -12] }, 0.6)],
    [0.6, pose({ torso: [25, 0, -8], head: [12, 0, 0], leftArm: [30, 0, 40], rightArm: [30, 0, -40], leftLeg: [20, 0, 4], rightLeg: [10, 0, -4] }, 0.3)],
    [1.0, pose(READY)],
  ]),
];

const ANIM_BY_ID = new Map(ANIME_ANIMS.map((a) => [a.id, a]));

/** id wbudowanej animacji (literówka w kodzie bota = błąd od razu, a nie cicha poza spoczynkowa) */
export function animeId(name: string): string {
  const id = "@anime-" + name;
  if (!ANIM_BY_ID.has(id)) throw new Error("Nie ma animacji anime: " + name);
  return id;
}

const TONE = "#1d1d24", GOLD = "#d4a017", RED = "#ff1744";

/** Ban Hammer: ciężki młot z części (uchwyt z oplotem, obuch ze świecącymi pasami i złotymi czołami) */
export const BAN_HAMMER: ToolDef = {
  id: "@banhammer",
  name: "Ban Hammer",
  type: "custom",
  model: "hammer",
  color: RED,
  damage: 0,
  range: 8,
  cooldown: 1,
  heal: 0,
  boost: 0,
  starter: false,
  parts: [
    { name: "Handle", shape: "cylinder", x: 0, y: 1.2, z: 0, sx: 0.26, sy: 3.6, sz: 0.26, color: TONE, material: "metal" },
    { name: "Oplot", shape: "cylinder", x: 0, y: -0.2, z: 0, sx: 0.31, sy: 0.18, sz: 0.31, color: GOLD, material: "metal" },
    { name: "Oplot", shape: "cylinder", x: 0, y: 0.2, z: 0, sx: 0.31, sy: 0.18, sz: 0.31, color: GOLD, material: "metal" },
    { name: "Oplot", shape: "cylinder", x: 0, y: 0.6, z: 0, sx: 0.31, sy: 0.18, sz: 0.31, color: GOLD, material: "metal" },
    { name: "Głowica", shape: "sphere", x: 0, y: -0.7, z: 0, sx: 0.45, sy: 0.45, sz: 0.45, color: GOLD, material: "metal" },
    { name: "Obuch", shape: "box", x: 0, y: 3.4, z: 0, sx: 1.2, sy: 1.2, sz: 2.6, color: "#2b2d42", material: "metal" },
    { name: "Pas", shape: "box", x: 0, y: 3.4, z: -0.7, sx: 1.24, sy: 1.24, sz: 0.22, color: RED, material: "neon" },
    { name: "Pas", shape: "box", x: 0, y: 3.4, z: 0.7, sx: 1.24, sy: 1.24, sz: 0.22, color: RED, material: "neon" },
    { name: "Znak", shape: "box", x: 0, y: 3.4, z: 0, sx: 1.26, sy: 0.5, sz: 0.9, color: RED, material: "neon" },
    { name: "Czoło", shape: "cylinder", x: 0, y: 3.4, z: -1.35, sx: 1.35, sy: 0.25, sz: 1.35, rx: 90, color: GOLD, material: "metal" },
    { name: "Czoło", shape: "cylinder", x: 0, y: 3.4, z: 1.35, sx: 1.35, sy: 0.25, sz: 1.35, rx: 90, color: GOLD, material: "metal" },
    { name: "Klejnot", shape: "sphere", x: 0, y: 4.05, z: 0, sx: 0.4, sy: 0.4, sz: 0.4, color: "#ffd54f", material: "neon" },
  ],
  tip: [0, 3.4, -1.5],
  anim: "swing",
  icon: "🔨",
};

/**
 * Mołotow (tylko wygląd - rzucają nim boty w wielkiej walce): szklana butelka trzymana za brzuśca, szyjka,
 * szmatka-knot i płomyk na górze. Wybuch i ogień po rzucie to efekty kosmetyczne (AnimeFx "boom" / "fire"), bez obrażeń.
 */
export const MOLOTOV: ToolDef = {
  id: "@molotov",
  name: "Mołotow",
  type: "custom",
  model: "potion",
  color: "#2e7d32",
  damage: 0,
  range: 0,
  cooldown: 1,
  heal: 0,
  boost: 0,
  starter: false,
  parts: [
    { name: "Handle", shape: "cylinder", x: 0, y: 0.25, z: 0, sx: 0.5, sy: 0.9, sz: 0.5, color: "#2e7d32", material: "glass", transparency: 0.2 },
    { name: "Płyn", shape: "cylinder", x: 0, y: 0.08, z: 0, sx: 0.42, sy: 0.5, sz: 0.42, color: "#ffb300", material: "glass", transparency: 0.3 },
    { name: "Szyjka", shape: "cylinder", x: 0, y: 0.9, z: 0, sx: 0.22, sy: 0.45, sz: 0.22, color: "#2e7d32", material: "glass", transparency: 0.2 },
    { name: "Knot", shape: "box", x: 0, y: 1.22, z: 0, sx: 0.18, sy: 0.32, sz: 0.18, color: "#efebe9" },
    { name: "Płomień", shape: "sphere", x: 0, y: 1.5, z: 0, sx: 0.36, sy: 0.5, sz: 0.36, color: "#ff6d00", material: "neon" },
    { name: "Płomień", shape: "sphere", x: 0, y: 1.52, z: 0, sx: 0.18, sy: 0.3, sz: 0.18, color: "#ffea00", material: "neon" },
  ],
  tip: [0, 1.5, 0],
  anim: "none",
  icon: "🔥",
};

export const BUILTIN_TOOLS: ToolDef[] = [BAN_HAMMER, MOLOTOV];
const TOOL_BY_ID = new Map(BUILTIN_TOOLS.map((t) => [t.id, t]));

/** wbudowane id zaczynają się od "@" - takich nie ma w zapisanych grach (sanitizeWorld nadaje zwykłe id) */
export const isBuiltinId = (id: unknown): id is string => typeof id === "string" && id.startsWith("@");

/** animacja ze świata albo wbudowana (po id) */
export function findAnimation(list: readonly AnimDef[], id: string | null | undefined): AnimDef | null {
  if (!id) return null;
  return list.find((a) => a.id === id) ?? ANIM_BY_ID.get(id) ?? null;
}

/** wbudowana animacja po nazwie ("Anime: Dash", wielkość liter bez znaczenia) albo id - dla skryptów */
export function builtinAnimation(nameOrId: string): AnimDef | null {
  const n = nameOrId.trim().toLowerCase();
  return ANIM_BY_ID.get(nameOrId) ?? ANIME_ANIMS.find((a) => a.name.toLowerCase() === n) ?? null;
}

/** narzędzie ze świata albo wbudowane (po id) */
export function findTool(list: readonly ToolDef[], id: string | null | undefined): ToolDef | null {
  if (!id) return null;
  return list.find((t) => t.id === id) ?? TOOL_BY_ID.get(id) ?? null;
}

// ---------- efekty (wiadomość "afx" od serwera) ----------

export type AnimeFx =
  /** smuga ruchu za postacią (włącz / wyłącz) */
  | { k: "trail"; sid: string; on: boolean; c?: string }
  /** fala uderzeniowa: płaski pierścień cząsteczek */
  | { k: "wave"; x: number; y: number; z: number; c?: string; r?: number }
  /** trafienie: rozbłysk i iskry (big = mocniejsze, z delikatnym wstrząsem kamery w pobliżu) */
  | { k: "impact"; x: number; y: number; z: number; big?: boolean }
  /** postać znika od stóp do głowy w `secs` sekund (cząsteczki światła) */
  | { k: "dissolve"; sid: string; secs: number }
  /** przedmiot przywołany do ręki (magiczny błysk) */
  | { k: "summon"; sid: string; c?: string }
  // ---- wielka walka: wszystko tylko wygląd, krótko, bez obrażeń i bez zmian mapy ----
  /** lecący przedmiot po łuku (mołotow z ręki bota, kamień z nieba) - `secs` lotu, `h` wysokość łuku */
  | { k: "throw"; item: "molotov" | "rock"; from: [number, number, number]; to: [number, number, number]; secs: number; h?: number }
  /** płonąca plama na ziemi przez `secs` sekund (sam ogień i dym z cząsteczek) */
  | { k: "fire"; x: number; y: number; z: number; r?: number; secs: number }
  /** wybuch: rozbłysk, ogień, dym, iskry; wstrząs kamery tylko blisko i delikatny */
  | { k: "boom"; x: number; y: number; z: number; big?: boolean }
  /** krater po kamieniu: ciemny ślad i kurz, znika po `secs` sekundach */
  | { k: "crater"; x: number; y: number; z: number; r: number; secs: number }
  /** drgająca ziemia: wstrząs kamery u graczy w promieniu `r` przez `secs` sekund (`p` = siła, 1 = delikatnie) */
  | { k: "quake"; x: number; z: number; r: number; secs: number; p?: number }
  /** duży napis na środku ekranu na chwilę (początek wielkiej walki, wejście Predatora) */
  | { k: "banner"; text: string; secs: number; c?: string }
  // ---- koniec świata (shared/sim/worldRuin.ts): zniszczenia robi serwer, to są tylko obrazki i dźwięki ----
  /** meteoryt: ognista kula z nieba (`secs` lotu) i czerwony krąg ostrzegawczy o promieniu `r` w miejscu upadku */
  | { k: "meteor"; from: [number, number, number]; to: [number, number, number]; secs: number; r: number }
  /** piorun z piekielnego nieba w punkt (błysk nieba, grzmot) */
  | { k: "bolt"; x: number; y: number; z: number }
  /** fala uderzeniowa: rozchodzący się pierścień o promieniu `r` i mocny wstrząs blisko */
  | { k: "shock"; x: number; y: number; z: number; r: number; c?: string }
  /** pęknięcie nieba (trzask i błysk u wszystkich) */
  | { k: "skycrack" };

/** granice efektów (klient i tak je przycina - tu dla serwera i testów) */
export const FX_LIMITS = { fireSecs: 8, craterSecs: 12, quakeSecs: 4, throwSecs: 3, radius: 20, meteorSecs: 4, shockR: 90 };

/** efekt z sensownymi wartościami (krótko, mały zasięg) albo null, gdy coś jest nie tak */
export function cleanFx(f: AnimeFx): AnimeFx | null {
  const ok = (...n: number[]) => n.every((v) => typeof v === "number" && Number.isFinite(v));
  const cl = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
  switch (f.k) {
    case "throw":
      if (!ok(...f.from, ...f.to, f.secs)) return null;
      return { ...f, secs: cl(f.secs, 0.2, FX_LIMITS.throwSecs), h: cl(f.h ?? 4, 0, 40) };
    case "fire":
      if (!ok(f.x, f.y, f.z, f.secs)) return null;
      return { ...f, r: cl(f.r ?? 2, 0.5, 6), secs: cl(f.secs, 0.5, FX_LIMITS.fireSecs) };
    case "crater":
      if (!ok(f.x, f.y, f.z, f.r, f.secs)) return null;
      return { ...f, r: cl(f.r, 0.5, 6), secs: cl(f.secs, 1, FX_LIMITS.craterSecs) };
    case "quake":
      if (!ok(f.x, f.z, f.r, f.secs)) return null;
      return { ...f, r: cl(f.r, 1, 200), secs: cl(f.secs, 0.2, FX_LIMITS.quakeSecs), ...(f.p !== undefined ? { p: ok(f.p) ? cl(f.p, 0, 3) : 1 } : {}) };
    case "meteor":
      if (!ok(...f.from, ...f.to, f.secs, f.r)) return null;
      return { ...f, secs: cl(f.secs, 0.3, FX_LIMITS.meteorSecs), r: cl(f.r, 1, 14) };
    case "bolt":
      return ok(f.x, f.y, f.z) ? f : null;
    case "shock":
      if (!ok(f.x, f.y, f.z, f.r)) return null;
      return { ...f, r: cl(f.r, 2, FX_LIMITS.shockR) };
    case "banner": {
      const text = typeof f.text === "string" ? f.text.trim().slice(0, 40) : "";
      if (!text || !ok(f.secs)) return null;
      return { ...f, text, secs: cl(f.secs, 0.5, 5) };
    }
    default:
      return f;
  }
}

/** wysokość postaci od stóp do czubka głowy (jednostki postaci) */
export const BODY_HEIGHT = 5.2;

/** poziom "cięcia" nad stopami przy znikaniu (progress 0..1): pod nim postaci już nie ma */
export const dissolveCut = (progress: number, height = BODY_HEIGHT) => Math.max(0, Math.min(1, progress)) * (height + 1.4) - 0.7;

/** widoczność części ciała, której środek jest `partY` nad stopami, przy znikaniu od dołu (1 = cała, 0 = zniknęła) */
export function dissolveAlpha(partY: number, progress: number, height = BODY_HEIGHT): number {
  if (progress <= 0) return 1;
  if (progress >= 1) return 0;
  const a = (partY - dissolveCut(progress, height)) / 1.4 + 0.5;
  return a < 0 ? 0 : a > 1 ? 1 : a;
}
