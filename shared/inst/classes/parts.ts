// Klocki i to, co na nich wisi (światło, cząsteczki, kliknięcie, ekran, połączenia).
// Właściciel po fundamencie: pakiet 6 (fizyka i świat). Nowe właściwości dopisuj extendClass / patchProp w swoim pliku.
import { extendClass, patchProp, registerClass } from "../schema.ts";
import { FACES, MATERIALS, P, PART_SHAPES, V0 } from "./helpers.ts";

const WORLD_PARENTS = ["Workspace", "Model", "Folder", "Place", "UnionOperation", "ReplicatedStorage", "ServerStorage"];

registerClass({
  name: "BasePart",
  extends: "Instance",
  label: "Klocek",
  icon: "part",
  category: "Obiekty",
  abstract: true,
  allowedParents: WORLD_PARENTS,
  props: [
    P.vec3("Position", V0, "Transformacja", { label: "Położenie", description: "Środek klocka w świecie (w UnionOperation: względem środka unii)", min: -5000, max: 5000, step: 0.1 }),
    P.vec3("Rotation", V0, "Transformacja", { label: "Obrót", description: "Obrót w stopniach wokół osi X, Y, Z", min: -360, max: 360, step: 1 }),
    P.vec3("Size", [4, 1, 2], "Transformacja", { label: "Rozmiar", min: 0.1, max: 2048, step: 0.1 }),
    P.color("Color", "#a3a2a5", "Wygląd", { label: "Kolor" }),
    P.num("Transparency", 0, "Wygląd", { label: "Przezroczystość", min: 0, max: 1, step: 0.05 }),
    P.enum("Material", MATERIALS, "plastic", "Wygląd", { label: "Materiał" }),
    P.enum("Shape", PART_SHAPES, "box", "Wygląd", { label: "Kształt" }),
    P.str("Texture", "", "Wygląd", { label: "Wzór", description: "id wzoru (brick, planks...) albo img:<id> własnego obrazu" }),
    P.str("MeshId", "", "Wygląd", { label: "Siatka", description: "Klucz z MeshAsset (tylko wygląd)" }),
    P.bool("ExactMesh", false, "Fizyka", { label: "Kolizje wg siatki", showIf: { prop: "MeshId", equals: "" } }),
    P.str("Label", "", "Wygląd", { label: "Napis nad klockiem" }),
    P.bool("Spin", false, "Wygląd", { label: "Kręci się" }),
    P.bool("CanCollide", true, "Fizyka", { label: "Kolizje" }),
    P.bool("Anchored", true, "Fizyka", { label: "Zakotwiczony", description: "Wyłączone = klocek spada, toczy się i da się go popychać" }),
    P.num("Bounciness", 0.3, "Fizyka", { label: "Sprężystość", min: 0, max: 1, step: 0.05, showIf: { prop: "Anchored", equals: false } }),
    P.bool("Locked", false, "Zachowanie", { label: "Zablokowany", description: "Nie da się go kliknąć w Studiu" }),
    P.bool("Destructible", false, "Zachowanie", { label: "Burzy się od pojazdu" }),
    P.bool("Shred", false, "Zachowanie", { label: "Niszczarka pojazdów" }),
    P.bool("PistonEnabled", false, "Zachowanie", { label: "Tłok" }),
    P.vec3("Piston", [0, 4, 0], "Zachowanie", { label: "Skok tłoka", min: -60, max: 60, showIf: { prop: "PistonEnabled", equals: true } }),
    P.bool("UsePartColor", false, "Wygląd", { label: "Unia w kolorze klocka" }),
    P.bool("Negate", false, "Zachowanie", { label: "Wycina (w unii)" }),
  ],
});

