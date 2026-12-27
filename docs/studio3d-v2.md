# Studio 3D v2 - projekt i umowy między pakietami

Nowe Studio 3D pisane od zera. Wszystko w grze jest **obiektem w jednym drzewie** (jak Instance w Robloxie):
klocki, modele, skrypty, GUI, światło, dźwięki, narzędzia, teren. Eksplorator pokazuje drzewo, panel Właściwości
edytuje obiekty, Toolbox wstawia gotowe modele, a widok 3D (silnik Apex) rysuje to samo drzewo.
Stare Studio (`client/src/studio/studio.ts` i pliki obok) **zostaje nietknięte** do czasu, aż nowe będzie gotowe.

Ten dokument jest umową dla sześciu pakietów pracujących równolegle. Interfejsy z rozdziałów 2-11 są **stałe**:
można je rozszerzać (nowe pola opcjonalne, nowe klasy, nowe zdarzenia), nie wolno zmieniać znaczenia istniejących.
Pełna lista klas z właściwościami: [docs/studio3d-v2-klasy.md](studio3d-v2-klasy.md) (generowana).

Kod fundamentu: `shared/inst/` (model, bez DOM, działa też na serwerze) i `client/src/studio3/` (powłoka Studia).

---

## 1. Zasady

1. **Jedno drzewo, jedno źródło prawdy.** Panele nie trzymają własnej kopii gry. Czytają `ctx.tree`, zmieniają ją
   wyłącznie metodami `InstanceTree` (`create`, `setProp`, `setParent`, `destroy`, `clone`, `setAttr`, operacje z `ops.ts`).
2. **Każda zmiana to `ChangeEvent`** (JSON). Te same zdarzenia obsługują cofanie, współpracę, zapis przyrostowy, asystenta AI i wtyczki.
3. **Panele nie wołają się nawzajem.** Rozmawiają przez szynę `ctx.bus` (zdarzenia) i usługi `ctx.service("...")` (rozdział 7 i 12).
4. **Stare gry działają.** `WorldData` (to, co czyta serwer i `play`) jest w pełni konwertowane na drzewo i z powrotem (rozdział 5).
5. **Teksty dla twórcy po polsku**, identyfikatory w kodzie po angielsku (jak w Robloxie: `Part`, `Position`, `Transparency`).
6. **Telefon i pad są pełnoprawne**: żaden panel nie może wymagać myszy ani klawiatury (rozdział 8).

---

## 2. Model obiektów (`shared/inst/`)

### 2.1 Instance i InstanceTree

```ts
class Instance {
  readonly id: string;            // stałe w drzewie; id klocka ze starej gry zostaje jego id
  readonly className: string;
  readonly parent: Instance | null; readonly children: readonly Instance[];
  get name(): string;             // = props.Name albo className
  get(name): JsonValue | undefined;   // wartość ustawiona albo domyślna ze schematu
  isSet(name): boolean;           // czy różna od domyślnej
  ownProps(): Record<string, JsonValue>;  // tylko ustawione (kopia)
  attributes: Record<string, JsonValue>;  // własne dane twórcy (jak SetAttribute)
  isA(cls); num(name, d?) str(name, d?) bool(name, d?) vec3(name);
}
class InstanceTree {
  root: Instance;                 // DataModel, id "game"; dzieci = usługi (id usługi = jej nazwa: "Workspace")
  service(name): Instance;
  get(id), has(id), size, descendants(inst?), ancestors(inst), isDescendantOf(a, b), indexOf(i),
  findFirstChild(i, name, recursive?), findFirstChildWhichIsA(i, cls, recursive?), findAll(pred, within?), ofClass(cls, within?),
  pathOf(i) -> "Workspace/Dom/Drzwi", findByPath(path);
  create(className, parent, { id?, props?, attrs?, index? }): Instance;   // rzuca InstError po polsku
  setProp(inst|id, name, value), trySetProp(...) -> string|null, setProps(inst, record, label?), resetProp(inst, name), setName, setAttr(inst, name, value|null);
  setParent(inst, parent, index?), destroy(inst), clone(inst, parent?, index?), paste(node, parent, index?);
  batch(label, fn), begin(label)/end(), on(listener), onBatch(listener), applyChange(ev, origin), warnings: string[];
}
```

* Instancja przechowuje **tylko właściwości różne od domyślnych** (`_props`); `get` dopełnia domyślnymi ze schematu.
* Wartość równa domyślnej = „brak własnej wartości” (zapis jest mały, a zmiana domyślnych w nowej wersji działa na stare gry).
* `Name` ma domyślną wartość = nazwa klasy.
* Atrybuty zaczynające się od `_` są techniczne (`_oid`, `_order`, `_world`, `_class`): panele ich **nie pokazują**.
* Błędy użytkowe to `InstError` z komunikatem po polsku - panel pokazuje go przy polu.
* Wejście/wyjście z drzewa zawsze przez JSON: nic w `Instance` nie trzyma funkcji ani obiektów DOM.

### 2.2 Typy wartości (`value.ts`)

| `PropType` | Zapis w JSON | Uwagi |
|---|---|---|
| `bool`, `int`, `number` | `true`, `5`, `0.5` | `min`/`max` przycinają, `int` zaokrągla |
| `string`, `text` | `"..."` | `text` = wiele linii |
| `color` | `"#rrggbb"` | `optional` dopuszcza `""` |
| `vec2`, `vec3` | `[x,y,z]` | `optional` dopuszcza `[]` (= automatycznie) |
| `udim`, `udim2` | `{Scale,Offset}`, `{X:{Scale,Offset},Y:{...}}` | taki sam zapis jak w `shared/guiTree.ts` |
| `enum` | `"plastic"` | `options` - te same żetony co w starym formacie (małe litery) |
| `ref` | id innego obiektu, `""` = brak | może wskazywać nieistniejący obiekt - sprawdzaj `tree.get(id)` |
| `asset` | adres https, data URL, klucz biblioteki | do 12 MB |
| `json` | dowolny JSON | na czas, gdy pakiet jeszcze nie rozpisał pól |
| `strings` | `["a","b"]` | |

### 2.3 Schemat klas (`schema.ts`)

```ts
registerClass({ name, extends?, label, icon?, category, description?, props?: PropDef[],
  allowedParents?, leaf?, abstract?, service?, insertable?, open?, aliases? });
PropDef { name, type, default, category, label?, description?, readonly?, hidden?, showIf?: {prop, equals}, aliases?, min?, max?, step?, options?, optional? }
```

