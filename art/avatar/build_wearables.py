# Modele włosów, czapek i dodatków awatara (gładkie, w stylu współczesnych UGC) - robione w Blenderze.
# Uruchomienie z głównego folderu projektu:
#   blender --background --factory-startup --python art/avatar/build_wearables.py
# Zapisuje: client/src/engine/wearData.ts (siatki w base64) i art/avatar/wearables.blend (do podglądu / poprawek).
#
# Układ współrzędnych w tym pliku jest taki jak w grze: x w bok, y w górę, -z to przód postaci.
# Włosy i czapki: środek głowy w (0,0,0), głowa to sześcian +-0.6. Plecy i szyja: środek tułowia, tułów 2x2x1.
import base64
import json
import math
import os
import random
import struct
import sys
import zlib

import bmesh
import bpy
from mathutils import Vector, noise
from mathutils.bvhtree import BVHTree

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
V = Vector
TAU = math.tau
ITEMS = {}  # klucz "hair:id" -> lista części
CUR = None


def clamp(v, a, b):
    return max(a, min(b, v))


def smooth(t):
    t = clamp(t, 0.0, 1.0)
    return t * t * (3 - 2 * t)


def lerp(a, b, t):
    return a + (b - a) * t


def part(verts, faces, color, shade=None, alpha=1.0, em=False, spin=None, sharp=40.0, ao=True):
    """Dodaje bryłę (zamkniętą) do bieżącego przedmiotu. shade = jasność 0..1 na wierzchołek."""
    CUR.append(dict(v=[V(p) for p in verts], f=faces, color=color, shade=shade, alpha=alpha, em=em, spin=spin, sharp=sharp, ao=ao))
    return CUR[-1]


def item(key):
    def deco(fn):
        ITEMS[key] = fn
        return fn

    return deco


def recolor(pred, color, src="hair", start=0):
    """Przemalowuje ściany części w kolorze src, których środek spełnia pred(punkt), na stały kolor
    (pasemka, ombre, włosy pół na pół). Części od indeksu start."""
    out = []
    for pt in CUR[start:]:
        if pt["color"] != src:
            continue
        keep, move = [], []
        for f in pt["f"]:
            c = sum((pt["v"][i] for i in f), V((0, 0, 0))) / len(f)
            (move if pred(c) else keep).append(f)
        if not move:
            continue
        used = sorted({i for f in move for i in f})
        remap = {i: k for k, i in enumerate(used)}
        sh = pt["shade"]
        out.append(dict(pt, v=[pt["v"][i] for i in used], f=[tuple(remap[i] for i in f) for f in move], color=color,
                        shade=[sh[i] for i in used] if sh else None))
        pt["f"] = keep
    CUR.extend(out)
    CUR[:] = [pt for pt in CUR if pt["f"]]


# ---------------------------------------------------------------- podstawowe bryły

def loft(rings, color, shades=None, cap=True, closed=False, **kw):
    """Rura przez kolejne pierścienie (każdy ma tyle samo punktów)."""
    n = len(rings[0])
    verts = [p for r in rings for p in r]
    faces = []
    m = len(rings)
    for i in range(m if closed else m - 1):
        a, b = i * n, ((i + 1) % m) * n
        for j in range(n):
            k = (j + 1) % n
            faces.append((a + j, a + k, b + k, b + j))
    if cap and not closed:
        faces.append(tuple(range(n))[::-1])
        faces.append(tuple(range((m - 1) * n, m * n)))
    sh = None
    if shades is not None:
        sh = [s for r in shades for s in r]
    return part(verts, faces, color, sh, **kw)


def catmull(pts, n):
    pts = [V(p) for p in pts]
    if len(pts) == 2:
        return [pts[0].lerp(pts[1], i / (n - 1)) for i in range(n)]
    P = [pts[0] * 2 - pts[1]] + pts + [pts[-1] * 2 - pts[-2]]
    out = []
    segs = len(pts) - 1
    for i in range(n):
        u = i / (n - 1) * segs
        s = min(int(u), segs - 1)
        t = u - s
        p0, p1, p2, p3 = P[s], P[s + 1], P[s + 2], P[s + 3]
        out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t))
    return out


def frames(path, up=None):
    """Styczna, bok i normalna wzdłuż ścieżki. up = funkcja punktu albo wektor."""
    out = []
    prev = None
    for i, p in enumerate(path):
        t = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        u = up(p) if callable(up) else (V(up) if up is not None else None)
        if u is None:
            u = prev if prev is not None else (V((0, 0, 1)) if abs(t.z) < 0.9 else V((0, 1, 0)))
        nrm = u - t * u.dot(t)
        if nrm.length < 1e-4:
            nrm = prev if prev is not None else t.orthogonal()
        nrm.normalize()
        if prev is not None and nrm.dot(prev) < 0 and up is None:
            nrm = -nrm
        prev = nrm
        out.append((t, t.cross(nrm).normalized(), nrm))
    return out


def tube(pts, radius, color, seg=8, n=None, flat=1.0, **kw):
    """Rurka po krzywej; radius = liczba albo funkcja t."""
    n = n or max(6, len(pts) * 5)
    path = catmull(pts, n)
    fr = frames(path)
    rings = []
    for i, p in enumerate(path):
        t = i / (n - 1)
        r = radius(t) if callable(radius) else radius
        _, s, u = fr[i]
        rings.append([p + s * (math.cos(a) * r) + u * (math.sin(a) * r * flat) for a in (TAU * j / seg for j in range(seg))])
    return loft(rings, color, **kw)


def torus(center, R, r, color, seg=36, tseg=10, sx=1.0, sz=1.0, tilt=(0, 0, 0), **kw):
    rings = []
    for i in range(seg):
        a = TAU * i / seg
        ring = []
        for j in range(tseg):
            b = TAU * j / tseg
            p = V(((R + r * math.cos(b)) * math.cos(a) * sx, r * math.sin(b), (R + r * math.cos(b)) * math.sin(a) * sz))
            ring.append(rot(p, tilt) + V(center))
        rings.append(ring)
    return loft(rings, color, closed=True, **kw)


def rot(p, r):
    """obrót (rx, ry, rz) w kolejności z, x, y"""
    x, y, z = p
    rx, ry, rz = r
    c, s = math.cos(rz), math.sin(rz)
    x, y = x * c - y * s, x * s + y * c
    c, s = math.cos(rx), math.sin(rx)
    y, z = y * c - z * s, y * s + z * c
    c, s = math.cos(ry), math.sin(ry)
    x, z = x * c + z * s, -x * s + z * c
    return V((x, y, z))


def spow(v, e):
    return math.copysign(abs(v) ** e, v)


def ball(center, size, color, e=1.0, ev=None, seg=16, rings=10, tilt=(0, 0, 0), **kw):
    """Superelipsoida: e = 1 kula / elipsoida, e < 1 coraz bardziej zaokrąglone pudełko."""
    sx, sy, sz = (size, size, size) if isinstance(size, (int, float)) else size
    ev = ev if ev is not None else e
    c = V(center)
    out = []
    for i in range(rings + 1):
        ph = -math.pi / 2 + math.pi * i / rings
        ph = clamp(ph, -math.pi / 2 + 0.06, math.pi / 2 - 0.06)
        cp, sp = spow(math.cos(ph), ev), spow(math.sin(ph), ev)
        ring = []
        for j in range(seg):
            a = TAU * (j + 0.5) / seg
            p = V((spow(math.cos(a), e) * cp * sx / 2, sp * sy / 2, spow(math.sin(a), e) * cp * sz / 2))
            ring.append(rot(p, tilt) + c)
        out.append(ring)
    return loft(out, color, **kw)


def rbox(center, size, color, e=0.25, tilt=(0, 0, 0), seg=20, rings=12, **kw):
    return ball(center, size, color, e=e, seg=seg, rings=rings, tilt=tilt, **kw)


def squircle(a, h, n):
    """punkt na superelipsie o połowie szerokości h"""
    c, s = math.cos(a), math.sin(a)
    return (spow(c, 2 / n) * h, spow(s, 2 / n) * h)


def revolve(profile, color, seg=40, center=(0, 0, 0), sz=1.0, warp=None, closed=True, tilt=(0, 0, 0), **kw):
    """Obrót profilu [(połowa szerokości, y, n)] wokół osi y; n = 2 koło, 7 zaokrąglony kwadrat."""
    rings = []
    c = V(center)
    for h, y, n in profile:
        ring = []
        for j in range(seg):
            a = TAU * j / seg
            x, z = squircle(a, max(h, 0.004), n)
            p = V((x, y, z * sz))
            if warp:
                p = warp(p, a)
            ring.append(rot(p, tilt) + c)
        rings.append(ring)
    return loft(rings, color, cap=not closed, closed=closed, **kw)


def solid(profile, color, **kw):
    """profil od dołu do góry, zamknięty na obu końcach"""
    return revolve(profile, color, closed=False, **kw)


def brim(inner, outer, y, thick, color, curl=0.0, seg=48, ni=7, no=2.0, sz=1.0, wave=None, **kw):
    """rondo kapelusza z zaokrągloną krawędzią"""
    t = thick / 2
    mid = (inner + outer) / 2
    prof = [(inner, y + t, ni), (mid, y + t + curl * 0.25, 2.4), (outer - t, y + t + curl, no), (outer, y + curl, no),
            (outer - t, y - t + curl, no), (mid, y - t + curl * 0.25, 2.4), (inner, y - t, ni)]
    return revolve(prof, color, seg=seg, sz=sz, warp=wave, **kw)


def extrude(outline, depth, color, center=(0, 0, 0), tilt=(0, 0, 0), bevel=0.35, bulge=0.0, **kw):
    """Płaski kształt (lista (x,y), gwiazdopodobny względem środka) z zaokrąglonym brzegiem."""
    pts = [V((x, y, 0)) for x, y in outline]
    mid = sum(pts, V((0, 0, 0))) / len(pts)
    d = depth / 2
    levels = [(0.02, -d - bulge), (1 - bevel, -d - bulge * 0.4), (0.985, -d * 0.7), (1.0, 0), (0.985, d * 0.7), (1 - bevel, d + bulge * 0.4), (0.02, d + bulge)]
    c = V(center)
    rings = [[rot(mid + (p - mid) * k + V((0, 0, z)), tilt) + c for p in pts] for k, z in levels]
    return loft(rings, color, **kw)


def spline2d(pts, n=6):
    """wygładzony obrys zamknięty (Catmull-Rom)"""
    out = []
    m = len(pts)
    for i in range(m):
        p0, p1, p2, p3 = (V((*pts[(i + k - 1) % m], 0)) for k in range(4))
        for j in range(n):
            t = j / n
            q = 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t)
            out.append((q.x, q.y))
    return out


def star(n, r0, r1, rot0=math.pi / 2):
    return [(math.cos(rot0 + math.pi * i / n) * (r1 if i % 2 == 0 else r0), math.sin(rot0 + math.pi * i / n) * (r1 if i % 2 == 0 else r0)) for i in range(n * 2)]


def cone(base, tip, r, color, seg=12, bend=(0, 0, 0), round_tip=0.01, **kw):
    base, tip = V(base), V(tip)
    mid = base.lerp(tip, 0.5) + V(bend)
    return tube([base, mid, tip], lambda t: max(round_tip, r * (1 - t) ** 0.85), color, seg=seg, n=12, **kw)


# ---------------------------------------------------------------- włosy

def head_push(p, d):
    """wypycha punkt na co najmniej d nad powierzchnię głowy (i tułowia pod nią)"""
    r0 = 0.1
    lim = 0.6 - r0
    q = V((clamp(p.x, -lim, lim), clamp(p.y, -lim, lim), clamp(p.z, -lim, lim)))
    v = p - q
    L = v.length
    if L < r0 + d:
        if L < 1e-4:
            ax = max(range(3), key=lambda i: abs(p[i]))
            v = V((0, 0, 0))
            v[ax] = 1 if p[ax] >= 0 else -1
        else:
            v = v / L
        if p.y < -0.6 and v.y < -0.5:
            return p
        p = q + v.normalized() * (r0 + d)
    return p


def body_push(p, d):
    p = head_push(p, d)
    if p.y < -0.56 and abs(p.x) < 1.08:
        need = 0.52 + d
        if p.z >= -0.05 and p.z < need:
            p = V((p.x, p.y, need))
        elif -need < p.z < -0.05:
            p = V((p.x, p.y, -need))
    return p


