"""Check the trusted Linux build output, including every AppImage library.

Only version *requirements* matter. A newer symbol provided by a library, or
an optional WEAK reference with a runtime fallback, is not a loader minimum.
"""
from pathlib import Path
import os
import re
import subprocess
import tempfile

FLOOR = (2, 35)
SYMBOL = re.compile(r"Name:\s+GLIBC_(\d+(?:\.\d+)+|ABI_DT_RELR)\s+Flags:\s+(\S+)")


def needs(info):
    inside = False
    for line in info.splitlines():
        if line.startswith("Version "):
            inside = line.startswith("Version needs section ")
        if inside:
            match = SYMBOL.search(line)
            if match and match[2] != "WEAK":
                # Packed relative relocations require glibc 2.36.
                yield (2, 36) if match[1] == "ABI_DT_RELR" else tuple(map(int, match[1].split(".")))


def version(parts):
    return ".".join(map(str, parts))


def check_tree(label, root):
    worst = ()
    count = 0
    failures = []
    for file in sorted(root.rglob("*")) if root.is_dir() else [root]:
        if file.is_symlink() or not file.is_file():
            continue
        with file.open("rb") as stream:
            if stream.read(4) != b"\x7fELF":
                continue
        count += 1
        info = subprocess.check_output(
            ["readelf", "--wide", "--version-info", file],
            env=dict(os.environ, LC_ALL="C"), text=True, errors="replace",
        )
        required = max(needs(info), default=())
        worst = max(worst, required)
        if required > FLOOR:
            failures.append(f"{file.relative_to(root.parent)} GLIBC_{version(required)}")
    if not count or not worst:
        raise ValueError(f"{label} has no dynamically linked glibc executables")
    print(f"{label}: {count} ELF files, maximum required GLIBC_{version(worst)}")
    if failures:
        print(f"{len(failures)} incompatible files", *failures[:10], sep="\n  ")
    return not failures


def single(directory, suffix):
    paths = list(directory.glob("*" + suffix))
    if len(paths) != 1:
        raise ValueError(f"Expected one {suffix} in {directory}, got {len(paths)}")
    return paths[0].resolve()


def verify(release):
    deb = single(release / "bundle/deb", ".deb")
    image = single(release / "bundle/appimage", ".AppImage")
    deps = subprocess.check_output(["dpkg-deb", "-f", deb, "Depends"], text=True)
    with tempfile.TemporaryDirectory(prefix="dotmorn-abi-") as folder:
        tmp = Path(folder)
        subprocess.run(["dpkg-deb", "-x", deb, tmp / "deb"], check=True)
        env = os.environ.copy()
        env.pop("APPIMAGE_EXTRACT_AND_RUN", None)
        subprocess.run([image, "--appimage-extract"], cwd=tmp, env=env,
                       stdout=subprocess.DEVNULL, check=True)
        appdir = tmp / "squashfs-root"
        for root in [tmp / "deb", appdir]:
            program = root / "usr/bin/dotmorn-one"
            if program.is_symlink() or not program.is_file() or not os.access(program, os.X_OK):
                raise ValueError(f"Missing or non-executable program in {root.name}")
            with program.open("rb") as binary:
                if binary.read(4) != b"\x7fELF":
                    raise ValueError(f"Invalid packaged program in {root.name}")
        checks = [
            check_tree("MCP", release / "dotmorn-mcp"),
            check_tree("DEB", tmp / "deb"),
            check_tree("AppImage", appdir),
        ]
    if not re.search(r"(?:^|,)\s*libc6\s*\(>=\s*2\.35\)\s*(?:,|$)", deps):
        print("Missing libc6 (>= 2.35) in the DEB dependencies")
        checks.append(False)
    if not all(checks):
        raise SystemExit("Incompatible with the Ubuntu 22.04 baseline. Build in tools/linux/build-jammy.sh.")


if __name__ == "__main__":
    verify(Path(os.environ.get("CARGO_TARGET_DIR", "target")).resolve() / "release")