* `extends` - dziedziczenie właściwości i zasad (`Part` -> `BasePart` -> `Instance`). `isA(klasa, przodek)`.
* `allowedParents` - klasy lub klasy bazowe, pod którymi wolno obiekt umieścić (`["*"]` = gdziekolwiek poza `DataModel`).
  `canParent(rodzic, dziecko)` stosuje `create`, `setParent`, `paste`. Liść (`leaf`) nie ma dzieci.
* `open: true` - klasa przyjmuje dowolne dodatkowe właściwości JSON (GUI do czasu opisania przez pakiet 4).
* `showIf` - wskazówka dla panelu Właściwości (pokazuj pole tylko, gdy inne ma daną wartość).
* **`aliases`** (klasy i właściwości) - dawne nazwy; zapisy ze starą nazwą wczytują się pod nową **bez podnoszenia wersji formatu**.
* Własność innych pakietów dodaje się **w swoim pliku klas**, bez dotykania cudzych: `extendClass("BasePart", [propDef...])`
  (nowa właściwość) i `patchProp("BasePart", "Material", { options: [...] })` (zmiana opisu istniejącej).
  Właściwości **nie wolno usuwać ani zmieniać jej typu** - dodaj nową i stary zapis obsłuż przez `aliases`.

### 2.4 Ikony (`ClassDef.icon`)

Identyfikatory (ikonę rysuje pakiet 3 w jednym miejscu - `client/src/studio3/panels/classIcons.ts`; brak ikony = ikona klasy bazowej):
`datamodel workspace players lighting storage script localscript modulescript folder model part spawn seat union light particles click screen
weld hinge rope spring sound tool terrain gui frame text button image scrolling surfacegui billboardgui starter team place badge product
character animation mesh texture value unknown`.

### 2.5 Klasy (skrót; pełna tabela w dodatku A)

| Kategoria | Klasy |
|---|---|
| Usługi | `Workspace`, `Players` (tylko w trakcie gry), `Lighting`, `ReplicatedStorage`, `ServerScriptService`, `ServerStorage`, `StarterGui`, `StarterPack`, `StarterPlayer`, `SoundService`, `Teams` (zarezerwowana), `Places`, `BadgeService`, `MarketplaceService` |
| Kontenery | `Folder`, `Model` (grupa; dawne `Part.group`), `Place` (osobna mapa) |
| Obiekty 3D | `Part` (`Kind`: normal/kill/bounce/pickup/npc/water), `SpawnLocation`, `Seat` (`Vehicle`), `UnionOperation` (dzieci = części unii, położenie względne), `Terrain`, `BlockWorld` |
| Na klocku | `PointLight`, `ParticleEmitter`, `ClickDetector`, `VideoScreen`, `SurfaceGui`, `BillboardGui`, `Sound` |
| Połączenia | `Weld`, `HingeConstraint`, `BallSocketConstraint`, `RopeConstraint`, `SpringConstraint` (dzieci klocka; `Part1` = drugi klocek) |
| Skrypty | `Script` (serwer), `LocalScript` (gracz), `ModuleScript` (`require`) |
| GUI | `ScreenGui`, `SurfaceGui`, `BillboardGui`; elementy: `Frame TextLabel TextButton TextBox ImageLabel ImageButton ScrollingFrame CanvasGroup ViewportFrame`; modyfikatory: `UICorner UIStroke UIGradient UIPadding UIScale UIListLayout UIGridLayout UIPageLayout UITableLayout UIFlexItem UIAspectRatioConstraint UISizeConstraint UITextSizeConstraint UIShadow UIBlur UIPattern UIState UIAnimation UISound` |
| Dane | `Tool` (w `StarterPack` = od startu, w `ServerStorage` = do podniesienia), `CharacterTemplate`, `AnimationClip`, `Badge`, `Product`, `MeshAsset`, `TextureAsset`, `NumberValue`, `StringValue`, `BoolValue`, `ObjectValue` |
| Inne | `UnknownInstance` (klasa z nowszej wersji - zachowana w zapisie bez zmian) |

Pozycja klocka: `Position` (środek), `Rotation` (stopnie X, Y, Z), `Size`. `Anchored` (domyślnie `true`) jest odwrotnością dawnego `dynamic`.
Wszystkie żetony enum (`Material`, `Shape`, `Kind`...) są takie jak w starym formacie (`"plastic"`, `"box"`, `"kill"`).

---

## 3. Usługi i kontenery

| Usługa | Co w niej leży | Odpowiednik w starym `WorldData` |
|---|---|---|
| `Workspace` | klocki, `Model`, `Terrain`, `BlockWorld`, skrypty w świecie; właściwości `Gravity Pvp Gore GoreStyle Grass TreeDensity` | `parts`, `terrain`, `blocks`, `gravity`, `pvp`, `gore*`, `nature` |
| `Lighting` | właściwości: `Brightness FogEnd Flashlight FlashlightFlicker SkyColor Skybox ClockTime DayLength Weather Wind` | `light`, `skyColor`, `skybox`, `atmosphere` |
| `ServerScriptService` | `Script` bez miejsca w świecie | `scripts` (bez `parent`) |
| `StarterGui` | `ScreenGui` z elementami jako dziećmi | `guis` |
| `StarterPack` / `ServerStorage` | `Tool` z `starter=true` / reszta | `tools` |
| `StarterPlayer` | `LocalScript` bez miejsca; `CharacterTemplate` (wygląd wszystkich graczy) | `scripts side=client`, `playerCharacter` |
| `ReplicatedStorage` | `MeshAsset`, `TextureAsset`, `CharacterTemplate`, `AnimationClip` | `meshes`, `textures`, `characters`, `animations` |
| `SoundService` | `Sound` | `sounds` |
| `Places` | `Place` (każde miejsce ma własne klocki i skrypty w środku); `StartPlace` | `places`, `startPlace`, `Part.place`, `WorldScript.place` |
| `BadgeService` / `MarketplaceService` | `Badge` / `Product` | `badges` / `products` |
| `Players` | w trakcie gry: gracze i ich `PlayerGui` (nigdy się nie zapisuje) | - |
| `Teams` | zarezerwowana | - |

`DataModel` ma właściwość `Genre` (kategoria gry). Okno „Ustawienia gry” edytuje właściwości `DataModel`, `Workspace`, `Lighting`.

---

## 4. Skrypty i runtime Lua

