# Modele jedzenia i naczyĹ„ do gry "Mukbang" - modelowanie proceduralne w Blenderze (bpy + bmesh), bez pobierania czegokolwiek.
#
# Uruchom (osobny Blender w tle, nie rusza otwartych plikĂłw .blend):
#   blender --background --factory-startup --python scripts/blender/mukbang_food.py -- assets/mukbang [podglad.png] [okladka.jpg]
#
# KaĹĽdy model to jeden obiekt z materiaĹ‚ami (kolor = Base Color w Principled BSDF), zapisany jako OBJ + MTL
# (natywny eksporter Blendera). Potem `npx tsx scripts/mukbang-meshes.ts` zamienia je na siatki gry (shared/meshes.ts).
# UkĹ‚ad: Blender Z = gĂłra, przĂłd modelu = -Y (eksport OBJ: Y w gĂłrÄ™, przĂłd -Z - tak jak w grze).
import bpy
import bmesh
import math
import os
import random
import sys

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = os.path.abspath(argv[0] if argv else "assets/mukbang")
PREVIEW = argv[1] if len(argv) > 1 else ""
COVER = argv[2] if len(argv) > 2 else ""
os.makedirs(OUT, exist_ok=True)

# pusta scena (factory-startup ma kostkÄ™, kamerÄ™ i Ĺ›wiatĹ‚o)
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o, do_unlink=True)
for m in list(bpy.data.meshes):
    bpy.data.meshes.remove(m)

scene = bpy.context.scene
TAU = math.pi * 2


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


_mats = {}


def mat(hex_color):
    """materiaĹ‚ o kolorze #rrggbb (kolor wybrany jak w prĂłbniku Blendera - sRGB)"""
    if hex_color in _mats:
        return _mats[hex_color]
    h = hex_color.lstrip("#")
    rgb = [srgb_to_linear(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4)]
    m = bpy.data.materials.new("c_" + h)
    try:
        m.use_nodes = True
    except Exception:
        pass
    m.diffuse_color = (*rgb, 1)
    if m.node_tree:
        bsdf = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf:
            bsdf.inputs["Base Color"].default_value = (*rgb, 1)
            bsdf.inputs["Roughness"].default_value = 0.55
    _mats[hex_color] = m
    return m


# ---------- budowanie: kaĹĽda bryĹ‚a to osobny obiekt, na koĹ„cu Ĺ‚Ä…czone w jeden model ----------
_parts = []


def finish(obj, color):
    obj.data.materials.clear()
    obj.data.materials.append(mat(color))
    _parts.append(obj)
    return obj


def from_bmesh(bm, color, name="p"):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    scene.collection.objects.link(obj)
    return finish(obj, color)


def place(obj, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    obj.location = loc
    obj.rotation_euler = [math.radians(a) for a in rot]
    obj.scale = scale
    return obj


def cyl(r, h, color, loc=(0, 0, 0), rot=(0, 0, 0), seg=16, r2=None, scale=(1, 1, 1)):
    """walec / stoĹĽek Ĺ›ciety stojÄ…cy na z = loc.z (dĂłĹ‚)"""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=h)
    bmesh.ops.translate(bm, verts=bm.verts, vec=(0, 0, h / 2))
    return place(from_bmesh(bm, color), loc, rot, scale)


def ball(r, color, loc=(0, 0, 0), scale=(1, 1, 1), seg=10, rings=6, rot=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=r)
    return place(from_bmesh(bm, color), loc, rot, scale)


def ico(r, color, loc=(0, 0, 0), scale=(1, 1, 1), sub=1, rot=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
    return place(from_bmesh(bm, color), loc, rot, scale)


def box(sx, sy, sz, color, loc=(0, 0, 0), rot=(0, 0, 0)):
    """prostopadĹ‚oĹ›cian o Ĺ›rodku w loc"""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
    return place(from_bmesh(bm, color), loc, rot)


def torus(R, r, color, loc=(0, 0, 0), rot=(0, 0, 0), seg=20, rseg=8, scale=(1, 1, 1), keep=None):
    """torus w pĹ‚aszczyĹşnie XY; keep(x, y, z) -> False usuwa wierzchoĹ‚ek (np. tylko gĂłrna poĹ‚owa lukru)"""
    bm = bmesh.new()
    rings = []
    for i in range(seg):
        a = TAU * i / seg
        ring = []
        for j in range(rseg):
            b = TAU * j / rseg
            d = R + r * math.cos(b)
            ring.append(bm.verts.new((d * math.cos(a), d * math.sin(a), r * math.sin(b))))
        rings.append(ring)
    for i in range(seg):
        for j in range(rseg):
            a, b = rings[i], rings[(i + 1) % seg]
            bm.faces.new((a[j], b[j], b[(j + 1) % rseg], a[(j + 1) % rseg]))
    if keep:
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not keep(*v.co)], context="VERTS")
    return place(from_bmesh(bm, color), loc, rot, scale)


