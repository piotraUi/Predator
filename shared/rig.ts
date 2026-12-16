// Ciało postaci opisane danymi (wspólne dla serwera, Apexa i Babylona): części, stawy, punkty mocowania i wysokość.
// Każda kończyna ma dwa segmenty (ramię + przedramię, udo + goleń) zginane w łokciu i w kolanie.
// Nowe typy ciała dodaje się tu jako kolejny wpis w BODIES - silniki rysują to, co jest w opisie.
//
// Układ postaci (jednostki postaci, przód to -z, prawa strona postaci to -x, stopy w (0,0,0)).
// Ciało nr 1 ("classic") to dotychczasowa klockowa postać: tułów 2×2×1, głowa 1.2³, ręce i nogi 1×2×1,
// barki w (±1.5, 4, 0), biodra w (±0.5, 2, 0), szyja w (0, 4, 0), zgięcie w pasie w (0, 2, 0).

export type V3 = [number, number, number];
/** kończyny: lewa / prawa ręka, lewa / prawa noga */
export type LimbKey = "la" | "ra" | "ll" | "rl";
export const LIMB_KEYS: LimbKey[] = ["la", "ra", "ll", "rl"];
/** nazwy kończyn jak w animacjach (Joint) */
export const LIMB_JOINT = { la: "leftArm", ra: "rightArm", ll: "leftLeg", rl: "rightLeg" } as const;
export type LimbJoint = (typeof LIMB_JOINT)[LimbKey];
export const LIMB_JOINTS: LimbJoint[] = ["leftArm", "rightArm", "leftLeg", "rightLeg"];

export interface LimbDef {
  /** staw u nasady (bark / biodro) w układzie postaci */
  root: V3;
  /** wymiary całej wyprostowanej kończyny [szerokość, długość, grubość] */
  size: V3;
  /** długość górnego segmentu (ramię / udo); reszta to przedramię / goleń */
  upper: number;
}

/** kolor dodatku ciała: kolor części awatara albo stały kolor "#rrggbb" */
export type ExtraColor = "head" | "torso" | "arms" | "legs" | `#${string}`;
/**
 * Stały element wyglądu ciała (uszy, ogon, antena, rogi...) doczepiony do głowy albo tułowia.
 * Kształty jak w dodatkach postaci (oba silniki je rysują): box, sphere, cylinder, wedge.
 */
export interface BodyExtra {
  at: "head" | "torso";
  shape: "box" | "sphere" | "cylinder" | "wedge";
  /** środek w układzie bryły */
  p: V3;
  /** wymiary */
  s: V3;
  /** obrót w stopniach (kolejność jak w dodatkach: z, x, y) */
  r?: V3;
  color: ExtraColor;
  /** świeci (neon) */
  neon?: boolean;
  /** chowa się pod czapką (uszy, antena, rogi) - czapka nie przebija się przez nie */
  underHat?: boolean;
}

export interface BodyDef {
  id: string;
  /** nazwa w edytorze awatara */
  name: string;
  icon: string;
  /** wymiary brył */
  head: V3;
  torso: V3;
  /** szyja (staw głowy) i środek głowy nad nią */
  neck: V3;
  headUp: number;
  /** zgięcie w pasie (górna połowa: tułów, ręce, głowa) */
  waist: V3;
  /** środek tułowia */
  torsoCenter: V3;
  limbs: Record<LimbKey, LimbDef>;
  /** wysokość od stóp do czubka głowy */
  height: number;
  /** środek ciężkości (oś salta, pływania) */
  pivot: number;
  /** obniżenie ciała przy siedzeniu (spód ud równo z siedziskiem) */
  sitY: number;
  /** punkty mocowania w układzie bryły: czapka / włosy (głowa), plecy i szyja (tułów), dłoń (koniec kończyny) */
  attach: { hat: V3; back: V3; neck: V3; grip: V3 };
  /** stałe elementy wyglądu (uszy, ogon, antena...) */
  extras?: BodyExtra[];
  /** krótki opis w edytorze */
  desc?: string;
  /** R6: ręce i nogi z jednego kawałka - łokcie i kolana się nie zginają */
  stiff?: boolean;
}

const limb = (x: number, y: number, len = 2, w = 1, d = 1): LimbDef => ({ root: [x, y, 0], size: [w, len, d], upper: len / 2 });

