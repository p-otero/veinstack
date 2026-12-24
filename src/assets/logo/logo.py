"""Draws VeinStack's logo in every size the program, the page and the README use.

  python src/assets/logo/logo.py      needs numpy and Pillow, and takes half a minute
"""
import io
import struct
import zlib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

from small import MEASURES, small

HERE = Path(__file__).parent
REDUCED = (80, 96, 192, 256, 512)
# iOS and Android cut these to their own shape, so they are opaque and the logo stays inside a circle of 80 %.
FULL = {180: .72, 512: .64}
GROUND = (244, 245, 247)
COLOURS = 256


def lively(image, share):
    """Brightens the ember, which reducing dulls."""
    a = np.asarray(image, np.float32).copy()
    red = np.clip((a[..., 0] - a[..., 2] - 22) / 70, 0, 1)[..., None]
    a[..., :3] = np.clip(a[..., :3] * (1 + red * np.array([share, share * 1.1, share * .7])), 0, 255)
    return Image.fromarray(a.astype(np.uint8), "RGBA")


def reduced(image, n):
    out = image.resize((n, n), Image.LANCZOS, reducing_gap=3).filter(ImageFilter.UnsharpMask(.6, 45 if n < 128 else 20, 0))
    out.putalpha(out.getchannel("A").point(lambda v: 0 if v < 14 else v))
    return lively(out, .45) if n < 128 else out


def full(image, n, share):
    out = Image.new("RGBA", (n, n), GROUND)
    inner = reduced(image, round(n * share))
    out.alpha_composite(inner, ((n - inner.width) // 2, (n - inner.height) // 2))
    return out


def nearest(points, palette):
    return np.concatenate([((part[:, None, :] - palette[None]) ** 2).sum(2).argmin(1) for part in np.array_split(points, len(points) // 4096 + 1)])


def indexed(image):
    """The same picture with 256 colours of its own, transparency included, and a third of the bytes."""
    px = np.asarray(image, np.float32).reshape(-1, 4)
    a = px[:, 3:] / 255
    points = np.concatenate([px[:, :3] * a, px[:, 3:]], 1)
    random = np.random.default_rng(1)
    sample = np.unique(points, axis=0)
    palette = sample[random.choice(len(sample), COLOURS, replace=False)]
    sample = points[random.choice(len(points), min(len(points), 40000), replace=False)]
    for _ in range(24):
        own = nearest(sample, palette)
        count = np.bincount(own, minlength=COLOURS)
        sums = np.stack([np.bincount(own, sample[:, i], COLOURS) for i in range(4)], 1)
        palette = np.where(count[:, None] > 0, sums / np.maximum(count, 1)[:, None], sample[random.integers(len(sample), size=COLOURS)])
    palette = palette[np.argsort(palette[:, 3], kind="stable")]
    own = nearest(points, palette)
    alpha = palette[:, 3:].round()
    colour = np.where(alpha > 0, palette[:, :3] * 255 / np.maximum(palette[:, 3:], 1), 0).round().clip(0, 255)
    out = Image.fromarray(own.astype(np.uint8).reshape(image.height, image.width), "P")
    out.putpalette(colour.astype(np.uint8).tobytes())
    out.info["transparency"] = alpha.astype(np.uint8).tobytes()
    return out


def chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))


def png(image):
    """The smallest file among the filters of PNG, without the colours of what cannot be seen."""
    if image.mode == "RGBA":
        px = np.asarray(image).copy()
        px[px[..., 3] == 0] = 0
        if px[..., 3].min() == 255:
            px = px[..., :3]
        kind, extra = 6 if px.shape[2] == 4 else 2, b""
    else:
        px = np.asarray(image)[..., None]
        kind, extra = 3, chunk(b"PLTE", bytes(image.getpalette())) + chunk(b"tRNS", image.info["transparency"].rstrip(b"\xff"))
    height, width, depth = px.shape
    raw = px.reshape(height, width * depth).astype(np.int16)
    left = np.pad(raw, ((0, 0), (depth, 0)))[:, :-depth]
    up = np.pad(raw, ((1, 0), (0, 0)))[:-1]
    corner = np.pad(up, ((0, 0), (depth, 0)))[:, :-depth]
    guess = left + up - corner
    pa, pb, pc = abs(guess - left), abs(guess - up), abs(guess - corner)
    paeth = np.where((pa <= pb) & (pa <= pc), left, np.where(pb <= pc, up, corner))
    rows = [(raw - base).astype(np.uint8) for base in (0, left, up, (left + up) // 2, paeth)]
    cost = np.stack([np.abs(own.astype(np.int8).astype(int)).sum(1) for own in rows])
    choices = [[at] * height for at in range(5)] + [cost.argmin(0)]
    bodies = []
    for choice in choices:
        lines = b"".join(bytes([own]) + rows[own][y].tobytes() for y, own in enumerate(choice))
        for plan in (zlib.Z_DEFAULT_STRATEGY, zlib.Z_FILTERED):
            pack = zlib.compressobj(9, zlib.DEFLATED, 15, 9, plan)
            bodies.append(pack.compress(lines) + pack.flush())
    head = struct.pack(">IIBBBBB", width, height, 8, kind, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", head) + extra + chunk(b"IDAT", min(bodies, key=len)) + chunk(b"IEND", b"")


def save(name, image):
    data = png(image)
    kept = np.asarray(Image.open(io.BytesIO(data)).convert("RGBA"), np.float32)
    wanted = np.asarray(image.convert("RGBA"), np.float32)
    if np.abs(kept * (kept[..., 3:] > 0) - wanted * (wanted[..., 3:] > 0)).max() > 0:
        raise SystemExit(f"{name}: the file does not keep its picture")
    (HERE / name).write_bytes(data)
    print(f"{name} {len(data):,}")


def main():
    from large import large

    image = large()
    pictures = {f"logo-{n}.png": lambda n=n: small(n) for n in MEASURES}
    pictures |= {f"logo-{n}.png": lambda n=n: indexed(reduced(image, n)) if n > 96 else reduced(image, n) for n in REDUCED}
    pictures |= {f"logo-full-{n}.png": lambda n=n, share=share: indexed(full(image, n, share)) for n, share in FULL.items()}
    pictures["logo-1024.png"] = lambda: image
    with ThreadPoolExecutor() as pool:
        for work in [pool.submit(lambda name=name, draw=draw: save(name, draw())) for name, draw in pictures.items()]:
            work.result()


if __name__ == "__main__":
    main()