def lathe(profile, color, loc=(0, 0, 0), seg=20, colors=None, scale=(1, 1, 1)):
    """bryĹ‚a obrotowa z profilu [(promieĹ„, wysokoĹ›Ä‡), ...] (promieĹ„ 0 = punkt na osi);
    colors[k] = kolor pasa miÄ™dzy punktem k i k+1 (miski z obwĂłdkÄ…, kubki w paski)"""
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        if r <= 1e-6:
            rings.append([bm.verts.new((0, 0, z))])
        else:
            rings.append([bm.verts.new((r * math.cos(TAU * i / seg), r * math.sin(TAU * i / seg), z)) for i in range(seg)])
    band_faces = []
    for k in range(len(rings) - 1):
        a, b = rings[k], rings[k + 1]
        faces = []
        for i in range(seg):
            i2 = (i + 1) % seg
            if len(a) == 1 and len(b) == 1:
                continue
            if len(a) == 1:
                faces.append(bm.faces.new((a[0], b[i], b[i2])))
            elif len(b) == 1:
                faces.append(bm.faces.new((a[i], b[0], a[i2])))
            else:
                faces.append(bm.faces.new((a[i], b[i], b[i2], a[i2])))
        band_faces.append(faces)
    bm.normal_update()
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    obj = place(from_bmesh(bm, color), loc, (0, 0, 0), scale)
    if colors:
        # pasy w innych kolorach: kolejne materiaĹ‚y i indeksy Ĺ›cian
        for c in sorted(set(colors) - {color}):
            obj.data.materials.append(mat(c))
        names = [m.name for m in obj.data.materials]
        polys = obj.data.polygons
        idx = 0
        for k, faces in enumerate(band_faces):
            c = colors[k] if k < len(colors) and colors[k] else color
            for _ in faces:
                polys[idx].material_index = names.index(mat(c).name)
                idx += 1
    return obj


def stripes(obj, color, every=2):
    """co druga Ĺ›ciana boczna w innym kolorze (paski na kubku / kartoniku)"""
    obj.data.materials.append(mat(color))
    k = len(obj.data.materials) - 1
    for p in obj.data.polygons:
        if abs(p.normal.z) < 0.5 and p.index % every == 0:
            p.material_index = k
    return obj


def wavy(obj, amp, freq=6, axis=2):
    """faluje wierzchoĹ‚ki na brzegu (saĹ‚ata)"""
    for v in obj.data.vertices:
        r = math.hypot(v.co.x, v.co.y)
        if r > 1e-4:
            a = math.atan2(v.co.y, v.co.x)
            v.co[axis] += amp * math.sin(a * freq)
    return obj


def build(name):
    """Ĺ‚Ä…czy zebrane bryĹ‚y w jeden obiekt modelu"""
    global _parts
    objs = [o for o in _parts]
    _parts = []
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if len(objs) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = name
    obj.data.name = name
    # sklejone kopie materiaĹ‚Ăłw i nieuĹĽywane sloty
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.quads_convert_to_tris()
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.material_slot_remove_unused()
    return obj


rng = random.Random(7)
MODELS = []


def model(fn):
    MODELS.append(fn)
    return fn


# ================= JEDZENIE =================
BUN, BUN_TOP, SEED = "#d9963f", "#e3a552", "#fff3d0"


def dome(r, h, color, loc=(0, 0, 0), seg=16, rings=5):
    prof = [(r * math.cos(math.pi / 2 * k / rings), h * math.sin(math.pi / 2 * k / rings)) for k in range(rings + 1)]
    prof[-1] = (0, h)
    return lathe([(0, 0)] + prof, color, loc, seg)


@model
def burger():
    cyl(0.48, 0.16, BUN, r2=0.5)
    cyl(0.53, 0.15, "#5a3418", loc=(0, 0, 0.16), seg=18)
    wavy(cyl(0.56, 0.04, "#5dbb46", loc=(0, 0, 0.31), seg=24), 0.025, 7)
    cyl(0.44, 0.05, "#e53935", loc=(0, 0, 0.35), seg=14)
    box(0.74, 0.74, 0.03, "#ffc928", loc=(0, 0, 0.415), rot=(0, 0, 45))
    dome(0.52, 0.36, BUN_TOP, loc=(0, 0, 0.43))
    for i in range(9):
        a = i * 2.4
        rr = 0.12 + 0.28 * ((i * 37) % 10) / 10
        z = 0.43 + 0.36 * math.sqrt(max(0, 1 - (rr / 0.52) ** 2)) + 0.005
        box(0.06, 0.03, 0.02, SEED, loc=(rr * math.cos(a), rr * math.sin(a), z), rot=(0, 0, math.degrees(a)))
    return build("burger")


