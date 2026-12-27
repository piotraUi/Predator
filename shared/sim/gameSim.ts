// Logika jednej gry: gracze, zdrowie, narzędzia, podnoszenie, skrypty Lua.
// Działa na serwerze (pokój Colyseus) i w przeglądarce (testowanie offline w Studio) -
// różni się tylko "transport", którym wysyłamy wiadomości do graczy.
import { filterChat } from "../chatFilter.ts";
import { findSkybox, SKYBOXES } from "../skybox.ts";
import { GameShop } from "./shop.ts";
import { TerrainGrid } from "../terrain.ts";
import { PlayerDataStore, type GameStorage } from "./playerData.ts";
import { CollisionWorld, rayBox, raycastParts, surfaceNormal, waterAt } from "../physics.ts";
import { installObjects } from "../scripting/objects.ts";
import { findPath } from "../scripting/pathfind.ts";
import { MAX_MESHES } from "../meshes.ts";
import { partHost } from "../scripting/partHost.ts";
import { cleanLuaValue, LuaEngine, type ScriptHost, type LuaValue } from "../scripting/lua.ts";
import { findItem } from "../catalog.ts";
import type { ActionAnim, Anim, Atmosphere, Avatar, ChatMsg, NetPlayer, Part, ToolDef, WeatherId, WorldData } from "../types.ts";
import { isUgcAnimId } from "../ugcItem.ts";
import { DEFAULT_ATMOSPHERE, EMOTES, MAX_HP, MAX_INVENTORY, SHOP_EMOTES, WEATHERS, type ShopEmote } from "../types.ts";

import { MAX_LABEL, MAX_TOOL_USES, sanitizeClick } from "../world.ts";
import { installInstanceApi, type InstRuntime } from "../scripting/instRuntime.ts";
import { parseLuaError, runTreeScripts, type RunningScripts } from "../scripting/instScripts.ts";
import { TreeSim, treeForGame } from "./treeSim.ts";
import { toolAction, toolActionTime } from "../toolAnim.ts";
import { clientGuiAction, GuiRuntime, guiLuaFunctions, roomLuaFunctions, type RoomInfo } from "../gui.ts";
import { findPlace, MAIN_PLACE } from "../places.ts";
import { VoxelGame } from "./voxelSim.ts";
import { RigidWorld, dirToLocal, toLocal, type JointType } from "../rigid.ts";
import { Ragdoll } from "../ragdoll.ts";
import { heightAboveGround } from "../flight.ts";
import { builtinAnimation, cleanFx, findAnimation, findTool, type AnimeFx } from "../animePack.ts";
import type { RuinState } from "../ruin.ts";
import { isVideoId, videoEnded, videoMsg, videoPosition, type ScreenVideoState, type VideoInfo } from "../video.ts";

const round2 = (n: number) => Math.round(n * 100) / 100;

/** zmiana klocka wysyłana graczom; tw = płynne przejście do nowej pozycji (sekundy) */
export type PartChange = Partial<Part> & { tw?: number };

const ANIMS: Anim[] = ["idle", "walk", "jump", "fall", "dead", "ragdoll", "swim", "tread", "seated", "drive", "skate", "fly", "climb", ...EMOTES];
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const LIMIT = 2000;
const SPAWN_PROTECTION_MS = 2000;
/** połowa szerokości trafienia: postać z rękami ma ok. 4 szerokości, więc trafienie w ramię też się liczy */
const PLAYER_HALF = 1.6;
const PLAYER_HEIGHT = 5.2;

export interface SimTransport {
  send(sid: string, type: string, msg?: unknown): void;
  broadcast(type: string, msg?: unknown, exceptSid?: string): void;
  /** skrypt przyznaje odznakę (nazwa odznaki z ustawień gry) */
  badge?(sid: string, name: string): void;
  /** zapis postępu graczy (saveData / loadData) */
  storage?: GameStorage;
  /** wykryto oszukiwanie ruchem (kick = wyrzucić z gry) */
  cheat?(sid: string, reason: string, kick: boolean): void;
  /** biblioteka filmów serwera (biała lista dla playVideo); brak = test offline, każde poprawne id */
  videos?(): VideoInfo[];
  /** skrypt wyrzuca gracza z gry (kick) */
  kick?(sid: string, reason: string): void;
  /** zapis świata z bloków (to, co zbudowali gracze) */
  worldSave?: { load(): string | null; save(data: string): void };
}

export interface SimUser {
  userId: number;
  username: string;
  avatar: Avatar;
  isOwner: boolean;
  /** kupione emotki (brak = wszystkie, np. test w Studio) */
  emotes?: string[];
  /** kupione passy w sklepie tej gry (id produktów) */
  owned?: string[];
  /** administracja gry (właściciel, współtwórca, moderator Predatora) - może wyrzucać, banować, dawać narzędzia */
  admin?: boolean;
  /** konto z zakładką Cheaty (shared/cheats.ts): strażnik ruchu go nie cofa i nie zgłasza */
  cheats?: boolean;
  /**
   * postać sterowana przez serwer (bot: GutoKid, ???, Predator - shared/cheats.ts BOT_ACCOUNTS): porusza nią tylko serwer
   * (actorMove), więc strażnik ruchu jej nie cofa, nie dostaje obrażeń i nie pochłania jej chaos
   */
  actor?: boolean;
}

export interface SimInfo {
  id: number;
  name: string;
  ownerName: string;
  /** serwer jest pokojem (multiplayer) - nazwa, kod */
  room?: RoomInfo;
  /** gry 2D: poziom, na który wchodzą gracze (pokój gra na swoim poziomie) */
  startLevel?: string;
}

interface PlayerState extends NetPlayer {
  isOwner: boolean;
  /** konto z zakładką Cheaty - ruch bez ograniczeń strażnika */
  cheats?: boolean;
  /** postać sterowana przez serwer (bot) - patrz SimUser.actor */
  actor?: boolean;
  /** moderator w wielkiej walce (shared/sim/bigBattle.ts): lata, strażnik ruchu go nie cofa */
  freeMove?: boolean;
  /** administracja gry */
  admin: boolean;
  /** wygląd z konta (do przywrócenia po przymierzaniu ubrań przez skrypt) */
  baseAvatar: Avatar;
  emotes?: Set<string>;
  score: number;
  lastTouch: Map<string, number>;
  lastChat: number;
  /** limit zdarzeń ze skryptu gracza (okno 1 s) */
  netWindow: number;
  netCount: number;
  dead: boolean;
  protectedUntil: number;
  tools: string[];
  /** przedmioty zużywalne (ToolDef.uses): ile użyć zostało */
  uses: Map<string, number>;
  /** zużyte przedmioty: znikają z ręki, gdy skończy się ruch użycia (picie, jedzenie) */
  consumed: { id: string; at: number }[];
  lastUse: Map<string, number>;
  /** siedzenie, na którym siedzi (id klocka) */
  seat: string | null;
  /** samolot: stan lotu wysłany przez pilota (do getFlight i dla innych graczy) */
  flight: FlightInfo | null;
  /** strażnik ruchu: ostatnia sprawdzona pozycja, prędkość i skok ze skryptów, przyspieszenie, czas w powietrzu */
  mv: MoveState;
}

interface MoveState {
  x: number;
  y: number;
  z: number;
  t: number;
  walk: number;
  jump: number;
  boostUntil: number;
  boostMult: number;
  /** po teleporcie / odrodzeniu - każda pozycja jest dobra */
  graceUntil: number;
  airTime: number;
  airStartY: number;
  strikes: number[];
}

/** stan lotu od pilota (prędkość w km/h, kąty w stopniach) */
interface FlightInfo {
  speed: number;
  throttle: number;
  pitch: number;
  roll: number;
  ground: boolean;
  stall: boolean;
}

const finite = (v: unknown, min: number, max: number): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : undefined;

export class GameSim {
  readonly players = new Map<string, PlayerState>();
  /** gracze bez filtra słów na czacie (konta Predator i Piotrek53_3 - ustawia serwer) */
  readonly unfiltered = new Set<string>();
  private partsById = new Map<string, Part>();
  private toolsById = new Map<string, ToolDef>();
  private collisions: CollisionWorld;
  /** bryły z fizyką (dynamic) */
  private rigid: RigidWorld;
  private lastPos = new Map<string, [number, number, number, number]>();
  private dirtyParts = new Map<string, PartChange>();
  /** CHAOS (włącza administracja gry): fala zniszczenia od punktu, który niszczy mapę i pochłania graczy */
  private chaos: { cx: number; cz: number; t0: number; radius: number; list: { part: Part; d: number }[]; next: number; maxD: number } | null = null;
  private chaosOrig = new Map<string, { x: number; y: number; z: number; ry?: number; transparency?: number; collide?: boolean }>();
  private chaosSteps: { at: number; id: string; step: 2 | 3; dx: number; dz: number }[] = [];
  /** gracze pochłonięci przez chaos: kiedy zostaną wyrzuceni (po glitchu ekranu) */
  private chaosHits = new Map<string, number>();
  private scoresDirty = false;
  private lua: LuaEngine | null = null;
  /** skrypty z drzewa obiektów (WorldData.studio3): kopia drzewa zgrywana ze światem gry; null = stara ścieżka skryptów */
  private treeSim: TreeSim | null = null;
  private treeRt: InstRuntime | null = null;
  private treeScripts: RunningScripts | null = null;
  /** początek przytrzymania podpowiedzi z HoldDuration: "sid|klocek" -> kiedy */
  private holds = new Map<string, number>();
  private logs: { text: string; error: boolean }[] = [];
  private sky: string;
  /** zapisany postęp graczy (saveData / loadData) */
  private dataStore: PlayerDataStore;
  /** sklep gry (promptPurchase / ownsProduct / onPurchase) */
  readonly shop: GameShop;
  /** gotowe niebo (skybox) - pusty = zwykły kolor */
  private skybox: string;
  /** filmy na ekranach: nazwa klocka-ekranu -> co gra i od kiedy (skrypty: playVideo, pauseVideo...) */
  private screens = new Map<string, ScreenVideoState>();
  /** pora dnia i pogoda (Apex): godzina liczona od chwili `atmAt` */
  private atm: Required<Atmosphere> & { has: boolean };
  private atmAt = Date.now();
  /** GUI graczy (które okienka są otwarte) */
  readonly gui: GuiRuntime;
  /** świat z bloków (Minecraft) */
  readonly vox: VoxelGame | null = null;

  constructor(
    private data: WorldData,
    private t: SimTransport,
    private info: SimInfo,
  ) {
    for (const p of data.parts) this.partsById.set(p.id, p);
    // miejsca startowe pojazdów (resetVehicle odstawia model tam, gdzie stał na początku)
    for (const p of data.parts) if (p.kind === "seat" && p.vehicle) for (const q of this.groupParts(p)) this.vehicleHome.set(q.id, { x: q.x, y: q.y, z: q.z, ry: q.ry });
    for (const tool of data.tools) this.toolsById.set(tool.id, tool);
    this.collisions = new CollisionWorld(data.parts, (data.meshes ??= {}));
    this.collisions.terrain = TerrainGrid.decode(data.terrain);
    this.rigid = new RigidWorld(this.collisions, data.gravity);
    for (const p of data.parts) if (p.dynamic) this.rigid.add(p);
    for (const p of data.parts) this.linkPart(p);
    this.dataStore = new PlayerDataStore(t.storage, (text, error) => this.log(text, error));
    this.shop = new GameShop(data.products ?? [], (sid, type, msg) => this.t.send(sid, type, msg));
    this.sky = data.skyColor;
    this.skybox = data.skybox ?? "";
    this.atm = { ...DEFAULT_ATMOSPHERE, ...(data.atmosphere ?? {}), has: !!data.atmosphere };
    this.gui = new GuiRuntime(data.guis ?? [], (sid, msg) => this.t.send(sid, "gui", msg));
    if (data.blocks)
      this.vox = new VoxelGame(data.blocks, {
        players: () => this.players.values(),
        player: (sid) => this.players.get(sid),
        send: (sid, type, msg) => this.t.send(sid, type, msg),
        broadcast: (type, msg) => this.t.broadcast(type, msg),
        damage: (sid, n) => {
          const p = this.players.get(sid);
          if (p) this.damage(p, n, null);
        },
        heal: (sid, n) => {
          const p = this.players.get(sid);
          if (p) this.heal(p, n);
        },
        log: (text, error) => this.log(text, error),
        getData: (sid, key) => {
          const v = this.dataStore.get(sid, key);
          return typeof v === "object" ? undefined : v;
        },
        setData: (sid, key, value) => {
          try {
            this.dataStore.set(sid, key, value);
          } catch {
            /* gracz już wyszedł */
          }
        },
        lua: () => this.lua,
        collisions: this.collisions,
        gravity: data.gravity,
        worldSave: t.worldSave,
      });
    const tree = treeForGame(data);
    if (tree)
      this.treeSim = new TreeSim(tree, {
        parts: this.partsById,
        add: (part) => this.treeAddPart(part),
        remove: (part) => this.treeRemovePart(part),
        change: (part, props) => this.treeChangePart(part, props),
        broadcast: (type, msg) => this.t.broadcast(type, msg),
      }, data.currentPlace?.id);
    this.startScripts();
  }

  // ---------- Dołączanie ----------

  join(sid: string, user: SimUser) {
    // zapis gracza wczytujemy od razu (świat z bloków pamięta jego ekwipunek i miejsce)
    this.dataStore.attach(sid, user.userId);
    const spawn = this.vox && !this.hasSpawnParts ? this.vox.spawnFor(sid) : this.spawnPoint();
    const p: PlayerState = {
      sid,
      userId: user.userId,
      username: user.username,
      avatar: user.avatar,
      isOwner: user.isOwner,
      admin: !!user.admin || user.isOwner,
      ...(user.cheats ? { cheats: true } : {}),
      ...(user.actor ? { actor: true } : {}),
      baseAvatar: { ...user.avatar },
      emotes: user.emotes ? new Set(user.emotes) : undefined,
      ...spawn,
      ry: 0,
      anim: "idle",
      tool: null,
      character: null,
      animation: null,
      hp: MAX_HP,
      maxHp: MAX_HP,
      score: 0,
      lastTouch: new Map(),
      lastChat: 0,
      netWindow: 0,
      netCount: 0,
      dead: false,
      protectedUntil: Date.now() + SPAWN_PROTECTION_MS,
      tools: [],
      uses: new Map(),
      consumed: [],
      lastUse: new Map(),
      seat: null,
      flight: null,
      mv: { ...spawn, t: Date.now(), walk: 16, jump: 50, boostUntil: 0, boostMult: 1, graceUntil: Date.now() + 3000, airTime: 0, airStartY: spawn.y, strikes: [] },
    };
    this.players.set(sid, p);
    this.resetInventory(p);

    // kod serwera nie idzie do graczy: ani lista skryptów, ani pełne drzewo (gracz dostaje osobno drzewo bez kodu serwera)
    const { scripts: _hidden, studio3: _tree, ...publicData } = this.data;
    this.t.send(sid, "init", {
      you: sid,
      world: {
        ...publicData,
        skyColor: this.sky,
        skybox: this.skybox || undefined,
        ...(this.atm.has ? { atmosphere: this.atmosphereNow() } : {}),
        parts: [...this.partsById.values()],
        ...(this.vox ? { blocks: { ...this.vox.cfg, edits: this.vox.editsForJoin() } } : {}),
      },
      info: { ...this.info, isOwner: user.isOwner },
      ...(p.cheats ? { cheats: true } : {}),
      players: [...this.players.values()].map(this.netPlayer),
      spawn,
      inventory: p.tools,
      ...(p.uses.size ? { uses: Object.fromEntries(p.uses) } : {}),
      // skrypty gracza (działają w przeglądarce): kod jest jawny jak w LocalScript
      clientScripts: this.treeSim ? [] : this.data.scripts.filter((s) => s.enabled && s.side === "client" && s.source.trim()).map((s) => ({ name: s.name, source: s.source })),
      // skrypty z drzewa: gracz dostaje kopię drzewa (bez kodu serwera) i sam uruchamia swoje LocalScripty; zmiany drzewa przychodzą wiadomością "tev"
      ...(this.treeSim ? { tree: { file: this.treeSim.clientTree(), ...(this.treeSim.place ? { place: this.treeSim.place } : {}) } } : {}),
      // filmy na ekranach: gracz wchodzący w trakcie seansu widzi ten sam moment co reszta
      ...(this.screens.size ? { videos: [...this.screens].map(([name, s]) => videoMsg(name, s, Date.now())) } : {}),
    });
    this.gui.enter(sid, this.data.currentPlace?.id ?? MAIN_PLACE);
    if (this.chaos) this.t.send(sid, "chaos", { on: true, x: this.chaos.cx, z: this.chaos.cz });
    // wielka walka niszczy świat: wchodzący w trakcie widzi to samo niebo i ogień co reszta (klocki ma już w "init")
    if (this.ruinHook) this.t.send(sid, "ruin", this.ruinHook.state());
    this.vox?.join(sid);
    this.t.broadcast("join", this.netPlayer(p), sid);
    this.chat({ from: "", text: `${user.username} dołączył do gry`, system: true });
    if (user.isOwner) for (const l of this.logs) this.t.send(sid, "log", l);
    this.shop.attach(sid, user.owned, user.isOwner);
    this.treeSim?.playerJoined(sid, user.username);
    this.lua?.playerJoined(sid);
    this.scoresDirty = true;
  }

  /** gracz wychodzi; `how` = własny dopisek do komunikatu na czacie (np. "opuścił grę" zamiast "wyszedł z gry") */
  leave(sid: string, how = "wyszedł z gry") {
    const p = this.players.get(sid);
    if (!p) return;
    this.standUp(p);
    this.lua?.playerLeft(sid);
    this.treeSim?.playerLeft(sid);
    this.vox?.leave(sid);
    this.dataStore.detach(sid);
    this.shop.detach(sid);
    this.gui.leave(sid);
    this.players.delete(sid);
    this.dropRagdoll(sid);
    this.t.broadcast("leave", sid);
    this.chat({ from: "", text: `${p.username} ${how}`, system: true });
    this.scoresDirty = true;
  }

  // ---------- postacie sterowane przez serwer (boty) ----------

  /** bot wchodzi do gry jak gracz (z flagą actor: tylko serwer nim porusza) */
  actorJoin(sid: string, user: Omit<SimUser, "actor">) {
    this.join(sid, { ...user, actor: true });
    const p = this.players.get(sid);
    if (p) p.protectedUntil = Number.MAX_SAFE_INTEGER;
    return p;
  }

  private actor(sid: string) {
    const p = this.players.get(sid);
    return p?.actor ? p : undefined;
  }

  /** ruch bota: dowolne miejsce (także w powietrzu), bez strażnika ruchu; widzą go wszyscy w następnym kroku */
  actorMove(sid: string, x: number, y: number, z: number, ry: number, anim: Anim) {
    const p = this.actor(sid);
    if (!p || ![x, y, z, ry].every(Number.isFinite)) return;
    p.x = Math.max(-LIMIT, Math.min(LIMIT, x));
    p.y = Math.max(-1000, Math.min(LIMIT, y));
    p.z = Math.max(-LIMIT, Math.min(LIMIT, z));
    p.ry = Math.atan2(Math.sin(ry), Math.cos(ry));
    p.anim = ANIMS.includes(anim) && anim !== "dead" ? anim : "idle";
    Object.assign(p.mv, { x: p.x, y: p.y, z: p.z, t: Date.now(), airTime: 0, airStartY: p.y });
  }