def head_normal(p):
    r0 = 0.1
    lim = 0.6 - r0
    q = V((clamp(p.x, -lim, lim), clamp(p.y, -lim, lim), clamp(p.z, -lim, lim)))
    v = p - q
    if p.y < -0.55:
        v = V((p.x * 0.5, 0, p.z))
    return v.normalized() if v.length > 1e-4 else V((0, 1, 0))


def P(az, el, d=0.07):
    """punkt nad głową: az 0 = przód, 90 = +x, 180 = tył; el = wysokość kątowa"""
    a, e = math.radians(az), math.radians(el)
    dr = V((math.sin(a) * math.cos(e), math.sin(e), -math.cos(a) * math.cos(e)))
    lo, hi = 0.3, 2.0
    for _ in range(28):
        m = (lo + hi) / 2
        p = dr * m
        if (head_push(p, d) - p).length > 1e-5:
            lo = m
        else:
            hi = m
    return dr * hi


RNG = random.Random(7)


def lock(pts, w, th, color="hair", n=14, ridges=True, d=None, base=0.74, tip=0.12, root=0.7, twist=0.0, up=None, push=True, point=2.2, sh=None, wave=0.0, waves=2.0, **kw):
    """
    Pasmo włosów: spłaszczona, zwężająca się wstęga o soczewkowym przekroju z rowkami.
    pts = punkty prowadzące, w = szerokość, th = grubość.
    """
    pts = [V(p) for p in pts]
    path = catmull(pts, n)
    if wave:
        fr0 = frames(path, up or head_normal)
        path = [p + fr0[i][1] * (math.sin(i / (n - 1) * waves * TAU) * wave * smooth(i / (n - 1) * 3)) for i, p in enumerate(path)]
    if push:
        dd = d if d is not None else th * 0.35 + 0.045
        path = [body_push(p, dd) for p in path]
    fr = frames(path, up or head_normal)
    rings, shades = [], []
    jitter = RNG.uniform(-0.05, 0.05)
    base_s = (sh if sh is not None else base) + jitter
    # przekrój: góra z dwoma rowkami, spód płaski
    sec = [(1.0, 0.0), (0.74, 0.74), (0.44, 0.62), (0.16, 1.0), (-0.2, 0.92), (-0.45, 0.66), (-0.74, 0.74), (-1.0, 0.0), (-0.5, -0.5), (0.5, -0.5)]
    groove = [0, 0.04, -0.22, 0.05, 0.02, -0.2, 0.0, -0.08, -0.3, -0.3]
    if not ridges:
        sec = [(1.0, 0.0), (0.7, 0.75), (0.0, 1.0), (-0.7, 0.75), (-1.0, 0.0), (0.0, -0.6)]
        groove = [-0.02, 0.0, 0.05, 0.0, -0.02, -0.2]
    for i, p in enumerate(path):
        t = i / (n - 1)
        # końcówka węższa, ale zaokrąglona (nie igła) - włosy wyglądają naturalniej
        prof = (root + (1 - root) * smooth(t * 2.8)) * (0.34 + 0.66 * max(0.0, 1 - t ** point) ** 0.8)
        if t > 0.92:
            prof *= max(0.14, 1 - (t - 0.92) / 0.08 * 0.86)
        tprof = max(0.12, (0.55 + 0.45 * smooth(t * 3)) * (1 - t ** 2.5))
        _, s, u = fr[i]
        if twist:
            a = twist * t
            s, u = s * math.cos(a) + u * math.sin(a), u * math.cos(a) - s * math.sin(a)
        rings.append([p + s * (x * w / 2 * max(prof, 0.04)) + u * (y * th / 2 * tprof) for x, y in sec])
        glow = 0.2 * math.exp(-((t - 0.34) / 0.17) ** 2) + 0.07 * math.exp(-((t - 0.8) / 0.12) ** 2)
        dark = -0.16 * (1 - smooth(t * 4))
        shades.append([clamp(base_s + glow * (0.4 if y < 0.3 else 1.0) + dark + g, 0.0, 1.0) for (x, y), g in zip(sec, groove)])
    return loft(rings, color, shades, **kw)


def scalp(bottom, d=0.055, color="hair", seg=56, rows=14, sh=0.62, groove=0.09, swirl=0.0, bumps=0.0, **kw):
    """
    "Czapa" włosów na głowie: dolna krawędź wg funkcji bottom(az) (wysokość y).
    Zamknięta bryła o grubości d (mała skorupa pod pasmami).
    """
    def ray(az, el, dd):
        return P(az, el, dd)

    outer, inner, shd = [], [], []
    azs = [360 * j / seg for j in range(seg)]
    elmin = []
    for az in azs:
        yb = bottom(az)
        lo, hi = -75.0, 89.0
        for _ in range(24):
            m = (lo + hi) / 2
            if ray(az, m, d).y < yb:
                lo = m
            else:
                hi = m
        elmin.append(hi)
    for i in range(rows):
        k = i / (rows - 1)  # 0 = brzeg, 1 = czubek
        ro, ri, rs = [], [], []
        for j, az in enumerate(azs):
            el = lerp(elmin[j], 89.0, k)
            edge = smooth(i / 2.0)
            dd = lerp(0.018, d, edge)
            wob = math.sin(math.radians(az) * 22 + k * swirl * 9)
            dd += wob * 0.008 * edge
            if bumps:
                q = ray(az, el, d)
                dd += bumps * (noise.noise(q * 7.0) + 0.5) * edge
            ro.append(ray(az, el, dd))
            ri.append(ray(az, el, 0.006))
            rs.append(clamp(sh + wob * groove + 0.18 * math.exp(-((k - 0.55) / 0.2) ** 2) - 0.08 * (1 - edge), 0, 1))
        outer.append(ro)
        inner.append(ri)
        shd.append(rs)
    rings = outer + inner[::-1]
    shades = shd + [[sh - 0.25] * seg for _ in inner]
    verts = [p for r in rings for p in r]
    faces = []
    m = len(rings)
    for i in range(m - 1):
        if i == rows - 1:
            continue
        a, b = i * seg, (i + 1) * seg
        for j in range(seg):
            faces.append((a + j, a + (j + 1) % seg, b + (j + 1) % seg, b + j))
    # brzeg (zewnętrzna <-> wewnętrzna) i oba czubki
    last = (m - 1) * seg
    for j in range(seg):
        faces.append((j, (j + 1) % seg, last + (j + 1) % seg, last + j))
    faces.append(tuple(range((rows - 1) * seg, rows * seg)))
    faces.append(tuple(range(rows * seg, (rows + 1) * seg)))
    return part(verts, faces, color, [s for r in shades for s in r], **kw)


def hairline(front=0.4, side=0.18, back=-0.2, temple=None):
    """dolna krawędź skorupy: przód (czoło), boki, tył"""
    def f(az):
        a = abs(((az + 180) % 360) - 180)
        if a < 38:
            # nierówna linia czoła - dół grzywki wyznaczają pasma, nie skorupa
            return front + 0.025 + 0.035 * math.cos(math.radians(az) * 3) + 0.018 * math.sin(math.radians(az) * 11)
        if a < 62:
            return lerp(front, temple if temple is not None else side, smooth((a - 38) / 24))
        if a < 105:
            return lerp(temple if temple is not None else side, side, smooth((a - 62) / 43))
        return lerp(side, back, smooth((a - 105) / 45))

    return f


def sweep(az0, el0, az1, el1, w=0.26, th=0.1, d0=0.08, d1=None, mid=0.0, el_mid=None, az_mid=None, lift=0.035, **kw):
    """pasmo leżące na głowie od (az0, el0) do (az1, el1) w kątach"""
    pts = []
    for i in range(6):
        t = i / 5
        az = lerp(az0, az1, t)
        el = lerp(el0, el1, t)
        if el_mid is not None:
            el += (el_mid - (el0 + el1) / 2) * math.sin(math.pi * t)
        if az_mid is not None:
            az += (az_mid - (az0 + az1) / 2) * math.sin(math.pi * t)
        dd = lerp(d0, d1 if d1 is not None else d0, t) + mid * math.sin(math.pi * t) + lift * math.sin(math.pi * min(1, t * 1.4))
        pts.append(P(az, el, dd))
    return lock(pts, w, th, push=False, **kw)


def crown_fan(azs, el_end, w=0.34, th=0.11, el0=86, spread=18, d0=0.075, jit=5, curl=0.0, **kw):
    """pasma od czubka głowy w dół"""
    for az in azs:
        e = el_end(az) if callable(el_end) else el_end
        az0 = az - spread * RNG.uniform(0.6, 1.4)
        sweep(az0, el0, az + RNG.uniform(-jit, jit) + curl, e + RNG.uniform(-jit, jit) * 0.5, w=w * RNG.uniform(0.85, 1.15), th=th, d0=d0 * 0.7, d1=d0, **kw)


def hang(az, el0, end_y, w=0.3, th=0.11, out=0.07, flare=0.0, wave=0.0, waves=2.0, zbias=None, n=18, **kw):
    """pasmo od głowy w dół (długie włosy)"""
    a = math.radians(az)
    side = V((math.sin(a), 0, -math.cos(a)))
    pts = [P(az - 12, 80, out * 0.7), P(az - 4, el0, out + 0.02), P(az, 12, out + 0.03)]
    p = pts[-1]
    steps = max(2, int((p.y - end_y) / 0.3) + 1)
    for i in range(1, steps + 1):
        t = i / steps
        q = V((p.x + side.x * flare * t * t, lerp(p.y, end_y, t), p.z + side.z * flare * t * t))
        if zbias is not None and q.y < -0.5:
            q.z = lerp(q.z, zbias, smooth((-0.5 - q.y) / 0.5))
        pts.append(q)
    return lock(pts, w, th, n=n, wave=wave, waves=waves, d=th * 0.4 + 0.05 + (out - 0.07), **kw)


def fringe(specs, **kw):
    """grzywka: (az_start, el_start, az_end, el_end, szerokość)"""
    for a0, e0, a1, e1, w in specs:
        sweep(a0, e0, a1, e1, w=w, th=kw.get("th", 0.09), d0=0.08, d1=0.09, mid=kw.get("mid", 0.04), **{k: v for k, v in kw.items() if k not in ("th", "mid")})


def band_ring(center, R, r, color, tilt=(0, 0, 0), **kw):
    return torus(center, R, r, color, seg=20, tseg=8, tilt=tilt, **kw)


def clump(pts, r, color="hair", n=14, seg=9, bumps=0.0, **kw):
    """okrągłe pasmo (kucyk, dred, lok) z rowkami wzdłuż"""
    path = catmull(pts, n)
    fr = frames(path)
    rings, shades = [], []
    j0 = RNG.uniform(-0.04, 0.04)
    for i, p in enumerate(path):
        t = i / (n - 1)
        rr = r(t) if callable(r) else r
        _, s, u = fr[i]
        ring, sh = [], []
        for j in range(seg):
            a = TAU * j / seg + t * 1.3
            k = 1.0 + (0.1 if j % 2 else -0.08)
            if bumps:
                k += bumps * noise.noise(p * 9 + V((j, 0, 0)))
            ring.append(p + (s * math.cos(a) + u * math.sin(a)) * rr * k)
            sh.append(clamp(0.74 + j0 + (0.08 if j % 2 else -0.14) + 0.14 * math.exp(-((t - 0.3) / 0.2) ** 2), 0, 1))
        rings.append(ring)
        shades.append(sh)
    return loft(rings, color, shades, **kw)


def plait(start, end, r, color="hair", links=8, tail=True):
    """warkocz: zachodzące na siebie sploty"""
    start, end = V(start), V(end)
    dr = (end - start) / links
    side = dr.cross(V((0, 0, 1))).normalized()
    if side.length < 0.5:
        side = V((1, 0, 0))
    for i in range(links):
        c = start + dr * (i + 0.5)
        k = 1 - i * 0.045
        for s in (-1, 1):
            a = c + side * (s * r * 0.75 * k) - dr * 0.65
            b = c - side * (s * r * 0.2 * k) + dr * 0.65
            m = c + side * (s * r * 0.3 * k) + V((0, 0, 0.02 * s))
            clump([a, m, b], lambda t, k=k: r * 0.68 * k * (0.4 + 0.6 * math.sin(math.pi * (0.1 + 0.8 * t))), color, n=8, seg=8)
    if tail:
        e = end + dr.normalized() * 0.26
        for j in range(3):
            clump([end - dr * 0.3, end + V(((j - 1) * 0.05, 0, 0.0)), e + V(((j - 1) * 0.09, 0.02 * j, 0))], lambda t: r * 0.4 * (1 - t) + 0.008, color, n=8, seg=6)


