// Skrypty jako obiekty + obiekty skryptowe (zdarzenia sieciowe, ProximityPrompt, drużyny). Właściciel po fundamencie: pakiet 5 (skrypty).
import { registerClass } from "../schema.ts";
import { P } from "./helpers.ts";

registerClass({
  name: "LuaSourceContainer",
  extends: "Instance",
  label: "Skrypt",
  icon: "script",
  category: "Skrypty",
  abstract: true,
  leaf: true,
  props: [
    P.text("Source", "", "Kod", { label: "Kod" }),
    P.bool("Enabled", true, "Zachowanie", { label: "Włączony" }),
    P.enum("Language", ["lua", "blocks"], "lua", "Kod", { label: "Rodzaj", description: "lua = kod Lua, blocks = bloczki Blockly (kod Lua generuje się z bloczków)" }),
    P.json("Blocks", {}, "Kod", { label: "Bloczki", hidden: true }),
    P.bool("AllPlaces", false, "Zachowanie", { label: "Działa we wszystkich miejscach", description: "Domyślnie skrypt działa w miejscu, w którym leży (Workspace = główne)" }),
  ],
});
registerClass({
  name: "Script",
  extends: "LuaSourceContainer",
  label: "Skrypt (serwer)",
  icon: "script",
  category: "Skrypty",
  description: "Działa na serwerze gry",
  props: [
    P.enum("RunContext", ["legacy", "server", "client"], "legacy", "Zachowanie", {
      label: "Gdzie działa",
      description: "legacy / server = na serwerze; client = w przeglądarce gracza (jak LocalScript, ale w dowolnym miejscu drzewa)",
    }),
  ],
});
registerClass({ name: "LocalScript", extends: "LuaSourceContainer", label: "Skrypt gracza", icon: "localscript", category: "Skrypty", description: "Działa w przeglądarce każdego gracza (efekty, klawisze); rozmawia z serwerem przez zdarzenia" });
registerClass({ name: "ModuleScript", extends: "LuaSourceContainer", label: "Moduł", icon: "modulescript", category: "Skrypty", description: "Kod do require(moduł): kończy się return" });

// ---------- zdarzenia między skryptami ----------
// Po nazwie, tak jak stare fireClient / onClientEvent, więc stare i nowe skrypty rozumieją się nawzajem.
const NET_PARENTS = ["ReplicatedStorage", "ServerStorage", "Workspace", "Folder", "Model", "Place"];
registerClass({
  name: "RemoteEvent",
  extends: "Instance",
  label: "Zdarzenie sieciowe",
  icon: "script",
  category: "Skrypty",
  description: "Serwer <-> gracz: remote:FireServer(...) / remote.OnServerEvent:Connect(function(player, ...)), remote:FireClient(player, ...) / remote.OnClientEvent. Łączy się po nazwie.",
  allowedParents: NET_PARENTS,
  leaf: true,
});
registerClass({
  name: "RemoteFunction",
  extends: "Instance",
  label: "Funkcja sieciowa",
  icon: "script",
  category: "Skrypty",
  description: "Serwer <-> gracz z odpowiedzią: remote:InvokeServer(...) czeka na wartość z remote.OnServerInvoke = function(player, ...) return ... end",
  allowedParents: NET_PARENTS,
  leaf: true,
});
registerClass({
  name: "BindableEvent",
  extends: "Instance",
  label: "Zdarzenie lokalne",
  icon: "script",
  category: "Skrypty",
  description: "Zdarzenie między skryptami po tej samej stronie: event:Fire(...) / event.Event:Connect(function(...) end)",
  allowedParents: ["*"],
  leaf: true,
});
registerClass({
  name: "BindableFunction",
  extends: "Instance",
  label: "Funkcja lokalna",
  icon: "script",
  category: "Skrypty",
  description: "Wywołanie funkcji z innego skryptu po tej samej stronie: f:Invoke(...) / f.OnInvoke = function(...) return ... end",
  allowedParents: ["*"],
  leaf: true,
});

// ---------- interakcje ----------
registerClass({
  name: "ProximityPrompt",
  extends: "Instance",
  label: "Podpowiedź (E)",
  icon: "click",
  category: "Zachowanie",
  description: "Napis „Naciśnij E” przy klocku. prompt.Triggered:Connect(function(player) end)",
  allowedParents: ["BasePart", "Model"],
  leaf: true,
  props: [
    P.str("ActionText", "Użyj", "Dane", { label: "Napis akcji" }),
    P.str("ObjectText", "", "Dane", { label: "Napis obiektu" }),
    P.num("MaxActivationDistance", 10, "Dane", { label: "Zasięg", min: 2, max: 64 }),
    P.num("HoldDuration", 0, "Dane", { label: "Czas przytrzymania (s)", min: 0, max: 10, description: "Ile sekund trzeba przytrzymać klawisz (0 = od razu); klient rysuje pasek, serwer pilnuje czasu" }),
    P.str("KeyboardKeyCode", "E", "Dane", { label: "Klawisz" }),
    P.bool("Enabled", true, "Zachowanie", { label: "Włączona" }),
    P.bool("RequiresLineOfSight", false, "Zachowanie", { label: "Wymaga widoczności" }),
  ],
});

// ---------- drużyny ----------
registerClass({
  name: "Team",
  extends: "Instance",
  label: "Drużyna",
  icon: "team",
  category: "Zachowanie",
  description: "Drużyna graczy: team:GetPlayers(), player.Team = team. Gracze bez drużyny trafiają do drużyny z AutoAssignable (najmniej liczna).",
  allowedParents: ["Teams"],
  leaf: true,
  props: [
    P.color("TeamColor", "#4b974b", "Dane", { label: "Kolor" }),
    P.bool("AutoAssignable", true, "Zachowanie", { label: "Przydzielaj automatycznie" }),
  ],
});
