# Czapki, rzeczy na plecy i na szyję. Wczytywane przez build_wearables.py (wspólna przestrzeń nazw).
# Czapki: środek głowy w (0,0,0), wierzch łysej głowy y = 0.6. "cover" ma dolną krawędź ok. y = 0.30 i obejmuje +-0.71.

HW = 0.715  # połowa szerokości korony czapki zakrywającej


def crown(color, top=0.84, y0=0.3, h=HW, n=7, belly=1.0, **kw):
    """zaokrąglona korona czapki"""
    H = top - y0
    solid([
        (h - 0.05, y0 - 0.005, n), (h, y0 + 0.02, n), (h * 1.002 * belly, y0 + H * 0.3, n),
        (h * 0.985 * belly, max(y0 + H * 0.55, 0.62), n - 1), (h * 0.88, max(y0 + H * 0.76, 0.685), 4.5),
        (h * 0.64, y0 + H * 0.92, 3), (h * 0.32, y0 + H * 0.985, 2.4), (0.02, top, 2),
    ], color, **kw)


def band(color, y0=0.3, y1=0.43, h=HW + 0.018, n=7, **kw):
    revolve([(h - 0.03, y0, n), (h, y0 + 0.015, n), (h + 0.006, (y0 + y1) / 2, n), (h, y1 - 0.015, n), (h - 0.03, y1, n), (h - 0.06, (y0 + y1) / 2, n)], color, seg=48, **kw)


def stitches(color, top, y0=0.34, count=6, r=0.009, h=HW, phase=0.0):
    """szwy na koronie"""
    H = top - 0.3
    for i in range(count):
        a = TAU * i / count + phase
        pts = []
        for hh, y, n in ((h, y0, 7), (h * 1.004, 0.3 + H * 0.3, 7), (h * 0.987, max(0.3 + H * 0.55, 0.62), 6), (h * 0.882, max(0.3 + H * 0.76, 0.685), 4.5), (h * 0.642, 0.3 + H * 0.92, 3), (h * 0.322, 0.3 + H * 0.986, 2.4), (0.03, top, 2)):
            x, z = squircle(a, hh + 0.002, n)
            pts.append((x, y + 0.002, z))
        tube(pts, r, color, seg=5, n=20, ao=False)


def visor(color, y=0.36, length=0.62, width=0.66, droop=0.14, thick=0.062, under=None, z0=-0.66, curve=0.1):
    """daszek: wygięty półokrąg przed czapką"""
    rows = 9
    cols = 21
    rings = []
    for i in range(rows):
        t = i / (rows - 1)
        top, bot = [], []
        for j in range(cols):
            u = -1 + 2 * j / (cols - 1)
            x = u * width * (1 - 0.1 * t)
            reach = length * math.sqrt(max(0.02, 1 - 0.8 * u * u))
            z = z0 - reach * t + 0.06 * u * u
            yy = y - droop * (t ** 1.5) - curve * u * u * (0.4 + t)
            th = thick * (0.5 if i == rows - 1 or j in (0, cols - 1) else 1.0)
            top.append(V((x, yy + th / 2, z)))
            bot.append(V((x, yy - th / 2, z)))
        rings.append(top + bot[::-1])
    loft(rings, color)


def button(color, y, r=0.07):
    ball((0, y, 0), (r * 2, r * 1.3, r * 2), color)


def badge(pos, r, color, depth=0.04, **kw):
    ball(pos, (r * 2, r * 2, depth), color, e=1.0, ev=0.5, seg=24, rings=8, **kw)


def cap_like(main, brim_c, logo=True, top=0.86, stitch=True, panels=None):
    if panels:
        crown(main, top)
    else:
        crown(main, top)
    if stitch:
        stitches(brim_c, top, phase=TAU / 12)
    band(brim_c, 0.3, 0.345, HW + 0.006)
    visor(brim_c, y=0.36)
    button(brim_c, top + 0.005)


@item("hat:cap")
def _():
    cap_like("#d62828", "#a4161a")
    badge((0, 0.53, -HW - 0.004), 0.15, "#ffffff", 0.05, tilt=(0.04, 0, 0))
    extrude(star(5, 0.045, 0.105), 0.03, "#d62828", center=(0, 0.53, -HW - 0.034))


@item("hat:rainbowcap")
def _():
    # sześć klinów w kolorach tęczy
    top = 0.86
    H = top - 0.3
    prof = [(HW - 0.05, 0.295, 7), (HW, 0.32, 7), (HW * 1.002, 0.3 + H * 0.3, 7), (HW * 0.985, 0.62, 6), (HW * 0.88, 0.3 + H * 0.76, 4.5), (HW * 0.64, 0.3 + H * 0.92, 3), (HW * 0.32, 0.3 + H * 0.985, 2.4), (0.02, top, 2)]
    steps = 8
    for k, col in enumerate(RAINBOW):
        rings = []
        for hh, y, n in prof:
            ring = []
            for j in range(steps + 1):
                a = TAU * (k + j / steps) / 6 - math.pi / 2
                x, z = squircle(a, hh, n)
                ring.append(V((x, y, z)))
            ring.append(V((0, y - 0.04, 0)))
            rings.append(ring)
        loft(rings, col)
    band("#ffffff", 0.3, 0.345, HW + 0.006)
    visor(RAINBOW[0], y=0.36)
    button("#ffffff", top + 0.005, 0.08)


@item("hat:propeller")
def _():
    top = 0.84
    H = top - 0.3
    prof = [(HW - 0.05, 0.295, 7), (HW, 0.32, 7), (HW * 1.002, 0.3 + H * 0.3, 7), (HW * 0.985, 0.62, 6), (HW * 0.88, 0.3 + H * 0.76, 4.5), (HW * 0.64, 0.3 + H * 0.92, 3), (HW * 0.32, 0.3 + H * 0.985, 2.4), (0.02, top, 2)]
    for k, col in enumerate(("#3a86ff", "#ffd60a", "#3a86ff", "#ffd60a")):
        rings = []
        for hh, y, n in prof:
            ring = [V((squircle(TAU * (k + j / 10) / 4, hh, n)[0], y, squircle(TAU * (k + j / 10) / 4, hh, n)[1])) for j in range(11)]
            ring.append(V((0, y - 0.04, 0)))
            rings.append(ring)
        loft(rings, col)
    band("#e63946", 0.3, 0.39, HW + 0.01)
    visor("#e63946", y=0.35, length=0.44)
    tube([(0, 0.82, 0), (0, 1.02, 0)], 0.035, "#c9d1d9", seg=10)
    pivot = (0, 1.03, 0)
    for k, col in enumerate(("#e63946", "#52b788", "#e63946")):
        a = TAU * k / 3
        c = V((math.cos(a) * 0.36, 1.03, math.sin(a) * 0.36))
        ball(c, (0.66, 0.045, 0.24), col, tilt=(0.22, -a, 0), spin=pivot)
    ball((0, 1.07, 0), 0.15, "#ffd60a", spin=pivot)


@item("hat:beanie")
def _():
    def knit(p, a):
        k = 1 + 0.014 * math.sin(a * 36)
        return V((p.x * k, p.y, p.z * k))

    revolve([(0.66, 0.5, 7), (HW + 0.0, 0.5, 7), (HW * 0.985, 0.68, 5.5), (HW * 0.88, 0.84, 4), (HW * 0.64, 0.97, 3), (HW * 0.3, 1.04, 2.4), (0.02, 1.055, 2), (0.01, 0.9, 2), (0.45, 0.8, 4)], "#2a9d8f", seg=144, warp=knit, closed=True)
    revolve([(0.68, 0.3, 7), (HW + 0.025, 0.31, 7), (HW + 0.045, 0.43, 7), (HW + 0.025, 0.54, 7), (0.68, 0.55, 7), (0.66, 0.42, 7)], "#21867a", seg=144, warp=knit)
    revolve([(0.69, 0.6, 6), (HW + 0.012, 0.63, 6), (HW * 0.975, 0.71, 5.5), (0.67, 0.72, 5)], "#f1faee", seg=144, warp=knit)
    sculpted(V((0, 1.18, 0)), V((0.42, 0.42, 0.42)), "#f1faee", bump=0.05, freq=14, face_y=-9, seg=32, rings=22, shade0=0.85)


@item("hat:frog")
def _():
    crown("#6ac259", 0.88)
    band("#4f9e44", 0.3, 0.37, HW + 0.008)
    for s in (-1, 1):
        ball((s * 0.34, 0.9, -0.28), 0.46, "#6ac259", seg=24, rings=16)
        ball((s * 0.34, 0.93, -0.42), 0.31, "#ffffff", seg=20, rings=14)
        ball((s * 0.34, 0.94, -0.56), (0.15, 0.17, 0.08), "#111111")
        ball((s * 0.31, 0.975, -0.6), 0.045, "#ffffff", em=True, ao=False)
        badge((s * 0.46, 0.47, -HW - 0.002), 0.085, "#ff8fab")
    tube([(-0.28, 0.5, -HW - 0.004), (-0.14, 0.43, -HW - 0.012), (0, 0.41, -HW - 0.014), (0.14, 0.43, -HW - 0.012), (0.28, 0.5, -HW - 0.004)], 0.022, "#2d6a2d", seg=8, n=20)


@item("hat:chef")
def _():
    revolve([(0.67, 0.3, 7), (HW + 0.01, 0.32, 7), (HW + 0.012, 0.6, 6), (HW - 0.01, 0.76, 5), (0.6, 0.77, 4), (0.55, 0.5, 5)], "#e9ecef", seg=64)

    def pleat(p, a):
        k = 1 + 0.045 * abs(math.sin(a * 8)) * smooth((p.y - 0.7) / 0.3)
        return V((p.x * k, p.y + 0.04 * math.sin(a * 4) * smooth((p.y - 1.0) / 0.3), p.z * k))

    solid([(0.5, 0.66, 4), (0.62, 0.74, 3.5), (0.68, 0.9, 3), (0.86, 1.12, 2.6), (0.88, 1.3, 2.4), (0.7, 1.45, 2.2), (0.36, 1.52, 2), (0.02, 1.54, 2)], "#ffffff", seg=96, warp=pleat)


def wide_hat(color, brim_out, brim_y=0.36, top=1.12, curl_side=0.0, curl=0.0, pinch=0.0, band_c=None, brim_sz=1.0, droop=0.0, h=HW, edge=None):
    def dent(p, a):
        k = smooth((p.y - 0.75) / 0.35)
        x, y, z = p
        # wgłębienie na czubku i zaciśnięty przód
        y -= k * pinch * math.exp(-((x / 0.22) ** 2))
        x *= 1 - k * pinch * 0.9 * smooth(-z / 0.6)
        return V((x, y, z))

    solid([(h - 0.05, 0.31, 7), (h, 0.33, 7), (h * 0.99, 0.62, 5.5), (h * 0.9, top - 0.2, 4), (h * 0.78, top - 0.05, 3.2), (h * 0.55, top + 0.01, 2.6), (h * 0.25, top - 0.01, 2.2), (0.02, top - 0.02, 2)], color, seg=56, warp=dent)

    def roll(p, a):
        r = math.hypot(p.x, p.z / brim_sz)
        k = smooth((r - 0.75) / max(0.1, brim_out - 0.75))
        side = abs(math.cos(a)) ** 3
        return V((p.x, p.y + curl_side * side * k * k + curl * k * k - droop * k * k * (1 - side), p.z))

    brim(h - 0.04, brim_out, brim_y, 0.065, color, sz=brim_sz, wave=roll, seg=64, ni=7)
    if edge:
        pts = []
        for i in range(65):
            a = TAU * i / 64
            x, z = squircle(a, brim_out, 2)
            pts.append(roll(V((x, brim_y, z * brim_sz)), a))
        tube(pts, 0.035, edge, seg=7, n=96)
    if band_c:
        band(band_c, 0.39, 0.55, h + 0.012)


@item("hat:cowboy")
def _():
    wide_hat("#8b5a2b", 1.42, top=1.16, curl_side=0.42, curl=0.03, droop=0.07, pinch=0.17, band_c="#3d2314", brim_sz=0.9, edge="#6f4520")
    badge((0, 0.47, -HW - 0.022), 0.1, "#e9c46a")
    extrude(star(5, 0.032, 0.08), 0.03, "#b08d57", center=(0, 0.47, -HW - 0.048))


@item("hat:fedora")
def _():
    wide_hat("#5c4033", 1.08, top=1.1, curl_side=0.06, curl=0.1, droop=0.18, pinch=0.2, band_c="#2b2b2b", brim_sz=0.96, edge="#4a3228")
    ball((-HW - 0.03, 0.48, -0.1), (0.06, 0.14, 0.26), "#1b1b1b", e=0.7)


@item("hat:strawhat")
def _():
    wide_hat("#e9c46a", 1.3, top=0.96, droop=0.1, curl=0.06, band_c="#d62828", edge="#d4a94a")
    for rr in (0.9, 1.08):
        torus((0, 0.37 + (0.0 if rr < 1 else -0.015), 0), rr, 0.016, "#d4a94a", seg=64, tseg=6)
    for yy in (0.66, 0.78):
        torus((0, yy, 0), 0.69 if yy < 0.7 else 0.655, 0.012, "#d4a94a", seg=64, tseg=6) if False else None
        revolve([(HW * 0.975 - (yy - 0.66) * 0.35, yy, 5), (HW * 0.985 - (yy - 0.66) * 0.35 + 0.006, yy + 0.015, 5), (HW * 0.975 - (yy - 0.66) * 0.35, yy + 0.03, 5), (HW * 0.9 - (yy - 0.66) * 0.35, yy + 0.015, 5)], "#d4a94a", seg=48)
    for s in (-1, 1):
        extrude([(0, 0), (0.1 * s, -0.04), (0.2 * s, -0.3), (0.09 * s, -0.28)], 0.03, "#b71c1c", center=(0.36 + 0.02 * s, 0.46, HW + 0.03))


@item("hat:bucket")
def _():
    revolve([(0.68, 0.38, 7), (HW + 0.008, 0.39, 7), (HW - 0.005, 0.62, 6), (HW - 0.05, 0.8, 4.5), (0.5, 0.88, 3.5), (0.02, 0.9, 2), (0.01, 0.82, 2), (0.55, 0.7, 4)], "#7a8450", seg=64)
    revolve([(0.7, 0.46, 7), (HW + 0.02, 0.45, 6.5), (0.9, 0.34, 3.5), (1.04, 0.22, 2.3), (1.03, 0.18, 2.3), (0.9, 0.27, 3.5), (0.69, 0.34, 7)], "#6b7445", seg=64)
    band("#4a5230", 0.42, 0.54, HW + 0.012)
    for r, y in ((0.84, 0.395), (0.94, 0.32)):
        revolve([(r, y + 0.012, 3), (r + 0.015, y + 0.012, 3), (r + 0.015, y - 0.004, 3), (r, y - 0.004, 3)], "#4a5230", seg=64, ao=False)
    for s in (-1, 1):
        for dz in (-0.14, 0.14):
            ball((s * (HW - 0.004), 0.66, dz), (0.05, 0.09, 0.09), "#c9d1d9")


@item("hat:sombrero")
def _():
    solid([(0.68, 0.31, 7), (HW, 0.33, 7), (0.68, 0.55, 5), (0.52, 0.95, 3), (0.34, 1.28, 2.2), (0.2, 1.4, 2), (0.02, 1.43, 2)], "#e9c46a", seg=56)
    revolve([(0.68, 0.39, 7), (1.15, 0.3, 2.4), (1.5, 0.32, 2), (1.72, 0.56, 2), (1.77, 0.54, 2), (1.55, 0.24, 2), (1.15, 0.22, 2.4), (0.67, 0.31, 7)], "#e9c46a", seg=72)
    torus((0, 0.55, 0), 1.745, 0.065, "#e63946", seg=72, tseg=10)
    torus((0, 0.345, 0), 1.38, 0.028, "#52b788", seg=72, tseg=8)
    band("#e63946", 0.4, 0.56, HW + 0.012)
    revolve([(0.62, 0.7, 4), (0.64, 0.73, 4), (0.56, 0.86, 3), (0.54, 0.83, 3)], "#52b788", seg=48)
    for i in range(18):
        a = TAU * i / 18
        ball((math.cos(a) * 1.71, 0.52, math.sin(a) * 1.71), 0.1, ["#e63946", "#52b788", "#ffd60a"][i % 3])
        if i % 2 == 0:
            x, z = squircle(a, HW + 0.02, 7)
            ball((x, 0.48, z), 0.08, "#ffd60a", e=1.4)


def curved_cone(path, r0, color, n=20, seg=40, rn=None, **kw):
    """stożek po krzywej; pierwszy pierścień dopasowany do korony czapki"""
    pts = catmull(path, n)
    fr = frames(pts, V((0, 0, 1)))
    rings = []
    for i, p in enumerate(pts):
        t = i / (n - 1)
        r = r0 * max(0.015, (1 - t) ** (rn or 1.0))
        _, s, u = fr[i]
        e = lerp(5.0, 2.0, smooth(t * 2.5))
        ring = []
        for j in range(seg):
            a = TAU * j / seg
            cx, cz = squircle(a, r, e)
            if i == 0:
                ring.append(p + V((cx, 0, cz)))
            else:
                ring.append(p + s * cx + u * cz)
        rings.append(ring)
    loft(rings, color, **kw)


@item("hat:wizard")
def _():
    path = [(0, 0.32, 0), (0, 0.8, 0.02), (0.03, 1.35, 0.06), (0.2, 1.82, 0.12), (0.52, 1.98, 0.16)]
    curved_cone(path, HW + 0.01, "#4b2991", rn=0.85)
    brim(HW - 0.03, 1.2, 0.36, 0.06, "#4b2991", seg=64, curl=0.05)
    band("#ffd60a", 0.39, 0.52, HW + 0.018)
    for x, y, z, sz in ((0.2, 0.74, -0.7, 0.13), (-0.32, 0.98, -0.54, 0.1), (0.12, 1.32, -0.34, 0.09), (-0.55, 0.66, -0.5, 0.07)):
        extrude(star(5, sz * 0.45, sz), 0.04, "#ffd60a", center=(x, y, z), tilt=(0.25, 0, 0), em=True)
    extrude(star(5, 0.07, 0.15), 0.06, "#ffd60a", center=(0.56, 1.98, 0.16), em=True)


@item("hat:witch")
def _():
    path = [(0, 0.32, 0), (0, 0.82, 0.0), (-0.02, 1.3, 0.1), (0.06, 1.55, 0.45), (0.2, 1.38, 0.76)]
    curved_cone(path, HW + 0.01, "#2b1b3d", rn=0.9)

    def wavy(p, a):
        k = smooth((math.hypot(p.x, p.z) - 0.8) / 0.4)
        return V((p.x, p.y + 0.06 * math.sin(a * 3 + 1) * k - 0.05 * k, p.z))

    brim(HW - 0.03, 1.3, 0.36, 0.055, "#2b1b3d", seg=72, wave=wavy)
    band("#8e44ad", 0.39, 0.55, HW + 0.018)
    for dx, dy, w, h in ((-0.13, 0, 0.05, 0.22), (0.13, 0, 0.05, 0.22), (0, 0.095, 0.31, 0.05), (0, -0.095, 0.31, 0.05), (0, 0, 0.14, 0.035)):
        rbox((dx, 0.47 + dy, -HW - 0.045), (w, h, 0.045), "#ffd60a", e=0.4)


