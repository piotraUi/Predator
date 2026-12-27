# Studio 3D v2 - klasy obiektów (dodatek A)

Plik generowany: `npx tsx scripts/inst-docs.ts > docs/studio3d-v2-klasy.md` (z katalogu server). Nie edytuj ręcznie - zmieniaj klasy w `shared/inst/classes/*.ts`.

### Instance
Obiekt · kategoria: Dane · ikona: `folder` · bazowa

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| Name | string | `""` | Dane |  |

### DataModel : Instance
Gra · kategoria: Usługi · ikona: `datamodel` · bazowa

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| Genre | string | `""` | Gra |  |
| LegacyMusic | string | `""` | Gra | ukryta |

### Workspace : Instance
Workspace · kategoria: Usługi · ikona: `workspace` · usługa

Świat gry: klocki, modele, teren, dźwięki i skrypty w świecie

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| Gravity | number | `196.2` | Fizyka | min 10; max 500 |
| Pvp | bool | `true` | Zachowanie |  |
| Gore | bool | `false` | Wygląd |  |
| GoreStyle | enum | `"cartoon"` | Wygląd | cartoon/realistic; gdy Gore=true |
| Grass | bool | `true` | Przyroda |  |
| TreeDensity | number | `0` | Przyroda | min 0; max 1 |

### Players : Instance
Players · kategoria: Usługi · ikona: `players` · usługa

Tylko w trakcie gry: gracze i ich PlayerGui (nie zapisuje się)

### Lighting : Instance
Lighting · kategoria: Usługi · ikona: `lighting` · usługa

Światło, niebo, pora dnia, pogoda i mgła

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| Brightness | number | `1` | Światło | min 0.02; max 1.5 |
| FogEnd | number | `0` | Światło | min 0; max 2000 |
| Flashlight | bool | `false` | Światło |  |
| FlashlightFlicker | bool | `false` | Światło | gdy Flashlight=true |
| SkyColor | color | `"#8ec8ff"` | Niebo |  |
| Skybox | string | `""` | Niebo |  |
| ClockTime | number | `-1` | Pora dnia | min -1; max 24 |
| DayLength | number | `0` | Pora dnia | min 0; max 7200 |
| Weather | enum | `"clear"` | Pora dnia | clear/rain/snow/storm |
| Wind | number | `0.15` | Pora dnia | min 0; max 1 |

### ReplicatedStorage : Instance
ReplicatedStorage · kategoria: Usługi · ikona: `storage` · usługa

Rzeczy widoczne dla serwera i graczy (modele, siatki, obrazy, postacie, animacje)

### ServerScriptService : Instance
ServerScriptService · kategoria: Usługi · ikona: `script` · usługa

Skrypty serwera

### ServerStorage : Instance
ServerStorage · kategoria: Usługi · ikona: `storage` · usługa

Rzeczy tylko dla serwera (modele do tworzenia w trakcie gry, narzędzia nie dawane na start)

### StarterGui : Instance
StarterGui · kategoria: Usługi · ikona: `gui` · usługa

GUI, które dostaje każdy gracz (ScreenGui i dalej elementy)

### StarterPack : Instance
StarterPack · kategoria: Usługi · ikona: `starter` · usługa

Narzędzia, które gracz ma od startu

### StarterPlayer : Instance
StarterPlayer · kategoria: Usługi · ikona: `starter` · usługa

Ustawienia gracza i skrypty gracza (LocalScript)

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| CharacterTemplate | ref | `""` | Gracz |  |

### SoundService : Instance
SoundService · kategoria: Usługi · ikona: `sound` · usługa

Dźwięki i muzyka gry

### Teams : Instance
Teams · kategoria: Usługi · ikona: `team` · usługa

Drużyny (jeszcze bez wsparcia w grze - zarezerwowane)

### Places : Instance
Places · kategoria: Usługi · ikona: `place` · usługa

Dodatkowe miejsca (mapy) gry; główna mapa to Workspace

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| StartPlace | ref | `""` | Gra |  |

### BadgeService : Instance
BadgeService · kategoria: Usługi · ikona: `badge` · usługa

Odznaki do zdobycia w grze

### MarketplaceService : Instance
MarketplaceService · kategoria: Usługi · ikona: `product` · usługa

Sklep gry: przepustki i przedmioty

### Folder : Instance
Folder · kategoria: Obiekty · ikona: `folder` · wstawialna

Porządkuje obiekty; nie ma położenia

Rodzice: `*`

