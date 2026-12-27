// Style widoku 3D (pakiet 2 nie edytuje studio3.css cudzego pakietu - wstrzykuje własny arkusz raz).
const CSS = `
.s3v{position:absolute;inset:0;overflow:hidden;background:#000;touch-action:none;user-select:none;-webkit-user-select:none}
.s3v-canvas{position:absolute;inset:0;width:100%;height:100%;display:block;outline:none;touch-action:none}
.s3v-bar{position:absolute;left:8px;top:8px;right:8px;display:flex;gap:6px;flex-wrap:wrap;pointer-events:none;z-index:3}
.s3v-grp{display:flex;gap:2px;align-items:center;background:rgba(28,28,32,.9);border:1px solid var(--line,#3a3a40);border-radius:7px;padding:3px;pointer-events:auto;color:var(--text,#e6e6ea);font-size:12px}
.s3v-btn{min-width:30px;height:28px;padding:0 8px;border:1px solid transparent;border-radius:5px;background:transparent;color:inherit;font:inherit;cursor:pointer;white-space:nowrap}
.s3v-btn:hover{background:var(--hover,#3a3a42)}
.s3v-btn.on{background:var(--sel,#2a5db0);border-color:var(--accent,#4da3ff)}
.s3v-lbl{color:var(--muted,#9d9da1);padding:0 4px}
.s3v-num{width:54px;height:24px;background:var(--bg3,#232327);border:1px solid var(--line,#3a3a40);border-radius:4px;color:inherit;font:inherit;padding:0 4px}
.s3v-phone .s3v-btn{min-width:38px;height:38px}
.s3v-phone .s3v-num{height:34px;width:60px}
.s3v-phone .s3v-bar{flex-wrap:nowrap;overflow-x:auto;pointer-events:auto}
.s3v-menu{position:absolute;top:44px;right:8px;min-width:230px;max-height:calc(100% - 60px);overflow:auto;background:rgba(28,28,32,.97);border:1px solid var(--line,#3a3a40);border-radius:8px;padding:6px;z-index:4;color:var(--text,#e6e6ea);font-size:12px}
.s3v-menu .row{display:flex;align-items:center;gap:6px;padding:4px 6px;border-radius:5px;cursor:pointer}
.s3v-menu .row:hover{background:var(--hover,#3a3a42)}
.s3v-menu .sep{height:1px;background:var(--line,#3a3a40);margin:5px 0}
.s3v-menu .head{color:var(--muted,#9d9da1);padding:4px 6px;font-size:11px;text-transform:uppercase;letter-spacing:.05em}
.s3v-marquee{position:absolute;border:1px solid #4da3ff;background:rgba(77,163,255,.14);pointer-events:none;z-index:2}
.s3v-label{position:absolute;padding:2px 7px;border-radius:4px;background:rgba(10,12,20,.85);color:#fff;font-size:12px;pointer-events:none;z-index:2;white-space:nowrap}
.s3v-msg{position:absolute;inset:0;display:grid;place-items:center;color:var(--muted,#9d9da1);text-align:center;padding:24px}
.s3v-hint{position:absolute;left:10px;bottom:8px;color:rgba(255,255,255,.55);font-size:11px;pointer-events:none;text-shadow:0 1px 2px #000}
`;

export function injectStyle() {
  if (typeof document === "undefined" || document.getElementById("s3v-style")) return;
  const s = document.createElement("style");
  s.id = "s3v-style";
  s.textContent = CSS;
  document.head.append(s);
}
