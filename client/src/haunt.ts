// Efekty bota GutoKid (horror-żart): zakłócenie ekranu, wyrzucenie z Predatora i krwawa wersja aplikacji.
// Serwer wysyła wiadomość "haunt" do gry (patrz game/launch.ts); tu jest tylko to, co widać na ekranie.

/** krótki szum jak z zepsutego telewizora (cicho, gdy przeglądarka nie pozwala na dźwięk) */
function staticNoise(seconds: number) {
  try {
    const ac = new AudioContext();
    const len = Math.max(1, Math.floor(ac.sampleRate * seconds));
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (Math.random() < 0.15 ? 1 : 0.25);
    const src = ac.createBufferSource();
    src.buffer = buf;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.12, ac.currentTime);
    g.gain.linearRampToValueAtTime(0.0001, ac.currentTime + seconds);
    src.connect(g).connect(ac.destination);
    src.start();
    setTimeout(() => ac.close().catch(() => {}), seconds * 1000 + 300);
  } catch {
    /* brak audio */
  }
}

/** zakłócenie ekranu: kolorowe paski, drżenie i szum; blokuje klikanie na czas trwania */
export function glitch(ms: number, hold = false): Promise<void> {
  const el = document.createElement("div");
  el.className = "haunt-glitch";
  document.body.append(el);
  document.documentElement.classList.add("haunt-shake");
  staticNoise(Math.min(ms, 3500) / 1000);
  const colors = ["#ff0030", "#00e5ff", "#ffffff", "#111", "#ff00c8", "#39ff14"];
  const timer = setInterval(() => {
    el.replaceChildren();
    for (let i = 0; i < 4 + Math.floor(Math.random() * 7); i++) {
      const bar = document.createElement("div");
      bar.className = "haunt-bar";
      bar.style.top = Math.random() * 100 + "%";
      bar.style.height = 1 + Math.random() * 12 + "%";
      bar.style.left = Math.random() * 30 - 15 + "%";
      bar.style.background = colors[Math.floor(Math.random() * colors.length)];
      bar.style.opacity = String(0.35 + Math.random() * 0.6);
      el.append(bar);
    }
  }, 70);
  return new Promise((resolve) =>
    setTimeout(() => {
      clearInterval(timer);
      document.documentElement.classList.remove("haunt-shake");
      if (!hold) el.remove();
      resolve();
    }, ms),
  );
}

/** wyrzucenie z Predatora: zakłócenie, czarny ekran z napisem, potem wylogowanie (robi to `done`) */
export async function hauntKick(done: () => void) {
  await glitch(3000, true);
  document.querySelector(".haunt-glitch")?.remove();
  const black = document.createElement("div");
  black.className = "haunt-black";
  black.innerHTML = "<b>Zostałeś wyrzucony z Predatora.</b><span>GutoKid</span>";
  document.body.append(black);
  setTimeout(done, 2800);
}

/** krwawa wersja Predatora (do pierwszej gry po wyrzuceniu) */
export function setBlood(on: boolean) {
  const root = document.documentElement;
  if (root.classList.contains("blood") === on) return;
  root.classList.toggle("blood", on);
  document.querySelectorAll(".blood-drips, .blood-vignette").forEach((e) => e.remove());
  if (!on) return;
  for (const cls of ["blood-vignette", "blood-drips"]) {
    const e = document.createElement("div");
    e.className = cls;
    document.body.append(e);
  }
}
