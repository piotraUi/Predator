// Klasy podstawowe: korzeń, usługi, kontenery i wartości. Właściciel: fundament (pakiet 1).
import { registerClass } from "../schema.ts";
import { P } from "./helpers.ts";

registerClass({
  name: "Instance",
  label: "Obiekt",
  icon: "folder",
  category: "Dane",
  abstract: true,
  props: [P.str("Name", "", "Dane", { label: "Nazwa", description: "Nazwa obiektu (skrypty szukają po niej)" })],
});

registerClass({
  name: "DataModel",
  extends: "Instance",
  label: "Gra",
  icon: "datamodel",
  category: "Usługi",
  service: false,
  insertable: false,
  abstract: true,
  allowedParents: [],
  props: [
    P.str("Genre", "", "Gra", { label: "Kategoria gry", description: "id kategorii z GENRES (np. obby, tycoon)" }),
    P.str("LegacyMusic", "", "Gra", { hidden: true }),
  ],
});

const svc = (name: string, label: string, icon: string, description: string, props: import("../schema.ts").PropDef[] = []) =>
  registerClass({ name, extends: "Instance", label, icon, category: "Usługi", service: true, description, props, allowedParents: ["DataModel"] });

// Kolejność rejestracji = kolejność usług w Eksploratorze.
svc("Workspace", "Workspace", "workspace", "Świat gry: klocki, modele, teren, dźwięki i skrypty w świecie", [
  // props dopisuje classes/world.ts (grawitacja, PvP, krew, przyroda)
]);
svc("Players", "Players", "players", "Tylko w trakcie gry: gracze i ich PlayerGui (nie zapisuje się)");
svc("Lighting", "Lighting", "lighting", "Światło, niebo, pora dnia, pogoda i mgła");
svc("ReplicatedStorage", "ReplicatedStorage", "storage", "Rzeczy widoczne dla serwera i graczy (modele, siatki, obrazy, postacie, animacje)");
svc("ServerScriptService", "ServerScriptService", "script", "Skrypty serwera");
svc("ServerStorage", "ServerStorage", "storage", "Rzeczy tylko dla serwera (modele do tworzenia w trakcie gry, narzędzia nie dawane na start)");
svc("StarterGui", "StarterGui", "gui", "GUI, które dostaje każdy gracz (ScreenGui i dalej elementy)");
svc("StarterPack", "StarterPack", "starter", "Narzędzia, które gracz ma od startu");
svc("StarterPlayer", "StarterPlayer", "starter", "Ustawienia gracza i skrypty gracza (LocalScript)", [
  P.ref("CharacterTemplate", "", "Gracz", { label: "Wygląd wszystkich graczy", description: "Postać (CharacterTemplate), w którą zmieniają się wszyscy gracze; brak = własny awatar" }),
]);
svc("SoundService", "SoundService", "sound", "Dźwięki i muzyka gry");
svc("Teams", "Teams", "team", "Drużyny (jeszcze bez wsparcia w grze - zarezerwowane)");
svc("Places", "Places", "place", "Dodatkowe miejsca (mapy) gry; główna mapa to Workspace", [
  P.ref("StartPlace", "", "Gra", { label: "Miejsce startowe", description: "Place, w którym gracz zaczyna (brak = Workspace)" }),
]);
svc("BadgeService", "BadgeService", "badge", "Odznaki do zdobycia w grze");
svc("MarketplaceService", "MarketplaceService", "product", "Sklep gry: przepustki i przedmioty");

registerClass({
  name: "Folder",
  extends: "Instance",
  label: "Folder",
  icon: "folder",
  category: "Obiekty",
  description: "Porządkuje obiekty; nie ma położenia",
});

registerClass({
  name: "Model",
  extends: "Instance",
  label: "Model",
  icon: "model",
  category: "Obiekty",
  description: "Grupa klocków poruszana razem (jak model w Robloxie)",
  allowedParents: ["Workspace", "Model", "Folder", "Place", "ReplicatedStorage", "ServerStorage"],
  props: [
    P.ref("PrimaryPart", "", "Dane", { label: "Główny klocek", description: "Klocek, względem którego liczy się położenie modelu" }),
    P.str("GroupId", "", "Dane", { hidden: true, description: "id grupy ze starego formatu (Part.group)" }),
  ],
});

registerClass({
  name: "Place",
  extends: "Folder",
  label: "Miejsce",
  icon: "place",
  category: "Obiekty",
  description: "Osobna mapa gry (gracz przechodzi przyciskiem GUI albo skryptem). Klocki i skrypty w środku należą do tego miejsca.",
  allowedParents: ["Places"],
  props: [
    P.color("SkyColor", "", "Niebo", { label: "Kolor nieba", optional: true }),
    P.str("Skybox", "", "Niebo", { label: "Niebo (skybox)" }),
    P.bool("GuiOnly", false, "Zachowanie", { label: "Tylko GUI", description: "Miejsce bez postaci gracza i sterowania (np. menu)" }),
  ],
});

for (const [name, label, type, def] of [
  ["NumberValue", "Wartość liczbowa", "num", 0],
  ["StringValue", "Wartość tekstowa", "str", ""],
  ["BoolValue", "Wartość prawda/fałsz", "bool", false],
  ["ObjectValue", "Wartość-odwołanie", "ref", ""],
] as const) {
  registerClass({ name, extends: "Instance", label, icon: "value", category: "Dane", leaf: true, props: [P[type]("Value", def, "Dane", { label: "Wartość" })] });
}

registerClass({
  name: "UnknownInstance",
  extends: "Instance",
  label: "Nieznany obiekt",
  icon: "unknown",
  category: "Dane",
  insertable: false,
  open: true,
  description: "Obiekt z nowszej wersji Studia - zachowany w zapisie bez zmian",
});
