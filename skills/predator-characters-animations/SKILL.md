---
name: predator-characters-animations
description: Making characters (looks, scale, accessories like hats, wings, tails, armor), animations (keyframe poses of head, torso, arms and legs: idle, dance, attack, emotes), custom held items and tools built from parts like a Roblox Tool (food, drinks, weapons, with drink / eat / swing animations and consumable uses), sounds and music, the shop (products), badges, terrain and weather in Predator 3D with the save_character, save_animation, save_tool, save_sound, save_product, generate_terrain and game_settings tools. Use when the user wants a custom character, NPC look, monster, pet, emote, dance, attack animation, a custom item or weapon, music, a shop or a landscape.
---

# Characters, animations, sound, shop and terrain

Tools: `save_character` / `delete_character`, `save_animation` / `delete_animation`, `list_sound_library` / `save_sound`, `save_product`, `save_badge`, `generate_terrain`, `game_settings` (sky, light, weather, time of day, trees). Create things first, then connect them with parts (`kind=npc` + `character`) and scripts (`setCharacter`, `playAnimation`, `npcAnimation`, `playSound`, `setMusic`).

## The body (units; feet at y = 0, 1 stud ≈ 1 unit)

| part | size (x,y,z) | center above feet | pivot |
|---|---|---|---|
| leftLeg / rightLeg | 1 × 2 × 1 | y 1 (x ±0.5) | top of the leg, y 2 |
| torso | 2 × 2 × 1 | y 3 | waist, y 2 |
| leftArm / rightArm | 1 × 2 × 1 | y 3 (x ±1.5) | shoulder, y 4 |
| head | ≈ 1.2 cube | y 4.6 | neck, y 4 |