### Model : Instance
Model · kategoria: Obiekty · ikona: `model` · wstawialna

Grupa klocków poruszana razem (jak model w Robloxie)

Rodzice: `Workspace`, `Model`, `Folder`, `Place`, `ReplicatedStorage`, `ServerStorage`

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| PrimaryPart | ref | `""` | Dane |  |
| GroupId | string | `""` | Dane | ukryta |

### Place : Folder
Miejsce · kategoria: Obiekty · ikona: `place` · wstawialna

Osobna mapa gry (gracz przechodzi przyciskiem GUI albo skryptem). Klocki i skrypty w środku należą do tego miejsca.

Rodzice: `Places`

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| SkyColor | color | `""` | Niebo | opcjonalna |
| Skybox | string | `""` | Niebo |  |
| GuiOnly | bool | `false` | Zachowanie |  |

### NumberValue : Instance
Wartość liczbowa · kategoria: Dane · ikona: `value` · liść · wstawialna

Rodzice: `*`

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| Value | number | `0` | Dane |  |

### StringValue : Instance
Wartość tekstowa · kategoria: Dane · ikona: `value` · liść · wstawialna

Rodzice: `*`

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| Value | string | `""` | Dane |  |

### BoolValue : Instance
Wartość prawda/fałsz · kategoria: Dane · ikona: `value` · liść · wstawialna

Rodzice: `*`

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| Value | bool | `false` | Dane |  |

### ObjectValue : Instance
Wartość-odwołanie · kategoria: Dane · ikona: `value` · liść · wstawialna

Rodzice: `*`

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| Value | ref | `""` | Dane |  |

### UnknownInstance : Instance
Nieznany obiekt · kategoria: Dane · ikona: `unknown` · open

Obiekt z nowszej wersji Studia - zachowany w zapisie bez zmian

Rodzice: `*`

### BasePart : Instance
Klocek · kategoria: Obiekty · ikona: `part` · bazowa

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| Position | vec3 | `[0,0,0]` | Transformacja | min -5000; max 5000 |
| Rotation | vec3 | `[0,0,0]` | Transformacja | min -360; max 360 |
| Size | vec3 | `[4,1,2]` | Transformacja | min 0.1; max 2048 |
| Color | color | `"#a3a2a5"` | Wygląd |  |
| Transparency | number | `0` | Wygląd | min 0; max 1 |
| Material | enum | `"plastic"` | Wygląd | plastic/neon/glass/metal |
| Shape | enum | `"box"` | Wygląd | box/sphere/cylinder/wedge/cornerwedge/truss |
| Texture | string | `""` | Wygląd |  |
| MeshId | string | `""` | Wygląd |  |
| ExactMesh | bool | `false` | Fizyka | gdy MeshId="" |
| Label | string | `""` | Wygląd |  |
| Spin | bool | `false` | Wygląd |  |
| CanCollide | bool | `true` | Fizyka |  |
| Anchored | bool | `true` | Fizyka |  |
| Bounciness | number | `0.3` | Fizyka | min 0; max 1; gdy Anchored=false |
| Locked | bool | `false` | Zachowanie |  |
| Destructible | bool | `false` | Zachowanie |  |
| Shred | bool | `false` | Zachowanie |  |
| PistonEnabled | bool | `false` | Zachowanie |  |
| Piston | vec3 | `[0,4,0]` | Zachowanie | min -60; max 60; gdy PistonEnabled=true |
| UsePartColor | bool | `false` | Wygląd |  |
| Negate | bool | `false` | Zachowanie |  |

### Part : BasePart
Klocek · kategoria: Obiekty · ikona: `part` · wstawialna

Zwykły klocek: skrzynka, kula, walec, klin

Rodzice: `Workspace`, `Model`, `Folder`, `Place`, `UnionOperation`, `ReplicatedStorage`, `ServerStorage`

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| Kind | enum | `"normal"` | Zachowanie | normal/kill/bounce/pickup/npc/water |
| ToolId | ref | `""` | Zachowanie | gdy Kind="pickup" |
| CharacterId | ref | `""` | Zachowanie | gdy Kind="npc" |
| AnimId | ref | `""` | Zachowanie | gdy Kind="npc" |
| NpcHealth | int | `0` | Zachowanie | min 0; max 100000; gdy Kind="npc" |
| RespawnTime | number | `5` | Zachowanie | min 0; max 600; gdy Kind="npc" |

### SpawnLocation : BasePart
Miejsce startu · kategoria: Obiekty · ikona: `spawn` · wstawialna

Tu pojawiają się gracze

