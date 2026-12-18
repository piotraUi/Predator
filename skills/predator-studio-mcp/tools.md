<!-- Plik wygenerowany przez scripts/build-skills.ts - nie edytuj ręcznie -->

# Narzędzia MCP Studia Predatora

Tyle narzędzi widzisz po połączeniu z serwerem MCP aplikacji. Wspólne nazwy gier 3D i 2D (get_overview, run_test, show_to_user) działają zależnie od tego, co jest otwarte w Studio.

## studio_info

Tells what is open in Predator Studio right now: mode (3d or 2d), game name, and the current state (selection, camera focus, counts). Call this FIRST. If nothing is open it says so - ask the user to open a game in Studio.

Bez parametrów.

## lua_api_reference

Returns the complete list of Lua functions available to game scripts, grouped by topic (events, players, parts, GUI, sound, saving, voxels...). Use mode '3d' or '2d'. ALWAYS check it before writing a script - functions that are not listed do not exist.

Parametry:
  - `mode`: string [3d|2d] — 
  - `topic`: string — Optional: only this group, e.g. 'Gracze' or 'Okienka (GUI)'

## world_get

Escape hatch: read ANY part of the raw game data (the world JSON) by path, e.g. 'terrain', 'sounds', 'products', 'characters', 'animations', 'badges', 'world2d.physics', 'guis.0.elements'. Dotted path or array; numbers index arrays. Without a path returns the top-level keys with sizes. Big arrays/long strings are shortened (use limit/offset/depth). Use the dedicated tools when one exists.

Parametry:
  - `path`: string — Dotted path, e.g. 'world2d.levels.0.instances'
  - `depth`: integer — How deep to expand objects (default 3)
  - `limit`: integer — Max array items (default 40)
  - `offset`: integer — Array start index (default 0)

## world_patch

Escape hatch: change ANY part of the raw game data. Ops are applied in order on a copy, validated, then applied to the open game (undoable with Ctrl+Z). op: set (value at path), delete (remove key / array item), push (append value to an array). Use this for things that have no dedicated tool (sounds, products, terrain, characters, animations, physics...). Parts/instances/scripts/GUIs: prefer the dedicated tools - direct edits of 'parts' do not redraw the 3D view until the game is reopened.

Parametry:
  - `ops` (wymagane): array — 

## save_game

Marks the game as changed and saves it (autosave / write to the file or server the game was opened from).

Bez parametrów.

## wn_docs

Documentation of the NEW 2D engine (Waternelo, WaterScript .wl). topic: 'overview', 'format' (project.json, scenes, entities, tilemaps, clips) or 'script' (language, game API, network, effects). READ 'script' and 'format' before writing files - functions that are not listed do not exist.

Parametry:
  - `topic` (wymagane): string [overview|format|script] — 

## wn_list_files

