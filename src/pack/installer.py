"""Makes the installer of a program that pack.py built: installer.py vstack.exe [FOLDER]. It needs Inno Setup 6."""
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

from pack import ICON_SIZES, ROOT


def compiler():
    places = [Path(os.environ[name], *parts, "Inno Setup 6", "ISCC.exe")
              for name, parts in (("ProgramFiles(x86)", ()), ("ProgramFiles", ()), ("LOCALAPPDATA", ("Programs",))) if name in os.environ]
    found = shutil.which("ISCC") or next((str(place) for place in places if place.exists()), None)
    return found or sys.exit("Inno Setup 6 is missing: winget install JRSoftware.InnoSetup")


def icon():
    """The pictures of the program's icon as one .ico file."""
    pictures = [(ROOT / f"src/assets/logo/logo-{side}.png").read_bytes() for side in ICON_SIZES]
    out, at = struct.pack("<HHH", 0, 1, len(pictures)), 6 + 16 * len(pictures)
    for side, picture in zip(ICON_SIZES, pictures):
        out += struct.pack("<BBBBHHII", side % 256, side % 256, 0, 0, 1, 32, len(picture), at)
        at += len(picture)
    return out + b"".join(pictures)


def main():
    if len(sys.argv) not in (2, 3):
        sys.exit(__doc__)
    program = Path(sys.argv[1]).resolve(strict=True)
    folder = Path(sys.argv[2]).resolve() if len(sys.argv) == 3 else program.parent
    # The program says its own version, so an installer never promises another one.
    version = re.fullmatch(r"vstack (\S+)", subprocess.run([program, "--version"], capture_output=True, text=True, check=True).stdout.strip())[1]
    with tempfile.TemporaryDirectory() as place:
        drawn = Path(place, "vstack.ico")
        drawn.write_bytes(icon())
        subprocess.run([compiler(), "/Q", f"/DVersion={version}", f"/DProgram={program}", f"/DFolder={folder}", f"/DIcon={drawn}",
                        str(ROOT / "src/pack/vstack.iss")], check=True)
    print(folder / f"VeinStack-{version}-setup.exe")


if __name__ == "__main__":
    main()
