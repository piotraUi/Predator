// Wyrzucanie gracza ze wszystkich pokojów gier (po banie albo na polecenie moderatora).
import { matchMaker } from "colyseus";

export async function kickUserEverywhere(userId: number) {
  const rooms = [...(await matchMaker.query({ name: "world" })), ...(await matchMaker.query({ name: "private" })), ...(await matchMaker.query({ name: "lobby" })), ...(await matchMaker.query({ name: "wn" })), ...(await matchMaker.query({ name: "wnlobby" })), ...(await matchMaker.query({ name: "studiowatch" }))];
  await Promise.all(rooms.map((r) => matchMaker.remoteRoomCall(r.roomId, "kickUser", [userId]).catch(() => {})));
}
