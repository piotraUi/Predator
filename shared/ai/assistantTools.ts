// Narzędzia asystenta AI w Studio (Gemini function calling). Serwer wysyła je do modelu,
// a wykonuje je Studio w przeglądarce (client/src/studio/ai*.ts) - na żywej grze, z cofaniem.
// Schematy w formacie Vertex AI (typy wielkimi literami).
import { ASSISTANT_SKILLS } from "./skills.ts";

type S = Record<string, unknown>;
const str = (description: string, extra: S = {}): S => ({ type: "STRING", description, ...extra });
const num = (description: string): S => ({ type: "NUMBER", description });
const int = (description: string): S => ({ type: "INTEGER", description });
const bool = (description: string): S => ({ type: "BOOLEAN", description });
const arr = (items: S, description: string): S => ({ type: "ARRAY", items, description });
const obj = (properties: Record<string, S>, required: string[] = [], description = ""): S => ({
  type: "OBJECT",
  properties,
  ...(required.length ? { required } : {}),
  ...(description ? { description } : {}),
});
const fn = (name: string, description: string, parameters?: S) => ({ name, description, ...(parameters ? { parameters } : {}) });

// ---------- wspólne: GUI i skrypty ----------

const GUI_EL = obj(
  {
    name: str("Element name used by scripts (setGuiText, onGuiClick). Unique inside the GUI."),
    type: str("Element type", { enum: ["frame", "text", "button", "image"] }),
    x: num("Left edge in % of screen width (0-100)"),
    y: num("Top edge in % of screen height (0-100)"),
    w: num("Width in % of screen width"),
    h: num("Height in % of screen height"),
    text: str("Text shown (text / button)"),
    color: str("Text color #rrggbb"),
    bg: str("Background color #rrggbb (frame / button)"),
    bgOpacity: num("Background opacity 0-1"),
    radius: num("Corner radius in px at 1280x720"),
    fontSize: num("Font size in px at 1280x720 (default 24)"),
    bold: bool("Bold text"),
    align: str("Text alignment", { enum: ["left", "center", "right"] }),
    border: str("Border color #rrggbb"),
    borderWidth: num("Border thickness in px (1-12, default 3)"),
    bg2: str("Second background color #rrggbb: makes a top-to-bottom gradient from bg to bg2"),
    font: str("Text style", { enum: ["default", "cartoon", "fantasy", "impact", "mono"] }),
    image_attachment: int("image elements: index (1-based) of an image the user attached in this chat"),
    action: obj(
      {
        type: str("What the button does without scripts", { enum: ["none", "close", "open", "level", "place"] }),
        target: str("open: other GUI name; level (2D): level name; place (3D): place name"),
      },
      ["type"],
    ),
  },
  ["name", "type", "x", "y", "w", "h"],
);

/** Węzeł nowego GUI (drzewo jak w Robloxie). Zagnieżdżenie "children" do 3 poziomów; reszta właściwości w props_json. */
const UD = arr({ type: "NUMBER" }, "UDim2 as [xScale, xOffsetPx, yScale, yOffsetPx]");
function guiNode(depth: number): S {
  const props: Record<string, S> = {
    cls: str("Roblox-like class: Frame, TextLabel, TextButton, TextBox, ImageLabel, ImageButton, ScrollingFrame, CanvasGroup (modifiers UICorner etc. come from the shortcut keys)"),
    component: str("Ready-made themed component instead of cls: window, dialog, menu, toast, button, button-secondary, button-danger, icon-button, toggle, slider, input, dropdown, tabs, progress, health, counter, hotbar, inventory, shop-card, tooltip, badge, divider. Window children go into its body; tabs children go into pages in order."),
    name: str("Name for scripts (StarterGui.Menu.Okno.Przycisk) - unique among siblings"),
    pos: UD,
    size: UD,
    anchor: arr({ type: "NUMBER" }, "AnchorPoint [x, y] 0-1"),
    bg: str("Background: theme role (surface, surface2, primary, accent, success, danger, warn, text, bg, stroke) or #rrggbb"),
    fg: str("Text color: theme role (text, muted, primaryText, ...) or #rrggbb"),
    text: str("Text (TextLabel / TextButton / TextBox) or the main label of a component"),
    icon: str("Built-in vector icon name (heart, coin, gem, star, sword, shield, gear, close, check, ...; see list_gui_components) for ImageLabel / ImageButton or a component"),
    image_attachment: int("ImageLabel / ImageButton: 1-based index of an image the user attached in this chat"),
    corner: { type: "NUMBER", description: "UICorner radius in px (9999 = pill)" },
    padding: { type: "NUMBER", description: "UIPadding in px on all sides" },
    list: obj({ dir: str("Vertical or Horizontal"), gap: num("px between items"), h: str("Left, Center, Right"), v: str("Top, Center, Bottom"), wrap: bool("wrap lines"), hflex: str("None, Fill, SpaceBetween, SpaceAround, SpaceEvenly"), vflex: str("same, for vertical lists") }, [], "UIListLayout (children are stacked automatically)"),
    grid: obj({ cell: UD, gap: arr({ type: "NUMBER" }, "[x, y] px"), h: str("Left, Center, Right") }, [], "UIGridLayout"),
    stroke: obj({ color: str("#rrggbb"), thickness: num("px"), transparency: num("0-1"), role: str("theme role instead of color") }, [], "UIStroke outline"),
    gradient: obj({ colors: arr(arr({ type: "STRING" }, "[position 0-1 as text, #rrggbb]"), "color stops"), rotation: num("degrees, 90 = top to bottom") }, [], "UIGradient (multiplies the background color)"),
    shadow: obj({ color: str("#rrggbb"), blur: num("px"), y: num("offset px"), spread: num("px"), transparency: num("0-1") }, [], "UIShadow drop shadow / glow"),
    blur: { type: "NUMBER", description: "UIBlur: backdrop blur radius in px (glass)" },
    aspect: { type: "NUMBER", description: "UIAspectRatioConstraint width/height" },
    props_json: str('JSON object string with any other properties of the class, e.g. {"TextSize":24,"Font":"GothamBold","TextScaled":true,"Visible":false,"ZIndex":3,"Behavior":"Slider","Value":50,"Tooltip":"Hint","AutoHide":4}. UDim2 as [xs,xo,ys,yo], Vector2 as [x,y]. States: {"hoverProps":{"BackgroundColor3":"#fff","Scale":1.05}}'),
  };
  // wartości komponentów (text, title, message, label, value, max, variant, kind, options, names, price, slots, role)
  Object.assign(props, {
    title: str("component: window / dialog / menu / shop-card title"),
    message: str("component: dialog message, menu subtitle, shop-card note"),
    label: str("component: toggle / slider / progress label"),
    value: { type: "NUMBER", description: "component: slider / progress / health value" },
    max: { type: "NUMBER", description: "component: slider / progress / health maximum" },
    variant: str("button variant", { enum: ["primary", "secondary", "danger", "success", "accent", "ghost"] }),
    kind: str("toast kind", { enum: ["info", "success", "danger", "warn"] }),
    options: arr({ type: "STRING" }, "component: dropdown options / menu buttons / dialog button texts"),
    names: arr({ type: "STRING" }, "component: tabs names"),
    price: str("component: shop-card price text"),
    slots: int("component: hotbar / inventory slot count"),
    role: str("component: accent color role"),
  });
  if (depth > 0) props.children = arr(guiNode(depth - 1), "Child nodes");
  return obj(props);
}

