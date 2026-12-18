// Sprawdzanie miniaturki gry: obrazek JPEG/PNG/WebP jako data URL, maks. ~300 KB.
const THUMB_RE = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/;
export const MAX_THUMB = 400_000;

/** poprawna miniaturka albo null; typ sprawdzany też po pierwszych bajtach pliku, nie tylko po nagłówku data URL */
export function parseThumbnail(value: unknown): string | null {
  if (typeof value !== "string" || value.length > MAX_THUMB) return null;
  const m = THUMB_RE.exec(value);
  if (!m) return null;
  const b = Buffer.from(m[2].slice(0, 16), "base64");
  const ok =
    m[1] === "jpeg"
      ? b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
      : m[1] === "png"
        ? b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
        : b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP";
  return ok ? value : null;
}