def base_short(front=0.4, side=0.14, back=-0.18, **kw):
    scalp(hairline(front, side, back), **kw)


# ---- podstawowa krótka fryzura używana też jako część innych

def short_cut(fr_el=34, sweep_dir=1, backy=-8, sides=True, top_w=0.36):
    scalp(hairline(0.42, 0.14, -0.2))
    # góra: pasma od tyłu głowy do przodu, lekko na bok
    for i, az in enumerate((-52, -30, -9, 12, 34, 56)):
        sweep(150 - i * 14 * sweep_dir, 62, az + 16 * sweep_dir, fr_el + 4 + abs(az) * 0.05 - (6 if i % 2 else 0), w=top_w, th=0.12, d0=0.07, d1=0.085, mid=0.045, az_mid=az - 6 * sweep_dir)
    # tył i boki: od czubka w dół
    crown_fan([100, 124, 148, 172, 196, 220, 244, 262], lambda a: backy if 130 < a < 230 else 6, w=0.34, th=0.1, el0=80)
    if sides:
        for s in (1, -1):
            sweep(s * 45, 58, s * 88, 12, w=0.26, th=0.08, d0=0.07)
            sweep(s * 30, 66, s * 62, 24, w=0.28, th=0.09, d0=0.08)


@item("hair:hair-short")
def _():
    short_cut()


@item("hair:hair-buzz")
def _():
    scalp(hairline(0.43, 0.14, -0.2, temple=0.3), d=0.032, rows=16, seg=72, groove=0.04, bumps=0.014, sh=0.55)


@item("hair:hair-sidepart")
def _():
    scalp(hairline(0.43, 0.12, -0.22))
    part_az = 38
    # duża strona zaczesana na bok
    for i, (e, w) in enumerate(((36, 0.3), (43, 0.34), (52, 0.38), (62, 0.4), (74, 0.4), (84, 0.38))):
        sweep(part_az - 2, e + 14, -72 - i * 8, e - 8, w=w, th=0.12, d0=0.075, mid=0.06 - i * 0.004, el_mid=e + 12)
    for e in (40, 55, 70, 84):
        sweep(part_az + 6, e + 4, 98, e - 22, w=0.28, th=0.09, d0=0.07)
    crown_fan([110, 135, 160, 185, 210, 235, 258], lambda a: -8 if 130 < a < 230 else 8, w=0.34, th=0.1, el0=76)


@item("hair:hair-messy")
def _():
    scalp(hairline(0.4, 0.08, -0.25))
    crown_fan(range(0, 360, 30), lambda a: 34 if (a < 50 or a > 310) else (-14 if 130 < a < 230 else 6), w=0.34, th=0.12, jit=16, curl=14, mid=0.06)
    for i in range(24):
        az = i * 47 % 360
        el = 50 + (i * 17 % 34)
        dd = 0.1 + (i % 3) * 0.04
        a1 = az + RNG.uniform(30, 70)
        pts = [P(az, el + 12, 0.08), P(az + 18, el, dd + 0.06), P(a1, el - RNG.uniform(6, 22), dd + RNG.uniform(0.04, 0.16))]
        lock(pts, 0.22, 0.1, push=False, n=10)
    for az, e in ((-28, 31), (-6, 36), (18, 30), (36, 40)):
        sweep(az - 30, 70, az + 8, e, w=0.26, th=0.1, mid=0.07, d1=0.13)


@item("hair:hair-spiky")
def _():
    scalp(hairline(0.43, 0.14, -0.2))
    crown_fan([100, 130, 160, 200, 230, 260], lambda a: -6 if 130 < a < 230 else 8, w=0.36, th=0.1, el0=66)
    spikes = []
    for ring, el, cnt, L in ((0, 40, 11, 0.3), (1, 56, 11, 0.44), (2, 72, 7, 0.54), (3, 89, 3, 0.6)):
        for i in range(cnt):
            az = i * 360 / cnt + ring * 17
            a = abs(((az + 180) % 360) - 180)
            e = el + (6 if ring == 0 and a < 60 else (-14 if ring == 0 and a > 120 else 0))
            base = P(az, e - 6, 0.04)
            out = head_normal(base)
            tipp = base + out * (L if ring else 0.2) * RNG.uniform(0.8, 1.15) + V((0, -0.24 if ring == 0 else 0.24 if ring == 1 else 0.14, -0.12 if a < 70 else (0.22 if ring == 0 else 0.08)))
            lock([base, base.lerp(tipp, 0.5) + out * 0.08, tipp], 0.44, 0.27, push=False, n=9, root=0.95, point=1.3, tip=0.02, ridges=False, base=0.76, up=V((0, 0.3, 1)) if abs(out.z) < 0.5 else V((0, 1, 0)))


@item("hair:hair-slick")
def _():
    scalp(hairline(0.43, 0.14, -0.3))
    for az in (-66, -44, -22, 0, 22, 44, 66):
        pts = [P(az, 34, 0.04), P(az * 0.9, 52, 0.17), P(az * 0.8, 82, 0.14), P(180 - az * 0.8, 50, 0.1), P(180 - az * 0.85, 8, 0.09), P(180 - az * 0.7, -26, 0.13)]
        lock(pts, 0.32, 0.11, push=False, n=22)
    for s in (1, -1):
        for e0, e1 in ((40, 30), (28, 6), (14, -12)):
            sweep(s * 56, e0, s * 152, e1, w=0.26, th=0.08, d0=0.065)


@item("hair:hair-pompadour")
def _():
    scalp(hairline(0.42, 0.14, -0.18, temple=0.34))
    for i, x in enumerate((-0.46, -0.28, -0.09, 0.1, 0.29, 0.46)):
        h = 1.2 - abs(x) * 0.5
        pts = [V((x * 0.9, 0.58, -0.66)), V((x, 0.86, -0.82)), V((x * 1.05, h, -0.58)), V((x, h - 0.2, -0.05)), V((x * 0.85, 0.68, 0.45)), V((x * 0.6, 0.45, 0.64))]
        lock(pts, 0.29, 0.2, push=False, n=20, root=0.85, point=3.5, up=lambda p: (p - V((0, 0.3, -0.1))).normalized())
    ball((0, 0.78, -0.28), (1.04, 0.52, 0.82), "hair", e=0.8)
    for s in (1, -1):
        for e0, e1 in ((44, 36), (30, 14), (18, -4)):
            sweep(s * 50, e0, s * 160, e1, w=0.26, th=0.08, d0=0.066)
    crown_fan([135, 160, 185, 210, 230], -8, w=0.32, th=0.09, el0=60)


@item("hair:hair-quiff")
def _():
    scalp(hairline(0.43, 0.14, -0.18, temple=0.3))
    for i, x in enumerate((-0.4, -0.2, 0.0, 0.2, 0.4)):
        h = 1.14 - abs(x - 0.08) * 0.55
        pts = [V((x - 0.06, 0.62, 0.3)), V((x, 0.82, -0.2)), V((x + 0.05, h, -0.66)), V((x + 0.14, h - 0.02, -0.84)), V((x + 0.22, h - 0.16, -0.82))]
        lock(pts, 0.34, 0.2, push=False, n=18, root=0.75, up=lambda p: (p - V((0, 0.3, -0.2))).normalized())
    ball((0, 0.74, -0.36), (0.94, 0.4, 0.6), "hair", e=0.85)
    for s in (1, -1):
        for e0, e1 in ((46, 34), (30, 12)):
            sweep(s * 40, e0, s * 150, e1, w=0.26, th=0.08, d0=0.066)
    crown_fan([100, 130, 160, 190, 220, 255], -6, w=0.34, th=0.09, el0=78)


def mohawk_base():
    scalp(hairline(0.45, 0.14, -0.2, temple=0.3), d=0.028, rows=16, seg=72, bumps=0.01, sh=0.34, groove=0.03)


def crest(count, height, el_range=(36, -8), w=0.3, color="hair", lean=0.28, thick=0.4, em=False, cols=None):
    for i in range(count):
        t = i / (count - 1)
        # łuk przez środek głowy: od czoła do karku
        ang = lerp(el_range[0], 180 - el_range[1], t)
        az, el = (0, ang) if ang <= 90 else (180, 180 - ang)
        b = P(az, el, 0.02)
        out = head_normal(b)
        fwd = V((0, -out.z, out.y))
        h = height(t)
        tipp = b + out * h + fwd * (h * lean)
        c = cols[i % len(cols)] if cols else color
        for k, (dx, hk) in enumerate(((0.0, 1.0), (-0.05, 0.68), (0.05, 0.72))):
            tp = b.lerp(tipp, hk) + V((dx * 1.6, 0, 0)) + fwd * (0.04 if k else 0)
            lock([b - out * 0.03 + V((dx, 0, 0)), b.lerp(tp, 0.5) - fwd * 0.04, tp], thick if k == 0 else thick * 0.7, w * (1.0 if k == 0 else 0.6), c, push=False, n=10, root=0.9, point=1.4, tip=0.02, up=V((1, 0, 0)), ridges=k == 0, em=em)


@item("hair:hair-mohawk")
def _():
    mohawk_base()
    crest(11, lambda t: 0.56 - 0.16 * abs(t - 0.3), w=0.32)


@item("hair:hair-tallmohawk")
def _():
    mohawk_base()
    crest(10, lambda t: 0.98 - 0.45 * abs(t - 0.32), w=0.32, lean=0.2, thick=0.42)


@item("hair:hair-fauxhawk")
def _():
    scalp(hairline(0.43, 0.14, -0.2, temple=0.3))
    for s in (1, -1):
        for az, e1 in ((48, 26), (76, 6), (104, 2), (132, -10), (160, -12)):
            sweep(s * (az + 12), 36, s * az, e1, w=0.28, th=0.07, d0=0.062)
        for i in range(6):
            el = 40 + i * 24
            a, e = (0, el) if el <= 90 else (180, 180 - el)
            sweep(s * 62 if a == 0 else s * 118, e - 14 if e > 40 else e, s * (6 if a == 0 else 174), min(88, e + 12), w=0.3, th=0.13, d0=0.07, d1=0.15)
    crest(9, lambda t: 0.36 - 0.16 * abs(t - 0.18), lean=0.5, thick=0.38, w=0.34)


def afro(k):
    center = V((0, 0.44 + 0.24 * (k - 1), 0.18 * k))
    size = V((1.84 * k, 1.34 * k, 1.58 * k))
    # rdzeń + gęste drobne loczki na powierzchni
    sculpted(center, size, "hair", bump=0.085 * k, freq=7.5, face_y=0.42)
    scalp(hairline(0.43, 0.06, -0.3), d=0.07, bumps=0.045, rows=12)


def sculpted(center, size, color, bump=0.08, freq=7.0, face_y=0.42, seg=64, rings=44, shade0=0.72):
    """pofałdowana bryła włosów (loczki jako szum), z wycięciem na twarz"""
    c = V(center)
    out, shades = [], []
    for i in range(rings + 1):
        ph = clamp(-math.pi / 2 + math.pi * i / rings, -1.55, 1.55)
        ring, sh = [], []
        for j in range(seg):
            a = TAU * j / seg
            n = V((math.cos(a) * math.cos(ph), math.sin(ph), math.sin(a) * math.cos(ph)))
            p = c + V((n.x * size[0] / 2, n.y * size[1] / 2, n.z * size[2] / 2))
            cell = noise.voronoi(p * freq)[0][0]
            k = clamp(1.0 - cell * 1.5, -0.2, 1.0)
            p += n * (bump * (k - 0.35))
            # twarz i wnętrze głowy zostają puste
            if p.y < face_y and p.z < -0.5:
                p.z = lerp(p.z, -0.5, smooth((face_y - p.y) / 0.08))
                if abs(p.x) < 0.66:
                    p.z = max(p.z, -0.5)
            if p.y < -0.55 and p.z < 0.58:
                p.y = max(p.y, -0.55)
            ring.append(p)
            sh.append(clamp(shade0 - 0.2 + k * 0.36 + 0.12 * n.y, 0.05, 1))
        out.append(ring)
        shades.append(sh)
    loft(out, color, shades, sharp=70)


