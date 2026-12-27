// Świat: ustawienia Workspace i Lighting, teren, świat z bloków, dźwięki. Właściciel po fundamencie: pakiet 6.
import { extendClass, patchProp, registerClass } from "../schema.ts";
import { P } from "./helpers.ts";

extendClass("Workspace", [
  P.num("Gravity", 196.2, "Fizyka", { label: "Grawitacja", min: 10, max: 500 }),
  P.bool("Pvp", true, "Zachowanie", { label: "Gracze mogą się ranić" }),
  P.bool("Gore", false, "Wygląd", { label: "Krew" }),
  P.enum("GoreStyle", ["cartoon", "realistic"], "cartoon", "Wygląd", { label: "Styl krwi", showIf: { prop: "Gore", equals: true } }),
  P.bool("Grass", true, "Przyroda", { label: "Trawa na terenie" }),
  P.num("TreeDensity", 0, "Przyroda", { label: "Gęstość drzew", min: 0, max: 1, step: 0.05 }),
]);

extendClass("Lighting", [
  P.num("Brightness", 1, "Światło", { label: "Jasność", min: 0.02, max: 1.5, step: 0.01 }),
  P.num("FogEnd", 0, "Światło", { label: "Odległość mgły (0 = brak)", min: 0, max: 2000 }),
  P.bool("Flashlight", false, "Światło", { label: "Gracz ma latarkę" }),
  P.bool("FlashlightFlicker", false, "Światło", { label: "Latarka mruga", showIf: { prop: "Flashlight", equals: true } }),
  P.color("SkyColor", "#8ec8ff", "Niebo", { label: "Kolor nieba" }),
  P.str("Skybox", "", "Niebo", { label: "Niebo (skybox)", description: "id z shared/skybox.ts: day, night, sunset..." }),
  P.num("ClockTime", -1, "Pora dnia", { label: "Godzina (−1 = niebo bez zegara)", min: -1, max: 24, step: 0.25 }),
  P.num("DayLength", 0, "Pora dnia", { label: "Długość doby w s (0 = czas stoi)", min: 0, max: 7200 }),
  P.enum("Weather", ["clear", "rain", "snow", "storm"], "clear", "Pora dnia", { label: "Pogoda" }),
  P.num("Wind", 0.15, "Pora dnia", { label: "Wiatr", min: 0, max: 1, step: 0.05 }),
]);

// Dodatki Lighting: zapisane w grze razem z drzewem; rysowanie w Apex dojdzie osobno (stary format gry ich nie zna).
extendClass("Lighting", [
  P.color("Ambient", "#707070", "Światło", { label: "Światło otoczenia" }),
  P.color("OutdoorAmbient", "#808080", "Światło", { label: "Światło otoczenia (na zewnątrz)" }),
  P.num("ExposureCompensation", 0, "Światło", { label: "Ekspozycja", min: -3, max: 3, step: 0.1 }),
  P.color("FogColor", "#c0c0c0", "Światło", { label: "Kolor mgły" }),
  P.num("FogStart", 0, "Światło", { label: "Początek mgły", min: 0, max: 2000 }),
  P.num("SunSize", 1, "Niebo", { label: "Rozmiar słońca (×)", min: 0, max: 5, step: 0.1 }),
]);
patchProp("Lighting", "ClockTime", { description: "Godzina doby 0-24 (6 = świt, 12 = południe, 18 = zachód); -1 = niebo bez zegara" });

const LIGHTING_ONLY = ["Lighting"];
const lightingEffect = (name: string, label: string, description: string, props: import("../schema.ts").PropDef[]) =>
  registerClass({ name, extends: "Instance", label, icon: "lighting", category: "Efekty", description, leaf: true, allowedParents: LIGHTING_ONLY, props: [P.bool("Enabled", true, "Dane", { label: "Włączony" }), ...props] });
lightingEffect("Sky", "Niebo", "Własne niebo (skybox z biblioteki) i kolor", [
  P.str("Skybox", "", "Dane", { label: "Niebo (skybox)", description: "id z shared/skybox.ts: day, night, sunset..." }),
  P.color("Color", "#8ec8ff", "Dane", { label: "Kolor nieba" }),
  P.int("StarCount", 3000, "Dane", { label: "Gwiazdy", min: 0, max: 5000 }),
]);
lightingEffect("Atmosphere", "Atmosfera", "Mgła powietrzna i zamglenie horyzontu", [
  P.num("Density", 0.3, "Dane", { label: "Gęstość", min: 0, max: 1, step: 0.01 }),
  P.num("Offset", 0, "Dane", { label: "Przesunięcie horyzontu", min: 0, max: 1, step: 0.01 }),
  P.color("Color", "#c7d4e8", "Dane", { label: "Kolor" }),
  P.color("Decay", "#6a7a99", "Dane", { label: "Kolor w oddali" }),
  P.num("Haze", 0, "Dane", { label: "Zamglenie", min: 0, max: 10, step: 0.1 }),
]);
lightingEffect("BloomEffect", "Poświata (bloom)", "Rozświetla jasne miejsca", [
  P.num("Intensity", 0.6, "Dane", { label: "Siła", min: 0, max: 3, step: 0.05 }),
  P.num("Size", 24, "Dane", { label: "Rozmiar", min: 0, max: 100 }),
  P.num("Threshold", 0.9, "Dane", { label: "Próg jasności", min: 0, max: 4, step: 0.05 }),
]);
lightingEffect("ColorCorrectionEffect", "Korekcja kolorów", "Jasność, kontrast, nasycenie i odcień całego obrazu", [
  P.num("Brightness", 0, "Dane", { label: "Jasność", min: -1, max: 1, step: 0.02 }),
  P.num("Contrast", 0, "Dane", { label: "Kontrast", min: -1, max: 1, step: 0.02 }),
  P.num("Saturation", 0, "Dane", { label: "Nasycenie", min: -1, max: 1, step: 0.02 }),
  P.color("TintColor", "#ffffff", "Dane", { label: "Odcień" }),
]);
lightingEffect("SunRaysEffect", "Promienie słońca", "Smugi światła wokół słońca", [
  P.num("Intensity", 0.25, "Dane", { label: "Siła", min: 0, max: 1, step: 0.01 }),
  P.num("Spread", 1, "Dane", { label: "Rozrzut", min: 0, max: 1, step: 0.01 }),
]);
lightingEffect("DepthOfFieldEffect", "Głębia ostrości", "Rozmywa to, co jest daleko od środka ostrości", [
  P.num("FocusDistance", 20, "Dane", { label: "Odległość ostrości", min: 0, max: 500 }),
  P.num("InFocusRadius", 30, "Dane", { label: "Zasięg ostrości", min: 0, max: 500 }),
  P.num("FarIntensity", 0.5, "Dane", { label: "Rozmycie z daleka", min: 0, max: 1, step: 0.05 }),
]);