@model
def pizza():
    cyl(0.5, 0.05, "#e8b86d", seg=24)
    cyl(0.45, 0.02, "#f6c945", loc=(0, 0, 0.05), seg=24)
    torus(0.465, 0.045, "#d08a3a", loc=(0, 0, 0.06), seg=24, rseg=6)
    for i in range(9):
        a = i * TAU / 7 + (0.3 if i >= 7 else 0)
        rr = 0.27 if i < 7 else 0.09
        cyl(0.075, 0.02, "#b3261e", loc=(rr * math.cos(a + i), rr * math.sin(a + i), 0.065), seg=10)
    for i in range(6):
        a = i * TAU / 6 + 0.5
        box(0.06, 0.04, 0.012, "#2e8b3a", loc=(0.36 * math.cos(a), 0.36 * math.sin(a), 0.075), rot=(0, 0, i * 40))
    # naciÄ™cia na kawaĹ‚ki
    for i in range(4):
        box(0.9, 0.012, 0.006, "#c99a3c", loc=(0, 0, 0.073), rot=(0, 0, i * 45))
    return build("pizza")


@model
def pizza_slice():
    ang = math.radians(42)
    R = 0.8
    n = 6
    bm = bmesh.new()
    pts = [(0, 0)] + [(R * math.sin(-ang / 2 + ang * k / n), R * math.cos(-ang / 2 + ang * k / n)) for k in range(n + 1)]
    bot = [bm.verts.new((x, y - 0.4, 0)) for x, y in pts]
    top = [bm.verts.new((x, y - 0.4, 0.05)) for x, y in pts]
    bm.faces.new(list(reversed(bot)))
    bm.faces.new(top)
    for i in range(len(pts)):
        j = (i + 1) % len(pts)
        bm.faces.new((bot[i], bot[j], top[j], top[i]))
    from_bmesh(bm, "#e8b86d")
    # ser (trochÄ™ mniejszy trĂłjkÄ…t) i kapiÄ…cy ser
    bm = bmesh.new()
    s = 0.9
    top2 = [bm.verts.new((x * s, y * s - 0.38, 0.065)) for x, y in pts]
    bot2 = [bm.verts.new((x * s, y * s - 0.38, 0.05)) for x, y in pts]
    bm.faces.new(top2)
    bm.faces.new(list(reversed(bot2)))
    for i in range(len(pts)):
        j = (i + 1) % len(pts)
        bm.faces.new((bot2[i], bot2[j], top2[j], top2[i]))
    from_bmesh(bm, "#f6c945")
    # brzeg: Ĺ‚uk z walcĂłw
    for k in range(n):
        a0, a1 = -ang / 2 + ang * k / n, -ang / 2 + ang * (k + 1) / n
        am = (a0 + a1) / 2
        L = 2 * R * math.sin((a1 - a0) / 2) + 0.03
        cyl(0.05, L, "#d08a3a", loc=(R * math.sin(am) - math.cos(am) * L / 2 * 0, R * math.cos(am) - 0.4, 0.05), rot=(0, 90, -math.degrees(am)), seg=8)
    for x, y in [(0, 0.12), (-0.09, 0.32), (0.08, 0.28)]:
        cyl(0.06, 0.02, "#b3261e", loc=(x, y - 0.4 + 0.05, 0.065), seg=10)
    obj = build("pizza_slice")
    return obj


@model
def fries():
    # kartonik: Ĺ›ciÄ™ty "stoĹĽek" o 4 bokach
    o = cyl(0.25, 0.55, "#d62828", seg=4, r2=0.36, rot=(0, 0, 45), scale=(1, 0.6, 1))
    box(0.2, 0.02, 0.16, "#ffd23f", loc=(0, -0.2, 0.3))
    for i in range(16):
        x = -0.2 + 0.4 * ((i * 7) % 16) / 15
        y = -0.08 + 0.16 * ((i * 5) % 7) / 6
        h = 0.45 + 0.15 * ((i * 3) % 5) / 4
        tilt = (-12 + (i * 13) % 25, -10 + (i * 7) % 21, 0)
        box(0.055, 0.055, h, "#f6c143" if i % 3 else "#ffd25a", loc=(x, y, 0.35 + h / 2 - 0.12), rot=tilt)
    return build("fries")


@model
def hotdog():
    for s in (-1, 1):
        ball(0.5, BUN, loc=(0, s * 0.11, 0.14), scale=(1, 0.26, 0.28), seg=14, rings=7)
    ball(0.55, "#b5532a", loc=(0, 0, 0.22), scale=(1, 0.16, 0.16), seg=14, rings=6)
    # musztarda zygzakiem
    for i in range(8):
        x = -0.38 + i * 0.11
        box(0.13, 0.025, 0.02, "#ffd400", loc=(x, 0, 0.31), rot=(0, 0, 50 if i % 2 else -50))
    return build("hotdog")


BOWL_RED, WHITE = "#c62828", "#fafafa"