const GUI_TOOLS = [
  fn(
    "get_gui",
    "Read a GUI: name, theme, and its tree as nested nodes (cls, name, props, children) - UI modifiers such as UICorner are children too. Edit it and save again with save_gui(tree).",
    obj({ name: str("GUI name") }, ["name"]),
  ),
  fn(
    "save_gui",
    "Create a GUI (Roblox-style UI tree) or replace one with the same name. HOW TO MAKE IT LOOK GOOD (read_skill predator-gui-design first): choose the theme by the game's mood, a layout recipe per screen (HUD by genre, shop, scoreboard, two-column menu - not just a centred box with a title and three buttons) and design:true (1280x720 reference, scales to phones). Pick ONE theme (neon, candy, glass, clean, fantasy, scifi, cartoon, mono, forest, pixel) and use ready components (component: window/button/toggle/slider/progress/health/counter/hotbar/inventory/shop-card/toast/dialog/menu...) plus bg/fg theme roles - everything matches and recolors with the theme. Use Scale sizes with offsets (UDim2 [xs,xo,ys,yo]), AnchorPoint, UIListLayout/Grid for stacking (never hand-place rows), UICorner, UIStroke, shadows, icons instead of emoji, hover/pressed states, anim show (Pop/SlideUp/Fade). Then ALWAYS call render_gui to look at the result and fix what is cramped, overlapping or off-screen. Scripts control it: showGui/hideGui/toggleGui(player, name), setGuiText(player, gui, elementName, text), onGuiClick(function(player, gui, button) end) or StarterGui.Menu.Okno.Przycisk.Activated:Connect(...), toggles/sliders: .Changed:Connect(function(player, value) end), .Value.",
    obj(
      {
        name: str("GUI name (for showGui / hideGui)"),
        theme: str("Style kit applied to roles and components", { enum: ["neon", "candy", "glass", "clean", "fantasy", "scifi", "cartoon", "mono", "forest", "pixel"] }),
        open: bool("Visible from the start (or when entering its level/place)"),
        modal: bool("Dims and pauses the game underneath (menus, shops); add a full-screen dim Frame yourself or use component dialog"),
        where: str("Only on this 2D level / 3D place (name). Empty = everywhere."),
        design: bool("Pixel offsets scale with the screen like the old 1280x720 design (default false = real pixels, like Roblox)"),
        tree: arr(guiNode(3), "Root nodes of the GUI (drawn in order, later = on top)"),
        styles: arr(obj({ sel: str("Selector: TextButton, .tag, #Name, TextButton.tag"), props_json: str("JSON object with properties for matching elements") }, ["sel", "props_json"]), "Optional style sheet (set Tags: \"tag\" in props_json of elements)"),
        elements: arr(GUI_EL, "LEGACY simple elements in % of the screen - prefer tree; they are converted to a tree automatically"),
      },
      ["name"],
    ),
  ),
  fn("delete_gui", "Delete a GUI.", obj({ name: str("GUI name") }, ["name"])),
  fn(
    "render_gui",
    "Take a screenshot of a GUI exactly as players see it (real renderer, theme, fonts, icons) so you can check layout, spacing, overlaps, readability and polish, then fix with save_gui. Use device phone (844x390), tablet (1024x768), desktop (1280x720). MANDATORY after every save_gui: render phone AND desktop, LOOK at the image (empty areas, uneven margins, tiny or clipped text, low contrast, elements touching the edge or Predator's own UI, buttons that look alike, everything the same size), read layout_warnings, fix, render again. Stop only when you would be happy to show it to a player (usually 2-4 rounds). Skip the backdrop argument unless the GUI is meant for a dark or light scene.",
    obj({ name: str("GUI name"), device: str("Screen size", { enum: ["phone", "tablet", "desktop"] }), width: int("Custom width px (200-2000)"), height: int("Custom height px (200-1200)"), backdrop: str("Background behind the GUI", { enum: ["game", "dark", "light"] }) }, ["name"]),
  ),
  fn("list_gui_components", "List ready-made GUI components, theme kits, built-in icon names, fonts and the property reference for the GUI system. Call it before building a GUI.", obj({ topic: str("Optional: components, themes, icons, fonts, properties, modifiers, behaviors") })),
];

