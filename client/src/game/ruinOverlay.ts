// Nakładka ekranu na koniec świata w wielkiej walce (oba silniki): czerwona poświata od krawędzi, która rośnie razem
// z piekielnym niebem i pulsuje przy drganiach ziemi. W silniku Babylon (zapasowym) także duże napisy i drganie obrazu,
// bo nie ma tam efektów 3D z Apexa. Bez migania całego ekranu (bezpieczne dla wrażliwych na błyski).
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

export interface RuinOverlay {
  /** poziom: niebo 0..1, pęknięcia 0..1, drgania 0..1 */
  set(sky: number, rift: number, rumble: number): void;
  /** duży napis na środku (Babylon - Apex ma własny w battleMode) */
  banner(text: string, secs: number, color?: string): void;
  /** jednorazowe szarpnięcie obrazu (wybuch blisko) - tylko gdy włączone `shake` */
  kick(k: number): void;
  dispose(): void;
}

export function ruinOverlay(wrap: HTMLElement, opts: { shake?: HTMLCanvasElement } = {}): RuinOverlay {
  const glow = document.createElement("div");
  glow.style.cssText = "position:absolute;inset:0;pointer-events:none;z-index:6;opacity:0;transition:opacity 1.2s ease;background:radial-gradient(ellipse at center, transparent 52%, rgba(150,18,0,.55) 100%)";
  wrap.append(glow);
  let level = 0, rumble = 0, kickAmt = 0, t = 0;
  let timer = 0;
  const canvas = opts.shake ?? null;
  const tick = () => {
    t += 0.06;
    // pulsowanie poświaty (wolne) i drgania obrazu (tylko Babylon)
    const pulse = level > 0 ? 0.85 + 0.15 * Math.sin(t * (1.5 + rumble * 4)) : 0;
    glow.style.opacity = String(Math.min(1, level * pulse));
    if (canvas) {
      const s = rumble * 3 + kickAmt * 10;
      kickAmt *= 0.8;
      canvas.style.transform = s > 0.2 ? `translate(${rnd(-s, s).toFixed(1)}px, ${rnd(-s, s).toFixed(1)}px)` : "";
    }
    if (level <= 0.001 && kickAmt < 0.02) {
      clearInterval(timer);
      timer = 0;
      if (canvas) canvas.style.transform = "";
    }
  };
  const run = () => {
    if (!timer) timer = window.setInterval(tick, 60);
  };
  return {
    set(sky, rift, r) {
      level = Math.max(0, Math.min(1, sky * 0.75 + rift * 0.25));
      rumble = Math.max(0, Math.min(1, r));
      run();
    },
    banner(text, secs, color) {
      const el = document.createElement("div");
      el.className = "battle-banner";
      el.textContent = text.slice(0, 40);
      if (color && /^#[0-9a-fA-F]{6}$/.test(color)) el.style.color = color;
      wrap.append(el);
      requestAnimationFrame(() => el.classList.add("show"));
      setTimeout(() => {
        el.classList.remove("show");
        setTimeout(() => el.remove(), 400);
      }, Math.max(0.5, Math.min(5, secs)) * 1000);
    },
    kick(k) {
      kickAmt = Math.max(kickAmt, Math.min(1.5, k));
      run();
    },
    dispose() {
      clearInterval(timer);
      glow.remove();
      if (canvas) canvas.style.transform = "";
    },
  };
}
