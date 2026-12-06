// Przyrządy samolotu na ekranie pilota (silnik dokłada je sam, gdy gracz siedzi w samolocie):
// prędkościomierz z zaznaczoną prędkością startu, sztuczny horyzont, wysokościomierz z wariometrem,
// dźwignia gazu i ostrzeżenia (przeciągnięcie, za nisko). Działa na telefonie i na komputerze.
import { FLIGHT, KMH, type FlightState } from "../../../shared/flight.ts";
import { h } from "../ui/dom.ts";

const DEG = 180 / Math.PI;
/** pasek prędkości: pełny przy tej wartości (km/h) */
const SPEED_SCALE = FLIGHT.maxSpeed * KMH * 1.15;

export class FlightHud {
  readonly el: HTMLElement;
  private speedVal: HTMLElement;
  private speedFill: HTMLElement;
  private altVal: HTMLElement;
  private vario: HTMLElement;
  private gasFill: HTMLElement;
  private gasVal: HTMLElement;
  private horizon: HTMLElement;
  private warn: HTMLElement;
  private state: HTMLElement;
  private acc = 1;

  constructor(parent: HTMLElement, touch: boolean) {
    const rotateMark = h("div", { class: "fh-mark", title: "prędkość startu" });
    rotateMark.style.left = ((FLIGHT.rotateSpeed * KMH) / SPEED_SCALE) * 100 + "%";
    const stallMark = h("div", { class: "fh-mark stall", title: "przeciągnięcie" });
    stallMark.style.left = ((FLIGHT.stallSpeed * KMH) / SPEED_SCALE) * 100 + "%";
    this.speedVal = h("b", null, "0");
    this.speedFill = h("div", { class: "fh-fill" });
    this.altVal = h("b", null, "0");
    this.vario = h("span", { class: "fh-vario" }, "");
    this.gasFill = h("div", { class: "fh-gas-fill" });
    this.gasVal = h("b", null, "0%");
    this.horizon = h("div", { class: "fh-horizon" }, h("div", { class: "fh-sky" }), h("div", { class: "fh-ground" }));
    this.warn = h("div", { class: "fh-warn hidden" }, "");
    this.state = h("div", { class: "fh-state" }, "Na ziemi");
    const keys = touch
      ? "Joystick: ↕ nos, ↔ skręt · ▲▼ GAZ"
      : "W/S gaz · A/D skręt · ↑/↓ nos · Spacja hamulec";
    this.el = h(
      "div",
      { class: "flight-hud hidden" },
      this.warn,
      h(
        "div",
        { class: "fh-row" },
        h("div", { class: "fh-box fh-speed" }, h("span", { class: "fh-label" }, "PRĘDKOŚĆ"), h("div", { class: "fh-num" }, this.speedVal, h("small", null, " km/h")), h("div", { class: "fh-bar" }, this.speedFill, stallMark, rotateMark)),
        h("div", { class: "fh-att" }, this.horizon, h("div", { class: "fh-plane" }), this.state),
        h("div", { class: "fh-box fh-alt" }, h("span", { class: "fh-label" }, "WYSOKOŚĆ"), h("div", { class: "fh-num" }, this.altVal, h("small", null, " m")), this.vario),
        h("div", { class: "fh-gas" }, h("span", { class: "fh-label" }, "GAZ"), h("div", { class: "fh-gas-bar" }, this.gasFill), this.gasVal),
      ),
      h("div", { class: "fh-keys" }, keys),
    );
    parent.append(this.el);
  }

  show(on: boolean) {
    this.el.classList.toggle("hidden", !on);
    this.acc = 1;
  }

  /** agl = wysokość nad ziemią (m); odświeża ok. 15 razy na sekundę */
  update(fl: FlightState, agl: number | null, dt: number) {
    this.acc += dt;
    if (this.acc < 1 / 15) return;
    this.acc = 0;
    const kmh = Math.round(fl.speed * KMH);
    this.speedVal.textContent = String(kmh);
    this.speedFill.style.width = Math.min(100, (kmh / SPEED_SCALE) * 100) + "%";
    this.speedFill.classList.toggle("ready", fl.speed >= FLIGHT.rotateSpeed);
    const alt = Math.max(0, Math.round(agl ?? 0));
    this.altVal.textContent = String(alt);
    const climb = Math.round(fl.climb);
    this.vario.textContent = Math.abs(climb) < 1 ? "→ poziomo" : climb > 0 ? `↑ ${climb} m/s` : `↓ ${-climb} m/s`;
    this.vario.classList.toggle("down", climb < -10);
    const gas = Math.round(fl.throttle * 100);
    this.gasFill.style.height = gas + "%";
    this.gasVal.textContent = gas + "%";
    // sztuczny horyzont: przechył obraca, pochylenie przesuwa linię horyzontu
    const shift = Math.max(-40, Math.min(40, fl.pitch * DEG * 1.2));
    this.horizon.style.transform = `rotate(${(-fl.roll * DEG).toFixed(1)}deg) translateY(${shift.toFixed(1)}%)`;
    this.state.textContent = !fl.airborne ? (fl.speed < 1 ? "Na ziemi" : fl.speed >= FLIGHT.rotateSpeed ? "Podnieś nos!" : "Rozbieg") : fl.climb > 2 ? "Wznoszenie" : fl.climb < -2 ? "Zniżanie" : "Lot poziomy";
    let warn = "";
    if (fl.stall) warn = "⚠ PRZECIĄGNIĘCIE! Opuść nos i dodaj gazu";
    else if (fl.airborne && agl !== null && agl < 25 && fl.climb < -12) warn = "⚠ ZA SZYBKO W DÓŁ! Podnieś nos";
    else if (fl.airborne && Math.abs(fl.roll) > 0.5 && agl !== null && agl < 12) warn = "⚠ Wyrównaj skrzydła przed lądowaniem";
    this.warn.textContent = warn;
    this.warn.classList.toggle("hidden", !warn);
  }

  dispose() {
    this.el.remove();
  }
}