@item("hat:santa")
def _():
    path = [(0, 0.36, 0), (0.02, 0.86, 0.02), (0.18, 1.2, 0.06), (0.55, 1.24, 0.08), (0.9, 0.92, 0.1), (1.0, 0.62, 0.1)]
    curved_cone(path, HW + 0.01, "#d62828", n=26, rn=0.7)
    for y in (0.4,):
        sculpted_ring(y, HW + 0.03, 0.12, "#ffffff")
    sculpted(V((1.02, 0.52, 0.1)), V((0.4, 0.4, 0.4)), "#ffffff", bump=0.045, freq=14, face_y=-9, seg=30, rings=20, shade0=0.88)


def sculpted_ring(y, R, r, color, n=7, seg=120, tseg=14):
    """puszyste futerko wokół czapki"""
    rings = []
    for i in range(seg):
        a = TAU * i / seg
        x, z = squircle(a, R, n)
        out = V((x, 0, z)).normalized()
        ring = []
        for j in range(tseg):
            b = TAU * j / tseg
            p = V((x, y, z)) + out * (math.cos(b) * r * 0.75) + V((0, math.sin(b) * r, 0))
            k = noise.noise(p * 12)
            ring.append(p + (p - V((x, y, z))).normalized() * k * 0.04)
        rings.append(ring)
    loft(rings, color, closed=True, sharp=70)


@item("hat:pirate")
def _():
    crown("#222222", 0.92)
    band("#b00020", 0.3, 0.42, HW + 0.012)
    # trzy zawinięte w górę boki
    for yaw, w, hgt in ((0, 1.2, 0.62), (TAU / 3, 1.05, 0.46), (-TAU / 3, 1.05, 0.46)):
        pts = spline2d([(-w, 0), (-w * 0.62, hgt * 0.45), (-w * 0.3, hgt * 0.92), (0, hgt), (w * 0.3, hgt * 0.92), (w * 0.62, hgt * 0.45), (w, 0), (0, -0.04)], 5)
        rings = []
        for k, d in ((0.96, -0.05), (1.0, 0.0), (0.96, 0.05)):
            ring = []
            for x, y in pts:
                bend = (x / w) ** 2 * 0.55
                p = V((x * k, 0.38 + y * k, -0.8 + bend + d + y * -0.1))
                ring.append(rot(p, (0, yaw, 0)))
            rings.append(ring)
        loft(rings, "#1b1b1b")
        edge = []
        for x, y in pts[:int(len(pts) * 0.76)]:
            bend = (x / w) ** 2 * 0.55
            edge.append(rot(V((x, 0.38 + y, -0.82 + bend - y * 0.1)), (0, yaw, 0)))
        tube(edge, 0.028, "#d4a017", seg=7, n=48)
    ball((0, 0.74, -0.93), (0.22, 0.2, 0.08), "#f1faee")
    rbox((0, 0.63, -0.92), (0.12, 0.09, 0.06), "#f1faee", e=0.4)
    for s in (-1, 1):
        ball((s * 0.052, 0.745, -0.972), (0.06, 0.07, 0.03), "#111111")
        tube([(s * 0.24, 0.66, -0.9), (-s * 0.24, 0.5, -0.9)], 0.026, "#f1faee", seg=7)


@item("hat:tophat")
def _():
    solid([(0.45, 0.62, 2), (0.5, 0.64, 2), (0.47, 1.1, 2), (0.52, 1.68, 2), (0.5, 1.72, 2), (0.02, 1.7, 2)], "#1b1b1b", seg=48)
    revolve([(0.45, 0.68, 2), (0.7, 0.65, 2), (0.86, 0.72, 2), (0.9, 0.71, 2), (0.73, 0.59, 2), (0.45, 0.6, 2)], "#1b1b1b", seg=48)
    revolve([(0.49, 0.7, 2), (0.515, 0.71, 2), (0.503, 0.88, 2), (0.475, 0.89, 2)], "#b00020", seg=48)
    rbox((0, 0.79, -0.515), (0.16, 0.13, 0.04), "#ffd60a", e=0.4)


@item("hat:graduation")
def _():
    crown("#222222", 0.82)
    band("#111111", 0.3, 0.44, HW + 0.012)
    rbox((0, 0.9, 0), (1.72, 0.08, 1.72), "#1b1b1b", e=0.12, tilt=(0, math.pi / 4, 0), seg=48)
    button("#ffd60a", 0.95, 0.07)
    tube([(0, 0.96, 0), (-0.45, 0.96, -0.2), (-0.86, 0.93, -0.38), (-0.93, 0.8, -0.41), (-0.94, 0.52, -0.42)], 0.018, "#ffd60a", seg=7, n=28)
    ball((-0.94, 0.5, -0.42), 0.1, "#ffc300")
    for i in range(9):
        a = TAU * i / 9
        tube([(-0.94, 0.5, -0.42), (-0.94 + math.cos(a) * 0.06, 0.24, -0.42 + math.sin(a) * 0.06)], 0.013, "#ffd60a", seg=5, n=6)


def horn(path, r0, color, ribs=0, tip_color=None, n=22, seg=14, **kw):
    pts = catmull(path, n)
    fr = frames(pts)
    rings, shades = [], []
    for i, p in enumerate(pts):
        t = i / (n - 1)
        r = r0 * max(0.04, (1 - t) ** 0.75)
        if ribs and i % 3 == 0 and t < 0.75:
            r *= 0.9
        _, s, u = fr[i]
        rings.append([p + (s * math.cos(a) + u * math.sin(a)) * r for a in (TAU * j / seg for j in range(seg))])
        shades.append([0.66 + 0.3 * t] * seg)
    loft(rings, color, shades, **kw)


@item("hat:viking")
def _():
    crown("#9aa3ad", 1.02)
    band("#b08d57", 0.28, 0.45, HW + 0.025)
    arc = [(0, 0.42, -HW - 0.015), (0, 0.74, -HW + 0.02), (0, 0.97, -0.46), (0, 1.045, 0), (0, 0.97, 0.46), (0, 0.74, HW - 0.02), (0, 0.42, HW + 0.015)]
    tube(arc, 0.07, "#b08d57", seg=10, n=40, flat=0.45)
    rbox((0, 0.27, -HW - 0.04), (0.14, 0.32, 0.07), "#b08d57", e=0.4)
    for i in range(14):
        a = TAU * i / 14 + 0.22
        x, z = squircle(a, HW + 0.04, 7)
        ball((x, 0.365, z), 0.075, "#e6ccb2")
    for s in (-1, 1):
        torus((s * 0.74, 0.55, 0), 0.19, 0.06, "#b08d57", tilt=(0, 0, math.pi / 2), seg=28)
        horn([(s * 0.7, 0.55, 0), (s * 1.08, 0.62, 0), (s * 1.3, 0.92, -0.02), (s * 1.25, 1.32, -0.08)], 0.18, "#f1e9d2", ribs=1)


@item("hat:knight")
def _():
    solid([(0.7, -0.68, 6), (0.745, -0.62, 6), (0.73, -0.2, 7), (0.735, 0.5, 7), (0.7, 0.72, 5), (0.56, 0.88, 3.4), (0.3, 0.98, 2.5), (0.02, 1.0, 2)], "#b8c0c8", seg=64)
    band("#9aa3ad", -0.66, -0.52, 0.765)
    band("#9aa3ad", 0.3, 0.42, 0.757)
    rbox((0, 0.12, -0.74), (1.1, 0.12, 0.08), "#16181b", e=0.3)
    rbox((0, 0.215, -0.755), (1.2, 0.07, 0.09), "#8d959e", e=0.35)
    rbox((0, 0.025, -0.755), (1.2, 0.07, 0.09), "#8d959e", e=0.35)
    rbox((0, -0.08, -0.755), (0.11, 0.78, 0.08), "#9aa3ad", e=0.4)
    for s in (-1, 1):
        for i in range(3):
            rbox((s * (0.18 + i * 0.13), -0.28, -0.742), (0.05, 0.24, 0.04), "#2b2f33", e=0.5)
        ball((s * 0.75, 0.12, -0.5), 0.13, "#e9c46a")
    for i in range(10):
        a = TAU * i / 10
        x, z = squircle(a, 0.775, 7)
        ball((x, -0.59, z), 0.055, "#e8eef5")
    arc = [(0, 0.42, -0.76), (0, 0.76, -0.68), (0, 0.97, -0.4), (0, 1.03, 0), (0, 0.9, 0.5)]
    tube(arc, 0.06, "#9aa3ad", seg=10, n=30, flat=0.55)
    for i in range(9):
        a = (i - 4) * 0.075
        lock([(a * 0.3, 0.98, 0.05), (a, 1.44 - abs(a) * 0.5, 0.14), (a * 1.8, 1.34, 0.68), (a * 2.4, 0.72, 0.96 + (i % 3) * 0.04)], 0.2, 0.1, "#d62828" if i % 2 else "#b71c1c", push=False, n=16)


@item("hat:astronaut")
def _():
    crown("#f4f1ea", 0.82)
    band("#adb5bd", 0.3, 0.4, HW + 0.01)
    ball((0, 0.04, 0), 2.36, "#bde0fe", alpha=0.2, seg=48, rings=32, ao=False)
    torus((0, -0.84, 0), 0.9, 0.13, "#e8eef5", seg=56, tseg=14)
    torus((0, -0.73, 0), 0.92, 0.04, "#3a86ff", seg=56, tseg=8)
    for s in (-1, 1):
        ball((s * 1.17, 0.0, 0), (0.22, 0.56, 0.56), "#e8eef5", e=1.0, ev=0.6)
        ball((s * 1.29, 0.0, 0), (0.09, 0.3, 0.3), "#3a3a3a", ev=0.5)
        ball((s * 1.34, 0.0, 0), 0.09, "#3a86ff", em=True)
    tube([(0.9, 0.72, 0.1), (1.02, 1.35, 0.14)], 0.028, "#9aa3ad", seg=8)
    ball((1.03, 1.4, 0.14), 0.13, "#e63946", em=True)


@item("hat:pumpkin")
def _():
    def ribs(p, a):
        k = 0.86 + 0.14 * abs(math.sin(a * 5)) ** 0.5
        k = lerp(1.0, k, smooth((p.y - 0.45) / 0.2))
        return V((p.x * k, p.y, p.z * k))

    solid([(0.67, 0.3, 7), (0.74, 0.33, 7), (0.84, 0.45, 4.5), (0.93, 0.68, 2.8), (0.88, 0.92, 2.3), (0.66, 1.08, 2), (0.35, 1.13, 2), (0.1, 1.07, 2), (0.02, 1.05, 2)], "#f28c28", seg=100, warp=ribs)
    horn([(0, 1.02, 0), (0.0, 1.2, 0), (0.08, 1.36, 0.0), (0.2, 1.4, 0)], 0.11, "#386641", seg=10)
    extrude(spline2d([(0, 0), (0.16, 0.1), (0.4, 0.04), (0.18, -0.11)], 6), 0.035, "#52b788", center=(0.07, 1.14, 0), tilt=(-math.pi / 2 + 0.2, 0.2, 0))
    tube([(0, 1.12, 0), (-0.18, 1.2, 0.05), (-0.25, 1.12, 0.12), (-0.18, 1.09, 0.1), (-0.17, 1.15, 0.07)], 0.018, "#52b788", seg=6, n=26)
    for s in (-1, 1):
        extrude([(-0.13, -0.07), (0.13, -0.07), (0, 0.13)], 0.06, "#3b1f0b", center=(s * 0.25, 0.76, -0.865), tilt=(0.0, -s * 0.12, 0))
    extrude([(-0.34, 0.07), (-0.18, 0.0), (-0.09, 0.06), (0, -0.01), (0.09, 0.06), (0.18, 0.0), (0.34, 0.07), (0.17, -0.09), (-0.17, -0.09)], 0.06, "#3b1f0b", center=(0, 0.52, -0.84), tilt=(-0.1, 0, 0))


@item("hat:hardhat")
def _():
    crown("#ffc300", 1.02)
    arc = [(0, 0.5, -HW - 0.01), (0, 0.79, -HW + 0.06), (0, 1.0, -0.42), (0, 1.045, 0), (0, 1.0, 0.42), (0, 0.79, HW - 0.06), (0, 0.5, HW + 0.01)]
    tube(arc, 0.12, "#ffd84d", seg=10, n=36, flat=0.4)
    for s in (-1, 1):
        tube([(x + s * 0.36, y - 0.09 if abs(z) < 0.5 else y - 0.03, z * 0.92) for x, y, z in arc], 0.045, "#ffd84d", seg=8, n=36, flat=0.5)
    revolve([(0.7, 0.4, 7), (0.8, 0.37, 6), (0.81, 0.33, 6), (0.7, 0.31, 7)], "#e0a800", seg=56)
    visor("#e0a800", y=0.36, length=0.28, droop=0.05, z0=-0.72)
    badge((0, 0.57, -HW - 0.005), 0.13, "#ffffff", 0.05)


@item("hat:police")
def _():
    crown("#1d3557", 0.72)
    solid([(0.66, 0.5, 6), (0.74, 0.56, 6), (0.9, 0.76, 3.5), (0.88, 0.84, 3.2), (0.6, 0.92, 2.6), (0.02, 0.93, 2)], "#1d3557", seg=64, warp=lambda p, a: V((p.x, p.y + max(0, -p.z) * 0.16 * smooth((p.y - 0.62) / 0.2), p.z)))
    band("#111111", 0.31, 0.52, HW + 0.016)
    visor("#111111", y=0.34, length=0.4, droop=0.14)
    tube([(-HW - 0.03, 0.42, -0.45), (-0.45, 0.41, -HW - 0.045), (0, 0.4, -HW - 0.055), (0.45, 0.41, -HW - 0.045), (HW + 0.03, 0.42, -0.45)], 0.028, "#c9a227", seg=8, n=30)
    extrude(spline2d([(0, 0.17), (0.14, 0.11), (0.12, -0.06), (0, -0.16), (-0.12, -0.06), (-0.14, 0.11)], 4), 0.06, "#ffd60a", center=(0, 0.65, -0.82), tilt=(0.2, 0, 0))
    extrude(star(5, 0.03, 0.075), 0.03, "#c9a227", center=(0, 0.655, -0.865), tilt=(0.2, 0, 0))


@item("hat:sailor")
def _():
    crown("#f8f9fa", 0.86)
    revolve([(0.7, 0.3, 7), (0.78, 0.32, 6), (0.84, 0.56, 5), (0.8, 0.58, 5), (0.72, 0.52, 7)], "#f1f1f1", seg=64)
    band("#1d3557", 0.31, 0.38, 0.785, n=6)
    for yy in (0.49,):
        revolve([(0.815, yy, 5.3), (0.838, yy + 0.012, 5.2), (0.834, yy + 0.035, 5.1), (0.8, yy + 0.02, 5.2)], "#1d3557", seg=64)
    button("#1d3557", 0.865, 0.08)


@item("hat:beret")
def _():
    band("#8d0208", 0.3, 0.46, HW + 0.012)
    solid([(0.68, 0.38, 7), (0.82, 0.46, 4), (0.94, 0.62, 2.4), (0.88, 0.76, 2.2), (0.62, 0.88, 2), (0.3, 0.93, 2), (0.02, 0.94, 2)], "#c1121f", seg=56, warp=lambda p, a: V((p.x * 1.0 + 0.2 * smooth((p.y - 0.4) / 0.2), p.y - p.x * 0.16 * smooth((p.y - 0.4) / 0.2), p.z)))
    horn([(0.15, 0.9, 0), (0.17, 1.02, 0), (0.2, 1.08, 0.02)], 0.045, "#8d0208", seg=8)


@item("hat:jester")
def _():
    top = 0.84
    H = top - 0.3
    prof = [(HW - 0.05, 0.295, 7), (HW, 0.32, 7), (HW * 1.002, 0.3 + H * 0.3, 7), (HW * 0.985, 0.62, 6), (HW * 0.88, 0.3 + H * 0.76, 4.5), (HW * 0.64, 0.3 + H * 0.92, 3), (HW * 0.32, 0.3 + H * 0.985, 2.4), (0.02, top, 2)]
    for k, col in enumerate(("#d62828", "#3a86ff")):
        rings = []
        for hh, y, n in prof:
            ring = []
            for j in range(21):
                x, z = squircle(math.pi / 2 + math.pi * (k + j / 20), hh, n)
                ring.append(V((x, y, z)))
            ring.append(V((0, y - 0.04, 0)))
            rings.append(ring)
        loft(rings, col)
    for path, col in (
        ([(-0.3, 0.66, 0), (-0.72, 1.12, 0), (-1.12, 1.1, 0), (-1.28, 0.68, -0.05)], "#d62828"),
        ([(0.3, 0.66, 0), (0.72, 1.12, 0), (1.12, 1.1, 0), (1.28, 0.68, -0.05)], "#3a86ff"),
        ([(0, 0.7, 0.2), (0.0, 1.22, 0.44), (0, 1.14, 0.94), (0, 0.72, 1.06)], "#52b788"),
    ):
        horn(path, 0.31, col, seg=18)
        e = V(path[-1])
        ball(e + V((0, -0.08, 0)), 0.2, "#ffd60a")
    band("#ffd60a", 0.3, 0.44, HW + 0.02)
    for i in range(12):
        x, z = squircle(TAU * i / 12, HW + 0.035, 7)
        ball((x, 0.3, z), 0.11, "#ffc300", e=1.3)


@item("hat:mohawk")
def _():
    crown("#3b2a22", 0.74, h=0.7)
    crest(10, lambda t: 0.82 - 0.4 * abs(t - 0.32), color="#ff2d95", thick=0.36, w=0.22, cols=["#ff2d95", "#ff5cb0"])


@item("hat:afro")
def _():
    sculpted(V((0, 0.6, 0.14)), V((2.0, 1.42, 1.7)), "#4a2c1d", bump=0.09, freq=7.0, face_y=0.5, shade0=0.72)
    revolve([(0.67, 0.3, 7), (0.74, 0.33, 7), (0.74, 0.5, 6), (0.65, 0.5, 6)], "#3b2418", seg=48)