// ----- fizyka i wygląd (pakiet 6): pola, które czyta symulacja (rigid.ts) i migracja -----
extendClass("BasePart", [
  P.num("Friction", 0.5, "Fizyka", { label: "Tarcie", description: "0 = lód, 2 = guma. Dotyczy klocków z fizyką i tych, po których się ślizgają", min: 0, max: 2, step: 0.05 }),
  P.num("Density", 0, "Fizyka", { label: "Gęstość (0 = według materiału)", description: "Decyduje o masie klocka z fizyką (masa = gęstość × objętość)", min: 0, max: 30, step: 0.1, showIf: { prop: "Anchored", equals: false } }),
  P.int("CollisionGroup", 0, "Fizyka", { label: "Grupa kolizji", description: "0 = zwykła. Klocki z tą samą grupą (1-15) nie zderzają się ze sobą (np. części pojazdu, kończyny)", min: 0, max: 15 }),
  P.bool("CanTouch", true, "Fizyka", { label: "Wywołuje dotknięcia", description: "Wyłączone = onTouch nie reaguje na ten klocek" }),
  P.num("Reflectance", 0, "Wygląd", { label: "Połysk", description: "0-1; zapisywane w grze, rysowanie w Apex dojdzie osobno", min: 0, max: 1, step: 0.05 }),
]);
patchProp("BasePart", "Bounciness", { label: "Sprężystość (Elasticity)", description: "0 = nie odbija się, 1 = pełne odbicie" });
patchProp("BasePart", "CanCollide", { description: "Wyłączone = można przez niego przechodzić (gracze i bryły)" });

registerClass({
  name: "Part",
  extends: "BasePart",
  label: "Klocek",
  icon: "part",
  category: "Obiekty",
  description: "Zwykły klocek: skrzynka, kula, walec, klin",
  props: [
    P.enum("Kind", ["normal", "kill", "bounce", "pickup", "npc", "water"], "normal", "Zachowanie", {
      label: "Rodzaj",
      description: "normal, kill = zabija (lawa), bounce = trampolina, pickup = leży na nim narzędzie, npc = postać, water = woda",
    }),
    P.ref("ToolId", "", "Zachowanie", { label: "Narzędzie", showIf: { prop: "Kind", equals: "pickup" } }),
    P.ref("CharacterId", "", "Zachowanie", { label: "Postać NPC", showIf: { prop: "Kind", equals: "npc" } }),
    P.ref("AnimId", "", "Zachowanie", { label: "Animacja NPC", showIf: { prop: "Kind", equals: "npc" } }),
    P.int("NpcHealth", 0, "Zachowanie", { label: "Zdrowie NPC (0 = nietykalny)", min: 0, max: 100000, showIf: { prop: "Kind", equals: "npc" } }),
    P.num("RespawnTime", 5, "Zachowanie", { label: "Wraca po (s)", min: 0, max: 600, showIf: { prop: "Kind", equals: "npc" } }),
  ],
});

registerClass({ name: "SpawnLocation", extends: "BasePart", label: "Miejsce startu", icon: "spawn", category: "Obiekty", description: "Tu pojawiają się gracze" });

registerClass({
  name: "Seat",
  extends: "BasePart",
  label: "Siedzenie",
  icon: "seat",
  category: "Obiekty",
  description: "Krzesło, ławka albo fotel kierowcy pojazdu (cały model razem z siedzeniem jedzie z graczem)",
  props: [
    P.enum("Vehicle", ["none", "car", "boat", "skate", "plane"], "none", "Zachowanie", { label: "Pojazd" }),
    P.bool("Breakable", false, "Zachowanie", { label: "Rozbija się", showIf: { prop: "Vehicle", equals: "car" } }),
  ],
});

registerClass({
  name: "UnionOperation",
  extends: "Part",
  label: "Unia",
  icon: "union",
  category: "Obiekty",
  description: "Klocek złożony z kilku klocków (dzieci mają położenie względem środka unii; Negate = wycina)",
});

// ----- obiekty wiszące na klocku -----
const ON_PART = ["BasePart"];

registerClass({
  name: "PointLight",
  extends: "Instance",
  label: "Światło punktowe",
  icon: "light",
  category: "Efekty",
  leaf: true,
  allowedParents: ON_PART,
  props: [P.color("Color", "#ffffff", "Wygląd", { label: "Kolor" }), P.num("Range", 12, "Wygląd", { label: "Zasięg", min: 1, max: 120 }), P.num("Brightness", 1, "Wygląd", { label: "Jasność", min: 0, max: 10, step: 0.1 })],
});

