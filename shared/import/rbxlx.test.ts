// Import pliku .rbxlx - mała, własna próbka.
import assert from "node:assert/strict";
import { test } from "node:test";
import { sanitizeWorld } from "../world.ts";
import { importPlace } from "./rbxlx.ts";

const item = (cls: string, name: string, props = "", kids = "") => `<Item class="${cls}" referent="R${name}"><Properties><string name="Name">${name}</string>${props}</Properties>${kids}</Item>`;
const v3 = (name: string, x: number, y: number, z: number) => `<Vector3 name="${name}"><X>${x}</X><Y>${y}</Y><Z>${z}</Z></Vector3>`;
const cf = (x: number, y: number, z: number) => `<CoordinateFrame name="CFrame"><X>${x}</X><Y>${y}</Y><Z>${z}</Z><R00>1</R00><R01>0</R01><R02>0</R02><R10>0</R10><R11>1</R11><R12>0</R12><R20>0</R20><R21>0</R21><R22>1</R22></CoordinateFrame>`;
const udim2 = `<UDim2 name="Size"><XS>0.5</XS><XO>10</XO><YS>0</YS><YO>40</YO></UDim2>`;

const place = `<roblox version="4">${item("Workspace", "Workspace", "", item("Part", "Sciana", v3("size", 4, 8, 1) + cf(10, 4, 20)) + item("Part", "Tajna", v3("size", 1, 1, 1) + cf(0, 1, 0)))}${item(
  "StarterGui",
  "StarterGui",
  "",
  item("ScreenGui", "Menu", "", item("TextButton", "Graj", udim2 + `<string name="Text">Graj &amp; wygraj</string>`, item("UICorner", "UICorner"))),
)}</roblox>`;

test("import: klocki (oś z odwrócona), GUI z drzewem, pomijanie i zmiana nazw", () => {
  const { data, report } = importPlace(place, { skip: [/Tajna$/], rename: { "Workspace/Sciana": "Mur" } });
  const world = sanitizeWorld(data);
  const wall = world.parts.find((p) => p.name === "Mur")!;
  assert.deepEqual([wall.x, wall.y, wall.z, wall.sx, wall.sy, wall.sz], [10, 4, -20, 4, 8, 1]);
  assert.ok(!world.parts.some((p) => p.name === "Tajna"));
  const tree = world.guis![0].tree!;
  const button = tree.find((n) => n.name === "Graj")!;
  assert.equal(button.props.Text, "Graj & wygraj");
  assert.deepEqual(button.props.Size, { X: { Scale: 0.5, Offset: 10 }, Y: { Scale: 0, Offset: 40 } });
  assert.equal(tree.find((n) => n.cls === "UICorner")!.parent, button.id);
  assert.ok(report.instances >= 6);
});