@item("hat:mushroom")
def _():
    solid([(0.68, 0.3, 7), (0.72, 0.33, 7), (0.74, 0.5, 5), (0.9, 0.56, 2.6), (0.5, 0.62, 2), (0.02, 0.62, 2)], "#f5e6c8", seg=56)
    prof = [(0.72, 0.54, 4), (1.1, 0.52, 2.2), (1.22, 0.6, 2), (1.17, 0.82, 2), (0.96, 1.08, 2), (0.62, 1.28, 2), (0.3, 1.37, 2), (0.02, 1.39, 2)]
    solid(prof, "#e63946", seg=64)
    for i in range(34):
        a = TAU * i / 34
        tube([(math.cos(a) * 0.74, 0.545, math.sin(a) * 0.74), (math.cos(a) * 1.12, 0.52, math.sin(a) * 1.12)], 0.014, "#e0c9a0", seg=5, n=4)
    pts = [(r, y) for r, y, _n in prof]

    def surf(a, t):
        s = 2 + t * (len(pts) - 3.2)
        i = int(s)
        f = s - i
        r = lerp(pts[i][0], pts[i + 1][0], f)
        y = lerp(pts[i][1], pts[i + 1][1], f)
        dr, dy = pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]
        return V((math.cos(a) * r, y, math.sin(a) * r)), V((math.cos(a) * dy, -dr, math.sin(a) * dy)).normalized()

    for a, t, r in ((0.3, 0.25, 0.17), (1.5, 0.55, 0.2), (2.6, 0.18, 0.15), (3.5, 0.5, 0.16), (4.45, 0.2, 0.19), (4.95, 0.62, 0.15), (5.7, 0.45, 0.13), (0.9, 0.82, 0.12), (3.0, 0.8, 0.13)):
        p, n = surf(a, t)
        tilt_x = math.acos(clamp(n.y, -1, 1))
        yaw = math.atan2(n.x, n.z)
        ball(p - n * 0.01, (r * 2, 0.08, r * 2), "#ffffff", tilt=(tilt_x, yaw, 0))


# ---------------- korony, aureole, czapeczki na wierzchu ----------------

def crown_ring(metal, y0, h, R, points, tall, n=3.2, gems=None, em=False, tip_ball=None, spikes=None):
    seg = 96
    rings = []
    for k, (dr, yy) in enumerate(((0.0, 0), (0.035, 0.015), (0.035, h), (-0.02, h), (-0.035, 0.015))):
        ring = []
        for j in range(seg):
            a = TAU * j / seg
            x, z = squircle(a, R + dr, n)
            u = (j / seg * points) % 1.0
            up = tall * max(0.0, 1 - abs(u - 0.5) * 2) ** 1.6 if k in (2, 3) else 0
            ring.append(V((x, y0 + yy + up, z)))
        rings.append(ring)
    loft(rings, metal, closed=True, em=em, sharp=35)
    for yy in (0.02, h - 0.01):
        revolve([(R + 0.03, y0 + yy - 0.025, n), (R + 0.062, y0 + yy, n), (R + 0.03, y0 + yy + 0.025, n), (R, y0 + yy, n)], metal, seg=96, em=em)
    for i in range(points):
        a = TAU * (i + 0.5) / points
        x, z = squircle(a, R + 0.012, n)
        if tip_ball:
            ball((x, y0 + h + tall + 0.035, z), 0.11, tip_ball)
        if gems:
            ga = TAU * (i + 0.5) / points
            gx, gz = squircle(ga, R + 0.05, n)
            ball((gx, y0 + h * 0.52, gz), (0.13, 0.13, 0.13), gems[i % len(gems)], e=1.5, em=True, seg=8, rings=6, sharp=20)


@item("hat:crown")
def _():
    crown_ring("#ffc300", 0.54, 0.27, 0.6, 8, 0.28, gems=["#e0115f", "#1e90ff"], tip_ball="#ffe066")
    solid([(0.58, 0.62, 3.2), (0.56, 0.82, 3), (0.42, 0.96, 2.6), (0.02, 1.02, 2)], "#9d0208", seg=48)


@item("hat:predatorcrown")
def _():
    crown_ring("#2a2a2e", 0.54, 0.27, 0.6, 5, 0.18, em=False)
    solid([(0.58, 0.62, 3.2), (0.52, 0.82, 3), (0.34, 0.9, 2.6), (0.02, 0.93, 2)], "#7d0a12", seg=48)
    for i in range(10):
        a = TAU * i / 10 - math.pi / 2
        big = i % 2 == 0
        x, z = squircle(a, 0.61, 3.2)
        out = V((x, 0, z)).normalized()
        h = 0.72 if big else 0.4
        if i == 0:
            h = 0.86
        horn([(x, 0.74, z), (x + out.x * 0.14, 0.74 + h * 0.55, z + out.z * 0.14), (x + out.x * 0.08, 0.74 + h, z + out.z * 0.08)], 0.11 if big else 0.08, "#e63946", em=True, seg=8)
    extrude([(0, 0.15), (0.12, 0), (0, -0.15), (-0.12, 0)], 0.08, "#ff3344", center=(0, 0.69, -0.665), em=True, sharp=20)
    for s in (-1, 1):
        extrude([(0, 0.04), (0.16, 0.08), (0.04, -0.04)] if s > 0 else [(0, 0.04), (-0.04, -0.04), (-0.16, 0.08)], 0.05, "#ffd60a", center=(s * 0.22, 0.69, -0.645), em=True)


@item("hat:ltd-icecrown")
def _():
    crown_ring("#bdefff", 0.54, 0.2, 0.6, 8, 0.12, gems=["#ffffff", "#8fe3ff"])
    solid([(0.58, 0.62, 3.2), (0.54, 0.76, 3), (0.34, 0.86, 2.6), (0.02, 0.9, 2)], "#e8fbff", seg=48)
    rng = random.Random(8)
    for i in range(16):
        a = TAU * i / 16 + 0.2
        x, z = squircle(a, 0.62, 3.2)
        out = V((x, 0, z)).normalized()
        h = (0.66 if i % 2 == 0 else 0.34) * rng.uniform(0.8, 1.25)
        base = V((x, 0.7, z))
        tipp = base + V((0, h, 0)) + out * rng.uniform(0.03, 0.2)
        mid = base.lerp(tipp, 0.35)
        loft([[base + V((math.cos(k * TAU / 5) * 0.06, 0, math.sin(k * TAU / 5) * 0.06)) for k in range(5)],
              [mid + V((math.cos(k * TAU / 5) * 0.095, 0, math.sin(k * TAU / 5) * 0.095)) for k in range(5)],
              [tipp + V((math.cos(k * TAU / 5) * 0.006, 0, math.sin(k * TAU / 5) * 0.006)) for k in range(5)]],
             ["#8fe3ff", "#c9f4ff", "#e8fbff"][i % 3], em=i % 3 == 0, sharp=10)


@item("hat:party")
def _():
    cols = ["#ff4fa3", "#ffd60a", "#ff4fa3", "#3a86ff", "#ff4fa3"]
    R, H, y0 = 0.46, 1.15, 0.58
    for i, c in enumerate(cols):
        t0, t1 = i / 5, (i + 1) / 5
        solid([(R * (1 - t0) + 0.015, y0 + H * t0, 2), (R * (1 - t1) + 0.015, y0 + H * t1 + 0.012, 2)], c, seg=40, center=(0, 0, 0))
    torus((0, y0 + 0.03, 0), R + 0.01, 0.05, "#ffffff", seg=40)
    sculpted(V((0, y0 + H + 0.08, 0)), V((0.3, 0.3, 0.3)), "#ffd60a", bump=0.07, freq=13, face_y=-9, seg=26, rings=18, shade0=0.85)
    for i in range(7):
        t = 0.12 + (i % 3) * 0.2
        a = i * 2.4
        r = R * (1 - t) + 0.012
        ball((math.cos(a) * r, y0 + H * t, math.sin(a) * r), 0.075, "#ffffff")


@item("hat:icecream")
def _():
    solid([(0.04, 0.56, 2), (0.16, 0.62, 2), (0.5, 1.32, 2), (0.52, 1.36, 2), (0.02, 1.34, 2)], "#e9b872", seg=40)
    for k in (-1, 1):
        for i in range(7):
            pts = []
            for j in range(9):
                t = j / 8
                a = TAU * i / 7 + k * t * 2.2
                r = 0.16 + 0.34 * t + 0.008
                pts.append((math.cos(a) * r, 0.62 + 0.7 * t, math.sin(a) * r))
            tube(pts, 0.017, "#c98f4a", seg=5, n=18, ao=False)

    def scoop(c, s, color):
        sculpted(V(c), V(s), color, bump=0.028, freq=5, face_y=-9, seg=44, rings=28, shade0=0.86)

    scoop((0, 1.56, 0), (1.02, 0.74, 1.02), "#ffb3d9")
    torus((0, 1.35, 0), 0.46, 0.11, "#ffb3d9")
    scoop((0.02, 2.06, 0.02), (0.82, 0.64, 0.82), "#8fe3ff")
    ball((0.05, 2.48, 0), 0.25, "#d62828", seg=20, rings=14)
    tube([(0.05, 2.58, 0), (0.1, 2.72, 0), (0.2, 2.8, 0.02)], 0.018, "#386641", seg=6)
    rng = random.Random(3)
    for i in range(20):
        a = rng.uniform(0, TAU)
        e = rng.uniform(0.35, 1.2)
        p = V((math.cos(a) * math.cos(e) * 0.52, 1.56 + math.sin(e) * 0.38, math.sin(a) * math.cos(e) * 0.52))
        d = V((rng.uniform(-1, 1), 0, rng.uniform(-1, 1))).normalized() * 0.04
        if math.hypot(p.x, p.z) > 0.38:
            tube([p - d, p + d], 0.018, ["#ffd60a", "#3a86ff", "#52b788", "#ffffff"][i % 4], seg=5, n=4)


@item("hat:halo")
def _():
    torus((0, 0.98, 0), 0.55, 0.062, "#fff5a0", seg=64, tseg=14, em=True)
    torus((0, 0.98, 0), 0.55, 0.095, "#ffe066", seg=64, tseg=12, em=True, alpha=0.28)


@item("hat:ltd-galaxyhalo")
def _():
    p = (0, 1.04, 0)
    torus(p, 0.62, 0.055, "#9d4edd", seg=64, tseg=12, em=True, spin=p)
    torus(p, 0.62, 0.095, "#5a189a", seg=64, tseg=10, em=True, alpha=0.3, spin=p)
    torus(p, 0.76, 0.016, "#4cc9f0", seg=64, tseg=6, em=True, spin=p, tilt=(0.14, 0, 0.06))
    for i in range(8):
        a = TAU * i / 8
        c = (math.cos(a) * 0.62, 1.04 + 0.04 * math.sin(a * 3), math.sin(a) * 0.62)
        extrude(star(4, 0.035, 0.13 if i % 2 else 0.09), 0.04, "#ffd6ff" if i % 2 else "#ffffff", center=c, tilt=(0, -a + math.pi / 2, 0), em=True, spin=p)
    ball((0.78, 1.13, 0), 0.15, "#4cc9f0", em=True, spin=p)


# ---------------- opaski, uszy, rogi ----------------

def headband(color, z=-0.05, w=0.07, th=0.03, R=0.655, low=0.0):
    pts = [(-R, low, z), (-R, 0.4, z), (-R + 0.07, 0.585, z), (-0.35, 0.655, z), (0, 0.665, z), (0.35, 0.655, z), (R - 0.07, 0.585, z), (R, 0.4, z), (R, low, z)]
    tube(pts, w, color, seg=12, n=40, flat=th / w, up=None) if False else None
    path = catmull(pts, 48)
    rings = []
    for i, p in enumerate(path):
        t = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        n = V((-t.y, t.x, 0))
        k = 0.7 if i in (0, len(path) - 1) else 1.0
        rings.append([p + n * (math.sin(a) * th * k) + V((0, 0, math.cos(a) * w * k)) for a in (TAU * j / 12 for j in range(12))])
    loft(rings, color)


def ear(outline, depth, color, base, tilt, inner=None, inner_color=None, bulge=0.02):
    extrude(spline2d(outline, 6), depth, color, center=base, tilt=tilt, bulge=bulge)
    if inner:
        c = V(base) + rot(V((0, 0, -depth / 2 - 0.012)), tilt)
        extrude(spline2d(inner, 6), 0.045, inner_color, center=c, tilt=tilt, bulge=0.005)


@item("hat:catears")
def _():
    headband("#2b2b2b")
    for s in (-1, 1):
        ear([(-0.27, 0), (-0.16, 0.26), (0.02 * s, 0.5), (0.18, 0.25), (0.27, 0), (0, -0.04)], 0.12, "#2b2b2b", (s * 0.38, 0.65, -0.05), (0, 0, -s * 0.2),
            [(-0.15, 0.07), (-0.08, 0.23), (0.015 * s, 0.37), (0.1, 0.22), (0.15, 0.07), (0, 0.05)], "#ff8fab")


@item("hat:bunny")
def _():
    headband("#f1f1f1")
    for s in (-1, 1):
        flop = s > 0
        for col, w, d, zoff in (("#ffffff", 0.19, 0.07, 0.0), ("#ffb3c6", 0.11, 0.025, -0.066)):
            if flop:
                path = [(0.24, 0.66, -0.05), (0.3, 1.1, -0.05), (0.36, 1.5, -0.1), (0.46, 1.62, -0.28), (0.56, 1.44, -0.48)]
            else:
                path = [(-0.24, 0.66, -0.05), (-0.3, 1.1, -0.04), (-0.38, 1.55, -0.03), (-0.44, 1.9, 0.02)]
            pts = catmull(path, 22)
            fr = frames(pts, V((0, 0.25, -1)))
            rings = []
            for i, p in enumerate(pts):
                t = i / 21
                if zoff and (t < 0.1 or t > 0.9):
                    continue
                k = max(0.12, math.sin(math.pi * (0.16 + 0.8 * t)) ** 0.7)
                _, side, up = fr[i]
                rings.append([p + up * (-zoff) + side * (math.cos(a) * w * k) + up * (math.sin(a) * d * (0.5 + 0.5 * k)) for a in (TAU * j / 16 for j in range(16))])
            loft(rings, col)


@item("hat:bear")
def _():
    headband("#5c3a1e")
    for s in (-1, 1):
        ball((s * 0.46, 0.8, -0.05), (0.52, 0.5, 0.24), "#8b5a2b", seg=28, rings=16)
        ball((s * 0.46, 0.8, -0.155), (0.3, 0.29, 0.1), "#d4a373", seg=24, rings=12)


def headphones_band(R, top, color):
    pts = [(-R, -0.1, 0), (-R - 0.01, 0.35, 0), (-R + 0.12, top - 0.1, 0), (0, top, 0), (R - 0.12, top - 0.1, 0), (R + 0.01, 0.35, 0), (R, -0.1, 0)]
    tube(pts, 0.1, color, seg=12, n=48, flat=0.55, up=V((0, 0, 1))) if False else None
    path = catmull(pts, 48)
    rings = []
    for p in path:
        i = len(rings)
        t = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        n = V((-t.y, t.x, 0))
        rings.append([p + n * (spow(math.sin(a), 0.7) * 0.05) + V((0, 0, spow(math.cos(a), 0.7) * 0.11)) for a in (TAU * j / 14 for j in range(14))])
    loft(rings, color)


@item("hat:headphones")
def _():
    headphones_band(0.73, 0.76, "#232323")
    tube([(-0.35, 0.755, 0), (0, 0.8, 0), (0.35, 0.755, 0)], 0.07, "#3a3a3a", seg=12, n=20, flat=0.6)
    for s in (-1, 1):
        torus((s * 0.67, -0.12, 0), 0.24, 0.09, "#3a3a3a", tilt=(0, 0, math.pi / 2), seg=32, tseg=12)
        ball((s * 0.79, -0.12, 0), (0.26, 0.64, 0.58), "#1f1f1f", e=0.85, ev=0.7, seg=28, rings=18)
        ball((s * 0.915, -0.12, 0), (0.07, 0.42, 0.38), "#e63946", ev=0.6, seg=24)
        ball((s * 0.945, -0.12, 0), (0.05, 0.2, 0.18), "#c9d1d9", ev=0.6)


@item("hat:flower")
def _():
    pts = [(squircle(a, 0.66, 3.5)[0], 0.55, squircle(a, 0.66, 3.5)[1]) for a in (TAU * i / 32 for i in range(33))]
    tube(pts, 0.035, "#40916c", seg=7, n=64)
    tube([(x * 1.01, y + 0.03 * math.sin(i * 1.7), z * 1.01) for i, (x, y, z) in enumerate(pts)], 0.022, "#52b788", seg=6, n=96)
    cols = ["#ff9ecf", "#ffffff", "#c77dff", "#ff6b6b"]
    for i in range(10):
        a = TAU * i / 10 - math.pi / 2
        x, z = squircle(a, 0.69, 3.5)
        n = V((x, 0.45, z)).normalized()
        tx = math.acos(n.y)
        yaw = math.atan2(n.x, n.z)
        c = V((x, 0.6, z))
        sz = 0.15 if i % 2 == 0 else 0.115
        for j in range(5):
            b = TAU * j / 5 + i
            off = rot(V((math.cos(b) * sz * 0.72, 0, math.sin(b) * sz * 0.72)), (tx, yaw, 0))
            ball(c + off, (sz * 0.95, sz * 0.36, sz * 0.95), cols[i % 4], tilt=(tx, yaw, 0), seg=10, rings=6)
        ball(c + n * 0.04, sz * 0.6, "#ffd60a", seg=10, rings=6)
        lx, lz = squircle(a + TAU / 20, 0.69, 3.5)
        ball((lx, 0.55, lz), (0.2, 0.05, 0.1), "#52b788", tilt=(0.5, -a, 0.2), seg=10, rings=6)


@item("hat:tiara")
def _():
    pts = [P(a, 46 - abs(a) * 0.12, 0.09) for a in range(-110, 111, 20)]
    tube(pts, 0.032, "#dfe7ff", seg=8, n=48)
    for i, (az, h) in enumerate(((-48, 0.16), (-24, 0.27), (0, 0.46), (24, 0.27), (48, 0.16))):
        b = P(az, 46 - abs(az) * 0.12, 0.1)
        n = head_normal(b)
        up = V((0, 0.9, 0)) + V((n.x, 0, n.z)) * 0.3
        tipp = b + up.normalized() * h
        for s in (-1, 1):
            side = V((math.cos(math.radians(az)), 0, math.sin(math.radians(az)))) * 0.12 * s
            tube([b + side, b.lerp(tipp, 0.6) + side * 0.35, tipp], 0.024, "#dfe7ff", seg=7, n=14)
        ball(tipp, 0.07, "#ffffff", em=True)
        ball(b + n * 0.02 + V((0, h * 0.45, 0)), (0.075, 0.1, 0.07), "#bde0fe" if az else "#ff4d8d", e=1.5, em=True, seg=8, rings=6, sharp=20)
    for az in (-80, -62, 62, 80):
        ball(P(az, 46 - abs(az) * 0.12, 0.12), 0.07, "#bde0fe", em=True, seg=8, rings=6)


@item("hat:ninja")
def _():
    revolve([(0.645, 0.28, 6), (0.678, 0.3, 6), (0.685, 0.39, 6), (0.678, 0.48, 6), (0.645, 0.5, 6), (0.63, 0.39, 6)], "#c1121f", seg=72)
    rbox((0, 0.39, -0.692), (0.56, 0.2, 0.06), "#aeb6bf", e=0.3)
    tube([(-0.12, 0.38, -0.728), (-0.02, 0.44, -0.732), (0.08, 0.4, -0.732), (0.0, 0.36, -0.732), (-0.02, 0.39, -0.732), (0.14, 0.34, -0.728)], 0.012, "#495057", seg=5, n=24)
    for s in (-1, 1):
        ball((s * 0.23, 0.39, -0.723), 0.04, "#6c757d")
    ball((0, 0.39, 0.72), (0.22, 0.18, 0.16), "#9d0208", e=0.8)
    for s in (-1, 1):
        lock([(s * 0.04, 0.38, 0.73), (s * 0.2, 0.22, 0.92), (s * 0.24, -0.1, 0.94), (s * 0.4, -0.42, 0.98)], 0.19, 0.045, "#c1121f", push=False, n=16, ridges=False, point=5, tip=0.5)


