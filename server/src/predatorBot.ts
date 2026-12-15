// Bot "Predator": konto administratora Predator prowadzone przez serwer jak bardzo ludzki gracz.
// Wchodzi do publicznych gier (najwyżej jedna naraz, z przerwami), krótko i naturalnie pisze po polsku, odpowiada na czacie,
// pomaga młodszym graczom i pilnuje bezpieczeństwa (nie pyta o dane, nie podaje swoich, nie umawia się poza grą).
// Gdy w jakiejś grze jest bot GutoKid albo ??? - dołącza i robi z nim pokazową walkę anime w powietrzu
// (shared/sim/animeDuel.ts) zakończoną Ban Hammerem: trafiony bot znika i opuszcza grę, Predator macha i wychodzi.
// Nikogo prawdziwego nie wyrzuca i niczego w bazie nie zmienia. Domyślnie WYŁĄCZONY - włącza się w panelu admina (Serwer).
// Rozmowy: zestaw gotowych odpowiedzi, a gdy serwer ma AI (Vertex / Gemini) - krótkie odpowiedzi z modelu,
// zawsze przepuszczone przez filtr czatu i sprawdzenie bezpieczeństwa (cleanBotReply).
import { matchMaker } from "colyseus";
import { filterChat } from "../../shared/chatFilter.ts";
import { toPublicUser, users, type UserRow } from "./db.ts";
import { gemini, geminiFastModel, geminiReady, responseText } from "./gemini.ts";
import { FAST, gutoBot, hauntWorldId } from "./gutokid.ts";
import { presence } from "./presence.ts";
import { settings } from "./settings.ts";
import { scaryWorldId, unknownBot } from "./unknownBot.ts";

export const PREDATOR_NAME = "Predator";

// ---------- ustawienia (panel administratora) ----------

export const predatorBotSettings = {
  /** cały bot - domyślnie wyłączony */
  enabled: () => settings.get("predator_bot_on") === "1",
  /** walki z GutoKid / ??? */
  duels: () => settings.get("predator_bot_duel") !== "0",
  /** odpowiedzi z AI (gdy serwer ma AI) */
  ai: () => settings.get("predator_bot_ai") !== "0",
  set(patch: { enabled?: boolean; duels?: boolean; ai?: boolean }) {
    if (patch.enabled !== undefined) settings.set("predator_bot_on", patch.enabled ? "1" : "0");
    if (patch.duels !== undefined) settings.set("predator_bot_duel", patch.duels ? "1" : "0");
    if (patch.ai !== undefined) settings.set("predator_bot_ai", patch.ai ? "1" : "0");
  },
};

/** limity czasowe (ms) */
export const LIMITS = {
  /** po walce: najwcześniej następna walka gdziekolwiek */
  duelGap: FAST ? 0 : 4 * 60_000,
  /** ta sama gra: najwcześniej po tylu minutach */
  worldDuelGap: FAST ? 0 : 12 * 60_000,
  /** przerwa między wizytami w grach */
  visitGap: [FAST ? 0 : 3 * 60_000, FAST ? 0 : 8 * 60_000] as const,
  /** długość wizyty */
  visitLength: [FAST ? 20_000 : 4 * 60_000, FAST ? 30_000 : 9 * 60_000] as const,
  /** odpowiedzi: ten sam pokój / ten sam gracz */
  replyRoom: 6_000,
  replyUser: 15_000,
  /** najwięcej odpowiedzi na jedną wizytę */
  repliesPerVisit: 14,
  /** zagadywanie bez pytania: przerwa i limit na wizytę */
  chatterGap: FAST ? 5_000 : 150_000,
  chatterPerVisit: 2,
  /** AI: najwyżej jedno zapytanie na tyle ms i tyle dziennie */
  aiGap: 5_000,
  aiPerDay: 300,
};

// ---------- rozmowy: bezpieczeństwo i gotowe odpowiedzi ----------

const pick = <T>(a: readonly T[], r = Math.random) => a[Math.floor(r() * a.length)];
const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/ł/g, "l");

