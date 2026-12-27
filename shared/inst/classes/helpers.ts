// Skróty do opisu właściwości w plikach klas.
import type { PropDef } from "../schema.ts";
import type { JsonValue, Vec3 } from "../value.ts";

type Extra = Partial<Omit<PropDef, "name" | "type" | "default" | "category">>;
const mk = (type: PropDef["type"]) => (name: string, def: JsonValue, category: string, extra: Extra = {}): PropDef => ({ name, type, default: def, category, ...extra });

export const P = {
  bool: mk("bool"),
  int: mk("int"),
  num: mk("number"),
  str: mk("string"),
  text: mk("text"),
  color: mk("color"),
  vec2: mk("vec2"),
  vec3: mk("vec3"),
  udim: mk("udim"),
  udim2: mk("udim2"),
  ref: mk("ref"),
  asset: mk("asset"),
  json: mk("json"),
  strings: mk("strings"),
  enum: (name: string, options: readonly string[], def: string, category: string, extra: Extra = {}): PropDef => ({ name, type: "enum", default: def, category, options, ...extra }),
};

export const V0: Vec3 = [0, 0, 0];
export const ud2 = (xs: number, xo: number, ys: number, yo: number) => ({ X: { Scale: xs, Offset: xo }, Y: { Scale: ys, Offset: yo } });

/** ściany klocka (jak GuiFace w shared/types.ts) */
export const FACES = ["front", "back", "left", "right", "top", "bottom"] as const;
export const PART_SHAPES = ["box", "sphere", "cylinder", "wedge", "cornerwedge", "truss"] as const;
export const MATERIALS = ["plastic", "neon", "glass", "metal"] as const;