/** Ciało nr 1: zwykła klockowa postać Predatora (R6, jak przed przebudową) */
export const CLASSIC_BODY: BodyDef = {
  id: "classic",
  name: "Klasyczne (R6)",
  icon: "🧍",
  desc: "Stara postać z 6 części, bez łokci i kolan",
  stiff: true,
  head: [1.2, 1.2, 1.2],
  torso: [2, 2, 1],
  neck: [0, 4, 0],
  headUp: 0.6,
  waist: [0, 2, 0],
  torsoCenter: [0, 3, 0],
  limbs: { la: limb(1.5, 4), ra: limb(-1.5, 4), ll: limb(0.5, 2), rl: limb(-0.5, 2) },
  height: 5.2,
  pivot: 2.6,
  sitY: -1.5,
  attach: { hat: [0, 0.6, 0], back: [0, 0, 0.5], neck: [0, 1, 0], grip: [0, -1, -0.1] },
};

/** proporcje ciała: z nich liczymy stawy, wysokość, siedzenie i punkty mocowania (jak w CLASSIC_BODY) */
export interface BodyShape {
  id: string;
  name: string;
  icon: string;
  desc: string;
  head: V3;
  torso: V3;
  /** długość / szerokość / grubość nogi i odstęp bioder od środka */
  leg: V3;
  hipX: number;
  /** długość / szerokość / grubość ręki */
  arm: V3;
  /** szyja: odstęp głowy od tułowia */
  neckGap?: number;
  /** ile dodatki ciała (antena...) wystają nad głowę */
  topExtra?: number;
  extras?: BodyExtra[];
}

/** Ciało z proporcji. Dla proporcji klasycznych wychodzi dokładnie CLASSIC_BODY (test w rig.test.ts). */
export function makeBody(s: BodyShape): BodyDef {
  const [legLen, legW, legD] = s.leg;
  const [armLen, armW, armD] = s.arm;
  const [tw, th, td] = s.torso;
  const shoulder = legLen + th;
  const neckY = shoulder + (s.neckGap ?? 0);
  const height = neckY + s.head[1] + (s.topExtra ?? 0);
  const armX = tw / 2 + armW / 2;
  return {
    id: s.id,
    name: s.name,
    icon: s.icon,
    desc: s.desc,
    head: s.head,
    torso: s.torso,
    neck: [0, neckY, 0],
    headUp: s.head[1] / 2,
    waist: [0, legLen, 0],
    torsoCenter: [0, legLen + th / 2, 0],
    limbs: {
      la: limb(armX, shoulder, armLen, armW, armD),
      ra: limb(-armX, shoulder, armLen, armW, armD),
      ll: limb(s.hipX, legLen, legLen, legW, legD),
      rl: limb(-s.hipX, legLen, legLen, legW, legD),
    },
    height,
    pivot: height / 2,
    sitY: -(legLen - legD / 2),
    attach: { hat: [0, s.head[1] / 2, 0], back: [0, 0, td / 2], neck: [0, th / 2, 0], grip: [0, -armLen / 2, -0.1] },
    ...(s.extras ? { extras: s.extras } : {}),
  };
}

/** Ciało nr 2: wysokie i smukłe (cienkie ręce i nogi, mniejsza głowa) */
export const SLIM_BODY = makeBody({
  id: "slim",
  name: "Smukłe",
  icon: "🕴️",
  desc: "Wysoka, szczupła postać z długimi nogami",
  head: [1.05, 1.05, 1.05],
  torso: [1.6, 2.1, 0.8],
  leg: [2.5, 0.72, 0.76],
  hipX: 0.42,
  arm: [2.3, 0.6, 0.64],
});

/** Ciało nr 3: maluch - wielka głowa na małym ciele */
export const CHIBI_BODY = makeBody({
  id: "chibi",
  name: "Maluch",
  icon: "👶",
  desc: "Duża głowa, małe ciało - jak figurka",
  head: [1.9, 1.9, 1.9],
  torso: [1.6, 1.4, 0.9],
  leg: [1.2, 0.8, 0.8],
  hipX: 0.4,
  // ręce na tyle długie, żeby kubek sięgał ust dużej głowy
  arm: [1.6, 0.6, 0.62],
});

