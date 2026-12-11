#!/usr/bin/env python3
"""Pre-upload scrub for buyer CI evidence. Standard library only. Never prints a matched value.

usage: scrub_upload.py PATH [PATH ...] [--check-only] [--require PATH]
  Default mode deletes forbidden files (storage state / auth JSON, .env, HAR) inside the given
  directories, then scans everything left. --check-only deletes nothing and fails if any
  forbidden file is present. Exit 0 = clean, 1 = findings, 2 = usage error.
Fail closed: any file that cannot be read or classified, any zip that cannot be opened, nested
too deep or too large, and any symlink is a finding.
"""
import base64, io, json, os, re, sys, zipfile

MAX_DEPTH, MAX_TOTAL = 4, 400 * 1024 * 1024
IMAGE_MAGIC = {".png": b"\x89PNG", ".jpg": b"\xff\xd8\xff", ".jpeg": b"\xff\xd8\xff",
               ".gif": b"GIF8", ".webp": b"RIFF"}
Q = r"""\\*["']"""   # a quote, possibly backslash-escaped (JSON nested inside JSON strings)
HDR = r"(?:authorization|proxy-authorization|cookie|set-cookie|x-api-key|x-auth-token)"
PATTERNS = [
    ("authorization-header", re.compile(r"(?i)\bauthorization\b" + Q + r"?\s*[:=]\s*" + Q + r"?\s*(?:bearer|basic|token)\s+[^\s\"'\\]{6,}")),
    ("header-name-value", re.compile(r"(?i)" + Q + r"name" + Q + r"\s*:\s*" + Q + HDR + Q + r"\s*,\s*" + Q + r"value" + Q + r"\s*:\s*" + Q + r"[^\"'\\]")),
    ("header-value-name", re.compile(r"(?i)" + Q + r"value" + Q + r"\s*:\s*" + Q + r"[^\"'\\]+" + Q + r"\s*,\s*" + Q + r"name" + Q + r"\s*:\s*" + Q + HDR + Q)),
    ("cookie-header", re.compile(r"(?im)^\s*(?:set-)?cookie\s*:\s*\S")),
    ("cookie-jar-json", re.compile(r"(?i)" + Q + r"cookies" + Q + r"\s*:\s*\[\s*\{")),
    ("stripe-key", re.compile(r"\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{8,}|\bwhsec_[A-Za-z0-9]{8,}")),
    ("github-token", re.compile(r"\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})")),
    ("jwt", re.compile(r"\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{5,}")),
    ("password-assignment", re.compile(r"(?i)\b(?:password|passwd|pwd)\b" + Q + r"?\s*[=:]\s*" + Q + r"?[^\s\"'\\&,}]{1,}")),
    ("cloud-or-chat-key", re.compile(r"\bAKIA[0-9A-Z]{16}\b|\bxox[abprs]-[A-Za-z0-9-]{10,}")),
    ("private-key", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
    ("url-credentials", re.compile(r"\b[a-z][a-z0-9+.-]*://[^/\s:@\"'\\]+:[^/\s@\"'\\]+@")),
    ("email-address", re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}")),
]
ALLOWED_EMAIL_DOMAINS = ("example.com", "example.org", "example.test")  # same as seal_handoff
B64 = re.compile(r"data:([a-zA-Z0-9.+/-]*);base64,([A-Za-z0-9+/=]{40,})")


def forbidden_name(name):
    n = name.lower().replace("\\", "/")
    base = n.rsplit("/", 1)[-1]
    return (base.endswith(".har") or base == ".env" or base.startswith(".env.") or base.endswith(".env")
            or "storagestate" in base or "storage-state" in base or "storage_state" in base
            or base in ("auth.json", "auth-state.json") or base.endswith(".auth.json")
            or "/.auth/" in "/" + n)


def storage_state_shape(data):
    try:
        j = json.loads(data.decode("utf-8", "replace"))
    except Exception:
        return False
    return isinstance(j, dict) and "cookies" in j and "origins" in j


class Scan:
    def __init__(self):
        self.findings, self.total = [], 0

    def add(self, where, what):
        self.findings.append((where, what))

    def text(self, where, s):
        viewer = "!" not in where and "#" not in where and where.lower().endswith((".js", ".css", ".html"))
        for name, rx in PATTERNS:
            if viewer and name == "password-assignment":
                continue  # Playwright viewer code is full of `password:` identifiers; data and traces stay strict
            hits = [m for m in rx.finditer(s)]
            if name == "email-address":
                hits = [m for m in hits if not m.group(0).lower().endswith(ALLOWED_EMAIL_DOMAINS)]
            if hits:
                self.add(where, f"{name} x{len(hits)}")
        for m in B64.finditer(s):
            if m.group(1).startswith(("font/", "image/", "application/font", "application/x-font")):
                continue  # fonts/images embedded in viewer code: not scanned (see README limits)
            try:
                raw = base64.b64decode(m.group(2) + "=" * (-len(m.group(2)) % 4), validate=False)
            except Exception:
                self.add(where, "undecodable-base64-data-uri")
                continue
            self.blob(where + "#data-uri", raw, "", 1)

    def blob(self, where, data, name, depth):
        self.total += len(data)
        if self.total > MAX_TOTAL:
            return self.add(where, "size-limit-exceeded")
        if forbidden_name(name):
            return self.add(where, "forbidden-file-name")
        ext = os.path.splitext(name.lower())[1]
        if data[:4] == b"PK\x03\x04" or ext == ".zip":
            if depth > MAX_DEPTH:
                return self.add(where, "zip-nested-too-deep")
            try:
                z = zipfile.ZipFile(io.BytesIO(data))
                if sum(i.file_size for i in z.infolist()) > MAX_TOTAL:
                    return self.add(where, "zip-too-large")
                for info in z.infolist():
                    if info.is_dir():
                        continue
                    self.blob(f"{where}!{info.filename}", z.read(info), info.filename, depth + 1)
            except Exception:
                self.add(where, "unreadable-zip")
            return
        if ext in IMAGE_MAGIC and data.startswith(IMAGE_MAGIC[ext]):
            return  # pixels are not scanned; see README limits
        if b"\x00" in data[:65536] or ext in (".webm", ".mp4", ".gz", ".tgz", ".bin"):
            return self.add(where, "unclassifiable-binary")
        s = data.decode("utf-8", "replace")
        if storage_state_shape(data):
            self.add(where, "storage-state-shape")
        self.text(where, s)


def main(argv):
    check_only = "--check-only" in argv
    req = []
    paths = []
    it = iter([a for a in argv if a != "--check-only"])
    for a in it:
        if a == "--require":
            req.append(next(it, None))
        else:
            paths.append(a)
    if not paths or None in req:
        print(__doc__.strip().splitlines()[2], file=sys.stderr)
        return 2
    sc, deleted = Scan(), []
    for r in req:
        if not os.path.exists(r):
            sc.add(r, "required-path-missing")
    files = []
    for p in paths:
        if os.path.islink(p):
            sc.add(p, "symlink")
        elif os.path.isfile(p):
            files.append(p)
        elif os.path.isdir(p):
            for root, dirs, fs in os.walk(p):
                for n in dirs + fs:
                    if os.path.islink(os.path.join(root, n)):
                        sc.add(os.path.join(root, n), "symlink")
                dirs[:] = [d for d in dirs if not os.path.islink(os.path.join(root, d))]
                files += [os.path.join(root, f) for f in fs if not os.path.islink(os.path.join(root, f))]
    for f in sorted(files):
        try:
            with open(f, "rb") as fh:
                data = fh.read()
        except OSError:
            sc.add(f, "unreadable-file")
            continue
        if forbidden_name(f) or (f.lower().endswith(".json") and storage_state_shape(data)):
            if check_only:
                sc.add(f, "forbidden-file-present")
            else:
                try:
                    os.remove(f)
                    deleted.append(f)
                except OSError:
                    sc.add(f, "forbidden-file-undeletable")
            continue
        sc.blob(f, data, f, 1)
    for d in deleted:
        print(f"DELETED {d}")
    for where, what in sc.findings:
        print(f"FOUND {where}: {what}")
    print(f"scrub: {len(files)} files, {len(deleted)} deleted, {len(sc.findings)} findings")
    return 1 if sc.findings else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