Accessory `x, y, z` are relative to the CENTER of its `joint` (the joint's body part), `sx, sy, sz` is its size, `rx, ry, rz` rotate it. +x is the character's left, +y up, -z the front (the character faces -z), +z the back. An accessory follows the joint when it animates.

## Characters

`save_character { name, scale, look, accessories }`
- `scale` 0.3 - 3 (the whole character AND its hitbox; 2 = a giant, 0.5 = a kid or a pet).
- `look`: `head, torso, arms, legs` = `#rrggbb` skin/clothes colors; `face` (e.g. smile), `hair` (id like hair-short, hair-spiky, hair-afro, hair-mohawk or none) + `hairColor`, `hat`, `shirt`, `pants`, `back`, `neck` ("none" = nothing). Unknown ids fall back to none - colors always work, so style a character mostly with colors + accessories.
- `accessories` (max 40): simple colored shapes (box, sphere, cylinder, wedge). Build ideas (joint: x,y,z / size):
  - **Top hat** (head): brim cylinder `0,0.65,0 / 1.8,0.12,1.8`, crown cylinder `0,1.2,0 / 1.1,1,1.1`.
  - **Crown** (head): gold box `0,0.75,0 / 1.3,0.3,1.3` + three small gold wedges/boxes on top.
  - **Horns** (head): two red wedges `±0.5,0.8,0 / 0.25,0.7,0.25`, rz ±15.
  - **Cat / bunny ears** (head): two boxes `±0.4,0.95,0 / 0.3,0.7,0.2`.
  - **Wings** (torso): two thin wide boxes `±1.6,0.6,0.7 / 2.2,0.15,1.4`, rz ±25 (white = angel, dark red = demon).
  - **Backpack** (torso): `0,0.2,0.85 / 1.4,1.5,0.6`.
  - **Tail** (torso): chain of 3 small boxes going down and back `0,-0.8,0.6`, `0,-1.2,0.9`...
  - **Armor** (torso / arms / legs): slightly bigger gray `metal` boxes over the body part (e.g. torso `0,0,0 / 2.2,2.1,1.2`).
  - **Robot / mech**: metal-gray body colors + neon eyes (small `neon` boxes on the head front, z = -0.62).
  - **Sword on the back** (torso): long thin box rotated rz 45.
- A zombie = green skin, torn dark clothes, arms colors; a skeleton = white everything + black eye boxes; a pirate = hat + beard (dark box under the head).
- Use the character: NPC part `kind=npc, character="Name"` (+ `npcHp`, `respawn`), all players via `game_settings player_character`, or by script `setCharacter(player, "Name")` / `chooseCharacter`.

## Animations

`save_animation { name, duration, loop, smooth, emote, keyframes }` - each keyframe `{ t, y, head, torso, leftArm, rightArm, leftLeg, rightLeg }`; each joint is `[x, y, z]` rotation in degrees, missing = 0. `y` lifts the whole body (jump +1.5, sit -1.6).

Rotation conventions (verified):
- **Arms** `[x,0,0]`: positive swings the arm forward/up (`[170,0,0]` = straight up, `[90,0,0]` = forward like a zombie, `[-60,0,0]` = back). `z` spreads the arm sideways (`rightArm [0,0,-80]` = out to the right side, `leftArm [0,0,80]` = out to the left).
- **Legs** `[x,0,0]`: positive = leg forward (kick), negative = back. `[90,0,0]` = sitting leg.
- **Torso** `[x,y,z]` (turns the whole body around the feet): NEGATIVE x leans/bows forward, positive x leans back, y twists, z leans sideways. **Head**: negative x looks down (nod), positive x looks up, y turns, z tilts. (Arms and legs are the other way round: positive x = forward.)
- Keyframes between times are blended; `smooth=true` eases them. A looping animation blends from the last key back to the first, so put the loop's start pose at t=0 and do not repeat it at the end.

Recipes (copy and tweak):
- **Idle breathing** (loop, 2 s): t0 empty; t1 `y:0.1, leftArm [4,0,6], rightArm [4,0,-6], head [3,0,0]`.
- **Wave** (loop, 1.2 s, emote): t0 `rightArm [170,0,-20]`, t0.3 `rightArm [170,0,-50]`, t0.6 as t0, t0.9 as t0.3.
- **Dance** (loop, 1.6 s, emote): alternate arms up `[160,0,±30]`, torso twist `[0,±20,0]`, `y` 0 / 0.2, legs `[20,0,0]` on the beat.
- **Sword attack** (no loop, 0.5 s): t0 `rightArm [150,0,-20], torso [0,25,0]`; t0.2 `rightArm [10,0,0], torso [15,-35,0]`; t0.5 empty.
- **Punch**: `rightArm [90,0,0], torso [0,-20,0]` held 0.15 s then back.
- **Zombie walk** (loop): both arms `[90,0,0]`, legs alternate `[±30,0,0]`, torso `[-10,0,0]`, head `[0,0,8]`.
- **Sit**: legs `[90,0,0]`, arms `[30,0,0]`, `y:-1.6`. **Crouch**: legs `[60,0,0]`, torso `[-25,0,0]`, `y:-0.8`.
- **Victory**: both arms `[170,0,±25]`, `y:0.4`, head `[10,0,0]`. **Lying on the back**: torso `[80,0,0]`, arms `[0,0,0]`.
- Emote (`emote=true`) animations appear in the in-game emote menu. Play from scripts: `playAnimation(player, "Name")`, NPCs: `npcAnimation("PartName", "Name")`. Replace walking: `setPlayerAnimation(player, "walk", "Zombie walk")`.
- **Built-in anime pack** (works in every 3D game without `save_animation`, players only): `playAnimation(player, "Anime: Dash")`. Names: `Anime: poza startowa`, `Anime: start lotu`, `Anime: gotowość do walki` (loop), `Anime: dash` (loop), `Anime: seria ciosów`, `Anime: blok`, `Anime: unik`, `Anime: wymiana ciosów`, `Anime: wyciągnięcie młota`, `Anime: zamach młotem`, `Anime: uderzenie młotem`, `Anime: reakcja na trafienie`, `Anime: patrzy na ręce i nogi`, `Anime: salut na pożegnanie`, `Anime: ukłon na pożegnanie`, `Anime: machanie (wolna ręka)`, `Anime: kopnięcie`, `Anime: rzut (mołotow)`, `Anime: śmiech`, `Anime: pokazuje palcem i się śmieje`, `Anime: patrzy w panel` (loop), `Anime: klika w panel`, `Anime: łapie`, `Anime: przytrzymuje na podłodze` (loop), `Anime: przytrzymany - leży i się wyrywa` (loop, lying on the back ON the floor), `Anime: odrzucony` (case does not matter). A game animation with the same name wins. The engine also has a `fly` body state (hovering, used by flying characters).

## Custom items and tools from parts (like a Roblox Tool)

`save_tool { name, type, parts, anim, uses, icon, tip, cooldown, ... }` - a held item. Without `parts` it uses a ready `model` (sword, pistol, coffee...); with `parts` (max 40) it is YOUR model built from shapes, shown in the hand, lying on `kind=pickup` parts and in the hotbar (`icon` emoji).
- **Hand frame**: `(0,0,0)` is the **Handle** (the grip inside the fist), `+y` up, `-z` forward (blade, barrel, where shots go), `+x` left. Units like the body: the arm/fist is 1 × 2 × 1, so things you hold sit just in front of the fist (`z ≈ -0.3`). Part fields: `shape` box | sphere | cylinder (stands along y) | wedge, `x y z` (center), `sx sy sz`, `rx ry rz` (degrees), `color`, `material` plastic | metal | neon | glass, `transparency` 0-0.95.
- **Sizes that look right**: can 0.55 × 0.9, cup 0.6 × 0.7, burger 0.8 wide, sword blade 0.12 × 2.8 × 0.34 starting at y 0.4, pistol body 0.3 × 0.4 × 1.2 with the barrel at `z -1`, torch stick 0.15 × 1.6 with a neon flame ball on top.
- `anim` (move when used): `auto` (by type: melee swing, ranged shoot, heal/boost to the mouth, custom swing), `swing`, `shoot`, `use`, **`drink`** (lifts the cup/can to the mouth, tilts it, three gulps), **`eat`** (food to the mouth, three bites with chewing), `none`.
- `uses` = **consumable**: after that many uses the item disappears from the hand and the backpack (the server counts it; the last use finishes its animation first). The hotbar shows `×N`. Refill or stack with `giveTool(player, "Cola", 3)` / `setToolUses(player, "Cola", 3)`, read with `getToolUses`.
- `type`: `heal` (+`heal` HP) and `boost` work without scripts; `custom` does nothing by itself - react in `onToolUse(function(player, toolName, usesLeft) ... end)`.
- `tip` `[x,y,z]` = barrel end for `ranged` (default: the front of the model).

Example - a can of cola you drink 3 times:
```json
{"name":"Cola","type":"custom","anim":"drink","uses":3,"icon":"🥤","cooldown":1.8,"parts":[
 {"name":"Puszka","shape":"cylinder","x":0,"y":0.33,"z":-0.28,"sx":0.55,"sy":0.9,"sz":0.55,"color":"#c8102e"},
 {"name":"Etykieta","shape":"cylinder","x":0,"y":0.36,"z":-0.28,"sx":0.565,"sy":0.22,"sz":0.565,"color":"#f5f5f5"},
 {"name":"Wieczko","shape":"cylinder","x":0,"y":0.8,"z":-0.28,"sx":0.5,"sy":0.06,"sz":0.5,"color":"#c0c4c8","material":"metal"}]}
```
```lua
onPartClick(function(player, name)
  if name == "Lodowka" then
    if hasTool(player, "Cola") then setToolUses(player, "Cola", 3) else giveTool(player, "Cola") end
  end
end)
onToolUse(function(player, tool, left)
  if tool == "Cola" then
    setSpeed(player, 22)
    after(5, function() setSpeed(player, 16) end)
    if left == 0 then tell(player, "🥤 Pusta puszka!") end
  end
end)
```

## Sounds and music

`list_sound_library` shows ready music (built-in retro tracks and link tracks with the author credit). `save_sound { library: id }` adds one (credit is filled in automatically - keep it), or `{ name, url }` for your own https link. `playing + looping` = background music; otherwise play it from a script with `playSound(player, "name")` / `playSoundAt`. Do not invent URLs: use the library.

## Shop and badges

`save_product { name, description, icon, price 1-1000, kind pass|item }` - pass = bought once (VIP), item = repeatable. Sell it from a script with `promptPurchase(player, "name")` and `onPurchase`. `save_badge` for achievements (`trigger script` + `awardBadge`).

## Terrain, sky and weather

`generate_terrain { style, size, height, seed, water }` builds a landscape in one call (hills, mountains, island, canyon, flat, lava) with grass / sand / rock / snow painted by height; players walk on it. Put the spawn on it afterwards (y = terrain height; for islands near the center). `game_settings`: `skybox`, `hour` (0-24) + `cycle` (seconds per day), `weather` (clear, rain, snow, storm), `wind`, `trees` (0-1), `grass`, `brightness`, `fog`, `flicker`.

After creating anything, call `show_to_user` or place a demo (an NPC with the character, a button that plays the animation) so the user can see it, and say in one line what you made and where.