def bowl(r=0.5, h=0.38, outer=BOWL_RED, inner=WHITE, seg=24):
    prof = [(0, 0), (r * 0.5, 0), (r * 0.9, h * 0.62), (r, h), (r * 0.94, h), (r * 0.84, h * 0.66), (r * 0.46, h * 0.1), (0, h * 0.1)]
    return lathe(prof, outer, seg=seg, colors=[outer, outer, outer, WHITE, inner, inner, inner])


@model
def ramen():
    bowl()
    cyl(0.46, 0.02, "#e0a050", loc=(0, 0, 0.3), seg=24)
    # makaron: pÄ™tle
    for i in range(7):
        a = i * TAU / 7
        torus(0.1, 0.016, "#f3d36b", loc=(0.17 * math.cos(a), 0.17 * math.sin(a), 0.325), rot=(80, 0, math.degrees(a)), seg=10, rseg=4, scale=(1.6, 1, 1))
    # jajko (poĹ‚Ăłwki) z ĹĽĂłĹ‚tkiem
    for x in (-0.2, -0.05):
        ball(0.08, WHITE, loc=(x, 0.2, 0.33), scale=(1.2, 1, 0.45), seg=10, rings=5)
        cyl(0.045, 0.012, "#ff9f1c", loc=(x, 0.2, 0.36), seg=10)
    cyl(0.11, 0.03, "#e7a48a", loc=(0.2, 0.15, 0.32), seg=12, rot=(12, 0, 0))
    cyl(0.07, 0.033, "#f8d7c8", loc=(0.2, 0.15, 0.32), seg=12, rot=(12, 0, 0))
    box(0.2, 0.015, 0.22, "#1f3d2b", loc=(0.05, 0.34, 0.4), rot=(-15, 0, 0))
    for i in range(8):
        a = i * 0.9
        cyl(0.022, 0.015, "#6ab04c", loc=(0.1 * math.cos(a) - 0.05, 0.1 * math.sin(a) - 0.2, 0.33), seg=6)
    # paĹ‚eczki
    for dx in (-0.03, 0.03):
        cyl(0.014, 1.0, "#c89a5a", loc=(-0.45, -0.1 + dx, 0.44), rot=(0, 92, 8), seg=6)
    return build("ramen")


@model
def sushi():
    box(1.0, 0.46, 0.05, "#b9824a", loc=(0, 0, 0.08))
    for x in (-0.38, 0.38):
        box(0.06, 0.4, 0.06, "#8d5a2b", loc=(x, 0, 0.03))
    # nigiri: ryĹĽ + Ĺ‚osoĹ› z paskami
    for i, x in enumerate((-0.33, -0.13)):
        ball(0.1, WHITE, loc=(x, -0.08, 0.15), scale=(0.75, 1.5, 0.6), seg=10, rings=5)
        ball(0.1, "#ff8a50" if i == 0 else "#e74c3c", loc=(x, -0.08, 0.2), scale=(0.85, 1.75, 0.28), seg=10, rings=5)
    # maki
    for i, (x, y) in enumerate([(0.08, -0.08), (0.26, -0.08), (0.08, 0.12), (0.26, 0.12)]):
        cyl(0.08, 0.1, "#1b2a1f", loc=(x, y, 0.105), seg=12)
        cyl(0.065, 0.005, WHITE, loc=(x, y, 0.205), seg=12)
        cyl(0.028, 0.008, "#ff8a50" if i % 2 else "#3cb371", loc=(x, y, 0.205), seg=8)
    ico(0.05, "#8bc34a", loc=(-0.32, 0.14, 0.13), scale=(1, 1, 0.8))
    for k in range(3):
        ball(0.05, "#f7a1b5", loc=(-0.18 + k * 0.025, 0.14, 0.12 + k * 0.012), scale=(1, 0.7, 0.25), seg=8, rings=4)
    return build("sushi")


def plate(r=0.5, color=WHITE, rim="#7ec8e3", seg=24):
    prof = [(0, 0), (r * 0.62, 0), (r, r * 0.12), (r * 0.97, r * 0.15), (r * 0.62, r * 0.05), (0, r * 0.05)]
    return lathe(prof, color, seg=seg, colors=[color, color, rim, color, color])


@model
def spaghetti():
    plate()
    for i in range(12):
        a = i * 2.3
        rr = 0.12 * ((i * 7) % 5) / 4
        torus(0.13 + 0.04 * (i % 3), 0.014, "#f2d16b", loc=(rr * math.cos(a), rr * math.sin(a), 0.06 + 0.02 * (i % 4)), rot=(rng.uniform(-25, 25), rng.uniform(-25, 25), i * 30), seg=12, rseg=4)
    ball(0.17, "#c62828", loc=(0, 0, 0.11), scale=(1, 1, 0.35), seg=12, rings=5)
    for a in (0.4, 2.5, 4.6):
        ball(0.06, "#6d3b1f", loc=(0.1 * math.cos(a), 0.1 * math.sin(a), 0.15), seg=8, rings=5)
    for i in range(6):
        box(0.03, 0.02, 0.01, "#4caf50", loc=(0.08 * math.cos(i), 0.08 * math.sin(i), 0.2), rot=(0, 0, i * 50))
    return build("spaghetti")


