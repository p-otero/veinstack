"""The logo from 16 to 64, drawn apart with its measures in real pixels. The larger it is, the closer to the one at 1024."""
import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter

K = 32
RED, FLAME, GOLD = (226, 34, 12), (255, 84, 24), (255, 140, 60)
# Half the width, the rise of the lid, its middle, the depth, where each crack starts, how thick it is and the edge of the lid.
MEASURES = {
    16: (8, 4.6, 4.6, 6.8, (1.8, 4.5), 1.6, .7),
    20: (10, 5.8, 5.8, 8.3, (2.3, 5.4), 1.9, .7),
    24: (11.5, 7.0, 7.1, 9.8, (2.9, 6.4), 2.2, .7),
    30: (14, 8.7, 8.9, 12.2, (3.6, 7.9), 2.7, .8),
    32: (15, 9.3, 9.5, 13.1, (3.8, 8.4), 2.9, .85),
    36: (17, 10.4, 10.7, 14.7, (4.3, 9.5), 3.2, .9),
    40: (19, 11.5, 11.9, 16.4, (4.9, 10.8), 3.5, .95),
    48: (23, 13.7, 14.2, 19.7, (6.1, 13.2), 4.1, 1.0),
    56: (27, 16.0, 16.5, 22.9, (7.2, 15.5), 4.7, 1.05),
    64: (30, 18.0, 18.7, 26.0, (8.3, 17.7), 5.3, 1.1),
}


def mix(a, b, t):
    return tuple(x + (y - x) * t for x, y in zip(a, b))


class Sheet:
    def __init__(self, n):
        self.n, self.w = n, n * K
        self.image = Image.new("RGBA", (self.w, self.w))

    def shape(self, points):
        mask = Image.new("L", (self.w, self.w))
        ImageDraw.Draw(mask).polygon([(x * K, y * K) for x, y in points], fill=255)
        return mask

    def fill(self, mask, high, low, y0, y1, share=1.0):
        t = np.clip((np.arange(self.w) / K - y0) / (y1 - y0), 0, 1)[:, None]
        wash = (np.array(high) * (1 - t) + np.array(low) * t).astype(np.uint8)
        colour = Image.fromarray(np.repeat(wash[:, None, :], self.w, 1), "RGB").convert("RGBA")
        colour.putalpha(mask.point(lambda v: int(v * share)))
        self.image.alpha_composite(colour)

    def flat(self, mask, colour, share=1.0):
        self.fill(mask, colour, colour, 0, 1, share)

    def glow(self, mask, radius, share):
        light = ImageChops.multiply(mask.filter(ImageFilter.GaussianBlur(radius * K)), self.image.getchannel("A"))
        self.flat(light, (255, 50, 14), share)

    def out(self):
        px = np.asarray(self.image, np.float32)
        a = px[..., 3:] / 255
        q = np.concatenate([px[..., :3] * a, a], 2).reshape(self.n, K, self.n, K, 4).mean((1, 3))
        colour = q[..., :3] / np.maximum(q[..., 3:], 1e-4)
        return Image.fromarray(np.concatenate([colour, q[..., 3:] * 255], 2).round().clip(0, 255).astype(np.uint8), "RGBA")


def small(n):
    half, rise, middle, deep, starts, thick, rim = MEASURES[n]
    sheet, c = Sheet(n), n / 2
    fine = min(max((n - 32) / 32, 0), 1)

    def side(s):
        return [(c + s * half, middle), (c, middle + rise), (c, middle + rise + deep), (c + s * half, middle + deep)]

    sheet.fill(sheet.shape(side(-1)), mix((88, 92, 99), (66, 70, 77), fine), mix((56, 59, 65), (40, 42, 47), fine), middle, n)
    sheet.fill(sheet.shape(side(1)), mix((62, 65, 71), (46, 48, 54), fine), mix((42, 44, 49), (30, 31, 36), fine), middle, n)

    def band(y, width, ends, reach=1.0):
        """A crack across both sides, `width` at the edge and `ends` of it at the sides."""
        marks = [(0, ends, 0), (1, 1, 0)] if not fine else [(0, ends, 0), (.26, .46, -.16), (.38, .50, .16), (.62, .80, -.14), (.74, .84, .12), (1, 1.2, 0)]
        high, low = [], []
        for t, share, jolt in marks:
            along = 1 - (1 - t) * reach
            y1 = y + rise * along + jolt * thick * fine
            high.append((half * (1 - along), y1 - width * share / 2))
            low.append((half * (1 - along), y1 + width * share / 2))
        return [(c - x, v) for x, v in high] + [(c + x, v) for x, v in high[-2::-1]] + [(c + x, v) for x, v in low] + [(c - x, v) for x, v in low[-2::-1]]

    for start in starts:
        y = middle + start
        ends = .4 - .18 * fine
        if fine:
            dark = sheet.shape(band(y - thick * .14, thick * 1.1 + .7 + .7 * fine, ends * 1.3))
            sheet.flat(ImageChops.multiply(dark, sheet.image.getchannel("A")), (22, 7, 8), .55 + .35 * fine)
        mask = ImageChops.multiply(sheet.shape(band(y, thick * 1.1, ends)), sheet.image.getchannel("A"))
        sheet.glow(mask, n * .035, .7)
        sheet.fill(mask, mix(RED, (196, 22, 10), fine), mix(FLAME, (246, 62, 18), fine), y + rise * .2, y + rise)
        if fine:
            sheet.fill(sheet.shape(band(y + thick * .14, thick * .36, .3, .55)), FLAME, GOLD, y + rise * .55, y + rise * 1.05, .55 + .3 * fine)
        else:
            sheet.flat(sheet.shape([(c - half * .45, y + rise * .55), (c, y + rise - thick * .3), (c + half * .45, y + rise * .55), (c, y + rise + thick * .38)]), GOLD, .55)

    def lid(inset):
        return sheet.shape([(c - half + inset * 1.6, middle), (c, middle - rise + inset), (c + half - inset * 1.6, middle), (c, middle + rise - inset)])

    sheet.fill(lid(0), (176, 181, 190), (150, 155, 164), 0, middle + rise)
    sheet.fill(lid(rim), mix((112, 117, 125), (100, 105, 112), fine), mix((66, 69, 75), (47, 49, 54), fine), 0, middle + rise)
    return sheet.out()
