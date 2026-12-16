// Katalog sklepu z awatarem: czapki, twarze, koszulki, spodnie, rzeczy na plecy i na szyję.
// Kupuje się je za monety zarobione w grach.

/** acc = dodatki przy twarzy (okulary, kolczyki, słuchawki douszne) - nosi się je razem z czapką */
export type ItemType = "hair" | "hat" | "face" | "shirt" | "pants" | "back" | "neck" | "acc" | "emote";
/** rzeczy zakładane na awatara (emotki się nie zakłada - kupuje się je do menu emotek) */
export type WearType = Exclude<ItemType, "emote">;
export const WEAR_TYPES: WearType[] = ["hair", "hat", "face", "shirt", "pants", "back", "neck", "acc"];
/** kształt włosów do rysowania miniaturki (kółko głowy); modele 3D mają własne budowniczy w client/src/engine/hair.ts */
export type HairKind = "short" | "buzz" | "spiky" | "tall" | "long" | "bob" | "bun" | "twin" | "afro" | "mohawk" | "tail" | "curly" | "bangs";
export type Rarity = "common" | "rare" | "epic" | "legendary";

/** wzór materiału (tło całego ubrania; część wzorów ma też własny nadruk z przodu) */
export const CLOTH_PATTERNS = [
  "plain", "stripes", "hoodie", "jersey", "heart", "star", "dino", "rainbow", "tuxedo", "galaxy",
  "flannel", "hero", "predator", "camo", "unicorn", "pizza", "robot", "gold", "sport", "dots", "overalls", "cat",
  // materiały dodane z nadrukami
  "zigzag", "checker", "tiedye", "ombre", "floral", "waves", "argyle", "pixel", "spots", "clouds",
  // style dla nastolatków: dżins, szkocka krata, płomienie, podarte dżinsy, skóra, bojówki
  "denim", "tartan", "flames", "ripped", "leather", "cargo",
] as const;
export type ClothPattern = (typeof CLOTH_PATTERNS)[number];
/** nadruk z przodu (i z tyłu) koszulki, rysowany na dowolnym wzorze materiału */
export const CLOTH_PRINTS = [
  "rocket", "planet", "sunset", "paw", "note", "ghost", "fox", "panda", "bee", "daisy",
  "icecream", "bolt", "mountains", "whale", "gamepad", "rainbowcloud", "watermelon", "smile",
  "skate", "guitar", "cassette", "stitchheart", "spray", "basketball", "moon",
] as const;
export type ClothPrint = (typeof CLOTH_PRINTS)[number];

/** Wzór ubrania - rysowany na płótnie (model 3D i miniaturki) */
export interface ClothSpec {
  /** kolor główny */
  color: string;
  /** kolor dodatków (paski, nadruk) */
  accent: string;
  accent2?: string;
  pattern: ClothPattern;
  /** krótkie rękawy / nogawki (reszta = kolor skóry) */
  short?: boolean;
  /** obrazek z przodu koszulki (kolory: accent i accent2 albo własne nadruku) */
  print?: ClothPrint;
  /** lamówka: kołnierzyk i dół koszulki, mankiety rękawów; w spodniach pas i ściągacze nogawek */
  trim?: string;
  /** rękawy w innym, jednolitym kolorze (koszulka bejsbolowa) */
  sleeveColor?: string;
  /** rozpięta kurtka / koszula narzucona na koszulkę w tym kolorze (nadruk jest wtedy na koszulce pod spodem) */
  under?: string;
  /** zamek błyskawiczny przez środek (kolor zamka) - kurtki, bluzy rozpinane */
  zip?: string;
  /** spodnie: spódniczka (materiał u góry nóg, niżej rajstopy albo nogi) */
  skirt?: boolean;
  /** spodnie: kolor rajstop pod spódniczką */
  tights?: string;
  /** ubranie gracza: numer szablonu 585x559 na serwerze (wtedy reszta pól to tylko kolory zastępcze) */
  template?: number;
}

export interface CatalogItem {
  id: string;
  name: string;
  type: ItemType;
  price: number;
  /** ikonka w sklepie */
  icon: string;
  rarity?: Rarity;
  /** nie do kupienia (np. przedmioty konta Predator albo nagrody) */
  offsale?: boolean;
  /** główny kolor (do prostych miniaturek) */
  color?: string;
  /** koszulki i spodnie */
  cloth?: ClothSpec;
  /** włosy: stały kolor (tęcza, ogień...) - nie zależy od koloru włosów gracza */
  fixed?: boolean;
  /** włosy: kształt do miniaturek 2D (głowa z profilu z przodu) */
  hairKind?: HairKind;
  /** nowość w sklepie */
  isNew?: boolean;
  /** limitowany: tyle sztuk w ogóle istnieje, potem tylko wymiana między graczami */
  limited?: number;
  /** z serwera: ile sztuk zostało w sklepie (limitowane) */
  stockLeft?: number;
  /** twarz animowana: mruga, rusza ustami przy mówieniu na czacie głosowym i zmienia minę przy emotkach */
  animated?: boolean;
  /** ubranie zrobione przez gracza: nick twórcy */
  creator?: string;
  /** przedmiot gracza: adres miniaturki na serwerze (np. /api/ugc/items/3/thumb.png) */
  thumb?: string;
}

const hat = (id: string, name: string, price: number, icon: string, color: string, extra: Partial<CatalogItem> = {}): CatalogItem => ({ id, name, type: "hat", price, icon, color, ...extra });
const face = (id: string, name: string, price: number, icon: string, extra: Partial<CatalogItem> = {}): CatalogItem => ({ id, name, type: "face", price, icon, ...extra });
const shirt = (id: string, name: string, price: number, icon: string, cloth: ClothSpec, extra: Partial<CatalogItem> = {}): CatalogItem => ({ id, name, type: "shirt", price, icon, cloth, color: cloth.color, ...extra });
const pants = (id: string, name: string, price: number, icon: string, cloth: ClothSpec, extra: Partial<CatalogItem> = {}): CatalogItem => ({ id, name, type: "pants", price, icon, cloth, color: cloth.color, ...extra });
const hair = (id: string, name: string, price: number, icon: string, hairKind: HairKind, extra: Partial<CatalogItem> = {}): CatalogItem => ({ id, name, type: "hair", price, icon, hairKind, color: "#4a2f1b", ...extra });
const back = (id: string, name: string, price: number, icon: string, color: string, extra: Partial<CatalogItem> = {}): CatalogItem => ({ id, name, type: "back", price, icon, color, ...extra });
const neck = (id: string, name: string, price: number, icon: string, color: string, extra: Partial<CatalogItem> = {}): CatalogItem => ({ id, name, type: "neck", price, icon, color, ...extra });
const acc = (id: string, name: string, price: number, icon: string, color: string, extra: Partial<CatalogItem> = {}): CatalogItem => ({ id, name, type: "acc", price, icon, color, ...extra });
const emote = (id: string, name: string, price: number, icon: string, extra: Partial<CatalogItem> = {}): CatalogItem => ({ id, name, type: "emote", price, icon, isNew: true, ...extra });
const N = { isNew: true };
/** twarz animowana */
const A = { isNew: true, animated: true };