* Skrypt to obiekt `Script` / `LocalScript` / `ModuleScript` z właściwościami `Source`, `Enabled`, `Language` (`lua`/`blocks`), `Blocks`, `AllPlaces`.
  **Miejsce w drzewie decyduje o zakresie**: skrypt w `Part` ma `script.Parent` = ten klocek (dawne `WorldScript.parent`),
  skrypt w `Place` działa tylko w tym miejscu, `AllPlaces=true` = we wszystkich.
* Dziś (do przeniesienia przez pakiety 5 i 7) serwer i gra czytają stary `WorldData`: `treeToWorld(tree)` robi z drzewa dokładnie to,
  co zna runtime (`shared/scripting/`). Skrypty uruchamiają się w kolejności atrybutu `_order` (stara kolejność listy), nowe po nich w kolejności drzewa.
* Docelowo (pakiet 5): runtime Lua dostaje widok drzewa (`game.Workspace`, `FindFirstChild`, `GetChildren`, `.Parent`, `Changed`, `Instance.new`),
  budowany **nad `InstanceTree`** (zmiany w grze to te same `ChangeEvent`; replikacja do graczy idzie ich strumieniem). Stare funkcje
  (`getPart`, `setGuiText`, `onPartClick` itd.) zostają jako warstwa zgodności.
* `ModuleScript` w starym formacie nie istnieje - `treeToWorld` zapisuje go jako wyłączony skrypt (do `require`), a pełny zapis drzewa (`studio3`, rozdział 5.4) zachowuje jego rodzaj.

---

## 5. Zapis, wersje i migracja

### 5.1 Format

`serializeTree(tree) -> TreeFile`:

```json
{ "format": "predator-tree", "version": 1,
  "nodes": [ { "id": "Workspace", "c": "Workspace", "p": {"Gravity": 100}, "k": [ { "id": "ab12", "c": "Part", "p": {"Name":"Podłoga","Size":[50,1,50]}, "a": {"zycie": 3}, "k": [] } ] } ] }
```

`id` obiektu, `c` klasa, `p` właściwości różne od domyślnych, `a` atrybuty, `k` dzieci w kolejności. `loadTree(raw)` wczytuje łagodnie:
nieznana klasa -> `UnknownInstance` (wraca do zapisu pod oryginalną nazwą), nieznana lub zła właściwość jest pomijana z ostrzeżeniem w `tree.warnings`.
`TREE_VERSION` rośnie **tylko przy zmianie układu pliku** i wtedy dopisuje się krok w `MIGRATIONS` (`serialize.ts`). Zwykłe zmiany (nowa właściwość, nowa klasa, zmiana nazwy)
nie podnoszą wersji: nowa właściwość ma wartość domyślną, zmiana nazwy idzie przez `aliases`. Plik z nowszą wersją jest odrzucany z komunikatem „zaktualizuj grę”.

### 5.2 WorldData -> drzewo -> WorldData

* `worldToTree(world)` najpierw przepuszcza świat przez `sanitizeWorld` (jak serwer), potem buduje węzły (`migrate/*.ts`) i wczytuje je przez `loadTree`.
* `treeToWorld(tree, { sanitize = true })` składa `WorldData` i przepuszcza przez `sanitizeWorld`: serwer i gra dostają dokładnie to, co znają.
* `canMigrate(world)` - tylko gry 3D (`mode` brak albo `"3d"`). Gry 2D, HTML i Waternelo mają własne edytory.
* Id klocków, skryptów, GUI, dźwięków, narzędzi itd. **zostają id obiektów**. Przy kolizji (np. powtórzone id elementu GUI w dwóch GUI) obiekt dostaje id `x~2` i atrybut `_oid`; wstecz wraca oryginał.
* Test: `shared/inst/migrate.test.ts` robi pełny obieg (`worldToTree` -> `treeToWorld` -> porównanie z `sanitizeWorld(oryginał)`, zapis/odczyt drzewa, brak ostrzeżeń) na **wszystkich 3D demach i wszystkich `games/*.pgame`**. Każdy pakiet, który zmienia mapowanie, musi zostawić ten test zielony.

Mapowanie (kto jest właścicielem pliku - rozdział 12):

| Plik | Co mapuje |
|---|---|
| `migrate/parts.ts` | `Part` <-> `Part`/`SpawnLocation`/`Seat`/`UnionOperation`; `group` <-> `Model` (`GroupId`); `light` <-> `PointLight`; `emitter` <-> `ParticleEmitter`; `click` <-> `ClickDetector`; `screen` <-> `VideoScreen`; `gui` (napis na ścianie) <-> `SurfaceGui` z `LegacyPartGui` + `TextLabel`/`ImageLabel`; `link` <-> `Weld`/`HingeConstraint`/...; `union[]` <-> dzieci unii |
| `migrate/world.ts` | ustawienia `Workspace`, `Lighting`, `StarterPlayer`, `Terrain`, `BlockWorld`, `Sound`, `Place`, `startPlace` |
| `migrate/data.ts` | siatki, obrazy, postacie, animacje, narzędzia (`Def` = reszta definicji), odznaki, produkty |
| `migrate/gui.ts` | `GuiDef` <-> `ScreenGui`/`SurfaceGui`/`BillboardGui`; `GuiNode` <-> element (klasa = `cls`, nazwa = `name`, `props` = właściwości 1:1) |
| `migrate/scripts.ts` | `WorldScript` <-> `Script`/`LocalScript` (miejsce, `parent`, `place`, `side`, kolejność `_order`) |

### 5.3 Znane, zamierzone różnice po obiegu

Wartości równe domyślnym są pomijane (to ta sama gra): `atmosphere.wind = 0.15`, `screen.range = 60`, `screen.volume = 1`, `GuiDef.order = 0`.
Kolejność tablicy `GuiDef.tree` jest odtwarzana w porządku „rodzic przed dziećmi” (kolejność rodzeństwa bez zmian).
Klocki w grupach mogą zmienić miejsce na liście `parts`, gdy grupa nie jest ciągła (kolejność rodzeństwa w grupach zachowana).
Klocki w `ReplicatedStorage`/`ServerStorage` (nowa możliwość) nie mają odpowiednika w starym formacie - patrz 5.4.

### 5.4 Pole `WorldData.studio3`