@model
def kebab():
    # zawijany kebab w papierze: tortilla, papier z czerwonym paskiem, nadzienie wystajÄ…ce z gĂłry
    cyl(0.17, 0.7, "#f1d9a8", seg=14, r2=0.2)
    cyl(0.18, 0.38, WHITE, seg=14, r2=0.205)
    cyl(0.185, 0.06, "#d62828", loc=(0, 0, 0.3), seg=14, r2=0.207)
    for i in range(14):
        a = i * 2.4
        rr = 0.12 * ((i * 3) % 4) / 3
        c = ["#8d4e2a", "#6ab04c", "#e53935", "#8d4e2a", "#f5f5dc"][i % 5]
        ico(0.06, c, loc=(rr * math.cos(a), rr * math.sin(a), 0.7 + 0.03 * (i % 3)), scale=(1, 1, 0.7))
    return build("kebab")


@model
def chicken():
    # kubeĹ‚ek w paski z trzema udkami
    o = lathe([(0, 0), (0.3, 0), (0.4, 0.5), (0.38, 0.5), (0.28, 0.03), (0, 0.03)], "#d62828", seg=16)
    stripes(o, WHITE)
    for i, (x, y, tx, ty) in enumerate([(-0.12, 0.05, -25, 10), (0.13, 0.04, 20, 15), (0, -0.12, 0, -22)]):
        ball(0.2, "#c8772e", loc=(x, y, 0.55), scale=(0.75, 0.75, 1.15), rot=(tx, ty, 0), seg=10, rings=6)
        dx, dy = math.sin(math.radians(ty)) * 0.27, -math.sin(math.radians(tx)) * 0.27
        cyl(0.03, 0.18, WHITE, loc=(x + dx * 0.9, y + dy * 0.9, 0.72), rot=(tx, ty, 0), seg=6)
        ball(0.045, WHITE, loc=(x + dx * 1.35, y + dy * 1.35, 0.9), seg=6, rings=4)
    return build("chicken")


@model
def tacos():
    for k, off in enumerate((-0.2, 0.2)):
        bm = bmesh.new()
        n = 10
        rows = []
        for yy in (-0.33, 0.33):
            ring = []
            for i in range(n + 1):
                a = math.pi * i / n
                for rr in (0.25, 0.22):
                    pass
                ring.append((math.cos(a), math.sin(a)))
            rows.append((yy, ring))
        # pĂłĹ‚rurka z gruboĹ›ciÄ… (zewnÄ™trzna i wewnÄ™trzna powierzchnia)
        V = {}
        for side, rr in (("o", 0.25), ("i", 0.225)):
            for yi, (yy, ring) in enumerate(rows):
                for i, (c, s) in enumerate(ring):
                    V[side, yi, i] = bm.verts.new((rr * c, yy, 0.27 - rr * s))
        for i in range(n):
            bm.faces.new((V["o", 0, i], V["o", 0, i + 1], V["o", 1, i + 1], V["o", 1, i]))
            bm.faces.new((V["i", 0, i], V["i", 1, i], V["i", 1, i + 1], V["i", 0, i + 1]))
            for yi in (0, 1):
                bm.faces.new((V["o", yi, i], V["i", yi, i], V["i", yi, i + 1], V["o", yi, i + 1]))
        for yi in (0, 1):
            for i in (0, n):
                pass
        for i in (0, n):
            bm.faces.new((V["o", 0, i], V["o", 1, i], V["i", 1, i], V["i", 0, i]))
        bm.normal_update()
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        place(from_bmesh(bm, "#f1c04a"), (off, 0, 0), (0, 0, 0))
        for i in range(12):
            c = ["#8d4e2a", "#6ab04c", "#e53935", "#ffd23f"][i % 4]
            box(0.09, 0.08, 0.07, c, loc=(off + 0.11 * ((i * 5) % 3 - 1), -0.25 + 0.5 * (i / 11), 0.24 + 0.03 * (i % 2)), rot=(i * 17, i * 31, i * 23))
    return build("tacos")