@item("hair:hair-afro")
def _():
    afro(1.0)


@item("hair:hair-bigafro")
def _():
    afro(1.28)


def ringlet(start, end, r, turns, thick, color="hair", phase=0.0, d=None):
    start, end = V(start), V(end)
    axis = (end - start)
    a1 = axis.orthogonal().normalized()
    a2 = axis.normalized().cross(a1)
    n = int(turns * 10) + 4
    pts = []
    for i in range(n):
        t = i / (n - 1)
        a = phase + t * turns * TAU
        rr = r * (0.55 + 0.45 * math.sin(math.pi * min(1, t * 1.3)))
        p = start + axis * t + (a1 * math.cos(a) + a2 * math.sin(a)) * rr
        pts.append(head_push(p, thick + 0.02))
    clump(pts, lambda t: thick * (1 - t * 0.55), color, n=n, seg=7)


@item("hair:hair-curly")
def _():
    scalp(hairline(0.43, 0.08, -0.24), d=0.07, bumps=0.05)
    rng = random.Random(11)
    # loki na czubku
    for el, cnt, dd in ((88, 3, 0.18), (68, 8, 0.15), (47, 14, 0.13)):
        for i in range(cnt):
            az = i * 360 / cnt + el
            a = abs(((az + 180) % 360) - 180)
            e = el if not (el < 50 and a < 55) else el + 5
            s = P(az - 8, e + 10, 0.08)
            t = P(az + 10, e - 9, dd + 0.03)
            ringlet(s, t, 0.11, 1.5, 0.068, phase=rng.uniform(0, 6))
    # boki i tył: spiralki w dół
    for az in range(72, 296, 21):
        low = -0.5 if 130 < az < 230 else -0.28
        s = P(az, 30, 0.13)
        e = V((s.x * 1.08, low + rng.uniform(-0.08, 0.08), s.z * 1.08))
        ringlet(s, e, 0.095, 2.4, 0.064, phase=rng.uniform(0, 6))
        s2 = P(az + 10, 12, 0.1)
        ringlet(s2, V((s2.x * 1.02, low + 0.08, s2.z * 1.02)), 0.08, 1.8, 0.058, phase=rng.uniform(0, 6))


def curtain(end_y, azs, w=0.34, th=0.11, wave=0.0, waves=2.0, flare=0.04, jag=0.1, out=0.07, el0=48, zbias=None, color="hair", **kw):
    for i, az in enumerate(azs):
        hang(az, el0, end_y + RNG.uniform(-jag, jag), w=w, th=th, flare=flare, wave=wave, waves=waves, out=out + (0.025 if i % 2 else 0), zbias=zbias, color=color, **kw)


def curtain_fringe(part_az=8, low=26, w=0.34):
    """grzywka na boki ("curtain bangs")"""
    for s in (1, -1):
        sweep(part_az, 66, s * 40, 33, w=w, th=0.1, d0=0.08, d1=0.1, mid=0.07)
        sweep(part_az + s * 6, 74, s * 62, low, w=w * 0.95, th=0.1, d0=0.08, d1=0.11, mid=0.08)


def back_curtain(end_y, wave=0.0, waves=2.0, jag=0.08, **kw):
    thin = {k: v for k, v in kw.items() if k not in ("w", "th")}
    curtain(end_y, [96, 116, 136, 156, 176, 196, 216, 236, 256, 272], wave=wave, waves=waves, jag=jag, zbias=0.64, **kw)
    curtain(end_y + 0.14, [126, 150, 180, 210, 234], w=0.4, th=0.08, wave=wave, waves=waves, zbias=0.6, out=0.05, jag=jag, **thin)


@item("hair:hair-wavy")
def _():
    scalp(hairline(0.43, 0.0, -0.35))
    curtain_fringe(18, 24, w=0.36)
    back_curtain(-0.72, wave=0.09, waves=2.0, flare=0.14, w=0.38, th=0.13)
    for s in (1, -1):
        hang(s * 70, 46, -0.42, w=0.3, th=0.12, wave=0.08, waves=1.8, flare=0.12)
        hang(s * 84, 40, -0.62, w=0.3, th=0.12, wave=-0.08, waves=2.0, flare=0.14)
        sweep(s * 20, 78, s * 100, 30, w=0.36, th=0.12, d0=0.08, mid=0.06)
    crown_fan([125, 160, 200, 235], 10, w=0.4, th=0.1, mid=0.03)


def tuck_lock(az, y_end, curl_in=0.12, w=0.34, th=0.14):
    """pasmo boba: spływa i podwija się do środka"""
    a = math.radians(az)
    side = V((math.sin(a), 0, -math.cos(a)))
    p2 = P(az, 14, 0.13)
    pts = [P(az - 12, 82, 0.06), P(az - 3, 52, 0.11), p2, p2 + side * 0.07 + V((0, -0.28, 0)),
           V((p2.x, y_end + 0.06, p2.z)) + side * 0.05, V((p2.x, y_end, p2.z)) - side * curl_in]
    lock(pts, w, th, n=18, push=False, point=4.0, tip=0.2)


@item("hair:hair-bob")
def _():
    scalp(hairline(0.43, -0.3, -0.34, temple=0.1), d=0.07)
    for az in (70, 90, 110, 130, 150, 170, 190, 210, 230, 250, 270, 290):
        tuck_lock(az, -0.42 - (0.04 if 120 < az < 240 else 0) + RNG.uniform(-0.02, 0.02), w=0.34)
    for az in (80, 120, 160, 200, 240, 280):
        tuck_lock(az + 2, -0.3, curl_in=0.06, w=0.26, th=0.1)
    for az0, az1, e in ((62, 30, 30), (52, 6, 31), (34, -18, 32), (10, -42, 31), (-16, -58, 29)):
        sweep(az0, 76, az1, e, w=0.34, th=0.11, d0=0.08, d1=0.09, mid=0.055)
    sweep(45, 72, 72, 18, w=0.3, th=0.11, d0=0.1)


@item("hair:hair-pixie")
def _():
    scalp(hairline(0.43, 0.08, -0.2))
    for i, (az1, e) in enumerate(((-66, 14), (-48, 26), (-28, 31), (-8, 36), (12, 42))):
        sweep(52 - i * 3, 66 + i * 4, az1, e, w=0.3, th=0.11, d0=0.08, d1=0.1, mid=0.07)
    for az1, e in ((62, 36), (88, 10)):
        sweep(40, 76, az1, e, w=0.28, th=0.1, mid=0.04)
    crown_fan([80, 105, 130, 155, 180, 205, 230, 255, 282], lambda a: -14 if 130 < a < 230 else 2, w=0.3, th=0.11, el0=80, curl=-10, mid=0.03)
    for s in (1, -1):
        lock([P(s * 56, 34, 0.08), P(s * 62, 10, 0.09), P(s * 56, -8, 0.07)], 0.16, 0.07, push=False, n=9)
    for az, a1 in ((130, 110), (165, 190), (200, 225)):
        lock([P(az, 78, 0.1), P(az, 66, 0.19), P(a1, 48, 0.2)], 0.24, 0.1, push=False, n=10)


def long_front(end_y=-1.0, w=0.24, wave=0.0, waves=2.5):
    """pasma po obu stronach twarzy spływające na ramiona"""
    for s in (1, -1):
        for az, zf, y in ((58, -0.62, end_y), (76, -0.58, end_y - 0.12)):
            pts = [P(s * az - s * 30, 80, 0.07), P(s * (az - 6), 48, 0.12), P(s * az, 12, 0.11), V((s * 0.74, -0.34, zf * 0.78)), V((s * 0.66, -0.68, zf)), V((s * 0.6, y, zf - 0.03))]
            lock(pts, w, 0.11, n=20, wave=wave * s, waves=waves, d=0.09)


def long_hair(end_y=-1.35, wave=0.0, waves=2.5, front=True, fr=True, jag=0.07, color="hair"):
    scalp(hairline(0.43, -0.05, -0.4, temple=0.15), color=color)
    back_curtain(end_y, wave=wave, waves=waves, jag=jag, w=0.36, th=0.12, color=color, n=24)
    if front:
        long_front(end_y + 0.42, wave=wave, waves=waves) if color == "hair" else None
    for s in (1, -1):
        hang(s * 92, 44, end_y + 0.4, w=0.3, wave=wave, waves=waves, zbias=0.62, color=color, n=22)
    if fr:
        curtain_fringe(10, 22)


@item("hair:hair-long")
def _():
    long_hair(-1.45)


@item("hair:hair-longwavy")
def _():
    long_hair(-1.5, wave=0.1, waves=3.0)


@item("hair:hair-bangs")
def _():
    long_hair(-1.3, fr=False)
    for i, az in enumerate((-46, -30, -15, 0, 15, 30, 46)):
        sweep(az * 0.5, 80, az, 27 + abs(az) * 0.04 + (i % 2) * 2, w=0.27, th=0.1, d0=0.08, d1=0.1, mid=0.055)


@item("hair:hair-emo")
def _():
    scalp(hairline(0.43, -0.12, -0.34, temple=0.05))
    # długa skośna grzywka zakrywająca jedno oko
    for i, (az1, e, w) in enumerate(((-52, -2, 0.3), (-34, 0, 0.34), (-18, 13, 0.34), (-2, 27, 0.32), (16, 36, 0.3))):
        sweep(62 - i * 4, 62 + i * 5, az1, e, w=w, th=0.11, d0=0.09, d1=0.1 + (0.02 if i % 2 else 0), mid=0.07)
    for az1, e in ((66, 20), (88, -14)):
        sweep(48, 74, az1, e, w=0.3, th=0.1, mid=0.05)
    sweep(-20, 70, -86, -20, w=0.34, th=0.11, mid=0.06)
    crown_fan([100, 124, 148, 172, 196, 220, 244, 266], -22, w=0.36, th=0.12, mid=0.045)
    for az in (112, 140, 168, 196, 224, 250):
        a = math.radians(az)
        b = P(az, -4, 0.09)
        lock([b + V((0, 0.2, 0)), b, b + V((math.sin(a) * 0.06, -0.3, -math.cos(a) * 0.06))], 0.26, 0.09, n=10, d=0.08)


def shag_tips(end_y, azs, curl=0.16, w=0.24, el0=30, zbias=None):
    for az in azs:
        a = math.radians(az)
        side = V((math.sin(a), 0, -math.cos(a)))
        p = P(az, el0, 0.1)
        y = end_y + RNG.uniform(-0.08, 0.08)
        mid = V((p.x * 1.02, lerp(p.y, y, 0.6), p.z * 1.02))
        tipp = V((p.x, y, p.z)) + side * curl
        if zbias is not None and y < -0.55:
            mid.z, tipp.z = max(mid.z, zbias), max(tipp.z, zbias + curl * 0.4)
        lock([P(az - 8, el0 + 30, 0.07), p, mid, tipp], w, 0.1, n=14, d=0.09)


@item("hair:hair-wolf")
def _():
    scalp(hairline(0.43, -0.1, -0.4, temple=0.1))
    crown_fan(range(80, 300, 22), 12, w=0.34, th=0.13, mid=0.07, jit=9)
    shag_tips(-0.28, [70, 92, 116, 244, 268, 290], curl=0.22)
    shag_tips(-0.5, [104, 130, 156, 180, 204, 230, 256], curl=0.24, w=0.26, el0=20)
    shag_tips(-1.2, [128, 148, 168, 188, 208, 232], curl=0.12, w=0.26, el0=2, zbias=0.62)
    shag_tips(-0.92, [116, 140, 180, 220, 244], curl=0.2, w=0.22, el0=0, zbias=0.64)
    for az1, e in ((-60, 14), (-38, 29), (-14, 33), (12, 31), (36, 28), (58, 12)):
        sweep(az1 * 0.25, 82, az1, e, w=0.24, th=0.1, mid=0.08, d1=0.11)