const SCRIPT_TOOLS = [
  fn("read_script", "Read the Lua source of a script.", obj({ name: str("Script name") }, ["name"])),
  fn(
    "write_script",
    "Create a Lua script or replace the source of an existing one (same name). The source is syntax-checked; on error nothing is saved and you get the error - fix it and call again. Prefer several small focused scripts over one huge one.",
    obj(
      {
        name: str("Script name"),
        source: str("Full Lua source"),
        place: str("3D games with places: place name where it runs, or \"*\" for everywhere. Empty = main place."),
        enabled: bool("Enabled (default true)"),
      },
      ["name", "source"],
    ),
  ),
  fn("delete_script", "Delete a script.", obj({ name: str("Script name") }, ["name"])),
];

const TEST_ACTION = obj(
  {
    at: num("Second of the test when it happens"),
    player: int("Player number 1-3 (default 1)"),
    type: str("Action", { enum: ["touch", "chat", "gui_click", "answer"] }),
    target: str("touch: part / object name; gui_click: GUI name; answer: prompt id"),
    text: str("chat: message; gui_click: button name; answer: answer text"),
  },
  ["at", "type"],
);

// ---------- gry 3D ----------

const PART_FIELDS: Record<string, S> = {
  name: str("Name (scripts find parts by name; several parts may share a name)"),
  shape: str("Shape", { enum: ["box", "sphere", "cylinder", "wedge"] }),
  kind: str(
    "Behaviour: normal; spawn = players appear on it; kill = kills on touch (lava); bounce = trampoline; water = swimmable; seat = chair/vehicle seat; npc = character stands on it; pickup = a tool lies on it",
    { enum: ["normal", "spawn", "kill", "bounce", "water", "seat", "npc", "pickup"] },
  ),
  x: num("Center X"),
  y: num("Center Y (up). A part standing on the ground at y=0 with height sy has y = sy/2."),
  z: num("Center Z"),
  sx: num("Size X"),
  sy: num("Size Y (height)"),
  sz: num("Size Z"),
  rx: num("Rotation around X in degrees"),
  ry: num("Rotation around Y in degrees"),
  rz: num("Rotation around Z in degrees"),
  color: str("Color #rrggbb"),
  material: str("Material", { enum: ["plastic", "neon", "glass", "metal"] }),
  transparency: num("0 = solid, 1 = invisible"),
  collide: bool("Players collide with it (false = walk through)"),
  spin: bool("Spins slowly (coins, pickups) - visual only"),
  label: str("Floating text above the part (e.g. price)"),
  vehicle: str("kind=seat: vehicle type, all parts of the same model drive together (plane = flyable airplane: throttle, takeoff, flight, landing)", { enum: ["car", "boat", "skate", "plane"] }),
  tool: str("kind=pickup: tool name lying on it"),
  character: str("kind=npc: character name"),
  texture: str("Surface pattern painted on the part (tinted by its color): brick, planks, stone, cobble, grass, sand, dirt, checker, tiles, metal, concrete, hazard", {
    enum: ["brick", "planks", "stone", "cobble", "grass", "sand", "dirt", "checker", "tiles", "metal", "concrete", "hazard"],
  }),
  emitter: str("Particles coming out of the part (fires, smoke, magic...)", { enum: ["fire", "smoke", "sparks", "magic", "dust", "splash"] }),
  dynamic: bool("Physics like Roblox Anchored=false: falls, tumbles, stacks, can be pushed (default false = anchored)"),
  breakable: bool("Vehicle seat only: the car / plane loses parts in crashes and throws the driver out at high speed"),
  shred: bool("Shredder zone: tears apart vehicles that drive or fly into it (usually with collide=false)"),
  link: obj(
    {
      type: str("Connection kind", { enum: ["hinge", "weld", "ball", "rope", "spring"] }),
      to: str("Name or id of the other part it connects to"),
      pivot: arr(num("world coordinate"), "Hinge/ball pivot point [x,y,z] in world space (e.g. the door edge next to the frame)"),
      axis: arr(num("direction"), "Hinge axis [x,y,z] in world space; default vertical [0,1,0]. A wheel on an axle along X uses [1,0,0]"),
      length: num("Rope max length / spring rest length"),
      stiffness: num("Spring stiffness (default 100)"),
      damping: num("Spring damping (default 5)"),
      speed: num("Hinge motor in degrees per second (0 = free hinge): spinning wheels, fans, doors that open on their own"),
    },
    ["type", "to"],
    "No-code joint to another part. At least one of the two parts must have dynamic=true (the other can be a fixed frame). Hinge = doors, wheels, drawbridges; weld = glue; rope/spring = swings, bouncy pads. For a door: door dynamic, link hinge to the frame, pivot on the frame edge",
  ),
  destructible: bool("A vehicle that hits it smashes the WHOLE model (all parts sharing its group) into flying pieces; it comes back after ~25 s (walls, fences, crates, buildings)"),
  bounce: num("Bounciness 0-1 of a dynamic part"),
  npcHp: num("kind=npc: health, so weapons can hurt it (omit = untouchable)"),
  respawn: num("kind=npc: seconds until a defeated NPC comes back (0 = never)"),
  locked: bool("Locked in Studio (cannot be clicked in the editor: floors, backgrounds)"),
  light: obj({ color: str("#rrggbb"), range: num("Range 1-200"), brightness: num("Brightness 0-5") }, ["color"], "A point light shining from the part (lamps, torches, neon signs)"),
  click: obj({ text: str("Prompt text, e.g. Open"), distance: num("How close the player must be (2-64)") }, ["text"], "The part can be clicked / used with E (buttons, doors): script event onPartClick"),
  piston: arr(num("offset"), "[dx, dy, dz]: the part keeps slamming this far and returning (presses, crushers); use with shred"),
  negate: bool("Roblox Negate: with union_parts this part cuts a hole instead of adding material"),
};