  /** animacja na bocie: ze świata albo wbudowana (shared/animePack.ts); null = stop */
  actorAnimation(sid: string, animId: string | null) {
    const p = this.actor(sid);
    if (!p) return false;
    if (animId !== null && !findAnimation(this.data.animations, animId)) return false;
    this.setAnimation(p, animId);
    return true;
  }

  /**
   * przedmiot w ręce bota: ze świata albo wbudowany (Ban Hammer, mołotow); null = puste ręce.
   * `again` = wyślij jeszcze raz, nawet gdy już go trzyma (gracz, który przegapił wiadomość albo dopiero wszedł, zobaczy go w dłoni)
   */
  actorTool(sid: string, toolId: string | null, again = false) {
    const p = this.actor(sid);
    if (!p) return false;
    if (toolId !== null && !findTool(this.data.tools, toolId)) return false;
    if (again && p.tool === toolId) this.t.broadcast("eq", { sid: p.sid, tool: toolId });
    else this.setEquipped(p, toolId);
    return true;
  }

  /** ruch narzędzia bota (zamach) - tylko wygląd, bez obrażeń */
  actorAct(sid: string, type: ActionAnim) {
    const p = this.actor(sid);
    if (p?.tool) this.t.broadcast("act", { sid, type, tool: p.tool });
  }

  /** bot wychodzi z gry z komunikatem "<nick> opuścił grę" */
  actorLeave(sid: string) {
    if (this.actor(sid)) this.leave(sid, "opuścił grę");
  }

  /** efekt anime u wszystkich graczy (smuga, fala, trafienie, znikanie) */
  animeFx(fx: AnimeFx) {
    const f = cleanFx(fx);
    if (f) this.t.broadcast("afx", f);
  }

  /** wolne miejsce nad punktem (do `max`): ile jednostek do najbliższego klocka / terenu nad głową */
  clearanceAbove(x: number, y: number, z: number, max: number): number {
    const hit = raycastParts(this.collisions, x, y + PLAYER_HEIGHT, z, 0, 1, 0, max);
    return hit ? Math.max(0, hit.dist) : max;
  }

  /** wysokość podłoża pod punktem (null = przepaść) */
  groundBelow(x: number, y: number, z: number, max = 60): number | null {
    const hit = raycastParts(this.collisions, x, y + 2, z, 0, -1, 0, max);
    return hit ? y + 2 - hit.dist : null;
  }

  /**
   * Wysokość stóp postaci stojącej na powierzchni w (x, z), najbliżej `nearY`: stopy dokładnie na wierzchu klocka / terenu
   * i ciało, w które nie wchodzi żaden klocek (groundBelow z punktu w środku grubego klocka trafiłby w podłogę POD nim -
   * postać stałaby wtedy w środku klocka). null = pod spodem nic nie ma.
   */
  standHeight(x: number, z: number, nearY: number, max = 80): number | null {
    const tops: number[] = [];
    let from = nearY + 30;
    const bottom = nearY - max;
    for (let i = 0; i < 24 && from > bottom; i++) {
      const hit = raycastParts(this.collisions, x, from, z, 0, -1, 0, from - bottom);
      if (!hit) break;
      const top = from - hit.dist;
      tops.push(top);
      // promień zaczynający się w środku klocka go pomija - tak znajdujemy kolejne wierzchy pod spodem
      from = top - 0.05;
    }
    if (!tops.length) return null;
    const free = tops.filter((y) => this.bodyFree(x, y, z));
    const list = free.length ? free : tops;
    return list.reduce((a, b) => (Math.abs(b - nearY) < Math.abs(a - nearY) ? b : a));
  }

  /** czy postać stojąca stopami na wysokości `y` mieści się w tym miejscu (żaden klocek ani teren nie wchodzi w ciało) */
  bodyFree(x: number, y: number, z: number): boolean {
    const r = 0.55;
    for (const b of this.collisions.query(x - r, x + r, z - r, z + r)) {
      if (!b.part.collide || b.part.transparency >= 0.999) continue;
      if (b.maxX < x - r || b.minX > x + r || b.maxZ < z - r || b.minZ > z + r) continue;
      if (b.maxY > y + 0.15 && b.minY < y + PLAYER_HEIGHT - 0.3) return false;
    }
    const tg = this.collisions.terrain;
    if (tg && tg.inside(x, z) && tg.heightAt(x, z) > y + 0.15) return false;
    return true;
  }

  // ---------- wielka walka (shared/sim/bigBattle.ts): moderator-gracz i tymczasowe rzeczy na mapie ----------

  /**
   * Gracz w walce (moderator, który sam kliknął "Dołącz"): lata bez strażnika ruchu i trzyma wbudowany przedmiot
   * (Ban Hammer) - widzą to wszyscy; off = wraca zwykła gra (bez przedmiotu z walki). Boty mają actorTool.
   */
  battleGear(sid: string, on: boolean, toolId: string | null = null): boolean {
    const p = this.players.get(sid);
    if (!p || p.actor) return false;
    if (on && toolId !== null && !findTool(this.data.tools, toolId)) return false;
    if (on) p.freeMove = true;
    else delete p.freeMove;
    this.moveGrace(p, 3000);
    if (on) this.setEquipped(p, toolId);
    else if (p.tool && !p.tools.includes(p.tool)) this.setEquipped(p, null);
    if (!on && p.animation?.startsWith("@")) this.setAnimation(p, null);
    this.t.send(sid, "battle", { on, tool: on ? toolId : null });
    return true;
  }

  /** wbudowana animacja (pakiet anime) na dowolnej postaci - np. cios młotem moderatora; null = stop */
  builtinAnim(sid: string, animId: string | null): boolean {
    const p = this.players.get(sid);
    if (!p) return false;
    if (animId !== null && builtinAnimation(animId)?.id !== animId) return false;
    this.setAnimation(p, animId);
    return true;
  }

  /** wiadomość tylko do jednego gracza (np. "pin" - przytrzymanie w walce) */
  sendTo(sid: string, type: string, msg: unknown) {
    if (this.players.has(sid)) this.t.send(sid, type, msg);
  }

  /** tymczasowy klocek (panel ??? w walce): od razu u wszystkich graczy, nie trafia do zapisu gry */
  addTempPart(part: Part): boolean {
    if (this.partsById.has(part.id)) return false;
    this.addRuntimePart(part);
    return true;
  }

  /** zmiana tymczasowego klocka (np. napis na panelu) */
  updateTempPart(id: string, patch: PartChange) {
    const p = this.partsById.get(id);
    if (!p) return;
    const { tw: _tw, ...rest } = patch;
    Object.assign(p, rest);
    this.collisions.set(p);
    this.t.broadcast("part", [{ id, ...patch }]);
  }

  removeTempPart(id: string) {
    this.dropRuntimePart(id);
  }

  /** przechylone na chwilę dekoracje: oryginalne ustawienie (wraca w restoreTilts) */
  private tilted = new Map<string, { rx: number; rz: number }>();

  /** kosmetyczne przechylenie klocka ("przewracanie dekoracji" w walce) - zawsze wraca przez restoreTilts */
  tiltPart(id: string, rx: number, rz: number): boolean {
    const p = this.partsById.get(id);
    if (!p) return false;
    if (!this.tilted.has(id)) this.tilted.set(id, { rx: p.rx ?? 0, rz: p.rz ?? 0 });
    p.rx = Math.max(-35, Math.min(35, rx));
    p.rz = Math.max(-35, Math.min(35, rz));
    this.collisions.set(p);
    this.t.broadcast("part", [{ id, rx: p.rx, rz: p.rz }]);
    return true;
  }

  /** przechylone klocki wracają na miejsce (id = jeden, brak = wszystkie); zwraca ile wróciło */
  restoreTilts(id?: string): number {
    let n = 0;
    for (const [pid, o] of [...this.tilted]) {
      if (id !== undefined && pid !== id) continue;
      this.tilted.delete(pid);
      const p = this.partsById.get(pid);
      if (!p) continue;
      p.rx = o.rx;
      p.rz = o.rz;
      this.collisions.set(p);
      this.t.broadcast("part", [{ id: pid, rx: o.rx, rz: o.rz }]);
      n++;
    }
    return n;
  }

  get tiltedCount() {
    return this.tilted.size;
  }