@item("hair:hair-wolfcut")
def _():
    # wolf cut: puszysta, warstwowa korona, grzywka curtain, pasma przy twarzy odchylone na zewnątrz,
    # z tyłu dłuższe, postrzępione warstwy do karku
    scalp(hairline(0.43, -0.06, -0.52, temple=0.12), d=0.08)
    crown_fan(range(60, 312, 18), 20, w=0.4, th=0.15, mid=0.1, jit=8, d0=0.1)
    curtain_fringe(8, 18, w=0.38)
    for s in (1, -1):
        hang(s * 64, 50, -0.12, w=0.3, th=0.12, flare=0.2, out=0.09)
        hang(s * 80, 44, -0.46, w=0.3, th=0.12, flare=0.24, out=0.09)
        sweep(s * 24, 80, s * 96, 26, w=0.38, th=0.13, d0=0.09, mid=0.08)
    back_curtain(-0.88, wave=0.05, waves=2.0, jag=0.16, flare=0.1, w=0.36, th=0.13)
    shag_tips(-1.02, [132, 156, 180, 204, 228], curl=0.14, w=0.3, el0=2, zbias=0.62)
    shag_tips(-0.62, [104, 118, 242, 256], curl=0.2, w=0.28, el0=16)


@item("hair:hair-mullet")
def _():
    scalp(hairline(0.42, 0.14, -0.35, temple=0.28))
    for i, az in enumerate((-44, -24, -4, 16, 36)):
        sweep(170 - i * 12, 66, az + 8, 36 - (i % 2) * 5, w=0.34, th=0.12, mid=0.06, az_mid=az)
    for s in (1, -1):
        for e0, e1 in ((46, 30), (30, 10)):
            sweep(s * 48, e0, s * 124, e1, w=0.26, th=0.08, d0=0.064)
    crown_fan([112, 140, 168, 196, 224, 250], 2, w=0.36, th=0.11, el0=78, mid=0.04)
    shag_tips(-1.05, [128, 148, 168, 188, 208, 232], curl=0.18, w=0.27, el0=12, zbias=0.62)
    shag_tips(-0.72, [112, 136, 158, 202, 224, 248], curl=0.24, w=0.22, el0=8, zbias=0.63)