const JOINT_ROT = arr(num("degrees"), "Rotation [x, y, z] in degrees");
const JOINT_ENUM = ["head", "torso", "leftArm", "rightArm", "leftLeg", "rightLeg"];

const CREATE_TOOLS = [
  fn(
    "save_character",
    "Create or update a custom character (by name): colors, scale and accessories (hats, horns, wings, tails, armor, backpacks...). Use it for NPCs, monsters, pets, heroes and for the look of all players (game_settings player_character). Read the skill predator-characters-animations first.",
    obj(
      {
        name: str("Character name"),
        scale: num("Whole character size 0.3-3 (the hitbox scales too). Default 1"),
        look: obj(
          {
            head: str("Head color #rrggbb"),
            torso: str("Torso color #rrggbb"),
            arms: str("Arms color #rrggbb"),
            legs: str("Legs color #rrggbb"),
            face: str("Face id, e.g. smile"),
            hair: str("Hair id (hair-short, hair-spiky, hair-afro, hair-mohawk...) or none"),
            hairColor: str("#rrggbb"),
            hat: str("Hat id or none"),
            shirt: str("Shirt id or none"),
            pants: str("Pants id or none"),
            back: str("Back item id or none"),
            neck: str("Neck item id or none"),
            acc: str("Face accessory id (glasses-round, sunglasses, hoops, studs, earbuds...) or none"),
          },
          [],
          "Colors and clothing; give only what you want to change",
        ),
        accessories: arr(
          obj(
            {
              joint: str("Body part it is attached to and moves with", { enum: JOINT_ENUM }),
              shape: str("Shape", { enum: ["box", "sphere", "cylinder", "wedge"] }),
              color: str("#rrggbb"),
              material: str("Material", { enum: ["plastic", "neon", "glass", "metal"] }),
              x: num("Offset from the joint center (+x = character's left, +y up, -z = front)"),
              y: num("Offset Y"),
              z: num("Offset Z"),
              sx: num("Size X"),
              sy: num("Size Y"),
              sz: num("Size Z"),
              rx: num("Rotation X degrees"),
              ry: num("Rotation Y degrees"),
              rz: num("Rotation Z degrees"),
            },
            ["joint", "shape", "color", "sx", "sy", "sz"],
          ),
          "Accessories (max 40). When given they REPLACE the existing ones; omit to keep them",
        ),
      },
      ["name"],
    ),
  ),
  fn("delete_character", "Delete a character (NPCs using it fall back to the default look).", obj({ name: str("Character name") }, ["name"])),
  fn(
    "save_animation",
    "Create or update a body animation (by name) from keyframe poses. Play it with playAnimation(player, name), npcAnimation(part, name) or as an emote players pick from the emote menu. Read the skill predator-characters-animations for rotation directions and ready recipes.",
    obj(
      {
        name: str("Animation name"),
        duration: num("Length in seconds 0.1-60"),
        loop: bool("Repeats (idle, dance). Default false"),
        smooth: bool("Eased transitions between keyframes (default true)"),
        emote: bool("Show in the in-game emote menu"),
        priority: num("0-3 (default 2). Below 2 the animation sits UNDER tool swings/shots (e.g. a walk-bob while holding a sword); 2-3 override them"),
        speed: num("Playback speed 0.25-4 (default 1)"),
        weight: num("0-1 (default 1): how strongly it overrides the walk/idle pose; 0.5 blends half-and-half"),
        mask: arr(str("Joint", { enum: JOINT_ENUM }), "Only these joints move (e.g. [\"leftArm\",\"rightArm\"] = wave while walking); default = joints that have keyframes"),
        keyframes: arr(
          obj(
            {
              t: num("Time in seconds, 0..duration"),
              y: num("Lift the whole body (jump +1.5, sit -1.6)"),
              head: JOINT_ROT,
              torso: JOINT_ROT,
              leftArm: JOINT_ROT,
              rightArm: JOINT_ROT,
              leftLeg: JOINT_ROT,
              rightLeg: JOINT_ROT,
            },
            ["t"],
          ),
          "Poses in time order (max 120). A joint left out stays at rest [0,0,0]",
        ),
      },
      ["name", "keyframes"],
    ),
  ),
  fn("delete_animation", "Delete an animation.", obj({ name: str("Animation name") }, ["name"])),
  fn("list_sound_library", "List ready music and sounds you can add with save_sound (id, name, mood, author).", obj({ search: str("Filter by name or mood, e.g. \"horror\", \"wesoło\"") })),
  fn(
    "save_sound",
    "Add or update a game sound / music (by name). Use library (id from list_sound_library) for ready tracks - the author credit is filled in. Play it with playSound / setMusic in scripts; playing + looping makes background music.",
    obj(
      {
        name: str("Sound name used by scripts"),
        library: str("Id from list_sound_library"),
        url: str("Or: your own https link to an audio file"),
        volume: num("0-1 (default 0.8)"),
        playing: bool("Plays from the start of the game (background music)"),
        looping: bool("Repeats"),
        speed: num("Playback speed 0.25-4"),
        credit: str("Author / source line (shown in the game credits)"),
      },
      ["name"],
    ),
  ),
  fn("delete_sound", "Delete a sound.", obj({ name: str("Sound name") }, ["name"])),
  fn(
    "save_product",
    "Create or update a shop product (by name) bought with Predator coins: a pass (bought once, e.g. VIP) or a repeatable item. Sell it from a script: promptPurchase(player, name), reward in onPurchase.",
    obj(
      {
        name: str("Product name"),
        description: str("Short description"),
        icon: str("One emoji"),
        price: int("Price in coins 1-1000"),
        kind: str("pass = once, item = repeatable", { enum: ["pass", "item"] }),
      },
      ["name"],
    ),
  ),
  fn("delete_product", "Delete a shop product.", obj({ name: str("Product name") }, ["name"])),
  fn("delete_tool", "Delete a tool / weapon.", obj({ name: str("Tool name") }, ["name"])),
  fn("delete_badge", "Delete a badge.", obj({ name: str("Badge name") }, ["name"])),
  fn(
    "generate_terrain",
    "Generate a landscape (hills, mountains, island, canyon...) painted with grass, sand, rock and snow by height, with water. It replaces the existing terrain. Players walk on it; parts can stand on it. Then put the spawn on the ground (y of the terrain).",
    obj({
      style: str("Landscape type", { enum: ["hills", "mountains", "island", "canyon", "lava", "flat"] }),
      size: int("Width in cells (8-256, default 128)"),
      cell: num("Cell size in units 1-16 (default 4): world width = size * cell"),
      height: num("Maximum height in units (default 40)"),
      seed: int("Different number = different landscape"),
      water: num("Water level (a lake / sea); omit for none. Islands default to 2"),
      center_x: num("World X of the middle (default 0)"),
      center_z: num("World Z of the middle (default 0)"),
    }),
  ),
  fn("clear_terrain", "Remove the terrain completely.", obj({})),
  fn(
    "clone_parts",
    "Copy parts (or a whole model) one or many times with an offset each time: fences, rows of lamps, stairs, rings of pillars, streets of houses. The copies keep their group (a copied model becomes new separate models).",
    obj(
      {
        ids: arr(str("id"), "Part ids to copy"),
        names: arr(str("name"), "Or exact part names"),
        model: str("Or: a model (group) name given with model_name / insert_model"),
        count: int("How many copies (1-100)"),
        dx: num("Offset of each copy along X"),
        dy: num("Offset along Y"),
        dz: num("Offset along Z"),
        yaw_step: num("Rotate each next copy around the original center by this many degrees (rings: 360 / count)"),
        pivot: obj({ x: num("X"), z: num("Z") }, ["x", "z"], "Point to rotate around for yaw_step (default: center of the copied parts)"),
      },
      ["count"],
    ),
  ),
  fn(
    "group_parts",
    "Group parts into one model so they select, move, scale and copy together (Ctrl+G). With ungroup=true the model is split again.",
    obj({ ids: arr(str("id"), "Part ids"), names: arr(str("name"), "Exact part names"), model: str("Model (group) name to ungroup"), ungroup: bool("Split instead of group") }),
  ),
  fn(
    "move_model",
    "Move, rotate and scale a whole model / set of parts as one (like the Studio gizmo).",
    obj({
      ids: arr(str("id"), "Part ids"),
      names: arr(str("name"), "Exact part names"),
      model: str("Model (group) name"),
      dx: num("Move X"),
      dy: num("Move Y"),
      dz: num("Move Z"),
      yaw: num("Rotate around Y (degrees) around the center of the set"),
      scale: num("Scale the whole set around its center, every direction"),
    }),
  ),
];