@item("hat:antlers")
def _():
    headband("#6b4430")
    for s in (-1, 1):
        main = [(s * 0.34, 0.62, -0.05), (s * 0.48, 0.95, 0.0), (s * 0.72, 1.2, 0.02), (s * 0.76, 1.52, -0.02)]
        horn(main, 0.095, "#8b5a2b", seg=10)
        horn([(s * 0.47, 0.93, 0.0), (s * 0.34, 1.12, -0.04), (s * 0.34, 1.34, -0.08)], 0.062, "#8b5a2b", seg=8)
        horn([(s * 0.65, 1.13, 0.01), (s * 0.94, 1.22, -0.02), (s * 1.06, 1.4, -0.06)], 0.058, "#8b5a2b", seg=8)
        horn([(s * 0.57, 1.04, 0.01), (s * 0.78, 1.0, -0.08), (s * 0.93, 1.06, -0.14)], 0.05, "#a06a34", seg=8)
        ear([(-0.1, 0), (-0.09, 0.14), (0, 0.26), (0.09, 0.14), (0.1, 0)], 0.07, "#a06a34", (s * 0.55, 0.6, -0.1), (0, 0, -s * 1.0), [(-0.05, 0.05), (0, 0.18), (0.05, 0.05)], "#e6b8a2")
    ball((0, -0.09, -0.68), (0.24, 0.2, 0.2), "#e63946", em=True)


@item("hat:horns")
def _():
    for s in (-1, 1):
        horn([(s * 0.34, 0.54, -0.2), (s * 0.55, 0.82, -0.28), (s * 0.63, 1.08, -0.24), (s * 0.5, 1.34, -0.14)], 0.17, "#a4161a", ribs=1, n=26)
        torus((s * 0.37, 0.61, -0.22), 0.15, 0.035, "#5a0007", tilt=(-0.1, 0, -s * 0.62), seg=24, tseg=8)


@item("hat:ltd-goldhorns")
def _():
    headband("#7a5a00", z=0.02)
    for s in (-1, 1):
        horn([(s * 0.6, 0.38, 0), (s * 1.02, 0.52, 0.02), (s * 1.28, 0.9, -0.02), (s * 1.16, 1.34, -0.18), (s * 0.94, 1.5, -0.3)], 0.23, "#ffc300", ribs=1, n=34, seg=18)
        for p, t, r in (((s * 0.8, 0.43, 0.0), (0, 0, -s * 1.3), 0.215), ((s * 1.17, 0.7, 0.0), (0, 0, -s * 0.6), 0.175)):
            torus(p, r, 0.035, "#fff1b8", tilt=t, seg=28, tseg=8)
        ball((s * 0.73, 0.46, -0.16), 0.11, "#e0115f", em=True, seg=8, rings=6)


@item("hat:unicorn")
def _():
    base, tipp = V((0, 0.58, -0.3)), V((0, 1.52, -0.66))
    ax = tipp - base
    a1 = ax.orthogonal().normalized()
    a2 = ax.normalized().cross(a1)
    rings = []
    n, seg = 40, 18
    for i in range(n):
        t = i / (n - 1)
        r = 0.15 * (1 - t) + 0.008
        ring = []
        for j in range(seg):
            a = TAU * j / seg
            k = 1 + 0.2 * math.sin(a * 2 + t * 26)
            ring.append(base + ax * t + (a1 * math.cos(a) + a2 * math.sin(a)) * r * k)
        rings.append(ring)
    loft(rings, "#ffd60a", [[0.8 + 0.2 * math.sin(TAU * j / seg * 2 + i / (n - 1) * 26) for j in range(seg)] for i in range(n)])
    for i, c in enumerate(RAINBOW):
        el = 82 - i * 7
        for k, dx in enumerate((-9, 9)):
            ang = 80 + i * 24 + k * 8
            az, e = (0, ang) if ang <= 90 else (180, 180 - ang)
            s = P(az + dx, min(88, e), 0.08)
            fwd = P(0 if ang + 40 <= 90 else 180, ang + 40 if ang + 40 <= 90 else 180 - ang - 40, 0.18)
            side = V((0.28 * (1 if (i + k) % 2 else -1), -0.2, 0.06))
            lock([s, s.lerp(fwd, 0.5) + head_normal(s) * 0.14, fwd + side], 0.27, 0.14, c, n=14, d=0.09, base=0.86)
    for s in (-1, 1):
        ear([(-0.13, 0), (-0.09, 0.2), (0.01 * s, 0.4), (0.1, 0.2), (0.13, 0)], 0.08, "#ffffff", (s * 0.46, 0.6, -0.05), (0, 0, -s * 0.28), [(-0.07, 0.06), (0, 0.28), (0.07, 0.06)], "#ff9ecf")


@item("hat:dino")
def _():
    pts = [(0, 50), (0, 70), (0, 89), (180, 70), (180, 50), (180, 30), (180, 8), (180, -14), (180, -34)]
    sizes = [0.3, 0.42, 0.52, 0.5, 0.44, 0.38, 0.32, 0.26, 0.2]
    for i, ((az, el), h) in enumerate(zip(pts, sizes)):
        b = P(az, el, 0.07)
        n = head_normal(b)
        t = V((0, -n.z, n.y))  # w stronę tyłu
        if t.dot(V((0, -0.3, 1))) < 0 and n.y > 0.5:
            t = -t
        if n.z > 0.5:
            t = V((0, -1, 0))
        w = h * 0.55
        outline = [b - t * w - n * 0.04, b - t * w * 0.3 + n * h * 0.62, b + t * w * 0.7 + n * h, b + t * w * 0.72 + n * h * 0.45, b + t * w - n * 0.04]
        rings = []
        for k, d in ((0.82, -0.09), (1.0, 0.0), (0.82, 0.09)):
            rings.append([b + (p - b) * k + V((d, 0, 0)) for p in outline])
        loft(rings, "#52b788" if i % 2 else "#43aa8b", sharp=30)
    spine = [P(az, el, 0.045) for az, el in pts]
    tube(spine, 0.085, "#2d6a4f", seg=10, n=48)


@item("hat:bee")
def _():
    headband("#222222")
    for s in (-1, 1):
        tube([(s * 0.22, 0.66, -0.06), (s * 0.28, 1.0, -0.08), (s * 0.44, 1.24, -0.14)], 0.027, "#222222", seg=8, n=18)
        c = V((s * 0.47, 1.32, -0.16))
        ball(c, 0.28, "#ffd60a", seg=24, rings=16)
        torus(c, 0.128, 0.026, "#222222", tilt=(0, 0, -s * 0.5), seg=28, tseg=8)


# ---------------- czapki i opaski nastolatków: streetwear, skater, grunge, emo, sport ----------------

def turn(start, yaw):
    """obraca części od indeksu start wokół osi pionowej (np. czapka tyłem)"""
    for pt in CUR[start:]:
        pt["v"] = [rot(p, (0, yaw, 0)) for p in pt["v"]]


@item("hat:cap-back")
def _():
    n0 = len(CUR)
    cap_like("#1b1b1b", "#111111")
    # z tyłu czapki wycięcie z paskiem do regulacji - po obróceniu jest nad czołem
    rbox((0, 0.4, HW + 0.012), (0.34, 0.15, 0.03), "#2b2b2b", e=0.35)
    rbox((0, 0.36, HW + 0.03), (0.4, 0.05, 0.03), "#3a3a3a", e=0.3)
    for x in (-0.12, -0.04, 0.04, 0.12):
        ball((x, 0.36, HW + 0.048), (0.026, 0.026, 0.012), "#e8e8e8")
    badge((HW + 0.004, 0.52, 0.05), 0.11, "#ffffff", 0.04, tilt=(0, math.pi / 2, 0))
    turn(n0, math.pi)


@item("hat:snapback")
def _():
    top = 0.92
    crown("#111111", top)
    stitches("#2b2b2b", top, phase=TAU / 12)
    band("#111111", 0.3, 0.345, HW + 0.006)
    visor("#39d353", y=0.37, droop=0.02, curve=0.015, length=0.6)
    button("#39d353", top + 0.005)
    # błyskawica z przodu i naklejka na daszku
    extrude([(0.04, 0.17), (-0.09, -0.01), (-0.01, -0.01), (-0.05, -0.17), (0.09, 0.03), (0.01, 0.03)], 0.03, "#39d353", center=(0, 0.6, -HW - 0.022), bevel=0.25)
    ball((0.24, 0.41, -1.0), (0.17, 0.012, 0.17), "#d9dee4", ao=False)


def slouch_beanie(main, cuff, stripe=None, pom=None):
    def knit(p, a):
        k = 1 + 0.014 * math.sin(a * 36)
        q = V((p.x * k, p.y, p.z * k))
        t = smooth((q.y - 0.72) / 0.5)
        # luźny czubek opada do tyłu
        return V((q.x * (1 - 0.1 * t), q.y - 0.14 * t * t, q.z + 0.42 * t))

    revolve([(0.66, 0.5, 7), (HW + 0.0, 0.5, 7), (HW * 1.0, 0.72, 5.5), (HW * 0.94, 0.94, 4.5), (HW * 0.78, 1.12, 3.5), (HW * 0.5, 1.24, 2.6), (0.02, 1.27, 2), (0.01, 1.1, 2), (0.45, 0.85, 4)], main, seg=144, warp=knit, closed=True)
    revolve([(0.68, 0.3, 7), (HW + 0.025, 0.31, 7), (HW + 0.045, 0.43, 7), (HW + 0.025, 0.54, 7), (0.68, 0.55, 7), (0.66, 0.42, 7)], cuff, seg=144, warp=knit)
    if stripe:
        recolor(lambda c: int((c.y - 0.55) / 0.11) % 2 == 0 and c.y > 0.56, stripe, src=main)
    if pom:
        sculpted(V((0, 1.2, 0.5)), V((0.36, 0.36, 0.36)), pom, bump=0.05, freq=14, face_y=-9, seg=32, rings=22, shade0=0.85)


@item("hat:beanie-slouch")
def _():
    slouch_beanie("#3d3d3d", "#333333")
    rbox((-0.45, 0.42, -HW - 0.035), (0.2, 0.12, 0.03), "#d9d9d9", e=0.3, tilt=(0, 0.6, 0))


@item("hat:beanie-stripe")
def _():
    slouch_beanie("#1b1b1b", "#161616", stripe="#ff4fa3", pom="#ff4fa3")


@item("hat:bucket-black")
def _():
    revolve([(0.68, 0.38, 7), (HW + 0.008, 0.39, 7), (HW - 0.005, 0.62, 6), (HW - 0.05, 0.8, 4.5), (0.5, 0.88, 3.5), (0.02, 0.9, 2), (0.01, 0.82, 2), (0.55, 0.7, 4)], "#1b1b1b", seg=64)
    revolve([(0.7, 0.46, 7), (HW + 0.02, 0.45, 6.5), (0.9, 0.34, 3.5), (1.04, 0.22, 2.3), (1.03, 0.18, 2.3), (0.9, 0.27, 3.5), (0.69, 0.34, 7)], "#232323", seg=64)
    for r, y in ((0.8, 0.415), (0.88, 0.37), (0.96, 0.31)):
        revolve([(r, y + 0.01, 3), (r + 0.012, y + 0.01, 3), (r + 0.012, y - 0.003, 3), (r, y - 0.003, 3)], "#e8e8e8", seg=64, ao=False)
    for y in (0.52, 0.66):
        revolve([(HW + 0.004, y - 0.006, 6), (HW + 0.012, y, 6), (HW + 0.004, y + 0.006, 6)], "#e8e8e8", seg=64, ao=False)
    rbox((0, 0.6, -HW - 0.01), (0.26, 0.12, 0.03), "#ffffff", e=0.3)


def terry_band(color, y0, y1, h=0.676, stripes=()):
    def knit(p, a):
        k = 1 + 0.01 * math.sin(a * 60) + 0.006 * math.sin(p.y * 90)
        return V((p.x * k, p.y, p.z * k))

    m = (y0 + y1) / 2
    revolve([(h - 0.035, y0, 6), (h, y0 + 0.012, 6), (h + 0.012, m, 6), (h, y1 - 0.012, 6), (h - 0.035, y1, 6), (h - 0.06, m, 6)], color, seg=96, warp=knit)
    for c, yy in stripes:
        revolve([(h + 0.008, yy - 0.014, 6), (h + 0.016, yy, 6), (h + 0.008, yy + 0.014, 6), (h - 0.01, yy, 6)], c, seg=96, ao=False)


@item("hat:sweatband")
def _():
    terry_band("#ffffff", 0.27, 0.5, stripes=(("#e63946", 0.34), ("#1d4ed8", 0.43)))


@item("hat:tennis-visor")
def _():
    terry_band("#ffffff", 0.3, 0.46, h=0.69)
    visor("#ffffff", y=0.37, length=0.56, z0=-0.68)
    rbox((0, 0.39, -HW - 0.02), (0.22, 0.08, 0.03), "#2d9d4a", e=0.3)


@item("hat:bow-band")
def _():
    headband("#1b1b1b")
    c = V((0.34, 0.72, -0.08))
    for s in (-1, 1):
        pts = [(0.0, 0.05), (0.12, 0.13), (0.26, 0.18), (0.31, 0.08), (0.29, 0.0), (0.31, -0.09), (0.25, -0.17), (0.12, -0.12), (0.0, -0.05)]
        pts = [(s * x, y) for x, y in pts]
        if s < 0:
            pts = pts[::-1]
        extrude(spline2d(pts, 4), 0.1, "#ff8fc7", center=c, tilt=(0.25, 0.1, -0.35), bevel=0.3, bulge=0.035)
    rbox(c + V((0, 0, -0.02)), (0.13, 0.15, 0.13), "#e75a9f", e=0.6, tilt=(0.25, 0.1, -0.35))


@item("hat:hairclips")
def _():
    for (az, el), col, deco in (((-30, 44), "#ff70a6", "heart"), ((-48, 50), "#ffd60a", "star"), ((-38, 60), "#b388ff", None), ((-56, 38), "#70d6ff", None)):
        b = P(az, el, 0.12)
        n = head_normal(b)
        yaw = math.atan2(n.x, n.z)
        pitch = -math.asin(clamp(n.y, -1, 1))
        rbox(b, (0.3, 0.065, 0.045), col, e=0.35, tilt=(pitch, yaw, 0.5))
        if deco == "star":
            extrude(star(5, 0.04, 0.09), 0.035, col, center=b + n * 0.03, tilt=(pitch, yaw, 0))
        elif deco == "heart":
            pts = [(math.sin(t) ** 3 * 0.085, (13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)) / 16 * 0.085) for t in (TAU * i / 24 for i in range(24))]
            extrude(pts, 0.035, col, center=b + n * 0.03, tilt=(pitch, yaw, 0))


@item("hat:goggles")
def _():
    revolve([(0.665, 0.42, 6), (0.678, 0.43, 6), (0.68, 0.5, 6), (0.678, 0.57, 6), (0.665, 0.58, 6), (0.65, 0.5, 6)], "#2b2b2b", seg=72)
    tilt = (-0.3, 0, 0)
    c = V((0, 0.47, -0.7))
    rbox(c, (0.92, 0.32, 0.18), "#3a86ff", e=0.4, ev=0.4, tilt=tilt)
    rbox(c + rot(V((0, 0, -0.07)), tilt), (0.8, 0.24, 0.06), "#7ec8ff", e=0.45, ev=0.45, tilt=tilt)
    ball(c + rot(V((-0.2, 0.04, -0.11)), tilt), (0.22, 0.05, 0.02), "#ffffff", alpha=0.7, em=True, tilt=tilt, ao=False)
    rbox(c + rot(V((0, -0.13, -0.02)), tilt), (0.14, 0.08, 0.14), "#2b2b2b", e=0.4, tilt=tilt)


@item("hat:cat-headphones")
def _():
    headphones_band(0.73, 0.76, "#ff8fc7")
    tube([(-0.35, 0.755, 0), (0, 0.8, 0), (0.35, 0.755, 0)], 0.07, "#ffd1e8", seg=12, n=20, flat=0.6)
    for s in (-1, 1):
        torus((s * 0.67, -0.12, 0), 0.24, 0.09, "#ffd1e8", tilt=(0, 0, math.pi / 2), seg=32, tseg=12)
        ball((s * 0.79, -0.12, 0), (0.26, 0.64, 0.58), "#ff8fc7", e=0.85, ev=0.7, seg=28, rings=18)
        ball((s * 0.92, -0.12, 0), (0.06, 0.36, 0.32), "#ff4fa3", ev=0.6, seg=24, em=True)
        ear([(-0.2, 0), (-0.12, 0.2), (0.02 * s, 0.38), (0.14, 0.19), (0.2, 0), (0, -0.03)], 0.1, "#ff8fc7", (s * 0.42, 0.78, 0.0), (0, 0, -s * 0.3),
            [(-0.11, 0.05), (-0.06, 0.17), (0.01 * s, 0.28), (0.07, 0.16), (0.11, 0.05), (0, 0.04)], "#ff4fa3")


# ---------------- plecy (środek tułowia, plecy to z = +0.5) ----------------

def strap(color, xs=0.55, top=1.04, bottom=-0.5, front=True):
    """szelki przez ramiona"""
    for s in (-1, 1):
        pts = [(s * xs, 0.5, 0.58), (s * xs, 0.98, 0.5), (s * xs, top, 0.3), (s * xs, top + 0.005, -0.3), (s * xs, 0.98, -0.5), (s * xs, 0.5, -0.54), (s * xs, bottom, -0.54), (s * (xs + 0.2), bottom - 0.18, -0.52)]
        path = catmull(pts, 40)
        rings = []
        for i, p in enumerate(path):
            t = (path[min(i + 1, 39)] - path[max(i - 1, 0)]).normalized()
            side = V((1, 0, 0))
            n = t.cross(side).normalized()
            rings.append([p + side * (spow(math.cos(a), 0.6) * 0.09) + n * (spow(math.sin(a), 0.6) * 0.028) for a in (TAU * j / 10 for j in range(10))])
        loft(rings, color)


@item("back:backpack")
def _():
    rbox((0, -0.12, 0.84), (1.36, 1.5, 0.64), "#e76f51", e=0.45, ev=0.45, seg=32, rings=22)
    rbox((0, 0.4, 0.88), (1.4, 0.54, 0.68), "#d65f43", e=0.45, ev=0.55, seg=32)
    rbox((0, -0.46, 1.17), (1.0, 0.62, 0.22), "#f4a261", e=0.4, ev=0.45, seg=32)
    tube([(-0.44, -0.24, 1.27), (0, -0.23, 1.3), (0.44, -0.24, 1.27)], 0.018, "#8a3d28", seg=6)
    rbox((0.3, -0.31, 1.31), (0.06, 0.14, 0.04), "#c9d1d9", e=0.5)
    for s in (-1, 1):
        rbox((s * 0.74, -0.42, 0.82), (0.2, 0.66, 0.42), "#f4a261", e=0.6, ev=0.5)
        rbox((s * 0.3, 0.22, 1.215), (0.13, 0.3, 0.07), "#5a2e1f", e=0.4)
        rbox((s * 0.3, 0.13, 1.255), (0.19, 0.14, 0.05), "#e9c46a", e=0.35)
    torus((0, 0.68, 0.84), 0.2, 0.045, "#5a2e1f", tilt=(math.pi / 2, 0, 0))
    strap("#a8462f")