def pulled_back(tx, ty, tz, azs, front_mid=0.06):
    """włosy zaczesane do punktu związania"""
    target = V((tx, ty, tz))
    for az in azs:
        a = abs(((az + 180) % 360) - 180)
        start = P(az, 34 if a < 60 else (14 if a < 120 else -18), 0.05)
        end = target
        pts = [start]
        for k in (0.28, 0.55, 0.8):
            q = start.lerp(end, k)
            # prowadzimy po powierzchni głowy
            dr = q.normalized() if q.length > 0.05 else V((0, 1, 0))
            el = math.degrees(math.asin(clamp(dr.y, -1, 1)))
            azq = math.degrees(math.atan2(dr.x, -dr.z))
            pts.append(P(azq, el, 0.07 + front_mid * math.sin(math.pi * k)))
        pts.append(end)
        lock(pts, 0.3, 0.1, push=True, d=0.07 + 0.012 * (az // 24 % 2), n=16, point=5.0, tip=0.25, base=0.72)


def side_wisps(end=-0.3, w=0.13):
    for s in (1, -1):
        lock([P(s * 36, 52, 0.09), P(s * 52, 28, 0.13), P(s * 58, 2, 0.11), V((s * 0.62, end, -0.66))], w, 0.07, n=14, d=0.08)


def front_swoop():
    for az0, az1, e in ((32, -30, 36), (24, -56, 24), (36, 56, 28)):
        sweep(az0, 62, az1, e, w=0.28, th=0.1, mid=0.08, d1=0.1)


ALL_AZ = list(range(0, 360, 19))


def tail_bundle(root, mids, count=7, r=0.15, spread=0.12, color="hair", w=None):
    root = V(root)
    for i in range(count):
        a = TAU * i / (count - 1) if i else 0
        off = V((math.cos(a), 0, math.sin(a) * 0.6)) * (spread if i else 0)
        pts = [root] + [V(m) + off * k for m, k in zip(mids, (0.7, 1.15, 0.9, 0.6, 0.4)[: len(mids)])]
        pts[-1] = pts[-1] + V((0, RNG.uniform(-0.08, 0.14) if i else -0.08, 0))
        clump(pts, lambda t, r=r: max(0.008, r * (0.55 + 0.75 * math.sin(math.pi * min(1, t * 1.1 + 0.08))) * (1 - t ** 3)), color, n=18, seg=9)


def tie(pos, R, color="#e63946", tilt=(0, 0, 0)):
    torus(pos, R, R * 0.36, color, seg=20, tseg=8, tilt=tilt)


@item("hair:hair-ponytail")
def _():
    scalp(hairline(0.43, 0.08, -0.28))
    pulled_back(0, 0.2, 0.75, ALL_AZ)
    front_swoop()
    side_wisps()
    tail_bundle((0, 0.22, 0.72), [(0, 0.18, 0.98), (0, -0.2, 1.06), (0, -0.62, 0.92), (0, -1.0, 0.86)], r=0.14, spread=0.11)
    tie((0, 0.21, 0.78), 0.15, tilt=(math.pi / 2, 0, 0))


@item("hair:hair-highponytail")
def _():
    scalp(hairline(0.43, 0.08, -0.28))
    pulled_back(0, 0.74, 0.48, ALL_AZ, front_mid=0.05)
    front_swoop()
    side_wisps()
    tail_bundle((0, 0.76, 0.5), [(0, 1.05, 0.82), (0, 0.76, 1.12), (0, 0.18, 1.08), (0, -0.46, 0.96)], r=0.15, spread=0.12)
    tie((0, 0.8, 0.54), 0.16, tilt=(-0.9, 0, 0))


@item("hair:hair-pigtails")
def _():
    scalp(hairline(0.43, 0.0, -0.3))
    for s in (1, -1):
        for az in (10, 32, 56, 80, 104, 128, 152, 176):
            a = az * s
            start = P(a, 34 if az < 60 else (6 if az < 120 else -18), 0.06)
            end = V((s * 0.72, 0.14, 0.24))
            mid = start.lerp(end, 0.5)
            lock([start, head_push(mid.normalized() * 1.0, 0.1), end], 0.27, 0.1, n=14, d=0.075, point=5, tip=0.25)
        tail_bundle((s * 0.72, 0.14, 0.24), [(s * 0.98, 0.1, 0.24), (s * 1.06, -0.24, 0.22), (s * 0.98, -0.62, 0.18), (s * 0.94, -0.92, 0.16)], r=0.165, spread=0.12)
        tie((s * 0.77, 0.13, 0.24), 0.13, tilt=(0, 0, math.pi / 2))
    for az in (-40, -20, 0, 20, 40):
        sweep(az * 0.3, 76, az, 32 + (abs(az) % 3), w=0.26, th=0.09, mid=0.06)


@item("hair:hair-braid")
def _():
    scalp(hairline(0.43, 0.05, -0.3))
    pulled_back(0, -0.02, 0.76, ALL_AZ)
    front_swoop()
    side_wisps(-0.34)
    plait((0, 0.1, 0.8), (0, -1.28, 0.8), 0.17, links=9, tail=False)
    tie((0, -1.28, 0.8), 0.09, "#e63946")
    for j in range(5):
        clump([V((0, -1.26, 0.8)), V(((j - 2) * 0.05, -1.42, 0.8 + (j % 2) * 0.04)), V(((j - 2) * 0.09, -1.6, 0.78))], lambda t: 0.06 * (1 - t) + 0.006, n=8, seg=6)


@item("hair:hair-twinbraids")
def _():
    scalp(hairline(0.43, -0.05, -0.32))
    for s in (1, -1):
        for az in (10, 34, 60, 86, 112, 140, 170):
            a = az * s
            start = P(a, 40 if az < 60 else 24, 0.07)
            end = V((s * 0.7, -0.14, 0.22))
            lock([start, head_push(start.lerp(end, 0.5).normalized() * 1.0, 0.11), end], 0.28, 0.1, n=14, d=0.08, point=5, tip=0.3)
        plait((s * 0.73, -0.12, 0.18), (s * 0.78, -1.34, -0.3), 0.15, links=8)
        tie((s * 0.78, -1.34, -0.3), 0.085, "#ff8fab")
    curtain_fringe(0, 24, w=0.32)


def bun(pos, r, color="hair", twist=1.0):
    """kok: spiralnie nawinięte pasma"""
    c = V(pos)
    ball(c, r * 1.7, color, seg=14, rings=9)
    for k in range(7):
        pts = []
        for i in range(9):
            t = i / 8
            a = k * TAU / 7 + t * 2.6 * twist
            ph = lerp(-0.9, 1.45, t)
            pts.append(c + V((math.cos(a) * math.cos(ph), math.sin(ph), math.sin(a) * math.cos(ph))) * r * 0.92)
        clump(pts, lambda t: r * 0.3 * (math.sin(math.pi * (0.1 + 0.85 * t)) ** 0.6), color, n=14, seg=8)


@item("hair:hair-bun")
def _():
    scalp(hairline(0.43, 0.1, -0.28))
    pulled_back(0, 0.78, 0.3, ALL_AZ)
    front_swoop()
    side_wisps(-0.2, 0.1)
    bun((0, 0.96, 0.26), 0.3)
    tie((0, 0.76, 0.24), 0.22, "#8d6e63", tilt=(0.3, 0, 0))


@item("hair:hair-topknot")
def _():
    scalp(hairline(0.45, 0.12, -0.3, temple=0.34))
    pulled_back(0, 0.74, 0.14, ALL_AZ, front_mid=0.03)
    tail_bundle((0, 0.7, 0.14), [(0, 0.9, 0.14), (0, 1.0, 0.2)], count=5, r=0.11, spread=0.03)
    bun((0, 1.06, 0.18), 0.21)
    tie((0, 0.8, 0.14), 0.13, "#e63946")
    for s in (1, -1):
        lock([P(s * 20, 60, 0.08), P(s * 40, 38, 0.15), P(s * 54, 14, 0.12), V((s * 0.68, -0.24, -0.6))], 0.15, 0.08, n=16)


@item("hair:hair-doublebuns")
def _():
    scalp(hairline(0.43, 0.05, -0.26))
    for s in (1, -1):
        for az in (6, 40, 78, 116, 152, 178):
            a = az * s
            start = P(a, 34 if az < 60 else (8 if az < 120 else -16), 0.06)
            end = V((s * 0.44, 0.74, 0.12))
            lock([start, head_push(start.lerp(end, 0.5) * 1.2, 0.1), end], 0.38, 0.09, n=14, d=0.075, point=5, tip=0.3)
        bun((s * 0.46, 0.9, 0.12), 0.27, twist=s)
        tie((s * 0.44, 0.73, 0.12), 0.19, "#ff8fab", tilt=(0, 0, -s * 0.35))
    for az in (-36, -16, 4, 24):
        sweep(az * 0.3 + 6, 76, az, 33, w=0.28, th=0.09, mid=0.06)
    side_wisps(-0.26, 0.12)


@item("hair:hair-spacebuns")
def _():
    scalp(hairline(0.43, -0.05, -0.34))
    for s in (1, -1):
        for az in (6, 40, 78, 116, 152, 178):
            a = az * s
            start = P(a, 34 if az < 60 else (-4 if az < 120 else -22), 0.06)
            end = V((s * 0.52, 0.74, 0.06))
            lock([start, head_push(start.lerp(end, 0.5) * 1.2, 0.1), end], 0.38, 0.09, n=14, d=0.075, point=5, tip=0.3)
        bun((s * 0.56, 0.94, 0.06), 0.31, twist=s)
        tie((s * 0.52, 0.74, 0.06), 0.21, "#ff8fab", tilt=(0, 0, -s * 0.45))
        tail_bundle((s * 0.56, 0.74, 0.3), [(s * 0.82, 0.4, 0.44), (s * 0.82, -0.1, 0.4), (s * 0.74, -0.6, 0.56)], count=4, r=0.085, spread=0.05)
    curtain_fringe(4, 24, w=0.3)
    side_wisps(-0.4, 0.14)


@item("hair:hair-dreads")
def _():
    scalp(hairline(0.43, 0.05, -0.3), bumps=0.035, d=0.065)
    rng = random.Random(5)
    for ring, el, cnt in ((0, 74, 8), (1, 52, 14), (2, 28, 18)):
        for i in range(cnt):
            az = i * 360 / cnt + ring * 13
            a = abs(((az + 180) % 360) - 180)
            if a < 52:
                continue
            rad = math.radians(az)
            side = V((math.sin(rad), 0, -math.cos(rad)))
            p0 = P(az - 6, min(86, el + 22), 0.06)
            p1 = P(az, el, 0.13 + ring * 0.01)
            end_y = -0.75 - rng.uniform(0, 0.35) + ring * 0.08
            p2 = P(az, min(el - 20, 4), 0.17) + side * 0.03
            p3 = V((p2.x * 1.05, end_y, p2.z * 1.05))
            if p3.y < -0.6 and p3.z < 0.66 and abs(p3.x) < 1.0:
                p3.z = 0.66 if p3.z > -0.2 else p3.z
            pts = [body_push(q, 0.075) for q in catmull([p0, p1, p2, p2.lerp(p3, 0.5), p3], 18)]
            clump(pts, lambda t: 0.068 * (1 - 0.2 * t) if t < 0.97 else 0.035, n=18, seg=7, bumps=0.22)
            if (i + ring) % 3 == 0:
                k = int(18 * 0.82)
                tie(pts[k], 0.062, ["#e63946", "#ffd60a", "#52b788"][i % 3])
    for s in (1, -1):
        for az, e in ((24, 36), (46, 28)):
            clump([P(s * 6, 80, 0.07), P(s * az * 0.7, 56, 0.17), P(s * az, e, 0.12)], 0.065, n=10, seg=7, bumps=0.2)


@item("hair:hair-beehive")
def _():
    scalp(hairline(0.43, 0.08, -0.34))
    # wysoki, nawinięty "ul"
    for k in range(16):
        pts = []
        for i in range(14):
            t = i / 13
            a = k * TAU / 16 + t * 2.0
            y = lerp(0.52, 1.82, t)
            r = lerp(0.68, 0.14, t ** 1.7)
            pts.append(V((math.cos(a) * r, y, 0.08 + math.sin(a) * r * 0.92 + t * 0.05)))
        lock(pts, 0.34, 0.15, push=False, n=20, up=lambda p: V((p.x, 0.15, p.z - 0.1)).normalized(), point=5, tip=0.3, root=0.8)
    ball((0, 0.92, 0.1), (1.0, 1.1, 0.92), "hair")
    ball((0, 1.62, 0.12), (0.52, 0.56, 0.5), "hair")
    torus((0, 0.74, 0.06), 0.64, 0.05, "#e63946", sz=0.94, seg=40)
    for az in (-44, -20, 4, 30):
        sweep(az + 36, 66, az - 8, 34, w=0.3, th=0.11, mid=0.08)
    for az in (100, 140, 180, 220, 260):
        sweep(az, 36, az, -18, w=0.34, th=0.1, mid=0.05)
    side_wisps(-0.3, 0.13)


@item("hair:hair-elf")
def _():
    scalp(hairline(0.43, -0.05, -0.4, temple=0.12))
    back_curtain(-1.65, wave=0.035, waves=1.5, jag=0.12, w=0.36, th=0.11, n=24)
    for s in (1, -1):
        hang(s * 94, 44, -1.1, w=0.28, zbias=0.62, n=22)
        # cienkie warkoczyki przy twarzy
        lock([P(s * 4, 78, 0.08), P(s * 30, 56, 0.15), P(s * 56, 30, 0.14), P(s * 66, 2, 0.12), V((s * 0.7, -0.5, -0.5)), V((s * 0.62, -0.9, -0.62))], 0.24, 0.1, n=20)
        plait((s * 0.58, 0.3, -0.66), (s * 0.56, -0.98, -0.66), 0.062, links=11)
        tie((s * 0.56, -0.98, -0.66), 0.045, "#c9a227")
        sweep(s * 2, 70, s * 86, 40, w=0.28, th=0.1, mid=0.07)
    # srebrna opaska
    pts = [P(a, 36 if abs(a) < 50 else 40, 0.15) for a in range(-100, 101, 20)]
    tube(pts, 0.022, "#e9d8a6", seg=6, n=34)
    ball(P(0, 36, 0.17), (0.11, 0.15, 0.05), "#52b788")


@item("hair:hair-viking")
def _():
    scalp(hairline(0.43, -0.05, -0.34))
    back_curtain(-1.05, wave=0.05, waves=2.0, jag=0.14, w=0.34, th=0.13)
    for i, az in enumerate((-40, -16, 8, 32)):
        sweep(az * 0.7 - 6, 40, 180 - az, 30, w=0.34, th=0.15, d0=0.07, mid=0.08, el_mid=88)
    for s in (1, -1):
        sweep(s * 40, 44, s * 112, 0, w=0.3, th=0.11, mid=0.05)
        plait((s * 0.72, 0.02, -0.18), (s * 0.7, -1.25, -0.58), 0.165, links=7, tail=True)
        tie((s * 0.7, -1.25, -0.58), 0.1, "#c9a227")
        tie((s * 0.71, -0.55, -0.37), 0.14, "#c9a227", tilt=(0.3, 0, 0))
    # rzemień wokół głowy
    pts = [P(a, 34, 0.17) for a in range(0, 361, 24)]
    tube(pts, 0.038, "#8b5a2b", seg=7, n=64, flat=1.6)


@item("hair:hair-anime")
def _():
    scalp(hairline(0.43, 0.0, -0.28))
    crown_fan(range(96, 280, 23), -4, w=0.36, th=0.13, mid=0.06)
    for ring, el, cnt, L in ((0, 54, 9, 0.52), (1, 74, 6, 0.6), (2, 24, 8, 0.4)):
        for i in range(cnt):
            az = i * 360 / cnt + ring * 25 + 8
            a = abs(((az + 180) % 360) - 180)
            if a < 55:
                continue
            base = P(az - 10, el + 8, 0.05)
            mid = P(az, el, 0.24)
            out = head_normal(mid)
            tipp = mid + out * L * 0.72 + V((0.08, 0.08 - (0.34 if ring == 2 else 0), 0.06))
            lock([base, mid, tipp], 0.38, 0.17, push=False, n=12, point=1.5, tip=0.02)
    for az1, e, w in ((-56, 10, 0.22), (-34, 28, 0.28), (-8, 20, 0.2), (8, 34, 0.28), (32, 29, 0.28), (56, 14, 0.22)):
        sweep(az1 * 0.2 + 4, 80, az1, e, w=w, th=0.11, mid=0.1, d1=0.13, point=1.6)
    for s in (1, -1):
        lock([P(s * 40, 52, 0.1), P(s * 58, 22, 0.15), P(s * 62, -6, 0.12), V((s * 0.66, -0.56, -0.6))], 0.22, 0.1, n=16, point=1.5)
    # sterczący kosmyk
    lock([V((0, 0.66, -0.05)), V((-0.06, 1.0, -0.18)), V((0.1, 1.2, -0.4)), V((0.26, 1.12, -0.5))], 0.14, 0.07, push=False, n=14)


RATIO = 0.3
RAINBOW = ["#ff4d6d", "#ff9f1c", "#ffd60a", "#52b788", "#3a86ff", "#8338ec"]


@item("hair:hair-rainbow")
def _():
    scalp(hairline(0.43, -0.05, -0.4, temple=0.14), color=RAINBOW[5])
    azs = [75, 91, 107, 123, 139, 155, 171, 187, 203, 219, 235, 251, 267, 283]
    for i, az in enumerate(azs):
        c = RAINBOW[min(5, int(i * 6 / len(azs)))]
        hang(az, 46, -0.95 - (0.12 if 110 < az < 250 else 0) + RNG.uniform(-0.08, 0.08), w=0.34, th=0.13, wave=0.07, waves=1.8, flare=0.1, zbias=0.64, color=c, base=0.86, n=22, out=0.07 + (i % 2) * 0.02)
    for i, (e0, e1) in enumerate(((34, 12), (44, 20), (54, 28), (66, 31), (76, 38), (84, 48))):
        sweep(52, e0 + 22 if e0 < 66 else 78, -60 + i * 4, e1, w=0.3, th=0.13, d0=0.08, mid=0.08, color=RAINBOW[i], base=0.86)
    for i, az in enumerate((72, 108, 144, 180)):
        sweep(50, 80, az, 14, w=0.34, th=0.1, mid=0.04, color=RAINBOW[(i + 2) % 6], base=0.86)


@item("hair:hair-flame")
def _():
    scalp(hairline(0.43, 0.05, -0.3), color="#c1121f", sh=0.8)
    rng = random.Random(9)
    cols = ["#e63946", "#ff6b00", "#ffb000", "#ffd60a"]
    for el, cnt, L, c in ((2, 16, 0.4, 0), (24, 14, 0.44, 0), (44, 11, 0.56, 1), (64, 8, 0.74, 2), (84, 4, 0.92, 3)):
        for i in range(cnt):
            az = i * 360 / cnt + el
            a = abs(((az + 180) % 360) - 180)
            if el < 30 and a < 70 or el < 10 and a < 100:
                continue
            e = el if not (el < 50 and a < 60) else el + 6
            base = P(az, e - 8, 0.05)
            out = head_normal(base)
            h = L * rng.uniform(0.8, 1.2)
            wig = rng.uniform(-0.14, 0.14)
            pts = [base, base + out * 0.14 + V((wig, h * 0.35, 0.05)), base + out * 0.12 + V((-wig, h * 0.7, 0.1)), base + out * 0.12 + V((wig * 0.5, h * 1.05, 0.2))]
            lock(pts, 0.36, 0.17, cols[c], push=False, n=14, point=1.3, tip=0.02, em=True, root=0.9, base=0.82, up=head_normal)
            if c < 3:
                p2 = [q.lerp(base, 0.35) + out * 0.07 for q in pts]
                lock(p2, 0.18, 0.09, cols[c + 1], push=False, n=10, point=1.3, tip=0.02, em=True)
    for az1, e in ((-46, 26), (-14, 33), (20, 30), (48, 24)):
        sweep(az1 * 0.3, 74, az1, e, w=0.28, th=0.1, mid=0.08, color="#ff6b00", em=True, base=0.8)


@item("hair:hair-galaxy")
def _():
    deep, mid, light = "#3c1d8f", "#5a32c8", "#8a5cf0"
    scalp(hairline(0.43, -0.05, -0.4, temple=0.15), color=deep, sh=0.7)
    azs = [60, 78, 96, 114, 132, 150, 168, 186, 204, 222, 240, 258, 276, 296]
    for i, az in enumerate(azs):
        c = [deep, mid, light, mid][i % 4]
        end = -1.35 + RNG.uniform(-0.1, 0.1)
        if az < 70 or az > 290:
            end = -0.75
        hang(az, 46, end, w=0.36, th=0.12, wave=0.08, waves=2.2, flare=0.08, zbias=0.64, color=c, base=0.82, n=24, out=0.07 + (i % 2) * 0.02)
    for s, c in ((1, mid), (-1, light)):
        sweep(8, 66, s * 42, 32, w=0.34, th=0.1, mid=0.07, color=c, base=0.82)
        sweep(8 + s * 6, 76, s * 68, 20, w=0.34, th=0.1, mid=0.08, color=deep, base=0.85)
    crown_fan([130, 180, 230], 14, w=0.4, color=mid, base=0.82)
    rng = random.Random(4)
    for i in range(26):
        az = rng.uniform(50, 310)
        el = rng.uniform(-8, 70)
        p = P(az, el, 0.21)
        n = head_normal(p)
        s = rng.uniform(0.035, 0.085)
        yaw = math.atan2(n.x, n.z)
        extrude(star(4, s * 0.28, s), 0.03, ["#ffffff", "#7df9ff", "#ffd6ff"][i % 3], center=p, tilt=(-math.asin(clamp(n.y, -1, 1)), yaw, 0), em=True, ao=False)


# ---------------- fryzury nastolatków: emo, scene, grunge, skater, punk, alt ----------------

def fade(sh=0.42):
    """krótko wycieniowane boki i tył (fade / undercut)"""
    scalp(hairline(0.45, 0.14, -0.22, temple=0.32), d=0.03, rows=16, seg=72, groove=0.04, bumps=0.012, sh=sh)


@item("hair:hair-emostreak")
def _():
    ITEMS["hair:hair-emo"]()
    # różowe pasemka w skośnej grzywce
    for i, (az1, e, w) in enumerate(((-44, 2, 0.2), (-24, 14, 0.2))):
        sweep(60 - i * 6, 66 + i * 6, az1, e, w=w, th=0.08, d0=0.13, d1=0.15, mid=0.1, color="#ff4fa3", base=0.84)
    sweep(-24, 72, -92, -12, w=0.2, th=0.08, mid=0.09, d0=0.12, d1=0.13, color="#ff4fa3", base=0.84)


@item("hair:hair-scene")
def _():
    # tapirowana korona z tyłu, długa grzywka na oko, postrzępione warstwy do brody
    scalp(hairline(0.43, -0.12, -0.36, temple=0.05))
    # tapir: warstwy pasm uniesione nad koroną i postrzępione kolce z tyłu
    crown_fan(range(90, 280, 20), 20, w=0.4, th=0.14, el0=84, mid=0.2, d0=0.1, jit=8)
    crown_fan(range(100, 270, 26), 44, w=0.36, th=0.13, el0=88, mid=0.26, d0=0.14, jit=6)
    for az in range(110, 260, 24):
        base = P(az, 62, 0.2)
        out = head_normal(base)
        tipp = base + out * 0.3 + V((0, 0.1, 0.12))
        lock([P(az - 6, 80, 0.16), base + out * 0.08, tipp], 0.34, 0.13, push=False, n=12, point=1.6, tip=0.05, root=0.9)
    for i, (az1, e, w) in enumerate(((-56, -10, 0.32), (-38, -6, 0.34), (-20, 8, 0.34), (-4, 22, 0.32), (14, 34, 0.3))):
        sweep(66 - i * 4, 64 + i * 5, az1, e, w=w, th=0.12, d0=0.1, d1=0.11, mid=0.08)
    sweep(44, 76, 80, 8, w=0.3, th=0.1, mid=0.05)
    shag_tips(-0.3, [66, 90, 112, 248, 270, 292], curl=0.2, w=0.26)
    shag_tips(-0.5, [128, 150, 172, 194, 216, 238], curl=0.18, w=0.28, el0=16, zbias=0.62)


@item("hair:hair-sidecut")
def _():
    # jeden bok wygolony, długa góra zaczesana na drugą stronę i opadająca do brody
    fade(0.4)
    for i, (az1, e) in enumerate(((44, 36), (62, 24), (80, 6), (98, -14), (118, -20))):
        sweep(-48 + i * 8, 64 + i * 4, az1, e, w=0.38, th=0.13, d0=0.09, d1=0.11, mid=0.1, el_mid=86)
    for az1, e in ((-6, 30), (14, 26), (30, 16)):
        sweep(-40, 70, az1, e, w=0.34, th=0.12, d0=0.09, d1=0.11, mid=0.09)
    for az in (70, 92, 114):
        hang(az, 40, -0.55 + RNG.uniform(-0.06, 0.06), w=0.3, th=0.12, flare=0.08, out=0.1)
    crown_fan([150, 175, 200], -10, w=0.38, th=0.12, el0=84, mid=0.06)


@item("hair:hair-grunge")
def _():
    # do ramion, przedziałek na środku, potargane, z odstającymi kosmykami
    scalp(hairline(0.43, -0.08, -0.42, temple=0.12))
    curtain_fringe(0, 14, w=0.34)
    back_curtain(-0.78, wave=0.07, waves=2.2, jag=0.2, flare=0.14, w=0.36, th=0.13)
    for s in (1, -1):
        hang(s * 66, 48, -0.42, w=0.3, th=0.12, wave=0.07 * s, waves=2.0, flare=0.16, out=0.09)
        hang(s * 82, 42, -0.66, w=0.3, th=0.12, wave=-0.06 * s, waves=2.3, flare=0.18, out=0.09)
    crown_fan([120, 150, 180, 210, 240], 6, w=0.4, th=0.12, mid=0.05, jit=12, curl=8)
    for i in range(10):
        az = 70 + i * 23
        el = 30 + (i * 13 % 40)
        p0 = P(az, el, 0.12)
        out = head_normal(p0)
        lock([P(az - 10, el + 14, 0.09), p0, p0 + out * 0.2 + V((RNG.uniform(-0.1, 0.1), -0.18, 0.04))], 0.18, 0.08, push=False, n=9)


@item("hair:hair-curtains")
def _():
    # e-boy: przedziałek na środku, grzywka rozchodząca się na boki, krótszy tył
    scalp(hairline(0.43, 0.1, -0.24, temple=0.22))
    for s in (1, -1):
        for k, (a1, e) in enumerate(((22, 18), (42, 14), (62, 20))):
            sweep(s * 2, 82 - k * 4, s * a1, e, w=0.34, th=0.13, d0=0.09, d1=0.12, mid=0.1, el_mid=60)
        sweep(s * 30, 66, s * 86, 6, w=0.32, th=0.11, mid=0.06)
        sweep(s * 50, 56, s * 110, -2, w=0.3, th=0.1, mid=0.05)
    crown_fan([120, 145, 170, 195, 220, 245], lambda a: -14 if 135 < a < 225 else -2, w=0.36, th=0.12, el0=84, mid=0.05)


@item("hair:hair-crop")
def _():
    # krótka prosta grzywka i krótkie, wycieniowane boki
    fade(0.4)
    for i, az in enumerate((-54, -36, -18, 0, 18, 36, 54)):
        sweep(az * 0.3, 88, az, 40 + (i % 2) * 3 + abs(az) * 0.05, w=0.3, th=0.14, d0=0.1, d1=0.1, mid=0.07)
    crown_fan([80, 105, 130, 155, 180, 205, 230, 255, 280], 44, w=0.36, th=0.13, el0=88, mid=0.05, d0=0.09)
    for i in range(9):
        az = i * 40 + RNG.uniform(-10, 10)
        b = P(az, 78, 0.1)
        out = head_normal(b)
        lock([b, b + out * 0.12 + V((0, 0.02, -0.05))], 0.22, 0.1, push=False, n=6, point=1.5, tip=0.05)


@item("hair:hair-fluffy")
def _():
    # puszyste loczki na górze i na czole, krótkie boki
    fade(0.38)
    ball((0, 0.66, -0.02), (1.28, 0.42, 1.28), "hair", e=0.9)
    rng = random.Random(21)
    for el, cnt, dd in ((88, 3, 0.2), (72, 8, 0.18), (56, 12, 0.16), (42, 9, 0.15)):
        for i in range(cnt):
            az = i * 360 / cnt + el
            a = abs(((az + 180) % 360) - 180)
            if el == 42 and a > 70:
                continue
            s = P(az - 8, el + 10, 0.1)
            t = P(az + 10, el - 9, dd + 0.04)
            ringlet(s, t, 0.1, 1.2, 0.09, phase=rng.uniform(0, 6))
    for az in (-44, -24, -4, 16, 36):
        s = P(az, 46, 0.14)
        ringlet(s, V((s.x * 1.02, 0.32, s.z - 0.05)), 0.08, 1.3, 0.08, phase=rng.uniform(0, 6))


@item("hair:hair-skater")
def _():
    # dłuższe, zaczesane na bok, zakrywa czoło i uszy, końcówki odgięte na zewnątrz
    scalp(hairline(0.43, -0.12, -0.42, temple=0.08))
    for i, (az1, e, w) in enumerate(((-72, 4, 0.3), (-52, 16, 0.34), (-32, 24, 0.36), (-12, 28, 0.36), (8, 30, 0.34), (28, 34, 0.3))):
        sweep(56 - i * 3, 70 + i * 3, az1, e, w=w, th=0.12, d0=0.09, d1=0.11, mid=0.08)
    sweep(40, 76, 84, 4, w=0.32, th=0.11, mid=0.06)
    crown_fan(range(100, 290, 22), -12, w=0.38, th=0.12, mid=0.05)
    shag_tips(-0.28, [70, 94, 266, 290], curl=0.24, w=0.26)
    shag_tips(-0.42, [118, 140, 162, 184, 206, 228, 250], curl=0.22, w=0.28, el0=14, zbias=0.62)


@item("hair:hair-punkspikes")
def _():
    # wielkie, sztywne kolce na całej głowie (liberty spikes)
    mohawk_base()
    for ring, el, cnt, L in ((0, 46, 9, 0.62), (1, 70, 6, 0.82), (2, 89, 1, 0.9)):
        for i in range(cnt):
            az = i * 360 / cnt + ring * 20 + 10
            a = abs(((az + 180) % 360) - 180)
            if ring == 0 and a < 40:
                continue
            base = P(az, el - 4, 0.03)
            out = head_normal(base)
            tipp = base + (out + V((0, 0.55, 0))).normalized() * L * RNG.uniform(0.9, 1.08)
            lock([base, base.lerp(tipp, 0.5) + out * 0.03, tipp], 0.34, 0.3, push=False, n=10, root=0.98, point=1.2, tip=0.02, ridges=False, base=0.78)


@item("hair:hair-halfup")
def _():
    long_hair(-1.3)
    # górne pasma zebrane w mały kucyk z tyłu głowy
    tail_bundle((0, 0.56, 0.76), [(0, 0.76, 1.0), (0, 0.48, 1.16), (0, 0.06, 1.12), (0, -0.3, 1.02)], count=5, r=0.12, spread=0.07)
    tie((0, 0.56, 0.8), 0.13, "#2b2b2b", tilt=(1.1, 0, 0))


@item("hair:hair-bubble")
def _():
    scalp(hairline(0.43, 0.08, -0.28))
    pulled_back(0, 0.74, 0.48, ALL_AZ, front_mid=0.05)
    front_swoop()
    side_wisps()
    # kucyk bąbelkowy: kolejne "bąbelki" przewiązane gumkami
    path = catmull([V((0, 0.8, 0.56)), V((0, 0.96, 0.86)), V((0, 0.6, 1.12)), V((0, 0.0, 1.1)), V((0, -0.62, 0.98)), V((0, -0.98, 0.92))], 60)
    bubbles = 4
    clump(path, lambda t: 0.055 + 0.15 * abs(math.sin(math.pi * min(1.0, t * 1.02) * bubbles)) ** 0.7 * (1 - t * 0.35), n=60, seg=12)
    tie(path[0], 0.15, "#ff8fab", tilt=(-0.9, 0, 0))
    for k in range(1, bubbles):
        i = int(len(path) * k / bubbles / 1.02)
        p = path[i]
        t = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        tie(p, 0.085, "#ff8fab", tilt=(math.acos(clamp(t.y, -1, 1)) * (1 if t.z > 0 else -1), 0, 0))


@item("hair:hair-afropuffs")
def _():
    scalp(hairline(0.43, 0.04, -0.28), d=0.06, bumps=0.03)
    for s in (1, -1):
        for az in (8, 40, 76, 112, 150, 178):
            a = az * s
            start = P(a, 34 if az < 60 else (6 if az < 120 else -18), 0.06)
            end = V((s * 0.5, 0.78, 0.08))
            lock([start, head_push(start.lerp(end, 0.5) * 1.15, 0.09), end], 0.36, 0.09, n=14, d=0.07, point=5, tip=0.3)
        sculpted(V((s * 0.6, 1.02, 0.08)), V((0.82, 0.74, 0.78)), "hair", bump=0.05, freq=11.0, face_y=-9, seg=40, rings=28)
        tie((s * 0.52, 0.76, 0.08), 0.2, "#ffd60a", tilt=(0, 0, -s * 0.5))


@item("hair:hair-boxbraids")
def _():
    scalp(hairline(0.43, 0.02, -0.32), bumps=0.02, d=0.06)
    rng = random.Random(15)
    for ring, el, cnt in ((0, 78, 8), (1, 58, 14), (2, 36, 18), (3, 14, 18)):
        for i in range(cnt):
            az = i * 360 / cnt + ring * 11
            a = abs(((az + 180) % 360) - 180)
            if a < 48:
                continue
            rad = math.radians(az)
            side = V((math.sin(rad), 0, -math.cos(rad)))
            p0 = P(az - 4, min(86, el + 18), 0.06)
            p1 = P(az, el, 0.1 + ring * 0.01)
            p2 = P(az, min(el - 16, 2), 0.13) + side * 0.02
            end_y = -1.25 - rng.uniform(0, 0.25) + (0.15 if a < 80 else 0)
            p3 = V((p2.x * 1.04, end_y, p2.z * 1.04))
            pts = [body_push(q, 0.06) for q in catmull([p0, p1, p2, p2.lerp(p3, 0.5), p3], 22)]
            clump(pts, lambda t: 0.05 * (1 - 0.25 * t) if t < 0.97 else 0.028, n=22, seg=6)
            if (i + ring) % 4 == 0:
                tie(pts[-3], 0.045, "#ffc300")
    # dwa warkoczyki z przodu założone za uszy
    for s in (1, -1):
        clump([P(s * 10, 80, 0.07), P(s * 34, 56, 0.15), P(s * 62, 24, 0.14), V((s * 0.7, -0.3, 0.0)), V((s * 0.72, -1.0, 0.1))], 0.05, n=20, seg=6)


@item("hair:hair-ombre")
def _():
    long_hair(-1.45, wave=0.06, waves=2.5)
    # końcówki w stałym kolorze: przejście w dwóch krokach
    recolor(lambda c: c.y < -0.55, "#ff8fab")
    recolor(lambda c: c.y < -0.95, "#ffb3c6", src="#ff8fab")


@item("hair:hair-splitdye")
def _():
    long_hair(-1.25)
    # lewa połowa (z punktu widzenia postaci) czarna
    recolor(lambda c: c.x > 0.0, "#161616")


exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "items.py"), encoding="utf-8").read())