const MEDIA_TOOLS = [
  fn(
    "generate_image",
    "Generate a picture with AI (Nano Banana on Vertex AI). Costs the user coins, so call it only when the user wants a new picture (logo, background, texture, character art, icon, poster) - never for tests. The result is added to the chat as attached image #N: use it right away as image_attachment (GUI image element, object look, tile) or just show it. Write the prompt in English, concrete: subject, style, colors, background (e.g. 'flat transparent-looking white background' for sprites).",
    obj(
      {
        prompt: str("What to draw, in English, one or two sentences"),
        aspect: str("Shape of the picture", { enum: ["1:1", "16:9", "9:16", "4:3", "3:4"] }),
        reference_attachment: int("Optional: redraw / edit this attached image (1-based index)"),
      },
      ["prompt"],
    ),
  ),
  fn(
    "generate_video",
    "Generate a short video clip (4-8 s, with sound) with AI (Veo 3.1 on Vertex AI). Takes 1-3 minutes and costs the user many coins, so call it only when the user clearly asks for a video / trailer / animation clip. The video is shown to the user in the chat (they can download it); games cannot play videos, so do not try to put it into the game.",
    obj(
      {
        prompt: str("What happens in the video, in English: scene, camera, action, mood"),
        aspect: str("Shape", { enum: ["16:9", "9:16"] }),
        seconds: int("Length: 4, 6 or 8"),
        audio: bool("Generate sound (default true)"),
        reference_attachment: int("Optional: start from this attached image (1-based index)"),
      },
      ["prompt"],
    ),
  ),
];

export const READ_SKILL = fn(
  "read_skill",
  "Read an expert guide for the task BEFORE doing it (once per conversation for each skill): " + ASSISTANT_SKILLS.map(([n, d]) => `${n} (${d})`).join("; ") + ".",
  obj({ name: str("Skill name", { enum: ASSISTANT_SKILLS.map(([n]) => n) }) }, ["name"]),
);