const STEEL = "#9aa3ad";
/** Ciało nr 4: robot - szerokie barki, metalowa szyja, antena ze światełkiem i śruby po bokach głowy */
export const ROBOT_BODY = makeBody({
  id: "robot",
  name: "Robot",
  icon: "🤖",
  desc: "Kanciasty robot z anteną i szyją ze stali",
  head: [1.4, 1.2, 1.25],
  torso: [2.4, 2.0, 1.3],
  leg: [2, 1.0, 1.1],
  hipX: 0.62,
  arm: [2.1, 0.9, 1.0],
  neckGap: 0.18,
  topExtra: 0.45,
  extras: [
    { at: "torso", shape: "cylinder", p: [0, 1.1, 0], s: [0.7, 0.3, 0.7], color: STEEL },
    { at: "head", shape: "cylinder", p: [0, 0.85, 0], s: [0.12, 0.5, 0.12], color: STEEL, underHat: true },
    { at: "head", shape: "sphere", p: [0, 1.15, 0], s: [0.28, 0.28, 0.28], color: "#ff4d4d", neon: true, underHat: true },
    { at: "head", shape: "cylinder", p: [0.76, 0, 0], s: [0.4, 0.14, 0.4], r: [0, 0, 90], color: STEEL },
    { at: "head", shape: "cylinder", p: [-0.76, 0, 0], s: [0.4, 0.14, 0.4], r: [0, 0, 90], color: STEEL },
    // lampka na piersi (mała - nie zasłania nadruku koszulki)
    { at: "torso", shape: "box", p: [0.75, 0.62, -0.66], s: [0.3, 0.16, 0.04], color: "#6cf3ff", neon: true },
  ],
});

/** Ciało nr 5: zwierzak - spiczaste uszy i puszysty ogon */
export const ANIMAL_BODY = makeBody({
  id: "animal",
  name: "Zwierzak",
  icon: "🦊",
  desc: "Niższy zwierzak ze spiczastymi uszami i ogonem",
  head: [1.45, 1.3, 1.3],
  torso: [1.8, 1.7, 1.0],
  leg: [1.6, 0.85, 0.9],
  hipX: 0.46,
  arm: [1.7, 0.74, 0.8],
  topExtra: 0.3,
  extras: [
    // uszy: romby wpuszczone do połowy w głowę (z przodu wyglądają jak trójkąty), środek ucha różowy
    { at: "head", shape: "box", p: [0.42, 0.68, 0.05], s: [0.56, 0.56, 0.22], r: [0, 0, 45], color: "head", underHat: true },
    { at: "head", shape: "box", p: [-0.42, 0.68, 0.05], s: [0.56, 0.56, 0.22], r: [0, 0, 45], color: "head", underHat: true },
    { at: "head", shape: "box", p: [0.42, 0.7, -0.08], s: [0.32, 0.32, 0.04], r: [0, 0, 45], color: "#ffb3c7", underHat: true },
    { at: "head", shape: "box", p: [-0.42, 0.7, -0.08], s: [0.32, 0.32, 0.04], r: [0, 0, 45], color: "#ffb3c7", underHat: true },
    // ogon: z dołu pleców ukośnie do tyłu i w górę, biała końcówka
    { at: "torso", shape: "cylinder", p: [0, -0.3, 0.8], s: [0.34, 1.2, 0.34], r: [35, 0, 0], color: "head" },
    { at: "torso", shape: "sphere", p: [0, 0.24, 1.18], s: [0.46, 0.46, 0.46], color: "#ffffff" },
  ],
});

/** Ciało nr 6: potworek - wielki i krępy, długie ręce, krótkie nogi, różki i kolce na plecach */
export const MONSTER_BODY = makeBody({
  id: "monster",
  name: "Potworek",
  icon: "👾",
  desc: "Krępy potworek z różkami, kolcami i długimi rękami",
  head: [1.5, 1.3, 1.4],
  torso: [2.6, 2.2, 1.5],
  leg: [1.6, 1.1, 1.2],
  hipX: 0.7,
  arm: [2.6, 1.0, 1.1],
  topExtra: 0.4,
  extras: [
    { at: "head", shape: "cylinder", p: [0.48, 0.85, 0], s: [0.22, 0.6, 0.22], r: [0, 0, -22], color: "#f3e6c8", underHat: true },
    { at: "head", shape: "cylinder", p: [-0.48, 0.85, 0], s: [0.22, 0.6, 0.22], r: [0, 0, 22], color: "#f3e6c8", underHat: true },
    { at: "torso", shape: "box", p: [0, 0.6, 0.75], s: [0.16, 0.42, 0.42], r: [45, 0, 0], color: "head" },
    { at: "torso", shape: "box", p: [0, 0.02, 0.75], s: [0.16, 0.48, 0.48], r: [45, 0, 0], color: "head" },
    { at: "torso", shape: "box", p: [0, -0.56, 0.75], s: [0.16, 0.42, 0.42], r: [45, 0, 0], color: "head" },
  ],
});