registerClass({
  name: "ParticleEmitter",
  extends: "Instance",
  label: "Cząsteczki",
  icon: "particles",
  category: "Efekty",
  leaf: true,
  allowedParents: ON_PART,
  description: "Ciągłe cząsteczki wydobywające się z klocka (Apex). Jeden na klocek.",
  props: [
    P.enum("Preset", ["fire", "smoke", "sparks", "magic", "dust", "splash"], "fire", "Wygląd", { label: "Rodzaj", description: "Gotowy wzór; reszta pól zmienia go względem wzoru" }),
    P.color("ColorStart", "", "Wygląd", { label: "Kolor na początku", optional: true, description: "Puste = kolor wzoru" }),
    P.color("ColorEnd", "", "Wygląd", { label: "Kolor na końcu", optional: true }),
    P.num("Size", 1, "Cząsteczka", { label: "Rozmiar (×)", min: 0.2, max: 5, step: 0.1 }),
    P.num("Speed", 1, "Ruch", { label: "Szybkość (×)", min: 0.1, max: 5, step: 0.1 }),
    P.num("Life", 1, "Cząsteczka", { label: "Czas życia (×)", min: 0.2, max: 4, step: 0.1 }),
    P.num("Rate", 1, "Emisja", { label: "Ilość (×)", min: 0.1, max: 5, step: 0.1 }),
    P.num("Gravity", 1, "Ruch", { label: "Grawitacja (×)", description: "ujemna = lecą w górę", min: -3, max: 3, step: 0.1 }),
    P.num("Spread", 1, "Ruch", { label: "Rozrzut (×)", min: 0, max: 2.5, step: 0.1 }),
    P.json("Config", {}, "Wygląd", { hidden: true, label: "Ustawienia (stary zapis EmitterCfg)" }),
  ],
});
const emitterKind = (name: string, label: string, preset: string, description: string) =>
  registerClass({
    name, extends: "ParticleEmitter", label, icon: "particles", category: "Efekty", description,
    props: [P.enum("Preset", ["fire", "smoke", "sparks", "magic", "dust", "splash"], preset, "Wygląd", { hidden: true })],
  });
emitterKind("Fire", "Ogień", "fire", "Płomień na klocku (to samo co ParticleEmitter z rodzajem „Ogień”)");
emitterKind("Smoke", "Dym", "smoke", "Dym unoszący się z klocka");
emitterKind("Sparkles", "Iskry", "sparks", "Iskry sypiące się z klocka");

registerClass({
  name: "Attachment",
  extends: "Instance",
  label: "Punkt zaczepienia",
  icon: "weld",
  category: "Fizyka",
  leaf: true,
  allowedParents: ON_PART,
  description: "Miejsce na klocku (względem jego środka), do którego podpina się połączenia (Attachment0 / Attachment1)",
  props: [
    P.vec3("Position", V0, "Transformacja", { label: "Położenie (względem klocka)", min: -2048, max: 2048, step: 0.1 }),
    P.vec3("Rotation", V0, "Transformacja", { label: "Obrót", min: -360, max: 360, step: 1, description: "Oś Y punktu = oś zawiasu / prowadnicy" }),
    P.bool("Visible", false, "Wygląd", { label: "Widoczny w Studiu" }),
  ],
});

registerClass({
  name: "SpotLight",
  extends: "Instance",
  label: "Reflektor",
  icon: "light",
  category: "Efekty",
  leaf: true,
  allowedParents: ON_PART,
  description: "Światło stożkowe z klocka (zapisane w grze; rysowanie w Apex dojdzie osobno)",
  props: [
    P.color("Color", "#ffffff", "Wygląd", { label: "Kolor" }),
    P.num("Range", 30, "Wygląd", { label: "Zasięg", min: 1, max: 200 }),
    P.num("Brightness", 2, "Wygląd", { label: "Jasność", min: 0, max: 10, step: 0.1 }),
    P.num("Angle", 45, "Wygląd", { label: "Kąt stożka", min: 1, max: 180 }),
    P.enum("Face", FACES, "front", "Wygląd", { label: "Ściana" }),
    P.bool("Shadows", false, "Wygląd", { label: "Cienie" }),
  ],
});
registerClass({
  name: "SurfaceLight",
  extends: "Instance",
  label: "Światło ściany",
  icon: "light",
  category: "Efekty",
  leaf: true,
  allowedParents: ON_PART,
  description: "Światło świecące z jednej ściany klocka (zapisane w grze; rysowanie w Apex dojdzie osobno)",
  props: [
    P.color("Color", "#ffffff", "Wygląd", { label: "Kolor" }),
    P.num("Range", 16, "Wygląd", { label: "Zasięg", min: 1, max: 200 }),
    P.num("Brightness", 1, "Wygląd", { label: "Jasność", min: 0, max: 10, step: 0.1 }),
    P.num("Angle", 90, "Wygląd", { label: "Kąt", min: 1, max: 180 }),
    P.enum("Face", FACES, "front", "Wygląd", { label: "Ściana" }),
  ],
});
extendClass("PointLight", [P.bool("Shadows", false, "Wygląd", { label: "Cienie" })]);