export const TOOLS_3D = [
  READ_SKILL,
  fn("get_overview","Summary of the whole 3D game: places, part counts and extents, spawn, scripts, GUIs, tools, characters, sounds, settings, the camera focus point and the user's selection. Call this first."),
  fn(
    "list_examples",
    "List the library of VERIFIED EXAMPLE BUILDINGS (houses, castles, towers, trees, vehicles, furniture, playground, obby, arena, maze, skyscraper, school, ...). Each has an id, names, footprint and part count. Use it to find which examples to study before you build something.",
  ),
  fn(
    "get_example",
    "Study verified, well-built examples: returns the full part list (shape|name|x|y|z|sx|sy|sz|#color|options per line, LOCAL coordinates: center of the building at x=0,z=0, ground at y=0, the front/door faces -Z) of 1-3 example buildings. Call it BEFORE building a structure and learn HOW they are built (proportions, wall thickness, openings, roof construction, trim, details, color palette, nothing floating, parts touching but not overlapping). Then build your OWN original design of that quality with create_parts (use `origin` to place local coordinates in the world). Do not copy blindly unless the user asks for exactly that.",
    obj(
      {
        ids: arr(str("Example id from list_examples"), "1-3 example ids, e.g. the closest to what you will build"),
        seed: int("Optional: different seed = a different variant of the same example"),
      },
      ["ids"],
    ),
  ),
  fn(
    "find_parts",
    "List parts (id, name, kind, shape, position, size, rotation, color...). Use filters - games can have thousands of parts.",
    obj({
      name: str("Exact name or part of the name (case-insensitive)"),
      kind: str("Only this kind"),
      near: obj({ x: num("X"), y: num("Y"), z: num("Z"), radius: num("Radius") }, ["x", "y", "z", "radius"]),
      selected: bool("Only the parts the user selected in Studio"),
      place: str("Place name (default: the place open in the editor)"),
      limit: int("Max results (default 80, max 300)"),
    }),
  ),
  fn(
    "list_toolbox",
    "List the ready-made models of the Studio Toolbox (cars, boats, planes, houses, villas, trees, furniture, city and fantasy objects, obby pieces...). Names are in Polish. Use before insert_model.",
    obj({ search: str("Filter by name or category, e.g. \"drzewo\", \"Pojazdy\"") }),
  ),
  fn(
    "insert_model",
    "Insert a ready Toolbox model into the 3D game - the same as clicking it in the Toolbox: one grouped model, with its behavior (driving, coin, finish...). Prefer this over building the same thing from parts by hand.",
    obj(
      {
        model: str("Model id from list_toolbox, e.g. \"Natura/tree\""),
        x: num("World X of the model center"),
        z: num("World Z of the model center"),
        y: num("Ground height under it (default 0 = the top of the floor)"),
        yaw: num("Rotation around Y in degrees"),
        scale: num("Size multiplier, whole model in every direction (default 1)"),
        name: str("Name for the model (default: its Toolbox name)"),
        place: str("Place name (default: the place open in the editor)"),
      },
      ["model", "x", "z"],
    ),
  ),
  fn(
    "create_parts",
    "Create parts (blocks). Coordinates: Y is up, 1 unit ≈ 1 stud; a player is 5.2 tall and 2 wide, walks 16 units/s, jumps ~6 units high and ~8 units far. The floor (Podłoże) top is usually at y=0. Build near the camera focus point from get_overview unless asked otherwise. Give related parts the same model_name to make one movable model.",
    obj(
      {
        parts: arr(obj(PART_FIELDS, ["name", "x", "y", "z", "sx", "sy", "sz"]), "Parts to create (max 400 per call)"),
        model_name: str("Optional: group these parts into one model (they move/copy together)"),
        place: str("Place name (default: the place open in the editor)"),
        origin: obj(
          { x: num("World X of the building center"), z: num("World Z of the building center"), yaw: num("Rotation around Y in degrees (front faces -Z at yaw 0)"), y: num("Lift in Y (default 0)") },
          [],
          "Optional: your part coordinates are LOCAL (building center at 0,0, ground y=0); they are moved to origin.x/z, rotated by yaw and lifted by y for you. Saves you doing the math.",
        ),
      },
      ["parts"],
    ),
  ),
  fn(
    "update_parts",
    "Change parts. Each change targets one part by id, or all parts with an exact name.",
    obj(
      {
        changes: arr(
          obj(
            {
              id: str("Part id"),
              name: str("Exact name - changes all parts with this name (use when id is not given)"),
              set: obj(PART_FIELDS, [], "Fields to set (name here renames)"),
              move: obj({ dx: num("dX"), dy: num("dY"), dz: num("dZ") }, [], "Move by"),
            },
          ),
          "Changes",
        ),
      },
      ["changes"],
    ),
  ),
  fn(
    "union_parts",
    "Roblox Union / Negate: merge parts into one solid mesh part; parts with negate=true cut holes (doors, windows, tunnels, arches). The originals are replaced by the new part (one color: the first solid part).",
    obj({ ids: arr(str("id"), "Part ids"), names: arr(str("name"), "Exact names"), name: str("Name of the new part") }),
  ),
  fn("delete_parts", "Delete parts by id and/or exact name.", obj({ ids: arr(str("id"), "Part ids"), names: arr(str("name"), "Exact names") })),
  fn(
    "game_settings",
    "Change game settings. Only given fields change.",
    obj({
      skyColor: str("Sky color #rrggbb (when skybox is empty)"),
      skybox: str("Ready sky: day, cloudy, sunset, dawn, night, aurora, space, storm, candy, hell; empty = plain color"),
      gravity: num("Gravity (normal 196.2)"),
      pvp: bool("Players can hurt each other with weapons"),
      genre: str("Category", { enum: ["obby", "tycoon", "horror", "adventure", "roleplay", "fight", "race", "minigames", "puzzle", "hangout", "other"] }),
      brightness: num("Light 0.05-1"),
      fog: num("Fog distance (0 = none)"),
      flashlight: bool("Players have a flashlight"),
      player_character: str("All players look like this character (name); empty = own avatar"),
      hour: num("Time of day 0-24 (12 = noon, 0 = midnight)"),
      cycle: num("Seconds for a full day (0 = time stands still)"),
      weather: str("Weather", { enum: ["clear", "rain", "snow", "storm"] }),
      wind: num("Wind 0-1 (sways trees and grass, pushes rain)"),
      trees: num("Tree density on the terrain 0-1"),
      grass: bool("Grass on grassy terrain"),
      flicker: bool("The player's flashlight flickers (horror)"),
      gore: bool("Blood splatters after hits"),
      gore_style: str("Blood look when gore is on: cartoon (default) or realistic (very realistic: sprays, wall splatter, big dark pools)", { enum: ["cartoon", "realistic"] }),
    }),
  ),
  fn(
    "manage_place",
    "Places are separate maps of one game (Lobby, Arena, Menu). Each has its own server; players move with teleportToPlace(player, \"Name\") or a GUI button with action place.",
    obj(
      {
        action: str("What to do", { enum: ["create", "update", "delete", "open_in_editor"] }),
        name: str("Place name (main place: \"Główne miejsce\")"),
        new_name: str("update: rename"),
        gui_only: bool("Place only for GUI (menu): no player character"),
        skyColor: str("Sky color #rrggbb"),
        start: bool("Players start in this place"),
      },
      ["action", "name"],
    ),
  ),
  fn(
    "save_tool",
    "Create or update a tool / weapon / item (by name) that players hold (like a Roblox Tool). Look: a ready `model`, or your own model built from `parts` (like parts inside a Tool in Roblox Studio; overrides model). Hand frame: (0,0,0) = Handle (the grip in the hand), +y up, -z forward (blade / barrel / where shots go), +x left; units like the character (arm 1×2×1, a can ≈ 0.55×0.9). `anim` = character move when used (drink = cup/can to mouth, eat = bites). `uses` = consumable: disappears after that many uses (server-side). Pass parts: [] to go back to the ready model.",
    obj(
      {
        name: str("Tool name"),
        type: str("Type (custom = only scripts react, via onToolUse)", { enum: ["melee", "ranged", "heal", "boost", "custom"] }),
        model: str("Ready look (used when there are no parts)", { enum: ["sword", "axe", "hammer", "pistol", "rifle", "blaster", "wand", "medkit", "potion", "coffee", "phone"] }),
        color: str("#rrggbb"),
        damage: num("0-100"),
        range: num("1-500"),
        cooldown: num("Seconds 0.1-30"),
        heal: num("heal: HP 0-100"),
        boost: num("boost: seconds 0-30"),
        starter: bool("Every player has it from the start"),
        parts: arr(
          obj(
            {
              name: str("Part name, e.g. Handle, Puszka, Ostrze"),
              shape: str("Shape (cylinder stands along y)", { enum: ["box", "sphere", "cylinder", "wedge"] }),
              x: num("Center x relative to the grip"), y: num("Center y"), z: num("Center z (-z = forward)"),
              sx: num("Size x 0.02-8"), sy: num("Size y"), sz: num("Size z"),
              rx: num("Rotation x (degrees)"), ry: num("Rotation y"), rz: num("Rotation z"),
              color: str("#rrggbb"),
              material: str("Material", { enum: ["plastic", "neon", "metal", "glass"] }),
              transparency: num("0-0.95"),
            },
            ["shape", "x", "y", "z", "sx", "sy", "sz", "color"],
          ),
          "Own model from parts (max 40), positions relative to the grip",
        ),
        tip: arr(num("x, y, z"), "Barrel end / blade tip [x, y, z] in the hand frame (ranged: shots start here); default = front of the model"),
        anim: str("Character move when used (auto = by type)", { enum: ["auto", "swing", "shoot", "use", "drink", "eat", "none"] }),
        uses: int("Consumable: uses before it disappears (1-999); 0 = unlimited"),
        icon: str("Hotbar icon: one emoji"),
      },
      ["name"],
    ),
  ),
  fn(
    "save_badge",
    "Create or update a badge (by name). trigger join = for joining; script = given by awardBadge(player, name).",
    obj({ name: str("Name"), description: str("Description"), icon: str("One emoji"), trigger: str("When", { enum: ["join", "script"] }), reward: int("Coins 0-25") }, ["name"]),
  ),
  ...CREATE_TOOLS,
  ...SCRIPT_TOOLS,
  ...GUI_TOOLS,
  ...MEDIA_TOOLS,
  fn(
    "run_test",
    "Run the game in a headless simulation (current editor place, with your unsaved changes) and report chat messages, script errors, prints, GUI changes, teleports, scores and badges. Use it to verify scripts you wrote. Players spawn on the spawn part.",
    obj({ seconds: num("How long (1-60, default 10)"), players: int("Players 1-3 (default 1)"), actions: arr(TEST_ACTION, "What players do") }),
  ),
  fn(
    "show_to_user",
    "Point the editor camera at something and select it so the user sees your work.",
    obj({ ids: arr(str("id"), "Part ids to select"), name: str("Or: exact part name"), x: num("Or: point X"), y: num("Y"), z: num("Z") }),
  ),
];

