// Narzędzia MCP silnika 2D (Waternelo): plik po pliku na projekcie otwartym w Studio, sprawdzanie i uruchomienie przez serwer.
// Pakowanie i walidacja ścieżek: shared/wnPackEdit.ts (testy w shared/wnPackEdit.test.ts).
import { WN_DOCS } from "../../../shared/ai/wnDocs.ts";
import { buildPack, deleteFile, listFiles, parsePack, readFile, writeFile } from "../../../shared/wnPackEdit.ts";
import { api } from "../api.ts";

export interface WnMcpHost {
  /** bieżąca paczka projektu (z niezapisanymi zmianami edytora) */
  getPack(): Promise<string>;
  /** podmienia projekt w edytorze i zapisuje go na serwerze */
  setPack(pack: string): Promise<void>;
}

export class WnToolError extends Error {}

/** wynik narzędzia dla okna asystenta: zrzut ekranu (png) trafia do pola image, które asystent dołącza do rozmowy jako obrazek */
export const withImage = (res: unknown): unknown => {
  if (res && typeof res === "object" && typeof (res as { png?: unknown }).png === "string") {
    const { png, ...rest } = res as { png: string } & Record<string, unknown>;
    return { ...rest, image: png };
  }
  return res;
};

export async function handleWnTool(host: WnMcpHost, name: string, args: Record<string, unknown>): Promise<unknown> {
  const str = (k: string) => (typeof args[k] === "string" ? (args[k] as string) : "");
  try {
    if (name === "wn_docs") {
      const topic = str("topic");
      const doc = WN_DOCS[topic];
      if (!doc) throw new WnToolError("Unknown topic. Use overview, format or script.");
      return { topic, text: doc };
    }
    const pack = await host.getPack();
    if (name === "wn_list_files") return { files: listFiles(parsePack(pack)) };
    if (name === "wn_read_file") return readFile(parsePack(pack), str("path"));
    if (name === "wn_write_file") {
      const next = writeFile(parsePack(pack), str("path"), str("content"), args.encoding === "base64" ? "base64" : "utf8");
      await host.setPack(buildPack(next));
      return { ok: true, path: str("path"), note: "Saved. Run wn_check next." };
    }
    if (name === "wn_delete_file") {
      await host.setPack(buildPack(deleteFile(parsePack(pack), str("path"))));
      return { ok: true };
    }
    if (name === "wn_check" || name === "wn_run") {
      return await api.wnTool({
        tool: name === "wn_run" ? "run" : "check",
        pack,
        ...(name === "wn_run" ? { frames: args.frames, inputs: args.inputs, scene: args.scene, screenshot: args.screenshot } : {}),
      });
    }
  } catch (e) {
    if (e instanceof WnToolError) throw e;
    throw new WnToolError((e as Error).message);
  }
  throw new WnToolError("Unknown Waternelo tool " + name);
}