Stary format nie opisuje wszystkiego, co potrafi drzewo (zagnieżdżone `Model`, `ModuleScript`, nowe klasy GUI, klocki w magazynach...).
Dlatego `WorldData.studio3?: TreeFile` trzyma **pełne drzewo**, ale tylko wtedy, gdy `needsTreeExtension(tree)` jest `true`
(czyli drzewo po obiegu przez stary format by się zmieniło). Gry bez nowych możliwości nie rosną.
Zasady dla zapisu (pakiet 7): zawsze zapisuj stare pola z `treeToWorld(tree)`, a `studio3` dołącz tylko gdy potrzebne;
przy wczytaniu użyj `loadWorldTree(world)` (czyta `studio3`, a gdy go brak lub jest uszkodzony - stare pola).
Serwer przechodzi przez `sanitizeWorld`, który waliduje `studio3` przez `sanitizeTreeFile` (wczytaj + zapisz ponownie).
Stare Studio i stare wersje klienta ignorują `studio3` i nie psują go (pole przechodzi przez serwer bez zmian), ale stare Studio (nie zna tego pola) **prawdopodobnie zapisze grę bez niego** - po edycji
w starym Studiu nowe elementy z `studio3` znikną (do zadecydowania przy przełączniku, rozdział 12, pakiet 7).

---

## 6. Zmiany, cofanie, zaznaczenie

### 6.1 ChangeEvent

```ts
type ChangeEvent =
 | { t: "create"; node: NodeJSON; parent: string; index: number }
 | { t: "destroy"; node: NodeJSON; parent: string; index: number }        // node = całe poddrzewo
 | { t: "prop"; id; name; old: JsonValue; value: JsonValue }               // null = wartość domyślna
 | { t: "attr"; id; name; old; value }                                      // null = brak atrybutu
 | { t: "move"; id; from: string; fromIndex: number; to: string; index: number } // index = miejsce PO przeniesieniu
```

`tree.on((ev, origin) => ...)` - każda pojedyncza zmiana (odświeżanie widoków).
`tree.onBatch(batch)` - zmiany zebrane w operację `{label, origin, changes}`; kolejne zmiany tej samej właściwości w jednej operacji łączą się w jedną.
`origin`: `local` (twórca), `undo`, `redo`, `remote` (współpracownik), `load`.

### 6.2 Operacje i cofanie

* Każda publiczna metoda drzewa jest operacją. Kilka zmian w jedną operację: `tree.batch("Etykieta", () => {...})`.
  Przeciąganie myszą: `tree.begin("Przesuń")` ... wiele `setProp` ... `tree.end()` = **jeden** krok cofania.
* `History` (`ctx.history`) zapisuje wyłącznie operacje `local`; `undo()`/`redo()`, `canUndo`, `undoLabel`, `depth`, `clear()`, `paused`. Nowa zmiana kasuje stos ponawiania. Limit 200 kroków.
* `ops.ts` (używaj tego, zamiast pisać od nowa): `deleteInstances`, `duplicateInstances`, `groupInstances`, `ungroupInstance`, `copyInstances` / `pasteInstances` (schowek tekstowy `predator-clip`), `topLevel`.

### 6.3 Zaznaczenie

`ctx.selection`: `list` (id w kolejności zaznaczania), `primary` (ostatni), `instances`, `has`, `set/add/remove/toggle/clear`, `topLevel()` (bez potomków zaznaczonych przodków - do przesuwania, kopiowania),
`onChange`. Usunięty obiekt sam znika z zaznaczenia. Usług nie da się zaznaczyć w widoku 3D (można w Eksploratorze).

---

## 7. Powłoka Studia i szyna zdarzeń (`client/src/studio3/`)

`StudioContext` (`context.ts`), przekazywany do `register(ctx)` modułów i do paneli (`PanelHost.ctx`):

```ts
ctx.root, ctx.tree, ctx.selection, ctx.history, ctx.bus, ctx.panels, ctx.actions, ctx.tools, ctx.settings, ctx.doc, ctx.env, ctx.output
ctx.provide(key, impl) / ctx.service(key) / ctx.need(key)       // usługi między pakietami (services.ts)
ctx.run(actionId, arg?)  ctx.notify(text, kind?)  ctx.onDispose(fn)
```

* `ctx.panels` - `PanelRegistry` (`PanelDef`: `id title icon defaultDock order hiddenByDefault phone create(host)`). Panel dostaje `PanelHost { el, ctx, visible(), onResize(fn), setTitle() }` i zwraca `{ dispose, onShow?, onHide?, focus? }`.
* `ctx.actions` - `ActionRegistry` (`ActionDef`: `id label icon shortcut pad ribbon{tab,section,order} enabled checked run`). Skróty obsługuje powłoka (nie w polach tekstowych). `shortcut` może mieć kilka kombinacji po przecinku.
* `ctx.tools` - narzędzia widoku (`select move rotate scale`... rejestruje pakiet 2); `ctx.tools.active`, `set(id)`.
* `ctx.settings` - `get(klucz, domyślna)` / `set` w `localStorage` (`studio3.<klucz>`), zdarzenie `settings`.
* `ctx.doc` - nazwa, `dirty` (ustawia się samo przy każdej zmianie drzewa poza `load`), `markClean()`.
* `ctx.env` - `{ phone, touch, gamepad }` (zdarzenie `env`).
* `ctx.output` - bufor okna Wyjście (`log(level, text, source?, line?)`); panel rysuje pakiet 5.

Zdarzenia (`bus.ts`, interfejs `StudioEvents` rozszerzaj przez `declare module "../bus.ts"`):
`selection`, `tree:batch`, `history`, `tool`, `panel:visible`, `panel:open`, `layout`, `env`, `service`, `status`, `output`, `settings`, `doc`, `play`,
oraz prośby: `request:rename {id}`, `request:insert {className, parentId?, props?}`, `request:focus {ids}`, `request:script {id, line?}`, `request:gui {id}`, `request:properties {id, prop?}`.
Właściciel prośby obsługuje ją (np. Eksplorator `request:rename`, pakiet 5 `request:script`); kto jej nie zna, ją ignoruje.

Usługi (`services.ts`): `viewport` (pakiet 2), `toolbox` (3), `guiEditor` (4), `scripts` (5), `playtest` i `session` i `assistant` (7). Interfejsy są w pliku;
metody dodajesz jako opcjonalne. Przed użyciem sprawdź `ctx.service("x")` (może jeszcze nie być).

Moduły (`modules.ts`): `{ id, owner, load }` dla folderów `viewport/ panels/ gui/ scripting/ world/ session/`, każdy z `index.ts` eksportującym `register(ctx)`.
Moduł ładuje się dynamicznie, a jego błąd nie zatrzymuje reszty (wpis w Wyjściu).

