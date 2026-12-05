// Treść zapytań JSON dla całego API.
import express from "express";

// {"toString": 1} w treści sprawiałoby, że String(pole) rzuca wyjątek (błąd 500 albo zapytanie bez odpowiedzi),
// dlatego te dwa klucze wycinamy już przy czytaniu JSON-a.
export const jsonBody = (limit: string) => express.json({ limit, reviver: (key, value) => (key === "toString" || key === "valueOf" ? undefined : value) });