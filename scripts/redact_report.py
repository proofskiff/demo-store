#!/usr/bin/env python3
"""Redact a Playwright JSON report in place for upload: drop the embedded git diff
(it is PR source code, not test evidence) and replace non-example email addresses."""
import json, re, sys
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)")
OK = ("example.com", "example.org", "example.test")
def sub(m):
    return m.group(0) if m.group(1).lower() in OK else "redacted@example.test"
def walk(o):
    if isinstance(o, dict):
        return {k: walk(v) for k, v in o.items() if k != "gitDiff"}
    if isinstance(o, list):
        return [walk(v) for v in o]
    if isinstance(o, str):
        return EMAIL.sub(sub, o)
    return o
def main(paths):
    for p in paths:
        if p.endswith(".json"):
            d = json.load(open(p, encoding="utf8"))
            d = walk(d)
            json.dump(d, open(p, "w", encoding="utf8"), indent=2)
        else:
            t = open(p, encoding="utf8").read()
            open(p, "w", encoding="utf8").write(EMAIL.sub(sub, t))
        print("redacted", p)
main(sys.argv[1:])