@model
def cake():
    plate(0.58, WHITE, "#f1c0e8")
    cyl(0.45, 0.2, "#f8a5c2", loc=(0, 0, 0.03), seg=24)
    cyl(0.455, 0.03, "#fff5f8", loc=(0, 0, 0.13), seg=24)
    cyl(0.45, 0.17, "#f8a5c2", loc=(0, 0, 0.16), seg=24)
    torus(0.44, 0.035, "#7b4a2a", loc=(0, 0, 0.33), seg=24, rseg=6)
    cyl(0.44, 0.02, "#fff5f8", loc=(0, 0, 0.33), seg=24)
    for i in range(12):
        a = i * TAU / 12
        ball(0.055, WHITE, loc=(0.37 * math.cos(a), 0.37 * math.sin(a), 0.375), scale=(1, 1, 0.8), seg=8, rings=4)
    for i in range(5):
        a = i * TAU / 5 + 0.3
        ball(0.05, "#e0245e", loc=(0.18 * math.cos(a), 0.18 * math.sin(a), 0.39), scale=(1, 1, 1.25), seg=8, rings=5)
    cyl(0.025, 0.2, "#4fc3f7", loc=(0, 0, 0.35), seg=8)
    ball(0.03, "#ffb300", loc=(0, 0, 0.58), scale=(1, 1, 1.6), seg=6, rings=4)
    return build("cake")


@model
def icecream():
    cyl(0.01, 0.5, "#e0a85a", seg=12, r2=0.17)
    torus(0.165, 0.03, "#c98b3f", loc=(0, 0, 0.5), seg=12, rseg=5)
    ball(0.18, "#ff9ec4", loc=(0, 0, 0.6), seg=12, rings=7)
    ball(0.16, "#9be3c3", loc=(0, 0, 0.82), seg=12, rings=7)
    ball(0.13, "#7b4a2a", loc=(0, 0, 1.0), seg=12, rings=6)
    ball(0.045, "#e0245e", loc=(0, 0, 1.14), seg=8, rings=5)
    for i in range(10):
        a = i * 2.4
        box(0.04, 0.012, 0.012, ["#ffd23f", "#4fc3f7", "#ff5252", "#ffffff"][i % 4], loc=(0.13 * math.cos(a), 0.13 * math.sin(a), 1.02 + 0.03 * (i % 3)), rot=(0, 30, math.degrees(a)))
    return build("icecream")


@model
def donut():
    torus(0.32, 0.16, "#d9a05b", loc=(0, 0, 0.16), seg=22, rseg=10)
    torus(0.32, 0.168, "#ff7fb0", loc=(0, 0, 0.165), seg=22, rseg=10, keep=lambda x, y, z: z > -0.04)
    for i in range(22):
        a = i * 2.4
        rr = 0.32 + 0.1 * math.sin(i * 1.7)
        box(0.05, 0.014, 0.014, ["#ffd23f", "#4fc3f7", "#ffffff", "#7c4dff", "#69f0ae"][i % 5], loc=(rr * math.cos(a), rr * math.sin(a), 0.33), rot=(0, 0, i * 47))
    return build("donut")


@model
def cola():
    o = lathe([(0, 0), (0.17, 0), (0.22, 0.6), (0, 0.6)], "#c8102e", seg=18, colors=["#c8102e", "#c8102e", "#c8102e"])
    cyl(0.205, 0.1, WHITE, loc=(0, 0, 0.36), seg=18, r2=0.212)
    cyl(0.235, 0.04, "#eeeeee", loc=(0, 0, 0.6), seg=18)
    cyl(0.12, 0.03, "#dddddd", loc=(0, 0, 0.64), seg=12)
    cyl(0.02, 0.4, WHITE, loc=(0.04, 0, 0.62), rot=(0, 14, 0), seg=6)
    cyl(0.021, 0.08, "#e53935", loc=(0.08, 0, 0.78), rot=(0, 14, 0), seg=6)
    return build("cola")


@model
def popcorn():
    o = lathe([(0, 0), (0.24, 0), (0.33, 0.55), (0.31, 0.55), (0.22, 0.03), (0, 0.03)], "#d62828", seg=16)
    stripes(o, WHITE)
    for i in range(26):
        a = i * 2.4
        rr = 0.26 * math.sqrt(((i * 7) % 26) / 26)
        ico(0.06 + 0.015 * (i % 3), "#fff1b8" if i % 3 else "#ffe28a", loc=(rr * math.cos(a), rr * math.sin(a), 0.55 + 0.1 * (1 - rr / 0.26) + 0.03 * (i % 2)), scale=(1, 0.9, 0.85))
    return build("popcorn")


# ================= NACZYNIA I MEBLE =================
@model
def plate_model():
    plate(0.5)
    return build("plate")


@model
def tray():
    box(1.0, 0.7, 0.03, "#ff8f00", loc=(0, 0, 0.015))
    for (x, y, sx, sy) in [(0, 0.34, 1.0, 0.03), (0, -0.34, 1.0, 0.03), (0.49, 0, 0.03, 0.7), (-0.49, 0, 0.03, 0.7)]:
        box(sx, sy, 0.07, "#ef6c00", loc=(x, y, 0.045))
    box(0.8, 0.52, 0.004, "#fff8e1", loc=(0, 0, 0.032))
    box(0.8, 0.04, 0.005, "#ff5252", loc=(0, 0.2, 0.034))
    box(0.8, 0.04, 0.005, "#ff5252", loc=(0, -0.2, 0.034))
    return build("tray")


