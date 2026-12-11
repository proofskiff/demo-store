#!/usr/bin/env python3
"""Scrub cookies, tokens and passwords from the evidence/ tree, in place.

Handles plain text files, zip files (Playwright traces) and the base64 zip
embedded in Playwright's HTML report. Then re-scans everything and exits 1 if
anything secret-looking is left. Usage: sanitize_evidence.py <dir> [literal...]
Extra args are literal strings to redact (e.g. the demo passwords).
"""
import base64, io, os, re, sys, zipfile

ROOT = sys.argv[1]
LITERALS = [s.encode() for s in sys.argv[2:] if s]

HEADER = re.compile(rb'("name"\s*:\s*"(?:cookie|set-cookie|authorization|x-publishable-api-key)"\s*,\s*"value"\s*:\s*")((?:[^"\\]|\\.)*)(")', re.I)
JWT = re.compile(rb'eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+')
COOKIE_KV = re.compile(rb'(_medusa_(?:jwt|cart_id|cache_id|pending_customer)\s*[=:]\s*\\?"?)([^;"\\\s,&]+)', re.I)
BEARER = re.compile(rb'(Bearer\s+)[A-Za-z0-9._-]{16,}', re.I)
PK = re.compile(rb'pk_[0-9a-f]{32,}')

CHECKS = [JWT, re.compile(rb'_medusa_jwt\s*[=:]\s*\\?"?(?!\[REDACTED)'), re.compile(rb'Bearer\s+(?!\[REDACTED)[A-Za-z0-9._-]{16,}')]

def scrub(b: bytes) -> bytes:
    b = HEADER.sub(lambda m: m.group(1) + b"[REDACTED]" + m.group(3), b)
    b = JWT.sub(b"[REDACTED-JWT]", b)
    b = COOKIE_KV.sub(lambda m: m.group(1) + b"[REDACTED]", b)
    b = BEARER.sub(lambda m: m.group(1) + b"[REDACTED]", b)
    b = PK.sub(b"pk_[REDACTED]", b)
    for lit in LITERALS:
        b = b.replace(lit, b"[REDACTED-PASSWORD]")
    return b

def is_texty(name: str, data: bytes) -> bool:
    if name.lower().endswith((".png", ".jpg", ".jpeg", ".webm", ".woff", ".woff2", ".ico")):
        return False
    return b"\x00" not in data[:4096]

def scrub_zip(data: bytes) -> bytes:
    src = zipfile.ZipFile(io.BytesIO(data))
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as dst:
        for info in src.infolist():
            d = src.read(info.filename)
            if info.filename.lower().endswith(".zip"):
                d = scrub_zip(d)
            elif is_texty(info.filename, d):
                d = scrub(d)
            dst.writestr(info.filename, d)
    return out.getvalue()

EMBED = re.compile(rb'(data:application/zip;base64,)([A-Za-z0-9+/=]+)')

def scrub_html(b: bytes) -> bytes:
    b = EMBED.sub(lambda m: m.group(1) + base64.b64encode(scrub_zip(base64.b64decode(m.group(2)))), b)
    return scrub(b)

def all_bytes(path: str, data: bytes):
    """Yield every text blob inside a file (recursing into zips/embedded zips)."""
    if path.endswith(".zip"):
        z = zipfile.ZipFile(io.BytesIO(data))
        for n in z.namelist():
            yield from all_bytes(n, z.read(n))
    elif path.endswith(".html"):
        for m in EMBED.finditer(data):
            yield from all_bytes("x.zip", base64.b64decode(m.group(2)))
        yield data
    elif is_texty(path, data):
        yield data

changed = 0
for dirpath, _, files in os.walk(ROOT):
    for f in files:
        p = os.path.join(dirpath, f)
        data = open(p, "rb").read()
        if f.endswith(".zip"):
            new = scrub_zip(data)
        elif f.endswith(".html"):
            new = scrub_html(data)
        elif is_texty(f, data):
            new = scrub(data)
        else:
            continue
        if new != data:
            open(p, "wb").write(new)
            changed += 1

leaks = []
for dirpath, _, files in os.walk(ROOT):
    for f in files:
        p = os.path.join(dirpath, f)
        for blob in all_bytes(p, open(p, "rb").read()):
            for rx in CHECKS:
                if rx.search(blob):
                    leaks.append((p, rx.pattern))
            for lit in LITERALS:
                if lit in blob:
                    leaks.append((p, "literal password"))
print(f"[sanitize] rewrote {changed} file(s); residual findings: {len(leaks)}")
for p, what in leaks[:20]:
    print(f"[sanitize] LEAK {p}: {what}")
sys.exit(1 if leaks else 0)
