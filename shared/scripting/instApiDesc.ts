// JEDEN opis API Lua nad drzewem obiektów (Studio 3D v2). Z niego korzysta:
//  - autouzupełnianie i podpowiedzi w edytorze skryptów (client/src/studio3/scripting/complete.ts),
//  - dokumentacja i wiedza asystenta AI (instApiMarkdown, INST_LUA_HELP),
//  - test zgodności z prawdziwym środowiskiem Lua (instRuntime.test.ts: każdy opisany element musi istnieć).
// Właściwości obiektów NIE są tu wypisywane - bierze się je ze schematu klas (shared/inst/schema.ts), więc pakiety 4 i 6 nic nie muszą dopisywać.
import { ancestry, classNames, classProps, hasClass } from "../inst/schema.ts";

export type ApiKind = "method" | "property" | "event" | "function" | "constant";

export interface ApiMember {
  name: string;
  kind: ApiKind;
  /** podpis, np. `FindFirstChild(name: string, recursive?: boolean): Instance?` */
  sig: string;
  /** opis po polsku */
  doc: string;
  /** nazwa typu wyniku (do podpowiedzi po kropce), np. "Instance" */
  returns?: string;
  /** wynik to lista elementów tego typu */
  list?: boolean;
}

export interface ApiType {
  name: string;
  extends?: string;
  doc: string;
  members: ApiMember[];
}

const mm = (name: string, sig: string, doc: string, returns?: string, list = false): ApiMember => ({ name, kind: "method", sig, doc, returns, list: list || undefined });
const ev = (name: string, sig: string, doc: string): ApiMember => ({ name, kind: "event", sig, doc, returns: "Signal" });
const pr = (name: string, sig: string, doc: string, returns?: string): ApiMember => ({ name, kind: "property", sig, doc, returns });
const fn = (name: string, sig: string, doc: string, returns?: string): ApiMember => ({ name, kind: "function", sig, doc, returns });
const ct = (name: string, sig: string, doc: string, returns?: string): ApiMember => ({ name, kind: "constant", sig, doc, returns });

