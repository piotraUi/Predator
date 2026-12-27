// Obiekty-dane: narzędzia, postacie, animacje, odznaki, produkty, siatki i obrazy. Właściciel po fundamencie: pakiet 6.
// Narzędzia, postacie i animacje trzymają pełną definicję w `Def` (JSON w formacie ToolDef / CharacterDef / AnimDef
// bez pól id, name i - dla narzędzia - starter). Pakiet 6 zamienia je na osobne pola; stary `Def` nadal się wczyta.
import { registerClass } from "../schema.ts";
import { P } from "./helpers.ts";

const STORAGE = ["StarterPack", "ServerStorage", "ReplicatedStorage", "Workspace", "Folder"];

// UWAGA: bez importów z toolAnim.ts / tools.ts / rig.ts (kołowa zależność przez world.ts); listy poniżej pilnuje world.test.ts.
export const TOOL_MODEL_IDS: string[] = ["sword", "axe", "hammer", "pistol", "rifle", "blaster", "wand", "medkit", "potion", "coffee", "phone"];
export const BODY_IDS: string[] = ["classic", "slim", "chibi", "robot", "animal", "monster"];
export const TOOL_ANIM_IDS_COPY: string[] = ["auto", "swing", "shoot", "use", "drink", "eat", "sushi", "noodles", "twirl", "fork", "burger", "slice", "pizza", "wrap", "drumstick", "fries", "popcorn", "lick", "bite", "straw", "none"];

registerClass({
  name: "Tool",
  extends: "Instance",
  label: "Narzędzie",
  icon: "tool",
  category: "Narzędzia",
  description: "Broń, apteczka, jedzenie... W StarterPack gracz ma je od startu; w ServerStorage czekają na podniesienie albo skrypt.",
  allowedParents: STORAGE,
  leaf: true,
  props: [
    P.enum("Type", ["melee", "ranged", "heal", "boost", "custom"], "custom", "Działanie", { label: "Rodzaj", description: "melee = wręcz, ranged = strzela, heal = leczy, boost = przyspiesza, custom = tylko dla skryptów" }),
    P.enum("Model", TOOL_MODEL_IDS, "sword", "Wygląd", { label: "Gotowy model", description: "Nieużywany, gdy narzędzie ma własne części (Parts)" }),
    P.color("Color", "#c9d1d9", "Wygląd", { label: "Kolor" }),
    P.str("Icon", "", "Wygląd", { label: "Ikona (emotka)", description: "Puste = ikona gotowego modelu" }),
    P.num("Damage", 10, "Działanie", { label: "Obrażenia", min: 0, max: 100, showIf: { prop: "Type", equals: "melee" } }),
    P.num("Range", 8, "Działanie", { label: "Zasięg", min: 1, max: 500 }),
    P.num("Cooldown", 1, "Działanie", { label: "Odnowienie (s)", min: 0.1, max: 30, step: 0.1 }),
    P.num("Heal", 0, "Działanie", { label: "Leczy", min: 0, max: 100, showIf: { prop: "Type", equals: "heal" } }),
    P.num("Boost", 0, "Działanie", { label: "Przyspieszenie (s)", min: 0, max: 30, showIf: { prop: "Type", equals: "boost" } }),
    P.int("Uses", 0, "Działanie", { label: "Ile razy (0 = bez limitu)", description: "Jedzenie, napój, apteczka znikają po tylu użyciach", min: 0, max: 100 }),
    P.enum("Anim", TOOL_ANIM_IDS_COPY, "auto", "Ruch", { label: "Ruch postaci", description: "auto = według rodzaju" }),
    P.ref("UseAnim", "", "Ruch", { label: "Własna animacja użycia", description: "AnimationClip z gry; zastępuje „Ruch postaci”" }),
    P.vec3("Tip", [], "Wygląd", { label: "Koniec lufy / ostrza", optional: true, description: "Skąd lecą strzały (układ „w dłoni”); [] = przód modelu" }),
    P.json("Parts", [], "Wygląd", { label: "Części własnego modelu", description: "Lista części jak klocki (ToolPart); gdy jest, zastępuje gotowy model" }),
    P.json("Def", {}, "Dane", { hidden: true, label: "Inne pola definicji (stary zapis)" }),
  ],
});