---

## 8. Układ okien: komputer, telefon, pad

* **Komputer**: wstążka u góry (zakładki z `ActionDef.ribbon.tab`), doki `left` / `right` / `bottom` z zakładkami paneli, widok pośrodku (`defaultDock: "center"`).
  Doki zmieniają rozmiar i zwijają się; układ zapamiętuje `ctx.settings["layout"]` (`LayoutState`, wersja 1). Menu „Widok” (pakiet 3) włącza/wyłącza panele (`layout.toggle(id)`, zdarzenie `panel:open`).
* **Telefon** (`ctx.env.phone`, szerokość <= 760 px albo wysokość <= 520 px): widok na cały ekran, panele w dolnym arkuszu z zakładkami `Scena / Właściwości / Narzędzia / Wyjście`
  (`PanelDef.phone`). Przyciski min. 38 px. Gesty widoku (jeden palec = kamera/zaznaczenie, dwa = zoom/obrót) to zadanie pakietu 2.
* **Pad**: pole `ActionDef.pad` jest zarezerwowane na przypisanie przycisku (`engine/gamepad.ts`) - **powłoka jeszcze go nie obsługuje, zrobi to pakiet 7**; ekran Studia ma `body[data-screen="studio"]`, więc `ui/padUi.ts` daje kursor sterowany gałką
  i klawiaturę ekranową bez pracy pakietów. Panele mają być obsługiwalne kursorem (żadnych zdarzeń tylko-hover).
* Wygląd: zmienne motywu Studia (`--bg --bg2 --bg3 --line --edge --hover --sel --text --muted --accent --blue`, `client/src/studio.css`); `useStudioTheme()` jest włączone przez powłokę.

---

## 9. API wtyczek

Wtyczka to kod JS w odizolowanej ramce (jak dziś `client/src/studio/plugins.ts`: bez sieci i bez dostępu do strony). Dostaje obiekt `studio` z poleceniami, które Studio **samo sprawdza**:

```ts
studio.selection(): NodeJSON[]                       // tylko do odczytu
studio.find(query): NodeJSON[]                       // po klasie / nazwie / ścieżce
studio.create(className, parentId, props?): id
studio.set(id, prop, value)  studio.move(id, parentId, index?)  studio.destroy(id)
studio.begin(label) / studio.end()                   // = tree.begin / tree.end (jeden krok cofania)
studio.log(text)
```

Wszystko idzie przez `InstanceTree` (walidacja schematu, limity: 300 obiektów na uruchomienie, 15 s), więc wtyczka nie może zepsuć drzewa. Stare wtyczki (`addPart`, `selection` w formacie `Part`) działają przez warstwę zgodności
(`Part` <-> obiekt, `migrate/parts.ts`). Właściciel: pakiet 7.

---

## 10. Współpraca

* Używamy istniejącego pokoju `StudioRoom` (`server/src/rooms/StudioRoom.ts`, klient `client/src/studio/collab.ts`: kursory, kolory, lista twórców).
* Zmiany `local` z `tree.onBatch` wysyłamy jako wiadomość `inst` `{ changes: ChangeEvent[] }` (serwer sprawdza rozmiar, rozsyła do reszty, nie interpretuje treści), odbiorca robi
  `tree.applyChange(ev, "remote")` dla każdej zmiany. `origin: "remote"` nie wchodzi do `History`.
* Konflikty: ostatnia zmiana wygrywa (właściwość po właściwości), a zmiana na usuniętym obiekcie jest pomijana (`applyChange` rzuca, odbiorca łapie i pomija).
  Pełna synchronizacja po dołączeniu: nowy twórca dostaje `serializeTree` od hosta pokoju.
* Stary kanał `ops` (klocki/pola `WorldData`) działa dalej dla starego Studia; nowe Studio używa tylko `inst`. Właściciel: pakiet 7.

---

## 11. Asystent AI i MCP nad drzewem

Narzędzia (te same dla asystenta w oknie i dla MCP, jak dziś w `aiTools3d.ts` / `mcpBridge.ts`) dostają się do gry **wyłącznie przez `InstanceTree`**:

`get_tree(id?, depth?)`, `find_instances(klasa?, nazwa?, ścieżka?)`, `create_instance(klasa, parent, props)`, `set_properties(id, props)`, `move_instance`, `clone_instance`, `destroy_instance`,
`read_script` / `write_script` (`Source`), `list_classes()` (z `getClass` / `classProps`: model sam wie, jakie są klasy i właściwości), oraz dawne `create_parts`, `save_gui` itd. jako nakładki zgodności.
Każde wywołanie to jedna operacja `tree.batch(...)` (jeden krok cofania); błędy `InstError` wracają do modelu po polsku. Właściciel: pakiet 7 (narzędzia) + pakiety 4/5/6 (swoje klasy w `list_classes`).

---

## 12. Pakiety i mapa własności plików

Każdy plik ma **jednego** właściciela. Cudzych plików nie edytujesz; potrzebujesz zmiany - dodaj ją w swoim pliku przez `extendClass` / `patchProp` / `declare module` / nową usługę, albo napisz prośbę w raporcie.
Fundament (pakiet 1, ten dokument) jest skończony; poniższe pliki fundamentu po przekazaniu zmienia tylko wskazany właściciel.