registerClass({
  name: "Terrain",
  extends: "Instance",
  label: "Teren",
  icon: "terrain",
  category: "Obiekty",
  leaf: true,
  allowedParents: ["Workspace"],
  description: "Teren malowany w Studiu (wzgórza, kolory, woda); dane jak w shared/terrain.ts",
  props: [
    P.int("N", 0, "Dane", { label: "Kratek w boku (0 = brak terenu)", readonly: false, min: 0, max: 256 }),
    P.num("Cell", 4, "Dane", { label: "Rozmiar kratki", min: 0.5, max: 64 }),
    P.num("X", 0, "Dane", { label: "Środek X" }),
    P.num("Z", 0, "Dane", { label: "Środek Z" }),
    P.asset("Heights", "", "Dane", { hidden: true }),
    P.asset("Materials", "", "Dane", { hidden: true }),
    P.asset("Water", "", "Dane", { hidden: true }),
  ],
});

registerClass({
  name: "BlockWorld",
  extends: "Instance",
  label: "Świat z bloków",
  icon: "terrain",
  category: "Obiekty",
  leaf: true,
  allowedParents: ["Workspace"],
  description: "Świat z bloków jak w Minecrafcie (shared/voxel.ts)",
  props: [
    P.int("Sx", 128, "Dane", { min: 8, max: 512 }), P.int("Sy", 48, "Dane", { min: 8, max: 256 }), P.int("Sz", 128, "Dane", { min: 8, max: 512 }),
    P.num("BlockSize", 5, "Dane", { min: 1, max: 20 }),
    P.int("Seed", 1, "Dane", { min: 0, max: 2147483647 }),
    P.enum("Gen", ["hills", "flat"], "hills", "Dane"),
    P.enum("Mode", ["survival", "creative"], "survival", "Dane"),
    P.num("DayLength", 0, "Dane", { min: 0, max: 7200 }),
    P.bool("Mobs", true, "Dane"), P.bool("Caves", true, "Dane"), P.bool("Trees", true, "Dane"),
    P.asset("Edits", "", "Dane", { hidden: true }),
  ],
});

registerClass({
  name: "Sound",
  extends: "Instance",
  label: "Dźwięk",
  icon: "sound",
  category: "Dźwięk",
  leaf: true,
  allowedParents: ["SoundService", "SoundGroup", "Workspace", "BasePart", "Model", "Folder", "Place", "ReplicatedStorage"],
  description: "Muzyka i efekty. W SoundService gra dla wszystkich; w klocku jest dźwiękiem przestrzennym (słychać z zasięgu) - przestrzenność w grze dojdzie osobno",
  props: [
    P.asset("SoundId", "", "Dane", { label: "Plik / adres" }),
    P.num("Volume", 0.8, "Dane", { label: "Głośność", min: 0, max: 1, step: 0.05 }),
    P.bool("Playing", false, "Dane", { label: "Gra od razu" }),
    P.bool("Looping", false, "Dane", { label: "W pętli" }),
    P.num("PlaybackSpeed", 1, "Dane", { label: "Szybkość", min: 0.25, max: 4, step: 0.05 }),
    P.str("Credit", "", "Dane", { label: "Autor / źródło" }),
  ],
});
extendClass("Sound", [
  P.ref("SoundGroup", "", "Dane", { label: "Grupa dźwięków (SoundGroup)", description: "Głośność grupy mnoży się z głośnością dźwięku" }),
  P.num("RollOffMinDistance", 10, "Przestrzeń", { label: "Pełna głośność do (odległość)", description: "Tylko dla dźwięku w klocku", min: 0, max: 1000 }),
  P.num("RollOffMaxDistance", 80, "Przestrzeń", { label: "Cichnie do zera przy (odległość)", min: 1, max: 5000 }),
  P.num("TimePosition", 0, "Dane", { label: "Start od (s)", min: 0, max: 100000 }),
]);

registerClass({
  name: "SoundGroup",
  extends: "Instance",
  label: "Grupa dźwięków",
  icon: "sound",
  category: "Dźwięk",
  allowedParents: ["SoundService"],
  description: "Wspólna głośność dla wielu dźwięków (muzyka, efekty, głosy)",
  props: [P.num("Volume", 1, "Dane", { label: "Głośność grupy", min: 0, max: 1, step: 0.05 })],
});