// ---------- gry 2D ----------

const OBJ_FIELDS: Record<string, S> = {
  name: str("Object name (unique; scripts use it)"),
  kind: str("sprite = image/animation; tiled = repeated image (ground, walls - stretch the instance); text = label; light = light source", { enum: ["sprite", "tiled", "text", "light"] }),
  w: num("Default width in px"),
  h: num("Default height in px"),
  solid: str("Physics: none; solid = wall/floor; jumpthru = one-way platform; ladder = climbable", { enum: ["none", "solid", "jumpthru", "ladder"] }),
  role: str(
    "Built-in behaviour: hazard kills; pickup is collected (coin=true counts coins); checkpoint; goal moves to to_level; enemy walks left-right and kills; jumpzone makes enemies jump; button opens gates with the same key; gate; spawn = start point (hidden); respawn; spring launches the player",
    { enum: ["none", "hazard", "pickup", "checkpoint", "goal", "enemy", "jumpzone", "button", "gate", "spawn", "respawn", "spring"] },
  ),
  hidden: bool("Invisible in game (zones, triggers)"),
  coin: bool("pickup: counts as a coin"),
  per_player: bool("pickup: each player collects separately"),
  to_level: str("goal: target level name"),
  speed: num("enemy: speed px/s"),
  jump: num("enemy: jump strength"),
  text: str("text: content; placeholders {coins} {left} {time} {player}"),
  color: str("text: color #rrggbb"),
  font_size: num("text: font size"),
  radius: num("light: radius px"),
  push_up: num("spring: launch speed upwards px/s (e.g. 800)"),
  hitbox: arr(num("fraction"), "Collision box as fractions of size [x, y, w, h], e.g. [0.1, 0.2, 0.8, 0.8]"),
  image: str("Existing image asset name to use as the look (first animation)"),
  image_attachment: int("Use an image the user attached in this chat (1-based index) as the look"),
  draw: obj(
    {
      shape: str("Simple drawn look when there is no image", { enum: ["rect", "round", "circle", "triangle", "spikes", "coin", "brick", "grass", "star", "heart", "flag", "cloud"] }),
      color: str("Main color #rrggbb"),
      color2: str("Second color #rrggbb"),
    },
    ["shape", "color"],
    "Generate a simple pixel-art image for the object",
  ),
};