| Pakiet | Zakres | Pliki / foldery (wyłączne) |
|---|---|---|
| **1 fundament** (gotowy) | `shared/inst/value.ts schema.ts instance.ts serialize.ts history.ts selection.ts ops.ts index.ts migrate.ts migrate/ctx.ts`, `classes/core.ts classes/helpers.ts classes/index.ts`, testy `inst.test.ts migrate.test.ts`; `client/src/studio3/bus.ts registry.ts context.ts services.ts coreActions.ts modules.ts switch.ts studio3.test.ts` (`studio3.ts` i `layout.ts` + `studio3.css` przejmują pakiety 7 i 3); ten dokument; `scripts/inst-docs.ts`; mała zmiana `studio/open.ts`, `types.ts` (`studio3`), `world.ts` (`sanitizeTreeFile`) | po przekazaniu: błędy w rdzeniu zgłaszaj pakietowi 7 (ma prawo poprawiać pliki fundamentu), rozszerzenia tylko przez mechanizmy z rozdziału 2.3 |
| **2 widok** | widok Apex, kamera, zaznaczanie myszą/dotykiem, uchwyty (przesuń/obróć/skaluj), przyciąganie, wielokrotne zaznaczenie, pasek narzędzi, rysowanie ramek zaznaczenia | `client/src/studio3/viewport/**`; usługa `viewport`; narzędzia `ctx.tools`; (czyta, nie zmienia `client/src/apex/**` - zmiany w Apex tylko dodające, w uzgodnieniu z właścicielem pakietu 6) |
| **3 panele** | Eksplorator (przeciąganie, szukanie, zmiana nazwy, menu), Właściwości (edytory wszystkich `PropType`, kategorie, `showIf`), Toolbox (wszystkie stare modele `toolbox*.ts` jako wstawiane obiekty), wstążka i menu, układ okien, ikony klas | `client/src/studio3/panels/**` (w tym `classIcons.ts`), `client/src/studio3/layout.ts` (od teraz jego), `client/src/studio3/studio3.css`; usługa `toolbox`; może czytać `client/src/studio/toolbox*.ts` bez zmian |
| **4 GUI** | klasy GUI jako obiekty (pełne schematy), edytor GUI na widoku, `SurfaceGui`/`BillboardGui`, konwersja starego GUI, rysowanie GUI w grze | `shared/inst/classes/gui.ts`, `shared/inst/migrate/gui.ts`, `client/src/studio3/gui/**`; usługa `guiEditor`; może dodawać pliki w `shared/inst/gui*.ts` i w `client/src/ui/` tylko nowe |
| **5 skrypty** | `Script`/`LocalScript`/`ModuleScript`, API Lua na instancjach (`Find`, `GetChildren`, zdarzenia, `Raycast`, `ClickDetector`, `ProximityPrompt`, `Tween`, ograniczenia, pathfinding), edytor skryptów, Wyjście i debugger | `shared/inst/classes/scripts.ts`, `shared/inst/migrate/scripts.ts`, `client/src/studio3/scripting/**`, nowe pliki w `shared/scripting/` o nazwach `inst*.ts`; usługa `scripts` |
| **6 fizyka i świat** | połączenia, materiały, teren, światło i atmosfera, cząsteczki/wiązki/ślady/decale, dźwięki, edytory obiektów-danych (narzędzia, postacie, animacje, odznaki, produkty), `Terrain` | `shared/inst/classes/parts.ts world.ts data.ts`, `shared/inst/migrate/parts.ts world.ts data.ts`, `client/src/studio3/world/**` |
| **7 gra i sesja** | test gry, zapis/wczytanie/publikacja, cofanie w całej aplikacji, współpraca, wtyczki, asystent AI i MCP, telefon i pad, przełącznik starego/nowego Studia, migracja starych gier, testy e2e; **prawo do poprawek w plikach fundamentu** | `client/src/studio3/session/**`, `shared/inst/classes/extra.ts`, `client/src/studio/open.ts` (tylko przełącznik), `server/src/rooms/StudioRoom.ts` (tylko komunikat `inst`), `client/src/studio3/studio3.ts`, pliki fundamentu po uzgodnieniu |

Wspólne zasady dla wszystkich:

* Nie edytuj `client/src/studio/**` (stare Studio) poza wskazanym przełącznikiem, nie zmieniaj formatów `WorldData` (tylko `studio3`).
* Nowe zdarzenia: `declare module "../bus.ts"`. Nowe usługi: `declare module "../services.ts"`. Nowe właściwości klas cudzych: `extendClass`. Nowe klasy: w swoim pliku klas (`classes/index.ts` importuje wszystkie; nowy plik klas dopisuje pakiet 7).
* Każda zmiana klas lub mapowania musi zostawić zielone `shared/inst/migrate.test.ts` i dopisać test w swoim zakresie (`shared/inst/*.test.ts` albo `client/src/studio3/**/*.test.ts`; oba są w `npm test`).
* Testy logiki bez DOM; elementy DOM sprawdza się w przeglądarce (e2e, pakiet 7).
* Nie trzymaj stanu gry poza drzewem. Stan tylko-widokowy (kamera, rozwinięte gałęzie) w `ctx.settings` albo w module.

---

## 13. Testy

* `npm run typecheck` (serwer + klient) i `npm test` (wszystkie pakiety; ścieżki `shared/**/*.test.ts` i `client/src/studio3/**/*.test.ts` są w skrypcie).
* Rdzeń: `shared/inst/inst.test.ts` (schemat, drzewo, cofanie, zaznaczenie, zapis, operacje), `shared/inst/migrate.test.ts` (obieg na wszystkich grach 3D), `client/src/studio3/studio3.test.ts` (szyna, rejestry, skróty, kontekst).
* Dodatek A regeneruje się poleceniem z nagłówka `docs/studio3d-v2-klasy.md`.

## 14. Przełącznik starego i nowego Studia

`client/src/studio/open.ts`: dla gier 3D, gdy `studio3Enabled()` (localStorage `predator.studio3 = "1"` albo `#studio3` w adresie) otwiera `studio3/studio3.ts`;
w przeciwnym razie otwiera stare Studio i dokłada mały przycisk „Nowe Studio (beta)” (lewy dolny róg). W nowym Studiu przycisk „Wróć do starego Studia” wyłącza flagę.
Na końcu projektu pakiet 7 zdecyduje o domyślnym wyborze i o ochronie `studio3` przed zapisem ze starego Studia.

## 15. Decyzje pakietu 7 (sesja)

* **Apex a `studio3` (pytanie pakietu 6): NIE.** Apex i gra czytają wyłącznie stare pola `WorldData` z `treeToWorld(tree)`. Dodatki, których stary format nie zna (Lighting: nowe efekty; Beam, Trail, Decal, SpotLight, Reflectance), pakiet 6 musi **mapować na stare pola** (`light`, `atmosphere`, `emitter`, `Part.reflectance`...) w `migrate/*.ts` albo dopisać pole w `WorldData` (to zmiana formatu - w uzgodnieniu z pakietem 7). `studio3` służy tylko Studiu do zachowania drzewa; to, co nie ma odpowiednika w starym formacie, widać w Studiu, ale w grze go nie ma, dopóki nie dostanie pola w `WorldData`.
* **Wybór Studia** (`studio3/switch.ts`): gra z `studio3` zawsze w nowym; zapamiętany wybór twórcy; bez wyboru `DEFAULT_NEW`. `loadWorldTree` ignoruje `studio3`, jeśli stare pola się z nim nie zgadzają (gra zmieniona w starym Studiu).
* **Współpraca**: serwer trzyma drzewo (`RemoteTree`), wiadomości `inst`, `inst:hello`/`inst:sync`, `sel`; do bridge'a idą też zmiany `undo`/`redo`. Stary kanał `ops` jest wyłączony, gdy drzewo już działa.
* **Cofanie**: `History.beginGroup/endGroup` (jedna prośba AI = jeden krok), `entries()`, `undoTo()`. `TreeFile.root` trzyma właściwości `DataModel` (np. Genre).
* **AI/MCP**: tryb `tree` (`shared/ai/treeTools.ts`, `shared/inst/aiTools.ts`); stare tryby bez zmian.