# ---------------------------------------------------------------- budowanie w Blenderze i eksport

def to_bl(p):
    return (p.x, p.z, p.y)


def dome_top(p):
    """płaski czubek głowy -> zaokrąglona czupryna"""
    if p.y <= 0.46:
        return p
    k = max(0.0, 1 - (p.x * p.x + p.z * p.z) / 0.86) ** 0.8
    return V((p.x, p.y + 0.17 * smooth((p.y - 0.46) / 0.22) * k, p.z))


def decimate(me):
    """upraszcza siatkę (zachowuje jasność wierzchołków)"""
    n = len(me.polygons)
    if n <= 160:
        return me
    ob = bpy.data.objects.new("dec", me)
    bpy.context.scene.collection.objects.link(ob)
    mod = ob.modifiers.new("d", "DECIMATE")
    mod.ratio = max(RATIO, 140 / n)
    mod.use_collapse_triangulate = True
    out = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    name = me.name
    bpy.data.objects.remove(ob)
    bpy.data.meshes.remove(me)
    out.name = name
    return out


def build_item(key, collection):
    """tworzy obiekty Blendera i zwraca listę części z policzonymi wierzchołkami"""
    global CUR, RNG
    CUR = []
    RNG = random.Random(zlib.crc32(key.encode()))
    ITEMS[key]()
    kind = key.split(":")[0]
    if kind == "hair":
        for pt in CUR:
            pt["v"] = [dome_top(p) for p in pt["v"]]
    # bryły zasłaniające (do cieniowania zakamarków)
    objs = []
    all_v, all_f = [], []
    for i, pt in enumerate(CUR):
        me = bpy.data.meshes.new(f"{key}:{i}")
        me.from_pydata([to_bl(p) for p in pt["v"]], [], [list(f) for f in pt["f"]])
        me.validate()
        bm = bmesh.new()
        bm.from_mesh(me)
        bm.verts.ensure_lookup_table()
        sh = pt["shade"]
        lay = bm.verts.layers.float.new("shade")
        for j, v in enumerate(bm.verts):
            v[lay] = sh[j] if sh and len(sh) == len(bm.verts) else 0.8 + pt.get("tint", 0.0)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0015)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bmesh.ops.triangulate(bm, faces=bm.faces)
        bm.to_mesh(me)
        bm.free()
        me = decimate(me)
        for poly in me.polygons:
            poly.use_smooth = True
        me.set_sharp_from_angle(angle=math.radians(pt["sharp"]))
        if pt["alpha"] > 0.99 and not pt["spin"]:
            base = len(all_v)
            all_v += [v.co.copy() for v in me.vertices]
            all_f += [[base + vi for vi in p.vertices] for p in me.polygons]
        objs.append((pt, me))
    # ciało
    def box(cx, cy, cz, sx, sy, sz):
        base = len(all_v)
        for dx in (-1, 1):
            for dy in (-1, 1):
                for dz in (-1, 1):
                    all_v.append(V(to_bl(V((cx + dx * sx / 2, cy + dy * sy / 2, cz + dz * sz / 2)))))
        for f in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)):
            all_f.append([base + i for i in f])

    if kind in ("hair", "hat", "acc"):
        box(0, 0, 0, 1.2, 1.2, 1.2)
        box(0, -1.6, 0, 2, 2, 1)
    else:
        box(0, 0, 0, 2, 2, 1)
        box(0, 1.6, 0, 1.2, 1.2, 1.2)
    tree = BVHTree.FromPolygons(all_v, all_f)
    ga = math.pi * (3 - math.sqrt(5))
    dirs = []
    for i in range(20):
        z = 1 - (i + 0.5) / 20
        r = math.sqrt(1 - z * z)
        dirs.append(V((math.cos(i * ga) * r, math.sin(i * ga) * r, z)))
    out = []
    for oi, (pt, me) in enumerate(objs):
        shade = [d.value for d in me.attributes["shade"].data]
        # cieniowanie zakamarków (AO) wypiekane w jasność wierzchołków
        vn = [v.normal.copy() for v in me.vertices]
        ao = [1.0] * len(me.vertices)
        if pt["ao"] and not pt["em"] and pt["alpha"] > 0.99 and not pt["spin"]:
            for vi, v in enumerate(me.vertices):
                n = vn[vi]
                t = n.orthogonal().normalized()
                b = n.cross(t)
                origin = v.co + n * 0.012
                hit = 0.0
                for d in dirs:
                    dd = t * d.x + b * d.y + n * d.z
                    h = tree.ray_cast(origin, dd, 0.35)
                    if h[0] is not None:
                        hit += 1 - h[3] / 0.35 * 0.6
                ao[vi] = 1 - hit / len(dirs)
        normals = me.corner_normals
        pivot = V(pt["spin"]) if pt["spin"] else V((0, 0, 0))
        lookup, verts, tris = {}, [], []
        for poly in me.polygons:
            tri = []
            for li in poly.loop_indices:
                vi = me.loops[li].vertex_index
                co = me.vertices[vi].co
                nb = V(normals[li].vector)
                p = V((co.x, co.z, co.y)) - pivot
                n = V((nb.x, nb.z, nb.y))
                u = clamp(shade[vi] * (0.55 + 0.45 * ao[vi]) + (0.02 if pt["color"] != "hair" else 0.03), 0, 1)
                rec = (
                    clamp(round(p.x * 1024), -32767, 32767), clamp(round(p.y * 1024), -32767, 32767), clamp(round(p.z * 1024), -32767, 32767),
                    round(n.x * 31) * 4, round(n.y * 31) * 4, round(n.z * 31) * 4, round(u * 63) * 4,
                )
                idx = lookup.get(rec)
                if idx is None:
                    idx = lookup[rec] = len(verts)
                    verts.append(rec)
                tri.append(idx)
            if len(set(tri)) < 3:
                continue
            # kolejność wierzchołków jak w Apexie: iloczyn wektorowy zgodny z normalną
            a, b, c = (V(verts[i][:3]) for i in tri)
            n = sum((V(verts[i][3:6]) for i in tri), V((0, 0, 0)))
            if (b - a).cross(c - a).dot(n) < 0:
                tri = [tri[0], tri[2], tri[1]]
            tris.append(tri)
        assert len(verts) < 65536, key
        out.append(dict(color=pt["color"], alpha=pt["alpha"], em=pt["em"], spin=pt["spin"], verts=verts, tris=tris))
        # obiekt do pliku .blend
        ob = bpy.data.objects.new(me.name, me)
        collection.objects.link(ob)
        mname = f"{pt['color']}{'e' if pt['em'] else ''}{pt['alpha']}"
        mat = bpy.data.materials.get(mname)
        if not mat:
            mat = bpy.data.materials.new(mname)
            hx = "#5b3720" if pt["color"] == "hair" else pt["color"]
            lin = [((int(hx[i : i + 2], 16) / 255) ** 2.2) for i in (1, 3, 5)]
            mat.diffuse_color = (*lin, pt["alpha"])
        me.materials.append(mat)
    return out