@item("back:teddy")
def _():
    fur, light = "#b5835a", "#ead2b0"
    ball((0, -0.4, 0.96), (0.9, 0.96, 0.76), fur, seg=28, rings=20)
    ball((0, 0.36, 0.98), (0.8, 0.7, 0.68), fur, seg=28, rings=20)
    for s in (-1, 1):
        ball((s * 0.31, 0.69, 0.96), (0.3, 0.3, 0.18), fur)
        ball((s * 0.31, 0.69, 1.04), (0.17, 0.17, 0.08), light)
        ball((s * 0.15, 0.45, 1.3), 0.09, "#1b1b1b")
        ball((s * 0.125, 0.47, 1.34), 0.028, "#ffffff", em=True, ao=False)
        ball((s * 0.43, -0.2, 1.06), (0.26, 0.6, 0.3), fur, tilt=(0, 0, s * 0.6))
        ball((s * 0.33, -0.82, 1.12), (0.36, 0.32, 0.46), fur)
        ball((s * 0.33, -0.82, 1.34), (0.2, 0.2, 0.06), light)
    ball((0, 0.24, 1.27), (0.34, 0.25, 0.22), light)
    ball((0, 0.31, 1.38), (0.13, 0.09, 0.07), "#3b2418")
    ball((0, -0.44, 1.3), (0.5, 0.56, 0.12), light)
    for s in (-1, 1):
        extrude([(0, 0), (s * 0.24, 0.12), (s * 0.24, -0.12)], 0.08, "#d62828", center=(0, 0.03, 1.29), bevel=0.4)
    ball((0, 0.03, 1.32), 0.11, "#9d0208")
    rbox((0, -0.55, 0.66), (1.0, 0.8, 0.28), "#7a4e25", e=0.4)
    strap("#6b4430")


def diag(items_center, angle):
    """pomocnik: układ obrócony na plecach"""
    c = V(items_center)

    def f(x, y, z=0.0):
        return rot(V((x, y, z)), (0, 0, angle)) + c

    return f


@item("back:guitar")
def _():
    a = 0.62
    f = diag((0.1, -0.35, 0.68), a)
    body = spline2d([(0, -0.74), (0.5, -0.6), (0.57, -0.24), (0.34, 0.04), (0.43, 0.34), (0.3, 0.56), (0, 0.5), (-0.3, 0.56), (-0.43, 0.34), (-0.34, 0.04), (-0.57, -0.24), (-0.5, -0.6)], 5)
    extrude(body, 0.24, "#d62828", center=f(0, 0), tilt=(0, 0, a), bevel=0.12)
    extrude(spline2d([(-0.28, -0.46), (0.28, -0.46), (0.3, -0.1), (0.12, 0.16), (-0.18, 0.2), (-0.34, -0.1)], 5), 0.04, "#f8f4ec", center=f(0, 0, 0.125), tilt=(0, 0, a))
    for yy in (-0.28, -0.02):
        rbox(f(0, yy, 0.17), (0.34, 0.12, 0.06), "#2b2b2b", e=0.3, tilt=(0, 0, a))
    rbox(f(0, -0.47, 0.15), (0.3, 0.08, 0.07), "#c9d1d9", e=0.3, tilt=(0, 0, a))
    rbox(f(0, 0.98, 0.07), (0.2, 1.06, 0.1), "#6b4430", e=0.3, tilt=(0, 0, a))
    for i in range(7):
        rbox(f(0, 0.6 + i * 0.13, 0.125), (0.2, 0.018, 0.02), "#e9d8a6", e=0.5, tilt=(0, 0, a))
    extrude(spline2d([(-0.1, -0.15), (0.12, -0.15), (0.2, 0.16), (0.1, 0.26), (-0.12, 0.18)], 5), 0.11, "#8b0f14", center=f(0.02, 1.64, 0.07), tilt=(0, 0, a))
    for i in range(3):
        ball(f(-0.15, 1.56 + i * 0.1, 0.07), (0.09, 0.055, 0.08), "#c9d1d9", tilt=(0, 0, a))
        ball(f(0.2, 1.56 + i * 0.1, 0.07), (0.09, 0.055, 0.08), "#c9d1d9", tilt=(0, 0, a))
    for x in (-0.05, 0, 0.05):
        tube([f(x, -0.47, 0.2), f(x, 1.52, 0.15)], 0.007, "#e8eef5", seg=5, n=4, ao=False)


@item("back:sword-back")
def _():
    a = 0.65
    f = diag((0.0, 0.05, 0.68), a)
    blade = [(-0.14, -0.55), (-0.13, -1.2), (0, -1.48), (0.13, -1.2), (0.14, -0.55)]
    rings = []
    outline = [(-0.13, 0.62), (-0.15, -1.1), (0, -1.5), (0.15, -1.1), (0.13, 0.62)]
    for k, d in ((0.15, -0.045), (1.0, 0.0), (0.15, 0.045)):
        rings.append([f(x * k, y, d) for x, y in outline])
    loft(rings, "#c9d1d9", sharp=15)
    for d in (-0.046, 0.046):
        tube([f(0, 0.6, d), f(0, -1.15, d)], 0.016, "#8d99a6", seg=6, n=4)
    guard = spline2d([(-0.46, 0.06), (-0.2, 0.09), (0, 0.15), (0.2, 0.09), (0.46, 0.06), (0.42, -0.05), (0, -0.07), (-0.42, -0.05)], 4)
    extrude(guard, 0.16, "#d4a017", center=f(0, 0.68), tilt=(0, 0, a))
    ball(f(0, 0.69, 0.09), 0.11, "#e0115f", em=True, seg=8, rings=6)
    tube([f(0, 0.72), f(0, 1.25)], 0.07, "#5a3a29", seg=10, n=8)
    for i in range(5):
        torus(f(0, 0.82 + i * 0.095), 0.07, 0.017, "#3d2314", tilt=(0.0, 0, a + 0.25), seg=16, tseg=6)
    ball(f(0, 1.33), 0.18, "#d4a017")


@item("back:turtle")
def _():
    def shell(cx, cy, w, h, d, z, color):
        ball((cx, cy, z), (w, h, d), color, seg=40, rings=24)

    shell(0, -0.05, 1.8, 2.0, 0.86, 0.62, "#2d6a4f")
    torus((0, -0.05, 0.62), 0.87, 0.1, "#95d5b2", tilt=(math.pi / 2, 0, 0), sz=1.1, seg=56)
    plates = [(0, 0, 0.3), (0, 0.55, 0.25), (0, -0.58, 0.25), (-0.48, 0.28, 0.24), (0.48, 0.28, 0.24), (-0.48, -0.3, 0.24), (0.48, -0.3, 0.24)]
    for x, y, r in plates:
        k = max(0.0, 1 - (x / 0.9) ** 2 - (y / 1.0) ** 2)
        z = 0.62 + 0.43 * math.sqrt(k)
        nrm = V((x / 0.81, y / 1.0, math.sqrt(k) / 0.43 * 0.43 + 0.1)).normalized()
        yaw = math.atan2(nrm.x, nrm.z)
        pitch = -math.asin(clamp(nrm.y, -1, 1))
        hexo = [(math.cos(TAU * i / 6) * r, math.sin(TAU * i / 6) * r) for i in range(6)]
        extrude(hexo, 0.08, "#52b788", center=(x, y - 0.05, z - 0.015), tilt=(pitch, yaw, 0), bevel=0.2, bulge=0.04, sharp=25)
    strap("#1b4332", xs=0.6)


def cape(color, lining):
    cols, rows = 33, 22
    front, backf = [], []
    for i in range(rows):
        t = i / (rows - 1)
        y = 0.98 - 2.95 * t
        w = 0.88 + 0.52 * t
        top, bot = [], []
        for j in range(cols):
            u = -1 + 2 * j / (cols - 1)
            fold = math.sin(u * 3.6 * math.pi) * 0.11 * smooth(t * 1.6)
            z = 0.6 + 0.55 * t * t + fold - 0.06 * u * u * (1 - t)
            yy = y + (0.08 * math.cos(u * 3.6 * math.pi) * smooth((t - 0.85) / 0.15))
            top.append(V((u * w, yy, z + 0.03)))
            bot.append(V((u * w, yy, z - 0.015)))
        front.append(top)
        backf.append(bot)
    # dwie warstwy: wierzch i podszewka
    for layer, c in ((front, color), (backf, lining)):
        rings = [r + [p + V((0, 0, -0.02)) for p in r[::-1]] for r in layer]
        loft(rings, c)
    # kołnierz na ramionach i spinki
    tube([(-0.9, 0.96, 0.55), (-0.62, 1.06, 0.58), (0, 1.0, 0.62), (0.62, 1.06, 0.58), (0.9, 0.96, 0.55)], 0.11, color, seg=12, n=30)
    for s in (-1, 1):
        tube([(s * 0.72, 1.02, 0.56), (s * 0.78, 1.07, 0.1), (s * 0.7, 1.05, -0.42), (s * 0.55, 0.82, -0.54)], 0.075, color, seg=10, n=20)
        ball((s * 0.55, 0.8, -0.55), (0.24, 0.24, 0.12), "#ffd60a")
        ball((s * 0.55, 0.8, -0.61), (0.11, 0.11, 0.06), "#c9a227")
    tube([(-0.55, 0.78, -0.57), (0, 0.66, -0.57), (0.55, 0.78, -0.57)], 0.022, "#ffd60a", seg=6, n=20)


@item("back:cape-red")
def _():
    cape("#d62828", "#8d1018")


@item("back:cape-purple")
def _():
    cape("#7b2cbf", "#4a1578")


def mirror_x(pts):
    return [(-p[0], p[1], p[2]) for p in pts]


def feather(root, tipp, w, color, th=0.07, bend=0.12, base_s=0.88, **kw):
    r, t = V(root), V(tipp)
    m = r.lerp(t, 0.5) + V((0, bend, 0.02))
    d = (t - r).normalized()
    lock([r, m, t], w, th, color, push=False, n=14, ridges=True, point=4.0, tip=0.2, root=0.55, base=base_s, up=V((0, 0, 1)), **kw)


def angel_wing(s, c1, c2, c3, scale=1.0, em=False, th=0.07):
    bone = [(0.25, 0.2, 0.62), (0.75, 0.95, 0.74), (1.45, 1.35, 0.86), (2.1, 1.25, 0.96)]
    path = catmull(bone, 30)
    sc = lambda p: V((s * p[0] * scale, p[1] * scale, p[2]))
    # lotki (długie), pokrywy (średnie) i puch przy kości
    for layer, count, L0, L1, w, color, dz in ((0, 12, 0.9, 1.7, 0.27, c1, -0.04), (1, 11, 0.55, 0.95, 0.26, c2, 0.035), (2, 10, 0.3, 0.45, 0.24, c3, 0.1)):
        for i in range(count):
            t = i / (count - 1)
            p = path[int(t * 29)]
            ang = math.radians(lerp(-100, -8, smooth(t) if layer == 0 else t * 0.9))
            L = lerp(L0, L1, math.sin(math.pi * (0.12 + 0.7 * t)))
            root = p + V((0, -0.02 - 0.03 * layer, dz + 0.004 * i))
            tipp = root + V((math.cos(ang) * L, math.sin(ang) * L, 0.1))
            feather(sc(root), sc(tipp), w, color, th, bend=0.06, em=em)
    tube([sc(p + V((0, 0.02, 0.08))) for p in path], lambda t: 0.12 * (1 - t * 0.75), c3, seg=10, n=30, em=em)


@item("back:wings-angel")
def _():
    for s in (-1, 1):
        angel_wing(s, "#ffffff", "#f1f4ff", "#e0e7ff")


