// Miniaturka gry z obrazka z dysku (wspólne dla studiów gier HTML i Waternelo).

/** obrazek z dysku -> miniaturka 640x360 (JPEG), żeby zmieściła się w limicie serwera */
export async function toThumbnail(dataUrl: string): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error("Nie udało się wczytać obrazka"));
    i.src = dataUrl;
  });
  const c = document.createElement("canvas");
  c.width = 640;
  c.height = 360;
  const ctx = c.getContext("2d")!;
  const k = Math.max(640 / img.width, 360 / img.height);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, 640, 360);
  ctx.drawImage(img, (640 - img.width * k) / 2, (360 - img.height * k) / 2, img.width * k, img.height * k);
  for (const q of [0.85, 0.7, 0.55, 0.4]) {
    const out = c.toDataURL("image/jpeg", q);
    if (out.length < 390_000) return out;
  }
  throw new Error("Obrazek jest za duży na miniaturkę");
}

