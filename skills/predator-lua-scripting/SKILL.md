---
name: predator-lua-scripting
description: Writing correct server-side Luau (Roblox-style) scripts for Predator 3D and 2D games (events, per-player state, timers, GUI, data saving, teams, shops, badges, client scripts). Includes patterns, anti-patterns, and the complete function reference. Use whenever a script must be written, read, fixed, or reviewed for a Predator game.
---

# Luau scripts in Predator

**Write Luau, the way it is written in Roblox**, unless the game already uses plain Predator functions or the user asks otherwise. Plain Lua also runs, so never rewrite a working script just to change its style. Scripts are sandboxed and run on the server. Use `game:GetService`, `workspace`, `Instance.new`, `task`, `TweenService`, `+=`, `continue` and `` `text {x}` `` (see "What of Roblox exists" below). Predator functions (`setGuiText`, `saveData`, `awardBadge`, `promptPurchase`, ...) are listed in [reference-3d.md](reference-3d.md) (3D) or [../predator-2d-games/reference-lua-2d.md](../predator-2d-games/reference-lua-2d.md) (2D) and mix freely with the Roblox API. **If something is not listed, it does not exist - do not invent it.** When something is impossible say so and offer the closest thing possible. (In Studio MCP you can fetch the function list with `lua_api_reference`.)

**2D games** understand the Luau syntax, but have no `game`, `workspace` or `Instance` - use only the 2D functions there.

## Rules of the sandbox

- Register event handlers **once at the top level** of the script (`onPlayerJoin(function(player) ... end)`), never inside other handlers.
- `player` is an opaque handle: pass it to functions; get the name with `playerName(player)`; use the name (or `getUserId(player)`) as a table key for per-player state.
- Parts are addressed **by name** (`setColor("Lawa", "#ff0000")`); several parts with one name react together.
- Use `every(sec, fn)` / `after(sec, fn)` for time (they return handles for `cancel(handle)`). `wait(sec)` only inside functions (handlers or timers), never at top level.
- Persistent data: `saveData(player, key, value)` / `loadData(player, key, default)` per player; `saveGlobal(key, v)` / `loadGlobal(key, d)` for the whole game. Values are numbers, strings or booleans.
- `playSound` / `setMusic` only work with sounds the author added in Studio (Game settings → Sounds); an unknown name logs an error. Check the sound list (`world_get sounds`) or leave a commented line for the author.
- Text shown to players: **Polish** (unless asked otherwise), short, friendly, with an emoji now and then.
- Prefer several small scripts (one per mechanic: `Monety`, `Checkpointy`, `Sklep`, `HUD`) over one huge script. Name them clearly.
- Scripts marked **🎮 Gracz** (client scripts) only do local effects and keys: `fireServer`, `onServerEvent`, `onKey`, `showText`, `localSay`, `myPos`, `setLightLocal`, `playSoundLocal`. The world is always changed by the server script.

## Canonical patterns

**Players, leaderstats, per-player state, saving**
```lua
local Players = game:GetService("Players")
local store = game:GetService("DataStoreService"):GetDataStore("Monety")

Players.PlayerAdded:Connect(function(player)
  local leaderstats = Instance.new("Folder")
  leaderstats.Name = "leaderstats"
  leaderstats.Parent = player
  local coins = Instance.new("IntValue")
  coins.Name = "Monety"            -- the first value is shown on the leaderboard
  coins.Value = store:GetAsync("p_" .. player.UserId) or 0
  coins.Parent = leaderstats
end)

Players.PlayerRemoving:Connect(function(player)
  store:SetAsync("p_" .. player.UserId, player.leaderstats.Monety.Value)
end)
```

**Touched with a debounce** (`hit.Parent` is the character)
```lua
local busy = {}
for i = 1, 10 do
  local coin = workspace:FindFirstChild("Moneta_" .. i)
  if not coin then continue end
  coin.Touched:Connect(function(hit)
    local player = game.Players:GetPlayerFromCharacter(hit.Parent)
    if not player or busy[player.Name .. i] then return end
    busy[player.Name .. i] = true
    player.leaderstats.Monety.Value += 1
    setVisibleFor(player, coin.Name, false)   -- hidden only for this player
  end)
end
```