@item("back:rainbow-wings")
def _():
    for s in (-1, 1):
        bone = [(0.25, 0.2, 0.62), (0.75, 0.95, 0.74), (1.45, 1.35, 0.86), (2.1, 1.25, 0.96)]
        path = catmull(bone, 30)
        for i in range(12):
            t = i / 11
            p = path[int(t * 29)]
            ang = math.radians(lerp(-100, -6, smooth(t)))
            L = lerp(1.0, 1.8, math.sin(math.pi * (0.12 + 0.7 * t)))
            c = RAINBOW[min(5, i // 2)]
            for k, Lk, dz in ((0, 1.0, -0.04), (1, 0.55, 0.05)):
                root = p + V((0, -0.03, dz + i * 0.004))
                tipp = root + V((math.cos(ang) * L * Lk, math.sin(ang) * L * Lk, 0.1))
                feather((s * root.x, root.y, root.z), (s * tipp.x, tipp.y, tipp.z), 0.29 - k * 0.03, c, 0.08, bend=0.06, base_s=0.92)
        tube([(s * p.x, p.y + 0.02, p.z + 0.08) for p in path], lambda t: 0.12 * (1 - t * 0.7), "#ffffff", seg=10, n=30)


@item("back:ltd-diamondwings")
def _():
    for s in (-1, 1):
        bone = [(0.25, 0.2, 0.62), (0.8, 1.0, 0.74), (1.5, 1.45, 0.86), (2.25, 1.45, 0.98)]
        path = catmull(bone, 30)

        def crystal(root, tipp, w, color, em=False, alpha=1.0):
            r, t = V(root), V(tipp)
            d = (t - r)
            side = V((-d.y, d.x, 0)).normalized() * w
            m = r + d * 0.32
            outline = [r, m + side, t, m - side]
            ctr = m + d * 0.08
            loft([[ctr + (p - ctr) * 0.04 + V((0, 0, -0.1)) for p in outline], [p.copy() for p in outline], [ctr + (p - ctr) * 0.04 + V((0, 0, 0.1)) for p in outline]], color, em=em, alpha=alpha, sharp=10)

        for i in range(9):
            t = i / 8
            p = path[int(t * 29)]
            ang = math.radians(lerp(-96, 4, t))
            L = lerp(1.0, 1.75, math.sin(math.pi * (0.15 + 0.68 * t)))
            tipp = p + V((math.cos(ang) * L, math.sin(ang) * L, 0.1))
            col = ["#b9f2ff", "#e8fcff", "#7fd8f5"][i % 3]
            crystal((s * p.x, p.y, p.z + i * 0.006), (s * tipp.x, tipp.y, tipp.z), 0.17, col, alpha=0.92)
            t2 = p + V((math.cos(ang + 0.14) * L * 0.55, math.sin(ang + 0.14) * L * 0.55, 0.2))
            crystal((s * p.x, p.y, p.z + 0.12), (s * t2.x, t2.y, t2.z), 0.11, "#ffffff", em=i % 2 == 0)
        horn([(s * x, y, z + 0.06) for x, y, z in bone], 0.15, "#dff8ff", seg=6)
        ball((s * 0.42, 0.42, 0.74), 0.3, "#ffffff", e=1.8, em=True, seg=8, rings=6, sharp=15)


def membrane_wing(s, bone_c, skin_c, tips, elbow, wrist, claw_c=None, em=False, thick=0.045):
    root = V((0.22, 0.25, 0.6))
    el, wr = V(elbow), V(wrist)
    tp = [V(t) for t in tips]
    mx = lambda p: V((s * p.x, p.y, p.z))
    # błona: wachlarz od nadgarstka między palcami, z łukowatym brzegiem
    chain = [wr] + []
    edges = list(zip(tp[:-1], tp[1:])) + [(tp[-1], V((0.3, -0.7, 0.6)))]
    centers = [wr] * (len(tp) - 1) + [el]
    spans = [(c, a, b) for c, (a, b) in zip(centers, edges)] + [(el, wr, tp[-1]), (root, el, V((0.3, -0.7, 0.6)))]
    for k, (c, a, b) in enumerate(spans):
        n = 12
        pts = []
        for i in range(n + 1):
            t = i / n
            p = a.lerp(b, t)
            if k < len(edges):
                p += (c - p) * (0.2 * math.sin(math.pi * t))
            pts.append(p)
        rows = 5
        grid = [[c.lerp(p, j / rows) + V((0, 0, -0.07 * math.sin(math.pi * i / n) * (j / rows) + 0.003 * k)) for i, p in enumerate(pts)] for j in range(rows + 1)]
        grid[0] = [c + (p - c) * 0.012 for p in pts]
        rings = [[mx(p + V((0, 0, thick / 2))) for p in row] + [mx(p - V((0, 0, thick / 2))) for p in row[::-1]] for row in grid]
        loft(rings, skin_c, em=em)
    tube([mx(p) for p in (root, el, wr)], lambda t: 0.14 - 0.05 * t, bone_c, seg=10, n=20, em=em)
    for t in tp:
        mid = wr.lerp(t, 0.5) + V((0, 0.1, 0.03))
        tube([mx(wr), mx(mid), mx(t)], lambda u: 0.075 * (1 - u * 0.8), bone_c, seg=8, n=18, em=em)
    ball(mx(wr), 0.2, bone_c, em=em)
    ball(mx(el), 0.24, bone_c, em=em)
    if claw_c:
        horn([mx(wr + V((0, 0.05, 0))), mx(wr + V((0.04, 0.3, 0))), mx(wr + V((0.2, 0.42, -0.06)))], 0.07, claw_c, seg=8)
        for t in tp:
            d = (t - wr).normalized()
            horn([mx(t - d * 0.08), mx(t + d * 0.1), mx(t + d * 0.18 + V((0, -0.08, 0)))], 0.045, claw_c, seg=6)


@item("back:wings-bat")
def _():
    for s in (-1, 1):
        membrane_wing(s, "#2b2b2b", "#6d0f1b", [(2.4, 1.1, 0.95), (2.15, 0.1, 0.92), (1.45, -0.5, 0.84)], (0.85, 0.85, 0.76), (1.35, 1.35, 0.86), claw_c="#1b1b1b")


@item("back:wings-dragon")
def _():
    for s in (-1, 1):
        membrane_wing(s, "#1f7a6f", "#e9c46a", [(2.9, 1.5, 1.05), (2.75, 0.35, 1.0), (2.15, -0.55, 0.9), (1.25, -0.95, 0.8)], (0.9, 1.05, 0.78), (1.5, 1.8, 0.92), claw_c="#f1e9d2")
        for i, p in enumerate(catmull([(0.35, 0.5, 0.66), (0.9, 1.14, 0.8), (1.5, 1.88, 0.94)], 6)):
            horn([(s * p.x, p.y, p.z), (s * (p.x - 0.07), p.y + 0.17, p.z + 0.02), (s * (p.x - 0.03), p.y + 0.27, p.z + 0.04)], 0.055, "#2a9d8f", seg=6)


@item("back:predator-wings")
def _():
    for s in (-1, 1):
        membrane_wing(s, "#26262a", "#b3121f", [(2.8, 2.05, 1.05), (3.0, 0.85, 1.02), (2.35, -0.15, 0.94), (1.35, -0.75, 0.82)], (0.9, 0.95, 0.78), (1.45, 1.75, 0.92), claw_c="#ff3b3b")
        for t in ((2.8, 2.05, 1.05), (3.0, 0.85, 1.02), (2.35, -0.15, 0.94)):
            tube([(s * 1.45, 1.75, 0.865), (s * (1.45 + t[0]) / 2, (1.75 + t[1]) / 2 + 0.1, 0.9), (s * t[0], t[1], t[2] - 0.06)], 0.022, "#ff3b3b", seg=6, n=16, em=True)
        ball((s * 1.45, 1.75, 0.82), 0.14, "#ff3b3b", em=True)
    extrude([(0, 0.26), (0.18, 0), (0, -0.34), (-0.18, 0)], 0.18, "#26262a", center=(0, 0.25, 0.6), sharp=20)
    extrude([(0, 0.13), (0.09, 0), (0, -0.17), (-0.09, 0)], 0.08, "#ff3b3b", center=(0, 0.25, 0.7), em=True, sharp=20)


@item("back:ltd-firewings")
def _():
    for s in (-1, 1):
        bone = [(0.25, 0.2, 0.62), (0.8, 1.05, 0.74), (1.55, 1.5, 0.86), (2.3, 1.55, 0.98)]
        path = catmull(bone, 30)
        for layer, count, c, Lk, dz, w in ((0, 12, "#e5381b", 1.0, -0.05, 0.34), (1, 11, "#ff8c00", 0.66, 0.04, 0.3), (2, 9, "#ffd000", 0.38, 0.12, 0.26)):
            for i in range(count):
                t = i / (count - 1)
                p = path[int(t * 29)]
                ang = math.radians(lerp(-95, 12, t))
                L = lerp(1.0, 1.9, math.sin(math.pi * (0.12 + 0.72 * t))) * Lk
                d = V((math.cos(ang), math.sin(ang), 0))
                side = V((-d.y, d.x, 0))
                root = p + V((0, 0, dz + i * 0.005))
                pts = [root, root + d * L * 0.35 - side * 0.12, root + d * L * 0.7 + side * 0.06, root + d * L + side * 0.24 + V((0, 0, 0.1))]
                lock([(s * q.x, q.y, q.z) for q in pts], w, 0.09, c, push=False, n=16, point=1.5, tip=0.02, em=True, up=V((0, 0, 1)), root=0.7)
        tube([(s * p.x, p.y, p.z + 0.1) for p in path], lambda t: 0.13 * (1 - t * 0.75), "#ffec80", seg=10, n=30, em=True)


@item("back:jetpack")
def _():
    rbox((0, 0.02, 0.66), (0.7, 1.1, 0.34), "#e63946", e=0.35, ev=0.3)
    rbox((0, 0.28, 0.85), (0.36, 0.26, 0.08), "#2b2f33", e=0.3)
    ball((-0.07, 0.3, 0.9), 0.08, "#52ff88", em=True)
    ball((0.08, 0.3, 0.9), 0.08, "#ffd60a", em=True)
    for s in (-1, 1):
        x = s * 0.48
        solid([(0.02, 0.86, 2), (0.18, 0.82, 2), (0.29, 0.68, 2), (0.3, 0.6, 2), (0.3, -0.62, 2), (0.28, -0.72, 2), (0.02, -0.73, 2)], "#aab3bd", seg=32, center=(x, 0, 0.86))
        for yy, c in ((0.5, "#e63946"), (-0.5, "#495057"), (-0.34, "#495057")):
            torus((x, yy, 0.86), 0.3, 0.03, c, seg=32, tseg=8)
        cone((x, 0.82, 0.86), (x, 1.16, 0.86), 0.13, "#e63946", seg=16)
        solid([(0.02, -0.7, 2), (0.15, -0.71, 2), (0.17, -0.85, 2), (0.24, -1.04, 2), (0.19, -1.05, 2), (0.02, -0.98, 2)], "#495057", seg=28, center=(x, 0, 0.86))
        extrude([(0, 0.3), (0.05, 0.3), (0.34, -0.18), (0.34, -0.34), (0, -0.2)] if s > 0 else [(-0.34, -0.34), (-0.34, -0.18), (-0.05, 0.3), (0, 0.3), (0, -0.2)], 0.08, "#e63946", center=(s * 0.77, -0.3, 0.9))
        spin = (x, -1.02, 0.86)
        for r, L, c in ((0.18, 0.78, "#ff7b00"), (0.1, 0.5, "#ffd60a")):
            solid([(0.02, -L, 2), (r * 0.55, -L * 0.62, 2), (r, -L * 0.25, 2), (r * 0.82, -0.01, 2), (0.02, 0.0, 2)] if c == "#ff7b00" else [(0.02, -L, 2), (r * 0.6, -L * 0.6, 2), (r, -L * 0.2, 2), (0.02, 0.01, 2)], c, seg=14, center=spin, em=True, alpha=0.8 if c == "#ff7b00" else 1.0, spin=spin, ao=False)
    strap("#343a40")


@item("back:surfboard")
def _():
    a = 0.3
    f = diag((0.1, 0.15, 0.72), a)
    outline = spline2d([(0, 1.9), (0.3, 1.45), (0.5, 0.6), (0.52, -0.3), (0.4, -1.2), (0.22, -1.6), (0, -1.66), (-0.22, -1.6), (-0.4, -1.2), (-0.52, -0.3), (-0.5, 0.6), (-0.3, 1.45)], 6)
    extrude(outline, 0.16, "#00b4d8", center=f(0, 0), tilt=(0, 0, a), bevel=0.1)
    rbox(f(0, 0.05, 0.085), (0.1, 3.2, 0.03), "#ffffff", e=0.5, tilt=(0, 0, a))
    for y, c in ((-0.45, "#ffd60a"), (-0.72, "#ff6b6b")):
        extrude([(-0.5, 0.06), (0, 0.28), (0.5, 0.06), (0.49, -0.09), (0, 0.13), (-0.49, -0.09)], 0.04, c, center=f(0, y, 0.09), tilt=(0, 0, a), bevel=0.1)
    extrude([(-0.16, 0), (0.16, 0), (0.06, -0.38)], 0.05, "#0077b6", center=f(0, -1.25, 0.18), tilt=(-1.2, 0, a))
    strap("#023e8a", xs=0.55)


@item("back:quiver")
def _():
    a = -0.5
    f = diag((0.0, -0.15, 0.78), a)
    tube([f(0, -0.95), f(0, 0.7)], lambda t: 0.22 + 0.07 * t, "#6b4430", seg=18, n=8)
    for y, r in ((0.66, 0.292), (0.45, 0.278), (-0.65, 0.236)):
        torus(f(0, y), r, 0.045, "#3d2314", tilt=(0, 0, a), seg=32)
    ball(f(0, -0.95), 0.44, "#3d2314", tilt=(0, 0, a))
    badge(f(0, 0.06, 0.27), 0.1, "#e9c46a")
    for i, (dx, dz, h) in enumerate(((-0.14, 0.02, 1.2), (0.02, 0.1, 1.38), (0.15, -0.02, 1.25), (-0.03, -0.1, 1.15), (0.09, 0.08, 1.12))):
        tube([f(dx * 0.6, 0.4, dz * 0.6), f(dx * 1.25, h, dz * 1.1)], 0.02, "#d9b38c", seg=6, n=4)
        col = ["#d62828", "#f1faee", "#d62828", "#ffd60a", "#f1faee"][i]
        e = f(dx * 1.25, h, dz * 1.1)
        for k in range(3):
            yaw = TAU * k / 3 + i
            d = rot(V((math.cos(yaw), 0, math.sin(yaw))), (0, 0, a))
            up = rot(V((0, 1, 0)), (0, 0, a))
            outline = [e - up * 0.3, e - up * 0.22 + d * 0.11, e + up * 0.04 + d * 0.1, e - up * 0.02]
            nrm = up.cross(d).normalized() * 0.01
            loft([[p - nrm for p in outline], [p + nrm for p in outline]], col, sharp=20)
        ball(e + rot(V((0, 0.03, 0)), (0, 0, a)), 0.05, "#3d2314")
    strap("#5a3a29", xs=0.5)


@item("back:balloons")
def _():
    for x, y, z, c in ((-0.82, 2.55, 0.95, "#ff4d6d"), (0.1, 3.15, 1.05, "#ffd60a"), (0.92, 2.45, 0.9, "#3a86ff")):
        solid([(0.02, -0.55, 2), (0.14, -0.49, 2), (0.36, -0.32, 2), (0.47, -0.05, 2), (0.48, 0.18, 2), (0.38, 0.42, 2), (0.2, 0.53, 2), (0.02, 0.57, 2)], c, seg=32, center=(x, y, z))
        cone((x, y - 0.52, z), (x, y - 0.66, z), 0.08, c, seg=8)
        ball((x - 0.17, y + 0.22, z - 0.38), (0.13, 0.22, 0.05), "#ffffff", alpha=0.65, em=True, tilt=(0.3, 0.45, 0.4), ao=False)
        tube([(x, y - 0.6, z), (x * 0.65, y * 0.62, 0.84), (x * 0.18 + 0.03, y * 0.3, 0.82), (0, 0.15, 0.56)], 0.012, "#e8e8e8", seg=5, n=30, ao=False)
    torus((0, 0.12, 0.55), 0.09, 0.03, "#8b5a2b", tilt=(0, 0, 0))


@item("back:shield-back")
def _():
    def disc(r, z, d, color, bulge=0.08):
        extrude([(math.cos(TAU * i / 40) * r, math.sin(TAU * i / 40) * r) for i in range(40)], d, color, center=(0, -0.05, z), bevel=0.12, bulge=bulge)

    disc(0.9, 0.66, 0.14, "#3a86ff", 0.09)
    torus((0, -0.05, 0.66), 0.9, 0.09, "#c9d1d9", tilt=(math.pi / 2, 0, 0), seg=64, tseg=12)
    torus((0, -0.05, 0.8), 0.56, 0.04, "#ffd60a", tilt=(math.pi / 2, 0, 0), seg=48, tseg=8)
    extrude(star(5, 0.19, 0.45), 0.08, "#ffd60a", center=(0, -0.05, 0.87), bevel=0.25, bulge=0.06, sharp=30)
    for i in range(10):
        a = TAU * i / 10
        ball((math.cos(a) * 0.73, -0.05 + math.sin(a) * 0.73, 0.8), 0.1, "#e8eef5")


@item("back:scooter-back")
def _():
    a = -0.28
    f = diag((0.12, 0.0, 0.74), a)
    rbox(f(0, -0.32, 0.06), (0.4, 1.62, 0.13), "#17191c", e=0.25, ev=0.25, tilt=(0, 0, a))
    rbox(f(0, -0.32, 0.135), (0.26, 1.2, 0.03), "#3a3f44", e=0.3, tilt=(0, 0, a))
    for s in (-1, 1):
        rbox(f(s * 0.205, -0.32, 0.06), (0.025, 1.4, 0.055), "#00e676", e=0.5, tilt=(0, 0, a), em=True)
    for y in (-1.3, 0.62):
        torus(f(0, y, 0.12), 0.22, 0.09, "#1c1c1c", tilt=(0, 0, a + math.pi / 2), seg=28, tseg=12)
        ball(f(0, y, 0.12), (0.2, 0.26, 0.26), "#00e676", tilt=(0, 0, a))
        for s in (-1, 1):
            rbox(f(s * 0.14, y + (0.11 if y < 0 else -0.11), 0.09), (0.05, 0.34, 0.08), "#263238", e=0.35, tilt=(0, 0, a))
    tube([f(0, 0.55, 0.2), f(0, 1.55, 0.2)], 0.065, "#263238", seg=12, n=6)
    torus(f(0, 0.86, 0.2), 0.07, 0.025, "#00e676", tilt=(0, 0, a))
    tube([f(-0.46, 1.55, 0.2), f(0.46, 1.55, 0.2)], 0.045, "#263238", seg=10, n=4)
    for s in (-1, 1):
        tube([f(s * 0.3, 1.55, 0.2), f(s * 0.52, 1.55, 0.2)], 0.068, "#111111", seg=12, n=4)
    rbox(f(0, 1.58, 0.25), (0.18, 0.13, 0.09), "#111111", e=0.35, tilt=(0, 0, a))
    rbox(f(0, 1.58, 0.3), (0.11, 0.07, 0.02), "#7dffc0", e=0.35, tilt=(0, 0, a), em=True)
    strap("#212529", xs=0.55)


def lobe(s, outline, color, z, depth=0.035, **kw):
    pts = [(s * x, y) for x, y in outline]
    if s < 0:
        pts = pts[::-1]
    extrude(spline2d(pts, 7), depth, color, center=(0, 0, z), bevel=0.06, **kw)


def vein(s, pts, color, r, z, **kw):
    tube([(s * x, y, z) for x, y in pts], lambda t: r * (1 - 0.6 * t), color, seg=6, n=18, **kw)


@item("back:wings-butterfly")
def _():
    up = [(0.12, 0.15), (0.55, 1.2), (1.4, 1.95), (2.2, 1.85), (2.28, 1.2), (1.75, 0.5), (0.9, 0.12)]
    low = [(0.12, 0.0), (0.9, 0.02), (1.65, -0.35), (1.6, -1.15), (1.0, -1.45), (0.5, -1.05)]
    for s in (-1, 1):
        for outline, c, inner_c, z in ((up, "#ff70a6", "#ffb3d1", 0.72), (low, "#70d6ff", "#c4efff", 0.7)):
            lobe(s, outline, "#2b1b2e", z, 0.035)
            cx = sum(p[0] for p in outline) / len(outline)
            cy = sum(p[1] for p in outline) / len(outline)
            lobe(s, [(cx + (x - cx) * 0.86, cy + (y - cy) * 0.86) for x, y in outline], c, z, 0.055)
            lobe(s, [(cx * 0.8 + (x - cx) * 0.48, cy * 0.8 + (y - cy) * 0.48) for x, y in outline], inner_c, z, 0.07)
        for t in ((1.4, 1.75), (2.05, 1.65), (2.0, 1.0), (1.45, 0.5)):
            vein(s, [(0.15, 0.1), (t[0] * 0.55, t[1] * 0.62), t], "#2b1b2e", 0.032, 0.76)
        for t in ((1.45, -0.45), (1.3, -1.1), (0.75, -1.1)):
            vein(s, [(0.15, -0.02), (t[0] * 0.6, t[1] * 0.5), t], "#2b1b2e", 0.028, 0.74)
        for x, y, r in ((1.88, 1.62, 0.11), (2.05, 1.3, 0.08), (1.35, -0.85, 0.12), (1.0, -1.2, 0.07)):
            badge((s * x, y, 0.76), r, "#ffffff", 0.08)
    ball((0, 0.02, 0.62), (0.24, 1.2, 0.24), "#2b1b2e")
    for s in (-1, 1):
        tube([(s * 0.04, 0.55, 0.64), (s * 0.18, 0.95, 0.68), (s * 0.34, 1.1, 0.7)], 0.018, "#2b1b2e", seg=6, n=12)
        ball((s * 0.35, 1.11, 0.7), 0.09, "#2b1b2e")


@item("back:wings-fairy")
def _():
    up = [(0.12, 0.2), (0.45, 1.05), (1.15, 1.75), (1.75, 1.9), (1.8, 1.35), (1.25, 0.65), (0.6, 0.25)]
    low = [(0.12, 0.05), (0.75, -0.05), (1.3, -0.45), (1.2, -0.95), (0.7, -0.9), (0.35, -0.5)]
    for s in (-1, 1):
        for outline, c, z in ((up, "#c8f4ff", 0.74), (low, "#ffc8f0", 0.7)):
            lobe(s, outline, c, z, 0.03, alpha=0.5, em=True)
            tube([(s * x, y, z) for x, y in spline2d(outline + [], 6)] + [(s * outline[0][0], outline[0][1], z)], 0.022, "#ffffff", seg=6, n=70, em=True)
        for t in ((0.9, 1.3), (1.6, 1.75), (1.5, 1.1)):
            vein(s, [(0.14, 0.18), (t[0] * 0.55, t[1] * 0.6), t], "#ffffff", 0.018, 0.755, em=True)
        for t in ((1.05, -0.4), (0.85, -0.75)):
            vein(s, [(0.14, 0.04), (t[0] * 0.6, t[1] * 0.5), t], "#ffffff", 0.016, 0.715, em=True)
        for x, y, r in ((1.45, 1.55, 0.09), (0.95, -0.6, 0.075), (1.95, 0.9, 0.06), (1.55, -1.15, 0.05)):
            extrude(star(4, r * 0.25, r), 0.03, "#fff6c9", center=(s * x, y, 0.8), em=True)
    ball((0, 0.1, 0.57), (0.2, 0.34, 0.14), "#ffffff", em=True)


# ---------------- plecy: deskorolka, plecaki, pokrowiec, piłka, kokarda ----------------

def place(start, fn):
    """przenosi części od indeksu start (budowane w układzie lokalnym) funkcją punktu"""
    for pt in CUR[start:]:
        pt["v"] = [fn(V(p)) for p in pt["v"]]


@item("back:skateboard")
def _():
    n0 = len(CUR)
    # układ lokalny: deska wzdłuż y, +z to spód deski (na zewnątrz), grip od strony pleców
    outline = spline2d([(0, 1.3), (0.26, 1.24), (0.36, 1.0), (0.37, 0.0), (0.36, -1.0), (0.26, -1.24), (0, -1.3), (-0.26, -1.24), (-0.36, -1.0), (-0.37, 0.0), (-0.36, 1.0), (-0.26, 1.24)], 6)
    extrude(outline, 0.07, "#e9c46a", bevel=0.15)
    extrude([(x * 0.96, y * 0.97) for x, y in outline], 0.02, "#1b1b1b", center=(0, 0, -0.04), bevel=0.2)
    extrude([(x * 0.95, y * 0.96) for x, y in outline], 0.02, "#ff6b00", center=(0, 0, 0.04), bevel=0.2)
    extrude([(0.06, 0.55), (-0.16, 0.02), (-0.02, 0.02), (-0.1, -0.55), (0.18, 0.08), (0.03, 0.08)], 0.02, "#ffd60a", center=(0, 0, 0.055), bevel=0.2)
    for y in (-0.9, 0.9):
        extrude([(math.cos(TAU * i / 20) * 0.25, y + math.sin(TAU * i / 20) * 0.04) for i in range(20)], 0.012, "#ffffff", center=(0, 0, 0.052), bevel=0.3)
    for y in (-0.78, 0.78):
        rbox((0, y, 0.08), (0.3, 0.2, 0.05), "#9aa3ad", e=0.3)
        rbox((0, y, 0.14), (0.16, 0.1, 0.1), "#b0b7bf", e=0.4)
        tube([(-0.36, y, 0.19), (0.36, y, 0.19)], 0.03, "#b0b7bf", seg=10, n=4)
        for x in (-0.42, 0.42):
            solid([(0.02, -0.05, 2), (0.09, -0.05, 2), (0.11, -0.03, 2), (0.11, 0.03, 2), (0.09, 0.05, 2), (0.02, 0.05, 2)], "#f5f5f5", seg=24, center=(x, y, 0.19), tilt=(0, 0, math.pi / 2))
    # ułożenie na plecach: lekko po skosie, grip przy plecach
    a = 0.22
    place(n0, lambda p: rot(V((p.x, p.y, p.z)), (0, 0, a)) + V((0.05, -0.1, 0.6)))
    for y in (0.45, -0.55):
        rbox((0, y, 0.6), (1.06, 0.1, 0.12), "#1b1b1b", e=0.3)
    strap("#1b1b1b")


@item("back:backpack-mini")
def _():
    main, dark = "#c8b6ff", "#a996e8"
    rbox((0, -0.16, 0.76), (1.04, 1.06, 0.5), main, e=0.5, ev=0.5, seg=32, rings=22)
    rbox((0, 0.3, 0.8), (1.08, 0.36, 0.52), dark, e=0.5, ev=0.6, seg=32)
    rbox((0, -0.36, 1.03), (0.78, 0.48, 0.16), dark, e=0.45, ev=0.5, seg=32)
    tube([(-0.34, -0.16, 1.11), (0, -0.15, 1.13), (0.34, -0.16, 1.11)], 0.014, "#6f5cc4", seg=6)
    torus((0, 0.52, 0.78), 0.14, 0.035, "#6f5cc4", tilt=(math.pi / 2, 0, 0))
    # przypinki
    for (x, y), col, deco in (((-0.22, -0.36), "#ff70a6", "heart"), ((0.06, -0.42), "#ffd60a", "star"), ((0.26, -0.3), "#70d6ff", None)):
        badge((x, y, 1.12), 0.075, col, 0.03)
        if deco == "star":
            extrude(star(5, 0.025, 0.055), 0.02, "#ffffff", center=(x, y, 1.14))
        elif deco == "heart":
            extrude([(math.sin(t) ** 3 * 0.05, (13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)) / 16 * 0.05) for t in (TAU * i / 20 for i in range(20))], 0.02, "#ffffff", center=(x, y, 1.14))
    # breloczek z gwiazdką
    torus((0.5, 0.06, 0.96), 0.045, 0.012, "#d9dee4", tilt=(0, 0, math.pi / 2))
    tube([(0.5, 0.02, 0.96), (0.52, -0.12, 0.97)], 0.008, "#d9dee4", seg=5, n=4)
    extrude(star(5, 0.04, 0.09), 0.04, "#ffd60a", center=(0.52, -0.2, 0.97), tilt=(0, math.pi / 2, 0))
    strap("#9d8bd9", xs=0.5)


@item("back:backpack-studs")
def _():
    rbox((0, -0.12, 0.84), (1.3, 1.46, 0.6), "#1b1b1b", e=0.45, ev=0.45, seg=32, rings=22)
    rbox((0, 0.4, 0.88), (1.34, 0.52, 0.64), "#232323", e=0.45, ev=0.55, seg=32)
    rbox((0, -0.46, 1.15), (0.96, 0.6, 0.2), "#2b2b2b", e=0.4, ev=0.45, seg=32)
    tube([(-0.42, -0.24, 1.25), (0, -0.23, 1.28), (0.42, -0.24, 1.25)], 0.016, "#c0c6cc", seg=6)
    # ćwieki na klapie i kieszeni
    for i in range(9):
        x = -0.56 + i * 0.14
        cone((x, 0.2, 1.19), (x, 0.2, 1.29), 0.035, "#d9dee4", seg=8, ao=False)
    for i in range(6):
        x = -0.38 + i * 0.152
        cone((x, -0.72, 1.25), (x, -0.72, 1.33), 0.03, "#d9dee4", seg=8, ao=False)
    # naszywki
    rbox((-0.24, -0.46, 1.26), (0.26, 0.2, 0.03), "#c1121f", e=0.3)
    extrude(star(5, 0.035, 0.08), 0.02, "#1b1b1b", center=(-0.24, -0.46, 1.28))
    rbox((0.24, -0.47, 1.26), (0.24, 0.16, 0.03), "#7b2cbf", e=0.3, tilt=(0, 0, 0.2))
    for s in (-1, 1):
        rbox((s * 0.72, -0.42, 0.82), (0.2, 0.62, 0.4), "#2b2b2b", e=0.6, ev=0.5)
    torus((0, 0.68, 0.84), 0.2, 0.045, "#111111", tilt=(math.pi / 2, 0, 0))
    strap("#111111")


@item("back:guitar-case")
def _():
    a = 0.55
    f = diag((0.1, -0.3, 0.74), a)
    body = spline2d([(0, -0.8), (0.55, -0.66), (0.62, -0.26), (0.38, 0.04), (0.48, 0.36), (0.33, 0.6), (0, 0.54), (-0.33, 0.6), (-0.48, 0.36), (-0.38, 0.04), (-0.62, -0.26), (-0.55, -0.66)], 5)
    extrude(body, 0.34, "#1b1b1b", center=f(0, 0), tilt=(0, 0, a), bevel=0.4, bulge=0.03)
    rbox(f(0, 1.15, 0.0), (0.34, 1.3, 0.24), "#1b1b1b", e=0.35, tilt=(0, 0, a))
    rbox(f(0, 1.9, 0.0), (0.42, 0.36, 0.24), "#1b1b1b", e=0.4, tilt=(0, 0, a))
    tube([f(0.3, 0.52, 0.0), f(0.18, 0.5, 0.0), f(0.18, 1.8, 0.0), f(0.0, 2.1, 0.0)], 0.014, "#c0c6cc", seg=5, n=30, ao=False)
    tube([f(-0.32, 0.1, 0.19), f(-0.26, 0.24, 0.24), f(-0.12, 0.26, 0.24), f(-0.08, 0.12, 0.19)], 0.03, "#2b2b2b", seg=8, n=16)
    # naklejki na pokrowcu
    badge(f(0.22, -0.32, 0.18), 0.12, "#ff4fa3", 0.02)
    extrude(star(5, 0.05, 0.12), 0.02, "#ffd60a", center=f(-0.24, -0.4, 0.18), tilt=(0, 0, a))
    rbox(f(0.02, 0.08, 0.175), (0.26, 0.12, 0.015), "#3a86ff", e=0.3, tilt=(0, 0, a + 0.3))
    badge(f(0, 1.3, 0.125), 0.07, "#52b788", 0.02)
    strap("#111111", xs=0.55)


@item("back:ballnet")
def _():
    c = V((0, -0.5, 1.0))
    R = 0.44
    ball(c, R * 2, "#ff7b00", seg=32, rings=20)
    for tilt in ((0, 0, 0), (math.pi / 2, 0, 0), (0, 0, math.pi / 2)):
        torus(c, R + 0.002, 0.012, "#3a1d0b", tilt=tilt, seg=48, tseg=6, ao=False)
    # siatka: południki i dwa równoleżniki
    for k in range(8):
        a = TAU * k / 8
        pts = [c + V((math.cos(a) * math.sin(t) * (R + 0.03), math.cos(t) * (R + 0.03), math.sin(a) * math.sin(t) * (R + 0.03))) for t in (0.15 + i * 0.4 for i in range(8))]
        tube(pts, 0.011, "#f5f5f5", seg=5, n=24, ao=False)
    for yy in (-0.1, 0.25):
        rr = math.sqrt(max(0.01, (R + 0.03) ** 2 - (yy * R) ** 2))
        torus(c + V((0, yy * R, 0)), rr, 0.011, "#f5f5f5", seg=40, tseg=5, ao=False)
    torus(c + V((0, R + 0.02, 0)), 0.08, 0.02, "#e63946", seg=20, tseg=6)
    for s in (-1, 1):
        tube([c + V((s * 0.04, R + 0.04, 0)), V((s * 0.32, 0.5, 0.62)), V((s * 0.5, 1.03, 0.3)), V((s * 0.5, 1.03, -0.36)), V((s * 0.46, 0.5, -0.56)), V((s * 0.42, 0.2, -0.56))], 0.02, "#e63946", seg=6, n=40)


@item("back:bigbow")
def _():
    main, dark = "#ff8fc7", "#e75a9f"
    c = V((0, 0.2, 0.62))
    for s in (-1, 1):
        pts = [(0.0, 0.1), (0.3, 0.3), (0.72, 0.44), (0.86, 0.22), (0.82, 0.0), (0.86, -0.24), (0.7, -0.42), (0.3, -0.26), (0.0, -0.1)]
        pts = [(s * x, y) for x, y in pts]
        if s < 0:
            pts = pts[::-1]
        extrude(spline2d(pts, 4), 0.2, main, center=c, bevel=0.35, bulge=0.06)
        extrude(spline2d([(s * x * 0.6, y * 0.55) for x, y in (pts if s > 0 else pts[::-1])], 4), 0.06, dark, center=c + V((s * 0.18, 0, 0.11)), bevel=0.3)
        flat_strip([c + V((s * 0.06, -0.1, 0.08)), c + V((s * 0.24, -0.6, 0.1)), c + V((s * 0.4, -1.2, 0.08))], lambda t: 0.26 + 0.06 * t, 0.05, main, n=20, side=(1, 0, 0))
    rbox(c + V((0, 0, 0.06)), (0.3, 0.32, 0.26), dark, e=0.55)


# ---------------- szyja (środek tułowia; wierzch tułowia y = 1, przód z = -0.5) ----------------

def flat_strip(pts, w, th, color, n=24, side=None, point=False, **kw):
    """taśma: szerokość w w poprzek (side), grubość th"""
    path = catmull(pts, n)
    rings = []
    for i, p in enumerate(path):
        t = (path[min(i + 1, n - 1)] - path[max(i - 1, 0)]).normalized()
        sd = V(side) if side is not None else t.cross(V((0, 0, -1)))
        sd = (sd - t * sd.dot(t)).normalized()
        nr = t.cross(sd).normalized()
        ww = w(i / (n - 1)) if callable(w) else w
        rings.append([p + sd * (spow(math.cos(a), 0.5) * ww / 2) + nr * (spow(math.sin(a), 0.7) * th / 2) for a in (TAU * j / 12 for j in range(12))])
    loft(rings, color, **kw)


def collar_loop(front_y, side_x=0.6, back_y=1.04, zf=-0.56, zb=0.56, n=48):
    """pętla wokół szyi leżąca na ramionach i piersi"""
    pts = []
    for i in range(n + 1):
        a = TAU * i / n  # 0 = przód
        c, s = math.cos(a), math.sin(a)
        x = side_x * s
        z = zf * c if c > 0 else -zb * c
        k = max(0.0, c) ** 3
        y = lerp(1.045, front_y, k) if c > 0 else back_y
        if y < 1.04:
            z = min(z, zf)
        elif abs(z) < 0.5:
            y = 1.045
        pts.append(V((x, y, z)))
    return pts


@item("neck:bowtie")
def _():
    for s in (-1, 1):
        pts = [(0.0, 0.07), (0.16, 0.14), (0.36, 0.21), (0.42, 0.12), (0.4, 0.0), (0.42, -0.12), (0.36, -0.21), (0.16, -0.14), (0.0, -0.07)]
        pts = [(s * x, y) for x, y in pts]
        if s < 0:
            pts = pts[::-1]
        extrude(spline2d(pts, 4), 0.12, "#d62828", center=(0, 0.8, -0.58), bevel=0.3, bulge=0.04)
        tube([(s * 0.08, 0.81, -0.66), (s * 0.28, 0.86, -0.665)], 0.016, "#9d0208", seg=5, n=6)
    rbox((0, 0.8, -0.6), (0.18, 0.2, 0.17), "#9d0208", e=0.6)
    flat_strip(collar_loop(0.93, 0.52, zf=-0.52, zb=0.52), 0.09, 0.04, "#7a0010", n=80, side=(0, 1, 0))


@item("neck:tie")
def _():
    extrude(spline2d([(-0.16, 0.09), (0.16, 0.09), (0.1, -0.12), (-0.1, -0.12)], 3), 0.13, "#1d3557", center=(0, 0.83, -0.575), bevel=0.3)
    extrude([(-0.09, 0.4), (0.09, 0.4), (0.22, -0.4), (0, -0.62), (-0.22, -0.4)], 0.075, "#1d3557", center=(0, 0.32, -0.545), bevel=0.2, bulge=0.012)
    for y in (0.44, 0.2, -0.04):
        extrude([(-0.13, -0.07), (0.13, 0.07), (0.13, 0.0), (-0.13, -0.14)], 0.02, "#e63946", center=(0, y, -0.59), bevel=0.1)
    rbox((0, 0.02, -0.6), (0.34, 0.045, 0.03), "#ffd60a", e=0.4)
    for s in (-1, 1):
        extrude([(0, 0.05), (s * 0.34, 0.05), (s * 0.18, -0.16)] if s > 0 else [(s * 0.34, 0.05), (0, 0.05), (s * 0.18, -0.16)], 0.06, "#f8f9fa", center=(s * 0.06, 0.95, -0.55), bevel=0.2)


def scarf(color, dark, side):
    pts = collar_loop(0.86, 0.66, 1.1, -0.6, 0.56)
    tube(pts, 0.16, color, seg=14, n=80)
    tube([p + V((0, 0.14, 0)) * 1.0 if p.z < 0 else p + V((0, 0.1, 0)) for p in collar_loop(0.9, 0.6, 1.07, -0.55, 0.53)], 0.13, color, seg=12, n=80)
    s = side
    for k, (dx, z, L, w) in enumerate(((0.0, -0.74, -0.18, 0.34), (0.2, -0.64, 0.12, 0.3))):
        p = [V((s * (0.3 + dx * 0.2), 0.86, -0.68)), V((s * (0.34 + dx), 0.55, z)), V((s * (0.36 + dx), 0.2, z + 0.06)), V((s * (0.4 + dx), L, z + 0.07))]
        flat_strip(p, w, 0.1, color, n=22, side=(1, 0, 0))
        path = catmull(p, 22)
        for i in (16, 19):
            q = path[i]
            rbox((q.x, q.y, q.z), (w + 0.015, 0.06, 0.115), dark, e=0.25)
        e = path[-1]
        for j in range(6):
            fx = e.x - w / 2 + 0.03 + j * (w - 0.06) / 5
            tube([(fx, e.y + 0.02, e.z), (fx + (j - 2.5) * 0.008, e.y - 0.15, e.z)], 0.018, dark, seg=5, n=4)
    ball((s * 0.3, 0.86, -0.7), (0.36, 0.3, 0.24), color, e=0.85)


@item("neck:scarf")
def _():
    scarf("#e76f51", "#c8553a", 1)


@item("neck:scarf-blue")
def _():
    scarf("#3a86ff", "#1f66d6", -1)


def chain(pts, link, color, **kw):
    path = catmull(pts, 400)
    acc = 0
    count = 0
    last = path[0]
    for i, p in enumerate(path):
        acc += (p - last).length
        last = p
        if acc >= link * 1.25:
            acc = 0
            t = (path[min(i + 1, 399)] - path[max(i - 1, 0)]).normalized()
            n1 = t.cross(V((0, 0, 1)) if abs(t.z) < 0.8 else V((0, 1, 0))).normalized()
            n2 = t.cross(n1).normalized()
            n = n1 if count % 2 else n2
            ring = []
            for k in range(14):
                a = TAU * k / 14
                c = p + t * math.cos(a) * link + n * math.sin(a) * link * 0.66
                radial = (t * math.cos(a) + n * math.sin(a)).normalized()
                binr = t.cross(n).normalized()
                ring.append([c + (radial * math.cos(b) + binr * math.sin(b)) * link * 0.3 for b in (TAU * j / 6 for j in range(6))])
            loft(ring, color, closed=True, ao=False, **kw)
            count += 1


@item("neck:necklace")
def _():
    pts = collar_loop(0.34, 0.56, 1.05, -0.57, 0.54)
    chain(pts, 0.07, "#ffc300")
    torus((0, 0.26, -0.58), 0.06, 0.022, "#ffc300", tilt=(math.pi / 2, 0, 0))
    extrude([(math.cos(TAU * i / 24) * 0.2, math.sin(TAU * i / 24) * 0.2) for i in range(24)], 0.09, "#ffc300", center=(0, 0.04, -0.57), bevel=0.2, bulge=0.02)
    torus((0, 0.04, -0.61), 0.165, 0.022, "#ffe066", tilt=(math.pi / 2, 0, 0))
    extrude(star(5, 0.055, 0.125), 0.05, "#fff1b8", center=(0, 0.04, -0.63), sharp=30)


@item("neck:medal")
def _():
    for s, c in ((-1, "#1d4ed8"), (1, "#d62828")):
        flat_strip([(s * 0.42, 1.04, -0.2), (s * 0.4, 1.0, -0.52), (s * 0.24, 0.62, -0.545), (s * 0.04, 0.2, -0.55)], 0.17, 0.04, c, side=(1, 0, 0))
        flat_strip([(s * 0.42, 1.04, -0.2), (s * 0.4, 1.045, 0.3), (s * 0.28, 1.04, 0.52)], 0.17, 0.04, c, side=(1, 0, 0))
    torus((0, 0.18, -0.56), 0.08, 0.028, "#c9a227", tilt=(math.pi / 2, 0, 0))
    extrude([(math.cos(TAU * i / 32) * 0.31, math.sin(TAU * i / 32) * 0.31) for i in range(32)], 0.1, "#ffc300", center=(0, -0.17, -0.575), bevel=0.16, bulge=0.015)
    torus((0, -0.17, -0.625), 0.25, 0.028, "#ffe066", tilt=(math.pi / 2, 0, 0), seg=40)
    extrude(star(5, 0.085, 0.19), 0.06, "#fff1b8", center=(0, -0.17, -0.64), bevel=0.4, bulge=0.02, sharp=30)


@item("neck:bandana")
def _():
    # trójkątna chusta z fałdami
    rows, cols = 16, 21
    rings = []
    for i in range(rows):
        t = i / (rows - 1)
        w = 0.62 * (1 - t) ** 0.85 + 0.02
        top, bot = [], []
        for j in range(cols):
            u = -1 + 2 * j / (cols - 1)
            y = 0.98 - 0.76 * t - 0.08 * (1 - u * u) * (1 - t)
            z = -0.57 - 0.07 * math.sin(math.pi * min(1, t * 1.8)) * (1 - u * u) - 0.022 * math.sin(u * 3 * math.pi + t * 2) * (1 - t)
            top.append(V((u * w, y, z - 0.022)))
            bot.append(V((u * w, y, z + 0.022)))
        rings.append(top + bot[::-1])
    loft(rings, "#c1121f")
    flat_strip(collar_loop(0.95, 0.58, 1.05, -0.54, 0.54), 0.14, 0.09, "#a30f1a", n=80, side=(0, 1, 0))
    rng = random.Random(2)
    for x, y in ((-0.28, 0.82), (0.0, 0.8), (0.28, 0.82), (-0.14, 0.64), (0.14, 0.64), (0, 0.46)):
        z = -0.64 if abs(x) < 0.2 else -0.61
        ball((x, y, z), (0.075, 0.075, 0.025), "#ffffff")
    ball((0, 1.03, 0.58), (0.24, 0.18, 0.16), "#9d0208")
    for s in (-1, 1):
        flat_strip([(s * 0.05, 1.02, 0.6), (s * 0.18, 0.86, 0.62), (s * 0.28, 0.66, 0.6)], lambda t: 0.16 * (1 - t) + 0.03, 0.05, "#c1121f", side=(1, 0, 0))


def beads(pts, r, colors, gap=1.9, **kw):
    path = catmull(pts, 600)
    acc, last, i = 99, path[0], 0
    for p in path:
        acc += (p - last).length
        last = p
        if acc >= r * gap:
            acc = 0
            ball(p, r * 2, colors[i % len(colors)], seg=12, rings=8, **kw)
            i += 1


@item("neck:pearls")
def _():
    beads(collar_loop(0.5, 0.55, 1.07, -0.57, 0.55, 96), 0.072, ["#f8f4ec"])
    ball((0, 0.37, -0.58), (0.15, 0.2, 0.15), "#fffdf8")
    ball((0, 0.5, -0.6), 0.07, "#c9a227")


@item("neck:lei")
def _():
    pts = collar_loop(0.3, 0.7, 1.1, -0.62, 0.6, 96)
    tube(pts, 0.05, "#40916c", seg=8, n=96)
    path = catmull(pts, 300)
    cols = ["#ff6b9d", "#ffd60a", "#ffffff", "#ff9f1c"]
    total = sum((path[i + 1] - path[i]).length for i in range(299))
    count = int(total / 0.23)
    acc, k, last = 0.0, 0, path[0]
    for i, p in enumerate(path):
        acc += (p - last).length
        last = p
        if acc >= total / count and k < count:
            acc = 0
            out = V((p.x * 0.6, 0.55 if p.y > 1.0 else 0.15, p.z))
            if p.y < 1.0:
                out = V((p.x * 0.4, 0.25, -1))
            out.normalize()
            pitch = math.acos(clamp(out.y, -1, 1))
            yaw = math.atan2(out.x, out.z)
            for j in range(5):
                b = TAU * j / 5 + k
                off = rot(V((math.cos(b) * 0.09, 0.02, math.sin(b) * 0.09)), (pitch, yaw, 0))
                ball(p + off + out * 0.03, (0.14, 0.055, 0.14), cols[k % 4], tilt=(pitch, yaw, 0), seg=10, rings=6)
            ball(p + out * 0.09, 0.08, "#ffb703" if k % 4 != 1 else "#e85d04", seg=8, rings=6)
            ball(p + V((0.08, -0.06, 0)), (0.2, 0.1, 0.07), "#52b788", seg=8, rings=6, tilt=(0, 0, k))
            k += 1


@item("neck:bellcollar")
def _():
    flat_strip(collar_loop(0.86, 0.6, 1.05, -0.56, 0.55), 0.17, 0.08, "#e63946", n=80, side=(0, 1, 0))
    path = collar_loop(0.86, 0.6, 1.05, -0.605, 0.6)
    for i in (3, 5, 43, 45):
        p = path[i]
        ball((p.x * 1.02, p.y, p.z), 0.07, "#ffd60a")
    torus((0, 0.76, -0.62), 0.07, 0.022, "#c9a227", tilt=(math.pi / 2, 0, 0))
    c = V((0, 0.55, -0.65))
    ball(c, 0.36, "#ffc300", seg=28, rings=20)
    torus(c, 0.18, 0.025, "#c9a227", seg=36)
    rbox(c + V((0, -0.1, -0.15)), (0.22, 0.04, 0.05), "#5a4200", e=0.4)
    ball(c + V((0, -0.065, -0.165)), 0.08, "#5a4200")


@item("neck:stethoscope")
def _():
    tube(collar_loop(0.9, 0.55, 1.07, -0.55, 0.55), 0.045, "#3a3a3a", seg=10, n=96)
    tube([(0.42, 1.02, -0.44), (0.42, 0.7, -0.57), (0.34, 0.35, -0.58), (0.14, 0.14, -0.58), (-0.1, 0.2, -0.58), (-0.28, 0.06, -0.58), (-0.3, -0.18, -0.58)], 0.048, "#3a3a3a", seg=10, n=50)
    for s in (-1, 1):
        tube([(-0.43, 1.02, -0.43), (-0.4 + s * 0.14, 0.72, -0.57), (-0.4 + s * 0.16, 0.5, -0.59), (-0.4 + s * 0.09, 0.4, -0.59)], 0.028, "#b0bec5", seg=8, n=24)
        ball((-0.4 + s * 0.085, 0.38, -0.59), 0.1, "#212121")
    ball((-0.3, -0.34, -0.575), (0.4, 0.4, 0.14), "#b0bec5", ev=0.5, seg=28)
    torus((-0.3, -0.34, -0.63), 0.155, 0.03, "#78909c", tilt=(math.pi / 2, 0, 0))
    ball((-0.3, -0.34, -0.65), (0.24, 0.24, 0.05), "#eceff1", ev=0.5)


@item("neck:headphones-neck")
def _():
    pts = [V((s, y, z)) for s, y, z in ((-0.5, 0.96, -0.58), (-0.72, 1.07, -0.26), (-0.76, 1.09, 0.2), (-0.5, 1.1, 0.6), (0, 1.1, 0.7), (0.5, 1.1, 0.6), (0.76, 1.09, 0.2), (0.72, 1.07, -0.26), (0.5, 0.96, -0.58))]
    tube(pts, 0.085, "#232323", seg=12, n=60)
    for s in (-1, 1):
        c = V((s * 0.5, 0.74, -0.63))
        ball(c, (0.5, 0.56, 0.26), "#1f1f1f", e=0.9, ev=0.7, seg=28, rings=18, tilt=(0, 0, s * 0.3))
        ball(c + V((0, 0, -0.14)), (0.34, 0.38, 0.09), "#d62828", ev=0.5, tilt=(0, 0, s * 0.3))
        ball(c + V((0, 0, -0.18)), (0.14, 0.16, 0.05), "#c9d1d9", ev=0.5, tilt=(0, 0, s * 0.3))


# ---------------- szyja: łańcuchy, chokery, gwizdek, szalik w paski ----------------

@item("neck:chain-silver")
def _():
    chain(collar_loop(0.42, 0.56, 1.05, -0.58, 0.55), 0.1, "#d9dee4")


def choker_band(color):
    revolve([(0.615, 1.03, 10), (0.638, 1.04, 10), (0.642, 1.09, 10), (0.638, 1.14, 10), (0.615, 1.15, 10), (0.6, 1.09, 10)], color, seg=96)


@item("neck:choker")
def _():
    choker_band("#1b1b1b")
    torus((0, 1.02, -0.66), 0.045, 0.013, "#d9dee4", tilt=(math.pi / 2, 0, 0), seg=20, tseg=6)
    pts = [(math.sin(t) ** 3 * 0.07, (13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)) / 16 * 0.07) for t in (TAU * i / 24 for i in range(24))]
    extrude(pts, 0.03, "#d9dee4", center=(0, 0.92, -0.66), bevel=0.3)