export const API_TYPES: ApiType[] = [
  {
    name: "Instance",
    doc: "Każdy obiekt w grze. Właściwości zależą od klasy (patrz panel Właściwości); poniżej to, co mają wszystkie.",
    members: [
      pr("Name", "Name: string", "nazwa obiektu"),
      pr("ClassName", "ClassName: string", "nazwa klasy (tylko do odczytu)"),
      pr("Parent", "Parent: Instance?", "rodzic; ustawienie wstawia obiekt do gry, nil wyjmuje", "Instance"),
      mm("Destroy", "Destroy()", "usuwa obiekt z potomkami i odłącza jego zdarzenia"),
      mm("Clone", "Clone(): Instance", "kopia z potomkami (bez rodzica - ustaw Parent)", "Instance"),
      mm("ClearAllChildren", "ClearAllChildren()", "usuwa wszystkie dzieci"),
      mm("GetChildren", "GetChildren(): {Instance}", "dzieci w kolejności z Eksploratora", "Instance", true),
      mm("GetDescendants", "GetDescendants(): {Instance}", "wszyscy potomkowie", "Instance", true),
      mm("FindFirstChild", "FindFirstChild(name: string, recursive?: boolean): Instance?", "dziecko o tej nazwie albo nil", "Instance"),
      mm("FindFirstChildOfClass", "FindFirstChildOfClass(class: string): Instance?", "pierwsze dziecko dokładnie tej klasy", "Instance"),
      mm("FindFirstChildWhichIsA", "FindFirstChildWhichIsA(class: string, recursive?: boolean): Instance?", "pierwsze dziecko tej klasy lub dziedziczące po niej (np. BasePart)", "Instance"),
      mm("FindFirstAncestor", "FindFirstAncestor(name: string): Instance?", "pierwszy przodek o tej nazwie", "Instance"),
      mm("FindFirstAncestorOfClass", "FindFirstAncestorOfClass(class: string): Instance?", "pierwszy przodek tej klasy", "Instance"),
      mm("FindFirstAncestorWhichIsA", "FindFirstAncestorWhichIsA(class: string): Instance?", "pierwszy przodek tej klasy lub dziedziczący po niej", "Instance"),
      mm("WaitForChild", "WaitForChild(name: string, timeout?: number): Instance?", "czeka (maks. timeout s, domyślnie 5) aż dziecko się pojawi"),
      mm("GetChildrenOfClass", "GetChildrenOfClass(class: string): {Instance}", "dzieci dokładnie tej klasy", "Instance", true),
      mm("IsA", "IsA(class: string): boolean", "czy obiekt jest tej klasy albo dziedziczy po niej (Part:IsA(\"BasePart\") = true)"),
      mm("IsDescendantOf", "IsDescendantOf(ancestor: Instance): boolean", "czy leży gdzieś w środku tego obiektu"),
      mm("IsAncestorOf", "IsAncestorOf(descendant: Instance): boolean", "czy ten obiekt zawiera tamten"),
      mm("GetFullName", "GetFullName(): string", "ścieżka, np. Workspace.Dom.Drzwi"),
      mm("GetAttribute", "GetAttribute(name: string): any", "własna dana obiektu (liczba, tekst, true/false, tabela)"),
      mm("SetAttribute", "SetAttribute(name: string, value: any)", "ustawia własną daną (nil usuwa); wywołuje AttributeChanged"),
      mm("GetAttributes", "GetAttributes(): {[string]: any}", "wszystkie dane obiektu"),
      mm("GetAttributeChangedSignal", "GetAttributeChangedSignal(name: string): Signal", "zdarzenie zmiany jednej danej", "Signal"),
      mm("GetPropertyChangedSignal", "GetPropertyChangedSignal(property: string): Signal", "zdarzenie zmiany jednej właściwości", "Signal"),
      mm("AddTag", "AddTag(tag: string)", "dodaje znacznik (CollectionService)"),
      mm("RemoveTag", "RemoveTag(tag: string)", "zdejmuje znacznik"),
      mm("HasTag", "HasTag(tag: string): boolean", "czy ma znacznik"),
      mm("GetTags", "GetTags(): {string}", "lista znaczników", undefined, true),
      ev("Changed", "Changed(property: string)", "zmieniła się właściwość (w obiektach Value: nowa wartość)"),
      ev("ChildAdded", "ChildAdded(child: Instance)", "dodano dziecko"),
      ev("ChildRemoved", "ChildRemoved(child: Instance)", "dziecko wyjęto lub usunięto"),
      ev("DescendantAdded", "DescendantAdded(descendant: Instance)", "dodano potomka (na dowolnym poziomie)"),
      ev("DescendantRemoving", "DescendantRemoving(descendant: Instance)", "potomek jest usuwany"),
      ev("AncestryChanged", "AncestryChanged(child: Instance, parent: Instance?)", "obiekt (lub jego przodek) zmienił rodzica"),
      ev("Destroying", "Destroying()", "obiekt zaraz zniknie"),
      ev("AttributeChanged", "AttributeChanged(name: string)", "zmieniła się któraś dana"),
    ],
  },
  {
    name: "BasePart",
    extends: "Instance",
    doc: "Klocek. Pozycja, rozmiar, kolor itd. to zwykłe właściwości (part.Position = Vector3.new(0, 5, 0)).",
    members: [
      pr("CFrame", "CFrame: CFrame", "pozycja i obrót razem", "CFrame"),
      pr("Position", "Position: Vector3", "środek klocka", "Vector3"),
      pr("Size", "Size: Vector3", "rozmiar", "Vector3"),
      pr("Orientation", "Orientation: Vector3", "obrót w stopniach (X, Y, Z)", "Vector3"),
      pr("Velocity", "Velocity: Vector3", "prędkość klocka z fizyką (Anchored = false)", "Vector3"),
      pr("AssemblyLinearVelocity", "AssemblyLinearVelocity: Vector3", "to samo co Velocity", "Vector3"),
      pr("BrickColor", "BrickColor: BrickColor", "kolor według nazwy (zapis ustawia Color)"),
      ev("Touched", "Touched(hit)", "ktoś dotknął klocka (hit: gracz; hit.Parent to postać)"),
      ev("TouchEnded", "TouchEnded(hit)", "ktoś przestał dotykać"),
      mm("GetTouchingParts", "GetTouchingParts(): {BasePart}", "klocki zachodzące na ten", "BasePart", true),
      mm("GetPivot", "GetPivot(): CFrame", "CFrame klocka", "CFrame"),
      mm("PivotTo", "PivotTo(cf: CFrame)", "przenosi klocek"),
      mm("MoveTo", "MoveTo(position: Vector3)", "przenosi klocek w to miejsce"),
      mm("ApplyImpulse", "ApplyImpulse(impulse: Vector3)", "popycha klocek z fizyką"),
      mm("GetMass", "GetMass(): number", "masa klocka z fizyką"),
      mm("SetNetworkOwner", "SetNetworkOwner(player?)", "nic nie robi (serwer liczy fizykę)"),
    ],
  },
  {
    name: "Model",
    extends: "Instance",
    doc: "Grupa obiektów. Przesuwanie modelu przesuwa wszystkie klocki w środku.",
    members: [
      mm("GetPivot", "GetPivot(): CFrame", "środek modelu", "CFrame"),
      mm("PivotTo", "PivotTo(cf: CFrame)", "przesuwa cały model (tylko położenie, bez obrotu)"),
      mm("MoveTo", "MoveTo(position: Vector3)", "przesuwa model środkiem w to miejsce"),
      mm("GetBoundingBox", "GetBoundingBox(): CFrame, Vector3", "środek i rozmiar pudełka obejmującego model"),
      mm("GetExtentsSize", "GetExtentsSize(): Vector3", "rozmiar pudełka obejmującego model", "Vector3"),
    ],
  },
  {
    name: "DataModel",
    extends: "Instance",
    doc: "game - cała gra; usługi są jej dziećmi.",
    members: [
      mm("GetService", "GetService(name: string): Instance", "usługa: Workspace, Players, Lighting, ReplicatedStorage, ServerStorage, ServerScriptService, TweenService, RunService, CollectionService, PathfindingService, Debris, Teams..."),
      mm("FindService", "FindService(name: string): Instance?", "jak GetService, ale nil gdy nie ma"),
      pr("Workspace", "Workspace: Workspace", "świat gry", "Workspace"),
      pr("Players", "Players: Players", "gracze", "Players"),
      pr("Lighting", "Lighting: Lighting", "światło i niebo", "Lighting"),
      pr("ReplicatedStorage", "ReplicatedStorage: ReplicatedStorage", "wspólny magazyn", "ReplicatedStorage"),
      pr("ServerStorage", "ServerStorage: ServerStorage", "magazyn serwera", "ServerStorage"),
      pr("ServerScriptService", "ServerScriptService: ServerScriptService", "skrypty serwera", "ServerScriptService"),
      pr("Teams", "Teams: Teams", "drużyny", "Teams"),
    ],
  },
  {
    name: "Workspace",
    extends: "Instance",
    doc: "Świat gry: klocki, modele, teren. Pytania o świat (promienie, obszary).",
    members: [
      mm("Raycast", "Raycast(origin: Vector3, direction: Vector3, params?: RaycastParams): RaycastResult?", "promień z punktu o długości kierunku; zwraca pierwsze trafienie albo nil", "RaycastResult"),
      mm("GetPartBoundsInBox", "GetPartBoundsInBox(cframe: CFrame, size: Vector3, params?: RaycastParams): {BasePart}", "klocki zachodzące na prostopadłościan", "BasePart", true),
      mm("GetPartBoundsInRadius", "GetPartBoundsInRadius(position: Vector3, radius: number, params?: RaycastParams): {BasePart}", "klocki w kuli", "BasePart", true),
      mm("GetPartsInPart", "GetPartsInPart(part: BasePart, params?: RaycastParams): {BasePart}", "klocki zachodzące na dany klocek", "BasePart", true),
      mm("FindPartOnRay", "FindPartOnRay(origin: Vector3, direction: Vector3): BasePart?, Vector3?", "stary zapis promienia (klocek i punkt trafienia)"),
    ],
  },
  {
    name: "RaycastResult",
    doc: "Wynik workspace:Raycast.",
    members: [
      pr("Instance", "Instance: BasePart", "trafiony klocek (albo gracz)", "BasePart"),
      pr("Position", "Position: Vector3", "punkt trafienia", "Vector3"),
      pr("Normal", "Normal: Vector3", "kierunek prostopadły do powierzchni", "Vector3"),
      pr("Distance", "Distance: number", "odległość od początku promienia"),
      pr("Material", "Material: Enum", "materiał (zawsze Plastic - Predator nie rozróżnia)"),
    ],
  },
  {
    name: "RaycastParams",
    doc: "Filtr promienia i zapytań o obszar: RaycastParams.new().",
    members: [
      pr("FilterDescendantsInstances", "FilterDescendantsInstances: {Instance}", "obiekty (z potomkami), których dotyczy filtr"),
      pr("FilterType", "FilterType: Enum.RaycastFilterType", "Exclude (pomiń je) albo Include (tylko one)"),
      pr("IgnoreWater", "IgnoreWater: boolean", "pomijaj wodę"),
      pr("RespectCanCollide", "RespectCanCollide: boolean", "pomijaj klocki z CanCollide = false"),
    ],
  },
  {
    name: "Signal",
    doc: "Zdarzenie: obiekt.Zdarzenie:Connect(function(...) end).",
    members: [
      mm("Connect", "Connect(fn: function): Connection", "podłącza funkcję; zwraca połączenie", "Connection"),
      mm("Once", "Once(fn: function): Connection", "jak Connect, ale tylko raz", "Connection"),
      mm("Wait", "Wait(): ...", "czeka na zdarzenie i zwraca jego wartości"),
    ],
  },
  {
    name: "Connection",
    doc: "Połączenie ze zdarzeniem.",
    members: [mm("Disconnect", "Disconnect()", "odłącza funkcję"), pr("Connected", "Connected: boolean", "czy nadal podłączone")],
  },
  {
    name: "ClickDetector",
    extends: "Instance",
    doc: "Kliknięcie klocka (lub klawisz E obok).",
    members: [ev("MouseClick", "MouseClick(player)", "gracz kliknął klocek"), ev("Activated", "Activated(player)", "to samo co MouseClick")],
  },
  {
    name: "ProximityPrompt",
    extends: "Instance",
    doc: "Napis „Naciśnij E” przy klocku.",
    members: [ev("Triggered", "Triggered(player)", "gracz nacisnął E przy klocku"), ev("MouseClick", "MouseClick(player)", "to samo co Triggered")],
  },
  {
    name: "RemoteEvent",
    extends: "Instance",
    doc: "Zdarzenie serwer <-> gracz (maks. 6 argumentów; liczby, teksty, true/false i tabele).",
    members: [
      mm("FireServer", "FireServer(...)", "gracz -> serwer (w skrypcie gracza)"),
      mm("FireClient", "FireClient(player, ...)", "serwer -> jeden gracz"),
      mm("FireAllClients", "FireAllClients(...)", "serwer -> wszyscy gracze"),
      ev("OnServerEvent", "OnServerEvent(player, ...)", "serwer odebrał zdarzenie od gracza (limit 60 na sekundę od jednego gracza)"),
      ev("OnClientEvent", "OnClientEvent(...)", "gracz odebrał zdarzenie z serwera"),
    ],
  },
  {
    name: "RemoteFunction",
    extends: "Instance",
    doc: "Pytanie z odpowiedzią serwer <-> gracz (czeka maks. 10 s).",
    members: [
      mm("InvokeServer", "InvokeServer(...): any", "gracz pyta serwer i czeka na odpowiedź"),
      mm("InvokeClient", "InvokeClient(player, ...): any", "serwer pyta gracza i czeka na odpowiedź"),
      pr("OnServerInvoke", "OnServerInvoke: function(player, ...)", "funkcja serwera odpowiadająca na InvokeServer"),
      pr("OnClientInvoke", "OnClientInvoke: function(...)", "funkcja gracza odpowiadająca na InvokeClient"),
    ],
  },
  {
    name: "BindableEvent",
    extends: "Instance",
    doc: "Zdarzenie między skryptami po tej samej stronie.",
    members: [mm("Fire", "Fire(...)", "wywołuje zdarzenie"), ev("Event", "Event(...)", "podłącz: obiekt.Event:Connect(function(...) end)")],
  },
  {
    name: "BindableFunction",
    extends: "Instance",
    doc: "Wywołanie funkcji z innego skryptu po tej samej stronie.",
    members: [mm("Invoke", "Invoke(...): any", "wywołuje OnInvoke"), pr("OnInvoke", "OnInvoke: function(...)", "funkcja odpowiadająca na Invoke")],
  },
  {
    name: "Team",
    extends: "Instance",
    doc: "Drużyna (obiekt w Teams).",
    members: [
      mm("GetPlayers", "GetPlayers(): {Player}", "gracze tej drużyny", undefined, true),
      ev("PlayerAdded", "PlayerAdded(player)", "gracz dołączył do drużyny"),
      ev("PlayerRemoved", "PlayerRemoved(player)", "gracz opuścił drużynę"),
    ],
  },
  {
    name: "Teams",
    extends: "Instance",
    doc: "Usługa drużyn.",
    members: [
      mm("GetTeams", "GetTeams(): {Team}", "wszystkie drużyny", "Team", true),
      mm("GetTeamFromPlayer", "GetTeamFromPlayer(player): Team?", "drużyna gracza", "Team"),
      mm("SetTeam", "SetTeam(player, team: Team?)", "wstawia gracza do drużyny (nil = bez drużyny)"),
    ],
  },
  {
    name: "LuaSourceContainer",
    extends: "Instance",
    doc: "Skrypt (Script, LocalScript, ModuleScript). W skrypcie: script.Parent, script.Name, script.Enabled.",
    members: [],
  },
  {
    name: "Path",
    doc: "Wynik PathfindingService:CreatePath().",
    members: [
      mm("ComputeAsync", "ComputeAsync(start: Vector3, goal: Vector3)", "liczy drogę po klockach (omija ściany, wchodzi na schody)"),
      mm("GetWaypoints", "GetWaypoints(): {PathWaypoint}", "punkty drogi (każdy ma Position i Action)", undefined, true),
      pr("Status", "Status: Enum.PathStatus", "Success albo NoPath"),
    ],
  },
  {
    name: "Tween",
    doc: "Wynik TweenService:Create(obiekt, info, cele).",
    members: [
      mm("Play", "Play()", "zaczyna animację"),
      mm("Pause", "Pause()", "zatrzymuje w miejscu"),
      mm("Cancel", "Cancel()", "przerywa i zostawia obiekt tam, gdzie jest"),
      ev("Completed", "Completed(state: Enum.PlaybackState)", "animacja się skończyła"),
      pr("PlaybackState", "PlaybackState: Enum.PlaybackState", "Begin / Playing / Paused / Completed / Cancelled"),
    ],
  },
  {
    name: "TweenService",
    doc: "Płynne zmiany dowolnej właściwości: Position, Size, Color, Transparency, CFrame, Value...",
    members: [mm("Create", "Create(instance: Instance, info: TweenInfo, goals: {[string]: any}): Tween", "przygotowuje animację (uruchom :Play())", "Tween")],
  },
  {
    name: "CollectionService",
    doc: "Znaczniki obiektów (np. wszystkie „Moneta”).",
    members: [
      mm("AddTag", "AddTag(instance: Instance, tag: string)", "dodaje znacznik"),
      mm("RemoveTag", "RemoveTag(instance: Instance, tag: string)", "zdejmuje znacznik"),
      mm("HasTag", "HasTag(instance: Instance, tag: string): boolean", "czy ma znacznik"),
      mm("GetTags", "GetTags(instance: Instance): {string}", "znaczniki obiektu", undefined, true),
      mm("GetTagged", "GetTagged(tag: string): {Instance}", "wszystkie obiekty z tym znacznikiem", "Instance", true),
      mm("GetInstanceAddedSignal", "GetInstanceAddedSignal(tag: string): Signal", "obiekt dostał znacznik (też nowy obiekt)", "Signal"),
      mm("GetInstanceRemovedSignal", "GetInstanceRemovedSignal(tag: string): Signal", "obiekt stracił znacznik (lub został usunięty)", "Signal"),
    ],
  },
  {
    name: "PathfindingService",
    doc: "Szukanie drogi dla NPC.",
    members: [mm("CreatePath", "CreatePath(params?): Path", "nowa droga (ComputeAsync, GetWaypoints)", "Path")],
  },
  {
    name: "Debris",
    doc: "Automatyczne usuwanie.",
    members: [mm("AddItem", "AddItem(instance: Instance, seconds?: number)", "usunie obiekt po tylu sekundach (domyślnie 10)")],
  },
  {
    name: "RunService",
    doc: "Pętla gry i miejsce uruchomienia.",
    members: [
      ev("Heartbeat", "Heartbeat(dt: number)", "co klatkę"),
      ev("Stepped", "Stepped(time: number, dt: number)", "co klatkę (przed fizyką)"),
      mm("IsServer", "IsServer(): boolean", "czy to serwer"),
      mm("IsClient", "IsClient(): boolean", "czy to skrypt gracza"),
      mm("IsStudio", "IsStudio(): boolean", "czy gra w Studiu"),
    ],
  },
  {
    name: "Vector3",
    doc: "Punkt / kierunek w 3D. Vector3.new(x, y, z); działa + - * / i == .",
    members: [
      pr("X", "X: number", "x"),
      pr("Y", "Y: number", "y"),
      pr("Z", "Z: number", "z"),
      pr("Magnitude", "Magnitude: number", "długość", undefined),
      pr("Unit", "Unit: Vector3", "ten sam kierunek, długość 1", "Vector3"),
      mm("Dot", "Dot(other: Vector3): number", "iloczyn skalarny"),
      mm("Cross", "Cross(other: Vector3): Vector3", "iloczyn wektorowy", "Vector3"),
      mm("Lerp", "Lerp(goal: Vector3, alpha: number): Vector3", "punkt pośredni", "Vector3"),
    ],
  },
  {
    name: "CFrame",
    doc: "Położenie i obrót (obrót w poziomie + pochylenia).",
    members: [
      pr("Position", "Position: Vector3", "położenie", "Vector3"),
      pr("LookVector", "LookVector: Vector3", "dokąd patrzy", "Vector3"),
      pr("RightVector", "RightVector: Vector3", "w prawo", "Vector3"),
      pr("UpVector", "UpVector: Vector3", "w górę", "Vector3"),
      mm("Lerp", "Lerp(goal: CFrame, alpha: number): CFrame", "pośredni", "CFrame"),
    ],
  },
];

