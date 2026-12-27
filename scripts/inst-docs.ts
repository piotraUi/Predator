// Wypisuje tabelę klas obiektów Studia 3D v2 (dodatek A w docs/studio3d-v2.md): npx tsx scripts/inst-docs.ts
import { allClasses, allowedParents, classProps, isInsertable } from "../shared/inst/index.ts";

const out: string[] = [];
for (const c of allClasses()) {
  const flags = [c.abstract && "bazowa", c.service && "usługa", c.leaf && "liść", c.open && "open"].filter(Boolean).join(", ");
  out.push(`### ${c.name}${c.extends ? ` : ${c.extends}` : ""}`);
  out.push(`${c.label} · kategoria: ${c.category} · ikona: \`${c.icon ?? "(po bazowej)"}\`${flags ? ` · ${flags}` : ""}${isInsertable(c.name) ? " · wstawialna" : ""}`);
  if (c.description) out.push(`\n${c.description}`);
  if (!c.abstract && !c.service) out.push(`\nRodzice: ${allowedParents(c.name).map((p) => "`" + p + "`").join(", ")}`);
  const own = new Set((c.props ?? []).map((p) => p.name));
  const rows = classProps(c.name).filter((p) => own.has(p.name));
  if (rows.length) {
    out.push("\n| Właściwość | Typ | Domyślnie | Kategoria | Uwagi |", "|---|---|---|---|---|");
    for (const p of rows) {
      const lim = [p.options && p.options.join("/"), p.min !== undefined && `min ${p.min}`, p.max !== undefined && `max ${p.max}`, p.hidden && "ukryta", p.optional && "opcjonalna", p.showIf && `gdy ${p.showIf.prop}=${JSON.stringify(p.showIf.equals)}`].filter(Boolean).join("; ");
      out.push(`| ${p.name} | ${p.type} | \`${JSON.stringify(p.default)}\` | ${p.category} | ${lim} |`);
    }
  }
  out.push("");
}
console.log(out.join("\n"));