@item("neck:choker-studs")
def _():
    choker_band("#1b1b1b")
    for i in range(18):
        a = TAU * i / 18
        x, z = squircle(a, 0.64, 10)
        n = V((x, 0, z)).normalized()
        b = V((x, 1.09, z))
        cone(b, b + n * 0.08, 0.03, "#d9dee4", seg=8, ao=False)


@item("neck:star-necklace")
def _():
    chain(collar_loop(0.42, 0.55, 1.05, -0.57, 0.54), 0.035, "#d9dee4")
    torus((0, 0.36, -0.58), 0.035, 0.012, "#d9dee4", tilt=(math.pi / 2, 0, 0), seg=20, tseg=6)
    extrude(star(5, 0.05, 0.12), 0.04, "#d9dee4", center=(0, 0.24, -0.6), bevel=0.35, bulge=0.01, sharp=30)


@item("neck:lock-chain")
def _():
    chain(collar_loop(0.4, 0.56, 1.05, -0.57, 0.54), 0.05, "#c0c6cc")
    torus((0, 0.28, -0.6), 0.07, 0.022, "#c0c6cc", tilt=(math.pi / 2, 0, 0), seg=24, tseg=8)
    rbox((0, 0.14, -0.6), (0.22, 0.2, 0.08), "#9aa3ad", e=0.35)
    ball((0, 0.16, -0.643), 0.035, "#3a3a3a")
    rbox((0, 0.12, -0.643), (0.016, 0.05, 0.01), "#3a3a3a", e=0.4)


