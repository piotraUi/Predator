// Ekran gry - łączy się z serwerem, steruje postacią i pokazuje innych graczy.
import { ANIME_ANIMS, BUILTIN_TOOLS } from "../../../shared/animePack.ts";
import { toolHold } from "./toolHold.ts";
import { openRoomsWindow } from "./rooms.ts";
import { PadMenuNav, type PadState } from "../engine/gamepad.ts";
import { GuiOverlay } from "../ui/guiOverlay.ts";
import { MAIN_PLACE } from "../../../shared/places.ts";
import {
  ArcRotateCamera,
  Color3,
  Matrix,
  MeshBuilder,
  PointLight,
  Scene,
  SpotLight,
  StandardMaterial,
  Tools,
  Vector3,
  type AbstractMesh,
} from "@babylonjs/core";
import { AdvancedDynamicTexture, Rectangle, TextBlock } from "@babylonjs/gui";
import { Client } from "colyseus.js";
import { DEFAULT_AVATAR } from "../../../shared/catalog.ts";
import { LocalRoom, type GameConnection } from "./connection.ts";
import type { ActionAnim, Anim, Avatar, ChatMsg, Emote, NetPlayer, Part, ToolDef, WorldData } from "../../../shared/types.ts";
import { DEFAULT_LIGHT, EMOTES, FREE_EMOTES, SHOP_EMOTES } from "../../../shared/types.ts";
import { getToken, wsUrl } from "../api.ts";
import { GAME_PROTOCOL } from "../../../shared/types.ts";
import { gameShop } from "./gameShop.ts";
import { EMOTE_ALIASES, EMOTE_LABELS } from "./emotes.ts";
import { ownedUgcAnims, playAnimId, ugcEmoteLabel } from "./ugcEmotes.ts";
import { ugcItemName } from "../engine/ugcItems.ts";
import { openGameReport, playersPanel } from "./playersPanel.ts";
import { chaosFx } from "./chaosFx.ts";
import { safety } from "../safety.ts";
import { TerrainGrid } from "../../../shared/terrain.ts";
import { babylonRideHost, drive, forward, Rides, startDrive, type DriveState, type Pose, type Ride } from "./vehicles.ts";
import { openInviteFriends } from "./inviteFriends.ts";
import { VoiceChat } from "./voice.ts";
import { chatBox } from "./chatBox.ts";
import { promptBox, type PromptMsg } from "./promptBox.ts";
import { setupVoxels, type VoxelPlay } from "./voxelPlay.ts";
import { GameAudio } from "./audio3d.ts";
import { AvatarModel } from "../engine/avatar.ts";
import { Input } from "../engine/input.ts";
import { CollisionWorld, PLAYER_RADIUS, raycastParts, stepBody, SWIM_CHEST, waterAt, type Body, type SwimInput } from "../../../shared/physics.ts";
import { createEngine, WorldView } from "../engine/world.ts";
import { session } from "../state.ts";
import { h, isTouch, toast } from "../ui/dom.ts";
import { soundCreditsButton } from "./soundCredits.ts";
import { hexColor } from "../engine/world.ts";
import { GAME_INPUTS, lookRadPerPx, pointerButtons, robloxCamera, setCameraFirstPerson } from "../engine/camera.ts";
import { Hotbar } from "./hotbar.ts";
import { RuinSound } from "./ruinSfx.ts";
import { ruinOverlay } from "./ruinOverlay.ts";
import { cleanRuin, skyCurve } from "../../../shared/ruin.ts";
import type { AnimeFx } from "../../../shared/animePack.ts";
import { toolClip, useClipOf } from "../../../shared/toolAnim.ts";
import { openSettings, settings } from "../settings.ts";
import { icon } from "../ui/icons.ts";

interface Remote {
  model: AvatarModel;
  tag: Rectangle;
  hpBar: Rectangle;
  hpFill: Rectangle;
  username: string;
  avatar: Avatar;
  tx: number; ty: number; tz: number; tr: number;
}

export interface InitMsg {
  you: string;
  world: Omit<WorldData, "scripts">;
  info: { id: number; name: string; ownerName: string; isOwner: boolean };
  players: NetPlayer[];
  spawn: { x: number; y: number; z: number };
  inventory: string[];
  /** przedmioty zużywalne: ile użyć zostało */
  uses?: Record<string, number>;
  /** skrypty gracza (Lua działające w przeglądarce) */
  clientScripts?: { name: string; source: string }[];
  /** skrypty z drzewa obiektów (Studio 3D v2): kopia drzewa bez kodu serwera; LocalScripty gracza uruchamiają się na niej (zmiany drzewa: wiadomość "tev") */
  tree?: { file: import("../../../shared/inst/serialize.ts").TreeFile; place?: string };
  /** filmy grające na ekranach (Kino) - gracz dołączający w trakcie seansu widzi ten sam moment */
  videos?: import("../../../shared/video.ts").ScreenVideoMsg[];
  /** konto z zakładką Cheaty w menu (tylko GutoKid i ???, patrz shared/cheats.ts) */
  cheats?: boolean;
}

const WALK_SPEED = 16;
/** w wodzie płynie się wolniej */
const SWIM_SLOW = 0.7;
const JUMP_POWER = 50;
const BOUNCE_POWER = 110;
const SEND_EVERY = 1 / 15;