registerClass({
  name: "CharacterTemplate",
  extends: "Instance",
  label: "Postać",
  icon: "character",
  category: "Narzędzia",
  description: "Postać zrobiona albo zaimportowana w Studiu (NPC albo wygląd graczy)",
  allowedParents: ["ReplicatedStorage", "ServerStorage", "Folder"],
  leaf: true,
  props: [
    P.num("Scale", 1, "Ciało", { label: "Skala", min: 0.3, max: 3, step: 0.05 }),
    P.enum("Body", BODY_IDS, "classic", "Ciało", { label: "Typ ciała" }),
    P.color("HeadColor", "#f5cd30", "Kolory", { label: "Głowa" }),
    P.color("TorsoColor", "#0d69ac", "Kolory", { label: "Tułów" }),
    P.color("ArmsColor", "#f5cd30", "Kolory", { label: "Ręce" }),
    P.color("LegsColor", "#a4bd47", "Kolory", { label: "Nogi" }),
    P.str("Face", "smile", "Wygląd", { label: "Twarz (id)" }),
    P.str("Hair", "none", "Wygląd", { label: "Fryzura (id)" }),
    P.color("HairColor", "#4a2f1b", "Wygląd", { label: "Kolor włosów" }),
    P.str("Hat", "none", "Wygląd", { label: "Czapka (id)" }),
    P.str("Shirt", "none", "Wygląd", { label: "Koszulka (id)" }),
    P.str("Pants", "none", "Wygląd", { label: "Spodnie (id)" }),
    P.str("Back", "none", "Wygląd", { label: "Na plecach (id)" }),
    P.str("Neck", "none", "Wygląd", { label: "Na szyi (id)" }),
    P.str("FaceAccessory", "none", "Wygląd", { label: "Przy twarzy (id)" }),
    P.json("Accessories", [], "Wygląd", { label: "Dodatki z klocków", description: "Lista dodatków przypiętych do stawów (shared/types.ts: Accessory)" }),
    P.asset("ModelData", "", "Model 3D", { label: "Model .glb", description: "Zaimportowana postać 3D (data URL)", hidden: true }),
    P.num("ModelScale", 1, "Model 3D", { label: "Skala modelu", min: 0.001, max: 100 }),
    P.vec3("ModelOffset", [0, 0, 0], "Model 3D", { label: "Przesunięcie modelu", min: -20, max: 20, step: 0.05 }),
    P.num("ModelRotationY", 0, "Model 3D", { label: "Obrót modelu (°)", min: -360, max: 360 }),
    P.bool("HideBody", true, "Model 3D", { label: "Ukryj klockowe ciało" }),
    P.json("Def", {}, "Dane", { hidden: true, label: "Inne pola definicji (stary zapis)" }),
  ],
});

registerClass({
  name: "AnimationClip",
  extends: "Instance",
  label: "Animacja",
  icon: "animation",
  category: "Narzędzia",
  allowedParents: ["ReplicatedStorage", "ServerStorage", "Folder"],
  leaf: true,
  props: [
    P.num("Duration", 1, "Czas", { label: "Długość (s)", min: 0.1, max: 60, step: 0.1 }),
    P.bool("Loop", false, "Czas", { label: "W pętli" }),
    P.bool("Smooth", true, "Czas", { label: "Płynne przejścia" }),
    P.num("Speed", 1, "Czas", { label: "Szybkość (×)", min: 0.25, max: 4, step: 0.05 }),
    P.bool("Emote", false, "Gra", { label: "W menu emotek" }),
    P.int("Priority", 2, "Gra", { label: "Priorytet (0-3)", description: "Poniżej 2 animacja jest pod ruchem narzędzia, od 2 go nadpisuje", min: 0, max: 3 }),
    P.num("Weight", 1, "Gra", { label: "Siła nadpisania (0-1)", min: 0, max: 1, step: 0.05 }),
    P.num("Bite", -1, "Gra", { label: "Chwila gryza (s, −1 = w połowie)", min: -1, max: 60, step: 0.05 }),
    P.strings("Mask", [], "Gra", { label: "Ruszane stawy (puste = wszystkie z klatkami)" }),
    P.json("Keyframes", [], "Klatki", { label: "Klatki kluczowe", description: "Lista { t, pose } - edytuje ją panel Animacje" }),
    P.json("Def", {}, "Dane", { hidden: true, label: "Inne pola definicji (stary zapis)" }),
  ],
});

registerClass({
  name: "Badge",
  extends: "Instance",
  label: "Odznaka",
  icon: "badge",
  category: "Dane",
  allowedParents: ["BadgeService"],
  leaf: true,
  props: [
    P.str("Description", "", "Dane", { label: "Opis" }),
    P.str("Icon", "🏅", "Dane", { label: "Ikona (emotka)" }),
    P.enum("Trigger", ["join", "script"], "script", "Dane", { label: "Kiedy", description: "join = za wejście do gry, script = awardBadge(player, \"Nazwa\")" }),
    P.int("Reward", 0, "Dane", { label: "Nagroda (monety)", min: 0, max: 25 }),
  ],
});

registerClass({
  name: "Product",
  extends: "Instance",
  label: "Produkt",
  icon: "product",
  category: "Dane",
  allowedParents: ["MarketplaceService"],
  leaf: true,
  props: [
    P.str("Description", "", "Dane", { label: "Opis" }),
    P.str("Icon", "🛒", "Dane", { label: "Ikona (emotka)" }),
    P.int("Price", 1, "Dane", { label: "Cena (monety)", min: 1, max: 1000 }),
    P.enum("Kind", ["pass", "item"], "item", "Dane", { label: "Rodzaj", description: "pass = kupuje się raz, item = wiele razy" }),
  ],
});

registerClass({
  name: "MeshAsset",
  extends: "Instance",
  label: "Siatka",
  icon: "mesh",
  category: "Dane",
  allowedParents: ["ReplicatedStorage", "ServerStorage", "Folder"],
  leaf: true,
  description: "Własna siatka klocków (Part.MeshId = Key); dane jak PartMesh w shared/meshes.ts",
  props: [
    P.str("Key", "", "Dane", { label: "Klucz" }),
    P.asset("Positions", "", "Dane", { hidden: true }),
    P.asset("Triangles", "", "Dane", { hidden: true }),
    P.json("Colors", [], "Dane", { hidden: true }),
  ],
});

registerClass({
  name: "TextureAsset",
  extends: "Instance",
  label: "Obraz",
  icon: "texture",
  category: "Dane",
  allowedParents: ["ReplicatedStorage", "ServerStorage", "Folder"],
  leaf: true,
  description: "Własny obraz na klocki (Part.Texture = \"img:<Key>\")",
  props: [P.str("Key", "", "Dane", { label: "Klucz" }), P.asset("Data", "", "Dane", { hidden: true })],
});