Rodzice: `Workspace`, `Model`, `Folder`, `Place`, `UnionOperation`, `ReplicatedStorage`, `ServerStorage`

### Seat : BasePart
Siedzenie · kategoria: Obiekty · ikona: `seat` · wstawialna

Krzesło, ławka albo fotel kierowcy pojazdu (cały model razem z siedzeniem jedzie z graczem)

Rodzice: `Workspace`, `Model`, `Folder`, `Place`, `UnionOperation`, `ReplicatedStorage`, `ServerStorage`

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| Vehicle | enum | `"none"` | Zachowanie | none/car/boat/skate/plane |
| Breakable | bool | `false` | Zachowanie | gdy Vehicle="car" |

### UnionOperation : Part
Unia · kategoria: Obiekty · ikona: `union` · wstawialna

Klocek złożony z kilku klocków (dzieci mają położenie względem środka unii; Negate = wycina)

Rodzice: `Workspace`, `Model`, `Folder`, `Place`, `UnionOperation`, `ReplicatedStorage`, `ServerStorage`

### PointLight : Instance
Światło punktowe · kategoria: Efekty · ikona: `light` · liść · wstawialna

Rodzice: `BasePart`

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| Color | color | `"#ffffff"` | Wygląd |  |
| Range | number | `12` | Wygląd | min 1; max 120 |
| Brightness | number | `1` | Wygląd | min 0; max 10 |

### ParticleEmitter : Instance
Cząsteczki · kategoria: Efekty · ikona: `particles` · liść · wstawialna

Rodzice: `BasePart`

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| Preset | enum | `"fire"` | Wygląd | fire/smoke/sparks/magic/dust/splash |
| Config | json | `{}` | Wygląd |  |

### ClickDetector : Instance
Wykrywacz kliknięcia · kategoria: Zachowanie · ikona: `click` · liść · wstawialna

Rodzice: `BasePart`

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| ActionText | string | `""` | Dane |  |
| MaxActivationDistance | number | `12` | Dane | min 2; max 64 |

### VideoScreen : Instance
Ekran filmowy · kategoria: Efekty · ikona: `screen` · liść · wstawialna

Rodzice: `BasePart`

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| Face | enum | `"front"` | Dane | front/back/left/right/top/bottom |
| Range | number | `60` | Dane | min 5; max 500 |
| Volume | number | `1` | Dane | min 0; max 1 |
| Video | string | `""` | Dane |  |
| OnClick | bool | `false` | Dane |  |

### Constraint : Instance
Połączenie · kategoria: Fizyka · ikona: `weld` · bazowa, liść

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| Part1 | ref | `""` | Dane |  |
| Pivot | vec3 | `[]` | Dane | opcjonalna |

### Weld : Constraint
Spaw · kategoria: Fizyka · ikona: `weld` · wstawialna

Skleja dwa klocki (jeden z nich musi być niezakotwiczony)

Rodzice: `BasePart`

### HingeConstraint : Constraint
Zawias · kategoria: Fizyka · ikona: `hinge` · wstawialna

Rodzice: `BasePart`

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| Axis | vec3 | `[]` | Dane | opcjonalna |
| MotorSpeed | number | `0` | Dane | min -3600; max 3600 |

### BallSocketConstraint : Constraint
Przegub · kategoria: Fizyka · ikona: `hinge` · wstawialna

Rodzice: `BasePart`

### RopeConstraint : Constraint
Lina · kategoria: Fizyka · ikona: `rope` · wstawialna

Rodzice: `BasePart`

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| Length | number | `0` | Dane | min 0; max 500 |

### SpringConstraint : Constraint
Sprężyna · kategoria: Fizyka · ikona: `spring` · wstawialna

Rodzice: `BasePart`

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| Length | number | `0` | Dane | min 0; max 500 |
| Stiffness | number | `0` | Dane | min 0; max 100000 |
| Damping | number | `0` | Dane | min 0; max 10000 |

### Terrain : Instance
Teren · kategoria: Obiekty · ikona: `terrain` · liść · wstawialna

Teren malowany w Studiu (wzgórza, kolory, woda); dane jak w shared/terrain.ts

Rodzice: `Workspace`

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| N | int | `0` | Dane | min 0; max 2048 |
| Cell | number | `4` | Dane | min 0.5; max 64 |
| X | number | `0` | Dane |  |
| Z | number | `0` | Dane |  |
| Heights | asset | `""` | Dane | ukryta |
| Materials | asset | `""` | Dane | ukryta |
| Water | asset | `""` | Dane | ukryta |