**Kill brick and doors**
```lua
local TweenService = game:GetService("TweenService")
workspace.Lawa.Touched:Connect(function(hit)
  local humanoid = hit.Parent:FindFirstChild("Humanoid")
  if humanoid then humanoid.Health = 0 end
end)

local door = workspace.Drzwi
local open = TweenService:Create(door, TweenInfo.new(0.5), { Position = door.Position + Vector3.new(0, 8, 0) })
local close = TweenService:Create(door, TweenInfo.new(0.5), { Position = door.Position })
local opened = false
door.Touched:Connect(function()
  if opened then return end
  opened = true
  open:Play()
  task.delay(3, function()
    close:Play()
    opened = false
  end)
end)
```

**Timers and rounds**
```lua
task.spawn(function()
  while true do
    for left = 60, 1, -1 do
      for _, player in ipairs(game.Players:GetPlayers()) do setGuiText(player, "HUD", "Czas", `⏱ {left}`) end
      task.wait(1)
    end
    say("Koniec rundy!")
    task.wait(5)
  end
end)
```

**GUI buttons** - `onGuiClick(function(player, gui, button) ... end)`; compare strings exactly as named in the GUI editor.
```lua
onGuiClick(function(player, gui, button)
  if gui == "Menu" and button == "Graj" then
    hideGui(player, "Menu")
    showGui(player, "HUD")
  end
end)
```

**Death & respawn** - `onDied(function(player, killer) ... end)`, `onRespawn(player)`; `teleport(player, x, y, z)` for checkpoints (store the checkpoint per player; set when touching a `Checkpoint_N` part).

**Chat commands** - `onChat(function(player, message) if message == "/sklep" then openShop(player) end end)`; guard admin commands with `isOwner(player) or isAdmin(player)`.

**Teams** - `setTeam(player, "Czerwoni")`, `teamCount("Czerwoni")`, `clearTeams()` between rounds.

**Leaderboard** - `addScore` shows in the in-game ranking; `topPlayers(3)` returns the best list; for all-time records use `saveGlobal`/`loadGlobal`.

**Shop** - products configured in Studio (Settings → Shop); `promptPurchase(player, "VIP")`, `onPurchase(function(player, product) ... end)`, `ownsProduct(player, "VIP")`. Grant the effect on purchase and again in `onPlayerJoin` (ownership persists).

**Badges** - `save_badge` with trigger `script`, then `awardBadge(player, "Nazwa")` exactly once per condition (awarding twice is harmless but guard anyway).

**Moving things** - `tweenPart("Winda", x, y, z, 2)`; door: `tweenMove("Drzwi", 0, 8, 0, 0.5)` then back after `after(3, ...)`. Platforms that loop: `every(4, function() ... end)` alternating targets.

**Randomness** - `math.random`, `choice(list)`, `shuffle(list)`.

## What of Roblox exists

`+=`, `continue`, type annotations, `` `text {x}` ``, `game:GetService` (Players, ReplicatedStorage, TweenService, RunService, Debris, UserInputService), `Enum`, `task.wait/spawn/delay`, `Vector3`, `CFrame` (position and horizontal rotation), `Color3`, `BrickColor`, `Instance.new` (Part, GUI, Folder, IntValue, StringValue, BoolValue, RemoteEvent, BindableEvent, ClickDetector, ProximityPrompt), `leaderstats` (the first value is the score), `Humanoid` (Health, WalkSpeed, JumpPower, TakeDamage, Died), `Touched` + `GetPlayerFromCharacter(hit.Parent)`. `script.Parent` is the part set on the script (`parent`).

Also: `workspace:Raycast(origin, direction, RaycastParams)`, `PathfindingService:CreatePath()` + `ComputeAsync` / `GetWaypoints`, `Humanoid:MoveTo` on NPC parts, `DataStoreService:GetDataStore(name)` (put `player.UserId` in the key for per-player data), `part.Orientation` / `CFrame.Angles` on all three axes.