const INST_FIELDS: Record<string, S> = {
  obj: str("Object name"),
  x: num("Left X in px (x grows right)"),
  y: num("Top Y in px (y grows DOWN)"),
  w: num("Width (default: object width; stretch tiled objects)"),
  h: num("Height"),
  layer: str("bg = behind, main = game, hud = fixed on screen", { enum: ["bg", "main", "hud"] }),
  z: int("Draw order inside the layer"),
  angle: num("Rotation degrees"),
  flip: bool("Mirror horizontally"),
  name: str("Instance name for scripts (else the object name)"),
  key: int("button/gate: link key"),
  parallax: num("bg: 0-1 slower scrolling"),
  opacity: num("0-1"),
};

export const TOOLS_2D = [
  READ_SKILL,
  fn("get_overview", "Summary of the whole 2D game: levels (size, instance counts, settings), objects (kind, role, solid, size, animations), characters, image/sound assets, physics, scripts, GUIs, the level open in the editor, the visible area and the selection. Call this first."),
  fn(
    "find_instances",
    "List object instances on a level (id, object, x, y, w, h, layer, angle...).",
    obj({
      level: str("Level name (default: open level)"),
      obj: str("Only instances of this object (name)"),
      area: obj({ x: num("Left"), y: num("Top"), w: num("Width"), h: num("Height") }, ["x", "y", "w", "h"]),
      selected: bool("Only the user's selection"),
      limit: int("Max (default 100, max 400)"),
    }),
  ),
  fn(
    "save_objects",
    "Create objects (types of things to place) or update existing ones with the same name. A new object needs a look: image, image_attachment or draw (except hidden zones and text/light).",
    obj({ objects: arr(obj(OBJ_FIELDS, ["name"]), "Objects") }, ["objects"]),
  ),
  fn("delete_objects", "Delete objects (and all their instances) by name.", obj({ names: arr(str("name"), "Object names") }, ["names"])),
  fn(
    "place_instances",
    "Place objects on a level. Platformer: the player is about 32x48 px, jumps up to ~200 px high and ~250 px far with default physics (keep gaps ≤ 180 px and steps ≤ 130 px to be safe). Ground usually: tiled solid object stretched wide.",
    obj({ level: str("Level name (default: open level)"), items: arr(obj(INST_FIELDS, ["obj", "x", "y"]), "Instances (max 500 per call)") }, ["items"]),
  ),
  fn(
    "update_instances",
    "Change or move instances by id.",
    obj(
      {
        level: str("Level name (default: open level)"),
        changes: arr(obj({ id: str("Instance id"), set: obj(INST_FIELDS, [], "Fields to set"), move: obj({ dx: num("dX"), dy: num("dY") }) }, ["id"]), "Changes"),
      },
      ["changes"],
    ),
  ),
  fn(
    "delete_instances",
    "Delete instances by id, or all instances of an object on a level.",
    obj({ level: str("Level name (default: open level)"), ids: arr(str("id"), "Instance ids"), obj: str("Or: object name") }),
  ),
  fn(
    "manage_level",
    "Create, change, delete or open a level. Only given fields change.",
    obj(
      {
        action: str("What to do", { enum: ["create", "update", "delete", "open_in_editor", "set_start"] }),
        name: str("Level name"),
        new_name: str("update: rename"),
        background: str("Background color #rrggbb"),
        zoom: num("View zoom (2 = pixels twice as big)"),
        kill_y: num("Falling below this Y kills (very large = off)"),
        menu: bool("Menu level: no player character, fixed camera (title screens, GUI levels)"),
        top_down: bool("Top-down RPG view: no gravity, 4-direction movement"),
        ambient: str("Darkness color #rrggbb (lights brighten); empty = off"),
        restart_on_death: bool("Death without checkpoint restarts the level"),
        selectable: bool("Can be chosen from the game menu"),
        add_spawn: bool("create: add a spawn point at x=40,y=100 (default true)"),
      },
      ["action", "name"],
    ),
  ),
  fn(
    "physics",
    "Change platformer physics (only given fields).",
    obj({ gravity: num("px/s² (default 525)"), jumpSpeed: num("px/s"), maxSpeed: num("px/s"), acceleration: num(""), deceleration: num(""), maxFallSpeed: num(""), ladderSpeed: num("") }),
  ),
  ...SCRIPT_TOOLS,
  ...GUI_TOOLS,
  ...MEDIA_TOOLS,
  fn(
    "run_test",
    "Run the 2D game in a headless simulation (with your unsaved changes) and report chat messages, script errors, prints, level changes and GUI changes. Players start on the start level.",
    obj({ seconds: num("1-60, default 10"), players: int("1-3"), actions: arr(TEST_ACTION, "What players do") }),
  ),
  fn("show_to_user", "Open a level and select instances so the user sees your work.", obj({ level: str("Level name"), ids: arr(str("id"), "Instance ids") })),
];

export const MAX_ASSISTANT_STEPS = 40;

/** czy odpowiedź to prośba o pozwolenie na dalszą pracę ("napisz dalej", "czy mam kontynuować?") */
export const asksToContinue = (text: string) =>
  /(napisz|powiedz|wpisz)[^.!?\n]{0,20}[„"'*]+\s*(dalej|kontynuuj)|czy (mam )?(kontynuowa|robi[ćc] dalej|działa[ćc] dalej)|(should|shall) i (continue|proceed)/i.test(text.slice(-400));