/** Typy ciała do wyboru (kolejne dochodzą jako dane); pierwsze to zwykłe ciało */
export const BODIES: BodyDef[] = [CLASSIC_BODY, SLIM_BODY, CHIBI_BODY, ROBOT_BODY, ANIMAL_BODY, MONSTER_BODY];
export const DEFAULT_BODY = CLASSIC_BODY.id;
const BY_ID = new Map(BODIES.map((b) => [b.id, b]));

/** czy to znany typ ciała */
export const isBodyId = (v: unknown): v is string => typeof v === "string" && BY_ID.has(v);
/** ciało z awatara (nieznane / brak = klasyczne - stare awatary wyglądają jak dawniej) */
export function bodyOf(a: object | null | undefined): BodyDef {
  const id = (a as { body?: unknown } | null | undefined)?.body;
  return (typeof id === "string" && BY_ID.get(id)) || CLASSIC_BODY;
}

// ---------- segmenty kończyn ----------

/** zakres granic segmentów: górny od nasady do łokcia, dolny od łokcia do końca (ułamki długości od góry) */
export function segmentSpan(l: LimbDef, seg: "upper" | "lower"): [number, number] {
  const k = l.upper / l.size[1];
  return seg === "upper" ? [0, k] : [k, 1];
}

/** środki segmentów w układzie "całej kończyny" (środek wyprostowanej kończyny w 0): górny wyżej, dolny niżej */
export function segmentOffset(l: LimbDef, seg: "upper" | "lower"): number {
  const len = l.size[1];
  return seg === "upper" ? len / 2 - l.upper / 2 : len / 2 - l.upper - (len - l.upper) / 2;
}

/** wymiary segmentu */
export function segmentSize(l: LimbDef, seg: "upper" | "lower"): V3 {
  return [l.size[0], seg === "upper" ? l.upper : l.size[1] - l.upper, l.size[2]];
}

// ---------- dopasowanie rzeczy do ciała ----------

/** wymiary klasycznej głowy i tułowia - do nich są zrobione czapki, włosy, plecaki i rzeczy graczy */
const BASE_HEAD: V3 = [1.2, 1.2, 1.2];
const BASE_TORSO: V3 = [2, 2, 1];

/**
 * Skala rzeczy noszonych na głowie (czapki, włosy, okulary, rzeczy graczy) i na tułowiu (plecy, szyja) dla danego ciała:
 * każda oś osobno, tak żeby rzecz zrobiona dla klasycznej głowy 1.2³ / tułowia 2×2×1 leżała tak samo na innej bryle.
 * Dla ciała klasycznego [1,1,1].
 */
export function wearScale(b: BodyDef): { head: V3; torso: V3 } {
  const div = (a: V3, c: V3): V3 => [a[0] / c[0], a[1] / c[1], a[2] / c[2]];
  return { head: div(b.head, BASE_HEAD), torso: div(b.torso, BASE_TORSO) };
}

/** usta w układzie głowy (na przedniej ścianie, trochę poniżej środka) - tam picie i jedzenie przykłada kubek */
export function mouthLocal(b: BodyDef): V3 {
  return [0, (-0.25 * b.head[1]) / 1.2, -(b.head[2] / 2 + 0.02)];
}

/** dodatki ciała widoczne przy danym wyglądzie (uszy, antena, rogi chowają się pod czapką) */
export function visibleExtras(b: BodyDef, a: { hat?: string } | null | undefined): BodyExtra[] {
  const hat = !!a?.hat && a.hat !== "none";
  return (b.extras ?? []).filter((e) => !(hat && e.underHat));
}

/** kolor dodatku ciała (#rrggbb) dla wyglądu awatara */
export function extraColor(e: BodyExtra, a: { head: string; torso: string; arms: string; legs: string }): string {
  return e.color.startsWith("#") ? e.color : a[e.color as "head"];
}

/** zgięcie łokcia / kolana: granice kąta (radiany); łokieć zgina przedramię do przodu, kolano goleń do tyłu */
export const BEND_MIN = -0.15;
export const BEND_MAX = 2.6;
export const clampBend = (v: number) => (Number.isFinite(v) ? Math.max(BEND_MIN, Math.min(BEND_MAX, v)) : 0);
/** znak obrotu wokół x: ręce zginają się do przodu (+), nogi do tyłu (-) */
export const bendSign = (k: LimbKey) => (k === "la" || k === "ra" ? 1 : -1);