@item("neck:whistle")
def _():
    flat_strip(collar_loop(0.32, 0.55, 1.06, -0.56, 0.54), 0.07, 0.025, "#1d4ed8", n=90, side=(0, 1, 0))
    torus((0, 0.27, -0.58), 0.04, 0.012, "#d9dee4", tilt=(math.pi / 2, 0, 0), seg=20, tseg=6)
    solid([(0.02, -0.1, 2), (0.07, -0.1, 2), (0.08, -0.06, 2), (0.08, 0.06, 2), (0.07, 0.1, 2), (0.02, 0.1, 2)], "#d9dee4", seg=24, center=(0.0, 0.14, -0.6), tilt=(0, 0, math.pi / 2))
    rbox((0.12, 0.17, -0.6), (0.16, 0.06, 0.07), "#c0c6cc", e=0.4)


@item("neck:scarf-stripe")
def _():
    # szalik jak "scarf", ale z pasków: kolejne kawałki rurki na przemian czarne i różowe
    cols = ("#1b1b1b", "#ff4fa3")

    def striped_tube(pts, r, seg, count):
        path = catmull(pts, count * 6 + 1)
        for k in range(count):
            tube(path[k * 6 : k * 6 + 7], r, cols[k % 2], seg=seg, n=8)

    striped_tube(collar_loop(0.86, 0.66, 1.1, -0.6, 0.56), 0.16, 14, 18)
    striped_tube([p + V((0, 0.14, 0)) if p.z < 0 else p + V((0, 0.1, 0)) for p in collar_loop(0.9, 0.6, 1.07, -0.55, 0.53)], 0.13, 12, 18)
    s = 1
    for dx, z, L, w in ((0.0, -0.74, -0.18, 0.34), (0.2, -0.64, 0.12, 0.3)):
        p = [V((s * (0.3 + dx * 0.2), 0.86, -0.68)), V((s * (0.34 + dx), 0.55, z)), V((s * (0.36 + dx), 0.2, z + 0.06)), V((s * (0.4 + dx), L, z + 0.07))]
        path = catmull(p, 25)
        for k in range(4):
            flat_strip(path[k * 6 : k * 6 + 7], w, 0.1, cols[k % 2], n=8, side=(1, 0, 0))
        e = path[-1]
        for j in range(6):
            fx = e.x - w / 2 + 0.03 + j * (w - 0.06) / 5
            tube([(fx, e.y + 0.02, e.z), (fx + (j - 2.5) * 0.008, e.y - 0.15, e.z)], 0.018, cols[1], seg=5, n=4)
    ball((s * 0.3, 0.86, -0.7), (0.36, 0.3, 0.24), cols[0], e=0.85)


# ---------------- dodatki przy twarzy (środek głowy; przód twarzy z = -0.6, oczy ok. y = 0.12, x = +-0.2) ----------------

def temples(color, y=0.13, r=0.018, x0=0.33):
    for s in (-1, 1):
        tube([(s * x0, y, -0.665), (s * 0.63, y + 0.01, -0.56), (s * 0.635, y + 0.01, 0.0), (s * 0.625, y - 0.07, 0.12)], r, color, seg=6, n=20)


def heart_pts(k, n=24):
    return [(math.sin(t) ** 3 * k, (13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)) / 16 * k) for t in (TAU * i / n for i in range(n))]


@item("acc:glasses-round")
def _():
    for s in (-1, 1):
        torus((s * 0.2, 0.12, -0.665), 0.135, 0.02, "#c9a227", tilt=(math.pi / 2, 0, 0), seg=36, tseg=8)
        ball((s * 0.2, 0.12, -0.665), (0.26, 0.26, 0.012), "#d6ecff", alpha=0.35, ao=False)
    tube([(-0.07, 0.15, -0.67), (0, 0.18, -0.675), (0.07, 0.15, -0.67)], 0.015, "#c9a227", seg=6, n=10)
    temples("#c9a227", r=0.016)


@item("acc:glasses-thick")
def _():
    for s in (-1, 1):
        torus((s * 0.2, 0.12, -0.67), 0.125, 0.034, "#1b1b1b", sx=1.25, sz=0.82, tilt=(math.pi / 2, 0, 0), seg=36, tseg=8)
        ball((s * 0.2, 0.12, -0.67), (0.3, 0.2, 0.012), "#d6ecff", alpha=0.3, ao=False)
    rbox((0, 0.15, -0.675), (0.12, 0.05, 0.04), "#1b1b1b", e=0.4)
    temples("#1b1b1b", r=0.024, x0=0.36)


@item("acc:sunglasses")
def _():
    lens = spline2d([(-0.15, 0.08), (0.15, 0.09), (0.16, -0.01), (0.1, -0.09), (-0.08, -0.09), (-0.15, -0.02)], 5)
    for s in (-1, 1):
        pts = [(s * x, y) for x, y in lens]
        if s < 0:
            pts = pts[::-1]
        extrude([(x * 1.18, y * 1.25) for x, y in pts], 0.05, "#1b1b1b", center=(s * 0.21, 0.12, -0.665), bevel=0.3)
        extrude(pts, 0.03, "#20242c", center=(s * 0.21, 0.12, -0.69), bevel=0.3)
        ball((s * 0.21 - 0.05, 0.16, -0.707), (0.1, 0.025, 0.01), "#ffffff", alpha=0.55, em=True, tilt=(0, 0, 0.5), ao=False)
    rbox((0, 0.18, -0.675), (0.14, 0.04, 0.04), "#1b1b1b", e=0.4)
    temples("#1b1b1b", y=0.16, r=0.022, x0=0.38)


@item("acc:shades-heart")
def _():
    for s in (-1, 1):
        extrude(heart_pts(0.15), 0.05, "#ff4d8d", center=(s * 0.21, 0.13, -0.665), bevel=0.3)
        extrude(heart_pts(0.115), 0.03, "#ff8fab", center=(s * 0.21, 0.135, -0.69), bevel=0.3, alpha=0.75)
    rbox((0, 0.17, -0.675), (0.12, 0.035, 0.035), "#ff4d8d", e=0.4)
    temples("#ff4d8d", y=0.15, r=0.02, x0=0.36)


@item("acc:shades-pixel")
def _():
    q = 0.068
    rows = ["111111111111", "011110011110", "011110011110", "001100001100"]
    for j, row in enumerate(rows):
        for i, ch in enumerate(row):
            if ch == "1":
                x = (i - 5.5) * q
                y = 0.2 - j * q
                white = j == 1 and i in (1, 7)
                rbox((x, y, -0.67), (q * 1.02, q * 1.02, 0.05), "#ffffff" if white else "#111111", e=0.12, ev=0.12, seg=8, rings=6, sharp=20)
    temples("#111111", y=0.2, r=0.022, x0=0.4)


@item("acc:glasses-sport")
def _():
    def around(az, r):
        # punkt na zaokrąglonym kwadracie wokół głowy (głowa to sześcian): az 0 = przód
        x, z = squircle(math.radians(az) - math.pi / 2, r, 7)
        return x, z

    rings = []
    for k in range(29):
        az = -70 + k * 140 / 28
        ring = []
        for (rr, yy) in ((0.69, 0.22), (0.69, 0.03), (0.66, 0.03), (0.66, 0.22)):
            dip = 0.04 * math.cos(math.radians(az) * 2.4) if yy < 0.1 else 0.0
            x, z = around(az, rr)
            ring.append(V((x, yy - dip, z)))
        rings.append(ring)
    loft(rings, "#ff7b00", sharp=60)
    tube([V((around(a, 0.7)[0], 0.235, around(a, 0.7)[1])) for a in range(-72, 73, 8)], 0.022, "#1b1b1b", seg=6, n=40)
    ball((-0.22, 0.16, -0.71), (0.16, 0.03, 0.01), "#ffffff", alpha=0.55, em=True, tilt=(0, 0.3, 0.4), ao=False)
    temples("#1b1b1b", y=0.18, r=0.02, x0=0.6)


def ear_stud(s, color, r=0.05, y=-0.06):
    ball((s * 0.612, y, 0.06), (0.04, r, r), color, seg=12, rings=8)


@item("acc:hoops")
def _():
    for s in (-1, 1):
        ear_stud(s, "#ffc300", 0.035, -0.08)
        torus((s * 0.635, -0.2, 0.06), 0.12, 0.018, "#ffc300", tilt=(0, 0, math.pi / 2), seg=32, tseg=8)


@item("acc:studs")
def _():
    for s in (-1, 1):
        ear_stud(s, "#d9dee4", 0.1)
        ear_stud(s, "#d9dee4", 0.065, 0.07)
        ball((s * 0.627, -0.05, 0.05), (0.02, 0.035, 0.035), "#ffffff", em=True, ao=False)


@item("acc:earrings-star")
def _():
    for s in (-1, 1):
        ear_stud(s, "#ffd60a", 0.035)
        tube([(s * 0.625, -0.08, 0.06), (s * 0.63, -0.2, 0.06)], 0.008, "#ffd60a", seg=5, n=4)
        extrude(star(5, 0.04, 0.09), 0.03, "#ffd60a", center=(s * 0.635, -0.27, 0.06), tilt=(0, math.pi / 2, 0), sharp=30)


@item("acc:earrings-chain")
def _():
    for s in (-1, 1):
        ear_stud(s, "#c0c6cc", 0.045)
        torus((s * 0.62, 0.1, 0.12), 0.05, 0.012, "#c0c6cc", tilt=(0, 0, math.pi / 2), seg=20, tseg=6)
        chain([(s * 0.628, -0.08, 0.06), (s * 0.632, -0.18, 0.07), (s * 0.632, -0.28, 0.06)], 0.022, "#c0c6cc")
        cone((s * 0.632, -0.3, 0.06), (s * 0.632, -0.4, 0.06), 0.03, "#c0c6cc", seg=8, ao=False)


@item("acc:earbuds")
def _():
    for s in (-1, 1):
        ball((s * 0.64, -0.02, 0.03), (0.12, 0.13, 0.12), "#f5f5f5", seg=16, rings=10)
        tube([(s * 0.66, -0.06, 0.0), (s * 0.67, -0.16, -0.01), (s * 0.67, -0.26, -0.02)], 0.026, "#f5f5f5", seg=8, n=8)
        ball((s * 0.67, -0.27, -0.02), 0.06, "#d9dee4", seg=10, rings=6)


@item("acc:bandaid")
def _():
    t = (0, 0, 0.22)
    rbox((0, -0.02, -0.612), (0.36, 0.1, 0.02), "#f2c79b", e=0.35, tilt=t)
    rbox((0, -0.02, -0.622), (0.12, 0.085, 0.012), "#e3ad7f", e=0.35, tilt=t)
    for dx in (-0.12, -0.08, 0.08, 0.12):
        for dy in (-0.02, 0.02):
            ball(rot(V((dx, dy, 0)), t) + V((0, -0.02, -0.623)), (0.012, 0.012, 0.006), "#d99a6c", ao=False)