/** funkcje i obiekty globalne (poza obiektami drzewa) */
export const API_GLOBALS: ApiMember[] = [
  ct("game", "game: DataModel", "cała gra", "DataModel"),
  ct("workspace", "workspace: Workspace", "świat gry", "Workspace"),
  ct("script", "script: Script", "ten skrypt jako obiekt (script.Parent = obiekt, w którym leży)", "LuaSourceContainer"),
  fn("require", "require(module: ModuleScript | string): any", "wykonuje moduł raz i zwraca to, co kończy się return"),
  fn("wait", "wait(seconds?: number): number", "czeka (w tym skrypcie, nie blokuje gry)"),
  fn("print", "print(...)", "pisze w oknie Wyjście"),
  fn("warn", "warn(...)", "ostrzeżenie w oknie Wyjście"),
  fn("typeof", "typeof(value): string", "typ wartości, także Instance / Vector3"),
  fn("tick", "tick(): number", "czas w sekundach"),
  fn("time", "time(): number", "sekundy od startu gry"),
  fn("spawn", "spawn(fn: function, ...)", "uruchamia funkcję obok (można w niej czekać)"),
  fn("delay", "delay(seconds: number, fn: function, ...)", "uruchamia funkcję po czasie"),
  fn("every", "every(seconds: number, fn: function)", "powtarza funkcję co X sekund (cancel(uchwyt) kończy)"),
  fn("after", "after(seconds: number, fn: function)", "robi raz po X sekundach"),
  fn("cancel", "cancel(handle)", "kończy every / after"),
  ct("task", "task: task", "task.wait, task.spawn, task.delay, task.defer, task.cancel", "task"),
];