registerClass({
  name: "Beam",
  extends: "Instance",
  label: "Wiązka",
  icon: "particles",
  category: "Efekty",
  leaf: true,
  allowedParents: ON_PART,
  description: "Pas światła między dwoma punktami zaczepienia (zapisany w grze; rysowanie w Apex dojdzie osobno)",
  props: [
    P.ref("Attachment0", "", "Dane", { label: "Początek (Attachment)" }),
    P.ref("Attachment1", "", "Dane", { label: "Koniec (Attachment)" }),
    P.color("Color", "#7ad7ff", "Wygląd", { label: "Kolor" }),
    P.num("Width0", 0.5, "Wygląd", { label: "Szerokość na początku", min: 0, max: 50, step: 0.05 }),
    P.num("Width1", 0.5, "Wygląd", { label: "Szerokość na końcu", min: 0, max: 50, step: 0.05 }),
    P.num("Transparency", 0, "Wygląd", { label: "Przezroczystość", min: 0, max: 1, step: 0.05 }),
    P.num("LightEmission", 1, "Wygląd", { label: "Świecenie", min: 0, max: 1, step: 0.05 }),
    P.int("Segments", 10, "Wygląd", { label: "Odcinki (falowanie)", min: 1, max: 100 }),
    P.num("CurveSize0", 0, "Kształt", { label: "Wygięcie początku", min: -50, max: 50 }),
    P.num("CurveSize1", 0, "Kształt", { label: "Wygięcie końca", min: -50, max: 50 }),
    P.asset("Texture", "", "Wygląd", { label: "Obraz" }),
  ],
});
registerClass({
  name: "Trail",
  extends: "Instance",
  label: "Smuga",
  icon: "particles",
  category: "Efekty",
  leaf: true,
  allowedParents: ON_PART,
  description: "Smuga za poruszającym się klockiem (zapisana w grze; rysowanie w Apex dojdzie osobno)",
  props: [
    P.ref("Attachment0", "", "Dane", { label: "Góra smugi (Attachment)" }),
    P.ref("Attachment1", "", "Dane", { label: "Dół smugi (Attachment)" }),
    P.color("Color", "#ffffff", "Wygląd", { label: "Kolor" }),
    P.num("Lifetime", 1, "Wygląd", { label: "Czas życia (s)", min: 0.1, max: 10, step: 0.1 }),
    P.num("Transparency", 0, "Wygląd", { label: "Przezroczystość", min: 0, max: 1, step: 0.05 }),
    P.num("LightEmission", 0, "Wygląd", { label: "Świecenie", min: 0, max: 1, step: 0.05 }),
    P.num("MinLength", 0.1, "Kształt", { label: "Najmniejszy odcinek", min: 0.01, max: 10, step: 0.05 }),
  ],
});
const DECAL_FACES = FACES;
registerClass({
  name: "Decal",
  extends: "Instance",
  label: "Naklejka",
  icon: "texture",
  category: "Efekty",
  leaf: true,
  allowedParents: ON_PART,
  description: "Obraz przyklejony do jednej ściany klocka (zapisany w grze; rysowanie w Apex dojdzie osobno)",
  props: [
    P.asset("Texture", "", "Wygląd", { label: "Obraz" }),
    P.enum("Face", DECAL_FACES, "front", "Wygląd", { label: "Ściana" }),
    P.color("Color3", "#ffffff", "Wygląd", { label: "Odcień" }),
    P.num("Transparency", 0, "Wygląd", { label: "Przezroczystość", min: 0, max: 1, step: 0.05 }),
  ],
});
registerClass({
  name: "Texture",
  extends: "Decal",
  label: "Wzór powtarzany",
  icon: "texture",
  category: "Efekty",
  description: "Obraz powtarzany na ścianie klocka (kafelki)",
  props: [
    P.num("StudsPerTileU", 4, "Wygląd", { label: "Kafelek - szerokość", min: 0.1, max: 512 }),
    P.num("StudsPerTileV", 4, "Wygląd", { label: "Kafelek - wysokość", min: 0.1, max: 512 }),
  ],
});

