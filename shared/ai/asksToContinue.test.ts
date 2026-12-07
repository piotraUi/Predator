import assert from "node:assert/strict";
import { test } from "node:test";
import { asksToContinue } from "./assistantTools.ts";

test("prośby o dalszą pracę są wykrywane, zwykłe zakończenia nie", () => {
  for (const t of ["Dużo już zrobiliśmy - napisz „kontynuuj”.", "Napisz \"dalej\", a dokończę.", "Czy mam kontynuować?", "Zrobione pół mapy. Czy kontynuować?", "Should I continue?"]) assert.ok(asksToContinue(t), t);
  for (const t of ["Gotowe! Kliknij ▶ Testuj.", "Dodałem przycisk Kontynuuj do menu.", "Idź dalej prosto, a znajdziesz metę."]) assert.ok(!asksToContinue(t), t);
});
