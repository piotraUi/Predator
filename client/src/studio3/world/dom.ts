// Małe pomocnicze funkcje DOM dla paneli pakietu 6 (bez zależności od cudzych paneli).
type Attrs = Record<string, string | number | boolean | ((e: Event) => void) | undefined>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...kids: (Node | string | null | undefined | false)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    else if (k === "class") el.className = String(v);
    else if (k === "style") el.setAttribute("style", String(v));
    else if (k === "value") (el as unknown as HTMLInputElement).value = String(v);
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, String(v));
  }
  for (const c of kids) if (c) el.append(c);
  return el;
}

export const css = `
.w6{padding:8px;font-size:12px;color:var(--text,#ddd);display:flex;flex-direction:column;gap:8px;overflow:auto;height:100%;box-sizing:border-box}
.w6 h4{margin:4px 0 2px;font-size:12px;color:var(--muted,#9aa);text-transform:uppercase;letter-spacing:.04em}
.w6 .row{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.w6 label{display:flex;gap:6px;align-items:center;min-width:0}
.w6 label>span{min-width:92px;color:var(--muted,#9aa)}
.w6 input[type=range]{flex:1;min-width:80px}
.w6 input[type=number],.w6 select,.w6 input[type=text]{background:var(--bg3,#222);color:inherit;border:1px solid var(--line,#444);border-radius:4px;padding:5px 6px;min-height:34px;box-sizing:border-box}
.w6 button{background:var(--bg3,#2a2d38);color:inherit;border:1px solid var(--line,#444);border-radius:4px;padding:6px 10px;min-height:38px;cursor:pointer}
.w6 button:hover{background:var(--hover,#353947)}
.w6 button.on{background:var(--accent,#3b82f6);border-color:var(--accent,#3b82f6);color:#fff}
.w6 .list{display:flex;flex-direction:column;gap:2px;max-height:220px;overflow:auto;border:1px solid var(--line,#444);border-radius:4px}
.w6 .item{padding:7px 8px;cursor:pointer;display:flex;justify-content:space-between;gap:6px}
.w6 .item:hover{background:var(--hover,#353947)}
.w6 .item.sel{background:var(--sel,#2b4a7a)}
.w6 .hint{color:var(--muted,#9aa);font-size:11px}
.w6 canvas{width:100%;height:180px;border:1px solid var(--line,#444);border-radius:4px;background:#14161c}
`;

export function injectCss(id: string): () => void {
  if (document.getElementById(id)) return () => {};
  const s = h("style", { id });
  s.textContent = css;
  document.head.append(s);
  return () => s.remove();
}

/** suwak z polem liczbowym */
export function slider(label: string, value: number, min: number, max: number, step: number, onChange: (v: number) => void): HTMLElement {
  const num = h("input", { type: "number", min, max, step, value, style: "width:70px", onChange: (e) => set(Number((e.target as HTMLInputElement).value)) });
  const rng = h("input", { type: "range", min, max, step, value, onInput: (e) => set(Number((e.target as HTMLInputElement).value)) });
  function set(v: number) {
    if (!Number.isFinite(v)) return;
    v = Math.max(min, Math.min(max, v));
    num.value = String(v);
    rng.value = String(v);
    onChange(v);
  }
  return h("label", {}, h("span", {}, label), rng, num);
}

export function select(label: string, options: [string, string][], value: string, onChange: (v: string) => void): HTMLElement {
  const sel = h("select", { onChange: (e) => onChange((e.target as HTMLSelectElement).value) }, ...options.map(([v, t]) => h("option", { value: v, selected: v === value }, t)));
  return h("label", {}, h("span", {}, label), sel);
}