Lists the files of the open Waternelo (2D engine) game: project.json, scenes/*.scene.json, scripts/*.wl, assets. Call it first for a Waternelo game.

Bez parametrów.

## wn_read_file

Reads one file of the open Waternelo game. Text files (.wl, .json) come back as text; PNG images come back as an attached image.

Parametry:
  - `path` (wymagane): string — e.g. 'scripts/player.wl' or 'scenes/main.scene.json'

## wn_write_file

Creates or replaces a file in the open Waternelo game (the editor reloads the project, the user can keep editing; changes autosave). Text files by default (.wl, .json - JSON is validated). For PNG/audio/fonts pass encoding 'base64'. Always run wn_check afterwards.

Parametry:
  - `path` (wymagane): string — 
  - `content` (wymagane): string — 
  - `encoding`: string [utf8|base64] — 

## wn_delete_file

Deletes a file from the open Waternelo game (not project.json).

Parametry:
  - `path` (wymagane): string — 

## wn_check

Checks the open Waternelo project without running it: JSON and scene errors, missing files and assets, script syntax and names that are not defined anywhere (typos). Returns diagnostics with file and line. Run it after every batch of changes and fix every error.

Bez parametrów.

## wn_run

Runs the open Waternelo game headless for N frames (60 per second) with scripted input and returns the log (print output and script errors), the final scene state and a SCREENSHOT of the last frame. inputs: [{from, to, keys: ['right','space'], mouse: [x, y], down: true}] - frames from..to hold these keys. Use it to verify movement, collisions, scoring and how the game looks.

Parametry:
  - `frames`: integer — How many frames to run (default 120, max 1800)
  - `inputs`: array — 
  - `scene`: string — Scene to start in (default: the start scene)
  - `screenshot`: boolean — Attach a screenshot (default true)

## read_skill

Read an expert guide for the task BEFORE doing it (once per conversation for each skill): predator-game-design (planning a whole game or making it more fun); predator-3d-building (building anything from parts); predator-map-design (maps, areas, sky and atmosphere); predator-gui-design (menus, HUD, shops, windows: Roblox-style UI tree, theme kits, components, render_gui review); predator-characters-animations (custom characters, animations and emotes, music and sounds, shop products, terrain, weather); predator-lua-scripting (writing or fixing Lua scripts, NPCs and bots); predator-game-templates (ready, tested scripts for common mechanics (obby, tycoon, rounds...)); predator-testing-debugging (testing with run_test and fixing errors); predator-2d-games (2D games in the OLD Lua 2D engine (existing games)); predator-waternelo (NEW 2D engine (Waternelo, WaterScript .wl): entry point and workflow - use for every new 2D game); predator-waternelo-script (writing and fixing WaterScript (.wl) scripts); predator-waternelo-scenes (Waternelo scenes, objects, physics, GUI, recipes for platformer / top-down / shooter / menu); predator-waternelo-testing (testing Waternelo games: wn_check, wn_run with scripted input and screenshots).

Parametry:
  - `name` (wymagane): string [predator-game-design|predator-3d-building|predator-map-design|predator-gui-design|predator-characters-animations|predator-lua-scripting|predator-game-templates|predator-testing-debugging|predator-2d-games|predator-waternelo|predator-waternelo-script|predator-waternelo-scenes|predator-waternelo-testing] — Skill name

## get_overview

[3D game] Summary of the whole 3D game: places, part counts and extents, spawn, scripts, GUIs, tools, characters, sounds, settings, the camera focus point and the user's selection. Call this first.
[2D game] Summary of the whole 2D game: levels (size, instance counts, settings), objects (kind, role, solid, size, animations), characters, image/sound assets, physics, scripts, GUIs, the level open in the editor, the visible area and the selection. Call this first.

Bez parametrów.

## list_examples

List the library of VERIFIED EXAMPLE BUILDINGS (houses, castles, towers, trees, vehicles, furniture, playground, obby, arena, maze, skyscraper, school, ...). Each has an id, names, footprint and part count. Use it to find which examples to study before you build something.

Bez parametrów.

## get_example

Study verified, well-built examples: returns the full part list (shape|name|x|y|z|sx|sy|sz|#color|options per line, LOCAL coordinates: center of the building at x=0,z=0, ground at y=0, the front/door faces -Z) of 1-3 example buildings. Call it BEFORE building a structure and learn HOW they are built (proportions, wall thickness, openings, roof construction, trim, details, color palette, nothing floating, parts touching but not overlapping). Then build your OWN original design of that quality with create_parts (use `origin` to place local coordinates in the world). Do not copy blindly unless the user asks for exactly that.

Parametry:
  - `ids` (wymagane): array — 1-3 example ids, e.g. the closest to what you will build
  - `seed`: integer — Optional: different seed = a different variant of the same example

## find_parts

List parts (id, name, kind, shape, position, size, rotation, color...). Use filters - games can have thousands of parts.

Parametry:
  - `name`: string — Exact name or part of the name (case-insensitive)
  - `kind`: string — Only this kind
  - `near`: object — 
  - `selected`: boolean — Only the parts the user selected in Studio
  - `place`: string — Place name (default: the place open in the editor)
  - `limit`: integer — Max results (default 80, max 300)

## list_toolbox

List the ready-made models of the Studio Toolbox (cars, boats, planes, houses, villas, trees, furniture, city and fantasy objects, obby pieces...). Names are in Polish. Use before insert_model.

Parametry:
  - `search`: string — Filter by name or category, e.g. "drzewo", "Pojazdy"

## insert_model

Insert a ready Toolbox model into the 3D game - the same as clicking it in the Toolbox: one grouped model, with its behavior (driving, coin, finish...). Prefer this over building the same thing from parts by hand.

Parametry:
  - `model` (wymagane): string — Model id from list_toolbox, e.g. "Natura/tree"
  - `x` (wymagane): number — World X of the model center
  - `z` (wymagane): number — World Z of the model center
  - `y`: number — Ground height under it (default 0 = the top of the floor)
  - `yaw`: number — Rotation around Y in degrees
  - `scale`: number — Size multiplier, whole model in every direction (default 1)
  - `name`: string — Name for the model (default: its Toolbox name)
  - `place`: string — Place name (default: the place open in the editor)

## create_parts

Create parts (blocks). Coordinates: Y is up, 1 unit ≈ 1 stud; a player is 5.2 tall and 2 wide, walks 16 units/s, jumps ~6 units high and ~8 units far. The floor (Podłoże) top is usually at y=0. Build near the camera focus point from get_overview unless asked otherwise. Give related parts the same model_name to make one movable model.

Parametry:
  - `parts` (wymagane): array — Parts to create (max 400 per call)
  - `model_name`: string — Optional: group these parts into one model (they move/copy together)
  - `place`: string — Place name (default: the place open in the editor)
  - `origin`: object — Optional: your part coordinates are LOCAL (building center at 0,0, ground y=0); they are moved to origin.x/z, rotated by yaw and lifted by y for you. Saves you doing the math.

## update_parts

Change parts. Each change targets one part by id, or all parts with an exact name.

Parametry:
  - `changes` (wymagane): array — Changes

## union_parts

Roblox Union / Negate: merge parts into one solid mesh part; parts with negate=true cut holes (doors, windows, tunnels, arches). The originals are replaced by the new part (one color: the first solid part).

Parametry:
  - `ids`: array — Part ids
  - `names`: array — Exact names
  - `name`: string — Name of the new part

## delete_parts

Delete parts by id and/or exact name.

Parametry:
  - `ids`: array — Part ids
  - `names`: array — Exact names

## game_settings

Change game settings. Only given fields change.

Parametry:
  - `skyColor`: string — Sky color #rrggbb (when skybox is empty)
  - `skybox`: string — Ready sky: day, cloudy, sunset, dawn, night, aurora, space, storm, candy, hell; empty = plain color
  - `gravity`: number — Gravity (normal 196.2)
  - `pvp`: boolean — Players can hurt each other with weapons
  - `genre`: string [obby|tycoon|horror|adventure|roleplay|fight|race|minigames|puzzle|hangout|other] — Category
  - `brightness`: number — Light 0.05-1
  - `fog`: number — Fog distance (0 = none)
  - `flashlight`: boolean — Players have a flashlight
  - `player_character`: string — All players look like this character (name); empty = own avatar
  - `hour`: number — Time of day 0-24 (12 = noon, 0 = midnight)
  - `cycle`: number — Seconds for a full day (0 = time stands still)
  - `weather`: string [clear|rain|snow|storm] — Weather
  - `wind`: number — Wind 0-1 (sways trees and grass, pushes rain)
  - `trees`: number — Tree density on the terrain 0-1
  - `grass`: boolean — Grass on grassy terrain
  - `flicker`: boolean — The player's flashlight flickers (horror)
  - `gore`: boolean — Blood splatters after hits
  - `gore_style`: string [cartoon|realistic] — Blood look when gore is on: cartoon (default) or realistic (very realistic: sprays, wall splatter, big dark pools)

## manage_place

Places are separate maps of one game (Lobby, Arena, Menu). Each has its own server; players move with teleportToPlace(player, "Name") or a GUI button with action place.

Parametry:
  - `action` (wymagane): string [create|update|delete|open_in_editor] — What to do
  - `name` (wymagane): string — Place name (main place: "Główne miejsce")
  - `new_name`: string — update: rename
  - `gui_only`: boolean — Place only for GUI (menu): no player character
  - `skyColor`: string — Sky color #rrggbb
  - `start`: boolean — Players start in this place

## save_tool

Create or update a tool / weapon / item (by name) that players hold (like a Roblox Tool). Look: a ready `model`, or your own model built from `parts` (like parts inside a Tool in Roblox Studio; overrides model). Hand frame: (0,0,0) = Handle (the grip in the hand), +y up, -z forward (blade / barrel / where shots go), +x left; units like the character (arm 1×2×1, a can ≈ 0.55×0.9). `anim` = character move when used (drink = cup/can to mouth, eat = bites). `uses` = consumable: disappears after that many uses (server-side). Pass parts: [] to go back to the ready model.

Parametry:
  - `name` (wymagane): string — Tool name
  - `type`: string [melee|ranged|heal|boost|custom] — Type (custom = only scripts react, via onToolUse)
  - `model`: string [sword|axe|hammer|pistol|rifle|blaster|wand|medkit|potion|coffee|phone] — Ready look (used when there are no parts)
  - `color`: string — #rrggbb
  - `damage`: number — 0-100
  - `range`: number — 1-500
  - `cooldown`: number — Seconds 0.1-30
  - `heal`: number — heal: HP 0-100
  - `boost`: number — boost: seconds 0-30
  - `starter`: boolean — Every player has it from the start
  - `parts`: array — Own model from parts (max 40), positions relative to the grip
  - `tip`: array — Barrel end / blade tip [x, y, z] in the hand frame (ranged: shots start here); default = front of the model
  - `anim`: string [auto|swing|shoot|use|drink|eat|none] — Character move when used (auto = by type)
  - `uses`: integer — Consumable: uses before it disappears (1-999); 0 = unlimited
  - `icon`: string — Hotbar icon: one emoji

## save_badge

Create or update a badge (by name). trigger join = for joining; script = given by awardBadge(player, name).

Parametry:
  - `name` (wymagane): string — Name
  - `description`: string — Description
  - `icon`: string — One emoji
  - `trigger`: string [join|script] — When
  - `reward`: integer — Coins 0-25

## save_character

Create or update a custom character (by name): colors, scale and accessories (hats, horns, wings, tails, armor, backpacks...). Use it for NPCs, monsters, pets, heroes and for the look of all players (game_settings player_character). Read the skill predator-characters-animations first.

Parametry:
  - `name` (wymagane): string — Character name
  - `scale`: number — Whole character size 0.3-3 (the hitbox scales too). Default 1
  - `look`: object — Colors and clothing; give only what you want to change
  - `accessories`: array — Accessories (max 40). When given they REPLACE the existing ones; omit to keep them

## delete_character

Delete a character (NPCs using it fall back to the default look).

Parametry:
  - `name` (wymagane): string — Character name

## save_animation

Create or update a body animation (by name) from keyframe poses. Play it with playAnimation(player, name), npcAnimation(part, name) or as an emote players pick from the emote menu. Read the skill predator-characters-animations for rotation directions and ready recipes.

Parametry:
  - `name` (wymagane): string — Animation name
  - `duration`: number — Length in seconds 0.1-60
  - `loop`: boolean — Repeats (idle, dance). Default false
  - `smooth`: boolean — Eased transitions between keyframes (default true)
  - `emote`: boolean — Show in the in-game emote menu
  - `priority`: number — 0-3 (default 2). Below 2 the animation sits UNDER tool swings/shots (e.g. a walk-bob while holding a sword); 2-3 override them
  - `speed`: number — Playback speed 0.25-4 (default 1)
  - `weight`: number — 0-1 (default 1): how strongly it overrides the walk/idle pose; 0.5 blends half-and-half
  - `mask`: array — Only these joints move (e.g. ["leftArm","rightArm"] = wave while walking); default = joints that have keyframes
  - `keyframes` (wymagane): array — Poses in time order (max 120). A joint left out stays at rest [0,0,0]

## delete_animation

Delete an animation.

Parametry:
  - `name` (wymagane): string — Animation name

## list_sound_library

List ready music and sounds you can add with save_sound (id, name, mood, author).

Parametry:
  - `search`: string — Filter by name or mood, e.g. "horror", "wesoło"

## save_sound

Add or update a game sound / music (by name). Use library (id from list_sound_library) for ready tracks - the author credit is filled in. Play it with playSound / setMusic in scripts; playing + looping makes background music.

Parametry:
  - `name` (wymagane): string — Sound name used by scripts
  - `library`: string — Id from list_sound_library
  - `url`: string — Or: your own https link to an audio file
  - `volume`: number — 0-1 (default 0.8)
  - `playing`: boolean — Plays from the start of the game (background music)
  - `looping`: boolean — Repeats
  - `speed`: number — Playback speed 0.25-4
  - `credit`: string — Author / source line (shown in the game credits)

## delete_sound

Delete a sound.

Parametry:
  - `name` (wymagane): string — Sound name

## save_product

Create or update a shop product (by name) bought with Predator coins: a pass (bought once, e.g. VIP) or a repeatable item. Sell it from a script: promptPurchase(player, name), reward in onPurchase.

Parametry:
  - `name` (wymagane): string — Product name
  - `description`: string — Short description
  - `icon`: string — One emoji
  - `price`: integer — Price in coins 1-1000
  - `kind`: string [pass|item] — pass = once, item = repeatable

## delete_product

Delete a shop product.

Parametry:
  - `name` (wymagane): string — Product name

## delete_tool

Delete a tool / weapon.

Parametry:
  - `name` (wymagane): string — Tool name

## delete_badge

Delete a badge.

Parametry:
  - `name` (wymagane): string — Badge name

## generate_terrain

Generate a landscape (hills, mountains, island, canyon...) painted with grass, sand, rock and snow by height, with water. It replaces the existing terrain. Players walk on it; parts can stand on it. Then put the spawn on the ground (y of the terrain).

Parametry:
  - `style`: string [hills|mountains|island|canyon|lava|flat] — Landscape type
  - `size`: integer — Width in cells (8-256, default 128)
  - `cell`: number — Cell size in units 1-16 (default 4): world width = size * cell
  - `height`: number — Maximum height in units (default 40)
  - `seed`: integer — Different number = different landscape
  - `water`: number — Water level (a lake / sea); omit for none. Islands default to 2
  - `center_x`: number — World X of the middle (default 0)
  - `center_z`: number — World Z of the middle (default 0)

## clear_terrain

Remove the terrain completely.

Bez parametrów.

## clone_parts

Copy parts (or a whole model) one or many times with an offset each time: fences, rows of lamps, stairs, rings of pillars, streets of houses. The copies keep their group (a copied model becomes new separate models).

Parametry:
  - `ids`: array — Part ids to copy
  - `names`: array — Or exact part names
  - `model`: string — Or: a model (group) name given with model_name / insert_model
  - `count` (wymagane): integer — How many copies (1-100)
  - `dx`: number — Offset of each copy along X
  - `dy`: number — Offset along Y
  - `dz`: number — Offset along Z
  - `yaw_step`: number — Rotate each next copy around the original center by this many degrees (rings: 360 / count)
  - `pivot`: object — Point to rotate around for yaw_step (default: center of the copied parts)

## group_parts

Group parts into one model so they select, move, scale and copy together (Ctrl+G). With ungroup=true the model is split again.

Parametry:
  - `ids`: array — Part ids
  - `names`: array — Exact part names
  - `model`: string — Model (group) name to ungroup
  - `ungroup`: boolean — Split instead of group

## move_model

Move, rotate and scale a whole model / set of parts as one (like the Studio gizmo).

Parametry:
  - `ids`: array — Part ids
  - `names`: array — Exact part names
  - `model`: string — Model (group) name
  - `dx`: number — Move X
  - `dy`: number — Move Y
  - `dz`: number — Move Z
  - `yaw`: number — Rotate around Y (degrees) around the center of the set
  - `scale`: number — Scale the whole set around its center, every direction

## read_script

Read the Lua source of a script.

Parametry:
  - `name` (wymagane): string — Script name

## write_script

Create a Lua script or replace the source of an existing one (same name). The source is syntax-checked; on error nothing is saved and you get the error - fix it and call again. Prefer several small focused scripts over one huge one.

Parametry:
  - `name` (wymagane): string — Script name
  - `source` (wymagane): string — Full Lua source
  - `place`: string — 3D games with places: place name where it runs, or "*" for everywhere. Empty = main place.
  - `enabled`: boolean — Enabled (default true)

## delete_script

Delete a script.

Parametry:
  - `name` (wymagane): string — Script name

## get_gui

Read a GUI: name, theme, and its tree as nested nodes (cls, name, props, children) - UI modifiers such as UICorner are children too. Edit it and save again with save_gui(tree).

Parametry:
  - `name` (wymagane): string — GUI name

## save_gui

Create a GUI (Roblox-style UI tree) or replace one with the same name. HOW TO MAKE IT LOOK GOOD (read_skill predator-gui-design first): choose the theme by the game's mood, a layout recipe per screen (HUD by genre, shop, scoreboard, two-column menu - not just a centred box with a title and three buttons) and design:true (1280x720 reference, scales to phones). Pick ONE theme (neon, candy, glass, clean, fantasy, scifi, cartoon, mono, forest, pixel) and use ready components (component: window/button/toggle/slider/progress/health/counter/hotbar/inventory/shop-card/toast/dialog/menu...) plus bg/fg theme roles - everything matches and recolors with the theme. Use Scale sizes with offsets (UDim2 [xs,xo,ys,yo]), AnchorPoint, UIListLayout/Grid for stacking (never hand-place rows), UICorner, UIStroke, shadows, icons instead of emoji, hover/pressed states, anim show (Pop/SlideUp/Fade). Then ALWAYS call render_gui to look at the result and fix what is cramped, overlapping or off-screen. Scripts control it: showGui/hideGui/toggleGui(player, name), setGuiText(player, gui, elementName, text), onGuiClick(function(player, gui, button) end) or StarterGui.Menu.Okno.Przycisk.Activated:Connect(...), toggles/sliders: .Changed:Connect(function(player, value) end), .Value.

Parametry:
  - `name` (wymagane): string — GUI name (for showGui / hideGui)
  - `theme`: string [neon|candy|glass|clean|fantasy|scifi|cartoon|mono|forest|pixel] — Style kit applied to roles and components
  - `open`: boolean — Visible from the start (or when entering its level/place)
  - `modal`: boolean — Dims and pauses the game underneath (menus, shops); add a full-screen dim Frame yourself or use component dialog
  - `where`: string — Only on this 2D level / 3D place (name). Empty = everywhere.
  - `design`: boolean — Pixel offsets scale with the screen like the old 1280x720 design (default false = real pixels, like Roblox)
  - `tree`: array — Root nodes of the GUI (drawn in order, later = on top)
  - `styles`: array — Optional style sheet (set Tags: "tag" in props_json of elements)
  - `elements`: array — LEGACY simple elements in % of the screen - prefer tree; they are converted to a tree automatically

## delete_gui

Delete a GUI.

Parametry:
  - `name` (wymagane): string — GUI name

## render_gui

Take a screenshot of a GUI exactly as players see it (real renderer, theme, fonts, icons) so you can check layout, spacing, overlaps, readability and polish, then fix with save_gui. Use device phone (844x390), tablet (1024x768), desktop (1280x720). MANDATORY after every save_gui: render phone AND desktop, LOOK at the image (empty areas, uneven margins, tiny or clipped text, low contrast, elements touching the edge or Predator's own UI, buttons that look alike, everything the same size), read layout_warnings, fix, render again. Stop only when you would be happy to show it to a player (usually 2-4 rounds). Skip the backdrop argument unless the GUI is meant for a dark or light scene.

Parametry:
  - `name` (wymagane): string — GUI name
  - `device`: string [phone|tablet|desktop] — Screen size
  - `width`: integer — Custom width px (200-2000)
  - `height`: integer — Custom height px (200-1200)
  - `backdrop`: string [game|dark|light] — Background behind the GUI

## list_gui_components

List ready-made GUI components, theme kits, built-in icon names, fonts and the property reference for the GUI system. Call it before building a GUI.

Parametry:
  - `topic`: string — Optional: components, themes, icons, fonts, properties, modifiers, behaviors

## generate_image

Generate a picture with AI (Nano Banana on Vertex AI). Costs the user coins, so call it only when the user wants a new picture (logo, background, texture, character art, icon, poster) - never for tests. The result is added to the chat as attached image #N: use it right away as image_attachment (GUI image element, object look, tile) or just show it. Write the prompt in English, concrete: subject, style, colors, background (e.g. 'flat transparent-looking white background' for sprites).

Parametry:
  - `prompt` (wymagane): string — What to draw, in English, one or two sentences
  - `aspect`: string [1:1|16:9|9:16|4:3|3:4] — Shape of the picture
  - `reference_attachment`: integer — Optional: redraw / edit this attached image (1-based index)

## generate_video

Generate a short video clip (4-8 s, with sound) with AI (Veo 3.1 on Vertex AI). Takes 1-3 minutes and costs the user many coins, so call it only when the user clearly asks for a video / trailer / animation clip. The video is shown to the user in the chat (they can download it); games cannot play videos, so do not try to put it into the game.

Parametry:
  - `prompt` (wymagane): string — What happens in the video, in English: scene, camera, action, mood
  - `aspect`: string [16:9|9:16] — Shape
  - `seconds`: integer — Length: 4, 6 or 8
  - `audio`: boolean — Generate sound (default true)
  - `reference_attachment`: integer — Optional: start from this attached image (1-based index)

## run_test

[3D game] Run the game in a headless simulation (current editor place, with your unsaved changes) and report chat messages, script errors, prints, GUI changes, teleports, scores and badges. Use it to verify scripts you wrote. Players spawn on the spawn part.
[2D game] Run the 2D game in a headless simulation (with your unsaved changes) and report chat messages, script errors, prints, level changes and GUI changes. Players start on the start level.

Parametry:
  - `seconds`: number — 1-60, default 10
  - `players`: integer — 1-3
  - `actions`: array — What players do

## show_to_user

[3D game] Point the editor camera at something and select it so the user sees your work.
[2D game] Open a level and select instances so the user sees your work.

Parametry:
  - `ids`: array — Instance ids
  - `name`: string — Or: exact part name
  - `x`: number — Or: point X
  - `y`: number — Y
  - `z`: number — Z
  - `level`: string — Level name

## find_instances

List object instances on a level (id, object, x, y, w, h, layer, angle...).

Parametry:
  - `level`: string — Level name (default: open level)
  - `obj`: string — Only instances of this object (name)
  - `area`: object — 
  - `selected`: boolean — Only the user's selection
  - `limit`: integer — Max (default 100, max 400)

## save_objects

Create objects (types of things to place) or update existing ones with the same name. A new object needs a look: image, image_attachment or draw (except hidden zones and text/light).

Parametry:
  - `objects` (wymagane): array — Objects

## delete_objects

Delete objects (and all their instances) by name.

Parametry:
  - `names` (wymagane): array — Object names

## place_instances

Place objects on a level. Platformer: the player is about 32x48 px, jumps up to ~200 px high and ~250 px far with default physics (keep gaps ≤ 180 px and steps ≤ 130 px to be safe). Ground usually: tiled solid object stretched wide.

Parametry:
  - `level`: string — Level name (default: open level)
  - `items` (wymagane): array — Instances (max 500 per call)

## update_instances

Change or move instances by id.

Parametry:
  - `level`: string — Level name (default: open level)
  - `changes` (wymagane): array — Changes

## delete_instances

Delete instances by id, or all instances of an object on a level.

Parametry:
  - `level`: string — Level name (default: open level)
  - `ids`: array — Instance ids
  - `obj`: string — Or: object name

## manage_level

Create, change, delete or open a level. Only given fields change.

Parametry:
  - `action` (wymagane): string [create|update|delete|open_in_editor|set_start] — What to do
  - `name` (wymagane): string — Level name
  - `new_name`: string — update: rename
  - `background`: string — Background color #rrggbb
  - `zoom`: number — View zoom (2 = pixels twice as big)
  - `kill_y`: number — Falling below this Y kills (very large = off)
  - `menu`: boolean — Menu level: no player character, fixed camera (title screens, GUI levels)
  - `top_down`: boolean — Top-down RPG view: no gravity, 4-direction movement
  - `ambient`: string — Darkness color #rrggbb (lights brighten); empty = off
  - `restart_on_death`: boolean — Death without checkpoint restarts the level
  - `selectable`: boolean — Can be chosen from the game menu
  - `add_spawn`: boolean — create: add a spawn point at x=40,y=100 (default true)

## physics

Change platformer physics (only given fields).

Parametry:
  - `gravity`: number — px/s² (default 525)
  - `jumpSpeed`: number — px/s
  - `maxSpeed`: number — px/s
  - `acceleration`: number — 
  - `deceleration`: number — 
  - `maxFallSpeed`: number — 
  - `ladderSpeed`: number —