/** statyczne konstruktory i tabele (Instance.new, Vector3.new...) */
export const API_STATICS: ApiType[] = [
  {
    name: "Instance",
    doc: "Tworzenie obiektów.",
    members: [fn("new", "Instance.new(class: string, parent?: Instance): Instance", "nowy obiekt; potem ustaw Parent, żeby trafił do gry", "Instance")],
  },
  {
    name: "Vector3",
    doc: "Konstruktor wektora.",
    members: [fn("new", "Vector3.new(x?, y?, z?): Vector3", "nowy wektor", "Vector3"), ct("zero", "Vector3.zero", "(0, 0, 0)", "Vector3"), ct("one", "Vector3.one", "(1, 1, 1)", "Vector3"), ct("xAxis", "Vector3.xAxis", "(1, 0, 0)", "Vector3"), ct("yAxis", "Vector3.yAxis", "(0, 1, 0)", "Vector3"), ct("zAxis", "Vector3.zAxis", "(0, 0, 1)", "Vector3")],
  },
  {
    name: "CFrame",
    doc: "Konstruktory CFrame.",
    members: [
      fn("new", "CFrame.new(x, y, z) / CFrame.new(position: Vector3) / CFrame.new(from, lookAt)", "położenie (opcjonalnie patrzące w punkt)", "CFrame"),
      fn("Angles", "CFrame.Angles(rx, ry, rz): CFrame", "obrót w radianach", "CFrame"),
      fn("lookAt", "CFrame.lookAt(at: Vector3, target: Vector3): CFrame", "w tym miejscu, patrząc w punkt", "CFrame"),
      ct("identity", "CFrame.identity", "brak przesunięcia i obrotu", "CFrame"),
    ],
  },
  {
    name: "Color3",
    doc: "Kolory (w Predatorze kolor to tekst #rrggbb).",
    members: [fn("fromRGB", "Color3.fromRGB(r, g, b)", "kolor z liczb 0-255"), fn("new", "Color3.new(r, g, b)", "kolor z liczb 0-1"), fn("fromHex", "Color3.fromHex(hex)", "kolor z tekstu"), fn("fromHSV", "Color3.fromHSV(h, s, v)", "kolor z odcienia")],
  },
  {
    name: "TweenInfo",
    doc: "Opis animacji.",
    members: [fn("new", "TweenInfo.new(time, style?, direction?, repeatCount?, reverses?, delay?): TweenInfo", "czas, rodzaj (Enum.EasingStyle), kierunek, powtórzenia, odbicie, opóźnienie")],
  },
  {
    name: "RaycastParams",
    doc: "Filtr promienia.",
    members: [fn("new", "RaycastParams.new(): RaycastParams", "nowy filtr", "RaycastParams")],
  },
  {
    name: "UDim2",
    doc: "Pozycje i rozmiary GUI.",
    members: [fn("new", "UDim2.new(xScale, xOffset, yScale, yOffset)", "rozmiar / pozycja"), fn("fromScale", "UDim2.fromScale(x, y)", "w ułamkach"), fn("fromOffset", "UDim2.fromOffset(x, y)", "w pikselach")],
  },
];