### BlockWorld : Instance
Świat z bloków · kategoria: Obiekty · ikona: `terrain` · liść · wstawialna

Świat z bloków jak w Minecrafcie (shared/voxel.ts)

Rodzice: `Workspace`

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| Sx | int | `128` | Dane | min 8; max 512 |
| Sy | int | `48` | Dane | min 8; max 256 |
| Sz | int | `128` | Dane | min 8; max 512 |
| BlockSize | number | `5` | Dane | min 1; max 20 |
| Seed | int | `1` | Dane | min 0; max 2147483647 |
| Gen | enum | `"hills"` | Dane | hills/flat |
| Mode | enum | `"survival"` | Dane | survival/creative |
| DayLength | number | `0` | Dane | min 0; max 7200 |
| Mobs | bool | `true` | Dane |  |
| Caves | bool | `true` | Dane |  |
| Trees | bool | `true` | Dane |  |
| Edits | asset | `""` | Dane | ukryta |

### Sound : Instance
Dźwięk · kategoria: Dźwięk · ikona: `sound` · liść · wstawialna

Rodzice: `SoundService`, `Workspace`, `BasePart`, `Model`, `Folder`, `Place`, `ReplicatedStorage`

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| SoundId | asset | `""` | Dane |  |
| Volume | number | `0.8` | Dane | min 0; max 1 |
| Playing | bool | `false` | Dane |  |
| Looping | bool | `false` | Dane |  |
| PlaybackSpeed | number | `1` | Dane | min 0.25; max 4 |
| Credit | string | `""` | Dane |  |

### Tool : Instance
Narzędzie · kategoria: Narzędzia · ikona: `tool` · liść · wstawialna

Broń, apteczka, jedzenie... W StarterPack gracz ma je od startu; w ServerStorage czekają na podniesienie albo skrypt.

Rodzice: `StarterPack`, `ServerStorage`, `ReplicatedStorage`, `Workspace`, `Folder`

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| Def | json | `{}` | Dane |  |

### CharacterTemplate : Instance
Postać · kategoria: Narzędzia · ikona: `character` · liść · wstawialna

Postać zrobiona albo zaimportowana w Studiu (NPC albo wygląd graczy)

Rodzice: `ReplicatedStorage`, `ServerStorage`, `Folder`

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| Def | json | `{}` | Dane |  |

### AnimationClip : Instance
Animacja · kategoria: Narzędzia · ikona: `animation` · liść · wstawialna

Rodzice: `ReplicatedStorage`, `ServerStorage`, `Folder`

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| Def | json | `{}` | Dane |  |

### Badge : Instance
Odznaka · kategoria: Dane · ikona: `badge` · liść · wstawialna

Rodzice: `BadgeService`

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| Description | string | `""` | Dane |  |
| Icon | string | `"🏅"` | Dane |  |
| Trigger | enum | `"script"` | Dane | join/script |
| Reward | int | `0` | Dane | min 0; max 25 |

### Product : Instance
Produkt · kategoria: Dane · ikona: `product` · liść · wstawialna

Rodzice: `MarketplaceService`

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| Description | string | `""` | Dane |  |
| Icon | string | `"🛒"` | Dane |  |
| Price | int | `1` | Dane | min 1; max 1000 |
| Kind | enum | `"item"` | Dane | pass/item |

### MeshAsset : Instance
Siatka · kategoria: Dane · ikona: `mesh` · liść · wstawialna

Własna siatka klocków (Part.MeshId = Key); dane jak PartMesh w shared/meshes.ts

Rodzice: `ReplicatedStorage`, `ServerStorage`, `Folder`

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| Key | string | `""` | Dane |  |
| Positions | asset | `""` | Dane | ukryta |
| Triangles | asset | `""` | Dane | ukryta |
| Colors | json | `[]` | Dane | ukryta |

### TextureAsset : Instance
Obraz · kategoria: Dane · ikona: `texture` · liść · wstawialna

Własny obraz na klocki (Part.Texture = "img:<Key>")

Rodzice: `ReplicatedStorage`, `ServerStorage`, `Folder`

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| Key | string | `""` | Dane |  |
| Data | asset | `""` | Dane | ukryta |

### LuaSourceContainer : Instance
Skrypt · kategoria: Skrypty · ikona: `script` · bazowa, liść

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| Source | text | `""` | Kod |  |
| Enabled | bool | `true` | Zachowanie |  |
| Language | enum | `"lua"` | Kod | lua/blocks |
| Blocks | json | `{}` | Kod | ukryta |
| AllPlaces | bool | `false` | Zachowanie |  |