/** pytania o prywatne dane albo spotkanie poza grą, skierowane do bota */
const ASKS_PRIVATE = /(ile masz lat|gdzie mieszkasz|skad jestes|jak (sie )?(naprawde )?nazywasz|jak masz na imie|twoje imie|do jakiej szkoly|(podaj|daj|napisz|wyslij)( mi)? (sw[oó]j |swoj |twoj |twoje |swoje )?(numer|adres|maila?|e-?mail|insta|snapa?|discorda?|zdjeci)|masz (insta|snapa?|discorda?|tiktoka?|telefon|fb|facebooka?)|spotkajmy|spotkamy sie|przyjdz do mnie|odwiedz mnie|pogadajmy na (discordzie|snapie|priv))/;
/** gracz sam podaje swoje dane (numer, adres, hasło, mail) */
const SHARES_PRIVATE = /(\b\d{3}[\s-]?\d{3}[\s-]?\d{3}\b|mieszkam (w|na|przy)|moj (numer|adres)|moje haslo|haslo (to|mam)|@(gmail|wp|o2|onet|interia|outlook|yahoo)|ul\. ?[a-z])/;
/** hasło / "darmowe monety" */
const PASSWORD = /(haslo|hasla|hasel|darmowe monety|za darmo monety|daj monety|dasz monety|daj mi monet)/;
const BOT_Q = /(jestes (botem|bot|ai|sztuczn)|to bot|czy (ty )?(jestes )?bot|\bbot\?)/;

