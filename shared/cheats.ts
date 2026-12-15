// Konta z zakładką "Cheaty" w menu gry (okno jak executor): tylko GutoKid i ???. Serwer sprawdza to po nazwie konta -
// zwykły gracz nie dostaje tej zakładki, a jego ruch dalej jest pilnowany przez strażnika ruchu.
export const CHEAT_ACCOUNTS = ["gutokid", "???"] as const;

export const canUseCheats = (username: unknown): boolean => typeof username === "string" && (CHEAT_ACCOUNTS as readonly string[]).includes(username.trim().toLowerCase());
