// Rig postaci (Rig Builder): Model z częściami ciała + Humanoid (zdrowie, szybkość, zachowanie) + RigJoint (stawy do animacji).
// Cała logika budowy i odwzorowania na stary format (NPC) jest w shared/inst/rig.ts.
import { registerClass } from "../schema.ts";
import { JOINTS } from "../../types.ts";
import { P } from "./helpers.ts";

export const RIG_BEHAVIORS = ["dummy", "idle", "walk", "patrol", "ragdoll"] as const;

registerClass({
  name: "Humanoid",
  extends: "Instance",
  label: "Humanoid",
  icon: "character",
  category: "Obiekty",
  description: "Czyni z Modelu postać (NPC, manekin): zdrowie, szybkość chodu, zachowanie i animacje. W grze Model staje się NPC.",
  allowedParents: ["Model"],
  leaf: true,
  props: [
    P.ref("Character", "", "Postać", { label: "Wygląd (Postać)", description: "Obiekt Postać (CharacterTemplate) z wyglądem; zmiana w edytorze postaci odświeża rig" }),
    P.str("DisplayName", "", "Postać", { label: "Napis nad głową", description: "Puste = bez napisu" }),
    P.enum("Behavior", [...RIG_BEHAVIORS], "dummy", "Zachowanie", {
      label: "Zachowanie",
      description: "dummy = manekin (stoi, można go bić), idle = stoi z animacją, walk = spaceruje wokół miejsca, patrol = chodzi po punktach, ragdoll = bezwładna lalka (w edytorze; w grze zachowuje się jak manekin)",
    }),
    P.num("Health", 100, "Humanoid", { label: "Zdrowie", min: 0, max: 100000, description: "0 = nieśmiertelny" }),
    P.num("WalkSpeed", 8, "Humanoid", { label: "Szybkość chodu", min: 0, max: 60, step: 0.5 }),
    P.num("JumpPower", 50, "Humanoid", { label: "Siła skoku", min: 0, max: 200, description: "Dla skryptów; NPC w grze nie skaczą" }),
    P.num("PatrolRadius", 12, "Zachowanie", { label: "Zasięg spaceru / patrolu", min: 1, max: 200, showIf: { prop: "Behavior", equals: "walk" } }),
    P.json("Waypoints", [], "Zachowanie", { label: "Punkty patrolu [x, z]", description: "Puste = kwadrat wokół miejsca postawienia" }),
    P.num("RespawnTime", 5, "Humanoid", { label: "Powrót po śmierci (s)", min: 0, max: 600 }),
    P.ref("IdleAnim", "", "Animacje", { label: "Animacja stania", description: "Obiekt Animacja" }),
    P.ref("WalkAnim", "", "Animacje", { label: "Animacja chodzenia", description: "Obiekt Animacja" }),
  ],
});

registerClass({
  name: "RigJoint",
  extends: "Instance",
  label: "Staw postaci",
  icon: "weld",
  category: "Obiekty",
  description: "Staw rigu: łączy dwie części ciała i nazywa staw, który ruszają animacje (głowa, tułów, ręce, nogi)",
  allowedParents: ["Model"],
  leaf: true,
  props: [
    P.enum("Joint", [...JOINTS], "torso", "Staw", { label: "Staw animacji" }),
    P.ref("Part0", "", "Staw", { label: "Część główna" }),
    P.ref("Part1", "", "Staw", { label: "Część poruszana" }),
    P.vec3("Pivot", [0, 0, 0], "Staw", { label: "Punkt obrotu (względem postaci)", step: 0.05 }),
  ],
});