## 16. Rig Builder: postacie, edytor postaci i edytor animacji (pakiet C)

* **Rig** = `Model` z sześcioma częściami ciała (`Head Torso LeftArm RightArm LeftLeg RightLeg`, zwykłe `Part`), sześcioma `RigJoint` (staw animacji + punkt obrotu)
  i jednym `Humanoid` (`Character` = obiekt Postać, `Behavior` dummy/idle/walk/patrol/ragdoll, `Health`, `WalkSpeed`, `JumpPower`, `PatrolRadius`, `Waypoints`,
  `RespawnTime`, `DisplayName`, `IdleAnim`, `WalkAnim`). Budowa i odwzorowanie: `shared/inst/rig.ts` (`createRig`, `applyTemplateToRig`, `rigToNpcPart`, `rigScript`).
* **W grze** (zgodnie z p. 15: Apex i gra czytają stare pola): rig staje się jednym klockiem `kind: "npc"` (`migrate/parts.ts`; części ciała NIE są klockami gry)
  z `characterId` = Postać, `animId` = animacja stania (chodzenia dla walk/patrol), `npcHp` = `Health` (0 = bez zdrowia), `label` = `DisplayName`.
  Spacer / patrol to skrypt Lua z `npcStep` i `getPosition`, tworzony przy zapisie z właściwości `Humanoid` (`migrate/scripts.ts`; gdy gra ma własne skrypty z drzewa,
  `treeForGame` dokłada go jako `Script`). `ragdoll` w grze zachowuje się jak manekin - ragdoll NPC nie istnieje w silniku (tylko gracze).
* **Postać** (`CharacterTemplate`) trzyma wygląd; wiele rigów może ją współdzielić, zmiana w edytorze postaci odświeża wszystkie rigi z nią w jednym kroku cofania.
  `StarterPlayer.CharacterTemplate` = wygląd wszystkich graczy (`playerCharacter`).
* **Animacja** (`AnimationClip`): klatka ma opcjonalne `ease` (`linear smooth in out inout step`, `shared/types.ts: KeyEase`), liczone przez `samplePose` (`shared/anim.ts`).
  Brak `ease` = jak dotąd (`Smooth` animacji). Matematyka osi czasu: `shared/animTimeline.ts`.
* **Panele** (`client/src/studio3/world/`): `rigs` „Postacie” (wybór ciała i wyglądu, przeciągnięcie kafelka na widok, ustawienia zaznaczonego rigu), `character` „Edytor postaci”
  (podgląd 3D na żywo, model .glb, dodatki, .pchar), `animation` „Edytor animacji” (oś czasu, odtwarzanie, podgląd, maska / priorytet / siła, przypisanie, import .pgame / .json).
  Polecenia: `rig.insert` („Wstaw postać”, z argumentem `RigSpec` wstawia od razu), `rig.characters`, `rig.character-editor`, `rig.animation-editor`.
* Test przeglądarkowy: `BASE=http://127.0.0.1:<port> node scripts/e2e/studio3-rig.mjs` (Vite na wolnym porcie).

## 17. Efekty Studia w grze na Apexie (pakiet B, dopisek do p. 15)

Zgodnie z p. 15 Apex nie czyta `studio3`: wszystko jest mapowane do **dodatkowych (opcjonalnych) pól `WorldData`**; stare gry ich nie mają i wyglądają identycznie.
Dane: `shared/types.ts`, czyszczenie i limity `shared/worldFx.ts` + `shared/world.ts`, wypełnianie z drzewa `shared/inst/migrate/fx.ts` (po `partsFromTree` / w `worldFromTree`).

| Z drzewa | Pole gry | Limit |
|---|---|---|
| Beam + 2 Attachmenty | `Part.beams[]` na klocku z Attachment0 (`a`, `b` lokalnie, `to` = klocek Attachment1, `color`, `w0/w1`, `curve`, `glow`, `transparency`) | 4 na klocek, 24 widoczne |
| Trail | `Part.trails[]` (`a`, `b`, `color`, `life`, `minLen`) | 2 / 12 widoczne, 24 próbki |
| Decal / Texture | `Part.decals[]` (`img` = wzór klocka albo `img:<id>`, `face`, `tint`, `transparency`, `tile`) | 6 / 96 widocznych |
| SpotLight / SurfaceLight | `Part.spots[]` (`color`, `range`, `brightness`, `angle`, `face`) | 3 / 6 razem z lampami do 8 świateł na klatkę |
| PointLight.Shadows | `PartLight.shadow` (tylko dane) | |
| Reflectance | `Part.reflect` (0-1) – w shaderze lustro nieba | |
| Checkpoint / Teleporter | `Part.checkpoint` (Order), `Part.teleport {to, place}` | |
| Sound w klocku, RollOff, SoundGroup | `WorldSound.at/near/far`, głośność × SoundGroup | |
| Lighting: Ambient, OutdoorAmbient, ExposureCompensation, FogColor/Start, SunSize; Sky, Atmosphere, Bloom, ColorCorrection, SunRays, DepthOfField | `WorldData.fx` (`sanitizeFx`) | tylko włączone efekty |
| ProximityPrompt | `Part.click {text, distance, prompt:true, hold, key, obj, los}` (nazwy uzgodnione z pakietem skryptów; `promptClick` w `migrate/parts.ts`) | |