export const CATALOG: CatalogItem[] = [
  // ---------- włosy (kolor wybiera gracz; czapka zasłania górę fryzury) ----------
  hair("hair-short", "Krótkie włosy", 0, "💇", "short"),
  hair("hair-buzz", "Jeżyk", 0, "🪒", "buzz"),
  hair("hair-sidepart", "Przedziałek", 0, "💈", "short"),
  hair("hair-messy", "Rozczochrane", 0, "🌪️", "spiky"),
  hair("hair-spiky", "Kolczaste", 15, "⚡", "spiky", N),
  hair("hair-slick", "Zaczesane do tyłu", 20, "😎", "short", N),
  hair("hair-pompadour", "Tapirek", 30, "🎸", "tall", N),
  hair("hair-quiff", "Czub", 25, "🦜", "tall", N),
  hair("hair-mohawk", "Irokez", 35, "🦔", "mohawk", { ...N, rarity: "rare" }),
  hair("hair-tallmohawk", "Wysoki irokez", 55, "🔥", "mohawk", { ...N, rarity: "rare" }),
  hair("hair-fauxhawk", "Półirokez", 30, "🪶", "mohawk", N),
  hair("hair-afro", "Afro", 40, "🌟", "afro", { ...N, rarity: "rare" }),
  hair("hair-bigafro", "Wielkie afro", 70, "🌕", "afro", { ...N, rarity: "epic" }),
  hair("hair-curly", "Loki", 30, "🌀", "curly", N),
  hair("hair-wavy", "Fale", 30, "🌊", "curly", N),
  hair("hair-bob", "Boba", 25, "👩", "bob", N),
  hair("hair-pixie", "Pixie", 25, "🧚", "short", N),
  hair("hair-long", "Długie proste", 35, "👱‍♀️", "long", N),
  hair("hair-longwavy", "Długie falowane", 45, "💁‍♀️", "long", N),
  hair("hair-bangs", "Długie z grzywką", 45, "🎀", "bangs", N),
  hair("hair-emo", "Grzywka na oko", 30, "🖤", "bangs", N),
  hair("hair-wolf", "Wilcze", 40, "🐺", "long", N),
  hair("hair-wolfcut", "Wolf cut", 45, "🐺", "long", N),
  hair("hair-mullet", "Karpik", 35, "🦈", "long", N),
  hair("hair-ponytail", "Kucyk", 25, "🐴", "tail", N),
  hair("hair-highponytail", "Wysoki kucyk", 35, "🏇", "tail", N),
  hair("hair-pigtails", "Dwa kucyki", 35, "🍭", "twin", N),
  hair("hair-braid", "Warkocz", 40, "🧵", "tail", N),
  hair("hair-twinbraids", "Dwa warkocze", 50, "🪢", "twin", N),
  hair("hair-bun", "Kok", 30, "🍩", "bun", N),
  hair("hair-topknot", "Kok samuraja", 45, "🥷", "bun", N),
  hair("hair-doublebuns", "Dwa koczki", 40, "🐭", "bun", N),
  hair("hair-spacebuns", "Kosmiczne koczki", 50, "🛸", "bun", { ...N, rarity: "rare" }),
  hair("hair-dreads", "Dredy", 60, "🎶", "long", { ...N, rarity: "rare" }),
  hair("hair-beehive", "Ul", 50, "🐝", "tall", { ...N, rarity: "rare" }),
  hair("hair-elf", "Elfie długie", 90, "🧝", "long", { ...N, rarity: "epic" }),
  hair("hair-viking", "Wikińskie warkocze", 80, "⚔️", "twin", { ...N, rarity: "epic" }),
  hair("hair-anime", "Anime", 100, "✨", "spiky", { ...N, rarity: "epic" }),
  hair("hair-rainbow", "Tęczowe", 150, "🌈", "tall", { ...N, rarity: "epic", fixed: true, color: "#ff4d6d" }),
  hair("hair-flame", "Płomienie", 200, "🔥", "mohawk", { ...N, rarity: "legendary", fixed: true, color: "#ff6b00" }),
  hair("hair-galaxy", "Galaktyczne", 220, "🌌", "long", { ...N, rarity: "legendary", fixed: true, color: "#6a4cff" }),
  // fryzury nastolatków: emo, grunge, skater, punk, alt
  hair("hair-emostreak", "Emo z różowym pasemkiem", 45, "🩷", "bangs", N),
  hair("hair-scene", "Scene (emo z tapirem)", 55, "🖤", "bangs", { ...N, rarity: "rare" }),
  hair("hair-sidecut", "Wygolony bok", 45, "🪒", "bangs", N),
  hair("hair-grunge", "Grunge do ramion", 40, "🎸", "long", N),
  hair("hair-curtains", "Przedziałek na środku", 35, "💇‍♂️", "short", N),
  hair("hair-crop", "Krótka grzywka (crop)", 25, "✂️", "short", N),
  hair("hair-fluffy", "Puszyste loczki", 40, "☁️", "curly", N),
  hair("hair-skater", "Skaterska grzywka", 40, "🛹", "bangs", N),
  hair("hair-punkspikes", "Punkowe kolce", 60, "🧷", "mohawk", { ...N, rarity: "rare" }),
  hair("hair-halfup", "Półkucyk", 40, "🪮", "long", N),
  hair("hair-bubble", "Kucyk bąbelkowy", 45, "🫧", "tail", N),
  hair("hair-afropuffs", "Afro kucyki", 50, "🍡", "bun", { ...N, rarity: "rare" }),
  hair("hair-boxbraids", "Długie warkoczyki", 70, "🧶", "long", { ...N, rarity: "rare" }),
  hair("hair-ombre", "Długie ombre", 60, "🌅", "long", { ...N, rarity: "rare" }),
  hair("hair-splitdye", "Pół na pół", 60, "🌗", "long", { ...N, rarity: "rare" }),

  // ---------- czapki ----------
  hat("none", "Brak", 0, "🚫", "#999999"),
  hat("cap", "Czapka z daszkiem", 0, "🧢", "#d62828"),
  hat("beanie", "Czapka z pomponem", 0, "🧶", "#2a9d8f", N),
  hat("catears", "Kocie uszy", 40, "🐱", "#2b2b2b", { ...N, rarity: "rare" }),
  hat("bunny", "Uszy króliczka", 40, "🐰", "#ffffff", N),
  hat("bear", "Uszy misia", 35, "🐻", "#8b5a2b", N),
  hat("frog", "Czapka żabka", 45, "🐸", "#5cb85c", N),
  hat("party", "Czapka imprezowa", 25, "🥳", "#ff4fa3"),
  hat("headphones", "Słuchawki", 60, "🎧", "#1f1f1f", N),
  hat("propeller", "Czapka ze śmigłem", 70, "🚁", "#3a86ff", { ...N, rarity: "rare" }),
  hat("chef", "Czapka kucharza", 40, "👨‍🍳", "#ffffff", N),
  hat("cowboy", "Kapelusz kowbojski", 55, "🤠", "#8b5a2b", N),
  hat("sombrero", "Sombrero", 65, "🪅", "#e9c46a", N),
  hat("pirate", "Kapelusz pirata", 80, "🏴‍☠️", "#1b1b1b", { ...N, rarity: "rare" }),
  hat("wizard", "Czapka czarodzieja", 120, "🧙", "#4b2991", { ...N, rarity: "epic" }),
  hat("tophat", "Cylinder", 60, "🎩", "#1b1b1b"),
  hat("santa", "Czapka Mikołaja", 50, "🎅", "#d62828", N),
  hat("graduation", "Biret", 60, "🎓", "#1b1b1b", N),
  hat("flower", "Wianek z kwiatów", 45, "🌸", "#ff9ecf", N),
  hat("tiara", "Diadem", 110, "👸", "#c0c0ff", { ...N, rarity: "rare" }),
  hat("ninja", "Opaska ninja", 50, "🥷", "#c1121f", N),
  hat("antlers", "Poroże renifera", 70, "🦌", "#8b5a2b", N),
  hat("horns", "Rogi", 90, "😈", "#8b0000"),
  hat("viking", "Hełm wikinga", 130, "🪓", "#9aa3ad", { ...N, rarity: "epic" }),
  hat("knight", "Hełm rycerza", 150, "🛡️", "#b8c0c8", { ...N, rarity: "epic" }),
  hat("astronaut", "Hełm astronauty", 200, "🧑‍🚀", "#e8eef5", { ...N, rarity: "epic" }),
  hat("pumpkin", "Dynia", 90, "🎃", "#f28c28", { ...N, rarity: "rare" }),
  hat("unicorn", "Róg jednorożca", 180, "🦄", "#ff9ecf", { ...N, rarity: "epic" }),
  hat("dino", "Kolce dinozaura", 160, "🦖", "#43aa8b", { ...N, rarity: "epic" }),
  hat("halo", "Aureola", 150, "😇", "#fff5a0", { rarity: "rare" }),
  hat("crown", "Korona", 300, "👑", "#ffc300", { rarity: "legendary" }),
  hat("rainbowcap", "Tęczowa czapka", 250, "🌈", "#ff4d6d", { ...N, rarity: "legendary" }),
  hat("predatorcrown", "Korona Predatora", 0, "🔥", "#e63946", { offsale: true, rarity: "legendary" }),

  // ---------- twarze ----------
  face("smile", "Uśmiech", 0, "🙂"),
  face("wink", "Oczko", 0, "😉", N),
  face("grin", "Szeroki uśmiech", 20, "😁"),
  face("tongue", "Język", 20, "😛", N),
  face("blush", "Rumieńce", 25, "😊", N),
  face("wow", "Zdziwiony", 30, "😮"),
  face("angry", "Zły", 30, "😠"),
  face("sad", "Smutny", 20, "😢", N),
  face("sleepy", "Śpioch", 30, "😴", N),
  face("laugh", "XD", 35, "😆", N),
  face("cat", "Kotek", 40, "😺", { ...N, rarity: "rare" }),
  face("hearts", "Zakochany", 50, "😍", { ...N, rarity: "rare" }),
  face("stars", "Gwiazdy w oczach", 60, "🤩", { ...N, rarity: "rare" }),
  face("dizzy", "Zakręcony", 40, "😵‍💫", N),
  face("cool", "Okulary", 50, "😎"),
  face("nerd", "Kujon", 45, "🤓", N),
  face("mustache", "Wąsacz", 55, "🥸", N),
  face("vampire", "Wampir", 70, "🧛", { ...N, rarity: "rare" }),
  face("pirateface", "Opaska pirata", 60, "🏴‍☠️", N),
  face("robot", "Robot", 90, "🤖", { ...N, rarity: "epic" }),
  face("clown", "Klaun", 80, "🤡", { ...N, rarity: "rare" }),

  // ---------- twarze animowane (zakładka „Twarze animowane”) ----------
  face("af-buddy", "Kumpel", 0, "🙂", { ...A }),
  face("af-chatter", "Gaduła", 35, "😃", { ...A }),
  face("af-freckles", "Piegus", 40, "😄", { ...A }),
  face("af-sleepy", "Śpioszek", 40, "😪", { ...A }),
  face("af-grumpy", "Maruda", 45, "😒", { ...A }),
  face("af-sunny", "Promyczek", 50, "😊", { ...A }),
  face("af-cool", "Luzak", 60, "😏", { ...A }),
  face("af-mustache", "Pan Wąsik", 65, "🥸", { ...A }),
  face("af-cat", "Kociak", 80, "😺", { ...A, rarity: "rare" }),
  face("af-kawaii", "Kawaii", 90, "🥺", { ...A, rarity: "rare" }),
  face("af-vampire", "Hrabia", 90, "🧛", { ...A, rarity: "rare" }),
  face("af-alien", "Kosmita", 120, "👽", { ...A, rarity: "epic" }),
  face("af-robot", "Robot LED", 150, "🤖", { ...A, rarity: "epic" }),
  face("af-star", "Gwiazdor", 220, "🤩", { ...A, rarity: "legendary" }),

  // nowe czapki
  hat("hardhat", "Kask budowlany", 35, "👷", "#ffc300", N),
  hat("police", "Czapka policyjna", 45, "👮", "#1d3557", N),
  hat("sailor", "Czapka marynarska", 30, "⚓", "#f1f1f1", N),
  hat("bucket", "Kapelusz wędkarski", 30, "🎣", "#7a8450", N),
  hat("witch", "Kapelusz wiedźmy", 60, "🧙‍♀️", "#2b1b3d", { ...N, rarity: "rare" }),
  hat("jester", "Czapka błazna", 55, "🃏", "#d62828", { ...N, rarity: "rare" }),
  hat("mohawk", "Irokez", 40, "🤘", "#ff2d95", N),
  hat("afro", "Afro", 50, "👩‍🦱", "#3b2418", N),
  hat("mushroom", "Grzybek", 60, "🍄", "#e63946", { ...N, rarity: "rare" }),
  hat("bee", "Czułki pszczoły", 45, "🐝", "#ffd60a", N),
  hat("fedora", "Fedora", 50, "🕵️", "#5c4033", N),
  hat("beret", "Beret", 30, "🎨", "#c1121f", N),
  hat("strawhat", "Słomkowy kapelusz", 30, "👒", "#e9c46a", N),
  hat("icecream", "Lody na głowie", 70, "🍦", "#ffb3d9", { ...N, rarity: "epic" }),
  // czapki i opaski: streetwear, skater, grunge, emo, sport
  hat("cap-back", "Czapka tyłem", 15, "🧢", "#1b1b1b", N),
  hat("snapback", "Snapback", 35, "🧢", "#111111", N),
  hat("beanie-slouch", "Luźna czapka beanie", 30, "🧶", "#3d3d3d", N),
  hat("beanie-stripe", "Beanie w paski", 35, "🖤", "#1b1b1b", N),
  hat("bucket-black", "Czarny bucket hat", 35, "⚫", "#1b1b1b", N),
  hat("sweatband", "Opaska frotka", 20, "🏀", "#ffffff", N),
  hat("tennis-visor", "Daszek sportowy", 25, "🎾", "#ffffff", N),
  hat("bow-band", "Opaska z kokardą", 30, "🎀", "#1b1b1b", N),
  hat("hairclips", "Spinki do włosów", 20, "📎", "#ff70a6", N),
  hat("goggles", "Gogle na czole", 45, "🥽", "#3a86ff", N),
  hat("cat-headphones", "Słuchawki z uszkami", 80, "🎧", "#ff8fc7", { ...N, rarity: "rare" }),

  // ---------- koszulki ----------
  shirt("tshirt-red", "Czerwona koszulka", 0, "👕", { color: "#d62828", accent: "#ffffff", pattern: "plain", short: true }),
  shirt("tshirt-blue", "Niebieska koszulka", 0, "👕", { color: "#1d4ed8", accent: "#ffffff", pattern: "plain", short: true }),
  shirt("stripes", "Marynarska w paski", 30, "⚓", { color: "#ffffff", accent: "#1d3557", pattern: "stripes", short: true }, N),
  shirt("dots", "W kropki", 30, "🔴", { color: "#ffd6e7", accent: "#ff4d8d", pattern: "dots", short: true }, N),
  shirt("heart", "Z serduszkiem", 35, "💖", { color: "#ffffff", accent: "#ff3366", pattern: "heart", short: true }, N),
  shirt("star", "Z gwiazdą", 35, "⭐", { color: "#1b263b", accent: "#ffd60a", pattern: "star", short: true }, N),
  shirt("cat-shirt", "Z kotkiem", 45, "🐈", { color: "#b8e0ff", accent: "#2b2b2b", pattern: "cat", short: true }, N),
  shirt("dino-shirt", "Z dinozaurem", 50, "🦕", { color: "#90be6d", accent: "#2d6a4f", pattern: "dino", short: true }, N),
  shirt("pizza", "Pizza", 45, "🍕", { color: "#ffe8a3", accent: "#e63946", accent2: "#f4a261", pattern: "pizza", short: true }, N),
  shirt("jersey", "Koszulka piłkarska 10", 60, "⚽", { color: "#ffffff", accent: "#d62828", pattern: "jersey", short: true }, N),
  shirt("sport", "Bluza sportowa", 70, "🏃", { color: "#1d4ed8", accent: "#ffffff", pattern: "sport" }, N),
  shirt("hoodie-black", "Czarna bluza z kapturem", 60, "🧥", { color: "#222222", accent: "#555555", pattern: "hoodie" }, N),
  shirt("hoodie-pink", "Różowa bluza z kapturem", 60, "🩷", { color: "#ff8fc7", accent: "#ffc2e2", pattern: "hoodie" }, N),
  shirt("flannel", "Koszula w kratę", 55, "🪓", { color: "#b5332e", accent: "#1b1b1b", pattern: "flannel" }, N),
  shirt("camo", "Moro", 65, "🪖", { color: "#6b705c", accent: "#3a3f2e", accent2: "#a5a58d", pattern: "camo" }, N),
  shirt("robot-shirt", "Zbroja robota", 90, "🤖", { color: "#9aa3ad", accent: "#3a86ff", pattern: "robot" }, { ...N, rarity: "rare" }),
  shirt("tuxedo", "Smoking", 120, "🤵", { color: "#1b1b1b", accent: "#ffffff", accent2: "#d62828", pattern: "tuxedo" }, { ...N, rarity: "rare" }),
  shirt("rainbow-shirt", "Tęczowa", 110, "🌈", { color: "#ffffff", accent: "#ff4d6d", pattern: "rainbow", short: true }, { ...N, rarity: "rare" }),
  shirt("unicorn-shirt", "Jednorożec", 130, "🦄", { color: "#fbe3ff", accent: "#b565d9", pattern: "unicorn", short: true }, { ...N, rarity: "epic" }),
  shirt("hero", "Superbohater", 160, "🦸", { color: "#1d4ed8", accent: "#d62828", accent2: "#ffd60a", pattern: "hero" }, { ...N, rarity: "epic" }),
  shirt("galaxy", "Galaktyka", 200, "🌌", { color: "#1a1040", accent: "#b388ff", pattern: "galaxy" }, { ...N, rarity: "epic" }),
  shirt("gold-shirt", "Złota zbroja", 500, "🏆", { color: "#e9b91c", accent: "#fff3b0", pattern: "gold" }, { ...N, rarity: "legendary" }),
  shirt("predator-shirt", "Koszulka Predator", 150, "🔥", { color: "#111111", accent: "#e63946", pattern: "predator" }, { ...N, rarity: "epic" }),

  // nowe koszulki
  shirt("tshirt-green", "Zielona koszulka", 0, "👕", { color: "#2d9d4a", accent: "#ffffff", pattern: "plain", short: true }),
  shirt("tshirt-yellow", "Żółta koszulka", 0, "👕", { color: "#f4c20d", accent: "#ffffff", pattern: "plain", short: true }),
  shirt("tshirt-black", "Czarna koszulka", 10, "👕", { color: "#161616", accent: "#ffffff", pattern: "plain", short: true }),
  shirt("tshirt-white", "Biała koszulka", 10, "👕", { color: "#f5f5f5", accent: "#222222", pattern: "plain", short: true }),
  shirt("stripes-red", "Czerwone paski", 30, "🔴", { color: "#ffffff", accent: "#d62828", pattern: "stripes", short: true }, N),
  shirt("hawaii", "Hawajska", 40, "🌺", { color: "#00b4d8", accent: "#ff6b6b", accent2: "#ffd60a", pattern: "dots", short: true }, N),
  shirt("jersey-blue", "Koszulka piłkarska (niebieska)", 60, "⚽", { color: "#1d4ed8", accent: "#ffffff", pattern: "jersey", short: true }, N),
  shirt("jersey-green", "Koszulka piłkarska (zielona)", 60, "⚽", { color: "#2d9d4a", accent: "#ffffff", pattern: "jersey", short: true }, N),
  shirt("hoodie-blue", "Niebieska bluza z kapturem", 60, "🧥", { color: "#2a6fdb", accent: "#7fb0ff", pattern: "hoodie" }, N),
  shirt("hoodie-red", "Czerwona bluza z kapturem", 60, "🧥", { color: "#c62828", accent: "#ff8a80", pattern: "hoodie" }, N),
  shirt("hoodie-green", "Zielona bluza z kapturem", 60, "🧥", { color: "#2e7d32", accent: "#81c784", pattern: "hoodie" }, N),
  shirt("hoodie-purple", "Fioletowa bluza z kapturem", 60, "🧥", { color: "#7b2cbf", accent: "#c77dff", pattern: "hoodie" }, N),
  shirt("flannel-blue", "Koszula w kratę (niebieska)", 55, "🧵", { color: "#2b5fa8", accent: "#14233d", pattern: "flannel" }, N),
  shirt("flannel-green", "Koszula w kratę (zielona)", 55, "🧵", { color: "#3a7d44", accent: "#16301b", pattern: "flannel" }, N),
  shirt("sport-red", "Bluza sportowa (czerwona)", 70, "🏃", { color: "#d62828", accent: "#ffffff", pattern: "sport" }, N),
  shirt("sport-black", "Bluza sportowa (czarna)", 70, "🏃", { color: "#1b1b1b", accent: "#e63946", pattern: "sport" }, N),
  shirt("heart-black", "Serce na czarnym", 40, "🖤", { color: "#161616", accent: "#ff3366", pattern: "heart", short: true }, N),
  shirt("star-red", "Gwiazda na czerwonym", 40, "⭐", { color: "#b71c1c", accent: "#ffd60a", pattern: "star", short: true }, N),
  shirt("cat-black", "Czarny kot", 50, "🐈‍⬛", { color: "#2b2b2b", accent: "#ffd60a", pattern: "cat", short: true }, N),
  shirt("dino-blue", "Niebieski dinozaur", 50, "🦖", { color: "#4cc9f0", accent: "#1d4e89", pattern: "dino", short: true }, N),
  shirt("pizza-dark", "Pizza (ciemna)", 45, "🍕", { color: "#1b1b1b", accent: "#e63946", accent2: "#f4a261", pattern: "pizza", short: true }, N),
  shirt("tuxedo-white", "Biały smoking", 130, "🤵", { color: "#f5f5f5", accent: "#1b1b1b", accent2: "#d62828", pattern: "tuxedo" }, { ...N, rarity: "rare" }),
  shirt("robot-gold", "Złoty robot", 140, "🤖", { color: "#e9b91c", accent: "#b8860b", pattern: "robot" }, { ...N, rarity: "epic" }),
  shirt("hero-red", "Superbohater (czerwony)", 160, "🦸", { color: "#d62828", accent: "#1d4ed8", accent2: "#ffd60a", pattern: "hero" }, { ...N, rarity: "epic" }),
  shirt("hero-green", "Superbohater (zielony)", 160, "🦸", { color: "#1b8a3a", accent: "#111111", accent2: "#ffd60a", pattern: "hero" }, { ...N, rarity: "epic" }),
  shirt("galaxy-pink", "Różowa galaktyka", 200, "🌌", { color: "#3a0f4a", accent: "#ff80c8", pattern: "galaxy" }, { ...N, rarity: "epic" }),
  shirt("camo-desert", "Moro pustynne", 65, "🪖", { color: "#c2a878", accent: "#8a7448", accent2: "#e3d3a8", pattern: "camo" }, N),
  shirt("camo-arctic", "Moro zimowe", 65, "🪖", { color: "#e8eef2", accent: "#a9b8c4", accent2: "#cfd9e0", pattern: "camo" }, N),
  shirt("unicorn-blue", "Jednorożec (niebieski)", 130, "🦄", { color: "#d9ecff", accent: "#4a90e2", pattern: "unicorn", short: true }, { ...N, rarity: "epic" }),
  shirt("rainbow-black", "Tęcza na czarnym", 110, "🌈", { color: "#161616", accent: "#ff4d6d", pattern: "rainbow", short: true }, { ...N, rarity: "rare" }),

  // koszulki z nadrukami, lamówkami i nowymi materiałami
  shirt("tee-ringer", "Koszulka z lamówką", 15, "👕", { color: "#f5f0e6", accent: "#d62828", pattern: "plain", short: true, trim: "#d62828" }, N),
  shirt("tee-baseball", "Bejsbolówka", 30, "⚾", { color: "#f5f5f5", accent: "#1d3557", pattern: "plain", sleeveColor: "#1d3557", trim: "#1d3557" }, N),
  shirt("tee-rocket", "Rakieta", 40, "🚀", { color: "#14213d", accent: "#e63946", accent2: "#f1f3f5", pattern: "plain", short: true, print: "rocket" }, N),
  shirt("tee-planet", "Planeta", 45, "🪐", { color: "#22164a", accent: "#ff9f1c", accent2: "#8ecae6", pattern: "plain", print: "planet", sleeveColor: "#3b2a7a", trim: "#8ecae6" }, N),
  shirt("tee-sunset", "Zachód słońca", 40, "🌅", { color: "#2a1b3d", accent: "#ffd166", accent2: "#ff4d8d", pattern: "plain", short: true, print: "sunset" }, N),
  shirt("tee-paw", "Łapka", 35, "🐾", { color: "#ffd6a5", accent: "#6b4423", pattern: "plain", short: true, print: "paw", trim: "#6b4423" }, N),
  shirt("tee-notes", "Nutki", 35, "🎵", { color: "#e9f5ff", accent: "#1d3557", accent2: "#3a86ff", pattern: "plain", short: true, print: "note", sleeveColor: "#3a86ff", trim: "#1d3557" }, N),
  shirt("tee-ghost", "Duszek", 40, "👻", { color: "#5a3e9b", accent: "#2b2b2b", pattern: "plain", short: true, print: "ghost" }, N),
  shirt("tee-fox", "Lisek", 45, "🦊", { color: "#2f5d50", accent: "#f28c28", pattern: "plain", short: true, print: "fox" }, N),
  shirt("tee-panda", "Panda", 45, "🐼", { color: "#cde8d0", accent: "#ff8fab", pattern: "plain", short: true, print: "panda", sleeveColor: "#1b1b1b", trim: "#1b1b1b" }, N),
  shirt("tee-bee", "Pszczółka", 40, "🐝", { color: "#bfe7ff", accent: "#ffd60a", pattern: "plain", short: true, print: "bee" }, N),
  shirt("tee-daisy", "Stokrotki", 35, "🌼", { color: "#7fb8e6", accent: "#ffffff", accent2: "#ffd60a", pattern: "plain", short: true, print: "daisy" }, N),
  shirt("tee-icecream", "Lody", 40, "🍦", { color: "#fff0f5", accent: "#7b4a2d", accent2: "#ff8fab", pattern: "dots", short: true, print: "icecream" }, N),
  shirt("tee-watermelon", "Arbuz", 35, "🍉", { color: "#fffbe6", accent: "#ff4d6d", pattern: "plain", short: true, print: "watermelon", trim: "#2d9d4a" }, N),
  shirt("tee-smile", "Uśmiech", 30, "😊", { color: "#3a86ff", accent: "#ffd60a", accent2: "#1b1b1b", pattern: "plain", short: true, print: "smile" }, N),
  shirt("tee-rainbowcloud", "Tęczowa chmurka", 55, "🌈", { color: "#d9ecff", accent: "#ffffff", pattern: "clouds", short: true, print: "rainbowcloud" }, N),
  shirt("tee-whale", "Wieloryb", 50, "🐳", { color: "#9bd7f5", accent: "#2a6fdb", accent2: "#d9ecff", pattern: "plain", short: true, print: "whale", trim: "#2a6fdb" }, N),
  shirt("tee-mountains", "Wyprawa w góry", 55, "🏔️", { color: "#3a5a40", accent: "#4a5d73", accent2: "#8ecae6", pattern: "plain", print: "mountains", trim: "#a3b18a" }, N),
  shirt("hoodie-bolt", "Bluza z błyskawicą", 70, "⚡", { color: "#1b1b1b", accent: "#ffd60a", accent2: "#ffffff", pattern: "hoodie", print: "bolt", trim: "#3a3a3a" }, N),
  shirt("hoodie-gamer", "Bluza gracza", 75, "🎮", { color: "#3a0ca3", accent: "#ffffff", accent2: "#1b1b1b", pattern: "hoodie", print: "gamepad", trim: "#5b2ee0" }, N),
  shirt("hoodie-fox", "Bluza z liskiem", 80, "🦊", { color: "#f4ede2", accent: "#f28c28", accent2: "#ffffff", pattern: "hoodie", print: "fox", trim: "#d8cbb6" }, N),
  shirt("tiedye", "Farbowana tie-dye", 60, "🌀", { color: "#ff70a6", accent: "#70d6ff", accent2: "#ffd670", pattern: "tiedye", short: true }, N),
  shirt("tiedye-ocean", "Tie-dye ocean", 60, "🌊", { color: "#2a6fdb", accent: "#7ee8fa", accent2: "#ffffff", pattern: "tiedye", short: true }, N),
  shirt("ombre-sunset", "Ombre zachód", 55, "🌇", { color: "#ffd166", accent: "#ef476f", accent2: "#ff8c42", pattern: "ombre" }, N),
  shirt("checker-shirt", "Szachownica", 45, "🏁", { color: "#f5f5f5", accent: "#1b1b1b", pattern: "checker", short: true }, N),
  shirt("checker-pastel", "Pastelowa kratka", 45, "🧁", { color: "#fde2ff", accent: "#c3f0ca", pattern: "checker", short: true, trim: "#b388eb" }, N),
  shirt("sweater-argyle", "Sweter w romby", 70, "🧶", { color: "#2b4c7e", accent: "#5b8fd1", accent2: "#ffd60a", pattern: "argyle", trim: "#1b2f52" }, N),
  shirt("sweater-zigzag", "Sweter w zygzaki", 70, "〰️", { color: "#b71c1c", accent: "#ffffff", accent2: "#2e7d32", pattern: "zigzag", trim: "#ffffff" }, N),
  shirt("floral-shirt", "W kwiatki", 45, "🌸", { color: "#2b9348", accent: "#ffb3c6", accent2: "#ffffff", pattern: "floral", short: true }, N),
  shirt("waves-shirt", "Morskie fale", 40, "🌊", { color: "#0077b6", accent: "#90e0ef", accent2: "#ffffff", pattern: "waves", short: true }, N),
  shirt("pixel-camo", "Pikselowe moro", 65, "👾", { color: "#5b7553", accent: "#2f3e2b", accent2: "#9caf88", pattern: "pixel" }, N),
  shirt("spots-shirt", "Cętki", 50, "🐆", { color: "#f2c46d", accent: "#3b2414", accent2: "#c98a3c", pattern: "spots", short: true }, N),
  shirt("clouds-shirt", "Chmurki", 40, "☁️", { color: "#8ecae6", accent: "#ffffff", pattern: "clouds" }, N),
  shirt("space-explorer", "Odkrywca kosmosu", 120, "🧑‍🚀", { color: "#1a1040", accent: "#ff9f1c", accent2: "#8ecae6", pattern: "galaxy", print: "planet", trim: "#b388ff" }, { ...N, rarity: "rare" }),
  shirt("tiedye-rainbow", "Tęczowe tie-dye", 140, "🌈", { color: "#ff4d6d", accent: "#ffd60a", accent2: "#3a86ff", pattern: "tiedye", print: "rainbowcloud", trim: "#ffffff" }, { ...N, rarity: "epic" }),

  // style nastolatków: emo, grunge, streetwear, skater, punk, alt, sport, casual
  shirt("emo-stripes", "Bluza w paski emo", 45, "🖤", { color: "#161616", accent: "#ff4fa3", pattern: "stripes", trim: "#161616" }, N),
  shirt("tee-stitchheart", "Zszyte serce", 40, "❤️‍🩹", { color: "#161616", accent: "#e63946", accent2: "#f5f5f5", pattern: "plain", short: true, print: "stitchheart" }, N),
  shirt("tee-moon", "Księżyc i gwiazdy", 40, "🌙", { color: "#2a1b3d", accent: "#ffe8a3", accent2: "#c77dff", pattern: "plain", short: true, print: "moon" }, N),
  shirt("flannel-open", "Rozpięta flanela", 60, "🪵", { color: "#7a2e2a", accent: "#1b1b1b", pattern: "flannel", under: "#2b2b2b" }, N),
  shirt("flannel-open-green", "Zielona flanela na koszulkę", 65, "🎸", { color: "#3a5a40", accent: "#141f16", accent2: "#c1121f", pattern: "flannel", under: "#e8e1d3", print: "guitar" }, N),
  shirt("tee-guitar", "Koszulka z gitarą", 40, "🎸", { color: "#3b3b3b", accent: "#e9c46a", accent2: "#c1121f", pattern: "plain", short: true, print: "guitar" }, N),
  shirt("denim-jacket", "Kurtka jeansowa", 80, "🧥", { color: "#4a6fa5", accent: "#2f4f7f", pattern: "denim", under: "#f5f5f5", trim: "#3b5d8f" }, N),
  shirt("bomber", "Kurtka bomber", 85, "🛩️", { color: "#4b5320", accent: "#3a4119", pattern: "plain", zip: "#c0c6cc", trim: "#1b1b1b" }, N),
  shirt("hoodie-spray", "Bluza graffiti", 75, "🎨", { color: "#f4ede2", accent: "#ff4fa3", accent2: "#3a86ff", pattern: "hoodie", print: "spray", trim: "#d8cbb6" }, N),
  shirt("tee-flames", "Koszulka w płomienie", 50, "🔥", { color: "#161616", accent: "#ff6b00", accent2: "#ffd60a", pattern: "flames", short: true }, N),
  shirt("varsity", "Kurtka varsity", 90, "🏈", { color: "#7a1020", accent: "#f5f0e6", pattern: "plain", sleeveColor: "#f5f0e6", zip: "#f5f0e6", trim: "#f5f0e6" }, { ...N, rarity: "rare" }),
  shirt("tee-skate", "Koszulka z deskorolką", 40, "🛹", { color: "#f5f5f5", accent: "#ff6b00", accent2: "#1b1b1b", pattern: "plain", short: true, print: "skate", trim: "#1b1b1b" }, N),
  shirt("hoodie-skate", "Bluza skatera", 75, "🛹", { color: "#2b5fa8", accent: "#ffd60a", accent2: "#1b1b1b", pattern: "hoodie", print: "skate", trim: "#1f4a85" }, N),
  shirt("leather-jacket", "Skórzana kurtka", 110, "🧥", { color: "#1e1e1e", accent: "#3a3a3a", pattern: "leather", under: "#f5f5f5", zip: "#c0c6cc" }, { ...N, rarity: "rare" }),
  shirt("tartan-shirt", "Koszula w szkocką kratę", 55, "🟥", { color: "#b71c1c", accent: "#1b1b1b", accent2: "#ffd60a", pattern: "tartan" }, N),
  shirt("tee-cassette", "Kaseta", 40, "📼", { color: "#c8b6ff", accent: "#2b2b2b", accent2: "#ff70a6", pattern: "plain", short: true, print: "cassette" }, N),
  shirt("jersey-basket", "Koszulka do kosza", 50, "🏀", { color: "#ffd60a", accent: "#7b2cbf", pattern: "plain", short: true, print: "basketball", trim: "#7b2cbf" }, N),
  shirt("track-jacket", "Bluza dresowa rozpinana", 70, "🏃", { color: "#0b6e4f", accent: "#ffffff", pattern: "sport", zip: "#ffffff", trim: "#ffffff" }, N),
  shirt("hoodie-beige", "Beżowa bluza oversize", 55, "🧥", { color: "#d8c3a5", accent: "#c4ad8c", pattern: "hoodie", trim: "#c4ad8c" }, N),

  // ---------- spodnie ----------
  pants("jeans", "Dżinsy", 0, "👖", { color: "#3d5a80", accent: "#98c1d9", pattern: "plain" }),
  pants("black-pants", "Czarne spodnie", 0, "👖", { color: "#1f1f1f", accent: "#444444", pattern: "plain" }, N),
  pants("shorts-red", "Czerwone szorty", 20, "🩳", { color: "#d62828", accent: "#ffffff", pattern: "plain", short: true }, N),
  pants("shorts-blue", "Niebieskie szorty", 20, "🩳", { color: "#1d4ed8", accent: "#ffffff", pattern: "plain", short: true }, N),
  pants("tracksuit", "Dresy z lampasami", 40, "🏃", { color: "#1b1b1b", accent: "#ffffff", pattern: "sport" }, N),
  pants("pink-pants", "Różowe spodnie", 35, "🩷", { color: "#ff8fc7", accent: "#ffffff", pattern: "plain" }, N),
  pants("overalls", "Ogrodniczki", 50, "👷", { color: "#4361ee", accent: "#ffd60a", pattern: "overalls" }, N),
  pants("pajama", "Piżama w gwiazdki", 45, "🌙", { color: "#3d348b", accent: "#ffd60a", pattern: "star" }, N),
  pants("camo-pants", "Moro", 55, "🪖", { color: "#6b705c", accent: "#3a3f2e", accent2: "#a5a58d", pattern: "camo" }, N),
  pants("rainbow-pants", "Tęczowe", 100, "🌈", { color: "#ffffff", accent: "#ff4d6d", pattern: "rainbow" }, { ...N, rarity: "rare" }),
  pants("galaxy-pants", "Galaktyka", 180, "🌌", { color: "#1a1040", accent: "#b388ff", pattern: "galaxy" }, { ...N, rarity: "epic" }),
  pants("gold-pants", "Złote", 400, "🏆", { color: "#e9b91c", accent: "#fff3b0", pattern: "gold" }, { ...N, rarity: "legendary" }),

  // nowe spodnie
  pants("jeans-dark", "Ciemne dżinsy", 15, "👖", { color: "#1b2b4a", accent: "#4a6fa5", pattern: "plain" }, N),
  pants("jeans-light", "Jasne dżinsy", 15, "👖", { color: "#7aa5d6", accent: "#b9d3ee", pattern: "plain" }, N),
  pants("khaki", "Spodnie khaki", 20, "👖", { color: "#a8956b", accent: "#d8c9a0", pattern: "plain" }, N),
  pants("white-pants", "Białe spodnie", 20, "👖", { color: "#f1f1f1", accent: "#cccccc", pattern: "plain" }, N),
  pants("red-pants", "Czerwone spodnie", 20, "👖", { color: "#c62828", accent: "#ff8a80", pattern: "plain" }, N),
  pants("green-pants", "Zielone spodnie", 20, "👖", { color: "#2d9d4a", accent: "#8fd9a0", pattern: "plain" }, N),
  pants("shorts-black", "Czarne szorty", 20, "🩳", { color: "#161616", accent: "#ffffff", pattern: "plain", short: true }, N),
  pants("shorts-green", "Zielone szorty", 20, "🩳", { color: "#2d9d4a", accent: "#ffffff", pattern: "plain", short: true }, N),
  pants("shorts-yellow", "Żółte szorty", 20, "🩳", { color: "#f4c20d", accent: "#ffffff", pattern: "plain", short: true }, N),
  pants("shorts-camo", "Szorty moro", 35, "🩳", { color: "#6b705c", accent: "#3a3f2e", accent2: "#a5a58d", pattern: "camo", short: true }, N),
  pants("tracksuit-blue", "Dresy niebieskie", 40, "🏃", { color: "#1d4ed8", accent: "#ffffff", pattern: "sport" }, N),
  pants("tracksuit-red", "Dresy czerwone", 40, "🏃", { color: "#b71c1c", accent: "#ffffff", pattern: "sport" }, N),
  pants("overalls-green", "Ogrodniczki zielone", 50, "👷", { color: "#2d9d4a", accent: "#ffd60a", pattern: "overalls" }, N),
  pants("overalls-red", "Ogrodniczki czerwone", 50, "👷", { color: "#d62828", accent: "#ffd60a", pattern: "overalls" }, N),
  pants("flannel-pants", "Spodnie w kratę", 45, "🧵", { color: "#b5332e", accent: "#1b1b1b", pattern: "flannel" }, N),
  pants("stars-blue", "Spodnie w gwiazdki", 45, "⭐", { color: "#1b263b", accent: "#ffd60a", pattern: "star" }, N),
  pants("dots-pink", "Spodnie w kropki", 40, "🔴", { color: "#ffd6e7", accent: "#ff4d8d", pattern: "dots" }, N),
  pants("hero-pants", "Spodnie superbohatera", 120, "🦸", { color: "#1d4ed8", accent: "#d62828", accent2: "#ffd60a", pattern: "hero" }, { ...N, rarity: "rare" }),
  pants("robot-pants", "Nogi robota", 90, "🤖", { color: "#9aa3ad", accent: "#3a86ff", pattern: "robot" }, { ...N, rarity: "rare" }),

  // spodnie z nowymi materiałami i ściągaczami
  pants("joggers-grey", "Szare joggery", 25, "👖", { color: "#8d99ae", accent: "#7a8698", pattern: "plain", trim: "#4a5466" }, N),
  pants("joggers-mint", "Miętowe joggery", 30, "👖", { color: "#98e2c6", accent: "#83cdb1", pattern: "plain", trim: "#ffffff" }, N),
  pants("joggers-lilac", "Liliowe joggery", 30, "👖", { color: "#c8b6ff", accent: "#b39ff0", pattern: "plain", trim: "#7b5cd6" }, N),
  pants("checker-pants", "Spodnie w szachownicę", 45, "🏁", { color: "#f5f5f5", accent: "#1b1b1b", pattern: "checker", trim: "#1b1b1b" }, N),
  pants("checker-shorts", "Szorty w kratkę", 30, "🩳", { color: "#fde2ff", accent: "#c3f0ca", pattern: "checker", short: true, trim: "#b388eb" }, N),
  pants("tiedye-pants", "Spodnie tie-dye", 55, "🌀", { color: "#ff70a6", accent: "#70d6ff", accent2: "#ffd670", pattern: "tiedye" }, N),
  pants("ombre-pants", "Spodnie ombre", 50, "🌇", { color: "#ffd166", accent: "#ef476f", accent2: "#ff8c42", pattern: "ombre" }, N),
  pants("floral-pants", "Spodnie w kwiatki", 45, "🌸", { color: "#2b9348", accent: "#ffb3c6", accent2: "#ffffff", pattern: "floral" }, N),
  pants("waves-shorts", "Kąpielówki w fale", 30, "🌊", { color: "#0077b6", accent: "#90e0ef", accent2: "#ffffff", pattern: "waves", short: true, trim: "#ffd60a" }, N),
  pants("pixel-camo-pants", "Pikselowe moro", 55, "👾", { color: "#5b7553", accent: "#2f3e2b", accent2: "#9caf88", pattern: "pixel" }, N),
  pants("pixel-camo-blue", "Pikselowe moro (niebieskie)", 55, "👾", { color: "#4a6fa5", accent: "#1b2f52", accent2: "#9cc3e6", pattern: "pixel" }, N),
  pants("argyle-pants", "Spodnie w romby", 50, "🧶", { color: "#2b4c7e", accent: "#5b8fd1", accent2: "#ffd60a", pattern: "argyle" }, N),
  pants("spots-pants", "Cętkowane", 50, "🐆", { color: "#f2c46d", accent: "#3b2414", accent2: "#c98a3c", pattern: "spots" }, N),
  pants("clouds-pajama", "Piżama w chmurki", 40, "☁️", { color: "#8ecae6", accent: "#ffffff", pattern: "clouds", trim: "#ffffff" }, N),
  pants("zigzag-shorts", "Szorty w zygzaki", 30, "〰️", { color: "#ff9f1c", accent: "#ffffff", accent2: "#3a86ff", pattern: "zigzag", short: true }, N),
  pants("galaxy-joggers", "Kosmiczne joggery", 130, "🌌", { color: "#1a1040", accent: "#b388ff", pattern: "galaxy", trim: "#b388ff" }, { ...N, rarity: "rare" }),
  pants("tiedye-rainbow-pants", "Tęczowe tie-dye", 120, "🌈", { color: "#ff4d6d", accent: "#ffd60a", accent2: "#3a86ff", pattern: "tiedye", trim: "#ffffff" }, { ...N, rarity: "epic" }),

  // spodnie i spódniczki nastolatków
  pants("ripped-jeans", "Podarte dżinsy", 40, "👖", { color: "#5b7fb3", accent: "#41618f", pattern: "ripped" }, N),
  pants("ripped-black", "Czarne podarte rurki", 45, "👖", { color: "#1c1c1c", accent: "#2e2e2e", pattern: "ripped" }, N),
  pants("baggy-jeans", "Szerokie dżinsy", 35, "👖", { color: "#6f93c4", accent: "#5378ab", pattern: "denim" }, N),
  pants("cargo-khaki", "Bojówki khaki", 40, "🪖", { color: "#8a7d5a", accent: "#6f6446", pattern: "cargo" }, N),
  pants("cargo-black", "Czarne bojówki", 40, "🪖", { color: "#232323", accent: "#151515", pattern: "cargo" }, N),
  pants("cargo-shorts", "Szorty bojówki", 30, "🩳", { color: "#6b705c", accent: "#565a49", pattern: "cargo", short: true }, N),
  pants("flame-pants", "Spodnie w płomienie", 55, "🔥", { color: "#161616", accent: "#ff6b00", accent2: "#ffd60a", pattern: "flames" }, N),
  pants("tartan-pants", "Spodnie w szkocką kratę", 55, "🟥", { color: "#b71c1c", accent: "#1b1b1b", accent2: "#ffd60a", pattern: "tartan" }, N),
  pants("leather-pants", "Skórzane spodnie", 70, "🖤", { color: "#1e1e1e", accent: "#3a3a3a", pattern: "leather" }, { ...N, rarity: "rare" }),
  pants("basket-shorts", "Spodenki do kosza", 30, "🏀", { color: "#7b2cbf", accent: "#ffd60a", pattern: "sport", short: true, trim: "#ffd60a" }, N),
  pants("skirt-tartan", "Spódniczka w szkocką kratę", 50, "👗", { color: "#b71c1c", accent: "#1b1b1b", accent2: "#ffd60a", pattern: "tartan", skirt: true, tights: "#1b1b1b" }, N),
  pants("skirt-black", "Czarna plisowana spódniczka", 40, "👗", { color: "#1b1b1b", accent: "#333333", pattern: "plain", skirt: true }, N),
  pants("skirt-denim", "Jeansowa spódniczka", 40, "👗", { color: "#5b7fb3", accent: "#41618f", pattern: "denim", skirt: true }, N),
  pants("skirt-checker", "Spódniczka w kratkę emo", 45, "👗", { color: "#161616", accent: "#ff4fa3", pattern: "checker", skirt: true, tights: "#161616" }, N),

  // ---------- plecy ----------
  back("backpack", "Plecak", 30, "🎒", "#e76f51", N),
  back("teddy", "Misiek w plecaku", 60, "🧸", "#b5835a", { ...N, rarity: "rare" }),
  back("guitar", "Gitara", 80, "🎸", "#d62828", N),
  back("sword-back", "Miecz na plecach", 90, "🗡️", "#c9d1d9", N),
  back("turtle", "Skorupa żółwia", 70, "🐢", "#2d6a4f", N),
  back("cape-red", "Czerwona peleryna", 80, "🦸", "#d62828", N),
  back("cape-purple", "Fioletowa peleryna", 80, "🟣", "#7b2cbf", N),
  back("wings-angel", "Skrzydła anioła", 150, "🪽", "#ffffff", { ...N, rarity: "epic" }),
  back("wings-bat", "Skrzydła nietoperza", 150, "🦇", "#2b2b2b", { ...N, rarity: "epic" }),
  back("wings-butterfly", "Skrzydła motyla", 170, "🦋", "#ff70a6", { ...N, rarity: "epic" }),
  back("wings-dragon", "Skrzydła smoka", 300, "🐉", "#2a9d8f", { ...N, rarity: "legendary" }),
  back("jetpack", "Plecak odrzutowy", 250, "🚀", "#9aa3ad", { ...N, rarity: "legendary" }),
  back("rainbow-wings", "Tęczowe skrzydła", 400, "🌈", "#ff4d6d", { ...N, rarity: "legendary" }),
  back("predator-wings", "Skrzydła Predatora", 0, "🔥", "#e63946", { offsale: true, rarity: "legendary" }),

  back("surfboard", "Deska surfingowa", 70, "🏄", "#00b4d8", N),
  back("quiver", "Kołczan ze strzałami", 60, "🏹", "#6b4430", N),
  back("balloons", "Balony", 80, "🎈", "#ff4d6d", { ...N, rarity: "rare" }),
  back("shield-back", "Tarcza na plecach", 75, "🛡️", "#3a86ff", N),
  back("scooter-back", "Kukirin na plecach", 90, "🛴", "#00e676", { ...N, rarity: "rare" }),
  back("wings-fairy", "Skrzydełka wróżki", 120, "🧚", "#c8f4ff", { ...N, rarity: "epic" }),
  back("skateboard", "Deskorolka na plecach", 70, "🛹", "#ff6b00", N),
  back("backpack-mini", "Mały plecak z przypinkami", 45, "🎒", "#c8b6ff", N),
  back("backpack-studs", "Plecak z ćwiekami", 60, "🎒", "#1b1b1b", N),
  back("guitar-case", "Pokrowiec na gitarę", 70, "🎸", "#1b1b1b", N),
  back("ballnet", "Piłka w siatce", 40, "🏀", "#ff7b00", N),
  back("bigbow", "Wielka kokarda", 55, "🎀", "#ff8fc7", { ...N, rarity: "rare" }),

  // ---------- szyja ----------
  neck("bowtie", "Muszka", 20, "🎀", "#d62828", N),
  neck("tie", "Krawat", 25, "👔", "#1d3557", N),
  neck("scarf", "Szalik", 30, "🧣", "#e76f51", N),
  neck("necklace", "Złoty łańcuch", 90, "📿", "#ffc300", { ...N, rarity: "rare" }),
  neck("medal", "Medal mistrza", 120, "🥇", "#ffc300", { ...N, rarity: "epic" }),
  neck("bandana", "Chusta", 25, "🤠", "#c1121f", N),

  neck("pearls", "Perły", 70, "🦪", "#f8f4ec", { ...N, rarity: "rare" }),
  neck("lei", "Hawajskie kwiaty", 40, "🌺", "#ff6b9d", N),
  neck("bellcollar", "Obroża z dzwonkiem", 35, "🔔", "#e63946", N),
  neck("stethoscope", "Stetoskop", 50, "🩺", "#3a3a3a", N),
  neck("scarf-blue", "Niebieski szalik", 30, "🧣", "#3a86ff", N),
  neck("headphones-neck", "Słuchawki na szyi", 45, "🎧", "#1f1f1f", N),
  neck("chain-silver", "Gruby srebrny łańcuch", 60, "⛓️", "#d9dee4", N),
  neck("choker", "Czarny choker", 25, "🖤", "#1b1b1b", N),
  neck("choker-studs", "Choker z ćwiekami", 35, "📿", "#1b1b1b", N),
  neck("star-necklace", "Naszyjnik z gwiazdką", 40, "⭐", "#d9dee4", N),
  neck("lock-chain", "Łańcuszek z kłódką", 45, "🔒", "#c0c6cc", N),
  neck("whistle", "Gwizdek na smyczy", 20, "🎽", "#1d4ed8", N),
  neck("scarf-stripe", "Szalik w paski", 35, "🧣", "#1b1b1b", N),

  // ---------- dodatki przy twarzy (okulary, kolczyki) - nosi się je razem z czapką ----------
  acc("glasses-round", "Okrągłe okulary", 30, "👓", "#c9a227", N),
  acc("glasses-thick", "Grube oprawki", 30, "🤓", "#1b1b1b", N),
  acc("sunglasses", "Okulary przeciwsłoneczne", 40, "🕶️", "#1b1b1b", N),
  acc("shades-heart", "Okulary serduszka", 45, "💖", "#ff4d8d", N),
  acc("shades-pixel", "Pikselowe okulary", 60, "😎", "#111111", { ...N, rarity: "rare" }),
  acc("glasses-sport", "Okulary sportowe", 45, "🚴", "#ff7b00", N),
  acc("hoops", "Złote kółka", 35, "💫", "#ffc300", N),
  acc("studs", "Srebrne wkręty", 25, "✨", "#d9dee4", N),
  acc("earrings-star", "Kolczyki gwiazdki", 40, "⭐", "#ffd60a", N),
  acc("earrings-chain", "Kolczyki z łańcuszkiem", 45, "⛓️", "#c0c6cc", N),
  acc("earbuds", "Słuchawki douszne", 35, "🎧", "#f5f5f5", N),
  acc("bandaid", "Plaster na nosie", 10, "🩹", "#f2c79b", N),

  // ---------- limitowane (po wyprzedaniu tylko wymiana) ----------
  hat("ltd-icecrown", "Lodowa korona", 400, "❄️", "#8fe3ff", { ...N, rarity: "legendary", limited: 100 }),
  hat("ltd-goldhorns", "Złote rogi", 600, "🐂", "#ffc300", { ...N, rarity: "legendary", limited: 50 }),
  hat("ltd-galaxyhalo", "Galaktyczna aureola", 350, "🪐", "#9d4edd", { ...N, rarity: "epic", limited: 150 }),
  back("ltd-firewings", "Ogniste skrzydła", 900, "🔥", "#ff6b00", { ...N, rarity: "legendary", limited: 75 }),
  back("ltd-diamondwings", "Diamentowe skrzydła", 1500, "💎", "#b9f2ff", { ...N, rarity: "legendary", limited: 25 }),

  // ---------- emotki (do menu 😀 w grze) ----------
  emote("flip", "Salto", 60, "🤸"),
  emote("spin", "Bączek", 30, "🌀"),
  emote("clap", "Oklaski", 20, "👏"),
  emote("robotdance", "Taniec robota", 50, "🤖", { rarity: "rare" }),
  emote("floss", "Floss", 80, "🕺", { rarity: "rare" }),
  emote("bow", "Ukłon", 20, "🙇"),
  emote("jumpjacks", "Pajacyki", 35, "🤾"),
  emote("zombie", "Zombie", 45, "🧟"),
];

