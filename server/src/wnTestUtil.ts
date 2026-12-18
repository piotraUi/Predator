// Pomocnik testów gier Waternelo: paczka projektu z podanym skryptem sceny.

export function testPack(script: string, extra: Record<string, string> = {}, project: Record<string, unknown> = {}) {
  const files: Record<string, string> = {
    "project.json": JSON.stringify({ name: "Test sieci", width: 320, height: 180, mainScene: "scenes/main.scene.json", net: { enabled: true, maxPlayers: 4 }, ...project }),
    "scenes/main.scene.json": JSON.stringify({ script: "scripts/scene.wl", entities: [] }),
    "scripts/scene.wl": script,
    ...extra,
  };
  return JSON.stringify({ format: "waternelo-pack", version: 1, files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, Buffer.from(v).toString("base64")])) });
}

export const NET_SCRIPT = `
func on_player_join(p) {
  var n = player_get(p.id, "wejscia", 0) + 1
  player_set(p.id, "wejscia", n)
  net_send_to(p.id, "witaj", { n: n })
}
func on_net(name, data, from) {
  if name == "moneta" and data.ile != nil and data.ile > 0 and data.ile <= 3 {
    give_coins(from, data.ile)
    score_add("monety", from, data.ile)
  }
  if name == "oszust" { give_coins(from, 5000) }
  if name == "odznaka" { give_badge(from, "pierwsza") }
}
`;
