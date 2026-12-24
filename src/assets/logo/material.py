"""Brushed graphite and glowing cracks, drawn with distance fields on a canvas of 1024 that is worked at twice its size."""
import numpy as np
from PIL import Image, ImageDraw

N, SS = 1024, 2
W = N * SS
_axis = (np.arange(W, dtype=np.float32) + .5) / SS
X, Y = np.meshgrid(_axis, _axis)
_f = np.fft.rfftfreq(W).astype(np.float32)[None, :]
_g = np.fft.fftfreq(W).astype(np.float32)[:, None]
LIGHT = np.array([-.42, -.91], np.float32)


def lerp(a, b, t):
    return a + (b - a) * t


def sat(x):
    return np.clip(x, 0, 1)


def smooth(a, b, x):
    t = sat((x - a) / (b - a))
    return t * t * (3 - 2 * t)


def rgb(*c):
    return np.array(c, np.float32) / 255


def filtered(a, k):
    return np.fft.irfft2(np.fft.rfft2(a) * k, s=(W, W)).astype(np.float32)


def blur(a, s):
    s *= SS
    return filtered(a, np.exp(-2 * (np.pi * s) ** 2 * (_f ** 2 + _g ** 2)))


def noise(seed, along, across, angle):
    """Noise stretched along the brush, with mean 0 and deviation 1."""
    r = np.random.default_rng(seed).standard_normal((W, W), dtype=np.float32)
    c, s = np.cos(angle), np.sin(angle)
    u, v = _f * c + _g * s, -_f * s + _g * c
    n = filtered(r, np.exp(-2 * np.pi ** 2 * SS ** 2 * ((along * u) ** 2 + (across * v) ** 2)))
    return (n - n.mean()) / n.std()


BRUSH = noise(3, 16, .45, -.55) * .6 + noise(4, .6, .6, 0) * .5
CLOUD = noise(8, 60, 60, 0)
EMBER = noise(9, 9, 5, .9) * .6 + noise(10, 3, 3, 0) * .4


def polygon(points):
    """Signed distance to a polygon, negative inside."""
    p = np.asarray(points, np.float32)
    axis = np.arange(N, dtype=np.float32) + .5
    x, y = np.meshgrid(axis, axis)
    d = np.full(x.shape, 1e9, np.float32)
    inside = np.zeros(x.shape, bool)
    for (ax, ay), (bx, by) in zip(p, np.roll(p, -1, 0)):
        ex, ey = bx - ax, by - ay
        length = ex * ex + ey * ey
        if length < 1e-9:
            continue
        wx, wy = x - ax, y - ay
        t = np.clip((wx * ex + wy * ey) / length, 0, 1)
        d = np.minimum(d, (wx - ex * t) ** 2 + (wy - ey * t) ** 2)
        if ay != by:
            inside ^= ((ay > y) != (by > y)) & (x < ex * (y - ay) / ey + ax)
    d = np.sqrt(d) * np.where(inside, -1, 1).astype(np.float32)
    return np.asarray(Image.fromarray(d).resize((W, W), Image.BICUBIC), np.float32)


def slope(d):
    gy, gx = np.gradient(d, 1 / SS)
    m = np.maximum(np.hypot(gx, gy), 1e-4)
    return gx / m, gy / m


def cover(d, w=.5):
    return sat(.5 - d / (2 * w))


def line(d, at, w):
    return sat(1 - np.abs(-d - at) / w)


class Canvas:
    """Premultiplied colour and its alpha."""

    def __init__(self):
        self.c = np.zeros((W, W, 3), np.float32)
        self.a = np.zeros((W, W), np.float32)

    def over(self, colour, a):
        a = np.broadcast_to(np.asarray(a, np.float32), (W, W))
        self.c = self.c * (1 - a[..., None]) + colour * a[..., None]
        self.a = self.a + a - self.a * a

    def screen(self, colour, k, mask=1):
        """Light on what is already there."""
        k = (sat(k) * self.a * mask)[..., None] * colour
        self.c = self.c + k * (1 - self.c)

    def cut(self, a):
        self.c *= (1 - a)[..., None]
        self.a = self.a * (1 - a)

    def image(self):
        px = np.concatenate([self.c, self.a[..., None]], 2).reshape(N, SS, N, SS, 4).mean((1, 3))
        a = px[..., 3:]
        out = np.concatenate([np.where(a > 1e-4, px[..., :3] / np.maximum(a, 1e-4), 0), a], 2)
        return Image.fromarray((sat(out) * 255 + .5).astype(np.uint8), "RGBA")