/** emotki do kupienia (nazwa animacji = id przedmiotu) */
export const PAID_EMOTES = CATALOG.filter((i) => i.type === "emote").map((i) => i.id);

export const ITEM_TYPES: { type: ItemType; label: string; icon: string }[] = [
  { type: "hair", label: "Włosy", icon: "💇" },
  { type: "hat", label: "Czapki", icon: "🧢" },
  { type: "face", label: "Twarze", icon: "🙂" },
  { type: "shirt", label: "Koszulki", icon: "👕" },
  { type: "pants", label: "Spodnie", icon: "👖" },
  { type: "back", label: "Plecy", icon: "🪽" },
  { type: "neck", label: "Szyja", icon: "🎀" },
  { type: "acc", label: "Dodatki", icon: "🕶️" },
  { type: "emote", label: "Emotki", icon: "💃" },
];

export const RARITY_LABELS: Record<Rarity, string> = { common: "Zwykły", rare: "Rzadki", epic: "Epicki", legendary: "Legendarny" };

export const FREE_ITEMS = CATALOG.filter((i) => i.price === 0 && !i.offsale).map((i) => i.id);

export const DEFAULT_AVATAR = {
  head: "#f5cd30",
  torso: "#0d69ac",
  arms: "#f5cd30",
  legs: "#a4bd47",
  hair: "none",
  hairColor: "#4a2f1b",
  hat: "none",
  face: "smile",
  shirt: "none",
  pants: "none",
  back: "none",
  neck: "none",
  acc: "none",
};

/** gotowe kolory włosów w edytorze awatara */
export const HAIR_COLORS = [
  "#1a1a1a", "#3b2314", "#4a2f1b", "#6b4423", "#8b5a2b", "#a0522d", "#b5651d", "#d6a45a", "#f0d58c", "#fff1b8",
  "#c0c0c0", "#ffffff", "#e63946", "#ff6b6b", "#ff8fab", "#ff9f1c", "#52b788", "#2a9d8f", "#3a86ff", "#8338ec", "#c77dff",
];

/**
 * Przedmioty spoza katalogu (ubrania graczy "ugc-shirt-12") rozpoznaje tylko klient - rejestruje tu funkcję,
 * która je opisuje (wtedy renderery wiedzą, jaki szablon nałożyć). Serwer sprawdza je osobno w bazie.
 */
let extraItem: ((id: string) => CatalogItem | undefined) | null = null;
export const setItemResolver = (fn: ((id: string) => CatalogItem | undefined) | null) => (extraItem = fn);
const BY_ID = new Map(CATALOG.map((i) => [i.id, i]));
export const findItem = (id: string): CatalogItem | undefined => BY_ID.get(id) ?? extraItem?.(id);
