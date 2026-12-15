// Konta z zakładką "Cheaty" w menu gry (okno jak executor): tylko GutoKid i ???. Serwer sprawdza to po nazwie konta -
// zwykły gracz nie dostaje tej zakładki, a jego ruch dalej jest pilnowany przez strażnika ruchu.
export const CHEAT_ACCOUNTS = ["gutokid", "???"] as const;

export const canUseCheats = (username: unknown): boolean => typeof username === "string" && (CHEAT_ACCOUNTS as readonly string[]).includes(username.trim().toLowerCase());

/**
 * Konta, którymi serwer może sterować jak botem (postać "actor" w GameSim: lata, walczy, strażnik ruchu jej nie cofa).
 * Predator jest tu tylko jako bot sterowany przez serwer - człowiek zalogowany na konto Predator nie dostaje cheatów.
 */
export const BOT_ACCOUNTS = [...CHEAT_ACCOUNTS, "predator"] as const;

export const isBotAccount = (username: unknown): boolean => typeof username === "string" && (BOT_ACCOUNTS as readonly string[]).includes(username.trim().toLowerCase());