export function playScreen(
  root: HTMLElement,
  params: {
    worldId?: number;
    roomId?: string;
    /** załóż nowy serwer zamiast dołączać do istniejącego */
    newServer?: boolean;
    /** kod prywatnego serwera (do zaproszeń) */
    privateCode?: string;
    /** gra uruchomiona lokalnie, bez serwera (test ze Studio) */
    offline?: { name: string; data: WorldData; onLog?: (text: string, error: boolean, script?: string, line?: number) => void };
    /** dokąd wrócić po wyjściu z gry */
    back?: { screen: string; params?: Record<string, unknown> };
    /** połączenie już nawiązane przez ekran startu gry (launch.ts) */
    conn?: GameConnection;
    init?: InitMsg;
  },
  go: (screen: string, params?: Record<string, unknown>) => void,
): () => void {
  const canvas = h("canvas", { class: "game-canvas" });
  const loading = h("div", { class: "loading" }, h("div", { class: "spinner" }), "Łączenie z grą…​");
  // niebieski filtr, gdy kamera jest pod wodą (pod interfejsem gry)
  const tint = h("div", { class: "underwater-tint" });
  const wrap = h("div", { class: "play-screen" }, canvas, tint, loading);
  root.append(wrap);

  const { engine, dispose: disposeEngine } = createEngine(canvas);
  const scene = new Scene(engine);
  const gui = AdvancedDynamicTexture.CreateFullscreenUI("ui", true, scene);
  const input = new Input(wrap, (k) =>
    k === "ps" ? "✕ skok, R2 narzędzie, L1/R1 zmiana, prawa gałka kamera, □ wsiądź, △ emotki, Options menu" : "A skok, RT narzędzie, LB/RB zmiana, prawa gałka kamera, X wsiądź, Y emotki, Menu = menu",
  );
  input.padDpadMoves = false;
  const padNav = new PadMenuNav();
  let room: GameConnection | null = null;
  let leaving = false;
  let disposed = false;
  const back = () => go(params.back?.screen ?? "home", params.back?.params);
  // w trybie offline gramy bez konta - domyślny wygląd
  const me = session.user ?? { id: 0, username: "Gracz", coins: 0, avatar: DEFAULT_AVATAR, inventory: [] as string[] };
  // emotki ze sklepu - tylko kupione (w teście offline wszystkie)
  const hasEmote = (e: Emote) => (FREE_EMOTES as Emote[]).includes(e) || !!params.offline || me.inventory.includes(e);

  const join: Promise<GameConnection> = params.conn
    ? Promise.resolve(params.conn)
    : params.offline
    ? Promise.resolve(new LocalRoom(params.offline.data, params.offline.name, me, undefined, params.offline.onLog))
    : (() => {
        const client = new Client(wsUrl());
        const joining = params.roomId
          ? client.joinById(params.roomId, { token: getToken(), v: GAME_PROTOCOL })
          : params.newServer
          ? client.create("world", { worldId: params.worldId, token: getToken(), v: GAME_PROTOCOL })
          : client.joinOrCreate("world", { worldId: params.worldId, token: getToken(), v: GAME_PROTOCOL });
        return joining.then((r) => r as unknown as GameConnection);
      })();

  // gdy serwer gry nie odpowiada (np. zablokowany port), nie czekamy w nieskończoność
  let started = false;
  const joinTimeout = setTimeout(() => {
    if (started || disposed) return;
    toast("Serwer gry nie odpowiada - sprawdź połączenie i spróbuj ponownie", "error");
    leaving = true;
    room?.leave();
    back();
  }, 20_000);

  join
    .then((r) => {
      if (disposed) {
        r.leave();
        return;
      }
      room = r;
      if (params.init) start(r, params.init);
      else r.onMessage("init", (m: InitMsg) => start(r, m));
      r.onLeave((code) => {
        if (!leaving && !disposed) {
          toast(code === 4000 ? "Wyrzucono z gry" : code === 4002 ? "Serwer został zrestartowany - wejdź ponownie" : "Rozłączono z serwerem", "error");
          back();
        }
      });
      r.onError((_code, message) => toast("Błąd: " + (message ?? "?"), "error"));
    })
    .catch((e: Error) => {
      toast(e.message?.includes("full") ? "Serwer gry jest pełny" : "Nie udało się dołączyć: " + e.message, "error");
      back();
    });

  function start(r: GameConnection, init: InitMsg) {
    started = true;
    clearTimeout(joinTimeout);
    loading.remove();
    const world = new WorldView(scene, { shadows: true, skyColor: init.world.skyColor, skybox: init.world.skybox });
    const parts = new Map<string, Part>(init.world.parts.map((p) => [p.id, p]));
    world.load(init.world.parts);
    for (const [id, m] of world.meshes) {
      if (parts.get(id)?.spin) continue; // kręcące się klocki muszą się ruszać
      m.freezeWorldMatrix();
      m.doNotSyncBoundingInfo = true;
    }
    const collisions = new CollisionWorld(init.world.parts, (init.world.meshes ??= {}));
    // teren z Studia: rysowanie i kolizje
    const terrain = TerrainGrid.decode(init.world.terrain);
    collisions.terrain = terrain;
    world.setTerrain(terrain);
    const gravity = init.world.gravity;
    const toolsById = new Map<string, ToolDef>([...BUILTIN_TOOLS, ...init.world.tools].map((t) => [t.id, t]));
    const toolDefs = (ids: string[]) => ids.map((id) => toolsById.get(id)).filter((t): t is ToolDef => !!t);
    world.setTools(init.world.tools);
    const charsById = new Map(init.world.characters.map((c) => [c.id, c]));
    // animacje gry + wbudowane (pakiet anime bota Predator)
    const animsById = new Map([...ANIME_ANIMS, ...init.world.animations].map((a) => [a.id, a]));
    world.setCharacters(init.world.characters, init.world.animations);
    /** postać ze świata dla gracza: ustawiona skryptem albo "postać graczy" z ustawień gry */
    const charFor = (id: string | null) => charsById.get(id ?? "") ?? charsById.get(init.world.playerCharacter ?? "") ?? null;

    // ---------- kamera ----------
    // ustawienia jak w Robloxie: odległość ~12,5, zoom do 128, FOV 70°
    const camera = new ArcRotateCamera("cam", Math.PI / 2, 1.25, 12.5, new Vector3(0, 5, 0), scene);
    camera.lowerRadiusLimit = 0.5;
    camera.upperRadiusLimit = 128;
    camera.lowerBetaLimit = 0.15;
    camera.upperBetaLimit = Math.PI * 0.7;
    camera.panningSensibility = 0;
    camera.minZ = 0.2;
    camera.maxZ = 2000;
    robloxCamera(camera, GAME_INPUTS);
    camera.attachControl(true);
    // myszką obracamy prawym przyciskiem (lewy = używanie narzędzi), palcem - jak dotąd
    cleanups.push(pointerButtons(camera, canvas, [2]));
    // na starcie patrzymy w stronę środka mapy (kamera za plecami gracza)
    camera.alpha = Math.atan2(init.spawn.z, init.spawn.x);
    // świat z bloków: jak w Minecrafcie zaczynamy w pierwszej osobie
    if (init.world.blocks) camera.radius = 1;
    // odległość kamery wybrana przez gracza (kółko / szczypanie) - kolizja może ją chwilowo skrócić
    let wantRadius = camera.radius;
    let setRadius = camera.radius;

    // ---------- pierwsza osoba ----------
    // włącza się po mocnym przybliżeniu kamery; kamera jest w oczach, patrząc w dół widać swoje ciało
    const FP_ENTER = 2;
    const FP_EXIT_RADIUS = 5;
    let fp = false;
    const crosshair = h("div", { class: "fp-cross hidden" });
    wrap.append(crosshair);
    const touchDevice = matchMedia("(pointer: coarse)").matches;
    /** gracz sam wyszedł z łapania myszki (Esc) - wtedy myszka jest wolna do klikania w menu */
    let fpFreed = false;
    function setFirstPersonMode(on: boolean) {
      fp = on;
      fpFreed = false;
      crosshair.classList.toggle("hidden", !on);
      canvas.classList.toggle("fp-mouse", on && !touchDevice);
      setCameraFirstPerson(camera, on);
      // w pierwszej osobie widać bliskie rzeczy (własne ręce) i można patrzeć prawie pionowo w dół i w górę
      camera.minZ = on ? 0.05 : 0.2;
      camera.lowerBetaLimit = on ? 0.05 : 0.15;
      camera.upperBetaLimit = on ? Math.PI * 0.94 : Math.PI * 0.7;
      if (!on && document.pointerLockElement === canvas) document.exitPointerLock();
    }
    // komputer: w pierwszej osobie myszka od razu obraca kamerę (jak w Robloxie), a przy pierwszym
    // kliknięciu albo klawiszu przeglądarka ją łapie (bez tego nie wolno), żeby nie uciekała z okna
    const lockMouse = () => {
      if (!fp || touchDevice || document.pointerLockElement === canvas) return;
      fpFreed = false;
      try {
        canvas.requestPointerLock?.()?.catch?.(() => {});
      } catch {
        /* przeglądarka nie pozwala */
      }
    };
    const onFpDown = () => lockMouse();
    const onFpKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key === "Escape" || (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable))) return;
      if (!fpFreed) lockMouse();
    };
    const onLockChange = () => {
      // wyjście z łapania (Esc) - myszka wolna, dopóki gracz nie kliknie w grę
      if (fp && document.pointerLockElement !== canvas) fpFreed = true;
      canvas.classList.toggle("fp-mouse", fp && !touchDevice && !fpFreed);
    };
    const onFpMove = (e: PointerEvent | MouseEvent) => {
      if (!fp || touchDevice) return;
      const locked = document.pointerLockElement === canvas;
      // bez złapania obracamy tylko, gdy myszka jest nad grą (nie nad menu i przyciskami)
      if (!locked && (fpFreed || e.target !== canvas || e.buttons & 2)) return;
      // przeglądarka zaraz po złapaniu myszki potrafi wysłać jeden ogromny skok - pomijamy go
      if (Math.abs(e.movementX) > 250 || Math.abs(e.movementY) > 250) return;
      const k = lookRadPerPx();
      camera.alpha -= e.movementX * k;
      const b = camera.beta - e.movementY * k * (settings.invertY ? -1 : 1);
      camera.beta = Math.min(camera.upperBetaLimit ?? Math.PI, Math.max(camera.lowerBetaLimit ?? 0, b));
    };
    canvas.addEventListener("pointerdown", onFpDown);
    document.addEventListener("mousemove", onFpMove);
    window.addEventListener("keydown", onFpKey);
    document.addEventListener("pointerlockchange", onLockChange);
    cleanups.push(() => {
      canvas.removeEventListener("pointerdown", onFpDown);
      document.removeEventListener("mousemove", onFpMove);
      window.removeEventListener("keydown", onFpKey);
      document.removeEventListener("pointerlockchange", onLockChange);
      if (document.pointerLockElement === canvas) document.exitPointerLock();
    });

    // ---------- gracz ----------
    const local = new AvatarModel(scene, me.avatar, world.shadows);
    local.setLook(me.avatar, charFor(init.players.find((p) => p.sid === init.you)?.character ?? null));
    /** animacja-emotka włączona przez gracza (przerywa ją ruch) */
    let emoteAnim: string | null = null;
    const body: Body = { ...init.spawn, vx: 0, vy: 0, vz: 0, onGround: false };
    // na starcie postać patrzy w stronę środka mapy
    let ry = Math.hypot(init.spawn.x, init.spawn.z) > 1 ? Math.atan2(init.spawn.x, init.spawn.z) : 0;
    let anim: Anim = "idle";
    let dead = false;
    let walkSpeed = WALK_SPEED;
    /** gracz jest w wodzie */
    let swimming = false;
    let climbing = false;
    let underwater = false;
    let jumpPower = JUMP_POWER;
    let sendTimer = 0;
    let touching = new Set<string>();
    /** klocek pod stopami - gdy skrypt go przesunie, gracz jedzie razem z nim */
    let groundPartId: string | null = null;
    let emote: Emote | null = null;
    let boostUntil = 0;
    let boostMult = 1;
    const lastUse = new Map<string, number>();
    /** siedzenie / pojazd gracza */
    let myRide: Ride | null = null;
    let drv: DriveState | null = null;
    /** po wstaniu chwilę nie siadamy z powrotem na to samo */
    let sitBlockedUntil = 0;
    /** siedzenie, z którego właśnie wstaliśmy - nie siadamy na nie, dopóki go dotykamy */
    let leftSeatId: string | null = null;
    let sitPendingUntil = 0;
    let jumpWasDown = false;
    /** kamera za pojazdem: ostatni ustawiony kąt i pauza, gdy gracz sam kręci kamerą */
    let autoAlpha: number | null = null;
    let camHoldUntil = 0;

    // świat z bloków (Minecraft): rysowanie, kopanie, stawianie, ekwipunek, moby
    const vox: VoxelPlay | null = init.world.blocks
      ? setupVoxels(init.world.blocks, {
          scene, camera, world, wrap, conn: r, body, shadows: world.shadows,
          firstPerson: () => fp,
          dead: () => dead,
          toggleView: () => (camera.radius = fp ? 12 : 1),
        })
      : null;
    if (vox) {
      collisions.voxels = vox.world;
      cleanups.push(() => vox.dispose());
    }

    const spawnPoint = () => {
      const spawns = [...parts.values()].filter((p) => p.kind === "spawn");
      const s = spawns[Math.floor(Math.random() * spawns.length)];
      if (!s && vox) return vox.spawn();
      return s
        ? { x: s.x + (Math.random() - 0.5) * 2, y: s.y + s.sy / 2 + 3, z: s.z + (Math.random() - 0.5) * 2 }
        : { x: 0, y: 5, z: 0 };
    };

    /** fromServer = serwer już wie (np. zabity bronią) */
    const die = (fromServer = false) => {
      if (dead) return;
      leaveSeat(false);
      dead = true;
      anim = "dead";
      emote = null;
      if (!fromServer) r.send("died");
      hotbar.select(null);
      setHp(0, maxHp);
      setTimeout(() => {
        if (disposed) return;
        Object.assign(body, spawnPoint(), { vx: 0, vy: 0, vz: 0 });
        dead = false;
        anim = "idle";
        boostUntil = 0;
        setHp(maxHp, maxHp);
        r.send("respawned");
      }, 3000);
    };

    // ---------- inni gracze ----------
    const remotes = new Map<string, Remote>();
    const makeTag = (text: string) => {
      const rect = new Rectangle();
      rect.adaptWidthToChildren = true;
      rect.height = "26px";
      rect.cornerRadius = 6;
      rect.thickness = 0;
      rect.background = "rgba(0,0,0,0.35)";
      const t = new TextBlock();
      t.text = text;
      t.color = "white";
      t.fontSize = 15;
      t.resizeToFit = true;
      t.paddingLeft = t.paddingRight = "8px";
      rect.addControl(t);
      gui.addControl(rect);
      return rect;
    };
    const addRemote = (p: NetPlayer) => {
      if (p.sid === init.you || remotes.has(p.sid)) return;
      const model = new AvatarModel(scene, p.avatar as Avatar, world.shadows, true);
      model.setLook(p.avatar as Avatar, charFor(p.character));
      if (p.animation) playAnimId(model, [], p.animation, (id) => animsById.get(id) ?? null);
      model.root.position.set(p.x, p.y, p.z);
      model.setTool(p.tool ? (toolsById.get(p.tool) ?? null) : null);
      const tag = makeTag(p.username);
      tag.linkWithMesh(model.headNode);
      tag.linkOffsetY = -55;
      // pasek zdrowia pod nickiem (widoczny tylko gdy gracz jest ranny)
      const hpBar = new Rectangle();
      hpBar.width = "64px";
      hpBar.height = "7px";
      hpBar.thickness = 0;
      hpBar.cornerRadius = 3;
      hpBar.background = "rgba(0,0,0,0.5)";
      const hpFill = new Rectangle();
      hpFill.thickness = 0;
      hpFill.horizontalAlignment = Rectangle.HORIZONTAL_ALIGNMENT_LEFT;
      hpFill.background = "#2ecc71";
      hpBar.addControl(hpFill);
      gui.addControl(hpBar);
      hpBar.linkWithMesh(model.headNode);
      hpBar.linkOffsetY = -37;
      const rm: Remote = { model, tag, hpBar, hpFill, username: p.username, avatar: p.avatar as Avatar, tx: p.x, ty: p.y, tz: p.z, tr: p.ry };
      remotes.set(p.sid, rm);
      setRemoteHp(rm, p.hp, p.maxHp);
    };
    const setRemoteHp = (rm: Remote, hp: number, max: number) => {
      const k = Math.max(0, Math.min(1, hp / max));
      rm.hpBar.isVisible = k < 1 && k > 0;
      rm.hpFill.width = k * 100 + "%";
      rm.hpFill.background = k > 0.5 ? "#62b36b" : k > 0.25 ? "#e0a63a" : "#d6494f";
    };
    const removeRemote = (sid: string) => {
      const rm = remotes.get(sid);
      if (!rm) return;
      rm.model.dispose();
      rm.tag.dispose();
      rm.hpBar.dispose();
      remotes.delete(sid);
    };
    init.players.forEach(addRemote);
    // miejsce tylko na GUI (np. menu gry): bez postaci, sterowania i innych graczy - kamera powoli krąży
    const guiPlace = !!init.world.currentPlace?.gui;
    if (guiPlace) {
      wrap.classList.add("gui-place");
      local.root.setEnabled(false);
      input.enabled = false;
      camera.radius = 30;
      camera.beta = 1.15;
    }

    // ---------- siedzenia i pojazdy ----------
    const rides = new Rides(babylonRideHost(world), collisions, parts);
    const myPose = (): Pose => ({ x: body.x, y: body.y, z: body.z, ry });
    const exitBtn = h("button", { class: "exit-seat hidden", onClick: () => leaveSeat(true) }, "Wysiądź");
    /** siedzenie w pobliżu - przycisk "Wsiądź" (albo klawisz E) */
    let nearSeat: Part | null = null;
    const enterBtn = h("button", { class: "exit-seat enter hidden", onClick: () => trySit() }, "");
    function trySit() {
      const now = performance.now();
      if (!nearSeat || myRide || dead || now < sitPendingUntil) return;
      r.send("sit", nearSeat.id);
      sitPendingUntil = now + 1000;
    }
    const onSeatKey = (e: KeyboardEvent) => {
      if (e.code === "KeyE" && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLTextAreaElement)) trySit();
    };
    window.addEventListener("keydown", onSeatKey);
    cleanups.push(() => window.removeEventListener("keydown", onSeatKey));
    let seatScan = 0;
    const scanSeats = () => {
      let best: Part | null = null;
      let bestD = Infinity;
      if (!myRide && !dead)
        for (const p of parts.values()) {
          if (p.kind !== "seat" || p.transparency >= 0.999 || rides.taken(p.id)) continue;
          // do pojazdu podchodzi się z boku - zasięg liczymy od całego modelu
          const reach = Math.max(p.sx, p.sz) / 2 + (p.vehicle && p.vehicle !== "skate" ? 8 : 4);
          const d = Math.hypot(p.x - body.x, p.z - body.z);
          if (d < reach && Math.abs(p.y - body.y) < 8 && d < bestD) (best = p), (bestD = d);
        }
      if (best !== nearSeat) {
        nearSeat = best;
        enterBtn.classList.toggle("hidden", !best);
        if (best) enterBtn.textContent = best.vehicle === "car" ? "Wsiądź (E)" : best.vehicle === "boat" ? "Wsiądź (E)" : best.vehicle === "skate" ? "Wskocz na deskę (E)" : "Usiądź (E)";
      }
    };
    /** wstawanie: send = my wstajemy (skok / przycisk); false = serwer już wie (śmierć) */
    function leaveSeat(send: boolean) {
      if (!myRide) return;
      const ride = myRide;
      if (send) r.send("unsit");
      input.flightMode = false;
      rides.end(init.you, myPose());
      myRide = null;
      drv = null;
      exitBtn.classList.add("hidden");
      sitBlockedUntil = performance.now() + 1500;
      // wysiadamy obok pojazdu (z lewej strony), a z krzesła lekko podskakujemy
      leftSeatId = ride.seat.id;
      const [fx, fz] = forward(ry);
      if (ride.type && ride.type !== "skate") {
        body.x += -fz * 3.5;
        body.z += fx * 3.5;
        body.y += 1;
      } else if (!ride.type) {
        // z krzesła wstajemy do przodu
        body.x += fx * (ride.seat.sz / 2 + 1.2);
        body.z += fz * (ride.seat.sz / 2 + 1.2);
      }
      body.vx = body.vz = 0;
      body.vy = jumpPower * 0.5;
      body.onGround = false;
    }
    r.onMessage("seat", (m: { sid: string; id: string | null }) => {
      if (m.sid === init.you) {
        if (!m.id) return leaveSeat(false);
        sitPendingUntil = 0;
        const ride = rides.start(init.you, m.id);
        if (!ride || dead) return;
        myRide = ride;
        drv = ride.type ? startDrive(ride) : null;
        input.flightMode = ride.type === "plane";
        ry = ride.seat.ry * (Math.PI / 180);
        emote = null;
        stopAnimEmote();
        exitBtn.classList.remove("hidden");
        exitBtn.textContent = ride.type === "skate" ? "Zejdź z deski" : ride.type ? "Wysiądź" : "Wstań";
        if (ride.type) toast(ride.type === "skate" ? "Jedziesz! Skok = ollie" : ride.type === "boat" ? "W/S - gaz, A/D - skręt" : "W/S - gaz i hamulec, A/D - skręt, spacja - wysiądź", "info");
        return;
      }
      if (m.id) rides.start(m.sid, m.id);
      else {
        const rm = remotes.get(m.sid);
        rides.end(m.sid, rm ? { x: rm.tx, y: rm.ty, z: rm.tz, ry: rm.tr } : null);
      }
    });
    for (const p of init.players) if (p.seat && p.sid !== init.you) rides.start(p.sid, p.seat);
    if (localStorage.getItem("predator.debug"))
      (window as unknown as { __play: unknown }).__play = { body, parts, rides, get nearSeat() { return nearSeat; }, get myRide() { return myRide; }, get ry() { return ry; }, camera, get fp() { return fp; }, vox, local };

    /** Dymek z wiadomością nad głową gracza (znika po 6 s) */
    const showBubble = (username: string, text: string) => {
      const model =
        username === me.username ? local : [...remotes.values()].find((x) => x.username === username)?.model;
      if (!model) return;
      const rect = new Rectangle();
      rect.adaptWidthToChildren = true;
      rect.adaptHeightToChildren = true;
      rect.cornerRadius = 10;
      rect.thickness = 0;
      rect.background = "rgba(255,255,255,0.92)";
      const t = new TextBlock();
      t.text = text.length > 60 ? text.slice(0, 60) + "…" : text;
      t.color = "#111";
      t.fontSize = 15;
      t.resizeToFit = true;
      t.paddingLeft = t.paddingRight = "10px";
      t.paddingTop = t.paddingBottom = "5px";
      rect.addControl(t);
      gui.addControl(rect);
      rect.linkWithMesh(model.headNode);
      rect.linkOffsetY = -95;
      setTimeout(() => rect.dispose(), 6000);
    };

    // ---------- HUD ----------
    const coinsEl = h("span", null, String(me.coins));
    const chat = chatBox({
      placeholder: "Napisz wiadomość…",
      onSend: (t) => {
        const em = /^\/e(?:mote)?\s+(\S+)/i.exec(t);
        if (em) {
          const e = EMOTE_ALIASES[em[1].toLowerCase()];
          const name = t.replace(/^\/e(?:mote)?\s+/i, "").trim().toLowerCase();
          const own = ownedUgcAnims(me.inventory).find((id) => ugcItemName(id).toLowerCase() === name);
          if (e && hasEmote(e)) startEmote(e);
          else if (own) startAnimEmote(own);
          else if (e) toast("Tę emotkę kupisz w sklepie: Awatar → Emotki", "info");
          else toast("Emotki: /e wave, dance, cheer, point, sit", "info");
        } else r.send("chat", t);
      },
      onTyping: (typing) => (input.enabled = !typing && !guiPlace),
    });
    const board = h("div", { class: "leaderboard hidden" });
    const consoleLog = h("div", { class: "console-log" });
    const consoleBox = h(
      "div",
      { class: "console hidden" },
      h("div", { class: "console-head" }, "Konsola skryptów", h("button", { class: "icon-btn", title: "Zamknij", onClick: () => consoleBox.classList.add("hidden") }, icon("close", 16))),
      consoleLog,
    );
    const menu = h(
      "div",
      { class: "game-menu hidden" },
      h("h3", null, init.info.name),
      h("p", { class: "muted" }, "Twórca: " + init.info.ownerName),
      h("button", { class: "btn", onClick: () => { menu.classList.add("hidden"); die(); } }, "Zresetuj postać (R)"),
      h("button", { class: "btn", onClick: () => openSettings() }, "Ustawienia (czułość kamery)"),
      params.offline ? null : h("button", { class: "btn", onClick: () => (menu.classList.add("hidden"), openInviteFriends(params.privateCode)) }, "Zaproś znajomych"),
      soundCreditsButton(init.world.sounds),
      h("button", { class: "btn", onClick: () => menu.classList.add("hidden") }, "Wróć do gry"),
      h("button", { class: "btn danger", onClick: () => leave() }, "Wyjdź z gry"),
    );
    const topbar = h(
      "div",
      { class: "hud-top" },
      h("button", { class: "hud-btn", onClick: () => menu.classList.toggle("hidden"), title: "Menu" }, icon("menu", 20)),
      chat.button,
      init.info.isOwner
        ? h("button", { class: "hud-btn", onClick: () => consoleBox.classList.toggle("hidden"), title: "Konsola (F9)" }, icon("terminal", 20))
        : null,
      h("div", { class: "hud-title" }, init.info.name),
      h("div", { class: "hud-coins" }, icon("coin", 18), coinsEl),
    );
    // pasek zdrowia gracza
    let maxHp = 100;
    const hpFill = h("div", { class: "hp-fill" });
    const hpText = h("span", { class: "hp-text" }, "100");
    const hpBox = h("div", { class: "hp-bar" }, hpFill, hpText);
    const hurt = h("div", { class: "hurt" });
    let lastHp = 100;
    function setHp(hp: number, max: number) {
      maxHp = max;
      const k = Math.max(0, Math.min(1, hp / max));
      hpFill.style.width = k * 100 + "%";
      hpFill.style.background = k > 0.5 ? "#62b36b" : k > 0.25 ? "#e0a63a" : "#d6494f";
      hpText.textContent = String(Math.round(hp));
      if (hp < lastHp) input.pads.rumble(hp > 0 ? 0.5 : 1, hp > 0 ? 0.3 : 0.8, hp > 0 ? 160 : 450);
      if (hp < lastHp) vox?.hurt();
      if (hp < lastHp && hp > 0) {
        local.flash();
        hurt.classList.remove("on");
        void hurt.offsetWidth;
        hurt.classList.add("on");
      }
      lastHp = hp;
    }

    // ---------- światło, latarka, dźwięki, mowa ----------
    const light = { ...DEFAULT_LIGHT, ...(init.world.light ?? {}) };
    world.setLight(light.brightness, light.fog);
    const audio = new GameAudio(init.world.sounds, init.world.music);
    cleanups.push(() => audio.dispose());
    if (light.flashlight) {
      // latarka świeci tam, gdzie patrzy kamera, a małe światło wokół gracza pozwala widzieć ściany obok
      const torch = new SpotLight("torch", Vector3.Zero(), new Vector3(0, 0, 1), 1.15, 1.5, scene);
      torch.intensity = 2.6;
      torch.range = 90;
      torch.diffuse = new Color3(1, 0.95, 0.8);
      const glow = new PointLight("glow", Vector3.Zero(), scene);
      glow.intensity = 0.45;
      glow.range = 18;
      // mruganie: samo z siebie co jakiś czas (light.flicker) albo na polecenie skryptu (flicker)
      let nextFlicker = performance.now() + 8000 + Math.random() * 12000;
      let flickerUntil = 0;
      r.onMessage("flicker", (secs: number) => (flickerUntil = performance.now() + Math.min(10, Math.max(0.1, Number(secs) || 1)) * 1000));
      scene.onBeforeRenderObservable.add(() => {
        const head = new Vector3(body.x, body.y + 4.4, body.z);
        const dir = camera.target.subtract(camera.position);
        dir.y *= 0.6;
        torch.position.copyFrom(head);
        torch.direction = dir.normalize();
        glow.position.copyFrom(head);
        const now = performance.now();
        if (light.flicker && now > nextFlicker) {
          flickerUntil = now + 400 + Math.random() * 900;
          nextFlicker = now + 7000 + Math.random() * 16000;
        }
        // w czasie mrugania światło gaśnie i zapala się nierówno
        const k = now < flickerUntil ? (Math.random() < 0.45 ? 0.03 : 0.35 + Math.random() * 0.6) : 1;
        torch.intensity = 2.6 * k;
        glow.intensity = 0.45 * k;
      });
    }

    // skrypty gracza (Lua w przeglądarce): efekty, klawisze i zdarzenia do serwera
    void import("./clientScripts.ts").then(({ startClientScripts }) =>
      startClientScripts({
        conn: r,
        scripts: init.clientScripts ?? [],
        tree: init.tree,
      gui: () => guiLayer,
        container: wrap,
        myName: me.username,
        myPos: () => [body.x, body.y, body.z],
        say: (text) => chat.add({ from: "", text, system: true }),
        setLight: (b, fog) => {
          if (b !== undefined) light.brightness = Math.min(1.5, Math.max(0.02, b));
          if (fog !== undefined) light.fog = Math.min(2000, Math.max(0, fog));
          world.setLight(light.brightness, light.fog);
        },
        setSky: (c) => world.setSky(c),
        setSkybox: (id) => (id ? world.setSkybox(id) : world.setSky(init.world.skyColor)),
        playSound: (name) => audio.play(name),
        keysEnabled: () => !chat.typing() && !guiLayer.modal,
      }).then((cs) => (cs ? (disposed ? cs.dispose() : cleanups.push(() => cs.dispose())) : null)),
    );

    // okienko z pytaniem od skryptu (prompt) - odpowiedź trafia do onAnswer
    const showPrompt = promptBox(wrap, (id, text) => r.send("answer", { id, text }), (t, l) => audio.speak(t, l));

    // emotki
    const emoteMenu = h(
      "div",
      { class: "emote-menu hidden" },
      EMOTES.filter(hasEmote).map((e) =>
        h("button", { class: "btn small", onClick: () => (startEmote(e), emoteMenu.classList.add("hidden")) }, EMOTE_LABELS[e]),
      ),
      SHOP_EMOTES.some((e) => !hasEmote(e)) ? h("div", { class: "emote-more" }, "Więcej emotek: Awatar → Emotki") : null,
      // animacje zrobione w edytorze animacji i oznaczone jako emotki
      init.world.animations
        .filter((a) => a.emote)
        .map((a) =>
          h("button", { class: "btn small", onClick: () => (startAnimEmote(a.id), emoteMenu.classList.add("hidden")) }, a.name),
        ),
      // animacje i tańce graczy kupione w sklepie (albo własne)
      ownedUgcAnims(me.inventory).map((id) => {
        const b = h("button", { class: "btn small", onClick: () => (startAnimEmote(id), emoteMenu.classList.add("hidden")) });
        ugcEmoteLabel(id, (l) => (b.textContent = l));
        return b;
      }),
    );
    const startAnimEmote = (id: string) => {
      if (dead) return;
      emote = null;
      emoteAnim = id;
      hotbar.select(null);
      playAnimId(local, [], id, (x) => animsById.get(x) ?? null);
      r.send("anim", id);
    };
    const stopAnimEmote = () => {
      if (!emoteAnim) return;
      emoteAnim = null;
      local.playCustom(null);
      r.send("anim", null);
    };
    const startEmote = (e: Emote) => {
      if (!dead && body.onGround) {
        emote = e;
        hotbar.select(null);
      }
    };
    topbar.insertBefore(
      h("button", { class: "hud-btn", onClick: () => emoteMenu.classList.toggle("hidden"), title: "Emotki" }, icon("smile", 20)),
      topbar.querySelector(".hud-title"),
    );

    // przycisk akcji na dotyku (strzał / cios w stronę środka ekranu)
    const actionBtn = h("div", { class: "action-btn hidden" }, icon("sword", 30));
    // narzędzie: wciśnięcie używa od razu, trzymanie powtarza po odnowieniu
    const holdUse = toolHold(canvas, { holding: () => !!hotbar.current, use: (x, y) => useTool(x, y), firstPerson: () => fp });
    holdUse.button(actionBtn);
    cleanups.push(() => holdUse.dispose());

    const hotbar = new Hotbar(wrap, (id) => {
      const def = id ? (toolsById.get(id) ?? null) : null;
      local.setTool(def);
      if (def?.uses) local.toolLeft = hotbar.left(def);
      r.send("equip", id);
      if (def) emote = null;
      actionBtn.classList.toggle("hidden", !def || !isTouch());
      if (def) actionBtn.replaceChildren(icon(def.type === "ranged" ? "target" : def.type === "melee" ? "sword" : "hand", 30));
      canvas.classList.toggle("aiming", def?.type === "ranged");
    });
    hotbar.set(toolDefs(init.inventory));
    if (init.uses) hotbar.setUses(init.uses);

    wrap.append(topbar, chat.box, board, consoleBox, menu, hpBox, hurt, emoteMenu, actionBtn, exitBtn, enterBtn);
    // czat głosowy ze znajomymi (tylko w grze na serwerze); poziom głosu porusza ustami twarzy animowanych
    let voiceChat: VoiceChat | null = null;
    if (!params.offline) {
      const voice = new VoiceChat(r, init.you);
      voiceChat = voice;
      // głos cichnie z odległością, a przy nicku mówiącej osoby pokazuje się 🔊
      voice.volumeFor = (sid) => {
        const rm = remotes.get(sid);
        if (!rm) return 1;
        const d = Math.hypot(rm.tx - body.x, rm.ty - body.y, rm.tz - body.z);
        return d < 25 ? 1 : Math.max(0.08, 1 - (d - 25) / 140);
      };
      voice.onReport = (sid, username) => openGameReport(r, { sid, username }, true);
      voice.onSpeaking = (sid, on) => {
        const rm = remotes.get(sid);
        const t = rm?.tag.children[0] as TextBlock | undefined;
        if (rm && t) t.text = (on ? "• " : "") + rm.username;
      };
      topbar.insertBefore(voice.button, topbar.querySelector(".hud-title"));
      wrap.append(voice.panel);
      cleanups.push(() => voice.dispose());
    }
    // gracze na serwerze: znajomi / zablokuj / zgłoś
    if (!params.offline) {
      const pp = playersPanel(r, () => [...remotes.entries()].map(([sid, rm]) => ({ sid, username: rm.username })));
      topbar.insertBefore(pp.button, topbar.querySelector(".hud-title"));
    }
    // sklep gry (pokazuje się, gdy gra ma produkty)
    const shop = gameShop(r, { offline: !!params.offline, onCoins: (c) => (coinsEl.textContent = String(c)) });
    topbar.insertBefore(shop.button, topbar.querySelector(".hud-title"));
    cleanups.push(() => shop.dispose());

    const addChat = (m: ChatMsg) => {
      // wiadomości zablokowanych graczy nie pokazujemy
      if (!m.system && safety.isBlockedName(m.from)) return;
      chat.add(m);
      if (!m.system) showBubble(m.from, m.text);
    };
    const onKey = (e: KeyboardEvent) => {
      if (chat.typing()) return;
      if (e.key === "Enter" || e.key === "/") {
        e.preventDefault();
        chat.focus();
      } else if (e.code === "KeyR") die();
      else if (/^Digit[1-9]$/.test(e.code)) !vox && hotbar.toggle(Number(e.code.slice(5)) - 1);
      else if (e.code === "Digit0" || e.code === "Backquote") hotbar.select(null);
      else if (e.key === "Escape") menu.classList.toggle("hidden");
      else if (e.key === "F9" && init.info.isOwner) consoleBox.classList.toggle("hidden");
      else if (e.key === "F2") {
        // zrzut ekranu gry do pliku PNG
        e.preventDefault();
        Tools.CreateScreenshot(engine, camera, { width: canvas.width, height: canvas.height }, (data) => {
          const a = document.createElement("a");
          a.href = data;
          a.download = `${init.info.name || "predator"}-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, "-")}.png`;
          a.click();
          toast("Zapisano zrzut ekranu", "good");
        });
      }
    };
    window.addEventListener("keydown", onKey);
    cleanups.push(() => window.removeEventListener("keydown", onKey));

    // ---------- wiadomości z serwera ----------
    r.onMessage("join", (p: NetPlayer) => addRemote(p));
    r.onMessage("leave", (sid: string) => removeRemote(sid));
    r.onMessage("chat", (m: ChatMsg) => addChat(m));
    r.onMessage("s", (snap: [string, number, number, number, number, Anim][]) => {
      for (const [sid, x, y, z, rot, a] of snap) {
        const rm = remotes.get(sid);
        if (!rm) continue;
        rm.tx = x;
        rm.ty = y;
        rm.tz = z;
        rm.tr = rot;
        rm.model.anim = a;
      }
    });
    r.onMessage("part", (changes: (Partial<Part> & { id: string; tw?: number })[]) => {
      for (const { tw, ...c } of changes) {
        const p = parts.get(c.id);
        if (!p) continue;
        // płynne przesunięcie (tweenPart): startuje tam, gdzie klocek jest teraz widoczny
        const from = tw ? (world.meshes.get(c.id)?.position.clone() ?? new Vector3(p.x, p.y, p.z)) : null;
        if (c.id === groundPartId && body.onGround) {
          // ruchoma platforma - przesuwamy gracza o tyle samo
          body.x += (c.x ?? p.x) - p.x;
          body.y += (c.y ?? p.y) - p.y + ((c.sy ?? p.sy) - p.sy) / 2;
          body.z += (c.z ?? p.z) - p.z;
        }
        Object.assign(p, c);
        const mesh = world.meshes.get(p.id);
        mesh?.unfreezeWorldMatrix();
        // przesunięty klocek - obwiednia też (inaczej znika z widoku w nowym miejscu)
        if (mesh) mesh.doNotSyncBoundingInfo = false;
        world.apply(p);
        const fresh = world.meshes.get(p.id);
        if (!p.spin && fresh) {
          fresh.freezeWorldMatrix();
          fresh.doNotSyncBoundingInfo = true;
        }
        if (from && tw) world.tween(p.id, from, tw);
        collisions.set(p);
      }
    });
    r.onMessage("partAdd", (p: Part) => {
      parts.set(p.id, p);
      world.add(p);
      collisions.set(p);
    });
    r.onMessage("partRemove", (id: string) => {
      parts.delete(id);
      world.remove(id);
      collisions.remove(id);
    });
    r.onMessage("kill", () => die(true));
    r.onMessage("inv", (ids: string[]) => hotbar.set(toolDefs(ids)));
    r.onMessage("uses", (u: Record<string, number>) => {
      hotbar.setUses(u);
      const cur = hotbar.current;
      if (cur?.uses) local.toolLeft = hotbar.left(cur);
    });
    r.onMessage("picked", (id: string) => {
      const t = toolsById.get(id);
      if (t) toast(`Podniesiono: ${t.name} (klawisz ${hotbar.indexOf(id) + 1})`, "good");
    });
    r.onMessage("eq", (m: { sid: string; tool: string | null }) => {
      if (m.sid === init.you) return;
      remotes.get(m.sid)?.model.setTool(m.tool ? (toolsById.get(m.tool) ?? null) : null);
    });
    r.onMessage("act", (m: { sid: string; type: ActionAnim | null; tool: string; from?: number[]; to?: number[]; anim?: string; left?: number }) => {
      if (m.sid === init.you) return;
      // własny ruch użycia (animacja z edytora) - jeśli jej nie znamy, gotowy ruch
      const own = typeof m.anim === "string" ? init.world.animations.find((a) => a.id === m.anim) : undefined;
      remotes.get(m.sid)?.model.playAction(m.type, own ? useClipOf(own) : null, own ? "c:" + own.id : undefined, typeof m.left === "number" ? m.left : undefined);
      if (m.from && m.to) tracer(Vector3.FromArray(m.from), Vector3.FromArray(m.to), toolsById.get(m.tool)?.color);
    });
    r.onMessage("hp", (m: { sid: string; hp: number; max: number }) => {
      if (m.sid === init.you) return setHp(m.hp, m.max);
      const rm = remotes.get(m.sid);
      if (!rm) return;
      const before = rm.hpFill.width;
      setRemoteHp(rm, m.hp, m.max);
      if (m.hp > 0 && before !== rm.hpFill.width) rm.model.flash();
    });
    // przymierzanie ubrań przez skrypt gry (tryOn): tymczasowy wygląd gracza w tej grze
    const worn = new Map<string, Avatar>();
    chaosFx(r);
    // wielka walka - koniec świata w zapasowym silniku: piekielny odcień nieba, czerwona poświata, napisy, drgania obrazu
    // i dźwięki (zniszczenia mapy przychodzą jako zwykłe zmiany klocków; efektów 3D z Apexa tu nie ma)
    const ruinSnd = new RuinSound();
    const ruinOv = ruinOverlay(wrap, { shake: canvas as HTMLCanvasElement });
    cleanups.push(() => (ruinSnd.dispose(), ruinOv.dispose(), world.setHellTint(0)));
    const ruinCur = { sky: 0, rift: 0 };
    let ruinTimer = 0;
    r.onMessage("ruin", (m: unknown) => {
      const s = cleanRuin(m);
      const goal = { sky: s.on ? s.sky : 0, rift: s.on ? s.rift : 0 };
      ruinOv.set(goal.sky, goal.rift, s.on ? s.rumble : 0);
      ruinSnd.ambient(s.on ? s.rumble * 0.8 + s.sky * 0.15 : 0, s.on && s.fires.length ? 0.3 : 0);
      // niebo dochodzi do celu płynnie (kopuła nieba przeliczana najwyżej kilka razy na sekundę)
      clearInterval(ruinTimer);
      ruinTimer = window.setInterval(() => {
        ruinCur.sky += (goal.sky - ruinCur.sky) * 0.15;
        if (Math.abs(goal.sky - ruinCur.sky) < 0.01) ruinCur.sky = goal.sky;
        world.setHellTint(skyCurve(ruinCur.sky));
        if (ruinCur.sky === goal.sky) clearInterval(ruinTimer);
      }, 200);
    });
    cleanups.push(() => clearInterval(ruinTimer));
    r.onMessage("afx", (m: AnimeFx) => {
      if (!m || typeof m !== "object") return;
      const me = local.root.position;
      const d = (x: number, z: number) => Math.hypot(me.x - x, me.z - z);
      if (m.k === "banner" && typeof m.text === "string") ruinOv.banner(m.text, Number(m.secs) || 2.5, m.c);
      else if (m.k === "meteor" && Array.isArray(m.to)) ruinSnd.meteor(Number(m.secs) || 1.5, d(m.to[0], m.to[2]));
      else if (m.k === "boom") (ruinSnd.boom(d(m.x, m.z), !!m.big), ruinOv.kick(Math.max(0, 1 - d(m.x, m.z) / 40)));
      else if (m.k === "bolt") ruinSnd.thunder(d(m.x, m.z));
      else if (m.k === "shock") (ruinSnd.shock(d(m.x, m.z)), ruinOv.kick(Math.max(0, 1.4 - d(m.x, m.z) / m.r)));
      else if (m.k === "skycrack") (ruinSnd.skyCrack(), ruinOv.kick(0.6));
      else if (m.k === "quake") ruinOv.kick(Math.max(0, (m.p ?? 1) * 0.5 * (1 - d(m.x, m.z) / m.r)));
    });
    r.onMessage("wear", (m: { sid: string; avatar: Avatar }) => {
      worn.set(m.sid, m.avatar);
      (m.sid === init.you ? local : remotes.get(m.sid)?.model)?.setAvatar(m.avatar);
    });
    r.onMessage("char", (m: { sid: string; character: string | null }) => {
      const model = m.sid === init.you ? local : remotes.get(m.sid)?.model;
      const avatar = worn.get(m.sid) ?? (m.sid === init.you ? me.avatar : (remotes.get(m.sid)?.avatar ?? me.avatar));
      model?.setLook(avatar, charFor(m.character));
    });
    r.onMessage("panim", (m: { sid: string; anim: string | null }) => {
      if (m.sid === init.you) {
        // animację włączoną przez skrypt gracz widzi u siebie; własną emotkę już odtwarza
        if (m.anim !== emoteAnim) {
          emoteAnim = null;
          playAnimId(local, [], m.anim, (id) => animsById.get(id) ?? null);
        }
        return;
      }
      const model = remotes.get(m.sid)?.model;
      if (model) playAnimId(model, [], m.anim, (id) => animsById.get(id) ?? null);
    });
    // ---------- GUI gry i miejsca (places) ----------
    const guiLayer = new GuiOverlay(wrap, init.world.guis ?? [], (g, e, t) => r.send("gui", t === undefined ? { g, e } : { g, e, t }));
    guiLayer.setWhere(init.world.currentPlace?.id ?? MAIN_PLACE);
    cleanups.push(() => guiLayer.dispose());
    r.onMessage("gui", (m: { open: string[]; text: Record<string, string> }) => guiLayer.setState(m));
    // skrypt albo przycisk GUI przenosi do innego miejsca gry: łączymy się z serwerem tamtego miejsca
    r.onMessage("place", (m: { id: string; name: string }) => {
      if (leaving) return;
      leaving = true;
      toast(`${m.name}`, "info");
      // miejsce startowe gry = bez id (ten sam serwer co dla nowych graczy)
      const start = init.world.startPlace ?? MAIN_PLACE;
      go("play", {
        ...(params.worldId !== undefined ? { worldId: params.worldId } : {}),
        ...(params.privateCode ? { privateCode: params.privateCode } : {}),
        ...(params.offline ? { offline: params.offline } : {}),
        ...(params.back ? { back: params.back } : {}),
        ...(m.id !== start ? { place: m.id } : params.offline ? { place: m.id } : {}),
      });
    });
    // pokoje (multiplayer) i wyjście z gry - przycisk GUI albo skrypt
    let inRoom = false;
    r.onMessage("rooms", (m: { target?: string; max?: number }) =>
      openRoomsWindow({
        worldId: params.worldId,
        target: m?.target ?? "",
        max: m?.max,
        offline: !!params.offline,
        go,
        back: inRoom ? params.back : { screen: "play", params: { worldId: params.worldId, ...(params.back ? { back: params.back } : {}) } },
        leave: () => {
          leaving = true;
          room?.leave();
        },
      }),
    );
    r.onMessage("exit", () => leave());
    r.onMessage("travel", (m: { worldId?: number }) => {
      if (!m?.worldId || params.offline) return;
      leaving = true;
      room?.leave();
      go("play", { worldId: m.worldId, back: params.back });
    });
    r.onMessage("room", (m: { name: string; code?: string }) => {
      inRoom = true;
      const title = topbar.querySelector(".hud-title");
      if (title) title.textContent = `${init.info.name} · ${m.name}${m.code ? ` (kod ${m.code})` : ""}`;
      toast(`Pokój „${m.name}”` + (m.code ? ` - kod dla znajomych: ${m.code}` : ""), "good");
    });
    r.onMessage("sky", (c: string) => world.setSky(c));
    r.onMessage("skybox", (id: string) => (id ? world.setSkybox(id) : world.setSky(init.world.skyColor)));
    r.onMessage("light", (l: { brightness?: number; fog?: number }) => {
      if (typeof l.brightness === "number") light.brightness = l.brightness;
      if (typeof l.fog === "number") light.fog = l.fog;
      world.setLight(light.brightness, light.fog);
    });
    r.onMessage("sound", (m: { name: string }) => audio.play(m.name));
    r.onMessage("music", (m: { name: string }) => audio.setMusic(m.name));
    r.onMessage("speak", (m: { text: string; lang?: string }) => audio.speak(m.text, m.lang));
    r.onMessage("prompt", (m: PromptMsg | null) => showPrompt(m));
    r.onMessage("boost", (b: { secs: number; mult: number }) => {
      boostUntil = performance.now() + b.secs * 1000;
      boostMult = b.mult;
      toast(`Przyspieszenie na ${b.secs} s!`, "good");
    });

    // ---------- używanie narzędzi ----------
    const tracerMats = new Map<string, StandardMaterial>();
    function tracer(from: Vector3, to: Vector3, color = "#ffe066") {
      let m = tracerMats.get(color);
      if (!m) {
        m = new StandardMaterial("tracer", scene);
        m.emissiveColor = hexColor(color).add(new Color3(0.3, 0.3, 0.3));
        m.disableLighting = true;
        m.alpha = 0.85;
        tracerMats.set(color, m);
      }
      const tube = MeshBuilder.CreateTube("tracer", { path: [from, to], radius: 0.07, tessellation: 6 }, scene);
      tube.material = m;
      tube.isPickable = false;
      const spark = MeshBuilder.CreateSphere("spark", { diameter: 0.6, segments: 6 }, scene);
      spark.position.copyFrom(to);
      spark.material = m;
      spark.isPickable = false;
      setTimeout(() => {
        tube.dispose();
        spark.dispose();
      }, 90);
    }

    /** Używa trzymanego narzędzia, celując w punkt ekranu (domyślnie środek) */
    function useTool(sx = engine.getRenderWidth() / 2, sy = engine.getRenderHeight() / 2) {
      const def = hotbar.current;
      if (!def || dead || !hotbar.canUse(def)) return;
      const now = performance.now();
      if (now - (lastUse.get(def.id) ?? 0) < def.cooldown * 1000) return;
      lastUse.set(def.id, now);
      hotbar.cooldown(def.id, def.cooldown);
      emote = null;

      // punkt, w który celujemy
      const ray = scene.createPickingRay(sx, sy, Matrix.Identity(), camera);
      const pick = scene.pickWithRay(ray, (m: AbstractMesh) => m.isPickable && m.isVisible && m.isEnabled());
      const aim = pick?.pickedPoint ?? ray.origin.add(ray.direction.scale(Math.max(def.range, 50)));
      const face = (dx: number, dz: number) => {
        if (Math.hypot(dx, dz) > 0.01) ry = Math.atan2(-dx, -dz);
      };
      const use = toolClip(def, init.world.animations);
      const action = use.type;
      const msg: Record<string, unknown> = { id: def.id };
      if (def.type === "ranged") {
        face(aim.x - body.x, aim.z - body.z);
        local.root.rotation.y = ry;
        local.root.computeWorldMatrix(true);
        const origin = local.toolTip() ?? new Vector3(body.x, body.y + 4.5, body.z);
        const dir = aim.subtract(origin).normalize();
        Object.assign(msg, { ox: origin.x, oy: origin.y, oz: origin.z, dx: dir.x, dy: dir.y, dz: dir.z });
        const hit = aim.subtract(origin).length() <= def.range ? aim : origin.add(dir.scale(def.range));
        tracer(origin, hit, def.color);
      } else if (def.type === "melee" || (def.type === "custom" && action === "swing")) {
        face(aim.x - body.x, aim.z - body.z);
      }
      msg.ry = ry;
      // własny ruch z edytora animacji albo gotowy; przedmiot zużywalny: kęs znika w chwili gryza (licznik od serwera przyjdzie za chwilę)
      const left = hotbar.left(def);
      local.playAction(action, use.custom ? use.clip : null, use.custom ? "c:" + use.custom : undefined, left === null ? undefined : Math.max(0, left - 1));
      r.send("use", msg);
    }

    scene.onBeforeRenderObservable.add(() => holdUse.tick());
    r.onMessage("tp", (t: { x: number; y: number; z: number }) => {
      Object.assign(body, t, { vx: 0, vy: 0, vz: 0 });
    });
    r.onMessage("stats", (s: { speed?: number; jump?: number }) => {
      if (typeof s.speed === "number") walkSpeed = s.speed;
      if (typeof s.jump === "number") jumpPower = s.jump;
    });
    r.onMessage("scores", (list: { name: string; score: number }[]) => {
      board.classList.toggle("hidden", list.length === 0);
      board.replaceChildren(
        h("div", { class: "lb-head" }, h("span", null, "Gracz"), h("span", null, "Punkty")),
        ...list
          .sort((a, b) => b.score - a.score)
          .map((e) => h("div", { class: "lb-row" }, h("span", null, e.name), h("span", null, String(e.score)))),
      );
    });
    r.onMessage("coins", (c: { earned: number; coins: number }) => {
      coinsEl.textContent = String(c.coins);
      if (session.user) session.set({ ...session.user, coins: c.coins });
      toast(`+${c.earned} monet za granie`, "good");
    });
    r.onMessage("log", (l: { text: string; error: boolean }) => {
      consoleLog.append(h("div", { class: l.error ? "log-err" : "log-line" }, l.text));
      consoleLog.scrollTop = consoleLog.scrollHeight;
      if (l.error) consoleBox.classList.remove("hidden");
    });

    // ---------- pad (Xbox / PlayStation) ----------
    /** true = pad steruje teraz menu (postać stoi) */
    let zoomRepeat = 0;
    function handlePad(pad: PadState, dt: number): boolean {
      if (pad.pressed.start) menu.classList.toggle("hidden");
      if (pad.pressed.y && !guiPlace && !vox) emoteMenu.classList.toggle("hidden");
      const menuOpen = !menu.classList.contains("hidden");
      const emotesOpen = !emoteMenu.classList.contains("hidden");
      const dialog = document.querySelector<HTMLElement>(".modal-bg .modal");
      const root = dialog ?? (menuOpen ? menu : emotesOpen ? emoteMenu : guiLayer.padRoot(guiPlace));
      padNav.update(pad, root, dialog ? () => dialog.closest(".modal-bg")?.remove() : menuOpen ? () => menu.classList.add("hidden") : emotesOpen ? () => emoteMenu.classList.add("hidden") : undefined);
      if (root || guiPlace) return !!root;
      // prawa gałka: kamera (jak myszka)
      const look = 2.8 * dt;
      camera.alpha -= pad.rx * look;
      const b = camera.beta - pad.ry * look * 0.8 * (settings.invertY ? -1 : 1);
      camera.beta = Math.min(camera.upperBetaLimit ?? Math.PI, Math.max(camera.lowerBetaLimit ?? 0, b));
      // świat z bloków: RT kopie, LT stawia, LB / RB zmiana przedmiotu, Y ekwipunek
      if (vox) vox.pad(pad);
      // RT / R2: narzędzie (trzymanie = co odnowienie), L1 / R1 i krzyżak w bok: zmiana narzędzia
      else if (pad.down.rt) useTool();
      if (!vox && (pad.pressed.rb || pad.pressed.right)) hotbar.cycle(1);
      if (!vox && (pad.pressed.lb || pad.pressed.left)) hotbar.cycle(-1);
      // X / □: wsiądź / wysiądź
      if (pad.pressed.x) myRide ? leaveSeat(true) : trySit();
      // krzyżak góra / dół: przybliżenie kamery (do pierwszej osoby), R3: pierwsza osoba i z powrotem
      const zoom = pad.down.up ? -1 : pad.down.down ? 1 : 0;
      const now = performance.now();
      if (zoom && (pad.pressed.up || pad.pressed.down || now > zoomRepeat)) {
        zoomRepeat = now + (pad.pressed.up || pad.pressed.down ? 350 : 90);
        camera.radius = Math.min(camera.upperRadiusLimit ?? 60, Math.max(camera.lowerRadiusLimit ?? 0.5, camera.radius * (zoom < 0 ? 0.85 : 1.18)));
      }
      if (pad.pressed.rs) camera.radius = fp ? 12 : 1;
      return false;
    }

    // ---------- pętla gry ----------
    scene.onBeforeRenderObservable.add(() => {
      const dt = Math.min(engine.getDeltaTime() / 1000, 0.1);
      if (guiPlace) {
        input.update();
        if (input.pad.connected) handlePad(input.pad, dt);
        camera.alpha += dt * 0.05;
        for (const rm of remotes.values()) rm.model.root.setEnabled(false);
        return;
      }
      input.update();
      if (input.pad.connected && handlePad(input.pad, dt)) {
        input.moveX = input.moveY = 0;
        input.jump = false;
      }
      // otwarte menu / okienko GUI: postać stoi
      if (guiLayer.modal) {
        input.moveX = input.moveY = 0;
        input.jump = false;
      }

      // kierunek ruchu względem kamery
      const fx = camera.target.x - camera.position.x;
      const fz = camera.target.z - camera.position.z;
      const fl = Math.hypot(fx, fz) || 1;
      const fwdX = fx / fl, fwdZ = fz / fl;
      const rightX = fwdZ, rightZ = -fwdX;
      let mx = 0, mz = 0;
      if (!dead) {
        mx = rightX * input.moveX + fwdX * input.moveY;
        mz = rightZ * input.moveX + fwdZ * input.moveY;
      }
      const moving = Math.hypot(mx, mz) > 0.05 && !myRide;
      // w wodzie płynie się wolniej niż biega
      const speed = walkSpeed * (performance.now() < boostUntil ? boostMult : 1) * (swimming ? SWIM_SLOW : 1);
      body.vx = mx * speed;
      body.vz = mz * speed;
      if (!dead && input.jump && body.onGround && !swimming) {
        body.vy = jumpPower;
        body.onGround = false;
      }
      // pływanie: skok = w górę, C / Ctrl = w dół, a płynięcie do przodu idzie tam, gdzie patrzy kamera
      const look = (camera.target.y - camera.position.y) / (Vector3.Distance(camera.target, camera.position) || 1);
      const lookPitch = Math.abs(look) > 0.3 ? (look - Math.sign(look) * 0.3) / 0.7 : 0;
      const swimIn: SwimInput = { up: !dead && input.jump, down: !dead && input.down, pitch: input.moveY > 0.2 ? lookPitch * input.moveY : 0 };
      // wyskok z wody na brzeg: skok tuż przy powierzchni
      if (swimming && !dead && input.jump && waterAt(collisions, body.x, body.y + SWIM_CHEST + 0.9, body.z) === null) {
        body.vy = Math.max(body.vy, jumpPower * 0.75);
      }

      // fizyka w małych krokach
      const steps = Math.ceil(dt / (1 / 60));
      const newTouch = new Set<string>();
      const jumpPressed = input.jump && !jumpWasDown;
      jumpWasDown = input.jump;
      if (myRide && !dead) {
        // skok = wysiadanie (na deskorolce skok to ollie - schodzi się przyciskiem)
        if (jumpPressed && myRide.type !== "skate" && myRide.type !== "plane") leaveSeat(true);
      }
      if (myRide && !dead) {
        const ride = myRide;
        body.vx = body.vy = body.vz = 0;
        if (!drv) {
          // krzesło / ławka: siedzimy na wierzchu (także gdy skrypt je przesuwa)
          const seat = parts.get(ride.seat.id) ?? ride.seat;
          body.x = seat.x;
          body.y = seat.y + seat.sy / 2;
          body.z = seat.z;
          ry = seat.ry * (Math.PI / 180);
          body.onGround = true;
        } else {
          const d = drv;
          for (let i = 0; i < steps; i++) {
            const res = drive(ride, d, { moveX: input.moveX, moveY: input.moveY, jump: input.jump, camFwd: [fwdX, fwdZ], throttle: input.throttle }, dt / steps, gravity, collisions, jumpPower);
            // samolot (zapasowy silnik Babylon): rozbicie = śmierć
            if (res.crashed) {
              r.send("crash", res.crashed);
              die();
              break;
            }
            for (const p of res.touched) {
              newTouch.add(p.id);
              if (p.kind === "kill" && !dead) die();
            }
            if (res.landedOn?.kind === "bounce" && !dead) d.vb.vy = BOUNCE_POWER;
          }
          body.x = d.vb.x;
          body.y = d.vb.y + ride.lift;
          body.z = d.vb.z;
          body.onGround = d.vb.onGround;
          ry = d.heading;
          if (d.vb.y < -150 && !dead) die();
        }
      }
      for (let i = 0; i < (myRide ? 0 : steps); i++) {
        const res = stepBody(collisions, body, dt / steps, gravity, swimIn);
        swimming = res.swimming;
        climbing = !!res.climbing;
        for (const p of res.touched) {
          newTouch.add(p.id);
          if (p.kind === "kill" && !dead) die();
        }
        if (res.landedOn?.kind === "bounce" && !dead) body.vy = BOUNCE_POWER;
        groundPartId = res.landedOn?.id ?? null;
        // siadanie: wystarczy dotknąć siedzenia
        const now = performance.now();
        if (leftSeatId && !res.touched.some((p) => p.id === leftSeatId)) leftSeatId = null;
        if (!dead && now > sitBlockedUntil && now > sitPendingUntil)
          for (const p of res.touched)
            if (p.kind === "seat" && p.id !== leftSeatId && !rides.taken(p.id)) {
              r.send("sit", p.id);
              sitPendingUntil = now + 1000;
              break;
            }
      }
      // gracze nie przenikają przez siebie - lekko się odpychamy (jak w Robloxie)
      if (!dead) {
        const minDist = PLAYER_RADIUS * 2 * 0.9;
        for (const rm of remotes.values()) {
          if (rm.model.anim === "dead") continue;
          const o = rm.model.root.position;
          if (Math.abs(o.y - body.y) > 4.5) continue;
          const dx = body.x - o.x;
          const dz = body.z - o.z;
          const d = Math.hypot(dx, dz);
          if (d >= minDist) continue;
          const push = minDist - d;
          const nx = d > 1e-3 ? dx / d : 1;
          const nz = d > 1e-3 ? dz / d : 0;
          body.x += nx * push;
          body.z += nz * push;
        }
      }
      vox?.update(dt, swimming);
      for (const id of newTouch) if (!touching.has(id)) r.send("touch", id);
      touching = newTouch;
      if (body.y < -150 && !dead) die();

      // obrót postaci w stronę ruchu (w pierwszej osobie - w stronę kamery)
      // oddalenie (kółko / szczypanie) w pierwszej osobie od razu wraca do zwykłej kamery
      if (fp && camera.radius > setRadius + 0.01) wantRadius = camera.radius = FP_EXIT_RADIUS;
      else if (Math.abs(camera.radius - setRadius) > 0.001) wantRadius = camera.radius;
      const firstPerson = wantRadius <= FP_ENTER && !dead;
      if (firstPerson !== fp) setFirstPersonMode(firstPerson);
      if (myRide) {
        /* obrót ustawia pojazd / siedzenie */
      } else if (firstPerson) ry = Math.atan2(-fwdX, -fwdZ);
      else if (moving) {
        const target = Math.atan2(-mx, -mz);
        let diff = target - ry;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        ry += diff * Math.min(1, dt * 14);
      }
      if (!dead) {
        anim = myRide
          ? myRide.type === "skate"
            ? drv?.vb.onGround === false ? "jump" : "skate"
            : myRide.type
              ? "drive"
              : "seated"
          : swimming && !body.onGround
            ? moving ? "swim" : "tread"
            : climbing && !body.onGround ? "climb" : !body.onGround ? (body.vy > 0 ? "jump" : "fall") : moving ? "walk" : "idle";
        // ruch albo skok przerywa emotkę
        if (anim !== "idle") {
          emote = null;
          stopAnimEmote();
        } else if (emote) anim = emote;
      }

      local.root.position.set(body.x, body.y, body.z);
      local.root.rotation.y = ry;
      // siedzenie w pobliżu (kilka razy na sekundę wystarczy)
      if ((seatScan += dt) > 0.2) {
        seatScan = 0;
        scanSeats();
      }
      // pojazdy jadą za kierowcami (my i inni gracze)
      if (rides.bySid.size)
        rides.update((sid) => {
          if (sid === init.you) return myPose();
          const rm = remotes.get(sid);
          return rm ? { x: rm.model.root.position.x, y: rm.model.root.position.y, z: rm.model.root.position.z, ry: rm.model.root.rotation.y } : null;
        });
      local.anim = anim;
      local.talk = voiceChat?.talkLevel(init.you) ?? 0;
      local.update(dt);
      local.setFirstPerson(firstPerson);

      // w samochodzie i łódce kamera sama obraca się za pojazd (chyba że gracz właśnie nią kręci)
      if (drv && myRide?.type !== "skate" && !firstPerson) {
        const now = performance.now();
        if (autoAlpha !== null && Math.abs(camera.alpha - autoAlpha) > 1e-4) camHoldUntil = now + 1500;
        if (now > camHoldUntil && Math.abs(drv.speed) > 4) {
          let d = Math.PI / 2 - ry - camera.alpha;
          while (d > Math.PI) d -= Math.PI * 2;
          while (d < -Math.PI) d += Math.PI * 2;
          camera.alpha += d * Math.min(1, dt * 2.5);
        }
        autoAlpha = camera.alpha;
      } else autoAlpha = null;

      // kamera za graczem
      const head = new Vector3(body.x, body.y + 4.6, body.z);
      if (firstPerson) {
        // oczy przed twarzą; im bardziej patrzymy w dół, tym bardziej wychylamy się do przodu -
        // wtedy widać brzuch i nogi, a nie tylko górę koszulki tuż pod nosem
        const a = camera.alpha, b = camera.beta;
        const dir = new Vector3(Math.cos(a) * Math.sin(b), Math.cos(b), Math.sin(a) * Math.sin(b));
        const down = Math.max(0, dir.y);
        const lean = 0.4 + down * 0.75;
        const eye = new Vector3(body.x + fwdX * lean, body.y + 4.7 - down * 0.3, body.z + fwdZ * lean);
        camera.radius = wantRadius;
        camera.target.copyFrom(eye.subtract(dir.scale(camera.radius)));
      } else {
        // kamera sztywno za graczem, bez opóźnienia
        camera.target.copyFrom(head);
        // kolizja kamery: jeśli ściana zasłania gracza, kamera się przysuwa
        const off = camera.position.subtract(camera.target).normalize();
        const block = raycastParts(collisions, camera.target.x, camera.target.y, camera.target.z, off.x, off.y, off.z, wantRadius);
        camera.radius = block ? Math.max(camera.lowerRadiusLimit ?? 0.5, block.dist - 0.6) : wantRadius;
      }
      setRadius = camera.radius;
      world.followShadows(head);
      // kamera pod wodą - niebieski filtr
      const under = waterAt(collisions, camera.position.x, camera.position.y, camera.position.z) !== null;
      if (under !== underwater) {
        underwater = under;
        wrap.classList.toggle("underwater", under);
      }

      // inni gracze - płynne przejście do pozycji z serwera
      const k = Math.min(1, dt * 12);
      for (const [sid, rm] of remotes) {
        rm.model.talk = voiceChat?.talkLevel(sid) ?? 0;
        const p = rm.model.root.position;
        if (Math.abs(rm.tx - p.x) + Math.abs(rm.ty - p.y) + Math.abs(rm.tz - p.z) > 40) p.set(rm.tx, rm.ty, rm.tz);
        else p.set(p.x + (rm.tx - p.x) * k, p.y + (rm.ty - p.y) * k, p.z + (rm.tz - p.z) * k);
        let d = rm.tr - rm.model.root.rotation.y;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        rm.model.root.rotation.y += d * k;
        rm.model.update(dt);
      }

      sendTimer += dt;
      if (sendTimer >= SEND_EVERY) {
        sendTimer = 0;
        r.send("m", { x: body.x, y: body.y, z: body.z, ry: Math.atan2(Math.sin(ry), Math.cos(ry)), a: anim });
      }
    });
  }

  const cleanups: (() => void)[] = [];
  engine.runRenderLoop(() => scene.activeCamera && scene.render());

  function leave() {
    leaving = true;
    room?.leave();
    back();
  }

  return () => {
    clearTimeout(joinTimeout);
    disposed = true;
    leaving = true;
    room?.leave();
    cleanups.forEach((f) => f());
    input.dispose();
    scene.dispose();
    disposeEngine();
    wrap.remove();
  };
}