### Script : LuaSourceContainer
Skrypt (serwer) · kategoria: Skrypty · ikona: `script` · wstawialna

Działa na serwerze gry

Rodzice: `*`

### LocalScript : LuaSourceContainer
Skrypt gracza · kategoria: Skrypty · ikona: `localscript` · wstawialna

Działa w przeglądarce każdego gracza (efekty, klawisze); rozmawia z serwerem przez zdarzenia

Rodzice: `*`

### ModuleScript : LuaSourceContainer
Moduł · kategoria: Skrypty · ikona: `modulescript` · wstawialna

Kod do require("Nazwa"): kończy się return

Rodzice: `*`

### LayerCollector : Instance
Warstwa GUI · kategoria: GUI · ikona: `gui` · bazowa, open

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| Enabled | bool | `true` | Zachowanie |  |
| DisplayOrder | int | `0` | Zachowanie | min -1000; max 1000 |
| ScaleOffsets | bool | `false` | Zachowanie |  |
| Modal | bool | `false` | Zachowanie |  |
| Theme | string | `""` | Wygląd | ukryta |
| Styles | json | `[]` | Wygląd | ukryta |
| ShowIn | string | `""` | Zachowanie | ukryta |
| LegacyTree | bool | `false` | Zachowanie | ukryta |

### ScreenGui : LayerCollector
ScreenGui · kategoria: GUI · ikona: `gui` · wstawialna

Okno na ekranie gracza

Rodzice: `StarterGui`, `Folder`

### SurfaceGui : LayerCollector
SurfaceGui · kategoria: GUI · ikona: `surfacegui` · wstawialna

GUI na ścianie klocka

Rodzice: `BasePart`

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| Face | enum | `"front"` | Dane | front/back/left/right/top/bottom |
| PixelsPerUnit | number | `50` | Dane | min 1; max 200 |
| LegacyPartGui | bool | `false` | Dane | ukryta |

### BillboardGui : LayerCollector
BillboardGui · kategoria: GUI · ikona: `billboardgui` · wstawialna

Tabliczka nad klockiem, zawsze zwrócona do gracza

Rodzice: `BasePart`

| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |
|---|---|---|---|---|
| Size | udim2 | `{"X":{"Scale":0,"Offset":200},"Y":{"Scale":0,"Offset":50}}` | Dane |  |
| StudsOffsetY | number | `0` | Dane |  |
| AlwaysOnTop | bool | `false` | Dane |  |
| MaxDistance | number | `500` | Dane | min 0; max 5000 |

### GuiObject : Instance
Element GUI · kategoria: GUI · ikona: `frame` · bazowa, open

### Frame : GuiObject
Frame · kategoria: GUI · ikona: `frame` · wstawialna

Rodzice: `ScreenGui`, `SurfaceGui`, `BillboardGui`, `GuiObject`

### TextLabel : GuiObject
TextLabel · kategoria: GUI · ikona: `text` · wstawialna

Rodzice: `ScreenGui`, `SurfaceGui`, `BillboardGui`, `GuiObject`

### TextButton : GuiObject
TextButton · kategoria: GUI · ikona: `button` · wstawialna

Rodzice: `ScreenGui`, `SurfaceGui`, `BillboardGui`, `GuiObject`

### TextBox : GuiObject
TextBox · kategoria: GUI · ikona: `text` · wstawialna

Rodzice: `ScreenGui`, `SurfaceGui`, `BillboardGui`, `GuiObject`

### ImageLabel : GuiObject
ImageLabel · kategoria: GUI · ikona: `image` · wstawialna

Rodzice: `ScreenGui`, `SurfaceGui`, `BillboardGui`, `GuiObject`

### ImageButton : GuiObject
ImageButton · kategoria: GUI · ikona: `button` · wstawialna

Rodzice: `ScreenGui`, `SurfaceGui`, `BillboardGui`, `GuiObject`

### ScrollingFrame : GuiObject
ScrollingFrame · kategoria: GUI · ikona: `scrolling` · wstawialna

Rodzice: `ScreenGui`, `SurfaceGui`, `BillboardGui`, `GuiObject`

### CanvasGroup : GuiObject
CanvasGroup · kategoria: GUI · ikona: `frame` · wstawialna

Rodzice: `ScreenGui`, `SurfaceGui`, `BillboardGui`, `GuiObject`