def merge(parts):
    """łączy części o tym samym wyglądzie w jedną siatkę (mniej wywołań rysowania)"""
    groups = {}
    for p in parts:
        k = (p["color"], p["alpha"], p["em"], tuple(p["spin"]) if p["spin"] else None)
        g = groups.get(k)
        if g is None or len(g["verts"]) + len(p["verts"]) > 65000:
            g = dict(color=p["color"], alpha=p["alpha"], em=p["em"], spin=p["spin"], verts=[], tris=[])
            while k in groups:
                k = k + (1,)
            groups[k] = g
        base = len(g["verts"])
        g["verts"] += p["verts"]
        g["tris"] += [[base + i for i in t] for t in p["tris"]]
    return list(groups.values())


def delta(values):
    prev = 0
    out = []
    for v in values:
        out.append((v - prev) & 0xFFFF)
        prev = v
    return out


def split16(values):
    """najpierw młodsze bajty, potem starsze - dużo lepiej się pakuje"""
    return bytes(v & 255 for v in values) + bytes(v >> 8 for v in values)


def planes(verts):
    """kolumnami: x, y, z (różnice int16), normalne i jasność (różnice bajtów)"""
    out = bytearray()
    for k in range(3):
        out += split16(delta([r[k] for r in verts]))
    for k in range(3, 7):
        out += bytes(d & 255 for d in delta([r[k] for r in verts]))
    return bytes(out)


def main():
    only = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    bpy.ops.wm.read_factory_settings(use_empty=True)
    blob = bytearray()
    meta = {}
    stats = []
    cols = {}
    for n, key in enumerate(ITEMS):
        kind = key.split(":")[0]
        if kind not in cols:
            cols[kind] = bpy.data.collections.new(kind)
            bpy.context.scene.collection.children.link(cols[kind])
        col = bpy.data.collections.new(key)
        cols[kind].children.link(col)
        parts = merge(build_item(key, col))
        # rozłożenie w siatce, żeby plik .blend dało się przeglądać
        row = list(cols).index(kind)
        for ob in col.objects:
            ob.location = ((len(cols[kind].children) - 1) * 3.2, row * 5.0, 0)
        entry = []
        for p in parts:
            e = {"c": p["color"], "v": [len(blob), len(p["verts"])]}
            blob += planes(p["verts"])
            flat = [i for t in p["tris"] for i in t]
            e["i"] = [len(blob), len(flat)]
            blob += split16(delta(flat))
            if p["alpha"] < 1:
                e["a"] = p["alpha"]
            if p["em"]:
                e["e"] = 1
            if p["spin"]:
                e["s"] = [round(v, 3) for v in p["spin"]]
            entry.append(e)
        meta[key] = entry
        stats.append((key, sum(len(p["tris"]) for p in parts), len(parts)))
        if n % 10 == 0:
            print("..", n, key, flush=True)
    comp = zlib.compressobj(9, zlib.DEFLATED, -15)
    data = comp.compress(bytes(blob)) + comp.flush()
    out = os.path.join(ROOT, "client", "src", "engine", "wearData.ts")
    with open(out, "w", encoding="utf-8", newline="\n") as f:
        f.write("// WYGENEROWANE przez art/avatar/build_wearables.py (Blender) - nie edytować ręcznie.\n")
        f.write("// Siatki włosów i dodatków: wierzchołek = kolumny różnic: pozycja int16 x3 (/1024), normalna int8 x3, jasność uint8; indeksy: różnice uint16.\n")
        f.write("export interface WearPartMeta { c: string; v: [number, number]; i: [number, number]; a?: number; e?: number; s?: [number, number, number] }\n")
        f.write("export const WEAR_META: Record<string, WearPartMeta[]> = " + json.dumps(meta, separators=(",", ":")) + " as never;\n")
        f.write('export const WEAR_DATA = "' + base64.b64encode(data).decode() + '";\n')
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "art", "avatar", "wearables.blend"), compress=True)
    stats.sort(key=lambda s: -s[1])
    print("items", len(stats), "tris", sum(s[1] for s in stats), "raw", len(blob), "file", os.path.getsize(out))
    print("biggest", stats[:12])
    print("DONE")


main()