Physics works like in Roblox, but parts are anchored unless you say otherwise: set `part.Anchored = false` (or tick physics in Studio) and it falls, tumbles, stacks and can be pushed (no limit, but hundreds moving at once make the server work harder). `AssemblyLinearVelocity` / `Velocity`, `AssemblyAngularVelocity`, `ApplyImpulse`, `Mass`. Constraints: `WeldConstraint`, `HingeConstraint` (motor: `ActuatorType = Enum.ActuatorType.Motor`, `AngularVelocity`; axis is `Attachment0.Axis`, default up), `BallSocketConstraint`, `RopeConstraint` (`Length`), `SpringConstraint` (`Stiffness`, `Damping`) - connect with `Part0`/`Part1` or `Attachment0`/`Attachment1` and set `.Parent`.

Union / Negate: `local door = wall:SubtractAsync({ hole })` or `a:UnionAsync({ b, c })`, then `door.Parent = workspace` and destroy the originals. `Instance.new("MeshPart")` + `MeshId = other.MeshId` copies a mesh that already exists in the game (models from Roblox asset ids cannot be downloaded - the author uploads .obj / .glb with the Studio button "Model 3D").

Not available: OrderedDataStore, MarketplaceService, VehicleSeat motors, `rbxassetid://` assets.

## NPCs and bots that act like people

NPCs are parts with `kind: npc` (+ a character for the look, `label` for the name above the head). `npcStep(name, x, z, speed, seconds)` walks one step on the ground and stops at walls (call it from `every(0.1, ...)`); `npcWalk(name, x, y, z, speed)` glides straight to a point.

Bots that fill an empty game: show them only while a player is alone, give each its own nick, speed and "skill", wait 0.2-1 s before reacting, aim near (not exactly at) the target, let them make mistakes more often in later rounds, and now and then write a short chat line with `say`.

```lua
local bot = { part = "Bot_1", x = 0, z = 0, czeka = 0 }
local function nowyCel()
  bot.x, bot.z = math.random(-20, 20), math.random(-20, 20)
  bot.czeka = 0.3 + math.random() * 0.7      -- czas reakcji jak u człowieka
end
every(0.1, function()
  if bot.czeka > 0 then bot.czeka = bot.czeka - 0.1 return end
  local x, _, z = getPosition(bot.part)
  if not x then return end
  if (x - bot.x) ^ 2 + (z - bot.z) ^ 2 < 2 then nowyCel()
  else npcStep(bot.part, bot.x, bot.z, 14, 0.12) end
end)
```

## Limits and traps

- One script holds at most **50 000 characters** (longer text is cut off) - split big games into several scripts.
- `onTouch` fires again and again while a player stands on a part: guard with `cooldown` or a flag.
- Tools: the server decides cooldowns, hits and **consumable uses** (`save_tool uses`). Do not count drinks/bites yourself - read `usesLeft` in `onToolUse(function(player, toolName, usesLeft) ... end)` (0 = just used up, it disappears by itself) and refill with `giveTool(player, name, n)` / `setToolUses(player, name, n)`.
- Chat messages go through a word filter; unusual number + currency texts may be censored - keep messages simple.
- Polish text always with diacritics (ą ć ę ł ń ó ś ź ż).

## Anti-patterns that break games

1. Inventing functions or services that are not listed (`MarketplaceService`, `OrderedDataStore`) - they do not exist.
2. Handlers registered inside handlers (they pile up).
3. `wait()` at top level; infinite `while true do` loops without `wait` (freezes the server) - use `every`.
4. Using the player object as a table key across rejoins; use `playerName(player)`.
5. Global variables for per-player data (all players share them).
6. Not guarding rewards/spam - use `cooldown(key, seconds)`.
7. Hard-coding part names that do not exist (case-sensitive) - `partExists("Nazwa")` helps; verify with `find_parts`.
8. Copying Roblox code blindly. Prefer `onTouch("Name", fn)` and the plain functions; use objects only as listed in the reference.
9. Very long scripts without testing: write → `run_test` → fix, in small increments.

## Style

- 2-space indentation, `local` everywhere, small functions, comments in Polish for the child author when helpful.
- Constants at the top (`local CZAS_RUNDY = 90`), so kids can tweak them.
- Always print helpful `say()`/`tell()` feedback for key events (start, win, lose).
- Check syntax by `write_script`; check behavior by `run_test` with actions (touch, chat, gui_click).