* **Rysowanie**: `client/src/apex/partFx.ts` (wiązki jako łańcuchy skrzynek, smugi z historii pozycji, naklejki przez `drawDecal`, reflektory jako `DynLight` ze stożkiem) i `worldFx.ts` (stan efektów obrazu). Oba renderery (WebGL2 i WebGPU) mają małe dopiski w shaderach: odbicie, ambient, wielkość słońca, kolor mgły, bloom, korekcja, promienie, głębia ostrości (`DepthOfField` jako `aperture/focus/band`).
* **Podpowiedź**: `client/src/apex/proximityPrompt.ts` (DOM `.apex-prompt`: pierścień postępu, klawisz, tekst, obiekt). PC: klawisz `key` (domyślnie E); telefon: dotknięcie i przytrzymanie samej podpowiedzi (duży cel); pad: A lub X (etykieta X / □). Przy `hold > 0` klient wysyła `clickStart`, potem `click`; serwer (`gameSim.onClickStart`) sprawdza, że minęło ≥ 85% czasu.
* **Dźwięk 3D**: `spatialAudio.setEmitters` – panner HRTF, liniowy spadek od `near` do `far`; start w obrębie `far`, stop poza 1,2·`far`. `GameAudio` (Babylon) pomija dźwięki z `at`.
* **Teleporter / Checkpoint**: serwer `useTeleporter` (gameSim `onTouch`, przerwa 2 s, `moveGrace`); klient zapamiętuje punkt kontrolny o rosnącym numerze jako miejsce odrodzenia.
* **Widok Studia** (`studio3/viewport/fxSync.ts`): ta sama migracja i ten sam `PartFx` / `setWorldFx` w widoku sceny (przeliczenie najwyżej co 0,5 s po zmianie klasy z efektami).
* **Testy**: `shared/inst/fx.test.ts`, `client/src/apex/partFx.test.ts`, e2e `scripts/e2e/apex-fx.mjs` (zrzuty PC / telefon / pad; wymaga `CLIENT_DIST` = folder `vite build`, serwer czyta go przez `config.clientDist`).
* **Czego nie ma**: cienie PointLight (jest tylko pole `shadow`), tekstury wiązek, obrazki Decal z adresów URL (tylko wzory i `img:<id>`), tryb awaryjny Babylon (pomija wszystko powyższe), mapowanie odwrotne gra → drzewo dla pól klocków (tylko Lighting/efekty mają `worldFxToTree`).

## 16. Skrypty drzewa w prawdziwej grze (etap 2, pakiet A)

* **Kiedy**: gra z polem `studio3`, w którym są skrypty (`treeHasScripts`), uruchamia skrypty z drzewa (`shared/sim/treeSim.ts`, `treeForGame`). `worldWithTree` dołącza `studio3` zawsze, gdy gra ma skrypty. Gry bez `studio3`, bez skryptów w drzewie albo z nieaktualnym `studio3` (stare pola zmienione w starym Studiu - porównanie klocków i skryptów) działają starą ścieżką bez zmian.
* **Serwer** (`GameSim`, to samo w „Graj” - `LocalRoom`): kopia drzewa + `installInstanceApi` + `runTreeScripts`; stare funkcje (`setColor`, `onTouch`...) zostają. Lista `WorldData.scripts` nie jest wtedy uruchamiana (ten sam kod jest w drzewie).
* **Drzewo -> świat**: po każdym tyku `TreeSim.flush()` zgrywa klocki (nowy / zmieniony / usunięty `BasePart` w Workspace lub aktywnym Place) z `partsById` i rozsyła `partAdd` / `part` / `partRemove`. Przed `Raycast` flush dzieje się od razu. **Świat -> drzewo**: ruch z fizyki, `tweenPart` i stare funkcje wracają do `Position/Rotation/Size/Transparency/CanCollide/Color/Label` obiektów.
* **Jedna droga zdarzeń**: sygnały obiektów (`Touched`, `MouseClick`, `Activated`, `Triggered`) idą wyłącznie z `rt.touched(id)` / `rt.clicked(id)` wołanych przez `GameSim`; stare `onTouch` / `onPartClick` wyłącznie ze starych zdarzeń silnika. Prelude nie ma już haków łączących oba światy (to był podwójny strzał).
* **Gracz (LocalScript)**: wiadomość `init` ma `tree: { file, place? }` (kopia drzewa bez ServerScriptService, ServerStorage, kodu `Script`, siatek/tekstur/terenu); `world.studio3` i `scripts` nie trafiają do gracza. Zmiany drzewa po stronie serwera (z pominięciem kodu serwera) idą wiadomością `tev` (lista `ChangeEvent`), stosuje je `shared/sim/treeClient.ts` (`prepareTreeClient`, `startTreeClient`; używa tego `client/src/game/clientScripts.ts`). RemoteEvent / RemoteFunction działają jak dotąd po nazwie (`cev` / `sev`).
* **ProximityPrompt (umowa z Apex)**: pole klocka `Part.click` ma `prompt: true`, `text` (ActionText), `obj` (ObjectText), `distance`, `key` (gdy nie E), `hold` (HoldDuration w s), `los`. Klient rysuje napis i pasek przytrzymania. Gdy `hold > 0`: klient wysyła `clickStart` (id klocka) w chwili wciśnięcia i `click` po upływie `hold`; serwer odrzuca `click` bez `clickStart` i przed upływem ~85% czasu. Dla `hold` = 0 wystarczy samo `click` (jak dotąd). Wiadomość `clickStart` jest na liście wiadomości `WorldRoom`.
* **Połączenia**: `weld.Part0 = a` ustawia rodzica połączenia (a), `Part1` jest zwykłą właściwością; `Parent = workspace` po `Part0` zostawia połączenie w `Part0`. `Model:PivotTo(cf)` obraca model wokół środka (kąty `CFrame.Angles`) i przenosi środek do `cf.Position`.
* **PlayerGui**: przy wejściu gracza w drzewie powstaje `Players/<nazwa>` (`PlayerGui`) z kopiami `ScreenGui` z `StarterGui`, usuwany przy wyjściu. UWAGA: zmiany tych kopii skryptem NIE zmieniają jeszcze rysowanego GUI (rysuje je stary `GuiRuntime`) - do zrobienia.
* **Błędy skryptów**: wpis `log` ma `script` (id obiektu skryptu) i `line`; „Graj” (`LocalRoom` -> `offline.onLog`) wpisuje je do okna Wyjście (kliknięcie otwiera skrypt).
* **Znane braki**: LocalScript zmieniający klocki zmienia tylko swoją kopię drzewa (nie rysuje się); `TouchEnded` nie jest wysyłane przez grę; ruch brył z fizyki nie trafia do kopii drzewa gracza (tylko do serwerowej); zmiany GUI w `PlayerGui` jak wyżej.
* **Testy**: `shared/sim/treeGame.test.ts` (symulacja serwer + gracz), `shared/scripting/instRuntime.test.ts`, e2e `scripts/e2e/studio3-play.mjs`.