def graphite(x0, y0, x1, y1, gain, lift):
    """A brushed face, light at its top left and nearly black below."""
    u, v = (X - x0) / (x1 - x0), (Y - y0) / (y1 - y0)
    t = sat(.30 * u + .70 * v)
    base = lerp(rgb(92, 97, 103)[None, None], rgb(38, 39, 43), smooth(-.05, .72, t)[..., None])
    sheen = np.exp(-((u * .55 + v - .22) / .20) ** 2) * .035 + np.exp(-((u - .9 + (v - .75) * .5) / .22) ** 2) * .030
    return (base + (sheen + BRUSH * .0085 + CLOUD * .006 + lift)[..., None]) * gain


HOT = [(0, rgb(70, 3, 3)), (.30, rgb(150, 10, 6)), (.55, rgb(224, 28, 10)), (.78, rgb(255, 82, 20)), (1, rgb(255, 176, 84))]


def heat_colour(h):
    stops = [at for at, _ in HOT]
    return np.stack([np.interp(sat(h), stops, [c[i] for _, c in HOT]) for i in range(3)], -1).astype(np.float32)


def heat_spots(base, spots):
    h = base.copy()
    for x, y, r, k in spots:
        h += k * np.exp(-((X - x) ** 2 + (Y - y) ** 2) / (r * r))
    return sat(h)


def filaments(seed, starts, count, step):
    """Light veins inside the ember: short walks that branch."""
    r = np.random.default_rng(seed)
    image = Image.new("L", (W, W))
    draw = ImageDraw.Draw(image)

    def walk(x, y, a, k, w):
        for _ in range(k):
            a += r.normal(0, .32)
            nx, ny = x + np.cos(a) * step * r.uniform(.5, 1.3), y + np.sin(a) * step * r.uniform(.5, 1.3)
            draw.line([x * SS, y * SS, nx * SS, ny * SS], fill=int(255 * w), width=max(1, round(1.3 * SS * w)))
            x, y = nx, ny
            if r.random() < .28 and w > .5:
                walk(x, y, a + r.choice([-1, 1]) * r.uniform(.6, 1.1), k // 2, w * .7)

    for x, y, a in starts:
        walk(x, y, a, count, .9)
    return blur(np.asarray(image, np.float32) / 255, .55)


def crack(canvas, d, heat, mask, veins, wall=9):
    """A lip, a dark wall, an orange edge and the ember. `heat` goes from 0 to 1 and `mask` cuts it."""
    gx, gy = slope(d)
    face = -(gx * LIGHT[0] + gy * LIGHT[1])
    inside = cover(d) * mask
    source = inside * (.25 + heat ** 1.5)
    canvas.screen(rgb(255, 40, 14), (blur(source, 13) * .62 + blur(source, 36) * .55) * smooth(-.2, 1.2, d))
    canvas.over(rgb(14, 5, 6), cover(d - 1.4, 1.2) * mask * .7)
    low = sat(gx * .75 + gy * .55)
    canvas.screen(rgb(255, 214, 204), line(d, -1.8, 1.9) * low ** 1.4 * mask * .85)
    canvas.over(rgb(150, 130, 132), line(d, -2.6, 1.2) * sat(-low + .5) * mask * .28)
    depth = sat(face * .7 + .38) * (.3 + .8 * heat) * smooth(-1, wall, -d)
    canvas.over(lerp(rgb(24, 3, 5), rgb(176, 20, 12), depth[..., None]), inside)
    core = sat((-d - wall) / 1.6 + .5) * mask
    h = heat * (.60 + .40 * (1 - np.exp(-np.maximum(-d - wall, 0) / 11))) + EMBER * .035 - .05 * smooth(20, 0, -d - wall)
    canvas.over(heat_colour(h), core)
    canvas.screen(rgb(255, 150, 80), veins * .75 * core * (.45 + .55 * heat))
    canvas.screen(rgb(255, 128, 58), line(d, wall, 1.7) * mask * (.25 + .75 * heat) * (.45 + .55 * sat(face + .4)))
    canvas.screen(rgb(255, 70, 20), blur(inside * smooth(.6, 1, heat), 9) * .38)