  /**
   * Dekoracje, które można na chwilę przechylić: małe zwykłe klocki (nie spawn, siedzenie, przycisk, NPC, pojazd, fizyka,
   * podłoga zablokowana w Studio), w promieniu `r` od (x, z) i z dala (min. `away`) od każdego prawdziwego gracza.
   */
  decorationsNear(x: number, z: number, r: number, max: number, away = 7): string[] {
    const humans = [...this.players.values()].filter((p) => !p.actor);
    const out: { id: string; d: number }[] = [];
    for (const p of this.partsById.values()) {
      if ((p.kind && p.kind !== "normal") || p.locked || p.dynamic || p.debris || p.vehicle || p.click || p.screen || p.group || p.link || p.id.startsWith("@")) continue;
      if (Math.max(p.sx, p.sy, p.sz) > 7 || p.sx * p.sy * p.sz > 120 || p.transparency >= 0.9) continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d > r) continue;
      if (humans.some((h) => Math.hypot(h.x - p.x, h.z - p.z) < away + Math.max(p.sx, p.sz) / 2)) continue;
      out.push({ id: p.id, d });
    }
    return out.sort((a, b) => a.d - b.d).slice(0, max).map((o) => o.id);
  }

  // ---------- koniec świata w wielkiej walce (shared/sim/worldRuin.ts): chwilowe zmiany mapy, nic nie trafia do zapisu ----------

  /** trwające zniszczenie: stan dla graczy wchodzących w trakcie (niebo, ogień) */
  ruinHook: { state(): RuinState } | null = null;

  /** klocek po id (tylko do odczytu - zmiany przez ruinSet) */
  partById(id: string): Readonly<Part> | undefined {
    return this.partsById.get(id);
  }

  /** wszystkie klocki świata (tylko do odczytu) */
  allParts(): IterableIterator<Readonly<Part>> {
    return this.partsById.values();
  }

  /** zmiana klocka przez zniszczenie świata: jak skrypt (płynne przejście tw), kolizje serwera od razu, do graczy w paczce co krok */
  ruinSet(id: string, change: PartChange): boolean {
    const part = this.partsById.get(id);
    if (!part) return false;
    const { tw, ...rest } = change;
    Object.assign(part, rest);
    this.collisions.set(part);
    if (rest.x !== undefined || rest.y !== undefined || rest.z !== undefined) this.partMovedAt.set(id, Date.now());
    const next: PartChange = { ...this.dirtyParts.get(id), ...rest };
    if (tw) next.tw = tw;
    else delete next.tw;
    this.dirtyParts.set(id, next);
    return true;
  }

  /** klocek z fizyką wraca na miejsce sprzed walki (np. spadł w otchłań, gdy pod nim rozpadła się podłoga) */
  resetDynamic(id: string, pose: { x: number; y: number; z: number; rx?: number; ry: number; rz?: number }): boolean {
    const part = this.partsById.get(id);
    if (!part?.dynamic) return false;
    this.rigid.remove(id);
    Object.assign(part, { x: pose.x, y: pose.y, z: pose.z, rx: pose.rx ?? 0, ry: pose.ry, rz: pose.rz ?? 0 });
    this.collisions.set(part);
    this.rigid.add(part);
    this.dirtyParts.set(id, { ...this.dirtyParts.get(id), x: part.x, y: part.y, z: part.z, rx: part.rx, ry: part.ry, rz: part.rz });
    return true;
  }

  /** miejsca startowe (spawn) - wokół nich świat się nie rozpada */
  spawnSpots(): { x: number; y: number; z: number }[] {
    const out = [...this.partsById.values()].filter((p) => p.kind === "spawn").map((p) => ({ x: p.x, y: p.y + p.sy / 2, z: p.z }));
    if (!out.length && !this.vox) out.push({ x: 0, y: 2, z: 0 });
    return out;
  }

  /**
   * Obrażenia od niszczącego się świata (meteoryt, lawa, ogień, fala uderzeniowa): tylko prawdziwi gracze, bez botów
   * i bez moderatorów walczących w walce, z ochroną świeżo odrodzonych. Zwraca "dead" (zginął - klient się odradza),
   * "hurt" albo null (nic się nie stało).
   */
  envDamage(sid: string, amount: number, cause: string): "dead" | "hurt" | null {
    const p = this.players.get(sid);
    if (!p || p.actor || p.freeMove || p.dead || !(amount > 0)) return null;
    // świeżo odrodzony: chwila spokoju (inaczej meteoryt mógłby trafiać go w kółko)
    if (Date.now() < p.protectedUntil + 2500) return null;
    this.damage(p, Math.min(p.hp, amount), null, true);
    if (!p.dead) return "hurt";
    // pusta przyczyna = bez komunikatu (przy wielu śmierciach naraz czat byłby nieczytelny)
    if (cause) this.chat({ from: "", text: `💀 ${p.username} ${cause}`, system: true });
    return "dead";
  }

  /** koniec walki: każdy prawdziwy gracz ma znowu pełne zdrowie (martwi i tak się odradzają) */
  healHumans(): number {
    let n = 0;
    for (const p of this.players.values()) {
      if (p.actor || p.dead || p.hp >= p.maxHp) continue;
      p.hp = p.maxHp;
      this.broadcastHp(p);
      n++;
    }
    return n;
  }

  /** wiadomość do wszystkich graczy (stan zniszczenia, iskry, dym) */
  broadcastMsg(type: string, msg: unknown) {
    this.t.broadcast(type, msg);
  }

  /** komunikat systemowy na czacie gry */
  systemChat(text: string) {
    this.chat({ from: "", text, system: true });
  }

  dispose() {
    for (const sid of [...this.ragdolls.keys()]) this.dropRagdoll(sid);
    this.vox?.dispose();
    this.treeScripts?.stop();
    this.treeRt?.dispose();
    this.treeSim?.dispose();
    this.lua?.close();
    this.lua = null;
  }

  private netPlayer = (p: PlayerState): NetPlayer => ({
    sid: p.sid,
    userId: p.userId,
    username: p.username,
    avatar: p.avatar,
    x: p.x,
    y: p.y,
    z: p.z,
    ry: p.ry,
    anim: p.anim,
    tool: p.tool,
    character: p.character,
    animation: p.animation,
    hp: p.hp,
    maxHp: p.maxHp,
    seat: p.seat,
  });

  private starterTools() {
    return this.data.tools.filter((t) => t.starter).slice(0, MAX_INVENTORY).map((t) => t.id);
  }

  /** ekwipunek startowy (wejście do gry, odrodzenie); przedmioty zużywalne z pełną liczbą użyć */
  private resetInventory(p: PlayerState) {
    p.tools = this.starterTools();
    p.uses.clear();
    p.consumed = [];
    for (const id of p.tools) {
      const n = this.toolsById.get(id)?.uses;
      if (n) p.uses.set(id, n);
    }
  }

  private get hasSpawnParts() {
    for (const p of this.partsById.values()) if (p.kind === "spawn") return true;
    return false;
  }

  private spawnPoint() {
    const spawns = [...this.partsById.values()].filter((p) => p.kind === "spawn");
    const s = spawns[Math.floor(Math.random() * spawns.length)];
    if (!s) return this.vox ? this.vox.world.spawn() : { x: 0, y: 5, z: 0 };
    return { x: s.x + (Math.random() - 0.5) * 2, y: s.y + s.sy / 2 + 3, z: s.z + (Math.random() - 0.5) * 2 };
  }

  // ---------- Wiadomości od graczy ----------

  /** serwer pobrał monety za produkt - skrypt dostaje onPurchase */
  purchased(sid: string, productId: string) {
    const name = this.shop.purchased(sid, productId);
    if (name && this.players.has(sid)) this.lua?.purchased(sid, name);
  }

  handle(sid: string, type: string, msg: unknown) {
    switch (type) {
      case "m":
        return this.onMove(sid, msg);
      case "chat":
        return this.onChat(sid, msg);
      case "touch":
        return this.onTouch(sid, msg);
      case "click":
        return this.onPartClick(sid, msg);
      case "clickStart":
        return this.onClickStart(sid, msg);
      case "equip":
        return this.onEquip(sid, msg);
      case "use":
        return this.onUse(sid, msg);
      case "anim":
        return this.onEmoteAnim(sid, msg);
      case "died": {
        const p = this.players.get(sid);
        if (p && !p.dead) this.markDead(p, null);
        return;
      }
      case "respawned":
        return this.onRespawned(sid);
      case "gui":
        return this.onGui(sid, msg);
      case "sit":
        return this.onSit(sid, msg);
      case "unsit": {
        const p = this.players.get(sid);
        if (p) this.standUp(p);
        return;
      }
      case "bump":
        return this.onBump(sid, msg);
      case "crash": {
        // pilot rozbił samolot (zaraz potem przychodzi "died"): skrypt dostaje onCrash(player, powód)
        const p = this.players.get(sid);
        const seat = p?.seat ? this.partsById.get(p.seat) : undefined;
        if (!p || p.dead || seat?.vehicle !== "plane") return;
        const reason = ["ground", "wall", "water", "roll"].includes(String(msg)) ? String(msg) : "ground";
        this.lua?.fire("crash", sid, reason);
        const ride = this.rides.get(sid);
        if (ride) this.wreckVehicle(p, seat, ride);
        return;
      }
      case "cev": {
        // zdarzenie ze skryptu gracza: { n: nazwa, a: [argumenty] } - nie ufamy niczemu, limit 30 / s
        const v = (msg ?? {}) as { n?: unknown; a?: unknown };
        const p = this.players.get(sid);
        if (!p || typeof v.n !== "string" || v.n.length > 40) return;
        const now = Date.now();
        if (now - p.netWindow > 1000) {
          p.netWindow = now;
          p.netCount = 0;
        }
        if (++p.netCount > 30) return;
        const args = (Array.isArray(v.a) ? v.a : []).slice(0, 5).map((x) => cleanLuaValue(typeof x === "string" ? x.replace(/[\u0000-\u001f]/g, "") : x, 200) ?? "");
        return this.lua?.fireNet(v.n, [sid, ...args]);
      }
      case "answer": {
        // odpowiedź z okienka prompt() skryptu
        const v = (msg ?? {}) as Record<string, unknown>;
        if (!this.players.has(sid) || typeof v.id !== "string" || typeof v.text !== "string") return;
        return this.lua?.answered(sid, v.id.slice(0, 40), v.text.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 80));
      }
      default:
        this.vox?.handle(sid, type, msg);
    }
  }

  /** przycisk w GUI: wbudowana akcja (zamknij, otwórz inne, idź do miejsca), potem onGuiClick w skryptach */
  private onGui(sid: string, msg: unknown) {
    if ((msg as { g?: unknown } | null)?.g === "@ui") {
      const ev = this.gui.uiEvent(sid, msg);
      if (ev) this.lua?.uiEvent(ev.id, ev.event, sid, ev.text);
      return;
    }
    const c = this.gui.click(sid, msg);
    if (!c) return;
    const a = c.el.action;
    if (clientGuiAction(a, (type, m) => this.t.send(sid, type, m))) {
      // okno pokoi / wyjście - GUI zostaje
    } else if (a && a.type !== "none") {
      this.gui.setOpen(sid, c.gui.id, false);
      if (a.type === "open" && a.target) this.gui.setOpen(sid, a.target, true);
      if (a.type === "place" && a.target) this.teleportToPlace(sid, a.target);
    }
    this.lua?.fire("gui", sid, c.gui.name, c.el.name);
    this.lua?.editorClick(c.gui.id, c.el.id, sid, c.text);
  }

  /** przejście gracza do innego miejsca gry - klient łączy się z serwerem tamtego miejsca */
  teleportToPlace(sid: string, idOrName: string) {
    if (!this.players.has(sid)) return false;
    const place = findPlace(this.data, idOrName);
    if (!place) {
      this.log(`nie ma miejsca „${idOrName}” (Studio → Miejsca)`, true);
      return false;
    }
    this.t.send(sid, "place", { id: place.id, name: place.name });
    return true;
  }

  private onMove(sid: string, m: unknown) {
    const p = this.players.get(sid);
    if (!p || !m || typeof m !== "object" || this.chaosHits.has(sid)) return;
    const v = m as Record<string, unknown>;
    const x = finite(v.x, -LIMIT, LIMIT);
    const y = finite(v.y, -1000, LIMIT);
    const z = finite(v.z, -LIMIT, LIMIT);
    if (x === undefined || y === undefined || z === undefined) return;
    // ochrona przed oszustami: niemożliwy ruch = gracz wraca na ostatnią dobrą pozycję
    if (!this.moveAllowed(p, x, y, z)) return;
    p.x = x;
    p.y = y;
    p.z = z;
    // kąt spoza zakresu (stary klient dopisywał pełne obroty) zawijamy, zamiast go ignorować - inaczej postać "chodzi bokiem"
    const ryRaw = finite(v.ry, -1000, 1000);
    if (ryRaw !== undefined) p.ry = Math.atan2(Math.sin(ryRaw), Math.cos(ryRaw));
    let anim = ANIMS.includes(v.a as Anim) ? (v.a as Anim) : "idle";
    // emotka ze sklepu tylko dla tych, którzy ją kupili
    if (p.emotes && SHOP_EMOTES.includes(anim as ShopEmote) && !p.emotes.has(anim)) anim = "idle";
    // "dead" ustawia tylko serwer
    p.anim = p.dead ? "dead" : anim === "dead" ? "idle" : anim;
    // samolot: pilot wysyła prędkość, gaz, pochylenie, przechył i czy stoi na ziemi
    const fl = Array.isArray(v.fl) ? v.fl : null;
    const seat = p.seat ? this.partsById.get(p.seat) : undefined;
    if (fl && seat?.vehicle === "plane") {
      p.flight = {
        speed: finite(fl[0], 0, 2000) ?? 0,
        throttle: finite(fl[1], 0, 100) ?? 0,
        pitch: finite(fl[2], -90, 90) ?? 0,
        roll: finite(fl[3], -90, 90) ?? 0,
        ground: fl[4] === 1,
        stall: fl[5] === 1,
      };
    } else p.flight = null;
  }

  private onChat(sid: string, text: unknown) {
    const p = this.players.get(sid);
    if (!p || typeof text !== "string") return;
    const now = Date.now();
    if (now - p.lastChat < 700) return; // anty-spam
    p.lastChat = now;
    const clean = this.unfiltered.has(sid) ? text.trim().slice(0, 300) : filterChat(text);
    if (!clean) return;
    this.chat({ from: p.username, text: clean });
    this.lua?.chat(sid, clean);
  }

  private onTouch(sid: string, partId: unknown) {
    const p = this.players.get(sid);
    const part = typeof partId === "string" ? this.partsById.get(partId) : undefined;
    if (!p || !part || p.dead || part.canTouch === false) return;
    // czy gracz jest naprawdę blisko klocka (ochrona przed oszustwami); w szybkim pojeździe pozycja z serwera bywa trochę spóźniona
    const vehicle = p.seat ? this.partsById.get(p.seat)?.vehicle : undefined;
    const margin = vehicle === "plane" ? 20 : vehicle ? 12 : 8;
    if (
      Math.abs(p.x - part.x) > part.sx / 2 + margin ||
      Math.abs(p.y - part.y) > part.sy / 2 + margin ||
      Math.abs(p.z - part.z) > part.sz / 2 + margin
    )
      return;
    const now = Date.now();
    if (now - (p.lastTouch.get(part.id) ?? 0) < 300) return;
    p.lastTouch.set(part.id, now);
    if (part.kind === "pickup" && part.toolId && part.transparency < 0.999) this.giveTool(p, part.toolId, true);
    if (part.teleport) this.useTeleporter(sid, p, part);
    this.lua?.touched(part.name, sid);
    // jedna droga do sygnałów Touched obiektów drzewa (stare onTouch idzie przez lua.touched powyżej)
    const inst = this.treeSim?.instOf(part.id);
    if (inst) this.treeRt?.touched(inst, sid);
  }

  /** Teleporter (Studio 3D v2): dotknięcie przenosi gracza na klocek docelowy albo do innego miejsca gry; krótka przerwa, żeby dwa teleporty nie odbijały gracza w kółko */
  private useTeleporter(sid: string, p: PlayerState, part: Part) {
    const now = Date.now();
    if (now - (p.lastTouch.get("teleport") ?? 0) < 2000) return;
    const t = part.teleport!;
    const dest = t.to ? this.partsById.get(t.to) : undefined;
    if (dest) {
      p.lastTouch.set("teleport", now);
      const x = dest.x, y = dest.y + dest.sy / 2 + 3, z = dest.z;
      Object.assign(p, { x, y, z });
      this.moveGrace(p, 1500);
      this.t.send(sid, "tp", { x, y, z });
    } else if (t.place) {
      p.lastTouch.set("teleport", now);
      this.teleportToPlace(sid, t.place);
    }
  }

  /** gracz zaczął przytrzymywać klawisz podpowiedzi (HoldDuration > 0) - serwer pilnuje, żeby czas faktycznie minął */
  private onClickStart(sid: string, partId: unknown) {
    const part = typeof partId === "string" ? this.partsById.get(partId) : undefined;
    if (!part?.click?.hold || !this.players.has(sid)) return;
    this.holds.set(sid + "|" + part.id, Date.now());
  }

  /** gracz kliknął klocek z polem click: musi być blisko */
  private onPartClick(sid: string, partId: unknown) {
    const p = this.players.get(sid);
    const part = typeof partId === "string" ? this.partsById.get(partId) : undefined;
    if (!p || !part?.click || p.dead) return;
    const reach = part.click.distance + Math.max(part.sx, part.sy, part.sz) / 2 + 6;
    if (Math.hypot(p.x - part.x, p.y + 3 - part.y, p.z - part.z) > reach) return;
    const now = Date.now();
    if (now - (p.lastTouch.get("click:" + part.id) ?? 0) < 200) return;
    const hold = part.click.hold ?? 0;
    if (hold > 0) {
      const began = this.holds.get(sid + "|" + part.id);
      this.holds.delete(sid + "|" + part.id);
      if (began === undefined || now - began < hold * 1000 * 0.85) return;
    }
    p.lastTouch.set("click:" + part.id, now);
    if (part.screen?.onClick && part.screen.video) this.toggleScreenVideo(part.name, part.screen.video);
    this.lua?.fire("partClick", sid, part.name);
    const inst = this.treeSim?.instOf(part.id);
    if (inst) this.treeRt?.clicked(inst, sid);
  }

  /** klocek-ekran kliknięty (Part.screen.onClick): włącza film od początku, a kolejne kliknięcia zatrzymują / wznawiają */
  private toggleScreenVideo(name: string, video: string) {
    const f = this.videoFunctions();
    const cur = f.getVideo(name) as { id?: string; paused?: boolean } | null | undefined;
    if (!cur || cur.id !== video) f.playVideo(name, video, 0, false);
    else if (cur.paused) f.resumeVideo(name);
    else f.pauseVideo(name);
  }

  /** Gracz sam włącza animację oznaczoną jako emotka (albo null = stop) */
  private onEmoteAnim(sid: string, animId: unknown) {
    const p = this.players.get(sid);
    if (!p || p.dead) return;
    if (animId === null) return this.setAnimation(p, null);
    // animacja / taniec ze sklepu (zrobiona przez gracza): tylko kupiona albo własna - serwer wie z ekwipunku przy wejściu
    if (isUgcAnimId(animId)) {
      if (!p.emotes || p.emotes.has(animId)) this.setAnimation(p, animId);
      return;
    }
    const anim = typeof animId === "string" ? this.data.animations.find((a) => a.id === animId) : undefined;
    if (anim?.emote) this.setAnimation(p, anim.id);
  }

  private setAnimation(p: PlayerState, animId: string | null) {
    p.animation = animId;
    this.t.broadcast("panim", { sid: p.sid, anim: animId });
  }

  // ---------- Narzędzia i zdrowie ----------

  private sendInventory(p: PlayerState) {
    this.t.send(p.sid, "inv", p.tools);
    if (this.data.tools.some((t) => t.uses)) this.sendUses(p);
  }

  /** ile użyć zostało w przedmiotach zużywalnych (licznik na pasku narzędzi) */
  private sendUses(p: PlayerState) {
    this.t.send(p.sid, "uses", Object.fromEntries(p.uses));
  }

  /**
   * Daje narzędzie. Przedmiot zużywalny dostaje swoją liczbę użyć; `extra` (skrypt: giveTool(p, nazwa, ile))
   * dokłada tyle użyć - także do przedmiotu, który gracz już ma (np. druga cola).
   */
  private giveTool(p: PlayerState, toolId: string, announce = false, extra?: number) {
    const tool = this.toolsById.get(toolId);
    if (!tool) return false;
    const add = tool.uses ? Math.max(1, Math.min(MAX_TOOL_USES, Math.round(extra ?? tool.uses))) : 0;
    if (p.tools.includes(toolId)) {
      // dokładanie użyć tylko na wyraźne życzenie skryptu (dotykanie leżącego przedmiotu nie mnoży zapasów)
      if (!tool.uses || extra === undefined) return false;
      p.uses.set(toolId, Math.min(MAX_TOOL_USES, (p.uses.get(toolId) ?? 0) + add));
      p.consumed = p.consumed.filter((c) => c.id !== toolId);
      this.sendUses(p);
      return true;
    }
    if (p.tools.length >= MAX_INVENTORY) {
      if (announce) this.t.send(p.sid, "chat", { from: "", text: "Ekwipunek pełny!", system: true });
      return false;
    }
    p.tools.push(toolId);
    if (tool.uses) p.uses.set(toolId, add);
    this.sendInventory(p);
    if (announce) this.t.send(p.sid, "picked", tool.id);
    return true;
  }

  private removeTool(p: PlayerState, toolId: string) {
    if (!p.tools.includes(toolId)) return;
    p.tools = p.tools.filter((t) => t !== toolId);
    p.uses.delete(toolId);
    p.consumed = p.consumed.filter((c) => c.id !== toolId);
    if (p.tool === toolId) this.setEquipped(p, null);
    this.sendInventory(p);
  }

  /** ile użyć zostało: -1 = bez limitu, 0 = nie ma przedmiotu */
  private toolUses(p: PlayerState, tool: ToolDef) {
    if (!p.tools.includes(tool.id)) return 0;
    return tool.uses ? (p.uses.get(tool.id) ?? 0) : -1;
  }

  /** skrypt: ustawia liczbę użyć (0 = zabiera przedmiot, brak przedmiotu i n > 0 = daje go z tyloma użyciami) */
  private setToolUses(p: PlayerState, tool: ToolDef, n: number) {
    if (!tool.uses) return false;
    const v = Math.max(0, Math.min(MAX_TOOL_USES, Math.round(n)));
    if (v === 0) {
      this.removeTool(p, tool.id);
      return true;
    }
    if (!p.tools.includes(tool.id)) return this.giveTool(p, tool.id, false, v);
    p.uses.set(tool.id, v);
    p.consumed = p.consumed.filter((c) => c.id !== tool.id);
    this.sendUses(p);
    return true;
  }

  /** zużyte przedmioty znikają po skończonym ruchu użycia */
  private stepConsumed() {
    const now = Date.now();
    for (const p of this.players.values()) {
      if (!p.consumed.length) continue;
      const due = p.consumed.filter((c) => c.at <= now);
      if (!due.length) continue;
      p.consumed = p.consumed.filter((c) => c.at > now);
      for (const c of due) if ((p.uses.get(c.id) ?? 0) <= 0) this.removeTool(p, c.id);
    }
  }

  private setEquipped(p: PlayerState, toolId: string | null) {
    if (p.tool === toolId) return;
    p.tool = toolId;
    this.t.broadcast("eq", { sid: p.sid, tool: toolId });
  }

  private onEquip(sid: string, toolId: unknown) {
    const p = this.players.get(sid);
    // w wielkiej walce Ban Hammer zostaje w ręce do końca walki
    if (!p || p.freeMove) return;
    if (toolId === null) return this.setEquipped(p, null);
    if (typeof toolId === "string" && p.tools.includes(toolId) && !p.dead) this.setEquipped(p, toolId);
  }

  private broadcastHp(p: PlayerState) {
    this.t.broadcast("hp", { sid: p.sid, hp: Math.round(p.hp), max: p.maxHp });
  }

  /** Zadaje obrażenia. attacker = null dla lawy/skryptów. */
  private damage(victim: PlayerState, amount: number, attacker: PlayerState | null, force = false) {
    // boty sterowane przez serwer nie dostają obrażeń (walka anime to tylko pokaz)
    if (victim.dead || amount <= 0 || victim.actor) return;
    if (!force) {
      if (Date.now() < victim.protectedUntil) return;
      if (attacker && !this.data.pvp) return;
    }
    victim.hp = Math.max(0, victim.hp - amount);
    this.broadcastHp(victim);
    if (victim.hp <= 0) {
      this.t.send(victim.sid, "kill");
      this.markDead(victim, attacker);
    }
  }

  private heal(p: PlayerState, amount: number) {
    if (p.dead) return;
    p.hp = Math.min(p.maxHp, p.hp + amount);
    this.broadcastHp(p);
  }

  // ---------- strażnik ruchu (ochrona przed oszustami) ----------

  /** kiedy skrypt ostatnio przesunął klocek (gracze stojący na ruchomych platformach jadą szybciej) */
  private partMovedAt = new Map<string, number>();

  /** teleport ze skryptu, odrodzenie - przez chwilę każda pozycja jest dobra */
  private moveGrace(p: PlayerState, ms: number) {
    Object.assign(p.mv, { x: p.x, y: p.y, z: p.z, t: Date.now(), graceUntil: Date.now() + ms, airTime: 0, airStartY: p.y });
  }

  /** czy ruch jest możliwy (prędkość, skok, latanie) - z dużym zapasem, żeby nie karać uczciwych graczy */
  private moveAllowed(p: PlayerState, x: number, y: number, z: number): boolean {
    const mv = p.mv;
    const now = Date.now();
    const accept = () => {
      Object.assign(mv, { x, y, z, t: now });
      return true;
    };
    if (p.dead || p.cheats || p.actor || p.freeMove || now < mv.graceUntil) return accept() && this.resetAir(p, y);
    const dt = Math.min(2, Math.max(0.05, (now - mv.t) / 1000));
    const seat = p.seat ? this.partsById.get(p.seat) : undefined;
    // pod nogami: klocek / teren (albo woda, albo siedzenie)
    const ground = raycastParts(this.collisions, x, y + 0.6, z, 0, -1, 0, 4);
    const inWater = waterAt(this.collisions, x, y + 1.5, z) !== null;
    const climbing = [...this.collisions.query(x - 3, x + 3, z - 3, z + 3)].some((b) => b.part.shape === "truss" && y + PLAYER_HEIGHT > b.minY - 2 && y < b.maxY + 3);
    const grounded = !!seat || inWater || !!ground || climbing;
    // prędkość w poziomie
    const plane = seat?.vehicle === "plane";
    const speed = plane ? 140 : seat?.vehicle ? 95 : Math.max(mv.walk, 16) * (now < mv.boostUntil ? mv.boostMult : 1);
    let allowH = (speed * 1.5 + 12) * dt + 6;
    const movedPart = ground && ground.part.id !== "__terrain" ? this.partMovedAt.get(ground.part.id) : undefined;
    if (movedPart && now - movedPart < 1500) allowH += 150 * dt + 20; // ruchoma platforma
    // w górę: skok albo trampolina
    const upSpeed = Math.max(mv.jump, this.hasBounce ? 110 : 0, plane ? 110 : 50);
    let allowUp = upSpeed * 1.4 * dt + 6;
    if (movedPart && now - movedPart < 1500) allowUp += 150 * dt + 20; // winda
    const dh = Math.hypot(x - mv.x, z - mv.z);
    const up = y - mv.y;
    if (dh > allowH || up > allowUp) return this.moveViolation(p, dh > allowH ? `za szybki ruch (${dh.toFixed(0)} w ${dt.toFixed(2)} s)` : "za wysoki skok");
    // latanie: długo w powietrzu i nie spada
    if (grounded) this.resetAir(p, y);
    else {
      if (mv.airTime === 0) mv.airStartY = mv.y;
      mv.airTime += dt;
      const maxAir = ((2 * upSpeed) / Math.max(10, this.data.gravity)) * 1.6 + 1.5;
      if (mv.airTime > maxAir && y > mv.airStartY - 1) return this.moveViolation(p, "latanie");
    }
    return accept();
  }

  private resetAir(p: PlayerState, y: number) {
    p.mv.airTime = 0;
    p.mv.airStartY = y;
    return true;
  }

  private get hasBounce() {
    return (this._hasBounce ??= this.data.parts.some((q) => q.kind === "bounce"));
  }
  private _hasBounce: boolean | undefined;

  private moveViolation(p: PlayerState, reason: string): false {
    const now = Date.now();
    const mv = p.mv;
    mv.strikes = mv.strikes.filter((t) => now - t < 60_000);
    mv.strikes.push(now);
    mv.airTime = 0;
    mv.t = now;
    // wraca na ostatnią dobrą pozycję
    this.t.send(p.sid, "tp", { x: mv.x, y: mv.y, z: mv.z });
    if (mv.strikes.length === 1) this.t.send(p.sid, "chat", { from: "", text: "⚠️ Serwer cofnął twój ruch (niemożliwy ruch)", system: true });
    if (mv.strikes.length === 12) this.t.cheat?.(p.sid, reason, false);
    if (mv.strikes.length >= 40) this.t.cheat?.(p.sid, reason, true);
    return false;
  }

  // ---------- siedzenia i pojazdy ----------

  /** kto siedzi na którym siedzeniu (id klocka -> gracz) */
  private seated = new Map<string, string>();
  /** położenie części pojazdów na starcie gry */
  private vehicleHome = new Map<string, { x: number; y: number; z: number; ry: number }>();

  /** sadza gracza na siedzeniu / w pojeździe; force = bez sprawdzania odległości (skrypt: sitIn) */
  private sitOn(p: PlayerState, part: Part, force: boolean): boolean {
    if (part.kind !== "seat" || p.dead || p.seat || this.seated.has(part.id)) return false;
    // gracz musi być przy siedzeniu (ochrona przed oszustwami)
    const margin = 10;
    if (!force && (Math.abs(p.x - part.x) > part.sx / 2 + margin || Math.abs(p.y - part.y) > part.sy / 2 + margin || Math.abs(p.z - part.z) > part.sz / 2 + margin)) return false;
    this.seated.set(part.id, p.sid);
    p.seat = part.id;
    if (force) {
      // skrypt przenosi gracza do pojazdu - jego nowa pozycja to siedzenie
      Object.assign(p, { x: part.x, y: part.y + part.sy / 2, z: part.z, ry: (part.ry * Math.PI) / 180 });
      this.moveGrace(p, 2000);
    }
    if (part.vehicle) {
      const parts = new Map(this.groupParts(part).map((o) => [o.id, { x: o.x, y: o.y, z: o.z, ry: o.ry }]));
      this.rides.set(p.sid, { seat: { x: part.x, y: part.y, z: part.z, ry: part.ry }, parts });
    }
    this.t.broadcast("seat", { sid: p.sid, id: part.id });
    this.lua?.fire("sit", p.sid, part.name);
    return true;
  }

  /** odstawia pojazd (wszystkie jego części) na miejsce startowe, jeśli nikt w nim nie siedzi */
  private resetVehicle(seat: Part): boolean {
    const group = this.groupParts(seat);
    if (group.some((q) => this.seated.has(q.id))) return false;
    // uszkodzone auto najpierw się naprawia
    this.repair(seat.group ?? seat.id);
    const moved: Record<string, unknown>[] = [];
    for (const q of group) {
      const home = this.vehicleHome.get(q.id);
      if (!home) continue;
      Object.assign(q, home);
      this.collisions.set(q);
      this.dirtyParts.set(q.id, { ...this.dirtyParts.get(q.id), ...home });
      moved.push({ id: q.id, ...home });
    }
    // od razu do graczy: sitIn zaraz po resetVehicle wysyła "seat", a pojazd musi już stać na miejscu
    if (moved.length) this.t.broadcast("part", moved);
    return true;
  }
  // ---------- rozbijanie pojazdów (siedzenie z breakable) ----------

  /** uszkodzone pojazdy: zdrowie 0-100, kopia całego auta do naprawy i odpadłe części */
  private wrecks = new Map<string, { hp: number; originals: Part[]; debris: Map<string, number>; at: number; repairAt: number }>();
  /** wyrzut z auta czekający na początek ragdolla */
  private ragKicks = new Map<string, { v: [number, number, number]; skip: Set<string>; until: number }>();
  private debrisSeq = 0;

  private addRuntimePart(part: Part) {
    this.partsById.set(part.id, part);
    this.collisions.set(part);
    this.t.broadcast("partAdd", part);
  }

  /** połączenie z pola `link` klocka (spaw, zawias, przegub, lina, sprężyna) */
  private linkPart(p: Part) {
    const l = p.link;
    if (!l) return;
    const other = this.partsById.get(l.to) ?? [...this.partsById.values()].find((q) => q.name === l.to && q.id !== p.id);
    if (!other || (!p.dynamic && !other.dynamic)) return;
    const w = (v: [number, number, number] | undefined) => v;
    const axis = l.axis ? Math.hypot(...l.axis) > 0 : false;
    this.rigid.joint("link:" + p.id, {
      type: l.type,
      a: p.id,
      b: other.id,
      pa: l.pivot ? toLocal(p, w(l.pivot)!) : undefined,
      pb: l.pivot ? toLocal(other, w(l.pivot)!) : undefined,
      axis: axis ? dirToLocal(p, l.axis!) : undefined,
      length: l.length,
      stiffness: l.stiffness,
      damping: l.damping,
      speed: l.speed ? (l.speed * Math.PI) / 180 : undefined,
      // zawias i servo: granice w stopniach, prowadnica: w jednostkach
      min: l.min === undefined ? undefined : l.type === "prismatic" ? l.min : (l.min * Math.PI) / 180,
      max: l.max === undefined ? undefined : l.type === "prismatic" ? l.max : (l.max * Math.PI) / 180,
      target: l.target === undefined ? undefined : (l.target * Math.PI) / 180,
    });
  }

  private dropRuntimePart(id: string) {
    if (!this.partsById.delete(id)) return;
    this.collisions.remove(id);
    this.rigid.remove(id);
    this.dirtyParts.delete(id);
    this.t.broadcast("partRemove", id);
  }

  /** kierowca uderzył w coś z prędkością `v`: auto gubi części od przodu, przy dużej prędkości kierowca wylatuje */
  private onBump(sid: string, msg: unknown) {
    const p = this.players.get(sid);
    const seat = p?.seat ? this.partsById.get(p.seat) : undefined;
    const impact = finite((msg as { v?: unknown } | null)?.v, 0, 200) ?? 0;
    if (!p || p.dead || !seat?.vehicle || seat.vehicle === "skate" || impact < 18) return;
    const ride = this.rides.get(p.sid);
    if (!ride) return;
    const fx = -Math.sin(p.ry), fz = -Math.cos(p.ry);
    // burzy to, co da się zburzyć (mur, dom), także zwykłym autem
    if (impact >= 22) this.smash(p, seat, ride, impact, fx, fz);
    if (seat.breakable) this.hurt(seat, impact, fx, fz, { p, ride });
  }

  /** uszkodzenie pojazdu (rozbijalnego): odpadają części, przy mocnym uderzeniu kierowca wylatuje; stojący pojazd też można uszkodzić */
  private hurt(seat: Part, impact: number, fx: number, fz: number, who?: { p: PlayerState; ride: { seat: { x: number; y: number; z: number; ry: number }; parts: Map<string, { x: number; y: number; z: number; ry: number }> } }) {
    const now = Date.now();
    const w = this.wreckOf(seat);
    if (now - w.at < 600) return;
    w.at = now;
    w.hp = Math.max(0, w.hp - (impact - 12) * 1.1);
    const p = who?.p;
    const ride = who?.ride ?? { seat: { x: seat.x, y: seat.y, z: seat.z, ry: seat.ry }, parts: new Map(this.groupParts(seat).map((q) => [q.id, { x: q.x, y: q.y, z: q.z, ry: q.ry }])) };
    const poseOf = (id: string) => {
      if (p && who) return this.ridePose(p, seat, who.ride, id, p);
      const q = this.partsById.get(id)!;
      return { x: q.x, y: q.y, z: q.z, ry: q.ry };
    };
    const cx = p?.x ?? seat.x, cy = p?.y ?? seat.y, cz = p?.z ?? seat.z;
    const body = [...ride.parts.keys()].filter((id) => id !== seat.id && this.partsById.has(id));
    const total = w.originals.length - 1;
    // im mniej zdrowia, tym więcej części już odpadło; przy zerze wszystkie
    const lose = w.hp <= 0 ? body.length : Math.max(0, Math.ceil(total * (1 - w.hp / 100) * 0.7) - (total - body.length));
    // najpierw to, co z przodu (z odrobiną przypadku)
    const front = body
      .map((id) => ({ id, at: poseOf(id) }))
      .map((q) => ({ ...q, score: (q.at.x - cx) * fx + (q.at.z - cz) * fz + Math.random() * 4 }))
      .sort((a, b) => b.score - a.score)
      .slice(0, lose);
    const wrecked = w.hp <= 0;
    const group = new Set(ride.parts.keys());
    const fly = (id: string, at: { x: number; y: number; z: number; ry: number }) => {
      const side = () => (Math.random() - 0.5) * 30;
      this.breakOff(w, ride, id, at, [fx * impact * 0.35 + side(), 12 + Math.random() * 22, fz * impact * 0.35 + side()]);
    };
    for (const q of front) fly(q.id, q.at);

    this.t.broadcast("fx", { kind: "sparks", x: cx + fx * 4, y: cy, z: cz + fz * 4, n: 24 });
    this.t.broadcast("fx", { kind: "smoke", x: cx + fx * 4, y: cy, z: cz + fz * 4, n: wrecked ? 30 : 8 });
    if (p) this.lua?.fire("crash", p.sid, "wall");

    if (!wrecked && impact < 45) return;
    const at = poseOf(seat.id);
    if (p && who) {
      this.moveGrace(p, 3000);
      this.standUp(p);
      // wylatuje do przodu z prędkością jazdy (przez własne auto przelatuje)
      const v: [number, number, number] = [fx * impact * 0.9, 22 + impact * 0.2, fz * impact * 0.9];
      this.ragKicks.set(p.sid, { v, skip: group, until: now + 2000 });
      this.t.send(p.sid, "eject", { v });
    }
    if (!wrecked) return;
    // zniszczone: siedzenie też odpada, a po chwili auto wraca całe na miejsce startu
    if (p) ride.parts.set(seat.id, { x: seat.x, y: seat.y, z: seat.z, ry: seat.ry });
    fly(seat.id, p ? { ...at, x: seat.x, y: seat.y, z: seat.z, ry: seat.ry } : at);
    this.t.broadcast("fx", { kind: "fire", x: at.x, y: at.y, z: at.z, n: 40 });
    w.repairAt = now + 15_000;
  }

  // ---------- burzenie (destructible) ----------

  private smashed: { originals: Part[]; debris: Map<string, number>; restoreAt: number }[] = [];

  /** pojazd wjechał w coś zburzalnego przed sobą: cały model rozpada się na lecące części */
  private smash(p: PlayerState, seat: Part, ride: { parts: Map<string, unknown> }, impact: number, fx: number, fz: number) {
    const mine = new Set(ride.parts.keys());
    // przód i szerokość pojazdu liczone od kierowcy
    let nose = 4, half = 3;
    const rx = -fz, rz = fx;
    for (const id of mine) {
      const q = this.partsById.get(id);
      if (!q) continue;
      nose = Math.max(nose, (q.x - p.x) * fx + (q.z - p.z) * fz + Math.max(q.sx, q.sz) / 2);
      half = Math.max(half, Math.abs((q.x - p.x) * rx + (q.z - p.z) * rz) + Math.max(q.sx, q.sz) / 2);
    }
    const hit = new Set<string>();
    for (const q of this.partsById.values()) {
      if (!q.destructible || q.debris || mine.has(q.id)) continue;
      const r = Math.max(q.sx, q.sz) / 2;
      const a = (q.x - p.x) * fx + (q.z - p.z) * fz, b = (q.x - p.x) * rx + (q.z - p.z) * rz;
      if (a > -2 && a < nose + r + 3 && Math.abs(b) < half + r + 2 && Math.abs(q.y - p.y) < 14 + q.sy / 2) hit.add(q.group ?? q.id);
    }
    if (!hit.size) return;
    const victims = [...this.partsById.values()].filter((q) => !q.debris && !mine.has(q.id) && q.destructible && hit.has(q.group ?? q.id)).slice(0, 300);
    const rec = { originals: victims.map((q) => ({ ...q })), debris: new Map<string, number>(), restoreAt: Date.now() + 25_000 };
    let n = 0;
    for (const q of victims) {
      this.dropRuntimePart(q.id);
      // reszta przepada (za dużo ciał naraz zwalnia grę)
      if (n++ >= 150) continue;
      const side = () => (Math.random() - 0.5) * 24;
      this.throwPiece(rec, { ...q, id: `${q.id}~s${++this.debrisSeq}`.slice(-40), dynamic: true, debris: true, bounce: 0.3, collide: true, group: undefined, destructible: undefined }, [fx * impact * 0.45 + side(), 6 + Math.random() * 16, fz * impact * 0.45 + side()], 25_000);
    }
    this.smashed.push(rec);
    this.t.broadcast("fx", { kind: "smoke", x: p.x + fx * nose, y: p.y + 2, z: p.z + fz * nose, n: 30 });
    this.t.broadcast("fx", { kind: "dust", x: p.x + fx * nose, y: p.y + 1, z: p.z + fz * nose, n: 30 });
  }

  /** wybuch w świecie z klocków: burzy to, co „Burzy się”, rzuca ruchome klocki i graczy, rani i psuje pojazdy */
  private blast(x: number, y: number, z: number, radius: number, power: number) {
    const now = Date.now();
    const out = (px: number, py: number, pz: number) => {
      const dx = px - x, dy = py - y, dz = pz - z, d = Math.hypot(dx, dy, dz) || 1;
      return { d, f: Math.max(0, 1 - d / radius), nx: dx / d, ny: dy / d, nz: dz / d };
    };
    const near = (q: Part) => out(q.x, q.y, q.z).d < radius + Math.hypot(q.sx, q.sy, q.sz) / 2;
    // burzenie: cały model (grupa), jeśli którakolwiek jego część jest w zasięgu
    const groups = new Set<string>();
    for (const q of this.partsById.values()) if (q.destructible && !q.debris && near(q)) groups.add(q.group ?? q.id);
    if (groups.size) {
      const victims = [...this.partsById.values()].filter((q) => q.destructible && !q.debris && groups.has(q.group ?? q.id)).slice(0, 300);
      const rec = { originals: victims.map((q) => ({ ...q })), debris: new Map<string, number>(), restoreAt: now + 25_000 };
      let k = 0;
      for (const q of victims) {
        this.dropRuntimePart(q.id);
        if (k++ >= 150) continue;
        const o = out(q.x, q.y, q.z);
        const s = power * 0.45 * Math.max(0.25, o.f);
        this.throwPiece(rec, { ...q, id: `${q.id}~s${++this.debrisSeq}`.slice(-40), dynamic: true, debris: true, bounce: 0.3, collide: true, group: undefined, destructible: undefined }, [o.nx * s + (Math.random() - 0.5) * 10, 8 + Math.random() * 14 + o.f * 16, o.nz * s + (Math.random() - 0.5) * 10], 25_000);
      }
      this.smashed.push(rec);
    }
    // ruchome klocki
    for (const q of this.partsById.values()) {
      if (!q.dynamic || q.debris || !this.rigid.bodies.has(q.id)) continue;
      const o = out(q.x, q.y, q.z);
      if (o.d > radius) continue;
      const s = power * 0.6 * o.f;
      this.rigid.push(q.id, o.nx * s, o.ny * s + s * 0.4, o.nz * s);
    }
    // gracze
    for (const p of this.players.values()) {
      if (p.dead || p.seat) continue;
      const o = out(p.x, p.y + 2.5, p.z);
      if (o.d > radius) continue;
      const v: [number, number, number] = [o.nx * power * o.f * 0.9, 14 + power * o.f * 0.4, o.nz * power * o.f * 0.9];
      this.moveGrace(p, 3000);
      this.ragKicks.set(p.sid, { v, skip: new Set(), until: now + 2000 });
      this.t.send(p.sid, "eject", { v });
      this.damage(p, Math.round(power * o.f * 0.8), null);
    }
    // pojazdy rozbijalne
    for (const q of this.partsById.values()) {
      if (q.kind !== "seat" || !q.breakable || this.seated.has(q.id)) continue;
      const o = out(q.x, q.y, q.z);
      if (o.d < radius) this.hurt(q, 20 + power * o.f, o.nx, o.nz);
    }
    this.t.broadcast("fx", { kind: "fire", x, y, z, n: 40 });
    this.t.broadcast("fx", { kind: "smoke", x, y, z, n: 30 });
    this.t.broadcast("fx", { kind: "sparks", x, y, z, n: 30 });
    return true;
  }

  /** zderzenia pojazdów: dwa rozbijalne auta (jadące albo jedno stojące) psują się oba */
  private stepCrashes(riders: { p: PlayerState; seat: Part; ride: { seat: { x: number; y: number; z: number; ry: number }; parts: Map<string, { x: number; y: number; z: number; ry: number }> }; v: number }[]) {
    const breakers = riders.filter((r) => r.seat.breakable && r.v >= 8);

    if (!breakers.length) return;
    const boxes = (r: (typeof riders)[number]) => [...r.ride.parts.keys()].map((id) => ({ q: this.partsById.get(id)!, at: this.ridePose(r.p, r.seat, r.ride, id, r.p) })).filter((x) => x.q && x.q.sy > 0.4 && x.q.transparency < 1);
    const touch = (a: ReturnType<typeof boxes>, b: { q: Part; at: { x: number; y: number; z: number } }[]) =>
      a.some((x) => b.some((y) => Math.abs(x.at.x - y.at.x) < (x.q.sx + y.q.sx) / 2 - 0.2 && Math.abs(x.at.z - y.at.z) < (x.q.sz + y.q.sz) / 2 - 0.2 && Math.abs(x.at.y - y.at.y) < (x.q.sy + y.q.sy) / 2));
    const now = Date.now();
    const key = (a: string, b: string) => (a < b ? a + "|" + b : b + "|" + a);
    const mineParts = new Set(riders.flatMap((r) => [...r.ride.parts.keys()]));
    let parked: { seat: Part; boxes: { q: Part; at: { x: number; y: number; z: number } }[] }[] | null = null;
    const heading = (r: (typeof riders)[number]) => [-Math.sin(r.p.ry), -Math.cos(r.p.ry)];
    for (let i = 0; i < breakers.length; i++) {
      const A = breakers[i];
      const ba = boxes(A);
      const fa = heading(A);
      // z innym jadącym rozbijalnym
      for (const B of riders) {
        if (B === A || !B.seat.breakable || (A.p.sid > B.p.sid && breakers.includes(B))) continue;
        const k = key(A.p.sid, B.p.sid);
        if (now - (this.crashHit.get(k) ?? 0) < 900 || !touch(ba, boxes(B))) continue;
        this.crashHit.set(k, now);
        const fb = heading(B);
        const rel = Math.hypot(fa[0] * A.v - fb[0] * B.v, fa[1] * A.v - fb[1] * B.v);
        if (rel < 18) continue;
        const dx = B.p.x - A.p.x, dz = B.p.z - A.p.z, d = Math.hypot(dx, dz) || 1;
        this.hurt(A.seat, rel, dx / d, dz / d, { p: A.p, ride: A.ride });
        this.hurt(B.seat, rel, -dx / d, -dz / d, { p: B.p, ride: B.ride });
      }
      // ze stojącym rozbijalnym pojazdem
      parked ??= [...this.partsById.values()]
        .filter((q) => q.kind === "seat" && q.breakable && q.vehicle && q.vehicle !== "skate" && !this.seated.has(q.id))
        .map((seat) => ({ seat, boxes: this.groupParts(seat).filter((q) => !mineParts.has(q.id) && q.sy > 0.4).map((q) => ({ q, at: q })) }));
      for (const P of parked) {
        const k = key(A.p.sid, P.seat.id);
        if (now - (this.crashHit.get(k) ?? 0) < 900 || !touch(ba, P.boxes)) continue;
        this.crashHit.set(k, now);
        if (A.v < 18) continue;
        this.hurt(P.seat, A.v, fa[0], fa[1]);
        this.hurt(A.seat, A.v * 0.8, fa[0], fa[1], { p: A.p, ride: A.ride });
      }
    }
    for (const [k, t] of this.crashHit) if (now - t > 5000) this.crashHit.delete(k);
  }
  private crashHit = new Map<string, number>();

  private wreckOf(seat: Part) {
    const key = seat.group ?? seat.id;
    let w = this.wrecks.get(key);
    if (!w) {
      const originals = this.groupParts(seat).map((q) => ({ ...q, ...this.vehicleHome.get(q.id) }));
      this.wrecks.set(key, (w = { hp: 100, originals, debris: new Map(), at: 0, repairAt: 0 }));
    }
    return w;
  }

  /** gdzie jest część jadącego pojazdu, gdy kierowca stoi w `at` (tak samo liczy standUp) */
  private ridePose(p: PlayerState, seat: Part, ride: { seat: { x: number; y: number; z: number; ry: number }; parts: Map<string, { x: number; y: number; z: number; ry: number }> }, id: string, at: { x: number; y: number; z: number }) {
    const turn = ((p.ry * 180) / Math.PI - ride.seat.ry) * (Math.PI / 180);
    const cos = Math.cos(turn), sin = Math.sin(turn);
    const o = ride.parts.get(id)!;
    const dx = o.x - ride.seat.x, dz = o.z - ride.seat.z;
    return { x: at.x + dx * cos + dz * sin, y: at.y - seat.sy / 2 + (o.y - ride.seat.y), z: at.z - dx * sin + dz * cos, ry: (((o.ry + (turn * 180) / Math.PI) % 360) + 360) % 360 };
  }

  /** część odrywa się od pojazdu i leci jako osobny klocek z fizyką */
  private breakOff(w: { debris: Map<string, number> }, ride: { parts: Map<string, unknown> }, id: string, at: { x: number; y: number; z: number; ry: number }, v: [number, number, number]) {
    const part = this.partsById.get(id);
    if (!part) return;
    ride.parts.delete(id);
    this.dropRuntimePart(id);
    this.throwPiece(w, { ...part, ...at, id: `${id}~${++this.debrisSeq}`.slice(-40), kind: "normal", dynamic: true, debris: true, bounce: 0.2, collide: true }, v, 20_000);
  }

  private throwPiece(w: { debris: Map<string, number> }, piece: Part, v: [number, number, number], ms: number) {
    delete piece.group;
    delete piece.vehicle;
    delete piece.breakable;
    this.addRuntimePart(piece);
    this.rigid.add(piece);
    this.rigid.setVelocity(piece.id, ...v);
    w.debris.set(piece.id, Date.now() + ms);
  }

  /** rozbity samolot rozpada się na części i spada (zamiast wisieć w powietrzu), po chwili wraca na start */
  private wreckVehicle(p: PlayerState, seat: Part, ride: { seat: { x: number; y: number; z: number; ry: number }; parts: Map<string, { x: number; y: number; z: number; ry: number }> }) {
    const w = this.wreckOf(seat);
    const speed = this.runRec.get(p.sid)?.v ?? 0;
    const fx = -Math.sin(p.ry), fz = -Math.cos(p.ry);
    const ids = [...ride.parts.keys()].filter((id) => this.partsById.has(id));
    this.standUp(p);
    // największe części zostają jako lecące szczątki (reszta znika - za dużo ciał naraz zwalnia grę)
    const vol = (id: string) => { const q = this.partsById.get(id)!; return q.sx * q.sy * q.sz; };
    ids.sort((a, b) => vol(b) - vol(a));
    ids.forEach((id, i) => {
      const q = this.partsById.get(id);
      if (!q) return;
      if (i >= 100) return void (ride.parts.delete(id), this.dropRuntimePart(id));
      const r = () => (Math.random() - 0.5) * 12;
      this.breakOff(w, ride, id, q, [fx * speed * 0.25 + r(), 4 + Math.random() * 8, fz * speed * 0.25 + r()]);
    });
    this.t.broadcast("fx", { kind: "fire", x: p.x, y: p.y + 1, z: p.z, n: 40 });
    w.hp = 0;
    w.repairAt = Date.now() + 15_000;
  }

  // ---------- pojazd uderza gracza ----------

  private runRec = new Map<string, { x: number; z: number; t: number; v: number }>();
  private runHit = new Map<string, number>();

  /** pędzący pojazd odrzuca przechodniów: dostają ragdolla i lecą daleko do przodu */
  private stepRunOver() {
    const now = Date.now();
    const riders: Parameters<GameSim["stepCrashes"]>[0] = [];
    for (const [sid, ride] of this.rides) {
      const p = this.players.get(sid);
      const seat = p?.seat ? this.partsById.get(p.seat) : undefined;
      if (!p || !seat?.vehicle || seat.vehicle === "skate") continue;
      const rec = this.runRec.get(sid);
      if (!rec) this.runRec.set(sid, { x: p.x, z: p.z, t: now, v: 0 });
      else if (rec.x !== p.x || rec.z !== p.z) {
        const dt = (now - rec.t) / 1000;
        if (dt > 0.01) rec.v = Math.min(200, Math.hypot(p.x - rec.x, p.z - rec.z) / dt);
        Object.assign(rec, { x: p.x, z: p.z, t: now });
      } else if (now - rec.t > 400) rec.v = 0;
      const v = this.runRec.get(sid)!.v;
      riders.push({ p, seat, ride, v });
      if (v < 14) continue;
      const parts = [...ride.parts.keys()].map((id) => ({ id, q: this.partsById.get(id)! })).filter((x) => x.q);
      for (const o of this.players.values()) {
        if (o === p || o.dead || o.seat || o.actor || o.anim === "ragdoll" || now - (this.runHit.get(o.sid) ?? 0) < 1500) continue;
        const s = this.charScale(o);
        const struck = parts.some(({ id, q }) => {
          const at = this.ridePose(p, seat, ride, id, p);
          const r = Math.max(q.sx, q.sz) / 2 + 0.9 * s;
          return Math.abs(o.x - at.x) < r && Math.abs(o.z - at.z) < r && o.y < at.y + q.sy / 2 && o.y + 5.2 * s > at.y - q.sy / 2;
        });
        if (!struck) continue;
        this.runHit.set(o.sid, now);
        const dx = -Math.sin(p.ry), dz = -Math.cos(p.ry);
        const side = (Math.random() - 0.5) * 0.4;
        const k = Math.min(120, v * 1.1);
        const vel: [number, number, number] = [dx * k - dz * side * k, 22 + v * 0.3, dz * k + dx * side * k];
        this.moveGrace(o, 3000);
        this.ragKicks.set(o.sid, { v: vel, skip: new Set(), until: now + 2000 });
        this.t.send(o.sid, "eject", { v: vel });
        this.t.broadcast("fx", { kind: "sparks", x: o.x, y: o.y + 2, z: o.z, n: 14 });
      }
    }
    for (const sid of this.runRec.keys()) if (!this.rides.has(sid)) this.runRec.delete(sid);
    this.stepCrashes(riders);
  }

  // ---------- niszczarki (shred) i tłoki (piston) ----------

  private pistonHome = new Map<string, { x: number; y: number; z: number }>();
  private shredPrev = new Map<string, { x: number; y: number; z: number }>();

  /** tłoki: szybkie uderzenie, chwila na dole, powolny powrót */
  private stepPistons() {
    const t = (Date.now() / 2600) % 1;
    const f = t < 0.12 ? t / 0.12 : t < 0.3 ? 1 : t < 0.8 ? 1 - (t - 0.3) / 0.5 : 0;
    const moved: Part[] = [];
    for (const q of this.partsById.values()) {
      if (!q.piston) continue;
      let home = this.pistonHome.get(q.id);
      if (!home) this.pistonHome.set(q.id, (home = { x: q.x, y: q.y, z: q.z }));
      const a = (q.ry * Math.PI) / 180, [dx, dy, dz] = q.piston;
      const x = round2(home.x + (dx * Math.cos(a) + dz * Math.sin(a)) * f), y = round2(home.y + dy * f), z = round2(home.z + (dz * Math.cos(a) - dx * Math.sin(a)) * f);
      if (x === q.x && y === q.y && z === q.z) continue;
      Object.assign(q, { x, y, z });
      this.collisions.set(q);
      moved.push(q);
    }
    if (moved.length) this.t.broadcast("part", moved);
  }

  private stepShredders() {
    const zones = [...this.partsById.values()].filter((q) => q.shred);
    if (!zones.length) return;
    const hit = (at: { x: number; y: number; z: number }, part: Part) =>
      zones.some((s) => {
        const a = (s.ry * Math.PI) / 180, dx = at.x - s.x, dz = at.z - s.z;
        const r = Math.min(1.5, Math.min(part.sx, part.sz) / 2);
        return Math.abs(dx * Math.cos(a) - dz * Math.sin(a)) <= s.sx / 2 + r && Math.abs(dx * Math.sin(a) + dz * Math.cos(a)) <= s.sz / 2 + r && Math.abs(at.y - s.y) <= s.sy / 2 + Math.min(1, part.sy / 2);
      });
    // szczątki, które wpadły w niszczarkę, znikają
    for (const w of this.wrecks.values())
      for (const id of w.debris.keys()) {
        const q = this.partsById.get(id);
        if (q && !id.includes("~k") && hit(q, q)) {
          this.dropRuntimePart(id);
          w.debris.delete(id);
        }
      }
    for (const [sid, ride] of this.rides) {
      const p = this.players.get(sid);
      const seat = p?.seat ? this.partsById.get(p.seat) : undefined;
      if (!p || p.dead || !seat?.vehicle || seat.vehicle === "skate") continue;
      const prev = this.shredPrev.get(sid) ?? p;
      this.shredPrev.set(sid, { x: p.x, y: p.y, z: p.z });
      // kilka punktów po drodze od poprzedniej pozycji, żeby szybki samolot nie przeskoczył lasera
      const path = [1, 2 / 3, 1 / 3].map((k) => ({ x: prev.x + (p.x - prev.x) * k, y: prev.y + (p.y - prev.y) * k, z: prev.z + (p.z - prev.z) * k }));
      const caught = [...ride.parts.keys()].filter((id) => {
        const part = this.partsById.get(id);
        return part && path.some((at) => hit(this.ridePose(p, seat, ride, id, at), part));
      });
      if (!caught.length) continue;
      const w = this.wreckOf(seat);
      const total = w.originals.length;
      /** zmielona część: zamiast niej wylatują dwa małe klocki w jej kolorze */
      const chew = (id: string) => {
        const part = this.partsById.get(id);
        if (!part) return;
        const at = this.ridePose(p, seat, ride, id, p);
        ride.parts.delete(id);
        this.dropRuntimePart(id);
        for (let i = 0; i < 2 && w.debris.size < 60; i++)
          this.throwPiece(w, { ...part, ...at, id: `${id}~k${++this.debrisSeq}`.slice(-40), shape: "box", kind: "normal", sx: 0.7, sy: 0.7, sz: 0.7, mesh: undefined, union: undefined, dynamic: true, debris: true, bounce: 0.4, collide: true }, [(Math.random() - 0.5) * 40, 20 + Math.random() * 25, (Math.random() - 0.5) * 40], 4000);
      };
      const first = this.ridePose(p, seat, ride, caught[0], p);
      this.t.broadcast("fx", { kind: "sparks", x: first.x, y: first.y, z: first.z, n: 20 });
      if (!caught.includes(seat.id)) {
        for (const id of caught) chew(id);
        w.hp = Math.max(1, (100 * ride.parts.size) / total);
        continue;
      }
      // niszczarka dosięgła fotela: kierowca wylatuje w górę, z pojazdu zostają strzępy
      const group = new Set(ride.parts.keys());
      const at = this.ridePose(p, seat, ride, seat.id, p);
      this.moveGrace(p, 3000);
      this.standUp(p);
      const v: [number, number, number] = [(Math.random() - 0.5) * 30, 55, (Math.random() - 0.5) * 30];
      this.ragKicks.set(p.sid, { v, skip: group, until: Date.now() + 2000 });
      this.t.send(p.sid, "eject", { v });
      this.lua?.fire("crash", p.sid, "wall");
      this.shredPrev.delete(sid);
      for (const id of group) {
        const q = this.partsById.get(id);
        if (q) {
          ride.parts.set(id, { x: q.x, y: q.y, z: q.z, ry: q.ry });
          chew(id);
        }
      }
      this.t.broadcast("fx", { kind: "fire", x: at.x, y: at.y, z: at.z, n: 30 });
      w.hp = 0;
      w.repairAt = Date.now() + 15_000;
    }
  }

  private repair(key: string) {
    const w = this.wrecks.get(key);
    if (!w) return;
    this.wrecks.delete(key);
    for (const id of w.debris.keys()) this.dropRuntimePart(id);
    for (const q of w.originals) {
      this.dropRuntimePart(q.id);
      this.addRuntimePart({ ...q });
    }
  }

  /** sprzątanie szczątków i naprawa zniszczonych pojazdów */
  private stepWrecks() {
    const now = Date.now();
    for (const rec of this.smashed) {
      for (const [id, until] of rec.debris)
        if (now > until) (this.dropRuntimePart(id), rec.debris.delete(id));
      if (now > rec.restoreAt) {
        for (const id of rec.debris.keys()) this.dropRuntimePart(id);
        for (const q of rec.originals) if (!this.partsById.has(q.id)) this.addRuntimePart({ ...q });
        rec.debris.clear();
      }
    }
    this.smashed = this.smashed.filter((r) => now <= r.restoreAt);
    for (const [key, w] of this.wrecks) {
      for (const [id, until] of w.debris)
        if (now > until) {
          this.dropRuntimePart(id);
          w.debris.delete(id);
        }
      if (w.repairAt && now > w.repairAt) this.repair(key);
    }
  }

  /** pojazd w chwili wsiadania: siedzenie i części modelu (żeby po wyjściu przestawić cały model) */
  private rides = new Map<string, { seat: { x: number; y: number; z: number; ry: number }; parts: Map<string, { x: number; y: number; z: number; ry: number }> }>();

  /** klocki jednego modelu (albo sam klocek) */
  private groupParts(part: Part): Part[] {
    if (!part.group) return [part];
    return [...this.partsById.values()].filter((o) => o.group === part.group);
  }

  // ---------- administracja gry (właściciel, współtwórcy, moderatorzy) ----------

  /** nazwy narzędzi tej gry (do okna admina) */
  toolNames(): string[] {
    return this.data.tools.map((t) => t.name);
  }

  /** daje narzędzie po nazwie ("*" = wszystkie) */
  adminGiveTool(sid: string, name: string): number {
    const p = this.players.get(sid);
    if (!p) return 0;
    let n = 0;
    for (const t of this.data.tools) if ((name === "*" || t.name === name) && this.giveTool(p, t.id, true)) n++;
    return n;
  }

  /** zabiera narzędzie po nazwie ("*" = wszystkie) */
  adminTakeTool(sid: string, name: string) {
    const p = this.players.get(sid);
    if (!p) return;
    for (const t of this.data.tools) if (name === "*" || t.name === name) this.removeTool(p, t.id);
  }

  private onSit(sid: string, msg: unknown) {
    const p = this.players.get(sid);
    const id = typeof msg === "string" ? msg : String((msg as { id?: unknown })?.id ?? "");
    const part = this.partsById.get(id);
    if (p && part) this.sitOn(p, part, false);
  }

  /** gracz wstaje (skok, śmierć, wyjście z gry) - pojazd zostaje tam, gdzie dojechał */
  /** skala postaci gracza (Studio: Postacie) */
  private charScale(p: PlayerState) {
    const chars = this.data.characters;
    return (chars.find((c) => c.id === p.character) ?? chars.find((c) => c.id === this.data.playerCharacter))?.scale ?? 1;
  }

  private standUp(p: PlayerState) {
    if (!p.seat) return;
    const part = this.partsById.get(p.seat);
    this.seated.delete(p.seat);
    p.seat = null;
    p.flight = null;
    const ride = this.rides.get(p.sid);
    this.rides.delete(p.sid);
    if (part && ride) {
      // siedzenie jest pod stopami kierowcy, a model obraca się razem z nim
      const turn = ((p.ry * 180) / Math.PI - ride.seat.ry) * (Math.PI / 180);
      const cos = Math.cos(turn), sin = Math.sin(turn);
      const nx = p.x, nz = p.z;
      const ny = p.y - part.sy / 2;
      for (const [id, o] of ride.parts) {
        const q = this.partsById.get(id);
        if (!q) continue;
        const dx = o.x - ride.seat.x, dz = o.z - ride.seat.z;
        q.x = Math.min(LIMIT, Math.max(-LIMIT, nx + dx * cos + dz * sin));
        q.z = Math.min(LIMIT, Math.max(-LIMIT, nz - dx * sin + dz * cos));
        q.y = Math.min(LIMIT, Math.max(-500, ny + (o.y - ride.seat.y)));
        q.ry = (((o.ry + (turn * 180) / Math.PI) % 360) + 360) % 360;
        this.collisions.set(q);
        this.dirtyParts.set(q.id, { ...this.dirtyParts.get(q.id), x: q.x, y: q.y, z: q.z, ry: q.ry });
      }
    }
    this.t.broadcast("seat", { sid: p.sid, id: null });
    if (part) this.lua?.fire("unsit", p.sid, part.name);
  }

  private markDead(p: PlayerState, killer: PlayerState | null) {
    this.standUp(p);
    p.dead = true;
    p.anim = "dead";
    if (p.hp !== 0) {
      p.hp = 0;
      this.broadcastHp(p);
    }
    if (killer && killer !== p) this.chat({ from: "", text: `⚔️ ${killer.username} pokonał ${p.username}`, system: true });
    this.lua?.died(p.sid, killer?.sid ?? "");
  }

  private onRespawned(sid: string) {
    const p = this.players.get(sid);
    if (!p) return;
    // gracz pojawia się na spawnie - to nie teleport-oszustwo
    this.moveGrace(p, 3000);
    p.dead = false;
    p.hp = p.maxHp;
    p.protectedUntil = Date.now() + SPAWN_PROTECTION_MS;
    // po śmierci ekwipunek wraca do startowego (jak w Robloxie)
    this.resetInventory(p);
    this.setEquipped(p, null);
    this.sendInventory(p);
    this.broadcastHp(p);
    this.lua?.playerRespawned(sid);
  }

  private onUse(sid: string, m: unknown) {
    const p = this.players.get(sid);
    // moderator w wielkiej walce ma tylko Ban Hammer (bez zwykłej broni z gry - nikogo nie zrani)
    if (!p || p.dead || p.freeMove || !m || typeof m !== "object") return;
    const v = m as Record<string, unknown>;
    const tool = typeof v.id === "string" ? this.toolsById.get(v.id) : undefined;
    if (!tool || !p.tools.includes(tool.id)) return;
    // przedmiot zużywalny: o tym, ile zostało, decyduje tylko serwer
    if (tool.uses && (p.uses.get(tool.id) ?? 0) <= 0) return;
    const now = Date.now();
    // mały zapas na opóźnienia sieci
    if (now - (p.lastUse.get(tool.id) ?? 0) < tool.cooldown * 1000 * 0.85) return;
    p.lastUse.set(tool.id, now);
    if (p.tool !== tool.id) this.setEquipped(p, tool.id);
    const ry = finite(v.ry, -10, 10);
    if (ry !== undefined) p.ry = ry;

    const action: ActionAnim | null = toolAction(tool);
    let to: number[] | undefined;
    let from: number[] | undefined;
    if (tool.type === "melee") {
      this.meleeHit(p, tool);
    } else if (tool.type === "ranged") {
      const res = this.shoot(p, tool, v);
      from = res.from;
      to = res.to;
    } else if (tool.type === "heal") {
      this.heal(p, tool.heal);
    } else if (tool.type === "boost") {
      this.t.send(sid, "boost", { secs: tool.boost, mult: 1.8 });
      Object.assign(p.mv, { boostUntil: Date.now() + (tool.boost ?? 0) * 1000 + 500, boostMult: 1.8 });
    }
    let left = -1;
    if (tool.uses) {
      left = Math.max(0, (p.uses.get(tool.id) ?? 0) - 1);
      p.uses.set(tool.id, left);
      this.sendUses(p);
      // ostatnie użycie: przedmiot zostaje w ręce do końca ruchu (wypicie do dna, ostatni kęs), potem znika
      if (left === 0) p.consumed.push({ id: tool.id, at: now + toolActionTime(tool, this.data.animations) * 1000 });
    }
    // własny ruch użycia (animacja z edytora): inni grają ją zamiast gotowego ruchu (`type` zostaje dla starszych aplikacji)
    const anim = tool.useAnim && this.data.animations.some((a) => a.id === tool.useAnim) ? tool.useAnim : undefined;
    // bez ruchu i bez strzału nie ma czego pokazywać innym; `left` - inni widzą, ile jedzenia zostało
    if (action || from || anim) this.t.broadcast("act", { sid: p.sid, type: action, tool: tool.id, from, to, ...(anim ? { anim } : {}), ...(tool.uses ? { left } : {}) });
    this.lua?.toolUsed(p.sid, tool.name, left);
  }

  private meleeHit(p: PlayerState, tool: ToolDef) {
    // przód postaci to -z obrócone o ry
    const fx = -Math.sin(p.ry);
    const fz = -Math.cos(p.ry);
    for (const other of this.players.values()) {
      if (other === p || other.dead) continue;
      const dx = other.x - p.x;
      const dz = other.z - p.z;
      const dy = other.y - p.y;
      const dist = Math.hypot(dx, dz);
      if (dist > tool.range + 1 || Math.abs(dy) > 5) continue;
      // cel musi być mniej więcej przed nami (albo tuż obok)
      if (dist > 2.5 && (dx * fx + dz * fz) / dist < 0.35) continue;
      this.damage(other, tool.damage, p);
    }
    for (const npc of this.npcParts()) {
      const dx = npc.x - p.x;
      const dz = npc.z - p.z;
      const dist = Math.hypot(dx, dz);
      if (dist > tool.range + 1.5 || Math.abs(npc.y - npc.sy / 2 - p.y) > 5) continue;
      if (dist > 2.5 && (dx * fx + dz * fz) / dist < 0.35) continue;
      this.damageNpc(npc, tool.damage, p.sid);
    }
  }

  // ---------- NPC ze zdrowiem ----------

  private npcHealth = new Map<string, number>();
  private npcDead = new Map<string, { at: number; back: Pick<Part, "x" | "y" | "z" | "ry" | "transparency" | "collide"> }>();
  private npcHome = new Map<string, Pick<Part, "x" | "y" | "z" | "ry">>();
  private npcList: Part[] | undefined;

  /** żywe NPC, które mają zdrowie */
  private npcParts() {
    this.npcList ??= [...this.partsById.values()].filter((p) => p.kind === "npc" && p.npcHp);
    return this.npcList.filter((p) => !this.npcDead.has(p.id));
  }

  private damageNpc(part: Part, amount: number, by: string) {
    if (!part.npcHp || this.npcDead.has(part.id) || !(amount > 0)) return;
    const hp = (this.npcHealth.get(part.id) ?? part.npcHp) - amount;
    this.npcHealth.set(part.id, Math.max(0, hp));
    this.lua?.fire("npcHit", part.name, by, Math.max(0, hp));
    if (hp > 0) return;
    const home = this.npcHome.get(part.id) ?? { x: part.x, y: part.y, z: part.z, ry: part.ry };
    this.npcDead.set(part.id, {
      at: part.respawn ? Date.now() + part.respawn * 1000 : Infinity,
      back: { ...home, transparency: part.transparency, collide: part.collide },
    });
    this.updateParts([part], () => ({ transparency: 1, collide: false }));
    this.lua?.fire("npcDied", part.name, by);
  }

  private stepNpcs() {
    for (const [id, dead] of this.npcDead) {
      if (Date.now() < dead.at) continue;
      this.npcDead.delete(id);
      this.npcHealth.delete(id);
      const part = this.partsById.get(id);
      if (part) this.updateParts([part], () => dead.back);
    }
  }

  /** NPC idzie do punktu z podaną prędkością (twarzą w stronę ruchu); wołane co chwilę ze skryptu */
  private npcWalk(name: string, x: number, y: number, z: number, speed: number) {
    for (const part of this.partsById.values()) {
      if (part.name !== name || part.kind !== "npc" || this.npcDead.has(part.id)) continue;
      if (!this.npcHome.has(part.id)) this.npcHome.set(part.id, { x: part.x, y: part.y, z: part.z, ry: part.ry });
      const dx = x - part.x, dy = y - part.y, dz = z - part.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < 0.05) continue;
      const seconds = dist / Math.max(0.1, speed);
      // przód postaci to -z
      const ry = (Math.atan2(-dx, -dz) * 180) / Math.PI;
      this.updateParts([part], () => ({ x, y, z, ry, tw: seconds }));
    }
  }

  /** krok NPC w stronę (x, z): po ziemi i schodkach, zatrzymuje się na ścianach; seconds = jak długo ma trwać */
  private npcStep(name: string, x: number, z: number, speed: number, seconds: number) {
    for (const part of this.partsById.values()) {
      if (part.name !== name || part.kind !== "npc" || this.npcDead.has(part.id)) continue;
      const dx = x - part.x, dz = z - part.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.5) continue;
      const ux = dx / dist, uz = dz / dist;
      const feet = part.y - part.sy / 2;
      let step = Math.min(dist, Math.max(0, speed) * seconds);
      const wall = raycastParts(this.collisions, part.x, feet + 2.4, part.z, ux, 0, uz, step + 1);
      if (wall) step = Math.min(step, Math.max(0, wall.dist - 1));
      const nx = part.x + ux * step, nz = part.z + uz * step;
      // NPC nie wchodzą w siebie: stoimy, gdy krok zbliżyłby nas do innego, który już tam jest
      const crowded = [...this.partsById.values()].some((q) => {
        if (q === part || q.kind !== "npc" || this.npcDead.has(q.id) || Math.abs(q.y - part.y) > 4) return false;
        const after = Math.hypot(q.x - nx, q.z - nz);
        return after < 2.5 && after < Math.hypot(q.x - part.x, q.z - part.z);
      });
      if (crowded) continue;
      const ground = raycastParts(this.collisions, nx, feet + 2.5, nz, 0, -1, 0, 40);
      const ny = (ground ? feet + 2.5 - ground.dist : feet) + part.sy / 2;
      if (!this.npcHome.has(part.id)) this.npcHome.set(part.id, { x: part.x, y: part.y, z: part.z, ry: part.ry });
      this.updateParts([part], () => ({ x: nx, y: ny, z: nz, ry: (Math.atan2(-ux, -uz) * 180) / Math.PI, tw: seconds }));
    }
  }

  npcHp(name: string) {
    for (const part of this.partsById.values())
      if (part.name === name && part.kind === "npc") return this.npcDead.has(part.id) ? 0 : (this.npcHealth.get(part.id) ?? part.npcHp ?? 0);
    return 0;
  }

  private shoot(p: PlayerState, tool: ToolDef, v: Record<string, unknown>) {
    const head = { x: p.x, y: p.y + 4, z: p.z };
    let ox = finite(v.ox, -LIMIT, LIMIT) ?? head.x;
    let oy = finite(v.oy, -1000, LIMIT) ?? head.y;
    let oz = finite(v.oz, -LIMIT, LIMIT) ?? head.z;
    // start strzału musi być przy graczu
    if (Math.hypot(ox - head.x, oy - head.y, oz - head.z) > 8) [ox, oy, oz] = [head.x, head.y, head.z];
    let dx = finite(v.dx, -1, 1) ?? -Math.sin(p.ry);
    let dy = finite(v.dy, -1, 1) ?? 0;
    let dz = finite(v.dz, -1, 1) ?? -Math.cos(p.ry);
    const len = Math.hypot(dx, dy, dz) || 1;
    dx /= len;
    dy /= len;
    dz /= len;

    const wall = raycastParts(this.collisions, ox, oy, oz, dx, dy, dz, tool.range);
    let maxDist = wall ? wall.dist : tool.range;
    let target: PlayerState | null = null;
    for (const other of this.players.values()) {
      if (other === p || other.dead) continue;
      const t = rayBox(
        ox, oy, oz, dx, dy, dz,
        other.x - PLAYER_HALF * this.charScale(other), other.y, other.z - PLAYER_HALF * this.charScale(other),
        other.x + PLAYER_HALF * this.charScale(other), other.y + PLAYER_HEIGHT * this.charScale(other), other.z + PLAYER_HALF * this.charScale(other),
      );
      if (t !== null && t < maxDist) {
        maxDist = t;
        target = other;
      }
    }
    // NPC ze zdrowiem też da się trafić
    let npc: Part | null = null;
    for (const part of this.npcParts()) {
      const base = part.y - part.sy / 2;
      const t = rayBox(ox, oy, oz, dx, dy, dz, part.x - 1.6, base, part.z - 1.6, part.x + 1.6, base + PLAYER_HEIGHT + 0.5, part.z + 1.6);
      if (t !== null && t < maxDist) {
        maxDist = t;
        npc = part;
        target = null;
      }
    }
    if (target) this.damage(target, tool.damage, p);
    if (npc) this.damageNpc(npc, tool.damage, p.sid);
    const r = (n: number) => Math.round(n * 100) / 100;
    return { from: [r(ox), r(oy), r(oz)], to: [r(ox + dx * maxDist), r(oy + dy * maxDist), r(oz + dz * maxDist)] };
  }

  // ---------- Pętla gry ----------

  /** leżące postacie (ragdoll i śmierć) - liczy je serwer, klienci tylko rysują */
  private ragdolls = new Map<string, Ragdoll>();

  private stepRagdolls() {
    const poses: [string, number[]][] = [];
    for (const p of this.players.values()) {
      if (p.anim !== "ragdoll" && p.anim !== "dead") {
        this.dropRagdoll(p.sid);
        continue;
      }
      let rag = this.ragdolls.get(p.sid);
      if (!rag) {
        const chars = this.data.characters;
        const char = chars.find((c) => c.id === p.character) ?? chars.find((c) => c.id === this.data.playerCharacter);
        const kick = this.ragKicks.get(p.sid);
        this.ragKicks.delete(p.sid);
        const flung = kick && Date.now() < kick.until ? kick : undefined;
        this.ragdolls.set(p.sid, (rag = new Ragdoll([p.x, p.y, p.z], p.ry, char?.scale ?? 1, this.collisions, flung?.v, flung?.skip)));
      }
      rag.step(0.05);
      poses.push([p.sid, rag.pose()]);
    }
    if (poses.length) this.t.broadcast("rag", poses);
  }

  private dropRagdoll(sid: string) {
    this.ragdolls.get(sid)?.free();
    this.ragdolls.delete(sid);
  }

  tick() {
    this.lua?.tick();
    if (this.treeSim) {
      this.treeSim.flush();
      // ruch z fizyki / tweenPart / starych funkcji wraca do obiektów drzewa (skrypty czytają aktualne Position)
      if (this.dirtyParts.size) this.treeSim.mirror(this.dirtyParts.entries());
    }
    this.stepVideos();
    this.stepConsumed();
    this.gui.flush();
    this.vox?.tick(0.05);
    this.stepRigid();
    this.stepChaos();
    this.stepNpcs();
    this.stepRagdolls();
    this.stepPistons();
    this.stepShredders();
    this.stepRunOver();
    this.stepWrecks();
    if (this.players.size > 0) {
      const snap = [...this.players.values()].map((p) => [
        p.sid,
        Math.round(p.x * 100) / 100,
        Math.round(p.y * 100) / 100,
        Math.round(p.z * 100) / 100,
        Math.round(p.ry * 100) / 100,
        p.anim,
        // samolot: pochylenie i przechył (stopnie), żeby inni widzieli manewry
        ...(p.flight ? [Math.round(p.flight.pitch), Math.round(p.flight.roll)] : []),
      ]);
      this.t.broadcast("s", snap);
    }
    if (this.dirtyParts.size > 0) {
      this.t.broadcast(
        "part",
        [...this.dirtyParts.entries()].map(([id, props]) => ({ id, ...props })),
      );
      this.dirtyParts.clear();
    }
    if (this.scoresDirty) {
      this.scoresDirty = false;
      const hasScores = [...this.players.values()].some((p) => p.score !== 0);
      this.t.broadcast(
        "scores",
        hasScores ? [...this.players.values()].map((p) => ({ name: p.username, score: p.score })) : [],
      );
    }
  }

  // ---------- CHAOS ----------

  get chaosOn() {
    return !!this.chaos;
  }

  /** zmiana klocka przez chaos (jak skrypt: płynne przejście tw, kolizje serwera od razu aktualne) */
  private chaosSet(part: Part, props: PartChange) {
    const { tw, ...rest } = props;
    Object.assign(part, rest);
    this.collisions.set(part);
    if (rest.x !== undefined || rest.y !== undefined || rest.z !== undefined) this.partMovedAt.set(part.id, Date.now());
    const next: PartChange = { ...this.dirtyParts.get(part.id), ...rest };
    if (tw) next.tw = tw;
    else delete next.tw;
    this.dirtyParts.set(part.id, next);
  }

  /** Włącza chaos: fala zniszczenia rusza z miejsca, w którym stoi włączający. Zwraca false, gdy już trwa. */
  startChaos(fromSid: string): boolean {
    if (this.chaos) return false;
    const from = this.players.get(fromSid);
    const cx = from?.x ?? 0;
    const cz = from?.z ?? 0;
    const list: { part: Part; d: number }[] = [];
    let maxD = 0;
    for (const part of this.partsById.values()) {
      if (part.kind === "spawn") continue;
      const big = Math.max(part.sx, part.sz);
      // wielkie klocki (podłoga) wymagają, żeby fala przeszła prawie przez całe
      const d = Math.hypot(part.x - cx, part.z - cz) + (big > 30 ? big * 0.3 : 0);
      list.push({ part, d });
      if (d > maxD) maxD = d;
    }
    list.sort((a, b) => a.d - b.d);
    this.chaos = { cx, cz, t0: Date.now(), radius: 0, list, next: 0, maxD };
    this.t.broadcast("chaos", { on: true, x: cx, z: cz });
    return true;
  }

  /** Wyłącza chaos i przywraca mapę. */
  stopChaos() {
    if (!this.chaos) return;
    this.chaos = null;
    this.chaosSteps = [];
    for (const [id, o] of this.chaosOrig) {
      const part = this.partsById.get(id);
      if (part) this.chaosSet(part, { x: o.x, y: o.y, z: o.z, ry: o.ry, transparency: o.transparency ?? 0, collide: o.collide, tw: 0 });
    }
    this.chaosOrig.clear();
    this.t.broadcast("chaos", { on: false });
  }

  private stepChaos() {
    const now = Date.now();
    // pochłonięci gracze: po glitchu ekranu wylatują z gry
    for (const [sid, at] of this.chaosHits) {
      if (now < at) continue;
      this.chaosHits.delete(sid);
      if (this.players.has(sid)) this.t.kick?.(sid, "Pochłonął Cię chaos 💥");
    }
    const c = this.chaos;
    if (!c) return;
    // kolejne etapy rozbitych klocków: wzlot -> spadanie w otchłań -> niewidoczne
    while (this.chaosSteps.length && this.chaosSteps[0].at <= now) {
      const st = this.chaosSteps.shift()!;
      const part = this.partsById.get(st.id);
      if (!part) continue;
      if (st.step === 2) this.chaosSet(part, { x: round2(part.x + st.dx), y: -150, z: round2(part.z + st.dz), tw: 2.2 });
      else this.chaosSet(part, { transparency: 1 });
    }
    const el = (now - c.t0) / 1000;
    c.radius = 3 + 6 * el + 0.8 * el * el;
    // niszczymy klocki, do których dotarła fala (po kolei od najbliższych; nie więcej niż 60 naraz)
    let budget = 60;
    let pushed = false;
    while (c.next < c.list.length && c.list[c.next].d <= c.radius && budget-- > 0) {
      const { part } = c.list[c.next++];
      if (!this.chaosOrig.has(part.id)) this.chaosOrig.set(part.id, { x: part.x, y: part.y, z: part.z, ry: part.ry, transparency: part.transparency, collide: part.collide });
      const ang = Math.atan2(part.z - c.cz, part.x - c.cx) + (Math.random() - 0.5) * 0.8;
      const big = Math.max(part.sx, part.sz) > 30;
      const out = big ? 0 : 4 + Math.random() * 9;
      const dx = Math.cos(ang) * out;
      const dz = Math.sin(ang) * out;
      const up = big ? -3 : 6 + Math.random() * 14;
      const tw = big ? 1.2 : 0.7 + Math.random() * 0.6;
      this.chaosSet(part, { x: round2(part.x + dx), y: round2(Math.max(-500, part.y + up)), z: round2(part.z + dz), ry: Math.round(((part.ry ?? 0) + (Math.random() - 0.5) * 720) % 3600), collide: false, tw });
      this.chaosSteps.push({ at: now + tw * 1000, id: part.id, step: 2, dx: dx * 0.4, dz: dz * 0.4 });
      this.chaosSteps.push({ at: now + tw * 1000 + 2300, id: part.id, step: 3, dx: 0, dz: 0 });
      pushed = true;
    }
    if (pushed) this.chaosSteps.sort((a, b) => a.at - b.at);
    // gracze (poza administracją gry), do których dotarła fala: glitch ekranu, a potem wyrzucenie
    for (const p of this.players.values()) {
      if (p.admin || p.actor || this.chaosHits.has(p.sid)) continue;
      if (Math.hypot(p.x - c.cx, p.z - c.cz) <= c.radius - 1) {
        this.chaosHits.set(p.sid, now + 3000);
        this.t.send(p.sid, "chaosHit", { ms: 3000 });
        this.chat({ from: "", text: `💥 ${p.username} został pochłonięty przez chaos`, system: true });
      }
    }
  }

  /** fizyka brył: gracze popychają, ruszone klocki idą do klientów jak zmiany skryptów */
  private stepRigid() {
    if (this.rigid.bodies.size === 0) return;
    const now = Date.now();
    const pushers = [...this.players.values()]
      .filter((p) => !p.dead)
      .map((p) => {
        const prev = this.lastPos.get(p.sid);
        this.lastPos.set(p.sid, [p.x, p.y, p.z, now]);
        const dt = prev ? Math.max(0.02, (now - prev[3]) / 1000) : 0;
        return { id: p.sid, x: p.x, y: p.y, z: p.z, vx: prev && dt < 0.5 ? (p.x - prev[0]) / dt : 0, vz: prev && dt < 0.5 ? (p.z - prev[2]) / dt : 0 };
      });
    for (const b of this.rigid.step(0.05, pushers)) {
      this.partMovedAt.set(b.id, now);
      this.dirtyParts.set(b.id, { ...this.dirtyParts.get(b.id), x: round2(b.x), y: round2(b.y), z: round2(b.z), rx: b.rot[0], ry: b.rot[1], rz: b.rot[2], tw: 0.07 });
    }
  }

  private chat(msg: ChatMsg) {
    this.t.broadcast("chat", msg);
  }

  private toolByName(name: string) {
    return this.data.tools.find((t) => t.name === name);
  }

  // ---------- Skrypty ----------

  private startScripts() {
    const scripts = this.treeSim ? [] : this.data.scripts.filter((s) => s.enabled && s.source.trim() && s.side !== "client");
    if (scripts.length === 0 && !this.treeSim) return;
    const player = (sid: string) => this.players.get(sid);
    const host: ScriptHost = {
      say: (text) => this.chat({ from: "", text: filterChat(text), system: true }),
      tell: (sid, text) => this.t.send(sid, "chat", { from: "", text: filterChat(text), system: true }),
      log: (text, error = false) => this.log(text, error),
      setPart: (name, props) => this.updatePartsByName(name, () => props),
      movePart: (name, dx, dy, dz) =>
        this.updatePartsByName(name, (part) => ({ x: part.x + dx, y: part.y + dy, z: part.z + dz })),
      getPart: (name) => {
        for (const p of this.partsById.values()) if (p.name === name) return p;
        return null;
      },
      kill: (sid) => {
        const p = player(sid);
        if (p && !p.dead) this.damage(p, p.hp, null, true);
      },
      teleport: (sid, x, y, z) => {
        const p = player(sid);
        const tx = finite(x, -LIMIT, LIMIT);
        const ty = finite(y, -500, LIMIT);
        const tz = finite(z, -LIMIT, LIMIT);
        if (!p || tx === undefined || ty === undefined || tz === undefined) return;
        Object.assign(p, { x: tx, y: ty, z: tz });
        this.moveGrace(p, 1500);
        this.t.send(sid, "tp", { x: tx, y: ty, z: tz });
      },
      playerName: (sid) => player(sid)?.username ?? "",
      players: () => [...this.players.keys()],
      playerPosition: (sid) => {
        const p = player(sid);
        return p ? { x: p.x, y: p.y, z: p.z } : null;
      },
      getScore: (sid) => player(sid)?.score ?? 0,
      setScore: (sid, value) => {
        const p = player(sid);
        if (!p || !Number.isFinite(value)) return;
        p.score = value;
        this.scoresDirty = true;
      },
      setSpeed: (sid, speed) => {
        const p = player(sid);
        const v = finite(speed, 0, 200);
        if (p && v !== undefined) p.mv.walk = v;
        this.t.send(sid, "stats", { speed: v });
      },
      setJump: (sid, jump) => {
        const p = player(sid);
        const v = finite(jump, 0, 300);
        if (p && v !== undefined) p.mv.jump = v;
        this.t.send(sid, "stats", { jump: v });
      },
      giveTool: (sid, name, count) => {
        const p = player(sid);
        const t = this.toolByName(name);
        return !!p && !!t && this.giveTool(p, t.id, false, typeof count === "number" && Number.isFinite(count) ? count : undefined);
      },
      removeTool: (sid, name) => {
        const p = player(sid);
        const t = this.toolByName(name);
        if (p && t) this.removeTool(p, t.id);
      },
      hasTool: (sid, name) => {
        const t = this.toolByName(name);
        return !!t && !!player(sid)?.tools.includes(t.id);
      },
      damage: (sid, n) => {
        const p = player(sid);
        const v = finite(n, 0, 1e6);
        if (p && v) this.damage(p, v, null, true);
      },
      heal: (sid, n) => {
        const p = player(sid);
        const v = finite(n, 0, 1e6);
        if (p && v) this.heal(p, v);
      },
      getHealth: (sid) => player(sid)?.hp ?? 0,
      setHealth: (sid, n) => {
        const p = player(sid);
        const v = finite(n, 0, p?.maxHp ?? 0);
        if (!p || v === undefined || p.dead) return;
        if (v <= 0) return this.damage(p, p.hp, null, true);
        p.hp = v;
        this.broadcastHp(p);
      },
      setCharacter: (sid, name) => {
        const p = player(sid);
        if (!p) return;
        const c = name ? this.data.characters.find((x) => x.name === name) : undefined;
        if (name && !c) return this.log(`setCharacter: nie ma postaci „${name}”`, true);
        p.character = c?.id ?? null;
        this.t.broadcast("char", { sid, character: p.character });
      },
      playAnimation: (sid, name) => {
        const p = player(sid);
        // animacja z gry, a gdy jej nie ma - wbudowana (pakiet anime: "Anime: Dash", "Anime: Seria ciosów"...)
        const a = this.data.animations.find((x) => x.name === name) ?? builtinAnimation(name);
        if (!a) return this.log(`playAnimation: nie ma animacji „${name}”`, true);
        if (p) this.setAnimation(p, a.id);
      },
      stopAnimation: (sid) => {
        const p = player(sid);
        if (p) this.setAnimation(p, null);
      },
      npcWalk: (name, x, y, z, speed) => this.npcWalk(name, x, y, z, speed),
      npcHealth: (name) => this.npcHp(name),
      npcStep: (name, x, z, speed, seconds) => this.npcStep(name, x, z, speed, seconds),
      damageNpc: (name, amount, by) => {
        for (const part of this.npcParts()) if (part.name === name) this.damageNpc(part, amount, by);
      },
      npcAnimation: (partName, name) => {
        const a = name ? this.data.animations.find((x) => x.name === name) : undefined;
        if (name && !a) return this.log(`npcAnimation: nie ma animacji „${name}”`, true);
        this.updatePartsByName(partName, () => ({ animId: a?.id ?? "" }));
      },
      setSky: (c) => {
        if (!COLOR_RE.test(c)) return;
        this.sky = c;
        this.skybox = "";
        this.t.broadcast("sky", c);
      },
    };
    try {
      this.lua = new LuaEngine(host);
    } catch (e) {
      this.log(String(e), true);
      return;
    }
    this.dataStore.register(this.lua);
    installObjects(this.lua, {
      ui: this.gui.ui,
      editor: this.gui.editorHost(),
      moduleSource: (name) => (this.treeSim ? undefined : this.data.scripts.find((s) => s.enabled && s.side !== "client" && s.name === name)?.source),
      parts: partHost({
        parts: this.partsById,
        change: (part, props) => this.updateParts([part], () => props),
        clean: (props) => this.cleanProps(props),
        meshes: this.collisions.meshes,
        addMesh: (id, mesh) => {
          if (Object.keys(this.collisions.meshes).length >= MAX_MESHES) throw new Error(`za dużo siatek (maks. ${MAX_MESHES})`);
          this.collisions.meshes[id] = mesh;
          this.t.broadcast("meshAdd", { id, mesh });
        },
        add: (part) => {
          this.partsById.set(part.id, part);
          this.collisions.set(part);
          if (part.dynamic) this.rigid.add(part);
          this.linkPart(part);
          this.t.broadcast("partAdd", part);
        },
        remove: (part) => {
          this.partsById.delete(part.id);
          this.collisions.remove(part.id);
          this.rigid.remove(part.id);
          this.dirtyParts.delete(part.id);
          this.t.broadcast("partRemove", part.id);
        },
      }),
    });
    this.shop.register(this.lua);
    this.lua.defineFunctions(this.queryFunctions());
    if (this.vox) this.lua.defineFunctions(this.vox.luaFunctions());
    // cel: id gracza albo pusty tekst / nil = wszyscy
    const to = (target: unknown, type: string, msg: unknown) => {
      const sid = typeof target === "string" ? target : "";
      if (sid) {
        if (this.players.has(sid)) this.t.send(sid, type, msg);
      } else this.t.broadcast(type, msg);
    };
    const soundName = (n: unknown) => {
      const name = String(n ?? "");
      if (name && !this.data.sounds?.some((x) => x.name === name)) this.log(`nie ma dźwięku „${name}” (Ustawienia gry → Dźwięki)`, true);
      return name;
    };
    this.lua.defineFunctions(guiLuaFunctions(this.gui, () => [...this.players.keys()], (text) => this.log(text, true)));
    // MouseEnter / MouseLeave w skryptach (elementy z ReportHover)
    this.gui.onHover = (sid, gui, el, kind) => this.lua?.editorClick(gui, el, sid, "\u0002" + kind);
    this.lua.defineFunctions(roomLuaFunctions((sid, type, msg) => this.players.has(sid) && this.t.send(sid, type, msg), this.info.room));
    this.lua.defineFunctions({
      // miejsca gry: teleportToPlace(player, "Arena"), getPlace() = nazwa tego miejsca
      teleportToPlace: (sid, name) => this.teleportToPlace(String(sid ?? ""), String(name ?? "")),
      // przedmioty zużywalne: ile użyć zostało (-1 = bez limitu, 0 = brak przedmiotu) i ustawianie zapasu
      getToolUses: (sid, name) => {
        const p = this.players.get(String(sid ?? ""));
        const t = this.toolByName(String(name ?? ""));
        return p && t ? this.toolUses(p, t) : 0;
      },
      setToolUses: (sid, name, n) => {
        const p = this.players.get(String(sid ?? ""));
        const t = this.toolByName(String(name ?? ""));
        if (!t) return (this.log(`setToolUses: nie ma narzędzia „${String(name ?? "")}”`, true), false);
        if (!t.uses) return (this.log(`setToolUses: „${t.name}” nie jest zużywalne (ustaw w Studio „Ile użyć”)`, true), false);
        return !!p && typeof n === "number" && Number.isFinite(n) && this.setToolUses(p, t, n);
      },
      getPlace: () => this.data.currentPlace?.name ?? "",
      // administracja: czy gracz jest właścicielem / administracją gry, jego numer konta, wyrzucenie z gry
      isOwner: (sid) => !!this.players.get(String(sid ?? ""))?.isOwner,
      isAdmin: (sid) => !!this.players.get(String(sid ?? ""))?.admin,
      getUserId: (sid) => this.players.get(String(sid ?? ""))?.userId ?? 0,
      kick: (sid, reason) => {
        const p = this.players.get(String(sid ?? ""));
        if (p && !p.admin) this.t.kick?.(p.sid, String(reason ?? "").slice(0, 120));
      },
      // przymierzalnia: ubranie z katalogu na graczu (tylko w tej grze, nie zmienia konta). Zwraca true, gdy się udało
      tryOn: (sid, itemId) => {
        const p = this.players.get(String(sid ?? ""));
        const item = findItem(String(itemId ?? ""));
        if (!p || !item || item.type === "emote") return false;
        p.avatar = { ...p.avatar, [item.type]: item.id };
        this.t.broadcast("wear", { sid: p.sid, avatar: p.avatar });
        return true;
      },
      // zdejmij rzecz z miejsca: takeOff(player, "hair" | "hat" | "face" | "shirt" | "pants" | "back" | "neck" | "acc")
      takeOff: (sid, slot) => {
        const p = this.players.get(String(sid ?? ""));
        const k = String(slot ?? "");
        if (!p || !["hair", "hat", "face", "shirt", "pants", "back", "neck", "acc"].includes(k)) return;
        p.avatar = { ...p.avatar, [k]: k === "face" ? "smile" : "none" };
        this.t.broadcast("wear", { sid: p.sid, avatar: p.avatar });
      },
      // kolor części ciała i włosów: setAvatarColor(player, "head" | "torso" | "arms" | "legs" | "hairColor", "#ff8800")
      setAvatarColor: (sid, part, color) => {
        const p = this.players.get(String(sid ?? ""));
        const k = String(part ?? "");
        if (!p || !["head", "torso", "arms", "legs", "hairColor"].includes(k) || !COLOR_RE.test(String(color ?? ""))) return;
        p.avatar = { ...p.avatar, [k]: String(color) };
        this.t.broadcast("wear", { sid: p.sid, avatar: p.avatar });
      },
      // przywraca wygląd z konta
      resetAvatar: (sid) => {
        const p = this.players.get(String(sid ?? ""));
        if (!p) return;
        p.avatar = { ...p.baseAvatar };
        this.t.broadcast("wear", { sid: p.sid, avatar: p.avatar });
      },
      awardBadge: (sid, name) => this.t.badge?.(String(sid ?? ""), String(name ?? "")),
      playSound: (target, name) => to(target, "sound", { name: soundName(name) }),
      // dźwięk 3D w punkcie świata (ściszany z odległością, przesłaniany ścianami, z pogłosem pomieszczenia): playSoundAt("nazwa", x, y, z, głośność)
      playSoundAt: (name, x, y, z, vol) => {
        const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);
        this.t.broadcast("sound3d", { name: soundName(name), x: num(x), y: num(y), z: num(z), v: Math.min(1.5, Math.max(0, num(vol, 1))) });
      },
      setMusic: (name, target) => to(target, "music", { name: name ? soundName(name) : "" }),
      // efekt cząsteczkowy (silnik Apex): effect("fire", x, y, z, ilość) - ogień, dym, iskry, magia, kurz, plusk, błysk
      effect: (kind, x, y, z, n) => {
        const k = String(kind ?? "");
        const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);
        if (!["fire", "smoke", "sparks", "magic", "dust", "splash", "flash", "hit"].includes(k)) return this.log(`nie ma efektu „${k}” (fire, smoke, sparks, magic, dust, splash, flash, hit)`, true);
        this.t.broadcast("fx", { kind: k, x: num(x), y: num(y), z: num(z), n: Math.min(60, Math.max(1, Math.round(num(n, 14)))) });
      },
      speak: (target, text, lang) =>
        to(target, "speak", { text: filterChat(String(text ?? "")).slice(0, 200), lang: typeof lang === "string" ? lang.slice(0, 10) : "pl-PL" }),
      prompt: (target, id, question, sayText, lang) => {
        if (typeof target !== "string" || !this.players.has(target)) return;
        this.t.send(target, "prompt", {
          id: String(id ?? "").slice(0, 40),
          question: filterChat(String(question ?? "")).slice(0, 200),
          ...(sayText ? { speak: String(sayText).slice(0, 200), lang: typeof lang === "string" ? lang.slice(0, 10) : "pl-PL" } : {}),
        });
      },
      closePrompt: (target) => to(target, "prompt", null),
      // napis nad klockiem (np. cena przycisku): setLabel("Przycisk", "Dropper - 50 💰"), "" = bez napisu
      // fizyka brył: setPhysics("Kula", true, 0.6) - klocek spada, odbija się i da się go popychać; pushPart("Kula", vx, vy, vz) - kopnięcie
      // zdarzenia do skryptów graczy: fireClient(player, "nazwa", a, b) - player = nil: wszyscy
      fireClient: (target, name, a, b, c, d, e) => {
        const n = String(name ?? "").slice(0, 40);
        const clean = [a, b, c, d, e].filter((x) => x !== null && x !== undefined).map((x) => cleanLuaValue(x, 200));
        to(target, "sev", { n, a: clean });
      },
      setPhysics: (name, on, bounce) => {
        for (const part of this.partsById.values()) {
          if (part.name !== String(name ?? "")) continue;
          if (on === false) {
            delete part.dynamic;
            this.rigid.remove(part.id);
          } else {
            part.dynamic = true;
            part.bounce = typeof bounce === "number" ? Math.min(1, Math.max(0, bounce)) : (part.bounce ?? 0.3);
            this.rigid.remove(part.id);
            this.rigid.add(part);
          }
        }
      },
      pushPart: (name, vx, vy, vz) => {
        const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(-200, Math.min(200, v)) : 0);
        for (const part of this.partsById.values()) if (part.name === String(name ?? "")) this.rigid.push(part.id, n(vx), n(vy), n(vz));
      },
      // pojazdy: sitIn(player, "Fotel pilota") sadza gracza w pojeździe (wolne siedzenie o tej nazwie), unsit(player) wysadza,
      // resetVehicle("Fotel pilota") odstawia pusty pojazd na miejsce startowe, getFlight(player) = stan lotu samolotu albo nil
      sitIn: (sid, name) => {
        const p = this.players.get(String(sid ?? ""));
        if (!p || p.dead || p.seat) return false;
        for (const part of this.partsById.values())
          if (part.name === String(name ?? "") && part.kind === "seat" && !this.seated.has(part.id) && this.sitOn(p, part, true)) return true;
        return false;
      },
      unsit: (sid) => {
        const p = this.players.get(String(sid ?? ""));
        if (p?.seat) this.standUp(p);
      },
      getSeat: (sid) => {
        const p = this.players.get(String(sid ?? ""));
        return p?.seat ? (this.partsById.get(p.seat)?.name ?? null) : null;
      },
      resetVehicle: (name) => {
        let n = 0;
        // rozbity pojazd (jego części to szczątki) wraca cały na miejsce
        for (const [key, w] of [...this.wrecks]) if (w.originals.some((q) => q.kind === "seat" && q.vehicle && q.name === String(name ?? ""))) (this.repair(key), n++);
        for (const part of this.partsById.values()) if (part.name === String(name ?? "") && part.kind === "seat" && part.vehicle && this.resetVehicle(part)) n++;
        return n > 0;
      },
      getFlight: (sid) => {
        const p = this.players.get(String(sid ?? ""));
        const f = p?.flight;
        if (!p || !f) return null;
        // wysokość nad ziemią (albo wodą) pod samolotem
        const agl = heightAboveGround(this.collisions, p.x, p.y, p.z, 3000);
        return { speed: Math.round(f.speed), throttle: Math.round(f.throttle), pitch: Math.round(f.pitch), roll: Math.round(f.roll), altitude: Math.round(agl ?? p.y), height: Math.round(p.y), onGround: f.ground, stall: f.stall };
      },
      // obrót klocka / NPC wokół osi Y w stopniach (np. potwór patrzy w stronę, w którą idzie)
      setRotation: (name, deg) => this.updatePartsByName(String(name ?? ""), () => ({ ry: deg })),
      setLabel: (name, text) => this.updatePartsByName(String(name ?? ""), () => ({ label: String(text ?? "") })),
      // płynne przesunięcie klocka do x, y, z w podanym czasie (np. cukierek jadący po taśmie)
      tweenPart: (name, x, y, z, secs) =>
        this.updatePartsByName(String(name ?? ""), () => ({ x, y, z, tw: typeof secs === "number" ? secs : 0 })),
      // płynne przesunięcie o tyle (wszystkie klocki o tej nazwie razem - np. cała rakieta)
      tweenMove: (name, dx, dy, dz, secs) => {
        const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
        this.updatePartsByName(String(name ?? ""), (part) => ({ x: part.x + n(dx), y: part.y + n(dy), z: part.z + n(dz), tw: n(secs) }));
      },
      getPlayerLook: (sid) => {
        const p = this.players.get(String(sid ?? ""));
        return p ? [-Math.sin(p.ry), -Math.cos(p.ry)] : null;
      },
      setVisibleFor: (sid, name, visible) => {
        const target = String(sid ?? "");
        if (!this.players.has(target)) return;
        const changes: (Partial<Part> & { id: string })[] = [];
        for (const part of this.partsById.values())
          if (part.name === name) changes.push({ id: part.id, transparency: visible ? part.transparency : 1, collide: visible ? part.collide : false });
        if (changes.length) this.t.send(target, "part", changes);
      },
      // gotowe niebo: setSkybox("night") dla wszystkich albo setSkybox("night", player); "" = zwykły kolor
      setSkybox: (name, target) => {
        const id = typeof name === "string" && name && name !== "none" ? findSkybox(name)?.id : "";
        if (id === undefined) return this.log(`setSkybox: nie ma nieba „${String(name)}” (są: ${SKYBOXES.map((s) => s.id).join(", ")})`, true);
        if (target === undefined || target === null || target === "") this.skybox = id;
        to(target, "skybox", id);
      },
      // pora dnia: setHour(18.5) ustawia godzinę (0-24), setDayCycle(300) = doba trwa 300 s (0 = czas stoi), getHour()
      setHour: (h) => {
        if (typeof h !== "number" || !Number.isFinite(h)) return;
        this.atm.hour = ((h % 24) + 24) % 24;
        this.atmAt = Date.now();
        this.sendAtmosphere();
      },
      setDayCycle: (secs) => {
        const v = typeof secs === "number" && secs > 0 ? Math.min(7200, Math.max(20, secs)) : 0;
        this.atm.hour = this.hourNow();
        this.atmAt = Date.now();
        this.atm.cycle = v;
        this.sendAtmosphere();
      },
      getHour: () => Math.round(this.hourNow() * 100) / 100,
      // pogoda: setWeather("rain") - clear, rain, snow, storm; setWind(0..1)
      setWeather: (w) => {
        if (typeof w !== "string" || !(WEATHERS as readonly string[]).includes(w)) return this.log(`setWeather: pogoda to ${WEATHERS.join(", ")}`, true);
        this.atm.weather = w as WeatherId;
        this.sendAtmosphere();
      },
      getWeather: () => this.atm.weather,
      setWind: (v) => {
        if (typeof v !== "number" || !Number.isFinite(v)) return;
        this.atm.wind = Math.min(1, Math.max(0, v));
        this.sendAtmosphere();
      },
      // latarka mruga (horror): flicker(player, sekundy) albo flicker(nil, sekundy) dla wszystkich
      flicker: (target, secs) => to(target, "flicker", typeof secs === "number" ? Math.min(10, Math.max(0.1, secs)) : 1),
      setSkyFor: (sid, color) => {
        if (typeof color === "string" && COLOR_RE.test(color)) to(sid, "sky", color);
      },
      setLight: (brightness, fog, target) =>
        to(target, "light", {
          ...(typeof brightness === "number" ? { brightness: Math.min(1.5, Math.max(0.02, brightness)) } : {}),
          ...(typeof fog === "number" ? { fog: Math.min(2000, Math.max(0, fog)) } : {}),
        }),
    });
    this.lua.defineFunctions(this.videoFunctions());
    if (this.treeSim) {
      // skrypty z drzewa: API obiektów (workspace, Instance.new, Raycast, ClickDetector, RemoteEvent...) na kopii drzewa
      this.treeRt = installInstanceApi(this.lua, { tree: this.treeSim.tree, side: "server", place: this.treeSim.place });
      this.treeSim.attach(this.treeRt);
      this.treeScripts = runTreeScripts(this.lua, this.treeRt);
      this.treeSim.flush();
    }
    for (const s of scripts) this.lua.runScript(s.name, s.source, s.parent);
  }

  // ---------- klocki z drzewa obiektów (TreeSim) ----------

  private treeAddPart(part: Part) {
    Object.assign(part, this.cleanProps(part as unknown as Record<string, unknown>));
    this.partsById.set(part.id, part);
    this.collisions.set(part);
    if (part.dynamic) this.rigid.add(part);
    this.linkPart(part);
    this.t.broadcast("partAdd", part);
  }

  private treeRemovePart(part: Part) {
    this.partsById.delete(part.id);
    this.collisions.remove(part.id);
    this.rigid.remove(part.id);
    this.rigid.unjoint("link:" + part.id);
    this.dirtyParts.delete(part.id);
    this.t.broadcast("partRemove", part.id);
  }

  /** zmiana klocka z drzewa: pola znane skryptom starego typu przechodzą przez cleanProps (zakresy), reszta (np. link, light, click) wprost */
  private treeChangePart(part: Part, props: Record<string, unknown>) {
    const checked = ["color", "x", "y", "z", "sx", "sy", "sz", "transparency", "ry", "rx", "rz", "collide", "dynamic", "mesh", "exactMesh", "usePartColor", "animId", "material", "label"];
    const direct: Record<string, unknown> = {};
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(props)) {
      if (k === "id" || k === "tw") continue;
      if (v !== null && checked.includes(k)) clean[k] = v;
      else direct[k] = v;
    }
    if (Object.keys(clean).length) this.updateParts([part], () => clean);
    if (!Object.keys(direct).length) return;
    const rec = part as unknown as Record<string, unknown>;
    for (const [k, v] of Object.entries(direct)) {
      if (v === null) delete rec[k];
      else rec[k] = k === "click" ? sanitizeClick(v as Record<string, unknown>) : v;
    }
    this.collisions.set(part);
    if ("link" in direct) {
      this.rigid.unjoint("link:" + part.id);
      this.linkPart(part);
    }
    if ("shape" in direct || "kind" in direct) this.rigid.reshape(part.id);
    const out: Record<string, unknown> = { ...this.dirtyParts.get(part.id) };
    for (const [k, v] of Object.entries(direct)) out[k] = k === "click" && v ? rec.click : v;
    this.dirtyParts.set(part.id, out as PartChange);
  }

  // ---------- filmy na ekranach ----------

  /** biblioteka filmów (null = test offline bez listy: wystarczy poprawne id) */
  private videoLibrary(): VideoInfo[] | null {
    try {
      return this.t.videos ? this.t.videos() : null;
    } catch {
      return [];
    }
  }

  private sendVideo(name: string) {
    this.t.broadcast("video", videoMsg(name, this.screens.get(name) ?? null, Date.now()));
  }

  /** koniec filmu: zatrzymuje go na ostatniej klatce i daje znać skryptom (onVideoEnd) */
  private stepVideos() {
    if (!this.screens.size) return;
    const now = Date.now();
    for (const [name, s] of this.screens)
      if (videoEnded(s, now)) {
        s.pausedAt = s.duration;
        this.sendVideo(name);
        this.lua?.fire("videoEnd", name, s.video);
      }
  }

  private videoFunctions(): Record<string, (...a: LuaValue[]) => LuaValue | void> {
    const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);
    const screen = (n: unknown, fn: string) => {
      const name = String(n ?? "");
      if (![...this.partsById.values()].some((p) => p.name === name)) {
        this.log(`${fn}: nie ma klocka-ekranu „${name}”`, true);
        return null;
      }
      return name;
    };
    return {
      // lista filmów z biblioteki serwera: { {id=, title=, duration=, show=, showTitle=}, ... }
      // (show/showTitle - id i tytuł serialu, do którego należy odcinek; pojedynczy film ma je puste)
      getVideos: () => (this.videoLibrary() ?? []).map((v) => ({ id: v.id, title: v.title, duration: v.duration, ...(v.show ? { show: v.show, showTitle: v.showTitle ?? v.show } : {}) })),
      // playVideo("Ekran", "film4", od_sekundy, petla) - wszyscy gracze widzą ten sam moment
      playVideo: (n, id, from, loop) => {
        const name = screen(n, "playVideo");
        if (!name) return false;
        const lib = this.videoLibrary();
        const info = lib?.find((v) => v.id === id);
        if (!isVideoId(id) || (lib && !info)) {
          this.log(`playVideo: nie ma filmu „${String(id)}” w bibliotece serwera (panel admina → Aplikacje → Filmy)`, true);
          return false;
        }
        const duration = info?.duration ?? 0;
        const start = Math.max(0, Math.min(duration || Infinity, num(from)));
        this.screens.set(name, { video: id, startAt: Date.now() - start * 1000, pausedAt: null, duration, loop: loop === true });
        this.sendVideo(name);
        return true;
      },
      pauseVideo: (n) => {
        const s = this.screens.get(String(n ?? ""));
        if (!s || s.pausedAt !== null) return;
        s.pausedAt = videoPosition(s, Date.now());
        this.sendVideo(String(n));
      },
      resumeVideo: (n) => {
        const s = this.screens.get(String(n ?? ""));
        if (!s || s.pausedAt === null) return;
        // po końcu filmu "wznów" = od początku
        const at = s.duration > 0 && s.pausedAt >= s.duration - 0.05 ? 0 : s.pausedAt;
        s.startAt = Date.now() - at * 1000;
        s.pausedAt = null;
        this.sendVideo(String(n));
      },
      seekVideo: (n, secs) => {
        const s = this.screens.get(String(n ?? ""));
        if (!s) return;
        const at = Math.max(0, Math.min(s.duration || Infinity, num(secs)));
        if (s.pausedAt !== null) s.pausedAt = at;
        else s.startAt = Date.now() - at * 1000;
        this.sendVideo(String(n));
      },
      stopVideo: (n) => {
        const name = String(n ?? "");
        if (!this.screens.delete(name)) return;
        this.sendVideo(name);
      },
      // stan ekranu: { id=, time=, paused=, duration= } albo nil, gdy nic nie gra
      getVideo: (n) => {
        const s = this.screens.get(String(n ?? ""));
        if (!s) return null;
        const now = Date.now();
        return { id: s.video, time: Math.round(videoPosition(s, now) * 10) / 10, paused: s.pausedAt !== null || videoEnded(s, now), duration: s.duration };
      },
    };
  }

  /** aktualna godzina (0-24) */
  private hourNow() {
    const a = this.atm;
    if (!a.cycle) return a.hour;
    return (((a.hour + ((Date.now() - this.atmAt) / 1000 / a.cycle) * 24) % 24) + 24) % 24;
  }
  private atmosphereNow(): Atmosphere {
    const { has: _h, ...a } = this.atm;
    return { ...a, hour: this.hourNow() };
  }
  private sendAtmosphere() {
    this.atm.has = true;
    this.t.broadcast("atmosphere", this.atmosphereNow());
  }

  private log(text: string, error: boolean) {
    const entry: { text: string; error: boolean; script?: string; line?: number } = { text: text.slice(0, 500), error };
    // błąd skryptu z drzewa: wskazuje obiekt skryptu i linię (Studio otwiera skrypt po kliknięciu w Wyjściu)
    if (error && this.treeRt) {
      const e = parseLuaError(text);
      const script = e && this.treeRt.chunks.get(e.chunk);
      if (e && script) {
        entry.script = script;
        entry.line = e.line;
      }
    }
    this.logs.push(entry);
    if (this.logs.length > 50) this.logs.shift();
    for (const p of this.players.values()) if (p.isOwner) this.t.send(p.sid, "log", entry);
  }

  /** Zmienia wszystkie klocki o danej nazwie (skrypty odwołują się do klocków po nazwie). */
  private updatePartsByName(name: string, change: (part: Part) => Record<string, unknown>) {
    this.updateParts([...this.partsById.values()].filter((p) => p.name === name), change);
  }

  /** workspace:Raycast i PathfindingService */
  private queryFunctions() {
    const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(-LIMIT, Math.min(LIMIT, v)) : 0);
    return {
      __raycast: (ox: LuaValue, oy: LuaValue, oz: LuaValue, dx: LuaValue, dy: LuaValue, dz: LuaValue, skip: LuaValue, only: LuaValue) => {
        // klocki, które skrypt dopiero stworzył albo przesunął, mają być w świecie zanim promień poleci
        this.treeSim?.flush();
        const len = Math.hypot(n(dx), n(dy), n(dz));
        if (len < 1e-6) return null;
        const [x, y, z, ux, uy, uz] = [n(ox), n(oy), n(oz), n(dx) / len, n(dy) / len, n(dz) / len];
        const max = Math.min(len, 2000);
        // lista z RaycastParams: id klocków / gracze; "only" = trafiaj tylko w nie
        const list = new Set(Array.isArray(skip) ? skip.map(String) : []);
        const ignored = (id: string) => list.has(id) !== (only === true);
        const hit = raycastParts(this.collisions, x, y, z, ux, uy, uz, max, (p) => ignored(p.id));
        let best = hit ? { id: hit.part.id, dist: hit.dist, player: false } : null;
        for (const [sid, p] of this.players) {
          if (ignored(sid)) continue;
          const t = rayBox(x, y, z, ux, uy, uz, p.x - 1, p.y, p.z - 1, p.x + 1, p.y + 5.2, p.z + 1);
          // t = 0: promień wychodzi ze środka tej postaci
          if (t !== null && t > 0 && t <= max && (!best || t < best.dist)) best = { id: sid, dist: t, player: true };
        }
        if (!best) return null;
        const at = [x + ux * best.dist, y + uy * best.dist, z + uz * best.dist];
        const box = best.player ? undefined : this.collisions.get(best.id);
        const normal = box ? surfaceNormal(box, at[0], at[1], at[2]) : [-ux, -uy, -uz];
        return [best.id, best.player, best.dist, at[0], at[1], at[2], normal[0], normal[1], normal[2]];
      },
      // spawy, zawiasy, przeguby, liny i sprężyny
      __joint: (key: LuaValue, type: LuaValue, a: LuaValue, b: LuaValue, o: LuaValue) => {
        const v = (Array.isArray(o) ? o : []) as unknown[];
        const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? n(x) : undefined);
        const vec = (x: unknown): [number, number, number] | undefined => (Array.isArray(x) ? [n(x[0]), n(x[1]), n(x[2])] : undefined);
        if (!["weld", "hinge", "ball", "rope", "spring"].includes(String(type))) return false;
        this.rigid.joint(String(key), {
          type: type as JointType, a: String(a), b: String(b), pa: vec(v[0]), pb: vec(v[1]), axis: vec(v[2]),
          length: num(v[3]), stiffness: num(v[4]), damping: num(v[5]), speed: num(v[6]),
        });
        return true;
      },
      __unjoint: (key: LuaValue) => this.rigid.unjoint(String(key)),
      __motor: (key: LuaValue, speed: LuaValue) => this.rigid.motor(String(key), n(speed)),
      explode: (x: LuaValue, y: LuaValue, z: LuaValue, radius: LuaValue, power: LuaValue) => this.blast(n(x), n(y), n(z), Math.min(40, Math.max(1, n(radius) || 8)), Math.min(150, Math.max(5, typeof power === "number" ? power : 60))),
      __physics: (id: LuaValue, what: LuaValue, x: LuaValue, y: LuaValue, z: LuaValue) => {
        const part = String(id);
        if (what === "velocity") this.rigid.setVelocity(part, n(x), n(y), n(z));
        else if (what === "spin") this.rigid.setSpin(part, n(x), n(y), n(z));
        else if (what === "impulse") this.rigid.impulse(part, n(x), n(y), n(z));
        const b = this.rigid.bodies.get(part);
        if (what === "mass") return this.rigid.mass(part);
        return b ? [b.vx, b.vy, b.vz] : [0, 0, 0];
      },
      __path: (ax: LuaValue, ay: LuaValue, az: LuaValue, bx: LuaValue, by: LuaValue, bz: LuaValue) =>
        findPath(this.collisions, [n(ax), n(ay), n(az)], [n(bx), n(by), n(bz)]),
    };
  }

  private cleanProps(props: Record<string, unknown>): Partial<Part> {
    const clean: Partial<Part> = {};
    if (typeof props.color === "string" && COLOR_RE.test(props.color)) clean.color = props.color;
    for (const k of ["x", "z"] as const) {
      const v = finite(props[k], -LIMIT, LIMIT);
      if (v !== undefined) clean[k] = v;
    }
    const y = finite(props.y, -500, LIMIT);
    if (y !== undefined) clean.y = y;
    for (const k of ["sx", "sy", "sz"] as const) {
      const v = finite(props[k], 0.1, 2048);
      if (v !== undefined) clean[k] = v;
    }
    const t = finite(props.transparency, 0, 1);
    if (t !== undefined) clean.transparency = t;
    const ryv = finite(props.ry, -3600, 3600);
    if (ryv !== undefined) clean.ry = ryv;
    for (const k of ["rx", "rz"] as const) {
      const v = finite(props[k], -3600, 3600);
      if (v !== undefined) clean[k] = v;
    }
    if (typeof props.collide === "boolean") clean.collide = props.collide;
    if (typeof props.dynamic === "boolean") clean.dynamic = props.dynamic;
    if (typeof props.mesh === "string" && this.collisions.meshes[props.mesh]) clean.mesh = props.mesh;
    if (typeof props.exactMesh === "boolean") clean.exactMesh = props.exactMesh;
    if (typeof props.usePartColor === "boolean") clean.usePartColor = props.usePartColor;
    if (typeof props.animId === "string") clean.animId = props.animId;
    // ClickDetector / ProximityPrompt i part.Material ze skryptów
    const click = props.click as { text?: unknown; distance?: unknown } | undefined;
    if (click && typeof click === "object") clean.click = { ...sanitizeClick(click as Record<string, unknown>), text: filterChat(String(click.text ?? "Kliknij").slice(0, 40)), distance: finite(click.distance, 1, 100) ?? 10 };
    if (typeof props.material === "string" && ["plastic", "neon", "metal", "glass"].includes(props.material)) clean.material = props.material as Part["material"];
    if (typeof props.label === "string") clean.label = filterChat(props.label.slice(0, MAX_LABEL));
    return clean;
  }

  private updateParts(parts: Part[], change: (part: Part) => Record<string, unknown>) {
    for (const part of parts) {
      const props = change(part);
      const clean = this.cleanProps(props);
      if (Object.keys(clean).length === 0) continue;
      Object.assign(part, clean);
      if (clean.x !== undefined || clean.y !== undefined || clean.z !== undefined) this.partMovedAt.set(part.id, Date.now());
      this.collisions.set(part);
      if (clean.dynamic === false) this.rigid.remove(part.id);
      else if (clean.dynamic) this.rigid.add(part);
      if (["rx", "ry", "rz", "sx", "sy", "sz", "material", "collide", "mesh"].some((k) => k in clean)) this.rigid.reshape(part.id);
      if (part.dynamic && (clean.x !== undefined || clean.y !== undefined || clean.z !== undefined)) this.rigid.teleport(part.id, part.x, part.y, part.z);
      // tw = płynne przejście (sekundy) - klient przesuwa klocek po drodze, serwer od razu zna pozycję końcową
      const tw = finite(props.tw, 0, 600);
      const next: PartChange = { ...this.dirtyParts.get(part.id), ...clean };
      if (tw) next.tw = tw;
      else if (clean.x !== undefined || clean.y !== undefined || clean.z !== undefined) delete next.tw;
      this.dirtyParts.set(part.id, next);
    }
  }
}