/** odpowiedź pilnująca bezpieczeństwa (zawsze bez AI); null = wiadomość jest w porządku */
export function safetyReply(text: string, r = Math.random): string | null {
  const t = norm(text);
  if (SHARES_PRIVATE.test(t)) return pick(["hej, nie pisz tu swoich danych ani hasła 🙂 nikt ich tu nie potrzebuje", "lepiej nie podawaj na czacie numeru ani adresu 🙂 to zostaje między tobą a rodzicami"], r);
  if (ASKS_PRIVATE.test(t)) return pick(["takich rzeczy nie piszę w necie 🙂 i tobie też nie radzę", "sorki, prywatne rzeczy zostają prywatne 🙂 grajmy dalej!", "nie umawiam się poza grą 🙂 ale tu chętnie pogadam"], r);
  if (PASSWORD.test(t)) return pick(["nigdy nikomu nie podawaj hasła, nawet adminowi 😉", "uważaj na takie rzeczy - hasło tylko dla ciebie, a monety są za granie 🙂"], r);
  // wiadomość z gry przechodzi przez filtr przed botem (brzydkie słowa są już zamienione na ###)
  if (/#{3,}/.test(text) || filterChat(text) !== text) return pick(["hej, bądźmy dla siebie mili 🙂", "spokojnie, gramy dla zabawy 😄"], r);
  return null;
}

const TOPICS: [RegExp, readonly string[]][] = [
  [BOT_Q, ["hehe, jestem Predator, admin tej platformy 😄", "jestem Predator - pilnuję, żeby wszystko działało 😎"]],
  [/(monet|kas[ay]|pieniadz|coins?)/, ["monety wpadają za samo granie (co minutę trochę) i za codzienny bonus 🙂", "graj normalnie, monety lecą co minutę + bonus za logowanie 🙂"]],
  [/(znajom|dodac|dodaj mnie|friend)/, ["kliknij gracza w liście 👥 w grze i daj „dodaj do znajomych” 🙂"]],
  [/(jak (zrobic|stworzyc|zbudowac) gre|studio|wlasna gr)/, ["wejdź w Studio, wybierz szablon i buduj z klocków, potem Opublikuj 🙂", "w Studio jest też asystent AI, pomoże ci zrobić grę 😄"]],
  [/(jak (sie )?(skacz|chodz|biega|sterowa|grac)|sterowanie|nie umiem)/, ["WASD albo strzałki, spacja to skok 🙂 na telefonie gałka i przycisk", "spokojnie, na początku każdy się uczy 😄 spacja = skok"]],
  [/(nud[az]|nudno|w co (zagrac|grac))/, ["spróbuj Toru przeszkód albo Kolorowego Parkietu 😄", "Zamek Zagadek jest spoko, polecam 🙂"]],
  [/(dzieki|dziekuje|thx|dzk)/, ["spoko 😄", "nie ma sprawy!", "jasne 🙂"]],
  [/(zbanuj|ban|wyrzuc|zglos|niemil|wyzywa|przezywa)/, ["jak ktoś jest niemiły, kliknij go w liście 👥 i daj „Zgłoś” - sprawdzimy to 🙂"]],
  [/(admin|jestes predator|ty jestes (tym )?predator)/, ["tak, to ja 😄 miłego grania!", "we własnej osobie 😎"]],
  [/^(hej|siema|siemka|czesc|elo|yo|witam|hejka|hello|hi)\b/, ["siema {from}! 👋", "hej hej 😄", "cześć! fajnie, że grasz 🙂"]],
];
const QUESTION = ["hmm, dobre pytanie 😅", "nie jestem pewien, sprawdź w menu gry 🙂", "spróbuj, najwyżej zaczniesz od nowa 😄"];
const SMALL = ["haha 😄", "no", "spoko", "gg 😎", "xd", "dobra 😄"];
/** zagadywanie w trakcie wizyty */
export const CHATTER = ["ale fajna mapa 😄", "ktoś potrzebuje pomocy? pytajcie śmiało 🙂", "gg", "miłego grania wszystkim! 🙂", "ta gra jest serio dobra"];
export const GREETINGS = ["hej 👋", "siema wszystkim 😄", "hejka, co tam?"];
export const GOODBYES = ["dobra, lecę dalej, pa! 👋", "muszę lecieć, miłej gry 🙂"];

/** gotowa odpowiedź (bez AI) */
export function cannedReply(text: string, from: string, r = Math.random): string {
  const safe = safetyReply(text, r);
  if (safe) return safe;
  const t = norm(text).trim();
  for (const [re, list] of TOPICS) if (re.test(t)) return pick(list, r).replace("{from}", from);
  return t.includes("?") ? pick(QUESTION, r) : pick(SMALL, r);
}

/** odpowiedź modelu AI zamieniona na krótką wiadomość czatu; null = nie nadaje się (wtedy idzie gotowa odpowiedź) */
export function cleanBotReply(raw: string): string | null {
  let s = raw.replace(/<think>[\s\S]*?<\/think>/g, "").trim().split(/\n+/)[0]?.trim() ?? "";
  s = s.replace(/^(predator|bot|odpowiedź)\s*:\s*/i, "").replace(/^["„»']+|["”«']+$/g, "").trim();
  if (!s) return null;
  if (s.length > 140) {
    const cut = s.slice(0, 140);
    const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
    s = end > 40 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, "") + "…";
  }
  const t = norm(s);
  if (/(https?:|www\.|\.(com|pl|gg|net|org)\b|discord|snap|insta|tiktok|whats|telegram|messenger|@)/.test(t)) return null;
  if (/\d{4,}/.test(t)) return null;
  if (ASKS_PRIVATE.test(t)) return null;
  if (/(dam ci|dostaniesz|obiecuje)\s.*(monet|nagrod|odban)/.test(t)) return null;
  if (filterChat(s) !== s) return null;
  return s;
}

const SYSTEM = `Jesteś Predator - administrator i twórca platformy gier Predator (klockowa gra jak Roblox, dużo grających to dzieci).
Właśnie grasz w grę „{game}” razem z innymi i piszesz na czacie gry jak zwykły, miły gracz: po polsku, potocznie, KRÓTKO (jedno zdanie, najwyżej 100 znaków), czasem emoji, bez formalnego tonu i bez list.
Pomagasz młodszym graczom: jak się gra, jak zdobyć monety (za granie co minutę i codzienny bonus), jak dodać znajomego (lista graczy 👥), jak zrobić grę (Studio), jak zgłosić kogoś niemiłego (Zgłoś w liście graczy).
Zasady, których ZAWSZE pilnujesz:
- nigdy nie pytasz o imię, wiek, szkołę, miasto, adres, numer telefonu, hasło, maila ani zdjęcia; nie podajesz żadnych swoich danych osobowych;
- nie proponujesz spotkań ani rozmów poza grą (Discord, Snap, telefon, priv), nie wysyłasz linków;
- nie obiecujesz monet, przedmiotów, odbanowania ani nagród;
- bez przekleństw, przemocy, straszenia i tematów dla dorosłych;
- gdy ktoś podaje swoje dane - prosisz, żeby tego nie robił; gdy ktoś jest niemiły - uprzejmie prosisz o kulturę;
- gdy ktoś pyta, czy jesteś botem albo AI - nie zaprzeczasz, tylko wesoło odpowiadasz, że jesteś Predatorem, adminem tej platformy.
Odpowiedz samą treścią jednej wiadomości na czat.`;

let aiLast = 0;
let aiDay = { day: "", n: 0 };

/** odpowiedź z AI (null = brak AI, limit albo odpowiedź się nie nadaje) */
async function aiReply(game: string, history: { from: string; text: string }[], from: string): Promise<string | null> {
  if (!predatorBotSettings.ai() || !geminiReady()) return null;
  const now = Date.now();
  const day = new Date().toISOString().slice(0, 10);
  if (aiDay.day !== day) aiDay = { day, n: 0 };
  if (now - aiLast < LIMITS.aiGap || aiDay.n >= LIMITS.aiPerDay) return null;
  aiLast = now;
  aiDay.n++;
  const chat = history.slice(-8).map((m) => `${m.from}: ${m.text}`).join("\n");
  try {
    const r = await gemini(
      {
        systemInstruction: { parts: [{ text: SYSTEM.replace("{game}", game.slice(0, 60)) }] },
        contents: [{ role: "user", parts: [{ text: `Ostatnie wiadomości na czacie gry:\n${chat}\n\nNapisz krótką odpowiedź do ${from}.` }] }],
        generationConfig: { temperature: 0.8, maxOutputTokens: 120, thinkingConfig: { thinkingBudget: 0 } },
      },
      9_000,
      geminiFastModel(),
    );
    return cleanBotReply(responseText(r));
  } catch (e) {
    console.warn("Bot Predator (AI):", e instanceof Error ? e.message.slice(0, 160) : e);
    return null;
  }
}

// ---------- stan bota ----------

type RoomInfo = { roomId: string; clients: number; metadata?: Record<string, unknown> };
interface Visit {
  mode: "visit" | "duel";
  roomId: string;
  worldId: number;
  worldName: string;
  since: number;
  until: number;
  nextChatter: number;
  chatter: number;
  replies: number;
  lastReply: number;
  byUser: Map<string, number>;
  history: { from: string; text: string }[];
}

let account: UserRow | undefined;
let visit: Visit | null = null;
let nextVisitAt = 0;
let lastDuelAt = 0;
const worldDuelAt = new Map<number, number>();
let pendingDuel: { roomId: string; at: number } | null = null;
/** ostatnie walki (panel admina) */
const duels: { at: number; world: string; victims: string[] }[] = [];

export const predatorBotUserId = () => account?.id ?? 0;
/** konto Predator (bot) - wielka walka używa go tak samo jak pojedynek */
export const predatorAccount = () => account;

/**
 * Wielka walka (bigBattle.ts) potrzebuje konta Predator: kończy zwykłą wizytę (pożegnanie), ale nie przerywa pojedynku.
 * false = Predator jest zajęty (pojedynek albo człowiek zalogowany na konto Predator gra gdzieś indziej)
 */
export async function releasePredator(): Promise<boolean> {
  if (!account || visit?.mode === "duel" || humanPredatorPlaying()) return false;
  pendingDuel = null;
  if (visit) await leaveVisit(pick(GOODBYES));
  return true;
}

/** wielka walka trwa - bot Predator nie zaczyna wtedy wizyt ani pojedynków (ustawia bigBattle.ts) */
export const predatorHold = { on: false };

const call = <T>(roomId: string, method: string, args: unknown[] = []) => matchMaker.remoteRoomCall(roomId, method, args).catch(() => undefined) as Promise<T | undefined>;

/** gra, do której bot może wejść: publiczna, nie pokój graczy, nie ukryte gry botów */
export function eligibleRoom(r: RoomInfo, hidden: number[]): boolean {
  const m = r.metadata ?? {};
  return r.clients >= 1 && !m.private && !m.lobby && !hidden.includes(Number(m.worldId));
}

export interface DuelInfo { victims: { userId: number; username: string }[]; humans: number; duel: boolean; worldId: number; name: string }

/** czy wolno zacząć walkę w tej grze (limity czasowe) */
export function duelAllowed(info: DuelInfo, now: number, last: { global: number; world: number }): boolean {
  if (!info.victims.length || info.duel || info.humans < 1) return false;
  return now - last.global >= LIMITS.duelGap && now - last.world >= LIMITS.worldDuelGap;
}

/** człowiek zalogowany na konto Predator gra właśnie gdzieś indziej - bot wtedy nie gra */
function humanPredatorPlaying() {
  const p = account ? presence.get(account.id).playing : null;
  return !!p && p.roomId !== visit?.roomId;
}

function setPlaying(v: Visit | null) {
  if (!account) return;
  presence.setPlaying(account.id, v ? { worldId: v.worldId, worldName: v.worldName, roomId: v.roomId } : null);
}

const rand = (a: readonly [number, number]) => a[0] + Math.random() * (a[1] - a[0]);

async function leaveVisit(say?: string) {
  const v = visit;
  if (!v || !account) return;
  visit = null;
  if (v.mode === "duel") await call(v.roomId, "stopDuel");
  else {
    if (say) {
      await call(v.roomId, "botSay", [account.id, say]);
      await new Promise((r) => setTimeout(r, FAST ? 50 : 1500));
    }
    await call(v.roomId, "removeBot", [account.id]);
  }
  setPlaying(null);
  nextVisitAt = Date.now() + rand(LIMITS.visitGap);
}

function newVisit(mode: Visit["mode"], room: RoomInfo, now: number): Visit {
  return {
    mode,
    roomId: room.roomId,
    worldId: Number(room.metadata?.worldId) || 0,
    worldName: String(room.metadata?.name ?? ""),
    since: now,
    until: now + rand(LIMITS.visitLength),
    nextChatter: now + LIMITS.chatterGap,
    chatter: 0,
    replies: 0,
    lastReply: 0,
    byUser: new Map(),
    history: [],
  };
}

const hidden = () => [hauntWorldId(), scaryWorldId()].filter(Boolean);

/** zaczyna walkę w pokoju (bez sprawdzania limitów - te są wcześniej) */
async function beginDuel(room: RoomInfo, info: DuelInfo): Promise<boolean> {
  if (!account) return false;
  if (visit && visit.roomId !== room.roomId) await leaveVisit(pick(GOODBYES));
  const ok = await call<boolean>(room.roomId, "startDuel", [{ userId: account.id, username: account.username, avatar: toPublicUser(account).avatar }]);
  if (!ok) return false;
  const now = Date.now();
  visit = newVisit("duel", room, now);
  setPlaying(visit);
  lastDuelAt = now;
  worldDuelAt.set(visit.worldId, now);
  duels.unshift({ at: now, world: info.name, victims: info.victims.map((v) => v.username) });
  duels.length = Math.min(duels.length, 10);
  return true;
}

async function tick() {
  if (!account) return;
  const now = Date.now();
  if (!predatorBotSettings.enabled() || humanPredatorPlaying()) {
    pendingDuel = null;
    if (visit) await leaveVisit();
    return;
  }
  // trwa wielka walka (konto Predator jest w niej) - zwykły bot czeka
  if (predatorHold.on) return;
  // trwa walka: czekamy na koniec
  if (visit?.mode === "duel") {
    if (!(await call<boolean>(visit.roomId, "duelRunning"))) {
      visit = null;
      setPlaying(null);
      nextVisitAt = now + rand(LIMITS.visitGap);
    }
    return;
  }
  const rooms = ((await matchMaker.query({ name: "world" })) as RoomInfo[]).filter((r) => eligibleRoom(r, hidden()));
  // walka: bot widzi GutoKid albo ??? w jakiejś grze
  if (predatorBotSettings.duels()) {
    if (pendingDuel && now >= pendingDuel.at) {
      const room = rooms.find((r) => r.roomId === pendingDuel!.roomId);
      pendingDuel = null;
      const info = room ? await call<DuelInfo>(room.roomId, "duelInfo") : undefined;
      if (room && info && duelAllowed(info, now, { global: lastDuelAt, world: worldDuelAt.get(info.worldId) ?? 0 }) && (await beginDuel(room, info))) return;
    }
    if (!pendingDuel && now - lastDuelAt >= LIMITS.duelGap)
      for (const room of rooms) {
        const info = await call<DuelInfo>(room.roomId, "duelInfo");
        if (!info || !duelAllowed(info, now, { global: lastDuelAt, world: worldDuelAt.get(info.worldId) ?? 0 })) continue;
        // chwila "zauważenia" - jak człowiek, który zobaczył znajomego w grze
        pendingDuel = { roomId: room.roomId, at: now + (FAST ? 0 : 5_000 + Math.random() * 15_000) };
        break;
      }
  }
  if (visit) {
    const room = rooms.find((r) => r.roomId === visit!.roomId);
    if (!room || now > visit.until || !(await call<boolean>(visit.roomId, "hasBot", [account.id]))) return void (await leaveVisit(room ? pick(GOODBYES) : undefined));
    if (now > visit.nextChatter && visit.chatter < LIMITS.chatterPerVisit && Math.random() < (FAST ? 1 : 0.4)) {
      visit.chatter++;
      visit.nextChatter = now + LIMITS.chatterGap * (1 + Math.random());
      await call(visit.roomId, "botSay", [account.id, pick(CHATTER)]);
    }
    return;
  }
  if (pendingDuel || now < nextVisitAt || (!FAST && Math.random() > 0.3)) return;
  // zwykła wizyta: losowa publiczna gra z ludźmi (bez innego bota - addBot sam to sprawdza)
  for (const room of [...rooms].sort(() => Math.random() - 0.5)) {
    const ok = await call<boolean>(room.roomId, "addBot", [{ userId: account.id, username: account.username, avatar: toPublicUser(account).avatar }]);
    if (!ok) continue;
    visit = newVisit("visit", room, now);
    setPlaying(visit);
    const v = visit;
    setTimeout(() => void (visit === v && call(v.roomId, "botSay", [account!.id, pick(GREETINGS)])), FAST ? 100 : 3_000 + Math.random() * 4_000).unref();
    return;
  }
  nextVisitAt = now + 60_000;
}

/** pokój gry: ktoś napisał na czacie, a bot Predator jest w tej grze */
export function predatorHeard(roomId: string, from: string, text: string, humans: number) {
  const v = visit;
  if (!v || v.roomId !== roomId || v.mode !== "visit" || !account || from === account.username || !text.trim()) return;
  v.history.push({ from, text: text.slice(0, 200) });
  if (v.history.length > 20) v.history.shift();
  const now = Date.now();
  const t = norm(text);
  const safety = safetyReply(text);
  const addressed = /(predator|\bpred\b|admin)/.test(t) || (now - v.since < 90_000 && /^(hej|siema|czesc|elo|witam|hejka)/.test(t.trim())) || (humans <= 2 && /\?/.test(t));
  if (!safety && !addressed) return;
  if (v.replies >= LIMITS.repliesPerVisit || now - v.lastReply < LIMITS.replyRoom || now - (v.byUser.get(from) ?? 0) < LIMITS.replyUser) return;
  v.replies++;
  v.lastReply = now;
  v.byUser.set(from, now);
  void (async () => {
    const reply = safety ?? (await aiReply(v.worldName, v.history, from)) ?? cannedReply(text, from);
    // "pisze na klawiaturze": chwila zależna od długości odpowiedzi
    const delay = FAST ? 50 : 1_200 + Math.random() * 1_800 + reply.length * 45;
    setTimeout(() => {
      if (visit !== v || !account) return;
      v.history.push({ from: account.username, text: reply });
      void call(v.roomId, "botSay", [account.id, reply]);
    }, delay).unref();
  })();
}

// ---------- panel admina ----------

export function predatorBotStatus() {
  return {
    enabled: predatorBotSettings.enabled(),
    duels: predatorBotSettings.duels(),
    ai: predatorBotSettings.ai(),
    aiReady: geminiReady(),
    now: visit ? { mode: visit.mode, world: visit.worldName, since: visit.since } : null,
    lastDuels: duels,
  };
}

/** administrator: pokaż walkę teraz - w grze, gdzie jest GutoKid / ???, albo (gdy podano nick) w grze tego gracza z GutoKid */
export async function forceDuel(username = ""): Promise<{ ok: boolean; message: string }> {
  if (!account) return { ok: false, message: "Konto Predator nie jest gotowe" };
  if (visit?.mode === "duel") return { ok: false, message: "Walka już trwa" };
  if (predatorHold.on) return { ok: false, message: "Trwa wielka walka" };
  if (humanPredatorPlaying()) return { ok: false, message: "Konto Predator jest teraz w grze (zalogowany człowiek)" };
  const rooms = ((await matchMaker.query({ name: "world" })) as RoomInfo[]).filter((r) => eligibleRoom(r, hidden()));
  const name = username.trim();
  if (!name)
    for (const room of rooms) {
      const info = await call<DuelInfo>(room.roomId, "duelInfo");
      if (info?.victims.length && !info.duel && (await beginDuel(room, info))) return { ok: true, message: `Walka w grze „${info.name}” z: ${info.victims.map((v) => v.username).join(", ")}` };
    }
  if (!name) return { ok: false, message: "Teraz nie ma GutoKid ani ??? w żadnej publicznej grze - wpisz nick gracza, a GutoKid dołączy do jego gry" };
  const u = users.byName(name);
  if (!u) return { ok: false, message: "Nie ma takiego gracza" };
  const roomId = presence.get(u.id).playing?.roomId;
  const room = rooms.find((r) => r.roomId === roomId);
  if (!room) return { ok: false, message: `${u.username} nie gra teraz w publicznej grze (prywatne serwery i pokoje są pomijane)` };
  const guto = gutoBot() ?? unknownBot();
  if (!guto) return { ok: false, message: "Bot GutoKid nie jest gotowy" };
  let info = await call<DuelInfo>(room.roomId, "duelInfo");
  if (!info?.victims.length) {
    if (visit?.roomId === room.roomId) await leaveVisit();
    const joined = await call<boolean>(room.roomId, "addBot", [{ userId: guto.id, username: guto.username, avatar: toPublicUser(guto).avatar }]);
    if (!joined) return { ok: false, message: "GutoKid nie mógł dołączyć do tej gry (np. jest tam inny bot albo gra 2D)" };
    await new Promise((r) => setTimeout(r, FAST ? 50 : 2_500));
    info = await call<DuelInfo>(room.roomId, "duelInfo");
  }
  if (!info || !(await beginDuel(room, info))) return { ok: false, message: "Nie udało się zacząć walki w tej grze" };
  return { ok: true, message: `Walka w grze „${info.name}” (gracz ${u.username})` };
}

export function initPredatorBot() {
  account = users.byName(PREDATOR_NAME);
  if (!account) return console.warn("Bot Predator: nie ma konta Predator");
  let busy = false;
  setInterval(() => {
    if (busy) return;
    busy = true;
    account = users.byId(account!.id) ?? account;
    tick()
      .catch((e) => console.warn("Bot Predator:", e instanceof Error ? e.message : e))
      .finally(() => (busy = false));
  }, FAST ? 1_000 : 10_000).unref();
  console.log(`  🦾 Bot ${PREDATOR_NAME} gotowy (${predatorBotSettings.enabled() ? "włączony" : "wyłączony - włącz w panelu admina"})`);
}