registerClass({
  name: "ClickDetector",
  extends: "Instance",
  label: "Wykrywacz kliknięcia",
  icon: "click",
  category: "Zachowanie",
  leaf: true,
  allowedParents: ON_PART,
  props: [P.str("ActionText", "", "Dane", { label: "Podpowiedź" }), P.num("MaxActivationDistance", 12, "Dane", { label: "Zasięg", min: 2, max: 64 })],
});

registerClass({
  name: "VideoScreen",
  extends: "Instance",
  label: "Ekran filmowy",
  icon: "screen",
  category: "Efekty",
  leaf: true,
  allowedParents: ON_PART,
  props: [
    P.enum("Face", FACES, "front", "Dane", { label: "Ściana" }),
    P.num("Range", 60, "Dane", { label: "Zasięg dźwięku", min: 5, max: 500 }),
    P.num("Volume", 1, "Dane", { label: "Głośność", min: 0, max: 1, step: 0.05 }),
    P.str("Video", "", "Dane", { label: "Film (id z biblioteki)" }),
    P.bool("OnClick", false, "Dane", { label: "Włącza się kliknięciem" }),
  ],
});

// ----- połączenia (dawne Part.link) -----
// Drugi koniec: Part1 (id klocka) albo Attachment1 (punkt zaczepienia na drugim klocku). Punkt obrotu: Pivot (świat) albo Attachment0 (na rodzicu).
registerClass({
  name: "Constraint",
  extends: "Instance",
  label: "Połączenie",
  icon: "weld",
  category: "Fizyka",
  abstract: true,
  leaf: true,
  allowedParents: ON_PART,
  props: [
    P.ref("Part1", "", "Dane", { label: "Drugi klocek", description: "id (albo nazwa, jak w starych grach) drugiego klocka; pierwszy to rodzic połączenia" }),
    P.vec3("Pivot", [], "Dane", { label: "Punkt obrotu (świat)", optional: true, description: "[] = środek między klockami" }),
    P.ref("Attachment0", "", "Dane", { label: "Punkt zaczepienia 0", description: "Attachment na tym klocku: wyznacza punkt obrotu (i oś = jego oś Y)" }),
    P.ref("Attachment1", "", "Dane", { label: "Punkt zaczepienia 1", description: "Attachment na drugim klocku: zastępuje Part1" }),
  ],
});
registerClass({ name: "Weld", extends: "Constraint", label: "Spaw", icon: "weld", category: "Fizyka", description: "Skleja dwa klocki (jeden z nich musi być niezakotwiczony)" });
registerClass({ name: "WeldConstraint", extends: "Weld", label: "Spaw (WeldConstraint)", icon: "weld", category: "Fizyka", description: "Jak Weld: trzyma klocki w obecnym położeniu względem siebie" });
const ANGLE_LIMITS = (): import("../schema.ts").PropDef[] => [
  P.bool("LimitsEnabled", false, "Granice", { label: "Granice kąta" }),
  P.num("LowerAngle", -90, "Granice", { label: "Najmniejszy kąt (°)", min: -360, max: 360, showIf: { prop: "LimitsEnabled", equals: true } }),
  P.num("UpperAngle", 90, "Granice", { label: "Największy kąt (°)", min: -360, max: 360, showIf: { prop: "LimitsEnabled", equals: true } }),
];
registerClass({
  name: "HingeConstraint",
  extends: "Constraint",
  label: "Zawias",
  icon: "hinge",
  category: "Fizyka",
  description: "Drzwi, klapa, koło: obrót wokół jednej osi. Z silnikiem (MotorSpeed) kręci się sam",
  props: [
    P.vec3("Axis", [], "Dane", { label: "Oś (świat)", optional: true, description: "[] = pionowa" }),
    P.num("MotorSpeed", 0, "Dane", { label: "Silnik (°/s, 0 = swobodny)", min: -3600, max: 3600 }),
    ...ANGLE_LIMITS(),
  ],
});
registerClass({
  name: "MotorConstraint",
  extends: "Constraint",
  label: "Silnik",
  icon: "hinge",
  category: "Fizyka",
  description: "Kręci klocek z zadaną prędkością (koło pojazdu, wiatrak, taśma)",
  props: [
    P.vec3("Axis", [], "Dane", { label: "Oś (świat)", optional: true, description: "[] = pionowa" }),
    P.num("MotorSpeed", 90, "Dane", { label: "Prędkość (°/s)", min: -3600, max: 3600 }),
    ...ANGLE_LIMITS(),
  ],
});
registerClass({
  name: "ServoConstraint",
  extends: "Constraint",
  label: "Serwo",
  icon: "hinge",
  category: "Fizyka",
  description: "Ustawia klocek na zadany kąt i trzyma go tam (ramię dźwigu, drzwi sterowane skryptem)",
  props: [
    P.vec3("Axis", [], "Dane", { label: "Oś (świat)", optional: true, description: "[] = pionowa" }),
    P.num("TargetAngle", 0, "Dane", { label: "Kąt docelowy (°)", min: -360, max: 360 }),
    P.num("Stiffness", 200, "Dane", { label: "Siła", min: 0, max: 100000 }),
    P.num("Damping", 20, "Dane", { label: "Tłumienie", min: 0, max: 10000 }),
    ...ANGLE_LIMITS(),
  ],
});
registerClass({
  name: "PrismaticConstraint",
  extends: "Constraint",
  label: "Prowadnica",
  icon: "spring",
  category: "Fizyka",
  description: "Klocek jeździ tylko wzdłuż osi: winda, szuflada, tłok",
  props: [
    P.vec3("Axis", [], "Dane", { label: "Oś (świat)", optional: true, description: "[] = pionowa" }),
    P.bool("LimitsEnabled", false, "Granice", { label: "Granice ruchu" }),
    P.num("LowerLimit", -5, "Granice", { label: "Najmniej (od położenia startowego)", min: -5000, max: 5000, showIf: { prop: "LimitsEnabled", equals: true } }),
    P.num("UpperLimit", 5, "Granice", { label: "Najwięcej", min: -5000, max: 5000, showIf: { prop: "LimitsEnabled", equals: true } }),
  ],
});
registerClass({ name: "BallSocketConstraint", extends: "Constraint", label: "Przegub", icon: "hinge", category: "Fizyka", description: "Obrót we wszystkie strony wokół punktu (ramię, wahadło)" });
registerClass({ name: "RopeConstraint", extends: "Constraint", label: "Lina", icon: "rope", category: "Fizyka", description: "Trzyma klocki w odległości nie większej niż długość", props: [P.num("Length", 0, "Dane", { label: "Największa długość (0 = auto)", min: 0, max: 500 })] });
registerClass({ name: "RodConstraint", extends: "Constraint", label: "Drążek", icon: "rope", category: "Fizyka", description: "Sztywny drążek: stała odległość w obie strony", props: [P.num("Length", 0, "Dane", { label: "Długość (0 = jak teraz)", min: 0, max: 500 })] });
registerClass({
  name: "SpringConstraint",
  extends: "Constraint",
  label: "Sprężyna",
  icon: "spring",
  category: "Fizyka",
  props: [
    P.num("Length", 0, "Dane", { label: "Długość spoczynkowa (0 = auto)", min: 0, max: 500 }),
    P.num("Stiffness", 0, "Dane", { label: "Sztywność (0 = auto)", min: 0, max: 100000 }),
    P.num("Damping", 0, "Dane", { label: "Tłumienie (0 = auto)", min: 0, max: 10000 }),
  ],
});

// ----- checkpoint i teleport jako obiekty (same pola; zachowanie w grze dopisuje skrypt - stary format ich nie zna) -----
registerClass({
  name: "Checkpoint",
  extends: "Part",
  label: "Punkt kontrolny",
  icon: "spawn",
  category: "Obiekty",
  description: "Miejsce odrodzenia po dotknięciu (obby). Kolejność: pole Order",
  props: [P.int("Order", 1, "Zachowanie", { label: "Numer (kolejność)", min: 0, max: 9999 })],
});
registerClass({
  name: "Teleporter",
  extends: "Part",
  label: "Teleport",
  icon: "spawn",
  category: "Obiekty",
  description: "Po dotknięciu przenosi gracza do klocka docelowego albo do innego miejsca (Place)",
  props: [
    P.ref("Destination", "", "Zachowanie", { label: "Cel (klocek)" }),
    P.ref("DestinationPlace", "", "Zachowanie", { label: "Cel (Place)", description: "Place z usługi Places; puste = ta sama mapa" }),
  ],
});
