"""The logo at 1024: a block of graphite with two glowing cracks around its edge."""
import numpy as np

from material import (BRUSH, CLOUD, LIGHT, X, Y, Canvas, cover, crack, filaments, graphite, heat_spots, lerp, line, polygon,
                      rgb, sat, slope, smooth)

CX, HALF, RISE, DEEP = 512, 486, 292, 416
TOP = 12 + RISE
CRACKS = [(TOP + 132, 112, 21), (TOP + 282, 100, 34)]


def rounded(corners, radius, steps=10):
    out = []
    for i in range(len(corners)):
        before, corner, after = (np.array(corners[(i + k) % len(corners)], float) for k in (-1, 0, 1))
        a = corner + (before - corner) / np.linalg.norm(before - corner) * radius
        b = corner + (after - corner) / np.linalg.norm(after - corner) * radius
        out += [tuple((1 - t) ** 2 * a + 2 * t * (1 - t) * corner + t * t * b) for t in np.linspace(0, 1, steps)]
    return out


def sides(canvas, body):
    turn = smooth(-26, 26, X - CX)
    v = sat((Y - (TOP + RISE * (1 - np.abs(X - CX) / HALF))) / DEEP)
    face = lerp(rgb(66, 70, 76)[None, None], rgb(34, 35, 40), turn[..., None]) * lerp(1.05, .78, v)[..., None]
    face = face + (BRUSH * .007 + CLOUD * .006)[..., None] + (np.exp(-((X - CX + 6) / 7) ** 2) * .07 * (1 - v))[..., None]
    canvas.over(face, cover(body))
    canvas.screen(rgb(150, 156, 165), line(body, 3, 2.2) * smooth(TOP, TOP + 30, Y) * .42)


def around(canvas, y0, thick, seed, mask):
    """A crack thin at the sides and wide at the edge."""
    r = np.random.default_rng(seed)
    high, low = {-1: [], 1: []}, {-1: [], 1: []}
    for s in (-1, 1):
        for i, t in enumerate([0, .10, .27, .37, .55, .66, .80, .90]):
            along = t + r.uniform(-.025, .025) * (i > 0)
            x, y = CX + s * HALF * (1 - along), y0 + RISE * along
            w = lerp(.13, .80, t ** .85) * thick * r.uniform(.9, 1.1)
            jolt = (1 if i % 2 else -1) * thick * .10 * r.uniform(.3, 1.2) * (i > 0)
            high[s].append((x + s * r.uniform(-6, 6), y - w / 2 + jolt))
            low[s].append((x + s * r.uniform(-6, 6), y + w / 2 + jolt))
    edge, end = y0 + RISE, y0 + RISE + thick * .66
    tip = [(CX - 7, end), (CX - 2, end), (CX - 9, end), (CX - 3, end), (CX + 6, end), (CX + 6, end)]
    left, right = CX - HALF - 30, CX + HALF + 30
    outline = [(left, y0 - 22), *high[-1], (CX + 2, y0 + RISE * .985 - thick * .36), *high[1][::-1], (right, y0 - 22),
               (right, y0 - 12), *low[1], *tip[::-1], *low[-1][::-1], (left, y0 - 12)]
    heat = heat_spots((.50 - .30 * smooth(.55, 1.0, np.abs(X - CX) / HALF)).astype(np.float32),
                      [(CX, edge + thick * .45, 40, .55), *((CX + s * HALF * .42, y0 + RISE * .58, 66, .36) for s in (-1, 1)),
                       *((CX + s * HALF * .8, y0 + RISE * .2, 34, .30) for s in (-1, 1))])
    heat = sat(heat - .5 * smooth(edge + thick * .75, edge + thick * .75 + 26, Y))
    starts = [(CX + s * HALF * (1 - t), y0 + RISE * t, r.uniform(-3, 3)) for s in (-1, 1) for t in (.35, .5, .62, .74, .86, .95)]
    crack(canvas, polygon(outline), heat, mask, filaments(seed, starts, 5, 13))


def notch(canvas, y0, s, mask):
    x = CX + s * HALF
    d = polygon([(x + s * 12, y0 - 26), (x - s * 50, y0 + 27), (x - s * 52, y0 + 33), (x + s * 12, y0 + 14)]) - 3
    canvas.over(rgb(150, 156, 166), line(d, -2.2, 2) * mask * sat((Y - y0) / 12) * .55)
    canvas.cut(cover(d))


def lid(canvas, top):
    gx, gy = slope(top)
    lit = sat((gx * LIGHT[0] + gy * LIGHT[1] + 1) / 2)
    canvas.over(lerp(rgb(96, 101, 108), rgb(150, 155, 163), lit[..., None]), cover(top))
    canvas.over(graphite(CX - HALF * .9, TOP - RISE, CX + HALF * .9, TOP + RISE * 1.5, 1.22, .02), cover(top + 9))
    canvas.over(lerp(rgb(206, 211, 219), rgb(236, 240, 246), lit[..., None]), line(top, 9, 1.9) * lerp(.75, .9, lit))


def large():
    canvas = Canvas()
    diamond = rounded([(CX - HALF, TOP), (CX, TOP - RISE), (CX + HALF, TOP), (CX, TOP + RISE)], 62)
    upper = sorted((p for p in diamond if p[1] <= TOP), key=lambda p: p[0])
    lower = sorted((p for p in diamond if p[1] >= TOP), key=lambda p: -p[0])
    body = polygon(upper + [(x, y + DEEP) for x, y in lower])
    sides(canvas, body)
    mask = cover(body)
    for y0, thick, seed in CRACKS:
        around(canvas, y0, thick, seed, mask)
    for y0, _, _ in CRACKS:
        for s in (-1, 1):
            notch(canvas, y0, s, mask)
    lid(canvas, polygon(diamond))
    return canvas.image()
