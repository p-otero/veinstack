"""Builds VeinStack as one Windows program that carries its icon, page, fonts, skills and model traits.

  python src/pack/pack.py OUT.exe                 builds the program and the page
  python src/pack/pack.py OUT.exe --page FOLDER --program BUILT.exe   takes what is built already
  python src/pack/pack.py OUT.exe --quick         without the slow optimizations

BLOOD names the compiler, `blood` on PATH without it.
"""

import argparse
import ctypes as C
import gzip
import hashlib
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from ctypes import wintypes as W
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BLOOD = os.environ.get("BLOOD", "blood")
NAME = "VeinStack"
ICON, ICON_GROUP, VERSION, MANIFEST = 3, 14, 16, 24
LANGUAGE = 0x409
# What Windows asks for at 100, 125, 150, 200, 250 and 300 %, in the title bar, the taskbar, Alt+Tab and the folders.
ICON_SIZES = (16, 20, 24, 30, 32, 36, 40, 48, 64, 80, 96, 256)
# Only the window uses them, or some commands: a program that waits for all of them starts slower.
LATE = "d3d12 dxgi DWrite dcomp dwmapi COMCTL32 IMM32 ole32 OLEAUT32 USER32 SHELL32 winsqlite3 icu WS2_32 ADVAPI32".split()
# Opened with the mouse, vstack is a window: Windows must not make a console for it.
NO_CONSOLE = b'<consoleAllocationPolicy xmlns="http://schemas.microsoft.com/SMI/2024/WindowsSettings">detached</consoleAllocationPolicy>'


def sources(folder):
    """Blood cannot build from a long path on Windows, nor twice at once in one folder."""
    shutil.copytree(ROOT / "src", folder / "src")
    for name in ("workspace.blood", "package.lock"):
        shutil.copy(ROOT / name, folder)
    return folder


def run(folder, *command, **environment):
    done = subprocess.run([str(word) for word in command], cwd=folder, env={**os.environ, **environment}, capture_output=True, text=True)
    if done.returncode != 0:
        sys.exit(f"{command[1]} failed:\n{done.stdout}{done.stderr}")


def build_page(folder, out):
    run(sources(folder), "node", "src/web/build.mjs", out, BLOOD=BLOOD)


def build_program(folder, out, quick):
    slow = [] if quick else ["--opt", "s", "--lto", "full"]
    link = " ".join([*(f"/DELAYLOAD:{name}.dll" for name in LATE), "/OPT:REF", "/OPT:ICF"])
    run(sources(folder), BLOOD, "build", "vstack.main", "--release", *slow, "-o", out, _LINK_=link)


def carried(page):
    files = {f"page/{path.relative_to(page).as_posix()}": path for path in page.rglob("*") if path.is_file() and path.name != "board.json"}
    for folder in sorted((ROOT / "skills").glob("vstack*")):
        files |= {f"files/skills/{path.relative_to(ROOT / 'skills').as_posix()}": path for path in folder.rglob("*") if path.is_file()}
    notices = ROOT / "src/assets/notices"
    files |= {f"files/notices/{path.relative_to(notices).as_posix()}": path for path in notices.rglob("*") if path.is_file()}
    for name in ("model-traits.yaml", "policy.example.yaml"):
        files[f"files/{name}"] = ROOT / "src/assets" / name
    for name in ("LICENSE", "THIRD-PARTY-NOTICES.md"):
        files[f"files/{name}"] = ROOT / name
    return files


def packed(files):
    """As `src/packed/packed.blood` reads them."""
    bodies, lines = [], []
    for name in sorted(files):
        if " " in name:
            sys.exit(f"a name cannot have spaces: {name}")
        content = files[name].read_bytes()
        body = gzip.compress(content, 9, mtime=0)
        bodies.append(body)
        lines.append(f"{name} {len(body)} {len(content)} {hashlib.sha256(content).hexdigest()}")
    bodies = b"".join(bodies)
    identity = hashlib.sha256("\n".join(lines).encode()).hexdigest()[:12]
    table = "\n".join([identity, *lines]).encode()
    return bodies + table + b"VS-FILES" + b"%08d%08d" % (len(table), len(bodies))


def manifest_of(program):
    content = program.read_bytes()
    start = content.index(b"<assembly ")
    manifest = content[start : content.index(b"</assembly>", start) + len(b"</assembly>")]
    if manifest.count(b"</windowsSettings>") != 1:
        sys.exit("the program's manifest has no settings to add to")
    return manifest.replace(b"</windowsSettings>", NO_CONSOLE + b"</windowsSettings>")