@model
def cutlery():
    M = "#c0c4c8"
    # widelec
    box(0.04, 0.5, 0.015, M, loc=(-0.2, -0.1, 0.01))
    box(0.12, 0.08, 0.015, M, loc=(-0.2, 0.19, 0.01))
    for k in range(4):
        box(0.018, 0.14, 0.015, M, loc=(-0.245 + k * 0.03, 0.3, 0.01))
    # nĂłĹĽ
    box(0.05, 0.3, 0.02, "#37474f", loc=(0, -0.2, 0.012))
    box(0.06, 0.36, 0.01, M, loc=(0.005, 0.13, 0.008))
    # Ĺ‚yĹĽka
    box(0.04, 0.42, 0.015, M, loc=(0.2, -0.14, 0.01))
    ball(0.08, M, loc=(0.2, 0.2, 0.025), scale=(0.9, 1.3, 0.3), seg=10, rings=5)
    return build("cutlery")


@model
def chair():
    C, CHROME = "#e53935", "#b0b4b8"
    box(0.9, 0.9, 0.14, C, loc=(0, 0, 0.9))
    box(0.92, 0.92, 0.04, WHITE, loc=(0, 0, 0.81))
    for x in (-0.38, 0.38):
        for y in (-0.38, 0.38):
            cyl(0.04, 0.8, CHROME, loc=(x, y, 0), seg=8)
    box(0.9, 0.12, 0.8, C, loc=(0, 0.4, 1.4))
    box(0.92, 0.13, 0.06, WHITE, loc=(0, 0.4, 1.82))
    for x in (-0.38, 0.38):
        cyl(0.035, 0.5, CHROME, loc=(x, 0.4, 0.95), seg=8)
    return build("chair")


@model
def table():
    cyl(0.9, 0.08, "#fafafa", loc=(0, 0, 1.45), seg=28)
    torus(0.9, 0.045, "#b0b4b8", loc=(0, 0, 1.49), seg=28, rseg=6)
    cyl(0.07, 1.45, "#b0b4b8", seg=10)
    cyl(0.45, 0.06, "#90979c", seg=18, r2=0.38)
    return build("table")


@model
def microphone():
    cyl(0.25, 0.04, "#263238", seg=16)
    cyl(0.025, 1.4, "#90a4ae", seg=8)
    cyl(0.05, 0.3, "#263238", loc=(0, -0.05, 1.38), rot=(-30, 0, 0), seg=10)
    ball(0.1, "#b0bec5", loc=(0, -0.17, 1.62), seg=12, rings=7)
    torus(0.07, 0.012, "#ff5252", loc=(0, -0.13, 1.55), rot=(-30, 0, 0), seg=12, rseg=4)
    return build("microphone")


@model
def camera():
    for i in range(3):
        a = i * TAU / 3
        cyl(0.025, 1.3, "#37474f", loc=(0.28 * math.cos(a), 0.28 * math.sin(a), 0), rot=(12 * math.sin(a), -12 * math.cos(a), 0), seg=6)
    box(0.5, 0.7, 0.36, "#263238", loc=(0, 0, 1.45))
    cyl(0.15, 0.3, "#111111", loc=(0, -0.35, 1.45), rot=(90, 0, 0), seg=14)
    cyl(0.12, 0.02, "#4fc3f7", loc=(0, -0.66, 1.45), rot=(90, 0, 0), seg=14)
    ball(0.04, "#ff1744", loc=(0.18, -0.36, 1.6), seg=8, rings=4)
    box(0.16, 0.04, 0.12, "#90a4ae", loc=(0.3, 0.1, 1.52))
    return build("camera")


@model
def ring_light():
    torus(0.45, 0.05, "#fffde7", rot=(90, 0, 0), loc=(0, 0, 1.75), seg=24, rseg=6)
    cyl(0.03, 1.3, "#455a64", seg=8)
    cyl(0.22, 0.04, "#263238", seg=14)
    box(0.12, 0.02, 0.22, "#212121", loc=(0, -0.02, 1.75))
    return build("ring_light")


# ---------- eksport ----------
stats = []
objs = []
for fn in MODELS:
    o = fn()
    objs.append(o)
for o in objs:
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    tris = len(o.data.polygons)
    dims = tuple(round(d, 3) for d in o.dimensions)
    stats.append((o.name, tris, len(o.data.vertices), len(o.data.materials), dims))
    path = os.path.join(OUT, o.name + ".obj")
    bpy.ops.wm.obj_export(
        filepath=path, export_selected_objects=True, export_materials=True, export_triangulated_mesh=True,
        export_normals=False, export_uv=False, apply_modifiers=True, forward_axis="NEGATIVE_Z", up_axis="Y",
        path_mode="STRIP",
    )