### ViewportFrame : GuiObject
ViewportFrame · kategoria: GUI · ikona: `frame` · wstawialna

Rodzice: `ScreenGui`, `SurfaceGui`, `BillboardGui`, `GuiObject`

### GuiModifier : Instance
Modyfikator GUI · kategoria: GUI · ikona: `frame` · bazowa, liść, open

### UICorner : GuiModifier
UICorner · kategoria: GUI · ikona: `frame` · wstawialna

Rodzice: `GuiObject`, `ScreenGui`, `SurfaceGui`, `BillboardGui`

### UIStroke : GuiModifier
UIStroke · kategoria: GUI · ikona: `frame` · wstawialna

Rodzice: `GuiObject`, `ScreenGui`, `SurfaceGui`, `BillboardGui`

### UIGradient : GuiModifier
UIGradient · kategoria: GUI · ikona: `frame` · wstawialna

Rodzice: `GuiObject`, `ScreenGui`, `SurfaceGui`, `BillboardGui`

### UIPadding : GuiModifier
UIPadding · kategoria: GUI · ikona: `frame` · wstawialna

Rodzice: `GuiObject`, `ScreenGui`, `SurfaceGui`, `BillboardGui`

### UIScale : GuiModifier
UIScale · kategoria: GUI · ikona: `frame` · wstawialna

Rodzice: `GuiObject`, `ScreenGui`, `SurfaceGui`, `BillboardGui`

### UIListLayout : GuiModifier
UIListLayout · kategoria: GUI · ikona: `frame` · wstawialna

Rodzice: `GuiObject`, `ScreenGui`, `SurfaceGui`, `BillboardGui`

### UIGridLayout : GuiModifier
UIGridLayout · kategoria: GUI · ikona: `frame` · wstawialna

Rodzice: `GuiObject`, `ScreenGui`, `SurfaceGui`, `BillboardGui`

### UIPageLayout : GuiModifier
UIPageLayout · kategoria: GUI · ikona: `frame` · wstawialna

Rodzice: `GuiObject`, `ScreenGui`, `SurfaceGui`, `BillboardGui`

### UITableLayout : GuiModifier
UITableLayout · kategoria: GUI · ikona: `frame` · wstawialna

Rodzice: `GuiObject`, `ScreenGui`, `SurfaceGui`, `BillboardGui`

### UIFlexItem : GuiModifier
UIFlexItem · kategoria: GUI · ikona: `frame` · wstawialna

Rodzice: `GuiObject`, `ScreenGui`, `SurfaceGui`, `BillboardGui`

### UIAspectRatioConstraint : GuiModifier
UIAspectRatioConstraint · kategoria: GUI · ikona: `frame` · wstawialna

Rodzice: `GuiObject`, `ScreenGui`, `SurfaceGui`, `BillboardGui`

### UISizeConstraint : GuiModifier
UISizeConstraint · kategoria: GUI · ikona: `frame` · wstawialna

Rodzice: `GuiObject`, `ScreenGui`, `SurfaceGui`, `BillboardGui`

### UITextSizeConstraint : GuiModifier
UITextSizeConstraint · kategoria: GUI · ikona: `frame` · wstawialna

Rodzice: `GuiObject`, `ScreenGui`, `SurfaceGui`, `BillboardGui`

### UIShadow : GuiModifier
UIShadow · kategoria: GUI · ikona: `frame` · wstawialna

Rodzice: `GuiObject`, `ScreenGui`, `SurfaceGui`, `BillboardGui`

### UIBlur : GuiModifier
UIBlur · kategoria: GUI · ikona: `frame` · wstawialna

Rodzice: `GuiObject`, `ScreenGui`, `SurfaceGui`, `BillboardGui`

### UIPattern : GuiModifier
UIPattern · kategoria: GUI · ikona: `frame` · wstawialna

Rodzice: `GuiObject`, `ScreenGui`, `SurfaceGui`, `BillboardGui`

### UIState : GuiModifier
UIState · kategoria: GUI · ikona: `frame` · wstawialna

Rodzice: `GuiObject`, `ScreenGui`, `SurfaceGui`, `BillboardGui`

### UIAnimation : GuiModifier
UIAnimation · kategoria: GUI · ikona: `frame` · wstawialna

Rodzice: `GuiObject`, `ScreenGui`, `SurfaceGui`, `BillboardGui`

### UISound : GuiModifier
UISound · kategoria: GUI · ikona: `frame` · wstawialna

Rodzice: `GuiObject`, `ScreenGui`, `SurfaceGui`, `BillboardGui`