export const ENUM_NAMES = ["Material", "EasingStyle", "EasingDirection", "PlaybackState", "PathStatus", "PathWaypointAction", "RaycastFilterType", "KeyCode", "UserInputType", "ActuatorType"];
export const EASING_STYLES = ["Linear", "Sine", "Quad", "Cubic", "Quart", "Quint", "Exponential", "Circular", "Back", "Bounce", "Elastic"];

// ---------- wyszukiwanie ----------

/** typy po kolei od klasy do bazowych: dla "Part" -> Part (schemat), BasePart, Instance */
export function apiChain(type: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (n: string) => {
    if (seen.has(n)) return;
    seen.add(n);
    out.push(n);
  };
  const walk = (n: string) => {
    add(n);
    const t = API_TYPES.find((x) => x.name === n);
    if (t?.extends) walk(t.extends);
  };
  if (hasClass(type)) for (const c of ancestry(type)) walk(c);
  else walk(type);
  walk("Instance");
  return out;
}

export interface ApiMemberRef extends ApiMember {
  /** w którym typie zdefiniowany */
  owner: string;
}

/** wszystkie elementy typu: metody i zdarzenia z opisu + właściwości ze schematu klas */
export function apiMembers(type: string): ApiMemberRef[] {
  const seen = new Set<string>();
  const out: ApiMemberRef[] = [];
  const push = (m: ApiMember, owner: string) => {
    if (seen.has(m.name)) return;
    seen.add(m.name);
    out.push({ ...m, owner });
  };
  for (const n of apiChain(type)) {
    for (const m of API_TYPES.find((t) => t.name === n)?.members ?? []) push(m, n);
    if (hasClass(n) && n === type) {
      /* własne właściwości klasy są dodane niżej po całym łańcuchu */
    }
  }
  if (hasClass(type)) {
    for (const p of classProps(type)) {
      if (p.hidden) continue;
      push({ name: p.name, kind: "property", sig: `${p.name}: ${luaTypeOfProp(p.type)}`, doc: p.description ?? p.label ?? "", returns: refTypeOfProp(p.type) }, "schema");
    }
  }
  return out;
}