for s in stats:
    print("MODEL", *s)

# ---------- podglÄ…d: wszystkie modele w siatce + okĹ‚adka gry ----------
def setup_render(w, h, path, fmt):
    r = scene.render
    r.resolution_x, r.resolution_y, r.resolution_percentage = w, h, 100
    r.image_settings.file_format = fmt
    r.filepath = path
    try:
        scene.eevee.taa_render_samples = 16
    except Exception:
        pass


def add_light():
    sun = bpy.data.lights.new("Slonce", "SUN")
    sun.energy = 2.6
    so = bpy.data.objects.new("Slonce", sun)
    so.rotation_euler = (math.radians(50), math.radians(10), math.radians(30))
    scene.collection.objects.link(so)
    w = bpy.data.worlds.new("Swiat")
    scene.world = w
    try:
        w.use_nodes = True
    except Exception:
        pass
    bg = next((n for n in w.node_tree.nodes if n.type == "BACKGROUND"), None) if w.node_tree else None
    if bg:
        bg.inputs[0].default_value = (1.0, 0.72, 0.45, 1)
        bg.inputs[1].default_value = 1.0
    return so


def add_camera(loc, target, ortho=0.0, lens=50):
    cam = bpy.data.cameras.new("Kamera")
    if ortho:
        cam.type = "ORTHO"
        cam.ortho_scale = ortho
    cam.lens = lens
    co = bpy.data.objects.new("Kamera", cam)
    scene.collection.objects.link(co)
    co.location = loc
    tgt = bpy.data.objects.new("Cel", None)
    scene.collection.objects.link(tgt)
    tgt.location = target
    c = co.constraints.new("TRACK_TO")
    c.target = tgt
    c.track_axis = "TRACK_NEGATIVE_Z"
    c.up_axis = "UP_Y"
    scene.camera = co
    return co


if PREVIEW or COVER:
    add_light()
    try:
        scene.view_settings.view_transform = "Standard"
    except TypeError:
        pass
    try:
        scene.render.engine = "BLENDER_EEVEE"
    except TypeError:
        pass
    # kaĹĽdy model przeskalowany do ok. 1 m i ustawiony w siatce 6 x N
    cols = 6
    for i, o in enumerate(objs):
        big = max(o.dimensions)
        s = 1.0 / big
        o.scale = (s, s, s)
        o.location = ((i % cols) * 1.4 - (cols - 1) * 0.7, -(i // cols) * 1.4, 0)
    rows = (len(objs) + cols - 1) // cols
    if PREVIEW:
        cam = add_camera((0, -rows * 0.7 - 5.5, 6.5), (0, -(rows - 1) * 0.7, 0.3), ortho=9.0)
        setup_render(900, 640, os.path.abspath(PREVIEW), "PNG")
        bpy.ops.render.render(write_still=True)
        print("PREVIEW", os.path.abspath(PREVIEW))
    if COVER:
        # okĹ‚adka: stĂłĹ‚ z daniami na tle restauracji
        for o in objs:
            o.hide_render = True
        pick = {"table": (0, 0, -1.45, 3.2), "burger": (-0.95, -0.35, 0, 0.75), "ramen": (0.35, 0.55, 0, 0.9), "pizza": (-0.55, 0.75, 0, 1.1),
                "fries": (0.25, -0.55, 0, 0.6), "cola": (1.0, 0.15, 0, 0.75), "donut": (1.1, -0.65, 0, 0.45), "sushi": (-0.15, 0.05, 0, 0.8), "icecream": (-1.35, 0.45, 0, 0.6)}
        for o in objs:
            if o.name in pick:
                x, y, z, size = pick[o.name]
                s = size / max(o.dimensions)
                o.scale = (s, s, s)
                o.location = (x, y, z)
                o.hide_render = False
        # stĂłĹ‚ ma blat na 1.49 m przy wysokoĹ›ci 1.54 - przeskalowany do 3.2 m szerokoĹ›ci
        t = next(o for o in objs if o.name == "table")
        st = 3.2 / max(t.dimensions)
        t.location = (0, 0, -1.53 * st)
        # napis z tytułem gry nad stołem
        txt = bpy.data.curves.new("Tytul", "FONT")
        txt.body = "MUKBANG"
        txt.align_x = "CENTER"
        txt.extrude = 0.06
        txt.size = 0.62
        to = bpy.data.objects.new("Tytul", txt)
        scene.collection.objects.link(to)
        to.data.materials.append(mat("#ff4f7b"))
        to.location = (0, 1.5, 0.85)
        to.rotation_euler = (math.radians(68), 0, 0)
        cam = add_camera((0, -4.2, 2.6), (0, 0.2, 0.5), lens=34)
        setup_render(960, 540, os.path.abspath(COVER), "JPEG")
        bpy.ops.render.render(write_still=True)
        print("COVER", os.path.abspath(COVER))