def icons():
    """Each picture, and the group that says which one is of each size."""
    pictures = [(ROOT / f"src/assets/logo/logo-{side}.png").read_bytes() for side in ICON_SIZES]
    group = struct.pack("<HHH", 0, 1, len(pictures))
    for at, (side, picture) in enumerate(zip(ICON_SIZES, pictures), 1):
        group += struct.pack("<BBBBHHIH", side % 256, side % 256, 0, 0, 1, 32, len(picture), at)
    return {**{(ICON, at): picture for at, picture in enumerate(pictures, 1)}, (ICON_GROUP, 1): group}


def version_node(key, value=b"", children=(), text=False):
    """A block of VS_VERSIONINFO: its parts start at multiples of four, and a text is measured in characters."""
    block = bytes(6) + f"{key}\0".encode("utf-16le")
    for part in (value, *children):
        block += bytes(-len(block) % 4) + part
    return struct.pack("<HHH", len(block), len(value) // 2 if text else len(value), text) + block[6:]


def version_info():
    source = (ROOT / "src/cli/version.blood").read_text(encoding="utf-8")
    version = re.search(r'VERSION: str = "((\d+)\.(\d+)\.(\d+)[^"]*)"', source)
    major, minor, patch = (int(part) for part in version.groups()[1:])
    number = (major << 16 | minor, patch << 16)
    fixed = struct.pack("<13I", 0xFEEF04BD, 0x10000, *number, *number, 0x3F, 0, 0x40004, 1, 0, 0, 0)
    words = {"FileDescription": NAME, "FileVersion": version[1], "InternalName": NAME.lower(), "OriginalFilename": f"{NAME.lower()}.exe",
             "ProductName": NAME, "ProductVersion": version[1]}
    texts = [version_node(key, f"{value}\0".encode("utf-16le"), text=True) for key, value in words.items()]
    return version_node("VS_VERSION_INFO", fixed, [
        version_node("StringFileInfo", children=[version_node(f"{LANGUAGE:04x}04b0", children=texts)]),
        version_node("VarFileInfo", children=[version_node("Translation", struct.pack("<HH", LANGUAGE, 1200))]),
    ])


def set_resources(program):
    """Before the files are put after the program's end, which Windows would drop."""
    resources = {(MANIFEST, 1): manifest_of(program), (VERSION, 1): version_info(), **icons()}
    kernel = C.WinDLL("kernel32", use_last_error=True)
    kernel.BeginUpdateResourceW.restype = W.HANDLE
    kernel.BeginUpdateResourceW.argtypes = [W.LPCWSTR, W.BOOL]
    kernel.UpdateResourceW.argtypes = [W.HANDLE, C.c_void_p, C.c_void_p, W.WORD, C.c_char_p, W.DWORD]
    kernel.EndUpdateResourceW.argtypes = [W.HANDLE, W.BOOL]
    update = kernel.BeginUpdateResourceW(str(program), False)
    done = update and all(kernel.UpdateResourceW(update, kind, name, LANGUAGE, data, len(data)) for (kind, name), data in resources.items())
    if not (done and kernel.EndUpdateResourceW(update, False)):
        sys.exit(f"the program's resources cannot be written: {C.WinError(C.get_last_error())}")
    if program.read_bytes().count(b"<assembly ") != 1:
        sys.exit("the program has two manifests")


def main():
    options = argparse.ArgumentParser()
    options.add_argument("out", type=Path)
    options.add_argument("--page", type=Path)
    options.add_argument("--program", type=Path)
    options.add_argument("--quick", action="store_true")
    given = options.parse_args()
    out = given.out.resolve()
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="vstack-", ignore_cleanup_errors=True) as name:
        folder = Path(name)
        program, page = folder / "vstack.exe", given.page or folder / "page"
        with ThreadPoolExecutor() as pool:
            works = []
            for part in ("a", "b"):
                (folder / part).mkdir()
            if not given.program:
                works.append(pool.submit(build_program, folder / "a", program, given.quick))
            if not given.page:
                works.append(pool.submit(build_page, folder / "b", page))
            for work in works:
                work.result()
        if given.program:
            shutil.copy(given.program, program)
        if b"vcruntime140" in program.read_bytes().lower():
            sys.exit("the program needs VCRUNTIME140.dll, which a PC may not have")
        set_resources(program)
        out.write_bytes(program.read_bytes() + packed(carried(page)))
    print(f"{out} ({out.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