export function luaTypeOfProp(t: string): string {
  switch (t) {
    case "bool": return "boolean";
    case "int":
    case "number": return "number";
    case "string":
    case "text":
    case "asset":
    case "enum": return "string";
    case "color": return "Color3";
    case "vec2": return "Vector2";
    case "vec3": return "Vector3";
    case "udim": return "UDim";
    case "udim2": return "UDim2";
    case "ref": return "Instance?";
    case "strings": return "{string}";
    default: return "any";
  }
}
function refTypeOfProp(t: string): string | undefined {
  if (t === "vec3") return "Vector3";
  if (t === "ref") return "Instance";
  return undefined;
}

export function apiType(name: string): ApiType | undefined {
  return API_TYPES.find((t) => t.name === name);
}

/** klasy, które da się utworzyć przez Instance.new (do podpowiedzi) */
export function creatableClasses(): string[] {
  return classNames().filter((c) => {
    try {
      return !!c && hasClass(c);
    } catch {
      return false;
    }
  });
}

/** zapis w formacie luaHelp.ts: [przykład, opis] - do dołączenia do LUA_HELP (asystent AI, pomoc w edytorze) */
export const INST_LUA_HELP: [string, string][] = [
  ['local drzwi = workspace:FindFirstChild("Drzwi")  drzwi.Position = Vector3.new(0, 5, 0)', "obiekty drzewa jak w Robloxie: workspace.Dom.Drzwi, :GetChildren(), :FindFirstChild(nazwa, true), .Parent, :Clone(), :Destroy()"],
  ["obiekt.Changed:Connect(function(property) end)  obiekt.ChildAdded:Connect(function(child) end)", "zdarzenia obiektów: Changed, ChildAdded, ChildRemoved, DescendantAdded, DescendantRemoving, AncestryChanged, Destroying, AttributeChanged"],
  ["obiekt:SetAttribute(\"zycie\", 3)  obiekt:GetAttribute(\"zycie\")", "własne dane obiektu; zdarzenie obiekt:GetAttributeChangedSignal(\"zycie\")"],
  ["klocek.Touched:Connect(function(hit) end)", "dotknięcie klocka (hit = gracz); TouchEnded - gdy przestał"],
  ["local wynik = workspace:Raycast(origin, direction)  if wynik then print(wynik.Instance.Name, wynik.Position) end", "promień: Instance, Position, Normal, Distance; filtr RaycastParams.new() (FilterDescendantsInstances, FilterType)"],
  ["workspace:GetPartBoundsInBox(cframe, size)  workspace:GetPartBoundsInRadius(pos, r)  workspace:GetPartsInPart(klocek)", "klocki w obszarze (kula, pudełko, inny klocek)"],
  ["klocek.ClickDetector.MouseClick:Connect(function(player) end)", "kliknięcie klocka (ClickDetector jako obiekt); ProximityPrompt.Triggered - klawisz E przy klocku"],
  ["TweenService:Create(klocek, TweenInfo.new(2, Enum.EasingStyle.Quad), { Position = Vector3.new(0, 10, 0) }):Play()", "płynna zmiana dowolnej właściwości: Position, Size, Color, Transparency, CFrame, Value, Rotation..."],
  ["game:GetService(\"CollectionService\"):GetTagged(\"Moneta\")", "znaczniki: AddTag, RemoveTag, HasTag, GetTagged, GetInstanceAddedSignal"],
  ["local zdarzenie = game.ReplicatedStorage.Kup  zdarzenie:FireServer(5)  zdarzenie.OnServerEvent:Connect(function(player, ile) end)", "RemoteEvent: FireServer / FireClient / FireAllClients, OnServerEvent / OnClientEvent; RemoteFunction: InvokeServer / OnServerInvoke"],
  ["local droga = game:GetService(\"PathfindingService\"):CreatePath() droga:ComputeAsync(a, b) for _, p in ipairs(droga:GetWaypoints()) do end", "droga NPC po klockach (omija ściany)"],
  ["local m = require(game.ReplicatedStorage.Sklep)", "ModuleScript jako obiekt: require(obiekt) albo require(\"Nazwa\")"],
  ["game.Teams.Czerwoni  player.Team = game.Teams.Czerwoni  Teams:GetTeams()", "drużyny jako obiekty Team (TeamColor, AutoAssignable, GetPlayers, PlayerAdded)"],
];

/** opis API jako tekst (dokumentacja, wiedza asystenta) */
export function instApiMarkdown(): string {
  const lines: string[] = ["# API Lua nad drzewem obiektów (Studio 3D v2)", ""];
  const dump = (t: ApiType) => {
    lines.push(`## ${t.name}${t.extends ? " : " + t.extends : ""}`, t.doc, "");
    for (const m of t.members) lines.push(`- \`${m.sig}\` - ${m.doc}`);
    lines.push("");
  };
  API_TYPES.forEach(dump);
  lines.push("## Globalne", "");
  for (const m of API_GLOBALS) lines.push(`- \`${m.sig}\` - ${m.doc}`);
  lines.push("", "## Konstruktory", "");
  for (const t of API_STATICS) for (const m of t.members) lines.push(`- \`${m.sig}\` - ${m.doc}`);
  return lines.join("\n");
}
