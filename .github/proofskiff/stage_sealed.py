"""Stage the sealed handoff archive and its .sha256 sidecar so they upload together (job 1875).

ProofSkiff reads a sealed package from one artifact zip: `<name>.tar.gz` plus `<name>.tar.gz.sha256` (first token = SHA-256 of the archive),
side by side. This copies each such pair from $PS_SEALED_SRC into $PS_SEALED_OUT after checking the sidecar matches the bytes, so a pair that
ProofSkiff would refuse is never uploaded silently.

  no archive at all        -> exit 0, step summary warning (ProofSkiff will report No verdict for a paid check); nothing staged
  archive + matching seal  -> exit 0, pair copied, `staged=true` written to $GITHUB_OUTPUT
  archive without sidecar, bad sidecar, or sidecar that does not match -> exit 1 with one short reason, nothing staged
Only regular files with plain names are taken; nothing is read outside $PS_SEALED_SRC. Run with: python3 -I stage_sealed.py
"""
import hashlib
import os
import re
import shutil
import sys
from pathlib import Path

NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.tar\.gz$")
MAX_BYTES = 20 * 1024 * 1024  # the reader (PS_EVIDENCE_MAX_BYTES) refuses anything larger


def note(msg, level="notice"):
    print(f"::{level}::{msg}")
    path = os.environ.get("GITHUB_STEP_SUMMARY")
    if path:
        with open(path, "a", encoding="utf-8") as f:
            f.write(f"ProofSkiff sealed package: {msg}\n\n")


def digest(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main():
    src, out = os.environ.get("PS_SEALED_SRC", ""), os.environ.get("PS_SEALED_OUT", "")
    if not src or not out:
        note("PS_SEALED_SRC and PS_SEALED_OUT are required.", "error")
        return 2
    srcdir = Path(src)
    archives = sorted(p for p in srcdir.iterdir() if p.name.endswith(".tar.gz")) if srcdir.is_dir() else []
    if not archives:
        note("no sealed archive was produced; ProofSkiff will return No verdict for a paid check.", "warning")
        _output("false")
        return 0
    staged = []
    for a in archives:
        side = a.with_name(a.name + ".sha256")
        if not NAME.match(a.name) or a.is_symlink() or not a.is_file() or a.stat().st_size > MAX_BYTES:
            note(f"{a.name[:60]!r} is not an acceptable archive (name, type or size). Nothing was uploaded.", "error")
            return 1
        if not side.is_file() or side.is_symlink() or side.stat().st_size > 4096:
            note(f"{a.name} has no .sha256 sidecar next to it. Nothing was uploaded.", "error")
            return 1
        m = re.match(r"^\s*([0-9a-fA-F]{64})(?:\s|$)", side.read_text(encoding="utf-8", errors="replace"))
        if not m or m.group(1).lower() != digest(a):
            note(f"the .sha256 sidecar for {a.name} is missing a seal or does not match the archive. Nothing was uploaded.", "error")
            return 1
        staged.append((a, side))
    dest = Path(out)
    shutil.rmtree(dest, ignore_errors=True)
    dest.mkdir(parents=True)
    for a, side in staged:
        shutil.copyfile(a, dest / a.name)
        shutil.copyfile(side, dest / side.name)
    note(f"{len(staged)} sealed archive(s) staged with their .sha256 sidecars.")
    _output("true")
    return 0


def _output(value):
    path = os.environ.get("GITHUB_OUTPUT")
    if path:
        with open(path, "a", encoding="utf-8") as f:
            f.write(f"staged={value}\n")


if __name__ == "__main__":
    sys.exit(main())
