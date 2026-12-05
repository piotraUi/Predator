// Import miejsca Robloxa do pliku .pgame:
//   npx tsx scripts/import-rbxlx.ts <miejsce.rbxlx> <folder wyjściowy> [--port <folder>] [--assets <folder>]
// --port: folder z port.json (name, description, skip, rename, tools) i skryptami Predatora
//         *.server.lua / *.client.lua. Domyślnie <folder wyjściowy>/port.
// --assets: pliki nazwane numerem zasobu (np. 12345.png, 67890.ogg). Domyślnie <folder wyjściowy>/assets.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { zstdDecompressSync } from "node:zlib";
import { fileNameFor, GAME_EXT, makeGameFile } from "../shared/gamefile.ts";
import { importPlace } from "../shared/import/rbxlx.ts";
import { luaSyntaxError } from "../shared/scripting/lua.ts";
import type { WorldScript } from "../shared/types.ts";
import { sanitizeWorld } from "../shared/world.ts";

const args = process.argv.slice(2);
const option = (name: string) => {
  const i = args.indexOf(name);
  return i < 0 ? undefined : args.splice(i, 2)[1];
};
const portArg = option("--port");
const assetsArg = option("--assets");
const [input, out] = args;
if (!input || !out) {
  console.error("użycie: npx tsx scripts/import-rbxlx.ts <miejsce.rbxlx> <folder wyjściowy> [--port <folder>] [--assets <folder>]");
  process.exit(1);
}
const portDir = portArg ?? join(out, "port");
const assetsDir = assetsArg ?? join(out, "assets");
mkdirSync(assetsDir, { recursive: true });

const port = existsSync(join(portDir, "port.json")) ? JSON.parse(readFileSync(join(portDir, "port.json"), "utf8")) : {};
const scripts: WorldScript[] = existsSync(portDir)
  ? readdirSync(portDir)
      .filter((f) => f.endsWith(".lua"))
      .sort()
      .map((f, i) => {
        const source = readFileSync(join(portDir, f), "utf8");
        const error = luaSyntaxError(source, f);
        if (error) throw new Error(error);
        const client = f.endsWith(".client.lua");
        return { id: "s" + i, name: f.replace(/(\.client|\.server)?\.lua$/, ""), type: "lua", source, enabled: true, ...(client ? { side: "client" as const } : {}) };
      })
  : [];

const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", ogg: "audio/ogg", mp3: "audio/mpeg", wav: "audio/wav" };
const files = new Map(readdirSync(assetsDir).map((f) => [f.split(".")[0], f]));
const asset = (id: string) => {
  const f = files.get(id);
  const mime = f && MIME[f.split(".").pop()!.toLowerCase()];
  return f && mime ? `data:${mime};base64,${readFileSync(join(assetsDir, f)).toString("base64")}` : undefined;
};

const { data, report } = importPlace(readFileSync(input, "utf8"), {
  scripts,
  asset,
  zstd: (d) => zstdDecompressSync(d),
  skip: (port.skip ?? []).map((s: string) => new RegExp(s)),
  rename: port.rename,
  tools: port.tools,
  clones: port.clones,
});
const world = sanitizeWorld({ ...data, ...port.world });
const name = (port.name ?? basename(input).replace(/\.rbxlx?$/i, "")).slice(0, 40);
const file = join(out, fileNameFor(name, GAME_EXT));
writeFileSync(file, makeGameFile({ name, description: port.description ?? "", maxPlayers: port.maxPlayers ?? 30 }, world));
writeFileSync(join(out, "import-report.json"), JSON.stringify(report, null, 1));
writeFileSync(
  join(out, "potrzebne-zasoby.txt"),
  "# Zasoby Robloxa użyte w grze. Włóż pliki nazwane numerem (png, jpg, ogg, mp3) do folderu assets i uruchom import ponownie.\n" +
    "# Predator pokazuje z nich obrazki GUI; siatki z plików, tekstury klocków i animacje nie są jeszcze obsługiwane.\n" +
    Object.entries(report.assets).map(([id, kinds]) => `${id}\t${kinds.join(", ")}`).join("\n") + "\n",
);
console.log("zapisano", file);
console.log({
  instancje: report.instances,
  klocki: world.parts.length,
  wgRodzaju: report.parts,
  npc: report.npcs.length,
  gui: world.guis?.length ?? 0,
  elementyGui: (world.guis ?? []).reduce((n, g) => n + (g.tree?.length ?? 0), 0),
  elementyPrzedLimitem: report.guis.reduce((n, g) => n + g.nodes, 0),
  narzedzia: report.tools,
  skryptyWPliku: report.scriptsInFile,
  skryptyPredatora: world.scripts.length,
  siatki: report.meshes,
  zasoby: Object.keys(report.assets).length,
  zasobyZnalezione: report.assetsFound,
  pominiete: report.skipped,
  wykluczone: report.excluded,
});
